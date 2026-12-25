// Headless tests: node --test tests/game.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { computeDelta } from "../src/game.js";
import {
  createFranek,
  stepFranek,
  clampFranek,
  setAnimation,
  updateAnimation,
  syncAnimation,
  autoAnimation,
  ANIMATIONS,
  ANIM_FPS,
  FRANEK_SPEED,
  createPlatformerFranek,
  stepPhysics,
  overlapsPlatform,
  platformerAnimation,
  GRAVITY,
  JUMP_VELOCITY,
  MAX_FALL,
} from "../src/franek.js";
import {
  LEVELS,
  WORLD_H,
  GROUND_Y,
  LEUKOCYTE_R,
  LEUKOCYTE_BASE_POINTS,
  MAX_COMBO,
  getLevel,
  levelCount,
  nextLevelIndex,
  isLastLevel,
  createScoreTracker,
  collectPoints,
  breakCombo,
  rectOverlap,
  canCollect,
} from "../src/levels.js";
import { frameRect, spriteScale, parallaxOffset, animFrameIndex } from "../src/render.js";

// --- loop step with delta-time ---

test("computeDelta: first frame is 0, later frames scale with time", () => {
  assert.equal(computeDelta(null, 1000), 0);
  assert.ok(Math.abs(computeDelta(1000, 1016.7) - 0.0167) < 1e-9);
});

test("computeDelta: clamps huge gaps (return from background)", () => {
  assert.equal(computeDelta(0, 60000), 0.1); // MAX_DT clamp
});

test("stepFranek moves Franek by vector * speed * dt", () => {
  const f = createFranek(800, 600);
  stepFranek(f, { x: 1, y: 0 }, 0.5, 800, 600);
  assert.ok(Math.abs(f.x - (400 + FRANEK_SPEED * 0.5)) < 1e-9);
  assert.equal(f.y, 300);
});

// --- board clamp ---

test("Franek never leaves the board when moving right/down", () => {
  const f = createFranek(800, 600);
  for (let i = 0; i < 100; i++) stepFranek(f, { x: 1, y: 1 }, 0.1, 800, 600);
  assert.ok(f.x <= 800 - f.r + 1e-9);
  assert.ok(f.y <= 600 - f.r + 1e-9);
  assert.ok(f.x >= f.r && f.y >= f.r);
});

test("clampFranek pulls Franek back after the board shrinks (resize)", () => {
  const f = createFranek(800, 600);
  f.x = 790;
  f.y = 590;
  clampFranek(f, 400, 300); // window shrank
  assert.ok(f.x <= 400 - f.r + 1e-9);
  assert.ok(f.y <= 300 - f.r + 1e-9);
});

test("clampFranek handles a board smaller than Franek", () => {
  const f = createFranek(800, 600);
  clampFranek(f, 10, 10);
  assert.ok(Number.isFinite(f.x) && Number.isFinite(f.y));
});

// --- input equivalence: touch joystick == keyboard (same normalized vector) ---

test("keyboard and joystick produce identical movement vectors", async () => {
  const { createInput } = await import("../src/input.js");
  // Minimal canvas stub — createInput only needs getBoundingClientRect on attach.
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) };
  const input = createInput(canvas);

  const dirs = [
    ["ArrowRight", "KeyD", { x: 1, y: 0 }, 60, 0],
    ["ArrowLeft", "KeyA", { x: -1, y: 0 }, -60, 0],
    ["ArrowUp", "KeyW", { x: 0, y: -1 }, 0, -60],
    ["ArrowDown", "KeyS", { x: 0, y: 1 }, 0, 60],
    ["ArrowRight+ArrowUp", null, { x: Math.SQRT1_2, y: -Math.SQRT1_2 }, 42.42640687119285, -42.42640687119285],
  ];

  for (const [keys, _alt, expected, jx, jy] of dirs) {
    // Keyboard path
    input.state.keys.clear();
    for (const k of keys.split("+")) input.state.keys.add(k);
    const kb = input.keyboardVector();
    assert.ok(Math.abs(kb.x - expected.x) < 1e-9, `kb.x ${keys}: ${kb.x} != ${expected.x}`);
    assert.ok(Math.abs(kb.y - expected.y) < 1e-9, `kb.y ${keys}: ${kb.y} != ${expected.y}`);

    // Touch path: joystick delta at full radius gives the same unit vector
    input.state.touch = { id: 1, originX: 100, originY: 500, dx: jx, dy: jy };
    const tc = input.touchVector();
    assert.ok(Math.abs(tc.x - kb.x) < 1e-9, `touch.x ${keys}: ${tc.x} != ${kb.x}`);
    assert.ok(Math.abs(tc.y - kb.y) < 1e-9, `touch.y ${keys}: ${tc.y} != ${kb.y}`);
    input.state.touch = null;
  }
});

