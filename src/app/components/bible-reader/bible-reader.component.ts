import { LiveAnnouncer } from "@angular/cdk/a11y"
import { CommonModule, isPlatformBrowser, Location } from "@angular/common"
import {
  afterNextRender,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  ElementRef,
  HostListener,
  Injector,
  inject,
  type OnDestroy,
  type OnInit,
  PendingTasks,
  PLATFORM_ID,
  type Type,
  ViewChild,
} from "@angular/core"
import { toObservable } from "@angular/core/rxjs-interop"
import {
  MatBottomSheet,
  MatBottomSheetModule,
} from "@angular/material/bottom-sheet"
import { MatButtonModule } from "@angular/material/button"
import { MatDialog } from "@angular/material/dialog"
import { MatIconModule } from "@angular/material/icon"
import {
  type MatDrawer,
  type MatDrawerContainer,
  MatDrawerContent,
  MatSidenavModule,
} from "@angular/material/sidenav"
import {
  ActivatedRoute,
  NavigationEnd,
  NavigationStart,
  Router,
  RouterLink,
} from "@angular/router"
import { Capacitor } from "@capacitor/core"
import { combineLatest, of, Subject, Subscription } from "rxjs"
import { filter, first, switchMap, take, takeUntil } from "rxjs/operators"
import { nextCanonBook, PASTORAL_INDEX_BOOK } from "../../bible-canon"
import { CopyReferenceDirective } from "../../directives/copy-reference.directive"
import {
  PagedNavigationDirective,
  PageState,
} from "../../directives/paged-navigation/paged-navigation.directive"
import {
  type TextSize,
  UnifiedGesturesDirective,
} from "../../directives/unified-gesture.directive"
import {
  indexBookmarkId,
  indexBookmarkLabel,
} from "../../pastoral-index-bookmarks"
import { AnalyticsService } from "../../services/analytics.service"
import { AutoScrollService } from "../../services/auto-scroll.service"
import { BackButtonService } from "../../services/back-button.service"
import { BibleApiService } from "../../services/bible-api.service"
import { BibleReaderAnimationService } from "../../services/bible-reader-animation.service"
import { BookService } from "../../services/book.service"
import { REVERT_STATE } from "../../services/depth-location-strategy"
import { HapticsService } from "../../services/haptics.service"
import {
  type HighlightColor,
  HighlightService,
} from "../../services/highlight.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import { NativeFootnotesService } from "../../services/native-footnotes.service"
import { NetworkService } from "../../services/network.service"
import { OfflineDataService } from "../../services/offline-data.service"
import { PastoralIndexState } from "../../services/pastoral-index-state.service"
import { PreferencesService } from "../../services/preferences.service"
import {
  ReadingTrailService,
  type TrailEntry,
} from "../../services/reading-trail.service"
import { SeoService } from "../../services/seo.service"
import { StudyModeService } from "../../services/study-mode.service"
import { CHAPTER_STEP, ToastService } from "../../services/toast.service"
import { introductionTitle, passageLabel } from "../../utils/passage-label"
import {
  isAddition,
  parseVerseRef,
  printedNumber,
  resolveVerseEndKey,
  resolveVerseKey,
  type VerseRef,
  verseRefValue,
} from "../../utils/verse-ref"
import { AboutComponent } from "../about/about.component"
import { AutoScrollControlsComponent } from "../auto-scroll-controls/auto-scroll-controls.component"
import { BookIntroComponent } from "../book-intro/book-intro.component"
import { BookSelectorComponent } from "../book-selector/book-selector.component"
import { ChapterSelectorComponent } from "../chapter-selector/chapter-selector.component"
import { FootnotesBottomSheetComponent } from "../footnotes-bottom-sheet/footnotes-bottom-sheet.component"
import { HeaderComponent } from "../header/header.component"
import { SelectionActionsComponent } from "../selection-actions/selection-actions.component"
import {
  type PanelTab,
  type ParallelRequest,
  StudyPanelComponent,
} from "../study-panel/study-panel.component"
import { studyShortcutFor } from "../study-shortcuts/study-shortcuts"
import { StudyShortcutsComponent } from "../study-shortcuts/study-shortcuts.component"
import { StudySidebarComponent } from "../study-sidebar/study-sidebar.component"
import { StudyTrailComponent } from "../study-trail/study-trail.component"
import { VerseComponent } from "../verse/verse.component"
import { StudyColumns } from "./study-columns"

/** Breathing room above the cited verses when a parallel opens on them. */
const PARALLEL_TOP_MARGIN = 12

/** How long «A tentar…» shows at least: offline, a retry fails at once, unseen. */
export const RETRY_FEEDBACK_MS = 1000

/** The key of no verse, for a link to one the chapter lacks. */
const NO_VERSE = -1

@Component({
  selector: "bible-reader",
  templateUrl: "./bible-reader.component.html",
  // Two stylesheets because the component draws two layouts: the reading one
  // every screen gets, and study mode's three columns. They share no rules,
  // and kept in one file they were a single sheet the build's per-stylesheet
  // budget could no longer hold.
  styleUrls: ["./bible-reader.component.css", "./bible-reader.study.css"],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  imports: [
    CommonModule,
    VerseComponent,
    HeaderComponent,
    BookSelectorComponent,
    MatSidenavModule,
    MatBottomSheetModule,
    AboutComponent,
    ChapterSelectorComponent,
    MatIconModule,
    MatButtonModule,
    UnifiedGesturesDirective,
    PagedNavigationDirective,
    CopyReferenceDirective,
    AutoScrollControlsComponent,
    BookIntroComponent,
    RouterLink,
    StudySidebarComponent,
    StudyPanelComponent,
    StudyTrailComponent,
    SelectionActionsComponent,
  ],
})
export class BibleReaderComponent implements OnInit, OnDestroy {
  private autoScrollService = inject(AutoScrollService)
  private apiService = inject(BibleApiService)
  private bookService = inject(BookService)
  private preferencesService = inject(PreferencesService)
  private cdr = inject(ChangeDetectorRef)
  private router = inject(Router)
  private location = inject(Location)
  private route = inject(ActivatedRoute)
  private animationService = inject(BibleReaderAnimationService)
  private analyticsService = inject(AnalyticsService)
  private networkService = inject(NetworkService)
  private offlineData = inject(OfflineDataService)
  private seoService = inject(SeoService)
  private studyModeService = inject(StudyModeService)
  private readingTrail = inject(ReadingTrailService)
  private highlightService = inject(HighlightService)
  private indexState = inject(PastoralIndexState)

  /**
   * The Índice Bíblico-Pastoral's page, on the web, where the reader hosts it
   * as it does the About page: resolved by its route, so it stays in its own
   * chunk and still renders while prerendering.
   */
  readonly indexPage: Type<unknown> | undefined =
    this.route.snapshot.data["indexPage"]

  /** The index as the header names it: the theme open, for its ribbon and share. */
  readonly indexBook = computed<Book>(() => ({
    ...PASTORAL_INDEX_BOOK,
    id: indexBookmarkId(this.indexState.slug()),
  }))

  readonly indexShareText = computed(() => {
    const { id } = this.indexBook()
    return id === PASTORAL_INDEX_BOOK.id
      ? "Ler o Índice Bíblico-Pastoral."
      : `Ler ${indexBookmarkLabel(id)} no Índice Bíblico-Pastoral.`
  })

  /** A page of the app's own (About, the index), not a book's chapter. */
  get isPage(): boolean {
    return this.book?.id === "about" || !!this.indexPage
  }

  private destroy$ = new Subject<void>()
  /** Whether the route's observables spoke during the navigation in flight. */
  private routeEmitted = false
  private chapterSubscription?: Subscription
  private injector = inject(Injector)
  private platformId = inject(PLATFORM_ID)
  private host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement
  private pendingTasks = inject(PendingTasks)
  /** Set while the prerendered chapter on screen waits for its data. */
  private endPrerenderHold?: () => void
  private haptics = inject(HapticsService)
  private nativeChrome = inject(NativeChromeService)
  /**
   * The Android app's chapter cards, for what its corner arrows don't reach:
   * the introduction, above chapter 1, and the next book, after a book's last
   * chapter. The next chapter is the › arrow's alone.
   */
  readonly chapterCards = this.nativeChrome.android

  /** In scrolling mode, once the chapter is in: pages turn into the next one. */
  get showChapterCards(): boolean {
    return (
      this.chapterCards &&
      !!this.chapter &&
      this.effectiveViewMode === "scrolling"
    )
  }
  private toast = inject(ToastService)
  private bottomSheet = inject(MatBottomSheet)
  private nativeFootnotes = inject(NativeFootnotesService)
  protected readonly backButton = inject(BackButtonService)
  /** The verses a link asked to open the notes of, until the chapter is here. */
  private linkedNotes: string | null = null
  private dismissLinkedNotes?: () => void
  private stopTrackingScroll?: () => void
  private unregisterBackCloser = this.backButton.register(
    () => {
      if (!this.bookDrawer?.opened) return false
      this.bookDrawer.close()
      return true
    },
    () => !!this.bookDrawer?.opened,
  )

  @ViewChild("bookDrawer")
  bookDrawer!: MatDrawer

  @ViewChild("container")
  container!: MatDrawerContainer

  private drawerContentRef?: ElementRef<HTMLElement>

  /** The text's scroller, which also hides the iOS bars as it scrolls. */
  @ViewChild(MatDrawerContent, { read: ElementRef })
  set drawerContent(content: ElementRef<HTMLElement> | undefined) {
    if (content?.nativeElement === this.drawerContentRef?.nativeElement) return
    this.drawerContentRef = content
    this.stopTrackingScroll?.()
    this.stopTrackingScroll = content
      ? this.nativeChrome.trackScroll(content.nativeElement)
      : undefined
  }
  get drawerContent(): ElementRef<HTMLElement> {
    return this.drawerContentRef as ElementRef<HTMLElement>
  }

  @ViewChild(UnifiedGesturesDirective) gestures!: UnifiedGesturesDirective
  @ViewChild(PagedNavigationDirective) pagedNav?: PagedNavigationDirective

  @ViewChild("bookDrawerCloseButton") bookDrawerCloseButton!: ElementRef
  @ViewChild("chapterDrawerCloseButton") chapterDrawerCloseButton!: ElementRef
  @ViewChild("bookContainer") bookContainer!: ElementRef

  @ViewChild("bookBlock") bookBlock!: ElementRef

  /** Study mode's scrolling column, in place of the drawer content. */
  @ViewChild("studyScroll") studyScroll?: ElementRef<HTMLElement>
  @ViewChild(StudyPanelComponent) studyPanel?: StudyPanelComponent

  /** Said once a session that study mode needs a wider window: see ngOnInit. */
  private toldAboutNarrowWindow = false

