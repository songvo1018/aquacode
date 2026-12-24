import { describe, expect, it } from "vitest";
import { advance, beginNewLife, DAY, finishLife, HOUR, progressAt, setFrozen, setLifespan } from "./clock";
import { createFile, parseFile, serialize } from "./file";
import { coralsAt, edit, plant } from "./journal";
import { MAX_LIVING, populate } from "./population";
import { hash } from "./random";
import { groundAt } from "./relief";
import { createModel } from "./state";
import { SPECIES, type AquariumFile, type AquariumState } from "./types";

const T0 = Date.parse("2026-12-22T14:00:00Z");
const LIFE = 30 * DAY;
const ASPECT = 16 / 9;
const make = (patch: Partial<AquariumFile> = {}): AquariumFile =>
  ({ ...createFile({ id: "t", name: "Тест", rootSeed: 123456789, now: T0 }), ...patch });
const coral = { species: "branching" as const, x: 0.3, layer: 2, colorSlot: 14, variant: 0, size: 0.5 };
const at = (file: AquariumFile, p: number) => createModel(file).stateAt(p, ASPECT);
/** Отпечаток состояния: число, вид и координаты с шагом много меньше 0,01 ячейки */
const print = (s: AquariumState) =>
  hash(...s.corals.flatMap((c) => [c.id, c.parts.length, ...c.parts.flatMap((p) =>
    [p.kind, p.x0, p.y0, p.x1, p.y1].map((v) => Math.round(v * 1e7)))]));

describe("состояние", () => {
  it("одинаково при повторных вызовах", () => {
    const file = make();
    for (const p of [0, 0.1, 0.45, 0.9, 1]) expect(at(file, p)).toEqual(at(file, p));
  });

  it("не зависит от системы: отпечатки закреплены", () => {
    const later = advance(make(), T0 + LIFE * 2.5);
    expect([0.05, 0.3, 0.6, 0.95].map((p) => print(at(make(), p))).concat(print(at(later, 0.5)))).toMatchSnapshot();
  });

  it("прямое вычисление p = 0,8 совпадает с последовательным", () => {
    let file = make();
    const model = createModel(file);
    for (let i = 1; i <= 80; i++) {
      file = advance(file, T0 + (LIFE * i) / 100);
      model.stateAt(i / 100, ASPECT);
    }
    expect(progressAt(file, T0 + LIFE * 0.8)).toBeCloseTo(0.8, 12);
    expect(createModel(file).stateAt(0.8, ASPECT)).toEqual(at(make(), 0.8));
    expect(model.stateAt(0.8, ASPECT)).toEqual(at(make(), 0.8));
  });

  it("рост непрерывен: за малый шаг коралл не прыгает", () => {
    const model = createModel(make());
    const top = (p: number) => Math.min(...model.stateAt(p, ASPECT).corals[0].parts.map((q) => q.y1));
    for (let p = 0.001; p < 0.4; p += 0.001) expect(Math.abs(top(p + 0.001) - top(p))).toBeLessThan(0.01);
  });

  it("разные seed дают разные аквариумы", () => {
    expect(print(at(make(), 0.5))).not.toBe(print(at(make({ rootSeed: 5 }), 0.5)));
  });
});

describe("часы", () => {
  it("заморозка на неделю не меняет p", () => {
    const frozen = setFrozen(make(), true, T0 + 10 * DAY);
    const p = progressAt(frozen, T0 + 10 * DAY);
    expect(progressAt(advance(frozen, T0 + 17 * DAY), T0 + 17 * DAY)).toBe(p);
    const back = setFrozen(frozen, false, T0 + 17 * DAY);
    expect(progressAt(back, T0 + 17 * DAY)).toBe(p);
    expect(progressAt(back, T0 + 20 * DAY)).toBeCloseTo(p + 0.1, 12);
  });

  it("перевод часов назад не уменьшает p", () => {
    const file = advance(make(), T0 + 15 * DAY);
    expect(progressAt(file, T0 + 2 * DAY)).toBe(0.5);
    expect(progressAt(advance(file, T0 - 100 * DAY), T0 - 100 * DAY)).toBe(0.5);
  });

  it("смена длины жизни не меняет текущий p", () => {
    const now = T0 + 9 * DAY;
    const file = setLifespan(make(), 60 * DAY, now);
    expect(progressAt(file, now)).toBeCloseTo(0.3, 12);
    expect(progressAt(file, now + 6 * DAY)).toBeCloseTo(0.4, 12);
    expect(setLifespan(file, 1, now).clock.lifespanMs).toBe(HOUR);
  });

  it("«не перерождаться» оставляет p = 1 до ручного запуска", () => {
    const now = T0 + 400 * DAY;
    const file = advance(make({ rebirth: false }), now);
    expect([progressAt(file, now), file.lifeIndex]).toEqual([1, 0]);
    // Включённое позже перерождение не должно засчитать время ожидания
    expect(advance({ ...file, rebirth: true }, now + 1000).lifeIndex).toBe(1);
    const next = beginNewLife(file, now + DAY);
    expect([progressAt(next, now + DAY), next.lifeIndex, next.legacy.layers.length]).toEqual([0, 1, 1]);
  });
});

