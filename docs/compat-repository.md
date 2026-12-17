# Legacy epoch archives (`compat/<epoch>/`)

Old EthOS cores (e.g. 2.0.x) fetch their Package Center catalog from **this
repository**, but they only understand the manifest/index schema of their own
era. Two problems follow from that:

1. **Schema drift.** Current manifests keep moving forward — new capabilities
   (`net_admin`, `dri`, …), new `system_requires` ids, new fields. An old core's
   validator rejects anything it does not know, so the live `main` tree slowly
   becomes unusable for old cores.
2. **Mutable URLs.** Every URL in a manifest points at the mutable `main`
   branch. An old core that installs from `main` today can silently receive
   content it was never validated against tomorrow.

`scripts/compat_gen.py` derives, per legacy epoch, an **immutable archive**
that solves both:

```text
compat/<epoch>/
├── index.json          generated catalog for the old core (never hand-edit)
├── index.json.sig      detached Ed25519 signature over index.json
└── <package-id>/
    └── manifest.json   downgraded manifest, URLs pinned to an immutable tag
```

## Guarantees (enforced by `tests/test_compat.py` in CI)

- **Signed.** `index.json.sig` verifies against `repo.pub`, exactly like the
  root index. An old core rejects any tampered catalog.
- **Validated by the old core's own code.** Every generated manifest and the
  index pass `scripts/old_core_v200_validator.py` — a byte-faithful copy of
  EthOS v2.0.0's `backend/services/package_schema.py` (imports inlined). The
  generator refuses to write anything the old validator would reject.
- **Pinned, never mutable.** Every repo-based URL inside an archive points at
  an immutable tag (`compat/<epoch>-r<N>`), never at `main`. A test fails the
  build on any `/ethos-packages/main/` URL inside an archive.
- **Hash-verified against source.** The generator reads package content from an
  explicit `--source-ref` via `git show` and verifies every asset sha256
  (`compose`, `files[]`) against that tree. A stale or missing asset is a hard
  fail — a manifest that does not match its content never ships.
- **Reproducible.** `generated_at` is the source commit date; regenerating from
  the same refs is byte-identical. `python3 scripts/compat_gen.py --epoch 2.0
  --check` re-runs the whole generation and diffs against the committed archive
  (public key only, no private key needed). CI runs this check.
- **Exclusions are loud, never silent.** A package declaring a capability or
  `system_requires` the old core does not know is **excluded** from the epoch
  archive with a printed reason — the generator never lies about what a package
  needs by dropping requirements.

## Epoch profiles

One profile per legacy epoch in `EPOCH_PROFILES` (scripts/compat_gen.py):

| epoch | old core | known capabilities | known system_requires | validator |
|-------|----------|--------------------|-----------------------|-----------|
| 2.0   | EthOS 2.0.x | `compose`, `kvm` | `docker`, `samba` | `old_core_v200_validator.py` (v2.0.0, 3e43475) |

Adding an epoch = adding a profile **plus** a vendored validator module: a
byte-faithful copy of that core's `backend/services/package_schema.py` with the
`system_deps` import inlined to that release's registry. Never "improve" a
vendored validator — fidelity to the old core is the point.

## Workflow — publishing a new epoch archive

```bash
# 1. Generate (source-ref = the commit whose package content you archive)
cd ~/apps/compose/ethos-packages
python3 scripts/compat_gen.py --epoch 2.0 \
    --source-ref "$(git rev-parse HEAD)" --pin-ref compat-2.0-r1 \
    --key ~/.ethos-pack/ethos-packages/repo.key

# 2. Review the exclusion report, then commit the generated tree
git add compat scripts docs tests README.md AGENTS.md .github
git commit -m "feat(compat): legacy archives for EthOS 2.0 (#N)"

# 3. Tag the GENERATION commit — the pin-ref must exist before anyone pushes,
#    because old cores resolve it by name on raw.githubusercontent.com
git tag compat-2.0-r1

# 4. Push BOTH remotes (tags included)
git push origin main && git push github main --tags

# 5. Verify what the world actually serves
python3 scripts/compat_gen.py --epoch 2.0 --check
curl -sI https://raw.githubusercontent.com/SyncHot/ethos-packages/compat-2.0-r1/aurral/docker-compose.yml
```

Revisions: a published epoch archive is **immutable history** — the generator
refuses to overwrite `compat/<epoch>/` without `--force`. To re-cut an archive
(after fixing a manifest on `main`, say), generate from the new source-ref and
publish a new tag (`compat-2.0-r2`); old cores that already cached r1 keep
working because their URLs are pinned, and updated cores can be pointed at r2.

## How an old core consumes this

The EthOS 2.0.x core points its catalog URL at
`…/ethos-packages/main/compat/2.0/index.json`. The index itself lives on the
mutable branch, but integrity does not depend on the branch:

- the index is **signed** (Ed25519, `repo.pub` pinned in the client), and
- the signed index carries `manifest_sha256` per package, and every manifest
  carries `sha256` per asset.

So even a moved tag or tampered file fails verification client-side. The tag
pinning is defense-in-depth plus determinism: what an old core downloads is
byte-identical to what the generator validated.

## What is NOT in scope

- The archive does not backport features. A package excluded from an epoch
  stays unavailable on that core — that is correct behaviour, not a bug.
- The root `index.json` / `ethos-pack build|lint|sign|verify` pipeline is
  untouched: `compat/` has no top-level manifest and is invisible to it.
- Wheelhouse assets (`python.wheels[]`) stay on pythonhosted.org; they are
  pinned by sha256 in the manifest and are not repo content.
