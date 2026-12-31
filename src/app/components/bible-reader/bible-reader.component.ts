import { LiveAnnouncer } from "@angular/cdk/a11y"
import { CommonModule, isPlatformBrowser, Location } from "@angular/common"
import {
  afterNextRender,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  effect,
  HostListener,
  Injector,
  inject,
  linkedSignal,
  type OnDestroy,
  type OnInit,
  PendingTasks,
  PLATFORM_ID,
  signal,
  type Type,
  untracked,
  ViewChild,
} from "@angular/core"
import { toObservable } from "@angular/core/rxjs-interop"
import {
  MatBottomSheet,
  MatBottomSheetModule,
} from "@angular/material/bottom-sheet"
import { MatButtonModule } from "@angular/material/button"
import { MatIconModule } from "@angular/material/icon"
import {
  type MatDrawer,
  type MatDrawerContainer,
  MatDrawerContent,
  MatSidenavModule,
} from "@angular/material/sidenav"
import {
  ActivatedRoute,
  type Navigation,
  NavigationEnd,
  NavigationStart,
  type ParamMap,
  type Params,
  Router,
  RouterLink,
} from "@angular/router"
import { Capacitor } from "@capacitor/core"
import { combineLatest, fromEvent, of, Subject, Subscription } from "rxjs"
import {
  auditTime,
  filter,
  first,
  switchMap,
  take,
  takeUntil,
} from "rxjs/operators"
import {
  CHOOSE_CHAPTER,
  nextCanonBook,
  PASTORAL_INDEX_BOOK,
  RESUME_READING,
} from "../../bible-canon"
import { CopyReferenceDirective } from "../../directives/copy-reference.directive"
import {
  KeepPlaceDirective,
  NOTE_MS,
} from "../../directives/keep-place/keep-place.directive"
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
import {
  BibleReaderAnimationService,
  LAYOUT_SETTLE_MS,
} from "../../services/bible-reader-animation.service"
import { BookService } from "../../services/book.service"
import {
  isPanelEntry,
  pageDepth,
  REVERT_STATE,
} from "../../services/depth-location-strategy"
import { HapticsService } from "../../services/haptics.service"
import { Mais365Service } from "../../services/mais365.service"
import {
  NativeChromeService,
  USER_SCROLL_WINDOW_MS,
} from "../../services/native-chrome.service"
import { NativeFootnotesService } from "../../services/native-footnotes.service"
import { NetworkService } from "../../services/network.service"
import { NotesService } from "../../services/notes.service"
import { OfflineDataService } from "../../services/offline-data.service"
import { OnboardingService } from "../../services/onboarding.service"
import { PastoralIndexState } from "../../services/pastoral-index-state.service"
import {
  type ChapterEpisode,
  PodcastPlayerService,
} from "../../services/podcast-player.service"
import { PreferencesService } from "../../services/preferences.service"
import { ReadingStyleService } from "../../services/reading-style.service"
import { SeoService } from "../../services/seo.service"
import { SplashService } from "../../services/splash.service"
import { StudyModeService } from "../../services/study-mode.service"
import { TextAlignService } from "../../services/text-align.service"
import { TextSelectionService } from "../../services/text-selection.service"
import {
  CHAPTER_STEP,
  OPENED_LINK,
  ToastService,
  UNDO_MS,
} from "../../services/toast.service"
import { VerseSelectionService } from "../../services/verse-selection.service"
import { pageReloaded } from "../../utils/page-reloaded"
import {
  introductionTitle,
  pageHeading,
  passageLabel,
} from "../../utils/passage-label"
import { isStandaloneApp } from "../../utils/platform"
import { scrollsTheText } from "../../utils/scroll-key"
import { markLinked } from "../../utils/shown-location"
import {
  isAddition,
  linkedVerses,
  parseVerseEnd,
  parseVerseRef,
  printedNumber,
  resolveVerseEndKey,
  resolveVerseKey,
  storedRange,
  type VerseEnd,
  type VerseRef,
  verseRefValue,
} from "../../utils/verse-ref"
import { AboutComponent } from "../about/about.component"
import {
  AutoScrollControlsComponent,
  chapterParts,
} from "../auto-scroll-controls/auto-scroll-controls.component"
import { BookIntroComponent } from "../book-intro/book-intro.component"
import { BookSelectorComponent } from "../book-selector/book-selector.component"
import { ChapterSelectorComponent } from "../chapter-selector/chapter-selector.component"
import { FootnotesBottomSheetComponent } from "../footnotes-bottom-sheet/footnotes-bottom-sheet.component"
import { HeaderComponent } from "../header/header.component"
import { StudyLayoutComponent } from "../study-layout/study-layout.component"
import { StudyTrailComponent } from "../study-trail/study-trail.component"
import { VerseComponent } from "../verse/verse.component"
import { VerseSelectionBarComponent } from "../verse-selection-bar/verse-selection-bar.component"
import { watchArrowScroll } from "./arrow-scroll"

/** How long scrolling must rest before the verse being read is noted. */
export const PLACE_REST_MS = 1000

/** How long «A tentar…» shows at least: offline, a retry fails at once, unseen. */
export const RETRY_FEEDBACK_MS = 1000

/** The key of no verse, for a link to one the chapter lacks. */
const NO_VERSE = -1

/**
 * The verse a reader was left at, for the one Back makes of the same chapter:
 * leaving for Pesquisar or the +365 page destroys it, and Back came to verse 1.
 */
let leftAt: { bookId: string; chapter: number; verse: string } | undefined
/** What a first visit at a shared passage is told, instead of the tour over it. */
const TOUR_OFFER = "É a primeira vez aqui? Veja como usar a app."
/** Long enough for the verse to be read and marked first. */
const TOUR_OFFER_DELAY_MS = 3000

/**
 * Which way a key turns: -1 back, 1 on, 0 neither. ← and → everywhere; in
 * pages, which don't scroll, the keys that would scroll do too. Space on a
 * button or a link is theirs.
 */
function keyStep(event: KeyboardEvent, paged: boolean): number {
  const { key, target } = event
  if (key === "ArrowLeft") return -1
  if (key === "ArrowRight") return 1
  if (!paged) return 0
  if (key === "PageUp" || key === "ArrowUp") return -1
  if (key === "PageDown" || key === "ArrowDown") return 1
  const pressable = "a, button, summary, [role=button]"
  if (key !== " " || (target instanceof Element && target.closest(pressable))) {
    return 0
  }
  return event.shiftKey ? -1 : 1
}

/** A chapter and the verse being read in it; none for its top. */
interface Place {
  bookId: string | null
  chapter: number | null
  verse: Verse["number"] | null
}

/**
 * Places the page's own history entry couldn't take, by the page's depth: with
 * a panel open its entry is on top, and goes to the next page opened; after a
 * step back the entry is already another page's.
 */
const notedPlaces = new Map<number, Place>()

@Component({
  selector: "bible-reader",
  templateUrl: "./bible-reader.component.html",
  styleUrl: "./bible-reader.component.css",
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
    KeepPlaceDirective,
    CopyReferenceDirective,
    AutoScrollControlsComponent,
    BookIntroComponent,
    RouterLink,
    VerseSelectionBarComponent,
    // Only ever used inside @defer: its own chunk, fetched when study mode
    // turns on, so nothing of study mode is in the first download.
    StudyLayoutComponent,
    StudyTrailComponent,
  ],
})
export class BibleReaderComponent implements OnInit, OnDestroy {
  private readonly notes = inject(NotesService)
  private autoScrollService = inject(AutoScrollService)
  private apiService = inject(BibleApiService)
  private bookService = inject(BookService)
  private preferencesService = inject(PreferencesService)
  private readingStyle = inject(ReadingStyleService)
  private readonly textAlign = inject(TextAlignService)
  private cdr = inject(ChangeDetectorRef)
  private router = inject(Router)
  // Read as the reader is built: the navigation is over before the books load.
  private readonly chooseChapter =
    this.router.currentNavigation()?.extras.info === CHOOSE_CHAPTER
  /** The page loaded again, by the reader or the system (a tab or web view let go). */
  private readonly reloaded = !this.router.navigated && pageReloaded()
  /** Or the app reopened: "/" passed the reader on. */
  private readonly reopened =
    this.reloaded ||
    this.router.currentNavigation()?.extras.info === RESUME_READING
  /** Built by a link's own navigation, to say where its passage goes on. */
  private readonly openedByLink = this.isLink(this.router.currentNavigation())
  /** At "/", which only passes the reader on to the passage last read. */
  private atHome = false
  /** Where the reader was, for the first chapter to open at; none for its top. */
  private resume?: Place
  /** Back to the reader from another page: where it was left. */
  private readonly cameBackTo = this.placeOfEntry()
  /** The verse being resumed at, until its scroll has run: the page is still at the top. */
  private resuming?: Verse["number"]
  private route = inject(ActivatedRoute)
  private animationService = inject(BibleReaderAnimationService)
  private analyticsService = inject(AnalyticsService)
  private networkService = inject(NetworkService)
  private offlineData = inject(OfflineDataService)
  private seoService = inject(SeoService)
  private indexState = inject(PastoralIndexState)
  private studyMode = inject(StudyModeService)