describe("наследие", () => {
  it("переход создаёт следы, шестой слой вытесняет самый старый", () => {
    let file = make();
    for (let i = 1; i <= 5; i++) {
      file = advance(file, T0 + LIFE * i);
      expect(file.legacy.layers.map((l) => l.lifeIndex)).toEqual(Array.from({ length: i }, (_, k) => k));
      expect(file.legacy.sedimentLevel).toBe(0);
    }
    file = advance(file, T0 + LIFE * 6);
    expect(file.legacy.layers.map((l) => l.lifeIndex)).toEqual([1, 2, 3, 4, 5]);
    expect(file.legacy.sedimentLevel).toBeGreaterThan(0);
  });

  it("правки уходят в следы, журнал очищается, лампы остаются", () => {
    const planted = plant(make(), coral, T0 + DAY)!;
    const next = advance(planted, T0 + LIFE);
    expect(next.journal).toEqual([]);
    expect(next.lamps).toEqual(planted.lamps);
    expect(next.legacy.layers[0].corals.map((c) => c.id)).toContain("c1");
  });

  it("пять жизней подряд и сразу дают одно и то же", () => {
    let step = make();
    for (let i = 1; i <= 5; i++) step = advance(step, T0 + LIFE * i);
    const jump = advance(make(), T0 + LIFE * 5);
    expect(jump.legacy).toEqual(step.legacy);
    expect(jump.lifeIndex).toBe(step.lifeIndex);
  });

  it("новые кораллы чаще растут у скелетов", () => {
    let near = 0;
    let total = 0;
    let blind = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const next = advance(make({ rootSeed: seed }), T0 + LIFE);
      const old = next.legacy.layers[0].corals;
      const close = (f: AquariumFile) => populate(f).filter((c) => old.some((o) => Math.abs(o.x - c.x) < 0.03)).length;
      total += populate(next).length;
      near += close(next);
      blind += close({ ...next, legacy: { sedimentLevel: 0, layers: [] } });
    }
    expect(near / total).toBeGreaterThan((blind / total) * 1.5);
  });

  it("жизнь 1 час после года отсутствия открывается быстро, грунт не выше 30%", () => {
    const file = setLifespan(make(), HOUR, T0);
    const now = T0 + 365 * DAY + HOUR / 2;
    const started = performance.now();
    const next = advance(file, now);
    const state = at(next, progressAt(next, now));
    expect(performance.now() - started).toBeLessThan(2000);
    expect(next.lifeIndex).toBe(8760);
    expect(next.legacy.layers).toHaveLength(5);
    for (let x = 0; x <= 1; x += 0.01) expect(groundAt(state.relief, x)).toBeGreaterThanOrEqual(0.6999);
  });

  it("завершённая вручную жизнь не дорастает", () => {
    const now = T0 + LIFE * 0.2;
    const file = finishLife(make({ rebirth: false }), now);
    expect([progressAt(file, now), file.clock.finishedAt]).toEqual([1, 0.2]);
    const heights = (s: AquariumState) => Math.min(...s.corals[0].parts.map((p) => p.y1));
    const before = createModel(make()).stateAt(0.2, ASPECT, 1);
    expect(heights(at(file, 1))).toBe(heights(before));
    const reborn = finishLife(make(), now);
    expect([reborn.lifeIndex, progressAt(reborn, now), reborn.legacy.layers[0].endedAt]).toEqual([1, 0, 0.2]);
  });

  it("смена жизни не даёт скачка: скелеты стоят там же", () => {
    const last = at(make(), 1);
    const first = at(advance(make(), T0 + LIFE), 0);
    expect(first.corals.slice(0, last.corals.length).map((c) => c.parts.map((p) => [p.x0, p.y0])))
      .toEqual(last.corals.map((c) => c.parts.map((p) => [p.x0, p.y0])));
    expect(first.decline).toBe(last.decline);
  });
});

