// Headless tests for the procedural organ worlds (#265) — node --test.
// three.js geometry/materials work without a DOM, so themes, the transition
// easing and every organ world are testable here; the live WebGL integration
// (theme applied to the scene, parallax, dolly) is covered by tests/ui_smoke.py.
import test from "node:test";
import assert from "node:assert/strict";

import { LEVELS } from "../src/levels.js";
import {
  DEFAULT_THEME,
  ORGAN_THEMES,
  TRANSITION_DURATION,
  createOrganWorld,
  getTheme,
  transitionEase,
} from "../src/levels3d.js";

// --- themes -----------------------------------------------------------------

test("every level id has its own theme with a distinct background", () => {
  const ids = LEVELS.map((l) => l.id);
  assert.deepEqual(ids.sort(), Object.keys(ORGAN_THEMES).sort());
  const bgs = new Set();
  for (const id of ids) {
    const theme = getTheme(id);
    assert.equal(theme.id, id);
    assert.match(theme.bg, /^#[0-9a-f]{6}$/i);
    assert.ok(theme.fog && Number.isFinite(theme.fog.near) && theme.fog.far > theme.fog.near);
    assert.ok(theme.sun.intensity > 0 && theme.ambient.intensity > 0);
    assert.match(theme.platform.color, /^#[0-9a-f]{6}$/i);
    bgs.add(theme.bg);
  }
  // AC1: the three organs must be visually distinct — no shared background.
  assert.equal(bgs.size, ids.length, "each organ needs its own palette");
});

test("getTheme falls back to the neutral default for unknown ids", () => {
  const theme = getTheme("nieznany-organ");
  assert.equal(theme.id, DEFAULT_THEME.id);
  assert.equal(theme, DEFAULT_THEME);
  assert.equal(getTheme(undefined), DEFAULT_THEME);
});

test("only serce pulses its light; the heartbeat stays in [0,1]", () => {
  for (const id of ["naczynia", "pluca"]) {
    for (let t = 0; t < 5; t += 0.13) assert.equal(getTheme(id).pulse(t), 0);
  }
  const beat = getTheme("serce").pulse;
  let sawThump = false;
  for (let t = 0; t < 6; t += 0.01) {
    const v = beat(t);
    assert.ok(v >= 0 && v <= 1, `heartbeat out of range at ${t}: ${v}`);
    if (v > 0.5) sawThump = true;
  }
  assert.ok(sawThump, "the heartbeat must actually thump");
});

// --- transition easing ---------------------------------------------------------

test("transitionEase is clamped, monotonic and hits both endpoints", () => {
  assert.equal(transitionEase(0), 0);
  assert.equal(transitionEase(1), 1);
  assert.equal(transitionEase(-3), 0);
  assert.equal(transitionEase(7), 1);
  let prev = -1;
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const v = transitionEase(t);
    assert.ok(v >= prev, `ease must be monotonic at ${t}`);
    prev = v;
  }
  assert.ok(TRANSITION_DURATION > 0 && TRANSITION_DURATION < 3);
});

// --- organ worlds ---------------------------------------------------------------

function countMeshes(group) {
  let n = 0;
  group.traverse((o) => {
    if (o.isMesh) n += 1;
  });
  return n;
}

function namesWithPrefix(group, prefix) {
  const found = [];
  group.traverse((o) => {
    if (o.name && o.name.startsWith(prefix)) found.push(o.name);
  });
  return found;
}

test("each organ world builds a rich, named, layered scene for its level", () => {
  const expectations = {
    naczynia: ["vessel-ring-", "rbc-", "plasma-", "vessel-ridge-"],
    serce: ["chamber-", "fiber-", "valve-", "papillary-", "chorda-", "tissue-fold-"],
    pluca: ["bronchus-", "alveoli-", "bubble-", "membrane-", "wisp-"],
  };
  for (const level of LEVELS) {
    const world = createOrganWorld(level, getTheme(level.id));
    assert.ok(world.group.isObject3D);
    assert.equal(world.far.name, "organ-far");
    assert.equal(world.mid.name, "organ-mid");
    assert.equal(world.near.name, "organ-near"); // #287 foreground band
    assert.ok(countMeshes(world.group) >= 10, `${level.id}: too few meshes`);
    for (const prefix of expectations[level.id]) {
      assert.ok(
        namesWithPrefix(world.group, prefix).length > 0,
        `${level.id}: missing recognizable landmarks (${prefix}*)`
      );
    }
    // Landmarks stay behind the play plane — never in front of Franek/platforms.
    // (Check layer children: nested spheres carry local offsets inside clusters.)
    for (const layer of [world.far, world.mid, world.near]) {
      assert.ok(layer.children.length > 0, `${level.id}: empty decoration layer`);
      for (const child of layer.children) {
        assert.ok(
          child.position.z <= -40,
          `${level.id}: landmark ${child.name || "?"} at z=${child.position.z} blocks the play plane`
        );
      }
    }
    world.dispose();
  }
});

test("organ worlds are deterministic — same level yields the same layout", () => {
  const level = LEVELS[1]; // serce
  const a = createOrganWorld(level, getTheme(level.id));
  const b = createOrganWorld(level, getTheme(level.id));
  assert.equal(countMeshes(a.group), countMeshes(b.group));
  const pa = a.far.children.map((c) => `${c.position.x.toFixed(3)},${c.position.z.toFixed(3)}`);
  const pb = b.far.children.map((c) => `${c.position.x.toFixed(3)},${c.position.z.toFixed(3)}`);
  assert.deepEqual(pa, pb);
  a.dispose();
  b.dispose();
});

// --- #287 environment-detail additions ----------------------------------------

function meshesWithPrefix(group, prefix) {
  const found = [];
  group.traverse((o) => {
    if (o.isMesh && o.name && o.name.startsWith(prefix)) found.push(o);
  });
  return found;
}

test("naczynia suspends a drifting plasma-mote field (#287)", () => {
  const level = LEVELS.find((l) => l.id === "naczynia");
  const world = createOrganWorld(level, getTheme("naczynia"));
  const motes = meshesWithPrefix(world.group, "plasma-");
  assert.ok(motes.length >= 12, "naczynia needs a visible plasma mote field");
  const xs = motes.map((m) => m.position.x);
  world.update(2.5);
  assert.ok(
    motes.some((m, i) => m.position.x !== xs[i]),
    "plasma motes must drift while time passes"
  );
  for (const m of motes) {
    assert.ok(Number.isFinite(m.position.x) && Number.isFinite(m.position.y));
    assert.ok(m.material.transparent, "plasma motes read as suspended specks");
  }
  world.update(NaN); // odd elapsed must not throw
  world.dispose();
});

test("serce anchors its low valves with swaying chordae tendineae (#287)", () => {
  const level = LEVELS.find((l) => l.id === "serce");
  const world = createOrganWorld(level, getTheme("serce"));
  const chords = meshesWithPrefix(world.group, "chorda-");
  assert.ok(chords.length >= 6, "each low valve needs several chordae");
  const valves = meshesWithPrefix(world.group, "valve-");
  const lowValves = valves.filter((v) => v.position.y < -400);
  assert.ok(lowValves.length >= 1, "serce must keep at least one low (AV) valve");
  const rot0 = chords.map((c) => c.rotation.z);
  world.update(1.35);
  assert.ok(
    chords.some((c, i) => c.rotation.z !== rot0[i]),
    "chordae sway with the heartbeat"
  );
  for (const c of chords) {
    assert.ok(c.position.y > -800 && Number.isFinite(c.position.y), "chordae stay inside the chamber");
  }
  world.dispose();
});

test("pluca hangs translucent pleural membranes deep behind the bronchi (#287)", () => {
  const level = LEVELS.find((l) => l.id === "pluca");
  const world = createOrganWorld(level, getTheme("pluca"));
  const membranes = meshesWithPrefix(world.group, "membrane-");
  assert.ok(membranes.length >= 2, "pluca needs pleural membrane sheets");
  for (const m of membranes) {
    assert.ok(m.position.z < -450, "membranes stay in the deep layer");
    assert.ok(m.material.transparent && m.material.opacity < 0.5, "membranes stay translucent");
  }
  const op0 = membranes[0].material.opacity;
  world.update(1.9);
  assert.notEqual(membranes[0].material.opacity, op0, "membranes breathe with the tissue");
  world.dispose();
});

test("update animates landmarks over time and survives odd elapsed values", () => {
  const level = LEVELS[0]; // naczynia — drifting blood cells
  const world = createOrganWorld(level, getTheme(level.id));
  const cell = world.mid.children.find((c) => c.name.startsWith("rbc-"));
  assert.ok(cell, "naczynia must have red blood cells");
  const x0 = cell.position.x;
  world.update(2.5);
  const x1 = cell.position.x;
  assert.notEqual(x0, x1, "blood cells must drift while time passes");
  // Robustness: non-finite / negative elapsed must not throw or produce NaN.
  world.update(NaN);
  world.update(-4);
  assert.ok(Number.isFinite(cell.position.x) && Number.isFinite(cell.position.y));
  world.dispose();
});

test("dispose frees every geometry and material exactly once", () => {
  const world = createOrganWorld(LEVELS[2], getTheme("pluca"));
  // Materials are shared between landmarks — count unique instances, and note
  // that three.js re-disposes 'dispose' events for shared materials.
  const geometries = new Set();
  const materials = new Set();
  world.group.traverse((o) => {
    if (o.geometry) geometries.add(o.geometry);
    if (o.material) {
      if (Array.isArray(o.material)) o.material.forEach((m) => materials.add(m));
      else materials.add(o.material);
    }
  });
  assert.ok(geometries.size > 0 && materials.size > 0);
  const disposedGeometries = new Set();
  const disposedMaterials = new Set();
  geometries.forEach((g) => g.addEventListener("dispose", () => disposedGeometries.add(g)));
  materials.forEach((m) => m.addEventListener("dispose", () => disposedMaterials.add(m)));
  world.dispose();
  assert.equal(disposedGeometries.size, geometries.size, "every geometry disposed");
  assert.equal(disposedMaterials.size, materials.size, "every material disposed");
});

test("an unknown theme still yields a backdrop — never an empty white void", () => {
  const world = createOrganWorld({ id: "kosmos", worldW: 1000 }, getTheme("kosmos"));
  assert.ok(countMeshes(world.group) >= 1);
  assert.ok(namesWithPrefix(world.group, "organ-backdrop").length === 1);
  world.update(1);
  world.dispose();
});