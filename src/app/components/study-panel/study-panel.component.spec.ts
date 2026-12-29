import { LiveAnnouncer } from "@angular/cdk/a11y"
import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { provideRouter, Router } from "@angular/router"
import { of, Subject, throwError } from "rxjs"
import { BibleApiService } from "../../services/bible-api.service"
import {
  type BibleReference,
  BibleReferenceService,
} from "../../services/bible-reference.service"
import { BookService } from "../../services/book.service"
import { MarksService } from "../../services/marks.service"
import { NetworkService } from "../../services/network.service"
import { NotesService } from "../../services/notes.service"
import { OfflineDataService } from "../../services/offline-data.service"
import { OfflineSearchService } from "../../services/offline-search.service"
import {
  type IncomingReference,
  ReverseReferencesService,
} from "../../services/reverse-references.service"
import { StudyModeService } from "../../services/study-mode.service"
import { createSpyObj, type SpyObj } from "../../testing/spy-obj"
import { widestSpacing } from "../../testing/widest-spacing"
import {
  type PanelSelection,
  type ParallelRequest,
  StudyPanelComponent,
} from "./study-panel.component"

const BOOK: Book = {
  id: "mat",
  name: "Evangelho de São Mateus",
  shortName: "Mateus",
  abrv: "Mt",
  chapterCount: 28,
}

const MARK: Book = {
  id: "mrk",
  name: "Evangelho de São Marcos",
  shortName: "Marcos",
  abrv: "Mc",
  chapterCount: 16,
}

function verse(number: number, text: TextType[]): Verse {
  return {
    bookId: "mat",
    chapterNumber: 22,
    number,
    verseLabel: String(number),
    text,
  }
}

function heading(text: string): Section {
  return { type: "section", tag: "s1", text }
}

/** The title of a division — "PRÓLOGO" — rather than of a passage. */
function majorHeading(text: string): Section {
  return { type: "section", tag: "ms", text }
}

function references(text: string): References {
  return { type: "references", text }
}

function footnote(reference: string, text: string): _Footnote {
  return { type: "footnote", reference, text }
}

function plain(text: string): _Text {
  return { type: "text", text }
}

function paragraph(text: string): Paragraph {
  return { type: "paragraph", text }
}

function reference(
  book: string,
  chapter: number,
  start: number,
  end?: number,
): BibleReference {
  return {
    match: `${book} ${chapter},${start}`,
    index: 0,
    book,
    chapter,
    verses: [
      end ? { type: "range", start, end } : { type: "single", verse: start },
    ],
  }
}

/** The window has these pointers and no others. */
function pointersAre(...found: ("fine" | "coarse")[]): void {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches: found.some((kind) => query === `(any-pointer: ${kind})`),
      }) as MediaQueryList,
  )
}

