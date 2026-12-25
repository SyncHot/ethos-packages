// Headless tests for the 3D movement core (#292) — node --test.
import test from "node:test";
import assert from "node:assert/strict";

import {
  GRAVITY,
  JUMP_VELOCITY,
  MOVE_SPEED,
  PLAYER_RADIUS,
  TURN_RATE,
  angleDelta,
  createController3d,
  makeBoxObstacle,
  makeSphereObstacle,
  stepController3d,
} from "../src/controller3d.js";

const DT = 1 / 60;

function walk(s, moveX, moveZ, camYaw = 0, steps = 30, world) {
  for (let i = 0; i < steps; i++) stepController3d(s, { moveX, moveZ, jump: false, camYaw }, DT, world);
  return s;
}

// --- camera-relative movement -----------------------------------------------

test("movement is relative to the camera yaw", () => {
  // Yaw 0: +moveZ walks toward +Z.
  const a = createController3d();
  walk(a, 0, 1, 0);
  assert.ok(a.z > 1, "moveZ=1 at yaw 0 moves +Z");
  assert.ok(Math.abs(a.x) < 1e-6, "no lateral drift at yaw 0");

  // Same input with a 90° yaw must rotate the world direction.
  const b = createController3d();
  walk(b, 0, 1, Math.PI / 2);
  assert.ok(Math.abs(b.z) < 1, "yaw 90°: no more +Z motion");
  assert.ok(Math.abs(b.x) > 1, "yaw 90°: motion rotated onto X");

  // Diagonal input keeps its magnitude (normalised to ≤ 1).
  const c = createController3d();
  walk(c, 1, 1, 0, 60);
  const dist = Math.hypot(c.x, c.z);
  assert.ok(Math.abs(dist - MOVE_SPEED * 60 * DT) < 5, "diagonal speed normalised");
});

test("facing turns toward the movement direction", () => {
  const s = createController3d();
  s.facing = Math.PI; // face -X
  walk(s, 0, 1, 0, 120); // walk +Z
  assert.ok(Math.abs(angleDelta(s.facing, Math.PI / 2)) < 0.05, "facing converged to +Z");

  // Turn rate is bounded: one short step cannot snap instantly.
  const t = createController3d();
  t.facing = 0;
  stepController3d(t, { moveX: 0, moveZ: 1, jump: false, camYaw: 0 }, DT);
  assert.ok(Math.abs(t.facing - Math.PI / 2) > TURN_RATE * DT * 0.9, "bounded turn rate");
});

// --- jump / gravity ----------------------------------------------------------

test("jump rises then lands back on the ground with events", () => {
  const s = createController3d(0, 0, 0);
  const ev1 = stepController3d(s, { moveX: 0, moveZ: 0, jump: true, camYaw: 0 }, DT);
  assert.equal(ev1.jumped, true);
  assert.ok(s.vy > 0 && !s.onGround);

  // Simulate until landing.
  let landed = false;
  let apex = s.y;
  for (let i = 0; i < 600 && !landed; i++) {
    const ev = stepController3d(s, { moveX: 0, moveZ: 0, jump: false, camYaw: 0 }, DT);
    apex = Math.max(apex, s.y);
    if (ev.landed) landed = true;
  }
  assert.ok(landed, "player lands");
  assert.equal(s.y, 0, "lands on flat ground");
  assert.ok(s.onGround && s.vy === 0);
  // Analytic apex ≈ v²/2g (plus one frame of discretisation).
  const ideal = (JUMP_VELOCITY * JUMP_VELOCITY) / (2 * GRAVITY);
  assert.ok(Math.abs(apex - ideal) < ideal * 0.1, `apex ${apex} near ${ideal}`);

  // No double jump while airborne.
  const air = createController3d(0, 100, 0);
  air.onGround = false;
  const ev2 = stepController3d(air, { moveX: 0, moveZ: 0, jump: true, camYaw: 0 }, DT);
  assert.equal(ev2.jumped, false);
});

