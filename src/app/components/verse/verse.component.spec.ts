import { ChangeDetectorRef, SimpleChange } from "@angular/core"
import { type ComponentFixture, TestBed } from "@angular/core/testing"
import {
  MatBottomSheet,
  MatBottomSheetModule,
} from "@angular/material/bottom-sheet"
import { provideRouter } from "@angular/router"
import { Subject } from "rxjs"
import type { Mock } from "vitest"
import { page } from "vitest/browser"
import { AutoScrollService } from "../../services/auto-scroll.service"
import { BackButtonService } from "../../services/back-button.service"
import {
  type BibleReference,
  BibleReferenceService,
} from "../../services/bible-reference.service"
import { BookService } from "../../services/book.service"
import { KeepAwakeService } from "../../services/keep-awake.service"
import { MarksService } from "../../services/marks.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import { NativeFootnotesService } from "../../services/native-footnotes.service"
import { NotesService } from "../../services/notes.service"
import { StudyModeService } from "../../services/study-mode.service"
import { VerseSelectionService } from "../../services/verse-selection.service"
import { contrastRatio } from "../../testing/contrast"
import { forceColors, systemColor } from "../../testing/forced-colors"
import { createSpyObj, type SpyObj } from "../../testing/spy-obj"
import { VerseComponent } from "./verse.component"

const TRANSPARENT = "rgba(0, 0, 0, 0)"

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

