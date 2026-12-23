/**
 * Снимки визуальной приёмки: 6 видов × 5 состояний × 3 темы × день/ночь.
 * Сначала нужен `npm run build`, затем `npm run gallery:shots`.
 * Для проверки одного среза: `npm run gallery:shots -- --species=branching`.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const outputRoot = path.join(root, "docs", "acceptance");

const SPECIES = ["branching", "brain", "fan", "tube", "anemone", "algae"];
const STATES = ["sprout", "half", "adult", "decline", "skeleton"];
const THEMES = ["depth", "amber", "neon"];
const TIMES = ["day", "night"];

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [key, ...rest] = a.replace(/^--/, "").split("=");
  return [key, rest.join("=") || "1"];
}));
const only = (key, all) => (args[key] ? all.filter((x) => args[key].split(",").includes(x)) : all);
const concurrency = Math.max(1, Number(process.env.GALLERY_CONCURRENCY) || 2);
const screenshotBudget = Number(process.env.GALLERY_BUDGET) || 3500;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const chrome = [
  process.env.CHROME,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((p) => p && fs.existsSync(p));

if (!chrome) {
  console.error("Не найден Chrome или Edge. Укажите путь в переменной CHROME.");
  process.exit(1);
}
if (!fs.existsSync(path.join(dist, "gallery.html"))) {
  console.error("Нет dist/gallery.html. Сначала выполните npm run build.");
  process.exit(1);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const relative = decodeURIComponent(url.pathname === "/" ? "/gallery.html" : url.pathname);
    const file = path.resolve(dist, `.${relative}`);
    if (!file.startsWith(`${dist}${path.sep}`) && file !== dist) {
      response.writeHead(403).end();
      return;
    }
    const body = await readFile(file);
    response.writeHead(200, { "Content-Type": MIME[path.extname(file)] ?? "application/octet-stream" });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const base = `http://127.0.0.1:${server.address().port}`;

const jobs = [];
for (const theme of only("theme", THEMES)) {
  for (const time of only("time", TIMES)) {
    for (const species of only("species", SPECIES)) {
      for (const state of only("state", STATES)) {
        jobs.push({ theme, time, species, state });
      }
    }
  }
}

console.log(`Снимков: ${jobs.length}, Chrome: ${chrome}, параллельно: ${concurrency}`);

async function run(job) {
  const url = `${base}/gallery.html?shot=1&species=${job.species}&state=${job.state}&theme=${job.theme}&time=${job.time}`;
  const dir = path.join(outputRoot, job.theme, job.time);
  const out = path.join(dir, `${job.species}-${job.state}.png`);
  const profile = await mkdtemp(path.join(os.tmpdir(), "aquacode-gallery-"));
  try {
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.rm(out, { force: true });
    await new Promise((resolve, reject) => {
      const child = spawn(chrome, [
        "--headless=new",
        // Страница только локальная; в некоторых средах собственная песочница Chrome не запускается
        "--no-sandbox",
        "--enable-unsafe-swiftshader",
        "--hide-scrollbars",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--disable-background-networking",
        "--disable-sync",
        "--force-device-scale-factor=1",
        "--window-size=1920,1080",
        `--virtual-time-budget=${screenshotBudget}`,
        `--user-data-dir=${profile}`,
        `--screenshot=${out}`,
        url,
      ], { stdio: "ignore" });
      child.once("error", reject);
      child.once("exit", (code, signal) => {
        if (code === 0) resolve();
        else reject(new Error(`код ${code}, сигнал ${signal ?? "нет"}`));
      });
    });
    // Chrome иногда дописывает файл уже после выхода процесса, и под нагрузкой это не мгновенно
    let size = 0;
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      try {
        if (fs.statSync(out).size > 0) {
          await sleep(150);
          size = fs.statSync(out).size;
          break;
        }
      } catch {
        // файла ещё нет
      }
      await sleep(100);
    }
    if (size === 0) throw new Error("снимок не создан");
    if (size < 20_000) throw new Error(`снимок подозрительно мал: ${size} байт`);
    const head = await readFile(out);
    if (head.length < 24 || head.readUInt32BE(16) !== 1920 || head.readUInt32BE(20) !== 1080) {
      throw new Error("неверный размер снимка");
    }
  } catch (error) {
    throw new Error(`${job.theme}/${job.time}/${job.species}-${job.state}: ${error.message}`);
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}

let next = 0;
let done = 0;
const failed = [];
async function worker() {
  while (next < jobs.length) {
    const job = jobs[next++];
    let ok = false;
    for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
      try {
        await run(job);
        ok = true;
      } catch (error) {
        if (attempt < 3) {
          console.warn(`Повтор (${attempt}/3): ${error.message}`);
          await sleep(500);
        } else {
          failed.push(error.message);
          console.error(`Ошибка: ${error.message}`);
        }
      }
    }
    done++;
    if (done % 10 === 0 || done === jobs.length) console.log(`${done}/${jobs.length}`);
  }
}

try {
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, () => worker()));
} finally {
  server.close();
}
if (failed.length > 0) {
  console.error(`Не удалось: ${failed.length}. Смотрите ошибки выше.`);
  process.exit(1);
}
console.log(`Готово: ${path.relative(root, outputRoot)}`);
