import { Plus } from "lucide-react";
import { useMemo } from "react";
import { useT } from "@/lib/i18n";
import { focusSentence } from "@/lib/text";
import { sourceKey } from "@/lib/sync-merge";
import type { Book, VocabEntry, WordSource } from "@/lib/vocab-model";
import { bookForSource } from "@/lib/wordbook";
import { usePresentedWord } from "@/components/presented-word";
import { cn, Highlighted } from "@/components/ui";

export type WordSenseHistoryItem = {
  key: string;
  bookTitle: string;
  sameBook: boolean;
  chapterLabel: string;
  sentence: string;
  surface: string;
  savedAt: number;
};

function formatHistoryDate(savedAt: number, locale: string): string {
  if (!Number.isFinite(savedAt) || savedAt <= 0) return "";
  const date = new Date(savedAt);
  if (Number.isNaN(date.getTime())) return "";
  const sameYear = date.getFullYear() === new Date().getFullYear();
  try {
    return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en-US", {
      ...(sameYear ? {} : { year: "numeric" }),
      month: "short",
      ...(sameYear ? { day: "numeric" } : {}),
    }).format(date);
  } catch {
    const month = date.getMonth() + 1;
    const day = date.getDate();
    return sameYear ? `${month}/${day}` : `${date.getFullYear()}/${month}`;
  }
}

/**
 * Presentation-only list of prior saved encounters for a single confirmed `senseId`.
 * Read-only by design: omits cross-book jump buttons so readers stay inside their current book.
 */
