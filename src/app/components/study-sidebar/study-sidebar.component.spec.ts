import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { provideRouter } from "@angular/router"
import { CLUSTER_INTROS } from "../../bible-canon"
import { BookService } from "../../services/book.service"
import { expectSelected, inLook } from "../../testing/selected-state"
import { StudySidebarComponent } from "./study-sidebar.component"

function makeBook(id: string, overrides: Partial<Book> = {}): Book {
  return {
    id,
    name: id.toUpperCase(),
    shortName: id.toUpperCase(),
    abrv: id,
    chapterCount: 10,
    ...overrides,
  }
}

/** Matthew, Mark and Genesis: two canon groups, in two testaments. */
const BOOKS: Book[] = [
  makeBook("gen", { shortName: "Génesis", chapterCount: 50 }),
  makeBook("mat", { shortName: "Mateus", chapterCount: 28 }),
  makeBook("mrk", { shortName: "Marcos", chapterCount: 16 }),
]

/** The synthetic books a standalone introduction is served as. */
function makeIntro(slug: string, name: string): Book {
  return makeBook(slug, {
    name,
    shortName: name,
    chapterCount: 0,
    introSlug: slug,
  })
}

const BOOKS_WITH_INTROS: Book[] = [
  ...BOOKS,
  makeIntro("pentateuco", "Pentateuco"),
  makeIntro("geral", "Introdução Geral"),
]

