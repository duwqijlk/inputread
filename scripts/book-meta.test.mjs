import test from "node:test";
import assert from "node:assert/strict";
import { isbnDigits, readSeries } from "../src/lib/book-meta.ts";
import { columnRem, COLUMN_MAX, COLUMN_MIN } from "../src/lib/reader-prefs.ts";
import { loadAppModules } from "./lib/app-modules.mjs";

test("isbnDigits keeps a valid ISBN-13 and converts ISBN-10", () => {
  assert.equal(isbnDigits("978-0-141-96061-6"), "9780141960616");
  assert.equal(isbnDigits("URN:ISBN:9780141960616"), "9780141960616");
  assert.equal(isbnDigits("0-670-82439-9"), "9780670824397");
  assert.equal(isbnDigits("9780141960617"), "");
  assert.equal(isbnDigits("not an isbn"), "");
});

test("a series name can stand alone, and a number needs a name", () => {
  assert.deepEqual(readSeries("Alice", 2), { series: "Alice", seriesNumber: 2 });
  assert.deepEqual(readSeries({ name: "Wings of Fire", number: 1 }), { series: "Wings of Fire", seriesNumber: 1 });
  assert.deepEqual(readSeries("Narnia"), { series: "Narnia", seriesNumber: 0 });
  assert.deepEqual(readSeries("Alice", 0), { series: "Alice", seriesNumber: 0 });
  assert.deepEqual(readSeries({ number: 3 }), { series: "", seriesNumber: 0 });
  assert.deepEqual(readSeries("", 4), { series: "", seriesNumber: 0 });
});

test("edition match counts anchor contexts, then other snippets", async () => {
  const { editionMatch, matchPercent } = (await loadAppModules()).edition;
  const anchors = editionMatch(
    { glossary: { cat: { senses: [{ anchors: [{ context: "the cat sat" }, { context: "a missing line" }] }] } } },
    ["The cat sat on the mat."],
  );
  assert.equal(anchors.kind, "anchor");
  assert.equal(anchors.found, 1);
  assert.equal(anchors.total, 2);
  assert.equal(matchPercent(anchors), 50);
  const snippets = editionMatch(
    { paragraphs: [{ context: "the cat sat" }] },
    ["The cat sat on the mat."],
  );
  assert.equal(snippets.kind, "snippet");
  assert.equal(snippets.found, 1);
  const none = editionMatch({ glossary: {} }, ["Hello."]);
  assert.equal(none.kind, "none");
  assert.equal(matchPercent(none), 100);
});

