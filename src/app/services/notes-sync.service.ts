import { effect, Injectable, Injector, inject } from "@angular/core"
import { filter, firstValueFrom } from "rxjs"
import { BookService } from "./book.service"
import {
  canonical,
  hasNewer,
  type Mark,
  MarksService,
  markKey,
  noteTime,
} from "./marks.service"
import { NativeChromeService } from "./native-chrome.service"
import { checkMarks } from "./notes-backup.service"
import { ToastService } from "./toast.service"

interface HeldTimes {
  colour: number
  note: number
}

const timesOf = (mark?: Mark): HeldTimes => ({
  colour: mark?.updated ?? 0,
  note: noteTime(mark),
})

/**
 * A time in a record we don't vouch for: one we can't read, or dated more than
 * a day ahead (it would outrank every edit made from now), is `unread`.
 */
const rawTime = (v: unknown, unread: number): number => {
  if (v === undefined) return 0
  return typeof v === "number" && v <= Date.now() + 86_400_000 ? v : unread
}

/**
 * The records of `raw` that `read`, what checked out of them, doesn't say
 * whole. `unread` has the times to take for those that can't be read.
 */
function heldBack(
  raw: readonly unknown[],
  read: readonly Mark[],
  unread: (key: string) => HeldTimes,
): Map<string, HeldTimes> {
  const whole = new Map(read.map((m) => [markKey(m), canonical(m)]))
  const held = new Map<string, HeldTimes>()
  for (const record of raw) {
    if (typeof record !== "object" || record === null) continue
    const key = markKey(record as Mark)
    if (whole.get(key) === canonical(record)) continue
    const { updated, note, noteCleared } = record as Record<string, unknown>
    const written = (note as { updated?: unknown } | null | undefined)?.updated
    const times = unread(key)
    held.set(key, {
      colour: rawTime(updated, times.colour),
      // As a note is dated everywhere: its own time, or when it went.
      note: rawTime(written ?? noteCleared, times.note),
    })
  }
  return held
}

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
  /**
   * The cloud's records this page could not read whole, by verse, with their
   * times: from a newer app, cut to our limits, dated by a clock far ahead.
   * Its own copy of such a verse is not sent, and the native side then leaves
   * the cloud's as it is, until the reader changes the verse here.
   */
  private held = new Map<string, HeldTimes>()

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
    const here = new Map(all.map((m) => [markKey(m), m]))
    this.held = heldBack(raw, cloud, (key) => {
      const mark = here.get(key)
      const was = this.held.get(key)
      // A time we can't read is as old as the copy here, so any change here
      // goes. One already made but not yet sent still does; one sent that the
      // cloud's record came back over doesn't go again, or two devices would
      // take turns for ever.
      const waiting = !!mark && !this.sent?.includes(JSON.stringify(mark))
      return was && waiting ? was : timesOf(mark)
    })
    const mine = this.sendable(all)
    this.sent = hasNewer(mine, cloud) ? undefined : JSON.stringify(mine)
    this.push(all)
  }

  private push(all: readonly Mark[]): void {
    // After the first push, nothing more until the cloud's reply is merged.
    if (this.sent !== undefined && !this.heard) return
    const mine = this.sendable(all)
    const text = JSON.stringify(mine)
    if (text === this.sent) return
    this.sent = text
    const first = !this.asked
    this.asked = true
    this.nativeChrome.syncMarks(mine, first).catch(() => {
      this.sent = undefined
      // The ask never got through: the retry asks again, reading only.
      if (first) this.asked = false
      console.error("Failed to hand the marks to iCloud")
    })
  }

  private sendable(all: readonly Mark[]): Mark[] {
    return all.filter((mark) => {
      const held = this.held.get(markKey(mark))
      if (!held) return true
      const times = timesOf(mark)
      const colour = times.colour - held.colour
      const note = times.note - held.note
      return colour >= 0 && note >= 0 && colour + note > 0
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
