// world3d.js — cancer-fighter 3.0 (#293): adapts the existing 2D level data
// (src/levels.js) into the 3D simulation world consumed by controller3d.js /
// combat3d.js (#291/#292). Pure ES module, no DOM/Three.js — headless-testable.
//
// Coordinate mapping decision (#293, recorded in the ticket):
// - The 2D board is y-DOWN with the ground surface at GROUND_Y (720) and a
//   design height of WORLD_H (800). The 3D simulation is y-UP with the feet on
//   a flat ground plane at y = 0, so `heightOf(y2d) = GROUND_Y - y2d` converts
//   any 2D height into "units above the ground".
// - X carries over 1:1 (the board width becomes the world's long axis).
// - Z is the new free axis: Franek roams a corridor of ±CORRIDOR_HALF around
//   z = 0 instead of riding the 2D platform rails. Platforms become box
//   obstacles PLATFORM_DEPTH deep, centred on z = 0 — jumpable/stand-on-able
//   cover you can also walk around (free 3D movement, no side-scroll).
// - Terrain is flat (height 0 everywhere): the 2D gaps simply disappear in 3D.
//   Real terrain/holes belong to the worlds ticket (#285) — this adapter only
//   reuses the existing content for 3D movement, per the #293 scope.

import { GROUND_Y } from "./levels.js";
import { makeBoxObstacle, PLAYER_RADIUS } from "./controller3d.js";
import { createEnemy3d } from "./combat3d.js";
import { getWorldSpec, buildWorldFromSpec } from "./worlds3d.js";

export const CORRIDOR_HALF = 140; // z ∈ [-CORRIDOR_HALF, +CORRIDOR_HALF]
export const PLATFORM_DEPTH = 120; // obstacle depth (z extent) of a platform box
export const ITEM_Z = 0; // pickups/checkpoints/goal sit on the corridor centre line
// The finale duel space (#289): wider than the exploration corridor so the 3D
// boss fight reads as a real arena — Franek and Cień/Nokturn roam ±ARENA_Z_HALF.
export const ARENA_Z_HALF = 300;

// Pure: 2D y-down height → 3D y-up height above the ground plane.
export function heightOf(y2d) {
  return GROUND_Y - y2d;
}

/**
 * Build the 3D simulation world for a level.
 * Returns { obstacles, terrainHeight, leukocytes, powerups, checkpoints, goal,
 *           spawn, bounds } — everything stepController3d/combat3d need.
 *
 * #285: campaign chapters (naczynia → serce → płuca) build from the explorable
 * 3D world specs in worlds3d.js (real terrain heights, paths/forks, zones and
 * gates). The finale arena (#289) builds from buildArenaWorld3d — a dedicated
 * 3D duel space. Any other flat board keeps the classic 2D adapter below.
 */
export function buildWorld3d(level) {
  if (level.arena) return buildArenaWorld3d(level);
  const spec = getWorldSpec(level.id);
  if (spec) return buildWorldFromSpec(spec);

  const worldW = level.worldW || 2400;

  // Platforms → box obstacles (y-up): top/bottom from the 2D rect, centred on z=0.
  const obstacles = (level.platforms || []).map((p) => {
    const top = heightOf(p.y);
    const bottom = heightOf(p.y + p.h);
    return makeBoxObstacle(
      p.x + p.w / 2,
      (top + bottom) / 2,
      ITEM_Z,
      p.w / 2,
      (top - bottom) / 2,
      PLATFORM_DEPTH / 2
    );
  });

  // Pickups keep their 2D x and become "height above ground" y points on z=0.
  const leukocytes = (level.leukocytes || []).map((l) => ({
    x: l.x,
    y: heightOf(l.y),
    z: ITEM_Z,
  }));
  const powerups = (level.powerups || []).map((p) => ({
    x: p.x,
    y: heightOf(p.y),
    z: ITEM_Z,
  }));

  // Checkpoints: respawn point = the pole's base centre on the ground.
  const checkpoints = (level.checkpoints || []).map((c) => ({
    x: c.x + c.w / 2,
    y: heightOf(c.y + c.h),
    z: ITEM_Z,
  }));

  // Goal: a collect-by-radius sphere around the exit torus centre.
  const goal = level.goal
    ? {
        x: level.goal.x + level.goal.w / 2,
        y: heightOf(level.goal.y + level.goal.h / 2),
        z: ITEM_Z,
        r: Math.max(level.goal.w, level.goal.h) / 2,
      }
    : null;

  // Spawn: feet on the ground at the 2D spawn x (the 2D spawn y is Franek's
  // centre one half-height above GROUND_Y → feet height 0 in 3D).
  const spawn = { x: level.spawn.x, y: 0, z: ITEM_Z };

  const bounds = {
    minX: PLAYER_RADIUS,
    maxX: worldW - PLAYER_RADIUS,
    minZ: -CORRIDOR_HALF + PLAYER_RADIUS,
    maxZ: CORRIDOR_HALF - PLAYER_RADIUS,
  };

  return {
    obstacles,
    terrainHeight: () => 0, // flat ground — real terrain is #285
    leukocytes,
    powerups,
    checkpoints,
    goal,
    spawn,
    bounds,
  };
}

