import {
  type Citation,
  MARK_COLORS,
  type Mark,
  type MarkColorId,
} from "../services/marks.service"
import { passageLabel } from "./passage-label"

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
 * The website's rows: a note and a highlight with the same book, chapter and citation
 * label are one, in the place of the newer. Done on what is shown, for
 * display only: the counts, filters and the text file keep the entries apart.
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
