import { DOCUMENT } from "@angular/common"
import {
  booleanAttribute,
  Directive,
  ElementRef,
  inject,
  input,
  type OnDestroy,
  type OnInit,
  output,
  Renderer2,
} from "@angular/core"
import { PreferencesService } from "../services/preferences.service"
import { SystemTextSizeService } from "../services/system-text-size.service"

const MIN_FONT_SIZE = 70
/**
 * As large as the iPhone's third accessibility text size (AX3, 235% of the
 * body text). The two above it left a handful of words to a line.
 */
const MAX_FONT_SIZE = 235
/** Past this, lines are too short to justify: they set ragged-right. */
const JUSTIFY_MAX_FONT_SIZE = 180
/**
 * One press of A-/A+ (percent points). 5 took 33 presses across the range, and
 * a reader at 150% zoom found it slow; 10 is the Android sheet's step. Sizes
 * stored with the old step (105, 115...) stay valid: a press lands on the grid.
 */
const FONT_STEP = 10
/** The grid the iPhone's own size is rounded to: finer than a press. */
const SYSTEM_SIZE_GRID = 5

/** The text size's range, for a control that shows it (the Android app's sheet). */
export interface TextSize {
  /** Percent of the standard size. */
  percent: number
  min: number
  max: number
  /** Not at the size the text opens at without a choice of the reader's. */
  canReset: boolean
}

/**
 * Android's WebView multiplies every font size by the system's (--text-zoom,
 * NativeShellService); 1 everywhere else.
 */
export function textZoom(document: Document): number {
  const noted = document.documentElement.style.getPropertyValue("--text-zoom")
  return Number.parseFloat(noted) || 1
}

/**
 * The largest size on offer: MAX_FONT_SIZE in all, the system's zoom included,
 * and never more than it of the app's own under a zoom below 1.
 */
function maxFontSize(zoom: number): number {
  const room = Math.max(100, Math.floor(MAX_FONT_SIZE / zoom))
  return Math.min(MAX_FONT_SIZE, room)
}

/**
 * The text size (%) a reader opens at: the one chosen in the app; until one
 * is, in the iOS app, the iPhone's own text size, to the nearest step (not
 * saved, so it keeps following it); else null, for the standard size.
 * `system` is asked only when no size was chosen. A size past what `zoom`
 * leaves room for is held back, not forgotten.
 */
export function startingFontSize(
  stored: unknown,
  system: () => number | null,
  zoom = 1,
): number | null {
  const clamp = (size: number) =>
    Math.max(MIN_FONT_SIZE, Math.min(size, maxFontSize(zoom)))
  if (stored !== null && stored !== undefined) {
    const parsed =
      typeof stored === "number" ? stored : parseFloat(String(stored))
    if (Number.isFinite(parsed)) return clamp(parsed)
  }
  const percent = system()
  return percent === null
    ? null
    : clamp(Math.round(percent / SYSTEM_SIZE_GRID) * SYSTEM_SIZE_GRID)
}

@Directive({
  selector: "[unifiedGestures]",
  standalone: true,
  exportAs: "unifiedGestures",
})
export class UnifiedGesturesDirective implements OnInit, OnDestroy {
  private el = inject(ElementRef)
  private renderer = inject(Renderer2)
  private preferencesService = inject(PreferencesService)
  private systemTextSize = inject(SystemTextSizeService)
  private document = inject(DOCUMENT)

  readonly swipeLeft = output<void>()
  readonly swipeRight = output<void>()
  /** A sideways drag under way: how far (px) the finger is from where it came down. */
  readonly swipeMove = output<number>()
  /** A sideways drag let go without turning: whatever followed it goes back. */
  readonly swipeCancel = output<void>()
  readonly pinchZoom = output<{
    scale: number
  }>()
  /** The text size, as it opens and whenever it changes. */
  readonly textSizeChange = output<TextSize>()

  private readonly BASE_FONT_SIZE = 100
  private currentFontSize: number
  private readonly FONT_STEP = FONT_STEP

  // Touch tracking variables
  private touches: { [key: number]: Touch } = {}
  private initialDistance = 0
  private initialScale = 1
  private lastScale = 1

