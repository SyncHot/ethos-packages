// Headless tests for the explorable 3D organ worlds (#285): bounds, entities
// seated on the terrain, obstacles grounded in collisions, path/fork
// reachability (spawn → goal + checkpoints) and the chapter order/story ids.
// Run with: node --test tests/worlds3d.test.js
import test from "node:test";
import assert from "node:assert/strict";

import {
  WORLDS3D,
  getWorldSpec,
  buildWorldFromSpec,
  terrainHeightOf,
  LEUKOCYTE_HOVER,
  POWERUP_HOVER,
  GOAL_LIFT,
} from "../src/worlds3d.js";
import { buildWorld3d, enemies3d } from "../src/world3d.js";
import { LEVELS } from "../src/levels.js";
import { BOSS_ARENA } from "../src/boss.js";
import { createController3d, stepController3d, PLAYER_RADIUS } from "../src/controller3d.js";

const WORLD_IDS = ["naczynia", "serce", "pluca"]; // level ids from levels.js (ASCII "pluca")

// --- chapter order / story ids ---------------------------------------------------

test("the three explorable worlds keep the campaign order naczynia → serce → płuca", () => {
  assert.deepEqual(LEVELS.map((l) => l.id), WORLD_IDS); // story chapter order unchanged
  for (const id of WORLD_IDS) {
    const spec = getWorldSpec(id);
    assert.ok(spec, `world spec exists for ${id}`);
    const level = LEVELS.find((l) => l.id === id);
    assert.equal(spec.name, level.name, `${id}: world name matches the chapter`);
  }
  assert.equal(getWorldSpec("nieznane"), null); // unknown ids fall back to the flat adapter
});

test("buildWorld3d dispatches campaign levels to their explorable world and the arena to its 3D duel world", () => {
  for (const level of LEVELS) {
    const w = buildWorld3d(level);
    assert.ok(w.terrain, `${level.id}: campaign level builds a terrain world`);
    assert.equal(w.id, level.id);
  }
  // #289 supersedes the #285 "arena stays flat adapter" decision: the finale
  // duel gets a dedicated 3D arena world — still a FLAT floor (the duel reads
  // clearly), but with real depth, pillar cover and seated entities.
  const arena = buildWorld3d(BOSS_ARENA);
  assert.equal(arena.arena, true);
  assert.ok(arena.terrain, "the arena builds through the terrain + obstacle path");
  assert.equal(arena.terrainHeight(500, -100), 0, "the arena floor stays flat");
  assert.ok(arena.obstacles.length > 0);
});

// --- helpers -----------------------------------------------------------------------

