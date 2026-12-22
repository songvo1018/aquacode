import type { CoralShape } from "../core/types";

/** Точка и размеры в долях высоты сцены */
export interface View { aspect: number; /** Сдвиг дальней гряды */ parallax: number }
export interface Box { left: number; top: number; right: number; bottom: number }

const shift = (shape: CoralShape, view: View) =>
  shape.x * view.aspect - (shape.layer === 0 ? view.parallax : shape.layer === 1 ? view.parallax / 2 : 0);

/** Коралл под точкой: ближний из тех, в которые попали, иначе самый близкий в пределах допуска. */
export function pick(shapes: readonly CoralShape[], x: number, y: number, view: View, tolerance: number): CoralShape | null {
  let best: CoralShape | null = null;
  let nearest = tolerance;
  const front = shapes.map((shape, i) => ({ shape, i })).sort((a, b) => b.shape.layer - a.shape.layer || b.i - a.i);
  for (const { shape } of front) {
    const px = x - shift(shape, view);
    const py = y - shape.y;
    for (const p of shape.parts) {
      const dx = p.x1 - p.x0;
      const dy = p.y1 - p.y0;
      const len = dx * dx + dy * dy;
      const t = len > 0 ? Math.min(1, Math.max(0, ((px - p.x0) * dx + (py - p.y0) * dy) / len)) : 0;
      const d = Math.hypot(px - p.x0 - dx * t, py - p.y0 - dy * t) - (p.r0 + (p.r1 - p.r0) * t);
      if (d <= 0) return shape;
      if (d < nearest) {
        nearest = d;
        best = shape;
      }
    }
  }
  return best;
}

export function boxOf(shape: CoralShape, view: View): Box {
  const box = { left: 0, top: 0, right: 0, bottom: 0 };
  for (const p of shape.parts) {
    const r = Math.max(p.r0, p.r1);
    box.left = Math.min(box.left, p.x0 - r, p.x1 - r);
    box.right = Math.max(box.right, p.x0 + r, p.x1 + r);
    box.top = Math.min(box.top, p.y0 - r, p.y1 - r);
  }
  const x = shift(shape, view);
  return { left: x + box.left, right: x + box.right, top: shape.y + box.top, bottom: shape.y + box.bottom };
}