  // Swipe tracking
  private swipeStartX = 0
  private swipeStartY = 0
  /** The finger's latest positions, for its speed as it lets go. */
  private swipeSamples: { x: number; time: number }[] = []
  private isSwipeGesture = false
  private isPinchGesture = false

  // Swipes. A diagonal flick while scrolling used to change the chapter.
  /** Movement before a gesture commits to an axis; a scroll stays a scroll. */
  private readonly AXIS_LOCK_DISTANCE = 12
  /** A deliberate drag: this share of the width, at any speed. */
  private readonly SWIPE_MIN_SHARE = 0.35
  /** Or a flick: this far (px), this fast as it lets go (px/ms; 0.6 is 600 px/s). */
  private readonly FLICK_MIN_DISTANCE = 60
  private readonly FLICK_MIN_SPEED = 0.6
  /** Moving back this fast as it lets go, the finger takes the swipe back. */
  private readonly REVERSE_MIN_SPEED = 0.2
  /** The speed on letting go is the speed over this last stretch (ms). */
  private readonly RELEASE_WINDOW = 100
  private swipeAxis: "x" | "y" | null = null
  private readonly MIN_FONT_SIZE = MIN_FONT_SIZE
  private maxSize = MAX_FONT_SIZE
  private zoom = 1
  /** A pinch changing the size by less than this leaves the percent as shown. */
  private readonly PINCH_MIN_CHANGE = 0.5
  private readonly boundTouchStart = this.onTouchStart.bind(this)
  private readonly boundTouchMove = this.onTouchMove.bind(this)
  private readonly boundTouchEnd = this.onTouchEnd.bind(this)
  private readonly boundTouchCancel = this.onTouchCancel.bind(this)
  private readonly boundTextZoom = this.applySize.bind(this)
  /** Sized in another tab: A+ here would step from, and save over, the old size. */
  private readonly boundStorage = ({ key }: StorageEvent) => {
    if (key === null || key.startsWith("fontSize")) this.applySize()
  }
  readonly fontSizeContext = input<string>()
  /** The context whose size this text opens at until it has one of its own. */
  readonly fontSizeFrom = input<string>()
  /**
   * `[unifiedGestures]="false"`: off, for text inside another element that
   * already has the directive (it would size it twice). Read once, at init.
   */
  readonly enabled = input(true, {
    alias: "unifiedGestures",
    transform: booleanAttribute,
  })

  constructor() {
    this.currentFontSize = this.BASE_FONT_SIZE
  }

  ngOnInit() {
    if (!this.enabled()) return
    const element = this.el.nativeElement
    this.applySize()
    // Android's text size changed; NativeShellService has noted it by then.
    this.document.defaultView?.addEventListener(
      "systemtextzoom",
      this.boundTextZoom,
    )
    this.document.defaultView?.addEventListener("storage", this.boundStorage)
    // Let the element keep its own scroll behavior while we take ownership of
    // custom swipe and pinch gestures.
    element.style.touchAction = "pan-y pinch-zoom"

    element.addEventListener("touchstart", this.boundTouchStart, {
      passive: false,
    })
    element.addEventListener("touchmove", this.boundTouchMove, {
      passive: false,
    })
    element.addEventListener("touchend", this.boundTouchEnd, {
      passive: false,
    })
    element.addEventListener("touchcancel", this.boundTouchCancel, {
      passive: false,
    })
  }

  /** The size the text opens at, under the system's zoom as it is now. */
  private applySize(): void {
    this.zoom = textZoom(this.document)
    this.maxSize = maxFontSize(this.zoom)
    const size = startingFontSize(
      this.preferencesService.getFontSize(this.getFontSizeContext()) ??
        this.inheritedFontSize(),
      () => this.systemTextSize.percent(),
      this.zoom,
    )
    const hasValidSize = size !== null
    if (size !== null) this.currentFontSize = size

    if (hasValidSize) {
      this.setFontSize(this.currentFontSize)
    } else {
      // Sized before, and reset in another tab.
      if (this.currentFontSize !== this.BASE_FONT_SIZE) {
        this.setFontSize(this.BASE_FONT_SIZE)
      }
      this.currentFontSize = this.BASE_FONT_SIZE
      // The system's zoom alone can make the standard size a large one.
      this.markLargeText(this.BASE_FONT_SIZE)
    }

    this.lastScale = this.currentFontSize / this.BASE_FONT_SIZE
    this.emitTextSize()
  }

