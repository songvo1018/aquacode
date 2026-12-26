import { afterEach, describe, expect, it, vi } from "vitest";
import { nearestCell } from "../renderer/atlas";
import {
  cellWidthFor, DISPLAY_DEFAULTS, loadDisplay, saveDisplay, watchDisplay,
  type CellScale, type DisplayOptions,
} from "./display";

const KEY = "aquacode-display";
/** Итоговая ширина ячейки после выбора ближайшего размера атласа */
const cellOf = (width: number) => nearestCell(width).w;
const MODES: readonly CellScale[] = ["auto", "normal", "large", "xlarge"];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("cellWidthFor: auto", () => {
  it("на 1080p оставляет обычные размеры при 1x", () => {
    expect(cellWidthFor(10, 1, 1920, "auto")).toBe(10);
    expect(cellOf(cellWidthFor(10, 1, 1920, "auto"))).toBe(10);
    expect(cellWidthFor(12, 1, 1920, "auto")).toBe(12);
    expect(cellWidthFor(8, 1, 1920, "auto")).toBe(8);
  });

  it("на 1080p при 2x удваивает ширину", () => {
    expect(cellWidthFor(10, 2, 1920, "auto")).toBe(20);
    expect(cellOf(cellWidthFor(10, 2, 1920, "auto"))).toBe(20);
    // Реальная физическая ширина экрана 1920 при масштабе 2x тоже даёт 20
    expect(cellWidthFor(10, 2, 3840, "auto")).toBe(20);
    expect(cellOf(cellWidthFor(10, 2, 3840, "auto"))).toBe(20);
  });

  it("на 1440p (2560) слегка увеличивает символы: 13.3 → ближайшая ячейка 12", () => {
    const width = cellWidthFor(10, 1, 2560, "auto");
    expect(width).toBeCloseTo(40 / 3, 10);
    expect(cellOf(width)).toBe(12);
    // Другие режимы качества на той же ширине
    expect(cellWidthFor(12, 1, 2560, "auto")).toBe(16);
    expect(cellWidthFor(8, 1, 2560, "auto")).toBeCloseTo(32 / 3, 10);
    expect(cellOf(cellWidthFor(8, 1, 2560, "auto"))).toBe(10);
  });

  it("на 1440p с дробным масштабом 125% не опускается ниже базовой ширины", () => {
    // 2560 физических пикселей при 125%: база 12.5, надбавка за ширину 13.3
    const width = cellWidthFor(10, 1.25, 2560, "auto");
    expect(width).toBeCloseTo(40 / 3, 10);
    expect(cellOf(width)).toBe(12);
  });

  it("на 4K (3840) выбирает ячейку 20 при 1x", () => {
    expect(cellWidthFor(10, 1, 3840, "auto")).toBe(20);
    expect(cellOf(cellWidthFor(10, 1, 3840, "auto"))).toBe(20);
    expect(cellWidthFor(8, 1, 3840, "auto")).toBe(16);
    expect(cellWidthFor(12, 1, 3840, "auto")).toBe(24);
  });

  it("на 4K при 2x не превышает базовую ширину 20", () => {
    expect(cellWidthFor(10, 2, 3840, "auto")).toBe(20);
    expect(cellOf(cellWidthFor(10, 2, 3840, "auto"))).toBe(20);
  });

  it("на 5K (5120) упирается в самую широкую ячейку 24", () => {
    expect(cellWidthFor(10, 1, 5120, "auto")).toBe(24);
    expect(cellWidthFor(10, 2, 5120, "auto")).toBe(24);
    expect(cellOf(cellWidthFor(10, 2, 5120, "auto"))).toBe(24);
  });

  it("на 8K (7680) упирается в 24 при 1x и 2x", () => {
    expect(cellWidthFor(10, 1, 7680, "auto")).toBe(24);
    expect(cellWidthFor(10, 2, 7680, "auto")).toBe(24);
    expect(cellWidthFor(8, 1, 7680, "auto")).toBe(24);
    expect(cellOf(cellWidthFor(10, 1, 7680, "auto"))).toBe(24);
  });

  it("на ultrawide 3440 даёт 17.9 → ближайшая ячейка 16", () => {
    const width = cellWidthFor(10, 1, 3440, "auto");
    expect(width).toBeCloseTo(215 / 12, 10);
    expect(cellOf(width)).toBe(16);
  });

  it("не опускается ниже обычной ширины при дробном dpr", () => {
    // 1920 логических пикселей при 150% – это 2880 физических
    const width = cellWidthFor(10, 1.5, 2880, "auto");
    expect(width).toBe(15);
    expect(cellOf(width)).toBe(16);
  });
});

