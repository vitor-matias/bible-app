import { Location, NgTemplateOutlet } from "@angular/common"
import { ApplicationRef, NO_ERRORS_SCHEMA } from "@angular/core"
import { ComponentFixture, TestBed } from "@angular/core/testing"
import {
  MatBottomSheet,
  type MatBottomSheetRef,
} from "@angular/material/bottom-sheet"
import { MatSnackBar } from "@angular/material/snack-bar"
import {
  ActivatedRoute,
  convertToParamMap,
  type ParamMap,
  type Params,
  Router,
} from "@angular/router"
import {
  BehaviorSubject,
  from,
  Observable,
  of,
  ReplaySubject,
  Subject,
  throwError,
} from "rxjs"
import type { Mock } from "vitest"
import { AnalyticsService } from "../../services/analytics.service"
import { BackButtonService } from "../../services/back-button.service"
import { BibleApiService } from "../../services/bible-api.service"
import {
  type BibleReference,
  BibleReferenceService,
  type VerseReference,
} from "../../services/bible-reference.service"
import { BookService } from "../../services/book.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import type {
  NativeChromeAction,
  SearchChrome,
} from "../../services/native-chrome.types"
import { NetworkService } from "../../services/network.service"
import { OfflineDataService } from "../../services/offline-data.service"
import { OfflineSearchService } from "../../services/offline-search.service"
import { PodcastPlayerService } from "../../services/podcast-player.service"
import {
  RETURN_TO_SEARCH,
  SearchMemoryService,
} from "../../services/search-memory.service"
import { SeoService } from "../../services/seo.service"
import { ThemeService } from "../../services/theme.service"
import { type ToastOptions, ToastService } from "../../services/toast.service"
import { contrastRatio } from "../../testing/contrast"
import { cssColor } from "../../testing/selected-state"
import { createSpyObj, lastCall, type SpyObj } from "../../testing/spy-obj"
import { NowPlayingComponent } from "../now-playing/now-playing.component"
import { firstLine, SearchComponent, TYPING_PAUSE_MS } from "./search.component"

// How the edition sets Psalm 23,1 and 94,1.
describe("firstLine", () => {
  const verse = (text: Verse["text"]) =>
    ({ bookId: "psa", chapterNumber: 23, number: 1, text }) as Verse

  it("skips a psalm's heading for the line people know", () => {
    expect(
      firstLine(
        verse([
          { type: "quote", text: "\u200b", identLevel: 1 },
          { type: "text", text: "Salmo de David." },
          { type: "paragraph", text: "\n" },
          { type: "quote", text: "O ", identLevel: 1 },
          { type: "text", text: "Senhor" },
          { type: "text", text: " é meu pastor: nada me falta." },
        ]),
      ),
    ).toBe("O Senhor é meu pastor: nada me falta.")
  })

  it("takes the first line of verse otherwise", () => {
    expect(
      firstLine(
        verse([
          { type: "quote", text: "\u200b", identLevel: 1 },
          { type: "text", text: "Ó " },
          { type: "text", text: "Senhor" },
          { type: "text", text: ", Deus vingador," },
          {
            type: "quote",
            text: "ó Deus vingador, manifesta-te!",
            identLevel: 1,
          },
          { type: "paragraph", text: "\n" },
        ]),
      ),
    ).toBe("Ó Senhor, Deus vingador,")
  })
})

