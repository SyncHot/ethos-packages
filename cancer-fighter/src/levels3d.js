// levels3d.js — cancer-fighter 2.0: procedural 3D organ worlds (#265).
// Each of the three boards (naczynia → serce → płuca) gets its own recognisable
// world: palette, fog, light mood, background geometry and landmark props —
// built from Three.js primitives only (no GLTF, no runtime fetch), seeded so a
// level always looks identical (deterministic builds + testable layouts).
//
// Contract with render3d.js:
// - getTheme(levelId) returns the theme the renderer applies to scene
//   background/fog/lights/platform material; unknown ids fall back to DEFAULT_THEME.
// - createOrganWorld(level, theme) returns { group, far, mid, near, update, dispose }:
//   `group` is added to the level group (world coordinates, y already flipped by
//   the caller), `far`/`mid`/`near` are depth sub-layers the renderer shifts against
//   the camera for parallax (`near` = closest decoration band, #287),
//   `update(elapsed)` animates the landmarks each frame and `dispose()` frees the
//   per-level geometries/materials.
// - Collision/platform logic stays in game.js + levels.js untouched — this module
//   only decorates; platforms themselves are still built from LEVELS by render3d.
//
// Node safety: pure three.js, no DOM — `node --test` imports it directly.

import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
} from "../vendor/three.module.min.js";
import { WORLD_H } from "./levels.js";

// Level-transition dolly (render3d.js): seconds from level load to settled camera.
export const TRANSITION_DURATION = 0.7;

// Pure ease-out for the transition; clamped, monotonic, e(0)=0 e(1)=1.
export function transitionEase(t) {
  const x = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - x, 3);
}

// --- deterministic RNG (mulberry32 + FNV-1a string seed) ---------------------

function seedFrom(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- themes ------------------------------------------------------------------
// One theme per organ: scene mood + terrain tint + optional light pulse.
// `pulse(elapsed)` in [0,1] modulates the sun intensity (heartbeat on serce).

export const DEFAULT_THEME = {
  id: "default",
  name: "—",
  bg: "#0b1020",
  farBg: "#111c3a",
  fog: { color: "#111c3a", near: 520, far: 2900 },
  ambient: { color: "#bfd4ff", intensity: 0.55 },
  sun: { color: "#ffffff", intensity: 1.5 },
  platform: { color: "#6b5a8e", roughness: 0.92 },
  accent: "#8f6bb5",
  pulse() {
    return 0;
  },
};

// Heartbeat curve (serce): a lub-dub double thump per ~0.92 s, in [0,1].
function heartbeat(t) {
  const period = 0.92;
  const ph = ((t % period) + period) % period;
  const thump = (center, width, amp) =>
    amp * Math.exp(-((ph - center) * (ph - center)) / (2 * width * width));
  return Math.min(1, thump(0.1, 0.05, 1) + thump(0.34, 0.065, 0.55));
}

export const ORGAN_THEMES = {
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
    },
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
    pulse: heartbeat,
  },
  // Płuca — airy lung tissue: cool teal haze, branching bronchi, grape-like
  // alveoli clusters breathing and oxygen bubbles rising.
  pluca: {
    id: "pluca",
    name: "Płuca",
    bg: "#0d2130",
    farBg: "#081724",
    fog: { color: "#16405a", near: 560, far: 3100 },
    ambient: { color: "#bfe8ff", intensity: 0.65 },
    sun: { color: "#dff3ff", intensity: 1.2 },
    platform: { color: "#4f8fa3", roughness: 0.88 },
    accent: "#ff9ec4",
    pulse() {
      return 0;
    },
  },
};

// Theme lookup by level id (LEVELS[i].id); unknown ids get the neutral default.
// The finale arena carries the id "płuca" (boss.js BOSS_ARENA) while the theme
// table is keyed by the ASCII level id — map it so the duel keeps the lungs mood
// (#289; before this the arena silently fell back to DEFAULT_THEME).
const THEME_ID_ALIASES = { "płuca": "pluca" };
export function getTheme(levelId) {
  return ORGAN_THEMES[THEME_ID_ALIASES[levelId] || levelId] || DEFAULT_THEME;
}

// --- material helpers ---------------------------------------------------------

function stdMat(color, opts = {}) {
  return new MeshStandardMaterial({ color, roughness: 0.75, ...opts });
}

