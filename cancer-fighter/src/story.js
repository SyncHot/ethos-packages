// Story layer (cancer-fighter 3.0): intro + 3 chapters (naczynia → serce → płuca)
// with dialogues, exploration goals, landmark dialogues, boss/finale and progress
// persistence through a clean storage abstraction (headless-testable; defaults to
// localStorage when available).
//
// #288: the chapters describe the EXPLORABLE 3D worlds of src/worlds3d.js — every
// chapter carries an `exploration` goal (HUD progress: collected leukocytes or
// visited zones) and `landmarks` (dialogues triggered when Franek enters a named
// zone). Player-visible text never refers to flat boards/platformers.
//
// Fabuła 2.0 — bohaterowie:
//   Franek    — chłopiec, który budzi się w środku własnego ciała.
//   Iskra     — młoda czerwona krwinka, która zgubiła swoją drużynę i chce
//               odzyskać odwagę; przewodniczka Franka po krainie Obrony.
//   Cień / Nokturn — antagonista: dawny Strażnik Ciała, który przestraszył się
//               choroby, schował się w ciemności i nieświadomie dusi trzy organy.
//               W rozdziale 3 Franek podaje mu rękę zamiast walczyć — Nokturn
//               wraca do roli Strażnika.
//
// Progres: STORY_VERSION = 2. Stare zapisy (v1) nie są migrowane — store
// wykrywa niezgodną wersję i startuje od czystego stanu, więc stara fabuła
// nigdy nie wywraca gry (patrz createProgressStore.load).

export const STORY_VERSION = 2;

export const SPEAKERS = ["Franek", "Iskra", "Cień", "Nokturn", "Narrator"];

export const INTRO = {
  id: "intro",
  title: "Obudzenie się w ciele",
  goal: "Poznaj Iskrę i dowiedz się, gdzie zabrakło iskier Serca Ciała.",
  dialogue: [
    { speaker: "Narrator", text: "Franek zasnął w łóżku, a obudził się w ciepłym, świetlistym kraju o nazwie Obrona — w środku własnego ciała." },
    { speaker: "Iskra", text: "O, wreszcie się budzisz! Jestem Iskra, młoda czerwona krwinka. Zgubiła swoją drużynę w ciemności i od tamtej pory boję się ruszyć stąd." },
    { speaker: "Franek", text: "Gdzie ja jestem? A twoja drużyna — czy jej gdzieś tam czekać?" },
    { speaker: "Iskra", text: "Nie mogę teraz myśleć o sobie. Serce Ciała zgubiło trzy iskry — bez nich Strażnicy organów słabną, a Cień rozlewa coraz gęstszą ciemność." },
    { speaker: "Franek", text: "To znaczy, że jestem chory? Ale ja chcę wrócić do mamy i taty!" },
    { speaker: "Iskra", text: "Wracisz — ale nie mogę cię zostawić samej w tej ciemności… czyli: ty nie zostawiasz mnie. Idziemy razem i odzyskujemy iskry." },
    { speaker: "Narrator", text: "Odwaga nie znika strachu — odwaga idzie mimo strachu. Franek i Iskra ruszają w stronę rzeki naczyń." },
  ],
};

