import { isPlatformBrowser } from "@angular/common"
import {
  computed,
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

  constructor() {
    // Not while prerendering: no IndexedDB, and no reader's marks.
    if (isPlatformBrowser(inject(PLATFORM_ID))) this.saving = this.load()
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
   * Resolves to the marks they had before, for an undo (restore).
   */
  setColor(
    verses: readonly Verse[],
    color: MarkColorId | null,
  ): Promise<Mark[]> {
    const keys = new Set(
      verses.map((v) => key(v.bookId, v.chapterNumber, v.number)),
    )
    const updated = Date.now()
    const added: Mark[] = color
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
    return this.save((marks) => {
      before = marks.filter((m) => keys.has(key(m.bookId, m.chapter, m.verse)))
      return [
        ...marks.filter((m) => !keys.has(key(m.bookId, m.chapter, m.verse))),
        ...added,
      ]
    }).then(() => before)
  }

  /**
   * Puts back the marks «Sem cor» took (setColor's answer), on the verses
   * that have none since: a colour picked meanwhile stays.
   */
  restore(before: readonly Mark[]): Promise<void> {
    return this.save((marks) => {
      const marked = new Set(
        marks.map((m) => key(m.bookId, m.chapter, m.verse)),
      )
      return [
        ...marks,
        ...before.filter((m) => !marked.has(key(m.bookId, m.chapter, m.verse))),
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
      })
    this.saving = saving
    return saving
  }
}