// --- organ world builders ------------------------------------------------------
// Every builder fills `far` (deep layer, z ≤ -260), `mid` (near-depth layer,
// -40 ≥ z ≥ -260) and/or `near` (closest decoration band, -40 ≥ z ≥ -95, #287)
// and registers per-frame updaters. Landmarks never sit in front of the play
// plane (z > -40 stays clear for platforms/Franek).

function addBackdrop(far, theme, worldW) {
  const backdrop = new Mesh(
    new PlaneGeometry(worldW + 6000, WORLD_H + 2400),
    new MeshBasicMaterial({ color: theme.farBg })
  );
  backdrop.position.set(worldW / 2, -WORLD_H / 2, -900);
  backdrop.name = "organ-backdrop";
  far.add(backdrop);
}

// Naczynia: vessel ring segments in the depth + drifting red blood cells +
// suspended plasma motes (#287) + near-depth wall ridges framing the board.
function buildNaczynia(far, mid, near, worldW, rnd, updaters) {
  const ringMat = stdMat("#5a1220", { roughness: 0.95 });
  for (let i = 0; i < 7; i++) {
    const ring = new Mesh(
      new TorusGeometry(540 + rnd() * 180, 44 + rnd() * 18, 10, 26),
      ringMat
    );
    ring.position.set(
      ((i + 0.5) / 7) * worldW + (rnd() - 0.5) * 160,
      -WORLD_H / 2 + (rnd() - 0.5) * 260,
      -320 - rnd() * 280
    );
    ring.rotation.z = rnd() * Math.PI;
    ring.name = `vessel-ring-${i}`;
    const base = ring.rotation.z;
    const spin = (rnd() - 0.5) * 0.12;
    updaters.push((elapsed) => {
      ring.rotation.z = base + elapsed * spin;
    });
    far.add(ring);
  }

  // Red blood cells — squashed discs drifting across the vessel, wrapping around.
  const rbcMat = stdMat("#e04a3a", { roughness: 0.5, emissive: "#5a0f08" });
  const span = worldW + 500;
  for (let i = 0; i < 14; i++) {
    const cell = new Mesh(new SphereGeometry(13, 14, 10), rbcMat);
    cell.scale.set(1, 0.38, 1); // biconcave-disc silhouette
    const baseX = rnd() * span;
    const baseY = -120 - rnd() * (WORLD_H - 240);
    const z = -70 - rnd() * 200;
    const speed = 14 + rnd() * 22;
    cell.position.set(baseX, baseY, z);
    cell.name = `rbc-${i}`;
    updaters.push((elapsed) => {
      cell.position.x = ((((baseX + elapsed * speed) % span) + span) % span) - 250;
      cell.position.y = baseY + Math.sin(elapsed * 0.9 + i) * 12;
      cell.rotation.y = elapsed * 0.8 + i;
      cell.rotation.x = 0.35 + Math.sin(elapsed * 0.6 + i * 2) * 0.2;
    });
    mid.add(cell);
  }

  // Plasma motes (#287) — tiny pale specks suspended in the blood plasma,
  // drifting slower than the red cells and wrapping around the vessel.
  const plasmaMat = stdMat("#f2e3c2", {
    roughness: 0.4,
    emissive: "#40351a",
    transparent: true,
    opacity: 0.7,
  });
  for (let i = 0; i < 18; i++) {
    const mote = new Mesh(new SphereGeometry(2.5 + rnd() * 2.5, 8, 6), plasmaMat);
    const baseX = rnd() * span;
    const baseY = -140 - rnd() * (WORLD_H - 280);
    const z = -60 - rnd() * 180;
    const speed = 6 + rnd() * 10;
    mote.position.set(baseX, baseY, z);
    mote.name = `plasma-${i}`;
    updaters.push((elapsed) => {
      mote.position.x = ((((baseX + elapsed * speed) % span) + span) % span) - 250;
      mote.position.y = baseY + Math.sin(elapsed * 0.6 + i * 1.3) * 9;
    });
    mid.add(mote);
  }

  // Near-depth vessel wall ridges (#287) — dark bulges hugging the closest
  // allowed decoration band, framing the play plane without crossing it.
  const ridgeMat = stdMat("#4a0e1c", { roughness: 0.95 });
  for (let i = 0; i < 4; i++) {
    const ridge = new Mesh(new BoxGeometry(180 + rnd() * 120, 60 + rnd() * 40, 26), ridgeMat);
    ridge.position.set(
      ((i + 0.5) / 4) * worldW + (rnd() - 0.5) * 200,
      i % 2 === 0 ? -WORLD_H + 40 + rnd() * 30 : -60 - rnd() * 40,
      -50 - rnd() * 40
    );
    ridge.rotation.z = (rnd() - 0.5) * 0.4;
    ridge.name = `vessel-ridge-${i}`;
    near.add(ridge);
  }
}