function setData(fixture: ComponentFixture<VerseComponent>, data: Verse): void {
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

describe("VerseComponent", () => {
  let component: VerseComponent
  let fixture: ComponentFixture<VerseComponent>
  let mockBibleRef: SpyObj<BibleReferenceService>
  let mockBottomSheet: MatBottomSheet
  let dismissed: Subject<void>
  let dismissSheet: Mock

  beforeEach(async () => {
    mockBibleRef = createSpyObj("BibleReferenceService", ["extract"])
    mockBibleRef.extract.mockReturnValue([])

    await TestBed.configureTestingModule({
      imports: [VerseComponent, MatBottomSheetModule],
      providers: [
        provideRouter([]),
        { provide: BibleReferenceService, useValue: mockBibleRef },
      ],
    }).compileComponents()

    fixture = TestBed.createComponent(VerseComponent)
    component = fixture.componentInstance
    mockBottomSheet = (
      component as unknown as {
        bottomSheet: MatBottomSheet
      }
    ).bottomSheet
    dismissed = new Subject<void>()
    dismissSheet = vi.fn().mockName("dismiss")
    vi.spyOn(mockBottomSheet, "open").mockReturnValue({
      dismiss: dismissSheet,
      afterDismissed: () => dismissed.asObservable(),
    } as unknown as ReturnType<MatBottomSheet["open"]>)
    // The footnote marker's own sheet is what these specs look at: the shared
    // note sheet has its own (NotesService).
    vi.spyOn(TestBed.inject(NotesService), "openForFootnotes").mockReturnValue(
      false,
    )
  })

  // Verse numbers are small text: the dark theme's crimson was 3.8:1 on the
  // page, under the 4.5:1 they need; on the website too.
  it.each([
    ["the website", "rgb(226, 154, 134)", "rgb(25, 21, 18)"],
    ["the apps", "rgb(255, 69, 58)", "rgb(18, 18, 18)"],
  ])(
    "has readable verse numbers in the dark theme, on %s",
    (where, number, page) => {
      document.documentElement.classList.add("dark-theme")
      document.body.classList.toggle("native-chrome", where === "the apps")
      try {
        setData(fixture, makeVerse({ number: 3, verseLabel: "3" }))
        fixture.detectChanges()
        const { color } = getComputedStyle(
          fixture.nativeElement.querySelector(".verseNumber"),
        )
        expect(color).toBe(number)
        expect(contrastRatio(color, page)).toBeGreaterThanOrEqual(4.5)
      } finally {
        document.documentElement.classList.remove("dark-theme")
        document.body.classList.remove("native-chrome")
      }
    },
  )

  // A link is built from the book's address, not from the text as printed,
  // which production answers with a 404 ("/gen/2", "/2%20sm/21").
  it("links a reference to its book's own address", () => {
    vi.spyOn(TestBed.inject(BookService), "getBooks").mockReturnValue([
      { id: "gen", abrv: "Gn", shortName: "Génesis", chapterCount: 50 },
      { id: "2sa", abrv: "2 Sm", shortName: "2 Samuel", chapterCount: 24 },
    ] as Book[])
    mockBibleRef.extract.mockReturnValue([
      { match: "2,4", index: 0, book: "gen", chapter: 2 },
      { match: "2 Sm 21", index: 5, book: "2 Sm", chapter: 21 },
    ])
    setData(
      fixture,
      makeVerse({
        bookId: "psa",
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
    ])
  })

  it("should create", () => {
    setData(fixture, makeVerse())
    fixture.detectChanges()
    expect(component).toBeTruthy()
  })

  // Read along (+365): the verse is underlined, not the space before its
  // number, which justified text widens.
  it("underlines the verse being read, not the space before its number", () => {
    setData(fixture, makeVerse({ number: 2 }))
    fixture.nativeElement.classList.add("verse-reading")
    fixture.detectChanges()
    const color = (selector: string) =>
      getComputedStyle(fixture.nativeElement.querySelector(selector))
        .textDecorationColor
    expect(color(".verseLead")).toBe("rgba(0, 0, 0, 0)")
    expect(color(".verseRun:not(.verseLead)")).not.toBe("rgba(0, 0, 0, 0)")
  })

  // Ester's Greek additions are stored as verses after the one they trail, so
  // a verse's position is not what the page prints.
  describe("supplements", () => {
    const host = () => fixture.nativeElement as HTMLElement
    const printed = () => host().querySelector(".verseNumber")?.textContent

    it("prints a verse's label, not its position", () => {
      setData(fixture, makeVerse({ number: 18, numberLabel: "1" }))
      fixture.detectChanges()
      expect(printed()).toBe("1")
    })

    it("prints the position when there is no label", () => {
      setData(fixture, makeVerse({ number: 5 }))
      fixture.detectChanges()
      expect(printed()).toBe("5")
    })

    it("prints the supplement's letter where the chapter number goes", () => {
      setData(
        fixture,
        makeVerse({
          number: 0,
          verseLabel: "front",
          chapterNumber: 1,
          chapterLabel: "A",
          text: [
            { type: "section", tag: "s2", text: "Um sonho" },
          ] as TextType[],
        }),
      )
      fixture.detectChanges()
      const mark = host().querySelector(".chapterNumber")
      expect(mark?.textContent?.trim()).toBe("A")
      expect(mark?.classList).toContain("supplementMark")
      expect(getComputedStyle(mark as Element).fontStyle).toBe("italic")
    })

    it("prints a mid-chapter supplement's letter at its heading, or its first line", () => {
      const letter = () =>
        host().querySelector(".chapterNumber")?.textContent?.trim()
      setData(
        fixture,
        makeVerse({
          number: 17,
          supplementLetter: "C",
          text: [
            { type: "text", text: "Fim." },
            { type: "section", tag: "s2", text: "Oração" },
          ] as TextType[],
        }),
      )
      fixture.detectChanges()
      expect(component.chapterNumberDisplayIndex).toBe(1)
      expect(letter()).toBe("C")

      setData(
        fixture,
        makeVerse({
          number: 1,
          supplementLetter: "D",
          text: [{ type: "text", text: "Ao terceiro dia" }] as TextType[],
        }),
      )
      fixture.detectChanges()
      expect(component.chapterNumberDisplayIndex).toBe(0)
      expect(letter()).toBe("D")
    })

    it("labels the notes of a supplement's verse with its printed number", () => {
      setData(
        fixture,
        makeVerse({
          number: 18,
          numberLabel: "1",
          text: [
            { type: "text", text: "Texto" },
            { type: "footnote", text: "nota", reference: "1" },
          ] as TextType[],
        }),
      )
      expect(component.notesLabel).toBe("Notas do versículo 1")
    })

    it("prints the label on a verse opening with a quote too", () => {
      setData(
        fixture,
        makeVerse({
          number: 18,
          numberLabel: "1",
          text: [
            { type: "quote", text: "Poesia", identLevel: 1 },
          ] as TextType[],
        }),
      )
      fixture.detectChanges()
      expect(
        (fixture.nativeElement as HTMLElement).querySelector(
          ".quoteVerseNumber .verseNumber",
        )?.textContent,
      ).toBe("1")
    })

    it("breaks the line ahead of the chapter number at the closing heading", () => {
      setData(
        fixture,
        makeVerse({
          number: 17,
          chapterNumberStarts: true,
          text: [
            { type: "text", text: "Fim do sonho." },
            { type: "section", tag: "s2", text: "Banquete" },
          ] as TextType[],
        }),
      )
      fixture.detectChanges()
      expect(
        (fixture.nativeElement as HTMLElement).querySelector(".chapterNumber")
          ?.previousElementSibling?.tagName,
      ).toBe("BR")
    })

    it("prints a supplement's letter beside the first text that shows", () => {
      setData(
        fixture,
        makeVerse({
          number: 1,
          supplementLetter: "D",
          text: [
            { type: "text", text: " " },
            { type: "text", text: "Ao terceiro dia" },
          ] as TextType[],
        }),
      )
      fixture.detectChanges()
      expect(component.chapterNumberDisplayIndex).toBe(1)
      expect(
        (fixture.nativeElement as HTMLElement)
          .querySelector(".chapterNumber")
          ?.textContent?.trim(),
      ).toBe("D")
    })

    it("keeps the closing heading, its dash and the chapter number upright", () => {
      setData(
        fixture,
        makeVerse({
          number: 17,
          supplement: true,
          chapterNumberStarts: true,
          text: [
            { type: "text", text: "Fim do sonho." },
            { type: "section", tag: "s2", text: "Banquete" },
          ] as TextType[],
        }),
      )
      fixture.detectChanges()
      const host = fixture.nativeElement as HTMLElement
      const style = (selector: string) =>
        getComputedStyle(host.querySelector(selector) as Element).fontStyle
      expect(style(".chapterNumber")).toBe("normal")
      expect(style("[data-section-heading]")).toBe("normal")
      expect(style(".headingMark:not([data-section-heading])")).toBe("normal")
    })

    it("puts the number at the first of two consecutive closing headings", () => {
      setData(
        fixture,
        makeVerse({
          number: 17,
          chapterNumberStarts: true,
          text: [
            { type: "text", text: "Fim do sonho." },
            { type: "section", tag: "s2", text: "Oração", supplement: true },
            { type: "section", tag: "s2", text: "Banquete" },
          ] as TextType[],
        }),
      )
      expect(component.chapterNumberDisplayIndex).toBe(1)
      setData(
        fixture,
        makeVerse({
          number: 17,
          supplementLetter: "C",
          text: [
            { type: "text", text: "Fim." },
            { type: "section", tag: "s2", text: "Oração" },
            { type: "section", tag: "s2", text: "Outra" },
          ] as TextType[],
        }),
      )
      expect(component.chapterNumberDisplayIndex).toBe(1)
    })

    it("puts no line break before a letter that opens the verse's text", () => {
      setData(
        fixture,
        makeVerse({
          number: 1,
          supplementLetter: "D",
          text: [
            { type: "text", text: " " },
            { type: "text", text: "Ao terceiro dia" },
          ] as TextType[],
        }),
      )
      fixture.detectChanges()
      expect(
        (fixture.nativeElement as HTMLElement).querySelector(".chapterNumber")
          ?.previousElementSibling?.tagName,
      ).not.toBe("BR")
    })

    it("marks a supplement's verse, set in italics", () => {
      setData(fixture, makeVerse({ number: 1, supplement: true }))
      fixture.detectChanges()
      const host = fixture.nativeElement as HTMLElement
      expect(host.classList).toContain("supplement")
      expect(getComputedStyle(host).fontStyle).toBe("italic")

      setData(fixture, makeVerse({ number: 2 }))
      fixture.detectChanges()
      expect(host.classList).not.toContain("supplement")
    })

    it("prints the chapter number at the heading ending the supplement", () => {
      setData(
        fixture,
        makeVerse({
          number: 17,
          chapterNumber: 1,
          chapterNumberStarts: true,
          text: [
            { type: "text", text: "Fim do sonho." },
            { type: "section", tag: "s2", text: "Banquete" },
          ] as TextType[],
        }),
      )
      fixture.detectChanges()
      expect(component.chapterNumberDisplayIndex).toBe(1)
      expect(host().querySelector(".chapterNumber")?.textContent?.trim()).toBe(
        "1",
      )
    })
  })

  describe("ngOnChanges — chapterNumberDisplayIndex", () => {
    it("should be -1 for regular verses (number > 0)", () => {
      setData(fixture, makeVerse({ number: 5 }))
      expect(component.chapterNumberDisplayIndex).toBe(-1)
    })

    it("should target s2 section index for verse 0 with s2 section", () => {
      setData(
        fixture,
        makeVerse({
          number: 0,
          text: [
            { type: "text", text: "intro" },
            {
              type: "section",
              tag: "s2",
              text: "Section Title",
            },
            { type: "text", text: "more" },
          ],
        }),
      )
      expect(component.chapterNumberDisplayIndex).toBe(1)
    })

    it("should target last element for verse 0 without s2 section", () => {
      setData(
        fixture,
        makeVerse({
          number: 0,
          text: [
            { type: "text", text: "intro" },
            { type: "text", text: "more" },
          ],
        }),
      )
      expect(component.chapterNumberDisplayIndex).toBe(1)
    })

    it("should target the first s2 if multiple s2 sections exist", () => {
      setData(
        fixture,
        makeVerse({
          number: 0,
          text: [
            {
              type: "section",
              tag: "s1",
              text: "Main",
            },
            {
              type: "section",
              tag: "s2",
              text: "First Sub",
            },
            {
              type: "section",
              tag: "s2",
              text: "Second Sub",
            },
          ],
        }),
      )
      expect(component.chapterNumberDisplayIndex).toBe(1)
    })
  })

  it("draws a part heading's page rest after its line breaks", () => {
    setData(
      fixture,
      makeVerse({
        text: [
          { type: "text", text: "as nossas obras." },
          { type: "section", tag: "s1", text: "PRIMEIRA SECÇÃO" },
        ],
      }),
    )
    fixture.detectChanges()

    const rest = fixture.nativeElement.querySelector(".pageRest") as Element
    expect(rest.previousElementSibling?.tagName).toBe("BR")
    expect(rest.nextElementSibling?.tagName).toBe("H3")
  })

  it("keeps the wider top margin for a part heading that opens its verse", () => {
    setData(
      fixture,
      makeVerse({
        number: 2,
        text: [{ type: "section", tag: "ms", text: "V. Segunda coleção" }],
      }),
    )
    fixture.detectChanges()

    const heading = fixture.nativeElement.querySelector("h3") as HTMLElement
    const style = getComputedStyle(heading)
    expect(Number.parseFloat(style.marginTop)).toBeCloseTo(
      Number.parseFloat(style.fontSize),
      0,
    )
  })

  describe("ngOnChanges — hasFootnotes", () => {
    it("should be false when no footnotes present", () => {
      setData(
        fixture,
        makeVerse({
          text: [{ type: "text", text: "plain text" }],
        }),
      )
      expect(component.hasFootnotes).toBe(false)
    })

    it("should be true when footnotes are present", () => {
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "text", text: "some text" },
            { type: "footnote", text: "note content", reference: "a" },
          ],
        }),
      )
      expect(component.hasFootnotes).toBe(true)
    })
  })

  describe("ngOnChanges — parsedReferences", () => {
    it("should pre-compute references for text entries of type references", () => {
      mockBibleRef.extract.mockReturnValue([])

      setData(
        fixture,
        makeVerse({
          text: [
            { type: "text", text: "verse text" },
            { type: "references", text: "Gn 1,1" },
          ],
        }),
      )

      expect(component.parsedReferences.has(1)).toBe(true)
      expect(component.parsedReferences.has(0)).toBe(false)
    })

    it("should not compute references for non-reference text types", () => {
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "text", text: "plain" },
            { type: "paragraph", text: " " },
          ],
        }),
      )

      expect(component.parsedReferences.size).toBe(0)
    })
  })

  it("wraps a reference longer than the line at the largest text sizes", () => {
    mockBibleRef.extract.mockReturnValue([
      {
        match: "2 Rs 23,31-25,30",
        book: "2rs",
        chapter: 23,
        verses: [{ type: "single", verse: 31 }],
      } as BibleReference,
    ])
    const host = fixture.nativeElement as HTMLElement
    const container = document.createElement("div")
    container.className = "text-container large-text"
    const block = document.createElement("div")
    block.className = "bookBlock"
    block.style.cssText = "width: 240px; font-size: 40px"
    container.append(block)
    host.before(container)
    // Room for the book at the line's end, not for its chapter too.
    block.innerHTML =
      '<span style="display: inline-block; width: 190px"></span>'
    block.append(host)

    setData(
      fixture,
      makeVerse({
        text: [{ type: "references", text: "(2 Rs 23,31-25,30)" }],
      }),
    )
    fixture.detectChanges()
    const right = block.getBoundingClientRect().right
    const rects = [
      ...(host.querySelector("a.references") as Element).getClientRects(),
    ]
    container.replaceWith(host)

    expect(rects.length).toBeGreaterThan(0)
    for (const rect of rects) expect(rect.right).toBeLessThanOrEqual(right + 1)
  })

  describe("getFirstTextType", () => {
    it("should return the type of the first non-footnote, non-references element", () => {
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "footnote", text: "note", reference: "a" },
            { type: "references", text: "ref" },
            {
              type: "quote",
              text: "quoted",
              identLevel: 1,
            },
          ],
        }),
      )
      expect(component.getFirstTextType()).toBe("quote")
    })

    it("should return undefined when all elements are footnotes or references", () => {
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "footnote", text: "note", reference: "a" },
            { type: "references", text: "ref" },
          ],
        }),
      )
      expect(component.getFirstTextType()).toBeUndefined()
    })
  })

  describe("isFirstDisplayableElement", () => {
    it("should return true for the first displayable element index", () => {
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "footnote", text: "note", reference: "a" },
            {
              type: "text",
              text: "first visible",
            },
          ],
        }),
      )
      expect(component.isFirstDisplayableElement(1)).toBe(true)
      expect(component.isFirstDisplayableElement(0)).toBe(false)
    })
  })

  describe("isInSection", () => {
    it("should return true when an s2 section precedes the position", () => {
      const data: TextType[] = [
        { type: "section", tag: "s2", text: "title" },
        { type: "text", text: "in section" },
      ]
      setData(fixture, makeVerse({ text: data }))
      expect(component.isInSection(data, 1)).toBe(true)
    })

    it("should return false when a paragraph precedes the s2 section", () => {
      const data: TextType[] = [
        { type: "section", tag: "s2", text: "title" },
        { type: "paragraph", text: " " },
        {
          type: "text",
          text: "after paragraph",
        },
      ]
      setData(fixture, makeVerse({ text: data }))
      expect(component.isInSection(data, 2)).toBe(false)
    })

    it("should return false when a quote precedes the position", () => {
      const data: TextType[] = [
        { type: "section", tag: "s2", text: "title" },
        {
          type: "quote",
          text: "quoted",
          identLevel: 1,
        },
        { type: "text", text: "after quote" },
      ]
      setData(fixture, makeVerse({ text: data }))
      expect(component.isInSection(data, 2)).toBe(false)
    })

    it("should return false when no s2 section exists before position", () => {
      const data: TextType[] = [
        { type: "text", text: "just text" },
        { type: "text", text: "more text" },
      ]
      setData(fixture, makeVerse({ text: data }))
      expect(component.isInSection(data, 1)).toBe(false)
    })
  })

  describe("getDataForSection", () => {
    it("should collect elements until a paragraph is found", () => {
      setData(
        fixture,
        makeVerse({
          text: [
            {
              type: "section",
              tag: "s2",
              text: "title",
            },
            { type: "text", text: "in section" },
            { type: "paragraph", text: " " },
            {
              type: "text",
              text: "after paragraph",
            },
          ],
        }),
      )

      const result = component.getDataForSection(0)
      expect(result.text.length).toBe(2)
      expect(result.text[0].type).toBe("section")
      expect(result.text[1].type).toBe("text")
    })

    it("should break on quote type (except at index 0)", () => {
      setData(
        fixture,
        makeVerse({
          text: [
            {
              type: "section",
              tag: "s2",
              text: "title",
            },
            { type: "text", text: "in section" },
            {
              type: "quote",
              text: "quoted",
              identLevel: 1,
            },
            {
              type: "text",
              text: "after quote",
            },
          ],
        }),
      )

      const result = component.getDataForSection(0)
      expect(result.text.length).toBe(2)
    })

    it("should include quote at index 0 of sliced array", () => {
      setData(
        fixture,
        makeVerse({
          text: [
            {
              type: "quote",
              text: "quoted",
              identLevel: 1,
            },
            { type: "text", text: "after" },
            { type: "paragraph", text: " " },
          ],
        }),
      )

      const result = component.getDataForSection(0)
      expect(result.text.length).toBe(2)
      expect(result.text[0].type).toBe("quote")
    })

    it("should preserve verse metadata in returned data", () => {
      setData(
        fixture,
        makeVerse({
          bookId: "psa",
          chapterNumber: 23,
          number: 1,
          text: [
            { type: "text", text: "line" },
            { type: "paragraph", text: " " },
          ],
        }),
      )

      const result = component.getDataForSection(0)
      expect(result.bookId).toBe("psa")
      expect(result.chapterNumber).toBe(23)
      expect(result.number).toBe(1)
    })
  })

  describe("checkNextIsQuote", () => {
    it("should return true when next displayable element after section is a quote", () => {
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "text", text: "first" },
            { type: "footnote", text: "note", reference: "a" },
            {
              type: "quote",
              text: "quoted",
              identLevel: 1,
            },
          ],
        }),
      )
      fixture.componentRef.setInput("nextVerseStartsWithQuote", false)

      // getDataForSection(0) => [text] (breaks on quote at index > 0)
      // lastElementIndex = 0 + 1 - 1 = 0
      // Next displayable after index 0: footnote at 1 is skipped, quote at 2 is found
      const result = component.checkNextIsQuote(0)
      expect(result).toBe(true)
    })

    it("should return false when next displayable element is a paragraph", () => {
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "text", text: "first" },
            { type: "paragraph", text: " " },
            {
              type: "quote",
              text: "quoted",
              identLevel: 1,
            },
          ],
        }),
      )
      fixture.componentRef.setInput("nextVerseStartsWithQuote", false)

      // getDataForSection(0) => [text] (breaks on paragraph)
      // lastElementIndex = 0 + 1 - 1 = 0
      // Next displayable after index 0: paragraph at 1 is displayable, not quote
      expect(component.checkNextIsQuote(0)).toBe(false)
    })

    it("should fall back to nextVerseStartsWithQuote when no more elements", () => {
      setData(
        fixture,
        makeVerse({
          text: [
            {
              type: "text",
              text: "only element",
            },
          ],
        }),
      )
      fixture.componentRef.setInput("nextVerseStartsWithQuote", true)

      expect(component.checkNextIsQuote(0)).toBe(true)
    })

    it("should return false when next element is not a quote", () => {
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "text", text: "first" },
            { type: "paragraph", text: " " },
            {
              type: "text",
              text: "not a quote",
            },
          ],
        }),
      )
      fixture.componentRef.setInput("nextVerseStartsWithQuote", false)

      expect(component.checkNextIsQuote(0)).toBe(false)
    })
  })

  describe("shouldShowParagraph", () => {
    it("should return false for verse 0", () => {
      const data = makeVerse({
        number: 0,
        text: [
          { type: "text", text: "intro" },
          { type: "paragraph", text: " " },
        ],
      })
      setData(fixture, data)

      expect(
        component.shouldShowParagraph(data, data.text[1] as Paragraph, 1),
      ).toBe(false)
    })

    it("should return true for psalms regardless of previous type", () => {
      const data = makeVerse({
        bookId: "psa",
        number: 1,
        text: [
          {
            type: "section",
            tag: "s1",
            text: "title",
          },
          { type: "paragraph", text: " " },
        ],
      })
      setData(fixture, data)

      expect(
        component.shouldShowParagraph(data, data.text[1] as Paragraph, 1),
      ).toBe(true)
    })

    it("should return false when preceded by a section", () => {
      const data = makeVerse({
        number: 1,
        text: [
          {
            type: "section",
            tag: "s1",
            text: "title",
          },
          { type: "paragraph", text: " " },
        ],
      })
      setData(fixture, data)

      expect(
        component.shouldShowParagraph(data, data.text[1] as Paragraph, 1),
      ).toBe(false)
    })

    it("should return true when preceded by text", () => {
      const data = makeVerse({
        number: 1,
        text: [
          { type: "text", text: "before" },
          { type: "paragraph", text: " " },
        ],
      })
      setData(fixture, data)

      expect(
        component.shouldShowParagraph(data, data.text[1] as Paragraph, 1),
      ).toBe(true)
    })
  })

  // Each verse with notes was two tab stops, the marker and the text, both
  // opening the same notes: about 200 per chapter.
  describe("a11y — one tab stop per verse with notes", () => {
    it("is the notes marker and the number; the text is not focusable", () => {
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "text", text: "verse text" },
            { type: "footnote", text: "note", reference: "a" },
          ],
        }),
      )
      fixture.detectChanges()
      const host = fixture.nativeElement as HTMLElement
      const stops = host.querySelectorAll("[tabindex='0']")

      // The number chooses the verse, the marker opens its notes.
      expect([...stops].map((b) => b.getAttribute("aria-label"))).toEqual([
        "Versículo 1",
        "Notas do versículo 1",
      ])
      const buttons = host.querySelectorAll("[role='button']")
      expect([...buttons].map((b) => b.getAttribute("aria-label"))).toEqual([
        "Versículo 1",
        "Notas do versículo 1",
      ])
      expect(host.querySelector(".verseRun")?.hasAttribute("tabindex")).toBe(
        false,
      )
    })

    // Ester 1 opens with an unnumbered verse (the Greek addition) carrying
    // five notes: with no number to sit beside, it had no marker, and the
    // text was no longer a stop either.
    it("gives an unnumbered verse with notes a marker of its own", () => {
      setData(
        fixture,
        makeVerse({
          bookId: "est",
          number: 0,
          verseLabel: "front",
          text: [
            { type: "section", tag: "s2", text: "Um sonho de Mardoqueu" },
            { type: "paragraph", text: "\n" },
            { type: "footnote", text: "note", reference: "A 1-11." },
            { type: "text", text: "No segundo ano do reinado de Assuero" },
          ] as TextType[],
        }),
      )
      fixture.detectChanges()
      const host = fixture.nativeElement as HTMLElement
      const stops = host.querySelectorAll<HTMLElement>("[tabindex='0']")

      expect(stops.length).toBe(1)
      expect(stops[0].classList).toContain("footnoteIndicator")
      expect(stops[0].getAttribute("aria-label")).toMatch(/^Notas de .* 1$/)

      stops[0].dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }))
      expect(mockBottomSheet.open).toHaveBeenCalled()
    })

    // A line of poetry under a heading is shown, though the heading's runs
    // are not: it had no marker.
    it("gives the marker to a quote under a heading too", () => {
      setData(
        fixture,
        makeVerse({
          number: 0,
          verseLabel: "front",
          text: [
            { type: "section", tag: "s2", text: "Título" },
            { type: "quote", text: "Linha de poesia", identLevel: 1 },
            { type: "footnote", text: "note", reference: "a" },
          ] as TextType[],
        }),
      )
      fixture.detectChanges()

      expect(
        (fixture.nativeElement as HTMLElement).querySelectorAll(
          ".footnoteIndicator[tabindex='0']",
        ).length,
      ).toBe(1)
    })
  })

  describe("deep-link highlight", () => {
    /** Mirrors what BibleReaderAnimationService puts on the <verse> host. */
    function highlightHost(): HTMLElement {
      const host = fixture.nativeElement as HTMLElement
      host.classList.add("verse-highlight")
      fixture.detectChanges()
      return host
    }

    it("should mark the text run so the stroke can be painted on it", () => {
      setData(
        fixture,
        makeVerse({
          text: [{ type: "text", text: "plain" }],
        }),
      )
      highlightHost()

      const run = fixture.nativeElement.querySelector(
        ".verseRun",
      ) as HTMLElement
      expect(run.textContent).toContain("plain")
      expect(getComputedStyle(run).backgroundColor).not.toBe(TRANSPARENT)
    })

    // Opened from «As minhas notas», a blue highlight turned the link's gold,
    // which read as a yellow or orange one.
    it("paints a link's band in the verse's own highlight colour", () => {
      vi.spyOn(TestBed.inject(MarksService), "colorOf").mockReturnValue("blue")
      setData(
        fixture,
        makeVerse({ number: 2, text: [{ type: "text", text: "plain" }] }),
      )
      fixture.detectChanges()
      const host = fixture.nativeElement as HTMLElement
      const run = host.querySelector(".verseRun:not(:empty)") as HTMLElement
      const gap = host.querySelector(
        ":scope > .verseText.verseRun",
      ) as HTMLElement
      for (const el of [run, gap]) el.style.transition = "none"
      const probe = document.createElement("span")
      probe.style.backgroundColor = "var(--mark-blue)"
      document.body.append(probe)
      const blue = getComputedStyle(probe).backgroundColor
      probe.remove()
      highlightHost()

      expect(getComputedStyle(run).backgroundColor).toBe(blue)
      // With no gap before its number.
      expect(getComputedStyle(gap).backgroundColor).toBe(blue)
      // Nor its underline, which read as the verse chosen.
      expect(getComputedStyle(run).textDecorationLine).toBe("none")
    })

    // Chosen inside a link's range, its gap went transparent: the band broke.
    it("keeps the band on the gap before a chosen verse", () => {
      TestBed.inject(VerseSelectionService).setChapter(
        { id: "gen", shortName: "Génesis" } as Book,
        1,
        [],
      )
      setData(
        fixture,
        makeVerse({ number: 2, text: [{ type: "text", text: "plain" }] }),
      )
      fixture.detectChanges()
      const host = fixture.nativeElement as HTMLElement
      host.classList.add("verse-selected")
      const gap = host.querySelector(
        ":scope > .verseText.verseRun",
      ) as HTMLElement
      gap.style.transition = "none"
      highlightHost()

      expect(getComputedStyle(gap).backgroundColor).not.toBe(TRANSPARENT)
    })

    it("should leave the run unpainted while the verse is not highlighted", () => {
      setData(
        fixture,
        makeVerse({
          text: [{ type: "text", text: "plain" }],
        }),
      )
      fixture.detectChanges()

      const run = fixture.nativeElement.querySelector(
        ".verseRun",
      ) as HTMLElement
      expect(getComputedStyle(run).backgroundColor).toBe(TRANSPARENT)
    })

    it("should never paint the inline host, whose line fragments would colour the gaps between verses", () => {
      setData(
        fixture,
        makeVerse({
          text: [{ type: "text", text: "plain" }],
        }),
      )
      const host = highlightHost()

      const style = getComputedStyle(host)
      expect(style.backgroundImage).toBe("none")
      expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)")
    })

    it("should paint the verse number so it is not left out of the stroke", () => {
      setData(
        fixture,
        makeVerse({
          number: 2,
          text: [{ type: "text", text: "plain" }],
        }),
      )
      highlightHost()

      const pair = fixture.nativeElement.querySelector(
        ".verseMarker",
      ) as HTMLElement
      const number = pair.querySelector(".verseNumber") as HTMLElement
      expect(getComputedStyle(pair).backgroundColor).not.toBe(TRANSPARENT)
      // Once: the colour is translucent.
      expect(getComputedStyle(number).backgroundColor).toBe(TRANSPARENT)
    })

    it("should wrap the space in front of a verse number in a run so the stroke does not break", () => {
      setData(
        fixture,
        makeVerse({
          number: 2,
          text: [{ type: "text", text: "plain" }],
        }),
      )
      highlightHost()

      const gap = fixture.nativeElement.querySelector(
        ".verseRun",
      ) as HTMLElement
      expect(gap.textContent).toBe(" ")
      expect(getComputedStyle(gap).backgroundColor).not.toBe(TRANSPARENT)
    })

    it("should paint a poetry verse number once, on the wrapper rather than on both it and its digits", () => {
      setData(
        fixture,
        makeVerse({
          number: 3,
          text: [
            {
              type: "quote",
              text: "a line of poetry",
              identLevel: 1,
            },
          ],
        }),
      )
      highlightHost()

      const wrapper = fixture.nativeElement.querySelector(
        ".quoteVerseNumber",
      ) as HTMLElement
      const digits = wrapper.querySelector(".verseNumber") as HTMLElement
      expect(getComputedStyle(wrapper).backgroundColor).not.toBe(TRANSPARENT)
      expect(getComputedStyle(digits).backgroundColor).toBe(TRANSPARENT)
    })

    // The line's hanging indent pulled the number out of its wrapper, a
    // sliver wide: the stroke stopped short of the number, a gap before the line.
    it("should paint a poetry verse number's stroke from the number up to its line", () => {
      setData(
        fixture,
        makeVerse({
          number: 3,
          text: [{ type: "quote", text: "a line of poetry", identLevel: 1 }],
        }),
      )
      const host = highlightHost()

      const wrapper = (
        host.querySelector(".quoteVerseNumber") as HTMLElement
      ).getBoundingClientRect()
      const digits = (
        host.querySelector(".quoteVerseNumber .verseNumber") as HTMLElement
      ).getBoundingClientRect()
      const line = (
        host.querySelector(".quoteLineWrapper") as HTMLElement
      ).getBoundingClientRect()
      expect(wrapper.left).toBeLessThanOrEqual(digits.left + 0.5)
      expect(Math.abs(wrapper.right - line.left)).toBeLessThan(0.5)
    })

    // Each typeface reaches its own height above and below the line.
    const FACES = [
      ["", '20px "Literata Variable"'],
      ["font-atkinson", '20px "Atkinson Hyperlegible Next Variable"'],
      ["font-opendyslexic", "20px OpenDyslexic"],
    ].flatMap((face) => [
      [...face, "1"],
      [...face, "1.3"],
    ])
    const setIn = async (name: string, face: string, leading: string) => {
      document.documentElement.style.setProperty("--reading-leading", leading)
      if (name) document.documentElement.classList.add(name)
      expect(await document.fonts.load(face)).not.toHaveLength(0)
    }
    afterEach(() => {
      document.documentElement.style.removeProperty("--reading-leading")
      document.documentElement.classList.remove(
        "font-atkinson",
        "font-opendyslexic",
      )
    })

    // Sl 23,2: the line's band stood a pixel above and below the number's,
    // with a rounded notch between them, and a wrapped line's band overlapped
    // the next one's, darker where the translucent colour was laid twice.
    it.each(FACES)(
      "should paint a poetry line's band level with its number's and its lines edge to edge (%s, %s, spaced %s)",
      async (name, face, leading) => {
        const host = fixture.nativeElement as HTMLElement
        const reader = document.createElement("div")
        reader.className = "bookBlock"
        reader.style.width = "200px"
        host.before(reader)
        reader.append(host)
        setData(
          fixture,
          makeVerse({
            number: 2,
            // As the API serves it: an empty element left first.
            text: [
              { type: "quote", text: "\u200b", identLevel: 1 },
              { type: "text", text: "Em verdes prados me faz descansar" },
              {
                type: "quote",
                text: "e conduz-me às águas refrescantes.",
                identLevel: 2,
              },
            ],
          }),
        )
        await setIn(name, face, leading)
        highlightHost()

        const number = (
          host.querySelector(".quoteVerseNumber") as HTMLElement
        ).getBoundingClientRect()
        const run = Array.from(
          host.querySelectorAll(".quoteLineWrapper .verseRun"),
        ).find((r) => r.textContent?.startsWith("Em verdes")) as HTMLElement
        const lines = Array.from(run.getClientRects())
        const radius = getComputedStyle(run).borderTopLeftRadius
        reader.replaceWith(host)

        expect(lines.length).toBeGreaterThan(1)
        // Within half a pixel (it was a whole one): the test page sets the text
        // half a pixel shorter than the app does.
        // Spaced wider, Chromium drops therest of a pixel above the line.
        const near = leading === "1" ? 0.6 : 1.1
        expect(Math.abs(lines[0].top - number.top)).toBeLessThan(near)
        expect(Math.abs(lines[0].bottom - number.bottom)).toBeLessThan(near)
        expect(radius).toBe("0px")
        for (let i = 1; i < lines.length; i++) {
          expect(Math.abs(lines[i].top - lines[i - 1].bottom)).toBeLessThan(0.6)
        }
      },
    )

    // Under Android's text size its web view scales lh and not em: padding
    // worked out between the two overlapped a wrapped line's bands.
    it("keeps a poetry line's padding in step where lh outgrows em", () => {
      const host = fixture.nativeElement as HTMLElement
      const reader = document.createElement("div")
      reader.className = "bookBlock"
      host.before(reader)
      reader.append(host)
      setData(
        fixture,
        makeVerse({
          number: 2,
          text: [{ type: "quote", text: "a line of poetry", identLevel: 1 }],
        }),
      )
      highlightHost()
      const run = host.querySelector(
        ".quoteLineWrapper .verseRun",
      ) as HTMLElement
      const padding = () => Number.parseFloat(getComputedStyle(run).paddingTop)

      const usual = padding()
      // Twice the line, the text's em as it was: a system size of 200%.
      run.style.lineHeight = "3.2"
      const zoomed = padding()
      reader.replaceWith(host)

      expect(usual).toBeGreaterThan(0)
      expect(zoomed).toBeCloseTo(usual * 2, 1)
    })

    function withFootnote(): HTMLElement {
      setData(
        fixture,
        makeVerse({
          number: 2,
          text: [
            { type: "text", text: "plain" },
            { type: "footnote", text: "uma nota", reference: "a" },
          ],
        }),
      )
      fixture.detectChanges()
      return fixture.nativeElement.querySelector(
        ".footnoteIndicator",
      ) as HTMLElement
    }

    it("should paint the footnote marker so it is not left out of the stroke", () => {
      const marker = withFootnote()
      // Read the style only after highlighting: reading it first starts the
      // background-color transition, and the value would be its start colour.
      highlightHost()

      const pair = marker.closest(".verseMarker") as HTMLElement
      expect(getComputedStyle(pair).backgroundColor).not.toBe(TRANSPARENT)
    })

    // The number was padded down to the text's band but the notes marker, a
    // button, could not be: Lc 15,11 showed a white notch under its icon.
    it.each(FACES)(
      "should paint the number and its notes marker as tall as the text beside them (%s, %s, spaced %s)",
      async (name, face, leading) => {
        const host = fixture.nativeElement as HTMLElement
        host.style.fontFamily = "var(--font-reading)"
        host.style.lineHeight = "calc(1.6 * var(--reading-leading))"
        withFootnote()
        await setIn(name, face, leading)
        highlightHost()

        const pair = (
          host.querySelector(".verseMarker") as HTMLElement
        ).getClientRects()[0]
        const text = Array.from(host.querySelectorAll(".verseRun"))
          .find((run) => run.textContent === "plain")
          ?.getClientRects()[0] as DOMRect
        expect(Math.abs(pair.top - text.top)).toBeLessThan(1)
        expect(Math.abs(pair.bottom - text.bottom)).toBeLessThan(1)
        expect(Math.abs(pair.right - text.left)).toBeLessThan(1)
      },
    )

    // Padding does not move an inline box but does enlarge the border box the
    // browser hit-tests, and the marker is a button: a taller one would cover
    // the line below for the 2.5s the highlight lasts.
    it("should not grow the footnote button's hit area while highlighted", () => {
      const marker = withFootnote()
      const restingPadding = getComputedStyle(marker).paddingBottom

      highlightHost()

      expect(getComputedStyle(marker).paddingBottom).toBe(restingPadding)
    })

    it("keeps a cross-reference link's own underline, read along or not", () => {
      mockBibleRef.extract.mockReturnValue([
        { book: "JHN", chapter: 1, verses: [], match: "Jo 1,1", index: 0 },
      ] as never)
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "text", text: "plain" },
            { type: "references", text: "Jo 1,1" },
          ],
        }),
      )
      fixture.detectChanges()
      const link = fixture.nativeElement.querySelector(
        "a.references",
      ) as HTMLElement
      expect(link).not.toBeNull()
      const underline = () => getComputedStyle(link).textDecorationColor
      expect(underline()).toBe(getComputedStyle(link).color)
      fixture.nativeElement.classList.add("verse-reading")
      expect(underline()).toBe(getComputedStyle(link).color)
    })

    // Zc 1,6 carries the next section's title and its range, "(1,7-6,15)".
    it("should paint no reference: one always goes with a title, never the verse", () => {
      const text = "(1,7-6,15; ver Ap 6,1-8)"
      mockBibleRef.extract.mockReturnValue([
        {
          match: "Ap 6,1-8",
          index: text.indexOf("Ap"),
          book: "Ap",
          chapter: 6,
        },
      ])
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "text", text: "as nossas obras" },
            { type: "section", tag: "s1", text: "PRIMEIRA SECÇÃO" },
            { type: "references", text },
          ],
        }),
      )
      fixture.detectChanges()
      const host = fixture.nativeElement as HTMLElement
      const painted = () =>
        [...host.querySelectorAll(".references, .references *")].filter(
          (el) => {
            const style = getComputedStyle(el)
            return (
              style.backgroundColor !== TRANSPARENT ||
              style.backgroundImage !== "none" ||
              style.textDecorationStyle === "dashed"
            )
          },
        )
      expect(host.querySelector(".references")?.textContent).toContain(
        "1,7-6,15",
      )
      // The other book's is a link.
      expect(host.querySelector("a.references")?.textContent).toBe("Ap 6,1-8")
      // No run at all, so the line under the verse +365 reads skips it too.
      expect(
        host.querySelector(".references.verseRun, .references .verseRun"),
      ).toBeNull()

      host.dataset["mark"] = "orange"
      const run = host.querySelector(".verseRun") as HTMLElement
      expect(getComputedStyle(run).textDecorationStyle).toBe("dashed")
      expect(painted()).toEqual([])

      host.classList.add("verse-selected")
      expect(getComputedStyle(run).backgroundImage).not.toBe("none")
      expect(painted()).toEqual([])

      highlightHost()
      expect(getComputedStyle(run).backgroundColor).not.toBe(TRANSPARENT)
      expect(painted()).toEqual([])
    })

    // Two rounded corners met at each join, a notch beside «Senhor».
    describe("the corners of the divine name and italics", () => {
      const run = (text: string, extra: object = {}) =>
        ({ type: "text", text, ...extra }) as const
      const name = run("Senhor", { allCaps: true })
      const aside = run("assim", { italic: true })
      const quote = (text: string, extra: object = {}) =>
        ({ type: "quote", text, identLevel: 1, ...extra }) as const
      // [left, right]: whether each corner of a run is round.
      const radii = (text: TextType[], words: string) => {
        setData(fixture, makeVerse({ number: 22, text }))
        fixture.detectChanges()
        const found = [
          ...(fixture.nativeElement as HTMLElement).querySelectorAll(
            ".verseRun",
          ),
        ].find((el) => el.textContent === words) as HTMLElement
        const style = getComputedStyle(found)
        return [style.borderTopLeftRadius, style.borderTopRightRadius].map(
          (radius) => Number.parseFloat(radius) > 0,
        )
      }

      it.each([
        ["prose", run("o ")],
        ["poetry", quote("o ")],
      ])("should square the joins in %s", (_, first) => {
        for (const special of [name, aside]) {
          const text = [first, special, run(" Deus")]
          expect(radii(text, "o ")).toEqual([true, false])
          expect(radii(text, special.text)).toEqual([false, false])
          expect(radii(text, " Deus")).toEqual([false, true])
        }
      })

      it("should square the joins across a footnote", () => {
        const note = {
          type: "footnote",
          text: "nota",
          reference: "22",
        } as const
        for (const text of [
          [run("o "), note, name],
          [name, note, run(" Deus")],
        ]) {
          expect(radii(text, "Senhor")).toEqual(
            text[0] === name ? [true, false] : [false, true],
          )
        }
      })

      it("should keep the ends of the highlight round", () => {
        expect(
          radii(
            [quote("A minha alma glorifica o Senhor", { italic: true })],
            "A minha alma glorifica o Senhor",
          ),
        ).toEqual([true, true])
        // Ex 15,3: an empty line of poetry starts the line.
        expect(
          radii([quote(""), name, run(" é o seu nome.")], "Senhor"),
        ).toEqual([true, false])
        expect(radii([run("o "), name], "Senhor")).toEqual([false, true])
        // Nothing is painted before the name: a new paragraph, a line's
        // zero-width opener.
        const paragraph = { type: "paragraph", text: "\n" } as const
        expect(radii([run("o "), paragraph, name], "Senhor")).toEqual([
          true,
          true,
        ])
        expect(
          radii([quote("um guerreiro:"), quote("\u200b"), name], "Senhor"),
        ).toEqual([true, true])
      })
    })

    it("should wrap the space after a line of poetry so the stroke does not break", () => {
      setData(
        fixture,
        makeVerse({
          number: 3,
          text: [
            {
              type: "quote",
              text: "a line of poetry",
              identLevel: 1,
            },
          ],
        }),
      )
      highlightHost()

      const runs = Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll(".verseRun"),
      ) as HTMLElement[]
      const trailing = runs.find((run) => run.textContent === " ")
      expect(trailing).toBeTruthy()
      expect(
        getComputedStyle(trailing as HTMLElement).backgroundColor,
      ).not.toBe(TRANSPARENT)
    })

    it("should not paint the quote line wrapper, whose box extends past the end of the line", () => {
      setData(
        fixture,
        makeVerse({
          number: 3,
          text: [
            {
              type: "quote",
              text: "a line of poetry",
              identLevel: 1,
            },
          ],
        }),
      )
      highlightHost()

      const wrapper = fixture.nativeElement.querySelector(
        ".quoteLineWrapper",
      ) as HTMLElement
      expect(getComputedStyle(wrapper).backgroundColor).toBe(TRANSPARENT)
    })
  })

  describe("what a tap on a verse with notes opens", () => {
    const footnote = {
      type: "footnote" as const,
      text: "note",
      reference: "1",
    }
    const render = () => {
      setData(
        fixture,
        makeVerse({ text: [{ type: "text", text: "No princípio" }, footnote] }),
      )
      fixture.detectChanges()
    }
    const text = () =>
      fixture.nativeElement.querySelector(
        ".verseRun:not(:empty)",
      ) as HTMLElement
    const asterisk = () =>
      fixture.nativeElement.querySelector(".footnoteIndicator") as HTMLElement
    // Reading hands-free: ▶ pressed in the reader.
    const play = () => {
      vi.spyOn(TestBed.inject(KeepAwakeService), "start").mockReturnValue(
        undefined,
      )
      const autoScroll = TestBed.inject(AutoScrollService)
      autoScroll.start({ scrollElement: document.createElement("div") })
      return autoScroll
    }

    afterEach(() => TestBed.inject(AutoScrollService).stop())

    it("marks them with a labelled icon, not an asterisk", () => {
      render()

      expect(asterisk().querySelector("svg.noteIcon")).toBeTruthy()
      expect(asterisk().textContent?.trim()).toBe("")
      expect(asterisk().getAttribute("aria-label")).toBe("Notas do versículo 1")
    })

    // A narrow measure broke "4" | "＊" | "«Qual" onto separate lines: the
    // fullwidth asterisk breaks like a CJK character, and the iOS app's icon,
    // an <svg>, broke away even between word joiners.
    describe("on a line too narrow for any word", () => {
      const onFirstWordLine = () => {
        setData(
          fixture,
          makeVerse({
            number: 4,
            verseLabel: "4",
            text: [{ type: "text", text: "«Qual é o homem" }, footnote],
          }),
        )
        fixture.detectChanges()
        const host = fixture.nativeElement as HTMLElement
        // Every break the text allows is taken.
        host.style.display = "block"
        host.style.width = "1px"
        const run = [...host.querySelectorAll(".verseRun")].find((el) =>
          el.textContent?.startsWith("«Qual"),
        ) as HTMLElement
        const word = document.createRange()
        word.setStart(run.firstChild as Text, 0)
        word.setEnd(run.firstChild as Text, "«Qual".length)
        const wordBox = word.getBoundingClientRect()
        // Superscripts sit high in the line, but within the word's height.
        return (marker: HTMLElement) => {
          const box = marker.getBoundingClientRect()
          return box.top < wordBox.bottom && box.bottom > wordBox.top
        }
      }
      const number = () =>
        fixture.nativeElement.querySelector(".verseNumber") as HTMLElement

      afterEach(() => document.body.classList.remove("native-chrome"))

      it("keeps the number and the asterisk with the first word", () => {
        const onWordLine = onFirstWordLine()

        expect(onWordLine(number()), "number").toBe(true)
        expect(onWordLine(asterisk()), "asterisk").toBe(true)
      })

      // There the marker's ::after is its touch target, not a word joiner.
      it("keeps the number and the iOS app's icon with the first word", () => {
        const native = TestBed.inject(NativeFootnotesService)
        vi.spyOn(native, "enabled", "get").mockReturnValue(true)
        document.body.classList.add("native-chrome")
        const onWordLine = onFirstWordLine()

        expect(asterisk().querySelector("svg.noteIcon")).toBeTruthy()
        expect(onWordLine(number()), "number").toBe(true)
        expect(onWordLine(asterisk()), "icon").toBe(true)
      })
    })

    // On the website too a tap on the text chooses the verse, as in the
    // apps: the notes open from their marker (owner, Dec 14 2026).
    it("chooses the verse from its text on the web, and leaves the notes to the marker", () => {
      const tap = vi.spyOn(TestBed.inject(VerseSelectionService), "tap")
      render()
      text().click()

      expect(tap).toHaveBeenCalledWith(component.data())
      expect(mockBottomSheet.open).not.toHaveBeenCalled()

      asterisk().click()
      expect(tap).toHaveBeenCalledTimes(1)
      expect(mockBottomSheet.open).toHaveBeenCalledTimes(1)
    })

    // Mouse-up after drag-selecting the text to copy it clicked it.
    it("leaves text being selected alone, and chooses on the next plain click", () => {
      const tap = vi.spyOn(TestBed.inject(VerseSelectionService), "tap")
      render()
      const selection = document.getSelection() as Selection
      selection.selectAllChildren(text())
      text().click()

      expect(tap).not.toHaveBeenCalled()

      selection.removeAllRanges()
      text().click()
      expect(tap).toHaveBeenCalledTimes(1)
    })

    // The marker was a 13x16 px target for a mouse.
    it("gives the marker WCAG's 24 px target, outside the text's flow", () => {
      render()
      const target = getComputedStyle(asterisk(), "::after")

      expect(matchMedia("(pointer: coarse)").matches).toBe(false)
      expect(target.width).toBe("24px")
      expect(target.height).toBe("24px")
      expect(target.position).toBe("absolute")
      const box = asterisk().getBoundingClientRect()
      const centre = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2 + 10,
      )
      expect(centre).toBe(asterisk())
    })

    // "Sl 23" was a 24 px tall target on a phone, among the words.
    describe("a cross-reference's touch target", () => {
      const render = (
        text: string,
        refs: { match: string; index: number }[],
      ) => {
        document.body.classList.add("native-chrome")
        mockBibleRef.extract.mockReturnValue(
          refs.map((ref) => ({ ...ref, book: "psa", chapter: 8 })),
        )
        setData(fixture, makeVerse({ text: [{ type: "references", text }] }))
        fixture.detectChanges()
        return Array.from(
          fixture.nativeElement.querySelectorAll("a.references"),
        ) as HTMLElement[]
      }
      afterEach(() => document.body.classList.remove("native-chrome"))

      it("reaches past the link, outside the text's flow", () => {
        const [link] = render("Sl 23", [{ match: "Sl 23", index: 0 }])
        const box = link.getBoundingClientRect()
        const target = getComputedStyle(link, "::after")

        expect(target.position).toBe("absolute")
        expect(Number.parseFloat(target.height)).toBeCloseTo(box.height + 14, 0)
        expect(Number.parseFloat(target.width)).toBeCloseTo(
          box.width + 0.4 * Number.parseFloat(getComputedStyle(link).fontSize),
          0,
        )
        const below = document.elementFromPoint(
          box.left + box.width / 2,
          box.bottom + 5,
        )
        expect(below).toBe(link)
      })

      // "Sl 8; 9": a later link paints over an earlier one, so the bare "9"
      // must not reach the 8's words.
      it.each(["20px", "10.6px"])(
        "does not cover the words of a neighbouring link at %s text",
        (fontSize) => {
          fixture.nativeElement.style.fontSize = fontSize
          const [first, second] = render("Sl 8; 9", [
            { match: "Sl 8", index: 0 },
            { match: "9", index: 6 },
          ])
          const gap =
            second.getBoundingClientRect().left -
            first.getBoundingClientRect().right
          const target = getComputedStyle(second, "::after")
          const overhang =
            (Number.parseFloat(target.width) -
              second.getBoundingClientRect().width) /
            2

          expect(overhang).toBeLessThanOrEqual(gap)
        },
      )
    })

    // It scrolled on under the sheet, carrying the verse away.
    it("stops auto-scroll as the notes open", () => {
      const autoScroll = play()
      render()
      asterisk().click()

      expect(mockBottomSheet.open).toHaveBeenCalled()
      expect(autoScroll.autoScrollEnabled).toBe(false)
    })

    // There a tap on the text shows or hides the bars (NativeChromeService).
    describe("in the iOS app", () => {
      let open: Mock

      beforeEach(() => {
        const native = TestBed.inject(NativeFootnotesService)
        vi.spyOn(native, "enabled", "get").mockReturnValue(true)
        open = vi.spyOn(native, "open").mockReturnValue(undefined)
        document.body.classList.add("native-chrome")
        render()
      })

      afterEach(() => document.body.classList.remove("native-chrome"))

      it("leaves the text alone", () => {
        text().click()
        text().dispatchEvent(new KeyboardEvent("keydown", { key: " " }))

        expect(open).not.toHaveBeenCalled()
        expect(text().getAttribute("role")).toBeNull()
        expect(text().getAttribute("tabindex")).toBeNull()
      })

      it("opens them from the marker, a finger-sized target", () => {
        asterisk().click()

        expect(open).toHaveBeenCalledTimes(1)
        const target = getComputedStyle(asterisk(), "::after")
        expect(target.width).toBe("44px")
        expect(target.height).toBe("44px")
      })

      it("stops auto-scroll as they open", () => {
        const autoScroll = play()
        asterisk().click()

        expect(open).toHaveBeenCalled()
        expect(autoScroll.autoScrollEnabled).toBe(false)
      })

      it("plays on through a tap on the text, which opens nothing", () => {
        const autoScroll = play()
        text().click()

        expect(autoScroll.autoScrollEnabled).toBe(true)
      })

      // VoiceOver read every marker as "Notas": nothing told one verse's
      // from the next.
      it("names the verse the notes are for, in poetry too", () => {
        fixture.componentRef.setInput(
          "data",
          makeVerse({
            number: 7,
            text: [
              { type: "quote", text: "Felizes os humildes", identLevel: 1 },
              footnote,
            ],
          }),
        )
        fixture.detectChanges()

        expect(
          fixture.nativeElement.querySelector(
            ".quoteVerseNumber .footnoteIndicator",
          ),
        ).toBe(asterisk())
        expect(asterisk().getAttribute("aria-label")).toBe(
          "Notas do versículo 7",
        )
      })

      // The icon is the text's colour.
      it("draws the icon in the text's colour", () => {
        const icon = asterisk().querySelector("svg") as SVGElement
        const probe = document.createElement("span")
        probe.style.color = getComputedStyle(document.documentElement)
          .getPropertyValue("--text-color")
          .trim()
        document.body.appendChild(probe)

        expect(getComputedStyle(icon).color).toBe(getComputedStyle(probe).color)
        expect(getComputedStyle(icon).stroke).toBe(getComputedStyle(icon).color)
        probe.remove()
      })

      // The 1em asterisk was too small a thing to aim at.
      it("draws the icon bigger than the glyph it replaced", () => {
        const icon = asterisk().querySelector("svg") as SVGElement
        const fontSize = parseFloat(getComputedStyle(asterisk()).fontSize)
        const { width, height } = getComputedStyle(icon)

        expect(parseFloat(width)).toBeCloseTo(fontSize * 1.2, 1)
        expect(parseFloat(height)).toBeCloseTo(fontSize * 1.2, 1)
      })

      // Riding above its verse number looked like it belonged to the line above.
      it("sits level with the verse number, not above it", () => {
        const icon = asterisk().querySelector("svg") as SVGElement
        const number = fixture.nativeElement.querySelector(
          ".verseNumber",
        ) as HTMLElement
        const fontSize = parseFloat(getComputedStyle(asterisk()).fontSize)
        const { top } = getComputedStyle(icon)

        // Moved down from its natural place by a fraction of the marker's size.
        expect(parseFloat(top)).toBeGreaterThan(0)
        expect(parseFloat(top)).toBeLessThan(fontSize * 0.5)
        expect(getComputedStyle(number).verticalAlign).toBe(
          getComputedStyle(asterisk()).verticalAlign,
        )
      })
    })
  })

  // Leaflets at Mass number most psalms one lower; the edition prints both.
  describe("a psalm's number", () => {
    const opening = (bookId: string, chapterNumber: number) =>
      makeVerse({
        bookId,
        chapterNumber,
        number: 0,
        verseLabel: "front",
        text: [{ type: "section", tag: "s2", text: "O BOM PASTOR" }],
      })
    const liturgical = () =>
      fixture.nativeElement.querySelector(".liturgicalNumber") as HTMLElement

    it("carries the liturgical number under it", () => {
      setData(fixture, opening("psa", 23))
      fixture.detectChanges()

      // Read in order: "23, (22) na liturgia" (blind playtest: it read
      // "23 na liturgia, (22)", backwards).
      expect(liturgical().textContent?.trim()).toBe(", (22) na liturgia")
      expect(liturgical().title).toContain("Numeração litúrgica")
    })

    // Two psalms here are one in the liturgy: the edition prints which verses.
    it("carries it as the text gives it", () => {
      setData(fixture, {
        ...opening("psa", 115),
        alternateNumber: "113,9-26",
      })
      fixture.detectChanges()

      expect(liturgical().textContent?.trim()).toBe(", (113,9-26) na liturgia")
    })

    it("carries none where the numberings agree, or outside the Psalms", () => {
      setData(fixture, opening("psa", 150))
      fixture.detectChanges()
      expect(liturgical()).toBeNull()

      setData(fixture, opening("gen", 23))
      fixture.detectChanges()
      expect(liturgical()).toBeNull()
    })
  })

  describe("toggleFootnotes", () => {
    // The iOS app shows them in a native sheet instead.
    it("opens the native sheet in the iOS app", () => {
      const native = TestBed.inject(NativeFootnotesService)
      vi.spyOn(native, "enabled", "get").mockReturnValue(true)
      const open = vi.spyOn(native, "open").mockReturnValue(undefined)
      const footnote = {
        type: "footnote" as const,
        text: "note",
        reference: "a",
      }
      const verse = makeVerse({
        text: [{ type: "text", text: "verse" }, footnote],
      })
      setData(fixture, verse)

      component.toggleFootnotes()

      expect(open).toHaveBeenCalledWith([footnote], verse)
      expect(mockBottomSheet.open).not.toHaveBeenCalled()
    })

    it("should open bottom sheet when footnotes exist", () => {
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "text", text: "verse" },
            { type: "footnote", text: "note", reference: "a" },
          ],
        }),
      )

      component.toggleFootnotes()
      expect(mockBottomSheet.open).toHaveBeenCalled()
    })

    it("lets the Android back button dismiss the footnotes sheet", () => {
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "text", text: "verse" },
            { type: "footnote", text: "note", reference: "a" },
          ],
        }),
      )
      component.toggleFootnotes()

      expect(TestBed.inject(BackButtonService).closeTopmost()).toBe(true)
      expect(dismissSheet).toHaveBeenCalled()
    })

    // The sheet was an unnamed dialog, and not marked modal.
    it("names the notes sheet after the verse, as a modal dialog", () => {
      setData(
        fixture,
        makeVerse({
          number: 3,
          text: [{ type: "footnote", text: "note", reference: "a" }],
        }),
      )

      component.toggleFootnotes()

      expect(mockBottomSheet.open).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          ariaLabel: expect.stringMatching(/^Notas de .* 1,3$/),
          ariaModal: true,
        }),
      )
    })

    it("should not open bottom sheet when no footnotes", () => {
      setData(
        fixture,
        makeVerse({
          text: [{ type: "text", text: "verse" }],
        }),
      )

      component.toggleFootnotes()
      expect(mockBottomSheet.open).not.toHaveBeenCalled()
    })

    it("should disable restoreFocus and refocus the trigger without scrolling on dismiss", () => {
      setData(
        fixture,
        makeVerse({
          text: [
            { type: "text", text: "verse" },
            { type: "footnote", text: "note", reference: "a" },
          ],
        }),
      )

      const trigger = document.createElement("span")
      trigger.tabIndex = 0
      const focusSpy = vi.spyOn(trigger, "focus").mockReturnValue(undefined)

      component.toggleFootnotes({ currentTarget: trigger } as unknown as Event)

      // Material's own restore-focus scrolls the marker into view, which jumps
      // the reader to the chapter start in paged mode — so we opt out of it.
      expect(mockBottomSheet.open).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ restoreFocus: false }),
      )
      // Focus is only restored after the sheet closes, and without scrolling.
      expect(focusSpy).not.toHaveBeenCalled()
      dismissed.next()
      expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true })
    })
  })

  // Copied verses read "do Céu? 13Pois ninguém": the number glued to the word.
  describe("copied text", () => {
    const copied = (verse: Verse) => {
      setData(fixture, verse)
      fixture.detectChanges()
      const host = fixture.nativeElement as HTMLElement
      host.style.display = "block"
      const selection = getSelection() as Selection
      selection.selectAllChildren(host)
      const text = selection.toString()
      selection.removeAllRanges()
      return text
    }
    const space = () =>
      fixture.nativeElement.querySelector(".copySpace") as HTMLElement

    // An atomic inline there gave WebKit a break after the number.
    it("keeps that space out of the line", () => {
      copied(
        makeVerse({ number: 4, text: [{ type: "text", text: "Deus viu" }] }),
      )
      expect(getComputedStyle(space()).position).toBe("absolute")
    })

    it("parts a verse's number from its first word", () => {
      const text = copied(
        makeVerse({
          number: 13,
          text: [{ type: "text", text: "Pois ninguém subiu ao Céu" }],
        }),
      )

      expect(text).toContain("13 Pois ninguém")
      // On screen nothing moves.
      expect(space().getBoundingClientRect().width).toBe(0)
    })

    it("parts a poetry verse's number from its line", () => {
      const text = copied(
        makeVerse({
          number: 3,
          text: [{ type: "quote", text: "a line of poetry", identLevel: 1 }],
        }),
      )

      expect(text).toContain("3 a line of poetry")
      expect(space().getBoundingClientRect().width).toBe(0)
    })

    // The reader's spacing is a length by the time it gets here, which the
    // space's font size of nothing doesn't scale.
    it("takes no room at the reader's widest spacing either", () => {
      const host = fixture.nativeElement as HTMLElement
      const reader = document.createElement("div")
      reader.className = "bookBlock"
      reader.style.setProperty("--reading-tracking", "0.08em")
      host.before(reader)
      reader.append(host)
      copied(makeVerse({ number: 13, text: [{ type: "text", text: "Pois" }] }))
      const { width } = space().getBoundingClientRect()
      reader.replaceWith(host)

      expect(width).toBe(0)
    })

    // Firefox copies a line break around a block, which an icon taken out of
    // the line is: "13", then "Pois ninguém" below. Only WebKit's are.
    it("keeps the icons beside a number in the line", () => {
      copied(
        makeVerse({
          number: 13,
          text: [
            { type: "text", text: "Pois ninguém" },
            { type: "footnote", text: "uma nota", reference: "a" },
          ],
        }),
      )
      const icon = fixture.nativeElement.querySelector(
        ".verseMarker .noteIcon",
      ) as SVGElement
      expect(getComputedStyle(icon).display).toBe("inline")
    })

    // A justified line spread its extra room into the space too, and the
    // number drew away from its word.
    it("keeps the number against its word in justified text", () => {
      copied(
        makeVerse({
          number: 13,
          text: [
            {
              type: "text",
              text: "Pois ninguém subiu ao Céu senão Aquele que desceu do Céu",
            },
          ],
        }),
      )
      const host = fixture.nativeElement as HTMLElement
      host.style.textAlign = "justify"
      host.style.width = "150px"
      const number = host.querySelector(".verseNumber") as HTMLElement
      const run = [...host.querySelectorAll(".verseRun")].find((el) =>
        el.textContent?.startsWith("Pois"),
      ) as HTMLElement
      const word = document.createRange()
      word.setStart(run.firstChild as Text, 0)
      word.setEnd(run.firstChild as Text, "Pois".length)
      const gap = () =>
        word.getBoundingClientRect().left - number.getBoundingClientRect().right

      const withSpace = gap()
      space().remove()
      expect(withSpace).toBeCloseTo(gap(), 1)
    })
  })

  describe("blank elements in the source text", () => {
    /**
     * A blank line is two forced breaks with nothing rendered between them.
     * Counting <br> elements would just track the markup; this tracks what
     * the reader sees.
     */
    function hasBlankLine(host: HTMLElement): boolean {
      const breaks = Array.from(host.querySelectorAll("br"))
      return breaks.some((br) => {
        let node = br.nextSibling
        while (node) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            const element = node as HTMLElement
            if (element.tagName === "BR") return true
            if (element.textContent?.trim()) return false
          } else if (node.nodeType === Node.TEXT_NODE) {
            if (node.textContent?.trim()) return false
          }
          node = node.nextSibling
        }
        return false
      })
    }

    /**
     * Psalm 1,2 as the API serves it: a run of prose inside a poetry group,
     * with an empty text element the USFM left behind, then the next line.
     */
    function psalmVerse(): Verse {
      return makeVerse({
        number: 2,
        text: [
          { type: "quote", text: "\u200b" },
          {
            type: "text",
            text: "antes põe o seu enlevo na lei do ",
          },
          { type: "text", text: "Senhor", allCaps: true },
          { type: "text", text: "" },
          {
            type: "quote",
            text: "e nela medita dia e noite.",
          },
        ] as TextType[],
      })
    }

    it("drops an empty element instead of printing a blank line for it", () => {
      setData(fixture, psalmVerse())

      const rendered = component.displayGroups.flatMap((group) =>
        group.elements.map((element) => element.originalIndex),
      )
      expect(rendered).not.toContain(3)
      expect(rendered).toContain(4)
    })

    it("keeps a prose run on one line, breaking only before the poetry", () => {
      setData(fixture, psalmVerse())
      fixture.detectChanges()

      // Every quote group brings its own break, so the prose needs none of
      // its own: "antes põe o seu enlevo na lei do" and "Senhor" stay on one
      // line, with nothing breaking between them.
      const wrapper = fixture.nativeElement.querySelector(".quoteLineWrapper")
      expect(wrapper.querySelectorAll("br").length).toBe(0)
      expect(hasBlankLine(fixture.nativeElement)).toBe(false)
    })

    it("renders that verse as a single line of prose", () => {
      setData(fixture, psalmVerse())
      fixture.detectChanges()

      const wrapper = fixture.nativeElement.querySelector(".quoteLineWrapper")
      expect(wrapper.textContent.replace(/\s+/g, " ")).toContain(
        "antes põe o seu enlevo na lei do Senhor",
      )
    })

    it("keeps an empty paragraph element, which is the paragraph break", () => {
      // Psalm 1,3 ends on one: its text is just a newline, but dropping it
      // ran the next paragraph on into the end of this verse.
      setData(
        fixture,
        makeVerse({
          number: 3,
          text: [
            {
              type: "quote",
              text: "em tudo o que faz é bem sucedido.",
            },
            { type: "paragraph", text: "\n" },
          ] as TextType[],
        }),
      )

      const rendered = component.displayGroups.flatMap((group) =>
        group.elements.map((element) => element.originalIndex),
      )
      expect(rendered).toContain(1)
    })

    it("still starts poetry on its own line after prose", () => {
      setData(
        fixture,
        makeVerse({
          number: 1,
          text: [
            { type: "text", text: "Jesus disse-lhe:" },
            {
              type: "quote",
              text: "Amarás ao Senhor,",
            },
          ] as TextType[],
        }),
      )
      fixture.detectChanges()

      // The quote group brings the break itself, so the poetry starts on a
      // new line with no blank one in front of it.
      expect(hasBlankLine(fixture.nativeElement)).toBe(false)
    })

    // Ex 15,3: the line "Senhor é o seu nome." arrives as an empty quote
    // followed by the text, and used to run on from "um guerreiro:".
    for (const identLevel of [1, 2]) {
      it(`starts a line for the text after an empty quote (indent ${identLevel})`, () => {
        setData(
          fixture,
          makeVerse({
            number: 3,
            text: [
              {
                type: "quote",
                text: "O Senhor é um guerreiro:",
                identLevel: 1,
              },
              { type: "quote", text: "", identLevel },
              { type: "text", text: "Senhor", allCaps: true },
              { type: "text", text: " é o seu nome." },
            ] as TextType[],
          }),
        )
        fixture.detectChanges()

        const lines = Array.from<HTMLElement>(
          fixture.nativeElement.querySelectorAll(".quoteLineWrapper"),
        )
        expect(lines.length).toBe(2)
        expect(lines[0].textContent).not.toContain("Senhor é o seu nome")
        expect(lines[1].textContent?.replace(/\s+/g, " ").trim()).toBe(
          "Senhor é o seu nome.",
        )
        expect(lines[1].classList.contains("indent2")).toBe(identLevel === 2)
        expect(hasBlankLine(fixture.nativeElement)).toBe(false)
      })
    }

    it("still drops an empty quote followed by another quote", () => {
      setData(
        fixture,
        makeVerse({
          number: 3,
          text: [
            { type: "quote", text: "a", identLevel: 1 },
            { type: "quote", text: "", identLevel: 1 },
            { type: "quote", text: "b", identLevel: 1 },
          ] as TextType[],
        }),
      )
      expect(component.displayGroups.length).toBe(2)
    })
  })

  // Safari draws a block box inside the verse's inline text over the lines
  // before it when the text is set in columns (the page-by-page view): Gn 25
  // "Esaú e Jacob", Dt 1 "Recordação do passado" and its references. Lines
  // of their own are inline-blocks a line wide, laid out with the text.
  describe("headings and references on lines of their own", () => {
    // Dt 1,5: a heading and its references after the verse's text.
    function deuteronomy1v5(): Verse {
      return makeVerse({
        bookId: "deu",
        number: 5,
        text: [
          { type: "text", text: "Moisés começou a expor esta Lei:" },
          { type: "section", tag: "s1", text: "1. Recordação do passado" },
          { type: "references", text: "(1,6-11,28)" },
        ],
      })
    }

    function lineWidth(): number {
      const host = fixture.nativeElement as HTMLElement
      return host.parentElement?.getBoundingClientRect().width ?? 0
    }

    // The Android bar names the section being read (NativeChromeService).
    it("marks its heading as a section heading", () => {
      setData(fixture, deuteronomy1v5())
      fixture.detectChanges()

      const heading = fixture.nativeElement.querySelector(
        "[data-section-heading]",
      ) as HTMLElement
      expect(heading.tagName).toBe("H3")
      expect(heading.textContent).toContain("1. Recordação do passado")
    })

    it("sets a heading as an inline-block a line wide", () => {
      setData(fixture, deuteronomy1v5())
      fixture.detectChanges()

      const heading = fixture.nativeElement.querySelector("h3") as HTMLElement
      expect(getComputedStyle(heading).display).toBe("inline-block")
      expect(heading.getBoundingClientRect().width).toBeCloseTo(lineWidth(), 0)
    })

    it("sets its references as an inline-block a line wide", () => {
      setData(fixture, deuteronomy1v5())
      fixture.detectChanges()

      const references = fixture.nativeElement.querySelector(
        ".references-block",
      ) as HTMLElement
      expect(getComputedStyle(references).display).toBe("inline-block")
      expect(references.getBoundingClientRect().width).toBeCloseTo(
        lineWidth(),
        0,
      )
    })

    // Pr 25: the chapter opens on a heading whose references sit beside the
    // drop-cap number; a line-wide box would drop below it.
    it("keeps references beside the chapter number a block", () => {
      setData(
        fixture,
        makeVerse({
          bookId: "pro",
          chapterNumber: 25,
          number: 0,
          verseLabel: "0",
          text: [
            { type: "section", tag: "ms", text: "V. Segunda coleção" },
            { type: "references", text: "(25,1-29,27)" },
          ],
        }),
      )
      fixture.detectChanges()

      const references = fixture.nativeElement.querySelector(
        ".references-block",
      ) as HTMLElement
      expect(component.chapterNumberDisplayIndex).toBe(1)
      expect(getComputedStyle(references).display).toBe("block")
    })

    it("tells a centred heading whether the chapter number floats beside it", () => {
      setData(
        fixture,
        makeVerse({
          number: 0,
          verseLabel: "0",
          text: [
            { type: "section", tag: "s2", text: "Discurso de Elifaz" },
            {
              type: "quote",
              text: "Se alguém te dirigir a palavra,",
              identLevel: 1,
            },
          ],
        }),
      )
      fixture.detectChanges()

      const heading = fixture.nativeElement.querySelector(
        "verse-section .center",
      ) as HTMLElement
      expect(heading.classList).toContain("besideChapterNumber")
      expect(getComputedStyle(heading).display).toBe("table")
    })
  })

  // Mt 5,27 and Lc 1,46 as the API sends them: single words in prose, or a
  // whole line of poetry.
  it("sets in italics the words the API marks, and only those", () => {
    setData(
      fixture,
      makeVerse({
        text: [
          { type: "text", text: "Ouvistes o que foi dito: " },
          { type: "text", text: "Não cometerás adultério", italic: true },
          { type: "text", text: "." },
          {
            type: "quote",
            text: "A minha alma glorifica o Senhor",
            identLevel: 1,
            italic: true,
          },
          { type: "quote", text: "e o meu espírito", identLevel: 1 },
        ] as TextType[],
      }),
    )
    fixture.detectChanges()

    const styles = Array.from(
      fixture.nativeElement.querySelectorAll(
        ".verseRun",
      ) as NodeListOf<HTMLElement>,
    )
      .filter((run) => run.textContent?.trim())
      .map((run) => [run.textContent?.trim(), getComputedStyle(run).fontStyle])
    expect(styles).toEqual([
      ["Ouvistes o que foi dito:", "normal"],
      ["Não cometerás adultério", "italic"],
      [".", "normal"],
      ["A minha alma glorifica o Senhor", "italic"],
      ["e o meu espírito", "normal"],
    ])
  })

  // In justified prose, a wrapped line of poetry was spread into wide gaps
  // ("Felizes  os  que  sofrem  perseguição  por") and hyphenated.
  it("sets a line of poetry ragged-right and unhyphenated", () => {
    const host = fixture.nativeElement as HTMLElement
    host.style.textAlign = "justify"
    host.style.hyphens = "auto"
    setData(
      fixture,
      makeVerse({
        number: 10,
        text: [
          {
            type: "quote",
            text: "Felizes os que sofrem perseguição por causa da justiça,",
            identLevel: 1,
          },
        ],
      }),
    )
    fixture.detectChanges()

    const line = host.querySelector(".quoteLineWrapper") as HTMLElement
    expect(line).toBeTruthy()
    expect(getComputedStyle(line).textAlign).toBe("start")
    expect(getComputedStyle(line).hyphens).toBe("manual")
  })

  // "104" broke into "10/4" where the number outgrew a phone's line.
  describe("the chapter number on a narrow phone", () => {
    const root = document.documentElement
    let screen: HTMLElement

    const numberAt = async (size: string) => {
      screen = document.createElement("div")
      screen.className = "bookBlock"
      screen.style.cssText = `width: 280px; font-size: ${size}; overflow-wrap: anywhere`
      document.body.appendChild(screen)
      screen.appendChild(fixture.nativeElement)
      setData(
        fixture,
        makeVerse({
          chapterNumber: 104,
          number: 1,
          chapterNumberStarts: true,
          text: [
            { type: "section", tag: "s2", text: "Deus" },
            { type: "text", text: "Bendiz" },
          ] as TextType[],
        }),
      )
      fixture.detectChanges()
      // Resized once the verse has its data: the wait lets a pass run.
      await page.viewport(320, 640)
      return (fixture.nativeElement as HTMLElement).querySelector(
        ".chapterNumber",
      ) as HTMLElement
    }

    afterEach(async () => {
      root.style.removeProperty("--text-zoom")
      screen.remove()
      await page.viewport(800, 600)
    })

    it("stays on one line, inside it, at any size", async () => {
      const number = await numberAt("600%")
      const box = number.getBoundingClientRect()
      expect(box.height).toBeLessThan(
        1.5 * Number.parseFloat(getComputedStyle(number).fontSize),
      )
      expect(box.right).toBeLessThanOrEqual(
        screen.getBoundingClientRect().right,
      )
    })

    it("is as before at ordinary sizes", async () => {
      const number = await numberAt("100%")
      expect(getComputedStyle(number).fontSize).toBe("60.48px")
    })

    // vw is zoomed by the WebView as any other size, so the cap is divided.
    it("divides its cap by Android's text zoom", async () => {
      root.style.setProperty("--text-zoom", "2")
      const number = await numberAt("600%")
      expect(getComputedStyle(number).fontSize).toBe("72px")
    })
  })

  // Jb 14, Sl 43, Pr 14: poetry with no heading, so verse 0 has no text.
  describe("a chapter that opens in poetry with no heading", () => {
    const front = makeVerse({
      bookId: "psa",
      chapterNumber: 43,
      number: 0,
      verseLabel: "front",
      text: [],
    })

    it("draws the chapter number, a psalm's liturgical one under it", () => {
      setData(fixture, front)
      fixture.detectChanges()

      const number = fixture.nativeElement.querySelector(
        ".verseText > .chapterNumber",
      ) as HTMLElement
      expect(number.textContent?.replace(/\s+/g, " ").trim()).toBe(
        "43 , (42) na liturgia",
      )
    })

    it("starts the first line of poetry below the number", () => {
      // The style rule is between sibling <verse> elements, as the reader's
      // are; TestBed's own hosts are divs.
      const block = document.body.appendChild(document.createElement("div"))
      const show = (
        data: Verse,
        verse = TestBed.createComponent(VerseComponent),
      ) => {
        setData(verse, data)
        verse.detectChanges()
        const element = block.appendChild(document.createElement("verse"))
        element.id = String(data.number)
        element.append(...verse.nativeElement.childNodes)
      }
      show(front, fixture)
      // Short enough to fit beside the number, where it must not sit.
      show(
        makeVerse({
          bookId: "psa",
          chapterNumber: 43,
          text: [{ type: "quote", text: "Faz-me justiça", identLevel: 1 }],
        }),
      )
      const line = block.querySelector(".quoteLineWrapper") as HTMLElement
      const number = block.querySelector(".chapterNumber") as HTMLElement

      expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        number.getBoundingClientRect().bottom,
      )
      block.remove()
    })
  })

  // Sl 119 with Android's own text at 200%: «105» showed as «05».
  it("keeps the number of an unindented line of poetry on the screen", async () => {
    const screen = document.createElement("div")
    screen.style.cssText =
      "width: 320px; font-size: 235%; margin-left: 40px; --reader-side-margin: 20px; padding-left: 20px"
    const block = document.createElement("div")
    block.className = "bookBlock"
    screen.appendChild(block)
    document.body.appendChild(screen)
    block.appendChild(fixture.nativeElement)
    setData(
      fixture,
      makeVerse({
        number: 105,
        verseLabel: "105",
        text: [
          { type: "quote", text: "A tua palavra é", identLevel: 0 },
          { type: "footnote", text: "uma nota", reference: "a" },
        ],
      }),
    )
    fixture.detectChanges()
    await document.fonts.ready
    // As measured for a line that runs on from nothing above it: no indent.
    fixture.componentInstance.indentStates = { 0: false }
    fixture.componentRef.injector.get(ChangeDetectorRef).detectChanges()

    const number = (fixture.nativeElement as HTMLElement).querySelector(
      ".quoteVerseNumber",
    ) as HTMLElement
    expect(number.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      screen.getBoundingClientRect().left,
    )
    screen.remove()
  })

  // Android's system font size zooms the glyphs, not lengths in em: «105»
  // showed as «05» at 200%, its room half what it needed.
  it("gives the verse number its room under Android's text zoom", () => {
    const block = document.createElement("div")
    block.style.cssText = "--reader-side-margin: 20px; font-size: 20px"
    document.body.appendChild(block)
    block.appendChild(fixture.nativeElement)
    block.style.setProperty("--text-zoom", "2")
    setData(
      fixture,
      makeVerse({
        number: 105,
        verseLabel: "105",
        text: [{ type: "quote", text: "A tua palavra é", identLevel: 1 }],
      }),
    )
    fixture.detectChanges()

    const line = (fixture.nativeElement as HTMLElement).querySelector(
      ".quoteLineWrapper",
    ) as HTMLElement
    const style = getComputedStyle(line)
    expect(Number.parseFloat(style.marginLeft)).toBeCloseTo(
      1.9 * 2 * Number.parseFloat(style.fontSize) - 20,
      0,
    )
    block.remove()
  })

  // Sl 23 at the largest text size on a phone: the indents grew with the
  // text and pushed "refrescantes" past the screen's right edge, and a
  // three-digit verse number hung past its left one.
  it.each(
    ["", "font-atkinson", "font-opendyslexic"].flatMap((typeface) =>
      ["100%", "235%"].flatMap((size) =>
        ["0em", "0.08em"].map((tracking) => [typeface, size, tracking]),
      ),
    ),
  )(
    "keeps poetry and its verse numbers on a phone's screen (%s, text at %s, spaced %s)",
    async (typeface, size, tracking) => {
      if (typeface) document.documentElement.classList.add(typeface)
      const screen = document.createElement("div")
      screen.style.cssText = `width: 320px; font-size: ${size}; --reader-side-margin: 20px; --reading-tracking: ${tracking}`
      const block = document.createElement("div")
      block.className = "bookBlock"
      screen.appendChild(block)
      document.body.appendChild(screen)
      block.appendChild(fixture.nativeElement)
      setData(
        fixture,
        makeVerse({
          number: 119,
          verseLabel: "119",
          text: [
            { type: "quote", text: "Em verdes prados me faz", identLevel: 1 },
            { type: "footnote", text: "uma nota", reference: "a" },
            {
              type: "quote",
              text: "e conduz-me às águas refrescantes.",
              identLevel: 2,
            },
          ],
        }),
      )
      fixture.detectChanges()
      await document.fonts.ready

      const bounds = screen.getBoundingClientRect()
      const host = fixture.nativeElement as HTMLElement
      const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT)
      const outside: string[] = []
      let rects = 0
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const range = document.createRange()
        range.selectNodeContents(node)
        for (const rect of range.getClientRects()) {
          if (!rect.width) continue
          rects++
          if (
            rect.left < bounds.left - 0.5 ||
            rect.right > bounds.right + 0.5
          ) {
            outside.push(
              `${node.textContent?.trim()} ${rect.left}–${rect.right}`,
            )
          }
        }
      }
      screen.remove()
      document.documentElement.classList.remove(
        "font-atkinson",
        "font-opendyslexic",
      )

      expect(rects).toBeGreaterThan(3)
      expect(outside).toEqual([])
    },
  )

  // In study mode the notes are a column on screen: the marker asks it for them.
  describe("a footnote marker in study mode", () => {
    const book = { id: "gen", shortName: "Génesis" } as Book
    const withNote = () =>
      makeVerse({
        text: [
          { type: "text", text: "No princípio" },
          { type: "footnote", reference: "1, 1", text: "uma nota" },
        ],
      })
    const render = (verse = withNote(), study = true) => {
      const mode = TestBed.inject(StudyModeService)
      // The layout is drawn: the column the notes would go to is there.
      mode.layoutDrawn.set(study)
      TestBed.inject(VerseSelectionService).setChapter(book, 1, [verse])
      setData(fixture, verse)
      fixture.detectChanges()
      return mode
    }
    const marker = () =>
      fixture.nativeElement.querySelector(".footnoteIndicator") as HTMLElement

    it("chooses the verse and asks the panel for the footnotes, with no sheet over the columns", () => {
      const mode = render()
      const asked = vi.fn()
      mode.panelRequests$.subscribe(asked)

      marker().click()

      expect(TestBed.inject(VerseSelectionService).verses()).toEqual([
        component.data(),
      ])
      expect(asked).toHaveBeenCalledExactlyOnceWith("footnotes")
      expect(mockBottomSheet.open).not.toHaveBeenCalled()
    })

    // Added to a verse chosen elsewhere it would make a range, and the panel
    // follows a range's first verse: not the one whose notes were asked for.
    it("makes the verse whose marker is clicked the one chosen, not a range with another", () => {
      const verse = withNote()
      const other = makeVerse({
        number: 4,
        text: [{ type: "text", text: "x" }],
      })
      const mode = render(verse)
      TestBed.inject(VerseSelectionService).setChapter(book, 1, [other, verse])
      TestBed.inject(VerseSelectionService).tap(other)
      expect(TestBed.inject(VerseSelectionService).verses()).toEqual([other])
      const asked = vi.fn()
      mode.panelRequests$.subscribe(asked)

      marker().click()

      expect(TestBed.inject(VerseSelectionService).verses()).toEqual([verse])
      expect(asked).toHaveBeenCalledWith("footnotes")
    })

    // Before the chunk arrives there is no column to ask: the sheet it is.
    it("opens the sheet while the columns are still on their way", () => {
      render(withNote(), false)

      marker().click()

      expect(mockBottomSheet.open).toHaveBeenCalled()
    })

    // A second click on the marker is no second thought about the verse.
    it("keeps the verse chosen when its marker is clicked again", () => {
      render()

      marker().click()
      marker().click()

      expect(TestBed.inject(VerseSelectionService).verses()).toHaveLength(1)
    })

    // Verse 0 is the chapter's front matter: nothing to choose.
    it("still opens the sheet for the chapter's front matter", () => {
      render(
        makeVerse({
          number: 0,
          text: [
            { type: "text", text: "Introdução" },
            { type: "footnote", reference: "", text: "uma nota" },
          ],
        }),
      )

      marker().click()

      expect(mockBottomSheet.open).toHaveBeenCalled()
    })

    it("opens the sheet as it always did when study mode is off", () => {
      render(withNote(), false)

      marker().click()

      expect(mockBottomSheet.open).toHaveBeenCalled()
      expect(TestBed.inject(VerseSelectionService).verses()).toEqual([])
    })
  })

  // A passage read beside the chapter is not the chapter the bar works on.
  describe("a verse that is only to be read", () => {
    const book = { id: "gen", shortName: "Génesis" } as Book

    const render = () => {
      const verse = makeVerse({})
      TestBed.inject(VerseSelectionService).setChapter(book, 1, [verse])
      fixture.componentRef.setInput("selectable", false)
      setData(fixture, verse)
      fixture.detectChanges()
      return fixture.nativeElement.querySelector(".verseNumber") as HTMLElement
    }
    const chosen = () => TestBed.inject(VerseSelectionService).verses()

    // Each way in is tried on its own, and the result read after each: a
    // second tap would choose the verse again and let it go, hiding the first.
    it("is not chosen by a tap on its number", () => {
      render().click()

      expect(chosen()).toEqual([])
    })

    it("is not chosen by a tap on its text", () => {
      render()

      ;(fixture.nativeElement.querySelector(".verseRun") as HTMLElement).click()

      expect(chosen()).toEqual([])
    })

    it("is not chosen from the keyboard, and its number is no button", () => {
      const number = render()

      number.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }))
      expect(chosen()).toEqual([])
      number.dispatchEvent(new KeyboardEvent("keydown", { key: " " }))
      expect(chosen()).toEqual([])
      expect(number.hasAttribute("role")).toBe(false)
      expect(number.hasAttribute("tabindex")).toBe(false)
    })

    it("opens the notes sheet from its marker, even in study mode", () => {
      const verse = makeVerse({
        text: [
          { type: "text", text: "No princípio" },
          { type: "footnote", reference: "1, 1", text: "uma nota" },
        ],
      })
      TestBed.inject(StudyModeService).layoutDrawn.set(true)
      fixture.componentRef.setInput("selectable", false)
      setData(fixture, verse)
      fixture.detectChanges()

      ;(
        fixture.nativeElement.querySelector(".footnoteIndicator") as HTMLElement
      ).click()

      expect(mockBottomSheet.open).toHaveBeenCalled()
    })
  })

  describe("choosing the verse", () => {
    const book = { id: "gen", shortName: "Génesis" } as Book
    const render = (verse = makeVerse({})) => {
      TestBed.inject(VerseSelectionService).setChapter(book, 1, [verse])
      setData(fixture, verse)
      fixture.detectChanges()
      return fixture.nativeElement as HTMLElement
    }
    const number = () =>
      fixture.nativeElement.querySelector(".verseNumber") as HTMLElement

    // Android's WebView gives a toggle button no name at all.
    it("names a number on Android, its choice in the name and not a toggle", () => {
      // Read from the user agent once, before this test could stub it.
      Object.assign(fixture.componentInstance, { android: true })
      render()
      expect(number().hasAttribute("aria-pressed")).toBe(false)
      expect(number().getAttribute("aria-label")).toBe("Versículo 1")

      number().click()
      fixture.detectChanges()
      expect(number().getAttribute("aria-label")).toBe(
        "Versículo 1, selecionado",
      )
    })

    it("marks the verse chosen by a tap on its number, and lets it go", () => {
      const host = render()
      number().click()
      fixture.detectChanges()

      expect(host.classList).toContain("verse-selected")
      expect(number().getAttribute("aria-pressed")).toBe("true")

      number().click()
      fixture.detectChanges()
      expect(host.classList).not.toContain("verse-selected")
      expect(number().getAttribute("aria-pressed")).toBe("false")
    })

    const text = () =>
      fixture.nativeElement.querySelector(
        ".verseRun:not(:empty)",
      ) as HTMLElement
    const tap = (target: HTMLElement) => {
      const click = new MouseEvent("click", { bubbles: true, cancelable: true })
      target.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }))
      target.dispatchEvent(click)
      fixture.detectChanges()
      return click
    }

    // A tap on the text brings the apps' hidden bars back; the next chooses.
    it("leaves a tap on the text to the bars while they are away", () => {
      const bars = TestBed.inject(NativeChromeService)
      const hidden = vi.spyOn(bars, "barsHidden", "get").mockReturnValue(true)
      const host = render()

      expect(tap(text()).defaultPrevented).toBe(false)
      expect(host.classList).not.toContain("verse-selected")

      hidden.mockReturnValue(false)
      // So the bars' own tap handler doesn't hide them.
      expect(tap(text()).defaultPrevented).toBe(true)
      expect(host.classList).toContain("verse-selected")
    })

    // Highlighted: the tint and its underline style, and the number says it.
    it("shows its highlight, with an underline style of the colour's own", () => {
      const marks = TestBed.inject(MarksService)
      const colorOf = vi.spyOn(marks, "colorOf").mockReturnValue("blue")
      const host = render()
      const run = host.querySelector(".verseRun:not(:empty)") as HTMLElement

      expect(host.getAttribute("data-mark")).toBe("blue")
      expect(getComputedStyle(run).textDecorationStyle).toBe("dotted")
      expect(number().getAttribute("aria-label")).toBe(
        "Versículo 1, sublinhado a azul",
      )

      colorOf.mockReturnValue(undefined)
      setData(fixture, makeVerse({ text: [{ type: "text", text: "x" }] }))
      fixture.detectChanges()
      expect(host.hasAttribute("data-mark")).toBe(false)
      expect(number().getAttribute("aria-label")).toBe("Versículo 1")
    })

    // Choosing a highlighted verse (to change its colour) left its own
    // dotted underline: the choice barely showed. Now it keeps its colour and
    // its underline, with the tint over them.
    it("lays the tint over a highlighted verse, keeping its colour and underline", () => {
      vi.spyOn(TestBed.inject(MarksService), "colorOf").mockReturnValue("blue")
      const host = render()
      const run = host.querySelector(".verseRun:not(:empty)") as HTMLElement
      run.style.transition = "none"
      const before = getComputedStyle(run)
      const colour = before.backgroundColor
      expect(before.backgroundImage).toBe("none")
      number().click()
      fixture.detectChanges()

      const chosen = getComputedStyle(run)
      expect(chosen.backgroundImage).toContain("linear-gradient")
      expect(chosen.backgroundColor).toBe(colour)
      expect(chosen.textDecorationStyle).toBe("dotted")
      expect(chosen.textDecorationLine).toBe("underline")
    })

    // The brown tint over the blue was grey: the reader had picked blue.
    it("tints a chosen highlighted verse in a shade of its own colour", () => {
      vi.spyOn(TestBed.inject(MarksService), "colorOf").mockReturnValue("blue")
      const host = render()
      const run = host.querySelector(".verseRun:not(:empty)") as HTMLElement
      number().click()
      fixture.detectChanges()

      const [r, , b] = (
        getComputedStyle(run).backgroundImage.match(/[\d.]+(?=[ ,])/g) ?? []
      ).map(Number)
      expect(b).toBeGreaterThan(r)
    })

    it("tints a verse chosen with no colour, without an underline", () => {
      const host = render()
      const run = host.querySelector(".verseRun:not(:empty)") as HTMLElement
      number().click()
      fixture.detectChanges()

      const chosen = getComputedStyle(run)
      expect(chosen.backgroundImage).toContain("linear-gradient")
      // The read-along's line is there (styles.css), unpainted.
      expect(chosen.textDecorationColor).toBe("rgba(0, 0, 0, 0)")
    })

    // Paint only: the line and the space before the number stay as they were.
    it("leaves the space before the number untinted, and the layout as it was", () => {
      const host = render(
        makeVerse({ number: 2, text: [{ type: "text", text: "plain" }] }),
      )
      const gap = host.querySelector(
        ":scope > .verseText.verseRun",
      ) as HTMLElement
      const before = host.getBoundingClientRect().height
      number().click()
      fixture.detectChanges()

      expect(getComputedStyle(gap).backgroundImage).toBe("none")
      expect(host.getBoundingClientRect().height).toBe(before)
    })

    describe("in forced colours", () => {
      afterEach(() => forceColors(false))

      /** A chosen verse's text, in forced colours. */
      const chosen = async () => {
        const host = render()
        const run = host.querySelector(".verseRun:not(:empty)") as HTMLElement
        number().click()
        fixture.detectChanges()
        await forceColors(true)
        return getComputedStyle(run)
      }

      // The tint is dropped. An underline in its place looked the same as a
      // highlight's, and over one hid which of the four it was.
      it("shows a chosen verse as the system's selection", async () => {
        const style = await chosen()

        expect(style.backgroundImage).toContain(systemColor("Highlight"))
        expect(style.color).toBe(systemColor("HighlightText"))
        // The read-along's line is there (styles.css), unpainted.
        expect(style.textDecorationColor).toBe("rgba(0, 0, 0, 0)")
      })

      it.each([
        ["yellow", "solid"],
        ["blue", "dotted"],
        ["orange", "dashed"],
        ["purple", "double"],
      ] as const)(
        "keeps a chosen %s verse's %s underline",
        async (color, line) => {
          vi.spyOn(TestBed.inject(MarksService), "colorOf").mockReturnValue(
            color,
          )
          const style = await chosen()

          expect(style.backgroundImage).toContain(systemColor("Highlight"))
          expect(style.textDecorationLine).toBe("underline")
          expect(style.textDecorationStyle).toBe(line)
          expect(style.textDecorationColor).toBe(systemColor("HighlightText"))
        },
      )
    })

    // The notes icon's target covered the whole number of a verse with notes
    // (Jo 15,1): a click on "1" opened the notes.
    it("takes a click on the number, and left of it, before the notes icon", () => {
      render(
        makeVerse({
          text: [
            { type: "text", text: "Eu sou a videira" },
            { type: "footnote", text: "nota", reference: "1" },
          ],
        }),
      )
      // Room on the left, where the number's target reaches.
      ;(fixture.nativeElement as HTMLElement).style.paddingLeft = "40px"
      const box = number().getBoundingClientRect()
      const at = (x: number) =>
        document.elementFromPoint(x, box.top + box.height / 2)
      expect(at(box.left + box.width / 2)?.closest(".verseNumber")).toBe(
        number(),
      )
      expect(at(box.left - 8)?.closest(".verseNumber")).toBe(number())
      // Right of the number, the icon still opens the notes.
      const icon = fixture.nativeElement.querySelector(
        ".footnoteIndicator",
      ) as HTMLElement
      const iconBox = icon.getBoundingClientRect()
      expect(
        document
          .elementFromPoint(iconBox.right - 1, iconBox.top + iconBox.height / 2)
          ?.closest(".footnoteIndicator"),
      ).toBe(icon)
    })

    describe("the reader's own note", () => {
      const note = {
        text: "Paz",
        cite: { label: "Mateus 5,9", link: { verseStart: 9 } },
        updated: 1,
      }
      const withNote = () =>
        vi.spyOn(TestBed.inject(MarksService), "noteOf").mockReturnValue(note)
      const icon = () =>
        fixture.nativeElement.querySelector(".personalNote") as HTMLElement

      it("shows no icon for a verse with no note", () => {
        render()

        expect(icon()).toBeNull()
      })

      it("shows an icon, named for the note's passage, beside the number", () => {
        withNote()
        render()

        expect(icon().getAttribute("role")).toBe("button")
        expect(icon().getAttribute("aria-label")).toBe("A sua nota: Mateus 5,9")
        expect(icon().tabIndex).toBe(0)
      })

      // A tap on the icon opened the note and also chose the verse, so the
      // selection bar came up over the note.
      it("opens the note on a click, without choosing the verse", () => {
        const open = vi
          .spyOn(TestBed.inject(NotesService), "openAt")
          .mockReturnValue(undefined)
        withNote()
        const host = render()
        tap(icon())

        expect(open).toHaveBeenCalledWith(component.data())
        expect(host.classList).not.toContain("verse-selected")
      })

      // Both symbols open the one sheet: the pencil's tap area reached over
      // the marker, which could not be tapped.
      it("opens the same sheet from the footnote marker as from the pencil", () => {
        const open = vi
          .spyOn(TestBed.inject(NotesService), "openForFootnotes")
          .mockReturnValue({ dismiss: () => {} })
        withNote()
        setData(
          fixture,
          makeVerse({
            text: [
              { type: "text", text: "verse" },
              { type: "footnote", text: "note", reference: "a" },
            ],
          }),
        )

        component.toggleFootnotes()

        expect(open).toHaveBeenCalledWith(
          component.data(),
          expect.arrayContaining([
            expect.objectContaining({ type: "footnote" }),
          ]),
        )
        expect(mockBottomSheet.open).not.toHaveBeenCalled()
      })

      it.each(["Enter", " "])("opens the note on the %j key", (key) => {
        const open = vi
          .spyOn(TestBed.inject(NotesService), "openAt")
          .mockReturnValue(undefined)
        withNote()
        const host = render()
        const event = new KeyboardEvent("keydown", { key, cancelable: true })
        icon().dispatchEvent(event)

        expect(open).toHaveBeenCalledTimes(1)
        expect(host.classList).not.toContain("verse-selected")
        // Nor does Space scroll the page.
        expect(event.defaultPrevented).toBe(true)
      })

      // In poetry the number hangs in the margin: the pencil beside it pushed
      // "3" off a phone's screen.
      it("sits under a poetry verse's number, which stays where it was", () => {
        const psalm = makeVerse({
          number: 119,
          text: [
            { type: "quote", text: "que não praticam o mal", identLevel: 1 },
            { type: "footnote", text: "nota", reference: "1" },
          ],
        })
        render(psalm)
        ;(fixture.nativeElement as HTMLElement).style.paddingLeft = "60px"
        const left = number().getBoundingClientRect().left
        withNote()
        render({ ...psalm })

        const pencil = icon().getBoundingClientRect()
        const digits = number().getBoundingClientRect()
        expect(digits.left).toBeCloseTo(left, 0)
        expect(pencil.left).toBeGreaterThanOrEqual(digits.left)
        expect(pencil.top).toBeGreaterThan(digits.top)
        const at = (box: DOMRect) =>
          document.elementFromPoint(box.left + box.width / 2, box.bottom - 2)
        expect(at(pencil)?.closest(".personalNote")).toBe(icon())
      })

      // Abdias 1,20: with no notes icon beside the number, its place is free.
      it("sits beside the number of a poetry verse with no notes icon", () => {
        const psalm = makeVerse({
          number: 20,
          text: [{ type: "quote", text: "Os deportados", identLevel: 1 }],
        })
        render(psalm)
        ;(fixture.nativeElement as HTMLElement).style.paddingLeft = "60px"
        const left = number().getBoundingClientRect().left
        withNote()
        render({ ...psalm })

        const pencil = icon().getBoundingClientRect()
        const digits = number().getBoundingClientRect()
        expect(digits.left).toBeCloseTo(left, 0)
        expect(pencil.left).toBeGreaterThanOrEqual(digits.right - 1)
        expect(pencil.top).toBeLessThan(digits.bottom - digits.height / 2)
        // The pencil's target, 44 px in the apps, takes no tap off the number.
        document.body.classList.add("native-chrome")
        try {
          const hit = (el: HTMLElement) => {
            const box = el.getBoundingClientRect()
            return document.elementFromPoint(
              box.left + box.width / 2,
              box.top + box.height / 2,
            )
          }
          expect(hit(number())?.closest(".verseNumber")).toBe(number())
          expect(hit(icon())?.closest(".personalNote")).toBe(icon())
        } finally {
          document.body.classList.remove("native-chrome")
        }
      })

      // The icon's target reaches over the number, as the notes icon's did:
      // the number must keep a click on itself, and the icon on its own.
      it("takes a click on the number before the icon, and on the icon before the number", () => {
        withNote()
        render(
          makeVerse({
            text: [
              { type: "text", text: "Eu sou a videira" },
              { type: "footnote", text: "nota", reference: "1" },
            ],
          }),
        )
        ;(fixture.nativeElement as HTMLElement).style.paddingLeft = "40px"
        const centre = (el: HTMLElement) => {
          const box = el.getBoundingClientRect()
          return [box.left + box.width / 2, box.top + box.height / 2] as const
        }
        const hit = (el: HTMLElement) =>
          document.elementFromPoint(...centre(el))

        expect(hit(number())?.closest(".verseNumber")).toBe(number())
        expect(hit(icon())?.closest(".personalNote")).toBe(icon())
      })
    })

    // Right after a verse is chosen with Enter, Tab goes to the bar's
    // actions; the next Tab from it goes on, to the verse after.
    it("tabs once from a number just chosen to the selection bar", () => {
      const bar = document.createElement("verse-selection-bar")
      bar.innerHTML = '<div class="bar"><button>✕</button></div>'
      document.body.append(bar)
      render()
      number().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }))
      fixture.detectChanges()
      const tab = () => {
        const event = new KeyboardEvent("keydown", {
          key: "Tab",
          cancelable: true,
        })
        number().dispatchEvent(event)
        return event
      }

      expect(tab().defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(bar.querySelector("button"))
      expect(tab().defaultPrevented).toBe(false)
      bar.remove()
    })

    // A Tab as fast as that found no bar, went to the next verse and used up
    // the one way to the actions.
    it("tabs to the selection bar though it isn't drawn yet", () => {
      render()
      number().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }))
      const tab = new KeyboardEvent("keydown", { key: "Tab", cancelable: true })
      number().dispatchEvent(tab)
      expect(tab.defaultPrevented).toBe(true)

      const bar = document.createElement("verse-selection-bar")
      bar.innerHTML = '<div class="bar"><button>✕</button></div>'
      document.body.append(bar)
      TestBed.tick()
      expect(document.activeElement).toBe(bar.querySelector("button"))
      bar.remove()
    })

    it("leaves Tab alone in the apps, whose bar is native", () => {
      ;(TestBed.inject(NativeChromeService) as { enabled: boolean }).enabled =
        true
      render()
      number().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }))
      const tab = new KeyboardEvent("keydown", { key: "Tab", cancelable: true })
      number().dispatchEvent(tab)
      expect(tab.defaultPrevented).toBe(false)
    })

    // A range opened from a link stays marked, and the mark lets taps
    // through its number: a tap there hit the verse before or the notes.
    it("takes a tap on a marked verse's number", () => {
      render()
      ;(fixture.nativeElement as HTMLElement).classList.add("verse-highlight")
      fixture.detectChanges()
      const glyph = number().getBoundingClientRect()
      // The glyph, above the mark's long bottom padding.
      const size = Number.parseFloat(getComputedStyle(number()).fontSize)
      const hit = document.elementFromPoint(
        glyph.left + glyph.width / 2,
        glyph.top + size * 0.6,
      )
      expect(hit?.closest(".verseNumber")).toBe(number())
    })

    // A keyboard reaches the number, a button: Enter and Space choose.
    // A chosen verse's number turned the text colour, white on the dark
    // theme among red ones; the tint alone marks the choice.
    it("keeps the number's colour when the verse is chosen", () => {
      const host = render()
      const before = getComputedStyle(number()).color
      number().click()
      fixture.detectChanges()
      expect(host.classList).toContain("verse-selected")
      expect(getComputedStyle(number()).color).toBe(before)
    })

    it("chooses from the keyboard on the number", () => {
      const host = render()
      expect(number().tabIndex).toBe(0)

      const space = new KeyboardEvent("keydown", { key: " ", cancelable: true })
      number().dispatchEvent(space)
      fixture.detectChanges()
      expect(host.classList).toContain("verse-selected")
      // Nor does the page scroll.
      expect(space.defaultPrevented).toBe(true)

      number().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }))
      fixture.detectChanges()
      expect(host.classList).not.toContain("verse-selected")
    })

    // The number is a button, which the bars never take a tap from.
    it("chooses from the number even while the bars are away", () => {
      const bars = TestBed.inject(NativeChromeService)
      vi.spyOn(bars, "barsHidden", "get").mockReturnValue(true)
      const host = render()
      tap(number())

      expect(host.classList).toContain("verse-selected")
    })

    // A double click selects a word to copy: its first click had chosen the
    // verse, and the second found the word selected and left it chosen.
    it("takes back the first click of a double or triple click", () => {
      const host = render()
      const click = (detail: number) => {
        text().dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }))
        text().dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true, detail }),
        )
        fixture.detectChanges()
      }

      // The browser selects the word, then the line, as the clicks come.
      const wordSelected = () =>
        (document.getSelection() as Selection).selectAllChildren(text())
      const done = () =>
        (document.getSelection() as Selection).removeAllRanges()

      click(1)
      expect(host.classList).toContain("verse-selected")
      wordSelected()
      click(2)
      click(3)
      done()
      expect(host.classList).not.toContain("verse-selected")

      // A verse chosen before stays chosen through a double click on it.
      click(1)
      expect(host.classList).toContain("verse-selected")
      click(1)
      wordSelected()
      click(2)
      done()
      expect(host.classList).toContain("verse-selected")
    })

    // The click count is the page's: a quick second tap on another verse,
    // for a range, came as a double click and was dropped.
    it("takes a quick tap after one on another verse as a tap", () => {
      const selection = TestBed.inject(VerseSelectionService)
      const verse = makeVerse({ number: 4, verseLabel: "4" })
      const before = makeVerse({ number: 3, verseLabel: "3" })
      selection.setChapter(book, 1, [before, verse])
      setData(fixture, verse)
      fixture.detectChanges()
      selection.tap(before)
      text().dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, detail: 2 }),
      )

      expect(selection.verses()).toEqual([before, verse])
    })

    // Its first click chose nothing (it let a text selection go): the
    // second took back the tap before, and 3 to 5 became 3.
    it("takes back no older tap than its own first click's", () => {
      const selection = TestBed.inject(VerseSelectionService)
      const verse = makeVerse({ number: 5, verseLabel: "5" })
      const three = makeVerse({ number: 3, verseLabel: "3" })
      selection.setChapter(book, 1, [three, verse])
      setData(fixture, verse)
      fixture.detectChanges()
      selection.tap(three)
      selection.tap(verse)
      const text = document.getSelection() as Selection
      text.selectAllChildren(fixture.nativeElement)
      const click = (detail: number) => {
        fixture.nativeElement
          .querySelector(".verseRun:not(:empty)")
          .dispatchEvent(
            new MouseEvent("click", {
              bubbles: true,
              cancelable: true,
              detail,
            }),
          )
      }
      click(1)
      click(2)
      text.removeAllRanges()

      expect(selection.verses()).toEqual([three, verse])
    })

    // Text, then quickly the notes marker: the notes opened and the verse
    // was let go.
    it("leaves the verse chosen when the second click opens its notes", () => {
      const host = render(
        makeVerse({
          text: [
            { type: "text", text: "No princípio" },
            { type: "footnote", text: "nota", reference: "1" },
          ],
        }),
      )
      text().click()
      const marker = host.querySelector(".footnoteIndicator") as HTMLElement
      marker.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, detail: 2 }),
      )
      fixture.detectChanges()

      expect(host.classList).toContain("verse-selected")
      expect(mockBottomSheet.open).toHaveBeenCalledOnce()
    })

    // The tap that lets a text selection go found it already gone at click.
    it("leaves alone a tap that only lets a text selection go", () => {
      const host = render()
      const selection = document.getSelection() as Selection
      selection.selectAllChildren(text())
      text().dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }))
      selection.removeAllRanges()
      text().click()
      fixture.detectChanges()

      expect(host.classList).not.toContain("verse-selected")

      tap(text())
      expect(host.classList).toContain("verse-selected")
    })

    // A cross-reference is followed, the chapter number is the chapter's,
    // and a click something else handled is theirs.
    it("is not for a cross-reference, the chapter number or a handled click", () => {
      const tap = vi.spyOn(TestBed.inject(VerseSelectionService), "tap")
      mockBibleRef.extract.mockReturnValue([
        { match: "Sl 8", index: 0, book: "psa", chapter: 8 },
      ])
      // A supplement's closing line shows its letter as the chapter number.
      const host = render(
        makeVerse({
          supplementLetter: "C",
          text: [
            { type: "text", text: "No princípio" },
            { type: "references", text: "Sl 8" },
          ],
        }),
      )
      // With a modifier the router leaves it to the browser, whose default
      // a listener after the verse's cancels: the spec stays on its page.
      const stay = (e: Event) => e.preventDefault()
      document.addEventListener("click", stay)
      ;(host.querySelector("a.references") as HTMLElement).dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
        }),
      )
      document.removeEventListener("click", stay)
      ;(host.querySelector(".references") as HTMLElement).click()
      const chapterNumber = host.querySelector<HTMLElement>(".chapterNumber")
      expect(chapterNumber).toBeTruthy()
      chapterNumber?.click()
      expect(tap).not.toHaveBeenCalled()

      const handled = (e: Event) => e.preventDefault()
      document.addEventListener("click", handled, { capture: true })
      ;(host.querySelector(".verseRun:not(:empty)") as HTMLElement).click()
      document.removeEventListener("click", handled, { capture: true })
      expect(tap).not.toHaveBeenCalled()
    })

    it("is not for a link, a heading or a verse without a number", () => {
      const tap = vi.spyOn(TestBed.inject(VerseSelectionService), "tap")
      const host = render(
        makeVerse({
          text: [
            { type: "section", tag: "s1", text: "A criação" },
            { type: "text", text: "No princípio" },
          ],
        }),
      )
      ;(host.querySelector("[data-section-heading]") as HTMLElement).click()
      expect(tap).not.toHaveBeenCalled()

      render(makeVerse({ number: 0, verseLabel: "front" }))
      ;(host.querySelector(".verseRun:not(:empty)") as HTMLElement).click()
      expect(tap).not.toHaveBeenCalled()
    })
  })
})
