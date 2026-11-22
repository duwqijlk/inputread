import * as Dialog from "@radix-ui/react-dialog";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  ArrowRight,
  BookPlus,
  Check,
  ChevronRight,
  CheckCircle2,
  Cloud,
  FileJson,
  FilePlus2,
  Info,
  MoreVertical,
  Pencil,
  RotateCw,
  Search,
  Share2,
  Trash2,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { listPackRecords, type PackRecord } from "@/lib/book-db";
import { holdOffersUpdate, type ListHoldWhy } from "@/lib/word-list-plan";
import { updateInstalledBooks, useListUpdates } from "@/lib/word-list-update";
import {
  overallProgress,
  relativeTime,
  useProgress,
  type BookProgress,
} from "@/lib/progress-store";
import { useVocab } from "@/lib/vocab-store";
import type { Book, VocabEntry } from "@/lib/vocab-model";
import { useT, type Key } from "@/lib/i18n";
import { useClassicBookIds, useClassicsRunning } from "@/lib/classics";
import { bookHasUserWork } from "@/lib/shelf-work";
import { bookSyncKey } from "@/lib/sync-merge";
import { countsByBookKey } from "@/lib/wordbook";
import { useShelfRemove } from "@/lib/shelf-remove";
import { SHELF_MENU_ARM_MS, shelfPressDown, shelfPressMove, shelfPressRelease } from "@/lib/phone-gestures";
import { BookCover, talkCoverTone, useCovers, type CoverLook } from "@/components/book-cover";
import { useBookTone } from "@/lib/cover-tone";
import { ShelfBookInfo } from "@/components/shelf-book-info";
import { isTedBook, useSpeechBookIds } from "@/lib/speech-books";
import { navigate } from "@/lib/router";
import { BookTag, BookTags } from "@/components/cover-marks";
import { btn, cn, field, ProgressBar, ProgressRing, selectCls } from "@/components/ui";
import { compareLexile } from "@/lib/lexile";
import { compareSeriesPlace } from "@/lib/discover-rails";
import { asFinishedAt, matchesFinished, type FinishedFilter } from "@/lib/reading-stats";
import { LazyShareDialog } from "@/components/share-button";
import {
  DifficultyControls,
  matchesBand,
  type BandChoice,
  type SortChoice,
} from "@/components/lexile-ui";
import {
  bookCardGrid,
  bookCardShell,
  cardAuthorClass,
  cardTitleClass,
  FilterMenu,
  ListFilters,
  type SeriesChoice,
} from "@/components/list-filters";

type Row = {
  book: Book;
  progress: BookProgress | undefined;
  fraction: number;
  words: number;
  due: number;
};

type ListOffer = { why: ListHoldWhy; failure: string };

function offerLine(offer: ListOffer, t: (key: Key, params?: Record<string, string | number>) => string): {
  text: string;
  warn: boolean;
} {
  if (offer.failure) return { text: offer.failure, warn: true };
  if (offer.why === "bookChanged") return { text: t("lists.keptBook"), warn: true };
  return { text: t("lists.newList"), warn: false };
}

/** Update, in the line under the author. Tapping it runs the update. */
function UpdateTag({
  title,
  offer,
  busy,
  onUpdate,
}: {
  title: string;
  offer: ListOffer;
  busy: boolean;
  onUpdate: () => void;
}) {
  const { t } = useT();
  const line = offerLine(offer, t);
  const label = busy ? t("lists.updating") : t("pack.update");
  return (
    <BookTag
      tone="action"
      onClick={onUpdate}
      disabled={busy}
      title={line.text}
      aria-label={busy ? `${label}: ${title}` : t("lists.tagAria", { title })}
      data-list-update={offer.why}
      data-list-update-button=""
    >
      <RotateCw className={cn("size-3", busy && "animate-spin")} strokeWidth={2.5} aria-hidden />
      {label}
    </BookTag>
  );
}

/** A speech's drawn cover is the talk look, as on Discover. */
function lookOf(speeches: ReadonlySet<string>, bookId: string): CoverLook {
  if (!speeches.has(bookId)) return "book";
  return isTedBook(bookId) ? "ted" : "talk";
}

/**
 * The shelf's own note about new word lists: which books, what stays, and one button for all of them.
 * A book whose last try kept its old list is left to its own card, where the reason is shown.
 */
