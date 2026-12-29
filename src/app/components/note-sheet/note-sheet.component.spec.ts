import { signal } from "@angular/core"
import { type ComponentFixture, TestBed } from "@angular/core/testing"
import {
  MAT_BOTTOM_SHEET_DATA,
  MatBottomSheetRef,
} from "@angular/material/bottom-sheet"
import { Subject } from "rxjs"
import { BibleReferenceService } from "../../services/bible-reference.service"
import { BookService } from "../../services/book.service"
import { MAX_NOTE } from "../../services/marks.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import { PodcastPlayerService } from "../../services/podcast-player.service"
import { ToastService } from "../../services/toast.service"
import {
  NOTE_SAVE_MS,
  NoteSheetComponent,
  type NoteSheetData,
} from "./note-sheet.component"

describe("NoteSheetComponent", () => {
  let fixture: ComponentFixture<NoteSheetComponent>
  let dismissed: Subject<void>
  let ref: { dismiss: ReturnType<typeof vi.fn>; afterDismissed: () => unknown }
  let save: ReturnType<typeof vi.fn>
  let remove: ReturnType<typeof vi.fn>
  let toast: {
    show: ReturnType<typeof vi.fn>
    showReturn: ReturnType<typeof vi.fn>
    bringToFront: ReturnType<typeof vi.fn>
  }

  const host = () => fixture.nativeElement as HTMLElement
  const field = () => host().querySelector("textarea") as HTMLTextAreaElement
  const status = () => host().querySelector("[role=status]")?.textContent
  const button = (name: string) =>
    [...host().querySelectorAll("button")].find(
      (b) =>
        b.textContent?.includes(name) || b.getAttribute("aria-label") === name,
    )
  const type = (text: string) => {
    field().value = text
    field().dispatchEvent(new Event("input"))
  }
  const settle = async () => {
    await vi.advanceTimersByTimeAsync(0)
    fixture.detectChanges()
  }

  const create = (data: Partial<NoteSheetData> = {}) => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: MAT_BOTTOM_SHEET_DATA,
          useValue: { title: "Mateus 5,3", text: "", save, remove, ...data },
        },
        { provide: MatBottomSheetRef, useValue: ref },
        { provide: ToastService, useValue: toast },
      ],
    })
    fixture = TestBed.createComponent(NoteSheetComponent)
    fixture.detectChanges()
  }

  beforeEach(() => {
    vi.useFakeTimers()
    dismissed = new Subject<void>()
    ref = {
      dismiss: vi.fn().mockName("dismiss"),
      afterDismissed: () => dismissed.asObservable(),
    }
    save = vi.fn().mockName("save").mockResolvedValue(true)
    remove = vi.fn().mockName("remove")
    toast = {
      show: vi.fn().mockName("show"),
      showReturn: vi.fn(),
      bringToFront: vi.fn(),
    }
  })

  // The Material theme's brown, which specs don't load, was lost on the dark sheet.
  it("draws the close button in the text's colour", () => {
    create()
    const close = host().querySelector('[aria-label="Fechar"]') as Element

    expect(
      getComputedStyle(close).getPropertyValue("--mat-icon-button-icon-color"),
    ).toBe(getComputedStyle(close).getPropertyValue("--text-color"))
  })

  it("shows the verse being written about", () => {
    create({ quote: "Felizes os pobres" })

    expect(host().querySelector(".quote")?.textContent).toBe(
      "Felizes os pobres",
    )
  })

  describe("with the verse's footnotes", () => {
    const verse = {
      bookId: "mat",
      chapterNumber: 5,
      number: 3,
      text: [],
    } as unknown as Verse
    const footnotes = {
      footnotes: [{ type: "footnote" as const, reference: "a", text: "Nota" }],
      verse,
    }

    it("reads them above the field", () => {
      TestBed.overrideProvider(BibleReferenceService, {
        useValue: { extract: () => [] },
      })
      TestBed.overrideProvider(BookService, { useValue: {} })
      create({ footnotes })

      const list = host().querySelector("footnotes-list")
      expect(list?.textContent).toContain("Nota")
      expect(list?.compareDocumentPosition(field()) ?? 0).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      )
    })

    it("has the note and «Apagar nota» first from the pencil, to Tab and to a screen reader", () => {
      TestBed.overrideProvider(BibleReferenceService, {
        useValue: { extract: () => [] },
      })
      TestBed.overrideProvider(BookService, { useValue: {} })
      create({ footnotes, noteFirst: true, text: "Antes" })

      const parts = [
        ...host().querySelectorAll("h3, textarea, button, footnotes-list"),
      ].map(
        (el) =>
          el.getAttribute("aria-label") ??
          (el.tagName === "H3" || el.tagName === "BUTTON"
            ? el.textContent?.trim().replace(/^delete/, "")
            : el.tagName.toLowerCase()),
      )
      expect(parts).toEqual([
        "Fechar",
        "Notas pessoais",
        "textarea",
        "Apagar nota",
        "Notas de rodapé",
        "footnotes-list",
      ])
    })

    it("grows the field to show a long note from the pencil, up to a height", async () => {
      TestBed.overrideProvider(BibleReferenceService, {
        useValue: { extract: () => [] },
      })
      TestBed.overrideProvider(BookService, { useValue: {} })
      create({
        footnotes,
        noteFirst: true,
        text: "Uma linha.\n".repeat(40),
      })
      await settle()

      // Six rows as it was, about ten ems: more now, and no more than fourteen.
      const em = Number.parseFloat(getComputedStyle(field()).fontSize)
      expect(field().offsetHeight).toBeGreaterThan(11 * em)
      expect(field().offsetHeight).toBeLessThanOrEqual(14 * em + 1)
    })

    it("names no parts from the footnote marker", () => {
      TestBed.overrideProvider(BibleReferenceService, {
        useValue: { extract: () => [] },
      })
      TestBed.overrideProvider(BookService, { useValue: {} })
      create({ footnotes })

      expect(host().querySelector("h3")).toBeNull()
    })

    it("closes, and offers the way back, when a reference is followed", () => {
      create({ footnotes })
      fixture.componentInstance.followReference()

      expect(ref.dismiss).toHaveBeenCalledOnce()
      expect(toast.showReturn).toHaveBeenCalledWith(verse)
    })

    // A verse's footnotes open here: +365 played on under them.
    it("holds +365 while they are read, and stays paused after a reference", () => {
      const release = vi.fn()
      TestBed.overrideProvider(PodcastPlayerService, {
        useValue: { hold: () => release },
      })
      create({ footnotes })
      expect(release).not.toHaveBeenCalled()

      fixture.componentInstance.followReference()
      dismissed.next()
      expect(release).toHaveBeenCalledWith(false)
    })

    it("shows no list for a verse without footnotes", () => {
      create()

      expect(host().querySelector("footnotes-list")).toBeNull()
    })
  })

  // Opened over a way back, whose button the sheet's backdrop would cover.
  it("puts a toast's way back above itself on opening, with footnotes to follow", async () => {
    create({
      footnotes: { footnotes: [], verse: { text: [] } as unknown as Verse },
    })
    await fixture.whenStable()

    expect(toast.bringToFront).toHaveBeenCalled()
  })

  // A field alone has no references to follow: the toast would cover it.
  it("leaves toasts under a note without footnotes", async () => {
    create()
    await fixture.whenStable()

    expect(toast.bringToFront).not.toHaveBeenCalled()
  })

  // The advice to keep a copy is on «As minhas notas», not over the field.
  it("says on opening that the note saves itself", () => {
    create()

    expect(status()).toBe("A nota guarda-se sozinha.")
  })

  it("says in the apps that the note is kept, once saved", async () => {
    TestBed.overrideProvider(NativeChromeService, {
      useValue: { enabled: true },
    })
    create()
    type("Já")
    window.dispatchEvent(new Event("pagehide"))
    await settle()

    expect(status()).toBe("Nota guardada.")
  })

  it("stops the field at the longest note kept", () => {
    create({ text: "" })

    expect(field().maxLength).toBe(MAX_NOTE)
  })

  // It stopped taking letters and still said only that the note was saved.
  it("says so when the note is as long as one can be", () => {
    create({ text: "a".repeat(MAX_NOTE - 1) })
    expect(status()).not.toContain("limite")

    type("a".repeat(MAX_NOTE))
    fixture.detectChanges()
    expect(status()).toContain("Chegou ao limite de 20\u00a0000 caracteres")
  })

  it("shows the passage and the note so far", () => {
    create({ text: "Antes" })

    expect(host().querySelector("h2")?.textContent).toBe("Mateus 5,3")
    expect(field().value).toBe("Antes")
    expect(status()).toBe("A nota guarda-se sozinha.")
  })

  // In the headings' red, "Guardado" read as an error.
  it("says where the note is kept in a quiet grey, not the headings' red", () => {
    create({ text: "" })
    const red = document.createElement("span")
    red.style.color = "var(--text-secondary)"
    document.body.append(red)
    const line = host().querySelector(".status") as HTMLElement

    expect(getComputedStyle(line).color).not.toBe(getComputedStyle(red).color)
    red.remove()
  })

  // Typing saved on every key.
  it("saves once, a moment after typing stops", async () => {
    create()
    type("A")
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS - 1)
    type("AB")
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS - 1)
    expect(save).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith("AB")
  })

  // A swipe or a tap outside closes it within the pause.
  it("saves what was typed last when the sheet is dismissed", () => {
    create()
    type("Já")
    dismissed.next()

    expect(save).toHaveBeenCalledWith("Já")
  })

  it("saves as it closes when opened over more verses, typed or not", () => {
    create({ text: "Antes", unsaved: true })
    expect(save).not.toHaveBeenCalled()
    dismissed.next()
    expect(save).toHaveBeenCalledExactlyOnceWith("Antes")
  })

  // Back through the back/forward cache, the sheet is still up.
  it("does not blame another tab for what it erased as the page went", async () => {
    const stored = signal<string | undefined>("Paz")
    create({ text: "Paz", stored, remove: () => stored.set(undefined) })
    await settle()
    type("")

    window.dispatchEvent(new Event("pagehide"))
    await settle()

    expect(document.body.textContent).not.toContain("noutro separador")
  })

  // Two tabs on one note: the last to save silently replaced the other's text.
  it("takes what another tab wrote, unless something is being typed", async () => {
    const stored = signal<string | undefined>("Paz")
    create({ text: "Paz", stored })
    stored.set("Paz e bem")
    await settle()
    expect(field().value).toBe("Paz e bem")

    type("Paz e bem!")
    stored.set("Outra")
    await settle()
    expect(field().value).toBe("Paz e bem!")

    // Its own save, not yet in the store: the older text stays out.
    let finish = (_kept: boolean) => {}
    save.mockReturnValue(
      new Promise<boolean>((resolve) => {
        finish = resolve
      }),
    )
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS)
    expect(save).toHaveBeenLastCalledWith("Paz e bem!")
    stored.set("Paz")
    await settle()
    expect(field().value).toBe("Paz e bem!")
    finish(true)
    stored.set("Paz e bem!")
    await settle()
    stored.set("De outro separador")
    await settle()
    expect(field().value).toBe("De outro separador")

    // Deleted there: what is here is not lost with it.
    stored.set(undefined)
    await settle()
    expect(field().value).toBe("De outro separador")
    // Said, or typing on brought the note back without a word.
    expect(status()).toContain("Esta nota foi apagada noutro separador.")
    // Desfazer there.
    stored.set("De outro separador")
    await settle()
    expect(status()).toBe("Nota guardada neste navegador.")
  })

  it("says nothing of a deletion for a new note, or its own «Apagar nota»", async () => {
    const stored = signal<string | undefined>(undefined)
    create({ stored })
    await settle()
    expect(status()).toBe("A nota guarda-se sozinha.")
    fixture.destroy()
    TestBed.resetTestingModule()

    stored.set("Antes")
    create({ text: "Antes", stored })
    button("Apagar nota")?.click()
    stored.set(undefined)
    await settle()
    expect(status()).toBe("A nota guarda-se sozinha.")
  })

  it("says of a deletion elsewhere after its own erase was undone there", async () => {
    const stored = signal<string | undefined>("Antes")
    create({ text: "Antes", stored })
    await settle()
    type("")
    window.dispatchEvent(new Event("pagehide"))
    stored.set(undefined)
    await settle()
    expect(status()).not.toContain("noutro separador")

    stored.set("Antes")
    await settle()
    stored.set(undefined)
    await settle()
    expect(status()).toContain("Esta nota foi apagada noutro separador.")
  })

  it("erases again as it closes what was refused as the page went", async () => {
    remove.mockImplementationOnce((_: string, failed: () => void) => failed())
    create({ text: "Antes", stored: signal<string | undefined>("Antes") })
    await settle()
    type("")
    window.dispatchEvent(new Event("pagehide"))
    dismissed.next()
    expect(remove).toHaveBeenCalledTimes(2)
  })

  // A title or range changed elsewhere leaves the text, and only the time, to tell.
  it("retries a refused erase only on the note it was for", async () => {
    remove.mockImplementationOnce((_: string, failed: () => void) => failed())
    let version = 4
    create({
      text: "Antes",
      stored: signal<string | undefined>("Antes"),
      version: () => version,
    })
    await settle()
    type("")
    window.dispatchEvent(new Event("pagehide"))
    version = 9
    dismissed.next()
    expect(remove).toHaveBeenLastCalledWith("", expect.any(Function), 5)
  })

  it("keeps what another tab wrote since the erase was refused", async () => {
    const stored = signal<string | undefined>("Antes")
    remove.mockImplementationOnce((_: string, failed: () => void) => failed())
    create({ text: "Antes", stored })
    await settle()
    type("")
    window.dispatchEvent(new Event("pagehide"))
    stored.set("De outro separador")
    await settle()
    expect(field().value).toBe("De outro separador")
    dismissed.next()
    expect(remove).toHaveBeenCalledTimes(1)
  })

  it("saves nothing when it closes as it opened", () => {
    create({ text: "Antes" })
    dismissed.next()
    expect(save).not.toHaveBeenCalled()
  })

  // The tab closing within the pause lost the note.
  // Typed and closed within the pause: the sheet is gone as the save fails,
  // and the note looked saved.
  it("says so in a toast when the save that fails comes after closing", async () => {
    save.mockResolvedValueOnce(false)
    create()
    type("Fica até fechar")
    dismissed.next()
    await settle()
    expect(toast.show).toHaveBeenLastCalledWith(
      "A nota fica só até fechar a página",
    )

    save.mockRejectedValueOnce(new Error("quota"))
    type("Não fica")
    dismissed.next()
    await settle()
    expect(toast.show).toHaveBeenLastCalledWith(
      "Não foi possível guardar a nota",
    )
  })

  it("shows no toast while the sheet is open to say it, nor for a saved note", async () => {
    save.mockResolvedValueOnce(false)
    create()
    type("Aberta")
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS)
    type("Guardada")
    dismissed.next()
    await settle()

    expect(toast.show).not.toHaveBeenCalled()
  })

  it("saves on pagehide", () => {
    create()
    type("Já")
    window.dispatchEvent(new Event("pagehide"))

    expect(save).toHaveBeenCalledWith("Já")
  })

  it("saves when it is destroyed, and not twice", async () => {
    create()
    type("Já")
    fixture.destroy()
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS * 2)

    expect(save).toHaveBeenCalledTimes(1)
  })

  // Opening and closing it with no typing wrote the note again.
  it("saves nothing when nothing was typed", async () => {
    create({ text: "Antes" })
    button("Fechar")?.click()
    dismissed.next()
    fixture.destroy()
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS * 2)

    expect(save).not.toHaveBeenCalled()
    expect(ref.dismiss).toHaveBeenCalled()
  })

  it("says where a note is kept, and when it is not kept", async () => {
    create()
    type("Já")
    window.dispatchEvent(new Event("pagehide"))
    await settle()
    expect(status()).toBe("Nota guardada neste navegador.")

    save.mockResolvedValue(false)
    type("Já!")
    window.dispatchEvent(new Event("pagehide"))
    await settle()
    expect(status()).toBe(
      "Este navegador não guarda notas: fica só até fechar a página.",
    )
  })

  // A failed save keeps the text in the field and tries again at the next
  // flush: the note is not given up.
  it("keeps the text and says so when a save fails, then tries again", async () => {
    create()
    save.mockRejectedValueOnce(new Error("full"))
    type("Já")
    window.dispatchEvent(new Event("pagehide"))
    await settle()

    expect(status()).toBe("Não foi possível guardar a nota. Tente outra vez.")
    expect(field().value).toBe("Já")

    dismissed.next()
    expect(save).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenLastCalledWith("Já")
  })

  // «Apagar nota» deletes; the text still in the field must not write the
  // note back as the sheet goes.
  it("deletes the note and writes nothing back as it closes", async () => {
    create({ text: "Antes" })
    type("Antes!")
    button("Apagar nota")?.click()
    dismissed.next()
    fixture.destroy()
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS * 2)

    // What was typed and not yet saved, for the undo.
    expect(remove).toHaveBeenCalledExactlyOnceWith("Antes!")
    expect(ref.dismiss).toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })

  // It came up as the first letter was typed, moving the sheet (owner, Dec 20).
  it("does not bring up «Apagar nota» while a new note is written", () => {
    create({ text: "" })
    type("Nova")
    fixture.detectChanges()

    expect(button("Apagar nota")).toBeUndefined()
    expect(button("Fechar")).toBeTruthy()
  })

  it("keeps «Apagar nota» on a note that was there, whatever is typed", () => {
    create({ text: "Antes" })
    expect(button("Apagar nota")).toBeTruthy()

    type("")
    fixture.detectChanges()
    expect(button("Apagar nota")).toBeTruthy()
  })

  // Erased, the note went at the next pause without the undo «Apagar nota» has.
  it("deletes a note whose text was erased as it closes, not while typing pauses", async () => {
    create({ text: "Antes", stored: () => "Antes" })
    type("")
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS)
    fixture.detectChanges()
    expect(status()).toBe("Sem texto, a nota é apagada ao fechar.")
    expect(remove).not.toHaveBeenCalled()

    dismissed.next()
    fixture.destroy()
    expect(remove).toHaveBeenCalledExactlyOnceWith("", expect.any(Function))
    expect(save).not.toHaveBeenCalled()
  })

  it("keeps a note erased and written again", async () => {
    create({ text: "Antes", stored: () => "Antes" })
    type("")
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_MS)
    type("Depois")
    dismissed.next()

    expect(save).toHaveBeenCalledExactlyOnceWith("Depois")
    expect(remove).not.toHaveBeenCalled()
  })

  it("draws «Apagar nota» as a delete button: the bin, in red", () => {
    create({ text: "Antes" })
    const remove = button("Apagar nota") as HTMLElement
    const probe = document.createElement("i")
    probe.style.color = "var(--text-secondary)"
    remove.append(probe)

    expect(remove.querySelector("mat-icon")?.textContent).toBe("delete")
    expect(getComputedStyle(remove).color).toBe(getComputedStyle(probe).color)
  })

  it("has no «Apagar nota» without a way to delete", () => {
    create({ text: "Antes", remove: undefined })

    expect(button("Apagar nota")).toBeUndefined()
  })

  it("closes on ✕", () => {
    create()
    button("Fechar")?.click()

    expect(ref.dismiss).toHaveBeenCalled()
  })
})
