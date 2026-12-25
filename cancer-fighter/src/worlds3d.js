// worlds3d.js — cancer-fighter 3.0 (#285): three EXPLORABLE 3D organ worlds
// (naczynia → serce → płuca) that replace the flat side-scrolling boards in the
// 3D simulation. Pure data + pure helpers, no DOM/Three.js — headless-testable
// with `node --test`.
//
// Coordinate system (same as controller3d/combat3d): y-UP, x ∈ [0, worldW],
// z ∈ [-worldD/2, +worldD/2]. Every world is a declarative spec:
//
//   { id, name, worldW, worldD,
//     terrain: [features],          // summed smooth height field
//     obstacles: [{x, z, w, d, h}], // box walls/rocks/pillars shaping paths
//     spawn: {x, z},                // feet position (y derived from terrain)
//     checkpoints: [{x, z}],        // respawn points on the terrain
//     leukocytes: [{x, z}],         // floating pickups (hover above terrain)
//     powerups: [{type, x, z}],
//     enemies: [{type, x, z, patrol: [{x,z}, {x,z}]}],
//     goal: {x, z, r},              // chapter exit gate (radius sphere)
//     gates: [{x, z, r, label, kind}], // transition gates (entry + exit)
//     zones: [{name, x, z, r}] }    // named areas / landmarks of the organ
//
// Terrain features (summed, each smooth — no cliffs the player cannot climb):
//   {t:"wave", ax, az, amp}      — rolling floor undulation
//   {t:"bump", x, z, rx, rz, h}  — elliptical hill (h > 0) or basin (h < 0)
//   {t:"edge", z0, z1, h}        — tube/chamber wall rising toward |z| ≥ z0→z1
//
// Obstacles are boxes that rise `h` above the local terrain and sink 14 units
// below it, so walls/rocks always sit on the ground and read as real barriers;
// paths and forks emerge from their placement (gaps between walls). Entities
// never float: their y is derived from terrainHeight(x, z) at build time.
//
// Decision (#285, recorded in the ticket): the boss arena (BOSS_ARENA, id
// "płuca" for theme carry-over) stays OUT of the explorable world specs. #289
// later gave it a dedicated flat 3D duel world instead (world3d.js
// buildArenaWorld3d) — still no WORLDS3D spec for `arena: true` levels. The 2D
// fallback path keeps using the classic boards in levels.js untouched.

import { makeBoxObstacle, PLAYER_RADIUS } from "./controller3d.js";

const OBSTACLE_SINK = 14; // how far an obstacle sinks below the local terrain
export const LEUKOCYTE_HOVER = 34; // leukocyte centre above the terrain
export const POWERUP_HOVER = 40; // power-up centre above the terrain
export const GOAL_LIFT = 40; // goal sphere centre above the terrain

// --- terrain ------------------------------------------------------------------

// One smooth feature contribution at (x, z). Unknown kinds contribute 0.
function evalFeature(f, x, z) {
  if (f.t === "wave") {
    return f.amp * Math.sin(x / f.ax) * Math.cos(z / f.az);
  }
  if (f.t === "bump") {
    const dx = (x - f.x) / f.rx;
    const dz = (z - f.z) / f.rz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= 1) return 0;
    const d = Math.sqrt(d2);
    return (f.h * (Math.cos(d * Math.PI) + 1)) / 2; // smooth 1 → 0 falloff
  }
  if (f.t === "edge") {
    const az = Math.abs(z);
    if (az <= f.z0) return 0;
    const t = Math.min(1, (az - f.z0) / (f.z1 - f.z0));
    return f.h * t * t * (3 - 2 * t); // smoothstep rise toward the tube wall
  }
  return 0;
}

// Pure terrain-height function for a world spec: y-up height at (x, z).
export function terrainHeightOf(spec) {
  const features = spec.terrain || [];
  return function terrainHeight(x, z) {
    let h = 0;
    for (const f of features) h += evalFeature(f, x, z);
    return h;
  };
}

// --- world specs ---------------------------------------------------------------

