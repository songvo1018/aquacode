import { MAX_FISH } from "../core/fish";
import { createRng } from "../core/random";
import { groundAt } from "../core/relief";
import { FISH_SPECIES, type AquariumState, type CoralShape, type FishState, type LampData, type Relief } from "../core/types";
import { buildAtlas, nearestCell, type CellSize } from "./atlas";
import { placeBubbles } from "./bubbles";
import { createDoubleTarget, createProgram, createTarget, createTexture, deleteTarget, type Program, type Target } from "./gl";
import { CORAL_RAMPS, LAMP_RAMPS, paletteBytes, rampIndex, type Theme } from "./palette";
import {
  BACKDROP_FS, BUBBLES, CELLS_FS, CORAL_FS, CORAL_VS, FISH_FS, FISH_VS, FULLSCREEN_VS, LIGHT_FS, MAX_LAMPS, OUTPUT_FS,
  OUTPUT_VS,
} from "./shaders";

export interface FrameView {
  /** Секунды анимации */
  time: number;
  /** Местное время суток, часы 0–24 */
  hour: number;
  dawn: number;
  sunset: number;
  /** Сила течения, 0–1 */
  current: number;
  lamps: readonly LampData[];
  /** Проредить всё, кроме фоновых кораллов. Только для редактора */
  ghost?: boolean;
}

/** Сдвиг дальней гряды в долях высоты */
export const parallaxAt = (time: number, rows: number) => (Math.sin(time * 0.05) * PARALLAX_CELLS) / (rows * 2);

const FLOATS_PER_PART = 16;
const FLOATS_PER_FISH = 9;
/** Амплитуда параллакса в ячейках */
const PARALLAX_CELLS = 1.8;
const LAMP_TYPES = { ambient: 0, spot: 1, point: 2 } as const;
/** Удаление от экрана: рыба в дальней плоскости меньше ближней */
const FISH_SCALE = [0.65, 0.85, 1.15] as const;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Доля дневного света и заря */
export function daylight(hour: number, dawn: number, sunset: number): { day: number; dusk: number } {
  const day = smooth(dawn - 1, dawn + 2, hour) * (1 - smooth(sunset - 2, sunset + 1, hour));
  const bump = (c: number, w: number) => Math.exp(-(((hour - c) / w) ** 2));
  return { day, dusk: Math.min(1, bump(dawn + 0.1, 0.8) * 0.75 + bump(sunset - 0.3, 0.95)) };
}

interface FishMotion {
  layer: number;
  species: number;
  ramp: number;
  size: number;
  direction: number;
  speed: number;
  lane: number;
  sway: number;
  vertical: number;
  phase: number;
  offset: number;
}

interface Targets { light: Target; backdrop: Target; coral: Target; fish: Target; cells: [Target, Target] }