describe("SearchComponent", () => {
  let component: SearchComponent
  let fixture: ComponentFixture<SearchComponent>
  let apiService: SpyObj<BibleApiService>
  let referenceService: SpyObj<BibleReferenceService>
  let bookService: SpyObj<BookService>
  let snackBar: SpyObj<MatSnackBar>
  let router: SpyObj<Router>
  let analyticsService: SpyObj<AnalyticsService>
  let routeMock: ActivatedRoute
  let queryParamMapSubject: BehaviorSubject<ParamMap>
  let seoService: SpyObj<SeoService>
  let network: {
    isOffline: boolean
    isOffline$: BehaviorSubject<boolean>
  }
  let offlineSearch: SpyObj<OfflineSearchService>
  let location: SpyObj<Location>
  /** How the navigation to the page came about (Router.currentNavigation). */
  let navigationTrigger: "imperative" | "popstate" | null
  let observerCallback: IntersectionObserverCallback | null
  let observerOptions: IntersectionObserverInit | undefined
  /** What the live observer watches; the page keeps one at a time. */
  let observed: Element | null
  let originalIntersectionObserver: typeof IntersectionObserver | undefined

  class MockIntersectionObserver implements IntersectionObserver {
    root: Element | Document | null = null
    rootMargin = ""
    scrollMargin = ""
    thresholds = [1]

    constructor(
      callback: IntersectionObserverCallback,
      options?: IntersectionObserverInit,
    ) {
      observerCallback = callback
      observerOptions = options
    }

    observe(target: Element): void {
      observed = target
    }

    unobserve(_target: Element): void {}

    disconnect(): void {
      observed = null
    }

    takeRecords(): IntersectionObserverEntry[] {
      return []
    }
  }

  beforeEach(async () => {
    apiService = createSpyObj("BibleApiService", [
      "getVerse",
      "getChapter",
      "search",
    ])
    // A chapter without the verse asked for, unless a spec says otherwise.
    apiService.getChapter.mockReturnValue(
      of({ verses: [] } as unknown as Chapter),
    )
    referenceService = createSpyObj("BibleReferenceService", [
      "extract",
      "asTyped",
      "withWholeTitles",
      "tidyTyped",
    ])
    referenceService.asTyped.mockImplementation((query: string) => query)
    referenceService.withWholeTitles.mockImplementation((text: string) => text)
    referenceService.tidyTyped.mockImplementation((query: string) => query)
    bookService = createSpyObj("BookService", [
      "findBook",
      "findBookById",
      "findTypedBook",
      "getUrlAbrv",
      "getChapterUrlSegment",
      "initializeBooks",
    ])
    bookService.initializeBooks.mockResolvedValue(undefined)
    // The links' addresses, as the reader writes them.
    bookService.getUrlAbrv.mockImplementation(BookService.prototype.getUrlAbrv)
    bookService.getChapterUrlSegment.mockImplementation(
      BookService.prototype.getChapterUrlSegment,
    )
    ;(
      bookService as {
        books$: Observable<Book[]>
      }
    ).books$ = of([{ id: "gen" } as Book])
    // As BookService does it: the book findBook finds, but never the About
    // page it falls back to, nor an introduction.
    bookService.findTypedBook.mockImplementation((text: string) => {
      const book = bookService.findBook(text)
      return book && !book.introSlug && book.id !== "about" ? book : undefined
    })
    location = createSpyObj("Location", ["back", "replaceState", "getState"])
    snackBar = createSpyObj("MatSnackBar", ["open"])
    snackBar.open.mockReturnValue({
      onAction: () => new Subject<void>(),
      afterDismissed: () => new Subject<void>(),
      dismiss: () => {},
    } as unknown as ReturnType<MatSnackBar["open"]>)
    router = createSpyObj("Router", ["navigate"])
    router.navigate.mockResolvedValue(true)
    Object.assign(router, { events: new Subject() })
    navigationTrigger = null
    ;(
      router as {
        currentNavigation: unknown
      }
    ).currentNavigation = () =>
      navigationTrigger && { trigger: navigationTrigger }
    analyticsService = createSpyObj("AnalyticsService", ["track"])
    analyticsService.track.mockResolvedValue(undefined)
    queryParamMapSubject = new BehaviorSubject(convertToParamMap({}))
    routeMock = {
      snapshot: { queryParamMap: convertToParamMap({}) },
      queryParamMap: queryParamMapSubject.asObservable(),
    } as ActivatedRoute
    seoService = createSpyObj("SeoService", ["updateForSearch"])
    network = { isOffline: false, isOffline$: new BehaviorSubject(false) }
    offlineSearch = createSpyObj("OfflineSearchService", ["search"])
    offlineSearch.search.mockResolvedValue(null)
    observerCallback = null
    observerOptions = undefined
    observed = null
    originalIntersectionObserver = globalThis.IntersectionObserver

    globalThis.IntersectionObserver =
      MockIntersectionObserver as typeof IntersectionObserver

    await TestBed.configureTestingModule({
      imports: [SearchComponent],
      providers: [
        { provide: BibleApiService, useValue: apiService },
        { provide: BibleReferenceService, useValue: referenceService },
        { provide: BookService, useValue: bookService },
        { provide: MatSnackBar, useValue: snackBar },
        { provide: Router, useValue: router },
        { provide: AnalyticsService, useValue: analyticsService },
        { provide: ActivatedRoute, useValue: routeMock },
        { provide: SeoService, useValue: seoService },
        { provide: NetworkService, useValue: network },
        { provide: OfflineSearchService, useValue: offlineSearch },
        { provide: Location, useValue: location },
      ],
    })
      .overrideComponent(SearchComponent, {
        set: { schemas: [NO_ERRORS_SCHEMA], imports: [NgTemplateOutlet] },
      })
      .compileComponents()

    fixture = TestBed.createComponent(SearchComponent, { inferTagName: true })
    component = fixture.componentInstance
  })

  afterEach(() => {
    if (originalIntersectionObserver) {
      globalThis.IntersectionObserver = originalIntersectionObserver
    } else {
      delete (
        globalThis as {
          IntersectionObserver?: typeof IntersectionObserver
        }
      ).IntersectionObserver
    }
  })

  it("should create", () => {
    expect(component).toBeTruthy()
  })

  // The body reserves the navigation bar's strip; a full-height results list
  // ran through it, leaving the last results under the bar.
  it("ends the results above the bottom system inset", () => {
    fixture.detectChanges()
    const host = fixture.nativeElement as HTMLElement
    const container = host.querySelector(".search-container") as HTMLElement

    host.style.setProperty("--app-inset-bottom", "0px")
    const withoutInset = container.getBoundingClientRect().height
    host.style.setProperty("--app-inset-bottom", "100px")
    const withInset = container.getBoundingClientRect().height

    expect(withoutInset - withInset).toBeCloseTo(100, 0)
  })

  it("starts the results' height below the header", () => {
    fixture.detectChanges()
    const host = fixture.nativeElement as HTMLElement
    const container = host.querySelector(".search-container") as HTMLElement

    host.style.setProperty("--app-header-height", "56px")
    const below56 = container.getBoundingClientRect().height
    host.style.setProperty("--app-header-height", "96px")
    const below96 = container.getBoundingClientRect().height

    expect(below56 - below96).toBeCloseTo(40, 0)
  })

  // In vh, a phone browser's toolbar covered the last results. Read from the
  // rules: here, with no toolbar, vh and dvh measure the same.
  it("sizes the results by the visible height, toolbar excluded", () => {
    fixture.detectChanges()
    const container = (fixture.nativeElement as HTMLElement).querySelector(
      ".search-container",
    ) as HTMLElement

    const heights = Array.from(document.styleSheets)
      .flatMap((sheet) => Array.from(sheet.cssRules))
      .filter((rule) => rule instanceof CSSStyleRule)
      .filter((rule) => container.matches(rule.selectorText))
      .map((rule) => rule.style.height)
      .filter(Boolean)

    expect(heights.length).toBeGreaterThan(0)
    for (const height of heights) expect(height).toContain("100dvh")
  })

  describe("the book filter", () => {
    const verse = (bookId: string) =>
      ({
        bookId,
        chapterNumber: 1,
        number: 1,
        text: [{ type: "text", text: "luz" }],
      }) as unknown as Verse
    const host = () => fixture.nativeElement as HTMLElement

    const choose = async (value: string) => {
      component.setBooks(value)
      await fixture.whenStable()
      fixture.detectChanges()
    }

    beforeEach(async () => {
      referenceService.extract.mockReturnValue([])
      apiService.search.mockReturnValue(
        of({ verses: [], total: 0, currentPage: 1, totalPages: 0 }),
      )
      fixture.detectChanges()
      await component.onSearchSubmit("luz")
      fixture.detectChanges()
    })

    it("searches the mix chosen in the sheet, in the Bible's order", async () => {
      const sheet = TestBed.inject(MatBottomSheet)
      vi.spyOn(sheet, "open").mockReturnValue({
        dismiss: () => {},
        afterDismissed: () => of("rom,gen"),
      } as unknown as MatBottomSheetRef)

      ;(host().querySelector(".search-filter") as HTMLButtonElement).click()
      await vi.waitFor(() =>
        expect(lastCall(apiService.search)).toEqual([
          "luz",
          1,
          undefined,
          "gen,rom",
        ]),
      )
    })

    it("opens one sheet, and none once the page is gone", async () => {
      const open = vi.spyOn(TestBed.inject(MatBottomSheet), "open")
      let loaded = () => {}
      bookService.initializeBooks.mockReturnValue(
        new Promise<void>((resolve) => {
          loaded = resolve
        }) as ReturnType<BookService["initializeBooks"]>,
      )

      const first = component.openFilter()
      const second = component.openFilter()
      fixture.destroy()
      loaded()
      await Promise.all([first, second])

      expect(open).not.toHaveBeenCalled()
      expect(bookService.initializeBooks).toHaveBeenCalledTimes(1)
    })

    it("leaves the address alone under the sheet, which a new one would close", async () => {
      const dismissed = new Subject<string | undefined>()
      vi.spyOn(TestBed.inject(MatBottomSheet), "open").mockReturnValue({
        dismiss: () => {},
        afterDismissed: () => dismissed,
      } as unknown as MatBottomSheetRef)
      await component.openFilter()
      // The sheet's own entry, as the website's Back has it.
      window.history.pushState({ appPanel: true }, "")
      location.replaceState.mockClear()

      await component.onSearchSubmit("paz")

      expect(location.replaceState).not.toHaveBeenCalled()
      dismissed.next(undefined)
      expect(location.replaceState).not.toHaveBeenCalled()
      window.history.back()
      await vi.waitFor(() =>
        expect(location.replaceState).toHaveBeenCalledWith("/search", "q=paz"),
      )
    })

    it("takes the sheet with it when the page goes", async () => {
      const dismiss = vi.fn()
      vi.spyOn(TestBed.inject(MatBottomSheet), "open").mockReturnValue({
        dismiss,
        afterDismissed: () => new Subject(),
      } as unknown as MatBottomSheetRef)
      await component.openFilter()

      fixture.destroy()

      expect(dismiss).toHaveBeenCalled()
    })

    it("has Back close the sheet", async () => {
      const dismiss = vi.fn()
      vi.spyOn(TestBed.inject(MatBottomSheet), "open").mockReturnValue({
        dismiss,
        afterDismissed: () => new Subject(),
      } as unknown as MatBottomSheetRef)

      await component.openFilter()

      expect(TestBed.inject(BackButtonService).closeTopmost()).toBe(true)
      expect(dismiss).toHaveBeenCalled()
    })

    it("offers the book search was opened from, one tap each way", async () => {
      fixture.destroy()
      Object.assign(router, {
        currentNavigation: () => ({
          previousNavigation: { finalUrl: "/gn/3?verseStart=2" },
        }),
      })
      Object.assign(bookService, {
        findBookByUrlAbrv: (abrv: string) =>
          abrv === "gn" ? ({ id: "gen", shortName: "Génesis" } as Book) : null,
      })
      fixture = TestBed.createComponent(SearchComponent, { inferTagName: true })
      component = fixture.componentInstance
      fixture.detectChanges()
      apiService.search.mockReturnValue(
        of({
          verses: [verse("gen")],
          total: 1,
          currentPage: 1,
          totalPages: 1,
        }),
      )
      await component.onSearchSubmit("luz")
      fixture.detectChanges()
      const offer = () =>
        host().querySelector(".book-offer") as HTMLButtonElement
      expect(offer().textContent).toContain("Procurar só em Génesis")

      offer().click()
      await fixture.whenStable()
      fixture.detectChanges()
      expect(lastCall(apiService.search)).toEqual(["luz", 1, undefined, "gen"])
      expect(offer().textContent).toContain("Procurar em toda a Bíblia")

      offer().click()
      await fixture.whenStable()
      expect(lastCall(apiService.search)).toEqual(["luz", 1])
    })

    const openedAfter = (previous: string, trigger?: string, info?: string) => {
      fixture.destroy()
      Object.assign(router, {
        currentNavigation: () => ({
          trigger,
          extras: { info },
          previousNavigation: { finalUrl: previous },
        }),
      })
      Object.assign(bookService, {
        findBookByUrlAbrv: (abrv: string) =>
          ({
            gn: { id: "gen", shortName: "Génesis" },
            jo: { id: "jhn", shortName: "João" },
            sobre: { id: "about", shortName: "Sobre" },
          })[abrv] ?? null,
      })
      fixture = TestBed.createComponent(SearchComponent, { inferTagName: true })
      component = fixture.componentInstance
      fixture.detectChanges()
    }
    const offered = () =>
      host().querySelector(".book-offer")?.textContent?.trim()

    it("widens any other filter to the whole Bible, keeping none of it", () => {
      openedAfter("/gn/3")
      component.books = "gen,exo"

      expect(component.bookOffer?.value).toBe("")
    })

    it("says the new scope when nothing is searched yet", () => {
      openedAfter("/gn/3")
      bookService.findBook.mockReturnValue({
        id: "gen",
        shortName: "Génesis",
      } as Book)
      component.takeOffer("gen")

      expect(component.announcement).toBe("A procurar só em Génesis")
      expect(component.filter.offer?.value).toBe("")
    })

    it("scrolls with the results, and goes when there are none", async () => {
      openedAfter("/gn/3")
      apiService.search.mockReturnValue(
        of({ verses: [], total: 0, currentPage: 1, totalPages: 0 }),
      )
      await component.onSearchSubmit("luz")
      fixture.detectChanges()
      expect(offered()).toBeUndefined()

      component.searchResults = [{ bookId: "gen" } as never]
      expect(component.listShown).toBe(true)
      expect(component.bookOffer?.value).toBe("gen")
    })

    it("keeps the offer on screen while a typed reference hides the list", async () => {
      openedAfter("/gn/3")
      typeReference()
      apiService.search.mockReturnValue(page(1))
      await component.onSearchSubmit("luz")
      fixture.detectChanges()
      const inList = () => host().querySelector(".results-section .book-offer")
      expect(inList()).not.toBeNull()

      await component.onTyping("Jo 3")
      fixture.detectChanges()

      expect(component.referenceTyped).toBe(true)
      expect(inList()).toBeNull()
      expect(offered()).toContain("Procurar só em Génesis")
    })

    it("keeps offering the first book after Back from a result", () => {
      location.getState.mockReturnValue({ from: "gn" })
      openedAfter("/jo/8", "popstate")

      expect(offered()).toContain("Génesis")
    })

    it("keeps offering it after «Voltar à pesquisa»", async () => {
      openedAfter("/gn/3")
      await component.onSearchSubmit("luz")
      expect(location.replaceState.mock.calls.at(-1)?.[2]).toEqual({
        from: "gn",
      })
      ;(routeMock.snapshot as { queryParamMap: unknown }).queryParamMap =
        convertToParamMap({ q: "luz" })
      openedAfter("/jo/8", undefined, "return-to-search")

      expect(offered()).toContain("Génesis")
    })

    it("takes the page a share of the same words came over", () => {
      TestBed.inject(SearchMemoryService).origin = { term: "luz", from: "gn" }
      ;(routeMock.snapshot as { queryParamMap: unknown }).queryParamMap =
        convertToParamMap({ q: "luz" })
      openedAfter("/jo/8")

      expect(offered()).toContain("João")
    })

    it("keeps the book on the entry before anything is searched", () => {
      openedAfter("/gn/3")

      expect(location.replaceState).toHaveBeenLastCalledWith("/search", "", {
        from: "gn",
      })
    })

    it("offers no book on a return to words it has no origin for", () => {
      TestBed.inject(SearchMemoryService).origin = { term: "luz", from: "gn" }
      ;(routeMock.snapshot as { queryParamMap: unknown }).queryParamMap =
        convertToParamMap({ q: "paz" })
      openedAfter("/jo/8", undefined, "return-to-search")

      expect(host().querySelector(".book-offer")).toBeNull()
    })

    it("keeps a shared query in the address it writes as it opens", () => {
      ;(routeMock.snapshot as { queryParamMap: unknown }).queryParamMap =
        convertToParamMap({ q: "luz" })
      openedAfter("/gn/3")

      expect(location.replaceState).toHaveBeenCalledWith("/search", "q=luz", {
        from: "gn",
      })
    })

    it("forgets the scope it said once the filter changes elsewhere", async () => {
      openedAfter("/gn/3")
      component.takeOffer("gen")
      component.setBooks("")

      await component.onTyping("lu")
      await component.onTyping("")

      expect(component.announcement).toBe("")
    })

    it("forgets the scope said, behind a passage's notice too", async () => {
      openedAfter("/gn/3")
      typeReference()
      referenceService.extract.mockReturnValue([
        { book: "Jo", chapter: 99 } as BibleReference,
      ])
      component.takeOffer("gen")
      await component.onSearchSubmit("Jo 99")
      expect(component.noSuchPassage).toBe(true)

      component.setBooks("")
      // The notice stays through the filter change, until the field is edited.
      expect(component.noSuchPassage).toBe(true)
      expect(component.announcement).not.toBe("")
      await component.onTyping("")

      expect(component.announcement).toBe("")
    })

    it("restores no scope said before a first search left unanswered", async () => {
      openedAfter("/gn/3")
      typeReference()
      referenceService.extract.mockImplementation((text: string) =>
        text === "Jo 99" ? [{ book: "Jo", chapter: 99 } as BibleReference] : [],
      )
      apiService.search.mockReturnValue(new Subject())
      component.takeOffer("gen")
      void component.onSearchSubmit("luz")
      component.setBooks("")

      await component.onSearchSubmit("Jo 99")
      await component.onTyping("")

      expect(component.announcement).toBe("")
    })

    it("offers no book for a query shared into the open page", () => {
      openedAfter("/gn/3")
      expect(component.filter.offer).toBeDefined()

      queryParamMapSubject.next(convertToParamMap({ q: "paz" }))

      expect(component.filter.offer).toBeUndefined()
    })

    it("takes the book of the entry popped to within the open page", async () => {
      openedAfter("/gn/3")
      queryParamMapSubject.next(convertToParamMap({ q: "paz" }))
      expect(component.filter.offer).toBeUndefined()
      Object.assign(router, {
        currentNavigation: () => ({ trigger: "popstate", extras: {} }),
      })
      location.getState.mockReturnValue({ from: "gn" })

      const synced = vi.spyOn(
        component as unknown as { syncNativeChrome(query?: string): void },
        "syncNativeChrome",
      )

      // Back to the entry with no query, then Forward to one with another.
      queryParamMapSubject.next(convertToParamMap({}))
      expect(component.filter.offer?.value).toBe("gen")
      expect(synced).toHaveBeenCalled()
      await fixture.whenStable()
      expect(offered()).toContain("Génesis")

      location.getState.mockReturnValue({ from: "jo" })
      queryParamMapSubject.next(convertToParamMap({ q: "luz" }))
      expect(component.filter.offer?.value).toBe("jhn")
    })

    it("keeps the book when the way back reaches the open page", () => {
      openedAfter("/gn/3")
      const returning = () =>
        Object.assign(router, {
          currentNavigation: () => ({ extras: { info: RETURN_TO_SEARCH } }),
        })
      returning()

      queryParamMapSubject.next(convertToParamMap({ q: "amor" }))
      expect(component.filter.offer?.value).toBe("gen")

      TestBed.inject(SearchMemoryService).origin = { term: "paz", from: "jo" }
      queryParamMapSubject.next(convertToParamMap({ q: "paz" }))
      expect(component.filter.offer?.value).toBe("jhn")
    })

    it("gives the count back after a scope said over a typed reference", async () => {
      openedAfter("/gn/3")
      apiService.search.mockReturnValue(page(1))
      await component.onSearchSubmit("luz")
      const count = component.announcement
      typeReference()
      await component.onTyping("Jo 3")

      component.takeOffer("gen")
      component.takeOffer("")
      await component.onTyping("luz")

      expect(component.announcement).toBe(count)
    })

    it("leaves a passage's notice in the status when the offer is taken", async () => {
      openedAfter("/gn/3")
      typeReference()
      referenceService.extract.mockReturnValue([
        { book: "Jo", chapter: 99 } as BibleReference,
      ])
      await component.onSearchSubmit("Jo 99")
      const notice = component.announcement

      component.takeOffer("gen")

      expect(component.announcement).toBe(notice)
    })

    it("says the scope when the offer starts no search, until it changes", async () => {
      openedAfter("/gn/3")
      apiService.search.mockReturnValue(page(1))
      await component.onSearchSubmit("luz")
      typeReference()
      await component.onTyping("Jo 3")

      component.takeOffer("gen")
      // The stubbed lookup names no book but «Jo».
      expect(component.announcement).toContain("A procurar só em")

      component.setBooks("")
      expect(component.announcement).toBe("")
    })

    it("restores no scope said after a search, from a later one left", async () => {
      openedAfter("/gn/3")
      typeReference()
      referenceService.extract.mockImplementation((text: string) =>
        text === "Jo 99" ? [{ book: "Jo", chapter: 99 } as BibleReference] : [],
      )
      apiService.search.mockReturnValue(page(1))
      await component.onSearchSubmit("luz")
      void component.onTyping("paz")
      component.takeOffer("gen")
      apiService.search.mockReturnValue(new Subject())
      void component.onSearchSubmit("paz")

      await component.onSearchSubmit("Jo 99")
      await component.onTyping("")

      expect(component.announcement).toBe("1 resultado")
    })

    it.each<[string, Partial<SearchComponent>]>([
      ["is waited for", { pendingSearch: true }],
      ["is running", { isLoading: true }],
      ["asks which psalm", { psalmChoice: {} as never }],
      ["failed", { searchFailed: true }],
      ["has nothing stored", { nothingStored: true }],
    ])("keeps the offer while the search %s", (_, state) => {
      openedAfter("/gn/3")
      Object.assign(component, { hasSearched: true, searchResults: [] })
      expect(component.bookOffer).toBeNull()

      Object.assign(component, state)

      expect(component.bookOffer?.value).toBe("gen")
    })

    it("never breaks a book's name after its number", () => {
      openedAfter("/gn/3")
      Object.assign(bookService, {
        findBookByUrlAbrv: () =>
          ({ id: "1th", shortName: "1 Tessalonicenses" }) as Book,
      })

      expect(component.bookOffer?.label).toBe(
        "Procurar só em 1\u00a0Tessalonicenses",
      )
    })

    it("makes room for the offer above an empty page", () => {
      openedAfter("/gn/3")

      expect(host().querySelector("main")?.classList).toContain(
        "has-suggestion",
      )
    })

    it("keeps the origin for the words the way back returns to", async () => {
      openedAfter("/gn/3")
      apiService.search.mockReturnValue(page(1))
      await component.onSearchSubmit("luz")
      component.searchTerm = "amor"

      component.openPassage(
        { button: 0, preventDefault: () => {} } as MouseEvent,
        "gen",
        1,
      )

      expect(TestBed.inject(SearchMemoryService).origin).toEqual({
        term: "amor",
        from: "gn",
      })
    })

    it("knows the book by another of its names, not over an introduction", () => {
      Object.assign(bookService, {
        findUrlBook: () => ({ id: "gen", shortName: "Génesis" }) as Book,
      })
      openedAfter("/genesis/3")
      expect(component.bookOffer?.value).toBe("gen")

      openedAfter("/genesis/intro")
      expect(component.bookOffer).toBeNull()
    })

    it("says the whole Bible is back when nothing is searched yet", () => {
      openedAfter("/gn/3")
      component.takeOffer("gen")
      component.takeOffer("")

      expect(component.announcement).toBe("A procurar em toda a Bíblia")
    })

    it("offers no book for a page outside the canon", () => {
      openedAfter("/sobre")

      expect(host().querySelector(".book-offer")).toBeNull()
    })

    it("offers no book when search was not opened from one", () => {
      expect(host().querySelector(".book-offer")).toBeNull()
    })

    it("searches again within the group or book chosen", async () => {
      await choose("gen,exo,lev,num,deu")
      expect(lastCall(apiService.search)).toEqual([
        "luz",
        1,
        undefined,
        "gen,exo,lev,num,deu",
      ])

      await choose("jhn")
      expect(lastCall(apiService.search)).toEqual(["luz", 1, undefined, "jhn"])
    })

    it("offers the whole Bible again when the filter finds nothing", async () => {
      await choose("oba")

      const button = host().querySelector(
        ".search-everywhere",
      ) as HTMLButtonElement
      button.click()
      await fixture.whenStable()
      fixture.detectChanges()

      expect(lastCall(apiService.search)).toEqual(["luz", 1])
      expect(host().querySelector(".search-filter")?.textContent).toContain(
        "Toda a Bíblia",
      )
      expect(host().querySelector(".search-everywhere")).toBeNull()
    })

    it("filters the stored Bible's matches too", async () => {
      offlineSearch.search.mockResolvedValue([verse("gen"), verse("jhn")])
      network.isOffline = true

      await choose("jhn")

      expect(component.searchResults.map((v) => v.bookId)).toEqual(["jhn"])
      expect(component.totalResults).toBe(1)
    })

    it("searches words typed again after the filter changed under them", async () => {
      void component.onTyping("luzes")
      await choose("gen")
      void component.onTyping("luz")

      expect(component.pendingSearch).toBe(true)
    })

    const typeReference = () => {
      referenceService.extract.mockImplementation((text: string) =>
        text.startsWith("Jo")
          ? [{ book: "Jo", chapter: Number(text.slice(3)) } as BibleReference]
          : [],
      )
      bookService.findBook.mockImplementation((text: string) =>
        text === "Jo"
          ? ({
              id: "jhn",
              abrv: "Jo",
              shortName: "João",
              chapterCount: 21,
            } as Book)
          : (undefined as unknown as Book),
      )
    }
    const page = (total: number) =>
      of({
        verses: [verse("gen")],
        total,
        currentPage: 1,
        totalPages: total,
      })

    it("keeps the filter on Back from a psalm choice over other words", async () => {
      apiService.search.mockReturnValue(page(1))
      await choose("gen")
      referenceService.extract.mockReturnValue([
        { book: "Sl", chapter: 94 } as BibleReference,
      ])
      bookService.findBook.mockReturnValue({
        id: "psa",
        abrv: "Sl",
        shortName: "Salmos",
        chapterCount: 150,
      } as Book)
      await component.onSearchSubmit("Sl 94")
      expect(component.psalmChoice).not.toBeNull()
      referenceService.extract.mockReturnValue([])

      comeBack()

      await vi.waitFor(() => expect(component.books).toBe("gen"))
    })

    const namePsalm = () => {
      referenceService.extract.mockImplementation((text: string) =>
        text.startsWith("Sl")
          ? [
              {
                book: "Sl",
                chapter: 94,
                verses: text.includes(",")
                  ? [{ type: "single", verse: 1 }]
                  : undefined,
              } as BibleReference,
            ]
          : [],
      )
      bookService.findBook.mockReturnValue({
        id: "psa",
        abrv: "Sl",
        shortName: "Salmos",
        chapterCount: 150,
      } as Book)
    }

    it("keeps the filter picked through the psalm choice", async () => {
      namePsalm()
      void component.onTyping("Sl 94")
      await choose("gen")

      await component.onSearchSubmit("Sl 94")

      expect(component.books).toBe("gen")
    })

    it("does not search again when the filter changes over the psalm choice", async () => {
      namePsalm()
      await component.onSearchSubmit("Sl 94")
      fixture.detectChanges()
      const choice = component.psalmChoice
      apiService.search.mockClear()

      await choose("gen")

      expect(component.psalmChoice).toBe(choice)
      expect(component.books).toBe("gen")
      expect(apiService.search).not.toHaveBeenCalled()
    })

    it("keeps the filter picked for newer words past a late psalm lookup", async () => {
      namePsalm()
      const chapter = new Subject<Chapter>()
      apiService.getChapter.mockReturnValue(chapter)
      const opening = component.onSearchSubmit("Sl 94,1")
      await choose("gen")
      void component.onTyping("amor")

      chapter.next({ number: 94, verses: [] } as unknown as Chapter)
      chapter.complete()
      await opening

      expect(component.books).toBe("gen")
    })

    it("keeps the filter picked for newer words past a late lookup", async () => {
      typeReference()
      const verseLookup = new Subject<Verse>()
      apiService.getVerse.mockReturnValue(verseLookup)
      const opening = component.onSearchSubmit("Jo 3")
      await choose("gen")
      void component.onTyping("amor")

      verseLookup.next(verse("jhn"))
      verseLookup.complete()
      await opening

      expect(component.books).toBe("gen")
    })

    it("searches a query shared into the open page over the whole Bible", async () => {
      await choose("gen")
      apiService.search.mockClear()

      queryParamMapSubject.next(convertToParamMap({ q: "paz" }))

      await vi.waitFor(() =>
        expect(apiService.search).toHaveBeenCalledWith("paz", 1),
      )
      expect(component.books).toBe("")
    })

    it("takes the entry's filter on Back within the open page", async () => {
      await choose("gen")
      const entry = location.replaceState.mock.calls.at(-1)?.[2]
      queryParamMapSubject.next(convertToParamMap({ q: "paz" }))
      await vi.waitFor(() =>
        expect(apiService.search).toHaveBeenCalledWith("paz", 1),
      )

      navigationTrigger = "popstate"
      location.getState.mockReturnValue(entry)
      queryParamMapSubject.next(convertToParamMap({ q: "luz" }))

      await vi.waitFor(() => expect(component.books).toBe("gen"))
    })

    it("takes an abandoned search's filter back off the entry", async () => {
      typeReference()
      apiService.search.mockReturnValue(new Subject())
      await choose("gen")

      await component.onSearchSubmit("Jo 99")
      // The words' own list is back with their address, and no filter on it.
      component.onTyping("luz")

      expect(location.replaceState.mock.calls.at(-1)).toEqual([
        "/search",
        "q=luz",
      ])
    })

    it("opens no psalm offered when a filter searches the words again", async () => {
      component.passageSuggestions = [
        {
          label: "Abrir Salmo 119",
          query: "luz",
          psalm: {
            book: { id: "psa" } as Book,
            chapter: 119,
            pairedPsalm: true,
          },
        },
      ]
      apiService.search.mockClear()

      await choose("gen")

      expect(apiService.getVerse).not.toHaveBeenCalled()
      expect(lastCall(apiService.search)).toEqual(["luz", 1, undefined, "gen"])
    })

    it("brings no theme back for a cleared field when a filter searches again", async () => {
      await component.onSearchSubmit("amor")
      expect(component.themes).not.toEqual([])
      void component.onTyping("")

      await choose("gen")

      expect(lastCall(apiService.search)).toEqual(["amor", 1, undefined, "gen"])
      expect(component.themes).toEqual([])
    })

    it("searches words again for a filter, though they read as a passage now", async () => {
      await component.onSearchSubmit("Jo 3")
      typeReference()
      apiService.search.mockClear()

      await choose("gen")

      expect(router.navigate).not.toHaveBeenCalled()
      expect(lastCall(apiService.search)).toEqual(["Jo 3", 1, undefined, "gen"])
    })

    it("does not give the old query a filter picked for words still waiting", async () => {
      apiService.search.mockReturnValue(page(1))
      await choose("gen")
      void component.onTyping("amor")
      await choose("exo")

      comeBack()
      await fixture.whenStable()

      expect(component.books).toBe("gen")
      expect(apiService.search).not.toHaveBeenCalled()
    })

    it("does not give the old query the filter of words still unanswered", async () => {
      apiService.search.mockReturnValue(page(1))
      await choose("gen")
      apiService.search.mockReturnValue(new Subject())
      void component.onTyping("paz")
      await choose("exo")
      await new Promise((resolve) => setTimeout(resolve, TYPING_PAUSE_MS))

      comeBack()
      await fixture.whenStable()

      expect(component.books).toBe("gen")
    })

    it("applies the filter when a chapter past the end brings the list back", async () => {
      typeReference()
      void component.onTyping("Jo 3")
      await choose("gen")

      void component.onTyping("Jo 33")

      expect(lastCall(apiService.search)).toEqual(["luz", 1, undefined, "gen"])
    })

    it("keeps its filter on Back past another search page", async () => {
      apiService.search.mockReturnValue(page(1))
      await choose("gen")
      const entry = location.replaceState.mock.calls.at(-1)?.[2]
      fixture.destroy()
      const other = TestBed.createComponent(SearchComponent, {
        inferTagName: true,
      })
      other.detectChanges()
      other.componentInstance.setBooks("exo")
      await other.componentInstance.onSearchSubmit("paz")
      other.destroy()

      comeBack(entry)
      await fixture.whenStable()

      // The other page's search is the one kept now: asked again, filtered.
      await vi.waitFor(() =>
        expect(apiService.search).toHaveBeenCalledWith(
          "luz",
          1,
          undefined,
          "gen",
        ),
      )
    })

    it("keeps a filter picked over a reference that fails to open", async () => {
      typeReference()
      apiService.getVerse.mockReturnValue(throwError(() => ({ status: 404 })))
      vi.spyOn(console, "error").mockReturnValue(undefined)
      void component.onTyping("Jo 3")
      await choose("gen")

      await component.onSearchSubmit("Jo 3")

      expect(component.noSuchPassage).toBe(true)
      expect(component.books).toBe("gen")
    })

    it("does not stay searching once back on the filter searched", async () => {
      void component.onTyping("luzes")
      await choose("gen")
      void component.onTyping("luz")
      await choose("")

      expect(component.pendingSearch).toBe(false)
    })

    it("keeps the notice of a passage there is not", async () => {
      typeReference()
      await component.onSearchSubmit("Jo 99")
      apiService.search.mockClear()

      await choose("gen")

      expect(component.noSuchPassage).toBe(true)
      expect(apiService.search).not.toHaveBeenCalled()
    })

    it("applies a filter picked over a reference once it is cleared", async () => {
      typeReference()
      void component.onTyping("Jo 3")
      await choose("gen")

      void component.onTyping("")
      await fixture.whenStable()

      expect(lastCall(apiService.search)).toEqual(["luz", 1, undefined, "gen"])
    })

    it("names the old list's filter when the new search is abandoned", async () => {
      typeReference()
      apiService.search.mockReturnValue(new Subject())
      await choose("gen")

      await component.onSearchSubmit("Jo 99")
      fixture.detectChanges()

      expect(component.books).toBe("")
      expect(host().querySelector(".search-filter")?.textContent).toContain(
        "Toda a Bíblia",
      )
    })

    it("pages with the filter", async () => {
      apiService.search.mockReturnValue(page(2))
      await choose("gen")

      observerCallback?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      )
      await fixture.whenStable()

      expect(lastCall(apiService.search)).toEqual(["luz", 2, undefined, "gen"])
    })

    it("asks the server with the filter once back online", async () => {
      offlineSearch.search.mockResolvedValue([verse("gen")])
      network.isOffline = true
      network.isOffline$.next(true)
      await choose("gen")

      network.isOffline = false
      network.isOffline$.next(false)
      await fixture.whenStable()

      expect(lastCall(apiService.search)).toEqual(["luz", 1, undefined, "gen"])
    })

    /** Back to the entry as it was left: what was last written on it. */
    const comeBack = (entry = location.replaceState.mock.calls.at(-1)?.[2]) => {
      location.getState.mockReturnValue(entry)
      fixture.destroy()
      navigationTrigger = "popstate"
      queryParamMapSubject.next(convertToParamMap({ q: "luz" }))
      apiService.search.mockClear()
      fixture = TestBed.createComponent(SearchComponent, { inferTagName: true })
      component = fixture.componentInstance
      fixture.detectChanges()
    }

    it("restores the filter with the list on Back", async () => {
      apiService.search.mockReturnValue(page(1))
      await choose("gen")

      comeBack()
      await fixture.whenStable()

      expect(component.books).toBe("gen")
      expect(host().querySelector(".search-filter")?.textContent).toContain(
        "gen",
      )
      expect(apiService.search).not.toHaveBeenCalled()
    })

    // The header's search button: a new entry, not Back.
    it("reopens the last search, filter and list, from the button", async () => {
      apiService.search.mockReturnValue(page(1))
      await choose("gen")
      fixture.destroy()
      Object.assign(router, {
        currentNavigation: () => ({
          extras: { info: "reopen-search" },
        }),
      })
      apiService.search.mockClear()
      location.replaceState.mockClear()
      queryParamMapSubject.next(convertToParamMap({ q: "luz" }))
      fixture = TestBed.createComponent(SearchComponent, {
        inferTagName: true,
      })
      component = fixture.componentInstance
      // As in the app, the navigation is over by ngOnInit.
      Object.assign(router, { currentNavigation: () => null })
      fixture.detectChanges()
      await fixture.whenStable()

      expect(component.books).toBe("gen")
      expect(apiService.search).not.toHaveBeenCalled()
      // On the new entry too, for Back from a result of it.
      expect(location.replaceState).toHaveBeenLastCalledWith(
        "/search",
        "q=luz",
        expect.objectContaining({ books: "gen" }),
      )
    })

    it("keeps the filter on Back from a search still under way", async () => {
      apiService.search.mockReturnValue(new Subject())
      await choose("gen")

      comeBack()

      await vi.waitFor(() =>
        expect(apiService.search).toHaveBeenCalledWith(
          "luz",
          1,
          undefined,
          "gen",
        ),
      )
    })

    it("does not blame the length of a short search refused", async () => {
      apiService.search.mockReturnValue(throwError(() => ({ status: 400 })))
      vi.spyOn(console, "error").mockReturnValue(undefined)

      await choose("gen")

      expect(host().textContent).toContain("Não foi possível pesquisar.")
      expect(host().textContent).not.toContain("demasiado longa")
    })

    it("leaves a typed reference be", async () => {
      referenceService.extract.mockReturnValue([
        { book: "Jo", chapter: 3 } as BibleReference,
      ])
      bookService.findBook.mockReturnValue({
        id: "jhn",
        abrv: "Jo",
        shortName: "João",
        chapterCount: 21,
      } as Book)
      void component.onTyping("Jo 3")
      apiService.search.mockClear()

      await choose("gen")

      expect(apiService.search).not.toHaveBeenCalled()
      fixture.destroy()
      expect(TestBed.inject(SearchMemoryService).last?.books).toBe("")
    })

    it("keeps what was remembered when left untouched", () => {
      const memory = TestBed.inject(SearchMemoryService)
      const kept = { term: "paz" } as NonNullable<typeof memory.last>
      fixture.destroy()
      fixture = TestBed.createComponent(SearchComponent, {
        inferTagName: true,
      })
      fixture.detectChanges()
      memory.last = kept

      fixture.destroy()

      expect(memory.last).toBe(kept)
    })

    // The list stays up once the field is emptied: a result opens from it.
    it("finds the list on Back after the field was emptied, not for the header", async () => {
      apiService.search.mockReturnValue(page(1))
      await choose("jhn")
      void component.onTyping("")

      comeBack()
      await fixture.whenStable()

      expect(apiService.search).not.toHaveBeenCalled()
      expect(component.books).toBe("jhn")
      expect(TestBed.inject(SearchMemoryService).last?.term).toBe("luz")
    })

    it("marks the search as emptied, for the header", async () => {
      await choose("jhn")
      void component.onTyping("")

      fixture.destroy()

      expect(TestBed.inject(SearchMemoryService).last?.cleared).toBe(true)
    })

    it("is kept with the results for Back", async () => {
      await choose("jhn")

      fixture.destroy()

      expect(TestBed.inject(SearchMemoryService).last?.books).toBe("jhn")
    })
  })

  describe("searching as people type", () => {
    beforeEach(() => {
      referenceService.extract.mockReturnValue([])
      apiService.search.mockReturnValue(
        of({ verses: [], total: 0, currentPage: 1, totalPages: 0 }),
      )
      component.ngOnInit()
    })

    it("searches once typing pauses", async () => {
      vi.useFakeTimers()
      component.onTyping("pas")
      await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS - 1)
      // Each keystroke restarts the wait.
      component.onTyping("pastor")
      await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS - 1)
      expect(apiService.search).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(1)
      expect(apiService.search).toHaveBeenCalledTimes(1)
      expect(apiService.search).toHaveBeenCalledWith("pastor", 1)
    })

    it("leaves references for Return", async () => {
      vi.useFakeTimers()
      referenceService.extract.mockReturnValue([
        { book: "jhn", chapter: 3 },
      ] as unknown as ReturnType<BibleReferenceService["extract"]>)
      bookService.findBook.mockReturnValue({ id: "jhn" } as Book)
      component.onTyping("Jo 3")
      await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS)

      expect(apiService.search).not.toHaveBeenCalled()
      expect(router.navigate).not.toHaveBeenCalled()
    })

    it("waits for at least two letters", async () => {
      vi.useFakeTimers()
      component.onTyping(" a ")
      await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS)
      expect(apiService.search).not.toHaveBeenCalled()
    })

    it("doesn't repeat a search that Return already ran", async () => {
      vi.useFakeTimers()
      component.onTyping("pastor ")
      void component.onSearchSubmit("pastor")
      await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS)

      expect(apiService.search).toHaveBeenCalledTimes(1)
    })

    // Return would search the words of a reference to a book it can't find,
    // so a pause does too: both ask the same question.
    it("searches what Return would search", async () => {
      vi.useFakeTimers()
      referenceService.extract.mockReturnValue([
        { book: "Xy", chapter: 3 },
      ] as unknown as ReturnType<BibleReferenceService["extract"]>)
      bookService.findBook.mockReturnValue(undefined as unknown as Book)
      component.onTyping("Xy 3")
      await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS)

      expect(apiService.search).toHaveBeenCalledTimes(1)

      expect(apiService.search).toHaveBeenCalledWith("Xy 3", 1)
    })

    it("sizes its text with the reader's text size", () => {
      fixture.detectChanges()
      // The directive is overridden out of this suite, so read the binding.
      const main = fixture.nativeElement.querySelector("main")
      expect(main.getAttribute("fontSizeContext")).toBe("reader")
    })

    it("counts a search without telling analytics what was searched", async () => {
      vi.useFakeTimers()
      component.onTyping("pastor")
      await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS)

      expect(analyticsService.track).toHaveBeenCalledWith("search")
    })

    // The search by meaning waits for the pause; what costs nothing doesn't.
    describe("while the search waits for the pause", () => {
      const john = {
        id: "jhn",
        name: "Evangelho segundo São João",
        shortName: "João",
        abrv: "Jo",
      } as Book
      const host = () => fixture.nativeElement as HTMLElement

      it("offers a typed reference at once, and opens it", async () => {
        vi.useFakeTimers()
        referenceService.extract.mockReturnValue([
          { book: "Jo", chapter: 3, verses: [{ type: "single", verse: 16 }] },
        ] as unknown as ReturnType<BibleReferenceService["extract"]>)
        bookService.findBook.mockReturnValue(john)
        apiService.getVerse.mockReturnValue(of({} as Verse))

        component.onTyping("Jo 3,16")
        const offer = host().querySelector(
          ".passage-suggestion",
        ) as HTMLButtonElement
        expect(offer.textContent).toContain("Abrir João 3,16")
        expect(component.pendingSearch).toBe(false)

        offer.click()
        await vi.advanceTimersByTimeAsync(0)
        expect(router.navigate).toHaveBeenCalledWith(["/", "jhn", 3], {
          queryParams: { verseStart: 16 },
        })
        await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS)
        expect(apiService.search).not.toHaveBeenCalled()
      })

      // "Abrir João 3,16" sat over "Procure versículos, livros ou…".
      it("hides the opening hint under an offer", () => {
        fixture.detectChanges()
        expect(host().querySelector(".empty-state")).toBeTruthy()
        referenceService.extract.mockReturnValue([
          { book: "Jo", chapter: 3, verses: [{ type: "single", verse: 16 }] },
        ] as unknown as ReturnType<BibleReferenceService["extract"]>)
        bookService.findBook.mockReturnValue(john)

        component.onTyping("Jo 3,16")
        expect(host().querySelector(".passage-suggestion")).toBeTruthy()
        expect(host().querySelector(".empty-state")).toBeNull()

        component.onTyping("")
        expect(host().querySelector(".empty-state")).toBeTruthy()
      })

      // Return on an empty field said "Nenhum versículo com « »".
      it("does not search for nothing", async () => {
        await component.onSearchSubmit("")
        await component.onSearchSubmit("   ")
        fixture.detectChanges()

        expect(apiService.search).not.toHaveBeenCalled()
        expect(component.hasSearched).toBe(false)
        expect(host().querySelector(".empty-state")?.textContent).toContain(
          "Procure versículos",
        )
      })

      it("offers a book by its name", () => {
        bookService.findBook.mockReturnValue(john)
        component.onTyping("João")
        expect(component.passageSuggestions[0]?.label).toBe(
          "Abrir Evangelho segundo São João",
        )
      })

      // A book's name is also a word: "sabedoria" never reached the search,
      // and Return left for the Book of Wisdom.
      describe("for a book's name", () => {
        const wisdom = {
          id: "wis",
          name: "Livro da Sabedoria",
          shortName: "Sabedoria",
          abrv: "Sb",
        } as Book

        beforeEach(() => bookService.findBook.mockReturnValue(wisdom))

        it("searches it as a word on the pause, still offering the book", async () => {
          vi.useFakeTimers()
          component.onTyping("sabedoria")
          expect(component.pendingSearch).toBe(true)

          await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS)
          expect(apiService.search).toHaveBeenCalledTimes(1)
          expect(apiService.search).toHaveBeenCalledWith("sabedoria", 1)
          expect(router.navigate).not.toHaveBeenCalled()
          expect(component.passageSuggestions[0]?.label).toBe(
            "Abrir Livro da Sabedoria",
          )
        })

        it("opens the book on Return", async () => {
          vi.useFakeTimers()
          apiService.getVerse.mockReturnValue(of({} as Verse))
          void component.onSearchSubmit("sabedoria")
          await vi.advanceTimersByTimeAsync(0)

          expect(router.navigate).toHaveBeenCalledWith(["/", "wis", 1], {})
          expect(apiService.search).not.toHaveBeenCalled()
        })

        // Return before the pause: the pause then searched the name, which
        // superseded the book still being looked up, and nothing opened.
        it("opens it on Return even when the lookup outlasts the pause", async () => {
          vi.useFakeTimers()
          const verse = new Subject<Verse>()
          apiService.getVerse.mockReturnValue(verse)
          component.onTyping("sabedoria")
          void component.onSearchSubmit("sabedoria")
          await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS)
          expect(apiService.search).not.toHaveBeenCalled()

          verse.next({} as Verse)
          verse.complete()
          await vi.advanceTimersByTimeAsync(0)
          expect(router.navigate).toHaveBeenCalledWith(["/", "wis", 1], {})
        })
      })

      it("offers the choice for a psalm the liturgy numbers otherwise", () => {
        referenceService.extract.mockReturnValue([
          { book: "Sl", chapter: 94 },
        ] as unknown as ReturnType<BibleReferenceService["extract"]>)
        bookService.findBook.mockReturnValue({
          id: "psa",
          name: "Livro dos Salmos",
          shortName: "Salmos",
          abrv: "Sl",
        } as Book)
        component.onTyping("Sl 94")
        expect(component.passageSuggestions[0]?.label).toBe(
          "Escolher o Salmo 94",
        )
      })

      // Before, "Escolher o Salmo 94" stayed above the two psalms it offered.
      it("goes away once taken up", async () => {
        vi.useFakeTimers()
        referenceService.extract.mockReturnValue([
          { book: "Sl", chapter: 94 },
        ] as unknown as ReturnType<BibleReferenceService["extract"]>)
        bookService.findBook.mockReturnValue({
          id: "psa",
          name: "Livro dos Salmos",
          shortName: "Salmos",
          abrv: "Sl",
        } as Book)
        apiService.getVerse.mockReturnValue(
          of({ text: [] } as unknown as Verse),
        )
        component.onTyping("Sl 94")
        ;(host().querySelector(".passage-suggestion") as HTMLElement).click()
        await vi.advanceTimersByTimeAsync(0)
        fixture.detectChanges()

        expect(component.psalmChoice?.length).toBe(2)
        expect(component.passageSuggestions).toEqual([])
        expect(host().querySelector(".passage-suggestion")).toBeNull()
      })

      // Before, nothing showed for the whole pause: it read as broken.
      it("says it is searching until the search runs", async () => {
        vi.useFakeTimers()
        component.onTyping("pastor")
        expect(component.passageSuggestions).toEqual([])
        expect(host().textContent).toContain("A procurar…")

        await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS)
        expect(apiService.search).toHaveBeenCalledTimes(1)
        expect(apiService.search).toHaveBeenCalledWith("pastor", 1)
        expect(component.pendingSearch).toBe(false)
      })

      it("waits for nothing once the text is cleared", () => {
        component.onTyping("pastor")
        component.onTyping("")
        expect(component.pendingSearch).toBe(false)
        expect(component.passageSuggestions).toEqual([])
        expect(host().textContent).toContain("Por exemplo: Jo 3,16")
      })
    })

    describe("with results", () => {
      let field: HTMLInputElement

      beforeEach(() => {
        apiService.search.mockReturnValue(
          of({
            verses: [
              {
                bookId: "jhn",
                chapterNumber: 10,
                number: 11,
                text: [{ type: "text", text: "Eu sou o bom pastor." }],
              } as Verse,
            ],
            total: 1,
            currentPage: 1,
            totalPages: 1,
          }),
        )
        field = document.createElement("input")
        document.body.appendChild(field)
        field.focus()
      })

      afterEach(() => field.remove())

      // Before, the pause's search closed the keyboard mid-query.
      it("keeps the field in use", async () => {
        vi.useFakeTimers()
        component.onTyping("pastor")
        await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS)

        expect(component.searchResults.length).toBe(1)
        expect(document.activeElement).toBe(field)
      })

      // Before, the rows ran the width of a tablet, about 100 characters a line.
      it("keeps the rows to a centred column on a wide screen", async () => {
        vi.useFakeTimers()
        const host = fixture.nativeElement as HTMLElement
        host.style.display = "block"
        host.style.width = "1200px"
        component.onTyping("pastor")
        await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS)
        fixture.detectChanges()

        const list = host.querySelector(".results-list") as HTMLElement
        const rect = list.getBoundingClientRect()
        const hostLeft = host.getBoundingClientRect().left
        expect(rect.width).toBeCloseTo(640, 0)
        expect(rect.left - hostLeft).toBeCloseTo((1200 - 640) / 2, 0)
      })

      // Before, "amor " came back as "amor", and typing on gave "amorde".
      it("leaves what is being typed as it is", async () => {
        vi.useFakeTimers()
        component.onTyping("pastor ")
        await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS)

        expect(component.searchTerm).toBe("pastor")
        expect(component.fieldValue).toBe("")
      })

      it("closes the keyboard over the results after Return", async () => {
        vi.useFakeTimers()
        void component.onSearchSubmit("pastor")
        await vi.advanceTimersByTimeAsync(0)

        expect(component.fieldValue).toBe("pastor")
        expect(document.activeElement).not.toBe(field)
      })

      // Before, the last query's results stayed as they were under what was
      // typed next («Abrir João 10,11» over the verses of «pastor»).
      describe("for an older query", () => {
        const section = () =>
          (fixture.nativeElement as HTMLElement).querySelector(
            ".results-section",
          ) as HTMLElement
        const dimmed = () => section().classList.contains("stale")

        beforeEach(async () => {
          vi.useFakeTimers()
          void component.onSearchSubmit("pastor")
          await vi.advanceTimersByTimeAsync(0)
          fixture.detectChanges()
          expect(dimmed()).toBe(false)
        })

        it("dims them as new words are typed, until their own results come", async () => {
          const results = new Subject<VersePage>()
          apiService.search.mockReturnValue(results)

          component.onTyping("bom pastor")
          fixture.detectChanges()
          // Still listed, not "Nenhum resultado": only dimmed, and busy.
          expect(component.searchResults.length).toBe(1)
          expect(dimmed()).toBe(true)
          expect(section().getAttribute("aria-busy")).toBe("true")

          await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS)
          fixture.detectChanges()
          expect(dimmed()).toBe(true)

          results.next({
            verses: [
              {
                bookId: "ezk",
                chapterNumber: 34,
                number: 23,
                text: [{ type: "text", text: "um só pastor" }],
              } as Verse,
            ],
            total: 1,
            currentPage: 1,
            totalPages: 1,
          } as VersePage)
          results.complete()
          await vi.advanceTimersByTimeAsync(0)
          fixture.detectChanges()
          expect(component.searchTerm).toBe("bom pastor")
          expect(dimmed()).toBe(false)
          expect(section().hasAttribute("aria-busy")).toBe(false)
        })

        // «capítulo 3 v. 4» is searched as «capítulo 3,4»: dimmed for good.
        it("clears them of words searched in a tidied form", async () => {
          referenceService.tidyTyped.mockReturnValue("capítulo 3,4")

          component.onTyping("capítulo 3 v. 4")
          await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS)
          fixture.detectChanges()

          expect(component.searchTerm).toBe("capítulo 3,4")
          expect(dimmed()).toBe(false)
        })

        it("dims them under a reference typed over them", () => {
          referenceService.extract.mockReturnValue([
            {
              book: "Jo",
              chapter: 10,
              verses: [{ type: "single", verse: 11 }],
            },
          ] as unknown as ReturnType<BibleReferenceService["extract"]>)
          bookService.findBook.mockReturnValue({
            id: "jhn",
            name: "Evangelho segundo São João",
            shortName: "João",
            abrv: "Jo",
          } as Book)

          component.onTyping("Jo 10,11")
          fixture.detectChanges()

          expect(component.passageSuggestions[0]?.label).toBe(
            "Abrir João 10,11",
          )
          expect(dimmed()).toBe(true)
          // Nothing is loading: no search waits on a reference.
          expect(section().hasAttribute("aria-busy")).toBe(false)

          // Typed back to the query they answer: theirs again.
          referenceService.extract.mockReturnValue([])
          component.onTyping("pastor")
          fixture.detectChanges()
          expect(dimmed()).toBe(false)
        })

        it("leaves them as they are while the next page loads", () => {
          component.totalResults = 2
          apiService.search.mockReturnValue(new Subject<VersePage>())

          void (
            component as unknown as { loadMoreResults(): Promise<void> }
          ).loadMoreResults()
          fixture.detectChanges()

          expect(component.isLoading).toBe(true)
          expect(dimmed()).toBe(false)
        })
      })
    })
  })

  /** Past the wait for the book list, which a shared query goes through. */
  const booksSettled = () => new Promise((resolve) => setTimeout(resolve))

  it("should run a shared query from the q query param on init", async () => {
    queryParamMapSubject.next(convertToParamMap({ q: "shared text" }))
    const submitSpy = vi
      .spyOn(component, "onSearchSubmit")
      .mockReturnValue(undefined as never)

    component.ngOnInit()
    await booksSettled()

    expect(submitSpy).toHaveBeenCalledWith("shared text")
  })

  it("should run a second shared query without re-creating the component", async () => {
    const submitSpy = vi
      .spyOn(component, "onSearchSubmit")
      .mockReturnValue(undefined as never)
    component.ngOnInit()

    queryParamMapSubject.next(convertToParamMap({ q: "first" }))
    await booksSettled()
    queryParamMapSubject.next(convertToParamMap({ q: "second" }))
    await booksSettled()

    expect(submitSpy).toHaveBeenCalledWith("first")
    expect(submitSpy).toHaveBeenCalledWith("second")
  })

  it("should not re-run the same shared query on an unrelated emission", async () => {
    const submitSpy = vi
      .spyOn(component, "onSearchSubmit")
      .mockReturnValue(undefined as never)
    component.ngOnInit()

    queryParamMapSubject.next(convertToParamMap({ q: "same" }))
    await booksSettled()
    queryParamMapSubject.next(convertToParamMap({ q: "same" }))
    await booksSettled()

    expect(submitSpy).toHaveBeenCalledTimes(1)
  })

  it("should re-run a shared query that went away and came back", async () => {
    const submitSpy = vi
      .spyOn(component, "onSearchSubmit")
      .mockReturnValue(undefined as never)
    component.ngOnInit()

    queryParamMapSubject.next(convertToParamMap({ q: "same" }))
    await booksSettled()
    queryParamMapSubject.next(convertToParamMap({}))
    await booksSettled()
    queryParamMapSubject.next(convertToParamMap({ q: "same" }))
    await booksSettled()

    expect(submitSpy).toHaveBeenCalledTimes(2)
  })

  // A cold start from a share: run at once, "João 3,16" found no book and
  // became a word search.
  describe("a shared query while the book list loads", () => {
    let finishLoading: () => void
    let failLoading: (error: Error) => void

    beforeEach(() => {
      bookService.initializeBooks.mockReturnValue(
        new Promise<void>((resolve, reject) => {
          finishLoading = resolve
          failLoading = reject
        }),
      )
      referenceService.extract.mockReturnValue([])
      apiService.getVerse.mockReturnValue(of({} as Verse))
      apiService.search.mockReturnValue(
        of({ verses: [], total: 0, currentPage: 1, totalPages: 0 }),
      )
      queryParamMapSubject.next(convertToParamMap({ q: "João 3,16" }))
    })

    it("waits for the books, then opens the passage", async () => {
      fixture.detectChanges()
      await booksSettled()
      expect(apiService.search).not.toHaveBeenCalled()
      expect(router.navigate).not.toHaveBeenCalled()

      referenceService.extract.mockReturnValue([
        { book: "João", chapter: 3, verses: [{ type: "single", verse: 16 }] },
      ] as never)
      bookService.findBook.mockReturnValue({
        id: "jhn",
        abrv: "Jo",
        chapterCount: 21,
      } as Book)
      finishLoading()
      await booksSettled()

      expect(apiService.getVerse).toHaveBeenCalledWith("jhn", 3, 16)
      expect(apiService.search).not.toHaveBeenCalled()
    })

    it("still searches when the books fail to load", async () => {
      fixture.detectChanges()

      failLoading(new Error("offline"))
      await booksSettled()

      expect(apiService.search).toHaveBeenCalledWith("João 3,16", 1)
    })

    it("runs nothing once the page is gone", async () => {
      fixture.detectChanges()

      fixture.destroy()
      finishLoading()
      await booksSettled()

      expect(apiService.search).not.toHaveBeenCalled()
    })

    it("yields to a search submitted during the wait", async () => {
      fixture.detectChanges()

      await component.onSearchSubmit("luz")
      finishLoading()
      await booksSettled()

      expect(apiService.search).toHaveBeenCalledTimes(1)
      expect(apiService.search).toHaveBeenCalledWith("luz", 1)
    })

    it("runs only the latest of two shared queries", async () => {
      fixture.detectChanges()

      queryParamMapSubject.next(convertToParamMap({ q: "luz" }))
      finishLoading()
      await booksSettled()

      expect(apiService.search).toHaveBeenCalledTimes(1)
      expect(apiService.search).toHaveBeenCalledWith("luz", 1)
    })
  })

  it("should open a standalone introduction at /intro without probing a verse", async () => {
    referenceService.extract.mockReturnValue([])
    bookService.findBook.mockReturnValue({
      id: "pentateuco",
      abrv: "pentateuco",
      shortName: "Introdução ao Pentateuco",
      name: "Introdução ao Pentateuco",
      chapterCount: 0,
      introSlug: "pentateuco",
    })

    await component.onSearchSubmit("Introdução ao Pentateuco")

    expect(apiService.getVerse).not.toHaveBeenCalled()
    expect(router.navigate).toHaveBeenCalledWith(
      ["/", "pentateuco", "intro"],
      {},
    )
  })

  it("should not search on init without a q query param", () => {
    const submitSpy = vi
      .spyOn(component, "onSearchSubmit")
      .mockReturnValue(undefined as never)

    component.ngOnInit()

    expect(submitSpy).not.toHaveBeenCalled()
  })

  it("should mark the search page as noindex via SeoService on init", () => {
    fixture.detectChanges()
    expect(seoService.updateForSearch).toHaveBeenCalled()
  })

  // Analytics sends the page's title with every event: what the reader
  // searches must never be in it.
  it("keeps the query out of the page's title", async () => {
    referenceService.extract.mockReturnValue([])
    apiService.search.mockReturnValue(
      of({ verses: [], total: 0, currentPage: 1, totalPages: 0 }),
    )
    fixture.detectChanges()

    await component.onSearchSubmit("palavrasecreta")

    for (const args of seoService.updateForSearch.mock.calls) {
      expect(args).toEqual([])
    }
    expect(document.title).not.toContain("palavrasecreta")
  })

  // The results were in no landmark: one main, the page's.
  it("holds the results in the page's one main landmark", () => {
    fixture.detectChanges()
    const main = (fixture.nativeElement as HTMLElement).querySelectorAll("main")

    expect(main.length).toBe(1)
    expect(main[0].classList).toContain("search-container")
  })

  it("should navigate to a direct reference using verseStart", async () => {
    const verse = {
      bookId: "jhn",
      chapterNumber: 3,
      number: 16,
      verseLabel: "16",
      text: [],
    } as Verse

    referenceService.extract.mockReturnValue([
      {
        match: "John 3:16",
        index: 0,
        book: "John",
        chapter: 3,
        verses: [{ type: "single", verse: 16 }],
      },
    ])
    bookService.findBook.mockReturnValue({
      id: "jhn",
      abrv: "Jo",
      shortName: "Joao",
      name: "Evangelho segundo Joao",
      chapterCount: 21,
    })
    apiService.getVerse.mockReturnValue(of(verse))

    await component.onSearchSubmit("John 3:16")

    expect(router.navigate).toHaveBeenCalledWith(["/", "jhn", 3], {
      queryParams: { verseStart: 16 },
    })
  })

  it("should navigate to a book directly if the search text exactly matches a book abbreviation or name", async () => {
    const verse = {
      bookId: "luk",
      chapterNumber: 1,
      number: 1,
      verseLabel: "1",
      text: [],
    } as Verse

    referenceService.extract.mockReturnValue([])

    bookService.findBook.mockImplementation((text: string) => {
      if (text === "lc") {
        return {
          id: "luk",
          abrv: "Lc",
          shortName: "Lucas",
          name: "Evangelho de São Lucas",
          chapterCount: 24,
        }
      }
      return {
        id: "about",
        abrv: "Sobre",
        shortName: "Sobre a Bíblia",
        name: "Sobre a Bíblia",
        chapterCount: 1,
      }
    })

    apiService.getVerse.mockReturnValue(of(verse))

    await component.onSearchSubmit("lc")

    expect(referenceService.extract).toHaveBeenCalledWith("lc")
    expect(bookService.findBook).toHaveBeenCalledWith("lc")
    expect(router.navigate).toHaveBeenCalledWith(["/", "luk", 1], {})
  })

  it("should discard a page that arrives after a newer search took over", async () => {
    vi.useFakeTimers()
    // Pagination for query A is in flight when query B is submitted. A's page
    // must not append itself to B's results, nor clear B's loading state.
    component.searchTerm = "beginning"
    component.currentPage = 1
    component.totalResults = 2
    component.searchResults = [
      {
        bookId: "gen",
        chapterNumber: 1,
        number: 1,
        verseLabel: "1",
        text: [{ type: "text", text: "First verse" }],
      } as Verse,
    ]

    const pendingPage$ = new Subject<VersePage>()
    apiService.search.mockReturnValue(pendingPage$.asObservable())

    component.sentinel = {
      nativeElement: document.createElement("div"),
    } as SearchComponent["sentinel"]

    const callback = observerCallback
    if (!callback) {
      throw new Error("IntersectionObserver callback was not registered")
    }
    callback(
      [{ isIntersecting: true } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    )
    await vi.advanceTimersByTimeAsync(0)
    expect(apiService.search).toHaveBeenCalledWith("beginning", 2)

    // A newer search takes over while A's page is still pending.
    const newerSearch$ = new Subject<VersePage>()
    apiService.search.mockReturnValue(newerSearch$.asObservable())
    referenceService.extract.mockReturnValue([])
    void component.onSearchSubmit("light")
    await vi.advanceTimersByTimeAsync(0)
    const resultsUnderNewSearch = component.searchResults.length

    // Now A's page finally arrives.
    pendingPage$.next({
      verses: [
        {
          bookId: "gen",
          chapterNumber: 1,
          number: 2,
          verseLabel: "2",
          text: [{ type: "text", text: "Stale second verse" }],
        } as Verse,
      ],
      total: 2,
      currentPage: 2,
      totalPages: 1,
    })
    pendingPage$.complete()
    await vi.advanceTimersByTimeAsync(0)

    expect(component.searchResults.length).toBe(resultsUnderNewSearch)
    expect(
      component.searchResults.some((verse) =>
        verse.text.some((part) => part.text === "Stale second verse"),
      ),
    ).toBe(false)
    // The newer search is still loading; the stale page must not say otherwise.
    expect(component.isLoading).toBe(true)

    newerSearch$.complete()
    await vi.advanceTimersByTimeAsync(0)
  })

  it("should keep loadMoreResults locked until the next page arrives", async () => {
    vi.useFakeTimers()
    const nextVerse = {
      bookId: "gen",
      chapterNumber: 1,
      number: 2,
      verseLabel: "2",
      text: [{ type: "text", text: "Second verse" }],
    } as Verse

    component.searchTerm = "beginning"
    component.currentPage = 1
    component.totalResults = 2
    component.searchResults = [
      {
        bookId: "gen",
        chapterNumber: 1,
        number: 1,
        verseLabel: "1",
        text: [{ type: "text", text: "First verse" }],
      } as Verse,
    ]
    // Keep the page-2 request pending so a second trigger arrives while the
    // first one is still in flight.
    const pendingPage$ = new Subject<VersePage>()
    apiService.search.mockReturnValue(pendingPage$.asObservable())

    component.sentinel = {
      nativeElement: document.createElement("div"),
    } as SearchComponent["sentinel"]

    const callback = observerCallback
    expect(callback).toBeDefined()
    if (!callback) {
      throw new Error("IntersectionObserver callback was not registered")
    }
    const trigger = () =>
      callback(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      )

    trigger()
    await vi.advanceTimersByTimeAsync(0)
    // Second intersection while the first request is still pending must not
    // start another request.
    trigger()
    await vi.advanceTimersByTimeAsync(0)
    expect(apiService.search).toHaveBeenCalledTimes(1)
    expect(apiService.search).toHaveBeenCalledWith("beginning", 2)

    pendingPage$.next({
      verses: [nextVerse],
      total: 2,
      currentPage: 2,
      totalPages: 2,
    } as VersePage)
    pendingPage$.complete()
    await vi.advanceTimersByTimeAsync(0)

    expect(apiService.search).toHaveBeenCalledTimes(1)
    expect(component.searchResults).toEqual([
      expect.objectContaining({ number: 1 }),
      expect.objectContaining({ number: 2 }),
    ])
    expect(component.currentPage).toBe(2)
    expect(component.isLoading).toBe(false)
  })

  it("should show a snackbar when a direct reference is invalid", async () => {
    referenceService.extract.mockReturnValue([
      {
        match: "John 3:99",
        index: 0,
        book: "John",
        chapter: 3,
        verses: [{ type: "single", verse: 99 }],
      },
    ])
    bookService.findBook.mockReturnValue({
      id: "jhn",
      abrv: "Jo",
      shortName: "Joao",
      name: "Evangelho segundo Joao",
      chapterCount: 21,
    })
    apiService.getVerse.mockReturnValue(
      new Observable((subscriber) => {
        subscriber.error({ status: 404 })
      }),
    )

    vi.spyOn(console, "error").mockReturnValue(undefined)
    await component.onSearchSubmit("John 3:99")

    expect(console.error).toHaveBeenCalled()
    expect(snackBar.open).not.toHaveBeenCalled()
    expect(component.noSuchPassage).toBe(true)
    expect(router.navigate).not.toHaveBeenCalled()
  })

  // Offline, the stored number asked for is a 404: Zc 3 prints 10 under key 9.
  it("opens a typed verse printed under another stored number", async () => {
    referenceService.extract.mockReturnValue([
      {
        match: "Zc 3,10",
        index: 0,
        book: "zec",
        chapter: 3,
        verses: [{ type: "single", verse: 10 }],
      },
    ])
    bookService.findBook.mockReturnValue({
      id: "zec",
      abrv: "Zc",
      shortName: "Zacarias",
      name: "Livro de Zacarias",
      chapterCount: 14,
    })
    apiService.getVerse.mockReturnValue(throwError(() => ({ status: 404 })))
    apiService.getChapter.mockReturnValue(
      of({
        bookId: "zec",
        number: 3,
        verses: [
          { number: 9, numberLabel: "10", bookId: "zec", chapterNumber: 3 },
        ],
      } as unknown as Chapter),
    )

    await component.onSearchSubmit("Zc 3,10")

    expect(component.noSuchPassage).toBe(false)
    expect(router.navigate).toHaveBeenCalled()
  })

  it("says so for a typed verse the chapter has no number like", async () => {
    referenceService.extract.mockReturnValue([
      {
        match: "Jo 3,999",
        index: 0,
        book: "jhn",
        chapter: 3,
        verses: [{ type: "single", verse: 999 }],
      },
    ])
    bookService.findBook.mockReturnValue({
      id: "jhn",
      abrv: "Jo",
      shortName: "João",
      name: "Evangelho segundo João",
      chapterCount: 21,
    })
    apiService.getVerse.mockReturnValue(throwError(() => ({ status: 404 })))
    apiService.getChapter.mockReturnValue(
      of({
        bookId: "jhn",
        number: 3,
        verses: [{ number: 1, bookId: "jhn", chapterNumber: 3 }],
      } as unknown as Chapter),
    )

    vi.spyOn(console, "error").mockReturnValue(undefined)
    await component.onSearchSubmit("Jo 3,999")

    expect(component.noSuchPassage).toBe(true)
    expect(router.navigate).not.toHaveBeenCalled()
  })

  it.each([0, 503])(
    "does not call a verse missing when its chapter failed with %s",
    async (status) => {
      apiService.getVerse.mockReturnValue(throwError(() => ({ status: 404 })))
      apiService.getChapter.mockReturnValue(throwError(() => ({ status })))

      await expect(
        component["passageExists"]({
          book: { id: "jhn" } as Book,
          chapter: 3,
          verseStart: 16,
        } as never),
      ).rejects.toEqual({ status })
    },
  )

  // Sir 1 stores 38 verses (the prologue's eight, then the chapter's 1-30 as
  // keys 9-38): the probe finds key 35, which prints 27, though the chapter has
  // no verse 35, and the reader would open nothing.
  it("says so for a typed verse the chapter prints no number for", async () => {
    referenceService.extract.mockReturnValue([
      {
        match: "Sir 1,35",
        index: 0,
        book: "sir",
        chapter: 1,
        verses: [{ type: "single", verse: 35 }],
      },
    ])
    bookService.findBook.mockReturnValue({
      id: "sir",
      abrv: "Sir",
      shortName: "Ben Sira",
      name: "Livro de Ben Sira",
      chapterCount: 51,
    })
    apiService.getVerse.mockReturnValue(
      of({
        number: 35,
        numberLabel: "27",
        bookId: "sir",
        chapterNumber: 1,
      } as Verse),
    )
    apiService.getChapter.mockReturnValue(
      of({
        bookId: "sir",
        number: 1,
        verses: [
          { number: 1, numberLabel: "1", bookId: "sir", chapterNumber: 1 },
          ...Array.from({ length: 30 }, (_, i) => ({
            number: i + 9,
            numberLabel: `${i + 1}`,
            bookId: "sir",
            chapterNumber: 1,
          })),
        ],
      } as unknown as Chapter),
    )

    vi.spyOn(console, "error").mockReturnValue(undefined)
    await component.onSearchSubmit("Sir 1,35")

    expect(snackBar.open).not.toHaveBeenCalled()
    expect(component.noSuchPassage).toBe(true)
    expect(router.navigate).not.toHaveBeenCalled()
  })

  describe("a theme of the pastoral index", () => {
    const offered = () =>
      Array.from(
        (
          fixture.nativeElement as HTMLElement
        ).querySelectorAll<HTMLAnchorElement>("a.passage-suggestion"),
      )

    beforeEach(() => {
      referenceService.extract.mockReturnValue([])
      apiService.search.mockReturnValue(
        of({ verses: [], total: 0, currentPage: 1, totalPages: 0 }),
      )
      component.ngOnInit()
    })

    it("is offered at once, whatever the accents", () => {
      component.onTyping("abba")

      expect(offered().map((link) => link.getAttribute("href"))).toEqual([
        "/indice/abba",
      ])
      expect(offered()[0].textContent).toContain("Abbá")
      expect(apiService.search).not.toHaveBeenCalled()
    })

    it("offers a few, those beginning with what is typed", () => {
      component.onTyping("ab")
      expect(offered().length).toBe(3)
      expect(offered()[0].getAttribute("href")).toBe("/indice/abba")

      // Only in the middle of "Aarão": most titles have some such piece.
      component.onTyping("arao")
      expect(offered().map((link) => link.getAttribute("href"))).toEqual([])
    })

    it("is offered for a word later in its title", () => {
      component.onTyping("fraterna")
      expect(offered().map((link) => link.getAttribute("href"))).toEqual([
        "/indice/correcao-fraterna",
      ])
    })

    it("finds a word after a slash, as in Olhar/olhos", () => {
      component.onTyping("olhos")
      expect(offered().map((link) => link.getAttribute("href"))).toContain(
        "/indice/olhar-olhos",
      )
    })

    it("offers the titles it starts before those it's only a word in", () => {
      component.onTyping("cristo")
      expect(offered()[0].getAttribute("href")).toBe("/indice/cristo-cristao")
    })

    it("is gone once the field no longer names it", () => {
      component.onTyping("abba")
      component.onTyping("")
      expect(offered()).toEqual([])
    })

    it("stays above the results of searching its words", async () => {
      await component.onSearchSubmit("abba")
      fixture.detectChanges()

      expect(offered().length).toBe(1)
      expect(apiService.search).toHaveBeenCalledWith("abba", 1)
    })

    it("opens in the index", () => {
      component.onTyping("abba")
      const click = new MouseEvent("click", { cancelable: true })
      offered()[0].dispatchEvent(click)

      expect(click.defaultPrevented).toBe(true)
      expect(router.navigate).toHaveBeenCalledWith(["/indice", "abba"])
    })

    it("leaves a modified click to the browser", () => {
      const click = new MouseEvent("click", { ctrlKey: true })
      component.openTheme(click, "abba")

      expect(router.navigate).not.toHaveBeenCalled()
    })
  })

  describe("a typed reference", () => {
    const about: Book = {
      id: "about",
      abrv: "Sobre",
      shortName: "Sobre a Bíblia",
      name: "Sobre a Bíblia dos Capuchinhos",
      chapterCount: 1,
    }
    const john: Book = {
      id: "jhn",
      abrv: "Jo",
      shortName: "João",
      name: "Evangelho segundo São João",
      chapterCount: 21,
    }
    const psalms: Book = {
      id: "psa",
      abrv: "Sl",
      shortName: "Salmos",
      name: "Livro dos Salmos",
      chapterCount: 150,
    }
    const reference = (book: string, chapter: number, verse?: number) => ({
      match: `${book} ${chapter}`,
      index: 0,
      book,
      chapter,
      ...(verse ? { verses: [{ type: "single" as const, verse }] } : {}),
    })
    /** What the extractor finds in each text asked about. */
    const extracts = (found: Record<string, BibleReference[]>) =>
      referenceService.extract.mockImplementation(
        (text: string) => found[text] ?? [],
      )

    beforeEach(() => {
      apiService.search.mockReturnValue(
        of({ verses: [], total: 0, currentPage: 1, totalPages: 0 }),
      )
      component.ngOnInit()
    })

    // findBook falls back to the About page for a book it doesn't know:
    // "1 Co 13,4" offered "Abrir Sobre a Bíblia 13,4", and Return asked for
    // /about/13/4, which doesn't exist.
    it("never takes a book it doesn't know for the About page", async () => {
      vi.useFakeTimers()
      referenceService.extract.mockReturnValue([reference("1 Xy", 13, 4)])
      bookService.findBook.mockReturnValue(about)

      component.onTyping("1 Xy 13,4")
      expect(component.passageSuggestions).toEqual([])

      void component.onSearchSubmit("1 Xy 13,4")
      await vi.advanceTimersByTimeAsync(0)
      expect(apiService.getVerse).not.toHaveBeenCalled()
      expect(router.navigate).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS)
    })

    it("opens the book that the typed abbreviation names", async () => {
      const corinthians: Book = {
        id: "1co",
        abrv: "1 Cor",
        shortName: "1 Coríntios",
        name: "Primeira Carta aos Coríntios",
        chapterCount: 16,
      }
      referenceService.extract.mockReturnValue([reference("1 Co", 13, 4)])
      bookService.findTypedBook.mockImplementation((text: string) =>
        text === "1 Co" ? corinthians : undefined,
      )
      apiService.getVerse.mockReturnValue(of({} as Verse))

      component.onTyping("1 Co 13,4")
      expect(component.passageSuggestions[0]?.label).toBe(
        "Abrir 1 Coríntios 13,4",
      )
      await component.onSearchSubmit("1 Co 13,4")

      expect(router.navigate).toHaveBeenCalledWith(["/", "1co", 13], {
        queryParams: { verseStart: 4 },
      })
    })

    // «Jo 3,16, 1Cor13,4» offered «Abrir João 3,16» alone.
    it("offers each passage named, in order", async () => {
      const corinthians: Book = {
        id: "1co",
        abrv: "1Cor",
        shortName: "1 Coríntios",
        name: "Primeira Carta aos Coríntios",
        chapterCount: 16,
      }
      const cor = { ...reference("1Cor", 13, 4), match: "1Cor13,4" }
      extracts({
        "Jo 3,16, 1Cor13,4; 4,1; Jo 2,1": [
          reference("Jo", 3, 16),
          { ...cor, index: 9 },
          // "; 4,1" borrows the book before it.
          { ...reference("1Cor", 4, 1), match: "4,1", index: 19 },
          { ...reference("Jo", 2, 1), index: 24 },
        ],
        "1Cor13,4": [cor],
        "1Cor 4,1": [{ ...reference("1Cor", 4, 1), match: "1Cor 4,1" }],
        "Jo 2,1": [reference("Jo", 2, 1)],
      })
      bookService.findBook.mockImplementation((text: string) =>
        text === "1Cor" ? corinthians : john,
      )
      apiService.getVerse.mockReturnValue(of({} as Verse))

      component.onTyping("Jo 3,16, 1Cor13,4; 4,1; Jo 2,1")
      fixture.detectChanges()
      const offers = Array.from(
        (
          fixture.nativeElement as HTMLElement
        ).querySelectorAll<HTMLButtonElement>("button.passage-suggestion"),
      )
      expect(offers.map((offer) => offer.textContent?.trim())).toEqual([
        expect.stringContaining("Abrir João 3,16"),
        expect.stringContaining("Abrir 1 Coríntios 13,4"),
        expect.stringContaining("Abrir 1 Coríntios 4,1"),
        expect.stringContaining("Abrir João 2,1"),
      ])
      expect(component.passageSuggestions[2].query).toBe("1Cor 4,1")

      offers[1].click()
      await vi.waitFor(() =>
        expect(router.navigate).toHaveBeenCalledWith(["/", "1co", 13], {
          queryParams: { verseStart: 4 },
        }),
      )
      // Back found the search before the list, and the list gone.
      expect(location.replaceState).toHaveBeenLastCalledWith(
        "/search",
        `q=${encodeURIComponent("Jo 3,16, 1Cor13,4; 4,1; Jo 2,1")}`,
      )
    })

    // «Jo 3,16; 1 Jo 2,3» opened the first, with no word of the other.
    it("offers the next passage of the list over the one opened", async () => {
      const list = "Jo 3,16; Jo 4,1; Jo 2,1"
      extracts({
        [list]: [
          reference("Jo", 3, 16),
          { ...reference("Jo", 4, 1), index: 9 },
          { ...reference("Jo", 2, 1), index: 17 },
        ],
        "Jo 4,1": [reference("Jo", 4, 1)],
        "Jo 2,1": [reference("Jo", 2, 1)],
      })
      bookService.findBook.mockReturnValue(john)
      apiService.getVerse.mockReturnValue(of({} as Verse))
      const next = vi
        .spyOn(TestBed.inject(ToastService), "showNext")
        .mockReturnValue(undefined)

      component.onTyping(list)
      await component.onSearchSubmit(list)
      expect(next.mock.calls[0][0]).toMatchObject({ book: john, chapter: 3 })
      expect(next.mock.calls[0][1]).toMatchObject([
        {
          label: "João 4,1",
          commands: ["/", "jhn", 4],
          extras: { queryParams: { verseStart: 1 } },
        },
        { label: "João 2,1", commands: ["/", "jhn", 2] },
      ])

      // The last of them, tapped: none after it.
      component.onTyping(list)
      await component.onSearchSubmit("Jo 2,1")
      expect(next).toHaveBeenCalledTimes(1)
    })

    // Opened again, the first one would have sent the reader straight off.
    it("offers the list again on Back, opening none of it", async () => {
      extracts({
        "Jo 3,16; Jo 2,1": [
          reference("Jo", 3, 16),
          { ...reference("Jo", 2, 1), index: 9 },
        ],
        "Jo 2,1": [reference("Jo", 2, 1)],
      })
      bookService.findBook.mockReturnValue(john)
      // The page left for the passage: only the one come back to listens.
      fixture.destroy()
      navigationTrigger = "popstate"
      queryParamMapSubject.next(convertToParamMap({ q: "Jo 3,16; Jo 2,1" }))
      const back = TestBed.createComponent(SearchComponent, {
        inferTagName: true,
      })
      navigationTrigger = null
      back.detectChanges()
      // The field is filled from the start, which keeps the keyboard down.
      const bar = back.nativeElement.querySelector("search-bar")
      expect(bar.value).toBe("Jo 3,16; Jo 2,1")
      expect(bar.focusOnOpen).toBe(false)
      await vi.waitFor(() =>
        expect(
          back.componentInstance.passageSuggestions.map(({ label }) => label),
        ).toEqual(["Abrir João 3,16", "Abrir João 2,1"]),
      )
      expect(apiService.getVerse).not.toHaveBeenCalled()
      expect(router.navigate).not.toHaveBeenCalled()
    })

    // A reload, or a tab the system let go, is no step back in history: it
    // sent the reader straight into the first passage.
    it("offers the list again on a reload", async () => {
      extracts({
        "Jo 3,16; Jo 2,1": [
          reference("Jo", 3, 16),
          { ...reference("Jo", 2, 1), index: 9 },
        ],
        "Jo 2,1": [reference("Jo", 2, 1)],
      })
      bookService.findBook.mockReturnValue(john)
      fixture.destroy()
      vi.spyOn(performance, "getEntriesByType").mockReturnValue([
        { type: "reload" } as unknown as PerformanceEntry,
      ])
      queryParamMapSubject.next(convertToParamMap({ q: "Jo 3,16; Jo 2,1" }))
      const reloaded = TestBed.createComponent(SearchComponent, {
        inferTagName: true,
      })
      reloaded.detectChanges()
      await vi.waitFor(() =>
        expect(reloaded.componentInstance.passageSuggestions.length).toBe(2),
      )
      expect(router.navigate).not.toHaveBeenCalled()
    })

    // Without the offers, which the first submit clears, it was forgotten.
    it("keeps the list for Back when it is submitted twice", async () => {
      extracts({
        "Jo 3,16; Jo 2,1": [
          reference("Jo", 3, 16),
          { ...reference("Jo", 2, 1), index: 9 },
        ],
        "Jo 2,1": [reference("Jo", 2, 1)],
      })
      bookService.findBook.mockReturnValue(john)
      vi.spyOn(console, "error").mockReturnValue(undefined)
      apiService.getVerse.mockReturnValueOnce(
        throwError(() => new Error("Offline - verse not cached")),
      )
      component.onTyping("Jo 3,16; Jo 2,1")
      await component.onSearchSubmit("Jo 3,16; Jo 2,1")
      apiService.getVerse.mockReturnValue(of({} as Verse))
      await component.onSearchSubmit("Jo 3,16; Jo 2,1")

      expect(router.navigate).toHaveBeenCalledTimes(1)
      expect(location.replaceState).toHaveBeenLastCalledWith(
        "/search",
        `q=${encodeURIComponent("Jo 3,16; Jo 2,1")}`,
      )
    })

    // Neither offered nor searched, it left the blank page's hint.
    it("says on Back too that a passage does not exist", async () => {
      extracts({ "Jo 99": [reference("Jo", 99)] })
      bookService.findBook.mockReturnValue(john)
      fixture.destroy()
      navigationTrigger = "popstate"
      queryParamMapSubject.next(convertToParamMap({ q: "Jo 99" }))
      const back = TestBed.createComponent(SearchComponent, {
        inferTagName: true,
      })
      navigationTrigger = null
      back.detectChanges()

      await vi.waitFor(() =>
        expect(back.componentInstance.noSuchPassage).toBe(true),
      )
    })

    // No psalm has the verse in either numbering: the offer made at first was
    // taken back, and nothing said why.
    it("says on Back too that no psalm has the verse", async () => {
      extracts({ "Sl 118,200": [reference("Sl", 118, 200)] })
      bookService.findBook.mockReturnValue(psalms)
      apiService.getChapter.mockReturnValue(
        of({ bookId: "psa", number: 118, verses: [{ number: 29 }] } as Chapter),
      )
      fixture.destroy()
      navigationTrigger = "popstate"
      queryParamMapSubject.next(convertToParamMap({ q: "Sl 118,200" }))
      const back = TestBed.createComponent(SearchComponent, {
        inferTagName: true,
      })
      navigationTrigger = null
      back.detectChanges()

      await vi.waitFor(() =>
        expect(back.componentInstance.noSuchPassage).toBe(true),
      )
    })

    // Offered before any verse is checked, the list was then taken back whole.
    it("says on Back too that no psalm has a list's first verse", async () => {
      const list = "Sl 118,200; Jo 3,16"
      extracts({
        [list]: [
          reference("Sl", 118, 200),
          { ...reference("Jo", 3, 16), index: 12 },
        ],
        "Jo 3,16": [reference("Jo", 3, 16)],
      })
      bookService.findBook.mockImplementation((text: string) =>
        text === "Sl" ? psalms : john,
      )
      apiService.getChapter.mockReturnValue(
        of({ bookId: "psa", number: 118, verses: [{ number: 29 }] } as Chapter),
      )
      fixture.destroy()
      navigationTrigger = "popstate"
      queryParamMapSubject.next(convertToParamMap({ q: list }))
      const back = TestBed.createComponent(SearchComponent, {
        inferTagName: true,
      })
      navigationTrigger = null
      back.detectChanges()

      await vi.waitFor(() =>
        expect(back.componentInstance.noSuchPassage).toBe(true),
      )
    })

    it("keeps the list for Back from a psalm chosen for it", async () => {
      const list = "Sl 94; Jo 3,16"
      extracts({
        [list]: [reference("Sl", 94), { ...reference("Jo", 3, 16), index: 7 }],
        "Jo 3,16": [reference("Jo", 3, 16)],
      })
      bookService.findBook.mockImplementation((text: string) =>
        text === "Sl" ? psalms : john,
      )
      await component.onTyping(list)
      await component.onSearchSubmit(list)
      expect(component.psalmChoice?.length).toBe(2)
      const next = vi
        .spyOn(TestBed.inject(ToastService), "showNext")
        .mockReturnValue(undefined)

      component.openPassage(new MouseEvent("click"), "psa", 95)

      expect(location.replaceState).toHaveBeenLastCalledWith(
        "/search",
        `q=${encodeURIComponent(list)}`,
      )
      await vi.waitFor(() =>
        expect(next).toHaveBeenCalledWith(
          { book: { id: "psa" }, chapter: 95 },
          [expect.objectContaining({ label: "João 3,16" })],
        ),
      )
    })

    // The list typed and left took the shared passage's address, and its Back.
    it("keeps a list left in the field out of a passage shared since", async () => {
      extracts({
        "Jo 3,16; Jo 2,1": [
          reference("Jo", 3, 16),
          { ...reference("Jo", 2, 1), index: 9 },
        ],
        "Jo 2,1": [reference("Jo", 2, 1)],
        "Jo 15,1": [reference("Jo", 15, 1)],
      })
      bookService.findBook.mockReturnValue(john)
      apiService.getVerse.mockReturnValue(of({} as Verse))
      await component.onTyping("Jo 3,16; Jo 2,1")

      queryParamMapSubject.next(convertToParamMap({ q: "Jo 15,1" }))

      await vi.waitFor(() => expect(router.navigate).toHaveBeenCalledTimes(1))
      expect(location.replaceState).not.toHaveBeenCalled()
    })

    // Back to a plain /search left the page taking the next share for a Back.
    it("opens a list shared into a page come back to without a query", async () => {
      extracts({
        "Jo 3,16; Jo 2,1": [
          reference("Jo", 3, 16),
          { ...reference("Jo", 2, 1), index: 9 },
        ],
        "Jo 2,1": [reference("Jo", 2, 1)],
      })
      bookService.findBook.mockReturnValue(john)
      apiService.getVerse.mockReturnValue(of({} as Verse))
      fixture.destroy()
      navigationTrigger = "popstate"
      const back = TestBed.createComponent(SearchComponent, {
        inferTagName: true,
      })
      navigationTrigger = null
      back.detectChanges()

      queryParamMapSubject.next(convertToParamMap({ q: "Jo 3,16; Jo 2,1" }))

      await vi.waitFor(() => expect(router.navigate).toHaveBeenCalledTimes(1))
    })

    // The list kept its claim on Back after it had opened nothing.
    it("leaves Back to the results when a passage of a list couldn't open", async () => {
      apiService.search.mockReturnValue(
        of({
          verses: [
            {
              bookId: "jhn",
              chapterNumber: 10,
              number: 11,
              verseLabel: "11",
              text: [{ type: "text", text: "Eu sou o bom pastor." }],
            },
          ],
          total: 1,
          currentPage: 1,
          totalPages: 1,
        }),
      )
      extracts({
        "Jo 3,16; Jo 2,1": [
          reference("Jo", 3, 16),
          { ...reference("Jo", 2, 1), index: 9 },
        ],
        "Jo 2,1": [reference("Jo", 2, 1)],
      })
      bookService.findBook.mockImplementation((text: string) =>
        text === "Jo" ? john : (undefined as unknown as Book),
      )
      await component.onSearchSubmit("pastor")
      apiService.getVerse.mockReturnValue(
        throwError(() => new Error("Offline - verse not cached")),
      )
      vi.spyOn(console, "error").mockReturnValue(undefined)
      component.onTyping("Jo 3,16; Jo 2,1")
      await component.onSearchSubmit("Jo 3,16; Jo 2,1")
      expect(router.navigate).not.toHaveBeenCalled()

      component.openPassage(new MouseEvent("click"), "jhn", 10, 11)

      expect(location.replaceState).toHaveBeenLastCalledWith(
        "/search",
        "q=pastor",
      )
    })

    // Hidden overflow clipped the offers past the page's height.
    it("scrolls a long list of offers with the page", () => {
      component.passageSuggestions = Array.from({ length: 20 }, (_, i) => ({
        label: `Abrir João 3,${i + 1}`,
        query: `Jo 3,${i + 1}`,
      }))
      fixture.detectChanges()
      const page = (fixture.nativeElement as HTMLElement).querySelector(
        ".search-container",
      ) as HTMLElement

      expect(page.scrollHeight).toBeGreaterThan(page.clientHeight)
      expect(getComputedStyle(page).overflowY).toBe("auto")
    })

    it("scrolls the last offer clear of the app's bottom bar", () => {
      const root = document.documentElement.style
      document.body.classList.add("native-chrome")
      root.setProperty("--native-chrome-bottom", "90px")
      root.setProperty("--app-chrome-bottom", "90px")
      component.passageSuggestions = Array.from({ length: 20 }, (_, i) => ({
        label: `Abrir João 3,${i + 1}`,
        query: `Jo 3,${i + 1}`,
      }))
      fixture.detectChanges()
      const el = fixture.nativeElement as HTMLElement
      const page = el.querySelector(".search-container") as HTMLElement
      page.scrollTop = page.scrollHeight
      const last = [...el.querySelectorAll(".passage-suggestion")].at(-1)

      const under =
        page.getBoundingClientRect().bottom -
        (last as Element).getBoundingClientRect().bottom
      document.body.classList.remove("native-chrome")
      root.removeProperty("--native-chrome-bottom")
      root.removeProperty("--app-chrome-bottom")
      expect(under).toBeGreaterThanOrEqual(90)
    })

    describe("among several", () => {
      const matthew: Book = {
        id: "mat",
        abrv: "Mt",
        shortName: "Mateus",
        name: "Evangelho segundo São Mateus",
        chapterCount: 28,
      }
      beforeEach(() => {
        bookService.findBook.mockImplementation((text: string) =>
          text === "Mt" ? matthew : john,
        )
        apiService.getVerse.mockReturnValue(of({} as Verse))
      })
      const labels = () => component.passageSuggestions.map((s) => s.label)

      // «Mt 5,1; 6,1-7,3» offered chapter 6 without its verse.
      it("opens a later range across chapters at its first verse", async () => {
        const across = {
          type: "crossChapterRange" as const,
          startChapter: 6,
          startVerse: 1,
          endChapter: 7,
          endVerse: 3,
        }
        extracts({
          "Mt 5,1; 6,1-7,3": [
            reference("Mt", 5, 1),
            {
              match: "6,1-7,3",
              index: 8,
              book: "Mt",
              chapter: 6,
              crossChapter: across,
            },
          ],
          "Mt 6,1-7,3": [
            {
              match: "Mt 6,1-7,3",
              index: 0,
              book: "Mt",
              chapter: 6,
              crossChapter: across,
            },
          ],
        })
        vi.spyOn(TestBed.inject(ToastService), "show").mockReturnValue()
        component.onTyping("Mt 5,1; 6,1-7,3")
        expect(component.passageSuggestions[1]?.query).toBe("Mt 6,1-7,3")

        component.openSuggestion(component.passageSuggestions[1])
        await vi.waitFor(() =>
          expect(router.navigate).toHaveBeenCalledWith(["/", "mat", 6], {
            queryParams: { verseStart: 1, verses: "1-7,3" },
          }),
        )
      })

      // «Jo 99; Mt 5,3» offered Mateus 5,3, but Return said Jo 99 doesn't exist.
      it("offers none when the first, which Return opens, can't be", () => {
        extracts({
          "Jo 99; Mt 5,3": [
            reference("Jo", 99),
            { ...reference("Mt", 5, 3), index: 7 },
          ],
          "Mt 5,3": [reference("Mt", 5, 3)],
        })
        component.onTyping("Jo 99; Mt 5,3")
        expect(component.passageSuggestions).toEqual([])
      })

      // «Jo 3,16; Jo 3,16» offered it twice.
      it("offers a passage once, and the next one in its place", () => {
        extracts({
          "Jo 3,16; 3,16; Mt 5,3; Mt 5,4": [
            reference("Jo", 3, 16),
            { ...reference("Jo", 3, 16), match: "3,16", index: 9 },
            { ...reference("Mt", 5, 3), index: 15 },
            { ...reference("Mt", 5, 4), index: 23 },
          ],
          "Jo 3,16": [reference("Jo", 3, 16)],
          "Mt 5,3": [reference("Mt", 5, 3)],
          "Mt 5,4": [reference("Mt", 5, 4)],
        })
        component.onTyping("Jo 3,16; 3,16; Mt 5,3; Mt 5,4")
        expect(labels()).toEqual([
          "Abrir João 3,16",
          "Abrir Mateus 5,3",
          "Abrir Mateus 5,4",
        ])
      })
    })

    // The missal's "Lc 15, 1-3. 11-32" opened at verse 1 and marked it alone.
    describe("with a range of verses", () => {
      const luke: Book = {
        id: "luk",
        abrv: "Lc",
        shortName: "Lucas",
        name: "Evangelho segundo São Lucas",
        chapterCount: 24,
      }
      const opens = async (
        query: string,
        verses: VerseReference[],
        label: string,
        queryParams: Params,
      ) => {
        referenceService.extract.mockReturnValue([
          { match: query, index: 0, book: "Lc", chapter: 15, verses },
        ])
        bookService.findBook.mockReturnValue(luke)
        apiService.getVerse.mockReturnValue(of({} as Verse))

        component.onTyping(query)
        expect(component.passageSuggestions[0]?.label).toBe(label)
        await component.onSearchSubmit(query)
        expect(router.navigate).toHaveBeenCalledWith(["/", "luk", 15], {
          queryParams,
        })
      }

      it("opens all of it", async () => {
        await opens(
          "Lc 15, 11-32",
          [{ type: "range", start: 11, end: 32 }],
          "Abrir Lucas 15,11-32",
          { verseStart: 11, verseEnd: 32 },
        )
      })

      // «Is 50,5-9a» offered «Abrir Isaías 50,5-9».
      it("names half verses as cited, and opens the whole ones", async () => {
        await opens(
          "Lc 15,5b-9a",
          [{ type: "range", start: 5, startPart: "b", end: 9, endPart: "a" }],
          "Abrir Lucas 15,5b-9a",
          { verseStart: 5, verseEnd: 9 },
        )
      })

      describe("a passage past its chapter", () => {
        const submit = async (endChapter: number, endVerse: number) => {
          const toast = vi
            .spyOn(
              TestBed.inject(ToastService) as unknown as {
                put: (message: string, options: ToastOptions) => () => void
              },
              "put",
            )
            .mockReturnValue(() => {})
          router.navigate.mockResolvedValue(true)
          const query = `Lc 15,11-${endChapter},${endVerse}`
          referenceService.extract.mockReturnValue([
            {
              match: query,
              index: 0,
              book: "Lc",
              chapter: 15,
              crossChapter: {
                type: "crossChapterRange",
                startChapter: 15,
                startVerse: 11,
                endChapter,
                endVerse,
              },
            },
          ])
          bookService.findBook.mockReturnValue(luke)
          apiService.getVerse.mockReturnValue(of({} as Verse))
          component.onTyping(query)
          const label = component.passageSuggestions[0]?.label
          await component.onSearchSubmit(query)
          return { label, toast }
        }

        // It marked the first verse, with no word of the rest.
        it.each([
          [16, 2, "16,1-2", { verseStart: 1, verseEnd: 2 }],
          // And from there on, past the next chapter too.
          [17, 2, "16,1-17,2", { verseStart: 1, verses: "1-17,2" }],
        ])(
          "says where it goes on: to %i,%i",
          async (chapter, verse, rest, queryParams) => {
            const { label, toast } = await submit(chapter, verse)
            expect(label).toBe(`Abrir Lucas 15,11-${chapter},${verse}`)
            expect(router.navigate).toHaveBeenCalledWith(["/", "luk", 15], {
              queryParams: {
                verseStart: 11,
                verses: `11-${chapter},${verse}`,
              },
            })
            const [message, options] = toast.mock.lastCall ?? []
            expect(message).toBe(`Continua em Lucas ${rest}`)
            options?.onAction?.()
            expect(router.navigate).toHaveBeenLastCalledWith(["/", "luk", 16], {
              queryParams,
            })
          },
        )

        // «Mt 28,16-29,5» went on «em Mateus 29», which there is none of.
        it("goes on nowhere past the book's last chapter", async () => {
          const { toast } = await submit(luke.chapterCount + 1, 5)
          expect(router.navigate).toHaveBeenCalled()
          expect(toast).not.toHaveBeenCalled()
        })

        // «Lc 15,11-15,20» marked 11 to 32, and went on «em Lucas 16,1-20».
        it("goes on nowhere if it ends in the same chapter", async () => {
          const { label, toast } = await submit(15, 20)
          expect(label).toBe("Abrir Lucas 15,11-20")
          expect(router.navigate).toHaveBeenCalledWith(["/", "luk", 15], {
            queryParams: { verseStart: 11, verseEnd: 20 },
          })
          expect(toast).not.toHaveBeenCalled()
        })
      })

      it("opens a list of ranges, naming its verses", async () => {
        await opens(
          "Lc 15, 1-3. 11-32",
          [
            { type: "range", start: 1, end: 3 },
            { type: "range", start: 11, end: 32 },
          ],
          "Abrir Lucas 15,1-3.11-32",
          { verseStart: 1, verseEnd: 32, verses: "1-3.11-32" },
        )
      })
    })

    // The status region (role=status) went on saying it after the field was
    // cleared, though the notice on the page was gone.
    it("takes the notice out of the status region when the field is cleared", async () => {
      referenceService.extract.mockReturnValue([reference("Jo", 99)])
      bookService.findBook.mockReturnValue(john)
      const status = () =>
        fixture.nativeElement
          .querySelector("[role=status]")
          ?.textContent?.trim()
      component.statusMessage = "12 resultados"

      await component.onSearchSubmit("Jo 99")
      fixture.detectChanges()
      expect(status()).toBe("Este capítulo ou versículo não existe.")

      component.onTyping("")
      fixture.detectChanges()
      expect(component.noSuchPassage).toBe(false)
      expect(fixture.nativeElement.textContent).not.toContain(
        "Este capítulo ou versículo não existe.",
      )
      expect(status()).toBe("12 resultados")
    })

    // The address kept the search before it: a reload showed its results.
    it("puts a reference that opens nothing in the address, till it is edited", async () => {
      apiService.search.mockReturnValue(
        of({ verses: [], total: 0 } as unknown as VersePage),
      )
      referenceService.extract.mockReturnValue([])
      await component.onSearchSubmit("pastor")
      expect(location.replaceState).toHaveBeenLastCalledWith(
        "/search",
        "q=pastor",
      )

      referenceService.extract.mockReturnValue([reference("Jo", 99)])
      bookService.findBook.mockReturnValue(john)
      await component.onSearchSubmit("Jo 99")
      expect(location.replaceState).toHaveBeenLastCalledWith(
        "/search",
        "q=Jo%2099",
      )

      // The list of «pastor» is back, to open a result from and come Back to.
      referenceService.extract.mockReturnValue([])
      component.onTyping("pastor")
      expect(location.replaceState).toHaveBeenLastCalledWith(
        "/search",
        "q=pastor",
      )
    })

    it("leaves no reference that opens nothing in the address of a blank search", async () => {
      referenceService.extract.mockReturnValue([reference("Jo", 99)])
      bookService.findBook.mockReturnValue(john)
      await component.onSearchSubmit("Jo 99")
      component.onTyping("")

      expect(location.replaceState).toHaveBeenLastCalledWith("/search", "")
    })

    it("puts a psalm with two numbers in the address", async () => {
      referenceService.extract.mockReturnValue([reference("Sl", 22)])
      bookService.findBook.mockReturnValue({
        ...john,
        id: "psa",
        chapterCount: 150,
      })
      apiService.getVerse.mockReturnValue(of({ text: [] } as unknown as Verse))
      await component.onSearchSubmit("Sl 22")

      expect(component.psalmChoice).not.toBeNull()
      expect(location.replaceState).toHaveBeenLastCalledWith(
        "/search",
        "q=Sl%2022",
      )
    })

    it("takes a dismissed psalm question out of the address", async () => {
      referenceService.extract.mockReturnValue([reference("Sl", 22)])
      bookService.findBook.mockReturnValue({
        ...john,
        id: "psa",
        chapterCount: 150,
      })
      apiService.getVerse.mockReturnValue(of({ text: [] } as unknown as Verse))
      await component.onSearchSubmit("Sl 22")

      referenceService.extract.mockReturnValue([])
      component.onTyping("")

      expect(component.psalmChoice).toBeNull()
      expect(location.replaceState).toHaveBeenLastCalledWith("/search", "")
    })

    it("gives a listed passage the means to check its verse", async () => {
      const list = "Jo 3; Jo 4,99"
      extracts({
        [list]: [
          reference("Jo", 3, 1),
          { ...reference("Jo", 4, 99), index: 6 },
        ],
        "Jo 4,99": [reference("Jo", 4, 99)],
      })
      bookService.findBook.mockReturnValue(john)
      apiService.getVerse.mockReturnValue(of({} as Verse))
      const next = vi
        .spyOn(TestBed.inject(ToastService), "showNext")
        .mockReturnValue(undefined)
      component.onTyping(list)
      await component.onSearchSubmit(list)

      apiService.getVerse.mockReturnValue(throwError(() => ({ status: 404 })))

      expect(await next.mock.calls[0][1][0].exists?.()).toBe(false)
    })

    it("carries both of a listed psalm's numbers to the next of a list", async () => {
      const list = "Jo 3; Sl 22"
      extracts({
        [list]: [reference("Jo", 3, 1), { ...reference("Sl", 22), index: 6 }],
        "Sl 22": [reference("Sl", 22)],
      })
      bookService.findBook.mockImplementation((name: string) =>
        name === "Sl" ? { ...john, id: "psa", chapterCount: 150 } : john,
      )
      apiService.getVerse.mockReturnValue(of({} as Verse))
      const next = vi
        .spyOn(TestBed.inject(ToastService), "showNext")
        .mockReturnValue(undefined)

      component.onTyping(list)
      await component.onSearchSubmit(list)

      expect(next.mock.calls[0][1]).toMatchObject([
        { chapter: 22, otherChapter: 23 },
      ])
    })

    // Submitted twice, the notice was kept as the status to go back to.
    it("goes back to the earlier status after the same reference is submitted twice", async () => {
      referenceService.extract.mockReturnValue([reference("Jo", 99)])
      bookService.findBook.mockReturnValue(john)
      component.statusMessage = "12 resultados"

      await component.onSearchSubmit("Jo 99")
      await component.onSearchSubmit("Jo 99")
      component.onTyping("")
      fixture.detectChanges()

      expect(
        fixture.nativeElement
          .querySelector("[role=status]")
          ?.textContent?.trim(),
      ).toBe("12 resultados")
    })

    // A slow answer for a reference the reader has since erased.
    // Submitted again, then cleared while the second lookup was under way.
    it("takes the notice out of the status region when the field is cleared during a repeated lookup", async () => {
      vi.spyOn(console, "error").mockReturnValue(undefined)
      referenceService.extract.mockReturnValue([reference("Jo", 3, 99)])
      bookService.findBook.mockReturnValue(john)
      component.statusMessage = "12 resultados"
      apiService.getVerse.mockReturnValue(throwError(() => ({ status: 404 })))
      await component.onSearchSubmit("Jo 3,99")
      expect(component.statusMessage).toBe(
        "Este capítulo ou versículo não existe.",
      )

      const probe = new Subject<never>()
      apiService.getVerse.mockReturnValue(probe.asObservable())
      const again = component.onSearchSubmit("Jo 3,99")
      await Promise.resolve()
      component.onTyping("")
      probe.error({ status: 404 })
      await again
      fixture.detectChanges()

      expect(
        fixture.nativeElement
          .querySelector("[role=status]")
          ?.textContent?.trim(),
      ).toBe("12 resultados")
    })

    it("shows no notice for a reference edited away while it was checked", async () => {
      vi.spyOn(console, "error").mockReturnValue(undefined)
      referenceService.extract.mockReturnValue([reference("Jo", 3, 99)])
      bookService.findBook.mockReturnValue(john)
      const probe = new Subject<never>()
      apiService.getVerse.mockReturnValue(probe.asObservable())

      const submitted = component.onSearchSubmit("Jo 3,99")
      await Promise.resolve()
      component.onTyping("")
      probe.error({ status: 404 })
      await submitted
      fixture.detectChanges()

      expect(component.noSuchPassage).toBe(false)
      expect(fixture.nativeElement.textContent).not.toContain(
        "Este capítulo ou versículo não existe.",
      )
    })

    it("offers no chapter past the book's last, and says so at once", async () => {
      referenceService.extract.mockReturnValue([reference("Jo", 99)])
      bookService.findBook.mockReturnValue(john)

      component.onTyping("Jo 99")
      expect(component.passageSuggestions).toEqual([])
      expect(component.pendingSearch).toBe(false)

      await component.onSearchSubmit("Jo 99")
      expect(apiService.getVerse).not.toHaveBeenCalled()
      expect(snackBar.open).not.toHaveBeenCalled()
      // On the page, where results go, until the query changes.
      expect(component.noSuchPassage).toBe(true)
      fixture.detectChanges()
      expect(
        fixture.nativeElement.querySelector(".empty-state")?.textContent,
      ).toContain("Este capítulo ou versículo não existe.")
      component.onTyping("Jo 9")
      expect(component.noSuchPassage).toBe(false)
      expect(router.navigate).not.toHaveBeenCalled()
    })
  })

  describe("back from a result", () => {
    const page = (count: number): VersePage => ({
      verses: Array.from({ length: count }, (_, i) => ({
        bookId: "jhn",
        chapterNumber: 10,
        number: i + 1,
        verseLabel: `${i + 1}`,
        text: [{ type: "text", text: "Eu sou o bom pastor." }],
      })),
      total: count,
      currentPage: 1,
      totalPages: 1,
    })

    beforeEach(() => {
      referenceService.extract.mockReturnValue([])
      apiService.search.mockReturnValue(of(page(40)))
    })

    it("keeps the query in the URL, without a step back of its own", async () => {
      component.ngOnInit()
      await component.onSearchSubmit("bom pastor")

      expect(location.replaceState).toHaveBeenCalledWith(
        "/search",
        "q=bom%20pastor",
      )
    })

    // Back came to an empty search: the query, the results and the place in
    // them were gone, and the keyboard came up over the page.
    it("finds the results where they were left, without searching again", async () => {
      // The page's height, which the app sets: the list scrolls within it.
      document.documentElement.style.setProperty("--app-inset-bottom", "0px")
      fixture.detectChanges()
      await component.onSearchSubmit("bom pastor")
      fixture.detectChanges()
      const list = fixture.nativeElement.querySelector(
        ".results-section",
      ) as HTMLElement
      list.scrollTop = 300
      const scrolled = list.scrollTop
      expect(scrolled).toBeGreaterThan(0)
      // A result's click takes the page down before the click bubbles up, as
      // the router does; a screen reader's activation is a click alone.
      const result = list.querySelectorAll(".result-item")[12] as HTMLElement
      result.addEventListener("click", () => fixture.destroy())
      result.click()

      navigationTrigger = "popstate"
      queryParamMapSubject.next(convertToParamMap({ q: "bom pastor" }))
      const back = TestBed.createComponent(SearchComponent, {
        inferTagName: true,
      })
      // As in the app, the router is done navigating by ngOnInit.
      navigationTrigger = null
      back.detectChanges()
      await back.whenStable()

      expect(apiService.search).toHaveBeenCalledTimes(1)
      expect(back.componentInstance.fieldValue).toBe("bom pastor")
      expect(back.componentInstance.searchResults.length).toBe(40)
      expect(back.componentInstance.statusMessage).toBe("40 resultados")
      const restored = back.nativeElement.querySelector(
        ".results-section",
      ) as HTMLElement
      // Set once the list is drawn, as the app's next render does.
      TestBed.inject(ApplicationRef).tick()
      expect(restored.scrollTop).toBe(scrolled)
      document.documentElement.style.removeProperty("--app-inset-bottom")
    })

    // Only Back restores: a share or a link to the same query searches anew.
    it("searches again for a shared query of the term it kept", async () => {
      fixture.detectChanges()
      await component.onSearchSubmit("bom pastor")
      fixture.destroy()

      navigationTrigger = "imperative"
      queryParamMapSubject.next(convertToParamMap({ q: "bom pastor" }))
      const shared = TestBed.createComponent(SearchComponent, {
        inferTagName: true,
      })
      shared.detectChanges()
      await booksSettled()
      await shared.whenStable()

      expect(apiService.search).toHaveBeenCalledTimes(2)
    })

    // A search answering after the page had gone wrote its query into the
    // URL of the page that replaced it.
    it("leaves the next page's URL alone when a search answers late", async () => {
      const answer = new Subject<VersePage>()
      apiService.search.mockReturnValue(answer)
      fixture.detectChanges()
      const searching = component.onSearchSubmit("bom pastor")
      fixture.destroy()

      answer.next(page(3))
      answer.complete()
      await searching

      expect(location.replaceState).not.toHaveBeenCalled()
    })

    // Leaving without a click (Android's back button, iOS's native Back) kept
    // the place noted in the previous results for the new ones.
    it("keeps no place from a previous search", async () => {
      document.documentElement.style.setProperty("--app-inset-bottom", "0px")
      fixture.detectChanges()
      await component.onSearchSubmit("bom pastor")
      fixture.detectChanges()
      const list = fixture.nativeElement.querySelector(
        ".results-section",
      ) as HTMLElement
      list.scrollTop = 300
      ;(fixture.nativeElement as HTMLElement).click()

      await component.onSearchSubmit("luz")
      fixture.destroy()

      expect(TestBed.inject(SearchMemoryService).last).toEqual(
        expect.objectContaining({ term: "luz", scrollTop: 0 }),
      )
      document.documentElement.style.removeProperty("--app-inset-bottom")
    })

    it("searches again for a query it didn't keep", async () => {
      fixture.detectChanges()
      await component.onSearchSubmit("bom pastor")
      fixture.destroy()

      queryParamMapSubject.next(convertToParamMap({ q: "luz" }))
      const other = TestBed.createComponent(SearchComponent, {
        inferTagName: true,
      })
      other.detectChanges()
      await booksSettled()
      await other.whenStable()

      expect(apiService.search).toHaveBeenCalledWith("luz", 1)
    })
  })

  it("should release the loading lock when a failed reference supersedes a text search", async () => {
    vi.useFakeTimers()
    // The text search goes stale the moment the reference is submitted, so its
    // own `finally` no longer clears `isLoading`; the reference path has to.
    const pendingSearch$ = new Subject<VersePage>()
    apiService.search.mockReturnValue(pendingSearch$.asObservable())
    referenceService.extract.mockReturnValue([])
    void component.onSearchSubmit("light")
    await vi.advanceTimersByTimeAsync(0)
    expect(component.isLoading).toBe(true)

    referenceService.extract.mockReturnValue([
      { match: "John 99:1", index: 0, book: "John", chapter: 99 },
    ])
    bookService.findBook.mockReturnValue({
      id: "jhn",
      abrv: "Jo",
      shortName: "Joao",
      name: "Evangelho segundo Joao",
      chapterCount: 21,
    })
    apiService.getVerse.mockReturnValue(throwError(() => ({ status: 404 })))
    vi.spyOn(console, "error").mockReturnValue(undefined)
    void component.onSearchSubmit("John 99:1")
    await vi.advanceTimersByTimeAsync(0)

    pendingSearch$.next({
      verses: [],
      total: 0,
      currentPage: 1,
      totalPages: 0,
    })
    pendingSearch$.complete()
    await vi.advanceTimersByTimeAsync(0)

    expect(component.isLoading).toBe(false)
    // Paging and highlighting belong to the search whose results show: none
    // had finished, so not "light" (it never answered) nor the reference.
    expect(component.searchTerm).toBe("")
  })

  describe("when a reference supersedes a word search under way", () => {
    const john = {
      id: "jhn",
      abrv: "Jo",
      shortName: "Joao",
      name: "Evangelho segundo Joao",
      chapterCount: 21,
    } as Book
    const lightPage = {
      verses: [
        {
          bookId: "gen",
          chapterNumber: 1,
          number: 3,
          verseLabel: "3",
          text: [{ type: "text", text: "Faça-se a luz" }],
        },
      ],
      total: 1,
      currentPage: 1,
      totalPages: 1,
    } as VersePage
    let pendingSearch$: Subject<VersePage>

    beforeEach(() => {
      vi.spyOn(console, "error").mockReturnValue(undefined)
      pendingSearch$ = new Subject<VersePage>()
      referenceService.extract.mockImplementation((text: string) =>
        text.startsWith("Jo ")
          ? [{ match: text, index: 0, book: "Jo", chapter: 99 }]
          : [],
      )
      bookService.findBook.mockImplementation((name: string) =>
        name === "Jo" ? john : (undefined as unknown as Book),
      )
      apiService.getVerse.mockReturnValue(throwError(() => ({ status: 404 })))
    })

    it("stops saying it is searching after a failed reference", async () => {
      vi.useFakeTimers()
      apiService.search.mockReturnValue(of(lightPage))
      void component.onSearchSubmit("luz")
      await vi.advanceTimersByTimeAsync(0)
      apiService.search.mockReturnValue(pendingSearch$.asObservable())
      void component.onSearchSubmit("amor")
      await vi.advanceTimersByTimeAsync(0)
      expect(component.resultsHeading).toBe("A procurar…")

      void component.onSearchSubmit("Jo 99,1")
      await vi.advanceTimersByTimeAsync(0)
      pendingSearch$.next({
        verses: [],
        total: 0,
        currentPage: 1,
        totalPages: 0,
      })
      pendingSearch$.complete()
      await vi.advanceTimersByTimeAsync(0)

      // Back to the results on screen, which are still those for "luz".
      expect(component.searching).toBe(false)
      expect(component.resultsHeading).toBe("1 resultado")
      expect(component.statusMessage).toBe(
        "Este capítulo ou versículo não existe.",
      )
      expect(component.searchTerm).toBe("luz")
    })

    it("doesn't claim no results for a search that never answered", async () => {
      vi.useFakeTimers()
      apiService.search.mockReturnValue(pendingSearch$.asObservable())
      void component.onSearchSubmit("amor")
      await vi.advanceTimersByTimeAsync(0)

      void component.onSearchSubmit("Jo 99,1")
      await vi.advanceTimersByTimeAsync(0)
      fixture.detectChanges()

      const text = fixture.nativeElement.textContent as string
      expect(text).not.toContain("Nenhum resultado")
      expect(text).not.toContain("A procurar")
      expect(component.statusMessage).toBe(
        "Este capítulo ou versículo não existe.",
      )
    })

    it("ignores the stored Bible's answer to a superseded search", async () => {
      vi.useFakeTimers()
      network.isOffline = true
      let answer: (verses: Verse[]) => void = () => {}
      offlineSearch.search.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve
        }),
      )
      void component.onSearchSubmit("amor")
      await vi.advanceTimersByTimeAsync(0)

      void component.onSearchSubmit("Jo 99,1")
      await vi.advanceTimersByTimeAsync(0)
      answer(lightPage.verses)
      await vi.advanceTimersByTimeAsync(0)

      expect(component.searchResults).toEqual([])
      expect(component.storedMatches).toBeNull()
    })
  })

  it("should release the loading lock when the reference navigation is refused", async () => {
    vi.useFakeTimers()
    // router.navigate resolves false on a cancelled navigation: no throw, and
    // the superseded text search no longer clears the flag itself.
    const pendingSearch$ = new Subject<VersePage>()
    apiService.search.mockReturnValue(pendingSearch$.asObservable())
    referenceService.extract.mockReturnValue([])
    void component.onSearchSubmit("light")
    await vi.advanceTimersByTimeAsync(0)

    bookService.findBook.mockReturnValue({
      id: "jhn",
      abrv: "Jo",
      shortName: "Joao",
      name: "Evangelho segundo Joao",
      chapterCount: 21,
    })
    apiService.getVerse.mockReturnValue(of({ text: [] } as unknown as Verse))
    router.navigate.mockResolvedValue(false)
    void component.onSearchSubmit("Jo")
    await vi.advanceTimersByTimeAsync(0)

    expect(component.isLoading).toBe(false)
  })

  it("should populate search results and announce the count", async () => {
    const scrollToTopSpy = vi
      .spyOn(component, "scrollToTop")
      .mockReturnValue(undefined)
    referenceService.extract.mockReturnValue([])
    apiService.search.mockReturnValue(
      of({
        verses: [
          {
            bookId: "gen",
            chapterNumber: 1,
            number: 1,
            verseLabel: "1",
            text: [{ type: "text", text: "First verse" }],
          },
        ],
        total: 1,
        currentPage: 1,
        totalPages: 1,
      } as VersePage),
    )

    await component.onSearchSubmit("beginning")

    expect(component.searchResults.length).toBe(1)
    expect(component.currentPage).toBe(1)
    // The heading has the count; a toast over the list only hid a result.
    expect(snackBar.open).not.toHaveBeenCalled()
    expect(component.resultsHeading).toBe("1 resultado")
    expect(component.statusMessage).toBe("1 resultado")
    expect(scrollToTopSpy).toHaveBeenCalled()
  })

  it("should announce when no search results are found", async () => {
    const scrollToTopSpy = vi
      .spyOn(component, "scrollToTop")
      .mockReturnValue(undefined)
    referenceService.extract.mockReturnValue([])
    apiService.search.mockReturnValue(
      of({ verses: [], total: 0, currentPage: 1, totalPages: 0 } as VersePage),
    )

    await component.onSearchSubmit("missing")

    expect(component.searchResults).toEqual([])
    expect(snackBar.open).not.toHaveBeenCalled()
    expect(component.statusMessage).toBe("Nenhum resultado para «missing»")
    expect(scrollToTopSpy).toHaveBeenCalled()
  })

  // The search returns the 100 verses nearest in meaning: a cap, not a count.
  it("says when the results are the best matches, not all", async () => {
    referenceService.extract.mockReturnValue([])
    apiService.search.mockReturnValue(
      of({
        verses: [],
        total: 100,
        currentPage: 1,
        totalPages: 2,
      } as VersePage),
    )
    await component.onSearchSubmit("luz")
    expect(component.resultsHeading).toBe(
      "Os 100 versículos que melhor correspondem",
    )

    apiService.search.mockReturnValue(
      of({ verses: [], total: 23, currentPage: 1, totalPages: 1 } as VersePage),
    )
    await component.onSearchSubmit("Betel")
    expect(component.resultsHeading).toBe("23 resultados")
  })

  describe("without a connection", () => {
    const stored = (bookId: string, number: number, text: string) =>
      ({
        bookId,
        chapterNumber: 1,
        number,
        text: [{ type: "text", text }],
      }) as Verse

    beforeEach(() => {
      referenceService.extract.mockReturnValue([])
      network.isOffline = true
      network.isOffline$.next(true)
    })

    it("searches the words in the Bible stored on the device", async () => {
      offlineSearch.search.mockResolvedValue([
        stored("gen", 3, "Deus disse: «Faça-se a luz.»"),
        stored("jhn", 5, "A Luz brilhou nas trevas,"),
      ])
      await component.onSearchSubmit("luz")
      fixture.detectChanges()

      expect(apiService.search).not.toHaveBeenCalled()
      expect(offlineSearch.search).toHaveBeenCalledWith("luz")
      expect(component.resultsHeading).toBe("2 versículos com estas palavras")
      expect(fixture.nativeElement.textContent).toContain(
        "Sem ligação: procura as palavras no texto guardado.",
      )
      expect(component.searchResults[1].highlightedSegments).toEqual([
        { text: "A ", highlight: false },
        { text: "Luz", highlight: true },
        { text: " brilhou nas trevas,", highlight: false },
      ])
    })

    it("shows them a page at a time", async () => {
      offlineSearch.search.mockResolvedValue(
        Array.from({ length: 120 }, (_, index) =>
          stored("psa", index + 1, "Senhor"),
        ),
      )
      await component.onSearchSubmit("Senhor")
      expect(component.searchResults.length).toBe(50)
      expect(component.resultsHeading).toBe("120 versículos com estas palavras")

      // Scrolling to the end of the list shows the next page.
      fixture.detectChanges()
      expect(observerCallback).not.toBeNull()
      observerCallback?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      )
      expect(component.searchResults.length).toBe(100)
    })

    // The native search field (NativeChromeService) marks nothing for
    // checking: only the page's own detectChanges() renders the results. The
    // end of the list went unwatched, and the list stopped at its first page.
    it("watches the end of the list from the first page, without a check from above", async () => {
      offlineSearch.search.mockResolvedValue(
        Array.from({ length: 120 }, (_, index) =>
          stored("psa", index + 1, "Senhor"),
        ),
      )
      fixture.detectChanges()
      await component.onSearchSubmit("Senhor")

      const end = () =>
        (fixture.nativeElement as HTMLElement).querySelector(".sentinel")
      expect(end()).not.toBeNull()
      expect(observed).toBe(end())

      const scrollToEnd = () =>
        observerCallback?.(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        )
      scrollToEnd()
      expect(component.searchResults.length).toBe(100)
      expect(observed).toBe(end())

      // The last page: nothing left to watch for.
      scrollToEnd()
      expect(component.searchResults.length).toBe(120)
      expect(end()).toBeNull()
      expect(observed).toBeNull()
    })

    // iOS 27 lays the list out at fractions of a pixel: the one-pixel end,
    // inside the list's clipped corners, showed only 58 to 83% at some
    // lengths. Waiting for all of it (threshold 1) stopped the list at 100.
    it("shows the next page once any of the end of the list is in view", async () => {
      offlineSearch.search.mockResolvedValue(
        Array.from({ length: 120 }, (_, index) =>
          stored("psa", index + 1, "Senhor"),
        ),
      )
      fixture.detectChanges()
      await component.onSearchSubmit("Senhor")

      expect(observed).not.toBeNull()
      expect(observerOptions?.threshold ?? 0).toBe(0)
    })

    it("says so when no Bible is stored yet", async () => {
      offlineSearch.search.mockResolvedValue(null)
      await component.onSearchSubmit("luz")
      fixture.detectChanges()

      expect(component.nothingStored).toBe(true)
      // A browser tab: only the installed app stores the Bible.
      expect(fixture.nativeElement.textContent).toContain(
        "A app instalada guarda-a para ler sem ligação.",
      )
    })

    // A tab promised a download it never makes.
    it("tells the installed app to open once online", () => {
      vi.spyOn(window, "matchMedia").mockReturnValue({
        matches: true,
      } as MediaQueryList)
      const installed = TestBed.createComponent(SearchComponent)
      expect(installed.componentInstance.nothingStoredMessage).toContain(
        "Abra a app uma vez com ligação",
      )
      installed.destroy()
    })

    it("tells what search can still do before searching", () => {
      vi.spyOn(
        TestBed.inject(OfflineDataService),
        "isBibleDownloaded",
      ).mockReturnValue(true)
      fixture.detectChanges()
      expect(fixture.nativeElement.textContent).toContain(
        "Sem ligação: pode abrir referências",
      )
    })

    // A browser tab stores no book: only chapters read there open.
    it("promises no more than chapters read, with no Bible stored", async () => {
      fixture.detectChanges()
      expect(fixture.nativeElement.textContent).toContain(
        "alguns capítulos que já leu podem ainda abrir",
      )
      expect(fixture.nativeElement.textContent).not.toContain(
        "procurar palavras",
      )

      offlineSearch.search.mockResolvedValue(null)
      await component.onSearchSubmit("luz")
      fixture.detectChanges()
      expect(fixture.nativeElement.textContent).toContain(
        "A app instalada guarda-a",
      )
      expect(fixture.nativeElement.textContent).not.toContain("Abra a app uma")
    })

    // «40 versículos com estas palavras» and «Sem ligação: …» stayed under
    // «Abrir João 14,1-6».
    describe("and a reference is typed over the results", () => {
      const john = {
        id: "jhn",
        abrv: "Jo",
        shortName: "João",
        name: "Evangelho segundo São João",
        chapterCount: 21,
      } as Book
      const el = <T extends HTMLElement>(selector: string) =>
        (fixture.nativeElement as HTMLElement).querySelector(selector) as T
      const shown = (selector: string) =>
        getComputedStyle(el(selector)).visibility === "visible"

      beforeEach(() => {
        bookService.findBook.mockImplementation((name: string) =>
          name === "Jo" ? john : (undefined as unknown as Book),
        )
        referenceService.extract.mockImplementation((text: string) =>
          text === "Jo 14"
            ? [{ match: text, index: 0, book: "Jo", chapter: 14 }]
            : [],
        )
      })

      it("hides them, and shows them as they were for their words", async () => {
        document.documentElement.style.setProperty("--app-inset-bottom", "0px")
        offlineSearch.search.mockResolvedValue(
          Array.from({ length: 40 }, (_, i) =>
            stored("psa", i + 1, "O perdão."),
          ),
        )
        fixture.detectChanges()
        await component.onSearchSubmit("perdao")
        fixture.detectChanges()
        el(".results-section").scrollTop = 300
        const scrolled = el(".results-section").scrollTop
        expect(scrolled).toBeGreaterThan(0)

        component.onTyping("Jo 14")

        expect(el(".passage-suggestion").textContent).toContain("Abrir")
        expect(shown(".results-count")).toBe(false)
        expect(shown(".results-hint")).toBe(false)
        expect(shown(".result-card")).toBe(false)
        expect(el('[role="status"]').textContent?.trim()).toBe("")

        component.onTyping("perdao")

        expect(shown(".results-count")).toBe(true)
        expect(el(".results-section").scrollTop).toBe(scrolled)
        expect(el('[role="status"]').textContent).toContain("40 versículos")
        expect(offlineSearch.search).toHaveBeenCalledTimes(1)
        document.documentElement.style.removeProperty("--app-inset-bottom")
      })

      it("keeps them hidden while the reference is opened", async () => {
        offlineSearch.search.mockResolvedValue([stored("gen", 3, "perdão")])
        apiService.getVerse.mockReturnValue(new Subject<Verse>())
        fixture.detectChanges()
        await component.onSearchSubmit("perdao")
        component.onTyping("Jo 14")

        void component.onSearchSubmit("Jo 14")
        fixture.detectChanges()

        expect(shown(".result-card")).toBe(false)
        expect(el('[role="status"]').textContent?.trim()).toBe("")
      })

      it("searches again for their words, not for the reference, once the connection is back", async () => {
        offlineSearch.search.mockResolvedValue([stored("gen", 3, "perdão")])
        apiService.search.mockReturnValue(
          of({ verses: [], total: 0, currentPage: 1, totalPages: 0 }),
        )
        fixture.detectChanges()
        await component.onSearchSubmit("perdao")
        component.onTyping("Jo 14")

        network.isOffline = false
        network.isOffline$.next(false)
        expect(apiService.search).not.toHaveBeenCalled()

        component.onTyping("perdao")
        expect(apiService.search).toHaveBeenCalledWith("perdao", 1)
      })
    })

    describe("when the connection returns", () => {
      const offlineNote = "Sem ligação: procura as palavras no texto guardado."
      const failedNote = "A pesquisa pelo sentido não respondeu"
      const found = {
        verses: [stored("psa", 23, "O Senhor é meu pastor.")],
        total: 1,
        currentPage: 1,
        totalPages: 1,
      } as VersePage
      let answer: Subject<VersePage>
      const text = () => fixture.nativeElement.textContent as string
      const reconnect = () => {
        network.isOffline = false
        network.isOffline$.next(false)
      }
      const search = async (matches: Verse[] | null) => {
        offlineSearch.search.mockResolvedValue(matches)
        fixture.detectChanges()
        await component.onSearchSubmit("luz")
        fixture.detectChanges()
      }
      const matches = () => [stored("gen", 3, "Faça-se a luz.")]

      beforeEach(() => {
        answer = new Subject<VersePage>()
        apiService.search.mockReturnValue(answer)
        vi.spyOn(console, "error").mockReturnValue(undefined)
      })

      it("searches again, the stored results staying until it answers", async () => {
        await search(matches())
        const field = document.createElement("input")
        document.body.appendChild(field)
        field.focus()

        reconnect()
        reconnect()

        expect(apiService.search).toHaveBeenCalledTimes(1)
        expect(apiService.search).toHaveBeenCalledWith("luz", 1)
        expect(text()).toContain("Faça-se a luz.")
        expect(text()).toContain(offlineNote)

        answer.next(found)
        answer.complete()
        await fixture.whenStable()

        expect(text()).toContain("O Senhor é meu pastor.")
        expect(text()).not.toContain("Faça-se")
        expect(component.statusMessage).toBe("1 resultado")
        expect(analyticsService.track).toHaveBeenCalledTimes(1)
        expect(router.navigate).not.toHaveBeenCalled()
        expect(document.activeElement).toBe(field)
        field.remove()
      })

      // It blamed the server, which was never asked.
      it("still says there was no connection until the server answers", async () => {
        await search(matches())
        reconnect()
        fixture.detectChanges()

        expect(text()).toContain(offlineNote)
        expect(text()).not.toContain(failedNote)
      })

      it("keeps the stored results, and says why, if the server fails", async () => {
        await search(matches())
        reconnect()
        answer.error({ status: 500 })
        await fixture.whenStable()

        expect(text()).toContain("Faça-se a luz.")
        expect(text()).toContain(failedNote)
      })

      it("says the search failed if nothing is stored and the server fails", async () => {
        await search(null)
        reconnect()
        answer.error({ status: 500 })
        await fixture.whenStable()

        expect(component.searchFailed).toBe(true)
        expect(text()).toContain(component.searchFailedMessage)
        expect(text()).not.toContain(component.nothingStoredMessage)
      })

      it("searches again what was cut off by going offline, with nothing stored", async () => {
        reconnect()
        const cut = new Subject<VersePage>()
        apiService.search.mockReturnValueOnce(cut)
        offlineSearch.search.mockResolvedValue(null)
        fixture.detectChanges()
        const submitted = component.onSearchSubmit("luz")
        network.isOffline = true
        network.isOffline$.next(true)
        cut.error({ status: 0 })
        await submitted
        fixture.detectChanges()
        expect(text()).toContain(component.nothingStoredMessage)

        reconnect()
        answer.next(found)
        answer.complete()
        await fixture.whenStable()

        expect(text()).toContain("O Senhor é meu pastor.")
      })

      it("searches again once the field is back at the words searched", async () => {
        await search(matches())
        component.onTyping("luz a")
        reconnect()
        expect(apiService.search).not.toHaveBeenCalled()

        component.onTyping("luz")

        expect(apiService.search).toHaveBeenCalledTimes(1)
      })

      it("searches what nothing was stored to search", async () => {
        await search(null)
        reconnect()
        expect(text()).toContain(component.nothingStoredMessage)

        answer.next(found)
        answer.complete()
        await fixture.whenStable()

        expect(text()).toContain("O Senhor é meu pastor.")
      })

      it("leaves a list that was scrolled", async () => {
        document.documentElement.style.setProperty("--app-inset-bottom", "0px")
        await search(
          Array.from({ length: 40 }, (_, i) => stored("psa", i + 1, "luz")),
        )
        const list = fixture.nativeElement.querySelector(
          ".results-section",
        ) as HTMLElement
        list.scrollTop = 300
        expect(list.scrollTop).toBeGreaterThan(0)

        reconnect()
        fixture.detectChanges()

        expect(apiService.search).not.toHaveBeenCalled()
        expect(text()).toContain(offlineNote)
        document.documentElement.style.removeProperty("--app-inset-bottom")
      })

      // Under offers taller than it the page scrolls, not only the list.
      it("leaves a page that was scrolled, and finds it there on the way back", async () => {
        await search(matches())
        const page = (host: HTMLElement) =>
          host.querySelector(".search-container") as HTMLElement
        const tall = (host: HTMLElement) => {
          page(host).style.cssText = "height: 100px; overflow-y: auto"
          const filler = document.createElement("div")
          filler.style.cssText = "flex: none; height: 400px"
          page(host).prepend(filler)
        }
        tall(fixture.nativeElement)
        page(fixture.nativeElement).scrollTop = 120

        reconnect()
        expect(apiService.search).not.toHaveBeenCalled()

        ;(
          fixture.nativeElement.querySelector(".result-item") as HTMLElement
        ).click()
        fixture.destroy()
        expect(TestBed.inject(SearchMemoryService).last?.pageScrollTop).toBe(
          120,
        )

        navigationTrigger = "popstate"
        queryParamMapSubject.next(convertToParamMap({ q: "luz" }))
        const back = TestBed.createComponent(SearchComponent, {
          inferTagName: true,
        })
        navigationTrigger = null
        tall(back.nativeElement)
        back.detectChanges()
        await back.whenStable()
        TestBed.inject(ApplicationRef).tick()

        expect(page(back.nativeElement).scrollTop).toBe(120)
        expect(apiService.search).not.toHaveBeenCalled()
      })

      it.each(["Jo 1", "lu", ""])(
        "leaves the page once the field says «%s»",
        async (typed) => {
          await search(matches())
          component.onTyping(typed)

          reconnect()

          expect(apiService.search).not.toHaveBeenCalled()
        },
      )

      it("drops an answer for a field edited meanwhile", async () => {
        await search(matches())
        reconnect()
        component.onTyping("Jo 1")

        answer.next(found)
        await fixture.whenStable()

        expect(component.searchResults[0].bookId).toBe("gen")
      })

      it("searches again once the stored Bible has answered, back online meanwhile", async () => {
        let give: (matches: Verse[]) => void = () => {}
        offlineSearch.search.mockReturnValue(
          new Promise<Verse[]>((resolve) => {
            give = resolve
          }),
        )
        fixture.detectChanges()
        const submitted = component.onSearchSubmit("luz")
        reconnect()
        expect(apiService.search).not.toHaveBeenCalled()

        give(matches())
        await submitted

        expect(apiService.search).toHaveBeenCalledTimes(1)
        answer.next(found)
        answer.complete()
        await fixture.whenStable()
        expect(text()).toContain("O Senhor é meu pastor.")
      })

      describe("with a result read meanwhile", () => {
        const comeBack = async (q = "luz") => {
          fixture.destroy()
          reconnect()
          navigationTrigger = "popstate"
          queryParamMapSubject.next(convertToParamMap({ q }))
          const back = TestBed.createComponent(SearchComponent, {
            inferTagName: true,
          })
          navigationTrigger = null
          back.detectChanges()
          await back.whenStable()
          TestBed.inject(ApplicationRef).tick()
          return back
        }

        it("searches again on the way back", async () => {
          await search(matches())
          const back = await comeBack()

          expect(apiService.search).toHaveBeenCalledTimes(1)
          expect(back.nativeElement.textContent).toContain("Faça-se a luz.")
          answer.next(found)
          answer.complete()
          await back.whenStable()
          expect(back.nativeElement.textContent).toContain(
            "O Senhor é meu pastor.",
          )
        })

        it("searches again words submitted with a space after them", async () => {
          offlineSearch.search.mockResolvedValue(matches())
          fixture.detectChanges()
          await component.onSearchSubmit("luz ")
          await comeBack(
            TestBed.inject(SearchMemoryService).last?.term ?? "luz ",
          )

          expect(apiService.search).toHaveBeenCalledTimes(1)
        })

        it("leaves the list where it was scrolled to", async () => {
          document.documentElement.style.setProperty(
            "--app-inset-bottom",
            "0px",
          )
          await search(
            Array.from({ length: 40 }, (_, i) => stored("psa", i + 1, "luz")),
          )
          const list = fixture.nativeElement.querySelector(
            ".results-section",
          ) as HTMLElement
          list.scrollTop = 300
          const result = list.querySelector(".result-item") as HTMLElement
          result.click()
          await comeBack()

          expect(apiService.search).not.toHaveBeenCalled()
          document.documentElement.style.removeProperty("--app-inset-bottom")
        })
      })

      describe("with a passage being opened", () => {
        let verse: Subject<Verse>
        beforeEach(async () => {
          await search(null)
          verse = new Subject<Verse>()
          apiService.getVerse.mockReturnValue(verse)
          referenceService.extract.mockReturnValue([
            { match: "luz", index: 0, book: "Jo", chapter: 3 },
          ])
          bookService.findBook.mockReturnValue({
            id: "jhn",
            chapterCount: 21,
          } as Book)
        })

        it("opens it, rather than search over it", async () => {
          router.navigate.mockResolvedValue(true)
          const submitted = component.onSearchSubmit("luz")
          reconnect()
          expect(apiService.search).not.toHaveBeenCalled()

          verse.next({ number: 1 } as Verse)
          verse.complete()
          await submitted

          expect(router.navigate).toHaveBeenCalledWith(["/", "jhn", 3], {})
          expect(apiService.search).not.toHaveBeenCalled()
        })

        it("searches again if it can't be opened", async () => {
          const submitted = component.onSearchSubmit("luz")
          reconnect()
          verse.error({ status: 500 })
          await submitted

          expect(apiService.search).toHaveBeenCalledTimes(1)
        })
      })

      it("leaves what a failing server left to the stored Bible", async () => {
        network.isOffline = false
        network.isOffline$.next(false)
        apiService.search.mockReturnValue(throwError(() => ({ status: 500 })))
        await search(matches())
        expect(text()).toContain(failedNote)

        network.isOffline = true
        network.isOffline$.next(true)
        reconnect()
        fixture.detectChanges()

        expect(apiService.search).toHaveBeenCalledTimes(1)
        expect(text()).toContain(failedNote)
      })
    })

    it("says when a passage isn't stored yet", async () => {
      referenceService.extract.mockReturnValue([
        { match: "Jo 3,16", index: 0, book: "Jo", chapter: 3 },
      ])
      bookService.findBook.mockReturnValue({ id: "jhn" } as Book)
      apiService.getVerse.mockReturnValue(
        throwError(() => new Error("Offline - verse not cached")),
      )
      vi.spyOn(console, "error").mockReturnValue(undefined)
      await component.onSearchSubmit("Jo 3,16")

      expect(snackBar.open).toHaveBeenCalledWith(
        "Sem ligação, e este capítulo ainda não está guardado neste dispositivo.",
        "OK",
        { duration: 3000 },
      )
    })
  })

  describe("the placeholder rows while searching", () => {
    const skeleton = () =>
      fixture.nativeElement.querySelector(".skeleton") as HTMLElement | null
    const status = () =>
      (
        fixture.nativeElement.querySelector("[role=status]") as HTMLElement
      ).textContent?.trim()

    it("show where the results will be, not an hourglass", async () => {
      const pending$ = new Subject<VersePage>()
      referenceService.extract.mockReturnValue([])
      apiService.search.mockReturnValue(pending$.asObservable())
      void component.onSearchSubmit("luz")
      await Promise.resolve()
      fixture.detectChanges()

      const rows = skeleton()?.querySelectorAll(".result-item .result-card")
      expect(rows?.length).toBe(5)
      expect(skeleton()?.getAttribute("aria-hidden")).toBe("true")
      expect(fixture.nativeElement.textContent).not.toContain("hourglass_empty")
      expect(fixture.nativeElement.querySelector(".empty-state")).toBeNull()
      // Told once, by the status line, not by the rows.
      expect(status()).toBe("A procurar…")
      expect(
        fixture.nativeElement.textContent.match(/A procurar…/g),
      ).toHaveLength(1)
    })

    it("are announced during the typing pause too", () => {
      vi.useFakeTimers()
      referenceService.extract.mockReturnValue([])
      component.onTyping("pastor")
      fixture.detectChanges()

      expect(skeleton()).not.toBeNull()
      expect(status()).toBe("A procurar…")
    })

    it("give way to the results", async () => {
      const pending$ = new Subject<VersePage>()
      referenceService.extract.mockReturnValue([])
      apiService.search.mockReturnValue(pending$.asObservable())
      void component.onSearchSubmit("luz")
      await Promise.resolve()
      fixture.detectChanges()
      expect(skeleton()).not.toBeNull()

      pending$.next({
        verses: [
          {
            bookId: "gen",
            chapterNumber: 1,
            number: 3,
            verseLabel: "3",
            text: [{ type: "text", text: "Faça-se a luz" }],
          },
        ],
        total: 1,
        currentPage: 1,
        totalPages: 1,
      } as VersePage)
      pending$.complete()
      await vi.waitFor(() => expect(component.isLoading).toBe(false))
      fixture.detectChanges()

      expect(skeleton()).toBeNull()
      expect(
        fixture.nativeElement.querySelectorAll(".result-card").length,
      ).toBe(1)
      expect(status()).toBe("1 resultado")
    })

    it("are not shown on the empty page, after a failure or with no results", async () => {
      fixture.detectChanges()
      expect(skeleton()).toBeNull()

      referenceService.extract.mockReturnValue([])
      apiService.search.mockReturnValue(
        of({
          verses: [],
          total: 0,
          currentPage: 1,
          totalPages: 0,
        } as VersePage),
      )
      await component.onSearchSubmit("missing")
      fixture.detectChanges()
      expect(skeleton()).toBeNull()
      expect(fixture.nativeElement.textContent).toContain("Nenhum resultado")

      vi.spyOn(console, "error").mockReturnValue(undefined)
      apiService.search.mockReturnValue(throwError(() => ({ status: 0 })))
      offlineSearch.search.mockResolvedValue(null)
      await component.onSearchSubmit("luz")
      fixture.detectChanges()
      expect(skeleton()).toBeNull()
      expect(component.searchFailed).toBe(true)
    })
  })

  // Before, this looked like "no results", with the status stuck on "A procurar…".
  it("says the search failed when the server fails and nothing is stored", async () => {
    referenceService.extract.mockReturnValue([])
    apiService.search.mockReturnValue(throwError(() => ({ status: 0 })))
    offlineSearch.search.mockResolvedValue(null)
    vi.spyOn(console, "error").mockReturnValue(undefined)
    await component.onSearchSubmit("luz")
    fixture.detectChanges()

    const text = fixture.nativeElement.textContent as string
    expect(component.searchFailed).toBe(true)
    expect(text).toContain("Não foi possível pesquisar")
    expect(text).not.toContain("Nenhum resultado")
    expect(component.statusMessage).toContain("Não foi possível pesquisar")
  })

  // The API refuses more than 200 characters (as a shared /search?q= may
  // bring): "Verifique a ligação" blamed a connection that was fine.
  it("says when the search is too long, not that the connection failed", async () => {
    referenceService.extract.mockReturnValue([])
    apiService.search.mockReturnValue(throwError(() => ({ status: 400 })))
    offlineSearch.search.mockResolvedValue(null)
    vi.spyOn(console, "error").mockReturnValue(undefined)
    await component.onSearchSubmit("luz ".repeat(70))
    fixture.detectChanges()

    const text = fixture.nativeElement.textContent as string
    expect(text).toContain("A pesquisa é demasiado longa.")
    expect(text).not.toContain("Verifique a ligação")
    expect(component.statusMessage).toContain("demasiado longa")
  })

  // The API limits how often one address may search; "Verifique a ligação"
  // blamed a connection that was fine.
  it("says when there were too many searches, not that the connection failed", async () => {
    referenceService.extract.mockReturnValue([])
    apiService.search.mockReturnValue(throwError(() => ({ status: 429 })))
    offlineSearch.search.mockResolvedValue(null)
    vi.spyOn(console, "error").mockReturnValue(undefined)
    await component.onSearchSubmit("luz")
    fixture.detectChanges()

    const text = fixture.nativeElement.textContent as string
    expect(text).toContain("muitas pesquisas seguidas")
    expect(text).not.toContain("Verifique a ligação")
    expect(component.statusMessage).toContain("muitas pesquisas seguidas")
  })

  // The search by meaning can fail (e.g. its index rebuilding): words still work.
  it("falls back to the stored Bible when the server can't search", async () => {
    referenceService.extract.mockReturnValue([])
    apiService.search.mockReturnValue(throwError(() => ({ status: 503 })))
    offlineSearch.search.mockResolvedValue([
      {
        bookId: "jhn",
        chapterNumber: 1,
        number: 5,
        text: [{ type: "text", text: "A Luz brilhou nas trevas," }],
      } as Verse,
    ])
    await component.onSearchSubmit("luz")
    fixture.detectChanges()

    expect(component.resultsHeading).toBe("1 versículo com estas palavras")
    expect(fixture.nativeElement.textContent).toContain(
      "A pesquisa pelo sentido não respondeu",
    )
    expect(snackBar.open).not.toHaveBeenCalled()
  })

  describe("the results as rendered", () => {
    const luke = {
      id: "luk",
      abrv: "Lc",
      shortName: "Lucas",
      name: "Lucas",
    } as Book
    const psalms = {
      id: "psa",
      abrv: "Sl",
      shortName: "Salmos",
      name: "Salmos",
    } as Book

    beforeEach(async () => {
      referenceService.extract.mockReturnValue([])
      bookService.findBook.mockImplementation(
        (id: string) => ({ luk: luke, psa: psalms })[id] as Book,
      )
      bookService.findBookById.mockImplementation(
        (id: string) => ({ luk: luke, psa: psalms })[id],
      )
      apiService.search.mockReturnValue(
        of({
          verses: [
            {
              bookId: "jdg",
              chapterNumber: 1,
              number: 26,
              text: [
                {
                  type: "text",
                  text: "pôs o nome de Luz, nome que ela conserva.",
                },
              ],
            },
            {
              bookId: "luk",
              chapterNumber: 2,
              number: 32,
              text: [{ type: "text", text: "Luz para se revelar às nações" }],
            },
            {
              bookId: "psa",
              chapterNumber: 136,
              number: 7,
              text: [{ type: "text", text: "Ele fez os grandes luzeiros" }],
            },
          ],
          total: 3,
          currentPage: 1,
          totalPages: 1,
        } as unknown as VersePage),
      )
      await component.onSearchSubmit("luz")
      fixture.detectChanges()
    })

    const all = (selector: string) =>
      Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll(selector),
      ).map((element) => element.textContent?.trim())
    const links = () =>
      Array.from(
        (
          fixture.nativeElement as HTMLElement
        ).querySelectorAll<HTMLAnchorElement>("a.result-card"),
      )
    const hrefs = () => links().map((link) => link.getAttribute("href"))

    // "nome de Luz , nome": the template put a space before the comma.
    it("keeps the punctuation after a match where the text has it", () => {
      expect(all(".verse-text")[0]).toBe(
        "pôs o nome de Luz, nome que ela conserva.",
      )
    })

    it("cites the passages as the text does", () => {
      expect(all(".verse-ref").slice(1)).toEqual([
        "Lucas 2,32",
        "Salmo 136 (135),7",
      ])
    })

    // A shared /search?q= link answered before the book list had loaded, and
    // findBook's fallback named every result "Sobre a Bíblia 2,32".
    it("names the books only once the book list has loaded", async () => {
      const books = new ReplaySubject<Book[]>(1)
      ;(
        bookService as {
          books$: Observable<Book[]>
        }
      ).books$ = books
      const about = { id: "about", shortName: "Sobre a Bíblia" } as Book
      bookService.findBook.mockReturnValue(about)
      fixture = TestBed.createComponent(SearchComponent, { inferTagName: true })
      component = fixture.componentInstance
      await component.onSearchSubmit("luz")
      fixture.detectChanges()

      expect(all(".verse-ref")).toEqual(["1,26", "2,32", "136,7"])
      // By the book's id until then, which the app still opens.
      expect(hrefs()[1]).toBe("/luk/2?verseStart=32")

      bookService.findBook.mockImplementation(
        (id: string) => ({ luk: luke, psa: psalms })[id] ?? about,
      )
      books.next([luke, psalms])
      fixture.detectChanges()

      expect(all(".verse-ref").slice(1)).toEqual([
        "Lucas 2,32",
        "Salmo 136 (135),7",
      ])
      expect(hrefs()[1]).toBe("/lc/2?verseStart=32")
    })

    // Results were <li routerLink>: Enter and a middle click did nothing, so
    // a keyboard or a screen reader could not open one.
    it("links each result to its passage", () => {
      // The reader's addresses (/lc/2, /sl/136), not the books' ids (/luk/2,
      // /psa/136): only the reader's pages exist on the server, for a new
      // tab. A book missing from the list keeps its id.
      expect(hrefs()).toEqual([
        "/jdg/1?verseStart=26",
        "/lc/2?verseStart=32",
        "/sl/136?verseStart=7",
      ])
      expect(component.passageHref("psa", 95)).toBe("/sl/95")
      expect(component.passageHref("luk", 0)).toBe("/lc/intro")

      links()[1].click()

      expect(router.navigate).toHaveBeenCalledWith(["/", "lc", "2"], {
        queryParams: { verseStart: 32 },
      })
    })

    it("links an Ester result by its printed verse, an addition's with its letter", () => {
      const verse = (
        number: number,
        numberLabel: string,
        supplement?: boolean,
      ) =>
        ({
          bookId: "est",
          chapterNumber: 1,
          number,
          numberLabel,
          ...(supplement ? { supplement } : {}),
        }) as Verse
      // The chapter's first verse is stored after seventeen of addition A's.
      expect(component.verseRef(verse(18, "1"))).toBe(1)
      expect(component.verseRef(verse(3, "3", true))).toBe("A3")
      // The label says what the link opens: "1,1", not "1,18".
      expect(component.resultReference(verse(18, "1"))).toMatch(/1,1$/)
      expect(component.resultReference(verse(3, "3", true))).toMatch(/1,3$/)
      expect(
        component.passageHref(
          "est",
          1,
          component.verseRef(verse(3, "3", true)),
        ),
      ).toContain("?verseStart=A3")
    })

    it("leaves a click with a modifier to the browser, for a new tab", () => {
      const link = (fixture.nativeElement as HTMLElement).querySelector(
        "a.result-card",
      ) as HTMLAnchorElement
      let leftToBrowser = false
      // After the result's own handler: note what it did, then keep the
      // test page where it is.
      link.addEventListener("click", (event) => {
        leftToBrowser = !event.defaultPrevented
        event.preventDefault()
      })

      link.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          metaKey: true,
        }),
      )

      expect(leftToBrowser).toBe(true)
      expect(router.navigate).not.toHaveBeenCalled()
    })

    describe("the matched words", () => {
      const root = document.documentElement
      let wasDark: boolean

      // ThemeService has already followed the machine's own scheme.
      beforeEach(() => {
        wasDark = root.classList.contains("dark-theme")
        root.classList.remove("dark-theme")
      })

      afterEach(() => {
        root.classList.toggle("dark-theme", wasDark)
        document.body.classList.remove("native-chrome")
      })

      const match = () =>
        getComputedStyle(
          (fixture.nativeElement as HTMLElement).querySelector(
            ".search-highlight",
          ) as HTMLElement,
        )

      // Antiquewhite on the cream card was 1.00:1.
      for (const dark of [false, true]) {
        it(`show on the page in the ${dark ? "dark" : "light"} theme, and read on them`, () => {
          root.classList.toggle("dark-theme", dark)
          const { color, backgroundColor } = match()
          const page = cssColor("var(--background-color)")

          expect(backgroundColor).toBe(
            dark ? "rgb(90, 68, 38)" : "rgb(236, 217, 189)",
          )
          expect(contrastRatio(color, backgroundColor)).toBeGreaterThanOrEqual(
            4.5,
          )
          expect(contrastRatio(backgroundColor, page)).toBeGreaterThan(1.25)
        })
      }

      it("are rows on a hairline on the website, cards no more", () => {
        const card = (fixture.nativeElement as HTMLElement).querySelector(
          "a.result-card",
        ) as HTMLElement
        card.style.transition = "none"
        const style = getComputedStyle(card)

        expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)")
        expect(style.borderTopWidth).toBe("0px")
        expect(style.borderBottomWidth).toBe("1px")
        expect(style.paddingLeft).toBe("0px")

        card.focus({ focusVisible: true } as FocusOptions)
        expect(getComputedStyle(card).backgroundColor).not.toBe(
          "rgba(0, 0, 0, 0)",
        )
      })

      it("stay bold on no fill in the iOS app's dark theme", () => {
        root.classList.add("dark-theme")
        document.body.classList.add("native-chrome")

        expect(match().backgroundColor).toBe("rgba(0, 0, 0, 0)")
        expect(match().fontWeight).toBe("700")
      })
    })
  })

  // Most psalms are one lower in the liturgy: "Sl 94" from a leaflet is this
  // edition's 95.
  describe("a psalm number", () => {
    const psalms = {
      id: "psa",
      abrv: "Sl",
      shortName: "Salmos",
      name: "Livro dos Salmos",
      chapterCount: 150,
      chapters: [
        { bookId: "psa", number: 94, title: "SENHOR, DEUS DA JUSTIÇA" },
        { bookId: "psa", number: 95, title: "EXORTAÇÃO AO LOUVOR DE DEUS" },
      ],
    } as unknown as Book
    const verse = (chapterNumber: number, line: string) =>
      ({
        bookId: "psa",
        chapterNumber,
        number: 1,
        text: [
          { type: "quote", text: "\u200b" },
          { type: "text", text: line },
        ],
      }) as Verse

    beforeEach(() => {
      bookService.findBook.mockReturnValue(psalms)
      bookService.findBookById.mockReturnValue(psalms)
      apiService.getVerse.mockImplementation((_book, chapter) =>
        of(
          chapter === 94
            ? verse(94, "Ó Senhor, Deus vingador,")
            : verse(95, "Vinde, exultemos de alegria no Senhor,"),
        ),
      )
    })

    it("offers both psalms it may mean, by how they begin", async () => {
      referenceService.extract.mockReturnValue([
        { match: "Sl 94", index: 0, book: "Sl", chapter: 94 },
      ])
      await component.onSearchSubmit("Sl 94")
      fixture.detectChanges()

      expect(router.navigate).not.toHaveBeenCalled()
      expect(component.psalmChoice).toEqual([
        expect.objectContaining({
          psalm: 94,
          label: "Salmo 94 (93)",
          note: "nesta Bíblia",
          firstLine: "Ó Senhor, Deus vingador,",
        }),
        expect.objectContaining({
          psalm: 95,
          label: "Salmo 95 (94)",
          note: "como na Missa",
          firstLine: "Vinde, exultemos de alegria no Senhor,",
        }),
      ])
      expect(fixture.nativeElement.textContent).toContain("Qual salmo procura?")
      // The reader's address, /sl/94, not the book's id, /psa/94.
      const hrefs = Array.from(
        (
          fixture.nativeElement as HTMLElement
        ).querySelectorAll<HTMLAnchorElement>("a.result-card"),
      ).map((link) => link.getAttribute("href"))
      expect(hrefs).toEqual(["/sl/94", "/sl/95"])
    })

    it("keeps the verses on both", async () => {
      referenceService.extract.mockReturnValue([
        {
          match: "Sl 94,6-7",
          index: 0,
          book: "Sl",
          chapter: 94,
          verses: [{ type: "range", start: 6, end: 7 }],
        },
      ])
      await component.onSearchSubmit("Sl 94,6-7")

      expect(component.psalmChoice?.map((option) => option.verseStart)).toEqual(
        [6, 6],
      )
      // Verse 7 too, as without the choice: it was dropped on both.
      fixture.detectChanges()
      const links = Array.from(
        (
          fixture.nativeElement as HTMLElement
        ).querySelectorAll<HTMLAnchorElement>("a.result-card"),
      )
      expect(links.map((link) => link.getAttribute("href"))).toEqual([
        "/sl/94?verseStart=6&verseEnd=7",
        "/sl/95?verseStart=6&verseEnd=7",
      ])
      links[1].click()
      expect(router.navigate).toHaveBeenCalledWith(["/", "sl", "95"], {
        queryParams: { verseStart: 6, verseEnd: 7 },
      })
    })

    // The liturgy's 113 is 115 here from verse 9 on: a list moves with it.
    describe("with a list of verses", () => {
      const submit = async (length: (chapter: number) => number) => {
        apiService.getChapter.mockImplementation((_book, chapter) =>
          of({
            bookId: "psa",
            number: chapter,
            verses: Array.from({ length: length(chapter) }, (_, i) => ({
              number: i + 1,
            })),
          } as Chapter),
        )
        referenceService.extract.mockReturnValue([
          {
            match: "Sl 113,9-10.12",
            index: 0,
            book: "Sl",
            chapter: 113,
            verses: [
              { type: "range", start: 9, end: 10 },
              { type: "single", verse: 12 },
            ],
          },
        ])
        await component.onSearchSubmit("Sl 113,9-10.12")
        fixture.detectChanges()
      }

      it("numbers them on each choice as that psalm has them", async () => {
        await submit(() => 19)

        expect(component.psalmChoice).toEqual([
          expect.objectContaining({ psalm: 113, verses: "9-10.12" }),
          expect.objectContaining({ psalm: 115, verses: "1-2.4" }),
        ])
        const link = (
          fixture.nativeElement as HTMLElement
        ).querySelectorAll<HTMLAnchorElement>("a.result-card")[1]
        expect(link.getAttribute("href")).toContain("verses=1-2.4")
        link.click()
        expect(router.navigate).toHaveBeenCalledWith(["/", "sl", "115"], {
          queryParams: expect.objectContaining({ verses: "1-2.4" }),
        })
      })

      it("renumbers them when only one psalm has the verses", async () => {
        router.navigate.mockResolvedValue(true)
        await submit((chapter) => (chapter === 113 ? 9 : 19))

        expect(component.psalmChoice).toBeNull()
        expect(router.navigate).toHaveBeenCalledWith(["/", "psa", 115], {
          queryParams: expect.objectContaining({ verses: "1-2.4" }),
        })
      })
    })

    it("opens directly when the leaflet gives both numbers", async () => {
      referenceService.extract.mockReturnValue([
        { match: "Sl 95,1-2", index: 0, book: "Sl", chapter: 95 },
      ])
      await component.onSearchSubmit("Sl 94 (95), 1-2")

      expect(referenceService.extract).toHaveBeenCalledWith("Sl 95,1-2")
      expect(component.psalmChoice).toBeNull()
      expect(router.navigate).toHaveBeenCalledWith(["/", "psa", 95], {})
    })

    // "Sl 23 (22) 1-6" was read as psalm 231.
    it("opens directly when the leaflet leaves out the comma before the verses", async () => {
      referenceService.extract.mockReturnValue([
        { match: "Sl 23,1-6", index: 0, book: "Sl", chapter: 23 },
      ])
      await component.onSearchSubmit("Sl 23 (22) 1-6")

      expect(referenceService.extract).toHaveBeenCalledWith("Sl 23,1-6")
    })

    // A leaflet's psalm sits mid-list: "Sl 72(71),1-2.7" was read as psalm
    // 72's verse 1 and then psalm 2.
    it("reads a psalm with both numbers in the middle of a list", () => {
      referenceService.extract.mockReturnValue([])
      component.onTyping("Is 60,1; Sl 72(71),1-2.7; Mt 2,1")

      expect(referenceService.asTyped).toHaveBeenCalledWith(
        "Is 60,1; Sl 72,1-2.7; Mt 2,1",
        expect.anything(),
      )
    })

    // «Jo 3,16; Sl 94 (95)» offered «Escolher o Salmo 94» second.
    it("keeps the pair in a later reference", async () => {
      const found: Record<string, BibleReference[]> = {
        "Sl 150; Sl 95": [
          { match: "Sl 150", index: 0, book: "Sl", chapter: 150 },
          { match: "Sl 95", index: 8, book: "Sl", chapter: 95 },
        ],
        "Sl 95": [{ match: "Sl 95", index: 0, book: "Sl", chapter: 95 }],
        "Sl 150": [{ match: "Sl 150", index: 0, book: "Sl", chapter: 150 }],
      }
      referenceService.extract.mockImplementation(
        (text: string) => found[text] ?? [],
      )
      component.onTyping("Sl 150; Sl 94 (95)")
      expect(component.passageSuggestions[1]?.label).not.toContain("Escolher")
      expect(component.passageSuggestions[1]?.query).toBe("Sl 94 (95)")

      component.openSuggestion(component.passageSuggestions[1])
      await vi.waitFor(() =>
        expect(router.navigate).toHaveBeenCalledWith(["/", "psa", 95], {}),
      )
      expect(component.psalmChoice).toBeNull()
    })

    // The liturgy's Psalm 115 is the second half of this edition's 116.
    it("opens the half of a psalm a pair names", async () => {
      referenceService.extract.mockReturnValue([
        { match: "Sl 116", index: 0, book: "Sl", chapter: 116 },
      ])
      await component.onSearchSubmit("Sl 115 (116B)")

      expect(router.navigate).toHaveBeenCalledWith(["/", "psa", 116], {
        queryParams: { verseStart: 10 },
      })
    })

    it("ends a word search still under way", async () => {
      vi.useFakeTimers()
      bookService.findBook.mockImplementation((name: string) =>
        name === "Sl" ? psalms : (undefined as unknown as Book),
      )
      referenceService.extract.mockReturnValue([])
      apiService.search.mockReturnValue(new Subject<VersePage>())
      void component.onSearchSubmit("amor")
      await vi.advanceTimersByTimeAsync(0)

      referenceService.extract.mockReturnValue([
        { match: "Sl 94", index: 0, book: "Sl", chapter: 94 },
      ])
      void component.onSearchSubmit("Sl 94")
      await vi.advanceTimersByTimeAsync(0)

      expect(component.psalmChoice?.length).toBe(2)
      expect(component.searching).toBe(false)
      expect(component.isLoading).toBe(false)
      expect(component.statusMessage).toBe("Qual salmo procura?")
    })

    // Only a submit cleared it, and a typed reference submits nothing.
    it("drops the question once the field says something else", async () => {
      vi.useFakeTimers()
      const matthew = {
        id: "mat",
        abrv: "Mt",
        shortName: "Mateus",
        name: "Evangelho segundo São Mateus",
        chapterCount: 28,
      } as Book
      const books: Record<string, Book> = { Sl: psalms, Mt: matthew }
      bookService.findBook.mockImplementation((name: string) => books[name])
      const found: Record<string, BibleReference> = {
        "Sl 94": { match: "Sl 94", index: 0, book: "Sl", chapter: 94 },
        "Mt 5": { match: "Mt 5", index: 0, book: "Mt", chapter: 5 },
      }
      referenceService.extract.mockImplementation((text: string) =>
        found[text.trim()] ? [found[text.trim()]] : [],
      )
      apiService.search.mockReturnValue(
        of({ verses: [], total: 0, currentPage: 1, totalPages: 0 }),
      )
      component.ngOnInit()
      const text = () => fixture.nativeElement.textContent as string
      const ask = async () => {
        await component.onSearchSubmit("Sl 94")
        expect(text()).toContain("Qual salmo procura?")
      }

      for (const next of ["Mt 5", ""]) {
        await ask()
        component.onTyping(next)

        expect(component.psalmChoice).toBeNull()
        expect(component.statusMessage).toBe("")
        expect(text()).not.toContain("Qual salmo procura?")
        expect(text()).not.toContain("Nenhum resultado")
        expect(component.hasSearched).toBe(false)
        expect(component.pendingSearch).toBe(false)
        expect(
          component.passageSuggestions.map((suggestion) => suggestion.label),
        ).toEqual(next ? ["Abrir Mateus 5"] : [])
      }
      expect(text()).toContain("Procure versículos")

      // The same text again, as the native field echoes it.
      await ask()
      component.onTyping("Sl 94 ")
      expect(component.psalmChoice?.length).toBe(2)
      expect(text()).toContain("Qual salmo procura?")

      component.onTyping("amor")
      expect(text()).not.toContain("Qual salmo procura?")
      await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS)
      expect(apiService.search).toHaveBeenCalledWith("amor", 1)
      expect(text()).toContain("Nenhum resultado para")
    })

    // A submit with no typing, as a shared query is: nothing of it stays.
    it("keeps nothing of the question when another search replaces it", async () => {
      referenceService.extract.mockReturnValue([
        { match: "Sl 94", index: 0, book: "Sl", chapter: 94 },
      ])
      await component.onSearchSubmit("Sl 94")
      referenceService.extract.mockReturnValue([
        { match: "Sl 151", index: 0, book: "Sl", chapter: 151 },
      ])

      await component.onSearchSubmit("Sl 151")
      component.onTyping("Sl 15")

      expect(component.statusMessage).not.toBe("Qual salmo procura?")
      expect(component.hasSearched).toBe(false)
    })

    // «Sl 118,145» offered «Salmo 118 (117)», of 29 verses, first.
    describe("with a verse only some of them have", () => {
      beforeEach(() => {
        apiService.getChapter.mockImplementation((_book, chapter) =>
          of({
            bookId: "psa",
            number: chapter,
            verses: Array.from(
              { length: chapter === 119 ? 176 : 29 },
              (_, i) => ({ number: i + 1 }) as Verse,
            ),
          }),
        )
      })

      const asks = (verseStart: number) =>
        referenceService.extract.mockReturnValue([
          {
            match: `Sl 118,${verseStart}`,
            index: 0,
            book: "Sl",
            chapter: 118,
            verses: [{ type: "single", verse: verseStart }],
          },
        ])

      it("opens the one that has it", async () => {
        asks(145)
        await component.onSearchSubmit("Sl 118,145")

        expect(component.psalmChoice).toBeNull()
        expect(router.navigate).toHaveBeenCalledWith(["/", "psa", 119], {
          queryParams: { verseStart: 145 },
        })
      })

      it("offers to open it while typed", async () => {
        asks(145)
        component.onTyping("Sl 118,145")

        await vi.waitFor(() =>
          expect(component.passageSuggestions[0].label).toBe(
            "Abrir Salmo 119 (118),145",
          ),
        )
      })

      it("says so when neither has it", async () => {
        asks(200)
        await component.onSearchSubmit("Sl 118,200")

        expect(component.psalmChoice).toBeNull()
        expect(component.noSuchPassage).toBe(true)
        expect(router.navigate).not.toHaveBeenCalled()
      })

      it("tells them apart by the last verse too", async () => {
        referenceService.extract.mockReturnValue([
          {
            match: "Sl 118,25-40",
            index: 0,
            book: "Sl",
            chapter: 118,
            verses: [{ type: "range", start: 25, end: 40 }],
          },
        ])
        await component.onSearchSubmit("Sl 118,25-40")

        expect(router.navigate).toHaveBeenCalledWith(["/", "psa", 119], {
          queryParams: { verseStart: 25, verseEnd: 40 },
        })
      })

      it("goes by the first verse when neither has the last", async () => {
        referenceService.extract.mockReturnValue([
          {
            match: "Sl 118,170-180",
            index: 0,
            book: "Sl",
            chapter: 118,
            verses: [{ type: "range", start: 170, end: 180 }],
          },
        ])
        await component.onSearchSubmit("Sl 118,170-180")

        expect(router.navigate).toHaveBeenCalledWith(
          ["/", "psa", 119],
          expect.anything(),
        )
      })

      it("doesn't settle on a psalm it couldn't read", async () => {
        apiService.getChapter.mockImplementation((_book, chapter) =>
          chapter === 118
            ? throwError(() => ({ status: 0 }))
            : of({
                bookId: "psa",
                number: 119,
                verses: [{ number: 176 } as Verse],
              }),
        )
        referenceService.extract.mockReturnValue([
          {
            match: "Sl 118,170-180",
            index: 0,
            book: "Sl",
            chapter: 118,
            verses: [{ type: "range", start: 170, end: 180 }],
          },
        ])
        await component.onSearchSubmit("Sl 118,170-180")

        expect(component.psalmChoice?.length).toBe(2)
      })

      it("still asks when both have it", async () => {
        asks(5)
        await component.onSearchSubmit("Sl 118,5")

        expect(component.psalmChoice?.length).toBe(2)
      })

      it("keeps an earlier search hidden when its offer goes", async () => {
        const psalms = bookService.findBook("Sl")
        bookService.findBook.mockImplementation((name: string) =>
          name === "Sl" ? psalms : (undefined as unknown as Book),
        )
        referenceService.extract.mockReturnValue([])
        await component.onSearchSubmit("pastor")
        asks(200)
        component.onTyping("Sl 118,200")
        await vi.waitFor(() =>
          expect(component.passageSuggestions).toHaveLength(0),
        )

        expect(component.referenceTyped).toBe(true)

        referenceService.extract.mockReturnValue([])
        component.onTyping("pastor")
        expect(component.referenceTyped).toBe(false)
      })

      it("takes the offer back when neither has it", async () => {
        asks(200)
        component.onTyping("Sl 118,200")
        expect(component.passageSuggestions).toHaveLength(1)

        await vi.waitFor(() =>
          expect(component.passageSuggestions).toHaveLength(0),
        )
      })

      it("counts a last verse stored joined to the one before", async () => {
        apiService.getChapter.mockImplementation((_book, chapter) =>
          of({
            bookId: "psa",
            number: chapter,
            verses: [
              chapter === 119
                ? ({ number: 144, numberLabel: "144-145" } as Verse)
                : ({ number: 29 } as Verse),
            ],
          }),
        )
        asks(145)
        await component.onSearchSubmit("Sl 118,145")

        expect(router.navigate).toHaveBeenCalledWith(["/", "psa", 119], {
          queryParams: { verseStart: 145 },
        })
      })

      it("leaves the field alone when it was edited meanwhile", async () => {
        const psalms = new Subject<Chapter>()
        apiService.getChapter.mockReturnValue(psalms)
        asks(5)
        const submitted = component.onSearchSubmit("Sl 118,5")
        referenceService.extract.mockReturnValue([])
        component.onTyping("pastor")
        psalms.next({
          bookId: "psa",
          number: 118,
          verses: [{ number: 29 } as Verse],
        })
        psalms.complete()
        await submitted

        expect(component.psalmChoice).toBeNull()
        expect(component.fieldValue).not.toBe("Sl 118,5")
      })

      it("doesn't open the one that has it over newer text", async () => {
        const psalms = new Map(
          [118, 119].map((n) => [n, new Subject<Chapter>()]),
        )
        apiService.getChapter.mockImplementation(
          (_book, chapter) => psalms.get(chapter) as Subject<Chapter>,
        )
        asks(145)
        const submitted = component.onSearchSubmit("Sl 118,145")
        referenceService.extract.mockReturnValue([])
        component.onTyping("pastor")
        for (const [number, chapter] of psalms) {
          chapter.next({
            bookId: "psa",
            number,
            verses: [{ number: number === 119 ? 176 : 29 } as Verse],
          })
          chapter.complete()
        }
        await submitted

        expect(router.navigate).not.toHaveBeenCalled()
      })

      // The liturgy's 113 goes on, from verse 9, in this edition's 115.
      describe("in the liturgy's Psalm 113", () => {
        beforeEach(() => {
          const last: Record<number, number> = { 113: 9, 114: 8, 115: 18 }
          apiService.getChapter.mockImplementation((_book, chapter) =>
            of({
              bookId: "psa",
              number: chapter as number,
              verses: [{ number: last[chapter as number] } as Verse],
            }),
          )
        })

        const asks113 = (start: number, end: number) =>
          referenceService.extract.mockReturnValue([
            {
              match: `Sl 113,${start}-${end}`,
              index: 0,
              book: "Sl",
              chapter: 113,
              verses: [{ type: "range", start, end }],
            },
          ])

        it("opens Psalm 115 where only it has the verses", async () => {
          asks113(16, 18)
          await component.onSearchSubmit("Sl 113,16-18")

          expect(router.navigate).toHaveBeenCalledWith(["/", "psa", 115], {
            queryParams: { verseStart: 8, verseEnd: 10 },
          })
        })

        it("opens what it offered, even if the psalms can't be read again", async () => {
          asks113(16, 18)
          component.onTyping("Sl 113,16-18")
          await vi.waitFor(() =>
            expect(component.passageSuggestions[0].label).toContain("Abrir"),
          )
          apiService.getChapter.mockReturnValue(
            throwError(() => ({ status: 0 })),
          )

          component.openSuggestion(component.passageSuggestions[0])

          await vi.waitFor(() =>
            expect(router.navigate).toHaveBeenCalledWith(["/", "psa", 115], {
              queryParams: { verseStart: 8, verseEnd: 10 },
            }),
          )
        })

        it("opens it with Return too, without the psalms read again", async () => {
          asks113(16, 18)
          component.onTyping("Sl 113,16-18")
          await vi.waitFor(() =>
            expect(component.passageSuggestions[0].label).toContain("Abrir"),
          )
          apiService.getChapter.mockReturnValue(
            throwError(() => ({ status: 0 })),
          )

          await component.onSearchSubmit("Sl 113,16-18")

          expect(router.navigate).toHaveBeenCalledWith(["/", "psa", 115], {
            queryParams: { verseStart: 8, verseEnd: 10 },
          })
        })

        it("offers it by its own verses", async () => {
          asks113(16, 18)
          component.onTyping("Sl 113,16-18")

          await vi.waitFor(() =>
            expect(component.passageSuggestions[0].label).toBe(
              "Abrir Salmo 115 (113),8-10",
            ),
          )
        })

        // «Sl 113,20-114,3» was offered as «Salmo 115 (113),20-114,3».
        it.each([
          [
            113,
            20,
            114,
            3,
            "115 (113),12-116,3",
            115,
            12,
            { verses: "12-116,3" },
          ],
          [113, 5, 113, 8, "114 (113),5-8", 114, 5, { verseEnd: 8 }],
          // Both of the liturgy's are this edition's 116.
          [114, 3, 115, 12, "116 (114-115),3-12", 116, 3, { verseEnd: 12 }],
        ])(
          "numbers a passage into the next psalm: %i,%i-%i,%i",
          async (chapter, start, endChapter, end, label, psalm, from, rest) => {
            router.navigate.mockResolvedValue(true)
            // Only the liturgy's has the verse.
            apiService.getChapter.mockImplementation((_book, number) =>
              of({
                bookId: "psa",
                number: number as number,
                verses: [{ number: number === chapter ? 1 : 19 } as Verse],
              }),
            )
            const query = `Sl ${chapter},${start}-${endChapter},${end}`
            referenceService.extract.mockReturnValue([
              {
                match: query,
                index: 0,
                book: "Sl",
                chapter,
                crossChapter: {
                  type: "crossChapterRange",
                  startChapter: chapter,
                  startVerse: start,
                  endChapter,
                  endVerse: end,
                },
              },
            ])
            component.onTyping(query)
            await vi.waitFor(() =>
              expect(component.passageSuggestions[0].label).toBe(
                `Abrir Salmo ${label}`,
              ),
            )
            await component.onSearchSubmit(query)
            expect(router.navigate).toHaveBeenCalledWith(["/", "psa", psalm], {
              queryParams: { verseStart: from, ...rest },
            })

            // Asked between the two, each has its own numbers.
            router.navigate.mockClear()
            apiService.getChapter.mockReturnValue(
              throwError(() => ({ status: 0 })),
            )
            component.onTyping("")
            await component.onSearchSubmit(query)
            expect(component.psalmChoice?.[1]).toEqual(
              expect.objectContaining({ psalm, verseStart: from, ...rest }),
            )
            expect(component.psalmChoice?.[1]).toHaveProperty(
              Object.keys(rest)[0],
            )
            expect(component.psalmChoice?.[0]).toEqual(
              expect.objectContaining({
                psalm: chapter,
                ...(chapter === endChapter
                  ? { verseEnd: end }
                  : { verses: `${start}-${endChapter},${end}` }),
              }),
            )
          },
        )

        it("asks between it and Psalm 113 where both have them", async () => {
          asks113(9, 9)
          await component.onSearchSubmit("Sl 113,9")

          expect(
            component.psalmChoice?.map(({ psalm, verseStart }) => [
              psalm,
              verseStart ?? 1,
            ]),
          ).toEqual([
            [113, 9],
            [115, 1],
          ])
        })
      })

      it("doesn't open a passage found over newer text", async () => {
        const found = new Subject<Verse>()
        apiService.getVerse.mockReturnValue(found)
        asks(145)
        const submitted = component.onSearchSubmit("Sl 118,145")
        await vi.waitFor(() => expect(apiService.getVerse).toHaveBeenCalled())
        referenceService.extract.mockReturnValue([])
        component.onTyping("pastor")
        found.next({ number: 145 } as Verse)
        found.complete()
        await submitted

        expect(router.navigate).not.toHaveBeenCalled()
        expect(component.fieldValue).not.toBe("Sl 118,145")
      })

      it("still asks when the psalms can't be read", async () => {
        apiService.getChapter.mockReturnValue(throwError(() => ({ status: 0 })))
        asks(145)
        await component.onSearchSubmit("Sl 118,145")

        expect(component.psalmChoice?.length).toBe(2)
      })
    })

    it("opens directly where both numberings agree", async () => {
      referenceService.extract.mockReturnValue([
        { match: "Sl 150", index: 0, book: "Sl", chapter: 150 },
      ])
      await component.onSearchSubmit("Sl 150")

      expect(component.psalmChoice).toBeNull()
      expect(router.navigate).toHaveBeenCalledWith(["/", "psa", 150], {})
    })
  })

  // Review: from search on to the index, chapter audio played on with nothing to pause it.
  it.each([
    ["/indice/fe", 1],
    ["/gen/2", 0],
  ])("leaving for %s pauses the chapter's audio %i times", (url, times) => {
    const pause = vi.spyOn(TestBed.inject(PodcastPlayerService), "pause")
    Object.assign(router, { currentNavigation: () => ({ finalUrl: url }) })
    component.ngOnDestroy()
    expect(pause).toHaveBeenCalledTimes(times)
  })

  it("should disconnect the observer on destroy", () => {
    const observer = createSpyObj<IntersectionObserver>(
      "IntersectionObserver",
      ["disconnect"],
    )
    component["observer"] = observer

    component.ngOnDestroy()

    expect(observer.disconnect).toHaveBeenCalled()
  })

  // A share target can deliver two queries back to back. If A resolves after
  // B, A used to overwrite B's results and clear B's loading state.
  it("should ignore a superseded search that resolves last", async () => {
    referenceService.extract.mockReturnValue([])
    bookService.findBook.mockReturnValue({ id: "about" } as Book)

    const verseFor = (text: string) =>
      ({
        bookId: "gen",
        chapterNumber: 1,
        number: 1,
        verseLabel: "1",
        text: [{ type: "text", text }],
      }) as Verse

    const page = (verses: Verse[], total: number): VersePage => ({
      verses,
      total,
      currentPage: 1,
      totalPages: 1,
    })

    let resolveA: (value: VersePage) => void = () => {}
    const slowA = new Promise<VersePage>((resolve) => {
      resolveA = resolve
    })

    apiService.search.mockImplementation((text: string) =>
      text === "A" ? from(slowA) : of(page([verseFor("B result")], 1)),
    )

    const first = component.onSearchSubmit("A")
    await component.onSearchSubmit("B")

    expect(component.searchResults[0].text?.[0].text).toBe("B result")

    resolveA(page([verseFor("A result")], 99))
    await first

    expect(component.searchResults[0].text?.[0].text).toBe("B result")
    expect(component.totalResults).toBe(1)
    expect(component.isLoading).toBe(false)
  })
})

