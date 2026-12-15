import { effect, Injectable, Injector, inject } from "@angular/core"
import { filter, firstValueFrom } from "rxjs"
import { BookService } from "./book.service"
import { hasNewer, type Mark, MarksService } from "./marks.service"
import { NativeChromeService } from "./native-chrome.service"
import { checkMarks } from "./notes-backup.service"
import { ToastService } from "./toast.service"

/** Marks changing in a burst (typing a note) go out once, this long after. */
export const SYNC_DEBOUNCE_MS = 2000

/**
 * The iOS app keeps the marks in iCloud (the native side owns the store):
 * the page hands over all of them a moment after they change, and merges what
 * the store holds, at launch and when another device writes. Nothing here on
 * Android or the website. The store is untrusted input, as a copy file is.
 */
@Injectable({ providedIn: "root" })
export class NotesSyncService {
  private readonly marks = inject(MarksService)
  private readonly books = inject(BookService)
  private readonly nativeChrome = inject(NativeChromeService)
  private readonly toast = inject(ToastService)
  private readonly injector = inject(Injector)
  private started = false
  private warnedFull = false
  private timer?: ReturnType<typeof setTimeout>
  /** The marks as last sent: a merge that changed nothing sends nothing. */
  private sent?: string
  /**
   * Whether the cloud's marks have been merged here since the first push,
   * which only asks for them: until then a push could leave out a book only
   * the cloud has, which the store would then take as emptied.
   */
  private heard = false
  /** Whether this load's first push, the ask, has gone out. */
  private asked = false

  /** Starts once, in the iOS app only. */
  init(): void {
    if (this.started || !this.nativeChrome.ios) return
    this.started = true
    this.nativeChrome.actions$.subscribe((action) => {
      if (action.id === "marks-cloud") void this.fromCloud(action.marks)
      else if (action.id === "marks-cloud-full") this.full()
    })
    // Runs at startup too, which is the page's ask for the cloud's marks.
    effect(
      () => {
        const all = this.marks.all()
        clearTimeout(this.timer)
        this.timer = setTimeout(() => this.push(all), SYNC_DEBOUNCE_MS)
      },
      { injector: this.injector },
    )
  }

  private async fromCloud(raw: unknown): Promise<void> {
    if (!Array.isArray(raw)) return
    // Not before the books are in: every cloud mark would be "unknown",
    // dropped, and the push after would take those books away from iCloud.
    const books = await firstValueFrom(
      this.books.books$.pipe(filter((list) => list.length > 0)),
    )
    const known = new Set(books.map((b) => b.id))
    const cloud = checkMarks(raw, known)
    try {
      await this.marks.merge(cloud)
    } catch {
      console.error("Failed to merge the iCloud marks")
      return
    }
    this.heard = true
    // What the cloud lacks goes to it: what changed here meanwhile, and what
    // was here before it held anything. The first push only asked, so what it
    // was given counts as sent no more. Nothing to add, nothing sent, or two
    // devices would echo each other for ever.
    const all = this.marks.all()
    this.sent = hasNewer(all, cloud) ? undefined : JSON.stringify(all)
    this.push(all)
  }

  private push(all: readonly Mark[]): void {
    // After the first push, nothing more until the cloud's reply is merged.
    if (this.sent !== undefined && !this.heard) return
    const text = JSON.stringify(all)
    if (text === this.sent) return
    this.sent = text
    const first = !this.asked
    this.asked = true
    this.nativeChrome.syncMarks([...all], first).catch(() => {
      this.sent = undefined
      // The ask never got through: the retry asks again, reading only.
      if (first) this.asked = false
      console.error("Failed to hand the marks to iCloud")
    })
  }

  private full(): void {
    if (this.warnedFull) return
    this.warnedFull = true
    this.toast.show(
      "O iCloud não tem espaço para todas as notas. Guarde uma cópia em «As minhas notas».",
    )
  }
}