  /**
   * A page the reader hosts on the web, as it does the About page: the Índice
   * Bíblico-Pastoral, or the +365 plan. Resolved by its route, so it stays in
   * its own chunk and still renders while prerendering.
   */
  readonly indexPage: Type<unknown> | undefined =
    this.route.snapshot.data["indexPage"]

  /** How the header names a hosted page other than the index (+365). */
  readonly pageBook: Book | undefined = this.route.snapshot.data["pageBook"]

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
  private chapterSubscription?: Subscription
  private injector = inject(Injector)
  private platformId = inject(PLATFORM_ID)
  private host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement
  private pendingTasks = inject(PendingTasks)
  /** Set until the first chapter is on screen, or can't be. */
  private endFirstLoad?: () => void
  /** The page came with its chapter. */
  private prerendered = false
  private haptics = inject(HapticsService)
  private nativeChrome = inject(NativeChromeService)
  private verseSelection = inject(VerseSelectionService)
  private textSelection = inject(TextSelectionService)
  private destroyRef = inject(DestroyRef)
  private toast = inject(ToastService)
  private readonly announcer = inject(LiveAnnouncer)
  private onboarding = inject(OnboardingService)
  private splash = inject(SplashService)
  private tourOfferTimer?: ReturnType<typeof setTimeout>
  private bottomSheet = inject(MatBottomSheet)
  private nativeFootnotes = inject(NativeFootnotesService)
  private location = inject(Location)
  protected readonly backButton = inject(BackButtonService)
  protected readonly plan = inject(Mais365Service)
  private readonly player = inject(PodcastPlayerService)
  /**
   * Whether +365 reads the open chapter, looked up in page view on the web
   * (where the control is only the +365 player); null until known.
   */
  protected readonly chapterAudio = signal<boolean | null>(null)

  /**
   * The menu's «Mostrar/Esconder»: left out in pages where +365 doesn't read
   * the chapter, as there would be nothing to show.
   */
  /** The chapter's player open on its own, from the menu (owner: not through auto-scroll). */
  protected readonly listening = computed(() => this.player.mode() === "audio")

  /**
   * The menu's «Ouvir este capítulo»: null where the chapter has no audio;
   * true while a player is open, the apps' pages' own too, which hides their 🎧.
   */
  protected menuListening(): boolean | null {
    if (this.indexPage || !this.chapter) return null
    // Listening carries over to a chapter with no audio, where no player shows.
    const here =
      this.listening() && (this.chapterAudio() !== false || this.heldByPlan())
    const open = here || this.pagedPlayerOpen()
    return this.chapterAudio() || open ? open : null
  }

  /**
   * «Ouvir este capítulo» opens its player; the 🎧, selected while it is open,
   * closes it («Fechar o leitor»; owner), so no ✕ is needed beside it.
   */
  toggleListening(): void {
    // Open as the menu says it is: the apps' pages' own player too (review).
    if (this.listening() || this.pagedPlayerOpen()) {
      if (this.plan.active()) this.plan.end()
      this.player.stop()
      // Nothing plays any more: a sleep timer would carry into the next episode.
      this.player.setSleep(0)
      this.player.mode.set("scroll")
      this.onPlayerClosed()
      return
    }
    this.autoScrollService.stop()
    this.player.setClosedInPages(false)
    this.player.playOnOpen.set(true)
    this.player.mode.set("audio")
    // The card the first time, then as the reader last left it (owner).
    this.player.openCollapsed()
    this.cdr.markForCheck()
  }

  protected menuControlVisible(): boolean | null {
    const shown = this.showAutoScrollControls || this.heldByPlan()
    // A day under way plays its part whatever the chapter; one let go
    // (held only to keep its card) plays nothing here.
    const nothingHere =
      this.effectiveViewMode === "paged" &&
      !this.chapterAudio() &&
      !this.plan.active()
    return nothingHere ? null : shown
  }

  /**
   * The apps' pages show a chapter's +365 player, as the web's do: there's no
   * auto-scroll there, and nothing else opened it (owner, Android tablet).
   */
  /** "gen/3": the chapter shown. */
  private chapterKey(): string | null {
    return this.chapter ? `${this.chapter.bookId}/${this.chapter.number}` : null
  }

  /**
   * The control by the menu's choice: in the web's pages it is only the
   * player, so ✕ puts it away for the chapter there too (review).
   */
  protected controlShown(): boolean {
    return (
      this.showAutoScrollControls &&
      !(this.effectiveViewMode === "paged" && this.player.closedInPages())
    )
  }

  /**
   * The pages' chapter player showing, the apps' or the web's (its card, which
   * only the 🎧 can put away there: the menu has no auto-scroll in pages).
   */
  protected pagedPlayerOpen(): boolean {
    return (
      this.nativePagedPlayer() ||
      (this.effectiveViewMode === "paged" &&
        this.controlShown() &&
        !!this.chapterAudio())
    )
  }

  protected nativePagedPlayer(): boolean {
    return (
      this.nativeChrome.enabled &&
      this.effectiveViewMode === "paged" &&
      !!this.chapterAudio() &&
      !this.player.closedInPages()
    )
  }

  /**
   * A chapter's audio left playing on (search, then a result) where no
   * control will show to pause it: the menu's control off, no +365 day
   * holding one, not the apps' pages (which offer the chapter's own). Paused,
   * as the control itself would (review).
   */
  private pauseUncontrolledAudio(): void {
    const pagesOfferOne =
      this.nativeChrome.enabled && this.effectiveViewMode === "paged"
    if (
      this.player.playing() &&
      !this.plan.active() &&
      !this.showAutoScrollControls &&
      !this.heldByPlan() &&
      !this.listening() &&
      !pagesOfferOne
    ) {
      this.player.pause()
    }
  }

  private lookUpChapterAudio(): void {
    const chapter = this.chapter
    // The apps' pages keep the last answer while the next is asked: cleared,
    // the player unmounted mid-⏭ and the chapter stepped to paused.
    // Listening on the web too (review: ⏭ there lost the play-on and paused).
    if ((!this.nativeChrome.enabled && !this.listening()) || !chapter)
      this.chapterAudio.set(null)
    if (!chapter) return
    // Every view: the menu's «Ouvir este capítulo» needs it too.
    this.player
      .episodesFor(chapter.bookId, chapter.number)
      .pipe(takeUntil(this.destroy$))
      .subscribe((episodes) => {
        if (this.chapter !== chapter) return
        this.chapterAudio.set(episodes.length > 0)
        this.chapterAudioFor = this.chapterKey()
        this.restoreOrPause(episodes)
        // Still in pages: turned back to scrolling meanwhile, the control
        // there has the audio (review).
        if (this.pagesDecideAudio && this.effectiveViewMode === "paged") {
          this.pagesDecideAudio = false
          this.pauseUnlessPagesPlay()
        }
      })
  }

  /**
   * The player's controls mount only once something asks for them, so the
   * reader decides for them: the chapter left playing at the last close comes
   * back (only in the chapter the app opens on), and audio playing over a
   * chapter with no episode, so with no card to pause it, is paused (review).
   */
  private restoreOrPause(episodes: ChapterEpisode[]): void {
    if (this.plan.active()) return
    if (!episodes.length) {
      if (!this.controlShown() && !this.heldByPlan()) this.player.pause()
      return
    }
    const last = this.player.lastHeard
    if (!last || this.player.current()) return
    // A chapter read in parts saves the part's own start, not the API's.
    const left = [...episodes, ...(chapterParts(episodes) ?? [])].some(
      (each) => each.url === last.url && each.start === last.start,
    )
    // The controls, mounted by the mode, take the place from here.
    if (left) this.player.mode.set("audio")
    else this.player.forgetLast()
  }

  /** The chapter `chapterAudio` answers for ("gen/3"). */
  private chapterAudioFor: string | null = null
  /** Turned to pages before knowing if they'd show a player: decide once known. */
  private pagesDecideAudio = false

