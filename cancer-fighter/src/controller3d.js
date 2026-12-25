// 3D movement core for cancer-fighter (#292) — pure ES module, no DOM/Three.js.
// Headless-testable with `node --test`; child C (#293) wires it into game.js.
//
// Coordinate convention: y-UP (three.js scene convention, same as render3d.js
// after worldToScene). The 2D board scale carries over: 1 unit = 1 world unit
// of the 2D design space (WORLD_H = 800), so Franek's half-extents below match
// his 2D sprite size. X/Z are the ground plane; Z is board depth (the 2D play
// plane sits near z ≈ 0, organ-world decorations live at z < 0).
//
// The player state is a point at the FEET: {x, y, z} with y = height of the
// feet above the terrain reference. Collision uses a vertical box around it.

// --- Tunable physics constants (child C retunes here) -----------------------
export const MOVE_SPEED = 260; // ground speed, world units / s
export const AIR_CONTROL = 0.6; // fraction of MOVE_SPEED usable mid-air
export const JUMP_VELOCITY = 520; // initial upward velocity on jump
export const GRAVITY = 1400; // downward acceleration, units / s²
export const MAX_FALL = 900; // terminal fall speed
export const TURN_RATE = 12; // facing yaw rad/s toward the movement dir
export const PLAYER_RADIUS = 22; // horizontal half-extent (matches 2D sprite)
export const PLAYER_HEIGHT = 64; // vertical extent of the collision box
export const GROUND_EPS = 0.5; // snap-to-ground tolerance

// Flat default terrain: height 0 everywhere. Worlds (#285) pass their own.
export function flatTerrain() {
  return 0;
}

// Create a fresh 3D controller state. `y` is the feet height (y-up).
export function createController3d(x = 0, y = 0, z = 0) {
  return {
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    onGround: true,
    facing: 0, // yaw angle in the XZ plane, radians; 0 faces +X
  };
}

// Obstacle helpers -----------------------------------------------------------

// Box obstacle: {type:"box", minX, maxX, minY, maxY, minZ, maxZ}.
export function makeBoxObstacle(cx, cy, cz, hx, hy, hz) {
  return {
    type: "box",
    minX: cx - hx,
    maxX: cx + hx,
    minY: cy - hy,
    maxY: cy + hy,
    minZ: cz - hz,
    maxZ: cz + hz,
  };
}

// Sphere obstacle: {type:"sphere", x, y, z, r}.
export function makeSphereObstacle(x, y, z, r) {
  return { type: "sphere", x, y, z, r };
}

// Does the player box (feet at p, half-extents PLAYER_RADIUS/HEIGHT) overlap
// an obstacle? Returns the penetration vector {x,y,z} pointing OUT of the
// obstacle (direction to push the player), or null when not overlapping.
function penetration(p, o) {
  const px0 = p.x - PLAYER_RADIUS;
  const px1 = p.x + PLAYER_RADIUS;
  const py0 = p.y;
  const py1 = p.y + PLAYER_HEIGHT;
  const pz0 = p.z - PLAYER_RADIUS;
  const pz1 = p.z + PLAYER_RADIUS;

  if (o.type === "sphere") {
    // Closest point on the player box to the sphere centre.
    const cx = Math.min(Math.max(o.x, px0), px1);
    const cy = Math.min(Math.max(o.y, py0), py1);
    const cz = Math.min(Math.max(o.z, pz0), pz1);
    let dx = o.x - cx;
    let dy = o.y - cy;
    let dz = o.z - cz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= o.r * o.r) return null;
    const d = Math.sqrt(d2);
    if (d < 1e-6) {
      // Centre inside the box — push out along the shallowest axis.
      const ox = Math.min(px1 - o.x, o.x - px0);
      const oy = Math.min(py1 - o.y, o.y - py0);
      const oz = Math.min(pz1 - o.z, o.z - pz0);
      if (ox <= oy && ox <= oz) return { x: o.x < (px0 + px1) / 2 ? -1 : 1, y: 0, z: 0, d: ox };
      if (oy <= oz) return { x: 0, y: o.y < (py0 + py1) / 2 ? -1 : 1, z: 0, d: oy };
      return { x: 0, y: 0, z: o.z < (pz0 + pz1) / 2 ? -1 : 1, d: oz };
    }
    const push = o.r - d;
    return { x: (-dx / d) * push, y: (-dy / d) * push, z: (-dz / d) * push, d: push };
  }

  // Box-vs-box AABB overlap.
  if (px1 <= o.minX || px0 >= o.maxX) return null;
  if (py1 <= o.minY || py0 >= o.maxY) return null;
  if (pz1 <= o.minZ || pz0 >= o.maxZ) return null;
  // Minimum translation along each axis; pick the shallowest.
  const dxp = o.maxX - px0; // push +x
  const dxn = px1 - o.minX; // push -x
  const dyp = o.maxY - py0;
  const dyn = py1 - o.minY;
  const dzp = o.maxZ - pz0;
  const dzn = pz1 - o.minZ;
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

