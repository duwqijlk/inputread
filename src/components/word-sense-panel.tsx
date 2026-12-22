import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { ThumbsUp } from "lucide-react";
import { cn } from "@/components/ui";
import { useT } from "@/lib/i18n";

export type StandardSense = { id: string; pos: string; meaning: string; votes?: number; source?: { lemma: string; release: string } };
export type SenseResolution =
  | { kind: "unmapped"; senses: StandardSense[] }
  | { kind: "mapped"; sense: StandardSense }
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "missing" };
export type CommunityExplanation = {
  kind: "community" | "signed";
  meaning: string;
  pos?: string;
  author?: string;
};
export type WordSensePanelProps = {
  resolution: SenseResolution;
  community?: CommunityExplanation;
  /** Existing book-list meaning renderer, when a real community explanation exists. */
  communityContent?: ReactNode;
  /** Optional whisper footer rendered below both community and standard meanings. */
  footerContent?: ReactNode;
  communityEditor?: ReactNode;
  /** Render a resolved public contributor credit, never a raw public id or email. */
  communityCredit?: ReactNode;
  /** Independent credit for the accepted context match, never the community explanation's author. */
  standardCredit?: ReactNode;
  vote: {
    eligibility: "verified" | "guest" | "unverified" | "loading" | "unavailable";
    selectedId: string | null;
    pending: boolean;
    acknowledged?: boolean;
    error?: "failed" | "fixed";
  };
  onVote: (id: string | null) => void;
  onWrite: () => void;
  onRetry?: () => void;
  onReport?: (reason: "too_hard" | "wrong_meaning") => void;
  onNoMatch?: () => void;
  onStandardWrong?: () => void;
  /** Strictly `senseId`-matched prior saved encounters rendered inside a unified tab. */
  history?: {
    count: number;
    content: ReactNode;
  };
};
type PanelTab = "recommended" | "dictionary" | "history";
const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const label = "font-sans text-sm leading-5 text-muted";

