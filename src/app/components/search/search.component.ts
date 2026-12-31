import { Location, NgTemplateOutlet } from "@angular/common"
import {
  afterNextRender,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  inject,
  ViewChild,
} from "@angular/core"
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop"
import {
  MatBottomSheet,
  type MatBottomSheetRef,
} from "@angular/material/bottom-sheet"
import { MatIconModule } from "@angular/material/icon"
import { ActivatedRoute, Router } from "@angular/router"
import {
  debounceTime,
  filter,
  firstValueFrom,
  map,
  Subject,
  type Subscription,
} from "rxjs"
import { UnifiedGesturesDirective } from "../../directives/unified-gesture.directive"
import themeTitles from "../../pastoral-index-titles.json"
import { AnalyticsService } from "../../services/analytics.service"
import { BackButtonService } from "../../services/back-button.service"
import { BibleApiService } from "../../services/bible-api.service"
import {
  type BibleReference,
  BibleReferenceService,
  type VerseReference,
} from "../../services/bible-reference.service"
import { BookService } from "../../services/book.service"
import { isPanelEntry } from "../../services/depth-location-strategy"
import { Mais365Service } from "../../services/mais365.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import type { SearchFilter } from "../../services/native-chrome.types"
import { NetworkService } from "../../services/network.service"
import { OfflineDataService } from "../../services/offline-data.service"
import { OfflineSearchService } from "../../services/offline-search.service"
import { PodcastPlayerService } from "../../services/podcast-player.service"
import {
  NEXT_OF_LIST,
  REOPEN_SEARCH,
  RETURN_TO_SEARCH,
  SearchMemoryService,
} from "../../services/search-memory.service"
import { SeoService } from "../../services/seo.service"
import { ThemeService } from "../../services/theme.service"
import { type NextPassage, ToastService } from "../../services/toast.service"
import { nothingStoredMessage } from "../../utils/nothing-stored"
import { pageReloaded } from "../../utils/page-reloaded"
import { passageLabel } from "../../utils/passage-label"
import { leftToTheBrowser } from "../../utils/platform"
import {
  isAmbiguousPsalmNumber,
  PSALMS_BOOK_ID,
  pairedReference,
  parsePsalmPair,
  psalmFromLiturgical,
  psalmOfLiturgicalVerse,
} from "../../utils/psalms"
import {
  foldText,
  highlightWords,
  verseLines,
  verseText,
} from "../../utils/text-search"
import {
  printedNumber,
  resolveVerseKey,
  verseRefValue,
} from "../../utils/verse-ref"
import { keepsChapterAudio } from "../auto-scroll-controls/auto-scroll-controls.component"
import { NowPlayingComponent } from "../now-playing/now-playing.component"
import { SearchBarComponent } from "../search-bar/search-bar.component"
import {
  chosenBooks,
  filterLabel,
  filterSections,
  filterValue,
} from "../search-filter/search-filter"
import { SearchFilterSheetComponent } from "../search-filter/search-filter-sheet.component"
import { getVerseQueryParams } from "../verse/verse.utils"

/**
 * Searching as people type waits for them to pause this long: each search is
 * one by meaning on the server. "A procurar…" shows meanwhile, and a typed
 * reference is offered at once (passageSuggestions), which costs nothing.
 */
export const TYPING_PAUSE_MS = 1500

/**
 * A word search returns at most this many verses, the nearest in meaning
 * (KNN_MAX_RESULTS in the API), so its total is a cap, not a count.
 */
export const SEARCH_RESULT_CAP = 100

/** The server's search failed, and no Bible is stored to search instead. */
const SEARCH_FAILED =
  "Não foi possível pesquisar. Verifique a ligação e tente novamente."

/** The server refused the search (HTTP 429): too many in a short while. */
const SEARCH_RATE_LIMITED =
  "Foram feitas muitas pesquisas seguidas. Aguarde um minuto e tente novamente."

/** The server refused the search (HTTP 400): longer than its 200 characters. */
const SEARCH_TOO_LONG =
  "A pesquisa é demasiado longa. Use no máximo 200 caracteres."

/** A chapter the book doesn't have, or a verse the chapter doesn't. */
const NO_SUCH_PASSAGE = "Este capítulo ou versículo não existe."

/** Verses of a search over the stored Bible shown at a time. */
const STORED_PAGE_SIZE = 50

/**
 * Passages offered at a time, as "Jo 3,16, 1Cor13,4" names two. The Easter
 * Vigil's readings, psalms and Gospel are 17: the cap is only against a whole
 * pasted page.
 */
const MAX_PASSAGES = 20

/**
 * Stored matches searched because there was no connection, not because the
 * server failed. Kept with the list, so also through Back (restore).
 */
const searchedOffline = new WeakSet<Verse[]>()

/** Index themes offered at a time: each takes the room of a result or two. */
const MAX_THEMES = 3

/** The pastoral index's themes as they are folded, to compare with a query. */
const THEMES = Object.entries(themeTitles).map(([slug, title]) => ({
  slug,
  title,
  folded: foldText(title),
}))

/**
 * The themes with a word of the title beginning with what is typed, as "paz"
 * for "Paz" or "fraterna" for "Correção fraterna": first those it starts.
 */
function themesNamed(query: string): { slug: string; title: string }[] {
  const folded = foldText(query.trim())
  if (folded.length < 2) return []
  const matches = THEMES.filter(
    (theme) =>
      theme.folded.startsWith(folded) ||
      [" ", "/", "(", "-"].some((gap) => theme.folded.includes(gap + folded)),
  )
  return [
    ...matches.filter((theme) => theme.folded.startsWith(folded)),
    ...matches.filter((theme) => !theme.folded.startsWith(folded)),
  ].slice(0, MAX_THEMES)
}

/** What a query opens in the reader (SearchComponent.resolvePassage). */
interface PassageTarget {
  book: Book
  chapter: number
  verseStart?: number
  /** The last verse of a range or list ("Lc 15,1-3.11-32"). */
  verseEnd?: number
  /** The verses of a list, or a passage into another chapter: "9-10.16", "23-9,6". */
  verses?: string
  /** One verse or range as cited, with its parts: "5-9a" ("Is 50,5-9a"). */
  citedVerses?: string
  /** Cited with both numbers ("Sl 94 (95)"), so not to be asked which. */
  pairedPsalm: boolean
  /** Named by the book alone ("Lucas"), not a chapter. */
  bookOnly?: boolean
}

/** A passage offered to open for what is typed. */
interface Offer {
  label: string
  query: string
  /** A psalm number with a verse; the one psalm that has it, once read. */
  psalm?: PassageTarget
}

/** One of the psalms a bare psalm number may mean (showPsalmChoice). */
export interface PsalmOption {
  psalm: number
  /** Where to open it; none for the psalm's beginning. */
  verseStart?: number
  /** The end of a range asked for ("Sl 94,6-7"). */
  verseEnd?: number
  /** The verses of a list ("Sl 94,1-2.6"). */
  verses?: string
  label: string
  /** Which numbering names it so: "nesta Bíblia" or "como na Missa". */
  note: string
  /** How it begins, once loaded; people know a psalm by its first line. */
  firstLine?: string
  /** The psalm's title, until (or unless) the first line loads. */
  title: string
}

/** A psalm typed with both its numbers, and what was typed for it. */
interface PairedPsalm {
  psalm: number
  verse?: number
  own: string
  /** Which of the query's references it is. */
  at: number
}

@Component({
  selector: "app-search",
  templateUrl: "./search.component.html",
  styleUrl: "./search.component.css",
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet,
    SearchBarComponent,
    UnifiedGesturesDirective,
    MatIconModule,
    NowPlayingComponent,
  ],
})
export class SearchComponent {
  private apiService = inject(BibleApiService)
  private referenceService = inject(BibleReferenceService)
  private bookService = inject(BookService)
  private router = inject(Router)
  private route = inject(ActivatedRoute)
  private cdr = inject(ChangeDetectorRef)
  private analyticsService = inject(AnalyticsService)
  private injector = inject(Injector)
  private seoService = inject(SeoService)

  searchResults: Verse[] = []

  searchTerm = ""
  /** The book filter: comma-separated ids, a group's or one book's; "" for all. */
  books = ""
  /** The filter the list on screen was found with, which `books` may be past. */
  searchedBooks = ""
  /** The text the native search field was last shown with. */
  private chromeQuery: string | undefined
  /** The `q` the address holds, which `searchTerm` may have moved on from. */
  private urlQuery = ""
  /**
   * The filter kept in the history entry the page was built on: each search
   * keeps its own there, so another search page can't change it.
   */
  private readonly entryBooks =
    (inject(Location).getState() as { books?: string } | null)?.books ?? ""
  /** The filter that goes with `urlQuery`. */
  private urlBooks = ""
  /**
   * What the search field shows: set by Return and by shared queries, never
   * by a search that ran on a typing pause, which would rewrite what is still
   * being typed.
   */
  fieldValue = ""
  hasSearched = false

  currentPage = 1

