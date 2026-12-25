// ../../../../../tmp/cf-bundle/src/input.js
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
function touchZone(x, y, width, height) {
  if (x < width / 2 && y > height / 2) return "joystick";
  const cx = width - ACTION_BUTTON.dx;
  const cy = height - ACTION_BUTTON.dy;
  if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= ACTION_BUTTON.r * ACTION_BUTTON.r) {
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
  const JOYSTICK_RADIUS = 60;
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
    return { x: dx / len * clamped, y: dy / len * clamped };
  }
  function update() {
    const kb = keyboardVector();
    const tc = touchVector();
    state.vector = state.touch && Math.hypot(tc.x, tc.y) > 0 ? tc : kb;
  }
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

// ../../../../../tmp/cf-bundle/src/audio.js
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
    const c = ensureCtx();
    if (!c) return false;
    if (c.state === "suspended") c.resume().catch(() => {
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
    const c = ensureCtx();
    if (!c || c.state !== "running") return;
    const t = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = def.wave;
    osc.frequency.setValueAtTime(def.from, t);
    osc.frequency.exponentialRampToValueAtTime(def.to, t + def.duration);
    gain.gain.setValueAtTime(1e-4, t);
    gain.gain.exponentialRampToValueAtTime(def.gain, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(1e-4, t + def.duration);
    osc.connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + def.duration + 0.02);
  }
  function playTheme() {
    if (muted) return;
    const c = ensureCtx();
    if (!c || c.state !== "running") return;
    const t0 = c.currentTime;
    for (const [freq, start, dur] of THEME_NOTES) {
      const osc = c.createOscillator();
      const gain = c.createGain();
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

// ../../../../../tmp/cf-bundle/src/franek.js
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
function updateAnimation(franek, dt) {
  const a = franek.anim;
  a.time += dt;
  a.frame = Math.floor(a.time * ANIM_FPS[a.state]);
}
var GRAVITY = 2200;
var JUMP_VELOCITY = -1e3;
var MAX_FALL = 1300;
var FRANEK_HW = 12;
var FRANEK_HH = 15;
function createPlatformerFranek(x, y) {
  return {
    x,
    y,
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
function overlapsPlatform(franek, p) {
  return franek.x - franek.hw < p.x + p.w && franek.x + franek.hw > p.x && franek.y - franek.hh < p.y + p.h && franek.y + franek.hh > p.y;
}
function stepPhysics(franek, moveX, jumpPressed, dt, platforms, worldW, worldH) {
  const events = { landed: false, jumped: false, fell: false };
  const wasOnGround = franek.onGround;
  franek.vx = moveX * FRANEK_SPEED;
  if (moveX !== 0) franek.facing = moveX > 0 ? 1 : -1;
  if (jumpPressed && franek.onGround) {
    franek.vy = JUMP_VELOCITY;
    franek.onGround = false;
    events.jumped = true;
  }
  franek.vy = Math.min(franek.vy + GRAVITY * dt, MAX_FALL);
  franek.x += franek.vx * dt;
  for (const p of platforms) {
    if (!overlapsPlatform(franek, p)) continue;
    if (franek.vx > 0) franek.x = p.x - franek.hw;
    else if (franek.vx < 0) franek.x = p.x + p.w + franek.hw;
    franek.vx = 0;
  }
  franek.x = Math.min(worldW - franek.hw, Math.max(franek.hw, franek.x));
  franek.y += franek.vy * dt;
  franek.onGround = false;
  for (const p of platforms) {
    if (!overlapsPlatform(franek, p)) continue;
    if (franek.vy > 0) {
      franek.y = p.y - franek.hh;
      franek.vy = 0;
      franek.onGround = true;
      if (!wasOnGround) events.landed = true;
    } else if (franek.vy < 0) {
      franek.y = p.y + p.h + franek.hh;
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

// ../../../../../tmp/cf-bundle/src/levels.js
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
function rectOverlap(cx, cy, hw, hh, b) {
  return cx - hw < b.x + b.w && cx + hw > b.x && cy - hh < b.y + b.h && cy + hh > b.y;
}
function distSq(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}
function canCollect(cx, cy, hw, hh, leukocyte) {
  const nx = Math.max(cx - hw, Math.min(leukocyte.x, cx + hw));
  const ny = Math.max(cy - hh, Math.min(leukocyte.y, cy + hh));
  return distSq(nx, ny, leukocyte.x, leukocyte.y) <= LEUKOCYTE_R * LEUKOCYTE_R;
}
var ground = (x, w) => ({ x, y: GROUND_Y, w, h: WORLD_H - GROUND_Y });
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
function nextLevelIndex(index) {
  return index + 1 < LEVELS.length ? index + 1 : null;
}

// ../../../../../tmp/cf-bundle/src/enemies.js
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
function stepHealth(health, dt) {
  health.invuln = Math.max(0, health.invuln - dt);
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
function createEnemy(type, x, groundY, patrol = null) {
  const def = ENEMY_DEFS[type];
  if (!def) throw new Error(`unknown enemy type: ${type}`);
  return {
    type,
    x,
    y: groundY - def.hh,
    // centre sits on the surface
    hw: def.hw,
    hh: def.hh,
    dir: 1,
    // 1 = right, -1 = left (sprite flip)
    alive: true,
    animTime: 0,
    patrol: patrol ? { minX: patrol[0], maxX: patrol[1] } : null
  };
}
function boxesOverlap(a, b) {
  return a.x - a.hw < b.x + b.w && a.x + a.hw > b.x && a.y - a.hh < b.y + b.h && a.y + a.hh > b.y;
}
function enemyBox(e) {
  return { x: e.x - e.hw, y: e.y - e.hh, w: e.hw * 2, h: e.hh * 2 };
}
function stepEnemies(enemies, dt, franek) {
  for (const e of enemies) {
    if (!e.alive) continue;
    const def = ENEMY_DEFS[e.type];
    let dir = e.dir;
    const nearFranek = def.chaseRange > 0 && Math.abs(franek.x - e.x) <= def.chaseRange && Math.abs(franek.y - e.y) <= CHASE_VERTICAL_RANGE;
    if (nearFranek) dir = franek.x > e.x ? 1 : -1;
    if (e.patrol) {
      if (e.x <= e.patrol.minX) dir = 1;
      else if (e.x >= e.patrol.maxX) dir = -1;
    }
    e.dir = dir;
    e.x += dir * def.speed * dt;
    if (e.patrol) {
      e.x = Math.min(e.patrol.maxX, Math.max(e.patrol.minX, e.x));
    }
    e.animTime += dt;
  }
}
function resolveEnemyContact(franek, e) {
  const stomping = franek.vy > 0 && franek.y + franek.hh <= e.y + e.hh * 0.5;
  return stomping ? "stomp" : "damage";
}
function applyStomp(franek, e) {
  e.alive = false;
  franek.vy = STOMP_BOUNCE;
}
function attackBox(franek) {
  const reach = franek.hw + ATTACK_RANGE;
  const x = franek.facing > 0 ? franek.x : franek.x - reach;
  return { x, y: franek.y - franek.hh - 6, w: reach, h: franek.hh * 2 + 12 };
}
function enemyInAttackBox(e, box) {
  if (!e.alive) return false;
  const b = enemyBox(e);
  return box.x < b.x + b.w && box.x + box.w > b.x && box.y < b.y + b.h && box.y + box.h > b.y;
}
function enemyFrameIndex(e, fps) {
  return Math.floor(e.animTime * fps) % 2;
}

// ../../../../../tmp/cf-bundle/src/powerups.js
var SHIELD_DURATION = 8;
var SUPER_DURATION = 10;
var SUPER_MULTIPLIER = 2;
function createPowerupState() {
  return { shield: 0, super: 0 };
}
function stepPowerups(state, dt) {
  state.shield = Math.max(0, state.shield - dt);
  state.super = Math.max(0, state.super - dt);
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

// ../../../../../tmp/cf-bundle/src/render.js
function frameRect(atlas, name) {
  const f = atlas.frames[name];
  if (!f) throw new Error(`unknown atlas frame: ${name}`);
  return f;
}
function spriteScale(boardW, boardH) {
  const s = Math.floor(Math.min(boardW, boardH) / 240);
  return Math.max(2, Math.min(6, s));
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
var EMBEDDED_ATLAS_IMAGE = "data:image/png;base64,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";
async function loadAtlas() {
  const image = await loadImage(EMBEDDED_ATLAS_IMAGE);
  return { atlas: EMBEDDED_ATLAS, image };
}
function createRenderer(ctx, atlasData, image) {
  ctx.imageSmoothingEnabled = false;
  function drawFrame(name, x, y, scale = 1, flipX = false) {
    const f = frameRect(atlasData, name);
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    if (flipX) ctx.scale(-1, 1);
    ctx.drawImage(
      image,
      f.x,
      f.y,
      f.w,
      f.h,
      -f.w * scale / 2,
      -f.h * scale / 2,
      f.w * scale,
      f.h * scale
    );
    ctx.restore();
  }
  function drawParallax(scrollX, scrollY, w, h) {
    for (const layer of atlasData.parallax) {
      const f = frameRect(atlasData, layer.frame);
      const ox = parallaxOffset(layer.speed, scrollX, f.w);
      const oy = parallaxOffset(layer.speed * 0.5, scrollY, f.h);
      ctx.save();
      ctx.globalAlpha = layer.alpha;
      for (let px = -ox; px < w; px += f.w) {
        for (let py = -oy; py < h; py += f.h) {
          ctx.drawImage(image, f.x, f.y, f.w, f.h, px, py, f.w, f.h);
        }
      }
      ctx.restore();
    }
  }
  return { drawFrame, drawParallax };
}

// ../../../../../tmp/cf-bundle/src/game.js
var MAX_DT = 0.1;
var POWERUP_ICONS = { szczepionka: "\u{1F489}", tarcza: "\u{1F6E1}\uFE0F", super_leukocyt: "\u2B50" };
var POWERUP_GLOW = { szczepionka: "#78e68c", tarcza: "#6ec8ff", super_leukocyt: "#ffd93b" };
function computeDelta(lastTime, now, maxDt = MAX_DT) {
  if (lastTime == null) return 0;
  const dt = (now - lastTime) / 1e3;
  return Math.min(dt, maxDt);
}
function createGame(canvas, opts = {}) {
  const viewport = typeof opts.viewport === "function" ? opts.viewport : () => ({ width: window.innerWidth, height: window.innerHeight });
  const ctx = canvas.getContext("2d");
  const input = createInput(canvas);
  const audio = createAudio();
  let boardW = 0;
  let boardH = 0;
  let rafId = null;
  let lastTime = null;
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
  function loadLevel(index) {
    levelIndex = index;
    level = getLevel(index);
    collected = /* @__PURE__ */ new Set();
    collectedPowerups = /* @__PURE__ */ new Set();
    respawn = { x: level.spawn.x, y: level.spawn.y };
    activeCheckpoint = -1;
    franek = createPlatformerFranek(level.spawn.x, level.spawn.y);
    jumpBuffer = 0;
    enemies = (level.enemies || []).map(
      (e) => createEnemy(e.type, e.x, e.groundY, e.patrol)
    );
    powerups.shield = 0;
    powerups.super = 0;
    health = createHealth();
    attackTimer = 0;
    hurtTimer = 0;
    deathTimer = 0;
    particles = [];
    toast = { t: 0, text: "" };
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
  }
  function camera() {
    const camX = Math.min(Math.max(0, franek.x - boardW / 2), Math.max(0, level.worldW - boardW));
    const camY = Math.min(Math.max(0, franek.y - boardH / 2), Math.max(0, WORLD_H - boardH));
    return { x: camX, y: camY };
  }
  function step(dt) {
    elapsed += dt;
    if (deathTimer > 0) {
      deathTimer -= dt;
      updateAnimation(franek, dt);
      if (deathTimer <= 0) {
        franek.x = respawn.x;
        franek.y = respawn.y;
        franek.vx = 0;
        franek.vy = 0;
        franek.onGround = false;
        reviveHealth(health);
        setAnimation(franek, "idle");
      }
      return;
    }
    if (input.consumeJump()) jumpBuffer = 0.12;
    jumpBuffer = Math.max(0, jumpBuffer - dt);
    const events = stepPhysics(
      franek,
      input.state.vector.x,
      jumpBuffer > 0,
      dt,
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
    updateAnimation(franek, dt);
    if (input.consumeAction() && attackTimer <= 0) {
      attackTimer = ATTACK_DURATION;
      setAnimation(franek, "attack");
      const box = attackBox(franek);
      for (const e of enemies) {
        if (enemyInAttackBox(e, box)) defeatEnemy(e);
      }
    }
    if (attackTimer > 0) {
      attackTimer -= dt;
      if (attackTimer <= 0 && franek.anim.state === "attack") releaseCombatAnim();
    }
    if (hurtTimer > 0) {
      hurtTimer -= dt;
      if (hurtTimer <= 0 && franek.anim.state === "damage") releaseCombatAnim();
    }
    stepEnemies(enemies, dt, franek);
    for (const e of enemies) {
      if (!e.alive) continue;
      if (!boxesOverlap(franek, enemyBox(e))) continue;
      if (resolveEnemyContact(franek, e) === "stomp") {
        applyStomp(franek, e);
        defeatFeedback(e, true);
      } else if (!isInvincible(powerups) && health.invuln <= 0) {
        hurtFranek();
        if (isDead(health)) {
          setAnimation(franek, "death");
          deathTimer = 1;
          return;
        }
      }
    }
    level.leukocytes.forEach((l, i) => {
      if (!collected.has(i) && canCollect(franek.x, franek.y, franek.hw, franek.hh, l)) {
        collected.add(i);
        collectPoints(score, scoreMultiplier(powerups));
        audio.play("collect");
      }
    });
    (level.powerups || []).forEach((p, i) => {
      if (collectedPowerups.has(i)) return;
      if (!canCollect(franek.x, franek.y, franek.hw, franek.hh, p)) return;
      collectedPowerups.add(i);
      const effect = applyPowerup(powerups, p.type);
      audio.play("powerup");
      toast = { t: 1.6, text: POWERUP_LABELS[p.type] };
      if (effect.kind === "vaccine") {
        for (const e of enemies) {
          if (!e.alive) continue;
          e.alive = false;
          score.score += ENEMY_BASE_POINTS[e.type] * scoreMultiplier(powerups);
          defeatFeedback(e, false);
        }
        audio.play("hit");
        flash = { t: 0.35, color: "120, 230, 140" };
      } else if (effect.kind === "shield") {
        flash = { t: 0.25, color: "110, 200, 255" };
      } else {
        flash = { t: 0.25, color: "255, 217, 59" };
      }
    });
    stepPowerups(powerups, dt);
    stepHealth(health, dt);
    for (const pt of particles) pt.t += dt;
    particles = particles.filter((pt) => pt.t < 0.5);
    if (toast.t > 0) toast.t -= dt;
    if (flash.t > 0) flash.t -= dt;
    level.checkpoints.forEach((c, i) => {
      if (rectOverlap(franek.x, franek.y, franek.hw, franek.hh, c)) {
        if (i !== activeCheckpoint) audio.play("checkpoint");
        activeCheckpoint = i;
        respawn = { x: c.x + c.w / 2, y: c.y + c.h - franek.hh };
      }
    });
    if (rectOverlap(franek.x, franek.y, franek.hw, franek.hh, level.goal)) {
      const next = nextLevelIndex(levelIndex);
      if (next == null) finished = true;
      else loadLevel(next);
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
        flash = { t: 0.3, color: "255, 90, 90" };
        if (isDead(health)) {
          setAnimation(franek, "death");
          deathTimer = 1;
        }
      }
    }
  }
  function defeatEnemy(e) {
    e.alive = false;
    score.score += ENEMY_BASE_POINTS[e.type] * scoreMultiplier(powerups);
    defeatFeedback(e, false);
    audio.play("hit");
  }
  function defeatFeedback(e, stomp) {
    if (stomp) {
      score.score += ENEMY_BASE_POINTS[e.type] * scoreMultiplier(powerups);
      audio.play("hit");
    }
    particles.push({ x: e.x, y: e.y, t: 0, color: "190, 120, 220" });
  }
  function hurtFranek() {
    if (!takeDamage(health)) return;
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
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, boardW, boardH);
    const cam = camera();
    if (gfx) {
      const { atlas, renderer } = gfx;
      renderer.drawParallax(cam.x, cam.y, boardW, boardH);
      ctx.save();
      ctx.translate(-cam.x, -cam.y);
      drawLevelWorld(renderer);
      drawFranekSprite(renderer, atlas);
      ctx.restore();
    }
    drawHud();
    drawJoystick();
    drawActionButton();
  }
  function drawLevelWorld(renderer) {
    const scale = spriteScale(boardW, boardH);
    for (const p of level.platforms) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(p.x, p.y, p.w, p.h);
      ctx.clip();
      for (let tx = p.x; tx < p.x + p.w; tx += 32) {
        for (let ty = p.y; ty < p.y + p.h; ty += 32) {
          renderer.drawFrame("tile_platform", tx + 16, ty + 16, 1);
        }
      }
      ctx.restore();
    }
    level.leukocytes.forEach((l, i) => {
      if (collected.has(i)) return;
      const bob = Math.sin(elapsed * 3 + i) * 4;
      ctx.save();
      ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
      ctx.beginPath();
      ctx.arc(l.x, l.y + bob, 11 * (scale / 3), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#8f6bb5";
      ctx.beginPath();
      ctx.arc(l.x, l.y + bob, 4.5 * (scale / 3), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
    level.checkpoints.forEach((c, i) => {
      const active = i <= activeCheckpoint;
      ctx.save();
      ctx.strokeStyle = active ? "#ffd93b" : "#8f6bb5";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(c.x + c.w / 2, c.y + c.h);
      ctx.lineTo(c.x + c.w / 2, c.y);
      ctx.stroke();
      ctx.fillStyle = active ? "#ffd93b" : "#6b5a8e";
      ctx.beginPath();
      ctx.moveTo(c.x + c.w / 2, c.y);
      ctx.lineTo(c.x + c.w / 2 + 26, c.y + 10);
      ctx.lineTo(c.x + c.w / 2, c.y + 20);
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
  function drawEnemies(renderer) {
    const scale = spriteScale(boardW, boardH);
    const enemyAnims = gfx ? gfx.atlas.enemies : null;
    if (!enemyAnims) return;
    for (const e of enemies) {
      if (!e.alive) continue;
      const anim = enemyAnims[e.type];
      const idx = enemyFrameIndex(e, anim.fps);
      renderer.drawFrame(
        anim.frames[idx],
        e.x,
        e.y,
        scale * (e.type === "big" ? 1.3 : e.type === "medium" ? 1.1 : 1),
        e.dir < 0
      );
    }
  }
  function drawPowerups() {
    const scale = spriteScale(boardW, boardH);
    (level.powerups || []).forEach((p, i) => {
      if (collectedPowerups.has(i)) return;
      const bob = Math.sin(elapsed * 3 + i * 2) * 4;
      ctx.save();
      ctx.translate(p.x, p.y + bob);
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = POWERUP_GLOW[p.type];
      ctx.beginPath();
      ctx.arc(0, 0, 20 * (scale / 3), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.font = `${Math.round(18 * (scale / 3))}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(POWERUP_ICONS[p.type], 0, 1);
      ctx.restore();
    });
  }
  function drawParticles() {
    for (const pt of particles) {
      const k = pt.t / 0.5;
      ctx.save();
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = `rgb(${pt.color})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 10 + k * 46, 0, Math.PI * 2);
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
  function drawHud() {
    ctx.save();
    ctx.fillStyle = "#ffffff";
    ctx.font = "600 18px system-ui, sans-serif";
    ctx.textBaseline = "top";
    ctx.fillText(`Punkty: ${score.score}`, 16, 12);
    let hearts = "";
    for (let i = 0; i < MAX_HP; i++) hearts += i < health.hp ? "\u2665" : "\u2661";
    ctx.fillStyle = health.hp <= 1 ? "#ff6b6b" : "#ffffff";
    ctx.fillText(hearts, 16, 36);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(`Leukocyty: ${collected.size}/${level.leukocytes.length}`, 16, 60);
    if (score.combo > 1) {
      ctx.fillStyle = "#ffd93b";
      ctx.fillText(`Combo \xD7${score.combo}!`, 16, 84);
    }
    let py = 84 + (score.combo > 1 ? 24 : 0);
    if (isInvincible(powerups)) {
      ctx.fillStyle = "#6ec8ff";
      ctx.fillText(`\u{1F6E1} tarcza ${Math.ceil(powerups.shield)}s`, 16, py);
      py += 24;
    }
    if (powerups.super > 0) {
      ctx.fillStyle = "#ffd93b";
      ctx.fillText(`\u2B50 super leukocyt \xD72 \xB7 ${Math.ceil(powerups.super)}s`, 16, py);
    }
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
    ctx.fillText(level.name, boardW / 2, 12);
    if (toast.t > 0) {
      ctx.globalAlpha = Math.min(1, toast.t);
      ctx.fillStyle = "#ffd93b";
      ctx.font = "700 28px system-ui, sans-serif";
      ctx.fillText(toast.text, boardW / 2, 60);
      ctx.globalAlpha = 1;
      ctx.font = "600 18px system-ui, sans-serif";
    }
    if (audio.isMuted()) {
      ctx.textAlign = "right";
      ctx.fillText("\u{1F507} (M)", boardW - 16, 12);
    }
    if (finished) {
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
    const t = input.state.touch;
    if (!t) return;
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = "#4fc3f7";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(t.originX, t.originY, 60, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#4fc3f7";
    ctx.beginPath();
    ctx.arc(t.originX + t.dx, t.originY + t.dy, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  function frame(now) {
    if (paused) return;
    const dt = computeDelta(lastTime, now);
    lastTime = now;
    input.update();
    if (!finished) step(dt);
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
    else start();
  }
  function onFirstGesture() {
    audio.unlock();
    window.removeEventListener("pointerdown", onFirstGesture);
    window.removeEventListener("keydown", onFirstGesture);
  }
  function onKeyDown(e) {
    if (e.code === "KeyM") audio.toggleMute();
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
  }
  return {
    boot,
    resize,
    pause,
    start,
    getBoard: () => ({ w: boardW, h: boardH }),
    getFranek: () => franek,
    getRun: () => ({ levelIndex, level, score, collected, finished, enemies, powerups, health }),
    getAudio: () => audio
    // SFX API (#8/#9) — play("powerup") fires on power-up pickups
  };
}

// ../../../../../tmp/cf-bundle/entry.js
var STYLE = `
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
    image-rendering: crisp-edges;
    image-rendering: pixelated;
}
`;
function render(container, ctx) {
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
  hint.textContent = "Strza\u0142ki / WASD \u2014 ruch \xB7 Spacja / \u2191 \u2014 skok \xB7 X / J / K \u2014 atak \xB7 M \u2014 d\u017Awi\u0119k \xB7 dotyk: lewy d\xF3\u0142 joystick, prawy d\xF3\u0142 skok i akcja.";
  head.append(title, hint);
  const boardWrap = document.createElement("div");
  boardWrap.className = "cf-board-wrap";
  const canvas = document.createElement("canvas");
  canvas.className = "cf-canvas";
  boardWrap.append(canvas);
  root.append(head, boardWrap);
  container.append(style, root);
  const game = createGame(canvas, {
    viewport: () => ({ width: boardWrap.clientWidth, height: boardWrap.clientHeight })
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
