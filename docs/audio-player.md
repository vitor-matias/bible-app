# The audio player (chapter audio and +365)

How the player behaves on the web, Android and iOS, and why: the owner's decisions, so a
later change doesn't undo one by accident. The +365 page itself is in
[mais365-redesign.md](mais365-redesign.md); native audio in [architecture.md](architecture.md).

One player for both uses: a chapter's own audio in the reader, and a +365 day (its
readings, reflection and prayer) from the plan's page or the reader. The web decides what
it shows (`PodcastChrome` in `src/app/services/native-chrome.types.ts`, shared fixtures in
`native-contract/`); the apps draw it natively (iOS `PodcastControl.swift`, Android
`chrome/Podcast.kt`). Rule of thumb from the owner: "fully native good, reinvent the
wheel bad" — system components and HIG/Material behaviour over hand-made look-alikes.

## Shapes

- **Mini** (collapsed): one row, `[title] ⏮ ▶/⏸ ⏭` (+ ✕ only where the rules below keep
  it). A tap on the title expands it, in the reader and on the +365 page alike.
  **iOS (owner, Dec 17):** the mini has no progress line; the card has the scrubber.
- **Card** (expanded): title and subtitle, the scrubber with section ticks, ⏮ −15 ▶ +15 ⏭,
  then the chips (Auto ⏭, speed, output device, 🌙).
- **iOS:** a system sheet with two detents (mini, card) and the system grabber. On the
  iPhone Duo's vertical-bar layouts (folded outer screen, half open) a sheet can't keep out
  of the side column, so the same mini and card float in the chrome's view instead,
  inside the reading column (see *Foldables*). Android: a Material bottom sheet. Web: the
  card at the foot of the reader.
- **No chevron.** The card collapses by its drag handle (grabber) on top: drag down to
  the mini, up to the card; a tap on the handle collapses too; VoiceOver/TalkBack get a
  minimize action. The floating card on the Duo has the same handle, not a chevron.

## Android landscape (owner, Dec 6)

