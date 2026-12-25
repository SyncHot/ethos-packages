// Boss finale (#269, 3D rebuild #289): Cień / Nokturn — the final boss of the
// campaign, fought on a dedicated 3D arena in the lungs after board 3.
// Pure and headless-testable (node --test); src/game.js wires drawing, audio and
// the story overlay around it.
//
// Three readable phases, keyed to remaining HP:
//   1. "Fale cienia"        (hp > 60%) — dash/slam attacks with a clear telegraph.
//   2. "Przywoływanie"      (30–60%)   — the same attacks plus summoned small tumours.
//   3. "Okno bezbronności"  (hp ≤ 30%) — after each big slam the boss is stunned:
//      contact stops hurting Franek and every hit deals double damage.
//
// Attack cycle: idle → telegraph (warning, no hitbox) → attack (hitbox live, the
// boss dashes toward Franek) → recover → idle. Phase 3 inserts a "vulnerable"
// window between attack and recover. Every state change is announced through the
// event list stepBoss() returns, so the renderer/HUD can telegraph it readably.
//
// Damage sources reuse the existing combat mechanics (#9): a Mario-style stomp
// bounce, the action-button swing and the szczepionka power-up (see BOSS_DAMAGE).

import { GROUND_Y, WORLD_H } from "./levels.js";

export const BOSS_MAX_HP = 90;
export const BOSS_HW = 36; // half-extents — the boss is the biggest tumour-like body
export const BOSS_HH = 44;
// Damage per source (before the vulnerable-window ×2 multiplier).
export const BOSS_DAMAGE = { stomp: 10, attack: 8, vaccine: 25 };
// Phase names shown in the HUD/toasts — one readable identity per phase.
export const PHASE_LABELS = {
  1: "Fale cienia",
  2: "Przywoływanie nowotworów",
  3: "Okno bezbronności",
};
// HP-fraction thresholds: > 0.6 → phase 1, > 0.3 → phase 2, else phase 3.
export const PHASE_2_AT = 0.6;
export const PHASE_3_AT = 0.3;
// Per-phase tuning. Telegraphs stay long enough for a 6-year-old to react.
const TELEGRAPH_TIME = { 1: 0.9, 2: 0.8, 3: 1.3 };
const ATTACK_TIME = 0.45; // hitbox live while the boss dashes
const RECOVER_TIME = 0.7;
const VULNERABLE_TIME = 3.5; // phase-3 stun window after the big slam
const DASH_SPEED = { 1: 240, 2: 280, 3: 320 };
const HOVER_SPEED = { 1: 60, 2: 80, 3: 95 };
const IDLE_TIME = { 1: 1.6, 2: 1.3, 3: 1.0 };
const SUMMON_INTERVAL = 5.0; // phase-2+ summon cadence (seconds)
export const MAX_MINIONS = 3; // alive summoned tumours the boss keeps on the field

// Pure: the phase for a given HP amount (1, 2 or 3).
export function phaseForHp(hp, maxHp = BOSS_MAX_HP) {
  const frac = hp / maxHp;
  if (frac > PHASE_2_AT) return 1;
  if (frac > PHASE_3_AT) return 2;
  return 3;
}

// Generic axis-aligned box overlap — both boxes are {x, y, w, h}.
export function aabbOverlap(a, b) {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + b.h > b.y
  );
}

/**
 * Create the boss standing off-center in the arena. The body floats above the
 * floor (a shadow, not a walker): Franek reaches it with a jump-stomp or the
 * action button while it dashes at him. In 3D (#289) the boss also roams the z
 * axis — `opts.z` seeds its depth; without it (the 2D fallback) it stays on the
 * z = 0 line.
 */
export function createBoss(opts = {}) {
  const x = opts.x != null ? opts.x : 1200;
  const z = opts.z != null ? opts.z : 0;
  return {
    name: "Cień / Nokturn",
    x,
    homeX: x,
    z,
    homeZ: z,
    y: GROUND_Y - BOSS_HH - 70, // floats above the arena floor
    hw: BOSS_HW,
    hh: BOSS_HH,
    hp: BOSS_MAX_HP,
    maxHp: BOSS_MAX_HP,
    phase: 1,
    alive: true,
    state: "idle", // idle | telegraph | attack | vulnerable | recover | defeated
    stateT: IDLE_TIME[1], // seconds left in the current state
    dir: -1, // facing (sprite/eye flip)
    animTime: 0,
    vulnerable: false, // true only inside the phase-3 stun window
    summonT: SUMMON_INTERVAL, // phase-2+ summon timer
    hitFlash: 0, // s remaining of the white hit flash (renderer feedback)
    lastHit: null, // {source, amount} — last damage instance (HUD/3D feedback)
  };
}

