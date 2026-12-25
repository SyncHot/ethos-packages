// render3d.js — cancer-fighter 2.0: the Three.js WebGL renderer for the EthOS
// native window (#264). It mirrors the existing 2D game state (src/game.js keeps
// ALL physics/collision logic untouched) with procedural models (#266):
// platforms as boxes, Franek as an animated character model, tumours as
// distinct animated creatures, leukocytes as white spheres, checkpoints as flag
// poles and the goal as a pulsing torus. Each organ board gets its own world —
// palette/fog/light mood, background landmarks and depth parallax (#265,
// src/levels3d.js) — plus a smooth camera dolly when a level loads.
//
// Hard rules honoured here:
// - Three.js is vendored locally (vendor/three.module.min.js + three.core.min.js,
//   MIT — vendor/THREE-LICENSE.txt). Zero runtime fetch/CDN: the bundle is
//   self-contained like the rest of the game.
// - No WebGL (or a lost context) must never leave a white screen: we show a
//   readable notice and the caller falls back to the 2D renderer.
// - Pause/resume follows `visibilitychange` (the game loop also pauses; this is
//   the renderer-side half of the contract).
//
// Node safety: everything DOM/three-related lives inside createRender3D(); the
// module top level only defines pure helpers, so `node --test` can import it.

import {
  ACESFilmicToneMapping,
  AmbientLight,
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PCFSoftShadowMap,
  PlaneGeometry,
  Scene,
  SphereGeometry,
  TorusGeometry,
  WebGLRenderer,
} from "../vendor/three.module.min.js";
import { WORLD_H } from "./levels.js";
import { heightOf } from "./world3d.js";
import { createEffects3D } from "./effects3d.js";
import {
  DEFEAT_FX_DURATION,
  POWERUP_POP_TIME,
  createFranekModel,
  createPowerupModel,
  createTumourModel,
} from "./models3d.js";
import {
  DEFAULT_THEME,
  TRANSITION_DURATION,
  createOrganWorld,
  getTheme,
  transitionEase,
} from "./levels3d.js";

export const FOV_DEG = 50; // vertical field of view — framing matches the 2D board
const BG_COLOR = "#0b1020"; // same dark board colour as the 2D renderer / CSS
// Depth parallax (#265): the camera translates with Franek, so shifting the
// organ-world layers against it makes far/mid/near landmarks slide slower/faster
// than the play plane — layered depth without touching any collision geometry.
// `near` (#287) is the closest decoration band and drifts slowest of the three.
const PARALLAX_FAR = 0.1;
const PARALLAX_MID = 0.045;
const PARALLAX_NEAR = 0.02;
// Camera dolly-in on level load (#265): start this much farther, ease to fit.
const TRANSITION_DOLLY = 0.25;

export const WEBGL_FALLBACK_MESSAGE =
  "WebGL jest niedostępny w tej przeglądarce — Franek działa w trybie 2D.";
export const CONTEXT_LOST_MESSAGE =
  "Utracono kontekst WebGL — gra wstrzymana do momentu przywrócenia…";

// Pure: the game world is y-down (screen coords); three.js is y-up. Flip once, here.
export function worldToScene(x, y) {
  return { x, y: -y };
}

// Pure (#294): Y mapping for the static level geometry. The 2D board is y-down
// with the ground surface at GROUND_Y; the 3D simulation (world3d.js) is y-up
// with feet on a flat plane at y = 0, so in scene3d mode heights go through
// `heightOf` while the legacy mirrored view keeps `-y`. Pass `h` (the object's
// 2D height) to centre a rect — platform / checkpoint pole / goal; omit it for
// points (leukocytes, power-ups).
export function levelY(y2d, scene3d, h = 0) {
  return scene3d ? heightOf(y2d) - h / 2 : -(y2d + h / 2);
}

// Pure: camera distance that fits `boardH` world units vertically at `fovDeg`.
export function fitDistance(boardH, fovDeg = FOV_DEG) {
  return boardH / 2 / Math.tan((fovDeg / 2) * (Math.PI / 180));
}

