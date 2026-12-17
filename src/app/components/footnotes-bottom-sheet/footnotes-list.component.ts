import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  output,
} from "@angular/core"
import { RouterModule } from "@angular/router"
import { UnifiedGesturesDirective } from "../../directives/unified-gesture.directive"
import {
  BibleReference,
  BibleReferenceService,
} from "../../services/bible-reference.service"
import { BookService } from "../../services/book.service"
import { getVerseQueryParams, parseReferences } from "../verse/verse.utils"

/**
 * A verse's footnotes, their references as links: the content of the
 * footnotes sheet, and of the note sheet when the verse has both.
 */
@Component({
  selector: "footnotes-list",
  standalone: true,
  imports: [UnifiedGesturesDirective, RouterModule],
  template: `
    <div
      unifiedGestures
      fontSizeContext="footnotes"
      class="footnotes-container"
    >
      <div class="footnotes-list">
        @for (footnote of footnotes(); track footnote) {
        <div class="footnote-item">
          <span class="footnote-reference">{{ footnote.reference }} </span>
          @for(part of parseReferences(footnote.text).parts; track $index){ @if
          (typeof part === 'object') {
          <a
            (click)="followed.emit()"
            [routerLink]="['/', getAbrv(part.book), part.chapter]"
            [queryParams]="getVerseQueryParams(part.verses, part.crossChapter)"
            >@for (word of part.match.split(" "); track $index) {@if (!$first) {<span class="ref-space">{{ " " }}</span>}{{ word }}}</a
          >
          } @else {
          <!-- No whitespace around the text: the template's own would add a gap before the next link or bracket. -->
          <ng-container>{{ part }}</ng-container>
          } }
        </div>
        }
      </div>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .footnotes-container {
        font-family: var(--font-reading);
        text-align: justify;
      }
      /* As the reader's citations (verse-section.component.css): whole, and
         the space inside in a box, which a justified line doesn't stretch. */
      .footnotes-container a {
        white-space: nowrap;
      }
      .ref-space {
        display: inline-block;
        white-space: pre;
        text-decoration: inherit;
      }
      /* Ragged on a phone, as the reader is, unless the reader chose
         justified (TextAlignService; ragged is in styles.css). */
      @media (max-width: 480px) {
        .footnotes-container {
          text-align: start;
        }
      }
      :host-context(html.justified-text) .footnotes-container {
        text-align: justify;
      }
      .footnote-item {
        margin-bottom: 12px;
        padding: 8px;
        border-radius: 4px;
      }
      .footnote-reference {
        font-weight: bold;
        font-size: 110%;
        margin-right: 8px;
      }
    `,
  ],
})
export class FootnotesListComponent {
  readonly footnotes = input.required<_Footnote[]>()
  readonly verse = input.required<Verse>()
  /** A reference was followed: the sheet closes, and offers the way back. */
  readonly followed = output<void>()
  private readonly bibleRef = inject(BibleReferenceService)
  private readonly bookService = inject(BookService)

  parseReferences(text: string): { parts: (string | BibleReference)[] } {
    const verse = this.verse()
    return {
      // The source has "( 7,50-52 ; 19,39 )": close the gaps around brackets
      // and before punctuation, as a typeset note has it.
      parts: parseReferences(
        this.bibleRef,
        text,
        verse.bookId,
        verse.chapterNumber,
      ).map((part) =>
        typeof part === "string"
          ? part.replace(/\(\s+/g, "(").replace(/\s+([;,.)])/g, "$1")
          : part,
      ),
    }
  }

  /** As the verse's own links and the iOS sheet have it. */
  getVerseQueryParams = getVerseQueryParams

  getAbrv(bookId: string): string {
    const book = this.bookService.findBook(bookId)
    return this.bookService.getUrlAbrv(book)
  }
}
