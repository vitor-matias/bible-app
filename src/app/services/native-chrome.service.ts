import { OverlayContainer } from "@angular/cdk/overlay"
import { DOCUMENT } from "@angular/common"
import { Injectable, inject, NgZone, signal } from "@angular/core"
import { Capacitor } from "@capacitor/core"
import { type Observable, of, Subject } from "rxjs"
import { filter, take } from "rxjs/operators"
import type { OnboardingResult } from "../components/onboarding/onboarding.component"
import type { NativeOnboardingStep } from "../components/onboarding/onboarding-content"
import { NATIVE_CHROME_PLUGIN } from "../tokens"
import type { PassagePickerData } from "../utils/passage-picker"
import type { Mark } from "./marks.service"
import {
  currentSectionHeading,
  presented,
  scrollProgress,
} from "./native-chrome.helpers"
import type {
  AutoScrollChrome,
  BookmarksSheetState,
  ChromeInsets,
  FootnotesSheetState,
  MediaChrome,
  NativeChromeAction,
  NativeChromeState,
  NativeFileOptions,
  NativePalette,
  NativeShareOptions,
  NativeToastOptions,
  NoteSheetState,
  NotesSheetState,
  PageChrome,
  PodcastChrome,
  ReportSheetState,
} from "./native-chrome.types"

/** Backdrop of an open dialog or bottom sheet (menus use a transparent one). */
const MODAL_BACKDROP = ".cdk-overlay-dark-backdrop.cdk-overlay-backdrop-showing"

/** What a tap in the text belongs to, rather than to the bars. */
const TAP_TARGETS =
  'a[href], button, input, select, textarea, label, [role="button"], [role="link"], [contenteditable="true"]'

/** Scroll this far in one direction to hide or bring back the reader's bars. */
export const COLLAPSE_DISTANCE = 24

/**
 * The Android app's: hidden after a line and a bit down, back after two
 * lines up, so re-reading a line doesn't bring the bar over the text.
 */
export const ANDROID_HIDE_DISTANCE = 32
export const ANDROID_REVEAL_DISTANCE = 64

/** Or a flick up at this speed (px/ms; 1 is 1000 dp/s): someone looking for the bars. */
export const FLING_REVEAL_SPEED = 1

/**
 * How long after a touch a scroll still counts as the reader's own, which
 * covers momentum scrolling. Other scrolls (opening a verse, restoring the
 * position) don't hide the bars.
 */
export const USER_SCROLL_WINDOW_MS = 2000

/** The apps whose shells draw the bars: UIKit on iOS, Material 3 on Android. */
const NATIVE_CHROME_PLATFORMS = ["ios", "android"]

/** The reading position is worked out at most this often while the text moves. */
const READING_INTERVAL_MS = 50

/** How long the reader may still be landing on a passage after "Voltar para …" shows. */
const RETURN_TOAST_SETTLE_MS = 1500

/** Scrolled this far, the text has reached the bar: the reader's top margin. */
const SCROLLED_UNDER_BAR = 8

/**
 * The native apps draw their bars natively, so they get the system's look:
 * Liquid Glass on iOS, Material 3 on Android (NativeChromePlugin.kt).
 * Pages stay in charge: they send what the bars show (`show`), render no web
 * header of their own, and handle the taps from `actions$`.
 *
 * The bars float over the web view without changing its safe area, so the
 * page pads its scrolling content by `--native-chrome-top` and
 * `--native-chrome-bottom`, set here, and the text scrolls under the glass.
 * The bars sit above the whole web view, so a panel or dialog would open under
 * them; while one is open (a dark backdrop shows) the reader's bars slide away,
 * and any bars left turn inert.
 */
