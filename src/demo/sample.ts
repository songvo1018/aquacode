import { createFile } from "../core/file";
import type { AquariumFile, LampData } from "../core/types";
import { lampOf, loadSettings } from "./settings";

/** Прожектор по умолчанию. Берёт положение из настроек, сделанных до появления файла. */
export const firstLamp = (): LampData =>
  ({ id: "l1", type: "spot", ...lampOf(loadSettings()), colorSlot: 25, schedule: "always" });

/** Образец для страницы в браузере и замеров на ТВ: один коралл, утверждённый на этапе 1 */
export const sample = (): AquariumFile => ({
  ...createFile({ id: "sample", name: "", rootSeed: 123456789, now: Date.now(), density: 0, lamps: [firstLamp()], fish: [], urchins: [], objects: [] }),
  journal: [{
    id: 1, p: 0, type: "plant",
    coral: { id: "c1", species: "branching", x: 0.54, layer: 2, colorSlot: 14, variant: 0, size: 1, bornAt: 0, lean: -0.1 },
  }],
});
