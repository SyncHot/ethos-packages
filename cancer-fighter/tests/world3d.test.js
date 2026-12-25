// Headless tests for the 3D world adapter + the integrated 3D loop pieces (#293).
// Run with: node --test tests/world3d.test.js
import test from "node:test";
import assert from "node:assert/strict";

import { buildWorld3d, enemies3d, heightOf, CORRIDOR_HALF, PLATFORM_DEPTH, buildArenaWorld3d, ARENA_Z_HALF } from "../src/world3d.js";
import { BOSS_ARENA } from "../src/boss.js";
import { LEVELS, GROUND_Y, WORLD_H } from "../src/levels.js";
import { createController3d, stepController3d, PLAYER_RADIUS } from "../src/controller3d.js";
import {
  createEnemy3d,
  stepEnemies3d,
  pickupHit,
  attackConeHit,
  resolveEnemyContact3d,
  applyStomp3d,
  COLLECT_RADIUS,
} from "../src/combat3d.js";

// #285: the campaign chapters now build from the explorable worlds3d.js specs
// (see tests/worlds3d.test.js). The flat 2D→3D adapter below is the fallback
// path for levels without a world spec (boss arena, future flat boards) — these
// tests pin it against a synthetic board instead of LEVELS[0].
const groundPlat = (x, w) => ({ x, y: GROUND_Y, w, h: WORLD_H - GROUND_Y });
const ADAPTER_LEVEL = {
  id: "adapter-test",
  worldW: 2400,
  spawn: { x: 120, y: GROUND_Y - 15 },
  platforms: [groundPlat(0, 620), groundPlat(720, 520), { x: 320, y: 580, w: 130, h: 22 }],
  leukocytes: [{ x: 180, y: 670 }, { x: 385, y: 530 }],
  checkpoints: [{ x: 1340, y: GROUND_Y - 90, w: 40, h: 90 }],
  goal: { x: 2320, y: GROUND_Y - 110, w: 60, h: 110 },
  enemies: [{ type: "small", x: 400, groundY: GROUND_Y, patrol: [220, 560] }],
  powerups: [{ type: "tarcza", x: 385, y: 460 }],
};

// --- height mapping -----------------------------------------------------------

test("heightOf converts 2D y-down to 3D y-up above the ground plane", () => {
  assert.equal(heightOf(GROUND_Y), 0); // the ground surface is the 3D floor
  assert.equal(heightOf(GROUND_Y - 100), 100);
  assert.ok(heightOf(0) === GROUND_Y); // top of the design space
});

// --- buildWorld3d ---------------------------------------------------------------

test("buildWorld3d maps every platform to a box obstacle with the right depth", () => {
  const level = ADAPTER_LEVEL;
  const w = buildWorld3d(level);
  assert.equal(w.obstacles.length, level.platforms.length);
  for (let i = 0; i < level.platforms.length; i += 1) {
    const p = level.platforms[i];
    const o = w.obstacles[i];
    assert.equal(o.type, "box");
    assert.ok(Math.abs((o.minX + o.maxX) / 2 - (p.x + p.w / 2)) < 1e-9);
    assert.ok(Math.abs((o.maxZ - o.minZ) - PLATFORM_DEPTH) < 1e-9); // free-movement depth
    // Ground platforms end exactly at the floor; floating ones sit above it.
    if (p.y === GROUND_Y) assert.ok(Math.abs(o.maxY) < 1e-9, `ground platform top should be y=0`);
    else assert.ok(o.maxY > 0, `floating platform top should be above ground: ${o.maxY}`);
  }
});

test("buildWorld3d keeps pickups on the corridor centre line at their 2D height", () => {
  const level = ADAPTER_LEVEL;
  const w = buildWorld3d(level);
  assert.equal(w.leukocytes.length, level.leukocytes.length);
  level.leukocytes.forEach((l, i) => {
    assert.equal(w.leukocytes[i].x, l.x);
    assert.equal(w.leukocytes[i].z, 0);
    assert.ok(w.leukocytes[i].y > 0 && w.leukocytes[i].y < GROUND_Y);
    assert.ok(Math.abs(w.leukocytes[i].y - heightOf(l.y)) < 1e-9);
  });
  assert.equal(w.powerups.length, (level.powerups || []).length);
});

