// Levels (#7): three side-scrolling boards — naczynia → serce → płuca — with
// increasing difficulty, plus leukocyte collectibles, checkpoints and a goal.
// Pure data + pure helpers so everything is headless-testable (node --test).
//
// Coordinate system matches src/franek.js physics: +x right, +y DOWN.
// Platforms/goals/checkpoints are axis-aligned boxes {x, y, w, h}; leukocytes are
// points {x, y} collected within a radius. The world is larger than the screen;
// src/game.js scrolls a camera that follows Franek and clamps to the world bounds.

export const WORLD_H = 800; // design height every level is authored against
export const GROUND_Y = 720; // top surface of the ground platforms
export const LEUKOCYTE_R = 26; // collection radius around a leukocyte point
export const LEUKOCYTE_BASE_POINTS = 100; // points for the first link of a combo
export const MAX_COMBO = 5; // combo multiplier cap

// --- scoring / combo -------------------------------------------------------
// Combo = consecutive leukocytes collected without touching the ground. Landing
// breaks the chain (game.js calls breakCombo on the physics `landed` event), so
// chaining airborne pickups is rewarded. Deterministic — no wall-clock involved.

export function createScoreTracker() {
  return { score: 0, combo: 0, bestCombo: 0, collected: 0 };
}

// Register one leukocyte pickup; grows the combo (capped) and returns points earned.
// `multiplier` scales the award (super leukocyt ×2, see src/powerups.js); default 1.
export function collectPoints(tracker, multiplier = 1) {
  tracker.combo = Math.min(tracker.combo + 1, MAX_COMBO);
  tracker.bestCombo = Math.max(tracker.bestCombo, tracker.combo);
  const points = LEUKOCYTE_BASE_POINTS * tracker.combo * multiplier;
  tracker.score += points;
  tracker.collected += 1;
  return points;
}

// Landing breaks the airborne chain — reset the combo multiplier.
export function breakCombo(tracker) {
  tracker.combo = 0;
}

// --- geometry helpers ------------------------------------------------------

// Axis-aligned box overlap. a is centred (cx, cy, halfW, halfH); b is a box.
export function rectOverlap(cx, cy, hw, hh, b) {
  return cx - hw < b.x + b.w && cx + hw > b.x && cy - hh < b.y + b.h && cy + hh > b.y;
}

