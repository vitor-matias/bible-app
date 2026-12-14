import { DOCUMENT } from "@angular/common"
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  effect,
  HostListener,
  Injector,
  inject,
} from "@angular/core"
import { MatButtonModule } from "@angular/material/button"
import { MatIconModule } from "@angular/material/icon"
import { MatMenuModule } from "@angular/material/menu"
import { MARK_COLORS } from "../../services/marks.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import { ToastService } from "../../services/toast.service"
import { VerseSelectionService } from "../../services/verse-selection.service"

/**
 * The website's bar for the verses chosen in the text: how many,
 * Sublinhar (a menu of colours), Copiar, Partilhar and ✕. The apps show the
 * same in their native bars (ReaderChrome.selection). From the keyboard: Tab
 * from a chosen verse's number comes here, Shift+Tab goes back, Escape lets
 * the choice go, and Cmd/Ctrl+C with no text selected copies the verses.
 */
@Component({
  selector: "verse-selection-bar",
  imports: [MatButtonModule, MatIconModule, MatMenuModule],
  templateUrl: "./verse-selection-bar.component.html",
  styleUrls: ["./verse-selection-bar.component.css"],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VerseSelectionBarComponent {
  readonly selection = inject(VerseSelectionService)
  readonly native = inject(NativeChromeService).enabled
  readonly colors = MARK_COLORS
  private readonly toast = inject(ToastService)
  private readonly document = inject(DOCUMENT)
  private readonly injector = inject(Injector)
  readonly canShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function"
  /** The last verse chosen, whose number takes the focus the bar leaves. */
  private lastChosen?: Verse

  constructor() {
    effect(() => {
      const verses = this.selection.verses()
      if (verses.length) {
        this.lastChosen = verses.at(-1)
        return
      }
      const was = this.lastChosen
      this.lastChosen = undefined
      if (!was) return
      // The bar took its focus with it (a colour, ✕, Escape): back to the
      // verse, not the top of the page. Once the bar has left the page.
      afterNextRender(
        () => {
          const active = this.document.activeElement
          if (active && active !== this.document.body) return
          this.numberOf(was)?.focus({ preventScroll: true })
        },
        { injector: this.injector },
      )
    })
  }

  @HostListener("document:keydown.escape", ["$event"])
  onEscape(event: Event): void {
    if (this.native || !this.selection.count() || event.defaultPrevented) {
      return
    }
    // A menu or dialog over the page closes first.
    if (this.document.querySelector(".cdk-overlay-backdrop-showing")) return
    this.selection.cancel()
  }

  @HostListener("document:copy", ["$event"])
  onCopy(event: ClipboardEvent): void {
    if (this.native || !this.selection.count() || !event.clipboardData) return
    // Text selected is copied as it is (CopyReferenceDirective).
    if (!(this.document.getSelection()?.isCollapsed ?? true)) return
    event.clipboardData.setData("text/plain", this.selection.text())
    event.preventDefault()
    this.toast.show("Copiado")
  }

  /** Shift+Tab from the bar's first button: back to the verse chosen. */
  backToVerse(event: Event): void {
    const verse = this.selection.verses().at(-1)
    const number = verse && this.numberOf(verse)
    if (!number) return
    event.preventDefault()
    number.focus()
  }

  private numberOf(verse: Verse): HTMLElement | null {
    return this.document.querySelector<HTMLElement>(
      `verse[id="${verse.number}"] .verseNumber`,
    )
  }
}
