# Audyt dokumentacji dodawania pakietu — ethos-packages#351

## Podsumowanie
Audyt częściowy w ramach Smart Audit ethos-packages #348. Przeanalizowano AGENTS.md, docs/ oraz README.md pod kątem przepisu tworzenia/aktualizacji pakietu.

## Znaleziska

### AGENTS.md
- Zawiera sekcje „Hard rules” i „Workflow” opisujące proces aktualizacji istniejącego pakietu (bump version, rebuild/sign/verify, commit manifest+icon+index.json.sig).
- Brak dedykowanego, krok-po-kroku przewodnika dla tworzenia nowego pakietu od zera.
- Informacje rozproszone w wielu sekcjach: Layout, Hard rules, Package id naming policy, Workflow.
- Ryzyko regresji: ręczna edycja manifestu → „Manifest checksum does not match the signed index”.

### docs/
- Brak pliku „Adding a package”. Obecne dokumenty: `compat-repository.md`, `rollback.md`, audyty.
- Brak szablonu manifest.json i checklisty pierwszego wdrożenia.

### README.md
- Opisuje dodawanie źródła repozytorium dla użytkownika końcowego, nie proces dodawania pakietu do katalogu.

## Luki i pułapki
1. Brak szablonu manifest.json i checklisty pierwszego wdrożenia → ryzyko pominięcia `icon_url`, `files[]`, błędnego `name` vs id.
2. Brak wyraźnego opisu tworzenia katalogu pakietu, wymaganej ikony 256×256, pinowania obrazów Docker i limitów zasobów w jednym miejscu.
3. AGENTS.md rozprasza informacje o przepisie w wielu sekcjach — trudne do szybkiego skanowania.
4. Ryzyko regresji: ręczna edycja manifestu bez `ethos-pack build`.
5. Brak wzmianki w jednym miejscu o wymogu `system_requires` i konsekwencjach braku host tool.

## Rekomendacje
- Utworzyć docs/adding-package.md z checklistą tworzenia nowego pakietu.
- Dodać szablon manifest.json i przykładową strukturę katalogu.
- Skonsolidować wymagania w jednym miejscu, odnośniki do AGENTS.md.

Data audytu: 2026-12-26
Ticket: ethos-packages#351