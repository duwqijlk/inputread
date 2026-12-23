/**
 * The global wordbook: one list of saved words across every book.
 *
 * A word is one card (one place in the spaced-repetition schedule, `srs.ts`, unchanged). Where it was met is a
 * list of sources, one per book (and sentence) it was saved from. Two saves of the same lemma become one card
 * with both sources. Pure: no store, no DOM. Used by the store, by the one-time migration of per-book data, by the
 * sync merge and by the tests.
 */
import { anchorFits, normalizeQuote } from "./position.ts";
import { bookSyncKey, sourceKey, wordCardKey } from "./sync-merge.ts";
import { isDue, type GlossPoint, type VocabEntry, type WordSource } from "./vocab-model.ts";

/** A word keeps at most this many sources. The newest ones stay. */
export const MAX_SOURCES = 12;

export const lemmaKey = (lemma: string): string => lemma.trim().toLowerCase();

export { sourceKey, wordCardKey };

export const hasSourceFrom = (word: Pick<VocabEntry, "sources">, bookKey: string): boolean =>
  word.sources.some((source) => source.book === bookKey);

export function wordsFromBook<T extends Pick<VocabEntry, "sources">>(words: readonly T[], bookKey: string): T[] {
  return words.filter((word) => hasSourceFrom(word, bookKey));
}

/** Count saved words and due words per `bookSyncKey` in one pass across the wordbook. */
export function countsByBookKey(
  words: readonly Pick<VocabEntry, "sources" | "stage" | "dueAt">[],
  now = Date.now(),
): Map<string, { words: number; due: number }> {
  const counts = new Map<string, { words: number; due: number }>();
  for (const word of words) {
    const due = isDue(word as VocabEntry, now);
    if (word.sources.length === 1) {
      const key = word.sources[0]!.book;
      const entry = counts.get(key);
      if (entry) {
        entry.words += 1;
        if (due) entry.due += 1;
      } else {
        counts.set(key, { words: 1, due: due ? 1 : 0 });
      }
      continue;
    }
    const seen = new Set<string>();
    for (const source of word.sources) {
      if (seen.has(source.book)) continue;
      seen.add(source.book);
      const entry = counts.get(source.book);
      if (entry) {
        entry.words += 1;
        if (due) entry.due += 1;
      } else {
        counts.set(source.book, { words: 1, due: due ? 1 : 0 });
      }
    }
  }
  return counts;
}

/** How much a source tells: a stored place and a chapter are worth more than a bare sentence. */
function detail(source: WordSource): number {
  return (source.at ? 2 : 0) + (source.chapter !== undefined ? 1 : 0) + (source.chapterTitle ? 1 : 0);
}

/** Keep a sense that only one of the two copies stored. A word-list pointer does not take a copied meaning. */
function withSense(winner: WordSource, other: WordSource | undefined): WordSource {
  if (!other) return winner;
  const next = { ...winner };
  if (!next.sentence?.trim() && other.sentence?.trim()) next.sentence = other.sentence;
  if (!next.pos && other.pos) next.pos = other.pos;
  if (!next.senseId && other.senseId) next.senseId = other.senseId;
  if (!next.standardLemma && other.standardLemma) next.standardLemma = other.standardLemma;
  if (!next.positionKey && other.positionKey) next.positionKey = other.positionKey;
  if (winner.ref) return next;
  if (!next.meaning && other.meaning) next.meaning = other.meaning;
  return next;
}

/** Union of two source lists. The same save (see `sourceKey`) keeps the more detailed copy. Oldest first. */
export function mergeSources(a: readonly WordSource[], b: readonly WordSource[], cap = MAX_SOURCES): WordSource[] {
  const map = new Map<string, WordSource>();
  for (const source of [...a, ...b]) {
    const key = sourceKey(source);
    const prior = map.get(key);
    if (!prior || detail(source) > detail(prior)) {
      map.set(key, withSense(prior ? { ...source, savedAt: Math.min(source.savedAt, prior.savedAt) } : source, prior));
    } else {
      const next = withSense(prior, source);
      if (source.savedAt < prior.savedAt) next.savedAt = source.savedAt;
      map.set(key, next);
    }
  }
  const list = [...map.values()].sort((x, y) => x.savedAt - y.savedAt);
  return list.length > cap ? list.slice(list.length - cap) : list;
}

