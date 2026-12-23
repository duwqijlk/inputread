import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import ts from "typescript";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";

const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../src/components/word-card.tsx", import.meta.url), "utf8");
const received = { community: null, panel: null };
const icon = () => React.createElement("svg");
const stubs = {
  "lucide-react": { Heart: icon, Image: icon, Menu: icon, Sparkles: icon, X: icon },
  "@/assets/merriam-webster-logo.png": "logo.png",
  "@/lib/glossary-format": { countSurface: (word) => word.toLowerCase() },
  "@/lib/standard-dictionary": {
    lookupStandardWord: async () => null,
    lookupStandardLemma: async () => null,
    peekStandardLemma: () => null,
    peekStandardWord: () => null,
  },
  "@/lib/dictionary-positions": { dictionaryPosition: async () => null, mappedPosition: async () => null, positionKey: async () => null },
  "@/lib/dictionary-choices": { useDictionaryChoices: () => ({ vote: { eligibility: "unavailable", selectedId: null, pending: false }, onVote() {} }) },
  "@/lib/i18n": { useT: () => ({ t: (key) => key }) },
  "@/lib/lookup-links": { LOOKUP_SITES: ["longman", "webster", "images"], lookupUrl: (site, word) => `https://example.invalid/${site}/${word}` },
  "@/lib/text": { surfaceOffset: () => 0 },
  "@/components/floating-card": { FloatingAside: ({ children }) => React.createElement("aside", { "data-word-card": true }, children) },
  "@/components/help-panels": { SentenceHint: () => null },
  "@/components/side-panel": { SIDE_PANEL: "" },
  "@/components/ui": { cn: (...parts) => parts.filter(Boolean).join(" "), SpeakButton: () => null, panel: { close: "close", closeIcon: "close-icon" } },
  "@/components/credit-line": { CreditLine: () => null },
  "@/components/word-feedback": { WordMeaning: (props) => { received.community = props; return React.createElement("div", { "data-test-community": true }, props.meaning); } },
  "@/components/word-sense-panel": { WordSensePanel: (props) => { received.panel = props; const [tab, setTab] = React.useState("recommended"); return React.createElement("button", { "data-test-panel": true, onClick: () => setTab("dictionary") }, tab); } },
  "@/components/word-ipa": { WordIpa: () => null },
  "@/components/word-lookup-menu": { WordLookupMenu: ({ word, open, onOpenChange }) => React.createElement("div", null,
    React.createElement("button", { "data-word-more": true, "aria-expanded": open, onClick: () => onOpenChange(!open) }),
    open ? React.createElement("nav", { "data-word-lookup-menu": true }, ...["longman", "webster", "images"].map(site => React.createElement("a", { key: site, "data-lookup": site, href: `https://example.invalid/${site}/${word}` }))) : null) },
  "virtual:local-ipa-data": { version: "test" },
};
const module = { exports: {} };
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
new Function("module", "exports", "require", js)(module, module.exports, (id) => {
  if (Object.hasOwn(stubs, id)) return stubs[id];
  assert.ok(["react", "react/jsx-runtime"].includes(id), `Unexpected dependency ${id}`);
  return require(id);
});
const { WordCard } = module.exports;

