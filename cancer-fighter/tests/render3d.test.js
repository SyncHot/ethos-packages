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
  levelY,
  FOV_DEG,
  WEBGL_FALLBACK_MESSAGE,
} from "../src/render3d.js";
import { heightOf, buildWorld3d } from "../src/world3d.js";
import { getLevel, levelCount, GROUND_Y } from "../src/levels.js";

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

// --- #294: level geometry must render at the simulation positions ------------

test("levelY keeps the legacy mirrored view unchanged (scene3d false)", () => {
  // Points keep the plain -y mirror; rects centre on -(y + h/2) — exactly what
  // setLevel() did before #294, so the fallback path is byte-identical.
  assert.equal(levelY(720, false), -720);
  assert.equal(levelY(670, false), -670);
  assert.equal(levelY(720, false, 80), -760); // ground platform centre (old render)
});

test("levelY maps level geometry into scene space in 3D mode (#294)", () => {
  // heightOf is the single source of truth: points land at their collision
  // height, rects centre between top and bottom.
  assert.equal(levelY(720, true), heightOf(720)); // ground surface → 0
  assert.equal(levelY(670, true), heightOf(670)); // leukocyte point
  assert.equal(levelY(720, true, 80), -40); // ground box centre of 0..-80
  // The ticket's numeric evidence: the old render put the ground platform at
  // cy = -760 — off by exactly GROUND_Y from the collision position.
  assert.ok(Math.abs(levelY(720, true, 80) - levelY(720, false, 80) - GROUND_Y) < 1e-9);
});

test("rendered platform boxes match the simulation obstacles on every level (#294)", () => {
  for (let i = 0; i < levelCount(); i++) {
    const level = getLevel(i);
    const world = buildWorld3d(level);
    if (world.terrain) {
      // #285: explorable worlds render their terrain mesh + obstacle boxes —
      // the renderer draws world.obstacles verbatim, so render==collision holds
      // by construction; the seating/bounds invariants are pinned in
      // tests/worlds3d.test.js. Skip the legacy platform pin here.
      assert.ok(world.obstacles.length > 0, `level ${i}: terrain world has obstacles`);
      continue;
    }
    const platforms = level.platforms || [];
    assert.equal(platforms.length, world.obstacles.length, `level ${i}: obstacle count`);
    platforms.forEach((p, j) => {
      const ob = world.obstacles[j];
      const cy = levelY(p.y, true, p.h); // rendered box centre (setLevel mapping)
      assert.ok(Math.abs(cy + p.h / 2 - ob.maxY) < 1e-9, `level ${i} plat ${j}: top`);
      assert.ok(Math.abs(cy - p.h / 2 - ob.minY) < 1e-9, `level ${i} plat ${j}: bottom`);
    });
    // Pickups/checkpoint/goal render at their adapted world points.
    (level.leukocytes || []).forEach((l, j) => {
      assert.equal(levelY(l.y, true), world.leukocytes[j].y, `level ${i} leuk ${j}`);
    });
    (level.powerups || []).forEach((p, j) => {
      assert.equal(levelY(p.y, true), world.powerups[j].y, `level ${i} pu ${j}`);
    });
    (level.checkpoints || []).forEach((c, j) => {
      // The pole renders centred on its 2D rect; the sim respawn point is its base.
      assert.equal(levelY(c.y, true, c.h) + c.h / 2, heightOf(c.y), `level ${i} cp ${j} top`);
      assert.ok(Math.abs((levelY(c.y, true, c.h) - c.h / 2) - world.checkpoints[j].y) < 1e-9);
    });
    if (level.goal) {
      assert.equal(
        levelY(level.goal.y, true, level.goal.h),
        world.goal.y,
        `level ${i} goal`
      );
    }
  }
});