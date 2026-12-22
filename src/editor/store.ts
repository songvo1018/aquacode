import type { AquariumFile } from "../core/types";
import { contentOf, type Command, type Content, type Snapshot } from "../host/link";

const LIMIT = 200;
const same = (a: Content, b: Content) =>
  a.journal === b.journal && a.lamps === b.lamps && a.backdrop === b.backdrop && a.theme === b.theme;

/**
 * Открытый аквариум глазами редактора. Правка видна сразу и уходит окну обоев,
 * отмена возвращает прежнее содержимое целиком.
 */
export class Store {
  snapshot: Snapshot = { type: "snapshot", file: null, rev: 0, finishingSince: null, problem: null };
  private rev = 0;
  /** Содержимое до начатого движения: ползунок или перетаскивание – один шаг отмены */
  private base: Content | null = null;
  private past: Content[] = [];
  private future: Content[] = [];

  constructor(readonly send: (command: Command) => void, private readonly changed: () => void) {}

  get file(): AquariumFile | null {
    return this.snapshot.file;
  }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }

  receive(next: Snapshot): void {
    const { file } = this;
    const continued = file && next.file && file.id === next.file.id && file.lifeIndex === next.file.lifeIndex;
    if (!continued) {
      // Другой аквариум или новая жизнь: прежние правки к ней не относятся
      this.past = [];
      this.future = [];
      this.base = null;
      this.snapshot = next;
    } else if (next.rev < this.rev) {
      // Ответ на одну из прошлых правок: содержимое здесь уже новее
      this.snapshot = { ...next, file: { ...next.file!, ...contentOf(file) } };
    } else this.snapshot = next;
    this.rev = Math.max(this.rev, next.rev);
    this.changed();
  }

  begin(): void {
    if (this.file) this.base ??= contentOf(this.file);
  }

  /** Меняет содержимое относительно начала движения */
  change(make: (from: AquariumFile) => Partial<Content>): void {
    if (!this.file) return;
    const from = { ...this.file, ...this.base };
    this.put({ ...contentOf(from), ...make(from) });
  }

  end(): void {
    const { base, file } = this;
    this.base = null;
    if (!base || !file || same(base, contentOf(file))) return;
    this.past = [...this.past, base].slice(-LIMIT);
    this.future = [];
    this.changed();
  }

  /** Правка в один шаг */
  apply(make: (from: AquariumFile) => Partial<Content>): void {
    this.end();
    this.begin();
    this.change(make);
    this.end();
  }

  undo(): void {
    this.end();
    this.swap(this.past, this.future);
  }
  redo(): void {
    this.end();
    this.swap(this.future, this.past);
  }

  private swap(from: Content[], to: Content[]): void {
    const content = from.pop();
    if (!content || !this.file) return;
    to.push(contentOf(this.file));
    this.put(content);
  }

  private put(content: Content): void {
    const file = this.file!;
    this.snapshot = { ...this.snapshot, file: { ...file, ...content } };
    this.send({ type: "content", id: file.id, lifeIndex: file.lifeIndex, rev: ++this.rev, content });
    this.changed();
  }
}