/** Which of two cards of one word has the review state worth keeping: more reviews, then a later stage, then newer. */
export function betterCard<T extends Pick<VocabEntry, "reps" | "stage" | "lastReviewedAt" | "createdAt">>(a: T, b: T): T {
  if (a.reps !== b.reps) return a.reps > b.reps ? a : b;
  if (a.stage !== b.stage) return a.stage > b.stage ? a : b;
  const ra = a.lastReviewedAt ?? 0;
  const rb = b.lastReviewedAt ?? 0;
  if (ra !== rb) return ra > rb ? a : b;
  return a.createdAt <= b.createdAt ? a : b;
}

/** Two cards of one word become one: the better review state, every source, the earliest save date. */
export function mergeCards(a: VocabEntry, b: VocabEntry): VocabEntry {
  const winner = betterCard(a, b);
  const other = winner === a ? b : a;
  const sources = mergeSources(a.sources, b.sources);
  const merged: VocabEntry = {
    ...winner,
    sources,
    createdAt: Math.min(a.createdAt, b.createdAt),
  };
  if (!merged.sentence && other.sentence) merged.sentence = other.sentence;
  if (!merged.bookId && other.bookId) merged.bookId = other.bookId;
  const seen = Math.max(a.seen ?? 0, b.seen ?? 0);
  if (seen > 0) merged.seen = seen;
  return merged;
}

type BookLike = { id: string; title: string; author: string };

/** The source that an old per-book card stands for. */
export function legacySource(word: VocabEntry, book: BookLike | undefined): WordSource {
  const bookId = word.bookId ?? "";
  return {
    book: book ? bookSyncKey(book) : bookSyncKey({ id: bookId, title: "", author: "" }),
    title: book?.title ?? "",
    author: book?.author ?? "",
    sentence: word.sentence,
    surface: word.surface,
    savedAt: word.createdAt,
  };
}

/**
 * Per-book cards (the old shape: `bookId`, no `sources`) become one global list. Cards of the same lemma from
 * different books are merged by `mergeCards`, so no review state is lost beyond keeping the better one, and every
 * book stays a source. Cards that already have sources pass through. Safe to run again on its own output.
 */
export function migrateWords(
  words: ReadonlyArray<Omit<VocabEntry, "sources"> & { sources?: WordSource[] }>,
  books: readonly BookLike[],
): VocabEntry[] {
  const byId = new Map(books.map((book) => [book.id, book]));
  const out = new Map<string, VocabEntry>();
  const order: string[] = [];
  for (const raw of words) {
    const sources = Array.isArray(raw.sources) && raw.sources.length > 0 ? raw.sources : null;
    const card: VocabEntry = {
      ...raw,
      sources: sources ?? [legacySource({ ...raw, sources: [] }, raw.bookId ? byId.get(raw.bookId) : undefined)],
    };
    const key = wordCardKey(card);
    const prior = out.get(key);
    if (!prior) {
      out.set(key, card);
      order.push(key);
    } else out.set(key, mergeCards(prior, card));
  }
  return rehomeForeignSources(order.map((key) => out.get(key) as VocabEntry));
}

