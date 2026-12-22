import { progressAt } from "../core/clock";
import { coralsAt } from "../core/journal";
import { SPECIES, type AquariumFile, type BackdropCoral, type CoralData, type LampData, type Species } from "../core/types";
import { strings } from "../demo/strings.ru";
import { CORAL_RAMPS, LAMP_RAMPS, themeById, type Ramp } from "../renderer/palette";
import type { App, Mode, Selection } from "./app";
import { button, choice, el, group, select, slider } from "./dom";
import { coralEdit, moveTo, patchBackdrop, patchLamp, remove, reshape } from "./edits";

const t = strings.editor;
const percent = (v: number) => `${Math.round(v * 100)}%`;
const degrees = (v: number) => `${Math.round((v * 180) / Math.PI)}°`;
const LAYERS: Record<Mode, readonly number[]> = { front: [1, 2, 3], back: [0, 1] };

export function selectedOf(file: AquariumFile, selection: Selection): CoralData | BackdropCoral | LampData | null {
  if (!selection) return null;
  const all: readonly (CoralData | BackdropCoral | LampData)[] = selection.kind === "lamp" ? file.lamps
    : selection.kind === "backdrop" ? file.backdrop : coralsAt(file, progressAt(file, Date.now()));
  return all.find((o) => o.id === selection.id) ?? null;
}

const colors = (id: string, ramps: readonly Ramp[], names: Record<number, string>, theme: string, picked: (slot: number) => void) =>
  choice(id, t.color, ramps.map((r) => [`${r.slot}`, names[r.slot] ?? `${r.slot}`, themeById(theme).colors[r.colors[3]]]), (v) => picked(Number(v)));
const layers = (id: string, mode: Mode, picked: (layer: number) => void) =>
  choice(id, t.layer, LAYERS[mode].map((l) => [`${l}`, t.layers[l]]), (v) => picked(Number(v)));