export const CHAPTERS = [
  {
    id: "naczynia",
    order: 1,
    title: "Rzeka, Która Nie Płynie",
    organ: "naczynia",
    goal: "Odblokuj zator w rzece naczyń i odzyskaj pierwszą iskrę z dnem rzeki.",
    stages: [
      { id: "nurt", title: "Wypłyń nurtem rzeki", hint: "Nurt niesie Franka przez krainę naczyń — trzymaj kierunek i odkrywaj jej zakątki." },
      { id: "zator", title: "Odblokuj zator", hint: "Gliniasty Zator trzyma wodę. Rozkruszaj go odważnym krokiem po kroku." },
      { id: "iskra-naczynia", title: "Odzyskaj pierwszą iskrę", hint: "Pierwsza iskra świeci na dnie rzeki — sięgnij po nią." },
    ],
    // Cel eksploracji (#288): leukocyty to iskry Światła — ich postęp widoczny w HUD.
    exploration: {
      label: "Znajdź iskry Światła",
      hint: "Zebrane leukocyty to iskry Światła — ich blask rozgania ciemność rzeki.",
      kind: "leukocytes",
      target: 6,
    },
    // Dialogi przy landmarkach (#288): klucze `zone` matchują strefy świata 3D
    // (src/worlds3d.js) dokładnie; `title` to czysta nazwa wyświetlana graczowi.
    landmarks: [
      {
        zone: "Kępy krzepów",
        title: "Kępy krzepów",
        lines: [
          { speaker: "Iskra", text: "To kępy krzepów — resztki Zatora, który zablokował rzekę. Choć woda już płynie, muł wciąż trzyma some." },
          { speaker: "Franek", text: "Wyglądają jak góry... Ale już wiem: krok po kroku da się je pokonać." },
          { speaker: "Iskra", text: "Dobrze zapamiętane! Odwaga to spokojny ruch naprzód — nawet gdy ścieżka jest wąska." },
        ],
      },
      {
        zone: "Rozwidlenie tętnicy",
        title: "Rozwidlenie tętnicy",
        lines: [
          { speaker: "Narrator", text: "Rzeka dzieli się na dwa ramiona. Każde prowadzi inną drogą przez krainę naczyń." },
          { speaker: "Franek", text: "Nie wiem, którą drogą iść... Ale nawet zły wybór lepiej niż stanie w miejscu." },
          { speaker: "Iskra", text: "Wybierz i idź, Franek. Nawet zagubiona iskra zawsze znajdzie drogę do domu." },
        ],
      },
    ],
    dialogue: [
      { speaker: "Iskra", text: "To rzeka naczyń krwionośnych — drogi, którymi krew niesie tlen do każdego zakątka ciała." },
      { speaker: "Franek", text: "Woda stoi! Cała rzeka jak zamarznięta, a na środku siedzi ogromny gliniasty potwór." },
      { speaker: "Iskra", text: "To Zator. Ale pamiętaj: Cień żywi się strachem, nie złością. Im bardziej się boisz, tym większą siłę ma Cień." },
      { speaker: "Franek", text: "Boję się. Ale nie jestem zlany — po prostu trzęsą mi się kolana." },
      { speaker: "Iskra", text: "Dobra odpowiedź! Nie walcz ze strachem złością. Oddychaj, stań prosto i idź krok po kroku. Ze mną." },
      { speaker: "Narrator", text: "Franek i Iskra rozkruszają Zator razem. Rzeka zaczyna płynąć, a na jej dnie zapala się pierwsza iskra." },
    ],
    boss: {
      name: "Zator",
      description: "Gliniasty potwór z bloku mułu, który zablokował rzekę naczyń.",
      defeatHint: "Spokojna odwaga — nie złość — rozkrusza Zator. Rzeka płynie dalej, a pierwsza iskra jaśnieje na dnie.",
    },
  },
  {
    id: "serce",
    order: 2,
    title: "Bęben i Fałszywy Rytm",
    organ: "serce",
    goal: "Napraw bęben serca, przywróć prawdziwy rytm i odkryj tajemnicę Cienia.",
    stages: [
      { id: "zebatki-bebna", title: "Napraw zębatki bębna", hint: "Zębatki zaklinowało — dokręcaj je dokładnie przy każdym uderzeniu." },
      { id: "prawdziwy-rytm", title: "Odnajdź prawdziwy rytm", hint: "Słuchaj: „bum-cam”. Tam, gdzie rytm jest równy, Obrona dostaje siły." },
      { id: "tajemnica-cienia", title: "Odkryj tajemnicę Cienia", hint: "Echo rytmu niesie głos. Posłuchaj, zanim znów ruszysz w drogę." },
    ],
    // Cel eksploracji (#288): odkrywanie komór i zastawek serca — postęp w HUD
    // liczy odwiedzone strefy świata 3D.
    exploration: {
      label: "Odkryj komory i zastawki serca",
      hint: "Odwiedź zakątki serca — każda komora i zastawka przywraca odrobinę prawdziwego rytmu.",
      kind: "zones",
      target: 4,
    },
    landmarks: [
      {
        zone: "Komora lewa",
        title: "Komora lewa",
        lines: [
          { speaker: "Iskra", text: "To lewa komora — pompuje krew do całego ciała. Słyszysz? Bicie jest tu głębsze." },
          { speaker: "Franek", text: "„Bum... bum-bum...” Fałszywy Rytm nadal ją rozstraja!" },
          { speaker: "Iskra", text: "Nasłuchuj uważnie. W rytm naprawiamy zębatki bębna — i serce odzyska siłę." },
        ],
      },
      {
        zone: "Septum",
        title: "Septum",
        lines: [
          { speaker: "Narrator", text: "Septum dzieli komory serca na dwie strony. W jego cieniu echo niesie głos, którego tu wcześniej nie było." },
          { speaker: "Cień", text: "Słyszycie mnie? Może wreszcie ktoś wysłucha prawdy..." },
          { speaker: "Iskra", text: "Cień? Mów! Skoro kiedyś byłeś Strażnikiem, na pewno wiesz, co się stało z iskrami!" },
        ],
      },
    ],
    dialogue: [
      { speaker: "Iskra", text: "To Serce — wielki bęben Obrony. Bije „bum-cam” bez przerwy, od twoich urodzin do siwych włosów." },
      { speaker: "Franek", text: "Ale teraz bije „bum… bum-bum…” — rozstrojone! Cała kraina drży przy każdym uderzeniu." },
      { speaker: "Narrator", text: "Fałszywy Rytm goni Franka i Iskrę po komorach serca i rozstraja bęben za każdym razem, gdy się odwrócą." },
      { speaker: "Iskra", text: "Słuchaj prawdziwego rytmu! Kiedy serce bije równo, wszystkie Strażniki zyskują siłę." },
      { speaker: "Franek", text: "Słyszę! „Bum-cam”, „bum-cam”… Dokręcam zębatki dokładnie w rytm — i bęben zaczyna bić równo!" },
      { speaker: "Narrator", text: "Serce bije równo i dumnie. W echu rytmu rodzi się głos, który dotąd maskował ciemność." },
      { speaker: "Cień", text: "Myślicie, że wygraliście? Byłem tu pierwszy… Byłem Strażnikiem tego ciała. Nazywali mnie Nokturnem." },
      { speaker: "Iskra", text: "Strażnikiem?! Cień to… kiedyś Nokturn? Skoro Strażnik, to dlaczego dusi organy?" },
    ],
    boss: {
      name: "Fałszywy Rytm",
      description: "Rozstrojone bicie, które goni bohaterów po komorach serca i rozstraja bęben Oblony.",
      defeatHint: "Franek i Iskra przywracają równy rytm — a w echu Cień wydaje pierwszą prawdę: kiedyś był Nokturnem, Strażnikiem Ciała.",
    },
  },
  {
    id: "płuca",
    order: 3,
    title: "Pęcherzyki i Podana Dłoń",
    organ: "płuca",
    goal: "Staw czoła Cieniowi w pęcherzykach i zaoferuj mu przyjaźń zamiast walki.",
    stages: [
      { id: "tlen", title: "Napompuj balony-pęcherzyki", hint: "Pęcherzyki to maleńkie balony, w których kładzie się tlen — napompuj trzy." },
      { id: "ciemność", title: "Staw czoła ciemności Cienia", hint: "Cień atakuje najgłębiej. Nie uciekaj i nie wściekaj się — stań odważnie." },
      { id: "podana-dlon", title: "Podaj Nokturnowi rękę", hint: "Twist: Cienia nie da się zniszczyć siłą. Podaj mu rękę i mów o strachu razem." },
    ],
    // Cel eksploracji (#288): oczyszczanie pęcherzyków leukocytami tlenu —
    // postęp w HUD liczy zebrane leukocyty.
    exploration: {
      label: "Oczyść pęcherzyki — zbierz leukocyty tlenu",
      hint: "Każdy zebrany leukocyt rozprasza ciemność w pęcherzykach płuc.",
      kind: "leukocytes",
      target: 8,
    },
    landmarks: [
      {
        zone: "Płat lewy",
        title: "Płat lewy",
        lines: [
          { speaker: "Iskra", text: "To płat lewy — balony-pęcherzyki tutaj pękają w ciemność." },
          { speaker: "Franek", text: "Cień wdycha ją do środka... Ale ja też się boję, więc wiem, jak mu pomóc." },
          { speaker: "Iskra", text: "Strach można pokonać razem — pamiętaj o tym, Franek, aż dotrzesz do Nokturna." },
        ],
      },
      {
        zone: "Rozwidlenie oskrzeli",
        title: "Rozwidlenie oskrzeli",
        lines: [
          { speaker: "Narrator", text: "Drzewo oskrzeli rozgałęzia się na dwa płat. Cień wybiera najgłębszy z nich." },
          { speaker: "Franek", text: "Idę za tobą, Cieniu. Nie po to, żeby walczyć — po to, żeby powiedzieć do siebie." },
          { speaker: "Cień", text: "...Odważny chłopiec. Może naprawdę warto wysłuchać, co ma do powiedzenia." },
        ],
      },
      {
        zone: "Płat prawy",
        title: "Płat prawy",
        lines: [
          { speaker: "Iskra", text: "Płat prawy — tutaj ciemność jest najgęstsza. Ale blask iskr wciąż tu jest." },
          { speaker: "Franek", text: "Nokturn, chyba że tutaj. Twoja ciemność nie musi już cię chronić." },
          { speaker: "Narrator", text: "Spośród pni ciemności wyłania się postać — i po raz pierwszy nie ucieka." },
        ],
      },
    ],
    dialogue: [
      { speaker: "Iskra", text: "To płuca — setki balonów-pęcherzyków, w których tlen wchodzi do krwi. Oddychanie to największy dar." },
      { speaker: "Franek", text: "Balony tracą powietrze… Cień wdycha ciemność prosto do nich!" },
      { speaker: "Cień", text: "Bałem się, dobrze? Przeprowadziłem przez ciało tyle chorób, że pewnego dnia pomyślałem: a jak nie zdołam ich ochronić? Schowałem się w ciemności — a ciemność nie wypuściła mnie już na zewnątrz." },
      { speaker: "Franek", text: "Rozumiem. Ja też się boję — przed igłami, przed nocą w szpitalu. Ale mama mówi, że strachu nie pokonuje się samemu. Strach można pokonać razem." },
      { speaker: "Iskra", text: "Franek… ty naprawdę chcesz podać rękę Cieniowi? On dusi trzy organy!" },
      { speaker: "Franek", text: "Dusił, bo był sam. Nokturn, podaję ci rękę. Nie zniszczę cię — poprowadzę cię z powrotem do światła. Nie jesteś już sam." },
      { speaker: "Narrator", text: "Przez ciemność przelewa się promień. Ręka Cienia zamyka się na dłoni Franka — a Nokturn prostuje się powoli, jakby budził się po długim śnie." },
      { speaker: "Nokturn", text: "Dzięki… pamiętam już, kim jestem. Jestem Strażnikiem Ciała i będę go strzec — tym razem na jasno." },
    ],
    boss: {
      name: "Cień / Nokturn",
      description: "Najgłębsza ciemność wyprawy — Strażnik Ciała, który zgubił odwagę i schował się w pęcherzykach płuc.",
      defeatHint: "Twist: Cienia nie pokonuje się siłą. Franek podaje mu rękę i mówi, że strach można pokonać razem — Nokturn wraca do roli Strażnika, a trzy iskry wracają do Serca.",
    },
  },
];

