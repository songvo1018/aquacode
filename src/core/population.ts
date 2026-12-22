import { clamp01, createRng, hash } from "./random";
import { RULES } from "./species";
import type { AquariumFile, CoralData, Species } from "./types";

export const MAX_LIVING = 60;
/** Столько кораллов при густоте 1 */
const FULL = 12;
const CANDIDATES = 10;
const SPACING = 0.13;
/** Эти виды достаточно выразительны, чтобы быть главным кораллом */
const LEADERS: readonly Species[] = ["branching", "fan"];
/** Слой, наименьший и наибольший размер. Дальние мельче, большинство стоит на главном дне. */
const PLACES = [[2, 0.5, 0.8], [2, 0.5, 0.8], [3, 0.55, 0.85], [1, 0.4, 0.6], [2, 0.5, 0.8]] as const;

export const lifeSeed = (rootSeed: number, lifeIndex: number) => hash(rootSeed, lifeIndex);

/** Автоматическое заселение. Лампы на него не влияют: их двигают, а кораллы должны стоять. */
export function populate(file: AquariumFile): CoralData[] {
  const { density, species } = file.generation;
  if (species.length === 0) return [];
  const leaders = species.filter((s) => LEADERS.includes(s));
  const rng = createRng(hash(lifeSeed(file.rootSeed, file.lifeIndex), "population"));
  const skeletons = file.legacy.layers.flatMap((layer) => layer.corals.map((c) => c.x));
  const corals: CoralData[] = [];
  const count = Math.round(clamp01(density) * FULL);
  // Виды идут по кругу со случайного места: соседние кораллы разные, и ни один вид не пропадает
  const turn = rng.int(species.length);
  for (let i = 0; i < count; i++) {
    const main = i === 0;
    const [layer, small, large] = main ? [2, 0.9, 1.05] : PLACES[(i - 1) % PLACES.length];
    let x = 0.5;
    let best = -1;
    for (let k = 0; k < CANDIDATES; k++) {
      const at = main ? rng.range(0.36, 0.64) : rng.range(0.05, 0.95);
      let room = SPACING;
      for (const c of corals) room = Math.min(room, Math.abs(c.x - at) * (c.size > 0.85 ? 0.6 : 1));
      let near = 0;
      for (const s of skeletons) near = Math.max(near, 1 - Math.abs(s - at) / 0.05);
      const score = room / SPACING + 0.7 * near;
      if (score > best) {
        best = score;
        x = at;
      }
    }
    const kind = main && leaders.length > 0 ? leaders[rng.int(leaders.length)] : species[(turn + i) % species.length];
    const { colors } = RULES[kind];
    corals.push({
      id: `a${i}`,
      species: kind,
      x,
      layer,
      colorSlot: main ? colors[0] : colors[rng.int(colors.length)],
      variant: 0,
      size: rng.range(small, large),
      bornAt: main ? 0 : rng.range(0, 0.3),
      lean: rng.range(-0.15, 0.15),
    });
  }
  return corals;
}
