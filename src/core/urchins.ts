import { clamp01, createRng, dcos, dsin, hash } from "./random";
import { capsule } from "./species/form";
import { PART_BRANCH, PART_DOME, type Part, type UrchinData } from "./types";

/** Три плоскости глубины, как у рыб. */
export const URCHIN_LAYERS = 3;
export const MAX_URCHINS = 12;
/** Масштаб ежа по плоскостям: дальний меньше, ближний крупнее. */
const URCHIN_SCALE = [0.70, 0.85, 1.05] as const;
const URCHIN_COLORS = [14, 27, 24, 31] as const;

/** Население по умолчанию: четыре ежа, разложенные по дну. */
export function defaultUrchins(rootSeed: number): UrchinData[] {
  const rng = createRng(hash(rootSeed, "urchins"));
  return Array.from({ length: 4 }, (_, i) => ({
    id: `u${i + 1}`,
    x: clamp01((i + 0.5) / 4 + rng.range(-0.045, 0.045)),
    layer: [0, 1, 0, 2][i],
    colorSlot: URCHIN_COLORS[rng.int(URCHIN_COLORS.length)],
    variant: rng.int(0xffffffff),
    size: rng.range(0.85, 1.15),
  }));
}

/**
 * Форма ежа: округлое тело и полушар из прямых игл. Координаты локальные,
 * в единицах высоты экрана; y направлен вверх от дна.
 */
export function urchinParts(rootSeed: number, urchin: UrchinData): Part[] {
  const rng = createRng(hash(rootSeed, "urchin", urchin.id, urchin.variant));
  const scale = urchin.size * (URCHIN_SCALE[urchin.layer] ?? 1);
  const parts: Part[] = [];

  const bodyR = rng.range(0.013, 0.018) * scale;
  const centerY = bodyR * 0.95;
  capsule(
    parts,
    { x: 0, y: 0 },
    { x: 0, y: centerY + bodyR * 0.85 },
    bodyR * 0.9,
    bodyR * 0.55,
    { z: 0.55, kind: PART_DOME, bleach: 0 },
  );

  const count = 22 + rng.int(9);
  for (let i = 0; i < count; i++) {
    const angle = -1.55 + (3.1 * i) / (count - 1) + rng.range(-0.05, 0.05);
    const length = rng.range(0.020, 0.040) * scale;
    const inner = bodyR * 0.65;
    const outer = bodyR * 0.95 + length;
    capsule(
      parts,
      { x: dsin(angle) * inner, y: centerY + dcos(angle) * inner },
      { x: dsin(angle) * outer, y: centerY + dcos(angle) * outer },
      rng.range(0.0030, 0.0048) * scale,
      0.0012 * scale,
      { z: rng.range(0.30, 1), kind: PART_BRANCH, bleach: 0 },
    );
  }
  return parts;
}
