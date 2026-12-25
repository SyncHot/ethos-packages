// Power-ups (#9): three friendly boosts Franek can pick up on the boards.
//   szczepionka   — instant: cleanses every tumour on the current board.
//   tarcza        — shield: invulnerable for SHIELD_DURATION seconds.
//   super_leukocyt— super white blood cell: double points for SUPER_DURATION s.
// Pure state + pure helpers, headless-testable; src/game.js applies the effects
// (defeatAllEnemies from enemies.js) and draws the feedback.

export const POWERUP_TYPES = ["szczepionka", "tarcza", "super_leukocyt"];

export const SHIELD_DURATION = 8; // s of invulnerability from a tarcza
export const SUPER_DURATION = 10; // s of double points from a super leukocyt
export const SUPER_MULTIPLIER = 2; // score multiplier while super is active

// Active power-up timers for the current run/level.
export function createPowerupState() {
  return { shield: 0, super: 0 };
}

// Tick both timers down to zero. Returns nothing — read state.shield / state.super.
export function stepPowerups(state, dt) {
  state.shield = Math.max(0, state.shield - dt);
  state.super = Math.max(0, state.super - dt);
}

// True while a tarcza keeps Franek safe from tumour contact.
export function isInvincible(state) {
  return state.shield > 0;
}

// Score multiplier for the current moment (super leukocyt → ×2).
export function scoreMultiplier(state) {
  return state.super > 0 ? SUPER_MULTIPLIER : 1;
}

// Apply a pickup. Returns an effect descriptor the game acts on:
//   {kind: "vaccine"} — caller defeats all enemies on the board
//   {kind: "shield"} / {kind: "super"} — timers already set here.
// Throws on an unknown type so level data mistakes fail fast.
export function applyPowerup(state, type) {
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

// Kid-friendly label for the HUD / feedback text.
export const POWERUP_LABELS = {
  szczepionka: "Szczepionka!",
  tarcza: "Tarcza!",
  super_leukocyt: "Super leukocyt ×2!",
};