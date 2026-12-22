type Child = Node | string | null;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Partial<Omit<HTMLElementTagNameMap[K], "style">> = {}, ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null));
  return node;
}

export const button = (id: string, text: string, onclick: () => void) => el("button", { type: "button", id, textContent: text, onclick });

export const group = (title: string, ...children: Child[]) => el("fieldset", {}, el("legend", { textContent: title }), ...children);

export interface SliderOptions {
  id: string; label: string; min: number; max: number; step: number;
  format: (v: number) => string;
  input: (v: number) => void;
  /** Ползунок отпустили */
  done?: () => void;
}
export function slider({ id, label, min, max, step, format, input, done }: SliderOptions) {
  const range = el("input", { type: "range", id, min: `${min}`, max: `${max}`, step: `${step}` });
  const output = el("output");
  const set = (v: number) => {
    range.value = `${v}`;
    output.textContent = format(v);
  };
  range.oninput = () => {
    output.textContent = format(Number(range.value));
    input(Number(range.value));
  };
  range.onchange = () => done?.();
  return { row: el("label", {}, el("span", { textContent: label }), output, range), set };
}

export function select(id: string, label: string, options: readonly (readonly [value: string, text: string])[], changed: (v: string) => void) {
  const list = el("select", { id }, ...options.map(([value, text]) => new Option(text, value)));
  list.onchange = () => changed(list.value);
  return { row: el("label", {}, el("span", { textContent: label }), list), set: (v: string) => { list.value = v; }, list };
}

/** Ряд кнопок, из которых нажата одна или ни одной */
export function choice(id: string, label: string, options: readonly (readonly [value: string, text: string, color?: string])[], picked: (v: string) => void) {
  const buttons = options.map(([value, text, color]) => {
    const b = button(`${id}-${value}`, color ? "" : text, () => picked(value));
    if (color) {
      b.className = "swatch";
      b.title = text;
      b.setAttribute("aria-label", text);
      b.style.background = color;
    }
    return { b, value };
  });
  const row = el("div", { className: "choice" }, ...buttons.map(({ b }) => b));
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", label);
  return {
    row,
    set: (v: string | null) => buttons.forEach(({ b, value }) => b.setAttribute("aria-pressed", `${value === v}`)),
  };
}
