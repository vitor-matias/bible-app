import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { provideRouter } from "@angular/router"
import { BackButtonService } from "../../services/back-button.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import { NotesService } from "../../services/notes.service"
import { VerseSelectionService } from "../../services/verse-selection.service"
import { VerseSelectionBarComponent } from "./verse-selection-bar.component"

describe("VerseSelectionBarComponent", () => {
  const book = { id: "gen", shortName: "Génesis", abrv: "Gn" } as Book
  const verses = [1, 2].map(
    (number) =>
      ({
        bookId: "gen",
        chapterNumber: 1,
        number,
        verseLabel: String(number),
        text: [{ type: "text", text: `v${number}` }],
      }) as Verse,
  )
  let fixture: ComponentFixture<VerseSelectionBarComponent>
  let selection: VerseSelectionService
  const bar = () =>
    (fixture.nativeElement as HTMLElement).querySelector("[role='toolbar']")
  const button = (name: string) =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll("button")].find(
      (b) => (b.getAttribute("aria-label") ?? b.textContent)?.includes(name),
    ) as HTMLButtonElement

  const create = (native = false) => {
    TestBed.configureTestingModule({
      imports: [VerseSelectionBarComponent],
      providers: [provideRouter([])],
    })
    ;(TestBed.inject(NativeChromeService) as { enabled: boolean }).enabled =
      native
    selection = TestBed.inject(VerseSelectionService)
    selection.setChapter(book, 1, verses)
    fixture = TestBed.createComponent(VerseSelectionBarComponent)
    fixture.detectChanges()
  }

  // The reference, as short as the text's own ("1 versículo" left no room
  // for Copiar and Partilhar on an iPhone), and in full for screen readers.
  it("shows only while verses are chosen, with their reference", () => {
    create()
    expect(bar()).toBeNull()

    selection.tap(verses[0])
    selection.tap(verses[1])
    fixture.detectChanges()
    expect(bar()?.querySelector(".title")?.textContent?.trim()).toBe("Gn 1,1-2")
    expect(bar()?.querySelector(".visually-hidden")?.textContent?.trim()).toBe(
      "Génesis 1,1-2",
    )

    button("Cancelar seleção").click()
    fixture.detectChanges()
    expect(selection.count()).toBe(0)
    expect(bar()).toBeNull()
  })

  it("copies the verses with where they are from", async () => {
    create()
    const write = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    selection.tap(verses[1])
    fixture.detectChanges()
    button("Copiar").click()
    await fixture.whenStable()

    expect(write).toHaveBeenCalledWith(
      expect.stringMatching(
        /^v2\n— Génesis 1,2\nContinue a ler na Bíblia Sagrada: https?:\/\/\S+verseStart=2$/,
      ),
    )
  })

  // Auto-scroll's controls were drawn over Copiar and Partilhar and took
  // their taps (styles.css lifts them).
  it("puts auto-scroll's controls above it", () => {
    create()
    const controls = document.createElement("div")
    controls.className = "auto-scroll-controls"
    // Fixed, as auto-scroll-controls.component.css sets them.
    controls.style.position = "fixed"
    document.body.append(controls)
    selection.tap(verses[0])
    fixture.detectChanges()
    document.body.append(fixture.nativeElement)

    expect(getComputedStyle(controls).bottom).toBe("68px")
    expect(bar()?.getBoundingClientRect().height).toBeLessThanOrEqual(68)
    controls.remove()
    fixture.nativeElement.remove()
  })

  // Partilhar shows where the browser has a share sheet.
  it("offers Partilhar where the browser can share", () => {
    vi.stubGlobal("navigator", { ...navigator, share: vi.fn() })
    create()
    const share = vi.spyOn(selection, "share").mockResolvedValue(undefined)
    selection.tap(verses[0])
    fixture.detectChanges()
    button("Partilhar").click()

    expect(share).toHaveBeenCalled()
  })

  it("leaves Partilhar out where the browser can't share", () => {
    vi.stubGlobal("navigator", { ...navigator, share: undefined })
    create()
    selection.tap(verses[0])
    fixture.detectChanges()

    expect(button("Partilhar")).toBeUndefined()
    expect(button("Copiar")).toBeTruthy()
  })

  // Sublinhar opens «Sem cor» and the colours; a pick highlights the verses.
  it("offers the colours under Sublinhar, the shared one ticked", async () => {
    create()
    const mark = vi.spyOn(selection, "mark").mockResolvedValue(undefined)
    vi.spyOn(selection, "color").mockReturnValue("orange")
    vi.spyOn(selection, "unmarked").mockReturnValue(false)
    selection.tap(verses[0])
    fixture.detectChanges()
    button("Sublinhar").click()
    fixture.detectChanges()
    await fixture.whenStable()

    const items = [
      ...document.querySelectorAll<HTMLElement>("[role='menuitemradio']"),
    ]
    expect(
      items.map((i) => i.textContent?.replace("check", "").trim()),
    ).toEqual(["Sem cor", "Amarelo", "Azul", "Laranja", "Roxo"])
    expect(items.map((i) => i.getAttribute("aria-checked"))).toEqual([
      "false",
      "false",
      "false",
      "true",
      "false",
    ])
    // Seen, too: aria-checked draws nothing.
    expect(items.map((i) => !!i.querySelector(".tick"))).toEqual([
      false,
      false,
      false,
      true,
      false,
    ])
    items[2].click()
    expect(mark).toHaveBeenCalledWith("blue")
  })

  // Nota opens the note for the verses chosen.
  it("opens a note for the verses chosen under Nota", () => {
    create()
    const open = vi
      .spyOn(TestBed.inject(NotesService), "openForSelection")
      .mockReturnValue(undefined)
    selection.tap(verses[0])
    fixture.detectChanges()
    button("Nota").click()

    expect(open).toHaveBeenCalledTimes(1)
  })

  it("ticks «Sem cor» when no verse chosen is highlighted", async () => {
    create()
    selection.tap(verses[0])
    fixture.detectChanges()
    button("Sublinhar").click()
    fixture.detectChanges()
    await fixture.whenStable()

    const none = document.querySelector("[role='menuitemradio']")
    expect(none?.getAttribute("aria-checked")).toBe("true")
    expect(none?.querySelector(".tick")).toBeTruthy()
  })

  // Back with the colours open let the verses go, menu and all.
  it("closes the colours on Back, and keeps the verses", async () => {
    create()
    selection.tap(verses[0])
    fixture.detectChanges()
    button("Sublinhar").click()
    fixture.detectChanges()
    await fixture.whenStable()
    const back = TestBed.inject(BackButtonService)

    expect(back.closeTopmost()).toBe(true)
    fixture.detectChanges()
    expect(selection.count()).toBe(1)
    expect(button("Sublinhar").getAttribute("aria-expanded")).toBe("false")

    expect(back.closeTopmost()).toBe(true)
    expect(selection.count()).toBe(0)
  })

  describe("from the keyboard", () => {
    /** A verse number the bar hands the focus back to, as the reader has. */
    let page: HTMLElement
    const number = () => page.querySelector(".verseNumber") as HTMLElement

    beforeEach(() => {
      page = document.createElement("div")
      page.innerHTML =
        '<verse id="2"><span class="verseNumber" tabindex="0">2</span></verse>'
      document.body.append(page)
    })
    afterEach(() => page.remove())

    it("lets the choice go on Escape", () => {
      create()
      const cancel = vi.spyOn(selection, "cancel")
      selection.tap(verses[1])
      fixture.detectChanges()
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))

      expect(cancel).toHaveBeenCalled()
      expect(selection.count()).toBe(0)
    })

    // Leaving the note box with Escape dropped the verse with it.
    it("leaves an Escape typed in a field", () => {
      create()
      selection.tap(verses[1])
      fixture.detectChanges()
      const field = document.createElement("textarea")
      page.append(field)
      field.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      )

      expect(selection.count()).toBe(1)
    })

    // One Escape closed a menu over the page and lost the choice too.
    it("leaves an Escape that something over the page takes", () => {
      create()
      selection.tap(verses[1])
      fixture.detectChanges()
      const press = () =>
        new KeyboardEvent("keydown", { key: "Escape", cancelable: true })

      const taken = press()
      taken.preventDefault()
      document.dispatchEvent(taken)
      expect(selection.count()).toBe(1)

      const backdrop = document.createElement("div")
      backdrop.className = "cdk-overlay-backdrop-showing"
      document.body.append(backdrop)
      document.dispatchEvent(press())
      backdrop.remove()
      expect(selection.count()).toBe(1)
    })

    // The next chapter's verse 2 took the focus.
    it("gives no focus to the same number in another chapter", async () => {
      create()
      selection.tap(verses[1])
      fixture.detectChanges()
      button("Cancelar seleção").focus()
      selection.setChapter(book, 2, [{ ...verses[1], chapterNumber: 2 }])
      fixture.detectChanges()
      await fixture.whenStable()

      expect(document.activeElement).not.toBe(number())
    })

    // ✕, a colour or Escape took the focus away with the bar.
    it("gives the focus back to the verse when the bar goes", () => {
      create()
      selection.tap(verses[1])
      fixture.detectChanges()
      button("Cancelar seleção").focus()
      button("Cancelar seleção").click()
      fixture.detectChanges()
      TestBed.tick()

      expect(document.activeElement).toBe(number())
    })

    // The focus is in the colours' menu, over the page, as a colour is picked.
    it("gives the focus back to the verse after a colour", async () => {
      create()
      vi.spyOn(selection, "mark").mockImplementation(async () =>
        selection.clear(),
      )
      selection.tap(verses[1])
      fixture.detectChanges()
      button("Sublinhar").focus()
      button("Sublinhar").click()
      fixture.detectChanges()
      await fixture.whenStable()
      const blue = [
        ...document.querySelectorAll<HTMLElement>("[role='menuitemradio']"),
      ][2]
      blue.focus()
      blue.click()
      fixture.detectChanges()
      TestBed.tick()
      await fixture.whenStable()

      expect(document.activeElement).toBe(number())
    })

    // Clicking verse 5's text, then ArrowRight: the next chapter's verse 5
    // took the focus, ring and all, and Space chose it.
    it("leaves the focus alone when a new chapter lets the pick go", () => {
      create()
      selection.tap(verses[1])
      fixture.detectChanges()
      ;(document.activeElement as HTMLElement | null)?.blur()
      selection.clear()
      fixture.detectChanges()
      TestBed.tick()

      expect(document.activeElement).toBe(document.body)
    })

    // Choosing 2, then 1: Tab from 1 came here, Shift+Tab went to 2.
    it("gives the focus back to the verse that sent it", () => {
      page.insertAdjacentHTML(
        "afterbegin",
        '<verse id="1"><span class="verseNumber" tabindex="0">1</span></verse>',
      )
      const first = page.querySelector<HTMLElement>(
        'verse[id="1"] .verseNumber',
      )
      create()
      selection.tap(verses[1])
      selection.tap(verses[0])
      fixture.detectChanges()
      first?.focus()
      button("Cancelar seleção").focus()
      button("Cancelar seleção").dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", shiftKey: true }),
      )
      expect(document.activeElement).toBe(first)

      button("Cancelar seleção").focus()
      button("Cancelar seleção").click()
      fixture.detectChanges()
      TestBed.tick()
      expect(document.activeElement).toBe(first)
    })

    it("goes back to the verse on Shift+Tab from its first button", () => {
      create()
      selection.tap(verses[1])
      fixture.detectChanges()
      const back = new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: true,
        cancelable: true,
      })
      button("Cancelar seleção").dispatchEvent(back)

      expect(document.activeElement).toBe(number())
      expect(back.defaultPrevented).toBe(true)
    })

    // Cmd+C with verses chosen and no text selected copied nothing.
    it("copies the verses chosen on Cmd/Ctrl+C with no text selected", () => {
      create()
      document.getSelection()?.removeAllRanges()
      selection.tap(verses[0])
      fixture.detectChanges()
      const data = new DataTransfer()
      const copy = new ClipboardEvent("copy", {
        clipboardData: data,
        cancelable: true,
        bubbles: true,
      })
      document.dispatchEvent(copy)

      expect(data.getData("text/plain")).toMatch(
        /^v1\n— Génesis 1,1\nContinue a ler na Bíblia Sagrada: https?:\/\/\S+verseStart=1$/,
      )
      expect(copy.defaultPrevented).toBe(true)
    })
  })

  // Firefox reports text selected in a field as no selection: Ctrl+C in the
  // problem report put the verses on the clipboard.
  it("leaves a copy from a text field alone", () => {
    create()
    const field = document.createElement("textarea")
    field.value = "uma frase"
    document.body.append(field)
    field.select()
    selection.tap(verses[0])
    fixture.detectChanges()
    vi.spyOn(document, "getSelection").mockReturnValue({
      isCollapsed: true,
    } as Selection)
    const data = new DataTransfer()
    const copy = new ClipboardEvent("copy", {
      clipboardData: data,
      cancelable: true,
      bubbles: true,
    })
    field.dispatchEvent(copy)
    field.remove()

    expect(data.getData("text/plain")).toBe("")
    expect(copy.defaultPrevented).toBe(false)
  })

  // The apps show the selection in their native bars.
  it("is not shown in the apps", () => {
    create(true)
    selection.tap(verses[0])
    fixture.detectChanges()

    expect(bar()).toBeNull()
  })
})