test("indexed edition match stays exact on mid-word anchors, short snippets, boundaries and repetitive text", async () => {
  const mods = await loadAppModules();
  const { editionMatch } = mods.edition;
  const { looseText } = mods.help;
  const { includesLoose, squash } = mods.flow;

  // Build a >1024-char book with repetitive prose plus unique markers at every mod-4 alignment.
  const paragraphs = [];
  for (let i = 0; i < 60; i += 1) {
    paragraphs.push(
      `Chapter paragraph ${i}: the wardrobe stood in the spare room while Lucy looked at the snowy lamppost and the faun carried parcels.`,
    );
  }
  paragraphs.unshift("Startmarker alpha beta gamma.");
  paragraphs.push("Omega delta zeta endmarker.");
  const haystack = looseText(paragraphs.join("\n"));
  const flatHay = squash(haystack);

  // Pull exact length-8 boundary slices across all 4 mod-4 positions plus start and end of flatHay.
  const snippets = [
    flatHay.slice(0, 8),
    flatHay.slice(1, 9),
    flatHay.slice(2, 10),
    flatHay.slice(3, 11),
    flatHay.slice(flatHay.length - 8),
    flatHay.slice(flatHay.length - 9, flatHay.length - 1),
    // Mid-word cut anchors (start, end, and both ends cut inside words)
    "drobe stood in the spare room while Lucy look",
    "rried parcels",
    "mpost and the fa",
    // Glued words across line break
    "snowylamppost and thefaun",
    // Short snippets (< SQUASH_MIN): whole words match, partial sub-words must NOT match
    "wardrobe",
    "drobe",
    "lucy",
    "ucy",
    "spare",
    // Missing snippets
    "completely absent passage from another edition",
    "missing",
  ];
  // Pad past INDEX_MIN_SNIPPETS (64) with varied mid-word hits and misses.
  for (let i = 0; i < 60; i += 1) {
    snippets.push(`graph ${i} the wardrobe stood in the spare ro`);
    snippets.push(`nonexistent edition snippet number ${i} here`);
  }

  let expectedFound = 0;
  for (const snippet of snippets) {
    if (includesLoose(haystack, looseText(snippet))) expectedFound += 1;
  }

  const file = {
    glossary: {
      wardrobe: { senses: [{ anchors: snippets.map((context) => ({ context })) }] },
    },
  };
  const result = editionMatch(file, paragraphs);
  assert.equal(result.kind, "anchor");
  assert.equal(result.total, snippets.length);
  assert.equal(result.found, expectedFound);

  // Highly repetitive haystack exercises the long-chain fallback without losing matches.
  const repeated = ["aaaa ".repeat(1200) + "uniqueendphrase"];
  const repAnchors = Array.from({ length: 70 }, (_, i) => ({
    context: i % 2 === 0 ? "aaaa aaaa uniqueendphrase" : "aaaa aaaa missingtail",
  }));
  const repResult = editionMatch({ glossary: { a: { senses: [{ anchors: repAnchors }] } } }, repeated);
  assert.equal(repResult.found, 35);
  assert.equal(repResult.total, 70);
});

test("edition match handles thousands of mid-word anchors on a full-book haystack quickly", async () => {
  const { editionMatch } = (await loadAppModules()).edition;
  const paragraphs = Array.from(
    { length: 2000 },
    (_, i) =>
      `Sentence ${i} in the spare room where Lucy stepped past the fur coats into the snowy wood beside the lamppost.`,
  );
  const anchors = Array.from({ length: 6500 }, (_, i) => ({
    context: `ence ${i % 2000} in the spare room where Lucy stepped past the fur coa`,
  }));
  const t0 = performance.now();
  const result = editionMatch({ glossary: { coat: { senses: [{ anchors }] } } }, paragraphs);
  const elapsed = performance.now() - t0;
  assert.equal(result.found, 6500);
  assert.equal(result.total, 6500);
  assert.ok(elapsed < 2000, `expected <2000ms, took ${elapsed.toFixed(0)}ms`);
});

test("a saved width key still picks a column, and the slider stays in range", () => {
  assert.equal(columnRem({ width: "narrow" }), 33);
  assert.equal(columnRem({ width: "wide", column: 90 }), 90);
  assert.equal(columnRem({ column: 1 }), COLUMN_MIN);
  assert.equal(columnRem({ column: 200 }), COLUMN_MAX);
});

test("a classic synced from another device is matched to its catalog row by title and author", async () => {
  const { matchWordListPack } = await import("../src/lib/book-meta.ts");
  // The shape of the public-books catalog: a classic has no pack record on a phone that only synced it.
  const classics = [
    { id: "treasure-island", title: "Treasure Island", author: "Robert Louis Stevenson", isbn: "" },
    { id: "alice", title: "Alice's Adventures in Wonderland", author: "Lewis Carroll", isbn: "" },
  ];
  const synced = { title: "Alice's Adventures in Wonderland", author: "Lewis Carroll", isbn: "" };
  assert.equal(matchWordListPack(classics, synced)?.id, "alice");
  assert.equal(matchWordListPack(classics, { title: "Alice's Adventures in Wonderland", author: "Someone Else", isbn: "" }), null, "another author is another book");
});
