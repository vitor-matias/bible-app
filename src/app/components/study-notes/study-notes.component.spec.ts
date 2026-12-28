import { signal } from "@angular/core"
import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { provideRouter } from "@angular/router"
import { DatabaseService } from "../../services/database.service"
import {
  MAX_TITLE,
  type Mark,
  MarksService,
} from "../../services/marks.service"
import { ToastService } from "../../services/toast.service"
import { VerseSelectionService } from "../../services/verse-selection.service"
import { createSpyObj, type SpyObj } from "../../testing/spy-obj"
import { widestSpacing } from "../../testing/widest-spacing"
import { NOTES_TAB_SAVE_MS, StudyNotesComponent } from "./study-notes.component"

const BOOK: Book = {
  id: "mat",
  name: "Evangelho de São Mateus",
  shortName: "Mateus",
  abrv: "Mt",
  chapterCount: 28,
}

const verse = (number: number, chapterNumber = 5): Verse => ({
  bookId: "mat",
  chapterNumber,
  number,
  verseLabel: String(number),
  text: [],
})
const chapterOf = (number: number): Chapter => ({
  bookId: "mat",
  number,
  verses: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => verse(n, number)),
})
const CHAPTER_5 = chapterOf(5)
const CHAPTER_6 = chapterOf(6)

const note = (
  verseNumber: number,
  text: string,
  extra: Partial<NonNullable<Mark["note"]>> = {},
  chapter = 5,
): Mark => ({
  bookId: "mat",
  chapter,
  verse: verseNumber,
  note: {
    text,
    cite: {
      label: `Mateus ${chapter},${verseNumber}`,
      link: { verseStart: verseNumber },
    },
    updated: 100,
    ...extra,
  },
})

