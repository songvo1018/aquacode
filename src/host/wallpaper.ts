import "./wallpaper.css";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { createModel, type AquariumModel } from "../core/state";
import { cellWidthFor, loadDisplay, watchDisplay } from "../demo/display";
import { qualityOf } from "../demo/quality";
import { firstLamp } from "../demo/sample";
import { loadSettings, watchSettings } from "../demo/settings";
import { strings } from "../demo/strings.ru";
import { DEPTH, themeById } from "../renderer/palette";
import { observePixels } from "../renderer/pixels";
import { Renderer } from "../renderer/renderer";
import { modelKey, Scene } from "../renderer/scene";
import { openLink, type Command } from "./link";
import { currentMonitor, type MonitorState } from "./monitors";
import { Session } from "./session";

declare global {
  interface Window {
    /** Ставит оболочка. false – аквариум не виден или на паузе */
    aquariumRunning?: boolean;
    /** Меню в трее: заморозить или разморозить нынешнюю жизнь */
    aquacodeToggleFreeze?: () => void;
  }
}

const canvas = document.querySelector<HTMLCanvasElement>("#aquarium")!;
const scene = new Scene(new Renderer(canvas, DEPTH));
const link = openLink();
let settings = loadSettings();
let display = loadDisplay();
let monitorState: MonitorState | null = null;
let quality = qualityOf("normal");
let pixels = { w: 1, h: 1 };
let timer = 0;
let frame = 0;
let model: AquariumModel | null = null;
let key = "";

const session = new Session(
  {
    load: (id) => invoke("load_aquarium", { id }),
    save: (id, text) => invoke("save_aquarium", { id, text, active: true }),
    setAside: (id, label, keep) => invoke("set_aside_aquarium", { id, label, keep }),
  },
  () => ({
    id: crypto.randomUUID(),
    name: strings.newName,
    rootSeed: crypto.getRandomValues(new Uint32Array(1))[0],
    lamps: [firstLamp()],
  }),
  () => {
    link.postMessage(session.snapshot());
    refresh();
  },
);

/** Размеры и масштаб выбранного монитора из оболочки. Без них – метрики этого окна. */
function targetScreen(): { width: number; dpr: number } {
  const monitor = currentMonitor(monitorState);
  if (monitor && monitor.width > 0 && monitor.scale > 0) return { width: monitor.width, dpr: monitor.scale };
  const width = screen.width * devicePixelRatio;
  return {
    width: Number.isFinite(width) && width > 0 ? width : 0,
    dpr: Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1,
  };
}

function draw(now: number): void {
  const { p, fade } = session.view();
  const { file } = session;
  if (!file) return;
  if (modelKey(file) !== key) {
    key = modelKey(file);
    model = createModel(file);
  }
  const target = targetScreen();
  scene.resize(pixels, cellWidthFor(quality.cell, target.dpr, target.width, display.cellScale));
  scene.renderer.setTheme(themeById(file.theme));
  const clock = new Date();
  const hour = clock.getHours() + clock.getMinutes() / 60 + clock.getSeconds() / 3600;
  scene.draw(model!, { p, fade }, {
    time: now / 1000, hour, dawn: settings.dawn, sunset: settings.sunset, current: file.generation.current, lamps: file.lamps,
  });
}

// Таймер, а не бесконечный requestAnimationFrame: на мониторе 144 Гц тот будил бы процессор впустую
function tick(): void {
  timer = window.setTimeout(tick, 1000 / quality.fps);
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(draw);
}

function update(): void {
  clearTimeout(timer);
  cancelAnimationFrame(frame);
  if (window.aquariumRunning !== false) tick();
}

/** Новый размер и правки видны и на паузе */
function refresh(): void {
  if (window.aquariumRunning !== false) return;
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(draw);
}

function setQuality(name: string): void {
  quality = qualityOf(name);
  update();
  refresh();
}

observePixels(canvas, (size) => {
  pixels = size;
  refresh();
});
watchSettings((changed) => {
  settings = changed;
  refresh();
});
watchDisplay((changed) => {
  display = changed;
  refresh();
});
/** Список мониторов и выбранный экран приходят из оболочки: от них зависит размер символов */
function setMonitors(state: MonitorState): void {
  monitorState = state;
  refresh();
}
void listen<MonitorState>("aquarium-monitors", (event) => setMonitors(event.payload));
void invoke<MonitorState>("list_monitors").then(setMonitors).catch(() => {});
void listen<string>("aquarium-quality", (event) => setQuality(event.payload));
window.aquacodeToggleFreeze = () => {
  const { file } = session;
  if (file) void session.command({ type: "frozen", frozen: !file.clock.frozen });
};
link.onmessage = (e: MessageEvent<Command>) => void session.command(e.data);
window.addEventListener("aquarium-running", update);
window.addEventListener("aquarium-flush", () => void session.flush());
// Пока аквариум закрыт окнами, отрисовки нет, но угасание и смена жизни должны дойти до файла и окна настроек
window.setInterval(() => {
  if (window.aquariumRunning === false) session.view();
}, 1000);

void invoke<string>("get_quality").then(setQuality).catch(() => {});
void session.open().then(() => {
  if (session.problem) void invoke("open_editor");
  update();
});