/**
 * Create the level's tumours as 3D enemies. With an explorable world (#285)
 * they stand on the terrain at their spec positions with 3D patrol waypoints;
 * otherwise the 2D patrol range [minX, maxX] becomes a two-waypoint patrol on
 * z = 0 of the flat ground plane.
 */
export function enemies3d(level, world = null) {
  if (world && world.enemySpawns) {
    return world.enemySpawns.map((e) => {
      const waypoints = Array.isArray(e.patrol) && e.patrol.length >= 2 ? e.patrol : null;
      return createEnemy3d(e.type, e.x, world.terrainHeight(e.x, e.z), e.z, waypoints);
    });
  }
  return (level.enemies || []).map((e) => {
    const patrol = Array.isArray(e.patrol) && e.patrol.length >= 2 ? e.patrol : null;
    const waypoints = patrol
      ? [
          { x: patrol[0], z: ITEM_Z },
          { x: patrol[1], z: ITEM_Z },
        ]
      : null;
    return createEnemy3d(e.type, e.x, heightOf(e.groundY), ITEM_Z, waypoints);
  });
}

// --- the finale arena in 3D (#289) ---------------------------------------------
// The boss duel is no longer a flat ±140 corridor: it gets a dedicated arena
// world — flat ground (the duel reads clearly), shadow-pillar cover spread over
// the depth so both fighters circle in 3D, and the damage-relevant power-ups /
// the respawn checkpoint seated in the space. Pure data → headless-testable;
// render3d draws it through the same terrain + obstacle path as #285 worlds.
export const ARENA_POWERUP_HOVER = 46; // power-up centre above the arena floor

/**
 * Build the 3D simulation world for the boss arena (level.arena === true).
 * Returns the same shape buildWorldFromSpec produces (obstacles/terrainHeight/
 * leukocytes/powerups/checkpoints/goal/spawn/bounds + terrain), with goal null —
 * victory comes from the boss HP bar, never a goal zone (#269).
 */
export function buildArenaWorld3d(arena) {
  const worldW = arena.worldW || 1800;
  const worldD = ARENA_Z_HALF * 2;
  const terrainHeight = () => 0; // one flat floor — the duel reads clearly
  // Shadow pillars: jumpable/cover boxes spread across the depth so the fight
  // uses all of it. Symmetric pairs keep the arena fair for a 6-year-old.
  const pillar = (x, z, h) => makeBoxObstacle(x, h / 2, z, 46, h / 2, 46);
  const obstacles = [
    pillar(560, -170, 110),
    pillar(560, 170, 110),
    pillar(900, 0, 150),
    pillar(1240, -170, 110),
    pillar(1240, 170, 110),
  ];
  // The two damage-relevant power-ups (#269) seated in the arena depth — one
  // per flank, clear of the pillars, so neither side of the duel owns them.
  const powerups = [
    { type: "szczepionka", x: 760, y: ARENA_POWERUP_HOVER, z: -230 },
    { type: "tarcza", x: 1040, y: ARENA_POWERUP_HOVER, z: 230 },
  ];
  // The single arena checkpoint sits at the spawn side: a defeat respawns
  // Franek right back into the fight (#269 AC2).
  const checkpoints = [{ x: arena.spawn.x + 40, y: 0, z: ITEM_Z }];
  const spawn = { x: arena.spawn.x, y: 0, z: ITEM_Z };
  const bounds = {
    minX: PLAYER_RADIUS,
    maxX: worldW - PLAYER_RADIUS,
    minZ: -ARENA_Z_HALF + PLAYER_RADIUS,
    maxZ: ARENA_Z_HALF - PLAYER_RADIUS,
  };
  return {
    id: arena.id,
    name: arena.name,
    arena: true,
    obstacles,
    terrainHeight,
    leukocytes: [], // the arena is a duel, not a collect-a-thon (#269)
    powerups,
    checkpoints,
    goal: null,
    spawn,
    bounds,
    gates: [],
    zones: [],
    enemySpawns: [], // the boss summons its own minions in phase 2+
    terrain: { worldW, worldD, height: terrainHeight },
  };
}
