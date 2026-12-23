import { USER_SCROLL_WINDOW_MS } from "../../services/native-chrome.service"
import { ARROW_SCROLL_THRESHOLD, watchArrowScroll } from "./arrow-scroll"

describe("watchArrowScroll", () => {
  let scroller: HTMLElement
  let away: boolean[]
  let appScrolls: boolean
  let watch: ReturnType<typeof watchArrowScroll>
  let fits: boolean | undefined

  /** A reader's scroll: an input first (the wheel), then the page moves. */
  const readerScrollsTo = (top: number) => {
    scroller.dispatchEvent(new Event("wheel"))
    scrollTo(top)
  }
  const scrollTo = (top: number) => {
    scroller.scrollTop = top
    scroller.dispatchEvent(new Event("scroll"))
  }

  beforeEach(() => {
    scroller = document.createElement("div")
    scroller.style.cssText = "height:100px;overflow:auto"
    const text = document.createElement("div")
    text.style.height = "2000px"
    scroller.append(text)
    document.body.append(scroller)
    scrollTo(500)
    away = []
    appScrolls = false
    fits = undefined
    watch = watchArrowScroll(
      scroller,
      (value) => away.push(value),
      () => appScrolls,
      (value) => {
        fits = value
      },
    )
  })

  afterEach(() => {
    watch.stop()
    scroller.remove()
  })

  it("moves them away on a scroll down and back on a scroll up", () => {
    readerScrollsTo(600)
    readerScrollsTo(550)
    expect(away).toEqual([true, false])
  })

  it("ignores jitter under the threshold, though it adds up", () => {
    readerScrollsTo(500 + ARROW_SCROLL_THRESHOLD - 1)
    expect(away).toEqual([])
    readerScrollsTo(500 + 2 * ARROW_SCROLL_THRESHOLD)
    expect(away).toEqual([true])
  })

  it("brings them back at either end", () => {
    readerScrollsTo(600)
    readerScrollsTo(1900)
    expect(away).toEqual([true, false])
    readerScrollsTo(0)
    expect(away.at(-1)).toBe(false)
  })

  // Safari on iOS pulls past the top and springs back: no scroll down.
  it("keeps them shown through the bounce at the top", () => {
    // Chromium never goes below 0.
    let top = 500
    vi.spyOn(scroller, "scrollTop", "get").mockImplementation(() => top)
    scroller.dispatchEvent(new Event("touchend"))
    for (top of [100, -40, 0]) scroller.dispatchEvent(new Event("scroll"))
    expect(away).toContain(false)
    expect(away).not.toContain(true)
  })

  it("leaves them alone for a scroll no reader made", () => {
    scrollTo(900)
    expect(away).toEqual([])
  })

  it("counts a scrollbar dragged by the mouse", () => {
    scroller.dispatchEvent(new Event("mousedown"))
    scrollTo(900)
    expect(away).toEqual([true])
  })

  it("counts a scrollbar held past the window, until it is let go", () => {
    vi.useFakeTimers()
    scroller.dispatchEvent(new Event("mousedown"))
    scrollTo(900)
    vi.advanceTimersByTime(USER_SCROLL_WINDOW_MS + 1)
    scrollTo(700)
    expect(away).toEqual([true, false])

    document.dispatchEvent(new MouseEvent("mouseup"))
    vi.advanceTimersByTime(USER_SCROLL_WINDOW_MS + 1)
    scrollTo(900)
    expect(away).toEqual([true, false])
  })

  it("leaves them alone while the app scrolls, auto-scroll's own", () => {
    appScrolls = true
    readerScrollsTo(900)
    expect(away).toEqual([])
  })

  // A link's chapter, or the picker's: the app scrolls it to its top, and the
  // tap before is no scroll of the reader's.
  it("forgets the reader's input when a new chapter is shown", () => {
    scroller.dispatchEvent(new Event("touchend"))
    watch.chapterShown()
    scrollTo(0)
    scrollTo(1900)
    expect(away).toEqual([])
  })

  it("leaves them alone at an end the app scrolls to", () => {
    appScrolls = true
    readerScrollsTo(1900)
    expect(away).toEqual([])
  })

  // A link to one of the last verses: no scroll comes after the app's own.
  it("brings them back once the app is done, if it scrolled to the end", () => {
    appScrolls = true
    scrollTo(1900)
    watch.appScrolled()
    expect(away).toEqual([])
    appScrolls = false
    watch.appScrolled()
    expect(away).toEqual([false])
  })

  it("leaves them alone once the app is done short of the end", () => {
    scrollTo(900)
    watch.appScrolled()
    expect(away).toEqual([])
  })

  it("brings them back at the end a fling reaches after the finger left", () => {
    vi.useFakeTimers()
    scroller.dispatchEvent(new Event("touchend"))
    vi.advanceTimersByTime(USER_SCROLL_WINDOW_MS + 1)
    scrollTo(1900)
    expect(away).toEqual([false])
  })

  // TalkBack focused an empty square at a chapter's end: it scrolls the page
  // without a touch the page hears of.
  it("brings them back at the end a screen reader scrolls to", () => {
    vi.useFakeTimers()
    watch.chapterShown()
    scrollTo(1900)
    expect(away).toEqual([])
    vi.advanceTimersByTime(USER_SCROLL_WINDOW_MS + 1)
    scrollTo(900)
    expect(away).toEqual([])
    scrollTo(1900)
    expect(away).toEqual([false])
  })

  it("says whether the chapter is too short to scroll, as it changes", async () => {
    await vi.waitFor(() => expect(fits).toBe(false))

    scroller.style.height = "3000px"
    await vi.waitFor(() => expect(fits).toBe(true))
  })

  it("stops listening once cleaned up", () => {
    watch.stop()
    readerScrollsTo(900)
    expect(away).toEqual([])
  })
})