- When the screen is wider than tall (`podcastSideWidth`, Android only) the same player is
  anchored to the **right edge** instead of the foot: `PodcastSidePanel` in `Podcast.kt`,
  replacing the bottom sheet. Portrait is the bottom sheet as above; rotating switches
  between them and keeps the audio and the open/tucked state (the page's `collapsed`).
- **Tucked: a vertical strip**, ⏮ ▶/⏸ ⏭ (✕ where the mini has one) top to bottom, the
  progress a thin line down its side, the drag handle a vertical grabber on its left
  edge; icon-only (TalkBack still hears what plays; a plan day's line is in the card),
  80 dp wide, **centred vertically on the content area** under the top bar.
- **Open: the card as a right-hand side sheet**, 300 dp wide (40% of a narrow screen at most;
  narrow so a tablet's paged text keeps its two columns beside it: they need ~36ch each),
  **as tall as its content** (not full height) and stacked tall, same anchor as the
  strip, with the lock screen's cover art on top (dropped on short screens), then what plays,
  the scrubber (its ticks' row held from the start, so it never grows), transport and chips, rounded on its start corners, surfaceContainerHigh. Drag the strip/handle left or
  tap the handle to open; drag right or tap the handle to tuck. Not over the text.
- **The text never sits under the player, and yields only as much as it must.** The player
  (strip 80 dp, card 300 dp, plus 8 dp of air) is compared with the margin the reader's own
  layout already leaves on its right (`playerInMargin`, `ChromeState.kt`: 9.5 % of the width
  from 768 dp, 20.5 % from 1400 dp, as the paged view's 85 %/65 % boxes and padding). Where it
  fits (the strip from ~930 dp, the card from ~1540 dp: a big tablet, 4K) `ChromeInsets.right`
  is 0: opening, closing, toggling the player, the 🎧, play/pause or ⏮ ⏭ move **nothing** (same
  column boxes, same first verse; owner: it "should not even flinch"). Elsewhere `right` is the
  player's whole width (+ the side navigation bar) and reaches the web as
  `--native-chrome-right` (`--app-inset-right` takes a `max` with the system's own). A partial
  inset isn't used: the text's boxes are percentages of the room, so shaving the margin by part
  of the card would move the columns anyway. Resting values only, so the text reflows when the
  sheet settles, not mid-drag.
- **The text keeps its measure; the player only tilts it left** (owner, Dec 7: "a comfortable reading
  experience… opening the player should only tilt the text to the left, not reflow it"). Where the margin
  doesn't hold the player, the text block keeps exactly its normal width, columns and line breaks and
  moves left by what the player and its 8 dp of air need (`ChromeInsets.shift`, `playerShift` in
  `ChromeState.kt`; web `--player-shift`, `body.player-shift`, styles.css `translate`, animated 200 ms
  unless reduced motion), provided 24 dp stay on its left. Then `right` is only the system bar. In the
  **scrolling** view the text's margins are counted as scrolling lays them out (`readerMargin`/`playerShift`
  take a `scrolling` flag), so it shifts there rather than reflowing: ~44 dp at 1280 dp wide, ~84 dp on the
  TCL (1100x720), ~126 dp in phone landscape (914 dp), which used to reflow. Only where even that can't clear
  the player (the **paged** view's: the TCL's card, phone landscape's) does it reflow: `right` is the
  player's whole width as above, in the reader's usual boxes (no "fill the room" widths: the old rules that
  made the columns wider with the card open than without are gone). The copyright shifts with the text,
  centred under it; scrolling text keeps the verse at the top (`NativeChromeService.topVerse`) on a reflow.
  The bottom inset carries no sheet here.
- **The ‹ › arrows don't affect the text** where they sit in the margins (`playerInMargin` with
  their 80 dp reach, from ~926 dp: `MARGIN_CLEAR` and styles.css's `min-width: 926px`): no row
  reserved, the copyright in flow, so the text's height is the same with arrows, strip or neither
  (the 🎧 used to change it by 16 px). Narrower, the arrows keep their row clear of the text.
- **The card draws the cover itself**, always: `PodcastChrome.art` carries the chapter's
  `CoverArt` with the state (the media session's art arrives only once audio loads, and a fresh
  launch showed grey). Card height never changes when the ticks or the art arrive.
- **Handle and pausing**: a tap on the handle collapses (`podcast-collapse`); pausing, from the
  strip or the card, never closes the player: only ✕ and the 🎧 do (`podcast-close`, `listen`).
  (A report of a handle tap pausing and closing the player could not be reproduced on the
  tablet in any of ~15 timings, including taps during the opening and closing animations.)
- **Sizes**: nothing is tied to one device; checked at 914x411 (phone), 1100x720 (TCL), 1280x800,
  2048x1280 and 1920x1080 (4K), paged and scrolling.

## Web: the same player (owner, Dec 7)

The plain web (not `.native-chrome`) follows the Android rules above, upright and sideways.
**It is docked, never moved about:** the old desktop card (dragged anywhere, resized from its
corner, a double-click to dock, `audioCardPosition` / `audioCardWidth`) is gone, and so are the
card's and the mini's swipes (down tucks, up opens, sideways closes). The only gesture is the
**handle** (`button.audio-grabber`, «Minimizar o leitor»; the mini's «Mostrar o leitor»): a tap or the
keyboard toggles, a drag of 40 px along the player's axis does too (`gripDrag`). The two old storage
keys are cleared once and otherwise ignored. No ✕ for a chapter's own audio, the 🌙 among the chips,
the ticks' row held from the start, no title in a chapter's card (the header names it; a plan day's
line stays; the mini names the book and chapter, owner Dec 8). Sideways the card names the chapter only under the cover, so a short screen
(cover dropped) shows no name either (owner, Dec 7).

- **Wider than tall** (`@media (orientation: landscape)`, any size, phone to 4K): the strip (80 px) and
  the card (300 px, at most 40 % of a narrow viewport) dock to the right edge, centred between the header
  and the ‹ › arrows' row (styles.css); the cover (`renderCoverArt`, held square from the start, the
  first thing dropped under 560 px of height) leads the card. Portrait is the card or the pill at the
  foot (below).
- **Upright** (owner: "full width, like Android"): the Android sheet. The card docks flush to the
  bottom edge, full width up to 640 px (centred), rounded on top (28 px) with its handle above, its
  height `--audio-card-height` plus the bottom inset; the mini is the same sheet, as wide (narrow, 280 px,
  only while it names nothing). The text's bottom room, the ‹ › arrows (above
  the sheet, in the corners, the copyright between them from 360 px up to 768 px) and the toast follow
  the sheet's height (the mini sets `--audio-card-height` to 44 px, so the same rules give its 76 px).
- **Text flow** is `side-layout.ts` (`sidePlan`) + `AutoScrollControlsComponent.watchSideRoom`: the reader's own
  right and left margins (text box to the scroller's edges, a column's padding included; the shift under way
  is taken out) are **measured** with no room given (inside one task, so nothing paints). Right margin holds
  the player + 8 px: nothing moves. Else the text, unchanged, moves left by the difference
  (`--player-shift`, `body.player-shift`, `translate` on the wrapper `[role=main]` and the copyright) while
  24 px stay on its left; else it yields the player's whole width (`--audio-side-room`, `body.audio-side`;
  the reader's own boxes in the narrower room, the scrolling verse at the top stays where it was). Measured
  again only when the width, mode, text box or strip/card changes, so playing, pausing and the 🎧 never
  reflow. Genesis 1: scrolling at 914/1100/1280 the card shifts the text 102/60/20 px, same box and line
  breaks; the paged card reflows up to ~1400 px (its margins are ~9.5 % of the width); the strip needs no
  room from ~930 px (1 px of shift at 914).
- **The +365 page on a phone** (owner, Dec 8): the day's card stays pinned over the list with the
  player tucked or open (it used to un-pin as the player opened, and jumped away). Pinned, it folds
  its readings away (`cardFolded`, `.card-folded`), leaving the title and actions; back at the top
  of the page they show again.
- **The +365 page follows the same rule** (owner, Dec 7): its container (`.mais365`, padding included) is the
  measured box (`textBox`, `textMargins`), so the day card and the «Dias» list keep their widths and tilt left
  with the player (`--player-shift` on the wrapper) where the page's margins allow; only otherwise the drawer's
  padding yields the room once (the page has no padding of its own for it: it was counted twice). The card's
  cover on a plan day is the art the system's player shows for its stage (`PodcastPlayerService.stageArt`),
  the day's intro card until the schedule is known.
- **Arrows sideways** (owner): while the player is up, **both** ‹ › sit in the bottom corners, as Android's,
  whether the text yields or not (the strip stands where a centred arrow would be). They never move
  the text: where it fits the margins nothing reflows. The copyright (paged, and the scrolling
  one) sits between them, centred under the text.
- **Differences from Android**: the web has no sheet animation between strip/mini and card (a 200 ms
  slide in sideways only; the narrow mini does not widen with the drag, it swaps with the card); the
  player is centred above the arrows' row (72 px) sideways rather than on the whole content area; the
  reader's scroll still tucks the upright card (not sideways, where it covers no text).

## Web: study mode

- The same player, by the same bindings: the reader's template draws it once (`#chapterPlayer`)
  and study mode's layout takes it in (`[player]`), so a new input reaches both.
- **Always the upright sheet**, also sideways (`inColumn`, `.in-column`): the right edge is the
  notes panel's. It stands in a row of its own between the text and the copyright notice, as wide
  as the reading column (640 px at most), and the text ends above it. Nothing lies under it, so
  opening it reflows no text and scrolling doesn't tuck it.
- A press on it is not one on the text: read-along's scrolls carry the panel along (as any scroll
  with no verse chosen), but don't count as the reader's.
- The 🎧 is on the brown row, after ‹ ›, and closes the player there too; the menu lists the rest.
- K is study mode's (the verse before), not play and pause.

## Title and subtitle

- In the reader the title is the passage («Génesis 3»), and opens the book/chapter picker.
  **Android:** the reader's top bar already names the chapter and opens the picker, so the
  card has no title there (a plan day names what plays, over its «+365 · Dia 2» line), and its 🌙 sits among the
  chips (Auto, speed, output, 🌙), which wrap on a narrow phone (owner, Dec 6). The mini
  names the book and chapter open, as the iOS pill (owner, Dec 8, which replaced the Dec 6 nameless
  narrow mini), never «+365 · Dia N · …»; a plan day, and the +365 page, name what plays.
  Android's Back tucks the open card (not the side card) once no other panel is open.
- **iOS landscape is the iPad's only** (owner, Dec 8): there the passage goes to the top bar's centre and the player to the
  right edge (strip and card, as Android). An iPhone turned keeps the passage at the foot and the system sheet over the
  text (`ChromeViewController.isSideways(size:verticalBar:pad:)`).
- **iOS pill, web and Android mini** (owner, Dec 8): the book and chapter open (`PodcastPill.miniLine`), never «+365 · Dia N · …»; but a plan
  day playing (card and mini) names what is heard, not the chapter open behind it (owner, Dec 8, later); on the +365 page, the page's title (what is heard).
- On the +365 page (and for a plan day) the title is what plays without the plan part
  (`heading`: «Génesis 3», «Reflexão», «Magnificat», or a whole-episode day's own title
  like «Introdução à Criação do Mundo»); the subtitle is the plan part (`kicker`, «+365 ·
  Dia 2»), plus « · iPhone» (the output device) while playing.
- The apps get the book's full name as `passageLabel` and pick short forms themselves
  (`passageShortLabels`): the title is the same on every screen of a foldable.
- **Long titles scroll** (marquee) after ~2 s at rest, back and forth, like Apple Music;
  static and truncated with Reduce Motion / animations off. VoiceOver reads it whole. On Android
  three times, then it rests (battery), and only with the card open.
- A long title beside the 🌙 timer takes the room on its left rather than shrink; the
  subtitle stays centred (owner, Dec 5).
- During a chapter change the card keeps its height: the ticks' row keeps its room while
  the next chapter loads (`podcastTicksShow` / `keepsTickRoom`), so nothing jumps.

## 🎧 in the reader's bar (owner, Dec 6)

- It never disappears while its chapter, or a +365 day, plays in the reader. It stays in its slot,
  **selected**: iOS `.prominent` (tinted Liquid Glass), Android the filled icon in the accent colour,
  web the filled icon.
- **A tap on it closes the player** («Fechar o leitor» while its chapter or a plan day plays in the
  reader, «Ouvir este capítulo» otherwise); for a plan day that ends the day, deliberately. The reader's
  menu entry does the same.
- VoiceOver: the card's title and the mini carry the action «Escolher livro e capítulo».
- So **the player has no ✕ where the bar's 🎧 is there to close it**: a chapter's own audio in
  the reader. The ✕ stays where there is no 🎧 **on the bar** or it means something else: the +365 page,
  a plan day in the reader, where it is «Terminar» (ends the day, not just the player), and (Dec 9) a
  narrow phone whose bar put the 🎧 into ⋮ (Android `cardShowsClose`: `BarAction.Listen` not in
  `barActionsShown`). **iOS (Dec 7):** never in the mini; where it stays, it's on the open card's left.
  **Android:** the open card (sheet and side card) shows it on its left too, beside the heading or, where the
  card has none (a chapter), at the start of the ⏮ −15 ▶ +15 ⏭ row; the mini and the strip keep their own rule
  (a plan day, the +365 page).
- Closing the player also cancels a sleep timer.
- **iOS audio session** (owner, Dec 8: headphones out and back in, another app took ▶): a pause keeps
  the session, so the app stays Now Playing and the headphones' ▶ reach it, as Music does; it is given
  back to other apps only when listening ends (the end, an error, the player closed).
  Paused in the background, iOS suspends the page: the lock screen's and the headphones' ▶ play the
  paused stream on natively (`NativeAudioPlugin.resumeFromRemote`), not through the page, where it went
  nowhere and iOS gave the lock screen to another app. ±15 s and the scrubber do the same while
  paused, within the part shown (`AudioSlot.seekFromRemote`); ⏮ ⏭ and a move into another part
  still go to the page.

## The reader's top-bar buttons (owner, Dec 9)

- **Five optional buttons, by priority** (the last to be added is the first to go into ⋯): Search, Bookmarks,
  🎧 (the chapter's audio), +365 (the plan and its podcast, the star), Aa. ⋯ is always there. The menu lists
  exactly what the bar had no room for, in the same order, never a button the bar shows.
  **On the web, a phone has Search only** (owner, Dec 14), upright (a window under 600 px, our figure) or
  sideways (landscape, at most 500 px high): the rest are in ☰.
- **Drawn left to right** (Android, web): Aa, +365, 🎧, Bookmarks, Search, then ⋮ (Android); the iPhone upright
  has Aa and +365 beside ⋯ on the left. The priority only decides which go into the menu.
- **+365 has its button only while there is something to do**: never used, or today's reading not done
  (`Mais365Service.offered`, `podcastButton`). Read today, it goes to the menu.
- **Auto-scroll and Share are ⋯'s alone**: too many buttons on top otherwise. Auto-scroll is checked while on and
  **disabled while a player is up** (`listening` or a podcast); Share (or «Copiar ligação» on web) by the old rules.
- **Room**: iOS `ReaderMenu.barButtons` (44 pt + 12 per slot, ⋯ and the passage first); Android `barActionsShown`
  (48 dp, 200 dp kept for the title); web `shownHeaderButtons` (52 px, the centred title first).
- **Sides** (iOS `ReaderMenu.split`): upright, Aa and +365 sit left beside ⋯ and the chapter's actions (🎧,
  Bookmarks, Search) right, Search in the corner. Sideways (iPad), the passage is the bar's centred title, so the
  buttons are shared evenly by the two sides (⋯ counts on the left) and the title stays on the middle.
- **+365 badge**: a dot on the +365 button while today's episode isn't read, for people who read a day before
  (`podcastBadge`, from `Mais365Service.unreadToday`; iOS 26+ `UIBarButtonItem.badge`, in the text's own red, not
  alert red). A switch in the +365 notification sheet («Botão +365») turns it off; it needs no notification permission.
  In ⋯ the entry says «Por ler hoje» (Android: as a second line), and while +365 is in there ⋯ wears the dot itself
  (Android `moreMenuDot`; a portrait phone with audio has room for three buttons only). The dot follows the app's
  theme, not the system's (`badgeRed`, 3:1 on either bar).
- The player's chips have a 44 pt touch area (`PillButton`, `PodcastControl.hitTest`). Android's ⏮ −15 +15 ⏭ are
  drawn 40 dp and touched 48 dp wherever the card holds the row (`transportTouchTargets`; not a 640 dp phone's side
  card); the scrubber keeps its own height.
- **Web dialogs** (the +365 reminder): the native bars sit above the web view, so while a dark backdrop shows
  (`inert`) they and the system-bar strips take the same 32 % black (`backdropScrim`, `WEB_BACKDROP`).
- **Sideways, «Texto e aparência»** docks against the right edge, half the width at most (`sideTextSheetWidth`),
  under the status bar and scrolling below its title, so the text on the left shows the size being chosen.
- **Old WebView (before 140, the Pixel Tablet image's 133)**: the window is padded and its background shows behind
  the navigation bar; while the player's bottom sheet stands at the foot that band takes the sheet's colour
  (`setSystemBarsBackground`'s third colour), so the sheet reads as running to the edge, as on a phone.

## Arrows

- While the player is up, its ⏮ ⏭ stand in for the bar's chapter arrows ‹ › (Android
  `chapterArrowsShow`, iOS `systemToolbarShows`). The chapter can still be changed while
  audio plays: the player's title opens the book/chapter picker, so there is no separate
  picker button (owner).
- **Web, scrolling** (owner, Dec 7: "arrows are missing"): the ‹ › stay beside the mini, in the
  corners, the copyright between them; only the open card, whose ⏮ ⏭ stand in, hides them.
  The mini's ⏯ is centred only while it names nothing (no label, no ✕: the room on its left is matched on its right).
- Paged view still turns pages by swiping while the player is up.
- **⏮ opens the previous chapter at its start** (owner, Dec 7): in the paged view the reader's own ‹
  opens it at its last page (where you came from), but the player's ⏮ (the card's, the mini's,
  `podcast-previous` from the apps) opens its first page and plays it from the top
  (`goToPreviousChapter(true)`, `landAtStart` in the reader). The lock screen's ⏮ steps a +365 day's parts only.

## Sleep timer (🌙)

- Choices: «Fim do capítulo» (a chapter) or «Fim do dia» (a plan day), 60/45/30/15 min.
- It counts only while playing (native `SleepCountdown` on both apps; the web freezes it).
- The chip/button label stays short, «15 min» or «Fim» (owner: not «Parar em 15 min»,
  which squeezed the title); the full wording is in the menu and the accessibility label.
- Shown in the card and in iOS's bar on the open posture; **not in the mini** (owner, Dec 6:
  intended — the mini keeps its room for the title).
- Like Apple Podcasts it carries across episodes while playing; closing the player
  cancels it.

## Playing on

- «Auto ⏭» (continuous play) chains a chapter heard to its end into the next; a plan day
  plays its own parts on. Off, the player stops at the chapter's end.
- Turning to another chapter while audio plays (picker, swipe, ‹ ›, ⏭) plays the new
  chapter on; paused, it stays paused.
- A player the user closed stays closed (in scrolling and in pages) until they ask for
  audio again.
- Native decides what plays next (iOS `AudioSlot` with boundary observers and a hard end,
  Android Media3), so chaining works with the screen locked.
- Losing the network holds playback and resumes when it's back ("offline" event).

## Screen and battery

- The screen stays on while audio plays **in the reader only**, with the app in front
  (the text follows the audio). On the +365 page the phone locks as usual (owner, Dec 5).
  Except while a day's introduction plays (owner, Dec 8): `PodcastPlayerService.inIntro`, sent to
  the apps as `PodcastChrome.intro` (`keepsScreenAwake` on the page).
- Android: paused for 30 minutes, the notification and its foreground service go
  (`PausedLimit`): on an inexact alarm, up to 52 minutes in on a sleeping phone, or as the
  screen comes on after the 30. Not a `Handler` delay, whose clock stops while the phone sleeps.
- Don't write the idle timer from the background. Measure CPU/power on non-debuggable
  builds only; Media3 audio offload made audio skip on a Pixel and was reverted.

## Lock screen, Dynamic Island, covers

- Now Playing shows the chapter's cover art (book and chapter, the readers' names inside
  the square, the faint watermark); the Dynamic Island / live activity shows the chapter
  card. Covers are drawn natively (iOS `CoverArt.swift`, Android `CoverArt.kt`) and on
  the web (`cover-art-canvas.ts`); animated tall covers are cached by version.
- A chapter's card (owner, Dec 25: option B): the light at the foot, through the watermark, one
  dot glowing as the +365 logo's star, Satoshi only for «BÍBLIA SAGRADA» and the speakers. Not
  the +365 look: that was tried and rejected as too like the podcast.
- The web's media session gets the drawn cover for a chapter too, not only a +365 day (owner,
  Dec 7: "no cover reported to system player"); the app's logo only while it draws.
- The intro and the prayer are Francisco's; a whole-episode day credits all its speakers.

## Foldables (iPhone Duo)

- Folded (outer screen) and half open, iOS 27 puts the bars in a **vertical bar** on the
  right. The player must never pass under that column: mini and card are centred on the
  reading column (the safe area / layout margins, as HIG asks), spanning its width.
- **Half open: the player sits on the right side** (owner, Dec 6).
- On short screens (< 700 pt) the card is compact (tighter rows, smaller ▶) so the text
  keeps most of the screen.
- The +365 page has no title in the vertical bar (its artwork names it; the band took the
  outer screen's room — owner). Other page titles (search, Livros) stay as Apple's do, over the page's own
  colour: the web view's scroll view is the bar's content scroll view with the soft edge,
  so the title minimizes on scroll instead of sitting on a white band.
- Folding or unfolding keeps the audio and the place; the player moves between the sheet
  (open) and the floating card (folded, half open).

## Testing

- Verify in simulators/emulators yourself; the blind-tests session runs persona rounds on
  the Duo (`playtest-2026-12-06-duo*.md` in the main checkout).
- iOS sheet-only tests skip on vertical-bar destinations: run `ChromeStateTests` on a
  regular iPhone simulator too.
