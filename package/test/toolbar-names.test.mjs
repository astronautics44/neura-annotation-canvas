// Runs against the compiled package, so build first: `npm run build --workspace=package`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Toolbar } from "../dist/components/Toolbar.js";

test("every button in the rail has a name", () => {
  const html = renderToStaticMarkup(createElement(Toolbar, {
    tools: ["select", "bbox", "polygon", "polyline", "line", "point", "circle", "count", "comment"],
    activeTool: "select", panMode: false, onToolChange() {}, onPanModeChange() {}, readonly: false,
  }));
  const buttons = html.match(/<button[^>]*>/g);
  assert.equal(buttons.length, 12);
  for (const button of buttons) assert.match(button, /aria-label="[^"]+"/);
});