it("фоновые кораллы не меняются при любом p и после перехода, следов не оставляют", () => {
  const file = make({ backdrop: [{ ...coral, id: "b1", age: 0.3 }] });
  const want = at(file, 0).backdrop;
  expect(want[0].parts.length).toBeGreaterThan(50);
  for (const p of [0.2, 0.8, 1]) expect(at(file, p).backdrop).toEqual(want);
  const next = advance(file, T0 + LIFE);
  expect(at(next, 0.5).backdrop).toEqual(want);
  expect(next.legacy.layers[0].corals.map((c) => c.id)).not.toContain("b1");
});

describe.each(SPECIES)("вид %s", (species) => {
  const only = (seed: number) => make({
    rootSeed: seed, generation: { density: 0, species: [], current: 0.4 },
    journal: [{ id: 1, p: 0, type: "plant", coral: { ...coral, species, id: "c1", size: 1, bornAt: 0, lean: 0 } }],
  });
  /** Высота и ширина */
  const box = (s: AquariumState) => {
    const parts = s.corals[0].parts;
    return [-Math.min(...parts.map((p) => Math.min(p.y0, p.y1) - p.r1)), Math.max(...parts.map((p) => Math.max(p.x0, p.x1)))];
  };

  it("есть в любом возрасте, растёт без рывков", () => {
    const model = createModel(only(1));
    for (const p of [0, 0.15, 0.3, 0.5, 0.9, 1]) expect(model.stateAt(p, ASPECT).corals[0].parts.length).toBeGreaterThan(0);
    let last = box(model.stateAt(0, ASPECT));
    expect(last[0]).toBeLessThan(box(model.stateAt(0.5, ASPECT))[0] * 0.5);
    for (let p = 0.001; p <= 0.4; p += 0.001) {
      const next = box(model.stateAt(p, ASPECT));
      expect(Math.abs(next[0] - last[0])).toBeLessThan(0.02);
      last = next;
    }
  });

  it("разные seed заметно отличаются, координаты конечны", () => {
    const [a, b] = [1, 2].map((seed) => at(only(seed), 0.5));
    expect(print(a)).not.toBe(print(b));
    for (const p of a.corals[0].parts) for (const v of Object.values(p)) expect(Number.isFinite(v)).toBe(true);
  });
});

describe("журнал", () => {
  it("правки действуют со своего p", () => {
    const now = T0 + LIFE * 0.5;
    let file = edit(make(), { type: "move", coralId: "a0", x: 0.9, layer: 1 }, now);
    file = edit(file, { type: "remove", coralId: "a1" }, now);
    const ids = (p: number) => coralsAt(file, p).map((c) => c.id);
    expect(coralsAt(file, 0.4)[0].x).not.toBe(0.9);
    expect(coralsAt(file, 0.6)[0].x).toBe(0.9);
    expect(ids(0.4)).toContain("a1");
    expect(ids(0.6)).not.toContain("a1");
  });

  it("посаженный в заморозке сразу взрослый", () => {
    const now = T0 + LIFE * 0.1;
    const file = plant(setFrozen(make(), true, now), coral, now)!;
    expect(coralsAt(file, 0.1).at(-1)!.bornAt).toBeCloseTo(-0.2, 12);
  });

  it("не больше 60 живых", () => {
    let file: AquariumFile | null = make();
    let n = 0;
    for (let next = file; next; next = plant(next, coral, T0)!) { file = next; n++; }
    expect(coralsAt(file, 0)).toHaveLength(MAX_LIVING);
    expect(n).toBeLessThanOrEqual(MAX_LIVING + 1);
  });
});

