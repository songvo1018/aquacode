/**
 * Координаты сцены: y от 0 (поверхность) до 1 (низ экрана), x в тех же
 * единицах (доля высоты). Положения в данных хранятся относительными (0–1).
 */

export const PART_BRANCH = 0;
export const PART_TIP = 1;
export const PART_POLYP = 2;
export const PART_DEBRIS = 3;
/** Борозда или отверстие: темнее поверхности, на которой лежит */
export const PART_GROOVE = 4;
export const PART_RIBBON = 5;
/** Утолщение на конце щупальца */
export const PART_BULB = 6;
/** Как ветка, но ниже основания не рисуется */
export const PART_DOME = 7;

/** Отрезок с круглыми концами, из которых состоит коралл. x отсчитывается от основания. */
export interface Part {
  x0: number; y0: number;
  x1: number; y1: number;
  r0: number; r1: number;
  /** 0 – дальняя ветка, 1 – ближняя */
  z: number;
  kind: number;
  /** 0 – живой, 1 – скелет */
  bleach: number;
  /** Насколько концы отрезка поддаются течению, 0–1 */
  sway0: number; sway1: number;
}

export const SPECIES = ["branching", "brain", "fan", "tube", "anemone", "algae"] as const;
export type Species = (typeof SPECIES)[number];

interface CoralBase {
  id: string;
  species: Species;
  /** 0–1 по ширине экрана */
  x: number;
  /** 0 – дальняя гряда, 1 – средняя, 2 – дно, 3 – ближний край дна */
  layer: number;
  colorSlot: number;
  variant: number;
  size: number;
}

export interface CoralData extends CoralBase {
  /** В единицах p, может быть отрицательным */
  bornAt: number;
  /** Наклон к лампе, записанный при посадке, радианы */
  lean: number;
}

export interface BackdropCoral extends CoralBase {
  /** Закреплённый возраст в единицах p */
  age: number;
}

export const FISH_SPECIES = ["minnow", "angelfish", "tang"] as const;
export type FishSpecies = (typeof FISH_SPECIES)[number];

/** Рыба хранится в файле, а её положение и покачивание вычисляются из времени. */
export interface FishData {
  id: string;
  species: FishSpecies;
  /** 0 – дальняя плоскость, 1 – средняя, 2 – ближняя */
  layer: number;
  colorSlot: number;
  variant: number;
  size: number;
}

/** Зерно движения добавляется к рыбе при построении модели и в файл не попадает. */
export interface FishState extends FishData {
  seed: number;
}

/** Морской ёж живёт на дне, его положение и форма не зависят от жизни. */
export interface UrchinData {
  id: string;
  /** 0–1 по ширине аквариума */
  x: number;
  /** 0 – дальняя плоскость, 1 – средняя, 2 – ближняя */
  layer: number;
  colorSlot: number;
  variant: number;
  size: number;
}

export const OBJECT_TYPES = ["castle", "shell", "bell"] as const;
export type ObjectType = (typeof OBJECT_TYPES)[number];

/** Декоративный объект на дне: замок, раковина или колокол. */
export interface ObjectData {
  id: string;
  type: ObjectType;
  /** 0–1 по ширине аквариума */
  x: number;
  layer: number;
  colorSlot: number;
  variant: number;
  size: number;
}

export type Edit =
  | { type: "plant"; coral: CoralData }
  | { type: "move"; coralId: string; x: number; layer: number }
  | { type: "recolor"; coralId: string; colorSlot: number }
  | { type: "reshape"; coralId: string; variant: number }
  | { type: "remove"; coralId: string };
export type JournalEntry = Edit & { id: number; p: number };

export interface LampData {
  id: string;
  type: "ambient" | "spot" | "point";
  /** 0–1 по ширине и высоте */
  x: number; y: number;
  /** Радианы, 0 – вниз */
  direction: number;
  size: number;
  power: number;
  colorSlot: number;
  schedule: "always" | "night" | "off";
}

export interface Clock {
  lifespanMs: number;
  /** UTC, ISO 8601 */
  anchorTime: string;
  anchorProgress: number;
  lastProgress: number;
  frozen: boolean;
  /** p, на котором жизнь завершили вручную: дальше кораллы не росли */
  finishedAt: number | null;
}

export interface LegacyLayer {
  lifeIndex: number;
  /** До какого p дожили кораллы */
  endedAt: number;
  corals: CoralData[];
}

export interface AquariumFile {
  schemaVersion: number;
  id: string;
  name: string;
  rootSeed: number;
  lifeIndex: number;
  clock: Clock;
  rebirth: boolean;
  theme: string;
  generation: { density: number; species: Species[]; current: number };
  lamps: LampData[];
  backdrop: BackdropCoral[];
  /** Рыбы живут поверх смены жизней: они не входят в журнал и наследие. */
  fish: FishData[];
  /** Морские ежи на дне, тоже поверх смены жизней. */
  urchins: UrchinData[];
  /** Декоративные объекты на дне. */
  objects: ObjectData[];
  journal: JournalEntry[];
  /** Слои от старых к новым */
  legacy: { sedimentLevel: number; layers: LegacyLayer[] };
}

export interface Relief {
  samples: number;
  /** По 4 значения на точку: дальняя гряда, средняя, дно, передний план (y верхнего края) */
  heights: Float32Array;
}

export interface CoralShape {
  /** Неповторим только среди живых и среди фоновых: у следов могут быть те же id */
  id: string;
  /** След прошлой жизни */
  past: boolean;
  /** Основание: x – 0–1 по ширине, y – доля высоты */
  x: number; y: number;
  layer: number;
  colorSlot: number;
  /** От дальних к ближним */
  parts: Part[];
}

export interface AquariumState {
  relief: Relief;
  /** От дальних к ближним: следы прошлых жизней, затем живые */
  corals: CoralShape[];
  /** Фоновые кораллы */
  backdrop: CoralShape[];
  /** Рыбы: параметры движения и цвета, положение считается рендерером по времени */
  fish: FishState[];
  /** Морские ежи на дне */
  urchins: CoralShape[];
  /** Замки, раковины и колокола на дне */
  objects: CoralShape[];
  /** Главный коралл: у его основания тень и пузыри, 0–1 по ширине */
  focusX: number;
  /** Угасание воды: 0 – расцвет, 1 – конец жизни */
  decline: number;
}