  /** The apps' pages carry a chapter's audio in their own player, else it's paused. */
  private pauseUnlessPagesPlay(): void {
    if (!this.plan.active() && !this.nativePagedPlayer()) this.player.pause()
  }
  /**
   * A +365 day shows its player even with the control hidden, and keeps it
   * once the day lets go (another episode played, the stream failed): only
   * the menu takes it away, so it never vanishes under what it plays. A day
   * heard out leaves «Ouvir», and the hold with it: else auto-scroll buttons
   * nobody turned on came up.
   */
  protected readonly heldByPlan = linkedSignal<
    { active: boolean; listening: boolean },
    boolean
  >({
    source: () => ({
      active: !!this.plan.active(),
      listening: this.listening(),
    }),
    computation: ({ active, listening }, previous) =>
      active || (listening && (previous?.value ?? false)),
  })
  /** The verses a link asked to open the notes of, until the chapter is here. */
  private linkedNotes: string | null = null
  private dismissLinkedNotes?: () => void
  private stopTrackingScroll?: () => void
  private arrowWatch?: ReturnType<typeof watchArrowScroll>
  /**
   * On a phone the chapter arrows stay out of the text's way: from a chapter's
   * opening (the prerendered page too) until the reader scrolls up, and from a
   * scroll down after a step.
   */
  private arrowsScrolledAway = signal(true)
  /** Too short to scroll: nothing to bring the arrows back with. */
  private chapterFits = signal(false)
  /** Auto-scroll has controls at the foot: the arrows stay up with them. */
  protected get arrowsAway(): boolean {
    return (
      this.arrowsScrolledAway() &&
      !this.chapterFits() &&
      !this.showAutoScrollControls &&
      !this.autoScrollService.autoScrollEnabled
    )
  }
  private unregisterBackCloser = this.backButton.register(
    (all) => {
      if (!this.bookDrawer?.opened) return false
      // The chapters of a book chosen: Back goes to the books, then closes.
      if (this.pickedBook && !all) this.backToBooks()
      else this.bookDrawer.close()
      return true
    },
    () => !!this.bookDrawer?.opened,
  )

  @ViewChild("bookDrawer")
  bookDrawer!: MatDrawer

  @ViewChild("container")
  container!: MatDrawerContainer

  private drawerContentRef?: ElementRef<HTMLElement>

  /**
   * Until when the app's own scroll to a verse is under way: a link tapped
   * just before it counted as the reader scrolling down, and the arrows went.
   */
  private arrowsHeldUntil = 0
  private arrowsHold?: ReturnType<typeof setTimeout>

  /** The text's scroller, which also hides the iOS bars as it scrolls. */
  @ViewChild(MatDrawerContent, { read: ElementRef })
  set drawerContent(content: ElementRef<HTMLElement> | undefined) {
    if (content?.nativeElement === this.drawerContentRef?.nativeElement) return
    this.drawerContentRef = content
    this.stopTrackingScroll?.()
    this.arrowWatch?.stop()
    this.stopTrackingScroll = content
      ? this.nativeChrome.trackScroll(content.nativeElement)
      : undefined
    // Not on the server, which has no layout to watch.
    this.arrowWatch =
      content && isPlatformBrowser(this.platformId)
        ? watchArrowScroll(
            content.nativeElement,
            (away) => this.arrowsScrolledAway.set(away),
            () =>
              this.autoScrollService.autoScrollEnabled ||
              performance.now() < this.arrowsHeldUntil,
            (fits) => this.chapterFits.set(fits),
          )
        : undefined
  }
  get drawerContent(): ElementRef<HTMLElement> {
    return this.drawerContentRef as ElementRef<HTMLElement>
  }

  @ViewChild(UnifiedGesturesDirective) gestures!: UnifiedGesturesDirective
  @ViewChild(PagedNavigationDirective) pagedNav?: PagedNavigationDirective
  @ViewChild(KeepPlaceDirective) keepPlace?: KeepPlaceDirective

  @ViewChild("bookDrawerCloseButton") bookDrawerCloseButton!: ElementRef
  @ViewChild("chapterDrawerCloseButton") chapterDrawerCloseButton!: ElementRef
  @ViewChild("bookContainer") bookContainer!: ElementRef

  @ViewChild("bookBlock") bookBlock!: ElementRef

  book!: Book
  books: Book[] = []

  /** The verse +365 is reading, marked and kept in view (read-along). */
  protected readonly readingVerse = signal<number | null>(null)
  /** The verse +365 reads now, marked (read-along). */
  onReadingVerse(verse: number | null): void {
    this.readingVerse.set(verse)
  }

  /**
   * Read-along in pages: the control asks for the next page once the reading
   * leaves this one, or for the page a verse starts on.
   */
  onPageTurn(target: "next" | HTMLElement): void {
    if (this.effectiveViewMode !== "paged") return
    const behavior = window.matchMedia?.("(prefers-reduced-motion: reduce)")
      .matches
      ? "auto"
      : "smooth"
    if (target === "next") this.pagedNav?.nextPage(behavior)
    else this.pagedNav?.scrollToPage(target, behavior)
  }

  /** A book's short name, "Génesis", for the +365 card's caption. */
  bookName(id: string): string {
    return this.books.find((book) => book.id === id)?.shortName ?? ""
  }
  /** The book list could not be loaded and nothing is cached. */
  booksUnavailable = false
  /** Whether to say the books are loading while there's nothing to show. */
  showLoading = false
  /** The loading is the Bible's first download, not a read of the copy kept. */
  firstDownload = false
  /** Only an installed app downloads the Bible; a browser's tab never does. */
  readonly installedApp = isStandaloneApp()
  retryingBooks = false /** The first chapter opened could not be loaded: there is none to stay on. */
  chapterUnavailable = false
  retryingChapter = false
  /** Loads that chapter again, as it was asked for. */
  private retryChapterLoad?: () => void
  private reconnected = false
  /** Until when a retry shows as under way, though it already failed. */
  private retryFeedbackUntil = 0
  private retryFeedbackTimer?: ReturnType<typeof setTimeout>
  chapterNumber = 1
  chapter?: Chapter

  /** The verses that open a section of the chapter (the player's ticks); the same array while the chapter is. */
  get sectionStarts(): number[] {
    const chapter = this.chapter
    if (this.sectionsOf?.chapter !== chapter) {
      // A heading at a verse's end (after its words) opens the next verse:
      // the data keeps «Anúncio do nascimento de João» on Lc 1,4 (owner saw 4).
      const verses = chapter?.verses ?? []
      const starts = [
        ...new Set(
          verses.flatMap((verse, i) =>
            verse.text.flatMap((part, at) =>
              part.type !== "section"
                ? []
                : verse.text
                      .slice(at + 1)
                      // Poetry (quote) is text too: Job's, the psalms' headings (review).
                      .some(
                        (after) =>
                          after.type === "text" || after.type === "quote",
                      )
                  ? [verse.number]
                  : (verses[i + 1]?.number ?? []),
            ),
          ),
        ),
      ]
      this.sectionsOf = { chapter, starts }
    }
    return this.sectionsOf?.starts ?? []
  }
  private sectionsOf?: { chapter?: Chapter; starts: number[] }

  bookParam: string | null = null
  chapterParam: string | null = null
  showBooks = true
  /** The book chosen in the drawer's list, whose chapters it then shows. */
  pickedBook?: Book
  pickedChapters: Chapter[] = []
  /** The book gone back from: the list, built anew, opens at it. */
  leftBookId?: string
  private autoScrollControlsPreference = false

  /**
   * Derived rather than tracked: the controls belong on screen when the reader
   * asked for them and the text scrolls, which study mode always does. The
   * paged view has no scrolling, but on the web the control still plays +365
   * there; the apps' native bar has no +365 mode there, so it stays off
   * (it could only offer auto-scroll, and the menu can't hide it).
   */
  get showAutoScrollControls(): boolean {
    return (
      this.autoScrollControlsPreference &&
      (this.studyModeActive ||
        this.viewMode === "scrolling" ||
        !this.nativeChrome.enabled)
    )
  }
  viewMode: "scrolling" | "paged" = "scrolling"

  isNavigatingForwards = false
  isNavigatingBackwards = false
  /** The step back under way (the player's ⏮) opens the chapter at its start, not its end. */
  private landAtStart = false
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

  get effectiveViewMode(): "scrolling" | "paged" {
    // Study mode always scrolls: its panel follows the scroll position, and a
    // paged column has none. Folding a side column widens the measure instead.
    return this.isPage || this.studyModeActive ? "scrolling" : this.viewMode
  }

  /**
   * Whether study mode's columns are the layout: the reader asked, the window
   * fits it, this is the website, and the page is a chapter (About and the
   * index stay in the plain reader). The layout itself is a lazy chunk.
   */
  get studyModeActive(): boolean {
    return this.studyMode.shown() && !this.isPage
  }

  private studyWas = this.studyMode.shown()
  /** The verse being read when the layout switched, to put back at the top. */
  private studyReading?: string
  /**
   * The verse noted at the last switch, kept while it is on screen and the
   * reader has not touched the page: a page starts before the verse put on it,
   * so noted anew at each switch the place walked back through the chapter.
   */
  private carried?: string
  /**
   * The verse being read as the scrolling last rested, and the window's width
   * then. A resize that switches layout has squeezed or stretched the old one
   * by the time it is heard of: what shows there is another verse, or none.
   */
  private rested?: { verse?: string; width: number }

