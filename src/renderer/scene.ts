import type { AquariumModel } from "../core/state";
import type { AquariumFile, AquariumState } from "../core/types";
import type { PixelSize } from "./pixels";
import type { FrameView, Renderer } from "./renderer";

/** Меняется, когда модель нужно построить заново. Ход часов и лампы на неё не влияют. */
export const modelKey = (file: AquariumFile) =>
  JSON.stringify([file.id, file.rootSeed, file.generation, file.lifeIndex, file.clock.finishedAt, file.journal, file.legacy.sedimentLevel, file.legacy.layers.length, file.backdrop, file.fish, file.urchins, file.objects]);

/** Меньшее изменение возраста на экране не видно, геометрию ради него не перестраиваем */
const STEP = 1 / 2000;

export class Scene {
  private shown: { model: AquariumModel; p: number; fade: number; aspect: number } | null = null;

  /** Что сейчас на экране */
  state: AquariumState | null = null;

  constructor(readonly renderer: Renderer) {}

  resize(pixels: PixelSize, cellWidth: number): void {
    this.renderer.resize(pixels.w, pixels.h, cellWidth);
  }

  draw(model: AquariumModel, age: { p: number; fade: number }, view: FrameView): void {
    const { renderer, shown } = this;
    const { aspect } = renderer;
    if (
      !shown || shown.model !== model || shown.aspect !== aspect ||
      Math.abs(shown.p - age.p) >= STEP || Math.abs(shown.fade - age.fade) >= 0.01 || (age.p === 1 && shown.p !== 1)
    ) {
      const state = model.stateAt(age.p, aspect, age.fade);
      this.state = state;
      renderer.setState(state);
      this.shown = { model, ...age, aspect };
    }
    renderer.render(view);
  }
}
