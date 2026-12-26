## Raport audytu #323 — Testy, CI, dokumentacja i katalog

### Podsumowanie
Audyt przeprowadzono read-only na bieżącym drzewie `marcin/ethos-packages`. Wszystkie testy repo przechodzą (`384 tests OK`), walidacja podpisu i indeksu działa, README katalogu jest zgodny z `index.json`, a `AGENTS.md` zawiera aktualny przepis build/lint/sign/verify.

### Dowody (file:line)
| Severity | Obszar | Plik:linia | Dowód / repro | Wpływ | Rekomendacja | Effort |
|---|---|---|---|---|---|---|
| P0 | Walidacja manifestu | `.github/scripts/validate_repo.py:26` | `REQUIRED = ("id","name","version",...)` sprawdzane dla każdego pakietu | Brak niekompletnych manifestów w katalogu | OK | — |
| P0 | Podpis indeksu | `.github/scripts/validate_repo.py:177-187` | `check_readme` failuje przy brak/starej wersji w README | Katalog pozostaje spójny | OK | — |
| P1 | Test kompletności files[] | `tests/test_vmm_manifest_files.py:31` | Tylko VMM ma test kompletności plików; brak uniwersalnego testu | Ryzyko niekompletnego instalatora dla innych pakietów | Stworzyć generyczny test files[] per pakiet | S |
| P1 | Unikalność portów | `.github/scripts/validate_repo.py:128-150` | `check_policy` weryfikuje obecność portu, nie kolizje między pakietami | Potencjalny konflikt portów w runtime | Dodać test unikalności portów (obecnie w ethos-nas) | M |
| P2 | CI README links | `.github/workflows/validate.yml:1-30` | Brak kroku weryfikującego działanie linków w README | Użytkownik może trafić na martwe linki | Dodać smoke check linków w CI | S |
| P2 | Dokumentacja pakietu | `AGENTS.md:64-78` | Przepis dodania/aktualizacji pakietu obecny | OK | Utrzymać aktualność przy zmianach workflow | — |
| P3 | CVE / licencje | brak pliku | Brak skanera CVE/licencji w CI | Ryzyko podatności w wheels/obrazach | Rozważyć integrację skanera w przyszłości | L |

### Inwentarz istniejących funkcji
- Podpisany katalog: `index.json`, `index.json.sig`, `repo.pub` — weryfikacja w `validate_repo.py`
- CI: `.github/workflows/validate.yml` uruchamia testy pakietów, repo-testy, walidację podpisu i ES-module check
- Testy repo: `tests/test_trusted_sources.py`, `tests/test_compat.py`, `tests/test_vmm_manifest_files.py`
- README generowany przez `ethos-pack readme`, walidowany w `validate_repo.check_readme`
- `AGENTS.md` zawiera przepis build/lint/sign/verify, wymagania ikon, motywy light/dark, shell UI

### Braki / Do poprawy / Do dodania / Do usunięcia / Bugi / Duplikaty
**Braki**
- Brak uniwersalnego testu kompletności `files[]` dla wszystkich pakietów (obecnie tylko VMM)
- Brak testu unikalności portów w repo (przeniesiony do ethos-nas)

**Do poprawy**
- `validate_repo.check_readme` wykrywa brak/stare wiersze, ale nie weryfikuje działania linków
- Dokumentacja pakietu aktualna; utrzymać synchronizację przy zmianach workflow

**Do dodania**
- Generyczny test kompletności `files[]` per pakiet
- Opcjonalny smoke check linków README w CI

**Do usunięcia**
- Brak martwego kodu wykrytego w tym zakresie

**Bugi i ryzyka**
- Brak krytycznych bugów; wszystkie testy repo przechodzą (`Ran 384 tests in 15.547s OK`)
- Potencjalne ryzyko kolizji portów — monitorowane w ethos-nas

### Wnioski
- Checklist audytu pokryta: manifest schema, CI, README, dokumentacja, brak zależności od sekretów/sieci
- Testy nie zależą od sekretów/sieci zewnętrznej — uruchomienie lokalnie zakończyło się sukcesem
- Brak zmian na produkcji; wszystkie sprawdzenia read-only

**Status:** audyt zakończony, brak blokad do zamknięcia. Follow-up tickety można utworzyć dla rekomendacji P1/P2 przy kolejnym planowaniu.