// Serce: chamber bulges in the depth + myocardial fibre ridges + valve rings
// pulsing with the heartbeat + chordae tendineae anchoring the low valves (#287)
// + near-depth tissue folds framing the board.
function buildSerce(far, mid, near, worldW, rnd, updaters) {
  const chamberMat = stdMat("#4a0f26", { roughness: 0.92 });
  for (let i = 0; i < 4; i++) {
    const chamber = new Mesh(new SphereGeometry(250 + rnd() * 190, 20, 16), chamberMat);
    chamber.position.set(
      ((i + 0.5) / 4) * worldW + (rnd() - 0.5) * 220,
      -WORLD_H / 2 + (rnd() - 0.5) * 300,
      -380 - rnd() * 260
    );
    chamber.scale.z = 0.55; // flatten against the backdrop
    chamber.name = `chamber-${i}`;
    far.add(chamber);
  }

  // Myocardial fibres — long ridges crossing the depth, slight tilt each.
  const fiberMat = stdMat("#61183a", { roughness: 0.9 });
  for (let i = 0; i < 5; i++) {
    const fiber = new Mesh(new BoxGeometry(420 + rnd() * 260, 26 + rnd() * 16, 20), fiberMat);
    fiber.position.set(
      ((i + 0.5) / 5) * worldW + (rnd() - 0.5) * 180,
      -140 - rnd() * (WORLD_H - 260),
      -300 - rnd() * 220
    );
    fiber.rotation.z = (rnd() - 0.5) * 0.7;
    fiber.name = `fiber-${i}`;
    far.add(fiber);
  }

  const valveMat = stdMat("#c2405e", { roughness: 0.55, emissive: "#3d0a18" });
  const chordaMat = stdMat("#d9a0b4", { roughness: 0.6 });
  for (let i = 0; i < 3; i++) {
    const vx = ((i + 0.5) / 3) * worldW + (rnd() - 0.5) * 140;
    const vy = i % 2 === 0 ? -WORLD_H + 90 + rnd() * 80 : -140 - rnd() * 90;
    const vz = -90 - rnd() * 130;
    const valveR = 92 + rnd() * 48;
    const valve = new Mesh(new TorusGeometry(valveR, 15 + rnd() * 6, 10, 30), valveMat);
    valve.position.set(vx, vy, vz);
    valve.name = `valve-${i}`;
    const phase = i * 0.31;
    updaters.push((elapsed) => {
      const beat = heartbeat(elapsed + phase);
      const s = 1 + 0.16 * beat;
      valve.scale.set(s, s, 1);
      valveMat.emissiveIntensity = 0.35 + 0.95 * beat;
    });
    mid.add(valve);

    // Chordae tendineae (#287) — thin cords anchoring the low (AV) valves down
    // toward the papillary muscles; they sway gently with each heartbeat.
    if (i % 2 === 0) {
      const floorY = -WORLD_H + 30;
      const topY = vy - valveR * 0.7;
      const len = Math.max(40, topY - floorY);
      for (let c = 0; c < 3; c++) {
        const chord = new Mesh(new CylinderGeometry(1.6, 2.6, len, 6), chordaMat);
        const dx = (c - 1) * (valveR * 0.45);
        chord.position.set(vx + dx, floorY + len / 2, vz + (rnd() - 0.5) * 20);
        const tilt = (rnd() - 0.5) * 0.16;
        chord.rotation.z = tilt;
        chord.name = `chorda-${i}-${c}`;
        updaters.push((elapsed) => {
          const sway = Math.sin(elapsed * 1.7 + i + c) * 0.05 * (0.4 + heartbeat(elapsed + phase));
          chord.rotation.z = tilt + sway;
        });
        mid.add(chord);
      }
    }
  }

  // Papillary muscles — small cones anchoring the valves in the near depth.
  const papillaryMat = stdMat("#7c2444", { roughness: 0.8 });
  for (let i = 0; i < 3; i++) {
    const muscle = new Mesh(new ConeGeometry(16 + rnd() * 8, 52 + rnd() * 20, 8), papillaryMat);
    muscle.position.set(
      ((i + 0.5) / 3) * worldW + (rnd() - 0.5) * 120,
      -WORLD_H + 60 + rnd() * 60,
      -60 - rnd() * 90
    );
    muscle.rotation.z = Math.PI + (rnd() - 0.5) * 0.4; // point down into the floor
    muscle.name = `papillary-${i}`;
    mid.add(muscle);
  }

  // Near-depth myocardial folds (#287) — soft tissue bulges in the closest
  // allowed band, framing the chambers without crossing the play plane.
  const foldMat = stdMat("#5a1230", { roughness: 0.9 });
  for (let i = 0; i < 3; i++) {
    const fold = new Mesh(new SphereGeometry(60 + rnd() * 40, 12, 10), foldMat);
    fold.scale.set(1.5, 0.8, 0.45);
    fold.position.set(
      ((i + 0.5) / 3) * worldW + (rnd() - 0.5) * 220,
      i % 2 === 0 ? -WORLD_H + 60 + rnd() * 40 : -80 - rnd() * 60,
      -50 - rnd() * 40
    );
    fold.name = `tissue-fold-${i}`;
    near.add(fold);
  }
}

