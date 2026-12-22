/** Та же целочисленная функция, что hash() в шейдере */
function hash(x: number, y: number): number {
  const step = (n: number) => (Math.imul(n, 1664525) + 1013904223) >>> 0;
  let a = step(x + 32768);
  let b = step(y + 32768);
  const mix = () => {
    a = (a + Math.imul(b, 1664525)) >>> 0;
    b = (b + Math.imul(a, 1664525)) >>> 0;
  };
  mix();
  a = (a ^ (a >>> 16)) >>> 0;
  b = (b ^ (b >>> 16)) >>> 0;
  mix();
  return ((a ^ (b >>> 16)) & 0xffff) / 65535;
}

/**
 * Положения пузырей в кадре: x, y, радиус в долях высоты. По пять на столб.
 * @param px размер точки сцены
 */
export function placeBubbles(
  out: Float32Array, time: number, columns: readonly number[], px: number, groundAt: (x: number) => number,
): void {
  for (let i = 0; i < out.length / 3; i++) {
    const source = Math.floor(i / 5);
    const phase = time / (17 + source * 4) + ((i * 0.137) % 1) * 0.5 + source * 0.31;
    const cycle = Math.floor(phase);
    const t = phase - cycle;
    const x0 = columns[source];
    const y0 = groundAt(x0);
    out[i * 3] = x0 + Math.sin(t * 26 + i * 2.1) * (0.004 + 0.012 * t) + (hash(i, cycle) - 0.5) * 0.02;
    out[i * 3 + 1] = y0 - t * (y0 + 0.03);
    out[i * 3 + 2] = px * (1 + 1.6 * hash(i, 5) + t * 0.7);
  }
}