export const ENDING = {
  id: "ending",
  title: "Powrót do domu",
  dialogue: [
    { speaker: "Narrator", text: "Trzy iskry płoną jasno w Serce Ciała, a Strażnicy organów stają na swoich posterunkach — silni i czujni." },
    { speaker: "Iskra", text: "Franek! Znalazłam swoją drużynę — i zostaję Strażniczką Naczynia. Odwaga okazała się bliżej, niż myślałam." },
    { speaker: "Nokturn", text: "Dziękuję, dzieci. Strach odwiedza każdego z nas. Najważniejsze, by nie pozwalać mu rządzić samemu — i by zawsze komuś zaufać." },
    { speaker: "Franek", text: "Wracam do domu — do mamy i taty! Wiem już, że leczenie jest jak wyprawa: straszna czasem, ale idzie się przez nią z przyjaciółmi." },
    { speaker: "Narrator", text: "Franek budzi się z uśmiechem. W środku niego Obrona świętuje — a odwaga, przyjaźń i leczenie zostają na zawsze w jego sercu." },
  ],
};

// Boss finale (#269): the Cień/Nokturn duel fought on the lungs arena after
// board 3. The fight is the climax of the arc — Franek does not destroy the
// Cień, he dispels the last of its darkness, and Nokturn wakes up. These two
// scenes frame the duel: `intro` before it, `victory` after it (the story's
// ENDING then plays as usual).
export const BOSS_FIGHT = {
  id: "boss-cien",
  intro: {
    title: "Stawka czoła z Cieniem",
    lines: [
      { speaker: "Narrator", text: "Płuca gasają one po drugiej. Cień rozlewa ciemność ostatni raz — tym razem nie żeby się schować, lecz żeby sprawdzić odwagę Franka." },
      { speaker: "Iskra", text: "Franek, pamiętaj: Cień żywi się strachem, nie złością. Stań odważnie i nie walcz sam!" },
      { speaker: "Franek", text: "Nie jestem sam — jesteś ze mną, Iskra. Nokturn, twoja ciemność kończy się tutaj!" },
      { speaker: "Cień", text: "No to chodź, mała Iskrze… pokaż mi odwagę, o której mówisz!" },
    ],
  },
  victory: {
    title: "Ciemność ustępuje",
    lines: [
      { speaker: "Narrator", text: "Ostatnia plama ciemności rozpuszcza się jak mgła przed porannym słońcem. Tam, gdzie stał Cień, prostuje się Nokturn — jasny i spokojny." },
      { speaker: "Franek", text: "Widzisz? Strachu można pokonać razem. Już nie musisz strzec ciała sam." },
      { speaker: "Iskra", text: "Trzy iskry wołają cię do domu, Strażniku. Chodź z nami!" },
    ],
  },
};
export function getStory() {
  return { intro: INTRO, chapters: CHAPTERS, bossFight: BOSS_FIGHT, ending: ENDING };
}