describe("SearchComponent in the iOS app", () => {
  let fixture: ComponentFixture<SearchComponent>
  let actions: Subject<NativeChromeAction>
  let nativeChrome: {
    enabled: boolean
    ios?: boolean
    actions$: Subject<NativeChromeAction>
    show: Mock
    hide: Mock
    toast: Mock
    setMedia: Mock
  }
  let location: SpyObj<Location>
  let apiService: SpyObj<BibleApiService>
  let bookService: SpyObj<BookService>
  let route: {
    queryParamMap: Observable<ParamMap>
    snapshot: { queryParamMap: ParamMap }
  }

  beforeEach(async () => {
    actions = new Subject()
    nativeChrome = {
      enabled: true,
      actions$: actions,
      show: vi.fn().mockName("show"),
      hide: vi.fn().mockName("hide"),
      toast: vi.fn().mockName("toast"),
      // The +365 pill's player tells the shell what plays.
      setMedia: vi.fn().mockName("setMedia"),
    }
    location = createSpyObj("Location", ["back", "replaceState", "getState"])
    apiService = createSpyObj("BibleApiService", [
      "getVerse",
      "getChapter",
      "search",
    ])
    apiService.search.mockReturnValue(
      of({ verses: [], total: 0, currentPage: 1, totalPages: 0 }),
    )
    const referenceService = createSpyObj("BibleReferenceService", [
      "extract",
      "asTyped",
      "withWholeTitles",
      "tidyTyped",
    ])
    referenceService.asTyped.mockImplementation((query: string) => query)
    referenceService.withWholeTitles.mockImplementation((text: string) => text)
    referenceService.tidyTyped.mockImplementation((query: string) => query)
    referenceService.extract.mockReturnValue([])
    bookService = Object.assign(
      createSpyObj<BookService>("BookService", [
        "findBook",
        "findBookById",
        "findTypedBook",
        "getUrlAbrv",
        "getChapterUrlSegment",
        "initializeBooks",
      ]),
      { books$: of([{ id: "mat" }]) },
    )
    route = {
      queryParamMap: of(convertToParamMap({})),
      snapshot: { queryParamMap: convertToParamMap({}) },
    }
    bookService.findBookById.mockReturnValue({
      abrv: "Mt",
      shortName: "Mateus",
    } as Book)
    bookService.getUrlAbrv.mockImplementation(BookService.prototype.getUrlAbrv)
    bookService.getChapterUrlSegment.mockImplementation(
      BookService.prototype.getChapterUrlSegment,
    )
    const analytics = createSpyObj("AnalyticsService", ["track"])
    analytics.track.mockResolvedValue(undefined)

    await TestBed.configureTestingModule({
      imports: [SearchComponent],
      providers: [
        { provide: NativeChromeService, useValue: nativeChrome },
        { provide: Location, useValue: location },
        { provide: ThemeService, useValue: { currentMode: "dark" } },
        { provide: BibleApiService, useValue: apiService },
        { provide: BibleReferenceService, useValue: referenceService },
        { provide: BookService, useValue: bookService },
        {
          provide: MatSnackBar,
          useValue: {
            open: vi.fn(),
          },
        },
        {
          provide: Router,
          useValue: {
            navigate: vi.fn().mockName("navigate"),
            currentNavigation: () => null,
          },
        },
        { provide: AnalyticsService, useValue: analytics },
        { provide: ActivatedRoute, useValue: route },
        {
          provide: SeoService,
          useValue: {
            updateForSearch: vi.fn(),
          },
        },
      ],
    })
      // The +365 pill stays: it takes its place under the apps' bars.
      .overrideComponent(SearchComponent, {
        set: {
          schemas: [NO_ERRORS_SCHEMA],
          imports: [NowPlayingComponent, NgTemplateOutlet],
        },
      })
      .compileComponents()

    fixture = TestBed.createComponent(SearchComponent, { inferTagName: true })
    fixture.detectChanges()
  })

  it("draws no web search bar", () => {
    expect(fixture.nativeElement.querySelector("search-bar")).toBeNull()
  })

  it("shows the native search field", () => {
    expect(nativeChrome.show).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "search",
        themeMode: "dark",
        query: "",
      }),
    )
  })

  // Android raises the keyboard only over an empty field (Search.kt). On a
  // cold share the search waits for the book list, so the field opened empty.
  it("opens a shared query in the native field before searching it", () => {
    fixture.destroy()
    nativeChrome.show.mockClear()
    route.queryParamMap = of(convertToParamMap({ q: "amai-vos" }))
    bookService.initializeBooks.mockReturnValue(new Promise(() => {}))
    TestBed.createComponent(SearchComponent, {
      inferTagName: true,
    }).detectChanges()

    expect(nativeChrome.show.mock.calls[0][0]).toEqual(
      expect.objectContaining({ mode: "search", query: "amai-vos" }),
    )
  })

  it("searches what is typed in the native field, and keeps it there", async () => {
    actions.next({ id: "search-submit", text: "pastor" })
    await fixture.whenStable()

    expect(apiService.search).toHaveBeenCalledWith("pastor", 1)
    expect(lastCall(vi.mocked(nativeChrome.show))[0]).toEqual(
      expect.objectContaining({ query: "pastor" }),
    )
  })

  it("searches as people type in the native field", async () => {
    vi.useFakeTimers()
    actions.next({ id: "search-input", text: "pastor" })
    await vi.advanceTimersByTimeAsync(TYPING_PAUSE_MS)

    expect(apiService.search).toHaveBeenCalledWith("pastor", 1)
  })

  // Five testers opened a result and could not get back to the others.
  it.each([
    ["offers the way back from a result on the iPhone and iPad", true, 1],
    ["leaves it to Back on Android", false, 0],
  ])("%s", async (_, ios, times) => {
    nativeChrome.ios = ios
    const wayBack = vi
      .spyOn(TestBed.inject(ToastService), "showReturnToSearch")
      .mockReturnValue(undefined)
    apiService.search.mockReturnValue(
      of({
        verses: [
          {
            bookId: "mat",
            chapterNumber: 5,
            number: 7,
            verseLabel: "7",
            text: [{ type: "text", text: "misericordiosos" }],
          },
        ],
        total: 1,
        currentPage: 1,
        totalPages: 1,
      }),
    )
    actions.next({ id: "search-submit", text: "misericórdia" })
    await fixture.whenStable()
    fixture.detectChanges()
    fixture.nativeElement.querySelector("a.result-card").click()

    expect(wayBack).toHaveBeenCalledTimes(times)
    if (ios) expect(wayBack).toHaveBeenCalledWith("misericórdia")
  })

  // «Is», searched at a pause, took «Continua em»'s place with a way back to it.
  it("offers no way back to the start of the reference itself", async () => {
    nativeChrome.ios = true
    const wayBack = vi
      .spyOn(TestBed.inject(ToastService), "showReturnToSearch")
      .mockReturnValue(undefined)
    apiService.search.mockReturnValue(
      of({
        verses: [
          {
            bookId: "mat",
            chapterNumber: 5,
            number: 7,
            verseLabel: "7",
            text: [{ type: "text", text: "Mt" }],
          },
        ],
        total: 1,
        currentPage: 1,
        totalPages: 1,
      }),
    )
    await fixture.componentInstance.onSearchSubmit("Mt ")
    vi.mocked(TestBed.inject(BibleReferenceService).extract).mockReturnValue([
      { match: "Mt 5,7", index: 0, book: "Mt", chapter: 5 },
    ])
    bookService.findTypedBook.mockReturnValue({
      id: "mat",
      abrv: "Mt",
      chapterCount: 28,
    } as Book)
    apiService.getVerse.mockReturnValue(of({} as Verse))
    await fixture.componentInstance.onSearchSubmit("Mt 5,7")

    expect(wayBack).not.toHaveBeenCalled()

    // A result tapped with more typed over it still has its way back.
    fixture.componentInstance.onTyping("Mt 8")
    fixture.detectChanges()
    fixture.nativeElement.querySelector("a.result-card").click()
    expect(wayBack).toHaveBeenCalledWith("Mt ")
  })

  // «misericórdia Mt 5,7» begins with the words searched, not with «Mt».
  it("keeps the way back to words a reference is typed after", async () => {
    nativeChrome.ios = true
    const wayBack = vi
      .spyOn(TestBed.inject(ToastService), "showReturnToSearch")
      .mockReturnValue(undefined)
    apiService.search.mockReturnValue(
      of({
        verses: [
          {
            bookId: "mat",
            chapterNumber: 5,
            number: 7,
            verseLabel: "7",
            text: [{ type: "text", text: "misericordiosos" }],
          },
        ],
        total: 1,
        currentPage: 1,
        totalPages: 1,
      }),
    )
    await fixture.componentInstance.onSearchSubmit("misericórdia")
    vi.mocked(TestBed.inject(BibleReferenceService).extract).mockReturnValue([
      { match: "Mt 5,7", index: 13, book: "Mt", chapter: 5 },
    ])
    bookService.findTypedBook.mockReturnValue({
      id: "mat",
      abrv: "Mt",
      chapterCount: 28,
    } as Book)
    apiService.getVerse.mockReturnValue(of({} as Verse))
    await fixture.componentInstance.onSearchSubmit("misericórdia Mt 5,7")

    expect(wayBack).toHaveBeenCalledWith("misericórdia")
  })

  // The results stay under a reference typed over them: Back leads there.
  it("offers the way back to results a typed passage was opened over", async () => {
    nativeChrome.ios = true
    const wayBack = vi
      .spyOn(TestBed.inject(ToastService), "showReturnToSearch")
      .mockReturnValue(undefined)
    apiService.search.mockReturnValue(
      of({
        verses: [
          {
            bookId: "mat",
            chapterNumber: 5,
            number: 7,
            verseLabel: "7",
            text: [{ type: "text", text: "misericordiosos" }],
          },
        ],
        total: 1,
        currentPage: 1,
        totalPages: 1,
      }),
    )
    await fixture.componentInstance.onSearchSubmit("misericórdia")
    vi.mocked(TestBed.inject(BibleReferenceService).extract).mockReturnValue([
      { match: "Mt 5,7", index: 0, book: "Mt", chapter: 5 },
    ])
    bookService.findTypedBook.mockReturnValue({
      id: "mat",
      abrv: "Mt",
      chapterCount: 28,
    } as Book)
    apiService.getVerse.mockReturnValue(of({} as Verse))
    await fixture.componentInstance.onSearchSubmit("Mt 5,7")

    expect(wayBack).toHaveBeenCalledWith("misericórdia")
  })

  // The results heading has the count; a toast over the list hid a result.
  it("shows no results toast", async () => {
    apiService.search.mockReturnValue(
      of({
        verses: [
          {
            bookId: "mat",
            chapterNumber: 5,
            number: 7,
            text: [{ type: "text", text: "misericordiosos" }],
          },
        ],
        total: 1,
        currentPage: 1,
        totalPages: 1,
      } as unknown as ReturnType<BibleApiService["search"]> extends Observable<
        infer T
      >
        ? T
        : never),
    )
    actions.next({ id: "search-submit", text: "misericordiosos" })
    await fixture.whenStable()

    expect(nativeChrome.toast).not.toHaveBeenCalled()
  })

  // Playtest (iOS, large text): the +365 pill floated over the page's first
  // lines and the first result. It now takes its place under the bars.
  it("starts the page under the +365 pill in the apps", async () => {
    document.body.classList.add("native-chrome")
    document.documentElement.style.setProperty("--native-chrome-top", "100px")
    const player = TestBed.inject(PodcastPlayerService)
    try {
      player.current.set({
        day: 0,
        title: "Introdução à Criação do Mundo",
        url: "u",
        start: 0,
        end: null,
      })
      player.playing.set(true)
      TestBed.tick()
      await fixture.whenStable()
      fixture.detectChanges()
      const element = fixture.nativeElement as HTMLElement
      const pill = element.querySelector(".now-playing") as HTMLElement
      const empty = element.querySelector(".empty-state") as HTMLElement
      expect(pill.getBoundingClientRect().top).toBeGreaterThanOrEqual(100)
      // A pill, not a bar across a tablet (playtest).
      expect(pill.getBoundingClientRect().width).toBeLessThanOrEqual(480)
      expect(empty.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        pill.getBoundingClientRect().bottom,
      )
    } finally {
      player.playing.set(false)
      player.current.set(null)
      document.body.classList.remove("native-chrome")
      document.documentElement.style.removeProperty("--native-chrome-top")
    }
  })

  it("lists the results as an iOS grouped list, matches in bold", async () => {
    document.body.classList.add("native-chrome")
    try {
      apiService.search.mockReturnValue(
        of({
          verses: [
            {
              bookId: "mat",
              chapterNumber: 5,
              number: 7,
              text: [{ type: "text", text: "Felizes os misericordiosos" }],
            },
          ],
          total: 1,
          currentPage: 1,
          totalPages: 1,
        } as unknown as ReturnType<
          BibleApiService["search"]
        > extends Observable<infer T>
          ? T
          : never),
      )
      actions.next({ id: "search-submit", text: "misericordiosos" })
      await fixture.whenStable()
      fixture.detectChanges()

      const element = fixture.nativeElement as HTMLElement
      const card = element.querySelector(".result-card") as HTMLElement
      const match = element.querySelector(".search-highlight") as HTMLElement
      expect(getComputedStyle(card).borderTopWidth).toBe("0px")
      expect(getComputedStyle(match).fontWeight).toBe("700")
      expect(getComputedStyle(match).backgroundColor).toBe("rgba(0, 0, 0, 0)")
    } finally {
      document.body.classList.remove("native-chrome")
    }
  })

  it("draws no button of its own over the native filter", () => {
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(".search-filter"),
    ).toBe(null)
  })

  it("narrows the search with the native filter", () => {
    actions.next({ id: "search-submit", text: "luz" })

    actions.next({ id: "search-filter", value: "jhn" })

    expect(apiService.search).toHaveBeenCalledWith("luz", 1, undefined, "jhn")
    const shown = lastCall(nativeChrome.show)[0] as SearchChrome
    expect(shown.filter?.value).toBe("jhn")
    expect(shown.filter?.sections[1].title).toBe("Pentateuco")
  })

  it("names the filter's books once they load", async () => {
    const books = new Subject<Book[]>()
    ;(bookService as { books$: Observable<Book[]> }).books$ = books
    bookService.findBook.mockReturnValue({ shortName: "Génesis" } as Book)
    TestBed.createComponent(SearchComponent, {
      inferTagName: true,
    }).detectChanges()
    nativeChrome.show.mockClear()

    books.next([{ id: "gen" } as Book])

    const shown = lastCall(nativeChrome.show)[0] as SearchChrome
    expect(shown.filter?.sections[1].options[1]).toEqual({
      value: "gen",
      label: "Génesis",
    })
  })

  it("shows a search the native filter started, unasked", async () => {
    actions.next({ id: "search-submit", text: "luz" })
    await fixture.whenStable()
    apiService.search.mockReturnValue(new Subject())

    actions.next({ id: "search-filter", value: "jhn" })
    await fixture.whenStable()

    const element = fixture.nativeElement as HTMLElement
    expect(element.querySelector(".skeleton, .results-count")).not.toBeNull()
  })

  it("goes back with the native Back button", () => {
    actions.next({ id: "back" })
    expect(location.back).toHaveBeenCalled()
  })

  it("removes the bars when leaving", () => {
    fixture.destroy()
    expect(nativeChrome.hide).toHaveBeenCalled()
  })

  // The red is the scripture's (verse numbers, references), not status text's.
  it("shows the empty state in neutral grey, not the scripture red", () => {
    document.body.classList.add("native-chrome")
    try {
      const empty = (fixture.nativeElement as HTMLElement).querySelector(
        ".empty-state",
      ) as HTMLElement
      const probe = document.createElement("span")
      probe.style.color = "var(--text-secondary)"
      document.body.appendChild(probe)
      const red = getComputedStyle(probe).color
      probe.remove()

      expect(getComputedStyle(empty).color).not.toBe(red)
    } finally {
      document.body.classList.remove("native-chrome")
    }
  })
})
