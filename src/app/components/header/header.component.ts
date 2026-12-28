import { CommonModule, DOCUMENT, isPlatformBrowser } from "@angular/common"
import {
  afterNextRender,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  effect,
  HostListener,
  Injector,
  inject,
  input,
  type OnChanges,
  type OnDestroy,
  type OnInit,
  output,
  PLATFORM_ID,
  type QueryList,
  type SimpleChanges,
  signal,
  untracked,
  ViewChildren,
} from "@angular/core"
import { takeUntilDestroyed } from "@angular/core/rxjs-interop"
import {
  MatBottomSheet,
  type MatBottomSheetRef,
} from "@angular/material/bottom-sheet"
import { MatButtonModule } from "@angular/material/button"
import { MatButtonToggleModule } from "@angular/material/button-toggle"
import { MatDialog } from "@angular/material/dialog"
import { MatIconModule } from "@angular/material/icon"
import { MatMenuModule, MatMenuTrigger } from "@angular/material/menu"
import { MatSidenavModule } from "@angular/material/sidenav"
import { MatToolbarModule } from "@angular/material/toolbar"
import { MatTooltipModule } from "@angular/material/tooltip"
import { Router, RouterModule } from "@angular/router"
import { MAIS365_BOOK } from "../../bible-canon"
import { PRIVACY_POLICY_URL, shareableUrl } from "../../config"
import type { TextSize } from "../../directives/unified-gesture.directive"
import {
  indexBookmarkLabel,
  isIndexBookmark,
} from "../../pastoral-index-bookmarks"
import { AnalyticsService } from "../../services/analytics.service"
import { BackButtonService } from "../../services/back-button.service"
import { BookService } from "../../services/book.service"
import { BookmarkService } from "../../services/bookmark.service"
import {
  ribbonColor,
  spokenRibbonName,
} from "../../services/bookmark-ribbons.service"
import {
  BuildVersionService,
  type DisplayVersion,
} from "../../services/build-version.service"
import { Mais365Service } from "../../services/mais365.service"
import { MARK_COLORS } from "../../services/marks.service"
import { NativeBookmarksService } from "../../services/native-bookmarks.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import type { NativeChromeAction } from "../../services/native-chrome.types"
import { NativeNotesService } from "../../services/native-notes.service"
import { NativeReportService } from "../../services/native-report.service"
import { NotesService } from "../../services/notes.service"
import { OnboardingService } from "../../services/onboarding.service"
import {
  PassagePickerHintService,
  PICKER_HINT_DELAY_MS,
} from "../../services/passage-picker-hint.service"
import { ReadingStyleService } from "../../services/reading-style.service"
import {
  REOPEN_SEARCH,
  SearchMemoryService,
} from "../../services/search-memory.service"
import { StudyModeService } from "../../services/study-mode.service"
import { TextAlignService } from "../../services/text-align.service"
import { type ThemeMode, ThemeService } from "../../services/theme.service"
import { VerseSelectionService } from "../../services/verse-selection.service"
import {
  passageLabel,
  passageShortLabels,
  passageSpokenLabel,
  sharedPassage,
} from "../../utils/passage-label"
import { buildPassagePicker } from "../../utils/passage-picker"
import { PSALMS_BOOK_ID } from "../../utils/psalms"
import { shownLocation } from "../../utils/shown-location"
import { BookmarkSelectorComponent } from "../bookmark-selector/bookmark-selector.component"
import {
  MENU_BUTTON,
  ReaderMenuComponent,
  type StudyModeItem,
} from "../reader-menu/reader-menu.component"
import { ReportProblemComponent } from "../report-problem/report-problem.component"

import { type HeaderButton, shownHeaderButtons } from "./header-buttons"

/** How long each label stays on screen before the next swap. */
const LABEL_HOLD_MS = 3500
/** Fade-out half of a swap; must match the transition in the component CSS. */
const LABEL_FADE_MS = 300

