import { DOCUMENT } from "@angular/common"
import { Directive, HostListener, inject, input } from "@angular/core"
import { AnalyticsService } from "../services/analytics.service"
import {
  continueReading,
  VerseSelectionService,
} from "../services/verse-selection.service"
import { passageLabel } from "../utils/passage-label"
import { versesInRange } from "../utils/text-selection"

/**
 * Verses copied from the block carry their reference after them, on a line
 * of its own as Copiar writes it: «Bem-aventurados os pobres…\n— Mateus 5,3-4». Only the verses
 * whose text is in the selection count (the reader gives each its number as
 * id); a selection with none (a heading, the introduction) copies as is.
 */
@Directive({
  selector: "[appCopyReference]",
})
export class CopyReferenceDirective {
  /** The book and chapter shown. */
  readonly appCopyReference = input.required<{ book: Book; chapter: number }>()
  private readonly document = inject(DOCUMENT)
  private readonly selection = inject(VerseSelectionService)
  private readonly analytics = inject(AnalyticsService)

  @HostListener("copy", ["$event"])
  onCopy(event: ClipboardEvent): void {
    const passage = this.appCopyReference()
    const selection = this.document.getSelection()
    if (!selection?.rangeCount || !event.clipboardData) return
    // Without the edition's zero-width spaces, as verseLines leaves them out.
    const text = selection
      .toString()
      .replace(/\u200b/g, "")
      .trim()
    const range = selection.getRangeAt(0)
    const block = event.currentTarget as HTMLElement
    const verses = versesInRange(range, block)
    if (!text || !verses.length) return
    const first = Math.min(...verses)
    const last = Math.max(...verses)
    const reference = passageLabel(
      passage.book,
      passage.chapter,
      first === last ? first : `${first}-${last}`,
    )
    // As Copiar writes it: the citation, then the link, each on its own line.
    const link = this.selection.linkTo(verses)
    event.clipboardData.setData(
      "text/plain",
      [text, `— ${reference}`, link && continueReading(link)]
        .filter(Boolean)
        .join("\n"),
    )
    event.preventDefault()
    void this.analytics.track("verse_copy")
  }
}
