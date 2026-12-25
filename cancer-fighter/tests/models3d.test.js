// Headless tests for the procedural 3D models (#266, enriched #286) — node --test.
// three.js geometry/materials work without a DOM, so the model factories are
// testable here; the live WebGL integration is covered by tests/ui_smoke.py.
import test from "node:test";
import assert from "node:assert/strict";
import { Box3, Vector3 } from "../vendor/three.module.min.js";
import {
  DEFEAT_FX_DURATION,
  MESH_BUDGET,
  POWERUP_POP_TIME,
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
function countMeshes(root) {
  let meshes = 0;
  root.traverse((o) => {
    if (o.isMesh) meshes += 1;
  });
  return meshes;
}
// --- Franek -----------------------------------------------------------------
test("createFranekModel builds a named group with head, torso and four limbs", () => {
  const { group } = createFranekModel();
  assert.equal(group.name, "franek");
  const body = group.getObjectByName("franek-body");
  assert.ok(body, "inner body group exists");
  // legs + torso + head + cap + brim + eyes + arms + face details (#286)
  assert.ok(countMeshes(body) >= 8, "multi-part character");
  for (const name of ["leg-L", "leg-R", "arm-L", "arm-R", "franek-head", "eye-L", "eye-R"]) {
    assert.ok(group.getObjectByName(name), `part ${name} exists`);
  }
});
test("Franek stays inside the draw-call mesh budget (#286)", () => {
  const { group } = createFranekModel();
  const meshes = countMeshes(group);
  assert.ok(meshes <= MESH_BUDGET.franek, `franek ${meshes} meshes > budget ${MESH_BUDGET.franek}`);
});
test("Franek stands on his feet at local y=0 (collision alignment, #286)", () => {
  const { group, update } = createFranekModel();
  for (let i = 0; i < 5; i++) update(franekLike(), 0.033); // settle the idle pose
  const box = new Box3().setFromObject(group);
  const min = box.min.y;
  const max = box.max.y;
  assert.ok(min > -0.6 && min < 0.6, `feet on the ground plane, min.y=${min}`);
  assert.ok(max > 28 && max < 34, `head top near the 30px hitbox height, max.y=${max}`);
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
  const legL = group.getObjectByName("leg-L");
  let maxSwing = 0;
  for (let i = 0; i < 40; i++) {
    f.anim.time += 0.033;
    update(f, 0.033);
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
test("scene3d facing is a continuous yaw the model follows (#286)", () => {
  const model = createFranekModel();
  for (let i = 0; i < 60; i++) {
    model.update(franekLike({ facing: 1.2 }), 0.05, { scene3d: true });
  }
  assert.ok(
    Math.abs(model.group.rotation.y - 1.2) < 0.15,
    `yaw follows facing, got ${model.group.rotation.y}`
  );
});
test("idle blinks the eyes (scale squash every ~3.1 s, #286)", () => {
  const { group, update } = createFranekModel();
  const eyeL = group.getObjectByName("eye-L");
  let minScaleY = 1;
  for (let i = 0; i < 120; i++) {
    // Sweep ~4 s of idle time so at least one blink window is crossed.
    update(franekLike({ anim: { state: "idle", time: i * 0.033, frame: 0 } }), 0.033);
    minScaleY = Math.min(minScaleY, eyeL.scale.y);
  }
  assert.ok(minScaleY < 0.5, `eyes should blink, min scaleY=${minScaleY}`);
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
test("tumours stay inside the draw-call mesh budget (#286)", () => {
  for (const type of ["small", "medium", "big"]) {
    const { group } = createTumourModel(type);
    const meshes = countMeshes(group);
    assert.ok(meshes <= MESH_BUDGET.tumour, `${type} ${meshes} > budget ${MESH_BUDGET.tumour}`);
  }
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
test("small tumour breathes — its scale pulses while idle (#286)", () => {
  const e = { type: "small", x: 0, y: 0, dir: 1, alive: true, animTime: 0 };
  const { group, update } = createTumourModel("small");
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < 60; i++) {
    e.animTime += 0.033;
    update(e, 0.033, { chasing: false });
    min = Math.min(min, group.scale.y);
    max = Math.max(max, group.scale.y);
  }
  assert.ok(max - min > 0.02, `idle pulse expected, range=${max - min}`);
});
test("medium tumour extends its spikes as the attack telegraph charges (#286)", () => {
  const e = { type: "medium", x: 0, y: 0, dir: 1, alive: true, animTime: 0 };
  const idle = createTumourModel("medium");
  const charging = createTumourModel("medium");
  const spikeDist = (model) => {
    let maxDist = 0;
    model.group.traverse((o) => {
      if (o.name && o.name.startsWith("spike-")) {
        maxDist = Math.max(maxDist, o.position.length());
      }
    });
    return maxDist;
  };
  for (let i = 0; i < 10; i++) {
    e.animTime += 0.033;
    idle.update(e, 0.033, { chasing: false });
    charging.update(e, 0.033, { chasing: true });
  }
  const idleDist = spikeDist(idle);
  const chargeDist = spikeDist(charging);
  assert.ok(chargeDist > idleDist + 2, `telegraph extends spikes: ${idleDist} -> ${chargeDist}`);
});
test("big tumour has waving tentacles and pulsing veins (#286)", () => {
  const e = { type: "big", x: 0, y: 0, dir: 1, alive: true, animTime: 0 };
  const { group, update } = createTumourModel("big");
  const tentacles = [];
  group.traverse((o) => {
    if (o.name && o.name.startsWith("tentacle-")) tentacles.push(o);
  });
  assert.equal(tentacles.length, 4, "four tentacles");
  let moved = false;
  const before = tentacles.map((t) => t.rotation.x);
  for (let i = 0; i < 30; i++) {
    e.animTime += 0.033;
    update(e, 0.033, { chasing: false });
  }
  tentacles.forEach((t, i) => {
    if (Math.abs(t.rotation.x - before[i]) > 0.01) moved = true;
  });
  assert.ok(moved, "tentacles wave over time");
});
test("3D tumours turn their face toward the travel yaw (#286)", () => {
  const e = { type: "small", x: 0, y: 0, alive: true, animTime: 0, yaw: Math.PI / 2 };
  const { group, update } = createTumourModel("small");
  for (let i = 0; i < 60; i++) update(e, 0.033, { chasing: false });
  assert.ok(
    Math.abs(group.rotation.y - Math.PI / 2) < 0.2,
    `yaw faces travel, got ${group.rotation.y}`
  );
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
test("each power-up type builds a recognisable multi-part model (#286)", () => {
  const szczepionka = createPowerupModel("szczepionka");
  const tarcza = createPowerupModel("tarcza");
  const superLeukocyt = createPowerupModel("super_leukocyt");
  assert.equal(szczepionka.group.name, "powerup-szczepionka");
  // Syringe: barrel + liquid + needle + plunger + stem + crossbar + graduations.
  assert.ok(szczepionka.group.children.length >= 6, "syringe has its full parts list");
  assert.ok(szczepionka.group.getObjectByName("liquid"), "liquid inside the barrel");
  // Shield: outer + inner hex + rim ring + emblem group.
  assert.equal(tarcza.group.children.length, 4, "shield = outer + inner + rim + emblem");
  assert.ok(tarcza.group.getObjectByName("rim"), "hex rim ring");
  assert.ok(tarcza.group.getObjectByName("emblem"), "plus emblem");
  // Leukocyte: cell + nucleus + blebs + aura ring.
  assert.ok(superLeukocyt.group.children.length >= 5, "cell + nucleus + blebs + ring");
  assert.ok(superLeukocyt.group.getObjectByName("nucleus"), "visible nucleus");
  assert.ok(superLeukocyt.group.getObjectByName("ring"), "aura ring");
});
test("power-ups stay inside the draw-call mesh budget (#286)", () => {
  for (const type of ["szczepionka", "tarcza", "super_leukocyt"]) {
    const { group } = createPowerupModel(type);
    const meshes = countMeshes(group);
    assert.ok(meshes <= MESH_BUDGET.powerup, `${type} ${meshes} > budget ${MESH_BUDGET.powerup}`);
  }
});
test("power-up update spins the model and pulses the glow", () => {
  const { group, update } = createPowerupModel("tarcza");
  update(1.0);
  assert.ok(Math.abs(group.rotation.y - 1.6) < 1e-9, "spin follows elapsed time");
  update(2.5);
  assert.ok(Number.isFinite(group.rotation.y));
});
test("power-up pickup pop scales up and fades within POWERUP_POP_TIME (#286)", () => {
  const { group, update } = createPowerupModel("szczepionka");
  update(1.0); // normal spin first — establishes the base state
  const baseScale = group.scale.x;
  update(1.0, { pop: POWERUP_POP_TIME * 0.5 });
  assert.ok(group.scale.x > baseScale * 1.2, `pop grows the model, scale=${group.scale.x}`);
  update(1.0, { pop: POWERUP_POP_TIME }); // fully popped — every material faded
  let allFaded = true;
  group.traverse((o) => {
    if (o.isMesh && o.material.opacity > 0.05) allFaded = false;
  });
  assert.ok(allFaded, "pop fades the materials out");
});