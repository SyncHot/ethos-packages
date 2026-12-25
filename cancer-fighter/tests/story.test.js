import { test } from "node:test";
import assert from "node:assert/strict";

import {
  STORY_VERSION,
  SPEAKERS,
  INTRO,
  CHAPTERS,
  ENDING,
  BOSS_FIGHT,
  getStory,
  getChapter,
  createProgressStore,
  explorationProgress,
  findLandmark,
} from "../src/story.js";
import { WORLDS3D } from "../src/worlds3d.js";

function fakeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map,
  };
}

function allDialogue() {
  return [INTRO, ...CHAPTERS, ENDING].flatMap((p) => p.dialogue);
}

test("story has intro + exactly 3 chapters in order naczynia → serce → płuca", () => {
  assert.equal(INTRO.id, "intro");
  assert.equal(CHAPTERS.length, 3);
  assert.deepEqual(
    CHAPTERS.map((c) => c.id),
    ["naczynia", "serce", "płuca"],
  );
  assert.deepEqual(
    CHAPTERS.map((c) => c.order),
    [1, 2, 3],
  );
});

test("every chapter has title, goal, stages and a boss", () => {
  for (const ch of CHAPTERS) {
    assert.ok(ch.title.length > 0, `${ch.id}: title`);
    assert.ok(ch.goal.length > 0, `${ch.id}: goal`);
    assert.ok(Array.isArray(ch.stages) && ch.stages.length >= 3, `${ch.id}: stages`);
    for (const s of ch.stages) {
      assert.ok(s.id && s.title, `${ch.id}: stage id/title`);
    }
    assert.ok(ch.boss && ch.boss.name && ch.boss.description, `${ch.id}: boss`);
  }
});

test("every dialogue part has at least 2 distinct speakers", () => {
  for (const part of [INTRO, ...CHAPTERS, ENDING]) {
    const speakers = new Set(part.dialogue.map((l) => l.speaker));
    assert.ok(speakers.size >= 2, `${part.id}: needs at least 2 distinct speakers`);
  }
});

test("all speakers are declared in SPEAKERS and dialogue lines are non-empty Polish text", () => {
  const allowed = new Set(SPEAKERS);
  assert.ok(allowed.has("Franek") && allowed.has("Iskra") && allowed.has("Narrator"), "core speakers");
  for (const line of allDialogue()) {
    assert.ok(allowed.has(line.speaker), `speaker ${line.speaker} not in SPEAKERS`);
    assert.ok(line.text.trim().length > 0, `empty text by ${line.speaker}`);
    // Polish diacritics or plain ASCII letters — never empty/garbage.
    assert.ok(/[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]/.test(line.text), `no letters in: ${line.text}`);
  }
});

test("the Cień/Nokturn antagonist arc runs through intro, chapters and ending", () => {
  const text = allDialogue().map((l) => l.text).join(" ");
  assert.match(text, /Cień/);
  assert.match(text, /Nokturn/);
  assert.match(text, /Strażnik/);
  // Chapter 2 reveals that Cień was once Nokturn, a Guardian who was afraid.
  const ch2 = getChapter("serce").dialogue.map((l) => l.text).join(" ");
  assert.match(ch2, /Nokturn/);
  assert.match(ch2, /Strażnik/);
  // Chapter 3 carries the twist: Franek offers his hand instead of destroying Cień.
  const ch3 = getChapter("płuca");
  const ch3text = ch3.dialogue.map((l) => l.text).join(" ");
  assert.match(ch3text, /ręk/i);
  assert.match(ch3.boss.defeatHint, /ręk/i);
  assert.match(ch3text, /razem/);
});

test("ending is positive: home, mama and tata, friendship, Iskra becomes Strażniczka", () => {
  const text = ENDING.dialogue.map((l) => l.text).join(" ");
  assert.match(text, /domu/i);
  assert.match(text, /mama|mamy/i);
  assert.match(text, /tat/i);
  assert.match(text, /przyjaźń/i);
  assert.match(text, /odwag/i);
  const iskraLine = ENDING.dialogue.find((l) => l.speaker === "Iskra");
  assert.ok(iskraLine, "Iskra speaks in the ending");
  assert.match(iskraLine.text, /Strażnicz/i);
  assert.match(iskraLine.text, /Naczyn/i);
});

test("ending exists and getStory/getChapter expose the structure", () => {
  assert.equal(ENDING.id, "ending");
  const story = getStory();
  assert.equal(story.intro, INTRO);
  assert.equal(story.chapters, CHAPTERS);
  assert.equal(story.ending, ENDING);
  assert.equal(getChapter("serce").organ, "serce");
  assert.equal(getChapter("nieistnieje"), null);
});

