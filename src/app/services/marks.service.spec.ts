import { PLATFORM_ID } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { createSpyObj, type SpyObj } from "../testing/spy-obj"
import { AnalyticsService } from "./analytics.service"
import { DatabaseService } from "./database.service"
import {
  hasNewer,
  MARKS_CHANNEL,
  MAX_NOTE,
  MAX_TITLE,
  type Mark,
  MarksService,
  mergeMarks,
  restoreMarks,
} from "./marks.service"
import { NativeChromeService } from "./native-chrome.service"
import { checkMarks } from "./notes-backup.service"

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

    // Another device merges by time: at their old one, its «3-5» stayed.
    it("has another device cite what is left too", async () => {
      const other = structuredClone(stored)
      await marks.setColor([verse(4)], null, undefined, cite)

      const label = (m: Mark) => [m.verse, m.colorCite?.label]
      const merged = mergeMarks(other, stored).filter((m) => m.color)
      expect(merged.map(label).slice(-2)).toEqual([
        [3, "Mateus 5,3.5"],
        [5, "Mateus 5,3.5"],
      ])
      expect(hasNewer(stored, other)).toBe(true)
    })

    it("has another device cite a run coloured again past its end", async () => {
      const other = structuredClone(stored)
      await marks.setColor([verse(5), verse(6)], "yellow", cite([5, 6]), cite)

      const merged = mergeMarks(other, stored)
      expect(merged.find((m) => m.verse === 5)?.colorCite?.label).toBe(
        "Mateus 5,5.6",
      )
    })

    it("still knows the colour given last, however the marks are ordered", async () => {
      await marks.setColor([verse(4)], "blue", cite([4]), cite)

      const blue = stored.find((m) => m.verse === 4)?.updated ?? 0
      for (const n of [3, 5]) {
        expect(stored.find((m) => m.verse === n)?.updated).toBeLessThan(blue)
      }
    })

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

  // Undone, it was stamped as if a colour had been taken from it, and beat
  // the one another device had given it meanwhile.
  it("does not stamp a verse «Sem cor» left as it was, on undo", async () => {
    await marks.merge([
      {
        bookId: "mat",
        chapter: 5,
        verse: 4,
        note: {
          text: "Nota",
          cite: { label: "Mateus 5,4", link: { verseStart: 4 } },
          updated: 10,
        },
      },
    ])
    const change = await marks.setColor([verse(4), verse(9)], null)
    await marks.undo(change)

    expect(marks.colorOf(verse(9))).toBe("blue")
    expect(stored.find((m) => m.verse === 4)?.updated).toBeUndefined()
  })

  // «Sem cor», then Desfazer: the colour comes back.
  it("takes a highlight away, and puts it back", async () => {
    const change = await marks.setColor([verse(8), verse(9)], null)

    expect(marks.colorOf(verse(9))).toBeUndefined()
    // Kept as when it went, so an older copy doesn't bring it back.
    expect(stored.map((m) => [m.verse, m.color, typeof m.updated])).toEqual([
      [9, undefined, "number"],
    ])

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

  it("leaves a verse recoloured after the change it undoes", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(100)
    const recoloured = await marks.setColor([verse(9)], "purple")
    clock.mockReturnValue(200)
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

    it("counts a note made and one taken away, not each save", async () => {
      const track = vi.spyOn(TestBed.inject(AnalyticsService), "track")
      await marks.setNote(verse(3), "Pa", cite)
      await marks.setNote(verse(3), "Paz", cite)
      await marks.setNote(verse(3), "", cite)
      // Desfazer's return is not a new note.
      await marks.putNoteBack(verse(3), "Paz", cite)

      expect(track.mock.calls).toEqual([["note_create"], ["note_delete"]])
    })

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

    // A record with neither colour nor note is clutter in «As minhas notas».
    // A deletion is remembered, as its time only: a copy taken before it,
    // restored or synced, brought the note back.
    it("keeps only when a note was taken away", async () => {
      await marks.setNote(verse(3), "Paz", cite)
      await marks.setNote(verse(3), "", cite)
      const gone = stored.find((m) => m.verse === 3)
      expect(gone?.note).toBeUndefined()
      expect(gone?.noteCleared).toEqual(expect.any(Number))
      expect(marks.noteOf(verse(3))).toBeUndefined()

      // Nothing to remember for a verse that never had a note.
      await marks.setNote(verse(4), "", cite)
      expect(stored.some((m) => m.verse === 4)).toBe(false)
    })

    // Otherwise the backup rejects the mark, and other devices drop it.
    it("cuts a note at the longest one kept, which survives a backup", async () => {
      await marks.setNote(verse(4), "x".repeat(MAX_NOTE + 50), cite)

      expect(marks.noteOf(verse(4))?.text).toHaveLength(MAX_NOTE)
      const copy = JSON.parse(JSON.stringify(stored)) as Mark[]
      const back = checkMarks(copy, new Set(["mat"]))
      expect(back.find((m) => m.verse === 4)?.note?.text).toHaveLength(MAX_NOTE)
    })

    // A copy from a device whose clock runs ahead: the deletion, and an
    // edit, must still be later than what they replace.
    describe("against a time ahead of this clock", () => {
      const ahead = Date.now() + 3_600_000
      const aheadMark = (extra: Partial<Mark>): Mark => ({
        bookId: "mat",
        chapter: 5,
        verse: 4,
        ...extra,
      })
      const written = (updated: number) => ({ text: "Paz", cite, updated })

      it("takes a note away later than the note", async () => {
        await marks.merge([aheadMark({ note: written(ahead) })])
        await marks.setNote(verse(4), "", cite)

        expect(stored.find((m) => m.verse === 4)?.noteCleared).toBeGreaterThan(
          ahead,
        )
      })

      it("rewrites a note later than the note", async () => {
        await marks.merge([aheadMark({ note: written(ahead) })])
        await marks.setNote(verse(4), "Outra", cite)

        expect(noteOf(4)?.updated).toBeGreaterThan(ahead)
      })

      it("removes a colour, and undoes it, later than the colour", async () => {
        await marks.merge([
          aheadMark({ color: "blue", updated: ahead, colorCite: cite }),
        ])
        const change = await marks.setColor([verse(4)], null)
        const removed = stored.find((m) => m.verse === 4)?.updated ?? 0
        expect(removed).toBeGreaterThan(ahead)

        await marks.undo(change)
        expect(stored.find((m) => m.verse === 4)?.updated).toBeGreaterThan(
          removed,
        )
        expect(marks.colorOf(verse(4))).toBe("blue")
      })

      it("colours a verse later than its old colour", async () => {
        await marks.merge([aheadMark({ color: "blue", updated: ahead })])
        await marks.setColor([verse(4)], "orange")

        expect(stored.find((m) => m.verse === 4)?.updated).toBeGreaterThan(
          ahead,
        )
      })
    })

    it("leaves no record when «Sem cor» meets a verse with no colour", async () => {
      await marks.setColor([verse(4)], null)
      expect(stored.some((m) => m.verse === 4)).toBe(false)

      await marks.setNote(verse(5), "Paz", cite)
      await marks.setColor([verse(5)], null)
      expect(stored.find((m) => m.verse === 5)?.updated).toBeUndefined()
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

    // The undo is stamped now: a copy from before it mustn't overrule it.
    it("leaves an undone colour with no colour, stamped as undone", async () => {
      const before = Date.now()
      const change = await marks.setColor([verse(8)], "yellow")
      await marks.undo(change)

      const eight = stored.find((m) => m.verse === 8)
      expect(eight?.color).toBeUndefined()
      expect(eight?.updated).toBeGreaterThanOrEqual(before)
      expect(marks.colorOf(verse(8))).toBeUndefined()
    })

    // The colour changes only colour fields: a note's text and range stay.
    it("keeps a note, and its range, when its verse is coloured", async () => {
      await marks.setNote(verse(8), "Paz", cite, 9)
      await marks.setColor([verse(8)], "orange", cite)

      expect(marks.colorOf(verse(8))).toBe("orange")
      expect(marks.noteOf(verse(8))).toMatchObject({ text: "Paz", to: 9 })
    })

    describe("titles", () => {
      it("writes a trimmed title and cuts a long one", async () => {
        await marks.setNote(
          verse(3),
          "Paz",
          cite,
          undefined,
          "  Bem-aventuranças ",
        )
        expect(noteOf(3)?.title).toBe("Bem-aventuranças")

        await marks.setNote(verse(4), "Paz", cite, undefined, "t".repeat(500))
        expect(noteOf(4)?.title).toHaveLength(MAX_TITLE)
      })

      // The apps' note sheets know no titles: saving through them must not lose it.
      it("keeps the title when a caller does not pass one", async () => {
        await marks.setNote(verse(3), "Paz", cite, undefined, "Título")
        await marks.setNote(verse(3), "Paz e bem", cite)

        expect(noteOf(3)).toMatchObject({ text: "Paz e bem", title: "Título" })
      })

      it("leaves the title out when empty, and takes it away with ''", async () => {
        await marks.setNote(verse(3), "Paz", cite, undefined, "   ")
        expect(noteOf(3)).not.toHaveProperty("title")

        await marks.setNote(verse(3), "Paz", cite, undefined, "Título")
        await marks.setNote(verse(3), "Paz", cite, undefined, "")
        expect(noteOf(3)).not.toHaveProperty("title")
      })

      // A title is kept by merge and restore as part of its note.
      it("survives a merge and a restore", async () => {
        await marks.setNote(verse(3), "Paz", cite, undefined, "Título")
        const copy = JSON.parse(JSON.stringify(stored)) as Mark[]

        const titleOf = (m: Mark[]) => m.find((x) => x.verse === 3)?.note?.title
        expect(titleOf(mergeMarks([], copy))).toBe("Título")
        expect(titleOf(restoreMarks([], copy))).toBe("Título")
      })
    })

    describe("notesIn", () => {
      it("lists the chapter's notes in verse order, without deletions", async () => {
        await marks.setNote(verse(9), "Nove", cite)
        await marks.setNote(verse(3), "Três", cite)
        await marks.setNote(verse(4), "Quatro", cite)
        await marks.setNote(verse(4), "", cite)
        await marks.setNote(verse(2, 6), "Outro capítulo", cite)

        expect(marks.notesIn("mat", 5).map((m) => m.verse)).toEqual([3, 9])
        expect(marks.notesIn("mat", 7)).toEqual([])
      })
    })

    describe("searchNotes", () => {
      const label = (l: string) => ({ label: l, link: { verseStart: 1 } })

      it("finds by text, title or citation, ignoring case and accents, newest first", async () => {
        const at = (
          n: number,
          text: string,
          l: string,
          title?: string,
          updated = Date.now() - 1000 + n,
        ): Mark => ({
          bookId: "mat",
          chapter: 5,
          verse: n,
          note: { text, ...(title ? { title } : {}), cite: label(l), updated },
        })
        await marks.merge([
          at(1, "Misericórdia", "Mateus 5,1"),
          at(2, "x", "Mateus 5,2", "MISERICORDIA"),
          at(3, "y", "Misericórdia 5,3"),
          at(4, "nada", "Mateus 5,4"),
        ])

        const found = marks.searchNotes("misericordia")

        expect(found.map((m) => m.verse)).toEqual([3, 2, 1])
        expect(marks.searchNotes("   ")).toEqual([])
      })

      it("needs every word, and ignores notes taken away", async () => {
        await marks.setNote(verse(1), "paz na terra", label("Mt 5,1"))
        await marks.setNote(verse(2), "paz no mar", label("Mt 5,2"))
        await marks.setNote(verse(2), "", label("Mt 5,2"))

        // One word found and another not is no match.
        expect(marks.searchNotes("paz deserto")).toEqual([])
        expect(marks.searchNotes("paz terra").map((m) => m.verse)).toEqual([1])
        expect(marks.searchNotes("paz").map((m) => m.verse)).toEqual([1])
      })
    })

    // The study box saves on blur even when nothing was typed.
    describe("saving what is already stored", () => {
      it("changes nothing and stamps nothing", async () => {
        await marks.setNote(verse(3), "Paz", cite, 5, "Título")
        const first = noteOf(3)
        await new Promise((r) => setTimeout(r, 5))

        await marks.setNote(verse(3), "Paz", cite, 5, "Título")
        await marks.setNote(verse(3), "Paz", cite, 5)

        expect(noteOf(3)).toEqual(first)
      })

      // Each field alone is a change: saved, not taken for a repeat.
      it.each([
        ["title", [3, undefined, "Outro"]],
        ["range", [3, 6, "Título"]],
        [
          "citation",
          [3, 5, "Título", { label: "Outra", link: { verseStart: 3 } }],
        ],
      ] as const)(
        "stores a change of only the %s",
        async (_f, [, to, title, cited]) => {
          await marks.setNote(verse(3), "Paz", cite, 5, "Título")
          await new Promise((r) => setTimeout(r, 5))
          const first = noteOf(3)

          await marks.setNote(verse(3), "Paz", cited ?? cite, to ?? 5, title)

          expect(noteOf(3)?.updated).toBeGreaterThan(first?.updated ?? 0)
        },
      )

      it("still stamps a real edit later", async () => {
        await marks.setNote(verse(3), "Paz", cite)
        const first = noteOf(3)?.updated ?? 0

        await marks.setNote(verse(3), "Paz!", cite)

        expect(noteOf(3)?.updated).toBeGreaterThan(first)
      })
    })

    it("says nothing was lost only while the writes are kept", async () => {
      expect(marks.unsaved()).toBe(false)
      await marks.setNote(verse(3), "Paz", cite)
      expect(marks.unsaved()).toBe(false)

      db.update.mockResolvedValueOnce(null)
      await marks.setNote(verse(4), "Paz", cite)
      expect(marks.unsaved()).toBe(true)
    })

    // A later write that really is stored ends the warning.
    it("stops warning once a later save is stored, with the earlier one", async () => {
      db.update.mockRejectedValueOnce(new Error("quota"))
      await marks.setNote(verse(3), "Paz", cite).catch(() => {})
      expect(marks.unsaved()).toBe(true)

      await marks.setNote(verse(4), "Bem", cite)
      expect(marks.unsaved()).toBe(false)
      expect(noteOf(3)?.text).toBe("Paz")
      expect(stored.map((m) => m.note?.text).sort()).toEqual([
        "Bem",
        "Paz",
        undefined,
      ])
    })

    // «Não foi possível apagar a nota», and the next save took it away.
    it("does not do a refused deletion, colour or copy behind the reader's back", async () => {
      await marks.setNote(verse(3), "Paz", cite)
      const refuse = () => db.update.mockRejectedValueOnce(new Error("quota"))
      refuse()
      await expect(marks.setNote(verse(3), "", cite)).rejects.toThrow()
      refuse()
      await expect(marks.setColor([verse(3)], "purple")).rejects.toThrow()
      refuse()
      await expect(
        marks.restore([
          {
            bookId: "mat",
            chapter: 5,
            verse: 20,
            color: "blue",
            updated: Date.now() + 1000,
          },
        ]),
      ).rejects.toThrow()

      expect(marks.noteOf(verse(3))?.text).toBe("Paz")
      expect(marks.colorOf(verse(3))).toBeUndefined()
      expect(marks.colorOf(verse(20))).toBeUndefined()
      expect(marks.unsaved()).toBe(false)

      await marks.setNote(verse(4), "Bem", cite)
      expect(noteOf(3)?.text).toBe("Paz")
      expect(stored.some((m) => m.verse === 20)).toBe(false)
    })

    // A rejected write is kept for the visit, and a retry adds nothing.
    it("keeps a rejected note in memory, and a retry stores it once", async () => {
      db.update.mockRejectedValueOnce(new Error("quota"))
      await marks.setNote(verse(3), "Paz", cite).catch(() => {})
      expect(marks.noteOf(verse(3))?.text).toBe("Paz")

      await marks.setNote(verse(3), "Paz", cite)

      expect(stored.filter((m) => m.note)).toHaveLength(1)
      expect(marks.unsaved()).toBe(false)
    })

    // Counted when a save stores it: the same text again writes nothing.
    it("counts a refused note once it is stored", async () => {
      const track = vi.spyOn(TestBed.inject(AnalyticsService), "track")
      db.update.mockRejectedValueOnce(new Error("quota"))
      await marks.setNote(verse(3), "Paz", cite).catch(() => {})
      expect(track).not.toHaveBeenCalled()

      await marks.setNote(verse(3), "Paz", cite)

      expect(track.mock.calls).toEqual([["note_create"]])
    })

    it("counts nothing for a refused note taken away unstored", async () => {
      const track = vi.spyOn(TestBed.inject(AnalyticsService), "track")
      db.update.mockRejectedValueOnce(new Error("quota"))
      await marks.setNote(verse(3), "Paz", cite).catch(() => {})

      await marks.setNote(verse(3), "", cite)

      expect(track).not.toHaveBeenCalled()
    })

    // The deletion reaches the change, and the store then refuses it.
    it("counts a refused note whose deletion was refused too", async () => {
      const track = vi.spyOn(TestBed.inject(AnalyticsService), "track")
      db.update.mockRejectedValueOnce(new Error("quota"))
      await marks.setNote(verse(3), "Paz", cite).catch(() => {})
      db.update.mockImplementationOnce(async (_store, _key, change) => {
        ;(change as (m: Mark[]) => Mark[])([...stored])
        throw new Error("aborted")
      })
      await marks.setNote(verse(3), "", cite).catch(() => {})

      await marks.setColor([verse(8)], "yellow")

      expect(track.mock.calls).toEqual([["note_create"]])
    })

    // The list never loaded and the first write didn't reach the store: the
    // note there was not seen, and is not a new one.
    it("does not count a note the store already had", async () => {
      TestBed.resetTestingModule()
      const note = { text: "Antiga", cite, updated: 1 }
      stored = [{ bookId: "mat", chapter: 5, verse: 3, note }]
      db.getAll.mockRejectedValueOnce(new Error("closed"))
      vi.spyOn(console, "error").mockReturnValue(undefined)
      TestBed.configureTestingModule({
        providers: [{ provide: DatabaseService, useValue: db }],
      })
      const fresh = TestBed.inject(MarksService)
      const track = vi.spyOn(TestBed.inject(AnalyticsService), "track")
      db.update.mockRejectedValueOnce(new Error("closed"))
      await fresh.setNote(verse(3), "Nova", cite).catch(() => {})

      await fresh.setNote(verse(3), "Nova", cite)

      expect(noteOf(3)?.text).toBe("Nova")
      expect(track).not.toHaveBeenCalled()
    })

    // The list never loaded: the draft kept for the visit must come from the
    // store's records, which hold a later time than the clock.
    it("keeps a rejected note stamped past the stored one it replaces", async () => {
      const ahead = Date.now() + 1_000_000
      TestBed.resetTestingModule()
      stored = [
        {
          bookId: "mat",
          chapter: 5,
          verse: 3,
          note: { text: "Velha", cite, updated: ahead },
        },
      ]
      const spy = createSpyObj("DatabaseService", ["getAll", "update"])
      spy.getAll.mockRejectedValue(new Error("unavailable"))
      spy.update.mockImplementation(
        async (_s: string, _k: unknown, change: (m: Mark[]) => Mark[]) => {
          change([...stored])
          throw new Error("aborted")
        },
      )
      TestBed.configureTestingModule({
        providers: [{ provide: DatabaseService, useValue: spy }],
      })
      const late = TestBed.inject(MarksService)
      await Promise.resolve()

      await late.setNote(verse(3), "Nova", cite).catch(() => {})

      expect(late.noteOf(verse(3))?.updated).toBeGreaterThan(ahead)
    })

    // Another tab's message while the notes are kept for the visit only.
    it("keeps notes kept for the visit when another tab says it changed", async () => {
      db.update.mockResolvedValueOnce(null)
      await marks.setNote(verse(3), "Paz", cite)
      const other = new BroadcastChannel(MARKS_CHANNEL)
      other.postMessage("changed")
      await new Promise((r) => setTimeout(r, 50))
      other.close()

      expect(marks.noteOf(verse(3))?.text).toBe("Paz")
      expect(marks.colorOf(verse(9))).toBe("blue")
      expect(marks.unsaved()).toBe(true)
    })

    // A mark kept for the visit only is not stored by a later save of
    // another verse unless that save writes it too.
    it("keeps warning until what was kept for the visit is written too", async () => {
      db.update.mockResolvedValueOnce(null)
      await marks.setNote(verse(3), "Paz", cite)
      expect(marks.unsaved()).toBe(true)

      await marks.setNote(verse(4), "Bem", cite)

      expect(marks.unsaved()).toBe(false)
      expect(noteOf(3)?.text).toBe("Paz")
      expect(noteOf(4)?.text).toBe("Bem")
    })

    it("says a failed write was not kept", async () => {
      db.update.mockRejectedValueOnce(new Error("quota"))

      await expect(marks.setNote(verse(3), "Paz", cite)).rejects.toThrow()
      expect(marks.unsaved()).toBe(true)
    })

    // A private window has no IndexedDB: the note lasts for the visit.
    it("says a note is not kept on the device without IndexedDB", async () => {
      db.update.mockResolvedValue(null)

      expect(await marks.setNote(verse(3), "Paz", cite)).toBe(false)
      expect(marks.noteOf(verse(3))?.text).toBe("Paz")
    })
  })

  // A copy restored, or another device's, meets the marks here.
  describe("merging another copy", () => {
    const at = (verse: number, extra: Partial<Mark>): Mark => ({
      bookId: "mat",
      chapter: 5,
      verse,
      ...extra,
    })
    const note = (text: string, updated: number) => ({
      text,
      cite: { label: "Mateus 5,3", link: { verseStart: 3 } },
      updated,
    })
    const byVerse = (m: Mark[]) =>
      [...m].sort((a, b) => a.verse - b.verse).map((x) => JSON.stringify(x))

    it("adds what only the copy has, and keeps what only this one has", () => {
      const merged = mergeMarks(
        [at(1, { color: "blue", updated: 5 })],
        [at(2, { note: note("Paz", 5) })],
      )
      expect(merged.map((m) => m.verse).sort()).toEqual([1, 2])
    })

    // An old copy restored brought back every note deleted since.
    it("keeps a deletion against an older copy", () => {
      const merged = mergeMarks(
        [at(3, { noteCleared: 20, updated: 20 })],
        [at(3, { note: note("Velha", 10), color: "blue", updated: 10 })],
      )
      expect(merged[0].note).toBeUndefined()
      expect(merged[0].color).toBeUndefined()
    })

    it("lets a newer note or colour beat an older deletion", () => {
      const merged = mergeMarks(
        [at(3, { noteCleared: 10, updated: 10 })],
        [at(3, { note: note("Nova", 20), color: "purple", updated: 20 })],
      )
      expect(merged[0].note?.text).toBe("Nova")
      expect(merged[0].color).toBe("purple")
      expect(merged[0].noteCleared).toBeUndefined()
    })

    // The colour and the note each go by their own clock.
    it("takes the colour and the note from whichever copy is newer for each", () => {
      const merged = mergeMarks(
        [at(3, { color: "blue", updated: 30, note: note("Aqui", 10) })],
        [at(3, { color: "yellow", updated: 20, note: note("Lá", 40) })],
      )
      expect(merged[0].color).toBe("blue")
      expect(merged[0].note?.text).toBe("Lá")
    })

    it("gives the same marks merged twice, or the other way round", () => {
      const a = [
        at(1, { color: "blue", updated: 5 }),
        at(3, { note: note("A", 30), updated: 9 }),
      ]
      const b = [
        at(1, { noteCleared: 7, updated: 8 }),
        at(3, { note: note("B", 20), color: "orange", updated: 40 }),
        at(4, { color: "purple", updated: 1 }),
      ]
      const ab = mergeMarks(a, b)
      expect(byVerse(mergeMarks(ab, b))).toEqual(byVerse(ab))
      expect(byVerse(mergeMarks(b, a))).toEqual(byVerse(ab))
    })

    it("saves the merge and says how many verses changed", async () => {
      const changed = await marks.merge([
        { bookId: "mat", chapter: 5, verse: 9, color: "blue", updated: 1 },
        at(10, { color: "yellow", updated: 2 }),
      ])
      expect(changed).toBe(1)
      expect(marks.colorOf(verse(10))).toBe("yellow")
      expect(stored.map((m) => m.verse).sort((x, y) => x - y)).toEqual([9, 10])
    })
  })

  // «Restaurar» is asked for: what was deleted by mistake comes back.
  describe("restoring a copy", () => {
    const at = (extra: Partial<Mark>): Mark => ({
      bookId: "mat",
      chapter: 5,
      verse: 3,
      ...extra,
    })
    const note = (text: string, updated: number) => ({
      text,
      cite: { label: "Mateus 5,3", link: { verseStart: 3 } },
      updated,
    })

    // "Nada a restaurar: já tinha tudo", with the note still gone.
    it("brings back a note and a colour deleted since the copy", () => {
      const deleted = [at({ noteCleared: 20, updated: 20 })]
      const [back] = restoreMarks(deleted, [
        at({ note: note("Paz", 10), color: "blue", updated: 10 }),
      ])
      expect(back.note?.text).toBe("Paz")
      expect(back.color).toBe("blue")
      // A sync with a device that still has the deletion keeps them.
      const [synced] = mergeMarks(deleted, [back])
      expect(synced.note?.text).toBe("Paz")
      expect(synced.color).toBe("blue")
    })

    it("keeps a newer edit here, and takes a newer one from the copy", () => {
      const mine = [at({ note: note("Nova", 30), color: "blue", updated: 5 })]
      const copy = [
        at({ note: note("Velha", 10), color: "orange", updated: 9 }),
      ]
      const [merged] = restoreMarks(mine, copy)
      expect(merged.note?.text).toBe("Nova")
      expect(merged.color).toBe("orange")
    })

    it("keeps both notes when the copy's is the newer, once", async () => {
      const mine = note("A minha", 10)
      stored = [{ bookId: "mat", chapter: 5, verse: 3, note: mine }]
      TestBed.resetTestingModule()
      TestBed.configureTestingModule({
        providers: [{ provide: DatabaseService, useValue: db }],
      })
      const marks = TestBed.inject(MarksService)
      const copy = [at({ note: note("A da cópia", 20) })]

      expect(await marks.restore(copy)).toBe(1)
      expect(stored[0].note?.text).toBe("A da cópia\n\nA minha")
      expect(await marks.restore(copy)).toBe(0)
      expect(stored[0].note?.text).toBe("A da cópia\n\nA minha")
    })

    // A copy from another device, where the note had been deleted later.
    it("never takes anything away, whatever the copy had deleted", () => {
      const mine = [at({ note: note("Paz", 10), color: "blue", updated: 10 })]
      expect(
        restoreMarks(mine, [at({ noteCleared: 99, updated: 99 })]),
      ).toEqual(mine)
    })

    // A note coloured later is stored with its fields in another order than a
    // copy read back has them, and was counted as restored.
    it("counts nothing for a copy of a verse with a note and a colour", async () => {
      await marks.setNote(verse(3), "Paz", {
        label: "Mateus 5,3",
        link: { verseStart: 3 },
      })
      await marks.setColor([verse(3)], "yellow", {
        link: { verseStart: 3 },
        label: "Mateus 5,3",
      })
      const copy = JSON.parse(JSON.stringify(stored)) as Mark[]
      const reversed = copy.map(
        (m) =>
          Object.fromEntries(Object.entries(m).reverse()) as unknown as Mark,
      )

      expect(await marks.restore(reversed)).toBe(0)
    })

    // A new phone: the copy was restored before iCloud's first download.
    describe("before iCloud says what was deleted or changed", () => {
      const copy = [at({ note: note("Paz", 10), color: "blue", updated: 10 })]

      it("keeps what came back, past the older deletion", async () => {
        await marks.restore(copy)
        const gone = [at({ noteCleared: 20, updated: 20 })]
        await marks.merge(gone)

        expect(marks.noteOf(verse(3))?.text).toBe("Paz")
        expect(marks.colorOf(verse(3))).toBe("blue")
        // It wins on the other devices too.
        const [there] = mergeMarks(
          gone,
          stored.filter((m) => m.verse === 3),
        )
        expect(there.note?.text).toBe("Paz")
        expect(there.color).toBe("blue")
      })

      // The colour here was not the copy's: its deletion was undone.
      it("lets a deletion take what the copy didn't bring", async () => {
        await marks.merge([
          at({ note: note("Daqui", 10), color: "blue", updated: 10 }),
          at({ verse: 4, note: note("Daqui", 10), color: "blue", updated: 10 }),
        ])
        await marks.restore([
          at({ note: note("Paz", 11) }),
          at({ verse: 4, color: "yellow", updated: 11 }),
        ])
        await marks.merge([
          at({ noteCleared: 20, updated: 20 }),
          at({ verse: 4, noteCleared: 20, updated: 20 }),
        ])

        // Both notes, as one written now: the older deletion leaves it.
        expect(marks.noteOf(verse(3))?.text).toBe("Paz\n\nDaqui")
        expect(marks.colorOf(verse(3))).toBeUndefined()
        expect(marks.noteOf(verse(4))).toBeUndefined()
        expect(marks.colorOf(verse(4))).toBe("yellow")
      })

      // Nothing was taken from the copy, yet its restore shielded what was
      // here from a deletion made elsewhere.
      it("lets a deletion take what an older copy left as it was", async () => {
        await marks.merge([
          at({ note: note("Daqui", 100), color: "blue", updated: 100 }),
        ])
        await marks.restore([
          at({ note: note("Velha", 50), color: "yellow", updated: 50 }),
        ])
        await marks.merge([at({ noteCleared: 200, updated: 200 })])

        expect(marks.noteOf(verse(3))).toBeUndefined()
        expect(marks.colorOf(verse(3))).toBeUndefined()
      })

      it("takes a newer edit, which the copy is not the last word on", async () => {
        await marks.restore(copy)
        await marks.merge([
          at({ note: note("Nova", 20), color: "orange", updated: 20 }),
        ])

        expect(marks.noteOf(verse(3))?.text).toBe("Nova")
        expect(marks.colorOf(verse(3))).toBe("orange")
      })

      it("takes a deletion made after the restore, there or here", async () => {
        await marks.restore(copy)
        const after = Date.now() + 1000
        await marks.merge([at({ noteCleared: after, updated: after })])
        expect(marks.noteOf(verse(3))).toBeUndefined()
        expect(marks.colorOf(verse(3))).toBeUndefined()

        await marks.restore(copy)
        await marks.setColor([verse(3)], null)
        await marks.merge([at({ updated: 20 })])
        expect(marks.colorOf(verse(3))).toBeUndefined()
      })
    })

    type Written = { title?: string; text: string }
    const long = "x".repeat(MAX_NOTE - 1)
    // `want`: what is left here; `leftOut`: said as not restored.
    const cases: {
      name: string
      mine: Written
      copy: Written
      want: Written
      leftOut?: true
    }[] = [
      {
        name: "joins two texts",
        mine: { text: "Daqui" },
        copy: { text: "De lá" },
        want: { text: "De lá\n\nDaqui" },
      },
      {
        name: "joins two texts under the title both have",
        mine: { title: "Paz", text: "Daqui" },
        copy: { title: "Paz", text: "De lá" },
        want: { title: "Paz", text: "De lá\n\nDaqui" },
      },
      {
        name: "keeps this title above its text, under the newer one",
        mine: { title: "Paz", text: "Daqui" },
        copy: { title: "Pobres", text: "De lá" },
        want: { title: "Pobres", text: "De lá\n\nPaz\nDaqui" },
      },
      {
        name: "keeps this title when the copy has none",
        mine: { title: "Paz", text: "Daqui" },
        copy: { text: "De lá" },
        want: { title: "Paz", text: "De lá\n\nDaqui" },
      },
      {
        name: "takes the copy's title when this one has none",
        mine: { text: "Daqui" },
        copy: { title: "Pobres", text: "De lá" },
        want: { title: "Pobres", text: "De lá\n\nDaqui" },
      },
      {
        name: "takes a new title for the same text",
        mine: { title: "Paz", text: "Daqui" },
        copy: { title: "Pobres", text: "Daqui" },
        want: { title: "Pobres", text: "Daqui" },
      },
      {
        name: "keeps this title for the same text with none",
        mine: { title: "Paz", text: "Daqui" },
        copy: { text: "Daqui" },
        want: { title: "Paz", text: "Daqui" },
      },
      {
        name: "keeps both when the copy has it only inside a word",
        mine: { text: "fé" },
        copy: { text: "Um café" },
        want: { text: "Um café\n\nfé" },
      },
      {
        name: "keeps both when this has the copy's only inside a word",
        mine: { text: "Um café" },
        copy: { text: "fé" },
        want: { text: "fé\n\nUm café" },
      },
      {
        name: "keeps a text that holds the copy's",
        mine: { text: "Paz e bem" },
        copy: { text: "Paz" },
        want: { text: "Paz e bem" },
      },
      {
        name: "keeps a title and text when the copy is part of the text",
        mine: { title: "Paz", text: "Paz e bem" },
        copy: { text: "Paz" },
        want: { title: "Paz", text: "Paz e bem" },
      },
      {
        name: "gives a text that holds the copy's the copy's title",
        mine: { text: "Paz e bem" },
        copy: { title: "Pobres", text: "Paz" },
        want: { title: "Pobres", text: "Paz e bem" },
      },
      {
        name: "keeps both titles when this text holds the copy's",
        mine: { title: "Saudação", text: "Paz e bem" },
        copy: { title: "Pobres", text: "Paz" },
        want: { title: "Pobres", text: "Saudação\nPaz e bem" },
      },
      {
        name: "takes a text that holds this one",
        mine: { text: "Paz" },
        copy: { title: "Pobres", text: "Paz e bem" },
        want: { title: "Pobres", text: "Paz e bem" },
      },
      {
        name: "keeps this title over an untitled text that holds this one",
        mine: { title: "Paz", text: "Daqui" },
        copy: { text: "Daqui e de lá" },
        want: { title: "Paz", text: "Daqui e de lá" },
      },
      {
        name: "keeps both titles when the copy's text holds this one",
        mine: { title: "Paz", text: "Daqui" },
        copy: { title: "Pobres", text: "Daqui e de lá" },
        want: { title: "Pobres", text: "Daqui e de lá\n\nPaz\nDaqui" },
      },
      {
        name: "leaves this one when they are too long to join",
        mine: { title: "Paz", text: long },
        copy: { title: "Pobres", text: "De lá" },
        want: { title: "Paz", text: long },
        leftOut: true,
      },
      {
        name: "leaves this one when its title no longer fits above it",
        mine: { title: "Paz", text: long },
        copy: { title: "Pobres", text: "x" },
        want: { title: "Paz", text: long },
        leftOut: true,
      },
    ]

    // The words about 3-7 ended up under «3».
    it.each([
      ["joined texts", { text: "A", to: 7 }, { text: "B" }, 7],
      ["the copy reaching further", { text: "A" }, { text: "B", to: 7 }, 7],
      [
        "a new title only here",
        { title: "T", text: "A" },
        { text: "A", to: 5 },
        5,
      ],
      [
        "a text the copy's holds",
        { text: "Paz", to: 7 },
        { text: "Paz e bem" },
        7,
      ],
    ])("keeps the wider range: %s", async (_name, mine, copy, to) => {
      const before = Date.now() - 7_200_000
      await marks.merge([at({ note: { ...note("", before), ...mine } })])

      await marks.restore([
        at({ note: { ...note("", before + 3_600_000), ...copy } }),
      ])

      expect(marks.noteOf(verse(3))?.to).toBe(to)
    })

    // A copy may be dated up to a day ahead of this clock.
    describe.each([
      ["dated before now", -3_600_000],
      ["dated an hour ahead", 3_600_000],
    ])("a newer note, %s", (_when, ahead) => {
      it.each(cases)("$name", async ({ mine, copy, want, leftOut }) => {
        const now = Date.now()
        const dated = now + ahead
        const before = now - 7_200_000
        await marks.merge([at({ note: { ...note("", before), ...mine } })])
        const theirs = [at({ note: { ...note("", dated), ...copy } })]
        const written = () => {
          const { title, text } = marks.noteOf(verse(3)) ?? {}
          return { title, text }
        }
        const left = new Set<string>()

        await marks.restore(theirs, left)

        expect(written()).toEqual({ title: undefined, ...want })
        expect(left.size).toBe(leftOut ? 1 : 0)
        const updated = marks.noteOf(verse(3))?.updated
        if (leftOut) expect(updated).toBe(before)
        else if (want.text === copy.text && want.title === copy.title) {
          // The copy's own note: an edit made since elsewhere still wins.
          expect(updated).toBe(dated)
        } else expect(updated).toBeGreaterThanOrEqual(Math.max(now, dated + 1))

        expect(await marks.restore(theirs)).toBe(0)
        if (leftOut) return
        // iCloud then brings the note the copy was made of.
        expect(await marks.merge(theirs)).toBe(0)
        expect(written()).toEqual({ title: undefined, ...want })
      })
    })

    it("keeps the range of a text that holds the copy's", async () => {
      await marks.merge([at({ note: { ...note("Paz e bem", 10), to: 5 } })])
      await marks.restore([at({ note: note("Paz", 20) })])
      expect(marks.noteOf(verse(3))?.to).toBe(5)
    })

    // Each was joined to the note here and stamped alike: the older one stayed.
    for (const order of ["older first", "newer first"]) {
      it(`takes the newer of a file's two notes for a verse, ${order}`, async () => {
        const now = Date.now()
        await marks.merge([at({ note: note("Daqui", now - 3000) })])
        const two = [
          at({ note: note("Antiga", now - 2000) }),
          at({ note: note("Nova", now - 1000) }),
        ]

        await marks.restore(order === "older first" ? two : two.reverse())

        expect(marks.noteOf(verse(3))?.text).toBe("Nova\n\nDaqui")
      })
    }

    it("has nothing more to bring back the second time", async () => {
      const copy = [at({ note: note("Paz", 10) })]
      expect(await marks.restore(copy)).toBe(1)
      expect(await marks.restore(copy)).toBe(0)
      expect(marks.noteOf(verse(3))?.text).toBe("Paz")
    })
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

// The study box shows its field at once, and the store loads a moment later.
describe("MarksService before the marks are loaded", () => {
  const cite = { label: "Mateus 5,9", link: { verseStart: 9 } }
  const verse = {
    bookId: "mat",
    chapterNumber: 5,
    number: 9,
    verseLabel: "9",
    text: [],
  } as Verse
  let stored: Mark[]
  let release: () => void
  let failLoad: boolean
  let marks: MarksService

  beforeEach(() => {
    failLoad = false
    stored = [
      {
        bookId: "mat",
        chapter: 5,
        verse: 9,
        note: { text: "Paz", cite, updated: 1 },
      },
    ]
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const spy = createSpyObj("DatabaseService", ["getAll", "update"])
    spy.getAll.mockImplementation(() =>
      gate.then(() =>
        failLoad ? Promise.reject(new Error("x")) : [...stored],
      ),
    )
    spy.update.mockImplementation(
      async (_s: string, _k: unknown, change: (m: Mark[]) => Mark[]) => {
        stored = change([...stored])
        return [...stored]
      },
    )
    TestBed.configureTestingModule({
      providers: [{ provide: DatabaseService, useValue: spy }],
    })
    marks = TestBed.inject(MarksService)
  })

  it("is loaded only once the marks are read", async () => {
    expect(marks.loaded()).toBe(false)
    release()
    await vi.waitFor(() => expect(marks.loaded()).toBe(true))
  })

  // The reader saw no note yet, so an empty field was a field not filled in:
  // it must not take the stored note away.
  it("does not take a stored note away with an empty save made too early", async () => {
    await marks.setNote(verse, "", cite)
    release()
    await vi.waitFor(() => expect(marks.loaded()).toBe(true))

    expect(stored[0].note?.text).toBe("Paz")
    expect(stored[0].noteCleared).toBeUndefined()
    expect(marks.noteOf(verse)?.text).toBe("Paz")
  })

  // The save of «abc» was still waiting for the load when the field was
  // emptied, so the clearing was passed over and «abc» stored.
  it("takes away a note typed and emptied before the load", async () => {
    const other = { ...verse, number: 4 } as Verse
    const written = marks.setNote(other, "abc", cite)
    const emptied = marks.setNote(other, "", cite)
    release()
    await Promise.all([written, emptied])

    expect(marks.noteOf(other)).toBeUndefined()
    expect(stored.find((m) => m.verse === 4)?.note).toBeUndefined()
    expect(stored.find((m) => m.verse === 9)?.note?.text).toBe("Paz")
  })

  // What the sheet's «Apagar nota» does before the load: the typed text is
  // written, then the deletion. With an older note already stored, that older
  // note must not survive, and Desfazer brings back what was typed.
  it("takes away a stored note after a text typed and deleted before the load", async () => {
    const written = marks.setNote(verse, "Nova", cite)
    const deleted = marks.setNote(verse, "", cite)
    release()
    await Promise.all([written, deleted])

    expect(marks.noteOf(verse)).toBeUndefined()
    expect(stored[0].note).toBeUndefined()
    expect(stored[0].noteCleared).toEqual(expect.any(Number))

    await marks.putNoteBack(verse, "Nova", cite)
    expect(marks.noteOf(verse)?.text).toBe("Nova")
  })

  it("still takes it away on purpose once loaded", async () => {
    release()
    await vi.waitFor(() => expect(marks.loaded()).toBe(true))

    await marks.setNote(verse, "", cite)

    expect(marks.noteOf(verse)).toBeUndefined()
    expect(stored[0].noteCleared).toEqual(expect.any(Number))
  })

  // A text typed before the load is written over what is stored, as a
  // deliberate edit; the load did not lose it either.
  it("keeps a text written too early, after the load", async () => {
    const saved = marks.setNote(verse, "Outra", cite)
    release()
    await saved

    expect(stored[0].note?.text).toBe("Outra")
  })

  // «Nota apagada», with the note still on its verse.
  it("does not say a note was taken away when the store neither reads nor writes", async () => {
    failLoad = true
    vi.spyOn(console, "error").mockImplementation(() => {})
    release()
    await vi.waitFor(() => expect(console.error).toHaveBeenCalled())
    const spy = TestBed.inject(DatabaseService) as unknown as {
      update: ReturnType<typeof vi.fn>
    }
    spy.update.mockRejectedValue(new Error("blocked"))
    await marks.setNote(verse, "Nova", cite).catch(() => {})
    expect(marks.noteOf(verse)?.text).toBe("Nova")

    await expect(marks.setNote(verse, "", cite)).rejects.toThrow("blocked")
  })

  // A store that failed to read but writes fine has been read back by then.
  it("is loaded after a failed load once a save is stored, so a delete works", async () => {
    failLoad = true
    vi.spyOn(console, "error").mockImplementation(() => {})
    release()
    await vi.waitFor(() => expect(console.error).toHaveBeenCalled())
    expect(marks.loaded()).toBe(false)

    await marks.setNote(verse, "Nova", cite)
    expect(marks.loaded()).toBe(true)

    await marks.setNote(verse, "", cite)
    expect(marks.noteOf(verse)).toBeUndefined()
  })
})

// A reload or a closing tab does not give IndexedDB's read-then-write the turn
// it needs: what was not confirmed is journaled in localStorage, and the next
// page applies it.
describe("MarksService's departure journal", () => {
  const PREFIX = "offline-bible-note-draft:"
  const verse = (number: number) =>
    ({
      bookId: "mat",
      chapterNumber: 5,
      number,
      verseLabel: String(number),
      text: [],
    }) as Verse
  const cite = (n: number) => ({
    label: `Mateus 5,${n}`,
    link: { verseStart: n },
  })
  let stored: Mark[]
  /** Writes wait for this: a disk the page leaves before it answers. */
  let held: Promise<unknown>
  const journal = () =>
    Object.keys(localStorage).filter((k) => k.startsWith(PREFIX))
  const draft = (n: number, extra: object = {}) => ({
    bookId: "mat",
    chapter: 5,
    verse: n,
    cite: cite(n),
    text: `Rascunho ${n}`,
    typed: Date.now(),
    ...extra,
  })

  /** A new page: a service over the store as it now is. */
  const page = async (app = false) => {
    TestBed.resetTestingModule()
    const spy = createSpyObj("DatabaseService", ["getAll", "update"])
    spy.getAll.mockImplementation(() => Promise.resolve([...stored]))
    spy.update.mockImplementation(
      async (_s: string, _k: unknown, change: (m: Mark[]) => Mark[]) => {
        await held
        stored = change([...stored])
        return [...stored]
      },
    )
    TestBed.configureTestingModule({
      providers: [
        { provide: DatabaseService, useValue: spy },
        { provide: NativeChromeService, useValue: { enabled: app } },
      ],
    })
    const marks = TestBed.inject(MarksService)
    await vi.waitFor(() => expect(marks.loaded()).toBe(true))
    await new Promise((resolve) => setTimeout(resolve, 20))
    return marks
  }
  const never = () => new Promise<void>(() => {})

  beforeEach(() => {
    stored = []
    held = Promise.resolve()
    for (const k of journal()) localStorage.removeItem(k)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    for (const k of journal()) localStorage.removeItem(k)
    localStorage.removeItem("outra-coisa")
  })

  it("keeps a write the page leaves before it is confirmed, and the next page applies it", async () => {
    const marks = await page()
    held = never()
    void marks.setNote(verse(3), "Antes de recarregar", cite(3), undefined, "T")
    window.dispatchEvent(new Event("pagehide"))

    expect(journal()).toHaveLength(1)
    expect(stored).toEqual([])

    held = Promise.resolve()
    const next = await page()
    await vi.waitFor(() =>
      expect(next.noteOf(verse(3))?.text).toBe("Antes de recarregar"),
    )
    expect(next.noteOf(verse(3))?.title).toBe("T")
    expect(stored[0].note?.text).toBe("Antes de recarregar")
    await vi.waitFor(() => expect(journal()).toEqual([]))
  })

  it("keeps it when the page is only hidden, and when it was hidden before the write", async () => {
    const marks = await page()
    held = never()
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
    void marks.setNote(verse(3), "Já escondida", cite(3))
    document.dispatchEvent(new Event("visibilitychange"))
    expect(journal()).toHaveLength(1)

    // Hidden first, written after: journaled at the write.
    for (const k of journal()) localStorage.removeItem(k)
    void marks.setNote(verse(4), "Escrita depois", cite(4))
    expect(journal()).toHaveLength(1)
  })

  // Left out of the draft, a removed title came back on the next visit.
  it("keeps a cleared title in the draft", async () => {
    const marks = TestBed.inject(MarksService)
    void marks.setNote(
      { bookId: "mat", chapterNumber: 5, number: 3 } as Verse,
      "Texto",
      { label: "Mateus 5,3", link: { verseStart: 3 } },
      undefined,
      "",
    )
    window.dispatchEvent(new Event("pagehide"))

    const kept = Object.keys(localStorage)
      .filter((k) => k.startsWith(PREFIX))
      .map((k) => JSON.parse(localStorage.getItem(k) as string))
    expect(kept[0]?.title).toBe("")
  })

  it("takes a draft away once its write is confirmed", async () => {
    const marks = await page()
    window.dispatchEvent(new Event("pagehide"))
    await marks.setNote(verse(3), "Confirmada", cite(3))
    window.dispatchEvent(new Event("pagehide"))

    expect(journal()).toEqual([])
  })

  // A reload or a closing tab brought the erased note back.
  it("finishes on the next page a deletion the page left unconfirmed", async () => {
    const marks = await page()
    await marks.setNote(verse(3), "Apagar", cite(3))
    held = never()
    void marks.setNote(verse(3), "", cite(3))
    window.dispatchEvent(new Event("pagehide"))
    expect(journal()).toHaveLength(1)

    held = Promise.resolve()
    const next = await page()
    await vi.waitFor(() => expect(journal()).toEqual([]))
    expect(next.noteOf(verse(3))).toBeUndefined()
    expect(stored[0].note).toBeUndefined()
  })

  it("drops a deletion's draft once the deletion is refused", async () => {
    const marks = await page()
    await marks.setNote(verse(3), "Fica", cite(3))
    held = Promise.reject(new Error("no disk"))
    held.catch(() => {})
    await expect(marks.setNote(verse(3), "", cite(3))).rejects.toThrow()
    window.dispatchEvent(new Event("pagehide"))

    expect(journal()).toEqual([])
  })

  // A private window never confirms a write, so the draft of a note since
  // deleted was still waiting, and the next page brought the note back.
  it("drops the draft of a note that is then taken away", async () => {
    const marks = await page()
    // A private window: kept for the visit, never stored.
    const db = TestBed.inject(DatabaseService) as unknown as {
      update: ReturnType<typeof vi.fn>
    }
    db.update.mockResolvedValue(null)
    await marks.setNote(verse(3), "Apagada depois", cite(3))
    window.dispatchEvent(new Event("pagehide"))
    expect(journal()).toHaveLength(1)
    await marks.setNote(verse(3), "", cite(3))
    window.dispatchEvent(new Event("pagehide"))

    expect(journal()).toEqual([])
  })

  // The deletion ends while the new text is still being written.
  it("keeps the draft of a note typed while another was being taken away", async () => {
    const marks = await page()
    await marks.setNote(verse(3), "Velha", cite(3))
    const db = TestBed.inject(DatabaseService) as unknown as {
      update: ReturnType<typeof vi.fn>
    }
    // The deletion is stored; the write after it never answers.
    db.update.mockImplementationOnce(
      async (_s: string, _k: unknown, change: (m: Mark[]) => Mark[]) => {
        stored = change([...stored])
        return [...stored]
      },
    )
    db.update.mockImplementation(never)
    const deleted = marks.setNote(verse(3), "", cite(3))
    void marks.setNote(verse(3), "Nova", cite(3))
    await deleted
    await Promise.resolve()
    window.dispatchEvent(new Event("pagehide"))

    expect(journal()).toHaveLength(1)
    expect(localStorage.getItem(journal()[0])).toContain("Nova")
  })

  // «Não foi possível apagar a nota»: it is still there, and so is its draft.
  it("keeps the draft of a note whose deletion was refused", async () => {
    const marks = await page()
    held = Promise.reject(new Error("no disk"))
    held.catch(() => {})
    await marks.setNote(verse(3), "Fica", cite(3)).catch(() => {})
    await expect(marks.setNote(verse(3), "", cite(3))).rejects.toThrow()
    window.dispatchEvent(new Event("pagehide"))

    expect(marks.noteOf(verse(3))?.text).toBe("Fica")
    expect(journal()).toHaveLength(1)
  })

  // The order of their keys, which are random, decided which one stayed.
  it.each([
    ["a", "b"],
    ["b", "a"],
  ])(
    "keeps the last typed of two drafts for one verse (%s, %s)",
    async (older, newer) => {
      const now = Date.now()
      localStorage.setItem(
        `${PREFIX}${older}:mat 5 3`,
        JSON.stringify(draft(3, { text: "Velha", typed: now - 2000 })),
      )
      localStorage.setItem(
        `${PREFIX}${newer}:mat 5 3`,
        JSON.stringify(draft(3, { text: "Nova", typed: now - 1000 })),
      )
      const marks = await page()
      await vi.waitFor(() => expect(journal()).toEqual([]))

      expect(marks.noteOf(verse(3))?.text).toBe("Nova")
    },
  )

  // Desfazer put the deleted note over one written since.
  it("puts a deleted note back only while the verse has none", async () => {
    const marks = await page()
    await marks.setNote(verse(3), "Primeira", cite(3))
    await marks.setNote(verse(3), "", cite(3))
    await marks.putNoteBack(verse(3), "Primeira", cite(3), undefined, "T")
    expect(marks.noteOf(verse(3))).toMatchObject({
      text: "Primeira",
      title: "T",
    })

    await marks.setNote(verse(3), "", cite(3))
    // Still being written as the undo is tapped.
    const writing = marks.setNote(verse(3), "Escrita depois", cite(3))
    await marks.putNoteBack(verse(3), "Primeira", cite(3))
    await writing
    expect(marks.noteOf(verse(3))?.text).toBe("Escrita depois")
  })

  it("leaves the apps' native sheets as they are: no journal", async () => {
    const marks = await page(true)
    held = never()
    void marks.setNote(verse(3), "No telemóvel", cite(3))
    window.dispatchEvent(new Event("pagehide"))

    expect(journal()).toEqual([])
  })

  // The note stored after the typing is the later word.
  // The list read at the load is older than what another tab has written since.
  it("does not replay a deletion over a note written while it waited", async () => {
    const note = (text: string, updated: number): Mark => ({
      bookId: "mat",
      chapter: 5,
      verse: 3,
      note: { text, cite: cite(3), updated },
    })
    stored = [note("Antes", 1)]
    localStorage.setItem(
      `${PREFIX}x:mat 5 3`,
      JSON.stringify(draft(3, { text: "", typed: Date.now() - 1000 })),
    )
    let release: () => void = () => {}
    held = new Promise<void>((resolve) => {
      release = resolve
    })
    const marks = await page()

    stored = [note("Noutro separador", Date.now())]
    release()
    await vi.waitFor(() => expect(journal()).toEqual([]))

    expect(marks.noteOf(verse(3))?.text).toBe("Noutro separador")
  })

  it("does not apply a draft over a note stored since", async () => {
    stored = [
      {
        bookId: "mat",
        chapter: 5,
        verse: 3,
        note: {
          text: "Mais recente",
          cite: cite(3),
          updated: Date.now() + 5000,
        },
      },
    ]
    localStorage.setItem(`${PREFIX}x:mat 5 3`, JSON.stringify(draft(3)))
    const marks = await page()

    expect(marks.noteOf(verse(3))?.text).toBe("Mais recente")
    expect(journal()).toEqual([])
  })

  it("applies the drafts two pages left, each to its own verse", async () => {
    localStorage.setItem(`${PREFIX}a:mat 5 3`, JSON.stringify(draft(3)))
    localStorage.setItem(
      `${PREFIX}b:mat 5 4`,
      JSON.stringify(draft(4, { to: 6 })),
    )
    const marks = await page()
    await vi.waitFor(() => expect(marks.noteOf(verse(4))).toBeDefined())

    expect(marks.noteOf(verse(3))?.text).toBe("Rascunho 3")
    expect(marks.noteOf(verse(4))).toMatchObject({ text: "Rascunho 4", to: 6 })
    await vi.waitFor(() => expect(journal()).toEqual([]))
  })

  it("ignores and removes what is not a draft, and leaves other keys alone", async () => {
    localStorage.setItem(`${PREFIX}a:1`, "{não é json")
    localStorage.setItem(
      `${PREFIX}b:2`,
      JSON.stringify({ bookId: 7, text: "x" }),
    )
    localStorage.setItem(
      `${PREFIX}c:3`,
      JSON.stringify(draft(3, { text: "   " })),
    )
    localStorage.setItem(
      `${PREFIX}d:4`,
      JSON.stringify(draft(3, { cite: "x" })),
    )
    localStorage.setItem("outra-coisa", "fica")
    const marks = await page()

    expect(marks.all()).toEqual([])
    expect(journal()).toEqual([])
    expect(localStorage.getItem("outra-coisa")).toBe("fica")
  })

  it("changes nothing when the storage throws", async () => {
    const marks = await page()
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("cheio")
    })
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("cheio")
    })
    window.dispatchEvent(new Event("pagehide"))

    // The write itself goes on as it did, and is confirmed.
    expect(await marks.setNote(verse(3), "Sem espaço", cite(3))).toBe(true)
    expect(stored[0].note?.text).toBe("Sem espaço")

    // Reading it throws too: the next page starts all the same.
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("cheio")
    })
    const next = await page()
    expect(next.noteOf(verse(3))?.text).toBe("Sem espaço")
  })
})
