import { CommonModule } from "@angular/common"
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  OnChanges,
  SimpleChanges,
} from "@angular/core"
import { RouterModule } from "@angular/router"
import {
  type BibleReference,
  BibleReferenceService,
} from "../../services/bible-reference.service"
import { BookService } from "../../services/book.service"
import { ToastService } from "../../services/toast.service"
import { splitReference } from "../../utils/verse-ref"
import { getVerseQueryParams, parseReferences } from "../verse/verse.utils"

type HeadingPart = { text: string; allCaps?: boolean; italic?: boolean }

@Component({
  selector: "verse-section",
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: "./verse-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: "./verse-section.component.css",
})
export class VerseSectionComponent implements OnChanges {
  private bibleRef = inject(BibleReferenceService)
  private bookService = inject(BookService)

  readonly data = input.required<Verse>()

  readonly changeLine = input.required<boolean>()

  readonly nextIsQuote = input(false)

  readonly nextIsParagraph = input(false)

  /** Whether the chapter's drop-cap number floats beside this heading. */
  readonly besideChapterNumber = input(false)

  private readonly toast = inject(ToastService)

  protected readonly splitReference = splitReference
  /** Pre-computed parsed references keyed by text index */
  parsedReferences: Map<number, (string | BibleReference)[]> = new Map()

  /** Each heading's text and the runs it continues into, keyed by the heading's index. */
  headings = new Map<
    number,
    { parts: HeadingPart[]; beforeReferences: boolean }
  >()

  /** The indexes of those runs, which are not drawn on their own. */
  runIndexes = new Set<number>()

  /** Whether the group's last heading, which the dash follows, is inside a Greek supplement. */
  get isSupplement(): boolean {
    const sections = this.data().text.filter((t) => t.type === "section")
    const last = sections[sections.length - 1]
    return last?.type === "section" && last.supplement === true
  }

  ngOnChanges(_changes: SimpleChanges): void {
    if (this.data()) {
      this.parsedReferences = this.computeParsedReferences()
      this.collectHeadings()
    }
  }

  private collectHeadings() {
    this.headings = new Map()
    this.runIndexes = new Set()
    let heading: { parts: HeadingPart[]; beforeReferences: boolean } | undefined
    this.data().text.forEach((part, i) => {
      if (part.type === "section") {
        heading = { parts: [{ text: part.text }], beforeReferences: false }
        this.headings.set(i, heading)
      } else if (part.type === "text" && heading) {
        this.runIndexes.add(i)
        // A run's first space goes to the part before it, whose last letter
        // keeps it off the start of a line.
        const text = part.text.trimStart()
        const last = heading.parts[heading.parts.length - 1]
        if (text !== part.text && !last.text.endsWith(" ")) last.text += " "
        if (text) heading.parts.push({ ...part, text })
      } else {
        if (heading) heading.beforeReferences = part.type === "references"
        heading = undefined
      }
    })
  }

  private computeParsedReferences(): Map<number, (string | BibleReference)[]> {
    const map = new Map<number, (string | BibleReference)[]>()
    for (let i = 0; i < this.data().text.length; i++) {
      const t = this.data().text[i]
      if (t.type === "references") {
        map.set(i, parseReferences(this.bibleRef, t.text, this.data().bookId))
      }
    }
    return map
  }

  getVerseQueryParams = getVerseQueryParams

  getAbrv(book: string, chapter: number): string {
    return this.bookService.referenceUrlAbrv(book, chapter)
  }

  showReturnSnackbar() {
    this.toast.showReturn(this.data())
  }
}