test("real WordCard retains community identity and accepts a typed sense panel", async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: "https://test.invalid" });
  const originals = new Map();
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const container = document.querySelector("#root");
  const root = createRoot(container);
  const state = { surface: "banks", key: "bank", pos: "noun", meaning: "A river side.", whyHard: "", sentence: "We sat on the bank.", ready: true, status: "ready", credit: "reader123456", senseIndex: 2, occurrence: 4, paragraph: 7, chapter: 3, glossaryRev: "book-revision" };
  const base = { state, saved: false, phrase: null, targetMode: "word", phrasePending: false, onTargetChange() {}, selectionId: 1, canSave: true, bookId: "device-book", catalogId: "word-lists:public-book", chapter: 3, noList: false, anchor: null, onClose() {}, onToggle() {} };
  const render = async (props = {}) => { received.community = received.panel = null; await act(async () => root.render(React.createElement(WordCard, { ...base, ...props }))); };
  const click = async (element) => act(async () => element.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })));
  try {
    await render();
    assert.ok(container.textContent.includes("card.senses.signed"), "credited word renders signed layer header");
    assert.equal(received.community.credit, state.credit);
    assert.equal(received.community.meaning, state.meaning);
    await render({ state: { ...state, credit: undefined } });
    assert.ok(container.textContent.includes("card.senses.community"), "uncredited word renders community layer header");
    await render();
    assert.equal(received.community.target.senseIndex, 2, "legacy index remains feedback evidence, not a standard ID");
    assert.equal(received.community.target.catalogId, base.catalogId);
    assert.equal(received.community.target.occurrence, 4);
    assert.equal(received.community.target.paragraph, 7);
    assert.equal(container.querySelector("[data-word-footer]"), null);
    assert.equal(container.querySelector("[data-word-lookup-menu]"), null);
    await click(container.querySelector("[data-word-more]"));
    assert.ok(container.querySelector("[data-word-lookup-menu]"));
    assert.equal(container.querySelectorAll("[data-lookup]").length, 3);
    await render({ selectionId: 2 });
    assert.equal(container.querySelector("[data-word-lookup-menu]"), null);

    const phrase = { key: "river bank", matched: "river bank", entry: { meaning: "Land beside a river.", pos: "noun", credit: "phrase123456" } };
    await render({ phrase, targetMode: "phrase" });
    assert.equal(received.community.credit, phrase.entry.credit);
    assert.equal(received.community.part, "phrase-meaning");
    assert.equal(received.community.target.senseIndex, -1);
    assert.equal(received.community.target.word, phrase.key);

    await render({ state: { ...state, meaning: "", ready: false, status: "unknown", credit: undefined } });
    assert.ok(!container.textContent.includes("card.senses.community"));
    assert.equal(received.community.missing, true);
    assert.equal(received.community.credit, undefined);

    const panel = { resolution: { kind: "mapped", sense: { id: "test-existing-sense", pos: "noun", meaning: "A river side." } }, vote: { eligibility: "verified", selectedId: null, pending: false }, onVote() {}, onWrite() {} };
    await render({ sensePanel: panel });
    assert.equal(received.community, null, "no duplicate legacy/community body");
    assert.equal(received.panel.resolution, panel.resolution);
    await click(container.querySelector("[data-test-panel]"));
    assert.equal(container.querySelector("[data-test-panel]").textContent, "dictionary");
    await render({ sensePanel: panel, selectionId: 3 });
    assert.equal(container.querySelector("[data-test-panel]").textContent, "recommended", "new selection remounts view state");
    await render({ compactLookups: false });
    assert.ok(container.querySelector("[data-word-footer]"), "explicit old footer remains supported");

    const pending = new Map(); const lookups = []; const partials = new Map();
    stubs["@/lib/standard-dictionary"].lookupStandardWord = (word, partial) => {
      lookups.push(word); partials.set(word, partial);
      return new Promise(resolve => pending.set(word, resolve));
    };
    await render({ state: { ...state, surface: "Bank", key: "bank" }, selectionId: 10 });
    assert.equal(lookups.at(-1), "Bank", "query exact book spelling, never the legacy lowercase key");
    assert.equal(container.querySelector("h2").textContent, "Bank");
    const bankResult = { kind: "unmapped", senses: [{ id: "bank-existing", pos: "n", meaning: "Bank meaning" }] };
    await act(async () => partials.get('Bank')(bankResult));
    assert.equal(received.panel.resolution, bankResult, 'base senses draw before the final enrichment resolves');
    await act(async () => pending.get("Bank")(bankResult));
    assert.equal(received.panel.resolution, bankResult);
    assert.equal(received.panel.vote.eligibility, "unavailable");
    assert.ok(received.panel.communityContent);
    await render({ state: { ...state, surface: "London", key: "london" }, selectionId: 11 });
    assert.equal(container.querySelector("[data-test-panel]"), null, "old result never renders for the new target");
    await render({ state: { ...state, surface: "Us", key: "us" }, selectionId: 12 });
    await act(async () => partials.get('London')({ kind: 'unmapped', senses: [{ id: 'late-partial', pos: 'n', meaning: 'Late meaning' }] }));
    assert.equal(container.querySelector('[data-test-panel]'), null, 'late partial from prior target cannot flash');
    await act(async () => pending.get("London")({ kind: "unmapped", senses: [{ id: "london-existing", pos: "n", meaning: "London meaning" }] }));
    assert.equal(container.querySelector("[data-test-panel]"), null, "late previous response is ignored");
    await act(async () => pending.get("Us")({ kind: "ambiguous" }));
    assert.equal(container.querySelector("[data-dictionary-status]").textContent, "card.senses.ambiguous");
    assert.equal(container.querySelector("[data-test-panel]"), null);
    await render({ state: { ...state, surface: "BANK", key: "bank", meaning: "", ready: false, status: "unknown" }, selectionId: 13 });
    await act(async () => pending.get("BANK")(bankResult));
    assert.ok(received.panel.communityEditor, "unknown words retain real missing-meaning feedback");

    // Anti-jitter regression: when positionParagraphs + positionOffset are present (real catalog
    // books), wait for mappedPosition before mounting WordSensePanel so the card never flashes
    // temporary unmapped tabs/candidates and then collapses once the mapped sense arrives.
    let resolvePos;
    let resolveMap;
    stubs["@/lib/dictionary-positions"].dictionaryPosition = () => new Promise(r => { resolvePos = r; });
    stubs["@/lib/dictionary-positions"].mappedPosition = () => new Promise(r => { resolveMap = r; });
    const mappedResult = { kind: "unmapped", senses: [{ id: "bank-mapped-1", pos: "noun", meaning: "Mapped river edge", source: { lemma: "bank", release: "oewn-test" } }] };
    await render({
      state: { ...state, surface: "bank", key: "bank", positionParagraphs: ["We sat on the bank."], positionOffset: 14 },
      selectionId: 14,
    });
    await act(async () => pending.get("bank")(mappedResult));
    assert.equal(container.querySelector("[data-test-panel]"), null, "does not flash unmapped panel before position mapping settles");
    await act(async () => {
      resolvePos({ paragraphIndex: 0, offset: 14, surface: "bank" });
      for (let i = 0; i < 4 && !resolveMap; i += 1) await Promise.resolve();
      resolveMap({ lemma: "bank", senseId: "bank-mapped-1" });
    });
    assert.ok(container.querySelector("[data-test-panel]"), "mounts panel once position mapping settles");
    assert.equal(received.panel.resolution.kind, "mapped", "goes straight to mapped resolution without flashing unmapped");

    // Regression: irregular OEWN fallback ("ran" -> "run") passes senseId/standardLemma/positionKey
    // to resolveSaved, onToggle, and renders recall strips with + Save sentence cleanly.
    const posKeyCh1 = "a".repeat(64);
    const runResult = {
      kind: "unmapped",
      senses: [{ id: "oewn-run-v", pos: "verb", meaning: "Move fast by using one's feet.", source: { lemma: "run", release: "oewn-test" } }],
    };
    stubs["@/lib/dictionary-positions"].dictionaryPosition = async () => ({ paragraphIndex: 0, offset: 4, surface: "ran" });
    stubs["@/lib/dictionary-positions"].mappedPosition = async () => ({ lemma: "run", senseId: "oewn-run-v", positionKey: posKeyCh1 });
    let lastResolvedArg = null;
    let toggled = null;
    let addedSentence = null;
    let fakeStatus = { saved: false, status: "none" };
    await render({
      state: {
        ...state,
        surface: "ran",
        key: "ran",
        meaning: "",
        pos: "",
        ready: false,
        status: "unknown",
        positionParagraphs: ["She ran down the hall."],
        positionOffset: 4,
      },
      canSave: false,
      selectionId: 20,
      resolveSaved: (payload) => {
        lastResolvedArg = payload;
        return fakeStatus;
      },
      onToggle: (fallback, info) => {
        toggled = { fallback, info };
      },
      onAddSentence: (payload, info) => {
        addedSentence = { payload, info };
      },
    });
    await act(async () => pending.get("ran")(runResult));
    assert.equal(lastResolvedArg.lemma, "run");
    assert.equal(lastResolvedArg.senseId, "oewn-run-v");
    assert.equal(lastResolvedArg.standardLemma, "run");
    assert.equal(lastResolvedArg.positionKey, posKeyCh1);
    assert.equal(lastResolvedArg.fallbackOnly, true);
    const saveBtn = container.querySelector("[data-word-save]");
    assert.equal(saveBtn.disabled, false, "irregular OEWN fallback enables Heart");
    assert.equal(saveBtn.getAttribute("aria-pressed"), "false");
    await click(saveBtn);
    assert.equal(toggled.fallback.lemma, "run");
    assert.equal(toggled.fallback.senseId, "oewn-run-v");
    assert.equal(toggled.info.status, "none");

    // Same sense already saved in Ch 1 -> outline Heart (per-position save), history tab shows Ch 1 without duplicate button
    fakeStatus = { saved: false, status: "saved-in-book", cardId: "card-run", recallScope: "chapter", recallLabel: "Chapter 1" };
    let lastHistoryQuery = null;
    const renderHistory = (query) => {
      lastHistoryQuery = query;
      return { count: 1, content: React.createElement("div", { "data-test-history": query.senseId }) };
    };
    await render({
      state: {
        ...state,
        surface: "ran",
        key: "ran",
        meaning: "",
        pos: "",
        ready: false,
        status: "unknown",
        positionParagraphs: ["She ran down the hall."],
        positionOffset: 4,
      },
      canSave: false,
      selectionId: 20,
      resolveSaved: () => fakeStatus,
      renderHistory,
      onToggle: (fallback, info) => {
        toggled = { fallback, info };
      },
    });
    assert.equal(container.querySelector("[data-word-save]").getAttribute("aria-pressed"), "false");
    assert.equal(container.querySelector("[data-word-recall]"), null, "legacy inline recall strip is replaced by history tab");
    assert.equal(lastHistoryQuery.senseId, "oewn-run-v");
    assert.equal(lastHistoryQuery.onAddSentence, undefined, "same-book new occurrence uses main Heart rather than duplicate button");
    assert.equal(received.panel.history.count, 1);
    toggled = null;
    await click(container.querySelector("[data-word-save]"));
    assert.equal(toggled.fallback.senseId, "oewn-run-v");
    assert.equal(toggled.info.status, "saved-in-book");
    assert.equal(toggled.info.cardId, "card-run");

    // Same sense saved in another book & mastered -> outline Heart (per-book isolation), no duplicate add-sentence action
    fakeStatus = { saved: false, status: "saved-other-book", cardId: "card-run", recallScope: "book", recallLabel: "Alice", mastered: true };
    lastHistoryQuery = null;
    await render({
      state: {
        ...state,
        surface: "ran",
        key: "ran",
        meaning: "",
        pos: "",
        ready: false,
        status: "unknown",
        positionParagraphs: ["She ran down the hall."],
        positionOffset: 4,
      },
      canSave: false,
      selectionId: 20,
      resolveSaved: () => fakeStatus,
      renderHistory,
      onToggle: () => {},
      onAddSentence: () => {},
    });
    assert.equal(container.querySelector("[data-word-save]").getAttribute("aria-pressed"), "false");
    assert.equal(container.querySelector("[data-word-recall]"), null);
    assert.equal(lastHistoryQuery.senseId, "oewn-run-v");
    assert.equal(lastHistoryQuery.onAddSentence, undefined, "other-book recall uses main Heart rather than duplicate button");
    assert.equal(received.panel.history.count, 1);

    // Unmapped word with no vote -> renderHistory is NOT invoked with senses[0] fallback
    lastHistoryQuery = null;
    stubs["@/lib/dictionary-positions"].mappedPosition = async () => null;
    await render({
      state: {
        ...state,
        surface: "school",
        key: "school",
        meaning: "",
        pos: "",
        ready: false,
        status: "unknown",
      },
      canSave: false,
      selectionId: 21,
      resolveSaved: () => ({ saved: false, status: "none" }),
      renderHistory,
    });
    await act(async () => pending.get("school")({
      kind: "unmapped",
      senses: [{ id: "oewn-school-building", pos: "noun", meaning: "An educational institution." }],
    }));
    assert.equal(lastHistoryQuery, null, "unconfirmed senses[0] fallback must never query saved history");
    assert.equal(received.panel.history, undefined);

    // Frame-0 simultaneous community + standard render when chapter mapping & lemma cache are prewarmed
    const prewarmedMapping = {
      chapterSha256: "a".repeat(64),
      paragraphIndex: 0,
      paragraphSha256: "b".repeat(64),
      offset: 4,
      surface: "sprang",
      positionKey: "c".repeat(64),
      senseId: "oewn-spring-v",
      lemma: "spring",
      release: "oewn-test",
      reviewedAt: 1,
    };
    const prewarmedEntry = {
      kind: "unmapped",
      senses: [{ id: "oewn-spring-v", pos: "verb", meaning: "Leap forward suddenly.", source: { lemma: "spring", release: "oewn-test" } }],
    };
    let wordLookupsOnHotHit = 0;
    let lemmaLookupsOnHotHit = 0;
    let posCallsOnHotHit = 0;
    stubs["@/lib/standard-dictionary"].peekStandardLemma = (lemma) => (lemma === "spring" ? prewarmedEntry : null);
    stubs["@/lib/standard-dictionary"].lookupStandardLemma = async () => { lemmaLookupsOnHotHit += 1; return prewarmedEntry; };
    stubs["@/lib/standard-dictionary"].lookupStandardWord = async () => { wordLookupsOnHotHit += 1; return prewarmedEntry; };
    stubs["@/lib/dictionary-positions"].dictionaryPosition = async () => { posCallsOnHotHit += 1; return null; };
    await render({
      state: {
        ...state,
        surface: "sprang",
        key: "spring",
        meaning: "Leap suddenly.",
        pos: "verb",
        ready: true,
        status: "ready",
        positionParagraphs: ["She sprang across the room."],
        positionOffset: 4,
        positionMapping: prewarmedMapping,
      },
      selectionId: 30,
    });
    assert.ok(container.querySelector("[data-test-panel]"), "prewarmed mapped word mounts WordSensePanel on frame 0");
    assert.equal(received.panel.resolution.kind, "mapped");
    assert.equal(received.panel.resolution.sense.id, "oewn-spring-v");
    assert.ok(received.panel.communityContent, "community explanation renders together with standard sense");
    assert.equal(container.querySelector("[data-standard-loading]"), null, "no loading skeleton when prewarmed");
    assert.equal(wordLookupsOnHotHit, 0, "skips surface lookup when fresh lemma cache hits");
    assert.equal(lemmaLookupsOnHotHit, 0, "skips network when fresh lemma cache hits");
    assert.equal(posCallsOnHotHit, 0, "skips async SHA-256 when chapter mapping is already known");

    // Cold mapped tap renders stable standard placeholder and fetches lemma directly (no surface lookup)
    let resolveColdLemma;
    let coldLemmaCalls = 0;
    let coldSurfaceCalls = 0;
    stubs["@/lib/standard-dictionary"].peekStandardLemma = () => null;
    stubs["@/lib/standard-dictionary"].lookupStandardLemma = (lemma) => {
      coldLemmaCalls += 1;
      assert.equal(lemma, "spring");
      return new Promise((resolve) => { resolveColdLemma = resolve; });
    };
    stubs["@/lib/standard-dictionary"].lookupStandardWord = async () => { coldSurfaceCalls += 1; return null; };
    await render({
      state: {
        ...state,
        surface: "sprang",
        key: "spring",
        meaning: "Leap suddenly.",
        pos: "verb",
        ready: true,
        status: "ready",
        positionParagraphs: ["She sprang across the room."],
        positionOffset: 4,
        positionMapping: prewarmedMapping,
      },
      selectionId: 31,
    });
    assert.ok(container.querySelector("[data-community-explanation]"), "shows community meaning immediately");
    assert.ok(container.querySelector("[data-standard-loading]"), "reserves standard section height on cold mapped tap");
    assert.equal(coldLemmaCalls, 1);
    assert.equal(coldSurfaceCalls, 0);
    await act(async () => resolveColdLemma(prewarmedEntry));
    assert.equal(container.querySelector("[data-standard-loading]"), null);
    assert.equal(received.panel.resolution.kind, "mapped");
    assert.equal(received.panel.resolution.sense.meaning, "Leap forward suddenly.");

    // SWR stale hit renders immediately on frame 0 and refreshes seamlessly in background
    const staleEntry = {
      kind: "unmapped",
      senses: [{ id: "oewn-spring-v", pos: "verb", meaning: "Old cached gloss.", source: { lemma: "spring", release: "oewn-test" } }],
    };
    const freshEntry = {
      kind: "unmapped",
      senses: [{ id: "oewn-spring-v", pos: "verb", meaning: "Updated R2 gloss.", source: { lemma: "spring", release: "oewn-test" } }],
    };
    let resolveSwr;
    stubs["@/lib/standard-dictionary"].peekStandardLemma = (lemma, opts) =>
      lemma === "spring" && opts?.allowStale ? staleEntry : null;
    stubs["@/lib/standard-dictionary"].lookupStandardLemma = () =>
      new Promise((resolve) => { resolveSwr = resolve; });
    await render({
      state: {
        ...state,
        surface: "sprang",
        key: "spring",
        meaning: "Leap suddenly.",
        pos: "verb",
        ready: true,
        status: "ready",
        positionParagraphs: ["She sprang across the room."],
        positionOffset: 4,
        positionMapping: prewarmedMapping,
      },
      selectionId: 32,
    });
    assert.equal(received.panel.resolution.kind, "mapped");
    assert.equal(received.panel.resolution.sense.meaning, "Old cached gloss.");
    assert.equal(container.querySelector("[data-standard-loading]"), null);
    await act(async () => resolveSwr(freshEntry));
    assert.equal(received.panel.resolution.sense.meaning, "Updated R2 gloss.");

    // Regression: V2 preResolvedMapping omits positionKey on the wire; WordCard lazily hashes positionKey
    // without calling dictionaryPosition or flashing a loading state, and passes it to resolveSaved/onToggle.
    const v2PosKey = "e".repeat(64);
    const v2MappingNoKey = {
      chapterSha256: "a".repeat(64),
      paragraphIndex: 2,
      paragraphSha256: "b".repeat(64),
      offset: 31,
      surface: "indignantly",
      senseId: "oewn-indignantly-r",
      lemma: "indignantly",
      release: "oewn-test",
      reviewedAt: 1,
    };
    const indEntry = {
      kind: "unmapped",
      senses: [{ id: "oewn-indignantly-r", pos: "adverb", meaning: "In an angry way because something seems unfair.", source: { lemma: "indignantly", release: "oewn-test" } }],
    };
    let v2PosCalls = 0;
    let v2KeyCalls = 0;
    let v2SeenPayload = null;
    stubs["@/lib/standard-dictionary"].peekStandardLemma = (lemma) => (lemma === "indignantly" ? indEntry : null);
    stubs["@/lib/dictionary-positions"].dictionaryPosition = async () => { v2PosCalls += 1; return null; };
    stubs["@/lib/dictionary-positions"].positionKey = async () => { v2KeyCalls += 1; return v2PosKey; };
    await render({
      state: {
        ...state,
        surface: "indignantly",
        key: "indignantly",
        meaning: "In an angry way.",
        pos: "adverb",
        ready: true,
        status: "ready",
        positionParagraphs: ["“No, I haven’t,” said Digory indignantly."],
        positionOffset: 29,
        positionMapping: v2MappingNoKey,
      },
      selectionId: 33,
      resolveSaved: (payload) => {
        v2SeenPayload = payload;
        return { saved: false, status: "saved-in-book", cardId: "card-ind" };
      },
      onToggle: (fallback, info) => {
        toggled = { fallback, info };
      },
    });
    assert.equal(v2PosCalls, 0, "V2 preResolvedMapping skips full-chapter dictionaryPosition");
    assert.equal(v2KeyCalls, 1, "lazily hashes exact positionKey for V2 mapping");
    assert.equal(v2SeenPayload.positionKey, v2PosKey, "passes resolved V2 positionKey into resolveSaved");
    assert.equal(container.querySelector("[data-word-save]").getAttribute("aria-pressed"), "false");
    toggled = null;
    await click(container.querySelector("[data-word-save]"));
    assert.equal(toggled.fallback.positionKey, v2PosKey, "saves exact V2 positionKey on Heart click");
    assert.equal(toggled.info.cardId, "card-ind");
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of originals) descriptor ? Object.defineProperty(globalThis, key, descriptor) : delete globalThis[key];
  }
});
