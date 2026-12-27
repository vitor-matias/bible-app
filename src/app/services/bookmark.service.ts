import { DestroyRef, Injectable, inject } from "@angular/core"
import { BehaviorSubject, type Observable } from "rxjs"
import { map } from "rxjs/operators"
import { isBrowser } from "../utils/platform"
import { DatabaseService } from "./database.service"

/** Where tabs say they changed the stored ribbons. */
export const BOOKMARKS_CHANNEL = "offline-bible-bookmarks"

@Injectable({
  providedIn: "root",
})
export class BookmarkService {
  private databaseService = inject(DatabaseService)

  private bookmarksSubject = new BehaviorSubject<Bookmark[]>([])
  bookmarks$ = this.bookmarksSubject.asObservable()
  private updatePromise: Promise<unknown>
  initialized: Promise<void>
  /** Not while prerendering: an open channel would keep Node running. */
  private readonly channel =
    isBrowser() && typeof BroadcastChannel !== "undefined"
      ? new BroadcastChannel(BOOKMARKS_CHANNEL)
      : null

  constructor() {
    this.initialized = this.init()
    this.updatePromise = this.initialized
    const channel = this.channel
    if (!channel) return
    // Another tab changed the ribbons: show what is stored now.
    channel.onmessage = () => {
      this.updatePromise = this.updatePromise
        .catch(() => {})
        .then(() => this.loadBookmarks())
    }
    inject(DestroyRef).onDestroy(() => channel.close())
  }

  private async init() {
    await this.loadBookmarks()
  }

  private async loadBookmarks() {
    try {
      const bookmarks = await this.databaseService.getAll<Bookmark>("bookmarks")
      this.bookmarksSubject.next(bookmarks || [])
    } catch (error) {
      console.error("Failed to load bookmarks from database:", error)
      this.bookmarksSubject.next([])
    }
  }

  /** The ribbons in use now. */
  all(): readonly Bookmark[] {
    return this.bookmarksSubject.value
  }

  getBookmarksForBook(bookId: string): Observable<Bookmark[]> {
    return this.bookmarks$.pipe(
      map((bookmarks) => bookmarks.filter((b) => b.bookId === bookId)),
    )
  }

  getBookmark(bookId: string, chapter: number): Bookmark | undefined {
    const found = this.bookmarksSubject.value.find(
      (b) => b.bookId === bookId && b.chapter === chapter,
    )
    return found ? { ...found } : undefined
  }

  addBookmark(
    bookId: string,
    chapter: number,
    color: string,
  ): Promise<boolean> {
    return this.save((currentBookmarks) => {
      // A colour marks one chapter, and a chapter carries one colour.
      const bookmarksWithoutConflict = currentBookmarks.filter(
        (b) => b.color !== color,
      )
      const existingIndex = bookmarksWithoutConflict.findIndex(
        (b) => b.bookId === bookId && b.chapter === chapter,
      )
      const newBookmark: Bookmark = {
        bookId,
        chapter,
        color,
        timestamp: Date.now(),
      }
      if (existingIndex === -1) {
        return [...bookmarksWithoutConflict, newBookmark]
      }
      const updatedBookmarks = [...bookmarksWithoutConflict]
      updatedBookmarks[existingIndex] = newBookmark
      return updatedBookmarks
    })
  }

  removeBookmark(bookId: string, chapter: number): Promise<boolean> {
    return this.save((currentBookmarks) =>
      currentBookmarks.filter(
        (b) => !(b.bookId === bookId && b.chapter === chapter),
      ),
    )
  }

  /**
   * A copy's ribbons, where their colour is free and their chapter has none:
   * restoring takes nothing away. Resolves to how many came back, and how many
   * were left out; one that is here already is neither.
   */
  async restore(
    copy: readonly Bookmark[],
  ): Promise<{ added: number; skipped: number }> {
    let added = 0
    let skipped = 0
    await this.save((bookmarks) => {
      const all = [...bookmarks]
      skipped = 0
      for (const back of copy) {
        const inTheWay = all.filter(
          (b) =>
            b.color === back.color ||
            (b.bookId === back.bookId && b.chapter === back.chapter),
        )
        const here = inTheWay.some(
          (b) =>
            b.color === back.color &&
            b.bookId === back.bookId &&
            b.chapter === back.chapter,
        )
        if (!inTheWay.length) all.push(back)
        else if (!here) skipped++
      }
      added = all.length - bookmarks.length
      return all
    })
    return { added, skipped }
  }

  /**
   * Applies `change` to the ribbons as stored, not as this tab last saw them:
   * another tab, or a load that failed, would otherwise leave a stale list
   * deciding which records go. Resolves to false when the change is kept in
   * memory only, for this visit: the browser has no IndexedDB (private modes).
   */
  private save(
    change: (bookmarks: Bookmark[]) => Bookmark[],
  ): Promise<boolean> {
    const saving = this.updatePromise
      .catch(() => {})
      .then(async () => {
        try {
          const saved = await this.databaseService.update<Bookmark>(
            "bookmarks",
            (b) => [b.bookId, b.chapter],
            change,
          )
          this.bookmarksSubject.next(
            saved ?? change(this.bookmarksSubject.value),
          )
          if (saved) this.channel?.postMessage("changed")
          return saved !== null
        } catch (error) {
          console.error("Failed to save bookmarks to database:", error)
          throw error
        }
      })
    this.updatePromise = saving
    return saving
  }
}
