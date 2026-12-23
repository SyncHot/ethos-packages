# Surveillance Station

Camera monitoring: live wall of HLS streams with an automatic MJPEG fallback, camera CRUD with
connection test, motion detection and an event timeline with snapshots and clips. ffmpeg recording
and the camera/motion service stay in the EthOS core.

- **Package id:** `ethos-surveillance` · **Runtime:** files · **UI:** native (window)
- **API:** EthOS core `/api/surveillance/*`; media URLs carry the session token like other media
  endpoints.
- **Themes:** light and dark through the shared CSS variables.

Notifications go to the global Notification Center; diagnostics go to the unified Logs app
(`pkg:ethos-surveillance`).

## Changelog

- **2.0.5** — fix: the HLS loader now retries a failed hls.js download instead of disabling live
  video for the whole session, and video surfaces use the `--sv-video` token (no hard-coded colours)
  (#108).
- **2.0.4** — live grid: offline cameras now show a readable placeholder (name + “offline”) instead
  of a black tile tagged REC, and picking more cameras than the grid holds shows how many are
  actually displayed (#107).
- **2.0.3** — fix: zones save no longer resets per-camera motion sensitivity (#104).
- **2.0.2** — fix: live wall restarting every HLS stream on each telemetry tick — status frames now
  update tiles inline unless a camera goes online/offline (#105).
- **2.0.1** — shorter release notes in Package Center (no behaviour change).
- **2.0.0** — Surveillance Station rewrite: HLS live wall (MJPEG fallback), recording with retention
  and quota, playback with export, motion zones, per-camera access (requires EthOS 2.25.0).
- **1.0.2** — renamed to Cameras as part of the EthOS 2.0 product naming (ids and APIs unchanged).
- **1.0.1** — requires EthOS 2.0.
- **1.0.0** — first release.

## Development

`frontend/app.js` exports `render(container, ctx)`. Bump `version`, prepend `changelog`, then
rebuild/sign with `ethos-pack`.