/** True when `surface` stands on its own in `text` (not inside a longer word). Same rule as `sentenceHasWord` in text.ts. */
function containsWord(text: string, surface: string): boolean {
  const word = surface.trim();
  if (!word || !text) return false;
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{M}])${escaped}(?![\\p{L}\\p{M}])`, "iu").test(text);
}

/**
 * Two forms of one word ("cry" / "cried", "shed" / "shedding"). Unrelated words
 * ("queer" / "fortunately") are not the same.
 */
function sameWord(lemma: string, surface: string): boolean {
  const a = lemma.trim().toLowerCase();
  const b = surface.trim().toLowerCase();
  if (!a || !b) return false;
  if (a === b) return true;
  const yForm = (left: string, right: string) =>
    left.endsWith("y") &&
    (right.endsWith("ied") || right.endsWith("ies")) &&
    left.slice(0, -1) === right.slice(0, -3);
  if (yForm(a, b) || yForm(b, a)) return true;
  const shorter = a.length <= b.length ? a : b;
  const longer = shorter === a ? b : a;
  if (shorter.length < 3 || !longer.startsWith(shorter)) return false;
  const rest = longer.slice(shorter.length);
  return /^(s|es|ed|ing|ly|er|est|ied|ies|'s)$/.test(rest) || /^(.)\1?(s|es|ed|ing|ly|er|est)$/.test(rest);
}

/**
 * A saved place belongs on this card when the sentence is about this word.
 * A second form ("went" on "go") stays when it carries the same meaning.
 * A place whose sentence and meaning are another word's ("fortunately" on "queer") does not.
 */
export function sourceBelongsTo(
  card: Pick<VocabEntry, "lemma" | "senseId" | "standardLemma" | "surface" | "meaning" | "sources">,
  source: WordSource,
): boolean {
  if (card.senseId && source.senseId && card.senseId !== source.senseId) return false;
  if (source.standardLemma) {
    const std = lemmaKey(source.standardLemma);
    if (std === lemmaKey(card.lemma) || (card.standardLemma && std === lemmaKey(card.standardLemma))) {
      return true;
    }
  }
  if (source.ref) return true;
  const lemma = card.lemma.trim();
  const sentence = source.sentence ?? "";
  if (lemma && containsWord(sentence, lemma)) return true;
  const cardSurface = card.surface.trim();
  if (cardSurface && sameWord(lemma, cardSurface) && containsWord(sentence, cardSurface)) return true;
  const surface = (source.surface ?? "").trim();
  if (surface && sameWord(lemma, surface) && containsWord(sentence, surface)) return true;
  const own = card.sources.find(
    (item) =>
      (lemma && containsWord(item.sentence ?? "", lemma)) ||
      (cardSurface && sameWord(lemma, cardSurface) && containsWord(item.sentence ?? "", cardSurface)),
  );
  if (!own) return true;
  const ownMeaning = (own.meaning ?? "").trim();
  const meaning = (source.meaning ?? "").trim();
  // Same gloss, including an irregular form such as "went" on "go".
  if (!ownMeaning || !meaning || meaning === ownMeaning) return true;
  return false;
}

function alignCard(card: VocabEntry): VocabEntry {
  const own =
    card.sources.find((source) => source.sentence && containsWord(source.sentence, card.lemma)) ??
    card.sources.find((source) => !source.ref && source.sentence) ??
    card.sources[0];
  if (!own || own.ref) return card;
  const sentenceOk =
    containsWord(card.sentence, card.lemma) ||
    (sameWord(card.lemma, card.surface) && containsWord(card.sentence, card.surface));
  const surfaceOk = sameWord(card.lemma, card.surface);
  const meaningOk = !own.meaning || card.meaning === own.meaning;
  if (sentenceOk && surfaceOk && meaningOk) return card;
  return {
    ...card,
    sentence: sentenceOk ? card.sentence : own.sentence || card.sentence,
    surface: surfaceOk ? card.surface : own.surface || card.lemma,
    meaning: own.meaning || card.meaning,
    pos: own.pos || card.pos,
  };
}

function cardForDisplaced(source: WordSource): VocabEntry {
  const surface = source.surface.trim();
  const lemma = (source.standardLemma ?? "").trim() || surface;
  const now = source.savedAt || Date.now();
  return {
    id: crypto.randomUUID(),
    surface: surface || lemma,
    lemma,
    ...(source.senseId ? { senseId: source.senseId } : {}),
    ...(source.standardLemma ? { standardLemma: source.standardLemma } : {}),
    pos: source.pos ?? "",
    meaning: source.meaning ?? "",
    whyHard: "",
    recommend: true,
    sentence: source.sentence ?? "",
    sources: [source],
    stage: 0,
    dueAt: now,
    createdAt: now,
    reps: 0,
    lapses: 0,
  };
}

/**
 * A place that is really another word moves onto that word's card (a new card when
 * that word was not saved on its own). Cards that are already right are left as they are.
 */
export function rehomeForeignSources(words: readonly VocabEntry[]): VocabEntry[] {
  const displaced: WordSource[] = [];
  let changed = false;
  const kept: VocabEntry[] = [];
  for (const word of words) {
    const sources: WordSource[] = [];
    for (const source of word.sources) {
      if (sourceBelongsTo(word, source)) sources.push(source);
      else {
        displaced.push(source);
        changed = true;
      }
    }
    if (sources.length === word.sources.length) {
      kept.push(word);
      continue;
    }
    changed = true;
    if (sources.length === 0) continue;
    kept.push(alignCard({ ...word, sources }));
  }
  if (!changed) return words as VocabEntry[];
  for (const source of displaced) {
    const targetLemma = (source.standardLemma ?? "").trim() || source.surface.trim();
    if (!targetLemma) continue;
    const key = wordCardKey({ lemma: targetLemma, senseId: source.senseId });
    const at = kept.findIndex((word) => wordCardKey(word) === key);
    if (at >= 0) {
      kept[at] = addSourceTo(kept[at] as VocabEntry, source);
      continue;
    }
    kept.push(cardForDisplaced(source));
  }
  return kept;
}

/**
 * What the notebook stores from the open card.
 * The selected phrase stores the phrase (`tune in`, as written `tuning in`), not the single word
 * that was tapped (`in`). Selecting the word passes no phrase and stores that word instead.
 */
export function savedFromCard(
  word: { surface: string; key: string; pos: string; meaning: string },
  phrase: { key: string; matched: string; pos?: string; meaning: string } | null,
): { lemma: string; surface: string; pos: string; meaning: string } {
  const key = phrase?.key.trim() ?? "";
  if (key) {
    const matched = phrase?.matched.trim() ?? "";
    return {
      lemma: key,
      surface: matched || key,
      pos: phrase?.pos?.trim() || "phrase",
      meaning: phrase?.meaning ?? "",
    };
  }
  return {
    lemma: word.key,
    surface: word.surface,
    pos: word.pos,
    meaning: word.meaning,
  };
}

/** Add one source to a word (same lemma already saved), or start a new card. The schedule is untouched. */
export function addSourceTo(card: VocabEntry, source: WordSource): VocabEntry {
  return { ...card, sources: mergeSources(card.sources, [source]) };
}

/** Take away one exact saved place from a card. Returns null when no source is left. */
export function withoutSource(card: VocabEntry, targetSourceKey: string): VocabEntry | null {
  const sources = card.sources.filter((source) => sourceKey(source) !== targetSourceKey);
  if (sources.length === card.sources.length) return card;
  if (sources.length === 0) return null;
  const first = sources[0];
  return { ...card, sources, sentence: first?.sentence || card.sentence };
}

/** Take away the sources from one book. Returns null when no source is left (the word goes with it). */
export function withoutBook(card: VocabEntry, bookKey: string): VocabEntry | null {
  const sources = card.sources.filter((source) => source.book !== bookKey);
  if (sources.length === card.sources.length) return card;
  if (sources.length === 0) return null;
  const first = sources[0];
  return { ...card, sources, sentence: first?.sentence || card.sentence };
}

export type SaveMatchQuery = {
  bookKey: string;
  lemma: string;
  senseId?: string;
  positionKey?: string;
  sentence?: string;
  surface?: string;
  ref?: GlossPoint;
};

export type SaveMatchStatus = "saved-here" | "saved-in-book" | "saved-other-book" | "none";

export type SaveMatch = {
  status: SaveMatchStatus;
  card?: VocabEntry;
  hereSourceKey?: string;
  priorSource?: WordSource;
};

/**
 * Resolve whether a tapped word/sense is already saved at this exact occurrence,
 * earlier in the same book, or in another book in the global wordbook.
 *
 * When `senseId` is known, a different `senseId` of the same lemma never collides;
 * an exact `senseId` card wins, with a legacy unsensed card of the same lemma as fallback.
 */
export function matchSavedWord(words: readonly VocabEntry[], query: SaveMatchQuery): SaveMatch {
  const lemma = lemmaKey(query.lemma);
  if (!lemma) return { status: "none" };
  const sense = (query.senseId ?? "").trim();
  const exactKey = wordCardKey({ lemma, senseId: sense || undefined });
  let card = words.find((item) => wordCardKey(item) === exactKey);
  if (!card && sense) {
    card = words.find((item) => !item.senseId && lemmaKey(item.lemma) === lemma);
  }
  if (!card) return { status: "none" };

  if (query.bookKey) {
    const probeKey = sourceKey({
      book: query.bookKey,
      ref: query.ref,
      positionKey: query.positionKey,
      sentence: query.sentence,
      surface: query.surface,
    });
    const sentenceProbe = query.sentence ? sourceKey({ book: query.bookKey, sentence: query.sentence }) : "";
    const here = card.sources.find((source) => {
      if (source.book !== query.bookKey) return false;
      if (query.positionKey && source.positionKey) {
        return source.positionKey === query.positionKey;
      }
      if (sourceKey(source) === probeKey) return true;
      if (sentenceProbe && source.sentence && sourceKey({ book: query.bookKey, sentence: source.sentence }) === sentenceProbe) {
        return true;
      }
      return false;
    });
    if (here) {
      const hereKey = sourceKey(here);
      const other =
        card.sources.find((source) => source.book === query.bookKey && sourceKey(source) !== hereKey) ??
        card.sources.find((source) => source.book !== query.bookKey);
      return { status: "saved-here", card, hereSourceKey: hereKey, priorSource: other };
    }
    const sameBook = card.sources.find((source) => source.book === query.bookKey);
    if (sameBook) {
      return { status: "saved-in-book", card, priorSource: sameBook };
    }
  }

  const otherBook = card.sources[0];
  if (otherBook) {
    return { status: "saved-other-book", card, priorSource: otherBook };
  }
  return { status: "none" };
}

/** The shelf card a source belongs to, if that book is on this shelf (matched by title and author, like sync). */
export function bookForSource<B extends BookLike>(source: Pick<WordSource, "book">, books: readonly B[]): B | undefined {
  return books.find((book) => bookSyncKey(book) === source.book);
}

/** Saved words that have a source in this book. */
export const countFromBook = (words: readonly Pick<VocabEntry, "sources">[], book: BookLike): number =>
  words.filter((word) => hasSourceFrom(word, bookSyncKey(book))).length;

export type SenseHistoryMatch = {
  card: VocabEntry;
  sources: WordSource[];
};

/**
 * Strictly match saved encounters for one confirmed OEWN `senseId`.
 * Legacy cards without a `senseId` are intentionally ignored so distinct senses
 * (e.g. `school` building vs. `school` of fish) are never mixed.
 */
export function findSenseHistory(
  words: readonly VocabEntry[],
  query: { senseId?: string | null; excludeSourceKey?: string },
): SenseHistoryMatch | null {
  const cleanSense = (query.senseId ?? "").trim();
  if (!cleanSense) return null;
  const exclude = (query.excludeSourceKey ?? "").trim();
  let primary: VocabEntry | null = null;
  const byKey = new Map<string, WordSource>();
  for (const item of words) {
    if ((item.senseId ?? "").trim() !== cleanSense) continue;
    if (
      !primary ||
      item.stage > primary.stage ||
      (item.stage === primary.stage && item.reps > primary.reps)
    ) {
      primary = item;
    }
    for (const source of item.sources) {
      const sourceSense = (source.senseId ?? "").trim();
      if (sourceSense && sourceSense !== cleanSense) continue;
      const key = sourceKey(source);
      if (exclude && key === exclude) continue;
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, source);
      } else {
        const merged =
          detail(source) > detail(existing) ||
          (detail(source) === detail(existing) && (source.savedAt ?? 0) > (existing.savedAt ?? 0))
            ? withSense(source, existing)
            : withSense(existing, source);
        byKey.set(key, merged);
      }
    }
  }
  if (!primary || byKey.size === 0) return null;
  const sources = [...byKey.values()].sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
  return { card: primary, sources };
}

export type PageTokenMatchInput = {
  chapter: number;
  lemma: string;
  surface: string;
  senseId?: string;
  positionKey?: string;
  occurrence?: number;
  sentence: string;
  paragraph: string;
};

function sentenceClipsMatch(a: string, b: string): boolean {
  const left = normalizeQuote(a);
  const right = normalizeQuote(b);
  if (!left || !right) return false;
  if (left === right) return true;
  if (left.length >= 14 && right.includes(left)) return true;
  if (right.length >= 14 && left.includes(right)) return true;
  return false;
}

/**
 * Decide whether a single word token on the reading page was itself saved by `source`.
 * Exact `positionKey` wins when both sides have one; otherwise chapter + sentence / anchor /
 * occurrence isolate individual encounters inside the same book, with a narrow fallback only
 * for legacy sources that carry no location metadata at all.
 */
export function tokenMatchesSavedSource(
  card: Pick<VocabEntry, "lemma" | "senseId" | "standardLemma">,
  source: WordSource,
  token: PageTokenMatchInput,
): boolean {
  const cardSense = (card.senseId ?? source.senseId ?? "").trim();
  const tokenSense = (token.senseId ?? "").trim();
  if (cardSense && tokenSense) {
    if (cardSense !== tokenSense) return false;
  } else {
    const tokenLemma = lemmaKey(token.lemma);
    const tokenSurface = token.surface.trim().toLowerCase();
    const cardLemma = lemmaKey(card.lemma);
    const stdLemma = lemmaKey(card.standardLemma ?? source.standardLemma ?? "");
    const srcSurface = source.surface.trim().toLowerCase();
    const sameIdentity =
      (tokenLemma !== "" && (tokenLemma === cardLemma || (stdLemma !== "" && tokenLemma === stdLemma))) ||
      (tokenSurface !== "" && srcSurface !== "" && tokenSurface === srcSurface);
    if (!sameIdentity) return false;
  }

  if (source.positionKey && token.positionKey) {
    return source.positionKey === token.positionKey;
  }

  const srcChapter = source.chapter ?? source.at?.chapter ?? source.ref?.chapter;
  if (srcChapter !== undefined && srcChapter !== token.chapter) {
    return false;
  }

  const hasSentence = Boolean(source.sentence?.trim());
  if (source.at && !anchorFits(source.at, token.paragraph)) {
    if (!hasSentence) return false;
  }

  if (hasSentence) {
    return sentenceClipsMatch(source.sentence!, token.sentence);
  }
  if (source.at) {
    return anchorFits(source.at, token.paragraph);
  }
  if (source.ref?.occurrence !== undefined) {
    return token.occurrence === source.ref.occurrence;
  }
  return true;
}

/**
 * Decide whether a saved phrase source belongs to a specific reading paragraph/block.
 * Isolates phrase highlights to their saved chapter and sentence when location metadata exists.
 */
export function blockMatchesSavedPhraseSource(
  source: WordSource,
  chapter: number,
  paragraph: string,
): boolean {
  const srcChapter = source.chapter ?? source.at?.chapter ?? source.ref?.chapter;
  if (srcChapter !== undefined && srcChapter !== chapter) return false;
  if (source.at && anchorFits(source.at, paragraph)) return true;
  if (source.sentence?.trim()) {
    return sentenceClipsMatch(source.sentence, paragraph);
  }
  if (source.at) return false;
  return true;
}