  ngOnDestroy() {
    this.document.defaultView?.removeEventListener(
      "systemtextzoom",
      this.boundTextZoom,
    )
    this.document.defaultView?.removeEventListener("storage", this.boundStorage)
    const element = this.el.nativeElement
    element.removeEventListener("touchstart", this.boundTouchStart)
    element.removeEventListener("touchmove", this.boundTouchMove)
    element.removeEventListener("touchend", this.boundTouchEnd)
    element.removeEventListener("touchcancel", this.boundTouchCancel)
  }

  private onTouchStart(e: TouchEvent) {
    // Update touches tracking
    for (let i = 0; i < e.touches.length; i++) {
      this.touches[e.touches[i].identifier] = e.touches[i]
    }

    // A control's own drag (the +365 card's slider): no swipe (owner: a
    // seek dragged turned the chapter).
    const target = e.target instanceof Element ? e.target : null
    if (e.touches.length === 1 && target?.closest("[data-no-swipe]")) {
      this.isSwipeGesture = false
      return
    }
    if (e.touches.length === 1) {
      // Single touch - potential swipe, unless it starts on a control that
      // takes the drag for itself (data-no-swipe: a column divider): its touch
      // events reach this host all the same, and the release would turn the
      // chapter as well as move the control.
      const keptByControl =
        e.target instanceof Element && !!e.target.closest("[data-no-swipe]")
      this.swipeStartX = e.touches[0].clientX
      this.swipeStartY = e.touches[0].clientY
      this.swipeSamples = [{ x: this.swipeStartX, time: Date.now() }]
      this.swipeAxis = null
      this.isSwipeGesture = !keptByControl
      this.isPinchGesture = false
    } else if (e.touches.length === 2) {
      // Two touches - pinch gesture, prevent default to override browser zoom
      e.preventDefault()
      this.endDrag()
      this.isSwipeGesture = false
      this.isPinchGesture = true
      this.initialDistance = this.getDistance(e.touches[0], e.touches[1])
      this.initialScale = this.lastScale
    }
  }

  private onTouchMove(e: TouchEvent) {
    // Update touches tracking
    for (let i = 0; i < e.touches.length; i++) {
      this.touches[e.touches[i].identifier] = e.touches[i]
    }

    if (this.isPinchGesture && e.touches.length === 2) {
      // Prevent default only for pinch gestures
      e.preventDefault()
      this.handlePinchMove(e)
    } else if (this.isSwipeGesture && e.touches.length === 1) {
      const x = e.touches[0].clientX
      this.recordSample(x, Date.now())
      const deltaX = Math.abs(x - this.swipeStartX)
      const deltaY = Math.abs(e.touches[0].clientY - this.swipeStartY)
      if (
        this.swipeAxis === null &&
        Math.max(deltaX, deltaY) >= this.AXIS_LOCK_DISTANCE
      ) {
        this.swipeAxis = isMostlyHorizontal(deltaX, deltaY) ? "x" : "y"
      }
      if (this.swipeAxis === "y") {
        this.isSwipeGesture = false
      } else if (this.swipeAxis === "x") {
        // A sideways swipe: suppress the browser's own handling so the
        // chapter/page navigation wins consistently.
        e.preventDefault()
        this.swipeMove.emit(x - this.swipeStartX)
      }
    } else {
      // Gesture changed, reset
      if (this.isPinchGesture) this.handlePinchEnd()
      this.endDrag()
      this.isSwipeGesture = false
      this.isPinchGesture = false
    }
  }

