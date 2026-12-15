import { TestBed } from "@angular/core/testing"
import { StudyModeService } from "../../services/study-mode.service"
import { STUDY_SHORTCUTS, studyShortcutFor } from "./study-shortcuts"
import { StudyShortcutsComponent } from "./study-shortcuts.component"

const press = (key: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent("keydown", { key, ...init })

describe("study mode's shortcuts", () => {
  it("reads a plain key as what it asks for", () => {
    expect(studyShortcutFor(press("j"))).toBe("nextVerse")
    expect(studyShortcutFor(press("k"))).toBe("previousVerse")
    expect(studyShortcutFor(press("3"))).toBe("tab3")
    expect(studyShortcutFor(press("4"))).toBe("tab4")
    expect(studyShortcutFor(press("n"))).toBe("notes")
    expect(studyShortcutFor(press("N", { shiftKey: true }))).toBe("notes")
  })

  it("lets Shift through, which is how / and ? are typed on many layouts", () => {
    // Shift+7 and Shift+' on a Portuguese keyboard.
    expect(studyShortcutFor(press("/", { shiftKey: true }))).toBe("search")
    expect(studyShortcutFor(press("?", { shiftKey: true }))).toBe("help")
    // Caps Lock, or a held Shift, is still the same key.
    expect(studyShortcutFor(press("J", { shiftKey: true }))).toBe("nextVerse")
  })

  it("leaves a key held with Ctrl, Alt or Cmd to the browser", () => {
    // Ctrl+L is the address bar, Cmd+P is print, and AltGr arrives as both.
    expect(studyShortcutFor(press("l", { ctrlKey: true }))).toBeNull()
    expect(studyShortcutFor(press("p", { metaKey: true }))).toBeNull()
    expect(
      studyShortcutFor(press("n", { ctrlKey: true, altKey: true })),
    ).toBeNull()
    expect(studyShortcutFor(press("n", { metaKey: true }))).toBeNull()
  })

  it("has no use for a key it does not list, nor for the ones it only lists", () => {
    expect(studyShortcutFor(press("x"))).toBeNull()
    // Listed for the help; the reader already handles them itself.
    expect(studyShortcutFor(press("Escape"))).toBeNull()
    expect(studyShortcutFor(press("ArrowRight"))).toBeNull()
  })

  it("gives no key two jobs", () => {
    const keys = STUDY_SHORTCUTS.flatMap((shortcut) => shortcut.keys)
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe("the shortcuts dialog's switch", () => {
  beforeEach(() => {
    localStorage.removeItem("studyShortcuts")
    TestBed.configureTestingModule({ imports: [StudyShortcutsComponent] })
  })

  afterEach(() => localStorage.removeItem("studyShortcuts"))

  const render = () => {
    const fixture = TestBed.createComponent(StudyShortcutsComponent)
    fixture.detectChanges()
    return fixture
  }
  const checkbox = (fixture: ReturnType<typeof render>) =>
    fixture.nativeElement.querySelector(".switch input") as HTMLInputElement

  // The help lists what the keys do from the same list the reader acts on.
  it("lists the keys of the notes and of the fourth tab", () => {
    const keys = Array.from(
      render().nativeElement.querySelectorAll(".shortcut"),
    ).map((row) =>
      (row as HTMLElement).textContent?.replace(/\s+/g, " ").trim(),
    )

    expect(keys).toContain("3Notas")
    expect(keys).toContain("4Pesquisar")
    expect(keys).toContain("nEscrever a nota do versículo")
  })

  it("shows the keys as on, as they are until the reader says otherwise", () => {
    expect(checkbox(render()).checked).toBe(true)
  })

  it("turns them off, and the choice is kept for next time", () => {
    const fixture = render()

    checkbox(fixture).click()

    expect(TestBed.inject(StudyModeService).shortcutsEnabled()).toBe(false)
    expect(localStorage.getItem("studyShortcuts")).toBe("false")
  })

  it("turns them back on", () => {
    const fixture = render()
    checkbox(fixture).click()

    checkbox(fixture).click()

    expect(TestBed.inject(StudyModeService).shortcutsEnabled()).toBe(true)
    expect(localStorage.getItem("studyShortcuts")).toBe("true")
  })
})
