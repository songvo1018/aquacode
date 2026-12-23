import { createRng } from "./random";
import type { FishData } from "./types";

/** Три плоскости глубины: дальняя, средняя и ближняя. */
export const FISH_LAYERS = 3;
/** Сколько рыб можно хранить в аквариуме. */
export const MAX_FISH = 24;
/** Цвета рыб берутся из шкал палитры, как и у кораллов. */
const FISH_COLORS = [14, 27, 24, 31] as const;

/** Население по умолчанию: по две рыбы в каждой плоскости. */
export function defaultFish(rootSeed: number): FishData[] {
  const rng = createRng(rootSeed);
  return Array.from({ length: 6 }, (_, i) => ({
    id: `f${i + 1}`,
    layer: i % FISH_LAYERS,
    colorSlot: FISH_COLORS[rng.int(FISH_COLORS.length)],
    variant: rng.int(0xffffffff),
    size: rng.range(0.82, 1.15),
  }));
}
