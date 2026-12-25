// Tests for src/combat3d.js (#291): 3D cone attack, stomp-vs-damage contact,
// waypoint/chase/retreat enemy AI with world bounds, and radius-based pickup.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ATTACK_RANGE_3D,
  STOMP_BOUNCE_3D,
  COLLECT_RADIUS,
  dist3d,
  flatDist3d,
  attackConeHit,
  resolveEnemyContact3d,
  applyStomp3d,
  createEnemy3d,
  stepEnemies3d,
  pickupHit,
  collectNearby3d,
} from "../src/combat3d.js";
import { ENEMY_DEFS } from "../src/enemies.js";

// --- helpers -------------------------------------------------------------------

const enemyAt = (type, x, y, z) => ({
  type,
  x,
  y,
  z,
  r: ENEMY_DEFS[type].hw,
  hh: ENEMY_DEFS[type].hh,
  alive: true,
});

// --- distance helpers -----------------------------------------------------------

test("dist3d / flatDist3d measure 3D and ground-plane spacing", () => {
  const a = { x: 0, y: 0, z: 0 };
  const b = { x: 3, y: 4, z: 0 };
  assert.equal(dist3d(a, b), 5);
  assert.equal(flatDist3d(a, b), 3); // y ignored on the ground plane
  assert.equal(flatDist3d(a, { x: 0, y: 99, z: 4 }), 4);
});

// --- AC1: 3D attack cone ----------------------------------------------------------

test("attackConeHit connects inside the cone and range", () => {
  const attacker = { x: 0, y: 0, z: 0, facing: 0 }; // facing +X
  // Straight ahead, well inside ATTACK_RANGE_3D.
  assert.equal(attackConeHit(attacker, { x: 30, y: 0, z: 0 }), true);
  // Ahead but off to the side, still inside the 120° cone.
  assert.equal(attackConeHit(attacker, { x: 20, y: 0, z: 20 }), true);
  // Target radius extends the reach.
  assert.equal(attackConeHit(attacker, { x: ATTACK_RANGE_3D + 10, y: 0, z: 0, r: 20 }), true);
});

test("attackConeHit misses behind, beyond range and above/below", () => {
  const attacker = { x: 0, y: 0, z: 0, facing: 0 }; // facing +X
  // Behind the attacker.
  assert.equal(attackConeHit(attacker, { x: -30, y: 0, z: 0 }), false);
  // Beyond the reach (no radius bonus).
  assert.equal(attackConeHit(attacker, { x: ATTACK_RANGE_3D + 20, y: 0, z: 0 }), false);
  // Far outside the cone horizontally.
  assert.equal(attackConeHit(attacker, { x: 5, y: 0, z: 60 }), false);
  // Vertically out of tolerance even though horizontally close.
  assert.equal(attackConeHit(attacker, { x: 20, y: 300, z: 0 }), false);
});

test("attackConeHit respects the attacker facing", () => {
  const attacker = { x: 0, y: 0, z: 0, facing: Math.PI }; // facing -X
  assert.equal(attackConeHit(attacker, { x: -30, y: 0, z: 0 }), true);
  assert.equal(attackConeHit(attacker, { x: 30, y: 0, z: 0 }), false);
});

// --- AC1: stomp vs side contact ----------------------------------------------------

test("resolveEnemyContact3d distinguishes stomp from damage", () => {
  const e = enemyAt("small", 0, 12, 0); // centre y=12, hh=12 → top at 24
  // Falling onto the top from above → stomp.
  const stomper = { x: 0, y: 30, z: 0, vy: -200 };
  assert.equal(resolveEnemyContact3d(stomper, e), "stomp");
  // Side contact while grounded → damage.
  const sideHit = { x: 10, y: 12, z: 0, vy: 0 };
  assert.equal(resolveEnemyContact3d(sideHit, e), "damage");
  // Rising through the tumour is not a stomp.
  const rising = { x: 0, y: 20, z: 0, vy: 400 };
  assert.equal(resolveEnemyContact3d(rising, e), "damage");
  // No horizontal overlap → no contact.
  const far = { x: 200, y: 30, z: 0, vy: -200 };
  assert.equal(resolveEnemyContact3d(far, e), null);
  // Dead enemies never produce contact.
  e.alive = false;
  assert.equal(resolveEnemyContact3d(stomper, e), null);
});

test("applyStomp3d defeats the tumour and bounces the player up (y-up)", () => {
  const e = enemyAt("medium", 0, 16, 0);
  const player = { x: 0, y: 40, z: 0, vy: -300 };
  applyStomp3d(player, e);
  assert.equal(e.alive, false);
  assert.equal(player.vy, STOMP_BOUNCE_3D); // positive = upward in y-up
  assert.ok(player.vy > 0);
});

// --- AC2: 3D enemy AI ---------------------------------------------------------------

test("createEnemy3d places the centre on the surface with def radii", () => {
  const e = createEnemy3d("big", 10, 0, -5);
  assert.equal(e.y, ENEMY_DEFS.big.hh); // groundY + hh
  assert.equal(e.r, ENEMY_DEFS.big.hw);
  assert.equal(e.hh, ENEMY_DEFS.big.hh);
  assert.equal(e.alive, true);
  assert.throws(() => createEnemy3d("nope", 0, 0, 0), /unknown enemy type/);
});

