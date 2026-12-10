import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");

test("full-screen preference is persisted and restored on controller startup", () => {
  const controller = read("../js/controllers/system-controller.js");
  assert.match(controller, /localStorage\.getItem\(FULLSCREEN_STORAGE_KEY\)/);
  assert.match(controller, /localStorage\.setItem\(FULLSCREEN_STORAGE_KEY/);
  assert.match(controller, /applyFullScreenPreference\(\)/);
  assert.match(controller, /function applyFullScreenPreference\(\)/);
  assert.match(controller, /onToggleFullScreen\(enabled\)/);
});

test("full-screen mode uses KernelSU native fullScreen API", () => {
  const bridge = read("../js/bridge/ksu.js");
  assert.match(bridge, /window\.ksu\.fullScreen/);
  assert.match(bridge, /fn\.call\(window\.ksu, !!enabled\)/);
  const view = read("../js/ui/system-view.js");
  assert.match(view, /display-fullscreen-toggle/);
  assert.match(view, /role: "switch"/);
});
