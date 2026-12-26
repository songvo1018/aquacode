import "./editor.css";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { progressAt } from "../core/clock";
import { createModel, type AquariumModel } from "../core/state";
import type { AquariumFile, CoralShape } from "../core/types";
import { cellWidthFor, loadDisplay, saveDisplay, watchDisplay, type CellScale } from "../demo/display";
import { qualityOf } from "../demo/quality";
import { loadSettings, saveSettings } from "../demo/settings";
import { clockText, stageName, strings } from "../demo/strings.ru";
import { openLink, type Snapshot } from "../host/link";
import { currentMonitor, type MonitorState } from "../host/monitors";
import { FINISH_MS } from "../host/session";
import { nearestCell } from "../renderer/atlas";
import { DEPTH, themeById, THEMES } from "../renderer/palette";
import { observePixels } from "../renderer/pixels";
import { parallaxAt, Renderer } from "../renderer/renderer";
import { modelKey, Scene } from "../renderer/scene";
import type { App, Selection } from "./app";
import { createPanel } from "./create-panel";
import { button, choice, el, group, select, slider } from "./dom";
import { editPanel, selectedOf } from "./edit-panel";
import { addLamp, moveTo, plantAt, remove } from "./edits";
import { libraryPanel } from "./library-panel";
import { lifePanel } from "./life-panel";
import { boxOf, pick } from "./pick";
import { Store } from "./store";

const t = strings.editor;
const byId = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
byId("version").textContent = `Aquacode ${__APP_VERSION__}`;
const canvas = byId<HTMLCanvasElement>("aquarium");
const stage = byId("stage");
const frameBox = byId("selection");
const handles = byId("handles");
const panel = byId("panel");
const message = byId("message");

const renderer = new Renderer(canvas, DEPTH);
const scene = new Scene(renderer);
const settings = loadSettings();
let quality = qualityOf("normal");
const link = openLink();
const localHour = () => {
  const now = new Date();
  return now.getHours() + now.getMinutes() / 60;
};
/** Предпросмотр. live – возраст и час идут сами */
const view = { p: 0, hour: localHour(), live: true };
/** Возраст нового аквариума в форме создания: ростки показывать неинтересно */
const DRAFT_AGE = 0.5;
let time = 0;

const app: App = {
  store: new Store((command) => link.postMessage(command), () => app.update()),
  mode: "front",
  selection: null,
  tool: null,
  brush: { colorSlot: 14, size: 0.8, age: 0.5, layer: { front: 2, back: 1 } },
  draft: null,
  ended: () => {
    const { file, finishingSince } = app.store.snapshot;
    return !!file && (finishingSince !== null || file.clock.finishedAt !== null || progressAt(file, Date.now()) >= 1);
  },
  select(selection) {
    app.selection = selection;
    app.tool = null;
    if (selection) openTab("edit");
    app.update();
  },
  setTool(tool) {
    app.tool = tool;
    app.selection = null;
    app.update();
  },
  setMode(mode) {
    app.mode = mode;
    app.tool = null;
    app.selection = null;
    app.update();
  },
  setDraft(draft) {
    app.draft = draft;
    app.update();
  },
  showEdit() {
    const { file } = app.store;
    if (file && !view.live && view.p < progressAt(file, Date.now())) view.live = true;
  },
  say(text) {
    message.textContent = text;
    clearTimeout(silence);
    silence = window.setTimeout(() => (message.textContent = ""), 6000);
  },
  update,
};
let silence = 0;
const { store } = app;

// --- Шапка и вкладки
const title = byId("title");
const undo = button("undo", t.undo, () => store.undo());
const redo = button("redo", t.redo, () => store.redo());
byId("actions").append(undo, redo);