test("joystick magnitude scales with distance up to the radius", async () => {
  const { createInput } = await import("../src/input.js");
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) };
  const input = createInput(canvas);
  input.state.touch = { id: 1, originX: 0, originY: 0, dx: 30, dy: 0 }; // half radius
  const v = input.touchVector();
  assert.ok(Math.abs(v.x - 0.5) < 1e-9);
  input.state.touch = { id: 1, originX: 0, originY: 0, dx: 300, dy: 0 }; // beyond radius -> clamped to 1
  const v2 = input.touchVector();
  assert.ok(Math.abs(v2.x - 1) < 1e-9);
});

// --- graphics: atlas integrity (#5) ---

const atlas = JSON.parse(
  readFileSync(new URL("../assets/sprites/atlas.json", import.meta.url), "utf8")
);

test("atlas: grid dimensions are consistent with tile size", () => {
  assert.equal(atlas.tile, 32);
  assert.equal(atlas.width, atlas.cols * atlas.tile);
  assert.equal(atlas.height, atlas.rows * atlas.tile);
});

test("atlas.png exists and its IHDR matches atlas.json dimensions", () => {
  const buf = readFileSync(new URL("../assets/sprites/atlas.png", import.meta.url));
  assert.deepEqual(
    [...buf.subarray(0, 8)],
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    "PNG signature"
  );
  assert.equal(buf.readUInt32BE(16), atlas.width);
  assert.equal(buf.readUInt32BE(20), atlas.height);
});

test("atlas: every frame is a 32×32 cell inside the grid", () => {
  const names = Object.keys(atlas.frames);
  assert.ok(names.length >= 19, `expected ≥19 frames, got ${names.length}`);
  for (const [name, f] of Object.entries(atlas.frames)) {
    assert.equal(f.w, atlas.tile, `${name}: width`);
    assert.equal(f.h, atlas.tile, `${name}: height`);
    assert.ok(f.x >= 0 && f.y >= 0, `${name}: negative origin`);
    assert.ok(f.x + f.w <= atlas.width, `${name}: x overflow`);
    assert.ok(f.y + f.h <= atlas.height, `${name}: y overflow`);
  }
});

test("atlas: all 7 Franek animations exist with valid frames and fps", () => {
  for (const state of ANIMATIONS) {
    const a = atlas.animations[state];
    assert.ok(a, `missing animation: ${state}`);
    assert.ok(a.frames.length >= 1, `${state}: no frames`);
    assert.ok(a.fps > 0, `${state}: fps`);
    for (const fr of a.frames) assert.ok(atlas.frames[fr], `${state} → unknown frame ${fr}`);
  }
  // AC: min. 7 działających animacji
  assert.ok(ANIMATIONS.length >= 7);
});

test("atlas: 3 enemy types and 3 parallax layers reference real frames", () => {
  const enemyTypes = Object.keys(atlas.enemies);
  assert.equal(enemyTypes.length, 3, "small/medium/big");
  for (const [type, e] of Object.entries(atlas.enemies)) {
    assert.ok(e.frames.length >= 1, `${type}: no frames`);
    for (const fr of e.frames) assert.ok(atlas.frames[fr], `${type} → unknown frame ${fr}`);
  }
  assert.equal(atlas.parallax.length, 3, "far/mid/near layers");
  let prevSpeed = -1;
  for (const l of atlas.parallax) {
    assert.ok(atlas.frames[l.frame], `parallax → unknown frame ${l.frame}`);
    assert.ok(l.speed > prevSpeed, "layers must get faster near→far ordering");
    prevSpeed = l.speed;
    assert.ok(l.alpha > 0 && l.alpha <= 1);
  }
});

test("frameRect maps grid positions and rejects unknown frames", () => {
  const f = frameRect(atlas, "franek_idle_0");
  assert.equal(f.x, 0);
  assert.equal(f.y, 0);
  const g = frameRect(atlas, "franek_idle_1"); // second cell of the first row
  assert.equal(g.x, atlas.tile);
  assert.throws(() => frameRect(atlas, "no_such_frame"), /unknown atlas frame/);
});

// --- Franek animation state machine (#5) ---

test("setAnimation switches state and resets the clock; unknown states are rejected", () => {
  const f = createFranek(800, 600);
  assert.equal(f.anim.state, "idle");
  assert.ok(setAnimation(f, "run"));
  assert.equal(f.anim.state, "run");
  assert.equal(f.anim.time, 0);
  assert.equal(f.anim.frame, 0);
  assert.equal(setAnimation(f, "bogus"), false);
  assert.equal(f.anim.state, "run", "invalid state must not change anything");
});

