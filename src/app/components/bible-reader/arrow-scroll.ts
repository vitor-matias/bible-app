import { USER_SCROLL_WINDOW_MS } from "../../services/native-chrome.service"

/** Pixels of scrolling that count: finger and wheel jitter does not. */
export const ARROW_SCROLL_THRESHOLD = 8

// mousedown: a narrow desktop window scrolled by its scrollbar.
const USER_EVENTS = [
  "touchstart",
  "touchmove",
  "touchend",
  "wheel",
  "mousedown",
]

/**
 * Tells whether the chapter arrows should keep out of the text's way: away
 * while the reader scrolls down, back on any scroll up and at the chapter's
 * end, and whether the chapter is too short to scroll at all (`setFits`). Only
 * a reader's scrolling counts (a touch, the wheel or a key within
 * USER_SCROLL_WINDOW_MS, since the chapter was shown); what the app scrolls
 * itself, to a new chapter's top, to a verse or for auto-scroll
 * (`appScrolls`), leaves them as they are. The end counts without any input
 * too: a screen reader scrolls the page and sends it none.
 */
export function watchArrowScroll(
  element: HTMLElement,
  setAway: (away: boolean) => void,
  appScrolls: () => boolean,
  setFits: (fits: boolean) => void,
): { chapterShown: () => void; appScrolled: () => void; stop: () => void } {
  let lastTop = element.scrollTop
  let lastInput = Number.NEGATIVE_INFINITY
  let shownAt = performance.now()
  // The mouse held down on the scrollbar: it may drag for longer than the window.
  let held = false
  const onInput = (event: Event) => {
    lastInput = performance.now()
    if (event.type === "mousedown") held = true
  }
  // `buttons` covers a release the page never heard of.
  const onRelease = (event: MouseEvent) => {
    if (!held || (event.type === "mousemove" && event.buttons)) return
    held = false
    lastInput = performance.now()
  }
  const atEnd = () =>
    element.scrollTop + element.clientHeight >= element.scrollHeight - 1
  const onScroll = () => {
    // Safari's bounce goes below 0, and its way back is no scroll down.
    const top = Math.max(0, element.scrollTop)
    const counts = !appScrolls() && lastInput !== Number.NEGATIVE_INFINITY
    // A new chapter shorter than the last one's position lands at its end.
    const settled =
      counts || performance.now() - shownAt > USER_SCROLL_WINDOW_MS
    // A fling reaches the end long after the finger left.
    if (atEnd() && settled && !appScrolls()) {
      lastTop = top
      return setAway(false)
    }
    const stale = !held && performance.now() - lastInput > USER_SCROLL_WINDOW_MS
    if (!counts || stale) {
      lastTop = top
      return
    }
    // Under the threshold lastTop stays, so a slow drift still adds up.
    if (Math.abs(top - lastTop) < ARROW_SCROLL_THRESHOLD) return
    setAway(top > lastTop)
    lastTop = top
  }
  const measure = () => setFits(element.scrollHeight <= element.clientHeight)
  // A resize, a rotation, a larger text or a font come late.
  const resized = new ResizeObserver(measure)
  for (const box of [element, ...element.children]) resized.observe(box)
  const doc = element.ownerDocument
  element.addEventListener("scroll", onScroll, { passive: true })
  for (const event of USER_EVENTS) {
    element.addEventListener(event, onInput, { passive: true })
  }
  doc.addEventListener("keydown", onInput, { passive: true })
  doc.addEventListener("mouseup", onRelease, { passive: true })
  doc.addEventListener("mousemove", onRelease, { passive: true })
  return {
    chapterShown: () => {
      lastInput = Number.NEGATIVE_INFINITY
      shownAt = performance.now()
      measure()
    },
    // No scroll follows the app's own to tell that it left the reader there.
    appScrolled: () => {
      if (atEnd() && !appScrolls()) setAway(false)
    },
    stop: () => {
      resized.disconnect()
      element.removeEventListener("scroll", onScroll)
      for (const event of USER_EVENTS) {
        element.removeEventListener(event, onInput)
      }
      doc.removeEventListener("keydown", onInput)
      doc.removeEventListener("mouseup", onRelease)
      doc.removeEventListener("mousemove", onRelease)
    },
  }
}