// Chapter 1 — NACZYNIA: a winding artery tube. Raised vessel walls at the z
// edges, a rolling floor, clot mounds, and two fork walls with wide gaps that
// split the run into north/south alcoves before it rejoins the main path.
const NACZYNIA = {
  id: "naczynia",
  name: "Naczynia",
  worldW: 2400,
  worldD: 560,
  terrain: [
    { t: "edge", z0: 190, z1: 270, h: 95 }, // the vessel tube walls
    { t: "wave", ax: 340, az: 260, amp: 9 },
    { t: "bump", x: 820, z: -120, rx: 150, rz: 110, h: 26 }, // clot mound
    { t: "bump", x: 1750, z: 130, rx: 170, rz: 120, h: 30 },
    { t: "bump", x: 450, z: 150, rx: 120, rz: 90, h: 18 },
  ],
  obstacles: [
    // Fork 1 (x ≈ 700): south + north wall segments, gap at z ∈ (-125, 30).
    { x: 700, z: -200, w: 44, d: 150, h: 80 },
    { x: 700, z: 120, w: 44, d: 180, h: 80 },
    // Fork 2 (x ≈ 1500): gap at z ∈ (-100, 110).
    { x: 1500, z: -160, w: 44, d: 120, h: 80 },
    { x: 1500, z: 190, w: 44, d: 160, h: 80 },
    // Clots (rocks) dotting the main path.
    { x: 1150, z: -60, w: 90, d: 90, h: 46 },
    { x: 2050, z: 80, w: 80, d: 80, h: 40 },
  ],
  spawn: { x: 120, z: 0 },
  checkpoints: [
    { x: 900, z: 60 },
    { x: 1750, z: -60 },
  ],
  leukocytes: [
    { x: 220, z: 20 }, // tutorial pickup near the spawn
    { x: 420, z: -30 },
    { x: 620, z: 10 },
    { x: 860, z: -40 },
    { x: 1080, z: 30 },
    { x: 1300, z: -20 },
    { x: 1560, z: 40 },
    { x: 1820, z: -30 },
    { x: 2080, z: 20 },
    { x: 760, z: -190 }, // south alcove cluster (fork 1)
    { x: 1560, z: 180 }, // north alcove cluster (fork 2)
    { x: 2140, z: -150 },
  ],
  powerups: [
    { type: "tarcza", x: 460, z: 120 },
    { type: "szczepionka", x: 1620, z: -170 },
  ],
  enemies: [
    { type: "small", x: 520, z: 80, patrol: [{ x: 380, z: 80 }, { x: 660, z: 80 }] },
    { type: "small", x: 1250, z: -90, patrol: [{ x: 1080, z: -90 }, { x: 1420, z: -90 }] },
    { type: "big", x: 1980, z: 40, patrol: [{ x: 1840, z: 40 }, { x: 2160, z: 40 }] },
  ],
  goal: { x: 2300, z: 0, r: 55 },
  gates: [
    { x: 140, z: 0, r: 60, label: "Wlot do tętnicy", kind: "entry" },
    { x: 2300, z: 0, r: 60, label: "Brama sercowa", kind: "exit" },
  ],
  zones: [
    { name: "Zastawka wlotowa", x: 220, z: 0, r: 200 },
    { name: "Kępy krzepów", x: 1050, z: 60, r: 260 },
    { name: "Rozwidlenie tętnicy", x: 1500, z: 0, r: 240 },
    { name: "Brama sercowa", x: 2250, z: 0, r: 180 },
  ],
};

