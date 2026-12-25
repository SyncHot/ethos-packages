// Procedural WebAudio SFX (#8) — no external audio assets, ever.
// Pure data (SFX_DEFS, THEME_NOTES) and pure helpers are testable headless under
// `node --test`; the AudioContext is created lazily in the browser only after the
// first user gesture (autoplay policy). Importing this module never touches
// window/AudioContext.

export const SFX_NAMES = ["jump", "collect", "hit", "powerup", "checkpoint"];

export const WAVES = new Set(["sine", "square", "sawtooth", "triangle"]);

// Frequency-sweep voice definitions. `from`→`to` Hz over `duration` seconds with an
// exponential ramp; `gain` is the peak linear gain (kept low — kids' ears, laptop
// speakers). Pure thresholds live in validateSfxDef so tests can guard them.
export const SFX_DEFS = {
  jump: { wave: "square", from: 320, to: 660, duration: 0.18, gain: 0.22 },
  collect: { wave: "sine", from: 880, to: 1320, duration: 0.15, gain: 0.28 },
  hit: { wave: "sawtooth", from: 220, to: 70, duration: 0.3, gain: 0.32 },
  powerup: { wave: "triangle", from: 440, to: 1760, duration: 0.4, gain: 0.28 },
  checkpoint: { wave: "sine", from: 523, to: 784, duration: 0.25, gain: 0.26 },
};

// Optional short motif (C5–E5–G5–C6): [freqHz, startSec, durSec], played once on
// unlock. Pure data — no assets, headless-testable.
export const THEME_NOTES = [
  [523.25, 0.0, 0.18],
  [659.25, 0.18, 0.18],
  [783.99, 0.36, 0.18],
  [1046.5, 0.54, 0.4],
];

export const MUTE_STORAGE_KEY = "franek…uted";

// Pure validation of a voice definition — the headless-testable "thresholds".
export function validateSfxDef(def) {
  if (!def || typeof def !== "object") return false;
  if (!WAVES.has(def.wave)) return false;
  if (!(def.from > 0 && def.to > 0)) return false;
  if (!(def.duration >= 0.05 && def.duration <= 1.5)) return false;
  if (!(def.gain > 0 && def.gain <= 0.5)) return false;
  return true;
}

// Pure: total motif length in seconds (last note's end).
export function themeDuration(notes = THEME_NOTES) {
  let end = 0;
  for (const [, start, dur] of notes) end = Math.max(end, start + dur);
  return end;
}

// Pure: is this note sequence a sane non-overlapping ascending motif?
export function validateTheme(notes = THEME_NOTES) {
  if (!Array.isArray(notes) || notes.length === 0) return false;
  let prevEnd = 0;
  for (const [freq, start, dur] of notes) {
    if (!(freq > 0 && dur > 0)) return false;
    if (start < prevEnd - 1e-9) return false; // no overlap
    prevEnd = start + dur;
  }
  return true;
}

// Browser factory. Everything AudioContext-related is lazy: `unlock()` runs on the
// first user gesture, `play()` is a silent no-op before that or when muted.
export function createAudio() {
  let ctx = null;
  let master = null;
  let themePlayed = false;
  let muted = false;
  try {
    muted = typeof localStorage !== "undefined" && localStorage.getItem(MUTE_STORAGE_KEY) === "1";
  } catch {
    muted = false; // private mode / file:// — stay unmuted
  }

  function ensureCtx() {
    if (ctx) return ctx;
    const Ctor =
      typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
    if (!Ctor) return null; // headless or unsupported — silent by design
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(ctx.destination);
    return ctx;
  }

  // Call from the first pointer/key gesture (autoplay policy). Safe to call often.
  function unlock() {
    const c = ensureCtx();
    if (!c) return false;
    if (c.state === "suspended") c.resume().catch(() => {});
    if (!themePlayed) {
      themePlayed = true;
      playTheme();
    }
    return true;
  }

  // One procedural voice: oscillator with an exponential frequency sweep and a
  // quick attack / exponential decay envelope. No-op when muted or unavailable.
  function playSfx(name) {
    if (muted) return;
    const def = SFX_DEFS[name];
    if (!def || !validateSfxDef(def)) return;
    const c = ensureCtx();
    if (!c || c.state !== "running") return; // wait for unlock() before making noise
    const t = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = def.wave;
    osc.frequency.setValueAtTime(def.from, t);
    osc.frequency.exponentialRampToValueAtTime(def.to, t + def.duration);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(def.gain, t + 0.015); // fast attack
    gain.gain.exponentialRampToValueAtTime(0.0001, t + def.duration); // decay to silence
    osc.connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + def.duration + 0.02);
  }

  // Optional short motif — one triangle-wave arpeggio through the same master gain.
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
      gain.gain.setValueAtTime(0.0001, t0 + start);
      gain.gain.exponentialRampToValueAtTime(0.22, t0 + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + start + dur);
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
      // storage unavailable — mute stays session-only
    }
    return muted;
  }

  return {
    unlock,
    play: playSfx,
    playTheme,
    toggleMute,
    isMuted: () => muted,
  };
}