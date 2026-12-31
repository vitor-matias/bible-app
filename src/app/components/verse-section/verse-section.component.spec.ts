import { SimpleChange } from "@angular/core"
import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { provideRouter } from "@angular/router"
import {
  type BibleReference,
  BibleReferenceService,
} from "../../services/bible-reference.service"
import { BookService } from "../../services/book.service"
import { currentSectionHeading } from "../../services/native-chrome.helpers"
import { ToastService } from "../../services/toast.service"
import { createSpyObj, type SpyObj } from "../../testing/spy-obj"
import { VerseSectionComponent } from "./verse-section.component"

function makeVerse(overrides: Partial<Verse> = {}): Verse {
  return {
    bookId: "gen",
    chapterNumber: 1,
    number: 1,
    verseLabel: "1",
    text: [
      {
        type: "text",
        text: "In the beginning...",
      },
    ],
    ...overrides,
  }
}

function setData(
  fixture: ComponentFixture<VerseSectionComponent>,
  data: Verse,
): void {
  const component = fixture.componentInstance
  // A required input throws until it has a value.
  let prev: Verse | undefined
  try {
    prev = component.data()
  } catch {}
  fixture.componentRef.setInput("data", data)
  component.ngOnChanges({
    data: new SimpleChange(prev, data, prev === undefined),
  })
}

