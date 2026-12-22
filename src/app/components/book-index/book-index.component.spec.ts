import { Component, inject } from "@angular/core"
import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { provideRouter, Router } from "@angular/router"
import { RouterTestingHarness } from "@angular/router/testing"
import { of, Subject } from "rxjs"
import type { Mock } from "vitest"
import { page } from "vitest/browser"

import { CHOOSE_CHAPTER, OLD_TESTAMENT_GROUPS } from "../../bible-canon"
import { BookService } from "../../services/book.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import type { NativeChromeAction } from "../../services/native-chrome.types"
import { SeoService } from "../../services/seo.service"
import { ThemeService } from "../../services/theme.service"
import { cssColor, expectOutlined, inLook } from "../../testing/selected-state"
import { createSpyObj, type SpyObj } from "../../testing/spy-obj"
import { BookIndexComponent } from "./book-index.component"

describe("BookIndexComponent", () => {
  let fixture: ComponentFixture<BookIndexComponent>
  let element: HTMLElement
  let seoSpy: SpyObj<SeoService>

  function book(
    id: string,
    name: string,
    abrv: string,
    chapterCount = 1,
    shortName = name,
  ): Book {
    return { id, name, shortName, abrv, chapterCount } as Book
  }

  /**
   * A slice of the canon wide enough to cover every branch: groups with and
   * without a standalone introduction, a canonical id the API did not return,
   * and the synthetic entries BookService appends to books$.
   */
  const books: Book[] = [
    book("gen", "Livro do Génesis", "Gn", 50, "Génesis"),
    book("exo", "Êxodo", "Ex"),
    // "lev", "num" and "deu" are deliberately absent from this stub.
    book("jos", "Josué", "Js"),
    book("mat", "Evangelho segundo São Mateus", "Mt"),
    book("heb", "Carta aos Hebreus", "Heb"),
    book("rev", "Apocalipse", "Ap"),
    // Synthetic entries: the About page, and one standalone introduction.
    book("about", "Sobre a Bíblia dos Capuchinhos", "Sobre"),
    book("pentateuco", "Introdução ao Pentateuco", "pentateuco"),
  ]

  async function setup(available: Book[] = books): Promise<void> {
    // The blanket beforeEach already built a module; a test that wants a
    // different book list has to start from a clean one.
    TestBed.resetTestingModule()
    seoSpy = createSpyObj("SeoService", ["updateForBookIndex"])
    const bookServiceStub = {
      books$: of(available),
      getUrlAbrv: (entry: Book) => entry.abrv.replace(/\s/g, "").toLowerCase(),
    }

    await TestBed.configureTestingModule({
      imports: [BookIndexComponent],
      providers: [
        provideRouter([]),
        { provide: BookService, useValue: bookServiceStub },
        { provide: SeoService, useValue: seoSpy },
      ],
    }).compileComponents()

    fixture = TestBed.createComponent(BookIndexComponent, {
      inferTagName: true,
    })
    fixture.detectChanges()
    element = fixture.nativeElement as HTMLElement
  }

  function hrefs(): string[] {
    return Array.from(element.querySelectorAll("a")).map(
      (anchor) => anchor.getAttribute("href") ?? "",
    )
  }

  beforeEach(async () => {
    await setup()
  })

  it("should create", () => {
    expect(fixture.componentInstance).toBeTruthy()
  })

  // The whole point of the page: a crawlable anchor to every book the API
  // returned, so link weight reaches all of them in one hop.
  it("links every canonical book to its first chapter", () => {
    expect(hrefs()).toContain("/gn/1")
    expect(hrefs()).toContain("/ex/1")
    expect(hrefs()).toContain("/js/1")
    expect(hrefs()).toContain("/mt/1")
    expect(hrefs()).toContain("/heb/1")
    expect(hrefs()).toContain("/ap/1")
  })

  it("names each book by its short name", () => {
    const names = Array.from(element.querySelectorAll(".group li a"), (a) =>
      a.textContent?.trim(),
    )
    expect(names[0]).toBe("Génesis")
    expect(element.textContent).not.toContain("Livro do Génesis")
  })

  it("asks for a book and a chapter in the intro line", () => {
    const intro = element.querySelector(".intro-text")?.textContent
    expect(intro).toContain("Escolha um livro e um capítulo.")
    expect(intro).not.toContain("primeiro capítulo")
  })

  // In two pieces, WebKit's text autosizing enlarged it on an iPad.
  it("keeps the intro line in one piece of text", () => {
    const pieces = [
      ...(element.querySelector(".intro-text")?.childNodes ?? []),
    ].filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())
    expect(pieces).toHaveLength(1)
  })

  // An ordinary click asks the reader for the chapter list; the address is
  // the first chapter's, as before.
  it.each([
    ["a book of many chapters", "/gn/1", CHOOSE_CHAPTER],
    ["a book of one chapter", "/ex/1", undefined],
    ["the pastoral index", "/indice", undefined],
  ])("opens %s with the right intent", async (_, href, info) => {
    const navigate = vi
      .spyOn(TestBed.inject(Router), "navigateByUrl")
      .mockResolvedValue(true)

    element.querySelector<HTMLElement>(`a[href="${href}"]`)?.click()

    expect(navigate).toHaveBeenCalled()
    expect(navigate.mock.lastCall?.[1]?.info).toBe(info)
  })

  // The reader reads it as it is built: the real router still has it then.
  it("hands the intent to the page the click opens", async () => {
    let seen: unknown
    @Component({ template: "" })
    class Probe {
      constructor() {
        seen = inject(Router).currentNavigation()?.extras.info
      }
    }
    const router = TestBed.inject(Router)
    router.resetConfig([{ path: ":book/:chapter", component: Probe }])
    const outlet = await RouterTestingHarness.create()
    element.querySelector<HTMLElement>('a[href="/gn/1"]')?.click()
    await outlet.fixture.whenStable()

    expect(seen).toBe(CHOOSE_CHAPTER)
  })

  it("groups the books by testament and by canon group", () => {
    const testaments = Array.from(element.querySelectorAll("h2")).map(
      (heading) => heading.textContent?.trim(),
    )
    expect(testaments).toEqual(["Antigo Testamento", "Novo Testamento"])

    const groups = Array.from(element.querySelectorAll("h3")).map((heading) =>
      heading.textContent?.trim(),
    )
    expect(groups).toContain("Pentateuco")
    expect(groups).toContain("Apocalipse")
    // It heads no group: no empty heading after Apocalipse.
    expect(groups.at(-1)).toBe("Apocalipse")
    expect(hrefs().at(-1)).toBe("/indice")
    expect(hrefs().at(-2)).toBe("/ap/1")
  })

  it("lists the books as rows on a hairline on the website, boxes in the apps", async () => {
    const row = element.querySelector(".group li a") as HTMLElement
    const container = element.querySelector(
      ".book-index-container",
    ) as HTMLElement
    const { innerWidth, innerHeight } = window

    inLook({}, () => {
      const style = getComputedStyle(row)
      expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)")
      expect(style.borderBottomWidth).toBe("1px")
      expect(style.paddingLeft).toBe("0px")
      expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    })
    inLook({ native: true }, () => {
      const style = getComputedStyle(row)
      expect(style.backgroundColor).toBe(cssColor("var(--card-background)"))
      expect(style.borderBottomWidth).toBe("0px")
    })
    await page.viewport(1200, 700)
    try {
      inLook({}, () =>
        expect(getComputedStyle(container).maxWidth).toBe("960px"),
      )
      inLook({ native: true }, () =>
        expect(getComputedStyle(container).maxWidth).toBe("none"),
      )
    } finally {
      await page.viewport(innerWidth, innerHeight)
    }
  })

  // sans-serif was Helvetica on an iPhone, where the rest of the app is Roboto.
  it("is set in the app's interface font, as the body's", () => {
    const page = element.querySelector(".book-index-container") as HTMLElement

    expect(getComputedStyle(page).fontFamily).toBe(
      getComputedStyle(document.body).fontFamily,
    )
    expect(getComputedStyle(page).fontFamily).toContain("Roboto")
  })

  it("gives the page a single h1 naming it", () => {
    const headings = element.querySelectorAll("h1")
    expect(headings.length).toBe(1)
    expect(headings[0].textContent?.trim()).toBe("Livros da Bíblia")
  })

  // The list was in no landmark: one main, holding the books.
  it("holds the books in the page's one main landmark", () => {
    const main = element.querySelectorAll("main")
    expect(main.length).toBe(1)
    expect(main[0].querySelector("a[href]")).not.toBeNull()
  })

  // Standalone introductions are prerendered pages too, so the hub links them.
  it("links a group heading to its standalone introduction", () => {
    expect(hrefs()).toContain("/pentateuco/intro")
  })

  // Every OT group in the canon declares an introSlug, but only "pentateuco"
  // is in this stub — the rest must not become links to pages that were never
  // prerendered.
  it("leaves a group unlinked when its introduction is not available", () => {
    const withSlug = OLD_TESTAMENT_GROUPS.filter((group) => group.introSlug)
    expect(withSlug.length).toBeGreaterThan(1)

    const introHrefs = hrefs().filter((href) => href.endsWith("/intro"))
    expect(introHrefs).toEqual(["/pentateuco/intro"])

    const historicos = Array.from(element.querySelectorAll("h3")).find(
      (heading) => heading.textContent?.trim() === "Livros Históricos",
    )
    expect(historicos?.querySelector("a")).toBeNull()
  })

  // bible-canon.ts states the 73 canonical books; the About entry and the
  // introduction entries are appended to books$ by BookService and are not
  // books of the Bible.
  it("omits the synthetic About entry", () => {
    expect(hrefs()).not.toContain("/sobre/1")
    expect(element.textContent).not.toContain("Sobre a Bíblia dos Capuchinhos")
  })

  it("skips canonical ids the API did not return", () => {
    expect(hrefs()).not.toContain("/lv/1")
    const pentateuco = Array.from(element.querySelectorAll("h3")).find(
      (heading) => heading.textContent?.trim() === "Pentateuco",
    )
    expect(pentateuco?.parentElement?.querySelectorAll("li").length).toBe(2)
  })

  it("sets the book-index head on init", () => {
    expect(seoSpy.updateForBookIndex).toHaveBeenCalled()
  })

  it("offers a way back to the home page", () => {
    expect(hrefs()).toContain("/")
  })

  // books$ only emits once BookService has books, but a build whose API call
  // failed still renders the page — it must come up empty rather than throw.
  it("renders no book links when the API returned nothing", async () => {
    await setup([])

    expect(hrefs().filter((href) => /\/\d+$/.test(href))).toEqual([])
    // Only the pastoral index, which ships with the app.
    expect(element.querySelectorAll("li").length).toBe(1)
    expect(hrefs()).toContain("/indice")
    // The chrome is still there, so the reader is not stranded.
    expect(hrefs()).toContain("/")
  })
  it("has a brown bar with cream title and outlined icons, and no pills", async () => {
    await setup()
    const fixture = TestBed.createComponent(BookIndexComponent)
    fixture.detectChanges()
    const host = fixture.nativeElement as HTMLElement
    const style = (selector: string) =>
      getComputedStyle(host.querySelector(selector) as Element)
    for (const selector of [".toolbar-title", ".backButton", ".searchButton"]) {
      expect(style(selector).backgroundColor).toBe("rgba(0, 0, 0, 0)")
    }
    for (const selector of [".toolbar-title", ".backButton mat-icon"]) {
      expect(style(selector).color).toBe("rgb(250, 235, 215)")
    }
    expectOutlined(host.querySelector(".backButton"))
    expectOutlined(host.querySelector(".searchButton"))
    const back = host.querySelector(".backButton") as HTMLElement
    expect(style(".backButton").height).toBe("48px")
    expect(style(".backButton mat-icon").fontSize).toBe("24px")
    expect(style(".searchButton mat-icon").fontSize).toBe("24px")
    back.focus()
    expect(style(".backButton").outlineColor).toBe("rgb(250, 235, 215)")
  })
})

