import { createRng, dcos, dsin, hash } from "./random";
import { capsule } from "./species/form";
import { PART_BRANCH, PART_BULB, PART_DOME, PART_GROOVE, type ObjectData, type ObjectType, type Part } from "./types";

/** Три плоскости глубины, как у рыб и ежей. */
export const OBJECT_LAYERS = 3;
export const MAX_OBJECTS = 8;

/** Масштаб объекта по плоскостям: дальний меньше, ближний крупнее. */
const OBJECT_SCALE = [0.68, 0.85, 1.05] as const;
const OBJECT_COLORS: Record<ObjectType, readonly number[]> = {
  castle: [13],
  shell: [27, 14],
  bell: [24, 31],
};

/** По одному объекту каждого вида: замок в средней плоскости, раковина в ближней, колокол в дальней. */
export function defaultObjects(rootSeed: number): ObjectData[] {
  const rng = createRng(hash(rootSeed, "objects"));
  const specs = [
    { type: "castle", x: 0.10, layer: 1 },
    { type: "shell", x: 0.80, layer: 2 },
    { type: "bell", x: 0.25, layer: 0 },
  ] as const;
  return specs.map((s, i) => {
    const colors = OBJECT_COLORS[s.type];
    return {
      id: `o${i + 1}`,
      type: s.type,
      x: s.x,
      layer: s.layer,
      colorSlot: colors[rng.int(colors.length)],
      variant: rng.int(0xffffffff),
      size: rng.range(0.9, 1.1),
    };
  });
}

/** Геометрия декоративного объекта в локальных координатах от дна. */
export function objectParts(rootSeed: number, object: ObjectData): Part[] {
  const rng = createRng(hash(rootSeed, "object", object.id, object.variant));
  const scale = object.size * (OBJECT_SCALE[object.layer] ?? 1);
  const parts: Part[] = [];

  if (object.type === "castle") {
    // Стена, три башни, зубцы и тёмный проём ворот.
    const wall = 0.032 * scale;
    capsule(parts, { x: -0.10 * scale, y: 0.035 * scale }, { x: 0.10 * scale, y: 0.035 * scale }, wall, wall, {
      z: 0.45, kind: PART_DOME, bleach: 0,
    });
    const towers: readonly [number, number, number][] = [
      [-0.09, 0.17 + rng.range(-0.008, 0.008), 0.030],
      [0.09, 0.17 + rng.range(-0.008, 0.008), 0.030],
      [0, 0.22 + rng.range(-0.006, 0.008), 0.036],
    ];
    for (const [x, top, radius] of towers) {
      capsule(parts, { x: x * scale, y: 0 }, { x: x * scale, y: top * scale }, radius * scale, radius * 0.82 * scale, {
        z: 0.62, kind: PART_DOME, bleach: 0,
      });
      const count = x === 0 ? 3 : 2;
      for (let i = 0; i < count; i++) {
        const bx = x + (i - (count - 1) / 2) * radius * 0.9;
        const by = top + 0.004;
        capsule(
          parts,
          { x: bx * scale, y: by * scale },
          { x: bx * scale, y: (by + 0.026) * scale },
          0.0095 * scale,
          0.008 * scale,
          { z: 0.72, kind: PART_BRANCH, bleach: 0 },
        );
      }
    }
    capsule(parts, { x: 0, y: 0.028 * scale }, { x: 0, y: 0.105 * scale }, 0.022 * scale, 0.020 * scale, {
      z: 0.9, kind: PART_GROOVE, bleach: 0,
    });
    capsule(parts, { x: 0, y: 0.145 * scale }, { x: 0, y: 0.165 * scale }, 0.018 * scale, 0.018 * scale, {
      z: 0.9, kind: PART_GROOVE, bleach: 0,
    });
    return parts;
  }

  if (object.type === "shell") {
    // Спиральная раковина: витки растут и утолщаются к устью.
    const turns = rng.range(2.15, 2.6);
    const spin = rng.range(0, Math.PI * 2);
    const steps = 32;
    const centerY = 0.065 * scale;
    let previous: { x: number; y: number } | null = null;
    let previousRadius = 0;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const angle = spin + t * Math.PI * 2 * turns;
      const radius = (0.006 + 0.076 * Math.pow(t, 0.85)) * scale;
      const x = dsin(angle) * radius * 1.15;
      const y = centerY + dcos(angle) * radius * 0.80;
      const tube = (0.0035 + 0.0085 * t) * scale;
      if (previous) {
        capsule(parts, previous, { x, y }, previousRadius, tube, {
          z: 0.45 + 0.35 * t, kind: PART_DOME, bleach: 0,
        });
      }
      previous = { x, y };
      previousRadius = tube;
    }
    return parts;
  }

  // Колокол: купол, раструб, петля и язычок.
  const top = 0.19 + rng.range(-0.005, 0.01);
  const bottom = 0.08;
  const mouth = 0.060 + rng.range(-0.004, 0.004);
  capsule(parts, { x: 0, y: top * scale }, { x: 0, y: bottom * scale }, 0.024 * scale, mouth * scale, {
    z: 0.55, kind: PART_DOME, bleach: 0,
  });
  capsule(
    parts,
    { x: -mouth * 0.95 * scale, y: 0.035 * scale },
    { x: mouth * 0.95 * scale, y: 0.035 * scale },
    0.015 * scale,
    0.015 * scale,
    { z: 0.7, kind: PART_DOME, bleach: 0 },
  );
  capsule(parts, { x: 0, y: (top + 0.02) * scale }, { x: 0, y: (top + 0.065) * scale }, 0.010 * scale, 0.011 * scale, {
    z: 0.8, kind: PART_BULB, bleach: 0,
  });
  capsule(parts, { x: 0, y: 0.04 * scale }, { x: 0, y: 0.018 * scale }, 0.009 * scale, 0.012 * scale, {
    z: 0.9, kind: PART_BULB, bleach: 0,
  });
  return parts;
}
