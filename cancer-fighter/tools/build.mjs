#!/usr/bin/env node
// tools/build.mjs — bundles the cancer-fighter sources into frontend/app.js.
//
// Usage (from cancer-fighter/):  npm install && npm run build
//
// The output is a single self-contained ES module that EthOS loads as the native
// package entry (`ui.entry` in manifest.json). It has ZERO runtime fetch/CDN
// dependencies: the sprite atlas (assets/sprites/atlas.json + atlas.png) is embedded
// at bundle time by the `embed-atlas` esbuild plugin, which replaces the fetch-based
// `loadAtlas()` in src/render.js with an embedded-data version. Everything else in
// src/ is bundled verbatim; src/entry.js (the EthOS window wrapper) is the entry point.
//
// Determinism: same sources + same esbuild version (pinned in package.json /
// package-lock.json) => byte-identical output. After any rebuild, if frontend/app.js
// changed, re-run the repo release ritual (ethos-pack build/readme/lint/sign/verify —
// see ../AGENTS.md) so index.json matches the shipped bytes.

import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// --- Atlas assets (embedded, never fetched at runtime) -------------------------
const atlasJson = readFileSync(resolve(root, "assets/sprites/atlas.json"), "utf8");
const atlasPng = readFileSync(resolve(root, "assets/sprites/atlas.png"));
const atlasDataUrl = `data:image/png;base64,${atlasPng.toString("base64")}`;

// The exact fetch-based loadAtlas block in src/render.js that we replace at bundle
// time. If this anchor stops matching, src/render.js changed — update the anchor
// below (the build fails loudly instead of shipping a bundle that still fetches).
const LOAD_ATLAS_SRC = `// Browser entry: fetch atlas.json + decode atlas.png. Returns {atlas, image}.
export async function loadAtlas(baseUrl = ".") {
  const res = await fetch(\`\${baseUrl}/assets/sprites/atlas.json\`);
  if (!res.ok) throw new Error(\`atlas.json: HTTP \${res.status}\`);
  const atlas = await res.json();
  const image = await loadImage(\`\${baseUrl}/assets/sprites/\${atlas.image}\`);
  return { atlas, image };
}`;

const EMBEDDED_LOAD_ATLAS = `// EthOS build: the atlas is embedded at bundle time (tools/build.mjs) — no
// fetch/CDN at runtime, so the game works offline inside a native window.
const EMBEDDED_ATLAS = ${JSON.stringify(JSON.parse(atlasJson), null, 2)};
const EMBEDDED_ATLAS_IMAGE = "${atlasDataUrl}";

export async function loadAtlas() {
  const image = await loadImage(EMBEDDED_ATLAS_IMAGE);
  return { atlas: EMBEDDED_ATLAS, image };
}`;

const embedAtlasPlugin = {
  name: "embed-atlas",
  setup(b) {
    b.onLoad({ filter: /[\\/]src[\\/]render\.js$/ }, (args) => {
      const contents = readFileSync(args.path, "utf8");
      if (!contents.includes(LOAD_ATLAS_SRC)) {
        throw new Error(
          "embed-atlas: the fetch-based loadAtlas block was not found in src/render.js — " +
            "the source changed; update the LOAD_ATLAS_SRC anchor in tools/build.mjs."
        );
      }
      return { contents: contents.replace(LOAD_ATLAS_SRC, EMBEDDED_LOAD_ATLAS), loader: "js" };
    });
  },
};

// --- Bundle --------------------------------------------------------------------
const result = await build({
  entryPoints: [resolve(root, "src/entry.js")],
  bundle: true,
  format: "esm",
  charset: "ascii", // pure-ASCII output (\u escapes), matching the shipped v1.1.0 bundle
  outfile: resolve(root, "frontend/app.js"),
  plugins: [embedAtlasPlugin],
  logLevel: "info",
  metafile: true,
});

// --- Post-build guards: the bundle must be self-contained ----------------------
// The bundle may never touch the network at runtime. The vendored three.js
// (#264) embeds two inert *string* URLs — the w3.org XML namespace required by
// createElementNS and a citation inside a shader comment — which are not
// requests, so instead of banning every http(s):// occurrence we ban the
// network primitives that could actually phone home.
const out = readFileSync(resolve(root, "frontend/app.js"), "utf8");
const problems = [];
const NET_PRIMITIVES = [
  [/\bfetch\s*\(/, "a fetch() call"],
  [/\bXMLHttpRequest\b/, "an XMLHttpRequest"],
  [/\bWebSocket\s*\(/, "a WebSocket"],
  [/\bEventSource\b/, "an EventSource"],
  [/sendBeacon\s*\(/, "navigator.sendBeacon"],
  [/\bimportScripts\s*\(/, "importScripts()"],
];
for (const [re, label] of NET_PRIMITIVES) {
  if (re.test(out)) problems.push(`bundle still contains ${label}`);
}
if (!out.includes("export {")) problems.push("bundle does not export the render() entry");
if (problems.length) {
  console.error("build.mjs: bundle guards failed:\n - " + problems.join("\n - "));
  process.exit(1);
}

const sha256 = createHash("sha256").update(out).digest("hex");
console.log(`frontend/app.js written — ${out.length} bytes, sha256 ${sha256}`);
for (const [file, meta] of Object.entries(result.metafile.outputs)) {
  console.log(`  ${file}: ${meta.bytes} bytes`);
}