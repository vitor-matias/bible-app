import { DestroyRef } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { Subject } from "rxjs"
import { BackButtonService } from "./back-button.service"
import { MarksService } from "./marks.service"
import { NativeChromeService } from "./native-chrome.service"
import type { NativeChromeAction } from "./native-chrome.types"
import { NotesService } from "./notes.service"
import { TextSelectionService } from "./text-selection.service"
import { VerseSelectionService } from "./verse-selection.service"

describe("TextSelectionService", () => {
  const verses = [1, 2, 3].map(
    (number) =>
      ({ bookId: "mat", chapterNumber: 5, number, text: [] }) as never,
  ) as Verse[]
  const book = { id: "mat", shortName: "Mateus", abrv: "Mt" } as Book
  let page: HTMLElement
  let actions: Subject<NativeChromeAction>
  let setTextSelection: ReturnType<typeof vi.fn>
  let openForSelection: ReturnType<typeof vi.fn>
  let chosen: VerseSelectionService
  let mark: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    page = document.createElement("div")
    page.innerHTML = [1, 2, 3]
      .map(
        (n) =>
          `<verse id="${n}"><span class="verseNumber">${n}</span><span class="t">palavras do ${n}</span></verse>`,
      )
      .join("")
    page.insertAdjacentHTML("beforeend", "<p>fora do texto</p>")
    document.body.append(page)
    actions = new Subject()
    setTextSelection = vi.fn()
    openForSelection = vi.fn()
    TestBed.configureTestingModule({
      providers: [
        {
          provide: NativeChromeService,
          useValue: {
            enabled: true,
            actions$: actions,
            setTextSelection,
            // The player, come with the selection, clears the lock screen.
            setMedia: vi.fn(),
          },
        },
        { provide: NotesService, useValue: { openForSelection } },
        {
          provide: MarksService,
          useValue: { colorOf: () => undefined, lastColor: () => "purple" },
        },
      ],
    })
    chosen = TestBed.inject(VerseSelectionService)
    chosen.setChapter(book, 5, verses)
    mark = vi.spyOn(chosen, "mark").mockResolvedValue(undefined)
    TestBed.inject(TextSelectionService).watch(
      () => page,
      TestBed.inject(DestroyRef),
    )
  })

  afterEach(() => {
    document.getSelection()?.removeAllRanges()
    page.remove()
  })

  /** Selects from the middle of one verse's words to the middle of another's. */
  const select = async (from: Element, to = from) => {
    const range = document.createRange()
    range.setStart(from.firstChild as Node, 2)
    range.setEnd(to.firstChild as Node, 6)
    document.getSelection()?.removeAllRanges()
    document.getSelection()?.addRange(range)
    await changed()
  }
  const changed = () => new Promise((done) => setTimeout(done, 20))
  const words = (n: number) => page.querySelectorAll(".t")[n - 1]

  // Back left the chapter with the words still selected.
  it("lets the words go on Back", async () => {
    await select(words(2))
    const back = TestBed.inject(BackButtonService)
    expect(back.closeTopmost()).toBe(true)
    expect(document.getSelection()?.isCollapsed ?? true).toBe(true)
    await changed()
    expect(back.closeTopmost()).toBe(false)
  })

  // Both showed at once, with a Copiar each that copied something else.
  it("lets the chosen verses go as words are selected", async () => {
    chosen.tap(verses[0])
    await select(words(2))
    expect(chosen.count()).toBe(0)
  })

  it("leaves the chosen verses while what is selected is not the text", async () => {
    chosen.tap(verses[0])
    await select(page.querySelector("p") as Element)
    expect(chosen.count()).toBe(1)
    expect(setTextSelection).not.toHaveBeenCalledWith(1)
  })

  // Double click on a word of the only verse chosen: both stayed.
  it("does not bring a verse back once a word of it is selected", async () => {
    chosen.tap(verses[0])
    chosen.tap(verses[0])
    await select(words(1))

    expect(chosen.undoTap(verses[0])).toBe(false)
    expect(chosen.count()).toBe(0)
  })

  // «Sublinhar versículo», or «versículos».
  it("tells the apps how many verses the words touch", async () => {
    await select(words(1))
    expect(setTextSelection).toHaveBeenLastCalledWith(1)
    await select(words(1), words(3))
    expect(setTextSelection).toHaveBeenLastCalledWith(3)
    document.getSelection()?.removeAllRanges()
    await changed()
    expect(setTextSelection).toHaveBeenLastCalledWith(0)
  })

  it("highlights the whole verses from the system's menu, in the last colour", async () => {
    await select(words(2), words(3))
    let marked: readonly Verse[] = []
    mark.mockImplementation(async () => {
      marked = chosen.verses()
    })
    actions.next({ id: "text-highlight" })
    expect(marked).toEqual([verses[1], verses[2]])
    expect(mark).toHaveBeenCalledWith("purple")
    expect(document.getSelection()?.isCollapsed).toBe(true)
  })

  // Android lets the words go as its menu closes, before the action comes.
  it("still knows the verses once the words are let go", async () => {
    await select(words(2))
    document.getSelection()?.removeAllRanges()
    await changed()
    openForSelection.mockImplementation(() =>
      expect(chosen.verses()).toEqual([verses[1]]),
    )
    actions.next({ id: "text-note" })
    expect(openForSelection).toHaveBeenCalledTimes(1)
  })

  it("does nothing on an action with no words ever selected", () => {
    actions.next({ id: "text-note" })
    actions.next({ id: "text-highlight" })
    expect(openForSelection).not.toHaveBeenCalled()
    expect(mark).not.toHaveBeenCalled()
  })

  // It chose "no verses" in place of the ones chosen meanwhile.
  it("leaves verses chosen since alone when an action comes late or twice", async () => {
    await select(words(2))
    actions.next({ id: "text-note" })
    expect(openForSelection).toHaveBeenCalledTimes(1)
    document.getSelection()?.removeAllRanges()
    chosen.choose([1])

    actions.next({ id: "text-note" })
    actions.next({ id: "text-highlight" })
    expect(chosen.verses()).toEqual([verses[0]])
    expect(openForSelection).toHaveBeenCalledTimes(1)
    expect(mark).not.toHaveBeenCalled()
  })

  // A web view reloaded left the app's menu with the last page's count.
  it("starts the apps' count at none, and tells each change once", async () => {
    expect(setTextSelection.mock.calls).toEqual([[0]])
    await select(words(1))
    await select(words(1))
    expect(setTextSelection.mock.calls).toEqual([[0], [1]])
  })

  describe("with the reader gone, or another in its place", () => {
    const reader = (text: HTMLElement) => {
      let destroy = () => {}
      const until = {
        onDestroy: (callback: () => void) => {
          destroy = callback
          return () => {}
        },
      } as unknown as DestroyRef
      TestBed.inject(TextSelectionService).watch(() => text, until)
      return () => destroy()
    }

    it("stops following the selection", async () => {
      const leave = reader(page)
      await select(words(1))
      leave()
      expect(setTextSelection).toHaveBeenLastCalledWith(0)

      setTextSelection.mockClear()
      chosen.choose([1])
      await select(words(2))
      actions.next({ id: "text-note" })
      expect(setTextSelection).not.toHaveBeenCalled()
      expect(chosen.count()).toBe(1)
      expect(openForSelection).not.toHaveBeenCalled()
    })

    // Two readers for a moment: the one without the words said there were none.
    it("follows only the newest reader, whose state the old one leaves be", async () => {
      const leaveOld = reader(document.createElement("div"))
      reader(page)
      setTextSelection.mockClear()
      await select(words(1))
      leaveOld()

      expect(setTextSelection.mock.calls).toEqual([[1]])
      actions.next({ id: "text-note" })
      expect(openForSelection).toHaveBeenCalledTimes(1)
    })
  })
})