// Distance-squared between Franek's centre and a leukocyte point.
export function distSq(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

// True when Franek (centre cx/cy, half extents hw/hh) is within LEUKOCYTE_R of a point.
export function canCollect(cx, cy, hw, hh, leukocyte) {
  // Closest point on Franek's box to the leukocyte, then radius test.
  const nx = Math.max(cx - hw, Math.min(leukocyte.x, cx + hw));
  const ny = Math.max(cy - hh, Math.min(leukocyte.y, cy + hh));
  return distSq(nx, ny, leukocyte.x, leukocyte.y) <= LEUKOCYTE_R * LEUKOCYTE_R;
}

// --- level data ------------------------------------------------------------
// Each level: spawn, platforms (solid boxes), leukocytes (points), checkpoints
// (respawn zones) and a goal (exit zone). Difficulty rises via wider gaps
// (100 → 160 → 170 px, jump reach ≈ 218 px), narrower platforms (130 → 110 →
// 90 px), more verticality and more checkpoints/leukocytes.
// Leukocyte rows: y=670 walkable on the ground, platform.y-50 = small hop off a
// floating platform, y=620 = mid-air over a gap (collected during the jump).

const ground = (x, w) => ({ x, y: GROUND_Y, w, h: WORLD_H - GROUND_Y });

export const LEVELS = [
  {
    id: "naczynia",
    name: "Naczynia",
    worldW: 2400,
    spawn: { x: 120, y: GROUND_Y - 15 },
    platforms: [
      ground(0, 620),
      ground(720, 520),
      ground(1340, 520),
      ground(1960, 440),
      // gentle floating steps (rise 140 px from the ground)
      { x: 320, y: 580, w: 130, h: 22 },
      { x: 900, y: 580, w: 130, h: 22 },
      { x: 1500, y: 580, w: 130, h: 22 },
      { x: 2060, y: 580, w: 130, h: 22 },
    ],
    leukocytes: [
      { x: 180, y: 670 }, // tutorial pickup near the spawn
      { x: 385, y: 530 },
      { x: 965, y: 530 },
      { x: 1565, y: 530 },
      { x: 2125, y: 530 },
      { x: 670, y: 620 }, // over the first gaps
      { x: 1290, y: 620 },
      { x: 1910, y: 620 },
    ],
    checkpoints: [{ x: 1340, y: GROUND_Y - 90, w: 40, h: 90 }],
    goal: { x: 2320, y: GROUND_Y - 110, w: 60, h: 110 },
    // Tumours (#9): gentle intro — two small patrollers and one big slow tumour,
    // all clear of the spawn (x=120) and the goal. Patrols stay on ground segments.
    enemies: [
      { type: "small", x: 400, groundY: GROUND_Y, patrol: [220, 560] },
      { type: "small", x: 1000, groundY: GROUND_Y, patrol: [760, 1180] },
      { type: "big", x: 1600, groundY: GROUND_Y, patrol: [1380, 1820] },
    ],
    // Power-ups (#9): tarcza above the first floating step (a small jump detour).
    powerups: [{ type: "tarcza", x: 385, y: 460 }],
  },
  {
    id: "serce",
    name: "Serce",
    worldW: 2800,
    spawn: { x: 120, y: GROUND_Y - 15 },
    platforms: [
      ground(0, 480),
      ground(640, 380),
      ground(1180, 360),
      ground(1700, 380),
      ground(2240, 560),
      // floating steps + two-tier stairs (rise 140 then 120 px)
      { x: 260, y: 580, w: 110, h: 22 },
      { x: 430, y: 460, w: 110, h: 22 },
      { x: 760, y: 580, w: 110, h: 22 },
      { x: 920, y: 460, w: 110, h: 22 },
      { x: 1800, y: 580, w: 110, h: 22 },
      { x: 2400, y: 580, w: 110, h: 22 },
    ],
    leukocytes: [
      { x: 315, y: 530 },
      { x: 485, y: 410 }, // top of the first stair
      { x: 815, y: 530 },
      { x: 975, y: 410 }, // top of the second stair (over a gap — risky route)
      { x: 1350, y: 670 },
      { x: 1855, y: 530 },
      { x: 2455, y: 530 },
      { x: 560, y: 620 }, // over the gaps
      { x: 1100, y: 620 },
      { x: 1620, y: 620 },
      { x: 2160, y: 620 },
    ],
    checkpoints: [
      { x: 1180, y: GROUND_Y - 90, w: 40, h: 90 },
      { x: 2240, y: GROUND_Y - 90, w: 40, h: 90 },
    ],
    goal: { x: 2720, y: GROUND_Y - 110, w: 60, h: 110 },
    // Tumours (#9): a medium chaser joins the patrol; the big tumour guards the
    // last stretch before the goal.
    enemies: [
      { type: "small", x: 320, groundY: GROUND_Y, patrol: [200, 440] },
      { type: "medium", x: 850, groundY: GROUND_Y, patrol: [680, 980] },
      { type: "big", x: 1900, groundY: GROUND_Y, patrol: [1740, 2040] },
      { type: "medium", x: 2450, groundY: GROUND_Y, patrol: [2280, 2640] },
    ],
    // Power-ups (#9): tarcza over the risky second stair, szczepionka mid-level.
    powerups: [
      { type: "tarcza", x: 975, y: 340 },
      { type: "szczepionka", x: 1620, y: 560 },
    ],
  },
  {
    id: "pluca",
    name: "Płuca",
    worldW: 3200,
    spawn: { x: 120, y: GROUND_Y - 15 },
    platforms: [
      ground(0, 420),
      ground(590, 270),
      ground(1030, 270),
      ground(1470, 270),
      ground(1910, 270),
      ground(2350, 270),
      ground(2790, 410),
      // narrow staggered platforms — hardest routing, several hover over gaps
      { x: 200, y: 580, w: 90, h: 22 },
      { x: 340, y: 460, w: 90, h: 22 },
      { x: 700, y: 580, w: 90, h: 22 },
      { x: 890, y: 460, w: 90, h: 22 },
      { x: 1560, y: 580, w: 90, h: 22 },
      { x: 1700, y: 460, w: 90, h: 22 },
      { x: 2440, y: 580, w: 90, h: 22 },
      { x: 2580, y: 460, w: 90, h: 22 },
      { x: 2900, y: 580, w: 90, h: 22 },
    ],
    leukocytes: [
      { x: 245, y: 530 },
      { x: 385, y: 410 },
      { x: 745, y: 530 },
      { x: 935, y: 410 },
      { x: 1150, y: 670 },
      { x: 1605, y: 530 },
      { x: 1745, y: 410 },
      { x: 2050, y: 670 },
      { x: 2485, y: 530 },
      { x: 2625, y: 410 },
      { x: 2945, y: 530 },
      { x: 505, y: 620 }, // over the gaps
      { x: 945, y: 620 },
      { x: 1385, y: 620 },
      { x: 1825, y: 620 },
      { x: 2265, y: 620 },
      { x: 2705, y: 620 },
    ],
    checkpoints: [
      { x: 1030, y: GROUND_Y - 90, w: 40, h: 90 },
      { x: 1910, y: GROUND_Y - 90, w: 40, h: 90 },
      { x: 2790, y: GROUND_Y - 90, w: 40, h: 90 },
    ],
    goal: { x: 3120, y: GROUND_Y - 110, w: 60, h: 110 },
    // Tumours (#9): the hardest board — six tumours alternating patrol/chase,
    // every patrol clear of the spawn (x=120).
    enemies: [
      { type: "small", x: 300, groundY: GROUND_Y, patrol: [180, 390] },
      { type: "medium", x: 720, groundY: GROUND_Y, patrol: [620, 830] },
      { type: "big", x: 1150, groundY: GROUND_Y, patrol: [1060, 1270] },
      { type: "medium", x: 1600, groundY: GROUND_Y, patrol: [1500, 1710] },
      { type: "big", x: 2050, groundY: GROUND_Y, patrol: [1940, 2150] },
      { type: "medium", x: 2950, groundY: GROUND_Y, patrol: [2820, 3160] },
    ],
    // Power-ups (#9): one of each kind, each a jump detour off a stair top.
    powerups: [
      { type: "tarcza", x: 385, y: 350 },
      { type: "super_leukocyt", x: 935, y: 340 },
      { type: "szczepionka", x: 1745, y: 340 },
    ],
  },
];

export function getLevel(index) {
  return LEVELS[index] || null;
}

export function levelCount() {
  return LEVELS.length;
}

// Index of the next level, or null when the current one is the last.
export function nextLevelIndex(index) {
  return index + 1 < LEVELS.length ? index + 1 : null;
}

export function isLastLevel(index) {
  return index >= LEVELS.length - 1;
}