import { of, Subject, throwError } from "rxjs"
import {
  CHAPTERS_AT_ONCE,
  type ChapterVerses,
  chapterVerses,
  excerpt,
  type MyNotesEntry,
  mergedRows,
  textOf,
} from "./notes-entries"

const chapter = (number: number) =>
  of({
    bookId: "sir",
    number,
    verses: [1, 2].map((verse) => ({
      bookId: "sir",
      chapterNumber: number,
      number: verse,
      verseLabel: String(verse),
      text: [{ type: "text", text: `${number},${verse}` }],
    })) as Verse[],
  } as Chapter)

describe("mergedRows", () => {
  const entry = (chapter: number, kind: "note" | "color"): MyNotesEntry => ({
    key: `${kind} ${chapter}`,
    bookId: "sir",
    chapter,
    verses: [1],
    label: "Sirácida 1,1",
    link: ["/", "sir", String(chapter)],
    updated: chapter,
    ...(kind === "note"
      ? { note: "Paz" }
      : { color: { id: "blue", name: "Azul", swatch: "#3d8bfd" } }),
  })

  it("joins a note and a highlight of one passage", () => {
    const rows = mergedRows([entry(1, "note"), entry(1, "color")])

    expect(rows).toHaveLength(1)
    expect(rows[0].note).toBe("Paz")
    expect(rows[0].color?.id).toBe("blue")
  })

  // A restored file can hold the same label in two chapters.
  it("keeps apart a note and a highlight of the same label in different chapters", () => {
    const rows = mergedRows([entry(1, "note"), entry(2, "color")])

    expect(rows).toHaveLength(2)
    expect(rows.map((row) => row.chapter)).toEqual([1, 2])
  })
})

describe("chapterVerses", () => {
  const load = (getChapter: Parameters<typeof chapterVerses>[0]) => {
    const wanted = new Subject<{ bookId: string; chapter: number }>()
    let loaded: ChapterVerses = new Map()
    wanted.pipe(chapterVerses(getChapter)).subscribe((all) => {
      loaded = all
    })
    return {
      ask: (n: number) => wanted.next({ bookId: "sir", chapter: n }),
      loaded: () => loaded,
    }
  }

  it("asks once for each chapter, a few at a time, and gives a failed one no verses", () => {
    const getChapter = vi.fn((_: string, n: number) =>
      n === 2 ? throwError(() => new Error("offline")) : chapter(n),
    )
    const { ask, loaded } = load(getChapter)
    for (const n of [1, 2, 1, 2, 3]) ask(n)

    expect(getChapter).toHaveBeenCalledTimes(3)
    expect([...loaded()].map(([key, { size }]) => [key, size])).toEqual([
      ["sir 1", 2],
      ["sir 2", 0],
      ["sir 3", 2],
    ])

    const waiting = vi.fn(() => new Subject<Chapter>())
    const held = load(waiting)
    for (let n = 1; n <= CHAPTERS_AT_ONCE + 2; n++) held.ask(n)
    expect(waiting).toHaveBeenCalledTimes(CHAPTERS_AT_ONCE)
  })

  it("gives a row's verses in order, each once", () => {
    const { ask, loaded } = load((_, n) => chapter(n))
    ask(4)

    expect(
      textOf({ bookId: "sir", chapter: 4, verses: [2, 1, 2] }, loaded()),
    ).toBe("4,1 4,2")
    expect(textOf({ bookId: "sir", chapter: 9, verses: [1] }, loaded())).toBe(
      "",
    )
  })
})

describe("excerpt", () => {
  it("cuts at a word with «…», and leaves a short text whole", () => {
    expect(excerpt("Deus é amor", 11)).toBe("Deus é amor")
    expect(excerpt("Deus é amor, e quem", 13)).toBe("Deus é amor…")
    expect(excerpt("Deus é amor", 6)).toBe("Deus é…")
    expect(excerpt("a".repeat(300)).length).toBe(201)
  })
})