  /** The column a cross reference is read in, beside the chapter. */
  @ViewChild("parallelScroll") parallelScroll?: ElementRef<HTMLElement>

  /** The pane itself, where the focus goes when a passage is opened beside the chapter. */
  @ViewChild("parallelPane") parallelPane?: ElementRef<HTMLElement>

  /**
   * What had the focus when a passage was opened beside the chapter — the
   * button that asked — so closing it can give the focus back. Without that
   * the focus fell to the top of the page both ways, and a keyboard or
   * screen-reader user started again from the beginning each time.
   */
  private parallelOpener: HTMLElement | null = null

  /** Carries the widths the reader has dragged the columns to. */
  @ViewChild("textContainer") textContainer?: ElementRef<HTMLElement>

  /** The reading column, which the split divider divides. */
  @ViewChild("studyColumn") studyColumn?: ElementRef<HTMLElement>

  /**
   * The cross reference open beside the chapter, if any. Its chapter arrives
   * after the passage is named, so the column can say it is loading.
   */
  parallel: (ParallelRequest & { chapter?: Chapter; failed?: boolean }) | null =
    null
  private parallelSubscription?: Subscription
  /**
   * Set while the panel is folded to make room for a parallel rather than by
   * the reader. Folded on loan: it is not written to their preferences, and it
   * is given back when the parallel closes.
   */
  private panelFoldedForParallel = false

  /** The columns' draggable widths: see StudyColumns. */
  readonly columns = new StudyColumns({
    container: () => this.textContainer?.nativeElement,
    column: () => this.studyColumn?.nativeElement,
    folded: () => ({
      rail: this.studySidebarCollapsed,
      panel: this.studyPanelCollapsed,
    }),
    save: (widths) => this.preferencesService.setStudyColumnWidths(widths),
    repaint: () => this.cdr.detectChanges(),
  })

  book!: Book
  books: Book[] = []
  /** The book list could not be loaded and nothing is cached. */
  booksUnavailable = false
  /** Whether to say the books are loading while there's nothing to show. */
  showLoading = false
  /** The loading is the Bible's first download, not a read of the copy kept. */
  firstDownload = false
  retryingBooks = false
  /** The first chapter opened could not be loaded: there is none to stay on. */
  chapterUnavailable = false
  retryingChapter = false
  /** Loads that chapter again, as it was asked for. */
  private retryChapterLoad?: () => void
  /** Until when a retry shows as under way, though it already failed. */
  private retryFeedbackUntil = 0
  private retryFeedbackTimer?: ReturnType<typeof setTimeout>
  chapterNumber = 1
  chapter?: Chapter

  bookParam: string | null = null
  chapterParam: string | null = null
  showBooks = true
  private autoScrollControlsPreference = false

  /**
   * Derived rather than tracked: the controls belong on screen when the
   * reader has asked for them and the text actually scrolls. Keeping it as a
   * field meant setting it wherever either of those could change — and study
   * mode added two more such places, since it scrolls even when the stored
   * view mode says paged, and pages when a side column is folded away.
   */
  get showAutoScrollControls(): boolean {
    return (
      this.autoScrollControlsPreference &&
      this.effectiveViewMode === "scrolling"
    )
  }
  viewMode: "scrolling" | "paged" = "scrolling"

  isNavigatingForwards = false
  isNavigatingBackwards = false
  previousChapterLink: (string | number)[] = []
  nextChapterLink: (string | number)[] = []
  introLink: (string | number)[] = []
  /** The chapter last asked for, which an async load must still match. */
  private pendingChapter?: Chapter["number"]
  /** Counts chapter requests, so only the latest one's outcome lands. */
  private chapterRequest = 0
  /** The verse a link led to in this chapter: the one being read while it shows. */
  private linkedVerse?: Verse["number"]
  /** What is on screen, for a failed load to go back to. */
  private shown?: { book: Book; chapter: Chapter["number"] }
  isFirstPage = true
  isLastPage = false

  /** The reader asked for study mode and the window is wide enough for it. */
  studyMode = false
  /** The window is wide enough, whether or not the reader wants it. */
  studyModeAvailable = false
  /** The verse the study panel is showing, and which tab asked for it. */
  selection: VerseSelection | null = null
  /** Verses of this chapter whose poetry is quoted from somewhere else. */
  private quotationVerses = new Set<Verse["number"]>()
  private parallelQuotationVerses = new Set<Verse["number"]>()
  private parallelHighlights = new Map<Verse["number"], HighlightColor>()
  private parallelHighlightSubscription?: Subscription
  /** The book of the passage open beside the chapter, for marks and citing. */
  parallelBook?: Book
  /** Where the reader has been this session, most recent last. */
  trail: TrailEntry[] = []
  /** The reader's marks in this chapter, by verse number. */
  private chapterHighlights = new Map<Verse["number"], HighlightColor>()
  private highlightSubscription?: Subscription
  /** The verse at the top of the reading column, as the reader scrolls. */
  visibleVerse?: Verse["number"]
  private visibleVerseFrame?: number
  /** Study mode's side columns, each folded away or not. Remembered. */
  studySidebarCollapsed = false
  studyPanelCollapsed = false

  get effectiveViewMode(): "scrolling" | "paged" {
    // Study mode always scrolls, whatever the reading layout's own preference
    // says. Its apparatus is tied to where the reader is in the text — the
    // panel follows the scroll position, and auto-scroll runs down it — and
    // paging severs both: a paged column does not scroll, so the panel would
    // stop following in the very mode that shows the most text. Folding a
    // side column widens the measure instead.
    if (this.studyModeActive) return "scrolling"
    return this.isPage ? "scrolling" : this.viewMode
  }

  /**
   * Whether the three-column layout is actually on screen. The About page is
   * the app's own copy rather than scripture, so it has no verses to select,
   * no references to show, and stays in the plain reader.
   */
  /**
   * The book the loaded chapter belongs to. `book` runs ahead of `chapter`:
   * it is set the moment the route changes, and the chapter only when it has
   * arrived — never, if it cannot be had. The study panel and the selection
   * bar work on the chapter and its selected verse, and with the new book
   * over the old chapter they saved a note, a mark or a citation of verse
   * 5,3 under whichever book was being opened.
   */
  get chapterBook(): Book {
    const owner = this.chapter?.bookId
    if (!owner || owner === this.book.id) return this.book
    return this.bookService.findBookById(owner) ?? this.book
  }

  get studyModeActive(): boolean {
    return this.studyMode && !this.isPage
  }

  /** A chapter has been asked for and the one on screen is not it yet. */
  private get isLoadingAnotherChapter(): boolean {
    return (
      !!this.shown &&
      (this.shown.chapter !== this.pendingChapter ||
        this.shown.book.id !== this.book?.id)
    )
  }

  /** The element study mode scrolls, standing in for the drawer content. */
  private get scrollHost(): HTMLElement | undefined {
    return this.studyModeActive
      ? this.studyScroll?.nativeElement
      : this.drawerContent?.nativeElement
  }

  /** Whether this book has an introduction to read, loaded or not yet fetched. */
  get hasIntro(): boolean {
    return (
      !!this.book?.introduction?.length || !!BookService.introSlugFor(this.book)
    )
  }

  get isIntroChapter(): boolean {
    return this.chapterNumber === 0 && this.hasIntro
  }

  // Memoized: a fresh array per change detection makes Angular recreate the
  // intro row mid-click, swallowing taps on it.
  private chaptersWithIntroCache: {
    book?: Book
    chapters?: Chapter[]
    introduction?: IntroElement[]
    list: Chapter[]
  } = { list: [] }

  get chaptersWithIntro(): Chapter[] {
    const cache = this.chaptersWithIntroCache
    // A Book filled in place keeps its identity, so compare its fields too.
    if (
      cache.book !== this.book ||
      cache.chapters !== this.book?.chapters ||
      cache.introduction !== this.book?.introduction
    ) {
      const chapters = this.book?.chapters || []
      this.chaptersWithIntroCache = {
        book: this.book,
        chapters: this.book?.chapters,
        introduction: this.book?.introduction,
        list: this.hasIntro
          ? [
              { bookId: this.book.id, number: 0, title: "Introdução" },
              ...chapters,
            ]
          : chapters,
      }
    }
    return this.chaptersWithIntroCache.list
  }

  onPageStateChange(state: PageState): void {
    if (
      this.isFirstPage !== state.isFirstPage ||
      this.isLastPage !== state.isLastPage
    ) {
      this.isFirstPage = state.isFirstPage
      this.isLastPage = state.isLastPage
      this.cdr.markForCheck()
    }
  }

  private readonly dialog = inject(MatDialog)
  private readonly announcer = inject(LiveAnnouncer)