// Chapter 2 — SERCE: heart chambers split by a septum. Two sunken chambers
// (basins) hang north/south of a central septum wall chain; the wall chain has
// two wide gaps (the forks) plus open ends, so every chamber connects. Valve
// mounds and papillary pillars give the chambers their character.
const SERCE = {
  id: "serce",
  name: "Serce",
  worldW: 2800,
  worldD: 640,
  terrain: [
    { t: "edge", z0: 250, z1: 310, h: 70 }, // chamber walls
    { t: "wave", ax: 300, az: 240, amp: 8 },
    { t: "bump", x: 750, z: -160, rx: 380, rz: 200, h: -34 }, // sunken chamber N
    { t: "bump", x: 2050, z: 160, rx: 380, rz: 200, h: -34 }, // sunken chamber S
    { t: "bump", x: 1400, z: -230, rx: 160, rz: 120, h: 34 }, // valve mound N
    { t: "bump", x: 1400, z: 230, rx: 160, rz: 120, h: 34 }, // valve mound S
  ],
  obstacles: [
    // Septum chain along z = 0 with two gaps (x ≈ 950 and x ≈ 1875) + open ends.
    { x: 500, z: 0, w: 560, d: 48, h: 85 },
    { x: 1400, z: 0, w: 560, d: 48, h: 85 },
    { x: 2350, z: 0, w: 560, d: 48, h: 85 },
    // Papillary muscles standing in the chambers (clear of the septum gaps and
    // the checkpoint respawn points).
    { x: 600, z: -100, w: 60, d: 60, h: 70 },
    { x: 1850, z: 180, w: 60, d: 60, h: 70 },
  ],
  spawn: { x: 150, z: -160 }, // north chamber side — the septum chain starts east of here
  checkpoints: [
    { x: 950, z: -140 },
    { x: 1850, z: 90 }, // clear of the papillary muscle footprint
  ],
  leukocytes: [
    { x: 260, z: 40 }, // tutorial pickup near the spawn
    { x: 600, z: -200 }, // north chamber cluster
    { x: 750, z: -240 },
    { x: 900, z: -190 },
    { x: 600, z: 180 }, // south chamber cluster
    { x: 780, z: 230 },
    { x: 950, z: 0 }, // over the first septum gap (risky route)
    { x: 1250, z: -60 },
    { x: 1500, z: 80 },
    { x: 1875, z: 0 }, // over the second septum gap
    { x: 2100, z: 220 },
    { x: 2300, z: -200 },
    { x: 2500, z: 120 },
    { x: 2620, z: -40 },
  ],
  powerups: [
    { type: "tarcza", x: 950, z: -230 },
    { type: "szczepionka", x: 1875, z: 230 },
  ],
  enemies: [
    { type: "small", x: 500, z: -180, patrol: [{ x: 360, z: -180 }, { x: 680, z: -180 }] },
    { type: "medium", x: 1400, z: -140, patrol: [{ x: 1200, z: -140 }, { x: 1620, z: -140 }] },
    { type: "big", x: 2300, z: 160, patrol: [{ x: 2120, z: 160 }, { x: 2520, z: 160 }] },
  ],
  goal: { x: 2680, z: 0, r: 55 },
  gates: [
    { x: 140, z: 0, r: 60, label: "Prdsień", kind: "entry" },
    { x: 2680, z: 0, r: 60, label: "Zastawka tętnicy", kind: "exit" },
  ],
  zones: [
    { name: "Prdsień", x: 300, z: 130, r: 220 },
    { name: "Komora lewa", x: 750, z: -180, r: 280 },
    { name: "Septum", x: 1400, z: 130, r: 260 },
    { name: "Komora prawa", x: 2050, z: 160, r: 280 },
    { name: "Zastawka tętnicy", x: 2650, z: 0, r: 180 },
  ],
};

// Chapter 3 — PŁUCA: the bronchial tree. A central trunk splits into two lobe
// corridors (north/south) around divider walls, past alveoli mound clusters and
// air basins, then rejoins for the final bronchus. The widest fork in the game.
const PLUCA = {
  id: "pluca", // the level id in levels.js is ASCII "pluca" (name stays "Płuca")
  name: "Płuca",
  worldW: 3200,
  worldD: 720,
  terrain: [
    { t: "edge", z0: 290, z1: 350, h: 80 }, // pleural walls
    { t: "wave", ax: 360, az: 280, amp: 10 },
    { t: "bump", x: 900, z: -220, rx: 140, rz: 110, h: 38 }, // alveoli clusters
    { t: "bump", x: 1150, z: -260, rx: 120, rz: 90, h: 30 },
    { t: "bump", x: 2300, z: 230, rx: 150, rz: 110, h: 40 },
    { t: "bump", x: 2550, z: 270, rx: 110, rz: 90, h: 28 },
    { t: "bump", x: 1600, z: -180, rx: 200, rz: 140, h: -26 }, // air basin N
    { t: "bump", x: 600, z: 200, rx: 180, rz: 130, h: -22 }, // air basin S
  ],
  obstacles: [
    // Bronchial dividers along z = 0: trunk → two lobes → rejoin. Gaps at
    // x ∈ (1400, 1800) plus the open trunk (x < 700) and rejoin (x > 2500).
    { x: 1050, z: 0, w: 700, d: 48, h: 85 },
    { x: 2150, z: 0, w: 700, d: 48, h: 85 },
    // Mucus plugs in the lobes.
    { x: 1600, z: -260, w: 80, d: 80, h: 44 },
    { x: 900, z: 240, w: 80, d: 80, h: 44 },
  ],
  spawn: { x: 120, z: 0 },
  checkpoints: [
    { x: 1450, z: -140 },
    { x: 2650, z: 180 },
  ],
  leukocytes: [
    { x: 350, z: 0 }, // tutorial pickup in the trunk
    { x: 550, z: -40 },
    { x: 900, z: -160 }, // left lobe trail
    { x: 1100, z: -220 },
    { x: 1300, z: -120 },
    { x: 1600, z: -280 },
    { x: 1750, z: -160 },
    { x: 900, z: 160 }, // right lobe trail
    { x: 1200, z: 240 },
    { x: 1900, z: 120 },
    { x: 2100, z: 260 },
    { x: 2350, z: 160 },
    { x: 2600, z: 280 },
    { x: 2750, z: -60 }, // rejoin stretch
    { x: 2950, z: 40 },
  ],
  powerups: [
    { type: "tarcza", x: 550, z: -220 },
    { type: "super_leukocyt", x: 1600, z: 280 },
    { type: "szczepionka", x: 2450, z: -240 },
  ],
  enemies: [
    { type: "small", x: 450, z: 120, patrol: [{ x: 300, z: 120 }, { x: 620, z: 120 }] },
    { type: "medium", x: 1100, z: -180, patrol: [{ x: 900, z: -180 }, { x: 1320, z: -180 }] },
    { type: "big", x: 2000, z: 200, patrol: [{ x: 1850, z: 200 }, { x: 2250, z: 200 }] },
    { type: "medium", x: 2800, z: -120, patrol: [{ x: 2650, z: -120 }, { x: 2980, z: -120 }] },
  ],
  goal: { x: 3080, z: 0, r: 55 },
  gates: [
    { x: 140, z: 0, r: 60, label: "Krtą", kind: "entry" },
    { x: 3080, z: 0, r: 60, label: "Ostateczny oskrzel", kind: "exit" },
  ],
  zones: [
    { name: "Krtą", x: 250, z: 0, r: 220 },
    { name: "Płat lewy", x: 1150, z: -200, r: 300 },
    { name: "Rozwidlenie oskrzeli", x: 1600, z: 0, r: 220 },
    { name: "Płat prawy", x: 2150, z: 200, r: 300 },
    { name: "Ostateczny oskrzel", x: 3000, z: 0, r: 180 },
  ],
};

