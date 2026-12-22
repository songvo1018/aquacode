import { coralsAt } from "./journal";
import { MAX_SEDIMENT } from "./relief";
import type { AquariumFile, LegacyLayer } from "./types";

export const MAX_LAYERS = 5;
/** На сколько поднимает дно один исчезнувший слой, доля высоты */
const LAYER_SEDIMENT = 0.004;

const settle = (level: number, layers: number) => Math.min(MAX_SEDIMENT, level + layers * LAYER_SEDIMENT);

/** Кораллы закончившейся жизни становятся слоем следов. Часы не трогает. */
export function startNextLife(file: AquariumFile): AquariumFile {
  const endedAt = file.clock.finishedAt ?? 1;
  const layer: LegacyLayer = {
    lifeIndex: file.lifeIndex,
    endedAt,
    corals: coralsAt(file, endedAt).filter((c) => c.bornAt < endedAt),
  };
  const all = [...file.legacy.layers, layer];
  const layers = all.slice(-MAX_LAYERS);
  return {
    ...file,
    lifeIndex: file.lifeIndex + 1,
    clock: { ...file.clock, finishedAt: null },
    journal: [],
    legacy: { sedimentLevel: settle(file.legacy.sedimentLevel, all.length - layers.length), layers },
  };
}

/** Проходит несколько жизней. Вычисляются только последние 5, остальные видны лишь в уровне грунта. */
export function skipLives(file: AquariumFile, lives: number): AquariumFile {
  let next = file;
  const unseen = lives - MAX_LAYERS;
  if (unseen > 0) {
    next = {
      ...file,
      lifeIndex: file.lifeIndex + unseen,
      clock: { ...file.clock, finishedAt: null },
      journal: [],
      legacy: { sedimentLevel: settle(file.legacy.sedimentLevel, file.legacy.layers.length + unseen), layers: [] },
    };
  }
  for (let i = 0; i < Math.min(lives, MAX_LAYERS); i++) next = startNextLife(next);
  return next;
}
