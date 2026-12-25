// Story overlay UI (#270, #288): intro screen, chapter cards, in-world landmark
// dialogues, post-chapter dialogues and the finale — rendered inside the package
// window (the world wrapper) as a themed light/dark overlay. The game loop is
// paused while an overlay is visible (src/game.js calls pause()/start() around
// these promises), so Franek cannot be driven by keyboard/touch during dialogues.
//
// Controls: Enter / Space / click / tap — „Dalej" (next line or phase);
// Esc / the „Pomiń" button — skip the whole scene and return to the game.
//
// The scene *ordering* lives in buildCampaignScenes() as a pure function so the
// full story arc (intro → chapter 1 → after-board → … → ending) is unit-testable
// headless (tests/story-ui.test.js); only the rendering below touches the DOM.

import { INTRO, CHAPTERS, ENDING, BOSS_FIGHT } from "./story.js";

// Pure: the ordered scene list for one campaign run. Chapters map 1:1 onto the
// explorable 3D worlds (naczynia → serce → płuca). Each chapter card carries its
// exploration goal (#288) so the player sees the HUD target up front.
// Scene builders — one source of truth shared by buildCampaignScenes() (tests)
// and the live show* methods below.
function introScene() {
  return { kind: "intro", title: INTRO.title, goal: INTRO.goal, lines: INTRO.dialogue };
}

function chapterScene(ch) {
  return {
    kind: "chapter",
    chapterId: ch.id,
    title: `Rozdział ${ch.order}: ${ch.title}`,
    goal: ch.goal,
    stages: ch.stages,
    exploration: ch.exploration || null,
    lines: ch.dialogue,
  };
}

// Landmark discovery scene (#288): shown when Franek enters a named zone of the
// chapter's 3D world that carries a discovery dialogue.
function landmarkScene(lm) {
  return { kind: "landmark", title: lm.title, lines: lm.lines };
}

function afterBoardScene(ch) {
  const last = ch.order >= CHAPTERS.length;
  return {
    kind: "after",
    chapterId: ch.id,
    title: `${ch.boss.name} pokonany!`,
    lines: [
      { speaker: "Narrator", text: ch.boss.defeatHint },
      ...(last ? [] : [{ speaker: "Iskra", text: `Wracamy do drogi — przed nami kolejna iskra. ${CHAPTERS[ch.order].goal}` }]),
    ],
  };
}

// Pure: the landmark discovery scenes of one chapter, in world order (#288).
export function buildLandmarkScenes(chapter) {
  return (chapter && chapter.landmarks ? chapter.landmarks : []).map(landmarkScene);
}

function endingScene() {
  return { kind: "ending", title: ENDING.title, lines: ENDING.dialogue };
}

// Boss finale scenes (#269): the duel intro before the arena and the victory
// dialogue after the Cień's HP bar is empty — both frame the fight between the
// chapter-3 after-board dialogue and the story ending.
function bossIntroScene() {
  return { kind: "boss", title: BOSS_FIGHT.intro.title, lines: BOSS_FIGHT.intro.lines };
}

function bossVictoryScene() {
  return { kind: "boss", title: BOSS_FIGHT.victory.title, lines: BOSS_FIGHT.victory.lines };
}

// Pure: the ordered scene list of the finale (duel intro → victory → ending),
// so the whole end-of-campaign arc is unit-testable headless.
export function buildBossFinaleScenes() {
  return [bossIntroScene(), bossVictoryScene(), endingScene()];
}

// Pure: the ordered scene list for one campaign run. Chapters map 1:1 onto the
// explorable 3D worlds (naczynia → serce → płuca); landmark dialogues live in
// buildLandmarkScenes and are triggered in-world by game.js (#288).
export function buildCampaignScenes() {
  const scenes = [introScene()];
  for (const ch of CHAPTERS) {
    scenes.push(chapterScene(ch));
    scenes.push(afterBoardScene(ch));
  }
  scenes.push(endingScene());
  return scenes;
}