const edits = editPanel(app);
const life = lifePanel(store.send);
const library = libraryPanel(app, () => openCreate());
const percent = (v: number) => `${Math.round(v * 100)}%`;
const theme = select("theme", strings.theme, THEMES.map((x) => [x.id, strings.themes[x.id] ?? x.id]), (id) => store.apply(() => ({ theme: id })));
// --- Экран: монитор для аквариума и крупные символы
const AUTO = "auto";
const SCALES: readonly CellScale[] = ["auto", "normal", "large", "xlarge"];
const monitorPicker = select("monitor", strings.screen.monitor, [[AUTO, strings.screen.auto]], (value) => { void chooseMonitor(value); });
const monitorNote = el("p", { textContent: strings.screen.missingNote, hidden: true });
const monitorErrorNote = el("p", { textContent: strings.screen.listError, hidden: true });
let monitorState: MonitorState | null = null;
let monitorError = false;
/** Номер последнего применённого состояния: устаревший ответ list_monitors не должен затирать новый выбор */
let monitorRevision = 0;
let chooseTicket = 0;

let display = loadDisplay();
const cellScale = select("cell-scale", strings.screen.cellScale, SCALES.map((value) => [value, strings.screen.scales[value]] as const), (value) => {
  display = { ...display, cellScale: value as CellScale };
  saveDisplay(display);
  updateCellNote();
});
cellScale.set(display.cellScale);
const cellNote = el("p");
const cellHint = el("p", { textContent: strings.screen.scaleHint });
const loadHint = el("p", { textContent: strings.screen.loadHint });

/** Экран, на котором аквариум сейчас: физические размеры и масштаб. Нет данных – экран этого окна. */
function targetScreen(): { width: number; height: number; dpr: number } {
  const found = currentMonitor(monitorState);
  if (found) return { width: found.width, height: found.height, dpr: found.scale };
  return { width: screen.width * devicePixelRatio, height: screen.height * devicePixelRatio, dpr: devicePixelRatio };
}

function renderMonitors(): void {
  const state = monitorState;
  const primary = state
    ? state.monitors.find((m) => m.primary) ?? state.monitors.find((m) => m.key === state.primary)
    : undefined;
  const options: [string, string][] = [
    [AUTO, primary ? strings.screen.autoSize(primary.width, primary.height) : strings.screen.auto],
  ];
  // Выбранный монитор отключён: не сбрасываем выбор, а показываем его отдельным пунктом
  const lost = !!state && state.selected !== "" && !state.monitors.some((m) => m.key === state.selected);
  if (state) {
    for (const m of state.monitors) {
      options.push([m.key, strings.screen.option(strings.screen.name(m.key), m.width, m.height, Math.round(m.scale * 100), m.primary)]);
    }
    if (lost) options.push([state.selected, strings.screen.missing(strings.screen.name(state.selected))]);
  }
  monitorPicker.list.replaceChildren(...options.map(([value, text]) => new Option(text, value)));
  monitorPicker.list.value = state?.selected || AUTO;
  monitorPicker.list.disabled = !state;
  monitorNote.hidden = !lost;
  monitorErrorNote.hidden = !monitorError;
}

/** Применить состояние мониторов: от него зависят список, пропорции и размер символов предпросмотра */
function applyMonitors(state: MonitorState): void {
  monitorRevision++;
  monitorState = state;
  monitorError = false;
  renderMonitors();
  fit();
  updateCellNote();
}

async function refreshMonitors(): Promise<void> {
  const ticket = ++monitorRevision;
  try {
    const state = await invoke<MonitorState>("list_monitors");
    if (ticket !== monitorRevision) return;
    applyMonitors(state);
  } catch {
    if (ticket !== monitorRevision) return;
    monitorError = true;
    renderMonitors();
  }
}

async function chooseMonitor(value: string): Promise<void> {
  const ticket = ++chooseTicket;
  const key = value === AUTO ? "" : value;
  try {
    const state = await invoke<MonitorState>("set_monitor", { key });
    if (ticket !== chooseTicket) return;
    applyMonitors(state);
  } catch {
    if (ticket !== chooseTicket) return;
    // Выбор не сохранился: возвращаем в списке прежнее состояние
    renderMonitors();
    app.say(strings.screen.selectError);
  }
}

/** Живая подпись: какой символ получится на экране аквариума */
function updateCellNote(): void {
  const target = targetScreen();
  const cell = nearestCell(cellWidthFor(quality.cell, target.dpr, target.width, display.cellScale));
  cellNote.textContent = strings.screen.cellNote(cell.w, cell.h, Math.round(target.width), Math.round(target.height));
}

