import { CommonModule } from "@angular/common"
import { ChangeDetectorRef, PLATFORM_ID, SimpleChange } from "@angular/core"
import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { MatBottomSheet } from "@angular/material/bottom-sheet"
import { MatDialog } from "@angular/material/dialog"
import { MatMenuTrigger } from "@angular/material/menu"
import { By } from "@angular/platform-browser"
import { ActivatedRoute, Router } from "@angular/router"
import { Capacitor } from "@capacitor/core"
import { BehaviorSubject, of, Subject } from "rxjs"
import type { Mock } from "vitest"
import { page } from "vitest/browser"
import { MAIS365_BOOK } from "../../bible-canon"
import { PRIVACY_POLICY_URL } from "../../config"
import { AnalyticsService } from "../../services/analytics.service"
import {
  AppPromoService,
  type StoreLink,
} from "../../services/app-promo.service"
import { BackButtonService } from "../../services/back-button.service"
import { BookService } from "../../services/book.service"
import { BookmarkService } from "../../services/bookmark.service"
import {
  BuildVersionService,
  type DisplayVersion,
} from "../../services/build-version.service"
import { Mais365Service, type PlanDay } from "../../services/mais365.service"
import { MARK_COLORS } from "../../services/marks.service"
import { NativeBookmarksService } from "../../services/native-bookmarks.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import type { NativeChromeAction } from "../../services/native-chrome.types"
import { NativeFootnotesService } from "../../services/native-footnotes.service"
import { NativeNotesService } from "../../services/native-notes.service"
import { NativeReportService } from "../../services/native-report.service"
import { NetworkService } from "../../services/network.service"
import { NotesService } from "../../services/notes.service"
import { OnboardingService } from "../../services/onboarding.service"
import { PICKER_HINT_DELAY_MS } from "../../services/passage-picker-hint.service"
import { ReadingStyleService } from "../../services/reading-style.service"
import {
  SearchMemoryService,
  type SearchSnapshot,
} from "../../services/search-memory.service"
import { StudyModeService } from "../../services/study-mode.service"
import { ThemeService } from "../../services/theme.service"
import { VerseSelectionService } from "../../services/verse-selection.service"
import { contrastRatio } from "../../testing/contrast"
import { reduceMotion } from "../../testing/forced-colors"
import {
  expectBarRing,
  expectOutlined,
  inLook,
} from "../../testing/selected-state"
import { createSpyObj, lastCall, type SpyObj } from "../../testing/spy-obj"
import {
  MENU_BUTTON,
  ReaderMenuComponent,
} from "../reader-menu/reader-menu.component"
import { ReportProblemComponent } from "../report-problem/report-problem.component"
import { StudyShortcutsComponent } from "../study-shortcuts/study-shortcuts.component"
import {
  TextThemeSheetComponent,
  type TextThemeSheetData,
} from "../text-theme-sheet/text-theme-sheet.component"
import { HeaderComponent } from "./header.component"

/** A day of +365 with a reading, which counts toward its pace. */
const planDay = (day: number): PlanDay => ({
  day,
  title: `Dia ${day}`,
  theme: `Dia ${day}`,
  url: `dia${day}`,
  duration: 100,
  reflection: 90,
  readings: [
    {
      bookId: "gen",
      bookName: "Génesis",
      chapter: day,
      episode: {
        day,
        title: `Dia ${day}`,
        url: `dia${day}`,
        start: 0,
        end: 90,
      },
    },
  ],
})

