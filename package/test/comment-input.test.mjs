// Runs against the compiled package, so build first: `npm run build --workspace=package`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { placeCommentBox } from "../dist/components/commentBoxPlacement.js";

const area = { width: 800, height: 600 };
const box = { width: 320, height: 200 };

test("the comment box sits beside its point, and inside the canvas at the edges", () => {
  assert.deepEqual(placeCommentBox({ x: 100, y: 100 }, box, area), { left: 112, top: 88 });
  assert.deepEqual(placeCommentBox({ x: 790, y: 590 }, box, area), { left: 472, top: 392 });
  assert.deepEqual(placeCommentBox({ x: 0, y: 0 }, box, { width: 200, height: 100 }), { left: 8, top: 8 });
});