function ListUpdatesStrip({
  rows,
  covers,
  step,
  onUpdateAll,
}: {
  rows: readonly Row[];
  covers: Record<string, string>;
  step: { done: number; total: number } | null;
  onUpdateAll: () => void;
}) {
  const { t, tn } = useT();
  const speeches = useSpeechBookIds();
  const shown = rows.slice(0, 4);
  return (
    <section
      className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-accent-soft/70 px-4 py-3 sm:px-5"
      aria-label={tn("lists.strip", rows.length)}
      data-lists-ready
    >
      <div className="flex shrink-0 -space-x-3" aria-hidden>
        {shown.map((row) => (
          <div key={row.book.id} className="w-9 overflow-hidden rounded-[3px] shadow-sm ring-2 ring-card sm:w-10">
            <BookCover title={row.book.title} author={row.book.author} cover={covers[row.book.id]} look={lookOf(speeches, row.book.id)} />
          </div>
        ))}
      </div>
      <div className="grid min-w-0 flex-1 basis-48 gap-0.5">
        <p className="font-semibold text-ink">{tn("lists.strip", rows.length)}</p>
        <p className="text-sm leading-snug text-muted">
          {step ? t("lists.updatingStep", { done: Math.min(step.done + 1, step.total), total: step.total }) : t("lists.stripBody")}
        </p>
      </div>
      <button
        type="button"
        className={cn(btn.primary, "shrink-0 max-sm:w-full")}
        onClick={onUpdateAll}
        disabled={step !== null}
        data-lists-update-all
      >
        <RotateCw className={cn("size-4", step && "animate-spin")} aria-hidden />
        {rows.length === 1 ? t("pack.update") : t("lists.updateAll")}
      </button>
    </section>
  );
}

function RenameDialog({ book, onClose }: { book: Book | null; onClose: () => void }) {
  const { t } = useT();
  const renameBook = useVocab((state) => state.renameBook);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  useEffect(() => {
    if (book) {
      setTitle(book.title);
      setAuthor(book.author);
    }
  }, [book]);
  return (
    <Dialog.Root open={book !== null} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/[0.32]" />
        <Dialog.Content className="anim-pop fixed top-1/2 left-1/2 z-50 w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-float-edge bg-float p-5 text-ink shadow-lift ">
          <Dialog.Title className="font-bold tracking-[-0.02em] text-xl">
            {t("rename.title")}
          </Dialog.Title>
          <Dialog.Description className="sr-only">{t("rename.desc")}</Dialog.Description>
          <form
            className="mt-4 grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!book || !title.trim()) return;
              renameBook(book.id, title, author);
              onClose();
            }}
          >
            <label className="grid gap-1 text-sm font-medium">
              {t("rename.titleField")}
              <input
                className={field}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={80}
                required
              />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              {t("rename.authorField")}
              <input
                className={field}
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                maxLength={80}
              />
            </label>
            <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
              <Dialog.Close className={btn.quiet}>{t("common.cancel")}</Dialog.Close>
              <button type="submit" className={btn.primary}>
                {t("common.save")}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * The shelf's hero (design system ContinueReading): the book being read, on a ground in its own
 * colour (src/lib/cover-tone.ts). The cover stands like a book (page edges, a shadow in the book's
 * colour), the title in Literata, a reading ring with the chapter on desktop, then "Keep reading"
 * and the words saved from this book. On a phone the right column focuses on title, author and a
 * slim 2px progress bar, while Keep reading and the non-wrapping saved-words link share the full-width
 * action row below (wrapping as whole items on very narrow screens).
 */