describe("StudyNotesComponent", () => {
  let fixture: ComponentFixture<StudyNotesComponent>
  let stored: Mark[]
  let db: SpyObj<DatabaseService>
  let toast: SpyObj<ToastService>
  let chosen: ReturnType<typeof signal<readonly Verse[]>>
  let loadGate: Promise<void>
  let openGate: () => void
  /** Writes to the store fail while this is set. */
  let failing: boolean
  /** Writes wait for this: a slow disk. */
  let held: Promise<void>

  const select = (...numbers: number[]) =>
    chosen.set(numbers.map((n) => verse(n, chapter().number)))
  let chapterNow = CHAPTER_5
  const chapter = () => chapterNow
  const el = (selector: string) =>
    fixture.nativeElement.querySelector(selector) as HTMLElement | null
  const field = () => el("#study-note-text") as HTMLTextAreaElement
  const titleField = () => el("#study-note-title") as HTMLInputElement
  const savedNote = (verseNumber: number, chapterNumber = 5) =>
    stored.find((m) => m.verse === verseNumber && m.chapter === chapterNumber)
      ?.note
  /** Lets promises, effects and timers that are due run, then draws. */
  const settle = async (ms = 0) => {
    await vi.advanceTimersByTimeAsync(ms)
    fixture.detectChanges()
    await vi.advanceTimersByTimeAsync(0)
    fixture.detectChanges()
  }
  const type = async (value: string, input: HTMLElement = field()) => {
    ;(input as HTMLTextAreaElement).value = value
    input.dispatchEvent(new Event("input"))
    await settle()
  }
  const blur = async (input: HTMLElement = field()) => {
    input.dispatchEvent(new Event("blur"))
    await settle()
  }
  const setChapter = async (next: Chapter) => {
    chapterNow = next
    chosen.set([])
    fixture.componentRef.setInput("chapter", next)
    await settle()
  }

  /** `loaded` false until `openGate()` when `late`. */
  const start = async (marks: Mark[], late = false) => {
    stored = marks
    loadGate = late
      ? new Promise<void>((resolve) => {
          openGate = resolve
        })
      : Promise.resolve()
    chosen = signal<readonly Verse[]>([])
    chapterNow = CHAPTER_5
    const spy = createSpyObj("DatabaseService", ["getAll", "update"])
    spy.getAll.mockImplementation(async () => {
      await loadGate
      return [...stored]
    })
    spy.update.mockImplementation(
      async (_s: string, _k: unknown, change: (m: Mark[]) => Mark[]) => {
        await held
        if (failing) throw new Error("disk full")
        stored = change([...stored])
        return [...stored]
      },
    )
    db = spy as unknown as SpyObj<DatabaseService>
    toast = createSpyObj<ToastService>("ToastService", ["show", "showUndo"])
    const selection = {
      verses: chosen.asReadonly(),
      citation: (verses: readonly Verse[]) =>
        verses.length
          ? {
              label: `Mateus ${verses[0].chapterNumber},${verses[0].number}${
                verses.length > 1 ? `-${verses[verses.length - 1].number}` : ""
              }`,
              link: { verseStart: verses[0].number },
            }
          : undefined,
      between: (from: Verse, to: Verse) =>
        chapter().verses?.filter(
          (v) => v.number >= from.number && v.number <= to.number,
        ) ?? [],
      choose: (numbers: readonly number[]) =>
        chosen.set(
          chapter().verses?.filter((v) => numbers.includes(v.number)) ?? [],
        ),
    }
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: DatabaseService, useValue: db },
        { provide: ToastService, useValue: toast },
        { provide: VerseSelectionService, useValue: selection },
      ],
    })
    fixture = TestBed.createComponent(StudyNotesComponent)
    fixture.componentRef.setInput("book", BOOK)
    fixture.componentRef.setInput("chapter", CHAPTER_5)
    await settle()
  }

  afterEach(() => {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith("offline-bible-note-draft:")) localStorage.removeItem(k)
    }
  })

  beforeEach(() => {
    vi.useFakeTimers()
    failing = false
    held = Promise.resolve()
  })

  describe("the note of the verse chosen", () => {
    it("says what to do when nothing is chosen, and has no field", async () => {
      await start([])

      expect(el(".how-to")?.textContent).toMatch(/num versículo para escrever/)
      expect(field()).toBeNull()
    })

    it("shows its note, in place, under the passage's citation", async () => {
      await start([note(3, "Bem-aventurados", { title: "Pobres" })])
      select(3)
      await settle()

      expect(el(".editor .group-label")?.textContent).toContain("Mateus 5,3")
      expect(field().value).toBe("Bem-aventurados")
      expect(titleField().value).toBe("Pobres")
      expect(titleField().maxLength).toBe(MAX_TITLE)
    })

    // One verse of a note over three: the edit saved it as that verse's alone.
    it("keeps a note's range when only its first verse is chosen", async () => {
      const cite = { label: "Mateus 5,3-5", link: { verseStart: 3 } }
      await start([note(3, "Antes", { to: 5, cite })])
      select(3)
      await settle()
      await type("Depois")
      await blur()

      expect(savedNote(3)).toEqual(
        expect.objectContaining({ text: "Depois", to: 5, cite }),
      )
    })

    it("cites every verse up to the last of a scattered pick", async () => {
      await start([])
      select(3, 7)
      await settle()
      await type("Nota")
      await blur()

      expect(savedNote(3)?.to).toBe(7)
      expect(savedNote(3)?.cite.label).toBe("Mateus 5,3-7")
    })

    it("names a range by the verses chosen, and keeps it when saved", async () => {
      await start([])
      select(3, 4, 5)
      await settle()
      await type("Todo o trecho")
      await blur()

      expect(el(".editor .group-label")?.textContent).toContain("Mateus 5,3-5")
      expect(savedNote(3)?.to).toBe(5)
      expect(savedNote(3)?.text).toBe("Todo o trecho")
    })
  })

  describe("saving", () => {
    // Typing pauses: about a second, not at every key.
    it("saves when typing pauses, and not before", async () => {
      await start([])
      select(3)
      await settle()

      await type("Um")
      await settle(NOTES_TAB_SAVE_MS - 100)
      expect(db.update).not.toHaveBeenCalled()
      await type("Uma nota")
      await settle(NOTES_TAB_SAVE_MS - 100)
      expect(db.update).not.toHaveBeenCalled()
      await settle(200)

      expect(savedNote(3)?.text).toBe("Uma nota")
      expect(db.update).toHaveBeenCalledTimes(1)
    })

    // Typed on while the first write is still on its way to the disk.
    it("writes what was typed while an earlier write was in flight", async () => {
      await start([])
      select(3)
      await settle()
      let release: () => void = () => {}
      held = new Promise<void>((resolve) => {
        release = resolve
      })
      await type("Um")
      await settle(NOTES_TAB_SAVE_MS)
      await type("Um dois")
      release()
      await settle(NOTES_TAB_SAVE_MS * 2)

      expect(savedNote(3)?.text).toBe("Um dois")
    })

    // Back to what is stored while a write is still on its way.
    it("writes the text it was changed back to while a write was in flight", async () => {
      await start([note(3, "abc")])
      select(3)
      await settle()
      let release: () => void = () => {}
      held = new Promise<void>((resolve) => {
        release = resolve
      })
      await type("abcd")
      await settle(NOTES_TAB_SAVE_MS)
      await type("abc")
      await blur()
      release()
      await settle(NOTES_TAB_SAVE_MS * 2)

      expect(savedNote(3)?.text).toBe("abc")
    })

    it("takes a note away that was erased while its first write was in flight", async () => {
      await start([])
      select(3)
      await settle()
      let release: () => void = () => {}
      held = new Promise<void>((resolve) => {
        release = resolve
      })
      await type("abc")
      await settle(NOTES_TAB_SAVE_MS)
      await type("")
      await blur()
      release()
      await settle(NOTES_TAB_SAVE_MS * 2)

      expect(savedNote(3)).toBeUndefined()
    })

    it("saves the title with the text", async () => {
      await start([])
      select(3)
      await settle()
      await type("Texto")
      await type("Título", titleField())
      await blur(titleField())

      expect(savedNote(3)).toMatchObject({ text: "Texto", title: "Título" })
    })

    // Leaving the field by clicking on the text, which is how a verse is chosen.
    it("saves on blur at once", async () => {
      await start([])
      select(3)
      await settle()
      await type("Agora")
      await blur()

      expect(savedNote(3)?.text).toBe("Agora")
    })

    // The fault: the save went to whatever was chosen when the timer ran.
    it("saves to the verse the text was typed for when another is chosen at once", async () => {
      await start([note(4, "Da quarta")])
      select(3)
      await settle()
      await type("Da terceira")
      select(4)
      await settle()

      expect(savedNote(3)?.text).toBe("Da terceira")
      expect(savedNote(4)?.text).toBe("Da quarta")
      expect(field().value).toBe("Da quarta")
      await settle(NOTES_TAB_SAVE_MS * 2)
      expect(savedNote(4)?.text).toBe("Da quarta")
    })

    it("keeps each note with its own verse through quick switching", async () => {
      await start([])
      select(3)
      await settle()
      await type("A")
      select(4)
      await settle()
      await type("B")
      select(5)
      await settle()
      await type("C")
      select(6)
      await settle(NOTES_TAB_SAVE_MS * 2)

      expect([3, 4, 5].map((n) => savedNote(n)?.text)).toEqual(["A", "B", "C"])
      expect(savedNote(6)).toBeUndefined()
    })

    // The chapter changes under the field: the verse chosen goes with it.
    it("saves when the chapter changes, to the verse of the chapter it was typed in", async () => {
      await start([])
      select(3)
      await settle()
      await type("No cinco")
      await setChapter(CHAPTER_6)

      expect(savedNote(3, 5)?.text).toBe("No cinco")
      expect(savedNote(3, 6)).toBeUndefined()
    })

    // The tab changes, the panel closes, study mode closes, the window narrows:
    // the component goes in each.
    it("saves when the tab, the panel or study mode closes", async () => {
      await start([])
      select(3)
      await settle()
      await type("Antes de fechar")
      fixture.destroy()
      await settle()

      expect(savedNote(3)?.text).toBe("Antes de fechar")
    })

    it("saves when the panel is folded", async () => {
      await start([])
      select(3)
      await settle()
      await type("Antes de dobrar")
      fixture.componentRef.setInput("folded", true)
      await settle()

      expect(savedNote(3)?.text).toBe("Antes de dobrar")
    })

    it("saves when the page is hidden", async () => {
      await start([])
      select(3)
      await settle()
      await type("Página a sair")
      window.dispatchEvent(new Event("pagehide"))
      await settle()

      expect(savedNote(3)?.text).toBe("Página a sair")
    })

    it("saves when the page goes to the background", async () => {
      await start([])
      select(3)
      await settle()
      await type("Outro separador")
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
      document.dispatchEvent(new Event("visibilitychange"))
      await settle()

      expect(savedNote(3)?.text).toBe("Outro separador")
    })

    // The fault: a field drawn before the marks were read, saved empty, took
    // the note stored with it.
    it("writes nothing before the marks are loaded, and shows the note when they are", async () => {
      await start([note(3, "Guardada")], true)
      select(3)
      await settle()

      expect(field()).toBeNull()
      expect(el(".panel-empty")?.textContent).toMatch(/A carregar/)
      window.dispatchEvent(new Event("pagehide"))
      await settle()
      expect(db.update).not.toHaveBeenCalled()

      openGate()
      await settle()

      expect(field().value).toBe("Guardada")
      expect(savedNote(3)?.text).toBe("Guardada")
      expect(db.update).not.toHaveBeenCalled()
    })

    it("writes nothing for a note that did not change", async () => {
      await start([note(3, "Igual")])
      select(3)
      await settle()
      await blur()
      await type("Igual mas diferente")
      await type("Igual")
      await blur()
      select(4)
      await settle()
      window.dispatchEvent(new Event("pagehide"))
      await settle(NOTES_TAB_SAVE_MS * 2)

      expect(db.update).not.toHaveBeenCalled()
    })

    // It stopped taking letters and still said only «Guardado».
    it("says so when the note is as long as one can be", async () => {
      await start([])
      select(3)
      await settle()
      await type("a".repeat(20_000))

      expect(el(".status")?.textContent).toContain("Chegou ao limite")
      expect(el("[role=status]")?.textContent).toContain("Chegou ao limite")
      await type("a")
      expect(el(".status")?.textContent).not.toContain("Chegou ao limite")
    })

    it("says «Guardado» quietly, and tells a screen reader once per note", async () => {
      await start([])
      select(3)
      await settle()
      await type("Um")
      await blur()

      expect(el(".status")?.textContent?.trim()).toBe("Guardado")
      expect(el("[role=status]")?.textContent).toBe("Nota guardada.")
      // The next save of the same note is not announced again.
      await type("Dois")
      await blur()
      expect(el(".status")?.textContent?.trim()).toBe("Guardado")
      expect(el("[role=status]")?.textContent).toBe("Nota guardada.")
      const live = el("[role=status]")
      expect(live?.getAttribute("aria-live")).toBeNull()
      expect(el(".status")?.getAttribute("role")).toBeNull()
    })
  })

  describe("emptying the text", () => {
    // Someone between words may have cleared the box to start the sentence over.
    it("does not take the note away while the reader pauses", async () => {
      await start([note(3, "Escrita")])
      select(3)
      await settle()
      await type("")
      await settle(NOTES_TAB_SAVE_MS * 3)

      expect(savedNote(3)?.text).toBe("Escrita")
      expect(toast.showUndo).not.toHaveBeenCalled()
      await type("Outra frase")
      await settle(NOTES_TAB_SAVE_MS * 2)
      expect(savedNote(3)?.text).toBe("Outra frase")
    })

    it("takes it away on leaving, with «Nota apagada» and Desfazer", async () => {
      await start([note(3, "Escrita", { title: "T" })])
      select(3)
      await settle()
      await type("")
      await blur()

      expect(savedNote(3)).toBeUndefined()
      expect(toast.showUndo).toHaveBeenCalledOnce()
      expect(toast.showUndo.mock.calls[0][0]).toBe("Nota apagada")

      // Desfazer puts the note back, and the field shows it again.
      toast.showUndo.mock.calls[0][2]()
      await settle()
      expect(savedNote(3)).toMatchObject({ text: "Escrita", title: "T" })
      expect(field().value).toBe("Escrita")
    })

    it("takes it away when another verse is chosen, from the verse it was emptied for", async () => {
      await start([note(3, "Escrita"), note(4, "Vizinha")])
      select(3)
      await settle()
      await type("")
      select(4)
      await settle()

      expect(savedNote(3)).toBeUndefined()
      expect(savedNote(4)?.text).toBe("Vizinha")
      expect(toast.showUndo).toHaveBeenCalledOnce()
    })

    it("deletes the note from «Apagar nota», with Desfazer, and only when there is one", async () => {
      await start([note(3, "Escrita")])
      select(4)
      await settle()
      expect(document.body.textContent).not.toContain("Apagar nota")

      select(3)
      await settle()
      await type("meio escrito")
      const button = Array.from(
        document.body.querySelectorAll<HTMLButtonElement>("button"),
      ).find((el) => el.textContent?.includes("Apagar nota"))
      button?.click()
      await settle(NOTES_TAB_SAVE_MS * 3)

      expect(savedNote(3)).toBeUndefined()
      expect(toast.showUndo).toHaveBeenCalledOnce()
      expect(toast.showUndo.mock.calls[0][0]).toBe("Nota apagada")
    })

    it("has nothing to take away from a verse with no note", async () => {
      await start([])
      select(3)
      await settle()
      await type("x")
      await type("")
      await blur()

      expect(db.update).not.toHaveBeenCalled()
      expect(toast.showUndo).not.toHaveBeenCalled()
    })
  })

  describe("a title with no text", () => {
    // It cannot be a note of its own, and would go with the verse.
    it("becomes the note's text when the reader leaves, rather than being lost", async () => {
      await start([])
      select(3)
      await settle()
      await type("Só o título", titleField())
      await blur(titleField())

      expect(savedNote(3)?.text).toBe("Só o título")
      expect(savedNote(3)?.title).toBeUndefined()
      expect(field().value).toBe("Só o título")
      expect(titleField().value).toBe("")
    })

    it("becomes the note's text when another verse is chosen", async () => {
      await start([])
      select(3)
      await settle()
      await type("Título solto", titleField())
      select(4)
      await settle()

      expect(savedNote(3)?.text).toBe("Título solto")
    })

    // Going from the title to the text is not leaving: the text is next.
    it("stays a title while the reader moves on to the text", async () => {
      await start([])
      select(3)
      await settle()
      await type("Título", titleField())
      titleField().dispatchEvent(
        new FocusEvent("blur", { relatedTarget: field() }),
      )
      await settle(NOTES_TAB_SAVE_MS * 2)

      expect(db.update).not.toHaveBeenCalled()
      expect(titleField().value).toBe("Título")
    })
  })

  describe("a save that fails", () => {
    beforeEach(() => vi.spyOn(console, "error").mockReturnValue(undefined))

    it("keeps the text in the field, says so, and writes it on the next change", async () => {
      await start([])
      select(3)
      await settle()
      failing = true
      await type("Não perder")
      await blur()

      expect(field().value).toBe("Não perder")
      expect(el(".status")?.textContent).toMatch(/Não foi possível guardar/)
      expect(savedNote(3)).toBeUndefined()

      failing = false
      await type("Não perder isto")
      await settle(NOTES_TAB_SAVE_MS)

      expect(savedNote(3)?.text).toBe("Não perder isto")
      expect(el(".status")?.textContent?.trim()).toBe("Guardado")
    })

    it("tries again on leaving, with the same text", async () => {
      await start([])
      select(3)
      await settle()
      failing = true
      await type("Ainda aqui")
      await blur()
      failing = false
      select(4)
      await settle()

      expect(savedNote(3)?.text).toBe("Ainda aqui")
    })

    it("says so when the field has gone before the write failed", async () => {
      await start([])
      select(3)
      await settle()
      failing = true
      await type("Perdida?")
      fixture.destroy()
      await settle()

      expect(toast.show).toHaveBeenCalledWith("Não foi possível guardar a nota")
    })
  })

  describe("the same note in two tabs", () => {
    // What the service does when another tab posts on MARKS_CHANNEL: reads the
    // store again. The message itself arrives on the real clock, which the
    // fake one would not let through.
    const otherTabWrites = async (marks: Mark[]) => {
      stored = marks
      const channel = (
        TestBed.inject(MarksService) as unknown as {
          channel: BroadcastChannel
        }
      ).channel
      channel.onmessage?.(new MessageEvent("message", { data: "changed" }))
      await settle()
    }

    it("shows another tab's change while the field is untouched", async () => {
      await start([note(3, "Antes")])
      select(3)
      await settle()
      await otherTabWrites([note(3, "Depois", { updated: 200 })])

      expect(field().value).toBe("Depois")
    })

    it("leaves what the reader is typing alone, and their save is the newer", async () => {
      await start([note(3, "Antes")])
      select(3)
      await settle()
      await type("Antes e mais")
      await otherTabWrites([note(3, "Da outra", { updated: 200 })])

      expect(field().value).toBe("Antes e mais")
      await settle(NOTES_TAB_SAVE_MS)
      expect(savedNote(3)?.text).toBe("Antes e mais")
      expect(savedNote(3)?.updated).toBeGreaterThan(200)
    })

    it("shows the note the other tab deleted, as gone, while untouched", async () => {
      await start([note(3, "Antes")])
      select(3)
      await settle()
      await otherTabWrites([])

      expect(field().value).toBe("")
    })

    // Its own save coming back through the channel is not "someone else's".
    it("does not clobber a later keystroke with its own save coming back", async () => {
      await start([])
      select(3)
      await settle()
      await type("Um")
      await settle(NOTES_TAB_SAVE_MS)
      await type("Um dois")
      await otherTabWrites([...stored])

      expect(field().value).toBe("Um dois")
    })
  })

  describe("this chapter's notes", () => {
    it("lists them in verse order, with reference, title and text", async () => {
      await start([
        note(7, "Sete"),
        note(2, "Dois", { title: "Título dois" }),
        note(1, "Outro capítulo", {}, 6),
      ])

      const items = Array.from(
        fixture.nativeElement.querySelectorAll(".note-item"),
      ) as HTMLElement[]
      expect(
        items.map((i) => i.querySelector(".note-ref")?.textContent),
      ).toEqual(["Mateus 5,2", "Mateus 5,7"])
      expect(items[0].querySelector(".note-title")?.textContent).toBe(
        "Título dois",
      )
      expect(items[0].querySelector(".note-text")?.textContent).toBe("Dois")
    })

    it("spaces a note's preview as the reader chose", async () => {
      await start([note(2, "Dois")])

      const spacing = widestSpacing(
        fixture.nativeElement.querySelector(".note-text"),
      )
      expect(spacing.leading).toBeCloseTo(1.5 * 1.3, 2)
      expect(spacing.tracking).toBeCloseTo(0.08, 2)
    })

    it("says there are none", async () => {
      await start([])

      expect(el(".chapter-notes .panel-empty")?.textContent).toMatch(
        /Ainda não há notas/,
      )
    })

    it("chooses the verse of a note, and puts the caret in its text", async () => {
      await start([note(2, "Dois"), note(6, "Seis")])
      document.body.append(fixture.nativeElement)
      ;(
        fixture.nativeElement.querySelectorAll(".note-item")[1] as HTMLElement
      ).click()
      await settle()

      expect(chosen().map((v) => v.number)).toEqual([6])
      expect(field().value).toBe("Seis")
      expect(document.activeElement).toBe(field())
      fixture.nativeElement.remove()
    })

    it("chooses all the verses of a note over a range", async () => {
      const cite = { label: "Mateus 5,3-5", link: { verseStart: 3 } }
      await start([note(3, "Trecho", { to: 5, cite })])
      ;(el(".note-item") as HTMLElement).click()
      await settle()

      expect(chosen().map((v) => v.number)).toEqual([3, 4, 5])
      expect(el(".editor .group-label")?.textContent).toContain("Mateus 5,3-5")
    })

    it("links to all of them", async () => {
      await start([])

      expect(el(".all-notes a")?.getAttribute("href")).toBe("/notas")
    })
  })

  it("warns, as the notes page does, when notes are kept for this visit only", async () => {
    await start([])
    select(3)
    await settle()
    // No IndexedDB: the write fails once, and the marks are held in memory.
    vi.spyOn(console, "error").mockReturnValue(undefined)
    failing = true
    await type("Só nesta visita")
    await blur()
    failing = false

    expect(TestBed.inject(MarksService).unsaved()).toBe(true)
    expect(el(".warning")?.getAttribute("role")).toBe("alert")
    expect(el(".warning")?.textContent).toMatch(/só ficam guardadas até fechar/)
  })
})