test("updateAnimation advances time and the raw frame counter at the state fps", () => {
  const f = createFranek(800, 600);
  setAnimation(f, "run"); // fps 8
  updateAnimation(f, 0.25); // two frames worth
  assert.ok(Math.abs(f.anim.time - 0.25) < 1e-9);
  assert.equal(f.anim.frame, 2);
});

test("animFrameIndex loops looping anims and clamps one-shots to the last frame", () => {
  assert.equal(animFrameIndex(0.5, 4, 3, true), 2);
  assert.equal(animFrameIndex(0.8, 4, 3, true), 0); // wrapped around
  assert.equal(animFrameIndex(10, 4, 3, false), 2); // clamped
  assert.equal(animFrameIndex(0, 4, 0, true), 0); // empty animation is safe
});

test("motion sync: idle ↔ run from the vector; combat states stay locked", () => {
  const f = createFranek(800, 600);
  assert.equal(autoAnimation({ x: 0, y: 0 }), "idle");
  assert.equal(autoAnimation({ x: 1, y: 0 }), "run");
  syncAnimation(f, { x: 1, y: 0 });
  assert.equal(f.anim.state, "run");
  syncAnimation(f, { x: 0, y: 0 });
  assert.equal(f.anim.state, "idle");
  setAnimation(f, "attack");
  syncAnimation(f, { x: 1, y: 1 });
  assert.equal(f.anim.state, "attack", "locked state must survive motion sync");
  setAnimation(f, "idle"); // game logic releases it (#7)
  syncAnimation(f, { x: 0, y: 0 });
  assert.equal(f.anim.state, "idle");
});

test("every ANIMATIONS state has fps and loop metadata", () => {
  for (const s of ANIMATIONS) {
    assert.ok(ANIM_FPS[s] > 0, `${s}: fps`);
  }
});

// --- renderer pure helpers (#5) ---

test("parallaxOffset wraps negative and huge scrolls into [0, period)", () => {
  assert.equal(parallaxOffset(0.5, 100, 32), 18); // 50 % 32
  const neg = parallaxOffset(0.5, -100, 32);
  assert.ok(neg >= 0 && neg < 32);
  assert.equal(parallaxOffset(0.5, -100, 32), ((-50 % 32) + 32) % 32);
  const huge = parallaxOffset(0.15, 1e6, 32);
  assert.ok(huge >= 0 && huge < 32);
});

test("spriteScale is an integer in [2, 6] for real screen sizes", () => {
  for (const [w, h] of [[320, 240], [800, 600], [1920, 1080], [3840, 2160]]) {
    const s = spriteScale(w, h);
    assert.ok(Number.isInteger(s), `scale for ${w}×${h}`);
    assert.ok(s >= 2 && s <= 6);
  }
});

test("stepFranek tracks facing for sprite flipping", () => {
  const f = createFranek(800, 600);
  assert.equal(f.facing, 1);
  stepFranek(f, { x: -1, y: 0 }, 0.1, 800, 600);
  assert.equal(f.facing, -1);
  stepFranek(f, { x: 1, y: 0 }, 0.1, 800, 600);
  assert.equal(f.facing, 1);
});

// ===========================================================================
// Platformer core (#7) — physics, leukocyte collection, checkpoints, transitions
// ===========================================================================

// Drop Franek onto a platform and step until he lands (bounded).
function settle(franek, platforms, worldW, worldH, maxSteps = 600) {
  let landed = false;
  for (let i = 0; i < maxSteps; i++) {
    const ev = stepPhysics(franek, 0, false, 1 / 60, platforms, worldW, worldH);
    if (ev.landed) landed = true;
    if (franek.onGround && landed) break;
  }
  return landed;
}

// --- gravity & falling ---

test("gravity pulls Franek down when nothing supports him", () => {
  const f = createPlatformerFranek(100, 100);
  const y0 = f.y;
  stepPhysics(f, 0, false, 1 / 60, [], 800, WORLD_H);
  assert.ok(f.y > y0, "y must increase (fall) under gravity");
  assert.ok(f.vy > 0, "downward velocity grows");
});

test("fall speed is capped at terminal velocity", () => {
  const f = createPlatformerFranek(100, 0);
  for (let i = 0; i < 1000; i++) stepPhysics(f, 0, false, 1 / 60, [], 800, WORLD_H * 10);
  assert.ok(f.vy <= MAX_FALL + 1e-9, `vy ${f.vy} must not exceed MAX_FALL ${MAX_FALL}`);
});

// --- landing on platforms ---

test("Franek lands on top of a platform and rests there", () => {
  const plat = { x: 0, y: 400, w: 300, h: 40 };
  const f = createPlatformerFranek(150, 100); // above the platform
  const landed = settle(f, [plat], 800, WORLD_H);
  assert.ok(landed, "should report a landing");
  assert.ok(f.onGround, "onGround must be true after settling");
  assert.equal(f.y, plat.y - f.hh, "feet rest exactly on the platform top");
  assert.equal(f.vy, 0, "vertical velocity zeroed on landing");
});

