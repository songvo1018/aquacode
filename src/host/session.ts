import { advance, beginNewLife, finishLife, progressAt, setFrozen, setLifespan } from "../core/clock";
import { createFile, parseFile, serialize } from "../core/file";
import { clamp01 } from "../core/random";
import type { AquariumFile, LampData } from "../core/types";
import { contentOf, type Command, type CreateOptions, type Problem, type Snapshot } from "./link";

/** Угасание при ручном завершении жизни */
export const FINISH_MS = 15_000;
const SAVE_DELAY = 500;
/** Как часто запоминать достигнутый p, если правок нет */
const CHECKPOINT = 10 * 60_000;

export interface Disk {
  /** Без id – последний активный */
  load(id?: string): Promise<{ id: string | null; text: string | null; previous: string | null }>;
  /** Сохранённый аквариум становится активным */
  save(id: string, text: string): Promise<void>;
  setAside(id: string, label: string, keep: boolean): Promise<void>;
}

export interface Fresh { id: string; name: string; rootSeed: number; lamps: LampData[] }

/** Владелец открытого аквариума: команды, смена жизней, автосохранение. */
export class Session {
  file: AquariumFile | null = null;
  problem: Problem | null = null;
  finishingSince: number | null = null;
  private rev = 0;
  private previous: AquariumFile | null = null;
  private damagedId: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private savedAt = 0;
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly disk: Disk,
    private readonly fresh: () => Fresh,
    private readonly changed: () => void,
    private readonly now: () => number = Date.now,
  ) {}

  async open(): Promise<void> {
    let loaded;
    try {
      loaded = await this.disk.load();
    } catch (error) {
      console.error(error);
      this.problem = { reason: "disk", hasPrevious: false };
      this.changed();
      return;
    }
    if (loaded.id === null) {
      this.create();
      return;
    }
    const result = parseFile(loaded.text ?? "");
    if (result.ok) {
      if (result.migratedFrom !== null) await this.disk.setAside(loaded.id, `v${result.migratedFrom}`, true);
      this.use(advance(result.file, this.now()));
      return;
    }
    const previous = parseFile(loaded.previous ?? "");
    this.previous = result.reason === "corrupt" && previous.ok ? previous.file : null;
    this.damagedId = result.reason === "corrupt" ? loaded.id : null;
    this.problem = { reason: result.reason, hasPrevious: this.previous !== null };
    this.changed();
  }

  snapshot(): Snapshot {
    return { type: "snapshot", file: this.file, rev: this.rev, finishingSince: this.finishingSince, problem: this.problem };
  }

  /** Что показывать сейчас. Меняет закончившиеся жизни. */
  view(): { p: number; fade: number } {
    if (!this.file) return { p: 1, fade: 1 };
    const now = this.now();
    if (this.finishingSince !== null) {
      const fade = clamp01((now - this.finishingSince) / FINISH_MS);
      if (fade < 1) return { p: progressAt(this.file, now), fade };
      this.finishingSince = null;
      this.use(finishLife(this.file, now));
    }
    const next = advance(this.file, now);
    if (next.lifeIndex !== this.file.lifeIndex) this.use(next);
    else {
      this.file = next;
      if (now - this.savedAt > CHECKPOINT) this.schedule();
    }
    return { p: progressAt(this.file, now), fade: 0 };
  }

  async command(command: Command): Promise<void> {
    const now = this.now();
    if (command.type === "hello") return this.changed();
    if (command.type === "create") return this.create(command.options);
    if (command.type === "open") return this.switchTo(command.id);
    if (command.type === "restore") {
      if (!this.previous || !this.damagedId) return;
      await this.disk.setAside(this.damagedId, "damaged", false);
      return this.use(advance(this.previous, now));
    }
    const { file } = this;
    if (!file) return;
    switch (command.type) {
      case "content":
        this.rev = command.rev;
        if (command.id !== file.id || command.lifeIndex !== file.lifeIndex) return this.changed();
        return this.use({ ...file, ...contentOf(command.content) });
      case "name": return this.use({ ...file, name: command.name });
      case "frozen": return this.use(setFrozen(file, command.frozen, now));
      case "lifespan": return this.use(setLifespan(file, command.lifespanMs, now));
      case "rebirth": return this.use(advance({ ...advance(file, now), rebirth: command.rebirth }, now));
      case "begin": return this.use(beginNewLife(file, now));
      case "finish":
        if (this.finishingSince !== null || progressAt(file, now) >= 1) return;
        this.finishingSince = now;
        return this.changed();
    }
  }

  /** Немедленная запись, например перед выходом */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const { file } = this;
    if (file) {
      this.savedAt = this.now();
      this.writing = this.writing
        .then(() => this.disk.save(file.id, serialize(file)))
        .catch((error) => {
          console.error(error);
          // Диск мог быть занят: попробуем ещё раз, аквариум остаётся в памяти
          this.timer ??= setTimeout(() => void this.flush(), 5000);
        });
    }
    return this.writing;
  }

  /** Прежний аквариум остаётся на диске под своим id. */
  private create(options?: CreateOptions): void {
    this.leave();
    this.use(createFile({ ...this.fresh(), ...options, now: this.now() }));
  }

  /** Открывает другой аквариум из библиотеки. Если он не читается, остаётся нынешний. */
  private async switchTo(id: string): Promise<void> {
    if (id === this.file?.id) return;
    const loaded = await this.disk.load(id);
    const result = parseFile(loaded.text ?? "");
    if (!result.ok) return this.changed();
    if (result.migratedFrom !== null) await this.disk.setAside(id, `v${result.migratedFrom}`, true);
    this.leave();
    this.use(advance(result.file, this.now()));
    await this.flush();
  }

  /** Последние правки и начатое завершение жизни не должны пропасть при смене аквариума */
  private leave(): void {
    if (this.file && this.finishingSince !== null) this.file = finishLife(this.file, this.now());
    this.finishingSince = null;
    void this.flush();
  }

  private use(file: AquariumFile): void {
    this.file = file;
    this.problem = null;
    this.previous = null;
    this.damagedId = null;
    this.schedule();
    this.changed();
  }

  /** Не откладывает уже назначенную запись, поэтому задержка не растёт при непрерывных правках. */
  private schedule(): void {
    this.timer ??= setTimeout(() => void this.flush(), SAVE_DELAY);
  }
}
