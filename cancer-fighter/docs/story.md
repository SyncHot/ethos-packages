# cancer-fighter 3.0 — fabuła

Dokument opisuje scenariusz gry `cancer-fighter` (EthOS package). Źródłem prawdy jest
[`src/story.js`](../src/story.js); ten dokument ma ją konsekwentnie opowiadać.
Wersja danych: `STORY_VERSION = 2` (stare zapisy v1 są resetowane do czystego stanu —
gra nigdy nie wywraca się starą fabułą). Identyfikatory scen pozostają stabilne między
wersjami fabuły, więc zapis v2 z ery „plansz" jest ważny także po przejściu na światy 3D (#288).

## Przestrzeń i ton

Gra dzieje się w środku ciała chłopca Franka, w krainie **Obrony** — ciepły, świetlisty
świat, w którym choroba jest wyprawą do pokonania, a strach — emocją, którą można
odkryć i poprowadzić. Przekaz jest pozytywne i dziecku przyjazny: odwaga to nie brak
strachu, tylko krok mimo strachu; strachu nie pokonuje się samemu; leczenie i przyjaźń
idą razem.

## Bohaterowie

| Postać | Rola | Opowieść |
|---|---|---|
| **Franek** | główny bohater | Chłopiec, który budzi się w środku własnego ciała. Boi się (igły, noc w szpitalu), ale idzie do przodu krok po kroku i podaje rękę wrogowi. |
| **Iskra** | sojuszniczka, przewodniczka | Młoda czerwona krwinka, która zgubiła swoją drużynę w ciemności i chce odzyskać odwagę. Uczy Franka, że Cień żywi się strachem, nie złością. Na koniec zostaje **Strażniczką Naczynia**. |
| **Cień / Nokturn** | antagonista | Dawny **Strażnik Ciała**, który przestraszył się choroby („a jak nie zdołam ich ochronić?”), schował się w ciemności i nieświadomie dusi trzy organy. W rozdziale 3 Franek podaje mu rękę — Nokturn wraca do roli Strażnika. |
| **Narrator** | głos porządkujący | Prowadzi mostki między scenami i opisuje twisty. |

Wszyscy mówcy są zadeklarowani w `SPEAKERS` w `src/story.js`.

## Struktura

- `INTRO` — obudzenie się w ciele, poznanie Iskrzy, informacja, że **Serce Ciała zgubiło
  trzy iskry** i bez nich Strażnicy organów słabną.
- `CHAPTERS` — dokładnie 3 rozdziały, w kolejności **naczynia → serce → płuca**; każdy ma
  `title`, `goal`, `stages` (≥3), `dialogue` (min. 2 postacie), `boss`, a od #288 także
  `exploration` (cel eksploracji z postępem w HUD) i `landmarks` (dialogi przy ważnych
  miejscach świata 3D).
- `ENDING` — powrót do domu, do mamy i taty; Iskra zostaje Strażniczką Naczynia.

## Światy 3D, cele eksploracji i landmarki (#288)

Każdy rozdział odpowiada jednemu **eksplorowalnemu światu 3D** z `src/worlds3d.js`
(teryen, rozwidlenia, strefy `zones` i bramy wejścia/wyjścia). Teksty widoczne dla gracza
nie odwołują się już do płaskich plansz ani mechaniki platformówki — Franek swobodnie
przemierza krainę w trzech wymiarach.

- **Cel eksploracji** (`exploration`) — czytelny aktywny cel z postępem w HUD:
  - *naczynia*: „Znajdź iskry Światła” — zebranie 6 leukocytów (iskier) w krainie rzeki;
  - *serce*: „Odkryj komory i zastawki serca” — odwiedzenie 4 stref serca;
  - *płuca*: „Oczyść pęcherzyki” — zebranie 8 leukocytów tlenu w płucach.
  Cel jest doradczy: rozdział kończy się jak dotąd dotarciem do bramy celu, więc brak
  postępu nigdy nie zablokuje gry (brak soft-locków).
