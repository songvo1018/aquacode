import { createRng, hash, lerp } from "./random";
import type { Relief } from "./types";

const SAMPLES = 256;
/** Самое высокое дно: грунт занимает не больше 30% высоты */
const HIGHEST = 0.7;
/** Больше поднимать нечего: дно всюду упрётся в HIGHEST */
export const MAX_SEDIMENT = 0.2;

function valueNoise(seed: number, points: number): (x: number) => number {
  const rng = createRng(seed);
  const v = Array.from({ length: points + 2 }, () => rng.next());
  return (x) => {
    const f = x * points;
    const i = Math.min(points, Math.max(0, Math.floor(f)));
    const t = f - i;
    return lerp(v[i], v[i + 1], t * t * (3 - 2 * t));
  };
}

/** Рельеф зависит только от корневого seed и осадка: он переходит из жизни в жизнь. */
export function buildRelief(rootSeed: number, sediment: number): Relief {
  const layer = (name: string, points: number) => {
    const big = valueNoise(hash(rootSeed, name, 0), points);
    const small = valueNoise(hash(rootSeed, name, 1), points * 4);
    return (x: number) => big(x) * 0.78 + small(x) * 0.22;
  };
  const far = layer("far", 7);
  const mid = layer("mid", 5);
  const main = layer("main", 4);
  const front = layer("front", 9);
  const heights = new Float32Array(SAMPLES * 4);
  for (let i = 0; i < SAMPLES; i++) {
    const x = i / (SAMPLES - 1);
    // Гряды выше по краям: взгляд собирается к центру
    const edge = (x - 0.5) * (x - 0.5) * 4;
    heights[i * 4] = 0.80 - far(x) * 0.26 - edge * 0.05;
    heights[i * 4 + 1] = 0.88 - mid(x) * 0.22 - edge * 0.1;
    heights[i * 4 + 2] = Math.max(HIGHEST, 0.885 - main(x) * 0.055 - edge * 0.02 - sediment);
    heights[i * 4 + 3] = 1.03 - front(x) * 0.07 - edge * edge * 0.13;
  }
  return { samples: SAMPLES, heights };
}

/** На столько ближний край дна ниже дальнего */
const NEAR = 0.035;

/** Высота опоры (y) в точке x, 0–1 по ширине. Без слоя – главное дно. */
export function groundAt(relief: Relief, x: number, layer = 2): number {
  const k = Math.min(layer, 2);
  const f = Math.min(1, Math.max(0, x)) * (relief.samples - 1);
  const i = Math.min(relief.samples - 2, Math.floor(f));
  return lerp(relief.heights[i * 4 + k], relief.heights[i * 4 + 4 + k], f - i) + (layer > 2 ? NEAR : 0);
}