describe("StudyPanelComponent", () => {
  let component: StudyPanelComponent
  let fixture: ComponentFixture<StudyPanelComponent>
  let api: SpyObj<BibleApiService>
  let bibleRef: SpyObj<BibleReferenceService>

  function setInputs(next: {
    book?: Book
    chapter?: Chapter | null
    selection?: PanelSelection | null
    visibleVerse?: Verse["number"]
    readerScroll?: number
    collapsed?: boolean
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
    api = createSpyObj<BibleApiService>("BibleApiService", [
      "getChapter",
      "getVerse",
      "search",
    ])
    api.getChapter.mockReturnValue(
      of({ bookId: "mrk", number: 12, verses: [] }),
    )

    bibleRef = createSpyObj<BibleReferenceService>("BibleReferenceService", [
      "extract",
      "destinationOf",
    ])
    bibleRef.extract.mockReturnValue([])
    bibleRef.destinationOf.mockReturnValue(null)

    const bookService = createSpyObj<BookService>(
      "BookService",
      ["findBook", "getUrlAbrv", "getChapterUrlSegment"],
      { books$: of([BOOK, MARK]) },
    )
    bookService.getChapterUrlSegment.mockImplementation((chapter: number) =>
      String(chapter),
    )
    bookService.findBook.mockImplementation((id: string) =>
      id === "mrk" || id === "Mc" ? MARK : BOOK,
    )
    bookService.getUrlAbrv.mockImplementation((book: Book) =>
      book.abrv.toLowerCase(),
    )

    await TestBed.configureTestingModule({
      imports: [StudyPanelComponent],
      providers: [
        provideRouter([]),
        { provide: BibleApiService, useValue: api },
        { provide: BibleReferenceService, useValue: bibleRef },
        { provide: BookService, useValue: bookService },
      ],
    }).compileComponents()

    fixture = TestBed.createComponent(StudyPanelComponent)
    component = fixture.componentInstance
  })

  describe("references", () => {
    it("does not list a citation of a book it cannot resolve", () => {
      // findBook answers with the About page for a name it does not know —
      // the orphaned "Rs" a mis-split "2 Rs 25" leaves behind, say.
      const books = TestBed.inject(BookService) as SpyObj<BookService>
      books.findBook.mockImplementation((id: string) =>
        id === "Rs" ? ({ ...BOOK, id: "about" } as Book) : MARK,
      )
      bibleRef.extract.mockReturnValue([
        reference("Rs", 25, 1, 2),
        reference("mrk", 12, 28, 34),
      ])
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [
            verse(34, [plain("Texto"), references("Rs 25,1-2; Mc 12,28-34")]),
          ],
        },
      })

      const labels = component.referenceGroups.flatMap((group) =>
        group.entries.map((entry) => entry.label),
      )
      expect(labels).toEqual(["Marcos 12,28-34"])
      expect(api.getChapter).not.toHaveBeenCalledWith("about", 25)
    })

    // Mt 5 prints "(Mateus 5,1-7,29)" under the sermon's heading: the sermon
    // is what is being read, so the panel offered the page to itself.
    it("leaves out a range that holds the passage it is printed under", () => {
      const sermon: BibleReference = {
        match: "Mateus 5,1-7,29",
        index: 0,
        book: "mat",
        chapter: 5,
        crossChapter: {
          type: "crossChapterRange",
          startChapter: 5,
          startVerse: 1,
          endChapter: 7,
          endVerse: 29,
        },
      }
      bibleRef.extract.mockReturnValue([sermon, reference("mrk", 1, 1, 8)])
      const at = (number: number, text: TextType[]) => ({
        ...verse(number, text),
        chapterNumber: 5,
      })
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 5,
          verses: [
            at(0, [
              heading("O sermão da montanha"),
              references("(Mateus 5,1-7,29)"),
            ]),
            at(1, [plain("Vendo ele as multidões")]),
            at(12, [plain("Alegrai-vos")]),
          ],
        },
      })

      const labels = component.referenceGroups.flatMap((group) =>
        group.entries.map((entry) => entry.label),
      )
      expect(labels).toEqual(["Marcos 1,1-8"])
    })

    // Part of the chapter under reading is a reference worth following.
    it("keeps a range inside the passage, and one that only overlaps it", () => {
      bibleRef.extract.mockReturnValue([
        reference("mat", 5, 3, 12),
        reference("mat", 4, 1, 25),
      ])
      const at = (number: number, text: TextType[]) => ({
        ...verse(number, text),
        chapterNumber: 5,
      })
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 5,
          verses: [
            at(0, [heading("O sermão"), references("Mt 5,3-12; 4,1-25")]),
            at(1, [plain("Vendo ele")]),
            at(20, [plain("Digo-vos")]),
          ],
        },
      })

      const labels = component.referenceGroups.flatMap((group) =>
        group.entries.map((entry) => entry.label),
      )
      expect(labels).toEqual(["Mateus 5,3-12", "Mateus 4,1-25"])
    })

    // The old chapter's request, still out when the reader moved on, answered
    // into what the panel keeps for the chapters it has quoted.
    it("lets go of the references still being fetched when the chapter changes", () => {
      bibleRef.extract.mockImplementation((text: string) =>
        text === "Mc 12,28-34" ? [reference("mrk", 12, 28, 34)] : [],
      )
      const pending = new Subject<Chapter>()
      api.getChapter.mockReturnValue(pending)
      const citing = (number: number): Chapter => ({
        bookId: "mat",
        number,
        verses: [verse(1, [plain("Texto"), references("Mc 12,28-34")])],
      })
      setInputs({ book: BOOK, chapter: citing(22) })
      expect(api.getChapter).toHaveBeenCalledTimes(1)

      setInputs({ chapter: { bookId: "mat", number: 23, verses: [] } })
      expect(pending.observed).toBe(false)
      pending.next({
        bookId: "mrk",
        number: 12,
        verses: [verse(28, [plain("Qual é o primeiro?")])],
      })

      // Not remembered as quoted: the next chapter to cite it asks again.
      setInputs({ chapter: citing(24) })
      expect(api.getChapter).toHaveBeenCalledTimes(2)
    })

    it("does not fetch a chapter again to quote from it a second time", () => {
      bibleRef.extract.mockImplementation((text: string) =>
        text === "Mc 12,28-34" ? [reference("mrk", 12, 28, 34)] : [],
      )
      const chapter = (number: number): Chapter => ({
        bookId: "mat",
        number,
        verses: [verse(1, [plain("Texto"), references("Mc 12,28-34")])],
      })
      setInputs({ book: BOOK, chapter: chapter(22) })
      expect(api.getChapter).toHaveBeenCalledTimes(1)

      // Another chapter citing the same one: back and forth between the two
      // used to refetch Mark 12 every time.
      setInputs({ chapter: chapter(23) })

      expect(api.getChapter).toHaveBeenCalledTimes(1)
      expect(component.referenceGroups[0].entries[0].verses.length).toBe(0)
    })

    // Sir 1 stores its prologue under keys 1-8 and verse 1 under key 9.
    it("labels a group with the printed numbers, not the stored keys", () => {
      bibleRef.extract.mockImplementation((text: string) =>
        text === "Mc 12,28-34" ? [reference("mrk", 12, 28, 34)] : [],
      )
      const own = (key: number, label: string, parts: Verse["text"]) => ({
        ...verse(key, parts),
        bookId: "sir",
        chapterNumber: 1,
        numberLabel: label,
      })
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "sir",
          number: 1,
          verses: [
            own(9, "1", [plain("Texto"), references("Mc 12,28-34")]),
            own(10, "2", [plain("Texto")]),
          ],
        },
      })

      expect(component.referenceGroups[0].label).toBe("1,1-2")
    })

    it("groups references under the passage they open, not the verse before it", () => {
      bibleRef.extract.mockImplementation((text: string) =>
        text === "Mc 12,28-34" ? [reference("mrk", 12, 28, 34)] : [],
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [
            // The heading and its references arrive in verse 33's payload,
            // but they introduce the passage beginning at verse 34.
            verse(33, [
              plain("E a multidão, ouvindo-o"),
              heading("O mandamento do amor"),
              references("Mc 12,28-34"),
            ]),
            verse(34, [plain("Constando-lhes")]),
            verse(39, [plain("O segundo é semelhante")]),
          ],
        },
      })

      expect(component.referenceGroups.length).toBe(1)
      expect(component.referenceGroups[0].verseNumber).toBe(34)
      expect(component.referenceGroups[0].label).toBe("22,34-39")
      expect(component.referenceGroups[0].entries[0].label).toBe(
        "Marcos 12,28-34",
      )
    })

    it("passes over the range a division prints under its own title", () => {
      // Hebrews 1 opens "PRÓLOGO (1,1-4)" and then "Deus falou-nos por seu
      // Filho": the first parenthesis is the extent of the division, not a
      // passage the text points at. Both arrive as references elements.
      bibleRef.extract.mockImplementation((text: string) =>
        text === "(1,1-4)"
          ? [reference("heb", 1, 1, 4)]
          : text === "(Gn 46,1-27)"
            ? [reference("gen", 46, 1, 27)]
            : [],
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "heb",
          number: 1,
          verses: [
            verse(0, [
              majorHeading("PRÓLOGO"),
              references("(1,1-4)"),
              heading("Deus falou-nos por seu Filho"),
              references("(Gn 46,1-27)"),
            ]),
            verse(1, [plain("Muitas vezes e de muitos modos")]),
          ],
        },
      })

      const entries = component.referenceGroups.flatMap(
        (group) => group.entries,
      )
      // One entry, and it is the passage the second block names.
      expect(entries.length).toBe(1)
      expect(entries[0].chapterNumber).toBe(46)
      // Under the passage's name, not the division's, and its verses.
      fixture.detectChanges()
      expect(
        fixture.nativeElement
          .querySelector(".reference-group .group-label")
          .textContent.replace(/\s+/g, " ")
          .trim(),
      ).toBe("Deus falou-nos por seu Filho 1,1")
    })

    it("names both ends of a reference that runs out of its chapter", () => {
      bibleRef.extract.mockReturnValue([
        {
          match: "Mc 1,5-2,52",
          index: 0,
          book: "mrk",
          chapter: 1,
          crossChapter: {
            type: "crossChapterRange",
            startChapter: 1,
            startVerse: 5,
            endChapter: 2,
            endVerse: 52,
          },
        },
      ] as ReturnType<BibleReferenceService["extract"]>)
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 1,
          verses: [verse(1, [plain("Genealogia"), references("Mc 1,5-2,52")])],
        },
      })

      expect(component.referenceGroups[0].entries[0].label).toBe(
        "Marcos 1,5-2,52",
      )
    })

    it("quotes the opening of a reference that runs out of its chapter", () => {
      bibleRef.extract.mockReturnValue([
        {
          match: "Mc 1,5-2,52",
          index: 0,
          book: "mrk",
          chapter: 1,
          crossChapter: {
            type: "crossChapterRange",
            startChapter: 1,
            startVerse: 5,
            endChapter: 2,
            endVerse: 52,
          },
        },
      ] as ReturnType<BibleReferenceService["extract"]>)
      api.getChapter.mockReturnValue(
        of({
          bookId: "mrk",
          number: 1,
          verses: [4, 5, 6, 7, 8].map((number) => ({
            bookId: "mrk",
            chapterNumber: 1,
            number,
            verseLabel: String(number),
            text: [plain(`verso ${number}`)],
          })),
        }),
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 1,
          verses: [verse(1, [plain("Genealogia"), references("Mc 1,5-2,52")])],
        },
      })

      const entry = component.referenceGroups[0].entries[0]
      // Its opening verses, like any long passage — not the single verse it
      // starts on — and the way on to the rest of it.
      expect(entry.verses.map((quoted) => quoted.number)).toEqual([5, 6, 7])
      expect(entry.truncated).toBe(true)
    })

    // "Mc 12,1.5-7" cites verse 1 and verses 5 to 7: each is its own entry,
    // with its own label, link and quoted text, and a plain "Mc 12,1" printed
    // beside it is not listed a second time.
    it("lists each verse a reference lists, once", () => {
      bibleRef.extract.mockReturnValue([
        {
          match: "Mc 12,1.5-7",
          index: 0,
          book: "mrk",
          chapter: 12,
          verses: [
            { type: "single", verse: 1 },
            { type: "range", start: 5, end: 7 },
          ],
        },
        reference("mrk", 12, 1),
      ] as ReturnType<BibleReferenceService["extract"]>)
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(34, [references("Mc 12,1.5-7; 12,1")])],
        },
      })

      const entries = component.referenceGroups[0].entries
      expect(entries.map((entry) => entry.label)).toEqual([
        "Marcos 12,1",
        "Marcos 12,5-7",
      ])
      expect(entries[1].queryParams).toEqual({ verseStart: 5, verseEnd: 7 })
    })

    it("keeps the references printed after that range", () => {
      // Matthew heads its first division "(1,1-2,23; ver Lc 1,5-2,52)": the
      // division's own extent, and then the gospel to read beside it. Only
      // the extent is the heading's own.
      bibleRef.extract.mockReturnValue([
        {
          match: "1,1-2,23",
          index: 0,
          book: "mat",
          chapter: 1,
          crossChapter: {
            type: "crossChapterRange",
            startChapter: 1,
            startVerse: 1,
            endChapter: 2,
            endVerse: 23,
          },
        },
        reference("mrk", 1, 5, 52),
      ] as ReturnType<BibleReferenceService["extract"]>)
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 1,
          verses: [
            verse(0, [
              majorHeading("I. EVANGELHO DA INFÂNCIA DE JESUS"),
              references("(1,1-2,23; ver Mc 1,5-2,52)"),
            ]),
            verse(1, [plain("Genealogia de Jesus Cristo")]),
          ],
        },
      })

      const entries = component.referenceGroups.flatMap(
        (group) => group.entries,
      )
      expect(entries.length).toBe(1)
      expect(entries[0].bookId).toBe("mrk")
      // And it is headed by the division's own range, not by the passage that
      // happens to start on the same verse: the parallel gospel is a parallel
      // to the whole of "I. EVANGELHO DA INFÂNCIA DE JESUS".
      expect(component.referenceGroups[0].label).toBe("1,1-2,23")
    })

    // A division's parallels and the first passage's start and end on the same
    // verses; the passage a verse falls in is both of them, not the first.
    it("marks a division's group and a passage's group alike for a verse both cover", () => {
      bibleRef.extract.mockImplementation((text: string) => {
        if (text === "(1,1-2,23; ver Mc 1,5-2,52)") {
          return [
            {
              match: "1,1-2,23",
              index: 0,
              book: "mat",
              chapter: 1,
              crossChapter: {
                type: "crossChapterRange",
                startChapter: 1,
                startVerse: 1,
                endChapter: 2,
                endVerse: 23,
              },
            },
            reference("mrk", 1, 5, 52),
          ] as ReturnType<BibleReferenceService["extract"]>
        }
        return text === "Lc 3,23-38" ? [reference("luk", 3, 23, 38)] : []
      })
      const target = verse(3, [plain("Isaac gerou Jacob")])
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 1,
          verses: [
            verse(0, [
              majorHeading("I. EVANGELHO DA INFÂNCIA DE JESUS"),
              references("(1,1-2,23; ver Mc 1,5-2,52)"),
              heading("Genealogia de Jesus"),
              references("Lc 3,23-38"),
            ]),
            verse(1, [plain("Genealogia de Jesus Cristo")]),
            verse(2, [plain("Abraão gerou Isaac")]),
            target,
          ],
        },
        selection: { verse: target },
      })

      expect(component.referenceGroups.length).toBe(2)
      expect(
        component.referenceGroups.map((group) => group.verseNumber),
      ).toEqual([1, 1])
      expect(
        component.referenceGroups.map((group) =>
          component.isCurrentGroup(group),
        ),
      ).toEqual([true, true])
    })

    it("ends a passage where the next heading begins", () => {
      bibleRef.extract.mockImplementation((text: string) =>
        text === "Mc 12,28-34" ? [reference("mrk", 12, 28, 34)] : [],
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [
            verse(33, [
              plain("E a multidão"),
              heading("O mandamento do amor"),
              references("Mc 12,28-34"),
            ]),
            verse(34, [plain("Constando-lhes")]),
            verse(40, [plain("Destes dois"), heading("O Messias")]),
            verse(41, [plain("Estando os fariseus")]),
          ],
        },
      })

      expect(component.referenceGroups[0].label).toBe("22,34-40")
      expect(component.referenceGroups[0].lastVerse).toBe(40)
    })

    it("names the passage a chapter's opening parallels cover", () => {
      bibleRef.extract.mockReturnValue([reference("luk", 14, 15, 24)])
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [
            // Verse 0 is the front matter: the heading and the references
            // under it arrive here, ahead of the verse they introduce.
            verse(0, [
              heading("Parábola do grande banquete"),
              references("Lc 14,15-24"),
            ]),
            verse(1, [plain("Tendo Jesus recomeçado")]),
            verse(2, [plain("O Reino do Céu")]),
          ],
        },
      })

      // They belong to the passage that heading opens, which runs from the
      // first verse to the end of the chapter — not to verse 0.
      expect(component.referenceGroups[0].verseNumber).toBe(1)
      expect(component.referenceGroups[0].label).toBe("22,1-2")
    })

    it("shows a reference once even when the verse prints it twice", () => {
      bibleRef.extract.mockReturnValue([
        reference("mrk", 12, 31),
        reference("mrk", 12, 31),
      ])
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(39, [references("Mc 12,31"), references("Mc 12,31")])],
        },
      })

      expect(component.referenceGroups[0].entries.length).toBe(1)
    })

    it("fetches one chapter for references that share it", () => {
      bibleRef.extract.mockImplementation((text: string) =>
        text === "a" ? [reference("mrk", 12, 28)] : [reference("mrk", 12, 31)],
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(34, [references("a")]), verse(39, [references("b")])],
        },
      })

      expect(api.getChapter).toHaveBeenCalledTimes(1)
      expect(api.getChapter).toHaveBeenCalledWith("mrk", 12)
    })

    it("quotes up to three verses of a passage and offers the rest as a link", () => {
      bibleRef.extract.mockReturnValue([reference("mrk", 12, 28, 34)])
      api.getChapter.mockReturnValue(
        of({
          bookId: "mrk",
          number: 12,
          verses: [28, 29, 30, 31, 32, 33, 34].map((number) => ({
            bookId: "mrk",
            chapterNumber: 12,
            number,
            verseLabel: String(number),
            text: [plain(`verso ${number}`)],
          })),
        }),
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(34, [references("Mc 12,28-34")])],
        },
      })

      const entry = component.referenceGroups[0].entries[0]
      expect(entry.verses.map((v) => v.number)).toEqual([28, 29, 30])
      expect(entry.truncated).toBe(true)
      expect(
        fixture.nativeElement.querySelector(".reference-more"),
      ).toBeTruthy()
    })

    // «Abrir ao lado» and «Ler a passagem inteira» were 14px tall.
    it("gives the links on to a passage a target of at least 24px", () => {
      bibleRef.extract.mockReturnValue([reference("mrk", 12, 28, 34)])
      api.getChapter.mockReturnValue(
        of({
          bookId: "mrk",
          number: 12,
          verses: [28, 29, 30, 31, 32, 33, 34].map((number) => ({
            bookId: "mrk",
            chapterNumber: 12,
            number,
            verseLabel: String(number),
            text: [plain(`verso ${number}`)],
          })),
        }),
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(34, [references("Mc 12,28-34")])],
        },
      })
      document.body.append(fixture.nativeElement)
      // The layout's tokens, which ship with its own chunk.
      fixture.nativeElement.style.setProperty("--study-type-label", "12px")

      const links: HTMLElement[] = Array.from(
        fixture.nativeElement.querySelectorAll(".reference-more"),
      )
      expect(links.map((link) => link.tagName)).toEqual(["BUTTON", "A"])
      for (const link of links) {
        expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(24)
      }
      fixture.nativeElement.remove()
    })

    it("does not mark a short passage as running on", () => {
      bibleRef.extract.mockReturnValue([reference("mrk", 12, 30, 31)])
      api.getChapter.mockReturnValue(
        of({
          bookId: "mrk",
          number: 12,
          verses: [30, 31].map((number) => ({
            bookId: "mrk",
            chapterNumber: 12,
            number,
            verseLabel: String(number),
            text: [plain(`verso ${number}`)],
          })),
        }),
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(39, [references("Mc 12,30-31")])],
        },
      })

      const entry = component.referenceGroups[0].entries[0]
      expect(entry.verses.length).toBe(2)
      expect(entry.truncated).toBeFalsy()
      // The link on to the rest of the passage, specifically: the button that
      // opens it beside the chapter is offered on every reference.
      expect(fixture.nativeElement.querySelector("a.reference-more")).toBeNull()
    })

    it("links the passage even when its text cannot be fetched", () => {
      bibleRef.extract.mockReturnValue([reference("mrk", 12, 31)])
      api.getChapter.mockReturnValue(throwError(() => new Error("offline")))
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(39, [references("Mc 12,31")])],
        },
      })

      const link = fixture.nativeElement.querySelector(".reference-label")
      expect(link.getAttribute("href")).toBe("/mc/12?verseStart=31")
    })

    it("shows the referenced verse's own words, without its apparatus", () => {
      bibleRef.extract.mockReturnValue([reference("mrk", 12, 31)])
      api.getChapter.mockReturnValue(
        of({
          bookId: "mrk",
          number: 12,
          verses: [
            {
              bookId: "mrk",
              chapterNumber: 12,
              number: 31,
              verseLabel: "31",
              text: [
                {
                  type: "section",
                  tag: "s1",
                  text: "Título",
                },
                plain("Não há mandamento maior do que estes."),
                footnote("12, 31", "uma nota"),
              ],
            },
          ],
        }),
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(39, [references("Mc 12,31")])],
        },
      })

      expect(component.referenceGroups[0].entries[0].verses).toEqual([
        {
          number: 31,
          lines: [
            [{ text: "Não há mandamento maior do que estes.", allCaps: false }],
          ],
          breakBefore: false,
        },
      ])
    })

    it("quotes the opening of a chapter cited whole", () => {
      // "Jb 38" names a chapter, not a verse in it.
      bibleRef.extract.mockReturnValue([
        { match: "Jb 38", index: 0, book: "job", chapter: 38 },
      ] as ReturnType<BibleReferenceService["extract"]>)
      api.getChapter.mockReturnValue(
        of({
          bookId: "job",
          number: 38,
          verses: [
            // The front matter carries the heading, not words to quote.
            {
              bookId: "job",
              chapterNumber: 38,
              number: 0,
              verseLabel: "front",
              text: [plain("Discurso do Senhor")],
            },
            ...[1, 2, 3, 4].map((number) => ({
              bookId: "job",
              chapterNumber: 38,
              number,
              verseLabel: String(number),
              text: [plain(`verso ${number}`)],
            })),
          ],
        }),
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(34, [references("Jb 38")])],
        },
      })

      const entry = component.referenceGroups[0].entries[0]
      expect(entry.verses.map((v) => v.number)).toEqual([1, 2, 3])
      expect(entry.truncated).toBe(true)
    })

    it("does not open a quoted psalm on an invisible character", () => {
      bibleRef.extract.mockReturnValue([
        { match: "Sl 8", index: 0, book: "psa", chapter: 8 },
      ] as ReturnType<BibleReferenceService["extract"]>)
      api.getChapter.mockReturnValue(
        of({
          bookId: "psa",
          number: 8,
          verses: [
            {
              bookId: "psa",
              chapterNumber: 8,
              number: 1,
              verseLabel: "1",
              // Poetry opens on a zero-width space, which trim() keeps.
              text: [
                { type: "quote", text: "\u200b" },
                plain("Ao diretor do coro."),
              ] as TextType[],
            },
          ],
        }),
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(34, [references("Sl 8")])],
        },
      })

      expect(component.referenceGroups[0].entries[0].verses[0].lines).toEqual([
        [{ text: "Ao diretor do coro.", allCaps: false }],
      ])
    })

    it("sets a quoted psalm in its own lines, with the divine name in caps", () => {
      bibleRef.extract.mockReturnValue([
        { match: "Sl 104", index: 0, book: "psa", chapter: 104 },
      ] as ReturnType<BibleReferenceService["extract"]>)
      api.getChapter.mockReturnValue(
        of({
          bookId: "psa",
          number: 104,
          verses: [
            {
              bookId: "psa",
              chapterNumber: 104,
              number: 1,
              verseLabel: "1",
              text: [
                { type: "quote", text: "\u200b" },
                {
                  type: "text",
                  text: "Bendiz, ó minha alma, o ",
                },
                {
                  type: "text",
                  text: "Senhor",
                  allCaps: true,
                },
                { type: "text", text: "!" },
                {
                  type: "quote",
                  text: "Estás revestido de esplendor",
                },
              ] as TextType[],
            },
          ],
        }),
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(34, [references("Sl 104")])],
        },
      })

      const [preview] = component.referenceGroups[0].entries[0].verses
      // Two lines, not one paragraph — and the spacing the edition prints,
      // rather than "o Senhor !" from trimming each run and rejoining.
      expect(preview.lines.length).toBe(2)
      expect(preview.lines[0].map((run) => run.text).join("")).toBe(
        "Bendiz, ó minha alma, o Senhor!",
      )
      expect(preview.lines[0].some((run) => run.allCaps)).toBe(true)
      expect(preview.lines[1][0].text).toBe("Estás revestido de esplendor")
    })

    it("breaks where the edition does, on a paragraph as well as a quote", () => {
      // Hebrews 1,5 is a line of prose and then the scripture it quotes, set
      // by this edition as a paragraph. Run together it reads "disse Deus
      // alguma vez:Tu és meu Filho".
      bibleRef.extract.mockReturnValue([
        { match: "Hb 1,5", index: 0, book: "heb", chapter: 1 },
      ] as ReturnType<BibleReferenceService["extract"]>)
      api.getChapter.mockReturnValue(
        of({
          bookId: "heb",
          number: 1,
          verses: [
            {
              bookId: "heb",
              chapterNumber: 1,
              number: 5,
              verseLabel: "5",
              text: [
                footnote("a", "uma nota"),
                plain("Com efeito, a qual dos anjos disse Deus alguma vez:"),
                paragraph("Tu és meu Filho, Eu hoje te gerei?"),
                // The paragraph that closes a verse carries a newline and
                // nothing else, and must not leave an empty line behind.
                paragraph("\n"),
              ] as TextType[],
            },
          ],
        }),
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(34, [references("Hb 1,5")])],
        },
      })

      const [preview] = component.referenceGroups[0].entries[0].verses
      expect(preview.lines.length).toBe(2)
      expect(preview.lines[0].map((run) => run.text).join("")).toBe(
        "Com efeito, a qual dos anjos disse Deus alguma vez:",
      )
      expect(preview.lines[1][0].text).toBe(
        "Tu és meu Filho, Eu hoje te gerei?",
      )
    })

    it("gives each verse of a quoted psalm its own line", () => {
      bibleRef.extract.mockReturnValue([
        { match: "Sl 104", index: 0, book: "psa", chapter: 104 },
      ] as ReturnType<BibleReferenceService["extract"]>)
      const poetry = (number: number) => ({
        bookId: "psa",
        chapterNumber: 104,
        number,
        verseLabel: String(number),
        text: [{ type: "quote", text: `linha ${number}` }] as TextType[],
      })
      api.getChapter.mockReturnValue(
        of({ bookId: "psa", number: 104, verses: [poetry(1), poetry(2)] }),
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(34, [references("Sl 104")])],
        },
      })

      const [first, second] = component.referenceGroups[0].entries[0].verses
      expect(first.breakBefore).toBe(false)
      // Otherwise verse 2's number runs straight into the end of verse 1.
      expect(second.breakBefore).toBe(true)
    })

    it("lets prose verses run on, as the chapter does", () => {
      bibleRef.extract.mockReturnValue([reference("mrk", 12, 30, 31)])
      const prose = (number: number) => ({
        bookId: "mrk",
        chapterNumber: 12,
        number,
        verseLabel: String(number),
        text: [plain(`verso ${number}`)],
      })
      api.getChapter.mockReturnValue(
        of({ bookId: "mrk", number: 12, verses: [prose(30), prose(31)] }),
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(34, [references("Mc 12,30-31")])],
        },
      })

      const verses = component.referenceGroups[0].entries[0].verses
      expect(verses.every((v) => !v.breakBefore)).toBe(true)

      // Nothing else separates them: whitespace-only text is dropped from a
      // template, and the number's own margin is a pixel.
      fixture.detectChanges()
      const numbers: HTMLElement[] = Array.from(
        fixture.nativeElement.querySelectorAll(
          ".reference-text .reference-verse-number",
        ),
      )
      expect(numbers.map((n) => n.textContent)).toEqual(["30", "31"])
      expect(numbers[0].previousElementSibling).toBeNull()
      expect(numbers[1].previousElementSibling?.textContent).toBe(" ")
    })

    it("names both ends of a run of whole chapters", () => {
      bibleRef.extract.mockReturnValue([
        {
          match: "Jb 38-39",
          index: 0,
          book: "job",
          chapter: 38,
          endChapter: 39,
        },
      ] as ReturnType<BibleReferenceService["extract"]>)
      api.getChapter.mockReturnValue(
        of({
          bookId: "job",
          number: 38,
          verses: [
            {
              bookId: "job",
              chapterNumber: 38,
              number: 1,
              verseLabel: "1",
              text: [plain("Então, do seio da tempestade")],
            },
          ],
        }),
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(34, [references("Jb 38-39")])],
        },
      })

      const entry = component.referenceGroups[0].entries[0]
      // Job, not the About page: the book has to resolve for this to mean
      // anything, and the label says how far the run goes.
      expect(entry.label).toBe("Mateus 38-39")
      expect(entry.queryParams).toBeNull()
      // Its opening verses stand for it, as for any chapter cited whole.
      expect(entry.verses.length).toBe(1)
    })

    it("keeps a reference as a link when its text cannot be fetched", () => {
      bibleRef.extract.mockReturnValue([reference("mrk", 12, 31)])
      api.getChapter.mockReturnValue(throwError(() => new Error("offline")))
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(39, [references("Mc 12,31")])],
        },
      })

      const entry = component.referenceGroups[0].entries[0]
      expect(entry.failed).toBe(true)
      expect(entry.link).toEqual(["/", "mc", 12])
    })

    it("does not refetch when the reader only selects a verse", () => {
      bibleRef.extract.mockReturnValue([reference("mrk", 12, 31)])
      const chapter: Chapter = {
        bookId: "mat",
        number: 22,
        verses: [verse(39, [references("Mc 12,31")])],
      }
      setInputs({ book: BOOK, chapter })
      api.getChapter.mockClear()

      setInputs({ selection: { verse: chapter.verses?.[0] as Verse } })

      expect(api.getChapter).not.toHaveBeenCalled()
    })

    it("keeps the passage's references marked for every verse in it", () => {
      bibleRef.extract.mockImplementation((text: string) =>
        text === "Mc 12,28-34" ? [reference("mrk", 12, 28, 34)] : [],
      )
      const chapter: Chapter = {
        bookId: "mat",
        number: 22,
        verses: [
          // The heading and the references sit on the verse that opens the
          // passage; the rest of it carries neither.
          verse(34, [
            {
              type: "section",
              tag: "s1",
              text: "O mandamento do amor",
            },
            references("Mc 12,28-34"),
            plain("Constando-lhes"),
          ]),
          verse(39, [plain("O segundo é semelhante")]),
          verse(40, [plain("Destes dois mandamentos")]),
          verse(41, [
            {
              type: "section",
              tag: "s1",
              text: "O Messias",
            },
            plain("Estando os fariseus reunidos"),
          ]),
        ],
      }
      setInputs({ book: BOOK, chapter })

      const group = component.referenceGroups[0]
      expect(group.lastVerse).toBe(40)

      // The verse carrying them, a verse in the middle, and the last verse
      // of the passage all keep the group marked.
      for (const number of [34, 39, 40]) {
        setInputs({
          selection: {
            verse: chapter.verses?.find((v) => v.number === number) as Verse,
          },
        })
        expect(component.isCurrentGroup(group), `verse ${number}`).toBe(true)
      }

      // The next passage is not this one.
      setInputs({
        selection: {
          verse: chapter.verses?.find((v) => v.number === 41) as Verse,
        },
      })
      expect(component.isCurrentGroup(group)).toBe(false)
    })

    it("follows the verse on screen without marking it", () => {
      bibleRef.extract.mockImplementation((text: string) =>
        text === "Mc 12,28-34" ? [reference("mrk", 12, 28, 34)] : [],
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [
            verse(34, [references("Mc 12,28-34"), plain("Constando-lhes")]),
            verse(39, [plain("O segundo é semelhante")]),
          ],
        },
      })

      setInputs({ visibleVerse: 39 })
      fixture.detectChanges()

      // The panel follows the reader down the chapter...
      expect(component.activeVerse).toBe(39)
      // ...but scrolling past a verse is not choosing it, so nothing is
      // marked until the reader actually picks one.
      expect(component.isCurrentGroup(component.referenceGroups[0])).toBe(false)
      expect(
        fixture.nativeElement.querySelector(".reference-group.current"),
      ).toBeNull()
    })

    it("marks the passage once the reader picks a verse in it", () => {
      bibleRef.extract.mockImplementation((text: string) =>
        text === "Mc 12,28-34" ? [reference("mrk", 12, 28, 34)] : [],
      )
      const chapter: Chapter = {
        bookId: "mat",
        number: 22,
        verses: [
          verse(34, [references("Mc 12,28-34"), plain("Constando-lhes")]),
          verse(39, [plain("O segundo é semelhante")]),
        ],
      }
      setInputs({ book: BOOK, chapter, visibleVerse: 39 })

      setInputs({
        selection: { verse: chapter.verses?.[1] as Verse },
      })
      fixture.detectChanges()

      expect(component.isCurrentGroup(component.referenceGroups[0])).toBe(true)
      expect(
        fixture.nativeElement.querySelector(".reference-group.current"),
      ).toBeTruthy()
    })

    it("stops marking when the reader lets the verse go", () => {
      bibleRef.extract.mockImplementation((text: string) =>
        text === "Mc 12,28-34" ? [reference("mrk", 12, 28, 34)] : [],
      )
      const chapter: Chapter = {
        bookId: "mat",
        number: 22,
        verses: [verse(34, [references("Mc 12,28-34"), plain("Constando")])],
      }
      setInputs({
        book: BOOK,
        chapter,
        selection: { verse: chapter.verses?.[0] as Verse },
      })
      expect(component.isCurrentGroup(component.referenceGroups[0])).toBe(true)

      setInputs({ selection: null, visibleVerse: 34 })

      expect(component.isCurrentGroup(component.referenceGroups[0])).toBe(false)
    })

    it("lets a chosen verse outrank the one on screen", () => {
      bibleRef.extract.mockReturnValue([])
      const chosen = verse(12, [plain("escolhido")])
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [chosen] },
        selection: { verse: chosen },
        visibleVerse: 39,
      })

      expect(component.activeVerse).toBe(12)
    })

    // The panel stayed on the verse chosen while the text scrolled on.
    it("keeps up with the scrolling after a verse was chosen, and keeps it marked", () => {
      bibleRef.extract.mockReturnValue([])
      const chosen = verse(12, [plain("escolhido")])
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [chosen] },
        selection: { verse: chosen },
      })
      expect(component.activeVerse).toBe(12)

      // The page scrolling by itself (stepping to a verse brings it into
      // view) is not the reader's: the panel stays on the verse.
      setInputs({ visibleVerse: 39 })
      expect(component.activeVerse).toBe(12)

      setInputs({ visibleVerse: 40, readerScroll: 1 })

      expect(component.activeVerse).toBe(40)
      expect(component.isCurrent(12)).toBe(true)

      // A fling goes on scrolling after the last input: still the reader's.
      setInputs({ visibleVerse: 41 })
      expect(component.activeVerse).toBe(41)

      // A new choice takes the panel back to it.
      setInputs({ selection: { verse: chosen } })
      expect(component.activeVerse).toBe(12)
    })

    // The reader had taken hold of the panel by hand: the text they then scroll
    // is what they are reading.
    it("takes the panel back when the reader scrolls the text", async () => {
      vi.useFakeTimers()
      bibleRef.extract.mockReturnValue([reference("mrk", 12, 31)])
      const first = verse(34, [references("Mc 12,28")])
      const second = verse(39, [references("Mc 12,31")])
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [first, second] },
        visibleVerse: 34,
      })
      await vi.advanceTimersByTimeAsync(50)
      fixture.nativeElement
        .querySelector(".tab-body")
        .dispatchEvent(new Event("wheel"))
      const follow = vi.spyOn(
        component as unknown as { scrollActiveIntoView: () => void },
        "scrollActiveIntoView",
      )

      setInputs({ visibleVerse: 39 })
      expect(follow).not.toHaveBeenCalled()

      setInputs({ visibleVerse: 40, readerScroll: 1 })
      expect(follow).toHaveBeenCalled()
    })

    // The reader presses the panel between the scroll and the frame that follows it.
    it("does not follow into a panel the reader took hold of in the meantime", async () => {
      vi.useFakeTimers()
      bibleRef.extract.mockReturnValue([reference("mrk", 12, 31)])
      const first = verse(34, [references("Mc 12,28")])
      const second = verse(39, [references("Mc 12,31")])
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [first, second] },
        selection: { verse: first },
      })
      await vi.advanceTimersByTimeAsync(50)
      // Reaching for the panel once, so it is listening for the takeover.
      fixture.nativeElement
        .querySelector(".tab-body")
        .dispatchEvent(new Event("wheel"))
      const follow = vi.spyOn(
        component as unknown as { followActiveVerse: () => void },
        "followActiveVerse",
      )
      setInputs({ visibleVerse: 39, readerScroll: 1 })
      fixture.nativeElement
        .querySelector(".tab-body")
        .dispatchEvent(new Event("wheel"))
      await vi.advanceTimersByTimeAsync(50)

      expect(follow).not.toHaveBeenCalled()
    })

    it("goes back to following the screen once the verse is let go", () => {
      bibleRef.extract.mockReturnValue([])
      const chosen = verse(12, [plain("escolhido")])
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [chosen] },
        selection: { verse: chosen },
        visibleVerse: 39,
      })

      setInputs({ selection: null })

      expect(component.activeVerse).toBe(39)
    })

    it("stops following once the reader scrolls the panel themselves", async () => {
      vi.useFakeTimers()
      bibleRef.extract.mockReturnValue([reference("mrk", 12, 31)])
      const first = verse(34, [references("Mc 12,28")])
      const second = verse(39, [references("Mc 12,31")])
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [first, second] },
        visibleVerse: 34,
      })
      await vi.advanceTimersByTimeAsync(50)
      const follow = vi.spyOn(
        component as unknown as { scrollActiveIntoView: () => void },
        "scrollActiveIntoView",
      )

      // They are reading something in the panel; the text scrolling on under
      // their other hand must not take it away from them.
      fixture.nativeElement
        .querySelector(".tab-body")
        .dispatchEvent(new Event("wheel"))
      setInputs({ visibleVerse: 39 })
      expect(follow).not.toHaveBeenCalled()

      // Picking a verse is asking the panel to look somewhere: it follows.
      setInputs({ selection: { verse: second } })
      expect(follow).toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(50)
    })

    // The panel had gone to this passage's group, and the reader scrolled it
    // away by hand: choosing a verse in the same passage asks it to come back,
    // but the anchor was the one it already stood at, and it stayed put.
    it("looks again for a chosen verse's entries after the reader scrolled the panel", async () => {
      vi.useFakeTimers()
      bibleRef.extract.mockReturnValue([reference("mrk", 12, 31)])
      const second = verse(39, [references("Mc 12,31")])
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [second] },
        visibleVerse: 39,
      })
      await vi.advanceTimersByTimeAsync(50)
      const place = vi.spyOn(StudyPanelComponent, "scrollTargetFor")
      fixture.nativeElement
        .querySelector(".tab-body")
        .dispatchEvent(new Event("wheel"))
      place.mockClear()

      setInputs({ selection: { verse: second } })
      await vi.advanceTimersByTimeAsync(50)

      // Whether it moves is for scrollTargetFor to say: only that it was asked.
      expect(place).toHaveBeenCalled()
    })

    // Folded, the content is not displayed: offsets read 0, so the follow
    // moved nothing and was still taken for done.
    describe("while the panel is folded away", () => {
      const open = async () => {
        vi.useFakeTimers()
        bibleRef.extract.mockReturnValue([reference("mrk", 12, 31)])
        const second = verse(39, [references("Mc 12,31")])
        setInputs({
          book: BOOK,
          chapter: { bookId: "mat", number: 22, verses: [second] },
          collapsed: true,
        })
        const place = vi.spyOn(StudyPanelComponent, "scrollTargetFor")
        setInputs({ visibleVerse: 39 })
        await vi.advanceTimersByTimeAsync(50)
        return place
      }

      it("does not follow the reading position", async () => {
        const place = await open()

        expect(place).not.toHaveBeenCalled()
      })

      it("catches up with the reading position once unfolded", async () => {
        const place = await open()
        // Only what unfolding does: a follow made while folded is not it.
        place.mockClear()

        setInputs({ collapsed: false })
        await vi.advanceTimersByTimeAsync(50)

        expect(place).toHaveBeenCalled()
      })
    })

    it("marks the selected verse's group as the current one", () => {
      bibleRef.extract.mockReturnValue([reference("mrk", 12, 31)])
      const target = verse(39, [references("Mc 12,31")])
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [target] },
        selection: { verse: target },
      })

      expect(
        fixture.nativeElement.querySelector(".reference-group.current"),
      ).toBeTruthy()
    })
  })

  describe("opening a reference beside the chapter", () => {
    function openFirstReference(): ParallelRequest[] {
      bibleRef.extract.mockImplementation((text: string) =>
        text === "Mc 12,28-34" ? [reference("mrk", 12, 28, 34)] : [],
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [
            verse(33, [plain("E a multidão"), references("Mc 12,28-34")]),
            verse(34, [plain("Constando-lhes")]),
          ],
        },
      })

      const asked: ParallelRequest[] = []
      component.openBeside.subscribe((request) => asked.push(request))
      const button = fixture.nativeElement.querySelector(
        "button.reference-more",
      ) as HTMLButtonElement
      button.click()
      return asked
    }

    it("asks for the passage the reference names", () => {
      const asked = openFirstReference()

      expect(asked.length).toBe(1)
      expect(asked[0]).toEqual(
        expect.objectContaining({
          label: "Marcos 12,28-34",
          bookId: "mrk",
          chapterNumber: 12,
          verseStart: 28,
          verseEnd: 34,
        }),
      )
    })

    it("offers it on every reference, not only the ones cut short", () => {
      // The preview here is the whole passage, so there is no "read it all"
      // link — the parallel is still the point of looking the reference up.
      const asked = openFirstReference()

      expect(asked.length).toBe(1)
      expect(
        fixture.nativeElement.querySelectorAll("button.reference-more").length,
      ).toBe(1)
    })
  })

  describe("footnotes", () => {
    // The template's own whitespace around a run of text and a link put a space
    // inside the brackets and before the semicolons: «( Gn 9,20-27 ;».
    it("sets a note's references without the template's spaces around them", () => {
      const text = "Cf. (Gn 9,20-27; 1 Rs 21,3) e v.16; 14,13-14."
      const target = verse(2, [footnote("22, 2", text)])
      // Where the real service finds them in the text.
      bibleRef.extract.mockImplementation((from: string) =>
        ["Gn 9,20-27", "1 Rs 21,3", "v.16", "14,13-14"].map((match) => ({
          ...reference("gen", 9, 20, 27),
          match,
          index: from.indexOf(match),
        })),
      )
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [target] },
        selection: null,
      })

      component.selectTab("footnotes")
      fixture.detectChanges()

      const set = fixture.nativeElement.querySelector(".footnote-text")
      expect(set.querySelectorAll("a").length).toBeGreaterThan(0)
      expect(set.textContent.trim()).toBe(text)
    })

    it("lists the whole chapter's footnotes, not just the selected verse's", () => {
      const target = verse(2, [footnote("22, 2", "primeira nota")])
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [target, verse(11, [footnote("22, 11", "segunda nota")])],
        },
        selection: { verse: target },
      })

      expect(component.footnotes.map((entry) => entry.verseNumber)).toEqual([
        2, 11,
      ])
    })

    // The reader's notes are in the tab with the footnotes, verse by verse.
    it("lists the reader's own notes with the footnotes, in verse order", () => {
      const marks = TestBed.inject(MarksService)
      vi.spyOn(marks, "noteOf").mockImplementation((v) =>
        v.number === 2 || v.number === 5
          ? {
              text: `nota ${v.number}`,
              cite: {
                label: `Mateus 22,${v.number}`,
                link: { verseStart: v.number },
              },
              updated: 1,
            }
          : undefined,
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [
            verse(2, [footnote("22, 2", "primeira nota")]),
            verse(5, [plain("sem rodapé")]),
            verse(11, [footnote("22, 11", "segunda nota")]),
          ],
        },
        selection: null,
      })
      component.selectTab("footnotes")
      fixture.detectChanges()

      const rows = Array.from<Element>(
        fixture.nativeElement.querySelectorAll(".footnote"),
      ).map((row) => row.textContent?.replace(/\s+/g, " ").trim())
      expect(rows).toHaveLength(4)
      expect(rows[0]).toContain("primeira nota")
      expect(rows[1]).toContain("22, 2")
      expect(rows[1]).toContain("nota 2")
      expect(rows[2]).toContain("nota 5")
      expect(rows[3]).toContain("segunda nota")
    })

    // Scrolled in References, then switching: the new tab must match the verse read.
    it("places a newly opened tab at the verse being read", () => {
      const follow = vi.spyOn(
        component as unknown as { scrollActiveIntoView: () => void },
        "scrollActiveIntoView",
      )
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(2, [footnote("22, 2", "nota")])],
        },
        selection: null,
        visibleVerse: 2,
      })
      follow.mockClear()

      component.selectTab("footnotes")

      expect(follow).toHaveBeenCalled()
    })

    // The chosen verse's marker, after the reader scrolled on: the panel goes to it.
    it("opens a tab at the chosen verse, not the one scrolled to", () => {
      const chosen = verse(2, [footnote("22, 2", "nota")])
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [chosen, verse(9, [footnote("22, 9", "outra")])],
        },
        selection: { verse: chosen },
        visibleVerse: 2,
      })
      setInputs({ visibleVerse: 9, readerScroll: 1 })
      expect(component.activeVerse).toBe(9)

      component.openTab("footnotes", false, true)

      expect(component.activeVerse).toBe(2)
    })

    // The panel was scrolled away from the anchor it had placed: following resumes there.
    it("places the same anchor again once the reader's hold is released", () => {
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [verse(2, [])] },
        selection: null,
        visibleVerse: 2,
      })
      const inner = component as unknown as {
        scrolledAnchor?: number
        readerHoldsPanel: boolean
      }
      inner.scrolledAnchor = 2
      inner.readerHoldsPanel = true

      setInputs({ readerScroll: 1 })

      expect(inner.scrolledAnchor).toBeUndefined()
    })

    it("opens an own note for editing from its row", () => {
      const marks = TestBed.inject(MarksService)
      vi.spyOn(marks, "noteOf").mockReturnValue({
        text: "minha",
        cite: { label: "Mateus 22,2", link: { verseStart: 2 } },
        updated: 1,
      })
      const open = vi
        .spyOn(TestBed.inject(NotesService), "openAt")
        .mockReturnValue(undefined)
      const target = verse(2, [plain("texto")])
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [target] },
        selection: null,
      })
      component.selectTab("footnotes")
      fixture.detectChanges()

      ;(
        fixture.nativeElement.querySelector(".own-note") as HTMLButtonElement
      ).click()

      expect(open).toHaveBeenCalledWith(target)
    })

    // A click on a verse's footnote marker chooses the verse and asks for this tab.
    it("opens on the footnotes when the marker asked for them", () => {
      const target = verse(2, [footnote("22, 2", "uma nota")])
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [target] },
        selection: { verse: target },
      })

      // What the layout does for a click on a marker.
      component.openTab("footnotes")

      expect(component.activeTab).toBe("footnotes")
    })

    // The tab changes in the very pass that brings the selection, so what is
    // on the page when the scroll is worked out is still the References list.
    it("scrolls the footnotes to the clicked marker's entry, not to a References anchor", async () => {
      vi.useFakeTimers()
      bibleRef.extract.mockReturnValue([reference("mrk", 12, 31)])
      const seventh = verse(7, [footnote("22, 7", "sétima")])
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [
            verse(1, [references("Mc 12,28")]),
            verse(5, [footnote("22, 5", "quinta")]),
            seventh,
            verse(10, [references("Mc 12,31")]),
          ],
        },
      })
      await vi.advanceTimersByTimeAsync(50)

      setInputs({ selection: { verse: seventh } })
      component.openTab("footnotes")
      await vi.advanceTimersByTimeAsync(50)

      expect(component.activeTab).toBe("footnotes")
      expect(component["scrolledAnchor"]).toBe(7)
    })

    it("renders the newly chosen tab without waiting for another pass", () => {
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [] },
      })

      // No detectChanges() after the click: switching tabs has to paint on
      // its own, since nothing else follows the click to flush a pass.
      fixture.nativeElement
        .querySelectorAll(".tab")[1]
        .dispatchEvent(new MouseEvent("click"))

      const active = fixture.nativeElement.querySelector(".tab.active")
      // Short on the strip, so it fits on one line; whole to a screen reader,
      // and the one contains the other so voice control finds it either way.
      expect(active.textContent.trim()).toBe("Rodapé")
      expect(active.getAttribute("aria-label")).toBe("Notas de rodapé")
      expect(fixture.nativeElement.querySelector(".tab-body").id).toBe(
        "study-tabpanel-footnotes",
      )
    })

    // Only the panel of the tab being read is in the page: a tab naming the
    // others pointed a screen reader at nothing.
    it("names, in aria-controls, only a panel that is in the page", () => {
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [] },
      })
      component.selectTab("footnotes")
      fixture.detectChanges()

      const tabs = Array.from(
        fixture.nativeElement.querySelectorAll(".tab"),
      ) as HTMLElement[]
      const controls = tabs.map((tab) => tab.getAttribute("aria-controls"))

      expect(controls.filter(Boolean)).toEqual(["study-tabpanel-footnotes"])
      expect(tabs[1].getAttribute("aria-controls")).toBe(
        "study-tabpanel-footnotes",
      )
      for (const id of controls.filter(Boolean)) {
        expect(fixture.nativeElement.querySelector(`#${id}`)).not.toBeNull()
      }
    })

    it("leaves the reader on the tab they were reading otherwise", () => {
      component.selectTab("footnotes")
      const target = verse(2, [])
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [target] },
        selection: { verse: target },
      })

      expect(component.activeTab).toBe("footnotes")
    })
  })

  describe("folding away", () => {
    it("keeps only the unfold button when it is folded", () => {
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [] },
      })
      fixture.componentRef.setInput("collapsed", true)
      fixture.detectChanges()

      expect(fixture.nativeElement.querySelector(".tab-strip")).toBeNull()
      const toggle = fixture.nativeElement.querySelector(".collapse-toggle")
      expect(toggle.getAttribute("aria-expanded")).toBe("false")
      expect(toggle.getAttribute("aria-label")).toBe(
        "Mostrar referências e notas",
      )
    })

    it("asks to be folded when the button is pressed", () => {
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [] },
      })
      let asked = 0
      component.toggleCollapsed.subscribe(() => asked++)

      fixture.nativeElement
        .querySelector(".collapse-toggle")
        .dispatchEvent(new MouseEvent("click"))

      expect(asked).toBe(1)
    })
  })

  describe("following the reader without lurching", () => {
    // A 400px-tall panel, entries 60px tall, 16px margin.
    const view = 400
    const height = 60

    it("stays put when the entry is already comfortably in view", () => {
      expect(
        StudyPanelComponent.scrollTargetFor(0, view, 100, height),
      ).toBeNull()
    })

    it("moves the least it can when the entry is just below the fold", () => {
      // Bottom at 420 in a 400 view: lift it by 36 (20 past the edge, plus
      // the margin), not all the way to the top.
      expect(StudyPanelComponent.scrollTargetFor(0, view, 360, height)).toBe(36)
    })

    it("brings an entry above the fold back to the top edge", () => {
      expect(StudyPanelComponent.scrollTargetFor(500, view, 300, height)).toBe(
        284,
      )
    })

    it("top-aligns an entry too tall to fit", () => {
      expect(StudyPanelComponent.scrollTargetFor(0, view, 500, 800)).toBe(484)
    })

    it("never scrolls above the top of the panel", () => {
      expect(StudyPanelComponent.scrollTargetFor(50, view, 4, height)).toBe(0)
    })

    it("counts the margin as out of view, so nothing sits on the edge", () => {
      // Flush with the top edge: technically visible, but hard against it.
      expect(StudyPanelComponent.scrollTargetFor(0, view, 4, height)).toBe(0)
    })
  })

  describe("opened from the keyboard", () => {
    beforeEach(() => document.body.appendChild(fixture.nativeElement))
    afterEach(() => fixture.nativeElement.remove())

    it("puts the caret in the search box, not just the tab on screen", () => {
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [] },
      })

      component.openTab("search", true)

      expect(component.activeTab).toBe("search")
      expect(document.activeElement?.id).toBe("study-search")
    })

    it("only shows a tab that has nowhere to type", () => {
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [] },
      })
      component.openTab("references")

      component.openTab("footnotes", true)

      expect(component.activeTab).toBe("footnotes")
    })
  })

  describe("the follow-along scroll", () => {
    let body: HTMLElement

    beforeEach(() => {
      body = document.createElement("div")
      body.style.cssText = "height:100px;overflow:auto"
      const content = document.createElement("div")
      content.style.height = "4000px"
      body.appendChild(content)
      document.body.appendChild(body)
    })

    afterEach(() => body.remove())

    it("arrives where it was sent", async () => {
      vi.useFakeTimers()
      component["glideTo"](body, 600)
      await vi.advanceTimersByTimeAsync(2000)

      expect(body.scrollTop).toBe(600)
      expect(component["glide"]).toBeUndefined()
    })

    it("lets go the moment the reader scrolls the panel themselves", async () => {
      vi.useFakeTimers()
      component["glideTo"](body, 2000)
      await vi.advanceTimersByTimeAsync(100)
      const taken = body.scrollTop
      expect(taken).toBeGreaterThan(0)
      expect(taken).toBeLessThan(2000)

      body.dispatchEvent(new Event("wheel"))
      await vi.advanceTimersByTimeAsync(2000)

      // It used to write its own position back on every frame until it had
      // finished, whatever the reader did in the meantime.
      expect(body.scrollTop).toBe(taken)
    })

    it("keeps following when the reader presses one of the panel's controls", async () => {
      vi.useFakeTimers()
      // "Abrir ao lado", "Copiar", a colour: pressing one is not scrolling the
      // panel, and it used to freeze it on the passage it was showing.
      const button = document.createElement("button")
      body.appendChild(button)
      component["glideTo"](body, 2000)
      await vi.advanceTimersByTimeAsync(100)

      button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))
      await vi.advanceTimersByTimeAsync(3000)

      expect(component["readerHoldsPanel"]).toBe(false)
      expect(body.scrollTop).toBe(2000)
    })

    it("still lets go on a press on the panel's text", async () => {
      vi.useFakeTimers()
      component["glideTo"](body, 2000)
      await vi.advanceTimersByTimeAsync(100)

      body.firstElementChild?.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true }),
      )

      expect(component["readerHoldsPanel"]).toBe(true)
    })

    it("bends towards a new target without stopping first", async () => {
      vi.useFakeTimers()
      component["glideTo"](body, 2000)
      await vi.advanceTimersByTimeAsync(150)
      const speed = component["glide"]?.velocity ?? 0
      expect(speed).toBeGreaterThan(0)

      // The reading position moved on: same glide, new destination.
      component["glideTo"](body, 2400)

      expect(component["glide"]?.velocity).toBe(speed)
      await vi.advanceTimersByTimeAsync(3000)
      expect(body.scrollTop).toBe(2400)
    })
  })

  describe("a supplement's verse, by the number printed beside it", () => {
    // An addition's verse 1, stored at a position past the chapter's own
    // verses: printed "1", linked as "A1".
    const supplement: Verse = {
      ...verse(37, [plain("Mardoqueu disse")]),
      numberLabel: "1",
      supplement: true,
    }
    const choose = (): void =>
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [supplement] },
        selection: { verse: supplement },
      })

    it("names it so in the caption", () => {
      choose()

      expect(
        fixture.nativeElement.querySelector(".verse-caption").textContent,
      ).toContain("Versículo 1 ·")
      expect(component.selectedVerseLabel).toBe("22,1")
    })
  })

  describe("folded away", () => {
    beforeEach(() => {
      setInputs({
        book: BOOK,
        chapter: {
          bookId: "mat",
          number: 22,
          verses: [verse(37, [plain("texto"), references("Mc 12,28")])],
        },
      })
    })

    const content = (): HTMLElement =>
      fixture.nativeElement.querySelector(".panel-content")

    it("is out of reach and out of sight, but still there", () => {
      setInputs({ collapsed: true })

      expect(content().hidden).toBe(true)
      expect(content().hasAttribute("inert")).toBe(true)
      // Kept mounted, so what had the focus in it can be given it back.
      expect(content().querySelector(".tab-body")).toBeTruthy()
    })

    it("is reachable again once unfolded", () => {
      setInputs({ collapsed: true })

      setInputs({ collapsed: false })

      expect(content().hidden).toBe(false)
      expect(content().hasAttribute("inert")).toBe(false)
    })
  })

  describe("a chosen verse, in words", () => {
    const chapterWith = (extra: Verse[] = []): Chapter => ({
      bookId: "mat",
      number: 22,
      verses: [
        verse(36, [plain("antes"), references("Mc 12,28")]),
        verse(37, []),
        ...extra,
      ],
    })
    const text = (selector: string): string =>
      (fixture.nativeElement.querySelector(selector)?.textContent ?? "")
        .replace(/\s+/g, " ")
        .trim()

    beforeEach(() => {
      bibleRef.extract.mockReturnValue([reference("mrk", 12, 28)])
    })

    it("tells a reader with nothing chosen how to begin", () => {
      pointersAre("coarse")
      fixture = TestBed.createComponent(StudyPanelComponent)
      component = fixture.componentInstance
      setInputs({ book: BOOK, chapter: chapterWith() })

      expect(text(".how-to")).toBe(
        "Toque num versículo para ver o que a edição diz dele.",
      )
      expect(fixture.nativeElement.querySelector(".verse-caption")).toBeNull()
    })

    // A mouse, and no finger to tap with.
    it("says «Clique» to a mouse and no touch", () => {
      pointersAre("fine")
      fixture = TestBed.createComponent(StudyPanelComponent)
      component = fixture.componentInstance
      setInputs({ book: BOOK, chapter: chapterWith() })

      expect(text(".how-to")).toBe(
        "Clique num versículo para ver o que a edição diz dele.",
      )
    })

    it("says which verse is chosen and how many references it has", () => {
      const chosen = chapterWith().verses?.[1] as Verse
      setInputs({
        book: BOOK,
        chapter: chapterWith(),
        selection: { verse: chosen },
      })

      expect(text(".verse-caption")).toBe("Versículo 37 · 1 referência")
    })

    // João 3 has no references under its headings, and footnotes that cite
    // several passages: «0 referências» read as if they cited none.
    it("sends to the footnotes of a chapter whose headings cite nothing", () => {
      const chosen = verse(16, [
        plain("Tanto amou"),
        footnote("3,16", "Rm 8,32"),
      ])
      const chapter = { bookId: "mat", number: 22, verses: [chosen] }
      setInputs({ book: BOOK, chapter, selection: { verse: chosen } })

      expect(text(".verse-caption")).toBe(
        "Versículo 16 · sem referências cruzadas",
      )
      expect(text(".panel-empty:not(.small)")).toContain("veja «Rodapé»")

      const bare = verse(16, [plain("Tanto amou")])
      setInputs({ book: BOOK, chapter: { ...chapter, verses: [bare] } })
      expect(text(".panel-empty:not(.small)")).not.toContain("Rodapé")
    })

    it("puts the verse chosen ahead of the references in the page", () => {
      const chosen = chapterWith().verses?.[1] as Verse
      setInputs({
        book: BOOK,
        chapter: chapterWith(),
        selection: { verse: chosen },
      })

      const body = fixture.nativeElement.querySelector(
        "#study-tabpanel-references",
      ) as HTMLElement
      const actions = body.querySelector(".verse-caption") as Element
      const list = body.querySelector(".reference-group") as Element
      expect(
        actions.compareDocumentPosition(list) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    })

    it("says which group of references is the current one, to more than the eye", () => {
      const chosen = chapterWith().verses?.[0] as Verse
      setInputs({
        book: BOOK,
        chapter: chapterWith(),
        selection: { verse: chosen },
      })

      const group = fixture.nativeElement.querySelector(".reference-group")
      expect(group.getAttribute("aria-current")).toBe("true")
    })
  })

  describe("searching for a reference", () => {
    let router: Router

    beforeEach(() => {
      router = TestBed.inject(Router)
      vi.spyOn(router, "navigate").mockResolvedValue(true)
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [] },
      })
    })

    it("goes to the passage instead of searching for its digits", () => {
      bibleRef.destinationOf.mockReturnValue({
        book: MARK,
        chapter: 12,
        verseStart: 31,
      })
      api.getChapter.mockReturnValue(
        of({ bookId: "mrk", number: 12, verses: [verse(31, [])] }),
      )

      component.onSearchSubmit("Mc 12,31")

      expect(api.search).not.toHaveBeenCalled()
      expect(router.navigate).toHaveBeenCalledExactlyOnceWith(
        ["/", "mc", "12"],
        {
          queryParams: { verseStart: 31 },
        },
      )
    })

    it("says aloud what a search found", () => {
      const announce = vi
        .spyOn(TestBed.inject(LiveAnnouncer), "announce")
        .mockResolvedValue(undefined)
      api.search.mockReturnValue(
        of({ verses: [], total: 0, currentPage: 1, totalPages: 0 }),
      )

      component.onSearchSubmit("amarás")

      // On screen "A procurar…" is simply replaced, which says nothing to a
      // reader who cannot see it.
      expect(announce).toHaveBeenCalledExactlyOnceWith(
        "Nada encontrado para amarás.",
      )
    })

    it("says aloud where a reference opened, since nothing else changes", () => {
      const announce = vi
        .spyOn(TestBed.inject(LiveAnnouncer), "announce")
        .mockResolvedValue(undefined)
      bibleRef.destinationOf.mockReturnValue({
        book: MARK,
        chapter: 12,
        verseStart: 31,
      })
      api.getChapter.mockReturnValue(
        of({ bookId: "mrk", number: 12, verses: [verse(31, [])] }),
      )

      component.onSearchSubmit("Mc 12,31")

      expect(announce).toHaveBeenCalledWith(`${MARK.shortName} 12,31 aberto.`)
    })

    it("offers both psalms a leaflet's number may mean, rather than guessing", () => {
      const psalms = { ...BOOK, id: "psa", abrv: "Sl", shortName: "Salmos" }
      bibleRef.destinationOf.mockReturnValue({ book: psalms, chapter: 94 })
      const announce = vi
        .spyOn(TestBed.inject(LiveAnnouncer), "announce")
        .mockResolvedValue(undefined)
      component.openTab("search")

      component.onSearchSubmit("Sl 94")
      fixture.detectChanges()

      expect(router.navigate).not.toHaveBeenCalled()
      const links = Array.from<Element>(
        fixture.nativeElement.querySelectorAll(
          "#study-tabpanel-search .reference-label",
        ),
      ).map((link) => ({
        text: link.textContent?.trim(),
        href: link.getAttribute("href"),
      }))
      expect(links).toEqual([
        { text: "Salmo 94 (93)", href: "/sl/94" },
        { text: "Salmo 95 (94)", href: "/sl/95" },
      ])
      expect(announce).toHaveBeenCalledWith(
        "Qual salmo procura? Salmo 94 (93), nesta Bíblia; Salmo 95 (94), como na Missa.",
      )
    })

    it("says so when the reference names a verse that is not there", () => {
      bibleRef.destinationOf.mockReturnValue({ book: MARK, chapter: 40 })
      api.getVerse.mockReturnValue(throwError(() => ({ status: 404 })))

      component.onSearchSubmit("Mc 40")

      expect(router.navigate).not.toHaveBeenCalled()
      expect(component.searchState).toBe("missing")
    })

    it("still searches the text for anything else", () => {
      api.search.mockReturnValue(
        of({ verses: [], total: 0, currentPage: 1, totalPages: 0 }),
      )

      component.onSearchSubmit("amarás")

      expect(api.search).toHaveBeenCalled()
      expect(router.navigate).not.toHaveBeenCalled()
    })
  })

  describe("searching with no connection", () => {
    beforeEach(() => {
      vi.spyOn(
        TestBed.inject(NetworkService),
        "isOffline",
        "get",
      ).mockReturnValue(true)
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [] },
      })
    })

    it("looks in the Bible kept on the device rather than refusing", async () => {
      vi.spyOn(
        TestBed.inject(OfflineSearchService),
        "search",
      ).mockResolvedValue([verse(37, [plain("Amarás o Senhor")])])

      component.onSearchSubmit("amarás")

      await vi.waitFor(() => expect(component.searchState).toBe("done"))
      expect(api.search).not.toHaveBeenCalled()
      expect(component.searchResults).toHaveLength(1)
    })

    it("says so when no Bible is kept on the device", async () => {
      vi.spyOn(
        TestBed.inject(OfflineSearchService),
        "search",
      ).mockResolvedValue(null)

      component.onSearchSubmit("amarás")

      await vi.waitFor(() =>
        expect(component.searchState).toBe("nothingStored"),
      )
      expect(component.searchResults).toEqual([])
    })
  })

  describe("what cites this verse", () => {
    it("offers to look rather than indexing the corpus unasked", () => {
      const reverse = TestBed.inject(ReverseReferencesService)
      const build = vi.spyOn(reverse, "ensureIndex").mockResolvedValue()
      const target = verse(37, [plain("Amarás ao Senhor")])

      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [target] },
        selection: { verse: target },
      })

      expect(build).not.toHaveBeenCalled()
      expect(component.incomingState).toBe("idle")
    })

    it("builds the index only when the reader asks", async () => {
      const reverse = TestBed.inject(ReverseReferencesService)
      const build = vi.spyOn(reverse, "ensureIndex").mockResolvedValue()
      const target = verse(37, [plain("Amarás ao Senhor")])
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [target] },
        selection: { verse: target },
      })

      await component.showIncoming()

      expect(build).toHaveBeenCalled()
    })
  })

  describe("what cites this verse, without the offline text", () => {
    const target = verse(37, [plain("Amarás ao Senhor")])
    let reverse: ReverseReferencesService
    let offlineData: OfflineDataService

    const choose = (): void =>
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [target] },
        selection: { verse: target },
      })
    const action = (): HTMLButtonElement | null =>
      fixture.nativeElement.querySelector(".incoming .verse-action")
    const incomingText = (): string =>
      (fixture.nativeElement.querySelector(".incoming")?.textContent ?? "")
        .replace(/\s+/g, " ")
        .trim()

    beforeEach(() => {
      reverse = TestBed.inject(ReverseReferencesService)
      offlineData = TestBed.inject(OfflineDataService)
      vi.spyOn(reverse, "state", "get").mockReturnValue("unavailable")
      vi.spyOn(window, "matchMedia").mockReturnValue({
        matches: false,
      } as MediaQueryList)
    })

    it("says what it needs and how much it is, and offers to fetch it", () => {
      choose()

      expect(incomingText()).toContain(
        "Precisa da Bíblia guardada neste dispositivo (cerca de 5 MB).",
      )
      expect(action()?.textContent).toContain("Descarregar o texto")
    })

    it("fetches the Bible when asked, and then looks", async () => {
      const preload = vi
        .spyOn(offlineData, "preloadAllBooksAndChapters")
        .mockResolvedValue()
      vi.spyOn(offlineData, "isBibleStored").mockResolvedValue(true)
      const build = vi.spyOn(reverse, "ensureIndex").mockResolvedValue()
      choose()

      action()?.click()
      await fixture.whenStable()

      expect(preload).toHaveBeenCalledExactlyOnceWith("study")
      expect(build).toHaveBeenCalled()
    })

    it("does not go on to look when the fetch did not store anything", async () => {
      vi.spyOn(offlineData, "preloadAllBooksAndChapters").mockResolvedValue()
      vi.spyOn(offlineData, "isBibleStored").mockResolvedValue(false)
      const build = vi.spyOn(reverse, "ensureIndex").mockResolvedValue()
      choose()

      await component.downloadText()

      expect(build).not.toHaveBeenCalled()
      expect(component.downloading).toBe(false)
    })

    it("fetches nothing without a connection, and says to try again", () => {
      vi.spyOn(
        TestBed.inject(NetworkService),
        "isOffline",
        "get",
      ).mockReturnValue(true)
      TestBed.inject(NetworkService).isOffline$.subscribe()
      component.offline = true
      choose()
      fixture.detectChanges()

      expect(action()).toBeNull()
      expect(incomingText()).toContain("Sem ligação")
    })

    it("in the installed app only asks again, since the app fetches it by itself", async () => {
      vi.spyOn(window, "matchMedia").mockReturnValue({
        matches: true,
      } as MediaQueryList)
      const build = vi.spyOn(reverse, "ensureIndex").mockResolvedValue()
      choose()

      expect(action()?.textContent).toContain("Procurar de novo")

      action()?.click()
      await fixture.whenStable()
      expect(build).toHaveBeenCalled()
    })
  })

  describe("more of a search, and reading a hit beside the chapter", () => {
    const hits = (from: number, count: number): Verse[] =>
      Array.from({ length: count }, (_, i) => ({
        bookId: "mat",
        chapterNumber: 22,
        number: from + i,
        verseLabel: String(from + i),
        text: [{ type: "text", text: `Amarás ${from + i}` }],
      })) as Verse[]
    const found = (verses: Verse[], total: number) =>
      of({ verses, total, currentPage: 1, totalPages: 2 })

    beforeEach(() => {
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [] },
      })
      component.openTab("search")
    })

    it("says who answered, so two lists are not mistaken for each other", () => {
      api.search.mockReturnValue(found(hits(1, 2), 2))

      component.onSearchSubmit("amarás")
      fixture.detectChanges()

      expect(
        fixture.nativeElement.querySelector(
          "#study-tabpanel-search .caption-line",
        ).textContent,
      ).toBe("Procura também pelo sentido, não só pelas palavras.")
    })

    // Not developer language, and not shouted: «PRIMEIROS 30 DE 100 RESULTADOS.
    // PESQUISA NO SERVIDOR, POR SENTIDO.»
    it("says in plain words how much of the answer is listed", () => {
      api.search.mockReturnValue(found(hits(1, 30), 100))

      component.onSearchSubmit("amarás")
      fixture.detectChanges()

      const caption = fixture.nativeElement.querySelector(
        "#study-tabpanel-search .notes-caption",
      ) as HTMLElement
      expect(caption.firstChild?.textContent).toBe(
        "Os 30 versículos que melhor correspondem, de 100.",
      )
      expect(getComputedStyle(caption).textTransform).toBe("none")
      expect(caption.textContent).not.toMatch(/servidor/i)
    })

    it("offers more when there is more, and adds the next page below", () => {
      api.search.mockReturnValueOnce(found(hits(1, 30), 45))
      component.onSearchSubmit("amarás")
      fixture.detectChanges()
      const more = fixture.nativeElement.querySelector(
        "#study-tabpanel-search .verse-action",
      ) as HTMLButtonElement
      expect(more.textContent).toContain("Mais resultados")

      api.search.mockReturnValueOnce(found(hits(31, 15), 45))
      more.click()
      fixture.detectChanges()

      expect(api.search).toHaveBeenLastCalledWith("amarás", 2, 30)
      expect(component.searchResults).toHaveLength(45)
      // Nothing left to ask for.
      expect(
        fixture.nativeElement.querySelector(
          "#study-tabpanel-search .verse-action",
        ),
      ).toBeNull()
    })

    it("stops saying it is loading when a new search cancels the page on its way", () => {
      api.search.mockReturnValueOnce(found(hits(1, 30), 45))
      component.onSearchSubmit("amarás")
      api.search.mockReturnValueOnce(new Subject())
      component.loadMoreResults()
      expect(component.searchLoadingMore).toBe(true)

      // A new search leaves that page unanswered, and its handlers cancelled.
      api.search.mockReturnValueOnce(found(hits(1, 30), 45))
      component.onSearchSubmit("outra")
      fixture.detectChanges()

      expect(component.searchLoadingMore).toBe(false)
      const more = fixture.nativeElement.querySelector(
        "#study-tabpanel-search .verse-action",
      ) as HTMLButtonElement
      expect(more.disabled).toBe(false)
      expect(more.textContent).toContain("Mais resultados")
    })

    // The two engines rank differently, so a list is one engine's from end to
    // end: pages from both would skip verses and repeat others at the seam.
    describe("when the connection changes between pages", () => {
      const offline = (value: boolean) =>
        vi
          .spyOn(TestBed.inject(NetworkService), "isOffline", "get")
          .mockReturnValue(value)

      it("keeps asking the server for the next page of a server list", () => {
        const stored = vi.spyOn(TestBed.inject(OfflineSearchService), "search")
        api.search.mockReturnValueOnce(found(hits(1, 30), 45))
        component.onSearchSubmit("amarás")

        offline(true)
        api.search.mockReturnValueOnce(found(hits(31, 15), 45))
        component.loadMoreResults()

        expect(api.search).toHaveBeenLastCalledWith("amarás", 2, 30)
        expect(stored).not.toHaveBeenCalled()
        expect(component.searchEngine).toBe("server")
        expect(component.searchResults).toHaveLength(45)
      })

      it("keeps reading the stored Bible for the next page of a stored list", async () => {
        offline(true)
        const stored = vi
          .spyOn(TestBed.inject(OfflineSearchService), "search")
          .mockResolvedValue(hits(1, 45))
        component.onSearchSubmit("amarás")
        await vi.waitFor(() => expect(component.searchState).toBe("done"))
        expect(component.searchEngine).toBe("stored")
        // In the Bible's order, not the best first.
        expect(component.searchSummary).toBe(
          "Os primeiros 30 de 45 versículos com estas palavras.",
        )

        offline(false)
        component.loadMoreResults()
        await vi.waitFor(() => expect(component.searchResults).toHaveLength(45))

        expect(stored).toHaveBeenCalledTimes(2)
        expect(api.search).not.toHaveBeenCalled()
        expect(component.searchEngine).toBe("stored")
      })
    })

    it("does not list a verse twice when a page overlaps the last", () => {
      api.search.mockReturnValueOnce(found(hits(1, 30), 40))
      component.onSearchSubmit("amarás")
      api.search.mockReturnValueOnce(found(hits(26, 15), 40))

      component.loadMoreResults()

      expect(component.searchResults).toHaveLength(40)
    })

    it("keeps what is listed, and says so, when the next page cannot be had", () => {
      const announce = vi
        .spyOn(TestBed.inject(LiveAnnouncer), "announce")
        .mockResolvedValue(undefined)
      api.search.mockReturnValueOnce(found(hits(1, 30), 45))
      component.onSearchSubmit("amarás")
      api.search.mockReturnValueOnce(throwError(() => new Error("503")))

      component.loadMoreResults()

      expect(component.searchResults).toHaveLength(30)
      expect(component.searchLoadingMore).toBe(false)
      expect(announce).toHaveBeenCalledWith(
        "Não foi possível carregar mais resultados.",
      )
    })

    it("opens a hit beside the chapter, as a cross reference can be", () => {
      api.search.mockReturnValue(found(hits(37, 1), 1))
      component.onSearchSubmit("amarás")
      const opened: ParallelRequest[] = []
      component.openBeside.subscribe((request) => opened.push(request))

      component.openHitBeside(component.searchResults[0])

      expect(opened).toEqual([
        expect.objectContaining({
          bookId: "mat",
          chapterNumber: 22,
          verseStart: 37,
          label: "Mateus 22,37",
        }),
      ])
    })
  })

  describe("what cites this verse, with the text stored", () => {
    const target = verse(37, [plain("Amarás ao Senhor")])
    let reverse: ReverseReferencesService

    const citation = (
      overrides: Partial<IncomingReference> = {},
    ): IncomingReference => ({
      key: "a",
      label: "Marcos 12,31",
      bookId: "mrk",
      chapterNumber: 12,
      verse: 31,
      link: ["/", "mc", "12"],
      queryParams: { verseStart: 31 },
      fromVerse: 37,
      toVerse: 37,
      source: "referência",
      excerpt: "Amarás o teu próximo como a ti mesmo",
      ...overrides,
    })

    beforeEach(() => {
      reverse = TestBed.inject(ReverseReferencesService)
      vi.spyOn(reverse, "state", "get").mockReturnValue("ready")
      vi.spyOn(reverse, "incomingFor").mockReturnValue([
        citation(),
        citation({
          key: "b",
          label: "Lucas 10,27",
          source: "nota",
          excerpt: "",
        }),
      ])
      vi.spyOn(window, "matchMedia").mockReturnValue({
        matches: false,
      } as MediaQueryList)
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [target] },
        selection: { verse: target },
      })
    })

    it("looks a verse up by its printed number, and an addition's not at all", () => {
      const incomingFor = vi.mocked(reverse.incomingFor)
      const own = { ...target, number: 18, numberLabel: "1" }
      setInputs({ selection: { verse: own } })
      expect(incomingFor.mock.lastCall?.[2]).toBe(1)

      incomingFor.mockClear()
      setInputs({ selection: { verse: { ...target, supplement: true } } })
      expect(incomingFor).not.toHaveBeenCalled()
    })

    it("spaces the citing verse as the reader chose", () => {
      const spacing = widestSpacing(
        fixture.nativeElement.querySelector(".incoming .reference-excerpt"),
      )
      expect(spacing.leading).toBeCloseTo(1.4 * 1.3, 2)
      expect(spacing.tracking).toBeCloseTo(0.08, 2)
    })

    it("says where each citation is printed, and quotes the citing verse", () => {
      const part = (row: Element, selector: string): string | undefined =>
        row.querySelector(selector)?.textContent?.trim()
      const rows = Array.from<Element>(
        fixture.nativeElement.querySelectorAll(".incoming .reference"),
      ).map((row) => ({
        label: part(row, ".reference-label"),
        source: part(row, ".reference-source"),
        excerpt: part(row, ".reference-excerpt"),
      }))

      expect(rows).toEqual([
        {
          label: "Marcos 12,31",
          source: "referência cruzada",
          excerpt: "Amarás o teu próximo como a ti mesmo",
        },
        { label: "Lucas 10,27", source: "nota de rodapé", excerpt: undefined },
      ])
    })

    it("opens a citing passage beside the chapter", () => {
      const opened: ParallelRequest[] = []
      component.openBeside.subscribe((request) => opened.push(request))

      // The printed verse, which the pane resolves against the chapter.
      component.openCitationBeside(
        citation({ verse: 33, queryParams: { verseStart: "A16" } }),
      )

      expect(opened).toEqual([
        expect.objectContaining({
          bookId: "mrk",
          chapterNumber: 12,
          verseStart: "A16",
          queryParams: { verseStart: "A16" },
          label: "Marcos 12,31",
        }),
      ])
    })

    it("lets the reader take the text away again, and forgets what it was built from", async () => {
      const offlineData = TestBed.inject(OfflineDataService)
      const remove = vi
        .spyOn(offlineData, "removeStoredBible")
        .mockResolvedValue()
      const reset = vi.spyOn(reverse, "reset")
      const button = Array.from(
        fixture.nativeElement.querySelectorAll(".incoming .verse-action"),
      ).find((b) =>
        (b as HTMLElement).textContent?.includes("Remover"),
      ) as HTMLButtonElement

      button.click()
      await fixture.whenStable()

      expect(remove).toHaveBeenCalled()
      expect(reset).toHaveBeenCalled()
      expect(component.incoming).toEqual([])
    })

    it("does not offer to remove what the installed app keeps on purpose", async () => {
      vi.spyOn(window, "matchMedia").mockReturnValue({
        matches: true,
      } as MediaQueryList)
      vi.spyOn(reverse, "ensureIndex").mockResolvedValue()
      await component.showIncoming()
      fixture.detectChanges()

      const labels = Array.from(
        fixture.nativeElement.querySelectorAll(".incoming .verse-action"),
      ).map((b) => (b as HTMLElement).textContent)
      expect(labels.join(" ")).not.toContain("Remover")
    })
  })

  // Said to assistive technology, which cannot see the strip's hints.
  describe("the notes tab", () => {
    const tabNames = () =>
      Array.from(fixture.nativeElement.querySelectorAll(".tab")).map((tab) =>
        (tab as HTMLElement).textContent?.trim(),
      )

    beforeEach(() => {
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [] },
      })
    })

    // Between the footnotes and the search, as the keys 3 and 4 say.
    it("sits between the footnotes and the search", () => {
      expect(tabNames()).toEqual([
        "Referências",
        "Rodapé",
        "Notas",
        "Pesquisar",
      ])
    })

    // At a large text four tabs are wider than a narrow panel: the last was
    // reached by scrolling the strip sideways. They wrap.
    it("keeps every tab inside a narrow panel, wrapping rather than scrolling", () => {
      document.body.append(fixture.nativeElement)
      fixture.nativeElement.style.cssText =
        "display:block;width:260px;font-size:24px"
      fixture.detectChanges()

      const strip = fixture.nativeElement.querySelector(".tab-strip")
      const edge = strip.getBoundingClientRect()
      for (const tab of fixture.nativeElement.querySelectorAll(".tab")) {
        expect(tab.getBoundingClientRect().right).toBeLessThanOrEqual(
          edge.right + 0.5,
        )
      }
      fixture.nativeElement.remove()
    })

    // 1440px with a passage beside: the panel is its narrowest, and «Pesquisar»
    // dropped alone onto a second row.
    it("keeps the four tabs on one row in the narrowest panel", () => {
      document.body.append(fixture.nativeElement)
      // The layout's tokens, which ship with its own chunk.
      fixture.nativeElement.style.cssText =
        "display:block;width:320px;--study-type-label:12px;--study-type-ui:14px"
      fixture.detectChanges()

      const tabs: HTMLElement[] = Array.from(
        fixture.nativeElement.querySelectorAll(".tab"),
      )
      expect(tabs).toHaveLength(4)
      expect(new Set(tabs.map((tab) => tab.offsetTop)).size).toBe(1)
      for (const tab of tabs) {
        expect(tab.getBoundingClientRect().height).toBeGreaterThanOrEqual(24)
      }
      fixture.nativeElement.remove()
    })

    it("shows the reader's notes for the chapter when chosen", () => {
      component.selectTab("notes")
      fixture.detectChanges()

      expect(fixture.nativeElement.querySelector("study-notes")).not.toBeNull()
      expect(
        fixture.nativeElement.querySelector("#study-tabpanel-notes"),
      ).not.toBeNull()
      expect(
        fixture.nativeElement.querySelector(".chapter-notes"),
      ).not.toBeNull()
    })

    it("is left, with its text saved, when another tab is chosen", () => {
      component.selectTab("notes")
      fixture.detectChanges()
      component.selectTab("search")
      fixture.detectChanges()

      expect(fixture.nativeElement.querySelector("study-notes")).toBeNull()
    })
  })

  describe("the keys it names", () => {
    const keys = () =>
      Array.from(fixture.nativeElement.querySelectorAll(".tab")).map((tab) =>
        (tab as HTMLElement).getAttribute("aria-keyshortcuts"),
      )

    beforeEach(() => {
      setInputs({
        book: BOOK,
        chapter: { bookId: "mat", number: 22, verses: [] },
      })
    })

    it("names the key of each tab and of the fold button", () => {
      expect(keys()).toEqual(["1", "2", "3", "4"])
      expect(
        fixture.nativeElement
          .querySelector(".collapse-toggle")
          .getAttribute("aria-keyshortcuts"),
      ).toBe("p")
    })

    it("names none once the reader has turned the keys off", () => {
      TestBed.inject(StudyModeService).setShortcutsEnabled(false)
      fixture.detectChanges()

      expect(keys()).toEqual([null, null, null, null])
      expect(
        fixture.nativeElement
          .querySelector(".collapse-toggle")
          .hasAttribute("aria-keyshortcuts"),
      ).toBe(false)
    })
  })
})
