import { DAY, MAX_LIFESPAN, MIN_LIFESPAN } from "./clock";
import { defaultFish, fishSpeciesAt, FISH_LAYERS, MAX_FISH } from "./fish";
import { MAX_LAYERS } from "./legacy";
import { defaultObjects, MAX_OBJECTS, OBJECT_LAYERS } from "./objects";
import { MAX_SEDIMENT } from "./relief";
import { defaultUrchins, MAX_URCHINS, URCHIN_LAYERS } from "./urchins";
import { FISH_SPECIES, OBJECT_TYPES, SPECIES, type AquariumFile, type FishData, type LampData, type ObjectData, type Species, type UrchinData } from "./types";

export const SCHEMA_VERSION = 5;
export const MAX_LAMPS = 8;
export const MAX_BACKDROP = 30;

type Json = Record<string, unknown>;
/** MIGRATIONS[n] переводит файл версии n в версию n + 1 */
const MIGRATIONS: Record<number, (old: Json) => Json> = {
  // v1 → v2: рыбы получают детерминированное население от корневого seed
  1: (old) => ({ ...old, fish: defaultFish(Number(old.rootSeed) >>> 0) }),
  // v2 → v3: морские ежи на дне
  2: (old) => ({ ...old, urchins: defaultUrchins(Number(old.rootSeed) >>> 0) }),
  // v3 → v4: у старых рыб появляется вид; сохраняем самих рыб и их параметры
  3: (old) => ({
    ...old,
    fish: Array.isArray(old.fish)
      ? old.fish.map((f, i) => {
          const fish = typeof f === "object" && f !== null ? (f as Json) : {};
          return { ...fish, species: fishSpeciesAt(i) };
        })
      : old.fish,
  }),
  // v4 → v5: декоративные объекты на дне
  4: (old) => ({ ...old, objects: defaultObjects(Number(old.rootSeed) >>> 0) }),
};

export type ParseResult =
  | { ok: true; file: AquariumFile; migratedFrom: number | null }
  /** newer – файл из более новой программы: не открывать и не перезаписывать */
  | { ok: false; reason: "newer" | "corrupt" };

export function createFile(options: {
  id: string; name: string; rootSeed: number; now: number; lamps?: LampData[]; fish?: FishData[];
  urchins?: UrchinData[]; objects?: ObjectData[];
  density?: number; species?: Species[]; current?: number; theme?: string; lifespanMs?: number;
}): AquariumFile {
  const rootSeed = options.rootSeed >>> 0;
  return {
    schemaVersion: SCHEMA_VERSION,
    id: options.id,
    name: options.name,
    rootSeed,
    lifeIndex: 0,
    clock: {
      lifespanMs: options.lifespanMs ?? 30 * DAY,
      anchorTime: new Date(options.now).toISOString(),
      anchorProgress: 0,
      lastProgress: 0,
      frozen: false,
      finishedAt: null,
    },
    rebirth: true,
    theme: options.theme ?? "depth",
    generation: { density: options.density ?? 0.6, species: options.species ?? [...SPECIES], current: options.current ?? 0.4 },
    lamps: options.lamps ?? [],
    backdrop: [],
    fish: options.fish ?? defaultFish(rootSeed),
    urchins: options.urchins ?? defaultUrchins(rootSeed),
    objects: options.objects ?? defaultObjects(rootSeed),
    journal: [],
    legacy: { sedimentLevel: 0, layers: [] },
  };
}

export const serialize = (file: AquariumFile) => JSON.stringify(file, null, 1);

// Разбор: любое несоответствие бросает исключение, наружу выходит "corrupt"
const fail = (): never => {
  throw new Error("bad field");
};
const object = (v: unknown): Json => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Json) : fail());
const number = (v: unknown, min = -Infinity, max = Infinity): number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : fail();
const integer = (v: unknown, min: number, max: number): number => (Number.isInteger(v) ? number(v, min, max) : fail());
const text = (v: unknown): string => (typeof v === "string" ? v : fail());
const flag = (v: unknown): boolean => (typeof v === "boolean" ? v : fail());
const oneOf = <T extends string>(v: unknown, all: readonly T[]): T => (all.includes(v as T) ? (v as T) : fail());
const list = <T>(v: unknown, item: (v: unknown) => T, max = Infinity): T[] =>
  Array.isArray(v) && v.length <= max ? v.map(item) : fail();

