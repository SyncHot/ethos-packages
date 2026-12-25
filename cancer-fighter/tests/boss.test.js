// Boss finale tests (#269) — headless: the whole Cień/Nokturn duel is pure
// (src/boss.js), so phases, telegraphs, summons, damage sources and the victory
// transition are testable without a DOM or a frame loop. The scene ordering of
// the finale (duel intro → victory → ending) is pinned through story-ui's pure
// builder, mirroring tests/story-ui.test.js for the campaign arc.
import test from "node:test";
import assert from "node:assert/strict";

import {
  BOSS_MAX_HP,
  BOSS_DAMAGE,
  BOSS_ARENA,
  MAX_MINIONS,
  PHASE_LABELS,
  createBoss,
  stepBoss,
  bossBox,
  resolveBossContact,
  damageBoss,
  resetBossForRespawn,
  phaseForHp,
  aabbOverlap,
} from "../src/boss.js";
import { GROUND_Y } from "../src/levels.js";
import { buildBossFinaleScenes } from "../src/story-ui.js";
import { BOSS_FIGHT, ENDING, SPEAKERS } from "../src/story.js";

// Minimal Franek stub — the contact resolver only reads x/y/hw/hh/vy; `z` is
// passed only for the 3D tests (#289), where stepBoss reads franek.z.
function franekStub(x, y, vy = 0, z = null) {
  const f = { x, y, hw: 12, hh: 15, vx: 0, vy };
  if (z != null) f.z = z;
  return f;
}

// Step the boss for `seconds` in fixed ticks, collecting every event.
function runBoss(boss, seconds, ctx = {}, tick = 0.05) {
  const events = [];
  for (let t = 0; t < seconds; t += tick) {
    events.push(...stepBoss(boss, tick, ctx));
  }
  return events;
}

test("phase thresholds map HP to three readable phases", () => {
  assert.equal(phaseForHp(BOSS_MAX_HP), 1);
  assert.equal(phaseForHp(Math.ceil(BOSS_MAX_HP * 0.6) + 1), 1); // just above the line
  assert.equal(phaseForHp(Math.floor(BOSS_MAX_HP * 0.6)), 2);
  assert.equal(phaseForHp(Math.floor(BOSS_MAX_HP * 0.3) + 1), 2);
  assert.equal(phaseForHp(Math.floor(BOSS_MAX_HP * 0.3)), 3);
  assert.equal(phaseForHp(0), 3);
  // One identity per phase — the HUD/toasts name them.
  for (const p of [1, 2, 3]) {
    assert.ok(PHASE_LABELS[p] && PHASE_LABELS[p].length > 3, `phase ${p} needs a label`);
  }
});

test("attack cycle is readable: telegraph always precedes the attack", () => {
  const boss = createBoss({ x: 1200 });
  const ctx = { franek: franekStub(200, GROUND_Y - 15), bounds: { minX: 120, maxX: 1680 } };
  const events = runBoss(boss, 8, ctx);
  const kinds = events.map((e) => e.type);
  assert.ok(kinds.includes("telegraph"), "the boss must telegraph its attacks");
  assert.ok(kinds.includes("attack-start"), "the boss must attack");
  // Every attack-start is preceded by a telegraph (no un-telegraphed strikes).
  let seenTelegraph = false;
  for (const ev of events) {
    if (ev.type === "telegraph") seenTelegraph = true;
    if (ev.type === "attack-start") assert.ok(seenTelegraph, "attack without a telegraph");
  }
  // The cycle returns to idle — the fight never wedges.
  assert.ok(kinds.includes("idle"), "the cycle must return to idle");
});

test("phase 2 summons small tumours on its own timer, capped at MAX_MINIONS", () => {
  const boss = createBoss({ x: 1200 });
  damageBoss(boss, 40); // hp 50 → phase 2
  assert.equal(boss.phase, 2);
  let summons = 0;
  const ctx = {
    franek: franekStub(200, GROUND_Y - 15),
    bounds: { minX: 120, maxX: 1680 },
    minionsAlive: () => 0,
    spawnMinion: () => {
      summons += 1;
    },
  };
  runBoss(boss, 12, ctx); // the phase change pulls the first summon forward (≤1.5 s)
  assert.ok(summons >= 1, "phase 2 must summon minions");
  assert.ok(summons >= 2, "summoning repeats on its cadence");
  // The cap holds: a full field blocks further summons.
  summons = 0;
  runBoss(boss, 12, { ...ctx, minionsAlive: () => MAX_MINIONS });
  assert.equal(summons, 0, "no summon beyond MAX_MINIONS alive minions");
});