function ContinueCard({
  row,
  cover,
  offer,
  updating,
  onOpen,
  onUpdate,
  onNotebook,
}: {
  row: Row;
  cover?: string;
  offer: ListOffer | null;
  updating: boolean;
  onOpen: () => void;
  onUpdate: () => void;
  onNotebook: () => void;
}) {
  const speeches = useSpeechBookIds();
  const { t, tn } = useT();
  const { book, progress, fraction } = row;
  const look = lookOf(speeches, book.id);
  const tone = useBookTone(cover, look !== "book" && !cover ? talkCoverTone(book.title, book.author) : undefined);
  const started = Boolean(progress && progress.updatedAt > 0 && fraction > 0);
  const chapters = progress?.chapters ?? 0;
  const left = progress ? Math.max(0, chapters - (progress.chapter + 1)) : 0;
  const pct = Math.round(fraction * 100);
  return (
    <section
      aria-label={t("shelf.continueReading")}
      className="tone-ground grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-3.5 rounded-2xl p-4 shadow-hero sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-x-11 sm:gap-y-3 sm:px-11 sm:py-9"
      style={tone}
      data-continue-card
    >
      <div className="tone-cover relative sm:row-span-2" data-tilt>
        <button
          type="button"
          onClick={onOpen}
          className="block w-full rounded-cover text-left"
          aria-label={t("shelf.openAria", { title: book.title })}
        >
          <BookCover title={book.title} author={book.author} cover={cover} look={look} />
        </button>
      </div>
      <div className="grid min-w-0 content-center gap-1 sm:content-end sm:gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold text-[var(--book-deep)] sm:gap-2 sm:text-[0.8125rem]">
          <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden />
          <span className="truncate">{started ? t("shelf.continueReading") : t("shelf.startReading")}</span>
        </p>
        <h2
          className="font-display text-[1.25rem] leading-[1.2] font-bold tracking-[-0.015em] text-ink break-words [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:3] overflow-hidden sm:text-[2.5rem] sm:leading-[1.1] sm:[-webkit-line-clamp:2]"
          lang="en"
        >
          {book.title}
        </h2>
        {book.author ? (
          <p className="truncate text-[0.8125rem] text-muted sm:text-[0.9375rem]" lang="en">
            {book.author}
          </p>
        ) : null}
        {started ? (
          <div className="mt-1 flex min-w-0 items-center gap-2 sm:hidden" data-continue-phone-meta>
            <ProgressBar
              value={fraction}
              label={t("shelf.readPct", { n: pct })}
              className="flex-1 bg-ink/[0.14]"
            />
            <span className="shrink-0 text-xs font-bold tabular-nums text-muted" aria-hidden>
              {pct}%
            </span>
          </div>
        ) : chapters > 0 ? (
          <p className="mt-0.5 text-xs font-semibold text-muted sm:hidden" data-continue-phone-meta>
            {tn("shelf.chaptersTotal", chapters)}
          </p>
        ) : null}
        {offer ? (
          <BookTags>
            <UpdateTag title={book.title} offer={offer} busy={updating} onUpdate={onUpdate} />
          </BookTags>
        ) : null}
      </div>
      <div className="col-span-2 grid gap-3.5 sm:col-span-1 sm:col-start-2 sm:content-start">
        {started && progress ? (
          <div className="hidden items-center gap-3.5 sm:flex" data-continue-progress>
            <ProgressRing value={fraction} label={t("shelf.readPct", { n: pct })} />
            <div className="grid gap-0.5">
              <b className="text-[0.9375rem] font-bold tabular-nums">
                {t("shelf.chapterOf", { n: progress.chapter + 1, total: chapters })}
              </b>
              <span className="text-[0.8125rem] text-muted">
                {[tn("shelf.chaptersLeft", left), progress.updatedAt ? t("shelf.readAgo", { time: relativeTime(progress.updatedAt) }) : ""]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
          </div>
        ) : chapters > 0 ? (
          <p className="hidden text-[0.9375rem] font-bold sm:block">{tn("shelf.chaptersTotal", chapters)}</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <button
            type="button"
            className={cn(btn.primary, "flex-[1_0_auto] px-5 sm:flex-none sm:px-6")}
            onClick={onOpen}
            data-continue-open
          >
            {started ? t("shelf.continue") : t("shelf.start")}
          </button>
          {row.words > 0 ? (
            <button
              type="button"
              className="inline-flex min-h-11 shrink-0 items-center gap-0.5 whitespace-nowrap px-1 text-sm font-bold text-accent hover:underline hover:underline-offset-4 sm:hidden"
              onClick={onNotebook}
              aria-label={tn("shelf.bookWords", row.words)}
              data-continue-words="phone"
            >
              {tn("shelf.bookWordsShort", row.words)}
              <ChevronRight className="size-4 shrink-0" aria-hidden />
            </button>
          ) : null}
          {row.words > 0 ? (
            <button
              type="button"
              className="hidden min-h-11 items-center gap-1 whitespace-nowrap px-1.5 text-[0.9375rem] font-bold text-accent hover:underline hover:underline-offset-4 sm:inline-flex"
              onClick={onNotebook}
              data-continue-words="desktop"
            >
              {tn("shelf.bookWords", row.words)}
              <ChevronRight className="size-4 shrink-0" aria-hidden />
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}


function ShelfSkeleton() {
  return (
    <div className="grid gap-6 sm:gap-8" aria-busy="true">
      <div className="h-52 animate-pulse rounded-2xl bg-sheet sm:h-72" />
      <div className={bookCardGrid}>
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="grid gap-2">
            <div className="aspect-cover animate-pulse rounded-cover bg-sheet" />
            <div className="h-4 w-3/4 animate-pulse rounded bg-sheet" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** An empty shelf: a quiet book-spine vignette, one short note, and a clear door to Discover. */
function EmptyShelf({ onDiscover, onGuide }: { onDiscover: () => void; onGuide?: () => void }) {
  const { t } = useT();
  return (
    <div className="flex min-h-[54dvh] items-center justify-center px-4 py-8" data-empty-shelf>
      <div className="grid w-full max-w-[21rem] justify-items-center text-center">
        <svg width="96" height="68" viewBox="0 0 96 68" fill="none" className="mb-5" aria-hidden>
          <rect x="17" y="16" width="17" height="44" rx="2.5" className="fill-sheet stroke-edge/70" strokeWidth="1.5" />
          <line x1="21" y1="24" x2="30" y2="24" className="stroke-edge/60" strokeWidth="1.5" strokeLinecap="round" />
          <rect x="37" y="9" width="19" height="51" rx="2.5" className="fill-accent-soft stroke-accent/45" strokeWidth="1.5" />
          <line x1="42" y1="18" x2="51" y2="18" className="stroke-accent/55" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="42" y1="23" x2="48" y2="23" className="stroke-accent/35" strokeWidth="1.5" strokeLinecap="round" />
          <g transform="rotate(-12 65 60)">
            <rect x="65" y="19" width="15" height="41" rx="2.5" className="fill-sheet stroke-edge/70" strokeWidth="1.5" />
            <line x1="69" y1="27" x2="76" y2="27" className="stroke-edge/60" strokeWidth="1.5" strokeLinecap="round" />
          </g>
          <line x1="8" y1="61" x2="88" y2="61" className="stroke-line" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <h2 className="text-xl font-bold tracking-[-0.02em] text-ink">
          {t("shelf.emptyTitle")}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted text-balance">
          {t("shelf.emptyBody")}
        </p>
        <button
          type="button"
          className={cn(btn.primary, "mt-6 px-5")}
          onClick={onDiscover}
          data-empty-discover
        >
          {t("shelf.findBooks")}
          <ArrowRight className="nudge-x size-4" aria-hidden />
        </button>
        {onGuide ? (
          <button
            type="button"
            className="mt-2 inline-flex min-h-10 items-center px-3 text-sm text-faint hover:text-ink"
            onClick={onGuide}
            data-empty-guide
          >
            {t("shelf.emptyGuide")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

const menuItem =
  "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-sm outline-none data-[highlighted]:bg-accent-soft";

/** Phones use a 3-column shelf. A passing touch on the corner menu must not open it. */
const PHONE_SHELF_QUERY = "(max-width: 639px)";

function usePhoneShelf(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(PHONE_SHELF_QUERY);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia(PHONE_SHELF_QUERY).matches,
    () => false,
  );
}

function BookCard({
  row,
  cover,
  classic,
  fileHere,
  offer,
  updating,
  onOpen,
  onNotebook,
  onAddList,
  onRename,
  onUpdate,
  phoneMenu,
}: {
  row: Row;
  cover?: string;
  classic: boolean;
  /** null until local file presence has been read; false when only the shelf card is here */
  fileHere: boolean | null;
  offer: ListOffer | null;
  updating: boolean;
  onOpen: () => void;
  onNotebook: () => void;
  onAddList: () => void;
  onRename: () => void;
  onUpdate: () => void;
  /** On a phone the menu opens on a second tap. A long press does not open it. */
  phoneMenu: boolean;
}) {
  const speeches = useSpeechBookIds();
  const { t } = useT();
  const { book } = row;
  const hintId = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const infoPending = useRef(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const [armed, setArmed] = useState(false);
  const press = useRef({
    arm: "idle" as "idle" | "wait" | "armed" | "scroll",
    x: 0,
    y: 0,
    timer: 0,
    suppress: false,
  });
  useEffect(() => () => window.clearTimeout(press.current.timer), []);
  const pct = Math.round(row.fraction * 100);
  const finished = asFinishedAt(book.finishedAt) !== undefined;
  const setBookFinished = useVocab((state) => state.setBookFinished);
  const [sharing, setSharing] = useState(false);
  const missingLocalFile = Boolean(book.needsEpub || (book.source === "epub" && fileHere === false));
  const hasLowMatch =
    typeof book.matchRate === "number" && Number.isFinite(book.matchRate) && book.matchRate >= 0 && book.matchRate < 80;
  const hasWarnNotice = hasLowMatch || Boolean(offer && offerLine(offer, t).warn);
  return (
    <li className={bookCardShell}>
      <div className="relative">
        <button
          type="button"
          onClick={onOpen}
          className={cn(
            "block w-full rounded-cover text-left",
            missingLocalFile && "opacity-85 transition-opacity hover:opacity-100",
          )}
          aria-label={t("shelf.openAria", { title: book.title })}
          data-tilt
        >
          <BookCover title={book.title} author={book.author} cover={cover} look={lookOf(speeches, book.id)} />
        </button>
        {missingLocalFile ? (
          <span
            className="pointer-events-none absolute right-1.5 bottom-1.5 z-[2] inline-flex size-6 items-center justify-center rounded-full border border-line bg-paper text-muted shadow-sm"
            role="img"
            aria-label={book.needsEpub ? t("shelf.needsEpub") : t("shelf.fileMissing")}
            title={book.needsEpub ? t("shelf.needsEpub") : t("shelf.fileMissing")}
            {...(book.needsEpub ? { "data-needs-epub": "" } : { "data-file-missing": "" })}
          >
            {book.needsEpub ? (
              <FilePlus2 className="size-3.5" aria-hidden />
            ) : (
              <Cloud className="size-3.5" aria-hidden />
            )}
          </span>
        ) : null}
      </div>
      <div className="grid flex-1 content-start gap-1">
        <div className="flex items-start gap-1">
          {/* The two-line clamp sits on a span: on a <button> engines drop the -webkit-box display
              (Chrome clips with no ellipsis, iPhone Safari may not clamp at all), so a long speech
              title ran on and the shelf rows lost their even height. Discover's cards do the same. */}
          <button
            type="button"
            onClick={onOpen}
            className="min-w-0 flex-1 text-left"
            lang="en"
          >
            <span className={cardTitleClass} data-shelf-title>
              {book.title}
            </span>
          </button>
          <Menu.Root open={menuOpen} onOpenChange={setMenuOpen}>
            <Menu.Trigger
              ref={menuTrigger}
              className={cn(
                "relative inline-flex min-h-9 min-w-7 w-7 shrink-0 touch-manipulation items-center justify-center rounded-full text-faint select-none transition-colors hover:bg-sheet hover:text-ink -mr-1 sm:w-8 sm:-mr-1.5 [-webkit-touch-callout:none]",
                armed && "bg-accent-soft text-accent ring-1 ring-accent/40",
              )}
              aria-label={t("shelf.moreAria", { title: book.title })}
              aria-describedby={armed ? hintId : undefined}
              data-shelf-more={offer ? "update" : "menu"}
              data-shelf-arm={armed ? "" : undefined}
              onPointerDown={(event) => {
                if (!phoneMenu || menuOpen || event.button !== 0) return;
                // Keep the browser from starting a text selection or opening on this press.
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                window.clearTimeout(press.current.timer);
                press.current.suppress = false;
                press.current.arm = shelfPressDown(press.current.arm);
                press.current.x = event.clientX;
                press.current.y = event.clientY;
              }}
              onPointerMove={(event) => {
                if (press.current.arm !== "wait" && press.current.arm !== "armed") return;
                const dx = event.clientX - press.current.x;
                const dy = event.clientY - press.current.y;
                press.current.arm = shelfPressMove(press.current.arm, dx * dx + dy * dy);
              }}
              onPointerUp={() => {
                if (press.current.suppress) {
                  press.current.suppress = false;
                  press.current.arm = "idle";
                  setArmed(false);
                  return;
                }
                if (press.current.arm === "idle") return;
                const action = shelfPressRelease(press.current.arm);
                if (action === "menu") {
                  press.current.arm = "idle";
                  setArmed(false);
                  setMenuOpen(true);
                  return;
                }
                if (action === "arm") {
                  press.current.arm = "armed";
                  setArmed(true);
                  press.current.timer = window.setTimeout(() => {
                    if (press.current.arm !== "armed") return;
                    press.current.arm = "idle";
                    setArmed(false);
                  }, SHELF_MENU_ARM_MS);
                  return;
                }
                press.current.arm = "idle";
                setArmed(false);
              }}
              onPointerCancel={() => {
                window.clearTimeout(press.current.timer);
                press.current.arm = "idle";
                press.current.suppress = false;
                setArmed(false);
              }}
              onContextMenu={(event) => {
                if (!phoneMenu) return;
                // A long press selects text on a phone. It does not open this menu.
                event.preventDefault();
                window.clearTimeout(press.current.timer);
                press.current.suppress = true;
                press.current.arm = "idle";
                setArmed(false);
              }}
            >
              <MoreVertical className="size-4" aria-hidden />
              {armed ? (
                <span
                  id={hintId}
                  className="pointer-events-none absolute top-1/2 right-full z-20 mr-1 -translate-y-1/2 whitespace-nowrap rounded border border-float-edge bg-float px-2 py-1 text-[11px] leading-none font-bold text-accent shadow-lift"
                >
                  {t("shelf.moreAgain")}
                </span>
              ) : null}
              {offer ? (
                <span className="absolute top-2 right-2 size-2 rounded-full bg-accent" data-shelf-update-dot="" />
              ) : hasWarnNotice ? (
                <span className="absolute top-2 right-2 size-2 rounded-full bg-warn" data-shelf-warn-dot="" />
              ) : null}
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content
                onCloseAutoFocus={(event) => {
                  if (!infoPending.current) return;
                  // Let the menu unmount before the dialog takes focus (and the pointer lock).
                  event.preventDefault();
                  infoPending.current = false;
                  setInfoOpen(true);
                }}
                align="end"
                sideOffset={4}
                className="anim-pop z-50 min-w-44 rounded-2xl border border-float-edge bg-float p-1.5 text-ink shadow-lift "
              >
                {offer ? (
                  <Menu.Item
                    className={menuItem}
                    disabled={updating}
                    onSelect={onUpdate}
                    data-list-update-menu=""
                  >
                    <RotateCw className={cn("size-4", updating && "animate-spin")} aria-hidden />
                    {updating ? t("lists.updating") : t("pack.update")}
                  </Menu.Item>
                ) : null}
                <Menu.Item
                  className={menuItem}
                  onSelect={() => { infoPending.current = true; }}
                  data-shelf-info-menu=""
                >
                  <Info className="size-4" aria-hidden />
                  {t("shelf.info")}
                </Menu.Item>
                <Menu.Item className={menuItem} onSelect={onNotebook}>
                  <BookPlus className="size-4" aria-hidden />
                  {t("shelf.menuWords")}
                  {row.due > 0 ? (
                    <span className="ml-auto text-xs font-medium text-accent tabular-nums" data-shelf-menu-due="">
                      {t("shelf.due", { n: row.due })}
                    </span>
                  ) : null}
                </Menu.Item>
                {book.source === "epub" ? (
                  <Menu.Item className={menuItem} onSelect={onAddList}>
                    <FileJson className="size-4" aria-hidden />
                    {t("shelf.menuAddList")}
                  </Menu.Item>
                ) : null}
                <Menu.Item
                  className={menuItem}
                  onSelect={() => setBookFinished(book.id, !finished)}
                  data-shelf-finish-menu={finished ? "undo" : "mark"}
                >
                  <CheckCircle2 className="size-4" aria-hidden />
                  {finished ? t("finished.unmark") : t("finished.mark")}
                </Menu.Item>
                {finished ? (
                  <Menu.Item className={menuItem} onSelect={() => setSharing(true)} data-shelf-share-menu="">
                    <Share2 className="size-4" aria-hidden />
                    {t("share.menuFinished")}
                  </Menu.Item>
                ) : null}
                <Menu.Item className={menuItem} onSelect={onRename}>
                  <Pencil className="size-4" aria-hidden />
                  {t("shelf.menuEdit")}
                </Menu.Item>
                <Menu.Separator className="my-1 h-px bg-line" />
                <Menu.Item
                  className={cn(menuItem, "text-warn data-[highlighted]:bg-warn-soft")}
                  data-shelf-remove=""
                  onSelect={() =>
                    useShelfRemove.getState().ask(
                      book,
                      bookHasUserWork({
                        source: book.source,
                        needsEpub: book.needsEpub,
                        classic,
                        savedWords: row.words,
                        progress: row.progress ?? null,
                      }),
                      row.words,
                    )
                  }
                >
                  <Trash2 className="size-4" aria-hidden />
                  {t("discover.remove")}
                </Menu.Item>
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
        </div>
        <p className={cardAuthorClass} lang="en">
          {book.author}
        </p>
        {finished ? (
          <span
            className="mt-0.5 inline-flex items-center gap-1 text-[0.75rem] leading-4 font-semibold text-accent"
            data-shelf-finished=""
          >
            <Check className="size-3.5 stroke-[2.5]" aria-hidden />
            {t("finished.badge")}
          </span>
        ) : book.source === "epub" && pct > 0 ? (
          <div className="mt-1 flex items-center gap-2">
            <ProgressBar
              value={row.fraction}
              className="h-[3px] flex-1 rounded-full bg-ink/[0.08]"
              label={t("shelf.progressFor", { title: book.title })}
            />
            <span className="text-[11px] font-medium text-faint tabular-nums">{pct}%</span>
          </div>
        ) : null}
        <LazyShareDialog what={{ kind: "book", bookId: book.id }} open={sharing} onOpenChange={setSharing} />
        <ShelfBookInfo
          book={book}
          classic={classic}
          fileHere={fileHere}
          due={row.due}
          open={infoOpen}
          onOpenChange={setInfoOpen}
          onReturnFocus={() => menuTrigger.current?.focus({ preventScroll: true })}
        />
        {/* Quiet shelf card: keep only cover, title, author, and progress/finished on the grid.
            File status sits as a subtle cover corner icon; updates, old-fashioned notes, and match
            details live in the top banner, menu dot, and Book info sheet. */}
      </div>
      {book.source === "epub" || book.needsEpub ? null : (
        <p className="mt-auto flex min-h-11 items-center text-xs text-muted" data-card-actions>
          {t("shelf.sampleNotebook")}
        </p>
      )}
    </li>
  );
}

export function Shelf({
  books,
  words,
  ready,
  syncing = false,
  storedIds,
  onOpen,
  onNotebook,
  onAddList,
  onGuide,
}: {
  books: Book[];
  words: VocabEntry[];
  ready: boolean;
  syncing?: boolean;
  /** ids whose book file is on this device; null until that list has been read */
  storedIds: Set<string> | null;
  onOpen: (bookId: string) => void;
  onNotebook: (bookId: string) => void;
  onAddList: (bookId: string | null) => void;
  onGuide?: () => void;
}) {
  const { t } = useT();
  const covers = useCovers(books);
  const progress = useProgress((state) => state.items);
  const pendingId = useShelfRemove((state) => state.pending?.bookId ?? "");
  const phoneMenu = usePhoneShelf();
  const classicIds = useClassicBookIds(books.map((book) => book.id).join("|"));
  const installingClassics = useClassicsRunning((state) => state.running);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortChoice>("recent");
  const [band, setBand] = useState<BandChoice>("all");
  const [author, setAuthor] = useState("all");
  const [series, setSeries] = useState<SeriesChoice>("all");
  const [finishedFilter, setFinishedFilter] = useState<FinishedFilter>("all");
  const [renaming, setRenaming] = useState<Book | null>(null);
  const [updatingId, setUpdatingId] = useState("");
  const [packRecords, setPackRecords] = useState<PackRecord[]>([]);
  const holds = useListUpdates((state) => state.holds);
  const failures = useListUpdates((state) => state.failures);
  const listsFinished = useListUpdates((state) => state.finished);
  useEffect(() => {
    let alive = true;
    void listPackRecords()
      .then((rows) => {
        if (alive) setPackRecords(rows);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [listsFinished, books.length]);
  const offerByBook = useMemo(() => {
    const map = new Map<string, ListOffer>();
    for (const record of packRecords) {
      const why = holds[`book:${record.bookId}`];
      if (!why || !holdOffersUpdate(why)) continue;
      map.set(record.bookId, { why, failure: failures[`book:${record.bookId}`] ?? "" });
    }
    return map;
  }, [packRecords, holds, failures]);
  const [step, setStep] = useState<{ done: number; total: number } | null>(null);
  const [batch, setBatch] = useState<Row[]>([]);
  function updateBook(bookId: string) {
    if (updatingId || step) return;
    const book = books.find((item) => item.id === bookId);
    setUpdatingId(bookId);
    void updateInstalledBooks([{ bookId, title: book?.title ?? "" }]).finally(() => setUpdatingId(""));
  }

  const liveBooks = useMemo(
    () => books.filter((book) => book.id !== pendingId),
    [books, pendingId],
  );
  const rows = useMemo<Row[]>(() => {
    const counts = countsByBookKey(words);
    return liveBooks.map((book) => {
      const stat = counts.get(bookSyncKey(book));
      return {
        book,
        progress: progress[book.id],
        fraction: overallProgress(progress[book.id]),
        words: stat?.words ?? 0,
        due: stat?.due ?? 0,
      };
    });
  }, [liveBooks, words, progress]);

  /** Recent first: the book read last, then the book added last. */
  const recent = useMemo(() => {
    const lastOf = (row: Row) => row.progress?.updatedAt ?? 0;
    return [...rows].sort((a, b) => lastOf(b) - lastOf(a) || b.book.updatedAt - a.book.updatedAt);
  }, [rows]);

  const hero = useMemo(() => recent.find((row) => row.book.source === "epub") ?? null, [recent]);

  const authors = useMemo(
    () => [...new Set(rows.map((row) => row.book.author).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [rows],
  );
  const seriesNames = useMemo(
    () => [...new Set(rows.map((row) => row.book.series ?? "").filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [rows],
  );
  // Covers come from the live catalog only (useCovers), the same on every device.
  const shelfCovers = covers;
  const q = query.trim().toLowerCase();
  const visible = useMemo(() => {
    const searched = q
      ? recent.filter((row) => `${row.book.title} ${row.book.author}`.toLowerCase().includes(q))
      : recent;
    let banded = searched.filter((row) => matchesBand(row.book.lexile ?? "", band));
    if (author !== "all") banded = banded.filter((row) => row.book.author === author);
    if (finishedFilter !== "all") banded = banded.filter((row) => matchesFinished(row.book, finishedFilter));
    if (series === "none") banded = banded.filter((row) => !row.book.series);
    else if (series !== "all" && series !== "grouped") banded = banded.filter((row) => row.book.series === series);
    if (series === "grouped") {
      return [...banded].sort(
        (a, b) =>
          (a.book.series ?? "\uffff").localeCompare(b.book.series ?? "\uffff") ||
          compareSeriesPlace(a.book, b.book),
      );
    }
    if (sort === "recent" || sort === "listed") return banded;
    const copy = [...banded];
    if (sort === "title") copy.sort((a, b) => a.book.title.localeCompare(b.book.title) || a.book.author.localeCompare(b.book.author));
    else copy.sort((a, b) => compareLexile(a.book.lexile ?? "", b.book.lexile ?? "", sort) || a.book.title.localeCompare(b.book.title));
    return copy;
  }, [recent, q, band, sort, author, series, finishedFilter]);
  const groups = useMemo(() => {
    if (series !== "grouped") return [];
    const names = [...new Set(visible.map((row) => row.book.series ?? "").filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const blocks = names.map((name) => ({
      key: name,
      title: name,
      rows: visible
        .filter((row) => row.book.series === name)
        .sort((a, b) => compareSeriesPlace(a.book, b.book)),
    }));
    const rest = visible.filter((row) => !row.book.series);
    if (rest.length) blocks.push({ key: "none", title: "", rows: rest });
    return blocks;
  }, [visible, series]);
  const renderCard = (row: Row) => (
    <BookCard
      key={row.book.id}
      row={row}
      cover={shelfCovers[row.book.id]}
      classic={classicIds.has(row.book.id)}
      fileHere={storedIds === null ? null : storedIds.has(row.book.id)}
      offer={offerByBook.get(row.book.id) ?? null}
      updating={updatingId === row.book.id}
      onOpen={() => onOpen(row.book.id)}
      onNotebook={() => onNotebook(row.book.id)}
      onAddList={() => onAddList(row.book.id)}
      onRename={() => setRenaming(row.book)}
      onUpdate={() => updateBook(row.book.id)}
      phoneMenu={phoneMenu}
    />
  );
  const waitingRows = useMemo(
    () => recent.filter((row) => (offerByBook.get(row.book.id)?.failure ?? "") === "" && offerByBook.has(row.book.id)),
    [recent, offerByBook],
  );
  function updateAll() {
    if (updatingId || step || waitingRows.length === 0) return;
    const list = waitingRows.map((row) => ({ bookId: row.book.id, title: row.book.title }));
    setBatch(waitingRows);
    setStep({ done: 0, total: list.length });
    setUpdatingId(list[0].bookId);
    void updateInstalledBooks(list, (done) => {
      setStep({ done, total: list.length });
      setUpdatingId(list[done]?.bookId ?? "");
    }).finally(() => {
      setStep(null);
      setUpdatingId("");
    });
  }
  const filtering =
    band !== "all" ||
    author !== "all" ||
    series !== "all" ||
    finishedFilter !== "all" ||
    (sort !== "recent" && sort !== "listed");
  const anyFinished = useMemo(() => books.some((book) => asFinishedAt(book.finishedAt) !== undefined), [books]);

  return (
    <div className="mx-auto grid max-w-6xl gap-6 px-4 py-6 sm:gap-8 sm:px-6 sm:py-10">
      {!ready || (books.length === 0 && (installingClassics || syncing)) ? (
        <ShelfSkeleton />
      ) : books.length === 0 ? (
        <EmptyShelf onDiscover={() => navigate({ kind: "discover" })} onGuide={onGuide} />
      ) : liveBooks.length === 0 ? null : (
        <>
          {waitingRows.length > 0 || step ? (
            <ListUpdatesStrip
              rows={step ? batch : waitingRows}
              covers={shelfCovers}
              step={step}
              onUpdateAll={updateAll}
            />
          ) : null}
          {hero && !q && !filtering ? (
            <ContinueCard
              row={hero}
              cover={shelfCovers[hero.book.id]}
              offer={offerByBook.get(hero.book.id) ?? null}
              updating={updatingId === hero.book.id}
              onOpen={() => onOpen(hero.book.id)}
              onUpdate={() => updateBook(hero.book.id)}
              onNotebook={() => onNotebook(hero.book.id)}
            />
          ) : null}

          <section className="grid gap-4" aria-label={t("shelf.all")}>
            {/* One row: the "All books" title (wide screens), then the search field and the Filter button. */}
            <div className="flex items-center gap-2 sm:gap-3">
              {hero && !q && !filtering ? (
                <h2 className="mr-auto hidden text-xl font-bold tracking-[-0.02em] sm:block">{t("shelf.all")}</h2>
              ) : null}
              {liveBooks.length >= 2 ? (
                <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
                  <label className="relative block min-w-0 flex-1 sm:w-64 sm:flex-none">
                    <span className="sr-only">{t("shelf.search")}</span>
                    <Search
                      className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
                      aria-hidden
                    />
                    <input
                      className={cn(field, "pl-9")}
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder={t("shelf.search")}
                      type="search"
                      data-shelf-search
                    />
                  </label>
                  <FilterMenu
                    active={sort !== "recent" || band !== "all" || author !== "all" || series !== "all" || finishedFilter !== "all"}
                    render={() => (
                      <>
                        <DifficultyControls
                          sort={sort}
                          sorts={["recent", "easy", "hard", "title"]}
                          onSort={setSort}
                          band={band}
                          onBand={setBand}
                        />
                        {anyFinished || finishedFilter !== "all" ? (
                          <select
                            className={cn(selectCls, "w-auto max-w-full")}
                            aria-label={t("finished.filterLabel")}
                            data-finished-filter
                            value={finishedFilter}
                            onChange={(event) => setFinishedFilter(event.target.value as FinishedFilter)}
                          >
                            <option value="all">{t("finished.filter.all")}</option>
                            <option value="finished">{t("finished.filter.finished")}</option>
                            <option value="unfinished">{t("finished.filter.unfinished")}</option>
                          </select>
                        ) : null}
                        <ListFilters
                          authors={authors}
                          seriesNames={seriesNames}
                          author={author}
                          series={series}
                          onAuthor={setAuthor}
                          onSeries={setSeries}
                        />
                      </>
                    )}
                  />
                </div>
              ) : null}
            </div>

            {visible.length === 0 && q ? (
              <p className="py-10 text-center text-muted">{t("shelf.noMatch", { query })}</p>
            ) : visible.length === 0 ? (
              <p className="py-10 text-center text-muted">{t("lexile.none")}</p>
            ) : (
              series === "grouped" ? (
                <div className="grid gap-8">
                  {groups.map((group) => (
                    <div key={group.key} className="grid gap-4" data-series-group={group.key}>
                      <h3 className="font-bold tracking-[-0.02em] text-lg" lang={group.title ? "en" : undefined}>
                        {group.title || t("shelf.series.none")}
                      </h3>
                      <ul className={bookCardGrid}>
                        {group.rows.map(renderCard)}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : (
              <ul className={bookCardGrid}>{visible.map(renderCard)}</ul>
              )
            )}
          </section>
        </>
      )}

      <RenameDialog book={renaming} onClose={() => setRenaming(null)} />
    </div>
  );
}
