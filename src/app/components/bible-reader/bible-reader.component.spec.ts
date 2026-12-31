import { LiveAnnouncer } from "@angular/cdk/a11y"
import { Location, NgComponentOutlet, NgTemplateOutlet } from "@angular/common"
import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  input,
  NO_ERRORS_SCHEMA,
  output,
  PendingTasks,
  PLATFORM_ID,
  signal,
} from "@angular/core"
import {
  ComponentFixture,
  DeferBlockBehavior,
  DeferBlockState,
  TestBed,
} from "@angular/core/testing"
import { MatBottomSheet } from "@angular/material/bottom-sheet"
import { type MatDrawer, MatSidenavModule } from "@angular/material/sidenav"
import { MatSnackBar } from "@angular/material/snack-bar"
import { By } from "@angular/platform-browser"
import { BrowserAnimationsModule } from "@angular/platform-browser/animations"
import {
  ActivatedRoute,
  type Event,
  type Navigation,
  NavigationStart,
  Router,
  RouterLink,
} from "@angular/router"
import { Capacitor } from "@capacitor/core"
import { BehaviorSubject, of, Subject, throwError } from "rxjs"
import type { Mock } from "vitest"
import { page } from "vitest/browser"
import { CHOOSE_CHAPTER, MAIS365_BOOK, RESUME_READING } from "../../bible-canon"
import {
  KeepPlaceDirective,
  NOTE_MS,
} from "../../directives/keep-place/keep-place.directive"
import { PagedNavigationDirective } from "../../directives/paged-navigation/paged-navigation.directive"
import { indexBookmarkLabel } from "../../pastoral-index-bookmarks"
import { AnalyticsService } from "../../services/analytics.service"
import { AutoScrollService } from "../../services/auto-scroll.service"
import { BackButtonService } from "../../services/back-button.service"
import { BibleApiService } from "../../services/bible-api.service"
import { BibleReaderAnimationService } from "../../services/bible-reader-animation.service"
import { BookService } from "../../services/book.service"
import { REVERT_STATE } from "../../services/depth-location-strategy"
import { HapticsService } from "../../services/haptics.service"
import { Mais365Service } from "../../services/mais365.service"
import { NativeChromeService } from "../../services/native-chrome.service"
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
import {
  STUDY_CHUNK,
  StudyModeService,
} from "../../services/study-mode.service"
import { TextAlignService } from "../../services/text-align.service"
import { TextSelectionService } from "../../services/text-selection.service"
import {
  CHAPTER_STEP,
  OPENED_LINK,
  ToastService,
} from "../../services/toast.service"
import { VerseSelectionService } from "../../services/verse-selection.service"
import { printMedia } from "../../testing/forced-colors"
import { createSpyObj, type SpyObj } from "../../testing/spy-obj"
import { markLinked, shownLocation } from "../../utils/shown-location"
import { parseVerseRef } from "../../utils/verse-ref"
import { BookIntroComponent } from "../book-intro/book-intro.component"
import { VerseComponent } from "../verse/verse.component"
import {
  BibleReaderComponent,
  PLACE_REST_MS,
  RETRY_FEEDBACK_MS,
} from "./bible-reader.component"

/** The index's page, which its route resolves: a stand-in for its real one. */
@Component({ selector: "index-page-stub", template: "Temas" })
class IndexPageStub {}

/** A step to the next or previous chapter: reading on keeps the way back. */
const STEP = { info: CHAPTER_STEP }
/** A failed chapter going back to the one shown (DepthLocationStrategy). */
const REVERT = { replaceUrl: true, state: REVERT_STATE }

/** Whether the reader asked for auto-scroll's controls (it shows them only where the text scrolls). */
function setAutoScrollPreference(
  component: BibleReaderComponent,
  asked: boolean,
): void {
  ;(
    component as unknown as { autoScrollControlsPreference: boolean }
  ).autoScrollControlsPreference = asked
}

