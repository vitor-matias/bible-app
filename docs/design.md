# Design

How the **website** looks, and why. The iOS and Android apps draw their own bars, menus
and sheets ([ios.md](ios.md), [android.md](android.md)): a change to the website's look must
leave them as they are.

## Decisions

The owner's, so ask before changing one.

- **The header is Capuchin brown (`#543d27`) in both themes**, study mode included. It is
  the brand.
- **No dark buttons in the light theme.** Buttons, and whatever is chosen or current, are
  cream with brown text; in the dark theme, brown with cream text.
- **‹ › are round buttons at the foot of the page**, not in the header and not in a bar.
- **Everything is warm**: browns and creams, no neutral or blue greys.
- **One look everywhere.** A new screen takes the pieces below, not new ones.
- **No toast for what one tap puts back.** Verses keep their selection after a colour, so
  only a change that a second tap can't restore offers «Desfazer».

## Colours

Defined in `src/styles.css`. Use the token, never its value.

| Token | Light | Dark (website) | For |
|---|---|---|---|
| `--background-color` | `#fffbf7` | `#191512` | The page |
| `--card-background` | `#f4ece1` | `#241e19` | Cards, sheets, menus |
| `--text-color` | `#1f1b17` | `#ede4d8` | Text (16.6:1 and 14.4:1 on the page) |
| `--text-secondary` | `#8b3a2e` | `#e29a86` | The red of headings and references; not "secondary text" |
| `--border-color` | `#e0d5c6` | `#3b322a` | Hairlines, decoration only |
| `--control-border` | `#85766a` | `#8a7d70` | A control's edge: at least 3:1 on the page and on cards |
| `--cap-brown` | `#543d27` | `#543d27` | The brown bars |
| `--accent`, `--on-accent` | `#f6dfbb`, brown | brown, `antiquewhite` | Fill and text of buttons and chosen items |
| `--accent-ring` | `--control-border` | `--control-border` | The ring `--accent` needs: alone it is too near the page |
| `--tint-color` | `#ecd9bd` | `#5a4426` | Search matches, hovers in the book and chapter lists |

- Quieter text is a mix: `color-mix(in srgb, var(--text-color) 72%, transparent)`.
- On the brown bars, text and icons are `antiquewhite` (8.6:1) in both themes.
- The reader's highlights are `--mark-*` and the bookmarks `--ribbon-*`. Each highlight
  also has its own underline style, so colour is never the only sign.

## Type

- **Literata** (`var(--font-reading)`) for what is read: the Bible, notes, introductions.
- The reader can choose **Atkinson Hyperlegible Next** (low vision) or **OpenDyslexic**
  instead, and wider spacing (`ReadingStyleService`). So reading text always takes
  `var(--font-reading)`, multiplies its `line-height` by `var(--reading-leading, 1)`, and is
  listed in the letter-spacing rule in `styles.css`. A new typeface also needs its
  `--band-*` values there, which fit a verse's highlight to it.