const STYLE = `
.cf-story {
    position: absolute;
    inset: 0;
    z-index: 30;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 18px;
    box-sizing: border-box;
    background: color-mix(in srgb, var(--cf-board, #0b1020) 72%, transparent);
    backdrop-filter: blur(3px);
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
}
.cf-story[hidden] {
    display: none; /* the hidden attribute must win over display:flex */
}
.cf-story-panel {
    width: min(680px, 100%);
    max-height: 100%;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 20px 24px;
    border: 1px solid var(--cf-border, #e3e5e8);
    border-radius: 15px;
    background: var(--cf-panel, #ffffff);
    color: var(--cf-text, #1f2430);
    box-shadow: 0 18px 50px rgba(0, 0, 0, 0.35);
}
.cf-story-kicker {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--cf-accent, #2563eb);
}
.cf-story-title {
    margin: 0;
    font-size: clamp(18px, 2.6vw, 24px);
    font-weight: 700;
}
.cf-story-goal {
    margin: 0;
    font-size: 13px;
    color: var(--cf-muted, #5b6472);
}
.cf-story-stages {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
}
.cf-story-stage {
    display: flex;
    gap: 8px;
    align-items: baseline;
    font-size: 13px;
    padding: 7px 10px;
    border: 1px solid var(--cf-border, #e3e5e8);
    border-radius: 10px;
    background: var(--cf-accent-soft, rgba(37, 99, 235, 0.1));
}
.cf-story-stage b { flex: none; color: var(--cf-accent, #2563eb); }
.cf-story-line {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-height: 72px;
}
.cf-story-speaker {
    font-size: 12px;
    font-weight: 700;
    color: var(--cf-accent, #2563eb);
}
.cf-story-text {
    margin: 0;
    font-size: clamp(14px, 2vw, 16px);
    line-height: 1.55;
}
.cf-story-foot {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    margin-top: 4px;
}
.cf-story-progress { font-size: 11px; color: var(--cf-muted, #5b6472); }
.cf-story-btn {
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    padding: 8px 16px;
    border-radius: 10px;
    border: 1px solid var(--cf-border, #e3e5e8);
    background: transparent;
    color: var(--cf-text, #1f2430);
    cursor: pointer;
}
.cf-story-btn:hover { border-color: var(--cf-accent, #2563eb); }
.cf-story-btn-primary {
    background: var(--cf-accent, #2563eb);
    border-color: var(--cf-accent, #2563eb);
    color: #ffffff;
}
.cf-story-btn-primary:hover { filter: brightness(1.08); }
@media (max-width: 560px) {
    .cf-story { padding: 10px; }
    .cf-story-panel { padding: 14px 16px; gap: 9px; }
}
`;

let styleInjected = false;
function injectStyle(doc) {
  if (styleInjected) return;
  const style = doc.createElement("style");
  style.textContent = STYLE;
  doc.head.append(style);
  styleInjected = true;
}

// Speaker → accent colour so dialogues stay readable at a glance.
const SPEAKER_COLORS = {
  Franek: "#4fc3f7",
  Iskra: "#ff6b6b",
  Cień: "#9a8cff",
  Nokturn: "#c3b6ff",
  Narrator: "#8ea0b5",
};

/**
 * Create the story overlay bound to `container` (the board wrapper — position:relative).
 * Returns { showIntro, showChapter, showAfterBoard, showEnding, isActive, destroy }.
 * Every show* returns a promise that resolves when the scene is dismissed:
 *   - showIntro/showChapter/showAfterBoard resolve with "done" (advanced through)
 *     or "skip" (Pomiń/Esc);
 *   - showEnding resolves with "restart" or "close".
 */
