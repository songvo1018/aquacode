import type { AquariumFile, Species } from "../core/types";

/** Связь окна обоев, которое владеет аквариумом, с редактором. */

export type Problem = { reason: "newer" | "corrupt" | "disk"; hasPrevious: boolean };

/** То, что меняют правкой. Отмена возвращает прежнее содержимое целиком. */
export type Content = Pick<AquariumFile, "journal" | "lamps" | "backdrop" | "theme">;
export const contentOf = ({ journal, lamps, backdrop, theme }: Content): Content => ({ journal, lamps, backdrop, theme });

export interface CreateOptions {
  name: string; rootSeed: number; density: number; species: Species[]; current: number; theme: string; lifespanMs: number;
}

export type Command =
  | { type: "hello" }
  /** Правка действует только в той жизни того аквариума, для которой сделана */
  | { type: "content"; id: string; lifeIndex: number; rev: number; content: Content }
  | { type: "name"; name: string }
  | { type: "frozen"; frozen: boolean }
  | { type: "lifespan"; lifespanMs: number }
  | { type: "rebirth"; rebirth: boolean }
  | { type: "finish" }
  | { type: "begin" }
  | { type: "create"; options: CreateOptions }
  | { type: "open"; id: string }
  | { type: "restore" };

export interface Snapshot {
  type: "snapshot";
  file: AquariumFile | null;
  /** Номер последней полученной правки: по нему редактор узнаёт устаревшие ответы */
  rev: number;
  /** Когда начато ручное завершение жизни, Date.now() */
  finishingSince: number | null;
  problem: Problem | null;
}

export const openLink = () => new BroadcastChannel("aquacode");
