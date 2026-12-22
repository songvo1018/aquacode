import { DAY, HOUR, progressAt } from "../core/clock";
import type { AquariumFile } from "../core/types";
import type { Command, Snapshot } from "../host/link";
import { strings } from "../demo/strings.ru";
import { SPANS } from "./create-panel";

/** Вкладка «Жизнь» */
export function lifePanel(send: (command: Command) => void) {
  const t = strings.life;
  const group = document.createElement("fieldset");
  const legend = document.createElement("legend");
  legend.textContent = t.title;
  const status = document.createElement("p");
  status.id = "life-status";
  group.append(legend, status);

  const spanRow = document.createElement("label");
  const spanName = document.createElement("span");
  spanName.textContent = t.span;
  const span = document.createElement("select");
  span.id = "span";
  span.addEventListener("change", () => send({ type: "lifespan", lifespanMs: Number(span.value) }));
  spanRow.append(spanName, span);

  const check = (id: string, label: string, changed: (on: boolean) => void) => {
    const row = document.createElement("label");
    row.className = "check";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.id = id;
    input.addEventListener("change", () => changed(input.checked));
    row.append(input, label);
    return { row, input };
  };
  const frozen = check("frozen", t.frozen, (on) => send({ type: "frozen", frozen: on }));
  const rebirth = check("rebirth", t.rebirth, (on) => send({ type: "rebirth", rebirth: on }));

  const button = (id: string, label: string, click: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.id = id;
    b.textContent = label;
    b.addEventListener("click", click);
    return b;
  };
  const finish = button("finish", t.finish, () => confirm(t.finishAsk) && send({ type: "finish" }));
  const begin = button("begin", t.begin, () => send({ type: "begin" }));
  const restore = button("restore", t.restore, () => send({ type: "restore" }));
  group.append(spanRow, frozen.row, rebirth.row, restore, begin, finish);
  const root = document.createElement("div");
  root.className = "tab";
  root.append(group);

  const describe = (file: AquariumFile, finishing: boolean): string => {
    const life = t.life(file.lifeIndex + 1);
    if (finishing) return `${life} ${t.finishing}`;
    const p = progressAt(file, Date.now());
    if (p >= 1) return `${life} ${t.ended}`;
    const { lifespanMs } = file.clock;
    const passed = lifespanMs >= 2 * DAY
      ? t.day(Math.floor((p * lifespanMs) / DAY) + 1, Math.round(lifespanMs / DAY))
      : t.minutes(Math.floor((p * lifespanMs) / 60_000), Math.round(lifespanMs / 60_000));
    return `${life} ${passed}, ${(p * 100).toFixed(1).replace(".", ",")}%.${file.clock.frozen ? ` ${t.isFrozen}` : ""}`;
  };

  return {
    root,
    update({ file, finishingSince, problem }: Snapshot): void {
      const ended = file !== null && progressAt(file, Date.now()) >= 1;
      for (const el of [spanRow, frozen.row, rebirth.row]) el.hidden = !file;
      finish.hidden = !file || ended || finishingSince !== null;
      begin.hidden = !ended;
      restore.hidden = !problem?.hasPrevious;
      status.classList.toggle("problem", problem !== null);
      if (problem) status.textContent = t.problems[problem.reason];
      if (!file) return;
      status.textContent = describe(file, finishingSince !== null);
      const { lifespanMs } = file.clock;
      const spans = SPANS.includes(lifespanMs) ? SPANS : [...SPANS, lifespanMs].sort((a, b) => a - b);
      if (span.options.length !== spans.length) span.replaceChildren(...spans.map((s) => new Option(t.spanName(s / HOUR), `${s}`)));
      span.value = `${lifespanMs}`;
      frozen.input.checked = file.clock.frozen;
      rebirth.input.checked = file.rebirth;
    },
  };
}