export function createStoryUI({ container }) {
  injectStyle(container.ownerDocument || document);

  const overlay = container.ownerDocument.createElement("div");
  overlay.className = "cf-story";
  overlay.hidden = true;
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");

  const panel = container.ownerDocument.createElement("div");
  panel.className = "cf-story-panel";
  overlay.append(panel);
  container.append(overlay);

  let active = false;
  let resolveActive = null; // resolves the current scene promise
  let keyHandler = null;
  let clickHandler = null;

  function teardown() {
    active = false;
    overlay.hidden = true;
    panel.replaceChildren();
    if (keyHandler) {
      window.removeEventListener("keydown", keyHandler, true);
      keyHandler = null;
    }
    if (clickHandler) {
      overlay.removeEventListener("click", clickHandler);
      clickHandler = null;
    }
  }

  function finish(action) {
    const resolve = resolveActive;
    resolveActive = null;
    teardown();
    if (resolve) resolve(action);
  }

  // --- rendering helpers -------------------------------------------------------

  function el(tag, className, text) {
    const node = container.ownerDocument.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function renderHeader(scene) {
    panel.append(el("div", "cf-story-kicker", scene.kind === "intro" ? "Prolog" : scene.kind === "ending" ? "Finał" : scene.kind === "boss" ? "Wielka walka" : scene.kind === "landmark" ? "Odkrycie" : "Rozdział"));
    panel.append(el("h2", "cf-story-title", scene.title));
    if (scene.goal) panel.append(el("p", "cf-story-goal", `Cel: ${scene.goal}`));
    // Exploration goal (#288) — the same target the HUD tracks during play.
    if (scene.exploration) {
      panel.append(
        el("p", "cf-story-goal", `Cel eksploracji: ${scene.exploration.label} (${scene.exploration.target})`)
      );
    }
  }

  function renderStages(stages) {
    const list = el("ul", "cf-story-stages");
    stages.forEach((s, i) => {
      const item = el("li", "cf-story-stage");
      item.append(el("b", null, `${i + 1}.`), el("span", null, s.title));
      list.append(item);
    });
    panel.append(list);
  }

  function renderLine(line) {
    const box = el("div", "cf-story-line");
    const speaker = el("div", "cf-story-speaker", line.speaker);
    speaker.style.color = SPEAKER_COLORS[line.speaker] || "";
    box.append(speaker, el("p", "cf-story-text", line.text));
    panel.append(box);
  }

  function renderFooter({ nextLabel, onSkip, counter }) {
    const foot = el("div", "cf-story-foot");
    if (counter) foot.append(el("span", "cf-story-progress", counter));
    const buttons = el("div", null);
    buttons.style.display = "flex";
    buttons.style.gap = "8px";
    if (onSkip) {
      const skip = el("button", "cf-story-btn", "Pomiń (Esc)");
      skip.type = "button";
      skip.addEventListener("click", (e) => {
        e.stopPropagation();
        onSkip();
      });
      buttons.append(skip);
    }
    const next = el("button", "cf-story-btn cf-story-btn-primary", nextLabel);
    next.type = "button";
    next.dataset.action = "next";
    buttons.append(next);
    foot.append(buttons);
    panel.append(foot);
  }

  // --- scene runner -------------------------------------------------------------

  // steps: [{type:"card"} | {type:"line", line} ...]; the final step's primary
  // button dismisses the scene. `extraButtons` (ending) adds actions that resolve
  // immediately instead of advancing.
  function runScene(scene, { extraButtons = null } = {}) {
    return new Promise((resolve) => {
      resolveActive = resolve;
      active = true;
      overlay.hidden = false;
      panel.replaceChildren();

      const steps = [{ type: "card" }];
      for (const line of scene.lines || []) steps.push({ type: "line", line });
      let idx = 0;

      function draw() {
        panel.replaceChildren();
        renderHeader(scene);
        if (steps[idx].type === "card" && scene.stages) renderStages(scene.stages);
        if (steps[idx].type === "line") renderLine(steps[idx].line);

        const isLast = idx === steps.length - 1;
        const nextLabel = isLast ? (scene.kind === "chapter" ? "Start!" : scene.kind === "intro" ? "Ruszamy!" : "Dalej") : "Dalej";

        if (extraButtons && isLast) {
          renderFooter({
            nextLabel,
            onSkip: () => finish("skip"),
            counter: `${idx + 1} / ${steps.length}`,
          });
          const foot = panel.querySelector(".cf-story-foot > div");
          for (const [label, action] of extraButtons) {
            const btn = el("button", "cf-story-btn", label);
            btn.type = "button";
            btn.addEventListener("click", (e) => {
              e.stopPropagation();
              finish(action);
            });
            foot.prepend(btn);
          }
        } else {
          renderFooter({ nextLabel, onSkip: () => finish("skip"), counter: `${idx + 1} / ${steps.length}` });
        }
      }

      function advance() {
        if (idx < steps.length - 1) {
          idx += 1;
          draw();
        } else {
          finish("done");
        }
      }

      keyHandler = (e) => {
        if (!active) return;
        if (e.key === "Enter" || e.code === "Space" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          advance();
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          finish("skip");
        }
      };
      window.addEventListener("keydown", keyHandler, true);

      clickHandler = (e) => {
        if (!active) return;
        if (e.target.closest("button")) return; // buttons handle themselves
        advance();
      };
      overlay.addEventListener("click", clickHandler);

      draw();
    });
  }

  return {
    isActive: () => active,
    showIntro() {
      return runScene(introScene());
    },
    showChapter(chapter) {
      return runScene(chapterScene(chapter));
    },
    showAfterBoard(chapter) {
      return runScene(afterBoardScene(chapter));
    },
    // Landmark discovery dialogue (#288): triggered by game.js when Franek enters
    // a named zone of the current 3D world that carries a discovery dialogue.
    showLandmark(landmark) {
      return runScene(landmarkScene(landmark));
    },
    // Boss finale (#269): shown before the arena duel and after the victory.
    showBossIntro() {
      return runScene(bossIntroScene());
    },
    showBossVictory() {
      return runScene(bossVictoryScene());
    },
    showEnding() {
      return runScene(endingScene(), { extraButtons: [["Zagraj jeszcze raz", "restart"], ["Zakończ", "close"]] });
    },
    destroy() {
      finish("skip");
    },
  };
}