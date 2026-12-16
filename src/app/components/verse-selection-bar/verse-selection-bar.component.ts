import { DOCUMENT } from "@angular/common"
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  effect,
  HostListener,
  Injector,
  inject,
  viewChild,
} from "@angular/core"
import { MatButtonModule } from "@angular/material/button"
import { MatIconModule } from "@angular/material/icon"
import { MatMenuModule, MatMenuTrigger } from "@angular/material/menu"
import { BackButtonService } from "../../services/back-button.service"
import { MARK_COLORS } from "../../services/marks.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import { NotesService } from "../../services/notes.service"
import { ToastService } from "../../services/toast.service"
import { VerseSelectionService } from "../../services/verse-selection.service"

/**
 * The website's bar for the verses chosen in the text: how many,
 * Sublinhar (a menu of colours), Nota, Copiar, Partilhar and ✕. The apps
 * show the same in their native bars (ReaderChrome.selection). From the
 * keyboard: the Tab right after a verse is chosen comes here, Shift+Tab goes
 * back to it, Escape lets the choice go, and Cmd/Ctrl+C with no text selected
 * copies the verses.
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
  readonly notes = inject(NotesService)
  readonly native = inject(NativeChromeService).enabled
  readonly colors = MARK_COLORS
  protected readonly backButton = inject(BackButtonService)
  private readonly menu = viewChild(MatMenuTrigger)
  private readonly toast = inject(ToastService)
  private readonly document = inject(DOCUMENT)
  private readonly injector = inject(Injector)
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef)
  readonly canShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function"
  /** The last verse chosen, whose number takes the focus the bar leaves. */
  private lastChosen?: Verse
  /** The verse number that sent the focus here, which takes it back. */
  private origin?: HTMLElement

  constructor() {
    // Back closes the colours first, and only then lets the verses go.
    const unregister = this.backButton.register(
      () => {
        const menu = this.menu()
        if (!menu?.menuOpen) return false
        menu.closeMenu()
        return true
      },
      () => !!this.menu()?.menuOpen,
    )
    inject(DestroyRef).onDestroy(unregister)
    effect(() => {
      const verses = this.selection.verses()
      if (verses.length) {
        this.lastChosen = verses.at(-1)
        return
      }
      const was = this.lastChosen
      const origin = this.origin
      this.lastChosen = this.origin = undefined
      // Only focus the bar takes with it (✕, Escape, a colour): a new
      // chapter letting the pick go leaves the focus where it was.
      // A colour's menu has given the focus back to Sublinhar by then.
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

  private numberOf(verse: Verse): HTMLElement | null {
    return this.document.querySelector<HTMLElement>(
      `verse[id="${verse.number}"] .verseNumber`,
    )
  }
}
