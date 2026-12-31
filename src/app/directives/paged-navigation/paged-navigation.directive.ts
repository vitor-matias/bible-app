import { isPlatformBrowser } from "@angular/common"
import {
  Directive,
  ElementRef,
  HostListener,
  Input,
  inject,
  input,
  OnChanges,
  OnDestroy,
  output,
  PLATFORM_ID,
  Renderer2,
  SimpleChanges,
} from "@angular/core"

export interface PageState {
  isFirstPage: boolean
  isLastPage: boolean
}

/**
 * Where the page on screen is in the text: a verse, and how far into it, as
 * a share of the pages it runs over (0 when the page is the one it starts
 * on). The share is taken at the page's middle, so a page found again by it
 * is found again in the layout it came from.
 */
interface PageAnchor {
  verse: HTMLElement
  within: number
}

// Tolerates fractional pixel scrolling values typical in zoomed or scaled displays
const SCROLL_THRESHOLD = 5
// Debounce delay to prevent resize reflow thrashing
const RESIZE_DEBOUNCE_MS = 150
// Debounce delay for processing DOM insertions (e.g. newly loaded verses)
const MUTATION_DEBOUNCE_MS = 150
// A smooth page turn has ended by then, even if no scroll event said so
const TURN_SETTLE_MS = 1000
// How long the pages must rest before the verse on screen is noted
const ANCHOR_DEBOUNCE_MS = 150
// A wheel or trackpad is quiet this long before it turns another page: one
// swipe's momentum sends events for a second.
export const WHEEL_REST_MS = 200
// The verses in the block: the reader gives each its number as id, and the
// next book's card, which may have a page of its own, one too
const VERSE_SELECTOR = "[id]"

/**
 * Directive that handles "paged" reading mode navigation.
 * It manages horizontal scrolling in a CSS multi-column layout, computing page boundaries
 * (advanceWidth) to snap scrolling to nearest pages and fix off-center alignments.
 */
/** Focus this soon after Tab is Tab's: WebKit moves it a while after the key. */
const TAB_FOCUS_MS = 500

@Directive({
  selector: "[appPagedNavigation]",
  standalone: true,
})
export class PagedNavigationDirective implements OnChanges, OnDestroy {
  private containerRef = inject<ElementRef<HTMLElement>>(ElementRef)
  private renderer = inject(Renderer2)

  // A setter input with side effects: stays an @Input (no signal input form).
  @Input("appPagedNavigation") set bookBlock(value: HTMLElement | undefined) {
    this._bookBlock = value
    this.observeContentChanges()
  }
  get bookBlock(): HTMLElement | undefined {
    return this._bookBlock
  }
  /** Determines if the reader is in continuous scroll or horizontal paged mode. */
  readonly viewMode = input<"scrolling" | "paged">("scrolling")

  readonly nextChapter = output<void>()
  readonly prevChapter = output<void>()
  readonly pageStateChange = output<PageState>()

  private _bookBlock?: HTMLElement
  private resizeTimeout?: number
  private alignmentTimeout?: number
  private mutationObserver?: MutationObserver
  private stopFontListener?: () => void
  private spacer?: HTMLElement
  private layoutFrame?: number
  private _stayAtEnd = false
  /** A drag under way: the page it started on, and the scroll position then. */
  private drag?: { page: number; left: number }
  /** The page a smooth turn is heading for: another turn goes on from it. */
  private targetPage?: number
  private targetTimeout?: number
  /**
   * Set while a chapter is on its way: turns asked for meanwhile, net, to make
   * on it. Made on the pages still showing, one more asked for a chapter more.
   */
  private heldTurns?: number
  private releaseTimeout?: number
  /**
   * Where the page on screen is. A resize (a rotation, a folding phone,
   * Split View) lays the text out anew, so the page is found again by this,
   * not by its pixel offset, which landed up to 16 verses on.
   */
  private anchor?: PageAnchor
  private anchorTimeout?: number
  private readonly platformId = inject(PLATFORM_ID)
  private resizeObserver?: ResizeObserver
  /** The pages' size as last seen, "WxH". */
  private observedSize?: string