  ngOnInit(): void {
    // Hydration deletes the server DOM it hasn't claimed once the app is stable,
    // and waiting on IndexedDB doesn't count as work: the text would blank out.
    const prerendered = !!this.host.querySelector(".chapterBlock")
    if (prerendered) {
      this.endPrerenderHold = this.pendingTasks.add()
    }
    // Otherwise the page is blank until the books load, which on a first
    // launch downloads the Bible.
    this.showLoading = isPlatformBrowser(this.platformId) && !prerendered
    this.firstDownload =
      this.showLoading && !this.offlineData.isBibleDownloaded()

    const storedSpeed = this.preferencesService.getAutoScrollSpeed()
    if (storedSpeed) {
      this.autoScrollService.setAutoScrollLinesPerSecond(storedSpeed)
    }

    this.viewMode = this.preferencesService.getViewMode()

    this.readingTrail.entries$
      .pipe(takeUntil(this.destroy$))
      .subscribe((entries) => {
        this.trail = entries
        this.cdr.markForCheck()
      })

    this.studyModeService.available$
      .pipe(takeUntil(this.destroy$))
      .subscribe((available) => {
        this.studyModeAvailable = available
        this.cdr.markForCheck()
      })
    this.studyModeService.active$
      .pipe(takeUntil(this.destroy$))
      .subscribe((active) => {
        // The two layouts scroll different elements, and switching destroys
        // one and builds the other: left at that, turning study mode on — or
        // dragging the window across its minimum width — dropped the reader
        // at the top of the chapter they were halfway down.
        // The paged layout does not scroll the drawer: its pages sit side by
        // side inside the container, which is what shows one of them.
        const reading =
          active !== this.studyMode && this.bookBlock
            ? BibleReaderComponent.firstVisibleVerseIn(
                this.effectiveViewMode === "paged"
                  ? this.bookContainer?.nativeElement
                  : this.scrollHost,
              )
            : undefined
        const wasActive = this.studyMode
        this.studyMode = active
        // The window narrowed (or was zoomed) past what study mode fits in,
        // and the layout fell back to one column without a word: say so, once,
        // so a reader who chose it knows why it went and that it will be back.
        if (
          wasActive &&
          !active &&
          this.studyModeService.isEnabled &&
          !this.studyModeService.isAvailable &&
          !this.toldAboutNarrowWindow
        ) {
          this.toldAboutNarrowWindow = true
          this.toast.show(
            "O modo de estudo precisa de uma janela mais larga. Volta quando ela o permitir.",
            { action: "OK" },
          )
        }
        // A selection means nothing outside the panel showing it.
        if (!active) this.selection = null
        this.cdr.markForCheck()
        if (reading === undefined) return
        this.cdr.detectChanges()
        this.restoreReadingPosition(reading)
      })

    this.studySidebarCollapsed =
      this.preferencesService.getStudySidebarCollapsed()
    this.studyPanelCollapsed = this.preferencesService.getStudyPanelCollapsed()
    this.columns.widths = this.preferencesService.getStudyColumnWidths()

    this.autoScrollControlsPreference =
      this.preferencesService.getAutoScrollControlsVisible()
    this.bookService.books$
      .pipe(takeUntil(this.destroy$))
      .subscribe((books) => {
        this.books = books
        this.cdr.markForCheck()
      })

    // Its page needs neither the books nor a route to read: it is all here.
    if (this.indexPage) {
      this.book = PASTORAL_INDEX_BOOK
      this.getChapter(1)
      return
    }

    this.bookService.booksUnavailable$
      .pipe(takeUntil(this.destroy$))
      .subscribe((unavailable) => {
        this.booksUnavailable = unavailable
        if (unavailable) {
          this.releasePrerender()
          // Nothing to read, e.g. a first launch offline: the About page is
          // in the app, and keeps the header and its menu in reach.
          if (!this.book) {
            this.book = this.bookService.getAboutBook()
            this.getChapter(1)
          }
        }
        this.cdr.markForCheck()
      })

    // First book list only: loading an introduction body pushes a new list
    // mid-navigation, and re-running this would load the chapter twice.
    this.bookService.books$
      .pipe(
        take(1),
        // A cold app link waits in chapterExists for this same book list: let
        // it settle (it may replace this reader, or reuse it) before reading
        // the route, or the redirect below replaces the link with the saved
        // passage. Not while prerendering, where nothing would hold the page.
        switchMap(() =>
          isPlatformBrowser(this.platformId) && this.router.currentNavigation()
            ? toObservable(this.router.currentNavigation, {
                injector: this.injector,
              }).pipe(first((navigation) => !navigation))
            : of(null),
        ),
        switchMap(() => {
          this.bookParam =
            this.router.routerState.snapshot.root.firstChild?.params[
              "book"
            ]?.toLowerCase()
          this.chapterParam =
            this.router.routerState.snapshot.root.firstChild?.params["chapter"]

          const queryParams =
            this.router.routerState.snapshot.root.firstChild?.queryParams || {}

          const storedBook =
            this.bookParam || this.preferencesService.getLastBookId() || "about"
          const storedChapter =
            this.chapterParam ||
            this.preferencesService.getLastChapterNumber()?.toString() ||
            "1"

          if (storedBook && storedChapter) {
            this.chapterNumber =
              this.bookService.parseChapterUrlSegment(storedChapter)
            // The navigate below rewrites "/joao/3" or "/sal/23" to the
            // book's own address.
            this.book = this.bookService.findUrlBook(
              storedBook,
              this.chapterNumber,
            )
            // Nothing of the About page shown while the books couldn't load
            // stays under this book: its text, or arrows leading back to it.
            this.chapter = undefined
            this.rebuildChapterLinks()

            const parsedVerseStart = parseVerseRef(queryParams["verseStart"])
            const parsedVerseEnd = parseVerseRef(queryParams["verseEnd"])

            // Browser-only: while prerendering, this navigation would make
            // Angular emit a "Redirecting" stub instead of the page content.
            if (isPlatformBrowser(this.platformId)) {
              this.router.navigate(
                [
                  this.bookService.getUrlAbrv(this.book),
                  this.bookService.getChapterUrlSegment(this.chapterNumber),
                ],
                {
                  queryParams: Object.keys(queryParams).length
                    ? queryParams
                    : {},
                  replaceUrl: true,
                },
              )
            }
            this.linkedNotes = queryParams["notes"] ?? null
            this.getChapter(
              this.chapterNumber,
              parsedVerseStart,
              parsedVerseEnd,
            )
          }

          return combineLatest([this.route.paramMap, this.route.queryParamMap])
        }),
        takeUntil(this.destroy$),
      )
      .subscribe(([params, queryParams]) => {
        this.routeEmitted = true
        const bookParam = params.get("book") || "about"
        const chapterParam = this.bookService.parseChapterUrlSegment(
          params.get("chapter"),
        )
        const verseStartParam = parseVerseRef(queryParams.get("verseStart"))
        const verseEndParam = parseVerseRef(queryParams.get("verseEnd"))

        const highlight =
          queryParams.get("highlight") === null
            ? true
            : queryParams.get("highlight") === "true"

        this.linkedNotes = queryParams.get("notes")

        const tempBook = this.bookService.findUrlBook(bookParam, chapterParam)

        // A step on its way goes with a route to another chapter than its own
        // (Back, a ribbon, a link, a pick), its direction and links with it.
        // Not with the chapter shown while nothing else loads: leaving
        // /gn/3?verseStart=5, the new query comes first, paired with the old
        // chapter. Flags no tap set go with a load not theirs.
        const stepHere = this.slideTo
          ? chapterParam === this.slideTo.chapter &&
            tempBook.id === this.slideTo.bookId
          : this.pendingChapter === this.chapterNumber
        const shownHere =
          chapterParam === this.chapterNumber &&
          tempBook.id === this.book.id &&
          this.pendingChapter === this.chapterNumber
        if (this.changingChapter && !stepHere && !shownHere) {
          this.clearChapterSlide()
        }

        if (
          this.book.id === tempBook.id &&
          this.chapterNumber === chapterParam &&
          this.pendingChapter === chapterParam
        ) {
          if (verseStartParam !== undefined) {
            // A reference within the chapter — the panel's "v.12" — moves
            // the reader, so the panel has to move with them as it does
            // when the link leads to another chapter.
            this.selectVerseNumber(
              this.scrollToVerse(verseStartParam, verseEndParam, highlight),
            )
          }
          this.openLinkedNotes()
          return
        }

        this.book = tempBook
        this.getChapter(chapterParam, verseStartParam, verseEndParam, highlight)
        this.bookDrawer?.close()
      })

    this.router.events
      .pipe(
        filter(
          (event): event is NavigationStart | NavigationEnd =>
            event instanceof NavigationStart || event instanceof NavigationEnd,
        ),
        takeUntil(this.destroy$),
      )
      .subscribe((event) => {
        // Each navigation is its own: the route spoke at startup, after the
        // navigation that opened the page had ended, and nothing since has
        // cleared it, so the first link after would have counted as spoken for.
        if (event instanceof NavigationStart) this.routeEmitted = false
        else this.followLinkToVerse(event.urlAfterRedirects)
      })
  }

  /**
   * A link to a verse of this chapter that the route's observables never
   * announced, because the address it names is the one the router last knew.
   *
   * Study mode moves the address without telling the router (see
   * writeSelectionToUrl), so a link to where the reader began — "v.12" in the
   * panel, a note's link, an entry of the trail — is, to the router, no change
   * at all: it runs, puts the address back, and says nothing, leaving the text
   * and the panel on the verse the reader had moved to.
   */
  private followLinkToVerse(url: string): void {
    const announced = this.routeEmitted
    this.routeEmitted = false
    // No book yet: a navigation already under way when the reader opened is
    // still being waited out before the route is first read, and this one
    // ending is not a link to a verse of a chapter that is not open.
    if (announced || !isPlatformBrowser(this.platformId) || !this.book) return

    const target = new URL(url, "http://x")
    const [bookSegment, chapterSegment] = target.pathname
      .split("/")
      .filter(Boolean)
    // A printed number ("A1" for an addition's), as every link names a verse.
    const verse = parseVerseRef(target.searchParams.get("verseStart"))
    if (
      !bookSegment ||
      !chapterSegment ||
      !verse ||
      this.bookService.findBook(decodeURIComponent(bookSegment)).id !==
        this.book.id ||
      this.bookService.parseChapterUrlSegment(chapterSegment) !==
        this.chapterNumber ||
      this.selection?.verse.number ===
        resolveVerseKey(this.chapter?.verses ?? [], verse)
    ) {
      return
    }
    const highlight = target.searchParams.get("highlight")
    this.selectVerseNumber(
      this.scrollToVerse(
        verse,
        parseVerseRef(target.searchParams.get("verseEnd")),
        highlight === null ? true : highlight === "true",
      ),
    )
  }

  ngOnDestroy(): void {
    this.dismissLinkedNotes?.()
    this.releasePrerender()
    this.unregisterBackCloser()
    clearTimeout(this.retryFeedbackTimer)
    this.destroy$.next()
    this.destroy$.complete()
    if (this.visibleVerseFrame !== undefined) {
      cancelAnimationFrame(this.visibleVerseFrame)
    }
    this.chapterSubscription?.unsubscribe()
    this.parallelSubscription?.unsubscribe()
    this.animationService.cancelPendingRealign()
    this.stopTrackingScroll?.()
    // AutoScrollService handles its own cleanup now if we stop it, or the component stopping it
  }

  private releasePrerender(): void {
    this.endPrerenderHold?.()
    this.endPrerenderHold = undefined
  }

  /** The one place chapter URLs are built, for anchors and navigation alike. */
  private chapterCommands(
    chapter: Chapter["number"],
    absolute = false,
  ): (string | number)[] {
    const commands = [
      this.bookService.getUrlAbrv(this.book),
      this.bookService.getChapterUrlSegment(this.clampChapter(chapter)),
    ]
    return absolute ? ["/", ...commands] : commands
  }

  /** Keeps a target chapter inside the book, so no link can point at /-1. */
  private clampChapter(chapter: Chapter["number"]): Chapter["number"] {
    const highest = this.book?.chapterCount ?? this.minChapter
    return Math.min(Math.max(chapter, this.minChapter), highest)
  }

  // Side effects for the prev/next anchors; RouterLink does the navigation.
  // Skips the clicks RouterLink leaves to the browser: this tab never navigates
  // then, so it would never clear the direction flag.
  // `target`: a card's own chapter (the introduction), not the next step's.
  prepareChapterNavigation(
    forwards: boolean,
    event?: MouseEvent,
    target = forwards ? this.stepFrom + 1 : this.stepFrom - 1,
  ): void {
    if (event && !this.isPlainLeftClick(event)) return

    // The anchors bypass goToNextChapter/goToPreviousChapter's bounds check.
    if (target !== this.clampChapter(target)) return

    this.autoScrollService.stop()
    this.isNavigatingForwards = forwards
    this.isNavigatingBackwards = !forwards
    this.slideTo = { bookId: this.book.id, chapter: target }
    // A tap during the slide goes on from there.
    this.rebuildChapterLinks()
  }

