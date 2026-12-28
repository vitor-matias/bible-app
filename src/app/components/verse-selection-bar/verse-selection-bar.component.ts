import { DOCUMENT } from "@angular/common"
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  HostListener,
  Injector,
  inject,
  viewChild,
} from "@angular/core"
import { takeUntilDestroyed } from "@angular/core/rxjs-interop"
import { MatButtonModule } from "@angular/material/button"
import { MatIconModule } from "@angular/material/icon"
import { fromEvent, merge } from "rxjs"
import { AnalyticsService } from "../../services/analytics.service"
import { MARK_COLORS } from "../../services/marks.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import { NotesService } from "../../services/notes.service"
import { ToastService } from "../../services/toast.service"
import { VerseSelectionService } from "../../services/verse-selection.service"

/**
 * The website's bar for the verses chosen in the text: how many,
 * the colours (Sem cor first), Nota, Copiar, Partilhar and ✕. The apps
 * show the same in their native bars (ReaderChrome.selection). From the
 * keyboard: the Tab right after a verse is chosen comes here, Shift+Tab goes
 * back to it, Escape lets the choice go, and Cmd/Ctrl+C with no text selected
 * copies the verses.
 */
@Component({
  selector: "verse-selection-bar",
  imports: [MatButtonModule, MatIconModule],
  templateUrl: "./verse-selection-bar.component.html",
  styleUrls: ["./verse-selection-bar.component.css"],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VerseSelectionBarComponent {
  readonly selection = inject(VerseSelectionService)
  readonly notes = inject(NotesService)
  private readonly analytics = inject(AnalyticsService)
  readonly native = inject(NativeChromeService).enabled
  readonly colors = MARK_COLORS
  private readonly toast = inject(ToastService)
  private readonly document = inject(DOCUMENT)
  private readonly injector = inject(Injector)
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef)
  private readonly bar = viewChild<ElementRef<HTMLElement>>("bar")
  readonly canShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function"
  /** The last verse chosen, whose number takes the focus the bar leaves. */
  private lastChosen?: Verse
  /** The verse number that sent the focus here, which takes it back. */
  private origin?: HTMLElement

  constructor() {
    // Capture: the text scrolls in a box of its own, and scrolls don't bubble.
    fromEvent(this.document, "scroll", { capture: true, passive: true })
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        // Not while a resize is being put right: its own scrolls come first.
        if (this.resized === undefined) this.noteView()
      })
    // The reader moving on as a resize is put right wins over it.
    merge(
      ...["wheel", "pointerdown", "keydown"].map((type) =>
        fromEvent(this.document, type, { capture: true, passive: true }),
      ),
    )
      .pipe(takeUntilDestroyed())
      .subscribe((event) => {
        // Ctrl with the wheel zooms: that is the resize itself.
        if (event.type === "wheel" && (event as WheelEvent).ctrlKey) return
        if (this.resized === undefined) return
        clearTimeout(this.resized)
        this.resized = undefined
        this.noteView()
      })
    // The offsets that clear the bar (src/styles.css) read its height from
    // --selection-bar-height, whose CSS values are for the bar across the
    // page: in study mode's narrow column it wraps to more rows. Those values
    // stay as the first guess, and for the prerender.
    effect((onCleanup) => {
      const bar = this.bar()?.nativeElement
      if (!bar || typeof ResizeObserver === "undefined") return
      const root = this.document.documentElement
      const observer = new ResizeObserver(() => {
        const style = getComputedStyle(bar)
        // The inset beneath the bar is padding too, and the offsets add it.
        const inset =
          Number.parseFloat(style.paddingBottom) -
          Number.parseFloat(style.paddingTop)
        root.style.setProperty(
          "--selection-bar-height",
          `${bar.offsetHeight - inset}px`,
        )
      })
      observer.observe(bar)
      onCleanup(() => {
        observer.disconnect()
        root.style.removeProperty("--selection-bar-height")
      })
    })
    effect(() => {
      const verses = this.selection.verses()
      if (verses.length) {
        this.lastChosen = verses.at(-1)
        const tapped = this.selection.tapped()
        afterNextRender(
          () => {
            if (tapped && verses.includes(tapped)) this.uncover(tapped)
            // Chosen with no tap (a study note), nothing else would look.
            this.noteView()
          },
          { injector: this.injector },
        )
        return
      }
      const was = this.lastChosen
      const origin = this.origin
      this.lastChosen = this.origin = undefined
      // Only focus the bar takes with it (✕, Escape): a new chapter letting
      // the pick go leaves the focus where it was.
      if (
        !was ||
        !this.host.nativeElement.contains(this.document.activeElement)
      ) {
        return
      }
      // Back to the verse, not the top of the page, once the bar has left it.
      afterNextRender(
        () => {
          const active = this.document.activeElement
          if (active && active !== this.document.body) return
          // The next chapter has a verse of the same number.
          if (!this.selection.inPassage(was)) return
          const number = origin?.isConnected ? origin : this.numberOf(was)
          number?.focus({ preventScroll: true })
        },
        { injector: this.injector },
      )
    })
  }

  /** Where the focus came from, when a verse's number sent it. */
  onFocusIn(event: FocusEvent): void {
    const from = event.relatedTarget
    if (from instanceof HTMLElement && from.matches(".verseNumber")) {
      this.origin = from
    }
  }

  @HostListener("document:keydown.escape", ["$event"])
  onEscape(event: Event): void {
    if (this.native || !this.selection.count() || event.defaultPrevented) {
      return
    }
    // Escape in a field (the note, the search box) is the field's own.
    const target = event.target
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable || target.closest("input, textarea"))
    ) {
      return
    }
    // A menu or dialog over the page closes first.
    if (this.document.querySelector(".cdk-overlay-backdrop-showing")) return
    this.selection.cancel()
  }

  private resized?: ReturnType<typeof setTimeout>
  /** Whether the verse chosen was on screen: one scrolled away from stays so. */
  private inView = false

  private noteView(): void {
    const [verse] = this.selection.verses()
    const element =
      verse &&
      this.document.querySelector<HTMLElement>(`verse[id="${verse.number}"]`)
    const rect = element?.getBoundingClientRect()
    const scroller = element?.closest<HTMLElement>(
      ".mat-drawer-content, .study-pane",
    )
    this.inView =
      !!rect &&
      rect.bottom >
        Math.max(
          scroller?.getBoundingClientRect().top ?? 0,
          this.native ? this.inset("top") : 0,
        ) &&
      rect.top < (this.document.defaultView?.innerHeight ?? 0)
  }

  /** A rotation or a fold lays the text out anew: the verse chosen stays on screen. */
  @HostListener("window:resize")
  onResize(): void {
    clearTimeout(this.resized)
    // After the reader has put its own place back.
    this.resized = setTimeout(() => {
      this.resized = undefined
      const [verse] = this.selection.verses()
      if (verse && this.inView) this.reveal(verse)
    }, 300)
  }

  private reveal(verse: Verse): void {
    const element = this.document.querySelector<HTMLElement>(
      `verse[id="${verse.number}"]`,
    )
    const scroller = element?.closest<HTMLElement>(
      ".mat-drawer-content, .study-pane",
    )
    if (!element || !scroller) return
    const { top, bottom } = element.getBoundingClientRect()
    const ceiling = Math.max(
      scroller.getBoundingClientRect().top,
      this.native ? this.inset("top") : 0,
    )
    const floor = this.document.defaultView?.innerHeight ?? 0
    if (bottom <= ceiling || top >= floor) {
      scroller.scrollBy({ top: top - ceiling - 8 })
    }
    this.uncover(verse)
  }

  @HostListener("document:copy", ["$event"])
  onCopy(event: ClipboardEvent): void {
    if (this.native || !this.selection.count() || !event.clipboardData) return
    // Text selected in a field (a note being written), which Firefox
    // doesn't report as selected, is copied as it is.
    const target = event.target
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable || target.closest("input, textarea"))
    ) {
      return
    }
    // Text selected is copied as it is (CopyReferenceDirective).
    if (!(this.document.getSelection()?.isCollapsed ?? true)) return
    event.clipboardData.setData("text/plain", this.selection.text())
    event.preventDefault()
    this.toast.show("Copiado")
    void this.analytics.track("verse_copy")
  }

  /** Shift+Tab from the bar's first button: back to the verse that sent it. */
  backToVerse(event: Event): void {
    const verse = this.selection.verses().at(-1)
    const number = this.origin?.isConnected
      ? this.origin
      : verse && this.numberOf(verse)
    if (!number) return
    event.preventDefault()
    number.focus()
  }

  /**
   * The bar comes up over the verse just tapped near the foot of the screen:
   * the text goes up past it, as far as the verse's start allows.
   */
  private uncover(verse: Verse): void {
    const bar = this.native
      ? this.nativeBar()
      : this.bar()?.nativeElement.getBoundingClientRect()
    const element = this.document.querySelector<HTMLElement>(
      `verse[id="${verse.number}"]`,
    )
    const scroller = element?.closest<HTMLElement>(
      ".mat-drawer-content, .study-pane",
    )
    if (!bar || !element || !scroller) return
    const { top, bottom } = element.getBoundingClientRect()
    // Below the screen: chosen from elsewhere, not covered.
    if (top >= bar.bottom) return
    // The apps' top bar lies over the scroller.
    const ceiling = Math.max(
      scroller.getBoundingClientRect().top,
      this.native ? this.inset("top") : 0,
    )
    const room = top - ceiling - 8
    const covered = Math.min(bottom - bar.top + 8, room)
    if (covered > 0) scroller.scrollBy({ top: covered })
  }

  /** The apps' bar is the shell's: it covers the bottom inset. */
  private nativeBar(): { top: number; bottom: number } | undefined {
    const view = this.document.defaultView
    if (!view) return
    const bottom = view.innerHeight
    return { top: bottom - this.inset("bottom"), bottom }
  }

  /** What the shell's bars cover (NativeChromeService.applyInsets). */
  private inset(side: "top" | "bottom"): number {
    const value = this.document.documentElement.style.getPropertyValue(
      `--native-chrome-${side}`,
    )
    return Number.parseFloat(value) || 0
  }

  private numberOf(verse: Verse): HTMLElement | null {
    return this.document.querySelector<HTMLElement>(
      `verse[id="${verse.number}"] .verseNumber`,
    )
  }
}