const look = el("div", { className: "tab" });
{
  const setting = (key: "dawn" | "sunset", label: string, min: number, max: number) => {
    const s = slider({ id: key, label, min, max, step: 0.25, format: clockText, input: (v) => { settings[key] = v; }, done: () => saveSettings(settings) });
    s.set(settings[key]);
    return s.row;
  };
  look.append(
    group(strings.screen.title, monitorPicker.row, monitorNote, monitorErrorNote),
    group(strings.screen.largeTitle, cellScale.row, cellNote, cellHint, loadHint),
    group(t.tabs.look, theme.row),
    group(strings.sun, setting("dawn", strings.dawn, 3, 11), setting("sunset", strings.sunset, 15, 23)),
  );
}
const tabs = { edit: edits.root, life: life.root, look, library: library.root };
type Tab = keyof typeof tabs;
let tab: Tab = "edit";
const tabBar = choice("tab", t.tabsLabel, (Object.keys(tabs) as Tab[]).map((k) => [k, t.tabs[k]]), (v) => openTab(v as Tab));
tabBar.row.classList.add("tabs");
panel.append(tabBar.row, ...Object.values(tabs));

let creating: HTMLElement | null = null;
function openCreate(): void {
  app.select(null);
  Object.assign(view, { live: false, p: DRAFT_AGE });
  creating?.remove();
  creating = createPanel(app, () => {
    creating?.remove();
    creating = null;
    view.live = true;
    app.setDraft(null);
  });
  panel.append(creating);
  update();
}
function openTab(next: Tab): void {
  if (next === tab) return;
  tab = next;
  if (tab === "library") library.opened();
  // Список мониторов мог измениться, пока вкладка была закрыта
  if (tab === "look") void refreshMonitors();
  update();
}

// --- Предпросмотр
const age = slider({ id: "age", label: strings.age, min: 0, max: 1, step: 0.001, format: (v) => `${percent(v)}, ${stageName(v * 100)}`, input: (v) => {
  view.live = false;
  view.p = v;
} });
const hour = slider({ id: "hour", label: strings.hour, min: 0, max: 24, step: 0.05, format: clockText, input: (v) => {
  view.live = false;
  view.hour = v;
} });
const now = button("now", strings.now, () => { view.live = true; });
now.title = strings.previewHint;
byId("preview").append(age.row, hour.row, now);

function update(): void {
  const { file } = store;
  if (app.selection && !(file && selectedOf(file, app.selection))) app.selection = null;
  if (app.selection?.kind === "coral" && app.ended()) app.selection = null;
  if (app.ended() && app.mode === "front" && app.tool?.kind === "coral") app.tool = null;
  title.textContent = app.draft ? t.newTitle : file?.name || strings.title;
  undo.disabled = !store.canUndo || !!creating;
  redo.disabled = !store.canRedo || !!creating;
  tabBar.row.hidden = !!creating;
  // Пока файл не открылся, доступны только спасение копии и новый аквариум
  const problem = store.snapshot.problem !== null;
  if (problem && (tab === "edit" || tab === "look")) tab = "life";
  tabBar.set(tab);
  for (const key of Object.keys(tabs) as Tab[]) tabs[key].hidden = !!creating || key !== tab;
  edits.update();
  life.update(store.snapshot);
  if (file) {
    theme.set(file.theme);
    if (tab === "library") library.update();
  }
  stage.classList.toggle("armed", app.tool !== null);
}

// --- Мышь. Точки в долях ширины и высоты сцены
const at = (e: PointerEvent) => {
  const box = canvas.getBoundingClientRect();
  const { cols, rows, cell } = renderer.grid;
  return {
    x: (((e.clientX - box.left) / box.width) * canvas.width) / (cols * cell.w),
    y: (((e.clientY - box.top) / box.height) * canvas.height) / (rows * cell.h),
  };
};
const place = () => ({ aspect: renderer.aspect, parallax: parallaxAt(time, renderer.grid.rows) });
const pickable = (): CoralShape[] => {
  if (app.mode === "back") return scene.state?.backdrop ?? [];
  return app.ended() ? [] : (scene.state?.corals.filter((c) => !c.past) ?? []);
};

