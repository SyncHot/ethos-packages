// Story UI flow tests (#270) — headless: the scene ordering that drives the whole
// campaign arc is pure (buildCampaignScenes), so AC1 (intro → rozdział 1 → dialog po
// planszy → … → ending) and the progress integration are testable without a DOM.
// The DOM overlay itself is covered by the Playwright smoke (tests/ui_smoke.py).

import test from "node:test";
import assert from "node:assert/strict";

import { buildCampaignScenes, buildLandmarkScenes } from "../src/story-ui.js";
import { CHAPTERS, INTRO, ENDING, createProgressStore } from "../src/story.js";
import { LEVELS } from "../src/levels.js";

test("campaign scene order: intro → chapter/after per board → ending", () => {
  const scenes = buildCampaignScenes();
  assert.equal(scenes[0].kind, "intro");
  assert.equal(scenes[0].title, INTRO.title);
  assert.equal(scenes.at(-1).kind, "ending");
  assert.equal(scenes.at(-1).title, ENDING.title);

  // One chapter card + one after-board dialogue per playable board, in order.
  const middle = scenes.slice(1, -1);
  assert.equal(middle.length, CHAPTERS.length * 2);
  CHAPTERS.forEach((ch, i) => {
    assert.equal(middle[i * 2].kind, "chapter");
    assert.equal(middle[i * 2].chapterId, ch.id);
    assert.ok(middle[i * 2].title.includes(ch.title));
    assert.equal(middle[i * 2 + 1].kind, "after");
    assert.equal(middle[i * 2 + 1].chapterId, ch.id);
    assert.ok(middle[i * 2 + 1].title.includes(ch.boss.name));
  });
});

test("chapters map 1:1 onto the playable boards (naczynia → serce → płuca)", () => {
  assert.equal(CHAPTERS.length, LEVELS.length);
  CHAPTERS.forEach((ch, i) => {
    // Story ids use Polish diacritics for the lungs chapter; boards use ascii —
    // compare by order, which both files author identically.
    assert.equal(ch.order, i + 1);
    assert.ok(ch.stages.length >= 3, `chapter ${ch.id} needs ≥3 stages`);
    assert.ok(ch.dialogue.length >= 2, `chapter ${ch.id} needs dialogue`);
    assert.ok(ch.boss && ch.boss.name && ch.boss.defeatHint);
  });
});

test("every scene carries renderable content (title + lines)", () => {
  for (const scene of buildCampaignScenes()) {
    assert.ok(scene.title, `scene ${scene.kind} needs a title`);
    assert.ok(Array.isArray(scene.lines) && scene.lines.length >= 1, `scene ${scene.kind} needs dialogue lines`);
    for (const line of scene.lines) {
      assert.ok(line.speaker && line.text, "each line needs speaker + text");
    }
  }
});

test("after-board scenes: final chapter has no 'next chapter' teaser", () => {
  const scenes = buildCampaignScenes();
  const afters = scenes.filter((s) => s.kind === "after");
  const last = afters.at(-1);
  assert.ok(!last.lines.some((l) => l.text.includes("kolejna iskra")));
  for (const after of afters.slice(0, -1)) {
    assert.ok(after.lines.some((l) => l.text.includes("kolejna iskra")));
  }
});

test("progress store drives the campaign: complete → finish → reset survives", () => {
  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  const store = createProgressStore({ storage });

  // Completing a board's stages marks the chapter done and persists it.
  const ch = CHAPTERS[0];
  for (const s of ch.stages) store.completeStage(ch.id, s.id);
  assert.ok(store.isChapterDone(ch.id));
  assert.equal(store.currentChapter().id, CHAPTERS[1].id);

  // A fresh store over the same storage reads the saved progress back.
  const reloaded = createProgressStore({ storage });
  assert.ok(reloaded.isChapterDone(ch.id));

  // Finishing the run and resetting clears both state and storage (safe restart).
  store.finish();
  assert.ok(store.isFinished());
  store.reset();
  assert.equal(store.isFinished(), false);
  assert.equal(mem.size, 0);
  const afterReset = createProgressStore({ storage });
  assert.equal(afterReset.currentChapter().id, CHAPTERS[0].id);
});

test("corrupted localStorage never breaks the campaign (fresh state fallback)", () => {
  const KEY = "fighting-cancer.progress";
  const storage = {
    getItem: (k) => (k === KEY ? "{not json!!" : null),
    setItem: () => {},
    removeItem: () => {},
  };
  const store = createProgressStore({ storage });
  assert.equal(store.currentChapter().id, CHAPTERS[0].id);
  assert.equal(store.isFinished(), false);
});

// --- Landmark dialogues & exploration goals (#288) -------------------------------

test("chapter cards carry the exploration goal shown in the HUD", () => {
  const scenes = buildCampaignScenes();
  const cards = scenes.filter((s) => s.kind === "chapter");
  assert.equal(cards.length, CHAPTERS.length);
  CHAPTERS.forEach((ch, i) => {
    assert.ok(ch.exploration && ch.exploration.label && ch.exploration.target > 0, `${ch.id}: goal data`);
    assert.deepEqual(cards[i].exploration, ch.exploration);
  });
});

test("buildLandmarkScenes renders every chapter landmark as a discovery scene", () => {
  for (const ch of CHAPTERS) {
    const scenes = buildLandmarkScenes(ch);
    assert.equal(scenes.length, ch.landmarks.length, `${ch.id}: one scene per landmark`);
    for (const [i, s] of scenes.entries()) {
      assert.equal(s.kind, "landmark");
      assert.equal(s.title, ch.landmarks[i].title);
      assert.ok(Array.isArray(s.lines) && s.lines.length >= 2, `${ch.id}/${s.title}: lines`);
      for (const line of s.lines) {
        assert.ok(line.speaker && line.text, "each line needs speaker + text");
      }
    }
  }
  // A chapter without landmarks yields no scenes (defensive).
  assert.deepEqual(buildLandmarkScenes({ id: "x" }), []);
  assert.deepEqual(buildLandmarkScenes(null), []);
});