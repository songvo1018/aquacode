/** Режимы качества из раздела 11 требований. */
export type Quality = "quiet" | "normal" | "detailed";

export interface QualityMode {
  /** Кадров в секунду */
  fps: number;
  /** Ширина ячейки в физических пикселях; высота вдвое больше */
  cell: number;
}

export const QUALITIES: Record<Quality, QualityMode> = {
  quiet: { fps: 12, cell: 12 },
  normal: { fps: 20, cell: 10 },
  detailed: { fps: 30, cell: 8 },
};

export const qualityOf = (name: unknown): QualityMode =>
  QUALITIES[name === "quiet" || name === "detailed" ? name : "normal"];
