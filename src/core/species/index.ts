import type { Species } from "../types";
import { algae } from "./algae";
import { anemone } from "./anemone";
import { brain } from "./brain";
import { branchingParts, buildBranchingForm } from "./branching";
import { fan } from "./fan";
import type { SpeciesForm } from "./form";
import { tube } from "./tube";

export type { CoralAge } from "./form";

export interface SpeciesRule {
  form: SpeciesForm;
  /** Цвета, которые выбирает автоматическое заселение: первые слоты шкал из палитры */
  colors: readonly number[];
}

/** Новый вид – новый модуль и строка здесь. */
export const RULES: Record<Species, SpeciesRule> = {
  branching: {
    form: (seed, lean) => {
      const form = buildBranchingForm(seed, lean);
      return (age, groundOffset) => branchingParts(form, age, groundOffset);
    },
    colors: [14, 14, 27],
  },
  brain: { form: brain, colors: [13, 24, 27] },
  fan: { form: fan, colors: [27, 14, 31] },
  tube: { form: tube, colors: [24, 27, 31] },
  anemone: { form: anemone, colors: [27, 31, 24] },
  algae: { form: algae, colors: [24, 7, 31] },
};
