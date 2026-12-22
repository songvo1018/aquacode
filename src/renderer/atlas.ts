/** Собственный растровый атлас: глифы рисуются по пикселям, без шрифтов и сглаживания. */

export const ATLAS_COLUMNS = 32;
export const ATLAS_ROWS = 10;

/** Номера глифов. Те же числа используются в шейдере ячеек. */
export const G = {
  space: 0, light: 1, medium: 2, dark: 3, full: 4,
  slash: 5, backslash: 6, pipe: 7, dash: 8, underscore: 9, overline: 10,
  parenL: 11, parenR: 12, star: 13, dot: 14, comma: 15, colon: 16, equals: 17, o: 18,
  /** 256 глифов: бит = x + y * 2 */
  braille: 32,
} as const;

export interface CellSize { w: number; h: number }

export const CELL_SIZES: readonly CellSize[] = [
  { w: 8, h: 16 }, { w: 10, h: 20 }, { w: 12, h: 24 },
  { w: 16, h: 32 }, { w: 20, h: 40 }, { w: 24, h: 48 },
];

/** Готовый размер, ближайший к нужному физическому */
export function nearestCell(physicalWidth: number): CellSize {
  return CELL_SIZES.reduce((a, b) => (Math.abs(b.w - physicalWidth) < Math.abs(a.w - physicalWidth) ? b : a));
}

export function buildAtlas(cell: CellSize): { data: Uint8Array; width: number; height: number } {
  // Версии ×2 – точное удвоение пикселей
  const k = cell.w >= 16 ? 2 : 1;
  const w = cell.w / k;
  const h = cell.h / k;
  const width = cell.w * ATLAS_COLUMNS;
  const height = cell.h * ATLAS_ROWS;
  const data = new Uint8Array(width * height);

  const glyph = (index: number, on: (x: number, y: number) => boolean) => {
    const ox = (index % ATLAS_COLUMNS) * cell.w;
    const oy = Math.floor(index / ATLAS_COLUMNS) * cell.h;
    for (let y = 0; y < cell.h; y++)
      for (let x = 0; x < cell.w; x++)
        if (on(Math.floor(x / k), Math.floor(y / k))) data[(oy + y) * width + ox + x] = 255;
  };

  const cx = w / 2;
  const cy = h / 2;
  const near = (x: number, c: number) => x >= c - 1 && x < c + 1;

  glyph(G.light, (x, y) => x % 2 === 0 && y % 2 === 0);
  glyph(G.medium, (x, y) => (x + y) % 2 === 0);
  glyph(G.dark, (x, y) => !(x % 2 === 1 && y % 2 === 1));
  glyph(G.full, () => true);
  // Наклонные идут из угла в угол и стыкуются с соседними ячейками
  glyph(G.slash, (x, y) => near(x, Math.round(w - ((y + 0.5) * w) / h)));
  glyph(G.backslash, (x, y) => near(x, Math.round(((y + 0.5) * w) / h)));
  glyph(G.pipe, (x) => near(x, cx));
  glyph(G.dash, (_, y) => near(y, cy));
  glyph(G.underscore, (_, y) => y >= h - 2);
  glyph(G.overline, (_, y) => y < 2);
  const bow = (y: number) => Math.round(((y + 0.5 - cy) / cy) ** 2 * w * 0.38);
  glyph(G.parenL, (x, y) => near(x, Math.round(w * 0.32) + bow(y)));
  glyph(G.parenR, (x, y) => near(x, Math.round(w * 0.68) - bow(y)));
  glyph(G.star, (x, y) => {
    const dx = Math.abs(x + 0.5 - cx);
    const dy = Math.abs(y + 0.5 - cy);
    const r = w * 0.42;
    return (dx < 1 && dy < r) || (dy < 1 && dx < r) || (Math.abs(dx - dy) < 1 && dx < r * 0.75);
  });
  glyph(G.dot, (x, y) => near(x, cx) && y >= h - 4 && y < h - 2);
  glyph(G.comma, (x, y) => near(x, cx - (y >= h - 2 ? 1 : 0)) && y >= h - 5);
  glyph(G.colon, (x, y) => near(x, cx) && (near(y, h * 0.35) || near(y, h * 0.7)));
  glyph(G.equals, (_, y) => near(y, Math.round(h * 0.38)) || near(y, Math.round(h * 0.62)));
  glyph(G.o, (x, y) => {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    return d < w * 0.42 && d > w * 0.42 - 2;
  });

  const dotW = w / 2;
  const dotH = h / 4;
  const size = Math.max(2, Math.floor(w / 4));
  for (let mask = 0; mask < 256; mask++) {
    glyph(G.braille + mask, (x, y) => {
      const col = Math.floor(x / dotW);
      const row = Math.floor(y / dotH);
      if (!((mask >> (col + row * 2)) & 1)) return false;
      const lx = x - Math.floor(col * dotW + (dotW - size) / 2);
      const ly = y - Math.floor(row * dotH + (dotH - size) / 2);
      return lx >= 0 && lx < size && ly >= 0 && ly < size;
    });
  }
  return { data, width, height };
}
