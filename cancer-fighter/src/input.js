// Input layer: touch (virtual joystick, bottom-left) OR keyboard (arrows + WASD).
// Both produce the same normalized movement vector {x, y} in [-1, 1].
// Platformer (#7): jump + action are edge-triggered one-shots on top of the vector:
// keyboard Space/↑/W/Z = jump, X/J/K = action; touch right half = jump, with a
// dedicated action button circle in the bottom-right corner.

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

// One-shot buttons (platformer). Pure sets so tests can assert the mapping.
export const JUMP_KEYS = new Set(["Space", "ArrowUp", "KeyW", "KeyZ"]);
export const ACTION_KEYS = new Set(["KeyX", "KeyJ", "KeyK"]);

export function isJumpKey(code) {
  return JUMP_KEYS.has(code);
}

export function isActionKey(code) {
  return ACTION_KEYS.has(code);
}

// Action button geometry (touch): circle in the bottom-right corner.
export const ACTION_BUTTON = { dx: 90, dy: 110, r: 64 }; // offsets from right/bottom edge

// Classify a touch point into a control zone. Pure — testable headless.
//   "joystick" — left half, bottom half (movement)
//   "action"   — inside the action-button circle (bottom-right)
//   "jump"     — anywhere else on the right half
export function touchZone(x, y, width, height) {
  if (x < width / 2 && y > height / 2) return "joystick";
  const cx = width - ACTION_BUTTON.dx;
  const cy = height - ACTION_BUTTON.dy;
  if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= ACTION_BUTTON.r * ACTION_BUTTON.r) {
    return "action";
  }
  return "jump";
}

export function createInput(canvas) {
  const state = {
    vector: { x: 0, y: 0 },
    keys: new Set(),
    touch: null, // {id, originX, originY, dx, dy}
    jumpQueued: false, // edge-triggered one-shots, consumed by the game loop
    actionQueued: false,
  };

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
    // Touch wins when active; otherwise keyboard. Both are normalized the same way.
    state.vector = (state.touch && Math.hypot(tc.x, tc.y) > 0) ? tc : kb;
  }

  // Consume the queued one-shots (return true at most once per press).
  function consumeJump() {
    const j = state.jumpQueued;
    state.jumpQueued = false;
    return j;
  }

  function consumeAction() {
    const a = state.actionQueued;
    state.actionQueued = false;
    return a;
  }

  function onKeyDown(e) {
    if (KEY_MAP[e.code]) {
      state.keys.add(e.code);
      e.preventDefault();
    }
    if (!e.repeat) {
      if (isJumpKey(e.code)) {
        state.jumpQueued = true;
        e.preventDefault();
      } else if (isActionKey(e.code)) {
        state.actionQueued = true;
        e.preventDefault();
      }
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
    // Joystick zone: left half of the screen, bottom half. Right-half taps are
    // jump, except inside the action-button circle (bottom-right corner).
    const rect = canvas.getBoundingClientRect();
    for (const t of e.changedTouches) {
      const p = touchPos(t);
      const zone = touchZone(p.x, p.y, rect.width, rect.height);
      if (zone === "joystick") {
        state.touch = { id: t.identifier, originX: p.x, originY: p.y, dx: 0, dy: 0 };
        e.preventDefault();
      } else if (zone === "action") {
        state.actionQueued = true;
        e.preventDefault();
      } else {
        state.jumpQueued = true;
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

  return { state, update, attach, detach, keyboardVector, touchVector, consumeJump, consumeAction };
}
