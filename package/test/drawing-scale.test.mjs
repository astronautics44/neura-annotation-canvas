// Runs against the compiled package, so build first: `npm run build --workspace=package`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { editFormToScale, parseScaleAmount, scaleToEditForm } from "../dist/utils/drawingScale.js";

const form = (over) => ({
  paperAmount: "1/4", paperUnit: "in", realAmount: "1", realUnit: "ft", realInches: "0", ...over,
});

test("an amount is a number, a fraction or a mixed fraction", () => {
  assert.equal(parseScaleAmount("3"), 3);
  assert.equal(parseScaleAmount(" 0.25 "), 0.25);
  assert.equal(parseScaleAmount(".5"), 0.5);
  assert.equal(parseScaleAmount("1/4"), 0.25);
  assert.equal(parseScaleAmount("11/8"), 1.375);
  assert.equal(parseScaleAmount("1 1/2"), 1.5);
  assert.equal(parseScaleAmount("1-1/2"), 1.5);
});

test("anything after or around the number is refused, not dropped", () => {
  for (const text of [`11/8"=1'`, `1/4"`, "100mm", "1,000", "1e3", "abc", "1/0", "1 1/0", "0", "-5", "", "."]) {
    assert.equal(parseScaleAmount(text), null, text);
  }
});

test("a garbled side gives no scale, on either side or in the inches", () => {
  assert.equal(editFormToScale(form({ paperAmount: `11/8"=1'`, paperUnit: "mm", realAmount: "100", realUnit: "mm" })), null);
  assert.equal(editFormToScale(form({ realAmount: "1ft" })), null);
  assert.equal(editFormToScale(form({ realInches: "six" })), null);
  assert.equal(editFormToScale(form({ realInches: "-6" })), null);
});

test("blank and zero inches are zero, and real inches count", () => {
  assert.equal(editFormToScale(form({ realInches: "" })).value, 48);
  assert.equal(editFormToScale(form({ realInches: "0" })).value, 48);
  assert.equal(editFormToScale(form({ realInches: "6" })).value, 72);
});

test("a mixed fraction keeps its label and survives being edited again", () => {
  const scale = editFormToScale(form({ paperAmount: "1 1/2" }));
  assert.equal(scale.value, 8);
  assert.equal(scale.label, `1 1/2"=1'-0"`);
  assert.equal(editFormToScale(scaleToEditForm({ value: 8, unit: "in", label: scale.label })).value, 8);
});
