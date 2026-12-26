/** Масштаб символов на больших экранах. Окно настроек и обои – страницы одной программы, хранилище у них общее. */

export type CellScale = "auto" | "normal" | "large" | "xlarge";

export interface DisplayOptions {
  cellScale: CellScale;
}

export const DISPLAY_DEFAULTS: DisplayOptions = { cellScale: "auto" };

const KEY = "aquacode-display";
const SCALES: readonly CellScale[] = ["auto", "normal", "large", "xlarge"];

/** Самая широкая ячейка атласа (src/renderer/atlas.ts) */
const MAX_CELL_WIDTH = 24;
/** Ширина экрана, под которую подобраны обычные размеры ячеек */
const REFERENCE_WIDTH = 1920;
/** Запасная ширина ячейки, если качество пришло испорченным: обычное качество */
const FALLBACK_CELL = 10;

const isScale = (value: unknown): value is CellScale => SCALES.includes(value as CellScale);

export function loadDisplay(): DisplayOptions {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { cellScale?: unknown } | null;
    if (isScale(saved?.cellScale)) return { cellScale: saved.cellScale };
  } catch {
    // Испорченная запись или недоступное хранилище – начинаем с обычного режима
  }
  return { ...DISPLAY_DEFAULTS };
}

export function saveDisplay(value: DisplayOptions): void {
  try {
    const cellScale = isScale(value?.cellScale) ? value.cellScale : DISPLAY_DEFAULTS.cellScale;
    localStorage.setItem(KEY, JSON.stringify({ cellScale }));
  } catch {
    // Хранилище недоступно – настройка действует до закрытия страницы
  }
}

/** Срабатывает, когда настройки изменила другая страница. */
export function watchDisplay(changed: (value: DisplayOptions) => void): void {
  window.addEventListener("storage", (e) => {
    if (e.key === KEY || e.key === null) changed(loadDisplay());
  });
}

/**
 * Желаемая ширина ячейки в физических пикселях; точный размер атласа подбирает nearestCell.
 * auto повторяет нынешнее поведение на экранах шириной 1920 и увеличивает символы на более широких.
 */
export function cellWidthFor(qualityCell: number, dpr: number, physicalWidth: number, mode: CellScale): number {
  const cell = Number.isFinite(qualityCell) && qualityCell > 0 ? qualityCell : FALLBACK_CELL;
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const width = Number.isFinite(physicalWidth) && physicalWidth > 0 ? physicalWidth : 0;
  const base = cell * ratio;
  const scale: CellScale = isScale(mode) ? mode : "auto";
  const auto = width > 0 ? Math.max(base, (cell * width) / REFERENCE_WIDTH) : base;
  let desired: number;
  switch (scale) {
    case "normal":
      desired = base;
      break;
    case "large":
      desired = base * 1.5;
      break;
    case "xlarge":
      desired = base * 2;
      break;
    default:
      desired = auto;
      break;
  }
  // Умножение на огромных числах может дать бесконечность – тогда берём обычную ширину
  if (!Number.isFinite(desired)) desired = Number.isFinite(base) ? base : MAX_CELL_WIDTH;
  return Math.min(MAX_CELL_WIDTH, desired);
}
