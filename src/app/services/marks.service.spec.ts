import { PLATFORM_ID } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { createSpyObj, type SpyObj } from "../testing/spy-obj"
import { DatabaseService } from "./database.service"
import { MARKS_CHANNEL, type Mark, MarksService } from "./marks.service"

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
    const change = await marks.setColor([verse(8), verse(9)], null)

    expect(marks.colorOf(verse(9))).toBeUndefined()
    expect(stored).toEqual([])

    await marks.undo(change)
    expect(marks.colorOf(verse(9))).toBe("blue")
    expect(marks.colorOf(verse(8))).toBeUndefined()
  })

  // «Sem cor» while the colour before was still being saved: the undo read
  // the marks shown, not the ones stored, and lost that colour.
  it("undoes against the marks as stored, after a save still pending", async () => {
    let finish: () => void = () => {}
    const update = db.update.getMockImplementation()
    db.update.mockImplementationOnce(
      (...args: Parameters<DatabaseService["update"]>) =>
        new Promise((resolve) => {
          finish = () => resolve(update?.(...args) as never)
        }),
    )
    const coloured = marks.setColor([verse(3)], "yellow")
    const cleared = marks.setColor([verse(3), verse(9)], null)
    // The first save has reached the store, and waits there.
    await vi.waitFor(() => expect(db.update).toHaveBeenCalledTimes(1))
    finish()
    await coloured
    const { before } = await cleared

    expect(before.map((m) => [m.verse, m.color])).toEqual([
      [9, "blue"],
      [3, "yellow"],
    ])
  })

  // The store couldn't be read: no colours, and new ones still save.
  it("starts empty when the marks can't be read", async () => {
    vi.spyOn(console, "error").mockReturnValue(undefined)
    db.getAll.mockRejectedValue(new Error("blocked"))
    TestBed.resetTestingModule()
    TestBed.configureTestingModule({
      providers: [{ provide: DatabaseService, useValue: db }],
    })
    const fresh = TestBed.inject(MarksService)
    await vi.waitFor(() => expect(console.error).toHaveBeenCalled())
    expect(fresh.colorOf(verse(9))).toBeUndefined()

    await fresh.setColor([verse(4)], "orange")
    expect(fresh.colorOf(verse(4))).toBe("orange")
  })

  // Desfazer after a colour picked since: it put the old one back over it.
  it("undoes only verses still as the change left them", async () => {
    await marks.setColor([verse(8)], "yellow")
    const cleared = await marks.setColor([verse(8), verse(9)], null)
    await marks.setColor([verse(9)], "orange")

    await marks.undo(cleared)
    expect(marks.colorOf(verse(8))).toBe("yellow")
    expect(marks.colorOf(verse(9))).toBe("orange")
  })

  // A colour over another, then Desfazer: the one before comes back.
  it("undoes a colour given over another", async () => {
    const recoloured = await marks.setColor([verse(9)], "purple")
    expect(marks.colorOf(verse(9))).toBe("purple")

    await marks.undo(recoloured)
    expect(marks.colorOf(verse(9))).toBe("blue")
  })

  // Picking the same colour again stamped the verse anew: the Desfazer still
  // showing took it for a later change and did nothing.
  it("still undoes a colour after the same one is picked again", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(100)
    const change = await marks.setColor([verse(9)], "purple")
    clock.mockReturnValue(200)
    await marks.setColor([verse(9), verse(10)], "purple")

    await marks.undo(change)
    expect(marks.colorOf(verse(9))).toBe("blue")
    expect(marks.colorOf(verse(10))).toBe("purple")
  })

  it("leaves a verse recoloured after the change it undoes", async () => {
    const recoloured = await marks.setColor([verse(9)], "purple")
    // Date.now() may repeat within a test: a later save is told apart by it.
    await new Promise((resolve) => setTimeout(resolve, 2))
    await marks.setColor([verse(9)], "yellow")

    await marks.undo(recoloured)
    expect(marks.colorOf(verse(9))).toBe("yellow")
  })

  // The prerender has no IndexedDB and no reader's marks to show.
  it("reads nothing while prerendering", () => {
    db.getAll.mockClear()
    TestBed.resetTestingModule()
    TestBed.configureTestingModule({
      providers: [
        { provide: DatabaseService, useValue: db },
        { provide: PLATFORM_ID, useValue: "server" },
      ],
    })
    TestBed.inject(MarksService)

    expect(db.getAll).not.toHaveBeenCalled()
  })

  // A private window has no IndexedDB: the colours last for the visit.
  it("keeps them for the visit without IndexedDB", async () => {
    db.update.mockResolvedValue(null)
    await marks.setColor([verse(3)], "purple")

    expect(marks.colorOf(verse(3))).toBe("purple")
  })

  // A second tab never saw a colour given in the first.
  describe("with another tab open", () => {
    let otherTab: BroadcastChannel

    beforeEach(() => {
      otherTab = new BroadcastChannel(MARKS_CHANNEL)
    })

    afterEach(() => otherTab.close())

    it("shows what the other tab stored", async () => {
      stored = [
        { bookId: "mat", chapter: 5, verse: 3, color: "orange", updated: 9 },
      ]
      otherTab.postMessage("changed")

      await vi.waitFor(() => expect(marks.colorOf(verse(3))).toBe("orange"))
      expect(marks.colorOf(verse(9))).toBeUndefined()
    })

    it("tells the other tab of a change it stored", async () => {
      const heard = new Promise((resolve) => {
        otherTab.onmessage = resolve
      })
      await marks.setColor([verse(3)], "purple")
      await expect(heard).resolves.toBeDefined()
    })
  })
})
