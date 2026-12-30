import {
  ApplicationRef,
  Component,
  SimpleChange,
  ViewChild,
} from "@angular/core"
import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { MATERIAL_ANIMATIONS } from "@angular/material/core"
import { MatDrawer, MatSidenavModule } from "@angular/material/sidenav"
import type { CanonGroup } from "../../bible-canon"
import { contrastRatio } from "../../testing/contrast"
import { expectSelected, inLook } from "../../testing/selected-state"
import { BookSelectorComponent } from "./book-selector.component"

describe("BookSelectorComponent", () => {
  let component: BookSelectorComponent
  let fixture: ComponentFixture<BookSelectorComponent>

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BookSelectorComponent],
    }).compileComponents()

    fixture = TestBed.createComponent(BookSelectorComponent, {
      inferTagName: true,
    })
    component = fixture.componentInstance
    fixture.detectChanges()
  })

  it("should create", () => {
    expect(component).toBeTruthy()
  })

  // Nothing else on the page lists the testaments, so these are the drawer's
  // only heading structure. h2 because the toolbar h1 comes first in the DOM —
  // the h4s these once were skipped two levels.
  it("should label the testaments with headings that continue the outline", () => {
    const element = fixture.nativeElement as HTMLElement

    expect(element.querySelectorAll("h1, h3, h4, h5, h6").length).toBe(0)
    expect(
      Array.from(element.querySelectorAll("h2.testament-label")).map((label) =>
        label.textContent?.trim(),
      ),
    ).toEqual(["Antigo Testamento", "Novo Testamento"])
  })

  it("labels each testament's toggle in Portuguese, by state", () => {
    const element = fixture.nativeElement as HTMLElement
    const toggles = () =>
      Array.from(
        element.querySelectorAll<HTMLButtonElement>(
          ".book-group button[aria-label]",
        ),
      )
    const before = toggles().map((button) => button.ariaLabel)

    expect(before.length).toBeGreaterThan(0)
    for (const label of before) {
      expect(label).toMatch(/^Recolher /)
    }

    toggles()[0].click()
    fixture.detectChanges()

    expect(toggles()[0].ariaLabel).toMatch(/^Expandir /)
    expect(toggles()[0].ariaLabel?.slice(9)).toBe(before[0]?.slice(9))
  })

  it("lists the pastoral index after Apocalipse, and submits it", () => {
    const element = fixture.nativeElement as HTMLElement
    const entries = Array.from(
      element.querySelectorAll<HTMLButtonElement>("button[data-book-id]"),
    )
    const last = entries.at(-1) as HTMLButtonElement
    const submitted: string[] = []
    component.submitData.subscribe(({ bookId }) => submitted.push(bookId))

    expect(last.textContent?.trim()).toBe("Índice Bíblico-Pastoral")
    expect(entries.at(-2)?.dataset["bookId"]).toBe("rev")
    last.click()
    expect(submitted).toEqual(["indice"])
  })

  it("finds the pastoral index by its name", () => {
    component.filterBooks("indice")
    expect(component.ntTreeControl.dataNodes.map((node) => node.name)).toEqual([
      "indice",
    ])
  })

  // The About page is in the header's menu, not among the books.
  it("does not list the About page", () => {
    expect(component.newTestament.map((group) => group.name)).not.toContain(
      "Sobre a Bíblia",
    )
    expect(
      component.newTestament.flatMap((group) => group.books),
    ).not.toContain("about")
  })

  // The testament label and the tree nodes once shared a grouped selector with
  // the (unused) h3. Editing one must not drag the other along: styling nodes
  // like labels collapses their fixed 48px box and the book names spill out.
  it("should not style the tree nodes like the testament labels", () => {
    const element = fixture.nativeElement as HTMLElement
    const node = element.querySelector("mat-tree-node") as HTMLElement
    const label = element.querySelector(".testament-label") as HTMLElement
    expect(node).toBeTruthy()

    const nodeStyle = getComputedStyle(node)
    expect(nodeStyle.fontSize).not.toBe(getComputedStyle(label).fontSize)
    // Material pins nodes to 48px; the override lets a wrapped name grow the
    // node rather than overflow it.
    expect(nodeStyle.minHeight).toBe("48px")
    expect(nodeStyle.marginTop).toBe("0px")
  })

  it("fills the selected book with the accent on the website, in both themes", () => {
    fixture.componentRef.setInput("selectedBookId", "indice")
    fixture.detectChanges()
    const button = (fixture.nativeElement as HTMLElement).querySelector(
      "button.highlight",
    ) as HTMLElement

    expectSelected(
      button,
      "var(--card-background)",
      button.querySelector(".mdc-button__label") as HTMLElement,
    )
    expect(getComputedStyle(button).fontWeight).toBe("400")
    button.focus({ focusVisible: true } as FocusOptions)
    // In a set theme: ThemeService follows the machine's.
    inLook({}, () => {
      expect(getComputedStyle(button).outlineColor).toBe("rgb(84, 61, 39)")
    })
    expect(getComputedStyle(button).outlineOffset).toBe("-3px")
  })

  it("keeps the apps' selected book as it was", () => {
    fixture.componentRef.setInput("selectedBookId", "indice")
    fixture.detectChanges()
    const button = (fixture.nativeElement as HTMLElement).querySelector(
      "button.highlight",
    ) as HTMLElement
    button.style.transition = "none"

    inLook({ native: true }, () => {
      expect(getComputedStyle(button).backgroundColor).toBe(
        "rgb(250, 235, 215)",
      )
    })
    // White on the dark grey was 2.3:1.
    inLook({ native: true, dark: true }, () => {
      const style = getComputedStyle(button)
      expect(
        contrastRatio(style.color, style.backgroundColor),
      ).toBeGreaterThanOrEqual(4.5)
    })
  })

  // Two narrow columns on a phone: «Atos dos Após-tolos», «LIVROS HISTÓRI-COS».
  it("never hyphenates a book's or a group's name", () => {
    const nodes = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll("mat-tree-node"),
    )
    expect(nodes.length).toBeGreaterThan(0)
    for (const node of nodes) {
      expect(getComputedStyle(node).hyphens).toBe("none")
    }
  })

  it("should still announce each testament as a labelled group", () => {
    const groups = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('[role="group"]'),
    )

    expect(
      groups.map((group) => {
        const id = group.getAttribute("aria-labelledby")
        return group.querySelector(`#${id}`)?.textContent?.trim()
      }),
    ).toEqual(["Antigo Testamento", "Novo Testamento"])
  })

  // Each book was two tab stops, its tree node and then its button, and the
  // focused button showed no ring on the drawer.
  describe("from the keyboard", () => {
    const element = () => fixture.nativeElement as HTMLElement
    const indexNode = () =>
      element().querySelector('[data-book-id="indice"]')
        ?.parentElement as HTMLElement

    it("is one tab stop per testament, its tree", () => {
      const tabbable = Array.from(
        element().querySelectorAll<HTMLElement>("mat-tree *"),
      ).filter((el) => el.tabIndex >= 0)

      expect(tabbable.map((el) => el.getAttribute("role"))).toEqual([
        "treeitem",
        "treeitem",
      ])
    })

    it("opens the focused book with Enter", () => {
      const submitted: string[] = []
      component.submitData.subscribe(({ bookId }) => submitted.push(bookId))
      const node = indexNode()

      node.focus()
      node.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      )

      expect(submitted).toEqual(["indice"])
    })

    // Alt+← is the browser's Back, which closes the drawer.
    it("leaves the arrows with Alt, Ctrl or ⌘ to the browser", () => {
      const node = indexNode()
      node.focus()

      for (const modifier of ["altKey", "ctrlKey", "metaKey"]) {
        for (const key of ["ArrowLeft", "ArrowUp", "Home"]) {
          const event = new KeyboardEvent("keydown", {
            key,
            [modifier]: true,
            bubbles: true,
            cancelable: true,
          })
          node.dispatchEvent(event)

          expect(event.defaultPrevented, `${modifier} ${key}`).toBe(false)
          expect(document.activeElement).toBe(node)
        }
      }
    })

    it("rings the focused book", () => {
      const node = indexNode()
      node.focus()

      expect(node.matches(":focus-visible")).toBe(true)
      expect(getComputedStyle(node).outlineStyle).toBe("solid")
      expect(getComputedStyle(node).outlineWidth).toBe("2px")
    })
  })

  // ngAfterViewInit also runs while prerendering, where the server DOM has no
  // scrollIntoView — calling it there threw once per prerendered route.
  it("should not scroll straight from ngAfterViewInit", () => {
    fixture.componentRef.setInput("selectedBookId", "gen")
    const target = document.createElement("div")
    target.setAttribute("data-book-id", "gen")
    ;(fixture.nativeElement as HTMLElement).appendChild(target)
    const scrollSpy = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockReturnValue(undefined)

    component.ngAfterViewInit()

    expect(scrollSpy).not.toHaveBeenCalled()
  })

  it("lists a group's introduction before its books", () => {
    fixture.componentRef.setInput("books", [
      {
        id: "pentateuco",
        name: "Introdução Ao Pentateuco",
        shortName: "Introdução Ao Pentateuco",
        abrv: "pentateuco",
        chapterCount: 0,
        introduction: [],
        introSlug: "pentateuco",
      },
      {
        id: "gen",
        name: "Livro do Génesis",
        shortName: "Génesis",
        abrv: "Gn",
        chapterCount: 50,
      },
    ])
    component.ngOnChanges({
      books: new SimpleChange(undefined, component.books(), true),
    })

    const groups = component.otDataSource.data as CanonGroup[]
    const pentateuco = groups.find((group) => group.name === "Pentateuco")
    expect(pentateuco?.books[0]).toBe("pentateuco")
  })

  it("names a cluster's introduction, listed before its books", () => {
    fixture.componentRef.setInput("books", [
      {
        id: "joao",
        name: "Cartas de João",
        shortName: "Cartas de João",
        abrv: "joao",
        chapterCount: 0,
        introduction: [],
        introSlug: "joao",
      },
      {
        id: "1jn",
        name: "Primeira Carta de São João",
        shortName: "1 João",
        abrv: "1 Jo",
        chapterCount: 5,
      },
    ])
    component.ngOnChanges({
      books: new SimpleChange(undefined, component.books(), true),
    })

    const groups = component.ntDataSource.data as CanonGroup[]
    const catholic = groups.find((group) => group.name === "Cartas Católicas")
    expect(catholic?.books).toEqual([
      "jas",
      "1pe",
      "2pe",
      "joao",
      "1jn",
      "2jn",
      "3jn",
      "jud",
    ])
    expect(component.entryLabel("joao")).toBe("Cartas de João")
  })

  it("omits introduction entries the API did not provide", () => {
    fixture.componentRef.setInput("books", [
      {
        id: "gen",
        name: "Livro do Génesis",
        shortName: "Génesis",
        abrv: "Gn",
        chapterCount: 50,
      },
    ])
    component.ngOnChanges({
      books: new SimpleChange(undefined, component.books(), true),
    })

    // No synthetic intro books loaded: nothing blank may be listed.
    const groups = component.otDataSource.data as CanonGroup[]
    expect(groups.some((group) => group.name === "geral")).toBe(false)
    const pentateuco = groups.find((group) => group.name === "Pentateuco")
    expect(pentateuco?.books).not.toContain("pentateuco")
  })

  // Under 16px iOS Safari zooms in on focus, and stays zoomed.
  it("writes the filter at a size iOS doesn't zoom to", () => {
    const input = fixture.nativeElement.querySelector(".book-filter-input")
    expect(
      Number.parseFloat(getComputedStyle(input).fontSize),
    ).toBeGreaterThanOrEqual(16)
  })

  // A filter that matched nothing left the testament headings alone.
  it("says so when no book matches the filter", () => {
    const element = fixture.nativeElement as HTMLElement
    const input = element.querySelector(
      ".book-filter-input",
    ) as HTMLInputElement
    const empty = () => element.querySelector(".no-books")?.textContent?.trim()

    input.value = "xyz"
    input.dispatchEvent(new Event("input"))
    fixture.detectChanges()

    expect(empty()).toBe("Nenhum livro encontrado.")
    expect(element.querySelector(".testament-label")).toBeNull()

    input.value = ""
    input.dispatchEvent(new Event("input"))
    fixture.detectChanges()

    expect(empty()).toBeUndefined()
    expect(element.querySelectorAll(".testament-label").length).toBe(2)
  })

  // The other half of the deferral: skipping the scroll on the server must not
  // mean skipping it in the browser. Without this the spec above would pass for
  // an implementation that never scrolls at all.
  // Back from a book's chapters: the list opens there, not at the book read.
  it("scrolls to the scroll target over the selected book", async () => {
    const scrollSpy = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockReturnValue(undefined)
    fixture.componentRef.setInput("scrollTarget", "gen")
    fixture.componentRef.setInput("selectedBookId", "mal")
    fixture.detectChanges()
    await fixture.whenStable()
    ;(
      component as unknown as { scrollToSelectedBook(): void }
    ).scrollToSelectedBook()

    expect(
      (scrollSpy.mock.contexts.at(-1) as HTMLElement).getAttribute(
        "data-book-id",
      ),
    ).toBe("gen")
  })

  it("should still scroll to the selected book once a render happens", async () => {
    // A fixture of its own: the shared one has already rendered, and
    // afterNextRender only fires for the render that follows registration.
    const freshFixture = TestBed.createComponent(BookSelectorComponent, {
      inferTagName: true,
    })
    const target = document.createElement("div")
    target.setAttribute("data-book-id", "gen")
    ;(freshFixture.nativeElement as HTMLElement).appendChild(target)
    freshFixture.componentRef.setInput("selectedBookId", "gen")
    const scrollSpy = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockReturnValue(undefined)

    freshFixture.detectChanges()
    await freshFixture.whenStable()

    // Exactly once: ngAfterViewInit and ngOnChanges each schedule a deferred
    // scroll, and scheduling both would scroll twice per open.
    expect(scrollSpy).toHaveBeenCalledTimes(1)
  })

  it("filters books with accent-insensitive short names", () => {
    fixture.componentRef.setInput("books", [
      {
        id: "gen",
        name: "Livro do Génesis",
        shortName: "Gênesis",
        abrv: "Gn",
        chapterCount: 50,
      },
    ])

    component.filterBooks("genesis")

    expect(component.otDataSource.data).toEqual([
      {
        name: "Pentateuco",
        introSlug: "pentateuco",
        books: ["gen"],
      },
    ])
  })

  it("keeps the introductions that belong to no group in a filtered list", () => {
    // The whole-Bible and New Testament introductions are childless entries,
    // so a filter that only keeps groups with matching children erases them.
    fixture.componentRef.setInput("books", [
      {
        id: "geral",
        name: "Introdução Geral",
        shortName: "Introdução Geral",
        abrv: "geral",
        chapterCount: 0,
        introSlug: "geral",
      },
      {
        id: "novotestamento",
        name: "Novo Testamento",
        shortName: "Novo Testamento",
        abrv: "novotestamento",
        chapterCount: 0,
        introSlug: "novotestamento",
      },
    ] as unknown as Book[])

    component.filterBooks("geral")
    expect(component.otDataSource.data).toEqual([{ name: "geral", books: [] }])

    component.filterBooks("novo testamento")
    expect(component.ntDataSource.data).toEqual([
      { name: "novotestamento", books: [] },
    ])
  })

  // With a filter applied, ngOnChanges dropped a new book list on the floor
  // and the tree kept showing results built from the previous one.
  // «Tobias», «I Coríntios» and «Sl» found nothing, though the search knows them.
  it("finds a book by the names the search takes", () => {
    const book = (id: string, abrv: string, shortName: string) => ({
      id,
      abrv,
      shortName,
      name: shortName,
      chapterCount: 5,
    })
    fixture.componentRef.setInput("books", [
      book("tob", "Tb ", "Tobite"),
      book("psa", "Sl", "Salmos"),
      book("sng", "Ct", "Cântico dos Cânticos"),
      book("1co", "1 Cor", "1 Coríntios"),
      book("2co", "2 Cor", "2 Coríntios"),
      book("1th", "1 Ts", "1 Tessalonicenses"),
    ] as Book[])
    const found = (query: string) => {
      component.filterBooks(query)
      return [
        ...component.otDataSource.data,
        ...component.ntDataSource.data,
      ].flatMap((group) => (group as CanonGroup).books)
    }

    expect(found("Tobias")).toEqual(["tob"])
    expect(found("Sl")).toEqual(["psa"])
    expect(found("cantar")).toEqual(["sng"])
    expect(found("I Coríntios")).toEqual(["1co"])
    expect(found("II Cor")).toEqual(["2co"])
    expect(found("1cor")).toEqual(["1co"])
    expect(found("Zzz")).toEqual([])
  })

  it("re-applies the active filter when the book list changes", () => {
    fixture.componentRef.setInput("books", [
      {
        id: "gen",
        name: "Livro do Génesis",
        shortName: "Génesis",
        abrv: "Gn",
        chapterCount: 50,
      },
    ] as Book[])
    const books = component.books()
    component.ngOnChanges({
      books: new SimpleChange(undefined, books, true),
    })
    component.filterBooks("livro")
    expect(component.otDataSource.data).toEqual([
      { name: "Pentateuco", introSlug: "pentateuco", books: ["gen"] },
    ])

    // Same filter, new list: Exodus matches "livro" too and must appear.
    const previous = books
    fixture.componentRef.setInput("books", [
      ...previous,
      {
        id: "exo",
        name: "Livro do Êxodo",
        shortName: "Êxodo",
        abrv: "Ex",
        chapterCount: 40,
      },
    ] as Book[])
    component.ngOnChanges({
      books: new SimpleChange(previous, component.books(), false),
    })

    expect(component.otDataSource.data).toEqual([
      { name: "Pentateuco", introSlug: "pentateuco", books: ["gen", "exo"] },
    ])
  })

  // `font-size: large` is an absolute keyword: lowering the font size shrank
  // the group labels but not the book names beside them.
  it("scales the book buttons with the inherited font size", () => {
    fixture.componentRef.setInput("books", [
      {
        id: "gen",
        name: "Livro do Génesis",
        shortName: "Génesis",
        abrv: "Gn",
        chapterCount: 50,
      },
    ])
    component.ngOnChanges({
      books: new SimpleChange(undefined, component.books(), true),
    })
    component.otTreeControl.expandAll()
    fixture.detectChanges()

    const host = fixture.nativeElement as HTMLElement
    const button = host.querySelector(".bookSelectorButton") as HTMLElement
    expect(button).toBeTruthy()

    host.style.fontSize = "10px"
    const small = Number.parseFloat(getComputedStyle(button).fontSize)
    host.style.fontSize = "20px"
    const large = Number.parseFloat(getComputedStyle(button).fontSize)

    expect(large).toBeCloseTo(small * 2, 1)
  })

  // At the largest text size the two testaments were wider than a phone, and
  // filtering for «Joao» left the first column empty and João off the screen.
  it("fits the list to a phone at the largest text size, filtered or not", () => {
    fixture.componentRef.setInput("books", [
      {
        id: "deu",
        name: "Livro do Deuteronómio",
        shortName: "Deuteronómio",
        abrv: "Dt",
        chapterCount: 34,
      },
      {
        id: "jhn",
        name: "Evangelho segundo São João",
        shortName: "João",
        abrv: "Jo",
        chapterCount: 21,
      },
    ])
    fixture.detectChanges()
    const host = fixture.nativeElement as HTMLElement
    host.style.width = "393px"
    host.style.fontSize = "235%"
    const list = host.querySelector(".bible-books-container") as HTMLElement

    expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth)

    component.filterBooks("Joao")
    fixture.detectChanges()
    const columns = host.querySelectorAll<HTMLElement>(".column")
    const joao = host.querySelector('[data-book-id="jhn"]') as HTMLElement

    expect(columns[0].hidden).toBe(true)
    expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth)
    expect(joao.getBoundingClientRect().right).toBeLessThanOrEqual(
      list.getBoundingClientRect().right,
    )
  })

  // The drawer sits inside the reader, which already ends above the
  // navigation bar: padding the list for the inset again left a large blank
  // space below the last row.
  it("does not pad the book list for the bottom system inset", () => {
    const host = fixture.nativeElement as HTMLElement
    const list = host.querySelector(".bible-books-container") as HTMLElement

    host.style.setProperty("--app-inset-bottom", "100px")
    expect(getComputedStyle(list).paddingBottom).toBe("8px")
  })

  it("names each introduction by what it introduces, and filters on that", () => {
    fixture.componentRef.setInput("books", [
      {
        id: "pentateuco",
        name: "Introdução",
        shortName: "Introdução",
        abrv: "pentateuco",
        chapterCount: 0,
        introSlug: "pentateuco",
      },
      {
        id: "gen",
        name: "Livro do Génesis",
        shortName: "Génesis",
        abrv: "Gn",
        chapterCount: 50,
      },
    ])
    component.ngOnChanges({
      books: new SimpleChange(undefined, component.books(), true),
    })
    fixture.detectChanges()

    expect(component.entryLabel("pentateuco")).toBe("Introdução ao Pentateuco")
    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll("[data-book-id]"),
    ).map((button) => (button as HTMLElement).textContent?.trim())
    expect(buttons).toContain("Introdução ao Pentateuco")

    // The API's own name says nothing: the label is what the filter finds.
    component.filterBooks("ao pentateuco")
    const group = (component.otDataSource.data as CanonGroup[]).find(
      (g) => g.name === "Pentateuco",
    )
    expect(group?.books).toEqual(["pentateuco"])
  })
})

