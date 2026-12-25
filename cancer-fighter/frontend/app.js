// EthOS native package UI — Franek Cancer Killer
// Contract: export function render(container, ctx) and render into container.
//
// Built snapshot of marcin/fighting-cancer (src/game.js + src/franek.js +
// src/input.js + styles.css) bundled into one ES module: the EthOS core loads
// the package entry as a blob module, so relative imports would not resolve.
// The board fills the window content area (not the whole viewport like the
// standalone game) and pauses while the tab is hidden.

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
    border: 1px solid var(--cf-border);
    border-radius: 14px;
    overflow: hidden;
    background: var(--cf-board);
}
.cf-canvas {
    display: block;
    width: 100%;
    height: 100%;
    touch-action: none;
}
`;

// ── Game (bundled from marcin/fighting-cancer, logic unchanged) ─────────────

const FRANEK_SPEED = 240; // px per second
const MAX_DT = 0.1; // s — clamp delta so a background tab cannot teleport Franek

function createFranek(boardW, boardH) {
    return { x: boardW / 2, y: boardH / 2, r: 18 };
}

function stepFranek(franek, vector, dt, boardW, boardH) {
    franek.x += vector.x * FRANEK_SPEED * dt;
    franek.y += vector.y * FRANEK_SPEED * dt;
    clampFranek(franek, boardW, boardH);
}

function clampFranek(franek, boardW, boardH) {
    const minX = franek.r;
    const minY = franek.r;
    const maxX = Math.max(minX, boardW - franek.r);
    const maxY = Math.max(minY, boardH - franek.r);
    franek.x = Math.min(maxX, Math.max(minX, franek.x));
    franek.y = Math.min(maxY, Math.max(minY, franek.y));
}

function drawFranek(ctx, franek) {
    const { x, y, r } = franek;
    ctx.save();
    ctx.fillStyle = "#4fc3f7";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#0b1020";
    ctx.beginPath();
    ctx.arc(x - r * 0.35, y - r * 0.25, r * 0.15, 0, Math.PI * 2);
    ctx.arc(x + r * 0.35, y - r * 0.25, r * 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#0b1020";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y + r * 0.1, r * 0.5, 0.2 * Math.PI, 0.8 * Math.PI);
    ctx.stroke();
    ctx.restore();
}

const KEY_MAP = {
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    KeyW: { x: 0, y: -1 },
    KeyS: { x: 0, y: 1 },
    KeyA: { x: -1, y: 0 },
    KeyD: { x: 1, y: 0 },
};

function createInput(canvas) {
    const state = { vector: { x: 0, y: 0 }, keys: new Set(), touch: null };
    const JOYSTICK_RADIUS = 60; // px

    function keyboardVector() {
        let x = 0;
        let y = 0;
        for (const code of state.keys) {
            const dir = KEY_MAP[code];
            if (dir) {
                x += dir.x;
                y += dir.y;
            }
        }
        const len = Math.hypot(x, y);
        if (len > 0) {
            x /= len;
            y /= len;
        }
        return { x, y };
    }

    function touchVector() {
        if (!state.touch) return { x: 0, y: 0 };
        const { dx, dy } = state.touch;
        const len = Math.hypot(dx, dy);
        if (len === 0) return { x: 0, y: 0 };
        const clamped = Math.min(len, JOYSTICK_RADIUS) / JOYSTICK_RADIUS;
        return { x: (dx / len) * clamped, y: (dy / len) * clamped };
    }

    function update() {
        const kb = keyboardVector();
        const tc = touchVector();
        state.vector = (state.touch && Math.hypot(tc.x, tc.y) > 0) ? tc : kb;
    }

    function onKeyDown(e) {
        if (KEY_MAP[e.code]) {
            state.keys.add(e.code);
            e.preventDefault();
        }
    }

    function onKeyUp(e) {
        state.keys.delete(e.code);
    }

    function touchPos(t) {
        const rect = canvas.getBoundingClientRect();
        return { x: t.clientX - rect.left, y: t.clientY - rect.top };
    }

    function onTouchStart(e) {
        // Joystick zone: left half of the board, bottom half.
        const rect = canvas.getBoundingClientRect();
        for (const t of e.changedTouches) {
            const p = touchPos(t);
            if (p.x < rect.width / 2 && p.y > rect.height / 2) {
                state.touch = { id: t.identifier, originX: p.x, originY: p.y, dx: 0, dy: 0 };
                e.preventDefault();
            }
        }
    }

    function onTouchMove(e) {
        if (!state.touch) return;
        for (const t of e.changedTouches) {
            if (t.identifier === state.touch.id) {
                const p = touchPos(t);
                state.touch.dx = p.x - state.touch.originX;
                state.touch.dy = p.y - state.touch.originY;
                e.preventDefault();
            }
        }
    }

    function onTouchEnd(e) {
        if (!state.touch) return;
        for (const t of e.changedTouches) {
            if (t.identifier === state.touch.id) {
                state.touch = null;
                e.preventDefault();
            }
        }
    }

    function attach() {
        window.addEventListener("keydown", onKeyDown);
        window.addEventListener("keyup", onKeyUp);
        canvas.addEventListener("touchstart", onTouchStart, { passive: false });
        canvas.addEventListener("touchmove", onTouchMove, { passive: false });
        canvas.addEventListener("touchend", onTouchEnd, { passive: false });
        canvas.addEventListener("touchcancel", onTouchEnd, { passive: false });
    }

    function detach() {
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("keyup", onKeyUp);
        canvas.removeEventListener("touchstart", onTouchStart);
        canvas.removeEventListener("touchmove", onTouchMove);
        canvas.removeEventListener("touchend", onTouchEnd);
        canvas.removeEventListener("touchcancel", onTouchEnd);
    }

    return { state, update, attach, detach };
}

function computeDelta(lastTime, now, maxDt = MAX_DT) {
    if (lastTime == null) return 0;
    const dt = (now - lastTime) / 1000;
    return Math.min(dt, maxDt);
}

// ── EthOS window mount ───────────────────────────────────────────────────────

export function render(container, ctx) {
    container.replaceChildren();
    const style = document.createElement('style');
    style.textContent = STYLE;
    const root = document.createElement('div');
    root.className = 'cf-root';
    // Static markup only — built with createElement/textContent (no innerHTML).
    const head = document.createElement('div');
    head.className = 'cf-head';
    const title = document.createElement('h1');
    title.textContent = 'Franek cancer killer';
    const hint = document.createElement('p');
    hint.className = 'cf-hint';
    hint.textContent = `Arrow keys / WASD — or touch the bottom-left of the board (virtual joystick). Native EthOS package · v${String(ctx?.pkg?.version || '1.0.0')}`;
    head.append(title, hint);
    const boardWrap = document.createElement('div');
    boardWrap.className = 'cf-board-wrap';
    const canvas = document.createElement('canvas');
    canvas.className = 'cf-canvas';
    boardWrap.append(canvas);
    root.append(head, boardWrap);
    container.append(style, root);

    const wrap = boardWrap;
    const ctx2d = canvas.getContext('2d');
    const input = createInput(canvas);

    let boardW = 0;
    let boardH = 0;
    let franek = null;
    let rafId = null;
    let lastTime = null;
    let paused = false;

    function resize() {
        const dpr = window.devicePixelRatio || 1;
        // The board fills the EthOS window content area, not the whole viewport.
        boardW = Math.max(1, wrap.clientWidth);
        boardH = Math.max(1, wrap.clientHeight);
        canvas.width = Math.round(boardW * dpr);
        canvas.height = Math.round(boardH * dpr);
        ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (!franek) {
            franek = createFranek(boardW, boardH);
        } else {
            clampFranek(franek, boardW, boardH);
        }
    }

    function draw() {
        ctx2d.fillStyle = '#0b1020';
        ctx2d.fillRect(0, 0, boardW, boardH);
        drawFranek(ctx2d, franek);
        drawJoystick();
    }

    function drawJoystick() {
        const t = input.state.touch;
        if (!t) return;
        ctx2d.save();
        ctx2d.globalAlpha = 0.35;
        ctx2d.strokeStyle = '#4fc3f7';
        ctx2d.lineWidth = 2;
        ctx2d.beginPath();
        ctx2d.arc(t.originX, t.originY, 60, 0, Math.PI * 2);
        ctx2d.stroke();
        ctx2d.fillStyle = '#4fc3f7';
        ctx2d.beginPath();
        ctx2d.arc(t.originX + t.dx, t.originY + t.dy, 22, 0, Math.PI * 2);
        ctx2d.fill();
        ctx2d.restore();
    }

    function frame(now) {
        if (paused) return;
        const dt = computeDelta(lastTime, now);
        lastTime = now;
        input.update();
        stepFranek(franek, input.state.vector, dt, boardW, boardH);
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
        else start();
    }

    input.attach();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (observer) observer.observe(wrap);
    resize();
    start();
}