export function getChapter(id) {
  return CHAPTERS.find((c) => c.id === id) || null;
}

// --- Exploration goals & landmarks (#288) --------------------------------------
// Pure helpers shared by the HUD (game.js), the story overlay (story-ui.js) and
// the tests: an exploration goal turns live run stats into HUD progress, and a
// landmark resolves a zone name of the 3D world to its discovery dialogue.

/**
 * Progress of a chapter's exploration goal against live run stats.
 * `stats.leukocytes` — leukocytes collected in the current world; `stats.zones`
 * — named zones visited in the current world. Returns null when the chapter has
 * no exploration goal.
 */
export function explorationProgress(chapter, stats) {
  if (!chapter || !chapter.exploration) return null;
  const ex = chapter.exploration;
  const have = ex.kind === "zones" ? (stats && stats.zones) || 0 : (stats && stats.leukocytes) || 0;
  return { have: Math.min(have, ex.target), target: ex.target, complete: have >= ex.target };
}

/** The landmark dialogue for a zone of the chapter's 3D world, or null. */
export function findLandmark(chapterId, zoneName) {
  const ch = getChapter(chapterId);
  if (!ch || !Array.isArray(ch.landmarks)) return null;
  return ch.landmarks.find((l) => l.zone === zoneName) || null;
}

