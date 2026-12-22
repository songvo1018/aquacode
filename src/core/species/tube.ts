import { clamp01, createRng, lerp, smoothstep } from "../random";
import { PART_BRANCH, PART_GROOVE, PART_POLYP, PART_TIP, type Part } from "../types";
import { capsule, strand, type Point, type SpeciesForm } from "./form";

/** Трубчатый: тесная группа вертикальных трубок с открытыми устьями */
export const tube: SpeciesForm = (seed, lean) => {
  const rng = createRng(seed);
  const count = 5 + rng.int(4);
  const tubes = Array.from({ length: count }, (_, i) => {
    const spread = count === 1 ? 0 : i / (count - 1) - 0.5;
    const height = rng.range(0.13, 0.31) * (1 - 0.7 * spread * spread);
    const tilt = spread * 0.45 + lean + rng.range(-0.06, 0.06);
    const bend = rng.range(-0.012, 0.012);
    const foot = spread * 0.13 + rng.range(-0.006, 0.006);
    const points: Point[] = Array.from({ length: 6 }, (_, k) => {
      const t = k / 5;
      return { x: foot + tilt * height * t + bend * t * (1 - t) * 4, y: 0.012 + height * t };
    });
    return {
      points,
      r: rng.range(0.0125, 0.019),
      birth: rng.range(0, 0.35),
      z: rng.range(0.3, 0.95),
      crumble: rng.range(0.15, 0.6),
      fringe: Array.from({ length: 3 }, () => rng.range(-1, 1)),
    };
  });
  // Первая трубка есть уже у ростка
  tubes[count >> 1].birth = 0;
  tubes.sort((a, b) => a.z - b.z);

  return (age) => {
    const parts: Part[] = [];
    const sway = (y: number) => clamp01(y / 0.42) * 0.7;
    for (const t of tubes) {
      const g = clamp01((0.1 + 0.9 * age.growth - t.birth) / (1 - t.birth));
      if (g <= 0) continue;
      const bleach = smoothstep(0, 0.8, age.decline);
      const reach = g * (1 - t.crumble * smoothstep(0.35, 1, age.decline));
      const r = t.r * (0.45 + 0.55 * g);
      strand(parts, t.points, reach, { r0: r * 0.82, r1: r, z: t.z, kind: PART_BRANCH, bleach, sway });
      const f = Math.min(4.999, reach * 5);
      const i = Math.floor(f);
      const x = lerp(t.points[i].x, t.points[i + 1].x, f - i);
      const y = lerp(t.points[i].y, t.points[i + 1].y, f - i);
      const look = { z: t.z, bleach };
      capsule(parts, { x: x - r * 0.75, y: y + r * 0.7 }, { x: x + r * 0.75, y: y + r * 0.7 }, r * 0.5, r * 0.5, { ...look, kind: PART_TIP }, sway);
      capsule(parts, { x: x - r * 0.5, y: y + r * 0.8 }, { x: x + r * 0.5, y: y + r * 0.8 }, r * 0.36, r * 0.36, { ...look, kind: PART_GROOVE }, sway);
      // Венчик над устьем живой трубки
      const open = age.bloom * (1 - age.decline * 2);
      if (open > 0)
        for (const at of t.fringe) {
          const p = { x: x + at * r * 1.3, y: y + r * (1.6 + open * (1.4 - at * at)) };
          capsule(parts, p, p, 0.002, 0.002, { ...look, kind: PART_POLYP }, sway);
        }
    }
    return parts;
  };
};