describe("VerseSectionComponent", () => {
  let component: VerseSectionComponent
  let fixture: ComponentFixture<VerseSectionComponent>
  let mockBibleRef: SpyObj<BibleReferenceService>
  let toast: SpyObj<ToastService>

  beforeEach(async () => {
    mockBibleRef = createSpyObj("BibleReferenceService", ["extract"])
    mockBibleRef.extract.mockReturnValue([])

    toast = createSpyObj("ToastService", ["showReturn"])

    await TestBed.configureTestingModule({
      imports: [VerseSectionComponent],
      providers: [
        provideRouter([]),
        { provide: BibleReferenceService, useValue: mockBibleRef },
        { provide: ToastService, useValue: toast },
      ],
    }).compileComponents()

    fixture = TestBed.createComponent(VerseSectionComponent)
    component = fixture.componentInstance
  })

  // A link is built from the book's address, not from the text as printed,
  // which production answers with a 404 ("/gen/2", "/2%20sm/21").
  it("links a reference to its book's own address", () => {
    vi.spyOn(TestBed.inject(BookService), "getBooks").mockReturnValue([
      { id: "gen", abrv: "Gn", shortName: "Génesis", chapterCount: 50 },
      { id: "2sa", abrv: "2 Sm", shortName: "2 Samuel", chapterCount: 24 },
      {
        id: "luk",
        abrv: "Lc",
        shortName: "Lucas",
        name: "Evangelho de São Lucas",
        chapterCount: 24,
      },
    ] as Book[])
    mockBibleRef.extract.mockReturnValue([
      { match: "2,4", index: 0, book: "gen", chapter: 2 },
      { match: "2 Sm 21", index: 5, book: "2 Sm", chapter: 21 },
      // By its full name, which chapter 1 would answer with the About page.
      { match: "Lc 1", index: 14, book: "Evangelho de São Lucas", chapter: 1 },
    ])
    fixture.componentRef.setInput("changeLine", false)
    setData(
      fixture,
      makeVerse({
        bookId: "gen",
        text: [{ type: "references", text: "2,4; 2 Sm 21" }],
      }),
    )
    fixture.detectChanges()

    const links = fixture.nativeElement.querySelectorAll(
      "a.references, .references a",
    ) as NodeListOf<HTMLAnchorElement>
    expect(Array.from(links, (a) => a.getAttribute("href"))).toEqual([
      "/gn/2",
      "/2sm/21",
      "/lc/1",
    ])
  })

  it("should create", () => {
    fixture.componentRef.setInput("changeLine", false)
    setData(fixture, makeVerse())
    fixture.detectChanges()
    expect(component).toBeTruthy()
  })

  // The Android bar names the section being read (NativeChromeService): the
  // heading, not the text or the references that run on from it.
  it("marks the section's own heading", () => {
    fixture.componentRef.setInput("changeLine", false)
    setData(
      fixture,
      makeVerse({
        text: [
          { type: "section", tag: "s2", text: "Criação do mundo" },
          { type: "references", text: "(Jo 1,1-3)" },
          { type: "text", text: "No princípio" },
        ],
      }),
    )
    fixture.detectChanges()

    const headings = fixture.nativeElement.querySelectorAll(
      "[data-section-heading]",
    ) as NodeListOf<HTMLElement>
    expect(Array.from(headings, (heading) => heading.textContent)).toEqual([
      "Criação do mundo",
    ])
    // A heading to screen readers too (blind playtest).
    const outer = headings[0].closest("[role=heading]")
    expect(outer?.getAttribute("aria-level")).toBe("3")
  })

  // Ez 34,11: the heading comes in parts around the small-caps «Senhor».
  // Apart, the first part's inline-block dropped its trailing space
  // («OSenhor», playtest Dec 1) and the rest was no heading.
  it("keeps a heading's words around a small-caps «Senhor» in one heading", () => {
    fixture.componentRef.setInput("changeLine", false)
    setData(
      fixture,
      makeVerse({
        text: [
          { type: "section", tag: "s2", text: "O " },
          { type: "text", text: "Senhor", allCaps: true },
          { type: "text", text: " é o Bom Pastor" },
        ],
      }),
    )
    fixture.detectChanges()

    const headings = fixture.nativeElement.querySelectorAll(
      "[data-section-heading]",
    ) as NodeListOf<HTMLElement>
    expect(Array.from(headings, (heading) => heading.textContent)).toEqual([
      "O Senhor é o Bom Pastor",
    ])
    const lord = headings[0].querySelector(".allCaps") as HTMLElement
    expect(lord.textContent?.trimEnd()).toBe("Senhor")
    expect(getComputedStyle(lord).fontVariantCaps).toBe("small-caps")
  })

  // Before the break, the page rest wraps the text's last line off and
  // justified text stretches it; inside a centred box, it can't fill a page.
  it.each([false, true])(
    "draws the page rest after its line break, centred %s",
    (centred) => {
      fixture.componentRef.setInput("changeLine", true)
      fixture.componentRef.setInput("nextIsQuote", centred)
      setData(
        fixture,
        makeVerse({ text: [{ type: "section", tag: "s2", text: "Título" }] }),
      )
      fixture.detectChanges()

      const host = fixture.nativeElement as HTMLElement
      const rest = host.querySelector(".pageRest") as Element
      expect(host.querySelectorAll(".pageRest").length).toBe(1)
      expect(rest.previousElementSibling?.tagName).toBe("BR")
      expect(rest.closest(".center")).toBeNull()
    },
  )

  // The printed edition sets a supplement's headings black, bold and italic,
  // where the main text's are red.
  it("styles a supplement's heading apart from the others", () => {
    fixture.componentRef.setInput("changeLine", false)
    setData(
      fixture,
      makeVerse({
        text: [
          { type: "section", tag: "s2", text: "Oração", supplement: true },
          { type: "section", tag: "s2", text: "Banquete" },
        ],
      }),
    )
    fixture.detectChanges()

    const headings = Array.from(
      fixture.nativeElement.querySelectorAll(
        "[data-section-heading]",
      ) as NodeListOf<HTMLElement>,
    )
    expect(
      headings.map((h) => h.classList.contains("supplementHeading")),
    ).toEqual([true, false])
    expect(getComputedStyle(headings[0]).fontStyle).toBe("italic")
    expect(getComputedStyle(headings[1]).fontStyle).not.toBe("italic")
  })

  it("sets a supplement heading's dash like the heading, not red", () => {
    const dash = (supplement: boolean) => {
      fixture.componentRef.setInput("changeLine", false)
      setData(
        fixture,
        makeVerse({
          verseLabel: "front",
          text: [{ type: "section", tag: "s2", text: "Oração", supplement }],
        }),
      )
      fixture.detectChanges()
      const spans = fixture.nativeElement.querySelectorAll(
        ".section",
      ) as NodeListOf<HTMLElement>
      return spans[spans.length - 1]
    }
    // Two headings in a group: the dash follows the last one only.
    fixture.componentRef.setInput("changeLine", false)
    setData(
      fixture,
      makeVerse({
        verseLabel: "front",
        text: [
          { type: "section", tag: "s2", text: "Oração", supplement: true },
          { type: "section", tag: "s2", text: "Banquete" },
        ],
      }),
    )
    fixture.detectChanges()
    const spans = fixture.nativeElement.querySelectorAll(
      ".section",
    ) as NodeListOf<HTMLElement>
    expect(spans[spans.length - 1].classList).not.toContain("supplementHeading")
    expect(dash(true).textContent).toContain("—")
    expect(dash(true).classList).toContain("supplementHeading")
    expect(dash(false).classList).not.toContain("supplementHeading")
  })

  describe("ngOnChanges — parsedReferences", () => {
    it("should pre-compute references for reference-type text entries", () => {
      fixture.componentRef.setInput("changeLine", false)
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "text", text: "verse" },
            { type: "references", text: "Gn 1,1" },
          ],
        }),
      )

      expect(component.parsedReferences.has(1)).toBe(true)
      expect(component.parsedReferences.get(1)?.length).toBeGreaterThan(0)
    })

    it("should not create entries for non-reference text types", () => {
      fixture.componentRef.setInput("changeLine", false)
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "text", text: "plain" },
            {
              type: "section",
              tag: "s2",
              text: "title",
            },
          ],
        }),
      )

      expect(component.parsedReferences.size).toBe(0)
    })

    it("should recompute when data input changes", () => {
      fixture.componentRef.setInput("changeLine", false)
      setData(
        fixture,
        makeVerse({
          text: [{ type: "references", text: "Gn 1,1" }],
        }),
      )

      expect(component.parsedReferences.has(0)).toBe(true)

      // Change data
      setData(
        fixture,
        makeVerse({
          text: [{ type: "text", text: "no refs" }],
        }),
      )

      expect(component.parsedReferences.size).toBe(0)
    })
  })

  it("keeps the divine name inside its heading, in small capitals", () => {
    // Naum 1,1: the edition splits «Hino à justiça do Senhor», and the
    // Android bar, which reads the heading, said «Hino à justiça do».
    fixture.componentRef.setInput("changeLine", false)
    setData(
      fixture,
      makeVerse({
        text: [
          { type: "section", tag: "s2", text: "Hino à justiça do " },
          { type: "text", text: "Senhor", allCaps: true },
          { type: "text", text: "" },
        ],
      }),
    )
    fixture.detectChanges()

    const host: HTMLElement = fixture.nativeElement
    const heading = host.querySelector("[data-section-heading]") as HTMLElement
    expect(heading.textContent).toBe("Hino à justiça do Senhor")
    // The bar, past the heading: without the template's comment nodes.
    expect(currentSectionHeading(host, Number.MAX_SAFE_INTEGER)).toBe(
      "Hino à justiça do SENHOR",
    )
    const name = heading.querySelector(".allCaps") as HTMLElement
    expect(getComputedStyle(name).fontVariantCaps).toBe("small-caps")
    expect(getComputedStyle(name).color).toBe(getComputedStyle(heading).color)
    expect(host.textContent?.match(/Senhor/g)).toHaveLength(1)
    expect(host.textContent).toContain("—")
  })

  // Runs after a heading are drawn here, not by the verse: inside the heading
  // itself, or on their own once its references have ended it.
  it("sets in italics the runs the API marks, in a heading and after its references", () => {
    fixture.componentRef.setInput("changeLine", false)
    setData(
      fixture,
      makeVerse({
        text: [
          { type: "section", tag: "s2", text: "Cântico " },
          { type: "text", text: "Abbá", italic: true },
          { type: "references", text: "(Mc 14,36)" },
          { type: "text", text: "Não cometerás adultério", italic: true },
          { type: "text", text: " disse" },
        ],
      }),
    )
    fixture.detectChanges()

    const styleOf = (text: string): string => {
      const run = Array.from(
        fixture.nativeElement.querySelectorAll(
          "span",
        ) as NodeListOf<HTMLElement>,
      ).find((span) => span.textContent === text) as HTMLElement
      return getComputedStyle(run).fontStyle
    }
    expect(styleOf("Abbá")).toBe("italic")
    expect(styleOf("Não cometerás adultério")).toBe("italic")
    expect(styleOf(" disse")).toBe("normal")
  })

  describe("references in a heading", () => {
    // "(Mc 4,21; 9,50)": two links between the edition's own punctuation.
    const text = "(Mc 4,21; 9,50)"
    const reference = (match: string, index: number) =>
      ({ match, index, book: "mrk", chapter: 4 }) as BibleReference

    beforeEach(() => {
      mockBibleRef.extract.mockReturnValue([
        reference("Mc 4,21", 1),
        reference("9,50", 10),
      ])
      fixture.componentRef.setInput("changeLine", false)
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "section", tag: "s1", text: "Sal da terra" },
            { type: "references", text },
          ],
        }),
      )
      fixture.detectChanges()
    })

    it("keeps the edition's spacing around the links", () => {
      const references: HTMLElement =
        fixture.nativeElement.querySelector(".references")
      expect(references.textContent?.trim()).toBe(text)
    })

    it("keeps the closing dash on the heading's last line", () => {
      const sections: HTMLElement[] = Array.from(
        fixture.nativeElement.querySelectorAll(".section .section"),
      )
      expect(sections[sections.length - 1].textContent).toBe("\u00a0— ")
    })
  })

  // Ez 34 at the largest sizes: «pastor» broke «PASTO/R» beside the number.
  describe("a heading that runs into the text, beside the chapter number", () => {
    it("goes below the number, its words whole, at the largest text sizes", () => {
      const host = fixture.nativeElement as HTMLElement
      const container = document.createElement("div")
      container.className = "text-container large-text"
      // Room beside the number for «O», none for «pastor».
      container.style.cssText =
        "width: 320px; overflow-wrap: anywhere; font-size: 40px"
      const number = document.createElement("div")
      number.style.cssText = "float: left; width: 250px; height: 80px"
      host.before(container)
      container.append(number, host)

      fixture.componentRef.setInput("changeLine", false)
      fixture.componentRef.setInput("besideChapterNumber", true)
      setData(
        fixture,
        makeVerse({
          bookId: "ezk",
          chapterNumber: 34,
          number: 1,
          text: [
            { type: "section", tag: "s1", text: "O pastor e o rebanho" },
            { type: "text", text: "Foi-me dirigida a palavra" },
          ],
        }),
      )
      fixture.detectChanges()
      const box = (
        host.querySelector("[data-section-heading]") as HTMLElement
      ).getBoundingClientRect()
      const numberBottom = number.getBoundingClientRect().bottom
      container.replaceWith(host)

      expect(box.top).toBeGreaterThanOrEqual(numberBottom)
    })
  })

  // Is 14,23: the verse ends on the heading of the next oracle, and verse 24
  // opens with poetry, so the heading is centred on lines of its own. As a
  // block box inside the inline text, Safari drew it over the verse's last
  // lines in the page-by-page view and justified the line before it.
  describe("a centred heading", () => {
    const isaiah14v23 = () =>
      makeVerse({
        bookId: "isa",
        chapterNumber: 14,
        number: 23,
        text: [
          { type: "text", text: "Reduzi-la-ei a um ninho de ouriços" },
          { type: "section", tag: "s2", text: "Oráculo contra os assírios" },
          { type: "references", text: "(10,5-16)" },
        ],
      })

    function render(inputs: { changeLine: boolean; beside: boolean }) {
      fixture.componentRef.setInput("changeLine", inputs.changeLine)
      fixture.componentRef.setInput("besideChapterNumber", inputs.beside)
      fixture.componentRef.setInput("nextIsQuote", true)
      setData(fixture, isaiah14v23())
      fixture.detectChanges()
      return fixture.nativeElement.querySelector(".center") as HTMLElement
    }

    it("is an inline-block a line wide, not a block box", () => {
      const heading = render({ changeLine: true, beside: false })

      // A line wide, so it never shares a line with the text around it.
      const line = (fixture.nativeElement as HTMLElement).parentElement
      expect(getComputedStyle(heading).display).toBe("inline-block")
      expect(heading.getBoundingClientRect().width).toBeCloseTo(
        line?.getBoundingClientRect().width ?? 0,
        0,
      )
    })

    it("ends the line of text before it with a forced break", () => {
      const heading = render({ changeLine: true, beside: false })

      const rest = heading.previousElementSibling
      expect(rest?.className).toBe("pageRest")
      expect(rest?.previousElementSibling?.tagName).toBe("BR")
    })

    it("stays a table beside the chapter number, which it would drop below", () => {
      const heading = render({ changeLine: false, beside: true })

      expect(getComputedStyle(heading).display).toBe("table")
      // Only the page rest, which is nothing until a page needs it.
      const rest = heading.previousElementSibling
      expect(rest?.className).toBe("pageRest")
      expect(rest?.previousElementSibling).toBeNull()
    })

    // At the largest sizes the number left it a word's width or less: «O BOM
    // PASTOR» broke «PASTO/R», one letter a line at 320 px.
    it("goes below the chapter number, a line wide, at the largest text sizes", () => {
      const host = fixture.nativeElement as HTMLElement
      const container = document.createElement("div")
      container.className = "text-container large-text"
      container.style.width = "800px"
      const number = document.createElement("div")
      number.style.cssText = "float: left; width: 100px; height: 40px"
      host.before(container)
      container.append(number, host)

      const heading = render({ changeLine: false, beside: true })
      const box = heading.getBoundingClientRect()
      const numberBottom = number.getBoundingClientRect().bottom
      container.replaceWith(host)

      expect(box.top).toBeGreaterThanOrEqual(numberBottom)
      expect(box.width).toBeCloseTo(800, 0)
    })

    // Below the largest sizes the number could still leave it a few words:
    // «O BOM / PASTOR» on lines of its own beside it at 170% on a phone.
    describe("where the number leaves it a few words' width", () => {
      function besideNumber(numberWidth: number) {
        const host = fixture.nativeElement as HTMLElement
        const container = document.createElement("div")
        container.style.cssText = "width: 400px; font-size: 20px"
        const number = document.createElement("div")
        number.style.cssText = `float: left; width: ${numberWidth}px; height: 40px`
        host.before(container)
        container.append(number, host)

        const heading = render({ changeLine: false, beside: true })
        const box = heading.getBoundingClientRect()
        const numberBox = number.getBoundingClientRect()
        container.replaceWith(host)
        return { box, numberBox }
      }

      it("goes below the number when less than 8 ems are left", () => {
        const { box, numberBox } = besideNumber(250)

        expect(box.top).toBeGreaterThanOrEqual(numberBox.bottom)
        expect(box.right).toBeLessThanOrEqual(400 + numberBox.left)
      })

      it("stays beside it with room for them", () => {
        const { box, numberBox } = besideNumber(150)

        expect(box.top).toBeLessThan(numberBox.bottom)
        expect(box.left).toBeGreaterThanOrEqual(numberBox.right)
      })
    })

    it("leaves a heading that runs into the text inline, with no break before it", () => {
      fixture.componentRef.setInput("changeLine", true)
      setData(
        fixture,
        makeVerse({
          text: [{ type: "section", tag: "s2", text: "Israel regressa" }],
        }),
      )
      fixture.detectChanges()

      const heading = fixture.nativeElement.querySelector(
        ":scope > .section",
      ) as HTMLElement
      expect(heading.classList).not.toContain("center")
      expect(getComputedStyle(heading).display).toBe("inline")
      expect(heading.previousElementSibling).toBeNull()
    })

    // Justified, Mt 5's "As Bem-aventuranças", alone on its line beside the
    // chapter number, was spread into "As          Bem-aventuranças".
    it("keeps a run-in heading's words together in justified text", () => {
      const host = fixture.nativeElement as HTMLElement
      fixture.componentRef.setInput("changeLine", false)
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "section", tag: "s2", text: "As Bem-aventuranças" },
            { type: "references", text: "(Lc 6,20-26)" },
          ],
        }),
      )
      fixture.detectChanges()

      const words = host.querySelector("[data-section-heading]") as HTMLElement
      host.style.cssText = "display: block; white-space: nowrap"
      const natural = words.getBoundingClientRect().width
      // Room for the heading, not its reference: the line ends with it.
      host.style.cssText = `display: block; width: ${natural + 40}px; text-align: justify`

      // No space in it was stretched to fill the line.
      expect(words.getBoundingClientRect().width).toBeCloseTo(natural, 0)
    })

    // Beside the chapter number it can't be an inline-block, and Safari has no
    // text-justify: «As      Bem-aventuranças» on the open iPhone Duo. Outside
    // .bookBlock here, so without the rule that hides it in Chromium.
    it("stretches no space of a justified heading beside the chapter number", () => {
      const host = fixture.nativeElement as HTMLElement
      const text = "(Mc 4,1-9; Lc 8,4-8)"
      mockBibleRef.extract.mockReturnValue([
        { match: "Mc 4,1-9", index: 1, book: "mrk", chapter: 4, verses: [] },
        { match: "Lc 8,4-8", index: 11, book: "luk", chapter: 8, verses: [] },
      ])
      fixture.componentRef.setInput("changeLine", false)
      fixture.componentRef.setInput("besideChapterNumber", true)
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "section", tag: "s2", text: "Parábola do bom semeador" },
            { type: "references", text },
          ],
        }),
      )
      fixture.detectChanges()
      expect(host.textContent?.replace(/\s+/g, " ").trim()).toBe(
        `Parábola do bom semeador ${text} —`,
      )
      // One stop for VoiceOver, not one a word, and still a heading.
      const heading = host.querySelector("[data-section-heading]")
      expect(heading?.getAttribute("role")).toBe("text")
      expect(heading?.parentElement?.getAttribute("role")).toBe("heading")

      // Every space's width, column by column.
      for (let width = 120; width <= 420; width += 10) {
        host.style.cssText = `display: block; width: ${width}px; text-align: justify`
        const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) {
          const node = walker.currentNode as Text
          for (const { index } of node.data.matchAll(/[ \u00a0]/g)) {
            const range = document.createRange()
            range.setStart(node, index)
            range.setEnd(node, index + 1)
            const space = range.getBoundingClientRect().width
            expect(space, `«${node.data}» at ${width}px`).toBeLessThan(10)
          }
        }
        // The dash stays with the reference's end, never starting a line.
        const marks = host.querySelectorAll(".headingMark")
        const reference = host.querySelector(".references") as HTMLElement
        expect(
          marks[marks.length - 1].getClientRects()[0].bottom,
          `the dash at ${width}px`,
        ).toBeGreaterThan([...reference.getClientRects()].at(-1)?.top ?? 0)
        expect(
          marks[marks.length - 1].getClientRects()[0].top,
          `the dash at ${width}px`,
        ).toBeLessThan([...reference.getClientRects()].at(-1)?.bottom ?? 0)
      }
    })

    // An inline-block takes the column's width, not what the floated chapter
    // number leaves: a long heading beside it dropped below the number.
    it("lets a run-in heading beside the chapter number wrap beside it", () => {
      const host = fixture.nativeElement as HTMLElement
      host.style.cssText = "display: block; width: 260px"
      const number = document.createElement("div")
      number.style.cssText = "float: left; width: 60px; height: 40px"
      host.before(number)
      try {
        fixture.componentRef.setInput("changeLine", false)
        fixture.componentRef.setInput("besideChapterNumber", true)
        setData(
          fixture,
          makeVerse({
            text: [
              {
                type: "section",
                tag: "s2",
                text: "Parábola do semeador e explicação da parábola",
              },
            ],
          }),
        )
        fixture.detectChanges()

        const words = host.querySelector(
          "[data-section-heading]",
        ) as HTMLElement
        expect(words.getClientRects()[0].top).toBeLessThan(
          number.getBoundingClientRect().bottom,
        )
      } finally {
        number.remove()
      }
    })

    // Its last word is kept with the space after it, but still has to break.
    it("breaks a long word beside the chapter number before it overflows", () => {
      const host = fixture.nativeElement as HTMLElement
      host.style.cssText =
        "display: block; width: 160px; overflow-wrap: anywhere"
      const number = document.createElement("div")
      number.style.cssText = "float: left; width: 60px; height: 40px"
      host.before(number)
      try {
        fixture.componentRef.setInput("changeLine", false)
        fixture.componentRef.setInput("besideChapterNumber", true)
        setData(
          fixture,
          makeVerse({
            text: [
              { type: "section", tag: "s2", text: "As Bem-aventuranças" },
              { type: "references", text: "(Lc 6,20-26)" },
            ],
          }),
        )
        fixture.detectChanges()

        const words = host.querySelector(
          "[data-section-heading]",
        ) as HTMLElement
        const edge = host.getBoundingClientRect().right
        for (const letter of words.querySelectorAll(".kept-space")) {
          expect(letter.getBoundingClientRect().right).toBeLessThanOrEqual(edge)
        }
        // «As Bem-» beside the number, the rest under it.
        const range = document.createRange()
        const long = [...(words.firstElementChild?.childNodes ?? [])].find(
          (n) => n.textContent?.startsWith("Bem-"),
        ) as Text
        range.setStart(long, 0)
        range.setEnd(long, 1)
        expect(range.getBoundingClientRect().top).toBeCloseTo(
          words.getBoundingClientRect().top,
          0,
        )
      } finally {
        number.remove()
      }
    })

    // «O SENHOR é o Bom Pastor (Ez 34,11)»: the heading goes on in runs of text.
    it("keeps the colour and spaces of the runs a heading goes on in", () => {
      const host = fixture.nativeElement as HTMLElement
      fixture.componentRef.setInput("changeLine", false)
      fixture.componentRef.setInput("besideChapterNumber", true)
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "section", tag: "s2", text: "O " },
            { type: "text", text: "Senhor", allCaps: true },
            { type: "text", text: " é o Bom Pastor" },
            { type: "references", text: "(Ez 34,11)" },
          ],
        }),
      )
      fixture.detectChanges()

      const heading = host.querySelector(
        "[data-section-heading]",
      ) as HTMLElement
      heading.style.color = "rgb(1, 2, 3)"
      for (const span of heading.querySelectorAll(".kept-space")) {
        expect(getComputedStyle(span).color, span.textContent ?? "").toBe(
          "rgb(1, 2, 3)",
        )
      }
      // The space before the reference is boxed with the last run's last letter.
      expect(heading.textContent).toBe("O Senhor é o Bom Pastor ")
      expect(host.querySelector(".references")?.textContent?.trim()).toBe(
        "(Ez 34,11)",
      )
      expect(host.querySelector(".references")?.textContent).not.toMatch(/^\s/)
    })

    // «Senhor| é o Bom Pastor»: the run's first space, boxed, indented a line.
    it("starts no line with the space a heading's run begins with", () => {
      const host = fixture.nativeElement as HTMLElement
      fixture.componentRef.setInput("changeLine", false)
      fixture.componentRef.setInput("besideChapterNumber", true)
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "section", tag: "s2", text: "O " },
            { type: "text", text: "Senhor", allCaps: true },
            { type: "text", text: " é o Bom Pastor " },
            { type: "text", text: "" },
            { type: "references", text: "(Ez 34,11)" },
          ],
        }),
      )
      fixture.detectChanges()

      const heading = host.querySelector(
        "[data-section-heading]",
      ) as HTMLElement
      expect(heading.textContent).toBe("O Senhor é o Bom Pastor ")
      const spaces = [...heading.querySelectorAll(".ref-space")]
      expect(spaces.length).toBe(6)
      for (let width = 60; width <= 260; width++) {
        host.style.cssText = `display: block; width: ${width}px`
        const start = host.getBoundingClientRect().left
        for (const space of spaces) {
          expect(
            space.getBoundingClientRect().left,
            `at ${width}px`,
          ).toBeGreaterThan(start + 1)
        }
      }
    })

    // Ex 12: «par.» after a link starts with its space, boxed alone.
    it("starts no line with the space that follows a reference's link", () => {
      const host = fixture.nativeElement as HTMLElement
      const text = "(Mt 26,17 par.; Lc 8,4)"
      mockBibleRef.extract.mockReturnValue([
        { match: "Mt 26,17", index: 1, book: "mat", chapter: 26, verses: [] },
        { match: "Lc 8,4", index: 16, book: "luk", chapter: 8, verses: [] },
      ])
      fixture.componentRef.setInput("changeLine", false)
      fixture.componentRef.setInput("besideChapterNumber", true)
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "section", tag: "s2", text: "A Páscoa" },
            { type: "references", text },
          ],
        }),
      )
      fixture.detectChanges()

      const spaces = [...host.querySelectorAll(".kept-space > .ref-space")]
      expect(spaces.length).toBe(4)
      for (let width = 90; width <= 260; width++) {
        host.style.cssText = `display: block; width: ${width}px`
        const start = host.getBoundingClientRect().left
        for (const space of spaces) {
          expect(
            space.getBoundingClientRect().left,
            `at ${width}px`,
          ).toBeGreaterThan(start + 1)
        }
      }
    })

    // «Diálogo      com      Nicodemos      —»: a justified line the verse text
    // can't join stretched the heading's spaces (styles.css; Chromium, Firefox).
    describe("a run-in heading beside the chapter number in justified text", () => {
      const justifyOf = (beside: boolean, centred: boolean): string => {
        const host = fixture.nativeElement as HTMLElement
        // As the reader nests it: .bookBlock > verse-section > .section.
        const block = document.createElement("div")
        block.className = "bookBlock"
        const wrapper = document.createElement("verse-section")
        host.before(block)
        block.append(wrapper)
        wrapper.append(host)
        try {
          fixture.componentRef.setInput("changeLine", false)
          fixture.componentRef.setInput("besideChapterNumber", beside)
          fixture.componentRef.setInput("nextIsQuote", centred)
          setData(
            fixture,
            makeVerse({
              text: [
                { type: "section", tag: "s2", text: "Diálogo com Nicodemos" },
              ],
            }),
          )
          fixture.detectChanges()
          return getComputedStyle(host.querySelector(".section") as HTMLElement)
            .textJustify
        } finally {
          block.before(host)
          block.remove()
        }
      }

      it("does not stretch its spaces", () => {
        expect(justifyOf(true, false)).toBe("none")
      })

      it("leaves a heading elsewhere, or centred, as it was", () => {
        expect(justifyOf(false, false)).not.toBe("none")
        expect(justifyOf(true, true)).not.toBe("none")
      })
    })

    // In justified paged text the space inside a citation stretched:
    // «O porquê das parábolas (Mc        4,10-12;».
    it("keeps a citation's own space unstretched in justified text", () => {
      const host = fixture.nativeElement as HTMLElement
      mockBibleRef.extract.mockReturnValue([
        {
          match: "Mc 4,10-12",
          index: 1,
          book: "mrk",
          chapter: 4,
        } as BibleReference,
      ])
      fixture.componentRef.setInput("changeLine", false)
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "section", tag: "s2", text: "O porquê das parábolas" },
            { type: "references", text: "(Mc 4,10-12; Lc 8,9-10)" },
          ],
        }),
      )
      fixture.detectChanges()

      const link = host.querySelector(".references a") as HTMLElement
      expect(link).toBeTruthy()
      host.style.cssText = "display: block; white-space: nowrap"
      const natural = link.getBoundingClientRect().width
      // A narrow justified column: the line holding the link is stretched.
      const heading = host.querySelector(
        "[data-section-heading]",
      ) as HTMLElement
      const headingWidth = heading.getBoundingClientRect().width
      host.style.cssText = `display: block; width: ${headingWidth + natural + 60}px; text-align: justify`

      expect(link.getBoundingClientRect().width).toBeCloseTo(natural, 0)
    })

    // Boxing the whole link let «Ez 34» end a line and its «)» begin the
    // next: a break is allowed beside a box. Only the space inside is boxed.
    it("keeps the punctuation after a citation on its line", () => {
      const host = fixture.nativeElement as HTMLElement
      mockBibleRef.extract.mockReturnValue([
        {
          match: "Ez 34",
          index: 1,
          book: "ezk",
          chapter: 34,
        } as BibleReference,
      ])
      fixture.componentRef.setInput("changeLine", false)
      setData(
        fixture,
        makeVerse({
          text: [
            {
              type: "section",
              tag: "s2",
              text: "Alegorias da porta e do pastor",
            },
            { type: "references", text: "(Ez 34)" },
          ],
        }),
      )
      fixture.detectChanges()

      const link = host.querySelector(".references a") as HTMLElement
      const after = link.nextElementSibling as HTMLElement
      expect(after.textContent).toBe(")")
      for (let width = 120; width <= 420; width += 2) {
        host.style.cssText = `display: block; width: ${width}px; text-align: justify`
        const end = link.getClientRects()
        const lastLine = end[end.length - 1].top
        expect(after.getBoundingClientRect().top, `at ${width}px`).toBeCloseTo(
          lastLine,
          0,
        )
      }
    })

    it("leaves a centred heading's words as they were", () => {
      render({ changeLine: true, beside: false })
      const words = (fixture.nativeElement as HTMLElement).querySelector(
        "[data-section-heading]",
      ) as HTMLElement
      expect(getComputedStyle(words).display).toBe("inline")
    })
  })

  // 1 Mac 4 at 235% on a 320px phone: the link's last digit was cut off.
  it("wraps a reference longer than the line at the largest text sizes", () => {
    mockBibleRef.extract.mockReturnValue([
      {
        match: "2 Mac 8,23-29.34-36",
        book: "2mac",
        chapter: 8,
        verses: [{ type: "single", verse: 23 }],
      } as BibleReference,
    ])
    const host = fixture.nativeElement as HTMLElement
    const container = document.createElement("div")
    container.className = "text-container large-text"
    const block = document.createElement("div")
    block.className = "bookBlock"
    block.style.cssText = "width: 280px; font-size: 40px"
    container.append(block)
    host.before(container)
    block.append(host)

    fixture.componentRef.setInput("changeLine", false)
    fixture.componentRef.setInput("besideChapterNumber", false)
    setData(
      fixture,
      makeVerse({
        text: [{ type: "references", text: "(2 Mac 8,23-29.34-36)" }],
      }),
    )
    fixture.detectChanges()
    const right = block.getBoundingClientRect().right
    const link = host.querySelector("a") as Element
    // Text before the link on its line, as long as the loop says.
    const spacer = document.createElement("span")
    spacer.style.display = "inline-block"
    link.before(spacer)
    const range = document.createRange()
    // Wherever on a line the reference starts.
    const found: { spacer: number; lines: number; over: number }[] = []
    for (let width = 0; width <= 270; width += 10) {
      spacer.style.width = `${width}px`
      // Up to the first verse: "2", "Mac" and "8,23".
      const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT)
      const words: DOMRect[] = []
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent ?? ""
        if (!text.trim()) continue
        range.selectNodeContents(node)
        words.push(range.getClientRects()[0])
        if (text.includes(",")) break
      }
      found.push({
        spacer: width,
        lines: new Set(words.map((word) => Math.round(word.top))).size,
        over: Math.max(
          ...[...link.getClientRects()].map((r) => r.right - right),
        ),
      })
    }
    container.replaceWith(host)

    expect(found.filter((at) => at.lines !== 1 || at.over > 1)).toEqual([])
  })

  describe("showReturnSnackbar", () => {
    it("offers the way back to this verse", () => {
      const verse = makeVerse({ chapterNumber: 3, number: 5 })
      setData(fixture, verse)

      component.showReturnSnackbar()

      expect(toast.showReturn).toHaveBeenCalledTimes(1)

      expect(toast.showReturn).toHaveBeenCalledWith(verse)
    })
  })

  describe("getVerseQueryParams", () => {
    it("should be the shared utility function", () => {
      expect(component.getVerseQueryParams).toBeDefined()
      expect(component.getVerseQueryParams([])).toBeNull()
      expect(
        component.getVerseQueryParams([{ type: "single", verse: 3 }]),
      ).toEqual({ verseStart: 3 })
    })
  })
})
