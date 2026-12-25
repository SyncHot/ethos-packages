// EthOS native-package entry — mounts the game into the package window container.
// This is the only file the bundle treats as its entry point; `render(container, ctx)`
// is the contract EthOS calls for `ui.mode: "native"` packages (see docs/packages.md).
// The wrapper owns all DOM/CSS (the game modules stay UI-agnostic) and exposes the
// game instance as `window.__franekGame` — the hook the Playwright smoke test drives.

import { createGame } from "./game.js";

const STYLE = `
.cf-root {
    color-scheme: light;
    --cf-bg: #eef2f7;
    --cf-panel: #ffffff;
    --cf-border: #e3e5e8;
    --cf-text: #1f2430;
    --cf-muted: #5b6472;
    --cf-accent: #2563eb;
    --cf-accent-soft: rgba(37, 99, 235, 0.10);
    --cf-board: #0b1020;
    --cf-franek: #4fc3f7;
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 16px 20px 20px;
    box-sizing: border-box;
    background: var(--cf-bg);
    color: var(--cf-text);
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
}
:root.dark .cf-root {
    color-scheme: dark;
    --cf-bg: #0b1220;
    --cf-panel: rgba(15, 23, 42, 0.55);
    --cf-border: rgba(148, 163, 184, 0.22);
    --cf-text: #e2e8f0;
    --cf-muted: #94a3b8;
    --cf-accent: #38bdf8;
    --cf-accent-soft: rgba(56, 189, 248, 0.10);
}
.cf-head {
    flex: none;
    display: flex;
    align-items: baseline;
    gap: 12px;
    flex-wrap: wrap;
}
.cf-head h1 {
    margin: 0;
    font-size: 18px;
    font-weight: 700;
}
.cf-hint {
    margin: 0;
    font-size: 12px;
    color: var(--cf-muted);
}
.cf-board-wrap {
    flex: 1;
    min-height: 0;
    position: relative;
    border: 1px solid var(--cf-border);
    border-radius: 14px;
    overflow: hidden;
    background: var(--cf-board);
}
.cf-gl-canvas {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
}
.cf-canvas {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    touch-action: none;
    image-rendering: crisp-edges;
    image-rendering: pixelated;
}
`;

export function render(container, ctx) {
  container.replaceChildren();

  const style = document.createElement("style");
  style.textContent = STYLE;

  const root = document.createElement("div");
  root.className = "cf-root";

  const head = document.createElement("div");
  head.className = "cf-head";
  const title = document.createElement("h1");
  title.textContent = "Franek Cancer Killer";
  const hint = document.createElement("p");
  hint.className = "cf-hint";
  hint.textContent =
    "Strzałki / WASD — ruch · Spacja / ↑ — skok · X / J / K — atak · M — dźwięk · dotyk: lewy dół joystick, prawy dół skok i akcja.";
  head.append(title, hint);

  const boardWrap = document.createElement("div");
  boardWrap.className = "cf-board-wrap";
  // Two stacked layers (#264): the WebGL canvas renders the 3D world behind,
  // the 2D canvas stays on top (transparent) for HUD / joystick / input.
  const glCanvas = document.createElement("canvas");
  glCanvas.className = "cf-gl-canvas";
  const canvas = document.createElement("canvas");
  canvas.className = "cf-canvas";
  boardWrap.append(glCanvas, canvas);

  root.append(head, boardWrap);
  container.append(style, root);

  const game = createGame(canvas, {
    viewport: () => ({ width: boardWrap.clientWidth, height: boardWrap.clientHeight }),
    glCanvas, // 3D renderer (#264); falls back to 2D when WebGL is unavailable
    storyContainer: boardWrap, // story overlay host (#270) — intro/dialogues/ending inside the window
  });
  window.__franekGame = game; // smoke-test / debug hook (same contract as fighting-cancer)

  let observer = null;
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(() => game.resize());
    observer.observe(boardWrap);
  }

  game.boot();
}
