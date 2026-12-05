# Web Browser — open decisions

Companion to `README.md`. These are the gaps between "installable" and a
finished phone/PWA experience, each with a recommendation and a decision to make.
No code here changes the package yet.

Status legend: `[ ]` open · `[x]` decided.

---

## 1. Real Android PWA — missing service worker

**Status:** `[ ]` open

**Finding.** The Selkies web client ships a `manifest.json` (and the LinuxServer
image rewrites its `name` from `TITLE`), but it has **no service worker** — the
`selkies-dashboard` build has no PWA plugin and no `navigator.serviceWorker`
registration. Consequences:

- iOS installs fine (manifest + `apple-mobile-web-app-capable` is enough).
- Android Chrome only offers "Add to Home screen" as a *shortcut*, not a real
  install prompt — Chrome's installability requires a service worker with a
  `fetch` handler.
- The self-signed certificate blocks the install prompt on both platforms
  regardless (see §2).

**Options.**

| Option | Effort | Risk | Notes |
|---|---|---|---|
| Upstream a minimal service worker to Selkies | small PR upstream, then wait for an image bump | none for us | correct long-term fix; benefits every Selkies user |
| Bind-mount a custom `index.html` + `sw.js` over the image's web root | small now | **brittle** — `index.html` references hashed build assets that change per image | breaks on the next digest bump unless re-synced |
| Accept iOS-PWA + Android-shortcut and document it | none | none | honest but leaves Android short of a true PWA |

**Recommendation.** File/contribute the service worker upstream; meanwhile
document Android as "shortcut, not installed app". Do not ship the brittle
`index.html` override.

---

## 2. Trusted certificate (the real PWA blocker)

**Status:** `[ ]` open

**Finding.** Port 8091 serves the image's own self-signed certificate. That is
required for WebCodecs (secure context), but it:

- makes every new device/browser do the one-time "Proceed" dance,
- blocks the iOS "Add to Home Screen" flow,
- blocks Chrome's install prompt even once a service worker exists.

The README already documents replacing `ssl/cert.pem` / `ssl/cert.key` in the
profile folder with a trusted cert (e.g. from the **Domains** package or a local
CA). That is manual and easy to get subtly wrong.

**Options.**

| Option | Effort | Risk | Notes |
|---|---|---|---|
| Auto-detect a cert dropped at a known path in the data folder and copy it into `ssl/` at start | small (init logic in the package) | low | still needs the operator to obtain a cert |
| Add a setting for cert/key file paths the container reads | small | low | still needs a cert source |
| Integrate with the **Domains** package so its issued cert is reused automatically | medium, cross-package | medium | the nicest UX; needs a shared convention between packages |

**Recommendation.** Ship the data-folder auto-detection first (low risk, removes
the manual copy), and raise Domains integration as a separate cross-package task.

---

## 3. Security: `frame-ancestors` + optional login

**Status:** `[ ]` open

**Finding.** `SELKIES_FRAME_ANCESTORS: "http: https:"` allows *any* http/https
page to iframe the browser. Basic-auth credentials are sent automatically for
the browser's origin, so a malicious page the user visits can frame their
already-authenticated session and clickjack them inside it. The 1.0.1 change
made the login optional, which widens that surface to any LAN visitor when no
password is set.

**Why it is so broad.** EthOS embeds the window from its own origin
(`http://<nas>:9000` or `https://<nas>`), which is dynamic (IP / hostname /
domain, http or https). CSP `frame-ancestors` has no "same host, any
scheme/port" source, so the only embed-everywhere value today is the scheme pair
`http: https:`. EthOS does not export its origin to compose (only
`ETHOS_SERVICE_UID/GID`, `ETHOS_DATA_DIR`, and GPU facts).

**Options.**

| Option | Effort | Risk | Notes |
|---|---|---|---|
| Require a password (revert the optional-login default, or keep it but warn loudly) | small | user friction | a frameable LAN browser without a login is hard to justify |
| Core change: export `ETHOS_ORIGIN` and set `frame-ancestors` to it | medium (ethos-nas) | medium | the correct long-term fix; also needs a fallback for multi-origin access |
| Leave as-is but document the risk | none | leaves the hole | acceptable only if a password is effectively mandatory |

**Recommendation.** Short-term: make the login required for this package (or at
minimum surface the risk at install). Long-term: propose an `ETHOS_ORIGIN` core
export and tighten `frame-ancestors` to it with `http: https:` only as a
documented fallback.

---

## Decisions

- [ ] §1 — upstream the Selkies service worker vs. accept Android-shortcut
- [ ] §2 — data-folder cert auto-detection first, Domains integration later
- [ ] §3 — require a password now, and/or propose `ETHOS_ORIGIN` upstream
