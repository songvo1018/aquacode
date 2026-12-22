export interface PixelSize { w: number; h: number }

/** Точный размер в физических пикселях, чтобы символы не размывались */
export function observePixels(canvas: HTMLCanvasElement, changed: (size: PixelSize) => void): void {
  new ResizeObserver(([entry]) => {
    const exact = entry.devicePixelContentBoxSize?.[0];
    const w = exact ? exact.inlineSize : Math.round(entry.contentRect.width * devicePixelRatio);
    const h = exact ? exact.blockSize : Math.round(entry.contentRect.height * devicePixelRatio);
    changed({ w: Math.max(1, w), h: Math.max(1, h) });
  }).observe(canvas);
}
