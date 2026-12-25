// models3d.js — cancer-fighter 3.1: detailed procedural Three.js models (#286).
// Franek (7 animation states), the three tumour types and the three power-ups,
// all built from primitives — no external GLTF/asset files, no runtime fetch.
//
// Contract with render3d.js:
// - Every factory returns { group, update(...) }; `group` is positioned by the
//   renderer at the entity's world position (y already flipped to three.js y-up).
// - **Placement (#286):** Franek is built feet-at-local-y=0 — his body spans
//   0..~30, matching the 24×30 px hitbox (FRANEK_HW/HH) and the scene3d
//   convention where the renderer puts the group at the FEET height
//   (controller3d `y` = feet above ground). Tumours stay centre-based:
//   combat3d `createEnemy3d` sets `y` to the hitbox CENTRE, so their geometry
//   is built around the group origin and sized to the per-type half-extents.
// - `update` is called once per rendered frame with the live game state; it may
//   mutate the group (joints, scale, material emissive/opacity) but never reads
//   the DOM and never writes `group.position`. Everything here is pure three.js,
//   so `node --test` can import it.
// - 3D hooks (#286): Franek's `update(franek, dt, opts)` takes
//   `opts.scene3d` — in scene3d `franek.facing` is a continuous yaw (radians,
//   controller3d TURN_RATE) and the model follows it directly; otherwise facing
//   is ±1 and the model turns ±0.55 rad. Tumours read `e.yaw` when present
//   (3D enemies face their travel direction) and fall back to `e.dir` (2D).
//
// Animation smoothing: each model keeps a `pose` of joint values and lerps them
// toward per-state targets every frame (exponential approach), which gives the
// smooth state transitions without a skeleton/clip system.
//
// Draw-call budget (#286): the TPP camera is always close, so instead of a LOD
// system each model carries a hard mesh budget (MESH_BUDGET below, enforced by
// tests/models3d.test.js) and repeated parts share module-level geometries —
// headroom for the rest of the scene without per-frame allocation churn.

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
  Vector3,
} from "../vendor/three.module.min.js";

// Franek hitbox half-extents (src/franek.js) — the model is built to these.
export const FRANEK_MODEL_HH = 15;
// Defeat feedback timeline (seconds): squash first, then poof-out.
export const DEFEAT_SQUASH_TIME = 0.12;
export const DEFEAT_POOF_TIME = 0.3;
export const DEFEAT_FX_DURATION = DEFEAT_SQUASH_TIME + DEFEAT_POOF_TIME;
// Power-up pickup pop (#286): the renderer keeps a collected power-up visible
// for this long and feeds `opts.pop` (seconds since pickup) into update(); the
// model scales up and fades out so the pickup reads even without the burst.
export const POWERUP_POP_TIME = 0.22;
// Mesh (draw-call) budget per model type (#286) — tests fail above these.
export const MESH_BUDGET = { franek: 34, tumour: 26, powerup: 16 };

function stdMat(color, opts = {}) {
  return new MeshStandardMaterial({ color, roughness: 0.6, ...opts });
}

// Shared geometries — created once per module load and reused by every model
// instance (less GPU memory + no per-instance allocation; each mesh still costs
// one draw call, hence the budget above).
const UP = new Vector3(0, 1, 0);
const SHARED_GEO = {
  tumourSpike: new ConeGeometry(3, 7, 6),
  tumourSpikeSmall: new ConeGeometry(2, 4.5, 5),
  nodule: new SphereGeometry(1, 8, 8),
  bleb: new SphereGeometry(1, 8, 8),
};