const place = (o: Json) => ({
  id: text(o.id),
  species: oneOf(o.species, SPECIES),
  x: number(o.x, 0, 1),
  layer: integer(o.layer, 0, 3),
  colorSlot: integer(o.colorSlot, 0, 31),
  variant: integer(o.variant, 0, 0xffffffff),
  size: number(o.size ?? 1, 0.05, 4),
});
const coral = (v: unknown) => {
  const o = object(v);
  return { ...place(o), bornAt: number(o.bornAt, -1, 1), lean: number(o.lean ?? 0, -1, 1) };
};
const backdrop = (v: unknown) => {
  const o = object(v);
  return { ...place(o), age: number(o.age, 0, 1) };
};
const fishOf = (v: unknown): FishData => {
  const o = object(v);
  return {
    id: text(o.id),
    species: oneOf(o.species, FISH_SPECIES),
    layer: integer(o.layer, 0, FISH_LAYERS - 1),
    colorSlot: integer(o.colorSlot, 0, 31),
    variant: integer(o.variant, 0, 0xffffffff),
    size: number(o.size, 0.05, 4),
  };
};
const urchinOf = (v: unknown): UrchinData => {
  const o = object(v);
  return {
    id: text(o.id),
    x: number(o.x, 0, 1),
    layer: integer(o.layer, 0, URCHIN_LAYERS - 1),
    colorSlot: integer(o.colorSlot, 0, 31),
    variant: integer(o.variant, 0, 0xffffffff),
    size: number(o.size, 0.05, 4),
  };
};
const objectOf = (v: unknown): ObjectData => {
  const o = object(v);
  return {
    id: text(o.id),
    type: oneOf(o.type, OBJECT_TYPES),
    x: number(o.x, 0, 1),
    layer: integer(o.layer, 0, OBJECT_LAYERS - 1),
    colorSlot: integer(o.colorSlot, 0, 31),
    variant: integer(o.variant, 0, 0xffffffff),
    size: number(o.size, 0.05, 4),
  };
};
const lamp = (v: unknown): LampData => {
  const o = object(v);
  return {
    id: text(o.id),
    type: oneOf(o.type, ["ambient", "spot", "point"]),
    x: number(o.x, 0, 1),
    y: number(o.y, 0, 1),
    direction: number(o.direction ?? 0, -4, 4),
    size: number(o.size ?? 1, 0.1, 5),
    power: number(o.power, 0, 5),
    colorSlot: integer(o.colorSlot, 0, 31),
    schedule: oneOf(o.schedule, ["always", "night", "off"]),
  };
};
const entry = (v: unknown) => {
  const o = object(v);
  const head = { id: integer(o.id, 0, Number.MAX_SAFE_INTEGER), p: number(o.p, 0, 1) };
  const type = oneOf(o.type, ["plant", "move", "recolor", "reshape", "remove"]);
  if (type === "plant") return { ...head, type, coral: coral(o.coral) };
  const coralId = text(o.coralId);
  if (type === "move") return { ...head, type, coralId, x: number(o.x, 0, 1), layer: integer(o.layer, 0, 3) };
  if (type === "recolor") return { ...head, type, coralId, colorSlot: integer(o.colorSlot, 0, 31) };
  if (type === "reshape") return { ...head, type, coralId, variant: integer(o.variant, 0, 0xffffffff) };
  return { ...head, type, coralId };
};

function read(o: Json): AquariumFile {
  const clock = object(o.clock);
  const generation = object(o.generation);
  const legacy = object(o.legacy);
  const anchorTime = text(clock.anchorTime);
  number(Date.parse(anchorTime));
  return {
    schemaVersion: SCHEMA_VERSION,
    id: text(o.id),
    name: text(o.name),
    rootSeed: integer(o.rootSeed, 0, 0xffffffff),
    lifeIndex: integer(o.lifeIndex, 0, Number.MAX_SAFE_INTEGER),
    clock: {
      lifespanMs: number(clock.lifespanMs, MIN_LIFESPAN, MAX_LIFESPAN),
      anchorTime,
      anchorProgress: number(clock.anchorProgress, 0, 1),
      lastProgress: number(clock.lastProgress, 0, 1),
      frozen: flag(clock.frozen),
      finishedAt: (clock.finishedAt ?? null) === null ? null : number(clock.finishedAt, 0, 1),
    },
    rebirth: flag(o.rebirth),
    theme: text(o.theme),
    generation: {
      density: number(generation.density, 0, 1),
      species: list(generation.species, (v) => oneOf(v, SPECIES)),
      current: number(generation.current, 0, 1),
    },
    lamps: list(o.lamps, lamp, MAX_LAMPS),
    backdrop: list(o.backdrop, backdrop, MAX_BACKDROP),
    fish: list(o.fish, fishOf, MAX_FISH),
    urchins: list(o.urchins, urchinOf, MAX_URCHINS),
    objects: list(o.objects, objectOf, MAX_OBJECTS),
    journal: list(o.journal, entry),
    legacy: {
      sedimentLevel: number(legacy.sedimentLevel, 0, MAX_SEDIMENT),
      layers: list(legacy.layers, (v) => {
        const l = object(v);
        return {
          lifeIndex: integer(l.lifeIndex, 0, Number.MAX_SAFE_INTEGER),
          endedAt: number(l.endedAt, 0, 1),
          corals: list(l.corals, coral),
        };
      }, MAX_LAYERS),
    },
  };
}

export function parseFile(source: string, migrations = MIGRATIONS, current = SCHEMA_VERSION): ParseResult {
  try {
    let raw = object(JSON.parse(source));
    const from = integer(raw.schemaVersion, 0, Number.MAX_SAFE_INTEGER);
    if (from > current) return { ok: false, reason: "newer" };
    for (let v = from; v < current; v++) raw = (migrations[v] ?? fail)(raw);
    return { ok: true, file: read(raw), migratedFrom: from < current ? from : null };
  } catch {
    return { ok: false, reason: "corrupt" };
  }
}