  /** Where a step goes on from: the chapter on its way, else the one shown. */
  private get stepFrom(): Chapter["number"] {
    return this.changingChapter && this.slideTo?.bookId === this.book?.id
      ? this.slideTo.chapter
      : this.chapterNumber
  }

  private isPlainLeftClick(event: MouseEvent): boolean {
    return (
      event.button === 0 &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey &&
      !event.metaKey
    )
  }

  /** Fields, not getters: RouterLink diffs its input by reference. */
  private rebuildChapterLinks(): void {
    this.previousChapterLink = this.chapterCommands(this.stepFrom - 1, true)
    this.nextChapterLink = this.chapterCommands(this.stepFrom + 1, true)
    // The introduction card names the introduction: no step moves it.
    this.introLink = this.chapterCommands(0, true)
    const nextId =
      this.book && this.chapterNumber >= this.book.chapterCount
        ? nextCanonBook(this.book.id)
        : undefined
    this.nextBook = nextId ? this.bookService.findBookById(nextId) : undefined
    this.nextBookLink = this.nextBook
      ? [
          "/",
          this.bookService.getUrlAbrv(this.nextBook),
          this.bookService.getChapterUrlSegment(1),
        ]
      : []
  }

  /**
   * At a book's last chapter, the next book in the edition's order (Malaquias
   * leads to Mateus); none after Apocalipse. Its chapter 1, as a link.
   */
  nextBook?: Book
  nextBookLink: (string | number)[] = []

  /** Following the "Livro seguinte" card: reading hands-free stops there. */
  prepareBookNavigation(event: MouseEvent): void {
    if (!this.isPlainLeftClick(event)) return
    this.autoScrollService.stop()
  }

  onSwipeLeft(): void {
    if (this.bookDrawer?.opened) return
    this.stepForward()
  }

  onSwipeRight(): void {
    if (this.bookDrawer?.opened) return
    this.stepBackward()
  }

  /** In paged mode the page follows the finger; chapters only turn on release. */
  onSwipeMove(dx: number): void {
    if (this.bookDrawer?.opened) return
    if (this.effectiveViewMode === "paged") this.pagedNav?.dragBy(dx)
  }

  onSwipeCancel(): void {
    this.pagedNav?.cancelDrag()
  }

  /** A page forward in paged mode, else the next chapter. */
  stepForward(): void {
    if (this.effectiveViewMode === "paged") {
      this.pagedNav?.nextPage()
    } else {
      this.goToNextChapter()
    }
  }

  stepBackward(): void {
    if (this.effectiveViewMode === "paged") {
      this.pagedNav?.prevPage()
    } else {
      this.goToPreviousChapter()
    }
  }

  /** Whether stepping back goes anywhere: the previous page, else chapter. */
  get canGoPrevious(): boolean {
    if (this.isPage || !this.chapter) return false
    return (
      this.chapter.number > this.minChapter ||
      (this.effectiveViewMode === "paged" && !this.isFirstPage)
    )
  }

  /** A chapter card's passage: "Êxodo 1", "Salmo 23 (22)", or the introduction. */
  chapterCardLabel(chapter: number, book: Book = this.book): string {
    return chapter === 0 ? "Introdução" : passageLabel(book, chapter)
  }

  /**
   * Chapter 1 of a book with an introduction: the card above the text leads
   * to it, which only the picker otherwise shows. Elsewhere ‹ is at hand at a
   * chapter's top, where the bars always show.
   */
  get introCard(): boolean {
    return !this.isPage && this.chapterNumber === 1 && this.hasIntro
  }

  /** The introduction card's title: "Introdução ao Livro do Génesis". */
  get introCardTitle(): string {
    return introductionTitle(this.book)
  }

  get canGoNext(): boolean {
    if (this.isPage || !this.chapter) return false
    return (
      this.chapter.number < this.book.chapterCount ||
      (this.effectiveViewMode === "paged" && !this.isLastPage)
    )
  }

  /**
   * A chapter is already on its way (slideTo): chapterNumber changes only
   * once it has loaded, so a second step goes on from slideTo instead.
   */
  private get changingChapter(): boolean {
    return this.isNavigatingForwards || this.isNavigatingBackwards
  }

  /** The chapter the slide under way heads for, and its book. */
  private slideTo?: { bookId: Book["id"]; chapter: Chapter["number"] }
  /**
   * The slide-out under way or done, which a later step's load waits on too;
   * until a chapter is shown, or the load fails.
   */
  private slideOut?: Promise<void>

  goToNextChapter(): void {
    if (this.keyRepeating) return
    const target = this.stepFrom + 1
    if (this.book.chapterCount >= target) {
      this.haptics.light()
      this.prepareChapterNavigation(true)
      this.navigateToAdjacentChapter(target)
    }
  }

  private get minChapter(): number {
    return this.hasIntro ? 0 : 1
  }

  goToPreviousChapter(): void {
    if (this.keyRepeating) return
    const target = this.stepFrom - 1
    if (target >= this.minChapter) {
      this.haptics.light()
      this.prepareChapterNavigation(false)
      this.navigateToAdjacentChapter(target)
    }
  }

  async retryBooks(): Promise<void> {
    this.retryingBooks = true
    this.cdr.markForCheck()
    try {
      await Promise.all([
        this.bookService.retryBooks(),
        new Promise((resolve) => setTimeout(resolve, RETRY_FEEDBACK_MS)),
      ])
    } finally {
      this.retryingBooks = false
      this.cdr.markForCheck()
    }
  }

  /**
   * Whether stepping to the previous or next chapter (swipe, keys, or the
   * prev/next anchors) replaces the history entry. In the native apps it
   * does, so the back button leaves the reader instead of walking back
   * through every chapter read; on the web it adds one, as a page change does.
   */
  get replaceChapterHistory(): boolean {
    return Capacitor.isNativePlatform()
  }

  /** Marks the anchors' steps as reading on, which keeps "Voltar para …". */
  readonly chapterStep = CHAPTER_STEP

  private navigateToAdjacentChapter(chapter: Chapter["number"]): void {
    const commands = this.chapterCommands(chapter, true)
    const navigated = this.router.navigate(commands, {
      info: CHAPTER_STEP,
      ...(this.replaceChapterHistory && { replaceUrl: true }),
    })
    // No chapter will load to clear the slide: the next step mustn't wait on
    // it. Unless a later step superseded this navigation and owns the slide.
    const slide = this.slideTo
    const clear = () => {
      if (this.slideTo === slide) this.clearChapterSlide()
    }
    void navigated.then((ok) => {
      if (!ok) clear()
    }, clear)
  }

  private clearChapterSlide(): void {
    this.isNavigatingForwards = false
    this.isNavigatingBackwards = false
    this.slideTo = undefined
    // They were built past the chapter that was on its way.
    this.rebuildChapterLinks()
    this.cdr.markForCheck()
  }

  goToChapter(newChapterNumber: Chapter["number"]): void {
    this.autoScrollService.stop()
    this.router.navigate(this.chapterCommands(newChapterNumber))
  }

  onBookSubmit(event: { bookId: string }) {
    this.goToPassage(event)
    // Optional: study mode navigates from a permanent rail and renders no
    // drawer, so there is nothing to close there.
    this.bookDrawer?.close()
  }

  /** Without a chapter: chapter 1 rather than the introduction, except for
   *  a standalone introduction, which has no chapters. Stops auto-scroll, as
   *  goToChapter does: the new book opened partway down, still scrolling. */
  goToPassage({ bookId, chapter }: { bookId: string; chapter?: number }): void {
    this.autoScrollService.stop()
    if (bookId === PASTORAL_INDEX_BOOK.id) {
      void this.router.navigate(["/indice"])
      // Already there, partway down: the index opens at its top.
      if (this.indexPage && isPlatformBrowser(this.platformId)) {
        window.scrollTo({ top: 0, behavior: "instant" })
      }
      return
    }
    const book = this.bookService.findBook(bookId)
    this.router.navigate([
      "/",
      this.bookService.getUrlAbrv(book),
      this.bookService.getChapterUrlSegment(
        chapter ?? (book.introSlug ? 0 : 1),
      ),
    ])
  }

  onChapterSubmit(event: { chapterNumber: number }) {
    this.goToChapter(event.chapterNumber)

    this.bookDrawer?.close()
  }

  getChapter(
    chapter: Chapter["number"],
    verseStart?: VerseRef,
    verseEnd?: VerseRef,
    highlight = true,
  ) {
    this.pendingChapter = chapter
    clearTimeout(this.retryFeedbackTimer)
    // The failure page's retry is for an older load: it would cancel this one.
    if (this.chapterUnavailable) {
      this.retryingChapter = true
      this.cdr.markForCheck()
    }
    const requested = this.book
    // This request, not just its chapter: a burst can ask for 2, 3 and 2
    // again, and the first 2's failure, waiting on the slide, isn't the last's.
    const request = ++this.chapterRequest
    const isCurrent = () =>
      request === this.chapterRequest &&
      this.book.id === requested.id &&
      this.pendingChapter === chapter
    const retry = () =>
      this.getChapter(chapter, verseStart, verseEnd, highlight)
    // The slide-out outlasts the load: another chapter may be asked for by then.
    const finalize = (work: () => void) =>
      this.finalizeChapterTransition(() => {
        if (isCurrent()) work()
      })

    // The app's own pages are local content with no chapter behind them.
    if (this.isPage) {
      this.chapterSubscription?.unsubscribe()
      finalize(() =>
        this.applyChapter(
          { bookId: this.book.id, number: 1 },
          chapter,
          verseStart,
          verseEnd,
          highlight,
        ),
      )
      return
    }

    // Chapter 0 = book introduction – no API call needed, but cancel any
    // in-flight chapter request so it cannot overwrite the intro view.
    if (chapter === 0) {
      this.chapterSubscription?.unsubscribe()

      // A standalone introduction ships without its body: fetch it first.
      if (
        !this.book.introduction?.length &&
        BookService.introSlugFor(this.book)
      ) {
        this.bookService.loadGroupIntroBody(requested).then(
          (book) => {
            if (!isCurrent()) return
            this.book = book
            finalize(() =>
              this.applyChapter(
                { bookId: this.book.id, number: 0, title: "Introdução" },
                0,
              ),
            )
          },
          (error) => {
            if (isCurrent())
              this.handleChapterLoadFailure(error, chapter, retry)
          },
        )
        return
      }

      // /intro on a book without introduction: normalize to chapter 1.
      if (!this.book.introduction?.length) {
        // Otherwise a later failed load would revert the URL to /intro.
        this.chapterNumber = 1
        // Browser-only, like the normalizing navigate in ngOnInit.
        if (isPlatformBrowser(this.platformId)) {
          void this.router.navigate(this.chapterCommands(1), {
            replaceUrl: true,
          })
        }
        // The route subscriber discards the navigation above as
        // already-current, so load the chapter here.
        this.getChapter(1, verseStart, verseEnd, highlight)
        return
      }

      finalize(() =>
        this.applyChapter(
          { bookId: this.book.id, number: 0, title: "Introdução" },
          0,
        ),
      )
      return
    }

    this.chapterSubscription?.unsubscribe()
    this.chapterSubscription = this.apiService
      .getChapter(this.book.id, chapter)
      .subscribe({
        next: (res) =>
          finalize(() =>
            this.applyChapter(res, chapter, verseStart, verseEnd, highlight),
          ),
        error: (err) =>
          finalize(() => this.handleChapterLoadFailure(err, chapter, retry)),
      })
  }

