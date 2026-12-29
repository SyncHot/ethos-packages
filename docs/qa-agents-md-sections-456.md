# QA Evidence for Issue #456 — AGENTS.md sections CI guard (#439)

## Guard execution

- `python3 -m unittest tests.test_agents_md_sections -v` → 3 tests OK
  - test_agents_md_exists: ok
  - test_no_duplicate_required_heading: ok
  - test_required_sections_present: ok

## Failure simulation

### Removal of mandatory section
Simulated removal of `## Host dependencies (mandatory)`. Normalised heading search no longer finds the needle.
Missing: `Host dependencies (mandatory)`
Error message: `AGENTS.md is missing mandatory section(s): Host dependencies (mandatory)`

### Rename of mandatory section
Changed `## Logging (mandatory)` → `## Logging`. Normalised needle `logging (mandatory)` not found.
Missing: `Logging (mandatory)`

## Formatting noise tolerance
Normalization lowercases, strips leading `#`, collapses whitespace.
Variants tested:
- `## Ticket workflow & QA (mandatory)` → passes
- `##   Ticket   workflow   &   QA   (mandatory)` → passes
- `## TICKET WORKFLOW & QA (MANDATORY)` → passes
- `## Ticket workflow & QA (mandatory) — note` → passes

Noise does not break the guard.

## CI regression
Full suite:
`python3.12 -m unittest discover -s tests`
Ran 387 tests in ~15.7s
OK (skipped=6)

No regressions introduced by guard.

## Acceptance criteria status
- [x] Guard passes on current AGENTS.md (3/3)
- [x] Guard fails on removal of section (message verified)
- [x] Guard fails on rename of section (message verified)
- [x] Formatting noise tolerated
- [x] Regression suite green (387 OK)

Polish items noted but not implemented in this QA:
- Consider extending guard to `Dependency lifecycle` / `Package id naming policy` — deferred, owner decision.
- Static pin `test_manifest_version_bumped_with_changelog` tuple-comparison review — deferred.

Feature-plan for docs guard sweep / lint integration to be tracked separately.

Evidence recorded 2026-12-29.