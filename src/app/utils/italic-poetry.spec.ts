import { hasItalicPoetry } from "./italic-poetry"

describe("hasItalicPoetry", () => {
  const at = (bookId: string, chapterNumber: number, number: number) =>
    hasItalicPoetry({ bookId, chapterNumber, number })

  it.each([
    ["luk", 1, 46],
    ["jhn", 1, 1],
    ["luk", 3, 6],
    ["luk", 11, 2],
    ["act", 15, 18],
    ["rom", 3, 10],
    ["rom", 3, 18],
    ["rom", 4, 7],
  ])("is italic as in the printed book: %s %i,%i", (book, chapter, verse) => {
    expect(at(book, chapter, verse)).toBe(true)
  })

  it.each([
    ["psa", 23, 1],
    ["pro", 1, 2],
    ["exo", 15, 1],
    ["isa", 40, 1],
    ["mat", 1, 2],
    ["mat", 5, 3],
    ["rom", 8, 35],
    ["1co", 13, 4],
    ["php", 2, 6],
    ["rev", 5, 9],
    ["rev", 18, 12],
  ])("is upright as in the printed book: %s %i,%i", (book, chapter, verse) => {
    expect(at(book, chapter, verse)).toBe(false)
  })

  // Ef 4: the author's own verses 4 to 6, then a psalm quoted in verse 8.
  it("tells a quotation from the author's own poetry in one chapter", () => {
    expect([4, 6, 8].map((verse) => at("eph", 4, verse))).toEqual([
      false,
      false,
      true,
    ])
  })

  // Rm 11,34-35 quote Isaiah and Job, and 1Pe 2,22 Isaiah, inside the
  // author's own hymn.
  it("sets a quotation inside the author's own poetry in italics", () => {
    expect([33, 34, 35, 36].map((verse) => at("rom", 11, verse))).toEqual([
      false,
      true,
      true,
      false,
    ])
    expect([21, 22, 23].map((verse) => at("1pe", 2, verse))).toEqual([
      false,
      true,
      false,
    ])
  })
})
