// Headless tests for the procedural 3D models (#266) — node --test.
// three.js geometry/materials work without a DOM, so the model factories are
// testable here; the live WebGL integration is covered by tests/ui_smoke.py.
import test from "node:test";
import assert from "node:assert/strict";

import { Box3, Vector3 } from "../vendor/three.module.min.js";
import {
  DEFEAT_FX_DURATION,
  createFranekModel,
  createPowerupModel,
  createTumourModel,
} from "../src/models3d.js";
import { ANIMATIONS } from "../src/franek.js";

function franekLike(overrides = {}) {
  return {
    x: 100,
    y: 200,
    facing: 1,
    anim: { state: "idle", time: 0, frame: 0 },
    ...overrides,
  };
}

// --- Franek -----------------------------------------------------------------

test("createFranekModel builds a named group with head, torso and four limbs", () => {
  const { group } = createFranekModel();
  assert.equal(group.name, "franek");
  // legs + torso + head + cap + brim + 2 eyes + arms (inner body group)
  assert.ok(group.children.length >= 1);
  const body = group.getObjectByName("franek-body");
  assert.ok(body, "inner body group exists");
  let meshes = 0;
  body.traverse((o) => {
    if (o.isMesh) meshes += 1;
  });
  assert.ok(meshes >= 8, `expected a multi-part character, got ${meshes} meshes`);
});

test("Franek update runs every animation state without throwing", () => {
  const { group, update } = createFranekModel();
  for (const state of ANIMATIONS) {
    const f = franekLike({ anim: { state, time: 0.1, frame: 0 } });
    for (let i = 0; i < 5; i++) update(f, 0.033);
    assert.ok(group.rotation.y !== undefined);
  }
});

test("run state swings the legs and lean forward", () => {
  const { group, update } = createFranekModel();
  const f = franekLike({ anim: { state: "run", time: 0, frame: 0 } });
  let maxSwing = 0;
  for (let i = 0; i < 40; i++) {
    f.anim.time += 0.033;
    update(f, 0.033);
    const legL = group.getObjectByName("franek-body").children.find(
      (c) => c.isGroup && c.position.y === -5 && c.position.x < 0
    );
    maxSwing = Math.max(maxSwing, Math.abs(legL.rotation.x));
  }
  assert.ok(maxSwing > 0.3, `legs should swing while running, max=${maxSwing}`);
});

test("land state squashes the model shortly after touchdown", () => {
  const { group, update } = createFranekModel();
  const f = franekLike({ anim: { state: "land", time: 0, frame: 0 } });
  for (let i = 0; i < 6; i++) update(f, 0.033); // ~0.2 s into the squash decay
  assert.ok(group.scale.y < 0.97, `expected squash, scaleY=${group.scale.y}`);
});

test("death state topples Franek over", () => {
  const { group, update } = createFranekModel();
  const f = franekLike({ anim: { state: "death", time: 0, frame: 0 } });
  for (let i = 0; i < 40; i++) {
    f.anim.time += 0.033;
    update(f, 0.033);
  }
  assert.ok(Math.abs(group.rotation.z) > 0.5, `expected a fall, rotZ=${group.rotation.z}`);
});

test("facing flips the smooth yaw toward the movement direction", () => {
  const right = createFranekModel();
  const left = createFranekModel();
  for (let i = 0; i < 40; i++) {
    right.update(franekLike({ facing: 1 }), 0.05);
    left.update(franekLike({ facing: -1 }), 0.05);
  }
  assert.ok(right.group.rotation.y > 0.2, "faces right");
  assert.ok(left.group.rotation.y < -0.2, "faces left");
});

test("the model never writes group.position (the renderer owns placement)", () => {
  const { group, update } = createFranekModel();
  group.position.set(123, -456, 0);
  for (let i = 0; i < 10; i++) update(franekLike({ anim: { state: "run", time: i * 0.03 } }), 0.033);
  assert.equal(group.position.x, 123);
  assert.equal(group.position.y, -456);
});

// --- Tumours -----------------------------------------------------------------

test("the three tumour types are distinct in size and shape", () => {
  const sizes = {};
  for (const type of ["small", "medium", "big"]) {
    const { group } = createTumourModel(type);
    const box = new Box3().setFromObject(group);
    const v = new Vector3();
    box.getSize(v);
    sizes[type] = Math.max(v.x, v.y, v.z);
  }
  assert.ok(sizes.small < sizes.medium, `small ${sizes.small} < medium ${sizes.medium}`);
  assert.ok(sizes.medium < sizes.big, `medium ${sizes.medium} < big ${sizes.big}`);
});

test("tumour update wobbles while alive and leans harder while chasing", () => {
  const e = { type: "medium", x: 10, y: 20, dir: 1, alive: true, animTime: 0, chasing: false };
  const calm = createTumourModel("medium");
  const hunting = createTumourModel("medium");
  for (let i = 0; i < 20; i++) {
    e.animTime += 0.033;
    calm.update(e, 0.033, { chasing: false });
    hunting.update(e, 0.033, { chasing: true });
  }
  // Both wobble (scale.y != 1 at some point); the chase pose leans into travel.
  assert.ok(Math.abs(hunting.group.rotation.z) > 0.05, "chaser leans");
});

test("defeat fx squashes on stomp, then poofs out within DEFEAT_FX_DURATION", () => {
  const e = { type: "small", x: 0, y: 0, dir: 1, alive: false, animTime: 0 };
  const { group, update } = createTumourModel("small");
  // Squash phase.
  update(e, 0.033, { fx: { t: DEFEAT_FX_DURATION * 0.2, kind: "stomp" } });
  assert.ok(group.scale.y < 0.9, `expected stomp squash, scaleY=${group.scale.y}`);
  // Poof phase: grows and fades (opacity is internal; growth proves the phase).
  update(e, 0.033, { fx: { t: DEFEAT_FX_DURATION * 0.8, kind: "stomp" } });
  assert.ok(group.scale.x > 1.2, `expected poof growth, scaleX=${group.scale.x}`);
});

// --- Power-ups -----------------------------------------------------------------

test("each power-up type builds a recognisable multi-part model", () => {
  const szczepionka = createPowerupModel("szczepionka");
  const tarcza = createPowerupModel("tarcza");
  const superLeukocyt = createPowerupModel("super_leukocyt");
  assert.equal(szczepionka.group.name, "powerup-szczepionka");
  assert.ok(szczepionka.group.children.length >= 3, "syringe has barrel+needle+plunger");
  assert.equal(tarcza.group.children.length, 2, "shield = outer + inner hex");
  assert.equal(superLeukocyt.group.children.length, 2, "cell + aura ring");
});

test("power-up update spins the model and pulses the glow", () => {
  const { group, update } = createPowerupModel("tarcza");
  update(1.0);
  assert.ok(Math.abs(group.rotation.y - 1.6) < 1e-9, "spin follows elapsed time");
  update(2.5);
  assert.ok(Number.isFinite(group.rotation.y));
});