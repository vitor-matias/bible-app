import { ARROW_SCROLL_THRESHOLD, watchArrowScroll } from "./arrow-scroll"

describe("watchArrowScroll", () => {
  let scroller: HTMLElement
  let away: boolean[]
  let appScrolls: boolean
  let stop: () => void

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
    stop = watchArrowScroll(
      scroller,
      (value) => away.push(value),
      () => appScrolls,
    )
  })

  afterEach(() => {
    stop()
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

  it("leaves them alone for a scroll no reader made", () => {
    scrollTo(900)
    expect(away).toEqual([])
  })

  it("leaves them alone while the app scrolls, auto-scroll's own", () => {
    appScrolls = true
    readerScrollsTo(900)
    expect(away).toEqual([])
  })

  it("stops listening once cleaned up", () => {
    stop()
    readerScrollsTo(900)
    expect(away).toEqual([])
  })
})
