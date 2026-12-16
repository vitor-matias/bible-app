import {
  nextSelection,
  selectionTitle,
  selectionVerses,
  verseLabel,
  verseName,
} from "./verse-selection"

function verse(number: number, numberLabel?: string): Verse {
  return {
    bookId: "mat",
    chapterNumber: 5,
    number,
    verseLabel: String(number),
    numberLabel,
    text: [{ type: "text", text: `v${number}` }],
  }
}

describe("verse selection", () => {
  const chapter = Array.from({ length: 12 }, (_, i) => verse(i + 1))
  const [v1, v2, v3, , v5, , v7, , , , , v12] = chapter

  it("chooses the verse tapped first", () => {
    expect(nextSelection(chapter, [], v3)).toEqual([v3])
  })

  // Tiago's 3 to 12: two taps, not ten.
  it("takes the verses between with a second tap, either way", () => {
    expect(nextSelection(chapter, [v3], v12)).toEqual(chapter.slice(2))
    expect(nextSelection(chapter, [v5], v2)).toEqual(chapter.slice(1, 5))
  })

  it("lets a chosen verse go when tapped again", () => {
    expect(nextSelection(chapter, [v3], v3)).toEqual([])
    expect(nextSelection(chapter, [v1, v2, v3], v2)).toEqual([v1, v3])
  })

  it("adds one verse, in the chapter's order, once two are chosen", () => {
    expect(nextSelection(chapter, [v5, v7], v1)).toEqual([v1, v5, v7])
  })

  it("cites runs with a hyphen and gaps with a full stop", () => {
    expect(selectionVerses(chapter, [v3])).toBe("3")
    expect(selectionVerses(chapter, [v3, chapter[3], v5, v7])).toBe("3-5.7")
    expect(selectionVerses(chapter, [v1, v12])).toBe("1.12")
  })

  // Zechariah 3 prints "8-9" as one verse, followed by 10.
  it("cites a run from a merged verse by its first and last numbers", () => {
    const merged = [verse(1), verse(2, "8-9"), verse(3, "10"), verse(4, "11")]

    expect(selectionVerses(merged, [merged[1], merged[2]])).toBe("8-10")
    expect(selectionVerses(merged, [merged[0], merged[1]])).toBe("1-9")
    expect(selectionVerses(merged, [merged[1]])).toBe("8-9")
  })

  // Zc 3 reads 9a, 8, 9b, 10, its verses stored in that order: "9a-10"
  // named a range that left 8 out.
  it("cites a run from its lowest printed number to its highest", () => {
    const zc = [verse(8, "9a"), verse(9, "8"), verse(10, "9b"), verse(11, "10")]

    expect(selectionVerses(zc, zc)).toBe("8-10")
    expect(selectionVerses(zc, [zc[0]])).toBe("9a")
  })

  // Ester 1's addition A is stored as its verses 1-17, ahead of the
  // chapter's own: "17-1" read as a range backwards.
  it("cites verses numbered apart with their letter, apart from the chapter's", () => {
    const addition = (n: number) => ({
      ...verse(n),
      bookId: "est",
      chapterNumber: 1,
      supplement: true,
    })
    const own = { ...verse(18, "1"), bookId: "est", chapterNumber: 1 }
    const est = [addition(16), addition(17), own]

    expect(selectionVerses(est, est)).toBe("A16-17.1")
    expect(selectionVerses(est, [est[1]])).toBe("A17")
  })

  // An addition mid-chapter, stored between the chapter's own verses with a
  // digit for its label (Est 3's B, printed after verse 13): "7-14" named
  // another passage, a lone B3 the chapter's own verse 3.
  it("keeps an addition's letter where it sits between the chapter's verses", () => {
    const b = (key: number, printed: string) => ({
      ...verse(key, printed),
      bookId: "est",
      chapterNumber: 3,
      supplement: true,
    })
    const own = (key: number, printed: string) => ({
      ...verse(key, printed),
      bookId: "est",
      chapterNumber: 3,
    })
    const est3 = [own(13, "13"), b(14, "1"), b(20, "7"), own(21, "14")]

    expect(selectionVerses(est3, [est3[2], est3[3]])).toBe("B7.14")
    expect(selectionVerses(est3, [est3[1]])).toBe("B1")
  })

  // As the data has it: Zc 3 stores its 9a under key 8.
  // Ester 1's addition A and the chapter's own verses both read
  // "Versículo 1…17" to a screen reader.
  it("names a verse for a screen reader, with an addition's letter", () => {
    const a1 = {
      ...verse(1),
      bookId: "est",
      chapterNumber: 1,
      supplement: true,
    }
    expect(verseName(a1)).toBe("Versículo A1")
    expect(verseName(verse(3))).toBe("Versículo 3")
  })

  it("names a verse as printed", () => {
    expect(verseLabel(verse(8, "9a"))).toBe("9a")
    expect(verseLabel(v3)).toBe("3")
  })

  it("counts the verses in the title", () => {
    expect(selectionTitle(1)).toBe("1 versículo")
    expect(selectionTitle(3)).toBe("3 versículos")
  })
})