  /**
   * Switching layout swaps the element that scrolls, and left at that dropped a
   * reader halfway down a chapter at the top of it. The verse being read is
   * noted before the swap and put back after: when the layout is on screen for
   * study mode (it comes up a moment after the swap), at once on the way out.
   */
  constructor() {
    // Scrolled or turned since, the reader is where the screen says.
    // Not for a zoom, which can itself switch the layout.
    const moved = (event: Event) => {
      const { ctrlKey, metaKey, key } = event as KeyboardEvent
      if (ctrlKey || metaKey || key === "Shift" || key === "Alt") return
      this.carried = undefined
    }
    const inputs = ["wheel", "touchstart", "pointerdown", "keydown"]
    const doc = inject(DOCUMENT)
    for (const type of inputs) {
      doc.addEventListener(type, moved, { capture: true, passive: true })
    }
    this.destroyRef.onDestroy(() => {
      for (const type of inputs) {
        doc.removeEventListener(type, moved, { capture: true })
      }
    })
    let styled = false
    effect(() => {
      this.readingStyle.font()
      this.readingStyle.spacing()
      this.textAlign.choice()
      // The first is the text as it opens: nothing has moved.
      if (!styled) {
        styled = true
        return
      }
      this.onTextReflow()
      // And once a typeface not used before has arrived.
      void document.fonts.ready.then(() => this.onTextReflow())
    })
    // The text moved on under the verse chosen, away from its actions.
    effect(() => {
      if (this.verseSelection.count()) this.autoScrollService.stop()
    })
    effect(() => {
      const active = this.studyMode.shown()
      untracked(() => {
        if (active === this.studyWas) return
        this.studyReading =
          this.resuming !== undefined
            ? `${this.resuming}`
            : this.book && this.bookBlock
              ? this.rested && this.rested.width !== window.innerWidth
                ? this.rested.verse
                : this.verseBeingRead(this.studyWas, this.carried)?.id
              : undefined
        this.carried = this.studyReading
        this.resuming = undefined
        this.studyWas = active
        // The drawer goes unclosed, and its chosen book would outlast it.
        this.pickedBook = undefined
        this.leftBookId = undefined
        if (!active) {
          afterNextRender(() => this.restoreReading(), {
            injector: this.injector,
          })
        }
      })
    })
  }

  onStudyReady(): void {
    this.restoreReading()
  }

  private restoreReading(): void {
    const id = this.studyReading
    this.studyReading = undefined
    // The text's element is looked up through a view query, which is only as
    // fresh as the reader's last pass: draw first, so it is the layout's now.
    if (id) this.cdr.detectChanges()
    const verse = id
      ? (
          this.bookBlock?.nativeElement as HTMLElement | undefined
        )?.querySelector<HTMLElement>(`[id="${id}"]`)
      : null
    if (!verse) return
    if (this.effectiveViewMode === "paged") {
      this.pagedNav?.scrollToPage(verse, "instant")
    } else {
      // Its number: WebKit takes the inline verse to the top of the chapter.
      const start = verse.querySelector(".verseNumber") ?? verse
      start.scrollIntoView({ block: "start" })
    }
  }

  /** What scrolls the text: the drawer's content, or study mode's pane. */
  private get scrollHost(): HTMLElement | undefined {
    return this.studyModeActive
      ? ((
          this.bookContainer?.nativeElement as HTMLElement | undefined
        )?.closest<HTMLElement>(".study-pane") ?? undefined)
      : this.drawerContent?.nativeElement
  }

  /** Whether this book has an introduction to read, loaded or not yet fetched. */
  get hasIntro(): boolean {
    return (
      !!this.book?.introduction?.length || !!BookService.introSlugFor(this.book)
    )
  }

