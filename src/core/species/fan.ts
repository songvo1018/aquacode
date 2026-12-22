import { clamp01, createRng, dcos, dsin, smoothstep } from "../random";
import { PART_BRANCH, PART_TIP, type Part } from "../types";
import { strand, type Point, type SpeciesForm } from "./form";

const STEPS = 9;

/** Веер: рёбра расходятся в одной плоскости и связаны перемычками */
export const fan: SpeciesForm = (seed, lean) => {
  const rng = createRng(seed);
  const height = rng.range(0.27, 0.36);
  const open = rng.range(0.95, 1.25);
  const stem = rng.range(0.03, 0.05);
  const count = 11 + rng.int(5);
  const ribs = Array.from({ length: count }, (_, i) => {
    const side = (i / (count - 1)) * 2 - 1;
    const angle = side * open + lean + rng.range(-0.03, 0.03);
    const length = height * (1 - 0.3 * side * side) * rng.range(0.88, 1.08);
    const points: Point[] = [{ x: 0, y: stem }];
    let { x, y } = points[0];
    for (let k = 1; k <= STEPS; k++) {
      const a = angle * (0.8 + (0.3 * k) / STEPS) + rng.range(-0.06, 0.06);
      x += (dsin(a) * length) / STEPS;
      y += (dcos(a) * length) / STEPS;
      points.push({ x, y });
    }
    return { points, breakAt: rng.range(0.25, 1.5), z: rng.range(0.45, 0.8) };
  });
  // Перемычки держатся не все: сетка живая, а не чертёж
  const links: { rib: number; at: number; breakAt: number }[] = [];
  for (let rib = 0; rib + 1 < count; rib++)
    for (let at = 2; at <= STEPS; at++) if (rng.next() < 0.72) links.push({ rib, at, breakAt: rng.range(0.05, 1.05) });

  return (age) => {
    const parts: Part[] = [];
    const grown = 0.1 + 0.9 * age.growth;
    const bleach = smoothstep(0, 0.75, age.decline);
    const sway = (y: number) => clamp01(y / 0.36) * 1.7 * (1 - 0.8 * age.decline);
    const thin = 0.5 + 0.5 * age.growth;
    const reachOf = (i: number) => {
      const lost = clamp01((age.decline - ribs[i].breakAt * 0.6) / 0.4);
      return grown * (1 - 0.65 * lost);
    };
    strand(parts, [{ x: 0, y: 0 }, { x: 0, y: stem }], 1, { r0: 0.0125 * thin, r1: 0.009 * thin, z: 0.7, kind: PART_BRANCH, bleach, sway });
    ribs.forEach((rib, i) => {
      strand(parts, rib.points, reachOf(i), {
        r0: 0.0062 * thin, r1: 0.002, z: rib.z, kind: PART_BRANCH, tip: age.decline < 0.5 ? PART_TIP : undefined, bleach, sway,
      });
    });
    for (const { rib, at, breakAt } of links) {
      if (age.decline > breakAt) continue;
      const t = clamp01((Math.min(reachOf(rib), reachOf(rib + 1)) * STEPS - at) * 1.5);
      if (t <= 0) continue;
      strand(parts, [ribs[rib].points[at], ribs[rib + 1].points[at]], t, { r0: 0.002, r1: 0.002, z: 0.4, kind: PART_BRANCH, bleach, sway });
    }
    return parts;
  };
};
