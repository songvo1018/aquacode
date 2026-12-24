/**
 * Готовит предельный аквариум для замера нагрузки из раздела 11:
 * 60 живых кораллов, 30 фоновых и 8 ламп. Данные пишутся в отдельную папку,
 * чтобы замер не трогал аквариум пользователя.
 */
import fs from "node:fs";
import path from "node:path";

const root = process.argv[2];
if (!root) {
  console.error("Укажите папку: node scripts/make-measure-aquarium.mjs <папка>");
  process.exit(1);
}

const dir = path.join(root, "aquariums");
fs.mkdirSync(dir, { recursive: true });

const species = ["branching", "brain", "fan", "tube", "anemone", "algae"];
const colors = [14, 27, 24, 13, 7, 31];
const coral = (i) => ({
  id: `c${i}`,
  species: species[i % species.length],
  x: 0.02 + ((i * 37) % 100) / 104,
  layer: [1, 2, 3, 2, 1, 3][i % 6],
  colorSlot: colors[i % colors.length],
  variant: (i * 2654435761) >>> 0,
  size: 0.6 + (i % 5) * 0.15,
  bornAt: 0,
  lean: ((i % 7) - 3) * 0.04,
});
const journal = Array.from({ length: 60 }, (_, k) => {
  const i = k + 1;
  return { id: i, p: 0, type: "plant", coral: coral(i) };
});
const backdrop = Array.from({ length: 30 }, (_, k) => ({
  id: `b${k + 1}`,
  species: species[k % species.length],
  x: 0.03 + ((k * 41) % 100) / 104,
  layer: k % 2,
  colorSlot: colors[k % colors.length],
  variant: (k * 40503 + 7) >>> 0,
  size: 0.5 + (k % 4) * 0.15,
  age: 0.5,
}));
const lamps = Array.from({ length: 8 }, (_, k) => ({
  id: `l${k + 1}`,
  type: ["ambient", "spot", "point"][k % 3],
  x: 0.1 + k * 0.11,
  y: 0.15 + (k % 3) * 0.08,
  direction: ((k % 5) - 2) * 0.4,
  size: 1 + (k % 3) * 0.2,
  power: 1,
  colorSlot: [25, 31, 27][k % 3],
  schedule: "always",
}));

const file = {
  schemaVersion: 5,
  id: "measure",
  name: "Замер нагрузки",
  rootSeed: 123456789,
  lifeIndex: 0,
  clock: {
    lifespanMs: 30 * 24 * 3600 * 1000,
    anchorTime: new Date(Date.now() - 15 * 24 * 3600 * 1000).toISOString(),
    anchorProgress: 0.5,
    lastProgress: 0.5,
    frozen: false,
    finishedAt: null,
  },
  rebirth: true,
  theme: "depth",
  generation: { density: 0, species, current: 0.4 },
  lamps,
  backdrop,
  fish: [],
  urchins: [],
  objects: [],
  journal,
  legacy: { sedimentLevel: 0, layers: [] },
};

fs.writeFileSync(path.join(dir, "measure.aquarium"), JSON.stringify(file, null, 1));
fs.writeFileSync(path.join(dir, "active.txt"), "measure");
console.log(`Готово: ${dir} (60 живых, 30 фоновых, 8 ламп)`);
