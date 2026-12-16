import { Injectable, inject } from "@angular/core"
import {
  combineLatest,
  distinctUntilChanged,
  Subscription,
  startWith,
} from "rxjs"
import {
  bookmarksSheetState,
  canMark,
  sheetPassageLabel,
} from "../utils/bookmarks-sheet"
import { BookService } from "./book.service"
import { BookmarkService } from "./bookmark.service"
import {
  BookmarkRibbonsService,
  type RibbonState,
} from "./bookmark-ribbons.service"
import { NativeChromeService } from "./native-chrome.service"

/**
 * The bookmarks panel as a native sheet in the iOS and Android apps. The sheet only draws
 * and reports taps; the ribbons' rules stay in BookmarkRibbonsService, and
 * the sheet is refreshed whenever the stored bookmarks change.
 */
@Injectable({
  providedIn: "root",
})
export class NativeBookmarksService {
  private readonly nativeChrome = inject(NativeChromeService)
  private readonly ribbonsService = inject(BookmarkRibbonsService)
  private readonly bookmarkService = inject(BookmarkService)
  private readonly bookService = inject(BookService)
  private readonly books = (bookId: string) =>
    this.bookService.findBookById(bookId)
  /** The session of the sheet on screen. */
  private session?: Subscription
  /** The last one asked for: only it answers taps, until it is refused. */
  private latest?: Subscription
  /** Moves the latest sheet to the chapter now on screen. */
  private follow?: (bookId: string, chapter: number) => void

  /**
   * The page turned under an open sheet: asked for while the next chapter was
   * still loading, it came up for the one being left, and marked that one.
   */
  turnTo(bookId: string, chapter: number): void {
    this.follow?.(bookId, chapter)
  }

  /** Opens the sheet for the chapter being read. */
  open(bookId: string, chapter: number): void {
    const session = new Subscription()
    this.latest = session
    let ribbons: RibbonState[] = []
    let mover = this.ribbonsService.moveTo(bookId, chapter)
    const state = () =>
      bookmarksSheetState(ribbons, bookId, chapter, mover, (id, number) =>
        sheetPassageLabel(this.books, id, number),
      )
    let turned = false
    const previous = this.follow
    this.follow = (toBook, toChapter) => {
      if (session.closed || (toBook === bookId && toChapter === chapter)) return
      bookId = toBook
      chapter = toChapter
      mover = this.ribbonsService.moveTo(bookId, chapter)
      turned = true
      if (shown) this.nativeChrome.updateBookmarks(state())
    }
    let shown = false
    // Until this sheet is up, a bookmarks-closed is the last one's: the
    // shell waits for a sheet on its way out to go before presenting.
    let presented = false

    session.add(
      // The books too: until they load, labels and missing passages are
      // provisional (BookmarkRibbonsService.ribbons).
      combineLatest([
        this.bookmarkService.bookmarks$,
        // At once with the list as it is: books$ waits for a non-empty one.
        this.bookService.books$.pipe(
          startWith(this.bookService.getBooks()),
          distinctUntilChanged(),
        ),
      ]).subscribe(([bookmarks]) => {
        ribbons = this.ribbonsService.ribbons(bookmarks)
        if (shown) {
          this.nativeChrome.updateBookmarks(state())
        } else {
          shown = true
          // Over another sheet none comes up, and no bookmarks-closed would
          // end this; that sheet stays, and keeps its session.
          turned = false
          void this.nativeChrome.showBookmarks(state()).then((up) => {
            presented = up
            if (up) {
              this.session?.unsubscribe()
              this.session = session
              // Turned before the sheet was there to hear of it.
              if (turned) this.nativeChrome.updateBookmarks(state())
            } else {
              session.unsubscribe()
              this.follow = previous
              if (this.latest === session) this.latest = this.session
            }
          })
        }
      }),
    )

    session.add(
      this.nativeChrome.actions$.subscribe((action) => {
        if (action.id !== "bookmarks-closed" && this.latest !== session) return
        switch (action.id) {
          case "bookmarks-closed":
            if (presented) session.unsubscribe()
            break
          case "bookmark-open":
          case "bookmark-set":
          case "bookmark-remove":
          case "bookmark-move": {
            const ribbon = ribbons.find((r) => r.value === action.color)
            if (!ribbon) return
            if (action.id === "bookmark-open") this.ribbonsService.open(ribbon)
            if (action.id === "bookmark-remove")
              this.ribbonsService.remove(ribbon)
            if (action.id === "bookmark-set" && canMark(bookId))
              this.ribbonsService.assign(ribbon.value, bookId, chapter)
            if (action.id === "bookmark-move" && canMark(bookId))
              mover.move(ribbon)
            break
          }
          case "bookmark-undo":
            mover.undo(action.color)
            break
        }
      }),
    )
  }
}