  // Stay on the chapter shown. A leftover slide direction would open the next
  // load at the bottom.
  private handleChapterLoadFailure(
    error: unknown,
    chapter: Chapter["number"],
    retry: () => void,
  ): void {
    const feedbackLeft = this.retryFeedbackUntil - Date.now()
    if (feedbackLeft > 0) {
      this.retryFeedbackTimer = setTimeout(() => {
        this.retryingChapter = false
        this.cdr.markForCheck()
      }, feedbackLeft)
    } else {
      this.retryingChapter = false
    }
    if (this.shown) {
      // The chapter too: /intro on a book without one already set it to 1.
      this.book = this.shown.book
      this.chapterNumber = this.shown.chapter
    } else {
      // Opened cold, a toast would fade over a blank page: say it in the page.
      // The chapter asked for is the one the header, the URL and a retry show.
      this.chapterNumber = chapter
      // Nor the About page shown while the books couldn't load.
      this.chapter = undefined
      this.chapterUnavailable = true
      this.retryChapterLoad = retry
      // The tab names it too, not the app shell's generic title (offline, a
      // chapter never downloaded).
      this.seoService.updateForChapter(this.book, chapter)
    }
    this.cdr.markForCheck()
    // Or the URL coming back here would read as a chapter still to load.
    this.pendingChapter = this.chapterNumber
    this.clearChapterSlide()
    // The chapter slid out for this one comes back.
    const container = this.bookContainer?.nativeElement
    if (this.slideOut && container) {
      this.animationService.triggerSlideAnimation(undefined, container, false)
    }
    this.slideOut = undefined
    this.releasePrerender()
    // Opened cold, the address already names the chapter asked for: it keeps
    // its verse and notes, for a retry or a reload to open.
    if (!this.shown) {
      console.error(error)
      return
    }
    // Or the next chapter to load would open notes meant for this one.
    this.linkedNotes = null
    this.notifyChapterLoadFailed()
    if (isPlatformBrowser(this.platformId)) {
      this.router.navigate(
        [
          "/",
          this.bookService.getUrlAbrv(this.book),
          this.bookService.getChapterUrlSegment(this.chapterNumber),
        ],
        // On the web the failed page has an entry of its own (the apps replace
        // on chapter steps): back to the one before it, not a second copy.
        {
          replaceUrl: true,
          ...(!this.replaceChapterHistory && { state: REVERT_STATE }),
        },
      )
    }
    console.error(error)
  }

  retryChapter(): void {
    if (this.retryingChapter) return
    this.retryingChapter = true
    this.retryFeedbackUntil = Date.now() + RETRY_FEEDBACK_MS
    this.cdr.markForCheck()
    this.retryChapterLoad?.()
  }

  /** Tell the reader why a chapter could not be shown, instead of failing silently. */
  private notifyChapterLoadFailed(): void {
    const message = this.networkService.isOffline
      ? "Sem ligação. Este capítulo ainda não está disponível offline."
      : "Não foi possível carregar o capítulo. Tente novamente."
    this.toast.show(message, { action: "OK", duration: 4000 })
  }

  /** Hide the container BEFORE change detection paints the new chapter. */
  private resetContainerForRepaint(): void {
    // Browser-only: what undoes this (triggerSlideAnimation) never runs on the
    // server, so opacity: 0 would be baked into the prerendered HTML.
    if (!isPlatformBrowser(this.platformId)) return
    const el = this.bookContainer?.nativeElement
    if (el) {
      el.style.transition = "none"
      el.style.opacity = "0"
    }
  }

  /**
   * Run the chapter swap behind the slide-out animation when navigating
   * between chapters; otherwise apply it immediately.
   */
  private finalizeChapterTransition(work: () => void): void {
    const container = this.bookContainer?.nativeElement
    if (
      container &&
      (this.isNavigatingBackwards || this.isNavigatingForwards)
    ) {
      // A step taken during the slide joins it rather than starting it over.
      if (!this.slideOut) {
        const slideOut = this.animationService.triggerSlideOutAnimation(
          container,
          this.isNavigatingBackwards,
        )
        this.slideOut = slideOut
        // Out, it stays out until a chapter is shown: its class going would
        // show it again while a later step's chapter is still loading, and
        // that one would slide it out a second time.
        void slideOut.then(() => {
          if (this.slideOut === slideOut) this.resetContainerForRepaint()
        })
      }
      this.slideOut.then(work)
    } else {
      work()
    }
  }

  private applyChapter(
    chapterData: Chapter,
    chapter: Chapter["number"],
    verseStart?: VerseRef,
    verseEnd?: VerseRef,
    highlight = true,
  ): void {
    // Paged view lays the text out anew and a verse link moves it, so those
    // still reveal it. Otherwise it's in place, and the reader may have scrolled.
    // The index is never slid in: the transform would make its container, not
    // the viewport, the home of its fixed letter bar while it runs.
    const alreadyShown =
      !!this.indexPage ||
      (!!this.endPrerenderHold &&
        !verseStart &&
        this.effectiveViewMode === "scrolling" &&
        !this.isNavigatingForwards &&
        !this.isNavigatingBackwards)

    if (!alreadyShown) this.resetContainerForRepaint()
    this.slideOut = undefined

    this.chapter = chapterData
    this.chapterNumber = chapter
    this.linkedVerse = undefined
    // Not the About page shown for want of the books: the passage asked for
    // (the address) is what a failed first load must keep.
    this.shown = this.booksUnavailable
      ? undefined
      : { book: this.book, chapter }
    // Following a parallel into the reading column leaves the same chapter
    // open twice; the copy beside it has nothing left to compare.
    if (
      this.parallel &&
      this.parallel.bookId === chapterData.bookId &&
      this.parallel.chapterNumber === chapter
    ) {
      // Not closeParallel: applyChapter paints once, at the end, with the rest
      // of the new chapter's state in place.
      this.clearParallel()
    }
    this.markQuotationVerses()
    this.watchChapterHighlights()
    // The previous chapter's verse is gone; a deep link naming one picks it up
    // again below, so the panel follows a cross-reference to its landing verse.
    this.selection = null
    this.visibleVerse = undefined
    this.chapterUnavailable = false
    this.retryingChapter = false
    this.retryChapterLoad = undefined
    // The step has landed: the links go around this chapter, not past it.
    const startAtBottom = this.isNavigatingBackwards
    this.isNavigatingBackwards = false
    this.isNavigatingForwards = false
    this.slideTo = undefined
    this.rebuildChapterLinks()
    this.animationService.cancelPendingRealign()

    // The index's page says what it shows itself: the theme open.
    if (!this.indexPage) {
      this.seoService.updateForChapter(
        this.book,
        this.chapterNumber,
        this.chapter,
      )
    }

    // Its finger's events end with the verse it came down on.
    this.pagedNav?.releaseDrag()
    this.cdr.detectChanges()

    const linked = verseStart
      ? this.scrollToVerse(verseStart, verseEnd, highlight)
      : undefined
    if (verseStart) {
      this.selectVerseNumber(linked)
    } else if (!alreadyShown) {
      this.animationService.scrollToTop(
        this.scrollHost,
        this.bookContainer?.nativeElement,
        this.effectiveViewMode,
        startAtBottom,
        startAtBottom
          ? () => this.pagedNav?.scrollToEnd()
          : () => this.pagedNav?.openAtStart(),
      )
    }

    this.recordTrail(linked)

    // Not the About page shown for want of the books: the passage saved is
    // the one to open once they load. Nor the index: it is no passage.
    if (!this.booksUnavailable && !this.indexPage) {
      this.preferencesService.setLastBookId(this.book.id)
      this.preferencesService.setLastChapterNumber(this.chapterNumber)
    }
    this.releasePrerender()
    afterNextRender(() => this.openLinkedNotes(), { injector: this.injector })
  }

  /**
   * A link marked as leading to a verse's notes (`notes=36` or `notes=6-7`, for
   * the first verse with any): opens them, once. The parameter goes from the
   * address, so that a reload or a step forward doesn't open them again.
   */
  private openLinkedNotes(): void {
    const wanted = this.linkedNotes
    if (
      !wanted ||
      !isPlatformBrowser(this.platformId) ||
      this.chapter?.number !== this.chapterNumber ||
      !this.chapter.verses
    ) {
      return
    }
    this.linkedNotes = null
    const url = new URL(this.location.path(), "http://x")
    url.searchParams.delete("notes")
    this.location.replaceState(
      url.pathname + url.search,
      "",
      this.location.getState(),
    )

    const [from, to = from] = wanted.split("-").map(Number)
    const verse = this.chapter.verses.find(
      (candidate) =>
        !isAddition(candidate) &&
        printedNumber(candidate) >= from &&
        printedNumber(candidate) <= to &&
        candidate.text.some((part) => part.type === "footnote"),
    )
    if (!verse) return
    const footnotes = verse.text.filter((part) => part.type === "footnote")
    this.autoScrollService.stop()
    // Study mode reads footnotes in the panel's Rodapé tab, and a sheet over
    // its three columns would be a second place for them: the same as a click
    // on the verse's marker, which selects the verse and asks for that tab.
    // Not for verse 0, the chapter's front matter: there is no verse to select
    // (what the panel would save there is dropped), so its notes stay in the
    // sheet, as the marker's click leaves them.
    if (this.studyModeActive && verse.number > 0) {
      const ref = parseVerseRef(String(this.linkValue(verse)))
      if (ref) this.scrollToVerse(ref)
      this.onVerseSelected({ verse, panel: "footnotes" })
      return
    }
    if (this.nativeFootnotes.enabled) {
      this.nativeFootnotes.open(footnotes, verse)
      return
    }
    const sheet = this.bottomSheet.open(FootnotesBottomSheetComponent, {
      data: { footnotes, verse },
      ariaLabel: `Notas de ${this.nativeFootnotes.title(verse)}`,
      ariaModal: true,
      restoreFocus: false,
    })
    this.backButton.closeOnBack(sheet)
    // The toast's way back stays above it (styles.css), and leaves this page.
    this.dismissLinkedNotes = () => sheet.dismiss()
  }

