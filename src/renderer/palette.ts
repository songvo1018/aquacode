/** Тема – ровно 32 слота с закреплёнными ролями. Порядок слотов зашит в шейдер ячеек. */
export interface Theme { id: string; colors: readonly string[] }

export const DEPTH: Theme = {
  id: "depth",
  colors: [
    // 0–8 вода, от темноты к поверхности
    "#02060e", "#04101c", "#071c2c", "#0a2a3d", "#0e3b4f", "#154f62", "#1f6675", "#328188", "#56a3a0",
    // 9–13 грунт
    "#0a1118", "#1c282c", "#3a443f", "#6c6a4e", "#ab9a6b",
    // 14–18 коралл
    "#2b1026", "#64203f", "#ad3b52", "#e8695c", "#ffab7d",
    // 19–20 кончики и полипы
    "#ffd3a6", "#fff0d4",
    // 21–25 свет лампы
    "#17383f", "#38645c", "#76986f", "#c4c789", "#fff3bd",
    // 26–27 закат
    "#5a3b57", "#b0695f",
    // 28–30 скелеты и следы
    "#25353e", "#566a6e", "#a3b2a8",
    // 31 биолюминесценция
    "#4df0cd",
  ],
};

export const AMBER: Theme = {
  id: "amber",
  colors: [
    "#070300", "#0d0600", "#150a01", "#1f0f02", "#2b1503", "#3a1d04", "#4d2806", "#643608", "#80470b",
    "#0b0500", "#221204", "#3d2006", "#6b3a0a", "#a55d10",
    "#2a1200", "#5c2c02", "#a0520a", "#e07f14", "#ffb038",
    "#ffcc66", "#ffe9b0",
    "#2b1904", "#5a3608", "#90590e", "#cf8a1e", "#ffd98a",
    "#5a2a08", "#a04e10",
    "#2e2212", "#66502e", "#a58a58",
    "#fff3c8",
  ],
};

export const NEON: Theme = {
  id: "neon",
  colors: [
    "#05020f", "#0a0520", "#110a33", "#190f48", "#22155f", "#2e1c7a", "#3d2799", "#5236bb", "#6d4ddd",
    "#0a0618", "#1c1038", "#33205a", "#553a86", "#8a63b8",
    "#2b0630", "#6a0f5c", "#b81a80", "#ff2fa0", "#ff7cc4",
    "#ffc2e6", "#fff0fb",
    "#0b3040", "#0c5d6e", "#109aa0", "#3fe0d0", "#d0fff4",
    "#5a1f7a", "#c0408f",
    "#2a2450", "#5f5a94", "#a9a6d8",
    "#a8ff3e",
  ],
};

export const THEMES: readonly Theme[] = [DEPTH, AMBER, NEON];
/** Неизвестная тема открывается в обычной */
export const themeById = (id: string) => THEMES.find((t) => t.id === id) ?? DEPTH;

/** Шкала из пяти слотов, от тени к свету. В файле хранится только slot, по которому её выбирают. */
export interface Ramp { slot: number; colors: readonly [number, number, number, number, number] }

export const CORAL_RAMPS: readonly Ramp[] = [
  { slot: 14, colors: [14, 15, 16, 17, 18] },
  { slot: 27, colors: [14, 26, 27, 18, 20] },
  { slot: 24, colors: [21, 22, 23, 24, 25] },
  { slot: 13, colors: [10, 11, 12, 13, 25] },
  { slot: 7, colors: [4, 5, 6, 7, 8] },
  { slot: 31, colors: [4, 6, 7, 8, 31] },
];
export const LAMP_RAMPS: readonly Ramp[] = [
  { slot: 25, colors: [21, 22, 23, 24, 25] },
  { slot: 31, colors: [5, 6, 7, 8, 31] },
  { slot: 27, colors: [14, 26, 27, 18, 20] },
];
/** Скелеты */
export const BONE = [2, 28, 29, 30, 30] as const;

export const rampIndex = (ramps: readonly Ramp[], slot: number) => Math.max(0, ramps.findIndex((r) => r.slot === slot));

export function paletteBytes(theme: Theme): Uint8Array {
  if (theme.colors.length !== 32) throw new Error(`Theme ${theme.id} must have 32 slots`);
  const out = new Uint8Array(32 * 4);
  theme.colors.forEach((c, i) => {
    const n = parseInt(c.slice(1), 16);
    out.set([n >> 16, (n >> 8) & 255, n & 255, 255], i * 4);
  });
  return out;
}
