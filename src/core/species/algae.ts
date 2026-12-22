import { clamp01, createRng, dcos, dsin, smoothstep } from "../random";
import { PART_BRANCH, PART_RIBBON, type Part } from "../types";
import { strand, type Point, type SpeciesForm } from "./form";

const STEPS = 12;

/** Водоросли: длинные ленты с листочками, сильнее всех реагируют на течение */
export const algae: SpeciesForm = (seed, lean) => {
  const rng = createRng(seed);
  const count = 5 + rng.int(3);
  const ribbons = Array.from({ length: count }, (_, i) => {
    const spread = i / (count - 1) - 0.5;
    const length = rng.range(0.24, 0.5) * (1 - 0.5 * Math.abs(spread));
    const phase = rng.range(0, 6);
    const points: Point[] = [{ x: spread * 0.19 + rng.range(-0.008, 0.008), y: 0 }];
    let { x, y } = points[0];
    for (let k = 1; k <= STEPS; k++) {
      const a = spread * 0.25 + lean * 0.6 + 0.24 * dsin(phase + k * 0.85);
      x += (dsin(a) * length) / STEPS;
      y += (dcos(a) * length) / STEPS;
      points.push({ x, y });
    }
    const leaves = Array.from({ length: 4 }, (_, k) => ({ at: 2 + k * 3 - (k > 2 ? 1 : 0), side: (k & 1 ? 1 : -1) * rng.range(0.7, 1.2), fade: rng.next() }));
    return { points, leaves, birth: rng.range(0, 0.4), z: rng.range(0.3, 1), stub: rng.range(0.1, 0.3), fade: rng.range(0, 0.4) };
  });
  ribbons[count >> 1].birth = 0;
  ribbons.sort((a, b) => a.z - b.z);

  return (age) => {
    const parts: Part[] = [];
    const sway = (y: number) => clamp01(y / 0.42) * 2.5;
    const bleach = smoothstep(0, 0.85, age.decline);
    for (const s of ribbons) {
      const g = clamp01((0.07 + 0.93 * age.growth - s.birth) / (1 - s.birth));
      if (g <= 0) continue;
      const lost = smoothstep(s.fade, s.fade + 0.6, age.decline);
      const reach = g * (1 - (1 - s.stub) * lost);
      strand(parts, s.points, reach, { r0: 0.0075, r1: 0.003, z: s.z, kind: PART_RIBBON, bleach, sway });
      for (const leaf of s.leaves) {
        const open = clamp01(reach * STEPS - leaf.at) * (leaf.fade < age.decline * 1.3 ? 0 : 1);
        if (open <= 0) continue;
        const p = s.points[leaf.at];
        strand(parts, [p, { x: p.x + leaf.side * 0.017, y: p.y + 0.013 }], open, { r0: 0.002, r1: 0.002, z: s.z, kind: PART_BRANCH, bleach, sway });
      }
    }
    return parts;
  };
};