test("buildWorld3d checkpoints respawn on the ground and the goal is a radius sphere", () => {
  const level = ADAPTER_LEVEL;
  const w = buildWorld3d(level);
  for (const c of w.checkpoints) {
    assert.equal(c.y, 0); // pole base sits on the floor
    assert.equal(c.z, 0);
  }
  assert.ok(w.goal, "level 1 has a goal");
  assert.ok(w.goal.r > 0);
  assert.ok(Number.isFinite(w.goal.x) && Number.isFinite(w.goal.y));
});

test("buildWorld3d spawn puts Franek's feet on the ground inside the bounds", () => {
  const w = buildWorld3d(ADAPTER_LEVEL);
  assert.equal(w.spawn.y, 0);
  assert.ok(w.spawn.x >= w.bounds.minX && w.spawn.x <= w.bounds.maxX);
  assert.ok(Math.abs(w.bounds.maxZ - (CORRIDOR_HALF - PLAYER_RADIUS)) < 1e-9);
});

// --- enemies3d --------------------------------------------------------------------

test("enemies3d stands every tumour on the ground with a patrol from its 2D range", () => {
  const level = ADAPTER_LEVEL;
  const es = enemies3d(level);
  assert.equal(es.length, level.enemies.length);
  level.enemies.forEach((src, i) => {
    const e = es[i];
    assert.equal(e.type, src.type);
    assert.equal(e.x, src.x);
    assert.equal(e.z, 0);
    assert.ok(Math.abs(e.y - e.hh) < 1e-9, "centre sits one half-height above the floor");
    assert.ok(e.alive);
    if (Array.isArray(src.patrol)) {
      assert.equal(e.waypoints.length, 2);
      assert.equal(e.waypoints[0].x, src.patrol[0]);
      assert.equal(e.waypoints[1].x, src.patrol[1]);
    }
  });
});

// --- integrated movement: the adapter feeds controller3d --------------------------

test("stepController3d on the adapted world walks Franek along +X and keeps him grounded", () => {
  const w = buildWorld3d(ADAPTER_LEVEL);
  const s = createController3d(w.spawn.x, w.spawn.y, w.spawn.z);
  for (let i = 0; i < 60; i += 1) {
    stepController3d(s, { moveX: 1, moveZ: 0, camYaw: 0, jump: false }, 1 / 60, w);
  }
  assert.ok(s.x > w.spawn.x + 200, `Franek should run right: ${s.x}`);
  assert.equal(s.y, 0, "flat ground keeps the feet at y=0");
  assert.ok(s.onGround);
});

test("a floating platform blocks Franek at ground level (obstacle collision)", () => {
  // A tall wall-like platform: Franek cannot walk through it at ground level.
  const wall = { x: 500, y: GROUND_Y - 300, w: 40, h: 300 }; // top 300 above ground, down to the floor
  const level = { worldW: 1200, spawn: { x: 100, y: GROUND_Y - 15 }, platforms: [wall], leukocytes: [], checkpoints: [], goal: null, enemies: [] };
  const w = buildWorld3d(level);
  const s = createController3d(w.spawn.x, 0, 0);
  for (let i = 0; i < 240; i += 1) {
    stepController3d(s, { moveX: 1, moveZ: 0, camYaw: 0, jump: false }, 1 / 60, w);
  }
  assert.ok(s.x < wall.x, `the wall should stop Franek before x=${wall.x}, got ${s.x}`);
});

test("jumping lifts Franek above the ground and gravity brings him back", () => {
  const w = buildWorld3d(ADAPTER_LEVEL);
  const s = createController3d(w.spawn.x, 0, 0);
  let peak = 0;
  for (let i = 0; i < 120; i += 1) {
    stepController3d(s, { moveX: 0, moveZ: 0, camYaw: 0, jump: i === 0 }, 1 / 60, w);
    peak = Math.max(peak, s.y);
  }
  assert.ok(peak > 80, `jump should clear a good height, peak=${peak}`);
  assert.equal(s.y, 0);
  assert.ok(s.onGround);
});

// --- pickups / combat by radius (#291 through the adapter) --------------------------

test("a leukocyte at head height is collectible while walking under it (any direction)", () => {
  const w = buildWorld3d(ADAPTER_LEVEL);
  const l = w.leukocytes[0];
  // Player reference point = centre of the collision box (feet + PLAYER_HEIGHT/2).
  const pp = { x: l.x, y: 0 + 32, z: 0 };
  assert.ok(pickupHit(pp, l, COLLECT_RADIUS), "walking under a leukocyte collects it");
  // …and from behind as well (direction-agnostic by construction).
  const behind = { x: l.x - 30, y: 32, z: 0 };
  assert.ok(pickupHit(behind, l, COLLECT_RADIUS));
});