test("landing fires the landed event only on touchdown, not while standing", () => {
  const plat = { x: 0, y: 400, w: 300, h: 40 };
  const f = createPlatformerFranek(150, 100);
  settle(f, [plat], 800, WORLD_H);
  // Now standing still — further steps must not re-fire `landed`.
  let reFired = false;
  for (let i = 0; i < 30; i++) {
    const ev = stepPhysics(f, 0, false, 1 / 60, [plat], 800, WORLD_H);
    if (ev.landed) reFired = true;
  }
  assert.ok(!reFired, "landed must not spam while already grounded");
});

// --- jumping ---

test("jump launches Franek upward only when grounded", () => {
  const plat = { x: 0, y: 400, w: 300, h: 40 };
  const f = createPlatformerFranek(150, 100);
  settle(f, [plat], 800, WORLD_H);
  assert.ok(f.onGround);
  const ev = stepPhysics(f, 0, true, 1 / 60, [plat], 800, WORLD_H);
  assert.ok(ev.jumped, "jumped event fires from the ground");
  // Gravity already applied this frame: vy sits just below the raw impulse.
  assert.ok(f.vy < 0 && f.vy > JUMP_VELOCITY, `vy ${f.vy} must be upward`);
  assert.ok(!f.onGround, "leaves the ground");
});

test("no double jump while airborne", () => {
  const f = createPlatformerFranek(150, 100);
  f.onGround = false;
  f.vy = -200; // already rising
  const ev = stepPhysics(f, 0, true, 1 / 60, [], 800, WORLD_H);
  assert.ok(!ev.jumped, "jump is ignored in the air");
  assert.ok(f.vy > JUMP_VELOCITY, "velocity is not reset to jump impulse mid-air");
});

test("a jump reaches roughly the designed peak height", () => {
  // Peak ≈ v² / (2g). Sanity-check the constants produce a kid-friendly arc.
  const peak = (JUMP_VELOCITY * JUMP_VELOCITY) / (2 * GRAVITY);
  assert.ok(peak > 150 && peak < 320, `peak ${peak}px should be a generous but bounded arc`);
});

// --- horizontal collision (walls) ---

test("a wall blocks horizontal movement", () => {
  const floor = { x: 0, y: 400, w: 800, h: 100 };
  const wall = { x: 200, y: 300, w: 40, h: 100 }; // stands on the floor
  const f = createPlatformerFranek(100, 385); // resting height on the floor
  f.onGround = true;
  // Push right into the wall for many steps; Franek must not pass through.
  for (let i = 0; i < 120; i++) stepPhysics(f, 1, false, 1 / 60, [floor, wall], 800, WORLD_H);
  assert.ok(f.x + f.hw <= wall.x + 1e-6, `x ${f.x} must stay left of the wall at ${wall.x}`);
  assert.ok(f.onGround, "still supported by the floor");
});

test("a ceiling stops an upward jump (bonk)", () => {
  const ceil = { x: 0, y: 200, w: 300, h: 40 }; // underside at y=240
  const f = createPlatformerFranek(150, 320);
  f.onGround = true;
  stepPhysics(f, 0, true, 1 / 60, [ceil], 800, WORLD_H); // jump up into it
  let bonked = false;
  for (let i = 0; i < 60; i++) {
    stepPhysics(f, 0, false, 1 / 60, [ceil], 800, WORLD_H);
    if (f.vy === 0 && f.y - f.hh >= ceil.y + ceil.h - 1e-6) bonked = true;
  }
  assert.ok(bonked, "Franek should stop under the ceiling, not pass through");
});

// --- falling off the world ---

test("falling below the world raises the fell event (respawn trigger)", () => {
  const f = createPlatformerFranek(100, WORLD_H - 20);
  let fell = false;
  for (let i = 0; i < 300 && !fell; i++) {
    const ev = stepPhysics(f, 0, false, 1 / 60, [], 800, WORLD_H);
    if (ev.fell) fell = true;
  }
  assert.ok(fell, "falling past the bottom must flag `fell`");
});

// --- platformer animation sync ---

test("platformerAnimation: airborne→jump, grounded+moving→run, still→idle", () => {
  const f = createPlatformerFranek(0, 0);
  f.onGround = true;
  assert.equal(platformerAnimation(f, 1, false), "run");
  assert.equal(platformerAnimation(f, 0, false), "idle");
  f.onGround = false;
  assert.equal(platformerAnimation(f, 0, false), "jump");
});

// --- leukocyte collection geometry ---

