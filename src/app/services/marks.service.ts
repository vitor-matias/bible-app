import { isPlatformBrowser } from "@angular/common"
import {
  computed,
  DestroyRef,
  Injectable,
  inject,
  PLATFORM_ID,
  signal,
} from "@angular/core"
import { DatabaseService } from "./database.service"

/**
 * A verse's highlight, by the verse as stored (Verse.number, not as printed:
 * Ester's additions number apart). Notes will join it here.
 */
export interface Mark {
  bookId: string
  chapter: number
  verse: number
  color: MarkColorId
  updated: number
}

export type MarkColorId = "yellow" | "blue" | "orange" | "purple"

/**
 * The highlight colours: four a colour-blind reader tells apart (no red
 * against green), each with an underline style of its own, which forced
 * colours and greyscale keep (verse.component.css).
 */
export const MARK_COLORS: readonly {
  id: MarkColorId
  name: string
  /** The swatch in the menus, the light theme's tint at full strength. */
  swatch: string
}[] = [
  { id: "yellow", name: "Amarelo", swatch: "#f2c200" },
  { id: "blue", name: "Azul", swatch: "#3d8bfd" },
  { id: "orange", name: "Laranja", swatch: "#f08c00" },
  { id: "purple", name: "Roxo", swatch: "#9c6ade" },
]

const key = (bookId: string, chapter: number, verse: number) =>
  `${bookId} ${chapter} ${verse}`
const markKey = (m: Mark) => key(m.bookId, m.chapter, m.verse)

/** What a setColor changed: the verses, their marks before and after. */
export interface MarkChange {
  keys: string[]
  before: Mark[]
  after: Mark[]
}

/** Tells the other tabs that the marks stored changed. */
export const MARKS_CHANNEL = "offline-bible-marks"

/**
 * The verses' highlights, kept in IndexedDB on this device only. Loaded
 * whole: a reader's few hundred marks are a small list.
 */
@Injectable({ providedIn: "root" })
export class MarksService {
  private readonly db = inject(DatabaseService)
  private readonly marks = signal<readonly Mark[]>([])
  private readonly byVerse = computed(
    () =>
      new Map(this.marks().map((m) => [key(m.bookId, m.chapter, m.verse), m])),
  )
  private saving: Promise<unknown> = Promise.resolve()

  private channel?: BroadcastChannel

  constructor() {
    // Not while prerendering: no IndexedDB, no reader's marks, and an open
    // channel would keep Node running.
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return
    this.saving = this.load()
    if (typeof BroadcastChannel === "undefined") return
    const channel = new BroadcastChannel(MARKS_CHANNEL)
    this.channel = channel
    // Another tab changed the marks: show what is stored now.
    channel.onmessage = () => {
      this.saving = this.saving.catch(() => {}).then(() => this.load())
    }
    inject(DestroyRef).onDestroy(() => channel.close())
  }

  private async load(): Promise<void> {
    try {
      this.marks.set(await this.db.getAll<Mark>("marks"))
    } catch (error) {
      console.error("Failed to load the verses' marks:", error)
    }
  }

  /** The verse's highlight colour, if it has one. */
  colorOf(verse: Pick<Verse, "bookId" | "chapterNumber" | "number">) {
    return this.byVerse().get(
      key(verse.bookId, verse.chapterNumber, verse.number),
    )?.color
  }

  /**
   * Highlights the verses in `color`, or takes their highlight away (null).
   * A verse already in that colour is left as it is, so an undo still
   * offered for it works. Resolves to what changed, for an undo.
   */
  setColor(
    verses: readonly Verse[],
    color: MarkColorId | null,
  ): Promise<MarkChange> {
    const keys = verses.map((v) => key(v.bookId, v.chapterNumber, v.number))
    const chosen = new Set(keys)
    const updated = Date.now()
    const coloured: Mark[] = color
      ? verses.map((v) => ({
          bookId: v.bookId,
          chapter: v.chapterNumber,
          verse: v.number,
          color,
          updated,
        }))
      : []
    // What they had, read in the queued save from the marks as stored: a
    // save still pending (or the first load) isn't in the signal yet, and
    // the undo restored the wrong colours or wasn't offered.
    let before: Mark[] = []
    let after: Mark[] = []
    return this.save((marks) => {
      before = marks.filter((m) => chosen.has(markKey(m)))
      const had = new Map(before.map((m) => [markKey(m), m]))
      after = coloured.map((m) => {
        const mark = had.get(markKey(m))
        return mark?.color === color ? mark : m
      })
      return [...marks.filter((m) => !chosen.has(markKey(m))), ...after]
    }).then(() => ({ keys, before, after }))
  }

  /**
   * Takes a change back (Desfazer): each verse gets the mark it had before,
   * if it is still as the change left it; a verse coloured again since
   * keeps its new colour.
   */
  undo(change: MarkChange): Promise<void> {
    return this.save((marks) => {
      const now = new Map(marks.map((m) => [markKey(m), m]))
      const left = new Map(change.after.map((m) => [markKey(m), m]))
      const undone = new Set(
        change.keys.filter((k) => {
          const current = now.get(k)
          const expected = left.get(k)
          return (
            current?.color === expected?.color &&
            current?.updated === expected?.updated
          )
        }),
      )
      return [
        ...marks.filter((m) => !undone.has(markKey(m))),
        ...change.before.filter((m) => undone.has(markKey(m))),
      ]
    })
  }

  /**
   * Applies `change` to the marks as stored, one save at a time. Without
   * IndexedDB (a private window) they are kept for this visit only.
   */
  private save(change: (marks: Mark[]) => Mark[]): Promise<void> {
    const saving = this.saving
      .catch(() => {})
      .then(async () => {
        const saved = await this.db.update<Mark>(
          "marks",
          (m) => [m.bookId, m.chapter, m.verse],
          change,
        )
        this.marks.set(saved ?? change([...this.marks()]))
        if (saved) this.channel?.postMessage("changed")
      })
    this.saving = saving
    return saving
  }
}
