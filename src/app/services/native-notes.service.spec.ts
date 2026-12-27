import { signal } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { Router } from "@angular/router"
import { BehaviorSubject, type Observable, of, Subject, throwError } from "rxjs"
import type { Mock } from "vitest"
import { createSpyObj, lastCall, type SpyObj } from "../testing/spy-obj"
import { AnalyticsService } from "./analytics.service"
import { BibleApiService } from "./bible-api.service"
import { BookService } from "./book.service"
import type { Mark } from "./marks.service"
import { MarksService } from "./marks.service"
import { NativeChromeService } from "./native-chrome.service"
import type { NativeChromeAction, NotesSheetState } from "./native-chrome.types"
import { NativeNotesService } from "./native-notes.service"
import { NotesService } from "./notes.service"
import { NotesBackupService } from "./notes-backup.service"
import { ToastService } from "./toast.service"

describe("NativeNotesService", () => {
  const mateus = {
    id: "mat",
    name: "Evangelho de São Mateus",
    shortName: "Mateus",
    abrv: "Mt",
    chapterCount: 28,
  } as Book
  const cite = { label: "Mateus 5,3", link: { verseStart: 3 } }
  const marks = signal<Mark[]>([])
  const unsaved = signal(false)
  let actions: Subject<NativeChromeAction>
  let nativeChrome: {
    enabled: boolean
    actions$: Subject<NativeChromeAction>
    showNotes: Mock
    updateNotes: Mock
    copy: Mock
    share: Mock
  }
  let notes: SpyObj<NotesService>
  let toast: SpyObj<ToastService>
  let setColor: Mock
  let undo: Mock
  let backup: SpyObj<NotesBackupService>
  const canSave = signal(true)
  let router: SpyObj<Router>
  let service: NativeNotesService
  let chapterReply: (chapter: number) => Observable<unknown>
  const chapterOf = (chapter: number, text = "Felizes os pobres") =>
    of({
      verses: [3, 4].map((number) => ({
        number,
        text: [{ type: "text", text: `${text} ${chapter},${number}` }],
      })),
    })

  beforeEach(() => {
    chapterReply = (chapter) => chapterOf(chapter)
    marks.set([
      {
        bookId: "mat",
        chapter: 5,
        verse: 3,
        note: { text: "Bem-aventurados", title: "Pobres", cite, updated: 2 },
      },
      {
        bookId: "mat",
        chapter: 5,
        verse: 4,
        color: "blue",
        colorCite: { label: "Mateus 5,4", link: { verseStart: 4 } },
        updated: 1,
      },
    ])
    unsaved.set(false)
    actions = new Subject()
    nativeChrome = {
      enabled: true,
      actions$: actions,
      showNotes: vi.fn().mockResolvedValue(true),
      updateNotes: vi.fn(),
      copy: vi.fn().mockResolvedValue("copied"),
      share: vi.fn().mockResolvedValue(true),
    }
    canSave.set(true)
    backup = createSpyObj<NotesBackupService>(
      "NotesBackupService",
      ["save", "restoreText"],
      { canSave },
    )
    notes = createSpyObj("NotesService", ["edit", "remove"])
    toast = createSpyObj("ToastService", ["show", "showUndo"])
    setColor = vi.fn().mockResolvedValue("change")
    undo = vi.fn().mockResolvedValue(undefined)
    router = createSpyObj("Router", ["navigate"])
    TestBed.configureTestingModule({
      providers: [
        { provide: NativeChromeService, useValue: nativeChrome },
        {
          provide: MarksService,
          useValue: {
            all: marks,
            unsaved,
            setColor,
            undo,
            noteOf: (v: Verse) =>
              marks().find((m) => m.verse === v.number)?.note,
          },
        },
        { provide: NotesService, useValue: notes },
        { provide: ToastService, useValue: toast },
        { provide: AnalyticsService, useValue: { track: vi.fn() } },
        {
          provide: BookService,
          useValue: {
            books$: new BehaviorSubject<Book[]>([mateus]),
            getUrlAbrv: () => "mt",
          },
        },
        { provide: NotesBackupService, useValue: backup },
        {
          provide: BibleApiService,
          useValue: {
            getChapter: (_: string, chapter: number) => chapterReply(chapter),
          },
        },
        { provide: Router, useValue: router },
      ],
    })
    service = TestBed.inject(NativeNotesService)
  })

  const shown = (): NotesSheetState => lastCall(nativeChrome.showNotes)[0]

  it("lists notes and highlights, newest first, with what a screen reader says", async () => {
    await service.open()

    expect(shown().entries.map((e) => [e.key.split(" ")[0], e.spoken])).toEqual(
      [
        ["note", "Mateus 5,3, nota"],
        ["color", "Mateus 5,4, sublinhado a azul"],
      ],
    )
    expect(shown().entries[0]).toEqual(
      expect.objectContaining({ title: "Pobres", note: "Bem-aventurados" }),
    )
    expect(shown().canSave).toBe(true)
    expect(shown().warning).toBeNull()
  })

  it("warns when the notes are kept for this visit only", async () => {
    unsaved.set(true)
    await service.open()

    expect(shown().warning).toMatch(/Guardar uma cópia/)
  })

  it("opens the passage of a row", async () => {
    await service.open()
    const key = shown().entries[0].key
    actions.next({ id: "notes-open", key })

    expect(router.navigate).toHaveBeenCalledWith(["/", "mt", "5"], {
      queryParams: { verseStart: 3 },
    })
  })

  it("hands «Guardar uma cópia» and «Restaurar» to the backup", async () => {
    await service.open()
    actions.next({ id: "notes-save-copy" })
    actions.next({ id: "notes-restore", text: "{}" })
    actions.next({ id: "notes-restore", text: null })

    expect(backup.save).toHaveBeenCalledOnce()
    expect(backup.restoreText).toHaveBeenNthCalledWith(1, "{}")
    expect(backup.restoreText).toHaveBeenNthCalledWith(2, null)
  })

  it("follows the marks while the sheet is open", async () => {
    await service.open()
    marks.set([])
    TestBed.tick()

    // Ribbons may be left, which a copy has too.
    expect(lastCall(nativeChrome.updateNotes)[0].entries).toEqual([])
    expect(lastCall(nativeChrome.updateNotes)[0].canSave).toBe(true)
    canSave.set(false)
    TestBed.tick()
    expect(lastCall(nativeChrome.updateNotes)[0].canSave).toBe(false)
  })

  it("says it did not come up over another sheet, and stops listening", async () => {
    nativeChrome.showNotes.mockResolvedValue(false)

    expect(await service.open()).toBe(false)
    actions.next({ id: "notes-save-copy" })
    expect(backup.save).not.toHaveBeenCalled()
  })

  // Asked for twice while a sheet was on its way out: the shell answers the
  // first false, and the page must not open under the second's sheet.
  it("doesn't call a request that a later one replaced a refusal", async () => {
    let refuse: (up: boolean) => void = () => {}
    nativeChrome.showNotes.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        refuse = resolve
      }),
    )
    const first = service.open()
    const second = service.open()
    refuse(false)

    expect(await first).toBe(true)
    expect(await second).toBe(true)
  })

  it("keeps «Guardar uma cópia» advice for when there is something to keep", async () => {
    unsaved.set(true)
    marks.set([])
    await service.open()

    expect(shown().warning).toBe(
      "As suas notas só ficam guardadas até fechar esta página.",
    )
  })

  // The marks changed while the sheet came up: its first state is stale.
  it("sends the list again when the marks changed while the sheet came up", async () => {
    let present: (up: boolean) => void = () => {}
    nativeChrome.showNotes.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        present = resolve
      }),
    )
    const opened = service.open()
    marks.set([])
    TestBed.tick()
    nativeChrome.updateNotes.mockClear()

    present(true)
    await opened

    expect(lastCall(nativeChrome.updateNotes)[0].entries).toEqual([])
  })

  // A second tap while the first sheet is up: the shell refuses it.
  it("leaves the sheet up, and the page shut, when a second request is refused", async () => {
    expect(await service.open()).toBe(true)
    nativeChrome.showNotes.mockResolvedValueOnce(false)

    expect(await service.open()).toBe(true)
    actions.next({ id: "notes-save-copy" })

    expect(backup.save).toHaveBeenCalledOnce()
  })

  it("stops once the sheet is closed", async () => {
    await service.open()
    actions.next({ id: "notes-closed" })
    nativeChrome.updateNotes.mockClear()
    marks.set([])
    TestBed.tick()

    expect(nativeChrome.updateNotes).not.toHaveBeenCalled()
  })

  const tick = async () => {
    TestBed.tick()
    await vi.advanceTimersByTimeAsync(300)
    TestBed.tick()
  }
  const texts = () =>
    lastCall(nativeChrome.updateNotes)[0].entries.map(
      (e: NotesSheetState["entries"][number]) => e.text,
    )

  it("comes up at once and fills in the verses, in one update for those that arrive together", async () => {
    vi.useFakeTimers()
    marks.update((all) => [...all, { ...all[1], chapter: 6 }])
    const replies = new Map<number, Subject<unknown>>()
    chapterReply = (chapter) => {
      replies.set(chapter, new Subject())
      return replies.get(chapter) as Subject<unknown>
    }
    await service.open()
    expect(shown().entries.map((e) => e.text)).toEqual([null, null, null])
    await tick()
    nativeChrome.updateNotes.mockClear()

    for (const [chapter, reply] of replies) {
      chapterOf(chapter).subscribe((c) => reply.next(c))
    }
    await tick()

    expect(nativeChrome.updateNotes).toHaveBeenCalledOnce()
    expect(texts()).toContain("Felizes os pobres 5,3")
  })

  it("leaves a row without text when its chapter can't be had", async () => {
    vi.useFakeTimers()
    chapterReply = () => throwError(() => new Error("offline"))
    await service.open()
    await tick()

    expect(texts()).toEqual([null, null])
  })

  it("cuts a long verse to what two lines can show", async () => {
    vi.useFakeTimers()
    chapterReply = (chapter) => chapterOf(chapter, "palavra ".repeat(60))
    await service.open()
    await tick()

    expect(texts()[0]).toMatch(/palavra…$/)
    expect(texts()[0].length).toBeLessThanOrEqual(201)
  })

  // The website's rule: one row, its key the newer's, opening the passage.
  it("joins a note and a highlight of one passage in one row", async () => {
    vi.useFakeTimers()
    marks.update(([note]) => [
      { ...note, color: "yellow", colorCite: cite, updated: 9 },
    ])
    await service.open()
    await tick()

    const rows = lastCall(nativeChrome.updateNotes)[0].entries
    expect(rows).toEqual([
      expect.objectContaining({
        label: "Mateus 5,3",
        note: "Bem-aventurados",
        text: "Felizes os pobres 5,3",
        spoken: "Mateus 5,3, sublinhado a amarelo, nota",
      }),
    ])
    actions.next({ id: "notes-open", key: rows[0].key })
    expect(router.navigate).toHaveBeenCalledWith(["/", "mt", "5"], {
      queryParams: { verseStart: 3 },
    })
  })

  describe("a row's long press", () => {
    const keys = () => shown().entries.map((e) => e.key)
    const verse = (number: number) =>
      expect.objectContaining({ bookId: "mat", chapterNumber: 5, number })

    it("copies the verses, where they are from, the note and the link", async () => {
      vi.useFakeTimers()
      await service.open()
      await tick()
      actions.next({ id: "notes-copy", key: keys()[0] })
      await tick()

      expect(lastCall(nativeChrome.copy)[0]).toMatch(
        /^Felizes os pobres 5,3\n— Mateus 5,3\n\nPobres\nBem-aventurados\n\nContinue a ler.*\/mt\/5\?verseStart=3$/,
      )
      expect(toast.show).toHaveBeenCalledWith("Copiado")
    })

    it("shares a highlight without its chapter by its reference", async () => {
      chapterReply = () => throwError(() => new Error("offline"))
      await service.open()
      actions.next({ id: "notes-share", key: keys()[1] })

      expect(lastCall(nativeChrome.share)[0].text).toMatch(
        /^— Mateus 5,4\n\nContinue a ler/,
      )
    })

    it("edits the note, then comes back to the list", async () => {
      await service.open()
      actions.next({ id: "notes-edit", key: keys()[0] })
      actions.next({ id: "notes-closed" })
      expect(lastCall(notes.edit)[0]).toEqual(verse(3))
      expect(nativeChrome.showNotes).toHaveBeenCalledOnce()

      lastCall(notes.edit)[1]()
      expect(nativeChrome.showNotes).toHaveBeenCalledTimes(2)
    })

    it("takes a highlight away, with Desfazer", async () => {
      await service.open()
      actions.next({ id: "notes-unmark", key: keys()[1] })
      await vi.waitFor(() => expect(toast.showUndo).toHaveBeenCalledOnce())

      expect(setColor).toHaveBeenCalledWith([verse(4)], null)
      expect(notes.remove).not.toHaveBeenCalled()
      lastCall(toast.showUndo)[2]()
      expect(undo).toHaveBeenCalledWith("change")
    })

    it("says when a copy fails", async () => {
      vi.useFakeTimers()
      nativeChrome.copy.mockResolvedValue("failed")
      await service.open()
      actions.next({ id: "notes-copy", key: keys()[0] })
      await tick()

      expect(toast.show).toHaveBeenCalledExactlyOnceWith(
        "Não foi possível copiar",
      )
    })

    it("says when a highlight can't be taken away, and offers no Desfazer", async () => {
      vi.useFakeTimers()
      vi.spyOn(console, "error").mockImplementation(() => {})
      setColor.mockRejectedValue(new Error("full"))
      await service.open()
      actions.next({ id: "notes-unmark", key: keys()[1] })
      await tick()

      expect(toast.show).toHaveBeenCalledExactlyOnceWith(
        "Não foi possível guardar o sublinhado",
      )
      expect(toast.showUndo).not.toHaveBeenCalled()
    })

    it("says when Desfazer can't put the highlight back", async () => {
      vi.useFakeTimers()
      vi.spyOn(console, "error").mockImplementation(() => {})
      undo.mockRejectedValue(new Error("full"))
      await service.open()
      actions.next({ id: "notes-unmark", key: keys()[1] })
      await vi.waitFor(() => expect(toast.showUndo).toHaveBeenCalledOnce())
      expect(toast.show).not.toHaveBeenCalled()

      lastCall(toast.showUndo)[2]()
      await tick()
      expect(toast.show).toHaveBeenCalledExactlyOnceWith(
        "Não foi possível guardar o sublinhado",
      )
    })

    // One row for both, whose verses are the colour's and key the newer's.
    it.each([
      ["note", 1],
      ["colour", 9],
    ])(
      "tells the note from the highlight in a joined row, the %s newer",
      async (_, updated) => {
        const label = "Mateus 5,3-4"
        const joined = { label, link: { verseStart: 3, verseEnd: 4 } }
        const note = { text: "A minha", to: 4, cite: joined, updated: 5 }
        marks.set([
          // The colour's first verse listed is not the note's.
          ...[4, 3].map((number) => ({
            bookId: "mat",
            chapter: 5,
            verse: number,
            color: "blue" as const,
            colorCite: joined,
            updated,
            ...(number === 3 && { note }),
          })),
        ])
        await service.open()
        expect(keys()).toHaveLength(1)

        actions.next({ id: "notes-delete", key: keys()[0] })
        expect(notes.remove).toHaveBeenCalledWith(
          verse(3),
          "A minha",
          joined,
          4,
          undefined,
        )
        expect(setColor).not.toHaveBeenCalled()
        actions.next({ id: "notes-unmark", key: keys()[0] })
        expect(setColor).toHaveBeenCalledWith([verse(4), verse(3)], null)
      },
    )
  })
})
