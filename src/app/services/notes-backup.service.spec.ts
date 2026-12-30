import { TestBed } from "@angular/core/testing"
import { BehaviorSubject } from "rxjs"
import { AnalyticsService } from "./analytics.service"
import { BookService } from "./book.service"
import { BookmarkService } from "./bookmark.service"
import { MAX_NOTE, type Mark, MarksService } from "./marks.service"
import { NativeChromeService } from "./native-chrome.service"
import {
  BACKUP_KIND,
  BACKUP_MAX_BYTES,
  BACKUP_VERSION,
  NotesBackupService,
} from "./notes-backup.service"
import { ToastService } from "./toast.service"

describe("NotesBackupService", () => {
  const now = Date.now()
  const marks: Mark[] = [
    { bookId: "mat", chapter: 5, verse: 3, color: "blue", updated: now - 10 },
    {
      bookId: "mat",
      chapter: 5,
      verse: 9,
      note: {
        text: "Paz\nsegunda linha",
        to: 10,
        cite: { label: "Mateus 5,9-10", link: { verseStart: 9, verseEnd: 10 } },
        updated: now - 5,
      },
    },
    { bookId: "est", chapter: 1, verse: 17, noteCleared: now - 1 },
  ]
  let store: {
    all: () => readonly Mark[]
    restore: ReturnType<typeof vi.fn>
  }
  let native: { enabled: boolean; shareFile: ReturnType<typeof vi.fn> }
  let toast: { show: ReturnType<typeof vi.fn> }
  let backup: NotesBackupService
  let books: { id: string; chapterCount?: number }[]
  let loadBooks: ReturnType<typeof vi.fn>
  let analytics: { track: ReturnType<typeof vi.fn> }
  const ribbon = {
    bookId: "mat",
    chapter: 5,
    color: "red",
    timestamp: 1_790_000_000_000,
  }
  let ribbons: {
    initialized: Promise<void>
    all: () => Bookmark[]
    bookmarks$: BehaviorSubject<Bookmark[]>
    restore: ReturnType<typeof vi.fn>
  }

  beforeEach(() => {
    ribbons = {
      initialized: Promise.resolve(),
      all: () => [ribbon],
      bookmarks$: new BehaviorSubject<Bookmark[]>([ribbon]),
      restore: vi.fn().mockResolvedValue({ added: 0, skipped: 0 }),
    }
    store = { all: () => marks, restore: vi.fn().mockResolvedValue(2) }
    native = { enabled: false, shareFile: vi.fn().mockResolvedValue(true) }
    toast = { show: vi.fn() }
    analytics = { track: vi.fn().mockResolvedValue(undefined) }
    books = [{ id: "mat" }, { id: "est" }]
    loadBooks = vi.fn().mockResolvedValue(undefined)
    TestBed.configureTestingModule({
      providers: [
        { provide: MarksService, useValue: store },
        { provide: BookmarkService, useValue: ribbons },
        { provide: NativeChromeService, useValue: native },
        { provide: ToastService, useValue: toast },
        { provide: AnalyticsService, useValue: analytics },
        {
          provide: BookService,
          useValue: { getBooks: () => books, initializeBooks: loadBooks },
        },
      ],
    })
    backup = TestBed.inject(NotesBackupService)
  })

  const file = (body: unknown) =>
    JSON.stringify({
      kind: BACKUP_KIND,
      version: BACKUP_VERSION,
      ...(body as object),
    })

  it("reads back exactly what it saved", () => {
    expect(backup.parse(backup.serialize())).toEqual(marks)
  })

  // A reader with ribbons and no notes had no way to save them.
  it("has something to save with a ribbon, a note or a highlight", () => {
    const all = vi.spyOn(store, "all").mockReturnValue([])
    expect(backup.canSave()).toBe(true)
    ribbons.bookmarks$.next([])
    expect(backup.canSave()).toBe(false)
    // Only what is left of a highlight taken away.
    all.mockReturnValue([{ bookId: "mat", chapter: 5, verse: 3, updated: 1 }])
    ribbons.bookmarks$.next([ribbon])
    ribbons.bookmarks$.next([])
    expect(backup.canSave()).toBe(false)
  })

  it("names the copy by the day", () => {
    expect(backup.fileName(new Date("2026-12-15T10:00:00Z"))).toBe(
      "biblia-notas-2026-12-15.json",
    )
  })

  // A file can come from anywhere: only a copy of ours, field by field.
  it("refuses a file that is not a copy of the notes", () => {
    expect(backup.parse("not json")).toBeNull()
    expect(backup.parse("[]")).toBeNull()
    expect(
      backup.parse(JSON.stringify({ kind: "other", version: 1, marks: [] })),
    ).toBeNull()
    expect(backup.parse(file({ version: 2, marks: [] }))).toBeNull()
    expect(backup.parse(file({ marks: {} }))).toBeNull()
  })

  // Both were reason to leave out the mark, colour and all: a pick of many
  // verses apart, and a note saved before notes had a longest length.
  it("cuts a long label and a long note, and keeps the mark", () => {
    const label = `Salmo 119,${Array.from({ length: 88 }, (_, i) => i * 2 + 1).join(".")}`
    const cite = { label, link: { verseStart: 1 } }
    const [read] =
      backup.parse(
        file({
          marks: [
            {
              bookId: "mat",
              chapter: 5,
              verse: 6,
              color: "blue",
              updated: now,
              colorCite: cite,
              note: { text: "x".repeat(MAX_NOTE + 1), cite, updated: now },
            },
          ],
        }),
      ) ?? []

    expect(read.color).toBe("blue")
    expect(read.note?.text).toHaveLength(MAX_NOTE)
    expect(read.colorCite?.label).toHaveLength(200)
    expect(read.colorCite?.label).toMatch(/^Salmo 119,1\.3\..*…$/)
    expect(backup.parse(file({ marks: [read] }))).toEqual([read])
  })

  it("leaves out marks that don't check out, and keeps the rest", () => {
    const good = marks[0]
    const parsed = backup.parse(
      file({
        marks: [
          good,
          { ...good, bookId: "xyz" }, // a book this Bible lacks
          { ...good, verse: -1 },
          { ...good, chapter: 2.5 },
          { ...good, color: "red", updated: now }, // not one of the colours
          { ...good, updated: now + 10 * 86_400_000 }, // from the future
          {
            bookId: "mat",
            chapter: 5,
            verse: 4,
            note: {
              text: "x",
              cite: { label: "Mt", link: { verseStart: "1&evil=1" } },
              updated: now,
            },
          },
          "a string",
          null,
        ],
      }),
    )
    expect(parsed).toEqual([good])
  })

  // A title is part of a note, so a restore or an iCloud sync keeps it.
  it("keeps a note's title, and drops or cuts a wrong one, never the note", () => {
    const withTitle = (title: unknown): Mark =>
      ({
        ...marks[1],
        note: { ...marks[1].note, title },
      }) as Mark

    expect(
      backup.parse(file({ marks: [withTitle(" Paz ")] }))?.[0].note?.title,
    ).toBe("Paz")
    for (const bad of [5, "  ", null, {}]) {
      const [kept] = backup.parse(file({ marks: [withTitle(bad)] })) ?? []
      expect(kept.note?.text).toBe(marks[1].note?.text)
      expect(kept.note).not.toHaveProperty("title")
    }
    const [cut] =
      backup.parse(file({ marks: [withTitle("t".repeat(500))] })) ?? []
    expect(cut.note?.title).toHaveLength(120)
  })

  // A colour with no time can't be merged against.
  it("leaves out a colour that has no time", () => {
    const { updated: _u, ...bare } = marks[0]
    expect(backup.parse(file({ marks: [bare] }))).toEqual([])
  })

  // Nothing passes unchecked: a field we don't know is dropped.
  it("drops fields that aren't ours", () => {
    const [parsed] =
      backup.parse(
        file({
          marks: [{ ...marks[0], extra: "<script>", __proto__: { x: 1 } }],
        }),
      ) ?? []
    expect(Object.keys(parsed).sort()).toEqual(
      ["bookId", "chapter", "color", "updated", "verse"].sort(),
    )
  })

  describe("saving", () => {
    it("hands the file to the share sheet in the apps", async () => {
      native.enabled = true
      await backup.save()
      const [options] = native.shareFile.mock.lastCall ?? []
      expect(options.name).toMatch(/^biblia-notas-\d{4}-\d\d-\d\d\.json$/)
      expect(options.mime).toBe("application/json")
      expect(backup.parse(options.text)).toEqual(marks)
    })

    it("downloads the file on the website", async () => {
      const click = vi
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(() => {})
      await backup.save()
      const link = click.mock.contexts[0] as unknown as HTMLAnchorElement
      expect(link.download).toMatch(/^biblia-notas-.*\.json$/)
      expect(link.href).toMatch(/^blob:/)
      expect(toast.show).toHaveBeenCalledWith(
        "Cópia guardada nas transferências",
      )
    })
  })

  // The text file is its own download, named for the day, never JSON.
  it("downloads the list as a .txt file", () => {
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {})
    backup.saveText("As minhas notas\n", new Date("2026-12-15T10:00:00Z"))
    const link = click.mock.contexts[0] as unknown as HTMLAnchorElement
    expect(link.download).toBe("biblia-notas-2026-12-15.txt")
    expect(link.href).toMatch(/^blob:/)
    expect(toast.show).toHaveBeenCalledWith("Texto guardado nas transferências")
  })

  it("counts a copy saved, as text or restored", async () => {
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
    await backup.save()
    backup.saveText("notas")
    await backup.restoreText(backup.serialize())
    // A share sheet closed, a file that is not a copy: nothing to count.
    native.enabled = true
    await backup.save()
    native.shareFile.mockResolvedValue(false)
    await backup.save()
    await backup.restoreText(null)

    expect(analytics.track.mock.calls).toEqual([
      ["notes_backup", { action: "save" }],
      ["notes_backup", { action: "text" }],
      ["notes_backup", { action: "restore" }],
      ["notes_backup", { action: "save" }],
    ])
  })

  describe("restoring", () => {
    const picked = (text: string) =>
      new File([text], "copia.json", { type: "application/json" })

    // Restaurar merges: a newer note here is never lost to an old copy.
    it("merges the copy and says how many verses changed", async () => {
      await backup.restore(picked(backup.serialize()))
      expect(store.restore).toHaveBeenCalledWith(marks, expect.any(Set))
      expect(toast.show).toHaveBeenCalledWith("Cópia restaurada: 2 versículos")
    })

    it("says when a note was too long to join", async () => {
      store.restore.mockImplementation((_, leftOut: Set<string>) => {
        leftOut.add("gen.1.1")
        return Promise.resolve(0)
      })
      await backup.restore(picked(backup.serialize()))
      expect(toast.show).toHaveBeenCalledWith(
        "1 versículo não pôde ser restaurado",
      )
    })

    it("brings the ribbons back too, each checked", async () => {
      ribbons.restore.mockResolvedValue({ added: 1, skipped: 0 })
      await backup.restore(picked(backup.serialize()))
      expect(ribbons.restore).toHaveBeenCalledWith([ribbon])
      expect(toast.show).toHaveBeenCalledWith(
        "Cópia restaurada: 2 versículos e 1 marcador",
      )

      const theme = { ...ribbon, bookId: "indice/paciencia", chapter: 1 }
      await backup.restoreText(
        file({
          marks: [],
          bookmarks: [
            theme,
            null,
            { ...ribbon, bookId: "xyz" },
            { ...ribbon, color: "url(evil)" },
            { ...ribbon, chapter: -1 },
            { ...ribbon, timestamp: "ontem" },
            { ...ribbon, extra: 1 },
          ],
        }),
      )
      expect(ribbons.restore).toHaveBeenLastCalledWith([theme, ribbon])
    })

    it("restores a copy from before the ribbons were in it", async () => {
      await backup.restoreText(file({ marks }))
      expect(store.restore).toHaveBeenCalledWith(marks, expect.any(Set))
      expect(ribbons.restore).not.toHaveBeenCalled()
      expect(toast.show).toHaveBeenCalledWith("Cópia restaurada: 2 versículos")
    })

    // It said nothing was restored, with the notes in.
    it("says what it restored when the ribbons can't be saved", async () => {
      const said = vi.spyOn(console, "error").mockReturnValue(undefined)
      const failure = new Error("QuotaExceededError")
      ribbons.restore.mockRejectedValue(failure)
      await backup.restore(picked(backup.serialize()))
      expect(toast.show).toHaveBeenCalledExactlyOnceWith(
        "Cópia restaurada: 2 versículos. 1 marcador não pôde ser restaurado",
      )
      expect(said).toHaveBeenCalledWith(expect.any(String), failure)
    })

    // Kept, it showed nowhere, and held its colour against another copy's.
    it("leaves out a ribbon past its book's last chapter", async () => {
      books = [{ id: "mat", chapterCount: 28 }]
      const at = (chapter: number) => ({ ...ribbon, chapter })
      await backup.restoreText(
        file({ marks: [], bookmarks: [at(29), at(28), at(0)] }),
      )
      expect(ribbons.restore).toHaveBeenCalledWith([at(28), at(0)])
    })

    // Every mark was of a book not known yet, and dropped: «já tinha tudo».
    it("waits for the book list when the page opened without it", async () => {
      const loaded = books
      books = []
      loadBooks.mockImplementation(async () => {
        books = loaded
      })
      await backup.restore(picked(backup.serialize()))
      expect(store.restore).toHaveBeenCalledWith(marks, expect.any(Set))
    })

    // The apps' picker sends the text itself, or none when it was too big.
    it("restores the text a shell picked, and refuses none", async () => {
      await backup.restoreText(backup.serialize())
      expect(store.restore).toHaveBeenCalledWith(marks, expect.any(Set))

      store.restore.mockClear()
      toast.show.mockClear()
      await backup.restoreText(null)
      expect(store.restore).not.toHaveBeenCalled()
      expect(toast.show).toHaveBeenCalledWith(
        "Este ficheiro não é uma cópia das suas notas",
      )
    })

    it("refuses the text of a file over the limit", async () => {
      // A real copy, padded: only the size is wrong with it.
      await backup.restoreText(
        backup.serialize() + " ".repeat(BACKUP_MAX_BYTES + 1),
      )

      expect(store.restore).not.toHaveBeenCalled()
      expect(toast.show).toHaveBeenCalledWith(
        "Este ficheiro não é uma cópia das suas notas",
      )
    })

    it("says so when the file picked can't be read", async () => {
      const gone = picked("")
      vi.spyOn(gone, "text").mockRejectedValue(
        new DOMException("gone", "NotReadableError"),
      )
      await backup.restore(gone)
      expect(store.restore).not.toHaveBeenCalled()
      expect(toast.show).toHaveBeenCalledExactlyOnceWith(
        "Não foi possível restaurar a cópia",
      )
    })

    it("says so when the book list can't be had", async () => {
      books = []
      loadBooks.mockRejectedValue(new Error("offline"))
      await backup.restore(picked(backup.serialize()))
      expect(store.restore).not.toHaveBeenCalled()
      expect(toast.show).toHaveBeenCalledExactlyOnceWith(
        "Não foi possível restaurar a cópia",
      )
    })

    it("says it could not restore a copy whose every mark is left out", async () => {
      await backup.restore(
        picked(file({ marks: [{ ...marks[0], color: "red", updated: now }] })),
      )
      expect(store.restore).not.toHaveBeenCalled()
      expect(toast.show).toHaveBeenCalledExactlyOnceWith(
        "Não foi possível restaurar a cópia",
      )
    })

    // Dropped without a word: only «Cópia restaurada: 1 versículo».
    it("says how many notes it could not read", async () => {
      store.restore.mockResolvedValue(1)
      await backup.restore(
        picked(
          JSON.stringify({
            ...JSON.parse(backup.serialize()),
            marks: [marks[0], { ...marks[0], chapter: -1 }],
            bookmarks: [],
          }),
        ),
      )
      expect(toast.show).toHaveBeenCalledExactlyOnceWith(
        "Cópia restaurada: 1 versículo. 1 versículo não pôde ser restaurado",
      )
    })

    it("says so when the copy had nothing new", async () => {
      store.restore.mockResolvedValue(0)
      await backup.restore(picked(backup.serialize()))
      expect(toast.show).toHaveBeenCalledWith(
        "Nada a restaurar: o que está aqui é igual ou mais recente",
      )
    })

    // A ribbon of an older colour was dropped, and «já tinha tudo» said.
    it.each([
      [0, 1, "Não foi possível restaurar a cópia"],
      [0, 2, "1 marcador não pôde ser restaurado"],
      [
        2,
        3,
        "Cópia restaurada: 2 versículos. 2 marcadores não puderam ser restaurados",
      ],
    ])(
      "says which ribbons it could not read: %i verses, %i ribbons",
      async (verses, count, said) => {
        const old = { ...ribbon, color: "gold" }
        const bookmarks =
          count === 1 ? [old] : count === 2 ? [ribbon, old] : [ribbon, old, old]
        store.restore.mockResolvedValue(verses)
        await backup.restore(
          picked(
            JSON.stringify({
              ...JSON.parse(backup.serialize()),
              marks: [],
              bookmarks,
            }),
          ),
        )
        expect(toast.show).toHaveBeenCalledExactlyOnceWith(said)
      },
    )

    // «Já tinha tudo», though the copy's ribbon was nowhere here.
    it.each([
      [
        0,
        0,
        1,
        "1 marcador ficou de fora: a cor ou o capítulo já estava em uso",
      ],
      [
        2,
        1,
        2,
        "Cópia restaurada: 2 versículos e 1 marcador. 2 marcadores ficaram de fora: a cor ou o capítulo já estava em uso",
      ],
    ])(
      "says which ribbons stayed out: %i, %i, %i",
      async (verses, added, skipped, said) => {
        store.restore.mockResolvedValue(verses)
        ribbons.restore.mockResolvedValue({ added, skipped })
        await backup.restore(picked(backup.serialize()))
        expect(toast.show).toHaveBeenCalledExactlyOnceWith(said)
      },
    )

    it("refuses another file, or one far too big, without touching the notes", async () => {
      await backup.restore(picked('{"hello": 1}'))
      const big = {
        size: BACKUP_MAX_BYTES + 1,
        text: vi.fn(),
      } as unknown as File
      await backup.restore(big)

      expect(store.restore).not.toHaveBeenCalled()
      expect(big.text).not.toHaveBeenCalled()
      expect(toast.show).toHaveBeenCalledTimes(2)
      expect(toast.show).toHaveBeenLastCalledWith(
        "Este ficheiro não é uma cópia das suas notas",
      )
    })

    it("says so when the restore fails", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {})
      store.restore.mockRejectedValue(new Error("disk"))
      await backup.restore(picked(backup.serialize()))
      expect(toast.show).toHaveBeenCalledWith(
        "Não foi possível restaurar a cópia",
      )
    })
  })
})