  totalResults = 0
  isLoading = false
  /** A new word search is under way (paging more results is not). */
  searching = false
  /** Typed words wait for the pause before their search: "A procurar…". */
  pendingSearch = false
  /** What the field holds since it was last typed in; null before that. */
  private typedQuery: string | null = null
  /**
   * What is typed names passages: offered at once, first, as "Abrir João
   * 3,16"; Return opens the first, a tap the one tapped.
   */
  passageSuggestions: Offer[] = []
  /** What is typed was offered: "Sl 118,200" too, till no psalm had it. */
  private offered = false
  /** Pieces of a typed list naming no book known, said under the offers. */
  unread: string[] = []
  /** The pastoral index's themes that what is typed names, offered with it. */
  themes: { slug: string; title: string }[] = []
  /**
   * A psalm number that names two psalms, this edition's and the liturgy's:
   * the choice between them, instead of guessing which was meant.
   */
  psalmChoice: PsalmOption[] | null = null
  /** For screen readers, which no longer get the count from a toast. */
  statusMessage = ""
  /** The scope takeOffer chose, said over the status until something changes:
   *  kept apart, so that the count there comes back. */
  private scopeSaid = ""
  /** No connection: the hints say what search can still do. */
  offline = false
  /**
   * The matches of a search over the Bible stored on the device, when the
   * server's search was out of reach; the list shows them a page at a time.
   */
  storedMatches: Verse[] | null = null
  /** Offline, and no Bible stored on the device to search instead. */
  nothingStored = false
  /** The server's search failed, with no stored Bible to search instead. */
  searchFailed = false
  /**
   * The query named a chapter or verse the book doesn't have: said on the page,
   * where results go, until the query changes. A toast left the page looking
   * as if nothing had been typed.
   */
  noSuchPassage = false
  /** The search the address had before the notice took it. */
  private urlBeforeNotice?: { query: string; books: string }
  /** What the status region said before the notice replaced it. */
  private statusBeforeNoSuchPassage = ""
  /** Advanced by each edit of the field: a late 404 may have been edited away. */
  private inputRevision = 0
  /** What the field last said or submitted, and the words last searched. */
  private fieldText = ""
  private searchedWords = ""
  /** The list of passages typed that one is opened from; "" for none. */
  private passageList = ""
  /** A passage is being looked up, to open it. */
  private opening = false
  readonly noSuchPassageMessage = NO_SUCH_PASSAGE
  /** Why it failed: no connection, or too many searches (HTTP 429). */
  searchFailedMessage = SEARCH_FAILED
  readonly nothingStoredMessage = nothingStoredMessage()
  private observer: IntersectionObserver | null = null

  /**
   * The end of the list, watched for the next page. Angular sets it whenever
   * the element comes or goes, also in this page's own detectChanges(). The
   * native search field (NativeChromeService) marks nothing for checking, so
   * a hook such as ngAfterViewChecked never ran after its results showed,
   * and the list stopped at its first page.
   */
  @ViewChild("sentinel")
  set sentinel(sentinel: ElementRef<Element> | undefined) {
    const element = sentinel?.nativeElement ?? null
    if (element === this.sentinelElement) return
    this.sentinelElement = element
    this.attachObserverToSentinel()
  }
  private sentinelElement: Element | null = null
  /** How far the list was scrolled when a result was opened (notePlace). */
  private scrolledTo = 0
  /** And the page itself, which scrolls under offers. */
  private pageScrolledTo = 0
  private queryParamSubscription?: Subscription
  /** Guards against re-running the same shared query on unrelated emissions. */
  private lastSharedQuery: string | null = null
  /** Bumped on every submit so a slower, superseded request can be ignored. */
  private searchGeneration = 0
  /**
   * The page as the last finished word search left it, while a newer one is
   * under way (`searching`): if a reference or the psalm choice supersedes
   * that one, it goes back to this (abandonSearch).
   */
  private beforeSearch:
    | (Pick<
        SearchComponent,
        | "searchTerm"
        | "searchedBooks"
        | "hasSearched"
        | "storedMatches"
        | "nothingStored"
        | "searchFailed"
        | "statusMessage"
      > & { searchedWords: string })
    | null = null

