// models3d.js — cancer-fighter 2.0: procedural Three.js models (#266).
// Franek (7 animation states), the three tumour types and the three power-ups,
// all built from primitives — no external GLTF/asset files, no runtime fetch.
//
// Contract with render3d.js:
// - Every factory returns { group, update(...) }; `group` is positioned by the
//   renderer at the entity's world position (y already flipped to three.js y-up).
// - Models are built around their own centre: Franek's feet sit at local y=-15
//   and his head top at ~+15, matching the 24×30 px hitbox (FRANEK_HW/HH);
//   tumours are sized to their per-type hitbox half-extents.
// - `update` is called once per rendered frame with the live game state; it may
//   mutate the group (joints, scale, material emissive/opacity) but never reads
//   the DOM. Everything here is pure three.js, so `node --test` can import it.
//
// Animation smoothing: each model keeps a `pose` of joint values and lerps them
// toward per-state targets every frame (exponential approach), which gives the
// smooth state transitions the ticket asks for without a skeleton/clip system.

import {
  BoxGeometry,
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
} from "../vendor/three.module.min.js";

// Franek hitbox half-extents (src/franek.js) — the model is built to these.
export const FRANEK_MODEL_HH = 15;

// Defeat feedback timeline (seconds): squash first, then poof-out.
export const DEFEAT_SQUASH_TIME = 0.12;
export const DEFEAT_POOF_TIME = 0.3;
export const DEFEAT_FX_DURATION = DEFEAT_SQUASH_TIME + DEFEAT_POOF_TIME;

function stdMat(color, opts = {}) {
  return new MeshStandardMaterial({ color, roughness: 0.6, ...opts });
}