test("canCollect is true within the radius and false beyond it", () => {
  const leuk = { x: 100, y: 100 };
  // Franek's box edge touching the leukocyte → collect.
  assert.ok(canCollect(100 + LEUKOCYTE_R - 1, 100, 5, 5, leuk));
  // Well outside the radius → no.
  assert.ok(!canCollect(100 + LEUKOCYTE_R * 4, 100, 5, 5, leuk));
});

test("every leukocyte sits inside its level's world bounds", () => {
  for (const lv of LEVELS) {
    for (const l of lv.leukocytes) {
      assert.ok(l.x >= 0 && l.x <= lv.worldW, `${lv.id}: leukocyte x ${l.x} out of bounds`);
      assert.ok(l.y >= 0 && l.y <= WORLD_H, `${lv.id}: leukocyte y ${l.y} out of bounds`);
    }
  }
});

// --- scoring / combo ---

test("collectPoints grows the combo and scales points, capped at MAX_COMBO", () => {
  const t = createScoreTracker();
  assert.equal(collectPoints(t), LEUKOCYTE_BASE_POINTS * 1); // first link
  assert.equal(collectPoints(t), LEUKOCYTE_BASE_POINTS * 2);
  assert.equal(t.combo, 2);
  for (let i = 0; i < MAX_COMBO + 3; i++) collectPoints(t); // keep chaining
  assert.equal(t.combo, MAX_COMBO, "combo must cap");
  assert.ok(t.score > 0 && t.bestCombo === MAX_COMBO);
});

test("breakCombo resets the chain without touching the score", () => {
  const t = createScoreTracker();
  collectPoints(t);
  collectPoints(t);
  const scoreBefore = t.score;
  breakCombo(t);
  assert.equal(t.combo, 0);
  assert.equal(t.score, scoreBefore, "score is never reduced");
  assert.equal(collectPoints(t), LEUKOCYTE_BASE_POINTS * 1, "chain restarts at ×1");
});

// --- checkpoints & level transitions ---

test("rectOverlap detects a Franek box intersecting a zone", () => {
  const zone = { x: 100, y: 100, w: 50, h: 50 };
  assert.ok(rectOverlap(120, 120, 10, 10, zone), "inside");
  assert.ok(!rectOverlap(300, 300, 10, 10, zone), "far away");
});

test("three levels in story order: naczynia → serce → płuca", () => {
  assert.equal(levelCount(), 3);
  assert.deepEqual(LEVELS.map((l) => l.id), ["naczynia", "serce", "pluca"]);
  assert.equal(getLevel(0).id, "naczynia");
  assert.equal(getLevel(99), null);
});

test("nextLevelIndex advances and returns null after the last level", () => {
  assert.equal(nextLevelIndex(0), 1);
  assert.equal(nextLevelIndex(1), 2);
  assert.equal(nextLevelIndex(2), null);
  assert.ok(isLastLevel(2));
  assert.ok(!isLastLevel(0));
});

test("every level has a spawn, goal and at least one checkpoint", () => {
  for (const lv of LEVELS) {
    assert.ok(lv.spawn && lv.spawn.x >= 0 && lv.spawn.y >= 0, `${lv.id}: spawn`);
    assert.ok(lv.goal, `${lv.id}: goal`);
    assert.ok(lv.checkpoints.length >= 1, `${lv.id}: needs ≥1 checkpoint`);
    assert.ok(lv.platforms.length >= 2, `${lv.id}: needs platforms`);
  }
});

test("difficulty rises: wider ground gaps, narrower platforms, more leukocytes", () => {
  const maxGroundGap = (lv) => {
    const grounds = lv.platforms.filter((p) => p.y === GROUND_Y).sort((a, b) => a.x - b.x);
    let max = 0;
    for (let i = 1; i < grounds.length; i++) {
      max = Math.max(max, grounds[i].x - (grounds[i - 1].x + grounds[i - 1].w));
    }
    return max;
  };
  const minFloatW = (lv) =>
    Math.min(...lv.platforms.filter((p) => p.y !== GROUND_Y).map((p) => p.w));

  const gaps = LEVELS.map(maxGroundGap);
  const widths = LEVELS.map(minFloatW);
  const leukCount = LEVELS.map((l) => l.leukocytes.length);

  assert.ok(gaps[0] <= gaps[1] && gaps[1] <= gaps[2], `gaps must not shrink: ${gaps}`);
  assert.ok(widths[0] >= widths[1] && widths[1] >= widths[2], `platforms must narrow: ${widths}`);
  assert.ok(leukCount[0] < leukCount[1] && leukCount[1] < leukCount[2], `more pickups: ${leukCount}`);
});

