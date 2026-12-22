import { progressAt } from "./clock";
import { MAX_LIVING, populate } from "./population";
import { clamp01, dsin } from "./random";
import type { AquariumFile, CoralData, Edit, LampData } from "./types";

/** Доля жизни, за которую коралл становится взрослым */
export const GROWTH_SPAN = 0.3;

/** Кораллы текущей жизни к моменту p: заселение плюс правки, сделанные до него. */
export function coralsAt(file: AquariumFile, p: number, settled = populate(file)): CoralData[] {
  const corals = new Map(settled.map((c) => [c.id, c]));
  for (const entry of file.journal) {
    if (entry.p > p) continue;
    if (entry.type === "plant") {
      corals.set(entry.coral.id, entry.coral);
      continue;
    }
    const coral = corals.get(entry.coralId);
    if (!coral) continue;
    if (entry.type === "remove") corals.delete(coral.id);
    else if (entry.type === "move") corals.set(coral.id, { ...coral, x: entry.x, layer: entry.layer });
    else if (entry.type === "recolor") corals.set(coral.id, { ...coral, colorSlot: entry.colorSlot });
    else corals.set(coral.id, { ...coral, variant: entry.variant });
  }
  return [...corals.values()];
}

/** Правка всегда относится к настоящему моменту. */
export function edit(file: AquariumFile, change: Edit, now: number): AquariumFile {
  const id = file.journal.reduce((max, e) => Math.max(max, e.id), 0) + 1;
  return { ...file, journal: [...file.journal, { ...change, id, p: progressAt(file, now) }] };
}

/** Небольшой наклон к ближайшей лампе */
export function leanTo(lamps: readonly LampData[], x: number): number {
  let nearest: LampData | null = null;
  for (const l of lamps) if (!nearest || Math.abs(l.x - x) < Math.abs(nearest.x - x)) nearest = l;
  if (!nearest) return 0;
  const d = Math.max(-1, Math.min(1, (nearest.x - x) * 3));
  return dsin(d) * 0.22;
}

/** null – достигнут лимит живых кораллов */
export function plant(
  file: AquariumFile, coral: Omit<CoralData, "id" | "bornAt" | "lean">, now: number,
): AquariumFile | null {
  const p = progressAt(file, now);
  if (coralsAt(file, p).length >= MAX_LIVING) return null;
  const planted = file.journal.filter((e) => e.type === "plant").length;
  return edit(file, {
    type: "plant",
    coral: {
      ...coral,
      x: clamp01(coral.x),
      id: `c${planted + 1}`,
      // В замороженном аквариуме ждать роста пришлось бы вечно: сразу взрослый
      bornAt: file.clock.frozen ? p - GROWTH_SPAN : p,
      lean: leanTo(file.lamps, coral.x),
    },
  }, now);
}