// ---------------------------------------------------------------------------
// Franek — a stylised 6-year-old boy: cap, head, torso, two arms, two legs.
// States (src/franek.js ANIMATIONS): idle, run, jump, land, attack, damage,
// death. `franek.anim.time` resets on every state change, so it doubles as the
// time-within-state used by the one-shot states (land/attack/damage/death).
// ---------------------------------------------------------------------------
export function createFranekModel() {
  const group = new Group();
  group.name = "franek";
  // Inner body group carries the bob/scale; the outer group is positioned by the
  // renderer every frame, so the model must never write group.position.
  const body = new Group();
  body.name = "franek-body";
  group.add(body);

  const skinMat = stdMat("#ffd9b3", { roughness: 0.7 });
  const shirtMat = stdMat("#4fc3f7", { roughness: 0.55, emissive: "#000000" });
  const shortsMat = stdMat("#2c3e70", { roughness: 0.8 });
  const capMat = stdMat("#e74c3c", { roughness: 0.6 });
  const eyeMat = stdMat("#1f2430", { roughness: 0.3 });

  // Legs pivot at the hips (y=-5); each leg hangs 10 px down to the feet (-15).
  function makeLeg(sideX) {
    const pivot = new Group();
    pivot.position.set(sideX, -5, 0);
    const leg = new Mesh(new CapsuleGeometry(2.6, 7, 3, 8), shortsMat);
    leg.position.y = -5;
    leg.castShadow = true;
    pivot.add(leg);
    const shoe = new Mesh(new BoxGeometry(4.6, 2.6, 6.4), eyeMat);
    shoe.position.set(0, -9.6, 1);
    pivot.add(shoe);
    body.add(pivot);
    return pivot;
  }
  const legL = makeLeg(-3.6);
  const legR = makeLeg(3.6);

  // Torso: capsule from the hips up to the shoulders.
  const torso = new Mesh(new CapsuleGeometry(6.4, 7, 4, 12), shirtMat);
  torso.position.y = 1;
  torso.castShadow = true;
  body.add(torso);

  // Head + cap + eyes (the cap brim points +z so facing reads at a glance).
  const head = new Mesh(new SphereGeometry(6.2, 18, 14), skinMat);
  head.position.y = 9.4;
  head.castShadow = true;
  body.add(head);
  const cap = new Mesh(new SphereGeometry(6.6, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), capMat);
  cap.position.y = 10.2;
  body.add(cap);
  const brim = new Mesh(new BoxGeometry(7.5, 1.2, 4.5), capMat);
  brim.position.set(0, 10.4, 4.6);
  body.add(brim);
  const eyeL = new Mesh(new SphereGeometry(0.9, 8, 8), eyeMat);
  eyeL.position.set(-2.2, 9.6, 5.6);
  body.add(eyeL);
  const eyeR = eyeL.clone();
  eyeR.position.x = 2.2;
  body.add(eyeR);

  // Arms pivot at the shoulders (y=+4.5, x=±7.6) and hang 9 px down.
  function makeArm(sideX) {
    const pivot = new Group();
    pivot.position.set(sideX, 4.5, 0);
    const arm = new Mesh(new CapsuleGeometry(2.1, 6.5, 3, 8), skinMat);
    arm.position.y = -4.5;
    arm.castShadow = true;
    pivot.add(arm);
    body.add(pivot);
    return pivot;
  }
  const armL = makeArm(-7.6);
  const armR = makeArm(7.6);

  // Smoothed pose values (lerped toward per-state targets every frame).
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
    fall: 0, // death: rotation about z toward the ground
    facingYaw: 0,
    flash: 0, // damage: red emissive pulse on the shirt
  };

  function update(franek, dt) {
    const a = franek.anim || { state: "idle", time: 0 };
    const t = a.time || 0;
    const state = a.state;
    // Per-state joint targets.
    let tLegL = 0, tLegR = 0, tArmL = 0, tArmR = 0, tLean = 0, tTwist = 0;
    let tBodyY = 0, tScaleXZ = 1, tScaleY = 1, tFall = 0, tFlash = 0;

    if (state === "run") {
      const swing = Math.sin(t * 10);
      tLegL = swing * 0.85;
      tLegR = -swing * 0.85;
      tArmL = -swing * 0.65;
      tArmR = swing * 0.65;
      tLean = 0.16;
      tBodyY = Math.abs(Math.cos(t * 10)) * 1.3;
    } else if (state === "jump") {
      tLegL = -0.95; // legs tucked up/back
      tLegR = -0.55;
      tArmL = -2.5; // arms thrown up
      tArmR = -2.5;
      tLean = -0.08;
      tScaleY = 1.06;
    } else if (state === "land") {
      const s = Math.max(0, 1 - t / 0.18); // squash decays over ~0.18 s
      tScaleY = 1 - 0.28 * s;
      tScaleXZ = 1 + 0.18 * s;
      tLegL = 0.25;
      tLegR = 0.25;
      tArmL = -0.6;
      tArmR = -0.6;
    } else if (state === "attack") {
      const p = Math.min(1, t / 0.25); // ATTACK_DURATION from enemies.js
      const swing = -2.6 + 3.6 * Math.min(1, p * 1.7); // wind-up → forward punch
      tArmR = swing;
      tArmL = -0.5;
      tTwist = 0.45 * (1 - p);
      tLean = 0.12;
    } else if (state === "damage") {
      tLean = -0.38; // knocked back
      tArmL = -1.9; // arms flail up
      tArmR = -1.9;
      tLegL = 0.4;
      tLegR = -0.2;
      tFlash = Math.max(0, 1 - t / 0.35);
    } else if (state === "death") {
      const p = Math.min(1, t / 0.55);
      tFall = p * (Math.PI / 2) * 0.94; // topple over backwards
      tBodyY = -2.5 * p;
      tArmL = -1.4;
      tArmR = -1.4;
      tLegL = 0.3;
      tLegR = 0.3;
    } else {
      // idle — gentle breathing bob + tiny arm sway.
      tBodyY = Math.sin(t * 2.2) * 0.55;
      tArmL = Math.sin(t * 2.2) * 0.09;
      tArmR = -Math.sin(t * 2.2) * 0.09;
    }

    const k = dt > 0 ? 1 - Math.exp(-14 * dt) : 1; // smoothing (snappy but fluid)
    pose.legL += (tLegL - pose.legL) * k;
    pose.legR += (tLegR - pose.legR) * k;
    pose.armL += (tArmL - pose.armL) * k;
    pose.armR += (tArmR - pose.armR) * k;
    pose.lean += (tLean - pose.lean) * k;
    pose.twist += (tTwist - pose.twist) * k;
    pose.bodyY += (tBodyY - pose.bodyY) * k;
    pose.scaleXZ += (tScaleXZ - pose.scaleXZ) * k;
    pose.scaleY += (tScaleY - pose.scaleY) * k;
    pose.fall += (tFall - pose.fall) * Math.min(1, k * 0.8);
    pose.flash += (tFlash - pose.flash) * k;
    // Facing: smooth turn toward the movement direction (3/4 view reads best).
    const targetYaw = (franek.facing >= 0 ? 1 : -1) * 0.55;
    pose.facingYaw += (targetYaw - pose.facingYaw) * k;

    legL.rotation.x = pose.legL;
    legR.rotation.x = pose.legR;
    armL.rotation.x = pose.armL;
    armR.rotation.x = pose.armR;
    torso.rotation.x = pose.lean;
    torso.rotation.y = pose.twist;
    head.position.y = 9.4 + pose.bodyY * 0.6;
    cap.position.y = 10.2 + pose.bodyY * 0.6;
    brim.position.y = 10.4 + pose.bodyY * 0.6;
    eyeL.position.y = 9.6 + pose.bodyY * 0.6;
    eyeR.position.y = 9.6 + pose.bodyY * 0.6;
    body.position.y = pose.bodyY * 0.35; // subtle whole-body bob (outer group stays renderer-owned)
    group.scale.set(pose.scaleXZ, pose.scaleY, pose.scaleXZ);
    group.rotation.z = -pose.fall * (franek.facing >= 0 ? 1 : -1);
    group.rotation.y = pose.facingYaw;
    // Damage flash: red emissive pulse on the shirt material.
    const f = pose.flash;
    shirtMat.emissive.setRGB(f * 0.9, 0, 0);
  }

  return { group, update };
}

