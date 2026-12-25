// Atlas renderer + organ parallax. Pure helpers are headless-testable (node --test);
// browser-only parts (fetch/Image/canvas) stay behind loadAtlas/createRenderer.

// Frame rectangle in atlas pixels. Throws on unknown frame — fail fast, never draw garbage.
export function frameRect(atlas, name) {
  const f = atlas.frames[name];
  if (!f) throw new Error(`unknown atlas frame: ${name}`);
  return f; // {x, y, w, h}
}

// Integer scale for 32px sprites so they stay crisp (no half-pixel shimmer).
export function spriteScale(boardW, boardH) {
  const s = Math.floor(Math.min(boardW, boardH) / 240);
  return Math.max(2, Math.min(6, s));
}

// Parallax scroll offset, wrapped into [0, period) — negative and huge scrolls included.
export function parallaxOffset(speed, scroll, period) {
  return (((scroll * speed) % period) + period) % period;
}

// Animation frame index from elapsed time: looping anims wrap, one-shots clamp to the last frame.
export function animFrameIndex(time, fps, count, loop) {
  if (count <= 0) return 0;
  const raw = Math.floor(time * fps);
  return loop ? ((raw % count) + count) % count : Math.min(raw, count - 1);
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`failed to load image: ${src}`));
    img.src = src;
  });
}

// Browser entry: fetch atlas.json + decode atlas.png. Returns {atlas, image}.
export async function loadAtlas(baseUrl = ".") {
  const res = await fetch(`${baseUrl}/assets/sprites/atlas.json`);
  if (!res.ok) throw new Error(`atlas.json: HTTP ${res.status}`);
  const atlas = await res.json();
  const image = await loadImage(`${baseUrl}/assets/sprites/${atlas.image}`);
  return { atlas, image };
}

// Canvas renderer bound to a 2d context. drawFrame centers the cell on (x, y);
// flipX mirrors for left-facing movement. Parallax tiles each layer at its own speed/alpha.
export function createRenderer(ctx, atlasData, image) {
  ctx.imageSmoothingEnabled = false;

  function drawFrame(name, x, y, scale = 1, flipX = false) {
    const f = frameRect(atlasData, name);
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    if (flipX) ctx.scale(-1, 1);
    ctx.drawImage(
      image,
      f.x, f.y, f.w, f.h,
      (-f.w * scale) / 2, (-f.h * scale) / 2,
      f.w * scale, f.h * scale
    );
    ctx.restore();
  }

  function drawParallax(scrollX, scrollY, w, h) {
    for (const layer of atlasData.parallax) {
      const f = frameRect(atlasData, layer.frame);
      const ox = parallaxOffset(layer.speed, scrollX, f.w);
      const oy = parallaxOffset(layer.speed * 0.5, scrollY, f.h);
      ctx.save();
      ctx.globalAlpha = layer.alpha;
      for (let px = -ox; px < w; px += f.w) {
        for (let py = -oy; py < h; py += f.h) {
          ctx.drawImage(image, f.x, f.y, f.w, f.h, px, py, f.w, f.h);
        }
      }
      ctx.restore();
    }
  }

  return { drawFrame, drawParallax };
}