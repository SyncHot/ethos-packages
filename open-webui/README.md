# Open WebUI

A self-hosted ChatGPT-style interface for your models, running on the NAS. This Package Center app
wraps the official **Open WebUI 0.14.3** container (`ghcr.io/open-webui/open-webui:v0.14.3`) and
connects it by default to the Qwen4 broker on the LAN — the same models that serve
`ai.myserver.pl` (`http://192.168.50.119:8080/v1`, no API key required on the LAN). It works with
both model families on that box:

- **Qwen4** — `qwen4-35b-a3b` (Radiance `qwen4` profile);
- **Muse-Glimmer 1.5 30B** — `muse-glimmer-1.5-30b`, loaded from
  `muse-glimmer-30b-iq4r-s-v4-df2-i8vision.rad` (Radiance `radiance-muse` profile).

The broker serves whichever mode is active on the Qwen4 box and aliases model names to the
served model, so the same Open WebUI connection works after switching between the Qwen4 and Muse
modes — no package reconfiguration is needed.

- **Package id:** `open-webui` · **Runtime:** compose · **UI:** window on `:8210`
- **Data:** package data folder mounted at `/app/backend/data` (SQLite database, users, chats,
  uploads, RAG cache and `.webui_secret_key` for session signing) — survives package updates
  and container recreates.
- **Host requirements:** Docker (installed automatically through Package Center when missing).
- **Network:** port 8210 is reachable on the LAN and protected by Open WebUI's own login. The port
  sits above EthOS's 8080–8184 dynamic remap window and avoids the ports used by other packages
  (for example `ethos-twin` on 8110 and `mail-server` on 8200).
- **License:** Open WebUI License (BSD-3-Clause style with a branding clause). The package does not
  modify or remove Open WebUI branding.

## Install settings

The install dialog (and later **Installed → Settings**) exposes:

| Setting | Environment | Default | Notes |
|---|---|---|---|
| Timezone | `TZ` | `Europe/Warsaw` | Container timezone |
| Administrator e-mail | `WEBUI_ADMIN_EMAIL` | `admin@ethos.local` | Account created on first start |
| Administrator password | `WEBUI_ADMIN_PASSWORD` | — (required) | Minimum 8 characters; set a strong password |
| OpenAI-compatible base URL(s) | `OPENAI_API_BASE_URLS` | `http://192.168.50.119:8080/v1` | `;`-separated list for multiple endpoints |
| API key(s) | `OPENAI_API_KEYS` | `sk-local` | Matching `;`-separated list; ignored by the Qwen4 LAN broker |

When both administrator values are present, Open WebUI creates the admin account during first start
and disables further self-registration. Changing the password in Package Center settings after the
first start does **not** overwrite the already-created account — change it inside Open WebUI
(**Settings → Administrator → Users** / profile menu).

If you run `docker compose up` manually without EthOS and leave `WEBUI_ADMIN_PASSWORD` empty,
Open WebUI falls back to its first-user onboarding: the first visitor on the LAN claims the
administrator account. Always set a password for a LAN-reachable instance.

## Connecting to models on Qwen4 / ai.myserver.pl

The default endpoint is the Qwen4 broker:

```text
http://192.168.50.119:8080/v1
```

From the Open WebUI window:

1. Sign in with the administrator credentials from the install dialog.
2. Open **Settings → Admin Settings → Connections** (or the model selector) and confirm the
   OpenAI-compatible connection points at the base URL above.
3. Select the model served by Qwen4:
   - `qwen4-35b-a3b` when the box runs the Qwen4 Radiance profile, or
   - `muse-glimmer-1.5-30b` (the model in
     `muse-glimmer-30b-iq4r-s-v4-df2-i8vision.rad`) when the box runs `radiance-muse`.

   The broker exposes whichever model the active mode serves; refresh the model list in Open
   WebUI if you switch modes on the Qwen4 box. Requests that name the other model are aliased by
   the broker to the currently served one, so existing chats keep working across mode switches.
4. Start a chat.

### Automatic model change detection (since v1.1.0)