describe("HeaderComponent", () => {
  let component: HeaderComponent
  let fixture: ComponentFixture<HeaderComponent>
  let routerSpy: SpyObj<Router>
  let networkServiceSpy: SpyObj<NetworkService>
  let themeServiceSpy: SpyObj<ThemeService>
  let bookmarkServiceSpy: SpyObj<BookmarkService>
  let bottomSheetSpy: SpyObj<MatBottomSheet>
  let bookmarkSheetDismissed: Subject<void>
  let bookmarkSheetRef: {
    instance?: { turnTo: Mock }
    dismiss: Mock
    afterDismissed: () => unknown
  }
  let dialogSpy: SpyObj<MatDialog>
  let analyticsServiceSpy: SpyObj<AnalyticsService>
  let onboardingServiceSpy: SpyObj<OnboardingService>
  let buildVersionSpy: SpyObj<BuildVersionService>
  let appPromoSpy: SpyObj<AppPromoService>
  let isOfflineSubject: BehaviorSubject<boolean>
  let originalShare: typeof navigator.share

  beforeEach(async () => {
    routerSpy = createSpyObj("Router", ["navigate"])
    isOfflineSubject = new BehaviorSubject<boolean>(false)
    networkServiceSpy = createSpyObj<NetworkService>("NetworkService", [], {
      isOffline$: isOfflineSubject.asObservable(),
      isOffline: false,
    })
    themeServiceSpy = createSpyObj<ThemeService>(
      "ThemeService",
      ["toggleTheme", "setTheme"],
      { currentMode: "system", themeMode$: of("system") },
    )
    bookmarkServiceSpy = createSpyObj<BookmarkService>(
      "BookmarkService",
      ["getBookmark"],
      { bookmarks$: of([]) },
    )
    bottomSheetSpy = createSpyObj("MatBottomSheet", ["open"])
    bookmarkSheetDismissed = new Subject<void>()
    bookmarkSheetRef = {
      dismiss: vi.fn().mockName("dismiss"),
      afterDismissed: () => bookmarkSheetDismissed.asObservable(),
    }
    bottomSheetSpy.open.mockReturnValue(
      bookmarkSheetRef as unknown as ReturnType<MatBottomSheet["open"]>,
    )
    // The back button reads the open dialogs, before any panel of its own.
    dialogSpy = createSpyObj<MatDialog>("MatDialog", ["open"], {
      openDialogs: [],
      afterOpened: new Subject(),
    })
    analyticsServiceSpy = createSpyObj("AnalyticsService", [
      "track",
      "areAnalyticsAvailable",
    ])
    analyticsServiceSpy.track.mockResolvedValue(undefined)
    analyticsServiceSpy.areAnalyticsAvailable.mockReturnValue(true)
    onboardingServiceSpy = createSpyObj("OnboardingService", ["open"])
    buildVersionSpy = createSpyObj("BuildVersionService", ["getDisplayVersion"])
    buildVersionSpy.getDisplayVersion.mockResolvedValue({
      release: "1.2.3",
      build: "20261016-120000Z",
    })
    appPromoSpy = createSpyObj("AppPromoService", [
      "deviceStore",
      "menuLabel",
      "markSeen",
      "trackStoreOpen",
    ])
    appPromoSpy.deviceStore.mockReturnValue(null)
    appPromoSpy.menuLabel.mockReturnValue("Instalar a aplicação")
    originalShare = navigator.share

    await TestBed.configureTestingModule({
      imports: [HeaderComponent, CommonModule],
      providers: [
        { provide: Router, useValue: routerSpy },
        // The search button's routerLink; it's always shown now, offline too.
        { provide: ActivatedRoute, useValue: {} },
        { provide: NetworkService, useValue: networkServiceSpy },
        { provide: ThemeService, useValue: themeServiceSpy },
        { provide: BookmarkService, useValue: bookmarkServiceSpy },
        { provide: MatBottomSheet, useValue: bottomSheetSpy },
        { provide: MatDialog, useValue: dialogSpy },
        { provide: AnalyticsService, useValue: analyticsServiceSpy },
        {
          provide: NativeFootnotesService,
          useValue: { enabled: false, forNoteSheet: vi.fn() },
        },
        { provide: OnboardingService, useValue: onboardingServiceSpy },
        { provide: BuildVersionService, useValue: buildVersionSpy },
        { provide: AppPromoService, useValue: appPromoSpy },
      ],
    }).compileComponents()

    fixture = TestBed.createComponent(HeaderComponent)
    component = fixture.componentInstance
    fixture.componentRef.setInput("book", {
      id: "gen",
      name: "Genesis",
      shortName: "",
      abrv: "",
      chapterCount: 50,
    })
    // Required inputs: the reader always binds both.
    fixture.componentRef.setInput("chapterNumber", 1)
    fixture.detectChanges()
  })

  afterEach(() => {
    if (originalShare === undefined) {
      // @ts-expect-error
      delete navigator.share
    } else {
      Object.defineProperty(navigator, "share", {
        value: originalShare,
        configurable: true,
        writable: true,
      })
    }
  })

  // The header's colour, unscoped, reached every toggle in the app: the «Texto
  // e tema» sheet's choices were brown on the dark theme.
  it("keeps its toggles' cream to itself", () => {
    const outside = document.createElement("span")
    outside.className = "mat-button-toggle-label-content"
    document.body.append(outside)
    try {
      const pill = fixture.nativeElement.querySelector(
        ".mat-button-toggle-label-content",
      ) as HTMLElement
      expect(getComputedStyle(pill).color).toBe("rgb(250, 235, 215)")
      expect(getComputedStyle(outside).color).not.toBe("rgb(250, 235, 215)")
    } finally {
      outside.remove()
    }
  })

  it("should create", () => {
    expect(component).toBeTruthy()
  })

  it("should title the page with a single h1 naming the book and chapter", () => {
    fixture.componentRef.setInput("chapterNumber", 3)
    component.mobile = false
    fixture.changeDetectorRef.markForCheck()
    fixture.detectChanges()

    const headings = fixture.nativeElement.querySelectorAll("h1")
    expect(headings.length).toBe(1)
    expect(headings[0].textContent).toContain("Genesis")
    expect(headings[0].textContent).toContain("3")
  })

  const chipLabel = (): string =>
    fixture.nativeElement
      .querySelectorAll("mat-button-toggle")[1]
      .textContent.trim()

  const renderWithMobile = (mobile: boolean): void => {
    component.mobile = mobile
    ;(
      component as unknown as {
        cdr: ChangeDetectorRef
      }
    ).cdr.markForCheck()
    fixture.detectChanges()
  }

  it("should abbreviate the introduction chip on small screens", () => {
    fixture.componentRef.setInput("chapterNumber", 0)

    renderWithMobile(true)
    expect(chipLabel()).toBe("Intro")

    renderWithMobile(false)
    expect(chipLabel()).toBe("Introdução")
  })

  // The About page has no heading of its own, so the toolbar title is the only
  // one the home page has.
  it("should title the home page too", () => {
    // setInput rather than a plain assignment: it marks the OnPush view dirty
    // and runs ngOnChanges, which is what starts the label cycle.
    fixture.componentRef.setInput("book", {
      id: "about",
      name: "Sobre a Bíblia dos Capuchinhos",
      shortName: "Sobre a Bíblia",
      abrv: "Sobre",
      chapterCount: 1,
    })
    fixture.detectChanges()

    const headings = (fixture.nativeElement as HTMLElement).querySelectorAll(
      "h1",
    )
    expect(headings.length).toBe(1)
    expect(headings[0].textContent).toContain("Sobre a Bíblia dos Capuchinhos")
  })

  // Android's 3-button navigation bar sits at the side of a landscape screen;
  // the header ignored it, and Back and Recents covered menu and search.
  it("keeps the menu and search buttons clear of side system bars", () => {
    const host = fixture.nativeElement as HTMLElement
    const edges = (left: string, right: string) => {
      host.style.setProperty("--app-inset-left", left)
      host.style.setProperty("--app-inset-right", right)
      return {
        menu: (
          host.querySelector(".menuButton") as HTMLElement
        ).getBoundingClientRect().left,
        search: (
          host.querySelector(".searchButton") as HTMLElement
        ).getBoundingClientRect().right,
      }
    }

    const none = edges("0px", "0px")
    const inset = edges("48px", "40px")

    expect(inset.menu - none.menu).toBeCloseTo(48, 0)
    expect(none.search - inset.search).toBeCloseTo(40, 0)
  })

  // Moving the menu into reader-menu (#274) deleted these rules: tabbing to
  // Menu, the book chip or Pesquisar showed no ring.
  it("rings the focused toolbar control, in both themes, on 44 px targets", () => {
    const host = fixture.nativeElement as HTMLElement
    const controls = [
      host.querySelector<HTMLElement>(".menuButton"),
      host.querySelector<HTMLElement>(
        ".bookSelectorButton .mat-button-toggle-button",
      ),
      host.querySelector<HTMLElement>(".searchButton"),
    ]
    const html = document.documentElement
    const wasDark = html.classList.contains("dark-theme")
    try {
      for (const dark of [false, true]) {
        html.classList.toggle("dark-theme", dark)
        for (const control of controls) {
          control?.focus()
          expect(control?.matches(":focus-visible")).toBe(true)
          // The passage's ring follows the outline's curve, on the toggle.
          const style = getComputedStyle(
            control?.closest("mat-button-toggle") ?? (control as HTMLElement),
          )
          expect(style.outlineStyle).toBe("solid")
          expect(style.outlineWidth).toBe("2px")
          expect(style.outlineColor).toBe("rgb(250, 235, 215)")
        }
      }
    } finally {
      html.classList.toggle("dark-theme", wasDark)
    }

    for (const toggle of host.querySelectorAll(
      ".bookSelectorButton .mat-button-toggle-button",
    )) {
      const { width, height } = toggle.getBoundingClientRect()
      expect(width).toBeGreaterThanOrEqual(44)
      expect(height).toBeGreaterThanOrEqual(44)
    }
  })

  it("puts cream text and icons straight on the brown, each control in a faint ring", () => {
    const host = fixture.nativeElement as HTMLElement
    const root = document.documentElement
    const wasDark = root.classList.contains("dark-theme")
    try {
      for (const dark of [false, true]) {
        root.classList.toggle("dark-theme", dark)
        expect(
          getComputedStyle(host.querySelector("mat-toolbar") as Element)
            .backgroundColor,
        ).toBe("rgb(84, 61, 39)")
        for (const selector of [
          ".menuButton",
          ".searchButton",
          ".bookSelectorButton mat-button-toggle",
          ".bookSelectorButton",
        ]) {
          const style = getComputedStyle(
            host.querySelector(selector) as Element,
          )
          if (selector === ".bookSelectorButton") expectBarRing(style)
          else {
            expect(style.backgroundColor, selector).toBe("rgba(0, 0, 0, 0)")
          }
          expect(style.boxShadow, selector).toBe("none")
          expect(style.borderTopWidth, selector).toBe(
            selector === ".bookSelectorButton" ? "1px" : "0px",
          )
        }
        expectOutlined(host.querySelector(".menuButton"))
        expectOutlined(host.querySelector(".searchButton"))
        for (const selector of [
          ".menuButton mat-icon",
          ".search-icon",
          ".mat-button-toggle-label-content",
        ]) {
          expect(
            getComputedStyle(host.querySelector(selector) as Element).color,
            selector,
          ).toBe("rgb(250, 235, 215)")
        }
      }
    } finally {
      root.classList.toggle("dark-theme", wasDark)
    }
  })

  it("draws a slim outline round the passage, its buttons' 44 px overhanging it", () => {
    const host = fixture.nativeElement as HTMLElement
    const group = host.querySelector(".bookSelectorButton") as HTMLElement
    const box = group.getBoundingClientRect()
    expect(box.height).toBe(36)
    for (const button of group.querySelectorAll(".mat-button-toggle-button")) {
      const { left, width } = button.getBoundingClientRect()
      for (const y of [box.top - 3, box.bottom + 3]) {
        const hit = document.elementFromPoint(left + width / 2, y)
        expect(button.contains(hit)).toBe(true)
      }
    }
  })

  it("parts the book from the chapter with a hairline, each half rounded at its end", () => {
    const [book, chapter] = (
      fixture.nativeElement as HTMLElement
    ).querySelectorAll(".bookSelectorButton mat-button-toggle")
    expect(getComputedStyle(book).backgroundImage).toBe("none")
    expect(getComputedStyle(chapter).backgroundImage).toContain(
      "linear-gradient",
    )
    expect(getComputedStyle(book).borderTopLeftRadius).toBe("9999px")
    expect(getComputedStyle(book).borderTopRightRadius).toBe("0px")
    expect(getComputedStyle(chapter).borderTopLeftRadius).toBe("0px")
    expect(getComputedStyle(chapter).borderTopRightRadius).toBe("9999px")
  })

  it("draws the menu and search icons at one size", () => {
    for (const selector of [".menuButton mat-icon", ".search-icon"]) {
      const style = getComputedStyle(
        fixture.nativeElement.querySelector(selector),
      )
      expect(style.width, selector).toBe("24px")
      expect(style.fontSize, selector).toBe("24px")
    }
  })

  // After the chapter alone, only the chapter looked like it opened a list.
  it("draws a ▾ on the book and on the chapter, outside their accessible names", () => {
    const halves = (fixture.nativeElement as HTMLElement).querySelectorAll(
      ".bookSelectorButton .mat-button-toggle-button",
    )
    expect(halves.length).toBe(2)
    for (const half of halves) {
      expect(getComputedStyle(half, "::after").borderTopWidth).toBe("4px")
      expect(getComputedStyle(half, "::after").content).toBe('""')
    }
  })

  // A long name pushed the chapter and the buttons into each other.
  it("shortens the book name, never the rest, on narrow phones", async () => {
    const host = fixture.nativeElement as HTMLElement
    bookmarkServiceSpy.getBookmark.mockReturnValue({
      bookId: "gen",
      chapter: 119,
      color: "red",
      timestamp: 1,
    })
    try {
      for (const width of [320, 360]) {
        await page.viewport(width, 600)
        component.updateMobile()
        fixture.componentRef.setInput("book", {
          ...component.book(),
          shortName: "Segunda Carta aos Tessalonicenses",
        })
        fixture.componentRef.setInput("chapterNumber", 119)
        fixture.detectChanges()

        const box = (selector: string) =>
          (host.querySelector(selector) as Element).getBoundingClientRect()
        const [book, chapter] = host.querySelectorAll<HTMLElement>(
          ".bookSelectorButton mat-button-toggle",
        )
        const name = book.querySelector(
          ".mat-button-toggle-label-content",
        ) as HTMLElement
        expect(box(".menuButton").right).toBeLessThanOrEqual(
          book.getBoundingClientRect().left,
        )
        expect(chapter.getBoundingClientRect().right).toBeLessThanOrEqual(
          box(".searchButton").left,
        )
        expect(name.scrollWidth).toBeGreaterThan(name.clientWidth)
        expect(getComputedStyle(name).textOverflow).toBe("ellipsis")
        expect(chapter.scrollWidth).toBeLessThanOrEqual(chapter.clientWidth)
        expect(box(".menuButton").width).toBeGreaterThanOrEqual(44)
        expect(box(".searchButton").width).toBeGreaterThanOrEqual(44)
      }
    } finally {
      await page.viewport(800, 600)
    }
  })

  // Opened a result, there was no way back to the list but the browser's.
  it("goes back to the last search from its button", () => {
    const sought = () => fixture.componentInstance["lastSearch"]
    expect(sought()).toBeNull()

    TestBed.inject(SearchMemoryService).last = {
      term: "luz",
      cleared: true,
    } as SearchSnapshot
    expect(sought()).toBeNull()
    TestBed.inject(SearchMemoryService).last = { term: "luz" } as SearchSnapshot

    expect(sought()).toEqual({ q: "luz" })
    // A list of passages opened from since is what comes back.
    TestBed.inject(SearchMemoryService).list = "Jo 3,16; Rm 8"
    expect(sought()).toEqual({ q: "Jo 3,16; Rm 8" })
  })

  // References open from the stored Bible offline, and words are searched in it.
  it("hides the search icon from screen readers; the button names it", () => {
    const button = fixture.nativeElement.querySelector(".searchButton")

    expect(button.getAttribute("aria-label")).toBe("Pesquisar")
    expect(button.querySelector("mat-icon").getAttribute("aria-hidden")).toBe(
      "true",
    )
  })

  describe("the buttons the width leaves room for", () => {
    const setWidths = (toolbar: number, title: number): void => {
      const widths = component as unknown as {
        toolbarWidth: { set(n: number): void }
        titleWidth: { set(n: number): void }
      }
      widths.toolbarWidth.set(toolbar)
      widths.titleWidth.set(title)
      fixture.detectChanges()
    }
    const inHeader = (): string[] =>
      [
        ["search", ".searchButton"],
        ["listen", ".listenButton"],
        ["podcast", ".podcastButton"],
      ]
        .filter(([, css]) => fixture.nativeElement.querySelector(css))
        .map(([name]) => name)
    const menuEntries = (): string => {
      fixture.debugElement
        .query(By.css(".menuButton"))
        .injector.get(MatMenuTrigger)
        .openMenu()
      fixture.detectChanges()
      return document.querySelector(".mat-mdc-menu-panel")?.textContent ?? ""
    }

    beforeEach(() => {
      // Sharing, audio and auto-scroll's switch all exist on this page.
      component.canShare = true
      fixture.componentRef.setInput("listening", false)
      fixture.componentRef.setInput("autoScrollControlsVisible", true)
    })

    it("shows all three on a wide window, and lists none of them in the menu", () => {
      setWidths(1200, 200)

      expect(inHeader()).toEqual(["search", "listen", "podcast"])
      const menu = menuEntries()
      for (const gone of ["Pesquisar", "Ouvir este capítulo", "+365"])
        expect(menu).not.toContain(gone)
      // Never header buttons: auto-scroll, share and the text's controls (owner).
      expect(menu).toContain("deslocamento automático")
      expect(menu).toContain("Partilhar")
      // Under the text's controls, where the live site has it (owner).
      expect(menu.indexOf("Marcadores")).toBeGreaterThan(
        menu.indexOf("Texto e aparência"),
      )
      // Menu-only entries stay.
      expect(menu).toContain("Como usar a app")
    })

    it("sends what has no room to the menu, in priority order, never both", () => {
      // Room for search alone.
      setWidths(1200, 1080)

      expect(inHeader()).toEqual(["search"])
      const menu = menuEntries()
      expect(menu).not.toContain("Pesquisar")
      const panel = document.querySelector(".mat-mdc-menu-panel") as HTMLElement
      const text = panel.textContent ?? ""
      const at = (entry: string) => text.indexOf(entry)
      expect(text).toContain("+365")
      expect(at("Ouvir este capítulo")).toBeGreaterThanOrEqual(0)
      expect(at("Ouvir este capítulo")).toBeLessThan(
        at("Esconder deslocamento automático"),
      )
      expect(at("Esconder deslocamento automático")).toBeLessThan(
        at("Partilhar"),
      )
    })

    // The onboarding's «Letra maior» step rings where the text settings are.
    it("marks the menu for the onboarding's text step", () => {
      setWidths(1200, 200)
      const ringed =
        fixture.nativeElement.querySelectorAll('[data-tour="text"]')
      expect(ringed.length).toBe(1)
      expect(ringed[0].ariaLabel).toBe("Menu")
    })

    it("keeps a phone held sideways to search, as upright", () => {
      const media = vi.spyOn(window, "matchMedia").mockImplementation(
        (query) =>
          ({
            matches:
              query === "(orientation: landscape) and (max-height: 500px)",
          }) as MediaQueryList,
      )
      component.updateMobile()
      setWidths(844, 200)

      expect(inHeader()).toEqual(["search"])
      expect(menuEntries()).toContain("Marcadores")

      media.mockReturnValue({ matches: false } as MediaQueryList)
      component.updateMobile()
      fixture.detectChanges()
      expect(inHeader().length).toBe(3)
    })

    it("moves the search to the menu last of all", () => {
      setWidths(1200, 1190)

      expect(inHeader()).toEqual([])
      expect(menuEntries()).toContain("Pesquisar")
    })

    it("keeps auto-scroll in the menu, disabled while the audio player is on", () => {
      expect(
        fixture.nativeElement.querySelector(".autoScrollButton"),
      ).toBeNull()
      fixture.componentRef.setInput("listening", true)
      setWidths(1200, 200)
      menuEntries()
      const entry = Array.from(
        document.querySelectorAll(".mat-mdc-menu-item"),
      ).find((item) => item.textContent?.includes("deslocamento automático"))
      expect(
        entry?.hasAttribute("disabled") || entry?.getAttribute("aria-disabled"),
      ).toBeTruthy()
    })

    it("dots the +365 button, and says so, when today's episode is unread", () => {
      setWidths(1200, 200)
      const button = () =>
        fixture.nativeElement.querySelector(".podcastButton") as HTMLElement
      expect(button().querySelector(".badge-dot")).toBeNull()
      expect(button().getAttribute("aria-label")).toBe(
        "+365: ler um pouco por dia",
      )

      const plan = TestBed.inject(Mais365Service)
      plan.done.set([1])
      plan.doneOn.set({ 1: "2000-01-01" })
      fixture.detectChanges()

      expect(button().querySelector(".badge-dot")).toBeTruthy()
      expect(button().getAttribute("aria-label")).toBe(
        "+365: ler um pouco por dia, por ler hoje",
      )
    })

    // Owner: a shining star on the button while the plan is up to date.
    it("lights the +365 star, and says so, with the days read up to today", () => {
      setWidths(1200, 200)
      const button = () =>
        fixture.nativeElement.querySelector(".podcastButton") as HTMLElement
      expect(button().classList).not.toContain("up-to-date")

      const plan = TestBed.inject(Mais365Service)
      plan.days.set([planDay(1), planDay(2)])
      plan.done.set([1])
      plan.doneOn.set({ 1: plan.clockDay() })
      fixture.detectChanges()

      expect(button().classList).toContain("up-to-date")
      expect(button().querySelector(".badge-dot")).toBeNull()
      expect(button().getAttribute("aria-label")).toBe(
        "+365: ler um pouco por dia, leituras em dia",
      )

      // The next day, its episode is due.
      plan.clockDay.set("2999-01-01")
      fixture.detectChanges()
      expect(button().classList).not.toContain("up-to-date")
    })

    it("lights the menu's +365 star when the button has no room", () => {
      const plan = TestBed.inject(Mais365Service)
      plan.days.set([planDay(1)])
      plan.done.set([1])
      plan.doneOn.set({ 1: plan.clockDay() })
      setWidths(1200, 1190)

      expect(menuEntries()).toContain("leituras em dia")
      expect(document.querySelector(".plan-star.lit")).toBeTruthy()
    })

    it("shows no dot when the reader turned it off", () => {
      const plan = TestBed.inject(Mais365Service)
      plan.done.set([1])
      plan.doneOn.set({ 1: "2000-01-01" })
      plan.setBadge(false)
      setWidths(1200, 200)

      expect(fixture.nativeElement.querySelector(".badge-dot")).toBeNull()
      plan.setBadge(true)
    })

    // Owner: the button only while there is something to do; the menu keeps the way in.
    it("moves +365 into the menu once today's reading is done, others behind", () => {
      setWidths(1200, 200)
      const plan = TestBed.inject(Mais365Service)
      plan.done.set([1])
      plan.doneOn.set({ 1: plan.clockDay() })
      fixture.detectChanges()

      expect(fixture.nativeElement.querySelector(".podcastButton")).toBeNull()
      expect(menuEntries()).toContain("+365")
    })

    it("dots the menu's +365 entry when the button has no room", () => {
      const plan = TestBed.inject(Mais365Service)
      plan.done.set([1])
      plan.doneOn.set({ 1: "2000-01-01" })
      setWidths(1200, 1190)

      menuEntries()
      expect(
        document.querySelector(".mat-mdc-menu-panel .menu-badge"),
      ).toBeTruthy()
    })
  })

  describe("the headphones button", () => {
    const button = (): HTMLButtonElement | null =>
      fixture.nativeElement.querySelector(".listenButton")
    const listening = (value: boolean | null): void => {
      fixture.componentRef.setInput("listening", value)
      fixture.detectChanges()
    }

    it("shows only where the chapter has audio", () => {
      listening(null)
      expect(button()).toBeNull()

      listening(false)
      expect(button()).toBeTruthy()
    })

    it("is left out on the app's own pages", () => {
      fixture.componentRef.setInput("book", {
        ...component.book(),
        id: "about",
      })
      listening(false)

      expect(button()).toBeNull()
    })

    it("offers the player, and its closing once open", () => {
      listening(false)
      expect(button()?.getAttribute("aria-label")).toBe("Ouvir este capítulo")

      listening(true)
      // Owner: it stays, selected, and closes the player.
      expect(button()?.getAttribute("aria-label")).toBe("Fechar o leitor")
      expect(button()?.classList).toContain("listening")
    })

    // Playtest: only the icon's fill changed, the button the same.
    it("shows the selected player on a disc of its own, aria-pressed unused", () => {
      listening(false)
      const rest = getComputedStyle(button() as Element).backgroundImage
      listening(true)
      expect(getComputedStyle(button() as Element).backgroundImage).not.toBe(
        rest,
      )
      expect(button()?.hasAttribute("aria-pressed")).toBe(false)
    })

    it("asks the reader, as the menu's entry does, on a click", () => {
      const listen = vi.fn()
      component.listen.subscribe(listen)
      listening(false)

      button()?.click()

      expect(listen).toHaveBeenCalledTimes(1)
    })
  })

  it("keeps the search button while offline", () => {
    isOfflineSubject.next(true)
    fixture.detectChanges()

    expect(fixture.nativeElement.querySelector(".searchButton")).toBeTruthy()
  })

  // The onboarding rings these while its steps name them (OnboardingStep.highlight).
  it("marks the buttons the onboarding points to", () => {
    const host: HTMLElement = fixture.nativeElement
    // The text button, or the menu without one (see the widths' specs).
    expect(host.querySelectorAll('[data-tour="text"]').length).toBe(1)
    expect(host.querySelector('[data-tour="search"]')?.ariaLabel).toBe(
      "Pesquisar",
    )
    expect(
      host.querySelector('[data-tour="passage"]')?.querySelectorAll("button")
        .length,
    ).toBeGreaterThan(0)
  })

  it("should open the report problem dialog from the menu", () => {
    fixture.componentRef.setInput("chapterNumber", 3)

    component.openReportProblem()

    expect(dialogSpy.open).toHaveBeenCalledWith(ReportProblemComponent, {
      data: { book: component.book(), chapter: 3 },
      ariaModal: true,
      restoreFocus: MENU_BUTTON,
      width: "90%",
      maxWidth: "500px",
    })
  })

  // Chapter 0 is the introduction; a falsy check used to swallow it.
  it("should open the report problem dialog for an introduction", () => {
    fixture.componentRef.setInput("chapterNumber", 0)

    component.openReportProblem()

    expect(dialogSpy.open).toHaveBeenCalledWith(ReportProblemComponent, {
      data: { book: component.book(), chapter: 0 },
      ariaModal: true,
      restoreFocus: MENU_BUTTON,
      width: "90%",
      maxWidth: "500px",
    })
  })

  it("should not open the report problem dialog when chapter context is missing", () => {
    fixture.componentRef.setInput(
      "chapterNumber",
      undefined as unknown as number,
    )
    component.openReportProblem()

    expect(dialogSpy.open).not.toHaveBeenCalled()
  })

  // The menu's «As minhas notas».
  it("goes to the reader's notes from the menu", () => {
    component.openMyNotes()

    expect(routerSpy.navigate).toHaveBeenCalledWith(["/notas"])
  })

  describe("study mode's entry in the menu", () => {
    let study: StudyModeService

    /** The window as wide as study mode needs, or not: the service measures a real one. */
    const setWindow = (wide: boolean) =>
      (study as unknown as { wide: { set: (wide: boolean) => void } }).wide.set(
        wide,
      )
    const render = () => {
      ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
      fixture.detectChanges()
    }
    const setBook = (id: string) => {
      fixture.componentRef.setInput("book", {
        id,
        name: id,
        shortName: id,
        abrv: id,
        chapterCount: 50,
      })
      render()
    }

    beforeEach(() => {
      localStorage.removeItem("studyMode")
      study = TestBed.inject(StudyModeService)
    })

    afterEach(() => {
      localStorage.removeItem("studyMode")
    })

    // Nothing to offer below 1024 px, and in the apps the service never says it can.
    it("is not offered where study mode cannot be shown", () => {
      setWindow(false)
      render()

      expect(component.studyModeItem).toBeNull()
    })

    it("offers the way in, then the way back out", () => {
      setWindow(true)
      render()
      expect(component.studyModeItem).toBe("off")

      study.setEnabled(true)
      render()
      expect(component.studyModeItem).toBe("on")
    })

    // The About page and the index have no study layout.
    it("is not offered on the About page, the index or +365", () => {
      setWindow(true)

      setBook("about")
      expect(component.studyModeItem).toBeNull()

      setBook("indice/amor")
      expect(component.studyModeItem).toBeNull()

      setBook("mais365")
      expect(component.studyModeItem).toBeNull()
    })

    // Its code loads with the first look at the list, not with the page.
    it("opens the list of study mode's keys", async () => {
      component.openShortcuts()

      await vi.waitFor(() => expect(dialogSpy.open).toHaveBeenCalled())
      expect(dialogSpy.open.mock.lastCall?.[0]).toBe(StudyShortcutsComponent)
    })

    it("turns study mode on from the menu and counts it", () => {
      setWindow(true)

      component.onToggleStudyMode()

      expect(study.enabled()).toBe(true)
      expect(analyticsServiceSpy.track).toHaveBeenCalledWith(
        "study_mode_toggle",
        expect.objectContaining({ enabled: true, book: "gen" }),
      )
    })

    // Its one row has no header buttons; the menu left +365 out all the same.
    it("lists +365 in the menu in study mode", () => {
      ;(
        component as unknown as { toolbarWidth: { set(n: number): void } }
      ).toolbarWidth.set(1400)
      study.layoutDrawn.set(true)
      render()
      fixture.debugElement
        .query(By.css(".menuButton"))
        .injector.get(MatMenuTrigger)
        .openMenu()
      fixture.detectChanges()
      expect(
        document.querySelector(".mat-mdc-menu-panel")?.textContent,
      ).toContain("+365")
    })

    // The toolbar back from study mode is new elements, unwatched till re-measured.
    it("measures the toolbar again once study mode is left", async () => {
      const width = () =>
        (component as unknown as { toolbarWidth: () => number }).toolbarWidth()
      study.layoutDrawn.set(true)
      render()
      study.layoutDrawn.set(false)
      render()
      await fixture.whenStable()
      const bar = fixture.nativeElement.querySelector("mat-toolbar")
      bar.style.width = "333px"
      await vi.waitFor(() => expect(width()).toBe(333))
    })

    // The toolbar's own search and book chip give way to the one row.
    it("swaps the toolbar for the one-row chrome once the layout is drawn", () => {
      const toolbar = () => fixture.nativeElement.querySelector("mat-toolbar")
      const chrome = () => fixture.nativeElement.querySelector(".study-chrome")
      expect(toolbar()).not.toBeNull()

      study.layoutDrawn.set(true)
      render()

      expect(toolbar()).toBeNull()
      expect(chrome()).not.toBeNull()
      expect(chrome().querySelector(".menuButton")).not.toBeNull()
    })

    // The toolbar's pinning offset still moved it, half out of the bar.
    it("keeps the menu button where the one row puts it", () => {
      study.layoutDrawn.set(true)
      render()
      const top = (selector: string) =>
        fixture.nativeElement.querySelector(selector).getBoundingClientRect()
          .top

      expect(top(".study-chrome .menuButton")).toBe(top(".chrome-lead"))
    })

    // The reader's floating arrows are not in this layout: the chrome row has them.
    describe("the chapter steps in the one-row chrome", () => {
      const step = (which: "prev" | "next") =>
        fixture.nativeElement.querySelector(
          `.study-chrome .chrome-step.${which}-chapter`,
        ) as HTMLButtonElement

      beforeEach(() => {
        study.layoutDrawn.set(true)
        fixture.componentRef.setInput("canGoPrevious", true)
        fixture.componentRef.setInput("canGoNext", true)
        render()
      })

      it("names the steps and asks the reader for them", () => {
        const previous = vi.fn()
        const next = vi.fn()
        component.previous.subscribe(previous)
        component.next.subscribe(next)

        expect(step("prev").getAttribute("aria-label")).toBe(
          "Capítulo anterior",
        )
        expect(step("next").getAttribute("aria-label")).toBe(
          "Capítulo seguinte",
        )
        step("prev").click()
        step("next").click()

        expect(previous).toHaveBeenCalledTimes(1)
        expect(next).toHaveBeenCalledTimes(1)
      })

      // The way in to the chapter's audio, and out of it: the player has no ✕.
      it("has the 🎧 where the chapter has audio, and leaves it off the menu", () => {
        const listen = vi.fn()
        component.listen.subscribe(listen)
        const button = () =>
          fixture.nativeElement.querySelector(
            ".study-chrome .listenButton",
          ) as HTMLButtonElement | null
        expect(button()).toBeNull()

        fixture.componentRef.setInput("listening", false)
        render()
        expect(button()?.getAttribute("aria-label")).toBe("Ouvir este capítulo")
        const rest = getComputedStyle(button() as Element).backgroundImage
        button()?.click()
        expect(listen).toHaveBeenCalledTimes(1)

        fixture.componentRef.setInput("listening", true)
        render()
        expect(button()?.getAttribute("aria-label")).toBe("Fechar o leitor")
        expect(getComputedStyle(button() as Element).backgroundImage).not.toBe(
          rest,
        )
        fixture.nativeElement.querySelector(".study-chrome .menuButton").click()
        render()
        const panel = document.querySelector(".mat-mdc-menu-panel")
        expect(panel?.textContent).toContain("Pesquisar")
        expect(panel?.textContent).not.toContain("Fechar o leitor")
      })

      it("is off at the Bible's ends", () => {
        fixture.componentRef.setInput("canGoPrevious", false)
        render()
        expect(step("prev").disabled).toBe(true)
        expect(step("next").disabled).toBe(false)

        fixture.componentRef.setInput("canGoPrevious", true)
        fixture.componentRef.setInput("canGoNext", false)
        render()
        expect(step("prev").disabled).toBe(false)
        expect(step("next").disabled).toBe(true)
      })

      // The one page whose top bar was not the header's brown.
      it.each([false, true])(
        "is brown with cream, as the header (dark: %s)",
        (dark) => {
          const chrome = fixture.nativeElement.querySelector(
            ".study-chrome",
          ) as HTMLElement
          const middle = chrome.querySelector(".chrome-middle") as HTMLElement
          // What the trail puts there: a link and the page's heading.
          const link = middle.appendChild(document.createElement("a"))
          const heading = middle.appendChild(document.createElement("h1"))
          link.href = "/"
          step("next").style.transition = "none"

          inLook({ dark }, () => {
            const fill = getComputedStyle(chrome).backgroundColor
            expect(fill).toBe("rgb(84, 61, 39)")
            expect(getComputedStyle(chrome).borderBottomWidth).toBe("0px")
            for (const element of [
              link,
              heading,
              step("prev"),
              chrome.querySelector(".menuButton") as HTMLElement,
            ]) {
              expect(
                contrastRatio(getComputedStyle(element).color, fill),
              ).toBeGreaterThanOrEqual(4.5)
            }
            step("next").focus()
            expect(getComputedStyle(step("next")).outlineColor).toBe(
              "rgb(250, 235, 215)",
            )

            fixture.componentRef.setInput("canGoNext", false)
            render()
            const off = getComputedStyle(step("next"))
            expect(off.opacity).toBe("1")
            expect(off.color).not.toBe(getComputedStyle(step("prev")).color)
            expect(contrastRatio(off.color, fill, fill)).toBeGreaterThanOrEqual(
              3,
            )
            fixture.componentRef.setInput("canGoNext", true)
            render()
          })
        },
      )

      it("outlines the menu and the steps, a step that is off more faintly", () => {
        expectOutlined(
          fixture.nativeElement.querySelector(".study-chrome .menuButton"),
        )
        expectOutlined(step("prev"))
        expectOutlined(step("next"))
        fixture.componentRef.setInput("canGoNext", false)
        render()
        const colour = (button: HTMLElement) =>
          getComputedStyle(button, "::after").borderTopColor
        expect(colour(step("next"))).not.toBe(colour(step("prev")))
      })

      it("has 44px targets, the menu's too", () => {
        for (const button of [
          step("next"),
          fixture.nativeElement.querySelector(".study-chrome .menuButton"),
        ]) {
          const box = button.getBoundingClientRect()
          expect(box.width).toBeGreaterThanOrEqual(44)
          expect(box.height).toBeGreaterThanOrEqual(44)
        }
      })
    })
  })

  // The toolbar and the one-row chrome each draw their own menu button: the
  // swap destroyed the one the reader was on, and the focus fell to the page.
  describe("the focus across the swap of chrome", () => {
    let study: StudyModeService
    const menuButton = () =>
      fixture.nativeElement.querySelector(MENU_BUTTON) as HTMLElement
    const swapTo = async (drawn: boolean) => {
      study.layoutDrawn.set(drawn)
      ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
      fixture.detectChanges()
      await fixture.whenStable()
      TestBed.tick()
    }

    beforeEach(() => {
      study = TestBed.inject(StudyModeService)
    })

    it("goes to the new menu button after Modo de estudo is chosen", async () => {
      const toolbarButton = menuButton()
      toolbarButton.focus()
      component.onToggleStudyMode()
      // The layout's chunk is still on its way: the toolbar is what is drawn.
      await swapTo(false)
      expect(document.activeElement).toBe(toolbarButton)

      await swapTo(true)

      expect(menuButton()).not.toBe(toolbarButton)
      expect(menuButton().closest(".study-chrome")).not.toBeNull()
      // Its chrome is brown, as the toolbar: the same cream ring.
      expect(getComputedStyle(menuButton()).outlineColor).toBe(
        "rgb(250, 235, 215)",
      )
      expect(document.activeElement).toBe(menuButton())
    })

    // The window narrowed with the menu open: it closed with its button.
    it("goes to the new menu button when the layout goes with the menu open", async () => {
      await swapTo(true)
      // Inside the chrome, so that it goes with it, as the menu does with its button.
      const panel = fixture.nativeElement
        .querySelector(".study-chrome")
        .appendChild(document.createElement("div"))
      panel.className = "mat-mdc-menu-panel"
      panel.appendChild(document.createElement("button")).focus()
      expect(document.activeElement?.closest(".mat-mdc-menu-panel")).toBe(panel)

      await swapTo(false)

      expect(menuButton().closest("mat-toolbar")).not.toBeNull()
      expect(document.activeElement).toBe(menuButton())
    })

    // A reader who is typing a search is not taken off it by a window resize.
    it("leaves the focus where the reader has it, away from the menu", async () => {
      const search = fixture.nativeElement.querySelector(
        ".searchButton",
      ) as HTMLElement
      search.focus()

      await swapTo(true)
      expect(document.activeElement).not.toBe(menuButton())
    })
  })

  describe("Android back button", () => {
    const menuTrigger = () =>
      fixture.debugElement
        .query(By.directive(MatMenuTrigger))
        .injector.get(MatMenuTrigger)

    it("closes the open header menu", () => {
      const trigger = menuTrigger()
      trigger.openMenu()
      expect(trigger.menuOpen).toBe(true)

      expect(TestBed.inject(BackButtonService).closeTopmost()).toBe(true)
      expect(trigger.menuOpen).toBe(false)
    })

    // The sheet was an unnamed dialog, and not marked modal.
    it("names the bookmark sheet, as a modal dialog", () => {
      fixture.componentRef.setInput("chapterNumber", 1)
      component.openBookmarkSelector()

      expect(bottomSheetSpy.open.mock.lastCall?.[1]).toEqual(
        expect.objectContaining({ ariaLabel: "Marcadores", ariaModal: true }),
      )
    })

    it("tells the open bookmark sheet of a page turn", () => {
      const turnTo = vi.fn()
      bookmarkSheetRef.instance = { turnTo }
      fixture.componentRef.setInput("chapterNumber", 1)
      fixture.detectChanges()
      component.openBookmarkSelector()

      fixture.componentRef.setInput("chapterNumber", 2)
      fixture.detectChanges()

      expect(turnTo).toHaveBeenLastCalledWith(expect.any(String), 2)
    })

    it("dismisses the bookmark sheet it opened", () => {
      // The service wraps the ref's dismiss to hear every way it closes.
      const { dismiss } = bookmarkSheetRef
      fixture.componentRef.setInput("chapterNumber", 1)
      component.openBookmarkSelector()

      expect(TestBed.inject(BackButtonService).closeTopmost()).toBe(true)
      expect(dismiss).toHaveBeenCalled()

      bookmarkSheetDismissed.next()
      expect(TestBed.inject(BackButtonService).closeTopmost()).toBe(false)
    })

    it("leaves the back press alone when the menu is closed", () => {
      expect(menuTrigger().menuOpen).toBe(false)
      expect(TestBed.inject(BackButtonService).closeTopmost()).toBe(false)
    })

    it("stops handling the back press once destroyed", () => {
      menuTrigger().openMenu()
      fixture.destroy()

      expect(TestBed.inject(BackButtonService).closeTopmost()).toBe(false)
    })

    // The website's Back left the page and closed the menu on the way.
    it("closes the open menu on the browser's Back, on the website", async () => {
      vi.useFakeTimers()
      Object.assign(routerSpy, {
        events: new Subject(),
        currentNavigation: () => null,
      })
      TestBed.inject(BackButtonService).closeOnBrowserBack()
      const trigger = menuTrigger()
      const popped = () =>
        new Promise((resolve) =>
          window.addEventListener("popstate", resolve, { once: true }),
        )

      trigger.openMenu()
      await vi.advanceTimersByTimeAsync(1)
      expect(window.history.state?.appPanel).toBe(true)

      const back = popped()
      window.history.back()
      await back
      expect(trigger.menuOpen).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(window.history.state?.appPanel).not.toBe(true)
    })
  })

  describe("the app's store in the menu", () => {
    const play: StoreLink = {
      store: "play",
      url: "https://play.google.com/store/apps/details?id=org.capuchinhos.biblia",
      badge: "imgs/badges/google-play-pt.png",
      label: "Obter no Google Play",
      newApp: "Nova aplicação no Google Play",
    }

    const openMenu = () => {
      fixture.debugElement
        .query(By.directive(MatMenuTrigger))
        .injector.get(MatMenuTrigger)
        .openMenu()
      fixture.detectChanges()
    }

    const recreate = () => {
      fixture = TestBed.createComponent(HeaderComponent)
      component = fixture.componentInstance
      fixture.componentRef.setInput("book", {
        id: "gen",
        name: "Genesis",
        shortName: "",
        abrv: "",
        chapterCount: 50,
      })
      fixture.componentRef.setInput("chapterNumber", 1)
      fixture.detectChanges()
    }

    const offerInstall = () => {
      window.dispatchEvent(
        Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
          prompt: vi.fn(),
          userChoice: Promise.resolve({
            outcome: "dismissed",
            platform: "web",
          }),
        }),
      )
      fixture.detectChanges()
    }

    it("is left out where the device has no store app", () => {
      openMenu()

      expect(appPromoSpy.deviceStore).toHaveBeenCalledWith("menu")
      expect(document.querySelector(".app-store-link")).toBeNull()
      expect(appPromoSpy.markSeen).not.toHaveBeenCalled()
    })

    it("takes its words from the promo, which says what's new inside the installed website", () => {
      appPromoSpy.deviceStore.mockReturnValue(play)
      appPromoSpy.menuLabel.mockReturnValue("Nova aplicação no Google Play")
      recreate()
      openMenu()

      expect(appPromoSpy.menuLabel).toHaveBeenCalledWith(play)
      expect(document.querySelector(".app-store-link")?.textContent).toContain(
        "Nova aplicação no Google Play",
      )
    })

    it("says what's new as soon as the website is installed, without a reload", () => {
      appPromoSpy.deviceStore.mockReturnValue(play)
      recreate()
      offerInstall()
      openMenu()
      const label = () => document.querySelector(".app-store-link")?.textContent
      expect(label()).toContain("Instalar a aplicação")

      appPromoSpy.menuLabel.mockReturnValue("Nova aplicação no Google Play")
      window.dispatchEvent(new Event("appinstalled"))
      fixture.detectChanges()

      expect(label()).toContain("Nova aplicação no Google Play")
    })

    it("stands in for the browser's install entry, which would read almost the same", () => {
      appPromoSpy.deviceStore.mockReturnValue(play)
      recreate()
      offerInstall()
      openMenu()

      expect(
        fixture.debugElement
          .query(By.directive(ReaderMenuComponent))
          .componentInstance.canInstall(),
      ).toBe(true)
      expect(document.querySelector(".app-store-link")).not.toBeNull()
      const items = Array.from(
        document.querySelectorAll(".mat-mdc-menu-panel .mat-mdc-menu-item"),
      ).map((item) => item.textContent)
      expect(items.some((text) => text?.includes("Instalar a app"))).toBe(false)
    })

    it("counts as the prompt once the open menu shows it", () => {
      appPromoSpy.deviceStore.mockReturnValue(play)
      recreate()
      expect(appPromoSpy.markSeen).not.toHaveBeenCalled()

      openMenu()

      expect(appPromoSpy.markSeen).toHaveBeenCalled()
    })

    it("links straight to the store, just below the help", () => {
      appPromoSpy.deviceStore.mockReturnValue(play)
      recreate()
      openMenu()

      const link = document.querySelector<HTMLAnchorElement>(".app-store-link")
      expect(link?.textContent).toContain("Instalar a aplicação")
      expect(link?.getAttribute("href")).toBe(play.url)
      expect(link?.target).toBe("_blank")
      expect(link?.previousElementSibling?.textContent).toContain(
        "Como usar a app",
      )
    })

    it("counts a tap", () => {
      appPromoSpy.deviceStore.mockReturnValue(play)
      recreate()
      openMenu()

      const link = document.querySelector<HTMLAnchorElement>(
        ".app-store-link",
      ) as HTMLAnchorElement
      // Keep the test page where it is.
      link.addEventListener("click", (event) => event.preventDefault())
      link.click()

      expect(appPromoSpy.trackStoreOpen).toHaveBeenCalledWith(play, "menu")
    })
  })

  describe("installing from the menu", () => {
    const openMenu = async () => {
      await fixture.whenStable()
      fixture.debugElement
        .query(By.directive(MatMenuTrigger))
        .injector.get(MatMenuTrigger)
        .openMenu()
      fixture.detectChanges()
    }

    const installItem = () =>
      Array.from(
        document.querySelectorAll<HTMLElement>(
          ".mat-mdc-menu-panel .mat-mdc-menu-item",
        ),
      ).find((item) => item.textContent?.includes("Instalar a app"))

    const offerInstall = (outcome: "accepted" | "dismissed") => {
      const prompt = vi.fn().mockResolvedValue(undefined)
      window.dispatchEvent(
        Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
          prompt,
          userChoice: Promise.resolve({ outcome, platform: "web" }),
        }),
      )
      fixture.detectChanges()
      return prompt
    }

    it("appears only while the browser offers the install, even with the menu open", async () => {
      await openMenu()
      expect(installItem()).toBeUndefined()

      offerInstall("dismissed")
      expect(installItem()).toBeDefined()

      window.dispatchEvent(new Event("appinstalled"))
      fixture.detectChanges()
      expect(installItem()).toBeUndefined()
    })

    it("runs the browser's prompt, reports the outcome and goes away", async () => {
      const prompt = offerInstall("accepted")
      await openMenu()

      installItem()?.click()
      await fixture.whenStable()
      fixture.detectChanges()

      expect(prompt).toHaveBeenCalledTimes(1)
      expect(analyticsServiceSpy.track).toHaveBeenCalledWith(
        "pwa_install_prompt",
        expect.objectContaining({ outcome: "accepted" }),
      )
      expect(installItem()).toBeUndefined()
    })

    it("comes back when the browser offers again after a refusal", async () => {
      offerInstall("dismissed")
      await openMenu()
      installItem()?.click()
      await fixture.whenStable()

      expect(analyticsServiceSpy.track).toHaveBeenCalledWith(
        "pwa_install_prompt",
        expect.objectContaining({ outcome: "dismissed" }),
      )

      offerInstall("dismissed")
      await openMenu()

      expect(installItem()).toBeDefined()
    })
  })

  describe("the version in the menu", () => {
    const openMenu = async () => {
      await fixture.whenStable()
      fixture.debugElement
        .query(By.directive(MatMenuTrigger))
        .injector.get(MatMenuTrigger)
        .openMenu()
      fixture.detectChanges()
    }

    const text = () =>
      document
        .querySelector(".menu-version")
        ?.textContent?.replace(/\s+/g, " ")
        .trim()

    it("is small print right under the privacy policy: the release, then the bundle's id", async () => {
      await openMenu()

      const version = document.querySelector(".menu-version")
      expect(text()).toBe("1.2.3 · 20261016-120000Z")
      expect(version?.previousElementSibling?.getAttribute("href")).toBe(
        PRIVACY_POLICY_URL,
      )
      expect(version?.nextElementSibling).toBeNull()
    })

    it("follows the tutorial with About, the problem report and the privacy policy", async () => {
      await openMenu()

      const labels = Array.from(
        document.querySelectorAll(".mat-mdc-menu-panel .mat-mdc-menu-item"),
      )
        .map((item) => {
          // The labels alone, without the icons' ligature names.
          const label = item.cloneNode(true) as HTMLElement
          for (const icon of Array.from(label.querySelectorAll("mat-icon"))) {
            icon.remove()
          }
          return label.textContent?.replace(/\s+/g, " ").trim() ?? ""
        })
        .filter(Boolean)
      expect(labels.slice(-4)).toEqual([
        "Como usar a app",
        "Sobre a Bíblia",
        "Reportar erro",
        "Política de Privacidade",
      ])
    })

    it("stays on one line, as in the iOS menu", async () => {
      await openMenu()

      const version = document.querySelector(".menu-version") as HTMLElement
      expect(version.children.length).toBe(0)
      expect(getComputedStyle(version).whiteSpace).toBe("nowrap")
    })

    // Faded with opacity, it was 4.3:1 on the light menu.
    it.each([false, true])(
      "is readable small print (dark: %s)",
      async (dark) => {
        await openMenu()

        inLook({ dark }, () => {
          const version = document.querySelector(".menu-version") as HTMLElement
          const panel = version.closest(".mat-mdc-menu-panel") as HTMLElement
          const { color, opacity } = getComputedStyle(version)
          expect(opacity).toBe("1")
          expect(
            contrastRatio(color, getComputedStyle(panel).backgroundColor),
          ).toBeGreaterThanOrEqual(4.5)
        })
      },
    )

    it("labels the bundle's id where there are no releases", async () => {
      buildVersionSpy.getDisplayVersion.mockResolvedValue({
        release: null,
        build: "20261016-120000Z",
      })
      fixture = TestBed.createComponent(HeaderComponent)
      fixture.componentRef.setInput("book", component.book())
      fixture.componentRef.setInput("chapterNumber", 1)
      fixture.detectChanges()
      await openMenu()

      expect(text()).toBe("Versão 20261016-120000Z")
    })

    it("is left out until the version is known", async () => {
      buildVersionSpy.getDisplayVersion.mockReturnValue(new Promise(() => {}))
      fixture = TestBed.createComponent(HeaderComponent)
      fixture.componentRef.setInput("book", component.book())
      fixture.componentRef.setInput("chapterNumber", 1)
      fixture.detectChanges()
      fixture.debugElement
        .query(By.directive(MatMenuTrigger))
        .injector.get(MatMenuTrigger)
        .openMenu()
      fixture.detectChanges()

      expect(document.querySelector(".menu-version")).toBeNull()
    })
  })

  // The index has no pages to turn nor text to scroll by itself.
  describe("the menu on the Índice Bíblico-Pastoral", () => {
    const openMenuOn = async (id: string) => {
      fixture = TestBed.createComponent(HeaderComponent)
      fixture.componentRef.setInput("book", {
        id,
        name: id,
        shortName: id,
        abrv: id,
        chapterCount: 50,
      })
      fixture.componentRef.setInput("chapterNumber", 1)
      fixture.componentRef.setInput("viewMode", "scrolling")
      fixture.detectChanges()
      await fixture.whenStable()
      fixture.detectChanges()
      fixture.debugElement
        .query(By.css(".menuButton"))
        .injector.get(MatMenuTrigger)
        .openMenu()
      fixture.detectChanges()
    }

    /** What «Texto e aparência» is given to offer. */
    const sheetData = () => {
      Array.from(document.querySelectorAll<HTMLElement>(".mat-mdc-menu-item"))
        .find((item) => item.textContent?.includes("Texto e aparência"))
        ?.click()
      return bottomSheetSpy.open.mock.lastCall?.[1]?.data as TextThemeSheetData
    }
    const autoScrollItem = () =>
      Array.from(
        document.querySelectorAll(".mat-mdc-menu-panel .mat-mdc-menu-item"),
      ).find((item) => item.textContent?.includes("deslocamento automático"))

    it("offers neither the view mode nor auto-scroll on a theme", async () => {
      await openMenuOn("indice/amor")

      expect(sheetData().viewMode()).toBeNull()
      expect(autoScrollItem()).toBeUndefined()
    })

    // The theme's text is justified or ragged like a chapter's: the choice stays.
    it("still offers the justified/ragged choice on a theme", async () => {
      await openMenuOn("indice/amor")

      expect(sheetData().alignment).toBe(true)
    })

    it("offers both on a book", async () => {
      await openMenuOn("gen")

      expect(sheetData().viewMode()).not.toBeNull()
      expect(autoScrollItem()).toBeDefined()
    })

    it("reports a problem on the theme open", async () => {
      await openMenuOn("indice/amor")
      component = fixture.componentInstance

      component.openReportProblem()

      expect(dialogSpy.open.mock.lastCall?.[1]?.data).toEqual({
        book: expect.objectContaining({
          id: "indice/amor",
          shortName: "Amor",
        }),
        chapter: 1,
      })
    })

    it("reports the index itself by its own name", async () => {
      await openMenuOn("indice")
      component = fixture.componentInstance

      component.openReportProblem()

      expect(dialogSpy.open.mock.lastCall?.[1]?.data).toEqual({
        book: expect.objectContaining({ shortName: "Índice" }),
        chapter: 1,
      })
    })

    it("hangs and finds its ribbon on the theme open", async () => {
      bookmarkServiceSpy.getBookmark.mockClear()
      await openMenuOn("indice/amor")
      component = fixture.componentInstance

      expect(bookmarkServiceSpy.getBookmark).toHaveBeenCalledWith(
        "indice/amor",
        1,
      )
      component.openBookmarkSelector()

      expect(bottomSheetSpy.open.mock.lastCall?.[1]?.data).toEqual({
        bookId: "indice/amor",
        chapter: 1,
      })
    })

    it("shares the words the reader gives it, else the index's name", async () => {
      await openMenuOn("indice/amor")
      component = fixture.componentInstance
      expect(component.shareText()).toBe("indice/amor")

      fixture.componentRef.setInput(
        "indexShareText",
        "Ler Amor no Índice Bíblico-Pastoral.",
      )

      expect(component.shareText()).toBe("Ler Amor no Índice Bíblico-Pastoral.")
    })
  })

  // The look of the text and the theme is one entry of the menu, opening a sheet.
  describe("«Texto e aparência» in the menu", () => {
    const trigger = () =>
      fixture.debugElement
        .query(By.css(".menuButton"))
        .injector.get(MatMenuTrigger)
    const openEntry = () => {
      trigger().openMenu()
      fixture.detectChanges()
      const entry = Array.from(
        document.querySelectorAll<HTMLButtonElement>(".mat-mdc-menu-item"),
      ).find((item) => item.textContent?.includes("Texto e aparência"))
      entry?.click()
      return entry
    }

    it("opens a sheet that gives the focus back to the Menu button", () => {
      const entry = openEntry()

      expect(entry?.textContent).toContain("Automático")
      const [component, config] = bottomSheetSpy.open.mock.lastCall ?? []
      expect(component).toBe(TextThemeSheetComponent)
      expect(config?.restoreFocus).toBe(".menuButton")
    })

    it("hands the sheet's size choices to the header's own outputs", () => {
      const increased = vi.fn()
      const decreased = vi.fn()
      fixture.componentInstance.increaseFontSizeEvent.subscribe(increased)
      fixture.componentInstance.decreaseFontSizeEvent.subscribe(decreased)
      openEntry()
      const data = bottomSheetSpy.open.mock.lastCall?.[1]
        ?.data as TextThemeSheetData

      data.increaseFontSize()
      data.decreaseFontSize()

      expect(increased).toHaveBeenCalledTimes(1)
      expect(decreased).toHaveBeenCalledTimes(1)
    })

    describe("text alignment", () => {
      afterEach(() => {
        localStorage.removeItem("raggedText")
        document.documentElement.classList.remove("ragged-text")
      })

      // At 480.4px innerWidth reads 480 while the stylesheets' query no longer
      // matches, so the phone's ragged default flipped without a native resync.
      it("tells phone from wider by the stylesheets' query, not innerWidth", () => {
        vi.spyOn(window, "matchMedia").mockImplementation(
          (query) =>
            ({ matches: query === "(max-width: 480px)" }) as MediaQueryList,
        )
        component.mobile = false

        component.updateMobile()

        expect(component.mobile).toBe(true)
      })
    })
  })

  // As a ribbon hangs from the page of a printed Bible.
  it("shows the ribbon on the chapter being read", () => {
    bookmarkServiceSpy.getBookmark.mockReturnValue({
      bookId: "gen",
      chapter: 3,
      color: "red",
      timestamp: 1,
    })
    fixture.componentRef.setInput("chapterNumber", 3)
    fixture.detectChanges()

    const ribbon = fixture.nativeElement.querySelector(
      ".chapter-ribbon",
    ) as HTMLElement
    // The dark surfaces' tone: the header is brown in both themes.
    expect(ribbon.style.color).toBe("var(--ribbon-dark-red)")
    expect(chapterButtonName()).toBe(
      "Capítulo 3, marcador vermelho, escolher capítulo",
    )
  })

  const chapterButtonName = () =>
    (
      fixture.nativeElement.querySelectorAll(
        ".bookSelectorButtonContent button",
      )[1] as HTMLElement
    ).getAttribute("aria-label")

  // The chapter's button was named "3" alone.
  describe("the chapter button's name", () => {
    const name = chapterButtonName

    it("says what the number is and what the button does", () => {
      fixture.componentRef.setInput("chapterNumber", 3)
      fixture.detectChanges()

      expect(name()).toBe("Capítulo 3, escolher capítulo")
    })

    it("leaves an introduction its own name", () => {
      fixture.componentRef.setInput("chapterNumber", 0)
      fixture.detectChanges()

      expect(name()).toMatch(/^Intro(dução)?, escolher capítulo$/)
    })
  })

  it("opens the About page from the menu", () => {
    const selected: {
      bookId: string
      chapter?: number
    }[] = []
    component.selectPassage.subscribe((passage) => selected.push(passage))

    component.openAbout()

    expect(selected).toEqual([{ bookId: "about" }])
  })

  it("should open the onboarding wizard from the menu, and close it", () => {
    const trigger = fixture.debugElement
      .query(By.directive(MatMenuTrigger))
      .injector.get(MatMenuTrigger)
    trigger.openMenu()
    fixture.detectChanges()

    Array.from(
      document.querySelectorAll<HTMLElement>(
        ".mat-mdc-menu-panel .mat-mdc-menu-item",
      ),
    )
      .find((item) => item.textContent?.includes("Como usar a app"))
      ?.click()

    // The entry is gone once the wizard closes: the focus goes to the button.
    expect(onboardingServiceSpy.open).toHaveBeenCalledWith("menu", MENU_BUTTON)
    expect(trigger.menuOpen).toBe(false)
  })

  // The focus fell to the page when what the menu opened closed: Material
  // returned it to the menu entry, gone by then.
  it("gives the focus back to the menu button after the bookmarks and reports", () => {
    fixture.componentRef.setInput("chapterNumber", 1)
    component.openBookmarkSelector()
    component.openReportProblem()

    expect(bottomSheetSpy.open.mock.lastCall?.[1]?.restoreFocus).toBe(
      MENU_BUTTON,
    )
    expect(dialogSpy.open.mock.lastCall?.[1]?.restoreFocus).toBe(MENU_BUTTON)
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(MENU_BUTTON),
    ).toBe(
      fixture.debugElement.query(By.directive(MatMenuTrigger)).nativeElement,
    )
  })

  it("should share the page URL as is on the web", async () => {
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(false)
    if (!navigator.share) {
      Object.defineProperty(navigator, "share", {
        value: () => Promise.resolve(),
        configurable: true,
        writable: true,
      })
    }
    const shareSpy = vi.spyOn(navigator, "share").mockResolvedValue(undefined)

    fixture.componentRef.setInput("chapterNumber", 1)
    component.ngOnInit()
    await component.sharePassage()

    expect(shareSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining(window.location.href),
      }),
    )
  })

  // It said «Ler Evangelho de São Mateus 5.» with a range open.
  it("names the passage the shared link opens", async () => {
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(false)
    if (!navigator.share) {
      Object.defineProperty(navigator, "share", {
        value: () => Promise.resolve(),
        configurable: true,
        writable: true,
      })
    }
    const shareSpy = vi.spyOn(navigator, "share").mockResolvedValue(undefined)
    const address = window.location.href
    history.replaceState(history.state, "", "?verseStart=3&verseEnd=12")
    try {
      fixture.componentRef.setInput("book", {
        id: "mat",
        name: "Evangelho de São Mateus",
        shortName: "Mateus",
        abrv: "Mt",
        chapterCount: 28,
      })
      fixture.componentRef.setInput("chapterNumber", 5)
      component.ngOnInit()
      await component.sharePassage()

      expect(shareSpy).toHaveBeenCalledWith({
        title: "Bíblia Sagrada",
        text: `Mateus 5,3-12\n${window.location.href}`,
      })
    } finally {
      history.replaceState(history.state, "", address)
    }
  })

  it("should share using navigator.share on web platforms", async () => {
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(false)

    const shareSpy = vi.fn().mockName("share").mockResolvedValue(undefined)

    if (!navigator.share) {
      Object.defineProperty(navigator, "share", {
        value: () => Promise.resolve(),
        configurable: true,
        writable: true,
      })
    }
    vi.spyOn(navigator, "share").mockImplementation(shareSpy)

    fixture.componentRef.setInput("chapterNumber", 1)
    component.ngOnInit() // Re-init to pickup the web platform
    expect(component.canShare).toBe(true)

    await component.sharePassage()

    expect(shareSpy).toHaveBeenCalled()
  })

  describe("in a native build without the NativeChrome plugin", () => {
    beforeEach(() => {
      vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true)
    })

    it("shares the public URL through navigator.share", async () => {
      const shareSpy = vi.fn().mockName("share").mockResolvedValue(undefined)
      Object.defineProperty(navigator, "share", {
        value: shareSpy,
        configurable: true,
        writable: true,
      })

      fixture.componentRef.setInput("chapterNumber", 1)
      component.ngOnInit()
      expect(component.canShare).toBe(true)

      await component.sharePassage()

      const { pathname, search, hash } = window.location
      expect(shareSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          text: expect.stringContaining(
            `\nhttps://biblia.capuchinhos.org${pathname}${search}${hash}`,
          ),
        }),
      )
    })

    it("offers no share when navigator.share is missing too", () => {
      Object.defineProperty(navigator, "share", {
        value: undefined,
        configurable: true,
        writable: true,
      })

      component.ngOnInit()

      expect(component.canShare).toBe(false)
    })
  })

  describe("about label cycle", () => {
    const aboutBook: Book = {
      id: "about",
      name: "Sobre a Bíblia dos Capuchinhos",
      shortName: "Sobre a Bíblia",
      abrv: "Sobre",
      chapterCount: 1,
    }

    // The Índice Bíblico-Pastoral, or a theme of it, is a page: no chapters.
    it("names the index plainly, with no chapter button", () => {
      fixture.componentRef.setInput("book", {
        id: "indice/amor",
        abrv: "Índice",
        name: "Índice Bíblico-Pastoral",
        shortName: "Índice Bíblico-Pastoral",
        chapterCount: 0,
      })
      fixture.componentRef.setInput("chapterNumber", 1)
      fixture.detectChanges()

      const heading = (fixture.nativeElement as HTMLElement).querySelector(
        "h1",
      ) as HTMLElement
      expect(heading.getAttribute("aria-label")).toBe("Índice Bíblico-Pastoral")
      expect(heading.querySelectorAll("mat-button-toggle").length).toBe(1)
      expect(component.shareText()).toBe("Índice Bíblico-Pastoral")
      fixture.componentRef.setInput("indexShareText", "Ler Amor no Índice.")
      expect(component.shareText()).toBe("Ler Amor no Índice.")
    })

    // On the web the reader hosts the +365 plan under this header: it showed
    // no header at all, on its own page.
    it("names the +365 plan plainly, with no chapter button", () => {
      fixture.componentRef.setInput("book", MAIS365_BOOK)
      fixture.componentRef.setInput("chapterNumber", 1)
      fixture.detectChanges()

      const heading = (fixture.nativeElement as HTMLElement).querySelector(
        "h1",
      ) as HTMLElement
      expect(heading.getAttribute("aria-label")).toBe("+365")
      expect(heading.querySelectorAll("mat-button-toggle").length).toBe(1)
      expect(component.shareText()).toBe("A Bíblia num ano, com o +365.")
      // Its ribbons open from here, but none is laid in it: it led nowhere.
      component.openBookmarkSelector()
      expect(bottomSheetSpy.open.mock.lastCall?.[1]?.data).toEqual({
        bookId: "mais365",
        chapter: 1,
      })
    })

    // The audit's complaint: with two stacked labels crossfading, both stayed
    // in the DOM, so the page h1 read "<title> Escolher Livro" — words no page
    // text repeats.
    it("keeps only the label on screen inside the heading", async () => {
      vi.useFakeTimers()
      fixture.componentRef.setInput("book", aboutBook)
      fixture.detectChanges()

      const heading = (fixture.nativeElement as HTMLElement).querySelector(
        "h1",
      ) as HTMLElement
      expect(
        (fixture.nativeElement as HTMLElement).querySelectorAll(".cycle-text")
          .length,
      ).toBe(1)
      expect(heading.textContent).toContain("Sobre a Bíblia dos Capuchinhos")
      expect(heading.textContent).not.toContain("Escolher Livro")

      // Halfway through a swap the old text is fading but still the only one.
      await vi.advanceTimersByTimeAsync(3500)
      fixture.detectChanges()
      expect(
        (fixture.nativeElement as HTMLElement).querySelectorAll(".cycle-text")
          .length,
      ).toBe(1)

      // Once swapped, the prompt has replaced the title rather than joined it.
      await vi.advanceTimersByTimeAsync(300)
      fixture.detectChanges()
      expect(heading.textContent).toContain("Escolher Livro")
      expect(heading.textContent).not.toContain(
        "Sobre a Bíblia dos Capuchinhos",
      )

      component.ngOnDestroy()
    })

    // The visible label alternates, so the heading's own text cannot be relied
    // on to name the page; the accessible name has to stay put or the only
    // heading on the page ends up announcing the picker instead.
    it("keeps the heading naming the page across a label swap", async () => {
      vi.useFakeTimers()
      fixture.componentRef.setInput("book", aboutBook)
      fixture.detectChanges()

      const heading = (fixture.nativeElement as HTMLElement).querySelector(
        "h1",
      ) as HTMLElement
      expect(heading.getAttribute("aria-label")).toBe(
        "Sobre a Bíblia dos Capuchinhos",
      )

      await vi.advanceTimersByTimeAsync(3500)
      await vi.advanceTimersByTimeAsync(300)
      fixture.detectChanges()

      expect(heading.textContent).toContain("Escolher Livro")
      expect(heading.getAttribute("aria-label")).toBe(
        "Sobre a Bíblia dos Capuchinhos",
      )

      component.ngOnDestroy()
    })

    // The label swap is decorative; announcing each one is noise.
    it("does not announce the label swap", () => {
      fixture.componentRef.setInput("book", aboutBook)
      fixture.detectChanges()

      const element = fixture.nativeElement as HTMLElement
      expect(element.querySelector("[aria-live]")).toBeNull()
    })

    // WCAG 2.5.3: naming the button after the action would drop the book name
    // — the visible label — out of the accessible name entirely.
    it("names the book picker after its visible label", () => {
      component.mobile = false
      fixture.changeDetectorRef.markForCheck()
      fixture.detectChanges()

      const element = fixture.nativeElement as HTMLElement
      // MatButtonToggle forwards aria-label onto its internal button.
      expect(
        element
          .querySelector("mat-button-toggle")
          ?.querySelector("button[aria-label]"),
      ).toBeNull()
      expect(element.querySelector("mat-button-toggle")?.textContent).toContain(
        "Genesis",
      )
    })

    it("fades the label out before swapping its text", async () => {
      vi.useFakeTimers()
      fixture.componentRef.setInput("book", aboutBook)
      fixture.detectChanges()

      const label = () =>
        (fixture.nativeElement as HTMLElement).querySelector(
          ".cycle-text",
        ) as HTMLElement

      expect(label().classList.contains("faded")).toBe(false)

      await vi.advanceTimersByTimeAsync(3500)
      fixture.detectChanges()
      // Fading out, text not yet changed.
      expect(label().classList.contains("faded")).toBe(true)
      expect(label().textContent).toContain("Sobre a Bíblia dos Capuchinhos")

      await vi.advanceTimersByTimeAsync(300)
      fixture.detectChanges()
      expect(label().classList.contains("faded")).toBe(false)

      component.ngOnDestroy()
    })

    it("drops a half-finished swap when the cycle stops", async () => {
      vi.useFakeTimers()
      fixture.componentRef.setInput("book", aboutBook)
      fixture.detectChanges()

      await vi.advanceTimersByTimeAsync(3500) // mid-swap: faded out, waiting to change text
      component.ngOnDestroy()

      // The pending swap must not fire against a torn-down component.
      await vi.advanceTimersByTimeAsync(300)
      expect(component.labelFading).toBe(false)
      expect(component.bookLabelMode).toBe("title")
    })

    it("cycles the about label in the browser", () => {
      const setIntervalSpy = vi.spyOn(window, "setInterval")

      fixture.componentRef.setInput("book", aboutBook)
      component.ngOnChanges({
        book: new SimpleChange(undefined, aboutBook, false),
      })

      expect(setIntervalSpy).toHaveBeenCalled()
      component.ngOnDestroy()
    })

    // window does not exist during prerendering; scheduling the cycle there
    // crashed every server render of "/" (the about/home page).
    it("does not schedule the label cycle while server-rendering", async () => {
      TestBed.resetTestingModule()
      await TestBed.configureTestingModule({
        imports: [HeaderComponent, CommonModule],
        providers: [
          { provide: Router, useValue: routerSpy },
          { provide: NetworkService, useValue: networkServiceSpy },
          { provide: ThemeService, useValue: themeServiceSpy },
          { provide: BookmarkService, useValue: bookmarkServiceSpy },
          { provide: MatBottomSheet, useValue: bottomSheetSpy },
          { provide: MatDialog, useValue: dialogSpy },
          { provide: AnalyticsService, useValue: analyticsServiceSpy },
          {
            provide: NativeFootnotesService,
            useValue: { enabled: false, forNoteSheet: vi.fn() },
          },
          { provide: PLATFORM_ID, useValue: "server" },
        ],
      }).compileComponents()
      const serverFixture = TestBed.createComponent(HeaderComponent)
      const serverComponent = serverFixture.componentInstance

      const setIntervalSpy = vi.spyOn(window, "setInterval")

      serverFixture.componentRef.setInput("book", aboutBook)
      serverFixture.componentRef.setInput("chapterNumber", 1)
      serverComponent.ngOnChanges({
        book: new SimpleChange(undefined, aboutBook, true),
      })

      expect(setIntervalSpy).not.toHaveBeenCalled()
    })
  })

  // Forced colours paint a border's clear sides: the ▾ was a dash.
  it("cuts the passage's arrows to a triangle, whatever the colours", () => {
    fixture.detectChanges()
    const button = (fixture.nativeElement as HTMLElement).querySelector(
      ".bookSelectorButton .mat-button-toggle-button",
    ) as HTMLElement

    expect(getComputedStyle(button, "::after").clipPath).toBe(
      "polygon(0px 0px, 100% 0px, 50% 100%)",
    )
  })

  describe("the hint that the passage is a button", () => {
    const group = () =>
      (fixture.nativeElement as HTMLElement).querySelector(
        ".bookSelectorButton",
      ) as HTMLElement

    /** A header opened on a chapter, its hint timer on fake time. */
    function open(book = "gen"): void {
      vi.useFakeTimers()
      fixture = TestBed.createComponent(HeaderComponent)
      component = fixture.componentInstance
      fixture.componentRef.setInput("book", {
        id: book,
        name: "Livro do Génesis",
        shortName: "Génesis",
        abrv: "Gn",
        chapterCount: 50,
      })
      fixture.componentRef.setInput("chapterNumber", 1)
      fixture.detectChanges()
    }

    beforeEach(() => localStorage.clear())
    afterEach(() => {
      vi.useRealTimers()
      localStorage.clear()
    })

    it("plays once the chapter has sat a moment, for a reader who never opened the picker", async () => {
      localStorage.setItem("passagePickerUsed", "false")
      open()
      await vi.advanceTimersByTimeAsync(PICKER_HINT_DELAY_MS - 1)
      fixture.detectChanges()
      expect(group().classList).not.toContain("hint")

      await vi.advanceTimersByTimeAsync(1)
      fixture.detectChanges()
      expect(group().classList).toContain("hint")
    })

    // The calmer keyframes shared the others' name, and never played.
    it("only fades with reduced motion asked for", async () => {
      open()
      component.hinting = true
      ;(component as unknown as { cdr: ChangeDetectorRef }).cdr.markForCheck()
      fixture.detectChanges()
      try {
        await reduceMotion(true)
        const [halo] = group().getAnimations()
        const frames = (halo.effect as KeyframeEffect).getKeyframes()

        expect(frames.length).toBeGreaterThan(0)
        expect(frames.filter((frame) => "transform" in frame)).toEqual([])
        // Nor does the ring grow: its width is one throughout.
        const widths = frames.map((frame) =>
          String(frame["boxShadow"]).split(" ").pop(),
        )
        expect(new Set(widths)).toEqual(new Set(["3px"]))
      } finally {
        await reduceMotion(false)
      }
    })

    it("keeps playing, the halo coming round again, until the picker is used", async () => {
      localStorage.setItem("passagePickerUsed", "false")
      open()
      await vi.advanceTimersByTimeAsync(PICKER_HINT_DELAY_MS)
      fixture.detectChanges()

      await vi.advanceTimersByTimeAsync(10 * 60 * 1000)
      fixture.detectChanges()
      expect(group().classList).toContain("hint")
    })

    it("counts the wait from the page the reader is on", async () => {
      localStorage.setItem("passagePickerUsed", "false")
      open()
      await vi.advanceTimersByTimeAsync(PICKER_HINT_DELAY_MS - 1000)
      fixture.componentRef.setInput("chapterNumber", 2)
      fixture.detectChanges()

      await vi.advanceTimersByTimeAsync(PICKER_HINT_DELAY_MS - 1)
      fixture.detectChanges()
      expect(group().classList).not.toContain("hint")
      await vi.advanceTimersByTimeAsync(1)
      fixture.detectChanges()
      expect(group().classList).toContain("hint")
    })

    it("keeps playing as the header is reused for the About page and back", async () => {
      localStorage.setItem("passagePickerUsed", "false")
      open()
      await vi.advanceTimersByTimeAsync(PICKER_HINT_DELAY_MS)
      fixture.detectChanges()
      expect(group().classList).toContain("hint")

      const gen = fixture.componentRef.instance.book()
      fixture.componentRef.setInput("book", {
        id: "about",
        name: "Sobre a Bíblia dos Capuchinhos",
        shortName: "Sobre a Bíblia",
        abrv: "Sobre",
        chapterCount: 1,
      })
      fixture.detectChanges()
      expect(group().classList).toContain("hint")

      fixture.componentRef.setInput("book", gen)
      fixture.detectChanges()
      expect(group().classList).toContain("hint")
    })

    it("never plays for a reader who has opened the picker", async () => {
      localStorage.setItem("passagePickerUsed", "true")
      open()
      await vi.advanceTimersByTimeAsync(PICKER_HINT_DELAY_MS)
      fixture.detectChanges()
      expect(group().classList).not.toContain("hint")
    })

    it("stops as the reader opens the picker, and is not played again", async () => {
      localStorage.setItem("passagePickerUsed", "false")
      open()
      await vi.advanceTimersByTimeAsync(PICKER_HINT_DELAY_MS)
      fixture.detectChanges()

      component.showBookSelector()
      fixture.detectChanges()
      expect(group().classList).not.toContain("hint")
      expect(localStorage.getItem("passagePickerUsed")).toBe("true")
    })

    it("waits for the wizard to close, then plays", async () => {
      localStorage.setItem("passagePickerUsed", "false")
      Object.defineProperty(onboardingServiceSpy, "isOpen", {
        value: true,
        writable: true,
        configurable: true,
      })
      open()
      await vi.advanceTimersByTimeAsync(PICKER_HINT_DELAY_MS)
      fixture.detectChanges()
      expect(group().classList).not.toContain("hint")

      ;(onboardingServiceSpy as unknown as { isOpen: boolean }).isOpen = false
      await vi.advanceTimersByTimeAsync(PICKER_HINT_DELAY_MS)
      fixture.detectChanges()
      expect(group().classList).toContain("hint")
    })

    // window does not exist while prerendering: its timer isn't scheduled
    // there, and destroying the header (the render's end) touches no window.
    it("is not scheduled while server-rendering", async () => {
      TestBed.resetTestingModule()
      await TestBed.configureTestingModule({
        imports: [HeaderComponent, CommonModule],
        providers: [
          { provide: Router, useValue: routerSpy },
          { provide: ActivatedRoute, useValue: {} },
          { provide: NetworkService, useValue: networkServiceSpy },
          { provide: ThemeService, useValue: themeServiceSpy },
          { provide: BookmarkService, useValue: bookmarkServiceSpy },
          { provide: MatBottomSheet, useValue: bottomSheetSpy },
          { provide: MatDialog, useValue: dialogSpy },
          { provide: AnalyticsService, useValue: analyticsServiceSpy },
          {
            provide: NativeFootnotesService,
            useValue: { enabled: false, forNoteSheet: vi.fn() },
          },
          { provide: PLATFORM_ID, useValue: "server" },
        ],
      }).compileComponents()
      const setTimeoutSpy = vi.spyOn(window, "setTimeout")
      const serverFixture = TestBed.createComponent(HeaderComponent)
      serverFixture.componentRef.setInput("book", {
        id: "gen",
        name: "Livro do Génesis",
        shortName: "Génesis",
        abrv: "Gn",
        chapterCount: 50,
      })
      serverFixture.componentRef.setInput("chapterNumber", 1)
      serverFixture.componentInstance.ngOnInit()

      expect(setTimeoutSpy).not.toHaveBeenCalledWith(
        expect.anything(),
        PICKER_HINT_DELAY_MS,
      )
      expect(() => serverFixture.componentInstance.ngOnDestroy()).not.toThrow()
    })

    it("plays on the About page too, along with its cycling label", async () => {
      localStorage.setItem("passagePickerUsed", "false")
      open("about")
      await vi.advanceTimersByTimeAsync(PICKER_HINT_DELAY_MS)
      fixture.detectChanges()
      expect(group().classList).toContain("hint")
    })
  })

  describe("headingLabel", () => {
    it("names an introduction instead of announcing chapter 0", () => {
      // The visible label reads "Introdução"; the h1's accessible name must
      // not read "0" to screen-reader and voice-control users.
      fixture.componentRef.setInput("book", {
        id: "gen",
        name: "Livro do Génesis",
        shortName: "Génesis",
      } as Book)
      fixture.componentRef.setInput("chapterNumber", 0)

      expect(component.headingLabel).toBe("Livro do Génesis Introdução")

      fixture.componentRef.setInput("chapterNumber", 3)
      expect(component.headingLabel).toBe("Livro do Génesis 3")
    })

    it("lets a standalone introduction name itself", () => {
      fixture.componentRef.setInput("book", {
        id: "pentateuco",
        name: "Introdução ao Pentateuco",
        shortName: "Introdução ao Pentateuco",
        introSlug: "pentateuco",
      } as Book)
      fixture.componentRef.setInput("chapterNumber", 0)

      expect(component.headingLabel).toBe("Introdução ao Pentateuco")
    })
  })
})

