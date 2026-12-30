import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { page } from "vitest/browser"
import { BookIntroComponent } from "./book-intro.component"

describe("BookIntroComponent", () => {
  let component: BookIntroComponent
  let fixture: ComponentFixture<BookIntroComponent>

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BookIntroComponent],
    }).compileComponents()

    fixture = TestBed.createComponent(BookIntroComponent)
    component = fixture.componentInstance
  })

  const setIntroduction = (introduction: IntroElement[]) => {
    fixture.componentRef.setInput("introduction", introduction)
    fixture.detectChanges()
  }

  it("should create", () => {
    expect(component).toBeTruthy()
  })

  // Intros stayed justified, with rivers on a phone, whatever the reader chose.
  describe("alignment", () => {
    const frame = window.frameElement as HTMLElement | null
    let width = ""
    const classes = document.documentElement.classList

    beforeEach(() => {
      width = frame?.style.width ?? ""
      // A wide window, justified by default.
      if (frame) frame.style.width = "1280px"
      setIntroduction([{ type: "introParagraph", text: "João, o discípulo." }])
    })

    afterEach(() => {
      if (frame) frame.style.width = width
      classes.remove("ragged-text", "justified-text")
    })

    const align = () =>
      getComputedStyle(fixture.nativeElement.querySelector(".intro-paragraph"))
        .textAlign

    it("follows the reader's choice", () => {
      expect(align()).toBe("justify")
      classes.add("ragged-text")
      expect(align()).toBe("start")
      classes.replace("ragged-text", "justified-text")
      expect(align()).toBe("justify")
    })

    // As the chapters' text: past 180% a justified line of a few words gapes.
    it("is ragged-right at the largest sizes until justified is chosen", () => {
      fixture.nativeElement.classList.add("large-text")
      expect(align()).toBe("start")
      classes.add("justified-text")
      expect(align()).toBe("justify")
    })

    // As the chapters' text, in a tablet's column too.
    it("is ragged-right on a tablet", () => {
      if (frame) frame.style.width = "900px"
      expect(align()).toBe("start")
    })

    it("is ragged-right on a phone until justified is chosen", () => {
      expect(frame, "the specs run in a frame").toBeTruthy()
      if (frame) frame.style.width = "390px"
      expect(align()).toBe("start")
      classes.add("justified-text")
      expect(align()).toBe("justify")
    })
  })

  it("should merge a section with the following paragraph as run-in", () => {
    setIntroduction([
      { type: "introSection", level: 1, text: "AUTOR" },
      { type: "introParagraph", text: "João, o discípulo amado." },
    ])

    const paragraph = fixture.nativeElement.querySelector(".intro-paragraph")
    expect(paragraph.textContent).toContain("AUTOR")
    expect(paragraph.textContent).toContain("João, o discípulo amado.")
    expect(
      paragraph.querySelector(".intro-section-inline")?.textContent,
    ).toContain("AUTOR")
  })

  it("should render a row per entry and a cell per value in a table", () => {
    setIntroduction([
      {
        type: "introTable",
        rows: [
          ["1—11", "Origens"],
          ["12—50", "Patriarcas"],
        ],
      },
    ] as IntroElement[])

    const rows = fixture.nativeElement.querySelectorAll("table.intro-table tr")
    expect(rows.length).toBe(2)
    expect(rows[0].querySelectorAll("td").length).toBe(2)
    expect(rows[0].querySelectorAll("td")[0].textContent).toContain("1—11")
    expect(rows[1].querySelectorAll("td")[1].textContent).toContain(
      "Patriarcas",
    )
  })

  // Browsers add a tbody when parsing prerendered HTML; without one in the
  // template too, hydrating an introduction with a table throws NG0501.
  it("should keep table rows in an explicit tbody", () => {
    setIntroduction([
      { type: "introTable", rows: [["1—11", "Origens"]] },
    ] as IntroElement[])

    const rows =
      fixture.nativeElement.querySelector("table.intro-table").children
    expect(rows.length).toBe(1)
    expect(rows[0].tagName).toBe("TBODY")
  })

  // The sidebar renders <book-intro> again; without the reset its own
  // .intro-container compounds 120% to 144%.
  it("should not compound the container font size inside a sidebar", () => {
    setIntroduction([
      {
        type: "introSidebar",
        content: [{ type: "introParagraph", text: "Nota lateral." }],
      },
    ] as IntroElement[])

    const nested = fixture.nativeElement.querySelector(
      ".intro-sidebar .intro-container",
    )
    expect(nested).toBeTruthy()
    expect(getComputedStyle(nested).fontSize).toBe(
      getComputedStyle(fixture.nativeElement.querySelector(".intro-container"))
        .fontSize,
    )
  })

  // Capitals at large text on a narrow phone: «EVANGEL/HO».
  it("holds the main title to the width of a narrow phone", async () => {
    fixture.nativeElement.style.fontSize = "30px"
    setIntroduction([{ type: "introTitle", level: 1, text: "EVANGELHO" }])
    const title = fixture.nativeElement.querySelector("h2.intro-title-1")
    try {
      await page.viewport(320, 640)
      // 30px × 120% for the intro: 11vw (35px) would be under it.
      expect(Number.parseFloat(getComputedStyle(title).fontSize)).toBeCloseTo(
        36,
        0,
      )
    } finally {
      await page.viewport(800, 600)
    }
  })

  it.each([280, 450])(
    "keeps the title's word whole in a %ipx column at the largest text",
    (width) => {
      fixture.nativeElement.style.cssText = `display: block; width: ${width}px; font-size: 80px`
      setIntroduction([{ type: "introTitle", level: 1, text: "EVANGELHO" }])
      const title = fixture.nativeElement.querySelector("h2.intro-title-1")
      const range = document.createRange()
      range.selectNodeContents(title)

      expect(range.getClientRects()).toHaveLength(1)
      expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth)
    },
  )

  // Android's system zoom draws the font twice the size asked for.
  it("holds the title to its column under the system's zoom", () => {
    fixture.nativeElement.style.cssText =
      "display: block; width: 450px; font-size: 40px; --text-zoom: 2"
    setIntroduction([{ type: "introTitle", level: 1, text: "EVANGELHO" }])
    const title = fixture.nativeElement.querySelector("h2.intro-title-1")

    expect(Number.parseFloat(getComputedStyle(title).fontSize)).toBeCloseTo(
      (450 * 0.125) / 2,
      0,
    )
  })

  it("should render the top-level intro title as h2, leaving h1 to the page", () => {
    setIntroduction([
      { type: "introTitle", level: 1, text: "EVANGELHO SEGUNDO SÃO JOÃO" },
      { type: "introTitle", level: 2, text: "Subtítulo" },
    ])

    expect(fixture.nativeElement.querySelectorAll("h1").length).toBe(0)
    expect(
      fixture.nativeElement.querySelector("h2.intro-title-1").textContent,
    ).toContain("EVANGELHO SEGUNDO SÃO JOÃO")
    expect(fixture.nativeElement.querySelector("h3.intro-title-2")).toBeTruthy()
  })

  // The Android bar names the section being read (NativeChromeService).
  it("marks its titles as section headings", () => {
    setIntroduction([
      { type: "introTitle", level: 1, text: "EVANGELHO SEGUNDO SÃO JOÃO" },
      { type: "introTitle", level: 2, text: "Autor" },
      { type: "introTitle", level: 3, text: "Data" },
      { type: "introParagraph", text: "depois" },
    ])

    const headings = fixture.nativeElement.querySelectorAll(
      "[data-section-heading]",
    ) as NodeListOf<HTMLElement>
    expect(
      Array.from(headings, (heading) => heading.textContent?.trim()),
    ).toEqual(["EVANGELHO SEGUNDO SÃO JOÃO", "Autor", "Data"])
  })

  it("should group consecutive list items into one list", () => {
    setIntroduction([
      { type: "introListItem", text: "primeiro" },
      { type: "introListItem", text: "segundo" },
      { type: "introParagraph", text: "depois" },
    ])

    const lists = fixture.nativeElement.querySelectorAll("ul.intro-list")
    expect(lists.length).toBe(1)
    expect(lists[0].querySelectorAll("li.intro-list-item").length).toBe(2)
  })

  it("should indent level-2 outline entries", () => {
    setIntroduction([
      { type: "introOutline", level: 1, text: "I. Prólogo" },
      { type: "introOutline", level: 2, text: "1. Primeiro ciclo" },
    ])

    const outlines = fixture.nativeElement.querySelectorAll(".intro-outline")
    expect(outlines.length).toBe(2)
    expect(outlines[1].classList).toContain("intro-outline-2")
  })

  it("should render sidebars recursively through a nested book-intro", () => {
    setIntroduction([
      { type: "introParagraph", text: "fora da barra lateral" },
      {
        type: "introSidebar",
        content: [
          { type: "introMajorSection", text: "PAULO, POR ELE PRÓPRIO" },
          { type: "introParagraph", text: "Sou Israelita." },
        ],
      },
    ])

    const sidebar = fixture.nativeElement.querySelector("aside.intro-sidebar")
    expect(sidebar).toBeTruthy()
    const nested = sidebar.querySelector("book-intro")
    expect(nested).toBeTruthy()
    expect(nested.textContent).toContain("PAULO, POR ELE PRÓPRIO")
    expect(nested.textContent).toContain("Sou Israelita.")
  })

  // What the reader finds its place by. A sidebar's text would take a number twice.
  it("numbers its blocks, but not a sidebar's", () => {
    setIntroduction([
      { type: "introParagraph", text: "Um." },
      {
        type: "introSidebar",
        content: [{ type: "introParagraph", text: "Ao lado." }],
      },
      { type: "introParagraph", text: "Dois." },
    ])

    const blocks: HTMLElement[] = Array.from(
      fixture.nativeElement.querySelectorAll("[id]"),
    )
    expect(blocks.map(({ id }) => id)).toEqual(["1", "2", "3"])
    expect(blocks[2].textContent).toContain("Dois.")
  })
})