// Płuca: a branching bronchus tree in the depth, breathing alveoli clusters,
// rising oxygen bubbles, pleural membranes deep behind the bronchi (#287) and
// near-depth tissue wisps framing the board.
function buildPluca(far, mid, near, worldW, rnd, updaters) {
  const bronchusMat = stdMat("#d98aa0", { roughness: 0.8 });

  // Recursive branch: one cylinder per segment, two children per node.
  function branch(x, y, z, len, angle, depth) {
    const seg = new Mesh(new CylinderGeometry(len * 0.055, len * 0.085, len, 8), bronchusMat);
    // Cylinder is Y-aligned; tilt it by `angle` and place its midpoint outward.
    seg.position.set(x + (Math.sin(angle) * len) / 2, y + (Math.cos(angle) * len) / 2, z);
    seg.rotation.z = -angle;
    seg.name = `bronchus-${depth}`;
    far.add(seg);
    if (depth <= 0) return;
    const spread = 0.42 + rnd() * 0.3;
    branch(x + Math.sin(angle) * len, y + Math.cos(angle) * len, z, len * 0.62, angle - spread, depth - 1);
    branch(x + Math.sin(angle) * len, y + Math.cos(angle) * len, z, len * 0.62, angle + spread, depth - 1);
  }
  // Three trunks fanning up from the ground line, behind the play plane.
  for (let i = 0; i < 3; i++) {
    branch(
      ((i + 0.5) / 3) * worldW + (rnd() - 0.5) * 160,
      -WORLD_H + 40,
      -330 - rnd() * 120,
      300 + rnd() * 90,
      (rnd() - 0.5) * 0.3,
      3
    );
  }

  // Alveoli — grape-like sphere clusters that breathe in and out.
  const alveolusMat = stdMat("#ff9ec4", { roughness: 0.55, emissive: "#4a1025" });
  for (let c = 0; c < 6; c++) {
    const cluster = new Group();
    cluster.name = `alveoli-${c}`;
    const cx = ((c + 0.5) / 6) * worldW + (rnd() - 0.5) * 140;
    const cy = -220 - rnd() * 380;
    const cz = -90 - rnd() * 190;
    const n = 6 + Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) {
      const sac = new Mesh(new SphereGeometry(10 + rnd() * 10, 12, 10), alveolusMat);
      const a = (i / n) * Math.PI * 2;
      sac.position.set(Math.cos(a) * 16, Math.sin(a) * 16, (rnd() - 0.5) * 14);
      cluster.add(sac);
    }
    cluster.position.set(cx, cy, cz);
    const phase = rnd() * Math.PI * 2;
    updaters.push((elapsed) => {
      const s = 1 + 0.06 * Math.sin(elapsed * 1.3 + phase);
      cluster.scale.set(s, s, s);
    });
    mid.add(cluster);
  }

  // Oxygen bubbles — translucent spheres rising through the tissue, wrapping.
  const bubbleMat = stdMat("#bfe9ff", {
    roughness: 0.2,
    emissive: "#1a3a4a",
    transparent: true,
    opacity: 0.55,
  });
  for (let i = 0; i < 16; i++) {
    const bubble = new Mesh(new SphereGeometry(4 + rnd() * 5, 10, 8), bubbleMat);
    const baseX = rnd() * worldW;
    const offset = rnd() * 800;
    const speed = 26 + rnd() * 30;
    bubble.position.set(baseX, -760, -50 - rnd() * 190);
    bubble.name = `bubble-${i}`;
    updaters.push((elapsed) => {
      bubble.position.y = -760 + (((elapsed * speed + offset) % 800) + 800) % 800;
      bubble.position.x = baseX + Math.sin(elapsed * 0.7 + i) * 14;
    });
    mid.add(bubble);
  }

  // Pleural membranes (#287) — large translucent sheets deep behind the bronchi
  // that breathe with the tissue (shared opacity swell + per-sheet scale).
  const membraneMat = stdMat("#8fd4e6", {
    roughness: 0.9,
    transparent: true,
    opacity: 0.16,
    side: DoubleSide,
  });
  const membranes = [];
  for (let i = 0; i < 3; i++) {
    const membrane = new Mesh(
      new PlaneGeometry(640 + rnd() * 320, 460 + rnd() * 220),
      membraneMat
    );
    membrane.position.set(
      ((i + 0.5) / 3) * worldW + (rnd() - 0.5) * 200,
      -WORLD_H / 2 + (rnd() - 0.5) * 200,
      -540 - rnd() * 160
    );
    membrane.rotation.z = (rnd() - 0.5) * 0.3;
    membrane.name = `membrane-${i}`;
    membranes.push(membrane);
    far.add(membrane);
  }
  updaters.push((elapsed) => {
    const b = Math.sin(elapsed * 0.9);
    membraneMat.opacity = 0.13 + 0.05 * (0.5 + 0.5 * b);
    for (let i = 0; i < membranes.length; i++) {
      const s = 1 + 0.03 * Math.sin(elapsed * 0.9 + i * 0.7);
      membranes[i].scale.set(s, s, 1);
    }
  });

  // Near-depth tissue wisps (#287) — small pale motes drifting just behind the
  // play plane (the closest allowed decoration band), giving foreground depth.
  const wispMat = stdMat("#f6c9d8", { roughness: 0.5, transparent: true, opacity: 0.5 });
  for (let i = 0; i < 4; i++) {
    const wisp = new Mesh(new SphereGeometry(9 + rnd() * 7, 10, 8), wispMat);
    wisp.scale.set(1.6, 0.7, 0.8);
    const baseX = rnd() * worldW;
    const baseY = -200 - rnd() * (WORLD_H - 380);
    wisp.position.set(baseX, baseY, -45 - rnd() * 45);
    wisp.name = `wisp-${i}`;
    updaters.push((elapsed) => {
      wisp.position.x = baseX + Math.sin(elapsed * 0.5 + i * 1.7) * 30;
      wisp.position.y = baseY + Math.sin(elapsed * 0.8 + i) * 16;
    });
    near.add(wisp);
  }
}

