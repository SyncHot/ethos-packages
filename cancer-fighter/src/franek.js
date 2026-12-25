// Franek: 6-year-old boy hero — movement + animation state machine.
// Drawing lives in src/render.js (32×32 atlas); this module is pure/headless-testable.

export const FRANEK_SPEED = 240; // px per second

// Animation states (atlas.animations keys). fps/loop mirror assets/sprites/atlas.json —
// kept here so the state machine is testable without loading the atlas.
export const ANIMATIONS = ["idle", "run", "jump", "land", "attack", "damage", "death"];
export const ANIM_FPS = { idle: 3, run: 8, jump: 1, land: 1, attack: 10, damage: 1, death: 4 };
export const ANIM_LOOP = { idle: true, run: true, jump: false, land: false, attack: false, damage: false, death: false };

// Combat/one-shot states win over motion sync until something calls setAnimation again
// (game logic in #7 triggers and releases them).
const LOCKED_STATES = new Set(["attack", "damage", "death"]);

export function createFranek(boardW, boardH) {
  return {
    x: boardW / 2,
    y: boardH / 2,
    r: 18, // collision radius (sprite is drawn centered on x,y)
    facing: 1, // 1 = right, -1 = left (sprite flip)
    anim: { state: "idle", time: 0, frame: 0 },
  };
}

// Move Franek by vector * speed * dt, clamped to board bounds. Pure — testable headless.
export function stepFranek(franek, vector, dt, boardW, boardH) {
  franek.x += vector.x * FRANEK_SPEED * dt;
  franek.y += vector.y * FRANEK_SPEED * dt;
  if (vector.x !== 0) franek.facing = vector.x > 0 ? 1 : -1;
  clampFranek(franek, boardW, boardH);
}

export function clampFranek(franek, boardW, boardH) {
  const minX = franek.r;
  const minY = franek.r;
  const maxX = Math.max(minX, boardW - franek.r);
  const maxY = Math.max(minY, boardH - franek.r);
  franek.x = Math.min(maxX, Math.max(minX, franek.x));
  franek.y = Math.min(maxY, Math.max(minY, franek.y));
}

// Switch animation state; resets time/frame. Returns false for unknown states.
export function setAnimation(franek, state) {
  if (!ANIMATIONS.includes(state)) return false;
  if (franek.anim.state === state) return true;
  franek.anim = { state, time: 0, frame: 0 };
  return true;
}

// Advance the animation clock. The renderer derives the visible frame via
// animFrameIndex(time, fps, count, loop); `frame` here is the raw progression counter.
export function updateAnimation(franek, dt) {
  const a = franek.anim;
  a.time += dt;
  a.frame = Math.floor(a.time * ANIM_FPS[a.state]);
}

// Ambient animation from a movement vector: moving → run, still → idle.
export function autoAnimation(vector) {
  return vector.x !== 0 || vector.y !== 0 ? "run" : "idle";
}

// Sync ambient state with motion, but never override locked combat/one-shot states.
export function syncAnimation(franek, vector) {
  if (LOCKED_STATES.has(franek.anim.state)) return franek.anim.state;
  const next = autoAnimation(vector);
  if (next !== franek.anim.state) setAnimation(franek, next);
  return franek.anim.state;
}

// ---------------------------------------------------------------------------
// Platformer physics (#7) — Mario-like gravity / jump / land + AABB platforms.
// Pure and headless-testable; the renderer (#5) only reads `franek` state.
// Coordinates: +x right, +y DOWN (screen space). Franek is an axis-aligned box
// centred on (x, y) with half-extents hw/hh; platforms are {x, y, w, h} boxes.
// ---------------------------------------------------------------------------

export const GRAVITY = 2200; // px/s² pulling Franek down
export const JUMP_VELOCITY = -1000; // px/s upward — peak ≈ 227 px, hop ≈ 218 px wide
export const MAX_FALL = 1300; // terminal velocity so a long fall stays sane
export const FRANEK_HW = 12; // hitbox half-width (px)
export const FRANEK_HH = 15; // hitbox half-height (px)