// ---------------------------------------------------------------------------
// Franek — a stylised 6-year-old boy with character (#286): red cap with
// button, brown hair, face (nose, mouth, ears, blinking eyes), blue shirt with
// collar + scout badge, orange backpack with chest strap, navy shorts and
// white-soled sneakers. Feet at local y=0, head top ~+30 (hitbox 24×30).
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
  const collarMat = stdMat("#e1f5fe", { roughness: 0.6 });
  const shortsMat = stdMat("#2c3e70", { roughness: 0.8 });
  const capMat = stdMat("#e74c3c", { roughness: 0.6 });
  const darkMat = stdMat("#1f2430", { roughness: 0.3 });
  const hairMat = stdMat("#5d4037", { roughness: 0.85 });
  const whiteMat = stdMat("#ffffff", { roughness: 0.35 });
  const soleMat = stdMat("#f5f5f5", { roughness: 0.5 });
  const badgeMat = stdMat("#ffd93b", { roughness: 0.4, emissive: "#3d2e00" });
  const packMat = stdMat("#e67e22", { roughness: 0.75 });
  const strapMat = stdMat("#c0611f", { roughness: 0.8 });

  // --- Legs: pivots at the hips (y=+10); feet land exactly on local y=0. ---
  function makeLeg(sideX) {
    const pivot = new Group();
    pivot.name = sideX < 0 ? "leg-L" : "leg-R";
    pivot.position.set(sideX, 10, 0);
    const leg = new Mesh(new CapsuleGeometry(2.3, 5.6, 3, 8), skinMat);
    leg.position.y = -4.6; // spans ~0.3..10.5 world — bottom inside the shoe
    leg.castShadow = true;
    pivot.add(leg);
    const cuff = new Mesh(new CylinderGeometry(3.05, 3.25, 3.4, 10), shortsMat);
    cuff.position.y = -1.4; // shorts cover the hip joint
    pivot.add(cuff);
    const shoe = new Mesh(new BoxGeometry(4.6, 2.4, 6.4), darkMat);
    shoe.position.set(0, -8.0, 1);
    shoe.castShadow = true;
    pivot.add(shoe);
    const sole = new Mesh(new BoxGeometry(4.9, 1.2, 6.8), soleMat);
    sole.position.set(0, -9.4, 1); // bottom face sits on local y=0
    pivot.add(sole);
    body.add(pivot);
    return pivot;
  }
  const legL = makeLeg(-3.6);
  const legR = makeLeg(3.6);

  // --- Torso: capsule from the hips up to the shoulders + collar + badge. ---
  const torso = new Mesh(new CapsuleGeometry(6.2, 7, 4, 12), shirtMat);
  torso.position.y = 16; // spans ~9.3..25.7 — overlaps the hip pivots
  torso.castShadow = true;
  body.add(torso);
  const collar = new Mesh(new CylinderGeometry(4.3, 4.7, 1.5, 12), collarMat);
  collar.position.y = 25.1;
  body.add(collar);
  const badge = new Mesh(new CylinderGeometry(1.8, 1.8, 0.8, 10), badgeMat);
  badge.rotation.x = Math.PI / 2; // disc faces +z (the cap brim side)
  badge.position.set(3.1, 20.5, 5.7);
  body.add(badge);

  // --- Backpack + chest strap: the schoolboy silhouette reads from behind. ---
  const pack = new Mesh(new BoxGeometry(7.5, 8.5, 4.5), packMat);
  pack.position.set(0, 17, -6.9);
  pack.castShadow = true;
  body.add(pack);
  const strap = new Mesh(new BoxGeometry(1.6, 13, 0.7), strapMat);
  strap.rotation.z = 0.5; // diagonal across the chest
  strap.position.set(-1.8, 18, 5.9);
  body.add(strap);

  // --- Head group: everything above the neck rides on it (nod/tilt/blink). ---
  const headGroup = new Group();
  headGroup.name = "franek-head";
  headGroup.position.set(0, 24.4, 0); // head centre; top of skull ~+30.6
  body.add(headGroup);
  const head = new Mesh(new SphereGeometry(6.2, 18, 14), skinMat);
  head.castShadow = true;
  headGroup.add(head);
  const hair = new Mesh(new SphereGeometry(6.35, 16, 12), hairMat);
  hair.scale.set(1, 0.82, 1);
  hair.position.set(0, -1.2, -1.4); // peeks out below the cap at the back/sides
  headGroup.add(hair);
  for (const side of [-1, 1]) {
    const ear = new Mesh(new SphereGeometry(1.3, 8, 8), skinMat);
    ear.position.set(side * 6.0, -0.4, 0);
    headGroup.add(ear);
  }
  const nose = new Mesh(new SphereGeometry(1.15, 8, 8), skinMat);
  nose.position.set(0, -0.6, 6.0);
  headGroup.add(nose);
  const mouth = new Mesh(new BoxGeometry(2.6, 0.7, 0.6), stdMat("#d84343", { roughness: 0.6 }));
  mouth.position.set(0, -3.1, 5.5);
  mouth.rotation.x = 0.2;
  headGroup.add(mouth);
  // Eyes: white sclera + dark pupil in a small group so blinking can squash it.
  function makeEye(sideX) {
    const eye = new Group();
    eye.name = sideX < 0 ? "eye-L" : "eye-R";
    eye.position.set(sideX, 0.8, 0);
    const sclera = new Mesh(new SphereGeometry(1.5, 10, 10), whiteMat);
    sclera.position.z = 5.3;
    eye.add(sclera);
    const pupil = new Mesh(new SphereGeometry(0.75, 8, 8), darkMat);
    pupil.position.z = 6.5;
    eye.add(pupil);
    headGroup.add(eye);
    return eye;
  }
  const eyeL = makeEye(-2.3);
  const eyeR = makeEye(2.3);
  // Cap: dome + brim (+z facing reads at a glance) + top button.
  const cap = new Mesh(new SphereGeometry(6.7, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), capMat);
  cap.position.set(0, 1.0, -0.3);
  headGroup.add(cap);
  const brim = new Mesh(new BoxGeometry(7.5, 1.2, 4.5), capMat);
  brim.position.set(0, 1.2, 4.6);
  headGroup.add(brim);
  const capButton = new Mesh(new SphereGeometry(0.9, 8, 8), capMat);
  capButton.position.set(0, 7.5, -0.3);
  headGroup.add(capButton);

  // --- Arms: pivots at the shoulders (y=+21.5, x=±7.4); sleeve + mitten hand. ---
  function makeArm(sideX) {
    const pivot = new Group();
    pivot.name = sideX < 0 ? "arm-L" : "arm-R";
    pivot.position.set(sideX, 21.5, 0);
    const sleeve = new Mesh(new CylinderGeometry(2.9, 3.1, 3.4, 10), shirtMat);
    sleeve.position.y = -1.2;
    pivot.add(sleeve);
    const arm = new Mesh(new CapsuleGeometry(2.0, 5.8, 3, 8), skinMat);
    arm.position.y = -4.6;
    arm.castShadow = true;
    pivot.add(arm);
    const hand = new Mesh(new SphereGeometry(2.3, 10, 10), skinMat);
    hand.position.y = -9.3;
    pivot.add(hand);
    body.add(pivot);
    return pivot;
  }
  const armL = makeArm(-7.4);
  const armR = makeArm(7.4);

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
    fall: 0, // death: rotation toward the ground
    facingYaw: 0,
    flash: 0, // damage: red emissive pulse on the shirt
    headNod: 0, // pitch of the head group
    headTilt: 0, // roll of the head group
    headTurn: 0, // yaw of the head group (idle look-around / attack focus)
  };

  function update(franek, dt, opts = {}) {
    const a = franek.anim || { state: "idle", time: 0 };
    const t = a.time || 0;
    const state = a.state;
    // Per-state joint targets.
    let tLegL = 0, tLegR = 0, tArmL = 0, tArmR = 0, tLean = 0, tTwist = 0;
    let tBodyY = 0, tScaleXZ = 1, tScaleY = 1, tFall = 0, tFlash = 0;
    let tHeadNod = 0, tHeadTilt = 0, tHeadTurn = 0;
    if (state === "run") {
      const swing = Math.sin(t * 10);
      tLegL = swing * 0.85;
      tLegR = -swing * 0.85;
      tArmL = -swing * 0.65;
      tArmR = swing * 0.65;
      tLean = 0.16;
      tBodyY = Math.abs(Math.cos(t * 10)) * 1.3;
      tHeadNod = Math.sin(t * 10) * 0.07; // head bobs with the stride
    } else if (state === "jump") {
      tLegL = -0.95; // legs tucked up/back
      tLegR = -0.55;
      tArmL = -2.5; // arms thrown up
      tArmR = -2.5;
      tLean = -0.08;
      tScaleY = 1.06;
      tHeadNod = -0.12; // looking slightly up
    } else if (state === "land") {
      const s = Math.max(0, 1 - t / 0.18); // squash decays over ~0.18 s
      tScaleY = 1 - 0.28 * s;
      tScaleXZ = 1 + 0.18 * s;
      tLegL = 0.25;
      tLegR = 0.25;
      tArmL = -0.6;
      tArmR = -0.6;
      tHeadNod = 0.18 * s; // head dips with the impact
    } else if (state === "attack") {
      const p = Math.min(1, t / 0.25); // ATTACK_DURATION from enemies.js
      const swing = -2.6 + 3.6 * Math.min(1, p * 1.7); // wind-up → forward punch
      tArmR = swing;
      tArmL = -0.5;
      tTwist = 0.45 * (1 - p);
      tLean = 0.12;
      tLegL = -0.45 * p; // left leg steps into the punch
      tHeadTurn = (franek.facing >= 0 ? 1 : -1) * 0.25 * (1 - p); // eyes on the target
    } else if (state === "damage") {
      tLean = -0.38; // knocked back
      tArmL = -1.9; // arms flail up
      tArmR = -1.9;
      tLegL = 0.4;
      tLegR = -0.2;
      tFlash = Math.max(0, 1 - t / 0.35);
      tHeadNod = -0.3 * tFlash; // head recoils with the hit
    } else if (state === "death") {
      const p = Math.min(1, t / 0.55);
      tFall = p * (Math.PI / 2) * 0.94; // topple over
      tBodyY = -2.5 * p;
      tArmL = -1.4;
      tArmR = -1.4;
      tLegL = 0.3;
      tLegR = 0.3;
      tHeadTilt = 0.3 * p; // head lolls as he falls
    } else {
      // idle — gentle breathing bob, tiny arm sway, slow look-around + blinking.
      tBodyY = Math.sin(t * 2.2) * 0.55;
      tArmL = Math.sin(t * 2.2) * 0.09;
      tArmR = -Math.sin(t * 2.2) * 0.09;
      tHeadTurn = Math.sin(t * 0.6) * 0.14;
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
    pose.headNod += (tHeadNod - pose.headNod) * k;
    pose.headTilt += (tHeadTilt - pose.headTilt) * k;
    pose.headTurn += (tHeadTurn - pose.headTurn) * k;
    // Facing (#286): scene3d carries a continuous yaw (controller3d already
    // smooths it at TURN_RATE) — follow it directly; 2D facing is ±1 → 3/4 turn.
    const targetYaw = opts.scene3d
      ? Number.isFinite(franek.facing)
        ? franek.facing
        : 0
      : (franek.facing >= 0 ? 1 : -1) * 0.55;
    pose.facingYaw += (targetYaw - pose.facingYaw) * k;
    legL.rotation.x = pose.legL;
    legR.rotation.x = pose.legR;
    armL.rotation.x = pose.armL;
    armR.rotation.x = pose.armR;
    torso.rotation.x = pose.lean;
    torso.rotation.y = pose.twist;
    headGroup.position.y = 24.4 + pose.bodyY * 0.6;
    headGroup.rotation.x = pose.headNod;
    headGroup.rotation.z = pose.headTilt;
    headGroup.rotation.y = pose.headTurn;
    // Blink (#286): a quick squash of both eye groups every ~3.1 s while calm.
    let eyeScaleY = 1;
    if (state === "idle" || state === "run") {
      const ph = t % 3.1;
      if (ph < 0.13) eyeScaleY = 1 - 0.85 * Math.sin((ph / 0.13) * Math.PI);
    }
    eyeL.scale.y = eyeScaleY;
    eyeR.scale.y = eyeScaleY;
    body.position.y = pose.bodyY * 0.35; // subtle whole-body bob (outer group stays renderer-owned)
    group.scale.set(pose.scaleXZ, pose.scaleY, pose.scaleXZ);
    const fallSign = opts.scene3d
      ? Math.cos(franek.facing || 0) >= 0
        ? 1
        : -1
      : franek.facing >= 0
        ? 1
        : -1;
    group.rotation.z = -pose.fall * fallSign;
    group.rotation.y = pose.facingYaw;
    // Damage flash: red emissive pulse on the shirt material.
    const f = pose.flash;
    shirtMat.emissive.setRGB(f * 0.9, 0, 0);
  }
  return { group, update };
}

