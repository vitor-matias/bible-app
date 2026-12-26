import { citationFor } from "./citation"

describe("citationFor", () => {
  const book = { id: "psa", shortName: "Salmos", abrv: "Sl" } as Book
  const verse = (number: number, numberLabel?: string) =>
    ({
      bookId: "psa",
      chapterNumber: 3,
      number,
      numberLabel,
      verseLabel: String(number),
      text: [],
    }) as unknown as Verse
  const chapter = [1, 2, 3, 4].map((n) => verse(n))

  // The service knew only the chapter on screen; a study panel cites any.
  it("cites a range of a chapter given, with its link", () => {
    const cite = citationFor(book, 3, chapter, [chapter[1], chapter[2]])

    expect(cite?.label).toContain("3,2-3")
    expect(cite?.link).toEqual({ verseStart: 2, verseEnd: 3 })
  })

  it("links one verse without an end, and nothing for no verses", () => {
    expect(citationFor(book, 3, chapter, [chapter[0]])?.link).toEqual({
      verseStart: 1,
    })
    expect(citationFor(book, 3, chapter, [])).toBeUndefined()
  })

  // Zc 3 stores 9a, 8, 9b, 10: the link runs by printed number.
  it("orders the link by printed number", () => {
    const stored = [verse(1, "9"), verse(2, "8"), verse(3, "9")]
    const cite = citationFor(book, 3, stored, [stored[0], stored[1]])

    expect(cite?.link).toEqual({ verseStart: 8, verseEnd: 9 })
  })
})
