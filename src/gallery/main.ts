import "./gallery.css";
import { createFile } from "../core/file";
import { RULES } from "../core/species";
import { createModel } from "../core/state";
import { SPECIES, type AquariumFile, type LampData, type Species } from "../core/types";
import { strings } from "../demo/strings.ru";
import { DEPTH, themeById, THEMES } from "../renderer/palette";
import { observePixels } from "../renderer/pixels";
import { Renderer } from "../renderer/renderer";
import { Scene } from "../renderer/scene";

/** Пять состояний визуальной приёмки из раздела 12 требований. */
const STATES = [
  { id: "sprout", label: "Росток", p: 0.03 },
  { id: "half", label: "Половина", p: 0.15 },
  { id: "adult", label: "Взрослый", p: 0.55 },
  { id: "decline", label: "Угасание", p: 0.9 },
  { id: "skeleton", label: "Скелет", p: 1 },
] as const;
type StateId = (typeof STATES)[number]["id"];

const TIMES = [
  { id: "day", label: "День", hour: 12 },
  { id: "night", label: "Ночь", hour: 0 },
] as const;
type TimeId = (typeof TIMES)[number]["id"];

const speciesIds = [...SPECIES] as readonly Species[];
const stateIds = STATES.map((s) => s.id);
const themeIds = THEMES.map((t) => t.id);
const timeIds = TIMES.map((t) => t.id);

const params = new URLSearchParams(location.search);
const shot = params.has("shot");
/** На живой странице рыбы включены по умолчанию; ?fish=0 их убирает, а в снимке они только по ?fish=1 */
const showFish = params.get("fish") === "1" || (params.get("fish") !== "0" && !shot);
const showUrchins = params.get("urchins") === "1" || (params.get("urchins") !== "0" && !shot);
const showObjects = params.get("objects") === "1" || (params.get("objects") !== "0" && !shot);

function pick<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
  const value = params.get(name);
  return value !== null && allowed.includes(value as T) ? (value as T) : fallback;
}

let species = pick("species", speciesIds, "branching");
let state = pick<StateId>("state", stateIds as readonly StateId[], "adult");
let theme = pick("theme", themeIds, "depth");
let time = pick<TimeId>("time", timeIds as readonly TimeId[], "day");

if (shot) document.documentElement.classList.add("shot");

const byId = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const canvas = byId<HTMLCanvasElement>("aquarium");
const caption = byId("caption");
const controls = {
  species: byId<HTMLSelectElement>("species"),
  state: byId<HTMLSelectElement>("state"),
  theme: byId<HTMLSelectElement>("theme"),
  time: byId<HTMLSelectElement>("time"),
};

const fill = (select: HTMLSelectElement, options: readonly (readonly [string, string])[], value: string) => {
  select.replaceChildren(...options.map(([id, text]) => new Option(text, id)));
  select.value = value;
};

fill(controls.species, SPECIES.map((s) => [s, strings.editor.species[s]]), species);
fill(controls.state, STATES.map((s) => [s.id, s.label]), state);
fill(controls.theme, THEMES.map((t) => [t.id, strings.themes[t.id] ?? t.id]), theme);
fill(controls.time, TIMES.map((t) => [t.id, t.label]), time);

const lamp: LampData = { id: "l1", type: "spot", x: 0.36, y: 0.24, direction: (27 * Math.PI) / 180, size: 1, power: 1, colorSlot: 25, schedule: "always" };
const makeFile = (): AquariumFile => ({
  ...createFile({
    id: `gallery-${species}`, name: "", rootSeed: 123456789, now: Date.UTC(2026, 11, 23),
    density: 0, species: [species], current: 0.4, theme, lamps: [lamp],
    fish: showFish ? undefined : [], urchins: showUrchins ? undefined : [], objects: showObjects ? undefined : [],
  }),
  journal: [{
    id: 1, p: 0, type: "plant",
    coral: {
      id: "c1", species, x: 0.54, layer: 2, colorSlot: RULES[species].colors[0],
      variant: 0, size: 1, bornAt: 0, lean: -0.1,
    },
  }],
});

const renderer = new Renderer(canvas, DEPTH);
const scene = new Scene(renderer);
let file = makeFile();
let model = createModel(file);
// Время анимации: на снимке закреплено, на живой странице идёт
let seconds = 12.5;
// В режиме снимка размер известен сразу, не ждём ResizeObserver
let pixels = shot ? { w: 1920, h: 1080 } : { w: 0, h: 0 };

function render(): void {
  if (pixels.w === 0 || pixels.h === 0) return;
  scene.resize(pixels, 10 * devicePixelRatio);
  renderer.setTheme(themeById(theme));
  // На снимке время закреплено, на живой странице его обновляет animate()
  const stateInfo = STATES.find((s) => s.id === state)!;
  const timeInfo = TIMES.find((t) => t.id === time)!;
  const age = { p: stateInfo.p, fade: 0 };
  const view = {
    time: seconds,
    hour: timeInfo.hour,
    dawn: 7,
    sunset: 21,
    current: file.generation.current,
    lamps: file.lamps,
  };
  // Рендерер чередует свет/фон и кораллы; два кадра подряд дают полную картину и на паузе
  scene.draw(model, age, view);
  scene.draw(model, age, view);
  const label = `${strings.editor.species[species]} · ${stateInfo.label} · ${strings.themes[theme] ?? theme} · ${timeInfo.label}`;
  caption.textContent = label;
  document.title = label;
}

function updateParams(): void {
  const next = new URLSearchParams();
  next.set("species", species);
  next.set("state", state);
  next.set("theme", theme);
  next.set("time", time);
  if (shot) next.set("shot", "1");
  if (showFish) next.set("fish", "1");
  if (showUrchins) next.set("urchins", "1");
  if (showObjects) next.set("objects", "1");
  history.replaceState(null, "", `${location.pathname}?${next}`);
}

observePixels(canvas, (size) => {
  pixels = size;
  render();
});

for (const key of ["species", "state", "theme", "time"] as const) {
  controls[key].addEventListener("change", () => {
    if (key === "species") {
      species = controls.species.value as Species;
      // Форму коралла задаёт модель, поэтому при смене вида её нужно собрать заново
      file = makeFile();
      model = createModel(file);
    } else if (key === "state") state = controls.state.value as StateId;
    else if (key === "theme") theme = controls.theme.value;
    else time = controls.time.value as TimeId;
    updateParams();
    render();
  });
}

// Снимок должен быть готов сразу после загрузки, не дожидаясь кадра браузера
if (shot) render();
// Страховочный кадр: ResizeObserver может не сработать в необычном окружении
requestAnimationFrame(render);

// Живая страница: рыбы, вода и лучи движутся. Снимок остаётся неподвижным
if (!shot) {
  let last = -Infinity;
  const animate = (now: number) => {
    requestAnimationFrame(animate);
    if (now - last < 1000 / 20 - 4) return;
    last = now;
    seconds = now / 1000;
    render();
  };
  requestAnimationFrame(animate);
}
