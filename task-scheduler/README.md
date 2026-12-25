# Task Scheduler

Browse and manage the EthOS scheduled cron jobs: schedule with a human description, next run, last
result, run-now, and per-job execution history with output. A **files-only** package — a native UI
over the core `/api/cron` admin API; no container, and the privilege stays in EthOS.

- **Package id:** `task-scheduler` · **Runtime:** files (native) · **UI:** native window
- **EthOS authentication:** yes — the UI runs inside an EthOS window and calls the core API with
  your JWT; there is no separate login and no published port.

## Ports

None. The package publishes no port and runs no container — everything goes through the EthOS core
API on the NAS itself, so there is nothing to expose on the LAN.

## Data

The package owns **no data of its own**: the cron jobs, their schedules and the execution history
are stored by the EthOS core (visible in the job list and run history). Uninstalling the package
never touches the scheduled jobs.

## Health

Not applicable — there is no container or service to health-check. The UI is a static module
(`frontend/app.js`) loaded into an EthOS window; if the core `/api/cron` endpoints answer, the
package works.

## Update / rollback

Update through **Package Center** like any other package. There is no automatic downgrade path
yet; a rollback runbook is planned in ethos-packages#211 (until then, recovery means checking out
the previous `task-scheduler/` directory from git and re-signing the repo index by the key holder).

## Known limitations

- Read/write access to the job list follows the EthOS core's admin rules for `/api/cron` — a
  non-admin account sees what the core API allows.
- Legacy layout: `task-scheduler` is one of the documented frozen-exception package ids (no rename
  without core alias support).
