import { expect, it } from "vitest";
import { createFile } from "../core/file";
import { coralsAt } from "../core/journal";
import { createModel } from "../core/state";
import type { AquariumFile } from "../core/types";
import type { Command, Snapshot } from "../host/link";
import { boxOf, pick } from "./pick";
import { Store } from "./store";
import { coralEdit } from "./edits";

const file = (): AquariumFile => createFile({
  id: "a", name: "", rootSeed: 3, now: Date.now() - 1e6,
  lamps: [{ id: "l1", type: "spot", x: 0, y: 0, direction: 0, size: 1, power: 1, colorSlot: 25, schedule: "always" }],
});
const snapshot = (f: AquariumFile, rev = 0): Snapshot => ({ type: "snapshot", file: f, rev, finishingSince: null, problem: null });
const open = () => {
  const sent: Command[] = [];
  const store = new Store((c) => sent.push(c), () => {});
  store.receive(snapshot(file()));
  return { store, sent };
};
const lampX = (store: Store) => store.file!.lamps[0].x;
const move = (x: number) => (f: AquariumFile) => ({ lamps: [{ ...f.lamps[0], x }] });

it("60 шагов отмены и повтора", () => {
  const { store } = open();
  for (let i = 1; i <= 60; i++) store.apply(move(i / 100));
  for (let i = 59; i >= 0; i--) {
    store.undo();
    expect(lampX(store)).toBe(i / 100);
  }
  expect(store.canUndo).toBe(false);
  for (let i = 0; i < 60; i++) store.redo();
  expect(lampX(store)).toBe(0.6);
  store.undo();
  store.apply(move(1));
  expect(store.canRedo).toBe(false);
});

it("перетаскивание – один шаг отмены и одна запись в журнале", () => {
  const { store } = open();
  const id = coralsAt(store.file!, 1)[0].id;
  store.begin();
  for (let i = 0; i < 20; i++) store.change((f) => coralEdit(f, { type: "move", coralId: id, x: i / 20, layer: 2 }));
  store.end();
  expect(store.file!.journal).toHaveLength(1);
  expect(coralsAt(store.file!, 1)[0].x).toBe(0.95);
  store.undo();
  expect(store.file!.journal).toHaveLength(0);
});

it("запоздавший ответ не откатывает более новую правку, новая жизнь сбрасывает отмену", () => {
  const { store, sent } = open();
  store.apply(move(0.1));
  const late = { ...store.file! };
  store.apply(move(0.2));
  store.receive(snapshot(late, 1));
  expect(lampX(store)).toBe(0.2);
  expect(sent.map((c) => c.type === "content" && c.rev)).toEqual([1, 2]);
  store.receive(snapshot({ ...late, lifeIndex: 1 }, 2));
  expect(lampX(store)).toBe(0.1);
  expect(store.canUndo).toBe(false);
});

it("щелчок по кораллу выбирает его, а не соседа или след прошлой жизни", () => {
  const view = { aspect: 16 / 9, parallax: 0.01 };
  const { corals } = createModel(file()).stateAt(0.6, view.aspect);
  for (const c of corals) {
    const box = boxOf(c, view);
    const tip = c.parts[c.parts.length - 1];
    expect(pick([c], box.left + (box.right - box.left) / 2, box.top - 0.2, view, 0.025)).toBe(null);
    const x = c.x * view.aspect - (c.layer === 1 ? view.parallax / 2 : 0) + tip.x1;
    expect(pick([c], x, c.y + tip.y1, view, 0.025)).toBe(c);
  }
});