// Small readable notice overlay inside the board wrapper (never a white screen).
function showNotice(glCanvas, text) {
  const parent = glCanvas.parentElement;
  if (!parent) return null;
  let notice = parent.querySelector(".cf3d-notice");
  if (!notice) {
    notice = document.createElement("div");
    notice.className = "cf3d-notice";
    notice.setAttribute(
      "style",
      "position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:5;" +
        "padding:6px 14px;border-radius:10px;font:600 13px system-ui,sans-serif;" +
        "color:#fff;background:rgba(15,23,42,0.82);border:1px solid rgba(148,163,184,0.35);" +
        "pointer-events:none;max-width:90%;text-align:center;"
    );
    parent.appendChild(notice);
  }
  notice.textContent = text;
  return notice;
}

function hideNotice(glCanvas) {
  const notice = glCanvas.parentElement && glCanvas.parentElement.querySelector(".cf3d-notice");
  if (notice) notice.remove();
}

// Enemy/power-up palettes live in models3d.js (#266) — the models own their
// colours, shapes and animations; this module only places and drives them.

/**
 * Create the 3D renderer bound to `glCanvas` (a <canvas> already inside the
 * board wrapper). Returns { ok, setLevel, sync, render, resize, dispose } —
 * `ok:false` when WebGL is unavailable; the caller then keeps the 2D rendering.
 */