// The three explorable worlds, keyed by chapter id (naczynia → serce → płuca).
export const WORLDS3D = {
  naczynia: NACZYNIA,
  serce: SERCE,
  pluca: PLUCA, // keyed by the level id (levels.js uses ASCII "pluca")
};

// World spec for a level id, or null when the level has no explorable world
// (the boss arena and any future flat board keep the classic adapter).
export function getWorldSpec(levelId) {
  return Object.prototype.hasOwnProperty.call(WORLDS3D, levelId) ? WORLDS3D[levelId] : null;
}

// --- world builder ---------------------------------------------------------------

/**
 * Build the 3D simulation world from a spec: box obstacles seated on the
 * terrain, every entity seated on the terrain (pickups hover above it), bounds
 * from the world footprint. Returns the same shape buildWorld3d's flat adapter
 * produces (obstacles/terrainHeight/leukocytes/powerups/checkpoints/goal/spawn/
 * bounds) plus gates/zones/enemySpawns/terrain for the renderer and tests.
 */
export function buildWorldFromSpec(spec) {
  const terrainHeight = terrainHeightOf(spec);
  const worldD = spec.worldD;

  const obstacles = (spec.obstacles || []).map((o) => {
    const th = terrainHeight(o.x, o.z);
    const minY = th - OBSTACLE_SINK;
    const maxY = th + o.h;
    return makeBoxObstacle(o.x, (minY + maxY) / 2, o.z, o.w / 2, (maxY - minY) / 2, o.d / 2);
  });

  const leukocytes = (spec.leukocytes || []).map((l) => ({
    x: l.x,
    y: terrainHeight(l.x, l.z) + LEUKOCYTE_HOVER,
    z: l.z,
  }));

  const powerups = (spec.powerups || []).map((p) => ({
    type: p.type,
    x: p.x,
    y: terrainHeight(p.x, p.z) + POWERUP_HOVER,
    z: p.z,
  }));

  const checkpoints = (spec.checkpoints || []).map((c) => ({
    x: c.x,
    y: terrainHeight(c.x, c.z),
    z: c.z,
  }));

  const goal = spec.goal
    ? {
        x: spec.goal.x,
        y: terrainHeight(spec.goal.x, spec.goal.z) + GOAL_LIFT,
        z: spec.goal.z,
        r: spec.goal.r || 55,
      }
    : null;

  const spawn = { x: spec.spawn.x, y: terrainHeight(spec.spawn.x, spec.spawn.z), z: spec.spawn.z };

  const bounds = {
    minX: PLAYER_RADIUS,
    maxX: spec.worldW - PLAYER_RADIUS,
    minZ: -worldD / 2 + PLAYER_RADIUS,
    maxZ: worldD / 2 - PLAYER_RADIUS,
  };

  return {
    id: spec.id,
    name: spec.name,
    obstacles,
    terrainHeight,
    leukocytes,
    powerups,
    checkpoints,
    goal,
    spawn,
    bounds,
    gates: spec.gates || [],
    zones: spec.zones || [],
    enemySpawns: spec.enemies || [],
    terrain: { worldW: spec.worldW, worldD, height: terrainHeight },
  };
}