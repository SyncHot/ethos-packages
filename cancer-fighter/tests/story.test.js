import { test } from "node:test";
import assert from "node:assert/strict";

import {
  STORY_VERSION,
  SPEAKERS,
  INTRO,
  CHAPTERS,
  ENDING,
  getStory,
  getChapter,
  createProgressStore,
} from "../src/story.js";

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
