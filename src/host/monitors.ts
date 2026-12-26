/** Договор с оболочкой о мониторах: общий для окна обоев и редактора. */

export interface MonitorInfo {
  /** Устойчивый ключ выбора: имя устройства, для одинаковых имён – с номером. */
  key: string;
  /** Системное имя: `\\.\DISPLAY1` в Windows, `Monitor #…` в macOS. */
  name: string;
  /** Физические пиксели. */
  width: number;
  height: number;
  /** Координаты в физических пикселях рабочего стола. */
  x: number;
  y: number;
  /** Масштаб DPI: 1 – 100 %, 1.5 – 150 %. */
  scale: number;
  primary: boolean;
}

export interface MonitorState {
  monitors: MonitorInfo[];
  /** Выбор пользователя: пусто – автоматически (основной); может быть отключённым монитором. */
  selected: string;
  /** Монитор, на котором аквариум находится сейчас. */
  effective: string;
  primary: string;
}

/** Монитор, на котором аквариум сейчас: выбранный, иначе основной, иначе первый. */
export function currentMonitor(state: MonitorState | null): MonitorInfo | null {
  if (!state) return null;
  return state.monitors.find((m) => m.key === state.effective)
    ?? state.monitors.find((m) => m.primary || m.key === state.primary)
    ?? state.monitors[0]
    ?? null;
}