// ---------------------------------------------------------------------------
// Tumours — three clearly distinct types (size / shape / colour):
//   small  — smooth violet blob (r≈11, hitbox 24×24)
//   medium — spiky magenta crystal (r≈15, hitbox 32×32), chases Franek
//   big    — lumpy dark-purple mass (r≈20, hitbox 44×44)
// update(e, dt, opts): idle wobble/patrol, faster wobble + lean while chasing,
// squash on stomp and poof-out on defeat (opts.fx = {t, kind} or null).
// ---------------------------------------------------------------------------
export const TUMOUR_COLORS = { small: "#b06ab3", medium: "#c2559f", big: "#8e44ad" };

function addEyes(group, r, mat) {
  const white = stdMat("#ffffff", { roughness: 0.25 });
  const pupil = stdMat("#1f2430", { roughness: 0.3 });
  for (const side of [-1, 1]) {
    const eye = new Mesh(new SphereGeometry(r * 0.22, 10, 10), white);
    eye.position.set(side * r * 0.38, r * 0.25, r * 0.82);
    group.add(eye);
    const pup = new Mesh(new SphereGeometry(r * 0.1, 8, 8), pupil);
    pup.position.set(side * r * 0.38, r * 0.25, r * 0.98);
    group.add(pup);
  }
  return mat;
}

export function createTumourModel(type) {
  const group = new Group();
  group.name = `tumour-${type}`;
  const color = TUMOUR_COLORS[type] || "#c2559f";
  const bodyMat = stdMat(color, {
    roughness: 0.75,
    flatShading: type !== "small", // crystalline facets for medium/big
    emissive: "#000000",
    transparent: true, // needed for the defeat poof fade
    opacity: 1,
  });

  let r = 12;
  if (type === "small") {
    r = 11;
    const blob = new Mesh(new IcosahedronGeometry(r, 1), bodyMat);
    blob.castShadow = true;
    group.add(blob);
    const bump = new Mesh(new SphereGeometry(r * 0.45, 12, 10), bodyMat);
    bump.position.set(r * 0.55, r * 0.4, -r * 0.2);
    group.add(bump);
  } else if (type === "medium") {
    r = 15;
    const core = new Mesh(new IcosahedronGeometry(r, 0), bodyMat);
    core.castShadow = true;
    group.add(core);
    // Six spikes along the axes — unmistakably "spiky" next to the smooth small.
    // (Reach stays inside the big tumour's silhouette so type sizes read clearly.)
    const spikeGeo = new ConeGeometry(3, 7, 6);
    const dirs = [
      [1, 0, 0, 0, 0, -Math.PI / 2],
      [-1, 0, 0, 0, 0, Math.PI / 2],
      [0, 1, 0, 0, 0, 0],
      [0, -1, 0, 0, 0, Math.PI],
      [0, 0, 1, Math.PI / 2, 0, 0],
      [0, 0, -1, -Math.PI / 2, 0, 0],
    ];
    for (const [dx, dy, dz, rx, ry, rz] of dirs) {
      const spike = new Mesh(spikeGeo, bodyMat);
      spike.position.set(dx * (r + 1.5), dy * (r + 1.5), dz * (r + 1.5));
      spike.rotation.set(rx, ry, rz);
      group.add(spike);
    }
  } else {
    // big — a lumpy cluster of three fused blobs.
    r = 20;
    const main = new Mesh(new IcosahedronGeometry(r, 1), bodyMat);
    main.castShadow = true;
    group.add(main);
    const lumpA = new Mesh(new IcosahedronGeometry(r * 0.5, 1), bodyMat);
    lumpA.position.set(r * 0.62, r * 0.35, r * 0.15);
    group.add(lumpA);
    const lumpB = new Mesh(new IcosahedronGeometry(r * 0.38, 1), bodyMat);
    lumpB.position.set(-r * 0.55, -r * 0.3, r * 0.3);
    group.add(lumpB);
  }
  addEyes(group, r, bodyMat);

  // Smoothed wobble phase so type switches / respawns don't pop.
  let wobble = 0;

  function update(e, dt, opts = {}) {
    const chasing = !!opts.chasing;
    const fx = opts.fx || null;
    const speed = chasing ? 8 : 4.2;
    const target = Math.sin((e.animTime || 0) * speed) * (chasing ? 0.11 : 0.07);
    wobble += (target - wobble) * Math.min(1, (dt || 0.016) * 18);

    if (fx) {
      // Defeat feedback: squash (stomp) or knockback spin (attack), then poof.
      const t = fx.t;
      if (t < DEFEAT_SQUASH_TIME) {
        const s = t / DEFEAT_SQUASH_TIME;
        const depth = fx.kind === "stomp" ? 0.78 : 0.55;
        group.scale.set(1 + 0.45 * s, 1 - depth * s, 1 + 0.45 * s);
        group.rotation.y = fx.kind === "attack" ? s * 2.2 : 0;
      } else {
        const p = Math.min(1, (t - DEFEAT_SQUASH_TIME) / DEFEAT_POOF_TIME);
        const grow = 1 + 0.8 * p;
        group.scale.set(grow, grow, grow);
        bodyMat.opacity = 1 - p;
        bodyMat.emissive.setRGB(0.5 * (1 - p), 0.25 * (1 - p), 0.5 * (1 - p));
      }
      return;
    }

    group.scale.set(1 - wobble * 0.5, 1 + wobble, 1 - wobble * 0.5);
    // Lean into the direction of travel; chasers lean harder.
    const dir = e.dir >= 0 ? 1 : -1;
    group.rotation.z = -dir * (chasing ? 0.18 : 0.07) + wobble * 0.4;
    group.rotation.y = 0;
    bodyMat.opacity = 1;
    // Chase pulse: the medium glows while it hunts Franek.
    const glow = chasing ? 0.35 + Math.sin((e.animTime || 0) * 10) * 0.15 : 0;
    bodyMat.emissive.setRGB(glow * 0.55, 0, glow * 0.55);
  }

  return { group, update };
}

