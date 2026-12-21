import { USER_SCROLL_WINDOW_MS } from "../../services/native-chrome.service"

/** Pixels of scrolling that count: finger and wheel jitter does not. */
export const ARROW_SCROLL_THRESHOLD = 8

const USER_EVENTS = ["touchstart", "touchmove", "touchend", "wheel"]

/**
 * Tells whether the chapter arrows should keep out of the text's way: away
 * while the reader scrolls down, back on any scroll up and at either end. Only
 * a reader's scrolling counts (a touch, the wheel or a key within
 * USER_SCROLL_WINDOW_MS); what the app scrolls itself, to a verse or for
 * auto-scroll (`appScrolls`), leaves them as they are. Returns the cleanup.
 */
export function watchArrowScroll(
  element: HTMLElement,
  setAway: (away: boolean) => void,
  appScrolls: () => boolean,
): () => void {
  let lastTop = element.scrollTop
  let lastInput = Number.NEGATIVE_INFINITY
  const onInput = () => {
    lastInput = performance.now()
  }
  const onScroll = () => {
    const top = element.scrollTop
    if (top <= 0 || top + element.clientHeight >= element.scrollHeight - 1) {
      lastTop = top
      return setAway(false)
    }
    if (appScrolls() || performance.now() - lastInput > USER_SCROLL_WINDOW_MS) {
      lastTop = top
      return
    }
    // Under the threshold lastTop stays, so a slow drift still adds up.
    if (Math.abs(top - lastTop) < ARROW_SCROLL_THRESHOLD) return
    setAway(top > lastTop)
    lastTop = top
  }
  const doc = element.ownerDocument
  element.addEventListener("scroll", onScroll, { passive: true })
  for (const event of USER_EVENTS) {
    element.addEventListener(event, onInput, { passive: true })
  }
  doc.addEventListener("keydown", onInput, { passive: true })
  return () => {
    element.removeEventListener("scroll", onScroll)
    for (const event of USER_EVENTS) element.removeEventListener(event, onInput)
    doc.removeEventListener("keydown", onInput)
  }
}