  /** Paged mode scrolls in whole pages, so paged navigation does the scroll. */
  /** Resolves to the stored number of the verse scrolled to, if the chapter has it. */
  private scrollToVerse(
    start: VerseRef,
    end?: VerseRef,
    highlight = true,
  ): Verse["number"] | undefined {
    // A link names a verse by its printed number; the chapter's verses after
    // an addition (Ester) are stored under others.
    const verses = this.chapter?.verses ?? []
    const resolved = resolveVerseKey(verses, start)
    // A verse the chapter doesn't have is no element's id: nothing is scrolled
    // or marked, but the pass still runs, as it ends the chapter's fade-in.
    const verseStart = resolved ?? NO_VERSE
    const verseEnd =
      resolved === undefined || !end
        ? undefined
        : resolveVerseEndKey(verses, end, start.addition)
    this.linkedVerse = verseStart
    const pagedNav = this.pagedNav
    this.animationService.scrollToVerseElement(
      this.bookBlock?.nativeElement,
      this.bookContainer?.nativeElement,
      verseStart,
      verseEnd,
      highlight,
      false,
      this.effectiveViewMode === "paged" && pagedNav
        ? (element) => pagedNav.scrollToPage(element)
        : undefined,
    )
    return resolved
  }

  openBookDrawer(event: { open: boolean }) {
    // No books to list yet.
    if (!this.bookDrawer) return
    if (this.showBooks) {
      this.bookDrawer.toggle().finally(() => {
        this.focusCloseButton()
      })
    } else {
      this.bookDrawer.close().finally(() => {
        this.showBooks = true
        this.bookDrawer.toggle().finally(() => {
          this.focusCloseButton()
        })
      })
    }
  }

  private focusCloseButton() {
    const closeButton = this.bookDrawerCloseButton?.nativeElement as HTMLElement
    if (closeButton) {
      closeButton.blur()
    }
  }

  openChapterDrawer(event: { open: boolean }) {
    if (!this.bookDrawer) return
    if (!this.showBooks) {
      this.bookDrawer.toggle().finally(() => {
        this.focusCloseButton()
      })
    } else {
      this.bookDrawer.close().finally(() => {
        this.showBooks = false
        this.bookDrawer.toggle().finally(() => {
          this.focusCloseButton()
        })
      })
    }
  }

  dismissBookDrawer(): void {
    this.bookDrawer.close()
  }

  toggleAutoScrollControlsVisibility(): void {
    this.autoScrollControlsPreference = !this.autoScrollControlsPreference
    this.preferencesService.setAutoScrollControlsVisible(
      this.autoScrollControlsPreference,
    )
    this.cdr.markForCheck()
  }

  onToggleViewMode(): void {
    // Study mode never pages (see effectiveViewMode): flipping the saved choice
    // from here would change nothing on screen, and the reader would find it
    // changed on leaving.
    if (this.studyModeActive) return
    const reading = this.verseBeingRead()
    this.viewMode = this.viewMode === "scrolling" ? "paged" : "scrolling"
    this.preferencesService.setViewMode(this.viewMode)

    void this.analyticsService.track("view_mode_toggle", {
      mode: this.viewMode,
      book: this.book?.id,
      chapter: this.chapterNumber,
    })

    this.cdr.markForCheck()
    if (this.viewMode === "paged") this.autoScrollService.stop()
    // The verse being read stays on screen, once the new layout is in.
    afterNextRender(
      () => {
        if (this.viewMode === "paged") {
          const container = this.bookContainer?.nativeElement
          if (container) container.scrollLeft = 0
          if (reading) this.pagedNav?.scrollToPage(reading, "instant")
        } else {
          const start = reading?.querySelector(".verseNumber") ?? reading
          start?.scrollIntoView({ block: "start" })
        }
      },
      { injector: this.injector },
    )
  }

  /**
   * The verse being read: the one a link led to while its start shows, else
   * the first verse starting in view (on the page, or below the top of the
   * scroller's view), else the one filling it. Not the first with any line
   * showing: the previous verse's last line at the top moved the reader back
   * a page at every switch.
   */
  private verseBeingRead(): HTMLElement | undefined {
    const scroller =
      this.effectiveViewMode === "paged"
        ? this.bookContainer?.nativeElement
        : this.drawerContent?.nativeElement
    const block = this.bookBlock?.nativeElement as HTMLElement | undefined
    if (!scroller || !block) return undefined
    // Not what scrolls under the native bars: its scroll padding.
    const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(scroller)
    const box = scroller.getBoundingClientRect()
    const view = {
      top: box.top + (Number.parseFloat(scrollPaddingTop) || 0),
      bottom: box.bottom - (Number.parseFloat(scrollPaddingBottom) || 0),
      left: box.left,
      right: box.right,
    }
    const showing = (line: DOMRect) =>
      line.bottom > view.top &&
      line.top < view.bottom &&
      line.right > view.left &&
      line.left < view.right
    // Its number, which switching back scrolls to the top; else its first line.
    const startShowing = (verse: HTMLElement) => {
      const start = (
        verse.querySelector<HTMLElement>(".verseNumber") ?? verse
      ).getClientRects()[0]
      return (
        !!start &&
        start.top >= view.top - 1 &&
        start.top < view.bottom &&
        start.left >= view.left - 1 &&
        start.left < view.right
      )
    }
    const verses = Array.from(block.querySelectorAll<HTMLElement>("verse"))
    const linked = verses.find((verse) => verse.id === `${this.linkedVerse}`)
    if (linked && startShowing(linked)) return linked
    return (
      verses.find(startShowing) ??
      verses.find((verse) => Array.from(verse.getClientRects()).some(showing))
    )
  }

  onToggleStudyMode(): void {
    this.studyModeService.toggle()

    void this.analyticsService.track("study_mode_toggle", {
      enabled: this.studyModeService.isEnabled,
      book: this.book?.id,
      chapter: this.chapterNumber,
    })

    this.cdr.markForCheck()
  }

  onVerseSelected(selection: VerseSelection): void {
    // Clicking the verse already selected clears it — the same gesture that
    // chose it lets go of it, which is what the verse number's aria-pressed
    // has been promising. A click that asks for a particular tab is not a
    // second thought about the verse, so it selects rather than toggles.
    if (
      !selection.panel &&
      this.selection?.verse.number === selection.verse.number
    ) {
      this.clearSelection()
      return
    }

    this.selection = selection
    this.writeSelectionToUrl()
    // Picking a verse is asking what the edition says about it, so a folded
    // panel unfolds rather than swallowing the answer.
    if (this.studyPanelCollapsed) {
      this.setStudyPanelCollapsed(false)
    }
    this.cdr.markForCheck()
  }

  /**
   * Puts the chosen verse in the address, or takes it out when none is. The
   * address is what "Partilhar" and a copied link send, and without this they
   * named the chapter, so whoever was sent one landed at its top and had to
   * find the verse again.
   *
   * Not a navigation: the chapter is already here, and a navigation would
   * reload it and add a history entry for every verse the j and k keys step
   * through, leaving Back a trap.
   */
  private writeSelectionToUrl(): void {
    if (!isPlatformBrowser(this.platformId)) return
    // The address already names the chapter being loaded, while the verses
    // chosen belong to the one still on screen: writing one over the other
    // sent a reload or a shared link to a verse of the wrong chapter. The
    // load clears the selection, so there is nothing to keep in step.
    if (this.isLoadingAnotherChapter) return
    const path = this.location.path().split("?")[0]
    const verse = this.selection?.verse
    this.location.replaceState(
      path,
      verse ? `verseStart=${this.linkValue(verse)}` : "",
    )
  }

  /**
   * Keeps the study panel on the passage the reader is actually looking at.
   *
   * Throttled to one measurement per frame: the scroll fires far more often
   * than the answer changes, and the answer only costs a scan of the verses
   * already on screen. Paged mode never reaches this — that column does not
   * scroll vertically.
   */
  onStudyScroll(): void {
    if (!this.studyModeActive || this.visibleVerseFrame !== undefined) return
    this.visibleVerseFrame = requestAnimationFrame(() => {
      this.visibleVerseFrame = undefined
      this.updateVisibleVerse()
    })
  }

  /** The verse at the top of a scrolling column, or on a paged one's page: the one being read. */
  private static firstVisibleVerseIn(
    host: HTMLElement | undefined,
  ): Verse["number"] | undefined {
    if (!host) return undefined
    const box = host.getBoundingClientRect()
    for (const element of host.querySelectorAll<HTMLElement>("verse")) {
      const rect = element.getBoundingClientRect()
      // Pages lie side by side in the same band, so every verse of the pages
      // already turned also passes the test below; only one that reaches the
      // visible page is the one being read.
      if (rect.right <= box.left || rect.left >= box.right) continue
      // The first verse whose text has not yet passed above the fold. A
      // little tolerance so a verse only just clipped at the top still
      // counts as the one being read.
      if (rect.bottom >= box.top + 8) {
        const number = Number(element.id)
        return Number.isFinite(number) ? number : undefined
      }
    }
    return undefined
  }

  /** Puts a verse back at the top of whichever column now scrolls. */
  private restoreReadingPosition(verseNumber: Verse["number"]): void {
    // Paged reading has no scroll position to restore; it lays the chapter
    // out in columns and finds its own place.
    if (this.effectiveViewMode === "paged") return
    const host = this.scrollHost
    // Verse 0 and 1 are the top of the chapter, which is where a new column
    // already stands.
    if (!host || verseNumber <= 1) return
    const verse = Array.from(host.querySelectorAll<HTMLElement>("verse")).find(
      (element) => element.id === String(verseNumber),
    )
    if (!verse) return
    host.scrollTop +=
      verse.getBoundingClientRect().top - host.getBoundingClientRect().top
  }

  private updateVisibleVerse(): void {
    const first = BibleReaderComponent.firstVisibleVerseIn(
      this.studyScroll?.nativeElement,
    )

    if (first === this.visibleVerse) return
    this.visibleVerse = first
    this.cdr.markForCheck()
  }

  clearSelection(): void {
    if (!this.selection) return
    this.selection = null
    this.writeSelectionToUrl()
    this.cdr.markForCheck()
  }

  // The fold controls are plain buttons: nothing follows the click to flush
  // the coalesced change detection, so these render what they changed.
  toggleStudySidebar(): void {
    this.setStudySidebarCollapsed(!this.studySidebarCollapsed)
    this.cdr.detectChanges()
  }