  constructor() {
    if (
      !isPlatformBrowser(this.platformId) ||
      typeof ResizeObserver === "undefined"
    ) {
      return
    }
    // The pages change size with no window resize too: the apps' bars take
    // another height after a rotation, and as they hide.
    this.resizeObserver = new ResizeObserver(() => {
      const size = this.size()
      if (this.observedSize !== undefined && size !== this.observedSize) {
        this.onWindowResize()
      }
      this.observedSize = size
    })
    this.resizeObserver.observe(this.container)
  }

  /**
   * A resize is under way: the layout no longer matches the anchor's page.
   * Read off the pending timer rather than kept as a flag, which a throw in
   * the restore would leave set, and the anchor never noted again. Or the
   * pages changed size and the observer is yet to say so: a layout read
   * before the next frame sends the browser's clamping scroll ahead of it.
   */
  get resizing(): boolean {
    return (
      this.resizeTimeout !== undefined ||
      (this.observedSize !== undefined && this.size() !== this.observedSize)
    )
  }

  /** The pages' size, "WxH". */
  private size(): string {
    return `${this.container.clientWidth}x${this.container.clientHeight}`
  }

  private get container(): HTMLElement {
    return this.containerRef.nativeElement
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes["viewMode"]) return
    this.releaseTurns(false)

    if (this.viewMode() !== "paged") {
      this.removeSpacer()
      this.onScroll()
      return
    }

