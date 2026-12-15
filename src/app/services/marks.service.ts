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

/** Query parameters that open a passage: verseStart, and verseEnd for a range. */
export interface VerseLink {
  verseStart: string | number
  verseEnd?: string | number
}

/** How a list names and opens what was marked, written when it was. */
export interface Citation {
  /** "Mateus 5,3-5", as the text cites it. */
  label: string
  link: VerseLink
}

/** The reader's own note on a verse, or on a range that starts there. */
export interface Note {
  text: string
  /** The range's last verse, as stored; absent for one verse. */
  to?: number
  /** The range, for «As minhas notas». */
  cite: Citation
  updated: number
}

/**
 * What the reader marked on a verse, by the verse as stored (Verse.number,
 * not as printed: Ester's additions number apart): its highlight, its note,
 * or both. A record with neither goes.
 */
export interface Mark {
  bookId: string
  chapter: number
  verse: number
  color?: MarkColorId
  /** When the colour was given: the undo's clock, and the list's. */
  updated?: number
  /** The verses coloured together, for «As minhas notas». */
  colorCite?: Citation
  note?: Note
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

/** The colour fields of a mark, which setColor and undo change, and only they. */
type Colour = Pick<Mark, "color" | "updated" | "colorCite">

/** A mark with its colour replaced, or dropped when nothing is left. */
function withColour(mark: Mark, colour: Colour): Mark | null {
  const { color: _c, updated: _u, colorCite: _cc, ...rest } = mark
  const next: Mark = colour.color ? { ...rest, ...colour } : rest
  return next.color || next.note ? next : null
}

/**
 * The marks left of the runs that `chosen` takes verses out of, each cited
 * again for the verses that stay together.
 */
function runsLeft(
  marks: readonly Mark[],
  chosen: ReadonlySet<string>,
  cite: (verses: number[]) => Citation | undefined,
): Mark[] {
  const run = (m: Mark) =>
    m.color && m.colorCite
      ? `${m.bookId} ${m.chapter} ${m.color} ${m.colorCite.label}`
      : undefined
  const cut = new Set(marks.filter((m) => chosen.has(markKey(m))).map(run))
  cut.delete(undefined)
  const left = new Map<string, Mark[]>()
  for (const mark of marks) {
    const id = run(mark)
    if (!id || !cut.has(id) || chosen.has(markKey(mark))) continue
    left.set(id, [...(left.get(id) ?? []), mark])
  }
  return [...left.values()].flatMap((verses) => {
    const colorCite = cite(verses.map((m) => m.verse))
    return colorCite ? verses.map((m) => ({ ...m, colorCite })) : []
  })
}

/**
 * The verses' highlights and notes, kept in IndexedDB on this device only.
 * Loaded whole: a reader's few hundred marks are a small list.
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

  /** Everything marked, for «As minhas notas». */
  readonly all = this.marks.asReadonly()

  /** The colour given last, or yellow: for a highlight with no menu of them. */
  lastColor(): MarkColorId {
    let last: Mark | undefined
    for (const mark of this.marks()) {
      if (mark.color && (mark.updated ?? 0) > (last?.updated ?? -1)) last = mark
    }
    return last?.color ?? "yellow"
  }

  /** The note that starts at this verse, if any. */
  noteOf(verse: Pick<Verse, "bookId" | "chapterNumber" | "number">) {
    return this.byVerse().get(
      key(verse.bookId, verse.chapterNumber, verse.number),
    )?.note
  }

