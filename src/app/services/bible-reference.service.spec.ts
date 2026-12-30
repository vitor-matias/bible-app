import { TestBed } from "@angular/core/testing"
import { type BehaviorSubject, NEVER } from "rxjs"
import { foldText } from "../utils/text-search"
import { BibleApiService } from "./bible-api.service"
import {
  BibleReferenceService,
  type VerseReference,
} from "./bible-reference.service"
import { BookService } from "./book.service"

describe("BibleReferenceService", () => {
  let service: BibleReferenceService

  beforeEach(() => {
    const mockBookService = {
      books$: { subscribe: (fn: () => void) => fn() }, // Immediate subscription
      getBooks: () => [
        { abrv: "Gn", shortName: "Genesis", name: "Genesis", id: "gen" },
        { abrv: "Ex", shortName: "Exodus", name: "Exodus", id: "exo" },
        { abrv: "Mt", shortName: "Mateus", name: "Mateus", id: "mat" },
        { abrv: "At", shortName: "Atos", name: "Atos", id: "act" },
        { abrv: "Nm", shortName: "Números", name: "Números", id: "num" },
        { abrv: "Os", shortName: "Oseias", name: "Oseias", id: "hos" },
        { abrv: "Jo", shortName: "John", name: "John", id: "joh" },
        { abrv: "1Jo", shortName: "1 John", name: "1 John", id: "1jo" },
        {
          abrv: "Ct",
          shortName: "Song of Songs",
          name: "Song of Songs",
          id: "sng",
        },
        { abrv: "Ap", shortName: "Apoc", name: "Apocalipse", id: "rev" },
        { abrv: "Jb", shortName: "Job", name: "Job", id: "job" },
        {
          abrv: "Jd",
          shortName: "Judas",
          name: "Judas",
          id: "jud",
          chapterCount: 1,
        },
        {
          abrv: "Flm",
          shortName: "Filémon",
          name: "Filémon",
          id: "phm",
          chapterCount: 1,
        },
      ],
      findTypedBook(this: { getBooks: () => Book[] }, name: string) {
        const wanted = name.toLocaleLowerCase()
        return this.getBooks().find((book) =>
          [book.id, book.abrv, book.shortName, book.name].some(
            (known) => known.toLocaleLowerCase() === wanted,
          ),
        )
      },
      findBook(
        this: { findTypedBook: (name: string) => Book | undefined },
        name: string,
      ) {
        return this.findTypedBook(name) ?? ({ id: "about" } as Book)
      },
    }

    TestBed.configureTestingModule({
      providers: [{ provide: BookService, useValue: mockBookService }],
    })
    service = TestBed.inject(BibleReferenceService)
  })

  it.each([
    ["Is 52, 13 – 53, 12", "Is 52,13-53,12"],
    ["Is 52,13 – 53, 12", "Is 52,13-53,12"],
    ["2 Cor 5, 20 – 6, 2", "2 Cor 5,20-6,2"],
    ["Gn 1, 1 – 2, 2", "Gn 1,1-2,2"],
    ["Mt 4, 25-5, 12", "Mt 4,25-5,12"],
    ["1 Jo 3, 18 – 4, 6", "1 Jo 3,18-4,6"],
    ["Jo 13, 1 – 17, 26", "Jo 13,1-17,26"],
    // Lists of verses stay as they are.
    ["Mt 5,3-10, 12", "Mt 5,3-10, 12"],
    ["Mt 5, 3-10, 12", "Mt 5, 3-10, 12"],
    ["Mt 5, 13-16 e vv. 43-48", "Mt 5, 13-16.43-48"],
    ["Mt 5,13-16; vv. 43-48", "Mt 5,13-16.43-48"],
    ["Mt 5,13-16 e v. 48", "Mt 5,13-16.48"],
    ["Jb 8 e 19", "Jb 8; 19"],
  ])("tidies «%s» as typed", (typed, tidied) => {
    expect(service.tidyTyped(typed)).toBe(tidied)
  })

  // "0,75" in Êxodo 25,10's note opened the book's introduction.
  it.each([
    "A Arca tinha 1,25m de comprimento por 0,75 m de largura e de altura.",
    "são uns 6,5kg e 4,5 litros",
    "um quilo (=327,4 gramas); de água (= 1,012 litro)",
    "pesa 48,272 kg e 16,37 g",
  ])("reads no citation in the measurements of «%s»", (note) => {
    expect(service.extract(note, "exo", 25)).toEqual([])
  })

  it("still reads a citation before a word that begins like a unit", () => {
    expect(
      service.extract("como 4,17 lê, e 14,1 grego", "exo", 25).length,
    ).toBe(2)
  })

  describe("whole-chapter ranges", () => {
    const RUNS = { chapterRuns: true }

    // The reader's links and the search page read "Jb 38-39" as they always
    // did: the chapter, and the dash and number as plain text after it.
    it("leaves a run of chapters as it was unless asked", () => {
      const [ref] = service.extract("Jb 38-39", "gen", 1)

      expect(ref.match).toBe("Jb 38")
      expect(ref.endChapter).toBeUndefined()
    })

    it("reads a run of chapters with no verse named", () => {
      const [ref] = service.extract("Jb 38 -39", "gen", 1, RUNS)

      expect(ref.chapter).toBe(38)
      expect(ref.endChapter).toBe(39)
      expect(ref.verses).toBeUndefined()
      expect(ref.match).toBe("Jb 38 -39")
    })

    it("reads one without the spaces around the dash", () => {
      const [ref] = service.extract("Jb 38-39", "gen", 1, RUNS)

      expect(ref.chapter).toBe(38)
      expect(ref.endChapter).toBe(39)
    })

    it("does not take the number of the next book for a last chapter", () => {
      const refs = service.extract("Gn 50 \u2013 1 Jo 2", "gen", 1, RUNS)

      expect(refs.map((ref) => ref.match)).toEqual(["Gn 50", "1 Jo 2"])
      expect(refs[0].endChapter).toBeUndefined()
    })

    // The spaceless form is read on purpose ("1Cor13,4"), so the next book's
    // number must be kept from the range there too, or its book loses it.
    it("does not take the number of a next book written without a space", () => {
      for (const text of ["Gn 50 \u2013 1Jo2,4", "Gn 50 \u2013 1 Jo2,4"]) {
        const refs = service.extract(text, "gen", 1, RUNS)

        expect(refs.map((ref) => ref.match)).toEqual([
          "Gn 50",
          text.slice(text.indexOf("1")),
        ])
        expect(refs[0].endChapter).toBeUndefined()
      }
    })

    // A book of one chapter has verses where others have chapters.
    it("keeps the verses of a book of one chapter, runs or not", () => {
      const [ref] = service.extract("Jd 6-7", "gen", 1, RUNS)

      expect(ref.endChapter).toBeUndefined()
      expect(ref.chapter).toBe(1)
      expect(ref.verses).toEqual([{ type: "range", start: 6, end: 7 }])
    })

    // The second number is a chapter only when no verse follows it.
    it("does not read the start of a verse range as a chapter", () => {
      for (const text of ["Gn 1-2:3", "Gn 1-2,3"]) {
        const [ref] = service.extract(text, "gen", 1, RUNS)

        expect(ref.endChapter, text).toBeUndefined()
        expect(ref.match, text).toBe("Gn 1")
      }
    })

    it("leaves a verse range alone", () => {
      const [ref] = service.extract("Gn 46,1-27", "gen", 1, RUNS)

      expect(ref.endChapter).toBeUndefined()
      expect(ref.verses).toEqual([{ type: "range", start: 1, end: 27 }])
    })

    it("leaves a cross-chapter verse range alone", () => {
      const [ref] = service.extract("Jb 38,1-39,30", "gen", 1, RUNS)

      expect(ref.endChapter).toBeUndefined()
      expect(ref.crossChapter).toEqual({
        type: "crossChapterRange",
        startChapter: 38,
        startVerse: 1,
        startPart: undefined,
        endChapter: 39,
        endVerse: 30,
        endPart: undefined,
      })
    })

    it("reads a chapter range beside its neighbours in a references block", () => {
      // Genesis 1's own references block, in the shape the edition prints it.
      const refs = service.extract(
        "2,4b-25 ; Jb 38 -39; Jo 1,1-3",
        "gen",
        1,
        RUNS,
      )

      const job = refs.find((ref) => /Jb/.test(ref.match))
      expect(job?.chapter).toBe(38)
      expect(job?.endChapter).toBe(39)
      // The neighbours parse as they did before.
      expect(refs.some((ref) => ref.chapter === 2)).toBe(true)
      const john = refs.find((ref) => /Jo /.test(ref.match))
      expect(john?.verses).toEqual([{ type: "range", start: 1, end: 3 }])
    })
  })

  it("should be created", () => {
    expect(service).toBeTruthy()
  })

  it('extracts a simple reference "John 3,16"', () => {
    const input = "Famous verse: John 3,16."
    const out = service.extract(input)
    expect(out.length).toBe(1)
    const r = out[0]
    expect(r.book).toBe("John")
    expect(r.chapter).toBe(3)
    expect(r.verses).toEqual([{ type: "single", verse: 16 } as VerseReference])
    expect(r.match).toBe("John 3,16")
  })

  it('handles book number prefixes "1 John 4,7\u20138, 12"', () => {
    const input = "Read 1 John 4,7\u20138, 12 together."
    const out = service.extract(input)
    expect(out.length).toBe(1)
    const r = out[0]
    expect(r.book).toBe("1 John")
    expect(r.chapter).toBe(4)
    expect(r.verses).toEqual([
      { type: "range", start: 7, end: 8 },
      { type: "single", verse: 12 },
    ] as VerseReference[])
  })

  // Only the verse numbers were compared, so a same-verse range kept its
  // suffixes in the order the user typed them.
  it('orders suffixes within one verse "Jo 3,20b-20a"', () => {
    const out = service.extract("Jo 3,20b-20a")
    expect(out.length).toBe(1)
    expect(out[0].verses).toEqual([
      { type: "range", start: 20, end: 20, startPart: "a", endPart: "b" },
    ] as VerseReference[])
  })

  it('supports hyphen range and comma list "Genesis 1,1-3;2,4"', () => {
    const input = "Genesis 1,1-3; 2,4"
    const out = service.extract(input)
    expect(out.length).toBe(2)
    const r = out[0]
    expect(r.book).toBe("Genesis")
    expect(r.chapter).toBe(1)
    expect(r.verses).toEqual([
      { type: "range", start: 1, end: 3 },
    ] as VerseReference[])
    const r2 = out[1]
    expect(r2.book).toBe("Genesis")
    expect(r2.chapter).toBe(2)
    expect(r2.verses).toEqual([
      { type: "single", verse: 4 },
    ] as VerseReference[])
  })

  it('accepts European comma separator "Mt 5,3-12"', () => {
    const input = "Sermão da Montanha: Mt 5,3-12."
    const out = service.extract(input)
    expect(out.length).toBe(1)
    const r = out[0]
    expect(r.book).toBe("Mt")
    expect(r.chapter).toBe(5)
    expect(r.verses).toEqual([{ type: "range", start: 3, end: 12 }])
  })

  it('matches multi-word books "Song of Songs 2,1"', () => {
    const input = "Loved Song of Songs 2,1 today."
    const out = service.extract(input)
    expect(out.length).toBe(1)
    const r = out[0]
    expect(r.book).toBe("Song of Songs")
    expect(r.chapter).toBe(2)
    expect(r.verses).toEqual([{ type: "single", verse: 1 }])
  })

  it("ignores text without chapter/verse separator", () => {
    const input = "Salmo 23 é lindo." // no : , or . separator to verses
    const out = service.extract(input)
    expect(out.length).toBe(0)
  })

  it("handles multiple references in one string", () => {
    const input =
      "Refs: John 3,16; 1 John 4,7\u20138, 12; Apoc 21,1 and Genesis 1,1-3."
    const out = service.extract(input)
    expect(out.length).toBe(4)
    expect(out.map((r) => r.book)).toEqual([
      "John",
      "1 John",
      "Apoc",
      "Genesis",
    ])
  })

  it('normalizes reversed ranges (e.g., "10-7")', () => {
    const input = "John 3,10-7"
    const out = service.extract(input)
    expect(out.length).toBe(1)
    expect(out[0].verses).toEqual([{ type: "range", start: 7, end: 10 }])
  })

  it("includes index of the match", () => {
    const input = "abc John 3,16 def"
    const out = service.extract(input)
    expect(out[0].index).toBe(4) // 'J' starts at index 4
  })

  it("handles cross-chapter ranges", () => {
    const input = "Gn 38,1-39,30"
    const out = service.extract(input)
    expect(out.length).toBe(1)
    expect(out[0].book).toBe("Gn")
    expect(out[0].chapter).toBe(38)
    expect(out[0].crossChapter).toEqual({
      type: "crossChapterRange",
      startChapter: 38,
      startVerse: 1,
      endChapter: 39,
      endVerse: 30,
      startPart: undefined,
      endPart: undefined,
    })
  })

  it('extracts verse parts like "John 3,16a"', () => {
    const input = "John 3,16a"
    const out = service.extract(input)
    expect(out.length).toBe(1)
    expect(out[0].verses).toEqual([
      { type: "single", verse: 16, part: "a" } as VerseReference,
    ])
  })

  it('normalizes reversed ranges keeping parts with their verse, "John 3,20b-18a"', () => {
    const input = "John 3,20b-18a"
    const out = service.extract(input)
    expect(out.length).toBe(1)
    expect(out[0].verses).toEqual([
      {
        type: "range",
        start: 18,
        end: 20,
        startPart: "a",
        endPart: "b",
      } as VerseReference,
    ])
  })

  it('extracts range with verse parts like "John 3,16a-17b"', () => {
    const input = "John 3,16a-17b"
    const out = service.extract(input)
    expect(out.length).toBe(1)
    expect(out[0].verses).toEqual([
      {
        type: "range",
        start: 16,
        end: 17,
        startPart: "a",
        endPart: "b",
      } as VerseReference,
    ])
  })

  it('extracts verse lists "John 3,16, 18-20"', () => {
    const input = "John 3,16, 18-20"
    const out = service.extract(input)
    expect(out.length).toBe(1)
    expect(out[0].verses).toEqual([
      { type: "single", verse: 16 },
      { type: "range", start: 18, end: 20 },
    ])
  })

  it('extracts implicit references with context "John 3,16-17; 4,1-5"', () => {
    const input = "John 3,16-17; 4,1-5"
    const out = service.extract(input)
    expect(out.length).toBe(2)
    expect(out[0].chapter).toBe(3)
    expect(out[1].chapter).toBe(4)
    expect(out[1].book).toBe("John")
    expect(out[1].verses).toEqual([
      { type: "range", start: 1, end: 5 } as VerseReference,
    ])
  })

  it('extracts tail chapter only "; 12"', () => {
    const input = "John 3,16; 12"
    const out = service.extract(input)
    expect(out.length).toBe(2)
    expect(out[1].chapter).toBe(12)
    expect(out[1].book).toBe("John")
  })

  it('extracts verse-only shorthand "v. 12" with current context', () => {
    const input = "Read v. 12 and v. 14-15"
    const out = service.extract(input, "John", 3)
    expect(out.length).toBe(2)
    expect(out[0].book).toBe("John")
    expect(out[0].chapter).toBe(3)
    expect(out[0].verses).toEqual([
      { type: "single", verse: 12 } as VerseReference,
    ])
    expect(out[1].verses).toEqual([
      { type: "range", start: 14, end: 15 } as VerseReference,
    ])
  })

  it("extracts implicit cross-chapter", () => {
    const input = "Gn 38,1-39,30 and 40,1-41,30"
    const out = service.extract(input)
    expect(out.length).toBe(2)
    expect(out[1].book).toBe("Gn")
    expect(out[1].crossChapter).toEqual({
      type: "crossChapterRange",
      startChapter: 40,
      startVerse: 1,
      endChapter: 41,
      endVerse: 30,
      startPart: undefined,
      endPart: undefined,
    })
  })

  it("extracts cross-chapter ranges with verse parts", () => {
    const input = "Gn 38,1a-39,30b"
    const out = service.extract(input)
    expect(out.length).toBe(1)
    expect(out[0].book).toBe("Gn")
    expect(out[0].chapter).toBe(38)
    expect(out[0].crossChapter).toEqual({
      type: "crossChapterRange",
      startChapter: 38,
      startVerse: 1,
      startPart: "a",
      endChapter: 39,
      endVerse: 30,
      endPart: "b",
    })
  })

  it("extracts reference using book id (like gen)", () => {
    const input = "Read gen 1,1 and exo 2,2"
    const out = service.extract(input)
    expect(out.length).toBe(2)
    expect(out[0].book.toLowerCase()).toBe("gen")
    expect(out[0].chapter).toBe(1)
    expect(out[0].verses).toEqual([
      { type: "single", verse: 1 } as VerseReference,
    ])
    expect(out[1].book.toLowerCase()).toBe("exo")
    expect(out[1].chapter).toBe(2)
    expect(out[1].verses).toEqual([
      { type: "single", verse: 2 } as VerseReference,
    ])
  })

  describe("where a search should land", () => {
    it("reads a reference as somewhere to go", () => {
      const destination = service.destinationOf("Mt 22,37")

      expect(destination?.book.id).toBe("mat")
      expect(destination?.chapter).toBe(22)
      expect(destination?.verseStart).toBe(37)
    })

    it("opens a range at its first verse, and a chapter at its head", () => {
      expect(service.destinationOf("Mt 22,37-40")?.verseStart).toBe(37)
      expect(service.destinationOf("Mt 22")?.verseStart).toBeUndefined()
    })

    it("reads a book's name as the book", () => {
      const destination = service.destinationOf(" Mateus ")

      expect(destination?.book.id).toBe("mat")
      expect(destination?.chapter).toBe(1)
    })

    it("leaves words to the text search", () => {
      expect(service.destinationOf("amarás o teu próximo")).toBeNull()
    })

    it("searches words that only mention a reference", () => {
      // The reference is in the query, not the query: these are words to
      // look for, and opening Matthew 22 would throw them away.
      expect(service.destinationOf("amor em Mt 22,37")).toBeNull()
      expect(service.destinationOf("Mt 22,37 e o amor")).toBeNull()
      // Spaces around a reference that is the whole query are still that.
      expect(service.destinationOf("  Mt 22,37  ")?.chapter).toBe(22)
    })

    // «Mt 22,37.» was searched for as words.
    it("ignores the punctuation that ends a sentence", () => {
      for (const typed of ["Mt 22,37.", "Mt 22,37;", "Mt 22,37?!"]) {
        expect(service.destinationOf(typed)).toMatchObject({
          chapter: 22,
          verseStart: 37,
        })
      }
      expect(service.destinationOf("Mateus.")?.book.id).toBe("mat")
      expect(service.destinationOf("Mt 22,37. amor")).toBeNull()
    })

    // It opened chapter 1; the search says there is no such passage.
    it("keeps a chapter 0 as typed, which no book has", () => {
      expect(service.destinationOf("Mt 0")?.chapter).toBe(0)
      expect(service.destinationOf("Mt 0,1")?.chapter).toBe(0)
    })
  })

  it("reads the dots after a bookless chapter as its verses", () => {
    // Chapter 15, verses 2, 4 and 6: never "4.6", chapter 4 verse 6.
    const refs = service.extract("Mt 5,3; 15,2.4.6; 16,1")

    expect(refs.map((r) => [r.match, r.chapter])).toEqual([
      ["Mt 5,3", 5],
      ["15,2.4.6", 15],
      ["16,1", 16],
    ])
    expect(refs[1].verses).toEqual([
      { type: "single", verse: 2 },
      { type: "single", verse: 4 },
      { type: "single", verse: 6 },
    ])
  })

  it("carries a verse list on past the mark of a note", () => {
    const refs = service.extract("Mt 7,9 (n).14.23; 8,2 (n).5")

    expect(refs.map((r) => [r.match, r.chapter])).toEqual([
      ["Mt 7,9 (n).14.23", 7],
      ["8,2 (n).5", 8],
    ])
  })

  it("doesn't take the next book's number after the mark of a note", () => {
    const refs = service.extract("Mt 7,9 (n). 1Jo 3,4")

    expect(refs.map((r) => r.match)).toEqual(["Mt 7,9", "1Jo 3,4"])
  })

  it("reads a one-chapter book's lone number as a verse", () => {
    const [ref] = service.extract("Jd 9")

    expect(ref.chapter).toBe(1)
    expect(ref.verses).toEqual([{ type: "single", verse: 9 }])
  })

  it("reads a one-chapter book's range as verses, all of it linked", () => {
    const [jude, philemon] = service.extract("Jd 6-7; Flm 4-6.")

    expect([jude.match, jude.chapter]).toEqual(["Jd 6-7", 1])
    expect(jude.verses).toEqual([{ type: "range", start: 6, end: 7 }])
    expect([philemon.match, philemon.chapter]).toEqual(["Flm 4-6", 1])
    expect(philemon.verses).toEqual([{ type: "range", start: 4, end: 6 }])
  })

  it("reads it so too with the book's name typed without its accent", () => {
    const [ref] = service.extract("Filemon 5")

    expect(ref.chapter).toBe(1)
    expect(ref.verses).toEqual([{ type: "single", verse: 5 }])
  })

  // Written with a space, as people type it; the list gives the chapter its verse.
  it("takes a verse after a comma and a space", () => {
    const [ref] = service.extract("Jo 3, 16")

    expect(ref.chapter).toBe(3)
    expect(ref.verses).toEqual([{ type: "single", verse: 16 }])
  })

  // The note on Lc 15,11: "(v.24.32)" linked to Mt 24,32, the book cited before.
  it('reads "v.24.32" as verses of the current chapter, not the last book cited', () => {
    const note =
      "A parábola dos dois filhos é própria de Lc; a de Mt 21,28-32 oferece só algumas analogias. Consta de duas partes, ligadas entre si pela mesma figura central do pai, caraterizada pela sua misericórdia e pelo mesmo convite final a partilhar a sua alegria (v.24.32). A segunda parte, na qual Jesus responde aos problemas dos v.1-2, revela o ensinamento principal da parábola."
    const refs = service.extract(note, "luk", 15)

    expect(
      refs.map(({ match, book, chapter, verses }) => ({
        match,
        book,
        chapter,
        verses,
      })),
    ).toEqual([
      {
        match: "Mt 21,28-32",
        book: "Mt",
        chapter: 21,
        verses: [{ type: "range", start: 28, end: 32 }],
      },
      {
        match: "v.24.32",
        book: "luk",
        chapter: 15,
        verses: [
          { type: "single", verse: 24 },
          { type: "single", verse: 32 },
        ],
      },
      {
        match: "v.1-2",
        book: "luk",
        chapter: 15,
        verses: [{ type: "range", start: 1, end: 2 }],
      },
    ])
  })

  // "v.5" took ", 6" and ",1" too, over the "6,1" linked on its own.
  it('ends a "v." list where another chapter is cited: "(v.5, 6,1)"', () => {
    const refs = service.extract("(v.5, 6,1)", "luk", 15)

    expect(
      refs.map(({ match, chapter, verses }) => ({ match, chapter, verses })),
    ).toEqual([
      { match: "v.5", chapter: 15, verses: [{ type: "single", verse: 5 }] },
      { match: "6,1", chapter: 6, verses: [{ type: "single", verse: 1 }] },
    ])
  })

  // "2.4-5" was taken for chapter 2, and "v.1-2" then lost for overlapping it.
  it('keeps a "v." list of ranges whole: "v.1-2.4-5"', () => {
    const refs = service.extract("v.1-2.4-5", "luk", 15)

    expect(refs).toEqual([
      {
        match: "v.1-2.4-5",
        index: 0,
        book: "luk",
        chapter: 15,
        verses: [
          { type: "range", start: 1, end: 2 },
          { type: "range", start: 4, end: 5 },
        ],
      },
    ])
  })

  it('links no "v.24.32" without a current chapter', () => {
    const refs = service.extract("Mt 21,28-32 (v.24.32)")
    expect(refs.map((r) => r.match)).toEqual(["Mt 21,28-32"])
  })

  // Typed in search, «Is50,5-9a» and «Mc8,27-35» found only words.
  it('takes a reference without the space after its book "Mt5,3-12"', () => {
    const [mt] = service.extract("Mt5,3-12")
    expect(mt.book).toBe("Mt")
    expect(mt.chapter).toBe(5)
    expect(mt.verses).toEqual([{ type: "range", start: 3, end: 12 }])

    const [first] = service.extract("1Jo4,7b")
    expect(first.book).toBe("1Jo")
    expect(first.chapter).toBe(4)
    expect(first.verses).toEqual([{ type: "single", verse: 7, part: "b" }])

    const [spaced] = service.extract("1 Jo4,7")
    expect(spaced.book).toBe("1 Jo")
    expect(spaced.chapter).toBe(4)
  })

  // The verse list ran on into it: «Jo 3,16, 1» and an overlapping «1Jo4,7».
  it('stops a verse list before an unspaced reference "Jo 3,16, 1Jo4,7"', () => {
    for (const text of ["Jo 3,16, 1Jo4,7", "Jo 3,16. 1Jo4,7"]) {
      expect(service.extract(text).map((r) => r.match)).toEqual([
        "Jo 3,16",
        "1Jo4,7",
      ])
    }
  })

  it('leaves a word run into a number alone "Mt5", "Gn2"', () => {
    expect(service.extract("Mt5")).toEqual([])
    expect(service.extract("Gn2 e Ex3")).toEqual([])
    expect(service.extract("Mateus5")).toEqual([])
  })

  // References as liturgical leaflets and the edition's own notes write them.
  // "Cartas de João" is an introduction with the id "joao", which is also what
  // "João" is typed as: the typed name is the Gospel, as on the search page.
  describe("a name that an introduction shares with a book", () => {
    beforeEach(() => {
      TestBed.resetTestingModule()
      const books = [
        {
          abrv: "Jo",
          shortName: "João",
          name: "João",
          id: "jhn",
          chapterCount: 21,
        },
        {
          abrv: "Cartas de João",
          shortName: "Cartas de João",
          name: "Cartas de João",
          id: "joao",
          introSlug: "joao",
        },
        {
          abrv: "Pentateuco",
          shortName: "Pentateuco",
          name: "Pentateuco",
          id: "pentateuco",
          introSlug: "pentateuco",
        },
      ] as Book[]
      const same = (a: string, b: string) =>
        foldText(a).trim() === foldText(b).trim()
      const named = (book: Book, name: string) =>
        [book.id, book.abrv, book.shortName, book.name].some((known) =>
          same(known, name),
        )
      TestBed.configureTestingModule({
        providers: [
          {
            provide: BookService,
            useValue: {
              books$: { subscribe: (fn: () => void) => fn() },
              getBooks: () => books,
              // As the real ones: ids first, and only findTypedBook leaves
              // the introductions out.
              findBook: (name: string) =>
                books.find((book) => same(book.id, name)) ??
                books.find((book) => named(book, name)) ??
                ({ id: "about" } as Book),
              findTypedBook: (name: string) =>
                books.find((book) => !book.introSlug && named(book, name)),
            },
          },
        ],
      })
      service = TestBed.inject(BibleReferenceService)
    })

    it("opens the book a reference names, not the introduction", () => {
      const destination = service.destinationOf("joao 3,16")

      expect(destination?.book.id).toBe("jhn")
      expect(destination?.chapter).toBe(3)
      expect(destination?.verseStart).toBe(16)
    })

    it("opens the book a bare name names, too", () => {
      const destination = service.destinationOf("joao")

      expect(destination?.book.id).toBe("jhn")
      expect(destination?.chapter).toBe(1)
    })

    it("still opens an introduction that only an introduction is called", () => {
      expect(service.destinationOf("Pentateuco")?.book.introSlug).toBe(
        "pentateuco",
      )
    })
  })

  // «Êxodo 1», as the app writes it, searched for words: the pattern starts at
  // a word's edge, which an accented letter is not. The others are how people
  // and other Bibles name the books.
  describe("a book named another way before its chapter", () => {
    beforeEach(() => {
      TestBed.resetTestingModule()
      // The real BookService, with these books: it loads none of its own.
      TestBed.overrideProvider(BibleApiService, {
        useValue: { getAvailableBooks: () => NEVER, getIntros: () => NEVER },
      })
      service = TestBed.inject(BibleReferenceService)
      const books = TestBed.inject(BookService) as unknown as {
        booksSubject: BehaviorSubject<Book[]>
      }
      books.booksSubject.next([
        {
          id: "mrk",
          abrv: "Mc",
          shortName: "Marcos",
          name: "Evangelho de São Marcos",
          chapterCount: 16,
        },
        {
          id: "1pe",
          abrv: "1 Pe",
          shortName: "1 Pedro",
          name: "Primeira Carta de São Pedro",
          chapterCount: 5,
        },
        {
          id: "2pe",
          abrv: "2 Pe ",
          shortName: "2 Pedro",
          name: "Segunda Carta de São Pedro",
          chapterCount: 3,
        },
        {
          id: "1ma",
          abrv: "1 Mac",
          shortName: "1 Macabeus",
          name: "Primeiro Livro dos Macabeus",
          chapterCount: 16,
        },
        {
          id: "gen",
          abrv: "Gn",
          shortName: "Génesis",
          name: "Livro do Génesis",
          chapterCount: 50,
        },
        {
          id: "exo",
          abrv: "Ex",
          shortName: "Êxodo",
          name: "Livro do Êxodo",
          chapterCount: 40,
        },
        {
          id: "1sa",
          abrv: "1 Sm",
          shortName: "1 Samuel",
          name: "Primeiro Livro de Samuel",
          chapterCount: 31,
        },
        {
          id: "1ch",
          abrv: "1 Cr",
          shortName: "1 Crónicas",
          name: "Primeiro Livro das Crónicas",
          chapterCount: 29,
        },
        {
          id: "job",
          abrv: "Jb",
          shortName: "Job",
          name: "Livro de Job",
          chapterCount: 42,
        },
        {
          id: "psa",
          abrv: "Sl",
          shortName: "Salmos",
          name: "Livro dos Salmos",
          chapterCount: 150,
        },
        {
          id: "ecc",
          abrv: "Ecl",
          shortName: "Eclesiastes",
          name: "Livro do Eclesiastes",
          chapterCount: 12,
        },
        {
          id: "sng",
          abrv: "Ct",
          shortName: "Cântico dos Cânticos",
          name: "Cântico dos Cânticos",
          chapterCount: 8,
        },
        {
          id: "isa",
          abrv: "Is",
          shortName: "Isaías",
          name: "Livro do Profeta Isaías",
          chapterCount: 66,
        },
        {
          id: "jhn",
          abrv: "Jo",
          shortName: "João",
          name: "Evangelho de São João",
          chapterCount: 21,
        },
        {
          id: "act",
          abrv: "At",
          shortName: "Atos dos Apóstolos",
          name: "Livro dos Atos dos Apóstolos",
          chapterCount: 28,
        },
        {
          id: "1co",
          abrv: "1 Cor",
          shortName: "1 Coríntios",
          name: "Primeira Carta aos Coríntios",
          chapterCount: 16,
        },
        {
          id: "2co",
          abrv: "2 Cor",
          shortName: "2 Coríntios",
          name: "Segunda Carta aos Coríntios",
          chapterCount: 13,
        },
        {
          id: "php",
          abrv: "Fl",
          shortName: "Filipenses",
          name: "Carta aos Filipenses",
          chapterCount: 4,
        },
        {
          id: "phm",
          abrv: "Flm",
          shortName: "Filémon",
          name: "Carta a Filémon",
          chapterCount: 1,
        },
        {
          id: "heb",
          abrv: "Heb",
          shortName: "Hebreus",
          name: "Carta aos Hebreus",
          chapterCount: 13,
        },
        {
          id: "1jn",
          abrv: "1 Jo",
          shortName: "1 João",
          name: "Primeira Carta de São João",
          chapterCount: 5,
        },
        {
          id: "rev",
          abrv: "Ap",
          shortName: "Apocalipse",
          name: "Livro do Apocalipse",
          chapterCount: 22,
        },
        {
          id: "tob",
          abrv: "Tb ",
          shortName: "Tobite",
          name: "Livro de Tobite",
          chapterCount: 14,
        },
        {
          id: "jdt",
          abrv: "Jdt",
          shortName: "Judite",
          name: "Livro de Judite",
          chapterCount: 16,
        },
        {
          id: "sir",
          abrv: "Sir",
          shortName: "Ben Sira",
          name: "Livro de Ben Sira",
          chapterCount: 51,
        },
        {
          id: "oba",
          abrv: "Abd",
          shortName: "Abdias",
          name: "Livro do Profeta Abdias",
          chapterCount: 1,
        },
        {
          id: "hab",
          abrv: "Hab",
          shortName: "Habacuc",
          name: "Livro do Profeta Habacuc",
          chapterCount: 3,
        },
        {
          id: "bar",
          abrv: "Br",
          shortName: "Baruc",
          name: "Livro do Profeta Baruc",
          chapterCount: 6,
        },
      ] as unknown as Book[])
    })

    it.each([
      ["Êxodo 3,14", "exo", 3, 14],
      ["Gênesis 1", "gen", 1, undefined],
      ["Atos 2,1-4", "act", 2, 1],
      ["Actos 2", "act", 2, undefined],
      ["Tobias 1", "tob", 1, undefined],
      ["Jó 1", "job", 1, undefined],
      ["Cânticos 2", "sng", 2, undefined],
      ["Coélet 3", "ecc", 3, undefined],
      ["Eclesiástico 24,1", "sir", 24, 1],
      ["Hb 11", "heb", 11, undefined],
      ["Flp 2", "php", 2, undefined],
      ["Apoc 21", "rev", 21, undefined],
      ["Fm 1", "phm", 1, 1],
      ["I Cor 13", "1co", 13, undefined],
      ["IICor 5,17", "2co", 5, 17],
      ["1ª Coríntios 13", "1co", 13, undefined],
      ["1.ª Cor 13", "1co", 13, undefined],
      ["1.ªCor 13", "1co", 13, undefined],
      ["1.ºSamuel 3", "1sa", 3, undefined],
      // Not the Gospel, which "Jo 4,8" within it names.
      ["1.ªJo 4,8", "1jn", 4, 8],
      ["I Samuel 3", "1sa", 3, undefined],
      ["1 Crônicas 1", "1ch", 1, undefined],
      ["I Pd 2", "1pe", 2, undefined],
      ["II Pd 1", "2pe", 1, undefined],
      // Not Mark, which "Mc 3" within it names.
      ["1 Mc 3", "1ma", 3, undefined],
      ["I Mc 3", "1ma", 3, undefined],
      ["1ª Mc 3,4", "1ma", 3, 4],
      // As they were.
      ["Mc 3", "mrk", 3, undefined],
      ["Isaías 40", "isa", 40, undefined],
      ["Jo 3,16", "jhn", 3, 16],
      ["João 3", "jhn", 3, undefined],
      ["1 Jo 4,8", "1jn", 4, 8],
      ["Atos dos Apóstolos 2", "act", 2, undefined],
      // As Brazilian Bibles name them.
      ["Cantares 2", "sng", 2, undefined],
      ["Filemom 1", "phm", 1, 1],
      ["Obadias 1", "oba", 1, 1],
      ["Habacuque 2,4", "hab", 2, 4],
      ["Baruque 3", "bar", 3, undefined],
      // Alone, a name that is only a book's opens it, as «Lucas» does.
      ["Eclesiástico", "sir", 1, undefined],
      ["Cantares", "sng", 1, undefined],
      ["Obadias", "oba", 1, undefined],
      ["Filemom", "phm", 1, undefined],
      ["habacuque", "hab", 1, undefined],
    ])("opens %s", (typed, id, chapter, verseStart) => {
      const destination = service.destinationOf(typed)
      expect(destination?.book.id).toBe(id)
      expect(destination?.chapter).toBe(chapter)
      expect(destination?.verseStart).toBe(verseStart)
    })

    it.each([
      "Tobias",
      "atos",
      "atos de justiça",
      "os 12 atos",
      "7 dias",
      // A name, but no reference: not searched, or shown, as "act2".
      "Atos2",
      "Is50",
      "Tobias 3x",
      "sal 5kg",
      // Every object has these.
      "constructor 3",
      "__proto__ 3",
    ])("still searches the words of «%s»", (words) => {
      expect(service.asTyped(words)).toBe(words)
      expect(service.destinationOf(words)).toBeNull()
    })

    // A shared "?q=" has no length limit: the page froze on a long blank.
    it("reads a long blank, or list, in no time", () => {
      const blank = " ".repeat(5000)
      const start = performance.now()
      for (const query of [
        `${blank}luz`,
        `I${blank}luz 3`,
        `Jo 3,16${blank}luz`,
        `Jo 3,16, 1${blank}luz`,
        "a1,".repeat(1000),
      ]) {
        expect(service.asTyped(query)).toBe(query)
      }
      expect(performance.now() - start).toBeLessThan(1000)
    })

    // The page offered «Abrir Atos dos Apóstolos 3,14».
    it.each([
      ["Atos 2,1; Êxodo 3,14", "At 2,1; Ex 3,14"],
      ["Atos 2,1, Êxodo 3,14", "At 2,1, Ex 3,14"],
      ["Atos 2,1 e I Cor 13,4", "At 2,1 e 1 Cor 13,4"],
      ["Jo 3,16; Tobias 1,3", "Jo 3,16; Tb 1,3"],
      ["Jo 3,16, 1.ª Cor 13,4", "Jo 3,16, 1 Cor 13,4"],
      ["Atos 2,14, 1.ª Cor 13,4", "At 2,14, 1 Cor 13,4"],
      ["Atos 2,1,Êxodo 3,14", "At 2,1,Ex 3,14"],
      ["Atos 2,1. II Cor 5,17", "At 2,1. 2 Cor 5,17"],
      // Not a name: half a verse.
      ["Atos2,1b", "At2,1b"],
      ["Atos2,1bc", "At2,1bc"],
      ["Atos 2,1b.3a", "At 2,1b.3a"],
      // The same book's: no name to change.
      ["Atos 2,1; 3,14", "At 2,1; 3,14"],
      ["Atos 2,1-4.14, 17", "At 2,1-4.14, 17"],
      // Words first: a search for them, as it was.
      ["amor; Atos 2,1", "amor; Atos 2,1"],
      ["amor e Atos 2", "amor e Atos 2"],
    ])("names each reference of «%s»", (typed, known) => {
      expect(service.asTyped(typed)).toBe(known)
    })

    it("names each of a list, however it is joined and its books written", () => {
      const written: [string, string][] = [
        ["Êxodo 3,14", "Ex 3,14"],
        ["Atos 2", "At 2"],
        ["Jó 1,1-3", "Jb 1,1-3"],
        ["Jo 3,16b", "Jo 3,16b"],
        // Known as they are.
        ["1 Mc 3,4", "1 Mc 3,4"],
        ["I Cor 13,4", "1 Cor 13,4"],
        ["IICor 5,17", "2 Cor 5,17"],
        ["1ª Cor 13", "1 Cor 13"],
        ["1.ª Cor 13,4.7", "1 Cor 13,4.7"],
        ["1.ªCor 13,4", "1 Cor 13,4"],
        ["Sal 23,1", "Sl 23,1"],
      ]
      for (const joint of ["; ", ";", ", ", ",", ". ", ".", " e "]) {
        for (const [first, firstKnown] of written) {
          for (const [second, secondKnown] of written) {
            const typed = `${first}${joint}${second}`
            const known = service.asTyped(typed)
            expect(known, typed).toBe(`${firstKnown}${joint}${secondKnown}`)
            expect(service.extract(known).length, typed).toBe(2)
          }
        }
      }
    })

    it("knows Job by an accent pasted apart from its letter", () => {
      expect(service.destinationOf("Jo\u0301 1")?.book.id).toBe("job")
    })

    it("keeps the blank before a name", () => {
      expect(service.asTyped("  Atos 2")).toBe("  At 2")
    })

    it("leaves the references in a text as printed", () => {
      expect(service.extract("como em Atos 2")).toEqual([])
    })
  })

  describe("verse lists and verse parts", () => {
    beforeEach(() => {
      TestBed.resetTestingModule()
      TestBed.configureTestingModule({
        providers: [
          {
            provide: BookService,
            useValue: {
              books$: { subscribe: (fn: () => void) => fn() },
              getBooks: () => [
                { abrv: "Sl", shortName: "Salmos", name: "Salmos", id: "psa" },
                { abrv: "Lc", shortName: "Lucas", name: "Lucas", id: "luk" },
                { abrv: "Est", shortName: "Ester", name: "Ester", id: "est" },
                { abrv: "Jo", shortName: "João", name: "João", id: "jhn" },
                {
                  abrv: "2 Cor",
                  shortName: "2 Coríntios",
                  name: "2 Coríntios",
                  id: "2co",
                },
              ],
            },
          },
        ],
      })
      service = TestBed.inject(BibleReferenceService)
    })

    it('joins verse ranges with dots: "Sl 94,1-2.6-7.8-9"', () => {
      const out = service.extract(
        "Salmo responsorial: Sl 94,1-2.6-7.8-9 (R. 8)",
      )
      expect(out.length).toBe(1)
      expect(out[0].match).toBe("Sl 94,1-2.6-7.8-9")
      expect(out[0].verses).toEqual([
        { type: "range", start: 1, end: 2 },
        { type: "range", start: 6, end: 7 },
        { type: "range", start: 8, end: 9 },
      ])
    })

    it('takes spaced dots too: "Sl 78,1-2. 3-5. 8. 9"', () => {
      const out = service.extract("Sl 78,1-2. 3-5. 8. 9 (R. 9b)")
      expect(out.length).toBe(1)
      expect(out[0].verses).toEqual([
        { type: "range", start: 1, end: 2 },
        { type: "range", start: 3, end: 5 },
        { type: "single", verse: 8 },
        { type: "single", verse: 9 },
      ])
    })

    // Before, the tail of "Lc 1,5.8.23" became a link of its own to Lc 8,23.
    it('keeps a dotted list in the notes as one reference: "Lc 1,5.8.23"', () => {
      const out = service.extract("ver Lc 1,5.8.23; 2,1")
      expect(out.map((ref) => ref.match)).toEqual(["Lc 1,5.8.23", "2,1"])
      expect(out[0].verses).toEqual([
        { type: "single", verse: 5 },
        { type: "single", verse: 8 },
        { type: "single", verse: 23 },
      ])
    })

    // Cut at «c», "3cd-4" was verse 3 alone, and what followed another psalm.
    // Two ways to match "2a" took exponential time once the gap failed.
    it("gives up on a long run of half-verses without backtracking", () => {
      const run = Array.from({ length: 30 }, (_, i) => `.${i + 2}a`).join("")
      const started = performance.now()

      service.extract(`Sl 98,1${run} palavra 99,1`, "jhn", 3)

      expect(performance.now() - started).toBeLessThan(1000)
    })

    it("does not take the word «de» for half-verse letters", () => {
      const out = service.extract("Sl 98,1 de 99,1", "jhn", 3)

      expect(out.at(-1)).toMatchObject({ book: "jhn", chapter: 99 })
    })

    it("keeps the cited book across a d-f half-verse", () => {
      const out = service.extract("Sl 98,1.2d; 99,1", "jhn", 3)

      expect(out.at(-1)).toMatchObject({ book: "Sl", chapter: 99 })
    })

    it('reads half-verses past "c": "Sl 98,1.2-3ab.3cd-4.5-6"', () => {
      const out = service.extract("Sl 98,1.2-3ab.3cd-4.5-6")
      expect(out.length).toBe(1)
      expect(out[0].verses).toEqual([
        { type: "single", verse: 1 },
        { type: "range", start: 2, end: 3, endPart: "b" },
        { type: "range", start: 3, startPart: "c", end: 4 },
        { type: "range", start: 5, end: 6 },
      ])
    })

    it('reads two-letter verse parts: "Sl 115,12-13.15-16bc.17-18"', () => {
      const out = service.extract("Sl 115,12-13.15-16bc.17-18")
      expect(out.length).toBe(1)
      expect(out[0].verses).toEqual([
        { type: "range", start: 12, end: 13 },
        { type: "range", start: 15, end: 16, endPart: "c" },
        { type: "range", start: 17, end: 18 },
      ])
      const single = service.extract("Sl 23,6bc")[0]
      expect(single.verses).toEqual([
        { type: "range", start: 6, startPart: "b", end: 6, endPart: "c" },
      ])
    })

    it('reads a lettered verse: "Est 4,17a"', () => {
      expect(service.extract("Est 4,17a")[0].verses).toEqual([
        { type: "single", verse: 17, part: "a" },
      ])
    })

    it("doesn't swallow the number of the next book after a spaced dot", () => {
      const out = service.extract("Jo 3,16. 2 Cor 5,17")
      expect(out.map((ref) => ref.match)).toEqual(["Jo 3,16", "2 Cor 5,17"])
      expect(out[0].verses).toEqual([{ type: "single", verse: 16 }])
    })

    // ", 2" was taken as verse 2 of Jo 3, overlapping "2 Cor 5,17", which
    // was matched too: the "2" showed twice in the verse and in the notes.
    it("doesn't swallow the number of the next book after a comma", () => {
      const out = service.extract("Jo 3,16, 2 Cor 5,17")
      expect(out.map((ref) => ref.match)).toEqual(["Jo 3,16", "2 Cor 5,17"])
      expect(out[0].verses).toEqual([{ type: "single", verse: 16 }])
      // A comma list of verses is still one reference.
      expect(service.extract("Jo 3,16, 2, 4").map((ref) => ref.match)).toEqual([
        "Jo 3,16, 2, 4",
      ])
    })

    // "20-21.29" read as chapter 15 verse 20 to chapter 21 verse 29.
    it('keeps a dot after a range for verses: "Lc 15,20-21.29"', () => {
      const out = service.extract("Lc 15,20-21.29")
      expect(out.length).toBe(1)
      expect(out[0].crossChapter).toBeUndefined()
      expect(out[0].verses).toEqual([
        { type: "range", start: 20, end: 21 },
        { type: "single", verse: 29 },
      ])
    })

    // Before, any words after a spaced list cut it at its first range.
    it("keeps a spaced list whole when words follow it", () => {
      const out = service.extract("Sl 78,1-2. 3-5 neste salmo")
      expect(out.length).toBe(1)
      expect(out[0].match).toBe("Sl 78,1-2. 3-5")
      expect(out[0].verses).toEqual([
        { type: "range", start: 1, end: 2 },
        { type: "range", start: 3, end: 5 },
      ])
    })

    it("leaves a new chapter after a dot to its own reference", () => {
      const out = service.extract("Jo 3,16.4,5")
      expect(out[0].match).toBe("Jo 3,16")
      expect(out[1].chapter).toBe(4)
    })

    // Before, only the first verse of a tight comma list was linked.
    it('keeps a tight comma list whole: "Lc 5,3,4,5"', () => {
      const out = service.extract("Lc 5,3,4,5")
      expect(out.length).toBe(1)
      expect(out[0].match).toBe("Lc 5,3,4,5")
      expect(out[0].verses).toEqual([
        { type: "single", verse: 3 },
        { type: "single", verse: 4 },
        { type: "single", verse: 5 },
      ])
    })

    // The note on Mt 5,1 linked its list markers «2)» and «3)» to Lc 2 and Lc 3.
    it('takes no list marker for a chapter: "(v.13-48); 2) as boas obras"', () => {
      const note =
        "O Sermão da Montanha, apresentado por Mt como discurso inaugural da nova Lei do Reino, reúne diversas sentenças de Jesus nas quais se trata da nova justiça cristã (Lc 6,20-49). Ao texto das bem-aventuranças (v.3-12), que serve de exórdio, seguem-se três partes: 1) a justiça perfeita (v.13-48); 2) as boas obras (6,1-18); 3) três admoestações (7,1-27). Trata-se de um apelo de Jesus, em confronto com a Antiga Aliança, a quem deseja segui-lo."
      const out = service.extract(note, "mat", 5)
      expect(out.map((ref) => ref.match)).toEqual([
        "Lc 6,20-49",
        "v.3-12",
        "v.13-48",
        "6,1-18",
        "7,1-27",
      ])
    })

    it('still reads a chapter that closes a parenthesis: "(Sl 103; 104)"', () => {
      const out = service.extract("(cf. Sl 103; 104) e Lc 6,20-23); 5,3")
      expect(out.map((ref) => [ref.match, ref.chapter])).toEqual([
        ["Sl 103", 103],
        ["104", 104],
        ["Lc 6,20-23", 6],
        ["5,3", 5],
      ])
    })

    // Before, "1-2" lost its "-2" when a comma followed it.
    it('takes a range in a comma list whole: "Lc 5,3,1-2,5"', () => {
      const out = service.extract("Lc 5,3,1-2,5")
      expect(out[0].verses).toEqual([
        { type: "single", verse: 3 },
        { type: "range", start: 1, end: 2 },
        { type: "single", verse: 5 },
      ])
    })
  })

  describe("the book of a bookless reference in the notes", () => {
    const booksOf = (text: string, book?: string) =>
      service
        .extract(text, book, book ? 3 : undefined)
        .map(({ book, match }) =>
          match.startsWith(book) ? match : [book, match],
        )

    it("is the note's own once the text goes on: Jo 3,3's «1,12-13»", () => {
      expect(
        booksOf(
          "ter acesso a (v.5; 8,51; At 2,27). O Reino de Deus, tornando-se filho de Deus (1,12-13; Mt 3,2.11 notas; 6,10 nota)",
          "joh",
        ),
      ).toEqual([
        ["joh", "v.5"],
        ["joh", "8,51"],
        "At 2,27",
        ["joh", "1,12-13"],
        "Mt 3,2.11",
        ["Mt", "6,10"],
      ])
    })

    it("is the note's own after «Ver», a bracket or a colon", () => {
      for (const gap of [". Ver ", ") e (", "; seu povo: ", " (", "; ver "]) {
        expect(booksOf(`At 2,27${gap}5,3`, "joh"), gap).toEqual([
          "At 2,27",
          ["joh", "5,3"],
        ])
      }
    })

    it("is the last one named along a list", () => {
      for (const gap of ["; ", " nota; ", " (nota); ", " par.; ", " e "]) {
        expect(booksOf(`(At 2,27${gap}5,3)`, "joh"), gap).toEqual([
          "At 2,27",
          ["At", "5,3"],
        ])
      }
      expect(booksOf("At 1; 3", "joh")).toEqual(["At 1", ["At", "3"]])
    })

    it("is the last one named where there is no book being read", () => {
      expect(booksOf("At 2,27. Ver 5,3")).toEqual(["At 2,27", ["At", "5,3"]])
    })

    it("takes no plain word of the text for a book: «os 12», «o número 70»", () => {
      const text = "o 7.° dia, os 12 filhos e o número 70 (Os 6,6; Nm 1,46)"
      expect(booksOf(text, "joh")).toEqual(["Os 6,6", "Nm 1,46"])
      // Typed, it may be the book.
      expect(booksOf("os 6")).toEqual(["os 6"])
    })
  })

  describe("a blank for the comma, as typed: «joao 3 16»", () => {
    it.each([
      ["jo 3 16", "jo 3,16"],
      ["Mateus 5 3-12", "Mateus 5,3-12"],
      ["1 John 4 9-10.16", "1 John 4,9-10.16"],
    ])("reads %s", (typed, known) => {
      expect(service.asTyped(typed)).toBe(known)
      expect(service.destinationOf(typed)?.verseStart).toBeGreaterThan(1)
    })

    it.each(["Jo 3", "Jo 3 pessoas 4", "as 3 16", "Jo 3; 4 5"])(
      "leaves %s as typed",
      (typed) => expect(service.asTyped(typed)).toBe(typed),
    )
  })
  // Jo 3,14's note, as printed: «2.19» led to João 2,19.
  it("reads on a list past the word «nota»", () => {
    const refs = service.extract(
      "(13,1 nota; 17,1 nota.2.19; 19,30 nota.31-36 nota)",
      "jo",
      3,
    )

    expect(refs.map((r) => r.chapter)).toEqual([13, 17, 19])
    expect(refs[1].match).toBe("17,1 nota.2.19")
    expect(refs[2].match).toBe("19,30 nota.31-36")
  })

  it.each([
    ["Jo 3,1 nota.4,2", ["Jo 3,1", "4,2"]],
    ["Jo 3,1 nota.1 Jo 2,3", ["Jo 3,1", "1 Jo 2,3"]],
    ["Jo 3,16 nota.1 jo 2,3", ["Jo 3,16", "1 jo 2,3"]],
    ["Jo 3,16 nota.1jo 2,3", ["Jo 3,16", "1jo 2,3"]],
  ])("starts anew after «nota.» in %s", (text, ends) => {
    const refs = service.extract(text)

    expect(refs.map((r) => r.match)).toEqual(ends)
  })
})