describe("файл", () => {
  it("сохраняется и читается без потерь", () => {
    const file = advance(plant(make(), coral, T0 + DAY)!, T0 + LIFE * 2.4);
    expect(parseFile(serialize(file))).toEqual({ ok: true, file, migratedFrom: null });
  });

  it("новая версия и повреждения не открываются", () => {
    const text = serialize(make());
    expect(parseFile(text.replace('"schemaVersion": 5', '"schemaVersion": 6'))).toEqual({ ok: false, reason: "newer" });
    for (const bad of ["", "[]", text.slice(0, -20), text.replace('"rebirth": true', '"rebirth": 1'), "\0".repeat(50)])
      expect(parseFile(bad)).toEqual({ ok: false, reason: "corrupt" });
  });

  it("старая версия мигрирует", () => {
    const old = serialize(make()).replace('"schemaVersion": 5', '"schemaVersion": 0').replace('"name"', '"title"');
    const result = parseFile(old, {
      0: ({ title, ...rest }) => ({ ...rest, name: title }),
      1: (o) => ({ ...o, fish: [] }),
      2: (o) => ({ ...o, urchins: [] }),
      3: (o) => o,
      4: (o) => ({ ...o, objects: [] }),
    });
    expect(result).toMatchObject({ ok: true, migratedFrom: 0, file: { name: "Тест", schemaVersion: 5, fish: [], urchins: [], objects: [] } });
  });

  it("файл версии 1 получает рыб, ежей и объекты", () => {
    const { fish, urchins, objects, ...v1 } = { ...make(), schemaVersion: 1 };
    const result = parseFile(JSON.stringify(v1));
    expect(result).toMatchObject({ ok: true, migratedFrom: 1 });
    if (!result.ok) return;
    expect(result.file.fish).toHaveLength(6);
    expect(result.file.urchins).toHaveLength(4);
    expect(result.file.objects).toHaveLength(3);
    expect(new Set(result.file.fish.map((f) => f.layer))).toEqual(new Set([0, 1, 2]));
    expect(new Set(result.file.fish.map((f) => f.species))).toEqual(new Set(["minnow", "angelfish", "tang"]));
  });

  it("файл версии 2 получает ежей, виды рыб и объекты", () => {
    const { urchins, objects, ...rest } = make();
    const v2 = { ...rest, schemaVersion: 2, fish: rest.fish.map(({ species, ...f }) => f) };
    const result = parseFile(JSON.stringify(v2));
    expect(result).toMatchObject({ ok: true, migratedFrom: 2 });
    if (!result.ok) return;
    expect(result.file.fish).toHaveLength(6);
    expect(result.file.urchins).toHaveLength(4);
    expect(result.file.objects).toHaveLength(3);
    expect(result.file.fish.every((f) => f.species !== undefined)).toBe(true);
  });

  it("файл версии 3 получает виды рыб и объекты", () => {
    const base = make();
    const { objects, ...rest } = base;
    const v3 = { ...rest, schemaVersion: 3, fish: base.fish.map(({ species, ...f }) => f) };
    const result = parseFile(JSON.stringify(v3));
    expect(result).toMatchObject({ ok: true, migratedFrom: 3 });
    if (!result.ok) return;
    expect(result.file.fish.map((f) => f.id)).toEqual(base.fish.map((f) => f.id));
    expect(result.file.urchins).toHaveLength(4);
    expect(result.file.objects).toHaveLength(3);
    expect(new Set(result.file.fish.map((f) => f.species))).toEqual(new Set(["minnow", "angelfish", "tang"]));
  });

  it("файл версии 4 получает объекты", () => {
    const base = make();
    const { objects, ...rest } = base;
    const v4 = { ...rest, schemaVersion: 4 };
    const result = parseFile(JSON.stringify(v4));
    expect(result).toMatchObject({ ok: true, migratedFrom: 4 });
    if (!result.ok) return;
    expect(result.file.objects).toHaveLength(3);
    expect(new Set(result.file.objects.map((o) => o.type))).toEqual(new Set(["castle", "shell", "bell"]));
  });

  it("в каждой плоскости рыбы двух разных видов", () => {
    const file = make();
    for (const layer of [0, 1, 2]) {
      const species = file.fish.filter((f) => f.layer === layer).map((f) => f.species);
      expect(species).toHaveLength(2);
      expect(new Set(species).size).toBe(2);
    }
  });

  it("объекты занимают все три плоскости", () => {
    const file = make();
    expect(new Set(file.objects.map((o) => o.layer))).toEqual(new Set([0, 1, 2]));
    expect(new Set(file.objects.map((o) => o.type))).toEqual(new Set(["castle", "shell", "bell"]));
  });

  it("объекты попадают в состояние с геометрией", () => {
    const file = make();
    const state = at(file, 0.5);
    expect(state.objects.map((o) => o.id)).toEqual(file.objects.map((o) => o.id));
    for (const object of state.objects) expect(object.parts.length).toBeGreaterThan(3);
  });

  it("рыбы, ежи и объекты переживают смену жизни", () => {
    const file = make();
    const next = advance(file, T0 + LIFE);
    expect(next.fish).toEqual(file.fish);
    expect(next.urchins).toEqual(file.urchins);
    expect(next.objects).toEqual(file.objects);
    expect(JSON.stringify(next.legacy)).not.toContain('"f1"');
  });
});