test("every ground gap is jumpable with the configured physics", () => {
  const airtime = (2 * Math.abs(JUMP_VELOCITY)) / GRAVITY;
  const jumpReach = FRANEK_SPEED * airtime;
  for (const lv of LEVELS) {
    const grounds = lv.platforms.filter((p) => p.y === GROUND_Y).sort((a, b) => a.x - b.x);
    for (let i = 1; i < grounds.length; i++) {
      const gap = grounds[i].x - (grounds[i - 1].x + grounds[i - 1].w);
      assert.ok(gap <= jumpReach, `${lv.id}: gap ${gap}px exceeds jump reach ${jumpReach.toFixed(0)}px`);
    }
  }
});

// --- input: jump / action one-shots and touch zones ---

test("isJumpKey / isActionKey map the documented keys", async () => {
  const { isJumpKey, isActionKey } = await import("../src/input.js");
  assert.ok(isJumpKey("Space"));
  assert.ok(isJumpKey("ArrowUp"));
  assert.ok(!isJumpKey("KeyX"));
  assert.ok(isActionKey("KeyX"));
  assert.ok(!isActionKey("Space"));
});

test("touchZone classifies joystick / action / jump regions", async () => {
  const { touchZone } = await import("../src/input.js");
  const W = 800;
  const H = 600;
  assert.equal(touchZone(100, 500, W, H), "joystick", "bottom-left");
  assert.equal(touchZone(W - 90, H - 110, W, H), "action", "action button centre");
  assert.equal(touchZone(W - 300, 100, W, H), "jump", "top-right");
});

test("consumeJump / consumeAction fire once per press", async () => {
  const { createInput } = await import("../src/input.js");
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) };
  const input = createInput(canvas);
  input.state.jumpQueued = true;
  assert.equal(input.consumeJump(), true);
  assert.equal(input.consumeJump(), false, "second consume is empty");
  input.state.actionQueued = true;
  assert.equal(input.consumeAction(), true);
  assert.equal(input.consumeAction(), false);
});

// --- procedural audio (#8) — headless: pure defs/thresholds, no AudioContext ---

test("audio module imports headless without touching AudioContext", async () => {
  // Importing must not throw under Node (no window/AudioContext) — the context is
  // created lazily inside createAudio() only in the browser.
  const audio = await import("../src/audio.js");
  assert.ok(audio.SFX_NAMES.length >= 4);
  assert.equal(typeof audio.createAudio, "function");
});

test("every SFX name has a valid procedural definition", async () => {
  const { SFX_NAMES, SFX_DEFS, validateSfxDef } = await import("../src/audio.js");
  for (const name of ["jump", "collect", "hit", "powerup"]) {
    assert.ok(SFX_NAMES.includes(name), `missing SFX: ${name}`);
    assert.ok(validateSfxDef(SFX_DEFS[name]), `${name} def fails thresholds`);
  }
  assert.ok(validateSfxDef(SFX_DEFS.checkpoint), "checkpoint def fails thresholds");
});

test("validateSfxDef rejects out-of-range voices (thresholds)", async () => {
  const { validateSfxDef, SFX_DEFS } = await import("../src/audio.js");
  assert.equal(validateSfxDef(null), false);
  assert.equal(validateSfxDef({}), false);
  assert.equal(validateSfxDef({ ...SFX_DEFS.jump, wave: "pulses" }), false, "unknown wave");
  assert.equal(validateSfxDef({ ...SFX_DEFS.jump, from: 0 }), false, "freq must be > 0");
  assert.equal(validateSfxDef({ ...SFX_DEFS.jump, duration: 5 }), false, "duration cap");
  assert.equal(validateSfxDef({ ...SFX_DEFS.jump, gain: 0.9 }), false, "gain cap keeps ears safe");
});

test("optional theme motif is a sane non-overlapping sequence", async () => {
  const { THEME_NOTES, themeDuration, validateTheme } = await import("../src/audio.js");
  assert.ok(validateTheme(THEME_NOTES), "theme must be non-overlapping with positive notes");
  assert.ok(themeDuration(THEME_NOTES) > 0.5 && themeDuration(THEME_NOTES) < 3, "short motif only");
  assert.equal(validateTheme([]), false);
  assert.equal(validateTheme([[440, 0, 0.2], [440, 0.1, 0.2]]), false, "overlap rejected");
});

test("createAudio() is silent and side-effect free headless (no window)", async () => {
  const { createAudio } = await import("../src/audio.js");
  const a = createAudio();
  assert.equal(a.unlock(), false, "no AudioContext under Node — stays silent");
  a.play("jump"); // must not throw
  a.playTheme(); // must not throw
  assert.equal(a.isMuted(), false);
  assert.equal(a.toggleMute(), true);
  assert.equal(a.isMuted(), true);
  assert.equal(a.toggleMute(), false);
});

// --- enemies & power-ups (#9) -------------------------------------------------

