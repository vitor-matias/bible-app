# Architecture notes

The README has the overview (routing, data flow, prerendering, Capacitor). This
file holds what is easy to get wrong.

## Book introductions

- An introduction is **chapter 0** inside the app and the URL segment `/intro`
  (`/gn/intro`); the legacy `/gn/0` still parses and normalises. Always build and read
  chapter segments with `BookService.getChapterUrlSegment` / `parseChapterUrlSegment`.
  Never truthiness-check a chapter number: `0` is falsy.
- The backend extracts introductions at import time and serves them from `/v1/intros`
  (the listing) and `/v1/intros/:slug`; see `bible-api.service.ts`. Group introductions
  ("Pentateuco") hang off `introSlug` on the groups in `src/app/bible-canon.ts`.
- Some introductions cover several books. `SHARED_BOOK_INTROS` maps a book to the shared
  introduction it opens (1-2 Samuel to `samuel`). `CLUSTER_INTROS` covers books that have
  introductions of their own *and* belong to a cluster with another one (1-2 Corinthians,
  1-2 Thessalonians, the Pastoral letters, the letters of John): the pickers list the
  cluster's introduction as its own tile before the first book (`withIntros`), labelled
  by name ("Cartas de João") instead of "Introdução".
- Develop against a local backend with `API_PROXY_TARGET=http://localhost:3000/ npm start`
  (`proxy.conf.js`); the default is the public API.

## Boot and the book cache

- `src/main.ts` bootstraps with its **own** provider list. The `APP_INITIALIZER` that
  awaits `BookService.initializeBooks()` is in `src/app/app.config.ts`, which only the
  server (prerender) config uses. In the browser and in the native shells nothing
  blocks startup on the book list: the `BookService` constructor starts the load, and a
  failure sets `booksUnavailable$`, which the reader shows as "Não foi possível carregar
  a Bíblia" with a retry. It also retries when the connection returns and when the app
  resumes. A provider that must exist in the app has to be added to **both** files
  (`DepthLocationStrategy` is an example).
- The book cache is IndexedDB. `OfflineDataService.setCachedBooks` calls
  `DatabaseService.clearAndPutAll`, which clears and refills the store in **one
  transaction**, so an interrupted write rolls back. Nothing is cached unless HttpClient
  parsed a whole response, so a truncated body ends on the retry screen and the next launch
  fetches again. The `serverBooksCache` in `bible-api.service.ts` is for prerendering only.
- Every `BibleApiService` request times out in the browser after `REQUEST_TIMEOUT_MS`
  (15 s); on the server the prerender's own timeout and retry apply. A books body that is
  not an array throws `UnexpectedBookListError`.
- A failed books request sends the Umami event `books_load_failed`. Its data comes from
  `describeBookListFailure`: `reason` is `timeout`, `network`, `not_json` (an HTTP 200 the
  app could not parse: an HTML page, or cut-off JSON), `http_error`, `not_a_list` or
  `other`, plus `status` and `contentType` for HTTP errors; never the body.
- JSON parsing happens in the web view, so malformed data cannot kill the native process.
- The persisted `Book` shape is schema-versioned: bump `cacheSchemaVersion` in
  `OfflineDataService` (stored as `booksCacheSchemaVersion`) when it changes.

## Reopening at the verse

- `PreferencesService` keeps the last book and chapter, and the verse being read as its element's
  id (Ester's additions print other numbers). The reader notes it as it is left: the page hidden,
  `pagehide`, or a navigation; and once scrolling rests, as an app closed in front may never say so.
- Only `/`, which passes the reader on with `info: RESUME_READING`, and a reloaded page open at
  it. A link, a pick and a typed address open where they say. `/` saves nothing itself: it shows
  the About page for a moment.
- The history entry keeps the place too: `appPlace` for a chapter and, on the website, `appScroll`
  for the index. Back and Forward resume there; ‹ › and links make a new entry, which has none.

## Reader layout variables

`src/styles.css` defines the contract between the reader and whatever sits above and below
it:

| Variable | Web | Under `.native-chrome bible-reader` |
|----------|-----|-------------------------------------|
| `--app-header-height` | `56px + env(safe-area-inset-top)` | `0px` (no web header) |
| `--app-chrome-top` | `0px` | `--native-chrome-top` (the native top bar) |
| `--app-chrome-bottom` | `0px` | `--native-chrome-bottom` (the native toolbar) |
| `--app-inset-bottom` | `env(safe-area-inset-bottom)` | the bottom bar (`--app-chrome-bottom`) |
| `--app-reader-gap` | the reader's own margin | `8px` (UIKit's layout margin) |

Visible reader height everywhere is
`100dvh - var(--app-header-height) - var(--app-chrome-top) - var(--app-inset-bottom)`.
Size every new reader-level view with these variables, never with `56px` or `env()`
directly, and check it on the native shells, not just the web. A scroll-snapping scroller
also needs `scroll-padding-top: var(--app-chrome-top)` and
`scroll-padding-bottom: var(--app-chrome-bottom, 0px)`. Fixed footers span with
`left/right: var(--app-inset-left/right)` (and `width: auto`). `--native-chrome-top/-bottom`
are set on `<html>` by `NativeChromeService.applyInsets`.