  private onTouchEnd(e: TouchEvent) {
    // Remove ended touches from tracking
    for (let i = 0; i < e.changedTouches.length; i++) {
      delete this.touches[e.changedTouches[i].identifier]
    }

    if (this.isSwipeGesture && e.changedTouches.length === 1) {
      this.handleSwipeEnd(e.changedTouches[0])
    }

    if (this.isPinchGesture) {
      this.handlePinchEnd()
    }

    // Reset gesture tracking when no touches remain
    if (Object.keys(this.touches).length === 0) {
      this.isSwipeGesture = false
      this.isPinchGesture = false
    }
  }

  private onTouchCancel(e: TouchEvent) {
    // Clear all touches on cancel
    this.touches = {}
    if (this.isPinchGesture) this.handlePinchEnd()
    this.endDrag()
    this.isSwipeGesture = false
    this.isPinchGesture = false
  }

  /** Whatever followed a sideways drag goes back: it ended without a turn. */
  private endDrag(): void {
    if (this.isSwipeGesture && this.swipeAxis === "x") this.swipeCancel.emit()
  }

  private recordSample(x: number, time: number): void {
    this.swipeSamples.push({ x, time })
    // Older ones never count towards the speed on letting go.
    while (this.swipeSamples[0].time < time - this.RELEASE_WINDOW) {
      this.swipeSamples.shift()
    }
  }

  /**
   * How fast (px/ms, signed) the finger was moving as it let go: over the
   * last moment only, so a pause before a flick doesn't slow the flick, and a
   * finger held still before lifting reads as still.
   */
  private releaseVelocity(x: number, time: number): number {
    const first = this.swipeSamples.find(
      (sample) => sample.time >= time - this.RELEASE_WINDOW,
    )
    if (!first || time <= first.time) return 0
    return (x - first.x) / (time - first.time)
  }

  // As iOS's own swipes decide: on the finger's speed as it lets go when it
  // is moving, else on how far it went. Pulling back before letting go
  // cancels, however far it had gone.
  private handleSwipeEnd(touch: Touch) {
    const deltaX = touch.clientX - this.swipeStartX
    const distance = Math.abs(deltaX)
    const drift = Math.abs(touch.clientY - this.swipeStartY)
    // Along the swipe: negative when the finger was heading back.
    const speed =
      this.releaseVelocity(touch.clientX, Date.now()) * Math.sign(deltaX)
    const width = this.el.nativeElement.clientWidth || window.innerWidth
    const reversed = speed <= -this.REVERSE_MIN_SPEED
    const deliberate = distance >= width * this.SWIPE_MIN_SHARE
    const flick =
      distance >= this.FLICK_MIN_DISTANCE && speed >= this.FLICK_MIN_SPEED

    // A swipe that locked onto the vertical axis already ended in
    // onTouchMove; this one may still have drifted.
    if (
      isMostlyHorizontal(distance, drift) &&
      !reversed &&
      (deliberate || flick)
    ) {
      if (deltaX > 0) {
        this.swipeRight.emit()
      } else {
        this.swipeLeft.emit()
      }
    } else {
      this.endDrag()
    }
  }

  private handlePinchMove(e: TouchEvent) {
    const currentDistance = this.getDistance(e.touches[0], e.touches[1])
    const scale =
      Number.isFinite(this.initialDistance) && this.initialDistance > 1e-6
        ? (currentDistance / this.initialDistance) * this.initialScale
        : this.initialScale

    // Clamp the gesture so a wild pinch never leaves the text unreadably tiny or huge.
    const newFontSize = this.BASE_FONT_SIZE * scale
    const clampedFontSize = Math.max(
      this.MIN_FONT_SIZE,
      Math.min(newFontSize, this.maxSize),
    )

    this.setFontSize(clampedFontSize)
    this.currentFontSize = clampedFontSize
  }

  private handlePinchEnd() {
    const start = this.lastScale * this.BASE_FONT_SIZE
    // Saving a mere two-finger tap would stop the iOS app following the system size.
    if (Math.abs(this.currentFontSize - start) < this.PINCH_MIN_CHANGE) return

    this.lastScale = this.currentFontSize / this.BASE_FONT_SIZE

    // Store the new font size
    this.preferencesService.setFontSize(
      this.currentFontSize,
      this.getFontSizeContext(),
    )
    this.emitTextSize()
  }