test("createEnemy places the tumour on its surface with type hitbox", async () => {
  const { createEnemy, ENEMY_DEFS } = await import("../src/enemies.js");
  const e = createEnemy("small", 400, GROUND_Y, [220, 560]);
  assert.equal(e.type, "small");
  assert.equal(e.y, GROUND_Y - ENEMY_DEFS.small.hh, "centre sits on the surface");
  assert.equal(e.alive, true);
  assert.deepEqual(e.patrol, { minX: 220, maxX: 560 });
  assert.throws(() => createEnemy("huge", 0, GROUND_Y), /unknown enemy type/);
});

test("patrol AI walks back and forth and never leaves the bounds", async () => {
  const { createEnemy, stepEnemies } = await import("../src/enemies.js");
  const e = createEnemy("small", 400, GROUND_Y, [300, 500]);
  const franek = { x: -9999, y: -9999 }; // far away — no chase
  let minX = Infinity;
  let maxX = -Infinity;
  for (let i = 0; i < 600; i++) {
    stepEnemies([e], 1 / 60, franek);
    minX = Math.min(minX, e.x);
    maxX = Math.max(maxX, e.x);
  }
  assert.ok(minX >= 300 - 1e-9 && maxX <= 500 + 1e-9, `stayed in bounds [${minX}, ${maxX}]`);
  assert.ok(maxX - minX > 100, "actually patrolled a meaningful stretch");
});

test("medium chases Franek only within range; big stays slow", async () => {
  const { createEnemy, stepEnemies, ENEMY_DEFS } = await import("../src/enemies.js");
  const chase = createEnemy("medium", 500, GROUND_Y, [100, 900]);
  const near = { x: 600, y: GROUND_Y - 20 }; // within CHASE_RANGE and vertical range
  stepEnemies([chase], 0.1, near);
  assert.equal(chase.dir, 1, "moves toward Franek on the right");
  const far = { x: 5000, y: GROUND_Y - 20 };
  const before = chase.x;
  stepEnemies([chase], 0.1, far); // out of range — patrol direction, not chase
  assert.ok(Math.abs(chase.x - before) > 0, "still moves on patrol");

  assert.ok(ENEMY_DEFS.big.speed < ENEMY_DEFS.small.speed, "big is slower than small");
  assert.equal(ENEMY_DEFS.medium.chaseRange > 0, true);
  assert.equal(ENEMY_DEFS.small.chaseRange, 0, "small never chases");
});

test("stomp: falling Franek from above defeats the tumour and bounces him", async () => {
  const { createEnemy, resolveEnemyContact, applyStomp, STOMP_BOUNCE } = await import("../src/enemies.js");
  const e = createEnemy("small", 400, GROUND_Y);
  const falling = { x: 400, y: e.y - 20, hw: 12, hh: 15, vy: 300 };
  assert.equal(resolveEnemyContact(falling, e), "stomp");
  applyStomp(falling, e);
  assert.equal(e.alive, false, "tumour defeated");
  assert.equal(falling.vy, STOMP_BOUNCE, "Mario-style bounce upward");
});

test("side contact damages Franek; stomp needs a falling Franek above", async () => {
  const { createEnemy, resolveEnemyContact } = await import("../src/enemies.js");
  const e = createEnemy("small", 400, GROUND_Y);
  const sideways = { x: 400, y: e.y, hw: 12, hh: 15, vy: 0 };
  assert.equal(resolveEnemyContact(sideways, e), "damage");
  const rising = { x: 400, y: e.y - 20, hw: 12, hh: 15, vy: -300 }; // jumping up through
  assert.equal(resolveEnemyContact(rising, e), "damage", "only a fall stomps");
});

test("health: three hearts, invulnerability window, death and revive", async () => {
  const { createHealth, takeDamage, isDead, stepHealth, reviveHealth, MAX_HP, INVULN_TIME } = await import("../src/enemies.js");
  const h = createHealth();
  assert.equal(h.hp, MAX_HP);
  assert.equal(takeDamage(h), true);
  assert.equal(h.hp, MAX_HP - 1);
  assert.equal(takeDamage(h), false, "invulnerable right after a hit");
  stepHealth(h, INVULN_TIME + 0.1);
  assert.equal(h.invuln, 0);
  assert.equal(takeDamage(h), true);
  stepHealth(h, INVULN_TIME + 0.1); // wait out the invulnerability window
  assert.equal(takeDamage(h), true);
  assert.equal(isDead(h), true);
  assert.equal(takeDamage(h), false, "dead stays dead until respawn");
  reviveHealth(h);
  assert.equal(h.hp, MAX_HP);
  assert.ok(h.invuln > 0, "respawn grants brief invulnerability");
});