@Injectable({
  providedIn: "root",
})
export class NativeChromeService {
  private readonly document = inject(DOCUMENT)
  private readonly ngZone = inject(NgZone)
  private readonly plugin = inject(NATIVE_CHROME_PLUGIN)
  private readonly overlayContainer = inject(OverlayContainer)
  private readonly actionSubject = new Subject<NativeChromeAction>()
  private initialized = false
  private pendingHide?: ReturnType<typeof setTimeout>
  private pendingRelease?: ReturnType<typeof setTimeout>
  /** What the current page asked for; null when it has no native bars. */
  private requested: PageChrome | null = null
  private modalOpen = false
  private collapsed = false
  private autoScroll: AutoScrollChrome | null = null
  private podcast: PodcastChrome | null = null
  /** ▶ was tapped on the shell's +365 controls, and the player hasn't played yet. */
  private playAsked = false
  /** Auto-scroll or +365 reads on by itself: the bars make way, its controls stay. */
  private get handsFree(): boolean {
    return !!(this.autoScroll?.playing || this.podcast?.playing)
  }
  /** What tapping the current toast does, when it is a button. */
  private toastAction?: () => void
  /** What the toast showing says when its ✕ closes it (`toast-closed`). */
  private toastClosed?: () => void
  /** Counts the toasts shown, so a stale one's hide does nothing. */
  private toastCount = 0
  /** The bars' state as last sent to the shell (push). */
  private lastSent?: string
  /** The shell says whether its bars did hide (ChromeInsets.collapsed). */
  private collapseReported = false
  /** Whether they did, as it last said. */
  private reportedCollapsed = false
  /** Text under the top bar; followed in the Android app only (see scrolled). */
  private scrolled = false
  /** The section heading under the passage (Android); see currentSectionHeading. */
  private subtitle: string | null = null
  /** The reader's scrolling element (trackScroll), and the one that last scrolled in it. */
  private tracked?: HTMLElement
  private lastScroller?: Element
  private readingFrame?: number
  /** The media session as last sent (JSON). */
  private sentMedia?: string
  /** The progress line's value as last sent. */
  private sentProgress?: number | null
  /** When the reading position was last worked out (scheduleReading). */
  private lastReading = Number.NEGATIVE_INFINITY
  /** Takes the "Voltar para …" toast down once the reader reads on (Android). */
  private returnToastHide?: () => void
  /** Where the page was scrolled to when that toast showed, and when. */
  private returnToastScrollStart?: number
  private returnToastShownAt = 0
  /** A finger has been on the page since that toast showed. */
  private returnToastTouched = false
  /** Scrolling until then is the app's own: see holdBars. */
  private barsHeldUntil = Number.NEGATIVE_INFINITY
  /** Where the top bar ends, in CSS pixels (--native-chrome-top). */
  private insetTop = 0
  private insetRight = 0
  /** The shell stands the +365 player at the side (ChromeInsets.side). */
  readonly playerAtSide = signal(false)

  /** True in the iOS and Android apps, whose shells provide the NativeChrome plugin. */
  readonly enabled =
    NATIVE_CHROME_PLATFORMS.includes(Capacitor.getPlatform()) &&
    Capacitor.isPluginAvailable("NativeChrome")

  private markBarsPlaced = () => {}
  /**
   * The first page's bars are up and the page has made room for them; at once
   * where the bars aren't native.
   */
  readonly barsPlaced = this.enabled
    ? new Promise<void>((resolve) => {
        this.markBarsPlaced = resolve
      })
    : Promise.resolve()

  /**
   * The Android app: Material's bars, which scroll away with the text, show
   * where in the chapter the reader is, and leave chapter cards in the text.
   */
  readonly android = this.enabled && Capacitor.getPlatform() === "android"

  /** The iOS app, the only one that keeps the marks in iCloud. */
  readonly ios = this.enabled && Capacitor.getPlatform() === "ios"

  /**
   * Taps on the native bars. The app is zoneless: a handler re-renders what it
   * changes by marking it (markForCheck, detectChanges, or an output).
   */
  readonly actions$ = this.actionSubject.asObservable()

