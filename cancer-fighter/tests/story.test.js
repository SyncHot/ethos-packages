import { test } from "node:test";
import assert from "node:assert/strict";

import {
  STORY_VERSION,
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

test("dialogues use known speakers and are non-empty", () => {
  const allowed = new Set(["Franek", "Leok", "Narrator"]);
  const all = [INTRO, ...CHAPTERS, ENDING];
  for (const part of all) {
    assert.ok(Array.isArray(part.dialogue) && part.dialogue.length > 0, `${part.id}: dialogue`);
    for (const line of part.dialogue) {
      assert.ok(allowed.has(line.speaker), `${part.id}: speaker ${line.speaker}`);
      assert.ok(line.text.length > 0, `${part.id}: text`);
    }
  }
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
  assert.equal(store.isStageDone("naczynia", "pływanie"), false);

  store.completeStage("naczynia", "pływanie");
  assert.equal(store.isStageDone("naczynia", "pływanie"), true);
  // Idempotent — no duplicates.
  store.completeStage("naczynia", "pływanie");
  assert.deepEqual(store.getState().completedStages.naczynia, ["pływanie"]);

  // Chapter not done until all stages complete.
  assert.equal(store.isChapterDone("naczynia"), false);
  for (const s of CHAPTERS[0].stages) store.completeStage("naczynia", s.id);
  assert.equal(store.isChapterDone("naczynia"), true);
  assert.equal(store.currentChapter().id, "serce");
});

test("progress serializes to storage and reloads identically", () => {
  const storage = fakeStorage();
  const store = createProgressStore({ storage });
  store.completeStage("naczynia", "pływanie");
  store.completeStage("naczynia", "krwinki");

  const reloaded = createProgressStore({ storage });
  assert.equal(reloaded.isStageDone("naczynia", "pływanie"), true);
  assert.equal(reloaded.isStageDone("naczynia", "krwinki"), true);
  assert.equal(reloaded.isStageDone("naczynia", "mosty"), false);
  assert.deepEqual(reloaded.getState().completedStages, store.getState().completedStages);
});

test("corrupt or wrong-version storage falls back to fresh state", () => {
  const storage = fakeStorage();
  storage.setItem("fighting-cancer.progress", "{nie json");
  assert.deepEqual(createProgressStore({ storage }).getState().completedStages.naczynia, []);

  storage.setItem(
    "fighting-cancer.progress",
    JSON.stringify({ version: STORY_VERSION + 99, completedStages: {}, finished: true }),
  );
  const s = createProgressStore({ storage }).getState();
  assert.equal(s.finished, false);
  assert.deepEqual(s.completedStages.naczynia, []);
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
