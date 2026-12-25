# cancer-fighter 2.0 — fabuła

Dokument opisuje scenariusz gry `cancer-fighter` (EthOS package). Źródłem prawdy jest
[`src/story.js`](../src/story.js); ten dokument ma ją konsekwentnie opowiadać.
Wersja danych: `STORY_VERSION = 2` (stare zapisy v1 są resetowane do czystego stanu —
gra nigdy nie wywraca się starą fabułą).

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
  `title`, `goal`, `stages` (≥3), `dialogue` (min. 2 postacie) i `boss`.
- `ENDING` — powrót do domu, do mamy i taty; Iskra zostaje Strażniczką Naczynia.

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
- Testy: [`tests/story.test.js`](../tests/story.test.js) sprawdzają strukturę (intro + 3
  rozdziały w kolejności), mówców z `SPEAKERS`, motyw Cienia/Nokturna, twist w rozdziale 2/3,
  pozytywne zakończenie oraz wersjonowanie progresu.