@Component({
  imports: [MatSidenavModule, BookSelectorComponent],
  template: `
    <mat-drawer-container>
      <mat-drawer mode="over">
        <book-selector [books]="books" selectedBookId="mal"></book-selector>
      </mat-drawer>
    </mat-drawer-container>
  `,
})
class DrawerHostComponent {
  books: Book[] = [
    {
      id: "mal",
      name: "Livro do Profeta Malaquias",
      shortName: "Malaquias",
      abrv: "Ml",
      chapterCount: 3,
    },
  ]
  @ViewChild(MatDrawer)
  drawer!: MatDrawer
}

describe("BookSelectorComponent in the reader's drawer", () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [DrawerHostComponent],
      providers: [
        {
          provide: MATERIAL_ANIMATIONS,
          useValue: { animationsDisabled: true },
        },
      ],
    })
  })

  // The reader builds the list with the page, inside the closed drawer, whose
  // content is display: none. The only scroll ran then and moved nothing, so
  // the drawer opened at Génesis whatever the book.
  it("scrolls to the selected book when the drawer opens", async () => {
    vi.useFakeTimers()
    const fixture = TestBed.createComponent(DrawerHostComponent)
    const scrollSpy = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockReturnValue(undefined)
    fixture.detectChanges()
    await vi.runAllTimersAsync()
    expect(scrollSpy).not.toHaveBeenCalled()

    fixture.componentInstance.drawer.open()
    await vi.runAllTimersAsync()

    const malaquias = (fixture.nativeElement as HTMLElement).querySelector(
      '[data-book-id="mal"]',
    ) as HTMLElement
    expect(scrollSpy).toHaveBeenCalledTimes(1)
    expect(scrollSpy.mock.contexts.at(-1)).toBe(malaquias)
  })

  // After a filtered pick ("Sabed"), the drawer reopened still filtered, with
  // the other books hidden.
  it("opens on the whole list again, at the book being read", async () => {
    vi.useFakeTimers()
    const fixture = TestBed.createComponent(DrawerHostComponent)
    const scrollSpy = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockReturnValue(undefined)
    const host = fixture.nativeElement as HTMLElement
    fixture.detectChanges()
    const { drawer } = fixture.componentInstance
    drawer.open()
    await vi.runAllTimersAsync()
    const input = host.querySelector(".book-filter-input") as HTMLInputElement
    input.value = "Gen"
    input.dispatchEvent(new Event("input"))
    fixture.detectChanges()
    expect(host.querySelector('[data-book-id="mal"]')).toBeNull()

    drawer.close()
    await vi.runAllTimersAsync()
    scrollSpy.mockClear()
    drawer.open()
    await vi.runAllTimersAsync()
    // The app's next render, which runs after the drawer's event.
    fixture.detectChanges()
    TestBed.inject(ApplicationRef).tick()
    await vi.runAllTimersAsync()

    expect(input.value).toBe("")
    const malaquias = host.querySelector('[data-book-id="mal"]') as HTMLElement
    expect(malaquias).not.toBeNull()
    expect(scrollSpy.mock.contexts.at(-1)).toBe(malaquias)
  })
})