Since version 1.1.0 the package includes a `model-poller` sidecar that polls the Qwen4 broker
`http://192.168.50.119:8080/v1/models` every `MODEL_REFRESH_INTERVAL` seconds (default 30 s) and
logs detected changes to the model list. The poller stores the last known state in the data folder
and can be used for monitoring or automation.

**Automatic UI refresh trigger (since v1.2.0):** The poller now attempts a best-effort refresh trigger
when a change is detected. It logs the timestamp and model count, then tries an HTTP POST to the
configured `MODEL_REFRESH_TRIGGER_URL` (default empty; can be set to an internal Open WebUI
endpoint such as `http://open-webui:8080/api/models/reload`). Open WebUI 0.14.3 does not expose a
documented API for forcing a UI refresh, so the trigger is expected to fail with a logged
`trigger unavailable` message in most installations. The attempt is non-blocking and does not
affect poller operation. When a supported endpoint becomes available, it can be configured via
the environment variable without code changes.

To use another provider (OpenAI, DeepSeek, a local OpenAI-compatible server, etc.), change the
base URL and API key in the install/settings dialog. For multiple endpoints use `;` between URLs
and matching `;` between keys, e.g. `http://192.168.50.119:8080/v1;https://api.example.com/v1`.

The package does **not** run any model on the NAS — it is a web client for models already served
by `192.168.50.119` (Qwen4 `qwen4-35b-a3b`, Muse-Glimmer `muse-glimmer-1.5-30b` from
`muse-glimmer-30b-iq4r-s-v4-df2-i8vision.rad`, or any future model exposed by the broker) or any
other compatible endpoint.

## Resource guard

The container is capped so a heavy conversation or upload cannot take the NAS down:

| Limit | Value |
|---|---|
| Memory | 2 GB (`mem_limit`) |
| CPU | 1.5 cores (`cpus`) |
| Processes | 512 (`pids_limit`) |
| Container logs | 10 MB × 3 files (`json-file`, 30 MB max) |

## Backups

Everything Open WebUI needs is in the package data folder (`/app/backend/data` inside the
container): SQLite `webui.db`, uploads, cache and the session-signing secret
`.webui_secret_key` (the compose file sets `WEBUI_SECRET_KEY_FILE` to that path so the secret is
not lost when the container is recreated). Back it up with the standard EthOS packages backup or
copy the data folder while the container is stopped. The container runs as root because the
upstream image's `start.sh` writes into `/app/backend`; the data files it creates (`webui.db`,
`.webui_secret_key`) are world-readable and EthOS' default ACL on the package data folder keeps
them accessible to the `ethos-nas` backup service.

## Updates and uninstall

Package updates keep the data folder. Uninstalling stops and removes the container; Package Center
asks separately about removing the data folder and image, so data survives a reinstall unless you
confirm cleanup.

## Limits and caveats

- Single container: Open WebUI's built-in SQLite is used; no external database is required.
- The UI is plain HTTP on port 8210. If EthOS itself is served over HTTPS, the browser may block
  the embedded page — use the window's **Open in new tab** button.
- RAG/document uploads and local embedding models are Open WebUI features; large documents and
  models increase memory use, so raise `mem_limit` in the compose file only if you need them.
- The default Qwen4 broker has no API key on the LAN; if you expose another endpoint, set its key
  in the settings and restrict network access.

## Research — language profile selector feasibility (2026-12-28)

### Plugin hooks in Open WebUI 0.14.3
Open WebUI 0.14.3 supports two Python plugin types:

- **Tools** — model-callable functions, managed in Workspace > Tools.
- **Functions** — server-side plugins managed in Settings > Functions (admin only). Detected classes:
  - `Pipe` — add a model/provider/agent to the model selector.
  - `Filter` — `inlet`/`request`/`stream`/`outlet` hooks that rewrite requests/replies.
  - `Action` — button under assistant messages.
  - `Event` — react to server events (`system.startup.completed`, user sign-up, etc.).