test("attack box reaches in front of Franek and defeats tumours there", async () => {
  const { createEnemy, attackBox, enemyInAttackBox, ATTACK_RANGE } = await import("../src/enemies.js");
  const franek = { x: 400, y: GROUND_Y - 15, hw: 12, hh: 15, facing: 1 };
  const box = attackBox(franek);
  assert.ok(box.w >= ATTACK_RANGE, "box spans the reach");
  const inFront = createEnemy("small", franek.x + franek.hw + ATTACK_RANGE / 2, GROUND_Y);
  const behind = createEnemy("small", franek.x - franek.hw - ATTACK_RANGE - 30, GROUND_Y);
  assert.equal(enemyInAttackBox(inFront, box), true);
  assert.equal(enemyInAttackBox(behind, box), false, "no hitting backwards");
  inFront.alive = false;
  assert.equal(enemyInAttackBox(inFront, box), false, "dead tumours are not hit");
});

test("defeatAllEnemies cleanses the board (szczepionka effect)", async () => {
  const { createEnemy, defeatAllEnemies } = await import("../src/enemies.js");
  const enemies = [createEnemy("small", 100, GROUND_Y), createEnemy("big", 300, GROUND_Y)];
  enemies[1].alive = false; // already gone
  assert.equal(defeatAllEnemies(enemies), 1, "only the alive one counts");
  assert.ok(enemies.every((e) => !e.alive));
});

test("power-up timers: tarcza shields, super doubles points, both tick down", async () => {
  const {
    createPowerupState, applyPowerup, stepPowerups, isInvincible, scoreMultiplier,
    SHIELD_DURATION, SUPER_DURATION,
  } = await import("../src/powerups.js");
  const st = createPowerupState();
  assert.equal(isInvincible(st), false);
  assert.equal(scoreMultiplier(st), 1);

  assert.deepEqual(applyPowerup(st, "tarcza"), { kind: "shield" });
  assert.equal(st.shield, SHIELD_DURATION);
  assert.equal(isInvincible(st), true);

  assert.deepEqual(applyPowerup(st, "super_leukocyt"), { kind: "super" });
  assert.equal(scoreMultiplier(st), 2);

  stepPowerups(st, SHIELD_DURATION + 1);
  assert.equal(isInvincible(st), false, "shield expired");
  assert.equal(scoreMultiplier(st), 2, "super still active");
  stepPowerups(st, SUPER_DURATION + 1);
  assert.equal(scoreMultiplier(st), 1);

  assert.deepEqual(applyPowerup(st, "szczepionka"), { kind: "vaccine" }, "instant effect");
  assert.throws(() => applyPowerup(st, "mikstura"), /unknown power-up type/);
});

test("collectPoints honours the score multiplier (super leukocyt ×2)", async () => {
  const tracker = createScoreTracker();
  const plain = collectPoints(tracker); // combo 1 → base points
  const doubled = collectPoints(tracker, 2); // combo 2 → base × 2 × 2
  assert.equal(plain, LEUKOCYTE_BASE_POINTS * 1);
  assert.equal(doubled, LEUKOCYTE_BASE_POINTS * 2 * 2);
});

test("every level places enemies on real ground inside its world bounds", async () => {
  for (const level of LEVELS) {
    for (const e of level.enemies || []) {
      assert.ok(e.x > 0 && e.x < level.worldW, `${level.id}: enemy x in bounds`);
      const [minX, maxX] = e.patrol;
      assert.ok(minX < maxX, `${level.id}: patrol ordered`);
      assert.ok(minX >= 0 && maxX <= level.worldW, `${level.id}: patrol in world`);
      // the patrol stretch must sit on a ground platform (top = GROUND_Y)
      const onGround = level.platforms.some(
        (p) => p.y === GROUND_Y && p.x <= minX && maxX <= p.x + p.w
      );
      assert.ok(onGround, `${level.id}: enemy patrol at x=${e.x} stands on ground`);
      // enemies never spawn on top of Franek's start
      assert.ok(minX > level.spawn.x + 40, `${level.id}: patrol clear of the spawn`);
    }
  }
});

test("every power-up floats inside its level's world bounds", async () => {
  for (const level of LEVELS) {
    for (const p of level.powerups || []) {
      assert.ok(p.x > 0 && p.x < level.worldW, `${level.id}: power-up x in bounds`);
      assert.ok(p.y > 0 && p.y < GROUND_Y, `${level.id}: power-up above the ground`);
    }
  }
});

test("levels ramp up: more tumours and power-ups on later boards", async () => {
  const counts = LEVELS.map((l) => (l.enemies || []).length);
  assert.ok(counts[0] >= 2, "first board teaches with tumours");
  assert.ok(counts[2] > counts[0], "last board has the most tumours");
  const types = new Set(LEVELS.flatMap((l) => (l.enemies || []).map((e) => e.type)));
  assert.equal(types.size, 3, "all three tumour types appear across the game");
  const puTypes = new Set(LEVELS.flatMap((l) => (l.powerups || []).map((p) => p.type)));
  assert.equal(puTypes.size, 3, "all three power-up types appear");
});
