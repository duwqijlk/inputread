/** Dictionary last-updated display in Discover BookDetail and revision-matched shelf backfill. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { readBookGenres } from "../src/lib/book-genres.ts";
import { listUpdatedParts, readUpdated, UPDATED_MONTH_KEYS } from "../src/lib/list-updated.ts";
import { en } from "../src/lib/i18n-en.ts";
import { zh } from "../src/lib/i18n-zh.ts";

const require = createRequire(import.meta.url);
const browseSource = readFileSync(new URL("../src/components/discover-browse.tsx", import.meta.url), "utf8");
const classicsSource = readFileSync(new URL("../src/lib/classics.ts", import.meta.url), "utf8");
const node = (tag) => ({ children, ...props }) => React.createElement(tag, props, children);

function loadBookDetail(dict, locale) {
  const t = (key, params = {}) => {
    assert.ok(key in dict, `unknown key: ${key}`);
    return dict[key].replace(/\{(\w+)\}/g, (_, k) => String(params[k]));
  };
  const stubs = {
    "@radix-ui/react-dialog": Object.fromEntries(
      ["Root", "Portal", "Overlay", "Content", "Close", "Title", "Description"].map((key) => [
        key,
        node(key === "Title" ? "h2" : "div"),
      ]),
    ),
    "lucide-react": new Proxy({}, { get: () => () => null }),
    "@/components/floating-card": { useSheetDrag() {} },
    "@/components/book-cover": { BookCover: () => null, coverLookOf: () => "book", talkCoverTone: () => "" },
    "@/lib/cover-tone": { useBookTone: () => ({}) },
    "@/lib/motion": { bump() {} },
    "@/components/ui": {
      cn: (...values) => values.filter(Boolean).join(" "),
      btn: {},
      panel: { close: "close", closeIcon: "close-icon" },
    },
    "@/lib/library-totals": { groupDigits: String },
    "@/lib/lexile": { lexileMeasure: () => "" },
    "@/lib/i18n": { useT: () => ({ locale, t }) },
    "@/lib/book-blurbs": { useBookBlurb: () => "", useBookBlurbLoading: () => false },
    "@/components/book-maintainers": { BookMaintainerList: () => null },
    "@/lib/catalog-id": { catalogRef: (catalog, id) => `${catalog}:${id}` },
    "@/lib/page-meta": { SITE: "https://test.invalid" },
    "@/lib/book-genres": { readBookGenres },
    "@/lib/list-updated": { listUpdatedParts, readUpdated, UPDATED_MONTH_KEYS },
  };
  const mod = { exports: {} };
  const js = ts.transpileModule(browseSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  new Function("module", "exports", "require", js)(mod, mod.exports, (id) => stubs[id] ?? require(id));
  return mod.exports.BookDetail;
}

const baseRow = {
  id: "death_on_the_nile",
  key: "list:death_on_the_nile",
  title: "Death on the Nile",
  author: "Agatha Christie",
  kind: "list",
  category: "novel",
  isbn: "9780062073556",
};

test("BookDetail renders clean date-only dictionary updated label alongside ISBN in EN and ZH", () => {
  const DetailEn = loadBookDetail(en, "en");
  const htmlEn = renderToStaticMarkup(
    React.createElement(DetailEn, {
      row: { ...baseRow, updated: "2026-11-24" },
      model: { state: "off", lexile: "" },
      canAdd: true,
      onClose() {},
      onAction() {},
      onOpen() {},
      onRemove() {},
    }),
  );
  assert.ok(htmlEn.includes('data-detail-updated="2026-11-24"'));
  assert.ok(htmlEn.includes("Dictionary updated 24 Nov 2026"));
  assert.ok(htmlEn.includes("ISBN 9780062073556"));
  assert.ok(htmlEn.includes("data-detail-isbn"));

  const DetailZh = loadBookDetail(zh, "zh");
  const htmlZh = renderToStaticMarkup(
    React.createElement(DetailZh, {
      row: { ...baseRow, isbn: "", updated: "2026-11-24" },
      model: { state: "off", lexile: "" },
      canAdd: true,
      onClose() {},
      onAction() {},
      onOpen() {},
      onRemove() {},
    }),
  );
  const expectedZh = zh["browse.dictUpdated"]
    .replace("{year}", "2026")
    .replace("{month}", zh["discover.month.11"])
    .replace("{day}", "24");
  assert.ok(htmlZh.includes('data-detail-updated="2026-11-24"'));
  assert.ok(htmlZh.includes(expectedZh));
  assert.doesNotMatch(htmlZh, /data-detail-isbn/, "no ISBN element when absent");
  assert.doesNotMatch(htmlZh, /\u00b7/, "no orphan separator when ISBN is absent");
});

test("BookDetail converts ISO instants to date-only without clock minutes and omits missing or invalid dates", () => {
  const DetailEn = loadBookDetail(en, "en");
  const raw = "2026-11-23T12:34:56Z";
  const parts = listUpdatedParts(raw);
  const expected = `Dictionary updated ${parts.day} ${en[UPDATED_MONTH_KEYS[parts.month - 1]]} ${parts.year}`;
  const html = renderToStaticMarkup(
    React.createElement(DetailEn, {
      row: { ...baseRow, updated: raw },
      model: { state: "off", lexile: "" },
      canAdd: true,
      onClose() {},
      onAction() {},
      onOpen() {},
      onRemove() {},
    }),
  );
  assert.ok(html.includes(`<span data-detail-updated="${raw}">${expected}</span>`), "date-only text without clock minutes");

  for (const bad of ["", undefined, "not-a-date", "2026-02-31"]) {
    const omitted = renderToStaticMarkup(
      React.createElement(DetailEn, {
        row: { ...baseRow, updated: bad },
        model: { state: "off", lexile: "" },
        canAdd: true,
        onClose() {},
        onAction() {},
        onOpen() {},
        onRemove() {},
      }),
    );
    assert.doesNotMatch(omitted, /data-detail-updated=/);
  }
});

test("planCatalogFactUpdates backfills glossaryUpdated ONLY when local installed rev matches catalog rev", () => {
  const stubs = {
    zustand: { create: () => () => ({}) },
    react: { useEffect() {}, useState: () => [new Set(), () => {}] },
    "@/lib/book-db": {},
    "@/lib/downloads": {},
    "@/lib/packs": {},
    "@/lib/word-list-catalog": {},
    "@/lib/vocab-store": {},
  };
  const mod = { exports: {} };
  const js = ts.transpileModule(classicsSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("module", "exports", "require", js)(mod, mod.exports, (id) => stubs[id] ?? require(id));
  const { planCatalogFactUpdates } = mod.exports;

  const packs = [
    {
      id: "death_on_the_nile",
      rev: "abc123456789",
      updated: "2026-11-24T00:50:00Z",
      lexile: "790L",
      isbn: "9780062073556",
      series: "",
      seriesNumber: 0,
      oldFashioned: false,
      oldFashionedReason: "",
    },
    {
      id: "hunger-games",
      rev: "new999888777",
      updated: "2026-11-23T09:55:48Z",
      lexile: "810L",
      isbn: "9780439023481",
      series: "The Hunger Games",
      seriesNumber: 1,
      oldFashioned: false,
      oldFashionedReason: "",
    },
  ];
  const records = [
    { packId: "death_on_the_nile", bookId: "b1", rev: "abc123456789" },
    { packId: "hunger-games", bookId: "b2", rev: "old111222333" },
  ];
  const books = [
    { id: "b1", lexile: "790L", isbn: "9780062073556" },
    { id: "b2", lexile: "810L", isbn: "9780439023481", series: "The Hunger Games", seriesNumber: 1, glossaryUpdated: "2026-10-01" },
  ];

  const patches = planCatalogFactUpdates(records, books, packs);
  assert.deepEqual(patches, [{ id: "b1", glossaryUpdated: "2026-11-24T00:50:00Z" }]);
});
