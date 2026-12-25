// Story layer: intro + 3 chapters (naczynia → serce → płuca) with dialogues,
// goals, boss/finale and progress persistence through a clean storage abstraction
// (headless-testable; defaults to localStorage when available).

export const STORY_VERSION = 1;

const SPEAKERS = ["Franek", "Leok", "Narrator"];

export const INTRO = {
  id: "intro",
  title: "Witaj w środku siebie",
  goal: "Dotrzeć do Leoka i rozpocząć wyprawę przez krainę Obrony.",
  dialogue: [
    { speaker: "Narrator", text: "Franek obudził się w środku własnego ciała — w magicznej krainie Obrony." },
    { speaker: "Leok", text: "Cześć, Franku! Jestem Leok, leukocyt. Jest u nas problem: Cień psuje naszą obronę." },
    { speaker: "Franek", text: "Cień? Czy to znaczy, że jestem chory?" },
    { speaker: "Leok", text: "Tak. Ale nie jesteś sam — leukocyty i ja poprowadzimy cię przez trzy krainy." },
    { speaker: "Leok", text: "Pokonamy Cień, a ty wrócisz do domu, do mamy i taty. Idziemy!" },
  ],
};

export const CHAPTERS = [
  {
    id: "naczynia",
    order: 1,
    title: "Rzeka Krwi",
    organ: "naczynia",
    goal: "Odzyskaj 3 czerwone krwinki i odblokuj rzekę naczyń.",
    stages: [
      { id: "pływanie", title: "Naucz się pływać w rzece", hint: "Skacz między brzegami, nurt popycha do przodu." },
      { id: "krwinki", title: "Odzyskaj 3 czerwone krwinki", hint: "Zbieraj krwinki rozrzucone wzdłuż rzeki." },
      { id: "mosty", title: "Odblokuj mosty", hint: "Mosty odblokowują się, gdy rzeka znów płynie." },
    ],
    dialogue: [
      { speaker: "Leok", text: "To rzeka naczyń krwionośnych — drogi, po którymi płynie krew." },
      { speaker: "Franek", text: "Gdzie są moje czerwone krwinki? Dlaczego rzeka nie płynie?" },
      { speaker: "Leok", text: "Cień zablokował mosty. Bez krwinek nie dotrzemy dalej — zbierzmy je!" },
      { speaker: "Franek", text: "Jak długo to potrwa? Czy mama i tata na mnie czekają?" },
      { speaker: "Leok", text: "Czekają. Każda wygrana droga przybliża cię do domu." },
    ],
    boss: {
      name: "Zator",
      description: "Gliniasty potwór zablokował rzekę naczyń.",
      defeatHint: "Odwaga Franka i szarża leukocytów rozkruszają Zator — rzeka płynie wolno.",
    },
  },
  {
    id: "serce",
    order: 2,
    title: "Bęben Oblony",
    organ: "serce",
    goal: "Napraw 3 zastawki serca i przywróć równy rytm bębna.",
    stages: [
      { id: "zastawki", title: "Napraw 3 zastawki", hint: "Zastawki trzeszczą — napraw je, zanim rytm się rozstroi." },
      { id: "rytm", title: "Odnajdź rytm bębna", hint: "Słuchaj: „bum-cam” — tam jest właściwy rytm." },
      { id: "rytm-rowno", title: "Przywróć równy rytm", hint: "Gdy serce bije równo, obrona dostaje siły." },
    ],
    dialogue: [
      { speaker: "Leok", text: "To serce — wielki bęben Oblony. Bije „bum-cam” bez przerwy." },
      { speaker: "Franek", text: "Strasznie głośno! Boję się tego bicia." },
      { speaker: "Leok", text: "To dźwięk tego, że walka trwa. Im głośniej bije, tym silniejsi jesteśmy." },
      { speaker: "Narrator", text: "Cień rozstroił rytm i zastawki trzeszczą. Serce musi bić równo." },
    ],
    boss: {
      name: "Rytm-Cienia",
      description: "Nieprawidłowe bicie, które goni Franka po komorach serca.",
      defeatHint: "Franek odnajduje właściwy rytm, a leukocyty zamykają zastawki — serce bije równo i dumnie.",
    },
  },
  {
    id: "płuca",
    order: 3,
    title: "Wiatr w Balonach",
    organ: "płuca",
    goal: "Napompuj 3 balony-wiatru i otwórz drogę do finisu.",
    stages: [
      { id: "pompa", title: "Odnajdź pompę wiatru", hint: "Pompa czeka w najgłębszym zakątku płuc." },
      { id: "balony", title: "Napompuj 3 balony-wiatru", hint: "Balony to pęcherzyki, w których kładzie się tlen." },
      { id: "wiatr", title: "Przywróć wiatr", hint: "Gdy wiatr wraca, droga do finisu jest otwarta." },
    ],
    dialogue: [
      { speaker: "Leok", text: "To płuca — balony pełne wiatru przyjaźni. Oddychanie to dar." },
      { speaker: "Franek", text: "Cień zdmuchnął wiatr. Czy on zniknie na zawsze?" },
      { speaker: "Leok", text: "Na zawsze pomaga pamięć o tej wyprawie i leukocyty, które zawsze będą po twojej stronie." },
      { speaker: "Narrator", text: "Ostatnia kraina. Za balonami czeka Cień — i powrót do domu." },
    ],
    boss: {
      name: "Cień",
      description: "Największa ciemność — finał wyprawy.",
      defeatHint: "Cienia nie pokona siła. Franek stoi odważnie, leukocyty stają wokół niego — razem rozpraszą Cień.",
    },
  },
];

export const ENDING = {
  id: "ending",
  title: "Powrót do domu",
  dialogue: [
    { speaker: "Narrator", text: "Wyprawa dobiegła końca. Cień rozproszony, obrona ciała wolna." },
    { speaker: "Leok", text: "Jesteś bohaterem, Franku — ale nie sam. Zawsze pamiętaj: leukocyty są po twojej stronie." },
    { speaker: "Franek", text: "Dzięki, Leok! Wracam do mamy i taty!" },
    { speaker: "Narrator", text: "Obrona ciała nigdy nie śpi. Franek wraca do domu — zdrowy i odważny." },
  ],
};

export function getStory() {
  return { intro: INTRO, chapters: CHAPTERS, ending: ENDING };
}

export function getChapter(id) {
  return CHAPTERS.find((c) => c.id === id) || null;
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