// Boss body as a {x, y, w, h} box for the shared overlap helpers.
export function bossBox(boss) {
  return { x: boss.x - boss.hw, y: boss.y - boss.hh, w: boss.hw * 2, h: boss.hh * 2 };
}

/**
 * Advance the boss by dt seconds and return the events it emitted:
 *   {type:"telegraph"|"attack-start"|"attack-end"|"vulnerable"|"vulnerable-end"
 *    |"summon"|"idle", phase?, big?}
 * ctx: { franek, bounds:{minX,maxX,minZ?,maxZ?}, minionsAlive(), spawnMinion(boss) }.
 * Franek may carry a `z` (3D mode, #289): the boss then hovers and dashes toward
 * him on BOTH horizontal axes and clamps inside bounds.minZ/maxZ. A Franek stub
 * without `z` keeps the 2D behaviour — the boss stays on the z = 0 line.
 * A dead boss is a no-op — the campaign loop owns what happens next.
 */
export function stepBoss(boss, dt, ctx = {}) {
  const events = [];
  if (!boss.alive) return events;
  boss.animTime += dt;
  boss.hitFlash = Math.max(0, boss.hitFlash - dt);
  const franek = ctx.franek || null;
  const phase = boss.phase;

  // Phase-2+ summoning runs on its own timer, independent of the attack cycle.
  if (phase >= 2) {
    boss.summonT -= dt;
    if (boss.summonT <= 0) {
      boss.summonT = SUMMON_INTERVAL;
      const minions = typeof ctx.minionsAlive === "function" ? ctx.minionsAlive() : 0;
      if (minions < MAX_MINIONS && typeof ctx.spawnMinion === "function") {
        ctx.spawnMinion(boss);
        events.push({ type: "summon", phase });
      }
    }
  }

  boss.stateT -= dt;
  switch (boss.state) {
    case "idle": {
      // Hover toward Franek so the fight stays mobile but readable — on both
      // horizontal axes in 3D (#289), x-only on the 2D fallback.
      if (franek) {
        const dx = franek.x - boss.x;
        if (dx !== 0) boss.dir = dx >= 0 ? 1 : -1;
        boss.x += Math.sign(dx) * Math.min(Math.abs(dx), HOVER_SPEED[phase] * dt);
        if (franek.z != null) {
          const dz = franek.z - boss.z;
          boss.z += Math.sign(dz) * Math.min(Math.abs(dz), HOVER_SPEED[phase] * dt);
        }
      }
      if (boss.stateT <= 0) {
        boss.state = "telegraph";
        boss.stateT = TELEGRAPH_TIME[phase];
        events.push({ type: "telegraph", phase });
      }
      break;
    }
    case "telegraph": {
      // The warning state holds still — the charge ring is the only motion.
      if (boss.stateT <= 0) {
        boss.state = "attack";
        boss.stateT = ATTACK_TIME;
        events.push({ type: "attack-start", phase, big: phase === 3 });
      }
      break;
    }
    case "attack": {
      // Dash toward Franek while the hitbox is live — the dash closes on his
      // depth too in 3D (#289), so dodging means reading the telegraph AND moving.
      if (franek) {
        const dx = franek.x - boss.x;
        const dz = franek.z != null ? franek.z - boss.z : 0;
        if (dx !== 0) boss.dir = dx >= 0 ? 1 : -1;
        boss.x += Math.sign(dx) * Math.min(Math.abs(dx), DASH_SPEED[phase] * dt);
        boss.z += Math.sign(dz) * Math.min(Math.abs(dz), DASH_SPEED[phase] * dt);
      }
      if (boss.stateT <= 0) {
        if (phase === 3) {
          // The big slam winds the boss out — open the vulnerability window.
          boss.state = "vulnerable";
          boss.stateT = VULNERABLE_TIME;
          boss.vulnerable = true;
          events.push({ type: "vulnerable", phase });
        } else {
          boss.state = "recover";
          boss.stateT = RECOVER_TIME;
          events.push({ type: "attack-end", phase });
        }
      }
      break;
    }
    case "vulnerable": {
      if (boss.stateT <= 0) {
        boss.vulnerable = false;
        boss.state = "recover";
        boss.stateT = RECOVER_TIME;
        events.push({ type: "vulnerable-end", phase });
      }
      break;
    }
    case "recover": {
      if (boss.stateT <= 0) {
        boss.state = "idle";
        boss.stateT = IDLE_TIME[phase];
        events.push({ type: "idle", phase });
      }
      break;
    }
    default:
      // Unknown state — fall back to idle rather than wedge the fight.
      boss.state = "idle";
      boss.stateT = IDLE_TIME[phase];
  }

  // Keep the boss inside the arena bounds (x always; z when the arena defines it).
  const bounds = ctx.bounds;
  if (bounds) {
    boss.x = Math.min(bounds.maxX - boss.hw, Math.max(bounds.minX + boss.hw, boss.x));
    if (bounds.minZ != null && bounds.maxZ != null) {
      boss.z = Math.min(bounds.maxZ - boss.hw, Math.max(bounds.minZ + boss.hw, boss.z));
    }
  }
  return events;
}

