import {
  catchError,
  distinct,
  map,
  mergeMap,
  type Observable,
  type OperatorFunction,
  of,
  pipe,
  scan,
  take,
} from "rxjs"
import {
  type Citation,
  MARK_COLORS,
  type Mark,
  type MarkColorId,
} from "../services/marks.service"
import { passageLabel } from "./passage-label"
import { verseText } from "./text-search"

/** Chapters asked for at once, for the verses the rows show. */
export const CHAPTERS_AT_ONCE = 4

/** The verses of each chapter loaded, by "book chapter". */
export type ChapterVerses = ReadonlyMap<string, ReadonlyMap<number, string>>

type Place = Pick<MyNotesEntry, "bookId" | "chapter">
const placeOf = ({ bookId, chapter }: Place) => `${bookId} ${chapter}`

/**
 * Loads the chapters of the rows that come in, once each and a few at a time,
 * and gives all loaded so far. One that fails has no verses, with nothing said.
 */
export function chapterVerses(
  getChapter: (book: string, chapter: number) => Observable<Chapter>,
): OperatorFunction<Place, ChapterVerses> {
  return pipe(
    distinct(placeOf),
    mergeMap(
      (place) =>
        getChapter(place.bookId, place.chapter).pipe(
          take(1),
          map((loaded) => ({
            key: placeOf(place),
            verses: new Map(
              (loaded.verses ?? []).map((v) => [v.number, verseText(v)]),
            ),
          })),
          catchError(() => of({ key: placeOf(place), verses: new Map() })),
        ),
      CHAPTERS_AT_ONCE,
    ),
    scan(
      (all: ChapterVerses, { key, verses }) => new Map(all).set(key, verses),
      new Map(),
    ),
  )
}

/** Whether a row's chapter has come, or failed to. */
export const settled = (row: Place, chapters: ChapterVerses): boolean =>
  chapters.has(placeOf(row))

/** The verses of a row as the chapter has them; none while it loads or if it failed. */
export function textOf(
  row: Place & Pick<MyNotesEntry, "verses">,
  chapters: ChapterVerses,
): string {
  const verses = chapters.get(placeOf(row))
  return [...new Set(row.verses)]
    .sort((a, b) => a - b)
    .map((number) => verses?.get(number))
    .filter(Boolean)
    .join(" ")
}

/** No more of a text than two lines can show, cut at a word. */
export function excerpt(text: string, max = 200): string {
  if (text.length <= max) return text
  const space = text.lastIndexOf(" ", max)
  return `${text.slice(0, space > 0 ? space : max).replace(/[,;:]$/, "")}…`
}

/** One line of the list: a note, or verses coloured together. */
export interface MyNotesEntry {
  key: string
  bookId: string
  chapter: number
  /** The verses as stored (Verse.number), which the printed label may not be. */
  verses: number[]
  label: string
  link: string[]
  query?: Citation["link"]
  updated: number
  /** The verse the note is kept under: a merged row's `verses` are the colour's. */
  noteVerse?: number
  note?: string
  title?: string
  color?: { id: MarkColorId; name: string; swatch: string }
}

/**
 * The list, newest first: each note, and each run of verses coloured
 * together (one line, as cited when coloured). A colour from before the
 * citation was kept is listed under its chapter: the verse as stored is not
 * its printed number (Sir 1, Ester, Zc 3), and would name another.
 */
export function entriesOf(
  marks: readonly Mark[],
  books: readonly Book[],
  urlAbrv: (book: Book) => string,
): MyNotesEntry[] {
  const byId = new Map(books.map((book) => [book.id, book]))
  const entries = new Map<string, MyNotesEntry>()
  for (const mark of marks) {
    const book = byId.get(mark.bookId)
    if (!book) continue
    const link = ["/", urlAbrv(book), String(mark.chapter)]
    const place = `${mark.bookId} ${mark.chapter}`
    if (mark.note) {
      entries.set(noteKey(mark), {
        key: noteKey(mark),
        bookId: mark.bookId,
        chapter: mark.chapter,
        verses: range(mark.verse, mark.note.to),
        label: mark.note.cite.label,
        link,
        query: mark.note.cite.link,
        updated: mark.note.updated,
        noteVerse: mark.verse,
        note: mark.note.text,
        ...(mark.note.title ? { title: mark.note.title } : {}),
      })
    }
    const color = MARK_COLORS.find((c) => c.id === mark.color)
    if (!color) continue
    const label = mark.colorCite?.label ?? passageLabel(book, mark.chapter)
    const key = `color ${place} ${color.id} ${label}`
    const updated = mark.updated ?? 0
    const seen = entries.get(key)
    const verses = [...(seen?.verses ?? []), mark.verse]
    if (seen) seen.verses = verses
    if (!seen || seen.updated < updated) {
      entries.set(key, {
        key,
        bookId: mark.bookId,
        chapter: mark.chapter,
        verses,
        label,
        link,
        query: mark.colorCite?.link,
        updated,
        color,
      })
    }
  }
  return [...entries.values()].sort((a, b) => b.updated - a.updated)
}

/** The stored verses from one to another, a single one when there is no end. */
const range = (from: number, to = from) =>
  Array.from(
    { length: Math.max(0, Math.min(to, from + 200) - from) + 1 },
    (_, i) => from + i,
  )

/**
 * The rows, on the website and in the apps' sheet: a note and a highlight with
 * the same book, chapter and citation label are one, in the place of the newer.
 * Done on what is shown, for display only: the counts, filters and the text file keep the entries apart.
 */
export function mergedRows(entries: readonly MyNotesEntry[]): MyNotesEntry[] {
  const rows: MyNotesEntry[] = []
  // The row of each passage that still lacks its other kind.
  const open = new Map<string, number>()
  for (const entry of entries) {
    const id = `${entry.bookId} ${entry.chapter} ${entry.label}`
    const at = open.get(id)
    const row = at === undefined ? undefined : rows[at]
    if (row && at !== undefined && !row.color !== !entry.color) {
      const [note, color] = entry.color ? [row, entry] : [entry, row]
      rows[at] = {
        ...row,
        color: color.color,
        note: note.note,
        noteVerse: note.noteVerse,
        ...(note.title ? { title: note.title } : {}),
        verses: color.verses,
      }
      open.delete(id)
    } else {
      open.set(id, rows.push(entry) - 1)
    }
  }
  return rows
}

/** A note's key in the list, which the search's results are matched by. */
export const noteKey = (mark: Mark) =>
  `note ${mark.bookId} ${mark.chapter} ${mark.verse}`
