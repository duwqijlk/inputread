// Design system "Keep reading" v34-v48: the phone tab bar, a word card with no scrollbars on its
// sides, Discover rows that show whole books only, and the contributor ranking's books on a phone.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const css = read("src/styles.css");

test("the phone tab bar: 60px iOS 4-column bar, semibold active state, no top border indicator", () => {
  const app = read("src/components/margin-app.tsx");
  assert.match(app, /grid-cols-4/);
  assert.match(app, /h-\[3\.75rem\] flex-col/);
  assert.match(app, /"font-semibold text-accent" : "font-medium text-faint/);
  assert.doesNotMatch(app, /absolute -top-px right-\[30%\] left-\[30%\]/);
  assert.match(app, /pb-\[calc\(3\.75rem\+env\(safe-area-inset-bottom\)\)\]/);
  for (const file of ["src/components/review.tsx", "src/components/site-notice.tsx"]) {
    assert.doesNotMatch(read(file), /4\.25rem/, `${file} sits on the 3.75rem tab bar`);
  }
});

test("the word card body scrolls up and down only", () => {
  const rule = css.slice(css.indexOf("[data-word-card] [data-word-body] {"));
  const body = rule.slice(0, rule.indexOf("}"));
  assert.match(body, /overflow-x:\s*hidden/);
  assert.match(body, /overflow-y:\s*auto/);
  assert.match(css, /\[data-word-card\] \[data-word-body\]::-webkit-scrollbar-button\s*\{\s*display:\s*none/);
  assert.doesNotMatch(read("src/components/word-card.tsx"), /data-word-body[^>]*scroll-thin|scroll-thin[^>]*data-word-body/);
});

test("a Discover row shows whole books only, and a page is the row width plus one gap", () => {
  assert.match(css, /\.rail-row > \.rail-item\s*\{\s*width:\s*calc\(\(100% - \(var\(--n\) - 1\) \* 20px\) \/ var\(--n\)\)/);
  for (const n of [4, 5, 6]) assert.match(css, new RegExp(`\\.rail-row\\s*\\{\\s*--n:\\s*${n}`));
  const discover = read("src/components/discover-browse.tsx");
  assert.match(discover, /function railStep\(/);
  assert.match(discover, /target \* railStep\(node\)/);
});

test("the contributor ranking keeps the reader's books on a phone", () => {
  const people = read("src/components/overview-people.tsx");
  assert.match(people, /const MOBILE_COVERS = 3/);
  assert.match(people, /data-rank-books/);
  assert.match(people, /minmax\(0,1fr\)_auto/);
});

// v36, English pass: rows wrap as whole blocks, button text never wraps, Lexile is a plain number.
test("Discover tabs and the weekly quota wrap instead of overlapping; the quota has its own line on a phone", () => {
  const discover = read("src/components/discover.tsx");
  assert.match(discover, /flex flex-wrap items-center gap-x-4 gap-y-1\.5 border-b border-line max-sm:gap-0 max-sm:border-b-0" data-discover-tabsrow/);
  assert.match(discover, /"relative flex-none border-b-0 max-sm:basis-full max-sm:border-b"/);
  const quota = read("src/components/weekly-quota.tsx");
  assert.match(quota, /ml-auto flex min-w-0 flex-wrap items-center gap-x-1 text-\[0\.8125rem\] text-faint max-sm:ml-0 max-sm:basis-full max-sm:pt-1\.5/);
  assert.match(quota, /<b className=\{cn\("font-bold tabular-nums"/);
});

test("button text never wraps; the continue button and the detail's main button keep their width", () => {
  assert.match(read("src/components/ui.tsx"), /gap-2 whitespace-nowrap rounded px-4/);
  assert.match(read("src/components/shelf.tsx"), /btn\.primary, "flex-\[1_0_auto\] px-5 sm:flex-none sm:px-6"/);
  const discover = read("src/components/discover-browse.tsx");
  const actions = discover.match(/className="([^"]+)" data-detail-actions/)?.[1].split(/\s+/) ?? [];
  for (const name of ["flex", "flex-wrap", "items-center"]) assert.ok(actions.includes(name), name);
  // On a phone the main button fills the row beside the icon buttons, keeping its whole label;
  // desktop actions size to their text.
  const detail = discover.slice(discover.indexOf("data-detail-actions"));
  const primary = detail.match(/btn\.primary,\s*"([^"]+)"/)?.[1].split(/\s+/) ?? [];
  for (const name of ["relative", "min-w-0", "w-full", "max-w-full", "flex-1", "overflow-hidden", "sm:w-auto", "sm:flex-none"])
    assert.ok(primary.includes(name), `primary action: ${name}`);
});

test("the book detail shows the Lexile measure as a number with a smaller L, not a chip", () => {
  const discover = read("src/components/discover-browse.tsx");
  assert.doesNotMatch(discover, /LexileBadge/);
  assert.match(discover, /function LexileNumber\(/);
  assert.match(discover, /<small className="ml-px text-\[0\.55em\] font-bold">L<\/small>/);
});

test("v37+: on a phone the featured book keeps 20px padding while the continue card uses a compact cover for full titles", () => {
  assert.match(read("src/components/discover-browse.tsx"), /grid-cols-\[6\.5rem_minmax\(0,1fr\)\] items-center gap-x-\[22px\] gap-y-3 rounded-2xl p-5/);
  assert.match(read("src/components/shelf.tsx"), /grid-cols-\[5\.5rem_minmax\(0,1fr\)\] items-center gap-x-4 gap-y-3\.5 rounded-2xl p-4/);
});

// v38-v44: three depth levels, the cover glow, the share card's seal and footer.
test("depth: raised and floating levels come from per-theme tokens; floating layers use bg-float", () => {
  for (const theme of [":root,\n[data-theme=\"light\"] {", '[data-theme="sepia"] {', '[data-theme="dark"] {', '[data-theme="eink"] {']) {
    // Checkout line endings may be LF or CRLF. Match the rule, not its newline spelling.
    const at = theme.startsWith(":root") ? css.indexOf('[data-theme="light"] {') : css.indexOf(theme);
    assert.ok(at >= 0, `${theme} has a rule`);
    const block = css.slice(at, css.indexOf("}", at));
    for (const name of ["--surface-3:", "--float-sheet:", "--elev-2:", "--elev-3:", "--edge-3:"]) assert.ok(block.includes(name), `${theme} ${name}`);
  }
  assert.doesNotMatch(css, /color-mix\(/, "float-sheet is mixed by hand for Chrome 69");
  const config = read("tailwind.config.js");
  assert.match(config, /lift: "var\(--elev-3\)"/);
  assert.match(config, /hero: "var\(--elev-2\)"/);
  assert.match(css, /\.bg-float \{\s*--sheet: var\(--float-sheet\);/);
  assert.match(read("src/components/ui.tsx"), /panel-sheet fixed z-50 flex flex-col overflow-hidden bg-float text-ink/, "the shared sheet is a floating layer");
  assert.match(read("src/components/word-card.tsx"), /border-float-edge bg-float/);
  assert.match(read("src/components/notebook.tsx"), /launcher grid[^"]*shadow-hero/);
});

test("book grounds: one flat wash of the book's colour, no blurred cover behind (design system ContinueReading)", () => {
  assert.match(css, /\.tone-ground \{\s*background: var\(--book-wash, var\(--sheet\)\);/);
  assert.doesNotMatch(css, /\.cover-glow/);
  assert.doesNotMatch(read("src/components/shelf.tsx"), /CoverGlow/);
  assert.doesNotMatch(read("src/components/discover-browse.tsx"), /CoverGlow/);
});

test("share card: outlined seal with the month, and the footer with the call to scan beside the QR", () => {
  const card = read("src/lib/share-card.ts");
  assert.match(card, /ctx\.rotate\(\(-12 \* Math\.PI\) \/ 180\)/);
  assert.match(card, /sealDate\?: string/);
  assert.match(card, /export const FOOTER = \{ qr: 218, padBottom: 68, gap: 52 \}/);
  assert.match(card, /cta: "#8fe0b4"/);
  assert.match(read("src/components/share-dialog.tsx"), /sealDate: sealMonth\(book\.finishedAt \|\| Date\.now\(\)\)/);
});

// v48: the speech fallback cover (SPEECH or the TED tag, sound rings, title low, speaker, waveform).
test("speech covers: SPEECH or a plain TALK · TED tag, rings, the title low, a waveform from the title", () => {
  const cover = read("src/components/book-cover.tsx");
  assert.match(cover, /export type CoverLook = "book" \| "talk" \| "ted";/);
  assert.match(cover, /export function coverLookOf\(category: string \| undefined, series\?: string\): CoverLook/);
  assert.match(cover, /return \(series \?\? ""\)\.trim\(\)\.toUpperCase\(\) === "TED";/);
  assert.match(cover, /Array\.from\(\{ length: 16 \}, \(_, i\) => 15 \+ \(hashOf\(`\$\{title\}#\$\{i\}`\) % 81\)\)/);
  assert.match(cover, /Talk<i>\{"\\u00b7"\}<\/i>TED/);
  assert.doesNotMatch(cover, /\\u201c/, "the old opening quotation mark is gone");
  assert.match(css, /\.talk-cover::before \{[^}]*repeating-radial-gradient\(circle at 108% -6%/);
  assert.match(css, /\.talk-title \{\s*margin-top: auto;/);
  // Every caller passes the series, so a TED talk gets its tag on Discover, the shelf and the overview.
  for (const file of ["src/components/discover.tsx", "src/components/discover-browse.tsx", "src/components/dashboard-page.tsx"]) {
    assert.doesNotMatch(read(file), /"speech" \? "talk" : "book"/, file);
    assert.match(read(file), /coverLookOf\(/, file);
  }
  assert.match(read("src/components/shelf.tsx"), /return isTedBook\(bookId\) \? "ted" : "talk";/);
});