// --- world factory -------------------------------------------------------------

/**
 * Build the decorative organ world for one level. Pure three.js + seeded RNG:
 * the same (level, theme) always yields the same layout. Returns
 * { group, far, mid, near, update(elapsed), dispose() }.
 */
export function createOrganWorld(level, theme = getTheme(level && level.id)) {
  const group = new Group();
  group.name = "organ-world";
  const far = new Group();
  far.name = "organ-far";
  const mid = new Group();
  mid.name = "organ-mid";
  const near = new Group();
  near.name = "organ-near"; // closest decoration band (#287)
  group.add(far, mid, near);

  const worldW = (level && level.worldW) || 2400;
  const rnd = mulberry32(seedFrom(theme.id));
  const updaters = [];

  addBackdrop(far, theme, worldW);
  if (theme.id === "naczynia") buildNaczynia(far, mid, near, worldW, rnd, updaters);
  else if (theme.id === "serce") buildSerce(far, mid, near, worldW, rnd, updaters);
  else if (theme.id === "pluca") buildPluca(far, mid, near, worldW, rnd, updaters);
  // Unknown themes keep just the tinted backdrop — never a white void.

  return {
    group,
    far,
    mid,
    near,
    update(elapsed) {
      const t = Number.isFinite(elapsed) ? elapsed : 0;
      for (let i = 0; i < updaters.length; i++) updaters[i](t);
    },
    dispose() {
      group.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    },
  };
}