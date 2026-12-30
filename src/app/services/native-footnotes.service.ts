import { DOCUMENT } from "@angular/common"
import { Injectable, inject } from "@angular/core"
import { Router } from "@angular/router"
import type { Subscription } from "rxjs"
import {
  getVerseQueryParams,
  parseReferences,
} from "../components/verse/verse.utils"
import {
  startingFontSize,
  textZoom,
} from "../directives/unified-gesture.directive"
import { passageLabel } from "../utils/passage-label"
import { AnalyticsService } from "./analytics.service"
import { BibleReferenceService } from "./bible-reference.service"
import { BookService } from "./book.service"
import { NativeChromeService } from "./native-chrome.service"
import type { FootnotesSheetState, NoteFootnotes } from "./native-chrome.types"
import { PodcastPlayerService } from "./podcast-player.service"
import { PreferencesService } from "./preferences.service"
import { ReadingStyleService } from "./reading-style.service"
import { SystemTextSizeService } from "./system-text-size.service"
import { TextAlignService } from "./text-align.service"
import { ToastService } from "./toast.service"

/** Where a reference in a note leads, as the web sheet's routerLink has it. */
interface FootnoteLink {
  commands: (string | number)[]
  queryParams: { verseStart: number; verseEnd?: number } | null
  /** The verse whose note it is: the toast's way back. */
  from: Verse
}

/**
 * A verse's footnotes as a native sheet in the iOS and Android apps. The references in the
 * notes stay links: the sheet reports which one was tapped, and the reader
 * opens it as the web sheet (FootnotesBottomSheetComponent) would, with the
 * way back to the verse as a toast.
 */
@Injectable({
  providedIn: "root",
})
export class NativeFootnotesService {
  private readonly nativeChrome = inject(NativeChromeService)
  private readonly bibleRef = inject(BibleReferenceService)
  private readonly bookService = inject(BookService)
  private readonly preferences = inject(PreferencesService)
  private readonly systemTextSize = inject(SystemTextSizeService)
  private readonly document = inject(DOCUMENT)
  private readonly textAlign = inject(TextAlignService)
  private readonly readingStyle = inject(ReadingStyleService)
  private readonly router = inject(Router)
  private readonly analytics = inject(AnalyticsService)
  private readonly toast = inject(ToastService)
  private readonly player = inject(PodcastPlayerService)
  private session?: Subscription

  get enabled(): boolean {
    return this.nativeChrome.enabled
  }

  open(footnotes: _Footnote[], verse: Verse): void {
    void this.analytics.track("footnotes_opened", {
      book: verse.bookId,
      chapter: verse.chapterNumber,
      verse: verse.number,
    })
    this.present([{ footnotes, verse }], this.title(verse))
  }

  /**
   * The notes as the sheets show them, and what a tap on a reference in them
   * does: the reader opens it as the web sheet would, with the way back to the
   * verse as a toast.
   */
  build(entries: { footnotes: _Footnote[]; verse: Verse }[]): {
    notes: FootnotesSheetState
    follow: (index: number) => void
  } {
    const links: FootnoteLink[] = []
    const notes = entries.flatMap(({ footnotes, verse }) =>
      footnotes.map((footnote) => ({
        reference: footnote.reference,
        parts: parseReferences(
          this.bibleRef,
          footnote.text,
          verse.bookId,
          verse.chapterNumber,
        ).map((part) => {
          if (typeof part === "string") return { text: part }
          const book = this.bookService.findBook(part.book)
          links.push({
            commands: ["/", this.bookService.getUrlAbrv(book), part.chapter],
            queryParams: getVerseQueryParams(part.verses, part.crossChapter),
            from: verse,
          })
          return { text: part.match, link: links.length - 1 }
        }),
      })),
    )
    const state = {
      title: "",
      // The reader's size, as AA leaves it: the web sheet's own (pinched
      // in that sheet) has no way to change here.
      fontScale:
        (startingFontSize(
          this.preferences.getFontSize("reader"),
          () => this.systemTextSize.percent(),
          textZoom(this.document),
        ) ?? 100) / 100,
      // As the reader's text: justified notes beside ragged verses opened
      // rivers on a phone.
      raggedText: this.textAlign.ragged,
      hyphenate: this.textAlign.hyphenated,
      readingFont: this.readingStyle.font(),
      ...this.readingStyle.metrics(),
      notes,
    }
    return {
      notes: state,
      follow: (index) => {
        const link = links[index]
        if (!link) return
        this.router.navigate(
          link.commands,
          link.queryParams ? { queryParams: link.queryParams } : {},
        )
        this.toast.showReturn(link.from)
      },
    }
  }

  /** The verse's footnotes for the note sheet, with what a tapped reference does. */
  forNoteSheet(
    footnotes: _Footnote[],
    verse: Verse,
  ): { block: NoteFootnotes; follow: (index: number) => void } {
    void this.analytics.track("footnotes_opened", {
      book: verse.bookId,
      chapter: verse.chapterNumber,
      verse: verse.number,
    })
    const { notes, follow } = this.build([{ footnotes, verse }])
    const { title: _, ...block } = notes
    return { block, follow }
  }

  private present(
    entries: { footnotes: _Footnote[]; verse: Verse }[],
    title: string,
  ): void {
    // The sheet before keeps its listener, and its hold, until this one is up:
    // refused (a second tap on the marker), it stays as it was.
    const previous = this.session
    // A note read over the text pauses +365, as the website's sheet does:
    // resumed once it closes, left paused for a reference followed.
    const release = this.player.hold()
    const { notes, follow } = this.build(entries)
    const state: FootnotesSheetState = { ...notes, title }
    // Until this sheet is up, what comes is the last one's: the shell waits
    // for a sheet on its way out to go before presenting.
    let presented = false
    const session = this.nativeChrome.actions$.subscribe((action) => {
      if (!presented) return
      if (action.id === "footnotes-closed") session.unsubscribe()
      if (action.id !== "footnote-link") return
      // Elsewhere now: a +365 day going on would take the reader back.
      release(false)
      follow(action.index)
    })
    // Closed, refused or replaced, however the session ends.
    session.add(() => release())
    this.session = session
    // Over another sheet none comes up, and no footnotes-closed would end
    // this.
    void this.nativeChrome.showFootnotes(state).then((up) => {
      presented = up
      if (up) {
        previous?.unsubscribe()
        return
      }
      session.unsubscribe()
      if (this.session === session) this.session = previous
    })
  }

  /**
   * "Mateus 11,3", "Salmo 23 (22),1", or the chapter alone for notes before
   * the first verse. The website's notes sheet is named after it too.
   */
  title(verse: Verse): string {
    const book = this.bookService.findBookById(verse.bookId) ?? {
      id: verse.bookId,
      shortName: verse.bookId,
    }
    return passageLabel(
      book,
      verse.chapterNumber,
      verse.number > 0 ? verse.numberLabel || verse.number : undefined,
    )
  }
}