test("attack cone defeats a tumour in front and misses one behind", () => {
  const e = createEnemy3d("small", 100, 0, 0);
  const front = { x: 80, y: 32, z: 0, facing: 0 }; // facing +X, tumour at +20
  assert.ok(attackConeHit(front, { x: e.x, y: e.y, z: e.z, r: e.r }));
  const back = { x: 120, y: 32, z: 0, facing: 0 }; // tumour behind → miss
  assert.ok(!attackConeHit(back, { x: e.x, y: e.y, z: e.z, r: e.r }));
});

test("stomp from above defeats the tumour and bounces Franek up (y-up)", () => {
  const e = createEnemy3d("small", 100, 0, 0);
  const player = { x: e.x, y: e.y + e.hh + 2, z: 0, vy: -100 }; // falling onto the top
  assert.equal(resolveEnemyContact3d(player, e), "stomp");
  applyStomp3d(player, e);
  assert.ok(!e.alive);
  assert.ok(player.vy > 0, "stomp bounce is upward in the y-up convention");
});

test("side contact damages instead of stomping", () => {
  const e = createEnemy3d("small", 100, 0, 0);
  const player = { x: e.x + e.r + 4, y: 0, z: 0, vy: 0 }; // same level, overlapping
  assert.equal(resolveEnemyContact3d(player, e), "damage");
});

test("stepEnemies3d patrols the waypoints in space", () => {
  const e = createEnemy3d("small", 220, 0, 0, [
    { x: 220, z: 0 },
    { x: 560, z: 0 },
  ]);
  const player = { x: 5000, y: 0, z: 0 }; // far away — no chase
  for (let i = 0; i < 300; i += 1) stepEnemies3d([e], 1 / 60, player); // 5 s of patrol
  assert.ok(e.x > 400 && e.x <= 560, `the tumour should patrol towards its waypoint: ${e.x}`);
});

// --- the finale arena in 3D (#289) ---------------------------------------------

test("buildWorld3d routes the boss arena to the dedicated 3D duel world", () => {
  const world = buildWorld3d(BOSS_ARENA);
  assert.equal(world.arena, true);
  assert.ok(world.terrain, "the arena renders through the terrain + obstacle path");
  assert.equal(world.terrain.worldD, ARENA_Z_HALF * 2, "the duel space is wider than the corridor");
  assert.equal(world.goal, null, "victory comes from the boss HP bar, never a goal zone");
  // Flat floor — the duel reads clearly (no 2D platform rails in 3D).
  assert.equal(world.terrainHeight(400, -100), 0);
  // Cover pillars exist and are seated on the floor.
  assert.ok(world.obstacles.length >= 3, "the arena needs pillar cover");
  for (const o of world.obstacles) {
    assert.ok(o.minY <= 0.001, `pillar must sit on the floor: ${o.minY}`);
  }
});

test("the arena keeps Franek and the boss inside the duel bounds", () => {
  const world = buildArenaWorld3d(BOSS_ARENA);
  const b = world.bounds;
  assert.ok(b.maxZ - b.minZ > CORRIDOR_HALF * 2, "the arena is wider than the ±140 corridor");
  // Spawn stands on the floor inside the bounds, at the spawn side.
  assert.equal(world.spawn.y, 0);
  assert.ok(world.spawn.x >= b.minX && world.spawn.x <= b.maxX);
  assert.ok(world.spawn.z >= b.minZ && world.spawn.z <= b.maxZ);
  // The single checkpoint sits at the spawn side: a defeat respawns into the fight.
  assert.equal(world.checkpoints.length, 1);
  assert.ok(world.checkpoints[0].x < world.terrain.worldW / 2);
});

test("the arena carries both damage-relevant power-ups clear of the pillars", () => {
  const world = buildArenaWorld3d(BOSS_ARENA);
  const types = world.powerups.map((p) => p.type).sort();
  assert.deepEqual(types, ["szczepionka", "tarcza"]);
  for (const p of world.powerups) {
    assert.ok(p.y > 0, "power-ups hover above the floor");
    for (const o of world.obstacles) {
      const insideX = p.x > o.minX - 30 && p.x < o.maxX + 30;
      const insideZ = p.z > o.minZ - 30 && p.z < o.maxZ + 30;
      assert.ok(!(insideX && insideZ), `power-up ${p.type} must not sit inside a pillar`);
    }
  }
});
