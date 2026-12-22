/** Целочисленный генератор и детерминированная математика. Одинаковы на всех движках. */

export function hash(...values: (number | string)[]): number {
  let h = 0x811c9dc5;
  const mix = (n: number) => {
    h = Math.imul(h ^ (n >>> 0), 0x01000193);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h ^= h >>> 13;
  };
  for (const v of values) {
    if (typeof v === "number") mix(v);
    else for (let i = 0; i < v.length; i++) mix(v.charCodeAt(i));
    mix(0x9e3779b9);
  }
  return h >>> 0;
}

export interface Rng {
  /** Равномерно в [0, 1) */
  next(): number;
  range(min: number, max: number): number;
  /** Целое в [0, n) */
  int(n: number): number;
}

/** mulberry32 */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min, max) => min + (max - min) * next(),
    int: (n) => Math.floor(next() * n),
  };
}

const PI = 3.141592653589793;

/**
 * Синус только на + - * /: эти операции по IEEE 754 дают одинаковый результат
 * везде, поэтому на координатах можно строить дискретные решения.
 */
export function dsin(x: number): number {
  let a = x - Math.floor(x / (2 * PI) + 0.5) * 2 * PI;
  if (a > PI / 2) a = PI - a;
  else if (a < -PI / 2) a = -PI - a;
  const s = a * a;
  return a * (1 - (s / 6) * (1 - (s / 20) * (1 - (s / 42) * (1 - (s / 72) * (1 - s / 110)))));
}

export const dcos = (x: number) => dsin(x + PI / 2);

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