describe("cellWidthFor: normal, large, xlarge", () => {
  it("normal не учитывает ширину экрана", () => {
    expect(cellWidthFor(10, 1, 1920, "normal")).toBe(10);
    expect(cellWidthFor(10, 1, 3840, "normal")).toBe(10);
    expect(cellWidthFor(10, 1, 7680, "normal")).toBe(10);
    expect(cellWidthFor(10, 2, 3840, "normal")).toBe(20);
    expect(cellOf(cellWidthFor(10, 2, 3840, "normal"))).toBe(20);
  });

  it("large умножает базовую ширину на 1.5", () => {
    expect(cellWidthFor(10, 1, 1920, "large")).toBe(15);
    expect(cellOf(cellWidthFor(10, 1, 1920, "large"))).toBe(16);
    expect(cellWidthFor(10, 1, 3840, "large")).toBe(15);
    expect(cellWidthFor(8, 1, 1920, "large")).toBe(12);
    expect(cellWidthFor(12, 1, 1920, "large")).toBe(18);
    // 18 равноудалено от 16 и 20 – nearestCell при равенстве берёт меньшую
    expect(cellOf(cellWidthFor(12, 1, 1920, "large"))).toBe(16);
  });

  it("xlarge умножает базовую ширину на 2", () => {
    expect(cellWidthFor(10, 1, 1920, "xlarge")).toBe(20);
    expect(cellOf(cellWidthFor(10, 1, 1920, "xlarge"))).toBe(20);
    expect(cellWidthFor(10, 1, 3840, "xlarge")).toBe(20);
    expect(cellWidthFor(8, 1, 1920, "xlarge")).toBe(16);
    expect(cellWidthFor(12, 1, 1920, "xlarge")).toBe(24);
  });

  it("large и xlarge обрезаются по ширине 24 на 2x", () => {
    expect(cellWidthFor(10, 2, 1920, "large")).toBe(24);
    expect(cellWidthFor(10, 2, 3840, "large")).toBe(24);
    expect(cellWidthFor(12, 2, 1920, "large")).toBe(24);
    expect(cellWidthFor(10, 2, 1920, "xlarge")).toBe(24);
    expect(cellWidthFor(10, 2, 3840, "xlarge")).toBe(24);
    expect(cellWidthFor(12, 2, 1920, "xlarge")).toBe(24);
  });
});

describe("cellWidthFor: защита от плохих данных", () => {
  it("любая ширина и режим укладываются в 0…24 и остаются конечными", () => {
    const cells = [8, 10, 12, 0, -1, NaN, Infinity, 1e308];
    const dprs = [0, -1, 0.5, 1, 1.5, 2, 3, NaN, Infinity, 1e308];
    const widths = [0, -1, 1, 1920, 2560, 3840, 5120, 7680, 15360, 1e9, NaN, Infinity];
    for (const cell of cells)
      for (const dpr of dprs)
        for (const width of widths)
          for (const mode of [...MODES, "unknown" as CellScale]) {
            const out = cellWidthFor(cell, dpr, width, mode);
            expect(Number.isFinite(out), `${cell}/${dpr}/${width}/${mode} → ${out}`).toBe(true);
            expect(out, `${cell}/${dpr}/${width}/${mode} → ${out}`).toBeGreaterThanOrEqual(0);
            expect(out, `${cell}/${dpr}/${width}/${mode} → ${out}`).toBeLessThanOrEqual(24);
          }
  });

  it("испорченное качество заменяется обычным (10)", () => {
    expect(cellWidthFor(NaN, 1, 1920, "auto")).toBe(10);
    expect(cellWidthFor(Infinity, 1, 1920, "normal")).toBe(10);
    expect(cellWidthFor(0, 1, 1920, "auto")).toBe(10);
    expect(cellWidthFor(-5, 1, 1920, "normal")).toBe(10);
    expect(cellWidthFor(NaN, 1, 1920, "large")).toBe(15);
  });

  it("испорченный dpr считается единицей", () => {
    expect(cellWidthFor(10, NaN, 1920, "auto")).toBe(10);
    expect(cellWidthFor(10, Infinity, 1920, "normal")).toBe(10);
    expect(cellWidthFor(10, 0, 1920, "normal")).toBe(10);
    expect(cellWidthFor(10, -2, 1920, "normal")).toBe(10);
    expect(cellWidthFor(10, 0, 3840, "auto")).toBe(20);
  });

  it("неизвестная ширина экрана отключает надбавку auto", () => {
    expect(cellWidthFor(10, 1, NaN, "auto")).toBe(10);
    expect(cellWidthFor(10, 1, Infinity, "auto")).toBe(10);
    expect(cellWidthFor(10, 1, 0, "auto")).toBe(10);
    expect(cellWidthFor(10, 1, -3840, "auto")).toBe(10);
    expect(cellWidthFor(10, 2, 0, "auto")).toBe(20);
  });

  it("неизвестный режим ведёт себя как auto", () => {
    expect(cellWidthFor(10, 1, 3840, "ultra" as CellScale)).toBe(20);
    expect(cellWidthFor(10, 1, 2560, "ultra" as CellScale)).toBeCloseTo(40 / 3, 10);
    expect(cellWidthFor(10, 1, 3840, undefined as unknown as CellScale)).toBe(20);
    expect(cellWidthFor(10, 1, 3840, null as unknown as CellScale)).toBe(20);
    expect(cellWidthFor(10, 1, 7680, "ultra" as CellScale)).toBe(24);
  });
});

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string): string | null => data.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      data.set(key, value);
    },
    removeItem: (key: string): void => {
      data.delete(key);
    },
    clear: (): void => {
      data.clear();
    },
    key: (index: number): string | null => [...data.keys()][index] ?? null,
    get length(): number {
      return data.size;
    },
  };
}