    // Angular writes the column class on the inner block after this hook, so
    // measuring now would see a single column and read as "last page".
    this.afterLayout(() => {
      this.ensureAlignedScrollWidth()
      this.snapToNearestPage()
      this.onScroll()
    })
  }

  /** Runs `fn` after Angular has written the pending DOM changes. */
  private afterLayout(fn: () => void): void {
    if (!isPlatformBrowser(this.platformId)) return
    if (this.layoutFrame !== undefined) cancelAnimationFrame(this.layoutFrame)
    this.layoutFrame = requestAnimationFrame(() => {
      this.layoutFrame = undefined
      fn()
    })
  }

  ngOnDestroy(): void {
    clearTimeout(this.resizeTimeout)
    clearTimeout(this.alignmentTimeout)
    clearTimeout(this.targetTimeout)
    clearTimeout(this.releaseTimeout)
    clearTimeout(this.anchorTimeout)
    clearTimeout(this.wheelTimeout)
    if (this.layoutFrame !== undefined) cancelAnimationFrame(this.layoutFrame)
    this.mutationObserver?.disconnect()
    this.stopFontListener?.()
    this.resizeObserver?.disconnect()
    this.drag = undefined
    this.removeSpacer()
  }

  private removeSpacer(): void {
    if (this.spacer) {
      this.renderer.removeChild(this.container, this.spacer)
      this.spacer = undefined
    }
  }

  private wheelTimeout?: number

  /** A wheel or a two-finger swipe turns the page: the pages don't scroll. */
  @HostListener("wheel", ["$event"])
  onWheel(event: WheelEvent): void {
    // With Ctrl (a pinch too) or ⌘ it zooms.
    if (this.viewMode() !== "paged" || event.ctrlKey || event.metaKey) return
    // Pinch-zoomed, the scroll pans the page.
    if ((window.visualViewport?.scale ?? 1) > 1) return
    // A sideways swipe would go Back in the browser.
    event.preventDefault()
    const { deltaX, deltaY } = event
    const delta = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY
    if (!delta) return
    const rested = this.wheelTimeout === undefined
    clearTimeout(this.wheelTimeout)
    this.wheelTimeout = window.setTimeout(() => {
      this.wheelTimeout = undefined
    }, WHEEL_REST_MS)
    if (!rested) return
    if (delta > 0) this.nextPage()
    else this.prevPage()
  }

  /**
   * Tab to a note or verse number on another page: the browser scrolls just
   * far enough to show it, which left the columns cut between two pages, or
   * (WebKit) not at all, which left the focus out of sight.
   */
  @HostListener("focusin", ["$event"])
  onFocusIn(event: FocusEvent): void {
    const target = event.target
    if (this.viewMode() !== "paged" || !(target instanceof HTMLElement)) return
    // Focus the app gives back (a sheet closed) leaves the page where it is.
    const tabbed = performance.now() - this.tabbedAt < TAB_FOCUS_MS
    this.following = true
    const show = () => {
      const block = this.bookBlock
      if (!block?.contains(target) || this.drag) return
      // A turn under way is left to finish, unless the keyboard asks to go
      // elsewhere: its focus scroll has stopped the turn part way.
      if (this.targetPage !== undefined && !target.matches(":focus-visible")) {
        return
      }
      const advanceWidth = this.getAdvanceWidth(block)
      if (advanceWidth <= 0) return
      const pages = this.container.scrollLeft / advanceWidth
      const off = Math.abs(pages - Math.round(pages)) * advanceWidth
      if (
        off <= SCROLL_THRESHOLD &&
        // Nor when a turn has begun since: the page is the turn's.
        (!tabbed ||
          this.targetPage !== undefined ||
          this.onScreen(target, advanceWidth))
      ) {
        return
      }
      this.setTarget(undefined)
      this.showPage(
        this.pagesOf(target, advanceWidth).first,
        advanceWidth,
        "instant",
      )
    }
    // After the browser's own scroll to it, which WebKit's can be a frame late
    // in making, to the wrong page.
    requestAnimationFrame(() => {
      show()
      requestAnimationFrame(() => {
        this.following = false
        if (this.targetPage === undefined) show()
      })
    })
  }

  /**
   * Tab from what a turn of the page left behind: on to the page on screen,
   * not back to the one the focus was on.
   */
  @HostListener("document:keydown.tab", ["$event"])
  @HostListener("document:keydown.shift.tab", ["$event"])
  @HostListener("document:keydown.alt.tab", ["$event"])
  @HostListener("document:keydown.alt.shift.tab", ["$event"])
  onTab(event: Event): void {
    const block = this.bookBlock
    const from = event.target
    if (this.viewMode() !== "paged" || !block || event.defaultPrevented) return
    this.tabbedAt = performance.now()
    // A quick second Tab: the page of the first is yet to be shown.
    if (this.following) return
    if (!(from instanceof HTMLElement) || !block.contains(from)) return
    const advanceWidth = this.getAdvanceWidth(block)
    if (advanceWidth <= 0 || this.onScreen(from, advanceWidth)) return
    const onPage = [
      ...block.querySelectorAll<HTMLElement>("a[href], button, [tabindex='0']"),
    ].filter((element) => this.onScreen(element, advanceWidth))
    const next = onPage.at((event as KeyboardEvent).shiftKey ? -1 : 0)
    if (!next) return
    event.preventDefault()
    next.focus({ preventScroll: true })
  }

  private tabbedAt = Number.NEGATIVE_INFINITY
  /** What took the focus is about to have its page shown. */
  private following = false

  private onScreen(element: HTMLElement, advanceWidth: number): boolean {
    const page = this.currentPage(advanceWidth)
    const { first, last } = this.pagesOf(element, advanceWidth)
    return first <= page && page <= last
  }

  @HostListener("scroll")
  onScroll(): void {
    if (this.viewMode() !== "paged" || !this.container) return

    if (this.targetPage !== undefined && this.bookBlock) {
      const left = this.targetPage * this.getAdvanceWidth(this.bookBlock)
      if (Math.abs(this.container.scrollLeft - left) <= SCROLL_THRESHOLD) {
        this.setTarget(undefined)
      }
    }

    const isFirstPage = this.container.scrollLeft <= SCROLL_THRESHOLD
    const maxScroll = this.container.scrollWidth - this.container.clientWidth
    const isLastPage =
      maxScroll <= 0 ||
      this.container.scrollLeft >= maxScroll - SCROLL_THRESHOLD

    this.pageStateChange.emit({ isFirstPage, isLastPage })
    // At once, so a resize right after a turn finds the page turned to (it
    // drops the pending note), and again once the pages rest. Not while a
    // turn or a link is still on its way: the pages it passes are not read.
    if (
      !this.resizing &&
      this.targetPage === undefined &&
      isPlatformBrowser(this.platformId)
    ) {
      this.noteAnchor()
    }
    this.noteAnchorSoon()
  }

  @HostListener("window:resize")
  onWindowResize(): void {
    if (this.viewMode() === "paged") {
      // The resize's own scroll (the browser clamping the old offset) comes
      // next: it must not replace the verse the reader was on.
      clearTimeout(this.anchorTimeout)
      clearTimeout(this.resizeTimeout)
      this.resizeTimeout = window.setTimeout(
        () => this.relayout(),
        RESIZE_DEBOUNCE_MS,
      )
    }
  }

  /** The text has reflowed: back to the reader's place, on pages aligned anew. */
  relayout(): void {
    clearTimeout(this.resizeTimeout)
    try {
      // Not ensureAlignedScrollWidth: its onScroll would note the old offset
      // in the new layout as the place to restore.
      this.alignScrollWidth()
      this.restorePage()
    } finally {
      this.resizeTimeout = undefined
      this.onScroll()
    }
  }

  /** Back to the place in the verse the reader was on, laid out anew. */
  private restorePage(): void {
    if (this.viewMode() !== "paged") return
    const block = this.bookBlock
    const anchor = this.anchor
    if (!block || !anchor?.verse.isConnected || !block.contains(anchor.verse)) {
      this.snapToNearestPage()
      return
    }
    const advanceWidth = this.getAdvanceWidth(block)
    if (advanceWidth <= 0) return
    this._stayAtEnd = false
    this.setTarget(undefined)
    this.showPage(
      this.anchorPage(anchor, advanceWidth),
      advanceWidth,
      "instant",
    )
  }

  /** The page an anchor stands for in the layout as it is now. */
  private anchorPage(
    { verse, within }: PageAnchor,
    advanceWidth: number,
  ): number {
    const { first, last } = this.pagesOf(verse, advanceWidth)
    return Math.min(first + Math.floor(within * (last - first + 1)), last)
  }

  private noteAnchorSoon(): void {
    if (this.resizing || !isPlatformBrowser(this.platformId)) return
    clearTimeout(this.anchorTimeout)
    this.anchorTimeout = window.setTimeout(
      () => this.noteAnchor(),
      ANCHOR_DEBOUNCE_MS,
    )
  }

  /**
   * Notes the first verse that starts on the page on screen, or, on a page
   * that one long verse fills, that verse and how far into it the page is.
   * An anchor is kept while it still stands for the page on screen, so a page
   * found again by it is not noted afresh: by an earlier verse sharing it,
   * or, on the last page of a long verse, by the verse that starts there. A
   * few rotations would walk the reader back, or on. `page` is the one on
   * screen unless given.
   */
  private noteAnchor(page?: number): void {
    const block = this.bookBlock
    if (this.viewMode() !== "paged" || !this.container || !block) return
    const advanceWidth = this.getAdvanceWidth(block)
    if (advanceWidth <= 0) return

    page ??= Math.round(this.container.scrollLeft / advanceWidth)
    const kept = this.anchor
    if (
      kept?.verse.isConnected &&
      block.contains(kept.verse) &&
      this.anchorPage(kept, advanceWidth) === page
    ) {
      return
    }

    let verse: HTMLElement | undefined
    for (const candidate of Array.from(
      block.querySelectorAll<HTMLElement>(VERSE_SELECTOR),
    )) {
      const start = this.pagesOf(candidate, advanceWidth).first
      if (start > page) break
      verse = candidate
      if (start === page) break
    }
    if (!verse) {
      this.anchor = undefined
      return
    }
    const { first, last } = this.pagesOf(verse, advanceWidth)
    // The page's middle, not its start: rounded in another layout, the start
    // can land a page on, and a round trip would not come back.
    const within = first < page ? (page - first + 0.5) / (last - first + 1) : 0
    this.anchor = { verse, within }
  }

  /** The pages an inline verse runs over: its first and last fragments'. */
  private pagesOf(
    element: HTMLElement,
    advanceWidth: number,
  ): { first: number; last: number } {
    // Not the space before a verse's number, left empty at the foot of the
    // page before when the number opens a page: it sent the verse back a page.
    const rects = Array.from(element.getClientRects()).filter(
      (rect) => rect.width > 0,
    )
    const box = element.getBoundingClientRect()
    const origin =
      this.container.getBoundingClientRect().left - this.container.scrollLeft
    const pageAt = (rect: DOMRect) =>
      Math.max(
        0,
        Math.floor((rect.left - origin + SCROLL_THRESHOLD) / advanceWidth),
      )
    const first = pageAt(rects[0] ?? box)
    return {
      first,
      last: Math.max(first, pageAt(rects[rects.length - 1] ?? box)),
    }
  }

  get turnsHeld(): boolean {
    return this.heldTurns !== undefined
  }

  /** A chapter is on its way: turns wait for it (releaseTurns). */
  holdTurns(): void {
    if (this.viewMode() !== "paged") return
    clearTimeout(this.releaseTimeout)
    this.heldTurns ??= 0
    // The turn under way is finished now: cut short, it rested between two
    // pages for as long as the chapter took, or for good if it failed.
    const block = this.bookBlock
    if (block && this.targetPage !== undefined) {
      this.showPage(this.targetPage, this.getAdvanceWidth(block), "instant")
    }
  }

  /**
   * The chapter has landed: with `replay`, makes the turns asked for on the
   * way, once it is at its opening page; else drops them.
   */
  releaseTurns(replay: boolean): void {
    clearTimeout(this.releaseTimeout)
    if (!replay) {
      this.heldTurns = undefined
      return
    }
    this.releaseTimeout = window.setTimeout(() => {
      const turns = this.heldTurns ?? 0
      this.heldTurns = undefined
      // One that passes the chapter's end holds the rest for the next.
      for (let i = 0; i < Math.abs(turns); i++) {
        if (turns > 0) this.nextPage()
        else this.prevPage()
      }
    })
  }

  /** Advances the scroll position by exactly one "page" width (one column + gap). */
  nextPage(behavior: ScrollBehavior = "smooth"): void {
    if (this.viewMode() !== "paged") return
    const block = this.bookBlock
    if (!this.container || !block) return

    if (this.heldTurns !== undefined) {
      // A swipe moved the page under the finger: back to where it was.
      this.cancelDrag()
      this.heldTurns++
      return
    }

    this._stayAtEnd = false
    const advanceWidth = this.getAdvanceWidth(block)
    const currentPageIndex = this.currentPage(advanceWidth)
    const maxScroll = this.container.scrollWidth - this.container.clientWidth
    this.releaseDrag()

    if (
      maxScroll <= 0 ||
      currentPageIndex * advanceWidth >= maxScroll - SCROLL_THRESHOLD
    ) {
      this.nextChapter.emit()
    } else {
      this.turnTo(currentPageIndex + 1, advanceWidth, behavior)
    }
  }

  /** Regresses the scroll position by exactly one "page" width. */
  prevPage(): void {
    if (this.viewMode() !== "paged") return
    const block = this.bookBlock
    if (!this.container || !block) return

    if (this.heldTurns !== undefined) {
      // A swipe moved the page under the finger: back to where it was.
      this.cancelDrag()
      this.heldTurns--
      return
    }

    this._stayAtEnd = false
    const advanceWidth = this.getAdvanceWidth(block)
    const currentPageIndex = this.currentPage(advanceWidth)
    this.releaseDrag()

    if (currentPageIndex * advanceWidth <= SCROLL_THRESHOLD) {
      this.prevChapter.emit()
    } else {
      this.turnTo(Math.max(0, currentPageIndex - 1), advanceWidth)
    }
  }

  /**
   * Moves the page with the finger, `dx` px from where it came down. Past the
   * first or last page the text gives, less the further it goes, as iOS
   * content does at an edge: there is no page there.
   */
  dragBy(dx: number): void {
    if (this.viewMode() !== "paged") return
    const block = this.bookBlock
    if (!this.container || !block) return

    if (!this.drag) {
      // Caught mid-turn, it counts from the page on screen, as iOS's own
      // paging does, not from where the turn was heading.
      const page = Math.round(
        this.container.scrollLeft / this.getAdvanceWidth(block),
      )
      this.setTarget(undefined)
      this.drag = { page, left: this.container.scrollLeft }
      block.style.transition = "none"
      // The transform below carries the columns, and so the scrollable area,
      // with it: pulled past the last page, the browser would clamp the scroll.
      const scrollWidth = this.container.scrollWidth
      this.removeSpacer()
      this.addSpacer(scrollWidth)
    }
    const maxScroll = Math.max(
      0,
      this.container.scrollWidth - this.container.clientWidth,
    )
    const wanted = this.drag.left - dx
    const left = Math.min(Math.max(wanted, 0), maxScroll)
    this.container.scrollLeft = left
    const overshoot = wanted - left
    block.style.transform = overshoot
      ? `translateX(${-rubberband(overshoot, this.container.clientWidth)}px)`
      : ""
  }

  /** A drag let go without a turn: the page goes back to where it was. */
  cancelDrag(): void {
    const block = this.bookBlock
    if (!this.drag || !this.container || !block) return
    const { page } = this.drag
    this.releaseDrag()
    this.turnTo(page, this.getAdvanceWidth(block))
  }

  /** The page turns are counted from: where a drag or a turn under way began. */
  private currentPage(advanceWidth: number): number {
    return (
      this.drag?.page ??
      this.targetPage ??
      Math.round(this.container.scrollLeft / advanceWidth)
    )
  }

  private turnTo(
    page: number,
    advanceWidth: number,
    behavior: ScrollBehavior = "smooth",
  ): void {
    // Now, in the layout the page is counted in: a smooth turn on a wide
    // window takes long enough for a resize to come before it rests.
    this.noteAnchor(page)
    this.setTarget(page)
    this.scrollPages(page * advanceWidth, behavior)
  }

  private setTarget(page: number | undefined): void {
    clearTimeout(this.targetTimeout)
    this.targetPage = page
    if (page !== undefined) {
      this.targetTimeout = window.setTimeout(
        () => this.setTarget(undefined),
        TURN_SETTLE_MS,
      )
    }
  }

  /** Ends a drag; text pulled past an edge springs back. */
  releaseDrag(): void {
    this.drag = undefined
    const block = this.bookBlock
    if (!block?.style.transform) return
    block.style.transition = reducedMotion()
      ? "none"
      : "transform 0.3s ease-out"
    block.style.transform = ""
  }

  /**
   * Page-aligned: scrollIntoView would stop on a seam between two pages. The
   * element is the page's anchor from then on, not the first verse starting
   * on its page: a deep-linked verse lower down would leave the screen when
   * the page is laid out anew.
   */
  scrollToPage(
    element: HTMLElement,
    behavior: ScrollBehavior = "smooth",
  ): void {
    if (this.viewMode() !== "paged") return
    const block = this.bookBlock
    if (!this.container || !block) return

    this._stayAtEnd = false
    this.setTarget(undefined)
    this.ensureAlignedScrollWidth()
    // After aligning, which notes the page still on screen.
    this.anchor = { verse: element, within: 0 }

    const advanceWidth = this.getAdvanceWidth(block)
    if (advanceWidth <= 0) return

    const page = this.pagesOf(element, advanceWidth).first
    this.setTarget(page)
    this.showPage(page, advanceWidth, behavior)
  }

  /** Scrolls to a page, never past the last. */
  private showPage(
    page: number,
    advanceWidth: number,
    behavior: ScrollBehavior,
  ): void {
    const maxScroll = Math.max(
      0,
      this.container.scrollWidth - this.container.clientWidth,
    )
    this.scrollPages(Math.min(page * advanceWidth, maxScroll), behavior)
  }

  /** Every scroll to a page: no sliding with reduced motion asked for. */
  private scrollPages(left: number, behavior: ScrollBehavior): void {
    this.container.scrollTo({
      left,
      behavior: reducedMotion() ? "instant" : behavior,
    })
  }

  scrollToEnd(): void {
    // Scrolling mode has no pages to stay on, and switching would inherit it.
    this._stayAtEnd = this.viewMode() === "paged"
    this.setTarget(undefined)
    this.snapToEnd()
  }

  /** A chapter opened anywhere but its end: late content must not send it there. */
  openAtStart(): void {
    this._stayAtEnd = false
    // The turn to the last chapter's page, still under way, is not this one's.
    this.setTarget(undefined)
    this.ensureAlignedScrollWidth()
  }

  private snapToEnd(): void {
    this.ensureAlignedScrollWidth()
    const block = this.bookBlock
    if (!this.container || !block) return

    const maxScroll = this.container.scrollWidth - this.container.clientWidth
    this.container.scrollLeft = Math.max(maxScroll, 0)
  }

  private snapToNearestPage(): void {
    if (this.viewMode() !== "paged") return
    const block = this.bookBlock
    if (!this.container || !block) return

    const advanceWidth = this.getAdvanceWidth(block)
    const scrollLeft = this.container.scrollLeft

    this.setTarget(undefined)
    const pageIndex = Math.round(scrollLeft / advanceWidth)
    this.scrollPages(pageIndex * advanceWidth, "smooth")
  }

  /**
   * Calculates the exact pixel width of a single "page" (column) to advance.
   * This includes the visible width minus padding, plus the CSS column gap.
   */
  private getAdvanceWidth(block: HTMLElement): number {
    const style = window.getComputedStyle(block)
    const gap = parseFloat(style.columnGap) || 0
    const paddingLeft = parseFloat(style.paddingLeft) || 0
    const paddingRight = parseFloat(style.paddingRight) || 0
    // Not clientWidth, which is rounded: a Pixel's 411.43px page turned by
    // 411 drifted further with every page, and ended in an empty one.
    return (
      block.getBoundingClientRect().width - (paddingLeft + paddingRight) + gap
    )
  }

  /**
   * With a 2-column layout and an odd total number of columns,
   * maxScroll is not a multiple of advanceWidth, causing the last
   * page to be off-center. This method adds a spacer element to
   * extend the scrollable area to the next aligned boundary.
   */
  ensureAlignedScrollWidth(): void {
    this.alignScrollWidth()
    // Late content (lazy introduction, fonts) changes the page count; a stale
    // "last page" state would hide the next control.
    this.onScroll()
  }

  private alignScrollWidth(): void {
    // Read with the spacer still there: without it, the browser pulls a last
    // page back to where the text ends, half a page short.
    const { scrollLeft } = this.container
    this.removeSpacer()

    const block = this._bookBlock
    if (!this.container || !block || this.viewMode() !== "paged") return

    const advanceWidth = this.getAdvanceWidth(block)
    if (advanceWidth <= 0) return

    keepHeadingsWithText(block)

    const scrollWidth = this.container.scrollWidth
    const clientWidth = this.container.clientWidth
    const maxScroll = scrollWidth - clientWidth

    const remainder = maxScroll % advanceWidth
    // A remainder of a pixel or two is the columns' rounding, not a page:
    // padding it out would add a page with nothing on it.
    if (
      maxScroll > 0 &&
      remainder > SCROLL_THRESHOLD &&
      advanceWidth - remainder > SCROLL_THRESHOLD
    ) {
      this.addSpacer(scrollWidth + advanceWidth - remainder)
    }
    // Laid out without the spacer, or the headings, the scroll was clamped.
    if (this.container.scrollLeft !== scrollLeft) {
      this.container.scrollLeft = scrollLeft
      // Setting it stops a turn that was still sliding: on it goes.
      if (this.targetPage !== undefined) {
        this.showPage(this.targetPage, advanceWidth, "smooth")
      }
    }
  }

  /** Keeps the scrollable area at least `scrollWidth` wide. */
  private addSpacer(scrollWidth: number): void {
    this.spacer = this.renderer.createElement("div")

    if (this.spacer) {
      this.renderer.setStyle(this.spacer, "position", "absolute")
      this.renderer.setStyle(this.spacer, "top", "0")
      this.renderer.setStyle(this.spacer, "left", `${scrollWidth - 1}px`)
      this.renderer.setStyle(this.spacer, "width", "1px")
      this.renderer.setStyle(this.spacer, "height", "1px")
      this.renderer.setStyle(this.spacer, "pointerEvents", "none")

      this.renderer.appendChild(this.container, this.spacer)
    }
  }

  /**
   * Watches the inner container for newly injected content (like verses loading).
   * Automatically recalculates aligning boundaries to prevent clipping text.
   */
  private observeContentChanges(): void {
    // The server DOM has no observers.
    if (!isPlatformBrowser(this.platformId)) return
    this.mutationObserver?.disconnect()
    this.stopFontListener?.()
    const block = this._bookBlock
    if (!block) return

    this.mutationObserver = new MutationObserver(() => this.alignSoon(block))
    this.mutationObserver.observe(block, { childList: true, subtree: true })
    // A late font rewraps the columns, and the heading's rest was measured.
    this.stopFontListener = this.renderer.listen(
      document.fonts,
      "loadingdone",
      () => this.alignSoon(block),
    )
  }

  private alignSoon(block: HTMLElement): void {
    clearTimeout(this.alignmentTimeout)
    this.alignmentTimeout = window.setTimeout(() => {
      requestAnimationFrame(() => {
        // Not while a drag or its spring-back moves the columns: they'd be
        // measured out of place, and the scroll clamped without the spacer.
        if (this.drag || block.getAnimations().length > 0) {
          this.alignSoon(block)
        } else if (this._stayAtEnd) {
          this.snapToEnd()
        } else {
          this.ensureAlignedScrollWidth()
        }
      })
    }, MUTATION_DEBOUNCE_MS)
  }
}