function hit(x: number, y: number): Selection {
  const { file } = store;
  if (!file) return null;
  const { aspect } = renderer;
  const lamp = file.lamps.map((l) => ({ l, d: Math.hypot((l.x - x) * aspect, l.y - y) })).sort((a, b) => a.d - b.d)[0];
  if (lamp && lamp.d < 0.035) return { kind: "lamp", id: lamp.l.id };
  const coral = pick(pickable(), x * aspect, y, place(), 0.025);
  return coral && { kind: app.mode === "back" ? "backdrop" : "coral", id: coral.id };
}

/** Выбранный коралл под мышью, даже если его заслоняет сосед */
function hitSelected(x: number, y: number): Selection {
  const { selection } = app;
  if (!selection || selection.kind === "lamp") return null;
  const own = pickable().filter((c) => c.id === selection.id);
  return pick(own, x * renderer.aspect, y, place(), 0.025) && selection;
}

/** click – что выбрать, если мышь не сдвинулась */
let drag: { selection: NonNullable<Selection>; click: Selection; dx: number; dy: number; layer: number; from: { x: number; y: number }; moved: boolean } | null = null;
canvas.addEventListener("pointerdown", (e) => {
  const { file } = store;
  if (e.button !== 0 || !file || app.draft) return;
  const { x, y } = at(e);
  const { tool } = app;
  if (tool) {
    if (tool.kind === "lamp") addLamp(app, tool.type, x, y);
    else plantAt(app, tool.species, x);
    // С Shift инструмент остаётся в руке
    if (e.shiftKey) app.setTool(tool);
    return;
  }
  const click = hit(x, y);
  const selection = click?.kind === "lamp" ? click : hitSelected(x, y) ?? click;
  app.select(selection);
  const found = selection && selectedOf(file, selection);
  if (!selection || !found) return;
  canvas.setPointerCapture(e.pointerId);
  drag = { selection, click, dx: found.x - x, dy: ("y" in found ? found.y : y) - y, layer: "layer" in found ? found.layer : 0, from: { x: e.clientX, y: e.clientY }, moved: false };
});
canvas.addEventListener("pointermove", (e) => {
  if (!drag) return;
  // Дрогнувшая при щелчке рука – ещё не перенос
  if (!drag.moved && Math.hypot(e.clientX - drag.from.x, e.clientY - drag.from.y) < 4) return;
  if (!drag.moved) {
    drag.moved = true;
    store.begin();
    app.showEdit();
  }
  const { x, y } = at(e);
  moveTo(app, drag.selection, x + drag.dx, y + drag.dy, drag.layer);
});
const drop = () => {
  if (drag?.moved) store.end();
  else if (drag) app.select(drag.click);
  drag = null;
};
canvas.addEventListener("pointerup", drop);
canvas.addEventListener("pointercancel", drop);

window.addEventListener("keydown", (e) => {
  const { target } = e;
  if (target instanceof HTMLInputElement && target.type === "text") return;
  if (creating) return;
  // По положению клавиши: в русской раскладке на ней «я»
  if ((e.ctrlKey || e.metaKey) && (e.code === "KeyZ" || e.code === "KeyY")) {
    e.preventDefault();
    if (e.code === "KeyY" || e.shiftKey) store.redo();
    else store.undo();
  } else if (e.key === "Escape") app.select(null);
  else if (e.key === "Delete" && app.selection) remove(app, app.selection);
});

// --- Кадр
let pixels = { w: 1, h: 1 };
observePixels(canvas, (size) => { pixels = size; });
let model: AquariumModel | null = null;
let key = "";