  /**
   * Highlights the verses in `color`, or takes their highlight away (null).
   * Only the colour: a verse's note stays. One already in that colour keeps
   * its time, so an undo still offered for it works. Resolves to what
   * changed, for an undo.
   *
   * `citeRest` cites the verses of a run that is cut (4 out of 3-5) and keep
   * their colour: they were still listed as the whole run, 4 included.
   */
  setColor(
    verses: readonly Verse[],
    color: MarkColorId | null,
    cite?: Citation,
    citeRest?: (verses: number[]) => Citation | undefined,
  ): Promise<MarkChange> {
    const keys = verses.map((v) => key(v.bookId, v.chapterNumber, v.number))
    const chosen = new Set(keys)
    const updated = Date.now()
    const colour: Colour = color ? { color, updated, colorCite: cite } : {}
    // What they had, read in the queued save from the marks as stored: a
    // save still pending (or the first load) isn't in the signal yet, and
    // the undo restored the wrong colours or wasn't offered.
    let before: Mark[] = []
    let after: Mark[] = []
    let rest: Mark[] = []
    return this.save((marks) => {
      const now = new Map(marks.map((m) => [markKey(m), m]))
      before = marks.filter((m) => chosen.has(markKey(m)))
      // The colour they all have already: cited anew, part of a run would be
      // listed apart from the rest of it.
      if (color && keys.every((k) => now.get(k)?.color === color)) {
        after = before
        return [...marks]
      }
      after = verses
        .map((v) => {
          const mark: Mark = now.get(
            key(v.bookId, v.chapterNumber, v.number),
          ) ?? {
            bookId: v.bookId,
            chapter: v.chapterNumber,
            verse: v.number,
          }
          return withColour(
            mark,
            color && mark.color === color
              ? { ...colour, updated: mark.updated }
              : colour,
          )
        })
        .filter((m): m is Mark => !!m)
      rest = citeRest ? runsLeft(marks, chosen, citeRest) : []
      const left = new Map(rest.map((m) => [markKey(m), m]))
      before.push(...marks.filter((m) => left.has(markKey(m))))
      after.push(...rest)
      return [
        ...marks.filter(
          (m) => !chosen.has(markKey(m)) && !left.has(markKey(m)),
        ),
        ...after,
      ]
    }).then(() => ({ keys: [...keys, ...rest.map(markKey)], before, after }))
  }

  /**
   * Takes a colour change back (Desfazer): each verse gets the colour it had
   * before, if it is still as the change left it; a verse coloured again
   * since keeps its new colour. Notes are left as they are.
   */
  undo(change: MarkChange): Promise<void> {
    return this.saveVoid((marks) => {
      const now = new Map(marks.map((m) => [markKey(m), m]))
      const left = new Map(change.after.map((m) => [markKey(m), m]))
      const was = new Map(change.before.map((m) => [markKey(m), m]))
      const undone = change.keys.filter((k) => {
        const current = now.get(k)
        const expected = left.get(k)
        return (
          current?.color === expected?.color &&
          current?.updated === expected?.updated
        )
      })
      const restored = undone
        .map((k) => {
          const before = was.get(k)
          const current = now.get(k) ?? before
          if (!current) return null
          // With no mark left, a note the verse had then was deleted since.
          const { note: _n, ...bare } = current
          const base: Mark = now.has(k) ? current : bare
          return withColour(base, {
            color: before?.color,
            updated: before?.updated,
            colorCite: before?.colorCite,
          })
        })
        .filter((m): m is Mark => !!m)
      const gone = new Set(undone)
      return [...marks.filter((m) => !gone.has(markKey(m))), ...restored]
    })
  }

  /**
   * Writes the note that starts at `from` (to verse `to`, stored number, for
   * a range), or takes
   * it away (empty text). Only the note: the verse's colour stays. Resolves
   * to whether it is kept on this device (false: for this visit only, as a
   * private window has no IndexedDB).
   */
  setNote(
    from: Verse,
    text: string,
    cite: Citation,
    to?: number,
  ): Promise<boolean> {
    return this.writeNote(from, text, cite, to)
  }

  /**
   * Desfazer: a note taken away goes back, unless the verse has a note again.
   * That one was written since, and an undo must not take it.
   */
  putNoteBack(
    from: Verse,
    text: string,
    cite: Citation,
    to?: number,
  ): Promise<boolean> {
    return this.writeNote(from, text, cite, to, true)
  }

  private writeNote(
    from: Verse,
    text: string,
    cite: Citation,
    to: number | undefined,
    onlyIfNone = false,
  ): Promise<boolean> {
    const k = key(from.bookId, from.chapterNumber, from.number)
    const note: Note | undefined = text.trim()
      ? {
          text,
          ...(to !== undefined && to !== from.number ? { to } : {}),
          cite,
          updated: Date.now(),
        }
      : undefined
    return this.save((marks) => {
      const current = marks.find((m) => markKey(m) === k) ?? {
        bookId: from.bookId,
        chapter: from.chapterNumber,
        verse: from.number,
      }
      if (current.note && onlyIfNone) return marks
      const { note: _n, ...rest } = current
      const next: Mark = note ? { ...rest, note } : rest
      return [
        ...marks.filter((m) => markKey(m) !== k),
        ...(next.color || next.note ? [next] : []),
      ]
    })
  }

  /**
   * Applies `change` to the marks as stored, one save at a time. Without
   * IndexedDB (a private window) they are kept for this visit only.
   */
  private saveVoid(change: (marks: Mark[]) => Mark[]): Promise<void> {
    return this.save(change).then(() => {})
  }

  private save(change: (marks: Mark[]) => Mark[]): Promise<boolean> {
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
        return saved !== null
      })
    this.saving = saving
    return saving
  }
}