test("phase 3 opens a vulnerability window: harmless contact, double damage", () => {
  const boss = createBoss({ x: 1200 });
  damageBoss(boss, BOSS_MAX_HP - 25); // hp 25 → phase 3
  assert.equal(boss.phase, 3);
  const ctx = { franek: franekStub(200, GROUND_Y - 15), bounds: { minX: 120, maxX: 1680 } };
  const events = runBoss(boss, 4, ctx); // idle → telegraph → attack → vulnerable
  assert.ok(events.some((e) => e.type === "vulnerable"), "phase 3 must open its window");
  assert.equal(boss.vulnerable, true);
  // The stunned boss cannot hurt Franek…
  assert.equal(resolveBossContact(franekStub(boss.x, boss.y - 40, 0), boss), null);
  // …and every hit deals double damage inside the window.
  const before = boss.hp;
  const r = damageBoss(boss, BOSS_DAMAGE.attack, "attack");
  assert.equal(r.dealt, BOSS_DAMAGE.attack * 2);
  assert.equal(before - boss.hp, BOSS_DAMAGE.attack * 2);
  // The window closes on its own.
  runBoss(boss, 5, ctx);
  assert.equal(boss.vulnerable, false);
});

test("contact resolution: stomp from above, damage otherwise, null when harmless", () => {
  const boss = createBoss({ x: 1000 });
  // Falling onto the head → stomp.
  const falling = franekStub(boss.x, boss.y - boss.hh - 20, 300);
  assert.equal(resolveBossContact(falling, boss), "stomp");
  // Side contact while standing → damage.
  const side = franekStub(boss.x + boss.hw + 5, boss.y, 0);
  assert.equal(resolveBossContact(side, boss), "damage");
  // A dead boss is harmless.
  boss.alive = false;
  assert.equal(resolveBossContact(falling, boss), null);
});

test("existing mechanics damage the boss: stomp, attack and szczepionka", () => {
  const boss = createBoss({ x: 1000 });
  // The attack box reaches the boss body.
  const box = bossBox(boss);
  assert.ok(aabbOverlap({ x: boss.x - 5, y: boss.y - 5, w: 10, h: 10 }, box));
  assert.ok(!aabbOverlap({ x: boss.x + 500, y: boss.y, w: 10, h: 10 }, box));

  // A simulated stomp-only run drains the HP bar through all three phases.
  const seenPhases = [boss.phase];
  let killed = false;
  let kills = 0;
  for (let i = 0; i < 40 && !killed; i++) {
    const r = damageBoss(boss, BOSS_DAMAGE.stomp, "stomp");
    if (r.phaseChanged) seenPhases.push(r.newPhase);
    if (r.killed) {
      killed = true;
      kills += 1;
    }
  }
  assert.ok(killed, "repeated stomps must defeat the boss");
  assert.equal(kills, 1, "defeat fires exactly once");
  assert.deepEqual(seenPhases, [1, 2, 3], "the fight walks through all three phases");
  assert.equal(boss.alive, false);
  assert.equal(boss.state, "defeated");
  assert.equal(boss.hp, 0);
  // A dead boss acts no more and takes no more damage.
  assert.deepEqual(runBoss(boss, 5, { franek: franekStub(200, 0) }), []);
  assert.equal(damageBoss(boss, 10, "attack").killed, false);

  // Szczepionka is the heaviest single hit.
  const b2 = createBoss({ x: 1000 });
  const r2 = damageBoss(b2, BOSS_DAMAGE.vaccine, "vaccine");
  assert.ok(BOSS_DAMAGE.vaccine > BOSS_DAMAGE.stomp && BOSS_DAMAGE.stomp > BOSS_DAMAGE.attack);
  assert.equal(r2.dealt, BOSS_DAMAGE.vaccine);
});

test("defeat in the arena keeps the fight going without losing progress", () => {
  const boss = createBoss({ x: 1000 });
  damageBoss(boss, 30); // Franek chipped the boss before dying
  const hpBefore = boss.hp;
  boss.state = "attack"; // mid-strike when Franek fell
  resetBossForRespawn(boss);
  assert.equal(boss.hp, hpBefore, "the boss keeps its HP — no progress is lost");
  assert.equal(boss.alive, true);
  assert.equal(boss.state, "idle", "the boss resets to a readable idle");
  assert.ok(boss.stateT > 1.0, "Franek gets a breather after respawning");
  assert.equal(boss.vulnerable, false);
});

