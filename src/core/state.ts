import { coralsAt, GROWTH_SPAN } from "./journal";
import { lifeSeed, populate } from "./population";
import { clamp01, hash, smoothstep } from "./random";
import { buildRelief, groundAt } from "./relief";
import { RULES, type CoralAge } from "./species";
import { objectParts } from "./objects";
import { urchinParts } from "./urchins";
import type { AquariumFile, AquariumState, CoralData, CoralShape, FishState, Part } from "./types";

const BLOOM_START = 0.4;
const DECLINE_START = 0.75;
/** За столько p новой жизни вода светлеет после прошлой */
const DAWN = 0.04;
/** Номер вместо жизни: форма фоновых кораллов от жизней не зависит */
const BACKDROP_LIFE = 0xffffffff;

const declineAt = (p: number) => clamp01((p - DECLINE_START) / (1 - DECLINE_START));
const ageOf = (age: number, p: number): CoralAge => ({
  growth: clamp01(age / GROWTH_SPAN),
  bloom: smoothstep(GROWTH_SPAN * 0.6, BLOOM_START + 0.08, age),
  decline: declineAt(p),
});

type Grow = (age: CoralAge, groundOffset: (dx: number) => number) => Part[];
const grown = new Map<string, Grow>();

/** Построение формы дорогое, а зависит она только от этих значений */
function formOf(rootSeed: number, lifeIndex: number, coral: CoralData): Grow {
  const seed = hash(lifeSeed(rootSeed, lifeIndex), coral.id, coral.variant);
  const key = `${coral.species} ${seed} ${coral.lean}`;
  let form = grown.get(key);
  if (!form) {
    if (grown.size > 400) grown.clear();
    grown.set(key, (form = RULES[coral.species].form(seed, coral.lean)));
  }
  return form;
}

export interface AquariumModel {
  /**
   * Чистая функция от p: не читает часы и не помнит прошлых вызовов.
   * @param fade угасание при завершении жизни вручную, 0–1
   */
  stateAt(p: number, aspect: number, fade?: number): AquariumState;
}

export function createModel(file: AquariumFile): AquariumModel {
  const relief = buildRelief(file.rootSeed, file.legacy.sedimentLevel);
  const settled = populate(file);
  const { layers } = file.legacy;
  // Рыбы не зависят от жизни, но их движение — детерминированная анимация от seed
  const fish: FishState[] = file.fish.map((f) => ({ ...f, seed: hash(file.rootSeed, f.id, f.variant) }));
  // Ежи стоят на дне своей плоскости и не меняются со временем
  const urchins: CoralShape[] = file.urchins.map((u) => ({
    id: u.id,
    past: false,
    x: u.x,
    y: groundAt(relief, u.x, u.layer) + 0.008,
    layer: u.layer,
    colorSlot: u.colorSlot,
    parts: urchinParts(file.rootSeed, u),
  }));
  // Декоративные объекты тоже стоят на дне и не зависят от жизни
  const objects: CoralShape[] = file.objects.map((o) => ({
    id: o.id,
    past: false,
    x: o.x,
    y: groundAt(relief, o.x, o.layer) + 0.008,
    layer: o.layer,
    colorSlot: o.colorSlot,
    parts: objectParts(file.rootSeed, o),
  }));

  /** @param rest сколько жизней скелет уже лежит: он оседает и уходит в грунт */
  const shape = (coral: CoralData, lifeIndex: number, age: CoralAge, aspect: number, rest: number, past = false): CoralShape => {
    const grow = formOf(file.rootSeed, lifeIndex, coral);
    const { size, layer, colorSlot } = coral;
    const ground = groundAt(relief, coral.x, layer);
    const height = size / (1 + 0.8 * rest);
    const sway = Math.sqrt(size);
    const dim = 1 / (1 + 0.5 * rest);
    const parts = grow(age, (dx) => (ground - groundAt(relief, coral.x + (dx * size) / aspect, layer)) / height);
    return {
      id: coral.id,
      past,
      x: coral.x,
      y: ground + 0.008 + 0.012 * rest,
      layer,
      colorSlot,
      parts: parts.map((p) => ({
        ...p,
        x0: p.x0 * size, x1: p.x1 * size, y0: p.y0 * height, y1: p.y1 * height,
        r0: p.r0 * size, r1: p.r1 * size, z: p.z * dim, sway0: p.sway0 * sway, sway1: p.sway1 * sway,
      })),
    };
  };

  // Те же правила роста, но возраст закреплён и от p не зависит
  const backdropAt = (aspect: number) => file.backdrop.map((c) =>
    shape({ ...c, bornAt: 0, lean: 0 }, BACKDROP_LIFE, ageOf(c.age, c.age), aspect, 0));

  return {
    stateAt(p, aspect, fade = 0) {
      const lived = Math.min(p, file.clock.finishedAt ?? 1);
      const decline = Math.max(fade, declineAt(p));
      const corals: CoralShape[] = [];
      layers.forEach((layer, i) => {
        for (const c of layer.corals) {
          const growth = clamp01((layer.endedAt - c.bornAt) / GROWTH_SPAN);
          corals.push(shape(c, layer.lifeIndex, { growth, bloom: 0, decline: 1 }, aspect, layers.length - 1 - i + p, true));
        }
      });
      const living = coralsAt(file, lived, settled);
      for (const c of living) {
        const age = lived - c.bornAt;
        if (age < 0) continue;
        corals.push(shape(c, file.lifeIndex, { ...ageOf(age, p), decline }, aspect, 0));
      }
      const dusk = layers.length > 0 ? 1 - smoothstep(0, DAWN, p) : 0;
      return {
        relief,
        corals,
        focusX: living[0]?.x ?? 0.5,
        backdrop: backdropAt(aspect),
        fish,
        urchins,
        objects,
        decline: Math.max(decline, dusk),
      };
    },
  };
}
