// Game loop: requestAnimationFrame + delta-time, DPR-aware resize, pause on visibilitychange.
// Graphics: 32×32 atlas renderer (src/render.js) with organ parallax; Franek animation states
// come from src/franek.js. Platformer core (#7): gravity/jump physics, 3 levels with
// leukocyte pickups, combo scoring, checkpoints and level transitions (src/levels.js).
// Enemies + power-ups (#9): three tumour types with patrol/chase AI, Mario-style stomp
// bounces, action-button attacks, damage/death hearts (src/enemies.js) and three
// power-ups — szczepionka / tarcza / super leukocyt (src/powerups.js).
// Audio (#8): procedural WebAudio SFX (src/audio.js) — jump/collect/checkpoint/fall
// wired to physics events; mute via the M key. Until the atlas loads, the board stays
// dark (no shape fallback).

import { createInput } from "./input.js";
import { ORBIT_KEY_RATE } from "./input.js";
import { createAudio } from "./audio.js";
import {
  createPlatformerFranek,
  stepPhysics,
  platformerAnimation,
  updateAnimation,
  setAnimation,
} from "./franek.js";
import {
  WORLD_H,
  GROUND_Y,
  getLevel,
  levelCount,
  nextLevelIndex,
  createScoreTracker,
  collectPoints,
  breakCombo,
  canCollect,
  rectOverlap,
} from "./levels.js";
import {
  ENEMY_BASE_POINTS,
  ATTACK_DURATION,
  MAX_HP,
  createEnemy,
  createHealth,
  stepHealth,
  takeDamage,
  isDead,
  reviveHealth,
  stepEnemies,
  enemyBox,
  boxesOverlap,
  resolveEnemyContact,
  applyStomp,
  attackBox,
  enemyInAttackBox,
  enemyFrameIndex,
  STOMP_BOUNCE,
} from "./enemies.js";
import {
  createBoss,
  stepBoss,
  bossBox,
  resolveBossContact,
  damageBoss,
  resetBossForRespawn,
  aabbOverlap,
  BOSS_ARENA,
  BOSS_DAMAGE,
  PHASE_LABELS,
} from "./boss.js";
import {
  createPowerupState,
  stepPowerups,
  isInvincible,
  scoreMultiplier,
  applyPowerup,
  POWERUP_LABELS,
} from "./powerups.js";
import { loadAtlas, createRenderer, spriteScale, animFrameIndex } from "./render.js";
import { createRender3D } from "./render3d.js";
// 3D simulation core (#291/#292) + the level→world adapter (#293): when the
// WebGL renderer is active the game loop runs the free 3D movement instead of
// the 2D platformer physics (the 2D path stays untouched as the fallback).
import {
  createController3d,
  stepController3d,
  PLAYER_RADIUS,
  PLAYER_HEIGHT,
} from "./controller3d.js";
import {
  createCamera3d,
  orbitCamera3d,
  dollyCamera3d,
  updateCamera3d,
  cameraLookAt,
} from "./camera3d.js";
import {
  attackConeHit,
  resolveEnemyContact3d,
  applyStomp3d,
  stepEnemies3d,
  createEnemy3d,
  pickupHit,
  STOMP_BOUNCE_3D,
} from "./combat3d.js";
import { buildWorld3d, enemies3d, PLATFORM_DEPTH } from "./world3d.js";
import { createStoryUI } from "./story-ui.js";
import { CHAPTERS, createProgressStore, explorationProgress, findLandmark } from "./story.js";

const MAX_DT = 0.1; // s — clamp delta so a background tab cannot teleport Franek

// Power-up icon glyphs (#9) — drawn as text so no extra atlas frames are needed.
const POWERUP_ICONS = { szczepionka: "💉", tarcza: "🛡️", super_leukocyt: "⭐" };
const POWERUP_GLOW = { szczepionka: "#78e68c", tarcza: "#6ec8ff", super_leukocyt: "#ffd93b" };

// Pure: delta time in seconds between two rAF timestamps, clamped. Testable headless.
export function computeDelta(lastTime, now, maxDt = MAX_DT) {
  if (lastTime == null) return 0;
  const dt = (now - lastTime) / 1000;
  return Math.min(dt, maxDt);
}