describe("BibleReaderComponent", () => {
  let component: BibleReaderComponent
  let fixture: ComponentFixture<BibleReaderComponent>

  let autoScrollServiceSpy: SpyObj<AutoScrollService>
  let apiServiceSpy: SpyObj<BibleApiService>
  let bookServiceSpy: SpyObj<BookService>
  let preferencesServiceSpy: SpyObj<PreferencesService>
  let routerSpy: SpyObj<Router>
  /** Router.currentNavigation: set while a navigation is in flight. */
  let routerEvents: Subject<Event>
  let navigationInFlight: ReturnType<typeof signal<Navigation | null>>
  let hapticsSpy: SpyObj<HapticsService>
  let routeMock: unknown
  let animationServiceSpy: SpyObj<BibleReaderAnimationService>
  let analyticsServiceSpy: SpyObj<AnalyticsService>
  let networkServiceSpy: SpyObj<NetworkService>
  let snackBarSpy: SpyObj<MatSnackBar>
  let seoServiceSpy: SpyObj<SeoService>

  const mockBooks = [
    { id: "gen", name: "Genesis", urlAbrv: "1-genesis", chapterCount: 50 },
    { id: "about", name: "About", urlAbrv: "about", chapterCount: 1 },
  ]
  const mockChapter = { bookId: "gen", number: 1, verses: [] }

  beforeEach(async () => {
    autoScrollServiceSpy = createSpyObj("AutoScrollService", [
      "setAutoScrollLinesPerSecond",
      "stop",
    ])
    apiServiceSpy = createSpyObj("BibleApiService", ["getChapter"])
    bookServiceSpy = createSpyObj("BookService", [
      "findBook",
      "findUrlBook",
      "findBookById",
      "getBooks",
      "getUrlAbrv",
      "getChapterUrlSegment",
      "parseChapterUrlSegment",
      "loadGroupIntroBody",
      "retryBooks",
      "getAboutBook",
    ])
    // The real BibleReferenceService reads it, for NativeFootnotesService.
    bookServiceSpy.getBooks.mockReturnValue(mockBooks as unknown as Book[])
    bookServiceSpy.books$ = new BehaviorSubject(
      mockBooks,
    ) as unknown as BehaviorSubject<Book[]>
    bookServiceSpy.booksUnavailable$ = of(false)
    bookServiceSpy.retryBooks.mockResolvedValue(undefined)
    bookServiceSpy.getAboutBook.mockReturnValue(mockBooks[1] as unknown as Book)
    preferencesServiceSpy = createSpyObj("PreferencesService", [
      "getAutoScrollSpeed",
      "getViewMode",
      "getAutoScrollControlsVisible",
      "setAutoScrollControlsVisible",
      "setViewMode",
      "getLastBookId",
      "setLastBookId",
      "getLastChapterNumber",
      "setLastChapterNumber",
      "getLastVerse",
      "setLastVerse",
      // TextAlignService reads it, for the notes' alignment (NativeFootnotesService).
      "getRaggedText",
      "setRaggedText",
      // ReadingStyleService: the typeface and spacing.
      "getReadingFont",
      "setReadingFont",
      "getTextSpacing",
      "setTextSpacing",
      // VerseSelectionService's once-only hint: seen, so it stays out of the way.
      "getVerseHintSeen",
      "setVerseHintSeen",
      // StudyModeService: off, as it is for anyone who never asked for it.
      "getStudyMode",
      "setStudyMode",
      "getStudyShortcuts",
    ])
    preferencesServiceSpy.getVerseHintSeen.mockReturnValue(true)
    preferencesServiceSpy.getReadingFont.mockReturnValue("literata")
    preferencesServiceSpy.getTextSpacing.mockReturnValue("normal")
    preferencesServiceSpy.getStudyMode.mockReturnValue(false)
    preferencesServiceSpy.getStudyShortcuts.mockReturnValue(true)

    routerEvents = new Subject<Event>()
    routerSpy = createSpyObj("Router", ["navigate"])
    // Where the reader is, as +365 asks before turning it to a reading: as
    // from the plan's page, it turns the reader to the day's readings.
    Object.assign(routerSpy, { url: "/mais365", events: routerEvents })
    routerSpy.navigate.mockResolvedValue(true)
    Object.assign(routerSpy, { events: routerEvents, navigated: true })
    navigationInFlight = signal<Navigation | null>(null)
    ;(
      routerSpy as unknown as {
        currentNavigation: unknown
        routerState: unknown
      }
    ).currentNavigation = navigationInFlight.asReadonly()
    Object.assign(routerSpy, {
      lastSuccessfulNavigation: signal<Navigation | null>(null),
    })
    ;(
      routerSpy as unknown as {
        routerState: unknown
      }
    ).routerState = {
      snapshot: {
        root: {
          firstChild: {
            params: { book: "gen", chapter: "1" },
            queryParams: {},
          },
        },
      },
    }

    routeMock = {
      paramMap: new BehaviorSubject(
        new Map([
          ["book", "gen"],
          ["chapter", "1"],
        ]),
      ),
      queryParamMap: new BehaviorSubject(new Map()),
      snapshot: { data: {} },
    }

    animationServiceSpy = createSpyObj("BibleReaderAnimationService", [
      "scrollToTop",
      "triggerSlideAnimation",
      "triggerSlideOutAnimation",
      "scrollToVerseElement",
      "cancelPendingRealign",
    ])
    animationServiceSpy.triggerSlideOutAnimation.mockResolvedValue(undefined)

    analyticsServiceSpy = createSpyObj("AnalyticsService", ["track"])
    analyticsServiceSpy.track.mockResolvedValue(undefined)
    networkServiceSpy = createSpyObj("NetworkService", [
      "ngOnDestroy",
    ]) as SpyObj<NetworkService>
    ;(
      networkServiceSpy as unknown as {
        isOffline: boolean
      }
    ).isOffline = false
    snackBarSpy = createSpyObj("MatSnackBar", ["open"])
    seoServiceSpy = createSpyObj("SeoService", ["updateForChapter"])

    // Default returns
    preferencesServiceSpy.getAutoScrollSpeed.mockReturnValue(50)
    preferencesServiceSpy.getViewMode.mockReturnValue("scrolling")
    preferencesServiceSpy.getAutoScrollControlsVisible.mockReturnValue(false)
    bookServiceSpy.findBook.mockReturnValue(mockBooks[0] as unknown as Book)
    // The specs set findBook; links resolve through it here.
    bookServiceSpy.findUrlBook.mockImplementation((segment: string) =>
      bookServiceSpy.findBook(segment),
    )
    bookServiceSpy.getUrlAbrv.mockReturnValue("1-genesis")
    bookServiceSpy.getChapterUrlSegment.mockImplementation((chapter: number) =>
      chapter === 0 ? "intro" : chapter.toString(),
    )
    bookServiceSpy.parseChapterUrlSegment.mockImplementation(
      (segment: string | null | undefined, fallback = 1) => {
        if (segment == null || segment === "") return fallback
        if (segment === "intro") return 0
        const parsed = Number.parseInt(segment, 10)
        return Number.isFinite(parsed) ? parsed : fallback
      },
    )
    apiServiceSpy.getChapter.mockReturnValue(
      of(mockChapter as unknown as Chapter),
    )

    await setUpTestBed()

    fixture = TestBed.createComponent(BibleReaderComponent)
    component = fixture.componentInstance
    // The footnotes sheet is what the linked notes are looked at through here.
    vi.spyOn(TestBed.inject(NotesService), "openForFootnotes").mockReturnValue(
      false,
    )
  })

  function setUpTestBed(options?: {
    platformId?: string
    imports?: unknown[]
    deferBlockBehavior?: DeferBlockBehavior
  }): Promise<void> {
    hapticsSpy = createSpyObj("HapticsService", ["light", "success"])
    return TestBed.configureTestingModule({
      deferBlockBehavior: options?.deferBlockBehavior,
      imports: [BibleReaderComponent, BrowserAnimationsModule],
      providers: [
        { provide: AutoScrollService, useValue: autoScrollServiceSpy },
        { provide: BibleApiService, useValue: apiServiceSpy },
        { provide: BookService, useValue: bookServiceSpy },
        { provide: PreferencesService, useValue: preferencesServiceSpy },
        { provide: Router, useValue: routerSpy },
        { provide: ActivatedRoute, useValue: routeMock },
        { provide: BibleReaderAnimationService, useValue: animationServiceSpy },
        { provide: AnalyticsService, useValue: analyticsServiceSpy },
        { provide: NetworkService, useValue: networkServiceSpy },
        { provide: MatSnackBar, useValue: snackBarSpy },
        { provide: SeoService, useValue: seoServiceSpy },
        { provide: HapticsService, useValue: hapticsSpy },
        ...(options?.platformId
          ? [{ provide: PLATFORM_ID, useValue: options.platformId }]
          : []),
      ],
    })
      .overrideComponent(BibleReaderComponent, {
        set: {
          schemas: [NO_ERRORS_SCHEMA],
          // Override standalone imports to avoid child dependency issues
          imports: [NgTemplateOutlet, ...(options?.imports ?? [])] as never[],
        },
      })
      .compileComponents()
  }

  it("should create", () => {
    expect(component).toBeTruthy()
  })

  // The header is not printed: this is all that says which chapter it is.
  it("titles a printed chapter, and the home page without a number", async () => {
    const title = () =>
      fixture.nativeElement.querySelector(".print-title")?.textContent
    fixture.detectChanges()
    // Or the first load would put its own book over the one set here.
    await vi.waitFor(() => expect(component.chapter).toBeDefined())
    const redraw = () => {
      fixture.debugElement.injector.get(ChangeDetectorRef).markForCheck()
      fixture.detectChanges()
    }
    redraw()
    expect(title()).toBe("Genesis 1")

    // The next book is asked for; the text on screen is still Genesis.
    component.book = { id: "exo", name: "Êxodo", chapterCount: 40 } as Book
    redraw()
    expect(title()).toBe("Genesis 1")

    component["shown"] = {
      book: { id: "about", name: "Sobre", chapterCount: 1 } as Book,
      chapter: 1,
    }
    redraw()
    expect(title()).toBe("Sobre")
  })

  it("keeps the printed title of the chapter on screen while the next loads", async () => {
    const title = () =>
      fixture.nativeElement.querySelector(".print-title")?.textContent
    const redraw = () => {
      fixture.debugElement.injector.get(ChangeDetectorRef).markForCheck()
      fixture.detectChanges()
    }
    fixture.detectChanges()
    await vi.waitFor(() => expect(component.chapter).toBeDefined())
    const next = new Subject<Chapter>()
    apiServiceSpy.getChapter.mockReturnValue(next)

    component.chapterNumber = 2
    component["getChapter"](2)
    redraw()
    expect(title()).toBe("Genesis 1")

    next.next({ ...mockChapter, number: 2 } as unknown as Chapter)
    await vi.waitFor(() => {
      redraw()
      expect(title()).toBe("Genesis 2")
    })
  })

  it("names the book drawer's dismiss button", () => {
    fixture.detectChanges()

    expect(
      fixture.nativeElement
        .querySelector("button.dismiss-button")
        ?.getAttribute("aria-label"),
    ).toBe("Fechar")
  })

  // The icon had a card-coloured square of its own inside the button's grey
  // focus circle.
  it("paints no background behind the dismiss button's icon", () => {
    fixture.detectChanges()
    const icon = fixture.nativeElement.querySelector(
      "button.dismiss-button mat-icon",
    ) as HTMLElement
    // MatIcon's own class: its module is left out of this test bed.
    icon.classList.add("mat-icon")

    expect(getComputedStyle(icon).backgroundColor).toBe("rgba(0, 0, 0, 0)")
  })

  describe("ngOnInit", () => {
    it("should initialize default state from services", () => {
      fixture.detectChanges() // triggers ngOnInit
      expect(
        autoScrollServiceSpy.setAutoScrollLinesPerSecond,
      ).toHaveBeenCalledWith(50)
      expect(component.viewMode).toBe("scrolling")
      expect(component.showAutoScrollControls).toBe(false)
      expect(component.books).toEqual(mockBooks as unknown as Book[])
    })

    it("should set book and navigate to stored params when URL has no clear intent initially", () => {
      fixture.detectChanges()
      expect(bookServiceSpy.findBook).toHaveBeenCalledWith("gen")
      // As the guard does: "/joao/3" is João, "/joao/intro" his letters'.
      expect(bookServiceSpy.findUrlBook).toHaveBeenCalledWith("gen", 1)
      expect(apiServiceSpy.getChapter).toHaveBeenCalledWith("gen", 1)
      expect(routerSpy.navigate).toHaveBeenCalled()
    })

    // Playtest (iPhone Duo): back from Pesquisar or +365 the chapter was at
    // verse 1 while the audio was at v.14-19. The reader is destroyed on leaving.
    it("returns to the verse it was left at when Back comes to the chapter", () => {
      const params = (
        routerSpy as unknown as {
          routerState: {
            snapshot: { root: { firstChild: { params: object } } }
          }
        }
      ).routerState.snapshot.root.firstChild
      params.params = { book: "gen", chapter: "1" }
      const reader = (trigger: Navigation["trigger"]) => {
        navigationInFlight.set({ trigger, extras: {} } as Navigation)
        fixture = TestBed.createComponent(BibleReaderComponent)
        navigationInFlight.set(null)
        const getChapter = vi.spyOn(
          fixture.componentInstance as unknown as {
            getChapter: (...args: unknown[]) => void
          },
          "getChapter",
        )
        fixture.detectChanges()
        return getChapter
      }
      const leave = (verse: string) => {
        const open = fixture.componentInstance
        open.chapter = { bookId: "gen", number: 1, verses: [] } as Chapter
        const reading = vi.spyOn(
          open as unknown as { verseBeingRead: () => HTMLElement | undefined },
          "verseBeingRead",
        )
        reading.mockReturnValue(
          Object.assign(document.createElement("span"), { id: verse }),
        )
        // As the router does: the verse is read as the navigation starts, for
        // the reader's DOM is gone by ngOnDestroy (real app: verse 1 on Back).
        routerEvents.next(new NavigationStart(1, "/search"))
        reading.mockReturnValue(undefined)
        fixture.destroy()
      }

      reader("imperative")
      leave("14")
      expect(reader("popstate")).toHaveBeenCalledWith(
        1,
        parseVerseRef("14"),
        undefined,
        false,
      )
      // Once, and only by Back: a chapter opened by a link starts at the top.
      leave("14")
      expect(reader("imperative")).toHaveBeenCalledWith(
        1,
        undefined,
        undefined,
        true,
      )
      expect(reader("popstate")).toHaveBeenCalledWith(
        1,
        undefined,
        undefined,
        true,
      )
      // Review: a verse remembered on a chapter step, then left at the title
      // (no verse): Back comes to the chapter as it opens, not that verse.
      reader("imperative")
      const open = fixture.componentInstance
      open.chapter = { bookId: "gen", number: 1, verses: [] } as Chapter
      const reading = vi.spyOn(
        open as unknown as { verseBeingRead: () => HTMLElement | undefined },
        "verseBeingRead",
      )
      reading.mockReturnValue(
        Object.assign(document.createElement("span"), { id: "20" }),
      )
      routerEvents.next(new NavigationStart(1, "/gen/2"))
      reading.mockReturnValue(undefined)
      routerEvents.next(new NavigationStart(2, "/search"))
      fixture.destroy()
      expect(reader("popstate")).toHaveBeenCalledWith(
        1,
        undefined,
        undefined,
        true,
      )
    })

    // Review: kept by its storage key, Back read it as a printed number.
    it("returns to a verse by its printed number, not its storage key", () => {
      const params = (
        routerSpy as unknown as {
          routerState: {
            snapshot: { root: { firstChild: { params: object } } }
          }
        }
      ).routerState.snapshot.root.firstChild
      params.params = { book: "gen", chapter: "1" }
      fixture = TestBed.createComponent(BibleReaderComponent)
      fixture.detectChanges()
      const open = fixture.componentInstance
      // As in Zechariah 3: "8-9" is key 8, "10" is key 9.
      open.chapter = {
        bookId: "gen",
        number: 1,
        verses: [
          { number: 8, numberLabel: "8-9", bookId: "gen", chapterNumber: 1 },
          { number: 9, numberLabel: "10", bookId: "gen", chapterNumber: 1 },
        ],
      } as unknown as Chapter
      vi.spyOn(
        open as unknown as { verseBeingRead: () => HTMLElement | undefined },
        "verseBeingRead",
      ).mockReturnValue(
        Object.assign(document.createElement("span"), { id: "9" }),
      )
      routerEvents.next(new NavigationStart(1, "/search"))
      fixture.destroy()

      navigationInFlight.set({ trigger: "popstate", extras: {} } as Navigation)
      fixture = TestBed.createComponent(BibleReaderComponent)
      navigationInFlight.set(null)
      const getChapter = vi.spyOn(
        fixture.componentInstance as unknown as {
          getChapter: (...args: unknown[]) => void
        },
        "getChapter",
      )
      fixture.detectChanges()
      expect(getChapter).toHaveBeenCalledWith(
        1,
        parseVerseRef("10"),
        undefined,
        false,
      )
    })

    // Pixel: "jo 10,11" opened /jo/10?verseStart=11; read on to v18, +365,
    // Back: the address still named v11 and the reader jumped (and marked) it.
    it("Back to a verse link's chapter returns to where it was left, not the link's verse", () => {
      const first = (
        routerSpy as unknown as {
          routerState: {
            snapshot: {
              root: { firstChild: { params: object; queryParams: object } }
            }
          }
        }
      ).routerState.snapshot.root.firstChild
      first.params = { book: "gen", chapter: "1" }
      first.queryParams = { verseStart: "11" }
      navigationInFlight.set({
        trigger: "imperative",
        extras: {},
      } as unknown as Navigation)
      fixture = TestBed.createComponent(BibleReaderComponent)
      navigationInFlight.set(null)
      fixture.detectChanges()
      const open = fixture.componentInstance
      open.chapter = { bookId: "gen", number: 1, verses: [] } as Chapter
      vi.spyOn(
        open as unknown as { verseBeingRead: () => HTMLElement | undefined },
        "verseBeingRead",
      ).mockReturnValue(
        Object.assign(document.createElement("span"), { id: "18" }),
      )
      routerEvents.next(new NavigationStart(1, "/mais365"))
      fixture.destroy()

      // Back's address still names the verse the reader left, by the route's abbreviation
      // ("gn"), not the book's id ("gen"): the mark must match through the resolved book.
      ;(
        routeMock as { paramMap: BehaviorSubject<Map<string, string>> }
      ).paramMap.next(
        new Map([
          ["book", "gn"],
          ["chapter", "1"],
        ]),
      )
      const query = (
        routeMock as { queryParamMap: BehaviorSubject<Map<string, string>> }
      ).queryParamMap
      query.next(new Map([["verseStart", "11"]]))
      navigationInFlight.set({
        trigger: "popstate",
        extras: {},
      } as unknown as Navigation)
      fixture = TestBed.createComponent(BibleReaderComponent)
      navigationInFlight.set(null)
      const getChapter = vi.spyOn(
        fixture.componentInstance as unknown as {
          getChapter: (...args: unknown[]) => void
        },
        "getChapter",
      )
      const scrollToVerse = vi.spyOn(
        fixture.componentInstance as unknown as {
          scrollToVerse: (...args: unknown[]) => void
        },
        "scrollToVerse",
      )
      fixture.detectChanges()
      expect(getChapter).toHaveBeenCalledWith(
        1,
        parseVerseRef("18"),
        undefined,
        false,
      )
      expect(routerSpy.navigate).toHaveBeenCalledWith(
        ["1-genesis", "1"],
        expect.objectContaining({
          queryParams: { verseStart: null, verseEnd: null },
        }),
      )
      // The address's own emission (still ?verseStart=11) isn't a link again.
      expect(
        scrollToVerse.mock.calls.map((call) => call[0]),
      ).not.toContainEqual(parseVerseRef("11"))

      // Review: the mark covers one emission only. Its address's own emission (still ?verseStart=11)
      // is not a link; a later link to the same verse number is.
      scrollToVerse.mockClear()
      query.next(new Map([["verseStart", "11"]]))
      expect(scrollToVerse.mock.calls[0]?.[0]).toEqual(parseVerseRef("11"))
      first.queryParams = {}
    })

    it("watches the words selected in its text until it goes", () => {
      const watch = vi.spyOn(TestBed.inject(TextSelectionService), "watch")
      fixture.detectChanges()

      expect(watch).toHaveBeenCalledTimes(1)
      const [text, until] = watch.mock.lastCall ?? []
      const block = fixture.nativeElement.querySelector(".bookBlock")
      expect(block).not.toBeNull()
      expect(text?.()).toBe(block)

      const gone = vi.fn()
      until?.onDestroy(gone)
      fixture.destroy()
      expect(gone).toHaveBeenCalledTimes(1)
    })

    // A cold app link: the reader mounts at "/" while the link's navigation
    // waits in chapterExists for the book list, so it arrives in flight.
    it("should wait for a navigation in flight, then read the route it settled on", async () => {
      // At "/" with Genesis 2 saved.
      const snapshot = (
        routerSpy as unknown as {
          routerState: {
            snapshot: { root: { firstChild: { params: object } } }
          }
        }
      ).routerState.snapshot.root.firstChild
      snapshot.params = {}
      const paramMap = (
        routeMock as { paramMap: BehaviorSubject<Map<string, string>> }
      ).paramMap
      paramMap.next(new Map())
      preferencesServiceSpy.getLastBookId.mockReturnValue("gen")
      preferencesServiceSpy.getLastChapterNumber.mockReturnValue(2)
      navigationInFlight.set({ extras: {} } as Navigation)
      fixture.detectChanges()

      expect(routerSpy.navigate).not.toHaveBeenCalled()
      expect(apiServiceSpy.getChapter).not.toHaveBeenCalled()
      expect(preferencesServiceSpy.setLastBookId).not.toHaveBeenCalled()

      // Settled on this same reader (reused) at Genesis 3, not the saved 2.
      snapshot.params = { book: "gen", chapter: "3" }
      paramMap.next(
        new Map([
          ["book", "gen"],
          ["chapter", "3"],
        ]),
      )
      navigationInFlight.set(null)
      await fixture.whenStable()

      expect(apiServiceSpy.getChapter).toHaveBeenCalledWith("gen", 3)
      expect(routerSpy.navigate).toHaveBeenCalledWith(
        ["1-genesis", "3"],
        expect.objectContaining({ replaceUrl: true }),
      )
    })

    // A router.navigate during prerendering (e.g. "/" → "/sobre/1") makes
    // Angular emit a "Redirecting" stub instead of the page's real content,
    // which would leave the home page with nothing for crawlers to index.
    it("should not navigate while server-rendering, but still load the chapter", async () => {
      TestBed.resetTestingModule()
      await setUpTestBed({ platformId: "server" })
      const serverFixture = TestBed.createComponent(BibleReaderComponent)
      serverFixture.detectChanges()

      expect(routerSpy.navigate).not.toHaveBeenCalled()
      expect(apiServiceSpy.getChapter).toHaveBeenCalledWith("gen", 1)
    })

    it("should not navigate while server-rendering when the chapter fails to load", async () => {
      TestBed.resetTestingModule()
      await setUpTestBed({ platformId: "server" })
      vi.spyOn(console, "error").mockReturnValue(undefined)
      apiServiceSpy.getChapter.mockReturnValue(
        throwError(() => new Error("API unavailable")),
      )
      TestBed.createComponent(BibleReaderComponent).detectChanges()

      expect(routerSpy.navigate).not.toHaveBeenCalled()
    })

    // resetContainerForRepaint hides the container for the swap animation and
    // only the browser-only animation service puts it back, so hiding it while
    // server-rendering bakes opacity: 0 into the prerendered HTML with nothing
    // left to undo it — every crawler would see the chapter as hidden text.
    it("should not hide the chapter container while server-rendering", async () => {
      TestBed.resetTestingModule()
      await setUpTestBed({ platformId: "server" })
      const serverFixture = TestBed.createComponent(BibleReaderComponent)
      serverFixture.detectChanges()

      const container = serverFixture.componentInstance.bookContainer
        ?.nativeElement as HTMLElement
      expect(container).toBeTruthy()
      expect(container.style.opacity).not.toBe("0")
    })

    describe("a link to a verse's notes", () => {
      const verse = (number: number, notes: string[] = []) =>
        ({
          bookId: "gen",
          chapterNumber: 1,
          number,
          verseLabel: `${number}`,
          text: [
            { type: "text", text: "Texto" },
            ...notes.map((text) => ({
              type: "footnote",
              text,
              reference: `${number}.`,
            })),
          ],
        }) as Verse
      const chapter = {
        bookId: "gen",
        number: 1,
        verses: [
          verse(1),
          verse(2, ["Nota do 2"]),
          verse(3),
          verse(4, ["Nota"]),
        ],
      } as Chapter

      function follow(notes: string) {
        fixture.detectChanges()
        component.chapter = chapter
        const sheet = vi
          .spyOn(TestBed.inject(MatBottomSheet), "open")
          .mockReturnValue({
            afterDismissed: () => of(undefined),
            dismiss: () => {},
          } as never)
        const replaceState = vi.spyOn(TestBed.inject(Location), "replaceState")
        vi.spyOn(TestBed.inject(Location), "path").mockReturnValue(
          `/gn/1?verseStart=2&notes=${notes}`,
        )
        ;(
          routeMock as unknown as {
            queryParamMap: BehaviorSubject<Map<string, string>>
          }
        ).queryParamMap.next(new Map([["notes", notes]]))
        return { sheet, replaceState }
      }

      /** What a chapter's arrival does, once it has rendered. */
      const openPending = () =>
        (component as unknown as { openLinkedNotes(): void }).openLinkedNotes()

      it("opens them only once the splash has gone", () => {
        let gone = () => {}
        const splash = TestBed.inject(SplashService)
        const showing = vi.spyOn(splash, "showing", "get").mockReturnValue(true)
        vi.spyOn(splash, "whenGone").mockImplementation((action) => {
          gone = action
        })
        const { sheet } = follow("2")
        openPending()
        expect(sheet).not.toHaveBeenCalled()

        showing.mockReturnValue(false)
        gone()
        expect(sheet).toHaveBeenCalledTimes(1)
      })

      it("doesn't open them over the page the reader left for under the splash", () => {
        let gone = () => {}
        const splash = TestBed.inject(SplashService)
        const showing = vi.spyOn(splash, "showing", "get").mockReturnValue(true)
        vi.spyOn(splash, "whenGone").mockImplementation((action) => {
          gone = action
        })
        const { sheet } = follow("2")
        openPending()
        fixture.destroy()

        showing.mockReturnValue(false)
        gone()
        expect(sheet).not.toHaveBeenCalled()
      })

      it("opens that verse's notes", () => {
        const { sheet } = follow("2")

        expect(sheet).toHaveBeenCalledTimes(1)
        const data = sheet.mock.lastCall?.[1]?.data as {
          verse: Verse
          footnotes: { text: string }[]
        }
        expect(data.verse.number).toBe(2)
        expect(data.footnotes.map((note) => note.text)).toEqual(["Nota do 2"])
      })

      // The sheet was an unnamed dialog, and not marked modal.
      it("names the notes sheet after the verse, as a modal dialog", () => {
        const { sheet } = follow("2")

        expect(sheet.mock.lastCall?.[1]).toEqual(
          expect.objectContaining({
            ariaLabel: expect.stringMatching(/^Notas de .* 1,2$/),
            ariaModal: true,
          }),
        )
      })

      it("takes the first verse with notes in a range", () => {
        const { sheet } = follow("3-4")

        const data = sheet.mock.lastCall?.[1]?.data as { verse: Verse }
        expect(data.verse.number).toBe(4)
      })

      it("opens nothing for a verse without notes", () => {
        const { sheet } = follow("1")

        expect(sheet).not.toHaveBeenCalled()
      })

      it("ignores a parameter that makes no sense", () => {
        const { sheet } = follow("x")

        expect(sheet).not.toHaveBeenCalled()
      })

      it("takes it off the address, keeping the rest, so it opens once", () => {
        const { sheet, replaceState } = follow("2")

        expect(replaceState.mock.lastCall?.[0]).toBe("/gn/1?verseStart=2")
        ;(
          routeMock as unknown as {
            queryParamMap: BehaviorSubject<Map<string, string>>
          }
        ).queryParamMap.next(new Map())
        expect(sheet).toHaveBeenCalledTimes(1)
      })

      it("closes them when the reader is left, as by the toast's way back", () => {
        const dismiss = vi.fn()
        vi.spyOn(TestBed.inject(MatBottomSheet), "open").mockReturnValue({
          afterDismissed: () => of(undefined),
          dismiss,
        } as never)
        fixture.detectChanges()
        component.chapter = chapter
        ;(
          routeMock as unknown as {
            queryParamMap: BehaviorSubject<Map<string, string>>
          }
        ).queryParamMap.next(new Map([["notes", "2"]]))
        expect(dismiss).not.toHaveBeenCalled()

        fixture.destroy()

        expect(dismiss).toHaveBeenCalled()
      })

      // The shared note sheet is what opens for the marker now.
      it("closes the shared sheet when the reader is left", () => {
        const dismiss = vi.fn()
        vi.spyOn(
          TestBed.inject(NotesService),
          "openForFootnotes",
        ).mockReturnValue({ dismiss })
        fixture.detectChanges()
        component.chapter = chapter
        ;(
          routeMock as unknown as {
            queryParamMap: BehaviorSubject<Map<string, string>>
          }
        ).queryParamMap.next(new Map([["notes", "2"]]))
        expect(dismiss).not.toHaveBeenCalled()

        fixture.destroy()

        expect(dismiss).toHaveBeenCalled()
      })

      it("opens them natively in the native apps", () => {
        const native = TestBed.inject(NativeFootnotesService)
        vi.spyOn(native, "enabled", "get").mockReturnValue(true)
        const open = vi.spyOn(native, "open").mockImplementation(() => {})

        const { sheet } = follow("2")

        expect(sheet).not.toHaveBeenCalled()
        expect(open).toHaveBeenCalledTimes(1)
        const [footnotes, opened] = open.mock.lastCall ?? []
        expect(opened?.number).toBe(2)
        expect(footnotes?.map((note) => note.text)).toEqual(["Nota do 2"])
      })

      it("forgets them when their chapter fails to load", () => {
        vi.spyOn(console, "error").mockImplementation(() => {})
        const sheet = vi
          .spyOn(TestBed.inject(MatBottomSheet), "open")
          .mockReturnValue({
            afterDismissed: () => of(undefined),
            dismiss: () => {},
          } as never)
        const queryParamMap = (
          routeMock as unknown as {
            queryParamMap: BehaviorSubject<Map<string, string>>
          }
        ).queryParamMap
        fixture.detectChanges()
        component.chapter = { bookId: "gen", number: 9 } as Chapter
        queryParamMap.next(new Map([["notes", "2"]]))

        ;(
          component as unknown as {
            handleChapterLoadFailure(error: unknown): void
          }
        ).handleChapterLoadFailure(new Error("offline"))
        component.chapter = chapter
        openPending()

        expect(sheet).not.toHaveBeenCalled()
      })

      it("forgets them when the reader moves on without them", () => {
        const sheet = vi
          .spyOn(TestBed.inject(MatBottomSheet), "open")
          .mockReturnValue({
            afterDismissed: () => of(undefined),
            dismiss: () => {},
          } as never)
        const queryParamMap = (
          routeMock as unknown as {
            queryParamMap: BehaviorSubject<Map<string, string>>
          }
        ).queryParamMap
        fixture.detectChanges()
        component.chapter = { bookId: "gen", number: 9 } as Chapter
        queryParamMap.next(new Map([["notes", "2"]]))
        queryParamMap.next(new Map())

        component.chapter = chapter
        openPending()

        expect(sheet).not.toHaveBeenCalled()
      })

      it("waits for the chapter to arrive", () => {
        const sheet = vi
          .spyOn(TestBed.inject(MatBottomSheet), "open")
          .mockReturnValue({
            afterDismissed: () => of(undefined),
            dismiss: () => {},
          } as never)
        fixture.detectChanges()
        component.chapter = { bookId: "gen", number: 9 } as Chapter
        ;(
          routeMock as unknown as {
            queryParamMap: BehaviorSubject<Map<string, string>>
          }
        ).queryParamMap.next(new Map([["notes", "2"]]))

        expect(sheet).not.toHaveBeenCalled()
      })
    })

    describe("a link's verse in a chapter with a supplement (Ester)", () => {
      // Addition A is stored as 1-2, the chapter's own verses after it as 3-4.
      const verse = (number: number, numberLabel: string, supplement = false) =>
        ({
          bookId: "gen",
          chapterNumber: 1,
          number,
          numberLabel,
          ...(supplement ? { supplement: true } : {}),
          text: [],
        }) as unknown as Verse
      const queryTo = (query: [string, string][]) =>
        (
          routeMock as unknown as {
            queryParamMap: BehaviorSubject<Map<string, string>>
          }
        ).queryParamMap.next(new Map(query))

      beforeEach(async () => {
        apiServiceSpy.getChapter.mockReturnValue(
          of({
            ...mockChapter,
            verses: [
              verse(1, "1", true),
              verse(2, "2", true),
              verse(3, "1"),
              verse(4, "2"),
            ],
          } as unknown as Chapter),
        )
        fixture.detectChanges()
        await fixture.whenStable()
        animationServiceSpy.scrollToVerseElement.mockClear()
      })

      it("opens the chapter's own verse for its printed number", () => {
        queryTo([["verseStart", "1"]])
        expect(
          animationServiceSpy.scrollToVerseElement.mock.lastCall?.[2],
        ).toBe(3)
      })

      it("opens the addition's verse for its letter and number", () => {
        queryTo([["verseStart", "A2"]])
        expect(
          animationServiceSpy.scrollToVerseElement.mock.lastCall?.[2],
        ).toBe(2)
      })

      it("runs a range whose end is past the chapter's last verse to it", () => {
        // Printed 1-2 of the chapter, stored 3-4: an end of 9 is no verse.
        queryTo([
          ["verseStart", "2"],
          ["verseEnd", "9"],
        ])
        const call = animationServiceSpy.scrollToVerseElement.mock.lastCall
        expect([call?.[2], call?.[3]]).toEqual([4, 4])
      })

      it("marks to the chapter's end a passage into the next one", () => {
        queryTo([
          ["verseStart", "1"],
          ["verses", "1-4,6"],
        ])
        const call = animationServiceSpy.scrollToVerseElement.mock.lastCall
        expect([call?.[2], call?.[3]]).toEqual([3, 4])
      })

      it("marks the verses of a list alone, by the numbers they are stored under", () => {
        queryTo([
          ["verseStart", "1"],
          ["verseEnd", "9"],
          ["verses", "1.7-9"],
        ])
        const call = animationServiceSpy.scrollToVerseElement.mock.lastCall
        const named = call?.[7] as (verse: number) => boolean
        expect([1, 2, 3, 4].filter(named)).toEqual([3])
      })

      it("leaves aside a list that does not start at the link's verse", () => {
        queryTo([
          ["verseStart", "2"],
          ["verses", "1.7"],
        ])
        const call = animationServiceSpy.scrollToVerseElement.mock.lastCall
        const named = call?.[7] as ((verse: number) => boolean) | undefined
        expect([call?.[2], named?.(4) ?? true]).toEqual([4, true])
      })

      // A friend sent the passage: nothing said it went on.
      it.each([
        [{ id: 1 }, 1],
        [{ id: 4, extras: { info: "opened-link" } }, 1],
        [{ id: 4 }, 0],
        [{ id: 1, trigger: "popstate" }, 0],
        [{ id: 1, reloaded: true }, 0],
        // The link's query, still beside the chapter being left.
        [{ id: 4, extras: { info: "opened-link" }, stale: true }, 0],
      ])("says where a link goes on: %j", (navigation, times) => {
        Object.assign(component, { reloaded: "reloaded" in navigation })
        if ("stale" in navigation) {
          Object.assign(
            (routeMock as unknown as { snapshot: object }).snapshot,
            {
              paramMap: new Map([
                ["book", "gen"],
                ["chapter", "9"],
              ]),
            },
          )
        }
        const show = vi
          .spyOn(TestBed.inject(ToastService), "showContinuation")
          .mockReturnValue(undefined)
        navigationInFlight.set({ extras: {}, ...navigation } as Navigation)

        queryTo([
          ["verseStart", "1"],
          ["verses", "1-4,6"],
        ])

        expect(show).toHaveBeenCalledTimes(times)
        navigationInFlight.set(null)
      })

      it("loads the failed chapter again once the network is back", () => {
        const offline = new BehaviorSubject(true)
        Object.assign(networkServiceSpy, { isOffline$: offline })
        const retry = vi
          .spyOn(component, "retryChapter")
          .mockReturnValue(undefined)
        component.ngOnInit()
        component.chapterUnavailable = true
        expect(retry).not.toHaveBeenCalled()
        offline.next(false)

        expect(retry).toHaveBeenCalledTimes(1)
      })

      // The query can come again in one navigation, as the reader reads it.
      it("says a link goes on once for its navigation", () => {
        const show = vi
          .spyOn(TestBed.inject(ToastService), "showContinuation")
          .mockReturnValue(undefined)
        navigationInFlight.set({ id: 1, extras: {} } as Navigation)

        for (const verses of ["1-4,6", "1-4,7"]) {
          queryTo([
            ["verseStart", "1"],
            ["verses", verses],
          ])
        }

        expect(show).toHaveBeenCalledTimes(1)
        navigationInFlight.set(null)
      })

      // «/lc/15?verseStart=11&verses=11-15,20» ends in its own chapter, and
      // went on into the next.
      it.each([
        ["3-1,5", 0],
        ["3-4,6", 1],
      ])(
        "goes on from a link only into a later chapter: %s",
        (verses, times) => {
          const show = vi
            .spyOn(
              TestBed.inject(ToastService) as unknown as {
                put: () => () => void
              },
              "put",
            )
            .mockReturnValue(() => {})
          navigationInFlight.set({ id: 1, extras: {} } as Navigation)

          queryTo([
            ["verseStart", "3"],
            ["verses", verses],
          ])

          expect(show).toHaveBeenCalledTimes(times)
          navigationInFlight.set(null)
        },
      )

      // The pass must still run: it ends the fade-in of a chapter opened from
      // a link, which would stay invisible otherwise.
      it("marks no verse for one the chapter lacks, but still runs the pass", () => {
        queryTo([
          ["verseStart", "9"],
          ["verseEnd", "12"],
        ])
        const call = animationServiceSpy.scrollToVerseElement.mock.lastCall
        expect([call?.[2], call?.[3]]).toEqual([-1, undefined])
      })

      it("does not fall over a parameter given twice", () => {
        queryTo([["verseStart", ["1", "2"] as unknown as string]])
        expect(
          animationServiceSpy.scrollToVerseElement.mock.lastCall?.[2],
        ).toBe(3)
      })

      it("takes the end of a range in the start's kind", () => {
        queryTo([
          ["verseStart", "A1"],
          ["verseEnd", "2"],
        ])
        const call = animationServiceSpy.scrollToVerseElement.mock.lastCall
        expect([call?.[2], call?.[3]]).toEqual([1, 2])

        queryTo([
          ["verseStart", "1"],
          ["verseEnd", "2"],
        ])
        const chapterCall =
          animationServiceSpy.scrollToVerseElement.mock.lastCall
        expect([chapterCall?.[2], chapterCall?.[3]]).toEqual([3, 4])
      })
    })

    it("should not call getChapter if book and chapter didn't change on route update", () => {
      fixture.detectChanges() // Sets up initial sub
      apiServiceSpy.getChapter.mockClear()
      ;(
        routeMock as {
          queryParamMap: BehaviorSubject<Map<string, string>>
        }
      ).queryParamMap.next(new Map([["verseStart", "2"]]))

      expect(apiServiceSpy.getChapter).not.toHaveBeenCalled()
      expect(animationServiceSpy.scrollToVerseElement).toHaveBeenCalled()
    })
  })

  // A first launch downloads the Bible, a blank screen until then.
  describe("while the first book list loads", () => {
    const notice = (): HTMLElement | null =>
      fixture.nativeElement.querySelector(".books-loading")

    beforeEach(() => {
      bookServiceSpy.books$ = new Subject<Book[]>()
    })

    it("says the Bible is loading", () => {
      fixture.detectChanges()

      expect(notice()?.getAttribute("role")).toBe("status")
      expect(notice()?.textContent).toContain("A carregar a Bíblia…")
    })

    // A browser's tab never downloads it.
    it("speaks of no download in a browser's tab", () => {
      vi.spyOn(
        TestBed.inject(OfflineDataService),
        "isBibleDownloaded",
      ).mockReturnValue(false)
      fixture.detectChanges()

      expect(notice()?.textContent).toContain("A carregar a Bíblia…")
      expect(notice()?.textContent).not.toContain("descarregada")
    })

    it("says it is downloading only on the first launch of the installed app", () => {
      Object.defineProperty(component, "installedApp", { value: true })
      vi.spyOn(
        TestBed.inject(OfflineDataService),
        "isBibleDownloaded",
      ).mockReturnValue(false)
      fixture.detectChanges()

      expect(notice()?.textContent).toContain("cerca de 5 MB")
    })

    // A cold start read the kept copy for seconds under the download wording.
    it("just says loading once the Bible was downloaded", () => {
      vi.spyOn(
        TestBed.inject(OfflineDataService),
        "isBibleDownloaded",
      ).mockReturnValue(true)
      fixture.detectChanges()

      expect(notice()?.textContent).toContain("A carregar a Bíblia…")
      expect(notice()?.textContent).not.toContain("5 MB")
      expect(notice()?.querySelector("mat-icon")).toBeNull()
    })

    it("leaves a prerendered page's text alone", () => {
      vi.spyOn(TestBed.inject(PendingTasks), "add").mockReturnValue(() => {})
      fixture.nativeElement.insertAdjacentHTML(
        "beforeend",
        '<div class="chapterBlock"><verse>No princípio</verse></div>',
      )
      fixture.detectChanges()

      expect(notice()).toBeNull()
    })
  })

  describe("when the book list cannot be loaded", () => {
    let unavailable$: BehaviorSubject<boolean>

    beforeEach(() => {
      // Nothing cached and the load failed: books$ never emits.
      bookServiceSpy.books$ = new Subject<Book[]>()
      unavailable$ = new BehaviorSubject(true)
      bookServiceSpy.booksUnavailable$ = unavailable$
      fixture.detectChanges()
    })

    const emptyState = (): HTMLElement | null =>
      fixture.nativeElement.querySelector(".books-unavailable")

    it("shows an empty state with a retry instead of a blank page", () => {
      expect(emptyState()?.getAttribute("role")).toBe("alert")
      expect(emptyState()?.textContent).toContain("Tentar novamente")
      // Only an installed app downloads the Bible.
      expect(emptyState()?.textContent).toContain("instale a Bíblia")
      expect(emptyState()?.textContent).not.toContain("descarregada")
    })

    // Review: the installed app's own wording was never rendered.
    it("tells the installed app the Bible is downloaded once online", () => {
      // As on an iPhone's home screen (navigator.standalone).
      Object.defineProperty(window.navigator, "standalone", {
        value: true,
        configurable: true,
      })
      try {
        const app = TestBed.createComponent(BibleReaderComponent)
        app.detectChanges()
        const text =
          app.nativeElement.querySelector(".books-unavailable")?.textContent
        expect(text).toContain("é descarregada")
        expect(text).not.toContain("instale a Bíblia")
        app.destroy()
      } finally {
        delete (window.navigator as { standalone?: boolean }).standalone
      }
    })

    // A first launch offline was a bare error page: no header, no menu.
    it("keeps the header and its menu, over the About page", () => {
      expect(component.book.id).toBe("about")
      expect(fixture.nativeElement.querySelector("header")).not.toBeNull()
      expect(fixture.nativeElement.querySelector("about")).not.toBeNull()
    })

    it("keeps the passage saved to open once the books load", () => {
      expect(preferencesServiceSpy.setLastBookId).not.toHaveBeenCalled()
      expect(preferencesServiceSpy.setLastChapterNumber).not.toHaveBeenCalled()
    })

    // Opened cold on /gn/5: once the books came, Génesis 5 failing took the
    // reader back to the About page shown meanwhile, under /sobre/1.
    it("keeps the passage asked for when it fails once the books come", async () => {
      vi.spyOn(console, "error").mockReturnValue(undefined)
      ;(
        routerSpy as unknown as {
          routerState: {
            snapshot: { root: { firstChild: { params: object } } }
          }
        }
      ).routerState.snapshot.root.firstChild.params = {
        book: "gen",
        chapter: "5",
      }
      ;(
        routeMock as { paramMap: BehaviorSubject<Map<string, string>> }
      ).paramMap.next(
        new Map([
          ["book", "gen"],
          ["chapter", "5"],
        ]),
      )
      apiServiceSpy.getChapter.mockReturnValue(
        throwError(() => new Error("offline")),
      )
      routerSpy.navigate.mockClear()
      const pause = vi
        .spyOn(TestBed.inject(PodcastPlayerService), "pause")
        .mockImplementation(() => {})

      unavailable$.next(false)
      ;(bookServiceSpy.books$ as unknown as Subject<Book[]>).next(
        mockBooks as unknown as Book[],
      )
      fixture.detectChanges()
      await fixture.whenStable()

      expect(component.book.id).toBe("gen")
      expect(component.chapterNumber).toBe(5)
      expect(
        fixture.nativeElement.querySelector(".chapter-unavailable")
          ?.textContent,
      ).toContain("Não foi possível carregar o capítulo")
      // Blind test: a chapter's audio played on behind it, nothing to pause it.
      expect(pause).toHaveBeenCalled()
      expect(routerSpy.navigate).not.toHaveBeenCalledWith(
        expect.arrayContaining(["/"]),
        { replaceUrl: true },
      )
      expect(snackBarSpy.open).not.toHaveBeenCalled()
    })

    // Offline first launch, then a retry that works: the About page opened
    // then is a page like any other, saved and gone back to on a failure.
    it("treats the About page opened once the books come as any page", async () => {
      vi.spyOn(console, "error").mockReturnValue(undefined)
      ;(
        routerSpy as unknown as {
          routerState: {
            snapshot: { root: { firstChild: { params: object } } }
          }
        }
      ).routerState.snapshot.root.firstChild.params = {}
      bookServiceSpy.findBook.mockImplementation(
        (id: string) =>
          (id === "about" ? mockBooks[1] : mockBooks[0]) as unknown as Book,
      )
      const paramMap = (
        routeMock as { paramMap: BehaviorSubject<Map<string, string>> }
      ).paramMap
      paramMap.next(
        new Map([
          ["book", "about"],
          ["chapter", "1"],
        ]),
      )

      // As BookService does: the flag drops before the list goes out.
      unavailable$.next(false)
      ;(bookServiceSpy.books$ as unknown as Subject<Book[]>).next(
        mockBooks as unknown as Book[],
      )
      fixture.detectChanges()
      await fixture.whenStable()
      expect(preferencesServiceSpy.setLastBookId).toHaveBeenCalledWith("about")

      // The spec's reader has no real drawer (see the other route changes).
      component.bookDrawer = createSpyObj("MatDrawer", ["close"]) as never
      apiServiceSpy.getChapter.mockReturnValue(
        throwError(() => new Error("offline")),
      )
      paramMap.next(
        new Map([
          ["book", "gen"],
          ["chapter", "1"],
        ]),
      )
      fixture.detectChanges()
      await fixture.whenStable()

      expect(component.book.id).toBe("about")
      expect(
        fixture.nativeElement.querySelector(".chapter-unavailable"),
      ).toBeNull()
      expect(snackBarSpy.open).toHaveBeenCalled()
    })

    // The About page's text and its arrows (to /sobre/2) stayed under
    // Génesis 5 while that chapter loaded.
    it("leaves nothing of the About page under the passage still loading", async () => {
      ;(
        routerSpy as unknown as {
          routerState: {
            snapshot: { root: { firstChild: { params: object } } }
          }
        }
      ).routerState.snapshot.root.firstChild.params = {
        book: "gen",
        chapter: "5",
      }
      ;(
        routeMock as { paramMap: BehaviorSubject<Map<string, string>> }
      ).paramMap.next(
        new Map([
          ["book", "gen"],
          ["chapter", "5"],
        ]),
      )
      expect(component.chapter).toBeDefined()
      apiServiceSpy.getChapter.mockReturnValue(new Subject<Chapter>())

      unavailable$.next(false)
      ;(bookServiceSpy.books$ as unknown as Subject<Book[]>).next(
        mockBooks as unknown as Book[],
      )
      fixture.detectChanges()

      expect(component.book.id).toBe("gen")
      expect(component.chapter).toBeUndefined()
      expect(component.canGoNext).toBe(false)
      expect(fixture.nativeElement.querySelector("about")).toBeNull()
    })

    it("has no book list to open yet", () => {
      expect(() => component.openBookDrawer({ open: true })).not.toThrow()
      expect(() => component.openChapterDrawer({ open: true })).not.toThrow()
    })

    it("retries loading the books from the empty state", async () => {
      vi.useFakeTimers()
      emptyState()?.querySelector("button")?.click()
      await vi.advanceTimersByTimeAsync(RETRY_FEEDBACK_MS)

      expect(bookServiceSpy.retryBooks).toHaveBeenCalled()
      expect(component.retryingBooks).toBe(false)
    })

    // Offline, the retry failed at once: the button never seemed to work.
    it("shows the retry under way for a moment, though it fails at once", async () => {
      vi.useFakeTimers()
      const button = () =>
        emptyState()?.querySelector("button") as HTMLButtonElement
      button().click()
      await vi.advanceTimersByTimeAsync(0)
      fixture.detectChanges()

      expect(button().textContent).toContain("A tentar…")
      expect(button().disabled).toBe(true)

      await vi.advanceTimersByTimeAsync(RETRY_FEEDBACK_MS)
      fixture.detectChanges()
      expect(button().textContent).toContain("Tentar novamente")
    })

    it("hides the empty state once the books are available again", () => {
      unavailable$.next(false)
      fixture.detectChanges()

      expect(emptyState()).toBeNull()
    })
  })

  // Opened cold (João 4 from a link), there is no chapter to stay on: the
  // toast faded over a blank page under «João 4», with no way to retry.
  describe("when the first chapter opened fails to load", () => {
    const failure = () =>
      fixture.nativeElement.querySelector(
        ".chapter-unavailable",
      ) as HTMLElement | null

    beforeEach(() => {
      vi.spyOn(console, "error").mockReturnValue(undefined)
      ;(
        routerSpy as unknown as {
          routerState: {
            snapshot: { root: { firstChild: { queryParams: object } } }
          }
        }
      ).routerState.snapshot.root.firstChild.queryParams = { verseStart: "3" }
      apiServiceSpy.getChapter.mockReturnValue(
        throwError(() => new Error("Internal Server Error")),
      )
    })

    it("says so in the page, not in a passing toast", async () => {
      fixture.detectChanges()
      await fixture.whenStable()

      expect(failure()?.getAttribute("role")).toBe("alert")
      expect(failure()?.textContent).toContain(
        "Não foi possível carregar o capítulo",
      )
      expect(snackBarSpy.open).not.toHaveBeenCalled()
    })

    // Offline, from the app shell, the tab kept «Bíblia Sagrada Online — …».
    it("names the chapter asked for in the tab", async () => {
      fixture.detectChanges()
      await fixture.whenStable()

      expect(seoServiceSpy.updateForChapter).toHaveBeenCalledWith(
        expect.objectContaining({ id: "gen" }),
        1,
      )
    })

    it("loads the chapter again, at the verse asked for, on «Tentar novamente»", async () => {
      fixture.detectChanges()
      await fixture.whenStable()
      apiServiceSpy.getChapter.mockReturnValue(
        of(mockChapter as unknown as Chapter),
      )
      animationServiceSpy.scrollToVerseElement.mockClear()

      const retry = failure()?.querySelector("button") as HTMLButtonElement
      expect(retry.textContent).toContain("Tentar novamente")
      retry.click()
      await fixture.whenStable()

      expect(apiServiceSpy.getChapter).toHaveBeenCalledTimes(2)
      expect(apiServiceSpy.getChapter).toHaveBeenLastCalledWith("gen", 1)
      expect(animationServiceSpy.scrollToVerseElement.mock.lastCall?.[2]).toBe(
        3,
      )
      expect(failure()).toBeNull()
    })

    // Back online while the failed retry still showed «A tentar…».
    it("retries again when the network returns during a retry's feedback", async () => {
      const offline = new BehaviorSubject(true)
      Object.assign(networkServiceSpy, { isOffline$: offline })
      fixture.detectChanges()
      await fixture.whenStable()
      vi.useFakeTimers()
      component.retryChapter()
      await vi.advanceTimersByTimeAsync(0)

      offline.next(false)
      expect(apiServiceSpy.getChapter).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(RETRY_FEEDBACK_MS)

      expect(apiServiceSpy.getChapter).toHaveBeenCalledTimes(3)
    })

    it("keeps the page up while a retry fails too", async () => {
      fixture.detectChanges()
      await fixture.whenStable()
      vi.useFakeTimers()

      const retry = () =>
        failure()?.querySelector("button") as HTMLButtonElement
      retry().click()
      await vi.advanceTimersByTimeAsync(0)
      fixture.detectChanges()

      expect(apiServiceSpy.getChapter).toHaveBeenCalledTimes(2)
      // Failing at once, it still shows it was tried.
      expect(retry().textContent).toContain("A tentar…")
      expect(retry().disabled).toBe(true)
      await vi.advanceTimersByTimeAsync(RETRY_FEEDBACK_MS)
      fixture.detectChanges()
      expect(retry().disabled).toBe(false)
      expect(snackBarSpy.open).not.toHaveBeenCalled()
    })

    // A shared link to a verse's notes (/jo/4?verseStart=3&notes=3): the
    // failure took verseStart and notes off the address and dropped the
    // notes, so the retry opened the verse but not its notes.
    it("keeps a linked verse's notes in the address and opens them on a retry", async () => {
      ;(
        routerSpy as unknown as {
          routerState: {
            snapshot: { root: { firstChild: { queryParams: object } } }
          }
        }
      ).routerState.snapshot.root.firstChild.queryParams = {
        verseStart: "3",
        notes: "3",
      }
      const queryParamMap = (
        routeMock as { queryParamMap: BehaviorSubject<Map<string, string>> }
      ).queryParamMap
      queryParamMap.next(
        new Map([
          ["verseStart", "3"],
          ["notes", "3"],
        ]),
      )
      // As the router would: a navigation without query params drops them.
      routerSpy.navigate.mockImplementation((_commands, extras) => {
        if (!extras?.queryParams) queryParamMap.next(new Map())
        return Promise.resolve(true)
      })
      const sheet = vi
        .spyOn(TestBed.inject(MatBottomSheet), "open")
        .mockReturnValue({
          afterDismissed: () => of(undefined),
          dismiss: () => {},
        } as never)
      vi.spyOn(TestBed.inject(Location), "path").mockReturnValue(
        "/gn/1?verseStart=3&notes=3",
      )
      vi.spyOn(TestBed.inject(Location), "replaceState").mockReturnValue(
        undefined,
      )
      fixture.detectChanges()
      await fixture.whenStable()

      expect(routerSpy.navigate).not.toHaveBeenCalledWith(
        ["/", "1-genesis", "1"],
        { replaceUrl: true },
      )

      apiServiceSpy.getChapter.mockReturnValue(
        of({
          bookId: "gen",
          number: 1,
          verses: [1, 2, 3].map((number) => ({
            bookId: "gen",
            chapterNumber: 1,
            number,
            verseLabel: `${number}`,
            text: [
              { type: "text", text: "Texto" },
              { type: "footnote", text: `Nota do ${number}`, reference: "a" },
            ],
          })),
        } as unknown as Chapter),
      )
      ;(
        (failure() as HTMLElement).querySelector("button") as HTMLButtonElement
      ).click()
      fixture.detectChanges()
      await fixture.whenStable()

      const data = sheet.mock.lastCall?.[1]?.data as { verse: Verse }
      expect(data?.verse.number).toBe(3)
    })

    // Génesis 5 picked after Génesis 1 failed: the button still showing
    // retried Génesis 1, cancelling Génesis 5, and showed it under /gn/5.
    it("doesn't let the retry cancel a newer chapter on its way", async () => {
      fixture.detectChanges()
      await fixture.whenStable()
      component.bookDrawer = createSpyObj("MatDrawer", ["close"]) as never
      const gn5 = new Subject<Chapter>()
      apiServiceSpy.getChapter.mockReturnValue(gn5)
      ;(
        routeMock as { paramMap: BehaviorSubject<Map<string, string>> }
      ).paramMap.next(
        new Map([
          ["book", "gen"],
          ["chapter", "5"],
        ]),
      )
      await fixture.whenStable()
      apiServiceSpy.getChapter.mockClear()

      const button = (failure() as HTMLElement).querySelector(
        "button",
      ) as HTMLButtonElement
      expect(button.disabled).toBe(true)
      component.retryChapter()

      expect(apiServiceSpy.getChapter).not.toHaveBeenCalled()
      expect(gn5.observed).toBe(true)
      gn5.next({ ...mockChapter, number: 5 } as unknown as Chapter)
      expect(component.chapterNumber).toBe(5)
    })

    // Génesis 5 picked after Génesis 1 failed, and failing too: the URL went
    // back to /gn/1 while «Tentar novamente» loaded and saved Génesis 5.
    it("keeps the URL and header on the chapter a retry loads", async () => {
      fixture.detectChanges()
      await fixture.whenStable()
      component.bookDrawer = createSpyObj("MatDrawer", ["close"]) as never
      ;(
        routeMock as { paramMap: BehaviorSubject<Map<string, string>> }
      ).paramMap.next(
        new Map([
          ["book", "gen"],
          ["chapter", "5"],
        ]),
      )
      await fixture.whenStable()

      expect(component.chapterNumber).toBe(5)
      // The address (/gn/5) already names it: nothing takes it back to /gn/1.
      expect(routerSpy.navigate).not.toHaveBeenCalledWith(
        ["/", "1-genesis", "1"],
        { replaceUrl: true },
      )

      apiServiceSpy.getChapter.mockReturnValue(
        of({ ...mockChapter, number: 5 } as unknown as Chapter),
      )
      ;(
        (failure() as HTMLElement).querySelector("button") as HTMLButtonElement
      ).click()
      await fixture.whenStable()

      expect(apiServiceSpy.getChapter).toHaveBeenLastCalledWith("gen", 5)
      expect(component.chapterNumber).toBe(5)
      expect(preferencesServiceSpy.setLastChapterNumber).toHaveBeenCalledWith(5)
    })
  })

  describe("Navigation (Swipe / Arrow Keys / Methods)", () => {
    beforeEach(() => {
      fixture.detectChanges()
      component.book = mockBooks[0] as unknown as Book
      component.chapterNumber = 1
      routerSpy.navigate.mockClear()
    })

    /** The chapter stepped to has loaded (applyChapter clears the slide). */
    const land = () => {
      component.isNavigatingForwards = false
      component.isNavigatingBackwards = false
    }

    it("goToNextChapter should navigate forward and stop scroll", () => {
      component.goToNextChapter()
      expect(autoScrollServiceSpy.stop).toHaveBeenCalled()
      expect(component.isNavigatingForwards).toBe(true)
      expect(routerSpy.navigate).toHaveBeenCalledWith(
        ["/", "1-genesis", "2"],
        STEP,
      )
    })

    it("goToPreviousChapter should navigate backwards and stop scroll", () => {
      component.chapterNumber = 2
      component.goToPreviousChapter()
      expect(autoScrollServiceSpy.stop).toHaveBeenCalled()
      expect(component.isNavigatingBackwards).toBe(true)
      expect(routerSpy.navigate).toHaveBeenCalledWith(
        ["/", "1-genesis", "1"],
        STEP,
      )
    })

    it("replaces the history entry for chapter steps in the native apps", () => {
      vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true)
      component.chapterNumber = 2
      component.goToNextChapter()
      land()
      component.goToPreviousChapter()

      expect(vi.mocked(routerSpy.navigate).mock.calls).toEqual([
        [["/", "1-genesis", "3"], { ...STEP, replaceUrl: true }],
        [["/", "1-genesis", "1"], { ...STEP, replaceUrl: true }],
      ])
    })

    for (const [platform, native] of [
      ["native apps", true],
      ["web", false],
    ] as const) {
      it(`sets replaceUrl=${native} on the prev/next anchors on the ${platform}`, async () => {
        TestBed.resetTestingModule()
        await setUpTestBed({ imports: [RouterLink] })
        vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(native)
        const linkFixture = TestBed.createComponent(BibleReaderComponent)
        linkFixture.detectChanges()
        linkFixture.componentInstance.getChapter(5)
        await linkFixture.whenStable()
        linkFixture.componentRef.changeDetectorRef.markForCheck()
        linkFixture.detectChanges()

        const links = linkFixture.debugElement.queryAll(
          By.css("a.floating-nav-button"),
        )
        expect(links.length).toBeGreaterThan(0)
        for (const link of links) {
          expect(link.injector.get(RouterLink).replaceUrl).toBe(native)
          // Reading on, which keeps "Voltar para …" (ToastService).
          expect(link.injector.get(RouterLink).info).toBe(CHAPTER_STEP)
        }
      })
    }

    // In pages, ‹ › turn a page, not the chapter: named as such.
    for (const [mode, tag, names] of [
      ["scrolling", "A", ["Capítulo anterior", "Capítulo seguinte"]],
      ["paged", "BUTTON", ["Página anterior", "Página seguinte"]],
    ] as const) {
      it(`names the ‹ › arrows for what they do (${mode})`, async () => {
        TestBed.resetTestingModule()
        await setUpTestBed({ imports: [RouterLink] })
        const navFixture = TestBed.createComponent(BibleReaderComponent)
        navFixture.detectChanges()
        await navFixture.whenStable()
        const reader = navFixture.componentInstance
        reader.viewMode = mode
        reader.chapter = { bookId: "gen", number: 2 } as Chapter
        reader.chapterNumber = 2
        // Past the first page, where ‹ turns back a page.
        reader.isFirstPage = false
        ;(reader as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
        navFixture.detectChanges()

        const arrows = [
          ...(navFixture.nativeElement as HTMLElement).querySelectorAll(
            ".floating-nav-button:is(.prev-chapter, .next-chapter)",
          ),
        ]
        expect(arrows.map((arrow) => arrow.tagName)).toEqual([tag, tag])
        expect(arrows.map((arrow) => arrow.getAttribute("aria-label"))).toEqual(
          names,
        )
      })
    }
    // The component's own margin outranked the rule for it (styles.css), and
    // the arrows covered the notice at a chapter's end.
    it("sets the copyright notice's margin for the arrows' row", async () => {
      TestBed.resetTestingModule()
      await setUpTestBed({ imports: [RouterLink] })
      const f = TestBed.createComponent(BibleReaderComponent)
      f.detectChanges()
      f.componentInstance.getChapter(5)
      await f.whenStable()
      f.componentRef.changeDetectorRef.markForCheck()
      f.detectChanges()

      const notice = f.nativeElement.querySelector(".copyright-footer")
      expect(getComputedStyle(notice).marginBottom).toBe("16px")
    })

    /** A reader whose scroller is a 100px box over 3000px of text. */
    const readerWithScroller = async (textHeight = 3000) => {
      TestBed.resetTestingModule()
      await setUpTestBed({ imports: [RouterLink] })
      apiServiceSpy.getChapter.mockReturnValue(
        of({
          ...mockChapter,
          verses: [{ number: 1, text: "x" }],
        } as unknown as Chapter),
      )
      const f = TestBed.createComponent(BibleReaderComponent)
      f.detectChanges()
      f.componentInstance.getChapter(5)
      await f.whenStable()
      f.componentRef.changeDetectorRef.markForCheck()
      f.detectChanges()
      const content = f.nativeElement.querySelector(
        "mat-drawer-content",
      ) as HTMLElement
      content.style.cssText = "display:block;height:100px;overflow:auto"
      const text = document.createElement("div")
      // In the chapter's own box, which the reader watches for size changes.
      text.style.height = `${textHeight}px`
      content.querySelector('[role="main"]')?.append(text)
      document.body.append(f.nativeElement)
      // The specs stub the drawer, so nothing hands the reader its scroller.
      f.componentInstance.drawerContent = new ElementRef(content)
      const arrows = () =>
        Array.from(
          (f.nativeElement as HTMLElement).querySelectorAll(
            "a.floating-nav-button",
          ),
        )
      const scrollTo = (top: number) => {
        content.dispatchEvent(new Event("wheel"))
        content.scrollTop = top
        content.dispatchEvent(new Event("scroll"))
        f.detectChanges()
      }
      expect(arrows().length).toBeGreaterThan(0)
      return { f, arrows, scrollTo, content }
    }

    const away = (arrows: Element[]) =>
      arrows.map((a) => a.classList.contains("arrows-away"))

    // The prerendered page is painted before the bundle runs: no flash of the
    // arrows there, though a phone hides them by this class alone.
    it("prerenders the arrows as links kept away", async () => {
      TestBed.resetTestingModule()
      await setUpTestBed({ imports: [RouterLink], platformId: "server" })
      const f = TestBed.createComponent(BibleReaderComponent)
      f.detectChanges()
      await f.whenStable()
      f.componentRef.changeDetectorRef.markForCheck()
      f.detectChanges()

      const links = Array.from(
        (f.nativeElement as HTMLElement).querySelectorAll(
          "a.floating-nav-button",
        ),
      )
      expect(links.length).toBeGreaterThan(0)
      expect(away(links)).not.toContain(false)
    })

    // On a phone the arrows lay over the text before the reader had moved.
    it("keeps the arrows away on a chapter just opened, until a scroll up", async () => {
      const { f, arrows, scrollTo } = await readerWithScroller()
      f.detectChanges()
      expect(away(arrows())).not.toContain(false)

      scrollTo(200)
      expect(away(arrows())).not.toContain(false)
      scrollTo(100)
      expect(away(arrows())).not.toContain(true)
      scrollTo(200)
      expect(away(arrows())).not.toContain(false)
      f.nativeElement.remove()
    })

    // Held as the page's own move, the end told nothing.
    it("brings the arrows when keeping the line ends at the chapter's end", async () => {
      const { f, arrows, scrollTo, content } = await readerWithScroller()
      scrollTo(200)
      expect(away(arrows())).not.toContain(false)

      f.componentInstance.onPlaceKept()
      content.scrollTop = content.scrollHeight
      await new Promise((resolve) => setTimeout(resolve, 750))
      f.detectChanges()

      expect(away(arrows())).not.toContain(true)
      f.nativeElement.remove()
    })

    // Study mode has no arrows to watch, but may be left meanwhile.
    it("ends a hold begun with no arrows watched", async () => {
      const { f } = await readerWithScroller()
      const reader = f.componentInstance
      const watch = reader["arrowWatch"]
      reader["arrowWatch"] = undefined
      reader["holdArrows"](100)
      reader["arrowWatch"] = watch
      const told = vi.spyOn(watch as NonNullable<typeof watch>, "appScrolled")

      await new Promise((resolve) => setTimeout(resolve, 200))

      expect(told).toHaveBeenCalledTimes(1)
      expect(reader["arrowsHeldUntil"]).toBe(0)
      f.nativeElement.remove()
    })

    it("holds the arrows until the later of two holds ends", async () => {
      const { f } = await readerWithScroller()
      const reader = f.componentInstance
      const heldFor = () => reader["arrowsHeldUntil"] - performance.now()
      reader["holdArrows"](300)
      await new Promise((resolve) => setTimeout(resolve, 200))

      reader.onPlaceKept()
      await new Promise((resolve) => setTimeout(resolve, 200))
      expect(heldFor()).toBeGreaterThan(0)

      await new Promise((resolve) => setTimeout(resolve, 500))
      expect(reader["arrowsHeldUntil"]).toBe(0)
      f.nativeElement.remove()
    })

    // Tapping through the chapters: ‹ › stay until the reader reads on.
    it("keeps the arrows on a chapter stepped to, until a scroll down", async () => {
      const { f, arrows, scrollTo } = await readerWithScroller()

      f.componentInstance.goToNextChapter()
      f.componentInstance.getChapter(6)
      await vi.waitFor(() => {
        f.detectChanges()
        expect(f.componentInstance.chapterNumber).toBe(6)
      })
      f.detectChanges()
      expect(away(arrows())).not.toContain(true)

      scrollTo(200)
      expect(away(arrows())).not.toContain(false)
      f.nativeElement.remove()
    })

    // A link's chapter is scrolled to its top by the app: not the reader's
    // scroll up, though the tap on the link came just before.
    it("keeps the arrows away as the app takes a linked chapter to its top", async () => {
      const { f, arrows, scrollTo, content } = await readerWithScroller()
      // Handed the scroller again, as the drawer does, to be watched by the
      // chapter's load.
      f.componentInstance.drawerContent = undefined
      f.componentInstance.drawerContent = new ElementRef(content)
      scrollTo(200)
      content.dispatchEvent(new Event("touchend"))

      f.componentInstance.getChapter(6)
      await vi.waitFor(() => {
        f.detectChanges()
        expect(f.componentInstance.chapterNumber).toBe(6)
      })
      content.scrollTop = 0
      content.dispatchEvent(new Event("scroll"))
      f.detectChanges()

      expect(away(arrows())).not.toContain(false)
      f.nativeElement.remove()
    })

    // «/jo/3?verseStart=36»: the app's scroll ends at the foot, and no other
    // brought the arrows.
    it("brings the arrows at the end a link's verse opens at", async () => {
      const { f, arrows, content } = await readerWithScroller()
      f.componentInstance.drawerContent = undefined
      f.componentInstance.drawerContent = new ElementRef(content)
      vi.useFakeTimers()
      f.componentInstance.getChapter(6, { number: 1 })
      await vi.advanceTimersByTimeAsync(100)
      content.scrollTop = content.scrollHeight
      content.dispatchEvent(new Event("scroll"))
      f.detectChanges()
      expect(away(arrows())).not.toContain(false)

      await vi.advanceTimersByTimeAsync(2000)
      f.detectChanges()
      expect(away(arrows())).not.toContain(true)
      f.nativeElement.remove()
    })

    it("keeps the arrows on a chapter too short to scroll", async () => {
      const { f, arrows, content } = await readerWithScroller(10)
      // Room for the text and the copyright notice under it.
      content.style.height = "2000px"

      await vi.waitFor(() => {
        f.detectChanges()
        expect(away(arrows())).not.toContain(true)
      })
      f.nativeElement.remove()
    })

    // A link tapped just before the app scrolled to its verse: the scroll
    // counted as the reader's, and the arrows came over the verse linked.
    it("leaves the arrows away while the app scrolls to a verse after a tap", async () => {
      const { f, arrows, content } = await readerWithScroller()
      content.scrollTop = 400
      content.dispatchEvent(new Event("scroll"))
      content.dispatchEvent(new Event("touchstart"))
      ;(
        f.componentInstance as unknown as {
          scrollToVerse(start: { number: number }): void
        }
      ).scrollToVerse({ number: 1 })
      content.scrollTop = 200
      content.dispatchEvent(new Event("scroll"))
      f.detectChanges()

      expect(away(arrows())).not.toContain(false)
      f.nativeElement.remove()
    })

    it("closes the open book drawer on the Android back button", () => {
      const drawer = createSpyObj<MatDrawer>("MatDrawer", ["close"], {
        opened: true,
      })
      component.bookDrawer = drawer

      expect(TestBed.inject(BackButtonService).closeTopmost()).toBe(true)
      expect(drawer.close).toHaveBeenCalled()
    })

    // A page put in place of this one closes every panel, each closer once.
    it("closes the drawer whole when all panels go, a book chosen or not", () => {
      const drawer = createSpyObj<MatDrawer>("MatDrawer", ["close"], {
        opened: true,
      })
      component.bookDrawer = drawer
      component.pickedBook = component.book
      const back = TestBed.inject(BackButtonService)

      ;(back as unknown as { closeAll(): void }).closeAll()

      expect(drawer.close).toHaveBeenCalled()
    })

    it("has the list open at the book gone back from", () => {
      component.pickedBook = component.book

      component.backToBooks()

      expect(component.leftBookId).toBe(component.book.id)
    })

    it("leaves the back button alone when the drawer is closed", () => {
      component.bookDrawer = createSpyObj<MatDrawer>("MatDrawer", ["close"], {
        opened: false,
      })

      expect(TestBed.inject(BackButtonService).closeTopmost()).toBe(false)
    })

    // The browser's Back on the website closes the drawer through the history
    // entry it keeps while a panel opens and closes.
    it("tells the back button when the drawer opens and closes", () => {
      const changed = vi.spyOn(TestBed.inject(BackButtonService), "changed")
      const drawer: HTMLElement =
        fixture.nativeElement.querySelector("mat-drawer")

      drawer.dispatchEvent(new Event("openedStart"))
      expect(changed).toHaveBeenCalledTimes(1)
      drawer.dispatchEvent(new Event("closedStart"))
      expect(changed).toHaveBeenCalledTimes(2)
    })

    it("gives light haptic feedback when turning to another chapter", () => {
      component.chapterNumber = 2
      component.goToNextChapter()
      land()
      component.goToPreviousChapter()
      expect(hapticsSpy.light).toHaveBeenCalledTimes(2)
    })

    // Taps during the slide were dropped: five of six in a burst.
    it("goes on from the chapter on its way for each step during the slide", () => {
      component.goToNextChapter()
      component.goToNextChapter()
      component.goToPreviousChapter()

      expect(vi.mocked(routerSpy.navigate).mock.calls).toEqual([
        [["/", "1-genesis", "2"], STEP],
        [["/", "1-genesis", "3"], STEP],
        [["/", "1-genesis", "2"], STEP],
      ])
      expect(hapticsSpy.light).toHaveBeenCalledTimes(3)
      expect(component.nextChapterLink).toEqual(["/", "1-genesis", "3"])
    })

    it("points the arrows past the chapter on its way", () => {
      component.prepareChapterNavigation(true)

      expect(component.nextChapterLink).toEqual(["/", "1-genesis", "3"])
      expect(component.previousChapterLink).toEqual(["/", "1-genesis", "1"])
    })

    it("keeps the slide for the step that superseded a navigation", async () => {
      let firstEnds: (ok: boolean) => void = () => {}
      routerSpy.navigate.mockReturnValueOnce(
        new Promise<boolean>((resolve) => {
          firstEnds = resolve
        }),
      )
      component.goToNextChapter()
      component.goToNextChapter()
      firstEnds(false)
      await Promise.resolve()

      expect(component.isNavigatingForwards).toBe(true)
    })

    it("steps again when the navigation came to nothing", async () => {
      routerSpy.navigate.mockResolvedValue(false)
      component.goToNextChapter()
      await Promise.resolve()

      component.goToNextChapter()
      expect(routerSpy.navigate).toHaveBeenCalledTimes(2)
    })

    it("moves the page with the finger in paged mode", () => {
      component.viewMode = "paged"
      component.pagedNav = createSpyObj("PagedNavigationDirective", [
        "dragBy",
        "cancelDrag",
      ]) as unknown as PagedNavigationDirective

      component.onSwipeMove(-40)
      component.onSwipeCancel()

      expect(component.pagedNav?.dragBy).toHaveBeenCalledWith(-40)
      expect(component.pagedNav?.cancelDrag).toHaveBeenCalled()
    })

    it("moves nothing with the finger while scrolling", () => {
      component.viewMode = "scrolling"
      component.pagedNav = createSpyObj("PagedNavigationDirective", [
        "dragBy",
      ]) as unknown as PagedNavigationDirective

      component.onSwipeMove(-40)

      expect(component.pagedNav?.dragBy).not.toHaveBeenCalled()
    })

    it("leaves the chapter alone when the swipe is on the open drawer", () => {
      component.viewMode = "paged"
      component.bookDrawer = createSpyObj<MatDrawer>("MatDrawer", ["close"], {
        opened: true,
      })
      component.pagedNav = createSpyObj("PagedNavigationDirective", [
        "dragBy",
        "nextPage",
        "prevPage",
      ]) as unknown as PagedNavigationDirective

      component.onSwipeMove(-40)
      component.onSwipeLeft()
      component.onSwipeRight()

      expect(component.pagedNav?.dragBy).not.toHaveBeenCalled()
      expect(component.pagedNav?.nextPage).not.toHaveBeenCalled()
      expect(component.pagedNav?.prevPage).not.toHaveBeenCalled()
    })

    it("gives no haptic feedback at either end of the book", () => {
      component.chapterNumber = 1
      component.goToPreviousChapter()
      component.chapterNumber = 50
      component.goToNextChapter()
      expect(hapticsSpy.light).not.toHaveBeenCalled()
      expect(routerSpy.navigate).not.toHaveBeenCalled()
    })

    // The links are rebuilt when the reader lands on a chapter, so these go
    // through getChapter rather than setting chapterNumber by hand.
    const introBook = (): Book => ({
      ...(mockBooks[0] as unknown as Book),
      introduction: [{ type: "introParagraph", text: "intro" }],
    })

    // Review: the old link's numbers would be read in the chapter loading.
    it("forgets the last link's verses as another chapter is asked for", () => {
      const address = window.location.href
      history.replaceState(history.state, "", "?verseStart=3")
      const verse = document.createElement("verse")
      verse.id = "3"
      verse.style.cssText = "position:fixed;top:-500px"
      verse.textContent = "Bem-aventurados"
      document.body.append(verse)
      try {
        markLinked(3)
        expect(shownLocation().search).toBe("")
        component.getChapter(5)
        expect(shownLocation().search).toBe("?verseStart=3")
      } finally {
        verse.remove()
        history.replaceState(history.state, "", address)
      }
    })

    it("exposes router link arrays for the prev/next chapter anchors", async () => {
      vi.useFakeTimers()
      component.getChapter(5)
      await vi.advanceTimersByTimeAsync(0)

      expect(component.previousChapterLink).toEqual(["/", "1-genesis", "4"])
      expect(component.nextChapterLink).toEqual(["/", "1-genesis", "6"])
    })

    // RouterLink diffs its input by reference, so a getter returning a fresh
    // array would rebuild both hrefs on every change detection pass — one per
    // animation frame while auto-scroll runs.
    it("keeps the same link arrays across change detection", async () => {
      vi.useFakeTimers()
      component.getChapter(5)
      await vi.advanceTimersByTimeAsync(0)
      const previous = component.previousChapterLink
      const next = component.nextChapterLink

      fixture.detectChanges()

      expect(component.previousChapterLink).toBe(previous)
      expect(component.nextChapterLink).toBe(next)
    })

    it("uses the intro segment when the previous chapter is the introduction", async () => {
      vi.useFakeTimers()
      component.book = introBook()
      component.getChapter(1)
      await vi.advanceTimersByTimeAsync(0)

      expect(component.previousChapterLink).toEqual(["/", "1-genesis", "intro"])
    })

    it("clamps the prev/next links at the book boundaries", async () => {
      vi.useFakeTimers()
      // First chapter of a book without an introduction: must not offer /0
      // or /intro, which this book does not have.
      component.getChapter(1)
      await vi.advanceTimersByTimeAsync(0)
      expect(component.previousChapterLink).toEqual(["/", "1-genesis", "1"])

      // Last chapter: must not point past the end of the book.
      component.getChapter(50)
      await vi.advanceTimersByTimeAsync(0)
      expect(component.nextChapterLink).toEqual(["/", "1-genesis", "50"])
    })

    it("never links below the introduction on an intro book", async () => {
      vi.useFakeTimers()
      component.book = introBook()
      component.getChapter(0)
      await vi.advanceTimersByTimeAsync(0)

      // /-1 must never be produced from the introduction.
      expect(component.previousChapterLink).toEqual(["/", "1-genesis", "intro"])
    })

    it("does not arm a slide transition past the book boundaries", () => {
      component.chapterNumber = 1
      component.isNavigatingBackwards = false
      autoScrollServiceSpy.stop.mockClear()

      component.prepareChapterNavigation(false)

      expect(component.isNavigatingBackwards).toBe(false)
      expect(autoScrollServiceSpy.stop).not.toHaveBeenCalled()

      component.chapterNumber = 50
      component.prepareChapterNavigation(true)

      expect(component.isNavigatingForwards).toBe(false)
    })

    it("stops auto-scroll once a verse is chosen", async () => {
      const selection = TestBed.inject(VerseSelectionService)
      selection.setChapter(component.book, 1, [
        { number: 1, text: [] } as unknown as Verse,
      ])
      await fixture.whenStable()
      autoScrollServiceSpy.stop.mockClear()

      selection.choose([1])
      await fixture.whenStable()

      expect(autoScrollServiceSpy.stop).toHaveBeenCalled()
    })

    it("prepareChapterNavigation stops auto-scroll and sets the slide direction", () => {
      // Mid-book, so both directions stay inside the book's bounds.
      component.chapterNumber = 5
      component.prepareChapterNavigation(true)
      expect(autoScrollServiceSpy.stop).toHaveBeenCalled()
      expect(component.isNavigatingForwards).toBe(true)
      expect(component.isNavigatingBackwards).toBe(false)

      component.prepareChapterNavigation(false)
      expect(component.isNavigatingBackwards).toBe(true)
      // The opposite direction has to be cleared, or a chapter that loads
      // later slides the wrong way.
      expect(component.isNavigatingForwards).toBe(false)
    })

    // RouterLink lets the browser handle modified and non-primary clicks
    // (new tab, new window) without navigating, so the side effects must skip
    // them too — otherwise auto-scroll stops and a direction flag is left set
    // in a tab that never loads another chapter.
    it("prepareChapterNavigation ignores clicks RouterLink does not navigate on", () => {
      const modified = [
        new MouseEvent("click", { button: 0, metaKey: true }),
        new MouseEvent("click", { button: 0, ctrlKey: true }),
        new MouseEvent("click", { button: 0, shiftKey: true }),
        new MouseEvent("click", { button: 0, altKey: true }),
        new MouseEvent("click", { button: 1 }),
      ]

      for (const event of modified) {
        component.prepareChapterNavigation(true, event)
      }

      expect(autoScrollServiceSpy.stop).not.toHaveBeenCalled()
      expect(component.isNavigatingForwards).toBe(false)
      expect(component.isNavigatingBackwards).toBe(false)

      component.prepareChapterNavigation(true, new MouseEvent("click"))
      expect(autoScrollServiceSpy.stop).toHaveBeenCalled()
      expect(component.isNavigatingForwards).toBe(true)
    })

    it("renders prev/next as anchors (crawlable links) in scrolling mode", () => {
      const element = fixture.nativeElement as HTMLElement
      // Initial chapter is 1: only the next-chapter link should exist.
      expect(element.querySelector("a.next-chapter")).toBeTruthy()
      expect(element.querySelector("button.next-chapter")).toBeFalsy()
      expect(element.querySelector("a.prev-chapter")).toBeFalsy()

      component.chapter = { bookId: "gen", number: 2 } as Chapter
      component.chapterNumber = 2
      ;(
        component as unknown as {
          cdr: ChangeDetectorRef
        }
      ).cdr.markForCheck()
      fixture.detectChanges()

      expect(element.querySelector("a.prev-chapter")).toBeTruthy()
      expect(element.querySelector("button.prev-chapter")).toBeFalsy()
    })

    // Owner, Dec 7: "arrows are missing" beside the mini; the open card
    // hides them itself (styles.css), its ⏮ ⏭ in their place.
    it("keeps the chapter arrows while the chapter's player is up", () => {
      const element = fixture.nativeElement as HTMLElement
      const internals = component as unknown as {
        chapterAudio: { set(value: boolean | null): void }
        cdr: ChangeDetectorRef
      }
      internals.chapterAudio.set(true)
      TestBed.inject(PodcastPlayerService).mode.set("audio")
      internals.cdr.markForCheck()
      fixture.detectChanges()
      expect(element.querySelector("a.next-chapter")).toBeTruthy()
      TestBed.inject(PodcastPlayerService).mode.set("scroll")
      internals.cdr.markForCheck()
      fixture.detectChanges()
      expect(element.querySelector("a.next-chapter")).toBeTruthy()
    })

    // Before, 40 px and 16 px from the edges, where Android's back gesture starts.
    it("sizes the chapter arrows for a finger, clear of the screen edges", () => {
      // A <bible-reader> around it, for the arrows' rules in styles.css.
      const reader = document.createElement("bible-reader")
      reader.append(fixture.nativeElement)
      document.body.append(reader)
      try {
        const next = reader.querySelector("a.next-chapter") as HTMLElement
        const box = next.getBoundingClientRect()
        expect(box.width).toBe(48)
        expect(box.height).toBe(48)
        expect(window.innerWidth - box.right).toBeGreaterThanOrEqual(16)
      } finally {
        reader.remove()
      }
    })

    it("renders prev/next as buttons in paged mode", () => {
      component.viewMode = "paged"
      component.chapter = { bookId: "gen", number: 2 } as Chapter
      component.chapterNumber = 2
      ;(
        component as unknown as {
          cdr: ChangeDetectorRef
        }
      ).cdr.markForCheck()
      fixture.detectChanges()

      const element = fixture.nativeElement as HTMLElement
      expect(element.querySelector("button.next-chapter")).toBeTruthy()
      expect(element.querySelector("a.next-chapter")).toBeFalsy()
      expect(element.querySelector("button.prev-chapter")).toBeTruthy()
    })

    // A standalone introduction (a testament, a group of books) has no
    // chapters to page on to, so the page state is the only thing that can
    // reveal its next-page control.
    it("renders the next-page button on a standalone introduction", () => {
      component.book = {
        id: "pentateuco",
        name: "Introdução ao Pentateuco",
        chapterCount: 0,
        introSlug: "pentateuco",
        introduction: [{ type: "introParagraph", text: "..." }],
      } as unknown as Book
      component.viewMode = "paged"
      component.chapter = { bookId: "pentateuco", number: 0 } as Chapter
      component.chapterNumber = 0
      component.onPageStateChange({ isFirstPage: true, isLastPage: false })
      ;(
        component as unknown as {
          cdr: ChangeDetectorRef
        }
      ).cdr.markForCheck()
      fixture.detectChanges()

      const element = fixture.nativeElement as HTMLElement
      expect(element.querySelector("button.next-chapter")).toBeTruthy()
      // Page one of the introduction: nothing to go back to.
      expect(element.querySelector("button.prev-chapter")).toBeFalsy()

      component.onPageStateChange({ isFirstPage: false, isLastPage: true })
      fixture.detectChanges()

      expect(element.querySelector("button.prev-chapter")).toBeTruthy()
      expect(element.querySelector("button.next-chapter")).toBeFalsy()
    })

    it("onPageStateChange should only mark for check if state changed", () => {
      const cdrSpy = vi
        .spyOn(
          (
            component as unknown as {
              cdr: ChangeDetectorRef
            }
          ).cdr,
          "markForCheck",
        )
        .mockReturnValue(undefined)

      component.isFirstPage = true
      component.isLastPage = false

      component.onPageStateChange({ isFirstPage: true, isLastPage: false })
      expect(cdrSpy).not.toHaveBeenCalled()

      component.onPageStateChange({ isFirstPage: false, isLastPage: true })
      expect(component.isFirstPage).toBe(false)
      expect(component.isLastPage).toBe(true)
      expect(cdrSpy).toHaveBeenCalled()
    })

    it("should increase and decrease font size via gestures directive", () => {
      component.gestures = createSpyObj("UnifiedGesturesDirective", [
        "increaseFontSize",
        "decreaseFontSize",
      ])
      component.onIncreaseFontSize()
      expect(component.gestures.increaseFontSize).toHaveBeenCalled()

      component.onDecreaseFontSize()
      expect(component.gestures.decreaseFontSize).toHaveBeenCalled()
    })

    // The Android text sheet steps by its own 10.
    it("passes the text sheet's step and reset on to the gestures directive", () => {
      component.gestures = createSpyObj("UnifiedGesturesDirective", [
        "increaseFontSize",
        "decreaseFontSize",
        "resetFontSize",
      ])
      component.onIncreaseFontSize(10)
      expect(component.gestures.increaseFontSize).toHaveBeenCalledWith(10)

      component.onDecreaseFontSize(10)
      expect(component.gestures.decreaseFontSize).toHaveBeenCalledWith(10)

      component.onResetFontSize()
      expect(component.gestures.resetFontSize).toHaveBeenCalled()
    })

    it("keeps the text's size for the header", () => {
      const size = { percent: 120, min: 70, max: 235, canReset: true }
      component.onTextSizeChange(size)
      expect(component.textSize).toEqual(size)
    })

    it("lays the pages out anew when the text's size changes", () => {
      component.pagedNav = createSpyObj("PagedNavigationDirective", [
        "relayout",
      ]) as unknown as PagedNavigationDirective

      component.onTextSizeChange({
        percent: 120,
        min: 70,
        max: 235,
        canReset: true,
      })

      expect(component.pagedNav?.relayout).toHaveBeenCalledTimes(1)
    })

    it("keeps the reader's line when the text's size changes", () => {
      component.keepPlace = createSpyObj("KeepPlaceDirective", [
        "restore",
      ]) as unknown as KeepPlaceDirective

      component.onTextSizeChange({
        percent: 120,
        min: 70,
        max: 235,
        canReset: true,
      })

      expect(component.keepPlace?.restore).toHaveBeenCalledTimes(1)
    })

    // Unhyphenated text wraps elsewhere: a heading held to its page's top
    // (PagedNavigationDirective) was left in the middle of one.
    it("lays the pages out anew when the alignment changes", async () => {
      const align = TestBed.inject(TextAlignService)
      await fixture.whenStable()
      const relayout = vi.fn()
      component.pagedNav = { relayout } as unknown as PagedNavigationDirective
      try {
        align.toggle()
        await vi.waitFor(() => expect(relayout).toHaveBeenCalled())
      } finally {
        document.documentElement.classList.remove(
          "ragged-text",
          "justified-text",
        )
      }
    })

    // The typeface comes after the choice, and wraps the text once more.
    it("keeps the reader's place when the typeface or the spacing changes", async () => {
      const style = TestBed.inject(ReadingStyleService)
      await fixture.whenStable()
      component.pagedNav = createSpyObj("PagedNavigationDirective", [
        "relayout",
      ]) as unknown as PagedNavigationDirective
      const restore = vi.fn()
      component.keepPlace = { restore } as unknown as KeepPlaceDirective
      try {
        for (const change of [
          () => style.setSpacing("wide"),
          () => style.setFont("atkinson"),
        ]) {
          restore.mockClear()
          change()
          await vi.waitFor(() => expect(restore).toHaveBeenCalledTimes(2))
        }
        expect(component.pagedNav.relayout).toHaveBeenCalledTimes(4)
      } finally {
        style.setFont("literata")
        style.setSpacing("normal")
      }
    })

    it("leaves the bars and arrows alone when the line is kept", () => {
      const holdBars = vi.spyOn(TestBed.inject(NativeChromeService), "holdBars")

      component.onPlaceKept()

      expect(holdBars).toHaveBeenCalledTimes(1)
      expect(component["arrowsHeldUntil"]).toBeGreaterThan(performance.now())
    })

    // "Livro seguinte" is a link: auto-scroll stops when it is followed here,
    // not when it is opened in a new tab.
    it("stops auto-scroll for a plain click on the next book's card only", () => {
      autoScrollServiceSpy.stop.mockClear()
      component.prepareBookNavigation(
        new MouseEvent("click", { button: 0, ctrlKey: true }),
      )
      expect(autoScrollServiceSpy.stop).not.toHaveBeenCalled()

      component.prepareBookNavigation(new MouseEvent("click", { button: 0 }))
      expect(autoScrollServiceSpy.stop).toHaveBeenCalled()
    })

    // Review: Is 9's number was drawn by the empty front entry and again by
    // verse 1.
    it("draws the number once for a chapter opening in poetry with no heading", async () => {
      // The verses themselves: the other specs leave them as unknown elements.
      TestBed.resetTestingModule()
      await setUpTestBed({ imports: [VerseComponent] })
      fixture = TestBed.createComponent(BibleReaderComponent)
      component = fixture.componentInstance
      fixture.detectChanges()
      const verse = (number: number, text: unknown[]) => ({
        bookId: "isa",
        chapterNumber: 9,
        number,
        text,
      })
      component.book = mockBooks[0] as unknown as Book
      component.viewMode = "scrolling"
      component.chapter = {
        bookId: "isa",
        number: 9,
        verses: [verse(0, []), verse(1, [{ type: "quote", text: "O povo" }])],
      } as unknown as Chapter
      component.chapterNumber = 9
      ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
      fixture.detectChanges()

      expect(
        (fixture.nativeElement as HTMLElement).querySelectorAll(
          ".chapterNumber",
        ).length,
      ).toBe(1)
    })

    describe("checkIfNextVerseStartsWithQuote", () => {
      it("should return false if chapter or verses missing", () => {
        component.chapter = undefined as unknown as Chapter
        expect(component.checkIfNextVerseStartsWithQuote(0)).toBe(false)

        component.chapter = { verses: [] } as unknown as Chapter
        expect(component.checkIfNextVerseStartsWithQuote(0)).toBe(false)
      })

      it("should check if the next verse starts with a quote", () => {
        component.chapter = {
          verses: [
            { number: 1, text: [{ type: "text" }] },
            { number: 2, text: [{ type: "footnote" }, { type: "quote" }] },
          ],
        } as unknown as Chapter

        expect(component.checkIfNextVerseStartsWithQuote(0)).toBe(true)
      })

      it("should return false if next verse has no displayable text", () => {
        component.chapter = {
          verses: [
            { number: 1, text: [{ type: "text" }] },
            { number: 2, text: [{ type: "footnote" }] },
          ],
        } as unknown as Chapter

        expect(component.checkIfNextVerseStartsWithQuote(0)).toBe(false)
      })
    })
    it("onSwipeLeft should go to next chapter if scrolling mode", () => {
      component.viewMode = "scrolling"
      component.onSwipeLeft()
      expect(routerSpy.navigate).toHaveBeenCalledWith(
        ["/", "1-genesis", "2"],
        STEP,
      )
    })

    it("onSwipeLeft should go to next page if paged mode", () => {
      component.viewMode = "paged"
      component.pagedNav = createSpyObj("PagedNavigationDirective", [
        "nextPage",
      ]) as unknown as PagedNavigationDirective
      component.onSwipeLeft()
      expect(component.pagedNav?.nextPage).toHaveBeenCalled()
    })

    // Else a page turned during the slide asks for one chapter more.
    it("holds page turns from a step until its chapter has landed", () => {
      component.viewMode = "paged"
      const pages = { holdTurns: vi.fn(), releaseTurns: vi.fn() }
      component.pagedNav = pages as unknown as PagedNavigationDirective

      component.goToNextChapter()

      expect(pages.holdTurns).toHaveBeenCalled()
      expect(pages.releaseTurns).not.toHaveBeenCalled()
    })

    // Its scroll runs 100 ms on: a tap by then holds turns for the next.
    it("releases no turns held for a newer step", () => {
      component.viewMode = "paged"
      const pages = {
        holdTurns: vi.fn(),
        releaseTurns: vi.fn(),
        releaseDrag: vi.fn(),
        scrollToEnd: vi.fn(),
        openAtStart: vi.fn(),
      }
      component.pagedNav = pages as unknown as PagedNavigationDirective
      const scroll = vi.spyOn(
        TestBed.inject(BibleReaderAnimationService),
        "scrollToTop",
      )
      scroll.mockImplementation(() => {})

      component.getChapter(2)
      component.prepareChapterNavigation(true)
      scroll.mock.lastCall?.[4]?.()

      expect(pages.releaseTurns).not.toHaveBeenCalledWith(true)
    })

    // Held for good, the pages would not turn again.
    it("drops held turns when the chapter doesn't come", async () => {
      component.viewMode = "paged"
      const pages = { holdTurns: vi.fn(), releaseTurns: vi.fn() }
      component.pagedNav = pages as unknown as PagedNavigationDirective
      routerSpy.navigate.mockResolvedValueOnce(false)

      component.goToNextChapter()
      await vi.waitFor(() =>
        expect(pages.releaseTurns).toHaveBeenLastCalledWith(false),
      )
    })

    it("drops held turns on a chapter opened at a verse", () => {
      component.viewMode = "paged"
      const pages = {
        releaseTurns: vi.fn(),
        releaseDrag: vi.fn(),
      }
      component.pagedNav = pages as unknown as PagedNavigationDirective

      component.getChapter(1, { verse: 2 } as never)

      expect(pages.releaseTurns).toHaveBeenLastCalledWith(false)
    })

    it("onSwipeRight should go to prev chapter if scrolling mode", () => {
      component.chapterNumber = 2
      component.viewMode = "scrolling"
      component.onSwipeRight()
      expect(routerSpy.navigate).toHaveBeenCalledWith(
        ["/", "1-genesis", "1"],
        STEP,
      )
    })

    it("onSwipeRight should go to prev page if paged mode", () => {
      component.viewMode = "paged"
      component.pagedNav = createSpyObj("PagedNavigationDirective", [
        "prevPage",
      ]) as unknown as PagedNavigationDirective
      component.onSwipeRight()
      expect(component.pagedNav?.prevPage).toHaveBeenCalled()
    })

    it("onArrowPress should handle arrow directions", () => {
      component.chapterNumber = 2
      component.onArrowPress(new KeyboardEvent("keydown", { key: "ArrowLeft" }))
      expect(routerSpy.navigate).toHaveBeenCalledWith(
        ["/", "1-genesis", "1"],
        STEP,
      )

      land()
      routerSpy.navigate.mockClear()
      component.onArrowPress(
        new KeyboardEvent("keydown", { key: "ArrowRight" }),
      )
      expect(routerSpy.navigate).toHaveBeenCalledWith(
        ["/", "1-genesis", "3"],
        STEP,
      )
    })

    // The shortcut fired from anywhere: ← in the book filter changed the
    // chapter, and so did the arrows under an open sheet or with Alt held.
    // Pages don't scroll: the keys that would have scrolled turn them.
    it("turns pages on the scroll keys, and Space except on a button", () => {
      component.viewMode = "paged"
      const nav = { nextPage: vi.fn(), prevPage: vi.fn() }
      component.pagedNav = nav as never
      const press = (key: string, shiftKey = false, on?: Element) => {
        const event = new KeyboardEvent("keydown", {
          key,
          shiftKey,
          bubbles: true,
          cancelable: true,
        })
        ;(on ?? document.body).dispatchEvent(event)
        return event
      }
      for (const key of ["PageDown", "ArrowDown", " "]) press(key)
      for (const key of ["PageUp", "ArrowUp"]) press(key)
      expect(press(" ", true).defaultPrevented).toBe(true)
      const button = document.body.appendChild(document.createElement("button"))
      expect(press(" ", false, button).defaultPrevented).toBe(false)
      button.remove()

      expect(nav.nextPage).toHaveBeenCalledTimes(3)
      expect(nav.prevPage).toHaveBeenCalledTimes(3)
    })

    // Just loaded, PageDown did nothing: the text scrolls in a box of its own.
    it("scrolls the text on the scroll keys while the page has no focus", () => {
      component.viewMode = "scrolling"
      const host = document.body.appendChild(document.createElement("div"))
      host.style.cssText = "height: 200px; overflow: auto"
      host.innerHTML = '<div style="height: 2000px"></div>'
      component.drawerContent = { nativeElement: host } as never
      const press = (key: string, shiftKey = false) =>
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", {
            key,
            shiftKey,
            bubbles: true,
            cancelable: true,
          }),
        )

      press("PageDown")
      expect(host.scrollTop).toBe(175)
      press(" ", true)
      expect(host.scrollTop).toBe(0)
      press("End")
      expect(host.scrollTop).toBe(1800)
      press("Home")
      expect(host.scrollTop).toBe(0)
      // A closed menu leaves focus on its button; Space is still the button's.
      const header = document.body.appendChild(document.createElement("header"))
      const button = header.appendChild(document.createElement("button"))
      for (const key of [" ", "PageDown"]) {
        button.dispatchEvent(
          new KeyboardEvent("keydown", {
            key,
            bubbles: true,
            cancelable: true,
          }),
        )
      }
      expect(host.scrollTop).toBe(175)
      press("Home")
      header.remove()
      // A click on the study panel's tab leaves it focused: the text still
      // scrolls, and the tab keeps the keys it takes itself.
      const panel = document.body.appendChild(document.createElement("div"))
      panel.className = "study-panel"
      panel.innerHTML = '<button role="tab">Notas</button>'
      const tab = panel.firstElementChild as HTMLElement
      for (const key of [" ", "PageDown", "ArrowDown"]) {
        tab.dispatchEvent(
          new KeyboardEvent("keydown", {
            key,
            bubbles: true,
            cancelable: true,
          }),
        )
      }
      expect(host.scrollTop).toBe(390)
      tab.addEventListener("keydown", (event) => event.preventDefault())
      tab.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Home",
          bubbles: true,
          cancelable: true,
        }),
      )
      expect(host.scrollTop).toBe(390)
      press("Home")
      panel.remove()
      // The apps' bars lie over the text.
      host.style.scrollPadding = "40px 0 40px"
      press("PageDown")
      expect(host.scrollTop).toBe(105)
      host.remove()
    })

    describe("arrow keys", () => {
      const press = (init: KeyboardEventInit, target: EventTarget = window) => {
        const event = new KeyboardEvent("keydown", {
          key: "ArrowRight",
          bubbles: true,
          ...init,
        })
        target.dispatchEvent(event)
        return event
      }
      const added: HTMLElement[] = []
      const attach = <T extends HTMLElement>(element: T): T => {
        document.body.appendChild(element)
        added.push(element)
        return element
      }

      beforeEach(() => {
        component.chapterNumber = 2
        routerSpy.navigate.mockClear()
      })

      afterEach(() => {
        for (const element of added.splice(0)) element.remove()
      })

      it("turn the chapter from the page", () => {
        press({}, attach(document.createElement("div")))
        expect(routerSpy.navigate).toHaveBeenCalledWith(
          ["/", "1-genesis", "3"],
          STEP,
        )
      })

      // Held, → raced through the book at the key's repeat rate: a second
      // of it reached Génesis 30.
      it("turn one chapter while held, not one per repeat", () => {
        press({})
        for (let i = 0; i < 10; i++) press({ repeat: true })

        expect(routerSpy.navigate).toHaveBeenCalledTimes(1)
        expect(hapticsSpy.light).toHaveBeenCalledTimes(1)
      })

      it("keep turning pages while held, but stop at the chapter's end", () => {
        component.viewMode = "paged"
        const pages = createSpyObj("PagedNavigationDirective", [
          "nextPage",
          "prevPage",
          "holdTurns",
        ])
        // The last page: a turn on goes to the next chapter.
        pages.nextPage.mockImplementation(() => component.goToNextChapter())
        component.pagedNav = pages as unknown as PagedNavigationDirective

        for (let i = 0; i < 3; i++) press({ repeat: true })
        expect(pages.nextPage).toHaveBeenCalledTimes(3)
        expect(routerSpy.navigate).not.toHaveBeenCalled()

        press({})
        expect(routerSpy.navigate).toHaveBeenCalledTimes(1)
      })

      it("don't keep a held key's repeats while a chapter is on its way", () => {
        component.viewMode = "paged"
        const pages = { nextPage: vi.fn(), prevPage: vi.fn(), turnsHeld: true }
        component.pagedNav = pages as unknown as PagedNavigationDirective

        press({ repeat: true })
        expect(pages.nextPage).not.toHaveBeenCalled()
        press({})
        expect(pages.nextPage).toHaveBeenCalledTimes(1)
      })

      it("leave a text field's caret alone", () => {
        for (const tag of ["input", "textarea"]) {
          press({ key: "ArrowLeft" }, attach(document.createElement(tag)))
        }
        expect(routerSpy.navigate).not.toHaveBeenCalled()
      })

      it("leave the browser's and the system's shortcuts alone", () => {
        for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"]) {
          press({ key: "ArrowLeft", [modifier]: true })
        }
        expect(routerSpy.navigate).not.toHaveBeenCalled()
      })

      it("don't turn the chapter under an open menu, sheet or dialog", () => {
        const overlay = attach(document.createElement("div"))
        overlay.className = "cdk-overlay-container"
        const sheetButton = overlay.appendChild(
          document.createElement("button"),
        )
        press({}, sheetButton)
        expect(routerSpy.navigate).not.toHaveBeenCalled()

        // Focus left on the page behind a modal backdrop.
        const backdrop = overlay.appendChild(document.createElement("div"))
        backdrop.className = "cdk-overlay-backdrop cdk-overlay-backdrop-showing"
        press({}, attach(document.createElement("div")))
        expect(routerSpy.navigate).not.toHaveBeenCalled()
      })

      // A closed menu or sheet leaves its backdrop in the page while it fades
      // out, without -showing: an arrow pressed then did nothing.
      it("turn the chapter while a closed overlay's backdrop fades out", () => {
        const overlay = attach(document.createElement("div"))
        overlay.className = "cdk-overlay-container"
        const backdrop = overlay.appendChild(document.createElement("div"))
        backdrop.className = "cdk-overlay-backdrop"

        press({}, attach(document.createElement("div")))

        expect(routerSpy.navigate).toHaveBeenCalledWith(
          ["/", "1-genesis", "3"],
          STEP,
        )
      })

      it("don't turn the chapter while the book drawer is open", () => {
        component.bookDrawer = createSpyObj<MatDrawer>("MatDrawer", ["close"], {
          opened: true,
        })
        press({})
        expect(routerSpy.navigate).not.toHaveBeenCalled()
      })
    })
  })

  // The app draws edge-to-edge, but nothing may sit behind the navigation
  // bar: the reader ends at its top and the page background shows behind it.
  describe("bottom system inset", () => {
    function render(viewMode: "scrolling" | "paged"): HTMLElement {
      // ngOnInit restores the saved view mode; set ours after it.
      fixture.detectChanges()
      component.viewMode = viewMode
      component.chapter = { bookId: "gen", number: 2 } as Chapter
      component.chapterNumber = 2
      ;(
        component as unknown as {
          cdr: ChangeDetectorRef
        }
      ).cdr.markForCheck()
      fixture.detectChanges()
      return fixture.nativeElement as HTMLElement
    }

    // Paged, browsers cut off the verse numbers hanging left of a line of
    // poetry: the side margin was outside the columns, which clip what
    // overflows them.
    describe("pages", () => {
      // The specs run in the test runner's frame: its width is the viewport the
      // reader's media queries see.
      const frame = window.frameElement as HTMLElement | null
      let width = ""

      beforeEach(() => {
        width = frame?.style.width ?? ""
      })

      afterEach(() => {
        if (frame) frame.style.width = width
      })

      function pagedAt(px: number) {
        expect(frame, "the specs run in a frame").toBeTruthy()
        if (frame) frame.style.width = `${px}px`
        const host = render("paged")
        const style = (selector: string) =>
          getComputedStyle(host.querySelector(selector) as HTMLElement)
        return {
          view: style(".paged-view"),
          chapter: style(".chapterBlock"),
        }
      }

      // Blind playtest: an upright tablet's two columns broke the Psalms
      // into one- or two-word lines. Two only where each holds ~40 letters.
      it("give a tablet two columns only where each keeps a reading line", () => {
        const columns = (px: number) => {
          const { view } = pagedAt(px)
          const room = Number.parseFloat(view.width)
          const least = Number.parseFloat(view.columnWidth)
          return Math.min(Number(view.columnCount), Math.floor(room / least))
        }
        expect(columns(800)).toBe(1)
        expect(columns(1024)).toBe(2)
      })

      it("let a phone's page take a single line of a paragraph", () => {
        const { view } = pagedAt(390)

        expect(view.orphans).toBe("1")
        expect(view.widows).toBe("1")
      })

      it("keep a phone's side margin inside each page", () => {
        const { view, chapter } = pagedAt(390)

        expect(chapter.paddingLeft).toBe("20px")
        expect(chapter.paddingRight).toBe("20px")
        // Nothing outside the columns, so a page advances by its width.
        expect(view.paddingLeft).toBe("0px")
        expect(view.columnGap).toBe("0px")
      })

      it.each([
        ["16px", 0.5],
        ["48px", 1],
        // Android's system zoom leaves "em" lengths as they were.
        ["24px", 1, "2"],
      ])(
        "give a tablet's page, at %s text, columns of %s its width",
        (size, share, zoom = "1") => {
          pagedAt(834)
          const host = fixture.nativeElement as HTMLElement
          const view = host.querySelector(".paged-view") as HTMLElement
          view.style.fontSize = size
          view.style.setProperty("--text-zoom", zoom)
          const block = view.querySelector(".chapterBlock") as HTMLElement

          expect(
            block.getClientRects()[0].width / view.clientWidth,
          ).toBeCloseTo(share, 1)
        },
      )

      // Poetry's verse numbers hang into that margin (verse.component.css):
      // told 20px of a tablet's 2vw, three digits were cut at the column's edge.
      it.each([390, 834, 1500])(
        "tell poetry the side margin a %ipx page has",
        (px) => {
          pagedAt(px)
          const block = (fixture.nativeElement as HTMLElement).querySelector(
            ".chapterBlock",
          ) as HTMLElement
          const probe = block.appendChild(document.createElement("div"))
          probe.style.marginLeft = "var(--reader-side-margin)"

          expect(getComputedStyle(probe).marginLeft).toBe(
            getComputedStyle(block).paddingLeft,
          )
        },
      )

      // It ran to a phone's edges, and out past the text on a wide window.
      it.each([390, 834, 1500, 1900])(
        "keep the next book's card to the text's width at %ipx",
        (px) => {
          pagedAt(px)
          component.nextBook = { id: "exo", shortName: "Êxodo" } as Book
          ;(
            component as unknown as { cdr: ChangeDetectorRef }
          ).cdr.markForCheck()
          fixture.detectChanges()
          const at = (selector: string) =>
            (fixture.nativeElement as HTMLElement).querySelector(
              selector,
            ) as HTMLElement
          const block = at(".chapterBlock")
          const { paddingLeft, paddingRight, width } = getComputedStyle(block)
          const inner =
            getComputedStyle(block).boxSizing === "border-box"
              ? Number.parseFloat(width) -
                Number.parseFloat(paddingLeft) -
                Number.parseFloat(paddingRight)
              : Number.parseFloat(width)

          expect(at(".chapter-card-next").offsetWidth).toBeLessThanOrEqual(
            Math.ceil(inner),
          )
        },
      )

      // A phone opens ragged-right; the menus' Justificado has to win over it.
      it("set a phone's text ragged-right until justified is chosen", () => {
        expect(frame, "the specs run in a frame").toBeTruthy()
        if (frame) frame.style.width = "390px"
        const block = render("scrolling").querySelector(
          ".bookBlock",
        ) as HTMLElement
        expect(getComputedStyle(block).textAlign).toBe("start")

        document.documentElement.classList.add("justified-text")
        try {
          expect(getComputedStyle(block).textAlign).toBe("justify")
        } finally {
          document.documentElement.classList.remove("justified-text")
        }
      })

      it("give scrolling text the same side margin as a page", () => {
        expect(frame, "the specs run in a frame").toBeTruthy()
        if (frame) frame.style.width = "390px"
        const block = render("scrolling").querySelector(
          ".bookBlock",
        ) as HTMLElement
        expect(getComputedStyle(block).marginLeft).toBe("20px")
        expect(getComputedStyle(block).marginRight).toBe("20px")
      })

      // The ‹ › arrows sat over each page's last line of text.
      // The arrows are solid: over the text or the notice they would hide it.
      // Scrolling, the notice is between the arrows at a chapter's end,
      // long or short, above an iPhone's home indicator too.
      it("end a scrolling chapter with the notice between the arrows", async () => {
        document.body.classList.remove("native-chrome")
        const root = document.documentElement.style
        root.scrollbarWidth = "none"
        root.setProperty("--app-inset-bottom", "34px")
        try {
          for (const [w, h] of [
            [320, 640],
            [390, 844],
            [768, 1024],
            [1280, 800],
          ]) {
            await page.viewport(w, h)
            await vi.waitFor(() =>
              expect([innerWidth, innerHeight]).toEqual([w, h]),
            )
            TestBed.resetTestingModule()
            // The real drawer: its classes are what the rules want.
            await setUpTestBed({ imports: [MatSidenavModule] })
            fixture = TestBed.createComponent(BibleReaderComponent, {
              inferTagName: true,
            })
            component = fixture.componentInstance
            const host = fixture.nativeElement as HTMLElement
            host.style.cssText =
              "display:block;padding-top:var(--app-header-height)"
            render("scrolling")
            vi.spyOn(component, "canGoPrevious", "get").mockReturnValue(true)
            vi.spyOn(component, "canGoNext", "get").mockReturnValue(true)
            ;(
              component as unknown as { cdr: ChangeDetectorRef }
            ).cdr.markForCheck()
            fixture.detectChanges()
            await document.fonts.ready

            const at = (selector: string) =>
              host.querySelector(selector) as HTMLElement
            const scroller = at(".mat-drawer-content")
            const check = (length: string) => {
              scroller.scrollTop = scroller.scrollHeight
              const notice = at(".copyright-footer").getBoundingClientRect()
              const label = `${length} ${w}x${h}`
              for (const side of ["prev", "next"]) {
                const arrow = at(`a.${side}-chapter`).getBoundingClientRect()
                // The arrow stands within the notice's height: in its row,
                // which large text on a narrow phone makes taller.
                const where = `${label} ${notice.top}-${notice.bottom} ${arrow.top}`
                expect(arrow.top, where).toBeGreaterThanOrEqual(notice.top)
                expect(arrow.bottom, where).toBeLessThanOrEqual(
                  notice.bottom + 4,
                )
                // And clear of its words.
                for (const line of at(".copyright-footer").children) {
                  const words = document.createRange()
                  words.selectNodeContents(line)
                  const box = words.getBoundingClientRect()
                  expect(
                    arrow.right <= box.left || arrow.left >= box.right,
                    where,
                  ).toBe(true)
                }
              }
            }
            check("short")
            const tall = at(".bookBlock").appendChild(
              document.createElement("div"),
            )
            tall.style.height = "2000px"
            check("long")
          }
        } finally {
          root.scrollbarWidth = ""
          root.removeProperty("--app-inset-bottom")
          await page.viewport(800, 600)
        }
      })

      it("end above the notice, the arrows clear of both", async () => {
        document.body.classList.remove("native-chrome")
        // With a mouse plugged in macOS draws permanent scrollbars, and theirs
        // lifted the notice by 15px. CI's headless browser has none.
        document.documentElement.style.scrollbarWidth = "none"
        try {
          for (const [w, h] of [
            [320, 640],
            [390, 844],
            [667, 375],
            [768, 1024],
            [852, 393],
            [1280, 800],
          ]) {
            await page.viewport(w, h)
            // On a busy machine the frame takes the new size later.
            await vi.waitFor(() =>
              expect([innerWidth, innerHeight]).toEqual([w, h]),
            )
            TestBed.resetTestingModule()
            await setUpTestBed()
            // A <bible-reader> host, for the arrows' rules in styles.css.
            fixture = TestBed.createComponent(BibleReaderComponent, {
              inferTagName: true,
            })
            component = fixture.componentInstance
            const host = fixture.nativeElement as HTMLElement
            // Where the header would be.
            host.style.cssText =
              "display:block;padding-top:var(--app-header-height)"
            render("paged")
            component.chapter = {
              bookId: "gen",
              number: 2,
              verses: [],
            } as unknown as Chapter
            vi.spyOn(component, "canGoPrevious", "get").mockReturnValue(true)
            vi.spyOn(component, "canGoNext", "get").mockReturnValue(true)
            ;(
              component as unknown as { cdr: ChangeDetectorRef }
            ).cdr.markForCheck()
            fixture.detectChanges()
            await document.fonts.ready

            const boxes = (selector: string) =>
              Array.from(host.querySelectorAll(selector), (element) =>
                element.getBoundingClientRect(),
              )
            const [pages] = boxes(".paged-view")
            // The lines of text, not their padded boxes.
            const notice = Array.from(
              host.querySelectorAll(".fixed-footer > span"),
              (span) => {
                const range = document.createRange()
                range.selectNodeContents(span)
                return range.getBoundingClientRect()
              },
            )
            expect(notice.length).toBe(2)
            const arrows = boxes("button.floating-nav-button")
            expect(arrows.length).toBe(2)
            const at = `${w}x${h}`
            expect(pages.bottom, at).toBeLessThanOrEqual(notice[0].top)
            for (const arrow of arrows) {
              expect(arrow.width, at).toBe(48)
              for (const text of [pages, ...notice]) {
                const apart =
                  arrow.right <= text.left ||
                  arrow.left >= text.right ||
                  arrow.bottom <= text.top ||
                  arrow.top >= text.bottom
                expect(apart, `${at} ${arrow.top} ${text.bottom}`).toBe(true)
              }
            }
          }
        } finally {
          document.documentElement.style.scrollbarWidth = ""
          await page.viewport(800, 600)
        }
      })

      /** The reader at a size, in the real drawer, with arrows and `tall` px of text. */
      async function readerAt(
        [w, h]: [number, number],
        viewMode: "scrolling" | "paged",
        tall = 2000,
      ): Promise<HTMLElement> {
        document.body.classList.remove("native-chrome")
        document.documentElement.style.scrollbarWidth = "none"
        await page.viewport(w, h)
        await vi.waitFor(() =>
          expect([innerWidth, innerHeight]).toEqual([w, h]),
        )
        TestBed.resetTestingModule()
        await setUpTestBed({ imports: [MatSidenavModule] })
        fixture = TestBed.createComponent(BibleReaderComponent, {
          inferTagName: true,
        })
        component = fixture.componentInstance
        const host = fixture.nativeElement as HTMLElement
        host.style.cssText =
          "display:block;padding-top:var(--app-header-height)"
        render(viewMode)
        vi.spyOn(component, "canGoPrevious", "get").mockReturnValue(true)
        vi.spyOn(component, "canGoNext", "get").mockReturnValue(true)
        ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
        fixture.detectChanges()
        const text = document.createElement("div")
        text.className = "tall"
        text.style.height = `${tall}px`
        host.querySelector(".chapterBlock")?.append(text)
        await document.fonts.ready
        return host
      }

      async function leaveReader(): Promise<void> {
        document.documentElement.style.scrollbarWidth = ""
        await page.viewport(800, 600)
      }

      // At 400% zoom the notice and the arrows covered the text.
      it.each([
        [320, 256],
        [320, 200],
        [568, 320],
      ] as [number, number][])(
        "clear the notice and the arrows in a short window, %ix%i",
        async (w, h) => {
          try {
            const host = await readerAt([w, h], "paged")
            const box = (selector: string) =>
              (
                host.querySelector(selector) as HTMLElement
              ).getBoundingClientRect()
            const text = box(".paged-view")
            const notice = box(".fixed-footer")

            // A line of text at least (1.6 of 105% of 120% of 16px).
            expect(text.height).toBeGreaterThan(33)
            expect(text.bottom).toBeLessThanOrEqual(notice.top)
            expect(notice.bottom).toBeLessThanOrEqual(h)
            for (const side of ["prev", "next"]) {
              const arrow = box(`button.${side}-chapter`)
              expect(arrow.top).toBeGreaterThanOrEqual(text.bottom)
              expect(arrow.bottom).toBeLessThanOrEqual(h)
              expect(
                arrow.right <= notice.left || arrow.left >= notice.right,
              ).toBe(true)
            }
          } finally {
            await leaveReader()
          }
        },
      )

      // One page came out, cut mid-chapter, with the arrows on it.
      it.each(["paged", "scrolling"] as const)(
        "print the whole chapter and the notice from the %s view",
        async (viewMode) => {
          try {
            const host = await readerAt([800, 600], viewMode)
            await printMedia(true)
            const at = (selector: string) =>
              host.querySelector(selector) as HTMLElement
            const text = at(".tall").getBoundingClientRect()

            // In one column, with nothing around it to cut it.
            expect(text.height).toBe(2000)
            expect(document.documentElement.scrollHeight).toBeGreaterThan(2000)
            expect(document.documentElement.scrollWidth).toBe(800)
            const notice = at(".copyright-footer")
            expect(notice.checkVisibility()).toBe(true)
            expect(notice.getBoundingClientRect().top).toBeGreaterThanOrEqual(
              text.bottom,
            )
            for (const chrome of [
              ".reader-header",
              ".prev-chapter",
              ".next-chapter",
            ]) {
              expect(at(chrome).checkVisibility(), chrome).toBe(false)
            }
          } finally {
            await printMedia(false)
            await leaveReader()
          }
        },
      )

      // The fixed notice ran to the screen's edges, past the text's margin.
      it("keep the notice's words off the screen's sides", () => {
        pagedAt(390)
        const notice = (fixture.nativeElement as HTMLElement).querySelector(
          ".fixed-footer .copyright-details",
        ) as HTMLElement
        const words = document.createRange()
        words.selectNodeContents(notice)
        const screen = (
          notice.parentElement as HTMLElement
        ).getBoundingClientRect()
        for (const line of Array.from(words.getClientRects())) {
          expect(line.left - screen.left).toBeGreaterThanOrEqual(16)
          expect(screen.right - line.right).toBeGreaterThanOrEqual(16)
        }
      })

      it("keep only the footer's room in the apps, which draw no arrows", () => {
        document.body.classList.add("native-chrome")
        // A Mac with a mouse draws scrollbars, which lift the footer.
        document.documentElement.style.scrollbarWidth = "none"
        try {
          pagedAt(390)
          const host = fixture.nativeElement as HTMLElement
          const box = (selector: string) =>
            (
              host.querySelector(selector) as HTMLElement
            ).getBoundingClientRect()
          expect(
            box(".paged-view-container").bottom - box(".paged-view").bottom,
          ).toBeCloseTo(64, 0)
          // Within the text's side margins (owner), not to the screen's edges.
          const footer = host.querySelector(".copyright-footer") as HTMLElement
          expect(getComputedStyle(footer).paddingLeft).toBe("20px")
          expect(getComputedStyle(footer).paddingRight).toBe("20px")
          // Smaller (owner): the copyright fits that room, under the text.
          expect(
            window.innerHeight - box(".copyright-footer").top,
          ).toBeLessThanOrEqual(64)
        } finally {
          document.documentElement.style.scrollbarWidth = ""
          document.body.classList.remove("native-chrome")
        }
      })

      // The open iPhone Duo upright (669 pt): its copyright is one line
      // shorter than a phone's, and the page left two lines of blank above it.
      it("keep less room for the footer where its small print fits one line", () => {
        document.body.classList.add("native-chrome")
        // A Mac with a mouse draws scrollbars, which lift the footer.
        document.documentElement.style.scrollbarWidth = "none"
        try {
          pagedAt(669)
          const host = fixture.nativeElement as HTMLElement
          const box = (selector: string) =>
            (
              host.querySelector(selector) as HTMLElement
            ).getBoundingClientRect()
          expect(
            box(".paged-view-container").bottom - box(".paged-view").bottom,
          ).toBeCloseTo(48, 0)
          expect(
            window.innerHeight - box(".copyright-footer").top,
          ).toBeLessThanOrEqual(48)
        } finally {
          document.documentElement.style.scrollbarWidth = ""
          document.body.classList.remove("native-chrome")
        }
      })

      // The copyright shares the arrows' row there (styles.css): the iOS
      // rule above took 78px off every Android page.
      it("give Android's text the whole page", () => {
        document.body.classList.add("native-chrome", "platform-android")
        try {
          // A <bible-reader> host, for the Android rules in styles.css.
          fixture = TestBed.createComponent(BibleReaderComponent, {
            inferTagName: true,
          })
          component = fixture.componentInstance
          pagedAt(390)
          const host = fixture.nativeElement as HTMLElement
          const pages = host.querySelector(
            ".paged-view-container",
          ) as HTMLElement
          // The drawer's flex column isn't rendered here: size it as it would.
          pages.style.height = "500px"
          expect(
            (host.querySelector(".paged-view") as HTMLElement).offsetHeight,
          ).toBe(500)
        } finally {
          document.body.classList.remove("native-chrome", "platform-android")
        }
      })

      // Scrolling, it ended the text above a blank band the arrows' row needs.
      // With the drawer's real classes (the rules in styles.css want them), a
      // wide window and unequal side insets, as a phone in landscape: the
      // centring shift would move it off the gap between the arrows.
      it("put Android's copyright between the arrows when scrolling too", async () => {
        document.body.classList.add("native-chrome", "platform-android")
        const root = document.documentElement.style
        root.setProperty("--app-inset-left", "48px")
        root.setProperty("--app-inset-right", "0px")
        try {
          expect(frame, "the specs run in a frame").toBeTruthy()
          if (frame) frame.style.width = "800px"
          TestBed.resetTestingModule()
          await setUpTestBed({ imports: [MatSidenavModule] })
          fixture = TestBed.createComponent(BibleReaderComponent, {
            inferTagName: true,
          })
          component = fixture.componentInstance
          fixture.detectChanges()
          component.viewMode = "scrolling"
          component.chapter = { bookId: "gen", number: 2 } as Chapter
          component.chapterNumber = 2
          ;(
            component as unknown as { cdr: ChangeDetectorRef }
          ).cdr.markForCheck()
          fixture.detectChanges()
          const footer = (fixture.nativeElement as HTMLElement).querySelector(
            ".mat-drawer-content > .copyright-footer",
          ) as HTMLElement
          expect(footer, "a child of the drawer's content").toBeTruthy()
          const style = getComputedStyle(footer)
          expect(footer.classList).not.toContain("fixed-footer")
          expect(style.marginLeft).toBe("136px")
          expect(style.marginBottom).toBe("-56px")
          expect(style.minHeight).toBe("56px")
          expect(style.position).toBe("static")
        } finally {
          document.body.classList.remove("native-chrome", "platform-android")
          root.removeProperty("--app-inset-left")
          root.removeProperty("--app-inset-right")
        }
      })

      it("keep a tablet's margins inside each of its two columns", () => {
        const { view, chapter } = pagedAt(1024)

        // 2vw a side: 4vw between the columns, as the gap was.
        expect(parseFloat(chapter.paddingLeft)).toBeCloseTo(1024 * 0.02, 0)
        expect(view.paddingLeft).toBe("0px")
        expect(view.columnGap).toBe("0px")
      })
    })

    describe("in a wide window", () => {
      const frame = window.frameElement as HTMLElement
      let width = ""
      beforeEach(() => {
        width = frame.style.width
        frame.style.width = "1280px"
      })
      afterEach(() => {
        frame.style.width = width
      })

      // At 310% a justified line of a few words spread into wide gaps.
      it("sets the text ragged-right at the largest sizes", () => {
        const host = render("scrolling")
        const container = host.querySelector(".text-container") as HTMLElement
        const block = host.querySelector(".bookBlock") as HTMLElement
        expect(getComputedStyle(block).textAlign).toBe("justify")

        container.classList.add("large-text")
        expect(getComputedStyle(block).textAlign).toBe("start")
      })

      // The menu said Justificado while the largest sizes stayed ragged-right.
      it("keeps an explicit justified choice at the largest sizes", () => {
        const host = render("scrolling")
        const container = host.querySelector(".text-container") as HTMLElement
        const block = host.querySelector(".bookBlock") as HTMLElement
        container.classList.add("large-text")

        document.documentElement.classList.add("justified-text")
        try {
          expect(getComputedStyle(block).textAlign).toBe("justify")
        } finally {
          document.documentElement.classList.remove("justified-text")
        }
      })
    })

    // The reader's choice in the menu (TextAlignService), over the default.
    it("sets the text ragged-right, still hyphenated, when chosen", () => {
      const block = render("scrolling").querySelector(
        ".bookBlock",
      ) as HTMLElement
      expect(getComputedStyle(block).hyphens).toBe("auto")

      document.documentElement.classList.add("ragged-text")
      try {
        expect(getComputedStyle(block).textAlign).toBe("start")
        expect(getComputedStyle(block).hyphens).toBe("auto")
      } finally {
        document.documentElement.classList.remove("ragged-text")
      }
    })

    // «À esquerda» at the largest sizes broke «Multiplicaçã/o» with no hyphen.
    it("breaks words with a hyphen at the largest sizes, ragged-right too", () => {
      const block = render("scrolling").querySelector(
        ".bookBlock",
      ) as HTMLElement
      block.closest(".text-container")?.classList.add("large-text")

      document.documentElement.classList.add("ragged-text")
      try {
        const style = getComputedStyle(block)
        expect(style.textAlign).toBe("start")
        expect(style.hyphens).toBe("auto")
        // Long words alone: the reader chose the text unhyphenated.
        expect(style.getPropertyValue("hyphenate-limit-chars")).toMatch(/^10/)
      } finally {
        document.documentElement.classList.remove("ragged-text")
      }
    })

    function heightWithInset(element: HTMLElement, inset: string): number {
      ;(fixture.nativeElement as HTMLElement).style.setProperty(
        "--app-inset-bottom",
        inset,
      )
      return element.getBoundingClientRect().height
    }

    it("ends the reader at the top of the navigation bar", () => {
      const container = render("scrolling").querySelector(
        ".bookSelectorContainer",
      ) as HTMLElement
      // NO_ERRORS_SCHEMA leaves mat-drawer-container an unknown inline
      // element, which ignores height.
      container.style.display = "block"

      expect(
        heightWithInset(container, "0px") - heightWithInset(container, "100px"),
      ).toBeCloseTo(100, 0)
    })

    // Pages don't scroll: their text must end above the bar, where the
    // fixed footer sits.
    it("ends the pages above the navigation bar", () => {
      const pages = render("paged").querySelector(
        ".paged-view-container",
      ) as HTMLElement
      expect(pages).toBeTruthy()

      expect(
        heightWithInset(pages, "0px") - heightWithInset(pages, "100px"),
      ).toBeCloseTo(100, 0)
    })

    // The folded iPhone Duo's status bar runs down its right side: centred
    // on the whole screen, the copyright notice ran under it, cut off.
    it("keeps the pages' footer between the side insets", () => {
      const host = render("paged")
      host.style.setProperty("--app-inset-left", "10px")
      host.style.setProperty("--app-inset-right", "84px")
      const footer = host.querySelector(".fixed-footer") as HTMLElement
      expect(footer).toBeTruthy()

      const box = footer.getBoundingClientRect()
      expect(box.left).toBeCloseTo(10, 0)
      expect(box.right).toBeCloseTo(
        document.documentElement.clientWidth - 84,
        0,
      )
    })
  })

  // The drawer was an unnamed region: a screen reader heard neither what it
  // lists nor that it holds the focus.
  it("names the drawer after what it lists, as a modal dialog", () => {
    fixture.detectChanges()
    const drawer = () =>
      (fixture.nativeElement as HTMLElement).querySelector(
        "mat-drawer",
      ) as HTMLElement

    expect(drawer().getAttribute("role")).toBe("dialog")
    expect(drawer().getAttribute("aria-modal")).toBe("true")
    expect(drawer().getAttribute("aria-label")).toBe("Livros")

    component.showBooks = false
    ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
    fixture.detectChanges()
    expect(drawer().getAttribute("aria-label")).toBe("Capítulos")
  })

  // The text, the About page and the introductions were in no landmark.
  it("holds the text in the page's one main landmark", () => {
    fixture.detectChanges()
    const host = fixture.nativeElement as HTMLElement
    const main = host.querySelectorAll('main, [role="main"]')

    expect(main.length).toBe(1)
    expect(main[0].querySelector(".bookBlock")).not.toBeNull()
  })

  // The book changes as soon as the route does, the chapter only once it loads.
  describe("the floating control", () => {
    beforeEach(async () => {
      TestBed.resetTestingModule()
      await setUpTestBed({ imports: [MatSidenavModule] })
      fixture = TestBed.createComponent(BibleReaderComponent)
      component = fixture.componentInstance
    })

    // The control glides the text along; the reader only marks the verse.
    it("marks the verse +365 reads, and only that one", () => {
      fixture.detectChanges()
      component.books = [component.book]
      component.chapter = {
        bookId: "gen",
        number: 3,
        verses: [1, 2, 3].map((number) => ({
          bookId: "gen",
          chapterNumber: 3,
          number,
          text: [],
        })),
      } as unknown as Chapter
      component.chapterNumber = 3
      ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
      fixture.detectChanges()
      const verse = (number: number) =>
        fixture.nativeElement.querySelector(`[id="${number}"]`) as HTMLElement
      const content = fixture.nativeElement.querySelector(
        "mat-drawer-content",
      ) as HTMLElement
      const scrollBy = vi.spyOn(content, "scrollBy")

      component.onReadingVerse(2)
      fixture.detectChanges()
      expect(verse(2).classList).toContain("verse-reading")
      component.onReadingVerse(3)
      fixture.detectChanges()
      expect(verse(3).classList).toContain("verse-reading")
      expect(verse(2).classList).not.toContain("verse-reading")
      component.onReadingVerse(null)
      fixture.detectChanges()
      expect(fixture.nativeElement.querySelector(".verse-reading")).toBeNull()
      expect(scrollBy).not.toHaveBeenCalled()

      // Hiding the control takes the mark with it.
      setAutoScrollPreference(component, true)
      component.onReadingVerse(2)
      component.toggleAutoScrollControlsVisibility()
      ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
      fixture.detectChanges()
      expect(fixture.nativeElement.querySelector(".verse-reading")).toBeNull()
    })

    it("turns the pages read-along asks for, in pages only", () => {
      const pagedNav = { nextPage: vi.fn(), scrollToPage: vi.fn() }
      Object.defineProperty(component, "pagedNav", { value: pagedNav })
      const verse = document.createElement("div")

      component.onPageTurn("next")
      expect(pagedNav.nextPage).not.toHaveBeenCalled()

      component.viewMode = "paged"
      component.onPageTurn("next")
      component.onPageTurn(verse)
      expect(pagedNav.nextPage).toHaveBeenCalledWith("smooth")
      expect(pagedNav.scrollToPage).toHaveBeenCalledWith(verse, "smooth")

      // Reduced motion: both turns jump.
      vi.spyOn(window, "matchMedia").mockReturnValue({
        matches: true,
      } as MediaQueryList)
      component.onPageTurn("next")
      component.onPageTurn(verse)
      expect(pagedNav.nextPage).toHaveBeenLastCalledWith("auto")
      expect(pagedNav.scrollToPage).toHaveBeenLastCalledWith(verse, "auto")
    })

    it("gets the chapter on screen, not the book coming", () => {
      fixture.detectChanges()
      component.books = [component.book]
      setAutoScrollPreference(component, true)
      component.chapter = { bookId: "gen", number: 3, verses: [] } as Chapter
      component.chapterNumber = 3
      ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
      fixture.detectChanges()
      component.book = { ...component.book, id: "exo" } as Book
      ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
      fixture.detectChanges()

      const controls = fixture.nativeElement.querySelector(
        "app-auto-scroll-controls",
      ) as { bookId?: string; chapter?: number } | null
      expect(controls).not.toBeNull()
      expect(controls?.bookId).toBe("gen")
      expect(controls?.chapter).toBe(3)
    })

    // Owner: Lc 1's ticks read 4, 25, 38…: the data keeps a heading at the
    // end of the verse before the section it opens.
    it("hands the player the verses that open a section, the same array while the chapter stays", () => {
      fixture.detectChanges()
      component.books = [component.book]
      setAutoScrollPreference(component, true)
      const heading = { type: "section", tag: "s1", text: "Título" }
      const plain = { type: "text", text: "..." }
      component.chapter = {
        bookId: "gen",
        number: 3,
        verses: [
          { number: 1, text: [heading, plain] },
          { number: 2, text: [plain] },
          { number: 7, text: [plain, heading] },
          { number: 8, text: [plain] },
        ],
      } as unknown as Chapter
      component.chapterNumber = 3
      ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
      fixture.detectChanges()

      const controls = fixture.nativeElement.querySelector(
        "app-auto-scroll-controls",
      ) as { sectionStarts?: number[] } | null
      expect(controls?.sectionStarts).toEqual([1, 8])
      expect(component.sectionStarts).toBe(component.sectionStarts)
      component.chapter = { bookId: "gen", number: 4, verses: [] } as Chapter
      expect(component.sectionStarts).toEqual([])
    })

    // Review: a heading over poetry (quote parts) put its tick on the next
    // verse, or dropped it on the chapter's last.
    it("keeps a heading over poetry on its own verse", () => {
      const heading = { type: "section", tag: "s1", text: "Título" }
      const poetry = { type: "quote", text: "..." }
      component.chapter = {
        bookId: "job",
        number: 3,
        verses: [
          { number: 1, text: [heading, poetry, poetry] },
          { number: 2, text: [poetry] },
          { number: 3, text: [heading, poetry] },
        ],
      } as unknown as Chapter
      expect(component.sectionStarts).toEqual([1, 3])
    })
  })

  describe("+365 day with the control hidden", () => {
    beforeEach(async () => {
      TestBed.resetTestingModule()
      await setUpTestBed({ imports: [MatSidenavModule] })
      fixture = TestBed.createComponent(BibleReaderComponent)
      component = fixture.componentInstance
    })

    // It went with the +365 pages, though its menu item stayed and About's
    // text scrolls as a chapter's.
    it("keeps auto-scroll on the About page", () => {
      fixture.detectChanges()
      component.book = {
        id: "about",
        abrv: "Sobre",
        shortName: "Sobre a Bíblia",
        name: "Sobre a Bíblia",
        chapterCount: 1,
      } as Book
      component.books = [component.book]
      setAutoScrollPreference(component, true)
      component.chapter = { bookId: "about", number: 1, verses: [] } as Chapter
      component.chapterNumber = 1
      ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
      fixture.detectChanges()
      expect(component.isPage).toBe(true)
      expect(
        fixture.nativeElement.querySelector("app-auto-scroll-controls"),
      ).not.toBeNull()
    })

    it("shows the player for the day, keeps it once the day lets go, and hides it from the menu", () => {
      fixture.detectChanges()
      component.books = [component.book]
      setAutoScrollPreference(component, false)
      component.chapter = { bookId: "gen", number: 3, verses: [] } as Chapter
      component.chapterNumber = 3
      const controls = () => {
        ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
        fixture.detectChanges()
        return fixture.nativeElement.querySelector("app-auto-scroll-controls")
      }
      expect(controls()).toBeNull()

      const player = TestBed.inject(PodcastPlayerService)
      const plan = TestBed.inject(Mais365Service)
      const episode = {
        day: 2,
        title: "Dia 2",
        url: "dia2",
        start: 0,
        end: 300,
      }
      player.current.set(episode)
      plan.active.set({
        day: 2,
        title: "A queda",
        theme: "A queda",
        url: "dia2",
        duration: 1466,
        readings: [{ bookId: "gen", bookName: "Génesis", chapter: 3, episode }],
        reflection: 900,
      })
      // As begin() does: a day listens (review: «Esconder» then did nothing).
      player.mode.set("audio")
      expect(controls()).not.toBeNull()

      // Another day's chapter played: the day lets go, the card stays.
      player.current.set({ ...episode, day: 4, url: "dia4" })
      TestBed.tick()
      expect(plan.active()).toBeNull()
      expect(controls()).not.toBeNull()

      component.toggleAutoScrollControlsVisibility()
      expect(controls()).toBeNull()
      expect(component["readingVerse"]()).toBeNull()
      expect(player.mode()).toBe("scroll")
    })

    // Owner (Android tablet): the apps' pages had no way to open a chapter's
    // player. A chapter +365 reads offers it; ✕ puts it away till another.
    // Review: search, then a result, with the menu's control off and no day
    // holding one: the chapter's audio played on with nothing to pause it.
    it("pauses a chapter's audio a new chapter has no control for", () => {
      fixture.detectChanges()
      const player = TestBed.inject(PodcastPlayerService)
      const pause = vi.spyOn(player, "pause").mockImplementation(() => {})
      const reader = component as unknown as {
        pauseUncontrolledAudio: () => void
      }
      player.playing.set(true)
      try {
        setAutoScrollPreference(component, true)
        reader.pauseUncontrolledAudio()
        expect(pause).not.toHaveBeenCalled()
        setAutoScrollPreference(component, false)
        reader.pauseUncontrolledAudio()
        expect(pause).toHaveBeenCalledTimes(1)
        // Review: the menu's «Ouvir» card is a control of its own.
        player.mode.set("audio")
        reader.pauseUncontrolledAudio()
        expect(pause).toHaveBeenCalledTimes(1)
      } finally {
        player.playing.set(false)
        player.mode.set("scroll")
      }
    })

    // Owner: the apps' 🎧 goes while a player is open, their pages' own too.
    it("counts the apps' pages player as open for the 🎧", () => {
      fixture.detectChanges()
      Object.assign(TestBed.inject(NativeChromeService), { enabled: true })
      component.chapter = { bookId: "exo", number: 1, verses: [] } as Chapter
      vi.spyOn(
        TestBed.inject(PodcastPlayerService),
        "episodesFor",
      ).mockReturnValue(
        of([{ day: 3, title: "Dia 3", url: "u", start: 0, end: 10 }]),
      )
      const reader = component as unknown as {
        lookUpChapterAudio: () => void
        menuListening: () => boolean | null
      }
      reader.lookUpChapterAudio()
      expect(reader.menuListening()).toBe(false)
      component.viewMode = "paged"
      expect(reader.menuListening()).toBe(true)
      component.onPlayerClosed()
      expect(reader.menuListening()).toBe(false)
      TestBed.inject(PodcastPlayerService).closedInPages.set(false)
      Object.assign(TestBed.inject(NativeChromeService), { enabled: false })
    })

    // Review (web): ⏭ while listening unmounted the player mid-lookup and the
    // next chapter came up paused.
    it("keeps the chapter's audio answer while listening on the web", () => {
      fixture.detectChanges()
      component.chapter = { bookId: "exo", number: 1, verses: [] } as Chapter
      const pending = new Subject<ChapterEpisode[]>()
      vi.spyOn(
        TestBed.inject(PodcastPlayerService),
        "episodesFor",
      ).mockReturnValue(pending)
      const reader = component as unknown as {
        lookUpChapterAudio: () => void
        chapterAudio: { (): boolean | null; set(value: boolean): void }
      }
      reader.chapterAudio.set(true)
      TestBed.inject(PodcastPlayerService).mode.set("audio")
      try {
        component.chapter = { bookId: "exo", number: 2, verses: [] } as Chapter
        reader.lookUpChapterAudio()
        expect(reader.chapterAudio()).toBe(true)
      } finally {
        TestBed.inject(PodcastPlayerService).mode.set("scroll")
      }
    })

    // Review: with the control off nothing mounted to read the place kept.
    it.each([
      ["brings back the chapter left playing", "u", "audio"],
      ["forgets a place left in another chapter", "other", "scroll"],
    ])("%s", (_, url, mode) => {
      fixture.detectChanges()
      setAutoScrollPreference(component, false)
      const player = TestBed.inject(PodcastPlayerService)
      player.lastHeard = { url: "u", start: 0, at: 63 }
      vi.spyOn(player, "episodesFor").mockReturnValue(
        of([{ day: 3, title: "Dia 3", url, start: 0, end: 100 }]),
      )
      component.chapter = { bookId: "gen", number: 3, verses: [] } as Chapter
      try {
        ;(
          component as unknown as { lookUpChapterAudio: () => void }
        ).lookUpChapterAudio()
        expect(player.mode()).toBe(mode)
        expect(player.lastHeard !== null).toBe(mode === "audio")
      } finally {
        player.mode.set("scroll")
        player.lastHeard = null
      }
    })

    // Review: a part's own start (its first verse) is what is saved.
    it("brings back a part of a chapter read over several days", () => {
      fixture.detectChanges()
      setAutoScrollPreference(component, false)
      const player = TestBed.inject(PodcastPlayerService)
      player.lastHeard = { url: "b", start: 1108, at: 1200 }
      const part = (url: string, from: number, start: number) => ({
        day: from,
        title: "Dia",
        url,
        start,
        end: start + 100,
        range: [from, from + 7] as [number, number],
        verses: [[from, start + 8.6] as [number, number]],
      })
      vi.spyOn(player, "episodesFor").mockReturnValue(
        of([part("a", 1, 0), part("b", 9, 1100)]),
      )
      component.chapter = { bookId: "psa", number: 119, verses: [] } as Chapter
      try {
        ;(
          component as unknown as { lookUpChapterAudio: () => void }
        ).lookUpChapterAudio()
        expect(player.mode()).toBe("audio")
      } finally {
        player.mode.set("scroll")
        player.lastHeard = null
      }
    })

    // Review: listening, a chapter with no episode mounts no card to pause by.
    it("pauses audio left playing over a chapter with no episode", () => {
      fixture.detectChanges()
      setAutoScrollPreference(component, false)
      const player = TestBed.inject(PodcastPlayerService)
      player.mode.set("audio")
      player.playing.set(true)
      const pause = vi.spyOn(player, "pause").mockImplementation(() => {})
      vi.spyOn(player, "episodesFor").mockReturnValue(of([]))
      component.chapter = { bookId: "exo", number: 9, verses: [] } as Chapter
      try {
        ;(
          component as unknown as { lookUpChapterAudio: () => void }
        ).lookUpChapterAudio()
        expect(pause).toHaveBeenCalled()
      } finally {
        player.playing.set(false)
        player.mode.set("scroll")
      }
    })

    // Blind tests (iOS): turning to pages opened the player over page 1.
    it("offers the apps' pages player tucked when turning to pages", () => {
      fixture.detectChanges()
      Object.assign(TestBed.inject(NativeChromeService), { enabled: true })
      const player = TestBed.inject(PodcastPlayerService)
      player.collapsed.set(false)
      try {
        component.viewMode = "scrolling"
        component.onToggleViewMode()
        expect(player.collapsed()).toBe(true)
      } finally {
        player.collapsed.set(false)
        Object.assign(TestBed.inject(NativeChromeService), { enabled: false })
      }
    })

    // Review: a request failing on a view toggle read as «no audio».
    it("does not ask again for a chapter known to have audio when the view turns", () => {
      fixture.detectChanges()
      Object.assign(TestBed.inject(NativeChromeService), { enabled: true })
      const player = TestBed.inject(PodcastPlayerService)
      const episodes = vi
        .spyOn(player, "episodesFor")
        .mockReturnValue(
          of([{ day: 3, title: "Dia 3", url: "u", start: 0, end: 10 }]),
        )
      component.chapter = { bookId: "exo", number: 1, verses: [] } as Chapter
      const reader = component as unknown as {
        lookUpChapterAudio: () => void
        chapterAudio: () => boolean | null
      }
      try {
        reader.lookUpChapterAudio()
        episodes.mockClear()
        episodes.mockReturnValue(of([]))
        component.onToggleViewMode()
        expect(episodes).not.toHaveBeenCalled()
        expect(reader.chapterAudio()).toBe(true)
      } finally {
        player.collapsed.set(false)
        Object.assign(TestBed.inject(NativeChromeService), { enabled: false })
      }
    })

    it("offers a chapter's player in the apps' pages, until its ✕", () => {
      fixture.detectChanges()
      Object.assign(TestBed.inject(NativeChromeService), { enabled: true })
      setAutoScrollPreference(component, false)
      component.chapter = { bookId: "exo", number: 1, verses: [] } as Chapter
      component.chapterNumber = 1
      vi.spyOn(
        TestBed.inject(PodcastPlayerService),
        "episodesFor",
      ).mockReturnValue(
        of([{ day: 3, title: "Dia 3", url: "u", start: 0, end: 10 }]),
      )
      const reader = component as unknown as {
        lookUpChapterAudio: () => void
        nativePagedPlayer: () => boolean
      }
      component.viewMode = "paged"
      reader.lookUpChapterAudio()
      expect(reader.nativePagedPlayer()).toBe(true)
      component.onPlayerClosed()
      expect(reader.nativePagedPlayer()).toBe(false)
      // Looked up again (back from search, a new reader): still put away.
      reader.lookUpChapterAudio()
      expect(reader.nativePagedPlayer()).toBe(false)
      // Another chapter: still put away (owner: it kept reopening), and so
      // after a relaunch; the 🎧 opens it again.
      component.chapter = { bookId: "exo", number: 2, verses: [] } as Chapter
      component.chapterNumber = 2
      reader.lookUpChapterAudio()
      expect(reader.nativePagedPlayer()).toBe(false)
      expect(localStorage.getItem("audioClosedInPages")).toBe("true")
      component.toggleListening()
      expect(reader.nativePagedPlayer()).toBe(true)
      TestBed.inject(PodcastPlayerService).mode.set("scroll")
      // Review: shown but not played yet, the menu's «Fechar o leitor» closes
      // it at the first tap, not opening it again.
      component.toggleListening()
      expect(reader.nativePagedPlayer()).toBe(false)
      component.toggleListening()
      TestBed.inject(PodcastPlayerService).mode.set("scroll")
      // Stepping on (⏭), the player stays while the next chapter is asked
      // about: unmounted, it lost the step and paused (review).
      const pending = new Subject<ChapterEpisode[]>()
      vi.mocked(
        TestBed.inject(PodcastPlayerService).episodesFor,
      ).mockReturnValue(pending)
      component.chapter = { bookId: "exo", number: 3, verses: [] } as Chapter
      reader.lookUpChapterAudio()
      expect(reader.nativePagedPlayer()).toBe(true)
      pending.next([])
      expect(reader.nativePagedPlayer()).toBe(false)
      component.viewMode = "scrolling"
      expect(reader.nativePagedPlayer()).toBe(false)
      TestBed.inject(PodcastPlayerService).closedInPages.set(false)
      Object.assign(TestBed.inject(NativeChromeService), { enabled: false })
    })

    // Review: in the web's pages the control is only the player; ✕ left it up.
    it("puts the web's pages player away for the chapter on its ✕", () => {
      fixture.detectChanges()
      setAutoScrollPreference(component, true)
      component.chapter = { bookId: "exo", number: 1, verses: [] } as Chapter
      component.viewMode = "paged"
      const reader = component as unknown as { controlShown: () => boolean }
      expect(reader.controlShown()).toBe(true)
      component.onPlayerClosed()
      expect(reader.controlShown()).toBe(false)
      component.viewMode = "scrolling"
      expect(reader.controlShown()).toBe(true)
      // Another chapter in pages: still put away, until the 🎧 opens it.
      component.viewMode = "paged"
      component.chapter = { bookId: "exo", number: 2, verses: [] } as Chapter
      expect(reader.controlShown()).toBe(false)
      component.toggleListening()
      expect(reader.controlShown()).toBe(true)
      TestBed.inject(PodcastPlayerService).mode.set("scroll")
    })

    // Review: the web's pages card has no ✕; the first 🎧 tap started playback.
    it("closes the web's pages card on the first 🎧 tap, not starting playback", () => {
      fixture.detectChanges()
      setAutoScrollPreference(component, true)
      component.chapter = { bookId: "gen", number: 2, verses: [] } as Chapter
      component.viewMode = "paged"
      const player = TestBed.inject(PodcastPlayerService)
      const reader = component as unknown as {
        chapterAudio: { set(value: boolean): void }
        controlShown: () => boolean
        menuListening: () => boolean | null
      }
      reader.chapterAudio.set(true)
      expect(reader.controlShown()).toBe(true)
      expect(reader.menuListening()).toBe(true)

      component.toggleListening()

      expect(reader.controlShown()).toBe(false)
      expect(player.playOnOpen()).not.toBe(true)
      expect(reader.menuListening()).toBe(false)
    })

    // Owner: listening is its own, opened and closed from the menu.
    it("opens and closes the chapter's player from the menu, apart from auto-scroll", () => {
      fixture.detectChanges()
      setAutoScrollPreference(component, false)
      component.chapter = { bookId: "exo", number: 1, verses: [] } as Chapter
      const player = TestBed.inject(PodcastPlayerService)
      const reader = component as unknown as {
        chapterAudio: { set(value: boolean): void }
        menuListening: () => boolean | null
      }
      reader.chapterAudio.set(true)
      expect(reader.menuListening()).toBe(false)
      component.toggleListening()
      expect(player.mode()).toBe("audio")
      // Blind tests: it plays as it opens, not paused at 0:00.
      expect(player.playOnOpen()).toBe(true)
      player.playOnOpen.set(false)
      expect(reader.menuListening()).toBe(true)
      // Auto-scroll is untouched by it.
      expect(component.showAutoScrollControls).toBe(false)
      // Review: on a chapter with no episode, the hidden auto-scroll buttons
      // didn't come back in its place.
      reader.chapterAudio.set(false)
      fixture.detectChanges()
      expect(
        fixture.nativeElement.querySelector("app-auto-scroll-controls"),
      ).toBeNull()
      // Review: no player to close there, so no 🎧 saying «Fechar o leitor».
      expect(reader.menuListening()).toBeNull()
      reader.chapterAudio.set(true)
      // Owner: open, the 🎧 closes it, and a sleep timer with it (nothing
      // plays any more, so it must not carry into the next episode).
      const stop = vi.spyOn(player, "stop")
      player.setSleep(15)
      component.toggleListening()
      expect(stop).toHaveBeenCalled()
      expect(player.mode()).toBe("scroll")
      expect(player.sleepAt()).toBeNull()
      reader.chapterAudio.set(false)
      expect(reader.menuListening()).toBeNull()
    })

    it("leaves «Mostrar o leitor» out of the menu in pages +365 doesn't read", () => {
      fixture.detectChanges()
      setAutoScrollPreference(component, false)
      component.chapter = { bookId: "exo", number: 1, verses: [] } as Chapter
      component.chapterNumber = 1
      const episodesFor = vi
        .spyOn(TestBed.inject(PodcastPlayerService), "episodesFor")
        .mockReturnValue(of([]))
      const reader = component as unknown as {
        lookUpChapterAudio: () => void
        menuControlVisible: () => boolean | null
      }
      component.viewMode = "scrolling"
      reader.lookUpChapterAudio()
      // Asked in every view: the menu's «Ouvir este capítulo» needs it (owner).
      expect(episodesFor).toHaveBeenCalledWith("exo", 1)
      expect(reader.menuControlVisible()).toBe(false)
      episodesFor.mockClear()

      component.viewMode = "paged"
      reader.lookUpChapterAudio()
      expect(episodesFor).toHaveBeenCalledWith("exo", 1)
      expect(reader.menuControlVisible()).toBeNull()

      episodesFor.mockReturnValue(
        of([{ day: 3, title: "Dia 3", url: "u", start: 0, end: 10 }]),
      )
      reader.lookUpChapterAudio()
      expect(reader.menuControlVisible()).toBe(false)

      // A day that let go still holds its card's place, but plays nothing
      // in a chapter +365 doesn't read: no «Esconder» for a player not there.
      episodesFor.mockReturnValue(of([]))
      reader.lookUpChapterAudio()
      ;(
        component as unknown as { heldByPlan: { set(v: boolean): void } }
      ).heldByPlan.set(true)
      expect(reader.menuControlVisible()).toBeNull()
    })

    it("hides at the first «Esconder» with the preference on and a day holding it", () => {
      fixture.detectChanges()
      component.books = [component.book]
      setAutoScrollPreference(component, true)
      component.chapter = { bookId: "gen", number: 3, verses: [] } as Chapter
      component.chapterNumber = 3
      const controls = () => {
        ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
        fixture.detectChanges()
        return fixture.nativeElement.querySelector("app-auto-scroll-controls")
      }
      const player = TestBed.inject(PodcastPlayerService)
      const episode = {
        day: 2,
        title: "Dia 2",
        url: "dia2",
        start: 0,
        end: 300,
      }
      player.current.set(episode)
      TestBed.inject(Mais365Service).active.set({
        day: 2,
        title: "A queda",
        theme: "A queda",
        url: "dia2",
        duration: 1466,
        readings: [{ bookId: "gen", bookName: "Génesis", chapter: 3, episode }],
        reflection: 900,
      })
      expect(controls()).not.toBeNull()
      component.onReadingVerse(4)

      component.toggleAutoScrollControlsVisibility()
      expect(controls()).toBeNull()
      expect(component["readingVerse"]()).toBeNull()
      expect(component.showAutoScrollControls).toBe(false)
      // The day goes with the card: no unseen playing, no pages turned.
      expect(TestBed.inject(Mais365Service).active()).toBeNull()
      expect(player.throughEpisode()).toBe(false)

      // «Mostrar» brings it back.
      component.toggleAutoScrollControlsVisibility()
      expect(controls()).not.toBeNull()
    })

    // «Esconder» outside a day: the chapter's audio let go, not left for the
    // lock screen to resume with no player on screen.
    it("lets a chapter's audio go when the control is hidden", () => {
      fixture.detectChanges()
      setAutoScrollPreference(component, true)
      const player = TestBed.inject(PodcastPlayerService)
      player.current.set({
        day: 3,
        title: "Génesis 3",
        url: "u",
        start: 0,
        end: 10,
      })
      component.toggleAutoScrollControlsVisibility()
      expect(player.current()).toBeNull()
    })

    // Owner: a day's player never vanishes and comes back. A new reader (the
    // +365 page left for a reading) has no chapter for a moment: it keeps one.
    it("keeps a day's player while the chapter loads", () => {
      fixture.detectChanges()
      component.chapter = undefined as unknown as Chapter
      const controls = () => {
        ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
        fixture.detectChanges()
        return fixture.nativeElement.querySelectorAll(
          "app-auto-scroll-controls",
        )
      }
      expect(controls().length).toBe(0)
      const episode = {
        day: 2,
        title: "Dia 2",
        url: "dia2",
        start: 0,
        end: 300,
      }
      TestBed.inject(PodcastPlayerService).current.set(episode)
      TestBed.inject(Mais365Service).active.set({
        day: 2,
        title: "A queda",
        theme: "A queda",
        url: "dia2",
        duration: 1466,
        readings: [{ bookId: "gen", bookName: "Génesis", chapter: 3, episode }],
        reflection: 900,
      })
      try {
        expect(controls().length).toBe(1)
      } finally {
        TestBed.inject(Mais365Service).active.set(null)
      }
    })

    it("lets the apps' ✕ take away a control only a day held", () => {
      fixture.detectChanges()
      component.books = [component.book]
      setAutoScrollPreference(component, false)
      component.chapter = { bookId: "gen", number: 3, verses: [] } as Chapter
      component.chapterNumber = 3
      const controls = () => {
        ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
        fixture.detectChanges()
        return fixture.nativeElement.querySelector("app-auto-scroll-controls")
      }
      const episode = {
        day: 2,
        title: "Dia 2",
        url: "dia2",
        start: 0,
        end: 300,
      }
      TestBed.inject(PodcastPlayerService).current.set(episode)
      const plan = TestBed.inject(Mais365Service)
      plan.active.set({
        day: 2,
        title: "A queda",
        theme: "A queda",
        url: "dia2",
        duration: 1466,
        readings: [{ bookId: "gen", bookName: "Génesis", chapter: 3, episode }],
        reflection: 900,
      })
      expect(controls()).not.toBeNull()
      plan.active.set(null)
      // What the control's playerClosed output, the ✕, calls.
      component.onPlayerClosed()
      expect(controls()).toBeNull()
      expect(component.showAutoScrollControls).toBe(false)
    })
  })

  // Review: ✕ on the player shown while a chapter loads left the day's hold on
  // the control, which came up on the chapter once it had loaded.
  it("lets ✕ on the player shown while a chapter loads release the day's hold", () => {
    fixture.detectChanges()
    component.books = [component.book]
    component.chapter = undefined
    // A stream in the player, or the plan takes the day for over.
    const episode = { day: 2, title: "Dia 2", url: "dia2", start: 0, end: 300 }
    TestBed.inject(PodcastPlayerService).current.set(episode)
    const plan = TestBed.inject(Mais365Service)
    plan.active.set({
      day: 2,
      title: "A queda",
      theme: "A queda",
      url: "dia2",
      duration: 1466,
      readings: [{ bookId: "gen", bookName: "Génesis", chapter: 3, episode }],
      reflection: 900,
    })
    ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
    fixture.detectChanges()
    const held = component as unknown as { heldByPlan: () => boolean }
    expect(held.heldByPlan()).toBe(true)
    try {
      fixture.debugElement
        .query(By.css("app-auto-scroll-controls"))
        .triggerEventHandler("playerClosed")
      expect(held.heldByPlan()).toBe(false)
    } finally {
      plan.active.set(null)
    }
  })

  // Review: a day heard to its end left the hold, and with the control off
  // auto-scroll buttons came up.
  it.each([
    ["lets the day's hold go once it is heard out", "scroll", false],
    ["keeps the player when the day lets go still listening", "audio", true],
  ] as const)("%s", (_, mode, held) => {
    fixture.detectChanges()
    const player = TestBed.inject(PodcastPlayerService)
    const plan = TestBed.inject(Mais365Service)
    const reader = component as unknown as { heldByPlan: () => boolean }
    player.mode.set("audio")
    plan.active.set({ day: 2 } as NonNullable<ReturnType<typeof plan.active>>)
    try {
      expect(reader.heldByPlan()).toBe(true)
      plan.active.set(null)
      player.mode.set(mode)
      expect(reader.heldByPlan()).toBe(held)
    } finally {
      plan.active.set(null)
      player.mode.set("scroll")
    }
  })

  describe("Drawer Actions", () => {
    beforeEach(() => {
      fixture.detectChanges()
      component.bookDrawer = createSpyObj("MatDrawer", ["close", "toggle"])
      ;(component.bookDrawer.toggle as Mock).mockResolvedValue(undefined)
      ;(component.bookDrawer.close as Mock).mockResolvedValue(undefined)
    })

    it("openBookDrawer should toggle drawer", async () => {
      vi.useFakeTimers()
      component.openBookDrawer({ open: true })
      await vi.advanceTimersByTimeAsync(0)
      expect(component.bookDrawer.toggle).toHaveBeenCalled()
    })

    it("openChapterDrawer should open drawer with chapter mode", async () => {
      vi.useFakeTimers()
      component.showBooks = true
      component.openChapterDrawer({ open: true })
      await vi.advanceTimersByTimeAsync(0)
      expect(component.bookDrawer.close).toHaveBeenCalled()
      expect(component.showBooks).toBe(false)
      expect(component.bookDrawer.toggle).toHaveBeenCalled()
    })

    it("openChapterDrawer should just toggle drawer when showBooks is false", async () => {
      vi.useFakeTimers()
      component.showBooks = false
      component.openChapterDrawer({ open: true })
      await vi.advanceTimersByTimeAsync(0)
      expect(component.bookDrawer.toggle).toHaveBeenCalled()
      expect(component.bookDrawer.close).not.toHaveBeenCalled()
    })

    it("onBookSubmit should navigate to book and close drawer", () => {
      component.onBookSubmit({ bookId: "gen" })
      expect(routerSpy.navigate).toHaveBeenCalledWith(["/", "1-genesis", "1"])
      expect(component.bookDrawer.close).toHaveBeenCalled()
    })

    // Picking a book while auto-scroll played opened it partway down, still
    // scrolling; picking a chapter already stopped it.
    it("stops auto-scroll when another book is picked", () => {
      autoScrollServiceSpy.stop.mockClear()
      component.onBookSubmit({ bookId: "gen" })
      expect(autoScrollServiceSpy.stop).toHaveBeenCalled()

      autoScrollServiceSpy.stop.mockClear()
      component.goToPassage({ bookId: "gen", chapter: 3 })
      expect(autoScrollServiceSpy.stop).toHaveBeenCalled()
    })

    it("opens the pastoral index from the book list, in its own page", () => {
      component.goToPassage({ bookId: "indice" })

      expect(routerSpy.navigate).toHaveBeenCalledWith(["/indice"])
    })

    it("onBookSubmit opens chapter 1 even when the book has an introduction", () => {
      bookServiceSpy.findBook.mockReturnValue({
        ...(mockBooks[0] as unknown as Book),
        introduction: [{ type: "introParagraph", text: "intro" }],
      })

      component.onBookSubmit({ bookId: "gen" })

      expect(routerSpy.navigate).toHaveBeenCalledWith(["/", "1-genesis", "1"])
    })

    describe("a book chosen in the drawer's list", () => {
      const psalms = {
        id: "psa",
        name: "Salmos",
        urlAbrv: "salmos",
        chapterCount: 150,
      } as unknown as Book

      it("shows its chapters, and opens nothing yet", () => {
        bookServiceSpy.findBook.mockReturnValue(psalms)

        routerSpy.navigate.mockClear()
        component.onDrawerBookSubmit({ bookId: "psa" })

        expect(component.pickedBook).toBe(psalms)
        expect(component.pickedChapters).toHaveLength(150)
        expect(routerSpy.navigate).not.toHaveBeenCalled()
        expect(component.bookDrawer.close).not.toHaveBeenCalled()
      })

      it("opens a chapter of it, and closes the drawer", () => {
        bookServiceSpy.findBook.mockReturnValue(psalms)
        component.onDrawerBookSubmit({ bookId: "psa" })

        component.onPickedChapterSubmit({ chapterNumber: 23 })

        expect(routerSpy.navigate).toHaveBeenCalledWith([
          "/",
          "1-genesis",
          "23",
        ])
        expect(component.bookDrawer.close).toHaveBeenCalled()
      })

      it.each([
        ["a book of one chapter", { ...psalms, chapterCount: 1 }],
        ["an introduction", { ...psalms, introSlug: "intro-nt" }],
      ])("opens %s at once", (_, book) => {
        bookServiceSpy.findBook.mockReturnValue(book as unknown as Book)

        routerSpy.navigate.mockClear()
        component.onDrawerBookSubmit({ bookId: "psa" })

        expect(component.pickedBook).toBeUndefined()
        expect(routerSpy.navigate).toHaveBeenCalled()
        expect(component.bookDrawer.close).toHaveBeenCalled()
      })

      it("draws the book's name, its chapters and the way back", async () => {
        bookServiceSpy.findBook.mockReturnValue(psalms)
        component.onDrawerBookSubmit({ bookId: "psa" })
        fixture.detectChanges()
        await fixture.whenStable()
        fixture.detectChanges()

        const el: HTMLElement = fixture.nativeElement
        expect(el.querySelector(".picked-book-name")?.textContent).toContain(
          "Salmos",
        )
        // The children are unknown elements here: their bindings are the proof.
        const list = fixture.debugElement.query(By.css("chapter-selector"))
        expect(list.properties["chapters"]).toHaveLength(150)
        expect(list.properties["bookId"]).toBe("psa")
        expect(el.querySelector("book-selector")).toBeNull()
        expect(
          el.querySelector(".picked-book-back")?.getAttribute("aria-label"),
        ).toBe("Voltar aos livros")
      })

      it("goes back to the books on Escape, which keeps the drawer open", () => {
        bookServiceSpy.findBook.mockReturnValue(psalms)
        component.onDrawerBookSubmit({ bookId: "psa" })
        fixture.detectChanges()
        const keydown = new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        })
        const onDrawer = vi.fn()
        fixture.nativeElement
          .querySelector(".picked-book-panel")
          .parentElement.addEventListener("keydown", onDrawer)

        // From the chapter list, not only the bar above it.
        fixture.nativeElement
          .querySelector("chapter-selector")
          .dispatchEvent(keydown)
        fixture.detectChanges()

        expect(component.pickedBook).toBeUndefined()
        expect(keydown.defaultPrevented).toBe(true)
        // Not on to the drawer, which would close.
        expect(onDrawer).not.toHaveBeenCalled()
        expect(
          fixture.nativeElement.querySelector("book-selector"),
        ).not.toBeNull()
      })
    })

    it("onChapterSubmit should navigate to chapter and close drawer", () => {
      component.onChapterSubmit({ chapterNumber: 5 })
      expect(routerSpy.navigate).toHaveBeenCalledWith(["1-genesis", "5"])
      expect(component.bookDrawer.close).toHaveBeenCalled()
    })

    it("should close and reopen drawer when showBooks is false for openBookDrawer", async () => {
      vi.useFakeTimers()
      component.showBooks = false
      component.openBookDrawer({ open: true })
      await vi.advanceTimersByTimeAsync(0)
      await vi.advanceTimersByTimeAsync(0)
      expect(component.bookDrawer.close).toHaveBeenCalled()
      expect(component.bookDrawer.toggle).toHaveBeenCalled()
      expect(component.showBooks).toBe(true)
    })

    it("should close and reopen drawer when showBooks is true for openChapterDrawer", async () => {
      vi.useFakeTimers()
      component.showBooks = true
      component.openChapterDrawer({ open: true })
      await vi.advanceTimersByTimeAsync(0)
      await vi.advanceTimersByTimeAsync(0)
      expect(component.bookDrawer.close).toHaveBeenCalled()
      expect(component.bookDrawer.toggle).toHaveBeenCalled()
      expect(component.showBooks).toBe(false)
    })

    it("dismissBookDrawer should close drawer directly", () => {
      component.dismissBookDrawer()
      expect(component.bookDrawer.close).toHaveBeenCalled()
    })
  })

  // A book chosen on /livros opens with its chapters to choose from.
  describe("arriving from the book index", () => {
    const arrive = async (info?: string, override?: () => void) => {
      TestBed.resetTestingModule()
      override?.()
      await setUpTestBed({ imports: [MatSidenavModule] })
      navigationInFlight.set({ extras: { info } } as unknown as Navigation)
      const reader = TestBed.createComponent(BibleReaderComponent)
      reader.detectChanges()
      navigationInFlight.set(null)
      await reader.whenStable()
      return reader.componentInstance
    }

    // The drawer focuses its close button as it opens: the list takes over.
    it("puts the focus on the chapters once the drawer is open", async () => {
      const focus = vi.spyOn(
        BibleReaderComponent.prototype as unknown as {
          focusInDrawer(selector: string): void
        },
        "focusInDrawer",
      )
      await arrive(CHOOSE_CHAPTER)

      // Once as the list is drawn, once after the drawer's own focus.
      await vi.waitFor(() => expect(focus).toHaveBeenCalledTimes(2))
    })

    // Its chunk on the way, the one-column drawer is still there, and goes.
    it("opens no list where study mode is coming", async () => {
      const { innerWidth, innerHeight } = window
      await page.viewport(1400, 800)
      try {
        preferencesServiceSpy.getStudyMode.mockReturnValue(true)
        const reader = await arrive(CHOOSE_CHAPTER, () =>
          TestBed.overrideProvider(STUDY_CHUNK, {
            useValue: () => new Promise(() => {}),
          }),
        )
        await new Promise((done) => setTimeout(done, 50))

        expect(reader.pickedBook).toBeUndefined()
        expect(reader.bookDrawer.opened).toBe(false)
      } finally {
        await page.viewport(innerWidth, innerHeight)
      }
    })

    it("lists the book's chapters, over chapter 1", async () => {
      const reader = await arrive(CHOOSE_CHAPTER)

      await vi.waitFor(() => expect(reader.bookDrawer.opened).toBe(true))
      expect(reader.pickedBook?.id).toBe("gen")
      expect(reader.chapterNumber).toBe(1)
    })

    // A reload, Back, or any other link.
    it("leaves the list closed otherwise", async () => {
      const reader = await arrive()

      expect(reader.bookDrawer.opened).toBe(false)
      expect(reader.pickedBook).toBeUndefined()
    })
  })

  describe("study mode", () => {
    /** The chunk study mode is drawn with, arriving or failing when a spec says. */
    let arrive: () => void
    let fail: () => void

    /** The service as the browser has it once the window is measured: wide, and asked for. */
    function askForStudyMode(): StudyModeService {
      const study = TestBed.inject(StudyModeService)
      ;(study as unknown as { widthQuery: { matches: boolean } }).widthQuery = {
        matches: true,
      }
      study.refreshAvailability()
      study.setEnabled(true)
      return study
    }

    /** Asked for, and its chunk here: study mode is the layout. */
    async function turnStudyModeOn(): Promise<void> {
      const study = askForStudyMode()
      TestBed.tick()
      arrive()
      await vi.waitFor(() => {
        TestBed.tick()
        expect(study.shown()).toBe(true)
      })
    }

    beforeEach(async () => {
      // Its blocks wait to be told: what loads, and when, is the thing under test.
      TestBed.resetTestingModule()
      await setUpTestBed({ deferBlockBehavior: DeferBlockBehavior.Manual })
      TestBed.overrideProvider(STUDY_CHUNK, {
        useValue: () =>
          new Promise<void>((resolve, reject) => {
            arrive = resolve
            fail = () => reject(new Error("Failed to fetch"))
          }),
      })
      fixture = TestBed.createComponent(BibleReaderComponent)
      component = fixture.componentInstance
    })

    // The reading layout is what everyone gets until they ask for more.
    it("is the reading layout, and loads nothing of study mode, until it is asked for", async () => {
      fixture.detectChanges()
      await fixture.whenStable()

      expect(component.studyModeActive).toBe(false)
      expect(
        fixture.nativeElement.querySelector("mat-drawer-container"),
      ).not.toBeNull()
      expect(await fixture.getDeferBlocks()).toHaveLength(0)
    })

    // Lazy: the layout is behind a @defer, so its chunk is fetched only now.
    it("opens the three columns behind a defer block, and puts the reader's text in them", async () => {
      fixture.detectChanges()
      await fixture.whenStable()
      await turnStudyModeOn()
      fixture.detectChanges()

      // The columns and the trail in the header's row: two chunks, neither loaded.
      const blocks = await fixture.getDeferBlocks()
      expect(blocks).toHaveLength(2)
      // The header's comes first in the template.
      const block = blocks[1]
      expect(component.studyModeActive).toBe(true)
      expect(
        fixture.nativeElement.querySelector("mat-drawer-container"),
      ).toBeNull()
      expect(fixture.nativeElement.querySelector("study-layout")).toBeNull()

      await block.render(DeferBlockState.Complete)

      const layout = fixture.nativeElement.querySelector("study-layout")
      expect(layout).not.toBeNull()
      expect(
        layout.querySelector("#bookContainer, [class~='bookBlock']"),
      ).not.toBeNull()
      // Study mode's chrome row has its own ‹ ›: no arrows over the text.
      expect(
        fixture.nativeElement.querySelector(".floating-nav-button"),
      ).toBeNull()
    })

    // The plain reader's text is the page's main; so is this one.
    it("marks the text in the columns as the page's main", async () => {
      fixture.detectChanges()
      await fixture.whenStable()
      await turnStudyModeOn()
      fixture.detectChanges()
      const blocks = await fixture.getDeferBlocks()
      await blocks[1].render(DeferBlockState.Complete)

      const main = fixture.nativeElement.querySelectorAll(
        "study-layout [role='main']",
      )

      expect(main).toHaveLength(1)
      expect(main[0].querySelector(".chapterBlock")).not.toBeNull()
    })

    describe("the player", () => {
      const controls = () => {
        ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
        fixture.detectChanges()
        return fixture.debugElement.query(
          By.css("study-layout > app-auto-scroll-controls"),
        )
      }
      const player = () => TestBed.inject(PodcastPlayerService)

      /** Study mode on screen, its columns drawn. */
      async function drawColumns(): Promise<void> {
        await turnStudyModeOn()
        fixture.detectChanges()
        const blocks = await fixture.getDeferBlocks()
        await blocks[1].render(DeferBlockState.Complete)
        // The layout is a bare element in these specs: it stands for its pane.
        fixture.nativeElement
          .querySelector("study-layout")
          .classList.add("study-pane")
        // The pass that finds it, as the layout's `ready` brings.
        controls()
      }

      beforeEach(() => {
        setAutoScrollPreference(component, false)
        vi.spyOn(player(), "episodesFor").mockReturnValue(
          of([{ day: 3, title: "Dia 3", url: "u", start: 0, end: 10 }]),
        )
      })

      afterEach(() => {
        TestBed.inject(Mais365Service).active.set(null)
        player().mode.set("scroll")
        player().playing.set(false)
        player().closedInPages.set(false)
      })

      // «Ouvir este capítulo» played nothing there: no player was drawn.
      it("opens under the text, told of the chapter it plays, and closes", async () => {
        fixture.detectChanges()
        await fixture.whenStable()
        await drawColumns()
        const reader = component as unknown as {
          menuListening: () => boolean | null
        }
        expect(reader.menuListening()).toBe(false)
        expect(controls()).toBeNull()

        component.toggleListening()
        fixture.detectChanges()

        const chapter = component.chapter as Chapter
        const opened = controls().nativeElement
        expect(opened.inColumn).toBe(true)
        expect(opened.scrollElement).toBe(
          fixture.nativeElement.querySelector(".study-pane"),
        )
        expect(opened.bookId).toBe(chapter.bookId)
        expect(opened.chapter).toBe(chapter.number)
        expect(opened.chapterCount).toBe(component.book.chapterCount)
        expect(reader.menuListening()).toBe(true)

        component.toggleListening()
        fixture.detectChanges()

        expect(controls()).toBeNull()
      })

      it("marks the verse being read, and turns the chapter for ⏮ ⏭", async () => {
        fixture.detectChanges()
        await fixture.whenStable()
        await drawColumns()
        component.chapter = {
          ...(component.chapter as Chapter),
          verses: [{ number: 1, text: [] }],
        } as unknown as Chapter
        component.toggleListening()
        controls()
        const verse = fixture.nativeElement.querySelector(
          "study-layout verse",
        ) as HTMLElement

        controls().triggerEventHandler("readingVerse", Number(verse.id))
        controls()
        expect(verse.classList).toContain("verse-reading")

        const next = vi.spyOn(component, "goToNextChapter").mockReturnValue()
        const previous = vi
          .spyOn(component, "goToPreviousChapter")
          .mockReturnValue()
        controls().triggerEventHandler("chapterStep", 1)
        controls().triggerEventHandler("chapterStep", -1)
        expect(next).toHaveBeenCalledTimes(1)
        expect(previous).toHaveBeenCalledWith(true)
      })

      it("carries a chapter already playing into the columns", async () => {
        fixture.detectChanges()
        await fixture.whenStable()
        component.toggleListening()
        player().playing.set(true)
        const pause = vi.spyOn(player(), "pause")
        const stop = vi.spyOn(player(), "stop")
        fixture.detectChanges()

        await drawColumns()

        expect(controls()).not.toBeNull()
        expect(pause).not.toHaveBeenCalled()
        expect(stop).not.toHaveBeenCalled()
      })

      // A day under way had no player there, auto-scroll's preference being off.
      it("keeps a +365 day's in the columns, and lets it go on ✕", async () => {
        fixture.detectChanges()
        await fixture.whenStable()
        const episode = {
          day: 2,
          title: "Dia 2",
          url: "d2",
          start: 0,
          end: 300,
        }
        player().current.set(episode)
        TestBed.inject(Mais365Service).active.set({
          day: 2,
          title: "A queda",
          theme: "A queda",
          url: "d2",
          duration: 1466,
          readings: [
            { bookId: "gen", bookName: "Génesis", chapter: 3, episode },
          ],
          reflection: 900,
        })
        await drawColumns()

        expect(controls()).not.toBeNull()
        controls().triggerEventHandler("playerClosed")

        const held = component as unknown as { heldByPlan: () => boolean }
        expect(held.heldByPlan()).toBe(false)
      })
    })

    // The columns were projected inside the @defer, so the page was empty while
    // the chunk came (a second on a slow link) and for good if it never did.
    it("keeps the one-column chapter until the chunk has arrived", async () => {
      fixture.detectChanges()
      await fixture.whenStable()

      const study = askForStudyMode()
      fixture.detectChanges()

      expect(study.active()).toBe(true)
      expect(component.studyModeActive).toBe(false)
      expect(
        fixture.nativeElement.querySelector("mat-drawer-container"),
      ).not.toBeNull()
      expect(await fixture.getDeferBlocks()).toHaveLength(0)

      arrive()
      await vi.waitFor(() => {
        TestBed.tick()
        expect(component.studyModeActive).toBe(true)
      })
      fixture.detectChanges()

      expect(
        fixture.nativeElement.querySelector("mat-drawer-container"),
      ).toBeNull()
    })

    it("opens the chapter list arrived at once the chunk has failed", async () => {
      fixture.detectChanges()
      await fixture.whenStable()
      const study = askForStudyMode()
      TestBed.tick()
      fail()
      await vi.waitFor(() => expect(study.failed()).toBe(true))

      const open = vi.fn().mockResolvedValue(undefined)
      component.bookDrawer = { open } as unknown as typeof component.bookDrawer
      ;(component as unknown as { listChapters(): void }).listChapters()
      fixture.detectChanges()
      await fixture.whenStable()

      expect(open).toHaveBeenCalled()
    })

    it("forgets the book chosen in the drawer study mode replaces", async () => {
      fixture.detectChanges()
      await fixture.whenStable()
      component.pickedBook = component.book

      await turnStudyModeOn()

      expect(component.pickedBook).toBeUndefined()
    })

    it("stays the one-column chapter when the chunk cannot be fetched", async () => {
      fixture.detectChanges()
      await fixture.whenStable()
      const study = askForStudyMode()
      TestBed.tick()

      fail()
      await vi.waitFor(() =>
        expect(snackBarSpy.open).toHaveBeenCalledWith(
          "Não foi possível abrir o modo de estudo",
          expect.anything(),
          expect.anything(),
        ),
      )
      fixture.detectChanges()

      expect(study.enabled()).toBe(true)
      expect(component.studyModeActive).toBe(false)
      expect(
        fixture.nativeElement.querySelector("mat-drawer-container"),
      ).not.toBeNull()
    })

    // Study mode always scrolls: the panel follows the scroll position.
    it("scrolls whatever the reading layout's view mode is", async () => {
      fixture.detectChanges()
      await fixture.whenStable()
      component.viewMode = "paged"
      expect(component.effectiveViewMode).toBe("paged")

      await turnStudyModeOn()

      expect(component.effectiveViewMode).toBe("scrolling")
    })

    // Auto-scroll's controls follow the text: where the apps page they are away
    // (the website's pages keep the +365 player), and study mode scrolls
    // whatever the stored view mode says.
    it("shows auto-scroll's controls where the text scrolls, study mode's included", async () => {
      fixture.detectChanges()
      await fixture.whenStable()
      setAutoScrollPreference(component, true)
      component.viewMode = "paged"
      component["nativeChrome"] = { enabled: true } as never
      expect(component.showAutoScrollControls).toBe(false)

      await turnStudyModeOn()

      expect(component.showAutoScrollControls).toBe(true)
    })

    // The About page and the index are the app's own pages, not scripture.
    it("is not the layout of the About page", async () => {
      fixture.detectChanges()
      await fixture.whenStable()
      await turnStudyModeOn()
      expect(component.studyModeActive).toBe(true)

      component.book = { ...component.book, id: "about" } as Book

      expect(component.studyModeActive).toBe(false)
    })

    // The rail picks books and chapters where the drawer is not even rendered.
    it("opens a book or a chapter from the rail, which has no drawer to close", async () => {
      fixture.detectChanges()
      await fixture.whenStable()
      await turnStudyModeOn()
      fixture.detectChanges()
      expect(component.bookDrawer).toBeUndefined()

      expect(() => component.onBookSubmit({ bookId: "gen" })).not.toThrow()
      expect(() =>
        component.onChapterSubmit({ chapterNumber: 2 }),
      ).not.toThrow()
      expect(routerSpy.navigate).toHaveBeenCalled()
    })

    // The view-mode switch is hidden in study mode: it could only change what is saved.
    it("leaves the saved view mode alone while it is on", async () => {
      fixture.detectChanges()
      await fixture.whenStable()
      await turnStudyModeOn()

      component.onToggleViewMode()

      expect(preferencesServiceSpy.setViewMode).not.toHaveBeenCalled()
    })
  })

  describe("View and Settings toggles", () => {
    beforeEach(() => {
      fixture.detectChanges()
    })

    it("toggleAutoScrollControlsVisibility should toggle and save state", () => {
      setAutoScrollPreference(component, false)
      component.toggleAutoScrollControlsVisibility()
      expect(component.showAutoScrollControls).toBe(true)
      expect(
        preferencesServiceSpy.setAutoScrollControlsVisible,
      ).toHaveBeenCalledWith(true)
    })

    it("onToggleViewMode should toggle mode and save state", () => {
      component.viewMode = "scrolling"
      component.onToggleViewMode()
      expect(component.viewMode).toBe("paged")
      expect(preferencesServiceSpy.setViewMode).toHaveBeenCalledWith("paged")
      expect(component.showAutoScrollControls).toBe(false)
    })

    // Pages don't scroll, but the control plays +365 there (its «Ouvir» only).
    it("keeps the control through the pages, stopping the scroll", () => {
      component.toggleAutoScrollControlsVisibility()

      component.onToggleViewMode()
      expect(component.showAutoScrollControls).toBe(true)
      expect(autoScrollServiceSpy.stop).toHaveBeenCalled()
      component.onToggleViewMode()
      expect(component.showAutoScrollControls).toBe(true)
    })

    // Review: the menu's «Ouvir» lost its episode on a turn of the view.
    it("keeps the menu's «Ouvir» playing through a change of view", () => {
      const player = TestBed.inject(PodcastPlayerService)
      const stop = vi.spyOn(player, "stop").mockImplementation(() => {})
      const pause = vi.spyOn(player, "pause").mockImplementation(() => {})
      setAutoScrollPreference(component, false)
      player.mode.set("audio")
      try {
        component.onToggleViewMode()
        component.onToggleViewMode()
        expect(stop).not.toHaveBeenCalled()
        expect(pause).not.toHaveBeenCalled()
      } finally {
        player.mode.set("scroll")
      }
    })

    // «Texto contínuo» closed the pages' own player: scrolling shows it only
    // in «audio» mode, which the pages' player never set.
    for (const native of [true, false]) {
      // The web's pages show no player with the control hidden.
      for (const controls of native ? [true, false] : [true]) {
        it(`keeps the pages' player through «Texto contínuo» (native ${native}, controls ${controls})`, () => {
          Object.assign(TestBed.inject(NativeChromeService), {
            enabled: native,
          })
          const player = TestBed.inject(PodcastPlayerService)
          player.closedInPages.set(false)
          const stop = vi.spyOn(player, "stop").mockImplementation(() => {})
          const pause = vi.spyOn(player, "pause").mockImplementation(() => {})
          component.chapter = {
            bookId: "exo",
            number: 1,
            verses: [],
          } as Chapter
          component.viewMode = "paged"
          setAutoScrollPreference(component, controls)
          component["chapterAudio"].set(true)

          component.onToggleViewMode()
          expect(player.mode()).toBe("audio")
          expect(stop).not.toHaveBeenCalled()
          expect(pause).not.toHaveBeenCalled()

          component.onToggleViewMode()
          expect(player.mode()).toBe("audio")
          expect(stop).not.toHaveBeenCalled()
          player.mode.set("scroll")
        })
      }
    }

    // iOS Duo: closed in «Texto contínuo» (✕ or the 🎧), the player came back
    // on switching to «Página a página». Closed stays closed until asked for.
    it("keeps the player closed in scrolling shut when switching to pages", () => {
      Object.assign(TestBed.inject(NativeChromeService), { enabled: true })
      const player = TestBed.inject(PodcastPlayerService)
      player.setClosedInPages(false)
      component.chapter = { bookId: "exo", number: 1, verses: [] } as Chapter
      component["chapterAudio"].set(true)
      component.viewMode = "scrolling"

      component.onPlayerClosed()
      component.onToggleViewMode()

      expect(component.viewMode).toBe("paged")
      expect(component["nativePagedPlayer"]()).toBe(false)
      player.setClosedInPages(false)
    })

    // The apps' native bar has no +365 mode: in pages it could only offer
    // auto-scroll, and their menu can't hide it there.
    it("keeps the apps' native bar out of the pages", () => {
      Object.assign(TestBed.inject(NativeChromeService), { enabled: true })
      component.toggleAutoScrollControlsVisibility()

      component.onToggleViewMode()
      expect(component.showAutoScrollControls).toBe(false)
      component.onToggleViewMode()
      expect(component.showAutoScrollControls).toBe(true)
    })

    // The control unmounted with the audio playing on and no way to pause it.
    // Review: stopped, the pages' own player came up with the chapter gone.
    // Review: from scrolling the apps hadn't asked for the chapter's audio,
    // and the toggle paused it before the pages' player could show.
    const toPages = (answer: Subject<ChapterEpisode[]>) => {
      Object.assign(TestBed.inject(NativeChromeService), { enabled: true })
      component.toggleAutoScrollControlsVisibility()
      component.chapter = { bookId: "exo", number: 1, verses: [] } as Chapter
      const player = TestBed.inject(PodcastPlayerService)
      player.closedInPages.set(false)
      vi.spyOn(player, "episodesFor").mockReturnValue(answer)
      const stop = vi.spyOn(player, "stop")
      const pause = vi.spyOn(player, "pause")
      component.onToggleViewMode()
      return { stop, pause }
    }

    it("keeps a chapter's audio for the apps' pages' own player", () => {
      const answer = new Subject<ChapterEpisode[]>()
      const { stop, pause } = toPages(answer)
      // Not known yet: nothing paused.
      expect(pause).not.toHaveBeenCalled()
      answer.next([{ day: 3, title: "Dia 3", url: "u", start: 0, end: 10 }])
      expect(stop).not.toHaveBeenCalled()
      expect(pause).not.toHaveBeenCalled()
    })

    // Review: answered after turning back to scrolling, it paused the audio
    // under the control there.
    it("leaves the audio alone when the answer comes back in scrolling", () => {
      const answer = new Subject<ChapterEpisode[]>()
      const { stop, pause } = toPages(answer)
      component.onToggleViewMode()
      answer.next([])
      expect(pause).not.toHaveBeenCalled()
      expect(stop).not.toHaveBeenCalled()
    })

    // Blind playtest: an opened chapter didn't scroll with the keyboard
    // until a note was tabbed to; focus had dropped to the page.
    it("gives the text focus the page lost on opening a chapter", () => {
      const text = document.body.appendChild(document.createElement("div"))
      component.drawerContent = new ElementRef(text)
      component.chapter = { bookId: "exo", number: 1, verses: [] } as Chapter
      ;(document.activeElement as HTMLElement | null)?.blur()
      component["focusTextIfLost"]()
      expect(document.activeElement).toBe(text)
      text.remove()
    })

    it("leaves focus for the player on a chapter a +365 day turned to", () => {
      const text = document.body.appendChild(document.createElement("div"))
      component.drawerContent = new ElementRef(text)
      component.chapter = { bookId: "exo", number: 1, verses: [] } as Chapter
      TestBed.inject(PodcastPlayerService).throughEpisode.set(true)
      TestBed.inject(Mais365Service).active.set({
        day: 3,
        title: "T",
        theme: "T",
        url: "u",
        duration: 100,
        readings: [
          {
            bookId: "exo",
            bookName: "Êxodo",
            chapter: 1,
            episode: { day: 3, title: "Dia 3", url: "u", start: 0, end: 10 },
          },
        ],
        reflection: 90,
      })
      ;(document.activeElement as HTMLElement | null)?.blur()
      component["focusTextIfLost"]()
      expect(document.activeElement).not.toBe(text)
      text.remove()
    })

    it("pauses a chapter's audio in the apps' pages when their player won't show", () => {
      const answer = new Subject<ChapterEpisode[]>()
      const { stop, pause } = toPages(answer)
      expect(pause).not.toHaveBeenCalled()
      answer.next([])
      expect(pause).toHaveBeenCalled()
      expect(stop).not.toHaveBeenCalled()
    })

    it("onToggleViewMode should switch back to scrolling mode", async () => {
      vi.useFakeTimers()
      component.viewMode = "paged"
      component.onToggleViewMode()
      expect(component.viewMode).toBe("scrolling")
      expect(preferencesServiceSpy.setViewMode).toHaveBeenCalledWith(
        "scrolling",
      )
    })
  })

  // Study mode swaps the element that scrolls: the verse being read had to be
  // put back, in the layout the reader arrived in and in the one they left.
  describe("the verse being read, across study mode", () => {
    /** Stands in for the layout: a scroller of its own, which says when it is drawn. */
    @Component({
      selector: "study-layout",
      template: `<div class="study-pane" style="height: 300px; overflow: auto"><ng-content /></div>`,
    })
    class StubLayout {
      readonly ready = output<void>()
    }

    /** A verse several lines tall. */
    @Component({
      selector: "verse",
      template: `{{ data().number }} {{ "Palavra ".repeat(60) }}`,
      host: { style: "display: block" },
    })
    class StubVerse {
      readonly data = input.required<{ number: number }>()
      readonly nextVerseStartsWithQuote = input(false)
    }

    let host: HTMLElement
    let study: StudyModeService

    beforeEach(async () => {
      TestBed.resetTestingModule()
      await setUpTestBed({
        imports: [MatSidenavModule, StubLayout, StubVerse],
      })
      TestBed.overrideProvider(STUDY_CHUNK, {
        useValue: () => Promise.resolve(),
      })
      fixture = TestBed.createComponent(BibleReaderComponent, {
        inferTagName: true,
      })
      component = fixture.componentInstance
      const verses = Array.from({ length: 40 }, (_, i) => ({
        bookId: "gen",
        chapterNumber: 1,
        number: i + 1,
        text: [],
      }))
      apiServiceSpy.getChapter.mockReturnValue(
        of({ ...mockChapter, verses } as unknown as Chapter),
      )
      fixture.detectChanges()
      await fixture.whenStable()
      host = fixture.nativeElement as HTMLElement
      study = TestBed.inject(StudyModeService)
    })

    const verse = (id: number) =>
      host.querySelector(`verse[id="${id}"]`) as HTMLElement
    const drawer = () => host.querySelector("mat-drawer-content") as HTMLElement
    const pane = () => host.querySelector(".study-pane") as HTMLElement
    /** Whether the verse's first line is at the top of the scroller, give or take a line. */
    const atTop = (id: number, scroller: HTMLElement) =>
      Math.abs(
        verse(id).getClientRects()[0].top -
          scroller.getBoundingClientRect().top,
      ) < 40

    async function settle(): Promise<void> {
      for (let pass = 0; pass < 4; pass++) {
        TestBed.tick()
        fixture.detectChanges()
        await fixture.whenStable()
      }
    }

    /** The layout says it is drawn, as its first frame is. */
    const layoutReady = () =>
      fixture.debugElement
        .query(By.directive(StubLayout))
        .componentInstance.ready.emit()

    async function turnStudyMode(on: boolean): Promise<void> {
      if (on) {
        ;(study as unknown as { widthQuery: unknown }).widthQuery = {
          matches: true,
        }
        study.refreshAvailability()
      }
      study.setEnabled(on)
      await settle()
    }

    it("is put back at the top when study mode comes up", async () => {
      verse(20).scrollIntoView({ block: "start" })
      expect(atTop(20, drawer())).toBe(true)

      await turnStudyMode(true)
      layoutReady()

      expect(pane()).not.toBeNull()
      expect(pane().scrollTop).toBeGreaterThan(0)
      expect(atTop(20, pane())).toBe(true)
    })

    it("is put back at the top when study mode goes", async () => {
      await turnStudyMode(true)
      layoutReady()
      verse(25).scrollIntoView({ block: "start" })
      expect(atTop(25, pane())).toBe(true)

      await turnStudyMode(false)

      expect(pane()).toBeNull()
      expect(drawer().scrollTop).toBeGreaterThan(0)
      expect(atTop(25, drawer())).toBe(true)
    })

    // A page starts before the verse put on it: noted anew at each switch,
    // the place walked back through the chapter.
    it("comes back to the same verse, the window narrowed and widened again", async () => {
      await turnStudyMode(true)
      layoutReady()
      verse(25).scrollIntoView({ block: "start" })
      await turnStudyMode(false)
      // As a page's start would read, with verse 25 still on it.
      verse(24).scrollIntoView({ block: "start" })

      await turnStudyMode(true)
      layoutReady()

      expect(atTop(25, pane())).toBe(true)
    })

    // The old columns are squeezed by the time the switch is heard of.
    it("keeps the verse read before the window narrowed, not after", async () => {
      await turnStudyMode(true)
      layoutReady()
      verse(25).scrollIntoView({ block: "start" })
      await new Promise((resolve) => setTimeout(resolve, NOTE_MS + 100))
      vi.spyOn(window, "innerWidth", "get").mockReturnValue(390)
      pane().style.width = "120px"
      expect(atTop(25, pane())).toBe(false)

      await turnStudyMode(false)

      expect(atTop(25, drawer())).toBe(true)
    })

    it("forgets that verse once study mode is off and the text scrolls", async () => {
      const rest = () =>
        new Promise((resolve) => setTimeout(resolve, NOTE_MS + 100))
      await turnStudyMode(true)
      layoutReady()
      verse(25).scrollIntoView({ block: "start" })
      await rest()
      await turnStudyMode(false)
      await rest()
      verse(10).scrollIntoView({ block: "start" })
      await rest()
      vi.spyOn(window, "innerWidth", "get").mockReturnValue(1100)

      await turnStudyMode(true)
      layoutReady()

      expect(atTop(10, pane())).toBe(true)
    })

    it("takes a small scroll back as where the reader is", async () => {
      await turnStudyMode(true)
      layoutReady()
      verse(25).scrollIntoView({ block: "start" })
      await turnStudyMode(false)
      drawer().dispatchEvent(new WheelEvent("wheel", { bubbles: true }))
      // Verse 25 still on screen.
      verse(24).scrollIntoView({ block: "start" })

      await turnStudyMode(true)
      layoutReady()

      expect(atTop(24, pane())).toBe(true)
    })

    it.each([
      new KeyboardEvent("keydown", { key: "-", ctrlKey: true }),
      new KeyboardEvent("keydown", { key: "Shift" }),
      new WheelEvent("wheel", { metaKey: true }),
    ])("keeps the verse through a zoom's $type", async (event) => {
      await turnStudyMode(true)
      layoutReady()
      verse(25).scrollIntoView({ block: "start" })
      await turnStudyMode(false)
      document.dispatchEvent(event)
      verse(24).scrollIntoView({ block: "start" })

      await turnStudyMode(true)
      layoutReady()

      expect(atTop(25, pane())).toBe(true)
    })

    it("forgets the verse as Back resumes elsewhere in the chapter", async () => {
      await turnStudyMode(true)
      layoutReady()
      verse(25).scrollIntoView({ block: "start" })
      await turnStudyMode(false)
      const resumed = component as unknown as {
        resumeAt(verse: number): void
        resuming?: number
      }
      resumed.resumeAt(20)
      await settle()
      // Its scroll, stubbed here, has got there.
      resumed.resuming = undefined
      verse(24).scrollIntoView({ block: "start" })

      await turnStudyMode(true)
      layoutReady()

      expect(atTop(24, pane())).toBe(true)
    })

    it("comes back to where the reader moved to in between", async () => {
      await turnStudyMode(true)
      layoutReady()
      verse(25).scrollIntoView({ block: "start" })
      await turnStudyMode(false)
      verse(10).scrollIntoView({ block: "start" })

      await turnStudyMode(true)
      layoutReady()

      expect(atTop(10, pane())).toBe(true)
    })
  })

  // Reopened, the app showed the chapter from its top, wherever the reader was.
  describe("reopening at the verse being read", () => {
    @Component({
      selector: "verse",
      template: `{{ data().number }} {{ "Palavra ".repeat(60) }}`,
      host: { style: "display: block" },
    })
    class StubVerse {
      readonly data = input.required<{ number: number }>()
      readonly nextVerseStartsWithQuote = input(false)
    }
    @Component({
      selector: "study-layout",
      template: `<div class="study-pane" style="height: 300px; overflow: auto"><ng-content /></div>`,
    })
    class StubLayout {
      readonly ready = output<void>()
    }

    let host: HTMLElement
    const route = () =>
      (
        routerSpy as unknown as {
          routerState: {
            snapshot: {
              root: { firstChild: { params: object; queryParams: object } }
            }
          }
        }
      ).routerState.snapshot.root.firstChild
    const verse = (id: number) =>
      host.querySelector(`verse[id="${id}"]`) as HTMLElement
    const drawer = () => host.querySelector("mat-drawer-content") as HTMLElement
    const fromTop = (id: number, scroller: HTMLElement) =>
      Math.abs(
        verse(id).getClientRects()[0].top -
          scroller.getBoundingClientRect().top,
      )

    /** The reader, built during a navigation with `info`, and drawn after it. */
    async function open(
      info?: unknown,
      before?: () => Promise<void>,
      trigger?: Navigation["trigger"],
      imports: unknown[] = [],
    ): Promise<void> {
      TestBed.resetTestingModule()
      await setUpTestBed({
        imports: [
          MatSidenavModule,
          PagedNavigationDirective,
          StubVerse,
          StubLayout,
          ...imports,
        ],
      })
      TestBed.overrideProvider(STUDY_CHUNK, {
        useValue: () => Promise.resolve(),
      })
      await before?.()
      navigationInFlight.set({ extras: { info }, trigger } as Navigation)
      fixture = TestBed.createComponent(BibleReaderComponent, {
        inferTagName: true,
      })
      navigationInFlight.set(null)
      component = fixture.componentInstance
      fixture.detectChanges()
      await fixture.whenStable()
      host = fixture.nativeElement
    }

    beforeEach(() => {
      preferencesServiceSpy.getLastBookId.mockReturnValue("gen")
      preferencesServiceSpy.getLastChapterNumber.mockReturnValue(1)
      preferencesServiceSpy.getLastVerse.mockReturnValue(20)
      const verses = Array.from({ length: 40 }, (_, i) => ({
        bookId: "gen",
        chapterNumber: 1,
        number: i + 1,
        text: [],
      }))
      apiServiceSpy.getChapter.mockReturnValue(
        of({ ...mockChapter, verses } as unknown as Chapter),
      )
      // The real one waits a moment, then brings the verse into view.
      animationServiceSpy.scrollToVerseElement.mockImplementation(
        (block, _container, id, _end, _highlight, _bottom, bring) => {
          const element = block?.querySelector<HTMLElement>(`[id="${id}"]`)
          if (element) bring?.(element)
        },
      )
    })

    // «/isaias/8?…» is rewritten to «/is/8», which dropped what it was.
    it("keeps a link a link when the address is rewritten", async () => {
      await open(OPENED_LINK)

      expect(routerSpy.navigate.mock.lastCall?.[1]).toMatchObject({
        replaceUrl: true,
        info: OPENED_LINK,
      })
    })

    it("opens at the verse, at the top and unmarked", async () => {
      await open(RESUME_READING)

      expect(fromTop(20, drawer())).toBeLessThan(40)
      expect(animationServiceSpy.scrollToVerseElement.mock.lastCall?.[4]).toBe(
        false,
      )
      expect(preferencesServiceSpy.setLastVerse).toHaveBeenLastCalledWith(20)
    })

    // Its text has no verses: force-quit, it opened at its top again.
    it("notes the paragraph being read of an introduction, and opens there", async () => {
      const paragraph = (id: number) =>
        host.querySelector(`.intro-block[id="${id}"]`) as HTMLElement
      const introduction = Array.from({ length: 40 }, (_, i) => ({
        type: "introParagraph",
        text: `${i + 1} ${"palavra ".repeat(60)}`,
      }))
      bookServiceSpy.findBook.mockReturnValue({
        ...mockBooks[0],
        introduction,
      } as unknown as Book)
      bookServiceSpy.parseChapterUrlSegment.mockReturnValue(0)
      preferencesServiceSpy.getLastChapterNumber.mockReturnValue(0)
      preferencesServiceSpy.getLastVerse.mockReturnValue(null)
      await open(RESUME_READING, undefined, undefined, [BookIntroComponent])
      drawer().scrollTop +=
        paragraph(12).getBoundingClientRect().top -
        drawer().getBoundingClientRect().top
      window.dispatchEvent(new Event("pagehide"))
      expect(preferencesServiceSpy.setLastVerse).toHaveBeenLastCalledWith(12)

      preferencesServiceSpy.getLastVerse.mockReturnValue(12)
      await open(RESUME_READING, undefined, undefined, [BookIntroComponent])

      expect(
        Math.abs(
          paragraph(12).getBoundingClientRect().top -
            drawer().getBoundingClientRect().top,
        ),
      ).toBeLessThan(2)
      expect(preferencesServiceSpy.setLastVerse).toHaveBeenLastCalledWith(12)
    })

    it("keeps an introduction's paragraph while the page has yet to reach it", async () => {
      bookServiceSpy.findBook.mockReturnValue({
        ...mockBooks[0],
        introduction: Array.from({ length: 40 }, () => ({
          type: "introParagraph",
          text: "palavra",
        })),
      } as unknown as Book)
      bookServiceSpy.parseChapterUrlSegment.mockReturnValue(0)
      preferencesServiceSpy.getLastChapterNumber.mockReturnValue(0)
      preferencesServiceSpy.getLastVerse.mockReturnValue(12)
      // The real one's wait has not ended.
      animationServiceSpy.scrollToVerseElement.mockImplementation(() => {})
      await open(RESUME_READING, undefined, undefined, [BookIntroComponent])
      preferencesServiceSpy.setLastVerse.mockClear()

      window.dispatchEvent(new Event("pagehide"))

      expect(preferencesServiceSpy.setLastVerse).not.toHaveBeenCalled()
    })

    it("opens at the verse's page in page view", async () => {
      preferencesServiceSpy.getViewMode.mockReturnValue("paged")
      const toPage = vi.spyOn(
        PagedNavigationDirective.prototype,
        "scrollToPage",
      )
      await open(RESUME_READING)

      expect(toPage).toHaveBeenCalledWith(verse(20), "instant")
    })

    it("waits for study mode's columns, then puts the verse back", async () => {
      await open(RESUME_READING, async () => {
        const study = TestBed.inject(StudyModeService)
        ;(study as unknown as { widthQuery: unknown }).widthQuery = {
          matches: true,
        }
        study.refreshAvailability()
        study.setEnabled(true)
        await vi.waitFor(() => {
          TestBed.tick()
          expect(study.shown()).toBe(true)
        })
      })
      const layout = await vi.waitFor(() => {
        fixture.detectChanges()
        const shown = fixture.debugElement.query(By.directive(StubLayout))
        expect(shown).not.toBeNull()
        return shown
      })
      layout.componentInstance.ready.emit()

      const pane = host.querySelector(".study-pane") as HTMLElement
      expect(pane.scrollTop).toBeGreaterThan(0)
      expect(fromTop(20, pane)).toBeLessThan(40)
    })

    // The columns' chunk may arrive just after the chapter, before the verse
    // is scrolled to: the page, still at its top, gave verse 1.
    it("keeps the verse when study mode comes up before its scroll", async () => {
      // Its scroll has not run yet.
      animationServiceSpy.scrollToVerseElement.mockReturnValue(undefined)
      await open(RESUME_READING)
      window.dispatchEvent(new Event("pagehide"))
      expect(preferencesServiceSpy.setLastVerse).toHaveBeenLastCalledWith(20)

      const study = TestBed.inject(StudyModeService)
      ;(study as unknown as { widthQuery: unknown }).widthQuery = {
        matches: true,
      }
      study.refreshAvailability()
      study.setEnabled(true)
      const layout = await vi.waitFor(() => {
        TestBed.tick()
        fixture.detectChanges()
        const shown = fixture.debugElement.query(By.directive(StubLayout))
        expect(shown).not.toBeNull()
        return shown
      })
      layout.componentInstance.ready.emit()

      const pane = host.querySelector(".study-pane") as HTMLElement
      expect(pane.scrollTop).toBeGreaterThan(0)
      expect(fromTop(20, pane)).toBeLessThan(40)
    })

    it("leaves the verse for the top, gone back to before the columns come", async () => {
      // Its scroll has not run yet.
      animationServiceSpy.scrollToVerseElement.mockReturnValue(undefined)
      await open(RESUME_READING)
      const study = TestBed.inject(StudyModeService)
      ;(study as unknown as { widthQuery: unknown }).widthQuery = {
        matches: true,
      }
      study.refreshAvailability()
      study.setEnabled(true)
      const layout = await vi.waitFor(() => {
        TestBed.tick()
        fixture.detectChanges()
        const shown = fixture.debugElement.query(By.directive(StubLayout))
        expect(shown).not.toBeNull()
        return shown
      })
      history.replaceState(
        { appDepth: 2, appPlace: { bookId: "gen", chapter: 1, verse: null } },
        "",
      )
      navigationInFlight.set({ extras: {}, trigger: "popstate" } as Navigation)
      ;(
        routeMock as { queryParamMap: BehaviorSubject<Map<string, string>> }
      ).queryParamMap.next(new Map([["verseStart", "3"]]))
      navigationInFlight.set(null)
      history.replaceState(null, "")
      layout.componentInstance.ready.emit()

      expect((host.querySelector(".study-pane") as HTMLElement).scrollTop).toBe(
        0,
      )
    })

    // A tab or a web view the system let go loads its own address again.
    it.each([
      ["reload", 1],
      ["back_forward", 1],
      ["navigate", 0],
    ])("on a document's «%s» load, resumes %i times", async (type, times) => {
      Object.assign(routerSpy, { navigated: false })
      vi.spyOn(performance, "getEntriesByType").mockReturnValue([
        { type } as unknown as PerformanceEntry,
      ])
      await open()

      expect(animationServiceSpy.scrollToVerseElement).toHaveBeenCalledTimes(
        times,
      )
    })

    // Its last page may hold the next book's card alone: that read as the top.
    it("notes the last verse from a page with only the card on it", async () => {
      preferencesServiceSpy.getViewMode.mockReturnValue("paged")
      await open()
      const pages = host.querySelector(".paged-view-container") as HTMLElement
      Object.assign(pages.style, { overflowX: "auto", width: "300px" })
      const blank = document.createElement("div")
      blank.style.cssText =
        "position:absolute;left:99999px;width:1px;height:1px"
      pages.append(blank)
      pages.style.position = "relative"
      pages.scrollLeft = 1e6
      window.dispatchEvent(new Event("pagehide"))

      expect(pages.scrollLeft).toBeGreaterThan(0)
      expect(preferencesServiceSpy.setLastVerse).toHaveBeenLastCalledWith(40)
    })

    it("opens a chapter gone to from its top", async () => {
      await open()

      expect(animationServiceSpy.scrollToVerseElement).not.toHaveBeenCalled()
      expect(preferencesServiceSpy.setLastVerse).toHaveBeenCalledWith(null)
    })

    it("opens a link at its own verse", async () => {
      route().queryParams = { verseStart: "3" }
      await open(RESUME_READING)

      expect(animationServiceSpy.scrollToVerseElement.mock.calls[0][2]).toBe(3)
    })

    // The address keeps the verse a link led to: a reload went back to it from
    // wherever the reader had got to, and forgot that place.
    it("opens a reloaded link where the reader had read on to", async () => {
      Object.assign(routerSpy, { navigated: false })
      vi.spyOn(performance, "getEntriesByType").mockReturnValue([
        { type: "reload" } as unknown as PerformanceEntry,
      ])
      route().queryParams = { verseStart: "3" }
      const queryParamMap = (
        routeMock as { queryParamMap: BehaviorSubject<Map<string, string>> }
      ).queryParamMap
      queryParamMap.next(new Map([["verseStart", "3"]]))
      await open()

      const scrolledTo = () =>
        animationServiceSpy.scrollToVerseElement.mock.calls.map(([, , v]) => v)
      expect(scrolledTo()).toEqual([20])
      expect(preferencesServiceSpy.setLastVerse).toHaveBeenLastCalledWith(20)

      // Another link since is followed.
      queryParamMap.next(new Map([["verseStart", "7"]]))
      expect(scrolledTo()).toEqual([20, 7])
    })

    // Found again by the last verse, it went back to that verse's page.
    it("stays on the page of the next book's card when pages are laid out anew", async () => {
      preferencesServiceSpy.getViewMode.mockReturnValue("paged")
      bookServiceSpy.findBook.mockReturnValue({
        ...mockBooks[0],
        chapterCount: 1,
      } as unknown as Book)
      bookServiceSpy.findBookById.mockReturnValue({
        id: "exo",
        shortName: "Êxodo",
        chapterCount: 40,
      } as Book)
      await open()
      const pages = host.querySelector(".paged-view-container") as HTMLElement
      const card = host.querySelector(".chapter-card-next") as HTMLElement
      card.style.breakBefore = "column"
      component.pagedNav?.relayout()
      pages.scrollTo({ left: pages.scrollWidth, behavior: "instant" })
      pages.dispatchEvent(new Event("scroll"))
      const inView = () => {
        const page = pages.getBoundingClientRect()
        const { left, right } = card.getBoundingClientRect()
        return left >= page.left - 1 && right <= page.right + 1
      }
      expect(inView()).toBe(true)

      component.pagedNav?.relayout()

      expect(inView()).toBe(true)
    })

    // It is to those notes, not to where the reader was.
    it("leaves a link to a verse's notes alone", async () => {
      route().queryParams = { notes: "3" }
      await open(RESUME_READING)

      expect(animationServiceSpy.scrollToVerseElement).not.toHaveBeenCalled()
    })

    it("leaves a verse of another chapter alone", async () => {
      preferencesServiceSpy.getLastChapterNumber.mockReturnValue(2)
      await open(RESUME_READING)

      expect(animationServiceSpy.scrollToVerseElement).not.toHaveBeenCalled()
    })

    // Another tab saved Gn 2 while Gn 1 was still loading here: Gn 2, gone to
    // from this one, took Gn 1's verse.
    it("keeps the verse to the chapter it was read with", async () => {
      apiServiceSpy.getChapter.mockReturnValueOnce(new Subject<Chapter>())
      // The app isn't stable while Gn 1 is on its way: open() would wait for it.
      await open(RESUME_READING, async () => {
        vi.spyOn(TestBed.inject(PendingTasks), "add").mockReturnValue(() => {})
      })
      preferencesServiceSpy.getLastChapterNumber.mockReturnValue(2)
      component.getChapter(2)

      expect(component.chapterNumber).toBe(2)
      expect(animationServiceSpy.scrollToVerseElement).not.toHaveBeenCalled()
    })

    // "/" showed the About page for a moment and saved it over the passage.
    it("is passed on from «/», which saves nothing of its own", async () => {
      route().params = {}
      ;(
        routeMock as { paramMap: BehaviorSubject<Map<string, string>> }
      ).paramMap.next(new Map())
      await open()

      expect(routerSpy.navigate).toHaveBeenCalledWith(
        ["1-genesis", "1"],
        expect.objectContaining({ info: RESUME_READING }),
      )
      expect(preferencesServiceSpy.setLastBookId).not.toHaveBeenCalled()
      expect(preferencesServiceSpy.setLastVerse).not.toHaveBeenCalled()
    })

    // Flicked away in front of the reader, an app may never be told.
    it("notes the verse, with its chapter, once scrolling rests", async () => {
      await open()
      preferencesServiceSpy.setLastBookId.mockClear()
      preferencesServiceSpy.setLastChapterNumber.mockClear()
      // Literata arriving after the scroll moves it again, with a second event.
      await document.fonts.ready
      vi.useFakeTimers()
      // The browser sends `scroll` a frame later. Waited for with the clock still:
      // one landing mid-advance restarted the rest, and nothing was noted.
      const scrolled = new Promise((resolve) =>
        drawer().addEventListener("scroll", resolve, { once: true }),
      )
      verse(25).scrollIntoView({ block: "start" })
      await scrolled
      await vi.advanceTimersByTimeAsync(PLACE_REST_MS)

      expect(preferencesServiceSpy.setLastVerse).toHaveBeenLastCalledWith(25)
      // Another tab may have saved another chapter since.
      expect(preferencesServiceSpy.setLastBookId).toHaveBeenCalledWith("gen")
      expect(preferencesServiceSpy.setLastChapterNumber).toHaveBeenCalledWith(1)
    })

    describe("Back to a chapter", () => {
      const place = (verse: number | null, chapter = 1) =>
        history.replaceState(
          { appDepth: 2, appPlace: { bookId: "gen", chapter, verse } },
          "",
        )
      const back = () => open(undefined, undefined, "popstate")
      const scrolledTo = () =>
        animationServiceSpy.scrollToVerseElement.mock.calls.map(([, , v]) => v)

      afterEach(() => history.replaceState(null, ""))

      it("is to the place noted in its entry, not the last one read", async () => {
        history.replaceState({ appDepth: 2 }, "")
        await open()
        verse(25).scrollIntoView({ block: "start" })
        window.dispatchEvent(new Event("pagehide"))
        expect(history.state).toEqual({
          appDepth: 2,
          appPlace: { bookId: "gen", chapter: 1, verse: 25 },
        })

        await back()
        expect(scrolledTo()).toEqual([25])
        expect(fromTop(25, drawer())).toBeLessThan(40)
      })

      it("is past the verse its link opened at", async () => {
        place(12)
        route().queryParams = { verseStart: "3" }
        ;(
          routeMock as { queryParamMap: BehaviorSubject<Map<string, string>> }
        ).queryParamMap.next(new Map([["verseStart", "3"]]))
        await back()
        expect(scrolledTo()).toEqual([12])
      })

      it("is at its top if it was left there, or for another chapter's place", async () => {
        place(null)
        await back()
        place(12, 2)
        await back()
        expect(scrolledTo()).toEqual([])
      })

      it("needs no new reader: from another chapter", async () => {
        await open()
        place(9, 2)
        navigationInFlight.set({
          extras: {},
          trigger: "popstate",
        } as Navigation)
        ;(
          routeMock as { paramMap: BehaviorSubject<Map<string, string>> }
        ).paramMap.next(
          new Map([
            ["book", "gen"],
            ["chapter", "2"],
          ]),
        )
        navigationInFlight.set(null)
        expect(component.chapterNumber).toBe(2)
        expect(scrolledTo()).toEqual([9])
      })

      describe("to the chapter shown", () => {
        const stepTo = (verse: number | null) => {
          place(verse)
          navigationInFlight.set({
            extras: {},
            trigger: "popstate",
          } as Navigation)
          ;(
            routeMock as { queryParamMap: BehaviorSubject<Map<string, string>> }
          ).queryParamMap.next(new Map([["verseStart", "3"]]))
          navigationInFlight.set(null)
        }

        it("is to its verse", async () => {
          await open()
          stepTo(9)
          expect(scrolledTo()).toEqual([9])
          expect(fromTop(9, drawer())).toBeLessThan(40)
        })

        it("is to its top, if it was left there", async () => {
          await open()
          verse(25).scrollIntoView({ block: "start" })
          expect(drawer().scrollTop).toBeGreaterThan(0)
          stepTo(null)
          expect(scrolledTo()).toEqual([])
          expect(drawer().scrollTop).toBe(0)
        })

        // A second Back within the 100 ms of the first's own scroll took the
        // fade-in with it: the text stayed blank.
        it("shows the text, if it was still to fade in", async () => {
          await open()
          const container = component.bookContainer.nativeElement
          container.style.opacity = "0"
          animationServiceSpy.triggerSlideAnimation.mockClear()
          stepTo(null)
          expect(
            animationServiceSpy.triggerSlideAnimation,
          ).toHaveBeenCalledExactlyOnceWith(undefined, container, false)
          container.style.opacity = ""
          stepTo(null)
          expect(
            animationServiceSpy.triggerSlideAnimation,
          ).toHaveBeenCalledTimes(1)
        })

        it("is to its first page, in page view", async () => {
          preferencesServiceSpy.getViewMode.mockReturnValue("paged")
          await open()
          const pages = host.querySelector(
            ".paged-view-container",
          ) as HTMLElement
          pages.scrollTo({ left: pages.scrollWidth, behavior: "instant" })
          expect(pages.scrollLeft).toBeGreaterThan(0)
          stepTo(null)
          expect(pages.scrollLeft).toBe(0)
        })
      })

      it("is at its top past its link, if it was left there", async () => {
        place(null)
        route().queryParams = { verseStart: "3" }
        ;(
          routeMock as { queryParamMap: BehaviorSubject<Map<string, string>> }
        ).queryParamMap.next(new Map([["verseStart", "3"]]))
        await back()
        expect(scrolledTo()).toEqual([])
      })

      // Under a panel (verses selected, the books): the next page takes the
      // panel's entry, and the place noted there went with it.
      it("is to the place noted while a panel was open over it", async () => {
        history.replaceState({ appDepth: 6, appPanel: true }, "")
        await open()
        verse(25).scrollIntoView({ block: "start" })
        window.dispatchEvent(new Event("pagehide"))
        const entry = {
          appDepth: 5,
          appPlace: { bookId: "gen", chapter: 1, verse: 4 },
        }
        history.replaceState(entry, "")
        await back()
        expect(scrolledTo()).toEqual([25])

        // The panel closed, its own entry says where.
        verse(12).scrollIntoView({ block: "start" })
        window.dispatchEvent(new Event("pagehide"))
        await back()
        expect(scrolledTo()).toEqual([25, 12])
      })

      // Back within a second of the last scroll: Forward was to the place
      // noted before it.
      it("is to where a step back left it, on Forward", async () => {
        const entry = {
          appDepth: 9,
          appPlace: { bookId: "gen", chapter: 1, verse: 5 },
        }
        history.replaceState(entry, "")
        await open()
        verse(25).scrollIntoView({ block: "start" })
        history.replaceState({ appDepth: 8 }, "")
        routerEvents.next(new NavigationStart(7, "/ex/1", "popstate"))
        expect(history.state).toEqual({ appDepth: 8 })

        history.replaceState(entry, "")
        await back()
        expect(scrolledTo()).toEqual([25])
      })

      it("notes nothing in the entry a step back has come to", async () => {
        await open()
        verse(25).scrollIntoView({ block: "start" })
        history.replaceState({ appDepth: 1 }, "")
        ;(routerSpy.events as unknown as Subject<unknown>).next(
          new NavigationStart(7, "/ex/1", "popstate"),
        )
        expect(preferencesServiceSpy.setLastVerse).toHaveBeenLastCalledWith(25)
        expect(history.state).toEqual({ appDepth: 1 })
      })
    })

    // A link centres its verse: the one before it was saved, neither the
    // linked one nor the one at the top.
    it("notes the verse at the top, not the linked one below it", async () => {
      route().queryParams = { verseStart: "20" }
      await open()
      verse(18).scrollIntoView({ block: "start" })
      const view = drawer().getBoundingClientRect()
      // Room for the linked verse's start under the two above it.
      drawer().style.height = `${view.height + 2000}px`
      window.dispatchEvent(new Event("pagehide"))

      expect(verse(20).getClientRects()[0].top).toBeLessThan(
        drawer().getBoundingClientRect().bottom,
      )
      expect(preferencesServiceSpy.setLastVerse).toHaveBeenLastCalledWith(18)
    })

    // Opened at the next verse, the reader would miss the end of this one.
    it("notes the verse the reader is partway through", async () => {
      await open()
      verse(25).scrollIntoView({ block: "start" })
      drawer().scrollTop += 45
      window.dispatchEvent(new Event("pagehide"))

      expect(preferencesServiceSpy.setLastVerse).toHaveBeenLastCalledWith(25)
    })

    // Less than a line of the verse before is in sight, by the line's height
    // as the reader spaced it.
    it("measures that line by the reader's spacing", async () => {
      await open()
      document.documentElement.style.setProperty("--reading-leading", "1.3")
      try {
        const line = Number.parseFloat(getComputedStyle(verse(25)).lineHeight)
        const top =
          drawer().getBoundingClientRect().top +
          (Number.parseFloat(getComputedStyle(drawer()).scrollPaddingTop) || 0)
        const number = verse(25).querySelector(".verseNumber") ?? verse(25)
        drawer().scrollTop += number.getClientRects()[0].top - top - line * 0.9
        window.dispatchEvent(new Event("pagehide"))

        expect(preferencesServiceSpy.setLastVerse).toHaveBeenLastCalledWith(25)
      } finally {
        document.documentElement.style.removeProperty("--reading-leading")
      }
    })

    it.each([
      [
        "the app goes to the background",
        () => {
          vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
          document.dispatchEvent(new Event("visibilitychange"))
        },
      ],
      ["the page goes", () => window.dispatchEvent(new Event("pagehide"))],
      [
        "another page opens",
        () => routerEvents.next(new NavigationStart(2, "/search")),
      ],
    ])(
      "notes the verse as %s, and none at the chapter's top",
      async (_, leave) => {
        await open()
        verse(25).scrollIntoView({ block: "start" })
        leave()
        expect(preferencesServiceSpy.setLastVerse).toHaveBeenLastCalledWith(25)

        drawer().scrollTop = 0
        leave()
        expect(preferencesServiceSpy.setLastVerse).toHaveBeenLastCalledWith(
          null,
        )
      },
    )
  })

  // Switching views from the menu went to the chapter's top (/lc/15 at 20).
  describe("switching views keeps the verse being read", () => {
    let host: HTMLElement

    beforeEach(async () => {
      TestBed.resetTestingModule()
      await setUpTestBed({
        imports: [MatSidenavModule, PagedNavigationDirective],
      })
      // A <bible-reader> host, for the native-chrome rules in styles.css.
      fixture = TestBed.createComponent(BibleReaderComponent, {
        inferTagName: true,
      })
      component = fixture.componentInstance
      const verses = Array.from({ length: 40 }, (_, i) => ({
        bookId: "gen",
        chapterNumber: 1,
        number: i + 1,
        text: [],
      }))
      apiServiceSpy.getChapter.mockReturnValue(
        of({ ...mockChapter, verses } as unknown as Chapter),
      )
      fixture.detectChanges()
      await fixture.whenStable()
      host = fixture.nativeElement as HTMLElement
      // VerseComponent isn't imported: give each verse a few lines of its own.
      for (const verse of Array.from(host.querySelectorAll("verse"))) {
        verse.textContent = `${verse.id} ${"Palavra ".repeat(60)}`
      }
    })

    /** Whether a line of the verse is inside the scroller's box. */
    function inView(verse: Element, scroller: HTMLElement): boolean {
      const view = scroller.getBoundingClientRect()
      return Array.from(verse.getClientRects()).some(
        (line) =>
          line.bottom > view.top &&
          line.top < view.bottom &&
          line.right > view.left &&
          line.left < view.right,
      )
    }

    const showing = (scroller: HTMLElement) =>
      Array.from(host.querySelectorAll("verse")).find((verse) =>
        inView(verse, scroller),
      ) as HTMLElement

    const drawer = () => host.querySelector("mat-drawer-content") as HTMLElement
    const pages = () =>
      host.querySelector(".paged-view-container") as HTMLElement

    async function toggle(): Promise<void> {
      component.onToggleViewMode()
      fixture.detectChanges()
      await fixture.whenStable()
    }

    it("from the scroll to the page it is on, and back", async () => {
      ;(host.querySelector('verse[id="20"]') as HTMLElement).scrollIntoView({
        block: "start",
      })
      const reading = showing(drawer())
      expect(Number(reading.id)).toBeGreaterThan(15)

      await toggle()
      expect(pages().scrollLeft).toBeGreaterThan(0)
      expect(inView(reading, pages())).toBe(true)

      const first = showing(pages())
      await toggle()
      expect(drawer().scrollTop).toBeGreaterThan(0)
      expect(inView(first, drawer())).toBe(true)
    })

    const verse = (id: number) =>
      host.querySelector(`verse[id="${id}"]`) as HTMLElement

    /** Scrolls the verse's first line to `offset` px below the view's top. */
    function scrollVerseTo(id: number, offset: number): void {
      drawer().scrollTop +=
        verse(id).getClientRects()[0].top -
        drawer().getBoundingClientRect().top -
        offset
    }

    // The tail of verse 19 shares verse 20's first line: it went to 19's
    // page, a page early, and walked back further at every switch.
    it("goes to the verse starting in view, not the one ending there", async () => {
      scrollVerseTo(20, 2)
      const scrollToPage = vi.spyOn(
        component.pagedNav as PagedNavigationDirective,
        "scrollToPage",
      )

      await toggle()

      expect(scrollToPage).toHaveBeenCalledWith(verse(20), "instant")
    })

    it("goes to the verse a link opened on while it shows", async () => {
      ;(
        routeMock as { queryParamMap: BehaviorSubject<unknown> }
      ).queryParamMap.next(new Map([["verseStart", "22"]]))
      scrollVerseTo(21, 2)
      expect(inView(verse(22), drawer())).toBe(true)
      const scrollToPage = vi.spyOn(
        component.pagedNav as PagedNavigationDirective,
        "scrollToPage",
      )

      await toggle()

      expect(scrollToPage).toHaveBeenCalledWith(verse(22), "instant")
    })

    it("brings back to the top the first verse starting on the page", async () => {
      await toggle()
      const page = pages()
      const box = page.getBoundingClientRect()
      const onPage = (rect: DOMRect) =>
        rect.left >= box.left - 1 && rect.left < box.right
      // A page that opens with the end of a verse begun on the page before.
      let starting: HTMLElement | undefined
      for (let left = 0; !starting && left < page.scrollWidth; left += 50) {
        page.scrollLeft = left
        if (onPage(showing(page).getClientRects()[0])) continue
        starting = Array.from(host.querySelectorAll<HTMLElement>("verse")).find(
          (candidate) => onPage(candidate.getClientRects()[0]),
        )
      }
      expect(starting).toBeDefined()

      await toggle()

      const top = drawer().getBoundingClientRect().top
      expect(starting?.getClientRects()[0].top).toBeCloseTo(top, -1)
    })

    // The apps' bars float over the text: a verse under the top bar is not
    // being read, and one scrolled to the top went under it.
    describe("under the native bars", () => {
      const BAR = 300

      beforeEach(() => {
        document.body.classList.add("native-chrome")
        document.documentElement.style.setProperty(
          "--native-chrome-top",
          `${BAR}px`,
        )
      })

      afterEach(() => {
        document.body.classList.remove("native-chrome")
        document.documentElement.style.removeProperty("--native-chrome-top")
      })

      it("reads the verse below the top bar, not under it", async () => {
        const scroller = drawer()
        const verse20 = host.querySelector('verse[id="20"]') as HTMLElement
        scroller.scrollTop +=
          verse20.getClientRects()[0].top -
          (scroller.getBoundingClientRect().top + BAR)
        const scrollToPage = vi.spyOn(
          component.pagedNav as PagedNavigationDirective,
          "scrollToPage",
        )

        await toggle()

        expect(scrollToPage).toHaveBeenCalledWith(verse20, "instant")
      })

      it("brings the verse back below the top bar", async () => {
        await toggle()
        ;(component.pagedNav as PagedNavigationDirective).scrollToPage(
          verse(20),
          "instant",
        )

        await toggle()

        const top = drawer().getBoundingClientRect().top + BAR
        expect(verse(20).getClientRects()[0].top).toBeGreaterThanOrEqual(
          top - 1,
        )
      })
    })
  })

  describe("introduction route on books without intro", () => {
    it("should normalize chapter 0 to chapter 1 and load it", () => {
      component.book = mockBooks[0] as unknown as Book
      apiServiceSpy.getChapter.mockClear()
      routerSpy.navigate.mockClear()

      component.getChapter(0)

      expect(routerSpy.navigate).toHaveBeenCalledWith(["1-genesis", "1"], {
        replaceUrl: true,
      })
      // The route event that navigation raises is discarded as
      // already-current, so this branch has to load the chapter itself —
      // otherwise the reader is left with an empty body.
      expect(apiServiceSpy.getChapter).toHaveBeenCalledWith("gen", 1)
    })

    it("does not reload the chapter when the book list is re-emitted", () => {
      // loadGroupIntroBody pushes a new book list once an introduction
      // arrives; re-running the startup block would navigate and apply the
      // chapter already on screen a second time.
      fixture.detectChanges()
      apiServiceSpy.getChapter.mockClear()
      routerSpy.navigate.mockClear()
      ;(bookServiceSpy.books$ as unknown as BehaviorSubject<Book[]>).next([
        ...(mockBooks as unknown as Book[]),
      ])

      expect(apiServiceSpy.getChapter).not.toHaveBeenCalled()
      expect(routerSpy.navigate).not.toHaveBeenCalled()
    })

    it("applies a lazily loaded introduction once on in-app navigation", async () => {
      // BookService pushes a new book list as the body arrives. Routing used
      // to re-run on that emission, while chapterNumber still named the
      // previous chapter, and applied the introduction a second time.
      const samuel = {
        id: "1sa",
        name: "1 Samuel",
        shortName: "1 Samuel",
        abrv: "1 Sm",
        chapterCount: 31,
        sharedIntroSlug: "samuel",
        introduction: [],
      } as unknown as Book
      const loaded = {
        ...samuel,
        introduction: [{ type: "introParagraph", text: "Texto" }],
      } as unknown as Book
      fixture.detectChanges()
      component.bookDrawer = createSpyObj("MatDrawer", ["close"])
      seoServiceSpy.updateForChapter.mockClear()

      bookServiceSpy.findBook.mockReturnValue(samuel)
      bookServiceSpy.loadGroupIntroBody.mockImplementation(async () => {
        bookServiceSpy.findBook.mockReturnValue(loaded)
        ;(bookServiceSpy.books$ as unknown as BehaviorSubject<Book[]>).next([
          loaded,
        ])
        return loaded
      })
      ;(
        routeMock as {
          paramMap: BehaviorSubject<Map<string, string>>
        }
      ).paramMap.next(
        new Map([
          ["book", "1sm"],
          ["chapter", "intro"],
        ]),
      )
      await fixture.whenStable()

      expect(seoServiceSpy.updateForChapter).toHaveBeenCalledTimes(1)
      expect(component.chapterNumber).toBe(0)
    })

    it("keeps a late introduction body off the chapter the reader moved to", () => {
      // 1 Samuel reads a shared introduction, so /1sm/intro fetches the body;
      // picking a chapter before it lands must win.
      const samuel = {
        id: "1sa",
        name: "1 Samuel",
        shortName: "1 Samuel",
        abrv: "1 Sm",
        chapterCount: 31,
        sharedIntroSlug: "samuel",
        introduction: [],
      } as unknown as Book
      component.book = samuel
      let resolveIntro: (book: Book) => void = () => {}
      bookServiceSpy.loadGroupIntroBody.mockReturnValue(
        new Promise<Book>((resolve) => {
          resolveIntro = resolve
        }),
      )

      component.getChapter(0)
      component.getChapter(5)

      resolveIntro({
        ...samuel,
        introduction: [{ type: "introParagraph", text: "Texto" }],
      } as unknown as Book)

      return Promise.resolve().then(() => {
        expect(component.chapterNumber).toBe(5)
      })
    })

    // Left through Search before it landed, the introduction gave the
    // selection its passage, over the next reader's chapter.
    it("keeps a gone reader's late introduction from the verse selection", async () => {
      const samuel = {
        id: "1sa",
        name: "1 Samuel",
        shortName: "1 Samuel",
        abrv: "1 Sm",
        chapterCount: 31,
        sharedIntroSlug: "samuel",
        introduction: [],
      } as unknown as Book
      component.book = samuel
      let resolveIntro: (book: Book) => void = () => {}
      bookServiceSpy.loadGroupIntroBody.mockReturnValue(
        new Promise<Book>((resolve) => {
          resolveIntro = resolve
        }),
      )
      const setChapter = vi.spyOn(
        TestBed.inject(VerseSelectionService),
        "setChapter",
      )

      component.getChapter(0)
      component.ngOnDestroy()
      resolveIntro({
        ...samuel,
        introduction: [{ type: "introParagraph", text: "Texto" }],
      } as unknown as Book)
      await fixture.whenStable()

      expect(setChapter).not.toHaveBeenCalledWith(
        expect.objectContaining({ id: "1sa" }),
        0,
        undefined,
      )
    })

    it("stays on the shown chapter when an introduction body fails to load", async () => {
      // Tapping "previous" on chapter 1 of a shared-introduction book while
      // offline: the slide direction used to stay set, so the next chapter
      // opened at the bottom, and the URL stayed on /intro.
      vi.spyOn(console, "error").mockReturnValue(undefined)
      fixture.detectChanges()
      routerSpy.navigate.mockClear()
      component.book = {
        id: "1sa",
        name: "1 Samuel",
        shortName: "1 Samuel",
        abrv: "1 Sm",
        chapterCount: 31,
        sharedIntroSlug: "samuel",
        introduction: [],
      } as unknown as Book
      component.chapterNumber = 1
      component.isNavigatingBackwards = true
      bookServiceSpy.loadGroupIntroBody.mockRejectedValue(new Error("offline"))

      component.getChapter(0)
      await fixture.whenStable()

      expect(component.isNavigatingBackwards).toBe(false)
      expect(snackBarSpy.open).toHaveBeenCalled()
      expect(routerSpy.navigate).toHaveBeenCalledWith(
        ["/", expect.anything(), "1"],
        REVERT,
      )
    })

    it("renders the About page without asking the API for it", () => {
      component.book = mockBooks[1] as unknown as Book
      apiServiceSpy.getChapter.mockClear()

      component.getChapter(1)

      expect(apiServiceSpy.getChapter).not.toHaveBeenCalled()
      expect(component.chapter?.bookId).toBe("about")
    })
  })

  // Hydration leaves the prerendered DOM in the host until the app is stable.
  describe("with a prerendered chapter on screen", () => {
    let chapter$: Subject<Chapter>
    let endHold: Mock

    const start = () => {
      fixture.nativeElement.insertAdjacentHTML(
        "beforeend",
        '<div class="chapterBlock"><verse>No princípio</verse></div>',
      )
      fixture.detectChanges()
    }
    const container = (): HTMLElement =>
      fixture.nativeElement.querySelector(".bookBlock").parentElement

    beforeEach(() => {
      chapter$ = new Subject<Chapter>()
      apiServiceSpy.getChapter.mockReturnValue(chapter$)
      endHold = vi.fn()
      vi.spyOn(TestBed.inject(PendingTasks), "add").mockReturnValue(endHold)
    })

    it("keeps the app unstable until the chapter is in", () => {
      start()
      expect(TestBed.inject(PendingTasks).add).toHaveBeenCalledTimes(1)
      expect(endHold).not.toHaveBeenCalled()

      chapter$.next(mockChapter as unknown as Chapter)

      expect(endHold).toHaveBeenCalledTimes(1)
    })

    // Hydration's cleanup deletes the text once the app is stable, so the chapter
    // must have claimed it first.
    it("renders the chapter before letting the app stabilize", () => {
      endHold.mockImplementation(() => {
        expect(component.chapter).toBeTruthy()
        expect(
          fixture.nativeElement.querySelector(".bookBlock .chapterBlock"),
        ).toBeTruthy()
      })
      start()

      chapter$.next(mockChapter as unknown as Chapter)

      expect(endHold).toHaveBeenCalled()
    })

    it("lets the app stabilize when the chapter fails to load", () => {
      vi.spyOn(console, "error").mockImplementation(() => {})
      start()

      chapter$.error(new Error("offline"))

      expect(endHold).toHaveBeenCalledTimes(1)
    })

    it("lets the app stabilize when the book list fails to load", () => {
      bookServiceSpy.books$ = new Subject<Book[]>()
      bookServiceSpy.booksUnavailable$ = of(true)
      start()

      expect(endHold).toHaveBeenCalledTimes(1)
    })

    it("lets the app stabilize when the reader goes away first", () => {
      start()

      fixture.destroy()

      expect(endHold).toHaveBeenCalledTimes(1)
    })

    // The splash of an app reopened left before its chapter was read.
    it("keeps the app unstable without one too", () => {
      fixture.detectChanges()
      expect(TestBed.inject(PendingTasks).add).toHaveBeenCalledTimes(1)
      expect(endHold).not.toHaveBeenCalled()

      chapter$.next(mockChapter as unknown as Chapter)

      expect(endHold).toHaveBeenCalledTimes(1)
    })

    it("leaves the text in place when the data arrives", () => {
      start()
      fixture.detectChanges()

      chapter$.next(mockChapter as unknown as Chapter)

      expect(container().style.opacity).toBe("")
      expect(animationServiceSpy.scrollToTop).not.toHaveBeenCalled()
      expect(preferencesServiceSpy.setLastBookId).toHaveBeenCalledWith("gen")
    })

    it("still reveals the text when switching it to the saved paged view", () => {
      preferencesServiceSpy.getViewMode.mockReturnValue("paged")
      start()
      fixture.detectChanges()

      chapter$.next(mockChapter as unknown as Chapter)

      expect(container().style.opacity).toBe("0")
      expect(animationServiceSpy.scrollToTop).toHaveBeenCalled()
    })

    it("still goes to the verse of a deep link", () => {
      ;(
        routerSpy as unknown as {
          routerState: { snapshot: { root: { firstChild: unknown } } }
        }
      ).routerState.snapshot.root.firstChild = {
        params: { book: "gen", chapter: "1" },
        queryParams: { verseStart: "5" },
      }
      start()

      chapter$.next(mockChapter as unknown as Chapter)

      expect(animationServiceSpy.scrollToVerseElement).toHaveBeenCalled()
    })

    it("still animates a chapter turned to before the data arrives", async () => {
      start()
      fixture.detectChanges()
      component.isNavigatingForwards = true

      chapter$.next(mockChapter as unknown as Chapter)
      await fixture.whenStable()

      expect(animationServiceSpy.scrollToTop).toHaveBeenCalled()
    })
  })

  describe("getChapter and animations", () => {
    beforeEach(() => {
      fixture.detectChanges()
      animationServiceSpy.scrollToTop.mockClear()
      preferencesServiceSpy.setLastBookId.mockClear()
      routerSpy.navigate.mockClear()
    })

    it("should finalize and call animation.scrollToTop on success", async () => {
      vi.useFakeTimers()
      apiServiceSpy.getChapter.mockReturnValue(
        of(mockChapter as unknown as Chapter),
      )
      component.getChapter(1)
      await vi.advanceTimersByTimeAsync(0)

      expect(component.chapter).toEqual(mockChapter as unknown as Chapter)
      expect(component.chapterNumber).toBe(1)
      expect(animationServiceSpy.scrollToTop).toHaveBeenCalled()
      expect(preferencesServiceSpy.setLastBookId).toHaveBeenCalledWith("gen")
    })

    // The realign pass registered by the previous chapter's deep link holds
    // that chapter's verse element and scroll strategy; it must not survive
    // into the chapter that replaced it.
    it("should drop a pending scroll realign when a new chapter is applied", async () => {
      vi.useFakeTimers()
      animationServiceSpy.cancelPendingRealign.mockClear()

      component.getChapter(1)
      await vi.advanceTimersByTimeAsync(0)

      expect(animationServiceSpy.cancelPendingRealign).toHaveBeenCalled()
    })

    it("should drop a pending scroll realign on destroy", () => {
      animationServiceSpy.cancelPendingRealign.mockClear()

      component.ngOnDestroy()

      expect(animationServiceSpy.cancelPendingRealign).toHaveBeenCalled()
    })

    it("should update SEO metadata when a chapter is applied", async () => {
      vi.useFakeTimers()
      seoServiceSpy.updateForChapter.mockClear()
      apiServiceSpy.getChapter.mockReturnValue(
        of(mockChapter as unknown as Chapter),
      )

      component.getChapter(1)
      await vi.advanceTimersByTimeAsync(0)

      expect(seoServiceSpy.updateForChapter).toHaveBeenCalledWith(
        component.book,
        1,
        mockChapter as unknown as Chapter,
      )
    })

    // The verses chosen belong to the chapter shown: a new one lets them go.
    it("hands the verse selection each chapter applied", async () => {
      vi.useFakeTimers()
      const setChapter = vi.spyOn(
        TestBed.inject(VerseSelectionService),
        "setChapter",
      )
      apiServiceSpy.getChapter.mockReturnValue(
        of(mockChapter as unknown as Chapter),
      )

      component.getChapter(1)
      await vi.advanceTimersByTimeAsync(0)

      expect(setChapter).toHaveBeenCalledWith(
        component.book,
        1,
        mockChapter.verses,
      )
    })

    // A first-time reader is told, once, that a verse is chosen by a tap.
    it("offers the verse hint on a chapter with verses", async () => {
      vi.useFakeTimers()
      const offer = vi.spyOn(TestBed.inject(VerseSelectionService), "offerHint")
      apiServiceSpy.getChapter.mockReturnValue(
        of({
          ...mockChapter,
          verses: [{ bookId: "gen", chapterNumber: 1, number: 1, text: [] }],
        } as unknown as Chapter),
      )

      component.getChapter(1)
      await vi.advanceTimersByTimeAsync(0)

      expect(offer).toHaveBeenCalled()
    })

    it("tells the screen reader which chapter it went on to", () => {
      const announce = vi
        .spyOn(TestBed.inject(LiveAnnouncer), "announce")
        .mockResolvedValue(undefined)
      component.getChapter(1)
      announce.mockClear()
      // The same one again is no change.
      component.getChapter(1)
      expect(announce).not.toHaveBeenCalled()

      component.book = { ...component.book, shortName: "João" }
      component.getChapter(2)
      expect(announce).toHaveBeenCalledExactlyOnceWith("João 2")
    })

    describe("the tour offered to a first visit at a shared passage", () => {
      let onboarding: OnboardingService
      let show: ReturnType<typeof vi.spyOn>

      beforeEach(() => {
        vi.useFakeTimers()
        onboarding = TestBed.inject(OnboardingService)
        let owed = true
        vi.spyOn(onboarding, "firstVisitOfferOwed", "get").mockImplementation(
          () => owed,
        )
        vi.spyOn(onboarding, "settleFirstVisitOffer").mockImplementation(() => {
          owed = false
        })
        show = vi.spyOn(TestBed.inject(ToastService), "show")
        show.mockReturnValue(undefined)
      })

      async function openChapter() {
        component.getChapter(1)
        await vi.advanceTimersByTimeAsync(3000)
      }

      it("is a toast with «Ver», a few seconds after the chapter is in view", async () => {
        component.getChapter(1)
        await vi.advanceTimersByTimeAsync(2000)
        expect(show).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1000)

        expect(show).toHaveBeenCalledWith(
          "É a primeira vez aqui? Veja como usar a app.",
          expect.objectContaining({ action: "Ver", duration: 10_000 }),
        )
        const open = vi.spyOn(onboarding, "open").mockReturnValue(null)
        show.mock.lastCall?.[1]?.onAction?.()
        expect(open).toHaveBeenCalledWith("menu")
        expect(onboarding.firstVisitOfferOwed).toBe(false)
        expect(onboarding.settleFirstVisitOffer).toHaveBeenCalledWith(true)
      })

      it("is not repeated on the next chapter", async () => {
        await openChapter()
        await openChapter()
        expect(show).toHaveBeenCalledTimes(1)
      })

      it("is let go, not shown, over a verse selection", async () => {
        vi.spyOn(
          TestBed.inject(VerseSelectionService),
          "count",
        ).mockReturnValue(1)
        await openChapter()
        expect(show).not.toHaveBeenCalled()
        expect(onboarding.firstVisitOfferOwed).toBe(false)
        expect(onboarding.settleFirstVisitOffer).not.toHaveBeenCalledWith(true)
      })

      // A link's «Continua em» took the new visitor's offer with it.
      it("waits for another toast to go", async () => {
        const showing = vi
          .spyOn(TestBed.inject(ToastService), "showing", "get")
          .mockReturnValue(true)
        await openChapter()
        expect(show).not.toHaveBeenCalled()
        expect(onboarding.firstVisitOfferOwed).toBe(true)

        showing.mockReturnValue(false)
        await vi.advanceTimersByTimeAsync(3000)
        expect(show).toHaveBeenCalledTimes(1)
        expect(onboarding.firstVisitOfferOwed).toBe(false)
      })

      // Menu → «Como usar a app» during the delay.
      it("is not shown over a tour opened during the delay", async () => {
        component.getChapter(1)
        await vi.advanceTimersByTimeAsync(1000)
        vi.spyOn(onboarding, "isOpen", "get").mockReturnValue(true)
        await vi.advanceTimersByTimeAsync(2000)
        expect(show).not.toHaveBeenCalled()
      })

      it("is not shown after the tour, which settled it, was closed", async () => {
        component.getChapter(1)
        await vi.advanceTimersByTimeAsync(1000)
        onboarding.settleFirstVisitOffer()
        await vi.advanceTimersByTimeAsync(2000)
        expect(show).not.toHaveBeenCalled()
      })

      // Opened cold on a chapter that fails: nothing is in view to offer it
      // beside, and the picker hint waits on it for good.
      it("is let go when the first chapter fails to load", async () => {
        vi.spyOn(console, "error").mockReturnValue(undefined)
        apiServiceSpy.getChapter.mockReturnValue(
          throwError(() => new Error("offline")),
        )
        // Cold: no chapter was ever shown.
        ;(component as unknown as { shown?: unknown }).shown = undefined
        component.getChapter(1)
        await vi.advanceTimersByTimeAsync(0)

        expect(onboarding.firstVisitOfferOwed).toBe(false)
        await vi.advanceTimersByTimeAsync(3000)
        expect(show).not.toHaveBeenCalled()
      })

      it("is not due once the reader has left", async () => {
        component.getChapter(1)
        component.ngOnDestroy()
        await vi.advanceTimersByTimeAsync(3000)
        expect(show).not.toHaveBeenCalled()
      })
    })

    // The hint due for a chapter showed over its introduction.
    it("withdraws the verse hint on a page with no verses", async () => {
      vi.useFakeTimers()
      const selection = TestBed.inject(VerseSelectionService)
      const withdraw = vi.spyOn(selection, "withdrawHint")
      apiServiceSpy.getChapter.mockReturnValue(
        of({ ...mockChapter, verses: [] } as unknown as Chapter),
      )

      component.getChapter(1)
      await vi.advanceTimersByTimeAsync(0)

      expect(withdraw).toHaveBeenCalled()
    })

    // Back would otherwise let go a pick no page shows, before leaving.
    it("lets the verses chosen, and the hint, go when the reader goes", () => {
      const selection = TestBed.inject(VerseSelectionService)
      const clear = vi.spyOn(selection, "clear")
      const withdrawHint = vi.spyOn(selection, "withdrawHint")

      component.ngOnDestroy()

      expect(clear).toHaveBeenCalled()
      expect(withdrawHint).toHaveBeenCalled()
    })

    it("should call scrollToEnd when navigating backwards in paged mode", async () => {
      vi.useFakeTimers()
      component.viewMode = "paged"
      component.isNavigatingBackwards = true
      component.pagedNav = createSpyObj("PagedNavigationDirective", [
        "scrollToEnd",
        "openAtStart",
        "releaseDrag",
        "releaseTurns",
      ]) as unknown as PagedNavigationDirective

      apiServiceSpy.getChapter.mockReturnValue(
        of(mockChapter as unknown as Chapter),
      )

      let capturedCallback: (() => void) | undefined
      animationServiceSpy.scrollToTop.mockImplementation(
        (content, container, mode, startAtBottom, cb) => {
          capturedCallback = cb
        },
      )

      component.getChapter(1)
      await vi.advanceTimersByTimeAsync(0)

      expect(animationServiceSpy.scrollToTop).toHaveBeenCalled()
      expect(capturedCallback).toBeDefined()
      if (capturedCallback) capturedCallback()
      expect(component.pagedNav?.scrollToEnd).toHaveBeenCalled()
      expect(component.pagedNav?.releaseTurns).toHaveBeenLastCalledWith(true)
      expect(component.pagedNav?.openAtStart).not.toHaveBeenCalled()
    })

    // Owner: ‹ opens the chapter before at its end, the player's ⏮ at its start.
    it("opens the chapter before at its start when the player's ⏮ stepped back", async () => {
      vi.useFakeTimers()
      component.viewMode = "paged"
      component.chapterNumber = 2
      component.pagedNav = createSpyObj("PagedNavigationDirective", [
        "scrollToEnd",
        "openAtStart",
        "releaseDrag",
        "holdTurns",
        "releaseTurns",
      ]) as unknown as PagedNavigationDirective
      apiServiceSpy.getChapter.mockReturnValue(
        of(mockChapter as unknown as Chapter),
      )
      let capturedCallback: (() => void) | undefined
      let capturedAtStart: boolean | undefined
      animationServiceSpy.scrollToTop.mockImplementation(
        (content, container, mode, startAtBottom, cb, atStart) => {
          capturedCallback = cb
          capturedAtStart = atStart
        },
      )

      component.goToPreviousChapter(true)
      component.getChapter(1)
      await vi.advanceTimersByTimeAsync(0)

      capturedCallback?.()
      expect(component.pagedNav?.openAtStart).toHaveBeenCalled()
      expect(component.pagedNav?.scrollToEnd).not.toHaveBeenCalled()
      expect(component.pagedNav?.releaseTurns).toHaveBeenLastCalledWith(true)
      expect(capturedAtStart).toBe(true)
    })

    it("should open at the start when navigating forwards in paged mode", async () => {
      vi.useFakeTimers()
      component.viewMode = "paged"
      component.isNavigatingForwards = true
      component.pagedNav = createSpyObj("PagedNavigationDirective", [
        "scrollToEnd",
        "openAtStart",
        "releaseDrag",
        "releaseTurns",
      ]) as unknown as PagedNavigationDirective

      apiServiceSpy.getChapter.mockReturnValue(
        of(mockChapter as unknown as Chapter),
      )

      let capturedCallback: (() => void) | undefined
      animationServiceSpy.scrollToTop.mockImplementation(
        (content, container, mode, startAtBottom, cb) => {
          capturedCallback = cb
        },
      )

      component.getChapter(2)
      await vi.advanceTimersByTimeAsync(0)

      expect(animationServiceSpy.scrollToTop).toHaveBeenCalled()
      expect(capturedCallback).toBeDefined()
      if (capturedCallback) capturedCallback()
      expect(component.pagedNav?.openAtStart).toHaveBeenCalled()
      expect(component.pagedNav?.releaseTurns).toHaveBeenLastCalledWith(true)
      expect(component.pagedNav?.scrollToEnd).not.toHaveBeenCalled()
    })

    // Touch events keep going to the verse the finger came down on; once it
    // is gone neither a turn nor a cancel arrives to end the drag.
    it("ends a drag still under way when the chapter is replaced", () => {
      const pagedNav = createSpyObj("PagedNavigationDirective", ["releaseDrag"])
      component.pagedNav = pagedNav as unknown as PagedNavigationDirective

      component.getChapter(2)

      expect(pagedNav.releaseDrag).toHaveBeenCalled()
    })

    describe("when the route moves during a load", () => {
      const chapter = (number: number) =>
        ({ bookId: "gen", number, verses: [] }) as unknown as Chapter
      const goTo = (number: number, query?: [string, string]) => {
        const route = routeMock as {
          paramMap: BehaviorSubject<Map<string, string>>
          queryParamMap: BehaviorSubject<Map<string, string>>
        }
        if (query) route.queryParamMap.next(new Map([query]))
        route.paramMap.next(
          new Map([
            ["book", "gen"],
            ["chapter", String(number)],
          ]),
        )
      }
      let load: Subject<Chapter>
      let endSlide: () => void

      beforeEach(() => {
        component.bookDrawer = createSpyObj("MatDrawer", ["close"]) as never
        component.bookContainer = {
          nativeElement: document.createElement("div"),
        } as unknown as ElementRef
        load = new Subject()
        apiServiceSpy.getChapter.mockClear()
        apiServiceSpy.getChapter.mockReturnValue(load)
        animationServiceSpy.triggerSlideOutAnimation.mockReturnValue(
          new Promise<void>((resolve) => {
            endSlide = resolve
          }),
        )
        preferencesServiceSpy.setLastChapterNumber.mockClear()
      })

      // Next, then Back before the slide-out ended: the URL said chapter 1,
      // read as "already here", and chapter 2 opened under it anyway.
      it("goes back to the chapter on screen, dropping the one on its way", async () => {
        component.isNavigatingForwards = true
        goTo(2)
        load.next(chapter(2))

        const back = new Subject<Chapter>()
        apiServiceSpy.getChapter.mockReturnValue(back)
        goTo(1)
        expect(apiServiceSpy.getChapter).toHaveBeenLastCalledWith("gen", 1)
        endSlide()
        await Promise.resolve()

        expect(component.chapterNumber).toBe(1)
        expect(
          preferencesServiceSpy.setLastChapterNumber,
        ).not.toHaveBeenCalled()

        back.next(chapter(1))
        expect(component.chapter?.number).toBe(1)
        expect(preferencesServiceSpy.setLastChapterNumber).toHaveBeenCalledWith(
          1,
        )
      })

      it("says nothing of a load that failed after it was dropped", async () => {
        vi.spyOn(console, "error").mockReturnValue(undefined)
        component.isNavigatingForwards = true
        goTo(2)
        load.error(new Error("Offline"))
        apiServiceSpy.getChapter.mockReturnValue(new Subject())
        routerSpy.navigate.mockClear()
        goTo(1)
        endSlide()
        await Promise.resolve()

        expect(snackBarSpy.open).not.toHaveBeenCalled()
        expect(routerSpy.navigate).not.toHaveBeenCalled()
      })

      // A burst of taps: each step's chapter joins the slide-out under way,
      // and only the last one opens, sliding in.
      it("opens the last of the steps taken during the slide", async () => {
        component.goToNextChapter()
        goTo(2)
        load.next(chapter(2))
        component.goToNextChapter()
        const third = new Subject<Chapter>()
        apiServiceSpy.getChapter.mockReturnValue(third)
        goTo(3)
        third.next(chapter(3))

        expect(component.isNavigatingForwards).toBe(true)
        expect(component.chapterNumber).toBe(1)
        endSlide()
        await new Promise((resolve) => setTimeout(resolve))

        expect(
          animationServiceSpy.triggerSlideOutAnimation,
        ).toHaveBeenCalledTimes(1)
        expect(component.chapterNumber).toBe(3)
        expect(preferencesServiceSpy.setLastChapterNumber.mock.calls).toEqual([
          [3],
        ])
      })

      // The slide-out ended before the later step's chapter came: its class
      // went, chapter 1 showed again, and slid out a second time.
      it("keeps the chapter slid out hidden until the last step's arrives", async () => {
        const container = component.bookContainer.nativeElement as HTMLElement
        component.goToNextChapter()
        goTo(2)
        load.next(chapter(2))
        component.goToNextChapter()
        const third = new Subject<Chapter>()
        apiServiceSpy.getChapter.mockReturnValue(third)
        goTo(3)

        endSlide()
        await new Promise((resolve) => setTimeout(resolve))
        expect(container.style.opacity).toBe("0")
        expect(component.chapterNumber).toBe(1)

        third.next(chapter(3))
        await new Promise((resolve) => setTimeout(resolve))

        expect(
          animationServiceSpy.triggerSlideOutAnimation,
        ).toHaveBeenCalledTimes(1)
        expect(component.chapterNumber).toBe(3)
      })

      // A step that failed left the arrows built past the chapter that never
      // came: › skipped a chapter, ‹ pointed at the one on screen.
      for (const forwards of [true, false]) {
        it(`points the arrows around the chapter on screen after a failed step ${forwards ? "on" : "back"}`, async () => {
          vi.spyOn(console, "error").mockReturnValue(undefined)
          apiServiceSpy.getChapter.mockReturnValue(of(chapter(5)))
          component.getChapter(5)
          expect(component.chapterNumber).toBe(5)
          // Rendering chapter 5 set the drawer query to the bare element.
          component.bookDrawer = createSpyObj("MatDrawer", ["close"]) as never
          apiServiceSpy.getChapter.mockReturnValue(load)

          component.prepareChapterNavigation(forwards)
          goTo(forwards ? 6 : 4)
          load.error(new Error("Offline"))
          endSlide()
          await new Promise((resolve) => setTimeout(resolve))

          expect(component.chapterNumber).toBe(5)
          expect(component.previousChapterLink).toEqual(["/", "1-genesis", "4"])
          expect(component.nextChapterLink).toEqual(["/", "1-genesis", "6"])
          // Slid out for the chapter that never came, it slides back in.
          expect(
            animationServiceSpy.triggerSlideAnimation,
          ).toHaveBeenLastCalledWith(
            undefined,
            component.bookContainer.nativeElement,
            false,
          )
        })
      }

      it("points the arrows around the chapter on screen after a step that went nowhere", async () => {
        routerSpy.navigate.mockResolvedValue(false)

        component.goToNextChapter()
        await Promise.resolve()

        expect(component.nextChapterLink).toEqual(["/", "1-genesis", "2"])
      })

      // › on 5, then Back (or a ribbon, a link) to 4 before that step's
      // navigation came: 4 opened with its arrows around 6, › leading to 7.
      it("points the arrows around a chapter reached by another way during a step", () => {
        apiServiceSpy.getChapter.mockReturnValue(of(chapter(5)))
        component.getChapter(5)
        // Rendering chapter 5 set the drawer query to the bare element.
        component.bookDrawer = createSpyObj("MatDrawer", ["close"]) as never

        component.prepareChapterNavigation(true)
        apiServiceSpy.getChapter.mockReturnValue(of(chapter(4)))
        goTo(4)

        expect(component.chapterNumber).toBe(4)
        expect(component.isNavigatingForwards).toBe(false)
        expect(component.previousChapterLink).toEqual(["/", "1-genesis", "3"])
        expect(component.nextChapterLink).toEqual(["/", "1-genesis", "5"])
      })

      // ‹ from /gn/3?verseStart=5: the router sends the new query first,
      // paired with chapter 3, and that dropped the step. Chapter 2 came
      // with no slide, at its start.
      it("keeps a step through the query that comes before its chapter", async () => {
        const third = new Subject<Chapter>()
        apiServiceSpy.getChapter.mockReturnValue(third)
        goTo(3, ["verseStart", "5"])
        third.next(chapter(3))
        // Rendering chapter 3 set the drawer query to the bare element.
        component.bookDrawer = createSpyObj("MatDrawer", ["close"]) as never
        apiServiceSpy.getChapter.mockReturnValue(load)
        expect(component.chapterNumber).toBe(3)

        component.goToPreviousChapter()
        ;(
          routeMock as { queryParamMap: BehaviorSubject<Map<string, string>> }
        ).queryParamMap.next(new Map())
        expect(component.isNavigatingBackwards).toBe(true)
        goTo(2)
        load.next(chapter(2))
        endSlide()
        await new Promise((resolve) => setTimeout(resolve))

        expect(animationServiceSpy.triggerSlideOutAnimation).toHaveBeenCalled()
        expect(component.chapterNumber).toBe(2)
        expect(animationServiceSpy.scrollToTop.mock.lastCall?.[3]).toBe(true)
      })

      // 2, 3, then 2 again in one slide: the first 2's failure, waiting on
      // the slide, read as the last request's and threw it away.
      it("lets only the last request for a chapter land, not an earlier one's failure", async () => {
        vi.spyOn(console, "error").mockReturnValue(undefined)
        const first = new Subject<Chapter>()
        const third = new Subject<Chapter>()
        const again = new Subject<Chapter>()
        apiServiceSpy.getChapter
          .mockReturnValueOnce(first)
          .mockReturnValueOnce(third)
          .mockReturnValueOnce(again)

        component.goToNextChapter()
        goTo(2)
        first.error(new Error("Offline"))
        component.goToNextChapter()
        goTo(3)
        component.goToPreviousChapter()
        goTo(2)
        again.next(chapter(2))
        endSlide()
        await new Promise((resolve) => setTimeout(resolve))

        expect(component.chapterNumber).toBe(2)
        expect(snackBarSpy.open).not.toHaveBeenCalled()
      })

      // Stepping back opens a chapter at its end; not the one gone back to.
      it("opens the chapter gone back to at its start", () => {
        component.isNavigatingBackwards = true
        goTo(2)
        apiServiceSpy.getChapter.mockReturnValue(of(chapter(1)))
        goTo(1)

        expect(component.isNavigatingBackwards).toBe(false)
        expect(animationServiceSpy.scrollToTop.mock.lastCall?.[3]).toBe(false)
      })

      // Gn 3, ‹ to Gn 2, then Êxodo 2 picked before it came: the same chapter
      // number read as the step's, and Êxodo 2 opened at its end.
      it("opens another book's chapter of the same number at its start", () => {
        const exodus = {
          id: "exo",
          name: "Êxodo",
          urlAbrv: "ex",
          chapterCount: 40,
        } as unknown as Book
        bookServiceSpy.findBook.mockImplementation((id: string) =>
          id === "exo" ? exodus : (mockBooks[0] as unknown as Book),
        )
        apiServiceSpy.getChapter.mockReturnValue(of(chapter(3)))
        component.getChapter(3)
        // Rendering chapter 3 set the drawer query to the bare element.
        component.bookDrawer = createSpyObj("MatDrawer", ["close"]) as never
        apiServiceSpy.getChapter.mockReturnValue(load)

        component.goToPreviousChapter()
        goTo(2)
        apiServiceSpy.getChapter.mockReturnValue(
          of({ bookId: "exo", number: 2, verses: [] } as unknown as Chapter),
        )
        ;(
          routeMock as { paramMap: BehaviorSubject<Map<string, string>> }
        ).paramMap.next(
          new Map([
            ["book", "exo"],
            ["chapter", "2"],
          ]),
        )

        expect(component.book.id).toBe("exo")
        expect(component.isNavigatingBackwards).toBe(false)
        expect(animationServiceSpy.scrollToTop.mock.lastCall?.[3]).toBe(false)
      })

      it("does not load again when the failed chapter's URL is put back", () => {
        vi.spyOn(console, "error").mockReturnValue(undefined)
        goTo(2)
        load.error(new Error("Offline"))
        apiServiceSpy.getChapter.mockClear()

        goTo(1)

        expect(apiServiceSpy.getChapter).not.toHaveBeenCalled()
      })

      // Not "already here": the verse is in the chapter still to come.
      it("loads anew for a verse asked of the chapter on its way", () => {
        goTo(2)
        apiServiceSpy.getChapter.mockClear()

        goTo(2, ["verseStart", "7"])

        expect(apiServiceSpy.getChapter).toHaveBeenCalledWith("gen", 2)
      })
    })

    it("should trigger slide out animation if navigating", async () => {
      vi.useFakeTimers()
      component.isNavigatingForwards = true
      // Need a dummy nativeElement
      component.bookContainer = {
        nativeElement: document.createElement("div"),
      } as unknown as ElementRef

      component.getChapter(2)
      await vi.advanceTimersByTimeAsync(0)

      expect(animationServiceSpy.triggerSlideOutAnimation).toHaveBeenCalled()
    })

    it("should call scrollToVerseElement if verseStart provided", async () => {
      vi.useFakeTimers()
      apiServiceSpy.getChapter.mockReturnValue(
        of(mockChapter as unknown as Chapter),
      )
      component.getChapter(1, { number: 5 }, { number: 10 }, true)
      await vi.advanceTimersByTimeAsync(0)
      expect(animationServiceSpy.scrollToVerseElement).toHaveBeenCalled()
    })

    it("should trigger slide out animation in error fallback if navigating", async () => {
      vi.useFakeTimers()
      vi.spyOn(console, "error").mockReturnValue(undefined)
      component.isNavigatingForwards = true
      component.bookContainer = {
        nativeElement: document.createElement("div"),
      } as unknown as ElementRef
      apiServiceSpy.getChapter.mockReturnValue(
        throwError(() => new Error("Not found")),
      )
      bookServiceSpy.findBook.mockReturnValue(mockBooks[1] as unknown as Book)
      component.book = mockBooks[1] as unknown as Book

      component.getChapter(2)
      await vi.advanceTimersByTimeAsync(0)
      expect(animationServiceSpy.triggerSlideOutAnimation).toHaveBeenCalled()
    })

    it("should revert URL with replaceUrl and not reset container when online error occurs", async () => {
      vi.useFakeTimers()
      vi.spyOn(console, "error").mockReturnValue(undefined)
      apiServiceSpy.getChapter.mockReturnValue(
        throwError(() => new Error("Not found")),
      )
      component.book = mockBooks[0] as unknown as Book
      const el = document.createElement("div")
      component.bookContainer = { nativeElement: el } as unknown as ElementRef
      apiServiceSpy.getChapter.mockReturnValueOnce(
        of({ bookId: "gen", number: 3, verses: [] } as unknown as Chapter),
      )
      component.getChapter(3)
      el.style.opacity = ""
      routerSpy.navigate.mockClear()

      component.getChapter(4)
      await vi.advanceTimersByTimeAsync(0)

      expect(routerSpy.navigate).toHaveBeenCalledWith(
        ["/", "1-genesis", "3"],
        REVERT,
      )
      expect(el.style.opacity).not.toBe("0")
      expect(snackBarSpy.open).toHaveBeenCalledWith(
        "Não foi possível carregar o capítulo. Tente novamente.",
        "OK",
        { duration: 4000 },
      )
    })

    // The apps replace on chapter steps: the failed chapter's entry is the
    // shown one's, so it is replaced as before.
    it("reverts a failed chapter with a plain replace in the native apps", async () => {
      vi.useFakeTimers()
      vi.spyOn(console, "error").mockReturnValue(undefined)
      vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true)
      component.book = mockBooks[0] as unknown as Book
      component.bookContainer = {
        nativeElement: document.createElement("div"),
      } as unknown as ElementRef
      apiServiceSpy.getChapter.mockReturnValueOnce(
        of({ bookId: "gen", number: 3, verses: [] } as unknown as Chapter),
      )
      component.getChapter(3)
      routerSpy.navigate.mockClear()
      apiServiceSpy.getChapter.mockReturnValue(
        throwError(() => new Error("Not found")),
      )

      component.getChapter(4)
      await vi.advanceTimersByTimeAsync(0)

      expect(routerSpy.navigate).toHaveBeenCalledWith(["/", "1-genesis", "3"], {
        replaceUrl: true,
      })
    })

    // Génesis 5's text stayed on screen labelled João 5; from Génesis 50 the
    // URL became a chapter João lacks, and the reader landed on not-found.
    it("stays on the book shown when another book's chapter fails to load", () => {
      vi.spyOn(console, "error").mockReturnValue(undefined)
      bookServiceSpy.getUrlAbrv.mockImplementation((book: Book) => book.id)
      fixture.detectChanges()
      component.bookDrawer = createSpyObj("MatDrawer", ["close"]) as never

      bookServiceSpy.findBook.mockReturnValue({
        id: "jhn",
        chapterCount: 21,
        introduction: [{}],
      } as unknown as Book)
      apiServiceSpy.getChapter.mockReturnValue(
        throwError(() => new Error("Offline")),
      )
      ;(
        routeMock as {
          paramMap: BehaviorSubject<Map<string, string>>
        }
      ).paramMap.next(
        new Map([
          ["book", "jhn"],
          ["chapter", "3"],
        ]),
      )

      expect(component.book.id).toBe("gen")
      expect(routerSpy.navigate).toHaveBeenCalledWith(["/", "gen", "1"], REVERT)
      expect(component.chaptersWithIntro.some((c) => c.number === 0)).toBe(
        false,
      )
      // The shown book's, not John's.
      expect(component.nextChapterLink).toEqual(["/", "gen", "2"])
    })

    // /ex/intro on a book without one sets chapter 1 before loading it: on a
    // failure the URL read /gn/1 over Génesis 5, and nothing reloaded.
    it("stays on the chapter shown when a redirected /intro fails to load", () => {
      vi.spyOn(console, "error").mockReturnValue(undefined)
      bookServiceSpy.getUrlAbrv.mockImplementation((book: Book) => book.id)
      fixture.detectChanges()
      apiServiceSpy.getChapter.mockReturnValue(
        of({ bookId: "gen", number: 5, verses: [] } as unknown as Chapter),
      )
      component.getChapter(5)
      expect(component.chapterNumber).toBe(5)
      // After the chapter's own change detection, which sets the drawer anew.
      component.bookDrawer = createSpyObj("MatDrawer", ["close"]) as never

      bookServiceSpy.findBook.mockReturnValue({
        id: "exo",
        chapterCount: 40,
      } as unknown as Book)
      apiServiceSpy.getChapter.mockReturnValue(
        throwError(() => new Error("Offline")),
      )
      ;(
        routeMock as { paramMap: BehaviorSubject<Map<string, string>> }
      ).paramMap.next(
        new Map([
          ["book", "exo"],
          ["chapter", "intro"],
        ]),
      )

      expect(component.book.id).toBe("gen")
      expect(component.chapterNumber).toBe(5)
      expect(routerSpy.navigate).toHaveBeenLastCalledWith(
        ["/", "gen", "5"],
        REVERT,
      )
    })

    it("should revert URL with replaceUrl and not reset container when NetworkService reports offline", async () => {
      vi.useFakeTimers()
      vi.spyOn(console, "error").mockReturnValue(undefined)
      ;(
        networkServiceSpy as unknown as {
          isOffline: boolean
        }
      ).isOffline = true
      apiServiceSpy.getChapter.mockReturnValue(
        throwError(() => new Error("Network error")),
      )
      component.book = mockBooks[0] as unknown as Book
      const el = document.createElement("div")
      component.bookContainer = { nativeElement: el } as unknown as ElementRef
      apiServiceSpy.getChapter.mockReturnValueOnce(
        of(mockChapter as unknown as Chapter),
      )
      component.getChapter(1)
      el.style.opacity = ""

      component.getChapter(2)
      await vi.advanceTimersByTimeAsync(0)
      expect(routerSpy.navigate).toHaveBeenCalledWith(
        ["/", "1-genesis", "1"],
        REVERT,
      )
      expect(el.style.opacity).not.toBe("0")
      expect(snackBarSpy.open).toHaveBeenCalledWith(
        "Sem ligação. Este capítulo ainda não está disponível offline.",
        "OK",
        { duration: 4000 },
      )
    })

    it("should scroll to a requested verse on the About page", async () => {
      vi.useFakeTimers()
      bookServiceSpy.findBook.mockReturnValue(mockBooks[1] as unknown as Book)
      component.book = mockBooks[1] as unknown as Book

      component.getChapter(1, { number: 10 })
      await vi.advanceTimersByTimeAsync(0)
      expect(animationServiceSpy.scrollToVerseElement).toHaveBeenCalled()
    })
  })

  // The iOS toolbar's arrows and passage picker (HeaderComponent outputs).
  describe("stepping and picking a passage", () => {
    beforeEach(() => {
      component.book = mockBooks[0] as unknown as Book
      component.viewMode = "scrolling"
    })

    function at(chapter: number): void {
      component.chapterNumber = chapter
      component.chapter = { bookId: "gen", number: chapter } as Chapter
    }

    it("can step between chapters, but not past the first or last", () => {
      at(1)
      expect(component.canGoPrevious).toBe(false)
      expect(component.canGoNext).toBe(true)

      at(50)
      expect(component.canGoPrevious).toBe(true)
      expect(component.canGoNext).toBe(false)
    })

    it("can step back to the introduction", () => {
      component.book = {
        ...(mockBooks[0] as unknown as Book),
        introduction: [{ type: "introParagraph", text: "intro" }],
      }
      at(1)
      expect(component.canGoPrevious).toBe(true)
    })

    it("steps through pages before chapters in paged mode", () => {
      component.viewMode = "paged"
      at(50)
      component.isLastPage = false
      expect(component.canGoNext).toBe(true)

      component.isLastPage = true
      expect(component.canGoNext).toBe(false)
    })

    it("has nowhere to step on the About page or before the text loads", () => {
      at(1)
      component.chapter = undefined as unknown as Chapter
      expect(component.canGoNext).toBe(false)

      component.book = mockBooks[1] as unknown as Book
      at(1)
      expect(component.canGoPrevious).toBe(false)
      expect(component.canGoNext).toBe(false)
    })

    it("steps like the swipes do", () => {
      at(2)
      component.stepForward()
      expect(routerSpy.navigate).toHaveBeenCalledWith(
        ["/", "1-genesis", "3"],
        STEP,
      )
    })

    it("opens the passage picked", () => {
      component.goToPassage({ bookId: "gen", chapter: 7 })
      expect(routerSpy.navigate).toHaveBeenCalledWith(["/", "1-genesis", "7"])

      component.goToPassage({ bookId: "gen", chapter: 0 })
      expect(routerSpy.navigate).toHaveBeenCalledWith([
        "/",
        "1-genesis",
        "intro",
      ])
    })

    it("opens chapter 1 of a book picked without a chapter", () => {
      component.goToPassage({ bookId: "gen" })
      expect(routerSpy.navigate).toHaveBeenCalledWith(["/", "1-genesis", "1"])
    })
  })

  describe("chapter cards", () => {
    /** The reader at `chapter`, as the Android app (or not) shows it. */
    async function readerAt(
      chapter: number,
      options: {
        android?: boolean
        viewMode?: "scrolling" | "paged"
        introduction?: boolean
      } = {},
    ): Promise<ComponentFixture<BibleReaderComponent>> {
      TestBed.resetTestingModule()
      await setUpTestBed({ imports: [RouterLink] })
      bookServiceSpy.findBook.mockReturnValue({
        ...mockBooks[0],
        shortName: "Génesis",
        name: "Livro do Génesis",
        ...(options.introduction && {
          introduction: [{ type: "p", text: "…" }],
        }),
      } as unknown as Book)
      preferencesServiceSpy.getViewMode.mockReturnValue(
        options.viewMode ?? "scrolling",
      )
      Object.assign(TestBed.inject(NativeChromeService), {
        android: options.android ?? true,
      })
      const cardFixture = TestBed.createComponent(BibleReaderComponent)
      cardFixture.detectChanges()
      cardFixture.componentInstance.getChapter(chapter)
      await cardFixture.whenStable()
      cardFixture.componentRef.changeDetectorRef.markForCheck()
      cardFixture.detectChanges()
      return cardFixture
    }

    const cards = (cardFixture: ComponentFixture<BibleReaderComponent>) =>
      cardFixture.debugElement.queryAll(By.css("a.chapter-card"))

    // The next chapter is the › arrow's: a card after every chapter only
    // repeated it.
    it("leaves the next chapter to the arrows", async () => {
      expect(cards(await readerAt(5)).length).toBe(0)
    })

    // Above chapter 1 the card leads to the introduction, which otherwise
    // only the picker shows; elsewhere ‹ is at hand at a chapter's top.
    it("leads to the introduction from above chapter 1", async () => {
      const cardFixture = await readerAt(1, { introduction: true })
      const [intro, ...others] = cards(cardFixture)
      expect(others).toEqual([])
      expect(intro.nativeElement.textContent).toContain("Antes do capítulo 1")
      expect(intro.nativeElement.textContent).toContain(
        "Introdução ao Livro do Génesis",
      )
      expect(cardFixture.componentInstance.previousChapterLink).toEqual([
        "/",
        "1-genesis",
        "intro",
      ])
    })

    // Text under opacity made Android's WebView draw Ester 1 with other verses
    // over its first lines.
    it("quiets its first line by its colour, not by opacity", async () => {
      const [intro] = cards(await readerAt(1, { introduction: true }))
      const line = intro.query(By.css(".chapter-card-kicker")).nativeElement
      expect(getComputedStyle(line).opacity).toBe("1")
      expect(getComputedStyle(line).color).not.toBe(
        getComputedStyle(intro.nativeElement).color,
      )
    })

    // A step on from chapter 1 moved the shared ‹ link to chapter 1: the card,
    // still there while chapter 2 came, led back to chapter 1.
    it("still leads to the introduction while a step on is under way", async () => {
      const cardFixture = await readerAt(1, { introduction: true })
      const reader = cardFixture.componentInstance
      routerSpy.navigate.mockReturnValue(new Promise(() => {}))
      reader.goToNextChapter()
      cardFixture.detectChanges()

      // What the card links to, while ‹ points past chapter 2's way.
      expect(reader.introLink).toEqual(["/", "1-genesis", "intro"])
      const [intro] = cards(cardFixture)
      intro.nativeElement.dispatchEvent(
        new MouseEvent("click", { button: 0, cancelable: true }),
      )

      // The step it takes heads for the introduction: › goes on to chapter 1.
      expect(reader.isNavigatingBackwards).toBe(true)
      expect(reader.nextChapterLink).toEqual(["/", "1-genesis", "1"])
    })

    it("has nothing above chapter 1 of a book without an introduction", async () => {
      expect(cards(await readerAt(1)).length).toBe(0)
    })

    // Génesis 50 was a dead end.
    // Only the Android app had a way on, and not in page view: elsewhere › was
    // greyed out and nothing said where to go (three testers).
    it.each([
      ["on Android", { android: true }],
      ["on the web and iOS", { android: false }],
      ["in page view, after the last verse", { viewMode: "paged" as const }],
    ])(
      "leads on to the next book from a book's last chapter, %s",
      async (_, options) => {
        bookServiceSpy.findBookById.mockImplementation((id: string) =>
          id === "exo"
            ? ({ id: "exo", shortName: "Êxodo", chapterCount: 40 } as Book)
            : undefined,
        )
        bookServiceSpy.getUrlAbrv.mockImplementation((book: Book) =>
          book.id === "exo" ? "2-exodo" : "1-genesis",
        )
        const cardFixture = await readerAt(50, options)
        const [next, ...others] = cards(cardFixture)

        expect(others).toEqual([])
        expect(next.nativeElement.closest(".bookBlock")).not.toBeNull()
        expect(next.nativeElement.textContent).toContain("Livro seguinte")
        expect(next.nativeElement.textContent).toContain("Êxodo 1")
        expect(cardFixture.componentInstance.nextBookLink).toEqual([
          "/",
          "2-exodo",
          "1",
        ])
      },
    )

    // Pages turn back into the introduction at the first one.
    it("leaves the introduction's out of pages", async () => {
      expect(
        cards(await readerAt(1, { viewMode: "paged", introduction: true }))
          .length,
      ).toBe(0)
    })

    it("leaves the introduction's to the Android app", async () => {
      expect(
        cards(await readerAt(1, { android: false, introduction: true })).length,
      ).toBe(0)
    })
  })

  describe("iOS native bars", () => {
    it("hides them as the text scrolls, until the text goes away", () => {
      const stop = vi.fn().mockName("stop")
      const track = vi
        .spyOn(TestBed.inject(NativeChromeService), "trackScroll")
        .mockReturnValue(stop)
      const scroller = document.createElement("div")

      component.drawerContent = new ElementRef(scroller)
      expect(track).toHaveBeenCalledTimes(1)
      expect(track).toHaveBeenCalledWith(scroller)

      component.drawerContent = undefined
      expect(stop).toHaveBeenCalledTimes(1)

      component.drawerContent = new ElementRef(scroller)
      fixture.destroy()
      expect(stop).toHaveBeenCalledTimes(2)
    })
  })

  // On the web the reader hosts the +365 plan too: it had no header.
  it("hosts the +365 plan under its header, named as it", async () => {
    TestBed.resetTestingModule()
    ;(routeMock as { snapshot: { data: object } }).snapshot.data = {
      indexPage: IndexPageStub,
      pageBook: MAIS365_BOOK,
    }
    await setUpTestBed({ imports: [NgComponentOutlet, MatSidenavModule] })
    fixture = TestBed.createComponent(BibleReaderComponent, {
      inferTagName: true,
    })
    fixture.detectChanges()
    await fixture.whenStable()
    const host = fixture.nativeElement as HTMLElement

    expect(fixture.componentInstance.book).toBe(MAIS365_BOOK)
    const header = host.querySelector("header") as unknown as {
      book: Book
      indexShareText: string | null
    }
    expect(header.book).toBe(MAIS365_BOOK)
    expect(header.indexShareText).toBeNull()
    expect(host.querySelector(".index-block index-page-stub")).not.toBeNull()
    expect(preferencesServiceSpy.setLastBookId).not.toHaveBeenCalled()
  })

  // On the web the reader hosts the index, as it does the About page.
  describe("hosting the Índice Bíblico-Pastoral", () => {
    let host: HTMLElement

    beforeEach(async () => {
      TestBed.resetTestingModule()
      ;(routeMock as { snapshot: { data: object } }).snapshot.data = {
        indexPage: IndexPageStub,
      }
      await setUpTestBed({ imports: [NgComponentOutlet, MatSidenavModule] })
      // A <bible-reader> host, for the rules in styles.css.
      fixture = TestBed.createComponent(BibleReaderComponent, {
        inferTagName: true,
      })
      component = fixture.componentInstance
      host = fixture.nativeElement
      fixture.detectChanges()
      await fixture.whenStable()
    })

    /** What the reader binds on the header (unknown here: its DOM properties). */
    const header = () =>
      host.querySelector("header") as unknown as {
        book: Book
        indexShareText: string | null
      }

    it("shows its page, with no chapter to load and no redirect", () => {
      expect(component.book.id).toBe("indice")
      expect(component.chapterNumber).toBe(1)
      expect(host.querySelector("index-page-stub")?.textContent).toBe("Temas")
      expect(apiServiceSpy.getChapter).not.toHaveBeenCalled()
      expect(bookServiceSpy.findUrlBook).not.toHaveBeenCalled()
      expect(routerSpy.navigate).not.toHaveBeenCalled()
    })

    it("is no passage to reopen, and leaves its title to its page", () => {
      expect(preferencesServiceSpy.setLastBookId).not.toHaveBeenCalled()
      expect(preferencesServiceSpy.setLastChapterNumber).not.toHaveBeenCalled()
      expect(seoServiceSpy.updateForChapter).not.toHaveBeenCalled()
    })

    it("has no chapters to step through, nor the reading tools", () => {
      component.viewMode = "paged"
      setAutoScrollPreference(component, true)
      ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
      fixture.detectChanges()

      expect(component.effectiveViewMode).toBe("scrolling")
      expect(component.canGoPrevious).toBe(false)
      expect(component.canGoNext).toBe(false)
      for (const selector of [
        ".floating-nav-button",
        ".chapter-card",
        ".copyright-footer",
        "app-auto-scroll-controls",
      ]) {
        expect(host.querySelector(selector)).toBeNull()
      }
    })

    // Its sticky bars and letter bar scroll with the window.
    it("takes its own width, in the window's scroll, the book list over it", () => {
      expect(host.querySelector(".bookBlock")).toBeNull()
      expect(host.querySelector(".index-block index-page-stub")).not.toBeNull()
      const content = host.querySelector("mat-drawer-content") as HTMLElement
      expect(getComputedStyle(content).overflowY).toBe("visible")
      const drawer = host.querySelector("mat-drawer") as HTMLElement
      expect(getComputedStyle(drawer).position).toBe("fixed")
    })

    it("is not slid in, as that would carry its fixed letter bar with it", () => {
      expect(animationServiceSpy.scrollToTop).not.toHaveBeenCalled()
      expect(
        (host.querySelector("#bookContainer") as HTMLElement | null)?.style
          .opacity ?? "",
      ).toBe("")
    })

    it("opens at its top when picked from the book list, partway down", () => {
      const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {})

      component.goToPassage({ bookId: "indice" })

      expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "instant" })
    })

    it("holds the window still while the book list is over it", async () => {
      const root = document.documentElement
      expect(getComputedStyle(root).overflow).not.toBe("hidden")

      await component.bookDrawer.open()
      expect(getComputedStyle(root).overflow).toBe("hidden")

      await component.bookDrawer.close()
      expect(getComputedStyle(root).overflow).not.toBe("hidden")
    })

    it("names the theme open in the header, for its ribbon and its share", async () => {
      expect(header().book.id).toBe("indice")
      expect(header().indexShareText).toBe("Ler o Índice Bíblico-Pastoral.")

      TestBed.inject(PastoralIndexState).slug.set("amor")
      await fixture.whenStable()

      expect(header().book.id).toBe("indice/amor")
      expect(indexBookmarkLabel("indice/amor")).toBe("Amor")
      expect(header().indexShareText).toBe(
        "Ler Amor no Índice Bíblico-Pastoral.",
      )
    })

    it("opens the reader's book list on the index's entry", async () => {
      TestBed.inject(PastoralIndexState).slug.set("amor")
      await fixture.whenStable()

      component.openBookDrawer({ open: true })
      await fixture.whenStable()

      expect(component.bookDrawer.opened).toBe(true)
      const list = host.querySelector("book-selector") as unknown as {
        selectedBookId: string
      }
      expect(list.selectedBookId).toBe("indice")
    })
  })
})
