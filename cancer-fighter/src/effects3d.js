// effects3d.js — cancer-fighter 2.0 juice layer (#267): stylized particle
// bursts, screen shake and burst presets for the WebGL renderer. The game logic
// stays untouched — render3d.js only *observes* state transitions (leukocyte /
// power-up pickup, tumour defeat, Franek hurt) and fires these effects here.
//
// Hard rules honoured:
// - Three.js stays vendored (../vendor/three.module.min.js); zero runtime fetch.
// - Node safety: the particle pool, shake maths and presets are pure functions
//   over typed arrays, so `node --test` can import them without a DOM/WebGL.
//   Everything three.js-related lives inside createEffects3D().

import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Points,
  PointsMaterial,
} from "../vendor/three.module.min.js";

export const PARTICLE_POOL_SIZE = 256; // ring buffer — bursts recycle the oldest slots
export const SHAKE_DECAY_PER_SEC = 2.4; // trauma drains fast: a shake reads as a punch, not a wobble
export const SHAKE_MAX_OFFSET = 15; // world units of camera offset at trauma = 1

// One preset per juice event. Colours are chosen to read on every organ theme
// (crimson vessel, maroon heart, teal lung) — light, saturated, additive.
export const BURST_PRESETS = {
  leukocyte: { color: "#dff1ff", count: 16, speed: 150, life: 0.5, rise: 55 },
  stomp: { color: "#c084fc", count: 22, speed: 215, life: 0.55, rise: 30 },
  attack: { color: "#a78bfa", count: 16, speed: 175, life: 0.5, rise: 30 },
  powerup: { color: "#ffd93b", count: 24, speed: 235, life: 0.65, rise: 70 },
  hurt: { color: "#ff5a5a", count: 18, speed: 195, life: 0.5, rise: 20 },
};

export const BURST_KINDS = Object.keys(BURST_PRESETS);

// Pure: "#rrggbb" -> [r, g, b] in 0..1 (sRGB, good enough for additive glow).
export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim());
  if (!m) return [1, 1, 1];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * Pure particle pool (typed arrays, ring-buffer cursor). `px/py` are scene
 * coordinates (y-up), `vx/vy` velocities, `r/g/b` base colours, `life/maxLife`
 * seconds. Dead particles keep life <= 0 and render as black (invisible under
 * additive blending) — no geometry shuffling needed.
 */
export function createParticlePool(size = PARTICLE_POOL_SIZE) {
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
    maxLife: new Float32Array(size),
  };
}

// Pure: activate `preset.count` particles at (x, y). `rand` injectable for tests.
export function spawnBurst(pool, x, y, preset, rand = Math.random) {
  const [r, g, b] = hexToRgb(preset.color);
  const n = Math.min(preset.count | 0, pool.size);
  for (let i = 0; i < n; i++) {
    const idx = pool.cursor;
    pool.cursor = (pool.cursor + 1) % pool.size;
    const ang = rand() * Math.PI * 2;
    const spd = preset.speed * (0.4 + 0.6 * rand());
    pool.px[idx] = x;
    pool.py[idx] = y;
    pool.vx[idx] = Math.cos(ang) * spd;
    pool.vy[idx] = Math.sin(ang) * spd + (preset.rise || 0) * (0.5 + rand());
    // Slight per-particle tint jitter keeps bursts from looking like one blob.
    const j = 0.85 + 0.3 * rand();
    pool.r[idx] = Math.min(1, r * j);
    pool.g[idx] = Math.min(1, g * j);
    pool.b[idx] = Math.min(1, b * j);
    const life = preset.life * (0.7 + 0.6 * rand());
    pool.life[idx] = life;
    pool.maxLife[idx] = life;
  }
}

// Pure: advance the simulation. Scene space is y-up, so the default gravity
// pulls particles down (-y). Returns the number of still-alive particles.
export function stepPool(pool, dt, gravity = -260) {
  let alive = 0;
  for (let i = 0; i < pool.size; i++) {
    if (pool.life[i] <= 0) continue;
    pool.life[i] -= dt;
    if (pool.life[i] <= 0) {
      pool.life[i] = 0;
      continue;
    }
    pool.vy[i] += gravity * dt;
    pool.px[i] += pool.vx[i] * dt;
    pool.py[i] += pool.vy[i] * dt;
    alive++;
  }
  return alive;
}

// --- screen shake (pure) ------------------------------------------------------

export function addTrauma(trauma, amount) {
  return Math.min(1, Math.max(0, trauma) + amount);
}

export function decayTrauma(trauma, dt) {
  return Math.max(0, trauma - SHAKE_DECAY_PER_SEC * Math.max(0, dt));
}

// Pure: deterministic sine-noise camera offset. Quadratic in trauma so the end
// of a shake settles quickly instead of drifting.
export function shakeOffset(trauma, elapsed) {
  const t = Math.min(1, Math.max(0, trauma));
  if (t <= 0) return { x: 0, y: 0 };
  const s = t * t;
  return {
    x: Math.sin(elapsed * 61.7) * SHAKE_MAX_OFFSET * s,
    y: Math.cos(elapsed * 53.3 + 2.1) * SHAKE_MAX_OFFSET * 0.7 * s,
  };
}

/**
 * DOM/three half: a single additive Points cloud driven by the pure pool above.
 * Returns { burst, addTrauma, update, offset, dispose } for render3d.js.
 */
export function createEffects3D(scene) {
  const pool = createParticlePool();
  const positions = new Float32Array(pool.size * 3);
  const colors = new Float32Array(pool.size * 3);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  const material = new PointsMaterial({
    size: 9,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    sizeAttenuation: true,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false; // particles span the whole board; culling would pop
  scene.add(points);

  let trauma = 0;
  const tint = new Color();

  function burst(x, y, kind) {
    const preset = BURST_PRESETS[kind] || BURST_PRESETS.attack;
    spawnBurst(pool, x, y, preset);
  }

  // Advance particles + write faded colours into the geometry attributes.
  function update(dt, elapsed) {
    trauma = decayTrauma(trauma, dt);
    stepPool(pool, dt);
    for (let i = 0; i < pool.size; i++) {
      const i3 = i * 3;
      if (pool.life[i] <= 0) {
        colors[i3] = 0;
        colors[i3 + 1] = 0;
        colors[i3 + 2] = 0; // additive black = invisible
        continue;
      }
      positions[i3] = pool.px[i];
      positions[i3 + 1] = pool.py[i];
      positions[i3 + 2] = 14; // float slightly in front of the play plane
      const fade = Math.min(1, pool.life[i] / Math.max(0.001, pool.maxLife[i]));
      tint.setRGB(pool.r[i] * fade, pool.g[i] * fade, pool.b[i] * fade);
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

  return { burst, addTrauma(amount) { trauma = addTrauma(trauma, amount); }, update, offset, dispose };
}