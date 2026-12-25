// render3d.js — cancer-fighter 2.0: the Three.js WebGL renderer for the EthOS
// native window (#264). It mirrors the existing 2D game state (src/game.js keeps
// ALL physics/collision logic untouched) with procedural models (#266):
// platforms as boxes, Franek as an animated character model, tumours as
// distinct animated creatures, leukocytes as white spheres, checkpoints as flag
// poles and the goal as a pulsing torus.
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
  AmbientLight,
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PCFSoftShadowMap,
  Scene,
  SphereGeometry,
  TorusGeometry,
  WebGLRenderer,
} from "../vendor/three.module.min.js";
import { WORLD_H } from "./levels.js";
import {
  DEFEAT_FX_DURATION,
  createFranekModel,
  createPowerupModel,
  createTumourModel,
} from "./models3d.js";

export const FOV_DEG = 50; // vertical field of view — framing matches the 2D board
const BG_COLOR = "#0b1020"; // same dark board colour as the 2D renderer / CSS
const BACKDROP_Z = -140; // decorative backdrop plane depth (parallax feel)

export const WEBGL_FALLBACK_MESSAGE =
  "WebGL jest niedostępny w tej przeglądarce — Franek działa w trybie 2D.";
export const CONTEXT_LOST_MESSAGE =
  "Utracono kontekst WebGL — gra wstrzymana do momentu przywrócenia…";

