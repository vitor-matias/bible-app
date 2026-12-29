import { isPlatformBrowser } from "@angular/common"
import {
  Directive,
  ElementRef,
  inject,
  input,
  OnDestroy,
  output,
  PLATFORM_ID,
} from "@angular/core"
import { AutoScrollService } from "../../services/auto-scroll.service"
import { LAYOUT_SETTLE_MS } from "../../services/bible-reader-animation.service"

/**
 * How often the place is noted while the text scrolls. In the longest chapter
 * a slow phone takes some 10 ms over it: often enough to drop frames at 100.
 */
export const NOTE_MS = 300

/** The character that opens the top line, and how far that line is from the view's top. */
interface Place {
  node: Text
  at: number
  top: number
}

/**
 * Keeps the reader's line at the top of continuous text when the text is laid
 * out anew: a folding phone, a rotation, Split View, a resized window. The
 * browser keeps the scroll distance, which is other text at another width, and
 * WebKit has no scroll anchoring. Goes on the text; its scroller is whatever
 * scrolls around it, or the page itself (`pageScrolls`). Page view keeps its own
 * place (PagedNavigationDirective).
 */
@Directive({ selector: "[appKeepPlace]" })
export class KeepPlaceDirective implements OnDestroy {
  /** False in page view. */
  readonly enabled = input(true, { alias: "appKeepPlace" })
  /**
   * The page is what scrolls. Asked for: elsewhere it only moves on its own,
   * under a keyboard. What covers its top is the text's scroll margin.
   */
  readonly pageScrolls = input(false)
  /**
   * Before the page scrolls with no reader scrolling it: moved here, or by the
   * browser as it keeps its own anchor through a pinch.
   */
  readonly moves = output<void>()

  private readonly host =
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement
  private readonly autoScroll = inject(AutoScrollService)
  private scroller?: Element
  /** "top" stays at the very top, whatever is above the first line there. */
  private place?: Place | "top"
  /** Where the page was when the place was noted, and where it is since. */
  private notedAt = 0
  private scrolledTo = 0
  /** The page's height then: in another, the browser may move it on its own. */
  private notedHeight = 0
  /** The width the place was noted in. */
  private width?: number
  /** Where the last restore left the page: no new place until it moves. */
  private restored?: number
  /** Until then, late reflow (the verses' indent pass, fonts) is followed. */
  private settleUntil = 0
  private noteTimer?: ReturnType<typeof setTimeout>
  private touching = false
  /** Two fingers or more, resizing the text at every move: nothing to note. */
  private pinching = false
  /** Where the page was when a finger held a restore back. */
  private heldAt?: number
  private resizeObserver?: ResizeObserver
  private readonly listeners = new AbortController()
  /** The listeners on what is touched, until the last finger lifts. */
  private touched?: AbortController

  constructor() {
    if (
      !isPlatformBrowser(inject(PLATFORM_ID)) ||
      typeof ResizeObserver === "undefined"
    ) {
      return
    }
    // Its height changes too, which alone is no reason to move.
    this.resizeObserver = new ResizeObserver(() => this.onResize())
    this.resizeObserver.observe(this.host)

    const options = {
      capture: true,
      passive: true,
      signal: this.listeners.signal,
    }
    document.addEventListener("scroll", (e) => this.onScroll(e), options)
    for (const type of ["touchstart", "touchend", "touchcancel"] as const) {
      document.addEventListener(type, this.onTouch, options)
    }
  }

  ngOnDestroy(): void {
    clearTimeout(this.noteTimer)
    this.resizeObserver?.disconnect()
    this.listeners.abort()
    this.touched?.abort()
  }

  /** The text has reflowed: back to the reader's place. */
  restore(): void {
    this.settleUntil = performance.now() + LAYOUT_SETTLE_MS
    this.applyOnceLifted()
  }

  private applyOnceLifted(): void {
    if (this.touching) {
      this.heldAt ??= this.scroller?.scrollTop
    } else {
      this.apply()
    }
  }

  private onResize(): void {
    const width = this.host.clientWidth
    // Hidden: there is no layout to compare with.
    if (!width) return
    const changed = this.width !== undefined && width !== this.width
    this.width = width
    if (changed) {
      this.restore()
    } else if (
      performance.now() < this.settleUntil &&
      this.scroller?.scrollTop === this.restored
    ) {
      this.applyOnceLifted()
    }
  }

  private onScroll(event: Event): void {
    const target =
      this.pageScrolls() && event.target === document
        ? document.scrollingElement
        : event.target
    if (!(target instanceof Element) || target === this.host) return
    if (!target.contains(this.host)) return
    this.scroller = target
    if (this.pinching) this.moves.emit()
    // Not the browser's own, to a new width or height (Chromium's anchoring,
    // all through a pinch), nor a held one.
    if (
      this.heldAt === undefined &&
      this.host.clientWidth === this.width &&
      target.scrollHeight === this.notedHeight
    ) {
      this.scrolledTo = target.scrollTop
    }
    this.noteSoon()
  }

