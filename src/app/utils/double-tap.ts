/** The longest a double click or tap takes, by a slow or shaking hand. */
const DOUBLE_TAP_MS = 500
/** How far apart its two halves land. */
const DOUBLE_TAP_PX = 24

const CONTROL = "a, button, [role='button']"

/**
 * Drops the second half of a double click or tap once the first half took away
 * the button under it: it went to whatever was behind, closing the sheet just
 * opened or following a link. On a `data-single-tap` button, which stays under
 * the finger but means something new each time, too. Returns what stops it.
 */
export function dropStrayDoubleTaps(document: Document): () => void {
  let first: { control: Element; at: number; x: number; y: number } | undefined
  const onClick = (event: MouseEvent) => {
    // The keyboard's, a screen reader's and a script's have no count.
    if (event.detail === 0) return
    const { target, clientX: x, clientY: y, timeStamp: at } = event
    const control = target instanceof Element ? target.closest(CONTROL) : null
    // Still there, a neighbour of it was meant: a verse's number, its note.
    const covered = () =>
      !first?.control.contains(document.elementFromPoint(first.x, first.y))
    if (
      first &&
      at - first.at < DOUBLE_TAP_MS &&
      Math.hypot(x - first.x, y - first.y) < DOUBLE_TAP_PX &&
      (control === first.control
        ? control.matches("[data-single-tap]")
        : covered())
    ) {
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
    first = control ? { control, at, x, y } : undefined
  }
  document.addEventListener("click", onClick, true)
  return () => document.removeEventListener("click", onClick, true)
}