- **Landmarki** (`landmarks`) — dialogi odsłaniane jednorazowo, gdy Franek wchodzi do strefy
  o danej nazwie (klucze `zone` matchują `zones` świata 3D; `title` to czysta nazwa dla
  gracza). Naczynia: „Kępy krzepów”, „Rozwidlenie tętnicy”; serce: „Komora lewa”,
  „Septum”; płuca: „Płat lewy”, „Rozwidlenie oskrzeli”, „Płat prawy”. Strefy przy spawnie
  i przy bramach celu nie mają landmarków — przejście do końca rozdziału nigdy nie trafia
  w dialog.
- **Dialog wejścia / ukończenia** — karta rozdziału z dialogiem (w tym cel eksploracji)
  otwiera każdy świat; dialog ukończenia (`boss.defeatHint` + zapowiedź kolejnej iskry)
  zamyka go. Finał: intro i zwycięstwo Wielkiej Walki z Cieniem/Nokturnem oraz `ENDING`.

## Przebieg rozdziałów

### Rozdział 1 — Naczynia: „Rzeka, Która Nie Płynie”

Zator (gliniasty potwór z bloku mułu) zablokował rzekę naczyń krwionośnych. Franek i Iskra
wypływają nurtem, rozkruszają Zator i odzyskują **pierwszą iskrę** z dna rzeki. Kluczowa
lekcja rozdziału: **Cień żywi się strachem, nie złością** — odwaga to spokojny krok po
kroku, nie wściekłość. Boss: **Zator**.

### Rozdział 2 — Serce: „Bęben i Fałszywy Rytm”

Serce to wielki bęben Obrony, który bije „bum-cam”. **Fałszywy Rytm** rozstraja go i goni
bohaterów po komorach. Franek naprawia zębatki bębna i przywraca równy rytm — a w echu
rytmu rodzi się głos: **Cień przyznaje, że kiedyś był Nokturnem, Strażnikiem Ciała**
(pierwszy twist / ujawnienie motywu antagonisty). Boss: **Fałszywy Rytm**.

### Rozdział 3 — Płuca: „Pęcherzyki i Podana Dłoń”

Cień atakuje w pęcherzykach płuc — balonach, w których kładzie się tlen — i wdycha do nich
ciemność. Tu jest **twist finałowy**: Franek nie niszczy Cienia siłą. Mówi, że sam też się
boi, i podaje mu rękę: *„strach można pokonać razem… nie jesteś już sam”*. Ręka Cienia
zamyka się na dłoni Franka — **Nokturn wraca do roli Strażnika Ciała**, a trzy iskry
wracają do Serca. Boss: **Cień / Nokturn**.

## Zakończenie

Trzy iskry płoną jasno w Serce Ciała, Strażnicy stają na posterunkach. Iskra odnajduje
swoją drużynę i zostaje Strażniczką Naczynia. Franek wraca do domu — do mamy i taty —
z przesłaniem, że **leczenie jest jak wyprawa: straszna czasem, ale idzie się przez nią
z przyjaciółmi**, a odwaga i przyjaźń zostają na zawsze.

## Progres i wersjonowanie

- Klucz zapisu: `fighting-cancer.progress` (localStorage lub wstrzyknięte storage w testach).
- `STORY_VERSION = 2`; `createProgressStore` wykrywa zapis innej wersji (np. v1 ze starymi
  identyfikatorami scen) i **startuje od czystego stanu** — stara fabuła nigdy nie wywraca gry.
  #288 nie zmienia identyfikatorów scen, więc postęp gracza przechodzi między wersjami 2.x.
- Testy: [`tests/story.test.js`](../tests/story.test.js) sprawdzają strukturę (intro + 3
  rozdziały w kolejności), mówców z `SPEAKERS`, motyw Cienia/Nokturna, twist w rozdziale 2/3,
  pozytywne zakończenie, wersjonowanie progresu oraz — od #288 — cele eksploracji i landmarki
  względem realnych danych światów 3D (`WORLDS3D`), zakaz słownictwa „plansza/board/platforma”
  w tekstach widocznych i czystość helperów `explorationProgress`/`findLandmark`.
  Sceny UI (kolejność, landmarki, cel na karcie) pokrywa [`tests/story-ui.test.js`](../tests/story-ui.test.js),
  a pełny łuk (start → dialog → ruch 3D → cel rozdziału → landmark → dialog ukończenia →
  finał/ending) — Playwright smoke [`tests/ui_smoke.py`](../tests/ui_smoke.py) z 0 błędów JS.
