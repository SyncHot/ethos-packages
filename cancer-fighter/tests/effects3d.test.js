// Headless tests for the juice layer (#267) — node --test. The particle pool,
// shake maths and burst presets are pure (typed arrays, injectable RNG), so the
// whole effects contract is pinned here; createEffects3D itself needs a DOM/
// WebGL scene and is covered by the Playwright smoke (tests/ui_smoke.py).
import test from "node:test";
import assert from "node:assert/strict";

import {
  PARTICLE_POOL_SIZE,
  BURST_PRESETS,
  BURST_KINDS,
  hexToRgb,
  createParticlePool,
  spawnBurst,
  stepPool,
  addTrauma,
  decayTrauma,
  shakeOffset,
  SHAKE_DECAY_PER_SEC,
  SHAKE_MAX_OFFSET,
} from "../src/effects3d.js";

// Deterministic RNG so the pool assertions are stable.
function lcg(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test("hexToRgb parses #rrggbb into 0..1 channels and falls back to white", () => {
  assert.deepEqual(hexToRgb("#ff8000"), [1, 0.5019607843137255, 0]);
  assert.deepEqual(hexToRgb("#000000"), [0, 0, 0]);
  assert.deepEqual(hexToRgb("nonsense"), [1, 1, 1]); // never throws on bad input
});

test("every burst preset is well-formed and covers the juice events", () => {
  // render3d.js fires exactly these kinds — a rename must fail here, not at runtime.
  for (const kind of ["leukocyte", "stomp", "attack", "powerup", "hurt"]) {
    assert.ok(BURST_KINDS.includes(kind), `missing burst preset: ${kind}`);
    const p = BURST_PRESETS[kind];
    assert.match(p.color, /^#[0-9a-f]{6}$/i);
    assert.ok(p.count > 0 && Number.isInteger(p.count));
    assert.ok(p.speed > 0 && p.life > 0);
  }
});

test("spawnBurst activates exactly preset.count particles with finite state", () => {
  const pool = createParticlePool(64);
  const rand = lcg(7);
  spawnBurst(pool, 100, -200, BURST_PRESETS.stomp, rand);
  let alive = 0;
  for (let i = 0; i < pool.size; i++) {
    if (pool.life[i] > 0) {
      alive++;
      assert.ok(Number.isFinite(pool.px[i]) && Number.isFinite(pool.py[i]));
      assert.ok(Number.isFinite(pool.vx[i]) && Number.isFinite(pool.vy[i]));
      assert.ok(pool.r[i] >= 0 && pool.r[i] <= 1);
      assert.ok(pool.life[i] <= pool.maxLife[i]);
    }
  }
  assert.equal(alive, BURST_PRESETS.stomp.count);
});

test("spawnBurst recycles via the ring cursor when the pool is smaller", () => {
  const pool = createParticlePool(8);
  spawnBurst(pool, 0, 0, { color: "#ffffff", count: 20, speed: 100, life: 1 }, lcg());
  let alive = 0;
  for (let i = 0; i < pool.size; i++) if (pool.life[i] > 0) alive++;
  assert.equal(alive, 8); // clamped to the pool size — never overflows
});

test("stepPool moves particles, applies gravity and expires them", () => {
  const pool = createParticlePool(16);
  spawnBurst(pool, 0, 0, { color: "#ffffff", count: 4, speed: 100, life: 0.5 }, lcg(3));
  const x0 = pool.px[0];
  const vy0 = pool.vy[0];
  stepPool(pool, 0.1); // one tick: everything moved, none expired yet
  assert.notEqual(pool.px[0], x0);
  assert.ok(pool.vy[0] < vy0); // gravity pulled the vertical velocity down
  for (let i = 0; i < 60; i++) stepPool(pool, 0.05); // 3 s — all lives (<=0.5 s) gone
  let alive = 0;
  for (let i = 0; i < pool.size; i++) if (pool.life[i] > 0) alive++;
  assert.equal(alive, 0);
  assert.equal(stepPool(pool, 0.016), 0); // idempotent on a dead pool
});

test("trauma clamps to [0,1] and decays at the documented rate", () => {
  assert.equal(addTrauma(0.2, 0.5), 0.7);
  assert.equal(addTrauma(0.9, 0.5), 1); // clamped
  assert.equal(addTrauma(-1, 0.3), 0.3); // negative trauma normalised
  assert.ok(Math.abs(decayTrauma(1, 1 / SHAKE_DECAY_PER_SEC)) < 1e-9);
  assert.equal(decayTrauma(0.3, 10), 0); // never goes negative
  assert.equal(decayTrauma(0.5, -1), 0.5); // negative dt is a no-op
});

test("shakeOffset is zero at rest and bounded by SHAKE_MAX_OFFSET", () => {
  assert.deepEqual(shakeOffset(0, 1.23), { x: 0, y: 0 });
  for (let t = 0; t < 5; t += 0.13) {
    const o = shakeOffset(1, t);
    assert.ok(Math.abs(o.x) <= SHAKE_MAX_OFFSET + 1e-9);
    assert.ok(Math.abs(o.y) <= SHAKE_MAX_OFFSET + 1e-9);
    // Quadratic falloff: half trauma shakes at most a quarter as far.
    const half = shakeOffset(0.5, t);
    assert.ok(Math.abs(half.x) <= Math.abs(o.x) / 4 + 1e-9);
  }
});

test("the particle pool defaults to the documented size", () => {
  assert.equal(createParticlePool().size, PARTICLE_POOL_SIZE);
});