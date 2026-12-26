# AUDIT: EthOS Backup Manager (Package) — 2026-12-26

Ticket: ethos-packages#8 · Pakiet: `backup-manager` **1.2.2** (ticket wskazywał 1.0.3 — nieaktualne;
od tamtej wersji shipped: 1.0.4 mobile polish #171, 1.0.5 container queries #170, 1.0.6 sortable
headers #195, 1.0.7 pre-update points #244, 1.0.8 replication panel #243, 1.1.0 SSH replication
#241, 1.2.0 snapshot browser #242, 1.2.1 schedule toggle #240, 1.2.2 rclone system_requires).

Runtime: natywny (`ui.mode: native`, port 8109, runtime venv, bez zależności third-party).
`frontend/app.js` ~2000 linii, `server/main.py` ~1050 linii, 4 pliki testów w `backup-manager/tests/`.

## Metodologia

1. **Live walkthrough na QA VM** (Playwright/Chromium z hosta na `http://192.168.50.119:18190`,
   konto admin): install → open → creation realnego harmonogramu folderowego → run backup
   (status=success) → snapshot browser → 6 widoków × light/dark → iniekcja 503 (karta błędu +
   retry recovery) → maximize/close → cleanup → uninstall. Skrypt:
   `docs/audits/assets/backup-manager-2026-12-26/walkthrough.py`, fakty: `facts.json`.
   **Wynik: 15/15 kroków PASS, 0 pageerrors.**
2. **Sonda stylów** (`style-probe.py` → `style-probe.json`): metryki shell package-ui mierzone
   computed styles w obu motywach.
3. **Code review**: `frontend/app.js` (rendering, esc/XSS, kontrakty ctx), `server/main.py`
   (walidatory, endpointy), `manifest.json` + `index.json` (integrity).

## Wynik walkthrough (facts.json)

| Krok | Wynik | Detale |
|---|---|---|
| login / package-center-card / install-job | PASS | install ~4 s (katalog → job → zainstalowany) |
| open-window | PASS | pill = `Ready` |
| create-schedule | PASS | id=3527c07a, formularz 3-sekcyjny działa |
| run-backup | PASS | status=`success` (rsync hardlink snapshot w /mnt) |
| snapshot-browser | PASS | 1 generacja, 3 wpisy w drzewie, paginacja |
| views-light / views-dark | PASS | 6 widoków × 2 motywy; dark bg `rgb(8,17,29)` |
| error-card | PASS | 503 na boot → karta „Cannot load Backup Manager" + pill `Offline` + Retry |
| error-retry-recovery | PASS | retry po zdjęciu iniekcji → pill wraca do `Ready` |
| window-maximize / window-close | PASS | maximize/restore/close bez błędów |
| cleanup-schedule / uninstall | PASS | DELETE 200; uninstall przez modal Package Center |

Console errors: 5 — wszystkie oczekiwane (401 przed loginem = polling desktopu; 503 ×4 = celowa
iniekcja audytowa). **0 pageerrors.**

## Spójność komponentów i stylów (style-probe.json)

Wszystkie wartości kontraktu `package-ui` zgodne w **obu motywach**:

| Metryka | Light | Dark | Kontrakt |
|---|---|---|---|
| rail width | 218px | 218px | 218px ✓ |
| nav font / padding / radius | 12px/600 · 9px 11px · 9px | j.w. | ✓ |
| panel padding / radius | 17px 18px · 15px | j.w. | ✓ |
| pill radius | 999px | 999px | ✓ |
| root bg / color-scheme | `#eef2f7` / light | `#08111d` / dark | tokeny `--bm-*` ✓ |
| focus ring | 2px solid `rgb(37,99,235)` | 2px solid `rgb(56,189,248)` | typed ring #189 ✓ |

