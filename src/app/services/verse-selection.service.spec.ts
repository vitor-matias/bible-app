import { TestBed } from "@angular/core/testing"
import { provideRouter } from "@angular/router"
import { NativeChromeService } from "./native-chrome.service"
import { ToastService } from "./toast.service"
import { VerseSelectionService } from "./verse-selection.service"

describe("VerseSelectionService", () => {
  const book = { id: "psa", shortName: "Salmos", abrv: "Sl" } as Book
  const verse = (number: number) =>
    ({
      bookId: "psa",
      chapterNumber: 23,
      number,
      verseLabel: String(number),
      text: [{ type: "text", text: `v${number}` }],
    }) as Verse
  const verses = [1, 2, 3, 4].map(verse)
  let native: { enabled: boolean; copy: ReturnType<typeof vi.fn> }
  let toast: { show: ReturnType<typeof vi.fn> }
  let selection: VerseSelectionService

  beforeEach(() => {
    native = { enabled: true, copy: vi.fn().mockResolvedValue("copied") }
    toast = { show: vi.fn() }
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: NativeChromeService, useValue: native },
        { provide: ToastService, useValue: toast },
      ],
    })
    selection = TestBed.inject(VerseSelectionService)
    selection.setChapter(book, 23, verses)
  })

  // A psalm is cited with its liturgical number, a gap with a full stop.
  it("cites the verses as the text does", () => {
    selection.tap(verses[0])
    selection.tap(verses[1])
    selection.tap(verses[3])

    expect(selection.text()).toBe("v1 v2 v4\n— Salmo 23 (22),1-2.4")
  })

  // In the apps the bar's Copiar is a native tap, which the page may not
  // copy from: the shell does.
  it("copies through the shell in the apps", async () => {
    selection.tap(verses[2])
    await selection.copy()

    expect(native.copy).toHaveBeenCalledWith("v3\n— Salmo 23 (22),3")
    expect(toast.show).toHaveBeenCalledWith("Copiado")
  })

  it("leaves the confirmation to the system where it shows one", async () => {
    native.copy.mockResolvedValue("confirmed")
    selection.tap(verses[2])
    await selection.copy()

    expect(toast.show).not.toHaveBeenCalled()
  })

  it("says when the copy failed", async () => {
    native.copy.mockResolvedValue("failed")
    selection.tap(verses[2])
    await selection.copy()

    expect(toast.show).toHaveBeenCalledWith("Não foi possível copiar")
  })

  it("lets the pick go with a new chapter", () => {
    selection.tap(verses[2])
    selection.setChapter(book, 24, verses)

    expect(selection.count()).toBe(0)
  })
})
