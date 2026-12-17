import { signal } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { Router } from "@angular/router"
import { BehaviorSubject, Subject } from "rxjs"
import type { Mock } from "vitest"
import { createSpyObj, lastCall, type SpyObj } from "../testing/spy-obj"
import { BookService } from "./book.service"
import type { Mark } from "./marks.service"
import { MarksService } from "./marks.service"
import { NativeChromeService } from "./native-chrome.service"
import type { NativeChromeAction, NotesSheetState } from "./native-chrome.types"
import { NativeNotesService } from "./native-notes.service"
import { NotesBackupService } from "./notes-backup.service"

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
  }
  let backup: SpyObj<NotesBackupService>
  let router: SpyObj<Router>
  let service: NativeNotesService

  beforeEach(() => {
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
    }
    backup = createSpyObj("NotesBackupService", ["save", "restoreText"])
    router = createSpyObj("Router", ["navigate"])
    TestBed.configureTestingModule({
      providers: [
        { provide: NativeChromeService, useValue: nativeChrome },
        { provide: MarksService, useValue: { all: marks, unsaved } },
        {
          provide: BookService,
          useValue: {
            books$: new BehaviorSubject<Book[]>([mateus]),
            getUrlAbrv: () => "mt",
          },
        },
        { provide: NotesBackupService, useValue: backup },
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
        ["note", "Nota: Mateus 5,3"],
        ["color", "Sublinhado a azul: Mateus 5,4"],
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

    expect(lastCall(nativeChrome.updateNotes)[0].entries).toEqual([])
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
})