/**
 * Mario-style contact resolution between Franek and the boss. Returns "stomp"
 * when Franek is falling onto the boss from above (he bounces and the boss takes
 * damage), "damage" when the contact hurts Franek, or null when the boss cannot
 * hurt him right now (dead or inside its vulnerability window).
 */
export function resolveBossContact(franek, boss) {
  if (!boss.alive) return null;
  if (boss.vulnerable) return null; // the stunned boss is harmless
  const stomping = franek.vy > 0 && franek.y + franek.hh <= boss.y + boss.hh * 0.5;
  return stomping ? "stomp" : "damage";
}

/**
 * Apply damage to the boss. The vulnerable window doubles every hit. Returns
 * {killed, phaseChanged, newPhase, hp, dealt}; a phase change interrupts the
 * current attack cycle so the new phase always reads clearly.
 */
export function damageBoss(boss, amount, source = "attack") {
  if (!boss.alive) {
    return { killed: false, phaseChanged: false, newPhase: boss.phase, hp: boss.hp, dealt: 0 };
  }
  const mult = boss.vulnerable ? 2 : 1;
  const dealt = Math.round(amount * mult);
  boss.hp = Math.max(0, boss.hp - dealt);
  boss.hitFlash = 0.25;
  boss.lastHit = { source, amount: dealt };
  const newPhase = phaseForHp(boss.hp, boss.maxHp);
  const phaseChanged = newPhase !== boss.phase;
  if (phaseChanged) {
    boss.phase = newPhase;
    boss.state = "idle";
    boss.stateT = IDLE_TIME[newPhase];
    boss.vulnerable = false;
    // The new phase announces itself quickly (summons come sooner in phase 2).
    boss.summonT = Math.min(boss.summonT, 1.5);
  }
  const killed = boss.hp <= 0;
  if (killed) {
    boss.alive = false;
    boss.state = "defeated";
    boss.vulnerable = false;
  }
  return { killed, phaseChanged, newPhase: boss.phase, hp: boss.hp, dealt };
}

/**
 * Franek lost all hearts in the arena (#269 AC2): the fight continues — he
 * respawns at the arena checkpoint with full hearts and the boss keeps its HP
 * (no progress is lost). Give him a readable breather instead of an instant
 * re-attack.
 */
export function resetBossForRespawn(boss) {
  if (!boss.alive) return;
  boss.state = "idle";
  boss.stateT = IDLE_TIME[boss.phase] + 0.8;
  boss.vulnerable = false;
  boss.summonT = Math.max(boss.summonT, 2.5);
}

// --- the finale arena ---------------------------------------------------------
// A dedicated board in the lungs (id "płuca" reuses the lungs 3D theme), loaded
// by src/game.js after board 3 instead of going straight to the ending. There is
// no goal zone — the fight ends with the boss HP bar, and the only checkpoint
// sits at the spawn side so a defeat respawns Franek right back into the fight.
const arenaGround = (x, w) => ({ x, y: GROUND_Y, w, h: WORLD_H - GROUND_Y });

export const BOSS_ARENA = {
  id: "płuca", // the lungs theme carries the finale (#265 worlds)
  arena: true, // #285: the duel stays a flat floor — no explorable world spec
  name: "Płuca — Arena Cienia",
  worldW: 1800,
  spawn: { x: 160, y: GROUND_Y - 15 },
  platforms: [
    arenaGround(0, 1800), // one flat floor — the duel reads clearly
    { x: 480, y: 560, w: 150, h: 22 },
    { x: 880, y: 470, w: 150, h: 22 },
    { x: 1280, y: 560, w: 150, h: 22 },
  ],
  leukocytes: [], // the arena is a duel, not a collect-a-thon
  checkpoints: [{ x: 200, y: GROUND_Y - 90, w: 40, h: 90 }],
  goal: null, // victory comes from defeating the boss (game.js guards this)
  enemies: [], // the boss summons its own minions in phase 2+
  powerups: [
    { type: "szczepionka", x: 555, y: 515 }, // above the first floating step
    { type: "tarcza", x: 1355, y: 515 }, // above the last floating step
  ],
};
