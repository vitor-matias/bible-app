import { DOCUMENT } from "@angular/common"
import { Directive, HostListener, inject, input } from "@angular/core"
import {
  continueReading,
  VerseSelectionService,
} from "../services/verse-selection.service"
import { passageLabel } from "../utils/passage-label"

/** What a verse's element shows besides the verse's own text. */
const NOT_VERSE_TEXT =
  "[data-section-heading], verse-section, .verseNumber, .footnoteIndicator, .chapterNumber, .references"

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
    const verses = Array.from(block.querySelectorAll("verse[id]"))
      .filter((verse) => this.selectedText(range, verse))
      .map((verse) => Number(verse.id))
      .filter((number) => number > 0)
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
      if (this.takesVerseText(range, node)) words = node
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

  /**
   * Whether the selection takes some of the verse's own text, not just its
   * edge, nor only what the verse's element also holds: a heading after it
   * (Ez 34,10 ends with «O Senhor é o Bom Pastor»), its number, its notes
   * marker, the chapter number or the parallel references.
   */
  private selectedText(range: Range, verse: Element): boolean {
    if (!range.intersectsNode(verse)) return false
    // Text by text node: a selection inside a heading clones none of the
    // elements around it, so they could not be taken out of a copy.
    const walker = this.document.createTreeWalker(verse, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (this.takesVerseText(range, node)) return true
    }
    return false
  }

  /** Whether the selection takes some of this text node's words, a verse's own. */
  private takesVerseText(range: Range, node: Node): boolean {
    if (!range.intersectsNode(node)) return false
    if (node.parentElement?.closest(NOT_VERSE_TEXT)) return false
    if (!node.parentElement?.closest("verse")) return false
    const text = node.textContent ?? ""
    const from = node === range.startContainer ? range.startOffset : 0
    const to = node === range.endContainer ? range.endOffset : text.length
    return !!text
      .slice(from, to)
      .replace(/\u200b/g, "")
      .trim()
  }
}