function stubStorage(initial: Record<string, string> = {}) {
  const storage = fakeStorage(initial);
  vi.stubGlobal("localStorage", storage);
  return storage;
}

describe("хранение настроек", () => {
  it("без записи возвращает режим auto", () => {
    stubStorage();
    expect(loadDisplay()).toEqual({ cellScale: "auto" });
    expect(loadDisplay()).toEqual(DISPLAY_DEFAULTS);
  });

  it("сохраняет и читает каждый режим", () => {
    const storage = stubStorage();
    for (const mode of MODES) {
      saveDisplay({ cellScale: mode });
      expect(JSON.parse(storage.getItem(KEY)!)).toEqual({ cellScale: mode });
      expect(loadDisplay()).toEqual({ cellScale: mode });
    }
  });

  it("испорченную запись заменяет на auto", () => {
    const broken = [
      "{не json", "null", '"large"', "[]", "{}", '{"cellScale":"giant"}',
      '{"cellScale":4}', '{"cellScale":null}', "true", "42",
    ];
    for (const raw of broken) {
      stubStorage({ [KEY]: raw });
      expect(loadDisplay(), raw).toEqual({ cellScale: "auto" });
    }
  });

  it("лишние поля не мешают, а loadDisplay возвращает свежий объект", () => {
    stubStorage({ [KEY]: JSON.stringify({ cellScale: "xlarge", extra: true }) });
    const first = loadDisplay();
    expect(first).toEqual({ cellScale: "xlarge" });
    first.cellScale = "large";
    expect(loadDisplay()).toEqual({ cellScale: "xlarge" });
    expect(DISPLAY_DEFAULTS).toEqual({ cellScale: "auto" });
  });

  it("saveDisplay не записывает неизвестный режим", () => {
    const storage = stubStorage();
    saveDisplay({ cellScale: "giant" as CellScale });
    expect(JSON.parse(storage.getItem(KEY)!)).toEqual({ cellScale: "auto" });
    expect(loadDisplay()).toEqual({ cellScale: "auto" });
  });

  it("переживает недоступное хранилище", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    });
    expect(loadDisplay()).toEqual({ cellScale: "auto" });
    expect(() => saveDisplay({ cellScale: "large" })).not.toThrow();
  });

  it("watchDisplay отдаёт изменения из другого окна и пропускает чужие ключи", () => {
    const storage = stubStorage();
    const listeners: Record<string, ((event: { key: string | null }) => void)[]> = {};
    vi.stubGlobal("window", {
      addEventListener: (type: string, handler: (event: { key: string | null }) => void) => {
        (listeners[type] ??= []).push(handler);
      },
    });
    const seen: DisplayOptions[] = [];
    watchDisplay((value) => seen.push(value));
    expect(listeners.storage).toHaveLength(1);
    const fire = listeners.storage![0]!;

    storage.setItem(KEY, JSON.stringify({ cellScale: "large" }));
    fire({ key: KEY });
    fire({ key: "aquacode-settings" });
    fire({ key: null });
    storage.setItem(KEY, JSON.stringify({ cellScale: "giant" }));
    fire({ key: KEY });
    storage.setItem(KEY, JSON.stringify({ cellScale: "xlarge" }));
    fire({ key: null });

    expect(seen).toEqual([
      { cellScale: "large" },
      { cellScale: "large" },
      { cellScale: "auto" },
      { cellScale: "xlarge" },
    ]);
  });
});
