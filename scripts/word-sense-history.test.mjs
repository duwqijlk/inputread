import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = readFileSync(
  new URL("../src/components/word-sense-history.tsx", import.meta.url),
  "utf8",
);
const stubs = {
  "lucide-react": { Plus: () => null },
  "@/lib/i18n": { useT: () => ({ t: (k) => k, locale: "en" }) },
  "@/lib/text": { focusSentence: (s) => s },
  "@/lib/sync-merge": { sourceKey: (s) => `${s.book}|${s.savedAt}` },
  "@/lib/wordbook": { bookForSource: () => undefined },
  "@/components/presented-word": { usePresentedWord: () => undefined },
  "@/components/ui": { cn: (...p) => p.filter(Boolean).join(" "), Highlighted: () => null },
};
const mod = { exports: {} };
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
new Function("module", "exports", "require", js)(mod, mod.exports, (id) => {
  if (Object.hasOwn(stubs, id)) return stubs[id];
  return require(id);
});
const { buildHistoryHydrationCard } = mod.exports;

const baseCard = {
  id: "card-1",
  lemma: "school",
  surface: "school",
  pos: "noun",
  meaning: "a large group of fish",
  whyHard: "",
  recommend: true,
  sentence: "",
  senseId: "school%1:14:02::",
  standardLemma: "school",
  sources: [],
  stage: 2,
  dueAt: 0,
  createdAt: 0,
  reps: 2,
  lapses: 0,
};

test("buildHistoryHydrationCard returns undefined when all sources already have sentences or lack refs", () => {
  const withSentence = {
    book: "b1",
    surface: "school",
    sentence: "A school of fish swam by.",
    savedAt: 1,
    senseId: "school%1:14:02::",
    ref: { list: "word-lists:old-man", chapter: 1 },
  };
  const missingWithoutRef = {
    book: "b2",
    surface: "school",
    sentence: "   ",
    savedAt: 2,
    senseId: "school%1:14:02::",
  };
  assert.equal(buildHistoryHydrationCard(baseCard, [withSentence]), undefined);
  assert.equal(buildHistoryHydrationCard(baseCard, [withSentence, missingWithoutRef]), undefined);
  assert.equal(buildHistoryHydrationCard(baseCard, []), undefined);
});

test("buildHistoryHydrationCard keeps only missing ref sources and strips senseId/standardLemma", () => {
  const hydrated = {
    book: "b1",
    surface: "school",
    sentence: "Already saved.",
    savedAt: 1,
    senseId: "school%1:14:02::",
    standardLemma: "school",
    ref: { list: "word-lists:book-1", chapter: 0 },
  };
  const missingRef = {
    book: "b2",
    surface: "schools",
    sentence: "",
    savedAt: 2,
    senseId: "school%1:14:02::",
    standardLemma: "school",
    ref: { list: "word-lists:book-2", chapter: 3, occurrence: 2 },
  };
  const slice = buildHistoryHydrationCard(baseCard, [hydrated, missingRef]);
  assert.ok(slice);
  assert.equal(slice.senseId, undefined, "skips OEWN standard lemma refresh");
  assert.equal(slice.standardLemma, undefined, "skips OEWN standard lemma refresh");
  assert.equal(slice.sources.length, 1);
  assert.equal(slice.sources[0].book, "b2");
  assert.deepEqual(slice.sources[0].ref, missingRef.ref);
  assert.equal(slice.sources[0].senseId, undefined);
  assert.equal(slice.sources[0].standardLemma, undefined);
});
