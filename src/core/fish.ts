import { createRng } from "./random";
import { FISH_SPECIES, type FishData, type FishSpecies } from "./types";

/** Три плоскости глубины: дальняя, средняя и ближняя. */
export const FISH_LAYERS = 3;
/** Сколько рыб можно хранить в аквариуме. */
export const MAX_FISH = 24;
/** Цвета рыб берутся из шкал палитры, как и у кораллов; у каждого вида своя гамма. */
const FISH_COLORS: Record<FishSpecies, readonly number[]> = {
  minnow: [14, 27],
  angelfish: [31, 24],
  tang: [27, 24, 31],
};
/** Виды чередуются так, чтобы в каждой плоскости оказались разные рыбы. */
const SPECIES_PATTERN = [0, 1, 2, 1, 2, 0] as const;

export function fishSpeciesAt(index: number): FishSpecies {
  return FISH_SPECIES[SPECIES_PATTERN[index % SPECIES_PATTERN.length]];
}

/** Население по умолчанию: по две рыбы в каждой плоскости. */
export function defaultFish(rootSeed: number): FishData[] {
  const rng = createRng(rootSeed);
  return Array.from({ length: 6 }, (_, i) => {
    const species = fishSpeciesAt(i);
    const colors = FISH_COLORS[species];
    return {
      id: `f${i + 1}`,
      species,
      layer: i % FISH_LAYERS,
      colorSlot: colors[rng.int(colors.length)],
      variant: rng.int(0xffffffff),
      size: rng.range(0.82, 1.15),
    };
  });
}
