import { invoke } from "@tauri-apps/api/core";
import { advance, progressAt } from "../core/clock";
import { parseFile, serialize } from "../core/file";
import type { AquariumFile } from "../core/types";
import { strings } from "../demo/strings.ru";
import type { App } from "./app";
import { button, el, group } from "./dom";

const t = strings.editor;
const MAX_IMPORT = 20_000_000;

interface Entry { id: string; file: AquariumFile | null; reason: "newer" | "corrupt" | null }
interface Loaded { id: string; text: string | null; previous: string | null }

/** Не открытые аквариумы редактор читает и пишет сам, открытым владеет окно обоев. */
export function libraryPanel(app: App, createNew: () => void) {
  const { store } = app;
  const list = el("div", { id: "library", className: "library" });
  let entries: Entry[] = [];
  let shownFor = "";

  const save = (file: AquariumFile) => invoke("save_aquarium", { id: file.id, text: serialize(file), active: false });
  const guard = async (work: () => Promise<unknown>) => {
    try {
      await work();
      await reload();
    } catch (error) {
      console.error(error);
      app.say(t.diskError);
    }
  };

  const importFile = async (picked: File) => {
    const parsed = picked.size > MAX_IMPORT ? null : parseFile(await picked.text());
    if (!parsed?.ok) return app.say(parsed?.reason === "newer" ? t.importNewer : t.importBad);
    // Новый id: тот же файл можно импортировать рядом с исходным аквариумом
    await save({ ...parsed.file, id: crypto.randomUUID() });
    app.say(t.imported(parsed.file.name));
  };
  const input = el("input", {
    type: "file", id: "import-file", accept: ".aquarium", hidden: true,
    onchange: () => {
      const picked = input.files?.[0];
      input.value = "";
      if (picked) void guard(() => importFile(picked));
    },
  });

  const card = ({ id, file, reason }: Entry) => {
    const active = id === store.file?.id;
    if (!file) {
      return el("details", {}, el("summary", {}, el("span", { textContent: reason === "newer" ? t.newer : t.broken })),
        el("div", { className: "row" },
          reason === "corrupt" ? button(`restore-${id}`, strings.life.restore, () => void guard(async () => {
            const { previous } = await invoke<Loaded>("load_aquarium", { id });
            const copy = parseFile(previous ?? "");
            if (!copy.ok) return app.say(t.noPrevious);
            await invoke("set_aside_aquarium", { id, label: "damaged", keep: false });
            await save({ ...copy.file, id });
          })) : null,
          button(`delete-${id}`, t.delete, () => confirm(t.deleteAsk(id)) && void guard(() => invoke("delete_aquarium", { id })))));
    }
    // Время идёт у всех аквариумов: показываем возраст на сейчас, а не на момент записи
    const now = active ? file : advance(file, Date.now());
    const status = `${strings.life.life(now.lifeIndex + 1)} ${Math.floor(progressAt(now, Date.now()) * 100)}%${active ? `, ${t.active}` : ""}`;
    const name = el("input", {
      type: "text", id: `name-${id}`, value: file.name, maxLength: 60,
      onchange: () => {
        const next = name.value.trim();
        if (!next || next === file.name) return void (name.value = file.name);
        if (active) store.send({ type: "name", name: next });
        else void guard(() => save({ ...file, name: next }));
      },
    });
    const current = () => (active ? store.file! : file);
    return el("details", { open: active }, el("summary", {}, el("span", { textContent: file.name || t.unnamed }), el("small", { textContent: status })),
      el("label", {}, el("span", { textContent: t.name }), name),
      el("div", { className: "row" },
        active ? null : button(`open-${id}`, t.open, () => store.send({ type: "open", id })),
        button(`copy-${id}`, t.duplicate, () => void guard(() => save({ ...current(), id: crypto.randomUUID(), name: t.copyOf(file.name) }))),
        button(`export-${id}`, t.export, () => void guard(async () => {
          if (await invoke<boolean>("export_aquarium", { name: file.name || strings.title, text: serialize(current()) })) app.say(t.exported);
        })),
        active ? null : button(`delete-${id}`, t.delete, () => confirm(t.deleteAsk(file.name)) && void guard(() => invoke("delete_aquarium", { id })))));
  };

  const render = () => {
    const { file } = store;
    const others = entries.filter((e) => e.id !== file?.id).sort((a, b) => (a.file?.name ?? "\uffff").localeCompare(b.file?.name ?? "\uffff", "ru"));
    list.replaceChildren(...(file ? [card({ id: file.id, file, reason: null })] : []), ...others.map(card));
  };
  const reload = async () => {
    const all = await invoke<Loaded[]>("list_aquariums");
    entries = all.map(({ id, text }) => {
      const parsed = parseFile(text ?? "");
      return parsed.ok ? { id, file: { ...parsed.file, id }, reason: null } : { id, file: null, reason: parsed.reason };
    });
    render();
  };

  const root = el("div", { className: "tab" },
    group(t.library, el("div", { className: "row" }, button("new", t.new, createNew), button("import", t.import, () => input.click())), input, list));
  return {
    root,
    /** Вкладку открыли */
    opened: () => void guard(async () => {}),
    update(): void {
      const key = JSON.stringify([store.file?.id, store.file?.name]);
      if (key === shownFor) return;
      shownFor = key;
      void guard(async () => {});
    },
  };
}