// ---------------------------------------------------------------------------
// Power-ups — recognisable solids with a glow, floating + spinning:
//   szczepionka    — a syringe (barrel + needle + plunger), green glow
//   tarcza         — a hexagonal shield badge, blue glow
//   super_leukocyt — a glowing white cell with a golden aura ring
// ---------------------------------------------------------------------------
export const POWERUP_COLORS = {
  szczepionka: "#78e68c",
  tarcza: "#6ec8ff",
  super_leukocyt: "#ffd93b",
};

export function createPowerupModel(type) {
  const group = new Group();
  group.name = `powerup-${type}`;
  const color = POWERUP_COLORS[type] || "#ffffff";
  const glowMat = stdMat(color, {
    roughness: 0.35,
    emissive: color,
    emissiveIntensity: 0.55,
  });

  if (type === "szczepionka") {
    // Syringe pointing up: plunger, flange, barrel, needle.
    const barrel = new Mesh(new CylinderGeometry(4.4, 4.4, 13, 14), stdMat("#eafff0", {
      roughness: 0.25,
      emissive: color,
      emissiveIntensity: 0.35,
    }));
    group.add(barrel);
    const needle = new Mesh(new CylinderGeometry(0.9, 0.15, 7, 8), stdMat("#cfd8dc", { roughness: 0.2, metalness: 0.6 }));
    needle.position.y = 10;
    group.add(needle);
    const plunger = new Mesh(new CylinderGeometry(5.4, 5.4, 2.4, 14), glowMat);
    plunger.position.y = -7.6;
    group.add(plunger);
    const stem = new Mesh(new CylinderGeometry(1.4, 1.4, 4, 8), glowMat);
    stem.position.y = -5.4;
    group.add(stem);
  } else if (type === "tarcza") {
    // Hexagonal shield badge facing the camera + a brighter inner hex.
    const outer = new Mesh(new CylinderGeometry(13, 13, 3.4, 6), glowMat);
    outer.rotation.x = Math.PI / 2;
    group.add(outer);
    const inner = new Mesh(
      new CylinderGeometry(8, 8, 4.4, 6),
      stdMat("#d9f1ff", { roughness: 0.3, emissive: color, emissiveIntensity: 0.7 })
    );
    inner.rotation.x = Math.PI / 2;
    group.add(inner);
  } else {
    // super_leukocyt — glowing cell + tilted golden aura ring.
    const cell = new Mesh(new SphereGeometry(9, 18, 14), stdMat("#ffffff", {
      roughness: 0.3,
      emissive: color,
      emissiveIntensity: 0.8,
    }));
    group.add(cell);
    const ring = new Mesh(new TorusGeometry(13, 1.5, 10, 32), glowMat);
    ring.rotation.x = Math.PI / 2.6;
    group.add(ring);
  }

  function update(elapsed) {
    const t = elapsed || 0;
    group.rotation.y = t * 1.6; // steady showcase spin (the renderer owns the bob)
    const pulse = 0.55 + Math.sin(t * 4) * 0.25;
    glowMat.emissiveIntensity = pulse;
  }

  return { group, update };
}