// --- Progress store -----------------------------------------------------------

const STORAGE_KEY = "fighting-cancer.progress";

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function defaultStorage() {
  try {
    if (typeof globalThis !== "undefined" && globalThis.localStorage) return globalThis.localStorage;
  } catch {
    // localStorage can throw in sandboxed contexts — fall through to memory.
  }
  return memoryStorage();
}

function freshState() {
  const completedStages = {};
  for (const ch of CHAPTERS) completedStages[ch.id] = [];
  return { version: STORY_VERSION, completedStages, finished: false };
}

// Clean storage abstraction: any object with getItem/setItem/removeItem works,
// so tests can pass a fake and the game can use localStorage.
export function createProgressStore({ storage } = {}) {
  const store = storage || defaultStorage();

  function load() {
    let raw;
    try {
      raw = store.getItem(STORAGE_KEY);
    } catch {
      return freshState();
    }
    if (!raw) return freshState();
    try {
      const parsed = JSON.parse(raw);
      // Version gate: saves from an older story (e.g. v1 fabuła) are reset to a
      // fresh state instead of crashing — stage ids changed between versions.
      if (!parsed || parsed.version !== STORY_VERSION || typeof parsed.completedStages !== "object") {
        return freshState();
      }
      // Ensure every chapter has an entry (forward-compatible with new chapters).
      const state = freshState();
      for (const ch of CHAPTERS) {
        const list = parsed.completedStages[ch.id];
        if (Array.isArray(list)) state.completedStages[ch.id] = [...list];
      }
      state.finished = Boolean(parsed.finished);
      return state;
    } catch {
      return freshState();
    }
  }

  function save(state) {
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage full/unavailable — progress stays in memory for this session.
    }
  }

  let state = load();

  return {
    getState: () => ({ version: state.version, completedStages: { ...state.completedStages }, finished: state.finished }),
    completeStage(chapterId, stageId) {
      const list = state.completedStages[chapterId];
      if (!list || list.includes(stageId)) return state;
      list.push(stageId);
      save(state);
      return state;
    },
    isStageDone(chapterId, stageId) {
      const list = state.completedStages[chapterId];
      return Array.isArray(list) && list.includes(stageId);
    },
    isChapterDone(chapterId) {
      const ch = getChapter(chapterId);
      if (!ch) return false;
      return ch.stages.every((s) => state.completedStages[chapterId].includes(s.id));
    },
    currentChapter() {
      for (const ch of CHAPTERS) {
        const done = state.completedStages[ch.id];
        if (done.length < ch.stages.length) return ch;
      }
      return null;
    },
    finish() {
      state.finished = true;
      save(state);
      return state;
    },
    isFinished: () => state.finished,
    reset() {
      state = freshState();
      try {
        store.removeItem(STORAGE_KEY);
      } catch {
        // ignore — memory state already reset
      }
      return state;
    },
  };
}
