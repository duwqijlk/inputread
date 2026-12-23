import { Heart, Image as ImageIcon, Sparkles, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import merriamWebsterLogo from "@/assets/merriam-webster-logo.png";
import { countSurface, type OtherMeaning } from "@/lib/glossary-format";
import {
  lookupStandardLemma,
  lookupStandardWord,
  peekStandardLemma,
  peekStandardWord,
  type DictionaryLookup,
} from "@/lib/standard-dictionary";
import { useDictionaryChoices } from "@/lib/dictionary-choices";
import {
  dictionaryPosition,
  mappedPosition,
  positionKey,
  type ChapterPositionMapping,
  type DictionaryPosition,
  type PositionMapping,
} from "@/lib/dictionary-positions";
import { useT, type Key } from "@/lib/i18n";
import { LOOKUP_SITES, lookupUrl, type LookupSite } from "@/lib/lookup-links";
import { surfaceOffset } from "@/lib/text";
import { FloatingAside } from "@/components/floating-card";
import { SIDE_PANEL } from "@/components/side-panel";
import { cn, panel, SpeakButton } from "@/components/ui";
import { sendWordFeedback, WordMeaning } from "@/components/word-feedback";
import { CreditLine } from "@/components/credit-line";
import { WordSensePanel, type WordSensePanelProps } from "@/components/word-sense-panel";
import { WordIpa } from "@/components/word-ipa";
import { WordLookupMenu } from "@/components/word-lookup-menu";
import { version as localIpaVersion } from "virtual:local-ipa-data";

export type CardState = {
  surface: string;
  key: string;
  pos: string;
  meaning: string;
  whyHard: string;
  here?: string;
  sentence: string;
  ready: boolean;
  status: "ready" | "unknown";
  others?: OtherMeaning[];
  coined?: boolean;
  trickyMeaning?: boolean;
  /** Public id of the reader whose suggested meaning this is. */
  credit?: string;
  fullSentence?: string;
  example?: string;
  senseIndex?: number;
  context?: string;
  occurrence?: number;
  paragraph?: number;
  chapter?: number;
  glossaryRev?: string;
  positionParagraphs?: string[];
  positionOffset?: number;
  /** Pre-resolved L1 mapping from the active chapter (`null` = confirmed unmapped; `undefined` = unresolved). */
  positionMapping?: ChapterPositionMapping | null;
};

/** The whole sentence around a tapped word, and where that word starts inside it. */
export function locateSentence(
  paragraph: string,
  surface: string,
  at: number,
): { text: string; offset: number } {
  const idx = surfaceOffset(paragraph, surface, at);
  if (idx < 0) return { text: paragraph.slice(0, 600), offset: -1 };
  let start = 0;
  let end = paragraph.length;
  for (const mark of [".", "?", "!"]) {
    const a = paragraph.lastIndexOf(mark, idx - 1);
    if (a >= 0) start = Math.max(start, a + 1);
    const z = paragraph.indexOf(mark, idx + surface.length);
    if (z >= 0) end = Math.min(end, z + 1);
  }
  const raw = paragraph.slice(start, end);
  const lead = raw.length - raw.trimStart().length;
  return { text: raw.trim(), offset: idx - start - lead };
}

/** The whole sentence around a tapped word (not shortened). */
export function wholeSentence(paragraph: string, surface: string, at: number): string {
  return locateSentence(paragraph, surface, at).text;
}

export type PhraseHit = {
  key: string;
  entry: { meaning: string; pos?: string; example?: string; here?: string; whyHard?: string; credit?: string };
  matched: string;
};

export type StandardSaveFallback = {
  lemma: string;
  pos: string;
  meaning: string;
  senseId?: string;
  standardLemma?: string;
  positionKey?: string;
  /** True only when the word has no community glossary entry and falls back to OEWN meaning. */
  fallbackOnly?: boolean;
};

export type WordSaveIndicator = {
  saved: boolean;
  status: "saved-here" | "saved-in-book" | "saved-other-book" | "none";
  cardId?: string;
  hereSourceKey?: string;
  recallLabel?: string;
  recallScope?: "chapter" | "book";
  mastered?: boolean;
};

export type WordHistoryQuery = {
  senseId: string;
  senseMeaning?: string;
  sensePos?: string;
  saveInfo: WordSaveIndicator;
  onAddSentence?: () => void;
};

const LOOKUP_LABEL = {
  longman: "card.look.longman",
  webster: "card.look.webster",
  images: "card.look.images",
} as const satisfies Record<LookupSite, Key>;

export function LookupLinks({ word }: { word: string }) {
  const { t } = useT();
  return (
    <nav
      className="grid grid-cols-3 gap-2 w-full"
      aria-label={t("card.lookAria", { word })}
      data-word-lookup
    >
      {LOOKUP_SITES.map((site) => (
        <a
          key={site}
          href={lookupUrl(site, word)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-ink/[0.05] px-2 text-xs font-medium text-ink transition-colors hover:bg-ink/10"
          aria-label={t("card.lookOne", { site: t(LOOKUP_LABEL[site]), word })}
          title={t(LOOKUP_LABEL[site])}
          data-lookup={site}
        >
          {site === "longman" ? (
            <span className="inline-grid size-4 shrink-0 place-items-center rounded bg-[#314089] text-[0.62rem] font-bold text-white leading-none">
              L
            </span>
          ) : site === "webster" ? (
            <img
              src={merriamWebsterLogo}
              alt=""
              className="size-4 shrink-0 rounded-full"
              aria-hidden
            />
          ) : (
            <ImageIcon className="size-3.5 shrink-0 text-accent" strokeWidth={2} aria-hidden />
          )}
          <span className="truncate">{t(LOOKUP_LABEL[site])}</span>
        </a>
      ))}
    </nav>
  );
}

export function CoinedBadge() {
  const { t } = useT();
  return (
    <p
      className="inline-flex items-center gap-1.5 self-start rounded-sm bg-mark px-2 py-0.5 text-xs font-bold text-ink"
      data-coined
    >
      <Sparkles className="size-3" aria-hidden />
      {t("card.coined")}
    </p>
  );
}

export function WordCard({
  state,
  saved,
  resolveSaved,
  phrase,
  targetMode,
  phrasePending,
  onTargetChange,
  selectionId,
  canSave,
  bookId,
  bookTitle,
  chapter,
  chapters,
  catalogId,
  noteChapter,
  noList,
  anchor,
  onClose,
  onToggle,
  renderHistory,
  meaningContent,
  sensePanel,
  compactLookups = true,
}: {
  state: CardState;
  phrase: PhraseHit | null;
  targetMode: "phrase" | "word";
  phrasePending: boolean;
  onTargetChange: (mode: "phrase" | "word") => void;
  selectionId: number;
  canSave: boolean;
  bookId: string;
  bookTitle?: string;
  chapter: number;
  /** How many chapters this copy of the book has (the word list has its own count). */
  chapters?: number;
  /** The catalog book, `<catalog>:<id>` (src/lib/catalog-id.ts); "" for a list the reader added. */
  catalogId?: string;
  noteChapter?: number | string;
  noList: boolean;
  saved: boolean;
  /** Sense-aware save resolver (evaluates exact `senseId` + irregular OEWN lemma + prior chapter/book recall). */
  resolveSaved?: (resolved?: StandardSaveFallback) => WordSaveIndicator;
  anchor: HTMLElement | null;
  onClose: (restoreFocus?: boolean) => void;
  onToggle: (fallback?: StandardSaveFallback, saveInfo?: WordSaveIndicator) => void;
  /** Append the current sentence onto an already-saved sense card without touching its SRS schedule. */
  onAddSentence?: (resolved?: StandardSaveFallback, saveInfo?: WordSaveIndicator) => void;
  /** Strictly `senseId`-matched saved history tab provider (only invoked with a confirmed `senseId`). */
  renderHistory?: (query: WordHistoryQuery) => WordSensePanelProps["history"] | null;
  /** Backend-independent view data and actions, already resolved for this exact target. */
  sensePanel?: WordSensePanelProps;
  /** Optional demo presentation; normal readers use sensePanel or the existing community meaning. */
  meaningContent?: ReactNode;
  compactLookups?: boolean;
}) {
  const { t } = useT();
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [lookupsOpen, setLookupsOpen] = useState(false);
  const [standardResult, setStandardResult] = useState<{ at: string; value: DictionaryLookup | null } | null>(null);
  const activePhrase = targetMode === "phrase" ? phrase : null;
  const target = activePhrase?.key ?? state.key;
  const displayedWord = activePhrase ? activePhrase.key : state.surface;
  const targetMeaning = activePhrase ? activePhrase.entry.meaning : state.meaning;
  const targetPos = (
    activePhrase ? activePhrase.entry.pos : state.status === "ready" ? state.pos : ""
  )?.trim();
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    for (const details of body.querySelectorAll("details")) details.open = false;
    body.scrollTop = 0;
    setLookupsOpen(false);
  }, [selectionId, targetMode, target]);
  // Prefer the exact spelling in the book, not resolveGlossKey's lowercase/heuristic stem.
  const dictionaryKey = state.surface.normalize("NFC");
  const dictionaryAt = `${bookId}:${selectionId}:${targetMode}:${dictionaryKey}:${catalogId ?? ""}:${state.chapter ?? chapter}:${state.paragraph ?? 0}:${state.positionOffset ?? ""}`;
  const preResolvedMapping =
    !activePhrase && !sensePanel && !meaningContent ? state.positionMapping : undefined;
  const knownMapping = preResolvedMapping ?? null;
  const cachedStandard: DictionaryLookup | null =
    !activePhrase && !sensePanel && !meaningContent && dictionaryKey.trim()
      ? knownMapping
        ? (peekStandardLemma?.(knownMapping.lemma, { allowStale: true }) ?? null)
        : (peekStandardWord?.(dictionaryKey, { allowStale: true }) ?? null)
      : null;
  const standardLookup =
    standardResult?.at === dictionaryAt ? standardResult.value : cachedStandard;
  useEffect(() => {
    let alive = true;
    if (activePhrase || sensePanel || meaningContent || !dictionaryKey.trim()) return;
    const receive = (value: DictionaryLookup | null) => {
      if (alive) setStandardResult({ at: dictionaryAt, value });
    };
    if (knownMapping) {
      const fresh = peekStandardLemma?.(knownMapping.lemma);
      if (
        fresh?.kind === "unmapped" &&
        fresh.senses.some(
          (sense) => sense.id === knownMapping.senseId && sense.source?.lemma === knownMapping.lemma,
        )
      ) {
        return;
      }
      if (lookupStandardLemma) {
        void lookupStandardLemma(knownMapping.lemma).then((hit) => {
          if (!alive) return;
          if (
            hit?.kind === "unmapped" &&
            hit.senses.some(
              (sense) =>
                sense.id === knownMapping.senseId && sense.source?.lemma === knownMapping.lemma,
            )
          ) {
            receive(hit);
            return;
          }
          if (hit?.kind === "error" && cachedStandard?.kind === "unmapped") return;
          if (hit === null) {
            receive(null);
            return;
          }
          void lookupStandardWord(dictionaryKey, receive).then((fallbackHit) => {
            if (fallbackHit?.kind === "error" && cachedStandard?.kind === "unmapped") return;
            receive(fallbackHit);
          });
        });
        return () => { alive = false; };
      }
    }
    const freshWord = !knownMapping ? peekStandardWord?.(dictionaryKey) : null;
    if (freshWord?.kind === "unmapped") return;
    void lookupStandardWord(dictionaryKey, receive).then((result) => {
      if (result?.kind === "error" && cachedStandard?.kind === "unmapped") return;
      receive(result);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePhrase, sensePanel, meaningContent, dictionaryKey, dictionaryAt, knownMapping]);
  const needsPreResolvedKey = Boolean(
    !activePhrase &&
      !sensePanel &&
      !meaningContent &&
      catalogId &&
      preResolvedMapping &&
      !preResolvedMapping.positionKey,
  );
  const needsPositionLookup = Boolean(
    !activePhrase &&
      !sensePanel &&
      !meaningContent &&
      !knownMapping &&
      catalogId &&
      state.positionParagraphs &&
      state.positionOffset !== undefined,
  );
  const expectsPosition = needsPositionLookup && preResolvedMapping === undefined;
  const [positionResult, setPositionResult] = useState<{ at: string; position: DictionaryPosition | null; mapping: PositionMapping | null } | null>(null);
  const positionSettled = !expectsPosition || positionResult?.at === dictionaryAt;
  const position = positionResult?.at === dictionaryAt ? positionResult.position : null;
  const mapping = (positionResult?.at === dictionaryAt ? positionResult.mapping : null) ?? knownMapping;
  useEffect(() => {
    let alive = true;
    if (!catalogId) return;
    if (needsPreResolvedKey && preResolvedMapping) {
      void positionKey?.(catalogId, preResolvedMapping).catch(() => null).then((pk) => {
        if (!alive || !pk) return;
        setPositionResult({ at: dictionaryAt, position: preResolvedMapping, mapping: { ...preResolvedMapping, positionKey: pk } });
      });
      return () => { alive = false; };
    }
    if (!needsPositionLookup || !state.positionParagraphs || state.positionOffset === undefined) return;
    void dictionaryPosition(state.positionParagraphs, state.paragraph ?? 0, state.positionOffset, state.surface).catch(() => null).then(async pos => {
      if (!alive) return;
      let map: PositionMapping | null = null;
      if (pos && preResolvedMapping === undefined) {
        try { map = await mappedPosition(catalogId, pos); } catch { /* Keep full candidates on an unavailable mapping. */ }
      }
      if (alive) setPositionResult({ at: dictionaryAt, position: pos, mapping: map });
    });
    return () => { alive = false; };
  }, [dictionaryAt, needsPreResolvedKey, needsPositionLookup, preResolvedMapping, catalogId, state.positionParagraphs, state.positionOffset, state.paragraph, state.surface]);
  const fixedSense = mapping && standardLookup?.kind === "unmapped" ? standardLookup.senses.find(sense => sense.id === mapping.senseId && sense.source?.lemma === mapping.lemma) : undefined;
  const report = {
    bookId,
    bookTitle,
    word: target,
    form: activePhrase ? activePhrase.matched.toLowerCase() : countSurface(state.surface),
    chapter: state.chapter ?? (typeof noteChapter === "number" ? noteChapter : chapter),
    chapters,
    catalogId,
    occurrence: state.occurrence ?? 1,
    paragraph: state.paragraph ?? 0,
    context: state.context ?? "",
    sentence: state.fullSentence ?? state.sentence,
    senseIndex: activePhrase ? -1 : (state.senseIndex ?? -1),
    senseMeaning: targetMeaning,
    glossaryRev: state.glossaryRev,
  };
  const missing = !activePhrase && state.status === "unknown";
  const activeCredit = activePhrase
    ? activePhrase.entry.credit
    : state.status === "ready"
      ? state.credit
      : undefined;
  const legacyMeaningKey = `${bookId}:${selectionId}:${targetMode}:${target}:${state.chapter ?? chapter}:${state.occurrence ?? 1}`;
  const legacyMeaning = !activePhrase && state.ready ? (
    <WordMeaning
      key={legacyMeaningKey}
      meaning={targetMeaning}
      pos={targetPos}
      hidePos={Boolean(targetPos)}
      partOfCard="body"
      credit={state.status === "ready" ? state.credit : undefined}
      missing={false}
      noList={noList}
      part="word-meaning"
      target={report}
    >
      {state.coined ? <CoinedBadge /> : null}
    </WordMeaning>
  ) : null;
  const reportStandardWrong = () => {
    void sendWordFeedback(
      { ...report, senseMeaning: fixedSense?.meaning ?? targetMeaning },
      "wrong_meaning",
    );
  };
  const legacyFooter = !activePhrase && state.ready ? (
    <WordMeaning
      key={`${legacyMeaningKey}:footer`}
      meaning={targetMeaning}
      pos={targetPos}
      partOfCard="footer"
      credit={state.status === "ready" ? state.credit : undefined}
      missing={false}
      noList={noList}
      part="word-meaning"
      target={report}
      onStandardWrong={fixedSense ? reportStandardWrong : undefined}
    />
  ) : null;
  const choiceActions = useDictionaryChoices(
    !activePhrase && !phrasePending && positionSettled && !fixedSense && !sensePanel && !meaningContent && standardLookup?.kind === "unmapped" ? {
      bookId, catalogId, chapter: state.chapter ?? chapter, chapters: chapters ?? 0,
      paragraph: state.paragraph ?? 0, occurrence: state.occurrence ?? 1,
      word: dictionaryKey, sentence: state.fullSentence ?? state.sentence,
      context: state.context ?? "", glossaryRev: state.glossaryRev ?? "",
      ...(position && (state.positionParagraphs?.[state.paragraph ?? 0]?.length ?? Infinity) <= 3000 ? { position, paragraphText: state.positionParagraphs?.[state.paragraph ?? 0] } : {}),
    } : null,
    standardLookup?.kind === "unmapped" ? standardLookup.senses : [],
  );
  // Wait for both position mapping and phrase resolution before mounting the standard sense panel,
  // so the mobile bottom sheet never expands with temporary unmapped tabs/candidates and then
  // collapses back down once the mapped sense resolves.
  const staticSensePanel: WordSensePanelProps | undefined =
    !activePhrase && !phrasePending && positionSettled && standardLookup?.kind === "unmapped"
      ? {
          resolution: fixedSense ? { kind: "mapped", sense: fixedSense } : standardLookup,
          community: legacyMeaning
            ? {
                kind: state.status === "ready" && state.credit ? "signed" : "community",
                meaning: targetMeaning,
                pos: targetPos,
              }
            : undefined,
          communityContent: legacyMeaning,
          footerContent: legacyFooter,
          standardCredit: fixedSense && mapping?.matchedBy?.length ? (
            <div className="grid gap-1">{mapping.matchedBy.map(id => <CreditLine key={id} id={id} kind="match" />)}</div>
          ) : undefined,
          communityEditor: missing ? (
            <WordMeaning key={dictionaryAt} meaning="" missing compactMissing noList={noList} part="word-meaning" target={report} />
          ) : undefined,
          ...choiceActions,
          onWrite: () => undefined,
          onStandardWrong: reportStandardWrong,
          onNoMatch: () => {
            void sendWordFeedback(report, "missing_meaning");
          },
        }
      : undefined;
  const mappedOrVotedSense =
    !activePhrase
      ? (fixedSense ??
        (choiceActions.vote.selectedId && standardLookup?.kind === "unmapped"
          ? standardLookup.senses.find((s) => s.id === choiceActions.vote.selectedId)
          : undefined))
      : undefined;
  const standardSaveSense =
    !activePhrase
      ? (mappedOrVotedSense ??
        (!state.ready && standardLookup?.kind === "unmapped" ? standardLookup.senses[0] : undefined))
      : undefined;
  const savePayload: StandardSaveFallback | undefined = standardSaveSense
    ? {
        lemma: (standardSaveSense.source?.lemma ?? state.key).toLowerCase(),
        pos: standardSaveSense.pos,
        meaning: standardSaveSense.meaning,
        senseId: standardSaveSense.id,
        standardLemma: standardSaveSense.source?.lemma,
        positionKey: mapping?.positionKey,
        fallbackOnly: !state.ready,
      }
    : undefined;
  const effectiveCanSave = canSave || (!phrasePending && Boolean(!state.ready && standardSaveSense));
  const resolvedSave: WordSaveIndicator = resolveSaved
    ? resolveSaved(savePayload)
    : { saved, status: saved ? "saved-here" : "none" };
  const isSaved = !phrasePending && resolvedSave.saved;
  const panelConfirmedSense =
    sensePanel?.resolution.kind === "mapped"
      ? sensePanel.resolution.sense
      : sensePanel?.resolution.kind === "unmapped" && sensePanel.vote.selectedId
        ? sensePanel.resolution.senses.find((s) => s.id === sensePanel.vote.selectedId)
        : undefined;
  const confirmedSense = !activePhrase
    ? (sensePanel ? panelConfirmedSense : mappedOrVotedSense)
    : undefined;
  const confirmedSenseId = !activePhrase
    ? (sensePanel ? panelConfirmedSense?.id : (mappedOrVotedSense?.id ?? mapping?.senseId))
    : undefined;
  const resolvedHistory =
    !activePhrase &&
    !phrasePending &&
    positionSettled &&
    Boolean(sensePanel || staticSensePanel) &&
    confirmedSenseId &&
    renderHistory
      ? (renderHistory({
          senseId: confirmedSenseId,
          senseMeaning: confirmedSense?.meaning,
          sensePos: confirmedSense?.pos,
          saveInfo: resolvedSave,
        }) ?? undefined)
      : undefined;
  return (
    <FloatingAside
      anchor={anchor}
      onClose={onClose}
      label={t("card.aria", { word: target })}
      kind="word"
      desktopWidth={32 * 16}
      maxViewportRatio={sensePanel || staticSensePanel || meaningContent ? 0.9 : 0.72}
      className={cn(
        "scroll-thin fixed z-40 overflow-y-auto overscroll-contain border-float-edge bg-float px-5 text-ink shadow-pop ",
        "word-sheet-plain",
        "inset-x-0 bottom-0 rounded-t-sheet border-t pt-3.5 pb-5 md:pb-6",
        SIDE_PANEL,
        compactLookups && "!pb-2",
      )}
    >
      <div data-word-header>
        <div className="word-sheet-handle md:hidden" data-sheet-handle aria-hidden>
          <div className="h-1 w-10 rounded-full bg-line" />
        </div>
        <div
          className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-3"
          data-word-head
        >
          <div className="min-w-0" data-word-title>
            {/* Literata, bold; a word over 14 letters steps down so it stays on one line. */}
            <h2
              className={cn(
                "min-w-0 font-display leading-tight font-bold tracking-[-0.025em] break-words text-ink",
                displayedWord.length > 14 ? "text-[1.6rem]" : "text-[1.85rem]",
              )}
              lang="en"
            >
              {displayedWord}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-1" data-word-actions>
            {compactLookups ? (
              <WordLookupMenu word={target} open={lookupsOpen} onOpenChange={setLookupsOpen} />
            ) : null}
            <button
              type="button"
              className={cn(
                "inline-flex size-11 shrink-0 items-center justify-center rounded-full transition-[background-color,color,transform] duration-100 hover:bg-ink/[0.06] active:scale-[0.92] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100",
                isSaved ? "text-accent" : "text-ink/80 hover:text-ink",
              )}
              disabled={!isSaved && !effectiveCanSave}
              onClick={() => onToggle(savePayload, resolvedSave)}
              aria-pressed={isSaved}
              aria-label={t(isSaved ? "card.savedTarget" : "card.addTarget", { word: target })}
              title={t(isSaved ? "card.savedTarget" : "card.addTarget", { word: target })}
              data-word-save
            >
              {/* A heart: outline to save, filled brand once the word is in the notebook. */}
              <Heart className={cn("size-5 stroke-[1.8]", isSaved && "fill-current")} aria-hidden />
            </button>
            {/* The shared sheet close (a small tinted circle, 44px hit area), centred in a 44px slot so
                the row of actions keeps its rhythm. */}
            <span className="inline-flex size-11 shrink-0 items-center justify-center">
              <button
                type="button"
                className={panel.close}
                onClick={() => onClose(true)}
                aria-label={t("card.close")}
                data-panel-close
              >
                <X className={panel.closeIcon} strokeWidth={2.5} aria-hidden />
              </button>
            </span>
          </div>
        </div>
        {phrase ? (
          <div
            className="mt-2 inline-flex w-fit max-w-full items-center divide-x divide-line overflow-hidden rounded border border-edge text-xs"
            role="group"
            aria-label={t("card.lookTargetAria")}
            data-look-target-group
          >
            <button
              type="button"
              onClick={() => onTargetChange("phrase")}
              aria-pressed={targetMode === "phrase"}
              className={cn(
                "px-2.5 py-1 text-[0.75rem] transition-colors duration-100",
                targetMode === "phrase"
                  ? "bg-accent-soft font-bold text-accent"
                  : "text-muted hover:bg-sheet hover:text-ink",
              )}
              data-look-target="phrase"
            >
              {t("card.lookTargetPhrase")}
            </button>
            <button
              type="button"
              onClick={() => onTargetChange("word")}
              aria-pressed={targetMode === "word"}
              className={cn(
                "px-2.5 py-1 text-[0.75rem] transition-colors duration-100",
                targetMode === "word"
                  ? "bg-accent-soft font-bold text-accent"
                  : "text-muted hover:bg-sheet hover:text-ink",
              )}
              data-look-target="word"
              lang="en"
            >
              {state.surface}
            </button>
          </div>
        ) : null}
        {!localIpaVersion && !activePhrase ? (
          <div className="mt-2 flex min-w-0 items-center gap-3" data-word-tools>
            <SpeakButton text={state.surface} compact className="shrink-0" />
          </div>
        ) : null}
      </div>
      <div ref={bodyRef} className={cn("mb-1.5", compactLookups && "!mb-0 !pb-3")} data-word-body>
        <div className="grid gap-3" data-word-content>
          {activePhrase ? (
            <WordIpa key={`${selectionId}:${target}`} word={target} phrase />
          ) : localIpaVersion ? (
            // Drawn from the first frame, also while the phrase check runs, so the card keeps its
            // height: the IPA used to appear a beat later and push the meaning down under the finger.
            // Query and speak the exact tapped surface spelling (not its glossary lemma).
            <WordIpa
              key={`${selectionId}:${state.surface}`}
              word={state.surface}
              pending={phrasePending}
            />
          ) : null}
          {/* The current target's part of speech, meaning, credit and feedback. Sentence notes
              stay in the paragraph panel; examples and other meanings are not shown here. */}
          {sensePanel ? (
            <WordSensePanel
              key={`${bookId}:${selectionId}:${targetMode}:${target}`}
              {...sensePanel}
              history={resolvedHistory ?? sensePanel.history}
            />
          ) : staticSensePanel ? (
            <WordSensePanel
              key={`${bookId}:${selectionId}:${targetMode}:${target}:standard`}
              {...staticSensePanel}
              history={resolvedHistory}
            />
          ) : (
            (meaningContent ?? (
              <>
                {!missing || !knownMapping || standardLookup ? (
                  <div data-community-explanation>
                    {!missing ? (
                      <div className="mb-1.5 flex items-baseline gap-2">
                        {targetPos ? (
                          <span
                            className="dictionary-pos text-[0.875rem] leading-snug"
                            data-pos={targetPos.toLowerCase()}
                            data-word-pos
                            lang="en"
                          >
                            {targetPos}
                          </span>
                        ) : null}
                        <span className="font-sans text-[0.72rem] font-medium tracking-[0.02em] text-faint">
                          {t(activeCredit ? "card.senses.signed" : "card.senses.community")}
                        </span>
                      </div>
                    ) : null}
                    <WordMeaning
                      key={`${bookId}:${selectionId}:${targetMode}:${target}:${state.chapter ?? chapter}:${state.occurrence ?? 1}`}
                      meaning={targetMeaning}
                      pos={targetPos}
                      hidePos={!missing && Boolean(targetPos)}
                      credit={activeCredit}
                      missing={missing}
                      noList={noList}
                      part={activePhrase ? "phrase-meaning" : "word-meaning"}
                      target={report}
                    >
                      {!activePhrase && state.coined ? <CoinedBadge /> : null}
                    </WordMeaning>
                  </div>
                ) : null}
                {knownMapping && !standardLookup && !activePhrase && !phrasePending ? (
                  <section
                    className={cn(!missing && "sense-hairline mt-4 pt-3.5")}
                    aria-busy="true"
                    data-standard-loading
                  >
                    <div className="font-sans text-[0.72rem] font-medium tracking-[0.03em] text-faint">
                      {t("card.senses.standard")}
                    </div>
                    <div className="mt-2 grid gap-2" aria-hidden>
                      <div className="h-5 w-11/12 animate-pulse rounded bg-ink/[0.08]" />
                      <div className="h-5 w-2/3 animate-pulse rounded bg-ink/[0.08]" />
                    </div>
                  </section>
                ) : null}
              </>
            ))
          )}
          {!activePhrase && !phrasePending && positionSettled && !sensePanel && !meaningContent && standardLookup && standardLookup.kind !== "unmapped" ? (
            <p className="font-sans text-sm leading-5 text-muted" role={standardLookup.kind === "error" ? "alert" : "status"} data-dictionary-status>
              {t(standardLookup.kind === "ambiguous" ? "card.senses.ambiguous" : standardLookup.kind === "error" ? "card.senses.error" : "card.senses.missing")}
            </p>
          ) : null}
        </div>
      </div>
      {!compactLookups ? (
        <div className="grid gap-2 border-t border-line pt-3" data-word-footer>
          <span className="text-xs text-faint">{t("card.lookTitle")}</span>
          <LookupLinks word={target} />
        </div>
      ) : null}
    </FloatingAside>
  );
}