describe("StudySidebarComponent", () => {
  let component: StudySidebarComponent
  let fixture: ComponentFixture<StudySidebarComponent>

  function setInputs(next: {
    books?: Book[]
    book?: Book
    chapters?: Chapter[]
    selectedChapter?: number
  }): void {
    // setInput, not a hand-written ngOnChanges: it runs the same input
    // pipeline Angular does and marks this OnPush view dirty, so assertions
    // made after a second call read fresh markup rather than stale.
    for (const [key, value] of Object.entries(next)) {
      fixture.componentRef.setInput(key, value)
    }
    fixture.detectChanges()
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StudySidebarComponent],
      providers: [
        provideRouter([]),
        {
          provide: BookService,
          useValue: {
            getUrlAbrv: (book: Book) => book.abrv.toLowerCase(),
            getChapterUrlSegment: (chapter: number) =>
              chapter === 0 ? "intro" : String(chapter),
          },
        },
      ],
    }).compileComponents()

    fixture = TestBed.createComponent(StudySidebarComponent, {
      inferTagName: true,
    })
    component = fixture.componentInstance
  })

  it("lists only the canon groups this edition actually serves", () => {
    setInputs({ books: BOOKS })

    const names = component.groups.map((group) => group.name)
    expect(names).toContain("Pentateuco")
    expect(names).toContain("Evangelhos e Atos")
    // Nothing from the books the stub list leaves out.
    expect(names).not.toContain("Apocalipse")
  })

  it("fills the current book and chapter with the accent on the website", () => {
    setInputs({
      books: BOOKS,
      book: BOOKS[1],
      chapters: [{ bookId: "mat", number: 3 }] as Chapter[],
      selectedChapter: 3,
    })
    const host = fixture.nativeElement as HTMLElement
    const row = host.querySelector(".book-row.current") as HTMLElement
    const cell = host.querySelector(".chapter-cell.current") as HTMLElement

    for (const span of row.querySelectorAll<HTMLElement>("span")) {
      expectSelected(row, "var(--card-background)", span)
    }
    expectSelected(cell, "var(--card-background)")

    inLook({ native: true }, () => {
      expect(getComputedStyle(row).backgroundColor).not.toBe("rgb(84, 61, 39)")
      expect(getComputedStyle(row).boxShadow).toBe("none")
      expect(getComputedStyle(cell).backgroundColor).toBe("rgb(84, 61, 39)")
      expect(getComputedStyle(cell).boxShadow).toBe("none")
    })
    inLook({ native: true, dark: true }, () => {
      expect(getComputedStyle(cell).backgroundColor).toBe("rgb(250, 235, 215)")
    })
  })

  it("opens the group holding the book being read", () => {
    setInputs({ books: BOOKS, book: BOOKS[1] })

    expect(component.expandedGroup).toBe("Evangelhos e Atos")
  })

  it("follows the reader into another group", () => {
    setInputs({ books: BOOKS, book: BOOKS[1] })
    setInputs({ book: BOOKS[0] })

    expect(component.expandedGroup).toBe("Pentateuco")
  })

  it("leaves a group the reader collapsed by hand collapsed", () => {
    setInputs({ books: BOOKS, book: BOOKS[1] })
    const group = component.groups.find((g) => g.name === "Evangelhos e Atos")
    if (!group) throw new Error("expected the gospels group")

    component.toggleGroup(group)

    expect(component.isExpanded(group)).toBe(false)
  })

  it("renders a group opening without waiting for another pass", () => {
    setInputs({ books: BOOKS, book: BOOKS[0] })

    // No detectChanges() after the click, as above.
    const gospels = Array.from(
      fixture.nativeElement.querySelectorAll(".group-toggle"),
    ).find((button) =>
      (button as HTMLElement).textContent?.includes("Evangelhos"),
    ) as HTMLElement
    gospels.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    )

    expect(
      fixture.nativeElement.querySelectorAll(".book-row").length,
    ).toBeGreaterThan(0)
  })

  describe("what a group is", () => {
    it("says what the group is and where it runs, for names that are not everyday words", () => {
      const sapienciais = [
        makeBook("job", { shortName: "Job" }),
        makeBook("psa", { shortName: "Salmos" }),
        makeBook("sir", { shortName: "Sirácida" }),
      ]
      setInputs({ books: [...BOOKS, ...sapienciais], book: BOOKS[0] })

      const group = component.groups.find(
        (g) => g.name === "Livros Sapienciais",
      )
      expect(group && component.glossFor(group)).toBe(
        "Poesia e sabedoria: Job a Sirácida",
      )
    })

    it("does not count an introduction as where a group begins", () => {
      setInputs({ books: BOOKS_WITH_INTROS, book: BOOKS[0] })

      const group = component.groups.find((g) => g.name === "Pentateuco")
      expect(group && component.glossFor(group)).toBe("A Lei: Génesis")
    })
  })

  describe("introductions", () => {
    it("leads a group with the introduction written for it", () => {
      setInputs({ books: BOOKS_WITH_INTROS, book: BOOKS[0] })

      const pentateuch = component.groups.find((g) => g.name === "Pentateuco")
      expect(pentateuch?.books[0].id).toBe("pentateuco")
    })

    it("names what it introduces, with the contraction", () => {
      setInputs({ books: BOOKS_WITH_INTROS, book: BOOKS[0] })
      fixture.detectChanges()

      const rows = Array.from(
        fixture.nativeElement.querySelectorAll(".group .book-name"),
      ).map((row) => (row as HTMLElement).textContent?.trim())
      expect(rows[0]).toBe("Introdução ao Pentateuco")
      expect(rows).toContain("Génesis")
    })

    it("shows no chapter count for something with no chapters", () => {
      setInputs({ books: BOOKS_WITH_INTROS, book: BOOKS[0] })
      fixture.detectChanges()

      const first = fixture.nativeElement.querySelector(".group .book-row")
      expect(first.querySelector(".book-count").textContent.trim()).toBe("")
    })

    it("leaves a shared introduction to the books that already reach it", () => {
      // Samuel's introduction covers 1 and 2 Samuel, and shows as "Intro" in
      // each of their chapter lists; listing it again would say it twice.
      const withShared = [
        ...BOOKS_WITH_INTROS,
        makeIntro("samuel", "Livros de Samuel"),
        makeBook("1sa", { shortName: "1 Samuel", sharedIntroSlug: "samuel" }),
      ]
      setInputs({ books: withShared, book: BOOKS[0] })

      const standalone = component.sections
        .filter((section) => section.kind === "intro")
        .map((section) => (section.kind === "intro" ? section.book.id : ""))
      expect(standalone).toEqual(["geral"])
    })

    it("leads the canon with the introduction to the whole Bible", () => {
      setInputs({ books: BOOKS_WITH_INTROS, book: BOOKS[0] })

      // First in the rail, ahead of the Old Testament it introduces — where
      // the drawer's picker puts it too.
      const first = component.sections[0]
      expect(first.kind).toBe("intro")
      expect(first.kind === "intro" && first.book.id).toBe("geral")
    })

    it("leads the New Testament with its own introduction", () => {
      const withNt = [
        ...BOOKS_WITH_INTROS,
        makeIntro("novotestamento", "Novo Testamento"),
      ]
      setInputs({ books: withNt, book: BOOKS[0] })

      const order = component.sections.map((section) =>
        section.kind === "intro" ? section.book.id : section.group.name,
      )
      const nt = order.indexOf("novotestamento")
      // After an Old Testament group, and immediately before the gospels.
      expect(order.indexOf("Pentateuco")).toBeLessThan(nt)
      expect(order[nt + 1]).toBe("Evangelhos e Atos")
    })

    describe("one written for a few books of a group", () => {
      // The edition introduces "Cartas de João" once; 1 João has an
      // introduction of its own, which would hide it, so the drawer lists it
      // before the letters and the rail has to as well.
      const letters = [
        makeBook("jas", { shortName: "Tiago" }),
        makeBook("1jn", { shortName: "1 João" }),
        makeBook("2jn", { shortName: "2 João" }),
      ]
      const johns = makeIntro("joao", "Cartas de João")

      const rowsOfOpenGroup = (): string[] =>
        Array.from(
          fixture.nativeElement.querySelectorAll(".group .book-name"),
        ).map((row) => (row as HTMLElement).textContent?.trim() ?? "")

      it("is listed before the first of the books it covers", () => {
        setInputs({ books: [...letters, johns], book: letters[0] })

        const group = component.groups.find(
          (g) => g.name === "Cartas Católicas",
        )
        expect(group?.books.map((book) => book.id)).toEqual([
          "jas",
          "joao",
          "1jn",
          "2jn",
        ])
      })

      it("goes by its name, not as one more Introdução", () => {
        setInputs({ books: [...letters, johns], book: letters[0] })
        fixture.detectChanges()

        expect(rowsOfOpenGroup()).toEqual([
          "Tiago",
          "Cartas de João",
          "1 João",
          "2 João",
        ])
      })

      it("opens at the introduction, which has no chapters to count", () => {
        setInputs({ books: [...letters, johns], book: letters[0] })
        fixture.detectChanges()

        const row = Array.from(
          fixture.nativeElement.querySelectorAll(".group .book-row"),
        ).find((entry) =>
          (entry as HTMLElement).textContent?.includes("Cartas de João"),
        ) as HTMLElement
        expect(row.getAttribute("href")).toBe("/joao/intro")
        expect(row.querySelector(".book-count")?.textContent?.trim()).toBe("")
      })

      it("is left out until it has loaded, so nothing renders blank", () => {
        setInputs({ books: letters, book: letters[0] })

        const group = component.groups.find(
          (g) => g.name === "Cartas Católicas",
        )
        expect(group?.books.map((book) => book.id)).toEqual([
          "jas",
          "1jn",
          "2jn",
        ])
      })

      it("opens its group when it is the page being read", () => {
        setInputs({ books: [...letters, johns], book: johns })

        expect(component.expandedGroup).toBe("Cartas Católicas")
      })

      it("is listed for every cluster the edition has, not only John's", () => {
        for (const [first, slug] of Object.entries(CLUSTER_INTROS)) {
          setInputs({
            books: [makeBook(first), makeIntro(slug, slug)],
            book: undefined,
          })

          const group = component.groups.find((g) =>
            g.books.some((book) => book.id === first),
          )
          const ids = group?.books.map((book) => book.id) ?? []
          // Immediately before the first of its books.
          expect(ids[ids.indexOf(first) - 1], slug).toBe(slug)
        }
      })
    })

    it("opens an introduction when it is picked", () => {
      setInputs({ books: BOOKS_WITH_INTROS, book: BOOKS[0] })
      fixture.detectChanges()
      const picked: string[] = []
      component.selectBook.subscribe((event) => picked.push(event.bookId))

      fixture.nativeElement
        .querySelector(".standalone-intro .book-row")
        .dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true }),
        )

      expect(picked).toEqual(["geral"])
    })

    it("finds an introduction through the filter", () => {
      setInputs({ books: BOOKS_WITH_INTROS, book: BOOKS[0] })

      component.onFilter("geral")

      expect(component.matches.map((entry) => entry.id)).toEqual(["geral"])
    })
  })

  // Under 16px iOS Safari zooms in on focus, and stays zoomed.
  it("writes the filter at a size iOS doesn't zoom to", () => {
    setInputs({ books: BOOKS, book: BOOKS[1] })
    fixture.nativeElement.style.setProperty("--study-type-ui", "14px")
    fixture.nativeElement.style.fontSize = "14px"
    const input = fixture.nativeElement.querySelector(".book-filter-input")
    expect(
      Number.parseFloat(getComputedStyle(input).fontSize),
    ).toBeGreaterThanOrEqual(16)
  })

  describe("filtering", () => {
    it("flattens the canon to the books that match", () => {
      setInputs({ books: BOOKS, book: BOOKS[1] })

      component.onFilter("mar")
      fixture.detectChanges()

      // The group headings step aside: a reader typing a name wants the book.
      expect(fixture.nativeElement.querySelector(".group-toggle")).toBeNull()
      const rows = Array.from(
        fixture.nativeElement.querySelectorAll(".book-row"),
      ).map((row) =>
        (row as HTMLElement).querySelector(".book-name")?.textContent?.trim(),
      )
      expect(rows).toEqual(["Marcos"])
    })

    it("ignores accents and case", () => {
      setInputs({ books: BOOKS, book: BOOKS[1] })

      component.onFilter("GENESIS")

      expect(component.matches.map((book) => book.id)).toEqual(["gen"])
    })

    it("matches the long name as well as the short one", () => {
      setInputs({ books: BOOKS, book: BOOKS[1] })

      component.onFilter("mrk")

      expect(component.matches.map((book) => book.id)).toEqual(["mrk"])
    })

    it("says so when nothing matches", () => {
      setInputs({ books: BOOKS, book: BOOKS[1] })

      component.onFilter("zzz")
      fixture.detectChanges()

      expect(component.matches).toEqual([])
      expect(
        fixture.nativeElement.querySelector(".filter-empty").textContent,
      ).toContain("Nenhum livro")
    })

    it("gives the groups back when the filter is cleared", () => {
      setInputs({ books: BOOKS, book: BOOKS[1] })
      component.onFilter("mar")

      component.clearFilter()
      fixture.detectChanges()

      expect(component.filtering).toBe(false)
      expect(fixture.nativeElement.querySelector(".group-toggle")).toBeTruthy()
    })

    it("re-runs itself against a new book list", () => {
      setInputs({ books: BOOKS, book: BOOKS[1] })
      component.onFilter("mar")
      expect(component.matches.map((book) => book.id)).toEqual(["mrk"])

      // An introduction loading pushes a new list; the filter must be applied
      // to it rather than leaving stale matches on screen. The new list has
      // no match, so a filter left un-run would show Marcos against a list it
      // is not in.
      setInputs({ books: BOOKS.filter((book) => book.id !== "mrk") })

      expect(component.matches).toEqual([])
    })

    it("names each introduction in the matches, having no heading to lean on", () => {
      setInputs({ books: BOOKS_WITH_INTROS, book: BOOKS[0] })

      component.onFilter("introdu")
      fixture.detectChanges()

      const names = Array.from(
        fixture.nativeElement.querySelectorAll(".book-row .book-name"),
      ).map((name) => (name as HTMLElement).textContent?.trim())
      // Not two rows both reading "Introdução": in a flat list of matches
      // what each introduces is all there is to tell them apart.
      expect(names).toContain("Introdução Geral")
      expect(new Set(names).size).toBe(names.length)
    })

    // The rows read «Introdução ao Pentateuco»; the filter knew only «Pentateuco».
    it("finds an introduction by the label its row shows", () => {
      setInputs({ books: BOOKS_WITH_INTROS, book: BOOKS[0] })

      component.onFilter("ao pentateuco")

      expect(component.matches.map((book) => book.id)).toEqual(["pentateuco"])
    })

    it("opens the book a reader picks from the matches", () => {
      setInputs({ books: BOOKS, book: BOOKS[0] })
      component.onFilter("mar")
      fixture.detectChanges()
      const picked: string[] = []
      component.selectBook.subscribe((event) => picked.push(event.bookId))

      fixture.nativeElement
        .querySelector(".book-row")
        .dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true }),
        )

      expect(picked).toEqual(["mrk"])
    })
  })

  it("keeps a collapsed group collapsed when only the book list changes", () => {
    // An introduction loading pushes a new book list; the reader has not
    // moved, so nothing should reopen.
    setInputs({ books: BOOKS, book: BOOKS[1] })
    const group = component.groups.find((g) => g.name === "Evangelhos e Atos")
    if (!group) throw new Error("expected the gospels group")
    component.toggleGroup(group)

    setInputs({ books: [...BOOKS] })

    expect(component.isExpanded(group)).toBe(false)
  })

  it("renders each book of the open group with its chapter count", () => {
    setInputs({ books: BOOKS, book: BOOKS[1] })

    const rows = Array.from(
      fixture.nativeElement.querySelectorAll(".book-row"),
    ) as HTMLElement[]
    const labels = rows.map((row) => [
      row.querySelector(".book-name")?.textContent?.trim(),
      row.querySelector(".book-count")?.textContent?.trim(),
    ])
    expect(labels).toEqual([
      ["Mateus", "28"],
      ["Marcos", "16"],
    ])
  })

  it("marks the book being read as the current page", () => {
    setInputs({ books: BOOKS, book: BOOKS[1] })

    const current = fixture.nativeElement.querySelector(".book-row.current")
    expect(current.textContent).toContain("Mateus")
    expect(current.getAttribute("aria-current")).toBe("page")
  })

  it("emits the book a reader picks", () => {
    setInputs({ books: BOOKS, book: BOOKS[1] })
    const picked: string[] = []
    component.selectBook.subscribe((event) => picked.push(event.bookId))

    fixture.nativeElement
      .querySelectorAll(".book-row")[1]
      .dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      )

    expect(picked).toEqual(["mrk"])
  })

  it("renders a cell per chapter and marks the current one", () => {
    const chapters: Chapter[] = [
      { bookId: "mat", number: 1 },
      { bookId: "mat", number: 2 },
      { bookId: "mat", number: 3 },
    ]
    setInputs({ books: BOOKS, book: BOOKS[1], chapters, selectedChapter: 2 })

    const cells = fixture.nativeElement.querySelectorAll(".chapter-cell")
    expect(cells.length).toBe(3)
    expect(
      fixture.nativeElement
        .querySelector(".chapter-cell.current")
        .textContent.trim(),
    ).toBe("2")
  })

  it("names the introduction instead of numbering it", () => {
    const chapters: Chapter[] = [
      { bookId: "mat", number: 0, title: "Introdução" },
      { bookId: "mat", number: 1 },
    ]
    setInputs({ books: BOOKS, book: BOOKS[1], chapters, selectedChapter: 1 })

    const intro = fixture.nativeElement.querySelector(".chapter-cell.intro")
    expect(intro.textContent.trim()).toBe("Intro")
    expect(intro.getAttribute("aria-label")).toBe("Introdução")
  })

  it("emits the chapter a reader picks", () => {
    const chapters: Chapter[] = [
      { bookId: "mat", number: 1 },
      { bookId: "mat", number: 2 },
    ]
    setInputs({ books: BOOKS, book: BOOKS[1], chapters, selectedChapter: 1 })
    const picked: number[] = []
    component.selectChapter.subscribe((event) =>
      picked.push(event.chapterNumber),
    )

    fixture.nativeElement
      .querySelectorAll(".chapter-cell")[1]
      .dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      )

    expect(picked).toEqual([2])
  })

  it("keeps only the unfold button when it is folded away", () => {
    setInputs({ books: BOOKS, book: BOOKS[1] })
    fixture.componentRef.setInput("collapsed", true)
    fixture.detectChanges()

    expect(fixture.nativeElement.querySelector(".book-row")).toBeNull()
    const toggle = fixture.nativeElement.querySelector(".collapse-toggle")
    expect(toggle).toBeTruthy()
    expect(toggle.getAttribute("aria-expanded")).toBe("false")
    expect(toggle.getAttribute("aria-label")).toBe("Mostrar livros e capítulos")
  })

  it("asks to be folded when the button is pressed", () => {
    setInputs({ books: BOOKS, book: BOOKS[1] })
    let asked = 0
    component.toggleCollapsed.subscribe(() => asked++)

    fixture.nativeElement
      .querySelector(".collapse-toggle")
      .dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      )

    expect(asked).toBe(1)
  })

  it("hides the chapter section for a book with no chapters to pick", () => {
    setInputs({ books: BOOKS, book: BOOKS[1], chapters: [] })

    expect(fixture.nativeElement.querySelector(".chapters")).toBeNull()
  })

  describe("books and chapters as links", () => {
    beforeEach(() => {
      fixture.componentRef.setInput("books", BOOKS)
      fixture.componentRef.setInput("book", BOOKS[1])
      fixture.componentRef.setInput("chapters", [
        { bookId: "mat", number: 1 },
        { bookId: "mat", number: 2 },
      ])
      fixture.detectChanges()
    })

    it("gives each a real address, so it can be opened in another tab", () => {
      const row = fixture.nativeElement.querySelector(".book-row.current")
      const cell = fixture.nativeElement.querySelectorAll(".chapter-cell")[1]

      expect(row.tagName).toBe("A")
      expect(row.getAttribute("href")).toBe("/mat/1")
      expect(cell.getAttribute("href")).toBe("/mat/2")
    })

    it("leaves a Cmd or Ctrl click to the browser", () => {
      let asked = 0
      component.selectChapter.subscribe(() => asked++)
      const cell = fixture.nativeElement.querySelectorAll(".chapter-cell")[1]
      // Cancelled here only so the test page itself does not navigate.
      cell.addEventListener("click", (event: Event) => event.preventDefault())

      const click = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        metaKey: true,
      })
      component.onChapterClick({ bookId: "mat", number: 2 } as Chapter, click)

      // Not taken over: the browser opens the address in a new tab.
      expect(click.defaultPrevented).toBe(false)
      expect(asked).toBe(0)
    })

    it("takes a plain click itself, through the reader", () => {
      let asked = 0
      component.selectChapter.subscribe(() => asked++)
      const click = new MouseEvent("click", { bubbles: true, cancelable: true })

      component.onChapterClick({ bookId: "mat", number: 2 } as Chapter, click)

      expect(click.defaultPrevented).toBe(true)
      expect(asked).toBe(1)
    })
  })
  describe("keeps the chapter being read in view", () => {
    const psalms = makeBook("sl", { shortName: "Salmos", chapterCount: 150 })
    const chapters = (count: number): Chapter[] =>
      Array.from({ length: count }, (_, i) => ({
        number: i + 1,
        bookId: "sl",
        verses: [],
      })) as unknown as Chapter[]
    const nav = () => fixture.nativeElement.querySelector("nav") as HTMLElement
    const cell = () =>
      fixture.nativeElement.querySelector(
        ".chapter-cell.current",
      ) as HTMLElement

    /** The cell is inside the rail's box, below its sticky head. */
    const inView = () => {
      const rail = nav().getBoundingClientRect()
      const head = nav().querySelector(".rail-head")?.getBoundingClientRect()
      const at = cell().getBoundingClientRect()
      // Under both pinned rows: the head, and the book's name over the grid.
      const pinned = nav().querySelector<HTMLElement>(".chapters-head")
      return (
        at.top >=
          (head?.bottom ?? rail.top) + (pinned?.offsetHeight ?? 0) - 1 &&
        at.bottom <= rail.bottom + 1
      )
    }

    beforeEach(() => {
      // A rail as tall as a short window: the grid cannot all be seen.
      fixture.nativeElement.style.cssText =
        "display:block;height:240px;width:240px"
      document.body.appendChild(fixture.nativeElement)
    })

    afterEach(() => fixture.nativeElement.remove())

    it("scrolls the rail to a chapter that starts out of sight", async () => {
      setInputs({
        books: [psalms],
        book: psalms,
        chapters: chapters(150),
        selectedChapter: 120,
      })
      await fixture.whenStable()

      expect(nav().scrollTop).toBeGreaterThan(0)
      expect(inView()).toBe(true)
    })

    it("keeps the book's name pinned over its chapters", async () => {
      setInputs({
        books: [psalms],
        book: psalms,
        chapters: chapters(150),
        selectedChapter: 120,
      })
      await fixture.whenStable()

      const name = nav().querySelector(".chapters-head") as HTMLElement
      const head = nav().querySelector(".rail-head") as HTMLElement
      expect(name.textContent).toContain("Salmos")
      expect(nav().scrollTop).toBeGreaterThan(0)
      const at = name.getBoundingClientRect()
      expect(at.top).toBeGreaterThanOrEqual(
        head.getBoundingClientRect().bottom - 1,
      )
      expect(at.bottom).toBeLessThanOrEqual(
        nav().getBoundingClientRect().bottom,
      )
    })

    it("follows a new chapter, and moves nothing but the rail", async () => {
      setInputs({
        books: [psalms],
        book: psalms,
        chapters: chapters(150),
        selectedChapter: 1,
      })
      await fixture.whenStable()
      const before = document.scrollingElement?.scrollTop
      const focused = document.activeElement

      setInputs({ selectedChapter: 140 })
      await fixture.whenStable()

      expect(inView()).toBe(true)
      expect(document.scrollingElement?.scrollTop).toBe(before)
      expect(document.activeElement).toBe(focused)
    })

    it("finds the chapter again when the rail is resized", async () => {
      setInputs({
        books: [psalms],
        book: psalms,
        chapters: chapters(150),
        selectedChapter: 60,
      })
      await fixture.whenStable()

      fixture.nativeElement.style.width = "420px"
      await new Promise((resolve) => setTimeout(resolve, 100))

      expect(inView()).toBe(true)
    })
  })

  describe("by keyboard", () => {
    const chapters = (count: number): Chapter[] =>
      Array.from({ length: count }, (_, i) => ({
        bookId: "mat",
        number: i + 1,
      }))

    beforeEach(async () => {
      document.body.appendChild(fixture.nativeElement)
      setInputs({
        books: BOOKS,
        book: BOOKS[1],
        chapters: chapters(28),
        selectedChapter: 5,
      })
      await fixture.whenStable()
    })

    afterEach(() => fixture.nativeElement.remove())

    const stops = (list: string) =>
      Array.from(
        fixture.nativeElement.querySelectorAll(
          `${list} a, ${list} button`,
        ) as NodeListOf<HTMLElement>,
      ).filter((item) => item.tabIndex === 0)
    const press = (key: string) => {
      const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
      })
      document.activeElement?.dispatchEvent(event)
      return event
    }

    it("has one Tab stop a list, at what is being read", () => {
      expect(stops(".group-list").map((item) => item.textContent)).toEqual([
        expect.stringContaining("Mateus"),
      ])
      expect(stops(".chapter-grid")).toHaveLength(1)
      expect(stops(".chapter-grid")[0].classList).toContain("current")
    })

    it("moves within a list with the arrows, keeping them from the page", () => {
      const onWindow = vi.fn()
      window.addEventListener("keydown", onWindow)
      try {
        stops(".chapter-grid")[0].focus()
        press("ArrowRight")
        expect(document.activeElement?.textContent?.trim()).toBe("6")
        expect(stops(".chapter-grid")).toEqual([document.activeElement])
        const from = (document.activeElement as HTMLElement).offsetTop
        press("ArrowDown")
        expect(
          (document.activeElement as HTMLElement).offsetTop,
        ).toBeGreaterThan(from)
        press("Home")
        expect(document.activeElement?.textContent?.trim()).toBe("1")
        expect(onWindow).not.toHaveBeenCalled()
      } finally {
        window.removeEventListener("keydown", onWindow)
      }
    })
  })
})