  toggleStudyPanel(): void {
    this.setStudyPanelCollapsed(!this.studyPanelCollapsed)
    this.cdr.detectChanges()
  }

  private setStudySidebarCollapsed(collapsed: boolean): void {
    this.studySidebarCollapsed = collapsed
    this.preferencesService.setStudySidebarCollapsed(collapsed)
    this.cdr.markForCheck()
  }

  private setStudyPanelCollapsed(collapsed: boolean): void {
    // Whatever the parallel borrowed, the reader has now decided for
    // themselves; the fold is theirs from here.
    this.panelFoldedForParallel = false
    this.studyPanelCollapsed = collapsed
    this.preferencesService.setStudyPanelCollapsed(collapsed)
    this.cdr.markForCheck()
  }

  /**
   * Notes where the reader has arrived, so the trail can lead back. The About
   * page and the index are the app's own pages rather than somewhere in the
   * text, so they are not places the trail leads back to: no address of a
   * chapter reaches them.
   */
  private recordTrail(verseKey?: Verse["number"]): void {
    if (!this.book || this.isPage) return
    const verse =
      verseKey === undefined
        ? undefined
        : this.chapter?.verses?.find(
            (candidate) => candidate.number === verseKey,
          )

    const urlAbrv = this.bookService.getUrlAbrv(this.book)
    const segment = this.bookService.getChapterUrlSegment(this.chapterNumber)
    this.readingTrail.visit({
      key: `${this.book.id}:${this.chapterNumber}`,
      label:
        this.chapterNumber === 0
          ? `${this.book.shortName} · Intro`
          : `${this.book.shortName} ${this.chapterNumber}`,
      link: ["/", urlAbrv, segment],
      queryParams: verse ? { verseStart: this.linkValue(verse) } : null,
    })
  }

  /** A verse of the open chapter as a link names it: printed, "A1" for an addition's. */
  private linkValue(verse: Verse): string | number {
    return verseRefValue(verse, this.book.id, this.chapterNumber)
  }

  /**
   * Starts the trail again from the chapter on screen, rather than emptying
   * it: where the reader is standing is the one place the way back must
   * still lead.
   */
  resetTrail(): void {
    this.readingTrail.clear()
    this.recordTrail()
    // A plain button again, as with the fold controls above.
    this.cdr.detectChanges()
  }

  /** Points the study panel at a verse the reader arrived on via a link. */
  private selectVerseNumber(verseNumber: Verse["number"] | undefined): void {
    if (!this.studyModeActive) return
    const verse = this.chapter?.verses?.find(
      (candidate) => candidate.number === verseNumber,
    )
    this.selection = verse ? { verse } : null
    // applyChapter has already run its detectChanges() by the time this is
    // reached, so without marking the view the panel keeps the old verse.
    this.cdr.markForCheck()
  }

