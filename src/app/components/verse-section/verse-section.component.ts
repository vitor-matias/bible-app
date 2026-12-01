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

  readonly data = input.required<Verse>()

  readonly changeLine = input.required<boolean>()

  readonly nextIsQuote = input(false)

  readonly nextIsParagraph = input(false)

  /** Whether the chapter's drop-cap number floats beside this heading. */
  readonly besideChapterNumber = input(false)

  private readonly toast = inject(ToastService)

  /** Pre-computed parsed references keyed by text index */
  parsedReferences: Map<number, (string | BibleReference)[]> = new Map()

  /** Whether the group's last heading, which the dash follows, is inside a Greek supplement. */
  get isSupplement(): boolean {
    const sections = this.data().text.filter((t) => t.type === "section")
    const last = sections[sections.length - 1]
    return last?.type === "section" && last.supplement === true
  }

  /** The words after a heading that are part of it ("Senhor", " é o Bom Pastor"), keyed by the heading's index. */
  headingRest: Map<number, _Text[]> = new Map()

  /** Indices of the text parts drawn inside a heading. */
  inHeading: Set<number> = new Set()

  ngOnChanges(_changes: SimpleChanges): void {
    if (this.data()) {
      this.parsedReferences = this.computeParsedReferences()
      this.computeHeadings()
    }
  }

  private computeHeadings(): void {
    this.headingRest = new Map()
    this.inHeading = new Set()
    const parts = this.data().text
    parts.forEach((part, i) => {
      if (part.type !== "section") return
      const rest: _Text[] = []
      for (let j = i + 1; parts[j]?.type === "text"; j++) {
        rest.push(parts[j] as _Text)
        this.inHeading.add(j)
      }
      this.headingRest.set(i, rest)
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

  showReturnSnackbar() {
    this.toast.showReturn(this.data())
  }
}