// Sample the terrain over the world footprint; returns {min, max}.
function relief(spec) {
  const h = terrainHeightOf(spec);
  let min = Infinity;
  let max = -Infinity;
  for (let x = 0; x <= spec.worldW; x += 40) {
    for (let z = -spec.worldD / 2; z <= spec.worldD / 2; z += 40) {
      const v = h(x, z);
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
  }
  return { min, max };
}

// BFS over a coarse grid from `from` to `to`; a cell is blocked when outside
// the bounds or inside an obstacle footprint expanded by the player radius.
// The controller3d terrain snap lets Franek climb any slope, so obstacles are
// the only real barriers — paths/forks must leave a walkable gap.
function reachable(world, from, to) {
  const cell = 24;
  const b = world.bounds;
  const cols = Math.ceil(world.terrain.worldW / cell);
  const rows = Math.ceil(world.terrain.worldD / cell);
  const cx = (x) => Math.min(cols - 1, Math.max(0, Math.floor(x / cell)));
  const cz = (z) => Math.min(rows - 1, Math.max(0, Math.floor((z + world.terrain.worldD / 2) / cell)));
  const blocked = (x, z) => {
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return true;
    for (const o of world.obstacles) {
      if (
        x > o.minX - PLAYER_RADIUS &&
        x < o.maxX + PLAYER_RADIUS &&
        z > o.minZ - PLAYER_RADIUS &&
        z < o.maxZ + PLAYER_RADIUS
      ) {
        return true;
      }
    }
    return false;
  };
  const start = cz(from.z) * cols + cx(from.x);
  const target = cz(to.z) * cols + cx(to.x);
  if (blocked(from.x, from.z) || blocked(to.x, to.z)) return false;
  const seen = new Uint8Array(cols * rows);
  const queue = [start];
  seen[start] = 1;
  while (queue.length) {
    const cur = queue.pop();
    if (cur === target) return true;
    const gx = cur % cols;
    const gz = (cur - gx) / cols;
    const x = gx * cell + cell / 2;
    const z = gz * cell - world.terrain.worldD / 2 + cell / 2;
    for (const [dx, dz] of [[cell, 0], [-cell, 0], [0, cell], [0, -cell]]) {
      const nx = gx + dx / cell;
      const nz = gz + dz / cell;
      if (nx < 0 || nx >= cols || nz < 0 || nz >= rows) continue;
      const idx = nz * cols + nx;
      if (seen[idx]) continue;
      seen[idx] = 1;
      if (!blocked(nx * cell + cell / 2, nz * cell - world.terrain.worldD / 2 + cell / 2)) {
        queue.push(idx);
      }
    }
  }
  return false;
}

const inBounds = (world, x, z) =>
  x >= world.bounds.minX &&
  x <= world.bounds.maxX &&
  z >= world.bounds.minZ &&
  z <= world.bounds.maxZ;

// --- per-world validation ----------------------------------------------------------

for (const id of WORLD_IDS) {
  test(`${id}: terrain is a real 3D space — relief, zones and gates (#285 AC1)`, () => {
    const spec = WORLDS3D[id];
    const r = relief(spec);
    assert.ok(r.max - r.min > 40, `${id}: terrain must have real heights, got ${r.min}..${r.max}`);
    assert.ok(spec.zones.length >= 3, `${id}: at least three named zones/landmarks`);
    const world = buildWorldFromSpec(spec);
    for (const zone of spec.zones) {
      assert.ok(inBounds(world, zone.x, zone.z), `${id}: zone ${zone.name} inside the world`);
      const insideObstacle = world.obstacles.some(
        (o) => zone.x > o.minX && zone.x < o.maxX && zone.z > o.minZ && zone.z < o.maxZ
      );
      assert.ok(!insideObstacle, `${id}: zone ${zone.name} is not buried in an obstacle`);
    }
    // Transition gates: an entry near the spawn and an exit at the goal.
    assert.ok(spec.gates.length >= 2, `${id}: entry + exit gates`);
    const exit = spec.gates.find((g) => g.kind === "exit");
    assert.ok(exit && Math.abs(exit.x - spec.goal.x) < 1e-9 && Math.abs(exit.z - spec.goal.z) < 1e-9,
      `${id}: the exit gate sits at the goal`);
    for (const g of spec.gates) assert.ok(inBounds(world, g.x, g.z), `${id}: gate in bounds`);
  });

  test(`${id}: every entity is seated on the terrain inside the bounds (#285 AC2)`, () => {
    const spec = WORLDS3D[id];
    const world = buildWorldFromSpec(spec);
    const th = world.terrainHeight;
    assert.ok(Math.abs(world.spawn.y - th(world.spawn.x, world.spawn.z)) < 1e-9);
    assert.ok(inBounds(world, world.spawn.x, world.spawn.z));
    for (const l of world.leukocytes) {
      assert.ok(Math.abs(l.y - (th(l.x, l.z) + LEUKOCYTE_HOVER)) < 1e-9, "leukocyte hovers over terrain");
      assert.ok(inBounds(world, l.x, l.z));
    }
    for (const p of world.powerups) {
      assert.ok(Math.abs(p.y - (th(p.x, p.z) + POWERUP_HOVER)) < 1e-9, "power-up hovers over terrain");
      assert.ok(inBounds(world, p.x, p.z));
      assert.ok(p.type, "power-up carries its type on the world");
    }
    for (const c of world.checkpoints) {
      assert.ok(Math.abs(c.y - th(c.x, c.z)) < 1e-9, "checkpoint base sits on the terrain");
      assert.ok(inBounds(world, c.x, c.z));
    }
    assert.ok(world.goal && Math.abs(world.goal.y - (th(world.goal.x, world.goal.z) + GOAL_LIFT)) < 1e-9);
    assert.ok(inBounds(world, world.goal.x, world.goal.z));
    // Obstacles: box collisions grounded in the terrain (never floating, never
    // buried) and inside the world footprint.
    for (const o of world.obstacles) {
      const cx = (o.minX + o.maxX) / 2;
      const cz = (o.minZ + o.maxZ) / 2;
      assert.ok(o.minY <= th(cx, cz) + 1e-9, "obstacle sinks into the terrain");
      assert.ok(o.maxY > th(cx, cz), "obstacle rises above the terrain");
      assert.ok(o.minX >= -1e-9 && o.maxX <= spec.worldW + 1e-9);
      assert.ok(o.minZ >= -spec.worldD / 2 - 1e-9 && o.maxZ <= spec.worldD / 2 + 1e-9);
    }
    // Enemies: valid types, in bounds, patrols with two waypoints on the terrain.
    assert.ok(world.enemySpawns.length >= 1, `${id}: the organ is not empty`);
    for (const e of world.enemySpawns) {
      assert.ok(["small", "medium", "big"].includes(e.type));
      assert.ok(inBounds(world, e.x, e.z));
      assert.equal(e.patrol.length, 2);
      for (const wp of e.patrol) assert.ok(inBounds(world, wp.x, wp.z));
    }
  });

  test(`${id}: spawn reaches the goal and every checkpoint — paths and forks are walkable (#285 AC2)`, () => {
    const world = buildWorldFromSpec(WORLDS3D[id]);
    assert.ok(reachable(world, world.spawn, world.goal), `${id}: goal reachable from spawn`);
    for (const c of world.checkpoints) {
      assert.ok(reachable(world, world.spawn, c), `${id}: checkpoint (${c.x}, ${c.z}) reachable`);
    }
  });

  test(`${id}: enemies stand on the terrain with their 3D patrols`, () => {
    const world = buildWorldFromSpec(WORLDS3D[id]);
    const es = enemies3d(LEVELS.find((l) => l.id === id), world);
    assert.equal(es.length, world.enemySpawns.length);
    world.enemySpawns.forEach((src, i) => {
      const e = es[i];
      assert.equal(e.type, src.type);
      assert.equal(e.x, src.x);
      assert.equal(e.z, src.z);
      assert.ok(Math.abs(e.y - (world.terrainHeight(src.x, src.z) + e.hh)) < 1e-9, "seated on terrain");
      assert.equal(e.waypoints.length, 2);
      assert.equal(e.waypoints[0].z, src.patrol[0].z); // free-z patrols (#285)
    });
  });
}

// --- integrated simulation sanity ---------------------------------------------------

test("Franek spawns grounded on the terrain of every explorable world and stays on it while running", () => {
  for (const id of WORLD_IDS) {
    const world = buildWorld3d(LEVELS.find((l) => l.id === id));
    const s = createController3d(world.spawn.x, world.spawn.y, world.spawn.z);
    for (let i = 0; i < 90; i += 1) {
      stepController3d(s, { moveX: 1, moveZ: 0, camYaw: 0, jump: false }, 1 / 60, world);
    }
    const ground = world.terrainHeight(s.x, s.z);
    assert.ok(Math.abs(s.y - ground) < 1.5, `${id}: Franek stays seated on the terrain (y=${s.y}, ground=${ground})`);
    assert.ok(s.onGround, `${id}: Franek stays grounded`);
    assert.ok(s.x > world.spawn.x + 100, `${id}: the spawn stretch is walkable east`);
  }
});