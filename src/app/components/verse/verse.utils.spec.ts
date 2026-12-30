import { TestBed } from "@angular/core/testing"
import {
  type BibleReference,
  BibleReferenceService,
  type CrossChapterRange,
} from "../../services/bible-reference.service"
import { BookService } from "../../services/book.service"
import { createSpyObj, type SpyObj } from "../../testing/spy-obj"
import { getVerseQueryParams, parseReferences } from "./verse.utils"

describe("parseReferences over a range of chapters", () => {
  it.each(["Jb 38-39", "Os 1-3", "1 Sm 4-6", "Lv 8-10"])(
    "makes all of «%s» the one reference, to its first chapter",
    (range) => {
      TestBed.configureTestingModule({
        providers: [
          {
            provide: BookService,
            useValue: {
              books$: { subscribe: (fn: () => void) => fn() },
              getBooks: () =>
                [
                  ["Jb", "job"],
                  ["Os", "hos"],
                  ["1 Sm", "1sa"],
                  ["Lv", "lev"],
                ].map(([abrv, id]) => ({
                  abrv,
                  id,
                  shortName: abrv,
                  name: abrv,
                })),
            },
          },
        ],
      })
      const parts = parseReferences(
        TestBed.inject(BibleReferenceService),
        `(ver ${range}).`,
        "gen",
      )
      expect(parts).toEqual([
        "(ver ",
        expect.objectContaining({
          match: range,
          chapter: Number(/(\d+)-/.exec(range)?.[1]),
        }),
        ").",
      ])
    },
  )
})