  private readonly nativeChrome = inject(NativeChromeService)
  private readonly player = inject(PodcastPlayerService)
  private readonly plan = inject(Mais365Service)
  private readonly network = inject(NetworkService)
  private readonly offlineSearch = inject(OfflineSearchService)
  private readonly offlineData = inject(OfflineDataService)
  private readonly memory = inject(SearchMemoryService)
  private readonly toast = inject(ToastService)
  private readonly bottomSheet = inject(MatBottomSheet)
  private readonly backButton = inject(BackButtonService)
  private openingFilter = false
  /** The filter sheet is up, its history entry over the page's. */
  private filterSheetOpen = false
  private filterSheet?: MatBottomSheetRef<SearchFilterSheetComponent, string>
  /** A search finished under the sheet: its address is yet to be written. */
  private urlHeld = false
  private readonly themeService = inject(ThemeService)
  private readonly location = inject(Location)
  private readonly destroyRef = inject(DestroyRef)
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef)
  /**
   * Whether the book list has loaded. A shared /search?q= link can answer
   * before it, and findBook falls back to the About page: every result read
   * "Sobre a Bíblia 10,11". A signal, so the labels follow when it loads.
   */
  private readonly booksLoaded = toSignal(
    inject(BookService).books$.pipe(map(() => true)),
    { initialValue: false },
  )
  /**
   * Back (or Forward) to this page: the browser's history, not a link or a
   * shared query to /search?q=…, which search again even for the term kept.
   * Or the page reloaded, by the reader or the system. Read while the router
   * builds the page; by ngOnInit it is done navigating.
   */
  private cameBack =
    inject(Router).currentNavigation()?.trigger === "popstate" ||
    (!inject(Router).navigated && pageReloaded())
  /** Read as cameBack is: by ngOnInit the navigation may be over. */
  private reopened =
    inject(Router).currentNavigation()?.extras?.info === REOPEN_SEARCH
  /**
   * The psalm «A seguir» came to ask about: no new search, the list stays. Back
   * to the question has no navigation info, so its history entry names the list.
   */
  private nextOfList = this.listQuestion()
  /** The book part of the page search was opened from: "gn" of /gn/3. */
  private cameFrom = this.originBook()
  /** Past the address the page opened with: a `q` from now on is another. */
  private opened = false
  /** The native apps draw the search field and Back, not search-bar. */
  readonly native = this.nativeChrome.enabled
  /** Each keystroke, with the submit it followed (searchGeneration). */
  private readonly typed = new Subject<{ text: string; generation: number }>()

  /**
   * Back and a reload read it off the history entry, and "Voltar à pesquisa",
   * a new entry, off the memory: there the page just left is a result's.
   */
  private originBook(): string {
    if (this.cameBack) {
      const entry = inject(Location).getState() as { from?: string } | null
      return entry?.from ?? ""
    }
    const navigation = inject(Router).currentNavigation()
    // A share or a link for the same words is opened from where it is.
    if (navigation?.extras?.info === RETURN_TO_SEARCH) {
      const q = inject(ActivatedRoute).snapshot.queryParamMap.get("q")
      const kept = inject(SearchMemoryService).origin
      return kept && kept.term === q ? kept.from : ""
    }
    const previous = navigation?.previousNavigation?.finalUrl
    const [, book = "", chapter] = previous?.toString().split(/[/?#]/) ?? []
    // Kept for originOffer: an alias names no book over an introduction.
    return chapter === "intro" ? `${book}/intro` : book
  }

  ngOnInit(): void {
    this.seoService.updateForSearch()
    // Before a result's own click handler, which may take the page down at
    // once: by the time a click bubbles up, the list reads as scrolled to 0.
    // A click, so a screen reader's activation counts too.
    this.host.nativeElement.addEventListener("click", () => this.notePlace(), {
      capture: true,
    })

    this.network.isOffline$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((offline) => {
        const back = this.offline && !offline
        this.offline = offline
        this.cdr.markForCheck()
        if (back) void this.searchAgain()
      })

    this.typed
      .pipe(
        debounceTime(TYPING_PAUSE_MS),
        // A submit since the last keystroke (Return, a tapped offer) answered
        // it: searching anyway would supersede a book still opening.
        filter(({ generation }) => generation === this.searchGeneration),
        map(({ text }) => text.trim()),
        filter((text) => this.searchesOnPause(text)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((text) => void this.onSearchSubmit(text, { typed: true }))

    if (this.native) {
      // The filter's book names, once there are books to name. Not before the
      // field first shows: a shared query is what it must open with.
      this.bookService.books$
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => {
          if (this.chromeQuery !== undefined) {
            this.syncNativeChrome(this.chromeQuery)
          }
        })
      this.nativeChrome.actions$
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((action) => {
          if (action.id === "search-input") this.onTyping(action.text)
          if (action.id === "search-submit")
            void this.onSearchSubmit(action.text)
          if (action.id === "search-filter") this.setBooks(action.value)
          if (action.id === "back") this.location.back()
        })
    }

    // On the entry as the page opens: a passage typed and opened writes no
    // address, and Back or a reload must still offer the book (originBook).
    if (!this.cameBack && this.cameFrom) {
      const q = this.route.snapshot.queryParamMap.get("q")
      this.location.replaceState(
        "/search",
        q ? `q=${encodeURIComponent(q)}` : "",
        { from: this.cameFrom },
      )
    }

    // Share-target launches arrive as /search?q=, and so does Back from a
    // result (showResults keeps the query in the URL). Subscribe, not
    // snapshot: Angular reuses this component between /search URLs.
    this.queryParamSubscription = this.route.queryParamMap.subscribe(
      (params) => {
        const sharedQuery = params.get("q")
        // Only the query the page came back to, if any; a later one is shared.
        const back = this.cameBack
        this.cameBack = false
        // Forget the last one once `q` goes away, so sharing it again re-runs.
        if (!sharedQuery) this.lastSharedQuery = null
        const popped = this.router.currentNavigation()?.trigger === "popstate"
        const entry = popped
          ? (this.location.getState() as {
              books?: string
              from?: string
            } | null)
          : null
        // Shared into the open page: opened from no book. Back or Forward
        // within it: the book of that entry, with a query or without one.
        if (this.opened && (popped || sharedQuery)) {
          // «Voltar à pesquisa» is no share: the book kept for its words,
          // or else the one already here.
          const navigation = this.router.currentNavigation()
          if (navigation?.extras?.info === RETURN_TO_SEARCH) {
            const kept = this.memory.origin
            if (kept?.term === sharedQuery) this.cameFrom = kept.from
          } else {
            this.cameFrom = entry?.from ?? ""
          }
          if (!sharedQuery) {
            this.syncNativeChrome(this.chromeQuery)
            this.cdr.markForCheck()
          }
        }
        if (!sharedQuery || sharedQuery === this.lastSharedQuery) return
        this.lastSharedQuery = sharedQuery
        this.urlQuery = sharedQuery
        // A query shared into an open page is a new search: no old filter.
        // Back or Forward within the open page: the filter of that entry.
        // The search button's: the last search, as Back would find it.
        const reopened = this.reopened
        this.reopened = false
        this.books = back
          ? this.entryBooks
          : reopened
            ? ((sharedQuery === this.memory.list
                ? this.memory.listBooks
                : this.memory.last?.books) ?? "")
            : (entry?.books ?? "")
        this.urlBooks = this.books
        const restored = (back || reopened) && this.restore(sharedQuery)
        // A list reopened too: a reload finds its book filter there.
        if (reopened) this.keepQueryInUrl(sharedQuery, this.books)
        if (restored) return
        if (back || reopened) this.fieldValue = sharedQuery
        // In the native field from the start: Android raises the keyboard
        // over an empty one, and this search may wait for the book list.
        this.syncNativeChrome(sharedQuery)
        // On a cold start a reference finds no book until the list has loaded.
        const generation = this.searchGeneration
        void this.bookService
          .initializeBooks()
          .catch(() => {})
          .then(() => {
            if (
              generation === this.searchGeneration &&
              sharedQuery === this.lastSharedQuery
            ) {
              if (
                (back || reopened) &&
                this.suggestPassages(sharedQuery, []).length > 1
              ) {
                this.offerAgain(sharedQuery)
              } else {
                // What was typed before a share is no list of its passages.
                this.passageSuggestions = []
                void this.onSearchSubmit(sharedQuery)
              }
            }
          })
      },
    )
    this.opened = true
    // A query in the URL has shown the native field already.
    if (!this.lastSharedQuery) this.syncNativeChrome()
  }

  ngOnDestroy(): void {
    // A lookup still pending may have left the page from under the sheet.
    if (this.filterSheetOpen) this.filterSheet?.dismiss()
    this.remember()
    // A search still under way answers a page that is gone: it must not put
    // its query in the URL of the page that replaced it (keepQueryInUrl).
    this.searchGeneration++
    // A chapter's audio played on here: on a page with no control for it, paused (as leaving the reader).
    const going = this.router.currentNavigation()?.finalUrl?.toString()
    if (going && !this.plan.active() && !keepsChapterAudio(going)) {
      this.player.pause()
    }
    if (this.native) this.nativeChrome.hide()
    this.queryParamSubscription?.unsubscribe()
    if (this.observer) {
      this.observer.disconnect()
    }
  }

  /**
   * Keeps the word search on screen for Back from a result (restore). Not one
   * still under way, nor the psalm choice or a failure: those search again.
   */
  private remember(): void {
    // The field emptied: nothing for the header to reopen, but the list is
    // still there to open a result from, and come Back to.
    const cleared = !this.fieldText && this.inputRevision > 0
    if (cleared && this.memory.last) this.memory.last.cleared = true
    // Another search since, or the field emptied: the list is let go. Not by a
    // page left untouched.
    if (
      cleared ||
      (this.fieldText &&
        this.passageList !== this.memory.list &&
        this.fieldText !== this.nextOfList)
    ) {
      this.memory.list = ""
    }
    if (
      !this.hasSearched ||
      this.searching ||
      this.psalmChoice ||
      this.searchFailed ||
      this.nothingStored ||
      !this.searchTerm
    ) {
      return
    }
    this.memory.last = {
      term: this.searchTerm,
      books: this.searchedBooks,
      results: this.searchResults,
      total: this.totalResults,
      page: this.currentPage,
      storedMatches: this.storedMatches,
      scrollTop: this.scrolledTo,
      pageScrollTop: this.pageScrolledTo,
      cleared,
    }
  }

  /** Notes how far the list is scrolled as a result is opened (ngOnInit). */
  private notePlace(): void {
    this.scrolledTo = this.resultsContainer?.nativeElement?.scrollTop ?? 0
    this.pageScrolledTo = this.page?.nativeElement.scrollTop ?? 0
  }

  /**
   * Back from a result: the list as it was left, where it was scrolled to,
   * rather than asking the server again. False when `term` isn't the search
   * kept (a shared query, or one from an earlier visit).
   */
  private restore(term: string): boolean {
    const kept = this.memory.last
    if (kept?.term !== term || kept.books !== this.books) return false
    this.searchTerm = kept.term
    this.searchedBooks = kept.books
    this.fieldValue = kept.term
    this.typedQuery = null
    this.fieldText = kept.term.trim()
    this.searchedWords = kept.term.trim()
    this.themes = themesNamed(kept.term)
    this.hasSearched = true
    this.searchResults = kept.results
    this.totalResults = kept.total
    this.currentPage = kept.page
    this.storedMatches = kept.storedMatches
    this.statusMessage = this.resultsHeading
    this.syncNativeChrome()
    this.cdr.markForCheck()
    afterNextRender(
      () => {
        const list = this.resultsContainer?.nativeElement as
          | HTMLElement
          | undefined
        if (list) list.scrollTop = kept.scrollTop
        if (this.page) this.page.nativeElement.scrollTop = kept.pageScrollTop
        // The connection may have come back while the result was read.
        this.catchUp()
      },
      { injector: this.injector },
    )
    return true
  }

  /**
   * /search?q=…, so that Back from a result comes back to this search
   * (restore). Replaced, not pushed: each search is no step back of its own.
   * The router isn't asked, so the page isn't counted as a visit again.
   */
  private keepQueryInUrl(text: string, books = this.searchedBooks): void {
    this.urlBeforeNotice = undefined
    this.urlQuery = text
    this.urlBooks = books
    this.writeUrl()
  }

  /**
   * Not onto a panel's entry, the filter sheet's: a new address beneath it
   * reads as the page going and closes it, and what is kept on it is lost as
   * it is left (DepthLocationStrategy). Written once back on the page's own.
   */
  private writeUrl(): void {
    this.urlHeld = this.filterSheetOpen
    if (this.urlHeld) return
    if (isPanelEntry(window.history.state)) {
      const write = () => {
        if (!this.destroyRef.destroyed) this.writeUrl()
      }
      window.addEventListener("popstate", write, { once: true })
      return
    }
    this.memory.origin = { term: this.urlQuery, from: this.cameFrom }
    const state = {
      ...(this.urlBooks && { books: this.urlBooks }),
      ...(this.cameFrom && { from: this.cameFrom }),
      ...(this.urlQuery === this.nextOfList &&
        this.memory.list && { list: this.memory.list }),
    }
    this.location.replaceState(
      "/search",
      this.urlQuery ? `q=${encodeURIComponent(this.urlQuery)}` : "",
      ...(Object.keys(state).length ? [state] : []),
    )
  }

  private listQuestion(): string | undefined {
    const router = inject(Router)
    const location = inject(Location)
    const route = inject(ActivatedRoute)
    const memory = inject(SearchMemoryService)
    const entry = location.getState() as { list?: string } | null
    return router.currentNavigation()?.extras?.info === NEXT_OF_LIST ||
      (entry?.list && entry.list === memory.list)
      ? route.snapshot.queryParamMap.get("q")?.trim()
      : undefined
  }

  /** The sheet gone, writes the address held. */
  private writeHeldUrl(): void {
    this.filterSheetOpen = false
    if (this.urlHeld) this.writeUrl()
  }

  /**
   * Back to a typed list of passages: offered again, to open the next. Taken
   * back, as no psalm has the first one's verse, it is submitted, which says so.
   */
  private offerAgain(list: string): void {
    const generation = this.searchGeneration
    this.passageList = list
    void this.onTyping(list).then(() => {
      if (
        this.passageSuggestions.length === 0 &&
        this.fieldText === list.trim() &&
        generation === this.searchGeneration
      ) {
        void this.onSearchSubmit(list)
      }
    })
  }

  /**
   * Searches once typing pauses (TYPING_PAUSE_MS); Return still searches at
   * once. Resolves once the offers have settled.
   */
  onTyping(text: string): Promise<void> {
    const query = text.trim()
    this.typedQuery = query
    // The field changed: a notice from an earlier reference no longer holds,
    // for the eye or for the status region (which returns to what it said).
    this.inputRevision++
    this.fieldText = query
    this.scopeSaid = ""
    if (this.noSuchPassage) this.statusMessage = this.statusBeforeNoSuchPassage
    this.noSuchPassage = false
    // The earlier list is back, and Back from a result must find it.
    if (this.urlBeforeNotice) {
      const { query, books } = this.urlBeforeNotice
      this.keepQueryInUrl(query, books)
    }
    // Typing a reference submits nothing: the question would stay under it.
    if (this.psalmChoice && query !== this.searchTerm.trim()) {
      this.dropPsalmChoice()
      this.keepQueryInUrl("")
    }
    this.unread = []
    this.passageSuggestions = query
      ? this.suggestPassages(query, this.unread)
      : []
    this.offered = this.passageSuggestions.length > 0
    const settled = this.settlePsalmOffers(this.passageSuggestions)
    this.themes = themesNamed(query)
    this.pendingSearch = this.searchesOnPause(query)
    this.cdr.detectChanges()
    this.typed.next({ text, generation: this.searchGeneration })
    // Back to the words searched, the connection returned meanwhile.
    this.catchUp()
    // The earlier list is back, the field cleared or past a book's end: a
    // filter picked over a reference or a notice has yet to be applied to it.
    if (this.books !== this.searchedBooks) this.setBooks(this.books)
    return settled
  }

  /** Back to nothing searched: the psalm question replaced what was there. */
  private dropPsalmChoice(): void {
    this.psalmChoice = null
    this.hasSearched = false
    this.searchTerm = ""
    this.statusMessage = ""
    this.storedMatches = null
    this.nothingStored = false
    this.searchFailed = false
  }

  /**
   * Whether a typing pause searches `query` (trimmed): words, and a book's
   * name too, as "Sabedoria", "Números" or "os" (Oseias) are also words to
   * look up. Not a reference: "Jo 3" on the way to "Jo 3,16" is no search.
   */
  private searchesOnPause(query: string): boolean {
    const searched =
      query === this.searchTerm.trim() && this.books === this.searchedBooks
    if (query.length < 2 || searched) return false
    const { target } = this.resolvePassage(query)
    return !target || !!target.bookOnly
  }

  /** Opens a passage offered for what is typed. */
  openSuggestion({ query, psalm }: Pick<Offer, "query" | "psalm">): void {
    // The psalm it names, not to be looked for again.
    const settled = psalm?.pairedPsalm ? psalm : undefined
    void this.onSearchSubmit(query, { settled })
  }

  /** Opens a theme in the index, as openPassage does a passage. */
  openTheme(event: MouseEvent, slug: string): void {
    if (leftToTheBrowser(event)) return
    event.preventDefault()
    void this.router.navigate(["/indice", slug])
  }

  /**
   * One offer per passage named, in order, each once: the first opens the
   * whole query, as Return does; the others their own words up to the next
   * reference ("1Cor13,4", "Sl 94 (95)"), with the book they borrow
   * ("1Cor 13,4; 4,1" offers "1Cor 4,1").
   */
  private suggestPassages(query: string, unread: string[]): Offer[] {
    const { text, target, references, paired } = this.resolvePassage(
      query,
      unread,
    )
    const first = target && this.suggestPassage(target, query)
    // Return opens the first: no other offer when it can't be opened.
    if (!first) return []
    const offers = [first]
    // A psalm typed with both numbers has its own words.
    const pairOf = (ref: BibleReference, i: number) =>
      this.bookService.findTypedBook(ref.book, { fullName: true })?.id ===
      PSALMS_BOOK_ID
        ? paired.find(({ at, psalm }) => at === i && psalm === ref.chapter)?.own
        : undefined
    for (const [i, ref] of references.entries()) {
      if (i === 0) continue
      if (offers.length === MAX_PASSAGES) break
      const words = text
        .slice(ref.index, references[i + 1]?.index)
        .replace(/[\s;,.]+$/, "")
      // A psalm cited with both numbers keeps them, or it would be asked which.
      const own =
        pairOf(ref, i) ??
        (ref.match.startsWith(ref.book) ? words : `${ref.book} ${words}`)
      const next = this.resolvePassage(own).target
      const offer = next && this.suggestPassage(next, own)
      if (offer && !offers.some(({ label }) => label === offer.label)) {
        offers.push(offer)
      }
    }
    return offers
  }

  /** Whether the chapter opened has the verse named; throws as the API does. */
  private async passageExists({
    book,
    chapter,
    verseStart,
  }: PassageTarget): Promise<boolean> {
    // Not stored under that number (offline, a 404): it may still be printed.
    let missing = false
    const probe = await firstValueFrom(
      this.apiService.getVerse(book.id, chapter, verseStart || 1),
    ).catch((err) => {
      if (!verseStart || httpStatus(err) !== 404) throw err
      missing = true
      return undefined
    })
    // The probe finds a verse by the number it is stored under. Where a
    // chapter numbers some verses apart (Ester, Ben Sira) that verse prints
    // another, and the reader opens the printed one: ask the chapter whether
    // it has it, or "Sir 1,35" would open nothing.
    if (
      !missing &&
      (!verseStart ||
        probe?.numberLabel === undefined ||
        printedNumber(probe) === verseStart)
    ) {
      return true
    }
    // Its own failure: offline or the server's, the verse is not known missing.
    const { verses = [] } = await firstValueFrom(
      this.apiService.getChapter(book.id, chapter),
    )
    // A number the chapter lacks resolves to itself: it must be a verse's.
    const key = resolveVerseKey(verses, { number: verseStart ?? 1 })
    return verses.some(({ number }) => number === key)
  }

  /** The passages of the typed list after the one `query` opened. */
  private passagesAfter(query: string): NextPassage[] {
    const offers = this.suggestPassages(this.passageList || query, [])
    const opened = offers.findIndex((o) => o.query.trim() === query.trim())
    if (opened < 0) return []
    return offers.slice(opened + 1).flatMap(({ query: own, label }) => {
      const { target } = this.resolvePassage(own)
      if (!target) return []
      const { book, chapter } = target
      return {
        label: label.replace(/^(Abrir|Escolher o) /, ""),
        book,
        chapter,
        ...(target.verses && { range: { book, verses: target.verses } }),
        // Which of the two psalms: the search asks.
        ...(isAmbiguousPsalm(target)
          ? {
              commands: ["/search"],
              extras: { queryParams: { q: own }, info: NEXT_OF_LIST },
              otherChapter: psalmOfLiturgicalVerse(
                chapter,
                target.verseStart ?? 1,
              )?.psalm,
            }
          : {
              commands: ["/", book.id, chapter],
              extras: verseExtras(target),
              // Offline and not saved: the reader says so itself.
              exists: () =>
                this.passageExists(target).catch((err) => {
                  const status = httpStatus(err)
                  return status !== 404 && status !== 400
                }),
            }),
      }
    })
  }

  /**
   * "Abrir João 3,16", "Abrir Evangelho segundo São Lucas", or, for a psalm
   * the liturgy numbers otherwise, the choice between the two.
   */
  private suggestPassage(target: PassageTarget, query: string): Offer | null {
    const { book, chapter, verseStart, verseEnd } = target
    if (book.introSlug || target.bookOnly) {
      return { label: `Abrir ${book.name}`, query }
    }
    // "Jo 99": nothing to open. Return says so (onSearchSubmit).
    if (beyondBook(target)) return null
    // The reader opens whole verses; the label keeps "9a" as typed.
    const verses =
      target.citedVerses ??
      target.verses ??
      (verseEnd && verseEnd !== verseStart
        ? `${verseStart}-${verseEnd}`
        : verseStart)
    if (isAmbiguousPsalm(target)) {
      return verses === undefined
        ? { label: `Escolher o Salmo ${chapter}`, query }
        : {
            label: `Escolher o Salmo ${chapter},${verses}`,
            query,
            psalm: target,
          }
    }
    return { label: `Abrir ${passageLabel(book, chapter, verses)}`, query }
  }

  /**
   * «Abrir», not «Escolher», where only one of the psalms has the verse; no
   * offer where neither does, as for "Jo 99".
   */
  private async settlePsalmOffers(offers: Offer[]): Promise<void> {
    for (const offer of [...offers]) {
      if (offer.psalm?.verseStart === undefined) continue
      const psalms = await this.psalmsWithVerse(offer.psalm)
      // Typed on, or taken up, meanwhile.
      if (offers !== this.passageSuggestions) return
      if (psalms.length > 1) continue
      const settled = psalms[0] && this.suggestPassage(psalms[0], offer.query)
      if (settled) Object.assign(offer, settled, { psalm: psalms[0] })
      // Return opens the first: no other offer without it (suggestPassages).
      const kept =
        !settled && offer === offers[0]
          ? []
          : offers.filter(
              (o, i) =>
                (settled || o !== offer) &&
                // "Sl 118,145; 119,145" may be the same, once settled.
                offers.findIndex(({ label }) => label === o.label) === i,
            )
      offers.splice(0, offers.length, ...kept)
      this.cdr.detectChanges()
    }
  }

  /**
   * The passages a psalm number and verse may mean, here and as at Mass, each
   * by its own verses, where the psalm has the verse.
   */
  private async psalmsWithVerse(
    target: PassageTarget,
  ): Promise<PassageTarget[]> {
    const { chapter, verseStart = 1, verseEnd, verses, citedVerses } = target
    const here = { ...target, pairedPsalm: true }
    const liturgical = psalmOfLiturgicalVerse(chapter, verseStart)
    const psalms = [here]
    if (liturgical) {
      const { psalm, shift } = liturgical
      psalms.push({
        ...here,
        chapter: psalm,
        ...inPsalm({ verseStart, verseEnd, verses }, liturgical),
        ...(citedVerses
          ? { citedVerses: shiftVerses(citedVerses, shift) }
          : {}),
      })
    }
    const last = await Promise.all(
      psalms.map(({ chapter }) =>
        firstValueFrom(
          this.apiService.getChapter(PSALMS_BOOK_ID, chapter),
          // Offline and not saved: it can't be told, so it stays offered.
        ).then(
          // "20-21" may be stored as one, under 20.
          ({ verses }) =>
            verses?.length
              ? Math.max(
                  ...verses.map(({ number, numberLabel }) =>
                    Math.max(
                      number,
                      Number(numberLabel?.split(/\D+/).at(-1)) || 0,
                    ),
                  ),
                )
              : Number.POSITIVE_INFINITY,
          () => Number.POSITIVE_INFINITY,
        ),
      ),
    )
    const having = (verse: (target: PassageTarget) => number) =>
      psalms.filter((target, index) => verse(target) <= last[index])
    // The last verse tells them apart where one has it; else it may be a slip.
    const whole = having((t) => t.verseEnd ?? t.verseStart ?? 1)
    return whole.length > 0 && last.every(Number.isFinite)
      ? whole
      : having((t) => t.verseStart ?? 1)
  }

  /**
   * The passage a query names, which a search opens in the reader: a
   * reference ("Jo 3,16", "Sl 94 (95), 1-2") or a book's name. Null for words
   * to search, in `text`. Return and a typing pause both ask this, so they
   * agree; only Return opens it, as a pause mid-reference ("Jo 3" on the way
   * to "Jo 3,16") must not navigate away. A pause searches a book's name as
   * words instead (searchesOnPause).
   */
  private resolvePassage(
    query: string,
    unread: string[] = [],
  ): {
    text: string
    target: PassageTarget | null
    references: BibleReference[]
    paired: PairedPsalm[]
  } {
    // "Sl 94 (95), 1-2": with both numbers, a leaflet names one psalm, wherever
    // in its list: each is read from between its semicolons.
    const paired: PairedPsalm[] = []
    // Each segment as it will be read, so that the ones after count the same.
    const rewritten: string[] = []
    // Where the last pair stands in it.
    let since = 0
    const segments = this.entriesOf(query)
    const list = segments.filter((segment) => segment.trim()).length > 1
    for (const [i, segment] of segments.entries()) {
      const pair = parsePsalmPair(segment)
      const book = pair
        ? this.bookService.findTypedBook(pair.book, { fullName: true })
        : null
      if (!pair || book?.id !== PSALMS_BOOK_ID) {
        rewritten.push(segment)
        continue
      }
      // Another reference after only a space or a comma stays apart.
      const rest = pair.rest.replace(/^[,:.]\s*/, "")
      const after = this.referenceService.asTyped(rest)
      const numbered = /^[1-3]\s*\.?\s*[ªº]?\s*\p{L}/u.test(rest)
      const next =
        (numbered || /^\p{L}/u.test(rest)) &&
        this.referenceService
          .extract(after)
          .some(
            (r) =>
              (!numbered || r.index === 0) &&
              this.bookService.findTypedBook(r.book, { fullName: true }),
          )
      // In a list, words after the pair are a piece of their own, or they are
      // glued to its number ("Sl 23e 24").
      const apart = next || (list && /^\p{L}/u.test(rest))
      // Counted from the pair before, or a long list is parsed again at every
      // pair. With the pair itself: a lone unknown piece before it is only
      // dropped when there is another to read.
      const before = paired.at(-1)
      const upTo = this.referenceService.withWholeTitles(
        this.referenceService.asTyped(
          [
            ...rewritten.slice(since),
            ` ${pairedReference({ ...pair, rest: "" }, book.abrv)}`,
          ]
            .join(";")
            .trim(),
          [],
        ),
      )
      paired.push({
        psalm: pair.psalm,
        verse: pair.verse,
        own: apart
          ? segment.slice(0, segment.indexOf(")") + 1).trim()
          : segment.trim(),
        at: (before?.at ?? 0) + this.referenceService.extract(upTo).length - 1,
      })
      since = rewritten.length
      const named = apart
        ? `${pairedReference({ ...pair, rest: "" }, book.abrv)}; ${rest}`
        : pairedReference(pair, book.abrv)
      rewritten.push((i ? " " : "") + named)
    }
    const unpaired = rewritten.join(";")
    const text = this.referenceService.withWholeTitles(
      this.referenceService.asTyped(unpaired, unread),
    )
    const references = this.referenceService.extract(text)

    let target: PassageTarget | null = null
    if (references.length > 0) {
      // A well-formed Bible reference jumps straight into the reader instead
      // of going through the broader full-text search results flow.
      target = this.passageTarget(references[0], false)
      // Only a psalm: "Jr 23; Sl 23 (22)" shares the number, not the pair.
      if (target?.book.id === PSALMS_BOOK_ID) {
        const { chapter } = target
        target.pairedPsalm = paired.some(
          ({ psalm, at }) => at === 0 && psalm === chapter,
        )
      }
    } else {
      // The query is a book's name or abbreviation, or an introduction's
      // ("Pentateuco"), though a book comes first: "Joao" is João.
      const name = text.trim()
      const book =
        this.bookService.findTypedBook(name) ?? this.bookService.findBook(name)
      if (book && book.id !== "about") {
        target = { book, chapter: 1, pairedPsalm: false, bookOnly: true }
      }
    }

    // "Sl 115 (116B)" names the second half of this edition's 116.
    const half = target?.pairedPsalm && paired.find(({ at }) => at === 0)?.verse
    if (target && half && target.verseStart === undefined) {
      target.verseStart = half
    }
    return { text, target, references, paired }
  }

  /**
   * A list's entries: what ";" parts, and what stands before a psalm typed
   * with both numbers ("Jo 3,1 Sl 98 (97)", "Refrão: Sl 33 (32)"). A label
   * there is dropped, having no number to be a reference.
   */
  private entriesOf(query: string): string[] {
    const pairStart =
      /(^|[^\p{L}\d])(?:Livro\s+dos\s+)?\p{L}+\.?\s*\d{1,3}(?:\s*-\s*\d{1,3})?\s*[A-Za-z]?\s*\(\s*\d/giu
    return this.referenceService
      .tidyTyped(query)
      .split(";")
      .flatMap((segment) => {
        const cuts = [...segment.matchAll(pairStart)]
          .map((match) => match.index + match[1].length)
          .filter((at) => {
            const pair = parsePsalmPair(segment.slice(at))
            return (
              !!pair &&
              this.bookService.findTypedBook(pair.book, { fullName: true })
                ?.id === PSALMS_BOOK_ID
            )
          })
        if (!cuts.length) return [segment]
        const entries = [0, ...cuts].map((at, i) => segment.slice(at, cuts[i]))
        // Before the first pair: a label, a bullet or "1.", unless numbered.
        const before = entries[0].replace(/^\s*\d+[.)]/, "")
        return /\d/.test(before) ? entries : entries.slice(1)
      })
  }

  /** Where a reference opens in the reader; null for a book it doesn't know. */
  private passageTarget(
    ref: BibleReference,
    pairedPsalm: boolean,
  ): PassageTarget | null {
    // A book of the Bible: "1 Co 13" is not the About page, which findBook
    // falls back to, nor "Joao 3" the introduction to John's letters.
    const book = ref.book
      ? this.bookService.findTypedBook(ref.book, { fullName: true })
      : null
    if (!book) return null
    return {
      book,
      chapter: ref.chapter || 1,
      ...getVerseQueryParams(ref.verses, ref.crossChapter),
      citedVerses: citedVerses(ref.verses),
      pairedPsalm,
    }
  }

  /** The line under the offers, when a piece of the list wasn't read. */
  get unreadNote(): string {
    return this.unread.length && this.passageSuggestions.length
      ? `Não reconheço: ${this.unread.join("; ")}`
      : ""
  }

  /**
   * The field holds a reference, offered to open, over an earlier search: what
   * that one found isn't about it. Hidden, not removed, so that going back to
   * its words finds the list where it was.
   */
  get referenceTyped(): boolean {
    return (
      // Offered, even if taken back since, or being looked up.
      (this.offered || this.opening) &&
      this.hasSearched &&
      // A book's name is also a word: its search is on the way.
      !this.pendingSearch &&
      !this.noSuchPassage &&
      this.fieldText !== this.searchedWords &&
      this.fieldText !== this.searchTerm.trim()
    )
  }

  /** What the status region says. */
  get announcement(): string {
    if (this.pendingSearch) return "A procurar…"
    if (this.noSuchPassage) return this.statusMessage
    return (
      this.unreadNote ||
      this.scopeSaid ||
      (this.referenceTyped ? "" : this.statusMessage)
    )
  }

  /** Shows the native search field, holding the current query. */
  private syncNativeChrome(query = this.searchTerm): void {
    if (!this.native) return
    this.chromeQuery = query
    this.nativeChrome.show({
      mode: "search",
      themeMode: this.themeService.currentMode,
      query,
      filter: this.filter,
    })
  }

  /** The book filter, as the page's button and sheet and the shells show it. */
  get filter(): SearchFilter {
    const sections = filterSections((book) => this.bookName(book))
    return {
      value: this.books,
      label: filterLabel(this.books, sections),
      sections,
      // Android's recent searches cover the page's row, and show this one.
      ...(this.originOffer && { offer: this.originOffer }),
    }
  }

  /**
   * The website's sheet; the apps draw their own. It takes the books' names as
   * it opens, so not before they load; without them, their ids.
   */
  async openFilter(): Promise<void> {
    // Once, however often it is tapped while the books load.
    if (this.openingFilter) return
    this.openingFilter = true
    await this.bookService.initializeBooks().catch(() => {})
    this.openingFilter = false
    // The page left meanwhile: no sheet over another one.
    if (this.destroyRef.destroyed) return
    const sheet = this.bottomSheet.open<
      SearchFilterSheetComponent,
      SearchFilter,
      string
    >(SearchFilterSheetComponent, {
      data: this.filter,
      ariaLabel: "Onde pesquisar",
    })
    this.filterSheet = sheet
    this.filterSheetOpen = true
    this.backButton.closeOnBack(sheet)
    sheet
      .afterDismissed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((books) => {
        this.writeHeldUrl()
        if (books !== undefined) this.setBooks(books)
      })
  }

  /**
   * Watches the end of the list afresh: a new observer reports at once
   * whether the end is in view, which an end that stayed in view while a
   * page was added would otherwise never report again. Any of it in view
   * counts: iOS 27 lays the list out at fractions of a pixel, and the
   * one-pixel end, inside the list's clipped corners, may never show whole
   * (58 to 83% at some lengths), which stopped the list at 100 verses.
   */
  private attachObserverToSentinel() {
    this.observer?.disconnect()
    this.observer = null
    if (!this.sentinelElement) return
    this.observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !this.isLoading) {
          this.loadMoreResults()
        }
      },
      { threshold: 0 },
    )
    this.observer.observe(this.sentinelElement)
  }

  private async loadMoreResults() {
    if (this.isLoading || this.searchResults.length >= this.totalResults) return
    if (this.storedMatches) {
      const shown = this.searchResults.length
      this.searchResults.push(
        ...this.storedMatches
          .slice(shown, shown + STORED_PAGE_SIZE)
          .map((v) => this.toDisplayVerse(v)),
      )
      this.attachObserverToSentinel()
      this.cdr.detectChanges()
      return
    }

    const generation = this.searchGeneration
    const isStale = () => generation !== this.searchGeneration

    this.isLoading = true
    try {
      const results = await firstValueFrom(
        this.searchServer(this.searchTerm, this.currentPage + 1),
      )
      if (isStale()) return
      this.searchResults.push(
        ...results.verses.map((v) => this.toDisplayVerse(v)),
      )
      this.totalResults = results.total
      this.currentPage++
      this.attachObserverToSentinel() // Re-attach observer after loading more results
    } catch (error) {
      if (isStale()) return
      console.error("Error loading more results:", error)
    } finally {
      // A stale `return` in the try still lands here; don't clear the newer
      // search's loading state.
      if (!isStale()) {
        this.isLoading = false
        this.cdr.detectChanges()
      }
    }
  }

  /**
   * Opens the passage the query names, or searches its words. `typed`: it
   * ran on a typing pause, while the field may still be in use.
   */
  async onSearchSubmit(
    query: string,
    {
      typed = false,
      settled,
      words = false,
    }: {
      typed?: boolean
      settled?: PassageTarget | undefined
      words?: boolean
    } = {},
  ): Promise<void> {
    // Nothing typed: nothing to look for, and no "no results for « »".
    if (!query.trim()) return
    this.scopeSaid = ""
    const generation = ++this.searchGeneration
    const isStale = () => generation !== this.searchGeneration
    const revision = this.inputRevision
    // `words` (a filter's re-search) is of the list's words, not the field's:
    // what goes with the field stays as it is.
    if (!words) {
      // Submitted again unedited, the list has no offers left to tell it by.
      if (this.passageSuggestions.length > 0) {
        this.passageList =
          this.passageSuggestions.length > 1 ? this.fieldText : ""
      } else if (query.trim() !== this.passageList) {
        this.passageList = ""
      }
      this.fieldText = query.trim()
    }
    this.opening = false
    if (this.psalmChoice) this.dropPsalmChoice()
    // Back to what the status said before the notice: cleared here, the flag
    // no longer told an edit during this lookup to put it back.
    if (this.noSuchPassage) this.statusMessage = this.statusBeforeNoSuchPassage
    this.noSuchPassage = false
    this.pendingSearch = false
    // Taken up (tapped, or Return): no second copy of it above what follows.
    // A pause leaves the offer to open a book whose name it searches.
    // Return opens the first offer: the psalm it names, if settled.
    const [first] = this.passageSuggestions
    if (first?.psalm?.pairedPsalm && first.query.trim() === query.trim()) {
      settled ??= first.psalm
    }
    if (!typed) {
      this.passageSuggestions = []
      this.offered = false
      this.unread = []
    }
    if (!words) this.themes = themesNamed(query)
    const { text, target: named } = words
      ? { text: query, target: null }
      : this.resolvePassage(query)
    // Words open nothing, not even a psalm settled for what the field offers.
    let target = words
      ? null
      : (settled ?? (typed && named?.bookOnly ? null : named))

    // Only a psalm that has the verse asked for can be meant.
    if (target && isAmbiguousPsalm(target) && target.verseStart !== undefined) {
      this.opening = true
      const psalms = await this.psalmsWithVerse(target)
      if (isStale()) return
      this.opening = false
      // Edited meanwhile, or in neither psalm: nothing to open or to ask.
      const edited = revision !== this.inputRevision
      if (edited || psalms.length === 0) {
        const picked = this.books
        this.abandonSearch()
        if (!edited) this.showNoSuchPassage()
        // The filter picked since is for the words typed since.
        else this.setBooks(picked)
        this.cdr.detectChanges()
        this.catchUp()
        return
      }
      if (psalms.length === 1) target = psalms[0]
    }

    if (target && isAmbiguousPsalm(target)) {
      this.showPsalmChoice(
        query,
        target.book,
        target.chapter,
        target.verseStart,
        target.verseEnd,
        target.verses,
      )
      return
    }

    if (target && beyondBook(target)) {
      // No need to ask the server about "Jo 99".
      this.abandonSearch()
      this.showNoSuchPassage()
      this.cdr.detectChanges()
      return
    }

    if (target) {
      const { book: targetBook, chapter: targetChapter } = target
      // A standalone introduction has no chapters: nothing to probe, and its
      // only page is /intro.
      const isIntro = !!targetBook.introSlug
      let noSuchPassage = false
      this.opening = true
      try {
        if (!isIntro && !(await this.passageExists(target))) {
          throw Object.assign(new Error("No such verse"), { status: 404 })
        }
        if (isStale()) return
        // Edited meanwhile: not opened over the newer text.
        const wanted = revision === this.inputRevision
        const wayBack =
          wanted && this.keepWayBack(this.passageList, this.fieldText)
        const navigated =
          wanted &&
          (await this.router.navigate(
            [
              "/",
              targetBook.id,
              isIntro ? BookService.INTRO_URL_SEGMENT : targetChapter,
            ],
            verseExtras(target),
          ))
        if (navigated && !wayBack) {
          // Reading on gets to the rest of a range, not to the next of a list.
          const next = this.passagesAfter(query)
          if (next.length) this.toast.showNext(target, next)
          else {
            this.toast.showContinuation(
              target.book,
              target.chapter,
              target.verses,
            )
          }
        }
        if (navigated || isStale()) return
      } catch (err) {
        if (isStale()) return
        console.error(err)
        const status = httpStatus(err)
        if (status === 404 || status === 400) {
          noSuchPassage = true
        } else if (this.network.isOffline) {
          this.toast.show(
            "Sem ligação, e este capítulo ainda não está guardado neste dispositivo.",
            { action: "OK" },
          )
        } else {
          this.toast.show("Não foi possível abrir a passagem.", {
            action: "OK",
          })
        }
      }
      // Still here: the previous results stay on screen.
      this.opening = false
      const picked = this.books
      this.abandonSearch()
      // Not if the field was edited meanwhile: the notice would be for text
      // no longer there.
      if (noSuchPassage && revision === this.inputRevision) {
        this.showNoSuchPassage()
      }
      // After the notice, which a search mustn't take: the filter picked since
      // is for the words typed since, or one still waiting.
      this.setBooks(revision !== this.inputRevision ? picked : this.books)
      this.cdr.detectChanges()
      this.catchUp()
      return
    }

    // A search superseding one still under way keeps the page the older one
    // would go back to.
    if (!this.searching) {
      this.beforeSearch = {
        searchTerm: this.searchTerm,
        searchedBooks: this.searchedBooks,
        hasSearched: this.hasSearched,
        storedMatches: this.storedMatches,
        nothingStored: this.nothingStored,
        searchFailed: this.searchFailed,
        statusMessage: this.statusMessage,
        searchedWords: this.searchedWords,
      }
    }
    // Set only for text searches: a failed reference lookup leaves the
    // previous results on screen, and paging and highlighting read this.
    this.searchTerm = text
    this.searchedBooks = this.books
    // The address's own words under another filter: its entry's from now on,
    // should they be left before they answer, or fail.
    if (text === this.urlQuery && this.books !== this.urlBooks) {
      this.urlBooks = this.books
      this.writeUrl()
    }
    if (!words) this.searchedWords = query.trim()
    if (!typed) {
      this.fieldValue = text
      this.typedQuery = null
    }
    this.syncNativeChrome()
    this.hasSearched = true
    this.isLoading = true
    this.searching = true
    this.storedMatches = null
    this.nothingStored = false
    this.searchFailed = false
    this.statusMessage = "A procurar…"
    try {
      if (this.network.isOffline) {
        // The search by meaning runs on the server; the stored Bible can
        // still be searched for words.
        const stored = await this.searchStoredBible(text, true)
        if (isStale()) return
        this.nothingStored = !stored
      } else {
        const results = await firstValueFrom(this.searchServer(text, 1))
        if (isStale()) return
        this.takeServerResults(results)
      }
      this.showResults(text, typed)
    } catch (error) {
      if (isStale()) return
      // The server couldn't answer: the stored Bible still can.
      const offline = this.network.isOffline
      const stored = await this.searchStoredBible(text, offline)
      if (isStale()) return
      if (stored || offline) {
        this.nothingStored = !stored
        this.showResults(text, typed)
        return
      }
      this.showSearchFailed(error)
    } finally {
      if (!isStale()) {
        this.isLoading = false
        this.searching = false
        this.cdr.detectChanges()
        this.catchUp()
      }
    }
  }

  private searchServer(text: string, page: number) {
    return this.searchedBooks
      ? this.apiService.search(text, page, undefined, this.searchedBooks)
      : this.apiService.search(text, page)
  }

  /** Narrows or widens the words searched: the list is found again. */
  setBooks(books: string): boolean {
    const before = this.books
    this.books = filterValue(chosenBooks(books))
    if (this.books !== before) this.scopeSaid = ""
    this.syncNativeChrome(this.chromeQuery)
    // Back to the filter searched with, the pause may have nothing to search.
    if (this.pendingSearch) {
      this.pendingSearch = this.searchesOnPause(this.fieldText)
    }
    // Not over a reference typed or opening, or its notice, which a search
    // would take from; words waiting for the pause are searched with it anyway.
    const busy =
      this.pendingSearch ||
      this.referenceTyped ||
      this.opening ||
      this.noSuchPassage ||
      // The filter has no bearing on which psalm is meant.
      !!this.psalmChoice
    const stale = this.books !== this.searchedBooks
    const searches = stale && this.hasSearched && !!this.searchTerm && !busy
    if (searches) {
      // As words: they may read as a passage now that the books have loaded.
      void this.onSearchSubmit(this.searchTerm, { typed: true, words: true })
    }
    // The native field and menu mark nothing for checking (zoneless).
    this.cdr.markForCheck()
    return searches
  }

  private takeServerResults(results: VersePage): void {
    this.searchResults = results.verses.map((v) => this.toDisplayVerse(v))
    this.totalResults = results.total
    this.currentPage = 1
    void this.analyticsService.track("search")
  }

  /** Not "no results": the page says the search itself failed, and why. */
  private showSearchFailed(error: unknown): void {
    console.error("Error loading search results:", error)
    this.searchFailed = true
    const status = httpStatus(error)
    this.searchFailedMessage =
      status === 429
        ? SEARCH_RATE_LIMITED
        : status === 400 && this.searchTerm.length > 200
          ? SEARCH_TOO_LONG
          : SEARCH_FAILED
    this.searchResults = []
    this.totalResults = 0
    this.statusMessage = this.searchFailedMessage
  }

  /**
   * Whether the page still shows what a search without a connection found,
   * untouched: not scrolled, the field as it was, nothing newer under way.
   */
  private awaitsConnection(): boolean {
    const offlineResults =
      this.nothingStored ||
      (!!this.storedMatches && searchedOffline.has(this.storedMatches))
    return (
      offlineResults &&
      this.hasSearched &&
      !this.searching &&
      !this.opening &&
      !this.pendingSearch &&
      !this.psalmChoice &&
      !this.noSuchPassage &&
      (this.fieldText === this.searchedWords ||
        this.fieldText === this.searchTerm.trim()) &&
      !this.resultsContainer?.nativeElement.scrollTop &&
      !this.page?.nativeElement.scrollTop
    )
  }

  /** The connection came back while the page was busy, or was another's. */
  private catchUp(): void {
    if (!this.network.isOffline) void this.searchAgain()
  }

  /**
   * The connection is back: the same words, searched by meaning. Not through
   * onSearchSubmit, which could open a passage, and with what is on screen
   * left until the answer.
   */
  private async searchAgain(): Promise<void> {
    if (!this.awaitsConnection()) return
    const generation = ++this.searchGeneration
    const text = this.searchTerm
    // Asked again once it answers: the reader may have moved on meanwhile.
    const unwanted = () =>
      generation !== this.searchGeneration || !this.awaitsConnection()
    try {
      const results = await firstValueFrom(this.searchServer(text, 1))
      if (unwanted()) return
      this.storedMatches = null
      this.nothingStored = false
      this.takeServerResults(results)
      this.showResults(text, true)
    } catch (error) {
      // Offline again: the note on screen still says why.
      if (unwanted() || this.network.isOffline) return
      if (this.storedMatches) {
        searchedOffline.delete(this.storedMatches)
      } else {
        this.nothingStored = false
        this.showSearchFailed(error)
      }
    }
    this.cdr.detectChanges()
  }

  /**
   * A reference or the psalm choice took over. A word search still under way
   * is stale, and its `finally` skips the cleanup: the page goes back to what
   * it showed before that search, rather than "A procurar…" for good.
   */
  private showNoSuchPassage(): void {
    // Not the notice itself: a second submit of the same reference resets the
    // flag first, and the notice was then kept as what to go back to.
    if (this.statusMessage !== NO_SUCH_PASSAGE) {
      this.statusBeforeNoSuchPassage = this.statusMessage
    }
    this.noSuchPassage = true
    this.statusMessage = NO_SUCH_PASSAGE
    // Reloaded, the page found the search before this one again.
    if (this.urlQuery === this.fieldText) return
    const before = this.urlBeforeNotice ?? {
      query: this.urlQuery,
      books: this.urlBooks,
    }
    this.keepQueryInUrl(this.fieldText, this.books)
    this.urlBeforeNotice = before
  }

  private abandonSearch(): void {
    // A pick not yet searched with (over a reference, say) is kept.
    const waiting = this.books !== this.searchedBooks
    this.isLoading = false
    if (this.searching) {
      this.searching = false
      if (this.beforeSearch) Object.assign(this, this.beforeSearch)
      this.beforeSearch = null
      // The address took the abandoned search's filter as it began.
      if (
        this.hasSearched &&
        this.searchTerm === this.urlQuery &&
        this.urlBooks !== this.searchedBooks
      ) {
        this.urlBooks = this.searchedBooks
        this.writeUrl()
      }
    }
    // The picker names the filter of the list that stays.
    if (this.hasSearched && !waiting) {
      this.books = this.searchedBooks
      this.syncNativeChrome(this.chromeQuery)
    }
  }

  /**
   * Searches the Bible stored on the device for the query's words. False when
   * none is stored, as before the app has once been online, or when a newer
   * submit superseded the search meanwhile (its caller checks for that).
   */
  private async searchStoredBible(
    text: string,
    offline: boolean,
  ): Promise<boolean> {
    const generation = this.searchGeneration
    const found = await this.offlineSearch.search(text)
    const ids = this.searchedBooks.split(",")
    const matches =
      found && this.searchedBooks
        ? found.filter((verse) => ids.includes(verse.bookId))
        : found
    // Superseded: the page belongs to the newer submit.
    if (generation !== this.searchGeneration) return false
    if (matches === null) {
      this.searchResults = []
      this.totalResults = 0
      return false
    }
    if (offline) searchedOffline.add(matches)
    else searchedOffline.delete(matches)
    this.storedMatches = matches
    this.searchResults = matches
      .slice(0, STORED_PAGE_SIZE)
      .map((v) => this.toDisplayVerse(v))
    this.totalResults = matches.length
    this.currentPage = 1
    return true
  }

  /**
   * The outcome of a word search: its count read out, the list at the top,
   * and after Return the keyboard closed over it. A search that ran on a
   * typing pause leaves the field in use.
   */
  private showResults(text: string, typed: boolean): void {
    this.searching = false
    // The heading has the count; a toast over the list only hid a result.
    this.statusMessage = this.nothingStored
      ? this.nothingStoredMessage
      : this.totalResults === 0
        ? `Nenhum resultado para «${text}»`
        : this.resultsHeading
    if (
      !typed &&
      this.totalResults > 0 &&
      document.activeElement instanceof HTMLElement
    ) {
      document.activeElement.blur()
    }
    // An end of the list kept from the last results may be in view of the
    // new ones too; one rendered anew is watched as Angular sets it.
    this.attachObserverToSentinel()
    this.scrollToTop()
    // New results start at the top: a place noted in the last ones isn't theirs.
    this.scrolledTo = 0
    this.pageScrolledTo = 0
    this.keepQueryInUrl(text)
  }

  /**
   * The results answer an older query than the field's: new words not yet
   * searched, a reference typed over them, or a search still under way.
   * Dimmed rather than cleared, so no "Nenhum resultado" flashes meanwhile.
   */
  get resultsStale(): boolean {
    return (
      this.searching ||
      (this.typedQuery !== null &&
        this.typedQuery !== this.searchedWords &&
        this.typedQuery !== this.searchTerm.trim())
    )
  }

  /**
   * "23 resultados", "Os 100 versículos que melhor correspondem" when the search capped it, or
   * for the stored Bible "12 versículos com estas palavras".
   */
  get resultsHeading(): string {
    if (this.searching || this.pendingSearch) return "A procurar…"
    if (this.storedMatches) {
      return this.totalResults === 1
        ? "1 versículo com estas palavras"
        : `${this.totalResults} versículos com estas palavras`
    }
    if (this.totalResults >= SEARCH_RESULT_CAP) {
      return `Os ${SEARCH_RESULT_CAP} versículos que melhor correspondem`
    }
    return this.totalResults === 1
      ? "1 resultado"
      : `${this.totalResults} resultados`
  }

  /** What still works offline, before anything is searched. */
  get offlineHint(): string {
    return this.offlineData.isBibleDownloaded()
      ? "Sem ligação: pode abrir referências, como Jo 3,16, e procurar palavras no texto guardado neste dispositivo."
      : "Sem ligação: a Bíblia não está guardada neste dispositivo; alguns capítulos que já leu podem ainda abrir."
  }

  /** Why the results are a word search, under their heading. */
  get storedResultsHint(): string {
    return this.storedMatches && searchedOffline.has(this.storedMatches)
      ? "Sem ligação: procura as palavras no texto guardado. A pesquisa pelo sentido volta com a ligação."
      : "A pesquisa pelo sentido não respondeu: procura as palavras no texto guardado."
  }

  /** "Lucas 2,32", "Salmo 23 (22),4": as the text cites passages. Until the
   *  book list has loaded, only "2,32". */
  resultReference(result: Verse): string {
    const book = this.booksLoaded()
      ? this.findBookById(result.bookId)
      : undefined
    // As printed, the number the link opens, not the one stored (Ester).
    const printed = printedNumber(result)
    return book
      ? passageLabel(book, result.chapterNumber, printed)
      : `${result.chapterNumber},${printed}`
  }

  /**
   * Most psalms have a different number in the liturgy (see psalms.ts), and a
   * number copied from a leaflet would open a different psalm here. Rather
   * than guess, offer both, each by how it begins.
   */
  private showPsalmChoice(
    query: string,
    psalms: Book,
    psalm: number,
    verseStart: number | undefined,
    verseEnd: number | undefined,
    verses: string | undefined,
  ): void {
    const liturgical = psalmFromLiturgical(psalm)
    if (!liturgical) return
    const cited =
      verseStart === undefined
        ? null
        : psalmOfLiturgicalVerse(psalm, verseStart)
    const option = (
      number: number,
      note: string,
      { verseStart: from = 1, verseEnd: to, verses: named }: CitedVerses,
    ) => ({
      psalm: number,
      ...(from > 1 || to || named ? { verseStart: from } : {}),
      ...(to ? { verseEnd: to } : {}),
      ...(named ? { verses: named } : {}),
      label: passageLabel(psalms, number),
      note,
      title:
        psalms.chapters?.find((chapter) => chapter.number === number)?.title ??
        "",
    })
    // No list stays for the picker to name: it keeps what was picked.
    const picked = this.books
    this.abandonSearch()
    this.books = picked
    this.searchedBooks = picked
    this.syncNativeChrome(this.chromeQuery)
    this.psalmChoice = [
      option(psalm, "nesta Bíblia", { verseStart, verseEnd, verses }),
      option(
        cited?.psalm ?? liturgical.psalm,
        "como na Missa",
        cited
          ? inPsalm({ verseStart, verseEnd, verses }, cited)
          : { verseStart: liturgical.verse },
      ),
    ]
    this.searchTerm = query
    this.fieldValue = query
    this.searchResults = []
    this.totalResults = 0
    this.hasSearched = true
    this.statusMessage = "Qual salmo procura?"
    this.syncNativeChrome()
    this.keepQueryInUrl(this.passageList || query)
    this.cdr.detectChanges()

    const choice = this.psalmChoice
    for (const entry of choice) {
      firstValueFrom(
        this.apiService.getVerse(
          PSALMS_BOOK_ID,
          entry.psalm,
          entry.verseStart ?? 1,
        ),
      ).then(
        (verse) => {
          if (this.psalmChoice !== choice) return
          entry.firstLine = firstLine(verse)
          this.cdr.detectChanges()
        },
        () => {}, // Offline and not saved yet: the title stands in.
      )
    }
  }

  /** The verse as one line, the query's words marked, accents aside. */
  private toDisplayVerse(verse: Verse): Verse {
    return {
      ...verse,
      highlightedSegments: highlightWords(verseText(verse), this.searchTerm),
    }
  }

  @ViewChild("container") private page?: ElementRef<HTMLElement>

  @ViewChild("resultsContainer", { static: false })
  resultsContainer!: ElementRef

  scrollToTop() {
    afterNextRender(
      () => {
        if (this.resultsContainer?.nativeElement) {
          this.resultsContainer.nativeElement.scrollTo({
            top: 0,
            behavior: "smooth",
          })
        }
      },
      { injector: this.injector },
    )
  }

  /**
   * One tap to the book being read as search was opened, or back from any
   * filter to the whole Bible. None over a search that found nothing.
   */
  get bookOffer(): SearchFilter["offer"] | null {
    const foundNothing =
      this.hasSearched &&
      !this.isLoading &&
      !this.searching &&
      !this.pendingSearch &&
      !this.psalmChoice &&
      !this.searchFailed &&
      !this.nothingStored &&
      this.searchResults.length === 0
    return foundNothing ? null : this.originOffer
  }

  private get originOffer(): SearchFilter["offer"] | null {
    if (!this.cameFrom || !this.booksLoaded()) return null
    const [segment, intro] = decodeURIComponent(this.cameFrom).split("/")
    // The reader takes other names too (/sal/23); "joao/intro" is another book.
    const book =
      this.bookService.findBookByUrlAbrv(segment) ??
      (intro ? undefined : this.bookService.findUrlBook(segment, 1))
    // A book of the canon only, not the About page or an introduction.
    if (!book || !filterValue([book.id])) return null
    if (this.books) return { value: "", label: "Procurar em toda a Bíblia" }
    // "1 Tessalonicenses" never breaks after its number.
    const name = book.shortName.replace(/^(\d) /, "$1\u00a0")
    return { value: book.id, label: `Procurar só em ${name}` }
  }

  /** Whether the results' list is what the page shows. */
  get listShown(): boolean {
    return (
      !this.noSuchPassage &&
      (this.hasSearched || this.pendingSearch) &&
      !this.psalmChoice &&
      !this.searchFailed &&
      !this.nothingStored &&
      // A reference being typed hides the list; the offer stays outside it.
      !this.referenceTyped &&
      this.searchResults.length > 0
    )
  }

  takeOffer(books: string): void {
    const searches = this.setBooks(books)
    // With no search to say it, the new scope is said.
    if (!searches) {
      this.scopeSaid = this.books
        ? `A procurar só em ${this.filter.label}`
        : "A procurar em toda a Bíblia"
    }
  }

  bookName(bookId: string): string {
    return (
      (this.booksLoaded() && this.findBookById(bookId)?.shortName) || bookId
    )
  }

  findBookById(bookId: string): Book | undefined {
    return this.bookService.findBook(bookId)
  }

  /** A result's verse as a link names it: by its printed number, which an
   *  addition's letter goes with (Ester), not the number it is stored under. */
  verseRef(verse: Verse): string | number {
    return verseRefValue(verse, verse.bookId, verse.chapterNumber)
  }

  /** A result's or a psalm's address: a real link, which a keyboard, a
   *  screen reader and "open in a new tab" can follow. */
  passageHref(
    bookId: string,
    chapter: number,
    verseStart?: string | number,
    verseEnd?: number,
    verses?: string,
  ): string {
    const end =
      (verseEnd ? `&verseEnd=${verseEnd}` : "") +
      (verses ? `&verses=${verses}` : "")
    const query = verseStart ? `?verseStart=${verseStart}${end}` : ""
    return `/${this.passagePath(bookId, chapter).join("/")}${query}`
  }

  /**
   * As the reader's own links write it (/jo/3, /sl/23, /jo/intro): the
   * book's id (jhn, psa) is a page only the app knows, which a new tab could
   * not open on the server. Until the book list loads, the id, which the app
   * still opens.
   */
  private passagePath(bookId: string, chapter: number): string[] {
    const book = this.booksLoaded()
      ? this.bookService.findBookById(bookId)
      : undefined
    return [
      book ? this.bookService.getUrlAbrv(book) : bookId,
      this.bookService.getChapterUrlSegment(chapter),
    ]
  }

  /**
   * A passage opens, from the typed `list` ("" for none): Back finds that, or
   * the results on screen. The iPhone and iPad have no Back in the reader, so
   * they get a button for it.
   */
  private keepWayBack(list: string, typed = ""): boolean {
    if (list) {
      this.keepQueryInUrl(list, this.books)
      this.memory.list = list
      this.memory.listBooks = this.books
    }
    // «Is», searched at a pause on the way to «Is 8,23», is no search to go
    // back to.
    const term = this.searchTerm.trim()
    // Words with a reference typed after them were searched for themselves.
    const [reference] = this.referenceService.extract(
      this.referenceService.asTyped(typed),
    )
    const onTheWay =
      typed !== term && typed.startsWith(term) && !reference?.index
    const query =
      list ||
      (this.searchResults.length && !this.psalmChoice && !onTheWay
        ? this.searchTerm
        : "")
    // The way back returns to these words, which may not have answered yet.
    if (query) this.memory.origin = { term: query, from: this.cameFrom }
    const shown = !!query && this.nativeChrome.ios
    if (shown) this.toast.showReturnToSearch(query)
    return shown
  }

  /**
   * Opens a passage within the app. With a modifier the click is the
   * browser's (a new tab or window); a middle click never arrives as one.
   */
  openPassage(
    event: MouseEvent,
    bookId: string,
    chapter: number,
    verseStart?: string | number,
    verseEnd?: number,
    verses?: string,
  ): void {
    if (leftToTheBrowser(event)) return
    event.preventDefault()
    // A psalm chosen for a typed list, or a word search's own result.
    const list = this.psalmChoice ? this.passageList : ""
    const wayBack = this.keepWayBack(list)
    const next = list && !wayBack ? this.passagesAfter(this.fieldText) : []
    const opening = this.router.navigate(
      ["/", ...this.passagePath(bookId, chapter)],
      verseStart
        ? {
            queryParams: {
              verseStart,
              ...(verseEnd ? { verseEnd } : {}),
              ...(verses ? { verses } : {}),
            },
          }
        : {},
    )
    if (!next.length) return
    void opening.then((opened) => {
      if (opened) this.toast.showNext({ book: { id: bookId }, chapter }, next)
    })
  }
}