// Pure: the game world is y-down (screen coords); three.js is y-up. Flip once, here.
export function worldToScene(x, y) {
  return { x, y: -y };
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

  const scene = new Scene();
  scene.background = new Color(BG_COLOR);

  const camera = new PerspectiveCamera(FOV_DEG, 1, 1, 6000);

  // Lights: soft ambient + one shadow-casting directional that follows the camera.
  const ambient = new AmbientLight(0xbfd4ff, 0.55);
  scene.add(ambient);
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
    emissive: "#3a3a55",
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

  // Per-level object groups (rebuilt by setLevel).
  let levelGroup = null;
  let worldW = 0;
  let leukocyteMeshes = [];
  let powerupModels = [];
  let enemyModels = [];
  let enemyPrevAlive = [];
  let enemyDefeatAt = []; // elapsed-time of the alive→dead transition, -1 = none
  let checkpointFlags = [];
  let goalMesh = null;
  let lastActiveCheckpoint = -2;

  let boardW = 1;
  let boardH = 1;
  let hidden = false;
  let lost = false;
  let disposed = false;

  function disposeGroup(group) {
    if (!group) return;
    group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
    });
    scene.remove(group);
  }

  // Build the static level geometry + dynamic slots from the level data.
  function setLevel(level, enemies) {
    disposeGroup(levelGroup);
    levelGroup = new Group();
    worldW = level.worldW || 2400;
    leukocyteMeshes = [];
    powerupModels = [];
    enemyModels = [];
    enemyPrevAlive = [];
    enemyDefeatAt = [];
    checkpointFlags = [];
    goalMesh = null;
    lastActiveCheckpoint = -2;

    // Decorative backdrop far behind the play plane (depth, not a white void).
    const backdrop = new Mesh(
      new PlaneGeometry(worldW + 6000, WORLD_H + 2400),
      new MeshBasicMaterial({ color: "#111c3a" })
    );
    backdrop.position.set(worldW / 2, -WORLD_H / 2, BACKDROP_Z);
    levelGroup.add(backdrop);

    // Platforms — solid boxes with depth; they cast and receive shadows.
    for (const p of level.platforms) {
      const mesh = new Mesh(new BoxGeometry(p.w, p.h, 26), platformMat);
      mesh.position.set(p.x + p.w / 2, -(p.y + p.h / 2), 0);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      levelGroup.add(mesh);
    }

    // Leukocytes — white spheres that bob like in the 2D renderer.
    const leukocyteGeo = new SphereGeometry(11, 20, 16);
    for (const l of level.leukocytes) {
      const mesh = new Mesh(leukocyteGeo, leukocyteMat);
      mesh.position.set(l.x, -l.y, 6);
      mesh.userData.baseY = -l.y;
      levelGroup.add(mesh);
      leukocyteMeshes.push(mesh);
    }

    // Checkpoints — pole + flag; the flag turns gold once activated.
    for (const c of level.checkpoints) {
      const pole = new Mesh(new CylinderGeometry(3, 3, c.h, 10), poleMat);
      pole.position.set(c.x + c.w / 2, -(c.y + c.h / 2), 4);
      pole.castShadow = true;
      levelGroup.add(pole);
      const flag = new Mesh(new ConeGeometry(13, 22, 4), flagIdleMat);
      flag.rotation.z = -Math.PI / 2;
      flag.position.set(c.x + c.w / 2 + 14, -(c.y + 8), 4);
      levelGroup.add(flag);
      checkpointFlags.push(flag);
    }

    // Goal — pulsing golden torus at the level exit.
    goalMesh = new Mesh(new TorusGeometry(34, 7, 12, 40), goalMat);
    goalMesh.position.set(level.goal.x + level.goal.w / 2, -(level.goal.y + level.goal.h / 2), 6);
    levelGroup.add(goalMesh);

    // Power-ups — distinct glowing solids per type (#266); the renderer owns the
    // float bob, each model owns its spin/pulse.
    for (const p of level.powerups || []) {
      const model = createPowerupModel(p.type);
      model.group.position.set(p.x, -p.y, 6);
      model.group.userData.baseY = -p.y;
      levelGroup.add(model.group);
      powerupModels.push(model);
    }

    // Tumours — one procedural creature per enemy (#266), sized to its type.
    for (const e of enemies) {
      const model = createTumourModel(e.type);
      model.group.position.set(e.x, -e.y, 0);
      levelGroup.add(model.group);
      enemyModels.push(model);
      enemyPrevAlive.push(!!e.alive);
      enemyDefeatAt.push(-1);
    }

    scene.add(levelGroup);
  }

  // Mirror the live game state into the scene each frame (positions/visibility).
  function sync(state) {
    if (!levelGroup) return;
    const { franek, enemies, collected, collectedPowerups, activeCheckpoint, elapsed } = state;
    const dt = Number.isFinite(state.dt) && state.dt > 0 ? Math.min(state.dt, 0.1) : 0.016;

    franekMesh.position.set(franek.x, -franek.y, 0);
    franekModel.update(franek, dt); // 7-state animation, smoothed (#266)

    for (let i = 0; i < enemyModels.length; i++) {
      const e = enemies[i];
      const model = enemyModels[i];
      if (!e) {
        model.group.visible = false;
        continue;
      }
      // Detect the alive→dead transition and start the squash/poof feedback.
      if (enemyPrevAlive[i] && !e.alive) enemyDefeatAt[i] = elapsed;
      enemyPrevAlive[i] = !!e.alive;
      let fx = null;
      if (!e.alive && enemyDefeatAt[i] >= 0) {
        const t = elapsed - enemyDefeatAt[i];
        if (t < DEFEAT_FX_DURATION) fx = { t, kind: e.lastDefeat || "attack" };
      }
      model.group.visible = !!e.alive || !!fx;
      model.group.position.set(e.x, -e.y, 0);
      model.update(e, dt, { chasing: !!e.chasing, fx });
    }

    // Leukocytes / power-ups bob around their base position, like the 2D renderer.
    for (let i = 0; i < leukocyteMeshes.length; i++) {
      const mesh = leukocyteMeshes[i];
      mesh.visible = !collected.has(i);
      if (mesh.visible) mesh.position.y = mesh.userData.baseY + Math.sin(elapsed * 3 + i) * 4;
    }
    for (let i = 0; i < powerupModels.length; i++) {
      const model = powerupModels[i];
      const mesh = model.group;
      mesh.visible = !collectedPowerups.has(i);
      if (mesh.visible) {
        mesh.position.y = mesh.userData.baseY + Math.sin(elapsed * 3 + i * 2) * 4;
        model.update(elapsed); // spin + glow pulse (#266)
      }
    }

    if (goalMesh) {
      const pulse = 1 + Math.sin(elapsed * 4) * 0.12;
      goalMesh.scale.set(pulse, pulse, 1);
      goalMesh.rotation.z = elapsed * 0.8;
    }

    if (activeCheckpoint !== lastActiveCheckpoint) {
      lastActiveCheckpoint = activeCheckpoint;
      checkpointFlags.forEach((flag, i) => {
        flag.material = i <= activeCheckpoint ? flagActiveMat : flagIdleMat;
      });
    }

    // Camera follows Franek with the same clamping as the 2D camera (game.js).
    const camX = Math.min(Math.max(0, franek.x - boardW / 2), Math.max(0, worldW - boardW));
    const camY = Math.min(Math.max(0, franek.y - boardH / 2), Math.max(0, WORLD_H - boardH));
    const cx = camX + boardW / 2;
    const cy = camY + boardH / 2;
    const dist = fitDistance(boardH);
    camera.position.set(cx, -cy, dist);
    camera.lookAt(cx, -cy, 0);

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
    disposeGroup(levelGroup);
    renderer.dispose();
  }

  return { ok: true, setLevel, sync, render, resize, dispose };
}