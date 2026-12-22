import type { LampData } from "../core/types";
import { LAMP_RAMPS, THEMES } from "../renderer/palette";
import { strings } from "./strings.ru";

function choice(parent: HTMLElement, id: string, label: string, options: [value: string, text: string][], changed: (value: string) => void) {
  const row = document.createElement("label");
  const name = document.createElement("span");
  name.textContent = label;
  const select = document.createElement("select");
  select.id = id;
  select.append(...options.map(([value, text]) => new Option(text, value)));
  select.addEventListener("change", () => changed(select.value));
  row.append(name, select);
  parent.append(row);
  return select;
}

/** Возвращает функцию, которая показывает текущую тему */
export function themeSelect(parent: HTMLElement, changed: (id: string) => void): (id: string) => void {
  const select = choice(parent, "theme", strings.theme, THEMES.map((t) => [t.id, strings.themes[t.id] ?? t.id]), changed);
  return (id) => {
    select.value = id;
  };
}

/** Вид лампы: тип, цвет, расписание. Возвращает функцию, которая показывает текущие значения */
export function lampLook(parent: HTMLElement, changed: (patch: Partial<LampData>) => void): (lamp: LampData) => void {
  const { lampTypes, lampColors, schedules } = strings;
  const type = choice(parent, "lampType", strings.lampType, Object.entries(lampTypes), (v) => changed({ type: v as LampData["type"] }));
  const color = choice(parent, "lampColor", strings.lampColor,
    LAMP_RAMPS.map((r) => [`${r.slot}`, lampColors[r.slot] ?? `${r.slot}`]), (v) => changed({ colorSlot: Number(v) }));
  const schedule = choice(parent, "lampSchedule", strings.lampSchedule, Object.entries(schedules), (v) => changed({ schedule: v as LampData["schedule"] }));
  return (lamp) => {
    type.value = lamp.type;
    color.value = `${lamp.colorSlot}`;
    schedule.value = lamp.schedule;
  };
}
