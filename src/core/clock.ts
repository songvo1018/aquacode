import { startNextLife, skipLives } from "./legacy";
import type { AquariumFile, Clock } from "./types";

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const MIN_LIFESPAN = HOUR;
export const MAX_LIFESPAN = 365 * DAY;

/** Прогресс без верхней границы: 2,3 – прошли две жизни и треть третьей. Назад не идёт. */
function rawProgress(clock: Clock, now: number): number {
  if (clock.frozen) return clock.anchorProgress;
  const passed = Math.max(0, now - Date.parse(clock.anchorTime));
  return Math.max(clock.lastProgress, clock.anchorProgress + passed / clock.lifespanMs);
}

/** p текущей жизни, 0–1 */
export const progressAt = (file: AquariumFile, now: number) => Math.min(1, rawProgress(file.clock, now));

/** Ставит опорную точку в настоящий момент */
function anchor(file: AquariumFile, now: number, p: number, patch: Partial<Clock> = {}): AquariumFile {
  const clock = { ...file.clock, anchorTime: new Date(now).toISOString(), anchorProgress: p, lastProgress: p, ...patch };
  return { ...file, clock };
}

/** Доводит файл до настоящего момента: запоминает p и сменяет закончившиеся жизни. */
export function advance(file: AquariumFile, now: number): AquariumFile {
  if (file.clock.frozen) return file;
  const raw = rawProgress(file.clock, now);
  if (raw < 1) return { ...file, clock: { ...file.clock, lastProgress: raw } };
  if (!file.rebirth) return anchor(file, now, 1);
  const lives = Math.floor(raw);
  return anchor(skipLives(file, lives), now, raw - lives, { finishedAt: null });
}

export function setFrozen(file: AquariumFile, frozen: boolean, now: number): AquariumFile {
  if (file.clock.frozen === frozen) return file;
  return anchor(file, now, progressAt(file, now), { frozen });
}

export function setLifespan(file: AquariumFile, lifespanMs: number, now: number): AquariumFile {
  const span = Math.min(MAX_LIFESPAN, Math.max(MIN_LIFESPAN, lifespanMs));
  return anchor(file, now, progressAt(file, now), { lifespanMs: span });
}

/** Завершает жизнь на текущем p. Угасание перед этим показывает оболочка. */
export function finishLife(file: AquariumFile, now: number): AquariumFile {
  const p = progressAt(file, now);
  const finishedAt = file.clock.finishedAt ?? (p < 1 ? p : null);
  return advance(anchor(file, now, 1, { frozen: false, finishedAt }), now);
}

/** Ручной запуск новой жизни, когда включено «не перерождаться» */
export function beginNewLife(file: AquariumFile, now: number): AquariumFile {
  if (progressAt(file, now) < 1) return file;
  return anchor(startNextLife(file), now, 0, { frozen: false, finishedAt: null });
}
