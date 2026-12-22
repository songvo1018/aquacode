import { strings } from "./strings.ru";

/** Замер для телевизора: сам перебирает размеры символов и показывает итог. Открывается по адресу /tv */

const CELLS = [20, 12, 10, 8]; // физические пиксели
const AFTER_TEST_CELL = 12; // самый мелкий символ, при котором Mali-G52 даёт в среднем не меньше 30 кадров/с, см. docs/measurements
const WARMUP_MS = 2000;
const MEASURE_MS = 8000;

export const isTvTest = () => /\/tv\/?$/.test(location.pathname);

export class TvTest {
  private index = 0;
  private startedAt = -1;
  private frames: number[] = [];
  private last = 0;
  private readonly results: string[] = [];
  private readonly box = document.querySelector<HTMLElement>("#tv")!;

  constructor(private readonly gpu: string) {}

  /** Нужная ширина ячейки; после замера остаётся AFTER_TEST_CELL */
  get cell(): number {
    return CELLS[this.index] ?? AFTER_TEST_CELL;
  }

  frame(now: number, canvas: HTMLCanvasElement): void {
    if (this.index >= CELLS.length) return;
    if (this.startedAt < 0) {
      this.startedAt = now;
      this.show(canvas);
    }
    const elapsed = now - this.startedAt;
    if (elapsed > WARMUP_MS) this.frames.push(now - this.last);
    this.last = now;
    if (elapsed < WARMUP_MS + MEASURE_MS) return;

    const sorted = [...this.frames].sort((a, b) => a - b);
    const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
    const slow = sorted[Math.floor(sorted.length * 0.95)];
    this.results.push(strings.tv.result(this.cell, 1000 / mean, slow));
    this.frames = [];
    this.startedAt = -1;
    this.index++;
    this.show(canvas);
  }

  private show(canvas: HTMLCanvasElement): void {
    const done = this.index >= CELLS.length;
    const chrome = /Chrome\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? "?";
    this.box.textContent = [
      done ? strings.tv.done : strings.tv.running(this.index + 1, CELLS.length),
      ...this.results,
      "",
      strings.tv.screen(canvas.width, canvas.height, devicePixelRatio),
      `Chrome: ${chrome}`,
      `GPU: ${this.gpu}`,
    ].join("\n");
  }
}
