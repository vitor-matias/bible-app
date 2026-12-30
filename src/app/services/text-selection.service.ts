import { DOCUMENT, isPlatformBrowser } from "@angular/common"
import { type DestroyRef, Injectable, inject, PLATFORM_ID } from "@angular/core"
import { versesInRange } from "../utils/text-selection"
import { BackButtonService } from "./back-button.service"
import { MarksService } from "./marks.service"
import { NativeChromeService } from "./native-chrome.service"
import { NotesService } from "./notes.service"
import { VerseSelectionService } from "./verse-selection.service"

/**
 * The system's own selection of words, beside the choice of verses: only one
 * of them at a time, so there is one Copiar. Words selected let the verses
 * go (a tap on a verse already lets the words go: VerseComponent). In the
 * apps the system's menu over the words has «Sublinhar versículo» and
 * «Nota», which act on the whole verses the words touch.
 */
@Injectable({ providedIn: "root" })
export class TextSelectionService {
  private readonly document = inject(DOCUMENT)
  private readonly verseSelection = inject(VerseSelectionService)
  private readonly nativeChrome = inject(NativeChromeService)
  private readonly marks = inject(MarksService)
  private readonly notes = inject(NotesService)
  private readonly backButton = inject(BackButtonService)
  private readonly platformId = inject(PLATFORM_ID)
  /**
   * The verses the words selected last touched. Kept once they are let go:
   * Android clears the selection as its menu closes, before the item tapped
   * gets here.
   */
  private touched: readonly number[] = []
  private told = 0
  /** Ends the watch under way. */
  private stop?: () => void

  /**
   * Follows the selection in `text` until the component that asks goes, or
   * another asks: for a moment, as the page changes, there are two readers,
   * and each would take the other's words for none.
   */
  watch(text: () => HTMLElement | undefined, until: DestroyRef): void {
    if (!isPlatformBrowser(this.platformId)) return
    this.stop?.()
    const onChange = () => this.changed(text())
    this.document.addEventListener("selectionchange", onChange)
    const actions = this.nativeChrome.actions$.subscribe(({ id }) => {
      if (id === "text-highlight") this.highlight()
      else if (id === "text-note") this.note()
    })
    // Android's Back reaches the app, not the words' menu: it left the
    // chapter with them still selected. Never "open", so the website's history
    // gets no entry for a selection.
    const unregister = this.backButton.register(
      () => {
        if (!this.nativeChrome.enabled || !this.told) return false
        this.document.getSelection()?.removeAllRanges()
        return true
      },
      () => false,
    )
    const stop = () => {
      if (this.stop !== stop) return
      this.stop = undefined
      this.document.removeEventListener("selectionchange", onChange)
      actions.unsubscribe()
      unregister()
      this.touched = []
      this.tell(0)
    }
    this.stop = stop
    until.onDestroy(stop)
    // Also after the web view reloads, when the app still has the last count.
    this.told = 0
    this.nativeChrome.setTextSelection(0)
  }

  private changed(text: HTMLElement | undefined): void {
    const selection = this.document.getSelection()
    const verses =
      text && selection?.rangeCount && !selection.isCollapsed
        ? versesInRange(selection.getRangeAt(0), text)
        : []
    if (verses.length) {
      this.touched = verses
      // A double click's second half picks a word: it must not bring back the
      // verse its first half let go.
      this.verseSelection.forgetTap()
      // Said ("Seleção cancelada"): a screen reader's user can't see them go.
      this.verseSelection.cancel()
    }
    this.tell(verses.length)
  }

  private tell(verses: number): void {
    if (verses === this.told) return
    this.told = verses
    this.nativeChrome.setTextSelection(verses)
  }

  /** In the colour given last; the toast says which, with Desfazer. */
  private highlight(): void {
    if (this.chooseTouched()) {
      void this.verseSelection.mark(this.marks.lastColor())
    }
  }

  private note(): void {
    if (this.chooseTouched()) this.notes.openForSelection()
  }

  /** The words give way to the verses they touch. */
  private chooseTouched(): boolean {
    const verses = this.touched
    // An action come late or twice: whatever is chosen since stays.
    if (!verses.length) return false
    this.touched = []
    this.document.getSelection()?.removeAllRanges()
    this.verseSelection.choose(verses)
    return this.verseSelection.count() > 0
  }
}