All hooks are `async def`. There is **no documented frontend plugin hook for injecting a custom page or component into the Settings UI** in 0.14.3. The UI is React-based and plugins are Python-only; frontend extension points are not exposed via the plugin API.

Per-user configuration is exposed through **UserValves**:
- Define `class UserValves(BaseModel)` inside a `Pipe`/`Filter`/`Action`/`Tools` class.
- Rendered as form controls under **Controls > Valves** in a chat, not in the main Settings page.
- Values are stored per user in `user.settings.functions.valves` JSON column of `webui.db`.
- Admin Valves (`class Valves`) are instance-wide and admin-only.

### Persistence per user
- `webui.db` (SQLite) holds a `user` table with a `settings` JSON column. UserValves are persisted inside this column, so per-user values survive restarts.
- LocalStorage in the browser is used for UI state only and is not synchronized across devices; it cannot be relied on for a language profile that must persist server-side.
- System prompt handling: Open WebUI stores per-chat system prompts in the `chat` table JSON. A Filter's `inlet` hook receives `__user__` dict and can read `__user__["valves"]`; it can rewrite `body["messages"]` to prepend a language-specific system prompt before the request reaches the model.

### Recommendation
- **Feasible without forking** using a self-contained Python Function plugin:
  1. Create a `Filter` plugin with `UserValves` exposing a dropdown/select for language profile (e.g., `en`, `pl`, `de`).
  2. In `inlet`, read `__user__["valves"].language_profile` and inject a predefined system prompt into the first user message or prepend to the chat.
  3. Mount the plugin via a volume at `/app/backend/plugins` (requires adding a volume to compose; image remains pinned). No custom image build needed.
- **Limitations**:
  - No native UI in Settings > Profile; selector lives under Controls > Valves per chat, not a global user preference page.
  - Hot-reload of plugins requires container restart unless the upstream supports file watch (0.14.3 does not document hot-reload).
  - Plugin must be delivered as `files[]` in the package manifest and enabled by admin.
- **Alternative / workaround**:
  - If a global per-user selector in the Settings UI is required, it is not possible in 0.14.3 without forking the frontend. The only safe path is to wait for a newer Open WebUI release that exposes frontend plugin hooks, or to document the limitation and use an env-var-based default system prompt for all users.
- **Self-contained constraint**: keep the plugin inside `ethos-packages/open-webui`, ship via `files[]`, do not modify core EthOS. The plugin can be enabled/disabled per instance without changing the pinned image `ghcr.io/open-webui/open-webui:v0.14.3`.

Sources: Open WebUI docs `reference/plugins`, `reference/plugins/arguments-and-valves`, `reference/database-schema`; CHANGELOG 0.14.3; community plugin examples for UserValves.

## Language profile selector plugin (v1.3.0)

A self-contained Open WebUI Function plugin is now shipped with this package:
- **Location**: `open-webui/plugins/lang-selector/plugin.py`
- **Type**: Filter with `UserValves` exposing a dropdown for language profile (`Polish` / `English`).
- **Persistence**: Valve value is stored per user in `webui.db` (`user.settings.functions.valves`), so selection survives restarts and is not tied to browser LocalStorage.
- **Activation**: After first install/update, restart the container once. In Open WebUI, go to **Settings > Functions**, enable the *Language profile selector* filter, and optionally set **Start enabled in new chats** under the model. The control appears under **Controls > Valves** in each chat.
- **Behavior**: On each user turn, `inlet` prepends a system prompt (`Odpowiadaj zawsze po polsku…` / `Answer always in English…`) to the conversation before it reaches the model. Changing the valve value applies immediately to new chats without container restart; the first plugin load requires a restart.
- **Limitations**: No native Settings UI dropdown (Open WebUI 0.14.3 has no frontend plugin hooks). The selector lives under Controls > Valves per chat. First activation requires container restart; subsequent value changes are hot.
- **Docs**: Plugin code is in `plugins/lang-selector/plugin.py`. The compose file mounts `./plugins:/app/backend/plugins`. Manifest version bumped to 1.3.0 and files list updated accordingly.