/** A chapter past the book's last ("Jo 99"); an introduction has none. */
/** A lone verse or range with its parts ("16b", "5-9a", "16bc"); else none. */
function citedVerses(verses?: VerseReference[]): string | undefined {
  if (verses?.length !== 1) return undefined
  const [verse] = verses
  if (verse.type === "single") return `${verse.verse}${verse.part ?? ""}`
  const start = `${verse.start}${verse.startPart ?? ""}`
  const endPart = verse.endPart ?? ""
  return verse.start === verse.end
    ? `${start}${endPart}`
    : `${start}-${verse.end}${endPart}`
}

type CitedVerses = Pick<PassageTarget, "verseStart" | "verseEnd" | "verses">

/** The verses of a passage, as the reader's address has them. */
function verseExtras({ verseStart, verseEnd, verses }: CitedVerses) {
  return verseStart === undefined
    ? {}
    : {
        queryParams: {
          verseStart,
          ...(verseEnd ? { verseEnd } : {}),
          ...(verses ? { verses } : {}),
        },
      }
}

/** Verses the liturgy cites, by the numbers of this edition's `psalm`. */
function inPsalm(
  { verseStart = 1, verseEnd, verses }: CitedVerses,
  { psalm, shift }: { psalm: number; shift: number },
): CitedVerses {
  const into = /-(\d+),(\d+)$/.exec(verses ?? "")
  if (into) {
    // "113,20-114,3" ends in a psalm numbered the liturgy's way too: 116,3.
    const [endChapter, endVerse] = into.slice(1).map(Number)
    const end = psalmOfLiturgicalVerse(endChapter, endVerse)
    return {
      verseEnd: undefined,
      verses: undefined,
      ...getVerseQueryParams(undefined, {
        type: "crossChapterRange",
        startChapter: psalm,
        startVerse: verseStart - shift,
        endChapter: end?.psalm ?? endChapter,
        endVerse: endVerse - (end?.shift ?? 0),
      }),
    }
  }
  return {
    verseStart: verseStart - shift,
    verseEnd: verseEnd && verseEnd - shift,
    verses: verses && shiftVerses(verses, shift),
  }
}