The native pages pad their scrolling content (`.native-chrome bible-reader .mat-drawer-content`)
by those bars, so the text scrolls under the glass.

Component styles have a budget: `angular.json` sets `anyComponentStyle` to warn at 4 kB and
fail at 6 kB, and `bible-reader.component.css` is already close to the cap, so a few hundred
bytes of reader CSS can fail `build` (and the Android job) while lint and unit tests stay
green. Rules that are global in nature can live in `src/styles.css`, which has no budget
(mind the specificity against component `[_ngcontent]` selectors). See
[build.md](build.md#reproducing-the-build-failures-locally).

## Native chrome

The iOS and Android apps draw their bars, menus and sheets natively and keep the Angular
app as the source of truth. The web side is `NativeChromeService`
(`src/app/services/native-chrome.service.ts`), the plugin is `NativeChrome`
(`ios/App/App/NativeChrome.swift`, `android/.../chrome/NativeChromePlugin.kt`), and the
contract is the `NativeChromePlugin` interface in that service file.

- **Web to native.** `setState(NativeChromeState)` says what the bars show. The mode is
  `reader`, `search`, `page` (a titled page) or `none`. Pages send state and render no web
  header of their own on the native apps. Sheets (`showPicker`, `showBookmarks`,
  `showFootnotes`, `showReport`, `showOnboarding`, `share`) resolve once dismissed or with
  `presented: false` if they could not come up. A sheet on its way out is waited for,
  and its `*-closed` event comes before the answer.
- **Native to web.** The `action` event (a `NativeChromeAction` id: `passage`, `previous`,
  `next`, `goto`, `bookmark-*`, `font-*`, ...), `insets` (the space the bars cover, which
  becomes `--native-chrome-top/-bottom`) and, on Android, `palette`.
- **The contract is fixed.** The reader's menus come from the `ReaderChrome` interface (and
  its Swift and Kotlin counterparts). A new web menu entry is invisible in the apps until
  the contract is extended in all three places; a new state field also needs a payload in
  `native-contract/`.
- **`native-contract/`** holds JSON payloads (`reader.json`, `reader-minimal.json`,
  `reader-filter.json`, `search.json`, `page.json`, `page-large-title.json`, `none.json`) that
  the web service must produce
  (`native-contract.spec.ts`) and the Android (`ChromeContractTest.kt`) and iOS
  (`ChromeStateTests.swift`) shells must parse, so the three copies cannot drift. The iOS
  bars ignore `scrolled`, `subtitle`, `textSize` and `pageColor`, which only Android uses;
  the Android bars ignore `largeTitle`.
  CI runs the iOS job when `native-contract/**` changes.
- **A large title is the page's, not the bar's.** The bars float over the web view and
  never resize it, so a UIKit large title cannot collapse by itself, and one drawn by the
  shell would not line up with a centred page on an iPad. A page that wants one (+365)
  draws it as its first content, where it scrolls with the text, and sends
  `largeTitle: true` while it is in sight; the iOS bar holds its own title back until
  it is `false`. `--native-chrome-top` does not change, so nothing that sticks under the
  bar moves.
- **The pastoral index is a book to the bars.** It sends `mode: "reader"` with no chapter
  navigation, `viewMode: null` and `autoScrollAvailable: false` (which leaves auto-scroll out
  of the menu), so the passage button, Marcadores, search and the menus are the reader's. Its
  list stays in the web view under `pastoral-index.native.css` (`:host(.ios)`, `:host(.android)`).
  `filterPlaceholder`, `filterOpen` and `query` give it a filter button in the arrows' place and
  the platform's search field, and it passes `document` to `trackScroll`, as the page scrolls
  the document. Scrolling it does itself after a tap goes through `holdBars`.
- **Overlays.** The native bars sit above the whole web view, so a web dialog or bottom
  sheet would open beneath them. While one is open (a CDK dark backdrop shows) the
  reader's bars slide away and any remaining bars turn `inert`; the apps show bookmarks,
  notes, the report form, onboarding and the picker as native sheets instead. A toast is
  under any native sheet, so the notes sheet offers a toast that is a button ("Voltar para …")
  itself: on iOS floating above the sheet, or at its foot once it fills the screen; on Android
  under its title. The bars
  float without changing the web view's safe area, so hiding them never changes layout.
  On the web, CDK overlays are top-layer popovers stacked in the order shown: the notes
  sheet raises "Voltar para …" over itself (`ToastService.bringToFront`, which also moves
  it last in the DOM); under any other overlay's backdrop, which takes its taps, the
  toast's content fades (`styles.css`).
- **Body classes.** `NativeShellService` adds `platform-ios` / `platform-android` and
  `NativeChromeService.init` adds `native-chrome`. Keep platform-only CSS under those
  (`.platform-ios.native-chrome ...`); iOS-only effects such as backdrop-blur edge fades
  must not leak to Android.