test("stepEnemies3d patrols a waypoint loop in 3D", () => {
  const e = createEnemy3d("small", 0, 0, 0, [
    { x: 100, z: 0 },
    { x: 100, z: 100 },
  ]);
  const player = { x: 9999, y: 0, z: 9999 }; // far away → never chases
  let minToWp0 = Infinity;
  let minToWp1 = Infinity;
  for (let i = 0; i < 400; i += 1) {
    stepEnemies3d([e], 0.05, player);
    minToWp0 = Math.min(minToWp0, flatDist3d(e, { x: 100, z: 0 }));
    minToWp1 = Math.min(minToWp1, flatDist3d(e, { x: 100, z: 100 }));
  }
  // The enemy reached (and cycled past) both waypoints of the route.
  assert.ok(minToWp0 < 24, `reached waypoint 0 (min ${minToWp0})`);
  assert.ok(minToWp1 < 24, `reached waypoint 1 (min ${minToWp1})`);
  assert.equal(e.chasing, false);
  assert.equal(e.retreating, false);
});

test("stepEnemies3d chases the player within chase range", () => {
  const e = createEnemy3d("medium", 0, 0, 0); // medium has chaseRange 260
  const player = { x: 150, y: 0, z: 0, vy: 0 };
  stepEnemies3d([e], 0.1, player);
  assert.equal(e.chasing, true);
  assert.ok(e.x > 0, "moved toward the player on +X");
  // Out of chase range → no chase.
  const far = createEnemy3d("medium", 0, 0, 0);
  stepEnemies3d([far], 0.1, { x: 500, y: 0, z: 0, vy: 0 });
  assert.equal(far.chasing, false);
  // Small/big never chase (chaseRange 0).
  const small = createEnemy3d("small", 0, 0, 0);
  stepEnemies3d([small], 0.1, { x: 50, y: 0, z: 0, vy: 0 });
  assert.equal(small.chasing, false);
});

test("stepEnemies3d retreats when the player threatens from above", () => {
  const e = createEnemy3d("small", 0, 0, 0); // no chaseRange → patrol/retreat only
  const overhead = { x: 10, y: 200, z: 0, vy: 0 }; // close + above → stomp threat
  stepEnemies3d([e], 0.1, overhead);
  assert.equal(e.retreating, true);
  assert.ok(e.x < 0, "fled away from the player (-X)");
  // Player far away → no retreat.
  const calm = createEnemy3d("small", 0, 0, 0);
  stepEnemies3d([calm], 0.1, { x: 900, y: 200, z: 0, vy: 0 });
  assert.equal(calm.retreating, false);
});

test("stepEnemies3d clamps movement to world bounds", () => {
  const e = createEnemy3d("medium", 90, 0, 0);
  const bounds = { minX: -100, maxX: 100, minZ: -50, maxZ: 50 };
  for (let i = 0; i < 200; i += 1) {
    stepEnemies3d([e], 0.1, { x: 9999, y: 0, z: 9999, vy: 0 }, bounds);
    assert.ok(e.x <= bounds.maxX && e.x >= bounds.minX);
    assert.ok(e.z <= bounds.maxZ && e.z >= bounds.minZ);
  }
});

test("stepEnemies3d skips dead enemies and updates yaw toward movement", () => {
  const e = createEnemy3d("small", 0, 0, 0, [{ x: 0, z: 100 }]);
  e.alive = false;
  stepEnemies3d([e], 0.1, { x: 9999, y: 0, z: 9999 });
  assert.equal(e.x, 0); // dead → frozen
  const live = createEnemy3d("small", 0, 0, 0, [{ x: 0, z: 100 }]);
  stepEnemies3d([live], 0.1, { x: 9999, y: 0, z: 9999 });
  assert.ok(Math.abs(live.yaw - Math.PI / 2) < 1e-6, "faces +Z while walking there");
});

// --- AC3: radius pickup from any direction ------------------------------------------

test("pickupHit activates within the 3D radius from any direction", () => {
  const player = { x: 0, y: 0, z: 0 };
  // Same distance, four different directions → all hit.
  for (const p of [
    { x: 30, y: 0, z: 0 },
    { x: -30, y: 0, z: 0 },
    { x: 0, y: 0, z: -30 },
    { x: 0, y: 30, z: 0 },
  ]) {
    assert.equal(pickupHit(player, p), true, `direction ${JSON.stringify(p)}`);
  }
  // Beyond the radius misses; item radius extends it.
  assert.equal(pickupHit(player, { x: COLLECT_RADIUS + 20, y: 0, z: 0 }), false);
  assert.equal(pickupHit(player, { x: COLLECT_RADIUS + 10, y: 0, z: 0, r: 20 }), true);
});

test("collectNearby3d returns indices of untaken items in range", () => {
  const player = { x: 0, y: 0, z: 0 };
  const items = [
    { x: 20, y: 0, z: 0 }, // in range → collected
    { x: 500, y: 0, z: 0 }, // out of range
    { x: -10, y: 0, z: 0, taken: true }, // already taken → skipped
    { x: 0, y: 0, z: 25 }, // in range → collected
  ];
  assert.deepEqual(collectNearby3d(player, items), [0, 3]);
  // Custom radius narrows the sphere.
  assert.deepEqual(collectNearby3d(player, items, 15), []);
});