@Component({
  standalone: true,
  selector: "header",
  imports: [
    MatToolbarModule,
    MatSidenavModule,
    MatButtonModule,
    MatIconModule,
    MatButtonToggleModule,
    MatMenuModule,
    ReaderMenuComponent,
    RouterModule,
    MatTooltipModule,
    CommonModule,
  ],
  templateUrl: "./header.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ["./header.component.css"],
})
export class HeaderComponent implements OnInit, OnChanges, OnDestroy {
  private readonly themeService = inject(ThemeService)
  private readonly bookmarkService = inject(BookmarkService)
  private readonly bottomSheet = inject(MatBottomSheet)
  private readonly dialog = inject(MatDialog)
  private readonly cdr = inject(ChangeDetectorRef)
  readonly analyticsService = inject(AnalyticsService)
  private readonly onboardingService = inject(OnboardingService)
  private readonly pickerHint = inject(PassagePickerHintService)
  private readonly searchMemory = inject(SearchMemoryService)
  protected readonly reopenSearch = REOPEN_SEARCH

  readonly book = input.required<Book>()
  readonly chapterNumber = input.required<number>()
  /** null: no such control here (the menu leaves its entry out). */
  readonly autoScrollControlsVisible = input<boolean | null>(false)
  /** The reader's text size, for the Android app's text sheet; null before it opens. */
  readonly textSize = input<TextSize | null>(null)
  readonly viewMode = input<"scrolling" | "paged">("scrolling")
  /** For the native toolbar's arrows; the web page has its own. */
  readonly canGoPrevious = input(false)
  readonly canGoNext = input(false)
  /** What sharing the index says, naming the theme open; its own page knows it. */
  readonly indexShareText = input<string | null>(null)

  /** The web button is playing its hint that it can be tapped. */
  hinting = false

  private hintTimeout: number | undefined

  bookLabelMode: "title" | "prompt" = "title"
  /** True for the fade-out half of a label swap. */
  labelFading = false

  /** The Índice Bíblico-Pastoral, or a theme of it: no chapters, no view mode. */
  /** The website's search button goes back to the last search, if any. */
  protected get lastSearch(): { q: string } | null {
    const kept = this.searchMemory.last
    return kept && !kept.cleared ? { q: kept.term } : null
  }

  get isIndex(): boolean {
    return isIndexBookmark(this.book().id)
  }

  /** A page of the app's, not a book's text: About, the index, the +365 plan. */
  get isPage(): boolean {
    const { id } = this.book()
    return id === "about" || id === MAIS365_BOOK.id || this.isIndex
  }

  /** Accessible name for the h1, whose visible label cycles on the home page. */
  get headingLabel(): string {
    const book = this.book()
    if (!book) return ""
    if (this.isPage) return book.name
    // A standalone introduction is already named after itself.
    if (book.introSlug) return book.name
    const chapterNumber = this.chapterNumber()
    return chapterNumber === 0
      ? `${book.name} Introdução`
      : `${book.name} ${chapterNumber}`
  }
  /** Book button label; on the home page it cycles with a prompt. */
  get bookLabel(): string {
    const book = this.book()
    if (book.id === "about" && this.bookLabelMode === "prompt") {
      return "Escolher Livro"
    }
    return this.mobile ? book.shortName : book.name
  }

  get chapterLabel(): string {
    const chapterNumber = this.chapterNumber()
    if (chapterNumber !== 0) return String(chapterNumber)
    return this.mobile ? "Intro" : "Introdução"
  }

  /**
   * "Capítulo 3, marcador azul, escolher capítulo": the number alone said
   * nothing. It holds the visible label, as an accessible name must.
   */
  get chapterButtonName(): string {
    return [
      this.chapterNumber() === 0
        ? this.chapterLabel
        : `Capítulo ${this.chapterLabel}`,
      ...(this.bookmarkName
        ? [`marcador ${this.bookmarkName.toLocaleLowerCase("pt")}`]
        : []),
      "escolher capítulo",
    ].join(", ")
  }

  /** Small print under the menu's last item; null until it is known. */
  version: DisplayVersion | null = null
  private destroyed = false

  private labelInterval?: number
  private labelSwapTimeout?: number
  canShare = false
  currentBookmark: Bookmark | undefined
  /** The ribbon's tone; on the header's brown in both themes. */
  readonly ribbonColor = ribbonColor

  readonly openBookSelector = output<{
    open: boolean
  }>()
  readonly openChapterSelector = output<{
    open: boolean
  }>()
  readonly toggleAutoScrollControls = output<void>()
  /** The chapter's audio player: null without audio, else whether it's open. */
  readonly listening = input<boolean | null>(null)
  readonly listen = output<void>()
  readonly toggleViewMode = output<void>()
  /** iOS toolbar arrows: a page in paged mode, else a chapter. */
  readonly previous = output<void>()
  readonly next = output<void>()
  /** A passage chosen in the native picker or menu; no chapter means the book's first. */
  readonly selectPassage = output<{
    bookId: string
    chapter?: number
  }>()