/** Frontend-only presentation contract. A future resolver supplies the position data and actions. */
export function WordSensePanel({
  resolution,
  community,
  communityContent,
  footerContent,
  communityEditor,
  communityCredit,
  standardCredit,
  vote,
  onVote,
  onWrite,
  onRetry,
  onReport,
  onNoMatch,
  onStandardWrong,
  history,
}: WordSensePanelProps) {
  const { t } = useT();
  const id = useId();
  const [selectedTab, setSelectedTab] = useState<PanelTab>("recommended");
  const [feedback, setFeedback] = useState(false);
  const explanation = community?.meaning.trim() ? community : undefined;
  const mapped = resolution.kind === "mapped";
  const senses = mapped
    ? [resolution.sense]
    : resolution.kind === "unmapped"
      ? resolution.senses
      : [];
  const unresolved = resolution.kind === "unmapped" && senses.length > 0;
  const hasCommunityContent = Boolean(communityContent);
  const hasCommunity = Boolean(explanation) || hasCommunityContent;
  const hasBothMeanings = hasCommunity && mapped;
  const samePos = Boolean(
    hasBothMeanings &&
      explanation?.pos &&
      mapped &&
      explanation.pos.trim().toLowerCase() === resolution.sense.pos.trim().toLowerCase(),
  );
  const recommended = hasCommunity || mapped;
  const hasHistory = Boolean(history && history.count > 0 && (mapped || unresolved));
  const hasCommunityAndCandidates = hasCommunity && unresolved;
  const tabList: PanelTab[] = [];
  if (mapped) {
    if (hasHistory) {
      tabList.push("recommended", "history");
    }
  } else if (unresolved) {
    if (hasCommunityAndCandidates) {
      tabList.push("recommended", "dictionary");
      if (hasHistory) tabList.push("history");
    } else if (hasHistory) {
      tabList.push("dictionary", "history");
    }
  }
  const tabs = tabList.length > 1;
  const defaultTab: PanelTab = mapped
    ? "recommended"
    : hasCommunityAndCandidates
      ? "recommended"
      : "dictionary";
  const active: PanelTab = tabs
    ? tabList.includes(selectedTab)
      ? selectedTab
      : defaultTab
    : recommended
      ? "recommended"
      : "dictionary";
  const canVote = vote.eligibility === "verified" && vote.error !== "fixed";
  const compactCandidates = unresolved && !explanation;
  const reason = !unresolved
    ? undefined
    : vote.eligibility === "guest"
      ? t("card.senses.guest")
      : vote.eligibility === "unverified"
        ? t("card.senses.unverified")
        : vote.eligibility === "loading"
          ? t("card.senses.authLoading")
          : vote.eligibility === "unavailable"
            ? t("card.senses.voteUnavailable")
            : undefined;
  function choose(senseId: string) {
    if (!unresolved || !canVote || !senses.some((sense) => sense.id === senseId)) return;
    onVote(vote.selectedId === senseId ? null : senseId);
  }
  function tabKey(event: KeyboardEvent<HTMLButtonElement>, tab: PanelTab) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) || tabList.length < 2) return;
    event.preventDefault();
    const currentIndex = tabList.indexOf(tab);
    const lastIndex = tabList.length - 1;
    let nextIndex = currentIndex < 0 ? 0 : currentIndex;
    if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = lastIndex;
    else if (event.key === "ArrowRight") nextIndex = (nextIndex + 1) % tabList.length;
    else nextIndex = (nextIndex - 1 + tabList.length) % tabList.length;
    const next = tabList[nextIndex] ?? tabList[0] ?? "recommended";
    setSelectedTab(next);
    document.getElementById(`${id}-${next}-tab`)?.focus();
  }
  const noMatchButton = onNoMatch ? (
    <button
      type="button"
      className={cn("min-h-11 text-left font-sans text-sm text-accent", focus)}
      onClick={onNoMatch}
      data-sense-no-match
    >
      {t("card.senses.noMatch")}
    </button>
  ) : null;
  const writeButton = (
    <button
      type="button"
      onClick={onWrite}
      className={cn("min-h-8 font-sans text-[0.75rem] font-medium text-accent hover:underline", focus)}
    >
      {t("card.feedbackAddMeaning")}
    </button>
  );
  const inlineStandardWrong = Boolean(hasBothMeanings && communityContent && !footerContent && onStandardWrong);
  return (
    <div data-word-sense-panel className="min-w-0 text-ink">
      {tabs ? (
        <div
          className="sense-seg-track mb-4"
          role="tablist"
          aria-label={t("card.senses.views")}
        >
          {tabList.map((tab) => (
            <button
              key={tab}
              id={`${id}-${tab}-tab`}
              type="button"
              role="tab"
              aria-selected={active === tab}
              aria-controls={tab === "history" && active !== "history" ? undefined : `${id}-${tab}-panel`}
              tabIndex={active === tab ? 0 : -1}
              className={cn("sense-seg-tab", focus, active === tab ? "sense-seg-on" : "sense-seg-off")}
              onClick={() => setSelectedTab(tab)}
              onKeyDown={(event) => tabKey(event, tab)}
              data-sense-tab={tab}
            >
              {tab === "history" ? (
                <>
                  <span>{t("card.senses.history")}</span>
                  <span
                    className={cn(
                      "text-[0.72rem] font-semibold leading-none tabular-nums",
                      active === "history" ? "text-accent" : "text-faint",
                    )}
                    data-sense-history-count
                  >
                    {history?.count ?? 0}
                  </span>
                </>
              ) : tab === "recommended" ? (
                t(mapped ? "card.senses.meaning" : "card.senses.recommended")
              ) : (
                t("card.senses.dictionary")
              )}
            </button>
          ))}
        </div>
      ) : null}
      {recommended ? (
        <div
          id={`${id}-recommended-panel`}
          role={tabs ? "tabpanel" : undefined}
          aria-labelledby={tabs ? `${id}-recommended-tab` : undefined}
          hidden={active !== "recommended"}
          data-recommended-meanings
        >
          {explanation || communityContent ? (
            <section data-community-explanation aria-labelledby={`${id}-community`}>
              <div className="flex items-baseline gap-2">
                {explanation?.pos ? (
                  <span
                    className="dictionary-pos text-[0.875rem] leading-snug"
                    data-pos={explanation.pos.toLowerCase()}
                    data-word-pos
                    lang="en"
                  >
                    {explanation.pos}
                  </span>
                ) : null}
                <span
                  id={`${id}-community`}
                  className="font-sans text-[0.72rem] font-medium tracking-[0.02em] text-faint"
                >
                  {t(community?.kind === "signed" ? "card.senses.signed" : "card.senses.community")}
                </span>
              </div>
              {explanation ? (
                communityContent ? (
                  <div className="mt-1.5">{communityContent}</div>
                ) : (
                  <p className="mt-1.5 break-words font-display text-[1.21875rem] leading-[1.55] tracking-[-0.005em] text-ink">
                    {explanation.meaning}
                  </p>
                )
              ) : (
                <div className="mt-1.5">{communityContent}</div>
              )}
            </section>
          ) : null}
          {mapped ? (
            <section
              className={hasBothMeanings ? "sense-hairline mt-4 pt-3.5" : ""}
              aria-labelledby={`${id}-standard`}
              data-fixed-standard
              data-standard-tier={hasBothMeanings ? "secondary" : "primary"}
            >
              <div className="flex items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  {!hasBothMeanings && resolution.sense.pos ? (
                    <span
                      className="dictionary-pos text-[0.875rem] leading-snug"
                      data-pos={resolution.sense.pos.toLowerCase()}
                      lang="en"
                    >
                      {resolution.sense.pos}
                    </span>
                  ) : null}
                  <span
                    id={`${id}-standard`}
                    className={cn(
                      "font-sans text-[0.72rem] font-medium text-faint",
                      hasBothMeanings ? "tracking-[0.03em]" : "tracking-[0.02em]",
                    )}
                  >
                    {t("card.senses.standard")}
                  </span>
                  {hasBothMeanings && resolution.sense.pos && !samePos ? (
                    <span
                      className="dictionary-pos text-[0.8125rem] leading-snug"
                      data-pos={resolution.sense.pos.toLowerCase()}
                      lang="en"
                    >
                      {resolution.sense.pos}
                    </span>
                  ) : null}
                </div>
                {inlineStandardWrong && onStandardWrong ? (
                  <button
                    type="button"
                    className={cn(
                      "relative shrink-0 rounded font-sans text-[0.72rem] text-faint after:absolute after:-inset-x-2 after:-inset-y-2 after:content-[''] hover:text-ink hover:underline",
                      focus,
                    )}
                    onClick={onStandardWrong}
                    aria-label={t("card.senses.standardWrong")}
                    title={t("card.senses.standardWrong")}
                    data-standard-wrong
                  >
                    {t("card.senses.standardWrongShort")}
                  </button>
                ) : null}
              </div>
              <div data-standard-senses>
                <div data-sense-id={resolution.sense.id} className={hasBothMeanings ? "mt-1" : "mt-1.5"}>
                  <p
                    className={cn(
                      "break-words font-display",
                      hasBothMeanings
                        ? "text-[0.9375rem] leading-[1.6] text-muted"
                        : "text-[1.21875rem] leading-[1.55] tracking-[-0.005em] text-ink",
                    )}
                  >
                    {resolution.sense.meaning}
                  </p>
                </div>
              </div>
              {standardCredit ? <div className="mt-2" data-standard-match-credit>{standardCredit}</div> : null}
              {!hasCommunity ? (
                <section className="sense-hairline mt-4 pt-2.5" data-community-invitation>
                  {!communityEditor ? (
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-sans text-[0.75rem]">
                      <button
                        type="button"
                        onClick={onWrite}
                        className={cn("font-medium text-accent hover:underline", focus)}
                        data-write-community
                      >
                        {t("card.senses.writeCommunity")}
                      </button>
                      {onStandardWrong ? (
                        <button
                          type="button"
                          className={cn(
                            "relative shrink-0 rounded font-sans text-[0.72rem] text-faint after:absolute after:-inset-x-2 after:-inset-y-2 after:content-[''] hover:text-ink hover:underline",
                            focus,
                          )}
                          onClick={onStandardWrong}
                          aria-label={t("card.senses.standardWrong")}
                          title={t("card.senses.standardWrong")}
                          data-standard-wrong
                        >
                          {t("card.senses.standardWrong")}
                        </button>
                      ) : null}
                    </div>
                  ) : (
                    <div className="grid gap-2">
                      {communityEditor}
                      {onStandardWrong ? (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            className={cn(
                              "relative shrink-0 rounded font-sans text-[0.72rem] text-faint after:absolute after:-inset-x-2 after:-inset-y-2 after:content-[''] hover:text-ink hover:underline",
                              focus,
                            )}
                            onClick={onStandardWrong}
                            aria-label={t("card.senses.standardWrong")}
                            title={t("card.senses.standardWrong")}
                            data-standard-wrong
                          >
                            {t("card.senses.standardWrong")}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  )}
                </section>
              ) : null}
            </section>
          ) : null}
          {footerContent ? (
            footerContent
          ) : explanation && !communityContent ? (
            <div className="sense-hairline mt-4 pt-2.5" data-sense-footer>
              <div className="flex items-center justify-between gap-2 font-sans text-[0.72rem] text-faint">
                <div className="min-w-0">
                  {communityCredit ??
                    (explanation.author ? (
                      <p className="m-0 break-words">
                        {t("card.senses.from", { name: explanation.author })}
                      </p>
                    ) : null)}
                </div>
                <button
                  type="button"
                  className={cn(
                    "relative shrink-0 rounded font-sans text-[0.72rem] text-faint after:absolute after:-inset-x-2 after:-inset-y-2.5 after:content-[''] hover:text-ink hover:underline",
                    focus,
                  )}
                  aria-label={t("card.feedbackPrompt")}
                  aria-expanded={feedback}
                  aria-controls={feedback ? `${id}-feedback` : undefined}
                  onClick={() => setFeedback((value) => !value)}
                  data-community-feedback
                >
                  {t("card.senses.reportShort")}
                </button>
              </div>
              {feedback ? (
                <div
                  id={`${id}-feedback`}
                  className="sense-hairline mt-2.5 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 pt-2.5 font-sans text-[0.75rem]"
                  data-community-feedback-options
                >
                  {onReport ? (
                    <>
                      <button
                        type="button"
                        className={cn("min-h-8 text-ink hover:underline", focus)}
                        onClick={() => onReport("too_hard")}
                      >
                        {t("card.feedbackTooHard")}
                      </button>
                      <button
                        type="button"
                        className={cn("min-h-8 text-ink hover:underline", focus)}
                        onClick={() => onReport("wrong_meaning")}
                      >
                        {t("card.feedbackWrong")}
                      </button>
                    </>
                  ) : null}
                  {hasBothMeanings && onStandardWrong ? (
                    <button
                      type="button"
                      className={cn("min-h-8 text-ink hover:underline", focus)}
                      onClick={onStandardWrong}
                      aria-label={t("card.senses.standardWrong")}
                      data-standard-wrong
                    >
                      {t("card.senses.standardWrongShort")}
                    </button>
                  ) : null}
                  {writeButton}
                </div>
              ) : null}
              {communityEditor}
            </div>
          ) : null}
        </div>
      ) : null}
      {!mapped ? (
        <div
          id={`${id}-dictionary-panel`}
          role={tabs ? "tabpanel" : undefined}
          aria-labelledby={tabs ? `${id}-dictionary-tab` : undefined}
          hidden={active !== "dictionary"}
          data-dictionary-meanings
        >
          <div className={label}>
            {t(unresolved ? "card.senses.candidates" : "card.senses.standard")}
          </div>
          {senses.length > 0 ? (
            <ul
              data-standard-senses
              className={cn(
                "m-0 list-none divide-y divide-line p-0",
                compactCandidates && "text-[0.9375rem]",
              )}
              aria-busy={vote.pending}
            >
              {senses.map((sense) => (
                <li
                  key={sense.id}
                  data-sense-id={sense.id}
                  className={cn(
                    "flex items-start",
                    compactCandidates ? "gap-1.5 py-1" : "gap-3 py-3",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    {sense.pos ? (
                      <div
                        className={cn(
                          "dictionary-pos text-xs leading-4",
                          compactCandidates ? "mb-0" : "mb-1",
                        )}
                        data-pos={sense.pos.toLowerCase()}
                      >
                        {sense.pos}
                      </div>
                    ) : null}
                    <p
                      className={cn(
                        "break-words font-display leading-snug",
                        compactCandidates ? "text-[0.9375rem]" : "text-lg leading-relaxed",
                      )}
                    >
                      {sense.meaning}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-sense-vote={sense.id}
                    aria-label={t(
                      vote.selectedId === sense.id ? "card.senses.cancelVote" : "card.senses.vote",
                      { meaning: sense.meaning },
                    )}
                    title={t(
                      vote.selectedId === sense.id
                        ? "card.senses.removeChoice"
                        : "card.senses.fitsHere",
                    )}
                    aria-pressed={vote.selectedId === sense.id}
                    aria-describedby={reason ? `${id}-eligibility` : undefined}
                    disabled={!canVote}
                    onClick={() => choose(sense.id)}
                    className={cn(
                      cn(
                        "inline-flex shrink-0 items-center justify-center rounded font-sans disabled:cursor-not-allowed",
                        compactCandidates
                          ? "min-h-11 min-w-11"
                          : "min-h-11 min-w-11 gap-1.5 px-2 text-sm",
                      ),
                      focus,
                      vote.selectedId === sense.id
                        ? "bg-accent-soft text-accent"
                        : "text-muted enabled:hover:bg-sheet enabled:hover:text-ink",
                    )}
                  >
                    <ThumbsUp aria-hidden size={18} strokeWidth={1.5} fill="none" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="py-3">
              <p role={resolution.kind === "error" ? "alert" : "status"} className={label}>
                {t(
                  resolution.kind === "loading"
                    ? "card.senses.loading"
                    : resolution.kind === "error"
                      ? "card.senses.error"
                      : resolution.kind === "missing"
                        ? "card.senses.missing"
                        : "card.senses.empty",
                )}
              </p>
              {resolution.kind === "error" && onRetry ? (
                <button
                  type="button"
                  className={cn("min-h-11 text-sm text-accent", focus)}
                  onClick={onRetry}
                >
                  {t("card.senses.retry")}
                </button>
              ) : null}
            </div>
          )}
          {reason ? (
            <p id={`${id}-eligibility`} className={cn(label, "pb-2")}>
              {reason}
            </p>
          ) : null}
          {unresolved ? (
            <div aria-live="polite" aria-atomic className={label}>
              {vote.pending ? (
                <p className="pb-2">{t("card.senses.pending")}</p>
              ) : vote.error === "failed" ? (
                <div className="pb-2 text-warn">
                  <p>{t("card.senses.voteFailed")}</p>
                  {onRetry ? <button type="button" className={cn("min-h-11 text-sm underline", focus)} onClick={onRetry}>{t("card.senses.retry")}</button> : null}
                </div>
              ) : vote.error === "fixed" ? (
                <p className="pb-2">{t("card.senses.voteFixed")}</p>
              ) : vote.eligibility === "verified" &&
                vote.acknowledged &&
                senses.some((sense) => sense.id === vote.selectedId) ? (
                <p className="pb-2" data-sense-choice-saved>
                  {t("card.senses.choiceSaved")}
                </p>
              ) : vote.eligibility === "verified" &&
                vote.acknowledged &&
                vote.selectedId === null ? (
                <p className="pb-2">{t("card.senses.choiceRemoved")}</p>
              ) : null}
            </div>
          ) : null}
          {resolution.kind === "unmapped" || resolution.kind === "missing" ? noMatchButton : null}
          {!explanation && communityEditor ? (
            <section className="mt-3 border-t border-line pt-3" data-community-content>
              {communityEditor}
            </section>
          ) : null}
        </div>
      ) : null}
      {hasHistory && history && active === "history" ? (
        <div
          id={`${id}-history-panel`}
          role="tabpanel"
          aria-labelledby={`${id}-history-tab`}
          data-sense-history
        >
          {history.content}
        </div>
      ) : null}
    </div>
  );
}
