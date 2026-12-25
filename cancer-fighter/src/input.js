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

// --- 3D camera controls (#293) -------------------------------------------------
// In 3D mode (input.set3D(true)) the movement vector stays the same normalized
// {x, y} pair — game.js maps it to controller3d's camera-relative moveX/moveZ
// (moveX = x, moveZ = -y). On top of that:
//   - keyboard Q/E orbit the camera yaw while held (orbitKeys),
//   - mouse drag / right-half touch drag orbit (consumeOrbit deltas),
//   - wheel / pinch-free dolly via consumeDolly,
//   - a right-half TAP still jumps (touch that never passes TAP_SLOP).
export const ORBIT_KEYS = { KeyQ: -1, KeyE: 1 }; // held-key yaw direction
export const ORBIT_KEY_RATE = 2.4; // rad/s while a Q/E key is held
export const TAP_SLOP = 14; // px — right-half touch travel beyond this = camera drag
export const MOUSE_ORBIT_SCALE = 0.005; // rad per px of mouse drag
export const TOUCH_ORBIT_SCALE = 0.008; // rad per px of touch drag
export const DOLLY_SCALE = 0.5; // world units per px of wheel delta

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

  // --- 3D mode state (#293) ----------------------------------------------------
  let mode3d = false;
  const orbitAcc = { yaw: 0, pitch: 0 }; // pointer/touch orbit deltas, consumed per frame
  let dollyAcc = 0; // wheel delta accumulator
  let mouseDrag = null; // {x, y} while a mouse button is held (3D mode only)
  let camTouch = null; // {id, lastX, lastY, moved} — right-half touch camera drag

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
    if (ORBIT_KEYS[e.code] && !state.keys.has(e.code)) {
      state.keys.add(e.code); // held-key camera orbit (Q/E, #293)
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
    // In 3D mode (#293) a right-half touch starts as a camera-drag candidate:
    // dragging orbits, a tap that never passes TAP_SLOP still jumps on release.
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
      } else if (mode3d) {
        camTouch = { id: t.identifier, startX: p.x, startY: p.y, lastX: p.x, lastY: p.y, travel: 0, moved: false };
        e.preventDefault();
      } else {
        state.jumpQueued = true;
        e.preventDefault();
      }
    }
  }

  function onTouchMove(e) {
    for (const t of e.changedTouches) {
      if (state.touch && t.identifier === state.touch.id) {
        const p = touchPos(t);
        state.touch.dx = p.x - state.touch.originX;
        state.touch.dy = p.y - state.touch.originY;
        e.preventDefault();
      } else if (camTouch && t.identifier === camTouch.id) {
        // 3D camera drag (#293): orbit by the per-move delta once the touch has
        // travelled past TAP_SLOP — below that it stays a jump tap on release.
        const p = touchPos(t);
        const dx = p.x - camTouch.lastX;
        const dy = p.y - camTouch.lastY;
        camTouch.lastX = p.x;
        camTouch.lastY = p.y;
        camTouch.travel += Math.abs(dx) + Math.abs(dy);
        if (!camTouch.moved && camTouch.travel > TAP_SLOP) camTouch.moved = true;
        if (camTouch.moved) {
          orbitAcc.yaw += dx * TOUCH_ORBIT_SCALE;
          orbitAcc.pitch += dy * TOUCH_ORBIT_SCALE;
        }
        e.preventDefault();
      }
    }
  }

  function onTouchEnd(e) {
    for (const t of e.changedTouches) {
      if (state.touch && t.identifier === state.touch.id) {
        state.touch = null;
        e.preventDefault();
      } else if (camTouch && t.identifier === camTouch.id) {
        // A right-half touch that never dragged was a tap → jump (#293).
        if (!camTouch.moved) state.jumpQueued = true;
        camTouch = null;
        e.preventDefault();
      }
    }
  }

  // --- mouse orbit / wheel dolly (3D mode only, #293) ---------------------------
  function onMouseDown(e) {
    if (!mode3d) return;
    mouseDrag = { x: e.clientX, y: e.clientY };
    e.preventDefault();
  }

  function onMouseMove(e) {
    if (!mode3d || !mouseDrag) return;
    const dx = e.clientX - mouseDrag.x;
    const dy = e.clientY - mouseDrag.y;
    mouseDrag = { x: e.clientX, y: e.clientY };
    orbitAcc.yaw += dx * MOUSE_ORBIT_SCALE;
    orbitAcc.pitch += dy * MOUSE_ORBIT_SCALE;
  }

  function onMouseUp() {
    mouseDrag = null;
  }

  function onWheel(e) {
    if (!mode3d) return;
    dollyAcc += e.deltaY * DOLLY_SCALE;
    e.preventDefault();
  }

  function attach() {
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    canvas.addEventListener("touchstart", onTouchStart, { passive: false });
    canvas.addEventListener("touchmove", onTouchMove, { passive: false });
    canvas.addEventListener("touchend", onTouchEnd, { passive: false });
    canvas.addEventListener("touchcancel", onTouchEnd, { passive: false });
    // Mouse orbit + wheel dolly for the 3D camera (#293) — inert until set3D(true).
    canvas.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
  }

  function detach() {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    canvas.removeEventListener("touchstart", onTouchStart);
    canvas.removeEventListener("touchmove", onTouchMove);
    canvas.removeEventListener("touchend", onTouchEnd);
    canvas.removeEventListener("touchcancel", onTouchEnd);
    canvas.removeEventListener("mousedown", onMouseDown);
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("mouseup", onMouseUp);
    canvas.removeEventListener("wheel", onWheel);
  }

  // Consume the accumulated pointer/touch orbit deltas (radians).
  function consumeOrbit() {
    const o = { yaw: orbitAcc.yaw, pitch: orbitAcc.pitch };
    orbitAcc.yaw = 0;
    orbitAcc.pitch = 0;
    return o;
  }

  // Consume the accumulated wheel dolly (world units).
  function consumeDolly() {
    const d = dollyAcc;
    dollyAcc = 0;
    return d;
  }

  // Held Q/E orbit direction (-1 / 0 / +1); the game multiplies by ORBIT_KEY_RATE·dt.
  function orbitKeys() {
    let yaw = 0;
    for (const code of state.keys) {
      if (ORBIT_KEYS[code]) yaw += ORBIT_KEYS[code];
    }
    return yaw;
  }

  // Enable/disable the 3D control scheme (#293). The 2D behaviour is untouched.
  function set3D(on) {
    mode3d = !!on;
    if (!mode3d) {
      mouseDrag = null;
      camTouch = null;
      orbitAcc.yaw = 0;
      orbitAcc.pitch = 0;
      dollyAcc = 0;
    }
  }

  return {
    state,
    update,
    attach,
    detach,
    keyboardVector,
    touchVector,
    consumeJump,
    consumeAction,
    set3D,
    consumeOrbit,
    consumeDolly,
    orbitKeys,
  };
}