describe("verse.utils", () => {
  describe("parseReferences", () => {
    let mockBibleRef: SpyObj<BibleReferenceService>

    beforeEach(() => {
      mockBibleRef = createSpyObj("BibleReferenceService", ["extract"])
    })

    it("should return the original text in an array when no references found", () => {
      mockBibleRef.extract.mockReturnValue([])
      const result = parseReferences(mockBibleRef, "some plain text", "gen")
      expect(result).toEqual(["some plain text"])
    })

    it("should split text around a single reference", () => {
      const ref: BibleReference = {
        match: "Gn 1,1",
        index: 5,
        book: "gen",
        chapter: 1,
        verses: [{ type: "single", verse: 1 }],
      }
      mockBibleRef.extract.mockReturnValue([ref])

      const result = parseReferences(mockBibleRef, "See: Gn 1,1 here", "gen")

      expect(result.length).toBe(3)
      expect(result[0]).toBe("See: ")
      expect(result[1]).toBe(ref)
      expect(result[2]).toBe(" here")
    })

    it("should handle reference at the start of text", () => {
      const ref: BibleReference = {
        match: "Gn 1,1",
        index: 0,
        book: "gen",
        chapter: 1,
      }
      mockBibleRef.extract.mockReturnValue([ref])

      const result = parseReferences(mockBibleRef, "Gn 1,1 rest", "gen")

      expect(result.length).toBe(2)
      expect(result[0]).toBe(ref)
      expect(result[1]).toBe(" rest")
    })

    it("should handle reference at the end of text", () => {
      const ref: BibleReference = {
        match: "Gn 1,1",
        index: 5,
        book: "gen",
        chapter: 1,
      }
      mockBibleRef.extract.mockReturnValue([ref])

      const result = parseReferences(mockBibleRef, "See: Gn 1,1", "gen")

      expect(result.length).toBe(2)
      expect(result[0]).toBe("See: ")
      expect(result[1]).toBe(ref)
    })

    it("should handle multiple references", () => {
      const ref1: BibleReference = {
        match: "Gn 1,1",
        index: 0,
        book: "gen",
        chapter: 1,
      }
      const ref2: BibleReference = {
        match: "Ex 2,3",
        index: 9,
        book: "exo",
        chapter: 2,
      }
      mockBibleRef.extract.mockReturnValue([ref1, ref2])

      const result = parseReferences(mockBibleRef, "Gn 1,1 ; Ex 2,3 end", "gen")

      expect(result.length).toBe(4)
      expect(result[0]).toBe(ref1)
      expect(result[1]).toBe(" ; ")
      expect(result[2]).toBe(ref2)
      expect(result[3]).toBe(" end")
    })

    it("should pass the bookId to the extract method", () => {
      mockBibleRef.extract.mockReturnValue([])
      parseReferences(mockBibleRef, "text", "psa")
      expect(mockBibleRef.extract).toHaveBeenCalledWith(
        "text",
        "psa",
        undefined,
        { chapterRuns: true },
      )
    })

    // Footnotes cite bare verses ("8-9") of their own chapter.
    it("passes the chapter on, for bare verse references", () => {
      mockBibleRef.extract.mockReturnValue([])
      parseReferences(mockBibleRef, "text", "mat", 11)
      expect(mockBibleRef.extract).toHaveBeenCalledWith("text", "mat", 11, {
        chapterRuns: true,
      })
    })
  })

  describe("getVerseQueryParams", () => {
    it("should return null when no verses and no crossChapter provided", () => {
      expect(getVerseQueryParams()).toBeNull()
    })

    it("should return null when verses array is empty", () => {
      expect(getVerseQueryParams([])).toBeNull()
    })

    it("should return verseStart for a single verse", () => {
      const result = getVerseQueryParams([{ type: "single", verse: 5 }])
      expect(result).toEqual({ verseStart: 5 })
    })

    it("should return verseStart and verseEnd for a range verse", () => {
      const result = getVerseQueryParams([{ type: "range", start: 3, end: 7 }])
      expect(result).toEqual({ verseStart: 3, verseEnd: 7 })
    })

    it("should prioritize crossChapter over verses", () => {
      const crossChapter: CrossChapterRange = {
        type: "crossChapterRange",
        startChapter: 1,
        startVerse: 10,
        endChapter: 2,
        endVerse: 5,
      }
      const result = getVerseQueryParams(
        [{ type: "single", verse: 1 }],
        crossChapter,
      )
      expect(result).toEqual({ verseStart: 10, verses: "10-2,5" })
    })

    it("should return crossChapter verseStart when only crossChapter provided", () => {
      const crossChapter: CrossChapterRange = {
        type: "crossChapterRange",
        startChapter: 3,
        startVerse: 15,
        endChapter: 4,
        endVerse: 1,
      }
      const result = getVerseQueryParams(undefined, crossChapter)
      expect(result).toEqual({ verseStart: 15, verses: "15-4,1" })
    })

    // «Jo 3,16-3,18» marked to the end of the chapter.
    it.each([
      [3, 18, { verseStart: 16, verseEnd: 18 }],
      [3, 14, { verseStart: 14, verseEnd: 16 }],
      [2, 4, { verseStart: 16 }],
    ])("doesn't run on from 3,16 to %i,%i", (endChapter, endVerse, params) => {
      expect(
        getVerseQueryParams(undefined, {
          type: "crossChapterRange",
          startChapter: 3,
          startVerse: 16,
          endChapter,
          endVerse,
        }),
      ).toEqual(params)
    })

    it("spans a list of verses, and names them", () => {
      const result = getVerseQueryParams([
        { type: "single", verse: 1 },
        { type: "single", verse: 5 },
      ])
      expect(result).toEqual({ verseStart: 1, verseEnd: 5, verses: "1.5" })
    })

    // "Mt 18,21-25.32-35" in the index linked 21-25 and dropped 32-35.
    it("keeps the verses after the first range", () => {
      const result = getVerseQueryParams([
        { type: "range", start: 21, end: 25 },
        { type: "range", start: 32, end: 35 },
      ])
      expect(result).toEqual({
        verseStart: 21,
        verseEnd: 35,
        verses: "21-25.32-35",
      })
    })

    it("spans a list that names a verse again, as Jo 20,19-23.23", () => {
      const result = getVerseQueryParams([
        { type: "range", start: 19, end: 23 },
        { type: "single", verse: 23 },
      ])
      expect(result).toEqual({ verseStart: 19, verseEnd: 23 })
    })
  })
})
