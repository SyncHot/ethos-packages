// Headless tests for the third-person camera (#292) — node --test.
import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_DISTANCE,
  EYE_HEIGHT,
  MAX_PITCH,
  MIN_PITCH,
  TERRAIN_CLEARANCE,
  cameraLookAt,
  clamp,
  createCamera3d,
  dollyCamera3d,
  idealCameraPosition,
  orbitCamera3d,
  updateCamera3d,
} from "../src/camera3d.js";

const DT = 1 / 60;

// --- orbit input --------------------------------------------------------------

test("orbit deltas change yaw and clamp pitch", () => {
  const cam = createCamera3d();
  const yaw0 = cam.yaw;
  orbitCamera3d(cam, 0.5, -0.2);
  assert.equal(cam.yaw, yaw0 + 0.5);
  assert.ok(cam.pitch < MAX_PITCH && cam.pitch > MIN_PITCH);

  // Clamp at both ends no matter how much delta arrives.
  orbitCamera3d(cam, 0, 10);
  assert.equal(cam.pitch, MAX_PITCH);
  orbitCamera3d(cam, 0, -10);
  assert.equal(cam.pitch, MIN_PITCH);
});

test("dolly clamps the orbit distance", () => {
  const cam = createCamera3d();
  dollyCamera3d(cam, -10000);
  assert.ok(cam.distance >= 160);
  dollyCamera3d(cam, 100000);
  assert.ok(cam.distance <= 900);
});

// --- follow behaviour ---------------------------------------------------------

test("camera starts at the ideal orbit position (no fly-in)", () => {
  const cam = createCamera3d();
  const target = { x: 10, y: 0, z: -5 };
  updateCamera3d(cam, target, DT);
  const ideal = idealCameraPosition(cam, target);
  assert.ok(Math.abs(cam.x - ideal.x) < 1e-9);
  assert.ok(Math.abs(cam.y - ideal.y) < 1e-9);
  assert.ok(Math.abs(cam.z - ideal.z) < 1e-9);
});

test("camera smoothly follows a moving target and converges", () => {
  const cam = createCamera3d();
  const target = { x: 0, y: 0, z: 0 };
  updateCamera3d(cam, target, DT);
  // Target runs away; the camera lags but converges.
  for (let i = 0; i < 240; i++) {
    target.x += 2;
    updateCamera3d(cam, target, DT);
  }
  const ideal = idealCameraPosition(cam, target);
  const lag = Math.hypot(cam.x - ideal.x, cam.y - ideal.y, cam.z - ideal.z);
  assert.ok(lag < 60, `converged close to the ideal orbit (lag=${lag.toFixed(1)})`);
  // And it is definitely behind/above the target, not at the origin.
  assert.ok(Math.abs(cam.x - target.x) > 1);
});

test("camera sits behind the player along the yaw direction", () => {
  const cam = createCamera3d({ yaw: 0, pitch: 0.4 });
  const target = { x: 0, y: 0, z: 0 };
  const ideal = idealCameraPosition(cam, target);
  // Yaw 0 → forward is +Z, so the camera must be at -Z behind the player.
  assert.ok(ideal.z < 0, "camera behind the player at yaw 0");
  assert.ok(Math.abs(ideal.x) < 1e-9);
  assert.ok(ideal.y > EYE_HEIGHT - 1, "camera above the ground");

  // Yaw π flips it to +Z.
  const cam2 = createCamera3d({ yaw: Math.PI, pitch: 0.4 });
  const ideal2 = idealCameraPosition(cam2, target);
  assert.ok(ideal2.z > 0);
});

// --- terrain collision --------------------------------------------------------

test("camera never dips below the terrain", () => {
  // A wall of height 400 right behind the player: the naive orbit would put
  // the camera inside it.
  const terrain = (x, z) => (z < -100 && z > -500 ? 400 : 0);
  const cam = createCamera3d({ distance: DEFAULT_DISTANCE });
  const target = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < 120; i++) updateCamera3d(cam, target, DT, terrain);
  assert.ok(
    cam.y >= terrain(cam.x, cam.z) + TERRAIN_CLEARANCE - 1e-6,
    `camera above terrain (y=${cam.y.toFixed(1)})`,
  );
});

test("ideal position shortens the orbit over high ground", () => {
  const terrain = () => 300; // everything is a plateau
  const cam = createCamera3d({ distance: DEFAULT_DISTANCE, pitch: 0.2 });
  const target = { x: 0, y: 0, z: 0 };
  const ideal = idealCameraPosition(cam, target, terrain);
  assert.ok(ideal.y >= 300 + TERRAIN_CLEARANCE - 1e-6, "ideal position clears the plateau");
  const dist = Math.hypot(ideal.x - target.x, ideal.z - target.z);
  assert.ok(dist < DEFAULT_DISTANCE, "orbit shortened");
});

test("cameraLookAt aims at the player", () => {
  const look = cameraLookAt({ x: 5, y: 10, z: -3 });
  assert.deepEqual(look, { x: 5, y: 10 + EYE_HEIGHT * 0.5, z: -3 });
});

test("clamp helper", () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-1, 0, 10), 0);
  assert.equal(clamp(11, 0, 10), 10);
});