/** Вкладка «Правка»: что посадить и свойства выбранного */
export function editPanel(app: App) {
  const { store } = app;
  const root = el("div", { className: "tab" });
  /** Пока это не изменилось, элементы на месте и ползунок не теряет захват */
  let shown = "";
  let sync: (file: AquariumFile) => void = () => {};

  interface Section { nodes: Node[]; sync: (file: AquariumFile) => void }
  const plantTools = (file: AquariumFile): Section => {
    const { brush, mode } = app;
    const species = choice("plant", t.plant, SPECIES.map((s) => [s, t.species[s]]), (v) => {
      const same = app.tool?.kind === "coral" && app.tool.species === v;
      app.setTool(same ? null : { kind: "coral", species: v as Species });
    });
    const color = colors("brush-color", CORAL_RAMPS, t.coralColors, file.theme, (slot) => { brush.colorSlot = slot; app.update(); });
    const layer = layers("brush-layer", mode, (l) => { brush.layer[mode] = l; app.update(); });
    const size = slider({ id: "brush-size", label: t.size, min: 0.3, max: 1.5, step: 0.05, format: percent, input: (v) => { brush.size = v; } });
    const age = slider({ id: "brush-age", label: t.age, min: 0.02, max: 1, step: 0.01, format: percent, input: (v) => { brush.age = v; } });
    size.set(brush.size);
    age.set(brush.age);
    const ended = mode === "front" && app.ended();
    if (ended) return { nodes: [el("p", { textContent: t.ended })], sync: () => {} };
    return {
      nodes: [
        group(mode === "front" ? t.plant : t.plantBack, species.row, color.row, layer.row, size.row, mode === "back" ? age.row : null,
          el("p", { textContent: mode === "front" ? (file.clock.frozen ? t.frozenHint : t.plantHint) : t.backHint })),
      ],
      sync: () => {
        species.set(app.tool?.kind === "coral" ? app.tool.species : null);
        color.set(`${brush.colorSlot}`);
        layer.set(`${brush.layer[mode]}`);
      },
    };
  };

  const lampTools = (): Section => {
    const kinds = choice("lamp", t.addLamp, (["spot", "point", "ambient"] as const).map((k) => [k, strings.lampTypes[k]]), (v) => {
      const same = app.tool?.kind === "lamp" && app.tool.type === v;
      app.setTool(same ? null : { kind: "lamp", type: v as LampData["type"] });
    });
    return { nodes: [group(t.addLamp, kinds.row)], sync: () => kinds.set(app.tool?.kind === "lamp" ? app.tool.type : null) };
  };

  const footer = (extra: Node | null, removeText: string) => el("div", { className: "row" }, extra,
    button("remove", removeText, () => remove(app, app.selection)), button("deselect", t.done, () => app.select(null)));

  const lampProperties = (id: string): Section => {
    const patch = (p: Partial<LampData>) => store.apply((f) => patchLamp(f, id, p));
    const live = (key: "direction" | "size" | "power") => ({
      input: (v: number) => { store.begin(); store.change((f) => patchLamp(f, id, { [key]: v })); }, done: () => store.end(),
    });
    const type = select("lamp-type", strings.lampType, Object.entries(strings.lampTypes), (v) => patch({ type: v as LampData["type"] }));
    const schedule = select("lamp-schedule", strings.lampSchedule, Object.entries(strings.schedules), (v) => patch({ schedule: v as LampData["schedule"] }));
    const color = colors("lamp-color", LAMP_RAMPS, strings.lampColors, store.file!.theme, (colorSlot) => patch({ colorSlot }));
    const direction = slider({ id: "lamp-direction", label: strings.lampDirection, min: -Math.PI, max: Math.PI, step: Math.PI / 180, format: degrees, ...live("direction") });
    const size = slider({ id: "lamp-size", label: strings.lampSize, min: 0.4, max: 2.5, step: 0.05, format: percent, ...live("size") });
    const power = slider({ id: "lamp-power", label: strings.lampPower, min: 0, max: 1.5, step: 0.05, format: percent, ...live("power") });
    return {
      nodes: [group(strings.lamp, type.row, color.row, schedule.row, direction.row, size.row, power.row, footer(null, t.remove))],
      sync: (file: AquariumFile) => {
        const l = file.lamps.find((o) => o.id === id)!;
        type.set(l.type);
        schedule.set(l.schedule);
        color.set(`${l.colorSlot}`);
        direction.set(l.direction);
        size.set(l.size);
        power.set(l.power);
        direction.row.hidden = l.type !== "spot";
      },
    };
  };

  const coralProperties = (kind: "coral" | "backdrop", id: string, file: AquariumFile): Section => {
    const get = (f: AquariumFile) => selectedOf(f, { kind, id }) as CoralData | BackdropCoral;
    const back = kind === "backdrop";
    const patch = (p: Partial<BackdropCoral>) => store.apply((f) => patchBackdrop(f, id, p));
    const color = colors("coral-color", CORAL_RAMPS, t.coralColors, file.theme, (colorSlot) => {
      if (back) patch({ colorSlot });
      else store.apply((f) => coralEdit(f, { type: "recolor", coralId: id, colorSlot }));
      app.showEdit();
    });
    const layer = layers("coral-layer", back ? "back" : "front", (l) => {
      store.begin();
      moveTo(app, { kind, id }, get(store.file!).x, 0, l);
      store.end();
      app.showEdit();
    });
    const live = (key: "size" | "age") => ({
      input: (v: number) => { store.begin(); store.change((f) => patchBackdrop(f, id, { [key]: v })); }, done: () => store.end(),
    });
    const species = select("coral-species", t.kind, SPECIES.map((s) => [s, t.species[s]]), (v) => patch({ species: v as Species }));
    const size = slider({ id: "coral-size", label: t.size, min: 0.3, max: 1.5, step: 0.05, format: percent, ...live("size") });
    const age = slider({ id: "coral-age", label: t.age, min: 0.02, max: 1, step: 0.01, format: percent, ...live("age") });
    const form = button("reshape", t.reshape, () => { reshape(app, get(store.file!)); app.showEdit(); });
    return {
      nodes: [group(t.species[get(file).species], back ? species.row : null, color.row, layer.row, back ? size.row : null, back ? age.row : null, footer(form, t.remove))],
      sync: (f: AquariumFile) => {
        const c = get(f);
        color.set(`${c.colorSlot}`);
        layer.set(`${c.layer}`);
        species.set(c.species);
        size.set(c.size);
        if ("age" in c) age.set(c.age);
      },
    };
  };

  return {
    root,
    update(): void {
      const { file } = store;
      if (!file) return root.replaceChildren();
      const { selection, mode } = app;
      const found = selectedOf(file, selection);
      const key = JSON.stringify([file.id, file.theme, file.clock.frozen, mode, app.ended(), found && [selection, "species" in found && found.species]]);
      if (key !== shown) {
        shown = key;
        const modes = choice("mode", t.mode, [["front", t.front], ["back", t.back]], (v) => app.setMode(v as Mode));
        modes.row.classList.add("wide");
        modes.set(mode);
        const parts: Section[] = found && selection
          ? [selection.kind === "lamp" ? lampProperties(selection.id) : coralProperties(selection.kind, selection.id, file)]
          : [plantTools(file), lampTools()];
        root.replaceChildren(modes.row, ...parts.flatMap((p) => p.nodes));
        sync = (f) => parts.forEach((p) => p.sync(f));
      }
      sync(file);
    },
  };
}