export function createRender3D(glCanvas) {
  if (typeof document === "undefined" || !glCanvas) return { ok: false, reason: "no canvas" };

  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas: glCanvas, antialias: true });
  } catch (err) {
    showNotice(glCanvas, WEBGL_FALLBACK_MESSAGE);
    return { ok: false, reason: String((err && err.message) || err) };
  }

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  // Filmic tone mapping + a touch of exposure (#267): gives every organ theme a
  // coherent graded look — highlights roll off instead of clipping, shadows keep
  // colour — without post-processing passes (cheap enough for the smoke FPS).
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new Scene();
  scene.background = new Color(BG_COLOR);
  scene.fog = new Fog(DEFAULT_THEME.fog.color, DEFAULT_THEME.fog.near, DEFAULT_THEME.fog.far);

  const camera = new PerspectiveCamera(FOV_DEG, 1, 1, 6000);

  // Lights: soft ambient + hemisphere fill + one shadow-casting directional that
  // follows the camera (#267 art direction: the hemi light tints each organ world
  // from sky/ground colours, so platforms read with depth instead of flat fill).
  const ambient = new AmbientLight(0xbfd4ff, 0.55);
  scene.add(ambient);
  const hemi = new HemisphereLight(0xbfd4ff, 0x6b5a8e, 0.4);
  scene.add(hemi);
  const dirLight = new DirectionalLight(0xffffff, 1.5);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(1024, 1024);
  dirLight.shadow.camera.near = 1;
  dirLight.shadow.camera.far = 1600;
  scene.add(dirLight);
  scene.add(dirLight.target);

  // Shared materials (fewer shader programs, cheap placeholders).
  const platformMat = new MeshStandardMaterial({ color: "#6b5a8e", roughness: 0.92 });
  const leukocyteMat = new MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.35,
    emissive: "#8fb8ff", // cool inner glow (#267) — pulsing in sync() below
    emissiveIntensity: 0.6,
  });
  const goalMat = new MeshStandardMaterial({
    color: "#ffd93b",
    roughness: 0.4,
    emissive: "#7a5f00",
  });
  const poleMat = new MeshStandardMaterial({ color: "#6b5a8e", roughness: 0.9 });
  const flagIdleMat = new MeshStandardMaterial({ color: "#8f6bb5", roughness: 0.8 });
  const flagActiveMat = new MeshStandardMaterial({ color: "#ffd93b", roughness: 0.6 });

  // Franek — animated procedural character model (#266), sized to the 24×30 px
  // hitbox (hw 12 / hh 15); the renderer only places it, the model animates it.
  const franekModel = createFranekModel();
  const franekMesh = franekModel.group;
  scene.add(franekMesh);

  // Juice layer (#267): particle bursts + screen shake, fired from the state
  // transitions detected in sync() — game logic stays untouched.
  const fx3d = createEffects3D(scene);

  // Per-level object groups (rebuilt by setLevel).
  let levelGroup = null;
  let platformMeshes = []; // rendered platform boxes (#294 smoke evidence)
  let worldW = 0;
  // Organ world + transition state (#265): the themed landmark layer, the active
  // theme and the level-load dolly timer (advanced by sync's dt, no wall clock).
  let organWorld = null;
  let currentTheme = DEFAULT_THEME;
  let transitionT = TRANSITION_DURATION; // settled on first frame
  let bgFrom = new Color(BG_COLOR);
  let bgTo = new Color(BG_COLOR);
  let leukocyteMeshes = [];
  let powerupModels = [];
  let powerupPopAt = []; // elapsed-time of each power-up's pickup edge, -1 = none (#286)
  let enemyModels = [];
  let enemyPrevAlive = [];
  let enemyDefeatAt = []; // elapsed-time of the alive→dead transition, -1 = none
  let checkpointFlags = [];
  let goalMesh = null;
  let bossMesh = null; // Cień/Nokturn body (#269) — created lazily on first sync with a boss
  let bossRingMesh = null; // ground telegraph ring under the boss (#289) — same lazy lifecycle
  let lastActiveCheckpoint = -2;

  let boardW = 1;
  let boardH = 1;
  let hidden = false;
  let lost = false;
  let disposed = false;
  // Event-edge trackers for the effects layer (#267): previous collected sets and
  // hurt counter let sync() fire a burst exactly once per transition.
  let prevCollected = new Set();
  let prevPowerups = new Set();
  let prevHurtSeq = 0;
  // Smoothed camera follow (#267): eases toward the clamped target instead of
  // snapping, so runs and knockbacks read as weight; null = snap on next frame.
  let camSmooth = null;

  function disposeGroup(group) {
    if (!group) return;
    group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
    });
    scene.remove(group);
  }

  // Build the static level geometry + dynamic slots from the level data.
  // `opts.depth` (#293): platform box depth in z — the 3D simulation gives
  // platforms a walkable/jumpable depth (world3d.PLATFORM_DEPTH); the legacy
  // mirrored-2D view keeps the thin 26-unit slabs.
  // `opts.scene3d` (#294): the level data maps into scene space through
  // heightOf (y-up, ground plane at 0) instead of the mirrored -y view, so the
  // rendered geometry sits exactly where the simulation collides.
  function setLevel(level, enemies, opts = {}) {
    const platformDepth = Number(opts.depth) > 0 ? Number(opts.depth) : 26;
    const scene3d = !!opts.scene3d;
    // #285: an explorable 3D world (worlds3d.js spec) drives the geometry —
    // terrain mesh + obstacle boxes + entities seated on the terrain. Flat
    // boards (boss arena, legacy levels) keep the platform-box path below.
    const w3 = opts.world && opts.world.terrain ? opts.world : null;
    disposeGroup(levelGroup);
    levelGroup = new Group();
    worldW = level.worldW || 2400;
    leukocyteMeshes = [];
    powerupModels = [];
    powerupPopAt = [];
    enemyModels = [];
    enemyPrevAlive = [];
    enemyDefeatAt = [];
    checkpointFlags = [];
    goalMesh = null;
    bossMesh = null; // the arena rebuilds its own boss mesh on the next sync (#269)
    bossRingMesh = null; // …and its telegraph ring (#289)
    lastActiveCheckpoint = -2;

    // Organ theme + world (#265): palette/fog/light mood per organ, themed
    // landmark layer (naczynia rings + blood cells, serce chambers + valves,
    // płuca bronchi + alveoli + bubbles) and its own tinted backdrop.
    if (organWorld) {
      levelGroup.remove(organWorld.group);
      organWorld.dispose();
      organWorld = null;
    }
    bgFrom.copy(scene.background);
    currentTheme = getTheme(level.id);
    bgTo.set(currentTheme.bg);
    scene.fog.color.set(currentTheme.fog.color);
    scene.fog.near = currentTheme.fog.near;
    scene.fog.far = currentTheme.fog.far;
    ambient.color.set(currentTheme.ambient.color);
    ambient.intensity = currentTheme.ambient.intensity;
    // Hemisphere fill follows the theme too (#267): sky = ambient tint, ground =
    // platform tint — each organ gets its own coloured bounce light.
    hemi.color.set(currentTheme.ambient.color);
    hemi.groundColor.set(currentTheme.platform.color);
    hemi.intensity = currentTheme.ambient.intensity * 0.7;
    dirLight.color.set(currentTheme.sun.color);
    platformMat.color.set(currentTheme.platform.color);
    platformMat.roughness = currentTheme.platform.roughness;
    organWorld = createOrganWorld(level, currentTheme);
    levelGroup.add(organWorld.group);
    transitionT = 0; // start the load dolly (#265 AC: smooth transitions)
    camSmooth = null; // snap the camera to the new board — no cross-level glide
    prevCollected = new Set();
    prevPowerups = new Set();

    // Platforms — solid boxes with depth; they cast and receive shadows.
    // #285: explorable worlds render their terrain mesh + obstacle boxes here
    // instead (the obstacle boxes keep the #294 render==collision invariant:
    // getPlatformGeometry() tops still equal world3d.obstacles maxY).
    platformMeshes = [];
    if (w3) {
      const t = w3.terrain;
      const segX = Math.min(160, Math.max(24, Math.round(t.worldW / 24)));
      const segZ = Math.min(48, Math.max(8, Math.round(t.worldD / 24)));
      const terrainGeo = new PlaneGeometry(t.worldW, t.worldD, segX, segZ);
      terrainGeo.rotateX(-Math.PI / 2);
      const pos = terrainGeo.attributes.position;
      for (let i = 0; i < pos.count; i += 1) {
        pos.setY(i, t.height(pos.getX(i) + t.worldW / 2, pos.getZ(i)));
      }
      terrainGeo.computeVertexNormals();
      const terrainMesh = new Mesh(terrainGeo, platformMat);
      terrainMesh.position.set(t.worldW / 2, 0, 0);
      terrainMesh.receiveShadow = true;
      levelGroup.add(terrainMesh);
      for (const o of w3.obstacles) {
        const mesh = new Mesh(
          new BoxGeometry(o.maxX - o.minX, o.maxY - o.minY, o.maxZ - o.minZ),
          platformMat
        );
        mesh.position.set((o.minX + o.maxX) / 2, (o.minY + o.maxY) / 2, (o.minZ + o.maxZ) / 2);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        levelGroup.add(mesh);
        platformMeshes.push(mesh);
      }
    } else {
      for (const p of level.platforms) {
        const mesh = new Mesh(new BoxGeometry(p.w, p.h, platformDepth), platformMat);
        mesh.position.set(p.x + p.w / 2, levelY(p.y, scene3d, p.h), 0);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        levelGroup.add(mesh);
        platformMeshes.push(mesh);
      }
    }

    // Leukocytes — white spheres that bob like in the 2D renderer. Explorable
    // worlds (#285) seat them on the terrain at their world positions.
    const leukocyteGeo = new SphereGeometry(11, 20, 16);
    const leukSrc = w3
      ? w3.leukocytes
      : level.leukocytes.map((l) => ({ x: l.x, y: levelY(l.y, scene3d), z: 6 }));
    for (const l of leukSrc) {
      const mesh = new Mesh(leukocyteGeo, leukocyteMat);
      mesh.position.set(l.x, l.y, l.z);
      mesh.userData.baseY = l.y;
      levelGroup.add(mesh);
      leukocyteMeshes.push(mesh);
    }

    // Checkpoints — pole + flag; the flag turns gold once activated.
    if (w3) {
      for (const c of w3.checkpoints) {
        const pole = new Mesh(new CylinderGeometry(3, 3, 90, 10), poleMat);
        pole.position.set(c.x, c.y + 45, c.z);
        pole.castShadow = true;
        levelGroup.add(pole);
        const flag = new Mesh(new ConeGeometry(13, 22, 4), flagIdleMat);
        flag.rotation.z = -Math.PI / 2;
        flag.position.set(c.x + 14, c.y + 78, c.z);
        levelGroup.add(flag);
        checkpointFlags.push(flag);
      }
    } else {
      for (const c of level.checkpoints) {
        const pole = new Mesh(new CylinderGeometry(3, 3, c.h, 10), poleMat);
        pole.position.set(c.x + c.w / 2, levelY(c.y, scene3d, c.h), 4);
        pole.castShadow = true;
        levelGroup.add(pole);
        const flag = new Mesh(new ConeGeometry(13, 22, 4), flagIdleMat);
        flag.rotation.z = -Math.PI / 2;
        flag.position.set(c.x + c.w / 2 + 14, levelY(c.y + 8, scene3d), 4);
        levelGroup.add(flag);
        checkpointFlags.push(flag);
      }
    }

    // Goal — pulsing golden torus at the level exit (the chapter's exit gate).
    // The boss arena has no goal (level.goal === null): its fight ends with the
    // boss HP bar (#269).
    if (w3) {
      if (w3.goal) {
        goalMesh = new Mesh(new TorusGeometry(34, 7, 12, 40), goalMat);
        goalMesh.position.set(w3.goal.x, w3.goal.y, w3.goal.z);
        levelGroup.add(goalMesh);
      }
    } else if (level.goal) {
      goalMesh = new Mesh(new TorusGeometry(34, 7, 12, 40), goalMat);
      goalMesh.position.set(
        level.goal.x + level.goal.w / 2,
        levelY(level.goal.y, scene3d, level.goal.h),
        6
      );
      levelGroup.add(goalMesh);
    }

    // Power-ups — distinct glowing solids per type (#266); the renderer owns the
    // float bob, each model owns its spin/pulse. Explorable worlds carry their
    // typed power-up list on the world (#285).
    const puSrc = w3 ? w3.powerups : (level.powerups || []).map((p) => ({ ...p, y: levelY(p.y, scene3d), z: 6 }));
    for (const p of puSrc) {
      const model = createPowerupModel(p.type);
      model.group.position.set(p.x, p.y, p.z);
      model.group.userData.baseY = p.y;
      levelGroup.add(model.group);
      powerupModels.push(model);
      powerupPopAt.push(-1);
    }

    // Tumours — one procedural creature per enemy (#266), sized to its type.
    // In scene3d mode the enemies arrive in scene coordinates already (sync()
    // re-places them every frame anyway); the legacy view mirrors -y.
    for (const e of enemies) {
      const model = createTumourModel(e.type);
      if (scene3d) model.group.position.set(e.x, e.y, e.z || 0);
      else model.group.position.set(e.x, -e.y, 0);
      levelGroup.add(model.group);
      enemyModels.push(model);
      enemyPrevAlive.push(!!e.alive);
      enemyDefeatAt.push(-1);
    }

    scene.add(levelGroup);
  }

  // Mirror the live game state into the scene each frame (positions/visibility).
  // `state.scene3d` (#293): entities arrive in scene coordinates already —
  // y-up feet heights and a free z axis from the controller3d simulation, so no
  // worldToScene flip and the TPP camera state drives the view directly.
  function sync(state) {
    if (!levelGroup) return;
    const { franek, enemies, collected, collectedPowerups, activeCheckpoint, elapsed } = state;
    const scene3d = !!state.scene3d;
    const cam3d = state.cam3d || null;
    const boss = state.boss || null; // Cień/Nokturn (#269) — null on every normal board
    const dt = Number.isFinite(state.dt) && state.dt > 0 ? Math.min(state.dt, 0.1) : 0.016;
    if (scene3d) franekMesh.position.set(franek.x, franek.y, franek.z || 0);
    else franekMesh.position.set(franek.x, -franek.y, 0);
    franekModel.update(franek, dt, { scene3d }); // 7-state animation, smoothed (#266/#286)

    for (let i = 0; i < enemyModels.length; i++) {
      const e = enemies[i];
      const model = enemyModels[i];
      if (!e) {
        model.group.visible = false;
        continue;
      }
      // Detect the alive→dead transition and start the squash/poof feedback.
      if (enemyPrevAlive[i] && !e.alive) {
        enemyDefeatAt[i] = elapsed;
        // Juice (#267): stylized burst at the defeat spot — stomp reads heavier
        // (more particles, warmer colour) than a plain action-button hit.
        fx3d.burst(e.x, scene3d ? e.y : -e.y, e.lastDefeat === "stomp" ? "stomp" : "attack");
      }
      enemyPrevAlive[i] = !!e.alive;
      let fx = null;
      if (!e.alive && enemyDefeatAt[i] >= 0) {
        const t = elapsed - enemyDefeatAt[i];
        if (t < DEFEAT_FX_DURATION) fx = { t, kind: e.lastDefeat || "attack" };
      }
      model.group.visible = !!e.alive || !!fx;
      if (scene3d) model.group.position.set(e.x, e.y, e.z || 0);
      else model.group.position.set(e.x, -e.y, 0);
      model.update(e, dt, { chasing: !!e.chasing, fx });
    }

    // Leukocytes / power-ups bob around their base position, like the 2D renderer.
    for (let i = 0; i < leukocyteMeshes.length; i++) {
      const mesh = leukocyteMeshes[i];
      mesh.visible = !collected.has(i);
      if (mesh.visible) mesh.position.y = mesh.userData.baseY + Math.sin(elapsed * 3 + i) * 4;
      // Pickup edge (#267): one sparkle burst per newly collected leukocyte.
      if (!prevCollected.has(i) && collected.has(i)) {
        fx3d.burst(mesh.position.x, mesh.position.y, "leukocyte");
        prevCollected.add(i);
      }
    }
    for (let i = 0; i < powerupModels.length; i++) {
      const model = powerupModels[i];
      const mesh = model.group;
      // Pickup edge (#267): golden burst where the power-up was; the pop timer
      // (#286) starts the scale-up/fade so the pickup reads without the burst.
      if (!prevPowerups.has(i) && collectedPowerups.has(i)) {
        fx3d.burst(mesh.position.x, mesh.position.y, "powerup");
        prevPowerups.add(i);
        powerupPopAt[i] = elapsed;
      }
      const popT = powerupPopAt[i] >= 0 ? elapsed - powerupPopAt[i] : -1;
      if (popT >= 0 && popT < POWERUP_POP_TIME) {
        mesh.visible = true;
        mesh.position.y = mesh.userData.baseY + (popT / POWERUP_POP_TIME) * 8; // rise while popping
        model.update(elapsed, { pop: popT });
      } else {
        if (popT >= POWERUP_POP_TIME) powerupPopAt[i] = -1;
        mesh.visible = !collectedPowerups.has(i);
        if (mesh.visible) {
          mesh.position.y = mesh.userData.baseY + Math.sin(elapsed * 3 + i * 2) * 4;
          model.update(elapsed); // spin + glow pulse (#266)
        }
      }
    }

    // Leukocyte glow pulse (#267): the shared material breathes so pickups read
    // as living cells even on the brightest organ theme.
    leukocyteMat.emissiveIntensity = 0.55 + 0.3 * Math.sin(elapsed * 4);

    // Hurt edge (#267): game.js bumps hurtSeq on every heart lost — shake the
    // camera and spray red sparks at Franek (the 2D canvas adds the red flash).
    const hurtSeq = Number(state.hurtSeq) || 0;
    if (hurtSeq !== prevHurtSeq) {
      prevHurtSeq = hurtSeq;
      fx3d.addTrauma(0.85);
      fx3d.burst(franek.x, scene3d ? franek.y : -franek.y, "hurt");
    }

    // Boss finale (#269, 3D #289): one dark emissive body whose colour tells the
    // phase — violet idle, red pulsing telegraph, gold vulnerable window, white
    // hit flash — plus a ground ring that spreads under the boss while it winds
    // up an attack, so the telegraph reads in depth too, not just as a colour.
    // Created lazily (normal boards never pass a boss) and hidden once defeated.
    if (boss && !bossMesh) {
      bossMesh = new Mesh(
        new SphereGeometry(1, 24, 18),
        new MeshStandardMaterial({
          color: 0x1a1430,
          emissive: 0x9a8cff,
          emissiveIntensity: 0.5,
          roughness: 0.4,
        })
      );
      levelGroup.add(bossMesh);
      bossRingMesh = new Mesh(
        new TorusGeometry(1, 0.06, 10, 48),
        new MeshBasicMaterial({ color: 0xff4d4d, transparent: true, opacity: 0.85 })
      );
      bossRingMesh.rotation.x = -Math.PI / 2; // lie flat on the arena floor
      levelGroup.add(bossRingMesh);
    }
    if (bossMesh) {
      if (!boss || !boss.alive) {
        bossMesh.visible = false;
        if (bossRingMesh) bossRingMesh.visible = false;
      } else {
        bossMesh.visible = true;
        // #294: the boss body lives in 2D board data (y-down, floating above the
        // arena floor) while the simulation tracks it through game.js
        // bossPoint3d = heightOf(boss.y) — render at the same scene height so
        // the duel reads where it actually collides (same fix as the level).
        // #289: in 3D the body also carries its depth (boss.z) with it.
        const bossZ = scene3d ? boss.z || 0 : 0;
        bossMesh.position.set(boss.x, scene3d ? heightOf(boss.y) : -boss.y, bossZ);
        const pulse = 1 + Math.sin(elapsed * 3) * 0.05;
        bossMesh.scale.set(boss.hw * pulse, boss.hh * pulse, boss.hw * pulse);
        // Telegraph ring: grows under the boss while it winds up (telegraph →
        // attack), then vanishes — a readable "strike coming" cue in 3D (#289).
        if (bossRingMesh) {
          const winding = boss.state === "telegraph" || boss.state === "attack";
          bossRingMesh.visible = winding;
          if (winding) {
            const grow =
              boss.state === "telegraph"
                ? 1 - Math.max(0, boss.stateT) / 1.3 // shrinks as the wind-up completes
                : 1;
            const ringR = boss.hw * (1.4 + 2.2 * grow);
            bossRingMesh.position.set(boss.x, 2, bossZ);
            bossRingMesh.scale.set(ringR, ringR, 1);
            bossRingMesh.material.opacity = 0.5 + 0.4 * Math.abs(Math.sin(elapsed * 16));
          }
        }
        const mat = bossMesh.material;
        if (boss.state === "telegraph") {
          mat.emissive.set(0xff4d4d);
          mat.emissiveIntensity = 0.8 + 0.6 * Math.sin(elapsed * 24);
        } else if (boss.vulnerable) {
          mat.emissive.set(0xffd93b);
          mat.emissiveIntensity = 0.9;
        } else if (boss.hitFlash > 0) {
          mat.emissive.set(0xffffff);
          mat.emissiveIntensity = 1.2;
        } else {
          mat.emissive.set(0x9a8cff);
          mat.emissiveIntensity = 0.5;
        }
      }
    }

    if (goalMesh) {
      const pulse = 1 + Math.sin(elapsed * 4) * 0.12;
      goalMesh.scale.set(pulse, pulse, 1);
      goalMesh.rotation.z = elapsed * 0.8;
    }

    // Camera (#293): in the 3D simulation mode the TPP orbit camera state from
    // camera3d.js drives the view directly; the legacy path keeps the eased
    // 2D-board follow with the same clamping as game.js.
    let cx;
    let cy;
    if (scene3d && cam3d) {
      cx = franek.x; // parallax anchor follows Franek along the board
      cy = 0;
      fx3d.update(dt, elapsed); // particles + trauma decay (#267)
      const shake = fx3d.offset(elapsed);
      if (organWorld) {
        organWorld.update(elapsed);
        organWorld.far.position.x = cx * PARALLAX_FAR;
        organWorld.mid.position.x = cx * PARALLAX_MID;
        if (organWorld.near) organWorld.near.position.x = cx * PARALLAX_NEAR;
      }
      dirLight.intensity = currentTheme.sun.intensity * (1 + 0.35 * currentTheme.pulse(elapsed));
      if (activeCheckpoint !== lastActiveCheckpoint) {
        lastActiveCheckpoint = activeCheckpoint;
        checkpointFlags.forEach((flag, i) => {
          flag.material = i <= activeCheckpoint ? flagActiveMat : flagIdleMat;
        });
      }
      transitionT += dt;
      const eased = transitionEase(Math.min(1, transitionT / TRANSITION_DURATION));
      if (eased < 1) scene.background.lerpColors(bgFrom, bgTo, eased);
      else scene.background.copy(bgTo);
      camera.position.set(cam3d.x + shake.x, cam3d.y + shake.y, cam3d.z);
      const look = cam3d.look || { x: franek.x, y: franek.y, z: franek.z || 0 };
      camera.lookAt(look.x, look.y, look.z);
      dirLight.position.set(cam3d.x + 160, cam3d.y + 260, cam3d.z + 340);
      dirLight.target.position.set(look.x, look.y, look.z);
      dirLight.target.updateMatrixWorld();
      return;
    }
    const camX = Math.min(Math.max(0, franek.x - boardW / 2), Math.max(0, worldW - boardW));
    const camY = Math.min(Math.max(0, franek.y - boardH / 2), Math.max(0, WORLD_H - boardH));
    cx = camX + boardW / 2;
    cy = camY + boardH / 2;
    if (!camSmooth) camSmooth = { x: cx, y: cy };
    else {
      // Frame-rate independent exponential ease (~120 ms to close most of it).
      const k = 1 - Math.exp(-dt * 9);
      camSmooth.x += (cx - camSmooth.x) * k;
      camSmooth.y += (cy - camSmooth.y) * k;
    }
    fx3d.update(dt, elapsed); // particles + trauma decay (#267)
    const shake = fx3d.offset(elapsed);

    // Organ world animation + depth parallax (#265, #287): landmarks drift/pulse on
    // their own, while the far/mid/near layers shift against the camera so they read
    // as depth behind the play plane.
    if (organWorld) {
      organWorld.update(elapsed);
      organWorld.far.position.x = cx * PARALLAX_FAR;
      organWorld.mid.position.x = cx * PARALLAX_MID;
      if (organWorld.near) organWorld.near.position.x = cx * PARALLAX_NEAR;
    }

    // Heartbeat light modulation (#265): serce's theme pulses the sun intensity.
    dirLight.intensity = currentTheme.sun.intensity * (1 + 0.35 * currentTheme.pulse(elapsed));

    if (activeCheckpoint !== lastActiveCheckpoint) {
      lastActiveCheckpoint = activeCheckpoint;
      checkpointFlags.forEach((flag, i) => {
        flag.material = i <= activeCheckpoint ? flagActiveMat : flagIdleMat;
      });
    }

    // Level-load transition (#265): dolly in from farther away and cross-fade
    // the background colour — smooth without touching any geometry.
    transitionT += dt;
    const eased = transitionEase(Math.min(1, transitionT / TRANSITION_DURATION));
    const dist = fitDistance(boardH) * (1 + TRANSITION_DOLLY * (1 - eased));
    if (eased < 1) scene.background.lerpColors(bgFrom, bgTo, eased);
    else scene.background.copy(bgTo);
    camera.position.set(camSmooth.x + shake.x, -(camSmooth.y + shake.y), dist);
    camera.lookAt(camSmooth.x, -camSmooth.y, 0);

    // Shadow light rides along with the view so shadows stay crisp near Franek.
    dirLight.position.set(cx + 160, -cy + 260, 340);
    dirLight.target.position.set(cx, -cy, 0);
    dirLight.target.updateMatrixWorld();
  }

  function render() {
    if (disposed || hidden || lost) return;
    renderer.render(scene, camera);
  }

  function resize(w, h, dpr) {
    boardW = Math.max(1, w);
    boardH = Math.max(1, h);
    renderer.setPixelRatio(dpr || 1);
    renderer.setSize(boardW, boardH, false); // CSS owns the element size (inset:0)
    camera.aspect = boardW / boardH;
    camera.updateProjectionMatrix();
    const half = Math.max(boardW, boardH) / 2 + 220;
    dirLight.shadow.camera.left = -half;
    dirLight.shadow.camera.right = half;
    dirLight.shadow.camera.top = half;
    dirLight.shadow.camera.bottom = -half;
    dirLight.shadow.camera.updateProjectionMatrix();
  }

  // Pause/resume with the tab (#264 AC): skip rendering while hidden; the game
  // loop pauses separately, this keeps the GL context idle and resumes cleanly.
  function onVisibility() {
    hidden = !!document.hidden;
    if (!hidden && !lost) render();
  }
  document.addEventListener("visibilitychange", onVisibility);

  // WebGL context loss must never white-screen: readable notice + graceful stop.
  function onContextLost(event) {
    event.preventDefault(); // ask the browser to restore the context
    lost = true;
    showNotice(glCanvas, CONTEXT_LOST_MESSAGE);
  }
  function onContextRestored() {
    lost = false;
    hideNotice(glCanvas);
    render();
  }
  glCanvas.addEventListener("webglcontextlost", onContextLost);
  glCanvas.addEventListener("webglcontextrestored", onContextRestored);

  function dispose() {
    disposed = true;
    document.removeEventListener("visibilitychange", onVisibility);
    glCanvas.removeEventListener("webglcontextlost", onContextLost);
    glCanvas.removeEventListener("webglcontextrestored", onContextRestored);
    if (organWorld) {
      organWorld.dispose(); // per-level landmark geometries + materials (#265)
      organWorld = null;
    }
    fx3d.dispose(); // particle cloud (#267)
    disposeGroup(levelGroup);
    renderer.dispose();
  }

  // Test hook (#294): the rendered platform boxes so the Playwright smoke can
  // pin the scene-space mapping against the simulation world — every rendered
  // box top must equal its collision obstacle's maxY.
  function getPlatformGeometry() {
    return platformMeshes.map((m) => ({
      x: m.position.x,
      y: m.position.y,
      w: m.geometry.parameters.width,
      h: m.geometry.parameters.height,
    }));
  }

  return { ok: true, setLevel, sync, render, resize, dispose, getPlatformGeometry };
}