// ---------------------------------------------------------------------------
// Tumours — three clearly distinct creatures (#286 enrichment):
//   small  — smooth violet blob (r≈11, hitbox 24×24): surface nodules, a grumpy
//            mouth and a slow breathing pulse even while idle.
//   medium — spiky magenta crystal (r≈15, hitbox 32×32), chases Franek: twelve
//            spikes that EXTEND with an attack telegraph while hunting, plus the
//            chase glow; wind-up shrink before the lunge.
//   big    — lumpy dark-purple mass (r≈20, hitbox 44×22… 44×44): four waving
//            tentacles at the base and pulsing vein nodules.
// update(e, dt, opts): idle wobble/patrol, faster wobble + lean while chasing,
// squash on stomp and poof-out on defeat (opts.fx = {t, kind} or null).
// 3D (#286): when `e.yaw` is present the model turns its face toward the travel
// direction; 2D falls back to `e.dir`.
// ---------------------------------------------------------------------------
export const TUMOUR_COLORS = { small: "#b06ab3", medium: "#c2559f", big: "#8e44ad" };
function addEyes(group, r) {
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
}
// Spike directions for the medium: six axis + six diagonal (named so tests can
// measure the telegraph extension).
const MEDIUM_SPIKE_DIRS = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  [1, 1, 0], [-1, 1, 0], [0, 1, 1], [0, -1, -1], [1, 0, 1], [-1, 0, -1],
];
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
  const spikes = []; // medium only: { mesh, dir, base } — telegraph extension
  const tentacles = []; // big only: pivot groups that wave
  const veins = []; // big only: pulsing emissive nodules
  let r = 12;
  if (type === "small") {
    r = 11;
    const blob = new Mesh(new IcosahedronGeometry(r, 1), bodyMat);
    blob.castShadow = true;
    group.add(blob);
    // Surface nodules (#286): three bumps stuck to the blob — a lumpy cell,
    // not a ball. Shared unit-sphere geometry, scaled per nodule.
    const noduleSpots = [
      [r * 0.55, r * 0.4, -r * 0.2, r * 0.45],
      [-r * 0.5, r * 0.28, r * 0.42, r * 0.3],
      [r * 0.1, -r * 0.55, r * 0.45, r * 0.26],
    ];
    for (const [nx, ny, nz, ns] of noduleSpots) {
      const nodule = new Mesh(SHARED_GEO.nodule, bodyMat);
      nodule.position.set(nx, ny, nz);
      nodule.scale.setScalar(ns);
      group.add(nodule);
    }
    // Grumpy mouth (#286) — character at TPP distance.
    const mouth = new Mesh(new BoxGeometry(3.4, 1.0, 0.8), stdMat("#4a1440", { roughness: 0.7 }));
    mouth.position.set(0, -r * 0.25, r * 0.92);
    mouth.rotation.x = 0.15;
    group.add(mouth);
  } else if (type === "medium") {
    r = 15;
    const core = new Mesh(new IcosahedronGeometry(r, 0), bodyMat);
    core.castShadow = true;
    group.add(core);
    // Twelve spikes (#286): six long axis spikes + six shorter diagonals. They
    // extend while the telegraph charge builds (chasing) — unmistakable wind-up.
    MEDIUM_SPIKE_DIRS.forEach((d, i) => {
      const len = Math.hypot(d[0], d[1], d[2]);
      const dir = [d[0] / len, d[1] / len, d[2] / len];
      const diagonal = len > 1.01;
      const spike = new Mesh(
        diagonal ? SHARED_GEO.tumourSpikeSmall : SHARED_GEO.tumourSpike,
        bodyMat
      );
      spike.name = `spike-${i}`;
      const base = r + (diagonal ? 0.5 : 1.5);
      spike.position.set(dir[0] * base, dir[1] * base, dir[2] * base);
      // Orient the cone (+y) exactly along its direction (#286).
      spike.quaternion.setFromUnitVectors(
        UP,
        new Vector3(dir[0], dir[1], dir[2])
      );
      group.add(spike);
      spikes.push({ mesh: spike, dir, base });
    });
  } else {
    // big — a lumpy cluster of fused blobs with waving tentacles + vein nodules.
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
    // Tentacles (#286): four tapered arms hanging from the base ring, each on
    // its own pivot so it can wave with a phase offset.
    const tentacleMat = stdMat("#6d2f79", { roughness: 0.8 });
    const tentacleGeo = new CylinderGeometry(1.6, 3.2, 13, 7);
    for (let i = 0; i < 4; i++) {
      const angle = 0.6 + i * 1.6;
      const pivot = new Group();
      pivot.name = `tentacle-${i}`;
      pivot.position.set(Math.cos(angle) * r * 0.65, -r * 0.7, Math.sin(angle) * r * 0.65);
      const arm = new Mesh(tentacleGeo, tentacleMat);
      arm.position.y = -5.5; // hangs down from the pivot
      arm.castShadow = true;
      pivot.add(arm);
      group.add(pivot);
      tentacles.push(pivot);
    }
    // Vein nodules (#286): glowing spots that pulse — the mass looks alive.
    const veinMat = stdMat("#e040fb", { roughness: 0.4, emissive: "#e040fb", emissiveIntensity: 0.4 });
    const veinSpots = [
      [r * 0.4, r * 0.55, r * 0.5],
      [-r * 0.6, r * 0.1, r * 0.45],
      [r * 0.15, -r * 0.35, r * 0.8],
    ];
    for (const [vx, vy, vz] of veinSpots) {
      const vein = new Mesh(SHARED_GEO.nodule, veinMat.clone());
      vein.position.set(vx, vy, vz);
      vein.scale.setScalar(2.2);
      group.add(vein);
      veins.push(vein);
    }
  }
  addEyes(group, r);
  // Smoothed wobble phase so type switches / respawns don't pop; telegraph
  // charge (medium) ramps while chasing and decays when it loses Franek.
  let wobble = 0;
  let telegraph = 0;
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
    // Base wobble squash + lean into the direction of travel.
    let sxz = 1 - wobble * 0.5;
    let sy = 1 + wobble;
    // Type-specific idle/chase animation (#286).
    if (type === "small") {
      // Slow breathing pulse — the blob is alive even when nothing chases it.
      const pulse = 1 + Math.sin((e.animTime || 0) * 3.2) * 0.05;
      sxz *= pulse;
      sy *= pulse;
    } else if (type === "medium") {
      // Attack telegraph (#286): spikes extend + glow ramps while hunting,
      // body winds up (slight shrink) before the lunge; decays when idle.
      const tTarget = chasing ? 1 : 0;
      telegraph += (tTarget - telegraph) * Math.min(1, (dt || 0.016) * 2.8);
      const windup = 1 - telegraph * 0.05;
      sxz *= windup;
      sy *= windup;
      for (const s of spikes) {
        const dist = s.base + telegraph * 4;
        s.mesh.position.set(s.dir[0] * dist, s.dir[1] * dist, s.dir[2] * dist);
      }
    } else {
      // big — heavy slow pulse; tentacles wave; vein nodules throb.
      const pulse = 1 + Math.sin((e.animTime || 0) * 1.8) * 0.04;
      sxz *= pulse;
      sy *= pulse;
      const at = e.animTime || 0;
      tentacles.forEach((pivot, i) => {
        pivot.rotation.x = Math.sin(at * 2.4 + i * 1.7) * 0.3;
        pivot.rotation.z = Math.cos(at * 2.0 + i) * 0.25;
      });
      veins.forEach((vein, i) => {
        vein.material.emissiveIntensity = 0.35 + 0.3 * Math.sin(at * 3 + i * 2);
      });
    }
    group.scale.set(sxz, sy, sxz);
    // Facing (#286): 3D enemies carry a yaw — turn the face toward travel;
    // 2D keeps the dir-based lean. Chasers lean harder into the chase.
    const hasYaw = typeof e.yaw === "number" && Number.isFinite(e.yaw);
    if (hasYaw) {
      const targetYaw = e.yaw;
      let delta = targetYaw - group.rotation.y;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      group.rotation.y += delta * Math.min(1, (dt || 0.016) * 8);
      group.rotation.z = wobble * 0.4;
    } else {
      const dir = e.dir >= 0 ? 1 : -1;
      group.rotation.z = -dir * (chasing ? 0.18 : 0.07) + wobble * 0.4;
      group.rotation.y = 0;
    }
    bodyMat.opacity = 1;
    // Chase pulse: the medium glows while it hunts Franek — brighter as the
    // telegraph charge builds (#286).
    const glow = chasing ? (0.35 + Math.sin((e.animTime || 0) * 10) * 0.15) * (0.5 + telegraph * 0.5) : 0;
    bodyMat.emissive.setRGB(glow * 0.55, 0, glow * 0.55);
  }
  return { group, update };
}

