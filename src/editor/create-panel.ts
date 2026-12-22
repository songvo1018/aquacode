import { DAY, HOUR } from "../core/clock";
import { createFile } from "../core/file";
import { hash } from "../core/random";
import { SPECIES, type Species } from "../core/types";
import { firstLamp } from "../demo/sample";
import { strings } from "../demo/strings.ru";
import type { CreateOptions } from "../host/link";
import { THEMES } from "../renderer/palette";
import type { App } from "./app";
import { button, el, group, select, slider } from "./dom";

export const SPANS = [HOUR, DAY, 7 * DAY, 30 * DAY, 90 * DAY, 365 * DAY];

const t = strings.editor;
const percent = (v: number) => `${Math.round(v * 100)}%`;
const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
/** Число берётся как есть, слово превращается в число */
export const seedOf = (text: string) => {
  const s = text.trim();
  return /^\d+$/.test(s) && Number(s) <= 0xffffffff ? Number(s) : hash(s);
};

/** Форма нового аквариума. Пока он не создан, ничего не сохраняется */
export function createPanel(app: App, done: () => void) {
  const o: CreateOptions = {
    name: strings.newName, rootSeed: randomSeed(), density: 0.6, species: [...SPECIES], current: 0.4, theme: "depth", lifespanMs: 30 * DAY,
  };
  const lamps = [firstLamp()];
  const preview = () => app.setDraft(createFile({ id: "draft", ...o, now: Date.now(), lamps }));

  const name = el("input", { type: "text", id: "new-name", value: o.name, maxLength: 60, oninput: () => { o.name = name.value; } });
  const seed = el("input", {
    type: "text", id: "new-seed", value: `${o.rootSeed}`, maxLength: 60, spellcheck: false,
    oninput: () => { o.rootSeed = seedOf(seed.value); preview(); },
  });
  const another = button("new-random", t.random, () => {
    seed.value = `${(o.rootSeed = randomSeed())}`;
    preview();
  });
  const density = slider({ id: "new-density", label: t.density, min: 0, max: 1, step: 0.05, format: percent, input: (v) => { o.density = v; preview(); } });
  const current = slider({ id: "new-current", label: t.current, min: 0, max: 1, step: 0.05, format: percent, input: (v) => { o.current = v; preview(); } });
  density.set(o.density);
  current.set(o.current);
  const theme = select("new-theme", strings.theme, THEMES.map((x) => [x.id, strings.themes[x.id] ?? x.id]), (v) => { o.theme = v; preview(); });
  const span = select("new-span", strings.life.span, SPANS.map((s) => [`${s}`, strings.life.spanName(s / HOUR)]), (v) => { o.lifespanMs = Number(v); });
  span.set(`${o.lifespanMs}`);
  const species = SPECIES.map((s: Species) => {
    const input = el("input", {
      type: "checkbox", id: `new-${s}`, checked: true,
      onchange: () => { o.species = input.checked ? SPECIES.filter((x) => x === s || o.species.includes(x)) : o.species.filter((x) => x !== s); preview(); },
    });
    return el("label", { className: "check" }, input, t.species[s]);
  });

  const create = button("new-create", t.create, () => {
    app.store.send({ type: "create", options: { ...o, name: o.name.trim() || strings.newName } });
    done();
  });
  create.className = "primary";
  preview();
  return el("div", { className: "tab" },
    group(t.newTitle,
      el("label", {}, el("span", { textContent: t.name }), name),
      el("label", {}, el("span", { textContent: t.seed }), seed), another,
      density.row, el("div", { className: "checks" }, ...species), current.row, theme.row, span.row,
      el("p", { textContent: t.createHint }),
      el("div", { className: "row" }, create, app.store.file ? button("new-cancel", t.cancel, done) : null)));
}