Pakiet jest **referencyjną implementacją** shell package-ui (skill `package-ui` wskazuje
`backup-manager/frontend/app.js` jako newest reference) — brak dryfu tokenów, brak hardcode'owanych
kolorów poza blokiem tokenów, `:root.dark` override + `color-scheme` w obu paletach.

## Integrity

- `sha256(backup-manager/manifest.json)` == `index.json → manifest_sha256`
  (`3b1a4e46…2630`) ✓, wersje 1.2.2 == 1.2.2 ✓.
- Pliki z manifestu (`server/main.py`, `frontend/app.js`, `icon.svg`) — sha256 w manifestzie
  zgodne ze stanem repo ✓.

## Findings

### F-01 · Low · Overview: CTA „Create your first backup" widoczne także przy istniejących backupach → ticket #299 (task)

Panel „How it works" renderuje się zawsze i jego primary button brzmi „Create your first backup",
nawet gdy istnieją już destynacje/harmonogramy; dubluje „+ New backup" z toolbara Destinations
(ten sam `data-action="new-schedule"`). Czysto kosmetyczne — funkcjonalnie button działa.
Reprodukcja i AC w #299.

**To jedyny finding realny.** Pozostałe pozycje audytu nie wykazały problemów:

## Non-findings (przebadane, bez problemu)

- **Przepływy:** install → open → główne akcje → uninstall przechodzi happy path i edge
  (restart polityki = toggle #240 zachowuje stan; brakujące zasoby = `system_requires: rclone`
  deklarowany od 1.2.2, instalowany automatycznie; błędny manifest obsługuje Package Center).
- **Stany ładowania/błędów:** progress przez `ctx.progress.startTask` (linia ~829), karta błędu
  z Retry na boot failure (zweryfikowane live iniekcją 503 + recovery), empty-state we wszystkich
  widokach (`.bm-empty`: destinations, schedules, generations, activity, alerts, pre-update points).
  Runtime'owe błędy akcji → toast przez `notify()` (spójny, jeden wzorzec; kod udokumentowany).
- **Obsługa okien:** open/close/resize/maximize PASS; focus ring typed (#189); powiadomienia
  wyłącznie przez `ctx.notifications.emit` (alerty replikacji, dedup per dzień) — brak drugiego
  kanału toastów; dialogi wyłącznie `ctx.modal.confirm` (rollback, delete) — brak custom overlay.
- **XSS:** 79 użyć `esc()`; wszystkie interpolacje do innerHTML escapowane (alert history,
  tabele, formularze); round-trip dataset → API przez `encodeURIComponent`. Brak nie-esc'owanych
  ścieżek z danymi użytkownika.
- **Sortowanie (#195):** wszystkie 4 tabele danych (`targets`, `schedules`, `generations`,
  `history`) mają sortowalne nagłówki `.bm-sort` z `aria-sort`; małe listy systemowe
  (recent activity ≤5, remotes) celowo niesortowane — udokumentowane w changelogu 1.0.6.
- **Responsywność (#170/#171):** `@container bm-window` na elemencie mount + `@media
  (max-height: 500px)` na landscape; safe-area insets; touch targety ≥32/44 px — pakiet jest
  referencją dla obu ticketów.
- **Konsola:** 401 przed loginem to polling desktopu (poza pakietem); 404 za `preupdate-points`
  / proxy replikacji na starszym rdzeniu lub przy stopped service są łapane graceful'nie
  (udokumentowane w kodzie: „Older cores without the pre-update API keep the panel empty").

## Artefakty

- `docs/audits/assets/backup-manager-2026-12-26/` — 21 screenshotów (widoki × light/dark,
  formularz, snapshot browser, karta błędu, retry recovery, maximize, uninstall),
  `facts.json`, `style-probe.json`, `walkthrough.py`, `style-probe.py`.

## Podsumowanie

Pakiet dojrzały i zgodny z kontraktem package-ui (jest jego referencją). Jedyny finding
(F-01, Low) trafił do #299. Audyt zamyka #8.