- The native notes sheets use the system's serif for Literata and its sans-serif for the others.
- **Roboto** (the body's font) for the interface. Weights 300, 400 and 500 are shipped; the
  browser fakes anything bolder.
- A plain `<button>`, `<input>` or `<textarea>` takes the browser's font: give it
  `font-family: inherit`, or `var(--font-reading)` where the reader writes.
- Study mode's columns use three sizes: `--study-type-label` (12px), `--study-type-ui`
  (14px) and `--study-type-reading` (16px). They follow the reader's text size.
- Bible text is justified, except in narrow columns, where it starts at the left
  (`--reading-align`). The reader's own choice wins.

## Pieces

### Brown bar

The top of the reader, search, books, notes and not-found pages: 56px, one icon button at
each end, the title, passage or search field between.

| Part | Look |
|---|---|
| Icon button | 24px icon in a 36px ring, inside a 44–48px target |
| Passage (book and chapter) | 36px pill outlined like the buttons, a hairline between its halves, a ▾ on each |
| Title | Roboto 500, 18px |

| State | Icon button |
|---|---|
| Default | 1px ring (`--bar-ring`, 5:1 on the brown) round a faint cream fill (`--bar-tint`) |
| Hover, press | A light fill, kept inside the ring |
| Focus | 2px cream outline around the ring |
| Disabled (study mode's ‹ ›) | Fainter icon and ring, no fill |

The rings come from one rule at the end of `styles.css`, by class name: `menuButton`,
`backButton`, `searchButton` or `chrome-step` inside a `mat-toolbar` or `.study-chrome`.

```html
<a mat-flat-button routerLink="/" aria-label="Voltar" class="button actionButton backButton">
  <mat-icon>arrow_back</mat-icon>
</a>
```

Every icon button needs an `aria-label`. Each page has one `h1`: the passage or title in the
bar, a heading below it (not found), or a hidden one (search).

### Round buttons

‹ ›, and auto-scroll's play button: `floating-nav-button` on a `mat-mini-fab`. 48px and
ringed. ‹ › are quiet, in `--card-background` with no shadow, so the text stays the
heaviest thing on the page; play has the `--accent` fill.

- When the text scrolls, ‹ › are links, so crawlers and "open in a new tab" work. In pages
  they are buttons.
- They never lie over the text from 600px up: from there to 767px the text's margins make
  room, and wider they stand outside its column, clear of the verse numbers that hang there.
- On a phone they stay hidden while the reader scrolls down, and return on a scroll up, at
  the chapter's end, or on focus (`arrow-scroll.ts`).
- On a phone they give way to the selection bar, and return once the verses are let go.
- They stand above the selection bar (wider screens), the auto-scroll controls and the copyright notice, and
  toasts stand above them. A new thing at the foot of the page needs an offset beside those.

### Chosen or current item

The current book, chapter or letter, and the option in use: `--accent` fill, `--on-accent`
text, 1px `--accent-ring` inside. Add the selector to the website's list in `styles.css`
rather than styling it in the component.

### Scrollbars

A `--control-border` thumb with no track, set once on `html`; thin in bottom sheets.

### Lists

Books, notes and search results are rows with a hairline between them, not boxes. Hover and
focus fill the row with 8% of the text colour.

### Toasts

Dark with cream text in both themes, through `ToastService`: `show` lasts 3 seconds, and
`showUndo` offers «Desfazer» for 10.

## Every control

What to build to; "Not settled yet" lists where the site falls short.

- **Focus:** a 2px outline that reads on what is behind it. `:focus-visible`, never
  `outline: none` alone.
- **Target:** 44px or more; draw it smaller inside if it should look smaller.
- **Contrast:** 4.5:1 for text; 3:1 for a control's edge and for icons.
- **Motion:** anything that moves stops under `prefers-reduced-motion`.
- **Hover:** inside `@media (hover: hover)`, or it can stick after a tap.

## Website only

Put a rule for the website in the block that starts
`body:not(.native-chrome, .platform-ios, .platform-android, #_)` in `styles.css`. Dark
tokens for the website alone have their own block, on `html`.

Specs: `src/app/testing/selected-state.ts` has `inLook` (theme and app or website),
`expectSelected` (fill, ring, contrast) and `expectOutlined` (the bar's ring).

## Not settled yet

- Font sizes, spacing, corners and durations have no shared scale outside study mode. Reuse a
  value from a neighbouring component.
- The brown bar's CSS is copied in the header, the search bar, the book index and the
  not-found page: change all four.
- The book list's group names are in the device's sans-serif, not Roboto.
- Smaller than 44px: the book filter (36px) and study mode's chapter cells (34px).
- Most stylesheets with a hover have one outside `@media (hover: hover)`.
- `--highlight-color` is the apps' fill for a chosen item. On the website use `--accent`.