  init(): void {
    if (!this.enabled || this.initialized) return
    this.initialized = true
    // Layout hook: pages drop the space they keep for their web headers.
    this.document.body.classList.add("native-chrome")
    void this.plugin.addListener("action", (action) =>
      this.ngZone.run(() => {
        if (action.id === "scroll-top") {
          this.scrollToTop()
        } else if (action.id === "show-bars") {
          this.setCollapsed(false)
        } else if (action.id === "toast-closed") {
          // Late, for a toast another has replaced: not that one's close. One
          // the shell raised again itself has no number.
          if ((action.seq ?? this.toastCount) !== this.toastCount) return
          const closed = this.toastClosed
          this.toastClosed = undefined
          this.toastAction = undefined
          this.returnToastHide = undefined
          closed?.()
        } else if (action.id === "toast-action") {
          const run = this.toastAction
          this.toastAction = undefined
          this.toastClosed = undefined
          run?.()
        } else {
          if (action.id === "notes-closed") this.notesUp = false
          if (
            action.id === "podcast-toggle" ||
            action.id === "auto-scroll-listen"
          ) {
            this.playAsked = true
          }
          this.actionSubject.next(action)
        }
      }),
    )
    void this.plugin.addListener("insets", (insets) => this.applyInsets(insets))
    void this.plugin.addListener("palette", (palette) =>
      this.applyPalette(palette),
    )

    // Whichever element a page scrolls in: scroll events don't bubble, but
    // they pass the document on their way down. Only the Android bar shows
    // it; on iOS each push rebuilds the bars, for nothing.
    if (Capacitor.getPlatform() === "android") {
      this.ngZone.runOutsideAngular(() =>
        this.document.addEventListener(
          "scroll",
          (event) => this.onScroll(event),
          { capture: true, passive: true },
        ),
      )
      this.ngZone.runOutsideAngular(() =>
        this.document.addEventListener(
          "touchstart",
          () => {
            this.returnToastTouched = true
          },
          { capture: true, passive: true },
        ),
      )
    }

    // The theme can change under the page without a page asking: the
    // system's switch, which "Automático" follows (ThemeService). The bars
    // take the page's colour again, as when a page shows them.
    new MutationObserver(() => this.push()).observe(
      this.document.documentElement,
      { attributes: true, attributeFilter: ["class"] },
    )

    const overlays = this.overlayContainer.getContainerElement()
    new MutationObserver(() => {
      const modalOpen = overlays.querySelector(MODAL_BACKDROP) !== null
      if (modalOpen === this.modalOpen) return
      this.modalOpen = modalOpen
      this.push()
    }).observe(overlays, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    })
  }

  show(page: PageChrome): void {
    if (!this.enabled) return
    clearTimeout(this.pendingHide)
    this.pendingHide = undefined
    // Another kind of page starts at its top.
    if (this.requested?.mode !== page.mode) this.scrolled = false
    // Verses chosen bring the bars back, and they stay once the choice goes:
    // they hid under the finger that had just closed it.
    if (page.mode === "reader" && page.selection) this.collapsed = false
    this.requested = page
    this.push()
    // A chapter of its own: where it is read from may not scroll to tell.
    this.scheduleReading()
  }

  /**
   * Deferred, so that a page handing over to the next one (a route change
   * recreates the reader) doesn't flash the bars out and back in.
   */
  hide(): void {
    if (!this.enabled) return
    clearTimeout(this.pendingHide)
    this.pendingHide = setTimeout(() => {
      this.pendingHide = undefined
      this.requested = null
      this.push()
    })
  }

  /** Shows auto-scroll's controls above the reader's toolbar; null hides them. */
  setAutoScroll(state: AutoScrollChrome | null): void {
    if (!this.enabled) return
    this.followHandsFree(this.autoScroll, state)
    this.autoScroll = state
    this.push()
  }

  /** Shows the +365 player over the text, in auto-scroll's place; null hides it. */
  setPodcast(state: PodcastChrome | null): void {
    if (!this.enabled) return
    clearTimeout(this.pendingRelease)
    this.pendingRelease = undefined
    // Only a play asked for on the shell's own controls hides the bars: a
    // reading opened from the plan's page arrives with them, whether its
    // audio is already playing or starts a moment after the reader shows.
    const starts = !!state?.playing && !this.podcast?.playing
    if (!starts || this.playAsked) this.followHandsFree(this.podcast, state)
    if (starts || !state || this.podcast?.playing) this.playAsked = false
    this.podcast = state
    this.push()
  }

  /**
   * The player gone with its page: let go once the next page has had its
   * say, as hide() does. The reader and the +365 page each have their own,
   * and a podcast null between them faded the apps' sheet out and back in.
   */
  releasePodcast(): void {
    if (!this.enabled) return
    clearTimeout(this.pendingRelease)
    this.pendingRelease = setTimeout(() => this.setPodcast(null))
  }

  private followHandsFree(
    before: { playing: boolean } | null,
    after: { playing: boolean } | null,
  ): void {
    if (!after) {
      // Leaving the control leaves the bars up: its own scrolling doesn't
      // count as reading on.
      if (before) this.collapsed = false
    } else if (after.playing !== (before?.playing ?? false)) {
      // Reading hands-free, the bars make way and the control takes the
      // toolbar's place; pausing brings them back. Only in the reader: played
      // on the +365 page, a reading opened next arrives with its bars.
      this.collapsed = after.playing && this.requested?.mode === "reader"
    }
  }

  showPicker(data: PassagePickerData): void {
    if (!this.enabled) return
    this.plugin.showPicker(data).catch(() => {})
  }

  /** The apps' own speed sheet, for a player the page draws (the +365 page's). */
  showSpeed(rate: number): void {
    if (!this.enabled) return
    this.plugin.showSpeed({ rate }).catch(() => {})
  }

  /** The bar's tip that the passage opens the books; the app draws it once. */
  showPassageHint(): void {
    if (!this.enabled) return
    this.plugin.showPassageHint().catch(() => {})
  }

  /** Whether the sheet came up; it doesn't over another one. */
  showBookmarks(state: BookmarksSheetState): Promise<boolean> {
    if (!this.enabled) return Promise.resolve(false)
    return presented(this.plugin.showBookmarks(state))
  }

  updateBookmarks(state: BookmarksSheetState): void {
    if (!this.enabled) return
    this.plugin.updateBookmarks(state).catch(() => {})
  }

  /** Whether the sheet came up; it doesn't over another one. */
  showNotes(state: NotesSheetState): Promise<boolean> {
    if (!this.enabled) return Promise.resolve(false)
    return presented(this.plugin.showNotes(state)).then((up) => {
      if (up) this.notesUp = true
      return up
    })
  }

  private notesUp = false

  /** Emits once «As minhas notas» isn't up: a toast raised now would show in it. */
  afterNotes(): Observable<unknown> {
    if (!this.notesUp) return of(null)
    return this.actionSubject.pipe(
      filter((action) => action.id === "notes-closed"),
      take(1),
    )
  }

  updateNotes(state: NotesSheetState): void {
    if (!this.enabled) return
    this.plugin.updateNotes(state).catch(() => {})
  }

  /**
   * A glass toast above the bottom bar; see ToastService. Returns what takes
   * it down early, which leaves a toast that has replaced it alone.
   */
  toast(message: string, options: NativeToastOptions = {}): () => void {
    if (!this.enabled) return () => {}
    const { onTap, symbol, undone, returnToPage, onReadOn, onClose } = options
    // It replaces the toast before, and that one's action with it.
    this.toastAction = onTap
    this.toastClosed = onClose
    const shown = ++this.toastCount
    this.returnToastHide = undefined
    this.returnToastScrollStart = undefined
    this.plugin
      .showToast(
        onTap
          ? {
              message,
              button: true,
              seq: shown,
              ...(symbol && { symbol }),
              ...(undone && { undone }),
            }
          : { message },
      )
      .catch(() => {})
    const hide = () => {
      if (shown !== this.toastCount) return
      this.toastAction = undefined
      this.toastClosed = undefined
      this.returnToastHide = undefined
      this.plugin.hideToast().catch(() => {})
    }
    if (onTap && returnToPage) {
      // Gone as the reader reads on: said, unlike a hide asked for.
      this.returnToastHide = () => {
        hide()
        onReadOn?.()
      }
      this.returnToastShownAt = performance.now()
      this.returnToastTouched = false
    }
    return hide
  }

  /** Whether the sheet came up; it doesn't over another one. */
  showReport(state: ReportSheetState): Promise<boolean> {
    if (!this.enabled) return Promise.resolve(false)
    return presented(this.plugin.showReport(state))
  }

  /** Whether the note sheet came up; it doesn't over another one. */
  showNote(state: NoteSheetState): Promise<boolean> {
    if (!this.enabled) return Promise.resolve(false)
    return presented(this.plugin.showNote(state))
  }

  /** How many verses the words selected touch, for the system's menu. */
  setTextSelection(verses: number): void {
    if (!this.enabled) return
    this.plugin.setTextSelection({ verses }).catch(() => {})
  }

  finishReport(result: { sent: boolean; message?: string }): void {
    if (!this.enabled) return
    this.plugin.finishReport(result).catch(() => {})
  }

  /** Whether the sheet came up; it doesn't over another one. */
  showFootnotes(state: FootnotesSheetState): Promise<boolean> {
    if (!this.enabled) return Promise.resolve(false)
    return presented(this.plugin.showFootnotes(state))
  }

  /**
   * The system share sheet, which previews the link with the app's icon: left
   * to itself, iOS fetches the website's, which has the WEB sash. Whether
   * something was shared.
   */
  /** iOS: the marks for iCloud (NotesSyncService); a no-op elsewhere. */
  syncMarks(marks: Mark[], first = false): Promise<void> {
    if (!this.ios) return Promise.resolve()
    return this.plugin.syncMarks({ marks, ...(first ? { first } : {}) })
  }

  /** The share sheet with a file; whether it went somewhere. */
  shareFile(options: NativeFileOptions): Promise<boolean> {
    if (!this.enabled) return Promise.resolve(false)
    return this.plugin.shareFile(options).then(
      (result) => result?.completed === true,
      () => false,
    )
  }

  share(options: NativeShareOptions): Promise<boolean> {
    if (!this.enabled) return Promise.resolve(false)
    return this.plugin.share(options).then(
      (result) => result?.completed === true,
      () => false,
    )
  }

  /**
   * Copies through the shell: the page may write the clipboard only from a
   * tap of its own, and a tap on a native bar isn't one (Android's WebView
   * refused it). "confirmed" when the system shows the copy itself.
   */
  copy(text: string): Promise<"copied" | "confirmed" | "failed"> {
    if (!this.enabled) return Promise.resolve("failed")
    return this.plugin.copy({ text }).then(
      (result) => (result?.confirmed ? "confirmed" : "copied"),
      () => "failed" as const,
    )
  }

  /**
   * The onboarding as a native sheet; resolves when it is dismissed, or with
   * null when it never came up (e.g. over a sheet still on its way), which
   * isn't the onboarding seen.
   */
  showOnboarding(
    steps: NativeOnboardingStep[],
  ): Promise<OnboardingResult | null> {
    return this.plugin.showOnboarding({ steps }).then(
      (result) =>
        result?.presented === true
          ? {
              completed: result.completed ?? false,
              lastStep: result.lastStep ?? "",
            }
          : null,
      () => null,
    )
  }

  /**
   * The scrolling of the next `ms` is the app's, in answer to a tap: it leaves
   * the bars as they are, though a finger has just been on the page.
   */
  holdBars(ms: number): void {
    this.barsHeldUntil = performance.now() + ms
  }

  /**
   * `scrollEvents` is what reports its scrolling, for a page that scrolls the
   * document, whose scroll events go to `document` rather than its element.
   *
   * Hides the reader's bars while `element` scrolls down and brings them back
   * when it scrolls up or reaches either end. A tap on the text shows them, or
   * hides them again, as in Photos and Books; a tap on a link, a notes marker or
   * another control stays that control's. On Android the bars follow the
   * scrolling, as Material's do, with more scrolling up than down to bring
   * them back, or a flick; a tap only shows hidden ones, except in pages,
   * which don't scroll and keep the toggle. Returns the cleanup.
   */
  trackScroll(
    element: HTMLElement,
    scrollEvents: EventTarget = element,
  ): () => void {
    if (!this.enabled) return () => {}
    this.tracked = element
    this.lastScroller = undefined
    this.scheduleReading()
    let lastTop = element.scrollTop
    let lastTime = performance.now()
    let anchor = lastTop
    let direction = 0
    let lastTouch = Number.NEGATIVE_INFINITY
    const hideAfter = this.android ? ANDROID_HIDE_DISTANCE : COLLAPSE_DISTANCE
    const showAfter = this.android ? ANDROID_REVEAL_DISTANCE : COLLAPSE_DISTANCE
    const onTouch = () => {
      lastTouch = performance.now()
    }
    const onScroll = () => {
      const top = element.scrollTop
      const now = performance.now()
      const step = Math.sign(top - lastTop)
      // How fast it is going up, px/ms.
      const upSpeed = (lastTop - top) / Math.max(now - lastTime, 1)
      if (step !== 0 && step !== direction) {
        // Turned around: measure from here.
        direction = step
        anchor = lastTop
      }
      lastTop = top
      lastTime = now
      const atEnd =
        top <= 0 || top + element.clientHeight >= element.scrollHeight - 1
      const held = now < this.barsHeldUntil
      if (held || now - lastTouch > USER_SCROLL_WINDOW_MS) {
        // Not the reader's scroll: start measuring afresh from here. In the
        // Android app, a scroll up that is no finger's (a keyboard, Voice
        // Access, a switch) brings the bars back, as scrolling up does. Not
        // the app's own.
        anchor = top
        if (atEnd || (this.android && !held && step < 0)) {
          this.setCollapsed(false)
        }
        return
      }
      if (
        atEnd ||
        anchor - top >= showAfter ||
        (this.android && upSpeed >= FLING_REVEAL_SPEED)
      ) {
        this.setCollapsed(false)
      } else if (top - anchor >= hideAfter) {
        this.setCollapsed(true)
      }
    }
    // A tap that only dismisses a text selection isn't meant for the bars.
    let selecting = false
    const onPointerDown = () => {
      selecting = !(this.document.getSelection?.()?.isCollapsed ?? true)
    }
    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null
      if (event.defaultPrevented || selecting || target?.closest(TAP_TARGETS)) {
        return
      }
      if (this.android) {
        // Material's bars follow the scrolling; a tap only brings hidden
        // ones back, for whoever doesn't think to scroll up. Not while
        // auto-scroll reads on. Pages don't scroll, so their bars stay: the
        // text doesn't move into the room a hidden one leaves (owner).
        if (this.collapsed && !this.handsFree) {
          this.setCollapsed(false)
        }
        return
      }
      this.setCollapsed(!this.collapsed)
    }
    const events = ["touchstart", "touchmove", "touchend", "wheel"]
    // Scrolling needs no change detection.
    this.ngZone.runOutsideAngular(() => {
      scrollEvents.addEventListener("scroll", onScroll, { passive: true })
      for (const event of events) {
        element.addEventListener(event, onTouch, { passive: true })
      }
      element.addEventListener("pointerdown", onPointerDown, { passive: true })
      element.addEventListener("click", onClick)
    })
    return () => {
      scrollEvents.removeEventListener("scroll", onScroll)
      for (const event of events) element.removeEventListener(event, onTouch)
      element.removeEventListener("pointerdown", onPointerDown)
      element.removeEventListener("click", onClick)
      if (this.tracked === element) {
        this.tracked = undefined
        this.lastScroller = undefined
        this.subtitle = null
        this.sendProgress(null)
      }
      this.setCollapsed(false)
    }
  }

  /**
   * A tap on the status bar. iOS scrolls the web view to the top, but pages
   * scroll in elements of their own: this scrolls the one under the middle of
   * the screen (the reader's text, the search results) and brings the bars
   * back, as iOS does.
   */
  private scrollToTop(): void {
    const view = this.document.defaultView
    if (!view) return
    this.setCollapsed(false)
    let element = this.document.elementFromPoint(
      view.innerWidth / 2,
      view.innerHeight / 2,
    )
    // The document itself is the web view's to scroll.
    while (element && element !== this.document.scrollingElement) {
      if (element.scrollTop > 0) {
        // Auto-scroll moves the text every frame, which would stop a glide.
        const jump =
          this.handsFree ||
          view.matchMedia("(prefers-reduced-motion: reduce)").matches
        element.scrollTo({ top: 0, behavior: jump ? "auto" : "smooth" })
        return
      }
      element = element.parentElement
    }
  }

  private onScroll(event: Event): void {
    // The document's own scrolling has no element: its scrolling element's.
    const target =
      event.target instanceof Element
        ? event.target
        : this.document.scrollingElement
    let top: number
    if (this.tracked) {
      // The reader: its own text, read from its scroller, whichever part of
      // it moved (pages scroll across in an element inside). Not a list
      // beside it, such as the book drawer's.
      if (
        !target ||
        !(target === this.tracked || this.tracked.contains(target))
      ) {
        return
      }
      this.lastScroller = target
      this.scheduleReading()
      top = this.tracked.scrollTop
    } else {
      // Other pages scroll in an element of their own, but a menu's or a
      // dialog's list isn't the page.
      if (
        target &&
        this.overlayContainer.getContainerElement().contains(target)
      ) {
        return
      }
      top = target?.scrollTop ?? 0
    }
    this.dismissReturnToastAfterScroll(top)
    // The text reaches the bar only past the reader's own top margin.
    const scrolled = top > SCROLLED_UNDER_BAR
    if (scrolled === this.scrolled) return
    this.scrolled = scrolled
    this.push()
  }

  /**
   * "Voltar para …" stays until it is used, closed, or the reader has read
   * on a screen's height from where it showed (Android): never on a timer,
   * which hurries slow readers.
   */
  private dismissReturnToastAfterScroll(top: number): void {
    if (!this.android || this.returnToastHide === undefined) return
    // The reader lands on the verse as the toast shows, later on a slow
    // connection: that scroll is the app's, so the reading is measured from
    // where it settles, once a finger is on the page.
    if (
      !this.returnToastTouched ||
      performance.now() - this.returnToastShownAt < RETURN_TOAST_SETTLE_MS
    ) {
      this.returnToastScrollStart = top
      return
    }
    this.returnToastScrollStart ??= top
    const view = this.document.defaultView
    if (!view) return
    if (Math.abs(top - this.returnToastScrollStart) < view.innerHeight) return
    const hide = this.returnToastHide
    this.returnToastHide = undefined
    hide()
  }

  /**
   * Where the reader is (Android): the progress line and the section's
   * heading, once a frame at most while the text moves.
   */
  private scheduleReading(): void {
    if (!this.android || this.readingFrame !== undefined) return
    const view = this.document.defaultView
    if (!view) return
    // At most 20 times a second: each update reads the layout and crosses
    // the bridge. The last scroll still gets its update, a little later.
    const wait = Math.max(
      0,
      READING_INTERVAL_MS - (performance.now() - this.lastReading),
    )
    this.ngZone.runOutsideAngular(() => {
      this.readingFrame = view.setTimeout(() => {
        view.requestAnimationFrame(() => {
          this.readingFrame = undefined
          this.lastReading = performance.now()
          this.updateReading()
        })
      }, wait)
    })
  }

  private updateReading(): void {
    const element = this.tracked
    if (!element || this.requested?.mode !== "reader") return
    const scroller = this.lastScroller?.isConnected
      ? this.lastScroller
      : element
    this.sendProgress(scrollProgress(scroller) ?? scrollProgress(element))
    const subtitle = currentSectionHeading(element, this.insetTop)
    if (subtitle === this.subtitle) return
    this.subtitle = subtitle
    this.push()
  }

  private sendProgress(value: number | null): void {
    if (!this.android || value === this.sentProgress) return
    this.sentProgress = value
    this.plugin.setProgress({ value }).catch(() => {})
  }

  /**
   * The system's media session (lock screen, Control Center, the shade)
   * shows `media`; null ends it. Both apps play natively (NativeAudio), so
   * neither web view has the session to show.
   */
  setMedia(media: MediaChrome | null): void {
    if (!this.enabled) return
    const sent = JSON.stringify(media)
    if (sent === this.sentMedia) return
    this.sentMedia = sent
    this.plugin.setMedia({ media }).catch(() => {
      // Not applied: the next one must not be skipped as a repeat.
      if (this.sentMedia === sent) this.sentMedia = undefined
    })
  }

  /** The page's background colour as declared (`#ffffff`, `#121212`). */
  private pageColor(): string | null {
    const view = this.document.defaultView
    const root = this.document.documentElement
    if (typeof view?.getComputedStyle !== "function" || !root) return null
    return (
      view
        .getComputedStyle(root)
        .getPropertyValue("--background-color")
        .trim() || null
    )
  }

  /**
   * Whether the reader's bars are away, so that a tap on the text is for
   * them (bringing them back) rather than for the verse under it.
   */
  get barsHidden(): boolean {
    // Android's bars stay away while auto-scroll or +365 reads on: a tap
    // doesn't bring them back (trackScroll), so it chooses the verse instead.
    if (this.android && this.handsFree) return false
    // The shell's word, once it has given it: under VoiceOver, and in the
    // Duo's vertical bar, the bars stay though the page asked them to hide.
    const hidden = this.collapseReported
      ? this.reportedCollapsed
      : this.collapsed
    return this.enabled && hidden && !this.holdingBars()
  }

  /** A filter's field or a verse selection is in the bars: they stay. */
  private holdingBars(): boolean {
    const page = this.requested
    return (
      page?.mode === "reader" && (page.filterOpen === true || !!page.selection)
    )
  }

  private setCollapsed(collapsed: boolean): void {
    if (collapsed && this.holdingBars()) return
    if (collapsed === this.collapsed) return
    this.collapsed = collapsed
    this.push()
  }

  private push(): void {
    const reader = this.requested?.mode === "reader"
    // The reader's player, or a page's that hosts one (the +365 plan's). Verses
    // chosen put their bar in its place; the audio plays on.
    const player =
      this.requested?.mode === "reader"
        ? !this.requested.selection
        : this.requested?.mode === "page" && !!this.requested.player
    // The bars stay while a filter is open, its field among them, or verses
    // are chosen, their buttons among them.
    const filtering = this.holdingBars()
    const state: NativeChromeState = this.requested
      ? {
          ...this.requested,
          inert: this.modalOpen,
          // While auto-scroll plays, its controls stay within reach as the
          // bars hide; paused, its play button hides with them.
          collapsed: reader && !filtering && (this.modalOpen || this.collapsed),
          scrolled: this.scrolled,
          autoScroll: reader ? this.autoScroll : null,
          podcast: player ? this.podcast : null,
          subtitle: reader ? this.subtitle : null,
          pageColor: this.pageColor(),
        }
      : { mode: "none" }
    // Lets the page draw its edge effects to match. Once the shell says
    // whether the bars did hide (applyInsets), it decides: under VoiceOver
    // they stay, and the text mustn't show where the fades were.
    if (!this.collapseReported) {
      this.document.body.classList.toggle(
        "native-chrome-collapsed",
        state.mode === "reader" && state.collapsed,
      )
    }
    // The +365 card over the reader's bottom: the page keeps what it put in
    // the arrows' row (Android's copyright) above it (styles.css).
    this.document.body.classList.toggle(
      "native-podcast",
      state.mode === "reader" && !!state.podcast,
    )
    // Pages ask for the same bars several times as they start; each push has
    // the shell rebuild them.
    const sent = JSON.stringify(state)
    if (sent === this.lastSent) return
    this.lastSent = sent
    this.plugin.setState(state).then(
      (insets) => {
        this.applyInsets(insets)
        if (state.mode !== "none") this.markBarsPlaced()
      },
      () => {
        // Not applied: the next push must not be skipped as a repeat.
        if (this.lastSent === sent) this.lastSent = undefined
      },
    )
  }

  /**
   * The Android bars take the wallpaper's colours (or the brown): the web
   * surfaces that sit among them follow (styles.css). On the body, over the
   * stylesheet's own fallback there.
   */
  private applyPalette(palette: NativePalette): void {
    for (const [role, color] of Object.entries(palette)) {
      if (!color) continue
      // surfaceContainerHigh becomes --android-surface-container-high.
      const name = role.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
      this.document.body.style.setProperty(`--android-${name}`, color)
    }
  }

  /** The first verse in view of the scrolling text, and where it sits; none in the paged view, which keeps its own place. */
  private topVerse():
    | { scroller: HTMLElement; verse: Element; top: number }
    | undefined {
    const scroller = this.document.querySelector<HTMLElement>(
      "bible-reader .mat-drawer-content",
    )
    if (!scroller || scroller.querySelector(".paged-view-container")) {
      return undefined
    }
    const edge = scroller.getBoundingClientRect().top + this.insetTop
    for (const verse of Array.from(scroller.querySelectorAll("verse"))) {
      const { top, bottom } = verse.getBoundingClientRect()
      if (bottom > edge) return { scroller, verse, top }
    }
    return undefined
  }

  private applyInsets({
    top,
    bottom,
    right,
    shift,
    collapsed,
    side,
  }: ChromeInsets): void {
    this.playerAtSide.set(!!side)
    this.insetTop = top
    // The player's side panel opening or closing reflows the text: the verse at the top stays there.
    const reflows = (right ?? 0) !== this.insetRight
    const place = reflows ? this.topVerse() : undefined
    this.insetRight = right ?? 0
    const style = this.document.documentElement.style
    style.setProperty("--native-chrome-top", `${top}px`)
    style.setProperty("--native-chrome-bottom", `${bottom}px`)
    style.setProperty("--native-chrome-right", `${right ?? 0}px`)
    this.document.body.classList.toggle("native-chrome-side", (right ?? 0) > 0)
    // The text tilts left, unchanged (styles.css): no reflow, so the verse at the top needs no keeping.
    style.setProperty("--player-shift", `${shift ?? 0}px`)
    this.document.body.classList.toggle("player-shift", (shift ?? 0) > 0)
    // The text left to reflow beside the player (80 dp: more than a system inset): its paged boxes widen (styles.css).
    this.document.body.classList.toggle(
      "player-reflow",
      (right ?? 0) >= 80 && !(shift ?? 0),
    )
    if (place) {
      const scroller = place.scroller
      scroller.scrollTop += place.verse.getBoundingClientRect().top - place.top
    }
    if (collapsed !== undefined) {
      this.collapseReported = true
      this.reportedCollapsed = collapsed
      this.document.body.classList.toggle("native-chrome-collapsed", collapsed)
    }
  }
}
