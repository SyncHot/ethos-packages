# Music

Spotify-style Music desktop app (start page, search, podcasts, radio, library, settings, mini-player
and full-screen player) that shares liked tracks, playlists, history and podcast subscriptions with
the EthOS Music Android app.

- **Package id:** `ethos-music` · **Runtime:** files · **UI:** native (window)
- **API:** EthOS core `/api/music/*`; search/stream/download need the separate `Music Engine`
  package (`requires: ["ethos-music-engine"]`, installed automatically).
- **Themes:** light and dark follow the EthOS toggle; the full-screen player keeps a dark
  immersion surface by design.

Feedback goes through the global Notification Center (`ctx.notifications`) and downloads report in
the shared progress panel — there is no package-local toast or progress UI.

## Layout

Wide windows (≥ 900 px) show the navigation as a 218 px text rail with the icons and labels on
one line; narrower windows keep the phone bottom bar — the same responsive split as the `/music`
PWA. The start page opens with three clickable tiles (Polubione / Playlisty / Na NAS) and a single
scrollable row of recently played tracks.

## Library

The **Biblioteka** tab holds the liked collection, your playlists, the playlists shared with you and
`Pobrane na NAS` — the tracks downloaded to the NAS (`GET /api/music/library`), with play-all,
per-track delete and a refresh button. Playlist detail also carries **Zmień nazwę**
(`PATCH /api/music/playlists/{id}`), so a name no longer has to be fixed on the phone.

## Ordering and shortcuts

The NAS list sorts by **Najnowsze** (modified), **Tytuł** or **Wykonawca** (remembered in
`ethos.music.nasSort`); in artist mode every performer gets a header with a `▶ Wszystko` chip that
plays just that artist. The filter still applies on top of the ordering.

