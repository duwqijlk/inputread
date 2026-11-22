/**
 * How much of a word list's own book text is in an EPUB the reader supplied.
 * Anchor `context` snippets are counted. When a list has none, paragraph and
 * sentence `context` snippets are used instead: they are the same kind of quote.
 */
import { looseText } from "@/lib/help-match";
import { squash, SQUASH_MIN } from "@/lib/flow-text";

export type SnippetSource = {
  glossary?: Record<string, { senses?: Array<{ anchors?: Array<{ context?: string }> }> }>;
  paragraphs?: Array<{ context?: string }>;
  sentences?: Array<{ context?: string }>;
};

export type EditionMatch = {
  found: number;
  total: number;
  /** 0–1. 1 when there is nothing to compare. */
  rate: number;
  kind: "anchor" | "snippet" | "none";
};

/** Below this, the EPUB is treated as a different edition. */
export const EDITION_MATCH_OK = 0.8;

function contexts(rows: Array<{ context?: string }> | undefined): string[] {
  const out: string[] = [];
  for (const row of rows ?? []) {
    const text = row.context?.trim();
    if (text) out.push(text);
  }
  return out;
}

export function collectSnippets(file: SnippetSource): { kind: EditionMatch["kind"]; snippets: string[] } {
  const anchors: string[] = [];
  for (const entry of Object.values(file.glossary ?? {})) {
    for (const sense of entry.senses ?? []) anchors.push(...contexts(sense.anchors));
  }
  if (anchors.length > 0) return { kind: "anchor", snippets: anchors };
  const extra = [...contexts(file.paragraphs), ...contexts(file.sentences)];
  if (extra.length > 0) return { kind: "snippet", snippets: extra };
  return { kind: "none", snippets: [] };
}

const STRIDE = 4;
const GRAM = 5; // STRIDE + GRAM - 1 === 8 <= SQUASH_MIN
const MAX_CHAIN = 512;
const INDEX_MIN_SNIPPETS = 64;
const INDEX_MIN_HAYSTACK = 1024;

type FlatIndex = {
  text: string;
  head: Int32Array;
  next: Int32Array;
  mask: number;
};

function hash5(text: string, at: number, mask: number): number {
  let h = 2166136261;
  h = Math.imul(h ^ text.charCodeAt(at), 16777619);
  h = Math.imul(h ^ text.charCodeAt(at + 1), 16777619);
  h = Math.imul(h ^ text.charCodeAt(at + 2), 16777619);
  h = Math.imul(h ^ text.charCodeAt(at + 3), 16777619);
  h = Math.imul(h ^ text.charCodeAt(at + 4), 16777619);
  return (h ^ (h >>> 16)) & mask;
}

/**
 * Stride-4 5-character index over the squashed book text.
 * Any match of length >= 8 (`STRIDE + GRAM - 1`) covers at least one 5-character window
 * starting at a multiple of 4 (`p + r`, `0 <= r < 4`), so checking those four alignments
 * finds every exact match with zero false positives and zero false negatives.
 */
function buildFlatIndex(text: string): FlatIndex {
  const slots = text.length >= GRAM ? Math.floor((text.length - GRAM) / STRIDE) + 1 : 0;
  let bits = 12;
  while (1 << bits < slots * 2 && bits < 20) bits += 1;
  const mask = (1 << bits) - 1;
  const head = new Int32Array(mask + 1);
  for (let i = 0; i < head.length; i += 1) head[i] = -1;
  const next = new Int32Array(slots);
  for (let s = 0; s < slots; s += 1) {
    const h = hash5(text, s * STRIDE, mask);
    next[s] = head[h] ?? -1;
    head[h] = s;
  }
  return { text, head, next, mask };
}

function matchesAt(hay: string, pos: number, needle: string): boolean {
  if (pos < 0 || pos + needle.length > hay.length) return false;
  for (let i = 0; i < needle.length; i += 1) {
    if (hay.charCodeAt(pos + i) !== needle.charCodeAt(i)) return false;
  }
  return true;
}

function flatIndexHas(index: FlatIndex, flat: string): boolean {
  const { text, head, next, mask } = index;
  for (let r = 0; r < STRIDE; r += 1) {
    const h = hash5(flat, r, mask);
    let slot = head[h] ?? -1;
    let steps = 0;
    while (slot >= 0) {
      if (matchesAt(text, slot * STRIDE - r, flat)) return true;
      slot = next[slot] ?? -1;
      steps += 1;
      if (steps >= MAX_CHAIN) return text.indexOf(flat) >= 0;
    }
  }
  return false;
}

/** Share of the list's snippets found in the book's paragraphs. */
export function editionMatch(file: SnippetSource, paragraphs: readonly string[]): EditionMatch {
  const { kind, snippets } = collectSnippets(file);
  if (snippets.length === 0) return { found: 0, total: 0, rate: 1, kind: "none" };
  const haystack = looseText(paragraphs.join("\n"));
  // Normalise the whole book once: thousands of mid-word anchors used to re-run `squash(haystack)`
  // on every miss and freeze the main thread while checking large word lists.
  const padded = ` ${haystack} `;
  const useIndex =
    SQUASH_MIN >= STRIDE + GRAM - 1 &&
    snippets.length >= INDEX_MIN_SNIPPETS &&
    haystack.length >= INDEX_MIN_HAYSTACK;
  let flatHaystack: string | null = null;
  let flatIndex: FlatIndex | null = null;
  let found = 0;
  for (const snippet of snippets) {
    const needle = looseText(snippet);
    if (needle === "") continue;
    const flat = squash(needle);
    if (flat.length >= SQUASH_MIN) {
      // Every whole-word match in `haystack` is also a substring after removing spaces, so the
      // squashed check alone is equivalent whenever `flat.length >= SQUASH_MIN`.
      if (useIndex) {
        if (flatIndex === null) flatIndex = buildFlatIndex(squash(haystack));
        if (flatIndexHas(flatIndex, flat)) found += 1;
      } else {
        if (flatHaystack === null) flatHaystack = squash(haystack);
        if (flatHaystack.indexOf(flat) >= 0) found += 1;
      }
    } else if (padded.indexOf(` ${needle} `) >= 0) {
      found += 1;
    }
  }
  return { found, total: snippets.length, rate: found / snippets.length, kind };
}

/** Whole percent, 0–100. */
export function matchPercent(match: EditionMatch): number {
  if (match.kind === "none" || match.total === 0) return 100;
  return Math.round(match.rate * 100);
}