  @HostListener("window:keydown", ["$event"])
  onArrowPress(event: KeyboardEvent): void {
    // Study mode puts a note box on the page, and the book filter has always
    // had a text field: an arrow key inside either is the reader moving the
    // caret, not asking for the next chapter.
    if (BibleReaderComponent.isTextEntry(event.target)) {
      // The keyboard's way back out of a box it was the way into: "n" and
      // "/" put the caret in one, and without this only Tab left it. A second
      // Escape, from the page, then lets go of the verse.
      if (event.key === "Escape" && this.studyModeActive) {
        ;(event.target as HTMLElement).blur()
      }
      return
    }
    // Whether the keys are the page's at all: the drawer, an open menu, sheet
    // or dialog. Before study mode's own keys, which must not fire under any
    // of those either.
    if (!this.pressIsThePage(event)) return
    if (this.studyModeActive && this.onStudyShortcut(event)) {
      event.preventDefault()
      return
    }
    // The reader's own keys are plain presses: held with a modifier they are
    // the browser's or the system's (Alt+← is Back, Shift+→ selects text).
    // Study mode's keys judge their own, since ? and / are typed with Shift
    // on many layouts.
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return
    }
    // Escape lets go of the selected verse, the way it dismisses anything
    // else the reader has opened.
    if (event.key === "Escape" && this.selection) {
      this.clearSelection()
      return
    }
    // A held key repeats: it may turn pages, not chapters, or it raced
    // through the book. The paged view's turn past the end comes back
    // through goTo*Chapter, within this call.
    this.keyRepeating = event.repeat
    try {
      if (event.key === "ArrowLeft") {
        this.effectiveViewMode === "paged"
          ? this.pagedNav?.prevPage()
          : this.goToPreviousChapter()
      }
      if (event.key === "ArrowRight") {
        this.effectiveViewMode === "paged"
          ? this.pagedNav?.nextPage()
          : this.goToNextChapter()
      }
    } finally {
      this.keyRepeating = false
    }
  }

  /** While a held arrow key's repeat is handled; see onArrowPress. */
  private keyRepeating = false

  /**
   * Whether a press belongs to the page at all: not a text field's caret, the
   * drawer, an open menu, sheet or dialog, whose chapter would change
   * underneath it.
   */
  private pressIsThePage(event: KeyboardEvent): boolean {
    if (event.defaultPrevented) return false
    const target = event.target
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable ||
        target.closest(
          "input, textarea, select, mat-drawer, .cdk-overlay-container",
        ))
    ) {
      return false
    }
    if (this.bookDrawer?.opened) return false
    // A sheet or dialog may leave focus on the page behind it. Only a backdrop
    // still showing: a closed one stays in the page while it fades out, and
    // an arrow pressed then did nothing.
    return !document.querySelector(".cdk-overlay-backdrop-showing")
  }

  /**
   * Study mode's keys — see STUDY_SHORTCUTS, which the help lists from. True
   * when the press was one of them.
   *
   * A desktop layout for close reading, used until now with a mouse alone:
   * the arrows changed chapter and nothing else answered. Stepping through
   * the verses is the one that matters, since a verse is what the panel is
   * about, and the rest are the places a hand otherwise leaves the keys for.
   */
  private onStudyShortcut(event: KeyboardEvent): boolean {
    // Off, they are not shortcuts at all: the keys go to whoever else wants
    // them, a screen reader's quick navigation, say.
    if (!this.studyModeService.shortcutsEnabled) return false
    const action = studyShortcutFor(event)
    switch (action) {
      case null:
        return false
      case "nextVerse":
        this.stepVerse(1)
        break
      case "previousVerse":
        this.stepVerse(-1)
        break
      case "note":
        // A note is a note on a verse: with none chosen, the one being read.
        if (!this.selection) this.stepVerse(0)
        if (this.selection) this.showPanelTab("notes", true)
        break
      case "search":
        this.showPanelTab("search", true)
        break
      case "tab1":
        this.showPanelTab("references")
        break
      case "tab2":
        this.showPanelTab("footnotes")
        break
      case "tab3":
        this.showPanelTab("notes")
        break
      case "tab4":
        this.showPanelTab("search")
        break
      case "toggleRail":
        this.toggleStudySidebar()
        break
      case "togglePanel":
        this.toggleStudyPanel()
        break
      case "help":
        this.openShortcuts()
        break
    }
    return true
  }

  /**
   * Moves the selection a verse on or back. With nothing selected it starts
   * from the verse at the top of the column, which is the one being read —
   * not from verse 1, which would throw the reader back up the chapter.
   */
  private stepVerse(by: -1 | 0 | 1): void {
    const verses = (this.chapter?.verses ?? []).filter(
      (verse) => verse.number > 0,
    )
    if (!verses.length) return
    const current = this.selection?.verse.number ?? this.visibleVerse
    const at = verses.findIndex((verse) => verse.number === current)
    // Nothing to step from: the first press lands on the verse being read,
    // or on the first verse when that is not known either.
    const index =
      at === -1 || !this.selection
        ? Math.max(at, 0)
        : Math.min(verses.length - 1, Math.max(0, at + by))
    const verse = verses[index]

    this.selection = { verse }
    this.writeSelectionToUrl()
    this.cdr.detectChanges()
    // Only as far as it takes to see it: a step within the screen moves the
    // mark, not the text under the reader's eyes.
    Array.from(
      this.studyScroll?.nativeElement.querySelectorAll<HTMLElement>("verse") ??
        [],
    )
      .find((element) => element.id === String(verse.number))
      ?.scrollIntoView({ block: "nearest" })
  }

  private showPanelTab(tab: PanelTab, focus = false): void {
    // A folded panel has no tabs to show.
    if (this.studyPanelCollapsed) this.setStudyPanelCollapsed(false)
    this.cdr.detectChanges()
    this.studyPanel?.openTab(tab, focus)
  }

  openShortcuts(): void {
    this.dialog.open(StudyShortcutsComponent, {
      width: "560px",
      maxWidth: "92vw",
      autoFocus: "dialog",
    })
  }

  onIncreaseFontSize(step?: number): void {
    this.gestures.increaseFontSize(step)
  }

  onDecreaseFontSize(step?: number): void {
    this.gestures.decreaseFontSize(step)
  }

  onResetFontSize(): void {
    this.gestures.resetFontSize()
  }

  /** The text's size, which the header passes to the Android app's text sheet. */
  textSize: TextSize | null = null

  onTextSizeChange(size: TextSize): void {
    this.textSize = size
    this.cdr.markForCheck()
    this.pagedNav?.relayout()
  }

  private static isTextEntry(target: EventTarget | null): boolean {
    const element = target as HTMLElement | null
    if (!element?.tagName) return false
    const tag = element.tagName.toLowerCase()
    return tag === "input" || tag === "textarea" || element.isContentEditable
  }

  /**
   * Which verses of this chapter carry a passage being quoted, as opposed to
   * the verse form a poetic book is written in. Both are the same `quote`
   * elements in the data, so the difference is read from the chapter:
   *
   * - A verse whose prose leads into poetry opens a quotation — whether the
   *   poetry starts in that verse ("Jesus disse-lhe:" then the Shema) or in
   *   the next one ("…dizendo:" at the end of a verse).
   * - A verse that opens straight on poetry continues whatever the verse
   *   before it was doing. That is what keeps a quotation spanning several
   *   verses in one style, instead of italicising only its first verse, and
   *   what leaves the psalms — poetry from their first verse — upright.
   */
  private markQuotationVerses(): void {
    this.quotationVerses = BibleReaderComponent.quotationVersesOf(
      this.chapter?.verses,
    )
  }

  private static quotationVersesOf(
    verses: Verse[] | undefined,
  ): Set<Verse["number"]> {
    const marked = new Set<Verse["number"]>()
    let inQuotation = false

    ;(verses ?? []).forEach((verse, index) => {
      // A verse arriving without its text — a partial response, a cached
      // stub — simply has no poetry to classify.
      const parts = verse.text ?? []
      const first = BibleReaderComponent.leadingPart(parts)
      const hasQuote = parts.some((part) => part.type === "quote")

      if (first && first.type !== "quote") {
        // Prose leads this verse: it introduces a quotation, or it ends one.
        // The next verse is read by the same rule as this one, or a quotation
        // after an empty run or a heading was never seen coming.
        inQuotation =
          (hasQuote ||
            BibleReaderComponent.leadingPart(verses?.[index + 1]?.text)
              ?.type === "quote") &&
          BibleReaderComponent.introducesQuotation(parts)
      }
      if (inQuotation && hasQuote) marked.add(verse.number)
    })

    return marked
  }

  /**
   * The first thing of a verse that a reader meets. Section headings are
   * skipped along with the apparatus: a heading is not narrative introducing a
   * quotation. Counting it as prose made the chapter's front matter — which is
   * nothing but a heading — look like the opening of a quotation, and every
   * psalm inherited it. An empty run is not drawn, so it is not met either, and
   * nor is a paragraph break with nothing in it: it is kept for the break it
   * draws, but it is no narrative, and a \p before the \q of a quotation's next
   * verse ended its italics there.
   */
  private static leadingPart(
    parts: TextType[] | undefined,
  ): TextType | undefined {
    return (parts ?? []).find(
      (part) =>
        part.type !== "footnote" &&
        part.type !== "references" &&
        part.type !== "section" &&
        !VerseComponent.isBlank(part) &&
        !(part.type === "paragraph" && part.text.trim() === ""),
    )
  }

  /**
   * Whether the prose ahead of a verse's poetry hands over to it, which this
   * edition does with a colon: "Jesus disse-lhe:", "…dizendo:". Prose that
   * simply stops is something else standing before verse — the superscription
   * of a prophet ("Visão de Isaías… reis de Judá.") — and reading that as an
   * introduction set the whole of Isaiah 1 in italics, since every verse
   * after it opens on poetry and so continues what came before.
   */
  private static introducesQuotation(parts: TextType[]): boolean {
    const firstQuote = parts.findIndex(
      (part) => part.type === "quote" && !VerseComponent.isBlank(part),
    )
    const before = firstQuote === -1 ? parts : parts.slice(0, firstQuote)
    const lead = before
      .filter((part) => part.type === "text" || part.type === "paragraph")
      .map((part) => part.text)
      .join("")
    return /:[\s\u200b"'«»“”‘’]*$/.test(lead)
  }

  highlightFor(verse: Verse): HighlightColor | undefined {
    return this.chapterHighlights.get(verse.number)
  }

  /**
   * Whether the verse before this one carries the same mark, which is what
   * tells a verse to paint the number and the space in front of it.
   *
   * A mark stops at the words at either end of a run — no tinted number
   * hanging off the front, no colour trailing past the last full stop — but
   * inside a run those same gaps have to be filled, or a passage marked
   * across several verses reads as several marks with holes between them.
   */
  marksContinue(verse: Verse, index: number): boolean {
    return BibleReaderComponent.continuesMark(
      this.chapterHighlights,
      this.chapter?.verses,
      verse,
      index,
    )
  }

  /** The same two questions, asked of the passage open beside the chapter. */
  parallelHighlightFor(verse: Verse): HighlightColor | undefined {
    return this.parallelHighlights.get(verse.number)
  }

  parallelMarksContinue(verse: Verse, index: number): boolean {
    return BibleReaderComponent.continuesMark(
      this.parallelHighlights,
      this.parallel?.chapter?.verses,
      verse,
      index,
    )
  }

  private static continuesMark(
    marks: Map<Verse["number"], HighlightColor>,
    verses: Verse[] | undefined,
    verse: Verse,
    index: number,
  ): boolean {
    const color = marks.get(verse.number)
    if (!color) return false
    const previous = verses?.[index - 1]
    return !!previous && marks.get(previous.number) === color
  }

  /**
   * The marks on the passage beside the chapter. The selection bar works
   * there too, and a mark made where it could not be seen would look like a
   * button that did nothing.
   */
  private watchParallelHighlights(request: ParallelRequest): void {
    this.parallelHighlightSubscription?.unsubscribe()
    this.parallelBook = this.bookService.findBook(request.bookId)
    this.parallelHighlightSubscription = this.highlightService
      .forChapter(request.bookId, request.chapterNumber)
      .pipe(takeUntil(this.destroy$))
      .subscribe((marks) => {
        this.parallelHighlights = marks
        this.cdr.markForCheck()
      })
  }

  /**
   * Follows the marks for the chapter on screen. Re-subscribed per chapter
   * rather than filtering the whole set on every change detection pass, which
   * auto-scroll runs once an animation frame.
   */
  private watchChapterHighlights(): void {
    this.highlightSubscription?.unsubscribe()
    if (!this.book) return
    this.highlightSubscription = this.highlightService
      .forChapter(this.book.id, this.chapterNumber)
      .pipe(takeUntil(this.destroy$))
      .subscribe((marks) => {
        this.chapterHighlights = marks
        this.cdr.markForCheck()
      })
  }

  isQuotationVerse(verse: Verse): boolean {
    return this.quotationVerses.has(verse.number)
  }

  /** The same question, asked of the passage open beside the chapter. */
  isParallelQuotationVerse(verse: Verse): boolean {
    return this.parallelQuotationVerses.has(verse.number)
  }

  checkIfNextVerseStartsWithQuote(index: number): boolean {
    return BibleReaderComponent.startsWithQuote(this.chapter?.verses, index + 1)
  }

  /** The same question, asked of the passage open beside the chapter. */
  parallelNextStartsWithQuote(index: number): boolean {
    return BibleReaderComponent.startsWithQuote(
      this.parallel?.chapter?.verses,
      index + 1,
    )
  }

  private static startsWithQuote(
    verses: Verse[] | undefined,
    index: number,
  ): boolean {
    const verse = verses?.[index]
    if (!verse?.text || verse.text.length === 0) return false

    const firstDisplayableIdx = verse.text.findIndex((t) =>
      VerseComponent.isShown(t),
    )

    if (firstDisplayableIdx === -1) return false

    return verse.text[firstDisplayableIdx].type === "quote"
  }

  /**
   * Opens a cross reference beside the chapter instead of in place of it.
   *
   * The whole chapter is fetched, not the verses named: a parallel read
   * without its context is the same three verses the panel already quotes.
   */
  onOpenBeside(request: ParallelRequest): void {
    this.parallelSubscription?.unsubscribe()
    if (!this.parallel && typeof document !== "undefined") {
      const active = document.activeElement
      this.parallelOpener = active instanceof HTMLElement ? active : null
    }
    this.parallel = request
    // The panel is the column whose work the parallel has just taken over, and
    // two texts read side by side need the width more than a list of
    // references does. It folds to its strip and comes back on closing.
    if (!this.studyPanelCollapsed) {
      this.studyPanelCollapsed = true
      this.panelFoldedForParallel = true
    }
    // detectChanges, not markForCheck: the panel's own controls are plain
    // buttons, and with change detection coalesced onto an animation frame a
    // marked view can sit unrendered until something unrelated triggers a
    // pass. Same reason the panel's tab strip renders itself.
    this.cdr.detectChanges()
    // To the passage that was asked for: the button that asked is now in a
    // folded panel, and the focus would otherwise be left on nothing.
    this.parallelPane?.nativeElement.focus({ preventScroll: true })

    this.parallelSubscription = this.apiService
      .getChapter(request.bookId, request.chapterNumber)
      .subscribe({
        next: (chapter) => this.settleParallel(request, { chapter }),
        error: () => this.settleParallel(request, { failed: true }),
      })
  }

  /** Applies a fetch's outcome, unless the reader has moved on since. */
  private settleParallel(
    request: ParallelRequest,
    outcome: { chapter?: Chapter; failed?: boolean },
  ): void {
    if (this.parallel?.key !== request.key) return
    this.parallel = { ...this.parallel, ...outcome }
    this.parallelQuotationVerses = BibleReaderComponent.quotationVersesOf(
      outcome.chapter?.verses,
    )
    if (outcome.chapter) this.watchParallelHighlights(request)
    this.cdr.detectChanges()
    // "A carregar…" gives way to the text, or to a failure, without a word
    // to a reader who cannot see it happen.
    void this.announcer.announce(
      outcome.chapter
        ? `${request.label} aberto ao lado.`
        : `Não foi possível carregar ${request.label}.`,
    )
    if (outcome.chapter) this.scrollParallelToCitation()
  }

  /** Asks again for a passage that failed to load. */
  retryParallel(): void {
    if (!this.parallel) return
    const { chapter: _chapter, failed: _failed, ...request } = this.parallel
    this.onOpenBeside(request)
  }

  closeParallel(): void {
    const opener = this.parallelOpener
    this.parallelOpener = null
    // Only a reader whose focus is in the pane being closed is put back: one
    // who has moved on since is where they chose to be.
    const pane = this.parallelPane?.nativeElement
    const focusWasInPane = !!pane?.contains(document.activeElement)
    this.clearParallel()
    this.cdr.detectChanges()
    // Back to what asked, now that the panel is unfolded to hold it again.
    if (focusWasInPane && opener?.isConnected) {
      opener.focus({ preventScroll: true })
    }
  }

  /** Drops the parallel without rendering: for callers that paint anyway. */
  private clearParallel(): void {
    this.parallelSubscription?.unsubscribe()
    this.parallelHighlightSubscription?.unsubscribe()
    this.parallelHighlights = new Map()
    this.parallelBook = undefined
    this.parallel = null
    if (this.panelFoldedForParallel) {
      this.studyPanelCollapsed = false
      this.panelFoldedForParallel = false
    }
  }

  /** True while this verse is one of those the reference actually names. */
  isCitedVerse(verse: Verse): boolean {
    const start = this.parallel?.verseStart
    if (start === undefined) return false
    // A reference that runs out of its chapter cites the rest of it.
    if (this.parallel?.runsOn) return verse.number >= start
    const end = this.parallel?.verseEnd ?? start
    return verse.number >= start && verse.number <= end
  }

  /**
   * Opens the parallel at the verses cited rather than at the top of the
   * chapter: the reference names a passage, and the chapter around it is
   * context for it.
   */
  private scrollParallelToCitation(): void {
    const start = this.parallel?.verseStart
    if (start === undefined) return
    afterNextRender(
      () => {
        const pane = this.parallelScroll?.nativeElement
        const target = pane?.querySelector<HTMLElement>(
          `[id="parallel-${start}"]`,
        )
        if (!pane || !target) return
        pane.scrollTop = Math.max(0, target.offsetTop - PARALLEL_TOP_MARGIN)
      },
      { injector: this.injector },
    )
  }
}
