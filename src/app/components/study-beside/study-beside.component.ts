import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  output,
  ViewEncapsulation,
  viewChild,
} from "@angular/core"
import { RouterLink } from "@angular/router"
import { storedRange } from "../../utils/verse-ref"
import type { ParallelRequest } from "../study-panel/study-panel.component"
import { VerseComponent } from "../verse/verse.component"

/** A passage the reader asked to read beside the chapter, and what became of it. */
export type BesidePassage = ParallelRequest & {
  chapter?: Chapter
  failed?: boolean
}

/** Breathing room above the cited verses when the passage opens on them. */
const TOP_MARGIN = 12

/**
 * A cross reference read beside the chapter instead of instead of it: the
 * reason to look one up is to have both texts at once. It scrolls on its own,
 * so following it never moves the chapter, and its verses are only to be read
 * (the selection bar and the panel work on the chapter).
 */
@Component({
  selector: "study-beside",
  standalone: true,
  imports: [RouterLink, VerseComponent],
  templateUrl: "./study-beside.component.html",
  styleUrl: "./study-beside.component.css",
  // Its rules reach the column it shares with the chapter: see the stylesheet.
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StudyBesideComponent {
  readonly passage = input.required<BesidePassage>()
  readonly closed = output<void>()
  readonly retry = output<void>()

  private readonly pane = viewChild.required<ElementRef<HTMLElement>>("pane")
  private readonly body = viewChild<ElementRef<HTMLElement>>("body")

  /** Where the focus goes when the passage opens, so a screen reader says which. */
  focus(): void {
    this.pane().nativeElement.focus({ preventScroll: true })
  }

  contains(node: Node | null): boolean {
    return !!node && this.pane().nativeElement.contains(node)
  }

  /** True while this verse is one of those the reference actually names. */
  isCited(verse: Verse): boolean {
    const range = this.range()
    if (!range) return false
    // A reference that runs out of its chapter cites the rest of it.
    if (this.passage().runsOn) return verse.number >= range.start
    return verse.number >= range.start && verse.number <= range.end
  }

  /** The cited verses, by the keys they are stored under. */
  private range() {
    const { verseStart, verseEnd, chapter } = this.passage()
    return verseStart === undefined || !chapter?.verses
      ? undefined
      : storedRange(chapter.verses, verseStart, verseEnd)
  }

  nextStartsWithQuote(index: number): boolean {
    const next = this.passage().chapter?.verses?.[index + 1]
    const first = next?.text?.find(
      (part) => part.type !== "footnote" && part.type !== "references",
    )
    return first?.type === "quote"
  }

  /**
   * Opens at the verses cited rather than at the top of the chapter: the
   * reference names a passage, and the chapter around it is context. Called by
   * the layout once the chapter is drawn.
   */
  scrollToCitation(): void {
    const start = this.range()?.start
    const body = this.body()?.nativeElement
    if (start === undefined || !body) return
    const target = body.querySelector<HTMLElement>(`[id="parallel-${start}"]`)
    if (target) body.scrollTop = Math.max(0, target.offsetTop - TOP_MARGIN)
  }
}