/** What fills the rest of the column before a heading (styles.css). */
const PAGE_REST = "--page-rest"

/**
 * Sends a section heading left alone at the foot of a column on to the text
 * it heads. By hand: headings are inline boxes in the verses' text, for
 * Safari's sake (verse.component.css), and `break-after` works on blocks.
 */
function keepHeadingsWithText(block: HTMLElement): void {
  const parts = Array.from(
    block.querySelectorAll<HTMLElement>(
      "verse [data-section-heading], .verseRun:not(.verseText)",
    ),
  )
  const isText = (part: HTMLElement) => part.classList.contains("verseRun")
  // Where the rest is set; its .pageRest draws it, after the line break.
  const holderOf = (heading: HTMLElement) =>
    heading.closest<HTMLElement>("verse-section, .verseText")
  for (const part of parts) {
    if (!isText(part)) holderOf(part)?.style.removeProperty(PAGE_REST)
  }

  const padding = Number.parseFloat(getComputedStyle(block).paddingBottom) || 0
  const foot = block.getBoundingClientRect().bottom - padding
  parts.forEach((part, i) => {
    if (isText(part)) return
    const text = parts
      .slice(i + 1)
      .find((next) => isText(next) && next.textContent?.trim())
    const holder = holderOf(part)
    if (!text || !holder) return
    const box = part.closest(".center") ?? part
    // The text ends its first line above the heading: in the next column.
    const alone = () =>
      (text.getClientRects()[0]?.bottom ?? 0) <= box.getBoundingClientRect().top
    if (!alone()) return
    const rest = foot - box.getBoundingClientRect().top
    holder.style.setProperty(PAGE_REST, `${Math.floor(rest)}px`)
    // Taller than a page, it can't have its text beside it.
    if (alone()) holder.style.removeProperty(PAGE_REST)
  })
}

const reducedMotion = (): boolean =>
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches

/**
 * How far content follows a finger `overshoot` px past an edge of a
 * `dimension` px view: nearly 1:1 at first, ever less after.
 */
function rubberband(overshoot: number, dimension: number): number {
  const constant = 0.55
  return (
    (overshoot * dimension * constant) /
    (dimension + constant * Math.abs(overshoot))
  )
}
