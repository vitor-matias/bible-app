import { DOCUMENT } from "@angular/common"
import { Directive, HostListener, inject, input } from "@angular/core"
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
    // As Copiar writes it: the citation on a line of its own.
    event.clipboardData.setData("text/plain", `${text}\n— ${reference}`)
    event.preventDefault()
  }
}
