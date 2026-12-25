# Rollback runbook — wycofanie zepsutego wydania pakietu

> **Ścieżka A jest zautomatyzowana od 2026-12-25** (`ethos-pack rollback`,
> ethos-packages#224): komenda odtwarza treść dobrego sha, robi bump wersji
> (fix-forward), prependuje wpis changeloga i przebudowuje/podpisuje indeks —
> pełna procedura ręczna poniżej zostaje dla dróg B i archeologii gita.
> **Brak automatycznego downgrade w Package Center** — update tylko przy Katalog (`index.json`) niesie tylko bieżącą
> wersję (`version` + `manifest_sha256`) bez historii, jedyny immuatable tag w
> repo to `compat-2.0-r1` (archiwa dla starych rdzeni), a wszystkie URL-e
> manifestów resolving do gałęzi `main`. Wycofanie wydania oznacza więc:
> archeologię gita, ponowny build i **ponowny podpis indeksu przez posiadacza
> klucza** (`~/.ethos-pack/ethos-packages/repo.key`).

Kiedy użyć: wydanie pakietu (`<package-id>` w wersji `X.Y.Z`) zepsuło się u
użytkowników — container nie startuje, UI pokazuje błąd, instalacja zawodzi —
i trzeba przywrócić poprzednią, działającą treść.

## 0. Zanim zaczniesz — twarde fakty

- **Package Center oferuje tylko wersje ściśle nowsze.** Core porównuje wersje
  przez `version_gt(new, old)` (`ethos-nas/backend/services/package_installer.py`)
  i emituje zdarzenie update tylko gdy katalogowa wersja jest wyższa od
  zainstalowanej. **Klient, który ma zepsutą wersję `X.Y.Z`, nigdy nie dostanie
  propozycji wersji niższej** — nawet jeśli katalog zostanie cofnięty.
- `index.json` / `index.json.sig` nigdy nie są edytowane ręcznie — generuje je
  `ethos-pack build` i podpisuje `ethos-pack sign`.
- Manifesty commituje się takie, jakie zapisał build (normalizacja + przeliczone
  `files[].sha256`); ręcznie edytowany manifest kończy się „Manifest checksum
  does not match the signed index".
- Push idzie na **oba remote** (`forgejo` → git.myserver.pl oraz `github`), bo
  kliety pobierają manifesty z `raw.githubusercontent.com`.

## 1. Zidentyfikuj złe i dobre wydanie

```bash
cd ~/apps/compose/ethos-packages
git fetch --all --tags

# historia wydań danego pakietu (commits dotykające manifestu)
git log --oneline -- <package-id>/manifest.json | head -20

# wersja zepsuta vs ostatnia znana dobra — z changelogów manifestów
git show <bad-sha>:<package-id>/manifest.json | python3 -c \
  'import json,sys; m=json.load(sys.stdin); print(m["version"]); print("\n".join(m.get("changelog",[])[:5]))'
git show <good-sha>:<package-id>/manifest.json | python3 -c \
  'import json,sys; print(json.load(sys.stdin)["version"])'
```

`<bad-sha>` to commit (lub zakres), który wypuścił zepsutą wersję; `<good-sha>`
— ostatni commit ze znaną dobrą treścią. Jeśli zepsute wydanie to jeden commit,
zapamiętaj jego sha — przyda się w kroku 2.

## 2. Przywróć treść pakietu

### Droga A-zautomatyzowana (rekomendowana): `ethos-pack rollback`

```bash
cd ~/apps/compose/ethos-nas
.venv/bin/python scripts/ethos-pack rollback \
  --repo ~/apps/compose/ethos-packages <package-id> --to <good-sha> \
  --reason "<dlaczego wydanie było zepsute>" \
  --key ~/.ethos-pack/ethos-packages/repo.key \
  --pub ~/apps/compose/ethos-packages/repo.pub
```

Co robi komenda (kroki 2–4 runbooka w jednym wywołaniu):
- sprawdza, czy `<package-id>/` jest czyste w gitie i czy `<good-sha>` istnieje
  i niesie manifest pakietu,
- przywraca treść `<package-id>/` z dobrego sha (`git checkout` + usunięcie
  plików dodanych po dobrym sha),
- **fix-forward**: ustawia wersję jako bump z wersji zepsutej (domyślnie patch,
  np. `1.4.0` → `1.4.1`; `--bump major|minor|patch`), więc każdy klient dostaje
  naprawę automatycznie w Package Center,
- prependuje wpis changeloga `"<nowa>: ROLLBACK: przywrócono treść dobrego
  wydania <sha>; <zła> było zepsute (<powód>)."` (zgodny z regułą lint #226),
- przebudowuje `index.json` (base-url wywodzony z istniejącego indeksu), a z
  `--key`/`--pub` podpisuje i weryfikuje.

Po komendzie zostają tylko commit i push na **oba** remote (krok 5) oraz
weryfikacja na NAS (krok 6). Ręczne drogi poniżej zostają na case'y,
dla których komenda nie wystarcza (np. prawdziwy downgrade — droga B).

Ręcznie — dwie drogi: wybierz **A** chyba że masz konkretny powód dla **B**.

### Droga A (rekomendowana): fix-forward — treść dobrego wydania pod nowszym numerem

Treść `<good-sha>` wraca do katalogu, ale **numer wersji jest wyższy niż
zepsuta** (np. zepsute `1.4.0` → rollback-release `1.4.1` albo `1.5.0`).
Wtedy każdy klient dostaje naprawę automatycznie w Package Center — to jedyna
droga, która dotrze do klientów już zainstalowanych na zepsutej wersji
(zob. fakt „tylko wersje nowsze" w kroku 0).

```bash
# przywróć cały katalog pakietu z dobrego commita
git checkout <good-sha> -- <package-id>/

# jeśli zepsute wydanie było jednym commitem, można też: git revert <bad-sha>
# (potem nadal zrób bump wersji w dół→góra wg poniższego)
```

### Droga B: prawdziwy downgrade katalogu

Przywróć treść `<good-sha>` i **obniż numer wersji** w `manifest.json`
(np. `1.4.0` → `1.3.2`), z jawną adnotacją w `changelog`:

```json
"changelog": [
  "1.3.2 — ROLLBACK: cofnięto do treści 1.3.1; 1.4.0 było zepsute (<powód>).",
  ...
]
```

**Uwaga:** tacy kliety, które już zainstalowały zepsutą `1.4.0`, **nie dostaną**
proponowanego update (katalogowa `1.3.2` nie jest `version_gt`). Dla nich
jedyną opcją jest ręczne odinstalowanie pakietu w Package Center i ponowna
instalacja — wtedy ściągną bieżącą (cofnietą) wersję z katalogu. Nowe
instalacje od razu dostają dobrą wersję.

## 3. Bump wersji + changelog (manifest)

Niezależnie od drogi A/B: w `<package-id>/manifest.json` ustaw docelową wersję
i **prepend** wpis changelogu opisujący rollback (co było zepsute, do czego
cofamy, sha dobrego wydania). Reszty pól manifestu nie edytuj ręcznie — build
normalizuje.

## 4. Rebuild, readme, lint, podpis, weryfikacja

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

`verify` musi być zielony **przed** pushem — sygnaturę podpisuje wyłącznie
posiadacz klucza offline; bez tego zepsuty katalog odrzucą pinned kliety.
Nigdy nie commituj `repo.key`.

## 5. Commit i push na oba remote

```bash
cd ~/apps/compose/ethos-packages
git add <package-id>/ index.json index.json.sig README.md
git commit -m "fix(<package-id>): rollback wydania X.Y.Z do treści <good-sha> (#N)"
git push forgejo main && git push github main
```

(Docs-only/bez zmian pakietów nie wymagają rebuildu ani podpisu — ale każde
cofnięcie treści pakietu wymaga pełnego cyklu build→sign→verify.)

## 6. Update i weryfikacja na NAS

1. Operator (nie agent — produkcja jest update-only) otwiera **Package Center**
   na EthOS i aktualizuje pakiet. Droga A: pozycja zniknie z „aktualizacji"
   dopiero po odświeżeniu katalogu; jeśli zdarzenie update nie przyszło,
   odśwież katalog w Package Center. Droga B: zepsute klienty — odinstaluj i
   zainstaluj ponownie ręcznie.
2. Weryfikacja po instalacji:
   - wersja w Package Center = wersja rollback-release,
   - kontener/serwis pakietu startuje (`docker compose ps` w projekcie
     `ethos-<package-id>` / karta pakietu: status `ready`),
   - health endpoint pakietu odpowiada i raportuje dobrą wersję, np.
     `curl -sf http://127.0.0.1:<port>/health`,
   - UI pakietu otwiera się bez błędów (JS errors w konsoli przeglądarki).
3. Zapisz dowód (sha commita, wersja, wynik `/health`) w komentarzu ticketa.

## Co nie działa (stan na 2026-12-25)

- **Brak automatycznego downgrade w Package Center** — update tylko przy
  `version_gt`; klient na zepsutej wersji zostaje na niej, dopóki nie dostanie
  wersja-nowszego release'a (droga A) albo ręcznie nie przeinstaluje pakietu
  (droga B).
- **Brak historii wydań w katalogu** — `index.json` niesie pojedyncze
  `version` + `manifest_sha256`; poprzednich manifestów nie da się ściągnąć z
  URL-i, jedynym źródłem prawdy jest git (`git show <sha>:<id>/manifest.json`).
- **Brak immuatable pinów dla bieżących wydań** — URL-e manifestów wskazują na
  mutablne `main`; jedyny immuatable wzorzec to archiwa `compat/<epoch>/`
  (dla starych rdzeni, patrz `docs/compat-repository.md`).

## Opcje długoterminowe (notatka — poza zakresem tego runbooka)

- **Immuatable pin per wydanie** — wzorzec `compat/`: tag + URL przypięty do
  sha256 treści wydania, wtedy rollback = publikacja starego pinu bez mutacji
  `main`. Wymaga zmiany schematu `index.json` i decyzji core.
- **Retencja ostatniego zainstalowanego manifestu po stronie core** — EthOS
  trzymałby kopię manifestu ostatnio zainstalowanej wersji, dając lokalny
  punkt powrotu bez gita. Decyzja produktowa po stronie ethos-nas.

Obie opcje to osobne tickety/decyzje; do czasu ich realizacji rollback Droga A
jest zautomatyzowany komendą `ethos-pack rollback` (patrz krok 2), a droga B i
downgrade po stronie Package Center pozostają ręczne.
