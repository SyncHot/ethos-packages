# Web Browser — open decisions

Companion to `README.md`. These are the gaps between "installable" and a
finished phone/PWA experience, each with a recommendation and a decision to make.
No code here changes the package yet.

Status legend: `[ ]` open · `[x]` decided.

---

## 1. Real Android PWA — service worker was **not** the blocker

**Status:** `[x]` closed in 1.4.1

**Finding.** Chrome's current installability criteria do **not** require a service worker (see
<https://web.dev/articles/install-criteria>): HTTPS, a manifest with `name`/`short_name`,
`start_url`, a `display` of `fullscreen`/`standalone`/`minimal-ui`, and — the part that was broken
— **icons at 192px and 512px**. The image's own manifest declared a single icon as `180x180` for a
192x192 file and never listed the 512x512 one, which is why the Install entry stayed greyed out.

**Fix.** `pwa-init.sh` runs from `/custom-cont-init.d` (LinuxServer.io's supported hook), after the
image's `init-nginx` writes that manifest and before nginx serves, and rewrites it with both sizes.
The first attempt (bind-mounting a corrected `manifest.json` read-only) broke `init-nginx` and left
the container unhealthy — do not mount over files that init scripts rewrite; the hook is the correct
place. Verified with Chrome's own `Page.getInstallabilityErrors` over CDP: **INSTALLABLE**, zero
errors.

---

## 2. Trusted certificate (the real PWA blocker)

**Status:** `[x]` resolved for the domain route in 1.3.x + a Domains route

The window is now served at **`https://browse.myserver.pl`** through the **Domains** package, which
terminates TLS with an automatically renewed Let's Encrypt certificate. Nothing has to be installed
on the phone. This required publishing the package's plain-HTTP port (`8101`, because the proxy
cannot reach a self-signed HTTPS backend) and adding the route.

Direct LAN access (`https://<nas>:8091`) still uses the image's self-signed certificate; the local CA
(`~/.ethos-ca`) is only needed there. The data-folder cert auto-detection idea from the original
draft is no longer worth building.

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

- [x] §1 — no service worker needed; the manifest icons were the blocker and are fixed in 1.4.1
- [x] §2 — served through the Domains package with a real Let's Encrypt certificate
- [ ] §3 — require a password now, and/or propose `ETHOS_ORIGIN` upstream