export function WordSenseHistoryList({
  items,
  senseMeaning,
  sensePos,
  mastered = false,
  onAddCurrentSentence,
}: {
  items: readonly WordSenseHistoryItem[];
  senseMeaning?: string;
  sensePos?: string;
  mastered?: boolean;
  onAddCurrentSentence?: () => void;
}) {
  const { t, locale } = useT();
  const summary = (senseMeaning ?? "").trim();
  const pos = (sensePos ?? "").trim();
  return (
    <div className="grid min-w-0 gap-3" data-word-history>
      {summary || mastered ? (
        <div className="flex min-w-0 items-center justify-between gap-2 text-xs text-muted">
          {summary ? (
            <p className="m-0 min-w-0 truncate" lang="en" title={summary} data-history-sense-summary>
              {pos ? (
                <span className="dictionary-pos mr-1.5 text-[0.72rem]" data-pos={pos.toLowerCase()}>
                  {pos}
                </span>
              ) : null}
              <span>{summary}</span>
            </p>
          ) : (
            <span />
          )}
          {mastered ? (
            <span
              className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[0.6875rem] font-semibold leading-tight text-accent"
              data-history-mastered
            >
              {t("card.recall.mastered")}
            </span>
          ) : null}
        </div>
      ) : null}

      <ul className="m-0 grid list-none gap-2.5 p-0" aria-label={t("card.senses.historyAria")}>
        {items.map((item) => {
          const when = formatHistoryDate(item.savedAt, locale);
          const snippet = item.sentence ? focusSentence(item.sentence, item.surface) : "";
          const placeTitle = [item.bookTitle, item.chapterLabel].filter(Boolean).join(" · ");
          return (
            <li
              key={item.key}
              className="grid min-w-0 gap-1.5 rounded-xl border border-line/80 bg-sheet/55 px-3.5 py-2.5"
              data-word-history-item
              data-same-book={item.sameBook || undefined}
            >
              <div className="flex min-w-0 items-baseline justify-between gap-2 text-xs text-faint">
                <span className="min-w-0 truncate" title={placeTitle || undefined}>
                  {item.sameBook ? (
                    <>
                      <span className="mr-1.5 inline-block rounded bg-accent-soft px-1.5 py-px text-[0.6875rem] font-semibold leading-tight text-accent">
                        {t("card.senses.historySameBook")}
                      </span>
                      {item.chapterLabel ? <span lang="en">{item.chapterLabel}</span> : null}
                    </>
                  ) : (
                    <span lang="en">
                      {item.bookTitle}
                      {item.chapterLabel ? <> · {item.chapterLabel}</> : null}
                    </span>
                  )}
                </span>
                {when ? <time className="shrink-0 text-[0.72rem] tabular-nums">{when}</time> : null}
              </div>
              {snippet ? (
                <p
                  className="m-0 font-display text-[0.9375rem] leading-relaxed text-ink wrap-any"
                  data-history-sentence
                >
                  <Highlighted sentence={snippet} surface={item.surface} />
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>

      {onAddCurrentSentence ? (
        <button
          type="button"
          onClick={onAddCurrentSentence}
          className={cn(
            "inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-accent/45 px-3 text-xs font-semibold text-accent hover:border-accent hover:bg-accent-soft/50",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          )}
          data-word-add-sentence
        >
          <Plus className="size-3.5" aria-hidden />
          <span>{t("card.recall.addSentence").replace(/^\+\s*/, "")}</span>
        </button>
      ) : null}
    </div>
  );
}

/**
 * Build a minimal card slice containing ONLY `ref`-backed sources that actually lack a saved
 * sentence, with `senseId`/`standardLemma` stripped so `usePresentedWord` never triggers
 * redundant OEWN lookups, book-list reads, or remote glossary fetches for already-hydrated rows.
 */
export function buildHistoryHydrationCard(
  card: VocabEntry,
  sources: readonly WordSource[],
): VocabEntry | undefined {
  const missing = sources.filter((src) => !src.sentence?.trim() && Boolean(src.ref));
  if (missing.length === 0) return undefined;
  return {
    ...card,
    senseId: undefined,
    standardLemma: undefined,
    sources: missing.map((src) => ({
      ...src,
      senseId: undefined,
      standardLemma: undefined,
    })),
  };
}

/** Connected wrapper that lazily hydrates only missing `ref` sentences via `usePresentedWord`. */
export function WordSenseHistory({
  card,
  sources,
  currentBookKey,
  books,
  senseMeaning,
  sensePos,
  mastered,
  onAddCurrentSentence,
}: {
  card: VocabEntry;
  sources: readonly WordSource[];
  currentBookKey: string;
  books: readonly Book[];
  senseMeaning?: string;
  sensePos?: string;
  mastered?: boolean;
  onAddCurrentSentence?: () => void;
}) {
  const { t } = useT();
  const hydrationCard = useMemo(
    () => buildHistoryHydrationCard(card, sources),
    [card, sources],
  );
  const presented = usePresentedWord(hydrationCard, books);
  const items = useMemo<WordSenseHistoryItem[]>(() => {
    const hydrated = new Map<string, WordSource>();
    for (const src of presented?.sources ?? []) {
      hydrated.set(sourceKey(src), src);
    }
    return sources.map((raw) => {
      const key = sourceKey(raw);
      const src = hydrated.get(key) ?? raw;
      const book = bookForSource(src, books);
      const sameBook = Boolean(currentBookKey) && src.book === currentBookKey;
      const bookTitle = (src.title || raw.title || book?.title || "").trim();
      const chapterLabel =
        (src.chapterTitle || raw.chapterTitle || "").trim() ||
        (src.chapter !== undefined ? t("src.chapterN", { n: src.chapter + 1 }) : "");
      return {
        key,
        bookTitle,
        sameBook,
        chapterLabel,
        sentence: (src.sentence || raw.sentence || "").trim(),
        surface: (src.surface || raw.surface || card.surface || card.lemma).trim(),
        savedAt: src.savedAt || raw.savedAt || 0,
      };
    });
  }, [presented, sources, books, currentBookKey, t, card.surface, card.lemma]);

  return (
    <WordSenseHistoryList
      items={items}
      senseMeaning={senseMeaning}
      sensePos={sensePos}
      mastered={mastered}
      onAddCurrentSentence={onAddCurrentSentence}
    />
  );
}
