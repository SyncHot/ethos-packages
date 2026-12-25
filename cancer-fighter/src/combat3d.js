// combat3d.js — cancer-fighter 3D combat, enemy AI and pickup layer (#291).
// Pure ES module, no DOM/Three.js — headless-testable with `node --test`;
// child C (#293) wires it into game.js/render3d.js.
//
// Coordinate convention: y-UP (three.js scene convention, same as
// controller3d.js / camera3d.js from #292). X/Z are the ground plane; `y` is
// height above the terrain reference. Facing is a yaw angle in the XZ plane,
// 0 faces +X (matches controller3d's `facing`). The 2D board scale carries
// over: 1 unit = 1 world unit of the 2D design space.
//
// Constant mapping decision (#291, recorded in the ticket): the 2D values in
// enemies.js are reused as the 3D base — ATTACK_RANGE (42) becomes the cone
// reach, CHASE_VERTICAL_RANGE (140) and ENEMY_DEFS speed/chaseRange carry over
// unchanged, STOMP_BOUNCE (-700, y-down) flips sign to +700 for y-up. The 2D
// path in enemies.js is NOT modified — this layer is additive until child C
// integrates it (WebGL-off fallback keeps the 2D behaviour).

import { ENEMY_DEFS, CHASE_VERTICAL_RANGE, ATTACK_RANGE } from "./enemies.js";
import { PLAYER_RADIUS } from "./controller3d.js";

// --- tunables -----------------------------------------------------------------

export const ATTACK_RANGE_3D = ATTACK_RANGE; // cone reach from the attacker's centre
export const ATTACK_CONE_HALF_ANGLE = Math.PI / 3; // 60° half-angle → generous 120° cone (kid-friendly)
export const ATTACK_VERTICAL_RANGE = 80; // |Δy| tolerance for the attack to connect
export const STOMP_BOUNCE_3D = 700; // upward velocity after a stomp (y-up flip of STOMP_BOUNCE)
export const STOMP_TOP_EPS = 6; // feet must be this close above the enemy top to count as a stomp
export const CHASE_VERTICAL_RANGE_3D = CHASE_VERTICAL_RANGE; // |Δy| within which a chaser hunts
export const RETREAT_RADIUS = 90; // horizontal range in which a threatened tumour backs off
export const WAYPOINT_REACH = 24; // distance at which a patrol waypoint counts as reached
export const COLLECT_RADIUS = 48; // default 3D pickup radius for leukocytes / power-ups / checkpoints

// --- vector helpers -----------------------------------------------------------

// Full 3D distance between two {x, y, z} points.
export function dist3d(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// Horizontal (XZ-plane) distance — ground-plane spacing, ignores height.
export function flatDist3d(a, b) {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dz * dz);
}

// --- 3D attack (cone / range) ---------------------------------------------------

// True when `target` ({x, y, z}, optional radius `r`) is inside the attacker's
// ({x, y, z, facing}) attack cone: within ATTACK_RANGE_3D (+ target radius),
// within ATTACK_VERTICAL_RANGE vertically, and inside the horizontal cone
// around `facing` (yaw, 0 = +X). Targets behind the attacker or out of range
// miss. Pure — no state is mutated.
export function attackConeHit(attacker, target) {
  const dx = target.x - attacker.x;
  const dz = target.z - attacker.z;
  const dy = target.y - attacker.y;
  const flat = Math.sqrt(dx * dx + dz * dz);
  const reach = ATTACK_RANGE_3D + (target.r || 0);
  if (flat > reach) return false;
  if (Math.abs(dy) > ATTACK_VERTICAL_RANGE + (target.r || 0)) return false;
  if (flat < 1e-6) return true; // standing on top of the target always connects
  // Facing vector in the XZ plane: (cos(facing), sin(facing)) with 0 → +X.
  const fx = Math.cos(attacker.facing);
  const fz = Math.sin(attacker.facing);
  const cosAngle = (dx * fx + dz * fz) / flat;
  return cosAngle >= Math.cos(ATTACK_CONE_HALF_ANGLE);
}

// --- 3D stomp / contact ----------------------------------------------------------

// Mario-style contact resolution in 3D. `player` is the controller state
// ({x, y, z, vy}, y = feet height, y-up) plus optional radius; `enemy` is a
// 3D enemy ({x, y, z} centre, r horizontal radius, hh half-height, alive).
// Returns "stomp" when the player is FALLING (vy < 0, y-up) onto the tumour
// from above (feet at/above the enemy top), "damage" for any other overlap,
// null when there is no contact. Pure classification — apply it with
// applyStomp3d / takeDamage from enemies.js.
export function resolveEnemyContact3d(player, enemy) {
  if (!enemy.alive) return null;
  const pr = player.r || PLAYER_RADIUS;
  const overlap = flatDist3d(player, enemy) <= pr + enemy.r;
  if (!overlap) return null;
  const feetAboveTop = player.y >= enemy.y + enemy.hh - STOMP_TOP_EPS;
  const falling = player.vy < 0; // y-up: negative vy = descending
  return falling && feetAboveTop ? "stomp" : "damage";
}

// Apply the stomp outcome in 3D: defeat the tumour and bounce the player UP
// (positive vy, y-up convention). Mirrors applyStomp() from enemies.js.
export function applyStomp3d(player, enemy) {
  enemy.alive = false;
  player.vy = STOMP_BOUNCE_3D;
}