describe("HeaderComponent with the iOS native bars", () => {
  let fixture: ComponentFixture<HeaderComponent>
  let component: HeaderComponent
  let actions: Subject<NativeChromeAction>
  let nativeChrome: {
    enabled: boolean
    actions$: Subject<NativeChromeAction>
    show: Mock
    hide: Mock
    showPicker: Mock
    showPassageHint: Mock
    share: Mock
    setMedia: Mock
    copy: Mock
  }
  let router: SpyObj<Router>
  let theme: SpyObj<ThemeService>
  let bottomSheet: SpyObj<MatBottomSheet>
  let dialog: SpyObj<MatDialog>
  let onboarding: SpyObj<OnboardingService>
  let analytics: SpyObj<AnalyticsService>
  let isOffline: BehaviorSubject<boolean>
  let nativeBookmarks: SpyObj<NativeBookmarksService>
  let nativeNotes: SpyObj<NativeNotesService>
  let nativeReport: SpyObj<NativeReportService>
  let buildVersion: SpyObj<BuildVersionService>

  const genesis: Book = {
    id: "gen",
    name: "Livro do Génesis",
    shortName: "Génesis",
    abrv: "Gn",
    chapterCount: 50,
  }

  // As NativeChromeService.init does: the text's defaults are the apps' own.
  beforeEach(() => document.body.classList.add("native-chrome"))
  afterEach(() => document.body.classList.remove("native-chrome"))

  beforeEach(async () => {
    actions = new Subject()
    nativeChrome = {
      enabled: true,
      actions$: actions,
      show: vi.fn().mockName("show"),
      hide: vi.fn().mockName("hide"),
      showPicker: vi.fn().mockName("showPicker"),
      showPassageHint: vi.fn().mockName("showPassageHint"),
      setMedia: vi.fn().mockName("setMedia"),
      share: vi.fn().mockName("share").mockResolvedValue(true),
      copy: vi.fn().mockName("copy").mockResolvedValue("confirmed"),
    }
    router = createSpyObj("Router", ["navigate"])
    router.navigate.mockResolvedValue(true)
    theme = createSpyObj<ThemeService>(
      "ThemeService",
      ["toggleTheme", "setTheme"],
      { currentMode: "system", themeMode$: of("system") },
    )
    const bookmarks = createSpyObj<BookmarkService>(
      "BookmarkService",
      ["getBookmark"],
      {
        bookmarks$: of([
          { bookId: "gen", chapter: 2, color: "red", timestamp: 1 },
        ]),
      },
    )
    bottomSheet = createSpyObj("MatBottomSheet", ["open"])
    bottomSheet.open.mockReturnValue({
      dismiss: () => {},
      afterDismissed: () => new Subject<void>(),
    } as unknown as ReturnType<MatBottomSheet["open"]>)
    dialog = createSpyObj("MatDialog", ["open"])
    onboarding = createSpyObj("OnboardingService", ["open"])
    analytics = createSpyObj("AnalyticsService", [
      "track",
      "areAnalyticsAvailable",
    ])
    analytics.track.mockResolvedValue(undefined)
    analytics.areAnalyticsAvailable.mockReturnValue(true)
    isOffline = new BehaviorSubject(false)
    nativeBookmarks = createSpyObj("NativeBookmarksService", ["open", "turnTo"])
    nativeNotes = createSpyObj("NativeNotesService", ["open"])
    nativeNotes.open.mockResolvedValue(true)
    nativeReport = createSpyObj("NativeReportService", ["open"])
    buildVersion = createSpyObj("BuildVersionService", ["getDisplayVersion"])
    buildVersion.getDisplayVersion.mockResolvedValue({
      release: "1.2.3",
      build: "20261016-120000Z",
    })
    // In the app, shared links point at the public site.
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true)

    await TestBed.configureTestingModule({
      imports: [HeaderComponent],
      providers: [
        { provide: NativeChromeService, useValue: nativeChrome },
        { provide: NativeBookmarksService, useValue: nativeBookmarks },
        { provide: NativeNotesService, useValue: nativeNotes },
        { provide: NativeReportService, useValue: nativeReport },
        {
          provide: BookService,
          useValue: { getBooks: () => [genesis], getUrlAbrv: () => "gn" },
        },
        { provide: Router, useValue: router },
        { provide: ThemeService, useValue: theme },
        { provide: BookmarkService, useValue: bookmarks },
        { provide: MatBottomSheet, useValue: bottomSheet },
        { provide: MatDialog, useValue: dialog },
        { provide: OnboardingService, useValue: onboarding },
        { provide: AnalyticsService, useValue: analytics },
        {
          provide: NativeFootnotesService,
          useValue: { enabled: false, forNoteSheet: vi.fn() },
        },
        { provide: BuildVersionService, useValue: buildVersion },
        {
          provide: NetworkService,
          useValue: { isOffline$: isOffline.asObservable(), isOffline: false },
        },
      ],
    }).compileComponents()

    fixture = TestBed.createComponent(HeaderComponent)
    component = fixture.componentInstance
    fixture.componentRef.setInput("book", genesis)
    fixture.componentRef.setInput("chapterNumber", 3)
    fixture.componentRef.setInput("canGoPrevious", true)
    fixture.componentRef.setInput("canGoNext", true)
    fixture.detectChanges()
  })

  const lastState = () => lastCall(vi.mocked(nativeChrome.show))[0]
  const bookLabel = () => "Livro do Génesis"

  it("sends the +365 dot, and sends again when it changes", () => {
    expect(lastState().podcastBadge).toBe(false)

    const plan = TestBed.inject(Mais365Service)
    plan.done.set([1])
    plan.doneOn.set({ 1: "2000-01-01" })
    fixture.detectChanges()
    TestBed.tick()

    expect(lastState().podcastBadge).toBe(true)
  })

  it("asks for no +365 button once today's reading is done, unless up to date", () => {
    expect(lastState().podcastButton).toBe(true)
    const plan = TestBed.inject(Mais365Service)
    plan.done.set([1])
    plan.doneOn.set({ 1: plan.clockDay() })
    TestBed.tick()
    expect(lastState().podcastButton).toBe(false)
    expect(lastState().podcastUpToDate).toBe(false)

    plan.days.set([planDay(1)])
    TestBed.tick()
    expect(lastState().podcastButton).toBe(true)
    expect(lastState().podcastUpToDate).toBe(true)
  })

  it("sends no dot once the reader turned it off", () => {
    const plan = TestBed.inject(Mais365Service)
    plan.done.set([1])
    plan.doneOn.set({ 1: "2000-01-01" })
    TestBed.tick()
    expect(lastState().podcastBadge).toBe(true)

    plan.setBadge(false)
    TestBed.tick()

    expect(lastState().podcastBadge).toBe(false)
    plan.setBadge(true)
  })

  it("renders no web toolbar", () => {
    expect(fixture.nativeElement.querySelector("mat-toolbar")).toBeNull()
  })

  it("hands the native menu the compile timestamp, which it shows with its release", () => {
    expect(lastState().buildVersion).toBe("20261016-120000Z")
  })

  it("does not bring the bars back if the reader is gone before the version arrives", async () => {
    let arrive!: (version: DisplayVersion) => void
    buildVersion.getDisplayVersion.mockReturnValue(
      new Promise((resolve) => {
        arrive = resolve
      }),
    )
    const late = TestBed.createComponent(HeaderComponent)
    late.componentRef.setInput("book", genesis)
    late.componentRef.setInput("chapterNumber", 3)
    late.detectChanges()
    late.destroy()
    nativeChrome.show.mockClear()

    arrive({ release: null, build: "20261016-120000Z" })
    await new Promise((resolve) => setTimeout(resolve))

    expect(nativeChrome.show).not.toHaveBeenCalled()
  })

  it("sends the bars what the web header would show", () => {
    expect(lastState()).toEqual({
      mode: "reader",
      passageLabel: `${bookLabel()} 3`,
      // Three levels: the name, the book's short name, its abbreviation (the bar takes the first that fits).
      passageShortLabels: ["Génesis 3", "Gn 3"],
      passageAccessibilityLabel: "Livro do Génesis 3",
      chapterNavigation: true,
      canGoPrevious: true,
      canGoNext: true,
      search: true,
      themeMode: "system",
      viewMode: "scrolling",
      raggedText: false,
      readingFont: "literata",
      textSpacing: "normal",
      autoScrollVisible: false,
      autoScrollAvailable: true,
      listenAvailable: false,
      listening: false,
      canShare: true,
      canReport: true,
      podcastBadge: false,
      podcastUpToDate: false,
      podcastButton: true,
      bookmarkColor: null,
      bookmarkName: null,
      buildVersion: "20261016-120000Z",
      textSize: null,
      selection: null,
    })
  })

  it("shows the chapter's ribbon, by colour and by name, on the bookmark button", () => {
    const bookmarks = TestBed.inject(BookmarkService) as SpyObj<BookmarkService>
    bookmarks.getBookmark.mockReturnValue({
      bookId: "gen",
      chapter: 4,
      color: "red",
      timestamp: 1,
    })
    fixture.componentRef.setInput("chapterNumber", 4)
    fixture.detectChanges()

    expect(lastState()).toEqual(
      expect.objectContaining({
        bookmarkColor: "red",
        bookmarkName: "vermelho",
        passageAccessibilityLabel: "Livro do Génesis 4, marcador vermelho",
      }),
    )
  })

  it("has no arrows, chapter or view toggle on the home page", () => {
    fixture.componentRef.setInput("book", {
      ...genesis,
      id: "about",
      name: "Sobre a Bíblia",
      shortName: "Sobre a Bíblia",
    })
    fixture.detectChanges()

    expect(lastState()).toEqual(
      expect.objectContaining({
        passageLabel: "Sobre a Bíblia",
        passageShortLabels: [],
        chapterNavigation: false,
        viewMode: null,
        raggedText: null,
        readingFont: null,
        textSpacing: null,
      }),
    )
    // The web header's prompt swap has no place on a native button.
    expect(component.bookLabelMode).toBe("title")
  })

  it("sends the full name whatever the web header's own width", () => {
    component.mobile = true
    fixture.componentRef.setInput("chapterNumber", 4)
    fixture.detectChanges()

    expect(lastState()).toEqual(
      expect.objectContaining({ passageLabel: "Livro do Génesis 4" }),
    )
  })

  it("names the introduction as the chapter", () => {
    fixture.componentRef.setInput("chapterNumber", 0)
    fixture.detectChanges()

    expect(lastState()).toEqual(
      expect.objectContaining({
        passageLabel: `${bookLabel()} Introdução`,
        passageShortLabels: ["Gn Intro"],
        passageAccessibilityLabel: "Livro do Génesis Introdução",
      }),
    )
  })

  // Leaflets at Mass number most psalms one lower; the edition prints both.
  it("names a psalm with its liturgical number", () => {
    fixture.componentRef.setInput("book", {
      ...genesis,
      id: "psa",
      name: "Livro dos Salmos",
      shortName: "Salmos",
      abrv: "Sl",
      chapterCount: 150,
    })
    fixture.componentRef.setInput("chapterNumber", 23)
    fixture.detectChanges()

    expect(lastState()).toEqual(
      expect.objectContaining({
        passageLabel: "Salmo 23 (22)",
        passageShortLabels: ["Sl 23 (22)", "Sl 23"],
        passageAccessibilityLabel: "Salmo 23, na liturgia 22",
      }),
    )
  })

  // iPhone Air, 2 Macabeus 10: the long name didn't fit beside the arrows and the bar dropped the pill into ⋯;
  // the short name, then the abbreviation, are what it can fall back to.
  it("offers the short name before the abbreviation", () => {
    fixture.componentRef.setInput("book", {
      ...genesis,
      id: "2ma",
      name: "Segundo Livro dos Macabeus",
      shortName: "2 Macabeus",
      abrv: "2 Mac",
      chapterCount: 15,
    })
    fixture.componentRef.setInput("chapterNumber", 10)
    fixture.detectChanges()

    expect(lastState()).toEqual(
      expect.objectContaining({
        passageLabel: "Segundo Livro dos Macabeus 10",
        passageShortLabels: ["2 Macabeus 10", "2 Mac 10"],
      }),
    )
  })

  it("keeps search while offline", () => {
    isOffline.next(true)
    fixture.detectChanges()
    expect(lastState()).toEqual(expect.objectContaining({ search: true }))
  })

  it("follows the reader's view mode, auto-scroll and arrows", () => {
    fixture.componentRef.setInput("viewMode", "paged")
    fixture.componentRef.setInput("autoScrollControlsVisible", true)
    fixture.componentRef.setInput("canGoNext", false)
    fixture.detectChanges()

    expect(lastState()).toEqual(
      expect.objectContaining({
        viewMode: "paged",
        autoScrollVisible: true,
        autoScrollAvailable: false,
        listenAvailable: false,
        listening: false,
        canGoNext: false,
      }),
    )
  })

  it("opens the passage picker on the current chapter, with bookmarks", () => {
    actions.next({ id: "passage" })

    const data = lastCall(vi.mocked(nativeChrome.showPicker))[0]
    expect(data.currentBookId).toBe("gen")
    expect(data.currentChapter).toBe(3)
    const book = data.sections[0].groups[0].books[0]
    expect(book.id).toBe("gen")
    expect(book.chapters[1]).toEqual({
      number: 2,
      label: "2",
      bookmark: "red",
    })
  })

  it("passes on the passage picked", () => {
    const picked: unknown[] = []
    component.selectPassage.subscribe((passage) => picked.push(passage))

    actions.next({ id: "goto", bookId: "exo", chapter: 2 })
    actions.next({ id: "goto", bookId: "geral" })

    expect(picked).toEqual([
      { bookId: "exo", chapter: 2 },
      { bookId: "geral", chapter: undefined },
    ])
  })

  it("steps with the toolbar arrows", () => {
    const steps: string[] = []
    component.previous.subscribe(() => steps.push("previous"))
    component.next.subscribe(() => steps.push("next"))

    actions.next({ id: "previous" })
    actions.next({ id: "next" })

    expect(steps).toEqual(["previous", "next"])
  })

  it("navigates to search", () => {
    actions.next({ id: "search" })
    expect(router.navigate).toHaveBeenCalledWith(["/search"])
  })

  // Review: the 🎧 bar button's action reaches the reader.
  it("opens or closes the chapter's player from the bar's 🎧", () => {
    const heard = vi.fn()
    component.listen.subscribe(heard)
    actions.next({ id: "listen" })
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it("opens the +365 plan from the menu", () => {
    actions.next({ id: "plan" })
    expect(router.navigate).toHaveBeenCalledWith(["/mais365"])
  })

  // «As minhas notas» in the app's menu.
  it("opens the reader's notes in the app's own list", async () => {
    actions.next({ id: "my-notes" })
    await Promise.resolve()

    expect(nativeNotes.open).toHaveBeenCalledOnce()
    expect(router.navigate).not.toHaveBeenCalled()
  })

  // Over another sheet the list doesn't come up: the page is the way.
  it("falls back to the notes page when the app's list can't come up", async () => {
    nativeNotes.open.mockResolvedValue(false)
    actions.next({ id: "my-notes" })
    await Promise.resolve()
    await Promise.resolve()

    expect(router.navigate).toHaveBeenCalledWith(["/notas"])
  })

  // The bar's Nota: the note for the verses chosen, as the website's button.
  it("opens a note for the verses chosen from the bar's Nota", () => {
    const open = vi
      .spyOn(TestBed.inject(NotesService), "openForSelection")
      .mockReturnValue(undefined)
    actions.next({ id: "selection-note" })

    expect(open).toHaveBeenCalledTimes(1)
  })

  it("sets the chosen theme and shows it as chosen", () => {
    nativeChrome.show.mockClear()
    actions.next({ id: "theme-dark" })

    expect(theme.setTheme).toHaveBeenCalledWith("dark")
    expect(nativeChrome.show).toHaveBeenCalled()
  })

  it("forwards view mode, text size and auto-scroll to the reader", () => {
    const emitted: string[] = []
    component.toggleViewMode.subscribe(() => emitted.push("view"))
    component.decreaseFontSizeEvent.subscribe(() => emitted.push("smaller"))
    component.increaseFontSizeEvent.subscribe(() => emitted.push("larger"))
    component.toggleAutoScrollControls.subscribe(() => emitted.push("scroll"))

    actions.next({ id: "view-mode" })
    actions.next({ id: "font-decrease" })
    actions.next({ id: "font-increase" })
    actions.next({ id: "auto-scroll" })

    expect(emitted).toEqual(["view", "smaller", "larger", "scroll"])
  })

  // The native menus' Justificado / Alinhado à esquerda: the same choice as
  // the web menu's button, and the bars mark the new one.
  it("sets the text ragged-right, or justified again, from the native menus", () => {
    const classes = document.documentElement.classList
    try {
      actions.next({ id: "text-align" })

      expect(classes.contains("ragged-text")).toBe(true)
      expect(lastState()).toEqual(expect.objectContaining({ raggedText: true }))

      actions.next({ id: "text-align" })

      expect(classes.contains("ragged-text")).toBe(false)
      expect(lastState()).toEqual(
        expect.objectContaining({ raggedText: false }),
      )
    } finally {
      localStorage.removeItem("raggedText")
      classes.remove("ragged-text")
    }
  })

  it("sets the typeface and the spacing from the native menus", () => {
    const style = TestBed.inject(ReadingStyleService)
    try {
      actions.next({ id: "reading-font-atkinson" })
      actions.next({ id: "text-spacing-wide" })

      expect(style.font()).toBe("atkinson")
      expect(lastState()).toEqual(
        expect.objectContaining({
          readingFont: "atkinson",
          textSpacing: "wide",
        }),
      )
    } finally {
      style.setFont("literata")
      style.setSpacing("normal")
    }
  })

  // The Android sheet steps by 10, and resets to the size the text opens at.
  it("passes the native sheet's step, and its reset, to the reader", () => {
    const steps: (number | undefined)[] = []
    let resets = 0
    component.increaseFontSizeEvent.subscribe((step) => steps.push(step))
    component.decreaseFontSizeEvent.subscribe((step) => steps.push(step))
    component.resetFontSizeEvent.subscribe(() => resets++)

    actions.next({ id: "font-increase", step: 10 })
    actions.next({ id: "font-decrease", step: 10 })
    actions.next({ id: "font-reset" })

    expect(steps).toEqual([10, 10])
    expect(resets).toBe(1)
  })

  it("sends the text size to the bars, but none for the About page", () => {
    const size = { percent: 120, min: 70, max: 235, canReset: true }
    fixture.componentRef.setInput("textSize", size)
    fixture.detectChanges()
    expect(lastState().textSize).toEqual(size)

    fixture.componentRef.setInput("book", { ...component.book(), id: "about" })
    fixture.componentRef.setInput("chapterNumber", 1)
    fixture.detectChanges()
    expect(lastState().textSize).toBeNull()
  })

  it("opens the About page from the native menu", () => {
    const selected: {
      bookId: string
      chapter?: number
    }[] = []
    component.selectPassage.subscribe((passage) => selected.push(passage))

    actions.next({ id: "about" })

    expect(selected).toEqual([{ bookId: "about" }])
  })

  it("tells an open bookmarks sheet of a page turn", () => {
    fixture.componentRef.setInput("chapterNumber", 4)
    fixture.detectChanges()

    expect(nativeBookmarks.turnTo).toHaveBeenLastCalledWith("gen", 4)
  })

  it("opens the native bookmarks sheet, the native problem report and help", () => {
    actions.next({ id: "bookmarks" })
    actions.next({ id: "report" })
    actions.next({ id: "help" })

    expect(nativeBookmarks.open).toHaveBeenCalledWith("gen", 3)
    expect(bottomSheet.open).not.toHaveBeenCalled()
    expect(nativeReport.open).toHaveBeenCalledWith(genesis, 3)
    expect(dialog.open).not.toHaveBeenCalled()
    expect(onboarding.open).toHaveBeenCalledWith("menu")
  })

  // Left to itself, iOS fetched the link's preview from the website,
  // whose icon has the WEB sash; the shell previews it with the app's.
  it("shares the passage through the shell, headed by the page's title", async () => {
    const title = document.title
    document.title = "Livro do Génesis 3 | Bíblia Sagrada"
    actions.next({ id: "share" })
    await fixture.whenStable()
    document.title = title

    const { pathname, search, hash } = window.location
    expect(nativeChrome.share).toHaveBeenCalledWith({
      title: "Bíblia Sagrada",
      text: "Génesis 3",
      url: `https://biblia.capuchinhos.org${pathname}${search}${hash}`,
      linkTitle: "Livro do Génesis 3 | Bíblia Sagrada",
    })
    expect(analytics.track).toHaveBeenCalledWith("share", {
      book: "gen",
      chapter: 3,
    })
  })

  // The bottom bar swaps to the selection's buttons, which act on it.
  it("shows the verses chosen in the bars and acts on their buttons", async () => {
    const selection = TestBed.inject(VerseSelectionService)
    const verses = [1, 2, 3].map(
      (number) =>
        ({
          bookId: "gen",
          chapterNumber: 3,
          number,
          verseLabel: String(number),
          text: [{ type: "text", text: `v${number}` }],
        }) as Verse,
    )
    const lastSelection = () => nativeChrome.show.mock.lastCall?.[0].selection
    selection.setChapter(genesis, 3, verses)
    selection.tap(verses[0])
    selection.tap(verses[2])
    TestBed.tick()

    // The reference, abbreviated so the bar keeps its buttons; said in full.
    expect(lastSelection()).toEqual({
      title: "Gn 3,1-3",
      label: "Génesis 3,1-3",
      colors: [...MARK_COLORS],
      color: "none",
    })

    // A colour from Sublinhar's menu highlights the verses and lets them go.
    const mark = vi.spyOn(selection, "mark").mockResolvedValue(undefined)
    actions.next({ id: "selection-mark", color: "blue" })
    expect(mark).toHaveBeenCalledWith("blue")
    actions.next({ id: "selection-mark", color: "none" })
    expect(mark).toHaveBeenLastCalledWith(null)

    actions.next({ id: "selection-share" })
    await fixture.whenStable()
    expect(nativeChrome.share).toHaveBeenCalledWith({
      title: "Bíblia Sagrada",
      text: expect.stringMatching(
        /^v1 v2 v3\n— Génesis 3,1-3\nContinue a ler na Bíblia Sagrada: https?:\/\/\S+verseStart=1&verseEnd=3$/,
      ),
      linkTitle: "Génesis 3,1-3: v1 v2 v3",
    })

    actions.next({ id: "selection-copy" })
    await fixture.whenStable()
    expect(nativeChrome.copy).toHaveBeenCalledWith(
      expect.stringMatching(
        /^v1 v2 v3\n— Génesis 3,1-3\nContinue a ler na Bíblia Sagrada: https?:/,
      ),
    )

    const cancel = vi.spyOn(selection, "cancel")
    actions.next({ id: "selection-done" })
    TestBed.tick()
    expect(cancel).toHaveBeenCalled()
    expect(selection.count()).toBe(0)
    expect(lastSelection()).toBeNull()
  })

  it("counts no share when the sheet is closed without one", async () => {
    nativeChrome.share.mockResolvedValue(false)
    actions.next({ id: "share" })
    await fixture.whenStable()

    expect(nativeChrome.share).toHaveBeenCalled()
    expect(analytics.track).not.toHaveBeenCalledWith("share", expect.anything())
  })

  it("opens the privacy policy outside the app", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(undefined as never)
    actions.next({ id: "privacy" })

    expect(open).toHaveBeenCalledWith(
      "https://www.capuchinhos.org/politica-de-privacidade",
      "_blank",
      "noopener",
    )
  })

  it("removes the bars when the reader goes away", () => {
    fixture.destroy()
    expect(nativeChrome.hide).toHaveBeenCalled()
  })

  describe("the bar's hint that the passage is a button", () => {
    beforeEach(() => {
      localStorage.clear()
      localStorage.setItem("passagePickerUsed", "false")
      vi.useFakeTimers()
      fixture = TestBed.createComponent(HeaderComponent)
      fixture.componentRef.setInput("book", genesis)
      fixture.componentRef.setInput("chapterNumber", 3)
      fixture.detectChanges()
    })
    afterEach(() => {
      vi.useRealTimers()
      localStorage.clear()
    })

    it("asks the app for its tip once the chapter has sat a moment", async () => {
      await vi.advanceTimersByTimeAsync(PICKER_HINT_DELAY_MS - 1)
      expect(nativeChrome.showPassageHint).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(nativeChrome.showPassageHint).toHaveBeenCalledTimes(1)
    })

    it("plays on the About page too: the bar's passage doesn't cycle its label", async () => {
      fixture.destroy()
      fixture = TestBed.createComponent(HeaderComponent)
      fixture.componentRef.setInput("book", {
        id: "about",
        name: "Sobre a Bíblia dos Capuchinhos",
        shortName: "Sobre a Bíblia",
        abrv: "Sobre",
        chapterCount: 1,
      } as Book)
      fixture.componentRef.setInput("chapterNumber", 1)
      fixture.detectChanges()
      await vi.advanceTimersByTimeAsync(PICKER_HINT_DELAY_MS)
      expect(nativeChrome.showPassageHint).toHaveBeenCalledTimes(1)
    })

    it("does not once the picker has been opened, from the bar", async () => {
      actions.next({ id: "passage" })
      await vi.advanceTimersByTimeAsync(PICKER_HINT_DELAY_MS)
      expect(nativeChrome.showPassageHint).not.toHaveBeenCalled()
      expect(localStorage.getItem("passagePickerUsed")).toBe("true")
    })
  })
})