Window-wide keys: **/** jumps to search and focuses the field, **L** likes/unlikes the current
track, **?** opens the shortcut list. They are ignored while typing and while a dialog is open;
the player keys (Escape, Space/K, ←/→) stay with the full player.

## Continue listening

The start page opens with a **Kontynuuj słuchanie** shelf built from `ethos.music.positions`
(ten newest, finished items filtered out): each card shows the cover and `pozostało mm:ss`, and a
click resumes exactly at the stored spot. The podcast detail filters episodes with
**Wszystkie / Nieprzesłuchane / Przesłuchane**, shows `pozostało …` on an in-progress episode and
resets the filter when the podcast is reopened.

## Instant boot

The last successful `/api/music/state` is kept in `ethos.music.stateCache` (`{v, at, state}`) and
painted immediately, then replaced by the network answer — a stale-while-revalidate cache. It is
skipped for libraries whose payload exceeds 1,5 MB (quota safety), dropped after seven days or on a
schema change, and never used to fake an empty library. When the refresh fails but a copy exists the
window keeps working and says “Pokazuję ostatnią kopię biblioteki”; the retry card only appears when
there is neither a cache nor a connection.

## Resume and badges

Playback positions live in `ethos.music.positions` (`id|title` → seconds, 300 newest kept). A
position is written every five seconds and on pause / tab hide, and dropped when the track plays
to the end; a track restarts only after 15 s at either end. Starting an episode with a stored spot
seeks there and says so (“Wznawiam … od 12:34”), the row menu offers **Zacznij od początku**, and
finished episodes carry a **przesłuchane** badge in the podcast detail (the finished flag lives in `ethos.music.finished`, capped at 500, because the save path drops the position of a played-through track).

Toggling a radio favourite patches that button and the “Ulubione” list in place — the
station list node is never rebuilt.

## Safety and volume

Anything that throws data away asks first through the core dialog (`ctx.modal.confirm`):
deleting a playlist, deleting a downloaded file from the NAS and clearing the queue.
Older cores fall back to `window.confirm`, so a delete is never silent.

The player carries a volume slider and a mute toggle (persisted in
`ethos.music.volume` / `ethos.music.muted`); the mini player repeats the mute control and
adds a heart for the current track. The OS media panel gets
`navigator.mediaSession.setPositionState`, so the system scrubber tracks the song.

## Playback

The full-screen player has a **speed chip** (0,75 / 1 / 1,25 / 1,5 / 2×). Podcasts keep their own
speed (`ethos.music.podcastRate`, keyed by the subscription id stamped on each episode), so an
episode at 1,5× stays at 1,5× across the podcast while a regular track keeps the global rate.
The **timer** button opens a sheet: 15/30/45/60/90 minutes, “koniec utworu” (stops at the end of
the current track) or “po N utworach”. The mini player's bottom strip scrubs — dragging there seeks
instead of opening the player. History only records a track once it has played for five seconds.

## Editing

The queue panel (full player → queue icon) edits the playing list: each row moves up or
down and can be removed, and **Wyczyść** keeps the track that is playing. Playlist detail
reorders with the same ↑/↓ buttons; the new order is written with a debounced
`PATCH /api/music/playlists/{id}/order` and rolled back if the NAS refuses it. The same
page imports an M3U file (`POST …/import-m3u`, counts in the toast) and exports the
playlist as a ZIP through the tokenised `…/export/zip` URL.

## Ordering

Playlist tracks and queue rows carry a `⠿` drag handle (visible on hover/focus, always on touch):
the row follows the pointer, the drop position comes from the midpoints of the other rows, and the
new order is committed once (playlist → the debounced `PATCH …/order`, queue →
`Engine.reorderQueue`). Near the top/bottom edge of the scroller the list auto-scrolls (6–18 px per
frame), a green line marks the drop position, and a playlist reorder leaves a **Cofnij kolejność**
chip for ten seconds. On touch, pressing the row body for 300 ms starts the same drag — the handle
is only needed with a mouse. **Alt+↑ / Alt+↓** on a focused row does the same from the keyboard and
**Escape** cancels an active drag. The ↑/↓ buttons stay as the discoverable fallback.

## Library size

Settings carries **Zmniejsz bibliotekę NAS**: pick a threshold (>4 / >8 / >20 MB) and a
bitrate (96 / 64 kbps), and the NAS re-encodes every heavier file in place — the original is
replaced only after ffmpeg succeeded *and* the result is smaller, and the `meta.json` sidecar
keeps the title/artist with `optimized_bitrate` recorded. Progress comes from
`GET /api/music/library/optimize`; the card reports how much space went away. The same action
exists in the `/music` PWA (NAS tab → „Zmniejsz pliki”).

## Favourites and sorting

Every track row carries a heart (hover/focus on desktop, always visible on touch) that toggles the
like in place — `aria-pressed`, colour and the mini player stay in sync, and it shares the single
`/api/music/liked` path with the ⋮ menu and the `L` key.

A single `store.on('likes')` event repaints every mounted heart (row, card, mini bar) and the
home **Polubione** tile from the store, so two views of the same track can never disagree — a like
from the mini player instantly colours the matching row. Track cards (resume, history) carry their
own heart.

Search has a **♥ Tylko polubione** chip that narrows the track and library sections to the liked set
client-side; the NAS list (`em-nas-liked`) and the podcast episode list (`em-ep-liked`) have the
same chip. The liked collection sorts by **Ostatnio dodane / Tytuł / Wykonawca**
(`ethos.music.likedSort`) and the playlist grid by **Nazwa / Najnowsze**
(`ethos.music.playlistSort`); both remember the choice and only re-paint the affected list.

## Gestures

Beyond the row swipes described below:

- **tabs** — a horizontal swipe on the content background moves to the next/previous tab (the
  content follows the finger); it is ignored inside rows, cards, the shelf, chips and form fields,
  so those keep their own horizontal behaviour;
- **player** — swipe the artwork sideways to skip (the art follows, 60 px commit) and swipe it down
  to close the sheet;
- **mini bar** — swipe sideways to skip, up to open the player;
- **cards** — a resume/history card swipes right to like, left for `Polub / Do kolejki`; a playlist
  card swipes left for `Otwórz / Na NAS`.



Every list row sits in a swipe shell (`.em-swipe`, `touch-action: pan-y`):

- **swipe right** (≥ 56 px) likes/unlikes the row — it never counts as a tap, so a swipe cannot
  start playback (the following click is swallowed for 300 ms);
- **swipe left** reveals up to three actions (Polub / Do kolejki / Usuń z playlisty, z NAS,
  z kolejki, Przesłuchane — the third depends on the list) at 56 px each; a long left swipe
  (≥ 150 px) fires the first one directly;
- **long press** (500 ms, touch/pen only) opens the row's ⋮ menu;
- **swipe up** on the mini player (≥ 40 px) opens the player, **swipe down** (≥ 60 px) closes it,
  with the sheet following the finger; the seek strip, transport buttons, ranges and the queue
  panel are excluded so they keep their own drags.

`Escape` and a press anywhere else close an open strip.

## Accessibility

The full player is a real `role="dialog"` (`aria-modal`, `aria-label="Odtwarzacz"`): opening it moves
focus to the collapse button, Tab wraps inside it, and closing returns focus to the mini bar. The
queue panel is a second dialog and **Escape closes it before the player**. A visually hidden
`aria-live="polite"` region announces `Odtwarzam: <tytuł> — <wykonawca>` on every track change and
the play/pause state (throttled to 500 ms). `M` mutes from anywhere in the window.

## Keyboard and dialogs

The full-screen player takes the desktop keys: **Escape** closes it, **Space**/**K**
play or pause, **←**/**→** skip a track. Every dialog closes on **Escape** (and on a
backdrop click) and hands focus back to the button that opened it; `role="dialog"` +
`aria-label` keep them readable for assistive tech.

Settings uses the shared EthOS folder picker (`ctx.pickFolder`) for the download
directory when the core provides it, with the typed path as the fallback. If the
library cannot be loaded the start page says so and offers **Spróbuj ponownie**
instead of showing an empty collection.

## Performance

A large library stays responsive because:

- list rows are appended in chunks of 120 as the scroll reaches the sentinel (`chunkedList`),
- long lists use `content-visibility: auto`, so off-screen rows are not laid out,
- artwork is `loading="lazy" decoding="async"`,
- `store.isLiked()` is a `Set` lookup instead of a linear scan per row,
- radio/podcast filters are debounced and memoise the folded haystack per item,
- the persisted playback session keeps a 120-track window instead of the whole queue,
- the full player rebuilds **once** per track change and removes the listeners it attaches
  (the previous version rebuilt twice and leaked a `window` listener each time).

Measured with the harness described below: opening a 2 000-track collection went from ~540 ms to
~70 ms, and 10 track changes in the full player from 20 rebuilds + 20 leaked listeners to 10 + 0.

## Development

`frontend/app.js` exports `render(container, ctx)`. Bump `version`, prepend `changelog`, then
rebuild/sign with `ethos-pack`.

The window can be driven headless without a NAS: `tests/qa_package_music.py` in the EthOS core
checkout serves this module with a mocked `/api/music/*` and asserts the rendering,
scroll-chunking, listener and NAS-library behaviour:

```bash
cd ~/apps/compose/ethos-nas && .venv/bin/python tests/qa_package_music.py
```
