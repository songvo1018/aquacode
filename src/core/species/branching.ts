import { clamp01, createRng, dcos, dsin, lerp, smoothstep, type Rng } from "../random";
import type { CoralAge } from "./form";
import { PART_BRANCH, PART_DEBRIS, PART_POLYP, PART_TIP, type Part } from "../types";

/** Ветвистый коралл. Взрослая форма строится один раз, возраст лишь раскрывает её. */

const STEPS = 5;
const MAX_LEVEL = 5;
const LENGTH = [0.118, 0.1, 0.082, 0.066, 0.052, 0.04];
const RADIUS = [0.018, 0.0145, 0.0112, 0.0075, 0.005, 0.0036];
/** Ветка не растёт туда, где уже тесно */
const CLEARANCE = [0.02, 0.03, 0.03, 0.026, 0.022, 0.018];

interface Point { x: number; y: number }

interface Polyp { at: number; side: number; threshold: number }

interface Branch {
  level: number;
  points: Point[]; // y вверх от основания
  angle: number; // в конце ветки, 0 – вверх
  length: number;
  birth: number;
  duration: number;
  z: number;
  /** Доля угасания, при которой ветка обламывается. 2 – никогда */
  breakAt: number;
  terminal: boolean;
  polyps: Polyp[];
  debris: { keep: boolean; dx: number; tilt: number; depth: number };
}

export interface BranchingForm { branches: Branch[] }

function trace(rng: Rng, from: Point, angle: number, length: number) {
  const points = [from];
  let a = angle;
  let { x, y } = from;
  for (let i = 0; i < STEPS; i++) {
    a = a * 0.93 + rng.range(-0.17, 0.17);
    x += (dsin(a) * length) / STEPS;
    y += (dcos(a) * length) / STEPS;
    points.push({ x, y });
  }
  return { points, angle: a };
}

export function buildBranchingForm(seed: number, lean: number): BranchingForm {
  const rng = createRng(seed);
  const branches: Branch[] = [];

  const crowded = (points: Point[], level: number, parent: Branch | null) => {
    const min = CLEARANCE[level] * CLEARANCE[level];
    for (const b of branches) {
      if (b === parent) continue;
      for (const q of b.points) {
        for (let i = 3; i < points.length; i++) {
          const dx = q.x - points[i].x;
          const dy = q.y - points[i].y;
          if (dx * dx + dy * dy < min) return true;
        }
      }
    }
    return false;
  };

  const grow = (parent: Branch | null, from: Point, angle: number, level: number, attach: number) => {
    const length = LENGTH[level] * rng.range(0.8, 1.2);
    for (let attempt = 0; attempt < 5; attempt++) {
      const spread = attempt === 0 ? 0 : rng.range(-0.55, 0.55);
      const path = trace(rng, from, angle + spread, length);
      const end = path.points[STEPS];
      if (end.y < 0.025 || crowded(path.points, level, parent)) continue;

      const own =
        level >= 4 ? rng.range(0.08, 0.95) : level === 3 ? rng.range(0.35, 1.3) : level === 2 ? rng.range(0.7, 1.8) : 2;
      const inherited = parent ? parent.breakAt : 2;
      const threshold = Math.min(own, inherited);
      const polyps: Polyp[] = [];
      if (level >= 2) {
        const n = 3 + rng.int(4);
        for (let i = 0; i < n; i++) {
          polyps.push({ at: rng.range(0.15, 1), side: rng.next() < 0.5 ? -1 : 1, threshold: rng.next() });
        }
      }
      branches.push({
        level,
        points: path.points,
        angle: path.angle,
        length,
        birth: parent ? parent.birth + parent.duration * attach : rng.range(0, 0.12),
        duration: length * rng.range(0.9, 1.25),
        z: parent ? clamp01(parent.z + rng.range(-0.22, 0.22)) : rng.range(0.25, 0.85),
        breakAt: threshold > 0.86 ? 2 : threshold,
        terminal: true,
        polyps,
        debris: {
          keep: rng.next() < 0.55,
          dx: rng.range(-0.05, 0.05),
          tilt: rng.range(-0.35, 0.35),
          depth: rng.range(0.004, 0.035),
        },
      });
      return;
    }
  };

  const stems = 3 + rng.int(3);
  for (let i = 0; i < stems; i++) {
    const t = stems === 1 ? 0 : i / (stems - 1) - 0.5;
    grow(null, { x: t * 0.05, y: 0 }, t * 1.9 + lean + rng.range(-0.12, 0.12), 0, 0);
  }

  // Обход в ширину: сначала крупные ветки занимают место, потом мелкие
  for (let i = 0; i < branches.length; i++) {
    const b = branches[i];
    if (b.level === MAX_LEVEL) continue;
    const before = branches.length;
    const open = rng.range(0.32, 0.62);
    const end = b.points[STEPS];
    grow(b, end, b.angle - open, b.level + 1, 1);
    grow(b, end, b.angle + open * rng.range(0.7, 1.2), b.level + 1, 1);
    if (rng.next() < 0.55) {
      const side = rng.next() < 0.5 ? -1 : 1;
      const at = 2 + rng.int(2);
      grow(b, b.points[at], b.angle + side * rng.range(0.7, 1.0), Math.min(MAX_LEVEL, b.level + 2), at / STEPS);
    }
    b.terminal = branches.length === before;
  }

  // Последняя веточка заканчивает расти ровно к взрослому возрасту
  let last = 0;
  for (const b of branches) last = Math.max(last, b.birth + b.duration);
  for (const b of branches) {
    b.birth /= last;
    b.duration /= last;
  }
  return { branches };
}