export function createGame(canvas, opts = {}) {
  // EthOS adaptation: the native-window wrapper (src/entry.js) sizes the board to its
  // container via `opts.viewport()`; standalone browser use falls back to the full window.
  const viewport = typeof opts.viewport === "function" ? opts.viewport : () => ({ width: window.innerWidth, height: window.innerHeight });
  const ctx = canvas.getContext("2d");
  const input = createInput(canvas);
  const audio = createAudio(); // lazy AudioContext — silent until the first gesture (#8)
  // 3D renderer (#264): the native-window wrapper passes its WebGL canvas via
  // opts.glCanvas; when absent (standalone dev / tests) the game stays 2D.
  const r3d = opts.glCanvas ? createRender3D(opts.glCanvas) : null;
  const use3D = () => !!(r3d && r3d.ok);
  if (use3D()) input.set3D(true); // 3D control scheme: camera orbit + tap-jump (#293)
  let boardW = 0;
  let boardH = 0;
  let rafId = null;
  let lastTime = null;
  let lastDt = 0.016; // last simulation delta — fed to the 3D renderer for animation smoothing (#266)
  let paused = false;
  let gfx = null; // { atlas, image, renderer } once loaded

  // --- platformer run state (#7) ---
  let levelIndex = 0;
  let level = getLevel(levelIndex);
  let franek = createPlatformerFranek(level.spawn.x, level.spawn.y);
  let collected = new Set(); // leukocyte indices picked up on the current level
  let respawn = { x: level.spawn.x, y: level.spawn.y };
  let activeCheckpoint = -1;
  const score = createScoreTracker();
  let jumpBuffer = 0; // seconds of buffered jump intent (forgiving for kids)
  let elapsed = 0; // total run time — drives pickup bobbing only
  let finished = false;

  // --- combat / power-up state (#9) ---
  let enemies = []; // live tumour instances for the current level
  let collectedPowerups = new Set(); // power-up indices picked up on this level
  const powerups = createPowerupState(); // {shield, super} timers
  let health = createHealth(); // Franek's hearts + invulnerability clock
  let attackTimer = 0; // s remaining of the current action-button swing
  let hurtTimer = 0; // s remaining of the damage animation lock
  let deathTimer = 0; // s remaining of the death animation before respawn
  let flash = { t: 0, color: "255, 90, 90" }; // full-screen hit feedback
  let particles = []; // {x, y, t, color} stomp/pickup poof rings
  let toast = { t: 0, text: "" }; // kid-friendly power-up label under the HUD
  let hurtSeq = 0; // bumped on every heart lost — 3D shake/burst edge trigger (#267)
  let fadeT = 0; // s remaining of the level-transition fade-in (#267)
  const FADE_DURATION = 0.5;

  // --- 3D simulation state (#293) ------------------------------------------------
  // Active only while use3D(): `world3d` is the level adapted for controller3d
  // (obstacles/bounds/pickup points), `cam3d` the third-person orbit camera and
  // `franek` doubles as the controller state (x/y/z + vy, y-up feet position).
  let world3d = null;
  let cam3d = null;

  // --- story integration (#270) -------------------------------------------------
  // The native-window wrapper passes opts.storyContainer (the board wrapper); the
  // standalone browser entry does not, and the game then runs without overlays.
  // Progress persists through createProgressStore (localStorage in the package
  // window; corrupted/old-version saves reset to a fresh state — story.js).
  const progress = opts.progress || createProgressStore();
  const storyUI = opts.storyContainer ? createStoryUI({ container: opts.storyContainer }) : null;
  let goalResolver = null; // set while the story campaign waits for the current board's goal
  let bossFight = null; // {boss, resolver} — the active Cień/Nokturn arena (#269)
  let campaignAborted = false; // test hook stops the campaign loop (#269 AC3)
  // Exploration tracking (#288): named zones visited in the current 3D world and
  // landmark dialogues already shown this run — both reset on every level load.
  let visitedZones = new Set();
  let shownLandmarks = new Set();

  function completeChapter(ch) {
    if (!ch) return;
    for (const s of ch.stages) progress.completeStage(ch.id, s.id);
  }

  // One campaign run: intro → per board [chapter card + dialogue → play → after-board
  // dialogue] → boss finale (Cień/Nokturn arena, #269) → ending. The loop is paused
  // around every overlay so Franek cannot be driven during dialogues; "Pomiń" (Esc)
  // skips a scene without hanging the loop.
  async function runCampaign() {
    if (!storyUI) return;
    for (;;) {
      pause();
      await storyUI.showIntro();
      if (campaignAborted) return;
      for (let i = 0; i < levelCount(); i++) {
        const ch = CHAPTERS[i] || null;
        if (ch) await storyUI.showChapter(ch);
        start(); // resume — the board is playable until its goal
        await new Promise((resolve) => {
          goalResolver = resolve;
        });
        pause();
        completeChapter(ch);
        const next = nextLevelIndex(levelIndex);
        if (next == null) progress.finish(); // last board done (#270)
        else loadLevel(next); // the next board is ready behind the after-board dialogue
        if (ch) await storyUI.showAfterBoard(ch);
        if (campaignAborted) return;
      }
      // Board 3 is behind us — the Cień/Nokturn duel decides the finale (#269).
      const won = await runBossFinale();
      if (campaignAborted || !won) return;
      const action = await storyUI.showEnding();
      if (campaignAborted) return;
      if (action !== "restart") {
        start();
        return;
      }
      progress.reset(); // safe restart: fresh state + storage cleared (story.js)
      finished = false;
      campaignAborted = false;
      loadLevel(0);
    }
  }

  // The finale (#269): the Cień/Nokturn arena after board 3, the victory dialogue
  // and then the story ending. Defeat never ends the run — Franek respawns at the
  // arena checkpoint with full hearts and the boss keeps its HP (no progress is
  // lost), so the promise below only ever resolves with "victory".
  async function runBossFinale({ withIntro = true } = {}) {
    if (storyUI && withIntro) await storyUI.showBossIntro();
    // Abort guard: only meaningful for the campaign-driven finale (an abort
    // during the intro dialog). The enterBossArena test hook (#269 AC3) sets
    // campaignAborted itself to stop the campaign loop — it must still run the
    // duel, so the hook passes force.
    if (campaignAborted && withIntro) return false;
    loadArena();
    start();
    await new Promise((resolve) => {
      bossFight.resolver = resolve;
    });
    pause();
    if (storyUI) await storyUI.showBossVictory();
    return true;
  }

  // Shared board reset — used by loadLevel and the boss arena (#269).
  function resetBoardState(lv) {
    level = lv;
    collected = new Set();
    collectedPowerups = new Set();
    if (use3D()) {
      // 3D mode (#293): the level becomes a controller3d world, Franek a 3D
      // controller state (feet at y-up height 0 on the flat ground plane) and
      // the tumours space-patrolling enemies from combat3d.js.
      world3d = buildWorld3d(lv);
      cam3d = createCamera3d({ yaw: 0 });
      franek = Object.assign(createController3d(world3d.spawn.x, world3d.spawn.y, world3d.spawn.z), {
        anim: { state: "idle", time: 0 },
        hw: 12,
        hh: 15,
      });
      respawn = { x: world3d.spawn.x, y: world3d.spawn.y, z: world3d.spawn.z };
      enemies = enemies3d(lv, world3d);
    } else {
      world3d = null;
      cam3d = null;
      respawn = { x: lv.spawn.x, y: lv.spawn.y };
      franek = createPlatformerFranek(lv.spawn.x, lv.spawn.y);
      enemies = (lv.enemies || []).map((e) =>
        createEnemy(e.type, e.x, e.groundY, e.patrol)
      );
    }
    activeCheckpoint = -1;
    jumpBuffer = 0;
    powerups.shield = 0;
    powerups.super = 0;
    health = createHealth();
    attackTimer = 0;
    hurtTimer = 0;
    deathTimer = 0;
    particles = [];
    toast = { t: 0, text: "" };
    visitedZones = new Set(); // exploration tracking resets per world (#288)
    shownLandmarks = new Set();
    fadeT = FADE_DURATION; // quick fade-in over the new board (#267)
  }

  function loadLevel(index) {
    levelIndex = index;
    resetBoardState(getLevel(index));
    bossFight = null;
    if (use3D()) r3d.setLevel(level, enemies, { depth: PLATFORM_DEPTH, scene3d: true, world: world3d });
  }

  // The finale arena (#269): loaded after board 3 instead of going straight to
  // the ending. There is no goal zone — victory comes from draining the boss HP
  // bar; a defeat respawns Franek at the arena checkpoint and the fight continues.
  function loadArena() {
    levelIndex = levelCount() - 1;
    finished = false; // the last board's goal set it — the duel must run (#269)
    resetBoardState(BOSS_ARENA);
    // In 3D (#289) the boss starts off the centre line so the duel reads as a
    // space fight from the first second; the 2D fallback keeps him on the rail.
    bossFight = { boss: createBoss({ x: BOSS_ARENA.worldW - 500, z: use3D() ? 140 : 0 }), resolver: null };
    if (use3D()) r3d.setLevel(level, enemies, { depth: PLATFORM_DEPTH, scene3d: true, world: world3d });
  }

  loadLevel(0); // initialise level 0 (franek, enemies, power-ups, health)

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const size = viewport();
    boardW = Math.max(1, Math.floor(size.width));
    boardH = Math.max(1, Math.floor(size.height));
    canvas.width = Math.round(boardW * dpr);
    canvas.height = Math.round(boardH * dpr);
    canvas.style.width = boardW + "px";
    canvas.style.height = boardH + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    if (use3D()) r3d.resize(boardW, boardH, dpr);
  }

  // Camera follows Franek, clamped to the world bounds.
  function camera() {
    const camX = Math.min(Math.max(0, franek.x - boardW / 2), Math.max(0, level.worldW - boardW));
    const camY = Math.min(Math.max(0, franek.y - boardH / 2), Math.max(0, WORLD_H - boardH));
    return { x: camX, y: camY };
  }

  // One simulation step — pure game logic, no drawing.
  function step(dt) {
    if (use3D()) return step3d(dt); // free 3D movement (#293) — the 2D path below is the fallback
    elapsed += dt;

    // Death sequence (#9): play the death anim, then respawn at the checkpoint.
    if (deathTimer > 0) {
      deathTimer -= dt;
      updateAnimation(franek, dt);
      if (deathTimer <= 0) {
        franek.x = respawn.x;
        franek.y = respawn.y;
        franek.vx = 0;
        franek.vy = 0;
        franek.onGround = false;
        reviveHealth(health);
        setAnimation(franek, "idle");
        // The arena fight continues after a defeat (#269): the boss catches its
        // breath so Franek respawns into a readable moment — no progress is lost.
        if (bossFight) resetBossForRespawn(bossFight.boss);
      }
      return;
    }

    if (input.consumeJump()) jumpBuffer = 0.12; // buffer so a slightly-early press still jumps
    jumpBuffer = Math.max(0, jumpBuffer - dt);

    const events = stepPhysics(
      franek,
      input.state.vector.x,
      jumpBuffer > 0,
      dt,
      level.platforms,
      level.worldW,
      WORLD_H
    );
    if (events.jumped) {
      jumpBuffer = 0;
      audio.play("jump");
    }
    if (events.landed) breakCombo(score); // airborne chain ends on touchdown

    platformerAnimation(franek, input.state.vector.x, events.landed);
    updateAnimation(franek, dt);

    // Action-button attack (#9): a short swing that defeats tumours in front.
    if (input.consumeAction() && attackTimer <= 0) {
      attackTimer = ATTACK_DURATION;
      setAnimation(franek, "attack");
      const box = attackBox(franek);
      for (const e of enemies) {
        if (enemyInAttackBox(e, box)) defeatEnemy(e);
      }
      // The swing also reaches the boss (#269) — power-ups and stomps stay relevant.
      if (bossFight && bossFight.boss.alive && aabbOverlap(box, bossBox(bossFight.boss))) {
        hurtBoss(BOSS_DAMAGE.attack, "attack");
      }
    }
    if (attackTimer > 0) {
      attackTimer -= dt;
      if (attackTimer <= 0 && franek.anim.state === "attack") releaseCombatAnim();
    }
    if (hurtTimer > 0) {
      hurtTimer -= dt;
      if (hurtTimer <= 0 && franek.anim.state === "damage") releaseCombatAnim();
    }

    // Tumour AI + contact resolution (#9).
    stepEnemies(enemies, dt, franek);
    for (const e of enemies) {
      if (!e.alive) continue;
      if (!boxesOverlap(franek, enemyBox(e))) continue;
      if (resolveEnemyContact(franek, e) === "stomp") {
        applyStomp(franek, e); // Mario-style bounce; the tumour is defeated
        defeatFeedback(e, true);
      } else if (!isInvincible(powerups) && health.invuln <= 0) {
        hurtFranek();
        if (isDead(health)) {
          setAnimation(franek, "death");
          deathTimer = 1.0; // let the death anim play before respawning
          return;
        }
      }
    }

    // Boss finale (#269): Cień / Nokturn — phases, telegraphs, summons and the
    // vulnerability window. Contact follows the same stomp/damage rules as the
    // tumours; the stunned (vulnerable) boss cannot hurt Franek.
    if (bossFight && bossFight.boss.alive) {
      const boss = bossFight.boss;
      const bossEvents = stepBoss(boss, dt, {
        franek,
        bounds: { minX: 120, maxX: level.worldW - 120 },
        minionsAlive: () => enemies.reduce((n, e) => n + (e.alive ? 1 : 0), 0),
        spawnMinion: (b) => {
          const side = franek.x < b.x ? -1 : 1;
          const x = Math.min(Math.max(160, b.x + side * 180), level.worldW - 160);
          enemies.push(createEnemy("small", x, GROUND_Y, [140, level.worldW - 140]));
        },
      });
      for (const ev of bossEvents) {
        if (ev.type === "summon") {
          toast = { t: 1.5, text: "Cień przywołuje nowotwory!" };
          audio.play("powerup");
        }
      }
      if (boxesOverlap(franek, bossBox(boss))) {
        const outcome = resolveBossContact(franek, boss);
        if (outcome === "stomp") {
          franek.vy = STOMP_BOUNCE; // Mario-style bounce off the boss (#269)
          particles.push({ x: boss.x, y: boss.y + boss.hh, t: 0, color: "154, 140, 255" });
          hurtBoss(BOSS_DAMAGE.stomp, "stomp");
        } else if (outcome === "damage" && !isInvincible(powerups) && health.invuln <= 0) {
          hurtFranek();
          if (isDead(health)) {
            setAnimation(franek, "death");
            deathTimer = 1.0;
          }
        }
      }
    }

    // Leukocyte pickups (super leukocyt doubles the award).
    level.leukocytes.forEach((l, i) => {
      if (!collected.has(i) && canCollect(franek.x, franek.y, franek.hw, franek.hh, l)) {
        collected.add(i);
        collectPoints(score, scoreMultiplier(powerups));
        audio.play("collect");
      }
    });

    // Power-up pickups (#9).
    (level.powerups || []).forEach((p, i) => {
      if (collectedPowerups.has(i)) return;
      if (!canCollect(franek.x, franek.y, franek.hw, franek.hh, p)) return;
      collectedPowerups.add(i);
      const effect = applyPowerup(powerups, p.type);
      audio.play("powerup");
      toast = { t: 1.6, text: POWERUP_LABELS[p.type] };
      if (effect.kind === "vaccine") {
        // Szczepionka cleanses every tumour on the board.
        for (const e of enemies) {
          if (!e.alive) continue;
          e.alive = false;
          score.score += ENEMY_BASE_POINTS[e.type] * scoreMultiplier(powerups);
          defeatFeedback(e, false);
        }
        audio.play("hit");
        flash = { t: 0.35, color: "120, 230, 140" };
        // …and sears the boss (#269) — the power-ups stay relevant in the duel.
        if (bossFight && bossFight.boss.alive) hurtBoss(BOSS_DAMAGE.vaccine, "vaccine");
      } else if (effect.kind === "shield") {
        flash = { t: 0.25, color: "110, 200, 255" };
      } else {
        flash = { t: 0.25, color: "255, 217, 59" };
      }
    });

    // Timers (#9).
    stepPowerups(powerups, dt);
    stepHealth(health, dt);
    for (const pt of particles) pt.t += dt;
    particles = particles.filter((pt) => pt.t < 0.5);
    if (toast.t > 0) toast.t -= dt;
    if (flash.t > 0) flash.t -= dt;

    // Checkpoints — touching one moves the respawn point there.
    level.checkpoints.forEach((c, i) => {
      if (rectOverlap(franek.x, franek.y, franek.hw, franek.hh, c)) {
        if (i !== activeCheckpoint) audio.play("checkpoint"); // only on a new activation
        activeCheckpoint = i;
        respawn = { x: c.x + c.w / 2, y: c.y + c.h - franek.hh };
      }
    });

    // Goal — advance to the next level, or finish the run on the last one.
    // With the story campaign active (#270) the transition is handed to runCampaign()
    // via goalResolver instead of loading the next board directly. The boss arena
    // has no goal (level.goal === null) — its fight ends with the boss HP bar (#269).
    if (level.goal && rectOverlap(franek.x, franek.y, franek.hw, franek.hh, level.goal)) {
      const next = nextLevelIndex(levelIndex);
      if (goalResolver) {
        const resolve = goalResolver;
        goalResolver = null;
        if (next == null) finished = true;
        resolve(next);
      } else if (next == null) {
        finished = true;
      } else {
        loadLevel(next);
      }
      return;
    }

    // Fell off the world — back to the last checkpoint, combo broken.
    if (events.fell) {
      franek.x = respawn.x;
      franek.y = respawn.y;
      franek.vx = 0;
      franek.vy = 0;
      franek.onGround = false;
      breakCombo(score);
      audio.play("hit"); // a fall costs a heart too (#9)
      if (!isInvincible(powerups) && health.invuln <= 0 && takeDamage(health)) {
        hurtSeq++; // a fall costs a heart — shake the 3D camera too (#267)
        flash = { t: 0.3, color: "255, 90, 90" };
        if (isDead(health)) {
          setAnimation(franek, "death");
          deathTimer = 1.0;
        }
      }
    }
  }

  // --- 3D simulation step (#293) -------------------------------------------------
  // The free-movement twin of step(): controller3d physics on the adapted world,
  // camera-relative input, TPP camera follow, combat3d cone/stomp/radius-pickup
  // interactions. Shares every run-state variable (health, powerups, score,
  // particles, toast, flash, bossFight) with the 2D path, so HUD/story/pause work
  // identically. The 2D step() above stays the WebGL-off fallback, untouched.

  // Franek's pickup/attack reference point: the centre of his 3D collision box.
  function playerPoint3d() {
    return { x: franek.x, y: franek.y + PLAYER_HEIGHT / 2, z: franek.z };
  }

  // The boss floats above the arena floor in the 2D data (y-down); in 3D its
  // centre sits at the same height above the ground plane and roams the depth
  // axis with it (#289).
  function bossPoint3d(boss) {
    return { x: boss.x, y: GROUND_Y - boss.y, z: boss.z || 0 };
  }

  // Damage variant of hurtFranek for the y-up 3D state (knockback hop is +vy).
  function hurtFranek3d() {
    if (!takeDamage(health)) return;
    hurtSeq++; // edge for the 3D screen shake + spark burst (#267)
    setAnimation(franek, "damage");
    hurtTimer = 0.4;
    franek.vy = 400; // small knockback hop (y-up)
    flash = { t: 0.3, color: "255, 90, 90" };
    audio.play("hit");
  }

  function step3d(dt) {
    elapsed += dt;

    // Death sequence: play the death anim, then respawn at the checkpoint (#293).
    if (deathTimer > 0) {
      deathTimer -= dt;
      updateAnimation(franek, dt);
      if (deathTimer <= 0) {
        franek.x = respawn.x;
        franek.y = respawn.y;
        franek.z = respawn.z;
        franek.vx = 0;
        franek.vy = 0;
        franek.vz = 0;
        franek.onGround = false;
        reviveHealth(health);
        setAnimation(franek, "idle");
        if (bossFight) resetBossForRespawn(bossFight.boss); // the duel continues (#269)
      }
      return;
    }

    if (input.consumeJump()) jumpBuffer = 0.12; // buffered jump intent (forgiving for kids)
    jumpBuffer = Math.max(0, jumpBuffer - dt);

    // Camera orbit: held Q/E keys + pointer/touch deltas; wheel dollies (#293).
    const orb = input.consumeOrbit();
    orbitCamera3d(cam3d, orb.yaw + input.orbitKeys() * ORBIT_KEY_RATE * dt, orb.pitch);
    dollyCamera3d(cam3d, input.consumeDolly());

    // Movement is camera-relative: screen-up (vector.y = -1) is "away from the
    // camera" (+moveZ), screen-right is +moveX — controller3d rotates by camYaw.
    const vec = input.state.vector;
    const events = stepController3d(
      franek,
      { moveX: vec.x, moveZ: -vec.y, camYaw: cam3d.yaw, jump: jumpBuffer > 0 },
      dt,
      world3d
    );
    if (events.jumped) {
      jumpBuffer = 0;
      audio.play("jump");
    }
    if (events.landed) breakCombo(score); // airborne chain ends on touchdown

    // Keep Franek inside the board corridor (x from the level, z from the world).
    const b = world3d.bounds;
    if (franek.x < b.minX) {
      franek.x = b.minX;
      franek.vx = 0;
    } else if (franek.x > b.maxX) {
      franek.x = b.maxX;
      franek.vx = 0;
    }
    if (franek.z < b.minZ) {
      franek.z = b.minZ;
      franek.vz = 0;
    } else if (franek.z > b.maxZ) {
      franek.z = b.maxZ;
      franek.vz = 0;
    }

    platformerAnimation(franek, vec.x, events.landed);
    updateAnimation(franek, dt);

    // Action-button attack (#291): a swing that defeats tumours inside the cone.
    if (input.consumeAction() && attackTimer <= 0) {
      attackTimer = ATTACK_DURATION;
      setAnimation(franek, "attack");
      const attacker = Object.assign(playerPoint3d(), { facing: franek.facing });
      for (const e of enemies) {
        if (!e.alive) continue;
        if (attackConeHit(attacker, { x: e.x, y: e.y, z: e.z, r: e.r })) defeatEnemy(e);
      }
      // The swing also reaches the boss (#269/#289) — power-ups and stomps stay relevant.
      if (bossFight && bossFight.boss.alive) {
        const bp = bossPoint3d(bossFight.boss);
        if (attackConeHit(attacker, { x: bp.x, y: bp.y, z: bp.z, r: bossFight.boss.hw })) {
          hurtBoss(BOSS_DAMAGE.attack, "attack");
        }
      }
    }
    if (attackTimer > 0) {
      attackTimer -= dt;
      if (attackTimer <= 0 && franek.anim.state === "attack") releaseCombatAnim();
    }
    if (hurtTimer > 0) {
      hurtTimer -= dt;
      if (hurtTimer <= 0 && franek.anim.state === "damage") releaseCombatAnim();
    }

    // Tumour AI + contact resolution (#291): patrol/chase/retreat in space,
    // Mario-style stomp from above, damage on any other overlap.
    stepEnemies3d(enemies, dt, playerPoint3d(), b, world3d.terrainHeight);
    for (const e of enemies) {
      if (!e.alive) continue;
      const outcome = resolveEnemyContact3d(franek, e);
      if (outcome === "stomp") {
        applyStomp3d(franek, e); // bounce UP; the tumour is defeated
        defeatFeedback(e, true);
      } else if (outcome === "damage" && !isInvincible(powerups) && health.invuln <= 0) {
        hurtFranek3d();
        if (isDead(health)) {
          setAnimation(franek, "death");
          deathTimer = 1.0; // let the death anim play before respawning
          return;
        }
      }
    }

    // Boss finale (#269, 3D rebuild #289): the same HP/phase machine as 2D —
    // but now in the full 3D space. Franek's depth feeds the hover/dash so the
    // boss circles and strikes on both horizontal axes; the arena bounds keep it
    // inside the duel space; summons land near the boss at his own depth.
    if (bossFight && bossFight.boss.alive) {
      const boss = bossFight.boss;
      const bossEvents = stepBoss(boss, dt, {
        franek: { x: franek.x, z: franek.z },
        bounds: {
          minX: 120,
          maxX: level.worldW - 120,
          minZ: b.minZ + 50,
          maxZ: b.maxZ - 50,
        },
        minionsAlive: () => enemies.reduce((n, e) => n + (e.alive ? 1 : 0), 0),
        spawnMinion: (bo) => {
          const side = franek.x < bo.x ? -1 : 1;
          const x = Math.min(Math.max(160, bo.x + side * 180), level.worldW - 160);
          const zSide = franek.z < (bo.z || 0) ? -1 : 1;
          const z = Math.min(Math.max(b.minZ + 60, (bo.z || 0) + zSide * 120), b.maxZ - 60);
          enemies.push(
            createEnemy3d("small", x, 0, z, [
              { x: 140, z },
              { x: level.worldW - 140, z },
            ])
          );
        },
      });
      for (const ev of bossEvents) {
        if (ev.type === "summon") {
          toast = { t: 1.5, text: "Cień przywołuje nowotwory!" };
          audio.play("powerup");
        }
      }
      const bp = bossPoint3d(boss);
      const outcome = boss.vulnerable
        ? null // the stunned boss is harmless (#269)
        : resolveEnemyContact3d(franek, { x: bp.x, y: bp.y, z: bp.z, r: boss.hw, hh: boss.hh, alive: boss.alive });
      if (outcome === "stomp") {
        franek.vy = STOMP_BOUNCE_3D; // Mario-style bounce off the boss
        particles.push({ x: bp.x, y: bp.y, t: 0, color: "154, 140, 255" });
        hurtBoss(BOSS_DAMAGE.stomp, "stomp");
      } else if (outcome === "damage" && !isInvincible(powerups) && health.invuln <= 0) {
        hurtFranek3d();
        if (isDead(health)) {
          setAnimation(franek, "death");
          deathTimer = 1.0;
        }
      }
    }

    // Pickups by radius (#291) — leukocytes, power-ups and checkpoints activate
    // from ANY direction, replacing the 2D rect overlap tests.
    const pp = playerPoint3d();
    world3d.leukocytes.forEach((l, i) => {
      if (!collected.has(i) && pickupHit(pp, l)) {
        collected.add(i);
        collectPoints(score, scoreMultiplier(powerups));
        audio.play("collect");
      }
    });
    // Power-ups (#285): the explorable worlds carry their own typed power-up
    // list on the world (position + type seated on the terrain).
    world3d.powerups.forEach((p, i) => {
      if (collectedPowerups.has(i)) return;
      if (!pickupHit(pp, p)) return;
      collectedPowerups.add(i);
      const effect = applyPowerup(powerups, p.type);
      audio.play("powerup");
      toast = { t: 1.6, text: POWERUP_LABELS[p.type] };
      if (effect.kind === "vaccine") {
        // Szczepionka cleanses every tumour on the board.
        for (const e of enemies) {
          if (!e.alive) continue;
          e.alive = false;
          score.score += ENEMY_BASE_POINTS[e.type] * scoreMultiplier(powerups);
          defeatFeedback(e, false);
        }
        audio.play("hit");
        flash = { t: 0.35, color: "120, 230, 140" };
        if (bossFight && bossFight.boss.alive) hurtBoss(BOSS_DAMAGE.vaccine, "vaccine");
      } else if (effect.kind === "shield") {
        flash = { t: 0.25, color: "110, 200, 255" };
      } else {
        flash = { t: 0.25, color: "255, 217, 59" };
      }
    });

    // Timers (#9) — identical to the 2D path.
    stepPowerups(powerups, dt);
    stepHealth(health, dt);
    for (const pt of particles) pt.t += dt;
    particles = particles.filter((pt) => pt.t < 0.5);
    if (toast.t > 0) toast.t -= dt;
    if (flash.t > 0) flash.t -= dt;

    // Checkpoints — entering the radius moves the respawn point there (#291).
    world3d.checkpoints.forEach((c, i) => {
      if (pickupHit(pp, c)) {
        if (i !== activeCheckpoint) audio.play("checkpoint"); // only on a new activation
        activeCheckpoint = i;
        respawn = { x: c.x, y: c.y, z: c.z };
      }
    });

    // Exploration zones (#288): entering a named zone marks it explored (HUD goal
    // progress) and may trigger its landmark discovery dialogue — once per run.
    if (world3d.zones && world3d.zones.length && deathTimer <= 0) {
      for (const z of world3d.zones) {
        if (visitedZones.has(z.name)) continue;
        const dx = franek.x - z.x;
        const dz = franek.z - z.z;
        if (dx * dx + dz * dz > z.r * z.r) continue;
        visitedZones.add(z.name);
        maybeShowLandmark(z.name);
      }
    }

    // Goal — advance to the next level, or finish the run on the last one.
    // Same campaign hand-off as 2D (goalResolver → runCampaign, #270).
    if (world3d.goal && pickupHit(pp, world3d.goal)) {
      const next = nextLevelIndex(levelIndex);
      if (goalResolver) {
        const resolve = goalResolver;
        goalResolver = null;
        if (next == null) finished = true;
        resolve(next);
      } else if (next == null) {
        finished = true;
      } else {
        loadLevel(next);
      }
      return;
    }

    // TPP camera follow (#292): smooth orbit around Franek, terrain-aware.
    updateCamera3d(cam3d, { x: franek.x, y: franek.y, z: franek.z }, dt, world3d.terrainHeight);
  }

  // Landmark discovery dialogue (#288): pause the loop, show the scene, resume.
  // Only during an active campaign — never behind another overlay, never after
  // the campaign was aborted (test hooks) or the run finished. The pause is
  // deferred to a microtask: calling pause() synchronously inside step() would
  // be undone by frame()'s trailing requestAnimationFrame re-schedule, leaving
  // a stale rafId that makes the later start() a no-op (Franek frozen forever).
  function maybeShowLandmark(zoneName) {
    if (!storyUI || storyUI.isActive() || campaignAborted || finished) return;
    const ch = CHAPTERS[levelIndex];
    const lm = ch ? findLandmark(ch.id, zoneName) : null;
    if (!lm || shownLandmarks.has(lm.zone)) return;
    shownLandmarks.add(lm.zone);
    queueMicrotask(() => {
      if (campaignAborted || storyUI.isActive()) return;
      pause();
      storyUI.showLandmark(lm).then(() => {
        if (!campaignAborted && !storyUI.isActive()) start();
      });
    });
  }

  // --- combat helpers (#9) ---------------------------------------------------

  // Apply damage to the boss (#269) and react to phase changes / defeat.
  function hurtBoss(amount, source) {
    if (!bossFight || !bossFight.boss.alive) return;
    const r = damageBoss(bossFight.boss, amount, source);
    audio.play("hit");
    flash = { t: 0.25, color: "154, 140, 255" };
    if (r.phaseChanged) {
      toast = { t: 1.8, text: `Faza ${r.newPhase}: ${PHASE_LABELS[r.newPhase]}` };
      flash = { t: 0.35, color: "195, 182, 255" };
    }
    if (r.killed) onBossDefeated();
  }

  // The boss HP bar is empty — hand the victory back to the campaign loop (#269).
  function onBossDefeated() {
    const resolve = bossFight.resolver;
    bossFight.resolver = null;
    finished = true; // freeze the board behind the finale dialogues (#269)
    audio.play("checkpoint");
    particles.push({ x: bossFight.boss.x, y: bossFight.boss.y, t: 0, color: "255, 217, 59" });
    if (resolve) resolve("victory");
  }

  // Award points for a defeated tumour and spawn its poof feedback.
  function defeatEnemy(e) {
    e.alive = false;
    score.score += ENEMY_BASE_POINTS[e.type] * scoreMultiplier(powerups);
    defeatFeedback(e, false);
    audio.play("hit");
  }

  // Visual poof where a tumour was defeated; `stomp` also awards the points
  // (applyStomp already handled the bounce and the defeat flag).
  function defeatFeedback(e, stomp) {
    e.lastDefeat = stomp ? "stomp" : "attack"; // 3D squash-vs-poof feedback (#266)
    if (stomp) {
      score.score += ENEMY_BASE_POINTS[e.type] * scoreMultiplier(powerups);
      audio.play("hit");
    }
    particles.push({ x: e.x, y: e.y, t: 0, color: "190, 120, 220" });
  }

  // Franek takes one heart of damage: knockback, damage anim, red flash.
  function hurtFranek() {
    if (!takeDamage(health)) return;
    hurtSeq++; // edge for the 3D screen shake + spark burst (#267)
    setAnimation(franek, "damage");
    hurtTimer = 0.4;
    franek.vy = -400; // small knockback hop
    flash = { t: 0.3, color: "255, 90, 90" };
    audio.play("hit");
  }

  // Leave a locked combat state (attack/damage) back to the ambient anim.
  function releaseCombatAnim() {
    const next = !franek.onGround ? "jump" : input.state.vector.x !== 0 ? "run" : "idle";
    setAnimation(franek, next);
  }

  function draw() {
    // 3D mode (#264): the WebGL canvas behind draws the world; this 2D canvas
    // stays transparent on top for the HUD, joystick and hit flash only.
    if (use3D()) {
      ctx.clearRect(0, 0, boardW, boardH);
      r3d.sync({
        franek,
        enemies,
        collected,
        collectedPowerups,
        activeCheckpoint,
        elapsed,
        dt: lastDt,
        hurtSeq, // drives the shake/burst edge in render3d (#267)
        boss: bossFight ? bossFight.boss : null, // boss mesh + state feedback (#269)
        scene3d: true, // positions are already scene coords (y-up, free z) (#293)
        cam3d: cam3d
          ? {
              x: cam3d.x,
              y: cam3d.y,
              z: cam3d.z,
              look: cameraLookAt({ x: franek.x, y: franek.y, z: franek.z }),
            }
          : null,
      });
      r3d.render();
    } else {
      ctx.fillStyle = "#0b1020";
      ctx.fillRect(0, 0, boardW, boardH);
      const cam = camera();
      if (gfx) {
        const { atlas, renderer } = gfx;
        renderer.drawParallax(cam.x, cam.y, boardW, boardH);
        ctx.save();
        ctx.translate(-cam.x, -cam.y);
        drawLevelWorld(renderer);
        drawBoss(); // world-space shadow duelant in 2D mode (#269)
        drawFranekSprite(renderer, atlas);
        ctx.restore();
      }
    }
    drawHud();
    drawBossHud(); // screen-space HP bar + phase/telegraph warnings (#269)
    drawJoystick();
    drawActionButton();
  }

  // Platforms (tiled atlas cells), leukocytes, checkpoints and the goal, in world space.
  function drawLevelWorld(renderer) {
    const scale = spriteScale(boardW, boardH);
    for (const p of level.platforms) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(p.x, p.y, p.w, p.h);
      ctx.clip();
      for (let tx = p.x; tx < p.x + p.w; tx += 32) {
        for (let ty = p.y; ty < p.y + p.h; ty += 32) {
          renderer.drawFrame("tile_platform", tx + 16, ty + 16, 1);
        }
      }
      ctx.restore();
    }

    // Leukocytes — friendly white blood cells with a soft violet nucleus.
    level.leukocytes.forEach((l, i) => {
      if (collected.has(i)) return;
      const bob = Math.sin(elapsed * 3 + i) * 4;
      ctx.save();
      ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
      ctx.beginPath();
      ctx.arc(l.x, l.y + bob, 11 * (scale / 3), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#8f6bb5";
      ctx.beginPath();
      ctx.arc(l.x, l.y + bob, 4.5 * (scale / 3), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // Checkpoints — flag poles; gold once activated.
    level.checkpoints.forEach((c, i) => {
      const active = i <= activeCheckpoint;
      ctx.save();
      ctx.strokeStyle = active ? "#ffd93b" : "#8f6bb5";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(c.x + c.w / 2, c.y + c.h);
      ctx.lineTo(c.x + c.w / 2, c.y);
      ctx.stroke();
      ctx.fillStyle = active ? "#ffd93b" : "#6b5a8e";
      ctx.beginPath();
      ctx.moveTo(c.x + c.w / 2, c.y);
      ctx.lineTo(c.x + c.w / 2 + 26, c.y + 10);
      ctx.lineTo(c.x + c.w / 2, c.y + 20);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    });

    // Goal — pulsing golden ring (the way to the next organ).
    const gx = level.goal.x + level.goal.w / 2;
    const gy = level.goal.y + level.goal.h / 2;
    const pulse = 1 + Math.sin(elapsed * 4) * 0.12;
    ctx.save();
    ctx.strokeStyle = "#ffd93b";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(gx, gy, 34 * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = "#ffd93b";
    ctx.beginPath();
    ctx.arc(gx, gy, 26 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    drawEnemies(renderer);
    drawPowerups();
    drawParticles();
  }

  // Cień / Nokturn (#269) — a layered shadow figure: dark body, violet rim,
  // glowing eyes and dripping tendrils. The telegraph state adds a charging
  // ring; the vulnerability window sinks the body and glows gold. World-space,
  // 2D mode only — the 3D renderer draws its own boss mesh (render3d.js).
  function drawBoss() {
    const boss = bossFight && bossFight.boss;
    if (!boss || !boss.alive) return;
    const t = boss.animTime;
    const bob = Math.sin(t * 2.2) * 6;
    const sink = boss.vulnerable ? 18 : 0;
    ctx.save();
    ctx.translate(boss.x, boss.y + bob + sink);
    // Telegraph charge ring — the readable "he is about to strike" warning.
    if (boss.state === "telegraph") {
      ctx.strokeStyle = "#ff6b6b";
      ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t * 24);
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(0, 0, boss.hw + 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // Body — a radial-gradient shadow blob (white flash on hit, gold when stunned).
    const bodyGrad = ctx.createRadialGradient(0, -8, 6, 0, 0, boss.hw + 8);
    if (boss.vulnerable) {
      bodyGrad.addColorStop(0, "#ffe9a8");
      bodyGrad.addColorStop(1, "#8a6d1f");
    } else {
      bodyGrad.addColorStop(0, boss.hitFlash > 0 ? "#ffffff" : "#3a2f5c");
      bodyGrad.addColorStop(1, "#0d0a1a");
    }
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, boss.hw, boss.hh, 0, 0, Math.PI * 2);
    ctx.fill();
    // Violet rim so the silhouette reads on bright lung scenes.
    ctx.strokeStyle = boss.vulnerable ? "#ffd93b" : "#9a8cff";
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.globalAlpha = 1;
    // Eyes — two glowing points facing Franek.
    const eyeX = boss.dir * 8;
    ctx.fillStyle = boss.vulnerable ? "#b98a2f" : "#c3b6ff";
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(eyeX + s * 10, -12, 4.5, 7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Shadow tendrils dripping from the base.
    ctx.fillStyle = "rgba(13, 10, 26, 0.8)";
    for (let i = -2; i <= 2; i++) {
      const len = 14 + Math.sin(t * 3 + i * 1.7) * 6;
      ctx.beginPath();
      ctx.ellipse(i * 12, boss.hh - 4 + len / 2, 5, len / 2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Boss HP bar (#269) — top centre under the level name: name + phase label,
  // a segmented gradient bar and the telegraph/vulnerable warnings. Screen-space,
  // so it works in both the 2D and the 3D render modes.
  function drawBossHud() {
    const boss = bossFight && bossFight.boss;
    if (!boss || !boss.alive) return;
    const t = hudTheme();
    const w = Math.min(420, boardW - 48);
    const x = (boardW - w) / 2;
    const y = 46;
    ctx.save();
    ctx.textBaseline = "top";
    ctx.textAlign = "center";
    ctx.font = "700 13px system-ui, sans-serif";
    ctx.fillStyle = "#c3b6ff";
    ctx.shadowColor = "rgba(0, 0, 0, 0.7)";
    ctx.shadowBlur = 6;
    ctx.fillText(`${boss.name} — faza ${boss.phase}: ${PHASE_LABELS[boss.phase]}`, boardW / 2, y);
    ctx.shadowBlur = 0;
    const barY = y + 18;
    hudPill(x - 4, barY - 4, w + 8, 18, t);
    const frac = Math.max(0, boss.hp / boss.maxHp);
    ctx.fillStyle = "rgba(154, 140, 255, 0.25)";
    ctx.fillRect(x, barY, w, 10);
    const grad = ctx.createLinearGradient(x, 0, x + w, 0);
    grad.addColorStop(0, boss.vulnerable ? "#ffd93b" : "#9a8cff");
    grad.addColorStop(1, boss.vulnerable ? "#ff9d6b" : "#5b4b8a");
    ctx.fillStyle = grad;
    ctx.fillRect(x, barY, w * frac, 10);
    if (boss.state === "telegraph") {
      ctx.fillStyle = "#ff6b6b";
      ctx.font = "700 15px system-ui, sans-serif";
      ctx.fillText("⚠ Cień szykuje cios!", boardW / 2, barY + 16);
    } else if (boss.vulnerable) {
      ctx.fillStyle = "#ffd93b";
      ctx.font = "700 15px system-ui, sans-serif";
      ctx.fillText("✦ Cień jest bezbronny — atakuj!", boardW / 2, barY + 16);
    }
    ctx.restore();
  }

  // Tumours (#9) — wobbly atlas sprites; a shielded Franek gets a cyan ring.
  function drawEnemies(renderer) {
    const scale = spriteScale(boardW, boardH);
    const enemyAnims = gfx ? gfx.atlas.enemies : null;
    if (!enemyAnims) return;
    for (const e of enemies) {
      if (!e.alive) continue;
      const anim = enemyAnims[e.type];
      const idx = enemyFrameIndex(e, anim.fps);
      renderer.drawFrame(
        anim.frames[idx],
        e.x,
        e.y,
        scale * (e.type === "big" ? 1.3 : e.type === "medium" ? 1.1 : 1),
        e.dir < 0
      );
    }
  }

  // Power-ups (#9) — floating icons with a soft glow, bobbing like leukocytes.
  function drawPowerups() {
    const scale = spriteScale(boardW, boardH);
    (level.powerups || []).forEach((p, i) => {
      if (collectedPowerups.has(i)) return;
      const bob = Math.sin(elapsed * 3 + i * 2) * 4;
      ctx.save();
      ctx.translate(p.x, p.y + bob);
      // glow
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = POWERUP_GLOW[p.type];
      ctx.beginPath();
      ctx.arc(0, 0, 20 * (scale / 3), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.font = `${Math.round(18 * (scale / 3))}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(POWERUP_ICONS[p.type], 0, 1);
      ctx.restore();
    });
  }

  // Poof rings where tumours were defeated (#9).
  function drawParticles() {
    for (const pt of particles) {
      const k = pt.t / 0.5;
      ctx.save();
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = `rgb(${pt.color})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 10 + k * 46, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawFranekSprite(renderer, atlas) {
    const anim = atlas.animations[franek.anim.state];
    const idx = animFrameIndex(franek.anim.time, anim.fps, anim.frames.length, anim.loop);
    renderer.drawFrame(
      anim.frames[idx],
      franek.x,
      franek.y - 16 * (spriteScale(boardW, boardH) / 3), // sprite sits on the hitbox feet
      spriteScale(boardW, boardH),
      franek.facing < 0
    );
    // Shield ring (#9) while a tarcza is active.
    if (isInvincible(powerups)) {
      ctx.save();
      ctx.strokeStyle = "#6ec8ff";
      ctx.globalAlpha = 0.55 + Math.sin(elapsed * 8) * 0.2;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(franek.x, franek.y - 10, 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // HUD palette follows the EthOS light/dark theme (#267 AC3): glass pills keep
  // every row readable on any organ scene, in both themes.
  function hudTheme() {
    const dark =
      typeof document !== "undefined" &&
      document.documentElement &&
      document.documentElement.classList.contains("dark");
    return dark
      ? { panel: "rgba(2, 6, 23, 0.62)", border: "rgba(148, 163, 184, 0.28)", text: "#e2e8f0" }
      : { panel: "rgba(248, 250, 252, 0.85)", border: "rgba(100, 116, 139, 0.35)", text: "#1f2430" };
  }

  function hudPill(x, y, w, h, t) {
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, 9);
    else ctx.rect(x, y, w, h);
    ctx.fillStyle = t.panel;
    ctx.fill();
    ctx.strokeStyle = t.border;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function drawHud() {
    const t = hudTheme();
    ctx.save();
    ctx.textBaseline = "top";

    // Left stats column — one glass panel behind Punkty / hearts / leukocytes /
    // combo / power-up timers so contrast holds on bright and dark scenes alike.
    const rows = [];
    rows.push({ text: `Punkty: ${score.score}`, color: t.text, font: "700 18px system-ui, sans-serif" });
    // Hearts (#9) — Franek's remaining HP.
    let hearts = "";
    for (let i = 0; i < MAX_HP; i++) hearts += i < health.hp ? "♥" : "♡";
    rows.push({ text: hearts, color: health.hp <= 1 ? "#ff6b6b" : t.text, font: "600 18px system-ui, sans-serif" });
    rows.push({ text: `Leukocyty: ${collected.size}/${level.leukocytes.length}`, color: t.text, font: "600 18px system-ui, sans-serif" });
    // Exploration goal (#288) — the active chapter's goal with live progress
    // (leukocytes collected or zones visited). Hidden in the boss arena, which
    // is a duel, not an exploration.
    const explCh = CHAPTERS[levelIndex];
    if (explCh && explCh.exploration && !level.arena && !bossFight) {
      const prog = explorationProgress(explCh, { leukocytes: collected.size, zones: visitedZones.size });
      rows.push({
        text: prog.complete
          ? `Cel: ${explCh.exploration.label} ✓`
          : `Cel: ${explCh.exploration.label} ${prog.have}/${prog.target}`,
        color: prog.complete ? "#7be38b" : t.text,
        font: "600 15px system-ui, sans-serif",
      });
    }
    if (score.combo > 1) {
      rows.push({ text: `Combo ×${score.combo}!`, color: "#ffd93b", font: "700 18px system-ui, sans-serif" });
    }
    // Active power-up timers (#9).
    if (isInvincible(powerups)) {
      rows.push({ text: `🛡 tarcza ${Math.ceil(powerups.shield)}s`, color: "#6ec8ff", font: "600 18px system-ui, sans-serif" });
    }
    if (powerups.super > 0) {
      rows.push({ text: `⭐ super leukocyt ×2 · ${Math.ceil(powerups.super)}s`, color: "#ffd93b", font: "600 18px system-ui, sans-serif" });
    }

    const padX = 12;
    const rowH = 24;
    let panelW = 0;
    for (const row of rows) {
      ctx.font = row.font;
      panelW = Math.max(panelW, ctx.measureText(row.text).width);
    }
    const panelX = 12;
    const panelY = 10;
    hudPill(panelX, panelY, panelW + padX * 2, rows.length * rowH + 12, t);
    let ry = panelY + 7;
    for (const row of rows) {
      ctx.font = row.font;
      ctx.fillStyle = row.color;
      ctx.fillText(row.text, panelX + padX, ry);
      ry += rowH;
    }

    // Level name — centred pill, same theme treatment (#267).
    ctx.font = "600 15px system-ui, sans-serif";
    const nameW = ctx.measureText(level.name).width;
    hudPill(boardW / 2 - nameW / 2 - 12, 10, nameW + 24, 27, t);
    ctx.textAlign = "center";
    ctx.fillStyle = t.text;
    ctx.fillText(level.name, boardW / 2, 16);
    ctx.textAlign = "left";

    if (audio.isMuted()) { // mute indicator (#8) — toggled with the M key
      ctx.textAlign = "right";
      ctx.fillStyle = t.text;
      ctx.fillText("🔇 (M)", boardW - 16, 12);
      ctx.textAlign = "left";
    }
    if (toast.t > 0) {
      // Kid-friendly power-up label (#9) — gold with a dark halo stays readable
      // on both themes and every organ scene.
      ctx.textAlign = "center";
      ctx.globalAlpha = Math.min(1, toast.t);
      ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
      ctx.shadowBlur = 8;
      ctx.fillStyle = "#ffd93b";
      ctx.font = "700 28px system-ui, sans-serif";
      ctx.fillText(toast.text, boardW / 2, 60);
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
      ctx.textAlign = "left";
    }
    if (finished) {
      // Dim the whole board behind the finish text so it reads on any scene.
      ctx.fillStyle = "rgba(2, 6, 23, 0.55)";
      ctx.fillRect(0, 0, boardW, boardH);
      ctx.textAlign = "center";
      ctx.fillStyle = "#ffd93b";
      ctx.font = "700 34px system-ui, sans-serif";
      ctx.fillText("Brawo, Franek! Całe ciało jest zdrowe!", boardW / 2, boardH / 2 - 40);
      ctx.font = "600 20px system-ui, sans-serif";
      ctx.fillStyle = "#ffffff";
      ctx.fillText(`Konkowe punkty: ${score.score} · Najdłuższe combo: ×${score.bestCombo}`, boardW / 2, boardH / 2 + 10);
    }
    ctx.restore();

    // Full-screen hit/power-up flash (#9).
    if (flash.t > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.35, flash.t);
      ctx.fillStyle = `rgb(${flash.color})`;
      ctx.fillRect(0, 0, boardW, boardH);
      ctx.restore();
    }

    // Level transition fade (#267): a quick black fade-in over the freshly
    // loaded board — the 3D dolly/cross-fade lands underneath it.
    if (fadeT > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, fadeT / FADE_DURATION);
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, boardW, boardH);
      ctx.restore();
      fadeT = Math.max(0, fadeT - lastDt);
    }
  }

  // Faint action-button hint on touch devices (the hit zone lives in src/input.js).
  function drawActionButton() {
    if (!("ontouchstart" in window)) return;
    const cx = boardW - 90;
    const cy = boardH - 110;
    ctx.save();
    ctx.globalAlpha = 0.25;
    ctx.strokeStyle = "#4fc3f7";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 64, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawJoystick() {
    const t = input.state.touch;
    if (!t) return;
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = "#4fc3f7";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(t.originX, t.originY, 60, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#4fc3f7";
    ctx.beginPath();
    ctx.arc(t.originX + t.dx, t.originY + t.dy, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function frame(now) {
    if (paused) return;
    const dt = computeDelta(lastTime, now);
    lastTime = now;
    lastDt = dt;
    input.update();
    if (!finished) step(dt);
    draw();
    rafId = requestAnimationFrame(frame);
  }

  function start() {
    if (rafId != null) return;
    paused = false;
    lastTime = null; // avoid a huge dt on resume
    rafId = requestAnimationFrame(frame);
  }

  function pause() {
    paused = true;
    if (rafId != null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function onVisibility() {
    if (document.hidden) pause();
    else if (!storyUI || !storyUI.isActive()) start(); // never resume behind a story overlay (#270)
  }

  // Autoplay policy: the AudioContext may only start after a user gesture (#8).
  function onFirstGesture() {
    audio.unlock();
    window.removeEventListener("pointerdown", onFirstGesture);
    window.removeEventListener("keydown", onFirstGesture);
  }

  function onKeyDown(e) {
    if (e.code === "KeyM") audio.toggleMute(); // mute toggle (#8)
  }

  async function boot() {
    resize();
    input.attach();
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pointerdown", onFirstGesture);
    window.addEventListener("keydown", onFirstGesture);
    window.addEventListener("keydown", onKeyDown);
    try {
      const { atlas, image } = await loadAtlas();
      gfx = { atlas, image, renderer: createRenderer(ctx, atlas, image) };
      console.info(`[gfx] atlas loaded: ${atlas.width}×${atlas.height}, ${Object.keys(atlas.frames).length} frames`);
    } catch (err) {
      // Serve over http(s) (npm run serve); file:// cannot fetch the atlas.
      console.error("[gfx] atlas load failed — running without graphics:", err);
    }
    start();
    if (storyUI) runCampaign(); // pauses immediately and shows the intro (#270)
  }

  return {
    boot,
    resize,
    pause,
    start,
    getBoard: () => ({ w: boardW, h: boardH }),
    getFranek: () => franek,
    getRun: () => ({ levelIndex, level, score, collected, finished, enemies, powerups, health, deathTimer, world3d }),
    getBoss: () => (bossFight ? bossFight.boss : null), // boss state for smoke/tests (#269)
    // Test hooks (#269 AC3): let the Playwright smoke enter the arena directly
    // and simulate damage/victory without playing all three boards.
    testHooks: {
      enterBossArena() {
        campaignAborted = true;
        if (storyUI) storyUI.destroy(); // resolves any open scene ("skip")
        runBossFinale({ withIntro: false }); // runs on until the victory dialogue
      },
      damageBoss(amount = 10) {
        if (!bossFight || !bossFight.boss.alive) return null;
        hurtBoss(amount, "test");
        return bossFight.boss.hp;
      },
      // Test hook (#289 AC3): force the defeat → respawn path in the arena —
      // drains the hearts and starts the death sequence exactly like a real hit,
      // so the smoke can pin "porażka wraca do checkpointu, boss trzyma HP".
      killFranek() {
        health.invuln = 0;
        health.hp = 1;
        if (takeDamage(health) && isDead(health)) {
          setAnimation(franek, "death");
          deathTimer = 1.0;
          return true;
        }
        return false;
      },
    },
    is3D: () => use3D(), // true while the WebGL renderer drives the board (#266 smoke evidence)
    // Test hook (#294): rendered platform boxes in scene space — the Playwright
    // smoke pins them against world3d obstacles (rendered top == collision top).
    getRenderedPlatforms: () => (r3d && r3d.ok ? r3d.getPlatformGeometry() : []),
    getAudio: () => audio, // SFX API (#8/#9) — play("powerup") fires on power-up pickups
    getProgress: () => progress, // story progress store (#270) — smoke/tests read saved stages
    isStoryActive: () => !!(storyUI && storyUI.isActive()), // overlay visible (#270)
    // Exploration goal hook (#288): the active chapter's goal + live progress,
    // or null outside a campaign chapter (boss arena / no story).
    getExploration: () => {
      const ch = CHAPTERS[levelIndex];
      if (!ch || !ch.exploration || level.arena) return null;
      const prog = explorationProgress(ch, { leukocytes: collected.size, zones: visitedZones.size });
      return { chapterId: ch.id, label: ch.exploration.label, kind: ch.exploration.kind, ...prog };
    },
  };
}

// Browser entry point only — never runs under Node (tests import the pure parts).
if (typeof window !== "undefined" && typeof document !== "undefined") {
  const canvas = document.getElementById("game");
  if (canvas) {
    const game = createGame(canvas);
    window.__franekGame = game; // test hook for Playwright UI verification
    game.boot();
  }
}