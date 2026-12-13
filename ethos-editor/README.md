# Code Editor

A VS Code-style workbench in an EthOS window: single files or whole folders, tabs and breadcrumbs,
find/replace, Source Control with inline git gutters, split terminals, Problems/Output panels, a
Markdown preview and an **AI chat dock** in the VS Code Chat layout.

- **Package id:** `ethos-editor` · **Runtime:** venv (stdlib only) · **UI:** native (window)
- **Ports:** loopback service `8107` (`/health`), reached through
  `/api/packages/ethos-editor/proxy/*`; file and terminal work stays in the EthOS core
  (`/api/editor/*`, `/api/terminal`).
- **Themes:** light (VS Code Light+) and dark (Dark+) follow the EthOS appearance toggle, including
  the CodeMirror tokens, the terminal palette and the chat dock.

The window title/taskbar label belong to EthOS (`manifest.name`); unsaved changes are shown in the
editor status bar.

## AI chat

The right-hand dock (activity-bar chat icon or `Ctrl+Alt+I`) talks directly to a model endpoint —
nothing is relayed through EthOS and no key leaves the machine except to the provider you configure.

- **Providers:** OpenAI, Anthropic, Gemini, Ollama, DeepSeek, Mistral are seeded, plus a
  `qwen4` entry pointing at the EthOS LLM broker on the LAN (`http://192.168.50.119:8080/v1`).
  Any other OpenAI-compatible endpoint can be added in the ⚙ panel (id, base URL, API key, models).
- **Models:** discovered from the provider (`/v1/models`, `/v1/messages` contract, Gemini
  `models?key=`, Ollama `/api/tags`) and cached; the ⚙ panel can force a refresh.
- **Context:** the ⚡ *auto* toggle (on by default) sends the project on every message — root path,
  a two-level file tree (128 entries, `.git`/`node_modules`/`venv` skipped), the open tabs and the
  active file (head 12 000 characters) — so the model sees what you are looking at without attaching
  anything. `@file` still attaches the whole active buffer (20 000 characters) and `@selection` the
  current selection; both are appended as fenced blocks next to the automatic context.
- **Answers stream** token by token (SSE through the EthOS package proxy), render markdown inline,
  and every fenced code block gets **Copy** and **Insert at cursor**.

### Ask mode vs. agent mode

The chat is a *completion*: it reads, it explains, it writes code into the answer — it never touches
files or runs commands. Editing a project on its own needs an agent loop (tools, approvals, context
compaction), and that is exactly what `pi` already does on the EthOS host.

- **⚡pi** in the chat header hands the draft (or the last question) to `pi` opened in a terminal
  pane of the current project: the pane starts in the project folder and runs
  `pi '<your prompt>'`, so the agent starts from the same question you just asked the model and
  works with the project's own files, permissions and your whole `pi` toolset.
- Empty composer → plain `pi`, nothing typed in.
- Nothing is shared behind your back: the chat never runs commands, and the hand-off is one click you
  always make yourself.
- **History:** every conversation is stored in `assistant.json` (mode `0600`) next to the package
  data directory; the history button reloads one into the dock.
- **Keys** are never returned by the API — the settings form only shows whether one is stored
  (`has_key`, `key_hint`). Blanking the field keeps the stored key; *Delete provider* removes it.

Endpoints (`server/main.py`, stdlib `http.server`, loopback only):

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | readiness probe (`{"ok": true, "version": …}`) |
| GET | `/providers` · POST `/providers` | list masked providers · create/update one |
| DELETE | `/providers/<id>` | remove a provider |
| GET | `/models?provider=&refresh=1` | discover or return cached models |
| POST | `/chat` | SSE stream of `{"delta": …}` frames, then `{"done": true, "usage": …}` |
| GET | `/conversations` · `/conversations/<id>` | history list · one conversation |
| DELETE | `/conversations/<id>` | forget a conversation |
| GET/PUT | `/settings` | system prompt and defaults |

## Development

`frontend/app.js` exports `render(container, ctx)`. The workbench stylesheet ships inside that file
(`_EDITOR_CSS` + `_CHAT_CSS`) and is injected once on render, so the package no longer depends on
core CSS. Tests are stdlib-only:

```bash
python3 -m unittest discover -s ethos-editor/tests -v
```

Bump `version`, prepend `changelog`, then rebuild/sign with `scripts/ethos-pack build|sign|verify`
from the EthOS repo (`~/apps/compose/ethos-nas/scripts/ethos-pack`).