// ---------------------------------------------------------------------------
// Power-ups — recognisable, detailed solids with a glow (#286 enrichment),
// floating + spinning; a short scale-up/fade pop marks the pickup (#286):
//   szczepionka    — a syringe: glass barrel with green liquid inside, graduation
//                    rings, needle, plunger + T-crossbar handle, green glow.
//   tarcza         — a hexagonal shield badge: outer + inner hex, hexagonal rim
//                    ring and a white plus emblem, blue glow.
//   super_leukocyt — a glowing white cell with a visible violet nucleus, surface
//                    blebs and a precessing golden aura ring.
// update(elapsed, opts): spin + glow pulse; `opts.pop` (seconds since pickup)
// overrides with the scale-up/fade pop and returns early.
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
    transparent: true, // pickup pop fades every material
  });
  let liquid = null; // szczepionka only — sloshes inside the barrel
  if (type === "szczepionka") {
    // Syringe pointing up: glass barrel, liquid, needle, plunger + crossbar.
    const barrel = new Mesh(
      new CylinderGeometry(4.4, 4.4, 13, 14),
      stdMat("#eafff0", {
        roughness: 0.15,
        emissive: color,
        emissiveIntensity: 0.2,
        transparent: true,
        opacity: 0.5,
      })
    );
    barrel.name = "barrel";
    group.add(barrel);
    liquid = new Mesh(
      new CylinderGeometry(3.7, 3.7, 8, 12),
      stdMat(color, { roughness: 0.3, emissive: color, emissiveIntensity: 0.5, transparent: true })
    );
    liquid.name = "liquid";
    liquid.position.y = -2; // fills the lower barrel
    group.add(liquid);
    const needle = new Mesh(
      new CylinderGeometry(0.9, 0.15, 7, 8),
      stdMat("#cfd8dc", { roughness: 0.2, metalness: 0.6, transparent: true })
    );
    needle.name = "needle";
    needle.position.y = 10;
    group.add(needle);
    const plunger = new Mesh(new CylinderGeometry(5.4, 5.4, 2.4, 14), glowMat);
    plunger.name = "plunger";
    plunger.position.y = -7.6;
    group.add(plunger);
    const stem = new Mesh(new CylinderGeometry(1.4, 1.4, 4, 8), glowMat);
    stem.name = "stem";
    stem.position.y = -5.4;
    group.add(stem);
    const crossbar = new Mesh(new BoxGeometry(9, 1.8, 1.8), glowMat);
    crossbar.name = "crossbar";
    crossbar.position.y = -9.6; // T-handle
    group.add(crossbar);
    // Graduation rings (#286) — reads as a measuring syringe, not a bullet.
    const ringMat = stdMat("#ffffff", { roughness: 0.3, transparent: true, opacity: 0.85 });
    for (const [i, y] of [3, 5.2].entries()) {
      const ring = new Mesh(new CylinderGeometry(4.55, 4.55, 0.5, 14), ringMat);
      ring.name = `graduation-${i}`;
      ring.position.y = y;
      group.add(ring);
    }
  } else if (type === "tarcza") {
    // Hexagonal shield badge facing the camera: outer hex + inner hex + hex rim.
    const outer = new Mesh(new CylinderGeometry(13, 13, 3.4, 6), glowMat);
    outer.name = "outer";
    outer.rotation.x = Math.PI / 2;
    group.add(outer);
    const inner = new Mesh(
      new CylinderGeometry(8, 8, 4.4, 6),
      stdMat("#d9f1ff", { roughness: 0.3, emissive: color, emissiveIntensity: 0.7, transparent: true })
    );
    inner.name = "inner";
    inner.rotation.x = Math.PI / 2;
    group.add(inner);
    // Hexagonal rim ring (torus with 6 tubular segments) + plus emblem (#286).
    const rim = new Mesh(
      new TorusGeometry(13.4, 1.15, 6, 6),
      stdMat("#bfe3ff", { roughness: 0.3, emissive: color, emissiveIntensity: 0.8, transparent: true })
    );
    rim.name = "rim";
    rim.rotation.x = Math.PI / 2;
    group.add(rim);
    const emblem = new Group();
    emblem.name = "emblem";
    emblem.position.z = 2.8;
    const emblemMat = stdMat("#ffffff", { roughness: 0.3, emissive: "#ffffff", emissiveIntensity: 0.7, transparent: true });
    const barH = new Mesh(new BoxGeometry(5.6, 1.9, 1.0), emblemMat);
    const barV = new Mesh(new BoxGeometry(1.9, 5.6, 1.0), emblemMat);
    emblem.add(barH, barV);
    group.add(emblem);
  } else {
    // super_leukocyt — translucent cell with a violet nucleus + surface blebs.
    const cell = new Mesh(
      new SphereGeometry(9, 18, 14),
      stdMat("#ffffff", {
        roughness: 0.3,
        emissive: color,
        emissiveIntensity: 0.55,
        transparent: true,
        opacity: 0.88,
      })
    );
    cell.name = "cell";
    group.add(cell);
    const nucleus = new Mesh(
      new SphereGeometry(4.2, 12, 10),
      stdMat("#b39ddb", { roughness: 0.4, emissive: "#7e57c2", emissiveIntensity: 0.6, transparent: true })
    );
    nucleus.name = "nucleus";
    nucleus.position.set(1.8, 1.2, 1.5);
    group.add(nucleus);
    // Membrane blebs (#286) — small bumps on the cell surface.
    const blebSpots = [
      [7.2, 3.1, 2.4],
      [-5.8, -4.4, 3.6],
      [1.2, 6.4, -5.2],
    ];
    blebSpots.forEach(([bx, by, bz], i) => {
      const bleb = new Mesh(SHARED_GEO.bleb, stdMat("#ffffff", { roughness: 0.35, emissive: color, emissiveIntensity: 0.4, transparent: true }));
      bleb.name = `bleb-${i}`;
      bleb.position.set(bx, by, bz);
      bleb.scale.setScalar(2.4);
      group.add(bleb);
    });
    const ring = new Mesh(new TorusGeometry(13, 1.5, 10, 32), glowMat);
    ring.name = "ring";
    ring.rotation.x = Math.PI / 2.6;
    group.add(ring);
  }
  // Materials collected once for the pickup pop fade (#286).
  const faders = [];
  group.traverse((o) => {
    if (o.isMesh && o.material && !faders.some((f) => f.mat === o.material)) {
      faders.push({ mat: o.material, base: o.material.opacity });
    }
  });
  function update(elapsed, opts = {}) {
    const t = elapsed || 0;
    if (opts && opts.pop != null) {
      // Pickup pop (#286): scale up + fade out over POWERUP_POP_TIME.
      const s = Math.min(1, opts.pop / POWERUP_POP_TIME);
      group.scale.setScalar(1 + 0.8 * s);
      for (const f of faders) f.mat.opacity = f.base * (1 - s);
      return;
    }
    group.rotation.y = t * 1.6; // steady showcase spin (the renderer owns the bob)
    const pulse = 0.55 + Math.sin(t * 4) * 0.25;
    glowMat.emissiveIntensity = pulse;
    if (type === "szczepionka") {
      // Liquid sloshes gently inside the glass barrel (#286).
      liquid.scale.y = 1 + Math.sin(t * 3) * 0.06;
      liquid.position.y = -2 + Math.sin(t * 3 + 1) * 0.3;
    } else if (type === "tarcza") {
      // Emblem pulse + inner hex breathing (#286).
      const emblemMat = group.getObjectByName("emblem");
      if (emblemMat) emblemMat.scale.setScalar(1 + Math.sin(t * 4) * 0.06);
      const inner = group.getObjectByName("inner");
      if (inner) inner.scale.setScalar(1 + Math.sin(t * 3) * 0.04);
    } else {
      // Aura ring precesses; the cell breathes; the nucleus drifts (#286).
      const ring = group.getObjectByName("ring");
      if (ring) ring.rotation.z = Math.sin(t * 1.3) * 0.3;
      const cell = group.getObjectByName("cell");
      if (cell) cell.scale.setScalar(1 + Math.sin(t * 2.6) * 0.05);
      const nucleus = group.getObjectByName("nucleus");
      if (nucleus) {
        nucleus.position.x = 1.8 + Math.sin(t * 1.5) * 0.8;
        nucleus.position.y = 1.2 + Math.cos(t * 1.2) * 0.6;
      }
    }
  }
  return { group, update };
}