/** Discover browsing opens the introduction, even when the book is already on the shelf. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const discover = readFileSync(new URL("../src/components/discover.tsx", import.meta.url), "utf8");
const browse = readFileSync(new URL("../src/components/discover-browse.tsx", import.meta.url), "utf8");
// The card and the add button it shares with the rows (renderAdd).
const card = discover.slice(discover.indexOf("  function renderAdd("), discover.indexOf("  const detailRow ="));

test("grid covers and titles open details regardless of shelf ownership", () => {
  const cover = card.match(/<button\b[^>]*onClick=\{\(\) => setDetailId\(row\.key\)\}[^]*?data-card-detail[^]*?<\/button>/)?.[0];
  assert.ok(cover, "the cover has the same detail action for every book");
  assert.match(cover, /aria-label=\{t\("browse\.openAria"/);
  assert.match(cover, /<BookCover\b/);
  const title = card.match(/<h3\b[^]*?<\/h3>/)?.[0];
  assert.ok(title);
  assert.match(title, /onClick=\{\(\) => setDetailId\(row\.key\)\}/);
  assert.doesNotMatch(card, /held\s*&&\s*record/, "owned books must not branch into reading");
  assert.doesNotMatch(card, /onClick=\{[^\n]*onOpen\(/);
  assert.match(discover, /group\.rows\.map\(renderCard\)/, "collections use the same cards");
  assert.match(discover, /visible\.map\(renderCard\)/, "the all-books grid uses the same cards");
});

test("All has one original-style new-books carousel, not the cover rail", () => {
  assert.doesNotMatch(discover, /<DiscoverHome|<BookRail/);
  const entries = discover.match(/<NewBooksCarousel\b[^]*?\/>/g) ?? [];
  assert.equal(entries.length, 1, "only one new-books banner carousel");
  assert.match(entries[0], /detailOpen=\{Boolean\(detailId\)\}/);
  assert.match(entries[0], /onOpen=\{\(row\) => setDetailId\(row\.key\)\}/);
  assert.doesNotMatch(entries[0], /onSeeAll/);
  assert.match(discover, /showNewBooks && newest\.length > 0/);
  assert.match(discover, /const showNewBooks = ready && !error && category === "novel" && !genre && !query\.trim\(\) && !collection/);
  for (const component of ["BookRail", "FeaturedBook"]) {
    const start = browse.indexOf(`export function ${component}(`);
    const next = browse.indexOf("export function ", start + 1);
    const source = browse.slice(start, next < 0 ? undefined : next);
    assert.match(source, /onClick=\{\(\) => onOpen\(row\)\}/);
    assert.match(source, /aria-label=\{t\("browse\.openAria"/);
  }
});

test("the close button sits in the colour block's corner, out of the grid, in the shared sheet style", () => {
  assert.match(browse, /<div className="absolute top-4 right-4 z-10">\s*<Dialog\.Close className=\{panel\.close\} data-detail-close/);
  assert.match(browse, /content-start gap-1\.5 self-center pr-8 sm:self-start sm:pt-1 sm:pr-9/, "the title clears the close button");
});

test("cover and title stay together: a phone centres the title beside the cover, actions run full width", () => {
  assert.match(browse, /grid grid-cols-\[6\.5rem_minmax\(0,1fr\)\] items-start/);
  assert.match(browse, /tone-cover relative w-full sm:row-span-2/);
  assert.match(browse, /col-span-2 grid min-w-0 content-start gap-2\.5 sm:col-span-1 sm:col-start-2/);
  assert.match(browse, /row\.title\.length > 24 \? "text-\[1\.3rem\] sm:text-\[1\.6rem\]"/, "long titles step down");
});

test("desktop detail fits its content (no reserved height left empty), bounded by the viewport", () => {
  assert.doesNotMatch(browse, /sm:h-\[min\(44rem/, "a fixed height left a large empty area when a book has no summary");
  assert.match(browse, /sm:max-h-\[calc\(100dvh-2rem\)\]/);
  assert.match(browse, /sm:auto-rows-max sm:content-start/);
  assert.match(browse, /no-scrollbar fixed z-50 grid/);
  assert.doesNotMatch(browse, /overflow-y-scroll|scrollbar-gutter/);
  assert.match(browse, /max-h-\[88dvh\]/, "phone sheet keeps its existing height constraint");
});

test("detail actions stay in the balanced cover header while maintainer credits sit inline below the word-list stats", () => {
  const detail = browse.slice(browse.indexOf("export function BookDetail("));
  const author = detail.indexOf("{row.author}");
  const actions = detail.indexOf("data-detail-actions");
  const blurb = detail.indexOf("data-detail-blurb");
  const facts = detail.indexOf("data-detail-facts");
  const credits = detail.indexOf("<BookMaintainerList");
  const desc = detail.indexOf("<Dialog.Description");
  assert.ok(author < actions && actions < blurb && blurb < facts && facts < credits && credits < desc);
  assert.equal((detail.match(/data-detail-actions/g) ?? []).length, 1);
  assert.doesNotMatch(detail, /sm:min-w-48/);
});

test("explicit open actions still open the held book", () => {
  const detail = discover.slice(discover.indexOf("  function detailAction("), discover.indexOf("  function renderCard("));
  assert.match(detail, /if \(m\.state === "on"\)[^]*?if \(m\.book\) onOpen\(m\.book\.id\);/);
  assert.match(discover, /onAction=\{\(\) => detailRow && detailAction\(detailRow\)\}/);
  assert.match(browse, /onClick=\{onAction\}[^]*?data-detail-action=\{model\.state\}/);
  assert.match(card, /<AddToShelfButton\b[^]*?onOpen=\{\(\) => book && onOpen\(book\.id\)\}/);
});

test("held copies remain explicitly openable during update, busy and error states", () => {
  const extra = browse.match(/\{model\.held && model\.state !== "on" \? \([^]*?data-detail-open[^]*?<\/button>/)?.[0];
  assert.ok(extra, "an installed copy has a separate action whenever the primary action is not Open");
  assert.match(extra, /onClick=\{onOpen\}/);
  assert.doesNotMatch(extra, /disabled=/);
  const handler = discover.match(/onOpen=\{\(\) => \{\s*if \(!detailRow\)[^]*?onOpen\(m\.book\.id\);\s*\}\}/)?.[0];
  assert.ok(handler);
  assert.match(handler, /if \(!m\.held \|\| !m\.book\) return;/);
  assert.doesNotMatch(handler, /state|updateReady|canAdd/);
});

test("Discover state uses the selected record, including empty installed revisions and holds", () => {
  const start = discover.indexOf("  function cardModel(row: Row)");
  const end = discover.indexOf("  function detailModel(", start);
  assert.ok(end > start);
  const body = ts.transpileModule(discover.slice(start, end), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const model = new Function("shelfLookup", "shelf", "records", "pendingId", "items", "busyId", "listError", "wordListRev", "updateHolds", "updateFailures", "customPacks", "holdOffersUpdate", "canAdd", "quota", "quotaFor", "placesLeft", "t", "lexileMeasure", "rows", `${body}; return cardModel;`);
  const make = ({ record = { bookId: "chosen", packId: "sample", rev: "", sha256: "same" }, hold, custom = false, needs = false, catalogRev = "new" } = {}) => model(
    () => ({ book: { id: "chosen", needsEpub: needs }, record }), [], [], "", {}, "", {},
    () => "new", { "book:chosen": hold }, {}, new Set(custom ? ["chosen"] : []),
    (why) => why !== "ownList", false, null, () => null, () => Infinity, (key) => key, () => null, [],
  )({ id: "sample", kind: "classic", pack: { rev: catalogRev, epub: { sha256: "same" } } });
  assert.equal(make().state, "update", "an empty installed rev does not suppress a current catalog revision");
  for (const hold of ["bookChanged", "mismatch", "newList"]) {
    const result = make({ hold, record: { bookId: "chosen", packId: "sample", rev: "", sha256: "same" } });
    assert.equal(result.why, hold);
    assert.equal(result.updateReady, true);
    assert.equal(make({ hold, catalogRev: "" }).why, hold, "hold survives an empty catalog revision");
  }
  assert.equal(make({ custom: true, hold: "mismatch" }).why, "ownList");
  assert.equal(make({ needs: true, hold: "newList" }).updateReady, false);
  assert.equal(make({ record: null }).held, true);
  assert.equal(make({ record: { bookId: "chosen", packId: "legacy", rev: "old" } }).updateReady, false);
});

test("Discover updates the exact modeled book and forwards actual saved-word counts", () => {
  const update = discover.slice(discover.indexOf("  function update(row:"), discover.indexOf("  function add(row:"));
  assert.match(update, /updateInstalledBook\(model\.book\.id\)/);
  assert.doesNotMatch(update, /retryWordListUpdate|start\(/);
  assert.doesNotMatch(discover, /byPack|savedWords: 0/);
  assert.match(discover, /bookHasUserWork\(\{[^]*?savedWords,/);
});

test("ambiguous identities disable native card/detail actions and guard Add before any install", () => {
  assert.match(discover, /<fieldset disabled=\{ambiguous\}/);
  assert.match(discover, /if \(cardModel\(row\)\.ambiguous\) return;/);
  assert.match(discover, /if \(m\.ambiguous \|\| m\.state === "busy"\) return;/);
  assert.match(browse, /disabled=\{model\.blocked \|\| model\.state === "busy"\}/);
});

test("quiet Discover grid keeps series links, maintainer badges, and static notices inside BookDetail", () => {
  assert.doesNotMatch(card, /BookMaintainers/, "grid covers stay unobstructed by top-left maintainer pills");
  assert.doesNotMatch(card, /data-card-series/, "grid cards omit tall 44px series links");
  assert.doesNotMatch(card, /OldFashionedTag|data-needs-epub/, "grid cards omit static warning tags");
  assert.match(card, /\{busy \|\| cardError \?/, "card bottom status appears only for live progress or add errors");
  assert.match(browse, /onOpenSeries\?: \(series: string\) => void/);
  assert.match(discover, /onOpenSeries=\{\(name\) => openCollection\(`series:\$\{name\}`\)\}/);
});
