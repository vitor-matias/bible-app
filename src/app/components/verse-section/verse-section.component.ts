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
import { getVerseQueryParams, parseReferences } from "../verse/verse.utils"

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

  /** Pre-computed parsed references keyed by text index */
  parsedReferences: Map<number, (string | BibleReference)[]> = new Map()

  /** The text runs a heading continues into, keyed by the heading's index. */
  headingRuns = new Map<
    number,
    Extract<Verse["text"][number], { type: "text" }>[]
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
      this.collectHeadingRuns()
    }
  }

  private collectHeadingRuns() {
    this.headingRuns = new Map()
    this.runIndexes = new Set()
    let runs: Extract<Verse["text"][number], { type: "text" }>[] | undefined
    this.data().text.forEach((part, i) => {
      if (part.type === "section") {
        runs = []
        this.headingRuns.set(i, runs)
      } else if (part.type === "text" && runs) {
        runs.push(part)
        this.runIndexes.add(i)
      } else {
        runs = undefined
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
