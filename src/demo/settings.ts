/** Настройки просмотра. Окно настроек и обои – страницы одной программы, хранилище у них общее. */

const DEFAULTS = { age: 55, lampX: 36, lampY: 24, lampSize: 100, lampDirection: 27, lampPower: 100, cell: 10, dawn: 7, sunset: 21 };
export type Settings = typeof DEFAULTS;

const KEY = "aquacode-settings";
const keys = Object.keys(DEFAULTS) as (keyof Settings)[];

export function loadSettings(): Settings {
  const out = { ...DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    for (const key of keys) if (Number.isFinite(saved?.[key])) out[key] = saved[key];
  } catch {
    // Испорченная запись – начинаем с обычных значений
  }
  return out;
}

export function saveSettings(from: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keys.map((key) => [key, from[key]]))));
  } catch {
    // Хранилище недоступно – настройки действуют до закрытия страницы
  }
}

/** Срабатывает, когда настройки изменила другая страница. */
export function watchSettings(changed: (settings: Settings) => void): void {
  window.addEventListener("storage", (e) => {
    if (e.key === KEY || e.key === null) changed(loadSettings());
  });
}

export const lampOf = (s: Settings) => ({
  x: s.lampX / 100,
  y: s.lampY / 100,
  direction: (s.lampDirection * Math.PI) / 180,
  size: s.lampSize / 100,
  power: s.lampPower / 100,
});