- **Colours that exist in three places.** The bookmark ribbon tones are `--ribbon-*` in
  `styles.css` and `ribbonColor` in the Kotlin and Swift shells: change a tone in all three.
  `--android-surface-container-high` is set from the plugin's `palette` event.
- Platform guides: [ios.md](ios.md) and [android.md](android.md). iOS follows Apple's
  HIG (bars are monochrome; no glass in the content layer); Android follows Material 3.

## One audio player

There is one player, `AutoScrollControlsComponent` (`src/app/components/auto-scroll-controls/`), for a chapter's audio and for a +365 day. Don't add a second one (owner: "I do not want to maintain 2 player components").

- **Web:** it draws a card and a mini player itself. The reader mounts it; on `/mais365` the reader mounts it with `[noText]="true"` (no text to scroll, shown only while a day plays). A bridge in `bible-reader.component.html` keeps it mounted while a new chapter loads, so going reader ↔ `/mais365` never drops it.
- **Apps:** it draws nothing and sends `podcast` (`PodcastChrome`) in the chrome state, in reader mode and in page mode on `/mais365` (`player: true`). The iOS sheet and the Android M3 bottom sheet draw it, with the same `podcast-*` actions back. `releasePodcast()` defers the null between pages, so the sheet isn't dismissed and re-presented.
- **Opening:** the card the first time, then as the reader last left it by hand (`audioCollapsed`); the tuck when the reader scrolls the text isn't a choice and isn't kept. A hand scroll tucks the card to the mini.
- **In a +365 day:** the stage spans (intro, each reading, reflection, the Magnificat on its own) drive the scrubber and −15 s; the 🌙 offers minutes only (the chapter's end has no meaning in a day's episode); the mini shows what's heard (`context`), not the open page's passage.
- **«Sincronizar» (sticky: the audio follows where the reader scrolls) is parked, not removed** (owner, Dec 2026): `STICKY_AUDIO_SHOWN` (`src/app/tokens.ts`) is `false`, so the web sends `sticky: null` and the apps hide the pill. Its code and specs stay; turning the token's factory back to `true` brings it back everywhere.

## Back closes panels first

`BackButtonService` holds the open panels (book drawer, menus, bottom sheets via
`closeOnBack`; dialogs through `MatDialog.openDialogs`). Android's back button closes the
topmost one before it navigates (`AppComponent.handleBackButton`). On the website
(`closeOnBrowserBack`, never in the apps) the browser's Back does the same:

- While any panel is open, the history has one extra entry on top, at the same address,
  with `appPanel: true` in its state. Back leaves it; the `popstate` closes the topmost
  panel. `DepthLocationStrategy.onPopState` keeps that pop (between a panel entry and its page,
  the same address and one level beneath) from `Location`, so neither the router nor Material's
  `closeOnNavigation` sees it. The router would otherwise navigate where a page wrote the
  address itself (`Location.go`/`replaceState`: the index's themes, the reader's `notes`)
  and its own URL is behind, rebuilding the index or re-scrolling the reader.
- When the last panel closes any other way (✕, Esc, backdrop), the service goes back
  over that entry, so no stray entry is left. It waits for a navigation in progress:
  `DepthLocationStrategy` makes a page opened from a panel *replace* the panel's entry,
  a `replaceState` at the same address keeps the flag, and one to another address
  (a failed chapter reverted) first goes back over the panel entry, closing the panel,
  then replaces the page's own entry (without the panel flag). A reload with the entry
  on top leaves it at start.
- A chapter that fails to load reverts to the one shown. On the web the reader marks
  that navigation with `REVERT_STATE`: when the failed page was pushed from the shown
  chapter's address, the strategy goes back to that entry (over a panel's too) as an app
  step, so the history ends as before the attempt. The apps replace on chapter steps
  and revert with a plain replace.
- The app's own steps back go through `stepBack()`; `isAppPop(event)` marks their pop, which
  then reaches neither the router nor `closeTopmost` (only the reader's Back closes a
  panel). Panels closed for a page's new address are those open then; one opened right
  after (the linked notes) keeps its own new entry.
- A panel tells the service when it opens or closes (`changed()`, synced after the
  current task so the drawer switching from books to chapters doesn't count) and passes
  `isOpen` to `register`. A new panel needs both, or Back navigates past it.
- Material's dialogs and sheets also close themselves on any `popstate`
  (`closeOnNavigation`), so a Back with several open closes those together.

## Production versus the preview deployment

`vercel.json` configures the preview (test) deployment only. It rewrites unknown paths to
`/index.csr.html` and proxies `/v1/*` to the production API. Do not infer production
behaviour (redirects, 404s, caching, headers, HTTP/2, how the prerendered pages are
delivered) from it: production serves the same `dist/bible-app/browser` from its own web
server. `injectSpeedInsights()` in `app.component.ts` only runs on Vercel hosts
(`isVercelHost`), so Speed Insights data exists for the preview only. Security headers
(CSP and the rest) are in `vercel.json` for the preview and in
[security-headers.md](security-headers.md) for production's nginx.