  get printTitle(): string {
    // The chapter on screen: the book changes before its text arrives.
    return pageHeading(
      this.shown?.book ?? this.book,
      this.shown?.chapter ?? this.chapterNumber,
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

  /** The verse of a link's address that Back's restored place replaces. */
  private staleLinkVerse:
    | { book: string; chapter: number | undefined; verse: string }
    | undefined

  /** Arrived by Back (or Forward): the way back from Pesquisar, +365… */
  private readonly cameBack =
    this.router.currentNavigation()?.trigger === "popstate"

  /**
   * The verse being read, as links name it: the one +365 plays while the text
   * follows it, else the one at the top. Undefined at the title.
   */
  private currentVerse(): string | undefined {
    const chapter = this.chapter
    if (!chapter) return undefined
    const playing = this.readingVerse()
    const key = playing === null ? this.verseBeingRead()?.id : `${playing}`
    if (!key || key === "0") return undefined
    // Kept as printed, as links name it: the key differs in Sir 1, Zec 3 (review).
    const verse = chapter.verses?.find((v) => `${v.number}` === key)
    return verse
      ? `${verseRefValue(verse, chapter.bookId, chapter.number)}`
      : key
  }

  ngOnInit(): void {
    // Read as the navigation starts: by ngOnDestroy the DOM is gone, and the
    // verse reads as none (Back from Pesquisar came to verse 1).
    if (isPlatformBrowser(this.platformId) && !this.indexPage) {
      this.router.events
        .pipe(
          filter((event) => event instanceof NavigationStart),
          takeUntil(this.destroy$),
        )
        .subscribe(() => {
          const verse = this.currentVerse()
          // Nothing to remember (a title, an error): none, not an older verse (review).
          leftAt =
            verse && this.chapter
              ? {
                  bookId: this.chapter.bookId,
                  chapter: this.chapter.number,
                  verse,
                }
              : undefined
        })
    }

    // The chapter that wouldn't load offline, once the network is back.
    this.networkService.isOffline$
      ?.pipe(
        filter((offline) => !offline),
        takeUntil(this.destroy$),
      )
      .subscribe(() => {
        if (!this.chapterUnavailable) return
        // Mid-retry, or while its spinner stays up: again once that is over.
        this.reconnected = this.retryingChapter
        this.retryChapter()
      })
    this.textSelection.watch(
      () => this.bookBlock?.nativeElement,
      this.destroyRef,
    )
    // Waiting on IndexedDB doesn't count as work. Once the app is stable the
    // splash leaves, and hydration deletes the server DOM it hasn't claimed:
    // the text would blank out.
    this.prerendered = !!this.host.querySelector(".chapterBlock")
    if (isPlatformBrowser(this.platformId)) {
      this.endFirstLoad = this.pendingTasks.add()
    }
    // Otherwise the page is blank until the books load, which on a first
    // launch downloads the Bible.
    this.showLoading = isPlatformBrowser(this.platformId) && !this.prerendered
    this.firstDownload =
      this.showLoading &&
      this.installedApp &&
      !this.offlineData.isBibleDownloaded()

    const storedSpeed = this.preferencesService.getAutoScrollSpeed()
    if (storedSpeed) {
      this.autoScrollService.setAutoScrollLinesPerSecond(storedSpeed)
    }

    this.viewMode = this.preferencesService.getViewMode()

    this.autoScrollControlsPreference =
      this.preferencesService.getAutoScrollControlsVisible()
    this.bookService.books$
      .pipe(takeUntil(this.destroy$))
      .subscribe((books) => {
        this.books = books
        this.cdr.markForCheck()
      })

    this.watchPlace()

    // Its page needs neither the books nor a route to read: it is all here.
    if (this.indexPage) {
      this.book = this.pageBook ?? PASTORAL_INDEX_BOOK
      this.getChapter(1)
      return
    }

    this.route.paramMap.pipe(takeUntil(this.destroy$)).subscribe((params) => {
      this.atHome = !params.get("book")
    })

    this.bookService.booksUnavailable$
      .pipe(takeUntil(this.destroy$))
      .subscribe((unavailable) => {
        this.booksUnavailable = unavailable
        if (unavailable) {
          this.firstLoadOver()
          // Nothing to read, e.g. a first launch offline: the About page is
          // in the app, and keeps the header and its menu in reach.
          if (!this.book) {
            this.book = this.bookService.getAboutBook()
            this.getChapter(1)
          }
        }
        this.cdr.markForCheck()
      })

    // The first address read below is a reloaded one, whose verse is passed over.
    let readOn = false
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

          const queryParams: Params =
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

            // Back to a chapter left for Pesquisar or +365: at the verse read
            // there. A verse link's address still names its verse, though the
            // reader read on (Pixel: /jo/10?verseStart=11, read to 18, +365,
            // Back jumped to 11).
            const back = this.cameBack ? leftAt : undefined
            leftAt = undefined
            const restored =
              this.bookParam &&
              back?.bookId === this.book.id &&
              back.chapter === this.chapterNumber
                ? back.verse
                : undefined
            const backOverLink = !!restored && !!queryParams["verseStart"]
            if (backOverLink)
              this.staleLinkVerse = {
                book: this.book.id,
                chapter: this.chapterNumber,
                verse: queryParams["verseStart"],
              }

            this.linkedNotes = queryParams["notes"] ?? null
            if (this.reopened && !this.linkedNotes) {
              this.resume = {
                bookId: this.preferencesService.getLastBookId(),
                chapter: this.preferencesService.getLastChapterNumber(),
                verse: this.preferencesService.getLastVerse(),
              }
            } else if (this.cameBackTo) {
              this.resume = this.cameBackTo
            }
            // The address keeps the verse a link led to, which the reader may
            // have read on from before the page was loaded again.
            // After a reload, no verse may also mean the link's own is shown.
            readOn =
              this.resume?.bookId === this.book.id &&
              this.resume.chapter === this.chapterNumber &&
              (this.resume === this.cameBackTo ||
                (this.reloaded && this.resume.verse !== null))
            const parsedVerseStart = readOn
              ? undefined
              : parseVerseRef(restored ?? queryParams["verseStart"])
            const parsedVerseEnd = parseVerseEnd(
              queryParams["verseEnd"],
              queryParams["verses"],
              queryParams["verseStart"],
              this.chapterNumber,
            )

            // Browser-only: while prerendering, this navigation would make
            // Angular emit a "Redirecting" stub instead of the page content.
            if (isPlatformBrowser(this.platformId)) {
              this.router.navigate(
                [
                  this.bookService.getUrlAbrv(this.book),
                  this.bookService.getChapterUrlSegment(this.chapterNumber),
                ],
                {
                  queryParams: backOverLink
                    ? { ...queryParams, verseStart: null, verseEnd: null }
                    : Object.keys(queryParams).length
                      ? queryParams
                      : {},
                  replaceUrl: true,
                  // The link's own, in another spelling of the book.
                  ...(this.openedByLink && { info: OPENED_LINK }),
                  ...(this.atHome && { info: RESUME_READING }),
                },
              )
            }
            this.getChapter(
              this.chapterNumber,
              parsedVerseStart,
              parsedVerseEnd,
              restored === undefined && queryParams["highlight"] !== "false",
            )
            if (this.chooseChapter) this.listChapters()
          }

          return combineLatest([this.route.paramMap, this.route.queryParamMap])
        }),
        takeUntil(this.destroy$),
      )
      .subscribe(([params, queryParams]) => {
        const bookParam = params.get("book") || "about"
        const chapterParam = this.bookService.parseChapterUrlSegment(
          params.get("chapter"),
        )
        const tempBook = this.bookService.findUrlBook(bookParam, chapterParam)
        // The address Back came to, still naming the verse the reader left: not
        // a link to scroll to again, until the redirect strips it.
        const marked = this.staleLinkVerse
        // The route's segment is a book's abbreviation ("jo"), the mark holds its id ("jhn").
        const stale =
          marked !== undefined &&
          tempBook.id === marked.book &&
          chapterParam === marked.chapter &&
          queryParams.get("verseStart") === marked.verse
        // Only this one emission: a later link to the same verse is a real link.
        this.staleLinkVerse = undefined
        // Back or Forward to a chapter: where it was left, over a link's verse.
        const place = this.placeOfEntry()
        const left =
          place?.bookId === tempBook.id && place.chapter === chapterParam
            ? place
            : undefined
        const verseStartParam =
          readOn || left || stale
            ? undefined
            : parseVerseRef(queryParams.get("verseStart"))
        readOn = false
        const verseEndParam = stale
          ? undefined
          : parseVerseEnd(
              queryParams.get("verseEnd"),
              queryParams.get("verses"),
              queryParams.get("verseStart"),
              chapterParam,
            )

        const highlight =
          queryParams.get("highlight") === null
            ? true
            : queryParams.get("highlight") === "true"

        this.linkedNotes = queryParams.get("notes")
        // A new query comes before its params, paired with the chapter left.
        const now = this.route.snapshot?.paramMap
        const paired =
          !now ||
          (now.get("book") === params.get("book") &&
            now.get("chapter") === params.get("chapter"))
        if (paired && !left) {
          this.sayWhereLinkGoesOn(tempBook, chapterParam, queryParams)
        }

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
            this.scrollToVerse(verseStartParam, verseEndParam, highlight)
          } else if (left && this.chapter) {
            this.resumeAt(left.verse)
          }
          this.openLinkedNotes()
          return
        }

        this.book = tempBook
        if (left) this.resume = left
        this.getChapter(chapterParam, verseStartParam, verseEndParam, highlight)
        this.bookDrawer?.close()
      })
  }

  ngOnDestroy(): void {
    clearTimeout(this.tourOfferTimer)
    clearTimeout(this.arrowsHold)
    this.onboarding.settleFirstVisitOffer()
    // Back would let a pick go that no page shows, and the hint show over
    // another page.
    this.verseSelection.clear()
    this.verseSelection.withdrawHint()
    // Nor may a load still on its way (an introduction's body) apply here,
    // which would hand the selection a passage no reader shows.
    this.chapterRequest++
    // Nor notes that wait for the splash to go.
    this.linkedNotes = null
    this.dismissLinkedNotes?.()
    this.firstLoadOver()
    this.unregisterBackCloser()
    clearTimeout(this.retryFeedbackTimer)
    this.destroy$.next()
    this.destroy$.complete()
    this.chapterSubscription?.unsubscribe()
    this.animationService.cancelPendingRealign()
    this.stopTrackingScroll?.()
    this.arrowWatch?.stop()
    // AutoScrollService handles its own cleanup now if we stop it, or the component stopping it
  }

  private firstLoadOver(): void {
    this.endFirstLoad?.()
    this.endFirstLoad = undefined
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
    this.landAtStart = false
    this.slideTo = { bookId: this.book.id, chapter: target }
    this.stepCount++
    // A tap during the slide goes on from there.
    this.rebuildChapterLinks()
    this.pagedNav?.holdTurns()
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
   * Android's chapter 1 of a book with an introduction: the card above the
   * text leads to it, which only the picker otherwise shows. Elsewhere ‹ is at
   * hand at a chapter's top, where the bars always show.
   */
  get introCard(): boolean {
    return (
      this.nativeChrome.android &&
      !!this.chapter &&
      this.effectiveViewMode === "scrolling" &&
      !this.isPage &&
      this.chapterNumber === 1 &&
      this.hasIntro
    )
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

  /** Counts the steps, so a passed one's scroll releases no held turns. */
  private stepCount = 0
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

  /**
   * The chapter before. In the paged view ‹ opens it at its end, where the
   * reader came from; the player's ⏮ (`fromStart`) opens it at its first page.
   */
  goToPreviousChapter(fromStart = false): void {
    if (this.keyRepeating) return
    const target = this.stepFrom - 1
    if (target >= this.minChapter) {
      this.haptics.light()
      this.prepareChapterNavigation(false)
      this.landAtStart = fromStart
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
    this.pagedNav?.releaseTurns(false)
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
    // Optional: study mode's rail has no drawer to close.
    this.bookDrawer?.close()
  }

  /**
   * The drawer's list: a book with chapters shows them, to choose from; one
   * without (a single chapter, an introduction, the index) opens at once.
   */
  onDrawerBookSubmit(event: { bookId: string }) {
    const book = this.bookService.findBook(event.bookId)
    const count = book?.chapterCount ?? 0
    if (
      !book ||
      book.introSlug ||
      book.id === PASTORAL_INDEX_BOOK.id ||
      count < 2
    ) {
      this.onBookSubmit(event)
      return
    }
    this.pickedBook = book
    // The list names no chapters until a book is read: numbers, then.
    const chapters =
      book.chapters ??
      Array.from({ length: book.chapterCount }, (_, i) => ({
        bookId: book.id,
        number: i + 1,
      }))
    this.pickedChapters =
      book.introduction?.length || BookService.introSlugFor(book)
        ? [{ bookId: book.id, number: 0, title: "Introdução" }, ...chapters]
        : chapters
    this.cdr.markForCheck()
    this.focusInDrawer(".chapterSelectorButton[tabindex='0']")
  }

  /** The drawer's chapters of the book being opened. Not in study mode, whose
   *  rail lists them and whose layout takes the drawer's place. */
  private listChapters(): void {
    afterNextRender(
      () => {
        const study = this.studyMode.active() && !this.studyMode.failed()
        if (!this.bookDrawer || study) return
        this.onDrawerBookSubmit({ bookId: this.book.id })
        void this.bookDrawer
          .open()
          .then(() =>
            this.focusInDrawer(".chapterSelectorButton[tabindex='0']"),
          )
      },
      { injector: this.injector },
    )
  }

  onPickedChapterSubmit(event: { chapterNumber: number }) {
    const book = this.pickedBook
    if (book)
      this.goToPassage({ bookId: book.id, chapter: event.chapterNumber })
    this.bookDrawer?.close()
  }

  /** From a book's chapters to the list, with the book as it was left. */
  backToBooks(event?: Event): void {
    event?.stopPropagation()
    event?.preventDefault()
    const id = this.pickedBook?.id
    this.leftBookId = id
    this.pickedBook = undefined
    this.cdr.markForCheck()
    this.focusInDrawer(`[data-book-id="${id}"]`)
  }

  private focusInDrawer(selector: string): void {
    afterNextRender(
      () =>
        this.host
          .querySelector<HTMLElement>(`.bookSelector ${selector}`)
          ?.focus(),
      { injector: this.injector },
    )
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
    verseEnd?: VerseEnd,
    highlight = true,
  ) {
    this.pendingChapter = chapter
    // The last link's verses: not this chapter's, which may share their numbers.
    markLinked()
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
        this.endRetry()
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
      // No player on this screen to pause it: a chapter's audio stops here
      // rather than play on unseen (blind test, offline). A +365 day keeps on.
      if (!this.plan.active()) this.player.pause()
      // No verse will be in view for the tour toast, and the picker hint
      // (which waits on it) would never play.
      this.onboarding.settleFirstVisitOffer()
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
    this.firstLoadOver()
    // Opened cold, the address already names the chapter asked for: it keeps
    // its verse and notes, for a retry or a reload to open.
    if (!this.shown) {
      console.error(error)
      if (!this.retryingChapter) this.endRetry()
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

  private endRetry(): void {
    this.retryingChapter = false
    const again = this.reconnected && this.chapterUnavailable
    this.reconnected = false
    if (again) this.retryChapter()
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
    verseEnd?: VerseEnd,
    highlight = true,
  ): void {
    // Only in the chapter it was noted in: the first load may have failed, and
    // the reader gone to another.
    const resumeVerse =
      !verseStart &&
      this.book.id === this.resume?.bookId &&
      chapter === this.resume.chapter
        ? (this.resume.verse ?? undefined)
        : undefined
    this.resume = undefined
    this.resuming = undefined
    // Paged view lays the text out anew and a verse link moves it, so those
    // still reveal it. Otherwise it's in place, and the reader may have scrolled.
    // The index is never slid in: the transform would make its container, not
    // the viewport, the home of its fixed letter bar while it runs.
    const alreadyShown =
      !!this.indexPage ||
      (this.prerendered &&
        !!this.endFirstLoad &&
        !verseStart &&
        resumeVerse === undefined &&
        this.effectiveViewMode === "scrolling" &&
        !this.isNavigatingForwards &&
        !this.isNavigatingBackwards)

    if (!alreadyShown) this.resetContainerForRepaint()
    this.slideOut = undefined

    this.chapter = chapterData
    this.chapterNumber = chapter
    // A step keeps them at hand, to tap on through the chapters.
    this.arrowsScrolledAway.set(
      !this.isNavigatingBackwards && !this.isNavigatingForwards,
    )
    // Until this chapter is measured: the last one's would flash them.
    this.chapterFits.set(false)
    this.lookUpChapterAudio()
    this.pauseUncontrolledAudio()
    // Verse numbers start over with each chapter.
    this.linkedVerse = this.carried = this.rested = undefined
    this.verseSelection.setChapter(this.book, chapter, chapterData.verses)
    if (chapterData.verses?.length) this.verseSelection.offerHint()
    // An introduction has no verses for the hint to speak of.
    else this.verseSelection.withdrawHint()
    // Not the About page shown for want of the books: the passage asked for
    // (the address) is what a failed first load must keep.
    const before = this.shown
    this.shown = this.booksUnavailable
      ? undefined
      : { book: this.book, chapter }
    // The page a reader arrives at is read by itself; the next one is not.
    if (
      before &&
      this.shown &&
      !this.indexPage &&
      (before.book.id !== this.book.id || before.chapter !== chapter)
    ) {
      void this.announcer.announce(
        this.book.id === "about"
          ? this.book.name
          : chapter === 0
            ? introductionTitle(this.book)
            : passageLabel(this.book, chapter),
      )
    }
    this.chapterUnavailable = false
    this.retryingChapter = false
    this.reconnected = false
    this.retryChapterLoad = undefined
    // The step has landed: the links go around this chapter, not past it.
    const startAtBottom = this.isNavigatingBackwards
    const atEnd = startAtBottom && !this.landAtStart
    this.landAtStart = false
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
    this.arrowWatch?.chapterShown()

    // Only a chapter opened at an end of it has pages left to turn.
    if (verseStart || resumeVerse !== undefined || alreadyShown) {
      this.pagedNav?.releaseTurns(false)
    }

    if (verseStart) {
      this.scrollToVerse(verseStart, verseEnd, highlight)
    } else if (resumeVerse !== undefined) {
      this.resumeAt(resumeVerse)
    } else if (!alreadyShown) {
      const step = ++this.stepCount
      this.animationService.scrollToTop(
        this.scrollHost,
        this.bookContainer?.nativeElement,
        this.effectiveViewMode,
        startAtBottom,
        () => {
          if (atEnd) this.pagedNav?.scrollToEnd()
          else this.pagedNav?.openAtStart()
          if (step === this.stepCount) this.pagedNav?.releaseTurns(true)
        },
        !atEnd,
      )
    }

    // Not the About page shown for want of the books: the passage saved is
    // the one to open once they load. Nor the index: it is no passage.
    // Nor "/", which shows the About page for a moment as it passes the reader
    // on: the passage's own page reads what is saved after it.
    if (!this.booksUnavailable && !this.indexPage && !this.atHome) {
      this.preferencesService.setLastBookId(this.book.id)
      this.preferencesService.setLastChapterNumber(this.chapterNumber)
      this.preferencesService.setLastVerse(resumeVerse ?? null)
    }
    this.firstLoadOver()
    this.scheduleTourOffer()
    afterNextRender(
      () => {
        this.openLinkedNotes()
        this.focusTextIfLost()
      },
      { injector: this.injector },
    )
  }

  /**
   * Focus lost with the page left (search, ‹ ›, the chapter picker): to the
   * text, so PageDown, Space and ↓ scroll it (blind playtest: nothing moved
   * until a note was tabbed to). Not a chapter a +365 day turned the reader
   * to: its player takes focus there.
   */
  private focusTextIfLost(): void {
    const chapter = this.chapter
    const day = this.plan.active()
    const dayReadsIt =
      this.player.throughEpisode() &&
      !!chapter &&
      !!day?.readings.some(
        (reading) =>
          reading.bookId === chapter.bookId &&
          reading.chapter === chapter.number,
      )
    if (dayReadsIt) return
    const text = this.drawerContent?.nativeElement
    if (!text || typeof document === "undefined") return
    const active = document.activeElement
    if (active && active !== document.body) return
    text.tabIndex = -1
    text.focus({ preventScroll: true })
  }

  /**
   * A first visit that came to a passage is offered the tour, once, a few
   * seconds after the verse is in view; never over a selection, and only once
   * a toast that is up («Continua em») has gone.
   */
  private scheduleTourOffer(): void {
    if (!this.onboarding.firstVisitOfferOwed || this.tourOfferTimer) return
    this.tourOfferTimer = setTimeout(() => {
      this.tourOfferTimer = undefined
      // The tour opened (and settled the offer) during the delay.
      if (!this.onboarding.firstVisitOfferOwed || this.onboarding.isOpen) return
      const free = !this.verseSelection.count()
      if (free && this.toast.showing) {
        this.scheduleTourOffer()
        return
      }
      this.onboarding.settleFirstVisitOffer(free)
      if (!free) return
      this.toast.show(TOUR_OFFER, {
        action: "Ver",
        duration: UNDO_MS,
        onAction: () => this.onboarding.open("menu"),
      })
    }, TOUR_OFFER_DELAY_MS)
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
    // The sheet would open over the splash.
    if (this.splash.showing) {
      this.splash.whenGone(() => this.openLinkedNotes())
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
    // The one sheet: the footnotes, and the reader's note or room for one.
    const shared = this.notes.openForFootnotes(verse, footnotes)
    if (shared) {
      // It leaves this page too, as the footnotes sheet did.
      this.dismissLinkedNotes = shared.dismiss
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
  private scrollToVerse(
    start: VerseRef,
    end?: VerseEnd,
    highlight = true,
  ): void {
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
    const runs = end?.runs?.map((run) =>
      storedRange(verses, run.start, run.end),
    )
    this.linkedVerse = verseStart
    this.carried = undefined
    this.resuming = undefined
    this.holdArrows(USER_SCROLL_WINDOW_MS)
    markLinked(resolved, verseEnd)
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
      runs &&
        ((verse) =>
          runs.some((run) => run && verse >= run.start && verse <= run.end)),
    )
  }

  /**
   * Back where the reader left the chapter: that verse at the top, at once and
   * unmarked, as switching between pages and scrolling leaves it. Null for the
   * chapter's own top.
   */
  private resumeAt(verse: Place["verse"]): void {
    // Back and Forward in one chapter send the page no input.
    this.linkedVerse = this.carried = undefined
    if (verse === null) {
      this.resuming = this.studyReading = undefined
      this.animationService.cancelPendingRealign()
      // The scroll just cancelled was to fade the chapter in, too.
      const container = this.bookContainer?.nativeElement
      if (container?.style.opacity === "0") {
        this.animationService.triggerSlideAnimation(undefined, container, false)
      }
      this.holdArrows(USER_SCROLL_WINDOW_MS)
      this.pagedNav?.scrollToPage(this.bookBlock?.nativeElement, "instant")
      this.scrollHost?.scrollTo({ top: 0, behavior: "instant" })
      return
    }
    // Study mode's columns come a moment later, and put it back then.
    if (this.studyModeActive && !this.bookBlock) {
      this.studyReading = `${verse}`
      return
    }
    // An introduction has no verses: its blocks are numbered instead.
    if (
      this.chapter?.verses?.some(({ number }) => number === verse) ||
      (this.isIntroChapter && verse <= (this.book.introduction?.length ?? 0))
    ) {
      this.resuming = verse
    }
    this.holdArrows(USER_SCROLL_WINDOW_MS)
    const pagedNav =
      this.effectiveViewMode === "paged" ? this.pagedNav : undefined
    this.animationService.scrollToVerseElement(
      this.bookBlock?.nativeElement,
      this.bookContainer?.nativeElement,
      verse,
      undefined,
      false,
      false,
      (element) => {
        this.resuming = undefined
        if (pagedNav) {
          pagedNav.scrollToPage(element, "instant")
          return
        }
        const start = element.querySelector(".verseNumber") ?? element
        start.scrollIntoView({ behavior: "instant", block: "start" })
      },
    )
  }

  /**
   * Notes the verse being read as the reader leaves (the app, the tab or the
   * page), and once scrolling rests: an app closed in front may never say so.
   */
  private watchPlace(): void {
    if (!isPlatformBrowser(this.platformId)) return
    let rest: ReturnType<typeof setTimeout> | undefined
    let depth = pageDepth(history.state)
    const note = (event?: unknown) => {
      clearTimeout(rest)
      const stepped =
        event instanceof NavigationStart &&
        event.navigationTrigger === "popstate"
      this.notePlace(stepped ? depth : undefined)
    }
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntil(this.destroy$),
      )
      .subscribe(() => {
        depth = pageDepth(history.state)
      })
    const onScroll = () => {
      clearTimeout(rest)
      rest = setTimeout(note, PLACE_REST_MS)
    }
    const onVisibility = () => {
      if (document.visibilityState === "hidden") note()
    }
    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("pagehide", note)
    const scrolling = { capture: true, passive: true }
    this.host.addEventListener("scroll", onScroll, scrolling)
    fromEvent(this.host, "scroll", scrolling)
      .pipe(auditTime(NOTE_MS), takeUntil(this.destroy$))
      .subscribe(() => this.noteRested())
    this.destroyRef.onDestroy(() => {
      clearTimeout(rest)
      this.host.removeEventListener("scroll", onScroll, scrolling)
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("pagehide", note)
    })
    // While the text is still in the page, which it isn't as the reader goes.
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationStart),
        takeUntil(this.destroy$),
      )
      .subscribe(note)
  }

  /** The place noted in the history entry that Back or Forward is opening. */
  private placeOfEntry(): Place | undefined {
    if (this.router.currentNavigation()?.trigger !== "popstate") return
    const state = history.state as { appPlace?: Place } | null
    return notedPlaces.get(pageDepth(state)) ?? state?.appPlace
  }

  /** `steppedFrom`: on Back and Forward, the depth of the page being left. */
  private notePlace(steppedFrom?: number): void {
    // Nor before the page has got to the verse it resumes at.
    if (this.atHome || !this.shown || this.isPage) return
    if (this.resuming !== undefined || this.studyReading) return
    const scroller =
      this.effectiveViewMode === "paged"
        ? (this.bookContainer?.nativeElement as HTMLElement | undefined)
        : this.scrollHost
    if (!scroller) return
    const atTop = scroller.scrollTop <= 1 && scroller.scrollLeft <= 1
    let verse: Element | null | undefined = atTop
      ? undefined
      : // Not the linked one, mid-screen: the page reopens at its top.
        this.verseBeingRead(undefined, null)
    if (verse) verse = this.withLinesAbove(verse, scroller)
    const place = {
      bookId: this.shown.book.id,
      chapter: this.shown.chapter,
      verse: verse ? Number(verse.id) : null,
    }
    // Together: another tab may have opened another chapter since.
    this.preferencesService.setLastBookId(place.bookId)
    this.preferencesService.setLastChapterNumber(place.chapter)
    this.preferencesService.setLastVerse(place.verse)
    // For Back to open the chapter here again; the entry's own state stays.
    if (steppedFrom !== undefined) {
      notedPlaces.set(steppedFrom, place)
      return
    }
    const state: unknown = history.state
    if (isPanelEntry(state)) {
      notedPlaces.set(pageDepth(state), place)
      return
    }
    notedPlaces.delete(pageDepth(state))
    history.replaceState({ ...history.state, appPlace: place }, "")
  }

  /**
   * The verse before, when more than a line of it is still on screen: opened at
   * the next one, the reader would miss its end. A page opens whole.
   */
  private withLinesAbove(verse: Element, scroller: Element): Element | null {
    if (this.effectiveViewMode === "paged") return verse
    const { scrollPaddingTop } = getComputedStyle(scroller)
    const top =
      scroller.getBoundingClientRect().top +
      (Number.parseFloat(scrollPaddingTop) || 0)
    const start = verse.querySelector(".verseNumber") ?? verse
    const line = Number.parseFloat(getComputedStyle(verse).lineHeight)
    return start.getClientRects()[0]?.top - top > line
      ? verse.previousElementSibling
      : verse
  }

  /** Notes the verse being read, for a resize that switches layout. */
  private noteRested(): void {
    // Study mode comes and goes only where it was asked for.
    if (!this.studyMode.enabled() || this.isPage) {
      this.rested = undefined
      return
    }
    // Nor before the page has got to the verse it is to be put back at.
    if (this.resuming !== undefined || this.studyReading) return
    if (this.effectiveViewMode === "paged" && this.pagedNav?.resizing) return
    const verse = this.verseBeingRead(undefined, this.carried)
    const kept =
      !verse || [this.carried, `${this.linkedVerse}`].includes(verse.id)
    const scroller = this.scrollHost
    this.rested = {
      verse: (kept || !scroller ? verse : this.withLinesAbove(verse, scroller))
        ?.id,
      width: window.innerWidth,
    }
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

  /** ✕ in the apps: a control only the day held goes, not left as auto-scroll's. */
  onPlayerClosed(): void {
    this.heldByPlan.set(false)
    this.player.playOnOpen.set(false)
    // Put away until the 🎧 opens it, on this chapter and the next ones (owner),
    // and in either view: closed in scrolling it came back in the pages.
    this.player.setClosedInPages(true)
    if (!this.showAutoScrollControls) this.readingVerse.set(null)
  }

  toggleAutoScrollControlsVisibility(): void {
    // On screen by the preference or held by a +365 day, as the menu says:
    // «Esconder» takes it away at once, both ways.
    const visible = this.showAutoScrollControls || this.heldByPlan()
    // Listening is its own (the menu's «Ouvir»): auto-scroll hidden leaves it.
    // Not a +365 day's, which sets listening too and goes with the control (review).
    const day = !!this.plan.active() || this.heldByPlan()
    if (visible && (day || !this.listening())) {
      // A +365 day under way goes with it, as playing does with the control;
      // a chapter's audio too, let go, so the lock screen or a headset can't
      // resume it with no player left on screen.
      if (this.plan.active()) this.plan.end()
      else this.player.stop()
      this.heldByPlan.set(false)
      if (day) this.player.mode.set("scroll")
      // The control gone, nothing says which verse is read any more.
      this.readingVerse.set(null)
    }
    this.autoScrollControlsPreference = !visible
    this.preferencesService.setAutoScrollControlsVisible(
      this.autoScrollControlsPreference,
    )
    this.cdr.markForCheck()
  }

  onToggleViewMode(): void {
    // Study mode never pages: flipping the saved choice from here would change
    // nothing on screen, and the reader would find it changed on leaving.
    if (this.studyModeActive) return
    const reading = this.verseBeingRead()
    // A decision left for pages goes with them.
    this.pagesDecideAudio = false
    // The pages' player shows with no mode set (audioMode: `|| paged()`);
    // scrolling shows it only in «audio» mode, so leaving pages with it open
    // closed it, or stopped its audio. Open on its own, it goes with the reader.
    if (
      this.viewMode === "paged" &&
      this.chapterAudio() &&
      (this.nativePagedPlayer() || this.controlShown())
    )
      this.player.mode.set("audio")
    this.viewMode = this.viewMode === "scrolling" ? "paged" : "scrolling"
    this.preferencesService.setViewMode(this.viewMode)
    // The apps' pages offer a chapter's player by themselves: tucked into its
    // pill, not opened over page 1 at 0:00 (blind tests). Asked for, or
    // playing, it stays as it is.
    if (
      this.nativeChrome.enabled &&
      this.viewMode === "paged" &&
      !this.listening() &&
      !this.player.playing()
    )
      this.player.collapsed.set(true)
    // Known to have audio, it isn't asked again: a failed request reads as
    // none, which took the player away and paused it (review).
    if (!this.chapterAudio() || this.chapterAudioFor !== this.chapterKey())
      this.lookUpChapterAudio()

    void this.analyticsService.track("view_mode_toggle", {
      mode: this.viewMode,
      book: this.book?.id,
      chapter: this.chapterNumber,
    })

    // Listening is its own (the menu's «Ouvir»): it carries on in either view.
    if (
      !this.showAutoScrollControls &&
      !this.heldByPlan() &&
      !this.listening()
    ) {
      this.readingVerse.set(null)
      // The control goes: a chapter's audio with it, as when hidden, or
      // nothing in the app could pause it. The apps' pages carry it on in
      // their own player, or, where that won't show, keep it paused (review).
      // Whether they show one is known only once the chapter's audio is
      // (review: from scrolling it wasn't asked, and the audio was paused).
      const pages =
        this.nativeChrome.enabled && this.effectiveViewMode === "paged"
      if (this.plan.active()) {
      } else if (!pages) this.player.stop()
      else if (this.chapterAudioFor === this.chapterKey())
        this.pauseUnlessPagesPlay()
      else this.pagesDecideAudio = true
    }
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
   * a page at every switch. On a page with none, only the next book's card,
   * the last one before it. `preferred` goes before the linked verse; null,
   * neither: the first one alone.
   */
  private verseBeingRead(
    inStudy = this.studyModeActive,
    preferred?: string | null,
  ): HTMLElement | undefined {
    // What was on screen, not what is about to be: study mode scrolls its pane,
    // never pages, and the reading layout does whichever the reader chose.
    const paged = !inStudy && !this.isPage && this.viewMode === "paged"
    const scroller = paged
      ? this.bookContainer?.nativeElement
      : inStudy
        ? ((
            this.bookContainer?.nativeElement as HTMLElement | undefined
          )?.closest<HTMLElement>(".study-pane") ?? undefined)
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
    // An introduction's paragraphs stand in for verses.
    const verses = Array.from(
      block.querySelectorAll<HTMLElement>("verse, .intro-block[id]"),
    )
    const wanted = preferred === null ? [] : [preferred, this.linkedVerse]
    return (
      wanted
        .map((id) => verses.find((verse) => verse.id === `${id}`))
        .find((verse) => verse && startShowing(verse)) ??
      verses.find(startShowing) ??
      verses.find((verse) =>
        Array.from(verse.getClientRects()).some(showing),
      ) ??
      verses
        .filter((verse) =>
          Array.from(verse.getClientRects()).some(
            (line) => line.right <= view.left || line.bottom <= view.top,
          ),
        )
        .at(-1)
    )
  }

  /** The navigation whose link was last said to go on. */
  private saidFor?: number

  /**
   * A link opened from outside, into a passage that runs on into another
   * chapter. A search says so itself.
   */
  private sayWhereLinkGoesOn(
    book: Book,
    chapter: number,
    query: ParamMap,
  ): void {
    const navigation =
      this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation()
    if (!navigation || navigation.id === this.saidFor) return
    if (!this.isLink(navigation)) return
    const { id } = navigation
    const verses = linkedVerses(query.get("verses"), query.get("verseStart"))
    if (!verses) return
    this.saidFor = id
    this.toast.showContinuation(book, chapter, verses)
  }

  /** The app's first address is a link, unless it is being loaded again. */
  private isLink(navigation: Navigation | null): boolean {
    if (!navigation || navigation.trigger === "popstate") return false
    return (
      navigation.extras.info === OPENED_LINK ||
      (navigation.id === 1 && !this.reloaded)
    )
  }

  /**
   * PageDown and its like scroll the page a click or Tab has focused. Just
   * loaded, the focus is on the body, and the text scrolls in a box of its own.
   */
  private scrollByKey(event: KeyboardEvent): void {
    const host = this.scrollHost
    if (!scrollsTheText(event.target, event.key) || !host) return
    if (host.scrollHeight <= host.clientHeight) return
    // The apps' bars lie over the scroller, as its scroll padding.
    const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(host)
    const covered =
      (Number.parseFloat(scrollPaddingTop) || 0) +
      (Number.parseFloat(scrollPaddingBottom) || 0)
    const page = (host.clientHeight - covered) * 0.875
    const by: Record<string, number> = {
      ArrowDown: 40,
      ArrowUp: -40,
      PageDown: page,
      PageUp: -page,
      " ": event.shiftKey ? -page : page,
      End: host.scrollHeight,
      Home: -host.scrollHeight,
    }
    const top = by[event.key]
    if (top === undefined || !this.arrowsTurnPages(event)) return
    event.preventDefault()
    host.scrollBy({ top })
  }

  @HostListener("window:keydown", ["$event"])
  onArrowPress(event: KeyboardEvent): void {
    const paged = this.effectiveViewMode === "paged"
    if (!paged) this.scrollByKey(event)
    const step = keyStep(event, paged)
    if (!step || !this.arrowsTurnPages(event)) return
    // A held key repeats: it may turn pages, not chapters, or it raced
    // through the book. The paged view's turn past the end comes back
    // through goTo*Chapter, within this call.
    this.keyRepeating = event.repeat
    try {
      if (!paged) {
        step < 0 ? this.goToPreviousChapter() : this.goToNextChapter()
        return
      }
      event.preventDefault()
      // A held key's repeats aren't kept: replayed, they would pass chapters.
      if (event.repeat && this.pagedNav?.turnsHeld) return
      step < 0 ? this.pagedNav?.prevPage() : this.pagedNav?.nextPage()
    } finally {
      this.keyRepeating = false
    }
  }

  /** While a held arrow key's repeat is handled; see onArrowPress. */
  private keyRepeating = false

  /**
   * The arrows belong to what has focus: a text field's caret, the drawer, an
   * open menu, sheet or dialog, whose chapter would change underneath it. With
   * a modifier they are the browser's or the system's (Alt+← is Back).
   */
  private arrowsTurnPages(event: KeyboardEvent): boolean {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      // Shift+Space turns back.
      (event.shiftKey && event.key !== " ")
    ) {
      return false
    }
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
    this.onTextReflow()
  }

  /** The text has wrapped anew: back to the reader's place. */
  private onTextReflow(): void {
    this.pagedNav?.relayout()
    this.keepPlace?.restore()
  }

  /**
   * The page is about to be moved to keep the reader's line, often just after
   * a pinch: no scrolling of theirs, to hide the bars or the arrows for. The
   * scroll event may come late, behind the layout of a long chapter.
   */
  onPlaceKept(): void {
    this.nativeChrome.holdBars(LAYOUT_SETTLE_MS)
    this.holdArrows(LAYOUT_SETTLE_MS)
  }

  /** Scrolling of the next `ms`, or of a longer hold under way, is the app's. */
  private holdArrows(ms: number): void {
    const now = performance.now()
    this.arrowsHeldUntil = Math.max(this.arrowsHeldUntil, now + ms)
    clearTimeout(this.arrowsHold)
    if (!isPlatformBrowser(this.platformId)) return
    this.arrowsHold = setTimeout(() => {
      this.arrowsHeldUntil = 0
      this.arrowWatch?.appScrolled()
    }, this.arrowsHeldUntil - now)
  }

  checkIfNextVerseStartsWithQuote(index: number): boolean {
    if (!this.chapter?.verses) return false
    const nextVerse = this.chapter.verses[index + 1]
    if (!nextVerse?.text || nextVerse.text.length === 0) return false

    const firstDisplayableIdx = nextVerse.text.findIndex(
      (t) => t.type !== "footnote" && t.type !== "references",
    )

    if (firstDisplayableIdx === -1) return false

    return nextVerse.text[firstDisplayableIdx].type === "quote"
  }
}
