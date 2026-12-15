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

  // Mt 5,3-5 in yellow, then 4 changed: 3 and 5 were still listed as «3-5»,
  // and opening it lit up 4.
  describe("a run of one colour that is cut", () => {
    const cite = (verses: number[]) => ({
      label: `Mateus 5,${verses.join(".")}`,
      link: { verseStart: verses[0] },
    })
    const run = { label: "Mateus 5,3-5", link: { verseStart: 3, verseEnd: 5 } }
    const labels = () =>
      [3, 4, 5].map(
        (n) => stored.find((m) => m.verse === n && m.color)?.colorCite?.label,
      )

    beforeEach(() =>
      marks.setColor([verse(3), verse(4), verse(5)], "yellow", run, cite),
    )

    it.each([null, "blue"] as const)(
      "cites what is left when a verse is set to %s, and the run again on undo",
      async (color) => {
        const change = await marks.setColor([verse(4)], color, cite([4]), cite)
        expect(labels()).toEqual([
          "Mateus 5,3.5",
          color ? "Mateus 5,4" : undefined,
          "Mateus 5,3.5",
        ])
        expect(marks.colorOf(verse(3))).toBe("yellow")

        await marks.undo(change)
        expect(labels()).toEqual(Array(3).fill("Mateus 5,3-5"))
        expect(marks.colorOf(verse(4))).toBe("yellow")
      },
    )

    it("stays whole when a verse of it is given the colour it has", async () => {
      const was = structuredClone(stored)
      const change = await marks.setColor([verse(4)], "yellow", cite([4]), cite)

      expect(stored).toEqual(was)
      expect(change.after).toEqual(change.before)
    })

    it("is cited again when the colour is given past its end", async () => {
      await marks.setColor([verse(5), verse(6)], "yellow", cite([5, 6]), cite)

      expect(labels()).toEqual(["Mateus 5,3.4", "Mateus 5,3.4", "Mateus 5,5.6"])
    })

    it("leaves runs it takes nothing from as they are", async () => {
      await marks.setColor([verse(7)], "yellow", cite([7]), cite)

      expect(labels()).toEqual(Array(3).fill("Mateus 5,3-5"))
    })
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

  describe("notes", () => {
    const cite = { label: "Mateus 5,9", link: { verseStart: 9 } }
    const noteOf = (n: number) => stored.find((m) => m.verse === n)?.note

    it("saves a note on a verse, over a range, and reads it back", async () => {
      expect(await marks.setNote(verse(3), "Paz", cite, 5)).toBe(true)

      expect(marks.noteOf(verse(3))).toMatchObject({ text: "Paz", to: 5, cite })
      expect(marks.noteOf(verse(4))).toBeUndefined()
      expect(marks.all().map((m) => m.verse)).toEqual([9, 3])
    })

    // `to` on the verse itself would say the note runs over one verse.
    it("keeps no range for a note over one verse", async () => {
      await marks.setNote(verse(3), "Paz", cite, 3)

      expect(marks.noteOf(verse(3))?.to).toBeUndefined()
    })

    // A note written on a coloured verse replaced its colour.
    it("keeps the colour of a verse given a note", async () => {
      await marks.setNote(verse(9), "Paz", cite)

      expect(marks.colorOf(verse(9))).toBe("blue")
      expect(marks.noteOf(verse(9))?.text).toBe("Paz")
    })

    // Emptying the field is how a note is taken away: the colour stays.
    it("takes a note away with empty text, keeping the colour", async () => {
      await marks.setNote(verse(9), "Paz", cite)
      await marks.setNote(verse(9), "  ", cite)

      expect(marks.noteOf(verse(9))).toBeUndefined()
      expect(marks.colorOf(verse(9))).toBe("blue")
    })

    // Desfazer put the deleted note over one written since.
    it("puts a deleted note back only while the verse has none", async () => {
      await marks.setNote(verse(3), "Primeira", cite, 5)
      await marks.setNote(verse(3), "", cite, 5)
      await marks.putNoteBack(verse(3), "Primeira", cite, 5)
      expect(marks.noteOf(verse(3))).toMatchObject({ text: "Primeira", to: 5 })

      await marks.setNote(verse(3), "", cite, 5)
      // Still being written as the undo is tapped.
      const writing = marks.setNote(verse(3), "Escrita depois", cite)
      await marks.putNoteBack(verse(3), "Primeira", cite, 5)
      await writing
      expect(marks.noteOf(verse(3))?.text).toBe("Escrita depois")
    })

    // A record with neither colour nor note is clutter in «As minhas notas».
    it("drops a verse left with neither colour nor note", async () => {
      await marks.setNote(verse(3), "Paz", cite)
      await marks.setNote(verse(3), "", cite)
      expect(stored.map((m) => m.verse)).toEqual([9])

      await marks.setNote(verse(9), "Paz", cite)
      await marks.setColor([verse(9)], null)
      await marks.setNote(verse(9), "", cite)
      expect(stored).toEqual([])
    })

    // «Sem cor» took the note with the colour.
    it("keeps a note when its colour is taken away", async () => {
      await marks.setNote(verse(9), "Paz", cite)
      await marks.setColor([verse(9)], null)

      expect(marks.colorOf(verse(9))).toBeUndefined()
      expect(noteOf(9)?.text).toBe("Paz")
    })

    // Desfazer of «Sem cor» wrote the verse back as it was, or dropped the note.
    it("keeps the note through «Sem cor» and its Desfazer", async () => {
      await marks.setNote(verse(9), "Paz", cite)
      const change = await marks.setColor([verse(9)], null)
      await marks.undo(change)

      expect(marks.colorOf(verse(9))).toBe("blue")
      expect(noteOf(9)?.text).toBe("Paz")
    })

    // «Sem cor», then the note emptied: Desfazer brought both back.
    it("does not bring back a note deleted since the colour change it undoes", async () => {
      await marks.setNote(verse(9), "Paz", cite)
      const cleared = await marks.setColor([verse(9)], null)
      await marks.setNote(verse(9), "", cite)
      await marks.undo(cleared)

      expect(marks.colorOf(verse(9))).toBe("blue")
      expect(marks.noteOf(verse(9))).toBeUndefined()
    })

    // Written after the colour change, the note is newer than what the undo
    // remembers: undoing the colour must not take it away.
    it("keeps a note written after a colour change that is undone", async () => {
      const change = await marks.setColor([verse(9), verse(8)], "purple")
      await marks.setNote(verse(9), "Depois", cite)
      await marks.setNote(verse(8), "Também", cite)
      await marks.undo(change)

      expect(marks.colorOf(verse(9))).toBe("blue")
      expect(noteOf(9)?.text).toBe("Depois")
      // The verse had no colour before: it stays, for its note.
      expect(marks.colorOf(verse(8))).toBeUndefined()
      expect(noteOf(8)?.text).toBe("Também")
    })

    it("lets the verses coloured, and left with no note, go on undo", async () => {
      const change = await marks.setColor([verse(8)], "yellow")
      await marks.undo(change)

      expect(stored.map((m) => m.verse)).toEqual([9])
    })

    // The colour changes only colour fields: a note's text and range stay.
    it("keeps a note, and its range, when its verse is coloured", async () => {
      await marks.setNote(verse(8), "Paz", cite, 9)
      await marks.setColor([verse(8)], "orange", cite)

      expect(marks.colorOf(verse(8))).toBe("orange")
      expect(marks.noteOf(verse(8))).toMatchObject({ text: "Paz", to: 9 })
    })

    // A private window has no IndexedDB: the note lasts for the visit.
    it("says a note is not kept on the device without IndexedDB", async () => {
      db.update.mockResolvedValue(null)

      expect(await marks.setNote(verse(3), "Paz", cite)).toBe(false)
      expect(marks.noteOf(verse(3))?.text).toBe("Paz")
    })
  })

  it("knows the colour given last, yellow before any", async () => {
    expect(marks.lastColor()).toBe("blue")
    await marks.setColor([verse(3)], "purple")
    expect(marks.lastColor()).toBe("purple")
    await marks.setColor([verse(3), verse(9)], null)
    expect(marks.lastColor()).toBe("yellow")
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
