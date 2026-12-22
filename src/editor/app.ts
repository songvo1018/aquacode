import type { AquariumFile, LampData, Species } from "../core/types";
import type { Store } from "./store";

export type Mode = "front" | "back";
export type Selection = { kind: "coral" | "backdrop" | "lamp"; id: string } | null;
/** Что появится по щелчку в аквариуме */
export type Tool = { kind: "coral"; species: Species } | { kind: "lamp"; type: LampData["type"] } | null;

export interface App {
  store: Store;
  mode: Mode;
  selection: Selection;
  tool: Tool;
  /** Каким сажать следующий коралл */
  brush: { colorSlot: number; size: number; age: number; layer: Record<Mode, number> };
  /** Аквариум, который ещё не создан: его показывает предпросмотр */
  draft: AquariumFile | null;
  /** Живых кораллов сейчас нет: жизнь закончилась */
  ended(): boolean;
  select(selection: Selection): void;
  setTool(tool: Tool): void;
  setMode(mode: Mode): void;
  setDraft(draft: AquariumFile | null): void;
  /** Правка относится к настоящему: предпросмотр прошлого её не показал бы */
  showEdit(): void;
  say(text: string): void;
  update(): void;
}
