// Enemies (#9): three friendly-toned tumour types ("nowotwory") with patrol/chase
// AI, Mario-style stomp bounces, Franek attacks and the damage/death model.
// Pure and headless-testable (node --test); src/game.js wires drawing + audio.
//
// Coordinate system matches src/franek.js physics: +x right, +y DOWN. Enemies are
// axis-aligned boxes centred on (x, y) with half-extents hw/hh. They walk on their
// spawn surface (no gravity of their own) and never leave their patrol bounds —
// a medium tumour chases Franek only when he is close, still clamped to the bounds.

export const ENEMY_TYPES = ["small", "medium", "big"];

// Per-type tuning. small = slow patroller (1 hit), medium = chaser when Franek is
// near (1 hit), big = slow heavy (1 hit, biggest hitbox). All die in one stomp or
// attack — the tone stays friendly for a 6-year-old.
export const ENEMY_DEFS = {
  small: { hw: 12, hh: 12, speed: 60, chaseRange: 0 },
  medium: { hw: 16, hh: 16, speed: 95, chaseRange: 260 },
  big: { hw: 22, hh: 22, speed: 45, chaseRange: 0 },
};

export const CHASE_VERTICAL_RANGE = 140; // |Δy| within which a medium chases Franek
export const STOMP_BOUNCE = -700; // px/s upward — Mario-style bounce off a tumour
export const ATTACK_RANGE = 42; // px in front of Franek his action button reaches
export const ATTACK_DURATION = 0.25; // s the attack animation/hitbox stays live

// Points per defeated tumour (multiplied by the score multiplier, see powerups.js).
export const ENEMY_BASE_POINTS = { small: 150, medium: 250, big: 400 };

// --- Franek's combat health -------------------------------------------------
// Three hearts; a hit grants brief invulnerability so one touch cannot drain them.
// At zero hearts Franek is dead — the game respawns him at the last checkpoint.

export const MAX_HP = 3;
export const INVULN_TIME = 1.5; // s of invulnerability after taking damage

export function createHealth() {
  return { hp: MAX_HP, invuln: 0 };
}

// Tick the invulnerability clock down to zero.
export function stepHealth(health, dt) {
  health.invuln = Math.max(0, health.invuln - dt);
}

// Try to take one point of damage. Returns true when the hit landed (and starts
// invulnerability), false while already invulnerable or already dead.
export function takeDamage(health) {
  if (health.hp <= 0 || health.invuln > 0) return false;
  health.hp -= 1;
  health.invuln = INVULN_TIME;
  return true;
}

// True when Franek has no hearts left.
export function isDead(health) {
  return health.hp <= 0;
}

// Respawn after death: full hearts plus a short invulnerability window.
export function reviveHealth(health) {
  health.hp = MAX_HP;
  health.invuln = INVULN_TIME * 2;
}

// --- enemies ----------------------------------------------------------------

// Create one enemy standing on the surface at (x, groundY). `patrol` is an
// optional [minX, maxX] pair the enemy never leaves; without it the enemy walks
// freely until it meets a wall (levels always pass bounds).
export function createEnemy(type, x, groundY, patrol = null) {
  const def = ENEMY_DEFS[type];
  if (!def) throw new Error(`unknown enemy type: ${type}`);
  return {
    type,
    x,
    y: groundY - def.hh, // centre sits on the surface
    hw: def.hw,
    hh: def.hh,
    dir: 1, // 1 = right, -1 = left (sprite flip)
    alive: true,
    animTime: 0,
    chasing: false, // true while a medium hunts Franek (3D lean/glow feedback, #266)
    lastDefeat: null, // "stomp" | "attack" — set when the tumour is defeated (#266)
    patrol: patrol ? { minX: patrol[0], maxX: patrol[1] } : null,
  };
}

// AABB overlap between two centred boxes.
export function boxesOverlap(a, b) {
  return (
    a.x - a.hw < b.x + b.w &&
    a.x + a.hw > b.x &&
    a.y - a.hh < b.y + b.h &&
    a.y + a.hh > b.y
  );
}

// Enemy box as {x, y, w, h} for the shared overlap helper.
export function enemyBox(e) {
  return { x: e.x - e.hw, y: e.y - e.hh, w: e.hw * 2, h: e.hh * 2 };
}

// Advance every alive enemy by dt seconds. Patrol AI: walk in `dir`, flip at the
// patrol bounds. A medium tumour chases Franek when he is within CHASE_RANGE
// horizontally and CHASE_VERTICAL_RANGE vertically — still inside its bounds.
export function stepEnemies(enemies, dt, franek) {
  for (const e of enemies) {
    if (!e.alive) continue;
    const def = ENEMY_DEFS[e.type];
    let dir = e.dir;

    const nearFranek =
      def.chaseRange > 0 &&
      Math.abs(franek.x - e.x) <= def.chaseRange &&
      Math.abs(franek.y - e.y) <= CHASE_VERTICAL_RANGE;
    if (nearFranek) dir = franek.x > e.x ? 1 : -1;
    e.chasing = nearFranek; // 3D feedback hook (#266): chasers lean + glow

    if (e.patrol) {
      if (e.x <= e.patrol.minX) dir = 1;
      else if (e.x >= e.patrol.maxX) dir = -1;
    }
    e.dir = dir;
    e.x += dir * def.speed * dt;
    if (e.patrol) {
      e.x = Math.min(e.patrol.maxX, Math.max(e.patrol.minX, e.x));
    }
    e.animTime += dt;
  }
}

// --- collisions --------------------------------------------------------------

// Mario-style contact resolution between Franek and one alive enemy.
// Returns "stomp" when Franek is falling onto the tumour from above (he bounces
// and the tumour is defeated), otherwise "damage" (Franek gets hurt).
export function resolveEnemyContact(franek, e) {
  const stomping = franek.vy > 0 && franek.y + franek.hh <= e.y + e.hh * 0.5;
  return stomping ? "stomp" : "damage";
}

// Apply the stomp outcome: defeat the tumour and bounce Franek upward.
export function applyStomp(franek, e) {
  e.alive = false;
  franek.vy = STOMP_BOUNCE;
}

// Franek's action-button hitbox: a rectangle in front of him while attacking.
// Pure — returns {x, y, w, h} in world space.
export function attackBox(franek) {
  const reach = franek.hw + ATTACK_RANGE;
  const x = franek.facing > 0 ? franek.x : franek.x - reach;
  return { x, y: franek.y - franek.hh - 6, w: reach, h: franek.hh * 2 + 12 };
}

// True when the attack box overlaps an alive enemy.
export function enemyInAttackBox(e, box) {
  if (!e.alive) return false;
  const b = enemyBox(e);
  return (
    box.x < b.x + b.w &&
    box.x + box.w > b.x &&
    box.y < b.y + b.h &&
    box.y + box.h > b.y
  );
}

// Defeat every alive enemy (the "szczepionka" power-up cleanses the board).
// Returns how many were defeated.
export function defeatAllEnemies(enemies) {
  let n = 0;
  for (const e of enemies) {
    if (e.alive) {
      e.alive = false;
      n += 1;
    }
  }
  return n;
}

// Animation frame index for an enemy's 2-frame wobble, from its own clock.
export function enemyFrameIndex(e, fps) {
  return Math.floor(e.animTime * fps) % 2;
}