# Publishing the catalog (releasing)

The Package Center catalog is **`index.json` + `index.json.sig`** at this repo's
root, served to clients from
`https://raw.githubusercontent.com/SyncHot/ethos-packages/main/`. There are no
per-package tags or release objects — **the signed index is the release**. Clients
render cards from index entries (they never fetch manifests for listing) and offer
an update only when the catalog version is **strictly newer** than the installed one.

## Runbook

One package per commit: `feat(<package-id>): …` / `fix(<package-id>): …`.

Example for a double bump (two packages changed separately): commit each
package individually, e.g.:

```bash
git commit -m "feat(ethos-music): bump 1.2.3 → 1.2.4 (#123)"
git commit -m "fix(ethos-video): bump 2.0.1 → 2.0.2 (#124)"
```

Do not combine two package changes into a single commit.

1. **Change + bump.** Edit the package (manifest, compose, files). Bump
   `version` and prepend a `changelog` entry in `manifest.json` — hard rule:
   without a bump Package Center never offers the update, and installed rows keep
   the old manifest (including the old icon).
2. **Rebuild, sign, verify** — `ethos-pack` lives in the core repo
   (`~/apps/compose/ethos-nas/scripts/ethos-pack`), run from its checkout:

   ```bash
   cd ~/apps/compose/ethos-nas
   .venv/bin/python scripts/ethos-pack build  --repo ~/apps/compose/ethos-packages \
     --base-url https://raw.githubusercontent.com/SyncHot/ethos-packages/main
   .venv/bin/python scripts/ethos-pack readme --repo ~/apps/compose/ethos-packages
   .venv/bin/python scripts/ethos-pack lint   --repo ~/apps/compose/ethos-packages
   .venv/bin/python scripts/ethos-pack sign   --repo ~/apps/compose/ethos-packages \
     --key ~/.ethos-pack/ethos-packages/repo.key
   .venv/bin/python scripts/ethos-pack verify --repo ~/apps/compose/ethos-packages \
     --pub ~/apps/compose/ethos-packages/repo.pub
   ```

3. **Commit what the build wrote.** `build` rewrites every `manifest.json` with
   the normalized form (recomputed `files[].sha256`, added `runtime`/`capabilities`,
   stripped helper keys) and hashes *those bytes* into `index.json:manifest_sha256`.
   A hand-edited manifest that never went through the build makes Package Center
   fail with **“Manifest checksum does not match the signed index”**. `readme`
   keeps the catalog table in `README.md` in sync (between the `catalog:start/end`
   markers) — lint fails on a missing row or an older version.
4. **Commit + push both remotes.** Manifests + `index.json` + `index.json.sig`
   (+ `README.md`) together; then `git push forgejo main && git push github main`.
   Clients resolve against GitHub raw — a Forgejo-only push leaves installed
   clients stale.
   Note on remote names: the Forgejo remote is also configured locally as `origin`
   (see `git remote -v`). CI scripts and `docs/compat-repository.md` use `origin`
   for the same Forgejo endpoint; `github` is the GitHub mirror. Use the names
   above consistently in documentation and automation.
5. **CI gate.** `.github/workflows/validate.yml` runs every package suite plus
   `.github/scripts/validate_repo.py` (trusted-source allowlist + signature check)
   on every push to main. Keep it green.

## Client-visible effects

- **Catalog refresh:** Package Center re-reads `index.json`; new packages appear
  in Available. Installation is gated by `min_ethos_version` — an older core
  refuses with `409 Requires EthOS X or newer (running Y)`.
- **Updates:** offered only for strictly newer versions; there is no automatic
  downgrade and no per-package channel.
- **Browser packages** (`browser` field in the manifest/index entry): rendered on
  the Package Center **“Browser apps”** tab with a Download button instead of
  Install (core ≥ 2.80.0, ethos-nas #605). Older cores show them as regular cards
  and refuse the install via `min_ethos_version`.
- **Key rotation:** update `pubkey` in `trusted_sources.json` in the same commit
  as `repo.pub`; guard: `tests/test_trusted_sources.py`. The signing key is the
  same offline Ed25519 key that signs EthOS core releases
  (`~/.ethos-pack/ethos-packages/repo.key`) — never committed.

## FAQ

- **“I clicked Update and nothing was offered.”** In order of likelihood:
  (a) the change had **no version bump** — by design, Package Center only offers
  strictly newer versions; (b) `index.json` was not rebuilt/re-signed after the
  edit (an unsigned or stale index is rejected); (c) client cache — refresh the
  catalog / reopen Package Center. Observed by the owner on 2026-12-28 (#442).
- **“A new package is invisible on my NAS.”** Two gates: `min_ethos_version`
  (install-time 409) and the **core frontend age** — e.g. the Browser apps tab
  needs core 2.80.0; on older cores a browser package shows as a regular card
  whose install is refused.
- **“Manifest checksum does not match the signed index.”** A hand-edited manifest
  that never went through `ethos-pack build`; rebuild and commit the build's bytes.

## Automation — `ethos-pack auto` (#906)

Owner decision 2026-12-28: catalog publishing runs by itself (“niech sam to
robi”). The ritual lives in one command, run on the host (the signing key stays
offline — CI never signs):

```bash
cd ~/apps/compose/ethos-nas
.venv/bin/python scripts/ethos-pack auto --repo ~/ethos-packages --ticket 568
```

`auto` runs `build → readme → lint → sign → verify`, then commits the catalog
(`chore(catalog): rebuild index and README for ticket #N`) and pushes `main` to
**both** remotes (`origin` + the GitHub mirror the clients read through
`raw.githubusercontent.com`). It refuses a dirty tracked tree, a branch other
than `main`, `HEAD != origin/main` and a missing signing key; `--dry-run` prints
the plan, `--no-push` commits locally only. When nothing changed it does not
churn `generated_at` — it prints `catalog unchanged — nothing to publish`.
Changing package files without a version bump warns loudly (Package Center would
never offer the update). Version bumps stay manual: a human decides what is
user-visible.

The Forgejo orchestrator retries `ethos-pack auto` after every merged package
ticket and on each sweep cycle (`sweep_auto_release`), so a catalog commit lands
even if the first run raced the CI. The `publish` job in
`.forgejo/workflows/validate.yml` is an idempotent fallback: it mirrors the
validated commit to GitHub only when GitHub main does not already contain it.

## Related

- `AGENTS.md` — hard rules (build/sign commands, trusted sources, compat archives)
- `docs/compat-repository.md` — legacy epoch archives (`compat/<epoch>/`)
- `docs/rollback.md` — rolling back a broken package release