/** A psalm's verses as another numbering has them. */
function shiftVerses(verses: string, shift: number): string {
  return verses.replace(/\d+/g, (n) => String(Number(n) - shift))
}

/** A psalm number that names one psalm here and another in the liturgy. */
function isAmbiguousPsalm({ book, chapter, pairedPsalm }: PassageTarget) {
  return (
    book.id === PSALMS_BOOK_ID &&
    !pairedPsalm &&
    isAmbiguousPsalmNumber(chapter)
  )
}

function beyondBook({ book, chapter, bookOnly }: PassageTarget): boolean {
  return !book.introSlug && !bookOnly && chapter > book.chapterCount
}

/** The HTTP status of a failed request; HttpErrorResponse isn't guaranteed. */
function httpStatus(error: unknown): number | undefined {
  return typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number"
    ? error.status
    : undefined
}

/**
 * A verse's first line of verse. Many psalms open with a heading ("Salmo de
 * David."), set apart by a paragraph break; the line after it is the one
 * people know.
 */
export function firstLine(verse: Verse): string | undefined {
  const lines = verseLines(verse)
  const heading = lines.findIndex((line) => line.paragraph)
  const from = (index: number) =>
    lines.slice(index).find((line) => line.text)?.text
  return (heading === -1 ? undefined : from(heading)) ?? from(0)
}