  mobile = false

  /** The toolbar's and the title's widths; 0 until measured (and when prerendered). */
  private readonly toolbarWidth = signal(0)
  private readonly titleWidth = signal(0)
  /** Wide enough for the buttons, but still a phone: search only (owner). */
  private readonly phoneSideways = signal(false)

  /** Auto-scroll's state, or null on a page that has none (the menu's own rule). */
  readonly autoScrollState = computed(() =>
    this.isPage && this.book().id !== "about"
      ? null
      : this.autoScrollControlsVisible(),
  )

  /** The header's buttons, most important first, that this page has. */
  private readonly available = computed<HeaderButton[]>(() => [
    "search",
    ...(!this.isPage && this.listening() !== null ? ["listen" as const] : []),
    ...(this.mais365.offered() ? ["podcast" as const] : []),
  ])

  /** Study mode's one row has the 🎧 alone: the menu lists the rest. */
  protected readonly studyButtons: ReadonlySet<HeaderButton> = new Set([
    "listen",
  ])
  /** What the width leaves room for; the menu lists the rest. */
  readonly shown = computed(() =>
    shownHeaderButtons(
      this.toolbarWidth(),
      this.titleWidth(),
      this.phoneSideways() ? this.available().slice(0, 1) : this.available(),
    ),
  )

