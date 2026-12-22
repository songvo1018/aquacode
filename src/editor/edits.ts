import { MAX_BACKDROP, MAX_LAMPS } from "../core/file";
import { edit, plant } from "../core/journal";
import type { AquariumFile, BackdropCoral, CoralData, Edit, LampData, Species } from "../core/types";
import { strings } from "../demo/strings.ru";
import type { App, Selection } from "./app";

const freeId = (prefix: string, used: readonly { id: string }[]) => {
  let n = used.length + 1;
  while (used.some((o) => o.id === `${prefix}${n}`)) n++;
  return `${prefix}${n}`;
};
const variant = () => crypto.getRandomValues(new Uint32Array(1))[0];

export function plantAt(app: App, species: Species, x: number): void {
  const { store, brush, mode } = app;
  const { file } = store;
  if (!file) return;
  const look = { species, x, layer: brush.layer[mode], colorSlot: brush.colorSlot, size: brush.size, variant: variant() };
  if (mode === "back") {
    if (file.backdrop.length >= MAX_BACKDROP) return app.say(strings.editor.tooManyBackdrop(MAX_BACKDROP));
    const id = freeId("b", file.backdrop);
    store.apply((f) => ({ backdrop: [...f.backdrop, { ...look, id, age: brush.age }] }));
    return app.select({ kind: "backdrop", id });
  }
  const planted = plant(file, look, Date.now());
  if (!planted) return app.say(strings.editor.tooManyCorals);
  const last = planted.journal[planted.journal.length - 1];
  store.apply(() => ({ journal: planted.journal }));
  app.showEdit();
  if (last.type === "plant") app.select({ kind: "coral", id: last.coral.id });
}

export function addLamp(app: App, type: LampData["type"], x: number, y: number): void {
  const { file } = app.store;
  if (!file) return;
  if (file.lamps.length >= MAX_LAMPS) return app.say(strings.editor.tooManyLamps(MAX_LAMPS));
  const id = freeId("l", file.lamps);
  const lamp: LampData = { id, type, x, y, direction: 0, size: 1, power: 1, colorSlot: 25, schedule: "always" };
  app.store.apply((f) => ({ lamps: [...f.lamps, lamp] }));
  app.select({ kind: "lamp", id });
}

/** Правка живого коралла. Вызывать между begin и end или внутри apply */
export const coralEdit = (file: AquariumFile, change: Edit) => ({ journal: edit(file, change, Date.now()).journal });
export const patchBackdrop = (file: AquariumFile, id: string, patch: Partial<BackdropCoral>) =>
  ({ backdrop: file.backdrop.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
export const patchLamp = (file: AquariumFile, id: string, patch: Partial<LampData>) =>
  ({ lamps: file.lamps.map((l) => (l.id === id ? { ...l, ...patch } : l)) });

export function reshape(app: App, coral: CoralData | BackdropCoral): void {
  const next = variant();
  app.store.apply((f) => ("age" in coral
    ? patchBackdrop(f, coral.id, { variant: next })
    : coralEdit(f, { type: "reshape", coralId: coral.id, variant: next })));
}

export function remove(app: App, selection: Selection): void {
  if (!selection) return;
  const { kind, id } = selection;
  app.select(null);
  app.store.apply((f) => {
    if (kind === "lamp") return { lamps: f.lamps.filter((l) => l.id !== id) };
    if (kind === "backdrop") return { backdrop: f.backdrop.filter((c) => c.id !== id) };
    return coralEdit(f, { type: "remove", coralId: id });
  });
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** Перенос относительно начала движения. y нужен только лампам: кораллы стоят на дне */
export function moveTo(app: App, selection: NonNullable<Selection>, x: number, y: number, layer: number): void {
  const { kind, id } = selection;
  app.store.change((f) => {
    if (kind === "lamp") return patchLamp(f, id, { x: clamp(x), y: clamp(y) });
    if (kind === "backdrop") return patchBackdrop(f, id, { x: clamp(x), layer });
    return coralEdit(f, { type: "move", coralId: id, x: clamp(x), layer });
  });
}