function overlay(file: AquariumFile): void {
  const { cols, rows, cell } = renderer.grid;
  // Доли сцены -> проценты холста: последний ряд ячеек может не помещаться целиком
  const kx = ((cols * cell.w) / canvas.width) * 100;
  const ky = ((rows * cell.h) / canvas.height) * 100;
  const { selection, draft } = app;
  const lamps = draft ? [] : file.lamps;
  while (handles.children.length > lamps.length) handles.lastChild!.remove();
  while (handles.children.length < lamps.length) handles.append(el("i"));
  lamps.forEach((l, i) => {
    const h = handles.children[i] as HTMLElement;
    h.style.left = `${l.x * kx}%`;
    h.style.top = `${l.y * ky}%`;
    h.classList.toggle("on", selection?.kind === "lamp" && selection.id === l.id);
    h.classList.toggle("off", l.schedule === "off");
  });
  const shape = !draft && selection && selection.kind !== "lamp"
    && (selection.kind === "backdrop" ? scene.state?.backdrop : scene.state?.corals.filter((c) => !c.past))?.find((c) => c.id === selection.id);
  frameBox.hidden = !shape;
  if (!shape) return;
  const v = place();
  const b = boxOf(shape, v);
  const pad = 0.015;
  frameBox.style.left = `${((b.left - pad) / v.aspect) * kx}%`;
  frameBox.style.top = `${(b.top - pad) * ky}%`;
  frameBox.style.width = `${((b.right - b.left + 2 * pad) / v.aspect) * kx}%`;
  frameBox.style.height = `${(b.bottom - b.top + 2 * pad) * ky}%`;
}

let last = -Infinity;
function frame(stamp: number): void {
  requestAnimationFrame(frame);
  if (stamp - last < 1000 / quality.fps - 4) return;
  last = stamp;
  const file = app.draft ?? store.file;
  if (!file) return;
  if (modelKey(file) !== key) {
    key = modelKey(file);
    model = createModel(file);
  }
  let fade = 0;
  if (view.live) {
    view.p = progressAt(file, Date.now());
    view.hour = localHour();
    const { finishingSince } = store.snapshot;
    if (finishingSince !== null) fade = Math.min(1, (Date.now() - finishingSince) / FINISH_MS);
  }
  age.set(view.p);
  hour.set(view.hour);
  now.disabled = view.live;
  time = stamp / 1000;
  // Тот же размер, что у обоев, но в пикселях окна редактора: физический символ делим на
  // масштаб экрана аквариума и умножаем на масштаб этого окна, чтобы предпросмотр не врал на HiDPI
  const target = targetScreen();
  const targetDpr = Number.isFinite(target.dpr) && target.dpr > 0 ? target.dpr : 1;
  const desired = cellWidthFor(quality.cell, targetDpr, target.width, display.cellScale);
  scene.resize(pixels, (desired / targetDpr) * devicePixelRatio);
  renderer.setTheme(themeById(file.theme));
  scene.draw(model!, { p: view.p, fade }, {
    time, hour: view.hour, dawn: settings.dawn, sunset: settings.sunset, current: file.generation.current, lamps: file.lamps,
    ghost: app.mode === "back" && !app.draft,
  });
  overlay(file);
}

// Те же пропорции, что у экрана аквариума: на рабочем столе всё встанет так же
const fit = () => {
  const box = byId("space").getBoundingClientRect();
  const target = targetScreen();
  const ratio = target.width > 0 && target.height > 0 ? target.width / target.height : screen.width / screen.height;
  const w = Math.min(box.width, box.height * ratio);
  stage.style.width = `${Math.floor(w)}px`;
  stage.style.height = `${Math.floor(w / ratio)}px`;
};
new ResizeObserver(fit).observe(byId("space"));

document.title = strings.title;
void listen<string>("aquarium-quality", (event) => {
  quality = qualityOf(event.payload);
  updateCellNote();
});
void invoke<string>("get_quality").then((name) => {
  quality = qualityOf(name);
  updateCellNote();
}).catch(() => {});
// Мониторы: событие при выборе и смене набора экранов; список – при старте, открытии вкладки «Вид» и возврате в окно
void listen<MonitorState>("aquarium-monitors", (event) => applyMonitors(event.payload));
window.addEventListener("focus", () => void refreshMonitors());
watchDisplay((value) => {
  display = value;
  cellScale.set(value.cellScale);
  updateCellNote();
});
renderMonitors();
updateCellNote();
void refreshMonitors();
link.onmessage = (e: MessageEvent<Snapshot>) => {
  if (e.data.type !== "snapshot") return;
  if (e.data.file?.id !== store.file?.id) {
    app.selection = null;
    if (!creating) view.live = true;
  }
  store.receive(e.data);
};
store.send({ type: "hello" });
window.setInterval(() => (store.file || store.snapshot.problem ? update() : store.send({ type: "hello" })), 1000);
update();
requestAnimationFrame(frame);