describe("BookIndexComponent in the iOS app", () => {
  let fixture: ComponentFixture<BookIndexComponent>
  let actions: Subject<NativeChromeAction>
  let nativeChrome: {
    enabled: boolean
    actions$: Subject<NativeChromeAction>
    show: Mock
    hide: Mock
  }

  beforeEach(async () => {
    actions = new Subject()
    nativeChrome = {
      enabled: true,
      actions$: actions,
      show: vi.fn().mockName("show"),
      hide: vi.fn().mockName("hide"),
    }
    await TestBed.configureTestingModule({
      imports: [BookIndexComponent],
      providers: [
        provideRouter([]),
        { provide: NativeChromeService, useValue: nativeChrome },
        { provide: ThemeService, useValue: { currentMode: "dark" } },
        {
          provide: BookService,
          useValue: { books$: of([]), getUrlAbrv: () => "" },
        },
        {
          provide: SeoService,
          useValue: {
            updateForBookIndex: vi.fn(),
          },
        },
      ],
    }).compileComponents()
    fixture = TestBed.createComponent(BookIndexComponent, {
      inferTagName: true,
    })
    fixture.detectChanges()
  })

  it("keeps the full names, the old line and plain links", async () => {
    TestBed.resetTestingModule()
    await TestBed.configureTestingModule({
      imports: [BookIndexComponent],
      providers: [
        provideRouter([]),
        { provide: NativeChromeService, useValue: nativeChrome },
        { provide: ThemeService, useValue: { currentMode: "dark" } },
        {
          provide: BookService,
          useValue: {
            books$: of([
              {
                id: "gen",
                name: "Livro do Génesis",
                shortName: "Génesis",
                chapterCount: 50,
              },
            ]),
            getUrlAbrv: () => "gn",
          },
        },
        { provide: SeoService, useValue: { updateForBookIndex: vi.fn() } },
      ],
    }).compileComponents()
    const app = TestBed.createComponent(BookIndexComponent)
    app.detectChanges()
    const element = app.nativeElement as HTMLElement
    const navigate = vi
      .spyOn(TestBed.inject(Router), "navigateByUrl")
      .mockResolvedValue(true)
    const link = element.querySelector('a[href="/gn/1"]') as HTMLElement

    link.click()

    expect(link.textContent?.trim()).toBe("Livro do Génesis")
    expect(element.querySelector(".intro-text")?.textContent).toContain(
      "desde o primeiro capítulo",
    )
    expect(navigate.mock.lastCall?.[1]?.info).toBeUndefined()
  })

  it("shows the native bar instead of the brown web toolbar", () => {
    const element = fixture.nativeElement as HTMLElement
    expect(element.querySelector("mat-toolbar")).toBeNull()
    // The heading stays, for screen readers.
    expect(element.querySelector("h1")?.textContent).toContain(
      "Livros da Bíblia",
    )
    expect(nativeChrome.show).toHaveBeenCalledWith({
      mode: "page",
      themeMode: "dark",
      title: "Livros da Bíblia",
      search: true,
    })
  })

  it("goes where the web toolbar's buttons go", () => {
    const navigate = vi
      .spyOn(TestBed.inject(Router), "navigate")
      .mockResolvedValue(true)
    actions.next({ id: "back" })
    actions.next({ id: "search" })

    expect(navigate).toHaveBeenCalledWith(["/"])
    expect(navigate).toHaveBeenCalledWith(["/search"])
  })

  it("removes the bar when leaving", () => {
    fixture.destroy()
    expect(nativeChrome.hide).toHaveBeenCalled()
  })
})
