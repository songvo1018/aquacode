import { clamp01, createRng, dcos, dsin, smoothstep } from "../random";
import { PART_BRANCH, PART_BULB, PART_DOME, type Part } from "../types";
import { capsule, strand, type Point, type SpeciesForm } from "./form";

const STEPS = 6;

/** Анемон: короткое тело и подвижные щупальца. Мягкий, поэтому после него остаётся только осевшее тело. */
export const anemone: SpeciesForm = (seed, lean) => {
  const rng = createRng(seed);
  const height = rng.range(0.028, 0.045);
  const body = rng.range(0.028, 0.038);
  const count = 17 + rng.int(9);
  const tentacles = Array.from({ length: count }, (_, i) => {
    const side = (i / (count - 1)) * 2 - 1;
    const length = rng.range(0.08, 0.17) * (1 - 0.2 * side * side);
    const angle = side * 1.35 + lean + rng.range(-0.12, 0.12);
    const curl = side * rng.range(0.1, 0.7) + rng.range(-0.55, 0.55);
    const points: Point[] = [{ x: side * body * 0.95, y: height + body * 0.45 * (1 - side * side) }];
    let { x, y } = points[0];
    for (let k = 1; k <= STEPS; k++) {
      const a = angle * (0.55 + (0.45 * k) / STEPS) + (curl * k) / STEPS;
      x += (dsin(a) * length) / STEPS;
      y += (dcos(a) * length) / STEPS;
      points.push({ x, y });
    }
    return { points, birth: rng.range(0, 0.5), z: rng.range(0.35, 1), fade: rng.range(0.1, 0.8) };
  });
  tentacles[count >> 1].birth = 0;
  tentacles.sort((a, b) => a.z - b.z);

  return (age) => {
    const parts: Part[] = [];
    const g = 0.18 + 0.82 * age.growth;
    const slump = 1 - 0.55 * smoothstep(0.3, 1, age.decline);
    const bleach = smoothstep(0, 0.8, age.decline);
    const r = body * g;
    const top = height * g * slump;
    capsule(parts, { x: 0, y: 0 }, { x: 0, y: top }, r * 1.25, r * 0.85, { z: 0.55, kind: PART_DOME, bleach });
    const sway = (y: number) => clamp01((y - height * 0.6) / 0.16) * 1.75;
    for (const t of tentacles) {
      const own = clamp01((age.growth - t.birth) / (1 - t.birth));
      const left = 1 - smoothstep(t.fade, t.fade + 0.2, age.decline);
      const reach = (0.25 + 0.75 * own) * left;
      if (reach < 0.08 || (own <= 0 && t.birth > 0)) continue;
      const points = t.points.map((p) => ({ x: p.x * g, y: p.y * g * slump }));
      strand(parts, points, reach, {
        r0: 0.0042 * g, r1: 0.002, z: t.z, kind: PART_BRANCH, tip: PART_BULB, bleach, sway: (y) => sway(y / g),
      });
    }
    return parts;
  };
};