test("fresh progress store starts empty and tracks stages", () => {
  const store = createProgressStore({ storage: fakeStorage() });
  assert.equal(store.isFinished(), false);
  assert.equal(store.currentChapter().id, "naczynia");
  const firstStage = CHAPTERS[0].stages[0].id;
  assert.equal(store.isStageDone("naczynia", firstStage), false);

  store.completeStage("naczynia", firstStage);
  assert.equal(store.isStageDone("naczynia", firstStage), true);
  // Idempotent — no duplicates.
  store.completeStage("naczynia", firstStage);
  assert.deepEqual(store.getState().completedStages.naczynia, [firstStage]);

  // Chapter not done until all stages complete.
  assert.equal(store.isChapterDone("naczynia"), false);
  for (const s of CHAPTERS[0].stages) store.completeStage("naczynia", s.id);
  assert.equal(store.isChapterDone("naczynia"), true);
  assert.equal(store.currentChapter().id, "serce");
});

test("progress serializes to storage and reloads identically", () => {
  const storage = fakeStorage();
  const store = createProgressStore({ storage });
  store.completeStage("naczynia", CHAPTERS[0].stages[0].id);
  store.completeStage("naczynia", CHAPTERS[0].stages[1].id);

  const reloaded = createProgressStore({ storage });
  assert.equal(reloaded.isStageDone("naczynia", CHAPTERS[0].stages[0].id), true);
  assert.equal(reloaded.isStageDone("naczynia", CHAPTERS[0].stages[1].id), true);
  assert.equal(reloaded.isStageDone("naczynia", CHAPTERS[0].stages[2].id), false);
  assert.deepEqual(reloaded.getState().completedStages, store.getState().completedStages);
});

test("old-version (v1) and corrupt storage fall back to fresh state without crashing", () => {
  const storage = fakeStorage();
  storage.setItem("fighting-cancer.progress", "{nie json");
  assert.deepEqual(createProgressStore({ storage }).getState().completedStages.naczynia, []);

  // Story 1.0 saves used different stage ids — they must be reset, not crash.
  storage.setItem(
    "fighting-cancer.progress",
    JSON.stringify({ version: 1, completedStages: { naczynia: ["pływanie"] }, finished: true }),
  );
  const s = createProgressStore({ storage }).getState();
  assert.equal(s.version, STORY_VERSION);
  assert.equal(s.finished, false);
  assert.deepEqual(s.completedStages.naczynia, []);

  storage.setItem(
    "fighting-cancer.progress",
    JSON.stringify({ version: STORY_VERSION + 99, completedStages: {}, finished: true }),
  );
  const s2 = createProgressStore({ storage }).getState();
  assert.equal(s2.finished, false);
  assert.deepEqual(s2.completedStages.naczynia, []);
});

test("finish and reset manage the finished flag", () => {
  const storage = fakeStorage();
  const store = createProgressStore({ storage });
  for (const ch of CHAPTERS) for (const s of ch.stages) store.completeStage(ch.id, s.id);
  assert.equal(store.currentChapter(), null);
  store.finish();
  assert.equal(store.isFinished(), true);

  assert.equal(createProgressStore({ storage }).isFinished(), true);
  store.reset();
  assert.equal(store.isFinished(), false);
  assert.equal(storage.getItem("fighting-cancer.progress"), null);
  assert.equal(store.currentChapter().id, "naczynia");
});

// --- Exploration goals & landmarks (#288) ---------------------------------------
// The chapters describe the explorable 3D worlds of src/worlds3d.js: every goal
// must match real world data (targets achievable, landmark zones existing and
// never swallowing the exit gate), and player-visible text must stay free of
// flat-board/platformer vocabulary.

const WORLD_KEY = { naczynia: "naczynia", serce: "serce", "płuca": "pluca" };

function visibleStrings() {
  const out = [];
  const push = (v) => typeof v === "string" && out.push(v);
  for (const part of [INTRO, ...CHAPTERS, ENDING]) {
    push(part.title);
    push(part.goal);
    for (const s of part.stages || []) {
      push(s.title);
      push(s.hint);
    }
    if (part.boss) {
      push(part.boss.name);
      push(part.boss.description);
      push(part.boss.defeatHint);
    }
    if (part.exploration) {
      push(part.exploration.label);
      push(part.exploration.hint);
    }
    for (const lm of part.landmarks || []) {
      push(lm.title);
      for (const l of lm.lines) push(l.text);
    }
    for (const l of part.dialogue) push(l.text);
  }
  push(BOSS_FIGHT.intro.title);
  push(BOSS_FIGHT.victory.title);
  for (const scene of [BOSS_FIGHT.intro, BOSS_FIGHT.victory]) {
    for (const l of scene.lines) push(l.text);
  }
  return out;
}

