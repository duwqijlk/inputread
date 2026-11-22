import { Avatar } from "@/components/avatar";
import { useT } from "@/lib/i18n";
import { moreLabel } from "@/lib/contributors-file";
import { useBookMaintainers, useContributorMap } from "@/lib/contributors";
import { cn } from "@/components/ui";

/**
 * The readers who maintain a book's word list, floating on the cover's top-left corner (the
 * bottom-right holds the add button): up to three faces, folded so the first is whole and the next
 * two tuck behind it, then how many more ("+5", "99+"), on a small frosted pill so it reads on any
 * cover art. On the cover it sits at the same place on every card, whatever the title's length or
 * the tags below it. Only readers whose explanations were accepted into the list count
 * (contributors.json `books`). Nothing is drawn for a book nobody has maintained yet.
 *
 * `bookRef` is `<catalog>:<id>` (src/lib/catalog-id.ts). Decorative and not tappable: the cover's
 * own button opens the book, and the detail sheet names the readers (BookMaintainerList).
 */
export function BookMaintainers({ bookRef, className }: { bookRef: string; className?: string }) {
  const { t } = useT();
  const books = useBookMaintainers();
  const peopleById = useContributorMap();
  const book = bookRef ? books[bookRef] : undefined;
  if (!book || book.count === 0) return null;
  const faces = book.top
    .map((id) => peopleById.get(id))
    .filter((person): person is NonNullable<typeof person> => Boolean(person));
  const more = moreLabel(book.count, faces.length);
  const label = t("maintainers.aria", { n: book.count });
  return (
    <span
      className={cn(
        // Top-left: the add button holds the bottom-right, and on a 320px phone a Discover cover is
        // 88px wide, too narrow for both in one row. Here it has the cover's whole width.
        "pointer-events-none absolute top-1.5 left-1.5 z-[2] flex max-w-[calc(100%-0.75rem)] items-center gap-0.5 rounded-full leading-none bg-black/45 py-0.5 pr-1 pl-0.5",
        !more && "pr-0.5",
        className,
      )}
      role="img"
      aria-label={label}
      title={label}
      data-maintainers={book.count}
    >
      <span className="flex shrink-0 items-center">
        {faces.map((person, at) => (
          // The first face is whole and on top; the next two tuck behind it, a sliver of each showing.
          <span key={person.id} className={cn("relative block rounded-full", at > 0 && "-ml-2.5")} style={{ zIndex: faces.length - at }}>
            <Avatar id={person.id} name={person.name} version={person.avatar} size={16} className="ring-[1.5px] ring-white/85" />
          </span>
        ))}
      </span>
      {more ? (
        <span className="shrink-0 text-[0.64rem] leading-none font-semibold tabular-nums text-white" data-maintainers-more>
          {more}
        </span>
      ) : null}
    </span>
  );
}

/**
 * The readers who helped maintain this book's word list, shown as one quiet inline strip beneath
 * the book's word/phrase/note counts in BookDetail: label, up to three 18px faces with nicknames,
 * and how many more ("+5", "99+").
 */
export function BookMaintainerList({ bookRef }: { bookRef: string }) {
  const { t } = useT();
  const books = useBookMaintainers();
  const peopleById = useContributorMap();
  const book = bookRef ? books[bookRef] : undefined;
  if (!book || book.count === 0) return null;
  const faces = book.top
    .map((id) => peopleById.get(id))
    .filter((person): person is NonNullable<typeof person> => Boolean(person));
  const more = moreLabel(book.count, faces.length);
  return (
    <section
      className="-mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-muted"
      aria-label={t("maintainers.title")}
      data-detail-maintainers={book.count}
    >
      <h3 className="shrink-0 font-medium text-faint">{t("maintainers.title")}</h3>
      <ul className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        {faces.map((person) => (
          <li key={person.id} className="inline-flex min-w-0 max-w-full items-center gap-1.5 text-xs font-medium text-ink/85">
            <Avatar id={person.id} name={person.name} version={person.avatar} size={18} />
            <span className="truncate">{person.name || t("card.creditAnon")}</span>
          </li>
        ))}
        {more ? (
          <li className="text-xs font-semibold tabular-nums text-faint" data-maintainers-more>
            {more}
          </li>
        ) : null}
      </ul>
    </section>
  );
}