  private readonly onTouch = (event: Event): void => {
    const fingers = (event as TouchEvent).touches.length
    if (!fingers) {
      this.touched?.abort()
      this.touched = undefined
    } else if (event.type === "touchstart") {
      // A verse taken away under the finger, with its chapter, is still told
      // of the lift; the document isn't.
      this.touched ??= new AbortController()
      const { signal } = this.touched
      const options = { capture: true, passive: true, signal }
      event.target?.addEventListener("touchend", this.onTouch, options)
      event.target?.addEventListener("touchcancel", this.onTouch, options)
    }
    this.touching = fingers > 0
    if (fingers > 1 && !this.pinching) {
      // What was scrolled, while the text is still as it was read.
      if (this.noteTimer !== undefined) this.note()
      this.pinching = true
    } else if (!fingers && this.pinching) {
      this.pinching = false
      this.noteSoon()
    }
    if (this.touching || this.heldAt === undefined) return
    const still = this.scroller?.scrollTop === this.heldAt
    this.heldAt = undefined
    // A finger that dragged meanwhile has chosen another place.
    if (still) this.apply()
    else this.noteSoon()
  }

  private noteSoon(): void {
    this.noteTimer ??= setTimeout(() => {
      this.noteTimer = undefined
      this.note()
    }, NOTE_MS)
  }

  private note(): void {
    const scroller = this.scroller
    if (!this.enabled()) {
      this.place = this.restored = undefined
      return
    }
    // Another width: the browser's clamping scroll, ahead of the observer.
    if (!scroller || this.heldAt !== undefined || this.pinching) return
    if (this.host.clientWidth !== this.width) return
    if (
      this.restored !== undefined &&
      Math.abs(scroller.scrollTop - this.restored) <= 1
    ) {
      return
    }
    this.restored = undefined
    this.notedAt = this.scrolledTo = scroller.scrollTop
    this.notedHeight = scroller.scrollHeight
    this.place =
      scroller.scrollTop <= 1
        ? "top"
        : lineBelow(this.host, this.viewTop(scroller))
  }

  private apply(): void {
    const { scroller } = this
    if (!this.enabled() || !scroller || !this.place) return
    // Scrolled on since the place was noted: its line has moved up with it.
    const since = this.scrolledTo - this.notedAt
    // Back at the top since then: there, whatever the line. Not where a restore
    // left it, in a layout with nothing to scroll.
    const place = since < 0 && this.scrolledTo <= 1 ? "top" : this.place
    if (place === "top") {
      if (since > 1) return
      this.place = place
      this.moveTo(scroller, 0)
    } else {
      // Another chapter's text.
      if (!place.node.isConnected) return
      const line = charRect(place.node, place.at)
      if (!line) return
      const top = place.top - since
      this.moveTo(
        scroller,
        scroller.scrollTop + line.top - this.viewTop(scroller) - top,
      )
      this.place = { ...place, top }
    }
    this.restored = this.notedAt = this.scrolledTo = scroller.scrollTop
    this.notedHeight = scroller.scrollHeight
    this.autoScroll.resync()
  }

  /** Where the visible text starts: under the bars. */
  private viewTop(scroller: Element): number {
    // The page's own box moves as it scrolls.
    const [box, cover] = this.pageScrolls()
      ? [0, getComputedStyle(this.host).scrollMarginTop]
      : [
          scroller.getBoundingClientRect().top,
          getComputedStyle(scroller).scrollPaddingTop,
        ]
    return box + (Number.parseFloat(cover) || 0)
  }

  private moveTo(scroller: Element, top: number): void {
    if (Math.abs(scroller.scrollTop - top) >= 1) this.moves.emit()
    scroller.scrollTop = top
  }
}

/** A line is in view while its middle is. */
const isBelow = (rect: DOMRect, y: number) => rect.top + rect.height / 2 > y

function charRect(node: Text, at: number): DOMRect | undefined {
  const range = document.createRange()
  range.setStart(node, at)
  range.setEnd(node, Math.min(at + 1, node.length))
  return Array.from(range.getClientRects()).find((rect) => rect.width > 0)
}

/** The first character under `y`, in reading order. */
function lineBelow(root: Node, y: number): Place | undefined {
  const range = document.createRange()
  for (const node of Array.from(root.childNodes)) {
    if (node instanceof Text) {
      const place = charBelow(node, y)
      if (place) return { ...place, top: place.top - y }
    } else if (node instanceof Element) {
      // Every line of an inline verse, not the box around them.
      range.selectNode(node)
      if (!Array.from(range.getClientRects()).some((r) => isBelow(r, y))) {
        continue
      }
      // A closed panel keeps its lines, hidden, under the rows that follow.
      if (getComputedStyle(node).visibility === "hidden") continue
      const place = lineBelow(node, y)
      if (place) return place
    }
  }
  return undefined
}

/** By halves; `top` is still the viewport's. */
function charBelow(node: Text, y: number): Place | undefined {
  let low = 0
  let high = node.length
  while (low < high) {
    let middle = (low + high) >> 1
    let rect = charRect(node, middle)
    // Collapsed white space has no box: the next character speaks for it.
    while (!rect && middle + 1 < high) rect = charRect(node, ++middle)
    if (rect && !isBelow(rect, y)) low = middle + 1
    else high = (low + high) >> 1
  }
  for (; low < node.length; low++) {
    const rect = charRect(node, low)
    if (rect && isBelow(rect, y)) return { node, at: low, top: rect.top }
  }
  return undefined
}
