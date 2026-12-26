import { DOCUMENT } from "@angular/common"
import { Directive, HostListener, inject, input } from "@angular/core"
import { AnalyticsService } from "../services/analytics.service"
import {
  continueReading,
  VerseSelectionService,
} from "../services/verse-selection.service"
import { passageLabel } from "../utils/passage-label"
import { takesVerseText, versesInRange } from "../utils/text-selection"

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
    let text = selection
      .toString()
      .replace(/\u200b/g, "")
      .trim()
    const range = selection.getRangeAt(0)
    const block = event.currentTarget as HTMLElement
    const verses = versesInRange(range, block)
    if (!text || !verses.length) return
    text = this.withoutNextHeading(selection, range, block) || text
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

  /**
   * A selection dragged, or a triple click, past the last verse's words takes
   * the next section's heading with it: the quote ends before it (playtest).
   * Read from a selection ending there, not cut by the heading's words, which
   * recur in it and in the verses (review).
   */
  private withoutNextHeading(
    selection: Selection,
    range: Range,
    block: Element,
  ): string | null {
    // Firefox's Ctrl+drag: cutting one range would drop the others (review).
    if (selection.rangeCount > 1) return null
    const walker = this.document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    let words: Node | undefined
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (takesVerseText(range, node)) words = node
    }
    const next = Array.from(
      block.querySelectorAll("[data-section-heading], verse-section"),
    ).find(
      (heading) =>
        !!words &&
        range.intersectsNode(heading) &&
        !!(
          words.compareDocumentPosition(heading) &
          Node.DOCUMENT_POSITION_FOLLOWING
        ),
    )
    if (!next) return null
    // Put back end for end: the drag may have run backwards (review).
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
    const before = range.cloneRange()
    before.setEndBefore(next)
    selection.removeAllRanges()
    selection.addRange(before)
    const text = selection.toString()
    if (anchorNode && focusNode) {
      selection.setBaseAndExtent(
        anchorNode,
        anchorOffset,
        focusNode,
        focusOffset,
      )
    }
    return text.replace(/\u200b/g, "").trim()
  }
}
