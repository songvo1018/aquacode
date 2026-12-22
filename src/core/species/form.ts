import { clamp01, lerp } from "../random";
import type { Part } from "../types";

export interface CoralAge {
  /** 0–1: от ростка до взрослого */
  growth: number;
  /** 0–1: сколько полипов раскрыто */
  bloom: number;
  /** 0–1: угасание */
  decline: number;
}

/**
 * Правило роста вида. Взрослая форма строится один раз, возвращённая функция показывает её в нужном возрасте.
 * groundOffset – высота дна относительно основания, вверх положительная
 */
export type SpeciesForm = (seed: number, lean: number) => (age: CoralAge, groundOffset: (dx: number) => number) => Part[];

/** y вверх от основания */
export interface Point { x: number; y: number }

interface Style {
  r0: number; r1: number;
  z: number; kind: number; bleach: number;
  /** Вид последнего отрезка */
  tip?: number;
  sway: (y: number) => number;
}

/** Ломаная, выросшая на долю progress своей длины */
export function strand(parts: Part[], points: readonly Point[], progress: number, style: Style): void {
  const steps = points.length - 1;
  const reach = clamp01(progress) * steps;
  for (let i = 0; i < reach; i++) {
    const t = Math.min(1, reach - i);
    const a = points[i];
    const b = points[i + 1];
    const x1 = lerp(a.x, b.x, t);
    const y1 = lerp(a.y, b.y, t);
    parts.push({
      x0: a.x, y0: -a.y, x1, y1: -y1,
      r0: lerp(style.r0, style.r1, i / steps), r1: lerp(style.r0, style.r1, (i + t) / steps),
      z: style.z, kind: style.tip !== undefined && i + 1 >= reach ? style.tip : style.kind, bleach: style.bleach,
      sway0: style.sway(a.y), sway1: style.sway(y1),
    });
  }
}

/** Одна капсула */
export function capsule(
  parts: Part[], a: Point, b: Point, r0: number, r1: number,
  look: { z: number; kind: number; bleach: number }, sway: (y: number) => number = () => 0,
): void {
  parts.push({ x0: a.x, y0: -a.y, x1: b.x, y1: -b.y, r0, r1, ...look, sway0: sway(a.y), sway1: sway(b.y) });
}
