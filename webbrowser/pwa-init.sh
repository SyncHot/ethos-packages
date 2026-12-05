#!/bin/bash
# Rewrite the Selkies web-app manifest so the window is installable as a PWA.
#
# The image's own init-nginx writes a manifest that lists a single icon as
# "180x180" even though the file it copies there is 192x192, and never lists the
# 512x512 one that ships in the same directory. Chrome's installability criteria
# ask for a 192px *and* a 512px icon, so with that manifest the Install entry
# stays greyed out on Android (and iOS shows no Add to Home Screen prompt).
#
# This script runs from /custom-cont-init.d (LinuxServer.io's supported hook),
# after init-nginx has written the file but before nginx starts serving, and
# replaces it with a correct one. It is safe to run on every start: it only
# rewrites a static file, and if a future image already writes a valid manifest
# (both sizes present) it leaves it alone.
set -uo pipefail

WEB=/usr/share/selkies/web
MANIFEST="$WEB/manifest.json"
TITLE="${TITLE:-Web Browser}"

# Already valid (192 + 512 declared)? Leave it alone.
if [ -f "$MANIFEST" ] && grep -q '512x512' "$MANIFEST" 2>/dev/null; then
  echo "[pwa-manifest] manifest already lists a 512px icon, leaving it as is"
  exit 0
fi

# The 512px icon ships in the web root; make it a hard requirement so we never
# declare an icon that is not there.
if [ ! -f "$WEB/icon-512.png" ] || [ ! -f "$WEB/icon.png" ]; then
  echo "[pwa-manifest] icon files missing, not touching the manifest"
  exit 0
fi

cat > "$MANIFEST" <<JSON
{
  "name": "${TITLE}",
  "short_name": "${TITLE}",
  "manifest_version": 2,
  "version": "1.0.0",
  "description": "${TITLE} streamed from your NAS",
  "display": "fullscreen",
  "orientation": "any",
  "background_color": "#000000",
  "theme_color": "#000000",
  "icons": [
    {
      "src": "icon.png",
      "type": "image/png",
      "sizes": "192x192",
      "purpose": "any"
    },
    {
      "src": "icon-512.png",
      "type": "image/png",
      "sizes": "512x512",
      "purpose": "any"
    }
  ],
  "start_url": "/"
}
JSON
echo "[pwa-manifest] wrote an installable manifest for '${TITLE}'"
