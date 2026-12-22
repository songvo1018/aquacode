import "./style.css";
import { createModel } from "../core/state";
import { DEPTH, themeById } from "../renderer/palette";
import { observePixels } from "../renderer/pixels";
import { Renderer } from "../renderer/renderer";
import { Scene } from "../renderer/scene";
import { lampLook, themeSelect } from "./look";
import { sample } from "./sample";
import { lampOf, loadSettings, saveSettings } from "./settings";
import { clockText as clock, stageName, strings } from "./strings.ru";
import { isTvTest, TvTest } from "./tv-test";

const FPS = 20;

/** Страница для браузера и замеров на ТВ. Аквариумом на рабочем столе управляет редактор */
const view = { ...loadSettings(), hour: 12 };
type Key = keyof typeof view;

const canvas = document.querySelector<HTMLCanvasElement>("#aquarium")!;
const panel = document.querySelector<HTMLElement>("#controls")!;
document.title = strings.title;

function start(): void {
  const renderer = new Renderer(canvas, DEPTH);
  const scene = new Scene(renderer);
  const tv = isTvTest() ? new TvTest(renderer.gpuName) : null;
  const file = sample();
  const model = createModel(file);
  const refreshers: (() => void)[] = [];
  const refresh = () => refreshers.forEach((r) => r());

  const changed = () => {
    saveSettings(view);
    refresh();
  };

  const slider = (parent: HTMLElement, key: Key, label: string, min: number, max: number, step: number, format: (v: number) => string) => {
    const row = document.createElement("label");
    const name = document.createElement("span");
    const value = document.createElement("output");
    const input = document.createElement("input");
    name.textContent = label;
    Object.assign(input, { type: "range", id: key, min: `${min}`, max: `${max}`, step: `${step}` });
    refreshers.push(() => {
      input.value = `${view[key]}`;
      value.textContent = format(view[key]);
    });
    input.addEventListener("input", () => {
      view[key] = Number(input.value);
      changed();
    });
    row.append(name, value, input);
    parent.append(row);
  };

  const theme = themeSelect(panel, (id) => {
    file.theme = id;
  });
  theme(file.theme);
  const fieldset = (title: string) => {
    const group = document.createElement("fieldset");
    const legend = document.createElement("legend");
    legend.textContent = title;
    group.append(legend);
    panel.append(group);
    return group;
  };
  const note = (parent: HTMLElement, text: string) => {
    const p = document.createElement("p");
    p.textContent = text;
    parent.append(p);
  };

  const percent = (v: number) => `${Math.round(v)}%`;
  slider(panel, "age", strings.age, 0, 100, 0.1, (v) => `${percent(v)}, ${stageName(v)}`);
  slider(panel, "hour", strings.hour, 0, 24, 0.05, clock);
  const group = fieldset(strings.lamp);
  const look = lampLook(group, (patch) => {
    Object.assign(file.lamps[0], patch);
  });
  look(file.lamps[0]);
  slider(group, "lampX", strings.lampX, 0, 100, 0.5, percent);
  slider(group, "lampY", strings.lampY, 0, 100, 0.5, percent);
  slider(group, "lampSize", strings.lampSize, 40, 250, 1, percent);
  slider(group, "lampDirection", strings.lampDirection, -180, 180, 1, (v) => `${Math.round(v)}°`);
  slider(group, "lampPower", strings.lampPower, 0, 150, 1, percent);
  note(group, strings.hint);

  const cellRow = document.createElement("label");
  const cellName = document.createElement("span");
  cellName.textContent = strings.cell;
  const select = document.createElement("select");
  select.id = "cell";
  for (const size of [12, 10, 8] as const) select.add(new Option(strings.cells[size], `${size}`, size === 10, size === view.cell));
  select.addEventListener("change", () => {
    view.cell = Number(select.value);
    saveSettings(view);
  });
  cellRow.append(cellName, select);
  panel.append(cellRow);

  const sun = fieldset(strings.sun);
  slider(sun, "dawn", strings.dawn, 3, 11, 0.25, clock);
  slider(sun, "sunset", strings.sunset, 15, 23, 0.25, clock);

  // Перетаскивание лампы
  const moveLamp = (e: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    view.lampX = Math.min(100, Math.max(0, ((e.clientX - box.left) / box.width) * 100));
    view.lampY = Math.min(100, Math.max(0, ((e.clientY - box.top) / box.height) * 100));
    changed();
  };
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    moveLamp(e);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) moveLamp(e);
  });
  refresh();

  let pixels = { w: 1, h: 1 };
  observePixels(canvas, (size) => {
    pixels = size;
  });

  let last = -Infinity;
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    if (!tv && now - last < 1000 / FPS - 4) return;
    last = now;
    tv?.frame(now, canvas);
    scene.resize(pixels, tv ? tv.cell : view.cell * devicePixelRatio);
    renderer.setTheme(themeById(file.theme));
    const lamps = file.lamps.map((l, i) => (i === 0 ? { ...l, ...lampOf(view) } : l));
    const { hour, dawn, sunset } = view;
    scene.draw(model, { p: view.age / 100, fade: 0 }, { time: now / 1000, hour, dawn, sunset, current: file.generation.current, lamps });
  };
  requestAnimationFrame(frame);
}

try {
  start();
} catch (error) {
  console.error(error);
  panel.textContent = strings.noWebgl;
  if (isTvTest()) document.querySelector("#tv")!.textContent = `${strings.noWebgl}\n${String(error)}\n${navigator.userAgent}`;
}