// Create a platformer-controlled Franek at world position (x, y) (centre point).
export function createPlatformerFranek(x, y) {
  return {
    x,
    y,
    hw: FRANEK_HW,
    hh: FRANEK_HH,
    vx: 0,
    vy: 0,
    onGround: false,
    facing: 1, // 1 = right, -1 = left (sprite flip)
    anim: { state: "idle", time: 0, frame: 0 },
  };
}

// AABB overlap between Franek's box and a platform box {x, y, w, h}.
export function overlapsPlatform(franek, p) {
  return (
    franek.x - franek.hw < p.x + p.w &&
    franek.x + franek.hw > p.x &&
    franek.y - franek.hh < p.y + p.h &&
    franek.y + franek.hh > p.y
  );
}

// Advance the platformer simulation by dt seconds.
//   moveX       — horizontal intent in [-1, 1] (joystick/keys)
//   jumpPressed — true on the frame the jump button went down
//   platforms   — array of {x, y, w, h}
//   worldW/H    — board size used to clamp x and detect a fall-off-the-bottom
// Returns { landed, jumped, fell } event flags for animation / respawn logic.
export function stepPhysics(franek, moveX, jumpPressed, dt, platforms, worldW, worldH) {
  const events = { landed: false, jumped: false, fell: false };
  const wasOnGround = franek.onGround;

  // Horizontal intent → velocity; facing follows the input direction.
  franek.vx = moveX * FRANEK_SPEED;
  if (moveX !== 0) franek.facing = moveX > 0 ? 1 : -1;

  // Jump only when grounded (no double jumps).
  if (jumpPressed && franek.onGround) {
    franek.vy = JUMP_VELOCITY;
    franek.onGround = false;
    events.jumped = true;
  }

  // Gravity, clamped to terminal velocity.
  franek.vy = Math.min(franek.vy + GRAVITY * dt, MAX_FALL);

  // --- Horizontal pass: move, then push out of any platform we entered. ---
  franek.x += franek.vx * dt;
  for (const p of platforms) {
    if (!overlapsPlatform(franek, p)) continue;
    if (franek.vx > 0) franek.x = p.x - franek.hw;
    else if (franek.vx < 0) franek.x = p.x + p.w + franek.hw;
    franek.vx = 0;
  }
  // Keep Franek inside the world horizontally.
  franek.x = Math.min(worldW - franek.hw, Math.max(franek.hw, franek.x));

  // --- Vertical pass: move, then resolve landing / ceiling. ---
  franek.y += franek.vy * dt;
  franek.onGround = false;
  for (const p of platforms) {
    if (!overlapsPlatform(franek, p)) continue;
    if (franek.vy > 0) {
      // Falling onto the top of a platform → land.
      franek.y = p.y - franek.hh;
      franek.vy = 0;
      franek.onGround = true;
      if (!wasOnGround) events.landed = true; // only the touchdown frame, not standing
    } else if (franek.vy < 0) {
      // Rising into the underside → bonk, stop upward motion.
      franek.y = p.y + p.h + franek.hh;
      franek.vy = 0;
    }
  }

  // Fell below the world → caller respawns at the last checkpoint.
  if (franek.y - franek.hh > worldH) events.fell = true;

  return events;
}

// Animation state for the platformer: airborne → jump, just landed → land,
// otherwise run when moving horizontally, idle when still. Locked combat states win.
export function platformerAnimation(franek, moveX, justLanded) {
  if (LOCKED_STATES.has(franek.anim.state)) return franek.anim.state;
  let next;
  if (!franek.onGround) next = "jump";
  else if (justLanded) next = "land";
  else next = moveX !== 0 ? "run" : "idle";
  if (next !== franek.anim.state) setAnimation(franek, next);
  return franek.anim.state;
}