  private getDistance(touch1: Touch, touch2: Touch): number {
    const dx = touch1.clientX - touch2.clientX
    const dy = touch1.clientY - touch2.clientY
    return Math.sqrt(dx * dx + dy * dy)
  }

  /**
   * A size up. A larger `step` (the Android app's 10) lands on its own grid,
   * so 105 goes to 110 rather than 115. The grid is taken from the size as
   * shown: a pinch leaves sizes like 119.6, shown as 120, which would
   * otherwise step to 120 and seem not to move.
   */
  public increaseFontSize(step: number = this.FONT_STEP): void {
    const shown = Math.round(this.currentFontSize)
    this.adjustFontSize(
      (Math.floor(shown / step) + 1) * step - this.currentFontSize,
    )
  }

  public decreaseFontSize(step: number = this.FONT_STEP): void {
    const shown = Math.round(this.currentFontSize)
    this.adjustFontSize(
      (Math.ceil(shown / step) - 1) * step - this.currentFontSize,
    )
  }

  /** Back to the size the text opens at without a choice: standard, or the system's. */
  public resetFontSize(): void {
    this.preferencesService.clearFontSize(this.getFontSizeContext())
    const size = this.defaultFontSize()
    this.setFontSize(size)
    this.currentFontSize = size
    this.lastScale = size / this.BASE_FONT_SIZE
    this.emitTextSize()
  }

  private defaultFontSize(): number {
    return (
      startingFontSize(
        this.inheritedFontSize(),
        () => this.systemTextSize.percent(),
        this.zoom,
      ) ?? this.BASE_FONT_SIZE
    )
  }

  private inheritedFontSize(): number | null {
    const from = this.fontSizeFrom()
    return from ? this.preferencesService.getFontSize(from) : null
  }

  private emitTextSize(): void {
    this.textSizeChange.emit({
      percent: Math.round(this.currentFontSize),
      min: this.MIN_FONT_SIZE,
      max: this.maxSize,
      // A size of the reader's own: without one the text is at its default.
      canReset:
        this.preferencesService.getFontSize(this.getFontSizeContext()) !== null,
    })
  }

  private adjustFontSize(delta: number): void {
    const nextSize = Math.max(
      this.MIN_FONT_SIZE,
      Math.min(this.maxSize, this.currentFontSize + delta),
    )
    // A+ at the zoom's cap must not save it over a larger size held back.
    if (this.zoom > 1 && nextSize === this.currentFontSize) return
    this.setFontSize(nextSize)
    this.currentFontSize = nextSize
    this.lastScale = this.currentFontSize / this.BASE_FONT_SIZE

    this.preferencesService.setFontSize(
      this.currentFontSize,
      this.getFontSizeContext(),
    )
    this.emitTextSize()
  }

  private setFontSize(fontSize: number) {
    this.renderer.setStyle(this.el.nativeElement, "font-size", `${fontSize}%`)
    // As a number too, for what is set in pixels and so would not follow the
    // percentage: study mode's side columns, whose text was the one part of
    // the page that ignored "Aumentar texto".
    this.el.nativeElement.style.setProperty(
      "--reader-text-scale",
      String(fontSize / 100),
    )
    this.markLargeText(fontSize)
  }

  private markLargeText(fontSize: number) {
    if (fontSize * this.zoom > JUSTIFY_MAX_FONT_SIZE) {
      this.renderer.addClass(this.el.nativeElement, "large-text")
    } else {
      this.renderer.removeClass(this.el.nativeElement, "large-text")
    }
  }

  private getFontSizeContext(): string {
    const fontSizeContext = this.fontSizeContext()
    if (fontSizeContext) {
      return fontSizeContext
    }

    console.warn(
      "UnifiedGesturesDirective is missing fontSizeContext; falling back to default.",
    )
    return "default"
  }
}

/** Sideways enough to be a swipe: it drifts at most half as far vertically. */
function isMostlyHorizontal(deltaX: number, deltaY: number): boolean {
  return deltaY <= deltaX / 2
}
