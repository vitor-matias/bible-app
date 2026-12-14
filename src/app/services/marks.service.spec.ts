import { TestBed } from "@angular/core/testing"
import { createSpyObj, type SpyObj } from "../testing/spy-obj"
import { DatabaseService } from "./database.service"
import { type Mark, MarksService } from "./marks.service"

describe("MarksService", () => {
  let db: SpyObj<DatabaseService>
  /** What the fake store holds; `update` applies each change to it. */
  let stored: Mark[]
  let marks: MarksService
  const verse = (number: number, chapterNumber = 5) =>
    ({
      bookId: "mat",
      chapterNumber,
      number,
      verseLabel: String(number),
      text: [],
    }) as Verse

  beforeEach(async () => {
    stored = [
      { bookId: "mat", chapter: 5, verse: 9, color: "blue", updated: 1 },
    ]
    const spy = createSpyObj("DatabaseService", ["getAll", "update"])
    spy.getAll.mockImplementation(() => Promise.resolve([...stored]))
    spy.update.mockImplementation(
      async (_store: string, _key: unknown, change: (m: Mark[]) => Mark[]) => {
        stored = change([...stored])
        return [...stored]
      },
    )
    db = spy as unknown as SpyObj<DatabaseService>
    TestBed.configureTestingModule({
      providers: [{ provide: DatabaseService, useValue: db }],
    })
    marks = TestBed.inject(MarksService)
    await Promise.resolve()
  })

  it("shows the highlights stored", () => {
    expect(marks.colorOf(verse(9))).toBe("blue")
    expect(marks.colorOf(verse(9, 6))).toBeUndefined()
  })

  it("highlights the verses, over any colour they had", async () => {
    await marks.setColor([verse(8), verse(9)], "yellow")

    expect(marks.colorOf(verse(8))).toBe("yellow")
    expect(marks.colorOf(verse(9))).toBe("yellow")
    expect(stored.map((m) => [m.verse, m.color])).toEqual([
      [8, "yellow"],
      [9, "yellow"],
    ])
  })

  // «Sem cor», then Desfazer: the colour comes back.
  it("takes a highlight away, and puts it back", async () => {
    const before = await marks.setColor([verse(8), verse(9)], null)

    expect(marks.colorOf(verse(9))).toBeUndefined()
    expect(stored).toEqual([])

    await marks.restore([verse(8), verse(9)], before)
    expect(marks.colorOf(verse(9))).toBe("blue")
    expect(marks.colorOf(verse(8))).toBeUndefined()
  })

  // A private window has no IndexedDB: the colours last for the visit.
  it("keeps them for the visit without IndexedDB", async () => {
    db.update.mockResolvedValue(null)
    await marks.setColor([verse(3)], "purple")

    expect(marks.colorOf(verse(3))).toBe("purple")
  })
})
