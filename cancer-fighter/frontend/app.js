// src/input.js
var KEY_MAP = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  KeyW: { x: 0, y: -1 },
  KeyS: { x: 0, y: 1 },
  KeyA: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 }
};
var JUMP_KEYS = /* @__PURE__ */ new Set(["Space", "ArrowUp", "KeyW", "KeyZ"]);
var ACTION_KEYS = /* @__PURE__ */ new Set(["KeyX", "KeyJ", "KeyK"]);
function isJumpKey(code) {
  return JUMP_KEYS.has(code);
}
function isActionKey(code) {
  return ACTION_KEYS.has(code);
}
var ACTION_BUTTON = { dx: 90, dy: 110, r: 64 };
var ORBIT_KEYS = { KeyQ: -1, KeyE: 1 };
var ORBIT_KEY_RATE = 2.4;
var TAP_SLOP = 14;
var MOUSE_ORBIT_SCALE = 5e-3;
var TOUCH_ORBIT_SCALE = 8e-3;
var DOLLY_SCALE = 0.5;
function touchZone(x2, y2, width, height) {
  if (x2 < width / 2 && y2 > height / 2) return "joystick";
  const cx = width - ACTION_BUTTON.dx;
  const cy = height - ACTION_BUTTON.dy;
  if ((x2 - cx) * (x2 - cx) + (y2 - cy) * (y2 - cy) <= ACTION_BUTTON.r * ACTION_BUTTON.r) {
    return "action";
  }
  return "jump";
}
function createInput(canvas) {
  const state = {
    vector: { x: 0, y: 0 },
    keys: /* @__PURE__ */ new Set(),
    touch: null,
    // {id, originX, originY, dx, dy}
    jumpQueued: false,
    // edge-triggered one-shots, consumed by the game loop
    actionQueued: false
  };
  let mode3d = false;
  const orbitAcc = { yaw: 0, pitch: 0 };
  let dollyAcc = 0;
  let mouseDrag = null;
  let camTouch = null;
  const JOYSTICK_RADIUS = 60;
  function keyboardVector() {
    let x2 = 0;
    let y2 = 0;
    for (const code of state.keys) {
      const dir = KEY_MAP[code];
      if (dir) {
        x2 += dir.x;
        y2 += dir.y;
      }
    }
    const len = Math.hypot(x2, y2);
    if (len > 0) {
      x2 /= len;
      y2 /= len;
    }
    return { x: x2, y: y2 };
  }
  function touchVector() {
    if (!state.touch) return { x: 0, y: 0 };
    const { dx, dy } = state.touch;
    const len = Math.hypot(dx, dy);
    if (len === 0) return { x: 0, y: 0 };
    const clamped = Math.min(len, JOYSTICK_RADIUS) / JOYSTICK_RADIUS;
    return { x: dx / len * clamped, y: dy / len * clamped };
  }
  function update() {
    const kb = keyboardVector();
    const tc2 = touchVector();
    state.vector = state.touch && Math.hypot(tc2.x, tc2.y) > 0 ? tc2 : kb;
  }
  function consumeJump() {
    const j2 = state.jumpQueued;
    state.jumpQueued = false;
    return j2;
  }
  function consumeAction() {
    const a2 = state.actionQueued;
    state.actionQueued = false;
    return a2;
  }
  function onKeyDown(e2) {
    if (KEY_MAP[e2.code]) {
      state.keys.add(e2.code);
      e2.preventDefault();
    }
    if (ORBIT_KEYS[e2.code] && !state.keys.has(e2.code)) {
      state.keys.add(e2.code);
      e2.preventDefault();
    }
    if (!e2.repeat) {
      if (isJumpKey(e2.code)) {
        state.jumpQueued = true;
        e2.preventDefault();
      } else if (isActionKey(e2.code)) {
        state.actionQueued = true;
        e2.preventDefault();
      }
    }
  }
  function onKeyUp(e2) {
    state.keys.delete(e2.code);
  }
  function touchPos(t2) {
    const rect = canvas.getBoundingClientRect();
    return { x: t2.clientX - rect.left, y: t2.clientY - rect.top };
  }
  function onTouchStart(e2) {
    const rect = canvas.getBoundingClientRect();
    for (const t2 of e2.changedTouches) {
      const p2 = touchPos(t2);
      const zone = touchZone(p2.x, p2.y, rect.width, rect.height);
      if (zone === "joystick") {
        state.touch = { id: t2.identifier, originX: p2.x, originY: p2.y, dx: 0, dy: 0 };
        e2.preventDefault();
      } else if (zone === "action") {
        state.actionQueued = true;
        e2.preventDefault();
      } else if (mode3d) {
        camTouch = { id: t2.identifier, startX: p2.x, startY: p2.y, lastX: p2.x, lastY: p2.y, travel: 0, moved: false };
        e2.preventDefault();
      } else {
        state.jumpQueued = true;
        e2.preventDefault();
      }
    }
  }
  function onTouchMove(e2) {
    for (const t2 of e2.changedTouches) {
      if (state.touch && t2.identifier === state.touch.id) {
        const p2 = touchPos(t2);
        state.touch.dx = p2.x - state.touch.originX;
        state.touch.dy = p2.y - state.touch.originY;
        e2.preventDefault();
      } else if (camTouch && t2.identifier === camTouch.id) {
        const p2 = touchPos(t2);
        const dx = p2.x - camTouch.lastX;
        const dy = p2.y - camTouch.lastY;
        camTouch.lastX = p2.x;
        camTouch.lastY = p2.y;
        camTouch.travel += Math.abs(dx) + Math.abs(dy);
        if (!camTouch.moved && camTouch.travel > TAP_SLOP) camTouch.moved = true;
        if (camTouch.moved) {
          orbitAcc.yaw += dx * TOUCH_ORBIT_SCALE;
          orbitAcc.pitch += dy * TOUCH_ORBIT_SCALE;
        }
        e2.preventDefault();
      }
    }
  }
  function onTouchEnd(e2) {
    for (const t2 of e2.changedTouches) {
      if (state.touch && t2.identifier === state.touch.id) {
        state.touch = null;
        e2.preventDefault();
      } else if (camTouch && t2.identifier === camTouch.id) {
        if (!camTouch.moved) state.jumpQueued = true;
        camTouch = null;
        e2.preventDefault();
      }
    }
  }
  function onMouseDown(e2) {
    if (!mode3d) return;
    mouseDrag = { x: e2.clientX, y: e2.clientY };
    e2.preventDefault();
  }
  function onMouseMove(e2) {
    if (!mode3d || !mouseDrag) return;
    const dx = e2.clientX - mouseDrag.x;
    const dy = e2.clientY - mouseDrag.y;
    mouseDrag = { x: e2.clientX, y: e2.clientY };
    orbitAcc.yaw += dx * MOUSE_ORBIT_SCALE;
    orbitAcc.pitch += dy * MOUSE_ORBIT_SCALE;
  }
  function onMouseUp() {
    mouseDrag = null;
  }
  function onWheel(e2) {
    if (!mode3d) return;
    dollyAcc += e2.deltaY * DOLLY_SCALE;
    e2.preventDefault();
  }
  function attach() {
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    canvas.addEventListener("touchstart", onTouchStart, { passive: false });
    canvas.addEventListener("touchmove", onTouchMove, { passive: false });
    canvas.addEventListener("touchend", onTouchEnd, { passive: false });
    canvas.addEventListener("touchcancel", onTouchEnd, { passive: false });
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
  function consumeOrbit() {
    const o2 = { yaw: orbitAcc.yaw, pitch: orbitAcc.pitch };
    orbitAcc.yaw = 0;
    orbitAcc.pitch = 0;
    return o2;
  }
  function consumeDolly() {
    const d2 = dollyAcc;
    dollyAcc = 0;
    return d2;
  }
  function orbitKeys() {
    let yaw = 0;
    for (const code of state.keys) {
      if (ORBIT_KEYS[code]) yaw += ORBIT_KEYS[code];
    }
    return yaw;
  }
  function set3D(on2) {
    mode3d = !!on2;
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
    orbitKeys
  };
}

// src/audio.js
var WAVES = /* @__PURE__ */ new Set(["sine", "square", "sawtooth", "triangle"]);
var SFX_DEFS = {
  jump: { wave: "square", from: 320, to: 660, duration: 0.18, gain: 0.22 },
  collect: { wave: "sine", from: 880, to: 1320, duration: 0.15, gain: 0.28 },
  hit: { wave: "sawtooth", from: 220, to: 70, duration: 0.3, gain: 0.32 },
  powerup: { wave: "triangle", from: 440, to: 1760, duration: 0.4, gain: 0.28 },
  checkpoint: { wave: "sine", from: 523, to: 784, duration: 0.25, gain: 0.26 }
};
var THEME_NOTES = [
  [523.25, 0, 0.18],
  [659.25, 0.18, 0.18],
  [783.99, 0.36, 0.18],
  [1046.5, 0.54, 0.4]
];
var MUTE_STORAGE_KEY = "franek\u2026uted";
function validateSfxDef(def) {
  if (!def || typeof def !== "object") return false;
  if (!WAVES.has(def.wave)) return false;
  if (!(def.from > 0 && def.to > 0)) return false;
  if (!(def.duration >= 0.05 && def.duration <= 1.5)) return false;
  if (!(def.gain > 0 && def.gain <= 0.5)) return false;
  return true;
}
function createAudio() {
  let ctx = null;
  let master = null;
  let themePlayed = false;
  let muted = false;
  try {
    muted = typeof localStorage !== "undefined" && localStorage.getItem(MUTE_STORAGE_KEY) === "1";
  } catch {
    muted = false;
  }
  function ensureCtx() {
    if (ctx) return ctx;
    const Ctor = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
    if (!Ctor) return null;
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(ctx.destination);
    return ctx;
  }
  function unlock() {
    const c2 = ensureCtx();
    if (!c2) return false;
    if (c2.state === "suspended") c2.resume().catch(() => {
    });
    if (!themePlayed) {
      themePlayed = true;
      playTheme();
    }
    return true;
  }
  function playSfx(name) {
    if (muted) return;
    const def = SFX_DEFS[name];
    if (!def || !validateSfxDef(def)) return;
    const c2 = ensureCtx();
    if (!c2 || c2.state !== "running") return;
    const t2 = c2.currentTime;
    const osc = c2.createOscillator();
    const gain = c2.createGain();
    osc.type = def.wave;
    osc.frequency.setValueAtTime(def.from, t2);
    osc.frequency.exponentialRampToValueAtTime(def.to, t2 + def.duration);
    gain.gain.setValueAtTime(1e-4, t2);
    gain.gain.exponentialRampToValueAtTime(def.gain, t2 + 0.015);
    gain.gain.exponentialRampToValueAtTime(1e-4, t2 + def.duration);
    osc.connect(gain).connect(master);
    osc.start(t2);
    osc.stop(t2 + def.duration + 0.02);
  }
  function playTheme() {
    if (muted) return;
    const c2 = ensureCtx();
    if (!c2 || c2.state !== "running") return;
    const t0 = c2.currentTime;
    for (const [freq, start, dur] of THEME_NOTES) {
      const osc = c2.createOscillator();
      const gain = c2.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, t0 + start);
      gain.gain.setValueAtTime(1e-4, t0 + start);
      gain.gain.exponentialRampToValueAtTime(0.22, t0 + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(1e-4, t0 + start + dur);
      osc.connect(gain).connect(master);
      osc.start(t0 + start);
      osc.stop(t0 + start + dur + 0.02);
    }
  }
  function toggleMute() {
    muted = !muted;
    if (master) master.gain.value = muted ? 0 : 1;
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, muted ? "1" : "0");
    } catch {
    }
    return muted;
  }
  return {
    unlock,
    play: playSfx,
    playTheme,
    toggleMute,
    isMuted: () => muted
  };
}

// src/franek.js
var FRANEK_SPEED = 240;
var ANIMATIONS = ["idle", "run", "jump", "land", "attack", "damage", "death"];
var ANIM_FPS = { idle: 3, run: 8, jump: 1, land: 1, attack: 10, damage: 1, death: 4 };
var LOCKED_STATES = /* @__PURE__ */ new Set(["attack", "damage", "death"]);
function setAnimation(franek, state) {
  if (!ANIMATIONS.includes(state)) return false;
  if (franek.anim.state === state) return true;
  franek.anim = { state, time: 0, frame: 0 };
  return true;
}
function updateAnimation(franek, dt2) {
  const a2 = franek.anim;
  a2.time += dt2;
  a2.frame = Math.floor(a2.time * ANIM_FPS[a2.state]);
}
var GRAVITY = 2200;
var JUMP_VELOCITY = -1e3;
var MAX_FALL = 1300;
var FRANEK_HW = 12;
var FRANEK_HH = 15;
function createPlatformerFranek(x2, y2) {
  return {
    x: x2,
    y: y2,
    hw: FRANEK_HW,
    hh: FRANEK_HH,
    vx: 0,
    vy: 0,
    onGround: false,
    facing: 1,
    // 1 = right, -1 = left (sprite flip)
    anim: { state: "idle", time: 0, frame: 0 }
  };
}
function overlapsPlatform(franek, p2) {
  return franek.x - franek.hw < p2.x + p2.w && franek.x + franek.hw > p2.x && franek.y - franek.hh < p2.y + p2.h && franek.y + franek.hh > p2.y;
}
function stepPhysics(franek, moveX, jumpPressed, dt2, platforms, worldW, worldH) {
  const events = { landed: false, jumped: false, fell: false };
  const wasOnGround = franek.onGround;
  franek.vx = moveX * FRANEK_SPEED;
  if (moveX !== 0) franek.facing = moveX > 0 ? 1 : -1;
  if (jumpPressed && franek.onGround) {
    franek.vy = JUMP_VELOCITY;
    franek.onGround = false;
    events.jumped = true;
  }
  franek.vy = Math.min(franek.vy + GRAVITY * dt2, MAX_FALL);
  franek.x += franek.vx * dt2;
  for (const p2 of platforms) {
    if (!overlapsPlatform(franek, p2)) continue;
    if (franek.vx > 0) franek.x = p2.x - franek.hw;
    else if (franek.vx < 0) franek.x = p2.x + p2.w + franek.hw;
    franek.vx = 0;
  }
  franek.x = Math.min(worldW - franek.hw, Math.max(franek.hw, franek.x));
  franek.y += franek.vy * dt2;
  franek.onGround = false;
  for (const p2 of platforms) {
    if (!overlapsPlatform(franek, p2)) continue;
    if (franek.vy > 0) {
      franek.y = p2.y - franek.hh;
      franek.vy = 0;
      franek.onGround = true;
      if (!wasOnGround) events.landed = true;
    } else if (franek.vy < 0) {
      franek.y = p2.y + p2.h + franek.hh;
      franek.vy = 0;
    }
  }
  if (franek.y - franek.hh > worldH) events.fell = true;
  return events;
}
function platformerAnimation(franek, moveX, justLanded) {
  if (LOCKED_STATES.has(franek.anim.state)) return franek.anim.state;
  let next;
  if (!franek.onGround) next = "jump";
  else if (justLanded) next = "land";
  else next = moveX !== 0 ? "run" : "idle";
  if (next !== franek.anim.state) setAnimation(franek, next);
  return franek.anim.state;
}

// src/levels.js
var WORLD_H = 800;
var GROUND_Y = 720;
var LEUKOCYTE_R = 26;
var LEUKOCYTE_BASE_POINTS = 100;
var MAX_COMBO = 5;
function createScoreTracker() {
  return { score: 0, combo: 0, bestCombo: 0, collected: 0 };
}
function collectPoints(tracker, multiplier = 1) {
  tracker.combo = Math.min(tracker.combo + 1, MAX_COMBO);
  tracker.bestCombo = Math.max(tracker.bestCombo, tracker.combo);
  const points = LEUKOCYTE_BASE_POINTS * tracker.combo * multiplier;
  tracker.score += points;
  tracker.collected += 1;
  return points;
}
function breakCombo(tracker) {
  tracker.combo = 0;
}
function rectOverlap(cx, cy, hw, hh2, b2) {
  return cx - hw < b2.x + b2.w && cx + hw > b2.x && cy - hh2 < b2.y + b2.h && cy + hh2 > b2.y;
}
function distSq(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}
function canCollect(cx, cy, hw, hh2, leukocyte) {
  const nx = Math.max(cx - hw, Math.min(leukocyte.x, cx + hw));
  const ny = Math.max(cy - hh2, Math.min(leukocyte.y, cy + hh2));
  return distSq(nx, ny, leukocyte.x, leukocyte.y) <= LEUKOCYTE_R * LEUKOCYTE_R;
}
var ground = (x2, w2) => ({ x: x2, y: GROUND_Y, w: w2, h: WORLD_H - GROUND_Y });
var LEVELS = [
  {
    id: "naczynia",
    name: "Naczynia",
    worldW: 2400,
    spawn: { x: 120, y: GROUND_Y - 15 },
    platforms: [
      ground(0, 620),
      ground(720, 520),
      ground(1340, 520),
      ground(1960, 440),
      // gentle floating steps (rise 140 px from the ground)
      { x: 320, y: 580, w: 130, h: 22 },
      { x: 900, y: 580, w: 130, h: 22 },
      { x: 1500, y: 580, w: 130, h: 22 },
      { x: 2060, y: 580, w: 130, h: 22 }
    ],
    leukocytes: [
      { x: 180, y: 670 },
      // tutorial pickup near the spawn
      { x: 385, y: 530 },
      { x: 965, y: 530 },
      { x: 1565, y: 530 },
      { x: 2125, y: 530 },
      { x: 670, y: 620 },
      // over the first gaps
      { x: 1290, y: 620 },
      { x: 1910, y: 620 }
    ],
    checkpoints: [{ x: 1340, y: GROUND_Y - 90, w: 40, h: 90 }],
    goal: { x: 2320, y: GROUND_Y - 110, w: 60, h: 110 },
    // Tumours (#9): gentle intro — two small patrollers and one big slow tumour,
    // all clear of the spawn (x=120) and the goal. Patrols stay on ground segments.
    enemies: [
      { type: "small", x: 400, groundY: GROUND_Y, patrol: [220, 560] },
      { type: "small", x: 1e3, groundY: GROUND_Y, patrol: [760, 1180] },
      { type: "big", x: 1600, groundY: GROUND_Y, patrol: [1380, 1820] }
    ],
    // Power-ups (#9): tarcza above the first floating step (a small jump detour).
    powerups: [{ type: "tarcza", x: 385, y: 460 }]
  },
  {
    id: "serce",
    name: "Serce",
    worldW: 2800,
    spawn: { x: 120, y: GROUND_Y - 15 },
    platforms: [
      ground(0, 480),
      ground(640, 380),
      ground(1180, 360),
      ground(1700, 380),
      ground(2240, 560),
      // floating steps + two-tier stairs (rise 140 then 120 px)
      { x: 260, y: 580, w: 110, h: 22 },
      { x: 430, y: 460, w: 110, h: 22 },
      { x: 760, y: 580, w: 110, h: 22 },
      { x: 920, y: 460, w: 110, h: 22 },
      { x: 1800, y: 580, w: 110, h: 22 },
      { x: 2400, y: 580, w: 110, h: 22 }
    ],
    leukocytes: [
      { x: 315, y: 530 },
      { x: 485, y: 410 },
      // top of the first stair
      { x: 815, y: 530 },
      { x: 975, y: 410 },
      // top of the second stair (over a gap — risky route)
      { x: 1350, y: 670 },
      { x: 1855, y: 530 },
      { x: 2455, y: 530 },
      { x: 560, y: 620 },
      // over the gaps
      { x: 1100, y: 620 },
      { x: 1620, y: 620 },
      { x: 2160, y: 620 }
    ],
    checkpoints: [
      { x: 1180, y: GROUND_Y - 90, w: 40, h: 90 },
      { x: 2240, y: GROUND_Y - 90, w: 40, h: 90 }
    ],
    goal: { x: 2720, y: GROUND_Y - 110, w: 60, h: 110 },
    // Tumours (#9): a medium chaser joins the patrol; the big tumour guards the
    // last stretch before the goal.
    enemies: [
      { type: "small", x: 320, groundY: GROUND_Y, patrol: [200, 440] },
      { type: "medium", x: 850, groundY: GROUND_Y, patrol: [680, 980] },
      { type: "big", x: 1900, groundY: GROUND_Y, patrol: [1740, 2040] },
      { type: "medium", x: 2450, groundY: GROUND_Y, patrol: [2280, 2640] }
    ],
    // Power-ups (#9): tarcza over the risky second stair, szczepionka mid-level.
    powerups: [
      { type: "tarcza", x: 975, y: 340 },
      { type: "szczepionka", x: 1620, y: 560 }
    ]
  },
  {
    id: "pluca",
    name: "P\u0142uca",
    worldW: 3200,
    spawn: { x: 120, y: GROUND_Y - 15 },
    platforms: [
      ground(0, 420),
      ground(590, 270),
      ground(1030, 270),
      ground(1470, 270),
      ground(1910, 270),
      ground(2350, 270),
      ground(2790, 410),
      // narrow staggered platforms — hardest routing, several hover over gaps
      { x: 200, y: 580, w: 90, h: 22 },
      { x: 340, y: 460, w: 90, h: 22 },
      { x: 700, y: 580, w: 90, h: 22 },
      { x: 890, y: 460, w: 90, h: 22 },
      { x: 1560, y: 580, w: 90, h: 22 },
      { x: 1700, y: 460, w: 90, h: 22 },
      { x: 2440, y: 580, w: 90, h: 22 },
      { x: 2580, y: 460, w: 90, h: 22 },
      { x: 2900, y: 580, w: 90, h: 22 }
    ],
    leukocytes: [
      { x: 245, y: 530 },
      { x: 385, y: 410 },
      { x: 745, y: 530 },
      { x: 935, y: 410 },
      { x: 1150, y: 670 },
      { x: 1605, y: 530 },
      { x: 1745, y: 410 },
      { x: 2050, y: 670 },
      { x: 2485, y: 530 },
      { x: 2625, y: 410 },
      { x: 2945, y: 530 },
      { x: 505, y: 620 },
      // over the gaps
      { x: 945, y: 620 },
      { x: 1385, y: 620 },
      { x: 1825, y: 620 },
      { x: 2265, y: 620 },
      { x: 2705, y: 620 }
    ],
    checkpoints: [
      { x: 1030, y: GROUND_Y - 90, w: 40, h: 90 },
      { x: 1910, y: GROUND_Y - 90, w: 40, h: 90 },
      { x: 2790, y: GROUND_Y - 90, w: 40, h: 90 }
    ],
    goal: { x: 3120, y: GROUND_Y - 110, w: 60, h: 110 },
    // Tumours (#9): the hardest board — six tumours alternating patrol/chase,
    // every patrol clear of the spawn (x=120).
    enemies: [
      { type: "small", x: 300, groundY: GROUND_Y, patrol: [180, 390] },
      { type: "medium", x: 720, groundY: GROUND_Y, patrol: [620, 830] },
      { type: "big", x: 1150, groundY: GROUND_Y, patrol: [1060, 1270] },
      { type: "medium", x: 1600, groundY: GROUND_Y, patrol: [1500, 1710] },
      { type: "big", x: 2050, groundY: GROUND_Y, patrol: [1940, 2150] },
      { type: "medium", x: 2950, groundY: GROUND_Y, patrol: [2820, 3160] }
    ],
    // Power-ups (#9): one of each kind, each a jump detour off a stair top.
    powerups: [
      { type: "tarcza", x: 385, y: 350 },
      { type: "super_leukocyt", x: 935, y: 340 },
      { type: "szczepionka", x: 1745, y: 340 }
    ]
  }
];
function getLevel(index) {
  return LEVELS[index] || null;
}
function levelCount() {
  return LEVELS.length;
}
function nextLevelIndex(index) {
  return index + 1 < LEVELS.length ? index + 1 : null;
}

// src/enemies.js
var ENEMY_DEFS = {
  small: { hw: 12, hh: 12, speed: 60, chaseRange: 0 },
  medium: { hw: 16, hh: 16, speed: 95, chaseRange: 260 },
  big: { hw: 22, hh: 22, speed: 45, chaseRange: 0 }
};
var CHASE_VERTICAL_RANGE = 140;
var STOMP_BOUNCE = -700;
var ATTACK_RANGE = 42;
var ATTACK_DURATION = 0.25;
var ENEMY_BASE_POINTS = { small: 150, medium: 250, big: 400 };
var MAX_HP = 3;
var INVULN_TIME = 1.5;
function createHealth() {
  return { hp: MAX_HP, invuln: 0 };
}
function stepHealth(health, dt2) {
  health.invuln = Math.max(0, health.invuln - dt2);
}
function takeDamage(health) {
  if (health.hp <= 0 || health.invuln > 0) return false;
  health.hp -= 1;
  health.invuln = INVULN_TIME;
  return true;
}
function isDead(health) {
  return health.hp <= 0;
}
function reviveHealth(health) {
  health.hp = MAX_HP;
  health.invuln = INVULN_TIME * 2;
}
function createEnemy(type, x2, groundY, patrol = null) {
  const def = ENEMY_DEFS[type];
  if (!def) throw new Error(`unknown enemy type: ${type}`);
  return {
    type,
    x: x2,
    y: groundY - def.hh,
    // centre sits on the surface
    hw: def.hw,
    hh: def.hh,
    dir: 1,
    // 1 = right, -1 = left (sprite flip)
    alive: true,
    animTime: 0,
    chasing: false,
    // true while a medium hunts Franek (3D lean/glow feedback, #266)
    lastDefeat: null,
    // "stomp" | "attack" — set when the tumour is defeated (#266)
    patrol: patrol ? { minX: patrol[0], maxX: patrol[1] } : null
  };
}
function boxesOverlap(a2, b2) {
  return a2.x - a2.hw < b2.x + b2.w && a2.x + a2.hw > b2.x && a2.y - a2.hh < b2.y + b2.h && a2.y + a2.hh > b2.y;
}
function enemyBox(e2) {
  return { x: e2.x - e2.hw, y: e2.y - e2.hh, w: e2.hw * 2, h: e2.hh * 2 };
}
function stepEnemies(enemies, dt2, franek) {
  for (const e2 of enemies) {
    if (!e2.alive) continue;
    const def = ENEMY_DEFS[e2.type];
    let dir = e2.dir;
    const nearFranek = def.chaseRange > 0 && Math.abs(franek.x - e2.x) <= def.chaseRange && Math.abs(franek.y - e2.y) <= CHASE_VERTICAL_RANGE;
    if (nearFranek) dir = franek.x > e2.x ? 1 : -1;
    e2.chasing = nearFranek;
    if (e2.patrol) {
      if (e2.x <= e2.patrol.minX) dir = 1;
      else if (e2.x >= e2.patrol.maxX) dir = -1;
    }
    e2.dir = dir;
    e2.x += dir * def.speed * dt2;
    if (e2.patrol) {
      e2.x = Math.min(e2.patrol.maxX, Math.max(e2.patrol.minX, e2.x));
    }
    e2.animTime += dt2;
  }
}
function resolveEnemyContact(franek, e2) {
  const stomping = franek.vy > 0 && franek.y + franek.hh <= e2.y + e2.hh * 0.5;
  return stomping ? "stomp" : "damage";
}
function applyStomp(franek, e2) {
  e2.alive = false;
  franek.vy = STOMP_BOUNCE;
}
function attackBox(franek) {
  const reach = franek.hw + ATTACK_RANGE;
  const x2 = franek.facing > 0 ? franek.x : franek.x - reach;
  return { x: x2, y: franek.y - franek.hh - 6, w: reach, h: franek.hh * 2 + 12 };
}
function enemyInAttackBox(e2, box) {
  if (!e2.alive) return false;
  const b2 = enemyBox(e2);
  return box.x < b2.x + b2.w && box.x + box.w > b2.x && box.y < b2.y + b2.h && box.y + box.h > b2.y;
}
function enemyFrameIndex(e2, fps) {
  return Math.floor(e2.animTime * fps) % 2;
}

// src/boss.js
var BOSS_MAX_HP = 90;
var BOSS_HW = 36;
var BOSS_HH = 44;
var BOSS_DAMAGE = { stomp: 10, attack: 8, vaccine: 25 };
var PHASE_LABELS = {
  1: "Fale cienia",
  2: "Przywo\u0142ywanie nowotwor\xF3w",
  3: "Okno bezbronno\u015Bci"
};
var PHASE_2_AT = 0.6;
var PHASE_3_AT = 0.3;
var TELEGRAPH_TIME = { 1: 0.9, 2: 0.8, 3: 1.3 };
var ATTACK_TIME = 0.45;
var RECOVER_TIME = 0.7;
var VULNERABLE_TIME = 3.5;
var DASH_SPEED = { 1: 240, 2: 280, 3: 320 };
var HOVER_SPEED = { 1: 60, 2: 80, 3: 95 };
var IDLE_TIME = { 1: 1.6, 2: 1.3, 3: 1 };
var SUMMON_INTERVAL = 5;
var MAX_MINIONS = 3;
function phaseForHp(hp, maxHp = BOSS_MAX_HP) {
  const frac = hp / maxHp;
  if (frac > PHASE_2_AT) return 1;
  if (frac > PHASE_3_AT) return 2;
  return 3;
}
function aabbOverlap(a2, b2) {
  return a2.x < b2.x + b2.w && a2.x + a2.w > b2.x && a2.y < b2.y + b2.h && a2.y + b2.h > b2.y;
}
function createBoss(opts = {}) {
  const x2 = opts.x != null ? opts.x : 1200;
  const z2 = opts.z != null ? opts.z : 0;
  return {
    name: "Cie\u0144 / Nokturn",
    x: x2,
    homeX: x2,
    z: z2,
    homeZ: z2,
    y: GROUND_Y - BOSS_HH - 70,
    // floats above the arena floor
    hw: BOSS_HW,
    hh: BOSS_HH,
    hp: BOSS_MAX_HP,
    maxHp: BOSS_MAX_HP,
    phase: 1,
    alive: true,
    state: "idle",
    // idle | telegraph | attack | vulnerable | recover | defeated
    stateT: IDLE_TIME[1],
    // seconds left in the current state
    dir: -1,
    // facing (sprite/eye flip)
    animTime: 0,
    vulnerable: false,
    // true only inside the phase-3 stun window
    summonT: SUMMON_INTERVAL,
    // phase-2+ summon timer
    hitFlash: 0,
    // s remaining of the white hit flash (renderer feedback)
    lastHit: null
    // {source, amount} — last damage instance (HUD/3D feedback)
  };
}
function bossBox(boss) {
  return { x: boss.x - boss.hw, y: boss.y - boss.hh, w: boss.hw * 2, h: boss.hh * 2 };
}
function stepBoss(boss, dt2, ctx = {}) {
  const events = [];
  if (!boss.alive) return events;
  boss.animTime += dt2;
  boss.hitFlash = Math.max(0, boss.hitFlash - dt2);
  const franek = ctx.franek || null;
  const phase = boss.phase;
  if (phase >= 2) {
    boss.summonT -= dt2;
    if (boss.summonT <= 0) {
      boss.summonT = SUMMON_INTERVAL;
      const minions = typeof ctx.minionsAlive === "function" ? ctx.minionsAlive() : 0;
      if (minions < MAX_MINIONS && typeof ctx.spawnMinion === "function") {
        ctx.spawnMinion(boss);
        events.push({ type: "summon", phase });
      }
    }
  }
  boss.stateT -= dt2;
  switch (boss.state) {
    case "idle": {
      if (franek) {
        const dx = franek.x - boss.x;
        if (dx !== 0) boss.dir = dx >= 0 ? 1 : -1;
        boss.x += Math.sign(dx) * Math.min(Math.abs(dx), HOVER_SPEED[phase] * dt2);
        if (franek.z != null) {
          const dz = franek.z - boss.z;
          boss.z += Math.sign(dz) * Math.min(Math.abs(dz), HOVER_SPEED[phase] * dt2);
        }
      }
      if (boss.stateT <= 0) {
        boss.state = "telegraph";
        boss.stateT = TELEGRAPH_TIME[phase];
        events.push({ type: "telegraph", phase });
      }
      break;
    }
    case "telegraph": {
      if (boss.stateT <= 0) {
        boss.state = "attack";
        boss.stateT = ATTACK_TIME;
        events.push({ type: "attack-start", phase, big: phase === 3 });
      }
      break;
    }
    case "attack": {
      if (franek) {
        const dx = franek.x - boss.x;
        const dz = franek.z != null ? franek.z - boss.z : 0;
        if (dx !== 0) boss.dir = dx >= 0 ? 1 : -1;
        boss.x += Math.sign(dx) * Math.min(Math.abs(dx), DASH_SPEED[phase] * dt2);
        boss.z += Math.sign(dz) * Math.min(Math.abs(dz), DASH_SPEED[phase] * dt2);
      }
      if (boss.stateT <= 0) {
        if (phase === 3) {
          boss.state = "vulnerable";
          boss.stateT = VULNERABLE_TIME;
          boss.vulnerable = true;
          events.push({ type: "vulnerable", phase });
        } else {
          boss.state = "recover";
          boss.stateT = RECOVER_TIME;
          events.push({ type: "attack-end", phase });
        }
      }
      break;
    }
    case "vulnerable": {
      if (boss.stateT <= 0) {
        boss.vulnerable = false;
        boss.state = "recover";
        boss.stateT = RECOVER_TIME;
        events.push({ type: "vulnerable-end", phase });
      }
      break;
    }
    case "recover": {
      if (boss.stateT <= 0) {
        boss.state = "idle";
        boss.stateT = IDLE_TIME[phase];
        events.push({ type: "idle", phase });
      }
      break;
    }
    default:
      boss.state = "idle";
      boss.stateT = IDLE_TIME[phase];
  }
  const bounds = ctx.bounds;
  if (bounds) {
    boss.x = Math.min(bounds.maxX - boss.hw, Math.max(bounds.minX + boss.hw, boss.x));
    if (bounds.minZ != null && bounds.maxZ != null) {
      boss.z = Math.min(bounds.maxZ - boss.hw, Math.max(bounds.minZ + boss.hw, boss.z));
    }
  }
  return events;
}
function resolveBossContact(franek, boss) {
  if (!boss.alive) return null;
  if (boss.vulnerable) return null;
  const stomping = franek.vy > 0 && franek.y + franek.hh <= boss.y + boss.hh * 0.5;
  return stomping ? "stomp" : "damage";
}
function damageBoss(boss, amount, source = "attack") {
  if (!boss.alive) {
    return { killed: false, phaseChanged: false, newPhase: boss.phase, hp: boss.hp, dealt: 0 };
  }
  const mult = boss.vulnerable ? 2 : 1;
  const dealt = Math.round(amount * mult);
  boss.hp = Math.max(0, boss.hp - dealt);
  boss.hitFlash = 0.25;
  boss.lastHit = { source, amount: dealt };
  const newPhase = phaseForHp(boss.hp, boss.maxHp);
  const phaseChanged = newPhase !== boss.phase;
  if (phaseChanged) {
    boss.phase = newPhase;
    boss.state = "idle";
    boss.stateT = IDLE_TIME[newPhase];
    boss.vulnerable = false;
    boss.summonT = Math.min(boss.summonT, 1.5);
  }
  const killed = boss.hp <= 0;
  if (killed) {
    boss.alive = false;
    boss.state = "defeated";
    boss.vulnerable = false;
  }
  return { killed, phaseChanged, newPhase: boss.phase, hp: boss.hp, dealt };
}
function resetBossForRespawn(boss) {
  if (!boss.alive) return;
  boss.state = "idle";
  boss.stateT = IDLE_TIME[boss.phase] + 0.8;
  boss.vulnerable = false;
  boss.summonT = Math.max(boss.summonT, 2.5);
}
var arenaGround = (x2, w2) => ({ x: x2, y: GROUND_Y, w: w2, h: WORLD_H - GROUND_Y });
var BOSS_ARENA = {
  id: "p\u0142uca",
  // the lungs theme carries the finale (#265 worlds)
  arena: true,
  // #285: the duel stays a flat floor — no explorable world spec
  name: "P\u0142uca \u2014 Arena Cienia",
  worldW: 1800,
  spawn: { x: 160, y: GROUND_Y - 15 },
  platforms: [
    arenaGround(0, 1800),
    // one flat floor — the duel reads clearly
    { x: 480, y: 560, w: 150, h: 22 },
    { x: 880, y: 470, w: 150, h: 22 },
    { x: 1280, y: 560, w: 150, h: 22 }
  ],
  leukocytes: [],
  // the arena is a duel, not a collect-a-thon
  checkpoints: [{ x: 200, y: GROUND_Y - 90, w: 40, h: 90 }],
  goal: null,
  // victory comes from defeating the boss (game.js guards this)
  enemies: [],
  // the boss summons its own minions in phase 2+
  powerups: [
    { type: "szczepionka", x: 555, y: 515 },
    // above the first floating step
    { type: "tarcza", x: 1355, y: 515 }
    // above the last floating step
  ]
};

// src/powerups.js
var SHIELD_DURATION = 8;
var SUPER_DURATION = 10;
var SUPER_MULTIPLIER = 2;
function createPowerupState() {
  return { shield: 0, super: 0 };
}
function stepPowerups(state, dt2) {
  state.shield = Math.max(0, state.shield - dt2);
  state.super = Math.max(0, state.super - dt2);
}
function isInvincible(state) {
  return state.shield > 0;
}
function scoreMultiplier(state) {
  return state.super > 0 ? SUPER_MULTIPLIER : 1;
}
function applyPowerup(state, type) {
  switch (type) {
    case "szczepionka":
      return { kind: "vaccine" };
    case "tarcza":
      state.shield = SHIELD_DURATION;
      return { kind: "shield" };
    case "super_leukocyt":
      state.super = SUPER_DURATION;
      return { kind: "super" };
    default:
      throw new Error(`unknown power-up type: ${type}`);
  }
}
var POWERUP_LABELS = {
  szczepionka: "Szczepionka!",
  tarcza: "Tarcza!",
  super_leukocyt: "Super leukocyt \xD72!"
};

// src/render.js
function frameRect(atlas, name) {
  const f2 = atlas.frames[name];
  if (!f2) throw new Error(`unknown atlas frame: ${name}`);
  return f2;
}
function spriteScale(boardW, boardH) {
  const s2 = Math.floor(Math.min(boardW, boardH) / 240);
  return Math.max(2, Math.min(6, s2));
}
function parallaxOffset(speed, scroll, period) {
  return (scroll * speed % period + period) % period;
}
function animFrameIndex(time, fps, count, loop) {
  if (count <= 0) return 0;
  const raw = Math.floor(time * fps);
  return loop ? (raw % count + count) % count : Math.min(raw, count - 1);
}
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`failed to load image: ${src}`));
    img.src = src;
  });
}
var EMBEDDED_ATLAS = {
  "version": 1,
  "tile": 32,
  "cols": 8,
  "rows": 3,
  "width": 256,
  "height": 96,
  "image": "atlas.png",
  "frames": {
    "franek_idle_0": {
      "x": 0,
      "y": 0,
      "w": 32,
      "h": 32
    },
    "franek_idle_1": {
      "x": 32,
      "y": 0,
      "w": 32,
      "h": 32
    },
    "franek_run_0": {
      "x": 64,
      "y": 0,
      "w": 32,
      "h": 32
    },
    "franek_run_1": {
      "x": 96,
      "y": 0,
      "w": 32,
      "h": 32
    },
    "franek_run_2": {
      "x": 128,
      "y": 0,
      "w": 32,
      "h": 32
    },
    "franek_run_3": {
      "x": 160,
      "y": 0,
      "w": 32,
      "h": 32
    },
    "franek_jump_0": {
      "x": 192,
      "y": 0,
      "w": 32,
      "h": 32
    },
    "franek_land_0": {
      "x": 224,
      "y": 0,
      "w": 32,
      "h": 32
    },
    "franek_attack_0": {
      "x": 0,
      "y": 32,
      "w": 32,
      "h": 32
    },
    "franek_attack_1": {
      "x": 32,
      "y": 32,
      "w": 32,
      "h": 32
    },
    "franek_damage_0": {
      "x": 64,
      "y": 32,
      "w": 32,
      "h": 32
    },
    "franek_death_0": {
      "x": 96,
      "y": 32,
      "w": 32,
      "h": 32
    },
    "franek_death_1": {
      "x": 128,
      "y": 32,
      "w": 32,
      "h": 32
    },
    "enemy_s_0": {
      "x": 160,
      "y": 32,
      "w": 32,
      "h": 32
    },
    "enemy_s_1": {
      "x": 192,
      "y": 32,
      "w": 32,
      "h": 32
    },
    "enemy_m_0": {
      "x": 224,
      "y": 32,
      "w": 32,
      "h": 32
    },
    "enemy_m_1": {
      "x": 0,
      "y": 64,
      "w": 32,
      "h": 32
    },
    "enemy_b_0": {
      "x": 32,
      "y": 64,
      "w": 32,
      "h": 32
    },
    "enemy_b_1": {
      "x": 64,
      "y": 64,
      "w": 32,
      "h": 32
    },
    "tile_wall": {
      "x": 96,
      "y": 64,
      "w": 32,
      "h": 32
    },
    "tile_platform": {
      "x": 128,
      "y": 64,
      "w": 32,
      "h": 32
    },
    "bg_tissue": {
      "x": 160,
      "y": 64,
      "w": 32,
      "h": 32
    },
    "bg_vessel": {
      "x": 192,
      "y": 64,
      "w": 32,
      "h": 32
    },
    "bg_heart": {
      "x": 224,
      "y": 64,
      "w": 32,
      "h": 32
    }
  },
  "animations": {
    "idle": {
      "frames": [
        "franek_idle_0",
        "franek_idle_1"
      ],
      "fps": 3,
      "loop": true
    },
    "run": {
      "frames": [
        "franek_run_0",
        "franek_run_1",
        "franek_run_2",
        "franek_run_3"
      ],
      "fps": 8,
      "loop": true
    },
    "jump": {
      "frames": [
        "franek_jump_0"
      ],
      "fps": 1,
      "loop": false
    },
    "land": {
      "frames": [
        "franek_land_0"
      ],
      "fps": 1,
      "loop": false
    },
    "attack": {
      "frames": [
        "franek_attack_0",
        "franek_attack_1"
      ],
      "fps": 10,
      "loop": false
    },
    "damage": {
      "frames": [
        "franek_damage_0"
      ],
      "fps": 1,
      "loop": false
    },
    "death": {
      "frames": [
        "franek_death_0",
        "franek_death_1"
      ],
      "fps": 4,
      "loop": false
    }
  },
  "enemies": {
    "small": {
      "frames": [
        "enemy_s_0",
        "enemy_s_1"
      ],
      "fps": 3
    },
    "medium": {
      "frames": [
        "enemy_m_0",
        "enemy_m_1"
      ],
      "fps": 2.5
    },
    "big": {
      "frames": [
        "enemy_b_0",
        "enemy_b_1"
      ],
      "fps": 2
    }
  },
  "parallax": [
    {
      "frame": "bg_tissue",
      "speed": 0.15,
      "alpha": 1
    },
    {
      "frame": "bg_vessel",
      "speed": 0.4,
      "alpha": 0.45
    },
    {
      "frame": "bg_heart",
      "speed": 0.7,
      "alpha": 0.3
    }
  ]
};
var EMBEDDED_ATLAS_IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAABgCAYAAADy8ayIAAAIo0lEQVR42u2du6plRRCGTyxGE0ygjBeQiYQRBgNnMDMaMRHEBzAccHIfQQTjyQQxF8F30NxkMp/C9EgfaOjp6UtV36r37u+H5uy916XWWmf9f1dV325uAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACm4KN3H9+GhScCwAEEdLa+/uSd2x+effhacb8hBABcMQFzthEBAAzJv4qA7tzOzn9//ZIsbtsqAbAOQbBPCGgiAJYEDO27z96u/7xCAKxDEOzbeqDuPctt9+/i1QqgNQFjAfr7xbO7slKArD0g7Nvaz5G8tO1qBNiagOGDTpUVtnfxgLB/Xgi4RQ7MkoDe/u3vnyXLSgGw9oCwf14IuIUAWhPQ3WjO/mwR2iEEwf7ZIaCpAO5AQEv7u3hA2CcENAnBEQBbDwj7Z4eA5gJ8ugDsYP/Vy+dJ269+fP8I+6eGgGErQ+7+l1SC7uRPX/yTLKtqACv7EOBsAdwhBLH2gO/gbzj3/ZrtnyyA2N8jBLK8/+MFIGfL6hlYP/uT7t+6Bq7d67Jn4dwwV3Lfr9V+6YVb/TJaEGCn+/f/89XvnmUNXLvXJc/C3eS/Xz65K/43/32VC2RlP2Xb4hl4W3GxePYn3b+lB1p69kv/B+7kvz16eFf8b/77KgGwtB/brv0+8xristL2qfdvVQGl3vvcc2F0JAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAuLm5uX31lGGnAJxKfl94GgDgAYCTwPr0Z9sHBxOf9enPtQ8gP+vTH2ofIACsT3+wfYAAsD59wf7Ktel87B9+RgDAUg+A9enPsg8A69Mfbh/swcFUWWac9enPtQ/sif/s0++SZboQsDz12fZ3rgVPuN8c8VNCsPwFXLE+u5QAs9ZpK61Pf/cMXj6ffv85+yuef8n9XEnEFBmuXQT8PbumXof4/h3ctunPgvXhz7W/QxLSEyEkgf+86vlbCGAoeh+/9/kbAhD+Nv05WKyOiv2yrVUr1MbNkGFz5EoBCF94/9lCfFaJ0BYhgEe8DvnqNdqxb2d/hySo1YufEp9VIhR7AKmy5DlYLY+MfXv7cfjhf7cIg0IirHT/Y9LHYrAqDDCr/VPrlK9clxz7dvZT4mMhgjeGrQDWSdAdkrBgIL6998GtZfnjyVdNxSH1N7c9tc2Vx2/ff6O46wr/SspPDx6J9/P7ur+15+P3z5Xe4x+8dW95cdflP8PADQTAvwyOEOHfUvH7SF6y3LH+s2XJET0mdE4MPNFaBWEk+d39aI/XkLX0W2uBgRsJQPxylF6c2n7Sl3AHAegtnuyhEOS8iNR3q9p/JJFban8EYGMBkJbe43cTgJLbX/ICWsVjBPnjml9zvEUIgABckABot0v39393EoAW8vcQf4QApMjfIgBWYgADNxKAlto8dbw0ROjxHEaVXsL7+0gdJ8kDWLr/OdKHCUJtslAqJH4/GLhJK8AoDyCXB9iF8KlrTBHz1y++SW5LxfnSxKBUAFaRP0VWaYtBawIRD+ACQoDcy5TbVyII0mShxEZL6JHbp0TMkghoQoLc/q0Ejt3+lux/rwAQAtAPYEgZ7R1ozzk6AVgSltjj6BGAXOzfKwA5ESAHcKWQ1DSp9ntpG3+Y7BuZCyh5BZqwRdJUJxEDSWiQah4c0QIw0gNIicCoJj8E4ApbAVr7CYyu8TX7xwLQmgTM7aP1LHpDgFEeQPzdk1+yLx7ABXsApRdHGpNrCdoqLJLzac49smmvRSxmtAJIPDX6AYDXBKClp99sD6BXfDQCkIrNVwnDbi0Bs3sBMhbgQnIAWs+gt6ZvyeTXrq+2/2yC12zs5gGs9gpg4IYeQIlILTF3izchJcKsjkC97n2uCTGVH9hxLEBuW00gtP0DYODGHsCIGF5Tq48cl6BtBtSKgSSxlxOBaxkMNMJbgIGH9wMYmQxsOVcL+TVuftjUmBoh2Ptsci0CcROutnOPhty1XEJpOwzctBnQty/X+gDUXrJwjoHwnJI4VZNsnBUCSJOBpW7FpXNaTwqyYshvSVBg4EYCUKtVpbF67rvVeICS3VqvPkm33lwnIEkOYLQA+Jo/9AwkApAbGTg7KQgDN+8I1JMU1CQXW+1IRyDm9suRU1Kb1zwIiYcxo1lPc3xrS4A2RLh4AZBOejhjckTtOTX7x33ytYSu9SGYOZCnNXEZXldI9tZcgFY44qHEs7wAyfEzkn3f3394V+LPFysA8aKIuf1mLJKYWpCxZl9zDb0ddVr6388Y/NN6bkmtLanpNd1/ZwuA5vgWgpf294RPlYsUgNxc6CXyjZojvTQPu8S+5BpmzAfQQ3apyz+iCbI0h5/GG0jlBXL5g3j76Ga90kjBFUnAqxIAzXJIMxZKWGG/t8PNiu66s0YPajL3M3oHpryX1WHAjMSelPwqAagtSDBjgYKQgB41wsX7tV5Li+2Wa7jEfgCzewL2TPGl9R5mCYCVB5ASge4pwVpqwhEiUCPhz8//vCsWAuBt915D3N6fm/c/3id1XOq3eD6BWj+A0d6IRABq4/s17fpaj+IaPYBQBGqDglRkyK1NPmuNcssQYIRtqQdQittnzxqs6VIsOZeGKJr5APx3yVyBLQnEHTyAkW3+0uZFNRlSK6POWqNcsiLqrJVSe2xrrqF3cQ8NKXsSeDMmLqnlAHKLeEgH+ki8hR1aAVb2/b/YEMARyiFHtnjbaAEo2e65hhGZ9N6+AxbzAdY8AEkGX9LbrzS3wI7NgDN7/g3zAGbWvCNd8ZnNgKOuYUZ/+5EhRO+4gNqsx63Ju9ZkYG4S0VmDgmrzA8yo7TVrA0whw6yeeBr7MzsCjbwGTc0yuvlN8uLPLtLEn2TEn6T48CHsbzC69tdMErrK5R/SE3BlE+BO9rVNoJrrqNXevd5BbWaeXQRgxDz/0q7CTgQucTSgdgoxyb7/A0r1OYhnacDBAAAAAElFTkSuQmCC";
async function loadAtlas() {
  const image = await loadImage(EMBEDDED_ATLAS_IMAGE);
  return { atlas: EMBEDDED_ATLAS, image };
}
function createRenderer(ctx, atlasData, image) {
  ctx.imageSmoothingEnabled = false;
  function drawFrame(name, x2, y2, scale = 1, flipX = false) {
    const f2 = frameRect(atlasData, name);
    ctx.save();
    ctx.translate(Math.round(x2), Math.round(y2));
    if (flipX) ctx.scale(-1, 1);
    ctx.drawImage(
      image,
      f2.x,
      f2.y,
      f2.w,
      f2.h,
      -f2.w * scale / 2,
      -f2.h * scale / 2,
      f2.w * scale,
      f2.h * scale
    );
    ctx.restore();
  }
  function drawParallax(scrollX, scrollY, w2, h2) {
    for (const layer of atlasData.parallax) {
      const f2 = frameRect(atlasData, layer.frame);
      const ox = parallaxOffset(layer.speed, scrollX, f2.w);
      const oy = parallaxOffset(layer.speed * 0.5, scrollY, f2.h);
      ctx.save();
      ctx.globalAlpha = layer.alpha;
      for (let px = -ox; px < w2; px += f2.w) {
        for (let py = -oy; py < h2; py += f2.h) {
          ctx.drawImage(image, f2.x, f2.y, f2.w, f2.h, px, py, f2.w, f2.h);
        }
      }
      ctx.restore();
    }
  }
  return { drawFrame, drawParallax };
}

// vendor/three.core.min.js
var t = "182";
var s = 0;
var r = 1;
var n = 2;
var h = 1;
var l = 2;
var c = 3;
var u = 0;
var d = 1;
var p = 2;
var m = 0;
var y = 1;
var g = 2;
var f = 3;
var x = 4;
var b = 5;
var v = 100;
var w = 101;
var M = 102;
var S = 103;
var _ = 104;
var A = 200;
var T = 201;
var z = 202;
var C = 203;
var I = 204;
var B = 205;
var k = 206;
var O = 207;
var P = 208;
var R = 209;
var N = 210;
var V = 211;
var F = 212;
var L = 213;
var E = 214;
var j = 0;
var D = 1;
var U = 2;
var W = 3;
var q = 4;
var J = 5;
var X = 6;
var Y = 7;
var Z = 0;
var H = 1;
var G = 2;
var $ = 0;
var Q = 1;
var K = 2;
var tt = 3;
var et = 4;
var it = 5;
var st = 6;
var rt = 7;
var ot = 300;
var ht = 301;
var lt = 302;
var ct = 303;
var ut = 304;
var dt = 306;
var pt = 1e3;
var mt = 1001;
var yt = 1002;
var gt = 1003;
var ft = 1004;
var bt = 1005;
var wt = 1006;
var Mt = 1007;
var _t = 1008;
var Tt = 1009;
var zt = 1010;
var Ct = 1011;
var It = 1012;
var Bt = 1013;
var kt = 1014;
var Ot = 1015;
var Pt = 1016;
var Rt = 1017;
var Nt = 1018;
var Vt = 1020;
var Ft = 35902;
var Lt = 35899;
var Et = 1021;
var jt = 1022;
var Dt = 1023;
var Ut = 1026;
var Wt = 1027;
var qt = 1028;
var Jt = 1029;
var Xt = 1030;
var Yt = 1031;
var Ht = 1033;
var Gt = 33776;
var $t = 33777;
var Qt = 33778;
var Kt = 33779;
var te = 35840;
var ee = 35841;
var ie = 35842;
var se = 35843;
var re = 36196;
var ne = 37492;
var ae = 37496;
var oe = 37488;
var he = 37489;
var le = 37490;
var ce = 37491;
var ue = 37808;
var de = 37809;
var pe = 37810;
var me = 37811;
var ye = 37812;
var ge = 37813;
var fe = 37814;
var xe = 37815;
var be = 37816;
var ve = 37817;
var we = 37818;
var Me = 37819;
var Se = 37820;
var _e = 37821;
var Ae = 36492;
var Te = 36494;
var ze = 36495;
var Ce = 36283;
var Ie = 36284;
var Be = 36285;
var ke = 36286;
var Ne = 2300;
var Ve = 2301;
var Fe = 2302;
var Le = 2400;
var Ee = 2401;
var je = 2402;
var Ge = 0;
var $e = 1;
var Qe = "";
var Ke = "srgb";
var ti = "srgb-linear";
var ei = "linear";
var ii = "srgb";
var oi = 7680;
var Mi = 512;
var Si = 513;
var _i = 514;
var Ai = 515;
var Ti = 516;
var zi = 517;
var Ci = 518;
var Ii = 519;
var Bi = 35044;
var ji = "300 es";
var Di = 2e3;
var Ui = 2001;
function Xi(t2) {
  for (let e2 = t2.length - 1; e2 >= 0; --e2) if (t2[e2] >= 65535) return true;
  return false;
}
function Hi(t2) {
  return ArrayBuffer.isView(t2) && !(t2 instanceof DataView);
}
function Gi(t2) {
  return document.createElementNS("http://www.w3.org/1999/xhtml", t2);
}
function $i() {
  const t2 = Gi("canvas");
  return t2.style.display = "block", t2;
}
var Qi = {};
var Ki = null;
function is(...t2) {
  const e2 = "THREE." + t2.shift();
  Ki ? Ki("log", e2, ...t2) : console.log(e2, ...t2);
}
function ss(...t2) {
  const e2 = "THREE." + t2.shift();
  Ki ? Ki("warn", e2, ...t2) : console.warn(e2, ...t2);
}
function rs(...t2) {
  const e2 = "THREE." + t2.shift();
  Ki ? Ki("error", e2, ...t2) : console.error(e2, ...t2);
}
function ns(...t2) {
  const e2 = t2.join(" ");
  e2 in Qi || (Qi[e2] = true, ss(...t2));
}
function as(t2, e2, i2) {
  return new Promise(function(s2, r2) {
    setTimeout(function n2() {
      switch (t2.clientWaitSync(e2, t2.SYNC_FLUSH_COMMANDS_BIT, 0)) {
        case t2.WAIT_FAILED:
          r2();
          break;
        case t2.TIMEOUT_EXPIRED:
          setTimeout(n2, i2);
          break;
        default:
          s2();
      }
    }, i2);
  });
}
var os = class {
  addEventListener(t2, e2) {
    void 0 === this._listeners && (this._listeners = {});
    const i2 = this._listeners;
    void 0 === i2[t2] && (i2[t2] = []), -1 === i2[t2].indexOf(e2) && i2[t2].push(e2);
  }
  hasEventListener(t2, e2) {
    const i2 = this._listeners;
    return void 0 !== i2 && (void 0 !== i2[t2] && -1 !== i2[t2].indexOf(e2));
  }
  removeEventListener(t2, e2) {
    const i2 = this._listeners;
    if (void 0 === i2) return;
    const s2 = i2[t2];
    if (void 0 !== s2) {
      const t3 = s2.indexOf(e2);
      -1 !== t3 && s2.splice(t3, 1);
    }
  }
  dispatchEvent(t2) {
    const e2 = this._listeners;
    if (void 0 === e2) return;
    const i2 = e2[t2.type];
    if (void 0 !== i2) {
      t2.target = this;
      const e3 = i2.slice(0);
      for (let i3 = 0, s2 = e3.length; i3 < s2; i3++) e3[i3].call(this, t2);
      t2.target = null;
    }
  }
};
var hs = ["00", "01", "02", "03", "04", "05", "06", "07", "08", "09", "0a", "0b", "0c", "0d", "0e", "0f", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "1a", "1b", "1c", "1d", "1e", "1f", "20", "21", "22", "23", "24", "25", "26", "27", "28", "29", "2a", "2b", "2c", "2d", "2e", "2f", "30", "31", "32", "33", "34", "35", "36", "37", "38", "39", "3a", "3b", "3c", "3d", "3e", "3f", "40", "41", "42", "43", "44", "45", "46", "47", "48", "49", "4a", "4b", "4c", "4d", "4e", "4f", "50", "51", "52", "53", "54", "55", "56", "57", "58", "59", "5a", "5b", "5c", "5d", "5e", "5f", "60", "61", "62", "63", "64", "65", "66", "67", "68", "69", "6a", "6b", "6c", "6d", "6e", "6f", "70", "71", "72", "73", "74", "75", "76", "77", "78", "79", "7a", "7b", "7c", "7d", "7e", "7f", "80", "81", "82", "83", "84", "85", "86", "87", "88", "89", "8a", "8b", "8c", "8d", "8e", "8f", "90", "91", "92", "93", "94", "95", "96", "97", "98", "99", "9a", "9b", "9c", "9d", "9e", "9f", "a0", "a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8", "a9", "aa", "ab", "ac", "ad", "ae", "af", "b0", "b1", "b2", "b3", "b4", "b5", "b6", "b7", "b8", "b9", "ba", "bb", "bc", "bd", "be", "bf", "c0", "c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9", "ca", "cb", "cc", "cd", "ce", "cf", "d0", "d1", "d2", "d3", "d4", "d5", "d6", "d7", "d8", "d9", "da", "db", "dc", "dd", "de", "df", "e0", "e1", "e2", "e3", "e4", "e5", "e6", "e7", "e8", "e9", "ea", "eb", "ec", "ed", "ee", "ef", "f0", "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "fa", "fb", "fc", "fd", "fe", "ff"];
var cs = Math.PI / 180;
var us = 180 / Math.PI;
function ds() {
  const t2 = 4294967295 * Math.random() | 0, e2 = 4294967295 * Math.random() | 0, i2 = 4294967295 * Math.random() | 0, s2 = 4294967295 * Math.random() | 0;
  return (hs[255 & t2] + hs[t2 >> 8 & 255] + hs[t2 >> 16 & 255] + hs[t2 >> 24 & 255] + "-" + hs[255 & e2] + hs[e2 >> 8 & 255] + "-" + hs[e2 >> 16 & 15 | 64] + hs[e2 >> 24 & 255] + "-" + hs[63 & i2 | 128] + hs[i2 >> 8 & 255] + "-" + hs[i2 >> 16 & 255] + hs[i2 >> 24 & 255] + hs[255 & s2] + hs[s2 >> 8 & 255] + hs[s2 >> 16 & 255] + hs[s2 >> 24 & 255]).toLowerCase();
}
function ps(t2, e2, i2) {
  return Math.max(e2, Math.min(i2, t2));
}
function ms(t2, e2) {
  return (t2 % e2 + e2) % e2;
}
function ys(t2, e2, i2) {
  return (1 - i2) * t2 + i2 * e2;
}
function gs(t2, e2) {
  switch (e2.constructor) {
    case Float32Array:
      return t2;
    case Uint32Array:
      return t2 / 4294967295;
    case Uint16Array:
      return t2 / 65535;
    case Uint8Array:
      return t2 / 255;
    case Int32Array:
      return Math.max(t2 / 2147483647, -1);
    case Int16Array:
      return Math.max(t2 / 32767, -1);
    case Int8Array:
      return Math.max(t2 / 127, -1);
    default:
      throw new Error("Invalid component type.");
  }
}
function fs(t2, e2) {
  switch (e2.constructor) {
    case Float32Array:
      return t2;
    case Uint32Array:
      return Math.round(4294967295 * t2);
    case Uint16Array:
      return Math.round(65535 * t2);
    case Uint8Array:
      return Math.round(255 * t2);
    case Int32Array:
      return Math.round(2147483647 * t2);
    case Int16Array:
      return Math.round(32767 * t2);
    case Int8Array:
      return Math.round(127 * t2);
    default:
      throw new Error("Invalid component type.");
  }
}
var bs = class _bs {
  constructor(t2 = 0, e2 = 0) {
    _bs.prototype.isVector2 = true, this.x = t2, this.y = e2;
  }
  get width() {
    return this.x;
  }
  set width(t2) {
    this.x = t2;
  }
  get height() {
    return this.y;
  }
  set height(t2) {
    this.y = t2;
  }
  set(t2, e2) {
    return this.x = t2, this.y = e2, this;
  }
  setScalar(t2) {
    return this.x = t2, this.y = t2, this;
  }
  setX(t2) {
    return this.x = t2, this;
  }
  setY(t2) {
    return this.y = t2, this;
  }
  setComponent(t2, e2) {
    switch (t2) {
      case 0:
        this.x = e2;
        break;
      case 1:
        this.y = e2;
        break;
      default:
        throw new Error("index is out of range: " + t2);
    }
    return this;
  }
  getComponent(t2) {
    switch (t2) {
      case 0:
        return this.x;
      case 1:
        return this.y;
      default:
        throw new Error("index is out of range: " + t2);
    }
  }
  clone() {
    return new this.constructor(this.x, this.y);
  }
  copy(t2) {
    return this.x = t2.x, this.y = t2.y, this;
  }
  add(t2) {
    return this.x += t2.x, this.y += t2.y, this;
  }
  addScalar(t2) {
    return this.x += t2, this.y += t2, this;
  }
  addVectors(t2, e2) {
    return this.x = t2.x + e2.x, this.y = t2.y + e2.y, this;
  }
  addScaledVector(t2, e2) {
    return this.x += t2.x * e2, this.y += t2.y * e2, this;
  }
  sub(t2) {
    return this.x -= t2.x, this.y -= t2.y, this;
  }
  subScalar(t2) {
    return this.x -= t2, this.y -= t2, this;
  }
  subVectors(t2, e2) {
    return this.x = t2.x - e2.x, this.y = t2.y - e2.y, this;
  }
  multiply(t2) {
    return this.x *= t2.x, this.y *= t2.y, this;
  }
  multiplyScalar(t2) {
    return this.x *= t2, this.y *= t2, this;
  }
  divide(t2) {
    return this.x /= t2.x, this.y /= t2.y, this;
  }
  divideScalar(t2) {
    return this.multiplyScalar(1 / t2);
  }
  applyMatrix3(t2) {
    const e2 = this.x, i2 = this.y, s2 = t2.elements;
    return this.x = s2[0] * e2 + s2[3] * i2 + s2[6], this.y = s2[1] * e2 + s2[4] * i2 + s2[7], this;
  }
  min(t2) {
    return this.x = Math.min(this.x, t2.x), this.y = Math.min(this.y, t2.y), this;
  }
  max(t2) {
    return this.x = Math.max(this.x, t2.x), this.y = Math.max(this.y, t2.y), this;
  }
  clamp(t2, e2) {
    return this.x = ps(this.x, t2.x, e2.x), this.y = ps(this.y, t2.y, e2.y), this;
  }
  clampScalar(t2, e2) {
    return this.x = ps(this.x, t2, e2), this.y = ps(this.y, t2, e2), this;
  }
  clampLength(t2, e2) {
    const i2 = this.length();
    return this.divideScalar(i2 || 1).multiplyScalar(ps(i2, t2, e2));
  }
  floor() {
    return this.x = Math.floor(this.x), this.y = Math.floor(this.y), this;
  }
  ceil() {
    return this.x = Math.ceil(this.x), this.y = Math.ceil(this.y), this;
  }
  round() {
    return this.x = Math.round(this.x), this.y = Math.round(this.y), this;
  }
  roundToZero() {
    return this.x = Math.trunc(this.x), this.y = Math.trunc(this.y), this;
  }
  negate() {
    return this.x = -this.x, this.y = -this.y, this;
  }
  dot(t2) {
    return this.x * t2.x + this.y * t2.y;
  }
  cross(t2) {
    return this.x * t2.y - this.y * t2.x;
  }
  lengthSq() {
    return this.x * this.x + this.y * this.y;
  }
  length() {
    return Math.sqrt(this.x * this.x + this.y * this.y);
  }
  manhattanLength() {
    return Math.abs(this.x) + Math.abs(this.y);
  }
  normalize() {
    return this.divideScalar(this.length() || 1);
  }
  angle() {
    return Math.atan2(-this.y, -this.x) + Math.PI;
  }
  angleTo(t2) {
    const e2 = Math.sqrt(this.lengthSq() * t2.lengthSq());
    if (0 === e2) return Math.PI / 2;
    const i2 = this.dot(t2) / e2;
    return Math.acos(ps(i2, -1, 1));
  }
  distanceTo(t2) {
    return Math.sqrt(this.distanceToSquared(t2));
  }
  distanceToSquared(t2) {
    const e2 = this.x - t2.x, i2 = this.y - t2.y;
    return e2 * e2 + i2 * i2;
  }
  manhattanDistanceTo(t2) {
    return Math.abs(this.x - t2.x) + Math.abs(this.y - t2.y);
  }
  setLength(t2) {
    return this.normalize().multiplyScalar(t2);
  }
  lerp(t2, e2) {
    return this.x += (t2.x - this.x) * e2, this.y += (t2.y - this.y) * e2, this;
  }
  lerpVectors(t2, e2, i2) {
    return this.x = t2.x + (e2.x - t2.x) * i2, this.y = t2.y + (e2.y - t2.y) * i2, this;
  }
  equals(t2) {
    return t2.x === this.x && t2.y === this.y;
  }
  fromArray(t2, e2 = 0) {
    return this.x = t2[e2], this.y = t2[e2 + 1], this;
  }
  toArray(t2 = [], e2 = 0) {
    return t2[e2] = this.x, t2[e2 + 1] = this.y, t2;
  }
  fromBufferAttribute(t2, e2) {
    return this.x = t2.getX(e2), this.y = t2.getY(e2), this;
  }
  rotateAround(t2, e2) {
    const i2 = Math.cos(e2), s2 = Math.sin(e2), r2 = this.x - t2.x, n2 = this.y - t2.y;
    return this.x = r2 * i2 - n2 * s2 + t2.x, this.y = r2 * s2 + n2 * i2 + t2.y, this;
  }
  random() {
    return this.x = Math.random(), this.y = Math.random(), this;
  }
  *[Symbol.iterator]() {
    yield this.x, yield this.y;
  }
};
var vs = class {
  constructor(t2 = 0, e2 = 0, i2 = 0, s2 = 1) {
    this.isQuaternion = true, this._x = t2, this._y = e2, this._z = i2, this._w = s2;
  }
  static slerpFlat(t2, e2, i2, s2, r2, n2, a2) {
    let o2 = i2[s2 + 0], h2 = i2[s2 + 1], l2 = i2[s2 + 2], c2 = i2[s2 + 3], u2 = r2[n2 + 0], d2 = r2[n2 + 1], p2 = r2[n2 + 2], m2 = r2[n2 + 3];
    if (a2 <= 0) return t2[e2 + 0] = o2, t2[e2 + 1] = h2, t2[e2 + 2] = l2, void (t2[e2 + 3] = c2);
    if (a2 >= 1) return t2[e2 + 0] = u2, t2[e2 + 1] = d2, t2[e2 + 2] = p2, void (t2[e2 + 3] = m2);
    if (c2 !== m2 || o2 !== u2 || h2 !== d2 || l2 !== p2) {
      let t3 = o2 * u2 + h2 * d2 + l2 * p2 + c2 * m2;
      t3 < 0 && (u2 = -u2, d2 = -d2, p2 = -p2, m2 = -m2, t3 = -t3);
      let e3 = 1 - a2;
      if (t3 < 0.9995) {
        const i3 = Math.acos(t3), s3 = Math.sin(i3);
        e3 = Math.sin(e3 * i3) / s3, o2 = o2 * e3 + u2 * (a2 = Math.sin(a2 * i3) / s3), h2 = h2 * e3 + d2 * a2, l2 = l2 * e3 + p2 * a2, c2 = c2 * e3 + m2 * a2;
      } else {
        o2 = o2 * e3 + u2 * a2, h2 = h2 * e3 + d2 * a2, l2 = l2 * e3 + p2 * a2, c2 = c2 * e3 + m2 * a2;
        const t4 = 1 / Math.sqrt(o2 * o2 + h2 * h2 + l2 * l2 + c2 * c2);
        o2 *= t4, h2 *= t4, l2 *= t4, c2 *= t4;
      }
    }
    t2[e2] = o2, t2[e2 + 1] = h2, t2[e2 + 2] = l2, t2[e2 + 3] = c2;
  }
  static multiplyQuaternionsFlat(t2, e2, i2, s2, r2, n2) {
    const a2 = i2[s2], o2 = i2[s2 + 1], h2 = i2[s2 + 2], l2 = i2[s2 + 3], c2 = r2[n2], u2 = r2[n2 + 1], d2 = r2[n2 + 2], p2 = r2[n2 + 3];
    return t2[e2] = a2 * p2 + l2 * c2 + o2 * d2 - h2 * u2, t2[e2 + 1] = o2 * p2 + l2 * u2 + h2 * c2 - a2 * d2, t2[e2 + 2] = h2 * p2 + l2 * d2 + a2 * u2 - o2 * c2, t2[e2 + 3] = l2 * p2 - a2 * c2 - o2 * u2 - h2 * d2, t2;
  }
  get x() {
    return this._x;
  }
  set x(t2) {
    this._x = t2, this._onChangeCallback();
  }
  get y() {
    return this._y;
  }
  set y(t2) {
    this._y = t2, this._onChangeCallback();
  }
  get z() {
    return this._z;
  }
  set z(t2) {
    this._z = t2, this._onChangeCallback();
  }
  get w() {
    return this._w;
  }
  set w(t2) {
    this._w = t2, this._onChangeCallback();
  }
  set(t2, e2, i2, s2) {
    return this._x = t2, this._y = e2, this._z = i2, this._w = s2, this._onChangeCallback(), this;
  }
  clone() {
    return new this.constructor(this._x, this._y, this._z, this._w);
  }
  copy(t2) {
    return this._x = t2.x, this._y = t2.y, this._z = t2.z, this._w = t2.w, this._onChangeCallback(), this;
  }
  setFromEuler(t2, e2 = true) {
    const i2 = t2._x, s2 = t2._y, r2 = t2._z, n2 = t2._order, a2 = Math.cos, o2 = Math.sin, h2 = a2(i2 / 2), l2 = a2(s2 / 2), c2 = a2(r2 / 2), u2 = o2(i2 / 2), d2 = o2(s2 / 2), p2 = o2(r2 / 2);
    switch (n2) {
      case "XYZ":
        this._x = u2 * l2 * c2 + h2 * d2 * p2, this._y = h2 * d2 * c2 - u2 * l2 * p2, this._z = h2 * l2 * p2 + u2 * d2 * c2, this._w = h2 * l2 * c2 - u2 * d2 * p2;
        break;
      case "YXZ":
        this._x = u2 * l2 * c2 + h2 * d2 * p2, this._y = h2 * d2 * c2 - u2 * l2 * p2, this._z = h2 * l2 * p2 - u2 * d2 * c2, this._w = h2 * l2 * c2 + u2 * d2 * p2;
        break;
      case "ZXY":
        this._x = u2 * l2 * c2 - h2 * d2 * p2, this._y = h2 * d2 * c2 + u2 * l2 * p2, this._z = h2 * l2 * p2 + u2 * d2 * c2, this._w = h2 * l2 * c2 - u2 * d2 * p2;
        break;
      case "ZYX":
        this._x = u2 * l2 * c2 - h2 * d2 * p2, this._y = h2 * d2 * c2 + u2 * l2 * p2, this._z = h2 * l2 * p2 - u2 * d2 * c2, this._w = h2 * l2 * c2 + u2 * d2 * p2;
        break;
      case "YZX":
        this._x = u2 * l2 * c2 + h2 * d2 * p2, this._y = h2 * d2 * c2 + u2 * l2 * p2, this._z = h2 * l2 * p2 - u2 * d2 * c2, this._w = h2 * l2 * c2 - u2 * d2 * p2;
        break;
      case "XZY":
        this._x = u2 * l2 * c2 - h2 * d2 * p2, this._y = h2 * d2 * c2 - u2 * l2 * p2, this._z = h2 * l2 * p2 + u2 * d2 * c2, this._w = h2 * l2 * c2 + u2 * d2 * p2;
        break;
      default:
        ss("Quaternion: .setFromEuler() encountered an unknown order: " + n2);
    }
    return true === e2 && this._onChangeCallback(), this;
  }
  setFromAxisAngle(t2, e2) {
    const i2 = e2 / 2, s2 = Math.sin(i2);
    return this._x = t2.x * s2, this._y = t2.y * s2, this._z = t2.z * s2, this._w = Math.cos(i2), this._onChangeCallback(), this;
  }
  setFromRotationMatrix(t2) {
    const e2 = t2.elements, i2 = e2[0], s2 = e2[4], r2 = e2[8], n2 = e2[1], a2 = e2[5], o2 = e2[9], h2 = e2[2], l2 = e2[6], c2 = e2[10], u2 = i2 + a2 + c2;
    if (u2 > 0) {
      const t3 = 0.5 / Math.sqrt(u2 + 1);
      this._w = 0.25 / t3, this._x = (l2 - o2) * t3, this._y = (r2 - h2) * t3, this._z = (n2 - s2) * t3;
    } else if (i2 > a2 && i2 > c2) {
      const t3 = 2 * Math.sqrt(1 + i2 - a2 - c2);
      this._w = (l2 - o2) / t3, this._x = 0.25 * t3, this._y = (s2 + n2) / t3, this._z = (r2 + h2) / t3;
    } else if (a2 > c2) {
      const t3 = 2 * Math.sqrt(1 + a2 - i2 - c2);
      this._w = (r2 - h2) / t3, this._x = (s2 + n2) / t3, this._y = 0.25 * t3, this._z = (o2 + l2) / t3;
    } else {
      const t3 = 2 * Math.sqrt(1 + c2 - i2 - a2);
      this._w = (n2 - s2) / t3, this._x = (r2 + h2) / t3, this._y = (o2 + l2) / t3, this._z = 0.25 * t3;
    }
    return this._onChangeCallback(), this;
  }
  setFromUnitVectors(t2, e2) {
    let i2 = t2.dot(e2) + 1;
    return i2 < 1e-8 ? (i2 = 0, Math.abs(t2.x) > Math.abs(t2.z) ? (this._x = -t2.y, this._y = t2.x, this._z = 0, this._w = i2) : (this._x = 0, this._y = -t2.z, this._z = t2.y, this._w = i2)) : (this._x = t2.y * e2.z - t2.z * e2.y, this._y = t2.z * e2.x - t2.x * e2.z, this._z = t2.x * e2.y - t2.y * e2.x, this._w = i2), this.normalize();
  }
  angleTo(t2) {
    return 2 * Math.acos(Math.abs(ps(this.dot(t2), -1, 1)));
  }
  rotateTowards(t2, e2) {
    const i2 = this.angleTo(t2);
    if (0 === i2) return this;
    const s2 = Math.min(1, e2 / i2);
    return this.slerp(t2, s2), this;
  }
  identity() {
    return this.set(0, 0, 0, 1);
  }
  invert() {
    return this.conjugate();
  }
  conjugate() {
    return this._x *= -1, this._y *= -1, this._z *= -1, this._onChangeCallback(), this;
  }
  dot(t2) {
    return this._x * t2._x + this._y * t2._y + this._z * t2._z + this._w * t2._w;
  }
  lengthSq() {
    return this._x * this._x + this._y * this._y + this._z * this._z + this._w * this._w;
  }
  length() {
    return Math.sqrt(this._x * this._x + this._y * this._y + this._z * this._z + this._w * this._w);
  }
  normalize() {
    let t2 = this.length();
    return 0 === t2 ? (this._x = 0, this._y = 0, this._z = 0, this._w = 1) : (t2 = 1 / t2, this._x = this._x * t2, this._y = this._y * t2, this._z = this._z * t2, this._w = this._w * t2), this._onChangeCallback(), this;
  }
  multiply(t2) {
    return this.multiplyQuaternions(this, t2);
  }
  premultiply(t2) {
    return this.multiplyQuaternions(t2, this);
  }
  multiplyQuaternions(t2, e2) {
    const i2 = t2._x, s2 = t2._y, r2 = t2._z, n2 = t2._w, a2 = e2._x, o2 = e2._y, h2 = e2._z, l2 = e2._w;
    return this._x = i2 * l2 + n2 * a2 + s2 * h2 - r2 * o2, this._y = s2 * l2 + n2 * o2 + r2 * a2 - i2 * h2, this._z = r2 * l2 + n2 * h2 + i2 * o2 - s2 * a2, this._w = n2 * l2 - i2 * a2 - s2 * o2 - r2 * h2, this._onChangeCallback(), this;
  }
  slerp(t2, e2) {
    if (e2 <= 0) return this;
    if (e2 >= 1) return this.copy(t2);
    let i2 = t2._x, s2 = t2._y, r2 = t2._z, n2 = t2._w, a2 = this.dot(t2);
    a2 < 0 && (i2 = -i2, s2 = -s2, r2 = -r2, n2 = -n2, a2 = -a2);
    let o2 = 1 - e2;
    if (a2 < 0.9995) {
      const t3 = Math.acos(a2), h2 = Math.sin(t3);
      o2 = Math.sin(o2 * t3) / h2, e2 = Math.sin(e2 * t3) / h2, this._x = this._x * o2 + i2 * e2, this._y = this._y * o2 + s2 * e2, this._z = this._z * o2 + r2 * e2, this._w = this._w * o2 + n2 * e2, this._onChangeCallback();
    } else this._x = this._x * o2 + i2 * e2, this._y = this._y * o2 + s2 * e2, this._z = this._z * o2 + r2 * e2, this._w = this._w * o2 + n2 * e2, this.normalize();
    return this;
  }
  slerpQuaternions(t2, e2, i2) {
    return this.copy(t2).slerp(e2, i2);
  }
  random() {
    const t2 = 2 * Math.PI * Math.random(), e2 = 2 * Math.PI * Math.random(), i2 = Math.random(), s2 = Math.sqrt(1 - i2), r2 = Math.sqrt(i2);
    return this.set(s2 * Math.sin(t2), s2 * Math.cos(t2), r2 * Math.sin(e2), r2 * Math.cos(e2));
  }
  equals(t2) {
    return t2._x === this._x && t2._y === this._y && t2._z === this._z && t2._w === this._w;
  }
  fromArray(t2, e2 = 0) {
    return this._x = t2[e2], this._y = t2[e2 + 1], this._z = t2[e2 + 2], this._w = t2[e2 + 3], this._onChangeCallback(), this;
  }
  toArray(t2 = [], e2 = 0) {
    return t2[e2] = this._x, t2[e2 + 1] = this._y, t2[e2 + 2] = this._z, t2[e2 + 3] = this._w, t2;
  }
  fromBufferAttribute(t2, e2) {
    return this._x = t2.getX(e2), this._y = t2.getY(e2), this._z = t2.getZ(e2), this._w = t2.getW(e2), this._onChangeCallback(), this;
  }
  toJSON() {
    return this.toArray();
  }
  _onChange(t2) {
    return this._onChangeCallback = t2, this;
  }
  _onChangeCallback() {
  }
  *[Symbol.iterator]() {
    yield this._x, yield this._y, yield this._z, yield this._w;
  }
};
var ws = class _ws {
  constructor(t2 = 0, e2 = 0, i2 = 0) {
    _ws.prototype.isVector3 = true, this.x = t2, this.y = e2, this.z = i2;
  }
  set(t2, e2, i2) {
    return void 0 === i2 && (i2 = this.z), this.x = t2, this.y = e2, this.z = i2, this;
  }
  setScalar(t2) {
    return this.x = t2, this.y = t2, this.z = t2, this;
  }
  setX(t2) {
    return this.x = t2, this;
  }
  setY(t2) {
    return this.y = t2, this;
  }
  setZ(t2) {
    return this.z = t2, this;
  }
  setComponent(t2, e2) {
    switch (t2) {
      case 0:
        this.x = e2;
        break;
      case 1:
        this.y = e2;
        break;
      case 2:
        this.z = e2;
        break;
      default:
        throw new Error("index is out of range: " + t2);
    }
    return this;
  }
  getComponent(t2) {
    switch (t2) {
      case 0:
        return this.x;
      case 1:
        return this.y;
      case 2:
        return this.z;
      default:
        throw new Error("index is out of range: " + t2);
    }
  }
  clone() {
    return new this.constructor(this.x, this.y, this.z);
  }
  copy(t2) {
    return this.x = t2.x, this.y = t2.y, this.z = t2.z, this;
  }
  add(t2) {
    return this.x += t2.x, this.y += t2.y, this.z += t2.z, this;
  }
  addScalar(t2) {
    return this.x += t2, this.y += t2, this.z += t2, this;
  }
  addVectors(t2, e2) {
    return this.x = t2.x + e2.x, this.y = t2.y + e2.y, this.z = t2.z + e2.z, this;
  }
  addScaledVector(t2, e2) {
    return this.x += t2.x * e2, this.y += t2.y * e2, this.z += t2.z * e2, this;
  }
  sub(t2) {
    return this.x -= t2.x, this.y -= t2.y, this.z -= t2.z, this;
  }
  subScalar(t2) {
    return this.x -= t2, this.y -= t2, this.z -= t2, this;
  }
  subVectors(t2, e2) {
    return this.x = t2.x - e2.x, this.y = t2.y - e2.y, this.z = t2.z - e2.z, this;
  }
  multiply(t2) {
    return this.x *= t2.x, this.y *= t2.y, this.z *= t2.z, this;
  }
  multiplyScalar(t2) {
    return this.x *= t2, this.y *= t2, this.z *= t2, this;
  }
  multiplyVectors(t2, e2) {
    return this.x = t2.x * e2.x, this.y = t2.y * e2.y, this.z = t2.z * e2.z, this;
  }
  applyEuler(t2) {
    return this.applyQuaternion(Ss.setFromEuler(t2));
  }
  applyAxisAngle(t2, e2) {
    return this.applyQuaternion(Ss.setFromAxisAngle(t2, e2));
  }
  applyMatrix3(t2) {
    const e2 = this.x, i2 = this.y, s2 = this.z, r2 = t2.elements;
    return this.x = r2[0] * e2 + r2[3] * i2 + r2[6] * s2, this.y = r2[1] * e2 + r2[4] * i2 + r2[7] * s2, this.z = r2[2] * e2 + r2[5] * i2 + r2[8] * s2, this;
  }
  applyNormalMatrix(t2) {
    return this.applyMatrix3(t2).normalize();
  }
  applyMatrix4(t2) {
    const e2 = this.x, i2 = this.y, s2 = this.z, r2 = t2.elements, n2 = 1 / (r2[3] * e2 + r2[7] * i2 + r2[11] * s2 + r2[15]);
    return this.x = (r2[0] * e2 + r2[4] * i2 + r2[8] * s2 + r2[12]) * n2, this.y = (r2[1] * e2 + r2[5] * i2 + r2[9] * s2 + r2[13]) * n2, this.z = (r2[2] * e2 + r2[6] * i2 + r2[10] * s2 + r2[14]) * n2, this;
  }
  applyQuaternion(t2) {
    const e2 = this.x, i2 = this.y, s2 = this.z, r2 = t2.x, n2 = t2.y, a2 = t2.z, o2 = t2.w, h2 = 2 * (n2 * s2 - a2 * i2), l2 = 2 * (a2 * e2 - r2 * s2), c2 = 2 * (r2 * i2 - n2 * e2);
    return this.x = e2 + o2 * h2 + n2 * c2 - a2 * l2, this.y = i2 + o2 * l2 + a2 * h2 - r2 * c2, this.z = s2 + o2 * c2 + r2 * l2 - n2 * h2, this;
  }
  project(t2) {
    return this.applyMatrix4(t2.matrixWorldInverse).applyMatrix4(t2.projectionMatrix);
  }
  unproject(t2) {
    return this.applyMatrix4(t2.projectionMatrixInverse).applyMatrix4(t2.matrixWorld);
  }
  transformDirection(t2) {
    const e2 = this.x, i2 = this.y, s2 = this.z, r2 = t2.elements;
    return this.x = r2[0] * e2 + r2[4] * i2 + r2[8] * s2, this.y = r2[1] * e2 + r2[5] * i2 + r2[9] * s2, this.z = r2[2] * e2 + r2[6] * i2 + r2[10] * s2, this.normalize();
  }
  divide(t2) {
    return this.x /= t2.x, this.y /= t2.y, this.z /= t2.z, this;
  }
  divideScalar(t2) {
    return this.multiplyScalar(1 / t2);
  }
  min(t2) {
    return this.x = Math.min(this.x, t2.x), this.y = Math.min(this.y, t2.y), this.z = Math.min(this.z, t2.z), this;
  }
  max(t2) {
    return this.x = Math.max(this.x, t2.x), this.y = Math.max(this.y, t2.y), this.z = Math.max(this.z, t2.z), this;
  }
  clamp(t2, e2) {
    return this.x = ps(this.x, t2.x, e2.x), this.y = ps(this.y, t2.y, e2.y), this.z = ps(this.z, t2.z, e2.z), this;
  }
  clampScalar(t2, e2) {
    return this.x = ps(this.x, t2, e2), this.y = ps(this.y, t2, e2), this.z = ps(this.z, t2, e2), this;
  }
  clampLength(t2, e2) {
    const i2 = this.length();
    return this.divideScalar(i2 || 1).multiplyScalar(ps(i2, t2, e2));
  }
  floor() {
    return this.x = Math.floor(this.x), this.y = Math.floor(this.y), this.z = Math.floor(this.z), this;
  }
  ceil() {
    return this.x = Math.ceil(this.x), this.y = Math.ceil(this.y), this.z = Math.ceil(this.z), this;
  }
  round() {
    return this.x = Math.round(this.x), this.y = Math.round(this.y), this.z = Math.round(this.z), this;
  }
  roundToZero() {
    return this.x = Math.trunc(this.x), this.y = Math.trunc(this.y), this.z = Math.trunc(this.z), this;
  }
  negate() {
    return this.x = -this.x, this.y = -this.y, this.z = -this.z, this;
  }
  dot(t2) {
    return this.x * t2.x + this.y * t2.y + this.z * t2.z;
  }
  lengthSq() {
    return this.x * this.x + this.y * this.y + this.z * this.z;
  }
  length() {
    return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z);
  }
  manhattanLength() {
    return Math.abs(this.x) + Math.abs(this.y) + Math.abs(this.z);
  }
  normalize() {
    return this.divideScalar(this.length() || 1);
  }
  setLength(t2) {
    return this.normalize().multiplyScalar(t2);
  }
  lerp(t2, e2) {
    return this.x += (t2.x - this.x) * e2, this.y += (t2.y - this.y) * e2, this.z += (t2.z - this.z) * e2, this;
  }
  lerpVectors(t2, e2, i2) {
    return this.x = t2.x + (e2.x - t2.x) * i2, this.y = t2.y + (e2.y - t2.y) * i2, this.z = t2.z + (e2.z - t2.z) * i2, this;
  }
  cross(t2) {
    return this.crossVectors(this, t2);
  }
  crossVectors(t2, e2) {
    const i2 = t2.x, s2 = t2.y, r2 = t2.z, n2 = e2.x, a2 = e2.y, o2 = e2.z;
    return this.x = s2 * o2 - r2 * a2, this.y = r2 * n2 - i2 * o2, this.z = i2 * a2 - s2 * n2, this;
  }
  projectOnVector(t2) {
    const e2 = t2.lengthSq();
    if (0 === e2) return this.set(0, 0, 0);
    const i2 = t2.dot(this) / e2;
    return this.copy(t2).multiplyScalar(i2);
  }
  projectOnPlane(t2) {
    return Ms.copy(this).projectOnVector(t2), this.sub(Ms);
  }
  reflect(t2) {
    return this.sub(Ms.copy(t2).multiplyScalar(2 * this.dot(t2)));
  }
  angleTo(t2) {
    const e2 = Math.sqrt(this.lengthSq() * t2.lengthSq());
    if (0 === e2) return Math.PI / 2;
    const i2 = this.dot(t2) / e2;
    return Math.acos(ps(i2, -1, 1));
  }
  distanceTo(t2) {
    return Math.sqrt(this.distanceToSquared(t2));
  }
  distanceToSquared(t2) {
    const e2 = this.x - t2.x, i2 = this.y - t2.y, s2 = this.z - t2.z;
    return e2 * e2 + i2 * i2 + s2 * s2;
  }
  manhattanDistanceTo(t2) {
    return Math.abs(this.x - t2.x) + Math.abs(this.y - t2.y) + Math.abs(this.z - t2.z);
  }
  setFromSpherical(t2) {
    return this.setFromSphericalCoords(t2.radius, t2.phi, t2.theta);
  }
  setFromSphericalCoords(t2, e2, i2) {
    const s2 = Math.sin(e2) * t2;
    return this.x = s2 * Math.sin(i2), this.y = Math.cos(e2) * t2, this.z = s2 * Math.cos(i2), this;
  }
  setFromCylindrical(t2) {
    return this.setFromCylindricalCoords(t2.radius, t2.theta, t2.y);
  }
  setFromCylindricalCoords(t2, e2, i2) {
    return this.x = t2 * Math.sin(e2), this.y = i2, this.z = t2 * Math.cos(e2), this;
  }
  setFromMatrixPosition(t2) {
    const e2 = t2.elements;
    return this.x = e2[12], this.y = e2[13], this.z = e2[14], this;
  }
  setFromMatrixScale(t2) {
    const e2 = this.setFromMatrixColumn(t2, 0).length(), i2 = this.setFromMatrixColumn(t2, 1).length(), s2 = this.setFromMatrixColumn(t2, 2).length();
    return this.x = e2, this.y = i2, this.z = s2, this;
  }
  setFromMatrixColumn(t2, e2) {
    return this.fromArray(t2.elements, 4 * e2);
  }
  setFromMatrix3Column(t2, e2) {
    return this.fromArray(t2.elements, 3 * e2);
  }
  setFromEuler(t2) {
    return this.x = t2._x, this.y = t2._y, this.z = t2._z, this;
  }
  setFromColor(t2) {
    return this.x = t2.r, this.y = t2.g, this.z = t2.b, this;
  }
  equals(t2) {
    return t2.x === this.x && t2.y === this.y && t2.z === this.z;
  }
  fromArray(t2, e2 = 0) {
    return this.x = t2[e2], this.y = t2[e2 + 1], this.z = t2[e2 + 2], this;
  }
  toArray(t2 = [], e2 = 0) {
    return t2[e2] = this.x, t2[e2 + 1] = this.y, t2[e2 + 2] = this.z, t2;
  }
  fromBufferAttribute(t2, e2) {
    return this.x = t2.getX(e2), this.y = t2.getY(e2), this.z = t2.getZ(e2), this;
  }
  random() {
    return this.x = Math.random(), this.y = Math.random(), this.z = Math.random(), this;
  }
  randomDirection() {
    const t2 = Math.random() * Math.PI * 2, e2 = 2 * Math.random() - 1, i2 = Math.sqrt(1 - e2 * e2);
    return this.x = i2 * Math.cos(t2), this.y = e2, this.z = i2 * Math.sin(t2), this;
  }
  *[Symbol.iterator]() {
    yield this.x, yield this.y, yield this.z;
  }
};
var Ms = new ws();
var Ss = new vs();
var _s = class __s {
  constructor(t2, e2, i2, s2, r2, n2, a2, o2, h2) {
    __s.prototype.isMatrix3 = true, this.elements = [1, 0, 0, 0, 1, 0, 0, 0, 1], void 0 !== t2 && this.set(t2, e2, i2, s2, r2, n2, a2, o2, h2);
  }
  set(t2, e2, i2, s2, r2, n2, a2, o2, h2) {
    const l2 = this.elements;
    return l2[0] = t2, l2[1] = s2, l2[2] = a2, l2[3] = e2, l2[4] = r2, l2[5] = o2, l2[6] = i2, l2[7] = n2, l2[8] = h2, this;
  }
  identity() {
    return this.set(1, 0, 0, 0, 1, 0, 0, 0, 1), this;
  }
  copy(t2) {
    const e2 = this.elements, i2 = t2.elements;
    return e2[0] = i2[0], e2[1] = i2[1], e2[2] = i2[2], e2[3] = i2[3], e2[4] = i2[4], e2[5] = i2[5], e2[6] = i2[6], e2[7] = i2[7], e2[8] = i2[8], this;
  }
  extractBasis(t2, e2, i2) {
    return t2.setFromMatrix3Column(this, 0), e2.setFromMatrix3Column(this, 1), i2.setFromMatrix3Column(this, 2), this;
  }
  setFromMatrix4(t2) {
    const e2 = t2.elements;
    return this.set(e2[0], e2[4], e2[8], e2[1], e2[5], e2[9], e2[2], e2[6], e2[10]), this;
  }
  multiply(t2) {
    return this.multiplyMatrices(this, t2);
  }
  premultiply(t2) {
    return this.multiplyMatrices(t2, this);
  }
  multiplyMatrices(t2, e2) {
    const i2 = t2.elements, s2 = e2.elements, r2 = this.elements, n2 = i2[0], a2 = i2[3], o2 = i2[6], h2 = i2[1], l2 = i2[4], c2 = i2[7], u2 = i2[2], d2 = i2[5], p2 = i2[8], m2 = s2[0], y2 = s2[3], g2 = s2[6], f2 = s2[1], x2 = s2[4], b2 = s2[7], v2 = s2[2], w2 = s2[5], M2 = s2[8];
    return r2[0] = n2 * m2 + a2 * f2 + o2 * v2, r2[3] = n2 * y2 + a2 * x2 + o2 * w2, r2[6] = n2 * g2 + a2 * b2 + o2 * M2, r2[1] = h2 * m2 + l2 * f2 + c2 * v2, r2[4] = h2 * y2 + l2 * x2 + c2 * w2, r2[7] = h2 * g2 + l2 * b2 + c2 * M2, r2[2] = u2 * m2 + d2 * f2 + p2 * v2, r2[5] = u2 * y2 + d2 * x2 + p2 * w2, r2[8] = u2 * g2 + d2 * b2 + p2 * M2, this;
  }
  multiplyScalar(t2) {
    const e2 = this.elements;
    return e2[0] *= t2, e2[3] *= t2, e2[6] *= t2, e2[1] *= t2, e2[4] *= t2, e2[7] *= t2, e2[2] *= t2, e2[5] *= t2, e2[8] *= t2, this;
  }
  determinant() {
    const t2 = this.elements, e2 = t2[0], i2 = t2[1], s2 = t2[2], r2 = t2[3], n2 = t2[4], a2 = t2[5], o2 = t2[6], h2 = t2[7], l2 = t2[8];
    return e2 * n2 * l2 - e2 * a2 * h2 - i2 * r2 * l2 + i2 * a2 * o2 + s2 * r2 * h2 - s2 * n2 * o2;
  }
  invert() {
    const t2 = this.elements, e2 = t2[0], i2 = t2[1], s2 = t2[2], r2 = t2[3], n2 = t2[4], a2 = t2[5], o2 = t2[6], h2 = t2[7], l2 = t2[8], c2 = l2 * n2 - a2 * h2, u2 = a2 * o2 - l2 * r2, d2 = h2 * r2 - n2 * o2, p2 = e2 * c2 + i2 * u2 + s2 * d2;
    if (0 === p2) return this.set(0, 0, 0, 0, 0, 0, 0, 0, 0);
    const m2 = 1 / p2;
    return t2[0] = c2 * m2, t2[1] = (s2 * h2 - l2 * i2) * m2, t2[2] = (a2 * i2 - s2 * n2) * m2, t2[3] = u2 * m2, t2[4] = (l2 * e2 - s2 * o2) * m2, t2[5] = (s2 * r2 - a2 * e2) * m2, t2[6] = d2 * m2, t2[7] = (i2 * o2 - h2 * e2) * m2, t2[8] = (n2 * e2 - i2 * r2) * m2, this;
  }
  transpose() {
    let t2;
    const e2 = this.elements;
    return t2 = e2[1], e2[1] = e2[3], e2[3] = t2, t2 = e2[2], e2[2] = e2[6], e2[6] = t2, t2 = e2[5], e2[5] = e2[7], e2[7] = t2, this;
  }
  getNormalMatrix(t2) {
    return this.setFromMatrix4(t2).invert().transpose();
  }
  transposeIntoArray(t2) {
    const e2 = this.elements;
    return t2[0] = e2[0], t2[1] = e2[3], t2[2] = e2[6], t2[3] = e2[1], t2[4] = e2[4], t2[5] = e2[7], t2[6] = e2[2], t2[7] = e2[5], t2[8] = e2[8], this;
  }
  setUvTransform(t2, e2, i2, s2, r2, n2, a2) {
    const o2 = Math.cos(r2), h2 = Math.sin(r2);
    return this.set(i2 * o2, i2 * h2, -i2 * (o2 * n2 + h2 * a2) + n2 + t2, -s2 * h2, s2 * o2, -s2 * (-h2 * n2 + o2 * a2) + a2 + e2, 0, 0, 1), this;
  }
  scale(t2, e2) {
    return this.premultiply(As.makeScale(t2, e2)), this;
  }
  rotate(t2) {
    return this.premultiply(As.makeRotation(-t2)), this;
  }
  translate(t2, e2) {
    return this.premultiply(As.makeTranslation(t2, e2)), this;
  }
  makeTranslation(t2, e2) {
    return t2.isVector2 ? this.set(1, 0, t2.x, 0, 1, t2.y, 0, 0, 1) : this.set(1, 0, t2, 0, 1, e2, 0, 0, 1), this;
  }
  makeRotation(t2) {
    const e2 = Math.cos(t2), i2 = Math.sin(t2);
    return this.set(e2, -i2, 0, i2, e2, 0, 0, 0, 1), this;
  }
  makeScale(t2, e2) {
    return this.set(t2, 0, 0, 0, e2, 0, 0, 0, 1), this;
  }
  equals(t2) {
    const e2 = this.elements, i2 = t2.elements;
    for (let t3 = 0; t3 < 9; t3++) if (e2[t3] !== i2[t3]) return false;
    return true;
  }
  fromArray(t2, e2 = 0) {
    for (let i2 = 0; i2 < 9; i2++) this.elements[i2] = t2[i2 + e2];
    return this;
  }
  toArray(t2 = [], e2 = 0) {
    const i2 = this.elements;
    return t2[e2] = i2[0], t2[e2 + 1] = i2[1], t2[e2 + 2] = i2[2], t2[e2 + 3] = i2[3], t2[e2 + 4] = i2[4], t2[e2 + 5] = i2[5], t2[e2 + 6] = i2[6], t2[e2 + 7] = i2[7], t2[e2 + 8] = i2[8], t2;
  }
  clone() {
    return new this.constructor().fromArray(this.elements);
  }
};
var As = new _s();
var Ts = new _s().set(0.4123908, 0.3575843, 0.1804808, 0.212639, 0.7151687, 0.0721923, 0.0193308, 0.1191948, 0.9505322);
var zs = new _s().set(3.2409699, -1.5373832, -0.4986108, -0.9692436, 1.8759675, 0.0415551, 0.0556301, -0.203977, 1.0569715);
function Cs() {
  const t2 = { enabled: true, workingColorSpace: ti, spaces: {}, convert: function(t3, e3, i3) {
    return false !== this.enabled && e3 !== i3 && e3 && i3 ? (this.spaces[e3].transfer === ii && (t3.r = Bs(t3.r), t3.g = Bs(t3.g), t3.b = Bs(t3.b)), this.spaces[e3].primaries !== this.spaces[i3].primaries && (t3.applyMatrix3(this.spaces[e3].toXYZ), t3.applyMatrix3(this.spaces[i3].fromXYZ)), this.spaces[i3].transfer === ii && (t3.r = ks(t3.r), t3.g = ks(t3.g), t3.b = ks(t3.b)), t3) : t3;
  }, workingToColorSpace: function(t3, e3) {
    return this.convert(t3, this.workingColorSpace, e3);
  }, colorSpaceToWorking: function(t3, e3) {
    return this.convert(t3, e3, this.workingColorSpace);
  }, getPrimaries: function(t3) {
    return this.spaces[t3].primaries;
  }, getTransfer: function(t3) {
    return "" === t3 ? ei : this.spaces[t3].transfer;
  }, getToneMappingMode: function(t3) {
    return this.spaces[t3].outputColorSpaceConfig.toneMappingMode || "standard";
  }, getLuminanceCoefficients: function(t3, e3 = this.workingColorSpace) {
    return t3.fromArray(this.spaces[e3].luminanceCoefficients);
  }, define: function(t3) {
    Object.assign(this.spaces, t3);
  }, _getMatrix: function(t3, e3, i3) {
    return t3.copy(this.spaces[e3].toXYZ).multiply(this.spaces[i3].fromXYZ);
  }, _getDrawingBufferColorSpace: function(t3) {
    return this.spaces[t3].outputColorSpaceConfig.drawingBufferColorSpace;
  }, _getUnpackColorSpace: function(t3 = this.workingColorSpace) {
    return this.spaces[t3].workingColorSpaceConfig.unpackColorSpace;
  }, fromWorkingColorSpace: function(e3, i3) {
    return ns("ColorManagement: .fromWorkingColorSpace() has been renamed to .workingToColorSpace()."), t2.workingToColorSpace(e3, i3);
  }, toWorkingColorSpace: function(e3, i3) {
    return ns("ColorManagement: .toWorkingColorSpace() has been renamed to .colorSpaceToWorking()."), t2.colorSpaceToWorking(e3, i3);
  } }, e2 = [0.64, 0.33, 0.3, 0.6, 0.15, 0.06], i2 = [0.2126, 0.7152, 0.0722], s2 = [0.3127, 0.329];
  return t2.define({ [ti]: { primaries: e2, whitePoint: s2, transfer: ei, toXYZ: Ts, fromXYZ: zs, luminanceCoefficients: i2, workingColorSpaceConfig: { unpackColorSpace: Ke }, outputColorSpaceConfig: { drawingBufferColorSpace: Ke } }, [Ke]: { primaries: e2, whitePoint: s2, transfer: ii, toXYZ: Ts, fromXYZ: zs, luminanceCoefficients: i2, outputColorSpaceConfig: { drawingBufferColorSpace: Ke } } }), t2;
}
var Is = Cs();
function Bs(t2) {
  return t2 < 0.04045 ? 0.0773993808 * t2 : Math.pow(0.9478672986 * t2 + 0.0521327014, 2.4);
}
function ks(t2) {
  return t2 < 31308e-7 ? 12.92 * t2 : 1.055 * Math.pow(t2, 0.41666) - 0.055;
}
var Os;
var Ps = class {
  static getDataURL(t2, e2 = "image/png") {
    if (/^data:/i.test(t2.src)) return t2.src;
    if ("undefined" == typeof HTMLCanvasElement) return t2.src;
    let i2;
    if (t2 instanceof HTMLCanvasElement) i2 = t2;
    else {
      void 0 === Os && (Os = Gi("canvas")), Os.width = t2.width, Os.height = t2.height;
      const e3 = Os.getContext("2d");
      t2 instanceof ImageData ? e3.putImageData(t2, 0, 0) : e3.drawImage(t2, 0, 0, t2.width, t2.height), i2 = Os;
    }
    return i2.toDataURL(e2);
  }
  static sRGBToLinear(t2) {
    if ("undefined" != typeof HTMLImageElement && t2 instanceof HTMLImageElement || "undefined" != typeof HTMLCanvasElement && t2 instanceof HTMLCanvasElement || "undefined" != typeof ImageBitmap && t2 instanceof ImageBitmap) {
      const e2 = Gi("canvas");
      e2.width = t2.width, e2.height = t2.height;
      const i2 = e2.getContext("2d");
      i2.drawImage(t2, 0, 0, t2.width, t2.height);
      const s2 = i2.getImageData(0, 0, t2.width, t2.height), r2 = s2.data;
      for (let t3 = 0; t3 < r2.length; t3++) r2[t3] = 255 * Bs(r2[t3] / 255);
      return i2.putImageData(s2, 0, 0), e2;
    }
    if (t2.data) {
      const e2 = t2.data.slice(0);
      for (let t3 = 0; t3 < e2.length; t3++) e2 instanceof Uint8Array || e2 instanceof Uint8ClampedArray ? e2[t3] = Math.floor(255 * Bs(e2[t3] / 255)) : e2[t3] = Bs(e2[t3]);
      return { data: e2, width: t2.width, height: t2.height };
    }
    return ss("ImageUtils.sRGBToLinear(): Unsupported image type. No color space conversion applied."), t2;
  }
};
var Rs = 0;
var Ns = class {
  constructor(t2 = null) {
    this.isSource = true, Object.defineProperty(this, "id", { value: Rs++ }), this.uuid = ds(), this.data = t2, this.dataReady = true, this.version = 0;
  }
  getSize(t2) {
    const e2 = this.data;
    return "undefined" != typeof HTMLVideoElement && e2 instanceof HTMLVideoElement ? t2.set(e2.videoWidth, e2.videoHeight, 0) : "undefined" != typeof VideoFrame && e2 instanceof VideoFrame ? t2.set(e2.displayHeight, e2.displayWidth, 0) : null !== e2 ? t2.set(e2.width, e2.height, e2.depth || 0) : t2.set(0, 0, 0), t2;
  }
  set needsUpdate(t2) {
    true === t2 && this.version++;
  }
  toJSON(t2) {
    const e2 = void 0 === t2 || "string" == typeof t2;
    if (!e2 && void 0 !== t2.images[this.uuid]) return t2.images[this.uuid];
    const i2 = { uuid: this.uuid, url: "" }, s2 = this.data;
    if (null !== s2) {
      let t3;
      if (Array.isArray(s2)) {
        t3 = [];
        for (let e3 = 0, i3 = s2.length; e3 < i3; e3++) s2[e3].isDataTexture ? t3.push(Vs(s2[e3].image)) : t3.push(Vs(s2[e3]));
      } else t3 = Vs(s2);
      i2.url = t3;
    }
    return e2 || (t2.images[this.uuid] = i2), i2;
  }
};
function Vs(t2) {
  return "undefined" != typeof HTMLImageElement && t2 instanceof HTMLImageElement || "undefined" != typeof HTMLCanvasElement && t2 instanceof HTMLCanvasElement || "undefined" != typeof ImageBitmap && t2 instanceof ImageBitmap ? Ps.getDataURL(t2) : t2.data ? { data: Array.from(t2.data), width: t2.width, height: t2.height, type: t2.data.constructor.name } : (ss("Texture: Unable to serialize Texture."), {});
}
var Fs = 0;
var Ls = new ws();
var Es = class _Es extends os {
  constructor(t2 = _Es.DEFAULT_IMAGE, e2 = _Es.DEFAULT_MAPPING, i2 = 1001, s2 = 1001, r2 = 1006, n2 = 1008, a2 = 1023, o2 = 1009, h2 = _Es.DEFAULT_ANISOTROPY, l2 = "") {
    super(), this.isTexture = true, Object.defineProperty(this, "id", { value: Fs++ }), this.uuid = ds(), this.name = "", this.source = new Ns(t2), this.mipmaps = [], this.mapping = e2, this.channel = 0, this.wrapS = i2, this.wrapT = s2, this.magFilter = r2, this.minFilter = n2, this.anisotropy = h2, this.format = a2, this.internalFormat = null, this.type = o2, this.offset = new bs(0, 0), this.repeat = new bs(1, 1), this.center = new bs(0, 0), this.rotation = 0, this.matrixAutoUpdate = true, this.matrix = new _s(), this.generateMipmaps = true, this.premultiplyAlpha = false, this.flipY = true, this.unpackAlignment = 4, this.colorSpace = l2, this.userData = {}, this.updateRanges = [], this.version = 0, this.onUpdate = null, this.renderTarget = null, this.isRenderTargetTexture = false, this.isArrayTexture = !!(t2 && t2.depth && t2.depth > 1), this.pmremVersion = 0;
  }
  get width() {
    return this.source.getSize(Ls).x;
  }
  get height() {
    return this.source.getSize(Ls).y;
  }
  get depth() {
    return this.source.getSize(Ls).z;
  }
  get image() {
    return this.source.data;
  }
  set image(t2 = null) {
    this.source.data = t2;
  }
  updateMatrix() {
    this.matrix.setUvTransform(this.offset.x, this.offset.y, this.repeat.x, this.repeat.y, this.rotation, this.center.x, this.center.y);
  }
  addUpdateRange(t2, e2) {
    this.updateRanges.push({ start: t2, count: e2 });
  }
  clearUpdateRanges() {
    this.updateRanges.length = 0;
  }
  clone() {
    return new this.constructor().copy(this);
  }
  copy(t2) {
    return this.name = t2.name, this.source = t2.source, this.mipmaps = t2.mipmaps.slice(0), this.mapping = t2.mapping, this.channel = t2.channel, this.wrapS = t2.wrapS, this.wrapT = t2.wrapT, this.magFilter = t2.magFilter, this.minFilter = t2.minFilter, this.anisotropy = t2.anisotropy, this.format = t2.format, this.internalFormat = t2.internalFormat, this.type = t2.type, this.offset.copy(t2.offset), this.repeat.copy(t2.repeat), this.center.copy(t2.center), this.rotation = t2.rotation, this.matrixAutoUpdate = t2.matrixAutoUpdate, this.matrix.copy(t2.matrix), this.generateMipmaps = t2.generateMipmaps, this.premultiplyAlpha = t2.premultiplyAlpha, this.flipY = t2.flipY, this.unpackAlignment = t2.unpackAlignment, this.colorSpace = t2.colorSpace, this.renderTarget = t2.renderTarget, this.isRenderTargetTexture = t2.isRenderTargetTexture, this.isArrayTexture = t2.isArrayTexture, this.userData = JSON.parse(JSON.stringify(t2.userData)), this.needsUpdate = true, this;
  }
  setValues(t2) {
    for (const e2 in t2) {
      const i2 = t2[e2];
      if (void 0 === i2) {
        ss(`Texture.setValues(): parameter '${e2}' has value of undefined.`);
        continue;
      }
      const s2 = this[e2];
      void 0 !== s2 ? s2 && i2 && s2.isVector2 && i2.isVector2 || s2 && i2 && s2.isVector3 && i2.isVector3 || s2 && i2 && s2.isMatrix3 && i2.isMatrix3 ? s2.copy(i2) : this[e2] = i2 : ss(`Texture.setValues(): property '${e2}' does not exist.`);
    }
  }
  toJSON(t2) {
    const e2 = void 0 === t2 || "string" == typeof t2;
    if (!e2 && void 0 !== t2.textures[this.uuid]) return t2.textures[this.uuid];
    const i2 = { metadata: { version: 4.7, type: "Texture", generator: "Texture.toJSON" }, uuid: this.uuid, name: this.name, image: this.source.toJSON(t2).uuid, mapping: this.mapping, channel: this.channel, repeat: [this.repeat.x, this.repeat.y], offset: [this.offset.x, this.offset.y], center: [this.center.x, this.center.y], rotation: this.rotation, wrap: [this.wrapS, this.wrapT], format: this.format, internalFormat: this.internalFormat, type: this.type, colorSpace: this.colorSpace, minFilter: this.minFilter, magFilter: this.magFilter, anisotropy: this.anisotropy, flipY: this.flipY, generateMipmaps: this.generateMipmaps, premultiplyAlpha: this.premultiplyAlpha, unpackAlignment: this.unpackAlignment };
    return Object.keys(this.userData).length > 0 && (i2.userData = this.userData), e2 || (t2.textures[this.uuid] = i2), i2;
  }
  dispose() {
    this.dispatchEvent({ type: "dispose" });
  }
  transformUv(t2) {
    if (this.mapping !== ot) return t2;
    if (t2.applyMatrix3(this.matrix), t2.x < 0 || t2.x > 1) switch (this.wrapS) {
      case pt:
        t2.x = t2.x - Math.floor(t2.x);
        break;
      case mt:
        t2.x = t2.x < 0 ? 0 : 1;
        break;
      case yt:
        1 === Math.abs(Math.floor(t2.x) % 2) ? t2.x = Math.ceil(t2.x) - t2.x : t2.x = t2.x - Math.floor(t2.x);
    }
    if (t2.y < 0 || t2.y > 1) switch (this.wrapT) {
      case pt:
        t2.y = t2.y - Math.floor(t2.y);
        break;
      case mt:
        t2.y = t2.y < 0 ? 0 : 1;
        break;
      case yt:
        1 === Math.abs(Math.floor(t2.y) % 2) ? t2.y = Math.ceil(t2.y) - t2.y : t2.y = t2.y - Math.floor(t2.y);
    }
    return this.flipY && (t2.y = 1 - t2.y), t2;
  }
  set needsUpdate(t2) {
    true === t2 && (this.version++, this.source.needsUpdate = true);
  }
  set needsPMREMUpdate(t2) {
    true === t2 && this.pmremVersion++;
  }
};
Es.DEFAULT_IMAGE = null, Es.DEFAULT_MAPPING = ot, Es.DEFAULT_ANISOTROPY = 1;
var js = class _js {
  constructor(t2 = 0, e2 = 0, i2 = 0, s2 = 1) {
    _js.prototype.isVector4 = true, this.x = t2, this.y = e2, this.z = i2, this.w = s2;
  }
  get width() {
    return this.z;
  }
  set width(t2) {
    this.z = t2;
  }
  get height() {
    return this.w;
  }
  set height(t2) {
    this.w = t2;
  }
  set(t2, e2, i2, s2) {
    return this.x = t2, this.y = e2, this.z = i2, this.w = s2, this;
  }
  setScalar(t2) {
    return this.x = t2, this.y = t2, this.z = t2, this.w = t2, this;
  }
  setX(t2) {
    return this.x = t2, this;
  }
  setY(t2) {
    return this.y = t2, this;
  }
  setZ(t2) {
    return this.z = t2, this;
  }
  setW(t2) {
    return this.w = t2, this;
  }
  setComponent(t2, e2) {
    switch (t2) {
      case 0:
        this.x = e2;
        break;
      case 1:
        this.y = e2;
        break;
      case 2:
        this.z = e2;
        break;
      case 3:
        this.w = e2;
        break;
      default:
        throw new Error("index is out of range: " + t2);
    }
    return this;
  }
  getComponent(t2) {
    switch (t2) {
      case 0:
        return this.x;
      case 1:
        return this.y;
      case 2:
        return this.z;
      case 3:
        return this.w;
      default:
        throw new Error("index is out of range: " + t2);
    }
  }
  clone() {
    return new this.constructor(this.x, this.y, this.z, this.w);
  }
  copy(t2) {
    return this.x = t2.x, this.y = t2.y, this.z = t2.z, this.w = void 0 !== t2.w ? t2.w : 1, this;
  }
  add(t2) {
    return this.x += t2.x, this.y += t2.y, this.z += t2.z, this.w += t2.w, this;
  }
  addScalar(t2) {
    return this.x += t2, this.y += t2, this.z += t2, this.w += t2, this;
  }
  addVectors(t2, e2) {
    return this.x = t2.x + e2.x, this.y = t2.y + e2.y, this.z = t2.z + e2.z, this.w = t2.w + e2.w, this;
  }
  addScaledVector(t2, e2) {
    return this.x += t2.x * e2, this.y += t2.y * e2, this.z += t2.z * e2, this.w += t2.w * e2, this;
  }
  sub(t2) {
    return this.x -= t2.x, this.y -= t2.y, this.z -= t2.z, this.w -= t2.w, this;
  }
  subScalar(t2) {
    return this.x -= t2, this.y -= t2, this.z -= t2, this.w -= t2, this;
  }
  subVectors(t2, e2) {
    return this.x = t2.x - e2.x, this.y = t2.y - e2.y, this.z = t2.z - e2.z, this.w = t2.w - e2.w, this;
  }
  multiply(t2) {
    return this.x *= t2.x, this.y *= t2.y, this.z *= t2.z, this.w *= t2.w, this;
  }
  multiplyScalar(t2) {
    return this.x *= t2, this.y *= t2, this.z *= t2, this.w *= t2, this;
  }
  applyMatrix4(t2) {
    const e2 = this.x, i2 = this.y, s2 = this.z, r2 = this.w, n2 = t2.elements;
    return this.x = n2[0] * e2 + n2[4] * i2 + n2[8] * s2 + n2[12] * r2, this.y = n2[1] * e2 + n2[5] * i2 + n2[9] * s2 + n2[13] * r2, this.z = n2[2] * e2 + n2[6] * i2 + n2[10] * s2 + n2[14] * r2, this.w = n2[3] * e2 + n2[7] * i2 + n2[11] * s2 + n2[15] * r2, this;
  }
  divide(t2) {
    return this.x /= t2.x, this.y /= t2.y, this.z /= t2.z, this.w /= t2.w, this;
  }
  divideScalar(t2) {
    return this.multiplyScalar(1 / t2);
  }
  setAxisAngleFromQuaternion(t2) {
    this.w = 2 * Math.acos(t2.w);
    const e2 = Math.sqrt(1 - t2.w * t2.w);
    return e2 < 1e-4 ? (this.x = 1, this.y = 0, this.z = 0) : (this.x = t2.x / e2, this.y = t2.y / e2, this.z = t2.z / e2), this;
  }
  setAxisAngleFromRotationMatrix(t2) {
    let e2, i2, s2, r2;
    const n2 = 0.01, a2 = 0.1, o2 = t2.elements, h2 = o2[0], l2 = o2[4], c2 = o2[8], u2 = o2[1], d2 = o2[5], p2 = o2[9], m2 = o2[2], y2 = o2[6], g2 = o2[10];
    if (Math.abs(l2 - u2) < n2 && Math.abs(c2 - m2) < n2 && Math.abs(p2 - y2) < n2) {
      if (Math.abs(l2 + u2) < a2 && Math.abs(c2 + m2) < a2 && Math.abs(p2 + y2) < a2 && Math.abs(h2 + d2 + g2 - 3) < a2) return this.set(1, 0, 0, 0), this;
      e2 = Math.PI;
      const t3 = (h2 + 1) / 2, o3 = (d2 + 1) / 2, f3 = (g2 + 1) / 2, x2 = (l2 + u2) / 4, b2 = (c2 + m2) / 4, v2 = (p2 + y2) / 4;
      return t3 > o3 && t3 > f3 ? t3 < n2 ? (i2 = 0, s2 = 0.707106781, r2 = 0.707106781) : (i2 = Math.sqrt(t3), s2 = x2 / i2, r2 = b2 / i2) : o3 > f3 ? o3 < n2 ? (i2 = 0.707106781, s2 = 0, r2 = 0.707106781) : (s2 = Math.sqrt(o3), i2 = x2 / s2, r2 = v2 / s2) : f3 < n2 ? (i2 = 0.707106781, s2 = 0.707106781, r2 = 0) : (r2 = Math.sqrt(f3), i2 = b2 / r2, s2 = v2 / r2), this.set(i2, s2, r2, e2), this;
    }
    let f2 = Math.sqrt((y2 - p2) * (y2 - p2) + (c2 - m2) * (c2 - m2) + (u2 - l2) * (u2 - l2));
    return Math.abs(f2) < 1e-3 && (f2 = 1), this.x = (y2 - p2) / f2, this.y = (c2 - m2) / f2, this.z = (u2 - l2) / f2, this.w = Math.acos((h2 + d2 + g2 - 1) / 2), this;
  }
  setFromMatrixPosition(t2) {
    const e2 = t2.elements;
    return this.x = e2[12], this.y = e2[13], this.z = e2[14], this.w = e2[15], this;
  }
  min(t2) {
    return this.x = Math.min(this.x, t2.x), this.y = Math.min(this.y, t2.y), this.z = Math.min(this.z, t2.z), this.w = Math.min(this.w, t2.w), this;
  }
  max(t2) {
    return this.x = Math.max(this.x, t2.x), this.y = Math.max(this.y, t2.y), this.z = Math.max(this.z, t2.z), this.w = Math.max(this.w, t2.w), this;
  }
  clamp(t2, e2) {
    return this.x = ps(this.x, t2.x, e2.x), this.y = ps(this.y, t2.y, e2.y), this.z = ps(this.z, t2.z, e2.z), this.w = ps(this.w, t2.w, e2.w), this;
  }
  clampScalar(t2, e2) {
    return this.x = ps(this.x, t2, e2), this.y = ps(this.y, t2, e2), this.z = ps(this.z, t2, e2), this.w = ps(this.w, t2, e2), this;
  }
  clampLength(t2, e2) {
    const i2 = this.length();
    return this.divideScalar(i2 || 1).multiplyScalar(ps(i2, t2, e2));
  }
  floor() {
    return this.x = Math.floor(this.x), this.y = Math.floor(this.y), this.z = Math.floor(this.z), this.w = Math.floor(this.w), this;
  }
  ceil() {
    return this.x = Math.ceil(this.x), this.y = Math.ceil(this.y), this.z = Math.ceil(this.z), this.w = Math.ceil(this.w), this;
  }
  round() {
    return this.x = Math.round(this.x), this.y = Math.round(this.y), this.z = Math.round(this.z), this.w = Math.round(this.w), this;
  }
  roundToZero() {
    return this.x = Math.trunc(this.x), this.y = Math.trunc(this.y), this.z = Math.trunc(this.z), this.w = Math.trunc(this.w), this;
  }
  negate() {
    return this.x = -this.x, this.y = -this.y, this.z = -this.z, this.w = -this.w, this;
  }
  dot(t2) {
    return this.x * t2.x + this.y * t2.y + this.z * t2.z + this.w * t2.w;
  }
  lengthSq() {
    return this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w;
  }
  length() {
    return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w);
  }
  manhattanLength() {
    return Math.abs(this.x) + Math.abs(this.y) + Math.abs(this.z) + Math.abs(this.w);
  }
  normalize() {
    return this.divideScalar(this.length() || 1);
  }
  setLength(t2) {
    return this.normalize().multiplyScalar(t2);
  }
  lerp(t2, e2) {
    return this.x += (t2.x - this.x) * e2, this.y += (t2.y - this.y) * e2, this.z += (t2.z - this.z) * e2, this.w += (t2.w - this.w) * e2, this;
  }
  lerpVectors(t2, e2, i2) {
    return this.x = t2.x + (e2.x - t2.x) * i2, this.y = t2.y + (e2.y - t2.y) * i2, this.z = t2.z + (e2.z - t2.z) * i2, this.w = t2.w + (e2.w - t2.w) * i2, this;
  }
  equals(t2) {
    return t2.x === this.x && t2.y === this.y && t2.z === this.z && t2.w === this.w;
  }
  fromArray(t2, e2 = 0) {
    return this.x = t2[e2], this.y = t2[e2 + 1], this.z = t2[e2 + 2], this.w = t2[e2 + 3], this;
  }
  toArray(t2 = [], e2 = 0) {
    return t2[e2] = this.x, t2[e2 + 1] = this.y, t2[e2 + 2] = this.z, t2[e2 + 3] = this.w, t2;
  }
  fromBufferAttribute(t2, e2) {
    return this.x = t2.getX(e2), this.y = t2.getY(e2), this.z = t2.getZ(e2), this.w = t2.getW(e2), this;
  }
  random() {
    return this.x = Math.random(), this.y = Math.random(), this.z = Math.random(), this.w = Math.random(), this;
  }
  *[Symbol.iterator]() {
    yield this.x, yield this.y, yield this.z, yield this.w;
  }
};
var Ds = class extends os {
  constructor(t2 = 1, e2 = 1, i2 = {}) {
    super(), i2 = Object.assign({ generateMipmaps: false, internalFormat: null, minFilter: wt, depthBuffer: true, stencilBuffer: false, resolveDepthBuffer: true, resolveStencilBuffer: true, depthTexture: null, samples: 0, count: 1, depth: 1, multiview: false }, i2), this.isRenderTarget = true, this.width = t2, this.height = e2, this.depth = i2.depth, this.scissor = new js(0, 0, t2, e2), this.scissorTest = false, this.viewport = new js(0, 0, t2, e2);
    const s2 = { width: t2, height: e2, depth: i2.depth }, r2 = new Es(s2);
    this.textures = [];
    const n2 = i2.count;
    for (let t3 = 0; t3 < n2; t3++) this.textures[t3] = r2.clone(), this.textures[t3].isRenderTargetTexture = true, this.textures[t3].renderTarget = this;
    this._setTextureOptions(i2), this.depthBuffer = i2.depthBuffer, this.stencilBuffer = i2.stencilBuffer, this.resolveDepthBuffer = i2.resolveDepthBuffer, this.resolveStencilBuffer = i2.resolveStencilBuffer, this._depthTexture = null, this.depthTexture = i2.depthTexture, this.samples = i2.samples, this.multiview = i2.multiview;
  }
  _setTextureOptions(t2 = {}) {
    const e2 = { minFilter: wt, generateMipmaps: false, flipY: false, internalFormat: null };
    void 0 !== t2.mapping && (e2.mapping = t2.mapping), void 0 !== t2.wrapS && (e2.wrapS = t2.wrapS), void 0 !== t2.wrapT && (e2.wrapT = t2.wrapT), void 0 !== t2.wrapR && (e2.wrapR = t2.wrapR), void 0 !== t2.magFilter && (e2.magFilter = t2.magFilter), void 0 !== t2.minFilter && (e2.minFilter = t2.minFilter), void 0 !== t2.format && (e2.format = t2.format), void 0 !== t2.type && (e2.type = t2.type), void 0 !== t2.anisotropy && (e2.anisotropy = t2.anisotropy), void 0 !== t2.colorSpace && (e2.colorSpace = t2.colorSpace), void 0 !== t2.flipY && (e2.flipY = t2.flipY), void 0 !== t2.generateMipmaps && (e2.generateMipmaps = t2.generateMipmaps), void 0 !== t2.internalFormat && (e2.internalFormat = t2.internalFormat);
    for (let t3 = 0; t3 < this.textures.length; t3++) {
      this.textures[t3].setValues(e2);
    }
  }
  get texture() {
    return this.textures[0];
  }
  set texture(t2) {
    this.textures[0] = t2;
  }
  set depthTexture(t2) {
    null !== this._depthTexture && (this._depthTexture.renderTarget = null), null !== t2 && (t2.renderTarget = this), this._depthTexture = t2;
  }
  get depthTexture() {
    return this._depthTexture;
  }
  setSize(t2, e2, i2 = 1) {
    if (this.width !== t2 || this.height !== e2 || this.depth !== i2) {
      this.width = t2, this.height = e2, this.depth = i2;
      for (let s2 = 0, r2 = this.textures.length; s2 < r2; s2++) this.textures[s2].image.width = t2, this.textures[s2].image.height = e2, this.textures[s2].image.depth = i2, true !== this.textures[s2].isData3DTexture && (this.textures[s2].isArrayTexture = this.textures[s2].image.depth > 1);
      this.dispose();
    }
    this.viewport.set(0, 0, t2, e2), this.scissor.set(0, 0, t2, e2);
  }
  clone() {
    return new this.constructor().copy(this);
  }
  copy(t2) {
    this.width = t2.width, this.height = t2.height, this.depth = t2.depth, this.scissor.copy(t2.scissor), this.scissorTest = t2.scissorTest, this.viewport.copy(t2.viewport), this.textures.length = 0;
    for (let e2 = 0, i2 = t2.textures.length; e2 < i2; e2++) {
      this.textures[e2] = t2.textures[e2].clone(), this.textures[e2].isRenderTargetTexture = true, this.textures[e2].renderTarget = this;
      const i3 = Object.assign({}, t2.textures[e2].image);
      this.textures[e2].source = new Ns(i3);
    }
    return this.depthBuffer = t2.depthBuffer, this.stencilBuffer = t2.stencilBuffer, this.resolveDepthBuffer = t2.resolveDepthBuffer, this.resolveStencilBuffer = t2.resolveStencilBuffer, null !== t2.depthTexture && (this.depthTexture = t2.depthTexture.clone()), this.samples = t2.samples, this;
  }
  dispose() {
    this.dispatchEvent({ type: "dispose" });
  }
};
var Us = class extends Ds {
  constructor(t2 = 1, e2 = 1, i2 = {}) {
    super(t2, e2, i2), this.isWebGLRenderTarget = true;
  }
};
var Ws = class extends Es {
  constructor(t2 = null, e2 = 1, i2 = 1, s2 = 1) {
    super(null), this.isDataArrayTexture = true, this.image = { data: t2, width: e2, height: i2, depth: s2 }, this.magFilter = gt, this.minFilter = gt, this.wrapR = mt, this.generateMipmaps = false, this.flipY = false, this.unpackAlignment = 1, this.layerUpdates = /* @__PURE__ */ new Set();
  }
  addLayerUpdate(t2) {
    this.layerUpdates.add(t2);
  }
  clearLayerUpdates() {
    this.layerUpdates.clear();
  }
};
var Js = class extends Es {
  constructor(t2 = null, e2 = 1, i2 = 1, s2 = 1) {
    super(null), this.isData3DTexture = true, this.image = { data: t2, width: e2, height: i2, depth: s2 }, this.magFilter = gt, this.minFilter = gt, this.wrapR = mt, this.generateMipmaps = false, this.flipY = false, this.unpackAlignment = 1;
  }
};
var Ys = class {
  constructor(t2 = new ws(1 / 0, 1 / 0, 1 / 0), e2 = new ws(-1 / 0, -1 / 0, -1 / 0)) {
    this.isBox3 = true, this.min = t2, this.max = e2;
  }
  set(t2, e2) {
    return this.min.copy(t2), this.max.copy(e2), this;
  }
  setFromArray(t2) {
    this.makeEmpty();
    for (let e2 = 0, i2 = t2.length; e2 < i2; e2 += 3) this.expandByPoint(Hs.fromArray(t2, e2));
    return this;
  }
  setFromBufferAttribute(t2) {
    this.makeEmpty();
    for (let e2 = 0, i2 = t2.count; e2 < i2; e2++) this.expandByPoint(Hs.fromBufferAttribute(t2, e2));
    return this;
  }
  setFromPoints(t2) {
    this.makeEmpty();
    for (let e2 = 0, i2 = t2.length; e2 < i2; e2++) this.expandByPoint(t2[e2]);
    return this;
  }
  setFromCenterAndSize(t2, e2) {
    const i2 = Hs.copy(e2).multiplyScalar(0.5);
    return this.min.copy(t2).sub(i2), this.max.copy(t2).add(i2), this;
  }
  setFromObject(t2, e2 = false) {
    return this.makeEmpty(), this.expandByObject(t2, e2);
  }
  clone() {
    return new this.constructor().copy(this);
  }
  copy(t2) {
    return this.min.copy(t2.min), this.max.copy(t2.max), this;
  }
  makeEmpty() {
    return this.min.x = this.min.y = this.min.z = 1 / 0, this.max.x = this.max.y = this.max.z = -1 / 0, this;
  }
  isEmpty() {
    return this.max.x < this.min.x || this.max.y < this.min.y || this.max.z < this.min.z;
  }
  getCenter(t2) {
    return this.isEmpty() ? t2.set(0, 0, 0) : t2.addVectors(this.min, this.max).multiplyScalar(0.5);
  }
  getSize(t2) {
    return this.isEmpty() ? t2.set(0, 0, 0) : t2.subVectors(this.max, this.min);
  }
  expandByPoint(t2) {
    return this.min.min(t2), this.max.max(t2), this;
  }
  expandByVector(t2) {
    return this.min.sub(t2), this.max.add(t2), this;
  }
  expandByScalar(t2) {
    return this.min.addScalar(-t2), this.max.addScalar(t2), this;
  }
  expandByObject(t2, e2 = false) {
    t2.updateWorldMatrix(false, false);
    const i2 = t2.geometry;
    if (void 0 !== i2) {
      const s3 = i2.getAttribute("position");
      if (true === e2 && void 0 !== s3 && true !== t2.isInstancedMesh) for (let e3 = 0, i3 = s3.count; e3 < i3; e3++) true === t2.isMesh ? t2.getVertexPosition(e3, Hs) : Hs.fromBufferAttribute(s3, e3), Hs.applyMatrix4(t2.matrixWorld), this.expandByPoint(Hs);
      else void 0 !== t2.boundingBox ? (null === t2.boundingBox && t2.computeBoundingBox(), Gs.copy(t2.boundingBox)) : (null === i2.boundingBox && i2.computeBoundingBox(), Gs.copy(i2.boundingBox)), Gs.applyMatrix4(t2.matrixWorld), this.union(Gs);
    }
    const s2 = t2.children;
    for (let t3 = 0, i3 = s2.length; t3 < i3; t3++) this.expandByObject(s2[t3], e2);
    return this;
  }
  containsPoint(t2) {
    return t2.x >= this.min.x && t2.x <= this.max.x && t2.y >= this.min.y && t2.y <= this.max.y && t2.z >= this.min.z && t2.z <= this.max.z;
  }
  containsBox(t2) {
    return this.min.x <= t2.min.x && t2.max.x <= this.max.x && this.min.y <= t2.min.y && t2.max.y <= this.max.y && this.min.z <= t2.min.z && t2.max.z <= this.max.z;
  }
  getParameter(t2, e2) {
    return e2.set((t2.x - this.min.x) / (this.max.x - this.min.x), (t2.y - this.min.y) / (this.max.y - this.min.y), (t2.z - this.min.z) / (this.max.z - this.min.z));
  }
  intersectsBox(t2) {
    return t2.max.x >= this.min.x && t2.min.x <= this.max.x && t2.max.y >= this.min.y && t2.min.y <= this.max.y && t2.max.z >= this.min.z && t2.min.z <= this.max.z;
  }
  intersectsSphere(t2) {
    return this.clampPoint(t2.center, Hs), Hs.distanceToSquared(t2.center) <= t2.radius * t2.radius;
  }
  intersectsPlane(t2) {
    let e2, i2;
    return t2.normal.x > 0 ? (e2 = t2.normal.x * this.min.x, i2 = t2.normal.x * this.max.x) : (e2 = t2.normal.x * this.max.x, i2 = t2.normal.x * this.min.x), t2.normal.y > 0 ? (e2 += t2.normal.y * this.min.y, i2 += t2.normal.y * this.max.y) : (e2 += t2.normal.y * this.max.y, i2 += t2.normal.y * this.min.y), t2.normal.z > 0 ? (e2 += t2.normal.z * this.min.z, i2 += t2.normal.z * this.max.z) : (e2 += t2.normal.z * this.max.z, i2 += t2.normal.z * this.min.z), e2 <= -t2.constant && i2 >= -t2.constant;
  }
  intersectsTriangle(t2) {
    if (this.isEmpty()) return false;
    this.getCenter(sr), rr.subVectors(this.max, sr), $s.subVectors(t2.a, sr), Qs.subVectors(t2.b, sr), Ks.subVectors(t2.c, sr), tr.subVectors(Qs, $s), er.subVectors(Ks, Qs), ir.subVectors($s, Ks);
    let e2 = [0, -tr.z, tr.y, 0, -er.z, er.y, 0, -ir.z, ir.y, tr.z, 0, -tr.x, er.z, 0, -er.x, ir.z, 0, -ir.x, -tr.y, tr.x, 0, -er.y, er.x, 0, -ir.y, ir.x, 0];
    return !!or(e2, $s, Qs, Ks, rr) && (e2 = [1, 0, 0, 0, 1, 0, 0, 0, 1], !!or(e2, $s, Qs, Ks, rr) && (nr.crossVectors(tr, er), e2 = [nr.x, nr.y, nr.z], or(e2, $s, Qs, Ks, rr)));
  }
  clampPoint(t2, e2) {
    return e2.copy(t2).clamp(this.min, this.max);
  }
  distanceToPoint(t2) {
    return this.clampPoint(t2, Hs).distanceTo(t2);
  }
  getBoundingSphere(t2) {
    return this.isEmpty() ? t2.makeEmpty() : (this.getCenter(t2.center), t2.radius = 0.5 * this.getSize(Hs).length()), t2;
  }
  intersect(t2) {
    return this.min.max(t2.min), this.max.min(t2.max), this.isEmpty() && this.makeEmpty(), this;
  }
  union(t2) {
    return this.min.min(t2.min), this.max.max(t2.max), this;
  }
  applyMatrix4(t2) {
    return this.isEmpty() || (Zs[0].set(this.min.x, this.min.y, this.min.z).applyMatrix4(t2), Zs[1].set(this.min.x, this.min.y, this.max.z).applyMatrix4(t2), Zs[2].set(this.min.x, this.max.y, this.min.z).applyMatrix4(t2), Zs[3].set(this.min.x, this.max.y, this.max.z).applyMatrix4(t2), Zs[4].set(this.max.x, this.min.y, this.min.z).applyMatrix4(t2), Zs[5].set(this.max.x, this.min.y, this.max.z).applyMatrix4(t2), Zs[6].set(this.max.x, this.max.y, this.min.z).applyMatrix4(t2), Zs[7].set(this.max.x, this.max.y, this.max.z).applyMatrix4(t2), this.setFromPoints(Zs)), this;
  }
  translate(t2) {
    return this.min.add(t2), this.max.add(t2), this;
  }
  equals(t2) {
    return t2.min.equals(this.min) && t2.max.equals(this.max);
  }
  toJSON() {
    return { min: this.min.toArray(), max: this.max.toArray() };
  }
  fromJSON(t2) {
    return this.min.fromArray(t2.min), this.max.fromArray(t2.max), this;
  }
};
var Zs = [new ws(), new ws(), new ws(), new ws(), new ws(), new ws(), new ws(), new ws()];
var Hs = new ws();
var Gs = new Ys();
var $s = new ws();
var Qs = new ws();
var Ks = new ws();
var tr = new ws();
var er = new ws();
var ir = new ws();
var sr = new ws();
var rr = new ws();
var nr = new ws();
var ar = new ws();
function or(t2, e2, i2, s2, r2) {
  for (let n2 = 0, a2 = t2.length - 3; n2 <= a2; n2 += 3) {
    ar.fromArray(t2, n2);
    const a3 = r2.x * Math.abs(ar.x) + r2.y * Math.abs(ar.y) + r2.z * Math.abs(ar.z), o2 = e2.dot(ar), h2 = i2.dot(ar), l2 = s2.dot(ar);
    if (Math.max(-Math.max(o2, h2, l2), Math.min(o2, h2, l2)) > a3) return false;
  }
  return true;
}
var hr = new Ys();
var lr = new ws();
var cr = new ws();
var ur = class {
  constructor(t2 = new ws(), e2 = -1) {
    this.isSphere = true, this.center = t2, this.radius = e2;
  }
  set(t2, e2) {
    return this.center.copy(t2), this.radius = e2, this;
  }
  setFromPoints(t2, e2) {
    const i2 = this.center;
    void 0 !== e2 ? i2.copy(e2) : hr.setFromPoints(t2).getCenter(i2);
    let s2 = 0;
    for (let e3 = 0, r2 = t2.length; e3 < r2; e3++) s2 = Math.max(s2, i2.distanceToSquared(t2[e3]));
    return this.radius = Math.sqrt(s2), this;
  }
  copy(t2) {
    return this.center.copy(t2.center), this.radius = t2.radius, this;
  }
  isEmpty() {
    return this.radius < 0;
  }
  makeEmpty() {
    return this.center.set(0, 0, 0), this.radius = -1, this;
  }
  containsPoint(t2) {
    return t2.distanceToSquared(this.center) <= this.radius * this.radius;
  }
  distanceToPoint(t2) {
    return t2.distanceTo(this.center) - this.radius;
  }
  intersectsSphere(t2) {
    const e2 = this.radius + t2.radius;
    return t2.center.distanceToSquared(this.center) <= e2 * e2;
  }
  intersectsBox(t2) {
    return t2.intersectsSphere(this);
  }
  intersectsPlane(t2) {
    return Math.abs(t2.distanceToPoint(this.center)) <= this.radius;
  }
  clampPoint(t2, e2) {
    const i2 = this.center.distanceToSquared(t2);
    return e2.copy(t2), i2 > this.radius * this.radius && (e2.sub(this.center).normalize(), e2.multiplyScalar(this.radius).add(this.center)), e2;
  }
  getBoundingBox(t2) {
    return this.isEmpty() ? (t2.makeEmpty(), t2) : (t2.set(this.center, this.center), t2.expandByScalar(this.radius), t2);
  }
  applyMatrix4(t2) {
    return this.center.applyMatrix4(t2), this.radius = this.radius * t2.getMaxScaleOnAxis(), this;
  }
  translate(t2) {
    return this.center.add(t2), this;
  }
  expandByPoint(t2) {
    if (this.isEmpty()) return this.center.copy(t2), this.radius = 0, this;
    lr.subVectors(t2, this.center);
    const e2 = lr.lengthSq();
    if (e2 > this.radius * this.radius) {
      const t3 = Math.sqrt(e2), i2 = 0.5 * (t3 - this.radius);
      this.center.addScaledVector(lr, i2 / t3), this.radius += i2;
    }
    return this;
  }
  union(t2) {
    return t2.isEmpty() ? this : this.isEmpty() ? (this.copy(t2), this) : (true === this.center.equals(t2.center) ? this.radius = Math.max(this.radius, t2.radius) : (cr.subVectors(t2.center, this.center).setLength(t2.radius), this.expandByPoint(lr.copy(t2.center).add(cr)), this.expandByPoint(lr.copy(t2.center).sub(cr))), this);
  }
  equals(t2) {
    return t2.center.equals(this.center) && t2.radius === this.radius;
  }
  clone() {
    return new this.constructor().copy(this);
  }
  toJSON() {
    return { radius: this.radius, center: this.center.toArray() };
  }
  fromJSON(t2) {
    return this.radius = t2.radius, this.center.fromArray(t2.center), this;
  }
};
var dr = new ws();
var pr = new ws();
var mr = new ws();
var yr = new ws();
var gr = new ws();
var fr = new ws();
var xr = new ws();
var br = class {
  constructor(t2 = new ws(), e2 = new ws(0, 0, -1)) {
    this.origin = t2, this.direction = e2;
  }
  set(t2, e2) {
    return this.origin.copy(t2), this.direction.copy(e2), this;
  }
  copy(t2) {
    return this.origin.copy(t2.origin), this.direction.copy(t2.direction), this;
  }
  at(t2, e2) {
    return e2.copy(this.origin).addScaledVector(this.direction, t2);
  }
  lookAt(t2) {
    return this.direction.copy(t2).sub(this.origin).normalize(), this;
  }
  recast(t2) {
    return this.origin.copy(this.at(t2, dr)), this;
  }
  closestPointToPoint(t2, e2) {
    e2.subVectors(t2, this.origin);
    const i2 = e2.dot(this.direction);
    return i2 < 0 ? e2.copy(this.origin) : e2.copy(this.origin).addScaledVector(this.direction, i2);
  }
  distanceToPoint(t2) {
    return Math.sqrt(this.distanceSqToPoint(t2));
  }
  distanceSqToPoint(t2) {
    const e2 = dr.subVectors(t2, this.origin).dot(this.direction);
    return e2 < 0 ? this.origin.distanceToSquared(t2) : (dr.copy(this.origin).addScaledVector(this.direction, e2), dr.distanceToSquared(t2));
  }
  distanceSqToSegment(t2, e2, i2, s2) {
    pr.copy(t2).add(e2).multiplyScalar(0.5), mr.copy(e2).sub(t2).normalize(), yr.copy(this.origin).sub(pr);
    const r2 = 0.5 * t2.distanceTo(e2), n2 = -this.direction.dot(mr), a2 = yr.dot(this.direction), o2 = -yr.dot(mr), h2 = yr.lengthSq(), l2 = Math.abs(1 - n2 * n2);
    let c2, u2, d2, p2;
    if (l2 > 0) if (c2 = n2 * o2 - a2, u2 = n2 * a2 - o2, p2 = r2 * l2, c2 >= 0) if (u2 >= -p2) if (u2 <= p2) {
      const t3 = 1 / l2;
      c2 *= t3, u2 *= t3, d2 = c2 * (c2 + n2 * u2 + 2 * a2) + u2 * (n2 * c2 + u2 + 2 * o2) + h2;
    } else u2 = r2, c2 = Math.max(0, -(n2 * u2 + a2)), d2 = -c2 * c2 + u2 * (u2 + 2 * o2) + h2;
    else u2 = -r2, c2 = Math.max(0, -(n2 * u2 + a2)), d2 = -c2 * c2 + u2 * (u2 + 2 * o2) + h2;
    else u2 <= -p2 ? (c2 = Math.max(0, -(-n2 * r2 + a2)), u2 = c2 > 0 ? -r2 : Math.min(Math.max(-r2, -o2), r2), d2 = -c2 * c2 + u2 * (u2 + 2 * o2) + h2) : u2 <= p2 ? (c2 = 0, u2 = Math.min(Math.max(-r2, -o2), r2), d2 = u2 * (u2 + 2 * o2) + h2) : (c2 = Math.max(0, -(n2 * r2 + a2)), u2 = c2 > 0 ? r2 : Math.min(Math.max(-r2, -o2), r2), d2 = -c2 * c2 + u2 * (u2 + 2 * o2) + h2);
    else u2 = n2 > 0 ? -r2 : r2, c2 = Math.max(0, -(n2 * u2 + a2)), d2 = -c2 * c2 + u2 * (u2 + 2 * o2) + h2;
    return i2 && i2.copy(this.origin).addScaledVector(this.direction, c2), s2 && s2.copy(pr).addScaledVector(mr, u2), d2;
  }
  intersectSphere(t2, e2) {
    dr.subVectors(t2.center, this.origin);
    const i2 = dr.dot(this.direction), s2 = dr.dot(dr) - i2 * i2, r2 = t2.radius * t2.radius;
    if (s2 > r2) return null;
    const n2 = Math.sqrt(r2 - s2), a2 = i2 - n2, o2 = i2 + n2;
    return o2 < 0 ? null : a2 < 0 ? this.at(o2, e2) : this.at(a2, e2);
  }
  intersectsSphere(t2) {
    return !(t2.radius < 0) && this.distanceSqToPoint(t2.center) <= t2.radius * t2.radius;
  }
  distanceToPlane(t2) {
    const e2 = t2.normal.dot(this.direction);
    if (0 === e2) return 0 === t2.distanceToPoint(this.origin) ? 0 : null;
    const i2 = -(this.origin.dot(t2.normal) + t2.constant) / e2;
    return i2 >= 0 ? i2 : null;
  }
  intersectPlane(t2, e2) {
    const i2 = this.distanceToPlane(t2);
    return null === i2 ? null : this.at(i2, e2);
  }
  intersectsPlane(t2) {
    const e2 = t2.distanceToPoint(this.origin);
    if (0 === e2) return true;
    return t2.normal.dot(this.direction) * e2 < 0;
  }
  intersectBox(t2, e2) {
    let i2, s2, r2, n2, a2, o2;
    const h2 = 1 / this.direction.x, l2 = 1 / this.direction.y, c2 = 1 / this.direction.z, u2 = this.origin;
    return h2 >= 0 ? (i2 = (t2.min.x - u2.x) * h2, s2 = (t2.max.x - u2.x) * h2) : (i2 = (t2.max.x - u2.x) * h2, s2 = (t2.min.x - u2.x) * h2), l2 >= 0 ? (r2 = (t2.min.y - u2.y) * l2, n2 = (t2.max.y - u2.y) * l2) : (r2 = (t2.max.y - u2.y) * l2, n2 = (t2.min.y - u2.y) * l2), i2 > n2 || r2 > s2 ? null : ((r2 > i2 || isNaN(i2)) && (i2 = r2), (n2 < s2 || isNaN(s2)) && (s2 = n2), c2 >= 0 ? (a2 = (t2.min.z - u2.z) * c2, o2 = (t2.max.z - u2.z) * c2) : (a2 = (t2.max.z - u2.z) * c2, o2 = (t2.min.z - u2.z) * c2), i2 > o2 || a2 > s2 ? null : ((a2 > i2 || i2 != i2) && (i2 = a2), (o2 < s2 || s2 != s2) && (s2 = o2), s2 < 0 ? null : this.at(i2 >= 0 ? i2 : s2, e2)));
  }
  intersectsBox(t2) {
    return null !== this.intersectBox(t2, dr);
  }
  intersectTriangle(t2, e2, i2, s2, r2) {
    gr.subVectors(e2, t2), fr.subVectors(i2, t2), xr.crossVectors(gr, fr);
    let n2, a2 = this.direction.dot(xr);
    if (a2 > 0) {
      if (s2) return null;
      n2 = 1;
    } else {
      if (!(a2 < 0)) return null;
      n2 = -1, a2 = -a2;
    }
    yr.subVectors(this.origin, t2);
    const o2 = n2 * this.direction.dot(fr.crossVectors(yr, fr));
    if (o2 < 0) return null;
    const h2 = n2 * this.direction.dot(gr.cross(yr));
    if (h2 < 0) return null;
    if (o2 + h2 > a2) return null;
    const l2 = -n2 * yr.dot(xr);
    return l2 < 0 ? null : this.at(l2 / a2, r2);
  }
  applyMatrix4(t2) {
    return this.origin.applyMatrix4(t2), this.direction.transformDirection(t2), this;
  }
  equals(t2) {
    return t2.origin.equals(this.origin) && t2.direction.equals(this.direction);
  }
  clone() {
    return new this.constructor().copy(this);
  }
};
var vr = class _vr {
  constructor(t2, e2, i2, s2, r2, n2, a2, o2, h2, l2, c2, u2, d2, p2, m2, y2) {
    _vr.prototype.isMatrix4 = true, this.elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], void 0 !== t2 && this.set(t2, e2, i2, s2, r2, n2, a2, o2, h2, l2, c2, u2, d2, p2, m2, y2);
  }
  set(t2, e2, i2, s2, r2, n2, a2, o2, h2, l2, c2, u2, d2, p2, m2, y2) {
    const g2 = this.elements;
    return g2[0] = t2, g2[4] = e2, g2[8] = i2, g2[12] = s2, g2[1] = r2, g2[5] = n2, g2[9] = a2, g2[13] = o2, g2[2] = h2, g2[6] = l2, g2[10] = c2, g2[14] = u2, g2[3] = d2, g2[7] = p2, g2[11] = m2, g2[15] = y2, this;
  }
  identity() {
    return this.set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1), this;
  }
  clone() {
    return new _vr().fromArray(this.elements);
  }
  copy(t2) {
    const e2 = this.elements, i2 = t2.elements;
    return e2[0] = i2[0], e2[1] = i2[1], e2[2] = i2[2], e2[3] = i2[3], e2[4] = i2[4], e2[5] = i2[5], e2[6] = i2[6], e2[7] = i2[7], e2[8] = i2[8], e2[9] = i2[9], e2[10] = i2[10], e2[11] = i2[11], e2[12] = i2[12], e2[13] = i2[13], e2[14] = i2[14], e2[15] = i2[15], this;
  }
  copyPosition(t2) {
    const e2 = this.elements, i2 = t2.elements;
    return e2[12] = i2[12], e2[13] = i2[13], e2[14] = i2[14], this;
  }
  setFromMatrix3(t2) {
    const e2 = t2.elements;
    return this.set(e2[0], e2[3], e2[6], 0, e2[1], e2[4], e2[7], 0, e2[2], e2[5], e2[8], 0, 0, 0, 0, 1), this;
  }
  extractBasis(t2, e2, i2) {
    return 0 === this.determinant() ? (t2.set(1, 0, 0), e2.set(0, 1, 0), i2.set(0, 0, 1), this) : (t2.setFromMatrixColumn(this, 0), e2.setFromMatrixColumn(this, 1), i2.setFromMatrixColumn(this, 2), this);
  }
  makeBasis(t2, e2, i2) {
    return this.set(t2.x, e2.x, i2.x, 0, t2.y, e2.y, i2.y, 0, t2.z, e2.z, i2.z, 0, 0, 0, 0, 1), this;
  }
  extractRotation(t2) {
    if (0 === t2.determinant()) return this.identity();
    const e2 = this.elements, i2 = t2.elements, s2 = 1 / wr.setFromMatrixColumn(t2, 0).length(), r2 = 1 / wr.setFromMatrixColumn(t2, 1).length(), n2 = 1 / wr.setFromMatrixColumn(t2, 2).length();
    return e2[0] = i2[0] * s2, e2[1] = i2[1] * s2, e2[2] = i2[2] * s2, e2[3] = 0, e2[4] = i2[4] * r2, e2[5] = i2[5] * r2, e2[6] = i2[6] * r2, e2[7] = 0, e2[8] = i2[8] * n2, e2[9] = i2[9] * n2, e2[10] = i2[10] * n2, e2[11] = 0, e2[12] = 0, e2[13] = 0, e2[14] = 0, e2[15] = 1, this;
  }
  makeRotationFromEuler(t2) {
    const e2 = this.elements, i2 = t2.x, s2 = t2.y, r2 = t2.z, n2 = Math.cos(i2), a2 = Math.sin(i2), o2 = Math.cos(s2), h2 = Math.sin(s2), l2 = Math.cos(r2), c2 = Math.sin(r2);
    if ("XYZ" === t2.order) {
      const t3 = n2 * l2, i3 = n2 * c2, s3 = a2 * l2, r3 = a2 * c2;
      e2[0] = o2 * l2, e2[4] = -o2 * c2, e2[8] = h2, e2[1] = i3 + s3 * h2, e2[5] = t3 - r3 * h2, e2[9] = -a2 * o2, e2[2] = r3 - t3 * h2, e2[6] = s3 + i3 * h2, e2[10] = n2 * o2;
    } else if ("YXZ" === t2.order) {
      const t3 = o2 * l2, i3 = o2 * c2, s3 = h2 * l2, r3 = h2 * c2;
      e2[0] = t3 + r3 * a2, e2[4] = s3 * a2 - i3, e2[8] = n2 * h2, e2[1] = n2 * c2, e2[5] = n2 * l2, e2[9] = -a2, e2[2] = i3 * a2 - s3, e2[6] = r3 + t3 * a2, e2[10] = n2 * o2;
    } else if ("ZXY" === t2.order) {
      const t3 = o2 * l2, i3 = o2 * c2, s3 = h2 * l2, r3 = h2 * c2;
      e2[0] = t3 - r3 * a2, e2[4] = -n2 * c2, e2[8] = s3 + i3 * a2, e2[1] = i3 + s3 * a2, e2[5] = n2 * l2, e2[9] = r3 - t3 * a2, e2[2] = -n2 * h2, e2[6] = a2, e2[10] = n2 * o2;
    } else if ("ZYX" === t2.order) {
      const t3 = n2 * l2, i3 = n2 * c2, s3 = a2 * l2, r3 = a2 * c2;
      e2[0] = o2 * l2, e2[4] = s3 * h2 - i3, e2[8] = t3 * h2 + r3, e2[1] = o2 * c2, e2[5] = r3 * h2 + t3, e2[9] = i3 * h2 - s3, e2[2] = -h2, e2[6] = a2 * o2, e2[10] = n2 * o2;
    } else if ("YZX" === t2.order) {
      const t3 = n2 * o2, i3 = n2 * h2, s3 = a2 * o2, r3 = a2 * h2;
      e2[0] = o2 * l2, e2[4] = r3 - t3 * c2, e2[8] = s3 * c2 + i3, e2[1] = c2, e2[5] = n2 * l2, e2[9] = -a2 * l2, e2[2] = -h2 * l2, e2[6] = i3 * c2 + s3, e2[10] = t3 - r3 * c2;
    } else if ("XZY" === t2.order) {
      const t3 = n2 * o2, i3 = n2 * h2, s3 = a2 * o2, r3 = a2 * h2;
      e2[0] = o2 * l2, e2[4] = -c2, e2[8] = h2 * l2, e2[1] = t3 * c2 + r3, e2[5] = n2 * l2, e2[9] = i3 * c2 - s3, e2[2] = s3 * c2 - i3, e2[6] = a2 * l2, e2[10] = r3 * c2 + t3;
    }
    return e2[3] = 0, e2[7] = 0, e2[11] = 0, e2[12] = 0, e2[13] = 0, e2[14] = 0, e2[15] = 1, this;
  }
  makeRotationFromQuaternion(t2) {
    return this.compose(Sr, t2, _r);
  }
  lookAt(t2, e2, i2) {
    const s2 = this.elements;
    return zr.subVectors(t2, e2), 0 === zr.lengthSq() && (zr.z = 1), zr.normalize(), Ar.crossVectors(i2, zr), 0 === Ar.lengthSq() && (1 === Math.abs(i2.z) ? zr.x += 1e-4 : zr.z += 1e-4, zr.normalize(), Ar.crossVectors(i2, zr)), Ar.normalize(), Tr.crossVectors(zr, Ar), s2[0] = Ar.x, s2[4] = Tr.x, s2[8] = zr.x, s2[1] = Ar.y, s2[5] = Tr.y, s2[9] = zr.y, s2[2] = Ar.z, s2[6] = Tr.z, s2[10] = zr.z, this;
  }
  multiply(t2) {
    return this.multiplyMatrices(this, t2);
  }
  premultiply(t2) {
    return this.multiplyMatrices(t2, this);
  }
  multiplyMatrices(t2, e2) {
    const i2 = t2.elements, s2 = e2.elements, r2 = this.elements, n2 = i2[0], a2 = i2[4], o2 = i2[8], h2 = i2[12], l2 = i2[1], c2 = i2[5], u2 = i2[9], d2 = i2[13], p2 = i2[2], m2 = i2[6], y2 = i2[10], g2 = i2[14], f2 = i2[3], x2 = i2[7], b2 = i2[11], v2 = i2[15], w2 = s2[0], M2 = s2[4], S2 = s2[8], _2 = s2[12], A2 = s2[1], T2 = s2[5], z2 = s2[9], C2 = s2[13], I2 = s2[2], B2 = s2[6], k2 = s2[10], O2 = s2[14], P2 = s2[3], R2 = s2[7], N2 = s2[11], V2 = s2[15];
    return r2[0] = n2 * w2 + a2 * A2 + o2 * I2 + h2 * P2, r2[4] = n2 * M2 + a2 * T2 + o2 * B2 + h2 * R2, r2[8] = n2 * S2 + a2 * z2 + o2 * k2 + h2 * N2, r2[12] = n2 * _2 + a2 * C2 + o2 * O2 + h2 * V2, r2[1] = l2 * w2 + c2 * A2 + u2 * I2 + d2 * P2, r2[5] = l2 * M2 + c2 * T2 + u2 * B2 + d2 * R2, r2[9] = l2 * S2 + c2 * z2 + u2 * k2 + d2 * N2, r2[13] = l2 * _2 + c2 * C2 + u2 * O2 + d2 * V2, r2[2] = p2 * w2 + m2 * A2 + y2 * I2 + g2 * P2, r2[6] = p2 * M2 + m2 * T2 + y2 * B2 + g2 * R2, r2[10] = p2 * S2 + m2 * z2 + y2 * k2 + g2 * N2, r2[14] = p2 * _2 + m2 * C2 + y2 * O2 + g2 * V2, r2[3] = f2 * w2 + x2 * A2 + b2 * I2 + v2 * P2, r2[7] = f2 * M2 + x2 * T2 + b2 * B2 + v2 * R2, r2[11] = f2 * S2 + x2 * z2 + b2 * k2 + v2 * N2, r2[15] = f2 * _2 + x2 * C2 + b2 * O2 + v2 * V2, this;
  }
  multiplyScalar(t2) {
    const e2 = this.elements;
    return e2[0] *= t2, e2[4] *= t2, e2[8] *= t2, e2[12] *= t2, e2[1] *= t2, e2[5] *= t2, e2[9] *= t2, e2[13] *= t2, e2[2] *= t2, e2[6] *= t2, e2[10] *= t2, e2[14] *= t2, e2[3] *= t2, e2[7] *= t2, e2[11] *= t2, e2[15] *= t2, this;
  }
  determinant() {
    const t2 = this.elements, e2 = t2[0], i2 = t2[4], s2 = t2[8], r2 = t2[12], n2 = t2[1], a2 = t2[5], o2 = t2[9], h2 = t2[13], l2 = t2[2], c2 = t2[6], u2 = t2[10], d2 = t2[14], p2 = t2[3], m2 = t2[7], y2 = t2[11], g2 = t2[15], f2 = o2 * d2 - h2 * u2, x2 = a2 * d2 - h2 * c2, b2 = a2 * u2 - o2 * c2, v2 = n2 * d2 - h2 * l2, w2 = n2 * u2 - o2 * l2, M2 = n2 * c2 - a2 * l2;
    return e2 * (m2 * f2 - y2 * x2 + g2 * b2) - i2 * (p2 * f2 - y2 * v2 + g2 * w2) + s2 * (p2 * x2 - m2 * v2 + g2 * M2) - r2 * (p2 * b2 - m2 * w2 + y2 * M2);
  }
  transpose() {
    const t2 = this.elements;
    let e2;
    return e2 = t2[1], t2[1] = t2[4], t2[4] = e2, e2 = t2[2], t2[2] = t2[8], t2[8] = e2, e2 = t2[6], t2[6] = t2[9], t2[9] = e2, e2 = t2[3], t2[3] = t2[12], t2[12] = e2, e2 = t2[7], t2[7] = t2[13], t2[13] = e2, e2 = t2[11], t2[11] = t2[14], t2[14] = e2, this;
  }
  setPosition(t2, e2, i2) {
    const s2 = this.elements;
    return t2.isVector3 ? (s2[12] = t2.x, s2[13] = t2.y, s2[14] = t2.z) : (s2[12] = t2, s2[13] = e2, s2[14] = i2), this;
  }
  invert() {
    const t2 = this.elements, e2 = t2[0], i2 = t2[1], s2 = t2[2], r2 = t2[3], n2 = t2[4], a2 = t2[5], o2 = t2[6], h2 = t2[7], l2 = t2[8], c2 = t2[9], u2 = t2[10], d2 = t2[11], p2 = t2[12], m2 = t2[13], y2 = t2[14], g2 = t2[15], f2 = c2 * y2 * h2 - m2 * u2 * h2 + m2 * o2 * d2 - a2 * y2 * d2 - c2 * o2 * g2 + a2 * u2 * g2, x2 = p2 * u2 * h2 - l2 * y2 * h2 - p2 * o2 * d2 + n2 * y2 * d2 + l2 * o2 * g2 - n2 * u2 * g2, b2 = l2 * m2 * h2 - p2 * c2 * h2 + p2 * a2 * d2 - n2 * m2 * d2 - l2 * a2 * g2 + n2 * c2 * g2, v2 = p2 * c2 * o2 - l2 * m2 * o2 - p2 * a2 * u2 + n2 * m2 * u2 + l2 * a2 * y2 - n2 * c2 * y2, w2 = e2 * f2 + i2 * x2 + s2 * b2 + r2 * v2;
    if (0 === w2) return this.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    const M2 = 1 / w2;
    return t2[0] = f2 * M2, t2[1] = (m2 * u2 * r2 - c2 * y2 * r2 - m2 * s2 * d2 + i2 * y2 * d2 + c2 * s2 * g2 - i2 * u2 * g2) * M2, t2[2] = (a2 * y2 * r2 - m2 * o2 * r2 + m2 * s2 * h2 - i2 * y2 * h2 - a2 * s2 * g2 + i2 * o2 * g2) * M2, t2[3] = (c2 * o2 * r2 - a2 * u2 * r2 - c2 * s2 * h2 + i2 * u2 * h2 + a2 * s2 * d2 - i2 * o2 * d2) * M2, t2[4] = x2 * M2, t2[5] = (l2 * y2 * r2 - p2 * u2 * r2 + p2 * s2 * d2 - e2 * y2 * d2 - l2 * s2 * g2 + e2 * u2 * g2) * M2, t2[6] = (p2 * o2 * r2 - n2 * y2 * r2 - p2 * s2 * h2 + e2 * y2 * h2 + n2 * s2 * g2 - e2 * o2 * g2) * M2, t2[7] = (n2 * u2 * r2 - l2 * o2 * r2 + l2 * s2 * h2 - e2 * u2 * h2 - n2 * s2 * d2 + e2 * o2 * d2) * M2, t2[8] = b2 * M2, t2[9] = (p2 * c2 * r2 - l2 * m2 * r2 - p2 * i2 * d2 + e2 * m2 * d2 + l2 * i2 * g2 - e2 * c2 * g2) * M2, t2[10] = (n2 * m2 * r2 - p2 * a2 * r2 + p2 * i2 * h2 - e2 * m2 * h2 - n2 * i2 * g2 + e2 * a2 * g2) * M2, t2[11] = (l2 * a2 * r2 - n2 * c2 * r2 - l2 * i2 * h2 + e2 * c2 * h2 + n2 * i2 * d2 - e2 * a2 * d2) * M2, t2[12] = v2 * M2, t2[13] = (l2 * m2 * s2 - p2 * c2 * s2 + p2 * i2 * u2 - e2 * m2 * u2 - l2 * i2 * y2 + e2 * c2 * y2) * M2, t2[14] = (p2 * a2 * s2 - n2 * m2 * s2 - p2 * i2 * o2 + e2 * m2 * o2 + n2 * i2 * y2 - e2 * a2 * y2) * M2, t2[15] = (n2 * c2 * s2 - l2 * a2 * s2 + l2 * i2 * o2 - e2 * c2 * o2 - n2 * i2 * u2 + e2 * a2 * u2) * M2, this;
  }
  scale(t2) {
    const e2 = this.elements, i2 = t2.x, s2 = t2.y, r2 = t2.z;
    return e2[0] *= i2, e2[4] *= s2, e2[8] *= r2, e2[1] *= i2, e2[5] *= s2, e2[9] *= r2, e2[2] *= i2, e2[6] *= s2, e2[10] *= r2, e2[3] *= i2, e2[7] *= s2, e2[11] *= r2, this;
  }
  getMaxScaleOnAxis() {
    const t2 = this.elements, e2 = t2[0] * t2[0] + t2[1] * t2[1] + t2[2] * t2[2], i2 = t2[4] * t2[4] + t2[5] * t2[5] + t2[6] * t2[6], s2 = t2[8] * t2[8] + t2[9] * t2[9] + t2[10] * t2[10];
    return Math.sqrt(Math.max(e2, i2, s2));
  }
  makeTranslation(t2, e2, i2) {
    return t2.isVector3 ? this.set(1, 0, 0, t2.x, 0, 1, 0, t2.y, 0, 0, 1, t2.z, 0, 0, 0, 1) : this.set(1, 0, 0, t2, 0, 1, 0, e2, 0, 0, 1, i2, 0, 0, 0, 1), this;
  }
  makeRotationX(t2) {
    const e2 = Math.cos(t2), i2 = Math.sin(t2);
    return this.set(1, 0, 0, 0, 0, e2, -i2, 0, 0, i2, e2, 0, 0, 0, 0, 1), this;
  }
  makeRotationY(t2) {
    const e2 = Math.cos(t2), i2 = Math.sin(t2);
    return this.set(e2, 0, i2, 0, 0, 1, 0, 0, -i2, 0, e2, 0, 0, 0, 0, 1), this;
  }
  makeRotationZ(t2) {
    const e2 = Math.cos(t2), i2 = Math.sin(t2);
    return this.set(e2, -i2, 0, 0, i2, e2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1), this;
  }
  makeRotationAxis(t2, e2) {
    const i2 = Math.cos(e2), s2 = Math.sin(e2), r2 = 1 - i2, n2 = t2.x, a2 = t2.y, o2 = t2.z, h2 = r2 * n2, l2 = r2 * a2;
    return this.set(h2 * n2 + i2, h2 * a2 - s2 * o2, h2 * o2 + s2 * a2, 0, h2 * a2 + s2 * o2, l2 * a2 + i2, l2 * o2 - s2 * n2, 0, h2 * o2 - s2 * a2, l2 * o2 + s2 * n2, r2 * o2 * o2 + i2, 0, 0, 0, 0, 1), this;
  }
  makeScale(t2, e2, i2) {
    return this.set(t2, 0, 0, 0, 0, e2, 0, 0, 0, 0, i2, 0, 0, 0, 0, 1), this;
  }
  makeShear(t2, e2, i2, s2, r2, n2) {
    return this.set(1, i2, r2, 0, t2, 1, n2, 0, e2, s2, 1, 0, 0, 0, 0, 1), this;
  }
  compose(t2, e2, i2) {
    const s2 = this.elements, r2 = e2._x, n2 = e2._y, a2 = e2._z, o2 = e2._w, h2 = r2 + r2, l2 = n2 + n2, c2 = a2 + a2, u2 = r2 * h2, d2 = r2 * l2, p2 = r2 * c2, m2 = n2 * l2, y2 = n2 * c2, g2 = a2 * c2, f2 = o2 * h2, x2 = o2 * l2, b2 = o2 * c2, v2 = i2.x, w2 = i2.y, M2 = i2.z;
    return s2[0] = (1 - (m2 + g2)) * v2, s2[1] = (d2 + b2) * v2, s2[2] = (p2 - x2) * v2, s2[3] = 0, s2[4] = (d2 - b2) * w2, s2[5] = (1 - (u2 + g2)) * w2, s2[6] = (y2 + f2) * w2, s2[7] = 0, s2[8] = (p2 + x2) * M2, s2[9] = (y2 - f2) * M2, s2[10] = (1 - (u2 + m2)) * M2, s2[11] = 0, s2[12] = t2.x, s2[13] = t2.y, s2[14] = t2.z, s2[15] = 1, this;
  }
  decompose(t2, e2, i2) {
    const s2 = this.elements;
    if (t2.x = s2[12], t2.y = s2[13], t2.z = s2[14], 0 === this.determinant()) return i2.set(1, 1, 1), e2.identity(), this;
    let r2 = wr.set(s2[0], s2[1], s2[2]).length();
    const n2 = wr.set(s2[4], s2[5], s2[6]).length(), a2 = wr.set(s2[8], s2[9], s2[10]).length();
    this.determinant() < 0 && (r2 = -r2), Mr.copy(this);
    const o2 = 1 / r2, h2 = 1 / n2, l2 = 1 / a2;
    return Mr.elements[0] *= o2, Mr.elements[1] *= o2, Mr.elements[2] *= o2, Mr.elements[4] *= h2, Mr.elements[5] *= h2, Mr.elements[6] *= h2, Mr.elements[8] *= l2, Mr.elements[9] *= l2, Mr.elements[10] *= l2, e2.setFromRotationMatrix(Mr), i2.x = r2, i2.y = n2, i2.z = a2, this;
  }
  makePerspective(t2, e2, i2, s2, r2, n2, a2 = 2e3, o2 = false) {
    const h2 = this.elements, l2 = 2 * r2 / (e2 - t2), c2 = 2 * r2 / (i2 - s2), u2 = (e2 + t2) / (e2 - t2), d2 = (i2 + s2) / (i2 - s2);
    let p2, m2;
    if (o2) p2 = r2 / (n2 - r2), m2 = n2 * r2 / (n2 - r2);
    else if (a2 === Di) p2 = -(n2 + r2) / (n2 - r2), m2 = -2 * n2 * r2 / (n2 - r2);
    else {
      if (a2 !== Ui) throw new Error("THREE.Matrix4.makePerspective(): Invalid coordinate system: " + a2);
      p2 = -n2 / (n2 - r2), m2 = -n2 * r2 / (n2 - r2);
    }
    return h2[0] = l2, h2[4] = 0, h2[8] = u2, h2[12] = 0, h2[1] = 0, h2[5] = c2, h2[9] = d2, h2[13] = 0, h2[2] = 0, h2[6] = 0, h2[10] = p2, h2[14] = m2, h2[3] = 0, h2[7] = 0, h2[11] = -1, h2[15] = 0, this;
  }
  makeOrthographic(t2, e2, i2, s2, r2, n2, a2 = 2e3, o2 = false) {
    const h2 = this.elements, l2 = 2 / (e2 - t2), c2 = 2 / (i2 - s2), u2 = -(e2 + t2) / (e2 - t2), d2 = -(i2 + s2) / (i2 - s2);
    let p2, m2;
    if (o2) p2 = 1 / (n2 - r2), m2 = n2 / (n2 - r2);
    else if (a2 === Di) p2 = -2 / (n2 - r2), m2 = -(n2 + r2) / (n2 - r2);
    else {
      if (a2 !== Ui) throw new Error("THREE.Matrix4.makeOrthographic(): Invalid coordinate system: " + a2);
      p2 = -1 / (n2 - r2), m2 = -r2 / (n2 - r2);
    }
    return h2[0] = l2, h2[4] = 0, h2[8] = 0, h2[12] = u2, h2[1] = 0, h2[5] = c2, h2[9] = 0, h2[13] = d2, h2[2] = 0, h2[6] = 0, h2[10] = p2, h2[14] = m2, h2[3] = 0, h2[7] = 0, h2[11] = 0, h2[15] = 1, this;
  }
  equals(t2) {
    const e2 = this.elements, i2 = t2.elements;
    for (let t3 = 0; t3 < 16; t3++) if (e2[t3] !== i2[t3]) return false;
    return true;
  }
  fromArray(t2, e2 = 0) {
    for (let i2 = 0; i2 < 16; i2++) this.elements[i2] = t2[i2 + e2];
    return this;
  }
  toArray(t2 = [], e2 = 0) {
    const i2 = this.elements;
    return t2[e2] = i2[0], t2[e2 + 1] = i2[1], t2[e2 + 2] = i2[2], t2[e2 + 3] = i2[3], t2[e2 + 4] = i2[4], t2[e2 + 5] = i2[5], t2[e2 + 6] = i2[6], t2[e2 + 7] = i2[7], t2[e2 + 8] = i2[8], t2[e2 + 9] = i2[9], t2[e2 + 10] = i2[10], t2[e2 + 11] = i2[11], t2[e2 + 12] = i2[12], t2[e2 + 13] = i2[13], t2[e2 + 14] = i2[14], t2[e2 + 15] = i2[15], t2;
  }
};
var wr = new ws();
var Mr = new vr();
var Sr = new ws(0, 0, 0);
var _r = new ws(1, 1, 1);
var Ar = new ws();
var Tr = new ws();
var zr = new ws();
var Cr = new vr();
var Ir = new vs();
var Br = class _Br {
  constructor(t2 = 0, e2 = 0, i2 = 0, s2 = _Br.DEFAULT_ORDER) {
    this.isEuler = true, this._x = t2, this._y = e2, this._z = i2, this._order = s2;
  }
  get x() {
    return this._x;
  }
  set x(t2) {
    this._x = t2, this._onChangeCallback();
  }
  get y() {
    return this._y;
  }
  set y(t2) {
    this._y = t2, this._onChangeCallback();
  }
  get z() {
    return this._z;
  }
  set z(t2) {
    this._z = t2, this._onChangeCallback();
  }
  get order() {
    return this._order;
  }
  set order(t2) {
    this._order = t2, this._onChangeCallback();
  }
  set(t2, e2, i2, s2 = this._order) {
    return this._x = t2, this._y = e2, this._z = i2, this._order = s2, this._onChangeCallback(), this;
  }
  clone() {
    return new this.constructor(this._x, this._y, this._z, this._order);
  }
  copy(t2) {
    return this._x = t2._x, this._y = t2._y, this._z = t2._z, this._order = t2._order, this._onChangeCallback(), this;
  }
  setFromRotationMatrix(t2, e2 = this._order, i2 = true) {
    const s2 = t2.elements, r2 = s2[0], n2 = s2[4], a2 = s2[8], o2 = s2[1], h2 = s2[5], l2 = s2[9], c2 = s2[2], u2 = s2[6], d2 = s2[10];
    switch (e2) {
      case "XYZ":
        this._y = Math.asin(ps(a2, -1, 1)), Math.abs(a2) < 0.9999999 ? (this._x = Math.atan2(-l2, d2), this._z = Math.atan2(-n2, r2)) : (this._x = Math.atan2(u2, h2), this._z = 0);
        break;
      case "YXZ":
        this._x = Math.asin(-ps(l2, -1, 1)), Math.abs(l2) < 0.9999999 ? (this._y = Math.atan2(a2, d2), this._z = Math.atan2(o2, h2)) : (this._y = Math.atan2(-c2, r2), this._z = 0);
        break;
      case "ZXY":
        this._x = Math.asin(ps(u2, -1, 1)), Math.abs(u2) < 0.9999999 ? (this._y = Math.atan2(-c2, d2), this._z = Math.atan2(-n2, h2)) : (this._y = 0, this._z = Math.atan2(o2, r2));
        break;
      case "ZYX":
        this._y = Math.asin(-ps(c2, -1, 1)), Math.abs(c2) < 0.9999999 ? (this._x = Math.atan2(u2, d2), this._z = Math.atan2(o2, r2)) : (this._x = 0, this._z = Math.atan2(-n2, h2));
        break;
      case "YZX":
        this._z = Math.asin(ps(o2, -1, 1)), Math.abs(o2) < 0.9999999 ? (this._x = Math.atan2(-l2, h2), this._y = Math.atan2(-c2, r2)) : (this._x = 0, this._y = Math.atan2(a2, d2));
        break;
      case "XZY":
        this._z = Math.asin(-ps(n2, -1, 1)), Math.abs(n2) < 0.9999999 ? (this._x = Math.atan2(u2, h2), this._y = Math.atan2(a2, r2)) : (this._x = Math.atan2(-l2, d2), this._y = 0);
        break;
      default:
        ss("Euler: .setFromRotationMatrix() encountered an unknown order: " + e2);
    }
    return this._order = e2, true === i2 && this._onChangeCallback(), this;
  }
  setFromQuaternion(t2, e2, i2) {
    return Cr.makeRotationFromQuaternion(t2), this.setFromRotationMatrix(Cr, e2, i2);
  }
  setFromVector3(t2, e2 = this._order) {
    return this.set(t2.x, t2.y, t2.z, e2);
  }
  reorder(t2) {
    return Ir.setFromEuler(this), this.setFromQuaternion(Ir, t2);
  }
  equals(t2) {
    return t2._x === this._x && t2._y === this._y && t2._z === this._z && t2._order === this._order;
  }
  fromArray(t2) {
    return this._x = t2[0], this._y = t2[1], this._z = t2[2], void 0 !== t2[3] && (this._order = t2[3]), this._onChangeCallback(), this;
  }
  toArray(t2 = [], e2 = 0) {
    return t2[e2] = this._x, t2[e2 + 1] = this._y, t2[e2 + 2] = this._z, t2[e2 + 3] = this._order, t2;
  }
  _onChange(t2) {
    return this._onChangeCallback = t2, this;
  }
  _onChangeCallback() {
  }
  *[Symbol.iterator]() {
    yield this._x, yield this._y, yield this._z, yield this._order;
  }
};
Br.DEFAULT_ORDER = "XYZ";
var kr = class {
  constructor() {
    this.mask = 1;
  }
  set(t2) {
    this.mask = 1 << t2 >>> 0;
  }
  enable(t2) {
    this.mask |= 1 << t2;
  }
  enableAll() {
    this.mask = -1;
  }
  toggle(t2) {
    this.mask ^= 1 << t2;
  }
  disable(t2) {
    this.mask &= ~(1 << t2);
  }
  disableAll() {
    this.mask = 0;
  }
  test(t2) {
    return 0 !== (this.mask & t2.mask);
  }
  isEnabled(t2) {
    return !!(this.mask & 1 << t2);
  }
};
var Or = 0;
var Pr = new ws();
var Rr = new vs();
var Nr = new vr();
var Vr = new ws();
var Fr = new ws();
var Lr = new ws();
var Er = new vs();
var jr = new ws(1, 0, 0);
var Dr = new ws(0, 1, 0);
var Ur = new ws(0, 0, 1);
var Wr = { type: "added" };
var qr = { type: "removed" };
var Jr = { type: "childadded", child: null };
var Xr = { type: "childremoved", child: null };
var Yr = class _Yr extends os {
  constructor() {
    super(), this.isObject3D = true, Object.defineProperty(this, "id", { value: Or++ }), this.uuid = ds(), this.name = "", this.type = "Object3D", this.parent = null, this.children = [], this.up = _Yr.DEFAULT_UP.clone();
    const t2 = new ws(), e2 = new Br(), i2 = new vs(), s2 = new ws(1, 1, 1);
    e2._onChange(function() {
      i2.setFromEuler(e2, false);
    }), i2._onChange(function() {
      e2.setFromQuaternion(i2, void 0, false);
    }), Object.defineProperties(this, { position: { configurable: true, enumerable: true, value: t2 }, rotation: { configurable: true, enumerable: true, value: e2 }, quaternion: { configurable: true, enumerable: true, value: i2 }, scale: { configurable: true, enumerable: true, value: s2 }, modelViewMatrix: { value: new vr() }, normalMatrix: { value: new _s() } }), this.matrix = new vr(), this.matrixWorld = new vr(), this.matrixAutoUpdate = _Yr.DEFAULT_MATRIX_AUTO_UPDATE, this.matrixWorldAutoUpdate = _Yr.DEFAULT_MATRIX_WORLD_AUTO_UPDATE, this.matrixWorldNeedsUpdate = false, this.layers = new kr(), this.visible = true, this.castShadow = false, this.receiveShadow = false, this.frustumCulled = true, this.renderOrder = 0, this.animations = [], this.customDepthMaterial = void 0, this.customDistanceMaterial = void 0, this.userData = {};
  }
  onBeforeShadow() {
  }
  onAfterShadow() {
  }
  onBeforeRender() {
  }
  onAfterRender() {
  }
  applyMatrix4(t2) {
    this.matrixAutoUpdate && this.updateMatrix(), this.matrix.premultiply(t2), this.matrix.decompose(this.position, this.quaternion, this.scale);
  }
  applyQuaternion(t2) {
    return this.quaternion.premultiply(t2), this;
  }
  setRotationFromAxisAngle(t2, e2) {
    this.quaternion.setFromAxisAngle(t2, e2);
  }
  setRotationFromEuler(t2) {
    this.quaternion.setFromEuler(t2, true);
  }
  setRotationFromMatrix(t2) {
    this.quaternion.setFromRotationMatrix(t2);
  }
  setRotationFromQuaternion(t2) {
    this.quaternion.copy(t2);
  }
  rotateOnAxis(t2, e2) {
    return Rr.setFromAxisAngle(t2, e2), this.quaternion.multiply(Rr), this;
  }
  rotateOnWorldAxis(t2, e2) {
    return Rr.setFromAxisAngle(t2, e2), this.quaternion.premultiply(Rr), this;
  }
  rotateX(t2) {
    return this.rotateOnAxis(jr, t2);
  }
  rotateY(t2) {
    return this.rotateOnAxis(Dr, t2);
  }
  rotateZ(t2) {
    return this.rotateOnAxis(Ur, t2);
  }
  translateOnAxis(t2, e2) {
    return Pr.copy(t2).applyQuaternion(this.quaternion), this.position.add(Pr.multiplyScalar(e2)), this;
  }
  translateX(t2) {
    return this.translateOnAxis(jr, t2);
  }
  translateY(t2) {
    return this.translateOnAxis(Dr, t2);
  }
  translateZ(t2) {
    return this.translateOnAxis(Ur, t2);
  }
  localToWorld(t2) {
    return this.updateWorldMatrix(true, false), t2.applyMatrix4(this.matrixWorld);
  }
  worldToLocal(t2) {
    return this.updateWorldMatrix(true, false), t2.applyMatrix4(Nr.copy(this.matrixWorld).invert());
  }
  lookAt(t2, e2, i2) {
    t2.isVector3 ? Vr.copy(t2) : Vr.set(t2, e2, i2);
    const s2 = this.parent;
    this.updateWorldMatrix(true, false), Fr.setFromMatrixPosition(this.matrixWorld), this.isCamera || this.isLight ? Nr.lookAt(Fr, Vr, this.up) : Nr.lookAt(Vr, Fr, this.up), this.quaternion.setFromRotationMatrix(Nr), s2 && (Nr.extractRotation(s2.matrixWorld), Rr.setFromRotationMatrix(Nr), this.quaternion.premultiply(Rr.invert()));
  }
  add(t2) {
    if (arguments.length > 1) {
      for (let t3 = 0; t3 < arguments.length; t3++) this.add(arguments[t3]);
      return this;
    }
    return t2 === this ? (rs("Object3D.add: object can't be added as a child of itself.", t2), this) : (t2 && t2.isObject3D ? (t2.removeFromParent(), t2.parent = this, this.children.push(t2), t2.dispatchEvent(Wr), Jr.child = t2, this.dispatchEvent(Jr), Jr.child = null) : rs("Object3D.add: object not an instance of THREE.Object3D.", t2), this);
  }
  remove(t2) {
    if (arguments.length > 1) {
      for (let t3 = 0; t3 < arguments.length; t3++) this.remove(arguments[t3]);
      return this;
    }
    const e2 = this.children.indexOf(t2);
    return -1 !== e2 && (t2.parent = null, this.children.splice(e2, 1), t2.dispatchEvent(qr), Xr.child = t2, this.dispatchEvent(Xr), Xr.child = null), this;
  }
  removeFromParent() {
    const t2 = this.parent;
    return null !== t2 && t2.remove(this), this;
  }
  clear() {
    return this.remove(...this.children);
  }
  attach(t2) {
    return this.updateWorldMatrix(true, false), Nr.copy(this.matrixWorld).invert(), null !== t2.parent && (t2.parent.updateWorldMatrix(true, false), Nr.multiply(t2.parent.matrixWorld)), t2.applyMatrix4(Nr), t2.removeFromParent(), t2.parent = this, this.children.push(t2), t2.updateWorldMatrix(false, true), t2.dispatchEvent(Wr), Jr.child = t2, this.dispatchEvent(Jr), Jr.child = null, this;
  }
  getObjectById(t2) {
    return this.getObjectByProperty("id", t2);
  }
  getObjectByName(t2) {
    return this.getObjectByProperty("name", t2);
  }
  getObjectByProperty(t2, e2) {
    if (this[t2] === e2) return this;
    for (let i2 = 0, s2 = this.children.length; i2 < s2; i2++) {
      const s3 = this.children[i2].getObjectByProperty(t2, e2);
      if (void 0 !== s3) return s3;
    }
  }
  getObjectsByProperty(t2, e2, i2 = []) {
    this[t2] === e2 && i2.push(this);
    const s2 = this.children;
    for (let r2 = 0, n2 = s2.length; r2 < n2; r2++) s2[r2].getObjectsByProperty(t2, e2, i2);
    return i2;
  }
  getWorldPosition(t2) {
    return this.updateWorldMatrix(true, false), t2.setFromMatrixPosition(this.matrixWorld);
  }
  getWorldQuaternion(t2) {
    return this.updateWorldMatrix(true, false), this.matrixWorld.decompose(Fr, t2, Lr), t2;
  }
  getWorldScale(t2) {
    return this.updateWorldMatrix(true, false), this.matrixWorld.decompose(Fr, Er, t2), t2;
  }
  getWorldDirection(t2) {
    this.updateWorldMatrix(true, false);
    const e2 = this.matrixWorld.elements;
    return t2.set(e2[8], e2[9], e2[10]).normalize();
  }
  raycast() {
  }
  traverse(t2) {
    t2(this);
    const e2 = this.children;
    for (let i2 = 0, s2 = e2.length; i2 < s2; i2++) e2[i2].traverse(t2);
  }
  traverseVisible(t2) {
    if (false === this.visible) return;
    t2(this);
    const e2 = this.children;
    for (let i2 = 0, s2 = e2.length; i2 < s2; i2++) e2[i2].traverseVisible(t2);
  }
  traverseAncestors(t2) {
    const e2 = this.parent;
    null !== e2 && (t2(e2), e2.traverseAncestors(t2));
  }
  updateMatrix() {
    this.matrix.compose(this.position, this.quaternion, this.scale), this.matrixWorldNeedsUpdate = true;
  }
  updateMatrixWorld(t2) {
    this.matrixAutoUpdate && this.updateMatrix(), (this.matrixWorldNeedsUpdate || t2) && (true === this.matrixWorldAutoUpdate && (null === this.parent ? this.matrixWorld.copy(this.matrix) : this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix)), this.matrixWorldNeedsUpdate = false, t2 = true);
    const e2 = this.children;
    for (let i2 = 0, s2 = e2.length; i2 < s2; i2++) {
      e2[i2].updateMatrixWorld(t2);
    }
  }
  updateWorldMatrix(t2, e2) {
    const i2 = this.parent;
    if (true === t2 && null !== i2 && i2.updateWorldMatrix(true, false), this.matrixAutoUpdate && this.updateMatrix(), true === this.matrixWorldAutoUpdate && (null === this.parent ? this.matrixWorld.copy(this.matrix) : this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix)), true === e2) {
      const t3 = this.children;
      for (let e3 = 0, i3 = t3.length; e3 < i3; e3++) {
        t3[e3].updateWorldMatrix(false, true);
      }
    }
  }
  toJSON(t2) {
    const e2 = void 0 === t2 || "string" == typeof t2, i2 = {};
    e2 && (t2 = { geometries: {}, materials: {}, textures: {}, images: {}, shapes: {}, skeletons: {}, animations: {}, nodes: {} }, i2.metadata = { version: 4.7, type: "Object", generator: "Object3D.toJSON" });
    const s2 = {};
    function r2(e3, i3) {
      return void 0 === e3[i3.uuid] && (e3[i3.uuid] = i3.toJSON(t2)), i3.uuid;
    }
    if (s2.uuid = this.uuid, s2.type = this.type, "" !== this.name && (s2.name = this.name), true === this.castShadow && (s2.castShadow = true), true === this.receiveShadow && (s2.receiveShadow = true), false === this.visible && (s2.visible = false), false === this.frustumCulled && (s2.frustumCulled = false), 0 !== this.renderOrder && (s2.renderOrder = this.renderOrder), Object.keys(this.userData).length > 0 && (s2.userData = this.userData), s2.layers = this.layers.mask, s2.matrix = this.matrix.toArray(), s2.up = this.up.toArray(), false === this.matrixAutoUpdate && (s2.matrixAutoUpdate = false), this.isInstancedMesh && (s2.type = "InstancedMesh", s2.count = this.count, s2.instanceMatrix = this.instanceMatrix.toJSON(), null !== this.instanceColor && (s2.instanceColor = this.instanceColor.toJSON())), this.isBatchedMesh && (s2.type = "BatchedMesh", s2.perObjectFrustumCulled = this.perObjectFrustumCulled, s2.sortObjects = this.sortObjects, s2.drawRanges = this._drawRanges, s2.reservedRanges = this._reservedRanges, s2.geometryInfo = this._geometryInfo.map((t3) => ({ ...t3, boundingBox: t3.boundingBox ? t3.boundingBox.toJSON() : void 0, boundingSphere: t3.boundingSphere ? t3.boundingSphere.toJSON() : void 0 })), s2.instanceInfo = this._instanceInfo.map((t3) => ({ ...t3 })), s2.availableInstanceIds = this._availableInstanceIds.slice(), s2.availableGeometryIds = this._availableGeometryIds.slice(), s2.nextIndexStart = this._nextIndexStart, s2.nextVertexStart = this._nextVertexStart, s2.geometryCount = this._geometryCount, s2.maxInstanceCount = this._maxInstanceCount, s2.maxVertexCount = this._maxVertexCount, s2.maxIndexCount = this._maxIndexCount, s2.geometryInitialized = this._geometryInitialized, s2.matricesTexture = this._matricesTexture.toJSON(t2), s2.indirectTexture = this._indirectTexture.toJSON(t2), null !== this._colorsTexture && (s2.colorsTexture = this._colorsTexture.toJSON(t2)), null !== this.boundingSphere && (s2.boundingSphere = this.boundingSphere.toJSON()), null !== this.boundingBox && (s2.boundingBox = this.boundingBox.toJSON())), this.isScene) this.background && (this.background.isColor ? s2.background = this.background.toJSON() : this.background.isTexture && (s2.background = this.background.toJSON(t2).uuid)), this.environment && this.environment.isTexture && true !== this.environment.isRenderTargetTexture && (s2.environment = this.environment.toJSON(t2).uuid);
    else if (this.isMesh || this.isLine || this.isPoints) {
      s2.geometry = r2(t2.geometries, this.geometry);
      const e3 = this.geometry.parameters;
      if (void 0 !== e3 && void 0 !== e3.shapes) {
        const i3 = e3.shapes;
        if (Array.isArray(i3)) for (let e4 = 0, s3 = i3.length; e4 < s3; e4++) {
          const s4 = i3[e4];
          r2(t2.shapes, s4);
        }
        else r2(t2.shapes, i3);
      }
    }
    if (this.isSkinnedMesh && (s2.bindMode = this.bindMode, s2.bindMatrix = this.bindMatrix.toArray(), void 0 !== this.skeleton && (r2(t2.skeletons, this.skeleton), s2.skeleton = this.skeleton.uuid)), void 0 !== this.material) if (Array.isArray(this.material)) {
      const e3 = [];
      for (let i3 = 0, s3 = this.material.length; i3 < s3; i3++) e3.push(r2(t2.materials, this.material[i3]));
      s2.material = e3;
    } else s2.material = r2(t2.materials, this.material);
    if (this.children.length > 0) {
      s2.children = [];
      for (let e3 = 0; e3 < this.children.length; e3++) s2.children.push(this.children[e3].toJSON(t2).object);
    }
    if (this.animations.length > 0) {
      s2.animations = [];
      for (let e3 = 0; e3 < this.animations.length; e3++) {
        const i3 = this.animations[e3];
        s2.animations.push(r2(t2.animations, i3));
      }
    }
    if (e2) {
      const e3 = n2(t2.geometries), s3 = n2(t2.materials), r3 = n2(t2.textures), a2 = n2(t2.images), o2 = n2(t2.shapes), h2 = n2(t2.skeletons), l2 = n2(t2.animations), c2 = n2(t2.nodes);
      e3.length > 0 && (i2.geometries = e3), s3.length > 0 && (i2.materials = s3), r3.length > 0 && (i2.textures = r3), a2.length > 0 && (i2.images = a2), o2.length > 0 && (i2.shapes = o2), h2.length > 0 && (i2.skeletons = h2), l2.length > 0 && (i2.animations = l2), c2.length > 0 && (i2.nodes = c2);
    }
    return i2.object = s2, i2;
    function n2(t3) {
      const e3 = [];
      for (const i3 in t3) {
        const s3 = t3[i3];
        delete s3.metadata, e3.push(s3);
      }
      return e3;
    }
  }
  clone(t2) {
    return new this.constructor().copy(this, t2);
  }
  copy(t2, e2 = true) {
    if (this.name = t2.name, this.up.copy(t2.up), this.position.copy(t2.position), this.rotation.order = t2.rotation.order, this.quaternion.copy(t2.quaternion), this.scale.copy(t2.scale), this.matrix.copy(t2.matrix), this.matrixWorld.copy(t2.matrixWorld), this.matrixAutoUpdate = t2.matrixAutoUpdate, this.matrixWorldAutoUpdate = t2.matrixWorldAutoUpdate, this.matrixWorldNeedsUpdate = t2.matrixWorldNeedsUpdate, this.layers.mask = t2.layers.mask, this.visible = t2.visible, this.castShadow = t2.castShadow, this.receiveShadow = t2.receiveShadow, this.frustumCulled = t2.frustumCulled, this.renderOrder = t2.renderOrder, this.animations = t2.animations.slice(), this.userData = JSON.parse(JSON.stringify(t2.userData)), true === e2) for (let e3 = 0; e3 < t2.children.length; e3++) {
      const i2 = t2.children[e3];
      this.add(i2.clone());
    }
    return this;
  }
};
Yr.DEFAULT_UP = new ws(0, 1, 0), Yr.DEFAULT_MATRIX_AUTO_UPDATE = true, Yr.DEFAULT_MATRIX_WORLD_AUTO_UPDATE = true;
var Zr = new ws();
var Hr = new ws();
var Gr = new ws();
var $r = new ws();
var Qr = new ws();
var Kr = new ws();
var tn = new ws();
var en = new ws();
var sn = new ws();
var rn = new ws();
var nn = new js();
var an = new js();
var on = new js();
var hn = class _hn {
  constructor(t2 = new ws(), e2 = new ws(), i2 = new ws()) {
    this.a = t2, this.b = e2, this.c = i2;
  }
  static getNormal(t2, e2, i2, s2) {
    s2.subVectors(i2, e2), Zr.subVectors(t2, e2), s2.cross(Zr);
    const r2 = s2.lengthSq();
    return r2 > 0 ? s2.multiplyScalar(1 / Math.sqrt(r2)) : s2.set(0, 0, 0);
  }
  static getBarycoord(t2, e2, i2, s2, r2) {
    Zr.subVectors(s2, e2), Hr.subVectors(i2, e2), Gr.subVectors(t2, e2);
    const n2 = Zr.dot(Zr), a2 = Zr.dot(Hr), o2 = Zr.dot(Gr), h2 = Hr.dot(Hr), l2 = Hr.dot(Gr), c2 = n2 * h2 - a2 * a2;
    if (0 === c2) return r2.set(0, 0, 0), null;
    const u2 = 1 / c2, d2 = (h2 * o2 - a2 * l2) * u2, p2 = (n2 * l2 - a2 * o2) * u2;
    return r2.set(1 - d2 - p2, p2, d2);
  }
  static containsPoint(t2, e2, i2, s2) {
    return null !== this.getBarycoord(t2, e2, i2, s2, $r) && ($r.x >= 0 && $r.y >= 0 && $r.x + $r.y <= 1);
  }
  static getInterpolation(t2, e2, i2, s2, r2, n2, a2, o2) {
    return null === this.getBarycoord(t2, e2, i2, s2, $r) ? (o2.x = 0, o2.y = 0, "z" in o2 && (o2.z = 0), "w" in o2 && (o2.w = 0), null) : (o2.setScalar(0), o2.addScaledVector(r2, $r.x), o2.addScaledVector(n2, $r.y), o2.addScaledVector(a2, $r.z), o2);
  }
  static getInterpolatedAttribute(t2, e2, i2, s2, r2, n2) {
    return nn.setScalar(0), an.setScalar(0), on.setScalar(0), nn.fromBufferAttribute(t2, e2), an.fromBufferAttribute(t2, i2), on.fromBufferAttribute(t2, s2), n2.setScalar(0), n2.addScaledVector(nn, r2.x), n2.addScaledVector(an, r2.y), n2.addScaledVector(on, r2.z), n2;
  }
  static isFrontFacing(t2, e2, i2, s2) {
    return Zr.subVectors(i2, e2), Hr.subVectors(t2, e2), Zr.cross(Hr).dot(s2) < 0;
  }
  set(t2, e2, i2) {
    return this.a.copy(t2), this.b.copy(e2), this.c.copy(i2), this;
  }
  setFromPointsAndIndices(t2, e2, i2, s2) {
    return this.a.copy(t2[e2]), this.b.copy(t2[i2]), this.c.copy(t2[s2]), this;
  }
  setFromAttributeAndIndices(t2, e2, i2, s2) {
    return this.a.fromBufferAttribute(t2, e2), this.b.fromBufferAttribute(t2, i2), this.c.fromBufferAttribute(t2, s2), this;
  }
  clone() {
    return new this.constructor().copy(this);
  }
  copy(t2) {
    return this.a.copy(t2.a), this.b.copy(t2.b), this.c.copy(t2.c), this;
  }
  getArea() {
    return Zr.subVectors(this.c, this.b), Hr.subVectors(this.a, this.b), 0.5 * Zr.cross(Hr).length();
  }
  getMidpoint(t2) {
    return t2.addVectors(this.a, this.b).add(this.c).multiplyScalar(1 / 3);
  }
  getNormal(t2) {
    return _hn.getNormal(this.a, this.b, this.c, t2);
  }
  getPlane(t2) {
    return t2.setFromCoplanarPoints(this.a, this.b, this.c);
  }
  getBarycoord(t2, e2) {
    return _hn.getBarycoord(t2, this.a, this.b, this.c, e2);
  }
  getInterpolation(t2, e2, i2, s2, r2) {
    return _hn.getInterpolation(t2, this.a, this.b, this.c, e2, i2, s2, r2);
  }
  containsPoint(t2) {
    return _hn.containsPoint(t2, this.a, this.b, this.c);
  }
  isFrontFacing(t2) {
    return _hn.isFrontFacing(this.a, this.b, this.c, t2);
  }
  intersectsBox(t2) {
    return t2.intersectsTriangle(this);
  }
  closestPointToPoint(t2, e2) {
    const i2 = this.a, s2 = this.b, r2 = this.c;
    let n2, a2;
    Qr.subVectors(s2, i2), Kr.subVectors(r2, i2), en.subVectors(t2, i2);
    const o2 = Qr.dot(en), h2 = Kr.dot(en);
    if (o2 <= 0 && h2 <= 0) return e2.copy(i2);
    sn.subVectors(t2, s2);
    const l2 = Qr.dot(sn), c2 = Kr.dot(sn);
    if (l2 >= 0 && c2 <= l2) return e2.copy(s2);
    const u2 = o2 * c2 - l2 * h2;
    if (u2 <= 0 && o2 >= 0 && l2 <= 0) return n2 = o2 / (o2 - l2), e2.copy(i2).addScaledVector(Qr, n2);
    rn.subVectors(t2, r2);
    const d2 = Qr.dot(rn), p2 = Kr.dot(rn);
    if (p2 >= 0 && d2 <= p2) return e2.copy(r2);
    const m2 = d2 * h2 - o2 * p2;
    if (m2 <= 0 && h2 >= 0 && p2 <= 0) return a2 = h2 / (h2 - p2), e2.copy(i2).addScaledVector(Kr, a2);
    const y2 = l2 * p2 - d2 * c2;
    if (y2 <= 0 && c2 - l2 >= 0 && d2 - p2 >= 0) return tn.subVectors(r2, s2), a2 = (c2 - l2) / (c2 - l2 + (d2 - p2)), e2.copy(s2).addScaledVector(tn, a2);
    const g2 = 1 / (y2 + m2 + u2);
    return n2 = m2 * g2, a2 = u2 * g2, e2.copy(i2).addScaledVector(Qr, n2).addScaledVector(Kr, a2);
  }
  equals(t2) {
    return t2.a.equals(this.a) && t2.b.equals(this.b) && t2.c.equals(this.c);
  }
};
var ln = { aliceblue: 15792383, antiquewhite: 16444375, aqua: 65535, aquamarine: 8388564, azure: 15794175, beige: 16119260, bisque: 16770244, black: 0, blanchedalmond: 16772045, blue: 255, blueviolet: 9055202, brown: 10824234, burlywood: 14596231, cadetblue: 6266528, chartreuse: 8388352, chocolate: 13789470, coral: 16744272, cornflowerblue: 6591981, cornsilk: 16775388, crimson: 14423100, cyan: 65535, darkblue: 139, darkcyan: 35723, darkgoldenrod: 12092939, darkgray: 11119017, darkgreen: 25600, darkgrey: 11119017, darkkhaki: 12433259, darkmagenta: 9109643, darkolivegreen: 5597999, darkorange: 16747520, darkorchid: 10040012, darkred: 9109504, darksalmon: 15308410, darkseagreen: 9419919, darkslateblue: 4734347, darkslategray: 3100495, darkslategrey: 3100495, darkturquoise: 52945, darkviolet: 9699539, deeppink: 16716947, deepskyblue: 49151, dimgray: 6908265, dimgrey: 6908265, dodgerblue: 2003199, firebrick: 11674146, floralwhite: 16775920, forestgreen: 2263842, fuchsia: 16711935, gainsboro: 14474460, ghostwhite: 16316671, gold: 16766720, goldenrod: 14329120, gray: 8421504, green: 32768, greenyellow: 11403055, grey: 8421504, honeydew: 15794160, hotpink: 16738740, indianred: 13458524, indigo: 4915330, ivory: 16777200, khaki: 15787660, lavender: 15132410, lavenderblush: 16773365, lawngreen: 8190976, lemonchiffon: 16775885, lightblue: 11393254, lightcoral: 15761536, lightcyan: 14745599, lightgoldenrodyellow: 16448210, lightgray: 13882323, lightgreen: 9498256, lightgrey: 13882323, lightpink: 16758465, lightsalmon: 16752762, lightseagreen: 2142890, lightskyblue: 8900346, lightslategray: 7833753, lightslategrey: 7833753, lightsteelblue: 11584734, lightyellow: 16777184, lime: 65280, limegreen: 3329330, linen: 16445670, magenta: 16711935, maroon: 8388608, mediumaquamarine: 6737322, mediumblue: 205, mediumorchid: 12211667, mediumpurple: 9662683, mediumseagreen: 3978097, mediumslateblue: 8087790, mediumspringgreen: 64154, mediumturquoise: 4772300, mediumvioletred: 13047173, midnightblue: 1644912, mintcream: 16121850, mistyrose: 16770273, moccasin: 16770229, navajowhite: 16768685, navy: 128, oldlace: 16643558, olive: 8421376, olivedrab: 7048739, orange: 16753920, orangered: 16729344, orchid: 14315734, palegoldenrod: 15657130, palegreen: 10025880, paleturquoise: 11529966, palevioletred: 14381203, papayawhip: 16773077, peachpuff: 16767673, peru: 13468991, pink: 16761035, plum: 14524637, powderblue: 11591910, purple: 8388736, rebeccapurple: 6697881, red: 16711680, rosybrown: 12357519, royalblue: 4286945, saddlebrown: 9127187, salmon: 16416882, sandybrown: 16032864, seagreen: 3050327, seashell: 16774638, sienna: 10506797, silver: 12632256, skyblue: 8900331, slateblue: 6970061, slategray: 7372944, slategrey: 7372944, snow: 16775930, springgreen: 65407, steelblue: 4620980, tan: 13808780, teal: 32896, thistle: 14204888, tomato: 16737095, turquoise: 4251856, violet: 15631086, wheat: 16113331, white: 16777215, whitesmoke: 16119285, yellow: 16776960, yellowgreen: 10145074 };
var cn = { h: 0, s: 0, l: 0 };
var un = { h: 0, s: 0, l: 0 };
function dn(t2, e2, i2) {
  return i2 < 0 && (i2 += 1), i2 > 1 && (i2 -= 1), i2 < 1 / 6 ? t2 + 6 * (e2 - t2) * i2 : i2 < 0.5 ? e2 : i2 < 2 / 3 ? t2 + 6 * (e2 - t2) * (2 / 3 - i2) : t2;
}
var pn = class {
  constructor(t2, e2, i2) {
    return this.isColor = true, this.r = 1, this.g = 1, this.b = 1, this.set(t2, e2, i2);
  }
  set(t2, e2, i2) {
    if (void 0 === e2 && void 0 === i2) {
      const e3 = t2;
      e3 && e3.isColor ? this.copy(e3) : "number" == typeof e3 ? this.setHex(e3) : "string" == typeof e3 && this.setStyle(e3);
    } else this.setRGB(t2, e2, i2);
    return this;
  }
  setScalar(t2) {
    return this.r = t2, this.g = t2, this.b = t2, this;
  }
  setHex(t2, e2 = Ke) {
    return t2 = Math.floor(t2), this.r = (t2 >> 16 & 255) / 255, this.g = (t2 >> 8 & 255) / 255, this.b = (255 & t2) / 255, Is.colorSpaceToWorking(this, e2), this;
  }
  setRGB(t2, e2, i2, s2 = Is.workingColorSpace) {
    return this.r = t2, this.g = e2, this.b = i2, Is.colorSpaceToWorking(this, s2), this;
  }
  setHSL(t2, e2, i2, s2 = Is.workingColorSpace) {
    if (t2 = ms(t2, 1), e2 = ps(e2, 0, 1), i2 = ps(i2, 0, 1), 0 === e2) this.r = this.g = this.b = i2;
    else {
      const s3 = i2 <= 0.5 ? i2 * (1 + e2) : i2 + e2 - i2 * e2, r2 = 2 * i2 - s3;
      this.r = dn(r2, s3, t2 + 1 / 3), this.g = dn(r2, s3, t2), this.b = dn(r2, s3, t2 - 1 / 3);
    }
    return Is.colorSpaceToWorking(this, s2), this;
  }
  setStyle(t2, e2 = Ke) {
    function i2(e3) {
      void 0 !== e3 && parseFloat(e3) < 1 && ss("Color: Alpha component of " + t2 + " will be ignored.");
    }
    let s2;
    if (s2 = /^(\w+)\(([^\)]*)\)/.exec(t2)) {
      let r2;
      const n2 = s2[1], a2 = s2[2];
      switch (n2) {
        case "rgb":
        case "rgba":
          if (r2 = /^\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*(\d*\.?\d+)\s*)?$/.exec(a2)) return i2(r2[4]), this.setRGB(Math.min(255, parseInt(r2[1], 10)) / 255, Math.min(255, parseInt(r2[2], 10)) / 255, Math.min(255, parseInt(r2[3], 10)) / 255, e2);
          if (r2 = /^\s*(\d+)\%\s*,\s*(\d+)\%\s*,\s*(\d+)\%\s*(?:,\s*(\d*\.?\d+)\s*)?$/.exec(a2)) return i2(r2[4]), this.setRGB(Math.min(100, parseInt(r2[1], 10)) / 100, Math.min(100, parseInt(r2[2], 10)) / 100, Math.min(100, parseInt(r2[3], 10)) / 100, e2);
          break;
        case "hsl":
        case "hsla":
          if (r2 = /^\s*(\d*\.?\d+)\s*,\s*(\d*\.?\d+)\%\s*,\s*(\d*\.?\d+)\%\s*(?:,\s*(\d*\.?\d+)\s*)?$/.exec(a2)) return i2(r2[4]), this.setHSL(parseFloat(r2[1]) / 360, parseFloat(r2[2]) / 100, parseFloat(r2[3]) / 100, e2);
          break;
        default:
          ss("Color: Unknown color model " + t2);
      }
    } else if (s2 = /^\#([A-Fa-f\d]+)$/.exec(t2)) {
      const i3 = s2[1], r2 = i3.length;
      if (3 === r2) return this.setRGB(parseInt(i3.charAt(0), 16) / 15, parseInt(i3.charAt(1), 16) / 15, parseInt(i3.charAt(2), 16) / 15, e2);
      if (6 === r2) return this.setHex(parseInt(i3, 16), e2);
      ss("Color: Invalid hex color " + t2);
    } else if (t2 && t2.length > 0) return this.setColorName(t2, e2);
    return this;
  }
  setColorName(t2, e2 = Ke) {
    const i2 = ln[t2.toLowerCase()];
    return void 0 !== i2 ? this.setHex(i2, e2) : ss("Color: Unknown color " + t2), this;
  }
  clone() {
    return new this.constructor(this.r, this.g, this.b);
  }
  copy(t2) {
    return this.r = t2.r, this.g = t2.g, this.b = t2.b, this;
  }
  copySRGBToLinear(t2) {
    return this.r = Bs(t2.r), this.g = Bs(t2.g), this.b = Bs(t2.b), this;
  }
  copyLinearToSRGB(t2) {
    return this.r = ks(t2.r), this.g = ks(t2.g), this.b = ks(t2.b), this;
  }
  convertSRGBToLinear() {
    return this.copySRGBToLinear(this), this;
  }
  convertLinearToSRGB() {
    return this.copyLinearToSRGB(this), this;
  }
  getHex(t2 = Ke) {
    return Is.workingToColorSpace(mn.copy(this), t2), 65536 * Math.round(ps(255 * mn.r, 0, 255)) + 256 * Math.round(ps(255 * mn.g, 0, 255)) + Math.round(ps(255 * mn.b, 0, 255));
  }
  getHexString(t2 = Ke) {
    return ("000000" + this.getHex(t2).toString(16)).slice(-6);
  }
  getHSL(t2, e2 = Is.workingColorSpace) {
    Is.workingToColorSpace(mn.copy(this), e2);
    const i2 = mn.r, s2 = mn.g, r2 = mn.b, n2 = Math.max(i2, s2, r2), a2 = Math.min(i2, s2, r2);
    let o2, h2;
    const l2 = (a2 + n2) / 2;
    if (a2 === n2) o2 = 0, h2 = 0;
    else {
      const t3 = n2 - a2;
      switch (h2 = l2 <= 0.5 ? t3 / (n2 + a2) : t3 / (2 - n2 - a2), n2) {
        case i2:
          o2 = (s2 - r2) / t3 + (s2 < r2 ? 6 : 0);
          break;
        case s2:
          o2 = (r2 - i2) / t3 + 2;
          break;
        case r2:
          o2 = (i2 - s2) / t3 + 4;
      }
      o2 /= 6;
    }
    return t2.h = o2, t2.s = h2, t2.l = l2, t2;
  }
  getRGB(t2, e2 = Is.workingColorSpace) {
    return Is.workingToColorSpace(mn.copy(this), e2), t2.r = mn.r, t2.g = mn.g, t2.b = mn.b, t2;
  }
  getStyle(t2 = Ke) {
    Is.workingToColorSpace(mn.copy(this), t2);
    const e2 = mn.r, i2 = mn.g, s2 = mn.b;
    return t2 !== Ke ? `color(${t2} ${e2.toFixed(3)} ${i2.toFixed(3)} ${s2.toFixed(3)})` : `rgb(${Math.round(255 * e2)},${Math.round(255 * i2)},${Math.round(255 * s2)})`;
  }
  offsetHSL(t2, e2, i2) {
    return this.getHSL(cn), this.setHSL(cn.h + t2, cn.s + e2, cn.l + i2);
  }
  add(t2) {
    return this.r += t2.r, this.g += t2.g, this.b += t2.b, this;
  }
  addColors(t2, e2) {
    return this.r = t2.r + e2.r, this.g = t2.g + e2.g, this.b = t2.b + e2.b, this;
  }
  addScalar(t2) {
    return this.r += t2, this.g += t2, this.b += t2, this;
  }
  sub(t2) {
    return this.r = Math.max(0, this.r - t2.r), this.g = Math.max(0, this.g - t2.g), this.b = Math.max(0, this.b - t2.b), this;
  }
  multiply(t2) {
    return this.r *= t2.r, this.g *= t2.g, this.b *= t2.b, this;
  }
  multiplyScalar(t2) {
    return this.r *= t2, this.g *= t2, this.b *= t2, this;
  }
  lerp(t2, e2) {
    return this.r += (t2.r - this.r) * e2, this.g += (t2.g - this.g) * e2, this.b += (t2.b - this.b) * e2, this;
  }
  lerpColors(t2, e2, i2) {
    return this.r = t2.r + (e2.r - t2.r) * i2, this.g = t2.g + (e2.g - t2.g) * i2, this.b = t2.b + (e2.b - t2.b) * i2, this;
  }
  lerpHSL(t2, e2) {
    this.getHSL(cn), t2.getHSL(un);
    const i2 = ys(cn.h, un.h, e2), s2 = ys(cn.s, un.s, e2), r2 = ys(cn.l, un.l, e2);
    return this.setHSL(i2, s2, r2), this;
  }
  setFromVector3(t2) {
    return this.r = t2.x, this.g = t2.y, this.b = t2.z, this;
  }
  applyMatrix3(t2) {
    const e2 = this.r, i2 = this.g, s2 = this.b, r2 = t2.elements;
    return this.r = r2[0] * e2 + r2[3] * i2 + r2[6] * s2, this.g = r2[1] * e2 + r2[4] * i2 + r2[7] * s2, this.b = r2[2] * e2 + r2[5] * i2 + r2[8] * s2, this;
  }
  equals(t2) {
    return t2.r === this.r && t2.g === this.g && t2.b === this.b;
  }
  fromArray(t2, e2 = 0) {
    return this.r = t2[e2], this.g = t2[e2 + 1], this.b = t2[e2 + 2], this;
  }
  toArray(t2 = [], e2 = 0) {
    return t2[e2] = this.r, t2[e2 + 1] = this.g, t2[e2 + 2] = this.b, t2;
  }
  fromBufferAttribute(t2, e2) {
    return this.r = t2.getX(e2), this.g = t2.getY(e2), this.b = t2.getZ(e2), this;
  }
  toJSON() {
    return this.getHex();
  }
  *[Symbol.iterator]() {
    yield this.r, yield this.g, yield this.b;
  }
};
var mn = new pn();
pn.NAMES = ln;
var yn = 0;
var gn = class extends os {
  constructor() {
    super(), this.isMaterial = true, Object.defineProperty(this, "id", { value: yn++ }), this.uuid = ds(), this.name = "", this.type = "Material", this.blending = 1, this.side = 0, this.vertexColors = false, this.opacity = 1, this.transparent = false, this.alphaHash = false, this.blendSrc = 204, this.blendDst = 205, this.blendEquation = 100, this.blendSrcAlpha = null, this.blendDstAlpha = null, this.blendEquationAlpha = null, this.blendColor = new pn(0, 0, 0), this.blendAlpha = 0, this.depthFunc = 3, this.depthTest = true, this.depthWrite = true, this.stencilWriteMask = 255, this.stencilFunc = 519, this.stencilRef = 0, this.stencilFuncMask = 255, this.stencilFail = oi, this.stencilZFail = oi, this.stencilZPass = oi, this.stencilWrite = false, this.clippingPlanes = null, this.clipIntersection = false, this.clipShadows = false, this.shadowSide = null, this.colorWrite = true, this.precision = null, this.polygonOffset = false, this.polygonOffsetFactor = 0, this.polygonOffsetUnits = 0, this.dithering = false, this.alphaToCoverage = false, this.premultipliedAlpha = false, this.forceSinglePass = false, this.allowOverride = true, this.visible = true, this.toneMapped = true, this.userData = {}, this.version = 0, this._alphaTest = 0;
  }
  get alphaTest() {
    return this._alphaTest;
  }
  set alphaTest(t2) {
    this._alphaTest > 0 != t2 > 0 && this.version++, this._alphaTest = t2;
  }
  onBeforeRender() {
  }
  onBeforeCompile() {
  }
  customProgramCacheKey() {
    return this.onBeforeCompile.toString();
  }
  setValues(t2) {
    if (void 0 !== t2) for (const e2 in t2) {
      const i2 = t2[e2];
      if (void 0 === i2) {
        ss(`Material: parameter '${e2}' has value of undefined.`);
        continue;
      }
      const s2 = this[e2];
      void 0 !== s2 ? s2 && s2.isColor ? s2.set(i2) : s2 && s2.isVector3 && i2 && i2.isVector3 ? s2.copy(i2) : this[e2] = i2 : ss(`Material: '${e2}' is not a property of THREE.${this.type}.`);
    }
  }
  toJSON(t2) {
    const e2 = void 0 === t2 || "string" == typeof t2;
    e2 && (t2 = { textures: {}, images: {} });
    const i2 = { metadata: { version: 4.7, type: "Material", generator: "Material.toJSON" } };
    function s2(t3) {
      const e3 = [];
      for (const i3 in t3) {
        const s3 = t3[i3];
        delete s3.metadata, e3.push(s3);
      }
      return e3;
    }
    if (i2.uuid = this.uuid, i2.type = this.type, "" !== this.name && (i2.name = this.name), this.color && this.color.isColor && (i2.color = this.color.getHex()), void 0 !== this.roughness && (i2.roughness = this.roughness), void 0 !== this.metalness && (i2.metalness = this.metalness), void 0 !== this.sheen && (i2.sheen = this.sheen), this.sheenColor && this.sheenColor.isColor && (i2.sheenColor = this.sheenColor.getHex()), void 0 !== this.sheenRoughness && (i2.sheenRoughness = this.sheenRoughness), this.emissive && this.emissive.isColor && (i2.emissive = this.emissive.getHex()), void 0 !== this.emissiveIntensity && 1 !== this.emissiveIntensity && (i2.emissiveIntensity = this.emissiveIntensity), this.specular && this.specular.isColor && (i2.specular = this.specular.getHex()), void 0 !== this.specularIntensity && (i2.specularIntensity = this.specularIntensity), this.specularColor && this.specularColor.isColor && (i2.specularColor = this.specularColor.getHex()), void 0 !== this.shininess && (i2.shininess = this.shininess), void 0 !== this.clearcoat && (i2.clearcoat = this.clearcoat), void 0 !== this.clearcoatRoughness && (i2.clearcoatRoughness = this.clearcoatRoughness), this.clearcoatMap && this.clearcoatMap.isTexture && (i2.clearcoatMap = this.clearcoatMap.toJSON(t2).uuid), this.clearcoatRoughnessMap && this.clearcoatRoughnessMap.isTexture && (i2.clearcoatRoughnessMap = this.clearcoatRoughnessMap.toJSON(t2).uuid), this.clearcoatNormalMap && this.clearcoatNormalMap.isTexture && (i2.clearcoatNormalMap = this.clearcoatNormalMap.toJSON(t2).uuid, i2.clearcoatNormalScale = this.clearcoatNormalScale.toArray()), this.sheenColorMap && this.sheenColorMap.isTexture && (i2.sheenColorMap = this.sheenColorMap.toJSON(t2).uuid), this.sheenRoughnessMap && this.sheenRoughnessMap.isTexture && (i2.sheenRoughnessMap = this.sheenRoughnessMap.toJSON(t2).uuid), void 0 !== this.dispersion && (i2.dispersion = this.dispersion), void 0 !== this.iridescence && (i2.iridescence = this.iridescence), void 0 !== this.iridescenceIOR && (i2.iridescenceIOR = this.iridescenceIOR), void 0 !== this.iridescenceThicknessRange && (i2.iridescenceThicknessRange = this.iridescenceThicknessRange), this.iridescenceMap && this.iridescenceMap.isTexture && (i2.iridescenceMap = this.iridescenceMap.toJSON(t2).uuid), this.iridescenceThicknessMap && this.iridescenceThicknessMap.isTexture && (i2.iridescenceThicknessMap = this.iridescenceThicknessMap.toJSON(t2).uuid), void 0 !== this.anisotropy && (i2.anisotropy = this.anisotropy), void 0 !== this.anisotropyRotation && (i2.anisotropyRotation = this.anisotropyRotation), this.anisotropyMap && this.anisotropyMap.isTexture && (i2.anisotropyMap = this.anisotropyMap.toJSON(t2).uuid), this.map && this.map.isTexture && (i2.map = this.map.toJSON(t2).uuid), this.matcap && this.matcap.isTexture && (i2.matcap = this.matcap.toJSON(t2).uuid), this.alphaMap && this.alphaMap.isTexture && (i2.alphaMap = this.alphaMap.toJSON(t2).uuid), this.lightMap && this.lightMap.isTexture && (i2.lightMap = this.lightMap.toJSON(t2).uuid, i2.lightMapIntensity = this.lightMapIntensity), this.aoMap && this.aoMap.isTexture && (i2.aoMap = this.aoMap.toJSON(t2).uuid, i2.aoMapIntensity = this.aoMapIntensity), this.bumpMap && this.bumpMap.isTexture && (i2.bumpMap = this.bumpMap.toJSON(t2).uuid, i2.bumpScale = this.bumpScale), this.normalMap && this.normalMap.isTexture && (i2.normalMap = this.normalMap.toJSON(t2).uuid, i2.normalMapType = this.normalMapType, i2.normalScale = this.normalScale.toArray()), this.displacementMap && this.displacementMap.isTexture && (i2.displacementMap = this.displacementMap.toJSON(t2).uuid, i2.displacementScale = this.displacementScale, i2.displacementBias = this.displacementBias), this.roughnessMap && this.roughnessMap.isTexture && (i2.roughnessMap = this.roughnessMap.toJSON(t2).uuid), this.metalnessMap && this.metalnessMap.isTexture && (i2.metalnessMap = this.metalnessMap.toJSON(t2).uuid), this.emissiveMap && this.emissiveMap.isTexture && (i2.emissiveMap = this.emissiveMap.toJSON(t2).uuid), this.specularMap && this.specularMap.isTexture && (i2.specularMap = this.specularMap.toJSON(t2).uuid), this.specularIntensityMap && this.specularIntensityMap.isTexture && (i2.specularIntensityMap = this.specularIntensityMap.toJSON(t2).uuid), this.specularColorMap && this.specularColorMap.isTexture && (i2.specularColorMap = this.specularColorMap.toJSON(t2).uuid), this.envMap && this.envMap.isTexture && (i2.envMap = this.envMap.toJSON(t2).uuid, void 0 !== this.combine && (i2.combine = this.combine)), void 0 !== this.envMapRotation && (i2.envMapRotation = this.envMapRotation.toArray()), void 0 !== this.envMapIntensity && (i2.envMapIntensity = this.envMapIntensity), void 0 !== this.reflectivity && (i2.reflectivity = this.reflectivity), void 0 !== this.refractionRatio && (i2.refractionRatio = this.refractionRatio), this.gradientMap && this.gradientMap.isTexture && (i2.gradientMap = this.gradientMap.toJSON(t2).uuid), void 0 !== this.transmission && (i2.transmission = this.transmission), this.transmissionMap && this.transmissionMap.isTexture && (i2.transmissionMap = this.transmissionMap.toJSON(t2).uuid), void 0 !== this.thickness && (i2.thickness = this.thickness), this.thicknessMap && this.thicknessMap.isTexture && (i2.thicknessMap = this.thicknessMap.toJSON(t2).uuid), void 0 !== this.attenuationDistance && this.attenuationDistance !== 1 / 0 && (i2.attenuationDistance = this.attenuationDistance), void 0 !== this.attenuationColor && (i2.attenuationColor = this.attenuationColor.getHex()), void 0 !== this.size && (i2.size = this.size), null !== this.shadowSide && (i2.shadowSide = this.shadowSide), void 0 !== this.sizeAttenuation && (i2.sizeAttenuation = this.sizeAttenuation), 1 !== this.blending && (i2.blending = this.blending), 0 !== this.side && (i2.side = this.side), true === this.vertexColors && (i2.vertexColors = true), this.opacity < 1 && (i2.opacity = this.opacity), true === this.transparent && (i2.transparent = true), 204 !== this.blendSrc && (i2.blendSrc = this.blendSrc), 205 !== this.blendDst && (i2.blendDst = this.blendDst), 100 !== this.blendEquation && (i2.blendEquation = this.blendEquation), null !== this.blendSrcAlpha && (i2.blendSrcAlpha = this.blendSrcAlpha), null !== this.blendDstAlpha && (i2.blendDstAlpha = this.blendDstAlpha), null !== this.blendEquationAlpha && (i2.blendEquationAlpha = this.blendEquationAlpha), this.blendColor && this.blendColor.isColor && (i2.blendColor = this.blendColor.getHex()), 0 !== this.blendAlpha && (i2.blendAlpha = this.blendAlpha), 3 !== this.depthFunc && (i2.depthFunc = this.depthFunc), false === this.depthTest && (i2.depthTest = this.depthTest), false === this.depthWrite && (i2.depthWrite = this.depthWrite), false === this.colorWrite && (i2.colorWrite = this.colorWrite), 255 !== this.stencilWriteMask && (i2.stencilWriteMask = this.stencilWriteMask), 519 !== this.stencilFunc && (i2.stencilFunc = this.stencilFunc), 0 !== this.stencilRef && (i2.stencilRef = this.stencilRef), 255 !== this.stencilFuncMask && (i2.stencilFuncMask = this.stencilFuncMask), this.stencilFail !== oi && (i2.stencilFail = this.stencilFail), this.stencilZFail !== oi && (i2.stencilZFail = this.stencilZFail), this.stencilZPass !== oi && (i2.stencilZPass = this.stencilZPass), true === this.stencilWrite && (i2.stencilWrite = this.stencilWrite), void 0 !== this.rotation && 0 !== this.rotation && (i2.rotation = this.rotation), true === this.polygonOffset && (i2.polygonOffset = true), 0 !== this.polygonOffsetFactor && (i2.polygonOffsetFactor = this.polygonOffsetFactor), 0 !== this.polygonOffsetUnits && (i2.polygonOffsetUnits = this.polygonOffsetUnits), void 0 !== this.linewidth && 1 !== this.linewidth && (i2.linewidth = this.linewidth), void 0 !== this.dashSize && (i2.dashSize = this.dashSize), void 0 !== this.gapSize && (i2.gapSize = this.gapSize), void 0 !== this.scale && (i2.scale = this.scale), true === this.dithering && (i2.dithering = true), this.alphaTest > 0 && (i2.alphaTest = this.alphaTest), true === this.alphaHash && (i2.alphaHash = true), true === this.alphaToCoverage && (i2.alphaToCoverage = true), true === this.premultipliedAlpha && (i2.premultipliedAlpha = true), true === this.forceSinglePass && (i2.forceSinglePass = true), false === this.allowOverride && (i2.allowOverride = false), true === this.wireframe && (i2.wireframe = true), this.wireframeLinewidth > 1 && (i2.wireframeLinewidth = this.wireframeLinewidth), "round" !== this.wireframeLinecap && (i2.wireframeLinecap = this.wireframeLinecap), "round" !== this.wireframeLinejoin && (i2.wireframeLinejoin = this.wireframeLinejoin), true === this.flatShading && (i2.flatShading = true), false === this.visible && (i2.visible = false), false === this.toneMapped && (i2.toneMapped = false), false === this.fog && (i2.fog = false), Object.keys(this.userData).length > 0 && (i2.userData = this.userData), e2) {
      const e3 = s2(t2.textures), r2 = s2(t2.images);
      e3.length > 0 && (i2.textures = e3), r2.length > 0 && (i2.images = r2);
    }
    return i2;
  }
  clone() {
    return new this.constructor().copy(this);
  }
  copy(t2) {
    this.name = t2.name, this.blending = t2.blending, this.side = t2.side, this.vertexColors = t2.vertexColors, this.opacity = t2.opacity, this.transparent = t2.transparent, this.blendSrc = t2.blendSrc, this.blendDst = t2.blendDst, this.blendEquation = t2.blendEquation, this.blendSrcAlpha = t2.blendSrcAlpha, this.blendDstAlpha = t2.blendDstAlpha, this.blendEquationAlpha = t2.blendEquationAlpha, this.blendColor.copy(t2.blendColor), this.blendAlpha = t2.blendAlpha, this.depthFunc = t2.depthFunc, this.depthTest = t2.depthTest, this.depthWrite = t2.depthWrite, this.stencilWriteMask = t2.stencilWriteMask, this.stencilFunc = t2.stencilFunc, this.stencilRef = t2.stencilRef, this.stencilFuncMask = t2.stencilFuncMask, this.stencilFail = t2.stencilFail, this.stencilZFail = t2.stencilZFail, this.stencilZPass = t2.stencilZPass, this.stencilWrite = t2.stencilWrite;
    const e2 = t2.clippingPlanes;
    let i2 = null;
    if (null !== e2) {
      const t3 = e2.length;
      i2 = new Array(t3);
      for (let s2 = 0; s2 !== t3; ++s2) i2[s2] = e2[s2].clone();
    }
    return this.clippingPlanes = i2, this.clipIntersection = t2.clipIntersection, this.clipShadows = t2.clipShadows, this.shadowSide = t2.shadowSide, this.colorWrite = t2.colorWrite, this.precision = t2.precision, this.polygonOffset = t2.polygonOffset, this.polygonOffsetFactor = t2.polygonOffsetFactor, this.polygonOffsetUnits = t2.polygonOffsetUnits, this.dithering = t2.dithering, this.alphaTest = t2.alphaTest, this.alphaHash = t2.alphaHash, this.alphaToCoverage = t2.alphaToCoverage, this.premultipliedAlpha = t2.premultipliedAlpha, this.forceSinglePass = t2.forceSinglePass, this.allowOverride = t2.allowOverride, this.visible = t2.visible, this.toneMapped = t2.toneMapped, this.userData = JSON.parse(JSON.stringify(t2.userData)), this;
  }
  dispose() {
    this.dispatchEvent({ type: "dispose" });
  }
  set needsUpdate(t2) {
    true === t2 && this.version++;
  }
};
var fn = class extends gn {
  constructor(t2) {
    super(), this.isMeshBasicMaterial = true, this.type = "MeshBasicMaterial", this.color = new pn(16777215), this.map = null, this.lightMap = null, this.lightMapIntensity = 1, this.aoMap = null, this.aoMapIntensity = 1, this.specularMap = null, this.alphaMap = null, this.envMap = null, this.envMapRotation = new Br(), this.combine = 0, this.reflectivity = 1, this.refractionRatio = 0.98, this.wireframe = false, this.wireframeLinewidth = 1, this.wireframeLinecap = "round", this.wireframeLinejoin = "round", this.fog = true, this.setValues(t2);
  }
  copy(t2) {
    return super.copy(t2), this.color.copy(t2.color), this.map = t2.map, this.lightMap = t2.lightMap, this.lightMapIntensity = t2.lightMapIntensity, this.aoMap = t2.aoMap, this.aoMapIntensity = t2.aoMapIntensity, this.specularMap = t2.specularMap, this.alphaMap = t2.alphaMap, this.envMap = t2.envMap, this.envMapRotation.copy(t2.envMapRotation), this.combine = t2.combine, this.reflectivity = t2.reflectivity, this.refractionRatio = t2.refractionRatio, this.wireframe = t2.wireframe, this.wireframeLinewidth = t2.wireframeLinewidth, this.wireframeLinecap = t2.wireframeLinecap, this.wireframeLinejoin = t2.wireframeLinejoin, this.fog = t2.fog, this;
  }
};
var xn = bn();
function bn() {
  const t2 = new ArrayBuffer(4), e2 = new Float32Array(t2), i2 = new Uint32Array(t2), s2 = new Uint32Array(512), r2 = new Uint32Array(512);
  for (let t3 = 0; t3 < 256; ++t3) {
    const e3 = t3 - 127;
    e3 < -27 ? (s2[t3] = 0, s2[256 | t3] = 32768, r2[t3] = 24, r2[256 | t3] = 24) : e3 < -14 ? (s2[t3] = 1024 >> -e3 - 14, s2[256 | t3] = 1024 >> -e3 - 14 | 32768, r2[t3] = -e3 - 1, r2[256 | t3] = -e3 - 1) : e3 <= 15 ? (s2[t3] = e3 + 15 << 10, s2[256 | t3] = e3 + 15 << 10 | 32768, r2[t3] = 13, r2[256 | t3] = 13) : e3 < 128 ? (s2[t3] = 31744, s2[256 | t3] = 64512, r2[t3] = 24, r2[256 | t3] = 24) : (s2[t3] = 31744, s2[256 | t3] = 64512, r2[t3] = 13, r2[256 | t3] = 13);
  }
  const n2 = new Uint32Array(2048), a2 = new Uint32Array(64), o2 = new Uint32Array(64);
  for (let t3 = 1; t3 < 1024; ++t3) {
    let e3 = t3 << 13, i3 = 0;
    for (; !(8388608 & e3); ) e3 <<= 1, i3 -= 8388608;
    e3 &= -8388609, i3 += 947912704, n2[t3] = e3 | i3;
  }
  for (let t3 = 1024; t3 < 2048; ++t3) n2[t3] = 939524096 + (t3 - 1024 << 13);
  for (let t3 = 1; t3 < 31; ++t3) a2[t3] = t3 << 23;
  a2[31] = 1199570944, a2[32] = 2147483648;
  for (let t3 = 33; t3 < 63; ++t3) a2[t3] = 2147483648 + (t3 - 32 << 23);
  a2[63] = 3347054592;
  for (let t3 = 1; t3 < 64; ++t3) 32 !== t3 && (o2[t3] = 1024);
  return { floatView: e2, uint32View: i2, baseTable: s2, shiftTable: r2, mantissaTable: n2, exponentTable: a2, offsetTable: o2 };
}
var Sn = new ws();
var _n = new bs();
var An = 0;
var Tn = class {
  constructor(t2, e2, i2 = false) {
    if (Array.isArray(t2)) throw new TypeError("THREE.BufferAttribute: array should be a Typed Array.");
    this.isBufferAttribute = true, Object.defineProperty(this, "id", { value: An++ }), this.name = "", this.array = t2, this.itemSize = e2, this.count = void 0 !== t2 ? t2.length / e2 : 0, this.normalized = i2, this.usage = Bi, this.updateRanges = [], this.gpuType = Ot, this.version = 0;
  }
  onUploadCallback() {
  }
  set needsUpdate(t2) {
    true === t2 && this.version++;
  }
  setUsage(t2) {
    return this.usage = t2, this;
  }
  addUpdateRange(t2, e2) {
    this.updateRanges.push({ start: t2, count: e2 });
  }
  clearUpdateRanges() {
    this.updateRanges.length = 0;
  }
  copy(t2) {
    return this.name = t2.name, this.array = new t2.array.constructor(t2.array), this.itemSize = t2.itemSize, this.count = t2.count, this.normalized = t2.normalized, this.usage = t2.usage, this.gpuType = t2.gpuType, this;
  }
  copyAt(t2, e2, i2) {
    t2 *= this.itemSize, i2 *= e2.itemSize;
    for (let s2 = 0, r2 = this.itemSize; s2 < r2; s2++) this.array[t2 + s2] = e2.array[i2 + s2];
    return this;
  }
  copyArray(t2) {
    return this.array.set(t2), this;
  }
  applyMatrix3(t2) {
    if (2 === this.itemSize) for (let e2 = 0, i2 = this.count; e2 < i2; e2++) _n.fromBufferAttribute(this, e2), _n.applyMatrix3(t2), this.setXY(e2, _n.x, _n.y);
    else if (3 === this.itemSize) for (let e2 = 0, i2 = this.count; e2 < i2; e2++) Sn.fromBufferAttribute(this, e2), Sn.applyMatrix3(t2), this.setXYZ(e2, Sn.x, Sn.y, Sn.z);
    return this;
  }
  applyMatrix4(t2) {
    for (let e2 = 0, i2 = this.count; e2 < i2; e2++) Sn.fromBufferAttribute(this, e2), Sn.applyMatrix4(t2), this.setXYZ(e2, Sn.x, Sn.y, Sn.z);
    return this;
  }
  applyNormalMatrix(t2) {
    for (let e2 = 0, i2 = this.count; e2 < i2; e2++) Sn.fromBufferAttribute(this, e2), Sn.applyNormalMatrix(t2), this.setXYZ(e2, Sn.x, Sn.y, Sn.z);
    return this;
  }
  transformDirection(t2) {
    for (let e2 = 0, i2 = this.count; e2 < i2; e2++) Sn.fromBufferAttribute(this, e2), Sn.transformDirection(t2), this.setXYZ(e2, Sn.x, Sn.y, Sn.z);
    return this;
  }
  set(t2, e2 = 0) {
    return this.array.set(t2, e2), this;
  }
  getComponent(t2, e2) {
    let i2 = this.array[t2 * this.itemSize + e2];
    return this.normalized && (i2 = gs(i2, this.array)), i2;
  }
  setComponent(t2, e2, i2) {
    return this.normalized && (i2 = fs(i2, this.array)), this.array[t2 * this.itemSize + e2] = i2, this;
  }
  getX(t2) {
    let e2 = this.array[t2 * this.itemSize];
    return this.normalized && (e2 = gs(e2, this.array)), e2;
  }
  setX(t2, e2) {
    return this.normalized && (e2 = fs(e2, this.array)), this.array[t2 * this.itemSize] = e2, this;
  }
  getY(t2) {
    let e2 = this.array[t2 * this.itemSize + 1];
    return this.normalized && (e2 = gs(e2, this.array)), e2;
  }
  setY(t2, e2) {
    return this.normalized && (e2 = fs(e2, this.array)), this.array[t2 * this.itemSize + 1] = e2, this;
  }
  getZ(t2) {
    let e2 = this.array[t2 * this.itemSize + 2];
    return this.normalized && (e2 = gs(e2, this.array)), e2;
  }
  setZ(t2, e2) {
    return this.normalized && (e2 = fs(e2, this.array)), this.array[t2 * this.itemSize + 2] = e2, this;
  }
  getW(t2) {
    let e2 = this.array[t2 * this.itemSize + 3];
    return this.normalized && (e2 = gs(e2, this.array)), e2;
  }
  setW(t2, e2) {
    return this.normalized && (e2 = fs(e2, this.array)), this.array[t2 * this.itemSize + 3] = e2, this;
  }
  setXY(t2, e2, i2) {
    return t2 *= this.itemSize, this.normalized && (e2 = fs(e2, this.array), i2 = fs(i2, this.array)), this.array[t2 + 0] = e2, this.array[t2 + 1] = i2, this;
  }
  setXYZ(t2, e2, i2, s2) {
    return t2 *= this.itemSize, this.normalized && (e2 = fs(e2, this.array), i2 = fs(i2, this.array), s2 = fs(s2, this.array)), this.array[t2 + 0] = e2, this.array[t2 + 1] = i2, this.array[t2 + 2] = s2, this;
  }
  setXYZW(t2, e2, i2, s2, r2) {
    return t2 *= this.itemSize, this.normalized && (e2 = fs(e2, this.array), i2 = fs(i2, this.array), s2 = fs(s2, this.array), r2 = fs(r2, this.array)), this.array[t2 + 0] = e2, this.array[t2 + 1] = i2, this.array[t2 + 2] = s2, this.array[t2 + 3] = r2, this;
  }
  onUpload(t2) {
    return this.onUploadCallback = t2, this;
  }
  clone() {
    return new this.constructor(this.array, this.itemSize).copy(this);
  }
  toJSON() {
    const t2 = { itemSize: this.itemSize, type: this.array.constructor.name, array: Array.from(this.array), normalized: this.normalized };
    return "" !== this.name && (t2.name = this.name), this.usage !== Bi && (t2.usage = this.usage), t2;
  }
};
var kn = class extends Tn {
  constructor(t2, e2, i2) {
    super(new Uint16Array(t2), e2, i2);
  }
};
var Pn = class extends Tn {
  constructor(t2, e2, i2) {
    super(new Uint32Array(t2), e2, i2);
  }
};
var Nn = class extends Tn {
  constructor(t2, e2, i2) {
    super(new Float32Array(t2), e2, i2);
  }
};
var Vn = 0;
var Fn = new vr();
var Ln = new Yr();
var En = new ws();
var jn = new Ys();
var Dn = new Ys();
var Un = new ws();
var Wn = class _Wn extends os {
  constructor() {
    super(), this.isBufferGeometry = true, Object.defineProperty(this, "id", { value: Vn++ }), this.uuid = ds(), this.name = "", this.type = "BufferGeometry", this.index = null, this.indirect = null, this.indirectOffset = 0, this.attributes = {}, this.morphAttributes = {}, this.morphTargetsRelative = false, this.groups = [], this.boundingBox = null, this.boundingSphere = null, this.drawRange = { start: 0, count: 1 / 0 }, this.userData = {};
  }
  getIndex() {
    return this.index;
  }
  setIndex(t2) {
    return Array.isArray(t2) ? this.index = new (Xi(t2) ? Pn : kn)(t2, 1) : this.index = t2, this;
  }
  setIndirect(t2, e2 = 0) {
    return this.indirect = t2, this.indirectOffset = e2, this;
  }
  getIndirect() {
    return this.indirect;
  }
  getAttribute(t2) {
    return this.attributes[t2];
  }
  setAttribute(t2, e2) {
    return this.attributes[t2] = e2, this;
  }
  deleteAttribute(t2) {
    return delete this.attributes[t2], this;
  }
  hasAttribute(t2) {
    return void 0 !== this.attributes[t2];
  }
  addGroup(t2, e2, i2 = 0) {
    this.groups.push({ start: t2, count: e2, materialIndex: i2 });
  }
  clearGroups() {
    this.groups = [];
  }
  setDrawRange(t2, e2) {
    this.drawRange.start = t2, this.drawRange.count = e2;
  }
  applyMatrix4(t2) {
    const e2 = this.attributes.position;
    void 0 !== e2 && (e2.applyMatrix4(t2), e2.needsUpdate = true);
    const i2 = this.attributes.normal;
    if (void 0 !== i2) {
      const e3 = new _s().getNormalMatrix(t2);
      i2.applyNormalMatrix(e3), i2.needsUpdate = true;
    }
    const s2 = this.attributes.tangent;
    return void 0 !== s2 && (s2.transformDirection(t2), s2.needsUpdate = true), null !== this.boundingBox && this.computeBoundingBox(), null !== this.boundingSphere && this.computeBoundingSphere(), this;
  }
  applyQuaternion(t2) {
    return Fn.makeRotationFromQuaternion(t2), this.applyMatrix4(Fn), this;
  }
  rotateX(t2) {
    return Fn.makeRotationX(t2), this.applyMatrix4(Fn), this;
  }
  rotateY(t2) {
    return Fn.makeRotationY(t2), this.applyMatrix4(Fn), this;
  }
  rotateZ(t2) {
    return Fn.makeRotationZ(t2), this.applyMatrix4(Fn), this;
  }
  translate(t2, e2, i2) {
    return Fn.makeTranslation(t2, e2, i2), this.applyMatrix4(Fn), this;
  }
  scale(t2, e2, i2) {
    return Fn.makeScale(t2, e2, i2), this.applyMatrix4(Fn), this;
  }
  lookAt(t2) {
    return Ln.lookAt(t2), Ln.updateMatrix(), this.applyMatrix4(Ln.matrix), this;
  }
  center() {
    return this.computeBoundingBox(), this.boundingBox.getCenter(En).negate(), this.translate(En.x, En.y, En.z), this;
  }
  setFromPoints(t2) {
    const e2 = this.getAttribute("position");
    if (void 0 === e2) {
      const e3 = [];
      for (let i2 = 0, s2 = t2.length; i2 < s2; i2++) {
        const s3 = t2[i2];
        e3.push(s3.x, s3.y, s3.z || 0);
      }
      this.setAttribute("position", new Nn(e3, 3));
    } else {
      const i2 = Math.min(t2.length, e2.count);
      for (let s2 = 0; s2 < i2; s2++) {
        const i3 = t2[s2];
        e2.setXYZ(s2, i3.x, i3.y, i3.z || 0);
      }
      t2.length > e2.count && ss("BufferGeometry: Buffer size too small for points data. Use .dispose() and create a new geometry."), e2.needsUpdate = true;
    }
    return this;
  }
  computeBoundingBox() {
    null === this.boundingBox && (this.boundingBox = new Ys());
    const t2 = this.attributes.position, e2 = this.morphAttributes.position;
    if (t2 && t2.isGLBufferAttribute) return rs("BufferGeometry.computeBoundingBox(): GLBufferAttribute requires a manual bounding box.", this), void this.boundingBox.set(new ws(-1 / 0, -1 / 0, -1 / 0), new ws(1 / 0, 1 / 0, 1 / 0));
    if (void 0 !== t2) {
      if (this.boundingBox.setFromBufferAttribute(t2), e2) for (let t3 = 0, i2 = e2.length; t3 < i2; t3++) {
        const i3 = e2[t3];
        jn.setFromBufferAttribute(i3), this.morphTargetsRelative ? (Un.addVectors(this.boundingBox.min, jn.min), this.boundingBox.expandByPoint(Un), Un.addVectors(this.boundingBox.max, jn.max), this.boundingBox.expandByPoint(Un)) : (this.boundingBox.expandByPoint(jn.min), this.boundingBox.expandByPoint(jn.max));
      }
    } else this.boundingBox.makeEmpty();
    (isNaN(this.boundingBox.min.x) || isNaN(this.boundingBox.min.y) || isNaN(this.boundingBox.min.z)) && rs('BufferGeometry.computeBoundingBox(): Computed min/max have NaN values. The "position" attribute is likely to have NaN values.', this);
  }
  computeBoundingSphere() {
    null === this.boundingSphere && (this.boundingSphere = new ur());
    const t2 = this.attributes.position, e2 = this.morphAttributes.position;
    if (t2 && t2.isGLBufferAttribute) return rs("BufferGeometry.computeBoundingSphere(): GLBufferAttribute requires a manual bounding sphere.", this), void this.boundingSphere.set(new ws(), 1 / 0);
    if (t2) {
      const i2 = this.boundingSphere.center;
      if (jn.setFromBufferAttribute(t2), e2) for (let t3 = 0, i3 = e2.length; t3 < i3; t3++) {
        const i4 = e2[t3];
        Dn.setFromBufferAttribute(i4), this.morphTargetsRelative ? (Un.addVectors(jn.min, Dn.min), jn.expandByPoint(Un), Un.addVectors(jn.max, Dn.max), jn.expandByPoint(Un)) : (jn.expandByPoint(Dn.min), jn.expandByPoint(Dn.max));
      }
      jn.getCenter(i2);
      let s2 = 0;
      for (let e3 = 0, r2 = t2.count; e3 < r2; e3++) Un.fromBufferAttribute(t2, e3), s2 = Math.max(s2, i2.distanceToSquared(Un));
      if (e2) for (let r2 = 0, n2 = e2.length; r2 < n2; r2++) {
        const n3 = e2[r2], a2 = this.morphTargetsRelative;
        for (let e3 = 0, r3 = n3.count; e3 < r3; e3++) Un.fromBufferAttribute(n3, e3), a2 && (En.fromBufferAttribute(t2, e3), Un.add(En)), s2 = Math.max(s2, i2.distanceToSquared(Un));
      }
      this.boundingSphere.radius = Math.sqrt(s2), isNaN(this.boundingSphere.radius) && rs('BufferGeometry.computeBoundingSphere(): Computed radius is NaN. The "position" attribute is likely to have NaN values.', this);
    }
  }
  computeTangents() {
    const t2 = this.index, e2 = this.attributes;
    if (null === t2 || void 0 === e2.position || void 0 === e2.normal || void 0 === e2.uv) return void rs("BufferGeometry: .computeTangents() failed. Missing required attributes (index, position, normal or uv)");
    const i2 = e2.position, s2 = e2.normal, r2 = e2.uv;
    false === this.hasAttribute("tangent") && this.setAttribute("tangent", new Tn(new Float32Array(4 * i2.count), 4));
    const n2 = this.getAttribute("tangent"), a2 = [], o2 = [];
    for (let t3 = 0; t3 < i2.count; t3++) a2[t3] = new ws(), o2[t3] = new ws();
    const h2 = new ws(), l2 = new ws(), c2 = new ws(), u2 = new bs(), d2 = new bs(), p2 = new bs(), m2 = new ws(), y2 = new ws();
    function g2(t3, e3, s3) {
      h2.fromBufferAttribute(i2, t3), l2.fromBufferAttribute(i2, e3), c2.fromBufferAttribute(i2, s3), u2.fromBufferAttribute(r2, t3), d2.fromBufferAttribute(r2, e3), p2.fromBufferAttribute(r2, s3), l2.sub(h2), c2.sub(h2), d2.sub(u2), p2.sub(u2);
      const n3 = 1 / (d2.x * p2.y - p2.x * d2.y);
      isFinite(n3) && (m2.copy(l2).multiplyScalar(p2.y).addScaledVector(c2, -d2.y).multiplyScalar(n3), y2.copy(c2).multiplyScalar(d2.x).addScaledVector(l2, -p2.x).multiplyScalar(n3), a2[t3].add(m2), a2[e3].add(m2), a2[s3].add(m2), o2[t3].add(y2), o2[e3].add(y2), o2[s3].add(y2));
    }
    let f2 = this.groups;
    0 === f2.length && (f2 = [{ start: 0, count: t2.count }]);
    for (let e3 = 0, i3 = f2.length; e3 < i3; ++e3) {
      const i4 = f2[e3], s3 = i4.start;
      for (let e4 = s3, r3 = s3 + i4.count; e4 < r3; e4 += 3) g2(t2.getX(e4 + 0), t2.getX(e4 + 1), t2.getX(e4 + 2));
    }
    const x2 = new ws(), b2 = new ws(), v2 = new ws(), w2 = new ws();
    function M2(t3) {
      v2.fromBufferAttribute(s2, t3), w2.copy(v2);
      const e3 = a2[t3];
      x2.copy(e3), x2.sub(v2.multiplyScalar(v2.dot(e3))).normalize(), b2.crossVectors(w2, e3);
      const i3 = b2.dot(o2[t3]) < 0 ? -1 : 1;
      n2.setXYZW(t3, x2.x, x2.y, x2.z, i3);
    }
    for (let e3 = 0, i3 = f2.length; e3 < i3; ++e3) {
      const i4 = f2[e3], s3 = i4.start;
      for (let e4 = s3, r3 = s3 + i4.count; e4 < r3; e4 += 3) M2(t2.getX(e4 + 0)), M2(t2.getX(e4 + 1)), M2(t2.getX(e4 + 2));
    }
  }
  computeVertexNormals() {
    const t2 = this.index, e2 = this.getAttribute("position");
    if (void 0 !== e2) {
      let i2 = this.getAttribute("normal");
      if (void 0 === i2) i2 = new Tn(new Float32Array(3 * e2.count), 3), this.setAttribute("normal", i2);
      else for (let t3 = 0, e3 = i2.count; t3 < e3; t3++) i2.setXYZ(t3, 0, 0, 0);
      const s2 = new ws(), r2 = new ws(), n2 = new ws(), a2 = new ws(), o2 = new ws(), h2 = new ws(), l2 = new ws(), c2 = new ws();
      if (t2) for (let u2 = 0, d2 = t2.count; u2 < d2; u2 += 3) {
        const d3 = t2.getX(u2 + 0), p2 = t2.getX(u2 + 1), m2 = t2.getX(u2 + 2);
        s2.fromBufferAttribute(e2, d3), r2.fromBufferAttribute(e2, p2), n2.fromBufferAttribute(e2, m2), l2.subVectors(n2, r2), c2.subVectors(s2, r2), l2.cross(c2), a2.fromBufferAttribute(i2, d3), o2.fromBufferAttribute(i2, p2), h2.fromBufferAttribute(i2, m2), a2.add(l2), o2.add(l2), h2.add(l2), i2.setXYZ(d3, a2.x, a2.y, a2.z), i2.setXYZ(p2, o2.x, o2.y, o2.z), i2.setXYZ(m2, h2.x, h2.y, h2.z);
      }
      else for (let t3 = 0, a3 = e2.count; t3 < a3; t3 += 3) s2.fromBufferAttribute(e2, t3 + 0), r2.fromBufferAttribute(e2, t3 + 1), n2.fromBufferAttribute(e2, t3 + 2), l2.subVectors(n2, r2), c2.subVectors(s2, r2), l2.cross(c2), i2.setXYZ(t3 + 0, l2.x, l2.y, l2.z), i2.setXYZ(t3 + 1, l2.x, l2.y, l2.z), i2.setXYZ(t3 + 2, l2.x, l2.y, l2.z);
      this.normalizeNormals(), i2.needsUpdate = true;
    }
  }
  normalizeNormals() {
    const t2 = this.attributes.normal;
    for (let e2 = 0, i2 = t2.count; e2 < i2; e2++) Un.fromBufferAttribute(t2, e2), Un.normalize(), t2.setXYZ(e2, Un.x, Un.y, Un.z);
  }
  toNonIndexed() {
    function t2(t3, e3) {
      const i3 = t3.array, s3 = t3.itemSize, r3 = t3.normalized, n3 = new i3.constructor(e3.length * s3);
      let a2 = 0, o2 = 0;
      for (let r4 = 0, h2 = e3.length; r4 < h2; r4++) {
        a2 = t3.isInterleavedBufferAttribute ? e3[r4] * t3.data.stride + t3.offset : e3[r4] * s3;
        for (let t4 = 0; t4 < s3; t4++) n3[o2++] = i3[a2++];
      }
      return new Tn(n3, s3, r3);
    }
    if (null === this.index) return ss("BufferGeometry.toNonIndexed(): BufferGeometry is already non-indexed."), this;
    const e2 = new _Wn(), i2 = this.index.array, s2 = this.attributes;
    for (const r3 in s2) {
      const n3 = t2(s2[r3], i2);
      e2.setAttribute(r3, n3);
    }
    const r2 = this.morphAttributes;
    for (const s3 in r2) {
      const n3 = [], a2 = r2[s3];
      for (let e3 = 0, s4 = a2.length; e3 < s4; e3++) {
        const s5 = t2(a2[e3], i2);
        n3.push(s5);
      }
      e2.morphAttributes[s3] = n3;
    }
    e2.morphTargetsRelative = this.morphTargetsRelative;
    const n2 = this.groups;
    for (let t3 = 0, i3 = n2.length; t3 < i3; t3++) {
      const i4 = n2[t3];
      e2.addGroup(i4.start, i4.count, i4.materialIndex);
    }
    return e2;
  }
  toJSON() {
    const t2 = { metadata: { version: 4.7, type: "BufferGeometry", generator: "BufferGeometry.toJSON" } };
    if (t2.uuid = this.uuid, t2.type = this.type, "" !== this.name && (t2.name = this.name), Object.keys(this.userData).length > 0 && (t2.userData = this.userData), void 0 !== this.parameters) {
      const e3 = this.parameters;
      for (const i3 in e3) void 0 !== e3[i3] && (t2[i3] = e3[i3]);
      return t2;
    }
    t2.data = { attributes: {} };
    const e2 = this.index;
    null !== e2 && (t2.data.index = { type: e2.array.constructor.name, array: Array.prototype.slice.call(e2.array) });
    const i2 = this.attributes;
    for (const e3 in i2) {
      const s3 = i2[e3];
      t2.data.attributes[e3] = s3.toJSON(t2.data);
    }
    const s2 = {};
    let r2 = false;
    for (const e3 in this.morphAttributes) {
      const i3 = this.morphAttributes[e3], n3 = [];
      for (let e4 = 0, s3 = i3.length; e4 < s3; e4++) {
        const s4 = i3[e4];
        n3.push(s4.toJSON(t2.data));
      }
      n3.length > 0 && (s2[e3] = n3, r2 = true);
    }
    r2 && (t2.data.morphAttributes = s2, t2.data.morphTargetsRelative = this.morphTargetsRelative);
    const n2 = this.groups;
    n2.length > 0 && (t2.data.groups = JSON.parse(JSON.stringify(n2)));
    const a2 = this.boundingSphere;
    return null !== a2 && (t2.data.boundingSphere = a2.toJSON()), t2;
  }
  clone() {
    return new this.constructor().copy(this);
  }
  copy(t2) {
    this.index = null, this.attributes = {}, this.morphAttributes = {}, this.groups = [], this.boundingBox = null, this.boundingSphere = null;
    const e2 = {};
    this.name = t2.name;
    const i2 = t2.index;
    null !== i2 && this.setIndex(i2.clone());
    const s2 = t2.attributes;
    for (const t3 in s2) {
      const i3 = s2[t3];
      this.setAttribute(t3, i3.clone(e2));
    }
    const r2 = t2.morphAttributes;
    for (const t3 in r2) {
      const i3 = [], s3 = r2[t3];
      for (let t4 = 0, r3 = s3.length; t4 < r3; t4++) i3.push(s3[t4].clone(e2));
      this.morphAttributes[t3] = i3;
    }
    this.morphTargetsRelative = t2.morphTargetsRelative;
    const n2 = t2.groups;
    for (let t3 = 0, e3 = n2.length; t3 < e3; t3++) {
      const e4 = n2[t3];
      this.addGroup(e4.start, e4.count, e4.materialIndex);
    }
    const a2 = t2.boundingBox;
    null !== a2 && (this.boundingBox = a2.clone());
    const o2 = t2.boundingSphere;
    return null !== o2 && (this.boundingSphere = o2.clone()), this.drawRange.start = t2.drawRange.start, this.drawRange.count = t2.drawRange.count, this.userData = t2.userData, this;
  }
  dispose() {
    this.dispatchEvent({ type: "dispose" });
  }
};
var qn = new vr();
var Jn = new br();
var Xn = new ur();
var Yn = new ws();
var Zn = new ws();
var Hn = new ws();
var Gn = new ws();
var $n = new ws();
var Qn = new ws();
var Kn = new ws();
var ta = new ws();
var ea = class extends Yr {
  constructor(t2 = new Wn(), e2 = new fn()) {
    super(), this.isMesh = true, this.type = "Mesh", this.geometry = t2, this.material = e2, this.morphTargetDictionary = void 0, this.morphTargetInfluences = void 0, this.count = 1, this.updateMorphTargets();
  }
  copy(t2, e2) {
    return super.copy(t2, e2), void 0 !== t2.morphTargetInfluences && (this.morphTargetInfluences = t2.morphTargetInfluences.slice()), void 0 !== t2.morphTargetDictionary && (this.morphTargetDictionary = Object.assign({}, t2.morphTargetDictionary)), this.material = Array.isArray(t2.material) ? t2.material.slice() : t2.material, this.geometry = t2.geometry, this;
  }
  updateMorphTargets() {
    const t2 = this.geometry.morphAttributes, e2 = Object.keys(t2);
    if (e2.length > 0) {
      const i2 = t2[e2[0]];
      if (void 0 !== i2) {
        this.morphTargetInfluences = [], this.morphTargetDictionary = {};
        for (let t3 = 0, e3 = i2.length; t3 < e3; t3++) {
          const e4 = i2[t3].name || String(t3);
          this.morphTargetInfluences.push(0), this.morphTargetDictionary[e4] = t3;
        }
      }
    }
  }
  getVertexPosition(t2, e2) {
    const i2 = this.geometry, s2 = i2.attributes.position, r2 = i2.morphAttributes.position, n2 = i2.morphTargetsRelative;
    e2.fromBufferAttribute(s2, t2);
    const a2 = this.morphTargetInfluences;
    if (r2 && a2) {
      Qn.set(0, 0, 0);
      for (let i3 = 0, s3 = r2.length; i3 < s3; i3++) {
        const s4 = a2[i3], o2 = r2[i3];
        0 !== s4 && ($n.fromBufferAttribute(o2, t2), n2 ? Qn.addScaledVector($n, s4) : Qn.addScaledVector($n.sub(e2), s4));
      }
      e2.add(Qn);
    }
    return e2;
  }
  raycast(t2, e2) {
    const i2 = this.geometry, s2 = this.material, r2 = this.matrixWorld;
    if (void 0 !== s2) {
      if (null === i2.boundingSphere && i2.computeBoundingSphere(), Xn.copy(i2.boundingSphere), Xn.applyMatrix4(r2), Jn.copy(t2.ray).recast(t2.near), false === Xn.containsPoint(Jn.origin)) {
        if (null === Jn.intersectSphere(Xn, Yn)) return;
        if (Jn.origin.distanceToSquared(Yn) > (t2.far - t2.near) ** 2) return;
      }
      qn.copy(r2).invert(), Jn.copy(t2.ray).applyMatrix4(qn), null !== i2.boundingBox && false === Jn.intersectsBox(i2.boundingBox) || this._computeIntersections(t2, e2, Jn);
    }
  }
  _computeIntersections(t2, e2, i2) {
    let s2;
    const r2 = this.geometry, n2 = this.material, a2 = r2.index, o2 = r2.attributes.position, h2 = r2.attributes.uv, l2 = r2.attributes.uv1, c2 = r2.attributes.normal, u2 = r2.groups, d2 = r2.drawRange;
    if (null !== a2) if (Array.isArray(n2)) for (let r3 = 0, o3 = u2.length; r3 < o3; r3++) {
      const o4 = u2[r3], p2 = n2[o4.materialIndex];
      for (let r4 = Math.max(o4.start, d2.start), n3 = Math.min(a2.count, Math.min(o4.start + o4.count, d2.start + d2.count)); r4 < n3; r4 += 3) {
        s2 = ia(this, p2, t2, i2, h2, l2, c2, a2.getX(r4), a2.getX(r4 + 1), a2.getX(r4 + 2)), s2 && (s2.faceIndex = Math.floor(r4 / 3), s2.face.materialIndex = o4.materialIndex, e2.push(s2));
      }
    }
    else {
      for (let r3 = Math.max(0, d2.start), o3 = Math.min(a2.count, d2.start + d2.count); r3 < o3; r3 += 3) {
        s2 = ia(this, n2, t2, i2, h2, l2, c2, a2.getX(r3), a2.getX(r3 + 1), a2.getX(r3 + 2)), s2 && (s2.faceIndex = Math.floor(r3 / 3), e2.push(s2));
      }
    }
    else if (void 0 !== o2) if (Array.isArray(n2)) for (let r3 = 0, a3 = u2.length; r3 < a3; r3++) {
      const a4 = u2[r3], p2 = n2[a4.materialIndex];
      for (let r4 = Math.max(a4.start, d2.start), n3 = Math.min(o2.count, Math.min(a4.start + a4.count, d2.start + d2.count)); r4 < n3; r4 += 3) {
        s2 = ia(this, p2, t2, i2, h2, l2, c2, r4, r4 + 1, r4 + 2), s2 && (s2.faceIndex = Math.floor(r4 / 3), s2.face.materialIndex = a4.materialIndex, e2.push(s2));
      }
    }
    else {
      for (let r3 = Math.max(0, d2.start), a3 = Math.min(o2.count, d2.start + d2.count); r3 < a3; r3 += 3) {
        s2 = ia(this, n2, t2, i2, h2, l2, c2, r3, r3 + 1, r3 + 2), s2 && (s2.faceIndex = Math.floor(r3 / 3), e2.push(s2));
      }
    }
  }
};
function ia(t2, e2, i2, s2, r2, n2, a2, o2, h2, l2) {
  t2.getVertexPosition(o2, Zn), t2.getVertexPosition(h2, Hn), t2.getVertexPosition(l2, Gn);
  const c2 = (function(t3, e3, i3, s3, r3, n3, a3, o3) {
    let h3;
    if (h3 = 1 === e3.side ? s3.intersectTriangle(a3, n3, r3, true, o3) : s3.intersectTriangle(r3, n3, a3, 0 === e3.side, o3), null === h3) return null;
    ta.copy(o3), ta.applyMatrix4(t3.matrixWorld);
    const l3 = i3.ray.origin.distanceTo(ta);
    return l3 < i3.near || l3 > i3.far ? null : { distance: l3, point: ta.clone(), object: t3 };
  })(t2, e2, i2, s2, Zn, Hn, Gn, Kn);
  if (c2) {
    const t3 = new ws();
    hn.getBarycoord(Kn, Zn, Hn, Gn, t3), r2 && (c2.uv = hn.getInterpolatedAttribute(r2, o2, h2, l2, t3, new bs())), n2 && (c2.uv1 = hn.getInterpolatedAttribute(n2, o2, h2, l2, t3, new bs())), a2 && (c2.normal = hn.getInterpolatedAttribute(a2, o2, h2, l2, t3, new ws()), c2.normal.dot(s2.direction) > 0 && c2.normal.multiplyScalar(-1));
    const e3 = { a: o2, b: h2, c: l2, normal: new ws(), materialIndex: 0 };
    hn.getNormal(Zn, Hn, Gn, e3.normal), c2.face = e3, c2.barycoord = t3;
  }
  return c2;
}
var sa = class _sa extends Wn {
  constructor(t2 = 1, e2 = 1, i2 = 1, s2 = 1, r2 = 1, n2 = 1) {
    super(), this.type = "BoxGeometry", this.parameters = { width: t2, height: e2, depth: i2, widthSegments: s2, heightSegments: r2, depthSegments: n2 };
    const a2 = this;
    s2 = Math.floor(s2), r2 = Math.floor(r2), n2 = Math.floor(n2);
    const o2 = [], h2 = [], l2 = [], c2 = [];
    let u2 = 0, d2 = 0;
    function p2(t3, e3, i3, s3, r3, n3, p3, m2, y2, g2, f2) {
      const x2 = n3 / y2, b2 = p3 / g2, v2 = n3 / 2, w2 = p3 / 2, M2 = m2 / 2, S2 = y2 + 1, _2 = g2 + 1;
      let A2 = 0, T2 = 0;
      const z2 = new ws();
      for (let n4 = 0; n4 < _2; n4++) {
        const a3 = n4 * b2 - w2;
        for (let o3 = 0; o3 < S2; o3++) {
          const u3 = o3 * x2 - v2;
          z2[t3] = u3 * s3, z2[e3] = a3 * r3, z2[i3] = M2, h2.push(z2.x, z2.y, z2.z), z2[t3] = 0, z2[e3] = 0, z2[i3] = m2 > 0 ? 1 : -1, l2.push(z2.x, z2.y, z2.z), c2.push(o3 / y2), c2.push(1 - n4 / g2), A2 += 1;
        }
      }
      for (let t4 = 0; t4 < g2; t4++) for (let e4 = 0; e4 < y2; e4++) {
        const i4 = u2 + e4 + S2 * t4, s4 = u2 + e4 + S2 * (t4 + 1), r4 = u2 + (e4 + 1) + S2 * (t4 + 1), n4 = u2 + (e4 + 1) + S2 * t4;
        o2.push(i4, s4, n4), o2.push(s4, r4, n4), T2 += 6;
      }
      a2.addGroup(d2, T2, f2), d2 += T2, u2 += A2;
    }
    p2("z", "y", "x", -1, -1, i2, e2, t2, n2, r2, 0), p2("z", "y", "x", 1, -1, i2, e2, -t2, n2, r2, 1), p2("x", "z", "y", 1, 1, t2, i2, e2, s2, n2, 2), p2("x", "z", "y", 1, -1, t2, i2, -e2, s2, n2, 3), p2("x", "y", "z", 1, -1, t2, e2, i2, s2, r2, 4), p2("x", "y", "z", -1, -1, t2, e2, -i2, s2, r2, 5), this.setIndex(o2), this.setAttribute("position", new Nn(h2, 3)), this.setAttribute("normal", new Nn(l2, 3)), this.setAttribute("uv", new Nn(c2, 2));
  }
  copy(t2) {
    return super.copy(t2), this.parameters = Object.assign({}, t2.parameters), this;
  }
  static fromJSON(t2) {
    return new _sa(t2.width, t2.height, t2.depth, t2.widthSegments, t2.heightSegments, t2.depthSegments);
  }
};
function ra(t2) {
  const e2 = {};
  for (const i2 in t2) {
    e2[i2] = {};
    for (const s2 in t2[i2]) {
      const r2 = t2[i2][s2];
      r2 && (r2.isColor || r2.isMatrix3 || r2.isMatrix4 || r2.isVector2 || r2.isVector3 || r2.isVector4 || r2.isTexture || r2.isQuaternion) ? r2.isRenderTargetTexture ? (ss("UniformsUtils: Textures of render targets cannot be cloned via cloneUniforms() or mergeUniforms()."), e2[i2][s2] = null) : e2[i2][s2] = r2.clone() : Array.isArray(r2) ? e2[i2][s2] = r2.slice() : e2[i2][s2] = r2;
    }
  }
  return e2;
}
function na(t2) {
  const e2 = {};
  for (let i2 = 0; i2 < t2.length; i2++) {
    const s2 = ra(t2[i2]);
    for (const t3 in s2) e2[t3] = s2[t3];
  }
  return e2;
}
function aa(t2) {
  const e2 = t2.getRenderTarget();
  return null === e2 ? t2.outputColorSpace : true === e2.isXRRenderTarget ? e2.texture.colorSpace : Is.workingColorSpace;
}
var oa = { clone: ra, merge: na };
var ha = class extends gn {
  constructor(t2) {
    super(), this.isShaderMaterial = true, this.type = "ShaderMaterial", this.defines = {}, this.uniforms = {}, this.uniformsGroups = [], this.vertexShader = "void main() {\n	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );\n}", this.fragmentShader = "void main() {\n	gl_FragColor = vec4( 1.0, 0.0, 0.0, 1.0 );\n}", this.linewidth = 1, this.wireframe = false, this.wireframeLinewidth = 1, this.fog = false, this.lights = false, this.clipping = false, this.forceSinglePass = true, this.extensions = { clipCullDistance: false, multiDraw: false }, this.defaultAttributeValues = { color: [1, 1, 1], uv: [0, 0], uv1: [0, 0] }, this.index0AttributeName = void 0, this.uniformsNeedUpdate = false, this.glslVersion = null, void 0 !== t2 && this.setValues(t2);
  }
  copy(t2) {
    return super.copy(t2), this.fragmentShader = t2.fragmentShader, this.vertexShader = t2.vertexShader, this.uniforms = ra(t2.uniforms), this.uniformsGroups = (function(t3) {
      const e2 = [];
      for (let i2 = 0; i2 < t3.length; i2++) e2.push(t3[i2].clone());
      return e2;
    })(t2.uniformsGroups), this.defines = Object.assign({}, t2.defines), this.wireframe = t2.wireframe, this.wireframeLinewidth = t2.wireframeLinewidth, this.fog = t2.fog, this.lights = t2.lights, this.clipping = t2.clipping, this.extensions = Object.assign({}, t2.extensions), this.glslVersion = t2.glslVersion, this.defaultAttributeValues = Object.assign({}, t2.defaultAttributeValues), this.index0AttributeName = t2.index0AttributeName, this.uniformsNeedUpdate = t2.uniformsNeedUpdate, this;
  }
  toJSON(t2) {
    const e2 = super.toJSON(t2);
    e2.glslVersion = this.glslVersion, e2.uniforms = {};
    for (const i3 in this.uniforms) {
      const s2 = this.uniforms[i3].value;
      s2 && s2.isTexture ? e2.uniforms[i3] = { type: "t", value: s2.toJSON(t2).uuid } : s2 && s2.isColor ? e2.uniforms[i3] = { type: "c", value: s2.getHex() } : s2 && s2.isVector2 ? e2.uniforms[i3] = { type: "v2", value: s2.toArray() } : s2 && s2.isVector3 ? e2.uniforms[i3] = { type: "v3", value: s2.toArray() } : s2 && s2.isVector4 ? e2.uniforms[i3] = { type: "v4", value: s2.toArray() } : s2 && s2.isMatrix3 ? e2.uniforms[i3] = { type: "m3", value: s2.toArray() } : s2 && s2.isMatrix4 ? e2.uniforms[i3] = { type: "m4", value: s2.toArray() } : e2.uniforms[i3] = { value: s2 };
    }
    Object.keys(this.defines).length > 0 && (e2.defines = this.defines), e2.vertexShader = this.vertexShader, e2.fragmentShader = this.fragmentShader, e2.lights = this.lights, e2.clipping = this.clipping;
    const i2 = {};
    for (const t3 in this.extensions) true === this.extensions[t3] && (i2[t3] = true);
    return Object.keys(i2).length > 0 && (e2.extensions = i2), e2;
  }
};
var la = class extends Yr {
  constructor() {
    super(), this.isCamera = true, this.type = "Camera", this.matrixWorldInverse = new vr(), this.projectionMatrix = new vr(), this.projectionMatrixInverse = new vr(), this.coordinateSystem = Di, this._reversedDepth = false;
  }
  get reversedDepth() {
    return this._reversedDepth;
  }
  copy(t2, e2) {
    return super.copy(t2, e2), this.matrixWorldInverse.copy(t2.matrixWorldInverse), this.projectionMatrix.copy(t2.projectionMatrix), this.projectionMatrixInverse.copy(t2.projectionMatrixInverse), this.coordinateSystem = t2.coordinateSystem, this;
  }
  getWorldDirection(t2) {
    return super.getWorldDirection(t2).negate();
  }
  updateMatrixWorld(t2) {
    super.updateMatrixWorld(t2), this.matrixWorldInverse.copy(this.matrixWorld).invert();
  }
  updateWorldMatrix(t2, e2) {
    super.updateWorldMatrix(t2, e2), this.matrixWorldInverse.copy(this.matrixWorld).invert();
  }
  clone() {
    return new this.constructor().copy(this);
  }
};
var ca = new ws();
var ua = new bs();
var da = new bs();
var pa = class extends la {
  constructor(t2 = 50, e2 = 1, i2 = 0.1, s2 = 2e3) {
    super(), this.isPerspectiveCamera = true, this.type = "PerspectiveCamera", this.fov = t2, this.zoom = 1, this.near = i2, this.far = s2, this.focus = 10, this.aspect = e2, this.view = null, this.filmGauge = 35, this.filmOffset = 0, this.updateProjectionMatrix();
  }
  copy(t2, e2) {
    return super.copy(t2, e2), this.fov = t2.fov, this.zoom = t2.zoom, this.near = t2.near, this.far = t2.far, this.focus = t2.focus, this.aspect = t2.aspect, this.view = null === t2.view ? null : Object.assign({}, t2.view), this.filmGauge = t2.filmGauge, this.filmOffset = t2.filmOffset, this;
  }
  setFocalLength(t2) {
    const e2 = 0.5 * this.getFilmHeight() / t2;
    this.fov = 2 * us * Math.atan(e2), this.updateProjectionMatrix();
  }
  getFocalLength() {
    const t2 = Math.tan(0.5 * cs * this.fov);
    return 0.5 * this.getFilmHeight() / t2;
  }
  getEffectiveFOV() {
    return 2 * us * Math.atan(Math.tan(0.5 * cs * this.fov) / this.zoom);
  }
  getFilmWidth() {
    return this.filmGauge * Math.min(this.aspect, 1);
  }
  getFilmHeight() {
    return this.filmGauge / Math.max(this.aspect, 1);
  }
  getViewBounds(t2, e2, i2) {
    ca.set(-1, -1, 0.5).applyMatrix4(this.projectionMatrixInverse), e2.set(ca.x, ca.y).multiplyScalar(-t2 / ca.z), ca.set(1, 1, 0.5).applyMatrix4(this.projectionMatrixInverse), i2.set(ca.x, ca.y).multiplyScalar(-t2 / ca.z);
  }
  getViewSize(t2, e2) {
    return this.getViewBounds(t2, ua, da), e2.subVectors(da, ua);
  }
  setViewOffset(t2, e2, i2, s2, r2, n2) {
    this.aspect = t2 / e2, null === this.view && (this.view = { enabled: true, fullWidth: 1, fullHeight: 1, offsetX: 0, offsetY: 0, width: 1, height: 1 }), this.view.enabled = true, this.view.fullWidth = t2, this.view.fullHeight = e2, this.view.offsetX = i2, this.view.offsetY = s2, this.view.width = r2, this.view.height = n2, this.updateProjectionMatrix();
  }
  clearViewOffset() {
    null !== this.view && (this.view.enabled = false), this.updateProjectionMatrix();
  }
  updateProjectionMatrix() {
    const t2 = this.near;
    let e2 = t2 * Math.tan(0.5 * cs * this.fov) / this.zoom, i2 = 2 * e2, s2 = this.aspect * i2, r2 = -0.5 * s2;
    const n2 = this.view;
    if (null !== this.view && this.view.enabled) {
      const t3 = n2.fullWidth, a3 = n2.fullHeight;
      r2 += n2.offsetX * s2 / t3, e2 -= n2.offsetY * i2 / a3, s2 *= n2.width / t3, i2 *= n2.height / a3;
    }
    const a2 = this.filmOffset;
    0 !== a2 && (r2 += t2 * a2 / this.getFilmWidth()), this.projectionMatrix.makePerspective(r2, r2 + s2, e2, e2 - i2, t2, this.far, this.coordinateSystem, this.reversedDepth), this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }
  toJSON(t2) {
    const e2 = super.toJSON(t2);
    return e2.object.fov = this.fov, e2.object.zoom = this.zoom, e2.object.near = this.near, e2.object.far = this.far, e2.object.focus = this.focus, e2.object.aspect = this.aspect, null !== this.view && (e2.object.view = Object.assign({}, this.view)), e2.object.filmGauge = this.filmGauge, e2.object.filmOffset = this.filmOffset, e2;
  }
};
var ma = -90;
var ya = class extends Yr {
  constructor(t2, e2, i2) {
    super(), this.type = "CubeCamera", this.renderTarget = i2, this.coordinateSystem = null, this.activeMipmapLevel = 0;
    const s2 = new pa(ma, 1, t2, e2);
    s2.layers = this.layers, this.add(s2);
    const r2 = new pa(ma, 1, t2, e2);
    r2.layers = this.layers, this.add(r2);
    const n2 = new pa(ma, 1, t2, e2);
    n2.layers = this.layers, this.add(n2);
    const a2 = new pa(ma, 1, t2, e2);
    a2.layers = this.layers, this.add(a2);
    const o2 = new pa(ma, 1, t2, e2);
    o2.layers = this.layers, this.add(o2);
    const h2 = new pa(ma, 1, t2, e2);
    h2.layers = this.layers, this.add(h2);
  }
  updateCoordinateSystem() {
    const t2 = this.coordinateSystem, e2 = this.children.concat(), [i2, s2, r2, n2, a2, o2] = e2;
    for (const t3 of e2) this.remove(t3);
    if (t2 === Di) i2.up.set(0, 1, 0), i2.lookAt(1, 0, 0), s2.up.set(0, 1, 0), s2.lookAt(-1, 0, 0), r2.up.set(0, 0, -1), r2.lookAt(0, 1, 0), n2.up.set(0, 0, 1), n2.lookAt(0, -1, 0), a2.up.set(0, 1, 0), a2.lookAt(0, 0, 1), o2.up.set(0, 1, 0), o2.lookAt(0, 0, -1);
    else {
      if (t2 !== Ui) throw new Error("THREE.CubeCamera.updateCoordinateSystem(): Invalid coordinate system: " + t2);
      i2.up.set(0, -1, 0), i2.lookAt(-1, 0, 0), s2.up.set(0, -1, 0), s2.lookAt(1, 0, 0), r2.up.set(0, 0, 1), r2.lookAt(0, 1, 0), n2.up.set(0, 0, -1), n2.lookAt(0, -1, 0), a2.up.set(0, -1, 0), a2.lookAt(0, 0, 1), o2.up.set(0, -1, 0), o2.lookAt(0, 0, -1);
    }
    for (const t3 of e2) this.add(t3), t3.updateMatrixWorld();
  }
  update(t2, e2) {
    null === this.parent && this.updateMatrixWorld();
    const { renderTarget: i2, activeMipmapLevel: s2 } = this;
    this.coordinateSystem !== t2.coordinateSystem && (this.coordinateSystem = t2.coordinateSystem, this.updateCoordinateSystem());
    const [r2, n2, a2, o2, h2, l2] = this.children, c2 = t2.getRenderTarget(), u2 = t2.getActiveCubeFace(), d2 = t2.getActiveMipmapLevel(), p2 = t2.xr.enabled;
    t2.xr.enabled = false;
    const m2 = i2.texture.generateMipmaps;
    i2.texture.generateMipmaps = false, t2.setRenderTarget(i2, 0, s2), t2.render(e2, r2), t2.setRenderTarget(i2, 1, s2), t2.render(e2, n2), t2.setRenderTarget(i2, 2, s2), t2.render(e2, a2), t2.setRenderTarget(i2, 3, s2), t2.render(e2, o2), t2.setRenderTarget(i2, 4, s2), t2.render(e2, h2), i2.texture.generateMipmaps = m2, t2.setRenderTarget(i2, 5, s2), t2.render(e2, l2), t2.setRenderTarget(c2, u2, d2), t2.xr.enabled = p2, i2.texture.needsPMREMUpdate = true;
  }
};
var ga = class extends Es {
  constructor(t2 = [], e2 = 301, i2, s2, r2, n2, a2, o2, h2, l2) {
    super(t2, e2, i2, s2, r2, n2, a2, o2, h2, l2), this.isCubeTexture = true, this.flipY = false;
  }
  get images() {
    return this.image;
  }
  set images(t2) {
    this.image = t2;
  }
};
var fa = class extends Us {
  constructor(t2 = 1, e2 = {}) {
    super(t2, t2, e2), this.isWebGLCubeRenderTarget = true;
    const i2 = { width: t2, height: t2, depth: 1 }, s2 = [i2, i2, i2, i2, i2, i2];
    this.texture = new ga(s2), this._setTextureOptions(e2), this.texture.isRenderTargetTexture = true;
  }
  fromEquirectangularTexture(t2, e2) {
    this.texture.type = e2.type, this.texture.colorSpace = e2.colorSpace, this.texture.generateMipmaps = e2.generateMipmaps, this.texture.minFilter = e2.minFilter, this.texture.magFilter = e2.magFilter;
    const i2 = { uniforms: { tEquirect: { value: null } }, vertexShader: "\n\n				varying vec3 vWorldDirection;\n\n				vec3 transformDirection( in vec3 dir, in mat4 matrix ) {\n\n					return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );\n\n				}\n\n				void main() {\n\n					vWorldDirection = transformDirection( position, modelMatrix );\n\n					#include <begin_vertex>\n					#include <project_vertex>\n\n				}\n			", fragmentShader: "\n\n				uniform sampler2D tEquirect;\n\n				varying vec3 vWorldDirection;\n\n				#include <common>\n\n				void main() {\n\n					vec3 direction = normalize( vWorldDirection );\n\n					vec2 sampleUV = equirectUv( direction );\n\n					gl_FragColor = texture2D( tEquirect, sampleUV );\n\n				}\n			" }, s2 = new sa(5, 5, 5), r2 = new ha({ name: "CubemapFromEquirect", uniforms: ra(i2.uniforms), vertexShader: i2.vertexShader, fragmentShader: i2.fragmentShader, side: 1, blending: 0 });
    r2.uniforms.tEquirect.value = e2;
    const n2 = new ea(s2, r2), a2 = e2.minFilter;
    e2.minFilter === _t && (e2.minFilter = wt);
    return new ya(1, 10, this).update(t2, n2), e2.minFilter = a2, n2.geometry.dispose(), n2.material.dispose(), this;
  }
  clear(t2, e2 = true, i2 = true, s2 = true) {
    const r2 = t2.getRenderTarget();
    for (let r3 = 0; r3 < 6; r3++) t2.setRenderTarget(this, r3), t2.clear(e2, i2, s2);
    t2.setRenderTarget(r2);
  }
};
var xa = class extends Yr {
  constructor() {
    super(), this.isGroup = true, this.type = "Group";
  }
};
var ba = { type: "move" };
var va = class {
  constructor() {
    this._targetRay = null, this._grip = null, this._hand = null;
  }
  getHandSpace() {
    return null === this._hand && (this._hand = new xa(), this._hand.matrixAutoUpdate = false, this._hand.visible = false, this._hand.joints = {}, this._hand.inputState = { pinching: false }), this._hand;
  }
  getTargetRaySpace() {
    return null === this._targetRay && (this._targetRay = new xa(), this._targetRay.matrixAutoUpdate = false, this._targetRay.visible = false, this._targetRay.hasLinearVelocity = false, this._targetRay.linearVelocity = new ws(), this._targetRay.hasAngularVelocity = false, this._targetRay.angularVelocity = new ws()), this._targetRay;
  }
  getGripSpace() {
    return null === this._grip && (this._grip = new xa(), this._grip.matrixAutoUpdate = false, this._grip.visible = false, this._grip.hasLinearVelocity = false, this._grip.linearVelocity = new ws(), this._grip.hasAngularVelocity = false, this._grip.angularVelocity = new ws()), this._grip;
  }
  dispatchEvent(t2) {
    return null !== this._targetRay && this._targetRay.dispatchEvent(t2), null !== this._grip && this._grip.dispatchEvent(t2), null !== this._hand && this._hand.dispatchEvent(t2), this;
  }
  connect(t2) {
    if (t2 && t2.hand) {
      const e2 = this._hand;
      if (e2) for (const i2 of t2.hand.values()) this._getHandJoint(e2, i2);
    }
    return this.dispatchEvent({ type: "connected", data: t2 }), this;
  }
  disconnect(t2) {
    return this.dispatchEvent({ type: "disconnected", data: t2 }), null !== this._targetRay && (this._targetRay.visible = false), null !== this._grip && (this._grip.visible = false), null !== this._hand && (this._hand.visible = false), this;
  }
  update(t2, e2, i2) {
    let s2 = null, r2 = null, n2 = null;
    const a2 = this._targetRay, o2 = this._grip, h2 = this._hand;
    if (t2 && "visible-blurred" !== e2.session.visibilityState) {
      if (h2 && t2.hand) {
        n2 = true;
        for (const s4 of t2.hand.values()) {
          const t3 = e2.getJointPose(s4, i2), r4 = this._getHandJoint(h2, s4);
          null !== t3 && (r4.matrix.fromArray(t3.transform.matrix), r4.matrix.decompose(r4.position, r4.rotation, r4.scale), r4.matrixWorldNeedsUpdate = true, r4.jointRadius = t3.radius), r4.visible = null !== t3;
        }
        const s3 = h2.joints["index-finger-tip"], r3 = h2.joints["thumb-tip"], a3 = s3.position.distanceTo(r3.position), o3 = 0.02, l2 = 5e-3;
        h2.inputState.pinching && a3 > o3 + l2 ? (h2.inputState.pinching = false, this.dispatchEvent({ type: "pinchend", handedness: t2.handedness, target: this })) : !h2.inputState.pinching && a3 <= o3 - l2 && (h2.inputState.pinching = true, this.dispatchEvent({ type: "pinchstart", handedness: t2.handedness, target: this }));
      } else null !== o2 && t2.gripSpace && (r2 = e2.getPose(t2.gripSpace, i2), null !== r2 && (o2.matrix.fromArray(r2.transform.matrix), o2.matrix.decompose(o2.position, o2.rotation, o2.scale), o2.matrixWorldNeedsUpdate = true, r2.linearVelocity ? (o2.hasLinearVelocity = true, o2.linearVelocity.copy(r2.linearVelocity)) : o2.hasLinearVelocity = false, r2.angularVelocity ? (o2.hasAngularVelocity = true, o2.angularVelocity.copy(r2.angularVelocity)) : o2.hasAngularVelocity = false));
      null !== a2 && (s2 = e2.getPose(t2.targetRaySpace, i2), null === s2 && null !== r2 && (s2 = r2), null !== s2 && (a2.matrix.fromArray(s2.transform.matrix), a2.matrix.decompose(a2.position, a2.rotation, a2.scale), a2.matrixWorldNeedsUpdate = true, s2.linearVelocity ? (a2.hasLinearVelocity = true, a2.linearVelocity.copy(s2.linearVelocity)) : a2.hasLinearVelocity = false, s2.angularVelocity ? (a2.hasAngularVelocity = true, a2.angularVelocity.copy(s2.angularVelocity)) : a2.hasAngularVelocity = false, this.dispatchEvent(ba)));
    }
    return null !== a2 && (a2.visible = null !== s2), null !== o2 && (o2.visible = null !== r2), null !== h2 && (h2.visible = null !== n2), this;
  }
  _getHandJoint(t2, e2) {
    if (void 0 === t2.joints[e2.jointName]) {
      const i2 = new xa();
      i2.matrixAutoUpdate = false, i2.visible = false, t2.joints[e2.jointName] = i2, t2.add(i2);
    }
    return t2.joints[e2.jointName];
  }
};
var Ma = class _Ma {
  constructor(t2, e2 = 1, i2 = 1e3) {
    this.isFog = true, this.name = "", this.color = new pn(t2), this.near = e2, this.far = i2;
  }
  clone() {
    return new _Ma(this.color, this.near, this.far);
  }
  toJSON() {
    return { type: "Fog", name: this.name, color: this.color.getHex(), near: this.near, far: this.far };
  }
};
var Sa = class extends Yr {
  constructor() {
    super(), this.isScene = true, this.type = "Scene", this.background = null, this.environment = null, this.fog = null, this.backgroundBlurriness = 0, this.backgroundIntensity = 1, this.backgroundRotation = new Br(), this.environmentIntensity = 1, this.environmentRotation = new Br(), this.overrideMaterial = null, "undefined" != typeof __THREE_DEVTOOLS__ && __THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe", { detail: this }));
  }
  copy(t2, e2) {
    return super.copy(t2, e2), null !== t2.background && (this.background = t2.background.clone()), null !== t2.environment && (this.environment = t2.environment.clone()), null !== t2.fog && (this.fog = t2.fog.clone()), this.backgroundBlurriness = t2.backgroundBlurriness, this.backgroundIntensity = t2.backgroundIntensity, this.backgroundRotation.copy(t2.backgroundRotation), this.environmentIntensity = t2.environmentIntensity, this.environmentRotation.copy(t2.environmentRotation), null !== t2.overrideMaterial && (this.overrideMaterial = t2.overrideMaterial.clone()), this.matrixAutoUpdate = t2.matrixAutoUpdate, this;
  }
  toJSON(t2) {
    const e2 = super.toJSON(t2);
    return null !== this.fog && (e2.object.fog = this.fog.toJSON()), this.backgroundBlurriness > 0 && (e2.object.backgroundBlurriness = this.backgroundBlurriness), 1 !== this.backgroundIntensity && (e2.object.backgroundIntensity = this.backgroundIntensity), e2.object.backgroundRotation = this.backgroundRotation.toArray(), 1 !== this.environmentIntensity && (e2.object.environmentIntensity = this.environmentIntensity), e2.object.environmentRotation = this.environmentRotation.toArray(), e2;
  }
};
var Aa = new ws();
var Ia = new ws();
var Ba = new ws();
var ka = new ws();
var Oa = new bs();
var Pa = new bs();
var Ra = new vr();
var Na = new ws();
var Va = new ws();
var Fa = new ws();
var La = new bs();
var Ea = new bs();
var ja = new bs();
var Wa = new ws();
var qa = new ws();
var Xa = new ws();
var Ya = new js();
var Za = new js();
var Ha = new ws();
var Ga = new vr();
var $a = new ws();
var Qa = new ur();
var Ka = new vr();
var to = new br();
var so = class extends Es {
  constructor(t2 = null, e2 = 1, i2 = 1, s2, r2, n2, a2, o2, h2 = 1003, l2 = 1003, c2, u2) {
    super(null, n2, a2, o2, h2, l2, s2, r2, c2, u2), this.isDataTexture = true, this.image = { data: t2, width: e2, height: i2 }, this.generateMipmaps = false, this.flipY = false, this.unpackAlignment = 1;
  }
};
var ro = new vr();
var no = new vr();
var ho = new vr();
var lo = new vr();
var uo = new Ys();
var po = new vr();
var mo = new ea();
var yo = new ur();
var fo = new ws();
var xo = new ws();
var bo = new _s();
var vo = class {
  constructor(t2 = new ws(1, 0, 0), e2 = 0) {
    this.isPlane = true, this.normal = t2, this.constant = e2;
  }
  set(t2, e2) {
    return this.normal.copy(t2), this.constant = e2, this;
  }
  setComponents(t2, e2, i2, s2) {
    return this.normal.set(t2, e2, i2), this.constant = s2, this;
  }
  setFromNormalAndCoplanarPoint(t2, e2) {
    return this.normal.copy(t2), this.constant = -e2.dot(this.normal), this;
  }
  setFromCoplanarPoints(t2, e2, i2) {
    const s2 = fo.subVectors(i2, e2).cross(xo.subVectors(t2, e2)).normalize();
    return this.setFromNormalAndCoplanarPoint(s2, t2), this;
  }
  copy(t2) {
    return this.normal.copy(t2.normal), this.constant = t2.constant, this;
  }
  normalize() {
    const t2 = 1 / this.normal.length();
    return this.normal.multiplyScalar(t2), this.constant *= t2, this;
  }
  negate() {
    return this.constant *= -1, this.normal.negate(), this;
  }
  distanceToPoint(t2) {
    return this.normal.dot(t2) + this.constant;
  }
  distanceToSphere(t2) {
    return this.distanceToPoint(t2.center) - t2.radius;
  }
  projectPoint(t2, e2) {
    return e2.copy(t2).addScaledVector(this.normal, -this.distanceToPoint(t2));
  }
  intersectLine(t2, e2) {
    const i2 = t2.delta(fo), s2 = this.normal.dot(i2);
    if (0 === s2) return 0 === this.distanceToPoint(t2.start) ? e2.copy(t2.start) : null;
    const r2 = -(t2.start.dot(this.normal) + this.constant) / s2;
    return r2 < 0 || r2 > 1 ? null : e2.copy(t2.start).addScaledVector(i2, r2);
  }
  intersectsLine(t2) {
    const e2 = this.distanceToPoint(t2.start), i2 = this.distanceToPoint(t2.end);
    return e2 < 0 && i2 > 0 || i2 < 0 && e2 > 0;
  }
  intersectsBox(t2) {
    return t2.intersectsPlane(this);
  }
  intersectsSphere(t2) {
    return t2.intersectsPlane(this);
  }
  coplanarPoint(t2) {
    return t2.copy(this.normal).multiplyScalar(-this.constant);
  }
  applyMatrix4(t2, e2) {
    const i2 = e2 || bo.getNormalMatrix(t2), s2 = this.coplanarPoint(fo).applyMatrix4(t2), r2 = this.normal.applyMatrix3(i2).normalize();
    return this.constant = -s2.dot(r2), this;
  }
  translate(t2) {
    return this.constant -= t2.dot(this.normal), this;
  }
  equals(t2) {
    return t2.normal.equals(this.normal) && t2.constant === this.constant;
  }
  clone() {
    return new this.constructor().copy(this);
  }
};
var wo = new ur();
var Mo = new bs(0.5, 0.5);
var So = new ws();
var _o = class {
  constructor(t2 = new vo(), e2 = new vo(), i2 = new vo(), s2 = new vo(), r2 = new vo(), n2 = new vo()) {
    this.planes = [t2, e2, i2, s2, r2, n2];
  }
  set(t2, e2, i2, s2, r2, n2) {
    const a2 = this.planes;
    return a2[0].copy(t2), a2[1].copy(e2), a2[2].copy(i2), a2[3].copy(s2), a2[4].copy(r2), a2[5].copy(n2), this;
  }
  copy(t2) {
    const e2 = this.planes;
    for (let i2 = 0; i2 < 6; i2++) e2[i2].copy(t2.planes[i2]);
    return this;
  }
  setFromProjectionMatrix(t2, e2 = 2e3, i2 = false) {
    const s2 = this.planes, r2 = t2.elements, n2 = r2[0], a2 = r2[1], o2 = r2[2], h2 = r2[3], l2 = r2[4], c2 = r2[5], u2 = r2[6], d2 = r2[7], p2 = r2[8], m2 = r2[9], y2 = r2[10], g2 = r2[11], f2 = r2[12], x2 = r2[13], b2 = r2[14], v2 = r2[15];
    if (s2[0].setComponents(h2 - n2, d2 - l2, g2 - p2, v2 - f2).normalize(), s2[1].setComponents(h2 + n2, d2 + l2, g2 + p2, v2 + f2).normalize(), s2[2].setComponents(h2 + a2, d2 + c2, g2 + m2, v2 + x2).normalize(), s2[3].setComponents(h2 - a2, d2 - c2, g2 - m2, v2 - x2).normalize(), i2) s2[4].setComponents(o2, u2, y2, b2).normalize(), s2[5].setComponents(h2 - o2, d2 - u2, g2 - y2, v2 - b2).normalize();
    else if (s2[4].setComponents(h2 - o2, d2 - u2, g2 - y2, v2 - b2).normalize(), e2 === Di) s2[5].setComponents(h2 + o2, d2 + u2, g2 + y2, v2 + b2).normalize();
    else {
      if (e2 !== Ui) throw new Error("THREE.Frustum.setFromProjectionMatrix(): Invalid coordinate system: " + e2);
      s2[5].setComponents(o2, u2, y2, b2).normalize();
    }
    return this;
  }
  intersectsObject(t2) {
    if (void 0 !== t2.boundingSphere) null === t2.boundingSphere && t2.computeBoundingSphere(), wo.copy(t2.boundingSphere).applyMatrix4(t2.matrixWorld);
    else {
      const e2 = t2.geometry;
      null === e2.boundingSphere && e2.computeBoundingSphere(), wo.copy(e2.boundingSphere).applyMatrix4(t2.matrixWorld);
    }
    return this.intersectsSphere(wo);
  }
  intersectsSprite(t2) {
    wo.center.set(0, 0, 0);
    const e2 = Mo.distanceTo(t2.center);
    return wo.radius = 0.7071067811865476 + e2, wo.applyMatrix4(t2.matrixWorld), this.intersectsSphere(wo);
  }
  intersectsSphere(t2) {
    const e2 = this.planes, i2 = t2.center, s2 = -t2.radius;
    for (let t3 = 0; t3 < 6; t3++) {
      if (e2[t3].distanceToPoint(i2) < s2) return false;
    }
    return true;
  }
  intersectsBox(t2) {
    const e2 = this.planes;
    for (let i2 = 0; i2 < 6; i2++) {
      const s2 = e2[i2];
      if (So.x = s2.normal.x > 0 ? t2.max.x : t2.min.x, So.y = s2.normal.y > 0 ? t2.max.y : t2.min.y, So.z = s2.normal.z > 0 ? t2.max.z : t2.min.z, s2.distanceToPoint(So) < 0) return false;
    }
    return true;
  }
  containsPoint(t2) {
    const e2 = this.planes;
    for (let i2 = 0; i2 < 6; i2++) if (e2[i2].distanceToPoint(t2) < 0) return false;
    return true;
  }
  clone() {
    return new this.constructor().copy(this);
  }
};
var Ao = new vr();
var To = new _o();
var zo = class _zo {
  constructor() {
    this.coordinateSystem = Di;
  }
  intersectsObject(t2, e2) {
    if (!e2.isArrayCamera || 0 === e2.cameras.length) return false;
    for (let i2 = 0; i2 < e2.cameras.length; i2++) {
      const s2 = e2.cameras[i2];
      if (Ao.multiplyMatrices(s2.projectionMatrix, s2.matrixWorldInverse), To.setFromProjectionMatrix(Ao, s2.coordinateSystem, s2.reversedDepth), To.intersectsObject(t2)) return true;
    }
    return false;
  }
  intersectsSprite(t2, e2) {
    if (!e2 || !e2.cameras || 0 === e2.cameras.length) return false;
    for (let i2 = 0; i2 < e2.cameras.length; i2++) {
      const s2 = e2.cameras[i2];
      if (Ao.multiplyMatrices(s2.projectionMatrix, s2.matrixWorldInverse), To.setFromProjectionMatrix(Ao, s2.coordinateSystem, s2.reversedDepth), To.intersectsSprite(t2)) return true;
    }
    return false;
  }
  intersectsSphere(t2, e2) {
    if (!e2 || !e2.cameras || 0 === e2.cameras.length) return false;
    for (let i2 = 0; i2 < e2.cameras.length; i2++) {
      const s2 = e2.cameras[i2];
      if (Ao.multiplyMatrices(s2.projectionMatrix, s2.matrixWorldInverse), To.setFromProjectionMatrix(Ao, s2.coordinateSystem, s2.reversedDepth), To.intersectsSphere(t2)) return true;
    }
    return false;
  }
  intersectsBox(t2, e2) {
    if (!e2 || !e2.cameras || 0 === e2.cameras.length) return false;
    for (let i2 = 0; i2 < e2.cameras.length; i2++) {
      const s2 = e2.cameras[i2];
      if (Ao.multiplyMatrices(s2.projectionMatrix, s2.matrixWorldInverse), To.setFromProjectionMatrix(Ao, s2.coordinateSystem, s2.reversedDepth), To.intersectsBox(t2)) return true;
    }
    return false;
  }
  containsPoint(t2, e2) {
    if (!e2 || !e2.cameras || 0 === e2.cameras.length) return false;
    for (let i2 = 0; i2 < e2.cameras.length; i2++) {
      const s2 = e2.cameras[i2];
      if (Ao.multiplyMatrices(s2.projectionMatrix, s2.matrixWorldInverse), To.setFromProjectionMatrix(Ao, s2.coordinateSystem, s2.reversedDepth), To.containsPoint(t2)) return true;
    }
    return false;
  }
  clone() {
    return new _zo();
  }
};
var ko = class {
  constructor() {
    this.index = 0, this.pool = [], this.list = [];
  }
  push(t2, e2, i2, s2) {
    const r2 = this.pool, n2 = this.list;
    this.index >= r2.length && r2.push({ start: -1, count: -1, z: -1, index: -1 });
    const a2 = r2[this.index];
    n2.push(a2), this.index++, a2.start = t2, a2.count = e2, a2.z = i2, a2.index = s2;
  }
  reset() {
    this.list.length = 0, this.index = 0;
  }
};
var Oo = new vr();
var Po = new pn(1, 1, 1);
var Ro = new _o();
var No = new zo();
var Vo = new Ys();
var Fo = new ur();
var Lo = new ws();
var Eo = new ws();
var jo = new ws();
var Do = new ko();
var Uo = new ea();
var Zo = new ws();
var Ho = new ws();
var Go = new vr();
var $o = new br();
var Qo = new ur();
var Ko = new ws();
var th = new ws();
var sh = new ws();
var rh = new ws();
var oh = class extends gn {
  constructor(t2) {
    super(), this.isPointsMaterial = true, this.type = "PointsMaterial", this.color = new pn(16777215), this.map = null, this.alphaMap = null, this.size = 1, this.sizeAttenuation = true, this.fog = true, this.setValues(t2);
  }
  copy(t2) {
    return super.copy(t2), this.color.copy(t2.color), this.map = t2.map, this.alphaMap = t2.alphaMap, this.size = t2.size, this.sizeAttenuation = t2.sizeAttenuation, this.fog = t2.fog, this;
  }
};
var hh = new vr();
var lh = new br();
var ch = new ur();
var uh = new ws();
var dh = class extends Yr {
  constructor(t2 = new Wn(), e2 = new oh()) {
    super(), this.isPoints = true, this.type = "Points", this.geometry = t2, this.material = e2, this.morphTargetDictionary = void 0, this.morphTargetInfluences = void 0, this.updateMorphTargets();
  }
  copy(t2, e2) {
    return super.copy(t2, e2), this.material = Array.isArray(t2.material) ? t2.material.slice() : t2.material, this.geometry = t2.geometry, this;
  }
  raycast(t2, e2) {
    const i2 = this.geometry, s2 = this.matrixWorld, r2 = t2.params.Points.threshold, n2 = i2.drawRange;
    if (null === i2.boundingSphere && i2.computeBoundingSphere(), ch.copy(i2.boundingSphere), ch.applyMatrix4(s2), ch.radius += r2, false === t2.ray.intersectsSphere(ch)) return;
    hh.copy(s2).invert(), lh.copy(t2.ray).applyMatrix4(hh);
    const a2 = r2 / ((this.scale.x + this.scale.y + this.scale.z) / 3), o2 = a2 * a2, h2 = i2.index, l2 = i2.attributes.position;
    if (null !== h2) {
      for (let i3 = Math.max(0, n2.start), r3 = Math.min(h2.count, n2.start + n2.count); i3 < r3; i3++) {
        const r4 = h2.getX(i3);
        uh.fromBufferAttribute(l2, r4), ph(uh, r4, o2, s2, t2, e2, this);
      }
    } else {
      for (let i3 = Math.max(0, n2.start), r3 = Math.min(l2.count, n2.start + n2.count); i3 < r3; i3++) uh.fromBufferAttribute(l2, i3), ph(uh, i3, o2, s2, t2, e2, this);
    }
  }
  updateMorphTargets() {
    const t2 = this.geometry.morphAttributes, e2 = Object.keys(t2);
    if (e2.length > 0) {
      const i2 = t2[e2[0]];
      if (void 0 !== i2) {
        this.morphTargetInfluences = [], this.morphTargetDictionary = {};
        for (let t3 = 0, e3 = i2.length; t3 < e3; t3++) {
          const e4 = i2[t3].name || String(t3);
          this.morphTargetInfluences.push(0), this.morphTargetDictionary[e4] = t3;
        }
      }
    }
  }
};
function ph(t2, e2, i2, s2, r2, n2, a2) {
  const o2 = lh.distanceSqToPoint(t2);
  if (o2 < i2) {
    const i3 = new ws();
    lh.closestPointToPoint(t2, i3), i3.applyMatrix4(s2);
    const h2 = r2.ray.origin.distanceTo(i3);
    if (h2 < r2.near || h2 > r2.far) return;
    n2.push({ distance: h2, distanceToRay: Math.sqrt(o2), point: i3, index: e2, face: null, faceIndex: null, barycoord: null, object: a2 });
  }
}
var wh = class extends Es {
  constructor(t2, e2, i2 = 1014, s2, r2, n2, a2 = 1003, o2 = 1003, h2, l2 = 1026, c2 = 1) {
    if (l2 !== Ut && 1027 !== l2) throw new Error("DepthTexture format must be either THREE.DepthFormat or THREE.DepthStencilFormat");
    super({ width: t2, height: e2, depth: c2 }, s2, r2, n2, a2, o2, l2, i2, h2), this.isDepthTexture = true, this.flipY = false, this.generateMipmaps = false, this.compareFunction = null;
  }
  copy(t2) {
    return super.copy(t2), this.source = new Ns(Object.assign({}, t2.image)), this.compareFunction = t2.compareFunction, this;
  }
  toJSON(t2) {
    const e2 = super.toJSON(t2);
    return null !== this.compareFunction && (e2.compareFunction = this.compareFunction), e2;
  }
};
var Mh = class extends wh {
  constructor(t2, e2 = 1014, i2 = 301, s2, r2, n2 = 1003, a2 = 1003, o2, h2 = 1026) {
    const l2 = { width: t2, height: t2, depth: 1 }, c2 = [l2, l2, l2, l2, l2, l2];
    super(t2, t2, e2, i2, s2, r2, n2, a2, o2, h2), this.image = c2, this.isCubeDepthTexture = true, this.isCubeTexture = true;
  }
  get images() {
    return this.image;
  }
  set images(t2) {
    this.image = t2;
  }
};
var Sh = class extends Es {
  constructor(t2 = null) {
    super(), this.sourceTexture = t2, this.isExternalTexture = true;
  }
  copy(t2) {
    return super.copy(t2), this.sourceTexture = t2.sourceTexture, this;
  }
};
var _h = class __h extends Wn {
  constructor(t2 = 1, e2 = 1, i2 = 4, s2 = 8, r2 = 1) {
    super(), this.type = "CapsuleGeometry", this.parameters = { radius: t2, height: e2, capSegments: i2, radialSegments: s2, heightSegments: r2 }, e2 = Math.max(0, e2), i2 = Math.max(1, Math.floor(i2)), s2 = Math.max(3, Math.floor(s2)), r2 = Math.max(1, Math.floor(r2));
    const n2 = [], a2 = [], o2 = [], h2 = [], l2 = e2 / 2, c2 = Math.PI / 2 * t2, u2 = e2, d2 = 2 * c2 + u2, p2 = 2 * i2 + r2, m2 = s2 + 1, y2 = new ws(), g2 = new ws();
    for (let f2 = 0; f2 <= p2; f2++) {
      let x2 = 0, b2 = 0, v2 = 0, w2 = 0;
      if (f2 <= i2) {
        const e3 = f2 / i2, s3 = e3 * Math.PI / 2;
        b2 = -l2 - t2 * Math.cos(s3), v2 = t2 * Math.sin(s3), w2 = -t2 * Math.cos(s3), x2 = e3 * c2;
      } else if (f2 <= i2 + r2) {
        const s3 = (f2 - i2) / r2;
        b2 = s3 * e2 - l2, v2 = t2, w2 = 0, x2 = c2 + s3 * u2;
      } else {
        const e3 = (f2 - i2 - r2) / i2, s3 = e3 * Math.PI / 2;
        b2 = l2 + t2 * Math.sin(s3), v2 = t2 * Math.cos(s3), w2 = t2 * Math.sin(s3), x2 = c2 + u2 + e3 * c2;
      }
      const M2 = Math.max(0, Math.min(1, x2 / d2));
      let S2 = 0;
      0 === f2 ? S2 = 0.5 / s2 : f2 === p2 && (S2 = -0.5 / s2);
      for (let t3 = 0; t3 <= s2; t3++) {
        const e3 = t3 / s2, i3 = e3 * Math.PI * 2, r3 = Math.sin(i3), n3 = Math.cos(i3);
        g2.x = -v2 * n3, g2.y = b2, g2.z = v2 * r3, a2.push(g2.x, g2.y, g2.z), y2.set(-v2 * n3, w2, v2 * r3), y2.normalize(), o2.push(y2.x, y2.y, y2.z), h2.push(e3 + S2, M2);
      }
      if (f2 > 0) {
        const t3 = (f2 - 1) * m2;
        for (let e3 = 0; e3 < s2; e3++) {
          const i3 = t3 + e3, s3 = t3 + e3 + 1, r3 = f2 * m2 + e3, a3 = f2 * m2 + e3 + 1;
          n2.push(i3, s3, r3), n2.push(s3, a3, r3);
        }
      }
    }
    this.setIndex(n2), this.setAttribute("position", new Nn(a2, 3)), this.setAttribute("normal", new Nn(o2, 3)), this.setAttribute("uv", new Nn(h2, 2));
  }
  copy(t2) {
    return super.copy(t2), this.parameters = Object.assign({}, t2.parameters), this;
  }
  static fromJSON(t2) {
    return new __h(t2.radius, t2.height, t2.capSegments, t2.radialSegments, t2.heightSegments);
  }
};
var Ah = class _Ah extends Wn {
  constructor(t2 = 1, e2 = 32, i2 = 0, s2 = 2 * Math.PI) {
    super(), this.type = "CircleGeometry", this.parameters = { radius: t2, segments: e2, thetaStart: i2, thetaLength: s2 }, e2 = Math.max(3, e2);
    const r2 = [], n2 = [], a2 = [], o2 = [], h2 = new ws(), l2 = new bs();
    n2.push(0, 0, 0), a2.push(0, 0, 1), o2.push(0.5, 0.5);
    for (let r3 = 0, c2 = 3; r3 <= e2; r3++, c2 += 3) {
      const u2 = i2 + r3 / e2 * s2;
      h2.x = t2 * Math.cos(u2), h2.y = t2 * Math.sin(u2), n2.push(h2.x, h2.y, h2.z), a2.push(0, 0, 1), l2.x = (n2[c2] / t2 + 1) / 2, l2.y = (n2[c2 + 1] / t2 + 1) / 2, o2.push(l2.x, l2.y);
    }
    for (let t3 = 1; t3 <= e2; t3++) r2.push(t3, t3 + 1, 0);
    this.setIndex(r2), this.setAttribute("position", new Nn(n2, 3)), this.setAttribute("normal", new Nn(a2, 3)), this.setAttribute("uv", new Nn(o2, 2));
  }
  copy(t2) {
    return super.copy(t2), this.parameters = Object.assign({}, t2.parameters), this;
  }
  static fromJSON(t2) {
    return new _Ah(t2.radius, t2.segments, t2.thetaStart, t2.thetaLength);
  }
};
var Th = class _Th extends Wn {
  constructor(t2 = 1, e2 = 1, i2 = 1, s2 = 32, r2 = 1, n2 = false, a2 = 0, o2 = 2 * Math.PI) {
    super(), this.type = "CylinderGeometry", this.parameters = { radiusTop: t2, radiusBottom: e2, height: i2, radialSegments: s2, heightSegments: r2, openEnded: n2, thetaStart: a2, thetaLength: o2 };
    const h2 = this;
    s2 = Math.floor(s2), r2 = Math.floor(r2);
    const l2 = [], c2 = [], u2 = [], d2 = [];
    let p2 = 0;
    const m2 = [], y2 = i2 / 2;
    let g2 = 0;
    function f2(i3) {
      const r3 = p2, n3 = new bs(), m3 = new ws();
      let f3 = 0;
      const x2 = true === i3 ? t2 : e2, b2 = true === i3 ? 1 : -1;
      for (let t3 = 1; t3 <= s2; t3++) c2.push(0, y2 * b2, 0), u2.push(0, b2, 0), d2.push(0.5, 0.5), p2++;
      const v2 = p2;
      for (let t3 = 0; t3 <= s2; t3++) {
        const e3 = t3 / s2 * o2 + a2, i4 = Math.cos(e3), r4 = Math.sin(e3);
        m3.x = x2 * r4, m3.y = y2 * b2, m3.z = x2 * i4, c2.push(m3.x, m3.y, m3.z), u2.push(0, b2, 0), n3.x = 0.5 * i4 + 0.5, n3.y = 0.5 * r4 * b2 + 0.5, d2.push(n3.x, n3.y), p2++;
      }
      for (let t3 = 0; t3 < s2; t3++) {
        const e3 = r3 + t3, s3 = v2 + t3;
        true === i3 ? l2.push(s3, s3 + 1, e3) : l2.push(s3 + 1, s3, e3), f3 += 3;
      }
      h2.addGroup(g2, f3, true === i3 ? 1 : 2), g2 += f3;
    }
    !(function() {
      const n3 = new ws(), f3 = new ws();
      let x2 = 0;
      const b2 = (e2 - t2) / i2;
      for (let h3 = 0; h3 <= r2; h3++) {
        const l3 = [], g3 = h3 / r2, x3 = g3 * (e2 - t2) + t2;
        for (let t3 = 0; t3 <= s2; t3++) {
          const e3 = t3 / s2, r3 = e3 * o2 + a2, h4 = Math.sin(r3), m3 = Math.cos(r3);
          f3.x = x3 * h4, f3.y = -g3 * i2 + y2, f3.z = x3 * m3, c2.push(f3.x, f3.y, f3.z), n3.set(h4, b2, m3).normalize(), u2.push(n3.x, n3.y, n3.z), d2.push(e3, 1 - g3), l3.push(p2++);
        }
        m2.push(l3);
      }
      for (let i3 = 0; i3 < s2; i3++) for (let s3 = 0; s3 < r2; s3++) {
        const n4 = m2[s3][i3], a3 = m2[s3 + 1][i3], o3 = m2[s3 + 1][i3 + 1], h3 = m2[s3][i3 + 1];
        (t2 > 0 || 0 !== s3) && (l2.push(n4, a3, h3), x2 += 3), (e2 > 0 || s3 !== r2 - 1) && (l2.push(a3, o3, h3), x2 += 3);
      }
      h2.addGroup(g2, x2, 0), g2 += x2;
    })(), false === n2 && (t2 > 0 && f2(true), e2 > 0 && f2(false)), this.setIndex(l2), this.setAttribute("position", new Nn(c2, 3)), this.setAttribute("normal", new Nn(u2, 3)), this.setAttribute("uv", new Nn(d2, 2));
  }
  copy(t2) {
    return super.copy(t2), this.parameters = Object.assign({}, t2.parameters), this;
  }
  static fromJSON(t2) {
    return new _Th(t2.radiusTop, t2.radiusBottom, t2.height, t2.radialSegments, t2.heightSegments, t2.openEnded, t2.thetaStart, t2.thetaLength);
  }
};
var zh = class _zh extends Th {
  constructor(t2 = 1, e2 = 1, i2 = 32, s2 = 1, r2 = false, n2 = 0, a2 = 2 * Math.PI) {
    super(0, t2, e2, i2, s2, r2, n2, a2), this.type = "ConeGeometry", this.parameters = { radius: t2, height: e2, radialSegments: i2, heightSegments: s2, openEnded: r2, thetaStart: n2, thetaLength: a2 };
  }
  static fromJSON(t2) {
    return new _zh(t2.radius, t2.height, t2.radialSegments, t2.heightSegments, t2.openEnded, t2.thetaStart, t2.thetaLength);
  }
};
var Ch = class _Ch extends Wn {
  constructor(t2 = [], e2 = [], i2 = 1, s2 = 0) {
    super(), this.type = "PolyhedronGeometry", this.parameters = { vertices: t2, indices: e2, radius: i2, detail: s2 };
    const r2 = [], n2 = [];
    function a2(t3, e3, i3, s3) {
      const r3 = s3 + 1, n3 = [];
      for (let s4 = 0; s4 <= r3; s4++) {
        n3[s4] = [];
        const a3 = t3.clone().lerp(i3, s4 / r3), o3 = e3.clone().lerp(i3, s4 / r3), h3 = r3 - s4;
        for (let t4 = 0; t4 <= h3; t4++) n3[s4][t4] = 0 === t4 && s4 === r3 ? a3 : a3.clone().lerp(o3, t4 / h3);
      }
      for (let t4 = 0; t4 < r3; t4++) for (let e4 = 0; e4 < 2 * (r3 - t4) - 1; e4++) {
        const i4 = Math.floor(e4 / 2);
        e4 % 2 == 0 ? (o2(n3[t4][i4 + 1]), o2(n3[t4 + 1][i4]), o2(n3[t4][i4])) : (o2(n3[t4][i4 + 1]), o2(n3[t4 + 1][i4 + 1]), o2(n3[t4 + 1][i4]));
      }
    }
    function o2(t3) {
      r2.push(t3.x, t3.y, t3.z);
    }
    function h2(e3, i3) {
      const s3 = 3 * e3;
      i3.x = t2[s3 + 0], i3.y = t2[s3 + 1], i3.z = t2[s3 + 2];
    }
    function l2(t3, e3, i3, s3) {
      s3 < 0 && 1 === t3.x && (n2[e3] = t3.x - 1), 0 === i3.x && 0 === i3.z && (n2[e3] = s3 / 2 / Math.PI + 0.5);
    }
    function c2(t3) {
      return Math.atan2(t3.z, -t3.x);
    }
    function u2(t3) {
      return Math.atan2(-t3.y, Math.sqrt(t3.x * t3.x + t3.z * t3.z));
    }
    !(function(t3) {
      const i3 = new ws(), s3 = new ws(), r3 = new ws();
      for (let n3 = 0; n3 < e2.length; n3 += 3) h2(e2[n3 + 0], i3), h2(e2[n3 + 1], s3), h2(e2[n3 + 2], r3), a2(i3, s3, r3, t3);
    })(s2), (function(t3) {
      const e3 = new ws();
      for (let i3 = 0; i3 < r2.length; i3 += 3) e3.x = r2[i3 + 0], e3.y = r2[i3 + 1], e3.z = r2[i3 + 2], e3.normalize().multiplyScalar(t3), r2[i3 + 0] = e3.x, r2[i3 + 1] = e3.y, r2[i3 + 2] = e3.z;
    })(i2), (function() {
      const t3 = new ws();
      for (let e3 = 0; e3 < r2.length; e3 += 3) {
        t3.x = r2[e3 + 0], t3.y = r2[e3 + 1], t3.z = r2[e3 + 2];
        const i3 = c2(t3) / 2 / Math.PI + 0.5, s3 = u2(t3) / Math.PI + 0.5;
        n2.push(i3, 1 - s3);
      }
      (function() {
        const t4 = new ws(), e3 = new ws(), i3 = new ws(), s3 = new ws(), a3 = new bs(), o3 = new bs(), h3 = new bs();
        for (let u3 = 0, d2 = 0; u3 < r2.length; u3 += 9, d2 += 6) {
          t4.set(r2[u3 + 0], r2[u3 + 1], r2[u3 + 2]), e3.set(r2[u3 + 3], r2[u3 + 4], r2[u3 + 5]), i3.set(r2[u3 + 6], r2[u3 + 7], r2[u3 + 8]), a3.set(n2[d2 + 0], n2[d2 + 1]), o3.set(n2[d2 + 2], n2[d2 + 3]), h3.set(n2[d2 + 4], n2[d2 + 5]), s3.copy(t4).add(e3).add(i3).divideScalar(3);
          const p2 = c2(s3);
          l2(a3, d2 + 0, t4, p2), l2(o3, d2 + 2, e3, p2), l2(h3, d2 + 4, i3, p2);
        }
      })(), (function() {
        for (let t4 = 0; t4 < n2.length; t4 += 6) {
          const e3 = n2[t4 + 0], i3 = n2[t4 + 2], s3 = n2[t4 + 4], r3 = Math.max(e3, i3, s3), a3 = Math.min(e3, i3, s3);
          r3 > 0.9 && a3 < 0.1 && (e3 < 0.2 && (n2[t4 + 0] += 1), i3 < 0.2 && (n2[t4 + 2] += 1), s3 < 0.2 && (n2[t4 + 4] += 1));
        }
      })();
    })(), this.setAttribute("position", new Nn(r2, 3)), this.setAttribute("normal", new Nn(r2.slice(), 3)), this.setAttribute("uv", new Nn(n2, 2)), 0 === s2 ? this.computeVertexNormals() : this.normalizeNormals();
  }
  copy(t2) {
    return super.copy(t2), this.parameters = Object.assign({}, t2.parameters), this;
  }
  static fromJSON(t2) {
    return new _Ch(t2.vertices, t2.indices, t2.radius, t2.detail);
  }
};
var Ih = class _Ih extends Ch {
  constructor(t2 = 1, e2 = 0) {
    const i2 = (1 + Math.sqrt(5)) / 2, s2 = 1 / i2;
    super([-1, -1, -1, -1, -1, 1, -1, 1, -1, -1, 1, 1, 1, -1, -1, 1, -1, 1, 1, 1, -1, 1, 1, 1, 0, -s2, -i2, 0, -s2, i2, 0, s2, -i2, 0, s2, i2, -s2, -i2, 0, -s2, i2, 0, s2, -i2, 0, s2, i2, 0, -i2, 0, -s2, i2, 0, -s2, -i2, 0, s2, i2, 0, s2], [3, 11, 7, 3, 7, 15, 3, 15, 13, 7, 19, 17, 7, 17, 6, 7, 6, 15, 17, 4, 8, 17, 8, 10, 17, 10, 6, 8, 0, 16, 8, 16, 2, 8, 2, 10, 0, 12, 1, 0, 1, 18, 0, 18, 16, 6, 10, 2, 6, 2, 13, 6, 13, 15, 2, 16, 18, 2, 18, 3, 2, 3, 13, 18, 1, 9, 18, 9, 11, 18, 11, 3, 4, 14, 12, 4, 12, 0, 4, 0, 8, 11, 9, 5, 11, 5, 19, 11, 19, 7, 19, 5, 14, 19, 14, 4, 19, 4, 17, 1, 12, 14, 1, 14, 5, 1, 5, 9], t2, e2), this.type = "DodecahedronGeometry", this.parameters = { radius: t2, detail: e2 };
  }
  static fromJSON(t2) {
    return new _Ih(t2.radius, t2.detail);
  }
};
var Bh = new ws();
var kh = new ws();
var Oh = new ws();
var Ph = new hn();
var Rh = class extends Wn {
  constructor(t2 = null, e2 = 1) {
    if (super(), this.type = "EdgesGeometry", this.parameters = { geometry: t2, thresholdAngle: e2 }, null !== t2) {
      const i2 = 4, s2 = Math.pow(10, i2), r2 = Math.cos(cs * e2), n2 = t2.getIndex(), a2 = t2.getAttribute("position"), o2 = n2 ? n2.count : a2.count, h2 = [0, 0, 0], l2 = ["a", "b", "c"], c2 = new Array(3), u2 = {}, d2 = [];
      for (let t3 = 0; t3 < o2; t3 += 3) {
        n2 ? (h2[0] = n2.getX(t3), h2[1] = n2.getX(t3 + 1), h2[2] = n2.getX(t3 + 2)) : (h2[0] = t3, h2[1] = t3 + 1, h2[2] = t3 + 2);
        const { a: e3, b: i3, c: o3 } = Ph;
        if (e3.fromBufferAttribute(a2, h2[0]), i3.fromBufferAttribute(a2, h2[1]), o3.fromBufferAttribute(a2, h2[2]), Ph.getNormal(Oh), c2[0] = `${Math.round(e3.x * s2)},${Math.round(e3.y * s2)},${Math.round(e3.z * s2)}`, c2[1] = `${Math.round(i3.x * s2)},${Math.round(i3.y * s2)},${Math.round(i3.z * s2)}`, c2[2] = `${Math.round(o3.x * s2)},${Math.round(o3.y * s2)},${Math.round(o3.z * s2)}`, c2[0] !== c2[1] && c2[1] !== c2[2] && c2[2] !== c2[0]) for (let t4 = 0; t4 < 3; t4++) {
          const e4 = (t4 + 1) % 3, i4 = c2[t4], s3 = c2[e4], n3 = Ph[l2[t4]], a3 = Ph[l2[e4]], o4 = `${i4}_${s3}`, p2 = `${s3}_${i4}`;
          p2 in u2 && u2[p2] ? (Oh.dot(u2[p2].normal) <= r2 && (d2.push(n3.x, n3.y, n3.z), d2.push(a3.x, a3.y, a3.z)), u2[p2] = null) : o4 in u2 || (u2[o4] = { index0: h2[t4], index1: h2[e4], normal: Oh.clone() });
        }
      }
      for (const t3 in u2) if (u2[t3]) {
        const { index0: e3, index1: i3 } = u2[t3];
        Bh.fromBufferAttribute(a2, e3), kh.fromBufferAttribute(a2, i3), d2.push(Bh.x, Bh.y, Bh.z), d2.push(kh.x, kh.y, kh.z);
      }
      this.setAttribute("position", new Nn(d2, 3));
    }
  }
  copy(t2) {
    return super.copy(t2), this.parameters = Object.assign({}, t2.parameters), this;
  }
};
var Nh = class {
  constructor() {
    this.type = "Curve", this.arcLengthDivisions = 200, this.needsUpdate = false, this.cacheArcLengths = null;
  }
  getPoint() {
    ss("Curve: .getPoint() not implemented.");
  }
  getPointAt(t2, e2) {
    const i2 = this.getUtoTmapping(t2);
    return this.getPoint(i2, e2);
  }
  getPoints(t2 = 5) {
    const e2 = [];
    for (let i2 = 0; i2 <= t2; i2++) e2.push(this.getPoint(i2 / t2));
    return e2;
  }
  getSpacedPoints(t2 = 5) {
    const e2 = [];
    for (let i2 = 0; i2 <= t2; i2++) e2.push(this.getPointAt(i2 / t2));
    return e2;
  }
  getLength() {
    const t2 = this.getLengths();
    return t2[t2.length - 1];
  }
  getLengths(t2 = this.arcLengthDivisions) {
    if (this.cacheArcLengths && this.cacheArcLengths.length === t2 + 1 && !this.needsUpdate) return this.cacheArcLengths;
    this.needsUpdate = false;
    const e2 = [];
    let i2, s2 = this.getPoint(0), r2 = 0;
    e2.push(0);
    for (let n2 = 1; n2 <= t2; n2++) i2 = this.getPoint(n2 / t2), r2 += i2.distanceTo(s2), e2.push(r2), s2 = i2;
    return this.cacheArcLengths = e2, e2;
  }
  updateArcLengths() {
    this.needsUpdate = true, this.getLengths();
  }
  getUtoTmapping(t2, e2 = null) {
    const i2 = this.getLengths();
    let s2 = 0;
    const r2 = i2.length;
    let n2;
    n2 = e2 || t2 * i2[r2 - 1];
    let a2, o2 = 0, h2 = r2 - 1;
    for (; o2 <= h2; ) if (s2 = Math.floor(o2 + (h2 - o2) / 2), a2 = i2[s2] - n2, a2 < 0) o2 = s2 + 1;
    else {
      if (!(a2 > 0)) {
        h2 = s2;
        break;
      }
      h2 = s2 - 1;
    }
    if (s2 = h2, i2[s2] === n2) return s2 / (r2 - 1);
    const l2 = i2[s2];
    return (s2 + (n2 - l2) / (i2[s2 + 1] - l2)) / (r2 - 1);
  }
  getTangent(t2, e2) {
    const i2 = 1e-4;
    let s2 = t2 - i2, r2 = t2 + i2;
    s2 < 0 && (s2 = 0), r2 > 1 && (r2 = 1);
    const n2 = this.getPoint(s2), a2 = this.getPoint(r2), o2 = e2 || (n2.isVector2 ? new bs() : new ws());
    return o2.copy(a2).sub(n2).normalize(), o2;
  }
  getTangentAt(t2, e2) {
    const i2 = this.getUtoTmapping(t2);
    return this.getTangent(i2, e2);
  }
  computeFrenetFrames(t2, e2 = false) {
    const i2 = new ws(), s2 = [], r2 = [], n2 = [], a2 = new ws(), o2 = new vr();
    for (let e3 = 0; e3 <= t2; e3++) {
      const i3 = e3 / t2;
      s2[e3] = this.getTangentAt(i3, new ws());
    }
    r2[0] = new ws(), n2[0] = new ws();
    let h2 = Number.MAX_VALUE;
    const l2 = Math.abs(s2[0].x), c2 = Math.abs(s2[0].y), u2 = Math.abs(s2[0].z);
    l2 <= h2 && (h2 = l2, i2.set(1, 0, 0)), c2 <= h2 && (h2 = c2, i2.set(0, 1, 0)), u2 <= h2 && i2.set(0, 0, 1), a2.crossVectors(s2[0], i2).normalize(), r2[0].crossVectors(s2[0], a2), n2[0].crossVectors(s2[0], r2[0]);
    for (let e3 = 1; e3 <= t2; e3++) {
      if (r2[e3] = r2[e3 - 1].clone(), n2[e3] = n2[e3 - 1].clone(), a2.crossVectors(s2[e3 - 1], s2[e3]), a2.length() > Number.EPSILON) {
        a2.normalize();
        const t3 = Math.acos(ps(s2[e3 - 1].dot(s2[e3]), -1, 1));
        r2[e3].applyMatrix4(o2.makeRotationAxis(a2, t3));
      }
      n2[e3].crossVectors(s2[e3], r2[e3]);
    }
    if (true === e2) {
      let e3 = Math.acos(ps(r2[0].dot(r2[t2]), -1, 1));
      e3 /= t2, s2[0].dot(a2.crossVectors(r2[0], r2[t2])) > 0 && (e3 = -e3);
      for (let i3 = 1; i3 <= t2; i3++) r2[i3].applyMatrix4(o2.makeRotationAxis(s2[i3], e3 * i3)), n2[i3].crossVectors(s2[i3], r2[i3]);
    }
    return { tangents: s2, normals: r2, binormals: n2 };
  }
  clone() {
    return new this.constructor().copy(this);
  }
  copy(t2) {
    return this.arcLengthDivisions = t2.arcLengthDivisions, this;
  }
  toJSON() {
    const t2 = { metadata: { version: 4.7, type: "Curve", generator: "Curve.toJSON" } };
    return t2.arcLengthDivisions = this.arcLengthDivisions, t2.type = this.type, t2;
  }
  fromJSON(t2) {
    return this.arcLengthDivisions = t2.arcLengthDivisions, this;
  }
};
var Vh = class extends Nh {
  constructor(t2 = 0, e2 = 0, i2 = 1, s2 = 1, r2 = 0, n2 = 2 * Math.PI, a2 = false, o2 = 0) {
    super(), this.isEllipseCurve = true, this.type = "EllipseCurve", this.aX = t2, this.aY = e2, this.xRadius = i2, this.yRadius = s2, this.aStartAngle = r2, this.aEndAngle = n2, this.aClockwise = a2, this.aRotation = o2;
  }
  getPoint(t2, e2 = new bs()) {
    const i2 = e2, s2 = 2 * Math.PI;
    let r2 = this.aEndAngle - this.aStartAngle;
    const n2 = Math.abs(r2) < Number.EPSILON;
    for (; r2 < 0; ) r2 += s2;
    for (; r2 > s2; ) r2 -= s2;
    r2 < Number.EPSILON && (r2 = n2 ? 0 : s2), true !== this.aClockwise || n2 || (r2 === s2 ? r2 = -s2 : r2 -= s2);
    const a2 = this.aStartAngle + t2 * r2;
    let o2 = this.aX + this.xRadius * Math.cos(a2), h2 = this.aY + this.yRadius * Math.sin(a2);
    if (0 !== this.aRotation) {
      const t3 = Math.cos(this.aRotation), e3 = Math.sin(this.aRotation), i3 = o2 - this.aX, s3 = h2 - this.aY;
      o2 = i3 * t3 - s3 * e3 + this.aX, h2 = i3 * e3 + s3 * t3 + this.aY;
    }
    return i2.set(o2, h2);
  }
  copy(t2) {
    return super.copy(t2), this.aX = t2.aX, this.aY = t2.aY, this.xRadius = t2.xRadius, this.yRadius = t2.yRadius, this.aStartAngle = t2.aStartAngle, this.aEndAngle = t2.aEndAngle, this.aClockwise = t2.aClockwise, this.aRotation = t2.aRotation, this;
  }
  toJSON() {
    const t2 = super.toJSON();
    return t2.aX = this.aX, t2.aY = this.aY, t2.xRadius = this.xRadius, t2.yRadius = this.yRadius, t2.aStartAngle = this.aStartAngle, t2.aEndAngle = this.aEndAngle, t2.aClockwise = this.aClockwise, t2.aRotation = this.aRotation, t2;
  }
  fromJSON(t2) {
    return super.fromJSON(t2), this.aX = t2.aX, this.aY = t2.aY, this.xRadius = t2.xRadius, this.yRadius = t2.yRadius, this.aStartAngle = t2.aStartAngle, this.aEndAngle = t2.aEndAngle, this.aClockwise = t2.aClockwise, this.aRotation = t2.aRotation, this;
  }
};
var Fh = class extends Vh {
  constructor(t2, e2, i2, s2, r2, n2) {
    super(t2, e2, i2, i2, s2, r2, n2), this.isArcCurve = true, this.type = "ArcCurve";
  }
};
function Lh() {
  let t2 = 0, e2 = 0, i2 = 0, s2 = 0;
  function r2(r3, n2, a2, o2) {
    t2 = r3, e2 = a2, i2 = -3 * r3 + 3 * n2 - 2 * a2 - o2, s2 = 2 * r3 - 2 * n2 + a2 + o2;
  }
  return { initCatmullRom: function(t3, e3, i3, s3, n2) {
    r2(e3, i3, n2 * (i3 - t3), n2 * (s3 - e3));
  }, initNonuniformCatmullRom: function(t3, e3, i3, s3, n2, a2, o2) {
    let h2 = (e3 - t3) / n2 - (i3 - t3) / (n2 + a2) + (i3 - e3) / a2, l2 = (i3 - e3) / a2 - (s3 - e3) / (a2 + o2) + (s3 - i3) / o2;
    h2 *= a2, l2 *= a2, r2(e3, i3, h2, l2);
  }, calc: function(r3) {
    const n2 = r3 * r3;
    return t2 + e2 * r3 + i2 * n2 + s2 * (n2 * r3);
  } };
}
var Eh = new ws();
var jh = new Lh();
var Dh = new Lh();
var Uh = new Lh();
var Wh = class extends Nh {
  constructor(t2 = [], e2 = false, i2 = "centripetal", s2 = 0.5) {
    super(), this.isCatmullRomCurve3 = true, this.type = "CatmullRomCurve3", this.points = t2, this.closed = e2, this.curveType = i2, this.tension = s2;
  }
  getPoint(t2, e2 = new ws()) {
    const i2 = e2, s2 = this.points, r2 = s2.length, n2 = (r2 - (this.closed ? 0 : 1)) * t2;
    let a2, o2, h2 = Math.floor(n2), l2 = n2 - h2;
    this.closed ? h2 += h2 > 0 ? 0 : (Math.floor(Math.abs(h2) / r2) + 1) * r2 : 0 === l2 && h2 === r2 - 1 && (h2 = r2 - 2, l2 = 1), this.closed || h2 > 0 ? a2 = s2[(h2 - 1) % r2] : (Eh.subVectors(s2[0], s2[1]).add(s2[0]), a2 = Eh);
    const c2 = s2[h2 % r2], u2 = s2[(h2 + 1) % r2];
    if (this.closed || h2 + 2 < r2 ? o2 = s2[(h2 + 2) % r2] : (Eh.subVectors(s2[r2 - 1], s2[r2 - 2]).add(s2[r2 - 1]), o2 = Eh), "centripetal" === this.curveType || "chordal" === this.curveType) {
      const t3 = "chordal" === this.curveType ? 0.5 : 0.25;
      let e3 = Math.pow(a2.distanceToSquared(c2), t3), i3 = Math.pow(c2.distanceToSquared(u2), t3), s3 = Math.pow(u2.distanceToSquared(o2), t3);
      i3 < 1e-4 && (i3 = 1), e3 < 1e-4 && (e3 = i3), s3 < 1e-4 && (s3 = i3), jh.initNonuniformCatmullRom(a2.x, c2.x, u2.x, o2.x, e3, i3, s3), Dh.initNonuniformCatmullRom(a2.y, c2.y, u2.y, o2.y, e3, i3, s3), Uh.initNonuniformCatmullRom(a2.z, c2.z, u2.z, o2.z, e3, i3, s3);
    } else "catmullrom" === this.curveType && (jh.initCatmullRom(a2.x, c2.x, u2.x, o2.x, this.tension), Dh.initCatmullRom(a2.y, c2.y, u2.y, o2.y, this.tension), Uh.initCatmullRom(a2.z, c2.z, u2.z, o2.z, this.tension));
    return i2.set(jh.calc(l2), Dh.calc(l2), Uh.calc(l2)), i2;
  }
  copy(t2) {
    super.copy(t2), this.points = [];
    for (let e2 = 0, i2 = t2.points.length; e2 < i2; e2++) {
      const i3 = t2.points[e2];
      this.points.push(i3.clone());
    }
    return this.closed = t2.closed, this.curveType = t2.curveType, this.tension = t2.tension, this;
  }
  toJSON() {
    const t2 = super.toJSON();
    t2.points = [];
    for (let e2 = 0, i2 = this.points.length; e2 < i2; e2++) {
      const i3 = this.points[e2];
      t2.points.push(i3.toArray());
    }
    return t2.closed = this.closed, t2.curveType = this.curveType, t2.tension = this.tension, t2;
  }
  fromJSON(t2) {
    super.fromJSON(t2), this.points = [];
    for (let e2 = 0, i2 = t2.points.length; e2 < i2; e2++) {
      const i3 = t2.points[e2];
      this.points.push(new ws().fromArray(i3));
    }
    return this.closed = t2.closed, this.curveType = t2.curveType, this.tension = t2.tension, this;
  }
};
function qh(t2, e2, i2, s2, r2) {
  const n2 = 0.5 * (s2 - e2), a2 = 0.5 * (r2 - i2), o2 = t2 * t2;
  return (2 * i2 - 2 * s2 + n2 + a2) * (t2 * o2) + (-3 * i2 + 3 * s2 - 2 * n2 - a2) * o2 + n2 * t2 + i2;
}
function Jh(t2, e2, i2, s2) {
  return (function(t3, e3) {
    const i3 = 1 - t3;
    return i3 * i3 * e3;
  })(t2, e2) + (function(t3, e3) {
    return 2 * (1 - t3) * t3 * e3;
  })(t2, i2) + (function(t3, e3) {
    return t3 * t3 * e3;
  })(t2, s2);
}
function Xh(t2, e2, i2, s2, r2) {
  return (function(t3, e3) {
    const i3 = 1 - t3;
    return i3 * i3 * i3 * e3;
  })(t2, e2) + (function(t3, e3) {
    const i3 = 1 - t3;
    return 3 * i3 * i3 * t3 * e3;
  })(t2, i2) + (function(t3, e3) {
    return 3 * (1 - t3) * t3 * t3 * e3;
  })(t2, s2) + (function(t3, e3) {
    return t3 * t3 * t3 * e3;
  })(t2, r2);
}
var Yh = class extends Nh {
  constructor(t2 = new bs(), e2 = new bs(), i2 = new bs(), s2 = new bs()) {
    super(), this.isCubicBezierCurve = true, this.type = "CubicBezierCurve", this.v0 = t2, this.v1 = e2, this.v2 = i2, this.v3 = s2;
  }
  getPoint(t2, e2 = new bs()) {
    const i2 = e2, s2 = this.v0, r2 = this.v1, n2 = this.v2, a2 = this.v3;
    return i2.set(Xh(t2, s2.x, r2.x, n2.x, a2.x), Xh(t2, s2.y, r2.y, n2.y, a2.y)), i2;
  }
  copy(t2) {
    return super.copy(t2), this.v0.copy(t2.v0), this.v1.copy(t2.v1), this.v2.copy(t2.v2), this.v3.copy(t2.v3), this;
  }
  toJSON() {
    const t2 = super.toJSON();
    return t2.v0 = this.v0.toArray(), t2.v1 = this.v1.toArray(), t2.v2 = this.v2.toArray(), t2.v3 = this.v3.toArray(), t2;
  }
  fromJSON(t2) {
    return super.fromJSON(t2), this.v0.fromArray(t2.v0), this.v1.fromArray(t2.v1), this.v2.fromArray(t2.v2), this.v3.fromArray(t2.v3), this;
  }
};
var Zh = class extends Nh {
  constructor(t2 = new ws(), e2 = new ws(), i2 = new ws(), s2 = new ws()) {
    super(), this.isCubicBezierCurve3 = true, this.type = "CubicBezierCurve3", this.v0 = t2, this.v1 = e2, this.v2 = i2, this.v3 = s2;
  }
  getPoint(t2, e2 = new ws()) {
    const i2 = e2, s2 = this.v0, r2 = this.v1, n2 = this.v2, a2 = this.v3;
    return i2.set(Xh(t2, s2.x, r2.x, n2.x, a2.x), Xh(t2, s2.y, r2.y, n2.y, a2.y), Xh(t2, s2.z, r2.z, n2.z, a2.z)), i2;
  }
  copy(t2) {
    return super.copy(t2), this.v0.copy(t2.v0), this.v1.copy(t2.v1), this.v2.copy(t2.v2), this.v3.copy(t2.v3), this;
  }
  toJSON() {
    const t2 = super.toJSON();
    return t2.v0 = this.v0.toArray(), t2.v1 = this.v1.toArray(), t2.v2 = this.v2.toArray(), t2.v3 = this.v3.toArray(), t2;
  }
  fromJSON(t2) {
    return super.fromJSON(t2), this.v0.fromArray(t2.v0), this.v1.fromArray(t2.v1), this.v2.fromArray(t2.v2), this.v3.fromArray(t2.v3), this;
  }
};
var Hh = class extends Nh {
  constructor(t2 = new bs(), e2 = new bs()) {
    super(), this.isLineCurve = true, this.type = "LineCurve", this.v1 = t2, this.v2 = e2;
  }
  getPoint(t2, e2 = new bs()) {
    const i2 = e2;
    return 1 === t2 ? i2.copy(this.v2) : (i2.copy(this.v2).sub(this.v1), i2.multiplyScalar(t2).add(this.v1)), i2;
  }
  getPointAt(t2, e2) {
    return this.getPoint(t2, e2);
  }
  getTangent(t2, e2 = new bs()) {
    return e2.subVectors(this.v2, this.v1).normalize();
  }
  getTangentAt(t2, e2) {
    return this.getTangent(t2, e2);
  }
  copy(t2) {
    return super.copy(t2), this.v1.copy(t2.v1), this.v2.copy(t2.v2), this;
  }
  toJSON() {
    const t2 = super.toJSON();
    return t2.v1 = this.v1.toArray(), t2.v2 = this.v2.toArray(), t2;
  }
  fromJSON(t2) {
    return super.fromJSON(t2), this.v1.fromArray(t2.v1), this.v2.fromArray(t2.v2), this;
  }
};
var Gh = class extends Nh {
  constructor(t2 = new ws(), e2 = new ws()) {
    super(), this.isLineCurve3 = true, this.type = "LineCurve3", this.v1 = t2, this.v2 = e2;
  }
  getPoint(t2, e2 = new ws()) {
    const i2 = e2;
    return 1 === t2 ? i2.copy(this.v2) : (i2.copy(this.v2).sub(this.v1), i2.multiplyScalar(t2).add(this.v1)), i2;
  }
  getPointAt(t2, e2) {
    return this.getPoint(t2, e2);
  }
  getTangent(t2, e2 = new ws()) {
    return e2.subVectors(this.v2, this.v1).normalize();
  }
  getTangentAt(t2, e2) {
    return this.getTangent(t2, e2);
  }
  copy(t2) {
    return super.copy(t2), this.v1.copy(t2.v1), this.v2.copy(t2.v2), this;
  }
  toJSON() {
    const t2 = super.toJSON();
    return t2.v1 = this.v1.toArray(), t2.v2 = this.v2.toArray(), t2;
  }
  fromJSON(t2) {
    return super.fromJSON(t2), this.v1.fromArray(t2.v1), this.v2.fromArray(t2.v2), this;
  }
};
var $h = class extends Nh {
  constructor(t2 = new bs(), e2 = new bs(), i2 = new bs()) {
    super(), this.isQuadraticBezierCurve = true, this.type = "QuadraticBezierCurve", this.v0 = t2, this.v1 = e2, this.v2 = i2;
  }
  getPoint(t2, e2 = new bs()) {
    const i2 = e2, s2 = this.v0, r2 = this.v1, n2 = this.v2;
    return i2.set(Jh(t2, s2.x, r2.x, n2.x), Jh(t2, s2.y, r2.y, n2.y)), i2;
  }
  copy(t2) {
    return super.copy(t2), this.v0.copy(t2.v0), this.v1.copy(t2.v1), this.v2.copy(t2.v2), this;
  }
  toJSON() {
    const t2 = super.toJSON();
    return t2.v0 = this.v0.toArray(), t2.v1 = this.v1.toArray(), t2.v2 = this.v2.toArray(), t2;
  }
  fromJSON(t2) {
    return super.fromJSON(t2), this.v0.fromArray(t2.v0), this.v1.fromArray(t2.v1), this.v2.fromArray(t2.v2), this;
  }
};
var Qh = class extends Nh {
  constructor(t2 = new ws(), e2 = new ws(), i2 = new ws()) {
    super(), this.isQuadraticBezierCurve3 = true, this.type = "QuadraticBezierCurve3", this.v0 = t2, this.v1 = e2, this.v2 = i2;
  }
  getPoint(t2, e2 = new ws()) {
    const i2 = e2, s2 = this.v0, r2 = this.v1, n2 = this.v2;
    return i2.set(Jh(t2, s2.x, r2.x, n2.x), Jh(t2, s2.y, r2.y, n2.y), Jh(t2, s2.z, r2.z, n2.z)), i2;
  }
  copy(t2) {
    return super.copy(t2), this.v0.copy(t2.v0), this.v1.copy(t2.v1), this.v2.copy(t2.v2), this;
  }
  toJSON() {
    const t2 = super.toJSON();
    return t2.v0 = this.v0.toArray(), t2.v1 = this.v1.toArray(), t2.v2 = this.v2.toArray(), t2;
  }
  fromJSON(t2) {
    return super.fromJSON(t2), this.v0.fromArray(t2.v0), this.v1.fromArray(t2.v1), this.v2.fromArray(t2.v2), this;
  }
};
var Kh = class extends Nh {
  constructor(t2 = []) {
    super(), this.isSplineCurve = true, this.type = "SplineCurve", this.points = t2;
  }
  getPoint(t2, e2 = new bs()) {
    const i2 = e2, s2 = this.points, r2 = (s2.length - 1) * t2, n2 = Math.floor(r2), a2 = r2 - n2, o2 = s2[0 === n2 ? n2 : n2 - 1], h2 = s2[n2], l2 = s2[n2 > s2.length - 2 ? s2.length - 1 : n2 + 1], c2 = s2[n2 > s2.length - 3 ? s2.length - 1 : n2 + 2];
    return i2.set(qh(a2, o2.x, h2.x, l2.x, c2.x), qh(a2, o2.y, h2.y, l2.y, c2.y)), i2;
  }
  copy(t2) {
    super.copy(t2), this.points = [];
    for (let e2 = 0, i2 = t2.points.length; e2 < i2; e2++) {
      const i3 = t2.points[e2];
      this.points.push(i3.clone());
    }
    return this;
  }
  toJSON() {
    const t2 = super.toJSON();
    t2.points = [];
    for (let e2 = 0, i2 = this.points.length; e2 < i2; e2++) {
      const i3 = this.points[e2];
      t2.points.push(i3.toArray());
    }
    return t2;
  }
  fromJSON(t2) {
    super.fromJSON(t2), this.points = [];
    for (let e2 = 0, i2 = t2.points.length; e2 < i2; e2++) {
      const i3 = t2.points[e2];
      this.points.push(new bs().fromArray(i3));
    }
    return this;
  }
};
var tl = Object.freeze({ __proto__: null, ArcCurve: Fh, CatmullRomCurve3: Wh, CubicBezierCurve: Yh, CubicBezierCurve3: Zh, EllipseCurve: Vh, LineCurve: Hh, LineCurve3: Gh, QuadraticBezierCurve: $h, QuadraticBezierCurve3: Qh, SplineCurve: Kh });
var el = class extends Nh {
  constructor() {
    super(), this.type = "CurvePath", this.curves = [], this.autoClose = false;
  }
  add(t2) {
    this.curves.push(t2);
  }
  closePath() {
    const t2 = this.curves[0].getPoint(0), e2 = this.curves[this.curves.length - 1].getPoint(1);
    if (!t2.equals(e2)) {
      const i2 = true === t2.isVector2 ? "LineCurve" : "LineCurve3";
      this.curves.push(new tl[i2](e2, t2));
    }
    return this;
  }
  getPoint(t2, e2) {
    const i2 = t2 * this.getLength(), s2 = this.getCurveLengths();
    let r2 = 0;
    for (; r2 < s2.length; ) {
      if (s2[r2] >= i2) {
        const t3 = s2[r2] - i2, n2 = this.curves[r2], a2 = n2.getLength(), o2 = 0 === a2 ? 0 : 1 - t3 / a2;
        return n2.getPointAt(o2, e2);
      }
      r2++;
    }
    return null;
  }
  getLength() {
    const t2 = this.getCurveLengths();
    return t2[t2.length - 1];
  }
  updateArcLengths() {
    this.needsUpdate = true, this.cacheLengths = null, this.getCurveLengths();
  }
  getCurveLengths() {
    if (this.cacheLengths && this.cacheLengths.length === this.curves.length) return this.cacheLengths;
    const t2 = [];
    let e2 = 0;
    for (let i2 = 0, s2 = this.curves.length; i2 < s2; i2++) e2 += this.curves[i2].getLength(), t2.push(e2);
    return this.cacheLengths = t2, t2;
  }
  getSpacedPoints(t2 = 40) {
    const e2 = [];
    for (let i2 = 0; i2 <= t2; i2++) e2.push(this.getPoint(i2 / t2));
    return this.autoClose && e2.push(e2[0]), e2;
  }
  getPoints(t2 = 12) {
    const e2 = [];
    let i2;
    for (let s2 = 0, r2 = this.curves; s2 < r2.length; s2++) {
      const n2 = r2[s2], a2 = n2.isEllipseCurve ? 2 * t2 : n2.isLineCurve || n2.isLineCurve3 ? 1 : n2.isSplineCurve ? t2 * n2.points.length : t2, o2 = n2.getPoints(a2);
      for (let t3 = 0; t3 < o2.length; t3++) {
        const s3 = o2[t3];
        i2 && i2.equals(s3) || (e2.push(s3), i2 = s3);
      }
    }
    return this.autoClose && e2.length > 1 && !e2[e2.length - 1].equals(e2[0]) && e2.push(e2[0]), e2;
  }
  copy(t2) {
    super.copy(t2), this.curves = [];
    for (let e2 = 0, i2 = t2.curves.length; e2 < i2; e2++) {
      const i3 = t2.curves[e2];
      this.curves.push(i3.clone());
    }
    return this.autoClose = t2.autoClose, this;
  }
  toJSON() {
    const t2 = super.toJSON();
    t2.autoClose = this.autoClose, t2.curves = [];
    for (let e2 = 0, i2 = this.curves.length; e2 < i2; e2++) {
      const i3 = this.curves[e2];
      t2.curves.push(i3.toJSON());
    }
    return t2;
  }
  fromJSON(t2) {
    super.fromJSON(t2), this.autoClose = t2.autoClose, this.curves = [];
    for (let e2 = 0, i2 = t2.curves.length; e2 < i2; e2++) {
      const i3 = t2.curves[e2];
      this.curves.push(new tl[i3.type]().fromJSON(i3));
    }
    return this;
  }
};
var il = class extends el {
  constructor(t2) {
    super(), this.type = "Path", this.currentPoint = new bs(), t2 && this.setFromPoints(t2);
  }
  setFromPoints(t2) {
    this.moveTo(t2[0].x, t2[0].y);
    for (let e2 = 1, i2 = t2.length; e2 < i2; e2++) this.lineTo(t2[e2].x, t2[e2].y);
    return this;
  }
  moveTo(t2, e2) {
    return this.currentPoint.set(t2, e2), this;
  }
  lineTo(t2, e2) {
    const i2 = new Hh(this.currentPoint.clone(), new bs(t2, e2));
    return this.curves.push(i2), this.currentPoint.set(t2, e2), this;
  }
  quadraticCurveTo(t2, e2, i2, s2) {
    const r2 = new $h(this.currentPoint.clone(), new bs(t2, e2), new bs(i2, s2));
    return this.curves.push(r2), this.currentPoint.set(i2, s2), this;
  }
  bezierCurveTo(t2, e2, i2, s2, r2, n2) {
    const a2 = new Yh(this.currentPoint.clone(), new bs(t2, e2), new bs(i2, s2), new bs(r2, n2));
    return this.curves.push(a2), this.currentPoint.set(r2, n2), this;
  }
  splineThru(t2) {
    const e2 = [this.currentPoint.clone()].concat(t2), i2 = new Kh(e2);
    return this.curves.push(i2), this.currentPoint.copy(t2[t2.length - 1]), this;
  }
  arc(t2, e2, i2, s2, r2, n2) {
    const a2 = this.currentPoint.x, o2 = this.currentPoint.y;
    return this.absarc(t2 + a2, e2 + o2, i2, s2, r2, n2), this;
  }
  absarc(t2, e2, i2, s2, r2, n2) {
    return this.absellipse(t2, e2, i2, i2, s2, r2, n2), this;
  }
  ellipse(t2, e2, i2, s2, r2, n2, a2, o2) {
    const h2 = this.currentPoint.x, l2 = this.currentPoint.y;
    return this.absellipse(t2 + h2, e2 + l2, i2, s2, r2, n2, a2, o2), this;
  }
  absellipse(t2, e2, i2, s2, r2, n2, a2, o2) {
    const h2 = new Vh(t2, e2, i2, s2, r2, n2, a2, o2);
    if (this.curves.length > 0) {
      const t3 = h2.getPoint(0);
      t3.equals(this.currentPoint) || this.lineTo(t3.x, t3.y);
    }
    this.curves.push(h2);
    const l2 = h2.getPoint(1);
    return this.currentPoint.copy(l2), this;
  }
  copy(t2) {
    return super.copy(t2), this.currentPoint.copy(t2.currentPoint), this;
  }
  toJSON() {
    const t2 = super.toJSON();
    return t2.currentPoint = this.currentPoint.toArray(), t2;
  }
  fromJSON(t2) {
    return super.fromJSON(t2), this.currentPoint.fromArray(t2.currentPoint), this;
  }
};
var sl = class extends il {
  constructor(t2) {
    super(t2), this.uuid = ds(), this.type = "Shape", this.holes = [];
  }
  getPointsHoles(t2) {
    const e2 = [];
    for (let i2 = 0, s2 = this.holes.length; i2 < s2; i2++) e2[i2] = this.holes[i2].getPoints(t2);
    return e2;
  }
  extractPoints(t2) {
    return { shape: this.getPoints(t2), holes: this.getPointsHoles(t2) };
  }
  copy(t2) {
    super.copy(t2), this.holes = [];
    for (let e2 = 0, i2 = t2.holes.length; e2 < i2; e2++) {
      const i3 = t2.holes[e2];
      this.holes.push(i3.clone());
    }
    return this;
  }
  toJSON() {
    const t2 = super.toJSON();
    t2.uuid = this.uuid, t2.holes = [];
    for (let e2 = 0, i2 = this.holes.length; e2 < i2; e2++) {
      const i3 = this.holes[e2];
      t2.holes.push(i3.toJSON());
    }
    return t2;
  }
  fromJSON(t2) {
    super.fromJSON(t2), this.uuid = t2.uuid, this.holes = [];
    for (let e2 = 0, i2 = t2.holes.length; e2 < i2; e2++) {
      const i3 = t2.holes[e2];
      this.holes.push(new il().fromJSON(i3));
    }
    return this;
  }
};
function rl(t2, e2, i2 = 2) {
  const s2 = e2 && e2.length, r2 = s2 ? e2[0] * i2 : t2.length;
  let n2 = nl(t2, 0, r2, i2, true);
  const a2 = [];
  if (!n2 || n2.next === n2.prev) return a2;
  let o2, h2, l2;
  if (s2 && (n2 = (function(t3, e3, i3, s3) {
    const r3 = [];
    for (let i4 = 0, n3 = e3.length; i4 < n3; i4++) {
      const a3 = nl(t3, e3[i4] * s3, i4 < n3 - 1 ? e3[i4 + 1] * s3 : t3.length, s3, false);
      a3 === a3.next && (a3.steiner = true), r3.push(gl(a3));
    }
    r3.sort(dl);
    for (let t4 = 0; t4 < r3.length; t4++) i3 = pl(r3[t4], i3);
    return i3;
  })(t2, e2, n2, i2)), t2.length > 80 * i2) {
    o2 = t2[0], h2 = t2[1];
    let e3 = o2, s3 = h2;
    for (let n3 = i2; n3 < r2; n3 += i2) {
      const i3 = t2[n3], r3 = t2[n3 + 1];
      i3 < o2 && (o2 = i3), r3 < h2 && (h2 = r3), i3 > e3 && (e3 = i3), r3 > s3 && (s3 = r3);
    }
    l2 = Math.max(e3 - o2, s3 - h2), l2 = 0 !== l2 ? 32767 / l2 : 0;
  }
  return ol(n2, a2, i2, o2, h2, l2, 0), a2;
}
function nl(t2, e2, i2, s2, r2) {
  let n2;
  if (r2 === (function(t3, e3, i3, s3) {
    let r3 = 0;
    for (let n3 = e3, a2 = i3 - s3; n3 < i3; n3 += s3) r3 += (t3[a2] - t3[n3]) * (t3[n3 + 1] + t3[a2 + 1]), a2 = n3;
    return r3;
  })(t2, e2, i2, s2) > 0) for (let r3 = e2; r3 < i2; r3 += s2) n2 = zl(r3 / s2 | 0, t2[r3], t2[r3 + 1], n2);
  else for (let r3 = i2 - s2; r3 >= e2; r3 -= s2) n2 = zl(r3 / s2 | 0, t2[r3], t2[r3 + 1], n2);
  return n2 && wl(n2, n2.next) && (Cl(n2), n2 = n2.next), n2;
}
function al(t2, e2) {
  if (!t2) return t2;
  e2 || (e2 = t2);
  let i2, s2 = t2;
  do {
    if (i2 = false, s2.steiner || !wl(s2, s2.next) && 0 !== vl(s2.prev, s2, s2.next)) s2 = s2.next;
    else {
      if (Cl(s2), s2 = e2 = s2.prev, s2 === s2.next) break;
      i2 = true;
    }
  } while (i2 || s2 !== e2);
  return e2;
}
function ol(t2, e2, i2, s2, r2, n2, a2) {
  if (!t2) return;
  !a2 && n2 && (function(t3, e3, i3, s3) {
    let r3 = t3;
    do {
      0 === r3.z && (r3.z = yl(r3.x, r3.y, e3, i3, s3)), r3.prevZ = r3.prev, r3.nextZ = r3.next, r3 = r3.next;
    } while (r3 !== t3);
    r3.prevZ.nextZ = null, r3.prevZ = null, (function(t4) {
      let e4, i4 = 1;
      do {
        let s4, r4 = t4;
        t4 = null;
        let n3 = null;
        for (e4 = 0; r4; ) {
          e4++;
          let a3 = r4, o3 = 0;
          for (let t5 = 0; t5 < i4 && (o3++, a3 = a3.nextZ, a3); t5++) ;
          let h2 = i4;
          for (; o3 > 0 || h2 > 0 && a3; ) 0 !== o3 && (0 === h2 || !a3 || r4.z <= a3.z) ? (s4 = r4, r4 = r4.nextZ, o3--) : (s4 = a3, a3 = a3.nextZ, h2--), n3 ? n3.nextZ = s4 : t4 = s4, s4.prevZ = n3, n3 = s4;
          r4 = a3;
        }
        n3.nextZ = null, i4 *= 2;
      } while (e4 > 1);
    })(r3);
  })(t2, s2, r2, n2);
  let o2 = t2;
  for (; t2.prev !== t2.next; ) {
    const h2 = t2.prev, l2 = t2.next;
    if (n2 ? ll(t2, s2, r2, n2) : hl(t2)) e2.push(h2.i, t2.i, l2.i), Cl(t2), t2 = l2.next, o2 = l2.next;
    else if ((t2 = l2) === o2) {
      a2 ? 1 === a2 ? ol(t2 = cl(al(t2), e2), e2, i2, s2, r2, n2, 2) : 2 === a2 && ul(t2, e2, i2, s2, r2, n2) : ol(al(t2), e2, i2, s2, r2, n2, 1);
      break;
    }
  }
}
function hl(t2) {
  const e2 = t2.prev, i2 = t2, s2 = t2.next;
  if (vl(e2, i2, s2) >= 0) return false;
  const r2 = e2.x, n2 = i2.x, a2 = s2.x, o2 = e2.y, h2 = i2.y, l2 = s2.y, c2 = Math.min(r2, n2, a2), u2 = Math.min(o2, h2, l2), d2 = Math.max(r2, n2, a2), p2 = Math.max(o2, h2, l2);
  let m2 = s2.next;
  for (; m2 !== e2; ) {
    if (m2.x >= c2 && m2.x <= d2 && m2.y >= u2 && m2.y <= p2 && xl(r2, o2, n2, h2, a2, l2, m2.x, m2.y) && vl(m2.prev, m2, m2.next) >= 0) return false;
    m2 = m2.next;
  }
  return true;
}
function ll(t2, e2, i2, s2) {
  const r2 = t2.prev, n2 = t2, a2 = t2.next;
  if (vl(r2, n2, a2) >= 0) return false;
  const o2 = r2.x, h2 = n2.x, l2 = a2.x, c2 = r2.y, u2 = n2.y, d2 = a2.y, p2 = Math.min(o2, h2, l2), m2 = Math.min(c2, u2, d2), y2 = Math.max(o2, h2, l2), g2 = Math.max(c2, u2, d2), f2 = yl(p2, m2, e2, i2, s2), x2 = yl(y2, g2, e2, i2, s2);
  let b2 = t2.prevZ, v2 = t2.nextZ;
  for (; b2 && b2.z >= f2 && v2 && v2.z <= x2; ) {
    if (b2.x >= p2 && b2.x <= y2 && b2.y >= m2 && b2.y <= g2 && b2 !== r2 && b2 !== a2 && xl(o2, c2, h2, u2, l2, d2, b2.x, b2.y) && vl(b2.prev, b2, b2.next) >= 0) return false;
    if (b2 = b2.prevZ, v2.x >= p2 && v2.x <= y2 && v2.y >= m2 && v2.y <= g2 && v2 !== r2 && v2 !== a2 && xl(o2, c2, h2, u2, l2, d2, v2.x, v2.y) && vl(v2.prev, v2, v2.next) >= 0) return false;
    v2 = v2.nextZ;
  }
  for (; b2 && b2.z >= f2; ) {
    if (b2.x >= p2 && b2.x <= y2 && b2.y >= m2 && b2.y <= g2 && b2 !== r2 && b2 !== a2 && xl(o2, c2, h2, u2, l2, d2, b2.x, b2.y) && vl(b2.prev, b2, b2.next) >= 0) return false;
    b2 = b2.prevZ;
  }
  for (; v2 && v2.z <= x2; ) {
    if (v2.x >= p2 && v2.x <= y2 && v2.y >= m2 && v2.y <= g2 && v2 !== r2 && v2 !== a2 && xl(o2, c2, h2, u2, l2, d2, v2.x, v2.y) && vl(v2.prev, v2, v2.next) >= 0) return false;
    v2 = v2.nextZ;
  }
  return true;
}
function cl(t2, e2) {
  let i2 = t2;
  do {
    const s2 = i2.prev, r2 = i2.next.next;
    !wl(s2, r2) && Ml(s2, i2, i2.next, r2) && Al(s2, r2) && Al(r2, s2) && (e2.push(s2.i, i2.i, r2.i), Cl(i2), Cl(i2.next), i2 = t2 = r2), i2 = i2.next;
  } while (i2 !== t2);
  return al(i2);
}
function ul(t2, e2, i2, s2, r2, n2) {
  let a2 = t2;
  do {
    let t3 = a2.next.next;
    for (; t3 !== a2.prev; ) {
      if (a2.i !== t3.i && bl(a2, t3)) {
        let o2 = Tl(a2, t3);
        return a2 = al(a2, a2.next), o2 = al(o2, o2.next), ol(a2, e2, i2, s2, r2, n2, 0), void ol(o2, e2, i2, s2, r2, n2, 0);
      }
      t3 = t3.next;
    }
    a2 = a2.next;
  } while (a2 !== t2);
}
function dl(t2, e2) {
  let i2 = t2.x - e2.x;
  if (0 === i2 && (i2 = t2.y - e2.y, 0 === i2)) {
    i2 = (t2.next.y - t2.y) / (t2.next.x - t2.x) - (e2.next.y - e2.y) / (e2.next.x - e2.x);
  }
  return i2;
}
function pl(t2, e2) {
  const i2 = (function(t3, e3) {
    let i3 = e3;
    const s3 = t3.x, r2 = t3.y;
    let n2, a2 = -1 / 0;
    if (wl(t3, i3)) return i3;
    do {
      if (wl(t3, i3.next)) return i3.next;
      if (r2 <= i3.y && r2 >= i3.next.y && i3.next.y !== i3.y) {
        const t4 = i3.x + (r2 - i3.y) * (i3.next.x - i3.x) / (i3.next.y - i3.y);
        if (t4 <= s3 && t4 > a2 && (a2 = t4, n2 = i3.x < i3.next.x ? i3 : i3.next, t4 === s3)) return n2;
      }
      i3 = i3.next;
    } while (i3 !== e3);
    if (!n2) return null;
    const o2 = n2, h2 = n2.x, l2 = n2.y;
    let c2 = 1 / 0;
    i3 = n2;
    do {
      if (s3 >= i3.x && i3.x >= h2 && s3 !== i3.x && fl(r2 < l2 ? s3 : a2, r2, h2, l2, r2 < l2 ? a2 : s3, r2, i3.x, i3.y)) {
        const e4 = Math.abs(r2 - i3.y) / (s3 - i3.x);
        Al(i3, t3) && (e4 < c2 || e4 === c2 && (i3.x > n2.x || i3.x === n2.x && ml(n2, i3))) && (n2 = i3, c2 = e4);
      }
      i3 = i3.next;
    } while (i3 !== o2);
    return n2;
  })(t2, e2);
  if (!i2) return e2;
  const s2 = Tl(i2, t2);
  return al(s2, s2.next), al(i2, i2.next);
}
function ml(t2, e2) {
  return vl(t2.prev, t2, e2.prev) < 0 && vl(e2.next, t2, t2.next) < 0;
}
function yl(t2, e2, i2, s2, r2) {
  return (t2 = 1431655765 & ((t2 = 858993459 & ((t2 = 252645135 & ((t2 = 16711935 & ((t2 = (t2 - i2) * r2 | 0) | t2 << 8)) | t2 << 4)) | t2 << 2)) | t2 << 1)) | (e2 = 1431655765 & ((e2 = 858993459 & ((e2 = 252645135 & ((e2 = 16711935 & ((e2 = (e2 - s2) * r2 | 0) | e2 << 8)) | e2 << 4)) | e2 << 2)) | e2 << 1)) << 1;
}
function gl(t2) {
  let e2 = t2, i2 = t2;
  do {
    (e2.x < i2.x || e2.x === i2.x && e2.y < i2.y) && (i2 = e2), e2 = e2.next;
  } while (e2 !== t2);
  return i2;
}
function fl(t2, e2, i2, s2, r2, n2, a2, o2) {
  return (r2 - a2) * (e2 - o2) >= (t2 - a2) * (n2 - o2) && (t2 - a2) * (s2 - o2) >= (i2 - a2) * (e2 - o2) && (i2 - a2) * (n2 - o2) >= (r2 - a2) * (s2 - o2);
}
function xl(t2, e2, i2, s2, r2, n2, a2, o2) {
  return !(t2 === a2 && e2 === o2) && fl(t2, e2, i2, s2, r2, n2, a2, o2);
}
function bl(t2, e2) {
  return t2.next.i !== e2.i && t2.prev.i !== e2.i && !(function(t3, e3) {
    let i2 = t3;
    do {
      if (i2.i !== t3.i && i2.next.i !== t3.i && i2.i !== e3.i && i2.next.i !== e3.i && Ml(i2, i2.next, t3, e3)) return true;
      i2 = i2.next;
    } while (i2 !== t3);
    return false;
  })(t2, e2) && (Al(t2, e2) && Al(e2, t2) && (function(t3, e3) {
    let i2 = t3, s2 = false;
    const r2 = (t3.x + e3.x) / 2, n2 = (t3.y + e3.y) / 2;
    do {
      i2.y > n2 != i2.next.y > n2 && i2.next.y !== i2.y && r2 < (i2.next.x - i2.x) * (n2 - i2.y) / (i2.next.y - i2.y) + i2.x && (s2 = !s2), i2 = i2.next;
    } while (i2 !== t3);
    return s2;
  })(t2, e2) && (vl(t2.prev, t2, e2.prev) || vl(t2, e2.prev, e2)) || wl(t2, e2) && vl(t2.prev, t2, t2.next) > 0 && vl(e2.prev, e2, e2.next) > 0);
}
function vl(t2, e2, i2) {
  return (e2.y - t2.y) * (i2.x - e2.x) - (e2.x - t2.x) * (i2.y - e2.y);
}
function wl(t2, e2) {
  return t2.x === e2.x && t2.y === e2.y;
}
function Ml(t2, e2, i2, s2) {
  const r2 = _l(vl(t2, e2, i2)), n2 = _l(vl(t2, e2, s2)), a2 = _l(vl(i2, s2, t2)), o2 = _l(vl(i2, s2, e2));
  return r2 !== n2 && a2 !== o2 || (!(0 !== r2 || !Sl(t2, i2, e2)) || (!(0 !== n2 || !Sl(t2, s2, e2)) || (!(0 !== a2 || !Sl(i2, t2, s2)) || !(0 !== o2 || !Sl(i2, e2, s2)))));
}
function Sl(t2, e2, i2) {
  return e2.x <= Math.max(t2.x, i2.x) && e2.x >= Math.min(t2.x, i2.x) && e2.y <= Math.max(t2.y, i2.y) && e2.y >= Math.min(t2.y, i2.y);
}
function _l(t2) {
  return t2 > 0 ? 1 : t2 < 0 ? -1 : 0;
}
function Al(t2, e2) {
  return vl(t2.prev, t2, t2.next) < 0 ? vl(t2, e2, t2.next) >= 0 && vl(t2, t2.prev, e2) >= 0 : vl(t2, e2, t2.prev) < 0 || vl(t2, t2.next, e2) < 0;
}
function Tl(t2, e2) {
  const i2 = Il(t2.i, t2.x, t2.y), s2 = Il(e2.i, e2.x, e2.y), r2 = t2.next, n2 = e2.prev;
  return t2.next = e2, e2.prev = t2, i2.next = r2, r2.prev = i2, s2.next = i2, i2.prev = s2, n2.next = s2, s2.prev = n2, s2;
}
function zl(t2, e2, i2, s2) {
  const r2 = Il(t2, e2, i2);
  return s2 ? (r2.next = s2.next, r2.prev = s2, s2.next.prev = r2, s2.next = r2) : (r2.prev = r2, r2.next = r2), r2;
}
function Cl(t2) {
  t2.next.prev = t2.prev, t2.prev.next = t2.next, t2.prevZ && (t2.prevZ.nextZ = t2.nextZ), t2.nextZ && (t2.nextZ.prevZ = t2.prevZ);
}
function Il(t2, e2, i2) {
  return { i: t2, x: e2, y: i2, prev: null, next: null, z: 0, prevZ: null, nextZ: null, steiner: false };
}
var Bl = class {
  static triangulate(t2, e2, i2 = 2) {
    return rl(t2, e2, i2);
  }
};
var kl = class _kl {
  static area(t2) {
    const e2 = t2.length;
    let i2 = 0;
    for (let s2 = e2 - 1, r2 = 0; r2 < e2; s2 = r2++) i2 += t2[s2].x * t2[r2].y - t2[r2].x * t2[s2].y;
    return 0.5 * i2;
  }
  static isClockWise(t2) {
    return _kl.area(t2) < 0;
  }
  static triangulateShape(t2, e2) {
    const i2 = [], s2 = [], r2 = [];
    Ol(t2), Pl(i2, t2);
    let n2 = t2.length;
    e2.forEach(Ol);
    for (let t3 = 0; t3 < e2.length; t3++) s2.push(n2), n2 += e2[t3].length, Pl(i2, e2[t3]);
    const a2 = Bl.triangulate(i2, s2);
    for (let t3 = 0; t3 < a2.length; t3 += 3) r2.push(a2.slice(t3, t3 + 3));
    return r2;
  }
};
function Ol(t2) {
  const e2 = t2.length;
  e2 > 2 && t2[e2 - 1].equals(t2[0]) && t2.pop();
}
function Pl(t2, e2) {
  for (let i2 = 0; i2 < e2.length; i2++) t2.push(e2[i2].x), t2.push(e2[i2].y);
}
var Rl = class _Rl extends Wn {
  constructor(t2 = new sl([new bs(0.5, 0.5), new bs(-0.5, 0.5), new bs(-0.5, -0.5), new bs(0.5, -0.5)]), e2 = {}) {
    super(), this.type = "ExtrudeGeometry", this.parameters = { shapes: t2, options: e2 }, t2 = Array.isArray(t2) ? t2 : [t2];
    const i2 = this, s2 = [], r2 = [];
    for (let e3 = 0, i3 = t2.length; e3 < i3; e3++) {
      n2(t2[e3]);
    }
    function n2(t3) {
      const n3 = [], a2 = void 0 !== e2.curveSegments ? e2.curveSegments : 12, o2 = void 0 !== e2.steps ? e2.steps : 1, h2 = void 0 !== e2.depth ? e2.depth : 1;
      let l2 = void 0 === e2.bevelEnabled || e2.bevelEnabled, c2 = void 0 !== e2.bevelThickness ? e2.bevelThickness : 0.2, u2 = void 0 !== e2.bevelSize ? e2.bevelSize : c2 - 0.1, d2 = void 0 !== e2.bevelOffset ? e2.bevelOffset : 0, p2 = void 0 !== e2.bevelSegments ? e2.bevelSegments : 3;
      const m2 = e2.extrudePath, y2 = void 0 !== e2.UVGenerator ? e2.UVGenerator : Nl;
      let g2, f2, x2, b2, v2, w2 = false;
      if (m2) {
        g2 = m2.getSpacedPoints(o2), w2 = true, l2 = false;
        const t4 = !!m2.isCatmullRomCurve3 && m2.closed;
        f2 = m2.computeFrenetFrames(o2, t4), x2 = new ws(), b2 = new ws(), v2 = new ws();
      }
      l2 || (p2 = 0, c2 = 0, u2 = 0, d2 = 0);
      const M2 = t3.extractPoints(a2);
      let S2 = M2.shape;
      const _2 = M2.holes;
      if (!kl.isClockWise(S2)) {
        S2 = S2.reverse();
        for (let t4 = 0, e3 = _2.length; t4 < e3; t4++) {
          const e4 = _2[t4];
          kl.isClockWise(e4) && (_2[t4] = e4.reverse());
        }
      }
      function A2(t4) {
        const e3 = 1e-10 * 1e-10;
        let i3 = t4[0];
        for (let s3 = 1; s3 <= t4.length; s3++) {
          const r3 = s3 % t4.length, n4 = t4[r3], a3 = n4.x - i3.x, o3 = n4.y - i3.y, h3 = a3 * a3 + o3 * o3, l3 = Math.max(Math.abs(n4.x), Math.abs(n4.y), Math.abs(i3.x), Math.abs(i3.y));
          h3 <= e3 * l3 * l3 ? (t4.splice(r3, 1), s3--) : i3 = n4;
        }
      }
      A2(S2), _2.forEach(A2);
      const T2 = _2.length, z2 = S2;
      for (let t4 = 0; t4 < T2; t4++) {
        const e3 = _2[t4];
        S2 = S2.concat(e3);
      }
      function C2(t4, e3, i3) {
        return e3 || rs("ExtrudeGeometry: vec does not exist"), t4.clone().addScaledVector(e3, i3);
      }
      const I2 = S2.length;
      function B2(t4, e3, i3) {
        let s3, r3, n4;
        const a3 = t4.x - e3.x, o3 = t4.y - e3.y, h3 = i3.x - t4.x, l3 = i3.y - t4.y, c3 = a3 * a3 + o3 * o3, u3 = a3 * l3 - o3 * h3;
        if (Math.abs(u3) > Number.EPSILON) {
          const u4 = Math.sqrt(c3), d3 = Math.sqrt(h3 * h3 + l3 * l3), p3 = e3.x - o3 / u4, m3 = e3.y + a3 / u4, y3 = ((i3.x - l3 / d3 - p3) * l3 - (i3.y + h3 / d3 - m3) * h3) / (a3 * l3 - o3 * h3);
          s3 = p3 + a3 * y3 - t4.x, r3 = m3 + o3 * y3 - t4.y;
          const g3 = s3 * s3 + r3 * r3;
          if (g3 <= 2) return new bs(s3, r3);
          n4 = Math.sqrt(g3 / 2);
        } else {
          let t5 = false;
          a3 > Number.EPSILON ? h3 > Number.EPSILON && (t5 = true) : a3 < -Number.EPSILON ? h3 < -Number.EPSILON && (t5 = true) : Math.sign(o3) === Math.sign(l3) && (t5 = true), t5 ? (s3 = -o3, r3 = a3, n4 = Math.sqrt(c3)) : (s3 = a3, r3 = o3, n4 = Math.sqrt(c3 / 2));
        }
        return new bs(s3 / n4, r3 / n4);
      }
      const k2 = [];
      for (let t4 = 0, e3 = z2.length, i3 = e3 - 1, s3 = t4 + 1; t4 < e3; t4++, i3++, s3++) i3 === e3 && (i3 = 0), s3 === e3 && (s3 = 0), k2[t4] = B2(z2[t4], z2[i3], z2[s3]);
      const O2 = [];
      let P2, R2, N2 = k2.concat();
      for (let t4 = 0, e3 = T2; t4 < e3; t4++) {
        const e4 = _2[t4];
        P2 = [];
        for (let t5 = 0, i3 = e4.length, s3 = i3 - 1, r3 = t5 + 1; t5 < i3; t5++, s3++, r3++) s3 === i3 && (s3 = 0), r3 === i3 && (r3 = 0), P2[t5] = B2(e4[t5], e4[s3], e4[r3]);
        O2.push(P2), N2 = N2.concat(P2);
      }
      if (0 === p2) R2 = kl.triangulateShape(z2, _2);
      else {
        const t4 = [], e3 = [];
        for (let i3 = 0; i3 < p2; i3++) {
          const s3 = i3 / p2, r3 = c2 * Math.cos(s3 * Math.PI / 2), n4 = u2 * Math.sin(s3 * Math.PI / 2) + d2;
          for (let e4 = 0, i4 = z2.length; e4 < i4; e4++) {
            const i5 = C2(z2[e4], k2[e4], n4);
            E2(i5.x, i5.y, -r3), 0 === s3 && t4.push(i5);
          }
          for (let t5 = 0, i4 = T2; t5 < i4; t5++) {
            const i5 = _2[t5];
            P2 = O2[t5];
            const a3 = [];
            for (let t6 = 0, e4 = i5.length; t6 < e4; t6++) {
              const e5 = C2(i5[t6], P2[t6], n4);
              E2(e5.x, e5.y, -r3), 0 === s3 && a3.push(e5);
            }
            0 === s3 && e3.push(a3);
          }
        }
        R2 = kl.triangulateShape(t4, e3);
      }
      const V2 = R2.length, F2 = u2 + d2;
      for (let t4 = 0; t4 < I2; t4++) {
        const e3 = l2 ? C2(S2[t4], N2[t4], F2) : S2[t4];
        w2 ? (b2.copy(f2.normals[0]).multiplyScalar(e3.x), x2.copy(f2.binormals[0]).multiplyScalar(e3.y), v2.copy(g2[0]).add(b2).add(x2), E2(v2.x, v2.y, v2.z)) : E2(e3.x, e3.y, 0);
      }
      for (let t4 = 1; t4 <= o2; t4++) for (let e3 = 0; e3 < I2; e3++) {
        const i3 = l2 ? C2(S2[e3], N2[e3], F2) : S2[e3];
        w2 ? (b2.copy(f2.normals[t4]).multiplyScalar(i3.x), x2.copy(f2.binormals[t4]).multiplyScalar(i3.y), v2.copy(g2[t4]).add(b2).add(x2), E2(v2.x, v2.y, v2.z)) : E2(i3.x, i3.y, h2 / o2 * t4);
      }
      for (let t4 = p2 - 1; t4 >= 0; t4--) {
        const e3 = t4 / p2, i3 = c2 * Math.cos(e3 * Math.PI / 2), s3 = u2 * Math.sin(e3 * Math.PI / 2) + d2;
        for (let t5 = 0, e4 = z2.length; t5 < e4; t5++) {
          const e5 = C2(z2[t5], k2[t5], s3);
          E2(e5.x, e5.y, h2 + i3);
        }
        for (let t5 = 0, e4 = _2.length; t5 < e4; t5++) {
          const e5 = _2[t5];
          P2 = O2[t5];
          for (let t6 = 0, r3 = e5.length; t6 < r3; t6++) {
            const r4 = C2(e5[t6], P2[t6], s3);
            w2 ? E2(r4.x, r4.y + g2[o2 - 1].y, g2[o2 - 1].x + i3) : E2(r4.x, r4.y, h2 + i3);
          }
        }
      }
      function L2(t4, e3) {
        let i3 = t4.length;
        for (; --i3 >= 0; ) {
          const s3 = i3;
          let r3 = i3 - 1;
          r3 < 0 && (r3 = t4.length - 1);
          for (let t5 = 0, i4 = o2 + 2 * p2; t5 < i4; t5++) {
            const i5 = I2 * t5, n4 = I2 * (t5 + 1);
            D2(e3 + s3 + i5, e3 + r3 + i5, e3 + r3 + n4, e3 + s3 + n4);
          }
        }
      }
      function E2(t4, e3, i3) {
        n3.push(t4), n3.push(e3), n3.push(i3);
      }
      function j2(t4, e3, r3) {
        U2(t4), U2(e3), U2(r3);
        const n4 = s2.length / 3, a3 = y2.generateTopUV(i2, s2, n4 - 3, n4 - 2, n4 - 1);
        W2(a3[0]), W2(a3[1]), W2(a3[2]);
      }
      function D2(t4, e3, r3, n4) {
        U2(t4), U2(e3), U2(n4), U2(e3), U2(r3), U2(n4);
        const a3 = s2.length / 3, o3 = y2.generateSideWallUV(i2, s2, a3 - 6, a3 - 3, a3 - 2, a3 - 1);
        W2(o3[0]), W2(o3[1]), W2(o3[3]), W2(o3[1]), W2(o3[2]), W2(o3[3]);
      }
      function U2(t4) {
        s2.push(n3[3 * t4 + 0]), s2.push(n3[3 * t4 + 1]), s2.push(n3[3 * t4 + 2]);
      }
      function W2(t4) {
        r2.push(t4.x), r2.push(t4.y);
      }
      !(function() {
        const t4 = s2.length / 3;
        if (l2) {
          let t5 = 0, e3 = I2 * t5;
          for (let t6 = 0; t6 < V2; t6++) {
            const i3 = R2[t6];
            j2(i3[2] + e3, i3[1] + e3, i3[0] + e3);
          }
          t5 = o2 + 2 * p2, e3 = I2 * t5;
          for (let t6 = 0; t6 < V2; t6++) {
            const i3 = R2[t6];
            j2(i3[0] + e3, i3[1] + e3, i3[2] + e3);
          }
        } else {
          for (let t5 = 0; t5 < V2; t5++) {
            const e3 = R2[t5];
            j2(e3[2], e3[1], e3[0]);
          }
          for (let t5 = 0; t5 < V2; t5++) {
            const e3 = R2[t5];
            j2(e3[0] + I2 * o2, e3[1] + I2 * o2, e3[2] + I2 * o2);
          }
        }
        i2.addGroup(t4, s2.length / 3 - t4, 0);
      })(), (function() {
        const t4 = s2.length / 3;
        let e3 = 0;
        L2(z2, e3), e3 += z2.length;
        for (let t5 = 0, i3 = _2.length; t5 < i3; t5++) {
          const i4 = _2[t5];
          L2(i4, e3), e3 += i4.length;
        }
        i2.addGroup(t4, s2.length / 3 - t4, 1);
      })();
    }
    this.setAttribute("position", new Nn(s2, 3)), this.setAttribute("uv", new Nn(r2, 2)), this.computeVertexNormals();
  }
  copy(t2) {
    return super.copy(t2), this.parameters = Object.assign({}, t2.parameters), this;
  }
  toJSON() {
    const t2 = super.toJSON();
    return (function(t3, e2, i2) {
      if (i2.shapes = [], Array.isArray(t3)) for (let e3 = 0, s2 = t3.length; e3 < s2; e3++) {
        const s3 = t3[e3];
        i2.shapes.push(s3.uuid);
      }
      else i2.shapes.push(t3.uuid);
      i2.options = Object.assign({}, e2), void 0 !== e2.extrudePath && (i2.options.extrudePath = e2.extrudePath.toJSON());
      return i2;
    })(this.parameters.shapes, this.parameters.options, t2);
  }
  static fromJSON(t2, e2) {
    const i2 = [];
    for (let s3 = 0, r2 = t2.shapes.length; s3 < r2; s3++) {
      const r3 = e2[t2.shapes[s3]];
      i2.push(r3);
    }
    const s2 = t2.options.extrudePath;
    return void 0 !== s2 && (t2.options.extrudePath = new tl[s2.type]().fromJSON(s2)), new _Rl(i2, t2.options);
  }
};
var Nl = { generateTopUV: function(t2, e2, i2, s2, r2) {
  const n2 = e2[3 * i2], a2 = e2[3 * i2 + 1], o2 = e2[3 * s2], h2 = e2[3 * s2 + 1], l2 = e2[3 * r2], c2 = e2[3 * r2 + 1];
  return [new bs(n2, a2), new bs(o2, h2), new bs(l2, c2)];
}, generateSideWallUV: function(t2, e2, i2, s2, r2, n2) {
  const a2 = e2[3 * i2], o2 = e2[3 * i2 + 1], h2 = e2[3 * i2 + 2], l2 = e2[3 * s2], c2 = e2[3 * s2 + 1], u2 = e2[3 * s2 + 2], d2 = e2[3 * r2], p2 = e2[3 * r2 + 1], m2 = e2[3 * r2 + 2], y2 = e2[3 * n2], g2 = e2[3 * n2 + 1], f2 = e2[3 * n2 + 2];
  return Math.abs(o2 - c2) < Math.abs(a2 - l2) ? [new bs(a2, 1 - h2), new bs(l2, 1 - u2), new bs(d2, 1 - m2), new bs(y2, 1 - f2)] : [new bs(o2, 1 - h2), new bs(c2, 1 - u2), new bs(p2, 1 - m2), new bs(g2, 1 - f2)];
} };
var Vl = class _Vl extends Ch {
  constructor(t2 = 1, e2 = 0) {
    const i2 = (1 + Math.sqrt(5)) / 2;
    super([-1, i2, 0, 1, i2, 0, -1, -i2, 0, 1, -i2, 0, 0, -1, i2, 0, 1, i2, 0, -1, -i2, 0, 1, -i2, i2, 0, -1, i2, 0, 1, -i2, 0, -1, -i2, 0, 1], [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1], t2, e2), this.type = "IcosahedronGeometry", this.parameters = { radius: t2, detail: e2 };
  }
  static fromJSON(t2) {
    return new _Vl(t2.radius, t2.detail);
  }
};
var Fl = class _Fl extends Wn {
  constructor(t2 = [new bs(0, -0.5), new bs(0.5, 0), new bs(0, 0.5)], e2 = 12, i2 = 0, s2 = 2 * Math.PI) {
    super(), this.type = "LatheGeometry", this.parameters = { points: t2, segments: e2, phiStart: i2, phiLength: s2 }, e2 = Math.floor(e2), s2 = ps(s2, 0, 2 * Math.PI);
    const r2 = [], n2 = [], a2 = [], o2 = [], h2 = [], l2 = 1 / e2, c2 = new ws(), u2 = new bs(), d2 = new ws(), p2 = new ws(), m2 = new ws();
    let y2 = 0, g2 = 0;
    for (let e3 = 0; e3 <= t2.length - 1; e3++) switch (e3) {
      case 0:
        y2 = t2[e3 + 1].x - t2[e3].x, g2 = t2[e3 + 1].y - t2[e3].y, d2.x = 1 * g2, d2.y = -y2, d2.z = 0 * g2, m2.copy(d2), d2.normalize(), o2.push(d2.x, d2.y, d2.z);
        break;
      case t2.length - 1:
        o2.push(m2.x, m2.y, m2.z);
        break;
      default:
        y2 = t2[e3 + 1].x - t2[e3].x, g2 = t2[e3 + 1].y - t2[e3].y, d2.x = 1 * g2, d2.y = -y2, d2.z = 0 * g2, p2.copy(d2), d2.x += m2.x, d2.y += m2.y, d2.z += m2.z, d2.normalize(), o2.push(d2.x, d2.y, d2.z), m2.copy(p2);
    }
    for (let r3 = 0; r3 <= e2; r3++) {
      const d3 = i2 + r3 * l2 * s2, p3 = Math.sin(d3), m3 = Math.cos(d3);
      for (let i3 = 0; i3 <= t2.length - 1; i3++) {
        c2.x = t2[i3].x * p3, c2.y = t2[i3].y, c2.z = t2[i3].x * m3, n2.push(c2.x, c2.y, c2.z), u2.x = r3 / e2, u2.y = i3 / (t2.length - 1), a2.push(u2.x, u2.y);
        const s3 = o2[3 * i3 + 0] * p3, l3 = o2[3 * i3 + 1], d4 = o2[3 * i3 + 0] * m3;
        h2.push(s3, l3, d4);
      }
    }
    for (let i3 = 0; i3 < e2; i3++) for (let e3 = 0; e3 < t2.length - 1; e3++) {
      const s3 = e3 + i3 * t2.length, n3 = s3, a3 = s3 + t2.length, o3 = s3 + t2.length + 1, h3 = s3 + 1;
      r2.push(n3, a3, h3), r2.push(o3, h3, a3);
    }
    this.setIndex(r2), this.setAttribute("position", new Nn(n2, 3)), this.setAttribute("uv", new Nn(a2, 2)), this.setAttribute("normal", new Nn(h2, 3));
  }
  copy(t2) {
    return super.copy(t2), this.parameters = Object.assign({}, t2.parameters), this;
  }
  static fromJSON(t2) {
    return new _Fl(t2.points, t2.segments, t2.phiStart, t2.phiLength);
  }
};
var Ll = class _Ll extends Ch {
  constructor(t2 = 1, e2 = 0) {
    super([1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1], [0, 2, 4, 0, 4, 3, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 3, 1, 3, 4, 1, 4, 2], t2, e2), this.type = "OctahedronGeometry", this.parameters = { radius: t2, detail: e2 };
  }
  static fromJSON(t2) {
    return new _Ll(t2.radius, t2.detail);
  }
};
var El = class _El extends Wn {
  constructor(t2 = 1, e2 = 1, i2 = 1, s2 = 1) {
    super(), this.type = "PlaneGeometry", this.parameters = { width: t2, height: e2, widthSegments: i2, heightSegments: s2 };
    const r2 = t2 / 2, n2 = e2 / 2, a2 = Math.floor(i2), o2 = Math.floor(s2), h2 = a2 + 1, l2 = o2 + 1, c2 = t2 / a2, u2 = e2 / o2, d2 = [], p2 = [], m2 = [], y2 = [];
    for (let t3 = 0; t3 < l2; t3++) {
      const e3 = t3 * u2 - n2;
      for (let i3 = 0; i3 < h2; i3++) {
        const s3 = i3 * c2 - r2;
        p2.push(s3, -e3, 0), m2.push(0, 0, 1), y2.push(i3 / a2), y2.push(1 - t3 / o2);
      }
    }
    for (let t3 = 0; t3 < o2; t3++) for (let e3 = 0; e3 < a2; e3++) {
      const i3 = e3 + h2 * t3, s3 = e3 + h2 * (t3 + 1), r3 = e3 + 1 + h2 * (t3 + 1), n3 = e3 + 1 + h2 * t3;
      d2.push(i3, s3, n3), d2.push(s3, r3, n3);
    }
    this.setIndex(d2), this.setAttribute("position", new Nn(p2, 3)), this.setAttribute("normal", new Nn(m2, 3)), this.setAttribute("uv", new Nn(y2, 2));
  }
  copy(t2) {
    return super.copy(t2), this.parameters = Object.assign({}, t2.parameters), this;
  }
  static fromJSON(t2) {
    return new _El(t2.width, t2.height, t2.widthSegments, t2.heightSegments);
  }
};
var jl = class _jl extends Wn {
  constructor(t2 = 0.5, e2 = 1, i2 = 32, s2 = 1, r2 = 0, n2 = 2 * Math.PI) {
    super(), this.type = "RingGeometry", this.parameters = { innerRadius: t2, outerRadius: e2, thetaSegments: i2, phiSegments: s2, thetaStart: r2, thetaLength: n2 }, i2 = Math.max(3, i2);
    const a2 = [], o2 = [], h2 = [], l2 = [];
    let c2 = t2;
    const u2 = (e2 - t2) / (s2 = Math.max(1, s2)), d2 = new ws(), p2 = new bs();
    for (let t3 = 0; t3 <= s2; t3++) {
      for (let t4 = 0; t4 <= i2; t4++) {
        const s3 = r2 + t4 / i2 * n2;
        d2.x = c2 * Math.cos(s3), d2.y = c2 * Math.sin(s3), o2.push(d2.x, d2.y, d2.z), h2.push(0, 0, 1), p2.x = (d2.x / e2 + 1) / 2, p2.y = (d2.y / e2 + 1) / 2, l2.push(p2.x, p2.y);
      }
      c2 += u2;
    }
    for (let t3 = 0; t3 < s2; t3++) {
      const e3 = t3 * (i2 + 1);
      for (let t4 = 0; t4 < i2; t4++) {
        const s3 = t4 + e3, r3 = s3, n3 = s3 + i2 + 1, o3 = s3 + i2 + 2, h3 = s3 + 1;
        a2.push(r3, n3, h3), a2.push(n3, o3, h3);
      }
    }
    this.setIndex(a2), this.setAttribute("position", new Nn(o2, 3)), this.setAttribute("normal", new Nn(h2, 3)), this.setAttribute("uv", new Nn(l2, 2));
  }
  copy(t2) {
    return super.copy(t2), this.parameters = Object.assign({}, t2.parameters), this;
  }
  static fromJSON(t2) {
    return new _jl(t2.innerRadius, t2.outerRadius, t2.thetaSegments, t2.phiSegments, t2.thetaStart, t2.thetaLength);
  }
};
var Dl = class _Dl extends Wn {
  constructor(t2 = new sl([new bs(0, 0.5), new bs(-0.5, -0.5), new bs(0.5, -0.5)]), e2 = 12) {
    super(), this.type = "ShapeGeometry", this.parameters = { shapes: t2, curveSegments: e2 };
    const i2 = [], s2 = [], r2 = [], n2 = [];
    let a2 = 0, o2 = 0;
    if (false === Array.isArray(t2)) h2(t2);
    else for (let e3 = 0; e3 < t2.length; e3++) h2(t2[e3]), this.addGroup(a2, o2, e3), a2 += o2, o2 = 0;
    function h2(t3) {
      const a3 = s2.length / 3, h3 = t3.extractPoints(e2);
      let l2 = h3.shape;
      const c2 = h3.holes;
      false === kl.isClockWise(l2) && (l2 = l2.reverse());
      for (let t4 = 0, e3 = c2.length; t4 < e3; t4++) {
        const e4 = c2[t4];
        true === kl.isClockWise(e4) && (c2[t4] = e4.reverse());
      }
      const u2 = kl.triangulateShape(l2, c2);
      for (let t4 = 0, e3 = c2.length; t4 < e3; t4++) {
        const e4 = c2[t4];
        l2 = l2.concat(e4);
      }
      for (let t4 = 0, e3 = l2.length; t4 < e3; t4++) {
        const e4 = l2[t4];
        s2.push(e4.x, e4.y, 0), r2.push(0, 0, 1), n2.push(e4.x, e4.y);
      }
      for (let t4 = 0, e3 = u2.length; t4 < e3; t4++) {
        const e4 = u2[t4], s3 = e4[0] + a3, r3 = e4[1] + a3, n3 = e4[2] + a3;
        i2.push(s3, r3, n3), o2 += 3;
      }
    }
    this.setIndex(i2), this.setAttribute("position", new Nn(s2, 3)), this.setAttribute("normal", new Nn(r2, 3)), this.setAttribute("uv", new Nn(n2, 2));
  }
  copy(t2) {
    return super.copy(t2), this.parameters = Object.assign({}, t2.parameters), this;
  }
  toJSON() {
    const t2 = super.toJSON();
    return (function(t3, e2) {
      if (e2.shapes = [], Array.isArray(t3)) for (let i2 = 0, s2 = t3.length; i2 < s2; i2++) {
        const s3 = t3[i2];
        e2.shapes.push(s3.uuid);
      }
      else e2.shapes.push(t3.uuid);
      return e2;
    })(this.parameters.shapes, t2);
  }
  static fromJSON(t2, e2) {
    const i2 = [];
    for (let s2 = 0, r2 = t2.shapes.length; s2 < r2; s2++) {
      const r3 = e2[t2.shapes[s2]];
      i2.push(r3);
    }
    return new _Dl(i2, t2.curveSegments);
  }
};
var Ul = class _Ul extends Wn {
  constructor(t2 = 1, e2 = 32, i2 = 16, s2 = 0, r2 = 2 * Math.PI, n2 = 0, a2 = Math.PI) {
    super(), this.type = "SphereGeometry", this.parameters = { radius: t2, widthSegments: e2, heightSegments: i2, phiStart: s2, phiLength: r2, thetaStart: n2, thetaLength: a2 }, e2 = Math.max(3, Math.floor(e2)), i2 = Math.max(2, Math.floor(i2));
    const o2 = Math.min(n2 + a2, Math.PI);
    let h2 = 0;
    const l2 = [], c2 = new ws(), u2 = new ws(), d2 = [], p2 = [], m2 = [], y2 = [];
    for (let d3 = 0; d3 <= i2; d3++) {
      const g2 = [], f2 = d3 / i2;
      let x2 = 0;
      0 === d3 && 0 === n2 ? x2 = 0.5 / e2 : d3 === i2 && o2 === Math.PI && (x2 = -0.5 / e2);
      for (let i3 = 0; i3 <= e2; i3++) {
        const o3 = i3 / e2;
        c2.x = -t2 * Math.cos(s2 + o3 * r2) * Math.sin(n2 + f2 * a2), c2.y = t2 * Math.cos(n2 + f2 * a2), c2.z = t2 * Math.sin(s2 + o3 * r2) * Math.sin(n2 + f2 * a2), p2.push(c2.x, c2.y, c2.z), u2.copy(c2).normalize(), m2.push(u2.x, u2.y, u2.z), y2.push(o3 + x2, 1 - f2), g2.push(h2++);
      }
      l2.push(g2);
    }
    for (let t3 = 0; t3 < i2; t3++) for (let s3 = 0; s3 < e2; s3++) {
      const e3 = l2[t3][s3 + 1], r3 = l2[t3][s3], a3 = l2[t3 + 1][s3], h3 = l2[t3 + 1][s3 + 1];
      (0 !== t3 || n2 > 0) && d2.push(e3, r3, h3), (t3 !== i2 - 1 || o2 < Math.PI) && d2.push(r3, a3, h3);
    }
    this.setIndex(d2), this.setAttribute("position", new Nn(p2, 3)), this.setAttribute("normal", new Nn(m2, 3)), this.setAttribute("uv", new Nn(y2, 2));
  }
  copy(t2) {
    return super.copy(t2), this.parameters = Object.assign({}, t2.parameters), this;
  }
  static fromJSON(t2) {
    return new _Ul(t2.radius, t2.widthSegments, t2.heightSegments, t2.phiStart, t2.phiLength, t2.thetaStart, t2.thetaLength);
  }
};
var Wl = class _Wl extends Ch {
  constructor(t2 = 1, e2 = 0) {
    super([1, 1, 1, -1, -1, 1, -1, 1, -1, 1, -1, -1], [2, 1, 0, 0, 3, 2, 1, 3, 0, 2, 3, 1], t2, e2), this.type = "TetrahedronGeometry", this.parameters = { radius: t2, detail: e2 };
  }
  static fromJSON(t2) {
    return new _Wl(t2.radius, t2.detail);
  }
};
var ql = class _ql extends Wn {
  constructor(t2 = 1, e2 = 0.4, i2 = 12, s2 = 48, r2 = 2 * Math.PI) {
    super(), this.type = "TorusGeometry", this.parameters = { radius: t2, tube: e2, radialSegments: i2, tubularSegments: s2, arc: r2 }, i2 = Math.floor(i2), s2 = Math.floor(s2);
    const n2 = [], a2 = [], o2 = [], h2 = [], l2 = new ws(), c2 = new ws(), u2 = new ws();
    for (let n3 = 0; n3 <= i2; n3++) for (let d2 = 0; d2 <= s2; d2++) {
      const p2 = d2 / s2 * r2, m2 = n3 / i2 * Math.PI * 2;
      c2.x = (t2 + e2 * Math.cos(m2)) * Math.cos(p2), c2.y = (t2 + e2 * Math.cos(m2)) * Math.sin(p2), c2.z = e2 * Math.sin(m2), a2.push(c2.x, c2.y, c2.z), l2.x = t2 * Math.cos(p2), l2.y = t2 * Math.sin(p2), u2.subVectors(c2, l2).normalize(), o2.push(u2.x, u2.y, u2.z), h2.push(d2 / s2), h2.push(n3 / i2);
    }
    for (let t3 = 1; t3 <= i2; t3++) for (let e3 = 1; e3 <= s2; e3++) {
      const i3 = (s2 + 1) * t3 + e3 - 1, r3 = (s2 + 1) * (t3 - 1) + e3 - 1, a3 = (s2 + 1) * (t3 - 1) + e3, o3 = (s2 + 1) * t3 + e3;
      n2.push(i3, r3, o3), n2.push(r3, a3, o3);
    }
    this.setIndex(n2), this.setAttribute("position", new Nn(a2, 3)), this.setAttribute("normal", new Nn(o2, 3)), this.setAttribute("uv", new Nn(h2, 2));
  }
  copy(t2) {
    return super.copy(t2), this.parameters = Object.assign({}, t2.parameters), this;
  }
  static fromJSON(t2) {
    return new _ql(t2.radius, t2.tube, t2.radialSegments, t2.tubularSegments, t2.arc);
  }
};
var Jl = class _Jl extends Wn {
  constructor(t2 = 1, e2 = 0.4, i2 = 64, s2 = 8, r2 = 2, n2 = 3) {
    super(), this.type = "TorusKnotGeometry", this.parameters = { radius: t2, tube: e2, tubularSegments: i2, radialSegments: s2, p: r2, q: n2 }, i2 = Math.floor(i2), s2 = Math.floor(s2);
    const a2 = [], o2 = [], h2 = [], l2 = [], c2 = new ws(), u2 = new ws(), d2 = new ws(), p2 = new ws(), m2 = new ws(), y2 = new ws(), g2 = new ws();
    for (let a3 = 0; a3 <= i2; ++a3) {
      const x2 = a3 / i2 * r2 * Math.PI * 2;
      f2(x2, r2, n2, t2, d2), f2(x2 + 0.01, r2, n2, t2, p2), y2.subVectors(p2, d2), g2.addVectors(p2, d2), m2.crossVectors(y2, g2), g2.crossVectors(m2, y2), m2.normalize(), g2.normalize();
      for (let t3 = 0; t3 <= s2; ++t3) {
        const r3 = t3 / s2 * Math.PI * 2, n3 = -e2 * Math.cos(r3), p3 = e2 * Math.sin(r3);
        c2.x = d2.x + (n3 * g2.x + p3 * m2.x), c2.y = d2.y + (n3 * g2.y + p3 * m2.y), c2.z = d2.z + (n3 * g2.z + p3 * m2.z), o2.push(c2.x, c2.y, c2.z), u2.subVectors(c2, d2).normalize(), h2.push(u2.x, u2.y, u2.z), l2.push(a3 / i2), l2.push(t3 / s2);
      }
    }
    for (let t3 = 1; t3 <= i2; t3++) for (let e3 = 1; e3 <= s2; e3++) {
      const i3 = (s2 + 1) * (t3 - 1) + (e3 - 1), r3 = (s2 + 1) * t3 + (e3 - 1), n3 = (s2 + 1) * t3 + e3, o3 = (s2 + 1) * (t3 - 1) + e3;
      a2.push(i3, r3, o3), a2.push(r3, n3, o3);
    }
    function f2(t3, e3, i3, s3, r3) {
      const n3 = Math.cos(t3), a3 = Math.sin(t3), o3 = i3 / e3 * t3, h3 = Math.cos(o3);
      r3.x = s3 * (2 + h3) * 0.5 * n3, r3.y = s3 * (2 + h3) * a3 * 0.5, r3.z = s3 * Math.sin(o3) * 0.5;
    }
    this.setIndex(a2), this.setAttribute("position", new Nn(o2, 3)), this.setAttribute("normal", new Nn(h2, 3)), this.setAttribute("uv", new Nn(l2, 2));
  }
  copy(t2) {
    return super.copy(t2), this.parameters = Object.assign({}, t2.parameters), this;
  }
  static fromJSON(t2) {
    return new _Jl(t2.radius, t2.tube, t2.tubularSegments, t2.radialSegments, t2.p, t2.q);
  }
};
var Xl = class _Xl extends Wn {
  constructor(t2 = new Qh(new ws(-1, -1, 0), new ws(-1, 1, 0), new ws(1, 1, 0)), e2 = 64, i2 = 1, s2 = 8, r2 = false) {
    super(), this.type = "TubeGeometry", this.parameters = { path: t2, tubularSegments: e2, radius: i2, radialSegments: s2, closed: r2 };
    const n2 = t2.computeFrenetFrames(e2, r2);
    this.tangents = n2.tangents, this.normals = n2.normals, this.binormals = n2.binormals;
    const a2 = new ws(), o2 = new ws(), h2 = new bs();
    let l2 = new ws();
    const c2 = [], u2 = [], d2 = [], p2 = [];
    function m2(r3) {
      l2 = t2.getPointAt(r3 / e2, l2);
      const h3 = n2.normals[r3], d3 = n2.binormals[r3];
      for (let t3 = 0; t3 <= s2; t3++) {
        const e3 = t3 / s2 * Math.PI * 2, r4 = Math.sin(e3), n3 = -Math.cos(e3);
        o2.x = n3 * h3.x + r4 * d3.x, o2.y = n3 * h3.y + r4 * d3.y, o2.z = n3 * h3.z + r4 * d3.z, o2.normalize(), u2.push(o2.x, o2.y, o2.z), a2.x = l2.x + i2 * o2.x, a2.y = l2.y + i2 * o2.y, a2.z = l2.z + i2 * o2.z, c2.push(a2.x, a2.y, a2.z);
      }
    }
    !(function() {
      for (let t3 = 0; t3 < e2; t3++) m2(t3);
      m2(false === r2 ? e2 : 0), (function() {
        for (let t3 = 0; t3 <= e2; t3++) for (let i3 = 0; i3 <= s2; i3++) h2.x = t3 / e2, h2.y = i3 / s2, d2.push(h2.x, h2.y);
      })(), (function() {
        for (let t3 = 1; t3 <= e2; t3++) for (let e3 = 1; e3 <= s2; e3++) {
          const i3 = (s2 + 1) * (t3 - 1) + (e3 - 1), r3 = (s2 + 1) * t3 + (e3 - 1), n3 = (s2 + 1) * t3 + e3, a3 = (s2 + 1) * (t3 - 1) + e3;
          p2.push(i3, r3, a3), p2.push(r3, n3, a3);
        }
      })();
    })(), this.setIndex(p2), this.setAttribute("position", new Nn(c2, 3)), this.setAttribute("normal", new Nn(u2, 3)), this.setAttribute("uv", new Nn(d2, 2));
  }
  copy(t2) {
    return super.copy(t2), this.parameters = Object.assign({}, t2.parameters), this;
  }
  toJSON() {
    const t2 = super.toJSON();
    return t2.path = this.parameters.path.toJSON(), t2;
  }
  static fromJSON(t2) {
    return new _Xl(new tl[t2.path.type]().fromJSON(t2.path), t2.tubularSegments, t2.radius, t2.radialSegments, t2.closed);
  }
};
var Yl = class extends Wn {
  constructor(t2 = null) {
    if (super(), this.type = "WireframeGeometry", this.parameters = { geometry: t2 }, null !== t2) {
      const e2 = [], i2 = /* @__PURE__ */ new Set(), s2 = new ws(), r2 = new ws();
      if (null !== t2.index) {
        const n2 = t2.attributes.position, a2 = t2.index;
        let o2 = t2.groups;
        0 === o2.length && (o2 = [{ start: 0, count: a2.count, materialIndex: 0 }]);
        for (let t3 = 0, h2 = o2.length; t3 < h2; ++t3) {
          const h3 = o2[t3], l2 = h3.start;
          for (let t4 = l2, o3 = l2 + h3.count; t4 < o3; t4 += 3) for (let o4 = 0; o4 < 3; o4++) {
            const h4 = a2.getX(t4 + o4), l3 = a2.getX(t4 + (o4 + 1) % 3);
            s2.fromBufferAttribute(n2, h4), r2.fromBufferAttribute(n2, l3), true === Zl(s2, r2, i2) && (e2.push(s2.x, s2.y, s2.z), e2.push(r2.x, r2.y, r2.z));
          }
        }
      } else {
        const n2 = t2.attributes.position;
        for (let t3 = 0, a2 = n2.count / 3; t3 < a2; t3++) for (let a3 = 0; a3 < 3; a3++) {
          const o2 = 3 * t3 + a3, h2 = 3 * t3 + (a3 + 1) % 3;
          s2.fromBufferAttribute(n2, o2), r2.fromBufferAttribute(n2, h2), true === Zl(s2, r2, i2) && (e2.push(s2.x, s2.y, s2.z), e2.push(r2.x, r2.y, r2.z));
        }
      }
      this.setAttribute("position", new Nn(e2, 3));
    }
  }
  copy(t2) {
    return super.copy(t2), this.parameters = Object.assign({}, t2.parameters), this;
  }
};
function Zl(t2, e2, i2) {
  const s2 = `${t2.x},${t2.y},${t2.z}-${e2.x},${e2.y},${e2.z}`, r2 = `${e2.x},${e2.y},${e2.z}-${t2.x},${t2.y},${t2.z}`;
  return true !== i2.has(s2) && true !== i2.has(r2) && (i2.add(s2), i2.add(r2), true);
}
var Hl = Object.freeze({ __proto__: null, BoxGeometry: sa, CapsuleGeometry: _h, CircleGeometry: Ah, ConeGeometry: zh, CylinderGeometry: Th, DodecahedronGeometry: Ih, EdgesGeometry: Rh, ExtrudeGeometry: Rl, IcosahedronGeometry: Vl, LatheGeometry: Fl, OctahedronGeometry: Ll, PlaneGeometry: El, PolyhedronGeometry: Ch, RingGeometry: jl, ShapeGeometry: Dl, SphereGeometry: Ul, TetrahedronGeometry: Wl, TorusGeometry: ql, TorusKnotGeometry: Jl, TubeGeometry: Xl, WireframeGeometry: Yl });
var $l = class extends ha {
  constructor(t2) {
    super(t2), this.isRawShaderMaterial = true, this.type = "RawShaderMaterial";
  }
};
var Ql = class extends gn {
  constructor(t2) {
    super(), this.isMeshStandardMaterial = true, this.type = "MeshStandardMaterial", this.defines = { STANDARD: "" }, this.color = new pn(16777215), this.roughness = 1, this.metalness = 0, this.map = null, this.lightMap = null, this.lightMapIntensity = 1, this.aoMap = null, this.aoMapIntensity = 1, this.emissive = new pn(0), this.emissiveIntensity = 1, this.emissiveMap = null, this.bumpMap = null, this.bumpScale = 1, this.normalMap = null, this.normalMapType = 0, this.normalScale = new bs(1, 1), this.displacementMap = null, this.displacementScale = 1, this.displacementBias = 0, this.roughnessMap = null, this.metalnessMap = null, this.alphaMap = null, this.envMap = null, this.envMapRotation = new Br(), this.envMapIntensity = 1, this.wireframe = false, this.wireframeLinewidth = 1, this.wireframeLinecap = "round", this.wireframeLinejoin = "round", this.flatShading = false, this.fog = true, this.setValues(t2);
  }
  copy(t2) {
    return super.copy(t2), this.defines = { STANDARD: "" }, this.color.copy(t2.color), this.roughness = t2.roughness, this.metalness = t2.metalness, this.map = t2.map, this.lightMap = t2.lightMap, this.lightMapIntensity = t2.lightMapIntensity, this.aoMap = t2.aoMap, this.aoMapIntensity = t2.aoMapIntensity, this.emissive.copy(t2.emissive), this.emissiveMap = t2.emissiveMap, this.emissiveIntensity = t2.emissiveIntensity, this.bumpMap = t2.bumpMap, this.bumpScale = t2.bumpScale, this.normalMap = t2.normalMap, this.normalMapType = t2.normalMapType, this.normalScale.copy(t2.normalScale), this.displacementMap = t2.displacementMap, this.displacementScale = t2.displacementScale, this.displacementBias = t2.displacementBias, this.roughnessMap = t2.roughnessMap, this.metalnessMap = t2.metalnessMap, this.alphaMap = t2.alphaMap, this.envMap = t2.envMap, this.envMapRotation.copy(t2.envMapRotation), this.envMapIntensity = t2.envMapIntensity, this.wireframe = t2.wireframe, this.wireframeLinewidth = t2.wireframeLinewidth, this.wireframeLinecap = t2.wireframeLinecap, this.wireframeLinejoin = t2.wireframeLinejoin, this.flatShading = t2.flatShading, this.fog = t2.fog, this;
  }
};
var rc = class extends gn {
  constructor(t2) {
    super(), this.isMeshDepthMaterial = true, this.type = "MeshDepthMaterial", this.depthPacking = 3200, this.map = null, this.alphaMap = null, this.displacementMap = null, this.displacementScale = 1, this.displacementBias = 0, this.wireframe = false, this.wireframeLinewidth = 1, this.setValues(t2);
  }
  copy(t2) {
    return super.copy(t2), this.depthPacking = t2.depthPacking, this.map = t2.map, this.alphaMap = t2.alphaMap, this.displacementMap = t2.displacementMap, this.displacementScale = t2.displacementScale, this.displacementBias = t2.displacementBias, this.wireframe = t2.wireframe, this.wireframeLinewidth = t2.wireframeLinewidth, this;
  }
};
var nc = class extends gn {
  constructor(t2) {
    super(), this.isMeshDistanceMaterial = true, this.type = "MeshDistanceMaterial", this.map = null, this.alphaMap = null, this.displacementMap = null, this.displacementScale = 1, this.displacementBias = 0, this.setValues(t2);
  }
  copy(t2) {
    return super.copy(t2), this.map = t2.map, this.alphaMap = t2.alphaMap, this.displacementMap = t2.displacementMap, this.displacementScale = t2.displacementScale, this.displacementBias = t2.displacementBias, this;
  }
};
function hc(t2, e2) {
  return t2 && t2.constructor !== e2 ? "number" == typeof e2.BYTES_PER_ELEMENT ? new e2(t2) : Array.prototype.slice.call(t2) : t2;
}
var pc = class {
  constructor(t2, e2, i2, s2) {
    this.parameterPositions = t2, this._cachedIndex = 0, this.resultBuffer = void 0 !== s2 ? s2 : new e2.constructor(i2), this.sampleValues = e2, this.valueSize = i2, this.settings = null, this.DefaultSettings_ = {};
  }
  evaluate(t2) {
    const e2 = this.parameterPositions;
    let i2 = this._cachedIndex, s2 = e2[i2], r2 = e2[i2 - 1];
    t: {
      e: {
        let n2;
        i: {
          s: if (!(t2 < s2)) {
            for (let n3 = i2 + 2; ; ) {
              if (void 0 === s2) {
                if (t2 < r2) break s;
                return i2 = e2.length, this._cachedIndex = i2, this.copySampleValue_(i2 - 1);
              }
              if (i2 === n3) break;
              if (r2 = s2, s2 = e2[++i2], t2 < s2) break e;
            }
            n2 = e2.length;
            break i;
          }
          if (!(t2 >= r2)) {
            const a2 = e2[1];
            t2 < a2 && (i2 = 2, r2 = a2);
            for (let n3 = i2 - 2; ; ) {
              if (void 0 === r2) return this._cachedIndex = 0, this.copySampleValue_(0);
              if (i2 === n3) break;
              if (s2 = r2, r2 = e2[--i2 - 1], t2 >= r2) break e;
            }
            n2 = i2, i2 = 0;
            break i;
          }
          break t;
        }
        for (; i2 < n2; ) {
          const s3 = i2 + n2 >>> 1;
          t2 < e2[s3] ? n2 = s3 : i2 = s3 + 1;
        }
        if (s2 = e2[i2], r2 = e2[i2 - 1], void 0 === r2) return this._cachedIndex = 0, this.copySampleValue_(0);
        if (void 0 === s2) return i2 = e2.length, this._cachedIndex = i2, this.copySampleValue_(i2 - 1);
      }
      this._cachedIndex = i2, this.intervalChanged_(i2, r2, s2);
    }
    return this.interpolate_(i2, r2, t2, s2);
  }
  getSettings_() {
    return this.settings || this.DefaultSettings_;
  }
  copySampleValue_(t2) {
    const e2 = this.resultBuffer, i2 = this.sampleValues, s2 = this.valueSize, r2 = t2 * s2;
    for (let t3 = 0; t3 !== s2; ++t3) e2[t3] = i2[r2 + t3];
    return e2;
  }
  interpolate_() {
    throw new Error("call to abstract method");
  }
  intervalChanged_() {
  }
};
var mc = class extends pc {
  constructor(t2, e2, i2, s2) {
    super(t2, e2, i2, s2), this._weightPrev = -0, this._offsetPrev = -0, this._weightNext = -0, this._offsetNext = -0, this.DefaultSettings_ = { endingStart: Le, endingEnd: Le };
  }
  intervalChanged_(t2, e2, i2) {
    const s2 = this.parameterPositions;
    let r2 = t2 - 2, n2 = t2 + 1, a2 = s2[r2], o2 = s2[n2];
    if (void 0 === a2) switch (this.getSettings_().endingStart) {
      case Ee:
        r2 = t2, a2 = 2 * e2 - i2;
        break;
      case je:
        r2 = s2.length - 2, a2 = e2 + s2[r2] - s2[r2 + 1];
        break;
      default:
        r2 = t2, a2 = i2;
    }
    if (void 0 === o2) switch (this.getSettings_().endingEnd) {
      case Ee:
        n2 = t2, o2 = 2 * i2 - e2;
        break;
      case je:
        n2 = 1, o2 = i2 + s2[1] - s2[0];
        break;
      default:
        n2 = t2 - 1, o2 = e2;
    }
    const h2 = 0.5 * (i2 - e2), l2 = this.valueSize;
    this._weightPrev = h2 / (e2 - a2), this._weightNext = h2 / (o2 - i2), this._offsetPrev = r2 * l2, this._offsetNext = n2 * l2;
  }
  interpolate_(t2, e2, i2, s2) {
    const r2 = this.resultBuffer, n2 = this.sampleValues, a2 = this.valueSize, o2 = t2 * a2, h2 = o2 - a2, l2 = this._offsetPrev, c2 = this._offsetNext, u2 = this._weightPrev, d2 = this._weightNext, p2 = (i2 - e2) / (s2 - e2), m2 = p2 * p2, y2 = m2 * p2, g2 = -u2 * y2 + 2 * u2 * m2 - u2 * p2, f2 = (1 + u2) * y2 + (-1.5 - 2 * u2) * m2 + (-0.5 + u2) * p2 + 1, x2 = (-1 - d2) * y2 + (1.5 + d2) * m2 + 0.5 * p2, b2 = d2 * y2 - d2 * m2;
    for (let t3 = 0; t3 !== a2; ++t3) r2[t3] = g2 * n2[l2 + t3] + f2 * n2[h2 + t3] + x2 * n2[o2 + t3] + b2 * n2[c2 + t3];
    return r2;
  }
};
var yc = class extends pc {
  constructor(t2, e2, i2, s2) {
    super(t2, e2, i2, s2);
  }
  interpolate_(t2, e2, i2, s2) {
    const r2 = this.resultBuffer, n2 = this.sampleValues, a2 = this.valueSize, o2 = t2 * a2, h2 = o2 - a2, l2 = (i2 - e2) / (s2 - e2), c2 = 1 - l2;
    for (let t3 = 0; t3 !== a2; ++t3) r2[t3] = n2[h2 + t3] * c2 + n2[o2 + t3] * l2;
    return r2;
  }
};
var gc = class extends pc {
  constructor(t2, e2, i2, s2) {
    super(t2, e2, i2, s2);
  }
  interpolate_(t2) {
    return this.copySampleValue_(t2 - 1);
  }
};
var fc = class {
  constructor(t2, e2, i2, s2) {
    if (void 0 === t2) throw new Error("THREE.KeyframeTrack: track name is undefined");
    if (void 0 === e2 || 0 === e2.length) throw new Error("THREE.KeyframeTrack: no keyframes in track named " + t2);
    this.name = t2, this.times = hc(e2, this.TimeBufferType), this.values = hc(i2, this.ValueBufferType), this.setInterpolation(s2 || this.DefaultInterpolation);
  }
  static toJSON(t2) {
    const e2 = t2.constructor;
    let i2;
    if (e2.toJSON !== this.toJSON) i2 = e2.toJSON(t2);
    else {
      i2 = { name: t2.name, times: hc(t2.times, Array), values: hc(t2.values, Array) };
      const e3 = t2.getInterpolation();
      e3 !== t2.DefaultInterpolation && (i2.interpolation = e3);
    }
    return i2.type = t2.ValueTypeName, i2;
  }
  InterpolantFactoryMethodDiscrete(t2) {
    return new gc(this.times, this.values, this.getValueSize(), t2);
  }
  InterpolantFactoryMethodLinear(t2) {
    return new yc(this.times, this.values, this.getValueSize(), t2);
  }
  InterpolantFactoryMethodSmooth(t2) {
    return new mc(this.times, this.values, this.getValueSize(), t2);
  }
  setInterpolation(t2) {
    let e2;
    switch (t2) {
      case Ne:
        e2 = this.InterpolantFactoryMethodDiscrete;
        break;
      case Ve:
        e2 = this.InterpolantFactoryMethodLinear;
        break;
      case Fe:
        e2 = this.InterpolantFactoryMethodSmooth;
    }
    if (void 0 === e2) {
      const e3 = "unsupported interpolation for " + this.ValueTypeName + " keyframe track named " + this.name;
      if (void 0 === this.createInterpolant) {
        if (t2 === this.DefaultInterpolation) throw new Error(e3);
        this.setInterpolation(this.DefaultInterpolation);
      }
      return ss("KeyframeTrack:", e3), this;
    }
    return this.createInterpolant = e2, this;
  }
  getInterpolation() {
    switch (this.createInterpolant) {
      case this.InterpolantFactoryMethodDiscrete:
        return Ne;
      case this.InterpolantFactoryMethodLinear:
        return Ve;
      case this.InterpolantFactoryMethodSmooth:
        return Fe;
    }
  }
  getValueSize() {
    return this.values.length / this.times.length;
  }
  shift(t2) {
    if (0 !== t2) {
      const e2 = this.times;
      for (let i2 = 0, s2 = e2.length; i2 !== s2; ++i2) e2[i2] += t2;
    }
    return this;
  }
  scale(t2) {
    if (1 !== t2) {
      const e2 = this.times;
      for (let i2 = 0, s2 = e2.length; i2 !== s2; ++i2) e2[i2] *= t2;
    }
    return this;
  }
  trim(t2, e2) {
    const i2 = this.times, s2 = i2.length;
    let r2 = 0, n2 = s2 - 1;
    for (; r2 !== s2 && i2[r2] < t2; ) ++r2;
    for (; -1 !== n2 && i2[n2] > e2; ) --n2;
    if (++n2, 0 !== r2 || n2 !== s2) {
      r2 >= n2 && (n2 = Math.max(n2, 1), r2 = n2 - 1);
      const t3 = this.getValueSize();
      this.times = i2.slice(r2, n2), this.values = this.values.slice(r2 * t3, n2 * t3);
    }
    return this;
  }
  validate() {
    let t2 = true;
    const e2 = this.getValueSize();
    e2 - Math.floor(e2) !== 0 && (rs("KeyframeTrack: Invalid value size in track.", this), t2 = false);
    const i2 = this.times, s2 = this.values, r2 = i2.length;
    0 === r2 && (rs("KeyframeTrack: Track is empty.", this), t2 = false);
    let n2 = null;
    for (let e3 = 0; e3 !== r2; e3++) {
      const s3 = i2[e3];
      if ("number" == typeof s3 && isNaN(s3)) {
        rs("KeyframeTrack: Time is not a valid number.", this, e3, s3), t2 = false;
        break;
      }
      if (null !== n2 && n2 > s3) {
        rs("KeyframeTrack: Out of order keys.", this, e3, s3, n2), t2 = false;
        break;
      }
      n2 = s3;
    }
    if (void 0 !== s2 && Hi(s2)) for (let e3 = 0, i3 = s2.length; e3 !== i3; ++e3) {
      const i4 = s2[e3];
      if (isNaN(i4)) {
        rs("KeyframeTrack: Value is not a valid number.", this, e3, i4), t2 = false;
        break;
      }
    }
    return t2;
  }
  optimize() {
    const t2 = this.times.slice(), e2 = this.values.slice(), i2 = this.getValueSize(), s2 = this.getInterpolation() === Fe, r2 = t2.length - 1;
    let n2 = 1;
    for (let a2 = 1; a2 < r2; ++a2) {
      let r3 = false;
      const o2 = t2[a2];
      if (o2 !== t2[a2 + 1] && (1 !== a2 || o2 !== t2[0])) if (s2) r3 = true;
      else {
        const t3 = a2 * i2, s3 = t3 - i2, n3 = t3 + i2;
        for (let a3 = 0; a3 !== i2; ++a3) {
          const i3 = e2[t3 + a3];
          if (i3 !== e2[s3 + a3] || i3 !== e2[n3 + a3]) {
            r3 = true;
            break;
          }
        }
      }
      if (r3) {
        if (a2 !== n2) {
          t2[n2] = t2[a2];
          const s3 = a2 * i2, r4 = n2 * i2;
          for (let t3 = 0; t3 !== i2; ++t3) e2[r4 + t3] = e2[s3 + t3];
        }
        ++n2;
      }
    }
    if (r2 > 0) {
      t2[n2] = t2[r2];
      for (let t3 = r2 * i2, s3 = n2 * i2, a2 = 0; a2 !== i2; ++a2) e2[s3 + a2] = e2[t3 + a2];
      ++n2;
    }
    return n2 !== t2.length ? (this.times = t2.slice(0, n2), this.values = e2.slice(0, n2 * i2)) : (this.times = t2, this.values = e2), this;
  }
  clone() {
    const t2 = this.times.slice(), e2 = this.values.slice(), i2 = new (0, this.constructor)(this.name, t2, e2);
    return i2.createInterpolant = this.createInterpolant, i2;
  }
};
fc.prototype.ValueTypeName = "", fc.prototype.TimeBufferType = Float32Array, fc.prototype.ValueBufferType = Float32Array, fc.prototype.DefaultInterpolation = Ve;
var xc = class extends fc {
  constructor(t2, e2, i2) {
    super(t2, e2, i2);
  }
};
xc.prototype.ValueTypeName = "bool", xc.prototype.ValueBufferType = Array, xc.prototype.DefaultInterpolation = Ne, xc.prototype.InterpolantFactoryMethodLinear = void 0, xc.prototype.InterpolantFactoryMethodSmooth = void 0;
var bc = class extends fc {
  constructor(t2, e2, i2, s2) {
    super(t2, e2, i2, s2);
  }
};
bc.prototype.ValueTypeName = "color";
var vc = class extends fc {
  constructor(t2, e2, i2, s2) {
    super(t2, e2, i2, s2);
  }
};
vc.prototype.ValueTypeName = "number";
var wc = class extends pc {
  constructor(t2, e2, i2, s2) {
    super(t2, e2, i2, s2);
  }
  interpolate_(t2, e2, i2, s2) {
    const r2 = this.resultBuffer, n2 = this.sampleValues, a2 = this.valueSize, o2 = (i2 - e2) / (s2 - e2);
    let h2 = t2 * a2;
    for (let t3 = h2 + a2; h2 !== t3; h2 += 4) vs.slerpFlat(r2, 0, n2, h2 - a2, n2, h2, o2);
    return r2;
  }
};
var Mc = class extends fc {
  constructor(t2, e2, i2, s2) {
    super(t2, e2, i2, s2);
  }
  InterpolantFactoryMethodLinear(t2) {
    return new wc(this.times, this.values, this.getValueSize(), t2);
  }
};
Mc.prototype.ValueTypeName = "quaternion", Mc.prototype.InterpolantFactoryMethodSmooth = void 0;
var Sc = class extends fc {
  constructor(t2, e2, i2) {
    super(t2, e2, i2);
  }
};
Sc.prototype.ValueTypeName = "string", Sc.prototype.ValueBufferType = Array, Sc.prototype.DefaultInterpolation = Ne, Sc.prototype.InterpolantFactoryMethodLinear = void 0, Sc.prototype.InterpolantFactoryMethodSmooth = void 0;
var _c = class extends fc {
  constructor(t2, e2, i2, s2) {
    super(t2, e2, i2, s2);
  }
};
_c.prototype.ValueTypeName = "vector";
var Cc = class {
  constructor(t2, e2, i2) {
    const s2 = this;
    let r2, n2 = false, a2 = 0, o2 = 0;
    const h2 = [];
    this.onStart = void 0, this.onLoad = t2, this.onProgress = e2, this.onError = i2, this._abortController = null, this.itemStart = function(t3) {
      o2++, false === n2 && void 0 !== s2.onStart && s2.onStart(t3, a2, o2), n2 = true;
    }, this.itemEnd = function(t3) {
      a2++, void 0 !== s2.onProgress && s2.onProgress(t3, a2, o2), a2 === o2 && (n2 = false, void 0 !== s2.onLoad && s2.onLoad());
    }, this.itemError = function(t3) {
      void 0 !== s2.onError && s2.onError(t3);
    }, this.resolveURL = function(t3) {
      return r2 ? r2(t3) : t3;
    }, this.setURLModifier = function(t3) {
      return r2 = t3, this;
    }, this.addHandler = function(t3, e3) {
      return h2.push(t3, e3), this;
    }, this.removeHandler = function(t3) {
      const e3 = h2.indexOf(t3);
      return -1 !== e3 && h2.splice(e3, 2), this;
    }, this.getHandler = function(t3) {
      for (let e3 = 0, i3 = h2.length; e3 < i3; e3 += 2) {
        const i4 = h2[e3], s3 = h2[e3 + 1];
        if (i4.global && (i4.lastIndex = 0), i4.test(t3)) return s3;
      }
      return null;
    }, this.abort = function() {
      return this.abortController.abort(), this._abortController = null, this;
    };
  }
  get abortController() {
    return this._abortController || (this._abortController = new AbortController()), this._abortController;
  }
};
var Ic = new Cc();
var Bc = class {
  constructor(t2) {
    this.manager = void 0 !== t2 ? t2 : Ic, this.crossOrigin = "anonymous", this.withCredentials = false, this.path = "", this.resourcePath = "", this.requestHeader = {};
  }
  load() {
  }
  loadAsync(t2, e2) {
    const i2 = this;
    return new Promise(function(s2, r2) {
      i2.load(t2, s2, e2, r2);
    });
  }
  parse() {
  }
  setCrossOrigin(t2) {
    return this.crossOrigin = t2, this;
  }
  setWithCredentials(t2) {
    return this.withCredentials = t2, this;
  }
  setPath(t2) {
    return this.path = t2, this;
  }
  setResourcePath(t2) {
    return this.resourcePath = t2, this;
  }
  setRequestHeader(t2) {
    return this.requestHeader = t2, this;
  }
  abort() {
    return this;
  }
};
Bc.DEFAULT_MATERIAL_NAME = "__DEFAULT";
var Dc = class extends Yr {
  constructor(t2, e2 = 1) {
    super(), this.isLight = true, this.type = "Light", this.color = new pn(t2), this.intensity = e2;
  }
  dispose() {
    this.dispatchEvent({ type: "dispose" });
  }
  copy(t2, e2) {
    return super.copy(t2, e2), this.color.copy(t2.color), this.intensity = t2.intensity, this;
  }
  toJSON(t2) {
    const e2 = super.toJSON(t2);
    return e2.object.color = this.color.getHex(), e2.object.intensity = this.intensity, e2;
  }
};
var Uc = class extends Dc {
  constructor(t2, e2, i2) {
    super(t2, i2), this.isHemisphereLight = true, this.type = "HemisphereLight", this.position.copy(Yr.DEFAULT_UP), this.updateMatrix(), this.groundColor = new pn(e2);
  }
  copy(t2, e2) {
    return super.copy(t2, e2), this.groundColor.copy(t2.groundColor), this;
  }
  toJSON(t2) {
    const e2 = super.toJSON(t2);
    return e2.object.groundColor = this.groundColor.getHex(), e2;
  }
};
var Wc = new vr();
var qc = new ws();
var Jc = new ws();
var Xc = class {
  constructor(t2) {
    this.camera = t2, this.intensity = 1, this.bias = 0, this.normalBias = 0, this.radius = 1, this.blurSamples = 8, this.mapSize = new bs(512, 512), this.mapType = Tt, this.map = null, this.mapPass = null, this.matrix = new vr(), this.autoUpdate = true, this.needsUpdate = false, this._frustum = new _o(), this._frameExtents = new bs(1, 1), this._viewportCount = 1, this._viewports = [new js(0, 0, 1, 1)];
  }
  getViewportCount() {
    return this._viewportCount;
  }
  getFrustum() {
    return this._frustum;
  }
  updateMatrices(t2) {
    const e2 = this.camera, i2 = this.matrix;
    qc.setFromMatrixPosition(t2.matrixWorld), e2.position.copy(qc), Jc.setFromMatrixPosition(t2.target.matrixWorld), e2.lookAt(Jc), e2.updateMatrixWorld(), Wc.multiplyMatrices(e2.projectionMatrix, e2.matrixWorldInverse), this._frustum.setFromProjectionMatrix(Wc, e2.coordinateSystem, e2.reversedDepth), e2.reversedDepth ? i2.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 1, 0, 0, 0, 0, 1) : i2.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1), i2.multiply(Wc);
  }
  getViewport(t2) {
    return this._viewports[t2];
  }
  getFrameExtents() {
    return this._frameExtents;
  }
  dispose() {
    this.map && this.map.dispose(), this.mapPass && this.mapPass.dispose();
  }
  copy(t2) {
    return this.camera = t2.camera.clone(), this.intensity = t2.intensity, this.bias = t2.bias, this.radius = t2.radius, this.autoUpdate = t2.autoUpdate, this.needsUpdate = t2.needsUpdate, this.normalBias = t2.normalBias, this.blurSamples = t2.blurSamples, this.mapSize.copy(t2.mapSize), this;
  }
  clone() {
    return new this.constructor().copy(this);
  }
  toJSON() {
    const t2 = {};
    return 1 !== this.intensity && (t2.intensity = this.intensity), 0 !== this.bias && (t2.bias = this.bias), 0 !== this.normalBias && (t2.normalBias = this.normalBias), 1 !== this.radius && (t2.radius = this.radius), 512 === this.mapSize.x && 512 === this.mapSize.y || (t2.mapSize = this.mapSize.toArray()), t2.camera = this.camera.toJSON(false).object, delete t2.camera.matrix, t2;
  }
};
var $c = class extends la {
  constructor(t2 = -1, e2 = 1, i2 = 1, s2 = -1, r2 = 0.1, n2 = 2e3) {
    super(), this.isOrthographicCamera = true, this.type = "OrthographicCamera", this.zoom = 1, this.view = null, this.left = t2, this.right = e2, this.top = i2, this.bottom = s2, this.near = r2, this.far = n2, this.updateProjectionMatrix();
  }
  copy(t2, e2) {
    return super.copy(t2, e2), this.left = t2.left, this.right = t2.right, this.top = t2.top, this.bottom = t2.bottom, this.near = t2.near, this.far = t2.far, this.zoom = t2.zoom, this.view = null === t2.view ? null : Object.assign({}, t2.view), this;
  }
  setViewOffset(t2, e2, i2, s2, r2, n2) {
    null === this.view && (this.view = { enabled: true, fullWidth: 1, fullHeight: 1, offsetX: 0, offsetY: 0, width: 1, height: 1 }), this.view.enabled = true, this.view.fullWidth = t2, this.view.fullHeight = e2, this.view.offsetX = i2, this.view.offsetY = s2, this.view.width = r2, this.view.height = n2, this.updateProjectionMatrix();
  }
  clearViewOffset() {
    null !== this.view && (this.view.enabled = false), this.updateProjectionMatrix();
  }
  updateProjectionMatrix() {
    const t2 = (this.right - this.left) / (2 * this.zoom), e2 = (this.top - this.bottom) / (2 * this.zoom), i2 = (this.right + this.left) / 2, s2 = (this.top + this.bottom) / 2;
    let r2 = i2 - t2, n2 = i2 + t2, a2 = s2 + e2, o2 = s2 - e2;
    if (null !== this.view && this.view.enabled) {
      const t3 = (this.right - this.left) / this.view.fullWidth / this.zoom, e3 = (this.top - this.bottom) / this.view.fullHeight / this.zoom;
      r2 += t3 * this.view.offsetX, n2 = r2 + t3 * this.view.width, a2 -= e3 * this.view.offsetY, o2 = a2 - e3 * this.view.height;
    }
    this.projectionMatrix.makeOrthographic(r2, n2, a2, o2, this.near, this.far, this.coordinateSystem, this.reversedDepth), this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }
  toJSON(t2) {
    const e2 = super.toJSON(t2);
    return e2.object.zoom = this.zoom, e2.object.left = this.left, e2.object.right = this.right, e2.object.top = this.top, e2.object.bottom = this.bottom, e2.object.near = this.near, e2.object.far = this.far, null !== this.view && (e2.object.view = Object.assign({}, this.view)), e2;
  }
};
var Qc = class extends Xc {
  constructor() {
    super(new $c(-5, 5, 5, -5, 0.5, 500)), this.isDirectionalLightShadow = true;
  }
};
var Kc = class extends Dc {
  constructor(t2, e2) {
    super(t2, e2), this.isDirectionalLight = true, this.type = "DirectionalLight", this.position.copy(Yr.DEFAULT_UP), this.updateMatrix(), this.target = new Yr(), this.shadow = new Qc();
  }
  dispose() {
    super.dispose(), this.shadow.dispose();
  }
  copy(t2) {
    return super.copy(t2), this.target = t2.target.clone(), this.shadow = t2.shadow.clone(), this;
  }
  toJSON(t2) {
    const e2 = super.toJSON(t2);
    return e2.object.shadow = this.shadow.toJSON(), e2.object.target = this.target.uuid, e2;
  }
};
var tu = class extends Dc {
  constructor(t2, e2) {
    super(t2, e2), this.isAmbientLight = true, this.type = "AmbientLight";
  }
};
var fu = new vr();
var xu = new vr();
var bu = new vr();
var wu = class extends pa {
  constructor(t2 = []) {
    super(), this.isArrayCamera = true, this.isMultiViewCamera = false, this.cameras = t2;
  }
};
var Su = new ws();
var _u = new vs();
var Au = new ws();
var Tu = new ws();
var zu = new ws();
var Bu = new ws();
var ku = new vs();
var Ou = new ws();
var Pu = new ws();
var Fu = "\\[\\]\\.:\\/";
var Lu = new RegExp("[" + Fu + "]", "g");
var Eu = "[^" + Fu + "]";
var ju = "[^" + Fu.replace("\\.", "") + "]";
var Du = new RegExp("^" + /((?:WC+[\/:])*)/.source.replace("WC", Eu) + /(WCOD+)?/.source.replace("WCOD", ju) + /(?:\.(WC+)(?:\[(.+)\])?)?/.source.replace("WC", Eu) + /\.(WC+)(?:\[(.+)\])?/.source.replace("WC", Eu) + "$");
var Uu = ["material", "materials", "bones", "map"];
var Wu = class _Wu {
  constructor(t2, e2, i2) {
    this.path = e2, this.parsedPath = i2 || _Wu.parseTrackName(e2), this.node = _Wu.findNode(t2, this.parsedPath.nodeName), this.rootNode = t2, this.getValue = this._getValue_unbound, this.setValue = this._setValue_unbound;
  }
  static create(t2, e2, i2) {
    return t2 && t2.isAnimationObjectGroup ? new _Wu.Composite(t2, e2, i2) : new _Wu(t2, e2, i2);
  }
  static sanitizeNodeName(t2) {
    return t2.replace(/\s/g, "_").replace(Lu, "");
  }
  static parseTrackName(t2) {
    const e2 = Du.exec(t2);
    if (null === e2) throw new Error("PropertyBinding: Cannot parse trackName: " + t2);
    const i2 = { nodeName: e2[2], objectName: e2[3], objectIndex: e2[4], propertyName: e2[5], propertyIndex: e2[6] }, s2 = i2.nodeName && i2.nodeName.lastIndexOf(".");
    if (void 0 !== s2 && -1 !== s2) {
      const t3 = i2.nodeName.substring(s2 + 1);
      -1 !== Uu.indexOf(t3) && (i2.nodeName = i2.nodeName.substring(0, s2), i2.objectName = t3);
    }
    if (null === i2.propertyName || 0 === i2.propertyName.length) throw new Error("PropertyBinding: can not parse propertyName from trackName: " + t2);
    return i2;
  }
  static findNode(t2, e2) {
    if (void 0 === e2 || "" === e2 || "." === e2 || -1 === e2 || e2 === t2.name || e2 === t2.uuid) return t2;
    if (t2.skeleton) {
      const i2 = t2.skeleton.getBoneByName(e2);
      if (void 0 !== i2) return i2;
    }
    if (t2.children) {
      const i2 = function(t3) {
        for (let s3 = 0; s3 < t3.length; s3++) {
          const r2 = t3[s3];
          if (r2.name === e2 || r2.uuid === e2) return r2;
          const n2 = i2(r2.children);
          if (n2) return n2;
        }
        return null;
      }, s2 = i2(t2.children);
      if (s2) return s2;
    }
    return null;
  }
  _getValue_unavailable() {
  }
  _setValue_unavailable() {
  }
  _getValue_direct(t2, e2) {
    t2[e2] = this.targetObject[this.propertyName];
  }
  _getValue_array(t2, e2) {
    const i2 = this.resolvedProperty;
    for (let s2 = 0, r2 = i2.length; s2 !== r2; ++s2) t2[e2++] = i2[s2];
  }
  _getValue_arrayElement(t2, e2) {
    t2[e2] = this.resolvedProperty[this.propertyIndex];
  }
  _getValue_toArray(t2, e2) {
    this.resolvedProperty.toArray(t2, e2);
  }
  _setValue_direct(t2, e2) {
    this.targetObject[this.propertyName] = t2[e2];
  }
  _setValue_direct_setNeedsUpdate(t2, e2) {
    this.targetObject[this.propertyName] = t2[e2], this.targetObject.needsUpdate = true;
  }
  _setValue_direct_setMatrixWorldNeedsUpdate(t2, e2) {
    this.targetObject[this.propertyName] = t2[e2], this.targetObject.matrixWorldNeedsUpdate = true;
  }
  _setValue_array(t2, e2) {
    const i2 = this.resolvedProperty;
    for (let s2 = 0, r2 = i2.length; s2 !== r2; ++s2) i2[s2] = t2[e2++];
  }
  _setValue_array_setNeedsUpdate(t2, e2) {
    const i2 = this.resolvedProperty;
    for (let s2 = 0, r2 = i2.length; s2 !== r2; ++s2) i2[s2] = t2[e2++];
    this.targetObject.needsUpdate = true;
  }
  _setValue_array_setMatrixWorldNeedsUpdate(t2, e2) {
    const i2 = this.resolvedProperty;
    for (let s2 = 0, r2 = i2.length; s2 !== r2; ++s2) i2[s2] = t2[e2++];
    this.targetObject.matrixWorldNeedsUpdate = true;
  }
  _setValue_arrayElement(t2, e2) {
    this.resolvedProperty[this.propertyIndex] = t2[e2];
  }
  _setValue_arrayElement_setNeedsUpdate(t2, e2) {
    this.resolvedProperty[this.propertyIndex] = t2[e2], this.targetObject.needsUpdate = true;
  }
  _setValue_arrayElement_setMatrixWorldNeedsUpdate(t2, e2) {
    this.resolvedProperty[this.propertyIndex] = t2[e2], this.targetObject.matrixWorldNeedsUpdate = true;
  }
  _setValue_fromArray(t2, e2) {
    this.resolvedProperty.fromArray(t2, e2);
  }
  _setValue_fromArray_setNeedsUpdate(t2, e2) {
    this.resolvedProperty.fromArray(t2, e2), this.targetObject.needsUpdate = true;
  }
  _setValue_fromArray_setMatrixWorldNeedsUpdate(t2, e2) {
    this.resolvedProperty.fromArray(t2, e2), this.targetObject.matrixWorldNeedsUpdate = true;
  }
  _getValue_unbound(t2, e2) {
    this.bind(), this.getValue(t2, e2);
  }
  _setValue_unbound(t2, e2) {
    this.bind(), this.setValue(t2, e2);
  }
  bind() {
    let t2 = this.node;
    const e2 = this.parsedPath, i2 = e2.objectName, s2 = e2.propertyName;
    let r2 = e2.propertyIndex;
    if (t2 || (t2 = _Wu.findNode(this.rootNode, e2.nodeName), this.node = t2), this.getValue = this._getValue_unavailable, this.setValue = this._setValue_unavailable, !t2) return void ss("PropertyBinding: No target node found for track: " + this.path + ".");
    if (i2) {
      let s3 = e2.objectIndex;
      switch (i2) {
        case "materials":
          if (!t2.material) return void rs("PropertyBinding: Can not bind to material as node does not have a material.", this);
          if (!t2.material.materials) return void rs("PropertyBinding: Can not bind to material.materials as node.material does not have a materials array.", this);
          t2 = t2.material.materials;
          break;
        case "bones":
          if (!t2.skeleton) return void rs("PropertyBinding: Can not bind to bones as node does not have a skeleton.", this);
          t2 = t2.skeleton.bones;
          for (let e3 = 0; e3 < t2.length; e3++) if (t2[e3].name === s3) {
            s3 = e3;
            break;
          }
          break;
        case "map":
          if ("map" in t2) {
            t2 = t2.map;
            break;
          }
          if (!t2.material) return void rs("PropertyBinding: Can not bind to material as node does not have a material.", this);
          if (!t2.material.map) return void rs("PropertyBinding: Can not bind to material.map as node.material does not have a map.", this);
          t2 = t2.material.map;
          break;
        default:
          if (void 0 === t2[i2]) return void rs("PropertyBinding: Can not bind to objectName of node undefined.", this);
          t2 = t2[i2];
      }
      if (void 0 !== s3) {
        if (void 0 === t2[s3]) return void rs("PropertyBinding: Trying to bind to objectIndex of objectName, but is undefined.", this, t2);
        t2 = t2[s3];
      }
    }
    const n2 = t2[s2];
    if (void 0 === n2) {
      return void rs("PropertyBinding: Trying to update property for track: " + e2.nodeName + "." + s2 + " but it wasn't found.", t2);
    }
    let a2 = this.Versioning.None;
    this.targetObject = t2, true === t2.isMaterial ? a2 = this.Versioning.NeedsUpdate : true === t2.isObject3D && (a2 = this.Versioning.MatrixWorldNeedsUpdate);
    let o2 = this.BindingType.Direct;
    if (void 0 !== r2) {
      if ("morphTargetInfluences" === s2) {
        if (!t2.geometry) return void rs("PropertyBinding: Can not bind to morphTargetInfluences because node does not have a geometry.", this);
        if (!t2.geometry.morphAttributes) return void rs("PropertyBinding: Can not bind to morphTargetInfluences because node does not have a geometry.morphAttributes.", this);
        void 0 !== t2.morphTargetDictionary[r2] && (r2 = t2.morphTargetDictionary[r2]);
      }
      o2 = this.BindingType.ArrayElement, this.resolvedProperty = n2, this.propertyIndex = r2;
    } else void 0 !== n2.fromArray && void 0 !== n2.toArray ? (o2 = this.BindingType.HasFromToArray, this.resolvedProperty = n2) : Array.isArray(n2) ? (o2 = this.BindingType.EntireArray, this.resolvedProperty = n2) : this.propertyName = s2;
    this.getValue = this.GetterByBindingType[o2], this.setValue = this.SetterByBindingTypeAndVersioning[o2][a2];
  }
  unbind() {
    this.node = null, this.getValue = this._getValue_unbound, this.setValue = this._setValue_unbound;
  }
};
Wu.Composite = class {
  constructor(t2, e2, i2) {
    const s2 = i2 || Wu.parseTrackName(e2);
    this._targetGroup = t2, this._bindings = t2.subscribe_(e2, s2);
  }
  getValue(t2, e2) {
    this.bind();
    const i2 = this._targetGroup.nCachedObjects_, s2 = this._bindings[i2];
    void 0 !== s2 && s2.getValue(t2, e2);
  }
  setValue(t2, e2) {
    const i2 = this._bindings;
    for (let s2 = this._targetGroup.nCachedObjects_, r2 = i2.length; s2 !== r2; ++s2) i2[s2].setValue(t2, e2);
  }
  bind() {
    const t2 = this._bindings;
    for (let e2 = this._targetGroup.nCachedObjects_, i2 = t2.length; e2 !== i2; ++e2) t2[e2].bind();
  }
  unbind() {
    const t2 = this._bindings;
    for (let e2 = this._targetGroup.nCachedObjects_, i2 = t2.length; e2 !== i2; ++e2) t2[e2].unbind();
  }
}, Wu.prototype.BindingType = { Direct: 0, EntireArray: 1, ArrayElement: 2, HasFromToArray: 3 }, Wu.prototype.Versioning = { None: 0, NeedsUpdate: 1, MatrixWorldNeedsUpdate: 2 }, Wu.prototype.GetterByBindingType = [Wu.prototype._getValue_direct, Wu.prototype._getValue_array, Wu.prototype._getValue_arrayElement, Wu.prototype._getValue_toArray], Wu.prototype.SetterByBindingTypeAndVersioning = [[Wu.prototype._setValue_direct, Wu.prototype._setValue_direct_setNeedsUpdate, Wu.prototype._setValue_direct_setMatrixWorldNeedsUpdate], [Wu.prototype._setValue_array, Wu.prototype._setValue_array_setNeedsUpdate, Wu.prototype._setValue_array_setMatrixWorldNeedsUpdate], [Wu.prototype._setValue_arrayElement, Wu.prototype._setValue_arrayElement_setNeedsUpdate, Wu.prototype._setValue_arrayElement_setMatrixWorldNeedsUpdate], [Wu.prototype._setValue_fromArray, Wu.prototype._setValue_fromArray_setNeedsUpdate, Wu.prototype._setValue_fromArray_setMatrixWorldNeedsUpdate]];
var Xu = new Float32Array(1);
var td = new vr();
var ld = new bs();
var ud = new ws();
var dd = new ws();
var pd = new ws();
var md = new ws();
var yd = new ws();
var gd = new ws();
var fd = new ws();
var bd = new ws();
var wd = new ws();
var Md = new vr();
var Sd = new vr();
var zd = new ws();
var Cd = new pn();
var Id = new pn();
var Pd = new ws();
var Rd = new ws();
var Nd = new ws();
var Fd = new ws();
var Ld = new la();
var Dd = new Ys();
var Jd = new ws();
function Qd(t2, e2, i2, s2) {
  const r2 = (function(t3) {
    switch (t3) {
      case Tt:
      case zt:
        return { byteLength: 1, components: 1 };
      case It:
      case Ct:
      case Pt:
        return { byteLength: 2, components: 1 };
      case Rt:
      case Nt:
        return { byteLength: 2, components: 4 };
      case kt:
      case Bt:
      case Ot:
        return { byteLength: 4, components: 1 };
      case Ft:
      case Lt:
        return { byteLength: 4, components: 3 };
    }
    throw new Error(`Unknown texture type ${t3}.`);
  })(s2);
  switch (i2) {
    case 1021:
      return t2 * e2;
    case qt:
    case Jt:
      return t2 * e2 / r2.components * r2.byteLength;
    case 1030:
    case 1031:
      return t2 * e2 * 2 / r2.components * r2.byteLength;
    case 1022:
      return t2 * e2 * 3 / r2.components * r2.byteLength;
    case Dt:
    case 1033:
      return t2 * e2 * 4 / r2.components * r2.byteLength;
    case 33776:
    case 33777:
      return Math.floor((t2 + 3) / 4) * Math.floor((e2 + 3) / 4) * 8;
    case 33778:
    case 33779:
      return Math.floor((t2 + 3) / 4) * Math.floor((e2 + 3) / 4) * 16;
    case 35841:
    case 35843:
      return Math.max(t2, 16) * Math.max(e2, 8) / 4;
    case 35840:
    case 35842:
      return Math.max(t2, 8) * Math.max(e2, 8) / 2;
    case 36196:
    case 37492:
    case 37488:
    case 37489:
      return Math.floor((t2 + 3) / 4) * Math.floor((e2 + 3) / 4) * 8;
    case 37496:
    case 37490:
    case 37491:
    case 37808:
      return Math.floor((t2 + 3) / 4) * Math.floor((e2 + 3) / 4) * 16;
    case 37809:
      return Math.floor((t2 + 4) / 5) * Math.floor((e2 + 3) / 4) * 16;
    case 37810:
      return Math.floor((t2 + 4) / 5) * Math.floor((e2 + 4) / 5) * 16;
    case 37811:
      return Math.floor((t2 + 5) / 6) * Math.floor((e2 + 4) / 5) * 16;
    case 37812:
      return Math.floor((t2 + 5) / 6) * Math.floor((e2 + 5) / 6) * 16;
    case 37813:
      return Math.floor((t2 + 7) / 8) * Math.floor((e2 + 4) / 5) * 16;
    case 37814:
      return Math.floor((t2 + 7) / 8) * Math.floor((e2 + 5) / 6) * 16;
    case 37815:
      return Math.floor((t2 + 7) / 8) * Math.floor((e2 + 7) / 8) * 16;
    case 37816:
      return Math.floor((t2 + 9) / 10) * Math.floor((e2 + 4) / 5) * 16;
    case 37817:
      return Math.floor((t2 + 9) / 10) * Math.floor((e2 + 5) / 6) * 16;
    case 37818:
      return Math.floor((t2 + 9) / 10) * Math.floor((e2 + 7) / 8) * 16;
    case 37819:
      return Math.floor((t2 + 9) / 10) * Math.floor((e2 + 9) / 10) * 16;
    case 37820:
      return Math.floor((t2 + 11) / 12) * Math.floor((e2 + 9) / 10) * 16;
    case 37821:
      return Math.floor((t2 + 11) / 12) * Math.floor((e2 + 11) / 12) * 16;
    case 36492:
    case 36494:
    case 36495:
      return Math.ceil(t2 / 4) * Math.ceil(e2 / 4) * 16;
    case 36283:
    case 36284:
      return Math.ceil(t2 / 4) * Math.ceil(e2 / 4) * 8;
    case 36285:
    case 36286:
      return Math.ceil(t2 / 4) * Math.ceil(e2 / 4) * 16;
  }
  throw new Error(`Unable to determine texture byte length for ${i2} format.`);
}
"undefined" != typeof __THREE_DEVTOOLS__ && __THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("register", { detail: { revision: t } })), "undefined" != typeof window && (window.__THREE__ ? ss("WARNING: Multiple instances of Three.js being imported.") : window.__THREE__ = t);

// vendor/three.module.min.js
function On2() {
  let e2 = null, t2 = false, n2 = null, i2 = null;
  function r2(t3, a2) {
    n2(t3, a2), i2 = e2.requestAnimationFrame(r2);
  }
  return { start: function() {
    true !== t2 && null !== n2 && (i2 = e2.requestAnimationFrame(r2), t2 = true);
  }, stop: function() {
    e2.cancelAnimationFrame(i2), t2 = false;
  }, setAnimationLoop: function(e3) {
    n2 = e3;
  }, setContext: function(t3) {
    e2 = t3;
  } };
}
function Bn2(e2) {
  const t2 = /* @__PURE__ */ new WeakMap();
  return { get: function(e3) {
    return e3.isInterleavedBufferAttribute && (e3 = e3.data), t2.get(e3);
  }, remove: function(n2) {
    n2.isInterleavedBufferAttribute && (n2 = n2.data);
    const i2 = t2.get(n2);
    i2 && (e2.deleteBuffer(i2.buffer), t2.delete(n2));
  }, update: function(n2, i2) {
    if (n2.isInterleavedBufferAttribute && (n2 = n2.data), n2.isGLBufferAttribute) {
      const e3 = t2.get(n2);
      return void ((!e3 || e3.version < n2.version) && t2.set(n2, { buffer: n2.buffer, type: n2.type, bytesPerElement: n2.elementSize, version: n2.version }));
    }
    const r2 = t2.get(n2);
    if (void 0 === r2) t2.set(n2, (function(t3, n3) {
      const i3 = t3.array, r3 = t3.usage, a2 = i3.byteLength, o2 = e2.createBuffer();
      let s2;
      if (e2.bindBuffer(n3, o2), e2.bufferData(n3, i3, r3), t3.onUploadCallback(), i3 instanceof Float32Array) s2 = e2.FLOAT;
      else if ("undefined" != typeof Float16Array && i3 instanceof Float16Array) s2 = e2.HALF_FLOAT;
      else if (i3 instanceof Uint16Array) s2 = t3.isFloat16BufferAttribute ? e2.HALF_FLOAT : e2.UNSIGNED_SHORT;
      else if (i3 instanceof Int16Array) s2 = e2.SHORT;
      else if (i3 instanceof Uint32Array) s2 = e2.UNSIGNED_INT;
      else if (i3 instanceof Int32Array) s2 = e2.INT;
      else if (i3 instanceof Int8Array) s2 = e2.BYTE;
      else if (i3 instanceof Uint8Array) s2 = e2.UNSIGNED_BYTE;
      else {
        if (!(i3 instanceof Uint8ClampedArray)) throw new Error("THREE.WebGLAttributes: Unsupported buffer data format: " + i3);
        s2 = e2.UNSIGNED_BYTE;
      }
      return { buffer: o2, type: s2, bytesPerElement: i3.BYTES_PER_ELEMENT, version: t3.version, size: a2 };
    })(n2, i2));
    else if (r2.version < n2.version) {
      if (r2.size !== n2.array.byteLength) throw new Error("THREE.WebGLAttributes: The size of the buffer attribute's array buffer does not match the original size. Resizing buffer attributes is not supported.");
      !(function(t3, n3, i3) {
        const r3 = n3.array, a2 = n3.updateRanges;
        if (e2.bindBuffer(i3, t3), 0 === a2.length) e2.bufferSubData(i3, 0, r3);
        else {
          a2.sort((e3, t5) => e3.start - t5.start);
          let t4 = 0;
          for (let e3 = 1; e3 < a2.length; e3++) {
            const n4 = a2[t4], i4 = a2[e3];
            i4.start <= n4.start + n4.count + 1 ? n4.count = Math.max(n4.count, i4.start + i4.count - n4.start) : (++t4, a2[t4] = i4);
          }
          a2.length = t4 + 1;
          for (let t5 = 0, n4 = a2.length; t5 < n4; t5++) {
            const n5 = a2[t5];
            e2.bufferSubData(i3, n5.start * r3.BYTES_PER_ELEMENT, r3, n5.start, n5.count);
          }
          n3.clearUpdateRanges();
        }
        n3.onUploadCallback();
      })(r2.buffer, n2, i2), r2.version = n2.version;
    }
  } };
}
var Gn2 = { alphahash_fragment: "#ifdef USE_ALPHAHASH\n	if ( diffuseColor.a < getAlphaHashThreshold( vPosition ) ) discard;\n#endif", alphahash_pars_fragment: "#ifdef USE_ALPHAHASH\n	const float ALPHA_HASH_SCALE = 0.05;\n	float hash2D( vec2 value ) {\n		return fract( 1.0e4 * sin( 17.0 * value.x + 0.1 * value.y ) * ( 0.1 + abs( sin( 13.0 * value.y + value.x ) ) ) );\n	}\n	float hash3D( vec3 value ) {\n		return hash2D( vec2( hash2D( value.xy ), value.z ) );\n	}\n	float getAlphaHashThreshold( vec3 position ) {\n		float maxDeriv = max(\n			length( dFdx( position.xyz ) ),\n			length( dFdy( position.xyz ) )\n		);\n		float pixScale = 1.0 / ( ALPHA_HASH_SCALE * maxDeriv );\n		vec2 pixScales = vec2(\n			exp2( floor( log2( pixScale ) ) ),\n			exp2( ceil( log2( pixScale ) ) )\n		);\n		vec2 alpha = vec2(\n			hash3D( floor( pixScales.x * position.xyz ) ),\n			hash3D( floor( pixScales.y * position.xyz ) )\n		);\n		float lerpFactor = fract( log2( pixScale ) );\n		float x = ( 1.0 - lerpFactor ) * alpha.x + lerpFactor * alpha.y;\n		float a = min( lerpFactor, 1.0 - lerpFactor );\n		vec3 cases = vec3(\n			x * x / ( 2.0 * a * ( 1.0 - a ) ),\n			( x - 0.5 * a ) / ( 1.0 - a ),\n			1.0 - ( ( 1.0 - x ) * ( 1.0 - x ) / ( 2.0 * a * ( 1.0 - a ) ) )\n		);\n		float threshold = ( x < ( 1.0 - a ) )\n			? ( ( x < a ) ? cases.x : cases.y )\n			: cases.z;\n		return clamp( threshold , 1.0e-6, 1.0 );\n	}\n#endif", alphamap_fragment: "#ifdef USE_ALPHAMAP\n	diffuseColor.a *= texture2D( alphaMap, vAlphaMapUv ).g;\n#endif", alphamap_pars_fragment: "#ifdef USE_ALPHAMAP\n	uniform sampler2D alphaMap;\n#endif", alphatest_fragment: "#ifdef USE_ALPHATEST\n	#ifdef ALPHA_TO_COVERAGE\n	diffuseColor.a = smoothstep( alphaTest, alphaTest + fwidth( diffuseColor.a ), diffuseColor.a );\n	if ( diffuseColor.a == 0.0 ) discard;\n	#else\n	if ( diffuseColor.a < alphaTest ) discard;\n	#endif\n#endif", alphatest_pars_fragment: "#ifdef USE_ALPHATEST\n	uniform float alphaTest;\n#endif", aomap_fragment: "#ifdef USE_AOMAP\n	float ambientOcclusion = ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;\n	reflectedLight.indirectDiffuse *= ambientOcclusion;\n	#if defined( USE_CLEARCOAT ) \n		clearcoatSpecularIndirect *= ambientOcclusion;\n	#endif\n	#if defined( USE_SHEEN ) \n		sheenSpecularIndirect *= ambientOcclusion;\n	#endif\n	#if defined( USE_ENVMAP ) && defined( STANDARD )\n		float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );\n		reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );\n	#endif\n#endif", aomap_pars_fragment: "#ifdef USE_AOMAP\n	uniform sampler2D aoMap;\n	uniform float aoMapIntensity;\n#endif", batching_pars_vertex: "#ifdef USE_BATCHING\n	#if ! defined( GL_ANGLE_multi_draw )\n	#define gl_DrawID _gl_DrawID\n	uniform int _gl_DrawID;\n	#endif\n	uniform highp sampler2D batchingTexture;\n	uniform highp usampler2D batchingIdTexture;\n	mat4 getBatchingMatrix( const in float i ) {\n		int size = textureSize( batchingTexture, 0 ).x;\n		int j = int( i ) * 4;\n		int x = j % size;\n		int y = j / size;\n		vec4 v1 = texelFetch( batchingTexture, ivec2( x, y ), 0 );\n		vec4 v2 = texelFetch( batchingTexture, ivec2( x + 1, y ), 0 );\n		vec4 v3 = texelFetch( batchingTexture, ivec2( x + 2, y ), 0 );\n		vec4 v4 = texelFetch( batchingTexture, ivec2( x + 3, y ), 0 );\n		return mat4( v1, v2, v3, v4 );\n	}\n	float getIndirectIndex( const in int i ) {\n		int size = textureSize( batchingIdTexture, 0 ).x;\n		int x = i % size;\n		int y = i / size;\n		return float( texelFetch( batchingIdTexture, ivec2( x, y ), 0 ).r );\n	}\n#endif\n#ifdef USE_BATCHING_COLOR\n	uniform sampler2D batchingColorTexture;\n	vec3 getBatchingColor( const in float i ) {\n		int size = textureSize( batchingColorTexture, 0 ).x;\n		int j = int( i );\n		int x = j % size;\n		int y = j / size;\n		return texelFetch( batchingColorTexture, ivec2( x, y ), 0 ).rgb;\n	}\n#endif", batching_vertex: "#ifdef USE_BATCHING\n	mat4 batchingMatrix = getBatchingMatrix( getIndirectIndex( gl_DrawID ) );\n#endif", begin_vertex: "vec3 transformed = vec3( position );\n#ifdef USE_ALPHAHASH\n	vPosition = vec3( position );\n#endif", beginnormal_vertex: "vec3 objectNormal = vec3( normal );\n#ifdef USE_TANGENT\n	vec3 objectTangent = vec3( tangent.xyz );\n#endif", bsdfs: "float G_BlinnPhong_Implicit( ) {\n	return 0.25;\n}\nfloat D_BlinnPhong( const in float shininess, const in float dotNH ) {\n	return RECIPROCAL_PI * ( shininess * 0.5 + 1.0 ) * pow( dotNH, shininess );\n}\nvec3 BRDF_BlinnPhong( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in vec3 specularColor, const in float shininess ) {\n	vec3 halfDir = normalize( lightDir + viewDir );\n	float dotNH = saturate( dot( normal, halfDir ) );\n	float dotVH = saturate( dot( viewDir, halfDir ) );\n	vec3 F = F_Schlick( specularColor, 1.0, dotVH );\n	float G = G_BlinnPhong_Implicit( );\n	float D = D_BlinnPhong( shininess, dotNH );\n	return F * ( G * D );\n} // validated", iridescence_fragment: "#ifdef USE_IRIDESCENCE\n	const mat3 XYZ_TO_REC709 = mat3(\n		 3.2404542, -0.9692660,  0.0556434,\n		-1.5371385,  1.8760108, -0.2040259,\n		-0.4985314,  0.0415560,  1.0572252\n	);\n	vec3 Fresnel0ToIor( vec3 fresnel0 ) {\n		vec3 sqrtF0 = sqrt( fresnel0 );\n		return ( vec3( 1.0 ) + sqrtF0 ) / ( vec3( 1.0 ) - sqrtF0 );\n	}\n	vec3 IorToFresnel0( vec3 transmittedIor, float incidentIor ) {\n		return pow2( ( transmittedIor - vec3( incidentIor ) ) / ( transmittedIor + vec3( incidentIor ) ) );\n	}\n	float IorToFresnel0( float transmittedIor, float incidentIor ) {\n		return pow2( ( transmittedIor - incidentIor ) / ( transmittedIor + incidentIor ));\n	}\n	vec3 evalSensitivity( float OPD, vec3 shift ) {\n		float phase = 2.0 * PI * OPD * 1.0e-9;\n		vec3 val = vec3( 5.4856e-13, 4.4201e-13, 5.2481e-13 );\n		vec3 pos = vec3( 1.6810e+06, 1.7953e+06, 2.2084e+06 );\n		vec3 var = vec3( 4.3278e+09, 9.3046e+09, 6.6121e+09 );\n		vec3 xyz = val * sqrt( 2.0 * PI * var ) * cos( pos * phase + shift ) * exp( - pow2( phase ) * var );\n		xyz.x += 9.7470e-14 * sqrt( 2.0 * PI * 4.5282e+09 ) * cos( 2.2399e+06 * phase + shift[ 0 ] ) * exp( - 4.5282e+09 * pow2( phase ) );\n		xyz /= 1.0685e-7;\n		vec3 rgb = XYZ_TO_REC709 * xyz;\n		return rgb;\n	}\n	vec3 evalIridescence( float outsideIOR, float eta2, float cosTheta1, float thinFilmThickness, vec3 baseF0 ) {\n		vec3 I;\n		float iridescenceIOR = mix( outsideIOR, eta2, smoothstep( 0.0, 0.03, thinFilmThickness ) );\n		float sinTheta2Sq = pow2( outsideIOR / iridescenceIOR ) * ( 1.0 - pow2( cosTheta1 ) );\n		float cosTheta2Sq = 1.0 - sinTheta2Sq;\n		if ( cosTheta2Sq < 0.0 ) {\n			return vec3( 1.0 );\n		}\n		float cosTheta2 = sqrt( cosTheta2Sq );\n		float R0 = IorToFresnel0( iridescenceIOR, outsideIOR );\n		float R12 = F_Schlick( R0, 1.0, cosTheta1 );\n		float T121 = 1.0 - R12;\n		float phi12 = 0.0;\n		if ( iridescenceIOR < outsideIOR ) phi12 = PI;\n		float phi21 = PI - phi12;\n		vec3 baseIOR = Fresnel0ToIor( clamp( baseF0, 0.0, 0.9999 ) );		vec3 R1 = IorToFresnel0( baseIOR, iridescenceIOR );\n		vec3 R23 = F_Schlick( R1, 1.0, cosTheta2 );\n		vec3 phi23 = vec3( 0.0 );\n		if ( baseIOR[ 0 ] < iridescenceIOR ) phi23[ 0 ] = PI;\n		if ( baseIOR[ 1 ] < iridescenceIOR ) phi23[ 1 ] = PI;\n		if ( baseIOR[ 2 ] < iridescenceIOR ) phi23[ 2 ] = PI;\n		float OPD = 2.0 * iridescenceIOR * thinFilmThickness * cosTheta2;\n		vec3 phi = vec3( phi21 ) + phi23;\n		vec3 R123 = clamp( R12 * R23, 1e-5, 0.9999 );\n		vec3 r123 = sqrt( R123 );\n		vec3 Rs = pow2( T121 ) * R23 / ( vec3( 1.0 ) - R123 );\n		vec3 C0 = R12 + Rs;\n		I = C0;\n		vec3 Cm = Rs - T121;\n		for ( int m = 1; m <= 2; ++ m ) {\n			Cm *= r123;\n			vec3 Sm = 2.0 * evalSensitivity( float( m ) * OPD, float( m ) * phi );\n			I += Cm * Sm;\n		}\n		return max( I, vec3( 0.0 ) );\n	}\n#endif", bumpmap_pars_fragment: "#ifdef USE_BUMPMAP\n	uniform sampler2D bumpMap;\n	uniform float bumpScale;\n	vec2 dHdxy_fwd() {\n		vec2 dSTdx = dFdx( vBumpMapUv );\n		vec2 dSTdy = dFdy( vBumpMapUv );\n		float Hll = bumpScale * texture2D( bumpMap, vBumpMapUv ).x;\n		float dBx = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdx ).x - Hll;\n		float dBy = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdy ).x - Hll;\n		return vec2( dBx, dBy );\n	}\n	vec3 perturbNormalArb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {\n		vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) );\n		vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) );\n		vec3 vN = surf_norm;\n		vec3 R1 = cross( vSigmaY, vN );\n		vec3 R2 = cross( vN, vSigmaX );\n		float fDet = dot( vSigmaX, R1 ) * faceDirection;\n		vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );\n		return normalize( abs( fDet ) * surf_norm - vGrad );\n	}\n#endif", clipping_planes_fragment: "#if NUM_CLIPPING_PLANES > 0\n	vec4 plane;\n	#ifdef ALPHA_TO_COVERAGE\n		float distanceToPlane, distanceGradient;\n		float clipOpacity = 1.0;\n		#pragma unroll_loop_start\n		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {\n			plane = clippingPlanes[ i ];\n			distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;\n			distanceGradient = fwidth( distanceToPlane ) / 2.0;\n			clipOpacity *= smoothstep( - distanceGradient, distanceGradient, distanceToPlane );\n			if ( clipOpacity == 0.0 ) discard;\n		}\n		#pragma unroll_loop_end\n		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES\n			float unionClipOpacity = 1.0;\n			#pragma unroll_loop_start\n			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {\n				plane = clippingPlanes[ i ];\n				distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;\n				distanceGradient = fwidth( distanceToPlane ) / 2.0;\n				unionClipOpacity *= 1.0 - smoothstep( - distanceGradient, distanceGradient, distanceToPlane );\n			}\n			#pragma unroll_loop_end\n			clipOpacity *= 1.0 - unionClipOpacity;\n		#endif\n		diffuseColor.a *= clipOpacity;\n		if ( diffuseColor.a == 0.0 ) discard;\n	#else\n		#pragma unroll_loop_start\n		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {\n			plane = clippingPlanes[ i ];\n			if ( dot( vClipPosition, plane.xyz ) > plane.w ) discard;\n		}\n		#pragma unroll_loop_end\n		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES\n			bool clipped = true;\n			#pragma unroll_loop_start\n			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {\n				plane = clippingPlanes[ i ];\n				clipped = ( dot( vClipPosition, plane.xyz ) > plane.w ) && clipped;\n			}\n			#pragma unroll_loop_end\n			if ( clipped ) discard;\n		#endif\n	#endif\n#endif", clipping_planes_pars_fragment: "#if NUM_CLIPPING_PLANES > 0\n	varying vec3 vClipPosition;\n	uniform vec4 clippingPlanes[ NUM_CLIPPING_PLANES ];\n#endif", clipping_planes_pars_vertex: "#if NUM_CLIPPING_PLANES > 0\n	varying vec3 vClipPosition;\n#endif", clipping_planes_vertex: "#if NUM_CLIPPING_PLANES > 0\n	vClipPosition = - mvPosition.xyz;\n#endif", color_fragment: "#if defined( USE_COLOR_ALPHA )\n	diffuseColor *= vColor;\n#elif defined( USE_COLOR )\n	diffuseColor.rgb *= vColor;\n#endif", color_pars_fragment: "#if defined( USE_COLOR_ALPHA )\n	varying vec4 vColor;\n#elif defined( USE_COLOR )\n	varying vec3 vColor;\n#endif", color_pars_vertex: "#if defined( USE_COLOR_ALPHA )\n	varying vec4 vColor;\n#elif defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )\n	varying vec3 vColor;\n#endif", color_vertex: "#if defined( USE_COLOR_ALPHA )\n	vColor = vec4( 1.0 );\n#elif defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )\n	vColor = vec3( 1.0 );\n#endif\n#ifdef USE_COLOR\n	vColor *= color;\n#endif\n#ifdef USE_INSTANCING_COLOR\n	vColor.xyz *= instanceColor.xyz;\n#endif\n#ifdef USE_BATCHING_COLOR\n	vec3 batchingColor = getBatchingColor( getIndirectIndex( gl_DrawID ) );\n	vColor.xyz *= batchingColor.xyz;\n#endif", common: "#define PI 3.141592653589793\n#define PI2 6.283185307179586\n#define PI_HALF 1.5707963267948966\n#define RECIPROCAL_PI 0.3183098861837907\n#define RECIPROCAL_PI2 0.15915494309189535\n#define EPSILON 1e-6\n#ifndef saturate\n#define saturate( a ) clamp( a, 0.0, 1.0 )\n#endif\n#define whiteComplement( a ) ( 1.0 - saturate( a ) )\nfloat pow2( const in float x ) { return x*x; }\nvec3 pow2( const in vec3 x ) { return x*x; }\nfloat pow3( const in float x ) { return x*x*x; }\nfloat pow4( const in float x ) { float x2 = x*x; return x2*x2; }\nfloat max3( const in vec3 v ) { return max( max( v.x, v.y ), v.z ); }\nfloat average( const in vec3 v ) { return dot( v, vec3( 0.3333333 ) ); }\nhighp float rand( const in vec2 uv ) {\n	const highp float a = 12.9898, b = 78.233, c = 43758.5453;\n	highp float dt = dot( uv.xy, vec2( a,b ) ), sn = mod( dt, PI );\n	return fract( sin( sn ) * c );\n}\n#ifdef HIGH_PRECISION\n	float precisionSafeLength( vec3 v ) { return length( v ); }\n#else\n	float precisionSafeLength( vec3 v ) {\n		float maxComponent = max3( abs( v ) );\n		return length( v / maxComponent ) * maxComponent;\n	}\n#endif\nstruct IncidentLight {\n	vec3 color;\n	vec3 direction;\n	bool visible;\n};\nstruct ReflectedLight {\n	vec3 directDiffuse;\n	vec3 directSpecular;\n	vec3 indirectDiffuse;\n	vec3 indirectSpecular;\n};\n#ifdef USE_ALPHAHASH\n	varying vec3 vPosition;\n#endif\nvec3 transformDirection( in vec3 dir, in mat4 matrix ) {\n	return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );\n}\nvec3 inverseTransformDirection( in vec3 dir, in mat4 matrix ) {\n	return normalize( ( vec4( dir, 0.0 ) * matrix ).xyz );\n}\nbool isPerspectiveMatrix( mat4 m ) {\n	return m[ 2 ][ 3 ] == - 1.0;\n}\nvec2 equirectUv( in vec3 dir ) {\n	float u = atan( dir.z, dir.x ) * RECIPROCAL_PI2 + 0.5;\n	float v = asin( clamp( dir.y, - 1.0, 1.0 ) ) * RECIPROCAL_PI + 0.5;\n	return vec2( u, v );\n}\nvec3 BRDF_Lambert( const in vec3 diffuseColor ) {\n	return RECIPROCAL_PI * diffuseColor;\n}\nvec3 F_Schlick( const in vec3 f0, const in float f90, const in float dotVH ) {\n	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );\n	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );\n}\nfloat F_Schlick( const in float f0, const in float f90, const in float dotVH ) {\n	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );\n	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );\n} // validated", cube_uv_reflection_fragment: "#ifdef ENVMAP_TYPE_CUBE_UV\n	#define cubeUV_minMipLevel 4.0\n	#define cubeUV_minTileSize 16.0\n	float getFace( vec3 direction ) {\n		vec3 absDirection = abs( direction );\n		float face = - 1.0;\n		if ( absDirection.x > absDirection.z ) {\n			if ( absDirection.x > absDirection.y )\n				face = direction.x > 0.0 ? 0.0 : 3.0;\n			else\n				face = direction.y > 0.0 ? 1.0 : 4.0;\n		} else {\n			if ( absDirection.z > absDirection.y )\n				face = direction.z > 0.0 ? 2.0 : 5.0;\n			else\n				face = direction.y > 0.0 ? 1.0 : 4.0;\n		}\n		return face;\n	}\n	vec2 getUV( vec3 direction, float face ) {\n		vec2 uv;\n		if ( face == 0.0 ) {\n			uv = vec2( direction.z, direction.y ) / abs( direction.x );\n		} else if ( face == 1.0 ) {\n			uv = vec2( - direction.x, - direction.z ) / abs( direction.y );\n		} else if ( face == 2.0 ) {\n			uv = vec2( - direction.x, direction.y ) / abs( direction.z );\n		} else if ( face == 3.0 ) {\n			uv = vec2( - direction.z, direction.y ) / abs( direction.x );\n		} else if ( face == 4.0 ) {\n			uv = vec2( - direction.x, direction.z ) / abs( direction.y );\n		} else {\n			uv = vec2( direction.x, direction.y ) / abs( direction.z );\n		}\n		return 0.5 * ( uv + 1.0 );\n	}\n	vec3 bilinearCubeUV( sampler2D envMap, vec3 direction, float mipInt ) {\n		float face = getFace( direction );\n		float filterInt = max( cubeUV_minMipLevel - mipInt, 0.0 );\n		mipInt = max( mipInt, cubeUV_minMipLevel );\n		float faceSize = exp2( mipInt );\n		highp vec2 uv = getUV( direction, face ) * ( faceSize - 2.0 ) + 1.0;\n		if ( face > 2.0 ) {\n			uv.y += faceSize;\n			face -= 3.0;\n		}\n		uv.x += face * faceSize;\n		uv.x += filterInt * 3.0 * cubeUV_minTileSize;\n		uv.y += 4.0 * ( exp2( CUBEUV_MAX_MIP ) - faceSize );\n		uv.x *= CUBEUV_TEXEL_WIDTH;\n		uv.y *= CUBEUV_TEXEL_HEIGHT;\n		#ifdef texture2DGradEXT\n			return texture2DGradEXT( envMap, uv, vec2( 0.0 ), vec2( 0.0 ) ).rgb;\n		#else\n			return texture2D( envMap, uv ).rgb;\n		#endif\n	}\n	#define cubeUV_r0 1.0\n	#define cubeUV_m0 - 2.0\n	#define cubeUV_r1 0.8\n	#define cubeUV_m1 - 1.0\n	#define cubeUV_r4 0.4\n	#define cubeUV_m4 2.0\n	#define cubeUV_r5 0.305\n	#define cubeUV_m5 3.0\n	#define cubeUV_r6 0.21\n	#define cubeUV_m6 4.0\n	float roughnessToMip( float roughness ) {\n		float mip = 0.0;\n		if ( roughness >= cubeUV_r1 ) {\n			mip = ( cubeUV_r0 - roughness ) * ( cubeUV_m1 - cubeUV_m0 ) / ( cubeUV_r0 - cubeUV_r1 ) + cubeUV_m0;\n		} else if ( roughness >= cubeUV_r4 ) {\n			mip = ( cubeUV_r1 - roughness ) * ( cubeUV_m4 - cubeUV_m1 ) / ( cubeUV_r1 - cubeUV_r4 ) + cubeUV_m1;\n		} else if ( roughness >= cubeUV_r5 ) {\n			mip = ( cubeUV_r4 - roughness ) * ( cubeUV_m5 - cubeUV_m4 ) / ( cubeUV_r4 - cubeUV_r5 ) + cubeUV_m4;\n		} else if ( roughness >= cubeUV_r6 ) {\n			mip = ( cubeUV_r5 - roughness ) * ( cubeUV_m6 - cubeUV_m5 ) / ( cubeUV_r5 - cubeUV_r6 ) + cubeUV_m5;\n		} else {\n			mip = - 2.0 * log2( 1.16 * roughness );		}\n		return mip;\n	}\n	vec4 textureCubeUV( sampler2D envMap, vec3 sampleDir, float roughness ) {\n		float mip = clamp( roughnessToMip( roughness ), cubeUV_m0, CUBEUV_MAX_MIP );\n		float mipF = fract( mip );\n		float mipInt = floor( mip );\n		vec3 color0 = bilinearCubeUV( envMap, sampleDir, mipInt );\n		if ( mipF == 0.0 ) {\n			return vec4( color0, 1.0 );\n		} else {\n			vec3 color1 = bilinearCubeUV( envMap, sampleDir, mipInt + 1.0 );\n			return vec4( mix( color0, color1, mipF ), 1.0 );\n		}\n	}\n#endif", defaultnormal_vertex: "vec3 transformedNormal = objectNormal;\n#ifdef USE_TANGENT\n	vec3 transformedTangent = objectTangent;\n#endif\n#ifdef USE_BATCHING\n	mat3 bm = mat3( batchingMatrix );\n	transformedNormal /= vec3( dot( bm[ 0 ], bm[ 0 ] ), dot( bm[ 1 ], bm[ 1 ] ), dot( bm[ 2 ], bm[ 2 ] ) );\n	transformedNormal = bm * transformedNormal;\n	#ifdef USE_TANGENT\n		transformedTangent = bm * transformedTangent;\n	#endif\n#endif\n#ifdef USE_INSTANCING\n	mat3 im = mat3( instanceMatrix );\n	transformedNormal /= vec3( dot( im[ 0 ], im[ 0 ] ), dot( im[ 1 ], im[ 1 ] ), dot( im[ 2 ], im[ 2 ] ) );\n	transformedNormal = im * transformedNormal;\n	#ifdef USE_TANGENT\n		transformedTangent = im * transformedTangent;\n	#endif\n#endif\ntransformedNormal = normalMatrix * transformedNormal;\n#ifdef FLIP_SIDED\n	transformedNormal = - transformedNormal;\n#endif\n#ifdef USE_TANGENT\n	transformedTangent = ( modelViewMatrix * vec4( transformedTangent, 0.0 ) ).xyz;\n	#ifdef FLIP_SIDED\n		transformedTangent = - transformedTangent;\n	#endif\n#endif", displacementmap_pars_vertex: "#ifdef USE_DISPLACEMENTMAP\n	uniform sampler2D displacementMap;\n	uniform float displacementScale;\n	uniform float displacementBias;\n#endif", displacementmap_vertex: "#ifdef USE_DISPLACEMENTMAP\n	transformed += normalize( objectNormal ) * ( texture2D( displacementMap, vDisplacementMapUv ).x * displacementScale + displacementBias );\n#endif", emissivemap_fragment: "#ifdef USE_EMISSIVEMAP\n	vec4 emissiveColor = texture2D( emissiveMap, vEmissiveMapUv );\n	#ifdef DECODE_VIDEO_TEXTURE_EMISSIVE\n		emissiveColor = sRGBTransferEOTF( emissiveColor );\n	#endif\n	totalEmissiveRadiance *= emissiveColor.rgb;\n#endif", emissivemap_pars_fragment: "#ifdef USE_EMISSIVEMAP\n	uniform sampler2D emissiveMap;\n#endif", colorspace_fragment: "gl_FragColor = linearToOutputTexel( gl_FragColor );", colorspace_pars_fragment: "vec4 LinearTransferOETF( in vec4 value ) {\n	return value;\n}\nvec4 sRGBTransferEOTF( in vec4 value ) {\n	return vec4( mix( pow( value.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), value.rgb * 0.0773993808, vec3( lessThanEqual( value.rgb, vec3( 0.04045 ) ) ) ), value.a );\n}\nvec4 sRGBTransferOETF( in vec4 value ) {\n	return vec4( mix( pow( value.rgb, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ), value.rgb * 12.92, vec3( lessThanEqual( value.rgb, vec3( 0.0031308 ) ) ) ), value.a );\n}", envmap_fragment: "#ifdef USE_ENVMAP\n	#ifdef ENV_WORLDPOS\n		vec3 cameraToFrag;\n		if ( isOrthographic ) {\n			cameraToFrag = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );\n		} else {\n			cameraToFrag = normalize( vWorldPosition - cameraPosition );\n		}\n		vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );\n		#ifdef ENVMAP_MODE_REFLECTION\n			vec3 reflectVec = reflect( cameraToFrag, worldNormal );\n		#else\n			vec3 reflectVec = refract( cameraToFrag, worldNormal, refractionRatio );\n		#endif\n	#else\n		vec3 reflectVec = vReflect;\n	#endif\n	#ifdef ENVMAP_TYPE_CUBE\n		vec4 envColor = textureCube( envMap, envMapRotation * vec3( flipEnvMap * reflectVec.x, reflectVec.yz ) );\n	#else\n		vec4 envColor = vec4( 0.0 );\n	#endif\n	#ifdef ENVMAP_BLENDING_MULTIPLY\n		outgoingLight = mix( outgoingLight, outgoingLight * envColor.xyz, specularStrength * reflectivity );\n	#elif defined( ENVMAP_BLENDING_MIX )\n		outgoingLight = mix( outgoingLight, envColor.xyz, specularStrength * reflectivity );\n	#elif defined( ENVMAP_BLENDING_ADD )\n		outgoingLight += envColor.xyz * specularStrength * reflectivity;\n	#endif\n#endif", envmap_common_pars_fragment: "#ifdef USE_ENVMAP\n	uniform float envMapIntensity;\n	uniform float flipEnvMap;\n	uniform mat3 envMapRotation;\n	#ifdef ENVMAP_TYPE_CUBE\n		uniform samplerCube envMap;\n	#else\n		uniform sampler2D envMap;\n	#endif\n#endif", envmap_pars_fragment: "#ifdef USE_ENVMAP\n	uniform float reflectivity;\n	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )\n		#define ENV_WORLDPOS\n	#endif\n	#ifdef ENV_WORLDPOS\n		varying vec3 vWorldPosition;\n		uniform float refractionRatio;\n	#else\n		varying vec3 vReflect;\n	#endif\n#endif", envmap_pars_vertex: "#ifdef USE_ENVMAP\n	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )\n		#define ENV_WORLDPOS\n	#endif\n	#ifdef ENV_WORLDPOS\n		\n		varying vec3 vWorldPosition;\n	#else\n		varying vec3 vReflect;\n		uniform float refractionRatio;\n	#endif\n#endif", envmap_physical_pars_fragment: "#ifdef USE_ENVMAP\n	vec3 getIBLIrradiance( const in vec3 normal ) {\n		#ifdef ENVMAP_TYPE_CUBE_UV\n			vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );\n			vec4 envMapColor = textureCubeUV( envMap, envMapRotation * worldNormal, 1.0 );\n			return PI * envMapColor.rgb * envMapIntensity;\n		#else\n			return vec3( 0.0 );\n		#endif\n	}\n	vec3 getIBLRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {\n		#ifdef ENVMAP_TYPE_CUBE_UV\n			vec3 reflectVec = reflect( - viewDir, normal );\n			reflectVec = normalize( mix( reflectVec, normal, pow4( roughness ) ) );\n			reflectVec = inverseTransformDirection( reflectVec, viewMatrix );\n			vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );\n			return envMapColor.rgb * envMapIntensity;\n		#else\n			return vec3( 0.0 );\n		#endif\n	}\n	#ifdef USE_ANISOTROPY\n		vec3 getIBLAnisotropyRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness, const in vec3 bitangent, const in float anisotropy ) {\n			#ifdef ENVMAP_TYPE_CUBE_UV\n				vec3 bentNormal = cross( bitangent, viewDir );\n				bentNormal = normalize( cross( bentNormal, bitangent ) );\n				bentNormal = normalize( mix( bentNormal, normal, pow2( pow2( 1.0 - anisotropy * ( 1.0 - roughness ) ) ) ) );\n				return getIBLRadiance( viewDir, bentNormal, roughness );\n			#else\n				return vec3( 0.0 );\n			#endif\n		}\n	#endif\n#endif", envmap_vertex: "#ifdef USE_ENVMAP\n	#ifdef ENV_WORLDPOS\n		vWorldPosition = worldPosition.xyz;\n	#else\n		vec3 cameraToVertex;\n		if ( isOrthographic ) {\n			cameraToVertex = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );\n		} else {\n			cameraToVertex = normalize( worldPosition.xyz - cameraPosition );\n		}\n		vec3 worldNormal = inverseTransformDirection( transformedNormal, viewMatrix );\n		#ifdef ENVMAP_MODE_REFLECTION\n			vReflect = reflect( cameraToVertex, worldNormal );\n		#else\n			vReflect = refract( cameraToVertex, worldNormal, refractionRatio );\n		#endif\n	#endif\n#endif", fog_vertex: "#ifdef USE_FOG\n	vFogDepth = - mvPosition.z;\n#endif", fog_pars_vertex: "#ifdef USE_FOG\n	varying float vFogDepth;\n#endif", fog_fragment: "#ifdef USE_FOG\n	#ifdef FOG_EXP2\n		float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );\n	#else\n		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );\n	#endif\n	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );\n#endif", fog_pars_fragment: "#ifdef USE_FOG\n	uniform vec3 fogColor;\n	varying float vFogDepth;\n	#ifdef FOG_EXP2\n		uniform float fogDensity;\n	#else\n		uniform float fogNear;\n		uniform float fogFar;\n	#endif\n#endif", gradientmap_pars_fragment: "#ifdef USE_GRADIENTMAP\n	uniform sampler2D gradientMap;\n#endif\nvec3 getGradientIrradiance( vec3 normal, vec3 lightDirection ) {\n	float dotNL = dot( normal, lightDirection );\n	vec2 coord = vec2( dotNL * 0.5 + 0.5, 0.0 );\n	#ifdef USE_GRADIENTMAP\n		return vec3( texture2D( gradientMap, coord ).r );\n	#else\n		vec2 fw = fwidth( coord ) * 0.5;\n		return mix( vec3( 0.7 ), vec3( 1.0 ), smoothstep( 0.7 - fw.x, 0.7 + fw.x, coord.x ) );\n	#endif\n}", lightmap_pars_fragment: "#ifdef USE_LIGHTMAP\n	uniform sampler2D lightMap;\n	uniform float lightMapIntensity;\n#endif", lights_lambert_fragment: "LambertMaterial material;\nmaterial.diffuseColor = diffuseColor.rgb;\nmaterial.specularStrength = specularStrength;", lights_lambert_pars_fragment: "varying vec3 vViewPosition;\nstruct LambertMaterial {\n	vec3 diffuseColor;\n	float specularStrength;\n};\nvoid RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {\n	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );\n	vec3 irradiance = dotNL * directLight.color;\n	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );\n}\nvoid RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {\n	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );\n}\n#define RE_Direct				RE_Direct_Lambert\n#define RE_IndirectDiffuse		RE_IndirectDiffuse_Lambert", lights_pars_begin: "uniform bool receiveShadow;\nuniform vec3 ambientLightColor;\n#if defined( USE_LIGHT_PROBES )\n	uniform vec3 lightProbe[ 9 ];\n#endif\nvec3 shGetIrradianceAt( in vec3 normal, in vec3 shCoefficients[ 9 ] ) {\n	float x = normal.x, y = normal.y, z = normal.z;\n	vec3 result = shCoefficients[ 0 ] * 0.886227;\n	result += shCoefficients[ 1 ] * 2.0 * 0.511664 * y;\n	result += shCoefficients[ 2 ] * 2.0 * 0.511664 * z;\n	result += shCoefficients[ 3 ] * 2.0 * 0.511664 * x;\n	result += shCoefficients[ 4 ] * 2.0 * 0.429043 * x * y;\n	result += shCoefficients[ 5 ] * 2.0 * 0.429043 * y * z;\n	result += shCoefficients[ 6 ] * ( 0.743125 * z * z - 0.247708 );\n	result += shCoefficients[ 7 ] * 2.0 * 0.429043 * x * z;\n	result += shCoefficients[ 8 ] * 0.429043 * ( x * x - y * y );\n	return result;\n}\nvec3 getLightProbeIrradiance( const in vec3 lightProbe[ 9 ], const in vec3 normal ) {\n	vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );\n	vec3 irradiance = shGetIrradianceAt( worldNormal, lightProbe );\n	return irradiance;\n}\nvec3 getAmbientLightIrradiance( const in vec3 ambientLightColor ) {\n	vec3 irradiance = ambientLightColor;\n	return irradiance;\n}\nfloat getDistanceAttenuation( const in float lightDistance, const in float cutoffDistance, const in float decayExponent ) {\n	float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );\n	if ( cutoffDistance > 0.0 ) {\n		distanceFalloff *= pow2( saturate( 1.0 - pow4( lightDistance / cutoffDistance ) ) );\n	}\n	return distanceFalloff;\n}\nfloat getSpotAttenuation( const in float coneCosine, const in float penumbraCosine, const in float angleCosine ) {\n	return smoothstep( coneCosine, penumbraCosine, angleCosine );\n}\n#if NUM_DIR_LIGHTS > 0\n	struct DirectionalLight {\n		vec3 direction;\n		vec3 color;\n	};\n	uniform DirectionalLight directionalLights[ NUM_DIR_LIGHTS ];\n	void getDirectionalLightInfo( const in DirectionalLight directionalLight, out IncidentLight light ) {\n		light.color = directionalLight.color;\n		light.direction = directionalLight.direction;\n		light.visible = true;\n	}\n#endif\n#if NUM_POINT_LIGHTS > 0\n	struct PointLight {\n		vec3 position;\n		vec3 color;\n		float distance;\n		float decay;\n	};\n	uniform PointLight pointLights[ NUM_POINT_LIGHTS ];\n	void getPointLightInfo( const in PointLight pointLight, const in vec3 geometryPosition, out IncidentLight light ) {\n		vec3 lVector = pointLight.position - geometryPosition;\n		light.direction = normalize( lVector );\n		float lightDistance = length( lVector );\n		light.color = pointLight.color;\n		light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );\n		light.visible = ( light.color != vec3( 0.0 ) );\n	}\n#endif\n#if NUM_SPOT_LIGHTS > 0\n	struct SpotLight {\n		vec3 position;\n		vec3 direction;\n		vec3 color;\n		float distance;\n		float decay;\n		float coneCos;\n		float penumbraCos;\n	};\n	uniform SpotLight spotLights[ NUM_SPOT_LIGHTS ];\n	void getSpotLightInfo( const in SpotLight spotLight, const in vec3 geometryPosition, out IncidentLight light ) {\n		vec3 lVector = spotLight.position - geometryPosition;\n		light.direction = normalize( lVector );\n		float angleCos = dot( light.direction, spotLight.direction );\n		float spotAttenuation = getSpotAttenuation( spotLight.coneCos, spotLight.penumbraCos, angleCos );\n		if ( spotAttenuation > 0.0 ) {\n			float lightDistance = length( lVector );\n			light.color = spotLight.color * spotAttenuation;\n			light.color *= getDistanceAttenuation( lightDistance, spotLight.distance, spotLight.decay );\n			light.visible = ( light.color != vec3( 0.0 ) );\n		} else {\n			light.color = vec3( 0.0 );\n			light.visible = false;\n		}\n	}\n#endif\n#if NUM_RECT_AREA_LIGHTS > 0\n	struct RectAreaLight {\n		vec3 color;\n		vec3 position;\n		vec3 halfWidth;\n		vec3 halfHeight;\n	};\n	uniform sampler2D ltc_1;	uniform sampler2D ltc_2;\n	uniform RectAreaLight rectAreaLights[ NUM_RECT_AREA_LIGHTS ];\n#endif\n#if NUM_HEMI_LIGHTS > 0\n	struct HemisphereLight {\n		vec3 direction;\n		vec3 skyColor;\n		vec3 groundColor;\n	};\n	uniform HemisphereLight hemisphereLights[ NUM_HEMI_LIGHTS ];\n	vec3 getHemisphereLightIrradiance( const in HemisphereLight hemiLight, const in vec3 normal ) {\n		float dotNL = dot( normal, hemiLight.direction );\n		float hemiDiffuseWeight = 0.5 * dotNL + 0.5;\n		vec3 irradiance = mix( hemiLight.groundColor, hemiLight.skyColor, hemiDiffuseWeight );\n		return irradiance;\n	}\n#endif", lights_toon_fragment: "ToonMaterial material;\nmaterial.diffuseColor = diffuseColor.rgb;", lights_toon_pars_fragment: "varying vec3 vViewPosition;\nstruct ToonMaterial {\n	vec3 diffuseColor;\n};\nvoid RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {\n	vec3 irradiance = getGradientIrradiance( geometryNormal, directLight.direction ) * directLight.color;\n	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );\n}\nvoid RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {\n	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );\n}\n#define RE_Direct				RE_Direct_Toon\n#define RE_IndirectDiffuse		RE_IndirectDiffuse_Toon", lights_phong_fragment: "BlinnPhongMaterial material;\nmaterial.diffuseColor = diffuseColor.rgb;\nmaterial.specularColor = specular;\nmaterial.specularShininess = shininess;\nmaterial.specularStrength = specularStrength;", lights_phong_pars_fragment: "varying vec3 vViewPosition;\nstruct BlinnPhongMaterial {\n	vec3 diffuseColor;\n	vec3 specularColor;\n	float specularShininess;\n	float specularStrength;\n};\nvoid RE_Direct_BlinnPhong( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {\n	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );\n	vec3 irradiance = dotNL * directLight.color;\n	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );\n	reflectedLight.directSpecular += irradiance * BRDF_BlinnPhong( directLight.direction, geometryViewDir, geometryNormal, material.specularColor, material.specularShininess ) * material.specularStrength;\n}\nvoid RE_IndirectDiffuse_BlinnPhong( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {\n	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );\n}\n#define RE_Direct				RE_Direct_BlinnPhong\n#define RE_IndirectDiffuse		RE_IndirectDiffuse_BlinnPhong", lights_physical_fragment: "PhysicalMaterial material;\nmaterial.diffuseColor = diffuseColor.rgb;\nmaterial.diffuseContribution = diffuseColor.rgb * ( 1.0 - metalnessFactor );\nmaterial.metalness = metalnessFactor;\nvec3 dxy = max( abs( dFdx( nonPerturbedNormal ) ), abs( dFdy( nonPerturbedNormal ) ) );\nfloat geometryRoughness = max( max( dxy.x, dxy.y ), dxy.z );\nmaterial.roughness = max( roughnessFactor, 0.0525 );material.roughness += geometryRoughness;\nmaterial.roughness = min( material.roughness, 1.0 );\n#ifdef IOR\n	material.ior = ior;\n	#ifdef USE_SPECULAR\n		float specularIntensityFactor = specularIntensity;\n		vec3 specularColorFactor = specularColor;\n		#ifdef USE_SPECULAR_COLORMAP\n			specularColorFactor *= texture2D( specularColorMap, vSpecularColorMapUv ).rgb;\n		#endif\n		#ifdef USE_SPECULAR_INTENSITYMAP\n			specularIntensityFactor *= texture2D( specularIntensityMap, vSpecularIntensityMapUv ).a;\n		#endif\n		material.specularF90 = mix( specularIntensityFactor, 1.0, metalnessFactor );\n	#else\n		float specularIntensityFactor = 1.0;\n		vec3 specularColorFactor = vec3( 1.0 );\n		material.specularF90 = 1.0;\n	#endif\n	material.specularColor = min( pow2( ( material.ior - 1.0 ) / ( material.ior + 1.0 ) ) * specularColorFactor, vec3( 1.0 ) ) * specularIntensityFactor;\n	material.specularColorBlended = mix( material.specularColor, diffuseColor.rgb, metalnessFactor );\n#else\n	material.specularColor = vec3( 0.04 );\n	material.specularColorBlended = mix( material.specularColor, diffuseColor.rgb, metalnessFactor );\n	material.specularF90 = 1.0;\n#endif\n#ifdef USE_CLEARCOAT\n	material.clearcoat = clearcoat;\n	material.clearcoatRoughness = clearcoatRoughness;\n	material.clearcoatF0 = vec3( 0.04 );\n	material.clearcoatF90 = 1.0;\n	#ifdef USE_CLEARCOATMAP\n		material.clearcoat *= texture2D( clearcoatMap, vClearcoatMapUv ).x;\n	#endif\n	#ifdef USE_CLEARCOAT_ROUGHNESSMAP\n		material.clearcoatRoughness *= texture2D( clearcoatRoughnessMap, vClearcoatRoughnessMapUv ).y;\n	#endif\n	material.clearcoat = saturate( material.clearcoat );	material.clearcoatRoughness = max( material.clearcoatRoughness, 0.0525 );\n	material.clearcoatRoughness += geometryRoughness;\n	material.clearcoatRoughness = min( material.clearcoatRoughness, 1.0 );\n#endif\n#ifdef USE_DISPERSION\n	material.dispersion = dispersion;\n#endif\n#ifdef USE_IRIDESCENCE\n	material.iridescence = iridescence;\n	material.iridescenceIOR = iridescenceIOR;\n	#ifdef USE_IRIDESCENCEMAP\n		material.iridescence *= texture2D( iridescenceMap, vIridescenceMapUv ).r;\n	#endif\n	#ifdef USE_IRIDESCENCE_THICKNESSMAP\n		material.iridescenceThickness = (iridescenceThicknessMaximum - iridescenceThicknessMinimum) * texture2D( iridescenceThicknessMap, vIridescenceThicknessMapUv ).g + iridescenceThicknessMinimum;\n	#else\n		material.iridescenceThickness = iridescenceThicknessMaximum;\n	#endif\n#endif\n#ifdef USE_SHEEN\n	material.sheenColor = sheenColor;\n	#ifdef USE_SHEEN_COLORMAP\n		material.sheenColor *= texture2D( sheenColorMap, vSheenColorMapUv ).rgb;\n	#endif\n	material.sheenRoughness = clamp( sheenRoughness, 0.0001, 1.0 );\n	#ifdef USE_SHEEN_ROUGHNESSMAP\n		material.sheenRoughness *= texture2D( sheenRoughnessMap, vSheenRoughnessMapUv ).a;\n	#endif\n#endif\n#ifdef USE_ANISOTROPY\n	#ifdef USE_ANISOTROPYMAP\n		mat2 anisotropyMat = mat2( anisotropyVector.x, anisotropyVector.y, - anisotropyVector.y, anisotropyVector.x );\n		vec3 anisotropyPolar = texture2D( anisotropyMap, vAnisotropyMapUv ).rgb;\n		vec2 anisotropyV = anisotropyMat * normalize( 2.0 * anisotropyPolar.rg - vec2( 1.0 ) ) * anisotropyPolar.b;\n	#else\n		vec2 anisotropyV = anisotropyVector;\n	#endif\n	material.anisotropy = length( anisotropyV );\n	if( material.anisotropy == 0.0 ) {\n		anisotropyV = vec2( 1.0, 0.0 );\n	} else {\n		anisotropyV /= material.anisotropy;\n		material.anisotropy = saturate( material.anisotropy );\n	}\n	material.alphaT = mix( pow2( material.roughness ), 1.0, pow2( material.anisotropy ) );\n	material.anisotropyT = tbn[ 0 ] * anisotropyV.x + tbn[ 1 ] * anisotropyV.y;\n	material.anisotropyB = tbn[ 1 ] * anisotropyV.x - tbn[ 0 ] * anisotropyV.y;\n#endif", lights_physical_pars_fragment: "uniform sampler2D dfgLUT;\nstruct PhysicalMaterial {\n	vec3 diffuseColor;\n	vec3 diffuseContribution;\n	vec3 specularColor;\n	vec3 specularColorBlended;\n	float roughness;\n	float metalness;\n	float specularF90;\n	float dispersion;\n	#ifdef USE_CLEARCOAT\n		float clearcoat;\n		float clearcoatRoughness;\n		vec3 clearcoatF0;\n		float clearcoatF90;\n	#endif\n	#ifdef USE_IRIDESCENCE\n		float iridescence;\n		float iridescenceIOR;\n		float iridescenceThickness;\n		vec3 iridescenceFresnel;\n		vec3 iridescenceF0;\n		vec3 iridescenceFresnelDielectric;\n		vec3 iridescenceFresnelMetallic;\n	#endif\n	#ifdef USE_SHEEN\n		vec3 sheenColor;\n		float sheenRoughness;\n	#endif\n	#ifdef IOR\n		float ior;\n	#endif\n	#ifdef USE_TRANSMISSION\n		float transmission;\n		float transmissionAlpha;\n		float thickness;\n		float attenuationDistance;\n		vec3 attenuationColor;\n	#endif\n	#ifdef USE_ANISOTROPY\n		float anisotropy;\n		float alphaT;\n		vec3 anisotropyT;\n		vec3 anisotropyB;\n	#endif\n};\nvec3 clearcoatSpecularDirect = vec3( 0.0 );\nvec3 clearcoatSpecularIndirect = vec3( 0.0 );\nvec3 sheenSpecularDirect = vec3( 0.0 );\nvec3 sheenSpecularIndirect = vec3(0.0 );\nvec3 Schlick_to_F0( const in vec3 f, const in float f90, const in float dotVH ) {\n    float x = clamp( 1.0 - dotVH, 0.0, 1.0 );\n    float x2 = x * x;\n    float x5 = clamp( x * x2 * x2, 0.0, 0.9999 );\n    return ( f - vec3( f90 ) * x5 ) / ( 1.0 - x5 );\n}\nfloat V_GGX_SmithCorrelated( const in float alpha, const in float dotNL, const in float dotNV ) {\n	float a2 = pow2( alpha );\n	float gv = dotNL * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNV ) );\n	float gl = dotNV * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNL ) );\n	return 0.5 / max( gv + gl, EPSILON );\n}\nfloat D_GGX( const in float alpha, const in float dotNH ) {\n	float a2 = pow2( alpha );\n	float denom = pow2( dotNH ) * ( a2 - 1.0 ) + 1.0;\n	return RECIPROCAL_PI * a2 / pow2( denom );\n}\n#ifdef USE_ANISOTROPY\n	float V_GGX_SmithCorrelated_Anisotropic( const in float alphaT, const in float alphaB, const in float dotTV, const in float dotBV, const in float dotTL, const in float dotBL, const in float dotNV, const in float dotNL ) {\n		float gv = dotNL * length( vec3( alphaT * dotTV, alphaB * dotBV, dotNV ) );\n		float gl = dotNV * length( vec3( alphaT * dotTL, alphaB * dotBL, dotNL ) );\n		float v = 0.5 / ( gv + gl );\n		return v;\n	}\n	float D_GGX_Anisotropic( const in float alphaT, const in float alphaB, const in float dotNH, const in float dotTH, const in float dotBH ) {\n		float a2 = alphaT * alphaB;\n		highp vec3 v = vec3( alphaB * dotTH, alphaT * dotBH, a2 * dotNH );\n		highp float v2 = dot( v, v );\n		float w2 = a2 / v2;\n		return RECIPROCAL_PI * a2 * pow2 ( w2 );\n	}\n#endif\n#ifdef USE_CLEARCOAT\n	vec3 BRDF_GGX_Clearcoat( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material) {\n		vec3 f0 = material.clearcoatF0;\n		float f90 = material.clearcoatF90;\n		float roughness = material.clearcoatRoughness;\n		float alpha = pow2( roughness );\n		vec3 halfDir = normalize( lightDir + viewDir );\n		float dotNL = saturate( dot( normal, lightDir ) );\n		float dotNV = saturate( dot( normal, viewDir ) );\n		float dotNH = saturate( dot( normal, halfDir ) );\n		float dotVH = saturate( dot( viewDir, halfDir ) );\n		vec3 F = F_Schlick( f0, f90, dotVH );\n		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );\n		float D = D_GGX( alpha, dotNH );\n		return F * ( V * D );\n	}\n#endif\nvec3 BRDF_GGX( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material ) {\n	vec3 f0 = material.specularColorBlended;\n	float f90 = material.specularF90;\n	float roughness = material.roughness;\n	float alpha = pow2( roughness );\n	vec3 halfDir = normalize( lightDir + viewDir );\n	float dotNL = saturate( dot( normal, lightDir ) );\n	float dotNV = saturate( dot( normal, viewDir ) );\n	float dotNH = saturate( dot( normal, halfDir ) );\n	float dotVH = saturate( dot( viewDir, halfDir ) );\n	vec3 F = F_Schlick( f0, f90, dotVH );\n	#ifdef USE_IRIDESCENCE\n		F = mix( F, material.iridescenceFresnel, material.iridescence );\n	#endif\n	#ifdef USE_ANISOTROPY\n		float dotTL = dot( material.anisotropyT, lightDir );\n		float dotTV = dot( material.anisotropyT, viewDir );\n		float dotTH = dot( material.anisotropyT, halfDir );\n		float dotBL = dot( material.anisotropyB, lightDir );\n		float dotBV = dot( material.anisotropyB, viewDir );\n		float dotBH = dot( material.anisotropyB, halfDir );\n		float V = V_GGX_SmithCorrelated_Anisotropic( material.alphaT, alpha, dotTV, dotBV, dotTL, dotBL, dotNV, dotNL );\n		float D = D_GGX_Anisotropic( material.alphaT, alpha, dotNH, dotTH, dotBH );\n	#else\n		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );\n		float D = D_GGX( alpha, dotNH );\n	#endif\n	return F * ( V * D );\n}\nvec2 LTC_Uv( const in vec3 N, const in vec3 V, const in float roughness ) {\n	const float LUT_SIZE = 64.0;\n	const float LUT_SCALE = ( LUT_SIZE - 1.0 ) / LUT_SIZE;\n	const float LUT_BIAS = 0.5 / LUT_SIZE;\n	float dotNV = saturate( dot( N, V ) );\n	vec2 uv = vec2( roughness, sqrt( 1.0 - dotNV ) );\n	uv = uv * LUT_SCALE + LUT_BIAS;\n	return uv;\n}\nfloat LTC_ClippedSphereFormFactor( const in vec3 f ) {\n	float l = length( f );\n	return max( ( l * l + f.z ) / ( l + 1.0 ), 0.0 );\n}\nvec3 LTC_EdgeVectorFormFactor( const in vec3 v1, const in vec3 v2 ) {\n	float x = dot( v1, v2 );\n	float y = abs( x );\n	float a = 0.8543985 + ( 0.4965155 + 0.0145206 * y ) * y;\n	float b = 3.4175940 + ( 4.1616724 + y ) * y;\n	float v = a / b;\n	float theta_sintheta = ( x > 0.0 ) ? v : 0.5 * inversesqrt( max( 1.0 - x * x, 1e-7 ) ) - v;\n	return cross( v1, v2 ) * theta_sintheta;\n}\nvec3 LTC_Evaluate( const in vec3 N, const in vec3 V, const in vec3 P, const in mat3 mInv, const in vec3 rectCoords[ 4 ] ) {\n	vec3 v1 = rectCoords[ 1 ] - rectCoords[ 0 ];\n	vec3 v2 = rectCoords[ 3 ] - rectCoords[ 0 ];\n	vec3 lightNormal = cross( v1, v2 );\n	if( dot( lightNormal, P - rectCoords[ 0 ] ) < 0.0 ) return vec3( 0.0 );\n	vec3 T1, T2;\n	T1 = normalize( V - N * dot( V, N ) );\n	T2 = - cross( N, T1 );\n	mat3 mat = mInv * transpose( mat3( T1, T2, N ) );\n	vec3 coords[ 4 ];\n	coords[ 0 ] = mat * ( rectCoords[ 0 ] - P );\n	coords[ 1 ] = mat * ( rectCoords[ 1 ] - P );\n	coords[ 2 ] = mat * ( rectCoords[ 2 ] - P );\n	coords[ 3 ] = mat * ( rectCoords[ 3 ] - P );\n	coords[ 0 ] = normalize( coords[ 0 ] );\n	coords[ 1 ] = normalize( coords[ 1 ] );\n	coords[ 2 ] = normalize( coords[ 2 ] );\n	coords[ 3 ] = normalize( coords[ 3 ] );\n	vec3 vectorFormFactor = vec3( 0.0 );\n	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 0 ], coords[ 1 ] );\n	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 1 ], coords[ 2 ] );\n	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 2 ], coords[ 3 ] );\n	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 3 ], coords[ 0 ] );\n	float result = LTC_ClippedSphereFormFactor( vectorFormFactor );\n	return vec3( result );\n}\n#if defined( USE_SHEEN )\nfloat D_Charlie( float roughness, float dotNH ) {\n	float alpha = pow2( roughness );\n	float invAlpha = 1.0 / alpha;\n	float cos2h = dotNH * dotNH;\n	float sin2h = max( 1.0 - cos2h, 0.0078125 );\n	return ( 2.0 + invAlpha ) * pow( sin2h, invAlpha * 0.5 ) / ( 2.0 * PI );\n}\nfloat V_Neubelt( float dotNV, float dotNL ) {\n	return saturate( 1.0 / ( 4.0 * ( dotNL + dotNV - dotNL * dotNV ) ) );\n}\nvec3 BRDF_Sheen( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, vec3 sheenColor, const in float sheenRoughness ) {\n	vec3 halfDir = normalize( lightDir + viewDir );\n	float dotNL = saturate( dot( normal, lightDir ) );\n	float dotNV = saturate( dot( normal, viewDir ) );\n	float dotNH = saturate( dot( normal, halfDir ) );\n	float D = D_Charlie( sheenRoughness, dotNH );\n	float V = V_Neubelt( dotNV, dotNL );\n	return sheenColor * ( D * V );\n}\n#endif\nfloat IBLSheenBRDF( const in vec3 normal, const in vec3 viewDir, const in float roughness ) {\n	float dotNV = saturate( dot( normal, viewDir ) );\n	float r2 = roughness * roughness;\n	float rInv = 1.0 / ( roughness + 0.1 );\n	float a = -1.9362 + 1.0678 * roughness + 0.4573 * r2 - 0.8469 * rInv;\n	float b = -0.6014 + 0.5538 * roughness - 0.4670 * r2 - 0.1255 * rInv;\n	float DG = exp( a * dotNV + b );\n	return saturate( DG );\n}\nvec3 EnvironmentBRDF( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float roughness ) {\n	float dotNV = saturate( dot( normal, viewDir ) );\n	vec2 fab = texture2D( dfgLUT, vec2( roughness, dotNV ) ).rg;\n	return specularColor * fab.x + specularF90 * fab.y;\n}\n#ifdef USE_IRIDESCENCE\nvoid computeMultiscatteringIridescence( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float iridescence, const in vec3 iridescenceF0, const in float roughness, inout vec3 singleScatter, inout vec3 multiScatter ) {\n#else\nvoid computeMultiscattering( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float roughness, inout vec3 singleScatter, inout vec3 multiScatter ) {\n#endif\n	float dotNV = saturate( dot( normal, viewDir ) );\n	vec2 fab = texture2D( dfgLUT, vec2( roughness, dotNV ) ).rg;\n	#ifdef USE_IRIDESCENCE\n		vec3 Fr = mix( specularColor, iridescenceF0, iridescence );\n	#else\n		vec3 Fr = specularColor;\n	#endif\n	vec3 FssEss = Fr * fab.x + specularF90 * fab.y;\n	float Ess = fab.x + fab.y;\n	float Ems = 1.0 - Ess;\n	vec3 Favg = Fr + ( 1.0 - Fr ) * 0.047619;	vec3 Fms = FssEss * Favg / ( 1.0 - Ems * Favg );\n	singleScatter += FssEss;\n	multiScatter += Fms * Ems;\n}\nvec3 BRDF_GGX_Multiscatter( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material ) {\n	vec3 singleScatter = BRDF_GGX( lightDir, viewDir, normal, material );\n	float dotNL = saturate( dot( normal, lightDir ) );\n	float dotNV = saturate( dot( normal, viewDir ) );\n	vec2 dfgV = texture2D( dfgLUT, vec2( material.roughness, dotNV ) ).rg;\n	vec2 dfgL = texture2D( dfgLUT, vec2( material.roughness, dotNL ) ).rg;\n	vec3 FssEss_V = material.specularColorBlended * dfgV.x + material.specularF90 * dfgV.y;\n	vec3 FssEss_L = material.specularColorBlended * dfgL.x + material.specularF90 * dfgL.y;\n	float Ess_V = dfgV.x + dfgV.y;\n	float Ess_L = dfgL.x + dfgL.y;\n	float Ems_V = 1.0 - Ess_V;\n	float Ems_L = 1.0 - Ess_L;\n	vec3 Favg = material.specularColorBlended + ( 1.0 - material.specularColorBlended ) * 0.047619;\n	vec3 Fms = FssEss_V * FssEss_L * Favg / ( 1.0 - Ems_V * Ems_L * Favg + EPSILON );\n	float compensationFactor = Ems_V * Ems_L;\n	vec3 multiScatter = Fms * compensationFactor;\n	return singleScatter + multiScatter;\n}\n#if NUM_RECT_AREA_LIGHTS > 0\n	void RE_Direct_RectArea_Physical( const in RectAreaLight rectAreaLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {\n		vec3 normal = geometryNormal;\n		vec3 viewDir = geometryViewDir;\n		vec3 position = geometryPosition;\n		vec3 lightPos = rectAreaLight.position;\n		vec3 halfWidth = rectAreaLight.halfWidth;\n		vec3 halfHeight = rectAreaLight.halfHeight;\n		vec3 lightColor = rectAreaLight.color;\n		float roughness = material.roughness;\n		vec3 rectCoords[ 4 ];\n		rectCoords[ 0 ] = lightPos + halfWidth - halfHeight;		rectCoords[ 1 ] = lightPos - halfWidth - halfHeight;\n		rectCoords[ 2 ] = lightPos - halfWidth + halfHeight;\n		rectCoords[ 3 ] = lightPos + halfWidth + halfHeight;\n		vec2 uv = LTC_Uv( normal, viewDir, roughness );\n		vec4 t1 = texture2D( ltc_1, uv );\n		vec4 t2 = texture2D( ltc_2, uv );\n		mat3 mInv = mat3(\n			vec3( t1.x, 0, t1.y ),\n			vec3(    0, 1,    0 ),\n			vec3( t1.z, 0, t1.w )\n		);\n		vec3 fresnel = ( material.specularColorBlended * t2.x + ( vec3( 1.0 ) - material.specularColorBlended ) * t2.y );\n		reflectedLight.directSpecular += lightColor * fresnel * LTC_Evaluate( normal, viewDir, position, mInv, rectCoords );\n		reflectedLight.directDiffuse += lightColor * material.diffuseContribution * LTC_Evaluate( normal, viewDir, position, mat3( 1.0 ), rectCoords );\n	}\n#endif\nvoid RE_Direct_Physical( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {\n	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );\n	vec3 irradiance = dotNL * directLight.color;\n	#ifdef USE_CLEARCOAT\n		float dotNLcc = saturate( dot( geometryClearcoatNormal, directLight.direction ) );\n		vec3 ccIrradiance = dotNLcc * directLight.color;\n		clearcoatSpecularDirect += ccIrradiance * BRDF_GGX_Clearcoat( directLight.direction, geometryViewDir, geometryClearcoatNormal, material );\n	#endif\n	#ifdef USE_SHEEN\n \n 		sheenSpecularDirect += irradiance * BRDF_Sheen( directLight.direction, geometryViewDir, geometryNormal, material.sheenColor, material.sheenRoughness );\n \n 		float sheenAlbedoV = IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );\n 		float sheenAlbedoL = IBLSheenBRDF( geometryNormal, directLight.direction, material.sheenRoughness );\n \n 		float sheenEnergyComp = 1.0 - max3( material.sheenColor ) * max( sheenAlbedoV, sheenAlbedoL );\n \n 		irradiance *= sheenEnergyComp;\n \n 	#endif\n	reflectedLight.directSpecular += irradiance * BRDF_GGX_Multiscatter( directLight.direction, geometryViewDir, geometryNormal, material );\n	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseContribution );\n}\nvoid RE_IndirectDiffuse_Physical( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {\n	vec3 diffuse = irradiance * BRDF_Lambert( material.diffuseContribution );\n	#ifdef USE_SHEEN\n		float sheenAlbedo = IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );\n		float sheenEnergyComp = 1.0 - max3( material.sheenColor ) * sheenAlbedo;\n		diffuse *= sheenEnergyComp;\n	#endif\n	reflectedLight.indirectDiffuse += diffuse;\n}\nvoid RE_IndirectSpecular_Physical( const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {\n	#ifdef USE_CLEARCOAT\n		clearcoatSpecularIndirect += clearcoatRadiance * EnvironmentBRDF( geometryClearcoatNormal, geometryViewDir, material.clearcoatF0, material.clearcoatF90, material.clearcoatRoughness );\n	#endif\n	#ifdef USE_SHEEN\n		sheenSpecularIndirect += irradiance * material.sheenColor * IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness ) * RECIPROCAL_PI;\n 	#endif\n	vec3 singleScatteringDielectric = vec3( 0.0 );\n	vec3 multiScatteringDielectric = vec3( 0.0 );\n	vec3 singleScatteringMetallic = vec3( 0.0 );\n	vec3 multiScatteringMetallic = vec3( 0.0 );\n	#ifdef USE_IRIDESCENCE\n		computeMultiscatteringIridescence( geometryNormal, geometryViewDir, material.specularColor, material.specularF90, material.iridescence, material.iridescenceFresnelDielectric, material.roughness, singleScatteringDielectric, multiScatteringDielectric );\n		computeMultiscatteringIridescence( geometryNormal, geometryViewDir, material.diffuseColor, material.specularF90, material.iridescence, material.iridescenceFresnelMetallic, material.roughness, singleScatteringMetallic, multiScatteringMetallic );\n	#else\n		computeMultiscattering( geometryNormal, geometryViewDir, material.specularColor, material.specularF90, material.roughness, singleScatteringDielectric, multiScatteringDielectric );\n		computeMultiscattering( geometryNormal, geometryViewDir, material.diffuseColor, material.specularF90, material.roughness, singleScatteringMetallic, multiScatteringMetallic );\n	#endif\n	vec3 singleScattering = mix( singleScatteringDielectric, singleScatteringMetallic, material.metalness );\n	vec3 multiScattering = mix( multiScatteringDielectric, multiScatteringMetallic, material.metalness );\n	vec3 totalScatteringDielectric = singleScatteringDielectric + multiScatteringDielectric;\n	vec3 diffuse = material.diffuseContribution * ( 1.0 - totalScatteringDielectric );\n	vec3 cosineWeightedIrradiance = irradiance * RECIPROCAL_PI;\n	vec3 indirectSpecular = radiance * singleScattering;\n	indirectSpecular += multiScattering * cosineWeightedIrradiance;\n	vec3 indirectDiffuse = diffuse * cosineWeightedIrradiance;\n	#ifdef USE_SHEEN\n		float sheenAlbedo = IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );\n		float sheenEnergyComp = 1.0 - max3( material.sheenColor ) * sheenAlbedo;\n		indirectSpecular *= sheenEnergyComp;\n		indirectDiffuse *= sheenEnergyComp;\n	#endif\n	reflectedLight.indirectSpecular += indirectSpecular;\n	reflectedLight.indirectDiffuse += indirectDiffuse;\n}\n#define RE_Direct				RE_Direct_Physical\n#define RE_Direct_RectArea		RE_Direct_RectArea_Physical\n#define RE_IndirectDiffuse		RE_IndirectDiffuse_Physical\n#define RE_IndirectSpecular		RE_IndirectSpecular_Physical\nfloat computeSpecularOcclusion( const in float dotNV, const in float ambientOcclusion, const in float roughness ) {\n	return saturate( pow( dotNV + ambientOcclusion, exp2( - 16.0 * roughness - 1.0 ) ) - 1.0 + ambientOcclusion );\n}", lights_fragment_begin: "\nvec3 geometryPosition = - vViewPosition;\nvec3 geometryNormal = normal;\nvec3 geometryViewDir = ( isOrthographic ) ? vec3( 0, 0, 1 ) : normalize( vViewPosition );\nvec3 geometryClearcoatNormal = vec3( 0.0 );\n#ifdef USE_CLEARCOAT\n	geometryClearcoatNormal = clearcoatNormal;\n#endif\n#ifdef USE_IRIDESCENCE\n	float dotNVi = saturate( dot( normal, geometryViewDir ) );\n	if ( material.iridescenceThickness == 0.0 ) {\n		material.iridescence = 0.0;\n	} else {\n		material.iridescence = saturate( material.iridescence );\n	}\n	if ( material.iridescence > 0.0 ) {\n		material.iridescenceFresnelDielectric = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.specularColor );\n		material.iridescenceFresnelMetallic = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.diffuseColor );\n		material.iridescenceFresnel = mix( material.iridescenceFresnelDielectric, material.iridescenceFresnelMetallic, material.metalness );\n		material.iridescenceF0 = Schlick_to_F0( material.iridescenceFresnel, 1.0, dotNVi );\n	}\n#endif\nIncidentLight directLight;\n#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )\n	PointLight pointLight;\n	#if defined( USE_SHADOWMAP ) && NUM_POINT_LIGHT_SHADOWS > 0\n	PointLightShadow pointLightShadow;\n	#endif\n	#pragma unroll_loop_start\n	for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {\n		pointLight = pointLights[ i ];\n		getPointLightInfo( pointLight, geometryPosition, directLight );\n		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_POINT_LIGHT_SHADOWS ) && ( defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_BASIC ) )\n		pointLightShadow = pointLightShadows[ i ];\n		directLight.color *= ( directLight.visible && receiveShadow ) ? getPointShadow( pointShadowMap[ i ], pointLightShadow.shadowMapSize, pointLightShadow.shadowIntensity, pointLightShadow.shadowBias, pointLightShadow.shadowRadius, vPointShadowCoord[ i ], pointLightShadow.shadowCameraNear, pointLightShadow.shadowCameraFar ) : 1.0;\n		#endif\n		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );\n	}\n	#pragma unroll_loop_end\n#endif\n#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )\n	SpotLight spotLight;\n	vec4 spotColor;\n	vec3 spotLightCoord;\n	bool inSpotLightMap;\n	#if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0\n	SpotLightShadow spotLightShadow;\n	#endif\n	#pragma unroll_loop_start\n	for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {\n		spotLight = spotLights[ i ];\n		getSpotLightInfo( spotLight, geometryPosition, directLight );\n		#if ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )\n		#define SPOT_LIGHT_MAP_INDEX UNROLLED_LOOP_INDEX\n		#elif ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )\n		#define SPOT_LIGHT_MAP_INDEX NUM_SPOT_LIGHT_MAPS\n		#else\n		#define SPOT_LIGHT_MAP_INDEX ( UNROLLED_LOOP_INDEX - NUM_SPOT_LIGHT_SHADOWS + NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )\n		#endif\n		#if ( SPOT_LIGHT_MAP_INDEX < NUM_SPOT_LIGHT_MAPS )\n			spotLightCoord = vSpotLightCoord[ i ].xyz / vSpotLightCoord[ i ].w;\n			inSpotLightMap = all( lessThan( abs( spotLightCoord * 2. - 1. ), vec3( 1.0 ) ) );\n			spotColor = texture2D( spotLightMap[ SPOT_LIGHT_MAP_INDEX ], spotLightCoord.xy );\n			directLight.color = inSpotLightMap ? directLight.color * spotColor.rgb : directLight.color;\n		#endif\n		#undef SPOT_LIGHT_MAP_INDEX\n		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )\n		spotLightShadow = spotLightShadows[ i ];\n		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( spotShadowMap[ i ], spotLightShadow.shadowMapSize, spotLightShadow.shadowIntensity, spotLightShadow.shadowBias, spotLightShadow.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;\n		#endif\n		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );\n	}\n	#pragma unroll_loop_end\n#endif\n#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )\n	DirectionalLight directionalLight;\n	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0\n	DirectionalLightShadow directionalLightShadow;\n	#endif\n	#pragma unroll_loop_start\n	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {\n		directionalLight = directionalLights[ i ];\n		getDirectionalLightInfo( directionalLight, directLight );\n		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )\n		directionalLightShadow = directionalLightShadows[ i ];\n		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;\n		#endif\n		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );\n	}\n	#pragma unroll_loop_end\n#endif\n#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )\n	RectAreaLight rectAreaLight;\n	#pragma unroll_loop_start\n	for ( int i = 0; i < NUM_RECT_AREA_LIGHTS; i ++ ) {\n		rectAreaLight = rectAreaLights[ i ];\n		RE_Direct_RectArea( rectAreaLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );\n	}\n	#pragma unroll_loop_end\n#endif\n#if defined( RE_IndirectDiffuse )\n	vec3 iblIrradiance = vec3( 0.0 );\n	vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );\n	#if defined( USE_LIGHT_PROBES )\n		irradiance += getLightProbeIrradiance( lightProbe, geometryNormal );\n	#endif\n	#if ( NUM_HEMI_LIGHTS > 0 )\n		#pragma unroll_loop_start\n		for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {\n			irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );\n		}\n		#pragma unroll_loop_end\n	#endif\n#endif\n#if defined( RE_IndirectSpecular )\n	vec3 radiance = vec3( 0.0 );\n	vec3 clearcoatRadiance = vec3( 0.0 );\n#endif", lights_fragment_maps: "#if defined( RE_IndirectDiffuse )\n	#ifdef USE_LIGHTMAP\n		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );\n		vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;\n		irradiance += lightMapIrradiance;\n	#endif\n	#if defined( USE_ENVMAP ) && defined( STANDARD ) && defined( ENVMAP_TYPE_CUBE_UV )\n		iblIrradiance += getIBLIrradiance( geometryNormal );\n	#endif\n#endif\n#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )\n	#ifdef USE_ANISOTROPY\n		radiance += getIBLAnisotropyRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );\n	#else\n		radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );\n	#endif\n	#ifdef USE_CLEARCOAT\n		clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );\n	#endif\n#endif", lights_fragment_end: "#if defined( RE_IndirectDiffuse )\n	RE_IndirectDiffuse( irradiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );\n#endif\n#if defined( RE_IndirectSpecular )\n	RE_IndirectSpecular( radiance, iblIrradiance, clearcoatRadiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );\n#endif", logdepthbuf_fragment: "#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )\n	gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2( vFragDepth ) * logDepthBufFC * 0.5;\n#endif", logdepthbuf_pars_fragment: "#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )\n	uniform float logDepthBufFC;\n	varying float vFragDepth;\n	varying float vIsPerspective;\n#endif", logdepthbuf_pars_vertex: "#ifdef USE_LOGARITHMIC_DEPTH_BUFFER\n	varying float vFragDepth;\n	varying float vIsPerspective;\n#endif", logdepthbuf_vertex: "#ifdef USE_LOGARITHMIC_DEPTH_BUFFER\n	vFragDepth = 1.0 + gl_Position.w;\n	vIsPerspective = float( isPerspectiveMatrix( projectionMatrix ) );\n#endif", map_fragment: "#ifdef USE_MAP\n	vec4 sampledDiffuseColor = texture2D( map, vMapUv );\n	#ifdef DECODE_VIDEO_TEXTURE\n		sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );\n	#endif\n	diffuseColor *= sampledDiffuseColor;\n#endif", map_pars_fragment: "#ifdef USE_MAP\n	uniform sampler2D map;\n#endif", map_particle_fragment: "#if defined( USE_MAP ) || defined( USE_ALPHAMAP )\n	#if defined( USE_POINTS_UV )\n		vec2 uv = vUv;\n	#else\n		vec2 uv = ( uvTransform * vec3( gl_PointCoord.x, 1.0 - gl_PointCoord.y, 1 ) ).xy;\n	#endif\n#endif\n#ifdef USE_MAP\n	diffuseColor *= texture2D( map, uv );\n#endif\n#ifdef USE_ALPHAMAP\n	diffuseColor.a *= texture2D( alphaMap, uv ).g;\n#endif", map_particle_pars_fragment: "#if defined( USE_POINTS_UV )\n	varying vec2 vUv;\n#else\n	#if defined( USE_MAP ) || defined( USE_ALPHAMAP )\n		uniform mat3 uvTransform;\n	#endif\n#endif\n#ifdef USE_MAP\n	uniform sampler2D map;\n#endif\n#ifdef USE_ALPHAMAP\n	uniform sampler2D alphaMap;\n#endif", metalnessmap_fragment: "float metalnessFactor = metalness;\n#ifdef USE_METALNESSMAP\n	vec4 texelMetalness = texture2D( metalnessMap, vMetalnessMapUv );\n	metalnessFactor *= texelMetalness.b;\n#endif", metalnessmap_pars_fragment: "#ifdef USE_METALNESSMAP\n	uniform sampler2D metalnessMap;\n#endif", morphinstance_vertex: "#ifdef USE_INSTANCING_MORPH\n	float morphTargetInfluences[ MORPHTARGETS_COUNT ];\n	float morphTargetBaseInfluence = texelFetch( morphTexture, ivec2( 0, gl_InstanceID ), 0 ).r;\n	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {\n		morphTargetInfluences[i] =  texelFetch( morphTexture, ivec2( i + 1, gl_InstanceID ), 0 ).r;\n	}\n#endif", morphcolor_vertex: "#if defined( USE_MORPHCOLORS )\n	vColor *= morphTargetBaseInfluence;\n	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {\n		#if defined( USE_COLOR_ALPHA )\n			if ( morphTargetInfluences[ i ] != 0.0 ) vColor += getMorph( gl_VertexID, i, 2 ) * morphTargetInfluences[ i ];\n		#elif defined( USE_COLOR )\n			if ( morphTargetInfluences[ i ] != 0.0 ) vColor += getMorph( gl_VertexID, i, 2 ).rgb * morphTargetInfluences[ i ];\n		#endif\n	}\n#endif", morphnormal_vertex: "#ifdef USE_MORPHNORMALS\n	objectNormal *= morphTargetBaseInfluence;\n	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {\n		if ( morphTargetInfluences[ i ] != 0.0 ) objectNormal += getMorph( gl_VertexID, i, 1 ).xyz * morphTargetInfluences[ i ];\n	}\n#endif", morphtarget_pars_vertex: "#ifdef USE_MORPHTARGETS\n	#ifndef USE_INSTANCING_MORPH\n		uniform float morphTargetBaseInfluence;\n		uniform float morphTargetInfluences[ MORPHTARGETS_COUNT ];\n	#endif\n	uniform sampler2DArray morphTargetsTexture;\n	uniform ivec2 morphTargetsTextureSize;\n	vec4 getMorph( const in int vertexIndex, const in int morphTargetIndex, const in int offset ) {\n		int texelIndex = vertexIndex * MORPHTARGETS_TEXTURE_STRIDE + offset;\n		int y = texelIndex / morphTargetsTextureSize.x;\n		int x = texelIndex - y * morphTargetsTextureSize.x;\n		ivec3 morphUV = ivec3( x, y, morphTargetIndex );\n		return texelFetch( morphTargetsTexture, morphUV, 0 );\n	}\n#endif", morphtarget_vertex: "#ifdef USE_MORPHTARGETS\n	transformed *= morphTargetBaseInfluence;\n	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {\n		if ( morphTargetInfluences[ i ] != 0.0 ) transformed += getMorph( gl_VertexID, i, 0 ).xyz * morphTargetInfluences[ i ];\n	}\n#endif", normal_fragment_begin: "float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;\n#ifdef FLAT_SHADED\n	vec3 fdx = dFdx( vViewPosition );\n	vec3 fdy = dFdy( vViewPosition );\n	vec3 normal = normalize( cross( fdx, fdy ) );\n#else\n	vec3 normal = normalize( vNormal );\n	#ifdef DOUBLE_SIDED\n		normal *= faceDirection;\n	#endif\n#endif\n#if defined( USE_NORMALMAP_TANGENTSPACE ) || defined( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY )\n	#ifdef USE_TANGENT\n		mat3 tbn = mat3( normalize( vTangent ), normalize( vBitangent ), normal );\n	#else\n		mat3 tbn = getTangentFrame( - vViewPosition, normal,\n		#if defined( USE_NORMALMAP )\n			vNormalMapUv\n		#elif defined( USE_CLEARCOAT_NORMALMAP )\n			vClearcoatNormalMapUv\n		#else\n			vUv\n		#endif\n		);\n	#endif\n	#if defined( DOUBLE_SIDED ) && ! defined( FLAT_SHADED )\n		tbn[0] *= faceDirection;\n		tbn[1] *= faceDirection;\n	#endif\n#endif\n#ifdef USE_CLEARCOAT_NORMALMAP\n	#ifdef USE_TANGENT\n		mat3 tbn2 = mat3( normalize( vTangent ), normalize( vBitangent ), normal );\n	#else\n		mat3 tbn2 = getTangentFrame( - vViewPosition, normal, vClearcoatNormalMapUv );\n	#endif\n	#if defined( DOUBLE_SIDED ) && ! defined( FLAT_SHADED )\n		tbn2[0] *= faceDirection;\n		tbn2[1] *= faceDirection;\n	#endif\n#endif\nvec3 nonPerturbedNormal = normal;", normal_fragment_maps: "#ifdef USE_NORMALMAP_OBJECTSPACE\n	normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;\n	#ifdef FLIP_SIDED\n		normal = - normal;\n	#endif\n	#ifdef DOUBLE_SIDED\n		normal = normal * faceDirection;\n	#endif\n	normal = normalize( normalMatrix * normal );\n#elif defined( USE_NORMALMAP_TANGENTSPACE )\n	vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;\n	mapN.xy *= normalScale;\n	normal = normalize( tbn * mapN );\n#elif defined( USE_BUMPMAP )\n	normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );\n#endif", normal_pars_fragment: "#ifndef FLAT_SHADED\n	varying vec3 vNormal;\n	#ifdef USE_TANGENT\n		varying vec3 vTangent;\n		varying vec3 vBitangent;\n	#endif\n#endif", normal_pars_vertex: "#ifndef FLAT_SHADED\n	varying vec3 vNormal;\n	#ifdef USE_TANGENT\n		varying vec3 vTangent;\n		varying vec3 vBitangent;\n	#endif\n#endif", normal_vertex: "#ifndef FLAT_SHADED\n	vNormal = normalize( transformedNormal );\n	#ifdef USE_TANGENT\n		vTangent = normalize( transformedTangent );\n		vBitangent = normalize( cross( vNormal, vTangent ) * tangent.w );\n	#endif\n#endif", normalmap_pars_fragment: "#ifdef USE_NORMALMAP\n	uniform sampler2D normalMap;\n	uniform vec2 normalScale;\n#endif\n#ifdef USE_NORMALMAP_OBJECTSPACE\n	uniform mat3 normalMatrix;\n#endif\n#if ! defined ( USE_TANGENT ) && ( defined ( USE_NORMALMAP_TANGENTSPACE ) || defined ( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY ) )\n	mat3 getTangentFrame( vec3 eye_pos, vec3 surf_norm, vec2 uv ) {\n		vec3 q0 = dFdx( eye_pos.xyz );\n		vec3 q1 = dFdy( eye_pos.xyz );\n		vec2 st0 = dFdx( uv.st );\n		vec2 st1 = dFdy( uv.st );\n		vec3 N = surf_norm;\n		vec3 q1perp = cross( q1, N );\n		vec3 q0perp = cross( N, q0 );\n		vec3 T = q1perp * st0.x + q0perp * st1.x;\n		vec3 B = q1perp * st0.y + q0perp * st1.y;\n		float det = max( dot( T, T ), dot( B, B ) );\n		float scale = ( det == 0.0 ) ? 0.0 : inversesqrt( det );\n		return mat3( T * scale, B * scale, N );\n	}\n#endif", clearcoat_normal_fragment_begin: "#ifdef USE_CLEARCOAT\n	vec3 clearcoatNormal = nonPerturbedNormal;\n#endif", clearcoat_normal_fragment_maps: "#ifdef USE_CLEARCOAT_NORMALMAP\n	vec3 clearcoatMapN = texture2D( clearcoatNormalMap, vClearcoatNormalMapUv ).xyz * 2.0 - 1.0;\n	clearcoatMapN.xy *= clearcoatNormalScale;\n	clearcoatNormal = normalize( tbn2 * clearcoatMapN );\n#endif", clearcoat_pars_fragment: "#ifdef USE_CLEARCOATMAP\n	uniform sampler2D clearcoatMap;\n#endif\n#ifdef USE_CLEARCOAT_NORMALMAP\n	uniform sampler2D clearcoatNormalMap;\n	uniform vec2 clearcoatNormalScale;\n#endif\n#ifdef USE_CLEARCOAT_ROUGHNESSMAP\n	uniform sampler2D clearcoatRoughnessMap;\n#endif", iridescence_pars_fragment: "#ifdef USE_IRIDESCENCEMAP\n	uniform sampler2D iridescenceMap;\n#endif\n#ifdef USE_IRIDESCENCE_THICKNESSMAP\n	uniform sampler2D iridescenceThicknessMap;\n#endif", opaque_fragment: "#ifdef OPAQUE\ndiffuseColor.a = 1.0;\n#endif\n#ifdef USE_TRANSMISSION\ndiffuseColor.a *= material.transmissionAlpha;\n#endif\ngl_FragColor = vec4( outgoingLight, diffuseColor.a );", packing: "vec3 packNormalToRGB( const in vec3 normal ) {\n	return normalize( normal ) * 0.5 + 0.5;\n}\nvec3 unpackRGBToNormal( const in vec3 rgb ) {\n	return 2.0 * rgb.xyz - 1.0;\n}\nconst float PackUpscale = 256. / 255.;const float UnpackDownscale = 255. / 256.;const float ShiftRight8 = 1. / 256.;\nconst float Inv255 = 1. / 255.;\nconst vec4 PackFactors = vec4( 1.0, 256.0, 256.0 * 256.0, 256.0 * 256.0 * 256.0 );\nconst vec2 UnpackFactors2 = vec2( UnpackDownscale, 1.0 / PackFactors.g );\nconst vec3 UnpackFactors3 = vec3( UnpackDownscale / PackFactors.rg, 1.0 / PackFactors.b );\nconst vec4 UnpackFactors4 = vec4( UnpackDownscale / PackFactors.rgb, 1.0 / PackFactors.a );\nvec4 packDepthToRGBA( const in float v ) {\n	if( v <= 0.0 )\n		return vec4( 0., 0., 0., 0. );\n	if( v >= 1.0 )\n		return vec4( 1., 1., 1., 1. );\n	float vuf;\n	float af = modf( v * PackFactors.a, vuf );\n	float bf = modf( vuf * ShiftRight8, vuf );\n	float gf = modf( vuf * ShiftRight8, vuf );\n	return vec4( vuf * Inv255, gf * PackUpscale, bf * PackUpscale, af );\n}\nvec3 packDepthToRGB( const in float v ) {\n	if( v <= 0.0 )\n		return vec3( 0., 0., 0. );\n	if( v >= 1.0 )\n		return vec3( 1., 1., 1. );\n	float vuf;\n	float bf = modf( v * PackFactors.b, vuf );\n	float gf = modf( vuf * ShiftRight8, vuf );\n	return vec3( vuf * Inv255, gf * PackUpscale, bf );\n}\nvec2 packDepthToRG( const in float v ) {\n	if( v <= 0.0 )\n		return vec2( 0., 0. );\n	if( v >= 1.0 )\n		return vec2( 1., 1. );\n	float vuf;\n	float gf = modf( v * 256., vuf );\n	return vec2( vuf * Inv255, gf );\n}\nfloat unpackRGBAToDepth( const in vec4 v ) {\n	return dot( v, UnpackFactors4 );\n}\nfloat unpackRGBToDepth( const in vec3 v ) {\n	return dot( v, UnpackFactors3 );\n}\nfloat unpackRGToDepth( const in vec2 v ) {\n	return v.r * UnpackFactors2.r + v.g * UnpackFactors2.g;\n}\nvec4 pack2HalfToRGBA( const in vec2 v ) {\n	vec4 r = vec4( v.x, fract( v.x * 255.0 ), v.y, fract( v.y * 255.0 ) );\n	return vec4( r.x - r.y / 255.0, r.y, r.z - r.w / 255.0, r.w );\n}\nvec2 unpackRGBATo2Half( const in vec4 v ) {\n	return vec2( v.x + ( v.y / 255.0 ), v.z + ( v.w / 255.0 ) );\n}\nfloat viewZToOrthographicDepth( const in float viewZ, const in float near, const in float far ) {\n	return ( viewZ + near ) / ( near - far );\n}\nfloat orthographicDepthToViewZ( const in float depth, const in float near, const in float far ) {\n	return depth * ( near - far ) - near;\n}\nfloat viewZToPerspectiveDepth( const in float viewZ, const in float near, const in float far ) {\n	return ( ( near + viewZ ) * far ) / ( ( far - near ) * viewZ );\n}\nfloat perspectiveDepthToViewZ( const in float depth, const in float near, const in float far ) {\n	return ( near * far ) / ( ( far - near ) * depth - far );\n}", premultiplied_alpha_fragment: "#ifdef PREMULTIPLIED_ALPHA\n	gl_FragColor.rgb *= gl_FragColor.a;\n#endif", project_vertex: "vec4 mvPosition = vec4( transformed, 1.0 );\n#ifdef USE_BATCHING\n	mvPosition = batchingMatrix * mvPosition;\n#endif\n#ifdef USE_INSTANCING\n	mvPosition = instanceMatrix * mvPosition;\n#endif\nmvPosition = modelViewMatrix * mvPosition;\ngl_Position = projectionMatrix * mvPosition;", dithering_fragment: "#ifdef DITHERING\n	gl_FragColor.rgb = dithering( gl_FragColor.rgb );\n#endif", dithering_pars_fragment: "#ifdef DITHERING\n	vec3 dithering( vec3 color ) {\n		float grid_position = rand( gl_FragCoord.xy );\n		vec3 dither_shift_RGB = vec3( 0.25 / 255.0, -0.25 / 255.0, 0.25 / 255.0 );\n		dither_shift_RGB = mix( 2.0 * dither_shift_RGB, -2.0 * dither_shift_RGB, grid_position );\n		return color + dither_shift_RGB;\n	}\n#endif", roughnessmap_fragment: "float roughnessFactor = roughness;\n#ifdef USE_ROUGHNESSMAP\n	vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );\n	roughnessFactor *= texelRoughness.g;\n#endif", roughnessmap_pars_fragment: "#ifdef USE_ROUGHNESSMAP\n	uniform sampler2D roughnessMap;\n#endif", shadowmap_pars_fragment: "#if NUM_SPOT_LIGHT_COORDS > 0\n	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];\n#endif\n#if NUM_SPOT_LIGHT_MAPS > 0\n	uniform sampler2D spotLightMap[ NUM_SPOT_LIGHT_MAPS ];\n#endif\n#ifdef USE_SHADOWMAP\n	#if NUM_DIR_LIGHT_SHADOWS > 0\n		#if defined( SHADOWMAP_TYPE_PCF )\n			uniform sampler2DShadow directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];\n		#else\n			uniform sampler2D directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];\n		#endif\n		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];\n		struct DirectionalLightShadow {\n			float shadowIntensity;\n			float shadowBias;\n			float shadowNormalBias;\n			float shadowRadius;\n			vec2 shadowMapSize;\n		};\n		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];\n	#endif\n	#if NUM_SPOT_LIGHT_SHADOWS > 0\n		#if defined( SHADOWMAP_TYPE_PCF )\n			uniform sampler2DShadow spotShadowMap[ NUM_SPOT_LIGHT_SHADOWS ];\n		#else\n			uniform sampler2D spotShadowMap[ NUM_SPOT_LIGHT_SHADOWS ];\n		#endif\n		struct SpotLightShadow {\n			float shadowIntensity;\n			float shadowBias;\n			float shadowNormalBias;\n			float shadowRadius;\n			vec2 shadowMapSize;\n		};\n		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];\n	#endif\n	#if NUM_POINT_LIGHT_SHADOWS > 0\n		#if defined( SHADOWMAP_TYPE_PCF )\n			uniform samplerCubeShadow pointShadowMap[ NUM_POINT_LIGHT_SHADOWS ];\n		#elif defined( SHADOWMAP_TYPE_BASIC )\n			uniform samplerCube pointShadowMap[ NUM_POINT_LIGHT_SHADOWS ];\n		#endif\n		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];\n		struct PointLightShadow {\n			float shadowIntensity;\n			float shadowBias;\n			float shadowNormalBias;\n			float shadowRadius;\n			vec2 shadowMapSize;\n			float shadowCameraNear;\n			float shadowCameraFar;\n		};\n		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];\n	#endif\n	#if defined( SHADOWMAP_TYPE_PCF )\n		float interleavedGradientNoise( vec2 position ) {\n			return fract( 52.9829189 * fract( dot( position, vec2( 0.06711056, 0.00583715 ) ) ) );\n		}\n		vec2 vogelDiskSample( int sampleIndex, int samplesCount, float phi ) {\n			const float goldenAngle = 2.399963229728653;\n			float r = sqrt( ( float( sampleIndex ) + 0.5 ) / float( samplesCount ) );\n			float theta = float( sampleIndex ) * goldenAngle + phi;\n			return vec2( cos( theta ), sin( theta ) ) * r;\n		}\n	#endif\n	#if defined( SHADOWMAP_TYPE_PCF )\n		float getShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {\n			float shadow = 1.0;\n			shadowCoord.xyz /= shadowCoord.w;\n			shadowCoord.z += shadowBias;\n			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;\n			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;\n			if ( frustumTest ) {\n				vec2 texelSize = vec2( 1.0 ) / shadowMapSize;\n				float radius = shadowRadius * texelSize.x;\n				float phi = interleavedGradientNoise( gl_FragCoord.xy ) * 6.28318530718;\n				shadow = (\n					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 0, 5, phi ) * radius, shadowCoord.z ) ) +\n					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 1, 5, phi ) * radius, shadowCoord.z ) ) +\n					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 2, 5, phi ) * radius, shadowCoord.z ) ) +\n					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 3, 5, phi ) * radius, shadowCoord.z ) ) +\n					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 4, 5, phi ) * radius, shadowCoord.z ) )\n				) * 0.2;\n			}\n			return mix( 1.0, shadow, shadowIntensity );\n		}\n	#elif defined( SHADOWMAP_TYPE_VSM )\n		float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {\n			float shadow = 1.0;\n			shadowCoord.xyz /= shadowCoord.w;\n			shadowCoord.z += shadowBias;\n			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;\n			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;\n			if ( frustumTest ) {\n				vec2 distribution = texture2D( shadowMap, shadowCoord.xy ).rg;\n				float mean = distribution.x;\n				float variance = distribution.y * distribution.y;\n				#ifdef USE_REVERSED_DEPTH_BUFFER\n					float hard_shadow = step( mean, shadowCoord.z );\n				#else\n					float hard_shadow = step( shadowCoord.z, mean );\n				#endif\n				if ( hard_shadow == 1.0 ) {\n					shadow = 1.0;\n				} else {\n					variance = max( variance, 0.0000001 );\n					float d = shadowCoord.z - mean;\n					float p_max = variance / ( variance + d * d );\n					p_max = clamp( ( p_max - 0.3 ) / 0.65, 0.0, 1.0 );\n					shadow = max( hard_shadow, p_max );\n				}\n			}\n			return mix( 1.0, shadow, shadowIntensity );\n		}\n	#else\n		float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {\n			float shadow = 1.0;\n			shadowCoord.xyz /= shadowCoord.w;\n			shadowCoord.z += shadowBias;\n			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;\n			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;\n			if ( frustumTest ) {\n				float depth = texture2D( shadowMap, shadowCoord.xy ).r;\n				#ifdef USE_REVERSED_DEPTH_BUFFER\n					shadow = step( depth, shadowCoord.z );\n				#else\n					shadow = step( shadowCoord.z, depth );\n				#endif\n			}\n			return mix( 1.0, shadow, shadowIntensity );\n		}\n	#endif\n	#if NUM_POINT_LIGHT_SHADOWS > 0\n	#if defined( SHADOWMAP_TYPE_PCF )\n	float getPointShadow( samplerCubeShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float shadowCameraNear, float shadowCameraFar ) {\n		float shadow = 1.0;\n		vec3 lightToPosition = shadowCoord.xyz;\n		vec3 bd3D = normalize( lightToPosition );\n		vec3 absVec = abs( lightToPosition );\n		float viewSpaceZ = max( max( absVec.x, absVec.y ), absVec.z );\n		if ( viewSpaceZ - shadowCameraFar <= 0.0 && viewSpaceZ - shadowCameraNear >= 0.0 ) {\n			float dp = ( shadowCameraFar * ( viewSpaceZ - shadowCameraNear ) ) / ( viewSpaceZ * ( shadowCameraFar - shadowCameraNear ) );\n			dp += shadowBias;\n			float texelSize = shadowRadius / shadowMapSize.x;\n			vec3 absDir = abs( bd3D );\n			vec3 tangent = absDir.x > absDir.z ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 );\n			tangent = normalize( cross( bd3D, tangent ) );\n			vec3 bitangent = cross( bd3D, tangent );\n			float phi = interleavedGradientNoise( gl_FragCoord.xy ) * 6.28318530718;\n			shadow = (\n				texture( shadowMap, vec4( bd3D + ( tangent * vogelDiskSample( 0, 5, phi ).x + bitangent * vogelDiskSample( 0, 5, phi ).y ) * texelSize, dp ) ) +\n				texture( shadowMap, vec4( bd3D + ( tangent * vogelDiskSample( 1, 5, phi ).x + bitangent * vogelDiskSample( 1, 5, phi ).y ) * texelSize, dp ) ) +\n				texture( shadowMap, vec4( bd3D + ( tangent * vogelDiskSample( 2, 5, phi ).x + bitangent * vogelDiskSample( 2, 5, phi ).y ) * texelSize, dp ) ) +\n				texture( shadowMap, vec4( bd3D + ( tangent * vogelDiskSample( 3, 5, phi ).x + bitangent * vogelDiskSample( 3, 5, phi ).y ) * texelSize, dp ) ) +\n				texture( shadowMap, vec4( bd3D + ( tangent * vogelDiskSample( 4, 5, phi ).x + bitangent * vogelDiskSample( 4, 5, phi ).y ) * texelSize, dp ) )\n			) * 0.2;\n		}\n		return mix( 1.0, shadow, shadowIntensity );\n	}\n	#elif defined( SHADOWMAP_TYPE_BASIC )\n	float getPointShadow( samplerCube shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float shadowCameraNear, float shadowCameraFar ) {\n		float shadow = 1.0;\n		vec3 lightToPosition = shadowCoord.xyz;\n		vec3 bd3D = normalize( lightToPosition );\n		vec3 absVec = abs( lightToPosition );\n		float viewSpaceZ = max( max( absVec.x, absVec.y ), absVec.z );\n		if ( viewSpaceZ - shadowCameraFar <= 0.0 && viewSpaceZ - shadowCameraNear >= 0.0 ) {\n			float dp = ( shadowCameraFar * ( viewSpaceZ - shadowCameraNear ) ) / ( viewSpaceZ * ( shadowCameraFar - shadowCameraNear ) );\n			dp += shadowBias;\n			float depth = textureCube( shadowMap, bd3D ).r;\n			#ifdef USE_REVERSED_DEPTH_BUFFER\n				shadow = step( depth, dp );\n			#else\n				shadow = step( dp, depth );\n			#endif\n		}\n		return mix( 1.0, shadow, shadowIntensity );\n	}\n	#endif\n	#endif\n#endif", shadowmap_pars_vertex: "#if NUM_SPOT_LIGHT_COORDS > 0\n	uniform mat4 spotLightMatrix[ NUM_SPOT_LIGHT_COORDS ];\n	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];\n#endif\n#ifdef USE_SHADOWMAP\n	#if NUM_DIR_LIGHT_SHADOWS > 0\n		uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];\n		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];\n		struct DirectionalLightShadow {\n			float shadowIntensity;\n			float shadowBias;\n			float shadowNormalBias;\n			float shadowRadius;\n			vec2 shadowMapSize;\n		};\n		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];\n	#endif\n	#if NUM_SPOT_LIGHT_SHADOWS > 0\n		struct SpotLightShadow {\n			float shadowIntensity;\n			float shadowBias;\n			float shadowNormalBias;\n			float shadowRadius;\n			vec2 shadowMapSize;\n		};\n		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];\n	#endif\n	#if NUM_POINT_LIGHT_SHADOWS > 0\n		uniform mat4 pointShadowMatrix[ NUM_POINT_LIGHT_SHADOWS ];\n		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];\n		struct PointLightShadow {\n			float shadowIntensity;\n			float shadowBias;\n			float shadowNormalBias;\n			float shadowRadius;\n			vec2 shadowMapSize;\n			float shadowCameraNear;\n			float shadowCameraFar;\n		};\n		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];\n	#endif\n#endif", shadowmap_vertex: "#if ( defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 || NUM_POINT_LIGHT_SHADOWS > 0 ) ) || ( NUM_SPOT_LIGHT_COORDS > 0 )\n	vec3 shadowWorldNormal = inverseTransformDirection( transformedNormal, viewMatrix );\n	vec4 shadowWorldPosition;\n#endif\n#if defined( USE_SHADOWMAP )\n	#if NUM_DIR_LIGHT_SHADOWS > 0\n		#pragma unroll_loop_start\n		for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {\n			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 );\n			vDirectionalShadowCoord[ i ] = directionalShadowMatrix[ i ] * shadowWorldPosition;\n		}\n		#pragma unroll_loop_end\n	#endif\n	#if NUM_POINT_LIGHT_SHADOWS > 0\n		#pragma unroll_loop_start\n		for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {\n			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * pointLightShadows[ i ].shadowNormalBias, 0 );\n			vPointShadowCoord[ i ] = pointShadowMatrix[ i ] * shadowWorldPosition;\n		}\n		#pragma unroll_loop_end\n	#endif\n#endif\n#if NUM_SPOT_LIGHT_COORDS > 0\n	#pragma unroll_loop_start\n	for ( int i = 0; i < NUM_SPOT_LIGHT_COORDS; i ++ ) {\n		shadowWorldPosition = worldPosition;\n		#if ( defined( USE_SHADOWMAP ) && UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )\n			shadowWorldPosition.xyz += shadowWorldNormal * spotLightShadows[ i ].shadowNormalBias;\n		#endif\n		vSpotLightCoord[ i ] = spotLightMatrix[ i ] * shadowWorldPosition;\n	}\n	#pragma unroll_loop_end\n#endif", shadowmask_pars_fragment: "float getShadowMask() {\n	float shadow = 1.0;\n	#ifdef USE_SHADOWMAP\n	#if NUM_DIR_LIGHT_SHADOWS > 0\n	DirectionalLightShadow directionalLight;\n	#pragma unroll_loop_start\n	for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {\n		directionalLight = directionalLightShadows[ i ];\n		shadow *= receiveShadow ? getShadow( directionalShadowMap[ i ], directionalLight.shadowMapSize, directionalLight.shadowIntensity, directionalLight.shadowBias, directionalLight.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;\n	}\n	#pragma unroll_loop_end\n	#endif\n	#if NUM_SPOT_LIGHT_SHADOWS > 0\n	SpotLightShadow spotLight;\n	#pragma unroll_loop_start\n	for ( int i = 0; i < NUM_SPOT_LIGHT_SHADOWS; i ++ ) {\n		spotLight = spotLightShadows[ i ];\n		shadow *= receiveShadow ? getShadow( spotShadowMap[ i ], spotLight.shadowMapSize, spotLight.shadowIntensity, spotLight.shadowBias, spotLight.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;\n	}\n	#pragma unroll_loop_end\n	#endif\n	#if NUM_POINT_LIGHT_SHADOWS > 0 && ( defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_BASIC ) )\n	PointLightShadow pointLight;\n	#pragma unroll_loop_start\n	for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {\n		pointLight = pointLightShadows[ i ];\n		shadow *= receiveShadow ? getPointShadow( pointShadowMap[ i ], pointLight.shadowMapSize, pointLight.shadowIntensity, pointLight.shadowBias, pointLight.shadowRadius, vPointShadowCoord[ i ], pointLight.shadowCameraNear, pointLight.shadowCameraFar ) : 1.0;\n	}\n	#pragma unroll_loop_end\n	#endif\n	#endif\n	return shadow;\n}", skinbase_vertex: "#ifdef USE_SKINNING\n	mat4 boneMatX = getBoneMatrix( skinIndex.x );\n	mat4 boneMatY = getBoneMatrix( skinIndex.y );\n	mat4 boneMatZ = getBoneMatrix( skinIndex.z );\n	mat4 boneMatW = getBoneMatrix( skinIndex.w );\n#endif", skinning_pars_vertex: "#ifdef USE_SKINNING\n	uniform mat4 bindMatrix;\n	uniform mat4 bindMatrixInverse;\n	uniform highp sampler2D boneTexture;\n	mat4 getBoneMatrix( const in float i ) {\n		int size = textureSize( boneTexture, 0 ).x;\n		int j = int( i ) * 4;\n		int x = j % size;\n		int y = j / size;\n		vec4 v1 = texelFetch( boneTexture, ivec2( x, y ), 0 );\n		vec4 v2 = texelFetch( boneTexture, ivec2( x + 1, y ), 0 );\n		vec4 v3 = texelFetch( boneTexture, ivec2( x + 2, y ), 0 );\n		vec4 v4 = texelFetch( boneTexture, ivec2( x + 3, y ), 0 );\n		return mat4( v1, v2, v3, v4 );\n	}\n#endif", skinning_vertex: "#ifdef USE_SKINNING\n	vec4 skinVertex = bindMatrix * vec4( transformed, 1.0 );\n	vec4 skinned = vec4( 0.0 );\n	skinned += boneMatX * skinVertex * skinWeight.x;\n	skinned += boneMatY * skinVertex * skinWeight.y;\n	skinned += boneMatZ * skinVertex * skinWeight.z;\n	skinned += boneMatW * skinVertex * skinWeight.w;\n	transformed = ( bindMatrixInverse * skinned ).xyz;\n#endif", skinnormal_vertex: "#ifdef USE_SKINNING\n	mat4 skinMatrix = mat4( 0.0 );\n	skinMatrix += skinWeight.x * boneMatX;\n	skinMatrix += skinWeight.y * boneMatY;\n	skinMatrix += skinWeight.z * boneMatZ;\n	skinMatrix += skinWeight.w * boneMatW;\n	skinMatrix = bindMatrixInverse * skinMatrix * bindMatrix;\n	objectNormal = vec4( skinMatrix * vec4( objectNormal, 0.0 ) ).xyz;\n	#ifdef USE_TANGENT\n		objectTangent = vec4( skinMatrix * vec4( objectTangent, 0.0 ) ).xyz;\n	#endif\n#endif", specularmap_fragment: "float specularStrength;\n#ifdef USE_SPECULARMAP\n	vec4 texelSpecular = texture2D( specularMap, vSpecularMapUv );\n	specularStrength = texelSpecular.r;\n#else\n	specularStrength = 1.0;\n#endif", specularmap_pars_fragment: "#ifdef USE_SPECULARMAP\n	uniform sampler2D specularMap;\n#endif", tonemapping_fragment: "#if defined( TONE_MAPPING )\n	gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );\n#endif", tonemapping_pars_fragment: "#ifndef saturate\n#define saturate( a ) clamp( a, 0.0, 1.0 )\n#endif\nuniform float toneMappingExposure;\nvec3 LinearToneMapping( vec3 color ) {\n	return saturate( toneMappingExposure * color );\n}\nvec3 ReinhardToneMapping( vec3 color ) {\n	color *= toneMappingExposure;\n	return saturate( color / ( vec3( 1.0 ) + color ) );\n}\nvec3 CineonToneMapping( vec3 color ) {\n	color *= toneMappingExposure;\n	color = max( vec3( 0.0 ), color - 0.004 );\n	return pow( ( color * ( 6.2 * color + 0.5 ) ) / ( color * ( 6.2 * color + 1.7 ) + 0.06 ), vec3( 2.2 ) );\n}\nvec3 RRTAndODTFit( vec3 v ) {\n	vec3 a = v * ( v + 0.0245786 ) - 0.000090537;\n	vec3 b = v * ( 0.983729 * v + 0.4329510 ) + 0.238081;\n	return a / b;\n}\nvec3 ACESFilmicToneMapping( vec3 color ) {\n	const mat3 ACESInputMat = mat3(\n		vec3( 0.59719, 0.07600, 0.02840 ),		vec3( 0.35458, 0.90834, 0.13383 ),\n		vec3( 0.04823, 0.01566, 0.83777 )\n	);\n	const mat3 ACESOutputMat = mat3(\n		vec3(  1.60475, -0.10208, -0.00327 ),		vec3( -0.53108,  1.10813, -0.07276 ),\n		vec3( -0.07367, -0.00605,  1.07602 )\n	);\n	color *= toneMappingExposure / 0.6;\n	color = ACESInputMat * color;\n	color = RRTAndODTFit( color );\n	color = ACESOutputMat * color;\n	return saturate( color );\n}\nconst mat3 LINEAR_REC2020_TO_LINEAR_SRGB = mat3(\n	vec3( 1.6605, - 0.1246, - 0.0182 ),\n	vec3( - 0.5876, 1.1329, - 0.1006 ),\n	vec3( - 0.0728, - 0.0083, 1.1187 )\n);\nconst mat3 LINEAR_SRGB_TO_LINEAR_REC2020 = mat3(\n	vec3( 0.6274, 0.0691, 0.0164 ),\n	vec3( 0.3293, 0.9195, 0.0880 ),\n	vec3( 0.0433, 0.0113, 0.8956 )\n);\nvec3 agxDefaultContrastApprox( vec3 x ) {\n	vec3 x2 = x * x;\n	vec3 x4 = x2 * x2;\n	return + 15.5 * x4 * x2\n		- 40.14 * x4 * x\n		+ 31.96 * x4\n		- 6.868 * x2 * x\n		+ 0.4298 * x2\n		+ 0.1191 * x\n		- 0.00232;\n}\nvec3 AgXToneMapping( vec3 color ) {\n	const mat3 AgXInsetMatrix = mat3(\n		vec3( 0.856627153315983, 0.137318972929847, 0.11189821299995 ),\n		vec3( 0.0951212405381588, 0.761241990602591, 0.0767994186031903 ),\n		vec3( 0.0482516061458583, 0.101439036467562, 0.811302368396859 )\n	);\n	const mat3 AgXOutsetMatrix = mat3(\n		vec3( 1.1271005818144368, - 0.1413297634984383, - 0.14132976349843826 ),\n		vec3( - 0.11060664309660323, 1.157823702216272, - 0.11060664309660294 ),\n		vec3( - 0.016493938717834573, - 0.016493938717834257, 1.2519364065950405 )\n	);\n	const float AgxMinEv = - 12.47393;	const float AgxMaxEv = 4.026069;\n	color *= toneMappingExposure;\n	color = LINEAR_SRGB_TO_LINEAR_REC2020 * color;\n	color = AgXInsetMatrix * color;\n	color = max( color, 1e-10 );	color = log2( color );\n	color = ( color - AgxMinEv ) / ( AgxMaxEv - AgxMinEv );\n	color = clamp( color, 0.0, 1.0 );\n	color = agxDefaultContrastApprox( color );\n	color = AgXOutsetMatrix * color;\n	color = pow( max( vec3( 0.0 ), color ), vec3( 2.2 ) );\n	color = LINEAR_REC2020_TO_LINEAR_SRGB * color;\n	color = clamp( color, 0.0, 1.0 );\n	return color;\n}\nvec3 NeutralToneMapping( vec3 color ) {\n	const float StartCompression = 0.8 - 0.04;\n	const float Desaturation = 0.15;\n	color *= toneMappingExposure;\n	float x = min( color.r, min( color.g, color.b ) );\n	float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;\n	color -= offset;\n	float peak = max( color.r, max( color.g, color.b ) );\n	if ( peak < StartCompression ) return color;\n	float d = 1. - StartCompression;\n	float newPeak = 1. - d * d / ( peak + d - StartCompression );\n	color *= newPeak / peak;\n	float g = 1. - 1. / ( Desaturation * ( peak - newPeak ) + 1. );\n	return mix( color, vec3( newPeak ), g );\n}\nvec3 CustomToneMapping( vec3 color ) { return color; }", transmission_fragment: "#ifdef USE_TRANSMISSION\n	material.transmission = transmission;\n	material.transmissionAlpha = 1.0;\n	material.thickness = thickness;\n	material.attenuationDistance = attenuationDistance;\n	material.attenuationColor = attenuationColor;\n	#ifdef USE_TRANSMISSIONMAP\n		material.transmission *= texture2D( transmissionMap, vTransmissionMapUv ).r;\n	#endif\n	#ifdef USE_THICKNESSMAP\n		material.thickness *= texture2D( thicknessMap, vThicknessMapUv ).g;\n	#endif\n	vec3 pos = vWorldPosition;\n	vec3 v = normalize( cameraPosition - pos );\n	vec3 n = inverseTransformDirection( normal, viewMatrix );\n	vec4 transmitted = getIBLVolumeRefraction(\n		n, v, material.roughness, material.diffuseContribution, material.specularColorBlended, material.specularF90,\n		pos, modelMatrix, viewMatrix, projectionMatrix, material.dispersion, material.ior, material.thickness,\n		material.attenuationColor, material.attenuationDistance );\n	material.transmissionAlpha = mix( material.transmissionAlpha, transmitted.a, material.transmission );\n	totalDiffuse = mix( totalDiffuse, transmitted.rgb, material.transmission );\n#endif", transmission_pars_fragment: "#ifdef USE_TRANSMISSION\n	uniform float transmission;\n	uniform float thickness;\n	uniform float attenuationDistance;\n	uniform vec3 attenuationColor;\n	#ifdef USE_TRANSMISSIONMAP\n		uniform sampler2D transmissionMap;\n	#endif\n	#ifdef USE_THICKNESSMAP\n		uniform sampler2D thicknessMap;\n	#endif\n	uniform vec2 transmissionSamplerSize;\n	uniform sampler2D transmissionSamplerMap;\n	uniform mat4 modelMatrix;\n	uniform mat4 projectionMatrix;\n	varying vec3 vWorldPosition;\n	float w0( float a ) {\n		return ( 1.0 / 6.0 ) * ( a * ( a * ( - a + 3.0 ) - 3.0 ) + 1.0 );\n	}\n	float w1( float a ) {\n		return ( 1.0 / 6.0 ) * ( a *  a * ( 3.0 * a - 6.0 ) + 4.0 );\n	}\n	float w2( float a ){\n		return ( 1.0 / 6.0 ) * ( a * ( a * ( - 3.0 * a + 3.0 ) + 3.0 ) + 1.0 );\n	}\n	float w3( float a ) {\n		return ( 1.0 / 6.0 ) * ( a * a * a );\n	}\n	float g0( float a ) {\n		return w0( a ) + w1( a );\n	}\n	float g1( float a ) {\n		return w2( a ) + w3( a );\n	}\n	float h0( float a ) {\n		return - 1.0 + w1( a ) / ( w0( a ) + w1( a ) );\n	}\n	float h1( float a ) {\n		return 1.0 + w3( a ) / ( w2( a ) + w3( a ) );\n	}\n	vec4 bicubic( sampler2D tex, vec2 uv, vec4 texelSize, float lod ) {\n		uv = uv * texelSize.zw + 0.5;\n		vec2 iuv = floor( uv );\n		vec2 fuv = fract( uv );\n		float g0x = g0( fuv.x );\n		float g1x = g1( fuv.x );\n		float h0x = h0( fuv.x );\n		float h1x = h1( fuv.x );\n		float h0y = h0( fuv.y );\n		float h1y = h1( fuv.y );\n		vec2 p0 = ( vec2( iuv.x + h0x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;\n		vec2 p1 = ( vec2( iuv.x + h1x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;\n		vec2 p2 = ( vec2( iuv.x + h0x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;\n		vec2 p3 = ( vec2( iuv.x + h1x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;\n		return g0( fuv.y ) * ( g0x * textureLod( tex, p0, lod ) + g1x * textureLod( tex, p1, lod ) ) +\n			g1( fuv.y ) * ( g0x * textureLod( tex, p2, lod ) + g1x * textureLod( tex, p3, lod ) );\n	}\n	vec4 textureBicubic( sampler2D sampler, vec2 uv, float lod ) {\n		vec2 fLodSize = vec2( textureSize( sampler, int( lod ) ) );\n		vec2 cLodSize = vec2( textureSize( sampler, int( lod + 1.0 ) ) );\n		vec2 fLodSizeInv = 1.0 / fLodSize;\n		vec2 cLodSizeInv = 1.0 / cLodSize;\n		vec4 fSample = bicubic( sampler, uv, vec4( fLodSizeInv, fLodSize ), floor( lod ) );\n		vec4 cSample = bicubic( sampler, uv, vec4( cLodSizeInv, cLodSize ), ceil( lod ) );\n		return mix( fSample, cSample, fract( lod ) );\n	}\n	vec3 getVolumeTransmissionRay( const in vec3 n, const in vec3 v, const in float thickness, const in float ior, const in mat4 modelMatrix ) {\n		vec3 refractionVector = refract( - v, normalize( n ), 1.0 / ior );\n		vec3 modelScale;\n		modelScale.x = length( vec3( modelMatrix[ 0 ].xyz ) );\n		modelScale.y = length( vec3( modelMatrix[ 1 ].xyz ) );\n		modelScale.z = length( vec3( modelMatrix[ 2 ].xyz ) );\n		return normalize( refractionVector ) * thickness * modelScale;\n	}\n	float applyIorToRoughness( const in float roughness, const in float ior ) {\n		return roughness * clamp( ior * 2.0 - 2.0, 0.0, 1.0 );\n	}\n	vec4 getTransmissionSample( const in vec2 fragCoord, const in float roughness, const in float ior ) {\n		float lod = log2( transmissionSamplerSize.x ) * applyIorToRoughness( roughness, ior );\n		return textureBicubic( transmissionSamplerMap, fragCoord.xy, lod );\n	}\n	vec3 volumeAttenuation( const in float transmissionDistance, const in vec3 attenuationColor, const in float attenuationDistance ) {\n		if ( isinf( attenuationDistance ) ) {\n			return vec3( 1.0 );\n		} else {\n			vec3 attenuationCoefficient = -log( attenuationColor ) / attenuationDistance;\n			vec3 transmittance = exp( - attenuationCoefficient * transmissionDistance );			return transmittance;\n		}\n	}\n	vec4 getIBLVolumeRefraction( const in vec3 n, const in vec3 v, const in float roughness, const in vec3 diffuseColor,\n		const in vec3 specularColor, const in float specularF90, const in vec3 position, const in mat4 modelMatrix,\n		const in mat4 viewMatrix, const in mat4 projMatrix, const in float dispersion, const in float ior, const in float thickness,\n		const in vec3 attenuationColor, const in float attenuationDistance ) {\n		vec4 transmittedLight;\n		vec3 transmittance;\n		#ifdef USE_DISPERSION\n			float halfSpread = ( ior - 1.0 ) * 0.025 * dispersion;\n			vec3 iors = vec3( ior - halfSpread, ior, ior + halfSpread );\n			for ( int i = 0; i < 3; i ++ ) {\n				vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, iors[ i ], modelMatrix );\n				vec3 refractedRayExit = position + transmissionRay;\n				vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );\n				vec2 refractionCoords = ndcPos.xy / ndcPos.w;\n				refractionCoords += 1.0;\n				refractionCoords /= 2.0;\n				vec4 transmissionSample = getTransmissionSample( refractionCoords, roughness, iors[ i ] );\n				transmittedLight[ i ] = transmissionSample[ i ];\n				transmittedLight.a += transmissionSample.a;\n				transmittance[ i ] = diffuseColor[ i ] * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance )[ i ];\n			}\n			transmittedLight.a /= 3.0;\n		#else\n			vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, ior, modelMatrix );\n			vec3 refractedRayExit = position + transmissionRay;\n			vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );\n			vec2 refractionCoords = ndcPos.xy / ndcPos.w;\n			refractionCoords += 1.0;\n			refractionCoords /= 2.0;\n			transmittedLight = getTransmissionSample( refractionCoords, roughness, ior );\n			transmittance = diffuseColor * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance );\n		#endif\n		vec3 attenuatedColor = transmittance * transmittedLight.rgb;\n		vec3 F = EnvironmentBRDF( n, v, specularColor, specularF90, roughness );\n		float transmittanceFactor = ( transmittance.r + transmittance.g + transmittance.b ) / 3.0;\n		return vec4( ( 1.0 - F ) * attenuatedColor, 1.0 - ( 1.0 - transmittedLight.a ) * transmittanceFactor );\n	}\n#endif", uv_pars_fragment: "#if defined( USE_UV ) || defined( USE_ANISOTROPY )\n	varying vec2 vUv;\n#endif\n#ifdef USE_MAP\n	varying vec2 vMapUv;\n#endif\n#ifdef USE_ALPHAMAP\n	varying vec2 vAlphaMapUv;\n#endif\n#ifdef USE_LIGHTMAP\n	varying vec2 vLightMapUv;\n#endif\n#ifdef USE_AOMAP\n	varying vec2 vAoMapUv;\n#endif\n#ifdef USE_BUMPMAP\n	varying vec2 vBumpMapUv;\n#endif\n#ifdef USE_NORMALMAP\n	varying vec2 vNormalMapUv;\n#endif\n#ifdef USE_EMISSIVEMAP\n	varying vec2 vEmissiveMapUv;\n#endif\n#ifdef USE_METALNESSMAP\n	varying vec2 vMetalnessMapUv;\n#endif\n#ifdef USE_ROUGHNESSMAP\n	varying vec2 vRoughnessMapUv;\n#endif\n#ifdef USE_ANISOTROPYMAP\n	varying vec2 vAnisotropyMapUv;\n#endif\n#ifdef USE_CLEARCOATMAP\n	varying vec2 vClearcoatMapUv;\n#endif\n#ifdef USE_CLEARCOAT_NORMALMAP\n	varying vec2 vClearcoatNormalMapUv;\n#endif\n#ifdef USE_CLEARCOAT_ROUGHNESSMAP\n	varying vec2 vClearcoatRoughnessMapUv;\n#endif\n#ifdef USE_IRIDESCENCEMAP\n	varying vec2 vIridescenceMapUv;\n#endif\n#ifdef USE_IRIDESCENCE_THICKNESSMAP\n	varying vec2 vIridescenceThicknessMapUv;\n#endif\n#ifdef USE_SHEEN_COLORMAP\n	varying vec2 vSheenColorMapUv;\n#endif\n#ifdef USE_SHEEN_ROUGHNESSMAP\n	varying vec2 vSheenRoughnessMapUv;\n#endif\n#ifdef USE_SPECULARMAP\n	varying vec2 vSpecularMapUv;\n#endif\n#ifdef USE_SPECULAR_COLORMAP\n	varying vec2 vSpecularColorMapUv;\n#endif\n#ifdef USE_SPECULAR_INTENSITYMAP\n	varying vec2 vSpecularIntensityMapUv;\n#endif\n#ifdef USE_TRANSMISSIONMAP\n	uniform mat3 transmissionMapTransform;\n	varying vec2 vTransmissionMapUv;\n#endif\n#ifdef USE_THICKNESSMAP\n	uniform mat3 thicknessMapTransform;\n	varying vec2 vThicknessMapUv;\n#endif", uv_pars_vertex: "#if defined( USE_UV ) || defined( USE_ANISOTROPY )\n	varying vec2 vUv;\n#endif\n#ifdef USE_MAP\n	uniform mat3 mapTransform;\n	varying vec2 vMapUv;\n#endif\n#ifdef USE_ALPHAMAP\n	uniform mat3 alphaMapTransform;\n	varying vec2 vAlphaMapUv;\n#endif\n#ifdef USE_LIGHTMAP\n	uniform mat3 lightMapTransform;\n	varying vec2 vLightMapUv;\n#endif\n#ifdef USE_AOMAP\n	uniform mat3 aoMapTransform;\n	varying vec2 vAoMapUv;\n#endif\n#ifdef USE_BUMPMAP\n	uniform mat3 bumpMapTransform;\n	varying vec2 vBumpMapUv;\n#endif\n#ifdef USE_NORMALMAP\n	uniform mat3 normalMapTransform;\n	varying vec2 vNormalMapUv;\n#endif\n#ifdef USE_DISPLACEMENTMAP\n	uniform mat3 displacementMapTransform;\n	varying vec2 vDisplacementMapUv;\n#endif\n#ifdef USE_EMISSIVEMAP\n	uniform mat3 emissiveMapTransform;\n	varying vec2 vEmissiveMapUv;\n#endif\n#ifdef USE_METALNESSMAP\n	uniform mat3 metalnessMapTransform;\n	varying vec2 vMetalnessMapUv;\n#endif\n#ifdef USE_ROUGHNESSMAP\n	uniform mat3 roughnessMapTransform;\n	varying vec2 vRoughnessMapUv;\n#endif\n#ifdef USE_ANISOTROPYMAP\n	uniform mat3 anisotropyMapTransform;\n	varying vec2 vAnisotropyMapUv;\n#endif\n#ifdef USE_CLEARCOATMAP\n	uniform mat3 clearcoatMapTransform;\n	varying vec2 vClearcoatMapUv;\n#endif\n#ifdef USE_CLEARCOAT_NORMALMAP\n	uniform mat3 clearcoatNormalMapTransform;\n	varying vec2 vClearcoatNormalMapUv;\n#endif\n#ifdef USE_CLEARCOAT_ROUGHNESSMAP\n	uniform mat3 clearcoatRoughnessMapTransform;\n	varying vec2 vClearcoatRoughnessMapUv;\n#endif\n#ifdef USE_SHEEN_COLORMAP\n	uniform mat3 sheenColorMapTransform;\n	varying vec2 vSheenColorMapUv;\n#endif\n#ifdef USE_SHEEN_ROUGHNESSMAP\n	uniform mat3 sheenRoughnessMapTransform;\n	varying vec2 vSheenRoughnessMapUv;\n#endif\n#ifdef USE_IRIDESCENCEMAP\n	uniform mat3 iridescenceMapTransform;\n	varying vec2 vIridescenceMapUv;\n#endif\n#ifdef USE_IRIDESCENCE_THICKNESSMAP\n	uniform mat3 iridescenceThicknessMapTransform;\n	varying vec2 vIridescenceThicknessMapUv;\n#endif\n#ifdef USE_SPECULARMAP\n	uniform mat3 specularMapTransform;\n	varying vec2 vSpecularMapUv;\n#endif\n#ifdef USE_SPECULAR_COLORMAP\n	uniform mat3 specularColorMapTransform;\n	varying vec2 vSpecularColorMapUv;\n#endif\n#ifdef USE_SPECULAR_INTENSITYMAP\n	uniform mat3 specularIntensityMapTransform;\n	varying vec2 vSpecularIntensityMapUv;\n#endif\n#ifdef USE_TRANSMISSIONMAP\n	uniform mat3 transmissionMapTransform;\n	varying vec2 vTransmissionMapUv;\n#endif\n#ifdef USE_THICKNESSMAP\n	uniform mat3 thicknessMapTransform;\n	varying vec2 vThicknessMapUv;\n#endif", uv_vertex: "#if defined( USE_UV ) || defined( USE_ANISOTROPY )\n	vUv = vec3( uv, 1 ).xy;\n#endif\n#ifdef USE_MAP\n	vMapUv = ( mapTransform * vec3( MAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_ALPHAMAP\n	vAlphaMapUv = ( alphaMapTransform * vec3( ALPHAMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_LIGHTMAP\n	vLightMapUv = ( lightMapTransform * vec3( LIGHTMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_AOMAP\n	vAoMapUv = ( aoMapTransform * vec3( AOMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_BUMPMAP\n	vBumpMapUv = ( bumpMapTransform * vec3( BUMPMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_NORMALMAP\n	vNormalMapUv = ( normalMapTransform * vec3( NORMALMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_DISPLACEMENTMAP\n	vDisplacementMapUv = ( displacementMapTransform * vec3( DISPLACEMENTMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_EMISSIVEMAP\n	vEmissiveMapUv = ( emissiveMapTransform * vec3( EMISSIVEMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_METALNESSMAP\n	vMetalnessMapUv = ( metalnessMapTransform * vec3( METALNESSMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_ROUGHNESSMAP\n	vRoughnessMapUv = ( roughnessMapTransform * vec3( ROUGHNESSMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_ANISOTROPYMAP\n	vAnisotropyMapUv = ( anisotropyMapTransform * vec3( ANISOTROPYMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_CLEARCOATMAP\n	vClearcoatMapUv = ( clearcoatMapTransform * vec3( CLEARCOATMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_CLEARCOAT_NORMALMAP\n	vClearcoatNormalMapUv = ( clearcoatNormalMapTransform * vec3( CLEARCOAT_NORMALMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_CLEARCOAT_ROUGHNESSMAP\n	vClearcoatRoughnessMapUv = ( clearcoatRoughnessMapTransform * vec3( CLEARCOAT_ROUGHNESSMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_IRIDESCENCEMAP\n	vIridescenceMapUv = ( iridescenceMapTransform * vec3( IRIDESCENCEMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_IRIDESCENCE_THICKNESSMAP\n	vIridescenceThicknessMapUv = ( iridescenceThicknessMapTransform * vec3( IRIDESCENCE_THICKNESSMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_SHEEN_COLORMAP\n	vSheenColorMapUv = ( sheenColorMapTransform * vec3( SHEEN_COLORMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_SHEEN_ROUGHNESSMAP\n	vSheenRoughnessMapUv = ( sheenRoughnessMapTransform * vec3( SHEEN_ROUGHNESSMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_SPECULARMAP\n	vSpecularMapUv = ( specularMapTransform * vec3( SPECULARMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_SPECULAR_COLORMAP\n	vSpecularColorMapUv = ( specularColorMapTransform * vec3( SPECULAR_COLORMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_SPECULAR_INTENSITYMAP\n	vSpecularIntensityMapUv = ( specularIntensityMapTransform * vec3( SPECULAR_INTENSITYMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_TRANSMISSIONMAP\n	vTransmissionMapUv = ( transmissionMapTransform * vec3( TRANSMISSIONMAP_UV, 1 ) ).xy;\n#endif\n#ifdef USE_THICKNESSMAP\n	vThicknessMapUv = ( thicknessMapTransform * vec3( THICKNESSMAP_UV, 1 ) ).xy;\n#endif", worldpos_vertex: "#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0\n	vec4 worldPosition = vec4( transformed, 1.0 );\n	#ifdef USE_BATCHING\n		worldPosition = batchingMatrix * worldPosition;\n	#endif\n	#ifdef USE_INSTANCING\n		worldPosition = instanceMatrix * worldPosition;\n	#endif\n	worldPosition = modelMatrix * worldPosition;\n#endif", background_vert: "varying vec2 vUv;\nuniform mat3 uvTransform;\nvoid main() {\n	vUv = ( uvTransform * vec3( uv, 1 ) ).xy;\n	gl_Position = vec4( position.xy, 1.0, 1.0 );\n}", background_frag: "uniform sampler2D t2D;\nuniform float backgroundIntensity;\nvarying vec2 vUv;\nvoid main() {\n	vec4 texColor = texture2D( t2D, vUv );\n	#ifdef DECODE_VIDEO_TEXTURE\n		texColor = vec4( mix( pow( texColor.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), texColor.rgb * 0.0773993808, vec3( lessThanEqual( texColor.rgb, vec3( 0.04045 ) ) ) ), texColor.w );\n	#endif\n	texColor.rgb *= backgroundIntensity;\n	gl_FragColor = texColor;\n	#include <tonemapping_fragment>\n	#include <colorspace_fragment>\n}", backgroundCube_vert: "varying vec3 vWorldDirection;\n#include <common>\nvoid main() {\n	vWorldDirection = transformDirection( position, modelMatrix );\n	#include <begin_vertex>\n	#include <project_vertex>\n	gl_Position.z = gl_Position.w;\n}", backgroundCube_frag: "#ifdef ENVMAP_TYPE_CUBE\n	uniform samplerCube envMap;\n#elif defined( ENVMAP_TYPE_CUBE_UV )\n	uniform sampler2D envMap;\n#endif\nuniform float flipEnvMap;\nuniform float backgroundBlurriness;\nuniform float backgroundIntensity;\nuniform mat3 backgroundRotation;\nvarying vec3 vWorldDirection;\n#include <cube_uv_reflection_fragment>\nvoid main() {\n	#ifdef ENVMAP_TYPE_CUBE\n		vec4 texColor = textureCube( envMap, backgroundRotation * vec3( flipEnvMap * vWorldDirection.x, vWorldDirection.yz ) );\n	#elif defined( ENVMAP_TYPE_CUBE_UV )\n		vec4 texColor = textureCubeUV( envMap, backgroundRotation * vWorldDirection, backgroundBlurriness );\n	#else\n		vec4 texColor = vec4( 0.0, 0.0, 0.0, 1.0 );\n	#endif\n	texColor.rgb *= backgroundIntensity;\n	gl_FragColor = texColor;\n	#include <tonemapping_fragment>\n	#include <colorspace_fragment>\n}", cube_vert: "varying vec3 vWorldDirection;\n#include <common>\nvoid main() {\n	vWorldDirection = transformDirection( position, modelMatrix );\n	#include <begin_vertex>\n	#include <project_vertex>\n	gl_Position.z = gl_Position.w;\n}", cube_frag: "uniform samplerCube tCube;\nuniform float tFlip;\nuniform float opacity;\nvarying vec3 vWorldDirection;\nvoid main() {\n	vec4 texColor = textureCube( tCube, vec3( tFlip * vWorldDirection.x, vWorldDirection.yz ) );\n	gl_FragColor = texColor;\n	gl_FragColor.a *= opacity;\n	#include <tonemapping_fragment>\n	#include <colorspace_fragment>\n}", depth_vert: "#include <common>\n#include <batching_pars_vertex>\n#include <uv_pars_vertex>\n#include <displacementmap_pars_vertex>\n#include <morphtarget_pars_vertex>\n#include <skinning_pars_vertex>\n#include <logdepthbuf_pars_vertex>\n#include <clipping_planes_pars_vertex>\nvarying vec2 vHighPrecisionZW;\nvoid main() {\n	#include <uv_vertex>\n	#include <batching_vertex>\n	#include <skinbase_vertex>\n	#include <morphinstance_vertex>\n	#ifdef USE_DISPLACEMENTMAP\n		#include <beginnormal_vertex>\n		#include <morphnormal_vertex>\n		#include <skinnormal_vertex>\n	#endif\n	#include <begin_vertex>\n	#include <morphtarget_vertex>\n	#include <skinning_vertex>\n	#include <displacementmap_vertex>\n	#include <project_vertex>\n	#include <logdepthbuf_vertex>\n	#include <clipping_planes_vertex>\n	vHighPrecisionZW = gl_Position.zw;\n}", depth_frag: "#if DEPTH_PACKING == 3200\n	uniform float opacity;\n#endif\n#include <common>\n#include <packing>\n#include <uv_pars_fragment>\n#include <map_pars_fragment>\n#include <alphamap_pars_fragment>\n#include <alphatest_pars_fragment>\n#include <alphahash_pars_fragment>\n#include <logdepthbuf_pars_fragment>\n#include <clipping_planes_pars_fragment>\nvarying vec2 vHighPrecisionZW;\nvoid main() {\n	vec4 diffuseColor = vec4( 1.0 );\n	#include <clipping_planes_fragment>\n	#if DEPTH_PACKING == 3200\n		diffuseColor.a = opacity;\n	#endif\n	#include <map_fragment>\n	#include <alphamap_fragment>\n	#include <alphatest_fragment>\n	#include <alphahash_fragment>\n	#include <logdepthbuf_fragment>\n	#ifdef USE_REVERSED_DEPTH_BUFFER\n		float fragCoordZ = vHighPrecisionZW[ 0 ] / vHighPrecisionZW[ 1 ];\n	#else\n		float fragCoordZ = 0.5 * vHighPrecisionZW[ 0 ] / vHighPrecisionZW[ 1 ] + 0.5;\n	#endif\n	#if DEPTH_PACKING == 3200\n		gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );\n	#elif DEPTH_PACKING == 3201\n		gl_FragColor = packDepthToRGBA( fragCoordZ );\n	#elif DEPTH_PACKING == 3202\n		gl_FragColor = vec4( packDepthToRGB( fragCoordZ ), 1.0 );\n	#elif DEPTH_PACKING == 3203\n		gl_FragColor = vec4( packDepthToRG( fragCoordZ ), 0.0, 1.0 );\n	#endif\n}", distance_vert: "#define DISTANCE\nvarying vec3 vWorldPosition;\n#include <common>\n#include <batching_pars_vertex>\n#include <uv_pars_vertex>\n#include <displacementmap_pars_vertex>\n#include <morphtarget_pars_vertex>\n#include <skinning_pars_vertex>\n#include <clipping_planes_pars_vertex>\nvoid main() {\n	#include <uv_vertex>\n	#include <batching_vertex>\n	#include <skinbase_vertex>\n	#include <morphinstance_vertex>\n	#ifdef USE_DISPLACEMENTMAP\n		#include <beginnormal_vertex>\n		#include <morphnormal_vertex>\n		#include <skinnormal_vertex>\n	#endif\n	#include <begin_vertex>\n	#include <morphtarget_vertex>\n	#include <skinning_vertex>\n	#include <displacementmap_vertex>\n	#include <project_vertex>\n	#include <worldpos_vertex>\n	#include <clipping_planes_vertex>\n	vWorldPosition = worldPosition.xyz;\n}", distance_frag: "#define DISTANCE\nuniform vec3 referencePosition;\nuniform float nearDistance;\nuniform float farDistance;\nvarying vec3 vWorldPosition;\n#include <common>\n#include <uv_pars_fragment>\n#include <map_pars_fragment>\n#include <alphamap_pars_fragment>\n#include <alphatest_pars_fragment>\n#include <alphahash_pars_fragment>\n#include <clipping_planes_pars_fragment>\nvoid main () {\n	vec4 diffuseColor = vec4( 1.0 );\n	#include <clipping_planes_fragment>\n	#include <map_fragment>\n	#include <alphamap_fragment>\n	#include <alphatest_fragment>\n	#include <alphahash_fragment>\n	float dist = length( vWorldPosition - referencePosition );\n	dist = ( dist - nearDistance ) / ( farDistance - nearDistance );\n	dist = saturate( dist );\n	gl_FragColor = vec4( dist, 0.0, 0.0, 1.0 );\n}", equirect_vert: "varying vec3 vWorldDirection;\n#include <common>\nvoid main() {\n	vWorldDirection = transformDirection( position, modelMatrix );\n	#include <begin_vertex>\n	#include <project_vertex>\n}", equirect_frag: "uniform sampler2D tEquirect;\nvarying vec3 vWorldDirection;\n#include <common>\nvoid main() {\n	vec3 direction = normalize( vWorldDirection );\n	vec2 sampleUV = equirectUv( direction );\n	gl_FragColor = texture2D( tEquirect, sampleUV );\n	#include <tonemapping_fragment>\n	#include <colorspace_fragment>\n}", linedashed_vert: "uniform float scale;\nattribute float lineDistance;\nvarying float vLineDistance;\n#include <common>\n#include <uv_pars_vertex>\n#include <color_pars_vertex>\n#include <fog_pars_vertex>\n#include <morphtarget_pars_vertex>\n#include <logdepthbuf_pars_vertex>\n#include <clipping_planes_pars_vertex>\nvoid main() {\n	vLineDistance = scale * lineDistance;\n	#include <uv_vertex>\n	#include <color_vertex>\n	#include <morphinstance_vertex>\n	#include <morphcolor_vertex>\n	#include <begin_vertex>\n	#include <morphtarget_vertex>\n	#include <project_vertex>\n	#include <logdepthbuf_vertex>\n	#include <clipping_planes_vertex>\n	#include <fog_vertex>\n}", linedashed_frag: "uniform vec3 diffuse;\nuniform float opacity;\nuniform float dashSize;\nuniform float totalSize;\nvarying float vLineDistance;\n#include <common>\n#include <color_pars_fragment>\n#include <uv_pars_fragment>\n#include <map_pars_fragment>\n#include <fog_pars_fragment>\n#include <logdepthbuf_pars_fragment>\n#include <clipping_planes_pars_fragment>\nvoid main() {\n	vec4 diffuseColor = vec4( diffuse, opacity );\n	#include <clipping_planes_fragment>\n	if ( mod( vLineDistance, totalSize ) > dashSize ) {\n		discard;\n	}\n	vec3 outgoingLight = vec3( 0.0 );\n	#include <logdepthbuf_fragment>\n	#include <map_fragment>\n	#include <color_fragment>\n	outgoingLight = diffuseColor.rgb;\n	#include <opaque_fragment>\n	#include <tonemapping_fragment>\n	#include <colorspace_fragment>\n	#include <fog_fragment>\n	#include <premultiplied_alpha_fragment>\n}", meshbasic_vert: "#include <common>\n#include <batching_pars_vertex>\n#include <uv_pars_vertex>\n#include <envmap_pars_vertex>\n#include <color_pars_vertex>\n#include <fog_pars_vertex>\n#include <morphtarget_pars_vertex>\n#include <skinning_pars_vertex>\n#include <logdepthbuf_pars_vertex>\n#include <clipping_planes_pars_vertex>\nvoid main() {\n	#include <uv_vertex>\n	#include <color_vertex>\n	#include <morphinstance_vertex>\n	#include <morphcolor_vertex>\n	#include <batching_vertex>\n	#if defined ( USE_ENVMAP ) || defined ( USE_SKINNING )\n		#include <beginnormal_vertex>\n		#include <morphnormal_vertex>\n		#include <skinbase_vertex>\n		#include <skinnormal_vertex>\n		#include <defaultnormal_vertex>\n	#endif\n	#include <begin_vertex>\n	#include <morphtarget_vertex>\n	#include <skinning_vertex>\n	#include <project_vertex>\n	#include <logdepthbuf_vertex>\n	#include <clipping_planes_vertex>\n	#include <worldpos_vertex>\n	#include <envmap_vertex>\n	#include <fog_vertex>\n}", meshbasic_frag: "uniform vec3 diffuse;\nuniform float opacity;\n#ifndef FLAT_SHADED\n	varying vec3 vNormal;\n#endif\n#include <common>\n#include <dithering_pars_fragment>\n#include <color_pars_fragment>\n#include <uv_pars_fragment>\n#include <map_pars_fragment>\n#include <alphamap_pars_fragment>\n#include <alphatest_pars_fragment>\n#include <alphahash_pars_fragment>\n#include <aomap_pars_fragment>\n#include <lightmap_pars_fragment>\n#include <envmap_common_pars_fragment>\n#include <envmap_pars_fragment>\n#include <fog_pars_fragment>\n#include <specularmap_pars_fragment>\n#include <logdepthbuf_pars_fragment>\n#include <clipping_planes_pars_fragment>\nvoid main() {\n	vec4 diffuseColor = vec4( diffuse, opacity );\n	#include <clipping_planes_fragment>\n	#include <logdepthbuf_fragment>\n	#include <map_fragment>\n	#include <color_fragment>\n	#include <alphamap_fragment>\n	#include <alphatest_fragment>\n	#include <alphahash_fragment>\n	#include <specularmap_fragment>\n	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );\n	#ifdef USE_LIGHTMAP\n		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );\n		reflectedLight.indirectDiffuse += lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI;\n	#else\n		reflectedLight.indirectDiffuse += vec3( 1.0 );\n	#endif\n	#include <aomap_fragment>\n	reflectedLight.indirectDiffuse *= diffuseColor.rgb;\n	vec3 outgoingLight = reflectedLight.indirectDiffuse;\n	#include <envmap_fragment>\n	#include <opaque_fragment>\n	#include <tonemapping_fragment>\n	#include <colorspace_fragment>\n	#include <fog_fragment>\n	#include <premultiplied_alpha_fragment>\n	#include <dithering_fragment>\n}", meshlambert_vert: "#define LAMBERT\nvarying vec3 vViewPosition;\n#include <common>\n#include <batching_pars_vertex>\n#include <uv_pars_vertex>\n#include <displacementmap_pars_vertex>\n#include <envmap_pars_vertex>\n#include <color_pars_vertex>\n#include <fog_pars_vertex>\n#include <normal_pars_vertex>\n#include <morphtarget_pars_vertex>\n#include <skinning_pars_vertex>\n#include <shadowmap_pars_vertex>\n#include <logdepthbuf_pars_vertex>\n#include <clipping_planes_pars_vertex>\nvoid main() {\n	#include <uv_vertex>\n	#include <color_vertex>\n	#include <morphinstance_vertex>\n	#include <morphcolor_vertex>\n	#include <batching_vertex>\n	#include <beginnormal_vertex>\n	#include <morphnormal_vertex>\n	#include <skinbase_vertex>\n	#include <skinnormal_vertex>\n	#include <defaultnormal_vertex>\n	#include <normal_vertex>\n	#include <begin_vertex>\n	#include <morphtarget_vertex>\n	#include <skinning_vertex>\n	#include <displacementmap_vertex>\n	#include <project_vertex>\n	#include <logdepthbuf_vertex>\n	#include <clipping_planes_vertex>\n	vViewPosition = - mvPosition.xyz;\n	#include <worldpos_vertex>\n	#include <envmap_vertex>\n	#include <shadowmap_vertex>\n	#include <fog_vertex>\n}", meshlambert_frag: "#define LAMBERT\nuniform vec3 diffuse;\nuniform vec3 emissive;\nuniform float opacity;\n#include <common>\n#include <dithering_pars_fragment>\n#include <color_pars_fragment>\n#include <uv_pars_fragment>\n#include <map_pars_fragment>\n#include <alphamap_pars_fragment>\n#include <alphatest_pars_fragment>\n#include <alphahash_pars_fragment>\n#include <aomap_pars_fragment>\n#include <lightmap_pars_fragment>\n#include <emissivemap_pars_fragment>\n#include <envmap_common_pars_fragment>\n#include <envmap_pars_fragment>\n#include <fog_pars_fragment>\n#include <bsdfs>\n#include <lights_pars_begin>\n#include <normal_pars_fragment>\n#include <lights_lambert_pars_fragment>\n#include <shadowmap_pars_fragment>\n#include <bumpmap_pars_fragment>\n#include <normalmap_pars_fragment>\n#include <specularmap_pars_fragment>\n#include <logdepthbuf_pars_fragment>\n#include <clipping_planes_pars_fragment>\nvoid main() {\n	vec4 diffuseColor = vec4( diffuse, opacity );\n	#include <clipping_planes_fragment>\n	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );\n	vec3 totalEmissiveRadiance = emissive;\n	#include <logdepthbuf_fragment>\n	#include <map_fragment>\n	#include <color_fragment>\n	#include <alphamap_fragment>\n	#include <alphatest_fragment>\n	#include <alphahash_fragment>\n	#include <specularmap_fragment>\n	#include <normal_fragment_begin>\n	#include <normal_fragment_maps>\n	#include <emissivemap_fragment>\n	#include <lights_lambert_fragment>\n	#include <lights_fragment_begin>\n	#include <lights_fragment_maps>\n	#include <lights_fragment_end>\n	#include <aomap_fragment>\n	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;\n	#include <envmap_fragment>\n	#include <opaque_fragment>\n	#include <tonemapping_fragment>\n	#include <colorspace_fragment>\n	#include <fog_fragment>\n	#include <premultiplied_alpha_fragment>\n	#include <dithering_fragment>\n}", meshmatcap_vert: "#define MATCAP\nvarying vec3 vViewPosition;\n#include <common>\n#include <batching_pars_vertex>\n#include <uv_pars_vertex>\n#include <color_pars_vertex>\n#include <displacementmap_pars_vertex>\n#include <fog_pars_vertex>\n#include <normal_pars_vertex>\n#include <morphtarget_pars_vertex>\n#include <skinning_pars_vertex>\n#include <logdepthbuf_pars_vertex>\n#include <clipping_planes_pars_vertex>\nvoid main() {\n	#include <uv_vertex>\n	#include <color_vertex>\n	#include <morphinstance_vertex>\n	#include <morphcolor_vertex>\n	#include <batching_vertex>\n	#include <beginnormal_vertex>\n	#include <morphnormal_vertex>\n	#include <skinbase_vertex>\n	#include <skinnormal_vertex>\n	#include <defaultnormal_vertex>\n	#include <normal_vertex>\n	#include <begin_vertex>\n	#include <morphtarget_vertex>\n	#include <skinning_vertex>\n	#include <displacementmap_vertex>\n	#include <project_vertex>\n	#include <logdepthbuf_vertex>\n	#include <clipping_planes_vertex>\n	#include <fog_vertex>\n	vViewPosition = - mvPosition.xyz;\n}", meshmatcap_frag: "#define MATCAP\nuniform vec3 diffuse;\nuniform float opacity;\nuniform sampler2D matcap;\nvarying vec3 vViewPosition;\n#include <common>\n#include <dithering_pars_fragment>\n#include <color_pars_fragment>\n#include <uv_pars_fragment>\n#include <map_pars_fragment>\n#include <alphamap_pars_fragment>\n#include <alphatest_pars_fragment>\n#include <alphahash_pars_fragment>\n#include <fog_pars_fragment>\n#include <normal_pars_fragment>\n#include <bumpmap_pars_fragment>\n#include <normalmap_pars_fragment>\n#include <logdepthbuf_pars_fragment>\n#include <clipping_planes_pars_fragment>\nvoid main() {\n	vec4 diffuseColor = vec4( diffuse, opacity );\n	#include <clipping_planes_fragment>\n	#include <logdepthbuf_fragment>\n	#include <map_fragment>\n	#include <color_fragment>\n	#include <alphamap_fragment>\n	#include <alphatest_fragment>\n	#include <alphahash_fragment>\n	#include <normal_fragment_begin>\n	#include <normal_fragment_maps>\n	vec3 viewDir = normalize( vViewPosition );\n	vec3 x = normalize( vec3( viewDir.z, 0.0, - viewDir.x ) );\n	vec3 y = cross( viewDir, x );\n	vec2 uv = vec2( dot( x, normal ), dot( y, normal ) ) * 0.495 + 0.5;\n	#ifdef USE_MATCAP\n		vec4 matcapColor = texture2D( matcap, uv );\n	#else\n		vec4 matcapColor = vec4( vec3( mix( 0.2, 0.8, uv.y ) ), 1.0 );\n	#endif\n	vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;\n	#include <opaque_fragment>\n	#include <tonemapping_fragment>\n	#include <colorspace_fragment>\n	#include <fog_fragment>\n	#include <premultiplied_alpha_fragment>\n	#include <dithering_fragment>\n}", meshnormal_vert: "#define NORMAL\n#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )\n	varying vec3 vViewPosition;\n#endif\n#include <common>\n#include <batching_pars_vertex>\n#include <uv_pars_vertex>\n#include <displacementmap_pars_vertex>\n#include <normal_pars_vertex>\n#include <morphtarget_pars_vertex>\n#include <skinning_pars_vertex>\n#include <logdepthbuf_pars_vertex>\n#include <clipping_planes_pars_vertex>\nvoid main() {\n	#include <uv_vertex>\n	#include <batching_vertex>\n	#include <beginnormal_vertex>\n	#include <morphinstance_vertex>\n	#include <morphnormal_vertex>\n	#include <skinbase_vertex>\n	#include <skinnormal_vertex>\n	#include <defaultnormal_vertex>\n	#include <normal_vertex>\n	#include <begin_vertex>\n	#include <morphtarget_vertex>\n	#include <skinning_vertex>\n	#include <displacementmap_vertex>\n	#include <project_vertex>\n	#include <logdepthbuf_vertex>\n	#include <clipping_planes_vertex>\n#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )\n	vViewPosition = - mvPosition.xyz;\n#endif\n}", meshnormal_frag: "#define NORMAL\nuniform float opacity;\n#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )\n	varying vec3 vViewPosition;\n#endif\n#include <uv_pars_fragment>\n#include <normal_pars_fragment>\n#include <bumpmap_pars_fragment>\n#include <normalmap_pars_fragment>\n#include <logdepthbuf_pars_fragment>\n#include <clipping_planes_pars_fragment>\nvoid main() {\n	vec4 diffuseColor = vec4( 0.0, 0.0, 0.0, opacity );\n	#include <clipping_planes_fragment>\n	#include <logdepthbuf_fragment>\n	#include <normal_fragment_begin>\n	#include <normal_fragment_maps>\n	gl_FragColor = vec4( normalize( normal ) * 0.5 + 0.5, diffuseColor.a );\n	#ifdef OPAQUE\n		gl_FragColor.a = 1.0;\n	#endif\n}", meshphong_vert: "#define PHONG\nvarying vec3 vViewPosition;\n#include <common>\n#include <batching_pars_vertex>\n#include <uv_pars_vertex>\n#include <displacementmap_pars_vertex>\n#include <envmap_pars_vertex>\n#include <color_pars_vertex>\n#include <fog_pars_vertex>\n#include <normal_pars_vertex>\n#include <morphtarget_pars_vertex>\n#include <skinning_pars_vertex>\n#include <shadowmap_pars_vertex>\n#include <logdepthbuf_pars_vertex>\n#include <clipping_planes_pars_vertex>\nvoid main() {\n	#include <uv_vertex>\n	#include <color_vertex>\n	#include <morphcolor_vertex>\n	#include <batching_vertex>\n	#include <beginnormal_vertex>\n	#include <morphinstance_vertex>\n	#include <morphnormal_vertex>\n	#include <skinbase_vertex>\n	#include <skinnormal_vertex>\n	#include <defaultnormal_vertex>\n	#include <normal_vertex>\n	#include <begin_vertex>\n	#include <morphtarget_vertex>\n	#include <skinning_vertex>\n	#include <displacementmap_vertex>\n	#include <project_vertex>\n	#include <logdepthbuf_vertex>\n	#include <clipping_planes_vertex>\n	vViewPosition = - mvPosition.xyz;\n	#include <worldpos_vertex>\n	#include <envmap_vertex>\n	#include <shadowmap_vertex>\n	#include <fog_vertex>\n}", meshphong_frag: "#define PHONG\nuniform vec3 diffuse;\nuniform vec3 emissive;\nuniform vec3 specular;\nuniform float shininess;\nuniform float opacity;\n#include <common>\n#include <dithering_pars_fragment>\n#include <color_pars_fragment>\n#include <uv_pars_fragment>\n#include <map_pars_fragment>\n#include <alphamap_pars_fragment>\n#include <alphatest_pars_fragment>\n#include <alphahash_pars_fragment>\n#include <aomap_pars_fragment>\n#include <lightmap_pars_fragment>\n#include <emissivemap_pars_fragment>\n#include <envmap_common_pars_fragment>\n#include <envmap_pars_fragment>\n#include <fog_pars_fragment>\n#include <bsdfs>\n#include <lights_pars_begin>\n#include <normal_pars_fragment>\n#include <lights_phong_pars_fragment>\n#include <shadowmap_pars_fragment>\n#include <bumpmap_pars_fragment>\n#include <normalmap_pars_fragment>\n#include <specularmap_pars_fragment>\n#include <logdepthbuf_pars_fragment>\n#include <clipping_planes_pars_fragment>\nvoid main() {\n	vec4 diffuseColor = vec4( diffuse, opacity );\n	#include <clipping_planes_fragment>\n	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );\n	vec3 totalEmissiveRadiance = emissive;\n	#include <logdepthbuf_fragment>\n	#include <map_fragment>\n	#include <color_fragment>\n	#include <alphamap_fragment>\n	#include <alphatest_fragment>\n	#include <alphahash_fragment>\n	#include <specularmap_fragment>\n	#include <normal_fragment_begin>\n	#include <normal_fragment_maps>\n	#include <emissivemap_fragment>\n	#include <lights_phong_fragment>\n	#include <lights_fragment_begin>\n	#include <lights_fragment_maps>\n	#include <lights_fragment_end>\n	#include <aomap_fragment>\n	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;\n	#include <envmap_fragment>\n	#include <opaque_fragment>\n	#include <tonemapping_fragment>\n	#include <colorspace_fragment>\n	#include <fog_fragment>\n	#include <premultiplied_alpha_fragment>\n	#include <dithering_fragment>\n}", meshphysical_vert: "#define STANDARD\nvarying vec3 vViewPosition;\n#ifdef USE_TRANSMISSION\n	varying vec3 vWorldPosition;\n#endif\n#include <common>\n#include <batching_pars_vertex>\n#include <uv_pars_vertex>\n#include <displacementmap_pars_vertex>\n#include <color_pars_vertex>\n#include <fog_pars_vertex>\n#include <normal_pars_vertex>\n#include <morphtarget_pars_vertex>\n#include <skinning_pars_vertex>\n#include <shadowmap_pars_vertex>\n#include <logdepthbuf_pars_vertex>\n#include <clipping_planes_pars_vertex>\nvoid main() {\n	#include <uv_vertex>\n	#include <color_vertex>\n	#include <morphinstance_vertex>\n	#include <morphcolor_vertex>\n	#include <batching_vertex>\n	#include <beginnormal_vertex>\n	#include <morphnormal_vertex>\n	#include <skinbase_vertex>\n	#include <skinnormal_vertex>\n	#include <defaultnormal_vertex>\n	#include <normal_vertex>\n	#include <begin_vertex>\n	#include <morphtarget_vertex>\n	#include <skinning_vertex>\n	#include <displacementmap_vertex>\n	#include <project_vertex>\n	#include <logdepthbuf_vertex>\n	#include <clipping_planes_vertex>\n	vViewPosition = - mvPosition.xyz;\n	#include <worldpos_vertex>\n	#include <shadowmap_vertex>\n	#include <fog_vertex>\n#ifdef USE_TRANSMISSION\n	vWorldPosition = worldPosition.xyz;\n#endif\n}", meshphysical_frag: "#define STANDARD\n#ifdef PHYSICAL\n	#define IOR\n	#define USE_SPECULAR\n#endif\nuniform vec3 diffuse;\nuniform vec3 emissive;\nuniform float roughness;\nuniform float metalness;\nuniform float opacity;\n#ifdef IOR\n	uniform float ior;\n#endif\n#ifdef USE_SPECULAR\n	uniform float specularIntensity;\n	uniform vec3 specularColor;\n	#ifdef USE_SPECULAR_COLORMAP\n		uniform sampler2D specularColorMap;\n	#endif\n	#ifdef USE_SPECULAR_INTENSITYMAP\n		uniform sampler2D specularIntensityMap;\n	#endif\n#endif\n#ifdef USE_CLEARCOAT\n	uniform float clearcoat;\n	uniform float clearcoatRoughness;\n#endif\n#ifdef USE_DISPERSION\n	uniform float dispersion;\n#endif\n#ifdef USE_IRIDESCENCE\n	uniform float iridescence;\n	uniform float iridescenceIOR;\n	uniform float iridescenceThicknessMinimum;\n	uniform float iridescenceThicknessMaximum;\n#endif\n#ifdef USE_SHEEN\n	uniform vec3 sheenColor;\n	uniform float sheenRoughness;\n	#ifdef USE_SHEEN_COLORMAP\n		uniform sampler2D sheenColorMap;\n	#endif\n	#ifdef USE_SHEEN_ROUGHNESSMAP\n		uniform sampler2D sheenRoughnessMap;\n	#endif\n#endif\n#ifdef USE_ANISOTROPY\n	uniform vec2 anisotropyVector;\n	#ifdef USE_ANISOTROPYMAP\n		uniform sampler2D anisotropyMap;\n	#endif\n#endif\nvarying vec3 vViewPosition;\n#include <common>\n#include <dithering_pars_fragment>\n#include <color_pars_fragment>\n#include <uv_pars_fragment>\n#include <map_pars_fragment>\n#include <alphamap_pars_fragment>\n#include <alphatest_pars_fragment>\n#include <alphahash_pars_fragment>\n#include <aomap_pars_fragment>\n#include <lightmap_pars_fragment>\n#include <emissivemap_pars_fragment>\n#include <iridescence_fragment>\n#include <cube_uv_reflection_fragment>\n#include <envmap_common_pars_fragment>\n#include <envmap_physical_pars_fragment>\n#include <fog_pars_fragment>\n#include <lights_pars_begin>\n#include <normal_pars_fragment>\n#include <lights_physical_pars_fragment>\n#include <transmission_pars_fragment>\n#include <shadowmap_pars_fragment>\n#include <bumpmap_pars_fragment>\n#include <normalmap_pars_fragment>\n#include <clearcoat_pars_fragment>\n#include <iridescence_pars_fragment>\n#include <roughnessmap_pars_fragment>\n#include <metalnessmap_pars_fragment>\n#include <logdepthbuf_pars_fragment>\n#include <clipping_planes_pars_fragment>\nvoid main() {\n	vec4 diffuseColor = vec4( diffuse, opacity );\n	#include <clipping_planes_fragment>\n	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );\n	vec3 totalEmissiveRadiance = emissive;\n	#include <logdepthbuf_fragment>\n	#include <map_fragment>\n	#include <color_fragment>\n	#include <alphamap_fragment>\n	#include <alphatest_fragment>\n	#include <alphahash_fragment>\n	#include <roughnessmap_fragment>\n	#include <metalnessmap_fragment>\n	#include <normal_fragment_begin>\n	#include <normal_fragment_maps>\n	#include <clearcoat_normal_fragment_begin>\n	#include <clearcoat_normal_fragment_maps>\n	#include <emissivemap_fragment>\n	#include <lights_physical_fragment>\n	#include <lights_fragment_begin>\n	#include <lights_fragment_maps>\n	#include <lights_fragment_end>\n	#include <aomap_fragment>\n	vec3 totalDiffuse = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;\n	vec3 totalSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;\n	#include <transmission_fragment>\n	vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;\n	#ifdef USE_SHEEN\n \n		outgoingLight = outgoingLight + sheenSpecularDirect + sheenSpecularIndirect;\n \n 	#endif\n	#ifdef USE_CLEARCOAT\n		float dotNVcc = saturate( dot( geometryClearcoatNormal, geometryViewDir ) );\n		vec3 Fcc = F_Schlick( material.clearcoatF0, material.clearcoatF90, dotNVcc );\n		outgoingLight = outgoingLight * ( 1.0 - material.clearcoat * Fcc ) + ( clearcoatSpecularDirect + clearcoatSpecularIndirect ) * material.clearcoat;\n	#endif\n	#include <opaque_fragment>\n	#include <tonemapping_fragment>\n	#include <colorspace_fragment>\n	#include <fog_fragment>\n	#include <premultiplied_alpha_fragment>\n	#include <dithering_fragment>\n}", meshtoon_vert: "#define TOON\nvarying vec3 vViewPosition;\n#include <common>\n#include <batching_pars_vertex>\n#include <uv_pars_vertex>\n#include <displacementmap_pars_vertex>\n#include <color_pars_vertex>\n#include <fog_pars_vertex>\n#include <normal_pars_vertex>\n#include <morphtarget_pars_vertex>\n#include <skinning_pars_vertex>\n#include <shadowmap_pars_vertex>\n#include <logdepthbuf_pars_vertex>\n#include <clipping_planes_pars_vertex>\nvoid main() {\n	#include <uv_vertex>\n	#include <color_vertex>\n	#include <morphinstance_vertex>\n	#include <morphcolor_vertex>\n	#include <batching_vertex>\n	#include <beginnormal_vertex>\n	#include <morphnormal_vertex>\n	#include <skinbase_vertex>\n	#include <skinnormal_vertex>\n	#include <defaultnormal_vertex>\n	#include <normal_vertex>\n	#include <begin_vertex>\n	#include <morphtarget_vertex>\n	#include <skinning_vertex>\n	#include <displacementmap_vertex>\n	#include <project_vertex>\n	#include <logdepthbuf_vertex>\n	#include <clipping_planes_vertex>\n	vViewPosition = - mvPosition.xyz;\n	#include <worldpos_vertex>\n	#include <shadowmap_vertex>\n	#include <fog_vertex>\n}", meshtoon_frag: "#define TOON\nuniform vec3 diffuse;\nuniform vec3 emissive;\nuniform float opacity;\n#include <common>\n#include <dithering_pars_fragment>\n#include <color_pars_fragment>\n#include <uv_pars_fragment>\n#include <map_pars_fragment>\n#include <alphamap_pars_fragment>\n#include <alphatest_pars_fragment>\n#include <alphahash_pars_fragment>\n#include <aomap_pars_fragment>\n#include <lightmap_pars_fragment>\n#include <emissivemap_pars_fragment>\n#include <gradientmap_pars_fragment>\n#include <fog_pars_fragment>\n#include <bsdfs>\n#include <lights_pars_begin>\n#include <normal_pars_fragment>\n#include <lights_toon_pars_fragment>\n#include <shadowmap_pars_fragment>\n#include <bumpmap_pars_fragment>\n#include <normalmap_pars_fragment>\n#include <logdepthbuf_pars_fragment>\n#include <clipping_planes_pars_fragment>\nvoid main() {\n	vec4 diffuseColor = vec4( diffuse, opacity );\n	#include <clipping_planes_fragment>\n	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );\n	vec3 totalEmissiveRadiance = emissive;\n	#include <logdepthbuf_fragment>\n	#include <map_fragment>\n	#include <color_fragment>\n	#include <alphamap_fragment>\n	#include <alphatest_fragment>\n	#include <alphahash_fragment>\n	#include <normal_fragment_begin>\n	#include <normal_fragment_maps>\n	#include <emissivemap_fragment>\n	#include <lights_toon_fragment>\n	#include <lights_fragment_begin>\n	#include <lights_fragment_maps>\n	#include <lights_fragment_end>\n	#include <aomap_fragment>\n	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;\n	#include <opaque_fragment>\n	#include <tonemapping_fragment>\n	#include <colorspace_fragment>\n	#include <fog_fragment>\n	#include <premultiplied_alpha_fragment>\n	#include <dithering_fragment>\n}", points_vert: "uniform float size;\nuniform float scale;\n#include <common>\n#include <color_pars_vertex>\n#include <fog_pars_vertex>\n#include <morphtarget_pars_vertex>\n#include <logdepthbuf_pars_vertex>\n#include <clipping_planes_pars_vertex>\n#ifdef USE_POINTS_UV\n	varying vec2 vUv;\n	uniform mat3 uvTransform;\n#endif\nvoid main() {\n	#ifdef USE_POINTS_UV\n		vUv = ( uvTransform * vec3( uv, 1 ) ).xy;\n	#endif\n	#include <color_vertex>\n	#include <morphinstance_vertex>\n	#include <morphcolor_vertex>\n	#include <begin_vertex>\n	#include <morphtarget_vertex>\n	#include <project_vertex>\n	gl_PointSize = size;\n	#ifdef USE_SIZEATTENUATION\n		bool isPerspective = isPerspectiveMatrix( projectionMatrix );\n		if ( isPerspective ) gl_PointSize *= ( scale / - mvPosition.z );\n	#endif\n	#include <logdepthbuf_vertex>\n	#include <clipping_planes_vertex>\n	#include <worldpos_vertex>\n	#include <fog_vertex>\n}", points_frag: "uniform vec3 diffuse;\nuniform float opacity;\n#include <common>\n#include <color_pars_fragment>\n#include <map_particle_pars_fragment>\n#include <alphatest_pars_fragment>\n#include <alphahash_pars_fragment>\n#include <fog_pars_fragment>\n#include <logdepthbuf_pars_fragment>\n#include <clipping_planes_pars_fragment>\nvoid main() {\n	vec4 diffuseColor = vec4( diffuse, opacity );\n	#include <clipping_planes_fragment>\n	vec3 outgoingLight = vec3( 0.0 );\n	#include <logdepthbuf_fragment>\n	#include <map_particle_fragment>\n	#include <color_fragment>\n	#include <alphatest_fragment>\n	#include <alphahash_fragment>\n	outgoingLight = diffuseColor.rgb;\n	#include <opaque_fragment>\n	#include <tonemapping_fragment>\n	#include <colorspace_fragment>\n	#include <fog_fragment>\n	#include <premultiplied_alpha_fragment>\n}", shadow_vert: "#include <common>\n#include <batching_pars_vertex>\n#include <fog_pars_vertex>\n#include <morphtarget_pars_vertex>\n#include <skinning_pars_vertex>\n#include <logdepthbuf_pars_vertex>\n#include <shadowmap_pars_vertex>\nvoid main() {\n	#include <batching_vertex>\n	#include <beginnormal_vertex>\n	#include <morphinstance_vertex>\n	#include <morphnormal_vertex>\n	#include <skinbase_vertex>\n	#include <skinnormal_vertex>\n	#include <defaultnormal_vertex>\n	#include <begin_vertex>\n	#include <morphtarget_vertex>\n	#include <skinning_vertex>\n	#include <project_vertex>\n	#include <logdepthbuf_vertex>\n	#include <worldpos_vertex>\n	#include <shadowmap_vertex>\n	#include <fog_vertex>\n}", shadow_frag: "uniform vec3 color;\nuniform float opacity;\n#include <common>\n#include <fog_pars_fragment>\n#include <bsdfs>\n#include <lights_pars_begin>\n#include <logdepthbuf_pars_fragment>\n#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>\nvoid main() {\n	#include <logdepthbuf_fragment>\n	gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );\n	#include <tonemapping_fragment>\n	#include <colorspace_fragment>\n	#include <fog_fragment>\n}", sprite_vert: "uniform float rotation;\nuniform vec2 center;\n#include <common>\n#include <uv_pars_vertex>\n#include <fog_pars_vertex>\n#include <logdepthbuf_pars_vertex>\n#include <clipping_planes_pars_vertex>\nvoid main() {\n	#include <uv_vertex>\n	vec4 mvPosition = modelViewMatrix[ 3 ];\n	vec2 scale = vec2( length( modelMatrix[ 0 ].xyz ), length( modelMatrix[ 1 ].xyz ) );\n	#ifndef USE_SIZEATTENUATION\n		bool isPerspective = isPerspectiveMatrix( projectionMatrix );\n		if ( isPerspective ) scale *= - mvPosition.z;\n	#endif\n	vec2 alignedPosition = ( position.xy - ( center - vec2( 0.5 ) ) ) * scale;\n	vec2 rotatedPosition;\n	rotatedPosition.x = cos( rotation ) * alignedPosition.x - sin( rotation ) * alignedPosition.y;\n	rotatedPosition.y = sin( rotation ) * alignedPosition.x + cos( rotation ) * alignedPosition.y;\n	mvPosition.xy += rotatedPosition;\n	gl_Position = projectionMatrix * mvPosition;\n	#include <logdepthbuf_vertex>\n	#include <clipping_planes_vertex>\n	#include <fog_vertex>\n}", sprite_frag: "uniform vec3 diffuse;\nuniform float opacity;\n#include <common>\n#include <uv_pars_fragment>\n#include <map_pars_fragment>\n#include <alphamap_pars_fragment>\n#include <alphatest_pars_fragment>\n#include <alphahash_pars_fragment>\n#include <fog_pars_fragment>\n#include <logdepthbuf_pars_fragment>\n#include <clipping_planes_pars_fragment>\nvoid main() {\n	vec4 diffuseColor = vec4( diffuse, opacity );\n	#include <clipping_planes_fragment>\n	vec3 outgoingLight = vec3( 0.0 );\n	#include <logdepthbuf_fragment>\n	#include <map_fragment>\n	#include <alphamap_fragment>\n	#include <alphatest_fragment>\n	#include <alphahash_fragment>\n	outgoingLight = diffuseColor.rgb;\n	#include <opaque_fragment>\n	#include <tonemapping_fragment>\n	#include <colorspace_fragment>\n	#include <fog_fragment>\n}" };
var Hn2 = { common: { diffuse: { value: new pn(16777215) }, opacity: { value: 1 }, map: { value: null }, mapTransform: { value: new _s() }, alphaMap: { value: null }, alphaMapTransform: { value: new _s() }, alphaTest: { value: 0 } }, specularmap: { specularMap: { value: null }, specularMapTransform: { value: new _s() } }, envmap: { envMap: { value: null }, envMapRotation: { value: new _s() }, flipEnvMap: { value: -1 }, reflectivity: { value: 1 }, ior: { value: 1.5 }, refractionRatio: { value: 0.98 }, dfgLUT: { value: null } }, aomap: { aoMap: { value: null }, aoMapIntensity: { value: 1 }, aoMapTransform: { value: new _s() } }, lightmap: { lightMap: { value: null }, lightMapIntensity: { value: 1 }, lightMapTransform: { value: new _s() } }, bumpmap: { bumpMap: { value: null }, bumpMapTransform: { value: new _s() }, bumpScale: { value: 1 } }, normalmap: { normalMap: { value: null }, normalMapTransform: { value: new _s() }, normalScale: { value: new bs(1, 1) } }, displacementmap: { displacementMap: { value: null }, displacementMapTransform: { value: new _s() }, displacementScale: { value: 1 }, displacementBias: { value: 0 } }, emissivemap: { emissiveMap: { value: null }, emissiveMapTransform: { value: new _s() } }, metalnessmap: { metalnessMap: { value: null }, metalnessMapTransform: { value: new _s() } }, roughnessmap: { roughnessMap: { value: null }, roughnessMapTransform: { value: new _s() } }, gradientmap: { gradientMap: { value: null } }, fog: { fogDensity: { value: 25e-5 }, fogNear: { value: 1 }, fogFar: { value: 2e3 }, fogColor: { value: new pn(16777215) } }, lights: { ambientLightColor: { value: [] }, lightProbe: { value: [] }, directionalLights: { value: [], properties: { direction: {}, color: {} } }, directionalLightShadows: { value: [], properties: { shadowIntensity: 1, shadowBias: {}, shadowNormalBias: {}, shadowRadius: {}, shadowMapSize: {} } }, directionalShadowMap: { value: [] }, directionalShadowMatrix: { value: [] }, spotLights: { value: [], properties: { color: {}, position: {}, direction: {}, distance: {}, coneCos: {}, penumbraCos: {}, decay: {} } }, spotLightShadows: { value: [], properties: { shadowIntensity: 1, shadowBias: {}, shadowNormalBias: {}, shadowRadius: {}, shadowMapSize: {} } }, spotLightMap: { value: [] }, spotShadowMap: { value: [] }, spotLightMatrix: { value: [] }, pointLights: { value: [], properties: { color: {}, position: {}, decay: {}, distance: {} } }, pointLightShadows: { value: [], properties: { shadowIntensity: 1, shadowBias: {}, shadowNormalBias: {}, shadowRadius: {}, shadowMapSize: {}, shadowCameraNear: {}, shadowCameraFar: {} } }, pointShadowMap: { value: [] }, pointShadowMatrix: { value: [] }, hemisphereLights: { value: [], properties: { direction: {}, skyColor: {}, groundColor: {} } }, rectAreaLights: { value: [], properties: { color: {}, position: {}, width: {}, height: {} } }, ltc_1: { value: null }, ltc_2: { value: null } }, points: { diffuse: { value: new pn(16777215) }, opacity: { value: 1 }, size: { value: 1 }, scale: { value: 1 }, map: { value: null }, alphaMap: { value: null }, alphaMapTransform: { value: new _s() }, alphaTest: { value: 0 }, uvTransform: { value: new _s() } }, sprite: { diffuse: { value: new pn(16777215) }, opacity: { value: 1 }, center: { value: new bs(0.5, 0.5) }, rotation: { value: 0 }, map: { value: null }, mapTransform: { value: new _s() }, alphaMap: { value: null }, alphaMapTransform: { value: new _s() }, alphaTest: { value: 0 } } };
var Vn2 = { basic: { uniforms: na([Hn2.common, Hn2.specularmap, Hn2.envmap, Hn2.aomap, Hn2.lightmap, Hn2.fog]), vertexShader: Gn2.meshbasic_vert, fragmentShader: Gn2.meshbasic_frag }, lambert: { uniforms: na([Hn2.common, Hn2.specularmap, Hn2.envmap, Hn2.aomap, Hn2.lightmap, Hn2.emissivemap, Hn2.bumpmap, Hn2.normalmap, Hn2.displacementmap, Hn2.fog, Hn2.lights, { emissive: { value: new pn(0) } }]), vertexShader: Gn2.meshlambert_vert, fragmentShader: Gn2.meshlambert_frag }, phong: { uniforms: na([Hn2.common, Hn2.specularmap, Hn2.envmap, Hn2.aomap, Hn2.lightmap, Hn2.emissivemap, Hn2.bumpmap, Hn2.normalmap, Hn2.displacementmap, Hn2.fog, Hn2.lights, { emissive: { value: new pn(0) }, specular: { value: new pn(1118481) }, shininess: { value: 30 } }]), vertexShader: Gn2.meshphong_vert, fragmentShader: Gn2.meshphong_frag }, standard: { uniforms: na([Hn2.common, Hn2.envmap, Hn2.aomap, Hn2.lightmap, Hn2.emissivemap, Hn2.bumpmap, Hn2.normalmap, Hn2.displacementmap, Hn2.roughnessmap, Hn2.metalnessmap, Hn2.fog, Hn2.lights, { emissive: { value: new pn(0) }, roughness: { value: 1 }, metalness: { value: 0 }, envMapIntensity: { value: 1 } }]), vertexShader: Gn2.meshphysical_vert, fragmentShader: Gn2.meshphysical_frag }, toon: { uniforms: na([Hn2.common, Hn2.aomap, Hn2.lightmap, Hn2.emissivemap, Hn2.bumpmap, Hn2.normalmap, Hn2.displacementmap, Hn2.gradientmap, Hn2.fog, Hn2.lights, { emissive: { value: new pn(0) } }]), vertexShader: Gn2.meshtoon_vert, fragmentShader: Gn2.meshtoon_frag }, matcap: { uniforms: na([Hn2.common, Hn2.bumpmap, Hn2.normalmap, Hn2.displacementmap, Hn2.fog, { matcap: { value: null } }]), vertexShader: Gn2.meshmatcap_vert, fragmentShader: Gn2.meshmatcap_frag }, points: { uniforms: na([Hn2.points, Hn2.fog]), vertexShader: Gn2.points_vert, fragmentShader: Gn2.points_frag }, dashed: { uniforms: na([Hn2.common, Hn2.fog, { scale: { value: 1 }, dashSize: { value: 1 }, totalSize: { value: 2 } }]), vertexShader: Gn2.linedashed_vert, fragmentShader: Gn2.linedashed_frag }, depth: { uniforms: na([Hn2.common, Hn2.displacementmap]), vertexShader: Gn2.depth_vert, fragmentShader: Gn2.depth_frag }, normal: { uniforms: na([Hn2.common, Hn2.bumpmap, Hn2.normalmap, Hn2.displacementmap, { opacity: { value: 1 } }]), vertexShader: Gn2.meshnormal_vert, fragmentShader: Gn2.meshnormal_frag }, sprite: { uniforms: na([Hn2.sprite, Hn2.fog]), vertexShader: Gn2.sprite_vert, fragmentShader: Gn2.sprite_frag }, background: { uniforms: { uvTransform: { value: new _s() }, t2D: { value: null }, backgroundIntensity: { value: 1 } }, vertexShader: Gn2.background_vert, fragmentShader: Gn2.background_frag }, backgroundCube: { uniforms: { envMap: { value: null }, flipEnvMap: { value: -1 }, backgroundBlurriness: { value: 0 }, backgroundIntensity: { value: 1 }, backgroundRotation: { value: new _s() } }, vertexShader: Gn2.backgroundCube_vert, fragmentShader: Gn2.backgroundCube_frag }, cube: { uniforms: { tCube: { value: null }, tFlip: { value: -1 }, opacity: { value: 1 } }, vertexShader: Gn2.cube_vert, fragmentShader: Gn2.cube_frag }, equirect: { uniforms: { tEquirect: { value: null } }, vertexShader: Gn2.equirect_vert, fragmentShader: Gn2.equirect_frag }, distance: { uniforms: na([Hn2.common, Hn2.displacementmap, { referencePosition: { value: new ws() }, nearDistance: { value: 1 }, farDistance: { value: 1e3 } }]), vertexShader: Gn2.distance_vert, fragmentShader: Gn2.distance_frag }, shadow: { uniforms: na([Hn2.lights, Hn2.fog, { color: { value: new pn(0) }, opacity: { value: 1 } }]), vertexShader: Gn2.shadow_vert, fragmentShader: Gn2.shadow_frag } };
Vn2.physical = { uniforms: na([Vn2.standard.uniforms, { clearcoat: { value: 0 }, clearcoatMap: { value: null }, clearcoatMapTransform: { value: new _s() }, clearcoatNormalMap: { value: null }, clearcoatNormalMapTransform: { value: new _s() }, clearcoatNormalScale: { value: new bs(1, 1) }, clearcoatRoughness: { value: 0 }, clearcoatRoughnessMap: { value: null }, clearcoatRoughnessMapTransform: { value: new _s() }, dispersion: { value: 0 }, iridescence: { value: 0 }, iridescenceMap: { value: null }, iridescenceMapTransform: { value: new _s() }, iridescenceIOR: { value: 1.3 }, iridescenceThicknessMinimum: { value: 100 }, iridescenceThicknessMaximum: { value: 400 }, iridescenceThicknessMap: { value: null }, iridescenceThicknessMapTransform: { value: new _s() }, sheen: { value: 0 }, sheenColor: { value: new pn(0) }, sheenColorMap: { value: null }, sheenColorMapTransform: { value: new _s() }, sheenRoughness: { value: 1 }, sheenRoughnessMap: { value: null }, sheenRoughnessMapTransform: { value: new _s() }, transmission: { value: 0 }, transmissionMap: { value: null }, transmissionMapTransform: { value: new _s() }, transmissionSamplerSize: { value: new bs() }, transmissionSamplerMap: { value: null }, thickness: { value: 0 }, thicknessMap: { value: null }, thicknessMapTransform: { value: new _s() }, attenuationDistance: { value: 0 }, attenuationColor: { value: new pn(0) }, specularColor: { value: new pn(1, 1, 1) }, specularColorMap: { value: null }, specularColorMapTransform: { value: new _s() }, specularIntensity: { value: 1 }, specularIntensityMap: { value: null }, specularIntensityMapTransform: { value: new _s() }, anisotropyVector: { value: new bs() }, anisotropyMap: { value: null }, anisotropyMapTransform: { value: new _s() } }]), vertexShader: Gn2.meshphysical_vert, fragmentShader: Gn2.meshphysical_frag };
var Wn2 = { r: 0, b: 0, g: 0 };
var kn2 = new Br();
var zn2 = new vr();
function Xn2(e2, t2, i2, r2, u2, f2, v2) {
  const E2 = new pn(0);
  let S2, T2, M2 = true === f2 ? 0 : 1, x2 = null, A2 = 0, R2 = null;
  function b2(e3) {
    let n2 = true === e3.isScene ? e3.background : null;
    if (n2 && n2.isTexture) {
      n2 = (e3.backgroundBlurriness > 0 ? i2 : t2).get(n2);
    }
    return n2;
  }
  function C2(t3, n2) {
    t3.getRGB(Wn2, aa(e2)), r2.buffers.color.setClear(Wn2.r, Wn2.g, Wn2.b, n2, v2);
  }
  return { getClearColor: function() {
    return E2;
  }, setClearColor: function(e3, t3 = 1) {
    E2.set(e3), M2 = t3, C2(E2, M2);
  }, getClearAlpha: function() {
    return M2;
  }, setClearAlpha: function(e3) {
    M2 = e3, C2(E2, M2);
  }, render: function(t3) {
    let n2 = false;
    const i3 = b2(t3);
    null === i3 ? C2(E2, M2) : i3 && i3.isColor && (C2(i3, 1), n2 = true);
    const a2 = e2.xr.getEnvironmentBlendMode();
    "additive" === a2 ? r2.buffers.color.setClear(0, 0, 0, 1, v2) : "alpha-blend" === a2 && r2.buffers.color.setClear(0, 0, 0, 0, v2), (e2.autoClear || n2) && (r2.buffers.depth.setTest(true), r2.buffers.depth.setMask(true), r2.buffers.color.setMask(true), e2.clear(e2.autoClearColor, e2.autoClearDepth, e2.autoClearStencil));
  }, addToRenderList: function(t3, n2) {
    const i3 = b2(n2);
    i3 && (i3.isCubeTexture || i3.mapping === dt) ? (void 0 === T2 && (T2 = new ea(new sa(1, 1, 1), new ha({ name: "BackgroundCubeMaterial", uniforms: ra(Vn2.backgroundCube.uniforms), vertexShader: Vn2.backgroundCube.vertexShader, fragmentShader: Vn2.backgroundCube.fragmentShader, side: d, depthTest: false, depthWrite: false, fog: false, allowOverride: false })), T2.geometry.deleteAttribute("normal"), T2.geometry.deleteAttribute("uv"), T2.onBeforeRender = function(e3, t4, n3) {
      this.matrixWorld.copyPosition(n3.matrixWorld);
    }, Object.defineProperty(T2.material, "envMap", { get: function() {
      return this.uniforms.envMap.value;
    } }), u2.update(T2)), kn2.copy(n2.backgroundRotation), kn2.x *= -1, kn2.y *= -1, kn2.z *= -1, i3.isCubeTexture && false === i3.isRenderTargetTexture && (kn2.y *= -1, kn2.z *= -1), T2.material.uniforms.envMap.value = i3, T2.material.uniforms.flipEnvMap.value = i3.isCubeTexture && false === i3.isRenderTargetTexture ? -1 : 1, T2.material.uniforms.backgroundBlurriness.value = n2.backgroundBlurriness, T2.material.uniforms.backgroundIntensity.value = n2.backgroundIntensity, T2.material.uniforms.backgroundRotation.value.setFromMatrix4(zn2.makeRotationFromEuler(kn2)), T2.material.toneMapped = Is.getTransfer(i3.colorSpace) !== ii, x2 === i3 && A2 === i3.version && R2 === e2.toneMapping || (T2.material.needsUpdate = true, x2 = i3, A2 = i3.version, R2 = e2.toneMapping), T2.layers.enableAll(), t3.unshift(T2, T2.geometry, T2.material, 0, 0, null)) : i3 && i3.isTexture && (void 0 === S2 && (S2 = new ea(new El(2, 2), new ha({ name: "BackgroundMaterial", uniforms: ra(Vn2.background.uniforms), vertexShader: Vn2.background.vertexShader, fragmentShader: Vn2.background.fragmentShader, side: u, depthTest: false, depthWrite: false, fog: false, allowOverride: false })), S2.geometry.deleteAttribute("normal"), Object.defineProperty(S2.material, "map", { get: function() {
      return this.uniforms.t2D.value;
    } }), u2.update(S2)), S2.material.uniforms.t2D.value = i3, S2.material.uniforms.backgroundIntensity.value = n2.backgroundIntensity, S2.material.toneMapped = Is.getTransfer(i3.colorSpace) !== ii, true === i3.matrixAutoUpdate && i3.updateMatrix(), S2.material.uniforms.uvTransform.value.copy(i3.matrix), x2 === i3 && A2 === i3.version && R2 === e2.toneMapping || (S2.material.needsUpdate = true, x2 = i3, A2 = i3.version, R2 = e2.toneMapping), S2.layers.enableAll(), t3.unshift(S2, S2.geometry, S2.material, 0, 0, null));
  }, dispose: function() {
    void 0 !== T2 && (T2.geometry.dispose(), T2.material.dispose(), T2 = void 0), void 0 !== S2 && (S2.geometry.dispose(), S2.material.dispose(), S2 = void 0);
  } };
}
function Yn2(e2, t2) {
  const n2 = e2.getParameter(e2.MAX_VERTEX_ATTRIBS), i2 = {}, r2 = c2(null);
  let a2 = r2, o2 = false;
  function s2(t3) {
    return e2.bindVertexArray(t3);
  }
  function l2(t3) {
    return e2.deleteVertexArray(t3);
  }
  function c2(e3) {
    const t3 = [], i3 = [], r3 = [];
    for (let e4 = 0; e4 < n2; e4++) t3[e4] = 0, i3[e4] = 0, r3[e4] = 0;
    return { geometry: null, program: null, wireframe: false, newAttributes: t3, enabledAttributes: i3, attributeDivisors: r3, object: e3, attributes: {}, index: null };
  }
  function d2() {
    const e3 = a2.newAttributes;
    for (let t3 = 0, n3 = e3.length; t3 < n3; t3++) e3[t3] = 0;
  }
  function u2(e3) {
    f2(e3, 0);
  }
  function f2(t3, n3) {
    const i3 = a2.newAttributes, r3 = a2.enabledAttributes, o3 = a2.attributeDivisors;
    i3[t3] = 1, 0 === r3[t3] && (e2.enableVertexAttribArray(t3), r3[t3] = 1), o3[t3] !== n3 && (e2.vertexAttribDivisor(t3, n3), o3[t3] = n3);
  }
  function p2() {
    const t3 = a2.newAttributes, n3 = a2.enabledAttributes;
    for (let i3 = 0, r3 = n3.length; i3 < r3; i3++) n3[i3] !== t3[i3] && (e2.disableVertexAttribArray(i3), n3[i3] = 0);
  }
  function m2(t3, n3, i3, r3, a3, o3, s3) {
    true === s3 ? e2.vertexAttribIPointer(t3, n3, i3, a3, o3) : e2.vertexAttribPointer(t3, n3, i3, r3, a3, o3);
  }
  function h2() {
    _2(), o2 = true, a2 !== r2 && (a2 = r2, s2(a2.object));
  }
  function _2() {
    r2.geometry = null, r2.program = null, r2.wireframe = false;
  }
  return { setup: function(n3, r3, l3, h3, _3) {
    let g2 = false;
    const E2 = (function(t3, n4, r4) {
      const a3 = true === r4.wireframe;
      let o3 = i2[t3.id];
      void 0 === o3 && (o3 = {}, i2[t3.id] = o3);
      let s3 = o3[n4.id];
      void 0 === s3 && (s3 = {}, o3[n4.id] = s3);
      let l4 = s3[a3];
      void 0 === l4 && (l4 = c2(e2.createVertexArray()), s3[a3] = l4);
      return l4;
    })(h3, l3, r3);
    a2 !== E2 && (a2 = E2, s2(a2.object)), g2 = (function(e3, t3, n4, i3) {
      const r4 = a2.attributes, o3 = t3.attributes;
      let s3 = 0;
      const l4 = n4.getAttributes();
      for (const t4 in l4) {
        if (l4[t4].location >= 0) {
          const n5 = r4[t4];
          let i4 = o3[t4];
          if (void 0 === i4 && ("instanceMatrix" === t4 && e3.instanceMatrix && (i4 = e3.instanceMatrix), "instanceColor" === t4 && e3.instanceColor && (i4 = e3.instanceColor)), void 0 === n5) return true;
          if (n5.attribute !== i4) return true;
          if (i4 && n5.data !== i4.data) return true;
          s3++;
        }
      }
      return a2.attributesNum !== s3 || a2.index !== i3;
    })(n3, h3, l3, _3), g2 && (function(e3, t3, n4, i3) {
      const r4 = {}, o3 = t3.attributes;
      let s3 = 0;
      const l4 = n4.getAttributes();
      for (const t4 in l4) {
        if (l4[t4].location >= 0) {
          let n5 = o3[t4];
          void 0 === n5 && ("instanceMatrix" === t4 && e3.instanceMatrix && (n5 = e3.instanceMatrix), "instanceColor" === t4 && e3.instanceColor && (n5 = e3.instanceColor));
          const i4 = {};
          i4.attribute = n5, n5 && n5.data && (i4.data = n5.data), r4[t4] = i4, s3++;
        }
      }
      a2.attributes = r4, a2.attributesNum = s3, a2.index = i3;
    })(n3, h3, l3, _3), null !== _3 && t2.update(_3, e2.ELEMENT_ARRAY_BUFFER), (g2 || o2) && (o2 = false, (function(n4, i3, r4, a3) {
      d2();
      const o3 = a3.attributes, s3 = r4.getAttributes(), l4 = i3.defaultAttributeValues;
      for (const i4 in s3) {
        const r5 = s3[i4];
        if (r5.location >= 0) {
          let s4 = o3[i4];
          if (void 0 === s4 && ("instanceMatrix" === i4 && n4.instanceMatrix && (s4 = n4.instanceMatrix), "instanceColor" === i4 && n4.instanceColor && (s4 = n4.instanceColor)), void 0 !== s4) {
            const i5 = s4.normalized, o4 = s4.itemSize, l5 = t2.get(s4);
            if (void 0 === l5) continue;
            const c3 = l5.buffer, d3 = l5.type, p3 = l5.bytesPerElement, h4 = d3 === e2.INT || d3 === e2.UNSIGNED_INT || s4.gpuType === Bt;
            if (s4.isInterleavedBufferAttribute) {
              const t3 = s4.data, l6 = t3.stride, _4 = s4.offset;
              if (t3.isInstancedInterleavedBuffer) {
                for (let e3 = 0; e3 < r5.locationSize; e3++) f2(r5.location + e3, t3.meshPerAttribute);
                true !== n4.isInstancedMesh && void 0 === a3._maxInstanceCount && (a3._maxInstanceCount = t3.meshPerAttribute * t3.count);
              } else for (let e3 = 0; e3 < r5.locationSize; e3++) u2(r5.location + e3);
              e2.bindBuffer(e2.ARRAY_BUFFER, c3);
              for (let e3 = 0; e3 < r5.locationSize; e3++) m2(r5.location + e3, o4 / r5.locationSize, d3, i5, l6 * p3, (_4 + o4 / r5.locationSize * e3) * p3, h4);
            } else {
              if (s4.isInstancedBufferAttribute) {
                for (let e3 = 0; e3 < r5.locationSize; e3++) f2(r5.location + e3, s4.meshPerAttribute);
                true !== n4.isInstancedMesh && void 0 === a3._maxInstanceCount && (a3._maxInstanceCount = s4.meshPerAttribute * s4.count);
              } else for (let e3 = 0; e3 < r5.locationSize; e3++) u2(r5.location + e3);
              e2.bindBuffer(e2.ARRAY_BUFFER, c3);
              for (let e3 = 0; e3 < r5.locationSize; e3++) m2(r5.location + e3, o4 / r5.locationSize, d3, i5, o4 * p3, o4 / r5.locationSize * e3 * p3, h4);
            }
          } else if (void 0 !== l4) {
            const t3 = l4[i4];
            if (void 0 !== t3) switch (t3.length) {
              case 2:
                e2.vertexAttrib2fv(r5.location, t3);
                break;
              case 3:
                e2.vertexAttrib3fv(r5.location, t3);
                break;
              case 4:
                e2.vertexAttrib4fv(r5.location, t3);
                break;
              default:
                e2.vertexAttrib1fv(r5.location, t3);
            }
          }
        }
      }
      p2();
    })(n3, r3, l3, h3), null !== _3 && e2.bindBuffer(e2.ELEMENT_ARRAY_BUFFER, t2.get(_3).buffer));
  }, reset: h2, resetDefaultState: _2, dispose: function() {
    h2();
    for (const e3 in i2) {
      const t3 = i2[e3];
      for (const e4 in t3) {
        const n3 = t3[e4];
        for (const e5 in n3) l2(n3[e5].object), delete n3[e5];
        delete t3[e4];
      }
      delete i2[e3];
    }
  }, releaseStatesOfGeometry: function(e3) {
    if (void 0 === i2[e3.id]) return;
    const t3 = i2[e3.id];
    for (const e4 in t3) {
      const n3 = t3[e4];
      for (const e5 in n3) l2(n3[e5].object), delete n3[e5];
      delete t3[e4];
    }
    delete i2[e3.id];
  }, releaseStatesOfProgram: function(e3) {
    for (const t3 in i2) {
      const n3 = i2[t3];
      if (void 0 === n3[e3.id]) continue;
      const r3 = n3[e3.id];
      for (const e4 in r3) l2(r3[e4].object), delete r3[e4];
      delete n3[e3.id];
    }
  }, initAttributes: d2, enableAttribute: u2, disableUnusedAttributes: p2 };
}
function Kn2(e2, t2, n2) {
  let i2;
  function r2(t3, r3, a2) {
    0 !== a2 && (e2.drawArraysInstanced(i2, t3, r3, a2), n2.update(r3, i2, a2));
  }
  this.setMode = function(e3) {
    i2 = e3;
  }, this.render = function(t3, r3) {
    e2.drawArrays(i2, t3, r3), n2.update(r3, i2, 1);
  }, this.renderInstances = r2, this.renderMultiDraw = function(e3, r3, a2) {
    if (0 === a2) return;
    t2.get("WEBGL_multi_draw").multiDrawArraysWEBGL(i2, e3, 0, r3, 0, a2);
    let o2 = 0;
    for (let e4 = 0; e4 < a2; e4++) o2 += r3[e4];
    n2.update(o2, i2, 1);
  }, this.renderMultiDrawInstances = function(e3, a2, o2, s2) {
    if (0 === o2) return;
    const l2 = t2.get("WEBGL_multi_draw");
    if (null === l2) for (let t3 = 0; t3 < e3.length; t3++) r2(e3[t3], a2[t3], s2[t3]);
    else {
      l2.multiDrawArraysInstancedWEBGL(i2, e3, 0, a2, 0, s2, 0, o2);
      let t3 = 0;
      for (let e4 = 0; e4 < o2; e4++) t3 += a2[e4] * s2[e4];
      n2.update(t3, i2, 1);
    }
  };
}
function qn2(e2, t2, n2, i2) {
  let r2;
  function a2(t3) {
    if ("highp" === t3) {
      if (e2.getShaderPrecisionFormat(e2.VERTEX_SHADER, e2.HIGH_FLOAT).precision > 0 && e2.getShaderPrecisionFormat(e2.FRAGMENT_SHADER, e2.HIGH_FLOAT).precision > 0) return "highp";
      t3 = "mediump";
    }
    return "mediump" === t3 && e2.getShaderPrecisionFormat(e2.VERTEX_SHADER, e2.MEDIUM_FLOAT).precision > 0 && e2.getShaderPrecisionFormat(e2.FRAGMENT_SHADER, e2.MEDIUM_FLOAT).precision > 0 ? "mediump" : "lowp";
  }
  let o2 = void 0 !== n2.precision ? n2.precision : "highp";
  const s2 = a2(o2);
  s2 !== o2 && (ss("WebGLRenderer:", o2, "not supported, using", s2, "instead."), o2 = s2);
  return { isWebGL2: true, getMaxAnisotropy: function() {
    if (void 0 !== r2) return r2;
    if (true === t2.has("EXT_texture_filter_anisotropic")) {
      const n3 = t2.get("EXT_texture_filter_anisotropic");
      r2 = e2.getParameter(n3.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
    } else r2 = 0;
    return r2;
  }, getMaxPrecision: a2, textureFormatReadable: function(t3) {
    return t3 === Dt || i2.convert(t3) === e2.getParameter(e2.IMPLEMENTATION_COLOR_READ_FORMAT);
  }, textureTypeReadable: function(n3) {
    const r3 = n3 === Pt && (t2.has("EXT_color_buffer_half_float") || t2.has("EXT_color_buffer_float"));
    return !(n3 !== Tt && i2.convert(n3) !== e2.getParameter(e2.IMPLEMENTATION_COLOR_READ_TYPE) && n3 !== Ot && !r3);
  }, precision: o2, logarithmicDepthBuffer: true === n2.logarithmicDepthBuffer, reversedDepthBuffer: true === n2.reversedDepthBuffer && t2.has("EXT_clip_control"), maxTextures: e2.getParameter(e2.MAX_TEXTURE_IMAGE_UNITS), maxVertexTextures: e2.getParameter(e2.MAX_VERTEX_TEXTURE_IMAGE_UNITS), maxTextureSize: e2.getParameter(e2.MAX_TEXTURE_SIZE), maxCubemapSize: e2.getParameter(e2.MAX_CUBE_MAP_TEXTURE_SIZE), maxAttributes: e2.getParameter(e2.MAX_VERTEX_ATTRIBS), maxVertexUniforms: e2.getParameter(e2.MAX_VERTEX_UNIFORM_VECTORS), maxVaryings: e2.getParameter(e2.MAX_VARYING_VECTORS), maxFragmentUniforms: e2.getParameter(e2.MAX_FRAGMENT_UNIFORM_VECTORS), maxSamples: e2.getParameter(e2.MAX_SAMPLES), samples: e2.getParameter(e2.SAMPLES) };
}
function jn2(t2) {
  const n2 = this;
  let i2 = null, r2 = 0, a2 = false, o2 = false;
  const s2 = new vo(), l2 = new _s(), c2 = { value: null, needsUpdate: false };
  function d2(e2, t3, i3, r3) {
    const a3 = null !== e2 ? e2.length : 0;
    let o3 = null;
    if (0 !== a3) {
      if (o3 = c2.value, true !== r3 || null === o3) {
        const n3 = i3 + 4 * a3, r4 = t3.matrixWorldInverse;
        l2.getNormalMatrix(r4), (null === o3 || o3.length < n3) && (o3 = new Float32Array(n3));
        for (let t4 = 0, n4 = i3; t4 !== a3; ++t4, n4 += 4) s2.copy(e2[t4]).applyMatrix4(r4, l2), s2.normal.toArray(o3, n4), o3[n4 + 3] = s2.constant;
      }
      c2.value = o3, c2.needsUpdate = true;
    }
    return n2.numPlanes = a3, n2.numIntersection = 0, o3;
  }
  this.uniform = c2, this.numPlanes = 0, this.numIntersection = 0, this.init = function(e2, t3) {
    const n3 = 0 !== e2.length || t3 || 0 !== r2 || a2;
    return a2 = t3, r2 = e2.length, n3;
  }, this.beginShadows = function() {
    o2 = true, d2(null);
  }, this.endShadows = function() {
    o2 = false;
  }, this.setGlobalState = function(e2, t3) {
    i2 = d2(e2, t3, 0);
  }, this.setState = function(e2, s3, l3) {
    const u2 = e2.clippingPlanes, f2 = e2.clipIntersection, p2 = e2.clipShadows, m2 = t2.get(e2);
    if (!a2 || null === u2 || 0 === u2.length || o2 && !p2) o2 ? d2(null) : (function() {
      c2.value !== i2 && (c2.value = i2, c2.needsUpdate = r2 > 0);
      n2.numPlanes = r2, n2.numIntersection = 0;
    })();
    else {
      const e3 = o2 ? 0 : r2, t3 = 4 * e3;
      let n3 = m2.clippingState || null;
      c2.value = n3, n3 = d2(u2, s3, t3, l3);
      for (let e4 = 0; e4 !== t3; ++e4) n3[e4] = i2[e4];
      m2.clippingState = n3, this.numIntersection = f2 ? this.numPlanes : 0, this.numPlanes += e3;
    }
  };
}
function Zn2(e2) {
  let t2 = /* @__PURE__ */ new WeakMap();
  function n2(e3, t3) {
    return t3 === ct ? e3.mapping = ht : t3 === ut && (e3.mapping = lt), e3;
  }
  function i2(e3) {
    const n3 = e3.target;
    n3.removeEventListener("dispose", i2);
    const r2 = t2.get(n3);
    void 0 !== r2 && (t2.delete(n3), r2.dispose());
  }
  return { get: function(r2) {
    if (r2 && r2.isTexture) {
      const a2 = r2.mapping;
      if (a2 === ct || a2 === ut) {
        if (t2.has(r2)) {
          return n2(t2.get(r2).texture, r2.mapping);
        }
        {
          const a3 = r2.image;
          if (a3 && a3.height > 0) {
            const o2 = new fa(a3.height);
            return o2.fromEquirectangularTexture(e2, r2), t2.set(r2, o2), r2.addEventListener("dispose", i2), n2(o2.texture, r2.mapping);
          }
          return null;
        }
      }
    }
    return r2;
  }, dispose: function() {
    t2 = /* @__PURE__ */ new WeakMap();
  } };
}
var $n2 = [0.125, 0.215, 0.35, 0.446, 0.526, 0.582];
var Qn2 = 20;
var Jn2 = new $c();
var ei2 = new pn();
var ti2 = null;
var ni2 = 0;
var ii2 = 0;
var ri2 = false;
var ai2 = new ws();
var oi2 = class {
  constructor(e2) {
    this._renderer = e2, this._pingPongRenderTarget = null, this._lodMax = 0, this._cubeSize = 0, this._sizeLods = [], this._sigmas = [], this._lodMeshes = [], this._backgroundBox = null, this._cubemapMaterial = null, this._equirectMaterial = null, this._blurMaterial = null, this._ggxMaterial = null;
  }
  fromScene(e2, t2 = 0, n2 = 0.1, i2 = 100, r2 = {}) {
    const { size: a2 = 256, position: o2 = ai2 } = r2;
    ti2 = this._renderer.getRenderTarget(), ni2 = this._renderer.getActiveCubeFace(), ii2 = this._renderer.getActiveMipmapLevel(), ri2 = this._renderer.xr.enabled, this._renderer.xr.enabled = false, this._setSize(a2);
    const s2 = this._allocateTargets();
    return s2.depthBuffer = true, this._sceneToCubeUV(e2, n2, i2, s2, o2), t2 > 0 && this._blur(s2, 0, 0, t2), this._applyPMREM(s2), this._cleanup(s2), s2;
  }
  fromEquirectangular(e2, t2 = null) {
    return this._fromTexture(e2, t2);
  }
  fromCubemap(e2, t2 = null) {
    return this._fromTexture(e2, t2);
  }
  compileCubemapShader() {
    null === this._cubemapMaterial && (this._cubemapMaterial = di2(), this._compileMaterial(this._cubemapMaterial));
  }
  compileEquirectangularShader() {
    null === this._equirectMaterial && (this._equirectMaterial = ci2(), this._compileMaterial(this._equirectMaterial));
  }
  dispose() {
    this._dispose(), null !== this._cubemapMaterial && this._cubemapMaterial.dispose(), null !== this._equirectMaterial && this._equirectMaterial.dispose(), null !== this._backgroundBox && (this._backgroundBox.geometry.dispose(), this._backgroundBox.material.dispose());
  }
  _setSize(e2) {
    this._lodMax = Math.floor(Math.log2(e2)), this._cubeSize = Math.pow(2, this._lodMax);
  }
  _dispose() {
    null !== this._blurMaterial && this._blurMaterial.dispose(), null !== this._ggxMaterial && this._ggxMaterial.dispose(), null !== this._pingPongRenderTarget && this._pingPongRenderTarget.dispose();
    for (let e2 = 0; e2 < this._lodMeshes.length; e2++) this._lodMeshes[e2].geometry.dispose();
  }
  _cleanup(e2) {
    this._renderer.setRenderTarget(ti2, ni2, ii2), this._renderer.xr.enabled = ri2, e2.scissorTest = false, li2(e2, 0, 0, e2.width, e2.height);
  }
  _fromTexture(e2, t2) {
    e2.mapping === ht || e2.mapping === lt ? this._setSize(0 === e2.image.length ? 16 : e2.image[0].width || e2.image[0].image.width) : this._setSize(e2.image.width / 4), ti2 = this._renderer.getRenderTarget(), ni2 = this._renderer.getActiveCubeFace(), ii2 = this._renderer.getActiveMipmapLevel(), ri2 = this._renderer.xr.enabled, this._renderer.xr.enabled = false;
    const n2 = t2 || this._allocateTargets();
    return this._textureToCubeUV(e2, n2), this._applyPMREM(n2), this._cleanup(n2), n2;
  }
  _allocateTargets() {
    const e2 = 3 * Math.max(this._cubeSize, 112), t2 = 4 * this._cubeSize, n2 = { magFilter: wt, minFilter: wt, generateMipmaps: false, type: Pt, format: Dt, colorSpace: ti, depthBuffer: false }, i2 = si2(e2, t2, n2);
    if (null === this._pingPongRenderTarget || this._pingPongRenderTarget.width !== e2 || this._pingPongRenderTarget.height !== t2) {
      null !== this._pingPongRenderTarget && this._dispose(), this._pingPongRenderTarget = si2(e2, t2, n2);
      const { _lodMax: i3 } = this;
      ({ lodMeshes: this._lodMeshes, sizeLods: this._sizeLods, sigmas: this._sigmas } = (function(e3) {
        const t3 = [], n3 = [], i4 = [];
        let r2 = e3;
        const a2 = e3 - 4 + 1 + $n2.length;
        for (let s2 = 0; s2 < a2; s2++) {
          const a3 = Math.pow(2, r2);
          t3.push(a3);
          let l2 = 1 / a3;
          s2 > e3 - 4 ? l2 = $n2[s2 - e3 + 4 - 1] : 0 === s2 && (l2 = 0), n3.push(l2);
          const c2 = 1 / (a3 - 2), d2 = -c2, u2 = 1 + c2, f2 = [d2, d2, u2, d2, u2, u2, d2, d2, u2, u2, d2, u2], p2 = 6, m2 = 6, h2 = 3, _2 = 2, g2 = 1, v2 = new Float32Array(h2 * m2 * p2), E2 = new Float32Array(_2 * m2 * p2), S2 = new Float32Array(g2 * m2 * p2);
          for (let e4 = 0; e4 < p2; e4++) {
            const t4 = e4 % 3 * 2 / 3 - 1, n4 = e4 > 2 ? 0 : -1, i5 = [t4, n4, 0, t4 + 2 / 3, n4, 0, t4 + 2 / 3, n4 + 1, 0, t4, n4, 0, t4 + 2 / 3, n4 + 1, 0, t4, n4 + 1, 0];
            v2.set(i5, h2 * m2 * e4), E2.set(f2, _2 * m2 * e4);
            const r3 = [e4, e4, e4, e4, e4, e4];
            S2.set(r3, g2 * m2 * e4);
          }
          const T2 = new Wn();
          T2.setAttribute("position", new Tn(v2, h2)), T2.setAttribute("uv", new Tn(E2, _2)), T2.setAttribute("faceIndex", new Tn(S2, g2)), i4.push(new ea(T2, null)), r2 > 4 && r2--;
        }
        return { lodMeshes: i4, sizeLods: t3, sigmas: n3 };
      })(i3)), this._blurMaterial = (function(e3, t3, n3) {
        const i4 = new Float32Array(Qn2), a2 = new ws(0, 1, 0), o2 = new ha({ name: "SphericalGaussianBlur", defines: { n: Qn2, CUBEUV_TEXEL_WIDTH: 1 / t3, CUBEUV_TEXEL_HEIGHT: 1 / n3, CUBEUV_MAX_MIP: `${e3}.0` }, uniforms: { envMap: { value: null }, samples: { value: 1 }, weights: { value: i4 }, latitudinal: { value: false }, dTheta: { value: 0 }, mipInt: { value: 0 }, poleAxis: { value: a2 } }, vertexShader: ui2(), fragmentShader: "\n\n			precision mediump float;\n			precision mediump int;\n\n			varying vec3 vOutputDirection;\n\n			uniform sampler2D envMap;\n			uniform int samples;\n			uniform float weights[ n ];\n			uniform bool latitudinal;\n			uniform float dTheta;\n			uniform float mipInt;\n			uniform vec3 poleAxis;\n\n			#define ENVMAP_TYPE_CUBE_UV\n			#include <cube_uv_reflection_fragment>\n\n			vec3 getSample( float theta, vec3 axis ) {\n\n				float cosTheta = cos( theta );\n				// Rodrigues' axis-angle rotation\n				vec3 sampleDirection = vOutputDirection * cosTheta\n					+ cross( axis, vOutputDirection ) * sin( theta )\n					+ axis * dot( axis, vOutputDirection ) * ( 1.0 - cosTheta );\n\n				return bilinearCubeUV( envMap, sampleDirection, mipInt );\n\n			}\n\n			void main() {\n\n				vec3 axis = latitudinal ? poleAxis : cross( poleAxis, vOutputDirection );\n\n				if ( all( equal( axis, vec3( 0.0 ) ) ) ) {\n\n					axis = vec3( vOutputDirection.z, 0.0, - vOutputDirection.x );\n\n				}\n\n				axis = normalize( axis );\n\n				gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 );\n				gl_FragColor.rgb += weights[ 0 ] * getSample( 0.0, axis );\n\n				for ( int i = 1; i < n; i++ ) {\n\n					if ( i >= samples ) {\n\n						break;\n\n					}\n\n					float theta = dTheta * float( i );\n					gl_FragColor.rgb += weights[ i ] * getSample( -1.0 * theta, axis );\n					gl_FragColor.rgb += weights[ i ] * getSample( theta, axis );\n\n				}\n\n			}\n		", blending: m, depthTest: false, depthWrite: false });
        return o2;
      })(i3, e2, t2), this._ggxMaterial = (function(e3, t3, n3) {
        const i4 = new ha({ name: "PMREMGGXConvolution", defines: { GGX_SAMPLES: 256, CUBEUV_TEXEL_WIDTH: 1 / t3, CUBEUV_TEXEL_HEIGHT: 1 / n3, CUBEUV_MAX_MIP: `${e3}.0` }, uniforms: { envMap: { value: null }, roughness: { value: 0 }, mipInt: { value: 0 } }, vertexShader: ui2(), fragmentShader: '\n\n			precision highp float;\n			precision highp int;\n\n			varying vec3 vOutputDirection;\n\n			uniform sampler2D envMap;\n			uniform float roughness;\n			uniform float mipInt;\n\n			#define ENVMAP_TYPE_CUBE_UV\n			#include <cube_uv_reflection_fragment>\n\n			#define PI 3.14159265359\n\n			// Van der Corput radical inverse\n			float radicalInverse_VdC(uint bits) {\n				bits = (bits << 16u) | (bits >> 16u);\n				bits = ((bits & 0x55555555u) << 1u) | ((bits & 0xAAAAAAAAu) >> 1u);\n				bits = ((bits & 0x33333333u) << 2u) | ((bits & 0xCCCCCCCCu) >> 2u);\n				bits = ((bits & 0x0F0F0F0Fu) << 4u) | ((bits & 0xF0F0F0F0u) >> 4u);\n				bits = ((bits & 0x00FF00FFu) << 8u) | ((bits & 0xFF00FF00u) >> 8u);\n				return float(bits) * 2.3283064365386963e-10; // / 0x100000000\n			}\n\n			// Hammersley sequence\n			vec2 hammersley(uint i, uint N) {\n				return vec2(float(i) / float(N), radicalInverse_VdC(i));\n			}\n\n			// GGX VNDF importance sampling (Eric Heitz 2018)\n			// "Sampling the GGX Distribution of Visible Normals"\n			// https://jcgt.org/published/0007/04/01/\n			vec3 importanceSampleGGX_VNDF(vec2 Xi, vec3 V, float roughness) {\n				float alpha = roughness * roughness;\n\n				// Section 3.2: Transform view direction to hemisphere configuration\n				vec3 Vh = normalize(vec3(alpha * V.x, alpha * V.y, V.z));\n\n				// Section 4.1: Orthonormal basis\n				float lensq = Vh.x * Vh.x + Vh.y * Vh.y;\n				vec3 T1 = lensq > 0.0 ? vec3(-Vh.y, Vh.x, 0.0) / sqrt(lensq) : vec3(1.0, 0.0, 0.0);\n				vec3 T2 = cross(Vh, T1);\n\n				// Section 4.2: Parameterization of projected area\n				float r = sqrt(Xi.x);\n				float phi = 2.0 * PI * Xi.y;\n				float t1 = r * cos(phi);\n				float t2 = r * sin(phi);\n				float s = 0.5 * (1.0 + Vh.z);\n				t2 = (1.0 - s) * sqrt(1.0 - t1 * t1) + s * t2;\n\n				// Section 4.3: Reprojection onto hemisphere\n				vec3 Nh = t1 * T1 + t2 * T2 + sqrt(max(0.0, 1.0 - t1 * t1 - t2 * t2)) * Vh;\n\n				// Section 3.4: Transform back to ellipsoid configuration\n				return normalize(vec3(alpha * Nh.x, alpha * Nh.y, max(0.0, Nh.z)));\n			}\n\n			void main() {\n				vec3 N = normalize(vOutputDirection);\n				vec3 V = N; // Assume view direction equals normal for pre-filtering\n\n				vec3 prefilteredColor = vec3(0.0);\n				float totalWeight = 0.0;\n\n				// For very low roughness, just sample the environment directly\n				if (roughness < 0.001) {\n					gl_FragColor = vec4(bilinearCubeUV(envMap, N, mipInt), 1.0);\n					return;\n				}\n\n				// Tangent space basis for VNDF sampling\n				vec3 up = abs(N.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);\n				vec3 tangent = normalize(cross(up, N));\n				vec3 bitangent = cross(N, tangent);\n\n				for(uint i = 0u; i < uint(GGX_SAMPLES); i++) {\n					vec2 Xi = hammersley(i, uint(GGX_SAMPLES));\n\n					// For PMREM, V = N, so in tangent space V is always (0, 0, 1)\n					vec3 H_tangent = importanceSampleGGX_VNDF(Xi, vec3(0.0, 0.0, 1.0), roughness);\n\n					// Transform H back to world space\n					vec3 H = normalize(tangent * H_tangent.x + bitangent * H_tangent.y + N * H_tangent.z);\n					vec3 L = normalize(2.0 * dot(V, H) * H - V);\n\n					float NdotL = max(dot(N, L), 0.0);\n\n					if(NdotL > 0.0) {\n						// Sample environment at fixed mip level\n						// VNDF importance sampling handles the distribution filtering\n						vec3 sampleColor = bilinearCubeUV(envMap, L, mipInt);\n\n						// Weight by NdotL for the split-sum approximation\n						// VNDF PDF naturally accounts for the visible microfacet distribution\n						prefilteredColor += sampleColor * NdotL;\n						totalWeight += NdotL;\n					}\n				}\n\n				if (totalWeight > 0.0) {\n					prefilteredColor = prefilteredColor / totalWeight;\n				}\n\n				gl_FragColor = vec4(prefilteredColor, 1.0);\n			}\n		', blending: m, depthTest: false, depthWrite: false });
        return i4;
      })(i3, e2, t2);
    }
    return i2;
  }
  _compileMaterial(e2) {
    const t2 = new ea(new Wn(), e2);
    this._renderer.compile(t2, Jn2);
  }
  _sceneToCubeUV(e2, t2, n2, i2, r2) {
    const a2 = new pa(90, 1, t2, n2), l2 = [1, -1, 1, 1, 1, 1], d2 = [1, 1, 1, -1, -1, -1], u2 = this._renderer, f2 = u2.autoClear, p2 = u2.toneMapping;
    u2.getClearColor(ei2), u2.toneMapping = $, u2.autoClear = false;
    u2.state.buffers.depth.getReversed() && (u2.setRenderTarget(i2), u2.clearDepth(), u2.setRenderTarget(null)), null === this._backgroundBox && (this._backgroundBox = new ea(new sa(), new fn({ name: "PMREM.Background", side: d, depthWrite: false, depthTest: false })));
    const m2 = this._backgroundBox, h2 = m2.material;
    let _2 = false;
    const g2 = e2.background;
    g2 ? g2.isColor && (h2.color.copy(g2), e2.background = null, _2 = true) : (h2.color.copy(ei2), _2 = true);
    for (let t3 = 0; t3 < 6; t3++) {
      const n3 = t3 % 3;
      0 === n3 ? (a2.up.set(0, l2[t3], 0), a2.position.set(r2.x, r2.y, r2.z), a2.lookAt(r2.x + d2[t3], r2.y, r2.z)) : 1 === n3 ? (a2.up.set(0, 0, l2[t3]), a2.position.set(r2.x, r2.y, r2.z), a2.lookAt(r2.x, r2.y + d2[t3], r2.z)) : (a2.up.set(0, l2[t3], 0), a2.position.set(r2.x, r2.y, r2.z), a2.lookAt(r2.x, r2.y, r2.z + d2[t3]));
      const o2 = this._cubeSize;
      li2(i2, n3 * o2, t3 > 2 ? o2 : 0, o2, o2), u2.setRenderTarget(i2), _2 && u2.render(m2, a2), u2.render(e2, a2);
    }
    u2.toneMapping = p2, u2.autoClear = f2, e2.background = g2;
  }
  _textureToCubeUV(e2, t2) {
    const n2 = this._renderer, i2 = e2.mapping === ht || e2.mapping === lt;
    i2 ? (null === this._cubemapMaterial && (this._cubemapMaterial = di2()), this._cubemapMaterial.uniforms.flipEnvMap.value = false === e2.isRenderTargetTexture ? -1 : 1) : null === this._equirectMaterial && (this._equirectMaterial = ci2());
    const r2 = i2 ? this._cubemapMaterial : this._equirectMaterial, a2 = this._lodMeshes[0];
    a2.material = r2;
    r2.uniforms.envMap.value = e2;
    const o2 = this._cubeSize;
    li2(t2, 0, 0, 3 * o2, 2 * o2), n2.setRenderTarget(t2), n2.render(a2, Jn2);
  }
  _applyPMREM(e2) {
    const t2 = this._renderer, n2 = t2.autoClear;
    t2.autoClear = false;
    const i2 = this._lodMeshes.length;
    for (let t3 = 1; t3 < i2; t3++) this._applyGGXFilter(e2, t3 - 1, t3);
    t2.autoClear = n2;
  }
  _applyGGXFilter(e2, t2, n2) {
    const i2 = this._renderer, r2 = this._pingPongRenderTarget, a2 = this._ggxMaterial, o2 = this._lodMeshes[n2];
    o2.material = a2;
    const s2 = a2.uniforms, l2 = n2 / (this._lodMeshes.length - 1), c2 = t2 / (this._lodMeshes.length - 1), d2 = Math.sqrt(l2 * l2 - c2 * c2) * (0 + 1.25 * l2), { _lodMax: u2 } = this, f2 = this._sizeLods[n2], p2 = 3 * f2 * (n2 > u2 - 4 ? n2 - u2 + 4 : 0), m2 = 4 * (this._cubeSize - f2);
    s2.envMap.value = e2.texture, s2.roughness.value = d2, s2.mipInt.value = u2 - t2, li2(r2, p2, m2, 3 * f2, 2 * f2), i2.setRenderTarget(r2), i2.render(o2, Jn2), s2.envMap.value = r2.texture, s2.roughness.value = 0, s2.mipInt.value = u2 - n2, li2(e2, p2, m2, 3 * f2, 2 * f2), i2.setRenderTarget(e2), i2.render(o2, Jn2);
  }
  _blur(e2, t2, n2, i2, r2) {
    const a2 = this._pingPongRenderTarget;
    this._halfBlur(e2, a2, t2, n2, i2, "latitudinal", r2), this._halfBlur(a2, e2, n2, n2, i2, "longitudinal", r2);
  }
  _halfBlur(e2, t2, n2, i2, r2, a2, o2) {
    const s2 = this._renderer, l2 = this._blurMaterial;
    "latitudinal" !== a2 && "longitudinal" !== a2 && rs("blur direction must be either latitudinal or longitudinal!");
    const c2 = this._lodMeshes[i2];
    c2.material = l2;
    const d2 = l2.uniforms, u2 = this._sizeLods[n2] - 1, f2 = isFinite(r2) ? Math.PI / (2 * u2) : 2 * Math.PI / 39, p2 = r2 / f2, m2 = isFinite(r2) ? 1 + Math.floor(3 * p2) : Qn2;
    m2 > Qn2 && ss(`sigmaRadians, ${r2}, is too large and will clip, as it requested ${m2} samples when the maximum is set to 20`);
    const h2 = [];
    let _2 = 0;
    for (let e3 = 0; e3 < Qn2; ++e3) {
      const t3 = e3 / p2, n3 = Math.exp(-t3 * t3 / 2);
      h2.push(n3), 0 === e3 ? _2 += n3 : e3 < m2 && (_2 += 2 * n3);
    }
    for (let e3 = 0; e3 < h2.length; e3++) h2[e3] = h2[e3] / _2;
    d2.envMap.value = e2.texture, d2.samples.value = m2, d2.weights.value = h2, d2.latitudinal.value = "latitudinal" === a2, o2 && (d2.poleAxis.value = o2);
    const { _lodMax: g2 } = this;
    d2.dTheta.value = f2, d2.mipInt.value = g2 - n2;
    const v2 = this._sizeLods[i2];
    li2(t2, 3 * v2 * (i2 > g2 - 4 ? i2 - g2 + 4 : 0), 4 * (this._cubeSize - v2), 3 * v2, 2 * v2), s2.setRenderTarget(t2), s2.render(c2, Jn2);
  }
};
function si2(e2, t2, n2) {
  const i2 = new Us(e2, t2, n2);
  return i2.texture.mapping = dt, i2.texture.name = "PMREM.cubeUv", i2.scissorTest = true, i2;
}
function li2(e2, t2, n2, i2, r2) {
  e2.viewport.set(t2, n2, i2, r2), e2.scissor.set(t2, n2, i2, r2);
}
function ci2() {
  return new ha({ name: "EquirectangularToCubeUV", uniforms: { envMap: { value: null } }, vertexShader: ui2(), fragmentShader: "\n\n			precision mediump float;\n			precision mediump int;\n\n			varying vec3 vOutputDirection;\n\n			uniform sampler2D envMap;\n\n			#include <common>\n\n			void main() {\n\n				vec3 outputDirection = normalize( vOutputDirection );\n				vec2 uv = equirectUv( outputDirection );\n\n				gl_FragColor = vec4( texture2D ( envMap, uv ).rgb, 1.0 );\n\n			}\n		", blending: m, depthTest: false, depthWrite: false });
}
function di2() {
  return new ha({ name: "CubemapToCubeUV", uniforms: { envMap: { value: null }, flipEnvMap: { value: -1 } }, vertexShader: ui2(), fragmentShader: "\n\n			precision mediump float;\n			precision mediump int;\n\n			uniform float flipEnvMap;\n\n			varying vec3 vOutputDirection;\n\n			uniform samplerCube envMap;\n\n			void main() {\n\n				gl_FragColor = textureCube( envMap, vec3( flipEnvMap * vOutputDirection.x, vOutputDirection.yz ) );\n\n			}\n		", blending: m, depthTest: false, depthWrite: false });
}
function ui2() {
  return "\n\n		precision mediump float;\n		precision mediump int;\n\n		attribute float faceIndex;\n\n		varying vec3 vOutputDirection;\n\n		// RH coordinate system; PMREM face-indexing convention\n		vec3 getDirection( vec2 uv, float face ) {\n\n			uv = 2.0 * uv - 1.0;\n\n			vec3 direction = vec3( uv, 1.0 );\n\n			if ( face == 0.0 ) {\n\n				direction = direction.zyx; // ( 1, v, u ) pos x\n\n			} else if ( face == 1.0 ) {\n\n				direction = direction.xzy;\n				direction.xz *= -1.0; // ( -u, 1, -v ) pos y\n\n			} else if ( face == 2.0 ) {\n\n				direction.x *= -1.0; // ( -u, v, 1 ) pos z\n\n			} else if ( face == 3.0 ) {\n\n				direction = direction.zyx;\n				direction.xz *= -1.0; // ( -1, v, -u ) neg x\n\n			} else if ( face == 4.0 ) {\n\n				direction = direction.xzy;\n				direction.xy *= -1.0; // ( -u, -1, v ) neg y\n\n			} else if ( face == 5.0 ) {\n\n				direction.z *= -1.0; // ( u, v, -1 ) neg z\n\n			}\n\n			return direction;\n\n		}\n\n		void main() {\n\n			vOutputDirection = getDirection( uv, faceIndex );\n			gl_Position = vec4( position, 1.0 );\n\n		}\n	";
}
function fi2(e2) {
  let t2 = /* @__PURE__ */ new WeakMap(), n2 = null;
  function i2(e3) {
    const n3 = e3.target;
    n3.removeEventListener("dispose", i2);
    const r2 = t2.get(n3);
    void 0 !== r2 && (t2.delete(n3), r2.dispose());
  }
  return { get: function(r2) {
    if (r2 && r2.isTexture) {
      const a2 = r2.mapping, o2 = a2 === ct || a2 === ut, s2 = a2 === ht || a2 === lt;
      if (o2 || s2) {
        let a3 = t2.get(r2);
        const l2 = void 0 !== a3 ? a3.texture.pmremVersion : 0;
        if (r2.isRenderTargetTexture && r2.pmremVersion !== l2) return null === n2 && (n2 = new oi2(e2)), a3 = o2 ? n2.fromEquirectangular(r2, a3) : n2.fromCubemap(r2, a3), a3.texture.pmremVersion = r2.pmremVersion, t2.set(r2, a3), a3.texture;
        if (void 0 !== a3) return a3.texture;
        {
          const l3 = r2.image;
          return o2 && l3 && l3.height > 0 || s2 && l3 && (function(e3) {
            let t3 = 0;
            const n3 = 6;
            for (let i3 = 0; i3 < n3; i3++) void 0 !== e3[i3] && t3++;
            return t3 === n3;
          })(l3) ? (null === n2 && (n2 = new oi2(e2)), a3 = o2 ? n2.fromEquirectangular(r2) : n2.fromCubemap(r2), a3.texture.pmremVersion = r2.pmremVersion, t2.set(r2, a3), r2.addEventListener("dispose", i2), a3.texture) : null;
        }
      }
    }
    return r2;
  }, dispose: function() {
    t2 = /* @__PURE__ */ new WeakMap(), null !== n2 && (n2.dispose(), n2 = null);
  } };
}
function pi2(e2) {
  const t2 = {};
  function n2(n3) {
    if (void 0 !== t2[n3]) return t2[n3];
    const i2 = e2.getExtension(n3);
    return t2[n3] = i2, i2;
  }
  return { has: function(e3) {
    return null !== n2(e3);
  }, init: function() {
    n2("EXT_color_buffer_float"), n2("WEBGL_clip_cull_distance"), n2("OES_texture_float_linear"), n2("EXT_color_buffer_half_float"), n2("WEBGL_multisampled_render_to_texture"), n2("WEBGL_render_shared_exponent");
  }, get: function(e3) {
    const t3 = n2(e3);
    return null === t3 && ns("WebGLRenderer: " + e3 + " extension not supported."), t3;
  } };
}
function mi2(e2, t2, n2, i2) {
  const r2 = {}, a2 = /* @__PURE__ */ new WeakMap();
  function o2(e3) {
    const s3 = e3.target;
    null !== s3.index && t2.remove(s3.index);
    for (const e4 in s3.attributes) t2.remove(s3.attributes[e4]);
    s3.removeEventListener("dispose", o2), delete r2[s3.id];
    const l2 = a2.get(s3);
    l2 && (t2.remove(l2), a2.delete(s3)), i2.releaseStatesOfGeometry(s3), true === s3.isInstancedBufferGeometry && delete s3._maxInstanceCount, n2.memory.geometries--;
  }
  function s2(e3) {
    const n3 = [], i3 = e3.index, r3 = e3.attributes.position;
    let o3 = 0;
    if (null !== i3) {
      const e4 = i3.array;
      o3 = i3.version;
      for (let t3 = 0, i4 = e4.length; t3 < i4; t3 += 3) {
        const i5 = e4[t3 + 0], r4 = e4[t3 + 1], a3 = e4[t3 + 2];
        n3.push(i5, r4, r4, a3, a3, i5);
      }
    } else {
      if (void 0 === r3) return;
      {
        const e4 = r3.array;
        o3 = r3.version;
        for (let t3 = 0, i4 = e4.length / 3 - 1; t3 < i4; t3 += 3) {
          const e5 = t3 + 0, i5 = t3 + 1, r4 = t3 + 2;
          n3.push(e5, i5, i5, r4, r4, e5);
        }
      }
    }
    const s3 = new (Xi(n3) ? Pn : kn)(n3, 1);
    s3.version = o3;
    const l2 = a2.get(e3);
    l2 && t2.remove(l2), a2.set(e3, s3);
  }
  return { get: function(e3, t3) {
    return true === r2[t3.id] || (t3.addEventListener("dispose", o2), r2[t3.id] = true, n2.memory.geometries++), t3;
  }, update: function(n3) {
    const i3 = n3.attributes;
    for (const n4 in i3) t2.update(i3[n4], e2.ARRAY_BUFFER);
  }, getWireframeAttribute: function(e3) {
    const t3 = a2.get(e3);
    if (t3) {
      const n3 = e3.index;
      null !== n3 && t3.version < n3.version && s2(e3);
    } else s2(e3);
    return a2.get(e3);
  } };
}
function hi2(e2, t2, n2) {
  let i2, r2, a2;
  function o2(t3, o3, s2) {
    0 !== s2 && (e2.drawElementsInstanced(i2, o3, r2, t3 * a2, s2), n2.update(o3, i2, s2));
  }
  this.setMode = function(e3) {
    i2 = e3;
  }, this.setIndex = function(e3) {
    r2 = e3.type, a2 = e3.bytesPerElement;
  }, this.render = function(t3, o3) {
    e2.drawElements(i2, o3, r2, t3 * a2), n2.update(o3, i2, 1);
  }, this.renderInstances = o2, this.renderMultiDraw = function(e3, a3, o3) {
    if (0 === o3) return;
    t2.get("WEBGL_multi_draw").multiDrawElementsWEBGL(i2, a3, 0, r2, e3, 0, o3);
    let s2 = 0;
    for (let e4 = 0; e4 < o3; e4++) s2 += a3[e4];
    n2.update(s2, i2, 1);
  }, this.renderMultiDrawInstances = function(e3, s2, l2, c2) {
    if (0 === l2) return;
    const d2 = t2.get("WEBGL_multi_draw");
    if (null === d2) for (let t3 = 0; t3 < e3.length; t3++) o2(e3[t3] / a2, s2[t3], c2[t3]);
    else {
      d2.multiDrawElementsInstancedWEBGL(i2, s2, 0, r2, e3, 0, c2, 0, l2);
      let t3 = 0;
      for (let e4 = 0; e4 < l2; e4++) t3 += s2[e4] * c2[e4];
      n2.update(t3, i2, 1);
    }
  };
}
function _i2(e2) {
  const t2 = { frame: 0, calls: 0, triangles: 0, points: 0, lines: 0 };
  return { memory: { geometries: 0, textures: 0 }, render: t2, programs: null, autoReset: true, reset: function() {
    t2.calls = 0, t2.triangles = 0, t2.points = 0, t2.lines = 0;
  }, update: function(n2, i2, r2) {
    switch (t2.calls++, i2) {
      case e2.TRIANGLES:
        t2.triangles += r2 * (n2 / 3);
        break;
      case e2.LINES:
        t2.lines += r2 * (n2 / 2);
        break;
      case e2.LINE_STRIP:
        t2.lines += r2 * (n2 - 1);
        break;
      case e2.LINE_LOOP:
        t2.lines += r2 * n2;
        break;
      case e2.POINTS:
        t2.points += r2 * n2;
        break;
      default:
        rs("WebGLInfo: Unknown draw mode:", i2);
    }
  } };
}
function gi2(e2, n2, i2) {
  const r2 = /* @__PURE__ */ new WeakMap(), a2 = new js();
  return { update: function(o2, s2, l2) {
    const c2 = o2.morphTargetInfluences, d2 = s2.morphAttributes.position || s2.morphAttributes.normal || s2.morphAttributes.color, u2 = void 0 !== d2 ? d2.length : 0;
    let f2 = r2.get(s2);
    if (void 0 === f2 || f2.count !== u2) {
      let b2 = function() {
        A2.dispose(), r2.delete(s2), s2.removeEventListener("dispose", b2);
      };
      void 0 !== f2 && f2.texture.dispose();
      const p2 = void 0 !== s2.morphAttributes.position, m2 = void 0 !== s2.morphAttributes.normal, h2 = void 0 !== s2.morphAttributes.color, _2 = s2.morphAttributes.position || [], g2 = s2.morphAttributes.normal || [], v2 = s2.morphAttributes.color || [];
      let E2 = 0;
      true === p2 && (E2 = 1), true === m2 && (E2 = 2), true === h2 && (E2 = 3);
      let S2 = s2.attributes.position.count * E2, T2 = 1;
      S2 > n2.maxTextureSize && (T2 = Math.ceil(S2 / n2.maxTextureSize), S2 = n2.maxTextureSize);
      const x2 = new Float32Array(S2 * T2 * 4 * u2), A2 = new Ws(x2, S2, T2, u2);
      A2.type = Ot, A2.needsUpdate = true;
      const R2 = 4 * E2;
      for (let C2 = 0; C2 < u2; C2++) {
        const P2 = _2[C2], L2 = g2[C2], U2 = v2[C2], D2 = S2 * T2 * 4 * C2;
        for (let w2 = 0; w2 < P2.count; w2++) {
          const I2 = w2 * R2;
          true === p2 && (a2.fromBufferAttribute(P2, w2), x2[D2 + I2 + 0] = a2.x, x2[D2 + I2 + 1] = a2.y, x2[D2 + I2 + 2] = a2.z, x2[D2 + I2 + 3] = 0), true === m2 && (a2.fromBufferAttribute(L2, w2), x2[D2 + I2 + 4] = a2.x, x2[D2 + I2 + 5] = a2.y, x2[D2 + I2 + 6] = a2.z, x2[D2 + I2 + 7] = 0), true === h2 && (a2.fromBufferAttribute(U2, w2), x2[D2 + I2 + 8] = a2.x, x2[D2 + I2 + 9] = a2.y, x2[D2 + I2 + 10] = a2.z, x2[D2 + I2 + 11] = 4 === U2.itemSize ? a2.w : 1);
        }
      }
      f2 = { count: u2, texture: A2, size: new bs(S2, T2) }, r2.set(s2, f2), s2.addEventListener("dispose", b2);
    }
    if (true === o2.isInstancedMesh && null !== o2.morphTexture) l2.getUniforms().setValue(e2, "morphTexture", o2.morphTexture, i2);
    else {
      let N2 = 0;
      for (let F2 = 0; F2 < c2.length; F2++) N2 += c2[F2];
      const y2 = s2.morphTargetsRelative ? 1 : 1 - N2;
      l2.getUniforms().setValue(e2, "morphTargetBaseInfluence", y2), l2.getUniforms().setValue(e2, "morphTargetInfluences", c2);
    }
    l2.getUniforms().setValue(e2, "morphTargetsTexture", f2.texture, i2), l2.getUniforms().setValue(e2, "morphTargetsTextureSize", f2.size);
  } };
}
function vi2(e2, t2, n2, i2) {
  let r2 = /* @__PURE__ */ new WeakMap();
  function a2(e3) {
    const t3 = e3.target;
    t3.removeEventListener("dispose", a2), n2.remove(t3.instanceMatrix), null !== t3.instanceColor && n2.remove(t3.instanceColor);
  }
  return { update: function(o2) {
    const s2 = i2.render.frame, l2 = o2.geometry, c2 = t2.get(o2, l2);
    if (r2.get(c2) !== s2 && (t2.update(c2), r2.set(c2, s2)), o2.isInstancedMesh && (false === o2.hasEventListener("dispose", a2) && o2.addEventListener("dispose", a2), r2.get(o2) !== s2 && (n2.update(o2.instanceMatrix, e2.ARRAY_BUFFER), null !== o2.instanceColor && n2.update(o2.instanceColor, e2.ARRAY_BUFFER), r2.set(o2, s2))), o2.isSkinnedMesh) {
      const e3 = o2.skeleton;
      r2.get(e3) !== s2 && (e3.update(), r2.set(e3, s2));
    }
    return c2;
  }, dispose: function() {
    r2 = /* @__PURE__ */ new WeakMap();
  } };
}
var Ei2 = { [Q]: "LINEAR_TONE_MAPPING", [K]: "REINHARD_TONE_MAPPING", [tt]: "CINEON_TONE_MAPPING", [et]: "ACES_FILMIC_TONE_MAPPING", [st]: "AGX_TONE_MAPPING", [rt]: "NEUTRAL_TONE_MAPPING", [it]: "CUSTOM_TONE_MAPPING" };
function Si2(e2, t2, n2, i2, r2) {
  const a2 = new Us(t2, n2, { type: e2, depthBuffer: i2, stencilBuffer: r2 }), s2 = new Us(t2, n2, { type: Pt, depthBuffer: false, stencilBuffer: false }), l2 = new Wn();
  l2.setAttribute("position", new Nn([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3)), l2.setAttribute("uv", new Nn([0, 2, 0, 0, 2, 0], 2));
  const c2 = new $l({ uniforms: { tDiffuse: { value: null } }, vertexShader: "\n			precision highp float;\n\n			uniform mat4 modelViewMatrix;\n			uniform mat4 projectionMatrix;\n\n			attribute vec3 position;\n			attribute vec2 uv;\n\n			varying vec2 vUv;\n\n			void main() {\n				vUv = uv;\n				gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );\n			}", fragmentShader: "\n			precision highp float;\n\n			uniform sampler2D tDiffuse;\n\n			varying vec2 vUv;\n\n			#include <tonemapping_pars_fragment>\n			#include <colorspace_pars_fragment>\n\n			void main() {\n				gl_FragColor = texture2D( tDiffuse, vUv );\n\n				#ifdef LINEAR_TONE_MAPPING\n					gl_FragColor.rgb = LinearToneMapping( gl_FragColor.rgb );\n				#elif defined( REINHARD_TONE_MAPPING )\n					gl_FragColor.rgb = ReinhardToneMapping( gl_FragColor.rgb );\n				#elif defined( CINEON_TONE_MAPPING )\n					gl_FragColor.rgb = CineonToneMapping( gl_FragColor.rgb );\n				#elif defined( ACES_FILMIC_TONE_MAPPING )\n					gl_FragColor.rgb = ACESFilmicToneMapping( gl_FragColor.rgb );\n				#elif defined( AGX_TONE_MAPPING )\n					gl_FragColor.rgb = AgXToneMapping( gl_FragColor.rgb );\n				#elif defined( NEUTRAL_TONE_MAPPING )\n					gl_FragColor.rgb = NeutralToneMapping( gl_FragColor.rgb );\n				#elif defined( CUSTOM_TONE_MAPPING )\n					gl_FragColor.rgb = CustomToneMapping( gl_FragColor.rgb );\n				#endif\n\n				#ifdef SRGB_TRANSFER\n					gl_FragColor = sRGBTransferOETF( gl_FragColor );\n				#endif\n			}", depthTest: false, depthWrite: false }), d2 = new ea(l2, c2), u2 = new $c(-1, 1, 1, -1, 0, 1);
  let f2, h2 = null, _2 = null, g2 = false, v2 = null, E2 = [], T2 = false;
  this.setSize = function(e3, t3) {
    a2.setSize(e3, t3), s2.setSize(e3, t3);
    for (let n3 = 0; n3 < E2.length; n3++) {
      const i3 = E2[n3];
      i3.setSize && i3.setSize(e3, t3);
    }
  }, this.setEffects = function(e3) {
    E2 = e3, T2 = E2.length > 0 && true === E2[0].isRenderPass;
    const t3 = a2.width, n3 = a2.height;
    for (let e4 = 0; e4 < E2.length; e4++) {
      const i3 = E2[e4];
      i3.setSize && i3.setSize(t3, n3);
    }
  }, this.begin = function(e3, t3) {
    if (g2) return false;
    if (e3.toneMapping === $ && 0 === E2.length) return false;
    if (v2 = t3, null !== t3) {
      const e4 = t3.width, n3 = t3.height;
      a2.width === e4 && a2.height === n3 || this.setSize(e4, n3);
    }
    return false === T2 && e3.setRenderTarget(a2), f2 = e3.toneMapping, e3.toneMapping = $, true;
  }, this.hasRenderPass = function() {
    return T2;
  }, this.end = function(e3, t3) {
    e3.toneMapping = f2, g2 = true;
    let n3 = a2, i3 = s2;
    for (let r3 = 0; r3 < E2.length; r3++) {
      const a3 = E2[r3];
      if (false !== a3.enabled && (a3.render(e3, i3, n3, t3), false !== a3.needsSwap)) {
        const e4 = n3;
        n3 = i3, i3 = e4;
      }
    }
    if (h2 !== e3.outputColorSpace || _2 !== e3.toneMapping) {
      h2 = e3.outputColorSpace, _2 = e3.toneMapping, c2.defines = {}, Is.getTransfer(h2) === ii && (c2.defines.SRGB_TRANSFER = "");
      const t4 = Ei2[_2];
      t4 && (c2.defines[t4] = ""), c2.needsUpdate = true;
    }
    c2.uniforms.tDiffuse.value = n3.texture, e3.setRenderTarget(v2), e3.render(d2, u2), v2 = null, g2 = false;
  }, this.isCompositing = function() {
    return g2;
  }, this.dispose = function() {
    a2.dispose(), s2.dispose(), l2.dispose(), c2.dispose();
  };
}
var Ti2 = new Es();
var Mi2 = new wh(1, 1);
var xi2 = new Ws();
var Ai2 = new Js();
var Ri2 = new ga();
var bi2 = [];
var Ci2 = [];
var Pi2 = new Float32Array(16);
var Li2 = new Float32Array(9);
var Ui2 = new Float32Array(4);
function Di2(e2, t2, n2) {
  const i2 = e2[0];
  if (i2 <= 0 || i2 > 0) return e2;
  const r2 = t2 * n2;
  let a2 = bi2[r2];
  if (void 0 === a2 && (a2 = new Float32Array(r2), bi2[r2] = a2), 0 !== t2) {
    i2.toArray(a2, 0);
    for (let i3 = 1, r3 = 0; i3 !== t2; ++i3) r3 += n2, e2[i3].toArray(a2, r3);
  }
  return a2;
}
function wi2(e2, t2) {
  if (e2.length !== t2.length) return false;
  for (let n2 = 0, i2 = e2.length; n2 < i2; n2++) if (e2[n2] !== t2[n2]) return false;
  return true;
}
function Ii2(e2, t2) {
  for (let n2 = 0, i2 = t2.length; n2 < i2; n2++) e2[n2] = t2[n2];
}
function Ni2(e2, t2) {
  let n2 = Ci2[t2];
  void 0 === n2 && (n2 = new Int32Array(t2), Ci2[t2] = n2);
  for (let i2 = 0; i2 !== t2; ++i2) n2[i2] = e2.allocateTextureUnit();
  return n2;
}
function yi2(e2, t2) {
  const n2 = this.cache;
  n2[0] !== t2 && (e2.uniform1f(this.addr, t2), n2[0] = t2);
}
function Fi2(e2, t2) {
  const n2 = this.cache;
  if (void 0 !== t2.x) n2[0] === t2.x && n2[1] === t2.y || (e2.uniform2f(this.addr, t2.x, t2.y), n2[0] = t2.x, n2[1] = t2.y);
  else {
    if (wi2(n2, t2)) return;
    e2.uniform2fv(this.addr, t2), Ii2(n2, t2);
  }
}
function Oi2(e2, t2) {
  const n2 = this.cache;
  if (void 0 !== t2.x) n2[0] === t2.x && n2[1] === t2.y && n2[2] === t2.z || (e2.uniform3f(this.addr, t2.x, t2.y, t2.z), n2[0] = t2.x, n2[1] = t2.y, n2[2] = t2.z);
  else if (void 0 !== t2.r) n2[0] === t2.r && n2[1] === t2.g && n2[2] === t2.b || (e2.uniform3f(this.addr, t2.r, t2.g, t2.b), n2[0] = t2.r, n2[1] = t2.g, n2[2] = t2.b);
  else {
    if (wi2(n2, t2)) return;
    e2.uniform3fv(this.addr, t2), Ii2(n2, t2);
  }
}
function Bi2(e2, t2) {
  const n2 = this.cache;
  if (void 0 !== t2.x) n2[0] === t2.x && n2[1] === t2.y && n2[2] === t2.z && n2[3] === t2.w || (e2.uniform4f(this.addr, t2.x, t2.y, t2.z, t2.w), n2[0] = t2.x, n2[1] = t2.y, n2[2] = t2.z, n2[3] = t2.w);
  else {
    if (wi2(n2, t2)) return;
    e2.uniform4fv(this.addr, t2), Ii2(n2, t2);
  }
}
function Gi2(e2, t2) {
  const n2 = this.cache, i2 = t2.elements;
  if (void 0 === i2) {
    if (wi2(n2, t2)) return;
    e2.uniformMatrix2fv(this.addr, false, t2), Ii2(n2, t2);
  } else {
    if (wi2(n2, i2)) return;
    Ui2.set(i2), e2.uniformMatrix2fv(this.addr, false, Ui2), Ii2(n2, i2);
  }
}
function Hi2(e2, t2) {
  const n2 = this.cache, i2 = t2.elements;
  if (void 0 === i2) {
    if (wi2(n2, t2)) return;
    e2.uniformMatrix3fv(this.addr, false, t2), Ii2(n2, t2);
  } else {
    if (wi2(n2, i2)) return;
    Li2.set(i2), e2.uniformMatrix3fv(this.addr, false, Li2), Ii2(n2, i2);
  }
}
function Vi2(e2, t2) {
  const n2 = this.cache, i2 = t2.elements;
  if (void 0 === i2) {
    if (wi2(n2, t2)) return;
    e2.uniformMatrix4fv(this.addr, false, t2), Ii2(n2, t2);
  } else {
    if (wi2(n2, i2)) return;
    Pi2.set(i2), e2.uniformMatrix4fv(this.addr, false, Pi2), Ii2(n2, i2);
  }
}
function Wi2(e2, t2) {
  const n2 = this.cache;
  n2[0] !== t2 && (e2.uniform1i(this.addr, t2), n2[0] = t2);
}
function ki2(e2, t2) {
  const n2 = this.cache;
  if (void 0 !== t2.x) n2[0] === t2.x && n2[1] === t2.y || (e2.uniform2i(this.addr, t2.x, t2.y), n2[0] = t2.x, n2[1] = t2.y);
  else {
    if (wi2(n2, t2)) return;
    e2.uniform2iv(this.addr, t2), Ii2(n2, t2);
  }
}
function zi2(e2, t2) {
  const n2 = this.cache;
  if (void 0 !== t2.x) n2[0] === t2.x && n2[1] === t2.y && n2[2] === t2.z || (e2.uniform3i(this.addr, t2.x, t2.y, t2.z), n2[0] = t2.x, n2[1] = t2.y, n2[2] = t2.z);
  else {
    if (wi2(n2, t2)) return;
    e2.uniform3iv(this.addr, t2), Ii2(n2, t2);
  }
}
function Xi2(e2, t2) {
  const n2 = this.cache;
  if (void 0 !== t2.x) n2[0] === t2.x && n2[1] === t2.y && n2[2] === t2.z && n2[3] === t2.w || (e2.uniform4i(this.addr, t2.x, t2.y, t2.z, t2.w), n2[0] = t2.x, n2[1] = t2.y, n2[2] = t2.z, n2[3] = t2.w);
  else {
    if (wi2(n2, t2)) return;
    e2.uniform4iv(this.addr, t2), Ii2(n2, t2);
  }
}
function Yi(e2, t2) {
  const n2 = this.cache;
  n2[0] !== t2 && (e2.uniform1ui(this.addr, t2), n2[0] = t2);
}
function Ki2(e2, t2) {
  const n2 = this.cache;
  if (void 0 !== t2.x) n2[0] === t2.x && n2[1] === t2.y || (e2.uniform2ui(this.addr, t2.x, t2.y), n2[0] = t2.x, n2[1] = t2.y);
  else {
    if (wi2(n2, t2)) return;
    e2.uniform2uiv(this.addr, t2), Ii2(n2, t2);
  }
}
function qi2(e2, t2) {
  const n2 = this.cache;
  if (void 0 !== t2.x) n2[0] === t2.x && n2[1] === t2.y && n2[2] === t2.z || (e2.uniform3ui(this.addr, t2.x, t2.y, t2.z), n2[0] = t2.x, n2[1] = t2.y, n2[2] = t2.z);
  else {
    if (wi2(n2, t2)) return;
    e2.uniform3uiv(this.addr, t2), Ii2(n2, t2);
  }
}
function ji2(e2, t2) {
  const n2 = this.cache;
  if (void 0 !== t2.x) n2[0] === t2.x && n2[1] === t2.y && n2[2] === t2.z && n2[3] === t2.w || (e2.uniform4ui(this.addr, t2.x, t2.y, t2.z, t2.w), n2[0] = t2.x, n2[1] = t2.y, n2[2] = t2.z, n2[3] = t2.w);
  else {
    if (wi2(n2, t2)) return;
    e2.uniform4uiv(this.addr, t2), Ii2(n2, t2);
  }
}
function Zi(e2, t2, n2) {
  const i2 = this.cache, r2 = n2.allocateTextureUnit();
  let a2;
  i2[0] !== r2 && (e2.uniform1i(this.addr, r2), i2[0] = r2), this.type === e2.SAMPLER_2D_SHADOW ? (Mi2.compareFunction = n2.isReversedDepthBuffer() ? Ci : Ai, a2 = Mi2) : a2 = Ti2, n2.setTexture2D(t2 || a2, r2);
}
function $i2(e2, t2, n2) {
  const i2 = this.cache, r2 = n2.allocateTextureUnit();
  i2[0] !== r2 && (e2.uniform1i(this.addr, r2), i2[0] = r2), n2.setTexture3D(t2 || Ai2, r2);
}
function Qi2(e2, t2, n2) {
  const i2 = this.cache, r2 = n2.allocateTextureUnit();
  i2[0] !== r2 && (e2.uniform1i(this.addr, r2), i2[0] = r2), n2.setTextureCube(t2 || Ri2, r2);
}
function Ji2(e2, t2, n2) {
  const i2 = this.cache, r2 = n2.allocateTextureUnit();
  i2[0] !== r2 && (e2.uniform1i(this.addr, r2), i2[0] = r2), n2.setTexture2DArray(t2 || xi2, r2);
}
function er2(e2, t2) {
  e2.uniform1fv(this.addr, t2);
}
function tr2(e2, t2) {
  const n2 = Di2(t2, this.size, 2);
  e2.uniform2fv(this.addr, n2);
}
function nr2(e2, t2) {
  const n2 = Di2(t2, this.size, 3);
  e2.uniform3fv(this.addr, n2);
}
function ir2(e2, t2) {
  const n2 = Di2(t2, this.size, 4);
  e2.uniform4fv(this.addr, n2);
}
function rr2(e2, t2) {
  const n2 = Di2(t2, this.size, 4);
  e2.uniformMatrix2fv(this.addr, false, n2);
}
function ar2(e2, t2) {
  const n2 = Di2(t2, this.size, 9);
  e2.uniformMatrix3fv(this.addr, false, n2);
}
function or2(e2, t2) {
  const n2 = Di2(t2, this.size, 16);
  e2.uniformMatrix4fv(this.addr, false, n2);
}
function sr2(e2, t2) {
  e2.uniform1iv(this.addr, t2);
}
function lr2(e2, t2) {
  e2.uniform2iv(this.addr, t2);
}
function cr2(e2, t2) {
  e2.uniform3iv(this.addr, t2);
}
function dr2(e2, t2) {
  e2.uniform4iv(this.addr, t2);
}
function ur2(e2, t2) {
  e2.uniform1uiv(this.addr, t2);
}
function fr2(e2, t2) {
  e2.uniform2uiv(this.addr, t2);
}
function pr2(e2, t2) {
  e2.uniform3uiv(this.addr, t2);
}
function mr2(e2, t2) {
  e2.uniform4uiv(this.addr, t2);
}
function hr2(e2, t2, n2) {
  const i2 = this.cache, r2 = t2.length, a2 = Ni2(n2, r2);
  let o2;
  wi2(i2, a2) || (e2.uniform1iv(this.addr, a2), Ii2(i2, a2)), o2 = this.type === e2.SAMPLER_2D_SHADOW ? Mi2 : Ti2;
  for (let e3 = 0; e3 !== r2; ++e3) n2.setTexture2D(t2[e3] || o2, a2[e3]);
}
function _r2(e2, t2, n2) {
  const i2 = this.cache, r2 = t2.length, a2 = Ni2(n2, r2);
  wi2(i2, a2) || (e2.uniform1iv(this.addr, a2), Ii2(i2, a2));
  for (let e3 = 0; e3 !== r2; ++e3) n2.setTexture3D(t2[e3] || Ai2, a2[e3]);
}
function gr2(e2, t2, n2) {
  const i2 = this.cache, r2 = t2.length, a2 = Ni2(n2, r2);
  wi2(i2, a2) || (e2.uniform1iv(this.addr, a2), Ii2(i2, a2));
  for (let e3 = 0; e3 !== r2; ++e3) n2.setTextureCube(t2[e3] || Ri2, a2[e3]);
}
function vr2(e2, t2, n2) {
  const i2 = this.cache, r2 = t2.length, a2 = Ni2(n2, r2);
  wi2(i2, a2) || (e2.uniform1iv(this.addr, a2), Ii2(i2, a2));
  for (let e3 = 0; e3 !== r2; ++e3) n2.setTexture2DArray(t2[e3] || xi2, a2[e3]);
}
var Er2 = class {
  constructor(e2, t2, n2) {
    this.id = e2, this.addr = n2, this.cache = [], this.type = t2.type, this.setValue = (function(e3) {
      switch (e3) {
        case 5126:
          return yi2;
        case 35664:
          return Fi2;
        case 35665:
          return Oi2;
        case 35666:
          return Bi2;
        case 35674:
          return Gi2;
        case 35675:
          return Hi2;
        case 35676:
          return Vi2;
        case 5124:
        case 35670:
          return Wi2;
        case 35667:
        case 35671:
          return ki2;
        case 35668:
        case 35672:
          return zi2;
        case 35669:
        case 35673:
          return Xi2;
        case 5125:
          return Yi;
        case 36294:
          return Ki2;
        case 36295:
          return qi2;
        case 36296:
          return ji2;
        case 35678:
        case 36198:
        case 36298:
        case 36306:
        case 35682:
          return Zi;
        case 35679:
        case 36299:
        case 36307:
          return $i2;
        case 35680:
        case 36300:
        case 36308:
        case 36293:
          return Qi2;
        case 36289:
        case 36303:
        case 36311:
        case 36292:
          return Ji2;
      }
    })(t2.type);
  }
};
var Sr2 = class {
  constructor(e2, t2, n2) {
    this.id = e2, this.addr = n2, this.cache = [], this.type = t2.type, this.size = t2.size, this.setValue = (function(e3) {
      switch (e3) {
        case 5126:
          return er2;
        case 35664:
          return tr2;
        case 35665:
          return nr2;
        case 35666:
          return ir2;
        case 35674:
          return rr2;
        case 35675:
          return ar2;
        case 35676:
          return or2;
        case 5124:
        case 35670:
          return sr2;
        case 35667:
        case 35671:
          return lr2;
        case 35668:
        case 35672:
          return cr2;
        case 35669:
        case 35673:
          return dr2;
        case 5125:
          return ur2;
        case 36294:
          return fr2;
        case 36295:
          return pr2;
        case 36296:
          return mr2;
        case 35678:
        case 36198:
        case 36298:
        case 36306:
        case 35682:
          return hr2;
        case 35679:
        case 36299:
        case 36307:
          return _r2;
        case 35680:
        case 36300:
        case 36308:
        case 36293:
          return gr2;
        case 36289:
        case 36303:
        case 36311:
        case 36292:
          return vr2;
      }
    })(t2.type);
  }
};
var Tr2 = class {
  constructor(e2) {
    this.id = e2, this.seq = [], this.map = {};
  }
  setValue(e2, t2, n2) {
    const i2 = this.seq;
    for (let r2 = 0, a2 = i2.length; r2 !== a2; ++r2) {
      const a3 = i2[r2];
      a3.setValue(e2, t2[a3.id], n2);
    }
  }
};
var Mr2 = /(\w+)(\])?(\[|\.)?/g;
function xr2(e2, t2) {
  e2.seq.push(t2), e2.map[t2.id] = t2;
}
function Ar2(e2, t2, n2) {
  const i2 = e2.name, r2 = i2.length;
  for (Mr2.lastIndex = 0; ; ) {
    const a2 = Mr2.exec(i2), o2 = Mr2.lastIndex;
    let s2 = a2[1];
    const l2 = "]" === a2[2], c2 = a2[3];
    if (l2 && (s2 |= 0), void 0 === c2 || "[" === c2 && o2 + 2 === r2) {
      xr2(n2, void 0 === c2 ? new Er2(s2, e2, t2) : new Sr2(s2, e2, t2));
      break;
    }
    {
      let e3 = n2.map[s2];
      void 0 === e3 && (e3 = new Tr2(s2), xr2(n2, e3)), n2 = e3;
    }
  }
}
var Rr2 = class {
  constructor(e2, t2) {
    this.seq = [], this.map = {};
    const n2 = e2.getProgramParameter(t2, e2.ACTIVE_UNIFORMS);
    for (let i3 = 0; i3 < n2; ++i3) {
      const n3 = e2.getActiveUniform(t2, i3);
      Ar2(n3, e2.getUniformLocation(t2, n3.name), this);
    }
    const i2 = [], r2 = [];
    for (const t3 of this.seq) t3.type === e2.SAMPLER_2D_SHADOW || t3.type === e2.SAMPLER_CUBE_SHADOW || t3.type === e2.SAMPLER_2D_ARRAY_SHADOW ? i2.push(t3) : r2.push(t3);
    i2.length > 0 && (this.seq = i2.concat(r2));
  }
  setValue(e2, t2, n2, i2) {
    const r2 = this.map[t2];
    void 0 !== r2 && r2.setValue(e2, n2, i2);
  }
  setOptional(e2, t2, n2) {
    const i2 = t2[n2];
    void 0 !== i2 && this.setValue(e2, n2, i2);
  }
  static upload(e2, t2, n2, i2) {
    for (let r2 = 0, a2 = t2.length; r2 !== a2; ++r2) {
      const a3 = t2[r2], o2 = n2[a3.id];
      false !== o2.needsUpdate && a3.setValue(e2, o2.value, i2);
    }
  }
  static seqWithValue(e2, t2) {
    const n2 = [];
    for (let i2 = 0, r2 = e2.length; i2 !== r2; ++i2) {
      const r3 = e2[i2];
      r3.id in t2 && n2.push(r3);
    }
    return n2;
  }
};
function br2(e2, t2, n2) {
  const i2 = e2.createShader(t2);
  return e2.shaderSource(i2, n2), e2.compileShader(i2), i2;
}
var Cr2 = 0;
var Pr2 = new _s();
function Lr2(e2, t2, n2) {
  const i2 = e2.getShaderParameter(t2, e2.COMPILE_STATUS), r2 = (e2.getShaderInfoLog(t2) || "").trim();
  if (i2 && "" === r2) return "";
  const a2 = /ERROR: 0:(\d+)/.exec(r2);
  if (a2) {
    const i3 = parseInt(a2[1]);
    return n2.toUpperCase() + "\n\n" + r2 + "\n\n" + (function(e3, t3) {
      const n3 = e3.split("\n"), i4 = [], r3 = Math.max(t3 - 6, 0), a3 = Math.min(t3 + 6, n3.length);
      for (let e4 = r3; e4 < a3; e4++) {
        const r4 = e4 + 1;
        i4.push(`${r4 === t3 ? ">" : " "} ${r4}: ${n3[e4]}`);
      }
      return i4.join("\n");
    })(e2.getShaderSource(t2), i3);
  }
  return r2;
}
function Ur2(e2, t2) {
  const n2 = (function(e3) {
    Is._getMatrix(Pr2, Is.workingColorSpace, e3);
    const t3 = `mat3( ${Pr2.elements.map((e4) => e4.toFixed(4))} )`;
    switch (Is.getTransfer(e3)) {
      case ei:
        return [t3, "LinearTransferOETF"];
      case ii:
        return [t3, "sRGBTransferOETF"];
      default:
        return ss("WebGLProgram: Unsupported color space: ", e3), [t3, "LinearTransferOETF"];
    }
  })(t2);
  return [`vec4 ${e2}( vec4 value ) {`, `	return ${n2[1]}( vec4( value.rgb * ${n2[0]}, value.a ) );`, "}"].join("\n");
}
var Dr2 = { [Q]: "Linear", [K]: "Reinhard", [tt]: "Cineon", [et]: "ACESFilmic", [st]: "AgX", [rt]: "Neutral", [it]: "Custom" };
function wr2(e2, t2) {
  const n2 = Dr2[t2];
  return void 0 === n2 ? (ss("WebGLProgram: Unsupported toneMapping:", t2), "vec3 " + e2 + "( vec3 color ) { return LinearToneMapping( color ); }") : "vec3 " + e2 + "( vec3 color ) { return " + n2 + "ToneMapping( color ); }";
}
var Ir2 = new ws();
function Nr2() {
  Is.getLuminanceCoefficients(Ir2);
  return ["float luminance( const in vec3 rgb ) {", `	const vec3 weights = vec3( ${Ir2.x.toFixed(4)}, ${Ir2.y.toFixed(4)}, ${Ir2.z.toFixed(4)} );`, "	return dot( weights, rgb );", "}"].join("\n");
}
function yr2(e2) {
  return "" !== e2;
}
function Fr2(e2, t2) {
  const n2 = t2.numSpotLightShadows + t2.numSpotLightMaps - t2.numSpotLightShadowsWithMaps;
  return e2.replace(/NUM_DIR_LIGHTS/g, t2.numDirLights).replace(/NUM_SPOT_LIGHTS/g, t2.numSpotLights).replace(/NUM_SPOT_LIGHT_MAPS/g, t2.numSpotLightMaps).replace(/NUM_SPOT_LIGHT_COORDS/g, n2).replace(/NUM_RECT_AREA_LIGHTS/g, t2.numRectAreaLights).replace(/NUM_POINT_LIGHTS/g, t2.numPointLights).replace(/NUM_HEMI_LIGHTS/g, t2.numHemiLights).replace(/NUM_DIR_LIGHT_SHADOWS/g, t2.numDirLightShadows).replace(/NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS/g, t2.numSpotLightShadowsWithMaps).replace(/NUM_SPOT_LIGHT_SHADOWS/g, t2.numSpotLightShadows).replace(/NUM_POINT_LIGHT_SHADOWS/g, t2.numPointLightShadows);
}
function Or2(e2, t2) {
  return e2.replace(/NUM_CLIPPING_PLANES/g, t2.numClippingPlanes).replace(/UNION_CLIPPING_PLANES/g, t2.numClippingPlanes - t2.numClipIntersection);
}
var Br2 = /^[ \t]*#include +<([\w\d./]+)>/gm;
function Gr2(e2) {
  return e2.replace(Br2, Vr2);
}
var Hr2 = /* @__PURE__ */ new Map();
function Vr2(e2, t2) {
  let n2 = Gn2[t2];
  if (void 0 === n2) {
    const e3 = Hr2.get(t2);
    if (void 0 === e3) throw new Error("Can not resolve #include <" + t2 + ">");
    n2 = Gn2[e3], ss('WebGLRenderer: Shader chunk "%s" has been deprecated. Use "%s" instead.', t2, e3);
  }
  return Gr2(n2);
}
var Wr2 = /#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g;
function kr2(e2) {
  return e2.replace(Wr2, zr2);
}
function zr2(e2, t2, n2, i2) {
  let r2 = "";
  for (let e3 = parseInt(t2); e3 < parseInt(n2); e3++) r2 += i2.replace(/\[\s*i\s*\]/g, "[ " + e3 + " ]").replace(/UNROLLED_LOOP_INDEX/g, e3);
  return r2;
}
function Xr2(e2) {
  let t2 = `precision ${e2.precision} float;
	precision ${e2.precision} int;
	precision ${e2.precision} sampler2D;
	precision ${e2.precision} samplerCube;
	precision ${e2.precision} sampler3D;
	precision ${e2.precision} sampler2DArray;
	precision ${e2.precision} sampler2DShadow;
	precision ${e2.precision} samplerCubeShadow;
	precision ${e2.precision} sampler2DArrayShadow;
	precision ${e2.precision} isampler2D;
	precision ${e2.precision} isampler3D;
	precision ${e2.precision} isamplerCube;
	precision ${e2.precision} isampler2DArray;
	precision ${e2.precision} usampler2D;
	precision ${e2.precision} usampler3D;
	precision ${e2.precision} usamplerCube;
	precision ${e2.precision} usampler2DArray;
	`;
  return "highp" === e2.precision ? t2 += "\n#define HIGH_PRECISION" : "mediump" === e2.precision ? t2 += "\n#define MEDIUM_PRECISION" : "lowp" === e2.precision && (t2 += "\n#define LOW_PRECISION"), t2;
}
var Yr2 = { [h]: "SHADOWMAP_TYPE_PCF", [c]: "SHADOWMAP_TYPE_VSM" };
var Kr2 = { [ht]: "ENVMAP_TYPE_CUBE", [lt]: "ENVMAP_TYPE_CUBE", [dt]: "ENVMAP_TYPE_CUBE_UV" };
var qr2 = { [lt]: "ENVMAP_MODE_REFRACTION" };
var jr2 = { [Z]: "ENVMAP_BLENDING_MULTIPLY", [H]: "ENVMAP_BLENDING_MIX", [G]: "ENVMAP_BLENDING_ADD" };
function Zr2(e2, t2, n2, i2) {
  const r2 = e2.getContext(), a2 = n2.defines;
  let o2 = n2.vertexShader, s2 = n2.fragmentShader;
  const l2 = (function(e3) {
    return Yr2[e3.shadowMapType] || "SHADOWMAP_TYPE_BASIC";
  })(n2), c2 = (function(e3) {
    return false === e3.envMap ? "ENVMAP_TYPE_CUBE" : Kr2[e3.envMapMode] || "ENVMAP_TYPE_CUBE";
  })(n2), d2 = (function(e3) {
    return false === e3.envMap ? "ENVMAP_MODE_REFLECTION" : qr2[e3.envMapMode] || "ENVMAP_MODE_REFLECTION";
  })(n2), u2 = (function(e3) {
    return false === e3.envMap ? "ENVMAP_BLENDING_NONE" : jr2[e3.combine] || "ENVMAP_BLENDING_NONE";
  })(n2), f2 = (function(e3) {
    const t3 = e3.envMapCubeUVHeight;
    if (null === t3) return null;
    const n3 = Math.log2(t3) - 2, i3 = 1 / t3;
    return { texelWidth: 1 / (3 * Math.max(Math.pow(2, n3), 112)), texelHeight: i3, maxMip: n3 };
  })(n2), p2 = (function(e3) {
    return [e3.extensionClipCullDistance ? "#extension GL_ANGLE_clip_cull_distance : require" : "", e3.extensionMultiDraw ? "#extension GL_ANGLE_multi_draw : require" : ""].filter(yr2).join("\n");
  })(n2), m2 = (function(e3) {
    const t3 = [];
    for (const n3 in e3) {
      const i3 = e3[n3];
      false !== i3 && t3.push("#define " + n3 + " " + i3);
    }
    return t3.join("\n");
  })(a2), h2 = r2.createProgram();
  let _2, g2, v2 = n2.glslVersion ? "#version " + n2.glslVersion + "\n" : "";
  n2.isRawShaderMaterial ? (_2 = ["#define SHADER_TYPE " + n2.shaderType, "#define SHADER_NAME " + n2.shaderName, m2].filter(yr2).join("\n"), _2.length > 0 && (_2 += "\n"), g2 = ["#define SHADER_TYPE " + n2.shaderType, "#define SHADER_NAME " + n2.shaderName, m2].filter(yr2).join("\n"), g2.length > 0 && (g2 += "\n")) : (_2 = [Xr2(n2), "#define SHADER_TYPE " + n2.shaderType, "#define SHADER_NAME " + n2.shaderName, m2, n2.extensionClipCullDistance ? "#define USE_CLIP_DISTANCE" : "", n2.batching ? "#define USE_BATCHING" : "", n2.batchingColor ? "#define USE_BATCHING_COLOR" : "", n2.instancing ? "#define USE_INSTANCING" : "", n2.instancingColor ? "#define USE_INSTANCING_COLOR" : "", n2.instancingMorph ? "#define USE_INSTANCING_MORPH" : "", n2.useFog && n2.fog ? "#define USE_FOG" : "", n2.useFog && n2.fogExp2 ? "#define FOG_EXP2" : "", n2.map ? "#define USE_MAP" : "", n2.envMap ? "#define USE_ENVMAP" : "", n2.envMap ? "#define " + d2 : "", n2.lightMap ? "#define USE_LIGHTMAP" : "", n2.aoMap ? "#define USE_AOMAP" : "", n2.bumpMap ? "#define USE_BUMPMAP" : "", n2.normalMap ? "#define USE_NORMALMAP" : "", n2.normalMapObjectSpace ? "#define USE_NORMALMAP_OBJECTSPACE" : "", n2.normalMapTangentSpace ? "#define USE_NORMALMAP_TANGENTSPACE" : "", n2.displacementMap ? "#define USE_DISPLACEMENTMAP" : "", n2.emissiveMap ? "#define USE_EMISSIVEMAP" : "", n2.anisotropy ? "#define USE_ANISOTROPY" : "", n2.anisotropyMap ? "#define USE_ANISOTROPYMAP" : "", n2.clearcoatMap ? "#define USE_CLEARCOATMAP" : "", n2.clearcoatRoughnessMap ? "#define USE_CLEARCOAT_ROUGHNESSMAP" : "", n2.clearcoatNormalMap ? "#define USE_CLEARCOAT_NORMALMAP" : "", n2.iridescenceMap ? "#define USE_IRIDESCENCEMAP" : "", n2.iridescenceThicknessMap ? "#define USE_IRIDESCENCE_THICKNESSMAP" : "", n2.specularMap ? "#define USE_SPECULARMAP" : "", n2.specularColorMap ? "#define USE_SPECULAR_COLORMAP" : "", n2.specularIntensityMap ? "#define USE_SPECULAR_INTENSITYMAP" : "", n2.roughnessMap ? "#define USE_ROUGHNESSMAP" : "", n2.metalnessMap ? "#define USE_METALNESSMAP" : "", n2.alphaMap ? "#define USE_ALPHAMAP" : "", n2.alphaHash ? "#define USE_ALPHAHASH" : "", n2.transmission ? "#define USE_TRANSMISSION" : "", n2.transmissionMap ? "#define USE_TRANSMISSIONMAP" : "", n2.thicknessMap ? "#define USE_THICKNESSMAP" : "", n2.sheenColorMap ? "#define USE_SHEEN_COLORMAP" : "", n2.sheenRoughnessMap ? "#define USE_SHEEN_ROUGHNESSMAP" : "", n2.mapUv ? "#define MAP_UV " + n2.mapUv : "", n2.alphaMapUv ? "#define ALPHAMAP_UV " + n2.alphaMapUv : "", n2.lightMapUv ? "#define LIGHTMAP_UV " + n2.lightMapUv : "", n2.aoMapUv ? "#define AOMAP_UV " + n2.aoMapUv : "", n2.emissiveMapUv ? "#define EMISSIVEMAP_UV " + n2.emissiveMapUv : "", n2.bumpMapUv ? "#define BUMPMAP_UV " + n2.bumpMapUv : "", n2.normalMapUv ? "#define NORMALMAP_UV " + n2.normalMapUv : "", n2.displacementMapUv ? "#define DISPLACEMENTMAP_UV " + n2.displacementMapUv : "", n2.metalnessMapUv ? "#define METALNESSMAP_UV " + n2.metalnessMapUv : "", n2.roughnessMapUv ? "#define ROUGHNESSMAP_UV " + n2.roughnessMapUv : "", n2.anisotropyMapUv ? "#define ANISOTROPYMAP_UV " + n2.anisotropyMapUv : "", n2.clearcoatMapUv ? "#define CLEARCOATMAP_UV " + n2.clearcoatMapUv : "", n2.clearcoatNormalMapUv ? "#define CLEARCOAT_NORMALMAP_UV " + n2.clearcoatNormalMapUv : "", n2.clearcoatRoughnessMapUv ? "#define CLEARCOAT_ROUGHNESSMAP_UV " + n2.clearcoatRoughnessMapUv : "", n2.iridescenceMapUv ? "#define IRIDESCENCEMAP_UV " + n2.iridescenceMapUv : "", n2.iridescenceThicknessMapUv ? "#define IRIDESCENCE_THICKNESSMAP_UV " + n2.iridescenceThicknessMapUv : "", n2.sheenColorMapUv ? "#define SHEEN_COLORMAP_UV " + n2.sheenColorMapUv : "", n2.sheenRoughnessMapUv ? "#define SHEEN_ROUGHNESSMAP_UV " + n2.sheenRoughnessMapUv : "", n2.specularMapUv ? "#define SPECULARMAP_UV " + n2.specularMapUv : "", n2.specularColorMapUv ? "#define SPECULAR_COLORMAP_UV " + n2.specularColorMapUv : "", n2.specularIntensityMapUv ? "#define SPECULAR_INTENSITYMAP_UV " + n2.specularIntensityMapUv : "", n2.transmissionMapUv ? "#define TRANSMISSIONMAP_UV " + n2.transmissionMapUv : "", n2.thicknessMapUv ? "#define THICKNESSMAP_UV " + n2.thicknessMapUv : "", n2.vertexTangents && false === n2.flatShading ? "#define USE_TANGENT" : "", n2.vertexColors ? "#define USE_COLOR" : "", n2.vertexAlphas ? "#define USE_COLOR_ALPHA" : "", n2.vertexUv1s ? "#define USE_UV1" : "", n2.vertexUv2s ? "#define USE_UV2" : "", n2.vertexUv3s ? "#define USE_UV3" : "", n2.pointsUvs ? "#define USE_POINTS_UV" : "", n2.flatShading ? "#define FLAT_SHADED" : "", n2.skinning ? "#define USE_SKINNING" : "", n2.morphTargets ? "#define USE_MORPHTARGETS" : "", n2.morphNormals && false === n2.flatShading ? "#define USE_MORPHNORMALS" : "", n2.morphColors ? "#define USE_MORPHCOLORS" : "", n2.morphTargetsCount > 0 ? "#define MORPHTARGETS_TEXTURE_STRIDE " + n2.morphTextureStride : "", n2.morphTargetsCount > 0 ? "#define MORPHTARGETS_COUNT " + n2.morphTargetsCount : "", n2.doubleSided ? "#define DOUBLE_SIDED" : "", n2.flipSided ? "#define FLIP_SIDED" : "", n2.shadowMapEnabled ? "#define USE_SHADOWMAP" : "", n2.shadowMapEnabled ? "#define " + l2 : "", n2.sizeAttenuation ? "#define USE_SIZEATTENUATION" : "", n2.numLightProbes > 0 ? "#define USE_LIGHT_PROBES" : "", n2.logarithmicDepthBuffer ? "#define USE_LOGARITHMIC_DEPTH_BUFFER" : "", n2.reversedDepthBuffer ? "#define USE_REVERSED_DEPTH_BUFFER" : "", "uniform mat4 modelMatrix;", "uniform mat4 modelViewMatrix;", "uniform mat4 projectionMatrix;", "uniform mat4 viewMatrix;", "uniform mat3 normalMatrix;", "uniform vec3 cameraPosition;", "uniform bool isOrthographic;", "#ifdef USE_INSTANCING", "	attribute mat4 instanceMatrix;", "#endif", "#ifdef USE_INSTANCING_COLOR", "	attribute vec3 instanceColor;", "#endif", "#ifdef USE_INSTANCING_MORPH", "	uniform sampler2D morphTexture;", "#endif", "attribute vec3 position;", "attribute vec3 normal;", "attribute vec2 uv;", "#ifdef USE_UV1", "	attribute vec2 uv1;", "#endif", "#ifdef USE_UV2", "	attribute vec2 uv2;", "#endif", "#ifdef USE_UV3", "	attribute vec2 uv3;", "#endif", "#ifdef USE_TANGENT", "	attribute vec4 tangent;", "#endif", "#if defined( USE_COLOR_ALPHA )", "	attribute vec4 color;", "#elif defined( USE_COLOR )", "	attribute vec3 color;", "#endif", "#ifdef USE_SKINNING", "	attribute vec4 skinIndex;", "	attribute vec4 skinWeight;", "#endif", "\n"].filter(yr2).join("\n"), g2 = [Xr2(n2), "#define SHADER_TYPE " + n2.shaderType, "#define SHADER_NAME " + n2.shaderName, m2, n2.useFog && n2.fog ? "#define USE_FOG" : "", n2.useFog && n2.fogExp2 ? "#define FOG_EXP2" : "", n2.alphaToCoverage ? "#define ALPHA_TO_COVERAGE" : "", n2.map ? "#define USE_MAP" : "", n2.matcap ? "#define USE_MATCAP" : "", n2.envMap ? "#define USE_ENVMAP" : "", n2.envMap ? "#define " + c2 : "", n2.envMap ? "#define " + d2 : "", n2.envMap ? "#define " + u2 : "", f2 ? "#define CUBEUV_TEXEL_WIDTH " + f2.texelWidth : "", f2 ? "#define CUBEUV_TEXEL_HEIGHT " + f2.texelHeight : "", f2 ? "#define CUBEUV_MAX_MIP " + f2.maxMip + ".0" : "", n2.lightMap ? "#define USE_LIGHTMAP" : "", n2.aoMap ? "#define USE_AOMAP" : "", n2.bumpMap ? "#define USE_BUMPMAP" : "", n2.normalMap ? "#define USE_NORMALMAP" : "", n2.normalMapObjectSpace ? "#define USE_NORMALMAP_OBJECTSPACE" : "", n2.normalMapTangentSpace ? "#define USE_NORMALMAP_TANGENTSPACE" : "", n2.emissiveMap ? "#define USE_EMISSIVEMAP" : "", n2.anisotropy ? "#define USE_ANISOTROPY" : "", n2.anisotropyMap ? "#define USE_ANISOTROPYMAP" : "", n2.clearcoat ? "#define USE_CLEARCOAT" : "", n2.clearcoatMap ? "#define USE_CLEARCOATMAP" : "", n2.clearcoatRoughnessMap ? "#define USE_CLEARCOAT_ROUGHNESSMAP" : "", n2.clearcoatNormalMap ? "#define USE_CLEARCOAT_NORMALMAP" : "", n2.dispersion ? "#define USE_DISPERSION" : "", n2.iridescence ? "#define USE_IRIDESCENCE" : "", n2.iridescenceMap ? "#define USE_IRIDESCENCEMAP" : "", n2.iridescenceThicknessMap ? "#define USE_IRIDESCENCE_THICKNESSMAP" : "", n2.specularMap ? "#define USE_SPECULARMAP" : "", n2.specularColorMap ? "#define USE_SPECULAR_COLORMAP" : "", n2.specularIntensityMap ? "#define USE_SPECULAR_INTENSITYMAP" : "", n2.roughnessMap ? "#define USE_ROUGHNESSMAP" : "", n2.metalnessMap ? "#define USE_METALNESSMAP" : "", n2.alphaMap ? "#define USE_ALPHAMAP" : "", n2.alphaTest ? "#define USE_ALPHATEST" : "", n2.alphaHash ? "#define USE_ALPHAHASH" : "", n2.sheen ? "#define USE_SHEEN" : "", n2.sheenColorMap ? "#define USE_SHEEN_COLORMAP" : "", n2.sheenRoughnessMap ? "#define USE_SHEEN_ROUGHNESSMAP" : "", n2.transmission ? "#define USE_TRANSMISSION" : "", n2.transmissionMap ? "#define USE_TRANSMISSIONMAP" : "", n2.thicknessMap ? "#define USE_THICKNESSMAP" : "", n2.vertexTangents && false === n2.flatShading ? "#define USE_TANGENT" : "", n2.vertexColors || n2.instancingColor || n2.batchingColor ? "#define USE_COLOR" : "", n2.vertexAlphas ? "#define USE_COLOR_ALPHA" : "", n2.vertexUv1s ? "#define USE_UV1" : "", n2.vertexUv2s ? "#define USE_UV2" : "", n2.vertexUv3s ? "#define USE_UV3" : "", n2.pointsUvs ? "#define USE_POINTS_UV" : "", n2.gradientMap ? "#define USE_GRADIENTMAP" : "", n2.flatShading ? "#define FLAT_SHADED" : "", n2.doubleSided ? "#define DOUBLE_SIDED" : "", n2.flipSided ? "#define FLIP_SIDED" : "", n2.shadowMapEnabled ? "#define USE_SHADOWMAP" : "", n2.shadowMapEnabled ? "#define " + l2 : "", n2.premultipliedAlpha ? "#define PREMULTIPLIED_ALPHA" : "", n2.numLightProbes > 0 ? "#define USE_LIGHT_PROBES" : "", n2.decodeVideoTexture ? "#define DECODE_VIDEO_TEXTURE" : "", n2.decodeVideoTextureEmissive ? "#define DECODE_VIDEO_TEXTURE_EMISSIVE" : "", n2.logarithmicDepthBuffer ? "#define USE_LOGARITHMIC_DEPTH_BUFFER" : "", n2.reversedDepthBuffer ? "#define USE_REVERSED_DEPTH_BUFFER" : "", "uniform mat4 viewMatrix;", "uniform vec3 cameraPosition;", "uniform bool isOrthographic;", n2.toneMapping !== $ ? "#define TONE_MAPPING" : "", n2.toneMapping !== $ ? Gn2.tonemapping_pars_fragment : "", n2.toneMapping !== $ ? wr2("toneMapping", n2.toneMapping) : "", n2.dithering ? "#define DITHERING" : "", n2.opaque ? "#define OPAQUE" : "", Gn2.colorspace_pars_fragment, Ur2("linearToOutputTexel", n2.outputColorSpace), Nr2(), n2.useDepthPacking ? "#define DEPTH_PACKING " + n2.depthPacking : "", "\n"].filter(yr2).join("\n")), o2 = Gr2(o2), o2 = Fr2(o2, n2), o2 = Or2(o2, n2), s2 = Gr2(s2), s2 = Fr2(s2, n2), s2 = Or2(s2, n2), o2 = kr2(o2), s2 = kr2(s2), true !== n2.isRawShaderMaterial && (v2 = "#version 300 es\n", _2 = [p2, "#define attribute in", "#define varying out", "#define texture2D texture"].join("\n") + "\n" + _2, g2 = ["#define varying in", n2.glslVersion === ji ? "" : "layout(location = 0) out highp vec4 pc_fragColor;", n2.glslVersion === ji ? "" : "#define gl_FragColor pc_fragColor", "#define gl_FragDepthEXT gl_FragDepth", "#define texture2D texture", "#define textureCube texture", "#define texture2DProj textureProj", "#define texture2DLodEXT textureLod", "#define texture2DProjLodEXT textureProjLod", "#define textureCubeLodEXT textureLod", "#define texture2DGradEXT textureGrad", "#define texture2DProjGradEXT textureProjGrad", "#define textureCubeGradEXT textureGrad"].join("\n") + "\n" + g2);
  const S2 = v2 + _2 + o2, T2 = v2 + g2 + s2, M2 = br2(r2, r2.VERTEX_SHADER, S2), x2 = br2(r2, r2.FRAGMENT_SHADER, T2);
  function A2(t3) {
    if (e2.debug.checkShaderErrors) {
      const n3 = r2.getProgramInfoLog(h2) || "", i3 = r2.getShaderInfoLog(M2) || "", a3 = r2.getShaderInfoLog(x2) || "", o3 = n3.trim(), s3 = i3.trim(), l3 = a3.trim();
      let c3 = true, d3 = true;
      if (false === r2.getProgramParameter(h2, r2.LINK_STATUS)) if (c3 = false, "function" == typeof e2.debug.onShaderError) e2.debug.onShaderError(r2, h2, M2, x2);
      else {
        const e3 = Lr2(r2, M2, "vertex"), n4 = Lr2(r2, x2, "fragment");
        rs("THREE.WebGLProgram: Shader Error " + r2.getError() + " - VALIDATE_STATUS " + r2.getProgramParameter(h2, r2.VALIDATE_STATUS) + "\n\nMaterial Name: " + t3.name + "\nMaterial Type: " + t3.type + "\n\nProgram Info Log: " + o3 + "\n" + e3 + "\n" + n4);
      }
      else "" !== o3 ? ss("WebGLProgram: Program Info Log:", o3) : "" !== s3 && "" !== l3 || (d3 = false);
      d3 && (t3.diagnostics = { runnable: c3, programLog: o3, vertexShader: { log: s3, prefix: _2 }, fragmentShader: { log: l3, prefix: g2 } });
    }
    r2.deleteShader(M2), r2.deleteShader(x2), R2 = new Rr2(r2, h2), b2 = (function(e3, t4) {
      const n3 = {}, i3 = e3.getProgramParameter(t4, e3.ACTIVE_ATTRIBUTES);
      for (let r3 = 0; r3 < i3; r3++) {
        const i4 = e3.getActiveAttrib(t4, r3), a3 = i4.name;
        let o3 = 1;
        i4.type === e3.FLOAT_MAT2 && (o3 = 2), i4.type === e3.FLOAT_MAT3 && (o3 = 3), i4.type === e3.FLOAT_MAT4 && (o3 = 4), n3[a3] = { type: i4.type, location: e3.getAttribLocation(t4, a3), locationSize: o3 };
      }
      return n3;
    })(r2, h2);
  }
  let R2, b2;
  r2.attachShader(h2, M2), r2.attachShader(h2, x2), void 0 !== n2.index0AttributeName ? r2.bindAttribLocation(h2, 0, n2.index0AttributeName) : true === n2.morphTargets && r2.bindAttribLocation(h2, 0, "position"), r2.linkProgram(h2), this.getUniforms = function() {
    return void 0 === R2 && A2(this), R2;
  }, this.getAttributes = function() {
    return void 0 === b2 && A2(this), b2;
  };
  let C2 = false === n2.rendererExtensionParallelShaderCompile;
  return this.isReady = function() {
    return false === C2 && (C2 = r2.getProgramParameter(h2, 37297)), C2;
  }, this.destroy = function() {
    i2.releaseStatesOfProgram(this), r2.deleteProgram(h2), this.program = void 0;
  }, this.type = n2.shaderType, this.name = n2.shaderName, this.id = Cr2++, this.cacheKey = t2, this.usedTimes = 1, this.program = h2, this.vertexShader = M2, this.fragmentShader = x2, this;
}
var $r2 = 0;
var Qr2 = class {
  constructor() {
    this.shaderCache = /* @__PURE__ */ new Map(), this.materialCache = /* @__PURE__ */ new Map();
  }
  update(e2) {
    const t2 = e2.vertexShader, n2 = e2.fragmentShader, i2 = this._getShaderStage(t2), r2 = this._getShaderStage(n2), a2 = this._getShaderCacheForMaterial(e2);
    return false === a2.has(i2) && (a2.add(i2), i2.usedTimes++), false === a2.has(r2) && (a2.add(r2), r2.usedTimes++), this;
  }
  remove(e2) {
    const t2 = this.materialCache.get(e2);
    for (const e3 of t2) e3.usedTimes--, 0 === e3.usedTimes && this.shaderCache.delete(e3.code);
    return this.materialCache.delete(e2), this;
  }
  getVertexShaderID(e2) {
    return this._getShaderStage(e2.vertexShader).id;
  }
  getFragmentShaderID(e2) {
    return this._getShaderStage(e2.fragmentShader).id;
  }
  dispose() {
    this.shaderCache.clear(), this.materialCache.clear();
  }
  _getShaderCacheForMaterial(e2) {
    const t2 = this.materialCache;
    let n2 = t2.get(e2);
    return void 0 === n2 && (n2 = /* @__PURE__ */ new Set(), t2.set(e2, n2)), n2;
  }
  _getShaderStage(e2) {
    const t2 = this.shaderCache;
    let n2 = t2.get(e2);
    return void 0 === n2 && (n2 = new Jr2(e2), t2.set(e2, n2)), n2;
  }
};
var Jr2 = class {
  constructor(e2) {
    this.id = $r2++, this.code = e2, this.usedTimes = 0;
  }
};
function ea2(e2, t2, n2, i2, r2, o2, s2) {
  const l2 = new kr(), d2 = new Qr2(), u2 = /* @__PURE__ */ new Set(), f2 = [], h2 = /* @__PURE__ */ new Map(), _2 = r2.logarithmicDepthBuffer;
  let g2 = r2.precision;
  const v2 = { MeshDepthMaterial: "depth", MeshDistanceMaterial: "distance", MeshNormalMaterial: "normal", MeshBasicMaterial: "basic", MeshLambertMaterial: "lambert", MeshPhongMaterial: "phong", MeshToonMaterial: "toon", MeshStandardMaterial: "physical", MeshPhysicalMaterial: "physical", MeshMatcapMaterial: "matcap", LineBasicMaterial: "basic", LineDashedMaterial: "dashed", PointsMaterial: "points", ShadowMaterial: "shadow", SpriteMaterial: "sprite" };
  function S2(e3) {
    return u2.add(e3), 0 === e3 ? "uv" : `uv${e3}`;
  }
  return { getParameters: function(o3, l3, f3, h3, T2) {
    const M2 = h3.fog, x2 = T2.geometry, A2 = o3.isMeshStandardMaterial ? h3.environment : null, R2 = (o3.isMeshStandardMaterial ? n2 : t2).get(o3.envMap || A2), b2 = R2 && R2.mapping === dt ? R2.image.height : null, C2 = v2[o3.type];
    null !== o3.precision && (g2 = r2.getMaxPrecision(o3.precision), g2 !== o3.precision && ss("WebGLProgram.getParameters:", o3.precision, "not supported, using", g2, "instead."));
    const P2 = x2.morphAttributes.position || x2.morphAttributes.normal || x2.morphAttributes.color, L2 = void 0 !== P2 ? P2.length : 0;
    let U2, D2, w2, N2, y2 = 0;
    if (void 0 !== x2.morphAttributes.position && (y2 = 1), void 0 !== x2.morphAttributes.normal && (y2 = 2), void 0 !== x2.morphAttributes.color && (y2 = 3), C2) {
      const e3 = Vn2[C2];
      U2 = e3.vertexShader, D2 = e3.fragmentShader;
    } else U2 = o3.vertexShader, D2 = o3.fragmentShader, d2.update(o3), w2 = d2.getVertexShaderID(o3), N2 = d2.getFragmentShaderID(o3);
    const F2 = e2.getRenderTarget(), O2 = e2.state.buffers.depth.getReversed(), B2 = true === T2.isInstancedMesh, H2 = true === T2.isBatchedMesh, V2 = !!o3.map, W2 = !!o3.matcap, k2 = !!R2, z2 = !!o3.aoMap, X2 = !!o3.lightMap, Y2 = !!o3.bumpMap, K2 = !!o3.normalMap, q2 = !!o3.displacementMap, j2 = !!o3.emissiveMap, Z2 = !!o3.metalnessMap, $2 = !!o3.roughnessMap, Q2 = o3.anisotropy > 0, J2 = o3.clearcoat > 0, ee2 = o3.dispersion > 0, te2 = o3.iridescence > 0, ne2 = o3.sheen > 0, ie2 = o3.transmission > 0, re2 = Q2 && !!o3.anisotropyMap, ae2 = J2 && !!o3.clearcoatMap, oe2 = J2 && !!o3.clearcoatNormalMap, se2 = J2 && !!o3.clearcoatRoughnessMap, le2 = te2 && !!o3.iridescenceMap, ce2 = te2 && !!o3.iridescenceThicknessMap, de2 = ne2 && !!o3.sheenColorMap, ue2 = ne2 && !!o3.sheenRoughnessMap, fe2 = !!o3.specularMap, pe2 = !!o3.specularColorMap, me2 = !!o3.specularIntensityMap, he2 = ie2 && !!o3.transmissionMap, Se2 = ie2 && !!o3.thicknessMap, Te2 = !!o3.gradientMap, Me2 = !!o3.alphaMap, xe2 = o3.alphaTest > 0, Ae2 = !!o3.alphaHash, Re2 = !!o3.extensions;
    let be2 = $;
    o3.toneMapped && (null !== F2 && true !== F2.isXRRenderTarget || (be2 = e2.toneMapping));
    const Ce2 = { shaderID: C2, shaderType: o3.type, shaderName: o3.name, vertexShader: U2, fragmentShader: D2, defines: o3.defines, customVertexShaderID: w2, customFragmentShaderID: N2, isRawShaderMaterial: true === o3.isRawShaderMaterial, glslVersion: o3.glslVersion, precision: g2, batching: H2, batchingColor: H2 && null !== T2._colorsTexture, instancing: B2, instancingColor: B2 && null !== T2.instanceColor, instancingMorph: B2 && null !== T2.morphTexture, outputColorSpace: null === F2 ? e2.outputColorSpace : true === F2.isXRRenderTarget ? F2.texture.colorSpace : ti, alphaToCoverage: !!o3.alphaToCoverage, map: V2, matcap: W2, envMap: k2, envMapMode: k2 && R2.mapping, envMapCubeUVHeight: b2, aoMap: z2, lightMap: X2, bumpMap: Y2, normalMap: K2, displacementMap: q2, emissiveMap: j2, normalMapObjectSpace: K2 && o3.normalMapType === $e, normalMapTangentSpace: K2 && o3.normalMapType === Ge, metalnessMap: Z2, roughnessMap: $2, anisotropy: Q2, anisotropyMap: re2, clearcoat: J2, clearcoatMap: ae2, clearcoatNormalMap: oe2, clearcoatRoughnessMap: se2, dispersion: ee2, iridescence: te2, iridescenceMap: le2, iridescenceThicknessMap: ce2, sheen: ne2, sheenColorMap: de2, sheenRoughnessMap: ue2, specularMap: fe2, specularColorMap: pe2, specularIntensityMap: me2, transmission: ie2, transmissionMap: he2, thicknessMap: Se2, gradientMap: Te2, opaque: false === o3.transparent && o3.blending === y && false === o3.alphaToCoverage, alphaMap: Me2, alphaTest: xe2, alphaHash: Ae2, combine: o3.combine, mapUv: V2 && S2(o3.map.channel), aoMapUv: z2 && S2(o3.aoMap.channel), lightMapUv: X2 && S2(o3.lightMap.channel), bumpMapUv: Y2 && S2(o3.bumpMap.channel), normalMapUv: K2 && S2(o3.normalMap.channel), displacementMapUv: q2 && S2(o3.displacementMap.channel), emissiveMapUv: j2 && S2(o3.emissiveMap.channel), metalnessMapUv: Z2 && S2(o3.metalnessMap.channel), roughnessMapUv: $2 && S2(o3.roughnessMap.channel), anisotropyMapUv: re2 && S2(o3.anisotropyMap.channel), clearcoatMapUv: ae2 && S2(o3.clearcoatMap.channel), clearcoatNormalMapUv: oe2 && S2(o3.clearcoatNormalMap.channel), clearcoatRoughnessMapUv: se2 && S2(o3.clearcoatRoughnessMap.channel), iridescenceMapUv: le2 && S2(o3.iridescenceMap.channel), iridescenceThicknessMapUv: ce2 && S2(o3.iridescenceThicknessMap.channel), sheenColorMapUv: de2 && S2(o3.sheenColorMap.channel), sheenRoughnessMapUv: ue2 && S2(o3.sheenRoughnessMap.channel), specularMapUv: fe2 && S2(o3.specularMap.channel), specularColorMapUv: pe2 && S2(o3.specularColorMap.channel), specularIntensityMapUv: me2 && S2(o3.specularIntensityMap.channel), transmissionMapUv: he2 && S2(o3.transmissionMap.channel), thicknessMapUv: Se2 && S2(o3.thicknessMap.channel), alphaMapUv: Me2 && S2(o3.alphaMap.channel), vertexTangents: !!x2.attributes.tangent && (K2 || Q2), vertexColors: o3.vertexColors, vertexAlphas: true === o3.vertexColors && !!x2.attributes.color && 4 === x2.attributes.color.itemSize, pointsUvs: true === T2.isPoints && !!x2.attributes.uv && (V2 || Me2), fog: !!M2, useFog: true === o3.fog, fogExp2: !!M2 && M2.isFogExp2, flatShading: true === o3.flatShading && false === o3.wireframe, sizeAttenuation: true === o3.sizeAttenuation, logarithmicDepthBuffer: _2, reversedDepthBuffer: O2, skinning: true === T2.isSkinnedMesh, morphTargets: void 0 !== x2.morphAttributes.position, morphNormals: void 0 !== x2.morphAttributes.normal, morphColors: void 0 !== x2.morphAttributes.color, morphTargetsCount: L2, morphTextureStride: y2, numDirLights: l3.directional.length, numPointLights: l3.point.length, numSpotLights: l3.spot.length, numSpotLightMaps: l3.spotLightMap.length, numRectAreaLights: l3.rectArea.length, numHemiLights: l3.hemi.length, numDirLightShadows: l3.directionalShadowMap.length, numPointLightShadows: l3.pointShadowMap.length, numSpotLightShadows: l3.spotShadowMap.length, numSpotLightShadowsWithMaps: l3.numSpotLightShadowsWithMaps, numLightProbes: l3.numLightProbes, numClippingPlanes: s2.numPlanes, numClipIntersection: s2.numIntersection, dithering: o3.dithering, shadowMapEnabled: e2.shadowMap.enabled && f3.length > 0, shadowMapType: e2.shadowMap.type, toneMapping: be2, decodeVideoTexture: V2 && true === o3.map.isVideoTexture && Is.getTransfer(o3.map.colorSpace) === ii, decodeVideoTextureEmissive: j2 && true === o3.emissiveMap.isVideoTexture && Is.getTransfer(o3.emissiveMap.colorSpace) === ii, premultipliedAlpha: o3.premultipliedAlpha, doubleSided: o3.side === p, flipSided: o3.side === d, useDepthPacking: o3.depthPacking >= 0, depthPacking: o3.depthPacking || 0, index0AttributeName: o3.index0AttributeName, extensionClipCullDistance: Re2 && true === o3.extensions.clipCullDistance && i2.has("WEBGL_clip_cull_distance"), extensionMultiDraw: (Re2 && true === o3.extensions.multiDraw || H2) && i2.has("WEBGL_multi_draw"), rendererExtensionParallelShaderCompile: i2.has("KHR_parallel_shader_compile"), customProgramCacheKey: o3.customProgramCacheKey() };
    return Ce2.vertexUv1s = u2.has(1), Ce2.vertexUv2s = u2.has(2), Ce2.vertexUv3s = u2.has(3), u2.clear(), Ce2;
  }, getProgramCacheKey: function(t3) {
    const n3 = [];
    if (t3.shaderID ? n3.push(t3.shaderID) : (n3.push(t3.customVertexShaderID), n3.push(t3.customFragmentShaderID)), void 0 !== t3.defines) for (const e3 in t3.defines) n3.push(e3), n3.push(t3.defines[e3]);
    return false === t3.isRawShaderMaterial && (!(function(e3, t4) {
      e3.push(t4.precision), e3.push(t4.outputColorSpace), e3.push(t4.envMapMode), e3.push(t4.envMapCubeUVHeight), e3.push(t4.mapUv), e3.push(t4.alphaMapUv), e3.push(t4.lightMapUv), e3.push(t4.aoMapUv), e3.push(t4.bumpMapUv), e3.push(t4.normalMapUv), e3.push(t4.displacementMapUv), e3.push(t4.emissiveMapUv), e3.push(t4.metalnessMapUv), e3.push(t4.roughnessMapUv), e3.push(t4.anisotropyMapUv), e3.push(t4.clearcoatMapUv), e3.push(t4.clearcoatNormalMapUv), e3.push(t4.clearcoatRoughnessMapUv), e3.push(t4.iridescenceMapUv), e3.push(t4.iridescenceThicknessMapUv), e3.push(t4.sheenColorMapUv), e3.push(t4.sheenRoughnessMapUv), e3.push(t4.specularMapUv), e3.push(t4.specularColorMapUv), e3.push(t4.specularIntensityMapUv), e3.push(t4.transmissionMapUv), e3.push(t4.thicknessMapUv), e3.push(t4.combine), e3.push(t4.fogExp2), e3.push(t4.sizeAttenuation), e3.push(t4.morphTargetsCount), e3.push(t4.morphAttributeCount), e3.push(t4.numDirLights), e3.push(t4.numPointLights), e3.push(t4.numSpotLights), e3.push(t4.numSpotLightMaps), e3.push(t4.numHemiLights), e3.push(t4.numRectAreaLights), e3.push(t4.numDirLightShadows), e3.push(t4.numPointLightShadows), e3.push(t4.numSpotLightShadows), e3.push(t4.numSpotLightShadowsWithMaps), e3.push(t4.numLightProbes), e3.push(t4.shadowMapType), e3.push(t4.toneMapping), e3.push(t4.numClippingPlanes), e3.push(t4.numClipIntersection), e3.push(t4.depthPacking);
    })(n3, t3), (function(e3, t4) {
      l2.disableAll(), t4.instancing && l2.enable(0);
      t4.instancingColor && l2.enable(1);
      t4.instancingMorph && l2.enable(2);
      t4.matcap && l2.enable(3);
      t4.envMap && l2.enable(4);
      t4.normalMapObjectSpace && l2.enable(5);
      t4.normalMapTangentSpace && l2.enable(6);
      t4.clearcoat && l2.enable(7);
      t4.iridescence && l2.enable(8);
      t4.alphaTest && l2.enable(9);
      t4.vertexColors && l2.enable(10);
      t4.vertexAlphas && l2.enable(11);
      t4.vertexUv1s && l2.enable(12);
      t4.vertexUv2s && l2.enable(13);
      t4.vertexUv3s && l2.enable(14);
      t4.vertexTangents && l2.enable(15);
      t4.anisotropy && l2.enable(16);
      t4.alphaHash && l2.enable(17);
      t4.batching && l2.enable(18);
      t4.dispersion && l2.enable(19);
      t4.batchingColor && l2.enable(20);
      t4.gradientMap && l2.enable(21);
      e3.push(l2.mask), l2.disableAll(), t4.fog && l2.enable(0);
      t4.useFog && l2.enable(1);
      t4.flatShading && l2.enable(2);
      t4.logarithmicDepthBuffer && l2.enable(3);
      t4.reversedDepthBuffer && l2.enable(4);
      t4.skinning && l2.enable(5);
      t4.morphTargets && l2.enable(6);
      t4.morphNormals && l2.enable(7);
      t4.morphColors && l2.enable(8);
      t4.premultipliedAlpha && l2.enable(9);
      t4.shadowMapEnabled && l2.enable(10);
      t4.doubleSided && l2.enable(11);
      t4.flipSided && l2.enable(12);
      t4.useDepthPacking && l2.enable(13);
      t4.dithering && l2.enable(14);
      t4.transmission && l2.enable(15);
      t4.sheen && l2.enable(16);
      t4.opaque && l2.enable(17);
      t4.pointsUvs && l2.enable(18);
      t4.decodeVideoTexture && l2.enable(19);
      t4.decodeVideoTextureEmissive && l2.enable(20);
      t4.alphaToCoverage && l2.enable(21);
      e3.push(l2.mask);
    })(n3, t3), n3.push(e2.outputColorSpace)), n3.push(t3.customProgramCacheKey), n3.join();
  }, getUniforms: function(e3) {
    const t3 = v2[e3.type];
    let n3;
    if (t3) {
      const e4 = Vn2[t3];
      n3 = oa.clone(e4.uniforms);
    } else n3 = e3.uniforms;
    return n3;
  }, acquireProgram: function(t3, n3) {
    let i3 = h2.get(n3);
    return void 0 !== i3 ? ++i3.usedTimes : (i3 = new Zr2(e2, n3, t3, o2), f2.push(i3), h2.set(n3, i3)), i3;
  }, releaseProgram: function(e3) {
    if (0 === --e3.usedTimes) {
      const t3 = f2.indexOf(e3);
      f2[t3] = f2[f2.length - 1], f2.pop(), h2.delete(e3.cacheKey), e3.destroy();
    }
  }, releaseShaderCache: function(e3) {
    d2.remove(e3);
  }, programs: f2, dispose: function() {
    d2.dispose();
  } };
}
function ta2() {
  let e2 = /* @__PURE__ */ new WeakMap();
  return { has: function(t2) {
    return e2.has(t2);
  }, get: function(t2) {
    let n2 = e2.get(t2);
    return void 0 === n2 && (n2 = {}, e2.set(t2, n2)), n2;
  }, remove: function(t2) {
    e2.delete(t2);
  }, update: function(t2, n2, i2) {
    e2.get(t2)[n2] = i2;
  }, dispose: function() {
    e2 = /* @__PURE__ */ new WeakMap();
  } };
}
function na2(e2, t2) {
  return e2.groupOrder !== t2.groupOrder ? e2.groupOrder - t2.groupOrder : e2.renderOrder !== t2.renderOrder ? e2.renderOrder - t2.renderOrder : e2.material.id !== t2.material.id ? e2.material.id - t2.material.id : e2.z !== t2.z ? e2.z - t2.z : e2.id - t2.id;
}
function ia2(e2, t2) {
  return e2.groupOrder !== t2.groupOrder ? e2.groupOrder - t2.groupOrder : e2.renderOrder !== t2.renderOrder ? e2.renderOrder - t2.renderOrder : e2.z !== t2.z ? t2.z - e2.z : e2.id - t2.id;
}
function ra2() {
  const e2 = [];
  let t2 = 0;
  const n2 = [], i2 = [], r2 = [];
  function a2(n3, i3, r3, a3, o2, s2) {
    let l2 = e2[t2];
    return void 0 === l2 ? (l2 = { id: n3.id, object: n3, geometry: i3, material: r3, groupOrder: a3, renderOrder: n3.renderOrder, z: o2, group: s2 }, e2[t2] = l2) : (l2.id = n3.id, l2.object = n3, l2.geometry = i3, l2.material = r3, l2.groupOrder = a3, l2.renderOrder = n3.renderOrder, l2.z = o2, l2.group = s2), t2++, l2;
  }
  return { opaque: n2, transmissive: i2, transparent: r2, init: function() {
    t2 = 0, n2.length = 0, i2.length = 0, r2.length = 0;
  }, push: function(e3, t3, o2, s2, l2, c2) {
    const d2 = a2(e3, t3, o2, s2, l2, c2);
    o2.transmission > 0 ? i2.push(d2) : true === o2.transparent ? r2.push(d2) : n2.push(d2);
  }, unshift: function(e3, t3, o2, s2, l2, c2) {
    const d2 = a2(e3, t3, o2, s2, l2, c2);
    o2.transmission > 0 ? i2.unshift(d2) : true === o2.transparent ? r2.unshift(d2) : n2.unshift(d2);
  }, finish: function() {
    for (let n3 = t2, i3 = e2.length; n3 < i3; n3++) {
      const t3 = e2[n3];
      if (null === t3.id) break;
      t3.id = null, t3.object = null, t3.geometry = null, t3.material = null, t3.group = null;
    }
  }, sort: function(e3, t3) {
    n2.length > 1 && n2.sort(e3 || na2), i2.length > 1 && i2.sort(t3 || ia2), r2.length > 1 && r2.sort(t3 || ia2);
  } };
}
function aa2() {
  let e2 = /* @__PURE__ */ new WeakMap();
  return { get: function(t2, n2) {
    const i2 = e2.get(t2);
    let r2;
    return void 0 === i2 ? (r2 = new ra2(), e2.set(t2, [r2])) : n2 >= i2.length ? (r2 = new ra2(), i2.push(r2)) : r2 = i2[n2], r2;
  }, dispose: function() {
    e2 = /* @__PURE__ */ new WeakMap();
  } };
}
function oa2() {
  const e2 = {};
  return { get: function(t2) {
    if (void 0 !== e2[t2.id]) return e2[t2.id];
    let i2;
    switch (t2.type) {
      case "DirectionalLight":
        i2 = { direction: new ws(), color: new pn() };
        break;
      case "SpotLight":
        i2 = { position: new ws(), direction: new ws(), color: new pn(), distance: 0, coneCos: 0, penumbraCos: 0, decay: 0 };
        break;
      case "PointLight":
        i2 = { position: new ws(), color: new pn(), distance: 0, decay: 0 };
        break;
      case "HemisphereLight":
        i2 = { direction: new ws(), skyColor: new pn(), groundColor: new pn() };
        break;
      case "RectAreaLight":
        i2 = { color: new pn(), position: new ws(), halfWidth: new ws(), halfHeight: new ws() };
    }
    return e2[t2.id] = i2, i2;
  } };
}
var sa2 = 0;
function la2(e2, t2) {
  return (t2.castShadow ? 2 : 0) - (e2.castShadow ? 2 : 0) + (t2.map ? 1 : 0) - (e2.map ? 1 : 0);
}
function ca2(e2) {
  const n2 = new oa2(), i2 = /* @__PURE__ */ (function() {
    const e3 = {};
    return { get: function(n3) {
      if (void 0 !== e3[n3.id]) return e3[n3.id];
      let i3;
      switch (n3.type) {
        case "DirectionalLight":
        case "SpotLight":
          i3 = { shadowIntensity: 1, shadowBias: 0, shadowNormalBias: 0, shadowRadius: 1, shadowMapSize: new bs() };
          break;
        case "PointLight":
          i3 = { shadowIntensity: 1, shadowBias: 0, shadowNormalBias: 0, shadowRadius: 1, shadowMapSize: new bs(), shadowCameraNear: 1, shadowCameraFar: 1e3 };
      }
      return e3[n3.id] = i3, i3;
    } };
  })(), a2 = { version: 0, hash: { directionalLength: -1, pointLength: -1, spotLength: -1, rectAreaLength: -1, hemiLength: -1, numDirectionalShadows: -1, numPointShadows: -1, numSpotShadows: -1, numSpotMaps: -1, numLightProbes: -1 }, ambient: [0, 0, 0], probe: [], directional: [], directionalShadow: [], directionalShadowMap: [], directionalShadowMatrix: [], spot: [], spotLightMap: [], spotShadow: [], spotShadowMap: [], spotLightMatrix: [], rectArea: [], rectAreaLTC1: null, rectAreaLTC2: null, point: [], pointShadow: [], pointShadowMap: [], pointShadowMatrix: [], hemi: [], numSpotLightShadowsWithMaps: 0, numLightProbes: 0 };
  for (let e3 = 0; e3 < 9; e3++) a2.probe.push(new ws());
  const o2 = new ws(), s2 = new vr(), l2 = new vr();
  return { setup: function(t2) {
    let r2 = 0, o3 = 0, s3 = 0;
    for (let e3 = 0; e3 < 9; e3++) a2.probe[e3].set(0, 0, 0);
    let l3 = 0, c2 = 0, d2 = 0, u2 = 0, f2 = 0, p2 = 0, m2 = 0, h2 = 0, _2 = 0, g2 = 0, v2 = 0;
    t2.sort(la2);
    for (let e3 = 0, E3 = t2.length; e3 < E3; e3++) {
      const E4 = t2[e3], S2 = E4.color, T2 = E4.intensity, M2 = E4.distance;
      let x2 = null;
      if (E4.shadow && E4.shadow.map && (x2 = E4.shadow.map.texture.format === Xt ? E4.shadow.map.texture : E4.shadow.map.depthTexture || E4.shadow.map.texture), E4.isAmbientLight) r2 += S2.r * T2, o3 += S2.g * T2, s3 += S2.b * T2;
      else if (E4.isLightProbe) {
        for (let e4 = 0; e4 < 9; e4++) a2.probe[e4].addScaledVector(E4.sh.coefficients[e4], T2);
        v2++;
      } else if (E4.isDirectionalLight) {
        const e4 = n2.get(E4);
        if (e4.color.copy(E4.color).multiplyScalar(E4.intensity), E4.castShadow) {
          const e5 = E4.shadow, t3 = i2.get(E4);
          t3.shadowIntensity = e5.intensity, t3.shadowBias = e5.bias, t3.shadowNormalBias = e5.normalBias, t3.shadowRadius = e5.radius, t3.shadowMapSize = e5.mapSize, a2.directionalShadow[l3] = t3, a2.directionalShadowMap[l3] = x2, a2.directionalShadowMatrix[l3] = E4.shadow.matrix, p2++;
        }
        a2.directional[l3] = e4, l3++;
      } else if (E4.isSpotLight) {
        const e4 = n2.get(E4);
        e4.position.setFromMatrixPosition(E4.matrixWorld), e4.color.copy(S2).multiplyScalar(T2), e4.distance = M2, e4.coneCos = Math.cos(E4.angle), e4.penumbraCos = Math.cos(E4.angle * (1 - E4.penumbra)), e4.decay = E4.decay, a2.spot[d2] = e4;
        const t3 = E4.shadow;
        if (E4.map && (a2.spotLightMap[_2] = E4.map, _2++, t3.updateMatrices(E4), E4.castShadow && g2++), a2.spotLightMatrix[d2] = t3.matrix, E4.castShadow) {
          const e5 = i2.get(E4);
          e5.shadowIntensity = t3.intensity, e5.shadowBias = t3.bias, e5.shadowNormalBias = t3.normalBias, e5.shadowRadius = t3.radius, e5.shadowMapSize = t3.mapSize, a2.spotShadow[d2] = e5, a2.spotShadowMap[d2] = x2, h2++;
        }
        d2++;
      } else if (E4.isRectAreaLight) {
        const e4 = n2.get(E4);
        e4.color.copy(S2).multiplyScalar(T2), e4.halfWidth.set(0.5 * E4.width, 0, 0), e4.halfHeight.set(0, 0.5 * E4.height, 0), a2.rectArea[u2] = e4, u2++;
      } else if (E4.isPointLight) {
        const e4 = n2.get(E4);
        if (e4.color.copy(E4.color).multiplyScalar(E4.intensity), e4.distance = E4.distance, e4.decay = E4.decay, E4.castShadow) {
          const e5 = E4.shadow, t3 = i2.get(E4);
          t3.shadowIntensity = e5.intensity, t3.shadowBias = e5.bias, t3.shadowNormalBias = e5.normalBias, t3.shadowRadius = e5.radius, t3.shadowMapSize = e5.mapSize, t3.shadowCameraNear = e5.camera.near, t3.shadowCameraFar = e5.camera.far, a2.pointShadow[c2] = t3, a2.pointShadowMap[c2] = x2, a2.pointShadowMatrix[c2] = E4.shadow.matrix, m2++;
        }
        a2.point[c2] = e4, c2++;
      } else if (E4.isHemisphereLight) {
        const e4 = n2.get(E4);
        e4.skyColor.copy(E4.color).multiplyScalar(T2), e4.groundColor.copy(E4.groundColor).multiplyScalar(T2), a2.hemi[f2] = e4, f2++;
      }
    }
    u2 > 0 && (true === e2.has("OES_texture_float_linear") ? (a2.rectAreaLTC1 = Hn2.LTC_FLOAT_1, a2.rectAreaLTC2 = Hn2.LTC_FLOAT_2) : (a2.rectAreaLTC1 = Hn2.LTC_HALF_1, a2.rectAreaLTC2 = Hn2.LTC_HALF_2)), a2.ambient[0] = r2, a2.ambient[1] = o3, a2.ambient[2] = s3;
    const E2 = a2.hash;
    E2.directionalLength === l3 && E2.pointLength === c2 && E2.spotLength === d2 && E2.rectAreaLength === u2 && E2.hemiLength === f2 && E2.numDirectionalShadows === p2 && E2.numPointShadows === m2 && E2.numSpotShadows === h2 && E2.numSpotMaps === _2 && E2.numLightProbes === v2 || (a2.directional.length = l3, a2.spot.length = d2, a2.rectArea.length = u2, a2.point.length = c2, a2.hemi.length = f2, a2.directionalShadow.length = p2, a2.directionalShadowMap.length = p2, a2.pointShadow.length = m2, a2.pointShadowMap.length = m2, a2.spotShadow.length = h2, a2.spotShadowMap.length = h2, a2.directionalShadowMatrix.length = p2, a2.pointShadowMatrix.length = m2, a2.spotLightMatrix.length = h2 + _2 - g2, a2.spotLightMap.length = _2, a2.numSpotLightShadowsWithMaps = g2, a2.numLightProbes = v2, E2.directionalLength = l3, E2.pointLength = c2, E2.spotLength = d2, E2.rectAreaLength = u2, E2.hemiLength = f2, E2.numDirectionalShadows = p2, E2.numPointShadows = m2, E2.numSpotShadows = h2, E2.numSpotMaps = _2, E2.numLightProbes = v2, a2.version = sa2++);
  }, setupView: function(e3, t2) {
    let n3 = 0, i3 = 0, r2 = 0, c2 = 0, d2 = 0;
    const u2 = t2.matrixWorldInverse;
    for (let t3 = 0, f2 = e3.length; t3 < f2; t3++) {
      const f3 = e3[t3];
      if (f3.isDirectionalLight) {
        const e4 = a2.directional[n3];
        e4.direction.setFromMatrixPosition(f3.matrixWorld), o2.setFromMatrixPosition(f3.target.matrixWorld), e4.direction.sub(o2), e4.direction.transformDirection(u2), n3++;
      } else if (f3.isSpotLight) {
        const e4 = a2.spot[r2];
        e4.position.setFromMatrixPosition(f3.matrixWorld), e4.position.applyMatrix4(u2), e4.direction.setFromMatrixPosition(f3.matrixWorld), o2.setFromMatrixPosition(f3.target.matrixWorld), e4.direction.sub(o2), e4.direction.transformDirection(u2), r2++;
      } else if (f3.isRectAreaLight) {
        const e4 = a2.rectArea[c2];
        e4.position.setFromMatrixPosition(f3.matrixWorld), e4.position.applyMatrix4(u2), l2.identity(), s2.copy(f3.matrixWorld), s2.premultiply(u2), l2.extractRotation(s2), e4.halfWidth.set(0.5 * f3.width, 0, 0), e4.halfHeight.set(0, 0.5 * f3.height, 0), e4.halfWidth.applyMatrix4(l2), e4.halfHeight.applyMatrix4(l2), c2++;
      } else if (f3.isPointLight) {
        const e4 = a2.point[i3];
        e4.position.setFromMatrixPosition(f3.matrixWorld), e4.position.applyMatrix4(u2), i3++;
      } else if (f3.isHemisphereLight) {
        const e4 = a2.hemi[d2];
        e4.direction.setFromMatrixPosition(f3.matrixWorld), e4.direction.transformDirection(u2), d2++;
      }
    }
  }, state: a2 };
}
function da2(e2) {
  const t2 = new ca2(e2), n2 = [], i2 = [];
  const r2 = { lightsArray: n2, shadowsArray: i2, camera: null, lights: t2, transmissionRenderTarget: {} };
  return { init: function(e3) {
    r2.camera = e3, n2.length = 0, i2.length = 0;
  }, state: r2, setupLights: function() {
    t2.setup(n2);
  }, setupLightsView: function(e3) {
    t2.setupView(n2, e3);
  }, pushLight: function(e3) {
    n2.push(e3);
  }, pushShadow: function(e3) {
    i2.push(e3);
  } };
}
function ua2(e2) {
  let t2 = /* @__PURE__ */ new WeakMap();
  return { get: function(n2, i2 = 0) {
    const r2 = t2.get(n2);
    let a2;
    return void 0 === r2 ? (a2 = new da2(e2), t2.set(n2, [a2])) : i2 >= r2.length ? (a2 = new da2(e2), r2.push(a2)) : a2 = r2[i2], a2;
  }, dispose: function() {
    t2 = /* @__PURE__ */ new WeakMap();
  } };
}
var fa2 = [new ws(1, 0, 0), new ws(-1, 0, 0), new ws(0, 1, 0), new ws(0, -1, 0), new ws(0, 0, 1), new ws(0, 0, -1)];
var pa2 = [new ws(0, -1, 0), new ws(0, -1, 0), new ws(0, 0, 1), new ws(0, 0, -1), new ws(0, -1, 0), new ws(0, -1, 0)];
var ma2 = new vr();
var ha2 = new ws();
var _a2 = new ws();
function ga2(e2, n2, i2) {
  let r2 = new _o();
  const a2 = new bs(), s2 = new bs(), d2 = new js(), u2 = new rc(), f2 = new nc(), p2 = {}, m2 = i2.maxTextureSize, h2 = { [u]: d, [d]: u, [p]: p }, g2 = new ha({ defines: { VSM_SAMPLES: 8 }, uniforms: { shadow_pass: { value: null }, resolution: { value: new bs() }, radius: { value: 4 } }, vertexShader: "void main() {\n	gl_Position = vec4( position, 1.0 );\n}", fragmentShader: "uniform sampler2D shadow_pass;\nuniform vec2 resolution;\nuniform float radius;\nvoid main() {\n	const float samples = float( VSM_SAMPLES );\n	float mean = 0.0;\n	float squared_mean = 0.0;\n	float uvStride = samples <= 1.0 ? 0.0 : 2.0 / ( samples - 1.0 );\n	float uvStart = samples <= 1.0 ? 0.0 : - 1.0;\n	for ( float i = 0.0; i < samples; i ++ ) {\n		float uvOffset = uvStart + i * uvStride;\n		#ifdef HORIZONTAL_PASS\n			vec2 distribution = texture2D( shadow_pass, ( gl_FragCoord.xy + vec2( uvOffset, 0.0 ) * radius ) / resolution ).rg;\n			mean += distribution.x;\n			squared_mean += distribution.y * distribution.y + distribution.x * distribution.x;\n		#else\n			float depth = texture2D( shadow_pass, ( gl_FragCoord.xy + vec2( 0.0, uvOffset ) * radius ) / resolution ).r;\n			mean += depth;\n			squared_mean += depth * depth;\n		#endif\n	}\n	mean = mean / samples;\n	squared_mean = squared_mean / samples;\n	float std_dev = sqrt( max( 0.0, squared_mean - mean * mean ) );\n	gl_FragColor = vec4( mean, std_dev, 0.0, 1.0 );\n}" }), v2 = g2.clone();
  v2.defines.HORIZONTAL_PASS = 1;
  const T2 = new Wn();
  T2.setAttribute("position", new Tn(new Float32Array([-1, -1, 0.5, 3, -1, 0.5, -1, 3, 0.5]), 3));
  const x2 = new ea(T2, g2), A2 = this;
  this.enabled = false, this.autoUpdate = true, this.needsUpdate = false, this.type = h;
  let R2 = this.type;
  function b2(t2, i3) {
    const r3 = n2.update(x2);
    g2.defines.VSM_SAMPLES !== t2.blurSamples && (g2.defines.VSM_SAMPLES = t2.blurSamples, v2.defines.VSM_SAMPLES = t2.blurSamples, g2.needsUpdate = true, v2.needsUpdate = true), null === t2.mapPass && (t2.mapPass = new Us(a2.x, a2.y, { format: Xt, type: Pt })), g2.uniforms.shadow_pass.value = t2.map.depthTexture, g2.uniforms.resolution.value = t2.mapSize, g2.uniforms.radius.value = t2.radius, e2.setRenderTarget(t2.mapPass), e2.clear(), e2.renderBufferDirect(i3, null, r3, g2, x2, null), v2.uniforms.shadow_pass.value = t2.mapPass.texture, v2.uniforms.resolution.value = t2.mapSize, v2.uniforms.radius.value = t2.radius, e2.setRenderTarget(t2.map), e2.clear(), e2.renderBufferDirect(i3, null, r3, v2, x2, null);
  }
  function P2(t2, n3, i3, r3) {
    let a3 = null;
    const o2 = true === i3.isPointLight ? t2.customDistanceMaterial : t2.customDepthMaterial;
    if (void 0 !== o2) a3 = o2;
    else if (a3 = true === i3.isPointLight ? f2 : u2, e2.localClippingEnabled && true === n3.clipShadows && Array.isArray(n3.clippingPlanes) && 0 !== n3.clippingPlanes.length || n3.displacementMap && 0 !== n3.displacementScale || n3.alphaMap && n3.alphaTest > 0 || n3.map && n3.alphaTest > 0 || true === n3.alphaToCoverage) {
      const e3 = a3.uuid, t3 = n3.uuid;
      let i4 = p2[e3];
      void 0 === i4 && (i4 = {}, p2[e3] = i4);
      let r4 = i4[t3];
      void 0 === r4 && (r4 = a3.clone(), i4[t3] = r4, n3.addEventListener("dispose", D2)), a3 = r4;
    }
    if (a3.visible = n3.visible, a3.wireframe = n3.wireframe, a3.side = r3 === c ? null !== n3.shadowSide ? n3.shadowSide : n3.side : null !== n3.shadowSide ? n3.shadowSide : h2[n3.side], a3.alphaMap = n3.alphaMap, a3.alphaTest = true === n3.alphaToCoverage ? 0.5 : n3.alphaTest, a3.map = n3.map, a3.clipShadows = n3.clipShadows, a3.clippingPlanes = n3.clippingPlanes, a3.clipIntersection = n3.clipIntersection, a3.displacementMap = n3.displacementMap, a3.displacementScale = n3.displacementScale, a3.displacementBias = n3.displacementBias, a3.wireframeLinewidth = n3.wireframeLinewidth, a3.linewidth = n3.linewidth, true === i3.isPointLight && true === a3.isMeshDistanceMaterial) {
      e2.properties.get(a3).light = i3;
    }
    return a3;
  }
  function L2(t2, i3, a3, o2, s3) {
    if (false === t2.visible) return;
    if (t2.layers.test(i3.layers) && (t2.isMesh || t2.isLine || t2.isPoints) && (t2.castShadow || t2.receiveShadow && s3 === c) && (!t2.frustumCulled || r2.intersectsObject(t2))) {
      t2.modelViewMatrix.multiplyMatrices(a3.matrixWorldInverse, t2.matrixWorld);
      const r3 = n2.update(t2), l3 = t2.material;
      if (Array.isArray(l3)) {
        const n3 = r3.groups;
        for (let c2 = 0, d3 = n3.length; c2 < d3; c2++) {
          const d4 = n3[c2], u3 = l3[d4.materialIndex];
          if (u3 && u3.visible) {
            const n4 = P2(t2, u3, o2, s3);
            t2.onBeforeShadow(e2, t2, i3, a3, r3, n4, d4), e2.renderBufferDirect(a3, null, r3, n4, t2, d4), t2.onAfterShadow(e2, t2, i3, a3, r3, n4, d4);
          }
        }
      } else if (l3.visible) {
        const n3 = P2(t2, l3, o2, s3);
        t2.onBeforeShadow(e2, t2, i3, a3, r3, n3, null), e2.renderBufferDirect(a3, null, r3, n3, t2, null), t2.onAfterShadow(e2, t2, i3, a3, r3, n3, null);
      }
    }
    const l2 = t2.children;
    for (let e3 = 0, t3 = l2.length; e3 < t3; e3++) L2(l2[e3], i3, a3, o2, s3);
  }
  function D2(e3) {
    e3.target.removeEventListener("dispose", D2);
    for (const t2 in p2) {
      const n3 = p2[t2], i3 = e3.target.uuid;
      if (i3 in n3) {
        n3[i3].dispose(), delete n3[i3];
      }
    }
  }
  this.render = function(t2, n3, i3) {
    if (false === A2.enabled) return;
    if (false === A2.autoUpdate && false === A2.needsUpdate) return;
    if (0 === t2.length) return;
    t2.type === l && (ss("WebGLShadowMap: PCFSoftShadowMap has been deprecated. Using PCFShadowMap instead."), t2.type = h);
    const o2 = e2.getRenderTarget(), l2 = e2.getActiveCubeFace(), c2 = e2.getActiveMipmapLevel(), u3 = e2.state;
    u3.setBlending(m), true === u3.buffers.depth.getReversed() ? u3.buffers.color.setClear(0, 0, 0, 0) : u3.buffers.color.setClear(1, 1, 1, 1), u3.buffers.depth.setTest(true), u3.setScissorTest(false);
    const f3 = R2 !== this.type;
    f3 && n3.traverse(function(e3) {
      e3.material && (Array.isArray(e3.material) ? e3.material.forEach((e4) => e4.needsUpdate = true) : e3.material.needsUpdate = true);
    });
    for (let o3 = 0, l3 = t2.length; o3 < l3; o3++) {
      const l4 = t2[o3], c3 = l4.shadow;
      if (void 0 === c3) {
        ss("WebGLShadowMap:", l4, "has no shadow.");
        continue;
      }
      if (false === c3.autoUpdate && false === c3.needsUpdate) continue;
      a2.copy(c3.mapSize);
      const p3 = c3.getFrameExtents();
      if (a2.multiply(p3), s2.copy(c3.mapSize), (a2.x > m2 || a2.y > m2) && (a2.x > m2 && (s2.x = Math.floor(m2 / p3.x), a2.x = s2.x * p3.x, c3.mapSize.x = s2.x), a2.y > m2 && (s2.y = Math.floor(m2 / p3.y), a2.y = s2.y * p3.y, c3.mapSize.y = s2.y)), null === c3.map || true === f3) {
        if (null !== c3.map && (null !== c3.map.depthTexture && (c3.map.depthTexture.dispose(), c3.map.depthTexture = null), c3.map.dispose()), this.type === c) {
          if (l4.isPointLight) {
            ss("WebGLShadowMap: VSM shadow maps are not supported for PointLights. Use PCF or BasicShadowMap instead.");
            continue;
          }
          c3.map = new Us(a2.x, a2.y, { format: Xt, type: Pt, minFilter: wt, magFilter: wt, generateMipmaps: false }), c3.map.texture.name = l4.name + ".shadowMap", c3.map.depthTexture = new wh(a2.x, a2.y, Ot), c3.map.depthTexture.name = l4.name + ".shadowMapDepth", c3.map.depthTexture.format = Ut, c3.map.depthTexture.compareFunction = null, c3.map.depthTexture.minFilter = gt, c3.map.depthTexture.magFilter = gt;
        } else {
          l4.isPointLight ? (c3.map = new fa(a2.x), c3.map.depthTexture = new Mh(a2.x, kt)) : (c3.map = new Us(a2.x, a2.y), c3.map.depthTexture = new wh(a2.x, a2.y, kt)), c3.map.depthTexture.name = l4.name + ".shadowMap", c3.map.depthTexture.format = Ut;
          const t3 = e2.state.buffers.depth.getReversed();
          this.type === h ? (c3.map.depthTexture.compareFunction = t3 ? Ci : Ai, c3.map.depthTexture.minFilter = wt, c3.map.depthTexture.magFilter = wt) : (c3.map.depthTexture.compareFunction = null, c3.map.depthTexture.minFilter = gt, c3.map.depthTexture.magFilter = gt);
        }
        c3.camera.updateProjectionMatrix();
      }
      const h3 = c3.map.isWebGLCubeRenderTarget ? 6 : 1;
      for (let t3 = 0; t3 < h3; t3++) {
        if (c3.map.isWebGLCubeRenderTarget) e2.setRenderTarget(c3.map, t3), e2.clear();
        else {
          0 === t3 && (e2.setRenderTarget(c3.map), e2.clear());
          const n4 = c3.getViewport(t3);
          d2.set(s2.x * n4.x, s2.y * n4.y, s2.x * n4.z, s2.y * n4.w), u3.viewport(d2);
        }
        if (l4.isPointLight) {
          const e3 = c3.camera, n4 = c3.matrix, i4 = l4.distance || e3.far;
          i4 !== e3.far && (e3.far = i4, e3.updateProjectionMatrix()), ha2.setFromMatrixPosition(l4.matrixWorld), e3.position.copy(ha2), _a2.copy(e3.position), _a2.add(fa2[t3]), e3.up.copy(pa2[t3]), e3.lookAt(_a2), e3.updateMatrixWorld(), n4.makeTranslation(-ha2.x, -ha2.y, -ha2.z), ma2.multiplyMatrices(e3.projectionMatrix, e3.matrixWorldInverse), c3._frustum.setFromProjectionMatrix(ma2, e3.coordinateSystem, e3.reversedDepth);
        } else c3.updateMatrices(l4);
        r2 = c3.getFrustum(), L2(n3, i3, c3.camera, l4, this.type);
      }
      true !== c3.isPointLightShadow && this.type === c && b2(c3, i3), c3.needsUpdate = false;
    }
    R2 = this.type, A2.needsUpdate = false, e2.setRenderTarget(o2, l2, c2);
  };
}
var va2 = { [j]: D, [U]: X, [q]: Y, [W]: J, [D]: j, [X]: U, [Y]: q, [J]: W };
function Ea2(e2, t2) {
  const i2 = new function() {
    let t3 = false;
    const n2 = new js();
    let i3 = null;
    const r3 = new js(0, 0, 0, 0);
    return { setMask: function(n3) {
      i3 === n3 || t3 || (e2.colorMask(n3, n3, n3, n3), i3 = n3);
    }, setLocked: function(e3) {
      t3 = e3;
    }, setClear: function(t4, i4, a3, o3, s3) {
      true === s3 && (t4 *= o3, i4 *= o3, a3 *= o3), n2.set(t4, i4, a3, o3), false === r3.equals(n2) && (e2.clearColor(t4, i4, a3, o3), r3.copy(n2));
    }, reset: function() {
      t3 = false, i3 = null, r3.set(-1, 0, 0, 0);
    } };
  }(), r2 = new function() {
    let n2 = false, i3 = false, r3 = null, a3 = null, o3 = null;
    return { setReversed: function(e3) {
      if (i3 !== e3) {
        const n3 = t2.get("EXT_clip_control");
        e3 ? n3.clipControlEXT(n3.LOWER_LEFT_EXT, n3.ZERO_TO_ONE_EXT) : n3.clipControlEXT(n3.LOWER_LEFT_EXT, n3.NEGATIVE_ONE_TO_ONE_EXT), i3 = e3;
        const r4 = o3;
        o3 = null, this.setClear(r4);
      }
    }, getReversed: function() {
      return i3;
    }, setTest: function(t3) {
      t3 ? z2(e2.DEPTH_TEST) : Y2(e2.DEPTH_TEST);
    }, setMask: function(t3) {
      r3 === t3 || n2 || (e2.depthMask(t3), r3 = t3);
    }, setFunc: function(t3) {
      if (i3 && (t3 = va2[t3]), a3 !== t3) {
        switch (t3) {
          case j:
            e2.depthFunc(e2.NEVER);
            break;
          case D:
            e2.depthFunc(e2.ALWAYS);
            break;
          case U:
            e2.depthFunc(e2.LESS);
            break;
          case W:
            e2.depthFunc(e2.LEQUAL);
            break;
          case q:
            e2.depthFunc(e2.EQUAL);
            break;
          case J:
            e2.depthFunc(e2.GEQUAL);
            break;
          case X:
            e2.depthFunc(e2.GREATER);
            break;
          case Y:
            e2.depthFunc(e2.NOTEQUAL);
            break;
          default:
            e2.depthFunc(e2.LEQUAL);
        }
        a3 = t3;
      }
    }, setLocked: function(e3) {
      n2 = e3;
    }, setClear: function(t3) {
      o3 !== t3 && (i3 && (t3 = 1 - t3), e2.clearDepth(t3), o3 = t3);
    }, reset: function() {
      n2 = false, r3 = null, a3 = null, o3 = null, i3 = false;
    } };
  }(), a2 = new function() {
    let t3 = false, n2 = null, i3 = null, r3 = null, a3 = null, o3 = null, s3 = null, l3 = null, c2 = null;
    return { setTest: function(n3) {
      t3 || (n3 ? z2(e2.STENCIL_TEST) : Y2(e2.STENCIL_TEST));
    }, setMask: function(i4) {
      n2 === i4 || t3 || (e2.stencilMask(i4), n2 = i4);
    }, setFunc: function(t4, n3, o4) {
      i3 === t4 && r3 === n3 && a3 === o4 || (e2.stencilFunc(t4, n3, o4), i3 = t4, r3 = n3, a3 = o4);
    }, setOp: function(t4, n3, i4) {
      o3 === t4 && s3 === n3 && l3 === i4 || (e2.stencilOp(t4, n3, i4), o3 = t4, s3 = n3, l3 = i4);
    }, setLocked: function(e3) {
      t3 = e3;
    }, setClear: function(t4) {
      c2 !== t4 && (e2.clearStencil(t4), c2 = t4);
    }, reset: function() {
      t3 = false, n2 = null, i3 = null, r3 = null, a3 = null, o3 = null, s3 = null, l3 = null, c2 = null;
    } };
  }(), o2 = /* @__PURE__ */ new WeakMap(), s2 = /* @__PURE__ */ new WeakMap();
  let l2 = {}, d2 = {}, u2 = /* @__PURE__ */ new WeakMap(), f2 = [], p2 = null, m2 = false, h2 = null, _2 = null, g2 = null, v2 = null, E2 = null, S2 = null, T2 = null, M2 = new pn(0, 0, 0), x2 = 0, A2 = false, R2 = null, b2 = null, C2 = null, P2 = null, L2 = null;
  const U2 = e2.getParameter(e2.MAX_COMBINED_TEXTURE_IMAGE_UNITS);
  let D2 = false, w2 = 0;
  const I2 = e2.getParameter(e2.VERSION);
  -1 !== I2.indexOf("WebGL") ? (w2 = parseFloat(/^WebGL (\d)/.exec(I2)[1]), D2 = w2 >= 1) : -1 !== I2.indexOf("OpenGL ES") && (w2 = parseFloat(/^OpenGL ES (\d)/.exec(I2)[1]), D2 = w2 >= 2);
  let N2 = null, O2 = {};
  const B2 = e2.getParameter(e2.SCISSOR_BOX), G2 = e2.getParameter(e2.VIEWPORT), H2 = new js().fromArray(B2), V2 = new js().fromArray(G2);
  function W2(t3, n2, i3, r3) {
    const a3 = new Uint8Array(4), o3 = e2.createTexture();
    e2.bindTexture(t3, o3), e2.texParameteri(t3, e2.TEXTURE_MIN_FILTER, e2.NEAREST), e2.texParameteri(t3, e2.TEXTURE_MAG_FILTER, e2.NEAREST);
    for (let o4 = 0; o4 < i3; o4++) t3 === e2.TEXTURE_3D || t3 === e2.TEXTURE_2D_ARRAY ? e2.texImage3D(n2, 0, e2.RGBA, 1, 1, r3, 0, e2.RGBA, e2.UNSIGNED_BYTE, a3) : e2.texImage2D(n2 + o4, 0, e2.RGBA, 1, 1, 0, e2.RGBA, e2.UNSIGNED_BYTE, a3);
    return o3;
  }
  const k2 = {};
  function z2(t3) {
    true !== l2[t3] && (e2.enable(t3), l2[t3] = true);
  }
  function Y2(t3) {
    false !== l2[t3] && (e2.disable(t3), l2[t3] = false);
  }
  k2[e2.TEXTURE_2D] = W2(e2.TEXTURE_2D, e2.TEXTURE_2D, 1), k2[e2.TEXTURE_CUBE_MAP] = W2(e2.TEXTURE_CUBE_MAP, e2.TEXTURE_CUBE_MAP_POSITIVE_X, 6), k2[e2.TEXTURE_2D_ARRAY] = W2(e2.TEXTURE_2D_ARRAY, e2.TEXTURE_2D_ARRAY, 1, 1), k2[e2.TEXTURE_3D] = W2(e2.TEXTURE_3D, e2.TEXTURE_3D, 1, 1), i2.setClear(0, 0, 0, 1), r2.setClear(1), a2.setClear(0), z2(e2.DEPTH_TEST), r2.setFunc(W), Z2(false), $2(r), z2(e2.CULL_FACE), j2(m);
  const K2 = { [v]: e2.FUNC_ADD, [w]: e2.FUNC_SUBTRACT, [M]: e2.FUNC_REVERSE_SUBTRACT };
  K2[S] = e2.MIN, K2[_] = e2.MAX;
  const q2 = { [A]: e2.ZERO, [T]: e2.ONE, [z]: e2.SRC_COLOR, [I]: e2.SRC_ALPHA, [N]: e2.SRC_ALPHA_SATURATE, [P]: e2.DST_COLOR, [k]: e2.DST_ALPHA, [C]: e2.ONE_MINUS_SRC_COLOR, [B]: e2.ONE_MINUS_SRC_ALPHA, [R]: e2.ONE_MINUS_DST_COLOR, [O]: e2.ONE_MINUS_DST_ALPHA, [V]: e2.CONSTANT_COLOR, [F]: e2.ONE_MINUS_CONSTANT_COLOR, [L]: e2.CONSTANT_ALPHA, [E]: e2.ONE_MINUS_CONSTANT_ALPHA };
  function j2(t3, n2, i3, r3, a3, o3, s3, l3, c2, d3) {
    if (t3 !== m) {
      if (false === m2 && (z2(e2.BLEND), m2 = true), t3 === b) a3 = a3 || n2, o3 = o3 || i3, s3 = s3 || r3, n2 === _2 && a3 === E2 || (e2.blendEquationSeparate(K2[n2], K2[a3]), _2 = n2, E2 = a3), i3 === g2 && r3 === v2 && o3 === S2 && s3 === T2 || (e2.blendFuncSeparate(q2[i3], q2[r3], q2[o3], q2[s3]), g2 = i3, v2 = r3, S2 = o3, T2 = s3), false !== l3.equals(M2) && c2 === x2 || (e2.blendColor(l3.r, l3.g, l3.b, c2), M2.copy(l3), x2 = c2), h2 = t3, A2 = false;
      else if (t3 !== h2 || d3 !== A2) {
        if (_2 === v && E2 === v || (e2.blendEquation(e2.FUNC_ADD), _2 = v, E2 = v), d3) switch (t3) {
          case y:
            e2.blendFuncSeparate(e2.ONE, e2.ONE_MINUS_SRC_ALPHA, e2.ONE, e2.ONE_MINUS_SRC_ALPHA);
            break;
          case g:
            e2.blendFunc(e2.ONE, e2.ONE);
            break;
          case f:
            e2.blendFuncSeparate(e2.ZERO, e2.ONE_MINUS_SRC_COLOR, e2.ZERO, e2.ONE);
            break;
          case x:
            e2.blendFuncSeparate(e2.DST_COLOR, e2.ONE_MINUS_SRC_ALPHA, e2.ZERO, e2.ONE);
            break;
          default:
            rs("WebGLState: Invalid blending: ", t3);
        }
        else switch (t3) {
          case y:
            e2.blendFuncSeparate(e2.SRC_ALPHA, e2.ONE_MINUS_SRC_ALPHA, e2.ONE, e2.ONE_MINUS_SRC_ALPHA);
            break;
          case g:
            e2.blendFuncSeparate(e2.SRC_ALPHA, e2.ONE, e2.ONE, e2.ONE);
            break;
          case f:
            rs("WebGLState: SubtractiveBlending requires material.premultipliedAlpha = true");
            break;
          case x:
            rs("WebGLState: MultiplyBlending requires material.premultipliedAlpha = true");
            break;
          default:
            rs("WebGLState: Invalid blending: ", t3);
        }
        g2 = null, v2 = null, S2 = null, T2 = null, M2.set(0, 0, 0), x2 = 0, h2 = t3, A2 = d3;
      }
    } else true === m2 && (Y2(e2.BLEND), m2 = false);
  }
  function Z2(t3) {
    R2 !== t3 && (t3 ? e2.frontFace(e2.CW) : e2.frontFace(e2.CCW), R2 = t3);
  }
  function $2(t3) {
    t3 !== s ? (z2(e2.CULL_FACE), t3 !== b2 && (t3 === r ? e2.cullFace(e2.BACK) : t3 === n ? e2.cullFace(e2.FRONT) : e2.cullFace(e2.FRONT_AND_BACK))) : Y2(e2.CULL_FACE), b2 = t3;
  }
  function Q2(t3, n2, i3) {
    t3 ? (z2(e2.POLYGON_OFFSET_FILL), P2 === n2 && L2 === i3 || (e2.polygonOffset(n2, i3), P2 = n2, L2 = i3)) : Y2(e2.POLYGON_OFFSET_FILL);
  }
  return { buffers: { color: i2, depth: r2, stencil: a2 }, enable: z2, disable: Y2, bindFramebuffer: function(t3, n2) {
    return d2[t3] !== n2 && (e2.bindFramebuffer(t3, n2), d2[t3] = n2, t3 === e2.DRAW_FRAMEBUFFER && (d2[e2.FRAMEBUFFER] = n2), t3 === e2.FRAMEBUFFER && (d2[e2.DRAW_FRAMEBUFFER] = n2), true);
  }, drawBuffers: function(t3, n2) {
    let i3 = f2, r3 = false;
    if (t3) {
      i3 = u2.get(n2), void 0 === i3 && (i3 = [], u2.set(n2, i3));
      const a3 = t3.textures;
      if (i3.length !== a3.length || i3[0] !== e2.COLOR_ATTACHMENT0) {
        for (let t4 = 0, n3 = a3.length; t4 < n3; t4++) i3[t4] = e2.COLOR_ATTACHMENT0 + t4;
        i3.length = a3.length, r3 = true;
      }
    } else i3[0] !== e2.BACK && (i3[0] = e2.BACK, r3 = true);
    r3 && e2.drawBuffers(i3);
  }, useProgram: function(t3) {
    return p2 !== t3 && (e2.useProgram(t3), p2 = t3, true);
  }, setBlending: j2, setMaterial: function(t3, n2) {
    t3.side === p ? Y2(e2.CULL_FACE) : z2(e2.CULL_FACE);
    let o3 = t3.side === d;
    n2 && (o3 = !o3), Z2(o3), t3.blending === y && false === t3.transparent ? j2(m) : j2(t3.blending, t3.blendEquation, t3.blendSrc, t3.blendDst, t3.blendEquationAlpha, t3.blendSrcAlpha, t3.blendDstAlpha, t3.blendColor, t3.blendAlpha, t3.premultipliedAlpha), r2.setFunc(t3.depthFunc), r2.setTest(t3.depthTest), r2.setMask(t3.depthWrite), i2.setMask(t3.colorWrite);
    const s3 = t3.stencilWrite;
    a2.setTest(s3), s3 && (a2.setMask(t3.stencilWriteMask), a2.setFunc(t3.stencilFunc, t3.stencilRef, t3.stencilFuncMask), a2.setOp(t3.stencilFail, t3.stencilZFail, t3.stencilZPass)), Q2(t3.polygonOffset, t3.polygonOffsetFactor, t3.polygonOffsetUnits), true === t3.alphaToCoverage ? z2(e2.SAMPLE_ALPHA_TO_COVERAGE) : Y2(e2.SAMPLE_ALPHA_TO_COVERAGE);
  }, setFlipSided: Z2, setCullFace: $2, setLineWidth: function(t3) {
    t3 !== C2 && (D2 && e2.lineWidth(t3), C2 = t3);
  }, setPolygonOffset: Q2, setScissorTest: function(t3) {
    t3 ? z2(e2.SCISSOR_TEST) : Y2(e2.SCISSOR_TEST);
  }, activeTexture: function(t3) {
    void 0 === t3 && (t3 = e2.TEXTURE0 + U2 - 1), N2 !== t3 && (e2.activeTexture(t3), N2 = t3);
  }, bindTexture: function(t3, n2, i3) {
    void 0 === i3 && (i3 = null === N2 ? e2.TEXTURE0 + U2 - 1 : N2);
    let r3 = O2[i3];
    void 0 === r3 && (r3 = { type: void 0, texture: void 0 }, O2[i3] = r3), r3.type === t3 && r3.texture === n2 || (N2 !== i3 && (e2.activeTexture(i3), N2 = i3), e2.bindTexture(t3, n2 || k2[t3]), r3.type = t3, r3.texture = n2);
  }, unbindTexture: function() {
    const t3 = O2[N2];
    void 0 !== t3 && void 0 !== t3.type && (e2.bindTexture(t3.type, null), t3.type = void 0, t3.texture = void 0);
  }, compressedTexImage2D: function() {
    try {
      e2.compressedTexImage2D(...arguments);
    } catch (e3) {
      rs("WebGLState:", e3);
    }
  }, compressedTexImage3D: function() {
    try {
      e2.compressedTexImage3D(...arguments);
    } catch (e3) {
      rs("WebGLState:", e3);
    }
  }, texImage2D: function() {
    try {
      e2.texImage2D(...arguments);
    } catch (e3) {
      rs("WebGLState:", e3);
    }
  }, texImage3D: function() {
    try {
      e2.texImage3D(...arguments);
    } catch (e3) {
      rs("WebGLState:", e3);
    }
  }, updateUBOMapping: function(t3, n2) {
    let i3 = s2.get(n2);
    void 0 === i3 && (i3 = /* @__PURE__ */ new WeakMap(), s2.set(n2, i3));
    let r3 = i3.get(t3);
    void 0 === r3 && (r3 = e2.getUniformBlockIndex(n2, t3.name), i3.set(t3, r3));
  }, uniformBlockBinding: function(t3, n2) {
    const i3 = s2.get(n2).get(t3);
    o2.get(n2) !== i3 && (e2.uniformBlockBinding(n2, i3, t3.__bindingPointIndex), o2.set(n2, i3));
  }, texStorage2D: function() {
    try {
      e2.texStorage2D(...arguments);
    } catch (e3) {
      rs("WebGLState:", e3);
    }
  }, texStorage3D: function() {
    try {
      e2.texStorage3D(...arguments);
    } catch (e3) {
      rs("WebGLState:", e3);
    }
  }, texSubImage2D: function() {
    try {
      e2.texSubImage2D(...arguments);
    } catch (e3) {
      rs("WebGLState:", e3);
    }
  }, texSubImage3D: function() {
    try {
      e2.texSubImage3D(...arguments);
    } catch (e3) {
      rs("WebGLState:", e3);
    }
  }, compressedTexSubImage2D: function() {
    try {
      e2.compressedTexSubImage2D(...arguments);
    } catch (e3) {
      rs("WebGLState:", e3);
    }
  }, compressedTexSubImage3D: function() {
    try {
      e2.compressedTexSubImage3D(...arguments);
    } catch (e3) {
      rs("WebGLState:", e3);
    }
  }, scissor: function(t3) {
    false === H2.equals(t3) && (e2.scissor(t3.x, t3.y, t3.z, t3.w), H2.copy(t3));
  }, viewport: function(t3) {
    false === V2.equals(t3) && (e2.viewport(t3.x, t3.y, t3.z, t3.w), V2.copy(t3));
  }, reset: function() {
    e2.disable(e2.BLEND), e2.disable(e2.CULL_FACE), e2.disable(e2.DEPTH_TEST), e2.disable(e2.POLYGON_OFFSET_FILL), e2.disable(e2.SCISSOR_TEST), e2.disable(e2.STENCIL_TEST), e2.disable(e2.SAMPLE_ALPHA_TO_COVERAGE), e2.blendEquation(e2.FUNC_ADD), e2.blendFunc(e2.ONE, e2.ZERO), e2.blendFuncSeparate(e2.ONE, e2.ZERO, e2.ONE, e2.ZERO), e2.blendColor(0, 0, 0, 0), e2.colorMask(true, true, true, true), e2.clearColor(0, 0, 0, 0), e2.depthMask(true), e2.depthFunc(e2.LESS), r2.setReversed(false), e2.clearDepth(1), e2.stencilMask(4294967295), e2.stencilFunc(e2.ALWAYS, 0, 4294967295), e2.stencilOp(e2.KEEP, e2.KEEP, e2.KEEP), e2.clearStencil(0), e2.cullFace(e2.BACK), e2.frontFace(e2.CCW), e2.polygonOffset(0, 0), e2.activeTexture(e2.TEXTURE0), e2.bindFramebuffer(e2.FRAMEBUFFER, null), e2.bindFramebuffer(e2.DRAW_FRAMEBUFFER, null), e2.bindFramebuffer(e2.READ_FRAMEBUFFER, null), e2.useProgram(null), e2.lineWidth(1), e2.scissor(0, 0, e2.canvas.width, e2.canvas.height), e2.viewport(0, 0, e2.canvas.width, e2.canvas.height), l2 = {}, N2 = null, O2 = {}, d2 = {}, u2 = /* @__PURE__ */ new WeakMap(), f2 = [], p2 = null, m2 = false, h2 = null, _2 = null, g2 = null, v2 = null, E2 = null, S2 = null, T2 = null, M2 = new pn(0, 0, 0), x2 = 0, A2 = false, R2 = null, b2 = null, C2 = null, P2 = null, L2 = null, H2.set(0, 0, e2.canvas.width, e2.canvas.height), V2.set(0, 0, e2.canvas.width, e2.canvas.height), i2.reset(), r2.reset(), a2.reset();
  } };
}
function Sa2(e2, n2, i2, r2, a2, o2, s2) {
  const l2 = n2.has("WEBGL_multisampled_render_to_texture") ? n2.get("WEBGL_multisampled_render_to_texture") : null, c2 = "undefined" != typeof navigator && /OculusBrowser/g.test(navigator.userAgent), d2 = new bs(), u2 = /* @__PURE__ */ new WeakMap();
  let f2;
  const h2 = /* @__PURE__ */ new WeakMap();
  let _2 = false;
  try {
    _2 = "undefined" != typeof OffscreenCanvas && null !== new OffscreenCanvas(1, 1).getContext("2d");
  } catch (e3) {
  }
  function g2(e3, t2) {
    return _2 ? new OffscreenCanvas(e3, t2) : Gi("canvas");
  }
  function v2(e3, t2, n3) {
    let i3 = 1;
    const r3 = J2(e3);
    if ((r3.width > n3 || r3.height > n3) && (i3 = n3 / Math.max(r3.width, r3.height)), i3 < 1) {
      if ("undefined" != typeof HTMLImageElement && e3 instanceof HTMLImageElement || "undefined" != typeof HTMLCanvasElement && e3 instanceof HTMLCanvasElement || "undefined" != typeof ImageBitmap && e3 instanceof ImageBitmap || "undefined" != typeof VideoFrame && e3 instanceof VideoFrame) {
        const n4 = Math.floor(i3 * r3.width), a3 = Math.floor(i3 * r3.height);
        void 0 === f2 && (f2 = g2(n4, a3));
        const o3 = t2 ? g2(n4, a3) : f2;
        o3.width = n4, o3.height = a3;
        return o3.getContext("2d").drawImage(e3, 0, 0, n4, a3), ss("WebGLRenderer: Texture has been resized from (" + r3.width + "x" + r3.height + ") to (" + n4 + "x" + a3 + ")."), o3;
      }
      return "data" in e3 && ss("WebGLRenderer: Image in DataTexture is too big (" + r3.width + "x" + r3.height + ")."), e3;
    }
    return e3;
  }
  function S2(e3) {
    return e3.generateMipmaps;
  }
  function A2(t2) {
    e2.generateMipmap(t2);
  }
  function R2(t2) {
    return t2.isWebGLCubeRenderTarget ? e2.TEXTURE_CUBE_MAP : t2.isWebGL3DRenderTarget ? e2.TEXTURE_3D : t2.isWebGLArrayRenderTarget || t2.isCompressedArrayTexture ? e2.TEXTURE_2D_ARRAY : e2.TEXTURE_2D;
  }
  function b2(t2, i3, r3, a3, o3 = false) {
    if (null !== t2) {
      if (void 0 !== e2[t2]) return e2[t2];
      ss("WebGLRenderer: Attempt to use non-existing WebGL internal format '" + t2 + "'");
    }
    let s3 = i3;
    if (i3 === e2.RED && (r3 === e2.FLOAT && (s3 = e2.R32F), r3 === e2.HALF_FLOAT && (s3 = e2.R16F), r3 === e2.UNSIGNED_BYTE && (s3 = e2.R8)), i3 === e2.RED_INTEGER && (r3 === e2.UNSIGNED_BYTE && (s3 = e2.R8UI), r3 === e2.UNSIGNED_SHORT && (s3 = e2.R16UI), r3 === e2.UNSIGNED_INT && (s3 = e2.R32UI), r3 === e2.BYTE && (s3 = e2.R8I), r3 === e2.SHORT && (s3 = e2.R16I), r3 === e2.INT && (s3 = e2.R32I)), i3 === e2.RG && (r3 === e2.FLOAT && (s3 = e2.RG32F), r3 === e2.HALF_FLOAT && (s3 = e2.RG16F), r3 === e2.UNSIGNED_BYTE && (s3 = e2.RG8)), i3 === e2.RG_INTEGER && (r3 === e2.UNSIGNED_BYTE && (s3 = e2.RG8UI), r3 === e2.UNSIGNED_SHORT && (s3 = e2.RG16UI), r3 === e2.UNSIGNED_INT && (s3 = e2.RG32UI), r3 === e2.BYTE && (s3 = e2.RG8I), r3 === e2.SHORT && (s3 = e2.RG16I), r3 === e2.INT && (s3 = e2.RG32I)), i3 === e2.RGB_INTEGER && (r3 === e2.UNSIGNED_BYTE && (s3 = e2.RGB8UI), r3 === e2.UNSIGNED_SHORT && (s3 = e2.RGB16UI), r3 === e2.UNSIGNED_INT && (s3 = e2.RGB32UI), r3 === e2.BYTE && (s3 = e2.RGB8I), r3 === e2.SHORT && (s3 = e2.RGB16I), r3 === e2.INT && (s3 = e2.RGB32I)), i3 === e2.RGBA_INTEGER && (r3 === e2.UNSIGNED_BYTE && (s3 = e2.RGBA8UI), r3 === e2.UNSIGNED_SHORT && (s3 = e2.RGBA16UI), r3 === e2.UNSIGNED_INT && (s3 = e2.RGBA32UI), r3 === e2.BYTE && (s3 = e2.RGBA8I), r3 === e2.SHORT && (s3 = e2.RGBA16I), r3 === e2.INT && (s3 = e2.RGBA32I)), i3 === e2.RGB && (r3 === e2.UNSIGNED_INT_5_9_9_9_REV && (s3 = e2.RGB9_E5), r3 === e2.UNSIGNED_INT_10F_11F_11F_REV && (s3 = e2.R11F_G11F_B10F)), i3 === e2.RGBA) {
      const t3 = o3 ? ei : Is.getTransfer(a3);
      r3 === e2.FLOAT && (s3 = e2.RGBA32F), r3 === e2.HALF_FLOAT && (s3 = e2.RGBA16F), r3 === e2.UNSIGNED_BYTE && (s3 = t3 === ii ? e2.SRGB8_ALPHA8 : e2.RGBA8), r3 === e2.UNSIGNED_SHORT_4_4_4_4 && (s3 = e2.RGBA4), r3 === e2.UNSIGNED_SHORT_5_5_5_1 && (s3 = e2.RGB5_A1);
    }
    return s3 !== e2.R16F && s3 !== e2.R32F && s3 !== e2.RG16F && s3 !== e2.RG32F && s3 !== e2.RGBA16F && s3 !== e2.RGBA32F || n2.get("EXT_color_buffer_float"), s3;
  }
  function C2(t2, n3) {
    let i3;
    return t2 ? null === n3 || n3 === kt || n3 === Vt ? i3 = e2.DEPTH24_STENCIL8 : n3 === Ot ? i3 = e2.DEPTH32F_STENCIL8 : n3 === It && (i3 = e2.DEPTH24_STENCIL8, ss("DepthTexture: 16 bit depth attachment is not supported with stencil. Using 24-bit attachment.")) : null === n3 || n3 === kt || n3 === Vt ? i3 = e2.DEPTH_COMPONENT24 : n3 === Ot ? i3 = e2.DEPTH_COMPONENT32F : n3 === It && (i3 = e2.DEPTH_COMPONENT16), i3;
  }
  function P2(e3, t2) {
    return true === S2(e3) || e3.isFramebufferTexture && e3.minFilter !== gt && e3.minFilter !== wt ? Math.log2(Math.max(t2.width, t2.height)) + 1 : void 0 !== e3.mipmaps && e3.mipmaps.length > 0 ? e3.mipmaps.length : e3.isCompressedTexture && Array.isArray(e3.image) ? t2.mipmaps.length : 1;
  }
  function L2(e3) {
    const t2 = e3.target;
    t2.removeEventListener("dispose", L2), (function(e4) {
      const t3 = r2.get(e4);
      if (void 0 === t3.__webglInit) return;
      const n3 = e4.source, i3 = h2.get(n3);
      if (i3) {
        const r3 = i3[t3.__cacheKey];
        r3.usedTimes--, 0 === r3.usedTimes && D2(e4), 0 === Object.keys(i3).length && h2.delete(n3);
      }
      r2.remove(e4);
    })(t2), t2.isVideoTexture && u2.delete(t2);
  }
  function U2(t2) {
    const n3 = t2.target;
    n3.removeEventListener("dispose", U2), (function(t3) {
      const n4 = r2.get(t3);
      t3.depthTexture && (t3.depthTexture.dispose(), r2.remove(t3.depthTexture));
      if (t3.isWebGLCubeRenderTarget) for (let t4 = 0; t4 < 6; t4++) {
        if (Array.isArray(n4.__webglFramebuffer[t4])) for (let i4 = 0; i4 < n4.__webglFramebuffer[t4].length; i4++) e2.deleteFramebuffer(n4.__webglFramebuffer[t4][i4]);
        else e2.deleteFramebuffer(n4.__webglFramebuffer[t4]);
        n4.__webglDepthbuffer && e2.deleteRenderbuffer(n4.__webglDepthbuffer[t4]);
      }
      else {
        if (Array.isArray(n4.__webglFramebuffer)) for (let t4 = 0; t4 < n4.__webglFramebuffer.length; t4++) e2.deleteFramebuffer(n4.__webglFramebuffer[t4]);
        else e2.deleteFramebuffer(n4.__webglFramebuffer);
        if (n4.__webglDepthbuffer && e2.deleteRenderbuffer(n4.__webglDepthbuffer), n4.__webglMultisampledFramebuffer && e2.deleteFramebuffer(n4.__webglMultisampledFramebuffer), n4.__webglColorRenderbuffer) for (let t4 = 0; t4 < n4.__webglColorRenderbuffer.length; t4++) n4.__webglColorRenderbuffer[t4] && e2.deleteRenderbuffer(n4.__webglColorRenderbuffer[t4]);
        n4.__webglDepthRenderbuffer && e2.deleteRenderbuffer(n4.__webglDepthRenderbuffer);
      }
      const i3 = t3.textures;
      for (let t4 = 0, n5 = i3.length; t4 < n5; t4++) {
        const n6 = r2.get(i3[t4]);
        n6.__webglTexture && (e2.deleteTexture(n6.__webglTexture), s2.memory.textures--), r2.remove(i3[t4]);
      }
      r2.remove(t3);
    })(n3);
  }
  function D2(t2) {
    const n3 = r2.get(t2);
    e2.deleteTexture(n3.__webglTexture);
    const i3 = t2.source;
    delete h2.get(i3)[n3.__cacheKey], s2.memory.textures--;
  }
  let w2 = 0;
  function I2(t2, n3) {
    const a3 = r2.get(t2);
    if (t2.isVideoTexture && (function(e3) {
      const t3 = s2.render.frame;
      u2.get(e3) !== t3 && (u2.set(e3, t3), e3.update());
    })(t2), false === t2.isRenderTargetTexture && true !== t2.isExternalTexture && t2.version > 0 && a3.__version !== t2.version) {
      const e3 = t2.image;
      if (null === e3) ss("WebGLRenderer: Texture marked for update but no image data found.");
      else {
        if (false !== e3.complete) return void k2(a3, t2, n3);
        ss("WebGLRenderer: Texture marked for update but image is incomplete");
      }
    } else t2.isExternalTexture && (a3.__webglTexture = t2.sourceTexture ? t2.sourceTexture : null);
    i2.bindTexture(e2.TEXTURE_2D, a3.__webglTexture, e2.TEXTURE0 + n3);
  }
  const N2 = { [pt]: e2.REPEAT, [mt]: e2.CLAMP_TO_EDGE, [yt]: e2.MIRRORED_REPEAT }, F2 = { [gt]: e2.NEAREST, [ft]: e2.NEAREST_MIPMAP_NEAREST, [bt]: e2.NEAREST_MIPMAP_LINEAR, [wt]: e2.LINEAR, [Mt]: e2.LINEAR_MIPMAP_NEAREST, [_t]: e2.LINEAR_MIPMAP_LINEAR }, O2 = { [Mi]: e2.NEVER, [Ii]: e2.ALWAYS, [Si]: e2.LESS, [Ai]: e2.LEQUAL, [_i]: e2.EQUAL, [Ci]: e2.GEQUAL, [Ti]: e2.GREATER, [zi]: e2.NOTEQUAL };
  function B2(t2, i3) {
    if (i3.type !== Ot || false !== n2.has("OES_texture_float_linear") || i3.magFilter !== wt && i3.magFilter !== Mt && i3.magFilter !== bt && i3.magFilter !== _t && i3.minFilter !== wt && i3.minFilter !== Mt && i3.minFilter !== bt && i3.minFilter !== _t || ss("WebGLRenderer: Unable to use linear filtering with floating point textures. OES_texture_float_linear not supported on this device."), e2.texParameteri(t2, e2.TEXTURE_WRAP_S, N2[i3.wrapS]), e2.texParameteri(t2, e2.TEXTURE_WRAP_T, N2[i3.wrapT]), t2 !== e2.TEXTURE_3D && t2 !== e2.TEXTURE_2D_ARRAY || e2.texParameteri(t2, e2.TEXTURE_WRAP_R, N2[i3.wrapR]), e2.texParameteri(t2, e2.TEXTURE_MAG_FILTER, F2[i3.magFilter]), e2.texParameteri(t2, e2.TEXTURE_MIN_FILTER, F2[i3.minFilter]), i3.compareFunction && (e2.texParameteri(t2, e2.TEXTURE_COMPARE_MODE, e2.COMPARE_REF_TO_TEXTURE), e2.texParameteri(t2, e2.TEXTURE_COMPARE_FUNC, O2[i3.compareFunction])), true === n2.has("EXT_texture_filter_anisotropic")) {
      if (i3.magFilter === gt) return;
      if (i3.minFilter !== bt && i3.minFilter !== _t) return;
      if (i3.type === Ot && false === n2.has("OES_texture_float_linear")) return;
      if (i3.anisotropy > 1 || r2.get(i3).__currentAnisotropy) {
        const o3 = n2.get("EXT_texture_filter_anisotropic");
        e2.texParameterf(t2, o3.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(i3.anisotropy, a2.getMaxAnisotropy())), r2.get(i3).__currentAnisotropy = i3.anisotropy;
      }
    }
  }
  function V2(t2, n3) {
    let i3 = false;
    void 0 === t2.__webglInit && (t2.__webglInit = true, n3.addEventListener("dispose", L2));
    const r3 = n3.source;
    let a3 = h2.get(r3);
    void 0 === a3 && (a3 = {}, h2.set(r3, a3));
    const o3 = (function(e3) {
      const t3 = [];
      return t3.push(e3.wrapS), t3.push(e3.wrapT), t3.push(e3.wrapR || 0), t3.push(e3.magFilter), t3.push(e3.minFilter), t3.push(e3.anisotropy), t3.push(e3.internalFormat), t3.push(e3.format), t3.push(e3.type), t3.push(e3.generateMipmaps), t3.push(e3.premultiplyAlpha), t3.push(e3.flipY), t3.push(e3.unpackAlignment), t3.push(e3.colorSpace), t3.join();
    })(n3);
    if (o3 !== t2.__cacheKey) {
      void 0 === a3[o3] && (a3[o3] = { texture: e2.createTexture(), usedTimes: 0 }, s2.memory.textures++, i3 = true), a3[o3].usedTimes++;
      const r4 = a3[t2.__cacheKey];
      void 0 !== r4 && (a3[t2.__cacheKey].usedTimes--, 0 === r4.usedTimes && D2(n3)), t2.__cacheKey = o3, t2.__webglTexture = a3[o3].texture;
    }
    return i3;
  }
  function W2(e3, t2, n3) {
    return Math.floor(Math.floor(e3 / n3) / t2);
  }
  function k2(t2, n3, s3) {
    let l3 = e2.TEXTURE_2D;
    (n3.isDataArrayTexture || n3.isCompressedArrayTexture) && (l3 = e2.TEXTURE_2D_ARRAY), n3.isData3DTexture && (l3 = e2.TEXTURE_3D);
    const c3 = V2(t2, n3), d3 = n3.source;
    i2.bindTexture(l3, t2.__webglTexture, e2.TEXTURE0 + s3);
    const u3 = r2.get(d3);
    if (d3.version !== u3.__version || true === c3) {
      i2.activeTexture(e2.TEXTURE0 + s3);
      const t3 = Is.getPrimaries(Is.workingColorSpace), r3 = n3.colorSpace === Qe ? null : Is.getPrimaries(n3.colorSpace), f3 = n3.colorSpace === Qe || t3 === r3 ? e2.NONE : e2.BROWSER_DEFAULT_WEBGL;
      e2.pixelStorei(e2.UNPACK_FLIP_Y_WEBGL, n3.flipY), e2.pixelStorei(e2.UNPACK_PREMULTIPLY_ALPHA_WEBGL, n3.premultiplyAlpha), e2.pixelStorei(e2.UNPACK_ALIGNMENT, n3.unpackAlignment), e2.pixelStorei(e2.UNPACK_COLORSPACE_CONVERSION_WEBGL, f3);
      let m2 = v2(n3.image, false, a2.maxTextureSize);
      m2 = Q2(n3, m2);
      const h3 = o2.convert(n3.format, n3.colorSpace), _3 = o2.convert(n3.type);
      let g3, T2 = b2(n3.internalFormat, h3, _3, n3.colorSpace, n3.isVideoTexture);
      B2(l3, n3);
      const M2 = n3.mipmaps, R3 = true !== n3.isVideoTexture, L3 = void 0 === u3.__version || true === c3, U3 = d3.dataReady, D3 = P2(n3, m2);
      if (n3.isDepthTexture) T2 = C2(n3.format === Wt, n3.type), L3 && (R3 ? i2.texStorage2D(e2.TEXTURE_2D, 1, T2, m2.width, m2.height) : i2.texImage2D(e2.TEXTURE_2D, 0, T2, m2.width, m2.height, 0, h3, _3, null));
      else if (n3.isDataTexture) if (M2.length > 0) {
        R3 && L3 && i2.texStorage2D(e2.TEXTURE_2D, D3, T2, M2[0].width, M2[0].height);
        for (let t4 = 0, n4 = M2.length; t4 < n4; t4++) g3 = M2[t4], R3 ? U3 && i2.texSubImage2D(e2.TEXTURE_2D, t4, 0, 0, g3.width, g3.height, h3, _3, g3.data) : i2.texImage2D(e2.TEXTURE_2D, t4, T2, g3.width, g3.height, 0, h3, _3, g3.data);
        n3.generateMipmaps = false;
      } else R3 ? (L3 && i2.texStorage2D(e2.TEXTURE_2D, D3, T2, m2.width, m2.height), U3 && (function(t4, n4, r4, a3) {
        const o3 = t4.updateRanges;
        if (0 === o3.length) i2.texSubImage2D(e2.TEXTURE_2D, 0, 0, 0, n4.width, n4.height, r4, a3, n4.data);
        else {
          o3.sort((e3, t5) => e3.start - t5.start);
          let s4 = 0;
          for (let e3 = 1; e3 < o3.length; e3++) {
            const t5 = o3[s4], i3 = o3[e3], r5 = t5.start + t5.count, a4 = W2(i3.start, n4.width, 4), l5 = W2(t5.start, n4.width, 4);
            i3.start <= r5 + 1 && a4 === l5 && W2(i3.start + i3.count - 1, n4.width, 4) === a4 ? t5.count = Math.max(t5.count, i3.start + i3.count - t5.start) : (++s4, o3[s4] = i3);
          }
          o3.length = s4 + 1;
          const l4 = e2.getParameter(e2.UNPACK_ROW_LENGTH), c4 = e2.getParameter(e2.UNPACK_SKIP_PIXELS), d4 = e2.getParameter(e2.UNPACK_SKIP_ROWS);
          e2.pixelStorei(e2.UNPACK_ROW_LENGTH, n4.width);
          for (let t5 = 0, s5 = o3.length; t5 < s5; t5++) {
            const s6 = o3[t5], l5 = Math.floor(s6.start / 4), c5 = Math.ceil(s6.count / 4), d5 = l5 % n4.width, u4 = Math.floor(l5 / n4.width), f4 = c5, p2 = 1;
            e2.pixelStorei(e2.UNPACK_SKIP_PIXELS, d5), e2.pixelStorei(e2.UNPACK_SKIP_ROWS, u4), i2.texSubImage2D(e2.TEXTURE_2D, 0, d5, u4, f4, p2, r4, a3, n4.data);
          }
          t4.clearUpdateRanges(), e2.pixelStorei(e2.UNPACK_ROW_LENGTH, l4), e2.pixelStorei(e2.UNPACK_SKIP_PIXELS, c4), e2.pixelStorei(e2.UNPACK_SKIP_ROWS, d4);
        }
      })(n3, m2, h3, _3)) : i2.texImage2D(e2.TEXTURE_2D, 0, T2, m2.width, m2.height, 0, h3, _3, m2.data);
      else if (n3.isCompressedTexture) if (n3.isCompressedArrayTexture) {
        R3 && L3 && i2.texStorage3D(e2.TEXTURE_2D_ARRAY, D3, T2, M2[0].width, M2[0].height, m2.depth);
        for (let t4 = 0, r4 = M2.length; t4 < r4; t4++) if (g3 = M2[t4], n3.format !== Dt) if (null !== h3) if (R3) {
          if (U3) if (n3.layerUpdates.size > 0) {
            const r5 = Qd(g3.width, g3.height, n3.format, n3.type);
            for (const a3 of n3.layerUpdates) {
              const n4 = g3.data.subarray(a3 * r5 / g3.data.BYTES_PER_ELEMENT, (a3 + 1) * r5 / g3.data.BYTES_PER_ELEMENT);
              i2.compressedTexSubImage3D(e2.TEXTURE_2D_ARRAY, t4, 0, 0, a3, g3.width, g3.height, 1, h3, n4);
            }
            n3.clearLayerUpdates();
          } else i2.compressedTexSubImage3D(e2.TEXTURE_2D_ARRAY, t4, 0, 0, 0, g3.width, g3.height, m2.depth, h3, g3.data);
        } else i2.compressedTexImage3D(e2.TEXTURE_2D_ARRAY, t4, T2, g3.width, g3.height, m2.depth, 0, g3.data, 0, 0);
        else ss("WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()");
        else R3 ? U3 && i2.texSubImage3D(e2.TEXTURE_2D_ARRAY, t4, 0, 0, 0, g3.width, g3.height, m2.depth, h3, _3, g3.data) : i2.texImage3D(e2.TEXTURE_2D_ARRAY, t4, T2, g3.width, g3.height, m2.depth, 0, h3, _3, g3.data);
      } else {
        R3 && L3 && i2.texStorage2D(e2.TEXTURE_2D, D3, T2, M2[0].width, M2[0].height);
        for (let t4 = 0, r4 = M2.length; t4 < r4; t4++) g3 = M2[t4], n3.format !== Dt ? null !== h3 ? R3 ? U3 && i2.compressedTexSubImage2D(e2.TEXTURE_2D, t4, 0, 0, g3.width, g3.height, h3, g3.data) : i2.compressedTexImage2D(e2.TEXTURE_2D, t4, T2, g3.width, g3.height, 0, g3.data) : ss("WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()") : R3 ? U3 && i2.texSubImage2D(e2.TEXTURE_2D, t4, 0, 0, g3.width, g3.height, h3, _3, g3.data) : i2.texImage2D(e2.TEXTURE_2D, t4, T2, g3.width, g3.height, 0, h3, _3, g3.data);
      }
      else if (n3.isDataArrayTexture) if (R3) {
        if (L3 && i2.texStorage3D(e2.TEXTURE_2D_ARRAY, D3, T2, m2.width, m2.height, m2.depth), U3) if (n3.layerUpdates.size > 0) {
          const t4 = Qd(m2.width, m2.height, n3.format, n3.type);
          for (const r4 of n3.layerUpdates) {
            const n4 = m2.data.subarray(r4 * t4 / m2.data.BYTES_PER_ELEMENT, (r4 + 1) * t4 / m2.data.BYTES_PER_ELEMENT);
            i2.texSubImage3D(e2.TEXTURE_2D_ARRAY, 0, 0, 0, r4, m2.width, m2.height, 1, h3, _3, n4);
          }
          n3.clearLayerUpdates();
        } else i2.texSubImage3D(e2.TEXTURE_2D_ARRAY, 0, 0, 0, 0, m2.width, m2.height, m2.depth, h3, _3, m2.data);
      } else i2.texImage3D(e2.TEXTURE_2D_ARRAY, 0, T2, m2.width, m2.height, m2.depth, 0, h3, _3, m2.data);
      else if (n3.isData3DTexture) R3 ? (L3 && i2.texStorage3D(e2.TEXTURE_3D, D3, T2, m2.width, m2.height, m2.depth), U3 && i2.texSubImage3D(e2.TEXTURE_3D, 0, 0, 0, 0, m2.width, m2.height, m2.depth, h3, _3, m2.data)) : i2.texImage3D(e2.TEXTURE_3D, 0, T2, m2.width, m2.height, m2.depth, 0, h3, _3, m2.data);
      else if (n3.isFramebufferTexture) {
        if (L3) if (R3) i2.texStorage2D(e2.TEXTURE_2D, D3, T2, m2.width, m2.height);
        else {
          let t4 = m2.width, n4 = m2.height;
          for (let r4 = 0; r4 < D3; r4++) i2.texImage2D(e2.TEXTURE_2D, r4, T2, t4, n4, 0, h3, _3, null), t4 >>= 1, n4 >>= 1;
        }
      } else if (M2.length > 0) {
        if (R3 && L3) {
          const t4 = J2(M2[0]);
          i2.texStorage2D(e2.TEXTURE_2D, D3, T2, t4.width, t4.height);
        }
        for (let t4 = 0, n4 = M2.length; t4 < n4; t4++) g3 = M2[t4], R3 ? U3 && i2.texSubImage2D(e2.TEXTURE_2D, t4, 0, 0, h3, _3, g3) : i2.texImage2D(e2.TEXTURE_2D, t4, T2, h3, _3, g3);
        n3.generateMipmaps = false;
      } else if (R3) {
        if (L3) {
          const t4 = J2(m2);
          i2.texStorage2D(e2.TEXTURE_2D, D3, T2, t4.width, t4.height);
        }
        U3 && i2.texSubImage2D(e2.TEXTURE_2D, 0, 0, 0, h3, _3, m2);
      } else i2.texImage2D(e2.TEXTURE_2D, 0, T2, h3, _3, m2);
      S2(n3) && A2(l3), u3.__version = d3.version, n3.onUpdate && n3.onUpdate(n3);
    }
    t2.__version = n3.version;
  }
  function z2(t2, n3, a3, s3, c3, d3) {
    const u3 = o2.convert(a3.format, a3.colorSpace), f3 = o2.convert(a3.type), p2 = b2(a3.internalFormat, u3, f3, a3.colorSpace), m2 = r2.get(n3), h3 = r2.get(a3);
    if (h3.__renderTarget = n3, !m2.__hasExternalTextures) {
      const t3 = Math.max(1, n3.width >> d3), r3 = Math.max(1, n3.height >> d3);
      c3 === e2.TEXTURE_3D || c3 === e2.TEXTURE_2D_ARRAY ? i2.texImage3D(c3, d3, p2, t3, r3, n3.depth, 0, u3, f3, null) : i2.texImage2D(c3, d3, p2, t3, r3, 0, u3, f3, null);
    }
    i2.bindFramebuffer(e2.FRAMEBUFFER, t2), $2(n3) ? l2.framebufferTexture2DMultisampleEXT(e2.FRAMEBUFFER, s3, c3, h3.__webglTexture, 0, Z2(n3)) : (c3 === e2.TEXTURE_2D || c3 >= e2.TEXTURE_CUBE_MAP_POSITIVE_X && c3 <= e2.TEXTURE_CUBE_MAP_NEGATIVE_Z) && e2.framebufferTexture2D(e2.FRAMEBUFFER, s3, c3, h3.__webglTexture, d3), i2.bindFramebuffer(e2.FRAMEBUFFER, null);
  }
  function X2(t2, n3, i3) {
    if (e2.bindRenderbuffer(e2.RENDERBUFFER, t2), n3.depthBuffer) {
      const r3 = n3.depthTexture, a3 = r3 && r3.isDepthTexture ? r3.type : null, o3 = C2(n3.stencilBuffer, a3), s3 = n3.stencilBuffer ? e2.DEPTH_STENCIL_ATTACHMENT : e2.DEPTH_ATTACHMENT;
      $2(n3) ? l2.renderbufferStorageMultisampleEXT(e2.RENDERBUFFER, Z2(n3), o3, n3.width, n3.height) : i3 ? e2.renderbufferStorageMultisample(e2.RENDERBUFFER, Z2(n3), o3, n3.width, n3.height) : e2.renderbufferStorage(e2.RENDERBUFFER, o3, n3.width, n3.height), e2.framebufferRenderbuffer(e2.FRAMEBUFFER, s3, e2.RENDERBUFFER, t2);
    } else {
      const t3 = n3.textures;
      for (let r3 = 0; r3 < t3.length; r3++) {
        const a3 = t3[r3], s3 = o2.convert(a3.format, a3.colorSpace), c3 = o2.convert(a3.type), d3 = b2(a3.internalFormat, s3, c3, a3.colorSpace);
        $2(n3) ? l2.renderbufferStorageMultisampleEXT(e2.RENDERBUFFER, Z2(n3), d3, n3.width, n3.height) : i3 ? e2.renderbufferStorageMultisample(e2.RENDERBUFFER, Z2(n3), d3, n3.width, n3.height) : e2.renderbufferStorage(e2.RENDERBUFFER, d3, n3.width, n3.height);
      }
    }
    e2.bindRenderbuffer(e2.RENDERBUFFER, null);
  }
  function Y2(t2, n3, a3) {
    const s3 = true === n3.isWebGLCubeRenderTarget;
    if (i2.bindFramebuffer(e2.FRAMEBUFFER, t2), !n3.depthTexture || !n3.depthTexture.isDepthTexture) throw new Error("renderTarget.depthTexture must be an instance of THREE.DepthTexture");
    const c3 = r2.get(n3.depthTexture);
    if (c3.__renderTarget = n3, c3.__webglTexture && n3.depthTexture.image.width === n3.width && n3.depthTexture.image.height === n3.height || (n3.depthTexture.image.width = n3.width, n3.depthTexture.image.height = n3.height, n3.depthTexture.needsUpdate = true), s3) {
      if (void 0 === c3.__webglInit && (c3.__webglInit = true, n3.depthTexture.addEventListener("dispose", L2)), void 0 === c3.__webglTexture) {
        c3.__webglTexture = e2.createTexture(), i2.bindTexture(e2.TEXTURE_CUBE_MAP, c3.__webglTexture), B2(e2.TEXTURE_CUBE_MAP, n3.depthTexture);
        const t3 = o2.convert(n3.depthTexture.format), r3 = o2.convert(n3.depthTexture.type);
        let a4;
        n3.depthTexture.format === Ut ? a4 = e2.DEPTH_COMPONENT24 : n3.depthTexture.format === Wt && (a4 = e2.DEPTH24_STENCIL8);
        for (let i3 = 0; i3 < 6; i3++) e2.texImage2D(e2.TEXTURE_CUBE_MAP_POSITIVE_X + i3, 0, a4, n3.width, n3.height, 0, t3, r3, null);
      }
    } else I2(n3.depthTexture, 0);
    const d3 = c3.__webglTexture, u3 = Z2(n3), f3 = s3 ? e2.TEXTURE_CUBE_MAP_POSITIVE_X + a3 : e2.TEXTURE_2D, p2 = n3.depthTexture.format === Wt ? e2.DEPTH_STENCIL_ATTACHMENT : e2.DEPTH_ATTACHMENT;
    if (n3.depthTexture.format === Ut) $2(n3) ? l2.framebufferTexture2DMultisampleEXT(e2.FRAMEBUFFER, p2, f3, d3, 0, u3) : e2.framebufferTexture2D(e2.FRAMEBUFFER, p2, f3, d3, 0);
    else {
      if (n3.depthTexture.format !== Wt) throw new Error("Unknown depthTexture format");
      $2(n3) ? l2.framebufferTexture2DMultisampleEXT(e2.FRAMEBUFFER, p2, f3, d3, 0, u3) : e2.framebufferTexture2D(e2.FRAMEBUFFER, p2, f3, d3, 0);
    }
  }
  function K2(t2) {
    const n3 = r2.get(t2), a3 = true === t2.isWebGLCubeRenderTarget;
    if (n3.__boundDepthTexture !== t2.depthTexture) {
      const e3 = t2.depthTexture;
      if (n3.__depthDisposeCallback && n3.__depthDisposeCallback(), e3) {
        const t3 = () => {
          delete n3.__boundDepthTexture, delete n3.__depthDisposeCallback, e3.removeEventListener("dispose", t3);
        };
        e3.addEventListener("dispose", t3), n3.__depthDisposeCallback = t3;
      }
      n3.__boundDepthTexture = e3;
    }
    if (t2.depthTexture && !n3.__autoAllocateDepthBuffer) if (a3) for (let e3 = 0; e3 < 6; e3++) Y2(n3.__webglFramebuffer[e3], t2, e3);
    else {
      const e3 = t2.texture.mipmaps;
      e3 && e3.length > 0 ? Y2(n3.__webglFramebuffer[0], t2, 0) : Y2(n3.__webglFramebuffer, t2, 0);
    }
    else if (a3) {
      n3.__webglDepthbuffer = [];
      for (let r3 = 0; r3 < 6; r3++) if (i2.bindFramebuffer(e2.FRAMEBUFFER, n3.__webglFramebuffer[r3]), void 0 === n3.__webglDepthbuffer[r3]) n3.__webglDepthbuffer[r3] = e2.createRenderbuffer(), X2(n3.__webglDepthbuffer[r3], t2, false);
      else {
        const i3 = t2.stencilBuffer ? e2.DEPTH_STENCIL_ATTACHMENT : e2.DEPTH_ATTACHMENT, a4 = n3.__webglDepthbuffer[r3];
        e2.bindRenderbuffer(e2.RENDERBUFFER, a4), e2.framebufferRenderbuffer(e2.FRAMEBUFFER, i3, e2.RENDERBUFFER, a4);
      }
    } else {
      const r3 = t2.texture.mipmaps;
      if (r3 && r3.length > 0 ? i2.bindFramebuffer(e2.FRAMEBUFFER, n3.__webglFramebuffer[0]) : i2.bindFramebuffer(e2.FRAMEBUFFER, n3.__webglFramebuffer), void 0 === n3.__webglDepthbuffer) n3.__webglDepthbuffer = e2.createRenderbuffer(), X2(n3.__webglDepthbuffer, t2, false);
      else {
        const i3 = t2.stencilBuffer ? e2.DEPTH_STENCIL_ATTACHMENT : e2.DEPTH_ATTACHMENT, r4 = n3.__webglDepthbuffer;
        e2.bindRenderbuffer(e2.RENDERBUFFER, r4), e2.framebufferRenderbuffer(e2.FRAMEBUFFER, i3, e2.RENDERBUFFER, r4);
      }
    }
    i2.bindFramebuffer(e2.FRAMEBUFFER, null);
  }
  const q2 = [], j2 = [];
  function Z2(e3) {
    return Math.min(a2.maxSamples, e3.samples);
  }
  function $2(e3) {
    const t2 = r2.get(e3);
    return e3.samples > 0 && true === n2.has("WEBGL_multisampled_render_to_texture") && false !== t2.__useRenderToTexture;
  }
  function Q2(e3, t2) {
    const n3 = e3.colorSpace, i3 = e3.format, r3 = e3.type;
    return true === e3.isCompressedTexture || true === e3.isVideoTexture || n3 !== ti && n3 !== Qe && (Is.getTransfer(n3) === ii ? i3 === Dt && r3 === Tt || ss("WebGLTextures: sRGB encoded textures have to use RGBAFormat and UnsignedByteType.") : rs("WebGLTextures: Unsupported texture color space:", n3)), t2;
  }
  function J2(e3) {
    return "undefined" != typeof HTMLImageElement && e3 instanceof HTMLImageElement ? (d2.width = e3.naturalWidth || e3.width, d2.height = e3.naturalHeight || e3.height) : "undefined" != typeof VideoFrame && e3 instanceof VideoFrame ? (d2.width = e3.displayWidth, d2.height = e3.displayHeight) : (d2.width = e3.width, d2.height = e3.height), d2;
  }
  this.allocateTextureUnit = function() {
    const e3 = w2;
    return e3 >= a2.maxTextures && ss("WebGLTextures: Trying to use " + e3 + " texture units while this GPU supports only " + a2.maxTextures), w2 += 1, e3;
  }, this.resetTextureUnits = function() {
    w2 = 0;
  }, this.setTexture2D = I2, this.setTexture2DArray = function(t2, n3) {
    const a3 = r2.get(t2);
    false === t2.isRenderTargetTexture && t2.version > 0 && a3.__version !== t2.version ? k2(a3, t2, n3) : (t2.isExternalTexture && (a3.__webglTexture = t2.sourceTexture ? t2.sourceTexture : null), i2.bindTexture(e2.TEXTURE_2D_ARRAY, a3.__webglTexture, e2.TEXTURE0 + n3));
  }, this.setTexture3D = function(t2, n3) {
    const a3 = r2.get(t2);
    false === t2.isRenderTargetTexture && t2.version > 0 && a3.__version !== t2.version ? k2(a3, t2, n3) : i2.bindTexture(e2.TEXTURE_3D, a3.__webglTexture, e2.TEXTURE0 + n3);
  }, this.setTextureCube = function(t2, n3) {
    const s3 = r2.get(t2);
    true !== t2.isCubeDepthTexture && t2.version > 0 && s3.__version !== t2.version ? (function(t3, n4, s4) {
      if (6 !== n4.image.length) return;
      const l3 = V2(t3, n4), c3 = n4.source;
      i2.bindTexture(e2.TEXTURE_CUBE_MAP, t3.__webglTexture, e2.TEXTURE0 + s4);
      const d3 = r2.get(c3);
      if (c3.version !== d3.__version || true === l3) {
        i2.activeTexture(e2.TEXTURE0 + s4);
        const t4 = Is.getPrimaries(Is.workingColorSpace), r3 = n4.colorSpace === Qe ? null : Is.getPrimaries(n4.colorSpace), u3 = n4.colorSpace === Qe || t4 === r3 ? e2.NONE : e2.BROWSER_DEFAULT_WEBGL;
        e2.pixelStorei(e2.UNPACK_FLIP_Y_WEBGL, n4.flipY), e2.pixelStorei(e2.UNPACK_PREMULTIPLY_ALPHA_WEBGL, n4.premultiplyAlpha), e2.pixelStorei(e2.UNPACK_ALIGNMENT, n4.unpackAlignment), e2.pixelStorei(e2.UNPACK_COLORSPACE_CONVERSION_WEBGL, u3);
        const f3 = n4.isCompressedTexture || n4.image[0].isCompressedTexture, m2 = n4.image[0] && n4.image[0].isDataTexture, h3 = [];
        for (let e3 = 0; e3 < 6; e3++) h3[e3] = f3 || m2 ? m2 ? n4.image[e3].image : n4.image[e3] : v2(n4.image[e3], true, a2.maxCubemapSize), h3[e3] = Q2(n4, h3[e3]);
        const _3 = h3[0], g3 = o2.convert(n4.format, n4.colorSpace), T2 = o2.convert(n4.type), M2 = b2(n4.internalFormat, g3, T2, n4.colorSpace), R3 = true !== n4.isVideoTexture, C3 = void 0 === d3.__version || true === l3, L3 = c3.dataReady;
        let U3, D3 = P2(n4, _3);
        if (B2(e2.TEXTURE_CUBE_MAP, n4), f3) {
          R3 && C3 && i2.texStorage2D(e2.TEXTURE_CUBE_MAP, D3, M2, _3.width, _3.height);
          for (let t5 = 0; t5 < 6; t5++) {
            U3 = h3[t5].mipmaps;
            for (let r4 = 0; r4 < U3.length; r4++) {
              const a3 = U3[r4];
              n4.format !== Dt ? null !== g3 ? R3 ? L3 && i2.compressedTexSubImage2D(e2.TEXTURE_CUBE_MAP_POSITIVE_X + t5, r4, 0, 0, a3.width, a3.height, g3, a3.data) : i2.compressedTexImage2D(e2.TEXTURE_CUBE_MAP_POSITIVE_X + t5, r4, M2, a3.width, a3.height, 0, a3.data) : ss("WebGLRenderer: Attempt to load unsupported compressed texture format in .setTextureCube()") : R3 ? L3 && i2.texSubImage2D(e2.TEXTURE_CUBE_MAP_POSITIVE_X + t5, r4, 0, 0, a3.width, a3.height, g3, T2, a3.data) : i2.texImage2D(e2.TEXTURE_CUBE_MAP_POSITIVE_X + t5, r4, M2, a3.width, a3.height, 0, g3, T2, a3.data);
            }
          }
        } else {
          if (U3 = n4.mipmaps, R3 && C3) {
            U3.length > 0 && D3++;
            const t5 = J2(h3[0]);
            i2.texStorage2D(e2.TEXTURE_CUBE_MAP, D3, M2, t5.width, t5.height);
          }
          for (let t5 = 0; t5 < 6; t5++) if (m2) {
            R3 ? L3 && i2.texSubImage2D(e2.TEXTURE_CUBE_MAP_POSITIVE_X + t5, 0, 0, 0, h3[t5].width, h3[t5].height, g3, T2, h3[t5].data) : i2.texImage2D(e2.TEXTURE_CUBE_MAP_POSITIVE_X + t5, 0, M2, h3[t5].width, h3[t5].height, 0, g3, T2, h3[t5].data);
            for (let n5 = 0; n5 < U3.length; n5++) {
              const r4 = U3[n5].image[t5].image;
              R3 ? L3 && i2.texSubImage2D(e2.TEXTURE_CUBE_MAP_POSITIVE_X + t5, n5 + 1, 0, 0, r4.width, r4.height, g3, T2, r4.data) : i2.texImage2D(e2.TEXTURE_CUBE_MAP_POSITIVE_X + t5, n5 + 1, M2, r4.width, r4.height, 0, g3, T2, r4.data);
            }
          } else {
            R3 ? L3 && i2.texSubImage2D(e2.TEXTURE_CUBE_MAP_POSITIVE_X + t5, 0, 0, 0, g3, T2, h3[t5]) : i2.texImage2D(e2.TEXTURE_CUBE_MAP_POSITIVE_X + t5, 0, M2, g3, T2, h3[t5]);
            for (let n5 = 0; n5 < U3.length; n5++) {
              const r4 = U3[n5];
              R3 ? L3 && i2.texSubImage2D(e2.TEXTURE_CUBE_MAP_POSITIVE_X + t5, n5 + 1, 0, 0, g3, T2, r4.image[t5]) : i2.texImage2D(e2.TEXTURE_CUBE_MAP_POSITIVE_X + t5, n5 + 1, M2, g3, T2, r4.image[t5]);
            }
          }
        }
        S2(n4) && A2(e2.TEXTURE_CUBE_MAP), d3.__version = c3.version, n4.onUpdate && n4.onUpdate(n4);
      }
      t3.__version = n4.version;
    })(s3, t2, n3) : i2.bindTexture(e2.TEXTURE_CUBE_MAP, s3.__webglTexture, e2.TEXTURE0 + n3);
  }, this.rebindTextures = function(t2, n3, i3) {
    const a3 = r2.get(t2);
    void 0 !== n3 && z2(a3.__webglFramebuffer, t2, t2.texture, e2.COLOR_ATTACHMENT0, e2.TEXTURE_2D, 0), void 0 !== i3 && K2(t2);
  }, this.setupRenderTarget = function(t2) {
    const n3 = t2.texture, a3 = r2.get(t2), l3 = r2.get(n3);
    t2.addEventListener("dispose", U2);
    const c3 = t2.textures, d3 = true === t2.isWebGLCubeRenderTarget, u3 = c3.length > 1;
    if (u3 || (void 0 === l3.__webglTexture && (l3.__webglTexture = e2.createTexture()), l3.__version = n3.version, s2.memory.textures++), d3) {
      a3.__webglFramebuffer = [];
      for (let t3 = 0; t3 < 6; t3++) if (n3.mipmaps && n3.mipmaps.length > 0) {
        a3.__webglFramebuffer[t3] = [];
        for (let i3 = 0; i3 < n3.mipmaps.length; i3++) a3.__webglFramebuffer[t3][i3] = e2.createFramebuffer();
      } else a3.__webglFramebuffer[t3] = e2.createFramebuffer();
    } else {
      if (n3.mipmaps && n3.mipmaps.length > 0) {
        a3.__webglFramebuffer = [];
        for (let t3 = 0; t3 < n3.mipmaps.length; t3++) a3.__webglFramebuffer[t3] = e2.createFramebuffer();
      } else a3.__webglFramebuffer = e2.createFramebuffer();
      if (u3) for (let t3 = 0, n4 = c3.length; t3 < n4; t3++) {
        const n5 = r2.get(c3[t3]);
        void 0 === n5.__webglTexture && (n5.__webglTexture = e2.createTexture(), s2.memory.textures++);
      }
      if (t2.samples > 0 && false === $2(t2)) {
        a3.__webglMultisampledFramebuffer = e2.createFramebuffer(), a3.__webglColorRenderbuffer = [], i2.bindFramebuffer(e2.FRAMEBUFFER, a3.__webglMultisampledFramebuffer);
        for (let n4 = 0; n4 < c3.length; n4++) {
          const i3 = c3[n4];
          a3.__webglColorRenderbuffer[n4] = e2.createRenderbuffer(), e2.bindRenderbuffer(e2.RENDERBUFFER, a3.__webglColorRenderbuffer[n4]);
          const r3 = o2.convert(i3.format, i3.colorSpace), s3 = o2.convert(i3.type), l4 = b2(i3.internalFormat, r3, s3, i3.colorSpace, true === t2.isXRRenderTarget), d4 = Z2(t2);
          e2.renderbufferStorageMultisample(e2.RENDERBUFFER, d4, l4, t2.width, t2.height), e2.framebufferRenderbuffer(e2.FRAMEBUFFER, e2.COLOR_ATTACHMENT0 + n4, e2.RENDERBUFFER, a3.__webglColorRenderbuffer[n4]);
        }
        e2.bindRenderbuffer(e2.RENDERBUFFER, null), t2.depthBuffer && (a3.__webglDepthRenderbuffer = e2.createRenderbuffer(), X2(a3.__webglDepthRenderbuffer, t2, true)), i2.bindFramebuffer(e2.FRAMEBUFFER, null);
      }
    }
    if (d3) {
      i2.bindTexture(e2.TEXTURE_CUBE_MAP, l3.__webglTexture), B2(e2.TEXTURE_CUBE_MAP, n3);
      for (let i3 = 0; i3 < 6; i3++) if (n3.mipmaps && n3.mipmaps.length > 0) for (let r3 = 0; r3 < n3.mipmaps.length; r3++) z2(a3.__webglFramebuffer[i3][r3], t2, n3, e2.COLOR_ATTACHMENT0, e2.TEXTURE_CUBE_MAP_POSITIVE_X + i3, r3);
      else z2(a3.__webglFramebuffer[i3], t2, n3, e2.COLOR_ATTACHMENT0, e2.TEXTURE_CUBE_MAP_POSITIVE_X + i3, 0);
      S2(n3) && A2(e2.TEXTURE_CUBE_MAP), i2.unbindTexture();
    } else if (u3) {
      for (let n4 = 0, o3 = c3.length; n4 < o3; n4++) {
        const o4 = c3[n4], s3 = r2.get(o4);
        let l4 = e2.TEXTURE_2D;
        (t2.isWebGL3DRenderTarget || t2.isWebGLArrayRenderTarget) && (l4 = t2.isWebGL3DRenderTarget ? e2.TEXTURE_3D : e2.TEXTURE_2D_ARRAY), i2.bindTexture(l4, s3.__webglTexture), B2(l4, o4), z2(a3.__webglFramebuffer, t2, o4, e2.COLOR_ATTACHMENT0 + n4, l4, 0), S2(o4) && A2(l4);
      }
      i2.unbindTexture();
    } else {
      let r3 = e2.TEXTURE_2D;
      if ((t2.isWebGL3DRenderTarget || t2.isWebGLArrayRenderTarget) && (r3 = t2.isWebGL3DRenderTarget ? e2.TEXTURE_3D : e2.TEXTURE_2D_ARRAY), i2.bindTexture(r3, l3.__webglTexture), B2(r3, n3), n3.mipmaps && n3.mipmaps.length > 0) for (let i3 = 0; i3 < n3.mipmaps.length; i3++) z2(a3.__webglFramebuffer[i3], t2, n3, e2.COLOR_ATTACHMENT0, r3, i3);
      else z2(a3.__webglFramebuffer, t2, n3, e2.COLOR_ATTACHMENT0, r3, 0);
      S2(n3) && A2(r3), i2.unbindTexture();
    }
    t2.depthBuffer && K2(t2);
  }, this.updateRenderTargetMipmap = function(e3) {
    const t2 = e3.textures;
    for (let n3 = 0, a3 = t2.length; n3 < a3; n3++) {
      const a4 = t2[n3];
      if (S2(a4)) {
        const t3 = R2(e3), n4 = r2.get(a4).__webglTexture;
        i2.bindTexture(t3, n4), A2(t3), i2.unbindTexture();
      }
    }
  }, this.updateMultisampleRenderTarget = function(t2) {
    if (t2.samples > 0) {
      if (false === $2(t2)) {
        const n3 = t2.textures, a3 = t2.width, o3 = t2.height;
        let s3 = e2.COLOR_BUFFER_BIT;
        const l3 = t2.stencilBuffer ? e2.DEPTH_STENCIL_ATTACHMENT : e2.DEPTH_ATTACHMENT, d3 = r2.get(t2), u3 = n3.length > 1;
        if (u3) for (let t3 = 0; t3 < n3.length; t3++) i2.bindFramebuffer(e2.FRAMEBUFFER, d3.__webglMultisampledFramebuffer), e2.framebufferRenderbuffer(e2.FRAMEBUFFER, e2.COLOR_ATTACHMENT0 + t3, e2.RENDERBUFFER, null), i2.bindFramebuffer(e2.FRAMEBUFFER, d3.__webglFramebuffer), e2.framebufferTexture2D(e2.DRAW_FRAMEBUFFER, e2.COLOR_ATTACHMENT0 + t3, e2.TEXTURE_2D, null, 0);
        i2.bindFramebuffer(e2.READ_FRAMEBUFFER, d3.__webglMultisampledFramebuffer);
        const f3 = t2.texture.mipmaps;
        f3 && f3.length > 0 ? i2.bindFramebuffer(e2.DRAW_FRAMEBUFFER, d3.__webglFramebuffer[0]) : i2.bindFramebuffer(e2.DRAW_FRAMEBUFFER, d3.__webglFramebuffer);
        for (let i3 = 0; i3 < n3.length; i3++) {
          if (t2.resolveDepthBuffer && (t2.depthBuffer && (s3 |= e2.DEPTH_BUFFER_BIT), t2.stencilBuffer && t2.resolveStencilBuffer && (s3 |= e2.STENCIL_BUFFER_BIT)), u3) {
            e2.framebufferRenderbuffer(e2.READ_FRAMEBUFFER, e2.COLOR_ATTACHMENT0, e2.RENDERBUFFER, d3.__webglColorRenderbuffer[i3]);
            const t3 = r2.get(n3[i3]).__webglTexture;
            e2.framebufferTexture2D(e2.DRAW_FRAMEBUFFER, e2.COLOR_ATTACHMENT0, e2.TEXTURE_2D, t3, 0);
          }
          e2.blitFramebuffer(0, 0, a3, o3, 0, 0, a3, o3, s3, e2.NEAREST), true === c2 && (q2.length = 0, j2.length = 0, q2.push(e2.COLOR_ATTACHMENT0 + i3), t2.depthBuffer && false === t2.resolveDepthBuffer && (q2.push(l3), j2.push(l3), e2.invalidateFramebuffer(e2.DRAW_FRAMEBUFFER, j2)), e2.invalidateFramebuffer(e2.READ_FRAMEBUFFER, q2));
        }
        if (i2.bindFramebuffer(e2.READ_FRAMEBUFFER, null), i2.bindFramebuffer(e2.DRAW_FRAMEBUFFER, null), u3) for (let t3 = 0; t3 < n3.length; t3++) {
          i2.bindFramebuffer(e2.FRAMEBUFFER, d3.__webglMultisampledFramebuffer), e2.framebufferRenderbuffer(e2.FRAMEBUFFER, e2.COLOR_ATTACHMENT0 + t3, e2.RENDERBUFFER, d3.__webglColorRenderbuffer[t3]);
          const a4 = r2.get(n3[t3]).__webglTexture;
          i2.bindFramebuffer(e2.FRAMEBUFFER, d3.__webglFramebuffer), e2.framebufferTexture2D(e2.DRAW_FRAMEBUFFER, e2.COLOR_ATTACHMENT0 + t3, e2.TEXTURE_2D, a4, 0);
        }
        i2.bindFramebuffer(e2.DRAW_FRAMEBUFFER, d3.__webglMultisampledFramebuffer);
      } else if (t2.depthBuffer && false === t2.resolveDepthBuffer && c2) {
        const n3 = t2.stencilBuffer ? e2.DEPTH_STENCIL_ATTACHMENT : e2.DEPTH_ATTACHMENT;
        e2.invalidateFramebuffer(e2.DRAW_FRAMEBUFFER, [n3]);
      }
    }
  }, this.setupDepthRenderbuffer = K2, this.setupFrameBufferTexture = z2, this.useMultisampledRTT = $2, this.isReversedDepthBuffer = function() {
    return i2.buffers.depth.getReversed();
  };
}
function Ta2(e2, t2) {
  return { convert: function(n2, i2 = Qe) {
    let r2;
    const a2 = Is.getTransfer(i2);
    if (n2 === Tt) return e2.UNSIGNED_BYTE;
    if (n2 === Rt) return e2.UNSIGNED_SHORT_4_4_4_4;
    if (n2 === Nt) return e2.UNSIGNED_SHORT_5_5_5_1;
    if (n2 === Ft) return e2.UNSIGNED_INT_5_9_9_9_REV;
    if (n2 === Lt) return e2.UNSIGNED_INT_10F_11F_11F_REV;
    if (n2 === zt) return e2.BYTE;
    if (n2 === Ct) return e2.SHORT;
    if (n2 === It) return e2.UNSIGNED_SHORT;
    if (n2 === Bt) return e2.INT;
    if (n2 === kt) return e2.UNSIGNED_INT;
    if (n2 === Ot) return e2.FLOAT;
    if (n2 === Pt) return e2.HALF_FLOAT;
    if (n2 === Et) return e2.ALPHA;
    if (n2 === jt) return e2.RGB;
    if (n2 === Dt) return e2.RGBA;
    if (n2 === Ut) return e2.DEPTH_COMPONENT;
    if (n2 === Wt) return e2.DEPTH_STENCIL;
    if (n2 === qt) return e2.RED;
    if (n2 === Jt) return e2.RED_INTEGER;
    if (n2 === Xt) return e2.RG;
    if (n2 === Yt) return e2.RG_INTEGER;
    if (n2 === Ht) return e2.RGBA_INTEGER;
    if (n2 === Gt || n2 === $t || n2 === Qt || n2 === Kt) if (a2 === ii) {
      if (r2 = t2.get("WEBGL_compressed_texture_s3tc_srgb"), null === r2) return null;
      if (n2 === Gt) return r2.COMPRESSED_SRGB_S3TC_DXT1_EXT;
      if (n2 === $t) return r2.COMPRESSED_SRGB_ALPHA_S3TC_DXT1_EXT;
      if (n2 === Qt) return r2.COMPRESSED_SRGB_ALPHA_S3TC_DXT3_EXT;
      if (n2 === Kt) return r2.COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT;
    } else {
      if (r2 = t2.get("WEBGL_compressed_texture_s3tc"), null === r2) return null;
      if (n2 === Gt) return r2.COMPRESSED_RGB_S3TC_DXT1_EXT;
      if (n2 === $t) return r2.COMPRESSED_RGBA_S3TC_DXT1_EXT;
      if (n2 === Qt) return r2.COMPRESSED_RGBA_S3TC_DXT3_EXT;
      if (n2 === Kt) return r2.COMPRESSED_RGBA_S3TC_DXT5_EXT;
    }
    if (n2 === te || n2 === ee || n2 === ie || n2 === se) {
      if (r2 = t2.get("WEBGL_compressed_texture_pvrtc"), null === r2) return null;
      if (n2 === te) return r2.COMPRESSED_RGB_PVRTC_4BPPV1_IMG;
      if (n2 === ee) return r2.COMPRESSED_RGB_PVRTC_2BPPV1_IMG;
      if (n2 === ie) return r2.COMPRESSED_RGBA_PVRTC_4BPPV1_IMG;
      if (n2 === se) return r2.COMPRESSED_RGBA_PVRTC_2BPPV1_IMG;
    }
    if (n2 === re || n2 === ne || n2 === ae || n2 === oe || n2 === he || n2 === le || n2 === ce) {
      if (r2 = t2.get("WEBGL_compressed_texture_etc"), null === r2) return null;
      if (n2 === re || n2 === ne) return a2 === ii ? r2.COMPRESSED_SRGB8_ETC2 : r2.COMPRESSED_RGB8_ETC2;
      if (n2 === ae) return a2 === ii ? r2.COMPRESSED_SRGB8_ALPHA8_ETC2_EAC : r2.COMPRESSED_RGBA8_ETC2_EAC;
      if (n2 === oe) return r2.COMPRESSED_R11_EAC;
      if (n2 === he) return r2.COMPRESSED_SIGNED_R11_EAC;
      if (n2 === le) return r2.COMPRESSED_RG11_EAC;
      if (n2 === ce) return r2.COMPRESSED_SIGNED_RG11_EAC;
    }
    if (n2 === ue || n2 === de || n2 === pe || n2 === me || n2 === ye || n2 === ge || n2 === fe || n2 === xe || n2 === be || n2 === ve || n2 === we || n2 === Me || n2 === Se || n2 === _e) {
      if (r2 = t2.get("WEBGL_compressed_texture_astc"), null === r2) return null;
      if (n2 === ue) return a2 === ii ? r2.COMPRESSED_SRGB8_ALPHA8_ASTC_4x4_KHR : r2.COMPRESSED_RGBA_ASTC_4x4_KHR;
      if (n2 === de) return a2 === ii ? r2.COMPRESSED_SRGB8_ALPHA8_ASTC_5x4_KHR : r2.COMPRESSED_RGBA_ASTC_5x4_KHR;
      if (n2 === pe) return a2 === ii ? r2.COMPRESSED_SRGB8_ALPHA8_ASTC_5x5_KHR : r2.COMPRESSED_RGBA_ASTC_5x5_KHR;
      if (n2 === me) return a2 === ii ? r2.COMPRESSED_SRGB8_ALPHA8_ASTC_6x5_KHR : r2.COMPRESSED_RGBA_ASTC_6x5_KHR;
      if (n2 === ye) return a2 === ii ? r2.COMPRESSED_SRGB8_ALPHA8_ASTC_6x6_KHR : r2.COMPRESSED_RGBA_ASTC_6x6_KHR;
      if (n2 === ge) return a2 === ii ? r2.COMPRESSED_SRGB8_ALPHA8_ASTC_8x5_KHR : r2.COMPRESSED_RGBA_ASTC_8x5_KHR;
      if (n2 === fe) return a2 === ii ? r2.COMPRESSED_SRGB8_ALPHA8_ASTC_8x6_KHR : r2.COMPRESSED_RGBA_ASTC_8x6_KHR;
      if (n2 === xe) return a2 === ii ? r2.COMPRESSED_SRGB8_ALPHA8_ASTC_8x8_KHR : r2.COMPRESSED_RGBA_ASTC_8x8_KHR;
      if (n2 === be) return a2 === ii ? r2.COMPRESSED_SRGB8_ALPHA8_ASTC_10x5_KHR : r2.COMPRESSED_RGBA_ASTC_10x5_KHR;
      if (n2 === ve) return a2 === ii ? r2.COMPRESSED_SRGB8_ALPHA8_ASTC_10x6_KHR : r2.COMPRESSED_RGBA_ASTC_10x6_KHR;
      if (n2 === we) return a2 === ii ? r2.COMPRESSED_SRGB8_ALPHA8_ASTC_10x8_KHR : r2.COMPRESSED_RGBA_ASTC_10x8_KHR;
      if (n2 === Me) return a2 === ii ? r2.COMPRESSED_SRGB8_ALPHA8_ASTC_10x10_KHR : r2.COMPRESSED_RGBA_ASTC_10x10_KHR;
      if (n2 === Se) return a2 === ii ? r2.COMPRESSED_SRGB8_ALPHA8_ASTC_12x10_KHR : r2.COMPRESSED_RGBA_ASTC_12x10_KHR;
      if (n2 === _e) return a2 === ii ? r2.COMPRESSED_SRGB8_ALPHA8_ASTC_12x12_KHR : r2.COMPRESSED_RGBA_ASTC_12x12_KHR;
    }
    if (n2 === Ae || n2 === Te || n2 === ze) {
      if (r2 = t2.get("EXT_texture_compression_bptc"), null === r2) return null;
      if (n2 === Ae) return a2 === ii ? r2.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT : r2.COMPRESSED_RGBA_BPTC_UNORM_EXT;
      if (n2 === Te) return r2.COMPRESSED_RGB_BPTC_SIGNED_FLOAT_EXT;
      if (n2 === ze) return r2.COMPRESSED_RGB_BPTC_UNSIGNED_FLOAT_EXT;
    }
    if (n2 === Ce || n2 === Ie || n2 === Be || n2 === ke) {
      if (r2 = t2.get("EXT_texture_compression_rgtc"), null === r2) return null;
      if (n2 === Ce) return r2.COMPRESSED_RED_RGTC1_EXT;
      if (n2 === Ie) return r2.COMPRESSED_SIGNED_RED_RGTC1_EXT;
      if (n2 === Be) return r2.COMPRESSED_RED_GREEN_RGTC2_EXT;
      if (n2 === ke) return r2.COMPRESSED_SIGNED_RED_GREEN_RGTC2_EXT;
    }
    return n2 === Vt ? e2.UNSIGNED_INT_24_8 : void 0 !== e2[n2] ? e2[n2] : null;
  } };
}
var Ma2 = class {
  constructor() {
    this.texture = null, this.mesh = null, this.depthNear = 0, this.depthFar = 0;
  }
  init(e2, t2) {
    if (null === this.texture) {
      const n2 = new Sh(e2.texture);
      e2.depthNear === t2.depthNear && e2.depthFar === t2.depthFar || (this.depthNear = e2.depthNear, this.depthFar = e2.depthFar), this.texture = n2;
    }
  }
  getMesh(e2) {
    if (null !== this.texture && null === this.mesh) {
      const t2 = e2.cameras[0].viewport, n2 = new ha({ vertexShader: "\nvoid main() {\n\n	gl_Position = vec4( position, 1.0 );\n\n}", fragmentShader: "\nuniform sampler2DArray depthColor;\nuniform float depthWidth;\nuniform float depthHeight;\n\nvoid main() {\n\n	vec2 coord = vec2( gl_FragCoord.x / depthWidth, gl_FragCoord.y / depthHeight );\n\n	if ( coord.x >= 1.0 ) {\n\n		gl_FragDepth = texture( depthColor, vec3( coord.x - 1.0, coord.y, 1 ) ).r;\n\n	} else {\n\n		gl_FragDepth = texture( depthColor, vec3( coord.x, coord.y, 0 ) ).r;\n\n	}\n\n}", uniforms: { depthColor: { value: this.texture }, depthWidth: { value: t2.z }, depthHeight: { value: t2.w } } });
      this.mesh = new ea(new El(20, 20), n2);
    }
    return this.mesh;
  }
  reset() {
    this.texture = null, this.mesh = null;
  }
  getDepthTexture() {
    return this.texture;
  }
};
var xa2 = class extends os {
  constructor(e2, n2) {
    super();
    const i2 = this;
    let a2 = null, o2 = 1, s2 = null, l2 = "local-floor", c2 = 1, d2 = null, u2 = null, f2 = null, p2 = null, m2 = null, h2 = null;
    const _2 = "undefined" != typeof XRWebGLBinding, g2 = new Ma2(), v2 = {}, S2 = n2.getContextAttributes();
    let M2 = null, A2 = null;
    const R2 = [], b2 = [], C2 = new bs();
    let P2 = null;
    const L2 = new pa();
    L2.viewport = new js();
    const U2 = new pa();
    U2.viewport = new js();
    const D2 = [L2, U2], I2 = new wu();
    let N2 = null, y2 = null;
    function F2(e3) {
      const t2 = b2.indexOf(e3.inputSource);
      if (-1 === t2) return;
      const n3 = R2[t2];
      void 0 !== n3 && (n3.update(e3.inputSource, e3.frame, d2 || s2), n3.dispatchEvent({ type: e3.type, data: e3.inputSource }));
    }
    function B2() {
      a2.removeEventListener("select", F2), a2.removeEventListener("selectstart", F2), a2.removeEventListener("selectend", F2), a2.removeEventListener("squeeze", F2), a2.removeEventListener("squeezestart", F2), a2.removeEventListener("squeezeend", F2), a2.removeEventListener("end", B2), a2.removeEventListener("inputsourceschange", G2);
      for (let e3 = 0; e3 < R2.length; e3++) {
        const t2 = b2[e3];
        null !== t2 && (b2[e3] = null, R2[e3].disconnect(t2));
      }
      N2 = null, y2 = null, g2.reset();
      for (const e3 in v2) delete v2[e3];
      e2.setRenderTarget(M2), m2 = null, p2 = null, f2 = null, a2 = null, A2 = null, z2.stop(), i2.isPresenting = false, e2.setPixelRatio(P2), e2.setSize(C2.width, C2.height, false), i2.dispatchEvent({ type: "sessionend" });
    }
    function G2(e3) {
      for (let t2 = 0; t2 < e3.removed.length; t2++) {
        const n3 = e3.removed[t2], i3 = b2.indexOf(n3);
        i3 >= 0 && (b2[i3] = null, R2[i3].disconnect(n3));
      }
      for (let t2 = 0; t2 < e3.added.length; t2++) {
        const n3 = e3.added[t2];
        let i3 = b2.indexOf(n3);
        if (-1 === i3) {
          for (let e4 = 0; e4 < R2.length; e4++) {
            if (e4 >= b2.length) {
              b2.push(n3), i3 = e4;
              break;
            }
            if (null === b2[e4]) {
              b2[e4] = n3, i3 = e4;
              break;
            }
          }
          if (-1 === i3) break;
        }
        const r2 = R2[i3];
        r2 && r2.connect(n3);
      }
    }
    this.cameraAutoUpdate = true, this.enabled = false, this.isPresenting = false, this.getController = function(e3) {
      let t2 = R2[e3];
      return void 0 === t2 && (t2 = new va(), R2[e3] = t2), t2.getTargetRaySpace();
    }, this.getControllerGrip = function(e3) {
      let t2 = R2[e3];
      return void 0 === t2 && (t2 = new va(), R2[e3] = t2), t2.getGripSpace();
    }, this.getHand = function(e3) {
      let t2 = R2[e3];
      return void 0 === t2 && (t2 = new va(), R2[e3] = t2), t2.getHandSpace();
    }, this.setFramebufferScaleFactor = function(e3) {
      o2 = e3, true === i2.isPresenting && ss("WebXRManager: Cannot change framebuffer scale while presenting.");
    }, this.setReferenceSpaceType = function(e3) {
      l2 = e3, true === i2.isPresenting && ss("WebXRManager: Cannot change reference space type while presenting.");
    }, this.getReferenceSpace = function() {
      return d2 || s2;
    }, this.setReferenceSpace = function(e3) {
      d2 = e3;
    }, this.getBaseLayer = function() {
      return null !== p2 ? p2 : m2;
    }, this.getBinding = function() {
      return null === f2 && _2 && (f2 = new XRWebGLBinding(a2, n2)), f2;
    }, this.getFrame = function() {
      return h2;
    }, this.getSession = function() {
      return a2;
    }, this.setSession = async function(t2) {
      if (a2 = t2, null !== a2) {
        M2 = e2.getRenderTarget(), a2.addEventListener("select", F2), a2.addEventListener("selectstart", F2), a2.addEventListener("selectend", F2), a2.addEventListener("squeeze", F2), a2.addEventListener("squeezestart", F2), a2.addEventListener("squeezeend", F2), a2.addEventListener("end", B2), a2.addEventListener("inputsourceschange", G2), true !== S2.xrCompatible && await n2.makeXRCompatible(), P2 = e2.getPixelRatio(), e2.getSize(C2);
        if (_2 && "createProjectionLayer" in XRWebGLBinding.prototype) {
          let t3 = null, i3 = null, r2 = null;
          S2.depth && (r2 = S2.stencil ? n2.DEPTH24_STENCIL8 : n2.DEPTH_COMPONENT24, t3 = S2.stencil ? Wt : Ut, i3 = S2.stencil ? Vt : kt);
          const s3 = { colorFormat: n2.RGBA8, depthFormat: r2, scaleFactor: o2 };
          f2 = this.getBinding(), p2 = f2.createProjectionLayer(s3), a2.updateRenderState({ layers: [p2] }), e2.setPixelRatio(1), e2.setSize(p2.textureWidth, p2.textureHeight, false), A2 = new Us(p2.textureWidth, p2.textureHeight, { format: Dt, type: Tt, depthTexture: new wh(p2.textureWidth, p2.textureHeight, i3, void 0, void 0, void 0, void 0, void 0, void 0, t3), stencilBuffer: S2.stencil, colorSpace: e2.outputColorSpace, samples: S2.antialias ? 4 : 0, resolveDepthBuffer: false === p2.ignoreDepthValues, resolveStencilBuffer: false === p2.ignoreDepthValues });
        } else {
          const t3 = { antialias: S2.antialias, alpha: true, depth: S2.depth, stencil: S2.stencil, framebufferScaleFactor: o2 };
          m2 = new XRWebGLLayer(a2, n2, t3), a2.updateRenderState({ baseLayer: m2 }), e2.setPixelRatio(1), e2.setSize(m2.framebufferWidth, m2.framebufferHeight, false), A2 = new Us(m2.framebufferWidth, m2.framebufferHeight, { format: Dt, type: Tt, colorSpace: e2.outputColorSpace, stencilBuffer: S2.stencil, resolveDepthBuffer: false === m2.ignoreDepthValues, resolveStencilBuffer: false === m2.ignoreDepthValues });
        }
        A2.isXRRenderTarget = true, this.setFoveation(c2), d2 = null, s2 = await a2.requestReferenceSpace(l2), z2.setContext(a2), z2.start(), i2.isPresenting = true, i2.dispatchEvent({ type: "sessionstart" });
      }
    }, this.getEnvironmentBlendMode = function() {
      if (null !== a2) return a2.environmentBlendMode;
    }, this.getDepthTexture = function() {
      return g2.getDepthTexture();
    };
    const H2 = new ws(), V2 = new ws();
    function W2(e3, t2) {
      null === t2 ? e3.matrixWorld.copy(e3.matrix) : e3.matrixWorld.multiplyMatrices(t2.matrixWorld, e3.matrix), e3.matrixWorldInverse.copy(e3.matrixWorld).invert();
    }
    this.updateCamera = function(e3) {
      if (null === a2) return;
      let t2 = e3.near, n3 = e3.far;
      null !== g2.texture && (g2.depthNear > 0 && (t2 = g2.depthNear), g2.depthFar > 0 && (n3 = g2.depthFar)), I2.near = U2.near = L2.near = t2, I2.far = U2.far = L2.far = n3, N2 === I2.near && y2 === I2.far || (a2.updateRenderState({ depthNear: I2.near, depthFar: I2.far }), N2 = I2.near, y2 = I2.far), I2.layers.mask = 6 | e3.layers.mask, L2.layers.mask = 3 & I2.layers.mask, U2.layers.mask = 5 & I2.layers.mask;
      const i3 = e3.parent, r2 = I2.cameras;
      W2(I2, i3);
      for (let e4 = 0; e4 < r2.length; e4++) W2(r2[e4], i3);
      2 === r2.length ? (function(e4, t3, n4) {
        H2.setFromMatrixPosition(t3.matrixWorld), V2.setFromMatrixPosition(n4.matrixWorld);
        const i4 = H2.distanceTo(V2), r3 = t3.projectionMatrix.elements, a3 = n4.projectionMatrix.elements, o3 = r3[14] / (r3[10] - 1), s3 = r3[14] / (r3[10] + 1), l3 = (r3[9] + 1) / r3[5], c3 = (r3[9] - 1) / r3[5], d3 = (r3[8] - 1) / r3[0], u3 = (a3[8] + 1) / a3[0], f3 = o3 * d3, p3 = o3 * u3, m3 = i4 / (-d3 + u3), h3 = m3 * -d3;
        if (t3.matrixWorld.decompose(e4.position, e4.quaternion, e4.scale), e4.translateX(h3), e4.translateZ(m3), e4.matrixWorld.compose(e4.position, e4.quaternion, e4.scale), e4.matrixWorldInverse.copy(e4.matrixWorld).invert(), -1 === r3[10]) e4.projectionMatrix.copy(t3.projectionMatrix), e4.projectionMatrixInverse.copy(t3.projectionMatrixInverse);
        else {
          const t4 = o3 + m3, n5 = s3 + m3, r4 = f3 - h3, a4 = p3 + (i4 - h3), d4 = l3 * s3 / n5 * t4, u4 = c3 * s3 / n5 * t4;
          e4.projectionMatrix.makePerspective(r4, a4, d4, u4, t4, n5), e4.projectionMatrixInverse.copy(e4.projectionMatrix).invert();
        }
      })(I2, L2, U2) : I2.projectionMatrix.copy(L2.projectionMatrix), (function(e4, t3, n4) {
        null === n4 ? e4.matrix.copy(t3.matrixWorld) : (e4.matrix.copy(n4.matrixWorld), e4.matrix.invert(), e4.matrix.multiply(t3.matrixWorld));
        e4.matrix.decompose(e4.position, e4.quaternion, e4.scale), e4.updateMatrixWorld(true), e4.projectionMatrix.copy(t3.projectionMatrix), e4.projectionMatrixInverse.copy(t3.projectionMatrixInverse), e4.isPerspectiveCamera && (e4.fov = 2 * us * Math.atan(1 / e4.projectionMatrix.elements[5]), e4.zoom = 1);
      })(e3, I2, i3);
    }, this.getCamera = function() {
      return I2;
    }, this.getFoveation = function() {
      if (null !== p2 || null !== m2) return c2;
    }, this.setFoveation = function(e3) {
      c2 = e3, null !== p2 && (p2.fixedFoveation = e3), null !== m2 && void 0 !== m2.fixedFoveation && (m2.fixedFoveation = e3);
    }, this.hasDepthSensing = function() {
      return null !== g2.texture;
    }, this.getDepthSensingMesh = function() {
      return g2.getMesh(I2);
    }, this.getCameraTexture = function(e3) {
      return v2[e3];
    };
    let k2 = null;
    const z2 = new On2();
    z2.setAnimationLoop(function(t2, n3) {
      if (u2 = n3.getViewerPose(d2 || s2), h2 = n3, null !== u2) {
        const t3 = u2.views;
        null !== m2 && (e2.setRenderTargetFramebuffer(A2, m2.framebuffer), e2.setRenderTarget(A2));
        let n4 = false;
        t3.length !== I2.cameras.length && (I2.cameras.length = 0, n4 = true);
        for (let i3 = 0; i3 < t3.length; i3++) {
          const r3 = t3[i3];
          let a3 = null;
          if (null !== m2) a3 = m2.getViewport(r3);
          else {
            const t4 = f2.getViewSubImage(p2, r3);
            a3 = t4.viewport, 0 === i3 && (e2.setRenderTargetTextures(A2, t4.colorTexture, t4.depthStencilTexture), e2.setRenderTarget(A2));
          }
          let o3 = D2[i3];
          void 0 === o3 && (o3 = new pa(), o3.layers.enable(i3), o3.viewport = new js(), D2[i3] = o3), o3.matrix.fromArray(r3.transform.matrix), o3.matrix.decompose(o3.position, o3.quaternion, o3.scale), o3.projectionMatrix.fromArray(r3.projectionMatrix), o3.projectionMatrixInverse.copy(o3.projectionMatrix).invert(), o3.viewport.set(a3.x, a3.y, a3.width, a3.height), 0 === i3 && (I2.matrix.copy(o3.matrix), I2.matrix.decompose(I2.position, I2.quaternion, I2.scale)), true === n4 && I2.cameras.push(o3);
        }
        const r2 = a2.enabledFeatures;
        if (r2 && r2.includes("depth-sensing") && "gpu-optimized" == a2.depthUsage && _2) {
          f2 = i2.getBinding();
          const e3 = f2.getDepthInformation(t3[0]);
          e3 && e3.isValid && e3.texture && g2.init(e3, a2.renderState);
        }
        if (r2 && r2.includes("camera-access") && _2) {
          e2.state.unbindTexture(), f2 = i2.getBinding();
          for (let e3 = 0; e3 < t3.length; e3++) {
            const n5 = t3[e3].camera;
            if (n5) {
              let e4 = v2[n5];
              e4 || (e4 = new Sh(), v2[n5] = e4);
              const t4 = f2.getCameraImage(n5);
              e4.sourceTexture = t4;
            }
          }
        }
      }
      for (let e3 = 0; e3 < R2.length; e3++) {
        const t3 = b2[e3], i3 = R2[e3];
        null !== t3 && void 0 !== i3 && i3.update(t3, n3, d2 || s2);
      }
      k2 && k2(t2, n3), n3.detectedPlanes && i2.dispatchEvent({ type: "planesdetected", data: n3 }), h2 = null;
    }), this.setAnimationLoop = function(e3) {
      k2 = e3;
    }, this.dispose = function() {
    };
  }
};
var Aa2 = new Br();
var Ra2 = new vr();
function ba2(e2, t2) {
  function n2(e3, t3) {
    true === e3.matrixAutoUpdate && e3.updateMatrix(), t3.value.copy(e3.matrix);
  }
  function i2(e3, i3) {
    e3.opacity.value = i3.opacity, i3.color && e3.diffuse.value.copy(i3.color), i3.emissive && e3.emissive.value.copy(i3.emissive).multiplyScalar(i3.emissiveIntensity), i3.map && (e3.map.value = i3.map, n2(i3.map, e3.mapTransform)), i3.alphaMap && (e3.alphaMap.value = i3.alphaMap, n2(i3.alphaMap, e3.alphaMapTransform)), i3.bumpMap && (e3.bumpMap.value = i3.bumpMap, n2(i3.bumpMap, e3.bumpMapTransform), e3.bumpScale.value = i3.bumpScale, i3.side === d && (e3.bumpScale.value *= -1)), i3.normalMap && (e3.normalMap.value = i3.normalMap, n2(i3.normalMap, e3.normalMapTransform), e3.normalScale.value.copy(i3.normalScale), i3.side === d && e3.normalScale.value.negate()), i3.displacementMap && (e3.displacementMap.value = i3.displacementMap, n2(i3.displacementMap, e3.displacementMapTransform), e3.displacementScale.value = i3.displacementScale, e3.displacementBias.value = i3.displacementBias), i3.emissiveMap && (e3.emissiveMap.value = i3.emissiveMap, n2(i3.emissiveMap, e3.emissiveMapTransform)), i3.specularMap && (e3.specularMap.value = i3.specularMap, n2(i3.specularMap, e3.specularMapTransform)), i3.alphaTest > 0 && (e3.alphaTest.value = i3.alphaTest);
    const r2 = t2.get(i3), a2 = r2.envMap, o2 = r2.envMapRotation;
    a2 && (e3.envMap.value = a2, Aa2.copy(o2), Aa2.x *= -1, Aa2.y *= -1, Aa2.z *= -1, a2.isCubeTexture && false === a2.isRenderTargetTexture && (Aa2.y *= -1, Aa2.z *= -1), e3.envMapRotation.value.setFromMatrix4(Ra2.makeRotationFromEuler(Aa2)), e3.flipEnvMap.value = a2.isCubeTexture && false === a2.isRenderTargetTexture ? -1 : 1, e3.reflectivity.value = i3.reflectivity, e3.ior.value = i3.ior, e3.refractionRatio.value = i3.refractionRatio), i3.lightMap && (e3.lightMap.value = i3.lightMap, e3.lightMapIntensity.value = i3.lightMapIntensity, n2(i3.lightMap, e3.lightMapTransform)), i3.aoMap && (e3.aoMap.value = i3.aoMap, e3.aoMapIntensity.value = i3.aoMapIntensity, n2(i3.aoMap, e3.aoMapTransform));
  }
  return { refreshFogUniforms: function(t3, n3) {
    n3.color.getRGB(t3.fogColor.value, aa(e2)), n3.isFog ? (t3.fogNear.value = n3.near, t3.fogFar.value = n3.far) : n3.isFogExp2 && (t3.fogDensity.value = n3.density);
  }, refreshMaterialUniforms: function(e3, r2, a2, o2, s2) {
    r2.isMeshBasicMaterial || r2.isMeshLambertMaterial ? i2(e3, r2) : r2.isMeshToonMaterial ? (i2(e3, r2), (function(e4, t3) {
      t3.gradientMap && (e4.gradientMap.value = t3.gradientMap);
    })(e3, r2)) : r2.isMeshPhongMaterial ? (i2(e3, r2), (function(e4, t3) {
      e4.specular.value.copy(t3.specular), e4.shininess.value = Math.max(t3.shininess, 1e-4);
    })(e3, r2)) : r2.isMeshStandardMaterial ? (i2(e3, r2), (function(e4, t3) {
      e4.metalness.value = t3.metalness, t3.metalnessMap && (e4.metalnessMap.value = t3.metalnessMap, n2(t3.metalnessMap, e4.metalnessMapTransform));
      e4.roughness.value = t3.roughness, t3.roughnessMap && (e4.roughnessMap.value = t3.roughnessMap, n2(t3.roughnessMap, e4.roughnessMapTransform));
      t3.envMap && (e4.envMapIntensity.value = t3.envMapIntensity);
    })(e3, r2), r2.isMeshPhysicalMaterial && (function(e4, t3, i3) {
      e4.ior.value = t3.ior, t3.sheen > 0 && (e4.sheenColor.value.copy(t3.sheenColor).multiplyScalar(t3.sheen), e4.sheenRoughness.value = t3.sheenRoughness, t3.sheenColorMap && (e4.sheenColorMap.value = t3.sheenColorMap, n2(t3.sheenColorMap, e4.sheenColorMapTransform)), t3.sheenRoughnessMap && (e4.sheenRoughnessMap.value = t3.sheenRoughnessMap, n2(t3.sheenRoughnessMap, e4.sheenRoughnessMapTransform)));
      t3.clearcoat > 0 && (e4.clearcoat.value = t3.clearcoat, e4.clearcoatRoughness.value = t3.clearcoatRoughness, t3.clearcoatMap && (e4.clearcoatMap.value = t3.clearcoatMap, n2(t3.clearcoatMap, e4.clearcoatMapTransform)), t3.clearcoatRoughnessMap && (e4.clearcoatRoughnessMap.value = t3.clearcoatRoughnessMap, n2(t3.clearcoatRoughnessMap, e4.clearcoatRoughnessMapTransform)), t3.clearcoatNormalMap && (e4.clearcoatNormalMap.value = t3.clearcoatNormalMap, n2(t3.clearcoatNormalMap, e4.clearcoatNormalMapTransform), e4.clearcoatNormalScale.value.copy(t3.clearcoatNormalScale), t3.side === d && e4.clearcoatNormalScale.value.negate()));
      t3.dispersion > 0 && (e4.dispersion.value = t3.dispersion);
      t3.iridescence > 0 && (e4.iridescence.value = t3.iridescence, e4.iridescenceIOR.value = t3.iridescenceIOR, e4.iridescenceThicknessMinimum.value = t3.iridescenceThicknessRange[0], e4.iridescenceThicknessMaximum.value = t3.iridescenceThicknessRange[1], t3.iridescenceMap && (e4.iridescenceMap.value = t3.iridescenceMap, n2(t3.iridescenceMap, e4.iridescenceMapTransform)), t3.iridescenceThicknessMap && (e4.iridescenceThicknessMap.value = t3.iridescenceThicknessMap, n2(t3.iridescenceThicknessMap, e4.iridescenceThicknessMapTransform)));
      t3.transmission > 0 && (e4.transmission.value = t3.transmission, e4.transmissionSamplerMap.value = i3.texture, e4.transmissionSamplerSize.value.set(i3.width, i3.height), t3.transmissionMap && (e4.transmissionMap.value = t3.transmissionMap, n2(t3.transmissionMap, e4.transmissionMapTransform)), e4.thickness.value = t3.thickness, t3.thicknessMap && (e4.thicknessMap.value = t3.thicknessMap, n2(t3.thicknessMap, e4.thicknessMapTransform)), e4.attenuationDistance.value = t3.attenuationDistance, e4.attenuationColor.value.copy(t3.attenuationColor));
      t3.anisotropy > 0 && (e4.anisotropyVector.value.set(t3.anisotropy * Math.cos(t3.anisotropyRotation), t3.anisotropy * Math.sin(t3.anisotropyRotation)), t3.anisotropyMap && (e4.anisotropyMap.value = t3.anisotropyMap, n2(t3.anisotropyMap, e4.anisotropyMapTransform)));
      e4.specularIntensity.value = t3.specularIntensity, e4.specularColor.value.copy(t3.specularColor), t3.specularColorMap && (e4.specularColorMap.value = t3.specularColorMap, n2(t3.specularColorMap, e4.specularColorMapTransform));
      t3.specularIntensityMap && (e4.specularIntensityMap.value = t3.specularIntensityMap, n2(t3.specularIntensityMap, e4.specularIntensityMapTransform));
    })(e3, r2, s2)) : r2.isMeshMatcapMaterial ? (i2(e3, r2), (function(e4, t3) {
      t3.matcap && (e4.matcap.value = t3.matcap);
    })(e3, r2)) : r2.isMeshDepthMaterial ? i2(e3, r2) : r2.isMeshDistanceMaterial ? (i2(e3, r2), (function(e4, n3) {
      const i3 = t2.get(n3).light;
      e4.referencePosition.value.setFromMatrixPosition(i3.matrixWorld), e4.nearDistance.value = i3.shadow.camera.near, e4.farDistance.value = i3.shadow.camera.far;
    })(e3, r2)) : r2.isMeshNormalMaterial ? i2(e3, r2) : r2.isLineBasicMaterial ? ((function(e4, t3) {
      e4.diffuse.value.copy(t3.color), e4.opacity.value = t3.opacity, t3.map && (e4.map.value = t3.map, n2(t3.map, e4.mapTransform));
    })(e3, r2), r2.isLineDashedMaterial && (function(e4, t3) {
      e4.dashSize.value = t3.dashSize, e4.totalSize.value = t3.dashSize + t3.gapSize, e4.scale.value = t3.scale;
    })(e3, r2)) : r2.isPointsMaterial ? (function(e4, t3, i3, r3) {
      e4.diffuse.value.copy(t3.color), e4.opacity.value = t3.opacity, e4.size.value = t3.size * i3, e4.scale.value = 0.5 * r3, t3.map && (e4.map.value = t3.map, n2(t3.map, e4.uvTransform));
      t3.alphaMap && (e4.alphaMap.value = t3.alphaMap, n2(t3.alphaMap, e4.alphaMapTransform));
      t3.alphaTest > 0 && (e4.alphaTest.value = t3.alphaTest);
    })(e3, r2, a2, o2) : r2.isSpriteMaterial ? (function(e4, t3) {
      e4.diffuse.value.copy(t3.color), e4.opacity.value = t3.opacity, e4.rotation.value = t3.rotation, t3.map && (e4.map.value = t3.map, n2(t3.map, e4.mapTransform));
      t3.alphaMap && (e4.alphaMap.value = t3.alphaMap, n2(t3.alphaMap, e4.alphaMapTransform));
      t3.alphaTest > 0 && (e4.alphaTest.value = t3.alphaTest);
    })(e3, r2) : r2.isShadowMaterial ? (e3.color.value.copy(r2.color), e3.opacity.value = r2.opacity) : r2.isShaderMaterial && (r2.uniformsNeedUpdate = false);
  } };
}
function Ca(e2, t2, n2, i2) {
  let r2 = {}, a2 = {}, o2 = [];
  const s2 = e2.getParameter(e2.MAX_UNIFORM_BUFFER_BINDINGS);
  function l2(e3, t3, n3, i3) {
    const r3 = e3.value, a3 = t3 + "_" + n3;
    if (void 0 === i3[a3]) return i3[a3] = "number" == typeof r3 || "boolean" == typeof r3 ? r3 : r3.clone(), true;
    {
      const e4 = i3[a3];
      if ("number" == typeof r3 || "boolean" == typeof r3) {
        if (e4 !== r3) return i3[a3] = r3, true;
      } else if (false === e4.equals(r3)) return e4.copy(r3), true;
    }
    return false;
  }
  function c2(e3) {
    const t3 = { boundary: 0, storage: 0 };
    return "number" == typeof e3 || "boolean" == typeof e3 ? (t3.boundary = 4, t3.storage = 4) : e3.isVector2 ? (t3.boundary = 8, t3.storage = 8) : e3.isVector3 || e3.isColor ? (t3.boundary = 16, t3.storage = 12) : e3.isVector4 ? (t3.boundary = 16, t3.storage = 16) : e3.isMatrix3 ? (t3.boundary = 48, t3.storage = 48) : e3.isMatrix4 ? (t3.boundary = 64, t3.storage = 64) : e3.isTexture ? ss("WebGLRenderer: Texture samplers can not be part of an uniforms group.") : ss("WebGLRenderer: Unsupported uniform value type.", e3), t3;
  }
  function d2(t3) {
    const n3 = t3.target;
    n3.removeEventListener("dispose", d2);
    const i3 = o2.indexOf(n3.__bindingPointIndex);
    o2.splice(i3, 1), e2.deleteBuffer(r2[n3.id]), delete r2[n3.id], delete a2[n3.id];
  }
  return { bind: function(e3, t3) {
    const n3 = t3.program;
    i2.uniformBlockBinding(e3, n3);
  }, update: function(n3, u2) {
    let f2 = r2[n3.id];
    void 0 === f2 && (!(function(e3) {
      const t3 = e3.uniforms;
      let n4 = 0;
      const i3 = 16;
      for (let e4 = 0, r4 = t3.length; e4 < r4; e4++) {
        const r5 = Array.isArray(t3[e4]) ? t3[e4] : [t3[e4]];
        for (let e5 = 0, t4 = r5.length; e5 < t4; e5++) {
          const t5 = r5[e5], a3 = Array.isArray(t5.value) ? t5.value : [t5.value];
          for (let e6 = 0, r6 = a3.length; e6 < r6; e6++) {
            const r7 = c2(a3[e6]), o3 = n4 % i3, s3 = o3 % r7.boundary, l3 = o3 + s3;
            n4 += s3, 0 !== l3 && i3 - l3 < r7.storage && (n4 += i3 - l3), t5.__data = new Float32Array(r7.storage / Float32Array.BYTES_PER_ELEMENT), t5.__offset = n4, n4 += r7.storage;
          }
        }
      }
      const r3 = n4 % i3;
      r3 > 0 && (n4 += i3 - r3);
      e3.__size = n4, e3.__cache = {};
    })(n3), f2 = (function(t3) {
      const n4 = (function() {
        for (let e3 = 0; e3 < s2; e3++) if (-1 === o2.indexOf(e3)) return o2.push(e3), e3;
        return rs("WebGLRenderer: Maximum number of simultaneously usable uniforms groups reached."), 0;
      })();
      t3.__bindingPointIndex = n4;
      const i3 = e2.createBuffer(), r3 = t3.__size, a3 = t3.usage;
      return e2.bindBuffer(e2.UNIFORM_BUFFER, i3), e2.bufferData(e2.UNIFORM_BUFFER, r3, a3), e2.bindBuffer(e2.UNIFORM_BUFFER, null), e2.bindBufferBase(e2.UNIFORM_BUFFER, n4, i3), i3;
    })(n3), r2[n3.id] = f2, n3.addEventListener("dispose", d2));
    const p2 = u2.program;
    i2.updateUBOMapping(n3, p2);
    const m2 = t2.render.frame;
    a2[n3.id] !== m2 && (!(function(t3) {
      const n4 = r2[t3.id], i3 = t3.uniforms, a3 = t3.__cache;
      e2.bindBuffer(e2.UNIFORM_BUFFER, n4);
      for (let t4 = 0, n5 = i3.length; t4 < n5; t4++) {
        const n6 = Array.isArray(i3[t4]) ? i3[t4] : [i3[t4]];
        for (let i4 = 0, r3 = n6.length; i4 < r3; i4++) {
          const r4 = n6[i4];
          if (true === l2(r4, t4, i4, a3)) {
            const t5 = r4.__offset, n7 = Array.isArray(r4.value) ? r4.value : [r4.value];
            let i5 = 0;
            for (let a4 = 0; a4 < n7.length; a4++) {
              const o3 = n7[a4], s3 = c2(o3);
              "number" == typeof o3 || "boolean" == typeof o3 ? (r4.__data[0] = o3, e2.bufferSubData(e2.UNIFORM_BUFFER, t5 + i5, r4.__data)) : o3.isMatrix3 ? (r4.__data[0] = o3.elements[0], r4.__data[1] = o3.elements[1], r4.__data[2] = o3.elements[2], r4.__data[3] = 0, r4.__data[4] = o3.elements[3], r4.__data[5] = o3.elements[4], r4.__data[6] = o3.elements[5], r4.__data[7] = 0, r4.__data[8] = o3.elements[6], r4.__data[9] = o3.elements[7], r4.__data[10] = o3.elements[8], r4.__data[11] = 0) : (o3.toArray(r4.__data, i5), i5 += s3.storage / Float32Array.BYTES_PER_ELEMENT);
            }
            e2.bufferSubData(e2.UNIFORM_BUFFER, t5, r4.__data);
          }
        }
      }
      e2.bindBuffer(e2.UNIFORM_BUFFER, null);
    })(n3), a2[n3.id] = m2);
  }, dispose: function() {
    for (const t3 in r2) e2.deleteBuffer(r2[t3]);
    o2 = [], r2 = {}, a2 = {};
  } };
}
var Pa2 = new Uint16Array([12469, 15057, 12620, 14925, 13266, 14620, 13807, 14376, 14323, 13990, 14545, 13625, 14713, 13328, 14840, 12882, 14931, 12528, 14996, 12233, 15039, 11829, 15066, 11525, 15080, 11295, 15085, 10976, 15082, 10705, 15073, 10495, 13880, 14564, 13898, 14542, 13977, 14430, 14158, 14124, 14393, 13732, 14556, 13410, 14702, 12996, 14814, 12596, 14891, 12291, 14937, 11834, 14957, 11489, 14958, 11194, 14943, 10803, 14921, 10506, 14893, 10278, 14858, 9960, 14484, 14039, 14487, 14025, 14499, 13941, 14524, 13740, 14574, 13468, 14654, 13106, 14743, 12678, 14818, 12344, 14867, 11893, 14889, 11509, 14893, 11180, 14881, 10751, 14852, 10428, 14812, 10128, 14765, 9754, 14712, 9466, 14764, 13480, 14764, 13475, 14766, 13440, 14766, 13347, 14769, 13070, 14786, 12713, 14816, 12387, 14844, 11957, 14860, 11549, 14868, 11215, 14855, 10751, 14825, 10403, 14782, 10044, 14729, 9651, 14666, 9352, 14599, 9029, 14967, 12835, 14966, 12831, 14963, 12804, 14954, 12723, 14936, 12564, 14917, 12347, 14900, 11958, 14886, 11569, 14878, 11247, 14859, 10765, 14828, 10401, 14784, 10011, 14727, 9600, 14660, 9289, 14586, 8893, 14508, 8533, 15111, 12234, 15110, 12234, 15104, 12216, 15092, 12156, 15067, 12010, 15028, 11776, 14981, 11500, 14942, 11205, 14902, 10752, 14861, 10393, 14812, 9991, 14752, 9570, 14682, 9252, 14603, 8808, 14519, 8445, 14431, 8145, 15209, 11449, 15208, 11451, 15202, 11451, 15190, 11438, 15163, 11384, 15117, 11274, 15055, 10979, 14994, 10648, 14932, 10343, 14871, 9936, 14803, 9532, 14729, 9218, 14645, 8742, 14556, 8381, 14461, 8020, 14365, 7603, 15273, 10603, 15272, 10607, 15267, 10619, 15256, 10631, 15231, 10614, 15182, 10535, 15118, 10389, 15042, 10167, 14963, 9787, 14883, 9447, 14800, 9115, 14710, 8665, 14615, 8318, 14514, 7911, 14411, 7507, 14279, 7198, 15314, 9675, 15313, 9683, 15309, 9712, 15298, 9759, 15277, 9797, 15229, 9773, 15166, 9668, 15084, 9487, 14995, 9274, 14898, 8910, 14800, 8539, 14697, 8234, 14590, 7790, 14479, 7409, 14367, 7067, 14178, 6621, 15337, 8619, 15337, 8631, 15333, 8677, 15325, 8769, 15305, 8871, 15264, 8940, 15202, 8909, 15119, 8775, 15022, 8565, 14916, 8328, 14804, 8009, 14688, 7614, 14569, 7287, 14448, 6888, 14321, 6483, 14088, 6171, 15350, 7402, 15350, 7419, 15347, 7480, 15340, 7613, 15322, 7804, 15287, 7973, 15229, 8057, 15148, 8012, 15046, 7846, 14933, 7611, 14810, 7357, 14682, 7069, 14552, 6656, 14421, 6316, 14251, 5948, 14007, 5528, 15356, 5942, 15356, 5977, 15353, 6119, 15348, 6294, 15332, 6551, 15302, 6824, 15249, 7044, 15171, 7122, 15070, 7050, 14949, 6861, 14818, 6611, 14679, 6349, 14538, 6067, 14398, 5651, 14189, 5311, 13935, 4958, 15359, 4123, 15359, 4153, 15356, 4296, 15353, 4646, 15338, 5160, 15311, 5508, 15263, 5829, 15188, 6042, 15088, 6094, 14966, 6001, 14826, 5796, 14678, 5543, 14527, 5287, 14377, 4985, 14133, 4586, 13869, 4257, 15360, 1563, 15360, 1642, 15358, 2076, 15354, 2636, 15341, 3350, 15317, 4019, 15273, 4429, 15203, 4732, 15105, 4911, 14981, 4932, 14836, 4818, 14679, 4621, 14517, 4386, 14359, 4156, 14083, 3795, 13808, 3437, 15360, 122, 15360, 137, 15358, 285, 15355, 636, 15344, 1274, 15322, 2177, 15281, 2765, 15215, 3223, 15120, 3451, 14995, 3569, 14846, 3567, 14681, 3466, 14511, 3305, 14344, 3121, 14037, 2800, 13753, 2467, 15360, 0, 15360, 1, 15359, 21, 15355, 89, 15346, 253, 15325, 479, 15287, 796, 15225, 1148, 15133, 1492, 15008, 1749, 14856, 1882, 14685, 1886, 14506, 1783, 14324, 1608, 13996, 1398, 13702, 1183]);
var La2 = null;
var Ua = class {
  constructor(e2 = {}) {
    const { canvas: t2 = $i(), context: i2 = null, depth: a2 = true, stencil: o2 = false, alpha: s2 = false, antialias: l2 = false, premultipliedAlpha: d2 = true, preserveDrawingBuffer: u2 = false, powerPreference: m2 = "default", failIfMajorPerformanceCaveat: h2 = false, reversedDepthBuffer: g2 = false, outputBufferType: v2 = Tt } = e2;
    let M2;
    if (this.isWebGLRenderer = true, null !== i2) {
      if ("undefined" != typeof WebGLRenderingContext && i2 instanceof WebGLRenderingContext) throw new Error("THREE.WebGLRenderer: WebGL 1 is not supported since r163.");
      M2 = i2.getContextAttributes().alpha;
    } else M2 = s2;
    const x2 = v2, A2 = /* @__PURE__ */ new Set([Ht, Yt, Jt]), R2 = /* @__PURE__ */ new Set([Tt, kt, It, Vt, Rt, Nt]), b2 = new Uint32Array(4), C2 = new Int32Array(4);
    let P2 = null, L2 = null;
    const U2 = [], D2 = [];
    let w2 = null;
    this.domElement = t2, this.debug = { checkShaderErrors: true, onShaderError: null }, this.autoClear = true, this.autoClearColor = true, this.autoClearDepth = true, this.autoClearStencil = true, this.sortObjects = true, this.clippingPlanes = [], this.localClippingEnabled = false, this.toneMapping = $, this.toneMappingExposure = 1, this.transmissionResolutionScale = 1;
    const N2 = this;
    let F2 = false;
    this._outputColorSpace = Ke;
    let B2 = 0, W2 = 0, k2 = null, z2 = -1, Y2 = null;
    const K2 = new js(), q2 = new js();
    let j2 = null;
    const Z2 = new pn(0);
    let $2 = 0, Q2 = t2.width, J2 = t2.height, ee2 = 1, te2 = null, ne2 = null;
    const ie2 = new js(0, 0, Q2, J2), re2 = new js(0, 0, Q2, J2);
    let ae2 = false;
    const oe2 = new _o();
    let se2 = false, le2 = false;
    const ce2 = new vr(), de2 = new ws(), ue2 = new js(), fe2 = { background: null, fog: null, environment: null, overrideMaterial: null, isScene: true };
    let pe2 = false;
    function me2() {
      return null === k2 ? ee2 : 1;
    }
    let he2, ge2, ve2, Ee2, Se2, xe2, Ae2, Re2, be2, Ce2, Pe2, Ue2, De2, we2, Ie2, Ne2, ye2, Fe2, Oe2, Be2, Ge2, He2, Ve2, We2, ke2 = i2;
    function ze2(e3, n2) {
      return t2.getContext(e3, n2);
    }
    try {
      const e3 = { alpha: true, depth: a2, stencil: o2, antialias: l2, premultipliedAlpha: d2, preserveDrawingBuffer: u2, powerPreference: m2, failIfMajorPerformanceCaveat: h2 };
      if ("setAttribute" in t2 && t2.setAttribute("data-engine", `three.js r${t}`), t2.addEventListener("webglcontextlost", Ke2, false), t2.addEventListener("webglcontextrestored", qe2, false), t2.addEventListener("webglcontextcreationerror", je2, false), null === ke2) {
        const t3 = "webgl2";
        if (ke2 = ze2(t3, e3), null === ke2) throw ze2(t3) ? new Error("Error creating WebGL context with your selected attributes.") : new Error("Error creating WebGL context.");
      }
    } catch (e3) {
      throw rs("WebGLRenderer: " + e3.message), e3;
    }
    function Xe2() {
      he2 = new pi2(ke2), he2.init(), He2 = new Ta2(ke2, he2), ge2 = new qn2(ke2, he2, e2, He2), ve2 = new Ea2(ke2, he2), ge2.reversedDepthBuffer && g2 && ve2.buffers.depth.setReversed(true), Ee2 = new _i2(ke2), Se2 = new ta2(), xe2 = new Sa2(ke2, he2, ve2, Se2, ge2, He2, Ee2), Ae2 = new Zn2(N2), Re2 = new fi2(N2), be2 = new Bn2(ke2), Ve2 = new Yn2(ke2, be2), Ce2 = new mi2(ke2, be2, Ee2, Ve2), Pe2 = new vi2(ke2, Ce2, be2, Ee2), Oe2 = new gi2(ke2, ge2, xe2), Ne2 = new jn2(Se2), Ue2 = new ea2(N2, Ae2, Re2, he2, ge2, Ve2, Ne2), De2 = new ba2(N2, Se2), we2 = new aa2(), Ie2 = new ua2(he2), Fe2 = new Xn2(N2, Ae2, Re2, ve2, Pe2, M2, d2), ye2 = new ga2(N2, Pe2, ge2), We2 = new Ca(ke2, Ee2, ge2, ve2), Be2 = new Kn2(ke2, he2, Ee2), Ge2 = new hi2(ke2, he2, Ee2), Ee2.programs = Ue2.programs, N2.capabilities = ge2, N2.extensions = he2, N2.properties = Se2, N2.renderLists = we2, N2.shadowMap = ye2, N2.state = ve2, N2.info = Ee2;
    }
    Xe2(), x2 !== Tt && (w2 = new Si2(x2, t2.width, t2.height, a2, o2));
    const Ye2 = new xa2(N2, ke2);
    function Ke2(e3) {
      e3.preventDefault(), is("WebGLRenderer: Context Lost."), F2 = true;
    }
    function qe2() {
      is("WebGLRenderer: Context Restored."), F2 = false;
      const e3 = Ee2.autoReset, t3 = ye2.enabled, n2 = ye2.autoUpdate, i3 = ye2.needsUpdate, r2 = ye2.type;
      Xe2(), Ee2.autoReset = e3, ye2.enabled = t3, ye2.autoUpdate = n2, ye2.needsUpdate = i3, ye2.type = r2;
    }
    function je2(e3) {
      rs("WebGLRenderer: A WebGL context could not be created. Reason: ", e3.statusMessage);
    }
    function Ze2(e3) {
      const t3 = e3.target;
      t3.removeEventListener("dispose", Ze2), (function(e4) {
        (function(e5) {
          const t4 = Se2.get(e5).programs;
          void 0 !== t4 && (t4.forEach(function(e6) {
            Ue2.releaseProgram(e6);
          }), e5.isShaderMaterial && Ue2.releaseShaderCache(e5));
        })(e4), Se2.remove(e4);
      })(t3);
    }
    function $e2(e3, t3, n2) {
      true === e3.transparent && e3.side === p && false === e3.forceSinglePass ? (e3.side = d, e3.needsUpdate = true, st2(e3, t3, n2), e3.side = u, e3.needsUpdate = true, st2(e3, t3, n2), e3.side = p) : st2(e3, t3, n2);
    }
    this.xr = Ye2, this.getContext = function() {
      return ke2;
    }, this.getContextAttributes = function() {
      return ke2.getContextAttributes();
    }, this.forceContextLoss = function() {
      const e3 = he2.get("WEBGL_lose_context");
      e3 && e3.loseContext();
    }, this.forceContextRestore = function() {
      const e3 = he2.get("WEBGL_lose_context");
      e3 && e3.restoreContext();
    }, this.getPixelRatio = function() {
      return ee2;
    }, this.setPixelRatio = function(e3) {
      void 0 !== e3 && (ee2 = e3, this.setSize(Q2, J2, false));
    }, this.getSize = function(e3) {
      return e3.set(Q2, J2);
    }, this.setSize = function(e3, n2, i3 = true) {
      Ye2.isPresenting ? ss("WebGLRenderer: Can't change size while VR device is presenting.") : (Q2 = e3, J2 = n2, t2.width = Math.floor(e3 * ee2), t2.height = Math.floor(n2 * ee2), true === i3 && (t2.style.width = e3 + "px", t2.style.height = n2 + "px"), null !== w2 && w2.setSize(t2.width, t2.height), this.setViewport(0, 0, e3, n2));
    }, this.getDrawingBufferSize = function(e3) {
      return e3.set(Q2 * ee2, J2 * ee2).floor();
    }, this.setDrawingBufferSize = function(e3, n2, i3) {
      Q2 = e3, J2 = n2, ee2 = i3, t2.width = Math.floor(e3 * i3), t2.height = Math.floor(n2 * i3), this.setViewport(0, 0, e3, n2);
    }, this.setEffects = function(e3) {
      if (x2 !== Tt) {
        if (e3) {
          for (let t3 = 0; t3 < e3.length; t3++) if (true === e3[t3].isOutputPass) {
            console.warn("THREE.WebGLRenderer: OutputPass is not needed in setEffects(). Tone mapping and color space conversion are applied automatically.");
            break;
          }
        }
        w2.setEffects(e3 || []);
      } else console.error("THREE.WebGLRenderer: setEffects() requires outputBufferType set to HalfFloatType or FloatType.");
    }, this.getCurrentViewport = function(e3) {
      return e3.copy(K2);
    }, this.getViewport = function(e3) {
      return e3.copy(ie2);
    }, this.setViewport = function(e3, t3, n2, i3) {
      e3.isVector4 ? ie2.set(e3.x, e3.y, e3.z, e3.w) : ie2.set(e3, t3, n2, i3), ve2.viewport(K2.copy(ie2).multiplyScalar(ee2).round());
    }, this.getScissor = function(e3) {
      return e3.copy(re2);
    }, this.setScissor = function(e3, t3, n2, i3) {
      e3.isVector4 ? re2.set(e3.x, e3.y, e3.z, e3.w) : re2.set(e3, t3, n2, i3), ve2.scissor(q2.copy(re2).multiplyScalar(ee2).round());
    }, this.getScissorTest = function() {
      return ae2;
    }, this.setScissorTest = function(e3) {
      ve2.setScissorTest(ae2 = e3);
    }, this.setOpaqueSort = function(e3) {
      te2 = e3;
    }, this.setTransparentSort = function(e3) {
      ne2 = e3;
    }, this.getClearColor = function(e3) {
      return e3.copy(Fe2.getClearColor());
    }, this.setClearColor = function() {
      Fe2.setClearColor(...arguments);
    }, this.getClearAlpha = function() {
      return Fe2.getClearAlpha();
    }, this.setClearAlpha = function() {
      Fe2.setClearAlpha(...arguments);
    }, this.clear = function(e3 = true, t3 = true, n2 = true) {
      let i3 = 0;
      if (e3) {
        let e4 = false;
        if (null !== k2) {
          const t4 = k2.texture.format;
          e4 = A2.has(t4);
        }
        if (e4) {
          const e5 = k2.texture.type, t4 = R2.has(e5), n3 = Fe2.getClearColor(), i4 = Fe2.getClearAlpha(), r2 = n3.r, a3 = n3.g, o3 = n3.b;
          t4 ? (b2[0] = r2, b2[1] = a3, b2[2] = o3, b2[3] = i4, ke2.clearBufferuiv(ke2.COLOR, 0, b2)) : (C2[0] = r2, C2[1] = a3, C2[2] = o3, C2[3] = i4, ke2.clearBufferiv(ke2.COLOR, 0, C2));
        } else i3 |= ke2.COLOR_BUFFER_BIT;
      }
      t3 && (i3 |= ke2.DEPTH_BUFFER_BIT), n2 && (i3 |= ke2.STENCIL_BUFFER_BIT, this.state.buffers.stencil.setMask(4294967295)), ke2.clear(i3);
    }, this.clearColor = function() {
      this.clear(true, false, false);
    }, this.clearDepth = function() {
      this.clear(false, true, false);
    }, this.clearStencil = function() {
      this.clear(false, false, true);
    }, this.dispose = function() {
      t2.removeEventListener("webglcontextlost", Ke2, false), t2.removeEventListener("webglcontextrestored", qe2, false), t2.removeEventListener("webglcontextcreationerror", je2, false), Fe2.dispose(), we2.dispose(), Ie2.dispose(), Se2.dispose(), Ae2.dispose(), Re2.dispose(), Pe2.dispose(), Ve2.dispose(), We2.dispose(), Ue2.dispose(), Ye2.dispose(), Ye2.removeEventListener("sessionstart", Je2), Ye2.removeEventListener("sessionend", et2), tt2.stop();
    }, this.renderBufferDirect = function(e3, t3, n2, i3, r2, a3) {
      null === t3 && (t3 = fe2);
      const o3 = r2.isMesh && r2.matrixWorld.determinant() < 0, s3 = (function(e4, t4, n3, i4, r3) {
        true !== t4.isScene && (t4 = fe2);
        xe2.resetTextureUnits();
        const a4 = t4.fog, o4 = i4.isMeshStandardMaterial ? t4.environment : null, s4 = null === k2 ? N2.outputColorSpace : true === k2.isXRRenderTarget ? k2.texture.colorSpace : ti, l4 = (i4.isMeshStandardMaterial ? Re2 : Ae2).get(i4.envMap || o4), c3 = true === i4.vertexColors && !!n3.attributes.color && 4 === n3.attributes.color.itemSize, d4 = !!n3.attributes.tangent && (!!i4.normalMap || i4.anisotropy > 0), u4 = !!n3.morphAttributes.position, f3 = !!n3.morphAttributes.normal, p3 = !!n3.morphAttributes.color;
        let m4 = $;
        i4.toneMapped && (null !== k2 && true !== k2.isXRRenderTarget || (m4 = N2.toneMapping));
        const h4 = n3.morphAttributes.position || n3.morphAttributes.normal || n3.morphAttributes.color, _3 = void 0 !== h4 ? h4.length : 0, g3 = Se2.get(i4), v3 = L2.state.lights;
        if (true === se2 && (true === le2 || e4 !== Y2)) {
          const t5 = e4 === Y2 && i4.id === z2;
          Ne2.setState(i4, e4, t5);
        }
        let E2 = false;
        i4.version === g3.__version ? g3.needsLights && g3.lightsStateVersion !== v3.state.version || g3.outputColorSpace !== s4 || r3.isBatchedMesh && false === g3.batching ? E2 = true : r3.isBatchedMesh || true !== g3.batching ? r3.isBatchedMesh && true === g3.batchingColor && null === r3.colorTexture || r3.isBatchedMesh && false === g3.batchingColor && null !== r3.colorTexture || r3.isInstancedMesh && false === g3.instancing ? E2 = true : r3.isInstancedMesh || true !== g3.instancing ? r3.isSkinnedMesh && false === g3.skinning ? E2 = true : r3.isSkinnedMesh || true !== g3.skinning ? r3.isInstancedMesh && true === g3.instancingColor && null === r3.instanceColor || r3.isInstancedMesh && false === g3.instancingColor && null !== r3.instanceColor || r3.isInstancedMesh && true === g3.instancingMorph && null === r3.morphTexture || r3.isInstancedMesh && false === g3.instancingMorph && null !== r3.morphTexture || g3.envMap !== l4 || true === i4.fog && g3.fog !== a4 ? E2 = true : void 0 === g3.numClippingPlanes || g3.numClippingPlanes === Ne2.numPlanes && g3.numIntersection === Ne2.numIntersection ? (g3.vertexAlphas !== c3 || g3.vertexTangents !== d4 || g3.morphTargets !== u4 || g3.morphNormals !== f3 || g3.morphColors !== p3 || g3.toneMapping !== m4 || g3.morphTargetsCount !== _3) && (E2 = true) : E2 = true : E2 = true : E2 = true : E2 = true : (E2 = true, g3.__version = i4.version);
        let T2 = g3.currentProgram;
        true === E2 && (T2 = st2(i4, t4, r3));
        let M3 = false, x3 = false, A3 = false;
        const R3 = T2.getUniforms(), b3 = g3.uniforms;
        ve2.useProgram(T2.program) && (M3 = true, x3 = true, A3 = true);
        i4.id !== z2 && (z2 = i4.id, x3 = true);
        if (M3 || Y2 !== e4) {
          ve2.buffers.depth.getReversed() && true !== e4.reversedDepth && (e4._reversedDepth = true, e4.updateProjectionMatrix()), R3.setValue(ke2, "projectionMatrix", e4.projectionMatrix), R3.setValue(ke2, "viewMatrix", e4.matrixWorldInverse);
          const t5 = R3.map.cameraPosition;
          void 0 !== t5 && t5.setValue(ke2, de2.setFromMatrixPosition(e4.matrixWorld)), ge2.logarithmicDepthBuffer && R3.setValue(ke2, "logDepthBufFC", 2 / (Math.log(e4.far + 1) / Math.LN2)), (i4.isMeshPhongMaterial || i4.isMeshToonMaterial || i4.isMeshLambertMaterial || i4.isMeshBasicMaterial || i4.isMeshStandardMaterial || i4.isShaderMaterial) && R3.setValue(ke2, "isOrthographic", true === e4.isOrthographicCamera), Y2 !== e4 && (Y2 = e4, x3 = true, A3 = true);
        }
        g3.needsLights && (v3.state.directionalShadowMap.length > 0 && R3.setValue(ke2, "directionalShadowMap", v3.state.directionalShadowMap, xe2), v3.state.spotShadowMap.length > 0 && R3.setValue(ke2, "spotShadowMap", v3.state.spotShadowMap, xe2), v3.state.pointShadowMap.length > 0 && R3.setValue(ke2, "pointShadowMap", v3.state.pointShadowMap, xe2));
        if (r3.isSkinnedMesh) {
          R3.setOptional(ke2, r3, "bindMatrix"), R3.setOptional(ke2, r3, "bindMatrixInverse");
          const e5 = r3.skeleton;
          e5 && (null === e5.boneTexture && e5.computeBoneTexture(), R3.setValue(ke2, "boneTexture", e5.boneTexture, xe2));
        }
        r3.isBatchedMesh && (R3.setOptional(ke2, r3, "batchingTexture"), R3.setValue(ke2, "batchingTexture", r3._matricesTexture, xe2), R3.setOptional(ke2, r3, "batchingIdTexture"), R3.setValue(ke2, "batchingIdTexture", r3._indirectTexture, xe2), R3.setOptional(ke2, r3, "batchingColorTexture"), null !== r3._colorsTexture && R3.setValue(ke2, "batchingColorTexture", r3._colorsTexture, xe2));
        const C3 = n3.morphAttributes;
        void 0 === C3.position && void 0 === C3.normal && void 0 === C3.color || Oe2.update(r3, n3, T2);
        (x3 || g3.receiveShadow !== r3.receiveShadow) && (g3.receiveShadow = r3.receiveShadow, R3.setValue(ke2, "receiveShadow", r3.receiveShadow));
        i4.isMeshGouraudMaterial && null !== i4.envMap && (b3.envMap.value = l4, b3.flipEnvMap.value = l4.isCubeTexture && false === l4.isRenderTargetTexture ? -1 : 1);
        i4.isMeshStandardMaterial && null === i4.envMap && null !== t4.environment && (b3.envMapIntensity.value = t4.environmentIntensity);
        void 0 !== b3.dfgLUT && (b3.dfgLUT.value = (null === La2 && (La2 = new so(Pa2, 16, 16, Xt, Pt), La2.name = "DFG_LUT", La2.minFilter = wt, La2.magFilter = wt, La2.wrapS = mt, La2.wrapT = mt, La2.generateMipmaps = false, La2.needsUpdate = true), La2));
        x3 && (R3.setValue(ke2, "toneMappingExposure", N2.toneMappingExposure), g3.needsLights && (U3 = A3, (P3 = b3).ambientLightColor.needsUpdate = U3, P3.lightProbe.needsUpdate = U3, P3.directionalLights.needsUpdate = U3, P3.directionalLightShadows.needsUpdate = U3, P3.pointLights.needsUpdate = U3, P3.pointLightShadows.needsUpdate = U3, P3.spotLights.needsUpdate = U3, P3.spotLightShadows.needsUpdate = U3, P3.rectAreaLights.needsUpdate = U3, P3.hemisphereLights.needsUpdate = U3), a4 && true === i4.fog && De2.refreshFogUniforms(b3, a4), De2.refreshMaterialUniforms(b3, i4, ee2, J2, L2.state.transmissionRenderTarget[e4.id]), Rr2.upload(ke2, lt2(g3), b3, xe2));
        var P3, U3;
        i4.isShaderMaterial && true === i4.uniformsNeedUpdate && (Rr2.upload(ke2, lt2(g3), b3, xe2), i4.uniformsNeedUpdate = false);
        i4.isSpriteMaterial && R3.setValue(ke2, "center", r3.center);
        if (R3.setValue(ke2, "modelViewMatrix", r3.modelViewMatrix), R3.setValue(ke2, "normalMatrix", r3.normalMatrix), R3.setValue(ke2, "modelMatrix", r3.matrixWorld), i4.isShaderMaterial || i4.isRawShaderMaterial) {
          const e5 = i4.uniformsGroups;
          for (let t5 = 0, n4 = e5.length; t5 < n4; t5++) {
            const n5 = e5[t5];
            We2.update(n5, T2), We2.bind(n5, T2);
          }
        }
        return T2;
      })(e3, t3, n2, i3, r2);
      ve2.setMaterial(i3, o3);
      let l3 = n2.index, c2 = 1;
      if (true === i3.wireframe) {
        if (l3 = Ce2.getWireframeAttribute(n2), void 0 === l3) return;
        c2 = 2;
      }
      const d3 = n2.drawRange, u3 = n2.attributes.position;
      let f2 = d3.start * c2, p2 = (d3.start + d3.count) * c2;
      null !== a3 && (f2 = Math.max(f2, a3.start * c2), p2 = Math.min(p2, (a3.start + a3.count) * c2)), null !== l3 ? (f2 = Math.max(f2, 0), p2 = Math.min(p2, l3.count)) : null != u3 && (f2 = Math.max(f2, 0), p2 = Math.min(p2, u3.count));
      const m3 = p2 - f2;
      if (m3 < 0 || m3 === 1 / 0) return;
      let h3;
      Ve2.setup(r2, i3, s3, n2, l3);
      let _2 = Be2;
      if (null !== l3 && (h3 = be2.get(l3), _2 = Ge2, _2.setIndex(h3)), r2.isMesh) true === i3.wireframe ? (ve2.setLineWidth(i3.wireframeLinewidth * me2()), _2.setMode(ke2.LINES)) : _2.setMode(ke2.TRIANGLES);
      else if (r2.isLine) {
        let e4 = i3.linewidth;
        void 0 === e4 && (e4 = 1), ve2.setLineWidth(e4 * me2()), r2.isLineSegments ? _2.setMode(ke2.LINES) : r2.isLineLoop ? _2.setMode(ke2.LINE_LOOP) : _2.setMode(ke2.LINE_STRIP);
      } else r2.isPoints ? _2.setMode(ke2.POINTS) : r2.isSprite && _2.setMode(ke2.TRIANGLES);
      if (r2.isBatchedMesh) if (null !== r2._multiDrawInstances) ns("WebGLRenderer: renderMultiDrawInstances has been deprecated and will be removed in r184. Append to renderMultiDraw arguments and use indirection."), _2.renderMultiDrawInstances(r2._multiDrawStarts, r2._multiDrawCounts, r2._multiDrawCount, r2._multiDrawInstances);
      else if (he2.get("WEBGL_multi_draw")) _2.renderMultiDraw(r2._multiDrawStarts, r2._multiDrawCounts, r2._multiDrawCount);
      else {
        const e4 = r2._multiDrawStarts, t4 = r2._multiDrawCounts, n3 = r2._multiDrawCount, a4 = l3 ? be2.get(l3).bytesPerElement : 1, o4 = Se2.get(i3).currentProgram.getUniforms();
        for (let i4 = 0; i4 < n3; i4++) o4.setValue(ke2, "_gl_DrawID", i4), _2.render(e4[i4] / a4, t4[i4]);
      }
      else if (r2.isInstancedMesh) _2.renderInstances(f2, m3, r2.count);
      else if (n2.isInstancedBufferGeometry) {
        const e4 = void 0 !== n2._maxInstanceCount ? n2._maxInstanceCount : 1 / 0, t4 = Math.min(n2.instanceCount, e4);
        _2.renderInstances(f2, m3, t4);
      } else _2.render(f2, m3);
    }, this.compile = function(e3, t3, n2 = null) {
      null === n2 && (n2 = e3), L2 = Ie2.get(n2), L2.init(t3), D2.push(L2), n2.traverseVisible(function(e4) {
        e4.isLight && e4.layers.test(t3.layers) && (L2.pushLight(e4), e4.castShadow && L2.pushShadow(e4));
      }), e3 !== n2 && e3.traverseVisible(function(e4) {
        e4.isLight && e4.layers.test(t3.layers) && (L2.pushLight(e4), e4.castShadow && L2.pushShadow(e4));
      }), L2.setupLights();
      const i3 = /* @__PURE__ */ new Set();
      return e3.traverse(function(e4) {
        if (!(e4.isMesh || e4.isPoints || e4.isLine || e4.isSprite)) return;
        const t4 = e4.material;
        if (t4) if (Array.isArray(t4)) for (let r2 = 0; r2 < t4.length; r2++) {
          const a3 = t4[r2];
          $e2(a3, n2, e4), i3.add(a3);
        }
        else $e2(t4, n2, e4), i3.add(t4);
      }), L2 = D2.pop(), i3;
    }, this.compileAsync = function(e3, t3, n2 = null) {
      const i3 = this.compile(e3, t3, n2);
      return new Promise((t4) => {
        function n3() {
          i3.forEach(function(e4) {
            Se2.get(e4).currentProgram.isReady() && i3.delete(e4);
          }), 0 !== i3.size ? setTimeout(n3, 10) : t4(e3);
        }
        null !== he2.get("KHR_parallel_shader_compile") ? n3() : setTimeout(n3, 10);
      });
    };
    let Qe2 = null;
    function Je2() {
      tt2.stop();
    }
    function et2() {
      tt2.start();
    }
    const tt2 = new On2();
    function nt2(e3, t3, n2, i3) {
      if (false === e3.visible) return;
      if (e3.layers.test(t3.layers)) {
        if (e3.isGroup) n2 = e3.renderOrder;
        else if (e3.isLOD) true === e3.autoUpdate && e3.update(t3);
        else if (e3.isLight) L2.pushLight(e3), e3.castShadow && L2.pushShadow(e3);
        else if (e3.isSprite) {
          if (!e3.frustumCulled || oe2.intersectsSprite(e3)) {
            i3 && ue2.setFromMatrixPosition(e3.matrixWorld).applyMatrix4(ce2);
            const t4 = Pe2.update(e3), r3 = e3.material;
            r3.visible && P2.push(e3, t4, r3, n2, ue2.z, null);
          }
        } else if ((e3.isMesh || e3.isLine || e3.isPoints) && (!e3.frustumCulled || oe2.intersectsObject(e3))) {
          const t4 = Pe2.update(e3), r3 = e3.material;
          if (i3 && (void 0 !== e3.boundingSphere ? (null === e3.boundingSphere && e3.computeBoundingSphere(), ue2.copy(e3.boundingSphere.center)) : (null === t4.boundingSphere && t4.computeBoundingSphere(), ue2.copy(t4.boundingSphere.center)), ue2.applyMatrix4(e3.matrixWorld).applyMatrix4(ce2)), Array.isArray(r3)) {
            const i4 = t4.groups;
            for (let a3 = 0, o3 = i4.length; a3 < o3; a3++) {
              const o4 = i4[a3], s3 = r3[o4.materialIndex];
              s3 && s3.visible && P2.push(e3, t4, s3, n2, ue2.z, o4);
            }
          } else r3.visible && P2.push(e3, t4, r3, n2, ue2.z, null);
        }
      }
      const r2 = e3.children;
      for (let e4 = 0, a3 = r2.length; e4 < a3; e4++) nt2(r2[e4], t3, n2, i3);
    }
    function it2(e3, t3, n2, i3) {
      const { opaque: r2, transmissive: a3, transparent: o3 } = e3;
      L2.setupLightsView(n2), true === se2 && Ne2.setGlobalState(N2.clippingPlanes, n2), i3 && ve2.viewport(K2.copy(i3)), r2.length > 0 && at2(r2, t3, n2), a3.length > 0 && at2(a3, t3, n2), o3.length > 0 && at2(o3, t3, n2), ve2.buffers.depth.setTest(true), ve2.buffers.depth.setMask(true), ve2.buffers.color.setMask(true), ve2.setPolygonOffset(false);
    }
    function rt2(e3, t3, n2, i3) {
      if (null !== (true === n2.isScene ? n2.overrideMaterial : null)) return;
      if (void 0 === L2.state.transmissionRenderTarget[i3.id]) {
        const e4 = he2.has("EXT_color_buffer_half_float") || he2.has("EXT_color_buffer_float");
        L2.state.transmissionRenderTarget[i3.id] = new Us(1, 1, { generateMipmaps: true, type: e4 ? Pt : Tt, minFilter: _t, samples: ge2.samples, stencilBuffer: o2, resolveDepthBuffer: false, resolveStencilBuffer: false, colorSpace: Is.workingColorSpace });
      }
      const r2 = L2.state.transmissionRenderTarget[i3.id], a3 = i3.viewport || K2;
      r2.setSize(a3.z * N2.transmissionResolutionScale, a3.w * N2.transmissionResolutionScale);
      const s3 = N2.getRenderTarget(), l3 = N2.getActiveCubeFace(), d3 = N2.getActiveMipmapLevel();
      N2.setRenderTarget(r2), N2.getClearColor(Z2), $2 = N2.getClearAlpha(), $2 < 1 && N2.setClearColor(16777215, 0.5), N2.clear(), pe2 && Fe2.render(n2);
      const u3 = N2.toneMapping;
      N2.toneMapping = $;
      const f2 = i3.viewport;
      if (void 0 !== i3.viewport && (i3.viewport = void 0), L2.setupLightsView(i3), true === se2 && Ne2.setGlobalState(N2.clippingPlanes, i3), at2(e3, n2, i3), xe2.updateMultisampleRenderTarget(r2), xe2.updateRenderTargetMipmap(r2), false === he2.has("WEBGL_multisampled_render_to_texture")) {
        let e4 = false;
        for (let r3 = 0, a4 = t3.length; r3 < a4; r3++) {
          const a5 = t3[r3], { object: o3, geometry: s4, material: l4, group: d4 } = a5;
          if (l4.side === p && o3.layers.test(i3.layers)) {
            const t4 = l4.side;
            l4.side = d, l4.needsUpdate = true, ot2(o3, n2, i3, s4, l4, d4), l4.side = t4, l4.needsUpdate = true, e4 = true;
          }
        }
        true === e4 && (xe2.updateMultisampleRenderTarget(r2), xe2.updateRenderTargetMipmap(r2));
      }
      N2.setRenderTarget(s3, l3, d3), N2.setClearColor(Z2, $2), void 0 !== f2 && (i3.viewport = f2), N2.toneMapping = u3;
    }
    function at2(e3, t3, n2) {
      const i3 = true === t3.isScene ? t3.overrideMaterial : null;
      for (let r2 = 0, a3 = e3.length; r2 < a3; r2++) {
        const a4 = e3[r2], { object: o3, geometry: s3, group: l3 } = a4;
        let c2 = a4.material;
        true === c2.allowOverride && null !== i3 && (c2 = i3), o3.layers.test(n2.layers) && ot2(o3, t3, n2, s3, c2, l3);
      }
    }
    function ot2(e3, t3, n2, i3, r2, a3) {
      e3.onBeforeRender(N2, t3, n2, i3, r2, a3), e3.modelViewMatrix.multiplyMatrices(n2.matrixWorldInverse, e3.matrixWorld), e3.normalMatrix.getNormalMatrix(e3.modelViewMatrix), r2.onBeforeRender(N2, t3, n2, i3, e3, a3), true === r2.transparent && r2.side === p && false === r2.forceSinglePass ? (r2.side = d, r2.needsUpdate = true, N2.renderBufferDirect(n2, t3, i3, r2, e3, a3), r2.side = u, r2.needsUpdate = true, N2.renderBufferDirect(n2, t3, i3, r2, e3, a3), r2.side = p) : N2.renderBufferDirect(n2, t3, i3, r2, e3, a3), e3.onAfterRender(N2, t3, n2, i3, r2, a3);
    }
    function st2(e3, t3, n2) {
      true !== t3.isScene && (t3 = fe2);
      const i3 = Se2.get(e3), r2 = L2.state.lights, a3 = L2.state.shadowsArray, o3 = r2.state.version, s3 = Ue2.getParameters(e3, r2.state, a3, t3, n2), l3 = Ue2.getProgramCacheKey(s3);
      let c2 = i3.programs;
      i3.environment = e3.isMeshStandardMaterial ? t3.environment : null, i3.fog = t3.fog, i3.envMap = (e3.isMeshStandardMaterial ? Re2 : Ae2).get(e3.envMap || i3.environment), i3.envMapRotation = null !== i3.environment && null === e3.envMap ? t3.environmentRotation : e3.envMapRotation, void 0 === c2 && (e3.addEventListener("dispose", Ze2), c2 = /* @__PURE__ */ new Map(), i3.programs = c2);
      let d3 = c2.get(l3);
      if (void 0 !== d3) {
        if (i3.currentProgram === d3 && i3.lightsStateVersion === o3) return ct2(e3, s3), d3;
      } else s3.uniforms = Ue2.getUniforms(e3), e3.onBeforeCompile(s3, N2), d3 = Ue2.acquireProgram(s3, l3), c2.set(l3, d3), i3.uniforms = s3.uniforms;
      const u3 = i3.uniforms;
      return (e3.isShaderMaterial || e3.isRawShaderMaterial) && true !== e3.clipping || (u3.clippingPlanes = Ne2.uniform), ct2(e3, s3), i3.needsLights = (function(e4) {
        return e4.isMeshLambertMaterial || e4.isMeshToonMaterial || e4.isMeshPhongMaterial || e4.isMeshStandardMaterial || e4.isShadowMaterial || e4.isShaderMaterial && true === e4.lights;
      })(e3), i3.lightsStateVersion = o3, i3.needsLights && (u3.ambientLightColor.value = r2.state.ambient, u3.lightProbe.value = r2.state.probe, u3.directionalLights.value = r2.state.directional, u3.directionalLightShadows.value = r2.state.directionalShadow, u3.spotLights.value = r2.state.spot, u3.spotLightShadows.value = r2.state.spotShadow, u3.rectAreaLights.value = r2.state.rectArea, u3.ltc_1.value = r2.state.rectAreaLTC1, u3.ltc_2.value = r2.state.rectAreaLTC2, u3.pointLights.value = r2.state.point, u3.pointLightShadows.value = r2.state.pointShadow, u3.hemisphereLights.value = r2.state.hemi, u3.directionalShadowMap.value = r2.state.directionalShadowMap, u3.directionalShadowMatrix.value = r2.state.directionalShadowMatrix, u3.spotShadowMap.value = r2.state.spotShadowMap, u3.spotLightMatrix.value = r2.state.spotLightMatrix, u3.spotLightMap.value = r2.state.spotLightMap, u3.pointShadowMap.value = r2.state.pointShadowMap, u3.pointShadowMatrix.value = r2.state.pointShadowMatrix), i3.currentProgram = d3, i3.uniformsList = null, d3;
    }
    function lt2(e3) {
      if (null === e3.uniformsList) {
        const t3 = e3.currentProgram.getUniforms();
        e3.uniformsList = Rr2.seqWithValue(t3.seq, e3.uniforms);
      }
      return e3.uniformsList;
    }
    function ct2(e3, t3) {
      const n2 = Se2.get(e3);
      n2.outputColorSpace = t3.outputColorSpace, n2.batching = t3.batching, n2.batchingColor = t3.batchingColor, n2.instancing = t3.instancing, n2.instancingColor = t3.instancingColor, n2.instancingMorph = t3.instancingMorph, n2.skinning = t3.skinning, n2.morphTargets = t3.morphTargets, n2.morphNormals = t3.morphNormals, n2.morphColors = t3.morphColors, n2.morphTargetsCount = t3.morphTargetsCount, n2.numClippingPlanes = t3.numClippingPlanes, n2.numIntersection = t3.numClipIntersection, n2.vertexAlphas = t3.vertexAlphas, n2.vertexTangents = t3.vertexTangents, n2.toneMapping = t3.toneMapping;
    }
    tt2.setAnimationLoop(function(e3) {
      Qe2 && Qe2(e3);
    }), "undefined" != typeof self && tt2.setContext(self), this.setAnimationLoop = function(e3) {
      Qe2 = e3, Ye2.setAnimationLoop(e3), null === e3 ? tt2.stop() : tt2.start();
    }, Ye2.addEventListener("sessionstart", Je2), Ye2.addEventListener("sessionend", et2), this.render = function(e3, t3) {
      if (void 0 !== t3 && true !== t3.isCamera) return void rs("WebGLRenderer.render: camera is not an instance of THREE.Camera.");
      if (true === F2) return;
      const n2 = true === Ye2.enabled && true === Ye2.isPresenting, i3 = null !== w2 && (null === k2 || n2) && w2.begin(N2, k2);
      if (true === e3.matrixWorldAutoUpdate && e3.updateMatrixWorld(), null === t3.parent && true === t3.matrixWorldAutoUpdate && t3.updateMatrixWorld(), true !== Ye2.enabled || true !== Ye2.isPresenting || null !== w2 && false !== w2.isCompositing() || (true === Ye2.cameraAutoUpdate && Ye2.updateCamera(t3), t3 = Ye2.getCamera()), true === e3.isScene && e3.onBeforeRender(N2, e3, t3, k2), L2 = Ie2.get(e3, D2.length), L2.init(t3), D2.push(L2), ce2.multiplyMatrices(t3.projectionMatrix, t3.matrixWorldInverse), oe2.setFromProjectionMatrix(ce2, Di, t3.reversedDepth), le2 = this.localClippingEnabled, se2 = Ne2.init(this.clippingPlanes, le2), P2 = we2.get(e3, U2.length), P2.init(), U2.push(P2), true === Ye2.enabled && true === Ye2.isPresenting) {
        const e4 = N2.xr.getDepthSensingMesh();
        null !== e4 && nt2(e4, t3, -1 / 0, N2.sortObjects);
      }
      nt2(e3, t3, 0, N2.sortObjects), P2.finish(), true === N2.sortObjects && P2.sort(te2, ne2), pe2 = false === Ye2.enabled || false === Ye2.isPresenting || false === Ye2.hasDepthSensing(), pe2 && Fe2.addToRenderList(P2, e3), this.info.render.frame++, true === se2 && Ne2.beginShadows();
      const r2 = L2.state.shadowsArray;
      ye2.render(r2, e3, t3), true === se2 && Ne2.endShadows(), true === this.info.autoReset && this.info.reset();
      if (false === (i3 && w2.hasRenderPass())) {
        const n3 = P2.opaque, i4 = P2.transmissive;
        if (L2.setupLights(), t3.isArrayCamera) {
          const r3 = t3.cameras;
          if (i4.length > 0) for (let t4 = 0, a3 = r3.length; t4 < a3; t4++) {
            rt2(n3, i4, e3, r3[t4]);
          }
          pe2 && Fe2.render(e3);
          for (let t4 = 0, n4 = r3.length; t4 < n4; t4++) {
            const n5 = r3[t4];
            it2(P2, e3, n5, n5.viewport);
          }
        } else i4.length > 0 && rt2(n3, i4, e3, t3), pe2 && Fe2.render(e3), it2(P2, e3, t3);
      }
      null !== k2 && 0 === W2 && (xe2.updateMultisampleRenderTarget(k2), xe2.updateRenderTargetMipmap(k2)), i3 && w2.end(N2), true === e3.isScene && e3.onAfterRender(N2, e3, t3), Ve2.resetDefaultState(), z2 = -1, Y2 = null, D2.pop(), D2.length > 0 ? (L2 = D2[D2.length - 1], true === se2 && Ne2.setGlobalState(N2.clippingPlanes, L2.state.camera)) : L2 = null, U2.pop(), P2 = U2.length > 0 ? U2[U2.length - 1] : null;
    }, this.getActiveCubeFace = function() {
      return B2;
    }, this.getActiveMipmapLevel = function() {
      return W2;
    }, this.getRenderTarget = function() {
      return k2;
    }, this.setRenderTargetTextures = function(e3, t3, n2) {
      const i3 = Se2.get(e3);
      i3.__autoAllocateDepthBuffer = false === e3.resolveDepthBuffer, false === i3.__autoAllocateDepthBuffer && (i3.__useRenderToTexture = false), Se2.get(e3.texture).__webglTexture = t3, Se2.get(e3.depthTexture).__webglTexture = i3.__autoAllocateDepthBuffer ? void 0 : n2, i3.__hasExternalTextures = true;
    }, this.setRenderTargetFramebuffer = function(e3, t3) {
      const n2 = Se2.get(e3);
      n2.__webglFramebuffer = t3, n2.__useDefaultFramebuffer = void 0 === t3;
    };
    const dt2 = ke2.createFramebuffer();
    this.setRenderTarget = function(e3, t3 = 0, n2 = 0) {
      k2 = e3, B2 = t3, W2 = n2;
      let i3 = null, r2 = false, a3 = false;
      if (e3) {
        const o3 = Se2.get(e3);
        if (void 0 !== o3.__useDefaultFramebuffer) return ve2.bindFramebuffer(ke2.FRAMEBUFFER, o3.__webglFramebuffer), K2.copy(e3.viewport), q2.copy(e3.scissor), j2 = e3.scissorTest, ve2.viewport(K2), ve2.scissor(q2), ve2.setScissorTest(j2), void (z2 = -1);
        if (void 0 === o3.__webglFramebuffer) xe2.setupRenderTarget(e3);
        else if (o3.__hasExternalTextures) xe2.rebindTextures(e3, Se2.get(e3.texture).__webglTexture, Se2.get(e3.depthTexture).__webglTexture);
        else if (e3.depthBuffer) {
          const t4 = e3.depthTexture;
          if (o3.__boundDepthTexture !== t4) {
            if (null !== t4 && Se2.has(t4) && (e3.width !== t4.image.width || e3.height !== t4.image.height)) throw new Error("WebGLRenderTarget: Attached DepthTexture is initialized to the incorrect size.");
            xe2.setupDepthRenderbuffer(e3);
          }
        }
        const s3 = e3.texture;
        (s3.isData3DTexture || s3.isDataArrayTexture || s3.isCompressedArrayTexture) && (a3 = true);
        const l3 = Se2.get(e3).__webglFramebuffer;
        e3.isWebGLCubeRenderTarget ? (i3 = Array.isArray(l3[t3]) ? l3[t3][n2] : l3[t3], r2 = true) : i3 = e3.samples > 0 && false === xe2.useMultisampledRTT(e3) ? Se2.get(e3).__webglMultisampledFramebuffer : Array.isArray(l3) ? l3[n2] : l3, K2.copy(e3.viewport), q2.copy(e3.scissor), j2 = e3.scissorTest;
      } else K2.copy(ie2).multiplyScalar(ee2).floor(), q2.copy(re2).multiplyScalar(ee2).floor(), j2 = ae2;
      0 !== n2 && (i3 = dt2);
      if (ve2.bindFramebuffer(ke2.FRAMEBUFFER, i3) && ve2.drawBuffers(e3, i3), ve2.viewport(K2), ve2.scissor(q2), ve2.setScissorTest(j2), r2) {
        const i4 = Se2.get(e3.texture);
        ke2.framebufferTexture2D(ke2.FRAMEBUFFER, ke2.COLOR_ATTACHMENT0, ke2.TEXTURE_CUBE_MAP_POSITIVE_X + t3, i4.__webglTexture, n2);
      } else if (a3) {
        const i4 = t3;
        for (let t4 = 0; t4 < e3.textures.length; t4++) {
          const r3 = Se2.get(e3.textures[t4]);
          ke2.framebufferTextureLayer(ke2.FRAMEBUFFER, ke2.COLOR_ATTACHMENT0 + t4, r3.__webglTexture, n2, i4);
        }
      } else if (null !== e3 && 0 !== n2) {
        const t4 = Se2.get(e3.texture);
        ke2.framebufferTexture2D(ke2.FRAMEBUFFER, ke2.COLOR_ATTACHMENT0, ke2.TEXTURE_2D, t4.__webglTexture, n2);
      }
      z2 = -1;
    }, this.readRenderTargetPixels = function(e3, t3, n2, i3, r2, a3, o3, s3 = 0) {
      if (!e3 || !e3.isWebGLRenderTarget) return void rs("WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.");
      let l3 = Se2.get(e3).__webglFramebuffer;
      if (e3.isWebGLCubeRenderTarget && void 0 !== o3 && (l3 = l3[o3]), l3) {
        ve2.bindFramebuffer(ke2.FRAMEBUFFER, l3);
        try {
          const o4 = e3.textures[s3], l4 = o4.format, c2 = o4.type;
          if (!ge2.textureFormatReadable(l4)) return void rs("WebGLRenderer.readRenderTargetPixels: renderTarget is not in RGBA or implementation defined format.");
          if (!ge2.textureTypeReadable(c2)) return void rs("WebGLRenderer.readRenderTargetPixels: renderTarget is not in UnsignedByteType or implementation defined type.");
          t3 >= 0 && t3 <= e3.width - i3 && n2 >= 0 && n2 <= e3.height - r2 && (e3.textures.length > 1 && ke2.readBuffer(ke2.COLOR_ATTACHMENT0 + s3), ke2.readPixels(t3, n2, i3, r2, He2.convert(l4), He2.convert(c2), a3));
        } finally {
          const e4 = null !== k2 ? Se2.get(k2).__webglFramebuffer : null;
          ve2.bindFramebuffer(ke2.FRAMEBUFFER, e4);
        }
      }
    }, this.readRenderTargetPixelsAsync = async function(e3, t3, n2, i3, r2, a3, o3, s3 = 0) {
      if (!e3 || !e3.isWebGLRenderTarget) throw new Error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.");
      let l3 = Se2.get(e3).__webglFramebuffer;
      if (e3.isWebGLCubeRenderTarget && void 0 !== o3 && (l3 = l3[o3]), l3) {
        if (t3 >= 0 && t3 <= e3.width - i3 && n2 >= 0 && n2 <= e3.height - r2) {
          ve2.bindFramebuffer(ke2.FRAMEBUFFER, l3);
          const o4 = e3.textures[s3], c2 = o4.format, d3 = o4.type;
          if (!ge2.textureFormatReadable(c2)) throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in RGBA or implementation defined format.");
          if (!ge2.textureTypeReadable(d3)) throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in UnsignedByteType or implementation defined type.");
          const u3 = ke2.createBuffer();
          ke2.bindBuffer(ke2.PIXEL_PACK_BUFFER, u3), ke2.bufferData(ke2.PIXEL_PACK_BUFFER, a3.byteLength, ke2.STREAM_READ), e3.textures.length > 1 && ke2.readBuffer(ke2.COLOR_ATTACHMENT0 + s3), ke2.readPixels(t3, n2, i3, r2, He2.convert(c2), He2.convert(d3), 0);
          const f2 = null !== k2 ? Se2.get(k2).__webglFramebuffer : null;
          ve2.bindFramebuffer(ke2.FRAMEBUFFER, f2);
          const p2 = ke2.fenceSync(ke2.SYNC_GPU_COMMANDS_COMPLETE, 0);
          return ke2.flush(), await as(ke2, p2, 4), ke2.bindBuffer(ke2.PIXEL_PACK_BUFFER, u3), ke2.getBufferSubData(ke2.PIXEL_PACK_BUFFER, 0, a3), ke2.deleteBuffer(u3), ke2.deleteSync(p2), a3;
        }
        throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: requested read bounds are out of range.");
      }
    }, this.copyFramebufferToTexture = function(e3, t3 = null, n2 = 0) {
      const i3 = Math.pow(2, -n2), r2 = Math.floor(e3.image.width * i3), a3 = Math.floor(e3.image.height * i3), o3 = null !== t3 ? t3.x : 0, s3 = null !== t3 ? t3.y : 0;
      xe2.setTexture2D(e3, 0), ke2.copyTexSubImage2D(ke2.TEXTURE_2D, n2, 0, 0, o3, s3, r2, a3), ve2.unbindTexture();
    };
    const ut2 = ke2.createFramebuffer(), pt2 = ke2.createFramebuffer();
    this.copyTextureToTexture = function(e3, t3, n2 = null, i3 = null, r2 = 0, a3 = null) {
      let o3, s3, l3, c2, d3, u3, f2, p2, m3;
      null === a3 && (0 !== r2 ? (ns("WebGLRenderer: copyTextureToTexture function signature has changed to support src and dst mipmap levels."), a3 = r2, r2 = 0) : a3 = 0);
      const h3 = e3.isCompressedTexture ? e3.mipmaps[a3] : e3.image;
      if (null !== n2) o3 = n2.max.x - n2.min.x, s3 = n2.max.y - n2.min.y, l3 = n2.isBox3 ? n2.max.z - n2.min.z : 1, c2 = n2.min.x, d3 = n2.min.y, u3 = n2.isBox3 ? n2.min.z : 0;
      else {
        const t4 = Math.pow(2, -r2);
        o3 = Math.floor(h3.width * t4), s3 = Math.floor(h3.height * t4), l3 = e3.isDataArrayTexture ? h3.depth : e3.isData3DTexture ? Math.floor(h3.depth * t4) : 1, c2 = 0, d3 = 0, u3 = 0;
      }
      null !== i3 ? (f2 = i3.x, p2 = i3.y, m3 = i3.z) : (f2 = 0, p2 = 0, m3 = 0);
      const _2 = He2.convert(t3.format), g3 = He2.convert(t3.type);
      let v3;
      t3.isData3DTexture ? (xe2.setTexture3D(t3, 0), v3 = ke2.TEXTURE_3D) : t3.isDataArrayTexture || t3.isCompressedArrayTexture ? (xe2.setTexture2DArray(t3, 0), v3 = ke2.TEXTURE_2D_ARRAY) : (xe2.setTexture2D(t3, 0), v3 = ke2.TEXTURE_2D), ke2.pixelStorei(ke2.UNPACK_FLIP_Y_WEBGL, t3.flipY), ke2.pixelStorei(ke2.UNPACK_PREMULTIPLY_ALPHA_WEBGL, t3.premultiplyAlpha), ke2.pixelStorei(ke2.UNPACK_ALIGNMENT, t3.unpackAlignment);
      const E2 = ke2.getParameter(ke2.UNPACK_ROW_LENGTH), S2 = ke2.getParameter(ke2.UNPACK_IMAGE_HEIGHT), T2 = ke2.getParameter(ke2.UNPACK_SKIP_PIXELS), M3 = ke2.getParameter(ke2.UNPACK_SKIP_ROWS), x3 = ke2.getParameter(ke2.UNPACK_SKIP_IMAGES);
      ke2.pixelStorei(ke2.UNPACK_ROW_LENGTH, h3.width), ke2.pixelStorei(ke2.UNPACK_IMAGE_HEIGHT, h3.height), ke2.pixelStorei(ke2.UNPACK_SKIP_PIXELS, c2), ke2.pixelStorei(ke2.UNPACK_SKIP_ROWS, d3), ke2.pixelStorei(ke2.UNPACK_SKIP_IMAGES, u3);
      const A3 = e3.isDataArrayTexture || e3.isData3DTexture, R3 = t3.isDataArrayTexture || t3.isData3DTexture;
      if (e3.isDepthTexture) {
        const n3 = Se2.get(e3), i4 = Se2.get(t3), h4 = Se2.get(n3.__renderTarget), _3 = Se2.get(i4.__renderTarget);
        ve2.bindFramebuffer(ke2.READ_FRAMEBUFFER, h4.__webglFramebuffer), ve2.bindFramebuffer(ke2.DRAW_FRAMEBUFFER, _3.__webglFramebuffer);
        for (let n4 = 0; n4 < l3; n4++) A3 && (ke2.framebufferTextureLayer(ke2.READ_FRAMEBUFFER, ke2.COLOR_ATTACHMENT0, Se2.get(e3).__webglTexture, r2, u3 + n4), ke2.framebufferTextureLayer(ke2.DRAW_FRAMEBUFFER, ke2.COLOR_ATTACHMENT0, Se2.get(t3).__webglTexture, a3, m3 + n4)), ke2.blitFramebuffer(c2, d3, o3, s3, f2, p2, o3, s3, ke2.DEPTH_BUFFER_BIT, ke2.NEAREST);
        ve2.bindFramebuffer(ke2.READ_FRAMEBUFFER, null), ve2.bindFramebuffer(ke2.DRAW_FRAMEBUFFER, null);
      } else if (0 !== r2 || e3.isRenderTargetTexture || Se2.has(e3)) {
        const n3 = Se2.get(e3), i4 = Se2.get(t3);
        ve2.bindFramebuffer(ke2.READ_FRAMEBUFFER, ut2), ve2.bindFramebuffer(ke2.DRAW_FRAMEBUFFER, pt2);
        for (let e4 = 0; e4 < l3; e4++) A3 ? ke2.framebufferTextureLayer(ke2.READ_FRAMEBUFFER, ke2.COLOR_ATTACHMENT0, n3.__webglTexture, r2, u3 + e4) : ke2.framebufferTexture2D(ke2.READ_FRAMEBUFFER, ke2.COLOR_ATTACHMENT0, ke2.TEXTURE_2D, n3.__webglTexture, r2), R3 ? ke2.framebufferTextureLayer(ke2.DRAW_FRAMEBUFFER, ke2.COLOR_ATTACHMENT0, i4.__webglTexture, a3, m3 + e4) : ke2.framebufferTexture2D(ke2.DRAW_FRAMEBUFFER, ke2.COLOR_ATTACHMENT0, ke2.TEXTURE_2D, i4.__webglTexture, a3), 0 !== r2 ? ke2.blitFramebuffer(c2, d3, o3, s3, f2, p2, o3, s3, ke2.COLOR_BUFFER_BIT, ke2.NEAREST) : R3 ? ke2.copyTexSubImage3D(v3, a3, f2, p2, m3 + e4, c2, d3, o3, s3) : ke2.copyTexSubImage2D(v3, a3, f2, p2, c2, d3, o3, s3);
        ve2.bindFramebuffer(ke2.READ_FRAMEBUFFER, null), ve2.bindFramebuffer(ke2.DRAW_FRAMEBUFFER, null);
      } else R3 ? e3.isDataTexture || e3.isData3DTexture ? ke2.texSubImage3D(v3, a3, f2, p2, m3, o3, s3, l3, _2, g3, h3.data) : t3.isCompressedArrayTexture ? ke2.compressedTexSubImage3D(v3, a3, f2, p2, m3, o3, s3, l3, _2, h3.data) : ke2.texSubImage3D(v3, a3, f2, p2, m3, o3, s3, l3, _2, g3, h3) : e3.isDataTexture ? ke2.texSubImage2D(ke2.TEXTURE_2D, a3, f2, p2, o3, s3, _2, g3, h3.data) : e3.isCompressedTexture ? ke2.compressedTexSubImage2D(ke2.TEXTURE_2D, a3, f2, p2, h3.width, h3.height, _2, h3.data) : ke2.texSubImage2D(ke2.TEXTURE_2D, a3, f2, p2, o3, s3, _2, g3, h3);
      ke2.pixelStorei(ke2.UNPACK_ROW_LENGTH, E2), ke2.pixelStorei(ke2.UNPACK_IMAGE_HEIGHT, S2), ke2.pixelStorei(ke2.UNPACK_SKIP_PIXELS, T2), ke2.pixelStorei(ke2.UNPACK_SKIP_ROWS, M3), ke2.pixelStorei(ke2.UNPACK_SKIP_IMAGES, x3), 0 === a3 && t3.generateMipmaps && ke2.generateMipmap(v3), ve2.unbindTexture();
    }, this.initRenderTarget = function(e3) {
      void 0 === Se2.get(e3).__webglFramebuffer && xe2.setupRenderTarget(e3);
    }, this.initTexture = function(e3) {
      e3.isCubeTexture ? xe2.setTextureCube(e3, 0) : e3.isData3DTexture ? xe2.setTexture3D(e3, 0) : e3.isDataArrayTexture || e3.isCompressedArrayTexture ? xe2.setTexture2DArray(e3, 0) : xe2.setTexture2D(e3, 0), ve2.unbindTexture();
    }, this.resetState = function() {
      B2 = 0, W2 = 0, k2 = null, ve2.reset(), Ve2.reset();
    }, "undefined" != typeof __THREE_DEVTOOLS__ && __THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe", { detail: this }));
  }
  get coordinateSystem() {
    return Di;
  }
  get outputColorSpace() {
    return this._outputColorSpace;
  }
  set outputColorSpace(e2) {
    this._outputColorSpace = e2;
    const t2 = this.getContext();
    t2.drawingBufferColorSpace = Is._getDrawingBufferColorSpace(e2), t2.unpackColorSpace = Is._getUnpackColorSpace();
  }
};

// src/controller3d.js
var MOVE_SPEED = 260;
var AIR_CONTROL = 0.6;
var JUMP_VELOCITY2 = 520;
var GRAVITY2 = 1400;
var MAX_FALL2 = 900;
var TURN_RATE = 12;
var PLAYER_RADIUS = 22;
var PLAYER_HEIGHT = 64;
var GROUND_EPS = 0.5;
function flatTerrain() {
  return 0;
}
function createController3d(x2 = 0, y2 = 0, z2 = 0) {
  return {
    x: x2,
    y: y2,
    z: z2,
    vx: 0,
    vy: 0,
    vz: 0,
    onGround: true,
    facing: 0
    // yaw angle in the XZ plane, radians; 0 faces +X
  };
}
function makeBoxObstacle(cx, cy, cz, hx, hy, hz) {
  return {
    type: "box",
    minX: cx - hx,
    maxX: cx + hx,
    minY: cy - hy,
    maxY: cy + hy,
    minZ: cz - hz,
    maxZ: cz + hz
  };
}
function penetration(p2, o2) {
  const px0 = p2.x - PLAYER_RADIUS;
  const px1 = p2.x + PLAYER_RADIUS;
  const py0 = p2.y;
  const py1 = p2.y + PLAYER_HEIGHT;
  const pz0 = p2.z - PLAYER_RADIUS;
  const pz1 = p2.z + PLAYER_RADIUS;
  if (o2.type === "sphere") {
    const cx = Math.min(Math.max(o2.x, px0), px1);
    const cy = Math.min(Math.max(o2.y, py0), py1);
    const cz = Math.min(Math.max(o2.z, pz0), pz1);
    let dx = o2.x - cx;
    let dy = o2.y - cy;
    let dz = o2.z - cz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= o2.r * o2.r) return null;
    const d3 = Math.sqrt(d2);
    if (d3 < 1e-6) {
      const ox = Math.min(px1 - o2.x, o2.x - px0);
      const oy = Math.min(py1 - o2.y, o2.y - py0);
      const oz = Math.min(pz1 - o2.z, o2.z - pz0);
      if (ox <= oy && ox <= oz) return { x: o2.x < (px0 + px1) / 2 ? -1 : 1, y: 0, z: 0, d: ox };
      if (oy <= oz) return { x: 0, y: o2.y < (py0 + py1) / 2 ? -1 : 1, z: 0, d: oy };
      return { x: 0, y: 0, z: o2.z < (pz0 + pz1) / 2 ? -1 : 1, d: oz };
    }
    const push = o2.r - d3;
    return { x: -dx / d3 * push, y: -dy / d3 * push, z: -dz / d3 * push, d: push };
  }
  if (px1 <= o2.minX || px0 >= o2.maxX) return null;
  if (py1 <= o2.minY || py0 >= o2.maxY) return null;
  if (pz1 <= o2.minZ || pz0 >= o2.maxZ) return null;
  const dxp = o2.maxX - px0;
  const dxn = px1 - o2.minX;
  const dyp = o2.maxY - py0;
  const dyn = py1 - o2.minY;
  const dzp = o2.maxZ - pz0;
  const dzn = pz1 - o2.minZ;
  let best = dxp;
  let dir = { x: 1, y: 0, z: 0 };
  if (dxn < best) {
    best = dxn;
    dir = { x: -1, y: 0, z: 0 };
  }
  if (dyp < best) {
    best = dyp;
    dir = { x: 0, y: 1, z: 0 };
  }
  if (dyn < best) {
    best = dyn;
    dir = { x: 0, y: -1, z: 0 };
  }
  if (dzp < best) {
    best = dzp;
    dir = { x: 0, y: 0, z: 1 };
  }
  if (dzn < best) {
    best = dzn;
    dir = { x: 0, y: 0, z: -1 };
  }
  return { x: dir.x * best, y: dir.y * best, z: dir.z * best, d: best };
}
function resolveObstacles(p2, obstacles) {
  let supported = false;
  for (const o2 of obstacles) {
    const pen = penetration(p2, o2);
    if (!pen) continue;
    p2.x += pen.x;
    p2.y += pen.y;
    p2.z += pen.z;
    if (pen.x !== 0) {
      if (pen.x > 0 && p2.vx < 0 || pen.x < 0 && p2.vx > 0) p2.vx = 0;
    }
    if (pen.z !== 0) {
      if (pen.z > 0 && p2.vz < 0 || pen.z < 0 && p2.vz > 0) p2.vz = 0;
    }
    if (pen.y > 0 && p2.vy < 0) {
      p2.vy = 0;
      p2.onGround = true;
      supported = true;
    } else if (pen.y < 0 && p2.vy > 0) {
      p2.vy = 0;
    }
  }
  return supported;
}
function angleDelta(a2, b2) {
  let d2 = (b2 - a2) % (Math.PI * 2);
  if (d2 > Math.PI) d2 -= Math.PI * 2;
  if (d2 < -Math.PI) d2 += Math.PI * 2;
  return d2;
}
function stepController3d(s2, input, dt2, world = {}) {
  const events = { jumped: false, landed: false };
  const terrainHeight = world.terrainHeight || flatTerrain;
  const obstacles = world.obstacles || [];
  const wasOnGround = s2.onGround;
  const cy = Math.cos(input.camYaw || 0);
  const sy = Math.sin(input.camYaw || 0);
  let wx = input.moveX * cy - input.moveZ * sy;
  let wz = input.moveX * sy + input.moveZ * cy;
  const mag = Math.hypot(wx, wz);
  if (mag > 1) {
    wx /= mag;
    wz /= mag;
  }
  const speed = s2.onGround ? MOVE_SPEED : MOVE_SPEED * AIR_CONTROL;
  s2.vx = wx * speed;
  s2.vz = wz * speed;
  if (mag > 0.01) {
    const target = Math.atan2(wz, wx);
    const delta = angleDelta(s2.facing, target);
    const maxTurn = TURN_RATE * dt2;
    s2.facing += Math.abs(delta) <= maxTurn ? delta : Math.sign(delta) * maxTurn;
  }
  if (input.jump && s2.onGround) {
    s2.vy = JUMP_VELOCITY2;
    s2.onGround = false;
    events.jumped = true;
  }
  s2.vy = Math.max(s2.vy - GRAVITY2 * dt2, -MAX_FALL2);
  const dist = Math.hypot(s2.vx * dt2, s2.vy * dt2, s2.vz * dt2);
  const maxStep = PLAYER_RADIUS * 0.5;
  const steps = Math.min(8, Math.max(1, Math.ceil(dist / maxStep)));
  const h2 = dt2 / steps;
  for (let i2 = 0; i2 < steps; i2++) {
    s2.x += s2.vx * h2;
    s2.y += s2.vy * h2;
    s2.z += s2.vz * h2;
    const supported = resolveObstacles(s2, obstacles);
    const ground2 = terrainHeight(s2.x, s2.z);
    if (s2.y <= ground2 + GROUND_EPS && s2.vy <= 0) {
      s2.y = ground2;
      s2.vy = 0;
      s2.onGround = true;
    } else if (!supported && s2.y > ground2 + GROUND_EPS) {
      s2.onGround = false;
    }
  }
  if (s2.onGround && !wasOnGround) events.landed = true;
  return events;
}

// src/combat3d.js
var ATTACK_RANGE_3D = ATTACK_RANGE;
var ATTACK_CONE_HALF_ANGLE = Math.PI / 3;
var ATTACK_VERTICAL_RANGE = 80;
var STOMP_BOUNCE_3D = 700;
var STOMP_TOP_EPS = 6;
var CHASE_VERTICAL_RANGE_3D = CHASE_VERTICAL_RANGE;
var RETREAT_RADIUS = 90;
var WAYPOINT_REACH = 24;
var COLLECT_RADIUS = 48;
function dist3d(a2, b2) {
  const dx = a2.x - b2.x;
  const dy = a2.y - b2.y;
  const dz = a2.z - b2.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
function flatDist3d(a2, b2) {
  const dx = a2.x - b2.x;
  const dz = a2.z - b2.z;
  return Math.sqrt(dx * dx + dz * dz);
}
function attackConeHit(attacker, target) {
  const dx = target.x - attacker.x;
  const dz = target.z - attacker.z;
  const dy = target.y - attacker.y;
  const flat = Math.sqrt(dx * dx + dz * dz);
  const reach = ATTACK_RANGE_3D + (target.r || 0);
  if (flat > reach) return false;
  if (Math.abs(dy) > ATTACK_VERTICAL_RANGE + (target.r || 0)) return false;
  if (flat < 1e-6) return true;
  const fx = Math.cos(attacker.facing);
  const fz = Math.sin(attacker.facing);
  const cosAngle = (dx * fx + dz * fz) / flat;
  return cosAngle >= Math.cos(ATTACK_CONE_HALF_ANGLE);
}
function resolveEnemyContact3d(player, enemy) {
  if (!enemy.alive) return null;
  const pr3 = player.r || PLAYER_RADIUS;
  const overlap = flatDist3d(player, enemy) <= pr3 + enemy.r;
  if (!overlap) return null;
  const feetAboveTop = player.y >= enemy.y + enemy.hh - STOMP_TOP_EPS;
  const falling = player.vy < 0;
  return falling && feetAboveTop ? "stomp" : "damage";
}
function applyStomp3d(player, enemy) {
  enemy.alive = false;
  player.vy = STOMP_BOUNCE_3D;
}
function createEnemy3d(type, x2, groundY, z2, waypoints = null) {
  const def = ENEMY_DEFS[type];
  if (!def) throw new Error(`unknown enemy type: ${type}`);
  return {
    type,
    x: x2,
    y: groundY + def.hh,
    // centre sits on the surface (y-up)
    z: z2,
    r: def.hw,
    // horizontal radius
    hh: def.hh,
    // half-height
    alive: true,
    yaw: 0,
    // facing angle in the XZ plane, 0 = +X (matches controller3d.facing)
    chasing: false,
    retreating: false,
    animTime: 0,
    lastDefeat: null,
    // "stomp" | "attack" — set by the caller when defeated
    waypoints: waypoints && waypoints.length ? waypoints.map((p2) => ({ x: p2.x, z: p2.z })) : null,
    waypointIndex: 0
  };
}
function stepEnemies3d(enemies, dt2, player, bounds = null, terrainHeight = null) {
  for (const e2 of enemies) {
    if (!e2.alive) continue;
    const def = ENEMY_DEFS[e2.type];
    const dFlat = flatDist3d(e2, player);
    const dVert = Math.abs(player.y - e2.y);
    let tx = null;
    let mode = "hold";
    if (def.chaseRange > 0 && dFlat <= def.chaseRange && dVert <= CHASE_VERTICAL_RANGE_3D) {
      tx = { x: player.x, z: player.z };
      mode = "chase";
    } else if (dFlat <= RETREAT_RADIUS && player.y > e2.y + e2.hh) {
      const away = dFlat < 1e-6 ? { x: 1, z: 0 } : { x: (e2.x - player.x) / dFlat, z: (e2.z - player.z) / dFlat };
      tx = { x: e2.x + away.x * RETREAT_RADIUS, z: e2.z + away.z * RETREAT_RADIUS };
      mode = "retreat";
    } else if (e2.waypoints && e2.waypoints.length) {
      const wp = e2.waypoints[e2.waypointIndex];
      if (flatDist3d(e2, wp) <= WAYPOINT_REACH) {
        e2.waypointIndex = (e2.waypointIndex + 1) % e2.waypoints.length;
      }
      tx = e2.waypoints[e2.waypointIndex];
      mode = "patrol";
    }
    e2.chasing = mode === "chase";
    e2.retreating = mode === "retreat";
    if (tx && (tx.x !== e2.x || tx.z !== e2.z)) {
      const dx = tx.x - e2.x;
      const dz = tx.z - e2.z;
      const d2 = Math.sqrt(dx * dx + dz * dz);
      if (d2 > 1e-6) {
        const step = Math.min(def.speed * dt2, d2);
        e2.x += dx / d2 * step;
        e2.z += dz / d2 * step;
        e2.yaw = Math.atan2(dz, dx);
      }
    }
    if (bounds) {
      e2.x = Math.min(bounds.maxX, Math.max(bounds.minX, e2.x));
      e2.z = Math.min(bounds.maxZ, Math.max(bounds.minZ, e2.z));
    }
    if (terrainHeight) e2.y = terrainHeight(e2.x, e2.z) + e2.hh;
    e2.animTime += dt2;
  }
}
function pickupHit(player, item, radius = COLLECT_RADIUS) {
  return dist3d(player, item) <= radius + (item.r || 0);
}

// src/worlds3d.js
var OBSTACLE_SINK = 14;
var LEUKOCYTE_HOVER = 34;
var POWERUP_HOVER = 40;
var GOAL_LIFT = 40;
function evalFeature(f2, x2, z2) {
  if (f2.t === "wave") {
    return f2.amp * Math.sin(x2 / f2.ax) * Math.cos(z2 / f2.az);
  }
  if (f2.t === "bump") {
    const dx = (x2 - f2.x) / f2.rx;
    const dz = (z2 - f2.z) / f2.rz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= 1) return 0;
    const d3 = Math.sqrt(d2);
    return f2.h * (Math.cos(d3 * Math.PI) + 1) / 2;
  }
  if (f2.t === "edge") {
    const az = Math.abs(z2);
    if (az <= f2.z0) return 0;
    const t2 = Math.min(1, (az - f2.z0) / (f2.z1 - f2.z0));
    return f2.h * t2 * t2 * (3 - 2 * t2);
  }
  return 0;
}
function terrainHeightOf(spec) {
  const features = spec.terrain || [];
  return function terrainHeight(x2, z2) {
    let h2 = 0;
    for (const f2 of features) h2 += evalFeature(f2, x2, z2);
    return h2;
  };
}
var NACZYNIA = {
  id: "naczynia",
  name: "Naczynia",
  worldW: 2400,
  worldD: 560,
  terrain: [
    { t: "edge", z0: 190, z1: 270, h: 95 },
    // the vessel tube walls
    { t: "wave", ax: 340, az: 260, amp: 9 },
    { t: "bump", x: 820, z: -120, rx: 150, rz: 110, h: 26 },
    // clot mound
    { t: "bump", x: 1750, z: 130, rx: 170, rz: 120, h: 30 },
    { t: "bump", x: 450, z: 150, rx: 120, rz: 90, h: 18 }
  ],
  obstacles: [
    // Fork 1 (x ≈ 700): south + north wall segments, gap at z ∈ (-125, 30).
    { x: 700, z: -200, w: 44, d: 150, h: 80 },
    { x: 700, z: 120, w: 44, d: 180, h: 80 },
    // Fork 2 (x ≈ 1500): gap at z ∈ (-100, 110).
    { x: 1500, z: -160, w: 44, d: 120, h: 80 },
    { x: 1500, z: 190, w: 44, d: 160, h: 80 },
    // Clots (rocks) dotting the main path.
    { x: 1150, z: -60, w: 90, d: 90, h: 46 },
    { x: 2050, z: 80, w: 80, d: 80, h: 40 }
  ],
  spawn: { x: 120, z: 0 },
  checkpoints: [
    { x: 900, z: 60 },
    { x: 1750, z: -60 }
  ],
  leukocytes: [
    { x: 220, z: 20 },
    // tutorial pickup near the spawn
    { x: 420, z: -30 },
    { x: 620, z: 10 },
    { x: 860, z: -40 },
    { x: 1080, z: 30 },
    { x: 1300, z: -20 },
    { x: 1560, z: 40 },
    { x: 1820, z: -30 },
    { x: 2080, z: 20 },
    { x: 760, z: -190 },
    // south alcove cluster (fork 1)
    { x: 1560, z: 180 },
    // north alcove cluster (fork 2)
    { x: 2140, z: -150 }
  ],
  powerups: [
    { type: "tarcza", x: 460, z: 120 },
    { type: "szczepionka", x: 1620, z: -170 }
  ],
  enemies: [
    { type: "small", x: 520, z: 80, patrol: [{ x: 380, z: 80 }, { x: 660, z: 80 }] },
    { type: "small", x: 1250, z: -90, patrol: [{ x: 1080, z: -90 }, { x: 1420, z: -90 }] },
    { type: "big", x: 1980, z: 40, patrol: [{ x: 1840, z: 40 }, { x: 2160, z: 40 }] }
  ],
  goal: { x: 2300, z: 0, r: 55 },
  gates: [
    { x: 140, z: 0, r: 60, label: "Wlot do t\u0119tnicy", kind: "entry" },
    { x: 2300, z: 0, r: 60, label: "Brama sercowa", kind: "exit" }
  ],
  zones: [
    { name: "Zastawka wlotowa", x: 220, z: 0, r: 200 },
    { name: "K\u0119py krzep\xF3w", x: 1050, z: 60, r: 260 },
    { name: "Rozwidlenie t\u0119tnicy", x: 1500, z: 0, r: 240 },
    { name: "Brama sercowa", x: 2250, z: 0, r: 180 }
  ]
};
var SERCE = {
  id: "serce",
  name: "Serce",
  worldW: 2800,
  worldD: 640,
  terrain: [
    { t: "edge", z0: 250, z1: 310, h: 70 },
    // chamber walls
    { t: "wave", ax: 300, az: 240, amp: 8 },
    { t: "bump", x: 750, z: -160, rx: 380, rz: 200, h: -34 },
    // sunken chamber N
    { t: "bump", x: 2050, z: 160, rx: 380, rz: 200, h: -34 },
    // sunken chamber S
    { t: "bump", x: 1400, z: -230, rx: 160, rz: 120, h: 34 },
    // valve mound N
    { t: "bump", x: 1400, z: 230, rx: 160, rz: 120, h: 34 }
    // valve mound S
  ],
  obstacles: [
    // Septum chain along z = 0 with two gaps (x ≈ 950 and x ≈ 1875) + open ends.
    { x: 500, z: 0, w: 560, d: 48, h: 85 },
    { x: 1400, z: 0, w: 560, d: 48, h: 85 },
    { x: 2350, z: 0, w: 560, d: 48, h: 85 },
    // Papillary muscles standing in the chambers (clear of the septum gaps and
    // the checkpoint respawn points).
    { x: 600, z: -100, w: 60, d: 60, h: 70 },
    { x: 1850, z: 180, w: 60, d: 60, h: 70 }
  ],
  spawn: { x: 150, z: -160 },
  // north chamber side — the septum chain starts east of here
  checkpoints: [
    { x: 950, z: -140 },
    { x: 1850, z: 90 }
    // clear of the papillary muscle footprint
  ],
  leukocytes: [
    { x: 260, z: 40 },
    // tutorial pickup near the spawn
    { x: 600, z: -200 },
    // north chamber cluster
    { x: 750, z: -240 },
    { x: 900, z: -190 },
    { x: 600, z: 180 },
    // south chamber cluster
    { x: 780, z: 230 },
    { x: 950, z: 0 },
    // over the first septum gap (risky route)
    { x: 1250, z: -60 },
    { x: 1500, z: 80 },
    { x: 1875, z: 0 },
    // over the second septum gap
    { x: 2100, z: 220 },
    { x: 2300, z: -200 },
    { x: 2500, z: 120 },
    { x: 2620, z: -40 }
  ],
  powerups: [
    { type: "tarcza", x: 950, z: -230 },
    { type: "szczepionka", x: 1875, z: 230 }
  ],
  enemies: [
    { type: "small", x: 500, z: -180, patrol: [{ x: 360, z: -180 }, { x: 680, z: -180 }] },
    { type: "medium", x: 1400, z: -140, patrol: [{ x: 1200, z: -140 }, { x: 1620, z: -140 }] },
    { type: "big", x: 2300, z: 160, patrol: [{ x: 2120, z: 160 }, { x: 2520, z: 160 }] }
  ],
  goal: { x: 2680, z: 0, r: 55 },
  gates: [
    { x: 140, z: 0, r: 60, label: "Prdsie\u0144", kind: "entry" },
    { x: 2680, z: 0, r: 60, label: "Zastawka t\u0119tnicy", kind: "exit" }
  ],
  zones: [
    { name: "Prdsie\u0144", x: 300, z: 130, r: 220 },
    { name: "Komora lewa", x: 750, z: -180, r: 280 },
    { name: "Septum", x: 1400, z: 130, r: 260 },
    { name: "Komora prawa", x: 2050, z: 160, r: 280 },
    { name: "Zastawka t\u0119tnicy", x: 2650, z: 0, r: 180 }
  ]
};
var PLUCA = {
  id: "pluca",
  // the level id in levels.js is ASCII "pluca" (name stays "Płuca")
  name: "P\u0142uca",
  worldW: 3200,
  worldD: 720,
  terrain: [
    { t: "edge", z0: 290, z1: 350, h: 80 },
    // pleural walls
    { t: "wave", ax: 360, az: 280, amp: 10 },
    { t: "bump", x: 900, z: -220, rx: 140, rz: 110, h: 38 },
    // alveoli clusters
    { t: "bump", x: 1150, z: -260, rx: 120, rz: 90, h: 30 },
    { t: "bump", x: 2300, z: 230, rx: 150, rz: 110, h: 40 },
    { t: "bump", x: 2550, z: 270, rx: 110, rz: 90, h: 28 },
    { t: "bump", x: 1600, z: -180, rx: 200, rz: 140, h: -26 },
    // air basin N
    { t: "bump", x: 600, z: 200, rx: 180, rz: 130, h: -22 }
    // air basin S
  ],
  obstacles: [
    // Bronchial dividers along z = 0: trunk → two lobes → rejoin. Gaps at
    // x ∈ (1400, 1800) plus the open trunk (x < 700) and rejoin (x > 2500).
    { x: 1050, z: 0, w: 700, d: 48, h: 85 },
    { x: 2150, z: 0, w: 700, d: 48, h: 85 },
    // Mucus plugs in the lobes.
    { x: 1600, z: -260, w: 80, d: 80, h: 44 },
    { x: 900, z: 240, w: 80, d: 80, h: 44 }
  ],
  spawn: { x: 120, z: 0 },
  checkpoints: [
    { x: 1450, z: -140 },
    { x: 2650, z: 180 }
  ],
  leukocytes: [
    { x: 350, z: 0 },
    // tutorial pickup in the trunk
    { x: 550, z: -40 },
    { x: 900, z: -160 },
    // left lobe trail
    { x: 1100, z: -220 },
    { x: 1300, z: -120 },
    { x: 1600, z: -280 },
    { x: 1750, z: -160 },
    { x: 900, z: 160 },
    // right lobe trail
    { x: 1200, z: 240 },
    { x: 1900, z: 120 },
    { x: 2100, z: 260 },
    { x: 2350, z: 160 },
    { x: 2600, z: 280 },
    { x: 2750, z: -60 },
    // rejoin stretch
    { x: 2950, z: 40 }
  ],
  powerups: [
    { type: "tarcza", x: 550, z: -220 },
    { type: "super_leukocyt", x: 1600, z: 280 },
    { type: "szczepionka", x: 2450, z: -240 }
  ],
  enemies: [
    { type: "small", x: 450, z: 120, patrol: [{ x: 300, z: 120 }, { x: 620, z: 120 }] },
    { type: "medium", x: 1100, z: -180, patrol: [{ x: 900, z: -180 }, { x: 1320, z: -180 }] },
    { type: "big", x: 2e3, z: 200, patrol: [{ x: 1850, z: 200 }, { x: 2250, z: 200 }] },
    { type: "medium", x: 2800, z: -120, patrol: [{ x: 2650, z: -120 }, { x: 2980, z: -120 }] }
  ],
  goal: { x: 3080, z: 0, r: 55 },
  gates: [
    { x: 140, z: 0, r: 60, label: "Krt\u0105", kind: "entry" },
    { x: 3080, z: 0, r: 60, label: "Ostateczny oskrzel", kind: "exit" }
  ],
  zones: [
    { name: "Krt\u0105", x: 250, z: 0, r: 220 },
    { name: "P\u0142at lewy", x: 1150, z: -200, r: 300 },
    { name: "Rozwidlenie oskrzeli", x: 1600, z: 0, r: 220 },
    { name: "P\u0142at prawy", x: 2150, z: 200, r: 300 },
    { name: "Ostateczny oskrzel", x: 3e3, z: 0, r: 180 }
  ]
};
var WORLDS3D = {
  naczynia: NACZYNIA,
  serce: SERCE,
  pluca: PLUCA
  // keyed by the level id (levels.js uses ASCII "pluca")
};
function getWorldSpec(levelId) {
  return Object.prototype.hasOwnProperty.call(WORLDS3D, levelId) ? WORLDS3D[levelId] : null;
}
function buildWorldFromSpec(spec) {
  const terrainHeight = terrainHeightOf(spec);
  const worldD = spec.worldD;
  const obstacles = (spec.obstacles || []).map((o2) => {
    const th2 = terrainHeight(o2.x, o2.z);
    const minY = th2 - OBSTACLE_SINK;
    const maxY = th2 + o2.h;
    return makeBoxObstacle(o2.x, (minY + maxY) / 2, o2.z, o2.w / 2, (maxY - minY) / 2, o2.d / 2);
  });
  const leukocytes = (spec.leukocytes || []).map((l2) => ({
    x: l2.x,
    y: terrainHeight(l2.x, l2.z) + LEUKOCYTE_HOVER,
    z: l2.z
  }));
  const powerups = (spec.powerups || []).map((p2) => ({
    type: p2.type,
    x: p2.x,
    y: terrainHeight(p2.x, p2.z) + POWERUP_HOVER,
    z: p2.z
  }));
  const checkpoints = (spec.checkpoints || []).map((c2) => ({
    x: c2.x,
    y: terrainHeight(c2.x, c2.z),
    z: c2.z
  }));
  const goal = spec.goal ? {
    x: spec.goal.x,
    y: terrainHeight(spec.goal.x, spec.goal.z) + GOAL_LIFT,
    z: spec.goal.z,
    r: spec.goal.r || 55
  } : null;
  const spawn = { x: spec.spawn.x, y: terrainHeight(spec.spawn.x, spec.spawn.z), z: spec.spawn.z };
  const bounds = {
    minX: PLAYER_RADIUS,
    maxX: spec.worldW - PLAYER_RADIUS,
    minZ: -worldD / 2 + PLAYER_RADIUS,
    maxZ: worldD / 2 - PLAYER_RADIUS
  };
  return {
    id: spec.id,
    name: spec.name,
    obstacles,
    terrainHeight,
    leukocytes,
    powerups,
    checkpoints,
    goal,
    spawn,
    bounds,
    gates: spec.gates || [],
    zones: spec.zones || [],
    enemySpawns: spec.enemies || [],
    terrain: { worldW: spec.worldW, worldD, height: terrainHeight }
  };
}

// src/world3d.js
var CORRIDOR_HALF = 140;
var PLATFORM_DEPTH = 120;
var ITEM_Z = 0;
var ARENA_Z_HALF = 300;
function heightOf(y2d) {
  return GROUND_Y - y2d;
}
function buildWorld3d(level) {
  if (level.arena) return buildArenaWorld3d(level);
  const spec = getWorldSpec(level.id);
  if (spec) return buildWorldFromSpec(spec);
  const worldW = level.worldW || 2400;
  const obstacles = (level.platforms || []).map((p2) => {
    const top = heightOf(p2.y);
    const bottom = heightOf(p2.y + p2.h);
    return makeBoxObstacle(
      p2.x + p2.w / 2,
      (top + bottom) / 2,
      ITEM_Z,
      p2.w / 2,
      (top - bottom) / 2,
      PLATFORM_DEPTH / 2
    );
  });
  const leukocytes = (level.leukocytes || []).map((l2) => ({
    x: l2.x,
    y: heightOf(l2.y),
    z: ITEM_Z
  }));
  const powerups = (level.powerups || []).map((p2) => ({
    x: p2.x,
    y: heightOf(p2.y),
    z: ITEM_Z
  }));
  const checkpoints = (level.checkpoints || []).map((c2) => ({
    x: c2.x + c2.w / 2,
    y: heightOf(c2.y + c2.h),
    z: ITEM_Z
  }));
  const goal = level.goal ? {
    x: level.goal.x + level.goal.w / 2,
    y: heightOf(level.goal.y + level.goal.h / 2),
    z: ITEM_Z,
    r: Math.max(level.goal.w, level.goal.h) / 2
  } : null;
  const spawn = { x: level.spawn.x, y: 0, z: ITEM_Z };
  const bounds = {
    minX: PLAYER_RADIUS,
    maxX: worldW - PLAYER_RADIUS,
    minZ: -CORRIDOR_HALF + PLAYER_RADIUS,
    maxZ: CORRIDOR_HALF - PLAYER_RADIUS
  };
  return {
    obstacles,
    terrainHeight: () => 0,
    // flat ground — real terrain is #285
    leukocytes,
    powerups,
    checkpoints,
    goal,
    spawn,
    bounds
  };
}
function enemies3d(level, world = null) {
  if (world && world.enemySpawns) {
    return world.enemySpawns.map((e2) => {
      const waypoints = Array.isArray(e2.patrol) && e2.patrol.length >= 2 ? e2.patrol : null;
      return createEnemy3d(e2.type, e2.x, world.terrainHeight(e2.x, e2.z), e2.z, waypoints);
    });
  }
  return (level.enemies || []).map((e2) => {
    const patrol = Array.isArray(e2.patrol) && e2.patrol.length >= 2 ? e2.patrol : null;
    const waypoints = patrol ? [
      { x: patrol[0], z: ITEM_Z },
      { x: patrol[1], z: ITEM_Z }
    ] : null;
    return createEnemy3d(e2.type, e2.x, heightOf(e2.groundY), ITEM_Z, waypoints);
  });
}
var ARENA_POWERUP_HOVER = 46;
function buildArenaWorld3d(arena) {
  const worldW = arena.worldW || 1800;
  const worldD = ARENA_Z_HALF * 2;
  const terrainHeight = () => 0;
  const pillar = (x2, z2, h2) => makeBoxObstacle(x2, h2 / 2, z2, 46, h2 / 2, 46);
  const obstacles = [
    pillar(560, -170, 110),
    pillar(560, 170, 110),
    pillar(900, 0, 150),
    pillar(1240, -170, 110),
    pillar(1240, 170, 110)
  ];
  const powerups = [
    { type: "szczepionka", x: 760, y: ARENA_POWERUP_HOVER, z: -230 },
    { type: "tarcza", x: 1040, y: ARENA_POWERUP_HOVER, z: 230 }
  ];
  const checkpoints = [{ x: arena.spawn.x + 40, y: 0, z: ITEM_Z }];
  const spawn = { x: arena.spawn.x, y: 0, z: ITEM_Z };
  const bounds = {
    minX: PLAYER_RADIUS,
    maxX: worldW - PLAYER_RADIUS,
    minZ: -ARENA_Z_HALF + PLAYER_RADIUS,
    maxZ: ARENA_Z_HALF - PLAYER_RADIUS
  };
  return {
    id: arena.id,
    name: arena.name,
    arena: true,
    obstacles,
    terrainHeight,
    leukocytes: [],
    // the arena is a duel, not a collect-a-thon (#269)
    powerups,
    checkpoints,
    goal: null,
    spawn,
    bounds,
    gates: [],
    zones: [],
    enemySpawns: [],
    // the boss summons its own minions in phase 2+
    terrain: { worldW, worldD, height: terrainHeight }
  };
}

// src/effects3d.js
var PARTICLE_POOL_SIZE = 256;
var SHAKE_DECAY_PER_SEC = 2.4;
var SHAKE_MAX_OFFSET = 15;
var BURST_PRESETS = {
  leukocyte: { color: "#dff1ff", count: 16, speed: 150, life: 0.5, rise: 55 },
  stomp: { color: "#c084fc", count: 22, speed: 215, life: 0.55, rise: 30 },
  attack: { color: "#a78bfa", count: 16, speed: 175, life: 0.5, rise: 30 },
  powerup: { color: "#ffd93b", count: 24, speed: 235, life: 0.65, rise: 70 },
  hurt: { color: "#ff5a5a", count: 18, speed: 195, life: 0.5, rise: 20 }
};
var BURST_KINDS = Object.keys(BURST_PRESETS);
function hexToRgb(hex) {
  const m2 = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim());
  if (!m2) return [1, 1, 1];
  const n2 = parseInt(m2[1], 16);
  return [(n2 >> 16 & 255) / 255, (n2 >> 8 & 255) / 255, (n2 & 255) / 255];
}
function createParticlePool(size = PARTICLE_POOL_SIZE) {
  return {
    size,
    cursor: 0,
    px: new Float32Array(size),
    py: new Float32Array(size),
    vx: new Float32Array(size),
    vy: new Float32Array(size),
    r: new Float32Array(size),
    g: new Float32Array(size),
    b: new Float32Array(size),
    life: new Float32Array(size),
    maxLife: new Float32Array(size)
  };
}
function spawnBurst(pool, x2, y2, preset, rand = Math.random) {
  const [r2, g2, b2] = hexToRgb(preset.color);
  const n2 = Math.min(preset.count | 0, pool.size);
  for (let i2 = 0; i2 < n2; i2++) {
    const idx = pool.cursor;
    pool.cursor = (pool.cursor + 1) % pool.size;
    const ang = rand() * Math.PI * 2;
    const spd = preset.speed * (0.4 + 0.6 * rand());
    pool.px[idx] = x2;
    pool.py[idx] = y2;
    pool.vx[idx] = Math.cos(ang) * spd;
    pool.vy[idx] = Math.sin(ang) * spd + (preset.rise || 0) * (0.5 + rand());
    const j2 = 0.85 + 0.3 * rand();
    pool.r[idx] = Math.min(1, r2 * j2);
    pool.g[idx] = Math.min(1, g2 * j2);
    pool.b[idx] = Math.min(1, b2 * j2);
    const life = preset.life * (0.7 + 0.6 * rand());
    pool.life[idx] = life;
    pool.maxLife[idx] = life;
  }
}
function stepPool(pool, dt2, gravity = -260) {
  let alive = 0;
  for (let i2 = 0; i2 < pool.size; i2++) {
    if (pool.life[i2] <= 0) continue;
    pool.life[i2] -= dt2;
    if (pool.life[i2] <= 0) {
      pool.life[i2] = 0;
      continue;
    }
    pool.vy[i2] += gravity * dt2;
    pool.px[i2] += pool.vx[i2] * dt2;
    pool.py[i2] += pool.vy[i2] * dt2;
    alive++;
  }
  return alive;
}
function addTrauma(trauma, amount) {
  return Math.min(1, Math.max(0, trauma) + amount);
}
function decayTrauma(trauma, dt2) {
  return Math.max(0, trauma - SHAKE_DECAY_PER_SEC * Math.max(0, dt2));
}
function shakeOffset(trauma, elapsed) {
  const t2 = Math.min(1, Math.max(0, trauma));
  if (t2 <= 0) return { x: 0, y: 0 };
  const s2 = t2 * t2;
  return {
    x: Math.sin(elapsed * 61.7) * SHAKE_MAX_OFFSET * s2,
    y: Math.cos(elapsed * 53.3 + 2.1) * SHAKE_MAX_OFFSET * 0.7 * s2
  };
}
function createEffects3D(scene) {
  const pool = createParticlePool();
  const positions = new Float32Array(pool.size * 3);
  const colors = new Float32Array(pool.size * 3);
  const geometry = new Wn();
  geometry.setAttribute("position", new Nn(positions, 3));
  geometry.setAttribute("color", new Nn(colors, 3));
  const material = new oh({
    size: 9,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: g,
    sizeAttenuation: true
  });
  const points = new dh(geometry, material);
  points.frustumCulled = false;
  scene.add(points);
  let trauma = 0;
  const tint = new pn();
  function burst(x2, y2, kind) {
    const preset = BURST_PRESETS[kind] || BURST_PRESETS.attack;
    spawnBurst(pool, x2, y2, preset);
  }
  function update(dt2, elapsed) {
    trauma = decayTrauma(trauma, dt2);
    stepPool(pool, dt2);
    for (let i2 = 0; i2 < pool.size; i2++) {
      const i3 = i2 * 3;
      if (pool.life[i2] <= 0) {
        colors[i3] = 0;
        colors[i3 + 1] = 0;
        colors[i3 + 2] = 0;
        continue;
      }
      positions[i3] = pool.px[i2];
      positions[i3 + 1] = pool.py[i2];
      positions[i3 + 2] = 14;
      const fade = Math.min(1, pool.life[i2] / Math.max(1e-3, pool.maxLife[i2]));
      tint.setRGB(pool.r[i2] * fade, pool.g[i2] * fade, pool.b[i2] * fade);
      colors[i3] = tint.r;
      colors[i3 + 1] = tint.g;
      colors[i3 + 2] = tint.b;
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
  }
  function offset(elapsed) {
    return shakeOffset(trauma, elapsed);
  }
  function dispose() {
    scene.remove(points);
    geometry.dispose();
    material.dispose();
  }
  return { burst, addTrauma(amount) {
    trauma = addTrauma(trauma, amount);
  }, update, offset, dispose };
}

// src/models3d.js
var DEFEAT_SQUASH_TIME = 0.12;
var DEFEAT_POOF_TIME = 0.3;
var DEFEAT_FX_DURATION = DEFEAT_SQUASH_TIME + DEFEAT_POOF_TIME;
var POWERUP_POP_TIME = 0.22;
function stdMat(color, opts = {}) {
  return new Ql({ color, roughness: 0.6, ...opts });
}
var UP = new ws(0, 1, 0);
var SHARED_GEO = {
  tumourSpike: new zh(3, 7, 6),
  tumourSpikeSmall: new zh(2, 4.5, 5),
  nodule: new Ul(1, 8, 8),
  bleb: new Ul(1, 8, 8)
};
function createFranekModel() {
  const group = new xa();
  group.name = "franek";
  const body = new xa();
  body.name = "franek-body";
  group.add(body);
  const skinMat = stdMat("#ffd9b3", { roughness: 0.7 });
  const shirtMat = stdMat("#4fc3f7", { roughness: 0.55, emissive: "#000000" });
  const collarMat = stdMat("#e1f5fe", { roughness: 0.6 });
  const shortsMat = stdMat("#2c3e70", { roughness: 0.8 });
  const capMat = stdMat("#e74c3c", { roughness: 0.6 });
  const darkMat = stdMat("#1f2430", { roughness: 0.3 });
  const hairMat = stdMat("#5d4037", { roughness: 0.85 });
  const whiteMat = stdMat("#ffffff", { roughness: 0.35 });
  const soleMat = stdMat("#f5f5f5", { roughness: 0.5 });
  const badgeMat = stdMat("#ffd93b", { roughness: 0.4, emissive: "#3d2e00" });
  const packMat = stdMat("#e67e22", { roughness: 0.75 });
  const strapMat = stdMat("#c0611f", { roughness: 0.8 });
  function makeLeg(sideX) {
    const pivot = new xa();
    pivot.name = sideX < 0 ? "leg-L" : "leg-R";
    pivot.position.set(sideX, 10, 0);
    const leg = new ea(new _h(2.3, 5.6, 3, 8), skinMat);
    leg.position.y = -4.6;
    leg.castShadow = true;
    pivot.add(leg);
    const cuff = new ea(new Th(3.05, 3.25, 3.4, 10), shortsMat);
    cuff.position.y = -1.4;
    pivot.add(cuff);
    const shoe = new ea(new sa(4.6, 2.4, 6.4), darkMat);
    shoe.position.set(0, -8, 1);
    shoe.castShadow = true;
    pivot.add(shoe);
    const sole = new ea(new sa(4.9, 1.2, 6.8), soleMat);
    sole.position.set(0, -9.4, 1);
    pivot.add(sole);
    body.add(pivot);
    return pivot;
  }
  const legL = makeLeg(-3.6);
  const legR = makeLeg(3.6);
  const torso = new ea(new _h(6.2, 7, 4, 12), shirtMat);
  torso.position.y = 16;
  torso.castShadow = true;
  body.add(torso);
  const collar = new ea(new Th(4.3, 4.7, 1.5, 12), collarMat);
  collar.position.y = 25.1;
  body.add(collar);
  const badge = new ea(new Th(1.8, 1.8, 0.8, 10), badgeMat);
  badge.rotation.x = Math.PI / 2;
  badge.position.set(3.1, 20.5, 5.7);
  body.add(badge);
  const pack = new ea(new sa(7.5, 8.5, 4.5), packMat);
  pack.position.set(0, 17, -6.9);
  pack.castShadow = true;
  body.add(pack);
  const strap = new ea(new sa(1.6, 13, 0.7), strapMat);
  strap.rotation.z = 0.5;
  strap.position.set(-1.8, 18, 5.9);
  body.add(strap);
  const headGroup = new xa();
  headGroup.name = "franek-head";
  headGroup.position.set(0, 24.4, 0);
  body.add(headGroup);
  const head = new ea(new Ul(6.2, 18, 14), skinMat);
  head.castShadow = true;
  headGroup.add(head);
  const hair = new ea(new Ul(6.35, 16, 12), hairMat);
  hair.scale.set(1, 0.82, 1);
  hair.position.set(0, -1.2, -1.4);
  headGroup.add(hair);
  for (const side of [-1, 1]) {
    const ear = new ea(new Ul(1.3, 8, 8), skinMat);
    ear.position.set(side * 6, -0.4, 0);
    headGroup.add(ear);
  }
  const nose = new ea(new Ul(1.15, 8, 8), skinMat);
  nose.position.set(0, -0.6, 6);
  headGroup.add(nose);
  const mouth = new ea(new sa(2.6, 0.7, 0.6), stdMat("#d84343", { roughness: 0.6 }));
  mouth.position.set(0, -3.1, 5.5);
  mouth.rotation.x = 0.2;
  headGroup.add(mouth);
  function makeEye(sideX) {
    const eye = new xa();
    eye.name = sideX < 0 ? "eye-L" : "eye-R";
    eye.position.set(sideX, 0.8, 0);
    const sclera = new ea(new Ul(1.5, 10, 10), whiteMat);
    sclera.position.z = 5.3;
    eye.add(sclera);
    const pupil = new ea(new Ul(0.75, 8, 8), darkMat);
    pupil.position.z = 6.5;
    eye.add(pupil);
    headGroup.add(eye);
    return eye;
  }
  const eyeL = makeEye(-2.3);
  const eyeR = makeEye(2.3);
  const cap = new ea(new Ul(6.7, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), capMat);
  cap.position.set(0, 1, -0.3);
  headGroup.add(cap);
  const brim = new ea(new sa(7.5, 1.2, 4.5), capMat);
  brim.position.set(0, 1.2, 4.6);
  headGroup.add(brim);
  const capButton = new ea(new Ul(0.9, 8, 8), capMat);
  capButton.position.set(0, 7.5, -0.3);
  headGroup.add(capButton);
  function makeArm(sideX) {
    const pivot = new xa();
    pivot.name = sideX < 0 ? "arm-L" : "arm-R";
    pivot.position.set(sideX, 21.5, 0);
    const sleeve = new ea(new Th(2.9, 3.1, 3.4, 10), shirtMat);
    sleeve.position.y = -1.2;
    pivot.add(sleeve);
    const arm = new ea(new _h(2, 5.8, 3, 8), skinMat);
    arm.position.y = -4.6;
    arm.castShadow = true;
    pivot.add(arm);
    const hand = new ea(new Ul(2.3, 10, 10), skinMat);
    hand.position.y = -9.3;
    pivot.add(hand);
    body.add(pivot);
    return pivot;
  }
  const armL = makeArm(-7.4);
  const armR = makeArm(7.4);
  const pose = {
    legL: 0,
    legR: 0,
    armL: 0,
    armR: 0,
    lean: 0,
    twist: 0,
    bodyY: 0,
    scaleXZ: 1,
    scaleY: 1,
    fall: 0,
    // death: rotation toward the ground
    facingYaw: 0,
    flash: 0,
    // damage: red emissive pulse on the shirt
    headNod: 0,
    // pitch of the head group
    headTilt: 0,
    // roll of the head group
    headTurn: 0
    // yaw of the head group (idle look-around / attack focus)
  };
  function update(franek, dt2, opts = {}) {
    const a2 = franek.anim || { state: "idle", time: 0 };
    const t2 = a2.time || 0;
    const state = a2.state;
    let tLegL = 0, tLegR = 0, tArmL = 0, tArmR = 0, tLean = 0, tTwist = 0;
    let tBodyY = 0, tScaleXZ = 1, tScaleY = 1, tFall = 0, tFlash = 0;
    let tHeadNod = 0, tHeadTilt = 0, tHeadTurn = 0;
    if (state === "run") {
      const swing = Math.sin(t2 * 10);
      tLegL = swing * 0.85;
      tLegR = -swing * 0.85;
      tArmL = -swing * 0.65;
      tArmR = swing * 0.65;
      tLean = 0.16;
      tBodyY = Math.abs(Math.cos(t2 * 10)) * 1.3;
      tHeadNod = Math.sin(t2 * 10) * 0.07;
    } else if (state === "jump") {
      tLegL = -0.95;
      tLegR = -0.55;
      tArmL = -2.5;
      tArmR = -2.5;
      tLean = -0.08;
      tScaleY = 1.06;
      tHeadNod = -0.12;
    } else if (state === "land") {
      const s2 = Math.max(0, 1 - t2 / 0.18);
      tScaleY = 1 - 0.28 * s2;
      tScaleXZ = 1 + 0.18 * s2;
      tLegL = 0.25;
      tLegR = 0.25;
      tArmL = -0.6;
      tArmR = -0.6;
      tHeadNod = 0.18 * s2;
    } else if (state === "attack") {
      const p2 = Math.min(1, t2 / 0.25);
      const swing = -2.6 + 3.6 * Math.min(1, p2 * 1.7);
      tArmR = swing;
      tArmL = -0.5;
      tTwist = 0.45 * (1 - p2);
      tLean = 0.12;
      tLegL = -0.45 * p2;
      tHeadTurn = (franek.facing >= 0 ? 1 : -1) * 0.25 * (1 - p2);
    } else if (state === "damage") {
      tLean = -0.38;
      tArmL = -1.9;
      tArmR = -1.9;
      tLegL = 0.4;
      tLegR = -0.2;
      tFlash = Math.max(0, 1 - t2 / 0.35);
      tHeadNod = -0.3 * tFlash;
    } else if (state === "death") {
      const p2 = Math.min(1, t2 / 0.55);
      tFall = p2 * (Math.PI / 2) * 0.94;
      tBodyY = -2.5 * p2;
      tArmL = -1.4;
      tArmR = -1.4;
      tLegL = 0.3;
      tLegR = 0.3;
      tHeadTilt = 0.3 * p2;
    } else {
      tBodyY = Math.sin(t2 * 2.2) * 0.55;
      tArmL = Math.sin(t2 * 2.2) * 0.09;
      tArmR = -Math.sin(t2 * 2.2) * 0.09;
      tHeadTurn = Math.sin(t2 * 0.6) * 0.14;
    }
    const k2 = dt2 > 0 ? 1 - Math.exp(-14 * dt2) : 1;
    pose.legL += (tLegL - pose.legL) * k2;
    pose.legR += (tLegR - pose.legR) * k2;
    pose.armL += (tArmL - pose.armL) * k2;
    pose.armR += (tArmR - pose.armR) * k2;
    pose.lean += (tLean - pose.lean) * k2;
    pose.twist += (tTwist - pose.twist) * k2;
    pose.bodyY += (tBodyY - pose.bodyY) * k2;
    pose.scaleXZ += (tScaleXZ - pose.scaleXZ) * k2;
    pose.scaleY += (tScaleY - pose.scaleY) * k2;
    pose.fall += (tFall - pose.fall) * Math.min(1, k2 * 0.8);
    pose.flash += (tFlash - pose.flash) * k2;
    pose.headNod += (tHeadNod - pose.headNod) * k2;
    pose.headTilt += (tHeadTilt - pose.headTilt) * k2;
    pose.headTurn += (tHeadTurn - pose.headTurn) * k2;
    const targetYaw = opts.scene3d ? Number.isFinite(franek.facing) ? franek.facing : 0 : (franek.facing >= 0 ? 1 : -1) * 0.55;
    pose.facingYaw += (targetYaw - pose.facingYaw) * k2;
    legL.rotation.x = pose.legL;
    legR.rotation.x = pose.legR;
    armL.rotation.x = pose.armL;
    armR.rotation.x = pose.armR;
    torso.rotation.x = pose.lean;
    torso.rotation.y = pose.twist;
    headGroup.position.y = 24.4 + pose.bodyY * 0.6;
    headGroup.rotation.x = pose.headNod;
    headGroup.rotation.z = pose.headTilt;
    headGroup.rotation.y = pose.headTurn;
    let eyeScaleY = 1;
    if (state === "idle" || state === "run") {
      const ph2 = t2 % 3.1;
      if (ph2 < 0.13) eyeScaleY = 1 - 0.85 * Math.sin(ph2 / 0.13 * Math.PI);
    }
    eyeL.scale.y = eyeScaleY;
    eyeR.scale.y = eyeScaleY;
    body.position.y = pose.bodyY * 0.35;
    group.scale.set(pose.scaleXZ, pose.scaleY, pose.scaleXZ);
    const fallSign = opts.scene3d ? Math.cos(franek.facing || 0) >= 0 ? 1 : -1 : franek.facing >= 0 ? 1 : -1;
    group.rotation.z = -pose.fall * fallSign;
    group.rotation.y = pose.facingYaw;
    const f2 = pose.flash;
    shirtMat.emissive.setRGB(f2 * 0.9, 0, 0);
  }
  return { group, update };
}
var TUMOUR_COLORS = { small: "#b06ab3", medium: "#c2559f", big: "#8e44ad" };
function addEyes(group, r2) {
  const white = stdMat("#ffffff", { roughness: 0.25 });
  const pupil = stdMat("#1f2430", { roughness: 0.3 });
  for (const side of [-1, 1]) {
    const eye = new ea(new Ul(r2 * 0.22, 10, 10), white);
    eye.position.set(side * r2 * 0.38, r2 * 0.25, r2 * 0.82);
    group.add(eye);
    const pup = new ea(new Ul(r2 * 0.1, 8, 8), pupil);
    pup.position.set(side * r2 * 0.38, r2 * 0.25, r2 * 0.98);
    group.add(pup);
  }
}
var MEDIUM_SPIKE_DIRS = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
  [1, 1, 0],
  [-1, 1, 0],
  [0, 1, 1],
  [0, -1, -1],
  [1, 0, 1],
  [-1, 0, -1]
];
function createTumourModel(type) {
  const group = new xa();
  group.name = `tumour-${type}`;
  const color = TUMOUR_COLORS[type] || "#c2559f";
  const bodyMat = stdMat(color, {
    roughness: 0.75,
    flatShading: type !== "small",
    // crystalline facets for medium/big
    emissive: "#000000",
    transparent: true,
    // needed for the defeat poof fade
    opacity: 1
  });
  const spikes = [];
  const tentacles = [];
  const veins = [];
  let r2 = 12;
  if (type === "small") {
    r2 = 11;
    const blob = new ea(new Vl(r2, 1), bodyMat);
    blob.castShadow = true;
    group.add(blob);
    const noduleSpots = [
      [r2 * 0.55, r2 * 0.4, -r2 * 0.2, r2 * 0.45],
      [-r2 * 0.5, r2 * 0.28, r2 * 0.42, r2 * 0.3],
      [r2 * 0.1, -r2 * 0.55, r2 * 0.45, r2 * 0.26]
    ];
    for (const [nx, ny, nz, ns2] of noduleSpots) {
      const nodule = new ea(SHARED_GEO.nodule, bodyMat);
      nodule.position.set(nx, ny, nz);
      nodule.scale.setScalar(ns2);
      group.add(nodule);
    }
    const mouth = new ea(new sa(3.4, 1, 0.8), stdMat("#4a1440", { roughness: 0.7 }));
    mouth.position.set(0, -r2 * 0.25, r2 * 0.92);
    mouth.rotation.x = 0.15;
    group.add(mouth);
  } else if (type === "medium") {
    r2 = 15;
    const core = new ea(new Vl(r2, 0), bodyMat);
    core.castShadow = true;
    group.add(core);
    MEDIUM_SPIKE_DIRS.forEach((d2, i2) => {
      const len = Math.hypot(d2[0], d2[1], d2[2]);
      const dir = [d2[0] / len, d2[1] / len, d2[2] / len];
      const diagonal = len > 1.01;
      const spike = new ea(
        diagonal ? SHARED_GEO.tumourSpikeSmall : SHARED_GEO.tumourSpike,
        bodyMat
      );
      spike.name = `spike-${i2}`;
      const base = r2 + (diagonal ? 0.5 : 1.5);
      spike.position.set(dir[0] * base, dir[1] * base, dir[2] * base);
      spike.quaternion.setFromUnitVectors(
        UP,
        new ws(dir[0], dir[1], dir[2])
      );
      group.add(spike);
      spikes.push({ mesh: spike, dir, base });
    });
  } else {
    r2 = 20;
    const main = new ea(new Vl(r2, 1), bodyMat);
    main.castShadow = true;
    group.add(main);
    const lumpA = new ea(new Vl(r2 * 0.5, 1), bodyMat);
    lumpA.position.set(r2 * 0.62, r2 * 0.35, r2 * 0.15);
    group.add(lumpA);
    const lumpB = new ea(new Vl(r2 * 0.38, 1), bodyMat);
    lumpB.position.set(-r2 * 0.55, -r2 * 0.3, r2 * 0.3);
    group.add(lumpB);
    const tentacleMat = stdMat("#6d2f79", { roughness: 0.8 });
    const tentacleGeo = new Th(1.6, 3.2, 13, 7);
    for (let i2 = 0; i2 < 4; i2++) {
      const angle = 0.6 + i2 * 1.6;
      const pivot = new xa();
      pivot.name = `tentacle-${i2}`;
      pivot.position.set(Math.cos(angle) * r2 * 0.65, -r2 * 0.7, Math.sin(angle) * r2 * 0.65);
      const arm = new ea(tentacleGeo, tentacleMat);
      arm.position.y = -5.5;
      arm.castShadow = true;
      pivot.add(arm);
      group.add(pivot);
      tentacles.push(pivot);
    }
    const veinMat = stdMat("#e040fb", { roughness: 0.4, emissive: "#e040fb", emissiveIntensity: 0.4 });
    const veinSpots = [
      [r2 * 0.4, r2 * 0.55, r2 * 0.5],
      [-r2 * 0.6, r2 * 0.1, r2 * 0.45],
      [r2 * 0.15, -r2 * 0.35, r2 * 0.8]
    ];
    for (const [vx, vy, vz] of veinSpots) {
      const vein = new ea(SHARED_GEO.nodule, veinMat.clone());
      vein.position.set(vx, vy, vz);
      vein.scale.setScalar(2.2);
      group.add(vein);
      veins.push(vein);
    }
  }
  addEyes(group, r2);
  let wobble = 0;
  let telegraph = 0;
  function update(e2, dt2, opts = {}) {
    const chasing = !!opts.chasing;
    const fx = opts.fx || null;
    const speed = chasing ? 8 : 4.2;
    const target = Math.sin((e2.animTime || 0) * speed) * (chasing ? 0.11 : 0.07);
    wobble += (target - wobble) * Math.min(1, (dt2 || 0.016) * 18);
    if (fx) {
      const t2 = fx.t;
      if (t2 < DEFEAT_SQUASH_TIME) {
        const s2 = t2 / DEFEAT_SQUASH_TIME;
        const depth = fx.kind === "stomp" ? 0.78 : 0.55;
        group.scale.set(1 + 0.45 * s2, 1 - depth * s2, 1 + 0.45 * s2);
        group.rotation.y = fx.kind === "attack" ? s2 * 2.2 : 0;
      } else {
        const p2 = Math.min(1, (t2 - DEFEAT_SQUASH_TIME) / DEFEAT_POOF_TIME);
        const grow = 1 + 0.8 * p2;
        group.scale.set(grow, grow, grow);
        bodyMat.opacity = 1 - p2;
        bodyMat.emissive.setRGB(0.5 * (1 - p2), 0.25 * (1 - p2), 0.5 * (1 - p2));
      }
      return;
    }
    let sxz = 1 - wobble * 0.5;
    let sy = 1 + wobble;
    if (type === "small") {
      const pulse = 1 + Math.sin((e2.animTime || 0) * 3.2) * 0.05;
      sxz *= pulse;
      sy *= pulse;
    } else if (type === "medium") {
      const tTarget = chasing ? 1 : 0;
      telegraph += (tTarget - telegraph) * Math.min(1, (dt2 || 0.016) * 2.8);
      const windup = 1 - telegraph * 0.05;
      sxz *= windup;
      sy *= windup;
      for (const s2 of spikes) {
        const dist = s2.base + telegraph * 4;
        s2.mesh.position.set(s2.dir[0] * dist, s2.dir[1] * dist, s2.dir[2] * dist);
      }
    } else {
      const pulse = 1 + Math.sin((e2.animTime || 0) * 1.8) * 0.04;
      sxz *= pulse;
      sy *= pulse;
      const at2 = e2.animTime || 0;
      tentacles.forEach((pivot, i2) => {
        pivot.rotation.x = Math.sin(at2 * 2.4 + i2 * 1.7) * 0.3;
        pivot.rotation.z = Math.cos(at2 * 2 + i2) * 0.25;
      });
      veins.forEach((vein, i2) => {
        vein.material.emissiveIntensity = 0.35 + 0.3 * Math.sin(at2 * 3 + i2 * 2);
      });
    }
    group.scale.set(sxz, sy, sxz);
    const hasYaw = typeof e2.yaw === "number" && Number.isFinite(e2.yaw);
    if (hasYaw) {
      const targetYaw = e2.yaw;
      let delta = targetYaw - group.rotation.y;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      group.rotation.y += delta * Math.min(1, (dt2 || 0.016) * 8);
      group.rotation.z = wobble * 0.4;
    } else {
      const dir = e2.dir >= 0 ? 1 : -1;
      group.rotation.z = -dir * (chasing ? 0.18 : 0.07) + wobble * 0.4;
      group.rotation.y = 0;
    }
    bodyMat.opacity = 1;
    const glow = chasing ? (0.35 + Math.sin((e2.animTime || 0) * 10) * 0.15) * (0.5 + telegraph * 0.5) : 0;
    bodyMat.emissive.setRGB(glow * 0.55, 0, glow * 0.55);
  }
  return { group, update };
}
var POWERUP_COLORS = {
  szczepionka: "#78e68c",
  tarcza: "#6ec8ff",
  super_leukocyt: "#ffd93b"
};
function createPowerupModel(type) {
  const group = new xa();
  group.name = `powerup-${type}`;
  const color = POWERUP_COLORS[type] || "#ffffff";
  const glowMat = stdMat(color, {
    roughness: 0.35,
    emissive: color,
    emissiveIntensity: 0.55,
    transparent: true
    // pickup pop fades every material
  });
  let liquid = null;
  if (type === "szczepionka") {
    const barrel = new ea(
      new Th(4.4, 4.4, 13, 14),
      stdMat("#eafff0", {
        roughness: 0.15,
        emissive: color,
        emissiveIntensity: 0.2,
        transparent: true,
        opacity: 0.5
      })
    );
    barrel.name = "barrel";
    group.add(barrel);
    liquid = new ea(
      new Th(3.7, 3.7, 8, 12),
      stdMat(color, { roughness: 0.3, emissive: color, emissiveIntensity: 0.5, transparent: true })
    );
    liquid.name = "liquid";
    liquid.position.y = -2;
    group.add(liquid);
    const needle = new ea(
      new Th(0.9, 0.15, 7, 8),
      stdMat("#cfd8dc", { roughness: 0.2, metalness: 0.6, transparent: true })
    );
    needle.name = "needle";
    needle.position.y = 10;
    group.add(needle);
    const plunger = new ea(new Th(5.4, 5.4, 2.4, 14), glowMat);
    plunger.name = "plunger";
    plunger.position.y = -7.6;
    group.add(plunger);
    const stem = new ea(new Th(1.4, 1.4, 4, 8), glowMat);
    stem.name = "stem";
    stem.position.y = -5.4;
    group.add(stem);
    const crossbar = new ea(new sa(9, 1.8, 1.8), glowMat);
    crossbar.name = "crossbar";
    crossbar.position.y = -9.6;
    group.add(crossbar);
    const ringMat = stdMat("#ffffff", { roughness: 0.3, transparent: true, opacity: 0.85 });
    for (const [i2, y2] of [3, 5.2].entries()) {
      const ring = new ea(new Th(4.55, 4.55, 0.5, 14), ringMat);
      ring.name = `graduation-${i2}`;
      ring.position.y = y2;
      group.add(ring);
    }
  } else if (type === "tarcza") {
    const outer = new ea(new Th(13, 13, 3.4, 6), glowMat);
    outer.name = "outer";
    outer.rotation.x = Math.PI / 2;
    group.add(outer);
    const inner = new ea(
      new Th(8, 8, 4.4, 6),
      stdMat("#d9f1ff", { roughness: 0.3, emissive: color, emissiveIntensity: 0.7, transparent: true })
    );
    inner.name = "inner";
    inner.rotation.x = Math.PI / 2;
    group.add(inner);
    const rim = new ea(
      new ql(13.4, 1.15, 6, 6),
      stdMat("#bfe3ff", { roughness: 0.3, emissive: color, emissiveIntensity: 0.8, transparent: true })
    );
    rim.name = "rim";
    rim.rotation.x = Math.PI / 2;
    group.add(rim);
    const emblem = new xa();
    emblem.name = "emblem";
    emblem.position.z = 2.8;
    const emblemMat = stdMat("#ffffff", { roughness: 0.3, emissive: "#ffffff", emissiveIntensity: 0.7, transparent: true });
    const barH = new ea(new sa(5.6, 1.9, 1), emblemMat);
    const barV = new ea(new sa(1.9, 5.6, 1), emblemMat);
    emblem.add(barH, barV);
    group.add(emblem);
  } else {
    const cell = new ea(
      new Ul(9, 18, 14),
      stdMat("#ffffff", {
        roughness: 0.3,
        emissive: color,
        emissiveIntensity: 0.55,
        transparent: true,
        opacity: 0.88
      })
    );
    cell.name = "cell";
    group.add(cell);
    const nucleus = new ea(
      new Ul(4.2, 12, 10),
      stdMat("#b39ddb", { roughness: 0.4, emissive: "#7e57c2", emissiveIntensity: 0.6, transparent: true })
    );
    nucleus.name = "nucleus";
    nucleus.position.set(1.8, 1.2, 1.5);
    group.add(nucleus);
    const blebSpots = [
      [7.2, 3.1, 2.4],
      [-5.8, -4.4, 3.6],
      [1.2, 6.4, -5.2]
    ];
    blebSpots.forEach(([bx, by, bz], i2) => {
      const bleb = new ea(SHARED_GEO.bleb, stdMat("#ffffff", { roughness: 0.35, emissive: color, emissiveIntensity: 0.4, transparent: true }));
      bleb.name = `bleb-${i2}`;
      bleb.position.set(bx, by, bz);
      bleb.scale.setScalar(2.4);
      group.add(bleb);
    });
    const ring = new ea(new ql(13, 1.5, 10, 32), glowMat);
    ring.name = "ring";
    ring.rotation.x = Math.PI / 2.6;
    group.add(ring);
  }
  const faders = [];
  group.traverse((o2) => {
    if (o2.isMesh && o2.material && !faders.some((f2) => f2.mat === o2.material)) {
      faders.push({ mat: o2.material, base: o2.material.opacity });
    }
  });
  function update(elapsed, opts = {}) {
    const t2 = elapsed || 0;
    if (opts && opts.pop != null) {
      const s2 = Math.min(1, opts.pop / POWERUP_POP_TIME);
      group.scale.setScalar(1 + 0.8 * s2);
      for (const f2 of faders) f2.mat.opacity = f2.base * (1 - s2);
      return;
    }
    group.rotation.y = t2 * 1.6;
    const pulse = 0.55 + Math.sin(t2 * 4) * 0.25;
    glowMat.emissiveIntensity = pulse;
    if (type === "szczepionka") {
      liquid.scale.y = 1 + Math.sin(t2 * 3) * 0.06;
      liquid.position.y = -2 + Math.sin(t2 * 3 + 1) * 0.3;
    } else if (type === "tarcza") {
      const emblemMat = group.getObjectByName("emblem");
      if (emblemMat) emblemMat.scale.setScalar(1 + Math.sin(t2 * 4) * 0.06);
      const inner = group.getObjectByName("inner");
      if (inner) inner.scale.setScalar(1 + Math.sin(t2 * 3) * 0.04);
    } else {
      const ring = group.getObjectByName("ring");
      if (ring) ring.rotation.z = Math.sin(t2 * 1.3) * 0.3;
      const cell = group.getObjectByName("cell");
      if (cell) cell.scale.setScalar(1 + Math.sin(t2 * 2.6) * 0.05);
      const nucleus = group.getObjectByName("nucleus");
      if (nucleus) {
        nucleus.position.x = 1.8 + Math.sin(t2 * 1.5) * 0.8;
        nucleus.position.y = 1.2 + Math.cos(t2 * 1.2) * 0.6;
      }
    }
  }
  return { group, update };
}

// src/levels3d.js
var TRANSITION_DURATION = 0.7;
function transitionEase(t2) {
  const x2 = Math.min(1, Math.max(0, t2));
  return 1 - Math.pow(1 - x2, 3);
}
function seedFrom(str) {
  let h2 = 2166136261;
  for (let i2 = 0; i2 < str.length; i2++) {
    h2 ^= str.charCodeAt(i2);
    h2 = Math.imul(h2, 16777619);
  }
  return h2 >>> 0;
}
function mulberry32(seed) {
  let a2 = seed >>> 0;
  return function() {
    a2 = a2 + 1831565813 | 0;
    let t2 = Math.imul(a2 ^ a2 >>> 15, 1 | a2);
    t2 = t2 + Math.imul(t2 ^ t2 >>> 7, 61 | t2) ^ t2;
    return ((t2 ^ t2 >>> 14) >>> 0) / 4294967296;
  };
}
var DEFAULT_THEME = {
  id: "default",
  name: "\u2014",
  bg: "#0b1020",
  farBg: "#111c3a",
  fog: { color: "#111c3a", near: 520, far: 2900 },
  ambient: { color: "#bfd4ff", intensity: 0.55 },
  sun: { color: "#ffffff", intensity: 1.5 },
  platform: { color: "#6b5a8e", roughness: 0.92 },
  accent: "#8f6bb5",
  pulse() {
    return 0;
  }
};
function heartbeat(t2) {
  const period = 0.92;
  const ph2 = (t2 % period + period) % period;
  const thump = (center, width, amp) => amp * Math.exp(-((ph2 - center) * (ph2 - center)) / (2 * width * width));
  return Math.min(1, thump(0.1, 0.05, 1) + thump(0.34, 0.065, 0.55));
}
var ORGAN_THEMES = {
  // Naczynia — the inside of a blood vessel: warm crimson tube, drifting red
  // blood cells, segmented vessel rings in the depth.
  naczynia: {
    id: "naczynia",
    name: "Naczynia",
    bg: "#2a070d",
    farBg: "#1a040a",
    fog: { color: "#3d0a14", near: 480, far: 2600 },
    ambient: { color: "#ff9d8a", intensity: 0.5 },
    sun: { color: "#ffb08a", intensity: 1.35 },
    platform: { color: "#94404f", roughness: 0.9 },
    accent: "#ff5a5a",
    pulse() {
      return 0;
    }
  },
  // Serce — heart chambers: dark maroon muscle, valve rings pulsing open/closed
  // with a lub-dub beat that also modulates the scene light.
  serce: {
    id: "serce",
    name: "Serce",
    bg: "#1c0616",
    farBg: "#120310",
    fog: { color: "#33091f", near: 480, far: 2600 },
    ambient: { color: "#e08ab0", intensity: 0.45 },
    sun: { color: "#ff6b81", intensity: 1.5 },
    platform: { color: "#8a2f55", roughness: 0.85 },
    accent: "#ff2d55",
    pulse: heartbeat
  },
  // Płuca — airy lung tissue: cool teal haze, branching bronchi, grape-like
  // alveoli clusters breathing and oxygen bubbles rising.
  pluca: {
    id: "pluca",
    name: "P\u0142uca",
    bg: "#0d2130",
    farBg: "#081724",
    fog: { color: "#16405a", near: 560, far: 3100 },
    ambient: { color: "#bfe8ff", intensity: 0.65 },
    sun: { color: "#dff3ff", intensity: 1.2 },
    platform: { color: "#4f8fa3", roughness: 0.88 },
    accent: "#ff9ec4",
    pulse() {
      return 0;
    }
  }
};
var THEME_ID_ALIASES = { "p\u0142uca": "pluca" };
function getTheme(levelId) {
  return ORGAN_THEMES[THEME_ID_ALIASES[levelId] || levelId] || DEFAULT_THEME;
}
function stdMat2(color, opts = {}) {
  return new Ql({ color, roughness: 0.75, ...opts });
}
function addBackdrop(far, theme, worldW) {
  const backdrop = new ea(
    new El(worldW + 6e3, WORLD_H + 2400),
    new fn({ color: theme.farBg })
  );
  backdrop.position.set(worldW / 2, -WORLD_H / 2, -900);
  backdrop.name = "organ-backdrop";
  far.add(backdrop);
}
function buildNaczynia(far, mid, near, worldW, rnd, updaters) {
  const ringMat = stdMat2("#5a1220", { roughness: 0.95 });
  for (let i2 = 0; i2 < 7; i2++) {
    const ring = new ea(
      new ql(540 + rnd() * 180, 44 + rnd() * 18, 10, 26),
      ringMat
    );
    ring.position.set(
      (i2 + 0.5) / 7 * worldW + (rnd() - 0.5) * 160,
      -WORLD_H / 2 + (rnd() - 0.5) * 260,
      -320 - rnd() * 280
    );
    ring.rotation.z = rnd() * Math.PI;
    ring.name = `vessel-ring-${i2}`;
    const base = ring.rotation.z;
    const spin = (rnd() - 0.5) * 0.12;
    updaters.push((elapsed) => {
      ring.rotation.z = base + elapsed * spin;
    });
    far.add(ring);
  }
  const rbcMat = stdMat2("#e04a3a", { roughness: 0.5, emissive: "#5a0f08" });
  const span = worldW + 500;
  for (let i2 = 0; i2 < 14; i2++) {
    const cell = new ea(new Ul(13, 14, 10), rbcMat);
    cell.scale.set(1, 0.38, 1);
    const baseX = rnd() * span;
    const baseY = -120 - rnd() * (WORLD_H - 240);
    const z2 = -70 - rnd() * 200;
    const speed = 14 + rnd() * 22;
    cell.position.set(baseX, baseY, z2);
    cell.name = `rbc-${i2}`;
    updaters.push((elapsed) => {
      cell.position.x = ((baseX + elapsed * speed) % span + span) % span - 250;
      cell.position.y = baseY + Math.sin(elapsed * 0.9 + i2) * 12;
      cell.rotation.y = elapsed * 0.8 + i2;
      cell.rotation.x = 0.35 + Math.sin(elapsed * 0.6 + i2 * 2) * 0.2;
    });
    mid.add(cell);
  }
  const plasmaMat = stdMat2("#f2e3c2", {
    roughness: 0.4,
    emissive: "#40351a",
    transparent: true,
    opacity: 0.7
  });
  for (let i2 = 0; i2 < 18; i2++) {
    const mote = new ea(new Ul(2.5 + rnd() * 2.5, 8, 6), plasmaMat);
    const baseX = rnd() * span;
    const baseY = -140 - rnd() * (WORLD_H - 280);
    const z2 = -60 - rnd() * 180;
    const speed = 6 + rnd() * 10;
    mote.position.set(baseX, baseY, z2);
    mote.name = `plasma-${i2}`;
    updaters.push((elapsed) => {
      mote.position.x = ((baseX + elapsed * speed) % span + span) % span - 250;
      mote.position.y = baseY + Math.sin(elapsed * 0.6 + i2 * 1.3) * 9;
    });
    mid.add(mote);
  }
  const ridgeMat = stdMat2("#4a0e1c", { roughness: 0.95 });
  for (let i2 = 0; i2 < 4; i2++) {
    const ridge = new ea(new sa(180 + rnd() * 120, 60 + rnd() * 40, 26), ridgeMat);
    ridge.position.set(
      (i2 + 0.5) / 4 * worldW + (rnd() - 0.5) * 200,
      i2 % 2 === 0 ? -WORLD_H + 40 + rnd() * 30 : -60 - rnd() * 40,
      -50 - rnd() * 40
    );
    ridge.rotation.z = (rnd() - 0.5) * 0.4;
    ridge.name = `vessel-ridge-${i2}`;
    near.add(ridge);
  }
}
function buildSerce(far, mid, near, worldW, rnd, updaters) {
  const chamberMat = stdMat2("#4a0f26", { roughness: 0.92 });
  for (let i2 = 0; i2 < 4; i2++) {
    const chamber = new ea(new Ul(250 + rnd() * 190, 20, 16), chamberMat);
    chamber.position.set(
      (i2 + 0.5) / 4 * worldW + (rnd() - 0.5) * 220,
      -WORLD_H / 2 + (rnd() - 0.5) * 300,
      -380 - rnd() * 260
    );
    chamber.scale.z = 0.55;
    chamber.name = `chamber-${i2}`;
    far.add(chamber);
  }
  const fiberMat = stdMat2("#61183a", { roughness: 0.9 });
  for (let i2 = 0; i2 < 5; i2++) {
    const fiber = new ea(new sa(420 + rnd() * 260, 26 + rnd() * 16, 20), fiberMat);
    fiber.position.set(
      (i2 + 0.5) / 5 * worldW + (rnd() - 0.5) * 180,
      -140 - rnd() * (WORLD_H - 260),
      -300 - rnd() * 220
    );
    fiber.rotation.z = (rnd() - 0.5) * 0.7;
    fiber.name = `fiber-${i2}`;
    far.add(fiber);
  }
  const valveMat = stdMat2("#c2405e", { roughness: 0.55, emissive: "#3d0a18" });
  const chordaMat = stdMat2("#d9a0b4", { roughness: 0.6 });
  for (let i2 = 0; i2 < 3; i2++) {
    const vx = (i2 + 0.5) / 3 * worldW + (rnd() - 0.5) * 140;
    const vy = i2 % 2 === 0 ? -WORLD_H + 90 + rnd() * 80 : -140 - rnd() * 90;
    const vz = -90 - rnd() * 130;
    const valveR = 92 + rnd() * 48;
    const valve = new ea(new ql(valveR, 15 + rnd() * 6, 10, 30), valveMat);
    valve.position.set(vx, vy, vz);
    valve.name = `valve-${i2}`;
    const phase = i2 * 0.31;
    updaters.push((elapsed) => {
      const beat = heartbeat(elapsed + phase);
      const s2 = 1 + 0.16 * beat;
      valve.scale.set(s2, s2, 1);
      valveMat.emissiveIntensity = 0.35 + 0.95 * beat;
    });
    mid.add(valve);
    if (i2 % 2 === 0) {
      const floorY = -WORLD_H + 30;
      const topY = vy - valveR * 0.7;
      const len = Math.max(40, topY - floorY);
      for (let c2 = 0; c2 < 3; c2++) {
        const chord = new ea(new Th(1.6, 2.6, len, 6), chordaMat);
        const dx = (c2 - 1) * (valveR * 0.45);
        chord.position.set(vx + dx, floorY + len / 2, vz + (rnd() - 0.5) * 20);
        const tilt = (rnd() - 0.5) * 0.16;
        chord.rotation.z = tilt;
        chord.name = `chorda-${i2}-${c2}`;
        updaters.push((elapsed) => {
          const sway = Math.sin(elapsed * 1.7 + i2 + c2) * 0.05 * (0.4 + heartbeat(elapsed + phase));
          chord.rotation.z = tilt + sway;
        });
        mid.add(chord);
      }
    }
  }
  const papillaryMat = stdMat2("#7c2444", { roughness: 0.8 });
  for (let i2 = 0; i2 < 3; i2++) {
    const muscle = new ea(new zh(16 + rnd() * 8, 52 + rnd() * 20, 8), papillaryMat);
    muscle.position.set(
      (i2 + 0.5) / 3 * worldW + (rnd() - 0.5) * 120,
      -WORLD_H + 60 + rnd() * 60,
      -60 - rnd() * 90
    );
    muscle.rotation.z = Math.PI + (rnd() - 0.5) * 0.4;
    muscle.name = `papillary-${i2}`;
    mid.add(muscle);
  }
  const foldMat = stdMat2("#5a1230", { roughness: 0.9 });
  for (let i2 = 0; i2 < 3; i2++) {
    const fold = new ea(new Ul(60 + rnd() * 40, 12, 10), foldMat);
    fold.scale.set(1.5, 0.8, 0.45);
    fold.position.set(
      (i2 + 0.5) / 3 * worldW + (rnd() - 0.5) * 220,
      i2 % 2 === 0 ? -WORLD_H + 60 + rnd() * 40 : -80 - rnd() * 60,
      -50 - rnd() * 40
    );
    fold.name = `tissue-fold-${i2}`;
    near.add(fold);
  }
}
function buildPluca(far, mid, near, worldW, rnd, updaters) {
  const bronchusMat = stdMat2("#d98aa0", { roughness: 0.8 });
  function branch(x2, y2, z2, len, angle, depth) {
    const seg = new ea(new Th(len * 0.055, len * 0.085, len, 8), bronchusMat);
    seg.position.set(x2 + Math.sin(angle) * len / 2, y2 + Math.cos(angle) * len / 2, z2);
    seg.rotation.z = -angle;
    seg.name = `bronchus-${depth}`;
    far.add(seg);
    if (depth <= 0) return;
    const spread = 0.42 + rnd() * 0.3;
    branch(x2 + Math.sin(angle) * len, y2 + Math.cos(angle) * len, z2, len * 0.62, angle - spread, depth - 1);
    branch(x2 + Math.sin(angle) * len, y2 + Math.cos(angle) * len, z2, len * 0.62, angle + spread, depth - 1);
  }
  for (let i2 = 0; i2 < 3; i2++) {
    branch(
      (i2 + 0.5) / 3 * worldW + (rnd() - 0.5) * 160,
      -WORLD_H + 40,
      -330 - rnd() * 120,
      300 + rnd() * 90,
      (rnd() - 0.5) * 0.3,
      3
    );
  }
  const alveolusMat = stdMat2("#ff9ec4", { roughness: 0.55, emissive: "#4a1025" });
  for (let c2 = 0; c2 < 6; c2++) {
    const cluster = new xa();
    cluster.name = `alveoli-${c2}`;
    const cx = (c2 + 0.5) / 6 * worldW + (rnd() - 0.5) * 140;
    const cy = -220 - rnd() * 380;
    const cz = -90 - rnd() * 190;
    const n2 = 6 + Math.floor(rnd() * 4);
    for (let i2 = 0; i2 < n2; i2++) {
      const sac = new ea(new Ul(10 + rnd() * 10, 12, 10), alveolusMat);
      const a2 = i2 / n2 * Math.PI * 2;
      sac.position.set(Math.cos(a2) * 16, Math.sin(a2) * 16, (rnd() - 0.5) * 14);
      cluster.add(sac);
    }
    cluster.position.set(cx, cy, cz);
    const phase = rnd() * Math.PI * 2;
    updaters.push((elapsed) => {
      const s2 = 1 + 0.06 * Math.sin(elapsed * 1.3 + phase);
      cluster.scale.set(s2, s2, s2);
    });
    mid.add(cluster);
  }
  const bubbleMat = stdMat2("#bfe9ff", {
    roughness: 0.2,
    emissive: "#1a3a4a",
    transparent: true,
    opacity: 0.55
  });
  for (let i2 = 0; i2 < 16; i2++) {
    const bubble = new ea(new Ul(4 + rnd() * 5, 10, 8), bubbleMat);
    const baseX = rnd() * worldW;
    const offset = rnd() * 800;
    const speed = 26 + rnd() * 30;
    bubble.position.set(baseX, -760, -50 - rnd() * 190);
    bubble.name = `bubble-${i2}`;
    updaters.push((elapsed) => {
      bubble.position.y = -760 + ((elapsed * speed + offset) % 800 + 800) % 800;
      bubble.position.x = baseX + Math.sin(elapsed * 0.7 + i2) * 14;
    });
    mid.add(bubble);
  }
  const membraneMat = stdMat2("#8fd4e6", {
    roughness: 0.9,
    transparent: true,
    opacity: 0.16,
    side: p
  });
  const membranes = [];
  for (let i2 = 0; i2 < 3; i2++) {
    const membrane = new ea(
      new El(640 + rnd() * 320, 460 + rnd() * 220),
      membraneMat
    );
    membrane.position.set(
      (i2 + 0.5) / 3 * worldW + (rnd() - 0.5) * 200,
      -WORLD_H / 2 + (rnd() - 0.5) * 200,
      -540 - rnd() * 160
    );
    membrane.rotation.z = (rnd() - 0.5) * 0.3;
    membrane.name = `membrane-${i2}`;
    membranes.push(membrane);
    far.add(membrane);
  }
  updaters.push((elapsed) => {
    const b2 = Math.sin(elapsed * 0.9);
    membraneMat.opacity = 0.13 + 0.05 * (0.5 + 0.5 * b2);
    for (let i2 = 0; i2 < membranes.length; i2++) {
      const s2 = 1 + 0.03 * Math.sin(elapsed * 0.9 + i2 * 0.7);
      membranes[i2].scale.set(s2, s2, 1);
    }
  });
  const wispMat = stdMat2("#f6c9d8", { roughness: 0.5, transparent: true, opacity: 0.5 });
  for (let i2 = 0; i2 < 4; i2++) {
    const wisp = new ea(new Ul(9 + rnd() * 7, 10, 8), wispMat);
    wisp.scale.set(1.6, 0.7, 0.8);
    const baseX = rnd() * worldW;
    const baseY = -200 - rnd() * (WORLD_H - 380);
    wisp.position.set(baseX, baseY, -45 - rnd() * 45);
    wisp.name = `wisp-${i2}`;
    updaters.push((elapsed) => {
      wisp.position.x = baseX + Math.sin(elapsed * 0.5 + i2 * 1.7) * 30;
      wisp.position.y = baseY + Math.sin(elapsed * 0.8 + i2) * 16;
    });
    near.add(wisp);
  }
}
function createOrganWorld(level, theme = getTheme(level && level.id)) {
  const group = new xa();
  group.name = "organ-world";
  const far = new xa();
  far.name = "organ-far";
  const mid = new xa();
  mid.name = "organ-mid";
  const near = new xa();
  near.name = "organ-near";
  group.add(far, mid, near);
  const worldW = level && level.worldW || 2400;
  const rnd = mulberry32(seedFrom(theme.id));
  const updaters = [];
  addBackdrop(far, theme, worldW);
  if (theme.id === "naczynia") buildNaczynia(far, mid, near, worldW, rnd, updaters);
  else if (theme.id === "serce") buildSerce(far, mid, near, worldW, rnd, updaters);
  else if (theme.id === "pluca") buildPluca(far, mid, near, worldW, rnd, updaters);
  return {
    group,
    far,
    mid,
    near,
    update(elapsed) {
      const t2 = Number.isFinite(elapsed) ? elapsed : 0;
      for (let i2 = 0; i2 < updaters.length; i2++) updaters[i2](t2);
    },
    dispose() {
      group.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m2) => m2.dispose());
          else obj.material.dispose();
        }
      });
    }
  };
}

// src/render3d.js
var FOV_DEG = 50;
var BG_COLOR = "#0b1020";
var PARALLAX_FAR = 0.1;
var PARALLAX_MID = 0.045;
var PARALLAX_NEAR = 0.02;
var TRANSITION_DOLLY = 0.25;
var WEBGL_FALLBACK_MESSAGE = "WebGL jest niedost\u0119pny w tej przegl\u0105darce \u2014 Franek dzia\u0142a w trybie 2D.";
var CONTEXT_LOST_MESSAGE = "Utracono kontekst WebGL \u2014 gra wstrzymana do momentu przywr\xF3cenia\u2026";
function levelY(y2d, scene3d, h2 = 0) {
  return scene3d ? heightOf(y2d) - h2 / 2 : -(y2d + h2 / 2);
}
function fitDistance(boardH, fovDeg = FOV_DEG) {
  return boardH / 2 / Math.tan(fovDeg / 2 * (Math.PI / 180));
}
function showNotice(glCanvas, text) {
  const parent = glCanvas.parentElement;
  if (!parent) return null;
  let notice = parent.querySelector(".cf3d-notice");
  if (!notice) {
    notice = document.createElement("div");
    notice.className = "cf3d-notice";
    notice.setAttribute(
      "style",
      "position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:5;padding:6px 14px;border-radius:10px;font:600 13px system-ui,sans-serif;color:#fff;background:rgba(15,23,42,0.82);border:1px solid rgba(148,163,184,0.35);pointer-events:none;max-width:90%;text-align:center;"
    );
    parent.appendChild(notice);
  }
  notice.textContent = text;
  return notice;
}
function hideNotice(glCanvas) {
  const notice = glCanvas.parentElement && glCanvas.parentElement.querySelector(".cf3d-notice");
  if (notice) notice.remove();
}
function createRender3D(glCanvas) {
  if (typeof document === "undefined" || !glCanvas) return { ok: false, reason: "no canvas" };
  let renderer;
  try {
    renderer = new Ua({ canvas: glCanvas, antialias: true });
  } catch (err) {
    showNotice(glCanvas, WEBGL_FALLBACK_MESSAGE);
    return { ok: false, reason: String(err && err.message || err) };
  }
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = l;
  renderer.toneMapping = et;
  renderer.toneMappingExposure = 1.15;
  const scene = new Sa();
  scene.background = new pn(BG_COLOR);
  scene.fog = new Ma(DEFAULT_THEME.fog.color, DEFAULT_THEME.fog.near, DEFAULT_THEME.fog.far);
  const camera = new pa(FOV_DEG, 1, 1, 6e3);
  const ambient = new tu(12571903, 0.55);
  scene.add(ambient);
  const hemi = new Uc(12571903, 7035534, 0.4);
  scene.add(hemi);
  const dirLight = new Kc(16777215, 1.5);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(1024, 1024);
  dirLight.shadow.camera.near = 1;
  dirLight.shadow.camera.far = 1600;
  scene.add(dirLight);
  scene.add(dirLight.target);
  const platformMat = new Ql({ color: "#6b5a8e", roughness: 0.92 });
  const leukocyteMat = new Ql({
    color: "#ffffff",
    roughness: 0.35,
    emissive: "#8fb8ff",
    // cool inner glow (#267) — pulsing in sync() below
    emissiveIntensity: 0.6
  });
  const goalMat = new Ql({
    color: "#ffd93b",
    roughness: 0.4,
    emissive: "#7a5f00"
  });
  const poleMat = new Ql({ color: "#6b5a8e", roughness: 0.9 });
  const flagIdleMat = new Ql({ color: "#8f6bb5", roughness: 0.8 });
  const flagActiveMat = new Ql({ color: "#ffd93b", roughness: 0.6 });
  const franekModel = createFranekModel();
  const franekMesh = franekModel.group;
  scene.add(franekMesh);
  const fx3d = createEffects3D(scene);
  let levelGroup = null;
  let platformMeshes = [];
  let worldW = 0;
  let organWorld = null;
  let currentTheme = DEFAULT_THEME;
  let transitionT = TRANSITION_DURATION;
  let bgFrom = new pn(BG_COLOR);
  let bgTo = new pn(BG_COLOR);
  let leukocyteMeshes = [];
  let powerupModels = [];
  let powerupPopAt = [];
  let enemyModels = [];
  let enemyPrevAlive = [];
  let enemyDefeatAt = [];
  let checkpointFlags = [];
  let goalMesh = null;
  let bossMesh = null;
  let bossRingMesh = null;
  let lastActiveCheckpoint = -2;
  let boardW = 1;
  let boardH = 1;
  let hidden = false;
  let lost = false;
  let disposed = false;
  let prevCollected = /* @__PURE__ */ new Set();
  let prevPowerups = /* @__PURE__ */ new Set();
  let prevHurtSeq = 0;
  let camSmooth = null;
  function disposeGroup(group) {
    if (!group) return;
    group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
    });
    scene.remove(group);
  }
  function setLevel(level, enemies, opts = {}) {
    const platformDepth = Number(opts.depth) > 0 ? Number(opts.depth) : 26;
    const scene3d = !!opts.scene3d;
    const w3 = opts.world && opts.world.terrain ? opts.world : null;
    disposeGroup(levelGroup);
    levelGroup = new xa();
    worldW = level.worldW || 2400;
    leukocyteMeshes = [];
    powerupModels = [];
    powerupPopAt = [];
    enemyModels = [];
    enemyPrevAlive = [];
    enemyDefeatAt = [];
    checkpointFlags = [];
    goalMesh = null;
    bossMesh = null;
    bossRingMesh = null;
    lastActiveCheckpoint = -2;
    if (organWorld) {
      levelGroup.remove(organWorld.group);
      organWorld.dispose();
      organWorld = null;
    }
    bgFrom.copy(scene.background);
    currentTheme = getTheme(level.id);
    bgTo.set(currentTheme.bg);
    scene.fog.color.set(currentTheme.fog.color);
    scene.fog.near = currentTheme.fog.near;
    scene.fog.far = currentTheme.fog.far;
    ambient.color.set(currentTheme.ambient.color);
    ambient.intensity = currentTheme.ambient.intensity;
    hemi.color.set(currentTheme.ambient.color);
    hemi.groundColor.set(currentTheme.platform.color);
    hemi.intensity = currentTheme.ambient.intensity * 0.7;
    dirLight.color.set(currentTheme.sun.color);
    platformMat.color.set(currentTheme.platform.color);
    platformMat.roughness = currentTheme.platform.roughness;
    organWorld = createOrganWorld(level, currentTheme);
    levelGroup.add(organWorld.group);
    transitionT = 0;
    camSmooth = null;
    prevCollected = /* @__PURE__ */ new Set();
    prevPowerups = /* @__PURE__ */ new Set();
    platformMeshes = [];
    if (w3) {
      const t2 = w3.terrain;
      const segX = Math.min(160, Math.max(24, Math.round(t2.worldW / 24)));
      const segZ = Math.min(48, Math.max(8, Math.round(t2.worldD / 24)));
      const terrainGeo = new El(t2.worldW, t2.worldD, segX, segZ);
      terrainGeo.rotateX(-Math.PI / 2);
      const pos = terrainGeo.attributes.position;
      for (let i2 = 0; i2 < pos.count; i2 += 1) {
        pos.setY(i2, t2.height(pos.getX(i2) + t2.worldW / 2, pos.getZ(i2)));
      }
      terrainGeo.computeVertexNormals();
      const terrainMesh = new ea(terrainGeo, platformMat);
      terrainMesh.position.set(t2.worldW / 2, 0, 0);
      terrainMesh.receiveShadow = true;
      levelGroup.add(terrainMesh);
      for (const o2 of w3.obstacles) {
        const mesh = new ea(
          new sa(o2.maxX - o2.minX, o2.maxY - o2.minY, o2.maxZ - o2.minZ),
          platformMat
        );
        mesh.position.set((o2.minX + o2.maxX) / 2, (o2.minY + o2.maxY) / 2, (o2.minZ + o2.maxZ) / 2);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        levelGroup.add(mesh);
        platformMeshes.push(mesh);
      }
    } else {
      for (const p2 of level.platforms) {
        const mesh = new ea(new sa(p2.w, p2.h, platformDepth), platformMat);
        mesh.position.set(p2.x + p2.w / 2, levelY(p2.y, scene3d, p2.h), 0);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        levelGroup.add(mesh);
        platformMeshes.push(mesh);
      }
    }
    const leukocyteGeo = new Ul(11, 20, 16);
    const leukSrc = w3 ? w3.leukocytes : level.leukocytes.map((l2) => ({ x: l2.x, y: levelY(l2.y, scene3d), z: 6 }));
    for (const l2 of leukSrc) {
      const mesh = new ea(leukocyteGeo, leukocyteMat);
      mesh.position.set(l2.x, l2.y, l2.z);
      mesh.userData.baseY = l2.y;
      levelGroup.add(mesh);
      leukocyteMeshes.push(mesh);
    }
    if (w3) {
      for (const c2 of w3.checkpoints) {
        const pole = new ea(new Th(3, 3, 90, 10), poleMat);
        pole.position.set(c2.x, c2.y + 45, c2.z);
        pole.castShadow = true;
        levelGroup.add(pole);
        const flag = new ea(new zh(13, 22, 4), flagIdleMat);
        flag.rotation.z = -Math.PI / 2;
        flag.position.set(c2.x + 14, c2.y + 78, c2.z);
        levelGroup.add(flag);
        checkpointFlags.push(flag);
      }
    } else {
      for (const c2 of level.checkpoints) {
        const pole = new ea(new Th(3, 3, c2.h, 10), poleMat);
        pole.position.set(c2.x + c2.w / 2, levelY(c2.y, scene3d, c2.h), 4);
        pole.castShadow = true;
        levelGroup.add(pole);
        const flag = new ea(new zh(13, 22, 4), flagIdleMat);
        flag.rotation.z = -Math.PI / 2;
        flag.position.set(c2.x + c2.w / 2 + 14, levelY(c2.y + 8, scene3d), 4);
        levelGroup.add(flag);
        checkpointFlags.push(flag);
      }
    }
    if (w3) {
      if (w3.goal) {
        goalMesh = new ea(new ql(34, 7, 12, 40), goalMat);
        goalMesh.position.set(w3.goal.x, w3.goal.y, w3.goal.z);
        levelGroup.add(goalMesh);
      }
    } else if (level.goal) {
      goalMesh = new ea(new ql(34, 7, 12, 40), goalMat);
      goalMesh.position.set(
        level.goal.x + level.goal.w / 2,
        levelY(level.goal.y, scene3d, level.goal.h),
        6
      );
      levelGroup.add(goalMesh);
    }
    const puSrc = w3 ? w3.powerups : (level.powerups || []).map((p2) => ({ ...p2, y: levelY(p2.y, scene3d), z: 6 }));
    for (const p2 of puSrc) {
      const model = createPowerupModel(p2.type);
      model.group.position.set(p2.x, p2.y, p2.z);
      model.group.userData.baseY = p2.y;
      levelGroup.add(model.group);
      powerupModels.push(model);
      powerupPopAt.push(-1);
    }
    for (const e2 of enemies) {
      const model = createTumourModel(e2.type);
      if (scene3d) model.group.position.set(e2.x, e2.y, e2.z || 0);
      else model.group.position.set(e2.x, -e2.y, 0);
      levelGroup.add(model.group);
      enemyModels.push(model);
      enemyPrevAlive.push(!!e2.alive);
      enemyDefeatAt.push(-1);
    }
    scene.add(levelGroup);
  }
  function sync(state) {
    if (!levelGroup) return;
    const { franek, enemies, collected, collectedPowerups, activeCheckpoint, elapsed } = state;
    const scene3d = !!state.scene3d;
    const cam3d = state.cam3d || null;
    const boss = state.boss || null;
    const dt2 = Number.isFinite(state.dt) && state.dt > 0 ? Math.min(state.dt, 0.1) : 0.016;
    if (scene3d) franekMesh.position.set(franek.x, franek.y, franek.z || 0);
    else franekMesh.position.set(franek.x, -franek.y, 0);
    franekModel.update(franek, dt2, { scene3d });
    for (let i2 = 0; i2 < enemyModels.length; i2++) {
      const e2 = enemies[i2];
      const model = enemyModels[i2];
      if (!e2) {
        model.group.visible = false;
        continue;
      }
      if (enemyPrevAlive[i2] && !e2.alive) {
        enemyDefeatAt[i2] = elapsed;
        fx3d.burst(e2.x, scene3d ? e2.y : -e2.y, e2.lastDefeat === "stomp" ? "stomp" : "attack");
      }
      enemyPrevAlive[i2] = !!e2.alive;
      let fx = null;
      if (!e2.alive && enemyDefeatAt[i2] >= 0) {
        const t2 = elapsed - enemyDefeatAt[i2];
        if (t2 < DEFEAT_FX_DURATION) fx = { t: t2, kind: e2.lastDefeat || "attack" };
      }
      model.group.visible = !!e2.alive || !!fx;
      if (scene3d) model.group.position.set(e2.x, e2.y, e2.z || 0);
      else model.group.position.set(e2.x, -e2.y, 0);
      model.update(e2, dt2, { chasing: !!e2.chasing, fx });
    }
    for (let i2 = 0; i2 < leukocyteMeshes.length; i2++) {
      const mesh = leukocyteMeshes[i2];
      mesh.visible = !collected.has(i2);
      if (mesh.visible) mesh.position.y = mesh.userData.baseY + Math.sin(elapsed * 3 + i2) * 4;
      if (!prevCollected.has(i2) && collected.has(i2)) {
        fx3d.burst(mesh.position.x, mesh.position.y, "leukocyte");
        prevCollected.add(i2);
      }
    }
    for (let i2 = 0; i2 < powerupModels.length; i2++) {
      const model = powerupModels[i2];
      const mesh = model.group;
      if (!prevPowerups.has(i2) && collectedPowerups.has(i2)) {
        fx3d.burst(mesh.position.x, mesh.position.y, "powerup");
        prevPowerups.add(i2);
        powerupPopAt[i2] = elapsed;
      }
      const popT = powerupPopAt[i2] >= 0 ? elapsed - powerupPopAt[i2] : -1;
      if (popT >= 0 && popT < POWERUP_POP_TIME) {
        mesh.visible = true;
        mesh.position.y = mesh.userData.baseY + popT / POWERUP_POP_TIME * 8;
        model.update(elapsed, { pop: popT });
      } else {
        if (popT >= POWERUP_POP_TIME) powerupPopAt[i2] = -1;
        mesh.visible = !collectedPowerups.has(i2);
        if (mesh.visible) {
          mesh.position.y = mesh.userData.baseY + Math.sin(elapsed * 3 + i2 * 2) * 4;
          model.update(elapsed);
        }
      }
    }
    leukocyteMat.emissiveIntensity = 0.55 + 0.3 * Math.sin(elapsed * 4);
    const hurtSeq = Number(state.hurtSeq) || 0;
    if (hurtSeq !== prevHurtSeq) {
      prevHurtSeq = hurtSeq;
      fx3d.addTrauma(0.85);
      fx3d.burst(franek.x, scene3d ? franek.y : -franek.y, "hurt");
    }
    if (boss && !bossMesh) {
      bossMesh = new ea(
        new Ul(1, 24, 18),
        new Ql({
          color: 1709104,
          emissive: 10128639,
          emissiveIntensity: 0.5,
          roughness: 0.4
        })
      );
      levelGroup.add(bossMesh);
      bossRingMesh = new ea(
        new ql(1, 0.06, 10, 48),
        new fn({ color: 16731469, transparent: true, opacity: 0.85 })
      );
      bossRingMesh.rotation.x = -Math.PI / 2;
      levelGroup.add(bossRingMesh);
    }
    if (bossMesh) {
      if (!boss || !boss.alive) {
        bossMesh.visible = false;
        if (bossRingMesh) bossRingMesh.visible = false;
      } else {
        bossMesh.visible = true;
        const bossZ = scene3d ? boss.z || 0 : 0;
        bossMesh.position.set(boss.x, scene3d ? heightOf(boss.y) : -boss.y, bossZ);
        const pulse = 1 + Math.sin(elapsed * 3) * 0.05;
        bossMesh.scale.set(boss.hw * pulse, boss.hh * pulse, boss.hw * pulse);
        if (bossRingMesh) {
          const winding = boss.state === "telegraph" || boss.state === "attack";
          bossRingMesh.visible = winding;
          if (winding) {
            const grow = boss.state === "telegraph" ? 1 - Math.max(0, boss.stateT) / 1.3 : 1;
            const ringR = boss.hw * (1.4 + 2.2 * grow);
            bossRingMesh.position.set(boss.x, 2, bossZ);
            bossRingMesh.scale.set(ringR, ringR, 1);
            bossRingMesh.material.opacity = 0.5 + 0.4 * Math.abs(Math.sin(elapsed * 16));
          }
        }
        const mat = bossMesh.material;
        if (boss.state === "telegraph") {
          mat.emissive.set(16731469);
          mat.emissiveIntensity = 0.8 + 0.6 * Math.sin(elapsed * 24);
        } else if (boss.vulnerable) {
          mat.emissive.set(16767291);
          mat.emissiveIntensity = 0.9;
        } else if (boss.hitFlash > 0) {
          mat.emissive.set(16777215);
          mat.emissiveIntensity = 1.2;
        } else {
          mat.emissive.set(10128639);
          mat.emissiveIntensity = 0.5;
        }
      }
    }
    if (goalMesh) {
      const pulse = 1 + Math.sin(elapsed * 4) * 0.12;
      goalMesh.scale.set(pulse, pulse, 1);
      goalMesh.rotation.z = elapsed * 0.8;
    }
    let cx;
    let cy;
    if (scene3d && cam3d) {
      cx = franek.x;
      cy = 0;
      fx3d.update(dt2, elapsed);
      const shake2 = fx3d.offset(elapsed);
      if (organWorld) {
        organWorld.update(elapsed);
        organWorld.far.position.x = cx * PARALLAX_FAR;
        organWorld.mid.position.x = cx * PARALLAX_MID;
        if (organWorld.near) organWorld.near.position.x = cx * PARALLAX_NEAR;
      }
      dirLight.intensity = currentTheme.sun.intensity * (1 + 0.35 * currentTheme.pulse(elapsed));
      if (activeCheckpoint !== lastActiveCheckpoint) {
        lastActiveCheckpoint = activeCheckpoint;
        checkpointFlags.forEach((flag, i2) => {
          flag.material = i2 <= activeCheckpoint ? flagActiveMat : flagIdleMat;
        });
      }
      transitionT += dt2;
      const eased2 = transitionEase(Math.min(1, transitionT / TRANSITION_DURATION));
      if (eased2 < 1) scene.background.lerpColors(bgFrom, bgTo, eased2);
      else scene.background.copy(bgTo);
      camera.position.set(cam3d.x + shake2.x, cam3d.y + shake2.y, cam3d.z);
      const look = cam3d.look || { x: franek.x, y: franek.y, z: franek.z || 0 };
      camera.lookAt(look.x, look.y, look.z);
      dirLight.position.set(cam3d.x + 160, cam3d.y + 260, cam3d.z + 340);
      dirLight.target.position.set(look.x, look.y, look.z);
      dirLight.target.updateMatrixWorld();
      return;
    }
    const camX = Math.min(Math.max(0, franek.x - boardW / 2), Math.max(0, worldW - boardW));
    const camY = Math.min(Math.max(0, franek.y - boardH / 2), Math.max(0, WORLD_H - boardH));
    cx = camX + boardW / 2;
    cy = camY + boardH / 2;
    if (!camSmooth) camSmooth = { x: cx, y: cy };
    else {
      const k2 = 1 - Math.exp(-dt2 * 9);
      camSmooth.x += (cx - camSmooth.x) * k2;
      camSmooth.y += (cy - camSmooth.y) * k2;
    }
    fx3d.update(dt2, elapsed);
    const shake = fx3d.offset(elapsed);
    if (organWorld) {
      organWorld.update(elapsed);
      organWorld.far.position.x = cx * PARALLAX_FAR;
      organWorld.mid.position.x = cx * PARALLAX_MID;
      if (organWorld.near) organWorld.near.position.x = cx * PARALLAX_NEAR;
    }
    dirLight.intensity = currentTheme.sun.intensity * (1 + 0.35 * currentTheme.pulse(elapsed));
    if (activeCheckpoint !== lastActiveCheckpoint) {
      lastActiveCheckpoint = activeCheckpoint;
      checkpointFlags.forEach((flag, i2) => {
        flag.material = i2 <= activeCheckpoint ? flagActiveMat : flagIdleMat;
      });
    }
    transitionT += dt2;
    const eased = transitionEase(Math.min(1, transitionT / TRANSITION_DURATION));
    const dist = fitDistance(boardH) * (1 + TRANSITION_DOLLY * (1 - eased));
    if (eased < 1) scene.background.lerpColors(bgFrom, bgTo, eased);
    else scene.background.copy(bgTo);
    camera.position.set(camSmooth.x + shake.x, -(camSmooth.y + shake.y), dist);
    camera.lookAt(camSmooth.x, -camSmooth.y, 0);
    dirLight.position.set(cx + 160, -cy + 260, 340);
    dirLight.target.position.set(cx, -cy, 0);
    dirLight.target.updateMatrixWorld();
  }
  function render2() {
    if (disposed || hidden || lost) return;
    renderer.render(scene, camera);
  }
  function resize(w2, h2, dpr) {
    boardW = Math.max(1, w2);
    boardH = Math.max(1, h2);
    renderer.setPixelRatio(dpr || 1);
    renderer.setSize(boardW, boardH, false);
    camera.aspect = boardW / boardH;
    camera.updateProjectionMatrix();
    const half = Math.max(boardW, boardH) / 2 + 220;
    dirLight.shadow.camera.left = -half;
    dirLight.shadow.camera.right = half;
    dirLight.shadow.camera.top = half;
    dirLight.shadow.camera.bottom = -half;
    dirLight.shadow.camera.updateProjectionMatrix();
  }
  function onVisibility() {
    hidden = !!document.hidden;
    if (!hidden && !lost) render2();
  }
  document.addEventListener("visibilitychange", onVisibility);
  function onContextLost(event) {
    event.preventDefault();
    lost = true;
    showNotice(glCanvas, CONTEXT_LOST_MESSAGE);
  }
  function onContextRestored() {
    lost = false;
    hideNotice(glCanvas);
    render2();
  }
  glCanvas.addEventListener("webglcontextlost", onContextLost);
  glCanvas.addEventListener("webglcontextrestored", onContextRestored);
  function dispose() {
    disposed = true;
    document.removeEventListener("visibilitychange", onVisibility);
    glCanvas.removeEventListener("webglcontextlost", onContextLost);
    glCanvas.removeEventListener("webglcontextrestored", onContextRestored);
    if (organWorld) {
      organWorld.dispose();
      organWorld = null;
    }
    fx3d.dispose();
    disposeGroup(levelGroup);
    renderer.dispose();
  }
  function getPlatformGeometry() {
    return platformMeshes.map((m2) => ({
      x: m2.position.x,
      y: m2.position.y,
      w: m2.geometry.parameters.width,
      h: m2.geometry.parameters.height
    }));
  }
  return { ok: true, setLevel, sync, render: render2, resize, dispose, getPlatformGeometry };
}

// src/camera3d.js
var DEFAULT_DISTANCE = 420;
var MIN_DISTANCE = 160;
var MAX_DISTANCE = 900;
var EYE_HEIGHT = 60;
var SMOOTH = 8;
var MIN_PITCH = 0.08;
var MAX_PITCH = 1.25;
var TERRAIN_CLEARANCE = 24;
function clamp(v2, lo2, hi3) {
  return Math.min(hi3, Math.max(lo2, v2));
}
function createCamera3d(options = {}) {
  return {
    yaw: options.yaw || 0,
    pitch: clamp(options.pitch ?? 0.42, MIN_PITCH, MAX_PITCH),
    distance: clamp(options.distance ?? DEFAULT_DISTANCE, MIN_DISTANCE, MAX_DISTANCE),
    // Smoothed world position; starts at the ideal orbit position so the
    // first frame does not fly in from the origin.
    x: 0,
    y: 0,
    z: 0,
    initialised: false
  };
}
function orbitCamera3d(cam, dYaw = 0, dPitch = 0) {
  cam.yaw += dYaw;
  cam.pitch = clamp(cam.pitch + dPitch, MIN_PITCH, MAX_PITCH);
}
function dollyCamera3d(cam, deltaDistance = 0) {
  cam.distance = clamp(cam.distance + deltaDistance, MIN_DISTANCE, MAX_DISTANCE);
}
function idealCameraPosition(cam, target, terrainHeight) {
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  const fx = -Math.sin(cam.yaw);
  const fz = Math.cos(cam.yaw);
  let dist = cam.distance;
  if (terrainHeight) {
    let found = false;
    for (let t2 = 1; t2 >= 0.25 - 1e-9; t2 -= 0.125) {
      const d2 = cam.distance * t2;
      const px2 = target.x - fx * d2 * cp;
      const pz2 = target.z - fz * d2 * cp;
      const py2 = target.y + EYE_HEIGHT + cam.distance * sp * t2;
      if (py2 >= terrainHeight(px2, pz2) + TERRAIN_CLEARANCE) {
        dist = d2;
        found = true;
        break;
      }
    }
    if (!found) dist = cam.distance * 0.25;
  }
  const px = target.x - fx * dist * cp;
  const pz = target.z - fz * dist * cp;
  let py = target.y + EYE_HEIGHT + dist * sp;
  if (terrainHeight) py = Math.max(py, terrainHeight(px, pz) + TERRAIN_CLEARANCE);
  return { x: px, y: py, z: pz };
}
function updateCamera3d(cam, target, dt2, terrainHeight) {
  const ideal = idealCameraPosition(cam, target, terrainHeight);
  if (!cam.initialised) {
    cam.x = ideal.x;
    cam.y = ideal.y;
    cam.z = ideal.z;
    cam.initialised = true;
    return cam;
  }
  const k2 = 1 - Math.exp(-SMOOTH * dt2);
  cam.x += (ideal.x - cam.x) * k2;
  cam.y += (ideal.y - cam.y) * k2;
  cam.z += (ideal.z - cam.z) * k2;
  if (terrainHeight) {
    const floor = terrainHeight(cam.x, cam.z) + TERRAIN_CLEARANCE;
    if (cam.y < floor) cam.y = floor;
  }
  return cam;
}
function cameraLookAt(target) {
  return { x: target.x, y: target.y + EYE_HEIGHT * 0.5, z: target.z };
}

// src/story.js
var STORY_VERSION = 2;
var INTRO = {
  id: "intro",
  title: "Obudzenie si\u0119 w ciele",
  goal: "Poznaj Iskr\u0119 i dowiedz si\u0119, gdzie zabrak\u0142o iskier Serca Cia\u0142a.",
  dialogue: [
    { speaker: "Narrator", text: "Franek zasn\u0105\u0142 w \u0142\xF3\u017Cku, a obudzi\u0142 si\u0119 w ciep\u0142ym, \u015Bwietlistym kraju o nazwie Obrona \u2014 w \u015Brodku w\u0142asnego cia\u0142a." },
    { speaker: "Iskra", text: "O, wreszcie si\u0119 budzisz! Jestem Iskra, m\u0142oda czerwona krwinka. Zgubi\u0142a swoj\u0105 dru\u017Cyn\u0119 w ciemno\u015Bci i od tamtej pory boj\u0119 si\u0119 ruszy\u0107 st\u0105d." },
    { speaker: "Franek", text: "Gdzie ja jestem? A twoja dru\u017Cyna \u2014 czy jej gdzie\u015B tam czeka\u0107?" },
    { speaker: "Iskra", text: "Nie mog\u0119 teraz my\u015Ble\u0107 o sobie. Serce Cia\u0142a zgubi\u0142o trzy iskry \u2014 bez nich Stra\u017Cnicy organ\xF3w s\u0142abn\u0105, a Cie\u0144 rozlewa coraz g\u0119stsz\u0105 ciemno\u015B\u0107." },
    { speaker: "Franek", text: "To znaczy, \u017Ce jestem chory? Ale ja chc\u0119 wr\xF3ci\u0107 do mamy i taty!" },
    { speaker: "Iskra", text: "Wracisz \u2014 ale nie mog\u0119 ci\u0119 zostawi\u0107 samej w tej ciemno\u015Bci\u2026 czyli: ty nie zostawiasz mnie. Idziemy razem i odzyskujemy iskry." },
    { speaker: "Narrator", text: "Odwaga nie znika strachu \u2014 odwaga idzie mimo strachu. Franek i Iskra ruszaj\u0105 w stron\u0119 rzeki naczy\u0144." }
  ]
};
var CHAPTERS = [
  {
    id: "naczynia",
    order: 1,
    title: "Rzeka, Kt\xF3ra Nie P\u0142ynie",
    organ: "naczynia",
    goal: "Odblokuj zator w rzece naczy\u0144 i odzyskaj pierwsz\u0105 iskr\u0119 z dnem rzeki.",
    stages: [
      { id: "nurt", title: "Wyp\u0142y\u0144 nurtem rzeki", hint: "Nurt niesie Franka przez krain\u0119 naczy\u0144 \u2014 trzymaj kierunek i odkrywaj jej zak\u0105tki." },
      { id: "zator", title: "Odblokuj zator", hint: "Gliniasty Zator trzyma wod\u0119. Rozkruszaj go odwa\u017Cnym krokiem po kroku." },
      { id: "iskra-naczynia", title: "Odzyskaj pierwsz\u0105 iskr\u0119", hint: "Pierwsza iskra \u015Bwieci na dnie rzeki \u2014 si\u0119gnij po ni\u0105." }
    ],
    // Cel eksploracji (#288): leukocyty to iskry Światła — ich postęp widoczny w HUD.
    exploration: {
      label: "Znajd\u017A iskry \u015Awiat\u0142a",
      hint: "Zebrane leukocyty to iskry \u015Awiat\u0142a \u2014 ich blask rozgania ciemno\u015B\u0107 rzeki.",
      kind: "leukocytes",
      target: 6
    },
    // Dialogi przy landmarkach (#288): klucze `zone` matchują strefy świata 3D
    // (src/worlds3d.js) dokładnie; `title` to czysta nazwa wyświetlana graczowi.
    landmarks: [
      {
        zone: "K\u0119py krzep\xF3w",
        title: "K\u0119py krzep\xF3w",
        lines: [
          { speaker: "Iskra", text: "To k\u0119py krzep\xF3w \u2014 resztki Zatora, kt\xF3ry zablokowa\u0142 rzek\u0119. Cho\u0107 woda ju\u017C p\u0142ynie, mu\u0142 wci\u0105\u017C trzyma some." },
          { speaker: "Franek", text: "Wygl\u0105daj\u0105 jak g\xF3ry... Ale ju\u017C wiem: krok po kroku da si\u0119 je pokona\u0107." },
          { speaker: "Iskra", text: "Dobrze zapami\u0119tane! Odwaga to spokojny ruch naprz\xF3d \u2014 nawet gdy \u015Bcie\u017Cka jest w\u0105ska." }
        ]
      },
      {
        zone: "Rozwidlenie t\u0119tnicy",
        title: "Rozwidlenie t\u0119tnicy",
        lines: [
          { speaker: "Narrator", text: "Rzeka dzieli si\u0119 na dwa ramiona. Ka\u017Cde prowadzi inn\u0105 drog\u0105 przez krain\u0119 naczy\u0144." },
          { speaker: "Franek", text: "Nie wiem, kt\xF3r\u0105 drog\u0105 i\u015B\u0107... Ale nawet z\u0142y wyb\xF3r lepiej ni\u017C stanie w miejscu." },
          { speaker: "Iskra", text: "Wybierz i id\u017A, Franek. Nawet zagubiona iskra zawsze znajdzie drog\u0119 do domu." }
        ]
      }
    ],
    dialogue: [
      { speaker: "Iskra", text: "To rzeka naczy\u0144 krwiono\u015Bnych \u2014 drogi, kt\xF3rymi krew niesie tlen do ka\u017Cdego zak\u0105tka cia\u0142a." },
      { speaker: "Franek", text: "Woda stoi! Ca\u0142a rzeka jak zamarzni\u0119ta, a na \u015Brodku siedzi ogromny gliniasty potw\xF3r." },
      { speaker: "Iskra", text: "To Zator. Ale pami\u0119taj: Cie\u0144 \u017Cywi si\u0119 strachem, nie z\u0142o\u015Bci\u0105. Im bardziej si\u0119 boisz, tym wi\u0119ksz\u0105 si\u0142\u0119 ma Cie\u0144." },
      { speaker: "Franek", text: "Boj\u0119 si\u0119. Ale nie jestem zlany \u2014 po prostu trz\u0119s\u0105 mi si\u0119 kolana." },
      { speaker: "Iskra", text: "Dobra odpowied\u017A! Nie walcz ze strachem z\u0142o\u015Bci\u0105. Oddychaj, sta\u0144 prosto i id\u017A krok po kroku. Ze mn\u0105." },
      { speaker: "Narrator", text: "Franek i Iskra rozkruszaj\u0105 Zator razem. Rzeka zaczyna p\u0142yn\u0105\u0107, a na jej dnie zapala si\u0119 pierwsza iskra." }
    ],
    boss: {
      name: "Zator",
      description: "Gliniasty potw\xF3r z bloku mu\u0142u, kt\xF3ry zablokowa\u0142 rzek\u0119 naczy\u0144.",
      defeatHint: "Spokojna odwaga \u2014 nie z\u0142o\u015B\u0107 \u2014 rozkrusza Zator. Rzeka p\u0142ynie dalej, a pierwsza iskra ja\u015Bnieje na dnie."
    }
  },
  {
    id: "serce",
    order: 2,
    title: "B\u0119ben i Fa\u0142szywy Rytm",
    organ: "serce",
    goal: "Napraw b\u0119ben serca, przywr\xF3\u0107 prawdziwy rytm i odkryj tajemnic\u0119 Cienia.",
    stages: [
      { id: "zebatki-bebna", title: "Napraw z\u0119batki b\u0119bna", hint: "Z\u0119batki zaklinowa\u0142o \u2014 dokr\u0119caj je dok\u0142adnie przy ka\u017Cdym uderzeniu." },
      { id: "prawdziwy-rytm", title: "Odnajd\u017A prawdziwy rytm", hint: "S\u0142uchaj: \u201Ebum-cam\u201D. Tam, gdzie rytm jest r\xF3wny, Obrona dostaje si\u0142y." },
      { id: "tajemnica-cienia", title: "Odkryj tajemnic\u0119 Cienia", hint: "Echo rytmu niesie g\u0142os. Pos\u0142uchaj, zanim zn\xF3w ruszysz w drog\u0119." }
    ],
    // Cel eksploracji (#288): odkrywanie komór i zastawek serca — postęp w HUD
    // liczy odwiedzone strefy świata 3D.
    exploration: {
      label: "Odkryj komory i zastawki serca",
      hint: "Odwied\u017A zak\u0105tki serca \u2014 ka\u017Cda komora i zastawka przywraca odrobin\u0119 prawdziwego rytmu.",
      kind: "zones",
      target: 4
    },
    landmarks: [
      {
        zone: "Komora lewa",
        title: "Komora lewa",
        lines: [
          { speaker: "Iskra", text: "To lewa komora \u2014 pompuje krew do ca\u0142ego cia\u0142a. S\u0142yszysz? Bicie jest tu g\u0142\u0119bsze." },
          { speaker: "Franek", text: "\u201EBum... bum-bum...\u201D Fa\u0142szywy Rytm nadal j\u0105 rozstraja!" },
          { speaker: "Iskra", text: "Nas\u0142uchuj uwa\u017Cnie. W rytm naprawiamy z\u0119batki b\u0119bna \u2014 i serce odzyska si\u0142\u0119." }
        ]
      },
      {
        zone: "Septum",
        title: "Septum",
        lines: [
          { speaker: "Narrator", text: "Septum dzieli komory serca na dwie strony. W jego cieniu echo niesie g\u0142os, kt\xF3rego tu wcze\u015Bniej nie by\u0142o." },
          { speaker: "Cie\u0144", text: "S\u0142yszycie mnie? Mo\u017Ce wreszcie kto\u015B wys\u0142ucha prawdy..." },
          { speaker: "Iskra", text: "Cie\u0144? M\xF3w! Skoro kiedy\u015B by\u0142e\u015B Stra\u017Cnikiem, na pewno wiesz, co si\u0119 sta\u0142o z iskrami!" }
        ]
      }
    ],
    dialogue: [
      { speaker: "Iskra", text: "To Serce \u2014 wielki b\u0119ben Obrony. Bije \u201Ebum-cam\u201D bez przerwy, od twoich urodzin do siwych w\u0142os\xF3w." },
      { speaker: "Franek", text: "Ale teraz bije \u201Ebum\u2026 bum-bum\u2026\u201D \u2014 rozstrojone! Ca\u0142a kraina dr\u017Cy przy ka\u017Cdym uderzeniu." },
      { speaker: "Narrator", text: "Fa\u0142szywy Rytm goni Franka i Iskr\u0119 po komorach serca i rozstraja b\u0119ben za ka\u017Cdym razem, gdy si\u0119 odwr\xF3c\u0105." },
      { speaker: "Iskra", text: "S\u0142uchaj prawdziwego rytmu! Kiedy serce bije r\xF3wno, wszystkie Stra\u017Cniki zyskuj\u0105 si\u0142\u0119." },
      { speaker: "Franek", text: "S\u0142ysz\u0119! \u201EBum-cam\u201D, \u201Ebum-cam\u201D\u2026 Dokr\u0119cam z\u0119batki dok\u0142adnie w rytm \u2014 i b\u0119ben zaczyna bi\u0107 r\xF3wno!" },
      { speaker: "Narrator", text: "Serce bije r\xF3wno i dumnie. W echu rytmu rodzi si\u0119 g\u0142os, kt\xF3ry dot\u0105d maskowa\u0142 ciemno\u015B\u0107." },
      { speaker: "Cie\u0144", text: "My\u015Blicie, \u017Ce wygrali\u015Bcie? By\u0142em tu pierwszy\u2026 By\u0142em Stra\u017Cnikiem tego cia\u0142a. Nazywali mnie Nokturnem." },
      { speaker: "Iskra", text: "Stra\u017Cnikiem?! Cie\u0144 to\u2026 kiedy\u015B Nokturn? Skoro Stra\u017Cnik, to dlaczego dusi organy?" }
    ],
    boss: {
      name: "Fa\u0142szywy Rytm",
      description: "Rozstrojone bicie, kt\xF3re goni bohater\xF3w po komorach serca i rozstraja b\u0119ben Oblony.",
      defeatHint: "Franek i Iskra przywracaj\u0105 r\xF3wny rytm \u2014 a w echu Cie\u0144 wydaje pierwsz\u0105 prawd\u0119: kiedy\u015B by\u0142 Nokturnem, Stra\u017Cnikiem Cia\u0142a."
    }
  },
  {
    id: "p\u0142uca",
    order: 3,
    title: "P\u0119cherzyki i Podana D\u0142o\u0144",
    organ: "p\u0142uca",
    goal: "Staw czo\u0142a Cieniowi w p\u0119cherzykach i zaoferuj mu przyja\u017A\u0144 zamiast walki.",
    stages: [
      { id: "tlen", title: "Napompuj balony-p\u0119cherzyki", hint: "P\u0119cherzyki to male\u0144kie balony, w kt\xF3rych k\u0142adzie si\u0119 tlen \u2014 napompuj trzy." },
      { id: "ciemno\u015B\u0107", title: "Staw czo\u0142a ciemno\u015Bci Cienia", hint: "Cie\u0144 atakuje najg\u0142\u0119biej. Nie uciekaj i nie w\u015Bciekaj si\u0119 \u2014 sta\u0144 odwa\u017Cnie." },
      { id: "podana-dlon", title: "Podaj Nokturnowi r\u0119k\u0119", hint: "Twist: Cienia nie da si\u0119 zniszczy\u0107 si\u0142\u0105. Podaj mu r\u0119k\u0119 i m\xF3w o strachu razem." }
    ],
    // Cel eksploracji (#288): oczyszczanie pęcherzyków leukocytami tlenu —
    // postęp w HUD liczy zebrane leukocyty.
    exploration: {
      label: "Oczy\u015B\u0107 p\u0119cherzyki \u2014 zbierz leukocyty tlenu",
      hint: "Ka\u017Cdy zebrany leukocyt rozprasza ciemno\u015B\u0107 w p\u0119cherzykach p\u0142uc.",
      kind: "leukocytes",
      target: 8
    },
    landmarks: [
      {
        zone: "P\u0142at lewy",
        title: "P\u0142at lewy",
        lines: [
          { speaker: "Iskra", text: "To p\u0142at lewy \u2014 balony-p\u0119cherzyki tutaj p\u0119kaj\u0105 w ciemno\u015B\u0107." },
          { speaker: "Franek", text: "Cie\u0144 wdycha j\u0105 do \u015Brodka... Ale ja te\u017C si\u0119 boj\u0119, wi\u0119c wiem, jak mu pom\xF3c." },
          { speaker: "Iskra", text: "Strach mo\u017Cna pokona\u0107 razem \u2014 pami\u0119taj o tym, Franek, a\u017C dotrzesz do Nokturna." }
        ]
      },
      {
        zone: "Rozwidlenie oskrzeli",
        title: "Rozwidlenie oskrzeli",
        lines: [
          { speaker: "Narrator", text: "Drzewo oskrzeli rozga\u0142\u0119zia si\u0119 na dwa p\u0142at. Cie\u0144 wybiera najg\u0142\u0119bszy z nich." },
          { speaker: "Franek", text: "Id\u0119 za tob\u0105, Cieniu. Nie po to, \u017Ceby walczy\u0107 \u2014 po to, \u017Ceby powiedzie\u0107 do siebie." },
          { speaker: "Cie\u0144", text: "...Odwa\u017Cny ch\u0142opiec. Mo\u017Ce naprawd\u0119 warto wys\u0142ucha\u0107, co ma do powiedzenia." }
        ]
      },
      {
        zone: "P\u0142at prawy",
        title: "P\u0142at prawy",
        lines: [
          { speaker: "Iskra", text: "P\u0142at prawy \u2014 tutaj ciemno\u015B\u0107 jest najg\u0119stsza. Ale blask iskr wci\u0105\u017C tu jest." },
          { speaker: "Franek", text: "Nokturn, chyba \u017Ce tutaj. Twoja ciemno\u015B\u0107 nie musi ju\u017C ci\u0119 chroni\u0107." },
          { speaker: "Narrator", text: "Spo\u015Br\xF3d pni ciemno\u015Bci wy\u0142ania si\u0119 posta\u0107 \u2014 i po raz pierwszy nie ucieka." }
        ]
      }
    ],
    dialogue: [
      { speaker: "Iskra", text: "To p\u0142uca \u2014 setki balon\xF3w-p\u0119cherzyk\xF3w, w kt\xF3rych tlen wchodzi do krwi. Oddychanie to najwi\u0119kszy dar." },
      { speaker: "Franek", text: "Balony trac\u0105 powietrze\u2026 Cie\u0144 wdycha ciemno\u015B\u0107 prosto do nich!" },
      { speaker: "Cie\u0144", text: "Ba\u0142em si\u0119, dobrze? Przeprowadzi\u0142em przez cia\u0142o tyle chor\xF3b, \u017Ce pewnego dnia pomy\u015Bla\u0142em: a jak nie zdo\u0142am ich ochroni\u0107? Schowa\u0142em si\u0119 w ciemno\u015Bci \u2014 a ciemno\u015B\u0107 nie wypu\u015Bci\u0142a mnie ju\u017C na zewn\u0105trz." },
      { speaker: "Franek", text: "Rozumiem. Ja te\u017C si\u0119 boj\u0119 \u2014 przed ig\u0142ami, przed noc\u0105 w szpitalu. Ale mama m\xF3wi, \u017Ce strachu nie pokonuje si\u0119 samemu. Strach mo\u017Cna pokona\u0107 razem." },
      { speaker: "Iskra", text: "Franek\u2026 ty naprawd\u0119 chcesz poda\u0107 r\u0119k\u0119 Cieniowi? On dusi trzy organy!" },
      { speaker: "Franek", text: "Dusi\u0142, bo by\u0142 sam. Nokturn, podaj\u0119 ci r\u0119k\u0119. Nie zniszcz\u0119 ci\u0119 \u2014 poprowadz\u0119 ci\u0119 z powrotem do \u015Bwiat\u0142a. Nie jeste\u015B ju\u017C sam." },
      { speaker: "Narrator", text: "Przez ciemno\u015B\u0107 przelewa si\u0119 promie\u0144. R\u0119ka Cienia zamyka si\u0119 na d\u0142oni Franka \u2014 a Nokturn prostuje si\u0119 powoli, jakby budzi\u0142 si\u0119 po d\u0142ugim \u015Bnie." },
      { speaker: "Nokturn", text: "Dzi\u0119ki\u2026 pami\u0119tam ju\u017C, kim jestem. Jestem Stra\u017Cnikiem Cia\u0142a i b\u0119d\u0119 go strzec \u2014 tym razem na jasno." }
    ],
    boss: {
      name: "Cie\u0144 / Nokturn",
      description: "Najg\u0142\u0119bsza ciemno\u015B\u0107 wyprawy \u2014 Stra\u017Cnik Cia\u0142a, kt\xF3ry zgubi\u0142 odwag\u0119 i schowa\u0142 si\u0119 w p\u0119cherzykach p\u0142uc.",
      defeatHint: "Twist: Cienia nie pokonuje si\u0119 si\u0142\u0105. Franek podaje mu r\u0119k\u0119 i m\xF3wi, \u017Ce strach mo\u017Cna pokona\u0107 razem \u2014 Nokturn wraca do roli Stra\u017Cnika, a trzy iskry wracaj\u0105 do Serca."
    }
  }
];
var ENDING = {
  id: "ending",
  title: "Powr\xF3t do domu",
  dialogue: [
    { speaker: "Narrator", text: "Trzy iskry p\u0142on\u0105 jasno w Serce Cia\u0142a, a Stra\u017Cnicy organ\xF3w staj\u0105 na swoich posterunkach \u2014 silni i czujni." },
    { speaker: "Iskra", text: "Franek! Znalaz\u0142am swoj\u0105 dru\u017Cyn\u0119 \u2014 i zostaj\u0119 Stra\u017Cniczk\u0105 Naczynia. Odwaga okaza\u0142a si\u0119 bli\u017Cej, ni\u017C my\u015Bla\u0142am." },
    { speaker: "Nokturn", text: "Dzi\u0119kuj\u0119, dzieci. Strach odwiedza ka\u017Cdego z nas. Najwa\u017Cniejsze, by nie pozwala\u0107 mu rz\u0105dzi\u0107 samemu \u2014 i by zawsze komu\u015B zaufa\u0107." },
    { speaker: "Franek", text: "Wracam do domu \u2014 do mamy i taty! Wiem ju\u017C, \u017Ce leczenie jest jak wyprawa: straszna czasem, ale idzie si\u0119 przez ni\u0105 z przyjaci\xF3\u0142mi." },
    { speaker: "Narrator", text: "Franek budzi si\u0119 z u\u015Bmiechem. W \u015Brodku niego Obrona \u015Bwi\u0119tuje \u2014 a odwaga, przyja\u017A\u0144 i leczenie zostaj\u0105 na zawsze w jego sercu." }
  ]
};
var BOSS_FIGHT = {
  id: "boss-cien",
  intro: {
    title: "Stawka czo\u0142a z Cieniem",
    lines: [
      { speaker: "Narrator", text: "P\u0142uca gasaj\u0105 one po drugiej. Cie\u0144 rozlewa ciemno\u015B\u0107 ostatni raz \u2014 tym razem nie \u017Ceby si\u0119 schowa\u0107, lecz \u017Ceby sprawdzi\u0107 odwag\u0119 Franka." },
      { speaker: "Iskra", text: "Franek, pami\u0119taj: Cie\u0144 \u017Cywi si\u0119 strachem, nie z\u0142o\u015Bci\u0105. Sta\u0144 odwa\u017Cnie i nie walcz sam!" },
      { speaker: "Franek", text: "Nie jestem sam \u2014 jeste\u015B ze mn\u0105, Iskra. Nokturn, twoja ciemno\u015B\u0107 ko\u0144czy si\u0119 tutaj!" },
      { speaker: "Cie\u0144", text: "No to chod\u017A, ma\u0142a Iskrze\u2026 poka\u017C mi odwag\u0119, o kt\xF3rej m\xF3wisz!" }
    ]
  },
  victory: {
    title: "Ciemno\u015B\u0107 ust\u0119puje",
    lines: [
      { speaker: "Narrator", text: "Ostatnia plama ciemno\u015Bci rozpuszcza si\u0119 jak mg\u0142a przed porannym s\u0142o\u0144cem. Tam, gdzie sta\u0142 Cie\u0144, prostuje si\u0119 Nokturn \u2014 jasny i spokojny." },
      { speaker: "Franek", text: "Widzisz? Strachu mo\u017Cna pokona\u0107 razem. Ju\u017C nie musisz strzec cia\u0142a sam." },
      { speaker: "Iskra", text: "Trzy iskry wo\u0142aj\u0105 ci\u0119 do domu, Stra\u017Cniku. Chod\u017A z nami!" }
    ]
  }
};
function getChapter(id) {
  return CHAPTERS.find((c2) => c2.id === id) || null;
}
function explorationProgress(chapter, stats) {
  if (!chapter || !chapter.exploration) return null;
  const ex = chapter.exploration;
  const have = ex.kind === "zones" ? stats && stats.zones || 0 : stats && stats.leukocytes || 0;
  return { have: Math.min(have, ex.target), target: ex.target, complete: have >= ex.target };
}
function findLandmark(chapterId, zoneName) {
  const ch2 = getChapter(chapterId);
  if (!ch2 || !Array.isArray(ch2.landmarks)) return null;
  return ch2.landmarks.find((l2) => l2.zone === zoneName) || null;
}
var STORAGE_KEY = "fighting-cancer.progress";
function memoryStorage() {
  const map = /* @__PURE__ */ new Map();
  return {
    getItem: (k2) => map.has(k2) ? map.get(k2) : null,
    setItem: (k2, v2) => map.set(k2, String(v2)),
    removeItem: (k2) => map.delete(k2)
  };
}
function defaultStorage() {
  try {
    if (typeof globalThis !== "undefined" && globalThis.localStorage) return globalThis.localStorage;
  } catch {
  }
  return memoryStorage();
}
function freshState() {
  const completedStages = {};
  for (const ch2 of CHAPTERS) completedStages[ch2.id] = [];
  return { version: STORY_VERSION, completedStages, finished: false };
}
function createProgressStore({ storage } = {}) {
  const store = storage || defaultStorage();
  function load() {
    let raw;
    try {
      raw = store.getItem(STORAGE_KEY);
    } catch {
      return freshState();
    }
    if (!raw) return freshState();
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.version !== STORY_VERSION || typeof parsed.completedStages !== "object") {
        return freshState();
      }
      const state2 = freshState();
      for (const ch2 of CHAPTERS) {
        const list = parsed.completedStages[ch2.id];
        if (Array.isArray(list)) state2.completedStages[ch2.id] = [...list];
      }
      state2.finished = Boolean(parsed.finished);
      return state2;
    } catch {
      return freshState();
    }
  }
  function save(state2) {
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(state2));
    } catch {
    }
  }
  let state = load();
  return {
    getState: () => ({ version: state.version, completedStages: { ...state.completedStages }, finished: state.finished }),
    completeStage(chapterId, stageId) {
      const list = state.completedStages[chapterId];
      if (!list || list.includes(stageId)) return state;
      list.push(stageId);
      save(state);
      return state;
    },
    isStageDone(chapterId, stageId) {
      const list = state.completedStages[chapterId];
      return Array.isArray(list) && list.includes(stageId);
    },
    isChapterDone(chapterId) {
      const ch2 = getChapter(chapterId);
      if (!ch2) return false;
      return ch2.stages.every((s2) => state.completedStages[chapterId].includes(s2.id));
    },
    currentChapter() {
      for (const ch2 of CHAPTERS) {
        const done = state.completedStages[ch2.id];
        if (done.length < ch2.stages.length) return ch2;
      }
      return null;
    },
    finish() {
      state.finished = true;
      save(state);
      return state;
    },
    isFinished: () => state.finished,
    reset() {
      state = freshState();
      try {
        store.removeItem(STORAGE_KEY);
      } catch {
      }
      return state;
    }
  };
}

// src/story-ui.js
function introScene() {
  return { kind: "intro", title: INTRO.title, goal: INTRO.goal, lines: INTRO.dialogue };
}
function chapterScene(ch2) {
  return {
    kind: "chapter",
    chapterId: ch2.id,
    title: `Rozdzia\u0142 ${ch2.order}: ${ch2.title}`,
    goal: ch2.goal,
    stages: ch2.stages,
    exploration: ch2.exploration || null,
    lines: ch2.dialogue
  };
}
function landmarkScene(lm) {
  return { kind: "landmark", title: lm.title, lines: lm.lines };
}
function afterBoardScene(ch2) {
  const last = ch2.order >= CHAPTERS.length;
  return {
    kind: "after",
    chapterId: ch2.id,
    title: `${ch2.boss.name} pokonany!`,
    lines: [
      { speaker: "Narrator", text: ch2.boss.defeatHint },
      ...last ? [] : [{ speaker: "Iskra", text: `Wracamy do drogi \u2014 przed nami kolejna iskra. ${CHAPTERS[ch2.order].goal}` }]
    ]
  };
}
function endingScene() {
  return { kind: "ending", title: ENDING.title, lines: ENDING.dialogue };
}
function bossIntroScene() {
  return { kind: "boss", title: BOSS_FIGHT.intro.title, lines: BOSS_FIGHT.intro.lines };
}
function bossVictoryScene() {
  return { kind: "boss", title: BOSS_FIGHT.victory.title, lines: BOSS_FIGHT.victory.lines };
}
var STYLE = `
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
var styleInjected = false;
function injectStyle(doc) {
  if (styleInjected) return;
  const style = doc.createElement("style");
  style.textContent = STYLE;
  doc.head.append(style);
  styleInjected = true;
}
var SPEAKER_COLORS = {
  Franek: "#4fc3f7",
  Iskra: "#ff6b6b",
  Cie\u0144: "#9a8cff",
  Nokturn: "#c3b6ff",
  Narrator: "#8ea0b5"
};
function createStoryUI({ container }) {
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
  let resolveActive = null;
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
  function el2(tag, className, text) {
    const node = container.ownerDocument.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function renderHeader(scene) {
    panel.append(el2("div", "cf-story-kicker", scene.kind === "intro" ? "Prolog" : scene.kind === "ending" ? "Fina\u0142" : scene.kind === "boss" ? "Wielka walka" : scene.kind === "landmark" ? "Odkrycie" : "Rozdzia\u0142"));
    panel.append(el2("h2", "cf-story-title", scene.title));
    if (scene.goal) panel.append(el2("p", "cf-story-goal", `Cel: ${scene.goal}`));
    if (scene.exploration) {
      panel.append(
        el2("p", "cf-story-goal", `Cel eksploracji: ${scene.exploration.label} (${scene.exploration.target})`)
      );
    }
  }
  function renderStages(stages) {
    const list = el2("ul", "cf-story-stages");
    stages.forEach((s2, i2) => {
      const item = el2("li", "cf-story-stage");
      item.append(el2("b", null, `${i2 + 1}.`), el2("span", null, s2.title));
      list.append(item);
    });
    panel.append(list);
  }
  function renderLine(line) {
    const box = el2("div", "cf-story-line");
    const speaker = el2("div", "cf-story-speaker", line.speaker);
    speaker.style.color = SPEAKER_COLORS[line.speaker] || "";
    box.append(speaker, el2("p", "cf-story-text", line.text));
    panel.append(box);
  }
  function renderFooter({ nextLabel, onSkip, counter }) {
    const foot = el2("div", "cf-story-foot");
    if (counter) foot.append(el2("span", "cf-story-progress", counter));
    const buttons = el2("div", null);
    buttons.style.display = "flex";
    buttons.style.gap = "8px";
    if (onSkip) {
      const skip = el2("button", "cf-story-btn", "Pomi\u0144 (Esc)");
      skip.type = "button";
      skip.addEventListener("click", (e2) => {
        e2.stopPropagation();
        onSkip();
      });
      buttons.append(skip);
    }
    const next = el2("button", "cf-story-btn cf-story-btn-primary", nextLabel);
    next.type = "button";
    next.dataset.action = "next";
    buttons.append(next);
    foot.append(buttons);
    panel.append(foot);
  }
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
        const nextLabel = isLast ? scene.kind === "chapter" ? "Start!" : scene.kind === "intro" ? "Ruszamy!" : "Dalej" : "Dalej";
        if (extraButtons && isLast) {
          renderFooter({
            nextLabel,
            onSkip: () => finish("skip"),
            counter: `${idx + 1} / ${steps.length}`
          });
          const foot = panel.querySelector(".cf-story-foot > div");
          for (const [label, action] of extraButtons) {
            const btn = el2("button", "cf-story-btn", label);
            btn.type = "button";
            btn.addEventListener("click", (e2) => {
              e2.stopPropagation();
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
      keyHandler = (e2) => {
        if (!active) return;
        if (e2.key === "Enter" || e2.code === "Space" || e2.key === " ") {
          e2.preventDefault();
          e2.stopPropagation();
          advance();
        } else if (e2.key === "Escape") {
          e2.preventDefault();
          e2.stopPropagation();
          finish("skip");
        }
      };
      window.addEventListener("keydown", keyHandler, true);
      clickHandler = (e2) => {
        if (!active) return;
        if (e2.target.closest("button")) return;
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
      return runScene(endingScene(), { extraButtons: [["Zagraj jeszcze raz", "restart"], ["Zako\u0144cz", "close"]] });
    },
    destroy() {
      finish("skip");
    }
  };
}

// src/game.js
var MAX_DT = 0.1;
var POWERUP_ICONS = { szczepionka: "\u{1F489}", tarcza: "\u{1F6E1}\uFE0F", super_leukocyt: "\u2B50" };
var POWERUP_GLOW = { szczepionka: "#78e68c", tarcza: "#6ec8ff", super_leukocyt: "#ffd93b" };
function computeDelta(lastTime, now, maxDt = MAX_DT) {
  if (lastTime == null) return 0;
  const dt2 = (now - lastTime) / 1e3;
  return Math.min(dt2, maxDt);
}
function createGame(canvas, opts = {}) {
  const viewport = typeof opts.viewport === "function" ? opts.viewport : () => ({ width: window.innerWidth, height: window.innerHeight });
  const ctx = canvas.getContext("2d");
  const input = createInput(canvas);
  const audio = createAudio();
  const r3d = opts.glCanvas ? createRender3D(opts.glCanvas) : null;
  const use3D = () => !!(r3d && r3d.ok);
  if (use3D()) input.set3D(true);
  let boardW = 0;
  let boardH = 0;
  let rafId = null;
  let lastTime = null;
  let lastDt = 0.016;
  let paused = false;
  let gfx = null;
  let levelIndex = 0;
  let level = getLevel(levelIndex);
  let franek = createPlatformerFranek(level.spawn.x, level.spawn.y);
  let collected = /* @__PURE__ */ new Set();
  let respawn = { x: level.spawn.x, y: level.spawn.y };
  let activeCheckpoint = -1;
  const score = createScoreTracker();
  let jumpBuffer = 0;
  let elapsed = 0;
  let finished = false;
  let enemies = [];
  let collectedPowerups = /* @__PURE__ */ new Set();
  const powerups = createPowerupState();
  let health = createHealth();
  let attackTimer = 0;
  let hurtTimer = 0;
  let deathTimer = 0;
  let flash = { t: 0, color: "255, 90, 90" };
  let particles = [];
  let toast = { t: 0, text: "" };
  let hurtSeq = 0;
  let fadeT = 0;
  const FADE_DURATION = 0.5;
  let world3d = null;
  let cam3d = null;
  const progress = opts.progress || createProgressStore();
  const storyUI = opts.storyContainer ? createStoryUI({ container: opts.storyContainer }) : null;
  let goalResolver = null;
  let bossFight = null;
  let campaignAborted = false;
  let visitedZones = /* @__PURE__ */ new Set();
  let shownLandmarks = /* @__PURE__ */ new Set();
  function completeChapter(ch2) {
    if (!ch2) return;
    for (const s2 of ch2.stages) progress.completeStage(ch2.id, s2.id);
  }
  async function runCampaign() {
    if (!storyUI) return;
    for (; ; ) {
      pause();
      await storyUI.showIntro();
      if (campaignAborted) return;
      for (let i2 = 0; i2 < levelCount(); i2++) {
        const ch2 = CHAPTERS[i2] || null;
        if (ch2) await storyUI.showChapter(ch2);
        start();
        await new Promise((resolve) => {
          goalResolver = resolve;
        });
        pause();
        completeChapter(ch2);
        const next = nextLevelIndex(levelIndex);
        if (next == null) progress.finish();
        else loadLevel(next);
        if (ch2) await storyUI.showAfterBoard(ch2);
        if (campaignAborted) return;
      }
      const won = await runBossFinale();
      if (campaignAborted || !won) return;
      const action = await storyUI.showEnding();
      if (campaignAborted) return;
      if (action !== "restart") {
        start();
        return;
      }
      progress.reset();
      finished = false;
      campaignAborted = false;
      loadLevel(0);
    }
  }
  async function runBossFinale({ withIntro = true } = {}) {
    if (storyUI && withIntro) await storyUI.showBossIntro();
    if (campaignAborted && withIntro) return false;
    loadArena();
    start();
    await new Promise((resolve) => {
      bossFight.resolver = resolve;
    });
    pause();
    if (storyUI) await storyUI.showBossVictory();
    return true;
  }
  function resetBoardState(lv) {
    level = lv;
    collected = /* @__PURE__ */ new Set();
    collectedPowerups = /* @__PURE__ */ new Set();
    if (use3D()) {
      world3d = buildWorld3d(lv);
      cam3d = createCamera3d({ yaw: 0 });
      franek = Object.assign(createController3d(world3d.spawn.x, world3d.spawn.y, world3d.spawn.z), {
        anim: { state: "idle", time: 0 },
        hw: 12,
        hh: 15
      });
      respawn = { x: world3d.spawn.x, y: world3d.spawn.y, z: world3d.spawn.z };
      enemies = enemies3d(lv, world3d);
    } else {
      world3d = null;
      cam3d = null;
      respawn = { x: lv.spawn.x, y: lv.spawn.y };
      franek = createPlatformerFranek(lv.spawn.x, lv.spawn.y);
      enemies = (lv.enemies || []).map(
        (e2) => createEnemy(e2.type, e2.x, e2.groundY, e2.patrol)
      );
    }
    activeCheckpoint = -1;
    jumpBuffer = 0;
    powerups.shield = 0;
    powerups.super = 0;
    health = createHealth();
    attackTimer = 0;
    hurtTimer = 0;
    deathTimer = 0;
    particles = [];
    toast = { t: 0, text: "" };
    visitedZones = /* @__PURE__ */ new Set();
    shownLandmarks = /* @__PURE__ */ new Set();
    fadeT = FADE_DURATION;
  }
  function loadLevel(index) {
    levelIndex = index;
    resetBoardState(getLevel(index));
    bossFight = null;
    if (use3D()) r3d.setLevel(level, enemies, { depth: PLATFORM_DEPTH, scene3d: true, world: world3d });
  }
  function loadArena() {
    levelIndex = levelCount() - 1;
    finished = false;
    resetBoardState(BOSS_ARENA);
    bossFight = { boss: createBoss({ x: BOSS_ARENA.worldW - 500, z: use3D() ? 140 : 0 }), resolver: null };
    if (use3D()) r3d.setLevel(level, enemies, { depth: PLATFORM_DEPTH, scene3d: true, world: world3d });
  }
  loadLevel(0);
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const size = viewport();
    boardW = Math.max(1, Math.floor(size.width));
    boardH = Math.max(1, Math.floor(size.height));
    canvas.width = Math.round(boardW * dpr);
    canvas.height = Math.round(boardH * dpr);
    canvas.style.width = boardW + "px";
    canvas.style.height = boardH + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    if (use3D()) r3d.resize(boardW, boardH, dpr);
  }
  function camera() {
    const camX = Math.min(Math.max(0, franek.x - boardW / 2), Math.max(0, level.worldW - boardW));
    const camY = Math.min(Math.max(0, franek.y - boardH / 2), Math.max(0, WORLD_H - boardH));
    return { x: camX, y: camY };
  }
  function step(dt2) {
    if (use3D()) return step3d(dt2);
    elapsed += dt2;
    if (deathTimer > 0) {
      deathTimer -= dt2;
      updateAnimation(franek, dt2);
      if (deathTimer <= 0) {
        franek.x = respawn.x;
        franek.y = respawn.y;
        franek.vx = 0;
        franek.vy = 0;
        franek.onGround = false;
        reviveHealth(health);
        setAnimation(franek, "idle");
        if (bossFight) resetBossForRespawn(bossFight.boss);
      }
      return;
    }
    if (input.consumeJump()) jumpBuffer = 0.12;
    jumpBuffer = Math.max(0, jumpBuffer - dt2);
    const events = stepPhysics(
      franek,
      input.state.vector.x,
      jumpBuffer > 0,
      dt2,
      level.platforms,
      level.worldW,
      WORLD_H
    );
    if (events.jumped) {
      jumpBuffer = 0;
      audio.play("jump");
    }
    if (events.landed) breakCombo(score);
    platformerAnimation(franek, input.state.vector.x, events.landed);
    updateAnimation(franek, dt2);
    if (input.consumeAction() && attackTimer <= 0) {
      attackTimer = ATTACK_DURATION;
      setAnimation(franek, "attack");
      const box = attackBox(franek);
      for (const e2 of enemies) {
        if (enemyInAttackBox(e2, box)) defeatEnemy(e2);
      }
      if (bossFight && bossFight.boss.alive && aabbOverlap(box, bossBox(bossFight.boss))) {
        hurtBoss(BOSS_DAMAGE.attack, "attack");
      }
    }
    if (attackTimer > 0) {
      attackTimer -= dt2;
      if (attackTimer <= 0 && franek.anim.state === "attack") releaseCombatAnim();
    }
    if (hurtTimer > 0) {
      hurtTimer -= dt2;
      if (hurtTimer <= 0 && franek.anim.state === "damage") releaseCombatAnim();
    }
    stepEnemies(enemies, dt2, franek);
    for (const e2 of enemies) {
      if (!e2.alive) continue;
      if (!boxesOverlap(franek, enemyBox(e2))) continue;
      if (resolveEnemyContact(franek, e2) === "stomp") {
        applyStomp(franek, e2);
        defeatFeedback(e2, true);
      } else if (!isInvincible(powerups) && health.invuln <= 0) {
        hurtFranek();
        if (isDead(health)) {
          setAnimation(franek, "death");
          deathTimer = 1;
          return;
        }
      }
    }
    if (bossFight && bossFight.boss.alive) {
      const boss = bossFight.boss;
      const bossEvents = stepBoss(boss, dt2, {
        franek,
        bounds: { minX: 120, maxX: level.worldW - 120 },
        minionsAlive: () => enemies.reduce((n2, e2) => n2 + (e2.alive ? 1 : 0), 0),
        spawnMinion: (b2) => {
          const side = franek.x < b2.x ? -1 : 1;
          const x2 = Math.min(Math.max(160, b2.x + side * 180), level.worldW - 160);
          enemies.push(createEnemy("small", x2, GROUND_Y, [140, level.worldW - 140]));
        }
      });
      for (const ev of bossEvents) {
        if (ev.type === "summon") {
          toast = { t: 1.5, text: "Cie\u0144 przywo\u0142uje nowotwory!" };
          audio.play("powerup");
        }
      }
      if (boxesOverlap(franek, bossBox(boss))) {
        const outcome = resolveBossContact(franek, boss);
        if (outcome === "stomp") {
          franek.vy = STOMP_BOUNCE;
          particles.push({ x: boss.x, y: boss.y + boss.hh, t: 0, color: "154, 140, 255" });
          hurtBoss(BOSS_DAMAGE.stomp, "stomp");
        } else if (outcome === "damage" && !isInvincible(powerups) && health.invuln <= 0) {
          hurtFranek();
          if (isDead(health)) {
            setAnimation(franek, "death");
            deathTimer = 1;
          }
        }
      }
    }
    level.leukocytes.forEach((l2, i2) => {
      if (!collected.has(i2) && canCollect(franek.x, franek.y, franek.hw, franek.hh, l2)) {
        collected.add(i2);
        collectPoints(score, scoreMultiplier(powerups));
        audio.play("collect");
      }
    });
    (level.powerups || []).forEach((p2, i2) => {
      if (collectedPowerups.has(i2)) return;
      if (!canCollect(franek.x, franek.y, franek.hw, franek.hh, p2)) return;
      collectedPowerups.add(i2);
      const effect = applyPowerup(powerups, p2.type);
      audio.play("powerup");
      toast = { t: 1.6, text: POWERUP_LABELS[p2.type] };
      if (effect.kind === "vaccine") {
        for (const e2 of enemies) {
          if (!e2.alive) continue;
          e2.alive = false;
          score.score += ENEMY_BASE_POINTS[e2.type] * scoreMultiplier(powerups);
          defeatFeedback(e2, false);
        }
        audio.play("hit");
        flash = { t: 0.35, color: "120, 230, 140" };
        if (bossFight && bossFight.boss.alive) hurtBoss(BOSS_DAMAGE.vaccine, "vaccine");
      } else if (effect.kind === "shield") {
        flash = { t: 0.25, color: "110, 200, 255" };
      } else {
        flash = { t: 0.25, color: "255, 217, 59" };
      }
    });
    stepPowerups(powerups, dt2);
    stepHealth(health, dt2);
    for (const pt2 of particles) pt2.t += dt2;
    particles = particles.filter((pt2) => pt2.t < 0.5);
    if (toast.t > 0) toast.t -= dt2;
    if (flash.t > 0) flash.t -= dt2;
    level.checkpoints.forEach((c2, i2) => {
      if (rectOverlap(franek.x, franek.y, franek.hw, franek.hh, c2)) {
        if (i2 !== activeCheckpoint) audio.play("checkpoint");
        activeCheckpoint = i2;
        respawn = { x: c2.x + c2.w / 2, y: c2.y + c2.h - franek.hh };
      }
    });
    if (level.goal && rectOverlap(franek.x, franek.y, franek.hw, franek.hh, level.goal)) {
      const next = nextLevelIndex(levelIndex);
      if (goalResolver) {
        const resolve = goalResolver;
        goalResolver = null;
        if (next == null) finished = true;
        resolve(next);
      } else if (next == null) {
        finished = true;
      } else {
        loadLevel(next);
      }
      return;
    }
    if (events.fell) {
      franek.x = respawn.x;
      franek.y = respawn.y;
      franek.vx = 0;
      franek.vy = 0;
      franek.onGround = false;
      breakCombo(score);
      audio.play("hit");
      if (!isInvincible(powerups) && health.invuln <= 0 && takeDamage(health)) {
        hurtSeq++;
        flash = { t: 0.3, color: "255, 90, 90" };
        if (isDead(health)) {
          setAnimation(franek, "death");
          deathTimer = 1;
        }
      }
    }
  }
  function playerPoint3d() {
    return { x: franek.x, y: franek.y + PLAYER_HEIGHT / 2, z: franek.z };
  }
  function bossPoint3d(boss) {
    return { x: boss.x, y: GROUND_Y - boss.y, z: boss.z || 0 };
  }
  function hurtFranek3d() {
    if (!takeDamage(health)) return;
    hurtSeq++;
    setAnimation(franek, "damage");
    hurtTimer = 0.4;
    franek.vy = 400;
    flash = { t: 0.3, color: "255, 90, 90" };
    audio.play("hit");
  }
  function step3d(dt2) {
    elapsed += dt2;
    if (deathTimer > 0) {
      deathTimer -= dt2;
      updateAnimation(franek, dt2);
      if (deathTimer <= 0) {
        franek.x = respawn.x;
        franek.y = respawn.y;
        franek.z = respawn.z;
        franek.vx = 0;
        franek.vy = 0;
        franek.vz = 0;
        franek.onGround = false;
        reviveHealth(health);
        setAnimation(franek, "idle");
        if (bossFight) resetBossForRespawn(bossFight.boss);
      }
      return;
    }
    if (input.consumeJump()) jumpBuffer = 0.12;
    jumpBuffer = Math.max(0, jumpBuffer - dt2);
    const orb = input.consumeOrbit();
    orbitCamera3d(cam3d, orb.yaw + input.orbitKeys() * ORBIT_KEY_RATE * dt2, orb.pitch);
    dollyCamera3d(cam3d, input.consumeDolly());
    const vec = input.state.vector;
    const events = stepController3d(
      franek,
      { moveX: vec.x, moveZ: -vec.y, camYaw: cam3d.yaw, jump: jumpBuffer > 0 },
      dt2,
      world3d
    );
    if (events.jumped) {
      jumpBuffer = 0;
      audio.play("jump");
    }
    if (events.landed) breakCombo(score);
    const b2 = world3d.bounds;
    if (franek.x < b2.minX) {
      franek.x = b2.minX;
      franek.vx = 0;
    } else if (franek.x > b2.maxX) {
      franek.x = b2.maxX;
      franek.vx = 0;
    }
    if (franek.z < b2.minZ) {
      franek.z = b2.minZ;
      franek.vz = 0;
    } else if (franek.z > b2.maxZ) {
      franek.z = b2.maxZ;
      franek.vz = 0;
    }
    platformerAnimation(franek, vec.x, events.landed);
    updateAnimation(franek, dt2);
    if (input.consumeAction() && attackTimer <= 0) {
      attackTimer = ATTACK_DURATION;
      setAnimation(franek, "attack");
      const attacker = Object.assign(playerPoint3d(), { facing: franek.facing });
      for (const e2 of enemies) {
        if (!e2.alive) continue;
        if (attackConeHit(attacker, { x: e2.x, y: e2.y, z: e2.z, r: e2.r })) defeatEnemy(e2);
      }
      if (bossFight && bossFight.boss.alive) {
        const bp = bossPoint3d(bossFight.boss);
        if (attackConeHit(attacker, { x: bp.x, y: bp.y, z: bp.z, r: bossFight.boss.hw })) {
          hurtBoss(BOSS_DAMAGE.attack, "attack");
        }
      }
    }
    if (attackTimer > 0) {
      attackTimer -= dt2;
      if (attackTimer <= 0 && franek.anim.state === "attack") releaseCombatAnim();
    }
    if (hurtTimer > 0) {
      hurtTimer -= dt2;
      if (hurtTimer <= 0 && franek.anim.state === "damage") releaseCombatAnim();
    }
    stepEnemies3d(enemies, dt2, playerPoint3d(), b2, world3d.terrainHeight);
    for (const e2 of enemies) {
      if (!e2.alive) continue;
      const outcome = resolveEnemyContact3d(franek, e2);
      if (outcome === "stomp") {
        applyStomp3d(franek, e2);
        defeatFeedback(e2, true);
      } else if (outcome === "damage" && !isInvincible(powerups) && health.invuln <= 0) {
        hurtFranek3d();
        if (isDead(health)) {
          setAnimation(franek, "death");
          deathTimer = 1;
          return;
        }
      }
    }
    if (bossFight && bossFight.boss.alive) {
      const boss = bossFight.boss;
      const bossEvents = stepBoss(boss, dt2, {
        franek: { x: franek.x, z: franek.z },
        bounds: {
          minX: 120,
          maxX: level.worldW - 120,
          minZ: b2.minZ + 50,
          maxZ: b2.maxZ - 50
        },
        minionsAlive: () => enemies.reduce((n2, e2) => n2 + (e2.alive ? 1 : 0), 0),
        spawnMinion: (bo2) => {
          const side = franek.x < bo2.x ? -1 : 1;
          const x2 = Math.min(Math.max(160, bo2.x + side * 180), level.worldW - 160);
          const zSide = franek.z < (bo2.z || 0) ? -1 : 1;
          const z2 = Math.min(Math.max(b2.minZ + 60, (bo2.z || 0) + zSide * 120), b2.maxZ - 60);
          enemies.push(
            createEnemy3d("small", x2, 0, z2, [
              { x: 140, z: z2 },
              { x: level.worldW - 140, z: z2 }
            ])
          );
        }
      });
      for (const ev of bossEvents) {
        if (ev.type === "summon") {
          toast = { t: 1.5, text: "Cie\u0144 przywo\u0142uje nowotwory!" };
          audio.play("powerup");
        }
      }
      const bp = bossPoint3d(boss);
      const outcome = boss.vulnerable ? null : resolveEnemyContact3d(franek, { x: bp.x, y: bp.y, z: bp.z, r: boss.hw, hh: boss.hh, alive: boss.alive });
      if (outcome === "stomp") {
        franek.vy = STOMP_BOUNCE_3D;
        particles.push({ x: bp.x, y: bp.y, t: 0, color: "154, 140, 255" });
        hurtBoss(BOSS_DAMAGE.stomp, "stomp");
      } else if (outcome === "damage" && !isInvincible(powerups) && health.invuln <= 0) {
        hurtFranek3d();
        if (isDead(health)) {
          setAnimation(franek, "death");
          deathTimer = 1;
        }
      }
    }
    const pp = playerPoint3d();
    world3d.leukocytes.forEach((l2, i2) => {
      if (!collected.has(i2) && pickupHit(pp, l2)) {
        collected.add(i2);
        collectPoints(score, scoreMultiplier(powerups));
        audio.play("collect");
      }
    });
    world3d.powerups.forEach((p2, i2) => {
      if (collectedPowerups.has(i2)) return;
      if (!pickupHit(pp, p2)) return;
      collectedPowerups.add(i2);
      const effect = applyPowerup(powerups, p2.type);
      audio.play("powerup");
      toast = { t: 1.6, text: POWERUP_LABELS[p2.type] };
      if (effect.kind === "vaccine") {
        for (const e2 of enemies) {
          if (!e2.alive) continue;
          e2.alive = false;
          score.score += ENEMY_BASE_POINTS[e2.type] * scoreMultiplier(powerups);
          defeatFeedback(e2, false);
        }
        audio.play("hit");
        flash = { t: 0.35, color: "120, 230, 140" };
        if (bossFight && bossFight.boss.alive) hurtBoss(BOSS_DAMAGE.vaccine, "vaccine");
      } else if (effect.kind === "shield") {
        flash = { t: 0.25, color: "110, 200, 255" };
      } else {
        flash = { t: 0.25, color: "255, 217, 59" };
      }
    });
    stepPowerups(powerups, dt2);
    stepHealth(health, dt2);
    for (const pt2 of particles) pt2.t += dt2;
    particles = particles.filter((pt2) => pt2.t < 0.5);
    if (toast.t > 0) toast.t -= dt2;
    if (flash.t > 0) flash.t -= dt2;
    world3d.checkpoints.forEach((c2, i2) => {
      if (pickupHit(pp, c2)) {
        if (i2 !== activeCheckpoint) audio.play("checkpoint");
        activeCheckpoint = i2;
        respawn = { x: c2.x, y: c2.y, z: c2.z };
      }
    });
    if (world3d.zones && world3d.zones.length && deathTimer <= 0) {
      for (const z2 of world3d.zones) {
        if (visitedZones.has(z2.name)) continue;
        const dx = franek.x - z2.x;
        const dz = franek.z - z2.z;
        if (dx * dx + dz * dz > z2.r * z2.r) continue;
        visitedZones.add(z2.name);
        maybeShowLandmark(z2.name);
      }
    }
    if (world3d.goal && pickupHit(pp, world3d.goal)) {
      const next = nextLevelIndex(levelIndex);
      if (goalResolver) {
        const resolve = goalResolver;
        goalResolver = null;
        if (next == null) finished = true;
        resolve(next);
      } else if (next == null) {
        finished = true;
      } else {
        loadLevel(next);
      }
      return;
    }
    updateCamera3d(cam3d, { x: franek.x, y: franek.y, z: franek.z }, dt2, world3d.terrainHeight);
  }
  function maybeShowLandmark(zoneName) {
    if (!storyUI || storyUI.isActive() || campaignAborted || finished) return;
    const ch2 = CHAPTERS[levelIndex];
    const lm = ch2 ? findLandmark(ch2.id, zoneName) : null;
    if (!lm || shownLandmarks.has(lm.zone)) return;
    shownLandmarks.add(lm.zone);
    queueMicrotask(() => {
      if (campaignAborted || storyUI.isActive()) return;
      pause();
      storyUI.showLandmark(lm).then(() => {
        if (!campaignAborted && !storyUI.isActive()) start();
      });
    });
  }
  function hurtBoss(amount, source) {
    if (!bossFight || !bossFight.boss.alive) return;
    const r2 = damageBoss(bossFight.boss, amount, source);
    audio.play("hit");
    flash = { t: 0.25, color: "154, 140, 255" };
    if (r2.phaseChanged) {
      toast = { t: 1.8, text: `Faza ${r2.newPhase}: ${PHASE_LABELS[r2.newPhase]}` };
      flash = { t: 0.35, color: "195, 182, 255" };
    }
    if (r2.killed) onBossDefeated();
  }
  function onBossDefeated() {
    const resolve = bossFight.resolver;
    bossFight.resolver = null;
    finished = true;
    audio.play("checkpoint");
    particles.push({ x: bossFight.boss.x, y: bossFight.boss.y, t: 0, color: "255, 217, 59" });
    if (resolve) resolve("victory");
  }
  function defeatEnemy(e2) {
    e2.alive = false;
    score.score += ENEMY_BASE_POINTS[e2.type] * scoreMultiplier(powerups);
    defeatFeedback(e2, false);
    audio.play("hit");
  }
  function defeatFeedback(e2, stomp) {
    e2.lastDefeat = stomp ? "stomp" : "attack";
    if (stomp) {
      score.score += ENEMY_BASE_POINTS[e2.type] * scoreMultiplier(powerups);
      audio.play("hit");
    }
    particles.push({ x: e2.x, y: e2.y, t: 0, color: "190, 120, 220" });
  }
  function hurtFranek() {
    if (!takeDamage(health)) return;
    hurtSeq++;
    setAnimation(franek, "damage");
    hurtTimer = 0.4;
    franek.vy = -400;
    flash = { t: 0.3, color: "255, 90, 90" };
    audio.play("hit");
  }
  function releaseCombatAnim() {
    const next = !franek.onGround ? "jump" : input.state.vector.x !== 0 ? "run" : "idle";
    setAnimation(franek, next);
  }
  function draw() {
    if (use3D()) {
      ctx.clearRect(0, 0, boardW, boardH);
      r3d.sync({
        franek,
        enemies,
        collected,
        collectedPowerups,
        activeCheckpoint,
        elapsed,
        dt: lastDt,
        hurtSeq,
        // drives the shake/burst edge in render3d (#267)
        boss: bossFight ? bossFight.boss : null,
        // boss mesh + state feedback (#269)
        scene3d: true,
        // positions are already scene coords (y-up, free z) (#293)
        cam3d: cam3d ? {
          x: cam3d.x,
          y: cam3d.y,
          z: cam3d.z,
          look: cameraLookAt({ x: franek.x, y: franek.y, z: franek.z })
        } : null
      });
      r3d.render();
    } else {
      ctx.fillStyle = "#0b1020";
      ctx.fillRect(0, 0, boardW, boardH);
      const cam = camera();
      if (gfx) {
        const { atlas, renderer } = gfx;
        renderer.drawParallax(cam.x, cam.y, boardW, boardH);
        ctx.save();
        ctx.translate(-cam.x, -cam.y);
        drawLevelWorld(renderer);
        drawBoss();
        drawFranekSprite(renderer, atlas);
        ctx.restore();
      }
    }
    drawHud();
    drawBossHud();
    drawJoystick();
    drawActionButton();
  }
  function drawLevelWorld(renderer) {
    const scale = spriteScale(boardW, boardH);
    for (const p2 of level.platforms) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(p2.x, p2.y, p2.w, p2.h);
      ctx.clip();
      for (let tx = p2.x; tx < p2.x + p2.w; tx += 32) {
        for (let ty = p2.y; ty < p2.y + p2.h; ty += 32) {
          renderer.drawFrame("tile_platform", tx + 16, ty + 16, 1);
        }
      }
      ctx.restore();
    }
    level.leukocytes.forEach((l2, i2) => {
      if (collected.has(i2)) return;
      const bob = Math.sin(elapsed * 3 + i2) * 4;
      ctx.save();
      ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
      ctx.beginPath();
      ctx.arc(l2.x, l2.y + bob, 11 * (scale / 3), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#8f6bb5";
      ctx.beginPath();
      ctx.arc(l2.x, l2.y + bob, 4.5 * (scale / 3), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
    level.checkpoints.forEach((c2, i2) => {
      const active = i2 <= activeCheckpoint;
      ctx.save();
      ctx.strokeStyle = active ? "#ffd93b" : "#8f6bb5";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(c2.x + c2.w / 2, c2.y + c2.h);
      ctx.lineTo(c2.x + c2.w / 2, c2.y);
      ctx.stroke();
      ctx.fillStyle = active ? "#ffd93b" : "#6b5a8e";
      ctx.beginPath();
      ctx.moveTo(c2.x + c2.w / 2, c2.y);
      ctx.lineTo(c2.x + c2.w / 2 + 26, c2.y + 10);
      ctx.lineTo(c2.x + c2.w / 2, c2.y + 20);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    });
    const gx = level.goal.x + level.goal.w / 2;
    const gy = level.goal.y + level.goal.h / 2;
    const pulse = 1 + Math.sin(elapsed * 4) * 0.12;
    ctx.save();
    ctx.strokeStyle = "#ffd93b";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(gx, gy, 34 * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = "#ffd93b";
    ctx.beginPath();
    ctx.arc(gx, gy, 26 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    drawEnemies(renderer);
    drawPowerups();
    drawParticles();
  }
  function drawBoss() {
    const boss = bossFight && bossFight.boss;
    if (!boss || !boss.alive) return;
    const t2 = boss.animTime;
    const bob = Math.sin(t2 * 2.2) * 6;
    const sink = boss.vulnerable ? 18 : 0;
    ctx.save();
    ctx.translate(boss.x, boss.y + bob + sink);
    if (boss.state === "telegraph") {
      ctx.strokeStyle = "#ff6b6b";
      ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t2 * 24);
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(0, 0, boss.hw + 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    const bodyGrad = ctx.createRadialGradient(0, -8, 6, 0, 0, boss.hw + 8);
    if (boss.vulnerable) {
      bodyGrad.addColorStop(0, "#ffe9a8");
      bodyGrad.addColorStop(1, "#8a6d1f");
    } else {
      bodyGrad.addColorStop(0, boss.hitFlash > 0 ? "#ffffff" : "#3a2f5c");
      bodyGrad.addColorStop(1, "#0d0a1a");
    }
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, boss.hw, boss.hh, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = boss.vulnerable ? "#ffd93b" : "#9a8cff";
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.globalAlpha = 1;
    const eyeX = boss.dir * 8;
    ctx.fillStyle = boss.vulnerable ? "#b98a2f" : "#c3b6ff";
    for (const s2 of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(eyeX + s2 * 10, -12, 4.5, 7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "rgba(13, 10, 26, 0.8)";
    for (let i2 = -2; i2 <= 2; i2++) {
      const len = 14 + Math.sin(t2 * 3 + i2 * 1.7) * 6;
      ctx.beginPath();
      ctx.ellipse(i2 * 12, boss.hh - 4 + len / 2, 5, len / 2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  function drawBossHud() {
    const boss = bossFight && bossFight.boss;
    if (!boss || !boss.alive) return;
    const t2 = hudTheme();
    const w2 = Math.min(420, boardW - 48);
    const x2 = (boardW - w2) / 2;
    const y2 = 46;
    ctx.save();
    ctx.textBaseline = "top";
    ctx.textAlign = "center";
    ctx.font = "700 13px system-ui, sans-serif";
    ctx.fillStyle = "#c3b6ff";
    ctx.shadowColor = "rgba(0, 0, 0, 0.7)";
    ctx.shadowBlur = 6;
    ctx.fillText(`${boss.name} \u2014 faza ${boss.phase}: ${PHASE_LABELS[boss.phase]}`, boardW / 2, y2);
    ctx.shadowBlur = 0;
    const barY = y2 + 18;
    hudPill(x2 - 4, barY - 4, w2 + 8, 18, t2);
    const frac = Math.max(0, boss.hp / boss.maxHp);
    ctx.fillStyle = "rgba(154, 140, 255, 0.25)";
    ctx.fillRect(x2, barY, w2, 10);
    const grad = ctx.createLinearGradient(x2, 0, x2 + w2, 0);
    grad.addColorStop(0, boss.vulnerable ? "#ffd93b" : "#9a8cff");
    grad.addColorStop(1, boss.vulnerable ? "#ff9d6b" : "#5b4b8a");
    ctx.fillStyle = grad;
    ctx.fillRect(x2, barY, w2 * frac, 10);
    if (boss.state === "telegraph") {
      ctx.fillStyle = "#ff6b6b";
      ctx.font = "700 15px system-ui, sans-serif";
      ctx.fillText("\u26A0 Cie\u0144 szykuje cios!", boardW / 2, barY + 16);
    } else if (boss.vulnerable) {
      ctx.fillStyle = "#ffd93b";
      ctx.font = "700 15px system-ui, sans-serif";
      ctx.fillText("\u2726 Cie\u0144 jest bezbronny \u2014 atakuj!", boardW / 2, barY + 16);
    }
    ctx.restore();
  }
  function drawEnemies(renderer) {
    const scale = spriteScale(boardW, boardH);
    const enemyAnims = gfx ? gfx.atlas.enemies : null;
    if (!enemyAnims) return;
    for (const e2 of enemies) {
      if (!e2.alive) continue;
      const anim = enemyAnims[e2.type];
      const idx = enemyFrameIndex(e2, anim.fps);
      renderer.drawFrame(
        anim.frames[idx],
        e2.x,
        e2.y,
        scale * (e2.type === "big" ? 1.3 : e2.type === "medium" ? 1.1 : 1),
        e2.dir < 0
      );
    }
  }
  function drawPowerups() {
    const scale = spriteScale(boardW, boardH);
    (level.powerups || []).forEach((p2, i2) => {
      if (collectedPowerups.has(i2)) return;
      const bob = Math.sin(elapsed * 3 + i2 * 2) * 4;
      ctx.save();
      ctx.translate(p2.x, p2.y + bob);
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = POWERUP_GLOW[p2.type];
      ctx.beginPath();
      ctx.arc(0, 0, 20 * (scale / 3), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.font = `${Math.round(18 * (scale / 3))}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(POWERUP_ICONS[p2.type], 0, 1);
      ctx.restore();
    });
  }
  function drawParticles() {
    for (const pt2 of particles) {
      const k2 = pt2.t / 0.5;
      ctx.save();
      ctx.globalAlpha = 1 - k2;
      ctx.strokeStyle = `rgb(${pt2.color})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(pt2.x, pt2.y, 10 + k2 * 46, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
  function drawFranekSprite(renderer, atlas) {
    const anim = atlas.animations[franek.anim.state];
    const idx = animFrameIndex(franek.anim.time, anim.fps, anim.frames.length, anim.loop);
    renderer.drawFrame(
      anim.frames[idx],
      franek.x,
      franek.y - 16 * (spriteScale(boardW, boardH) / 3),
      // sprite sits on the hitbox feet
      spriteScale(boardW, boardH),
      franek.facing < 0
    );
    if (isInvincible(powerups)) {
      ctx.save();
      ctx.strokeStyle = "#6ec8ff";
      ctx.globalAlpha = 0.55 + Math.sin(elapsed * 8) * 0.2;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(franek.x, franek.y - 10, 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
  function hudTheme() {
    const dark = typeof document !== "undefined" && document.documentElement && document.documentElement.classList.contains("dark");
    return dark ? { panel: "rgba(2, 6, 23, 0.62)", border: "rgba(148, 163, 184, 0.28)", text: "#e2e8f0" } : { panel: "rgba(248, 250, 252, 0.85)", border: "rgba(100, 116, 139, 0.35)", text: "#1f2430" };
  }
  function hudPill(x2, y2, w2, h2, t2) {
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(x2, y2, w2, h2, 9);
    else ctx.rect(x2, y2, w2, h2);
    ctx.fillStyle = t2.panel;
    ctx.fill();
    ctx.strokeStyle = t2.border;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  function drawHud() {
    const t2 = hudTheme();
    ctx.save();
    ctx.textBaseline = "top";
    const rows = [];
    rows.push({ text: `Punkty: ${score.score}`, color: t2.text, font: "700 18px system-ui, sans-serif" });
    let hearts = "";
    for (let i2 = 0; i2 < MAX_HP; i2++) hearts += i2 < health.hp ? "\u2665" : "\u2661";
    rows.push({ text: hearts, color: health.hp <= 1 ? "#ff6b6b" : t2.text, font: "600 18px system-ui, sans-serif" });
    rows.push({ text: `Leukocyty: ${collected.size}/${level.leukocytes.length}`, color: t2.text, font: "600 18px system-ui, sans-serif" });
    const explCh = CHAPTERS[levelIndex];
    if (explCh && explCh.exploration && !level.arena && !bossFight) {
      const prog = explorationProgress(explCh, { leukocytes: collected.size, zones: visitedZones.size });
      rows.push({
        text: prog.complete ? `Cel: ${explCh.exploration.label} \u2713` : `Cel: ${explCh.exploration.label} ${prog.have}/${prog.target}`,
        color: prog.complete ? "#7be38b" : t2.text,
        font: "600 15px system-ui, sans-serif"
      });
    }
    if (score.combo > 1) {
      rows.push({ text: `Combo \xD7${score.combo}!`, color: "#ffd93b", font: "700 18px system-ui, sans-serif" });
    }
    if (isInvincible(powerups)) {
      rows.push({ text: `\u{1F6E1} tarcza ${Math.ceil(powerups.shield)}s`, color: "#6ec8ff", font: "600 18px system-ui, sans-serif" });
    }
    if (powerups.super > 0) {
      rows.push({ text: `\u2B50 super leukocyt \xD72 \xB7 ${Math.ceil(powerups.super)}s`, color: "#ffd93b", font: "600 18px system-ui, sans-serif" });
    }
    const padX = 12;
    const rowH = 24;
    let panelW = 0;
    for (const row of rows) {
      ctx.font = row.font;
      panelW = Math.max(panelW, ctx.measureText(row.text).width);
    }
    const panelX = 12;
    const panelY = 10;
    hudPill(panelX, panelY, panelW + padX * 2, rows.length * rowH + 12, t2);
    let ry = panelY + 7;
    for (const row of rows) {
      ctx.font = row.font;
      ctx.fillStyle = row.color;
      ctx.fillText(row.text, panelX + padX, ry);
      ry += rowH;
    }
    ctx.font = "600 15px system-ui, sans-serif";
    const nameW = ctx.measureText(level.name).width;
    hudPill(boardW / 2 - nameW / 2 - 12, 10, nameW + 24, 27, t2);
    ctx.textAlign = "center";
    ctx.fillStyle = t2.text;
    ctx.fillText(level.name, boardW / 2, 16);
    ctx.textAlign = "left";
    if (audio.isMuted()) {
      ctx.textAlign = "right";
      ctx.fillStyle = t2.text;
      ctx.fillText("\u{1F507} (M)", boardW - 16, 12);
      ctx.textAlign = "left";
    }
    if (toast.t > 0) {
      ctx.textAlign = "center";
      ctx.globalAlpha = Math.min(1, toast.t);
      ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
      ctx.shadowBlur = 8;
      ctx.fillStyle = "#ffd93b";
      ctx.font = "700 28px system-ui, sans-serif";
      ctx.fillText(toast.text, boardW / 2, 60);
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
      ctx.textAlign = "left";
    }
    if (finished) {
      ctx.fillStyle = "rgba(2, 6, 23, 0.55)";
      ctx.fillRect(0, 0, boardW, boardH);
      ctx.textAlign = "center";
      ctx.fillStyle = "#ffd93b";
      ctx.font = "700 34px system-ui, sans-serif";
      ctx.fillText("Brawo, Franek! Ca\u0142e cia\u0142o jest zdrowe!", boardW / 2, boardH / 2 - 40);
      ctx.font = "600 20px system-ui, sans-serif";
      ctx.fillStyle = "#ffffff";
      ctx.fillText(`Konkowe punkty: ${score.score} \xB7 Najd\u0142u\u017Csze combo: \xD7${score.bestCombo}`, boardW / 2, boardH / 2 + 10);
    }
    ctx.restore();
    if (flash.t > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.35, flash.t);
      ctx.fillStyle = `rgb(${flash.color})`;
      ctx.fillRect(0, 0, boardW, boardH);
      ctx.restore();
    }
    if (fadeT > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, fadeT / FADE_DURATION);
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, boardW, boardH);
      ctx.restore();
      fadeT = Math.max(0, fadeT - lastDt);
    }
  }
  function drawActionButton() {
    if (!("ontouchstart" in window)) return;
    const cx = boardW - 90;
    const cy = boardH - 110;
    ctx.save();
    ctx.globalAlpha = 0.25;
    ctx.strokeStyle = "#4fc3f7";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 64, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  function drawJoystick() {
    const t2 = input.state.touch;
    if (!t2) return;
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = "#4fc3f7";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(t2.originX, t2.originY, 60, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#4fc3f7";
    ctx.beginPath();
    ctx.arc(t2.originX + t2.dx, t2.originY + t2.dy, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  function frame(now) {
    if (paused) return;
    const dt2 = computeDelta(lastTime, now);
    lastTime = now;
    lastDt = dt2;
    input.update();
    if (!finished) step(dt2);
    draw();
    rafId = requestAnimationFrame(frame);
  }
  function start() {
    if (rafId != null) return;
    paused = false;
    lastTime = null;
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
    else if (!storyUI || !storyUI.isActive()) start();
  }
  function onFirstGesture() {
    audio.unlock();
    window.removeEventListener("pointerdown", onFirstGesture);
    window.removeEventListener("keydown", onFirstGesture);
  }
  function onKeyDown(e2) {
    if (e2.code === "KeyM") audio.toggleMute();
  }
  async function boot() {
    resize();
    input.attach();
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pointerdown", onFirstGesture);
    window.addEventListener("keydown", onFirstGesture);
    window.addEventListener("keydown", onKeyDown);
    try {
      const { atlas, image } = await loadAtlas();
      gfx = { atlas, image, renderer: createRenderer(ctx, atlas, image) };
      console.info(`[gfx] atlas loaded: ${atlas.width}\xD7${atlas.height}, ${Object.keys(atlas.frames).length} frames`);
    } catch (err) {
      console.error("[gfx] atlas load failed \u2014 running without graphics:", err);
    }
    start();
    if (storyUI) runCampaign();
  }
  return {
    boot,
    resize,
    pause,
    start,
    getBoard: () => ({ w: boardW, h: boardH }),
    getFranek: () => franek,
    getRun: () => ({ levelIndex, level, score, collected, finished, enemies, powerups, health, deathTimer, world3d }),
    getBoss: () => bossFight ? bossFight.boss : null,
    // boss state for smoke/tests (#269)
    // Test hooks (#269 AC3): let the Playwright smoke enter the arena directly
    // and simulate damage/victory without playing all three boards.
    testHooks: {
      enterBossArena() {
        campaignAborted = true;
        if (storyUI) storyUI.destroy();
        runBossFinale({ withIntro: false });
      },
      damageBoss(amount = 10) {
        if (!bossFight || !bossFight.boss.alive) return null;
        hurtBoss(amount, "test");
        return bossFight.boss.hp;
      },
      // Test hook (#289 AC3): force the defeat → respawn path in the arena —
      // drains the hearts and starts the death sequence exactly like a real hit,
      // so the smoke can pin "porażka wraca do checkpointu, boss trzyma HP".
      killFranek() {
        health.invuln = 0;
        health.hp = 1;
        if (takeDamage(health) && isDead(health)) {
          setAnimation(franek, "death");
          deathTimer = 1;
          return true;
        }
        return false;
      }
    },
    is3D: () => use3D(),
    // true while the WebGL renderer drives the board (#266 smoke evidence)
    // Test hook (#294): rendered platform boxes in scene space — the Playwright
    // smoke pins them against world3d obstacles (rendered top == collision top).
    getRenderedPlatforms: () => r3d && r3d.ok ? r3d.getPlatformGeometry() : [],
    getAudio: () => audio,
    // SFX API (#8/#9) — play("powerup") fires on power-up pickups
    getProgress: () => progress,
    // story progress store (#270) — smoke/tests read saved stages
    isStoryActive: () => !!(storyUI && storyUI.isActive()),
    // overlay visible (#270)
    // Exploration goal hook (#288): the active chapter's goal + live progress,
    // or null outside a campaign chapter (boss arena / no story).
    getExploration: () => {
      const ch2 = CHAPTERS[levelIndex];
      if (!ch2 || !ch2.exploration || level.arena) return null;
      const prog = explorationProgress(ch2, { leukocytes: collected.size, zones: visitedZones.size });
      return { chapterId: ch2.id, label: ch2.exploration.label, kind: ch2.exploration.kind, ...prog };
    }
  };
}
if (typeof window !== "undefined" && typeof document !== "undefined") {
  const canvas = document.getElementById("game");
  if (canvas) {
    const game = createGame(canvas);
    window.__franekGame = game;
    game.boot();
  }
}

// src/entry.js
var STYLE2 = `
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
function render(container, ctx) {
  container.replaceChildren();
  const style = document.createElement("style");
  style.textContent = STYLE2;
  const root = document.createElement("div");
  root.className = "cf-root";
  const head = document.createElement("div");
  head.className = "cf-head";
  const title = document.createElement("h1");
  title.textContent = "Franek Cancer Killer";
  const hint = document.createElement("p");
  hint.className = "cf-hint";
  hint.textContent = "Strza\u0142ki / WASD \u2014 ruch \xB7 Spacja / \u2191 \u2014 skok \xB7 X / J / K \u2014 atak \xB7 M \u2014 d\u017Awi\u0119k \xB7 dotyk: lewy d\xF3\u0142 joystick, prawy d\xF3\u0142 skok i akcja.";
  head.append(title, hint);
  const boardWrap = document.createElement("div");
  boardWrap.className = "cf-board-wrap";
  const glCanvas = document.createElement("canvas");
  glCanvas.className = "cf-gl-canvas";
  const canvas = document.createElement("canvas");
  canvas.className = "cf-canvas";
  boardWrap.append(glCanvas, canvas);
  root.append(head, boardWrap);
  container.append(style, root);
  const game = createGame(canvas, {
    viewport: () => ({ width: boardWrap.clientWidth, height: boardWrap.clientHeight }),
    glCanvas,
    // 3D renderer (#264); falls back to 2D when WebGL is unavailable
    storyContainer: boardWrap
    // story overlay host (#270) — intro/dialogues/ending inside the window
  });
  window.__franekGame = game;
  let observer = null;
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(() => game.resize());
    observer.observe(boardWrap);
  }
  game.boot();
}
export {
  render
};
/**
 * @license
 * Copyright 2010-2025 Three.js Authors
 * SPDX-License-Identifier: MIT
 */
