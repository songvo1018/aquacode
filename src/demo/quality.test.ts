import { expect, it } from "vitest";
import { qualityOf } from "./quality";

it("режимы качества дают параметры из раздела 11", () => {
  expect(qualityOf("quiet")).toEqual({ fps: 12, cell: 12 });
  expect(qualityOf("normal")).toEqual({ fps: 20, cell: 10 });
  expect(qualityOf("detailed")).toEqual({ fps: 30, cell: 8 });
});

it("неизвестный режим считается обычным", () => {
  expect(qualityOf("unknown")).toEqual({ fps: 20, cell: 10 });
  expect(qualityOf(undefined)).toEqual({ fps: 20, cell: 10 });
});