test("every chapter carries an exploration goal achievable in its 3D world", () => {
  for (const ch of CHAPTERS) {
    assert.ok(ch.exploration, `${ch.id}: exploration goal required`);
    const ex = ch.exploration;
    assert.ok(ex.label.length > 0 && ex.hint.length > 0, `${ch.id}: label/hint`);
    assert.ok(["leukocytes", "zones"].includes(ex.kind), `${ch.id}: kind ${ex.kind}`);
    assert.ok(ex.target > 0, `${ch.id}: target`);
    const world = WORLDS3D[WORLD_KEY[ch.id]];
    assert.ok(world, `${ch.id}: maps onto a 3D world`);
    const available = ex.kind === "zones" ? (world.zones || []).length : (world.leukocytes || []).length;
    assert.ok(
      ex.target <= available,
      `${ch.id}: target ${ex.target} must be achievable (${available} available)`,
    );
  }
});

test("landmark dialogues reference real zones and never swallow the exit gate", () => {
  for (const ch of CHAPTERS) {
    assert.ok(Array.isArray(ch.landmarks) && ch.landmarks.length >= 2, `${ch.id}: needs ≥2 landmarks`);
    const world = WORLDS3D[WORLD_KEY[ch.id]];
    const zoneNames = new Set((world.zones || []).map((z) => z.name));
    for (const lm of ch.landmarks) {
      assert.ok(zoneNames.has(lm.zone), `${ch.id}: landmark zone "${lm.zone}" exists in the 3D world`);
      assert.ok(lm.title.length > 0, `${ch.id}: landmark title`);
      assert.ok(Array.isArray(lm.lines) && lm.lines.length >= 2, `${ch.id}: landmark lines`);
      for (const l of lm.lines) {
        assert.ok(SPEAKERS.includes(l.speaker), `${ch.id}/${lm.zone}: speaker ${l.speaker}`);
        assert.ok(l.text.trim().length > 0, `${ch.id}/${lm.zone}: empty line`);
      }
      // The exit gate must stay dialogue-free: a landmark zone may not contain
      // the goal point (the campaign hands over at the goal — no overlay there).
      const zone = world.zones.find((z) => z.name === lm.zone);
      if (world.goal) {
        const dx = world.goal.x - zone.x;
        const dz = world.goal.z - zone.z;
        assert.ok(
          dx * dx + dz * dz > zone.r * zone.r,
          `${ch.id}: landmark ${lm.zone} must not contain the goal`,
        );
      }
    }
  }
});

test("player-visible text never refers to flat boards or platformers", () => {
  const banned = /plansz|\bboard\b|platform/i;
  for (const s of visibleStrings()) {
    assert.ok(!banned.test(s), `board vocabulary in visible text: ${s}`);
  }
});

test("explorationProgress turns run stats into HUD progress", () => {
  const ch = CHAPTERS[0]; // naczynia — leukocytes, target 6
  assert.deepEqual(explorationProgress(ch, { leukocytes: 0 }), { have: 0, target: 6, complete: false });
  assert.deepEqual(explorationProgress(ch, { leukocytes: 3 }), { have: 3, target: 6, complete: false });
  assert.deepEqual(explorationProgress(ch, { leukocytes: 9 }), { have: 6, target: 6, complete: true });
  // Missing stats default to zero; a chapter without a goal yields null.
  assert.deepEqual(explorationProgress(ch, {}), { have: 0, target: 6, complete: false });
  assert.equal(explorationProgress({ id: "x" }, {}), null);
  // Zone-kind chapters count visited zones (serce — target 4).
  const heart = getChapter("serce");
  assert.deepEqual(explorationProgress(heart, { zones: 4 }), { have: 4, target: 4, complete: true });
});

test("findLandmark resolves zone names of the chapter's world", () => {
  const lm = findLandmark("naczynia", "Kępy krzepów");
  assert.ok(lm && lm.title === "Kępy krzepów" && lm.lines.length >= 2);
  assert.equal(findLandmark("naczynia", "Nieistnieje"), null);
  assert.equal(findLandmark("nieistnieje", "Kępy krzepów"), null);
  // Every landmark of every chapter resolves through findLandmark.
  for (const ch of CHAPTERS) {
    for (const lm of ch.landmarks) {
      assert.equal(findLandmark(ch.id, lm.zone), lm);
    }
  }
});
