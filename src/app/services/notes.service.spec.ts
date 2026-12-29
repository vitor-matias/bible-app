import { TestBed } from "@angular/core/testing"
import { MatBottomSheet } from "@angular/material/bottom-sheet"
import { Subject } from "rxjs"
import type { Mock } from "vitest"
import {
  NOTE_SAVE_MS,
  NoteSheetComponent,
  type NoteSheetData,
} from "../components/note-sheet/note-sheet.component"
import { createSpyObj, lastCall, type SpyObj } from "../testing/spy-obj"
import { AnalyticsService } from "./analytics.service"
import { BackButtonService } from "./back-button.service"
import { BookService } from "./book.service"
import { type Citation, MarksService, type Note } from "./marks.service"
import { NativeChromeService } from "./native-chrome.service"
import type { NativeChromeAction } from "./native-chrome.types"
import { NativeFootnotesService } from "./native-footnotes.service"
import { NOTE_KEPT_APP, NotesService } from "./notes.service"
import { PodcastPlayerService } from "./podcast-player.service"
import { StudyModeService } from "./study-mode.service"
import { ToastService } from "./toast.service"
import { VerseSelectionService } from "./verse-selection.service"

describe("NotesService", () => {
  const verse = (number: number) =>
    ({
      bookId: "mat",
      chapterNumber: 5,
      number,
      verseLabel: String(number),
      text: [],
    }) as Verse
  const cite: Citation = { label: "Mateus 5,3-5", link: { verseStart: 3 } }

  let marks: SpyObj<MarksService>
  let nativeFootnotes: { forNoteSheet: Mock }
  let release: Mock
  let analytics: { track: Mock }
  let selection: SpyObj<VerseSelectionService>
  let toast: SpyObj<ToastService>
  let bottomSheet: SpyObj<MatBottomSheet>
  let backButton: SpyObj<BackButtonService>
  let actions: Subject<NativeChromeAction>
  let nativeChrome: {
    enabled: boolean
    actions$: Subject<NativeChromeAction>
    showNote: ReturnType<typeof vi.fn>
  }
  let chosen: Verse[]
  /** The note on the verse already saved, if any. */
  let existing: Note | undefined
  let notes: NotesService
  let dismissed: Subject<void>

  const setup = (native: boolean) => {
    actions = new Subject()
    nativeChrome = {
      enabled: native,
      actions$: actions,
      showNote: vi.fn().mockResolvedValue(true),
    }
    TestBed.configureTestingModule({
      providers: [
        { provide: MarksService, useValue: marks },
        { provide: VerseSelectionService, useValue: selection },
        { provide: NativeChromeService, useValue: nativeChrome },
        { provide: MatBottomSheet, useValue: bottomSheet },
        { provide: BackButtonService, useValue: backButton },
        { provide: ToastService, useValue: toast },
        { provide: NativeFootnotesService, useValue: nativeFootnotes },
        {
          provide: BookService,
          useValue: {
            findBookById: () => ({
              id: "mat",
              shortName: "Mateus",
              abrv: "Mt",
              name: "Mateus",
            }),
          },
        },
        { provide: AnalyticsService, useValue: analytics },
        { provide: PodcastPlayerService, useValue: { hold: () => release } },
      ],
    })
    notes = TestBed.inject(NotesService)
  }

  beforeEach(() => {
    vi.useFakeTimers()
    nativeFootnotes = { forNoteSheet: vi.fn() }
    release = vi.fn()
    analytics = { track: vi.fn().mockResolvedValue(undefined) }
    existing = undefined
    chosen = [verse(3), verse(4), verse(5)]
    marks = createSpyObj<MarksService>("MarksService", [
      "noteOf",
      "setNote",
      "putNoteBack",
    ])
    marks.noteOf.mockImplementation(() => existing)
    marks.setNote.mockResolvedValue(true)
    selection = createSpyObj<VerseSelectionService>("VerseSelectionService", [
      "verses",
      "citation",
      "between",
      "clear",
      "choose",
      "inPassage",
    ])
    selection.inPassage.mockReturnValue(true)
    selection.between.mockReturnValue([])
    selection.verses.mockImplementation(() => chosen)
    selection.citation.mockReturnValue(cite)
    toast = createSpyObj<ToastService>("ToastService", ["show", "showUndo"])
    bottomSheet = createSpyObj<MatBottomSheet>("MatBottomSheet", ["open"])
    dismissed = new Subject()
    bottomSheet.open.mockReturnValue({
      afterDismissed: () => dismissed,
    } as never)
    backButton = createSpyObj<BackButtonService>("BackButtonService", [
      "closeOnBack",
    ])
  })

  const sheetData = () =>
    (lastCall(bottomSheet.open)[1] as { data: NoteSheetData }).data

  describe("on the website", () => {
    beforeEach(() => setup(false))

    // The Nota button: the note belongs to the first verse chosen, over the
    // range to the last, and the choice goes as for a colour.
    it("opens a note on the first verse chosen, over the range, and lets the choice go", async () => {
      notes.openForSelection()

      expect(selection.clear).toHaveBeenCalled()
      expect(lastCall(bottomSheet.open)[0]).toBe(NoteSheetComponent)
      expect(sheetData().title).toBe("Mateus 5,3-5")
      expect(sheetData().text).toBe("")
      expect(sheetData().remove).toBeDefined()
      expect(backButton.closeOnBack).toHaveBeenCalled()
      // Straight into the field: the website's sheet opened with no cursor.
      expect(lastCall(bottomSheet.open)[1]).toEqual(
        expect.objectContaining({ autoFocus: "textarea" }),
      )

      await sheetData().save("Bem-aventuranças")
      expect(marks.setNote).toHaveBeenCalledWith(
        chosen[0],
        "Bem-aventuranças",
        cite,
        5,
        undefined,
      )
    })

    it("shows the verse's words on the sheet", () => {
      existing = { text: "Antes", cite, updated: 1 }

      notes.openAt({
        ...verse(3),
        text: [{ type: "text", text: "Felizes os pobres" }],
      } as Verse)

      expect(sheetData().quote).toBe("Felizes os pobres")
    })

    // In study mode the notes are a tab beside the text: it edits the verses
    // chosen, which therefore stay chosen, and no sheet covers the page.
    it("asks study mode's notes tab for the verses chosen, and opens no sheet", () => {
      TestBed.inject(StudyModeService).layoutDrawn.set(true)
      const asked = vi.fn()
      TestBed.inject(StudyModeService).panelRequests$.subscribe(asked)

      notes.openForSelection()

      expect(asked).toHaveBeenCalledExactlyOnceWith("notes")
      expect(bottomSheet.open).not.toHaveBeenCalled()
      expect(selection.clear).not.toHaveBeenCalled()
    })

    // The panel is not there to answer (its chunk is on its way, or the window
    // is narrow, or study mode is off): the sheet it always was.
    it("keeps the sheet while the study layout is not drawn", () => {
      TestBed.inject(StudyModeService).layoutDrawn.set(false)
      const asked = vi.fn()
      TestBed.inject(StudyModeService).panelRequests$.subscribe(asked)

      notes.openForSelection()

      expect(asked).not.toHaveBeenCalled()
      expect(lastCall(bottomSheet.open)[0]).toBe(NoteSheetComponent)
    })

    // The note's icon beside the verse number, in study mode: the same tab.
    it("opens the notes tab from a note's icon, over the verses the note covers", () => {
      TestBed.inject(StudyModeService).layoutDrawn.set(true)
      const asked = vi.fn()
      TestBed.inject(StudyModeService).panelRequests$.subscribe(asked)
      existing = { text: "Antes", to: 5, cite, updated: 1 }

      notes.openAt(verse(3))

      expect(selection.choose).toHaveBeenCalledWith([3, 4, 5])
      expect(asked).toHaveBeenCalledExactlyOnceWith("notes")
      expect(bottomSheet.open).not.toHaveBeenCalled()
    })

    // A passage beside the chapter: the tab would edit the chapter's verse of
    // the same number.
    it("opens the sheet for a note of a verse outside the chapter read", () => {
      TestBed.inject(StudyModeService).layoutDrawn.set(true)
      selection.inPassage.mockReturnValue(false)
      existing = { text: "Antes", cite, updated: 1 }

      notes.openAt(verse(3))

      expect(selection.choose).not.toHaveBeenCalled()
      expect(bottomSheet.open).toHaveBeenCalled()
    })

    // The pencil and the footnote marker open the one sheet.
    describe("with the verse's footnotes", () => {
      const withNotes = (n: number) =>
        ({
          ...verse(n),
          text: [
            { type: "text", text: "Texto" },
            { type: "footnote", reference: "a", text: "Ver Jo 3,16" },
          ],
        }) as Verse

      it("shows them in the note sheet, which takes no focus on its own", () => {
        existing = { text: "Antes", cite, updated: 1 }
        notes.openAt(withNotes(3))

        const [, config] = lastCall(bottomSheet.open) as [unknown, never]
        const { data, autoFocus } = config as {
          data: { footnotes?: { footnotes: unknown[]; verse: Verse } }
          autoFocus: string
        }
        expect(data.footnotes?.footnotes).toHaveLength(1)
        expect(data.footnotes?.verse.number).toBe(3)
        expect(autoFocus).toBe("dialog")
        expect(analytics.track).toHaveBeenCalledWith(
          "footnotes_opened",
          expect.objectContaining({ verse: 3 }),
        )
      })

      const noteFirst = () => {
        const [, config] = lastCall(bottomSheet.open) as [unknown, never]
        return (config as { data: { noteFirst?: boolean } }).data.noteFirst
      }

      // Testers who tapped the pencil saw only footnotes: the note looked lost.
      it("puts the note first from the pencil", () => {
        existing = { text: "Antes", cite, updated: 1 }
        notes.openAt(withNotes(3))

        expect(noteFirst()).toBe(true)
      })

      it("keeps the footnotes first from their marker, though there is a note", () => {
        existing = { text: "Antes", cite, updated: 1 }
        const v = withNotes(3)
        notes.openForFootnotes(v, v.text.slice(1) as _Footnote[])

        expect(noteFirst()).toBeFalsy()
      })

      it("keeps the plain editor, with the keyboard, for a verse with none", () => {
        existing = { text: "Antes", cite, updated: 1 }
        notes.openAt(verse(3))

        const [, config] = lastCall(bottomSheet.open) as [unknown, never]
        const { data, autoFocus } = config as {
          data: { footnotes?: unknown }
          autoFocus: string
        }
        expect(data.footnotes).toBeUndefined()
        expect(autoFocus).toBe("textarea")
      })

      it("keeps the plain editor for the bar's Nota, though the verse has footnotes", () => {
        chosen = [withNotes(3)]
        notes.openForSelection()

        const [, config] = lastCall(bottomSheet.open) as [unknown, never]
        expect(
          (config as { data: { footnotes?: unknown } }).data.footnotes,
        ).toBeUndefined()
      })
    })

    // The footnote marker opens the same sheet, with or without a note yet.
    describe("from the footnote marker", () => {
      const withNotes = (n: number) =>
        ({
          ...verse(n),
          text: [{ type: "footnote", reference: "a", text: "Ver Jo 3,16" }],
        }) as Verse
      const sheet = () => {
        const [, config] = lastCall(bottomSheet.open) as [unknown, never]
        return config as {
          data: { text: string; remove?: unknown; footnotes?: unknown }
          autoFocus: string
        }
      }

      it("shows the footnotes with room for a note, and no keyboard", () => {
        existing = undefined
        selection.inPassage.mockReturnValue(true)
        const v = withNotes(3)

        expect(notes.openForFootnotes(v, v.text as _Footnote[])).toBeTruthy()

        expect(sheet().data.text).toBe("")
        expect(sheet().data.remove).toBeDefined()
        expect(sheet().data.footnotes).toBeTruthy()
        expect(sheet().autoFocus).toBe("dialog")
      })

      it.each([
        [undefined, "Notas de rodapé"],
        [{ text: "Antes", cite, updated: 1 }, "A sua nota"],
      ])("names the sheet by what it holds (note %o)", (note, name) => {
        existing = note
        selection.inPassage.mockReturnValue(true)
        const v = withNotes(3)

        notes.openForFootnotes(v, v.text as _Footnote[])

        const [, config] = lastCall(bottomSheet.open) as [unknown, never]
        expect((config as { ariaLabel: string }).ariaLabel).toContain(
          `${name}:`,
        )
      })

      it("opens the note a verse has, as the pencil does", () => {
        existing = { text: "Antes", cite, updated: 1 }
        const v = withNotes(3)

        expect(notes.openForFootnotes(v, v.text as _Footnote[])).toBeTruthy()

        expect(sheet().data.text).toBe("Antes")
      })

      it("cites a verse read beside the chapter by its own chapter", () => {
        existing = undefined
        selection.inPassage.mockReturnValue(false)
        const v = withNotes(3)

        expect(notes.openForFootnotes(v, v.text as _Footnote[])).toBeTruthy()
        expect(selection.citation).not.toHaveBeenCalled()
      })

      it("leaves the notes before the first verse to their own sheet", () => {
        existing = undefined
        const v = withNotes(0)

        expect(notes.openForFootnotes(v, v.text as _Footnote[])).toBe(false)
        expect(bottomSheet.open).not.toHaveBeenCalled()
      })
    })

    // A single verse is no range: `to` would repeat the verse it starts on.
    it("leaves the range out for one verse", async () => {
      chosen = [verse(3)]
      notes.openForSelection()
      await sheetData().save("x")

      expect(marks.setNote).toHaveBeenCalledWith(
        chosen[0],
        "x",
        cite,
        undefined,
        undefined,
      )
    })

    it("does nothing with no verse chosen", () => {
      chosen = []
      notes.openForSelection()

      expect(bottomSheet.open).not.toHaveBeenCalled()
      expect(selection.clear).not.toHaveBeenCalled()
    })

    // The selection's Nota on a verse that has a note shows that note.
    it("shows the note already on the first verse, and offers to delete it", () => {
      existing = { text: "Antes", cite, updated: 1 }
      notes.openForSelection()

      expect(sheetData().text).toBe("Antes")
      expect(sheetData().remove).toBeDefined()
    })

    // A tap on its first verse is how a note is read: the note is opened as
    // it is, not cut down to the verse chosen.
    it("gives the sheet the note as stored, for what another tab writes", () => {
      existing = { text: "Paz", cite, updated: 1 }
      notes.openForSelection()
      existing = { text: "Paz e bem", cite, updated: 2 }

      expect(sheetData().stored?.()).toBe("Paz e bem")
    })

    it("keeps a note's own range when fewer verses are chosen", async () => {
      const own = { label: "Mateus 5,3-5", link: { verseStart: 3 } }
      existing = { text: "Antes", to: 5, cite: own, updated: 1 }
      chosen = [verse(3)]
      selection.citation.mockReturnValue({ ...cite, label: "Mateus 5,3" })
      notes.openForSelection()

      expect(sheetData().title).toBe("Mateus 5,3-5")
      expect(sheetData().unsaved).toBe(false)
      await sheetData().save("Depois")
      expect(marks.setNote).toHaveBeenCalledWith(
        verse(3),
        "Depois",
        own,
        5,
        undefined,
      )
    })

    // The title showed the new range, and nothing saved it.
    it("widens a note to the verses chosen past its end, typed or not", async () => {
      existing = { text: "Antes", to: 4, cite, updated: 1 }
      notes.openForSelection()

      expect(sheetData().unsaved).toBe(true)
      await sheetData().save("Antes")
      expect(marks.setNote).toHaveBeenCalledWith(
        verse(3),
        "Antes",
        cite,
        5,
        undefined,
      )
    })

    // «Mateus 5,3.7» for a note over 3 to 7 lost 4 and 5.
    it("cites a widened note over every verse up to the last", () => {
      existing = { text: "Antes", to: 4, cite, updated: 1 }
      chosen = [verse(3), verse(7)]
      const all = [3, 4, 5, 6, 7].map(verse)
      selection.between.mockReturnValue(all)
      selection.citation.mockImplementation((of) =>
        of === all
          ? { label: "Mateus 5,3-7", link: { verseStart: 3, verseEnd: 7 } }
          : { label: "Mateus 5,3.7", link: { verseStart: 3 } },
      )
      notes.openForSelection()

      expect(selection.between).toHaveBeenCalledWith(chosen[0], chosen[1])
      expect(sheetData().title).toBe("Mateus 5,3-7")
    })

    // A new note over 3 and 7 was titled and linked «3.7».
    it("cites a new note over every verse up to the last", () => {
      chosen = [verse(3), verse(7)]
      const all = [3, 4, 5, 6, 7].map(verse)
      selection.between.mockReturnValue(all)
      selection.citation.mockImplementation((of) =>
        of === all
          ? { label: "Mateus 5,3-7", link: { verseStart: 3, verseEnd: 7 } }
          : { label: "Mateus 5,3.7", link: { verseStart: 3 } },
      )
      notes.openForSelection()

      expect(sheetData().title).toBe("Mateus 5,3-7")
    })

    // Material's own way back scrolls: in pages, to the chapter's start.
    it("gives the focus back to what opened it, without scrolling", () => {
      const pencil = document.createElement("button")
      document.body.append(pencil)
      pencil.focus()
      const focus = vi.spyOn(pencil, "focus")
      existing = { text: "Antes", cite, updated: 1 }
      notes.openAt(verse(3))

      expect(lastCall(bottomSheet.open)[1]).toEqual(
        expect.objectContaining({ restoreFocus: false }),
      )
      dismissed.next()
      expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true })
      pencil.remove()
    })

    // The bar goes with the choice, and its Nota with it: the keyboard was
    // left at the top of the page.
    it("gives the focus to the verse when the bar that opened it is gone", () => {
      const page = document.createElement("div")
      page.innerHTML =
        '<verse id="3"><span class="verseNumber" tabindex="0">3</span></verse><button>Nota</button>'
      document.body.append(page)
      const bar = page.querySelector("button")
      bar?.focus()
      notes.openForSelection()
      bar?.remove()
      dismissed.next()

      expect(document.activeElement).toBe(page.querySelector(".verseNumber"))
      page.remove()
    })

    // A reference followed from the footnotes loads another chapter, whose
    // verse of the same number must not take the focus.
    it("does not focus a verse of another chapter that has the same number", () => {
      const page = document.createElement("div")
      page.innerHTML =
        '<verse id="3"><span class="verseNumber" tabindex="0">3</span></verse><button>Nota</button>'
      document.body.append(page)
      const bar = page.querySelector("button")
      bar?.focus()
      notes.openForSelection()
      // The old chapter goes, the new one has its own verse 3.
      page.innerHTML =
        '<verse id="3"><span class="verseNumber" tabindex="0">3</span></verse>'
      dismissed.next()

      expect(document.activeElement).not.toBe(
        page.querySelector(".verseNumber"),
      )
      page.remove()
    })

    // The icon on the verse.
    it("opens the note on a verse from its icon, with the range it had", async () => {
      existing = { text: "Antes", to: 5, cite, updated: 1 }
      notes.openAt(verse(3))
      await sheetData().save("Depois")

      expect(sheetData().title).toBe("Mateus 5,3-5")
      expect(marks.setNote).toHaveBeenCalledWith(
        verse(3),
        "Depois",
        cite,
        5,
        undefined,
      )
    })

    // Cleared, a pause, typed again: the title was gone for good.
    it("keeps the note's title when it is emptied and written again", async () => {
      existing = { text: "Antes", title: "Título", cite, updated: 1 }
      notes.openAt(verse(3))
      await sheetData().save("")
      existing = undefined
      await sheetData().save("Depois")

      expect(marks.setNote).toHaveBeenLastCalledWith(
        verse(3),
        "Depois",
        cite,
        undefined,
        "Título",
      )
    })

    // Restored in another tab while the sheet was open: a text-only save
    // wrote the opening title back.
    it("leaves a title changed meanwhile alone when only the text is saved", async () => {
      existing = { text: "Antes", title: "Velho", cite, updated: 1 }
      notes.openAt(verse(3))
      existing = { text: "Antes", title: "Novo", cite, updated: 2 }
      await sheetData().save("Depois")

      expect(marks.setNote).toHaveBeenLastCalledWith(
        verse(3),
        "Depois",
        cite,
        undefined,
        undefined,
      )
    })

    it("opens nothing from a verse with no note", () => {
      notes.openAt(verse(3))

      expect(bottomSheet.open).not.toHaveBeenCalled()
    })

    // «Apagar nota» is the reader's own work: Desfazer brings it back.
    it("deletes a note with an undo that writes the old text back", async () => {
      existing = { text: "Antes", to: 5, cite, updated: 1 }
      notes.openAt(verse(3))
      sheetData().remove?.("Antes")
      await vi.advanceTimersByTimeAsync(0)

      expect(marks.setNote).toHaveBeenLastCalledWith(verse(3), "", cite, 5)
      const [message, , undo] = lastCall(toast.showUndo)
      expect(message).toBe("Nota apagada")

      undo()
      expect(marks.putNoteBack).toHaveBeenLastCalledWith(
        verse(3),
        "Antes",
        cite,
        5,
        undefined,
      )
    })

    // The undo wrote the text back without its title.
    it("brings a deleted note's title back with its text", async () => {
      existing = { text: "Antes", title: "Paz", to: 5, cite, updated: 1 }
      notes.openAt(verse(3))
      sheetData().remove?.("Antes")
      await vi.advanceTimersByTimeAsync(0)

      lastCall(toast.showUndo)[2]()

      expect(marks.putNoteBack).toHaveBeenLastCalledWith(
        verse(3),
        "Antes",
        cite,
        5,
        "Paz",
      )
    })

    // Saved as it was typed, or typed and not yet saved: the undo gave back
    // the text the sheet had opened with.
    it("undoes a deletion to what was last typed, not to what the sheet opened with", async () => {
      existing = { text: "A", to: 5, cite, updated: 1 }
      notes.openAt(verse(3))
      existing = { text: "AB", title: "Paz", to: 5, cite, updated: 2 }
      sheetData().remove?.("ABC")
      await vi.advanceTimersByTimeAsync(0)
      lastCall(toast.showUndo)[2]()
      expect(lastCall(marks.putNoteBack)).toEqual([
        verse(3),
        "ABC",
        cite,
        5,
        "Paz",
      ])

      // Emptied and then deleted: what was stored.
      sheetData().remove?.("")
      await vi.advanceTimersByTimeAsync(0)
      lastCall(toast.showUndo)[2]()
      expect(lastCall(marks.putNoteBack).slice(0, 2)).toEqual([verse(3), "AB"])
    })

    // The note was made in this very sheet: «Apagar nota» and Desfazer work.
    it("deletes a note typed in the sheet it was opened with, and undoes it", async () => {
      existing = undefined
      notes.openForSelection()
      existing = { text: "Nova", cite, updated: 2 }
      sheetData().remove?.("Nova")
      await vi.advanceTimersByTimeAsync(0)

      expect(lastCall(marks.setNote).slice(0, 2)).toEqual([verse(3), ""])
      lastCall(toast.showUndo)[2]()
      expect(lastCall(marks.putNoteBack).slice(0, 2)).toEqual([
        verse(3),
        "Nova",
      ])
    })

    // Typed and deleted before the autosave (or before the marks have loaded):
    // the store must be told of the text first, or it takes the deletion for a
    // verse with nothing on it and does nothing.
    it("writes what was typed before it deletes it, when nothing was saved yet", async () => {
      existing = undefined
      notes.openForSelection()
      marks.setNote.mockClear()
      sheetData().remove?.("Nova")
      await vi.advanceTimersByTimeAsync(0)

      const texts = marks.setNote.mock.calls.map((call) => call[1])
      expect(texts).toEqual(["Nova", ""])
      lastCall(toast.showUndo)[2]()
      expect(lastCall(marks.putNoteBack).slice(0, 2)).toEqual([
        verse(3),
        "Nova",
      ])
    })

    it("deletes nothing when there is no note and nothing typed", async () => {
      existing = undefined
      notes.openForSelection()
      marks.setNote.mockClear()
      sheetData().remove?.("")
      await vi.advanceTimersByTimeAsync(0)

      expect(marks.setNote).not.toHaveBeenCalled()
      expect(toast.showUndo).not.toHaveBeenCalled()
    })

    it("says so when the note could not be deleted, with no undo offered", async () => {
      existing = { text: "Antes", cite, updated: 1 }
      marks.setNote.mockRejectedValue(new Error("blocked"))
      notes.openAt(verse(3))
      sheetData().remove?.("Antes")
      await vi.advanceTimersByTimeAsync(0)

      expect(toast.show).toHaveBeenCalledWith("Não foi possível apagar a nota")
      expect(toast.showUndo).not.toHaveBeenCalled()
    })
  })

  describe("in the apps", () => {
    beforeEach(() => setup(true))

    it("shows the verse's footnotes in the native note sheet, and follows a reference", async () => {
      const follow = vi.fn()
      const block = {
        fontScale: 1,
        raggedText: false,
        hyphenate: false,
        readingFont: "literata" as const,
        leading: 1,
        tracking: 0,
        notes: [],
      }
      nativeFootnotes.forNoteSheet.mockReturnValue({ block, follow })
      existing = { text: "Antes", cite, updated: 1 }
      notes.openAt({
        ...verse(3),
        text: [{ type: "footnote", reference: "a", text: "Ver Jo 3,16" }],
      } as Verse)
      await vi.advanceTimersByTimeAsync(0)

      expect(nativeChrome.showNote).toHaveBeenCalledWith(
        expect.objectContaining({ footnotes: block }),
      )
      actions.next({ id: "footnote-link", index: 0 })
      expect(follow).toHaveBeenCalledWith(0)
      // +365 paused under the sheet, and stays so: the reader went elsewhere.
      expect(release.mock.calls[0]).toEqual([false])
    })

    // +365 stayed paused if the sheet's close did not release it.
    it("lets +365 go on once the sheet with footnotes is closed", async () => {
      nativeFootnotes.forNoteSheet.mockReturnValue({
        block: {},
        follow: vi.fn(),
      })
      existing = { text: "Antes", cite, updated: 1 }
      notes.openAt({
        ...verse(3),
        text: [{ type: "footnote", reference: "a", text: "Ver Jo 3,16" }],
      } as Verse)
      await vi.advanceTimersByTimeAsync(0)
      expect(release).not.toHaveBeenCalled()
      actions.next({ id: "note-closed", text: "Antes" })
      expect(release).toHaveBeenCalled()
    })

    it("says which symbol's part comes first, and nothing for the footnote marker", async () => {
      nativeFootnotes.forNoteSheet.mockReturnValue({
        block: { notes: [] },
        follow: vi.fn(),
      })
      existing = { text: "Antes", cite, updated: 1 }
      const v = {
        ...verse(3),
        text: [{ type: "footnote", reference: "a", text: "Ver Jo 3,16" }],
      } as Verse

      notes.openAt(v)
      expect(lastCall(nativeChrome.showNote)[0]).toHaveProperty(
        "noteFirst",
        true,
      )

      notes.openForFootnotes(v, v.text as _Footnote[])
      expect(lastCall(nativeChrome.showNote)[0]).not.toHaveProperty("noteFirst")
    })

    it("sends the verse's words, which the sheet covers", async () => {
      existing = { text: "Antes", cite, updated: 1 }
      notes.openAt({
        ...verse(3),
        text: [{ type: "text", text: "Felizes os pobres" }],
      } as Verse)
      await vi.advanceTimersByTimeAsync(0)

      expect(nativeChrome.showNote).toHaveBeenCalledWith(
        expect.objectContaining({ quote: "Felizes os pobres" }),
      )
    })

    // An iPad and an Android tablet said «telemóvel».
    it("says where the note is kept in words for a phone or a tablet", async () => {
      notes.openForSelection()

      expect(lastCall(nativeChrome.showNote)[0].footnote).toBe(
        "Guardado neste dispositivo e nas suas cópias de segurança.",
      )
    })

    it("sends no footnotes for a verse with none", async () => {
      existing = { text: "Antes", cite, updated: 1 }
      notes.openAt(verse(3))
      await vi.advanceTimersByTimeAsync(0)

      expect(nativeChrome.showNote).toHaveBeenCalledWith(
        expect.objectContaining({ footnotes: null }),
      )
    })

    const open = async () => {
      notes.openForSelection()
      await vi.advanceTimersByTimeAsync(0)
    }

    // Study mode is the website's: whatever the layout says, an app's bar is native.
    it("never asks the study panel", async () => {
      TestBed.inject(StudyModeService).layoutDrawn.set(true)
      const asked = vi.fn()
      TestBed.inject(StudyModeService).panelRequests$.subscribe(asked)

      await open()

      expect(asked).not.toHaveBeenCalled()
      expect(nativeChrome.showNote).toHaveBeenCalled()
    })

    it("shows the native sheet, not the website's", async () => {
      await open()

      expect(bottomSheet.open).not.toHaveBeenCalled()
      expect(nativeChrome.showNote).toHaveBeenCalledWith({
        title: "Mateus 5,3-5",
        text: "",
        placeholder: "Escreva aqui a sua nota…",
        footnote: NOTE_KEPT_APP,
        canDelete: false,
        footnotes: null,
      })
    })

    // Typing sent a save per keystroke.
    it("saves only the last text, a moment after typing stops", async () => {
      await open()
      actions.next({ id: "note-input", text: "A" })
      await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS - 1)
      actions.next({ id: "note-input", text: "AB" })
      await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS - 1)
      expect(marks.setNote).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(1)
      expect(marks.setNote).toHaveBeenCalledTimes(1)
      expect(marks.setNote).toHaveBeenCalledWith(
        chosen[0],
        "AB",
        cite,
        5,
        undefined,
      )
    })

    // Closing the sheet within the pause lost what was typed last.
    it("saves at once when the sheet closes, then ignores what comes after", async () => {
      await open()
      actions.next({ id: "note-input", text: "A" })
      actions.next({ id: "note-closed", text: "Final" })
      await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS * 2)

      expect(marks.setNote).toHaveBeenCalledTimes(1)
      expect(marks.setNote).toHaveBeenCalledWith(
        chosen[0],
        "Final",
        cite,
        5,
        undefined,
      )

      actions.next({ id: "note-input", text: "late" })
      actions.next({ id: "note-closed", text: "later" })
      await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS * 2)
      expect(marks.setNote).toHaveBeenCalledTimes(1)
    })

    // The sheet didn't come up (another one was over it): nothing it sends
    // is the reader's.
    it("saves nothing when the sheet did not come up", async () => {
      nativeChrome.showNote.mockResolvedValue(false)
      await open()
      actions.next({ id: "note-input", text: "A" })
      actions.next({ id: "note-closed", text: "A" })
      await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS * 2)

      expect(marks.setNote).not.toHaveBeenCalled()
    })

    // A second note opened while the first still listens heard both.
    // A double tap on the pencil: the second sheet is refused, and took the
    // first one's listener with it.
    it("goes on saving the sheet up when a second one is refused", async () => {
      await open()
      nativeChrome.showNote.mockResolvedValue(false)
      chosen = [verse(8)]
      await open()
      actions.next({ id: "note-closed", text: "x" })

      expect(marks.setNote).toHaveBeenCalledTimes(1)
      expect(lastCall(marks.setNote)[0].number).toBe(3)
    })

    it("saves the sheet closing while the next one waits its turn", async () => {
      await open()
      actions.next({ id: "note-input", text: "A" })
      nativeChrome.showNote.mockReturnValue(new Promise(() => {}))
      chosen = [verse(8)]
      await open()
      actions.next({ id: "note-closed", text: "Final" })
      await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS * 2)

      expect(marks.setNote).toHaveBeenCalledTimes(1)
      expect(lastCall(marks.setNote)[0].number).toBe(3)
      expect(lastCall(marks.setNote)[1]).toBe("Final")
    })

    it("deletes only the note up when a second one is still waiting", async () => {
      existing = { text: "Antes", cite, updated: 1 }
      notes.openAt(verse(3))
      await vi.advanceTimersByTimeAsync(0)
      nativeChrome.showNote.mockReturnValue(new Promise(() => {}))
      notes.openAt(verse(8))
      actions.next({ id: "note-delete" })
      await vi.advanceTimersByTimeAsync(0)

      expect(marks.setNote).toHaveBeenCalledTimes(1)
      expect(lastCall(marks.setNote)[0].number).toBe(3)
    })

    it("stops listening to the note before when another opens", async () => {
      await open()
      chosen = [verse(8)]
      await open()
      actions.next({ id: "note-closed", text: "x" })
      await vi.advanceTimersByTimeAsync(0)

      expect(marks.setNote).toHaveBeenCalledTimes(1)
      expect(marks.setNote).toHaveBeenCalledWith(
        chosen[0],
        "x",
        cite,
        undefined,
        undefined,
      )
    })

    // «Apagar nota»: gone at once, with Desfazer, and the typing in the
    // pause is dropped, not written back over the deletion.
    it("edits a note from the list, and says when the sheet closed", async () => {
      existing = { text: "Antes", cite, updated: 1 }
      const closed = vi.fn()
      notes.edit(verse(3), closed)
      await vi.advanceTimersByTimeAsync(0)
      expect(lastCall(nativeChrome.showNote)[0]).toEqual(
        expect.objectContaining({ text: "Antes", footnotes: null }),
      )
      expect(closed).not.toHaveBeenCalled()

      actions.next({ id: "note-closed", text: "Depois" })
      expect(lastCall(marks.setNote)[1]).toBe("Depois")
      expect(closed).toHaveBeenCalledOnce()
    })

    // Desfazer shows on the page: the list would cover it.
    it("does not say a deleted note's sheet closed", async () => {
      existing = { text: "Antes", cite, updated: 1 }
      const closed = vi.fn()
      notes.edit(verse(3), closed)
      await vi.advanceTimersByTimeAsync(0)
      actions.next({ id: "note-delete" })
      actions.next({ id: "note-closed", text: "Antes" })

      expect(closed).not.toHaveBeenCalled()
    })

    it("brings back what was last written on «Apagar nota» after a background erase", async () => {
      existing = { text: "Antes", to: 5, cite, updated: 1 }
      notes.openAt(verse(3))
      await vi.advanceTimersByTimeAsync(0)
      actions.next({ id: "note-input", text: "Antes v2" })
      await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS)
      existing = { text: "Antes v2", to: 5, cite, updated: 2 }
      actions.next({ id: "note-input", text: "" })
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
      document.dispatchEvent(new Event("visibilitychange"))
      existing = undefined
      await vi.advanceTimersByTimeAsync(0)

      actions.next({ id: "note-delete" })

      expect(toast.showUndo).toHaveBeenCalledTimes(1)
      lastCall(toast.showUndo)[2]()
      expect(lastCall(marks.putNoteBack).slice(0, 2)).toEqual([
        verse(3),
        "Antes v2",
      ])
    })

    it("deletes the note on note-delete, offers to undo it, and drops pending typing", async () => {
      existing = { text: "Antes", to: 5, cite, updated: 1 }
      notes.openAt(verse(3))
      await vi.advanceTimersByTimeAsync(0)
      expect(nativeChrome.showNote).toHaveBeenCalledWith(
        expect.objectContaining({ text: "Antes", canDelete: true }),
      )

      actions.next({ id: "note-input", text: "Antes!" })
      actions.next({ id: "note-delete" })
      await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS * 2)

      expect(marks.setNote).toHaveBeenCalledTimes(1)
      expect(marks.setNote).toHaveBeenCalledWith(verse(3), "", cite, 5)
      const [message, , undo] = lastCall(toast.showUndo)
      expect(message).toBe("Nota apagada")

      undo()
      expect(marks.putNoteBack).toHaveBeenLastCalledWith(
        verse(3),
        "Antes!",
        cite,
        5,
        undefined,
      )
    })

    it("leaves alone a note that arrived while an untouched, empty sheet was up", async () => {
      selection.inPassage.mockReturnValue(true)
      notes.openForFootnotes(verse(3), [])
      await vi.advanceTimersByTimeAsync(0)
      existing = { text: "De outro lado", to: 5, cite, updated: 1 }

      actions.next({ id: "note-closed", text: "" })
      await vi.advanceTimersByTimeAsync(0)

      expect(marks.setNote).not.toHaveBeenCalled()
    })

    // Erased, it went at the next pause, with no Desfazer.
    it("deletes a note whose text was erased as the sheet closes, with Desfazer", async () => {
      existing = { text: "Antes", to: 5, cite, updated: 1 }
      const closed = vi.fn()
      notes.edit(verse(3), closed)
      await vi.advanceTimersByTimeAsync(0)
      actions.next({ id: "note-input", text: "" })
      await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS)
      expect(marks.setNote).not.toHaveBeenCalled()

      actions.next({ id: "note-closed", text: "" })
      await vi.advanceTimersByTimeAsync(0)
      expect(marks.setNote).toHaveBeenCalledExactlyOnceWith(
        verse(3),
        "",
        cite,
        5,
      )
      // The apps' list of notes would cover the toast.
      expect(closed).not.toHaveBeenCalled()
      lastCall(toast.showUndo)[2]()
      expect(lastCall(marks.putNoteBack).slice(0, 2)).toEqual([
        verse(3),
        "Antes",
      ])
    })

    // A note opened only to be read became the newest, over the verses
    // chosen now instead of its own.
    it("writes nothing when the sheet closes as it opened, or as last saved", async () => {
      existing = { text: "Antes", to: 5, cite, updated: 1 }
      await open()
      actions.next({ id: "note-closed", text: "Antes" })
      await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS)
      expect(marks.setNote).not.toHaveBeenCalled()

      await open()
      actions.next({ id: "note-input", text: "Depois" })
      await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS)
      actions.next({ id: "note-closed", text: "Depois" })
      expect(marks.setNote).toHaveBeenCalledTimes(1)
    })

    it("saves a note widened to more verses though nothing was typed", async () => {
      existing = { text: "Antes", to: 4, cite, updated: 1 }
      await open()
      actions.next({ id: "note-closed", text: "Antes" })

      expect(marks.setNote).toHaveBeenCalledExactlyOnceWith(
        verse(3),
        "Antes",
        cite,
        5,
        undefined,
      )
    })

    // Typed, then Home within the pause: the timer never ran.
    it("erases an emptied note as the app goes to the background", async () => {
      existing = { text: "Antes", to: 5, cite, updated: 1 }
      const closed = vi.fn()
      notes.edit(verse(3), closed)
      await vi.advanceTimersByTimeAsync(0)
      actions.next({ id: "note-input", text: "" })
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")

      document.dispatchEvent(new Event("visibilitychange"))
      existing = undefined
      await vi.advanceTimersByTimeAsync(0)
      document.dispatchEvent(new Event("visibilitychange"))
      // Not yet: it would run out while the reader is away.
      expect(toast.showUndo).not.toHaveBeenCalled()
      actions.next({ id: "note-closed", text: "" })
      await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS)
      expect(toast.showUndo).toHaveBeenCalledTimes(1)
      // The list would open over that Desfazer.
      expect(closed).not.toHaveBeenCalled()

      expect(marks.setNote).toHaveBeenCalledExactlyOnceWith(
        verse(3),
        "",
        cite,
        5,
      )
    })

    it("erases a new note emptied while its first save is pending", async () => {
      marks.setNote.mockReturnValue(new Promise<boolean>(() => {}))
      await open()
      actions.next({ id: "note-input", text: "A" })
      await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS)
      actions.next({ id: "note-input", text: "" })
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")

      document.dispatchEvent(new Event("visibilitychange"))

      expect(marks.setNote.mock.calls.map((call) => call[1])).toEqual(["A", ""])
    })

    it("tries again to erase a note whose erasing was refused", async () => {
      existing = { text: "Antes", to: 5, cite, updated: 1 }
      marks.setNote.mockRejectedValueOnce(new Error("quota"))
      notes.edit(verse(3), vi.fn())
      await vi.advanceTimersByTimeAsync(0)
      actions.next({ id: "note-input", text: "" })
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")

      document.dispatchEvent(new Event("visibilitychange"))
      await vi.advanceTimersByTimeAsync(0)
      document.dispatchEvent(new Event("visibilitychange"))

      expect(marks.setNote).toHaveBeenCalledTimes(2)
    })

    it("tries again when the sheet closed before the refusal came", async () => {
      existing = { text: "Antes", to: 5, cite, updated: 1 }
      let refuse: (reason: Error) => void = () => {}
      marks.setNote.mockReturnValueOnce(
        new Promise<boolean>((_, reject) => {
          refuse = reject
        }),
      )
      notes.edit(verse(3), vi.fn())
      await vi.advanceTimersByTimeAsync(0)
      actions.next({ id: "note-input", text: "" })
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")

      document.dispatchEvent(new Event("visibilitychange"))
      actions.next({ id: "note-closed", text: "" })
      refuse(new Error("quota"))
      await vi.advanceTimersByTimeAsync(0)

      expect(marks.setNote).toHaveBeenCalledTimes(2)
    })

    // iCloud's note, merged behind the refused erasing, is not this one.
    it("retries a refused erasing only on the note it was for", async () => {
      existing = { text: "Antes", to: 5, cite, updated: 1 }
      let refuse: (reason: Error) => void = () => {}
      marks.setNote.mockReturnValueOnce(
        new Promise<boolean>((_, reject) => {
          refuse = reject
        }),
      )
      notes.edit(verse(3), vi.fn())
      await vi.advanceTimersByTimeAsync(0)
      actions.next({ id: "note-input", text: "" })
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
      document.dispatchEvent(new Event("visibilitychange"))
      actions.next({ id: "note-closed", text: "" })

      existing = { text: "Do iCloud", to: 5, cite, updated: 9 }
      refuse(new Error("quota"))
      await vi.advanceTimersByTimeAsync(0)

      expect(lastCall(marks.setNote).slice(1)).toEqual([
        "",
        cite,
        5,
        undefined,
        2,
      ])
      expect(toast.showUndo).not.toHaveBeenCalled()
    })

    it("does not erase over text saved since the refused erasing", async () => {
      existing = { text: "Antes", to: 5, cite, updated: 1 }
      let refuse: (reason: Error) => void = () => {}
      marks.setNote.mockReturnValueOnce(
        new Promise<boolean>((_, reject) => {
          refuse = reject
        }),
      )
      notes.edit(verse(3), vi.fn())
      await vi.advanceTimersByTimeAsync(0)
      actions.next({ id: "note-input", text: "" })
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")

      document.dispatchEvent(new Event("visibilitychange"))
      actions.next({ id: "note-closed", text: "Depois" })
      refuse(new Error("quota"))
      await vi.advanceTimersByTimeAsync(0)

      expect(marks.setNote.mock.calls.map((call) => call[1])).toEqual([
        "",
        "Depois",
      ])
    })

    it("saves what is typed at once as the app goes to the background", async () => {
      await open()
      actions.next({ id: "note-input", text: "Agora" })
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
      document.dispatchEvent(new Event("visibilitychange"))

      expect(marks.setNote).toHaveBeenCalledExactlyOnceWith(
        chosen[0],
        "Agora",
        cite,
        5,
        undefined,
      )
    })

    it("tries a refused save again as the sheet closes", async () => {
      marks.setNote.mockRejectedValueOnce(new Error("full"))
      await open()
      actions.next({ id: "note-input", text: "A" })
      await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS)
      actions.next({ id: "note-closed", text: "A" })

      expect(marks.setNote).toHaveBeenCalledTimes(2)
    })

    // A private window has no IndexedDB: once is enough.
    it("warns once that a note is kept only until the app closes", async () => {
      marks.setNote.mockResolvedValue(false)
      await open()
      actions.next({ id: "note-input", text: "A" })
      await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS)
      actions.next({ id: "note-input", text: "AB" })
      await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS)

      expect(toast.show).toHaveBeenCalledTimes(1)
      expect(toast.show).toHaveBeenCalledWith("A nota fica só até fechar a app")
    })

    it("says so when a note could not be saved", async () => {
      marks.setNote.mockRejectedValue(new Error("full"))
      await open()
      actions.next({ id: "note-closed", text: "A" })
      await vi.advanceTimersByTimeAsync(0)

      expect(toast.show).toHaveBeenCalledWith("Não foi possível guardar a nota")
    })
  })
})
