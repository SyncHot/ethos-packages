// Headless tests for the 3D renderer's pure parts (#264) — node --test.
// createRender3D itself needs a DOM/WebGL canvas and is covered by the
// Playwright smoke (tests/ui_smoke.py); here we pin the coordinate mapping,
// the camera-fit maths and the no-canvas fallback contract.
import test from "node:test";
import assert from "node:assert/strict";

import {
  worldToScene,
  fitDistance,
  createRender3D,
  FOV_DEG,
  WEBGL_FALLBACK_MESSAGE,
} from "../src/render3d.js";

test("worldToScene flips the y-down game world into three.js y-up", () => {
  assert.deepEqual(worldToScene(120, 705), { x: 120, y: -705 });
  const origin = worldToScene(0, 0);
  assert.strictEqual(origin.x, 0);
  assert.ok(origin.y === 0); // -0 === 0 (strictEqual/Object.is would reject -0)
});

test("fitDistance frames boardH world units at the configured FOV", () => {
  // For a 90° FOV the fit distance equals half the board height (tan 45° = 1).
  assert.ok(Math.abs(fitDistance(800, 90) - 400) < 1e-9);
  // The default FOV must give a larger distance than the 90° reference.
  assert.ok(fitDistance(800, FOV_DEG) > fitDistance(800, 90));
  assert.ok(fitDistance(600) > 0 && Number.isFinite(fitDistance(600)));
});

test("createRender3D without a canvas degrades to ok:false (2D fallback)", () => {
  const r = createRender3D(null);
  assert.equal(r.ok, false);
  assert.equal(typeof r.reason, "string");
});

test("the WebGL fallback message is user-readable Polish, not empty", () => {
  assert.ok(WEBGL_FALLBACK_MESSAGE.length > 20);
  assert.match(WEBGL_FALLBACK_MESSAGE, /WebGL/);
});