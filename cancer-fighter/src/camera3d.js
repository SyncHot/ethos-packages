// Third-person camera for cancer-fighter (#292) — pure ES module, no DOM.
// Headless-testable with `node --test`; child C (#293) feeds it the player
// state from controller3d.js and reads `position`/`lookAt` for three.js.
//
// Convention (shared with controller3d.js): y-up world, yaw in radians on the
// XZ plane. The camera's ground forward direction at yaw θ is
//   F(θ) = (-sin θ, cos θ)
// so at θ = 0 the camera looks toward +Z and sits behind the player at -Z.
// controller3d.stepController3d rotates moveX/moveZ by the same camYaw, so
// "forward" input always moves away from the camera.

// --- Tunable constants (child C retunes here) -------------------------------
export const DEFAULT_DISTANCE = 420; // orbit radius, world units
export const MIN_DISTANCE = 160;
export const MAX_DISTANCE = 900;
export const EYE_HEIGHT = 60; // camera height above the player's feet
export const SMOOTH = 8; // follow damping rate (1/s); higher = snappier
export const MIN_PITCH = 0.08; // rad, nearly horizontal
export const MAX_PITCH = 1.25; // rad, near top-down
export const TERRAIN_CLEARANCE = 24; // camera must stay this far above ground

export function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

// Create a fresh TPP camera state orbiting `target` (any {x,y,z}).
export function createCamera3d(options = {}) {
  return {
    yaw: options.yaw || 0,
    pitch: clamp(options.pitch ?? 0.42, MIN_PITCH, MAX_PITCH),
    distance: clamp(options.distance ?? DEFAULT_DISTANCE, MIN_DISTANCE, MAX_DISTANCE),
    // Smoothed world position; starts at the ideal orbit position so the
    // first frame does not fly in from the origin.
    x: 0,
    y: 0,
    z: 0,
    initialised: false,
  };
}

// Orbit input from keyboard/mouse/touch: deltas in radians. Mutates cam.
export function orbitCamera3d(cam, dYaw = 0, dPitch = 0) {
  cam.yaw += dYaw;
  cam.pitch = clamp(cam.pitch + dPitch, MIN_PITCH, MAX_PITCH);
}

// Dolly input (wheel/pinch): changes the orbit radius. Mutates cam.
export function dollyCamera3d(cam, deltaDistance = 0) {
  cam.distance = clamp(cam.distance + deltaDistance, MIN_DISTANCE, MAX_DISTANCE);
}

// Ideal (unsmoothed) camera position for a target and terrain sampler.
// `terrainHeight(x, z)` is optional; when given, the orbit distance is
// shortened so the camera never dips below ground + TERRAIN_CLEARANCE.
export function idealCameraPosition(cam, target, terrainHeight) {
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  // Ground forward F = (-sin yaw, cos yaw); camera sits behind the target.
  const fx = -Math.sin(cam.yaw);
  const fz = Math.cos(cam.yaw);
  let dist = cam.distance;
  if (terrainHeight) {
    // March inward from the ideal position until above the terrain.
    let found = false;
    for (let t = 1; t >= 0.25 - 1e-9; t -= 0.125) {
      const d = cam.distance * t;
      const px = target.x - fx * d * cp;
      const pz = target.z - fz * d * cp;
      const py = target.y + EYE_HEIGHT + cam.distance * sp * t;
      if (py >= terrainHeight(px, pz) + TERRAIN_CLEARANCE) {
        dist = d;
        found = true;
        break;
      }
    }
    if (!found) dist = cam.distance * 0.25;
  }
  const px = target.x - fx * dist * cp;
  const pz = target.z - fz * dist * cp;
  let py = target.y + EYE_HEIGHT + dist * sp;
  // Hard floor: the ideal position itself never sits below the terrain.
  if (terrainHeight) py = Math.max(py, terrainHeight(px, pz) + TERRAIN_CLEARANCE);
  return { x: px, y: py, z: pz };
}

// Advance the camera toward its ideal orbit position around `target`.
// Frame-rate independent exponential smoothing. Mutates cam; returns cam.
export function updateCamera3d(cam, target, dt, terrainHeight) {
  const ideal = idealCameraPosition(cam, target, terrainHeight);
  if (!cam.initialised) {
    cam.x = ideal.x;
    cam.y = ideal.y;
    cam.z = ideal.z;
    cam.initialised = true;
    return cam;
  }
  const k = 1 - Math.exp(-SMOOTH * dt);
  cam.x += (ideal.x - cam.x) * k;
  cam.y += (ideal.y - cam.y) * k;
  cam.z += (ideal.z - cam.z) * k;
  // Hard floor: never below the terrain, whatever smoothing did.
  if (terrainHeight) {
    const floor = terrainHeight(cam.x, cam.z) + TERRAIN_CLEARANCE;
    if (cam.y < floor) cam.y = floor;
  }
  return cam;
}

// Where the camera looks: the target itself (optionally raised a bit so the
// player sits slightly below screen centre). Pure helper for child C.
export function cameraLookAt(target) {
  return { x: target.x, y: target.y + EYE_HEIGHT * 0.5, z: target.z };
}