// --- 3D arena (#289) ----------------------------------------------------------
// In 3D the boss roams the depth axis too: it hovers and dashes toward Franek's
// (x, z) and stays inside the arena's z bounds. A Franek stub without `z` keeps
// the 2D fallback behaviour — the boss never leaves the z = 0 line.

test("3D: the boss hunts Franek on both horizontal axes (#289)", () => {
  const boss = createBoss({ x: 1200, z: 140 }); // starts off the centre line
  assert.equal(boss.z, 140);
  // Franek stands at z = -100: hover must pull the boss toward his depth.
  const ctx = {
    franek: franekStub(200, GROUND_Y - 15, 0, -100),
    bounds: { minX: 120, maxX: 1680, minZ: -278, maxZ: 278 },
  };
  runBoss(boss, 3, ctx);
  assert.ok(boss.z < 140, `the boss must close on Franek's depth, got z=${boss.z}`);
  // The dash phase closes the remaining depth too.
  const zBeforeDash = boss.z;
  boss.state = "attack";
  boss.stateT = 0.45;
  runBoss(boss, 0.4, ctx);
  assert.ok(boss.z <= zBeforeDash, "the dash never moves away from Franek in z");
});

test("3D: the boss stays inside the arena's z bounds (#289)", () => {
  const boss = createBoss({ x: 1200, z: 0 });
  // Franek hugs the far wall in z — the boss chases but never leaves the arena.
  const ctx = {
    franek: franekStub(200, GROUND_Y - 15, 0, 277),
    bounds: { minX: 120, maxX: 1680, minZ: -278, maxZ: 278 },
  };
  runBoss(boss, 20, ctx);
  assert.ok(boss.z <= 278 - boss.hw + 0.001, `boss.z escaped the arena: ${boss.z}`);
  assert.ok(boss.z >= -278 + boss.hw - 0.001, `boss.z escaped the arena: ${boss.z}`);
});

test("2D fallback: a Franek without z keeps the boss on the z = 0 line (#289)", () => {
  const boss = createBoss({ x: 1200 });
  assert.equal(boss.z, 0);
  const ctx = { franek: franekStub(200, GROUND_Y - 15), bounds: { minX: 120, maxX: 1680 } };
  runBoss(boss, 8, ctx);
  assert.equal(boss.z, 0, "the 2D path must not drift in depth");
});

test("the finale arena is a playable duel board in the lungs", () => {
  assert.equal(BOSS_ARENA.id, "płuca", "the arena reuses the lungs theme");
  assert.ok(BOSS_ARENA.worldW > 1000);
  // The spawn stands on the ground platform.
  const ground = BOSS_ARENA.platforms.find((p) => p.y === GROUND_Y && p.x <= BOSS_ARENA.spawn.x);
  assert.ok(ground, "the arena needs a ground platform under the spawn");
  assert.ok(BOSS_ARENA.spawn.y < GROUND_Y);
  // No goal zone — victory comes from the boss HP bar (game.js guards this).
  assert.equal(BOSS_ARENA.goal, null);
  // The only checkpoint sits at the spawn side: a defeat respawns into the fight.
  assert.ok(BOSS_ARENA.checkpoints.length >= 1);
  assert.ok(BOSS_ARENA.checkpoints[0].x < BOSS_ARENA.worldW / 2);
  // Both damage-relevant power-ups are present.
  const types = (BOSS_ARENA.powerups || []).map((p) => p.type);
  assert.ok(types.includes("szczepionka") && types.includes("tarcza"));
  // No pre-placed enemies — the boss summons its own minions in phase 2+.
  assert.deepEqual(BOSS_ARENA.enemies, []);
});

test("victory simulation: the finale scenes lead into the story ending", () => {
  const scenes = buildBossFinaleScenes();
  assert.equal(scenes.length, 3);
  assert.equal(scenes[0].kind, "boss");
  assert.equal(scenes[0].title, BOSS_FIGHT.intro.title);
  assert.equal(scenes[1].kind, "boss");
  assert.equal(scenes[1].title, BOSS_FIGHT.victory.title);
  assert.equal(scenes[2].kind, "ending"); // the campaign's ending plays after the duel
  assert.equal(scenes[2].title, ENDING.title);
  for (const scene of scenes) {
    assert.ok(scene.lines.length >= 1, `${scene.title} needs dialogue`);
    for (const line of scene.lines) {
      assert.ok(SPEAKERS.includes(line.speaker), `unknown speaker: ${line.speaker}`);
      assert.ok(line.text.length > 0);
    }
  }
});