  protected readonly mais365 = inject(Mais365Service)
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef)

  private readonly destroyRef = inject(DestroyRef)
  private readonly router = inject(Router)
  private readonly nativeChrome = inject(NativeChromeService)
  private readonly verseSelection = inject(VerseSelectionService)
  protected readonly studyModeService = inject(StudyModeService)
  private readonly injector = inject(Injector)
  private readonly notes = inject(NotesService)
  private readonly textAlign = inject(TextAlignService)
  private readonly readingStyle = inject(ReadingStyleService)
  private readonly bookService = inject(BookService)
  private readonly nativeBookmarks = inject(NativeBookmarksService)
  private readonly nativeNotes = inject(NativeNotesService)
  private readonly nativeReport = inject(NativeReportService)
  private readonly buildVersion = inject(BuildVersionService)
  private bookmarks: Bookmark[] = []
  /** The website's «Marcadores», to follow a page turned under it. */
  private bookmarksSheet?: MatBottomSheetRef<BookmarkSelectorComponent>
  /** The native shells draw this header; the template renders nothing. */
  readonly native = this.nativeChrome.enabled
  private readonly platformId = inject(PLATFORM_ID)
  private readonly document = inject(DOCUMENT)
  @ViewChildren(MatMenuTrigger)
  private menuTriggers?: QueryList<MatMenuTrigger>
  protected readonly backButton = inject(BackButtonService)
  constructor() {
    // The native bars show the dot too: a change of day or of reading re-sends.
    effect(() => {
      this.mais365.unreadToday()
      this.mais365.upToDate()
      this.mais365.offered()
      untracked(() => this.syncNativeChrome())
    })
    // The bars follow the verses chosen in the text (ReaderChrome.selection).
    effect(() => {
      this.verseSelection.count()
      this.verseSelection.color()
      this.verseSelection.unmarked()
      untracked(() => this.syncNativeChrome())
    })
    // The toolbar and the one-row chrome each draw their own menu button, so
    // when the layout comes up or goes the button the reader was on is
    // destroyed, and with it the focus. This runs before that swap is drawn.
    let drawn = this.studyModeService.layoutDrawn()
    effect(() => {
      const now = this.studyModeService.layoutDrawn()
      untracked(() => {
        if (now === drawn) return
        drawn = now
        // The toolbar comes back as new elements: measured and watched again.
        if (!now) {
          afterNextRender(() => this.watchWidths(), { injector: this.injector })
        }
        if (this.focusIsInMenu()) this.refocusMenuButton()
      })
    })
    // Hydration is over: the first measure may differ from the prerender's.
    afterNextRender(() => this.watchWidths())
    this.destroyRef.onDestroy(() => this.widthObserver?.disconnect())
  }

  private widthObserver?: ResizeObserver

  private watchWidths(): void {
    const measure = (): void => {
      const bar = this.host.nativeElement.querySelector("mat-toolbar")
      const title = this.host.nativeElement.querySelector(".page-heading")
      if (!bar || !title) return
      this.toolbarWidth.set(bar.getBoundingClientRect().width)
      this.titleWidth.set(title.getBoundingClientRect().width)
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    this.widthObserver?.disconnect()
    this.widthObserver = new ResizeObserver(measure)
    for (const el of this.host.nativeElement.querySelectorAll(
      "mat-toolbar, .page-heading",
    ))
      this.widthObserver.observe(el)
  }

  private readonly unregisterBackCloser = this.backButton.register(
    () => {
      const open = this.menuTriggers?.find((trigger) => trigger.menuOpen)
      open?.closeMenu()
      return !!open
    },
    () => !!this.menuTriggers?.some((trigger) => trigger.menuOpen),
  )

  /** The reader chose study mode from the menu, or is in the menu or on its button. */
  private focusIsInMenu(): boolean {
    const toggled = this.toggledStudyMode
    this.toggledStudyMode = false
    const active = this.document.activeElement
    return (
      toggled ||
      (active instanceof HTMLElement &&
        (!!active.closest(".mat-mdc-menu-panel") ||
          (active.matches(MENU_BUTTON) &&
            this.host.nativeElement.contains(active))))
    )
  }

  private toggledStudyMode = false

  /** After the swap is drawn, unless the reader has put the focus elsewhere since. */
  private refocusMenuButton(): void {
    afterNextRender(
      () => {
        const active = this.document.activeElement
        if (active && active !== this.document.body) return
        this.host.nativeElement
          .querySelector<HTMLElement>(MENU_BUTTON)
          ?.focus({ preventScroll: true })
      },
      { injector: this.injector },
    )
  }

  /**
   * Initializes responsive and sharing state, follows bookmark changes, and
   * connects the native bars. Loads the menu version asynchronously, ignoring
   * it if this header has already been destroyed.
   */
  ngOnInit(): void {
    this.updateMobile()
    this.canShare =
      this.native ||
      (typeof navigator !== "undefined" &&
        typeof navigator.share === "function")

    this.bookmarkService.bookmarks$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((bookmarks) => {
        this.bookmarks = bookmarks
        this.updateBookmarkState()
        this.cdr.detectChanges()
        this.syncNativeChrome()
      })

    // The native shell draws the menu: it gets the timestamp, and has the release.
    void this.buildVersion.getDisplayVersion().then((version) => {
      // Gone already: syncing now would put the bars back over another page.
      if (this.destroyed) return
      this.version = version
      this.cdr.markForCheck()
      this.syncNativeChrome()
    })

    if (this.native) {
      this.nativeChrome.actions$
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((action) => this.onNativeAction(action))
      this.syncNativeChrome()
    }
    this.scheduleHint()
  }

  /**
   * Once the chapter has sat a moment, a reader who has never opened the
   * picker gets a cue that the passage is a button: this page's own halo, or
   * the native bar's tip. The About page too, whose button's cycling label
   * is a second cue.
   */
  private scheduleHint(): void {
    if (!isPlatformBrowser(this.platformId)) return
    clearTimeout(this.hintTimeout)
    this.hintTimeout = window.setTimeout(() => {
      this.hintTimeout = undefined
      if (this.destroyed) return
      const claim = this.pickerHint.claim()
      // The wizard is up: the hint waits for it to close, then plays.
      if (claim === "wait") this.scheduleHint()
      if (claim !== "play") return
      if (this.native) {
        this.nativeChrome.showPassageHint()
      } else {
        this.hinting = true
        this.cdr.markForCheck()
      }
    }, PICKER_HINT_DELAY_MS)
  }

  /** Window width, not screen width: a narrow desktop window counts too. The
   *  stylesheets' own query, so a fractional width can't leave the native menus
   *  on the other side of the reader's phone default (TextAlignService). */
  @HostListener("window:resize")
  updateMobile(): void {
    if (typeof window === "undefined") return
    const isMobile = window.matchMedia("(max-width: 480px)").matches
    this.phoneSideways.set(
      window.matchMedia("(orientation: landscape) and (max-height: 500px)")
        .matches,
    )
    if (isMobile !== this.mobile) {
      this.mobile = isMobile
      this.cdr.markForCheck()
      this.syncNativeChrome()
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes["book"] || changes["chapterNumber"]) {
      this.updateBookmarkState()
      const book = this.book()
      if (book) {
        if (this.native) {
          this.nativeBookmarks.turnTo(book.id, this.chapterNumber())
        }
        // A closed one only redraws itself, unseen.
        this.bookmarksSheet?.instance?.turnTo(book.id, this.chapterNumber())
      }
      // The wait is for a chapter that has sat: a new page starts it again.
      if (this.hintTimeout !== undefined) this.scheduleHint()
    }
    if (changes["book"]) {
      // The native bar has no room for the prompt; its button is plainly one.
      if (this.book()?.id === "about" && !this.native) {
        this.startLabelCycle()
      } else {
        this.stopLabelCycle()
      }
    }
    this.syncNativeChrome()
  }

  private updateBookmarkState() {
    // != null, not truthy: chapter 0 is the book introduction.
    const book = this.book()
    if (book && this.chapterNumber() != null) {
      this.currentBookmark = this.bookmarkService.getBookmark(
        book.id,
        this.chapterNumber(),
      )
    }
  }

  /** «As minhas notas», from the menu here or the app's. */
  openMyNotes(): void {
    if (this.native) {
      // The apps' own list; the page is for where it can't come up.
      void this.nativeNotes.open().then((up) => {
        if (!up) void this.router.navigate(["/notas"])
      })
      return
    }
    void this.router.navigate(["/notas"])
  }

  openBookmarkSelector() {
    const book = this.book()
    const chapterNumber = this.chapterNumber()
    if (!book || chapterNumber == null) {
      return
    }
    if (this.native) {
      this.nativeBookmarks.open(book.id, chapterNumber)
      return
    }

    const sheet = this.bottomSheet.open(BookmarkSelectorComponent, {
      data: { bookId: book.id, chapter: chapterNumber },
      ariaLabel: "Marcadores",
      ariaModal: true,
      restoreFocus: MENU_BUTTON,
    })
    this.bookmarksSheet = sheet
    this.backButton.closeOnBack(sheet)
  }

  openReportProblem() {
    const open = this.book()
    const chapterNumber = this.chapterNumber()
    if (!open || chapterNumber == null) {
      return
    }
    // A theme is reported by its title ("Amor"), as the report's subject reads
    // the book's name; the pill keeps the index's.
    const label = this.isIndex ? indexBookmarkLabel(open.id) : undefined
    const book = label ? { ...open, name: label, shortName: label } : open
    if (this.native) {
      this.nativeReport.open(book, chapterNumber)
      return
    }

    this.dialog.open(ReportProblemComponent, {
      data: { book, chapter: chapterNumber },
      ariaModal: true,
      restoreFocus: MENU_BUTTON,
      width: "90%",
      maxWidth: "500px",
    })
  }

  /**
   * What the menu offers of study mode: nothing below 1024 px, in the apps
   * (the service is never available there), or on the hosted pages (About,
   * the index, +365), which have no study layout.
   */
  get studyModeItem(): StudyModeItem | null {
    if (!this.studyModeService.available() || this.isPage) {
      return null
    }
    return this.studyModeService.enabled() ? "on" : "off"
  }

  /** The list of study mode's keys: its code loads with the first look at it. */
  openShortcuts(): void {
    void import("../study-shortcuts/study-shortcuts.component").then((m) =>
      m.openStudyShortcuts(this.dialog),
    )
  }

  onToggleStudyMode(): void {
    this.studyModeService.toggle()
    void this.analyticsService.track("study_mode_toggle", {
      enabled: this.studyModeService.enabled(),
      book: this.book().id,
      chapter: this.chapterNumber(),
    })
    // The layout comes up (or goes) a moment later, and with it the other
    // chrome's button: the constructor's effect puts the focus on that one.
    this.toggledStudyMode = true
  }

  /** The About page, which the book pickers no longer list. */
  openAbout(): void {
    this.selectPassage.emit({ bookId: "about" })
  }

  /**
   * Ignores a late version result, unregisters the back handler, stops label
   * cycling, and requests that the native bars hide.
   */
  ngOnDestroy(): void {
    this.destroyed = true
    this.unregisterBackCloser()
    this.stopLabelCycle()
    clearTimeout(this.hintTimeout)
    if (this.native) this.nativeChrome.hide()
  }

  showBookSelector() {
    this.pickerHint.markUsed()
    this.hinting = false
    this.cdr.markForCheck()
    this.openBookSelector.emit({ open: true })
  }

  showChapterSelector() {
    this.openChapterSelector.emit({ open: true })
  }

  /** The ribbon on the chapter being read, by its spoken name ("Vermelho"). */
  get bookmarkName(): string | undefined {
    const color = this.currentBookmark?.color
    return color ? spokenRibbonName(color) : undefined
  }

  /** A size up or down; a `step` (percent) where the native sheet asks for one. */
  readonly increaseFontSizeEvent = output<number | undefined>()
  readonly decreaseFontSizeEvent = output<number | undefined>()
  /** Back to the size the text opens at without a choice. */
  readonly resetFontSizeEvent = output<void>()

  increaseFontSize(): void {
    this.increaseFontSizeEvent.emit(undefined)
  }

  decreaseFontSize(): void {
    this.decreaseFontSizeEvent.emit(undefined)
  }

  /**
   * What a share or a copied link sends before the link: the passage it
   * opens, "Mateus 5,3-12" (the owner's choice, v1.1.2 playtest).
   */
  shareText(): string {
    const book = this.book()
    if (!book || book.id === "about") return "Leia a Bíblia nesta app."
    if (book.id === MAIS365_BOOK.id) return "A Bíblia num ano, com o +365."
    if (this.isIndex) return this.indexShareText() ?? book.name
    const search = typeof window === "undefined" ? "" : shownLocation().search
    return sharedPassage(book, this.chapterNumber(), search)
  }

  async sharePassage(): Promise<void> {
    if (!this.canShare) {
      return
    }

    const book = this.book()
    const title = "Bíblia Sagrada"
    const text = this.shareText()
    const url =
      typeof window === "undefined" ? "" : shareableUrl(shownLocation())

    try {
      if (this.native) {
        // The page's title heads the preview, as iOS would fetch it.
        const shared = await this.nativeChrome.share({
          title,
          text,
          url,
          linkTitle: this.document.title || title,
        })
        if (!shared) return
      } else {
        // The words and the link as one: apart, some apps keep the link alone.
        await navigator.share({ title, text: `${text}\n${url}` })
      }

      // Shared successfully

      void this.analyticsService.track("share", {
        book: book?.id,
        chapter: this.chapterNumber(),
      })
    } catch {
      // User canceled or share failed; no UI feedback needed.
    }
  }

  /** Sends what this header would show to the native bars. */
  private syncNativeChrome(): void {
    const book = this.book()
    if (!this.native || !book) return
    const isAbout = book.id === "about"
    // Standalone introductions and the About page have no chapters.
    const hasChapters = !isAbout && !book.introSlug
    const label = !hasChapters
      ? this.bookLabel
      : book.id === PSALMS_BOOK_ID && this.chapterNumber() > 0
        ? passageLabel(book, this.chapterNumber())
        : // The full name: the bars pick passageShortLabels themselves by their
          // own width, so the title can't depend on the web's breakpoint.
          this.headingLabel
    this.nativeChrome.show({
      mode: "reader",
      passageLabel: label,
      // The book's short name first («2 Macabeus 10»), then its abbreviation («2 Mac 10»): a long name gives way
      // to the short one the bar has room for, before the abbreviation (owner).
      passageShortLabels: hasChapters
        ? [
            ...(this.chapterNumber() > 0 &&
            book.shortName &&
            passageLabel(book, this.chapterNumber()) !== label
              ? [passageLabel(book, this.chapterNumber())]
              : []),
            ...passageShortLabels(book, this.chapterNumber()),
          ]
        : [],
      passageAccessibilityLabel: [
        hasChapters && this.chapterNumber() > 0
          ? passageSpokenLabel(book, this.chapterNumber())
          : this.headingLabel,
        ...(this.bookmarkName
          ? [`marcador ${this.bookmarkName.toLocaleLowerCase("pt")}`]
          : []),
      ].join(", "),
      bookmarkColor: this.currentBookmark?.color ?? null,
      bookmarkName: this.bookmarkName?.toLocaleLowerCase("pt") ?? null,
      chapterNavigation: !isAbout,
      canGoPrevious: this.canGoPrevious(),
      canGoNext: this.canGoNext(),
      // Offline too: references open from the stored Bible, and words are
      // searched in it (OfflineSearchService).
      search: true,
      themeMode: this.themeService.currentMode,
      viewMode: isAbout ? null : this.viewMode(),
      raggedText: isAbout ? null : this.textAlign.ragged,
      readingFont: isAbout ? null : this.readingStyle.font(),
      textSpacing: isAbout ? null : this.readingStyle.spacing(),
      autoScrollVisible: this.autoScrollControlsVisible() ?? false,
      autoScrollAvailable: this.viewMode() !== "paged",
      listenAvailable: this.listening() !== null,
      listening: this.listening() === true,
      canShare: this.canShare,
      canReport: this.analyticsService.areAnalyticsAvailable(),
      podcastBadge: this.mais365.unreadToday(),
      podcastUpToDate: this.mais365.upToDate(),
      podcastButton: this.mais365.offered(),
      buildVersion: this.version?.build ?? null,
      textSize: isAbout ? null : this.textSize(),
      selection: this.verseSelection.count()
        ? {
            title: this.verseSelection.title(),
            label: this.verseSelection.label(),
            colors: [...MARK_COLORS],
            color: this.verseSelection.unmarked()
              ? "none"
              : this.verseSelection.color(),
          }
        : null,
    })
  }

  private onNativeAction(action: NativeChromeAction): void {
    if (this.readingStyle.onNativeAction(action.id)) {
      this.syncNativeChrome()
      return
    }
    switch (action.id) {
      case "passage":
        this.pickerHint.markUsed()
        this.nativeChrome.showPicker(
          buildPassagePicker(this.bookService.getBooks(), this.bookmarks, {
            bookId: this.book().id,
            chapter: this.chapterNumber(),
          }),
        )
        break
      case "goto":
        this.selectPassage.emit({
          bookId: action.bookId,
          chapter: action.chapter,
        })
        break
      case "previous":
        this.previous.emit()
        break
      case "next":
        this.next.emit()
        break
      case "search":
        void this.router.navigate(["/search"])
        break
      case "theme-system":
      case "theme-light":
      case "theme-dark":
        this.themeService.setTheme(
          action.id.slice("theme-".length) as ThemeMode,
        )
        this.syncNativeChrome()
        break
      case "view-mode":
        this.toggleViewMode.emit()
        break
      case "text-align":
        this.textAlign.toggle()
        this.syncNativeChrome()
        break
      case "font-decrease":
        this.decreaseFontSizeEvent.emit(action.step)
        break
      case "font-increase":
        this.increaseFontSizeEvent.emit(action.step)
        break
      case "font-reset":
        this.resetFontSizeEvent.emit()
        break
      case "bookmarks":
        this.openBookmarkSelector()
        break
      case "listen":
        this.listen.emit()
        break
      case "auto-scroll":
        this.toggleAutoScrollControls.emit()
        break
      case "share":
        void this.sharePassage()
        break
      case "selection-note":
        this.notes.openForSelection()
        break
      case "my-notes":
        this.openMyNotes()
        break
      case "selection-copy":
        void this.verseSelection.copy()
        break
      case "selection-share":
        void this.verseSelection.share()
        break
      case "selection-done":
        this.verseSelection.cancel()
        break
      case "selection-mark":
        void this.verseSelection.mark(
          MARK_COLORS.find((c) => c.id === action.color)?.id ?? null,
        )
        break
      case "report":
        this.openReportProblem()
        break
      case "about":
        this.openAbout()
        break
      case "plan":
        void this.router.navigate(["/mais365"])
        break
      case "help":
        this.onboardingService.open("menu")
        break
      case "privacy":
        window.open(PRIVACY_POLICY_URL, "_blank", "noopener")
        break
    }
  }

  private startLabelCycle(): void {
    this.stopLabelCycle()
    this.bookLabelMode = "title"
    // Browser-only: there is no window while prerendering the home page.
    if (!isPlatformBrowser(this.platformId)) return
    this.labelInterval = window.setInterval(() => {
      // Fade out, swap the text while it is invisible, then fade back in.
      this.labelFading = true
      this.cdr.detectChanges()

      this.labelSwapTimeout = window.setTimeout(() => {
        this.bookLabelMode = this.bookLabelMode === "title" ? "prompt" : "title"
        this.labelFading = false
        this.labelSwapTimeout = undefined
        this.cdr.detectChanges()
      }, LABEL_FADE_MS)
    }, LABEL_HOLD_MS)
  }

  private stopLabelCycle(): void {
    if (this.labelInterval) {
      clearInterval(this.labelInterval)
      this.labelInterval = undefined
    }
    if (this.labelSwapTimeout) {
      clearTimeout(this.labelSwapTimeout)
      this.labelSwapTimeout = undefined
    }
    this.bookLabelMode = "title"
    this.labelFading = false
  }
}