export class Renderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly light: Program;
  private readonly backdrop: Program;
  private readonly coral: Program;
  private readonly fish: Program;
  private readonly cells: Program;
  private readonly output: Program;
  private readonly vao: WebGLVertexArrayObject;
  private readonly fishVao: WebGLVertexArrayObject;
  private readonly emptyVao: WebGLVertexArrayObject;
  private readonly partsBuffer: WebGLBuffer;
  private readonly fishBuffer: WebGLBuffer;
  private readonly fishData = new Float32Array(MAX_FISH * FLOATS_PER_FISH);
  private fishMotions: FishMotion[] = [];
  private fishCount = 0;
  private palette: WebGLTexture | null = null;
  private theme = "";
  private relief: WebGLTexture | null = null;
  private ground: Relief | null = null;
  private readonly bubbles = new Float32Array(BUBBLES * 3);
  private readonly lamps = new Float32Array(MAX_LAMPS * 4);
  private readonly looks = new Float32Array(MAX_LAMPS * 4);
  private atlas: WebGLTexture | null = null;
  private targets: Targets | null = null;
  private cell: CellSize = { w: 0, h: 0 };
  private cols = 0;
  private rows = 0;
  private current = 0;
  private hasPrevious = false;
  /** Вывести все ячейки, а не только изменившиеся */
  private full = true;
  /** Состояние сменилось: нужны и вода, и кораллы */
  private stale = true;
  private turn = false;
  private partCount = 0;
  private decline = 0;
  /** Коралл, у основания которого тень и пузыри */
  private focusX = 0.5;

  constructor(private readonly canvas: HTMLCanvasElement, theme: Theme) {
    // Прежний кадр остаётся на холсте: поверх него рисуются только изменившиеся символы
    const gl = canvas.getContext("webgl2", {
      alpha: false, antialias: false, depth: false, powerPreference: "low-power", preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error("WebGL2 is not available");
    this.gl = gl;
    this.light = createProgram(gl, FULLSCREEN_VS, LIGHT_FS);
    this.backdrop = createProgram(gl, FULLSCREEN_VS, BACKDROP_FS);
    this.coral = createProgram(gl, CORAL_VS, CORAL_FS);
    this.fish = createProgram(gl, FISH_VS, FISH_FS);
    this.cells = createProgram(gl, FULLSCREEN_VS, CELLS_FS);
    this.output = createProgram(gl, OUTPUT_VS, OUTPUT_FS);
    this.setTheme(theme);

    this.emptyVao = gl.createVertexArray()!;
    this.vao = gl.createVertexArray()!;
    this.partsBuffer = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.partsBuffer);
    [[4, 0], [4, 4], [3, 8], [4, 11], [1, 15]].forEach(([size, offset], i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, FLOATS_PER_PART * 4, offset * 4);
      gl.vertexAttribDivisor(i, 1);
    });

    this.fishVao = gl.createVertexArray()!;
    this.fishBuffer = gl.createBuffer()!;
    gl.bindVertexArray(this.fishVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.fishBuffer);
    [[4, 0], [4, 4], [1, 8]].forEach(([size, offset], i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, FLOATS_PER_FISH * 4, offset * 4);
      gl.vertexAttribDivisor(i, 1);
    });
    gl.bindVertexArray(this.emptyVao);
  }

  get grid() {
    return { cols: this.cols, rows: this.rows, cell: this.cell, parts: this.partCount };
  }

  /** Название видеочипа для отчётов о нагрузке */
  get gpuName(): string {
    const { gl } = this;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  }

  setTheme(theme: Theme): void {
    if (theme.id === this.theme) return;
    const { gl } = this;
    gl.deleteTexture(this.palette);
    this.palette = createTexture(gl, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, 32, 1, paletteBytes(theme));
    this.theme = theme.id;
    this.full = true;
  }

  /** Размер холста в физических пикселях, желаемая ширина ячейки тоже в физических. */
  resize(width: number, height: number, cellWidth: number): void {
    const { gl, canvas } = this;
    const cell = nearestCell(cellWidth);
    if (canvas.width === width && canvas.height === height && cell.w === this.cell.w) return;
    canvas.width = width;
    canvas.height = height;
    if (cell.w !== this.cell.w) {
      gl.deleteTexture(this.atlas);
      const a = buildAtlas(cell);
      this.atlas = createTexture(gl, gl.R8, gl.RED, gl.UNSIGNED_BYTE, a.width, a.height, a.data);
      this.cell = cell;
    }
    this.cols = Math.ceil(width / cell.w);
    this.rows = Math.ceil(height / cell.h);
    if (this.targets) {
      const { light, backdrop, coral, fish, cells } = this.targets;
      for (const t of [light, backdrop, coral, fish, ...cells]) deleteTarget(gl, t);
    }
    const sw = this.cols * 2;
    const sh = this.rows * 4;
    const light = createTarget(gl, this.cols, this.rows * 2);
    // Свет мягкий: фон берёт его со сглаживанием
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    this.targets = {
      light,
      backdrop: createTarget(gl, sw, sh),
      coral: createDoubleTarget(gl, sw, sh),
      fish: createTarget(gl, sw, sh),
      cells: [createTarget(gl, this.cols, this.rows, true), createTarget(gl, this.cols, this.rows, true)],
    };
    this.hasPrevious = false;
    this.full = true;
  }

  /** Ширина сцены в долях высоты */
  get aspect(): number {
    return (this.cols * 2) / (this.rows * 4);
  }

  /** Вызывается только при правке или смене возраста. */
  setState(state: AquariumState): void {
    const { gl, aspect } = this;
    if (this.ground !== state.relief) {
      gl.deleteTexture(this.relief);
      this.relief = createTexture(gl, gl.RGBA32F, gl.RGBA, gl.FLOAT, state.relief.samples, 1, state.relief.heights);
    }
    this.ground = state.relief;
    // От дальнего слоя к ближнему, внутри слоя порядок сохраняется
    const back = new Set(state.backdrop);
    const decor = new Set([...state.urchins, ...state.objects]);
    const all: CoralShape[] = [...state.backdrop, ...state.urchins, ...state.objects, ...state.corals].sort((a, b) => a.layer - b.layer);
    this.partCount = all.reduce((n, c) => n + c.parts.length, 0);
    const data = new Float32Array(this.partCount * FLOATS_PER_PART);
    let i = 0;
    for (const shape of all) {
      const { x, y, colorSlot, parts } = shape;
      const layer = shape.layer + (back.has(shape) ? 4 : 0);
      const ramp = rampIndex(CORAL_RAMPS, colorSlot);
      const flag = decor.has(shape) ? 1 : 0;
      for (const p of parts) {
        data[i++] = p.x0; data[i++] = p.y0; data[i++] = p.x1; data[i++] = p.y1;
        data[i++] = p.r0; data[i++] = p.r1; data[i++] = p.z; data[i++] = p.kind;
        data[i++] = p.bleach; data[i++] = p.sway0; data[i++] = p.sway1;
        data[i++] = x * aspect; data[i++] = y; data[i++] = ramp; data[i++] = layer;
        data[i++] = flag;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.partsBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    this.decline = state.decline;
    this.focusX = state.focusX;
    this.fishMotions = state.fish.slice(0, MAX_FISH).map((f) => this.motionOf(f)).sort((a, b) => a.layer - b.layer);
    this.stale = true;
  }

  /** Скорость, полоса и фаза каждой рыбы — детерминированная функция от seed. */
  private motionOf(f: FishState): FishMotion {
    const rng = createRng(f.seed);
    const layer = Math.max(0, Math.min(2, Math.floor(f.layer)));
    const species = Math.max(0, FISH_SPECIES.indexOf(f.species));
    const band = layer === 0 ? [0.16, 0.34] : layer === 1 ? [0.22, 0.42] : [0.28, 0.50];
    const pace = species === 1 ? 0.88 : species === 2 ? 1.12 : 1;
    return {
      layer,
      species,
      ramp: rampIndex(CORAL_RAMPS, f.colorSlot),
      size: f.size,
      direction: rng.next() < 0.5 ? 1 : -1,
      speed: rng.range(0.018, 0.028) * (0.8 + 0.2 * layer) * pace,
      lane: rng.range(band[0], band[1]),
      sway: rng.range(0.012, 0.028) * (1 + 0.15 * layer),
      vertical: rng.range(0.35, 0.65),
      phase: rng.range(0, Math.PI * 2),
      offset: rng.next(),
    };
  }

  /** Заполняет буфер рыб на текущий момент времени. */
  private prepareFish(time: number, aspect: number, parallax: number): number {
    const data = this.fishData;
    const margin = 0.12;
    const span = aspect + 2 * margin;
    let n = 0;
    for (const f of this.fishMotions) {
      if (n >= MAX_FISH) break;
      const drift = f.layer === 0 ? parallax : f.layer === 1 ? parallax * 0.5 : 0;
      let x = (f.offset * span + f.direction * time * f.speed) % span;
      if (x < 0) x += span;
      x = x - margin + drift;
      const y = f.lane + f.sway * Math.sin(time * f.vertical + f.phase * 1.7);
      const scale = FISH_SCALE[f.layer] ?? 1;
      const i = n * FLOATS_PER_FISH;
      data[i] = x;
      data[i + 1] = y;
      data[i + 2] = 0.060 * f.size * scale;
      data[i + 3] = 0.047 * f.size * scale;
      data[i + 4] = f.direction;
      data[i + 5] = f.ramp;
      data[i + 6] = f.phase;
      data[i + 7] = f.layer;
      data[i + 8] = f.species;
      n++;
    }
    return n;
  }

  private setLamps(u: Program["u"]): void {
    const { gl } = this;
    gl.uniform1i(u.uLampCount, this.lampCount);
    gl.uniform4fv(u["uLamps[0]"], this.lamps);
    gl.uniform4fv(u["uLampLook[0]"], this.looks);
  }

  private lampCount = 0;
  private readLamps(lamps: readonly LampData[], day: number, aspect: number): void {
    this.lampCount = Math.min(MAX_LAMPS, lamps.length);
    for (let i = 0; i < this.lampCount; i++) {
      const l = lamps[i];
      const power = l.schedule === "off" ? 0 : l.schedule === "night" ? l.power * (1 - day) : l.power;
      this.lamps.set([l.x * aspect, l.y, l.direction, l.size], i * 4);
      this.looks.set([power, LAMP_TYPES[l.type], rampIndex(LAMP_RAMPS, l.colorSlot), 0], i * 4);
    }
  }

  render(view: FrameView): void {
    const { gl, targets, ground } = this;
    if (!targets || !this.relief || !ground || !this.atlas || !this.palette) return;
    const sw = this.cols * 2;
    const sh = this.rows * 4;
    const { aspect } = this;
    const { day, dusk } = daylight(view.hour, view.dawn, view.sunset);
    const baseX = this.focusX * aspect;
    const parallax = parallaxAt(view.time, this.rows);
    this.readLamps(view.lamps, day, aspect);

    const bind = (unit: number, tex: WebGLTexture, loc: WebGLUniformLocation) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(loc, unit);
    };
    const begin = (program: Program, target: Target | null, w: number, h: number) => {
      gl.viewport(0, 0, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target && target.fbo);
      gl.useProgram(program.handle);
      gl.uniform1f(program.u.uTime, view.time);
      gl.uniform1f(program.u.uDay, day);
      return program.u;
    };

    // Вода и кораллы обновляются по очереди: движение медленное, а нагрузка вдвое меньше
    const both = !this.hasPrevious || this.stale;
    this.stale = false;
    this.turn = !this.turn;
    gl.bindVertexArray(this.emptyVao);
    if (both || this.turn) {
      // 0. Свет
      let u = begin(this.light, targets.light, this.cols, this.rows * 2);
      gl.uniform2f(u.uSize, this.cols, this.rows * 2);
      this.setLamps(u);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 1. Сцена
      u = begin(this.backdrop, targets.backdrop, sw, sh);
      gl.uniform2f(u.uScene, sw, sh);
      this.setLamps(u);
      gl.uniform1f(u.uDecline, this.decline);
      gl.uniform1f(u.uParallax, parallax);
      gl.uniform1f(u.uCoralX, baseX);
      const columns = [baseX - 0.13, 0.16 * aspect, 0.86 * aspect];
      placeBubbles(this.bubbles, view.time, columns, 1 / sh, (x) => groundAt(ground, x / aspect));
      gl.uniform3fv(u["uBubbles[0]"], this.bubbles);
      gl.uniform3fv(u.uColumns, columns);
      bind(0, this.relief, u.uRelief);
      bind(1, targets.light.tex, u.uLight);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    if (both || !this.turn) {
      const u = begin(this.coral, targets.coral, sw, sh);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (this.partCount > 0) {
        gl.bindVertexArray(this.vao);
        gl.uniform2f(u.uScene, sw, sh);
        gl.uniform1f(u.uCurrent, 0.4 + 1.5 * view.current);
        gl.uniform1f(u.uParallax, parallax);
        gl.uniform1i(u.uGhost, view.ghost ? 1 : 0);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.partCount);
        gl.bindVertexArray(this.emptyVao);
      }
    }

    // 1в. Рыбы: свой слой, потому что они движутся каждый кадр и не входят в модель кораллов
    this.fishCount = this.prepareFish(view.time, aspect, parallax);
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.fish.fbo);
    gl.viewport(0, 0, sw, sh);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.fishCount > 0) {
      const u = begin(this.fish, targets.fish, sw, sh);
      gl.uniform2f(u.uScene, sw, sh);
      bind(0, targets.light.tex, u.uLight);
      gl.bindVertexArray(this.fishVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.fishBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.fishData.subarray(0, this.fishCount * FLOATS_PER_FISH), gl.DYNAMIC_DRAW);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.fishCount);
      gl.bindVertexArray(this.emptyVao);
    }

    // 2. Ячейки
    const previous = targets.cells[this.current];
    this.current ^= 1;
    const next = targets.cells[this.current];
    let u = begin(this.cells, next, this.cols, this.rows);
    bind(0, targets.backdrop.tex, u.uBackdrop);
    bind(1, targets.coral.tex, u.uCoral);
    bind(2, targets.coral.extra!, u.uCoralLook);
    bind(3, previous.tex, u.uPrevious);
    bind(4, targets.light.tex, u.uLight);
    bind(5, targets.fish.tex, u.uFish);
    gl.uniform1i(u.uHasPrevious, this.hasPrevious ? 1 : 0);
    gl.uniform1i(u.uHasFish, this.fishCount > 0 ? 1 : 0);
    gl.uniform1f(u.uDusk, dusk);
    gl.uniform2f(u.uGrid, this.cols, this.rows);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 3. Вывод
    u = begin(this.output, null, this.canvas.width, this.canvas.height);
    bind(0, next.tex, u.uCells);
    bind(1, previous.tex, u.uPrevious);
    bind(2, this.atlas, u.uAtlas);
    bind(3, this.palette, u.uPalette);
    gl.uniform1i(u.uFull, this.full || !this.hasPrevious ? 1 : 0);
    gl.uniform2i(u.uGrid, this.cols, this.rows);
    gl.uniform2f(u.uCell, this.cell.w, this.cell.h);
    gl.uniform2f(u.uCanvas, this.canvas.width, this.canvas.height);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.cols * this.rows);
    this.hasPrevious = true;
    this.full = false;
  }
}
