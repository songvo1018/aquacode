import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DAY, progressAt } from "../core/clock";
import { parseFile } from "../core/file";
import { contentOf, type Command, type Content, type CreateOptions } from "./link";
import { FINISH_MS, Session, type Disk } from "./session";

/** Диск в памяти с тем же поведением, что и storage.rs */
class Memory implements Disk {
  id: string | null = null;
  files = new Map<string, string>();
  writes = 0;
  async load(id = this.id) {
    return { id, text: this.files.get(id ?? "") ?? null, previous: this.files.get(`${id}.bak`) ?? null };
  }
  async save(id: string, text: string) {
    const old = this.files.get(id);
    if (old) this.files.set(`${id}.bak`, old);
    this.files.set(id, text);
    this.id = id;
    this.writes++;
  }
  async setAside(id: string, label: string, keep: boolean) {
    const text = this.files.get(id);
    if (text === undefined) return;
    this.files.set(`${id}.${label}`, text);
    if (!keep) this.files.delete(id);
  }
}

let n = 0;
const lamps = [{ id: "l1", type: "spot" as const, x: 0.3, y: 0.2, direction: 0, size: 1, power: 1, colorSlot: 25, schedule: "always" as const }];
const content = (s: Session, rev: number, change: Partial<Content>): Command =>
  ({ type: "content", id: s.file!.id, lifeIndex: s.file!.lifeIndex, rev, content: { ...contentOf(s.file!), ...change } });
const options: CreateOptions = { name: "Второй", rootSeed: 5, density: 0.5, species: ["fan"], current: 1, theme: "neon", lifespanMs: DAY };
const start = async (disk: Memory) => {
  const session = new Session(disk, () => ({ id: `id-${++n}`, name: "Риф", rootSeed: n, lamps }), () => {});
  await session.open();
  return session;
};

beforeEach(() => vi.useFakeTimers({ now: Date.parse("2026-12-22T14:00:00Z") }));
afterEach(() => vi.useRealTimers());

it("создаёт аквариум при первом запуске и открывает его же потом", async () => {
  const disk = new Memory();
  const first = await start(disk);
  await vi.advanceTimersByTimeAsync(1000);
  const again = await start(disk);
  expect(again.file!.id).toBe(first.file!.id);
});

it("при непрерывных правках сохраняет не реже чем раз в 2 секунды", async () => {
  const disk = new Memory();
  const session = await start(disk);
  for (let i = 0; i < 30; i++) {
    await session.command(content(session, i + 1, { lamps: [{ ...lamps[0], x: i / 30 }] }));
    await vi.advanceTimersByTimeAsync(100);
  }
  expect(disk.writes).toBeGreaterThanOrEqual(4);
  await vi.advanceTimersByTimeAsync(500);
  expect(parseFile(disk.files.get(disk.id!)!)).toMatchObject({ file: { lamps: [{ x: 29 / 30 }] } });
});

it("завершение жизни: угасание, затем новая жизнь со следами", async () => {
  const session = await start(new Memory());
  vi.setSystemTime(Date.now() + 10 * DAY);
  await session.command({ type: "finish" });
  vi.setSystemTime(Date.now() + FINISH_MS / 2);
  expect(session.view().fade).toBeCloseTo(0.5);
  expect(session.file!.lifeIndex).toBe(0);
  vi.setSystemTime(Date.now() + FINISH_MS);
  expect(session.view()).toEqual({ p: 0, fade: 0 });
  expect(session.file!.legacy.layers).toHaveLength(1);
});

it("повреждённый файл не удаляет и открывает предыдущую копию", async () => {
  const disk = new Memory();
  const first = await start(disk);
  await vi.advanceTimersByTimeAsync(1000);
  await first.command({ type: "frozen", frozen: true });
  await vi.advanceTimersByTimeAsync(1000);
  const id = disk.id!;
  disk.files.set(id, "{ обрыв");
  const session = await start(disk);
  expect(session.problem).toEqual({ reason: "corrupt", hasPrevious: true });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(disk.files.get(id)).toBe("{ обрыв");
  await session.command({ type: "restore" });
  await vi.advanceTimersByTimeAsync(1000);
  expect(session.file!.id).toBe(id);
  expect(disk.files.get(`${id}.damaged`)).toBe("{ обрыв");
  expect(parseFile(disk.files.get(id)!).ok).toBe(true);
});

it("файл более новой версии не трогает даже при создании нового", async () => {
  const disk = new Memory();
  await start(disk);
  await vi.advanceTimersByTimeAsync(1000);
  const id = disk.id!;
  const newer = disk.files.get(id)!.replace('"schemaVersion": 1', '"schemaVersion": 9');
  disk.files.set(id, newer);
  const session = await start(disk);
  expect(session.problem?.reason).toBe("newer");
  await session.command({ type: "create", options });
  await vi.advanceTimersByTimeAsync(1000);
  expect(disk.id).not.toBe(id);
  expect(disk.files.get(id)).toBe(newer);
});

it("«не перерождаться» действует с момента переключения", async () => {
  const session = await start(new Memory());
  await session.command({ type: "rebirth", rebirth: false });
  vi.setSystemTime(Date.now() + 90 * DAY);
  expect(session.view().p).toBe(1);
  await session.command({ type: "begin" });
  expect(progressAt(session.file!, Date.now())).toBe(0);
  expect(session.file!.lifeIndex).toBe(1);
});

it("смена аквариума не теряет последнюю правку, возврат открывает его таким же", async () => {
  const disk = new Memory();
  const session = await start(disk);
  const first = session.file!.id;
  await session.command(content(session, 1, { theme: "amber" }));
  await session.command({ type: "create", options });
  await vi.advanceTimersByTimeAsync(1000);
  expect(session.file).toMatchObject({ name: "Второй", theme: "neon", generation: { species: ["fan"], current: 1 } });
  const second = session.file!.id;
  vi.setSystemTime(Date.now() + 1.5 * DAY);
  await session.command({ type: "open", id: first });
  expect(session.file).toMatchObject({ id: first, theme: "amber" });
  expect(disk.id).toBe(first);
  // Пока аквариум был закрыт, его время шло
  await session.command({ type: "open", id: second });
  expect(session.file!.lifeIndex).toBe(1);
});

it("не читается – остаётся открытым нынешний", async () => {
  const disk = new Memory();
  const session = await start(disk);
  disk.files.set("bad", "{");
  const { id } = session.file!;
  await session.command({ type: "open", id: "bad" });
  await session.command({ type: "open", id: "нет такого" });
  expect(session.file!.id).toBe(id);
  expect(disk.files.get("bad")).toBe("{");
});

it("правка для прошлой жизни или другого аквариума не применяется", async () => {
  const session = await start(new Memory());
  const late = content(session, 7, { theme: "amber" });
  await session.command({ type: "finish" });
  vi.setSystemTime(Date.now() + FINISH_MS + 1);
  session.view();
  await session.command(late);
  expect(session.file!.theme).toBe("depth");
  expect(session.snapshot().rev).toBe(7);
});