/** @param groundOffset высота дна относительно основания, вверх положительная */
export function branchingParts(form: BranchingForm, age: CoralAge, groundOffset: (dx: number) => number): Part[] {
  const growth = 0.05 + 0.95 * age.growth;
  const parts: Part[] = [];
  const swayAt = (y: number) => clamp01(y / 0.42);

  for (const b of form.branches) {
    const progress = clamp01((growth - b.birth) / b.duration);
    if (progress <= 0) continue;
    const maturity = smoothstep(0, 1, (growth - b.birth) / Math.max(0.12, 1 - b.birth));
    // Угасание начинается с тонких концов
    const bleach = smoothstep(0, 0.75, age.decline * (1 + b.level * 0.12));
    const thin = (0.42 + 0.58 * maturity) * (1 - 0.18 * age.decline);
    const r0 = RADIUS[b.level] * thin;
    const r1 = RADIUS[Math.min(MAX_LEVEL, b.level + 1)] * thin;

    const fall = clamp01((age.decline - b.breakAt) / 0.12);
    if (fall > 0) {
      const a = b.points[0];
      const c = b.points[STEPS];
      const half = (b.length / 2) * lerp(1, 0.55, fall);
      const mx = (a.x + c.x) / 2 + b.debris.dx * fall;
      const my = lerp((a.y + c.y) / 2, groundOffset(mx) - b.debris.depth, fall * fall);
      if (!b.debris.keep && fall >= 1) continue;
      const len = Math.sqrt((c.x - a.x) * (c.x - a.x) + (c.y - a.y) * (c.y - a.y)) || 1;
      const dirX = c.x < a.x ? -1 : 1;
      let ux = lerp((c.x - a.x) / len, dirX * dcos(b.debris.tilt), fall);
      let uy = lerp((c.y - a.y) / len, dsin(b.debris.tilt), fall);
      const n = Math.sqrt(ux * ux + uy * uy) || 1;
      ux /= n;
      uy /= n;
      const shrink = b.debris.keep ? 1 : 1 - fall;
      parts.push({
        x0: mx - ux * half * shrink, y0: -(my - uy * half * shrink),
        x1: mx + ux * half * shrink, y1: -(my + uy * half * shrink),
        r0, r1, z: b.z, kind: PART_DEBRIS, bleach: Math.max(bleach, fall),
        sway0: 0, sway1: 0,
      });
      continue;
    }

    const reach = progress * STEPS;
    for (let i = 0; i < reach; i++) {
      const t = Math.min(1, reach - i);
      const p = b.points[i];
      const q = b.points[i + 1];
      const x1 = lerp(p.x, q.x, t);
      const y1 = lerp(p.y, q.y, t);
      const isTip = i + 1 >= reach && (b.terminal || progress < 1);
      parts.push({
        x0: p.x, y0: -p.y, x1, y1: -y1,
        r0: lerp(r0, r1, i / STEPS), r1: lerp(r0, r1, (i + t) / STEPS),
        z: b.z, kind: isTip ? PART_TIP : PART_BRANCH, bleach,
        sway0: swayAt(p.y), sway1: swayAt(y1),
      });
    }

    const open = age.bloom * (1 - age.decline * 1.6);
    for (const polyp of b.polyps) {
      if (polyp.threshold >= open || polyp.at > progress) continue;
      const f = Math.min(STEPS - 0.001, polyp.at * STEPS);
      const i = Math.floor(f);
      const p = b.points[i];
      const q = b.points[i + 1];
      const len = Math.sqrt((q.x - p.x) * (q.x - p.x) + (q.y - p.y) * (q.y - p.y)) || 1;
      const off = (r0 + 0.0075) * polyp.side;
      const x = lerp(p.x, q.x, f - i) + ((q.y - p.y) / len) * off;
      const y = lerp(p.y, q.y, f - i) - ((q.x - p.x) / len) * off;
      parts.push({
        x0: x, y0: -y, x1: x, y1: -y, r0: 0.002, r1: 0.002,
        z: b.z - 1, kind: PART_POLYP, bleach, sway0: swayAt(y), sway1: swayAt(y),
      });
    }
  }
  return parts.sort((a, b) => a.z - b.z);
}