// --- 3D enemy AI ------------------------------------------------------------------

// Create one 3D tumour standing on the surface at (x, groundY, z). `waypoints`
// is an optional list of {x, z} patrol points (cycled in order); without them
// the tumour holds its spot unless it chases or retreats. Radii come from
// ENEMY_DEFS so the 3D hitboxes match the 2D sprites' scale.
export function createEnemy3d(type, x, groundY, z, waypoints = null) {
  const def = ENEMY_DEFS[type];
  if (!def) throw new Error(`unknown enemy type: ${type}`);
  return {
    type,
    x,
    y: groundY + def.hh, // centre sits on the surface (y-up)
    z,
    r: def.hw, // horizontal radius
    hh: def.hh, // half-height
    alive: true,
    yaw: 0, // facing angle in the XZ plane, 0 = +X (matches controller3d.facing)
    chasing: false,
    retreating: false,
    animTime: 0,
    lastDefeat: null, // "stomp" | "attack" — set by the caller when defeated
    waypoints: waypoints && waypoints.length ? waypoints.map((p) => ({ x: p.x, z: p.z })) : null,
    waypointIndex: 0,
  };
}

// Advance every alive 3D enemy by dt seconds. Per-enemy decision order:
//   1. CHASE — types with chaseRange > 0 hunt the player when he is within
//      def.chaseRange horizontally and CHASE_VERTICAL_RANGE_3D vertically.
//   2. RETREAT — any tumour with the player close (RETREAT_RADIUS) AND above
//      it (stomp threat) backs away horizontally.
//   3. PATROL — walk the waypoint list, cycling; no waypoints → hold position.
// Movement is clamped to `bounds` ({minX, maxX, minZ, maxZ}) when given, so
// enemies never leave the world. With `terrainHeight` (x, z) → y (#285 explorable
// worlds) every tumour stays seated on the terrain instead of floating over the
// hills. Sets `chasing` / `retreating` feedback flags and updates `yaw` toward
// the movement direction. Pure state mutation, no DOM.
export function stepEnemies3d(enemies, dt, player, bounds = null, terrainHeight = null) {
  for (const e of enemies) {
    if (!e.alive) continue;
    const def = ENEMY_DEFS[e.type];

    const dFlat = flatDist3d(e, player);
    const dVert = Math.abs(player.y - e.y);

    let tx = null; // target XZ point for this tick
    let mode = "hold";
    if (def.chaseRange > 0 && dFlat <= def.chaseRange && dVert <= CHASE_VERTICAL_RANGE_3D) {
      tx = { x: player.x, z: player.z };
      mode = "chase";
    } else if (dFlat <= RETREAT_RADIUS && player.y > e.y + e.hh) {
      // Threatened from above: flee directly away from the player's XZ position.
      const away = dFlat < 1e-6 ? { x: 1, z: 0 } : { x: (e.x - player.x) / dFlat, z: (e.z - player.z) / dFlat };
      tx = { x: e.x + away.x * RETREAT_RADIUS, z: e.z + away.z * RETREAT_RADIUS };
      mode = "retreat";
    } else if (e.waypoints && e.waypoints.length) {
      const wp = e.waypoints[e.waypointIndex];
      if (flatDist3d(e, wp) <= WAYPOINT_REACH) {
        e.waypointIndex = (e.waypointIndex + 1) % e.waypoints.length;
      }
      tx = e.waypoints[e.waypointIndex];
      mode = "patrol";
    }

    e.chasing = mode === "chase";
    e.retreating = mode === "retreat";

    if (tx && (tx.x !== e.x || tx.z !== e.z)) {
      const dx = tx.x - e.x;
      const dz = tx.z - e.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d > 1e-6) {
        const step = Math.min(def.speed * dt, d); // never overshoot the target
        e.x += (dx / d) * step;
        e.z += (dz / d) * step;
        e.yaw = Math.atan2(dz, dx);
      }
    }

    if (bounds) {
      e.x = Math.min(bounds.maxX, Math.max(bounds.minX, e.x));
      e.z = Math.min(bounds.maxZ, Math.max(bounds.minZ, e.z));
    }
    if (terrainHeight) e.y = terrainHeight(e.x, e.z) + e.hh; // seated on the terrain (#285)
    e.animTime += dt;
  }
}

// --- 3D pickup by radius -----------------------------------------------------------

// True when `item` ({x, y, z}, optional radius `r`) is inside the player's
// pickup sphere. Direction-agnostic by construction — a leukocyte, power-up or
// checkpoint activates from ANY direction, replacing the 2D rectOverlap test.
export function pickupHit(player, item, radius = COLLECT_RADIUS) {
  return dist3d(player, item) <= radius + (item.r || 0);
}

// Collect every untaken item within `radius` of the player. `items` is a list
// of {x, y, z, taken?}; returns the indices (into `items`) of the items picked
// up this call. Pure over the list — the caller marks `taken` / removes them.
export function collectNearby3d(player, items, radius = COLLECT_RADIUS) {
  const hit = [];
  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    if (it.taken) continue;
    if (pickupHit(player, it, radius)) hit.push(i);
  }
  return hit;
}