// Resolve the player against every obstacle (one pass). Mutates p.
// Returns true when an obstacle supported the player from below.
function resolveObstacles(p, obstacles) {
  let supported = false;
  for (const o of obstacles) {
    const pen = penetration(p, o);
    if (!pen) continue;
    p.x += pen.x;
    p.y += pen.y;
    p.z += pen.z;
    // Kill velocity into the obstacle along the push normal.
    if (pen.x !== 0) {
      if ((pen.x > 0 && p.vx < 0) || (pen.x < 0 && p.vx > 0)) p.vx = 0;
    }
    if (pen.z !== 0) {
      if ((pen.z > 0 && p.vz < 0) || (pen.z < 0 && p.vz > 0)) p.vz = 0;
    }
    if (pen.y > 0 && p.vy < 0) {
      // Pushed up out of an obstacle — treat as standing on it.
      p.vy = 0;
      p.onGround = true;
      supported = true;
    } else if (pen.y < 0 && p.vy > 0) {
      p.vy = 0; // bonk on the underside
    }
  }
  return supported;
}

// Shortest angle from a to b.
export function angleDelta(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Advance the 3D simulation by dt seconds. Pure w.r.t. inputs — mutates `s`.
//   input.moveX / input.moveZ — intent in [-1, 1] in CAMERA space
//   input.camYaw              — camera yaw (radians); movement is rotated by it
//   input.jump                — true on the frame the jump button went down
//   world.terrainHeight(x, z) — ground height (y-up) at a ground point;
//                               defaults to flat 0 when omitted
//   world.obstacles           — array of box/sphere obstacles (see make*)
// Returns event flags { jumped, landed }.
export function stepController3d(s, input, dt, world = {}) {
  const events = { jumped: false, landed: false };
  const terrainHeight = world.terrainHeight || flatTerrain;
  const obstacles = world.obstacles || [];
  const wasOnGround = s.onGround;

  // --- Camera-relative horizontal intent -----------------------------------
  // Rotate (moveX, moveZ) by the camera yaw so "forward" always means
  // "away from the camera". Yaw 0 → +X is right, +Z is toward the viewer.
  const cy = Math.cos(input.camYaw || 0);
  const sy = Math.sin(input.camYaw || 0);
  let wx = input.moveX * cy - input.moveZ * sy;
  let wz = input.moveX * sy + input.moveZ * cy;
  const mag = Math.hypot(wx, wz);
  if (mag > 1) {
    wx /= mag;
    wz /= mag;
  }

  const speed = s.onGround ? MOVE_SPEED : MOVE_SPEED * AIR_CONTROL;
  s.vx = wx * speed;
  s.vz = wz * speed;

  // Facing follows the movement direction (smooth turn, XZ plane).
  if (mag > 0.01) {
    const target = Math.atan2(wz, wx);
    const delta = angleDelta(s.facing, target);
    const maxTurn = TURN_RATE * dt;
    s.facing += Math.abs(delta) <= maxTurn ? delta : Math.sign(delta) * maxTurn;
  }

  // --- Jump (grounded only) and gravity ------------------------------------
  if (input.jump && s.onGround) {
    s.vy = JUMP_VELOCITY;
    s.onGround = false;
    events.jumped = true;
  }
  s.vy = Math.max(s.vy - GRAVITY * dt, -MAX_FALL);

  // --- Integrate with substeps so fast motion cannot tunnel ----------------
  const dist = Math.hypot(s.vx * dt, s.vy * dt, s.vz * dt);
  const maxStep = PLAYER_RADIUS * 0.5;
  const steps = Math.min(8, Math.max(1, Math.ceil(dist / maxStep)));
  const h = dt / steps;

  for (let i = 0; i < steps; i++) {
    s.x += s.vx * h;
    s.y += s.vy * h;
    s.z += s.vz * h;
    const supported = resolveObstacles(s, obstacles);

    // Terrain: feet must not sink below the ground height.
    const ground = terrainHeight(s.x, s.z);
    if (s.y <= ground + GROUND_EPS && s.vy <= 0) {
      s.y = ground;
      s.vy = 0;
      s.onGround = true;
    } else if (!supported && s.y > ground + GROUND_EPS) {
      s.onGround = false;
    }
  }

  if (s.onGround && !wasOnGround) events.landed = true;
  return events;
}