import { clamp01, createRng, dcos, dsin, lerp, smoothstep } from "../random";
import { PART_DOME, PART_GROOVE, type Part } from "../types";
import { capsule, strand, type Point, type SpeciesForm } from "./form";

/** Мозговик: плотный купол из нескольких долей с извилинами */
export const brain: SpeciesForm = (seed, lean) => {
  const rng = createRng(seed);
  const wide = rng.range(0.135, 0.165);
  const tall = rng.range(0.125, 0.155);
  const lobes = Array.from({ length: 2 + rng.int(3) }, (_, i) => ({
    x: i === 0 ? lean * 0.1 : rng.range(-0.75, 0.75) * wide,
    size: i === 0 ? 1 : rng.range(0.5, 0.78),
    birth: i === 0 ? 0 : rng.range(0.1, 0.5),
    z: i === 0 ? 0.7 : rng.range(0.45, 0.95),
  })).sort((a, b) => a.z - b.z);
  // Извилины: волнистые дуги, вложенные друг в друга
  const grooves = lobes.map((lobe) => {
    const rows = Math.round(4 * lobe.size) + 1;
    return Array.from({ length: rows }, (_, row) => {
      const ring = 0.2 + (0.72 * (row + rng.range(0, 0.4))) / rows;
      const phase = rng.range(0, 6);
      const waves = rng.range(5, 9);
      const from = rng.range(-1.5, -1.1);
      const to = rng.range(1.1, 1.5);
      const points: Point[] = [];
      for (let i = 0; i <= 14; i++) {
        const a = lerp(from, to, i / 14);
        const k = ring + 0.075 * dsin(a * waves + phase);
        points.push({ x: dsin(a) * k, y: dcos(a) * k });
      }
      return { points, fades: rng.next() };
    });
  });

  return (age) => {
    const parts: Part[] = [];
    const slump = 1 - 0.14 * age.decline;
    lobes.forEach((lobe, i) => {
      const g = clamp01((age.growth - lobe.birth) / (1 - lobe.birth));
      if (g <= 0 && i > 0 && lobe.birth > 0) return;
      const k = lobe.size * (0.24 + 0.76 * smoothstep(0, 1, g));
      const h = tall * k * slump;
      const half = Math.max(0, wide * k - h);
      const x = lobe.x * (0.3 + 0.7 * age.growth);
      const bleach = smoothstep(0, 0.8, age.decline * (1 + 0.3 * (1 - lobe.size)));
      capsule(parts, { x: x - half, y: 0 }, { x: x + half, y: 0 }, h, h, { z: lobe.z, kind: PART_DOME, bleach });
      // У ростка борозд ещё нет, на скелете они глубже
      for (const groove of grooves[i]) {
        const shown = smoothstep(0.12, 0.5, g);
        if (shown <= 0) continue;
        const points = groove.points.map((p) => ({ x: x + p.x * (half + h) * 0.96, y: Math.max(0.002, p.y * h) }));
        const r = 0.0021 + 0.0012 * age.decline;
        strand(parts, points, shown, { r0: r, r1: r, z: lobe.z, kind: PART_GROOVE, bleach, sway: () => 0 });
      }
    });
    return parts;
  };
};