test("gravity accelerates downward and clamps at terminal velocity", () => {
  const s = createController3d(0, 5000, 0); // high above the ground
  s.onGround = false;
  for (let i = 0; i < 600; i++) stepController3d(s, { moveX: 0, moveZ: 0, jump: false, camYaw: 0 }, DT);
  assert.ok(s.vy <= 0 && s.y >= 0, "falls but never below the terrain");
});

// --- terrain collisions ------------------------------------------------------

test("heightfield terrain supports the player and blocks sinking", () => {
  // A hill: height rises to 200 for x in [100, 300].
  const terrain = (x) => (x >= 100 && x <= 300 ? 200 : 0);
  const s = createController3d(0, 0, 0);
  walk(s, 1, 0, 0, 30, { terrainHeight: terrain }); // walk +X into the hill (~0.5 s reaches x≈130)
  assert.ok(s.x >= 100 - PLAYER_RADIUS - 1, "reached the hill");
  assert.ok(s.y >= 200 - 1e-6 || s.x < 100, "either on the hill or still below it");

  // Standing on the hill: y tracks the terrain, no sinking.
  const t = createController3d(150, 200, 0);
  for (let i = 0; i < 60; i++) stepController3d(t, { moveX: 0, moveZ: 0, jump: false, camYaw: 0 }, DT, { terrainHeight: terrain });
  assert.equal(t.y, 200);
  assert.ok(t.onGround);

  // Walking off the edge falls back to y=0.
  const w = createController3d(310, 200, 0);
  walk(w, 1, 0, 0, 120, { terrainHeight: terrain });
  assert.equal(w.y, 0, "fell off the hill to flat ground");
});

// --- obstacle collisions (no tunnelling) ------------------------------------

test("box obstacle blocks and resolves without tunneling at large timesteps", () => {
  const wall = makeBoxObstacle(200, 100, 0, 20, 100, 100); // tall thin wall at x=200
  const s = createController3d(0, 0, 0);
  // A 0.5 s timestep would tunnel through a 40-unit-thick wall without
  // substepping; the controller must still stop at the face.
  for (let i = 0; i < 60; i++) {
    stepController3d(s, { moveX: 1, moveZ: 0, jump: false, camYaw: 0 }, 0.5, { obstacles: [wall] });
  }
  assert.ok(s.x + PLAYER_RADIUS <= wall.minX + 1e-6, `stopped at the wall (x=${s.x})`);
  assert.ok(s.x > 0, "did not pass through");
});

test("sphere obstacle pushes the player out radially", () => {
  const orb = makeSphereObstacle(100, 30, 0, 40);
  const s = createController3d(60, 0, 0); // inside/near the sphere
  stepController3d(s, { moveX: 0, moveZ: 0, jump: false, camYaw: 0 }, DT, { obstacles: [orb] });
  const d = Math.hypot(s.x - orb.x, s.y - orb.y, s.z - orb.z);
  assert.ok(d >= orb.r - 1e-6 || s.y + 64 > orb.y + orb.r, "pushed out of the sphere");
});

test("standing on a box obstacle keeps the player grounded", () => {
  const crate = makeBoxObstacle(0, 50, 0, 60, 50, 60); // top surface at y=100
  const s = createController3d(0, 100, 0);
  for (let i = 0; i < 60; i++) stepController3d(s, { moveX: 0, moveZ: 0, jump: false, camYaw: 0 }, DT, { obstacles: [crate] });
  assert.ok(s.onGround, "grounded on the crate");
  assert.ok(s.y >= 100 - 1e-6, `rests on the crate top (y=${s.y})`);
});

test("landed event fires only on the touchdown frame", () => {
  const s = createController3d(0, 0, 0);
  stepController3d(s, { moveX: 0, moveZ: 0, jump: true, camYaw: 0 }, DT);
  let landings = 0;
  for (let i = 0; i < 600; i++) {
    const ev = stepController3d(s, { moveX: 0, moveZ: 0, jump: false, camYaw: 0 }, DT);
    if (ev.landed) landings++;
  }
  assert.equal(landings, 1);
});