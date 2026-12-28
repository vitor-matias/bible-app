import { DOCUMENT } from "@angular/common"
import { computed, Injectable, inject } from "@angular/core"
import { toSignal } from "@angular/core/rxjs-interop"
import { isIndexBookmark } from "../pastoral-index-bookmarks"
import { AnalyticsService } from "./analytics.service"
import { BookService } from "./book.service"
import { BookmarkService } from "./bookmark.service"
import { isRibbonColor } from "./bookmark-ribbons.service"
import {
  type Citation,
  MARK_COLORS,
  MAX_NOTE,
  MAX_TITLE,
  type Mark,
  MarksService,
  type Note,
} from "./marks.service"
import { NativeChromeService } from "./native-chrome.service"
import { ToastService } from "./toast.service"

/** What a copy says it is: another JSON file is not restored. */
export const BACKUP_KIND = "org.capuchinhos.biblia/marks"
export const BACKUP_VERSION = 1
/** Far above a lifetime of notes; a bigger file is not one of ours. */
export const BACKUP_MAX_BYTES = 5_000_000
const MAX_LABEL = 200
/** A link's verse as the reader takes it: "3", "A17", "P35", "9a". */
const VERSE_REF = /^[A-Z]?\d{1,4}[a-z]?$/

/** The copy file: the marks, as stored, with what and when. */
interface BackupFile {
  kind: typeof BACKUP_KIND
  version: typeof BACKUP_VERSION
  saved: string
  marks: Mark[]
  /** Absent in older copies; older apps pass over it. */
  bookmarks?: Bookmark[]
}

/**
 * «Guardar uma cópia» and «Restaurar»: the notes, highlights and ribbons as a file
 * the reader keeps (Files, Drive, an e-mail to themselves), and back.
 * Restoring adds (MarksService.restore): nothing here is lost to a copy.
 */
@Injectable({ providedIn: "root" })
export class NotesBackupService {
  private readonly marks = inject(MarksService)
  private readonly bookmarks = inject(BookmarkService)
  private readonly books = inject(BookService)
  private readonly nativeChrome = inject(NativeChromeService)
  private readonly toast = inject(ToastService)
  private readonly document = inject(DOCUMENT)
  private readonly analytics = inject(AnalyticsService)

  private readonly ribbons = toSignal(this.bookmarks.bookmarks$, {
    initialValue: [] as Bookmark[],
  })
  /** Whether a copy would have anything in it: a note, a highlight or a ribbon. */
  readonly canSave = computed(
    () =>
      this.ribbons().length > 0 ||
      this.marks.all().some((mark) => mark.color || mark.note),
  )

  /** The file's name, by the day: "biblia-notas-2026-12-15.json". */
  fileName(now = new Date()): string {
    return `biblia-notas-${now.toISOString().slice(0, 10)}.json`
  }

  /** The copy's text. */
  serialize(now = new Date()): string {
    const file: BackupFile = {
      kind: BACKUP_KIND,
      version: BACKUP_VERSION,
      saved: now.toISOString(),
      marks: [...this.marks.all()],
      bookmarks: [...this.bookmarks.all()],
    }
    return JSON.stringify(file)
  }

  /** «Guardar uma cópia»: the share sheet in the apps, a download here. */
  async save(): Promise<void> {
    await this.bookmarks.initialized
    const name = this.fileName()
    const text = this.serialize()
    if (this.nativeChrome.enabled) {
      const shared = await this.nativeChrome.shareFile({
        name,
        text,
        mime: "application/json",
      })
      if (shared) void this.analytics.track("notes_backup", { action: "save" })
      return
    }
    this.download(name, text, "application/json")
    void this.analytics.track("notes_backup", { action: "save" })
    this.toast.show("Cópia guardada nas transferências")
  }

  /** «Guardar como texto» (the website only): what the page shows, readable anywhere. */
  saveText(text: string, now = new Date()): void {
    this.download(
      `biblia-notas-${now.toISOString().slice(0, 10)}.txt`,
      text,
      "text/plain;charset=utf-8",
    )
    void this.analytics.track("notes_backup", { action: "text" })
    this.toast.show("Texto guardado nas transferências")
  }

  private download(name: string, text: string, mime: string): void {
    const url = URL.createObjectURL(new Blob([text], { type: mime }))
    const link = this.document.createElement("a")
    link.href = url
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(url))
  }

  /** «Restaurar» from a file the reader picked: merged, and said. */
  async restore(file: File): Promise<void> {
    if (file.size > BACKUP_MAX_BYTES) {
      this.toast.show(NOT_A_COPY)
      return
    }
    let text: string
    try {
      // Moved or deleted since it was picked, or the cloud's and out of reach.
      text = await file.text()
    } catch {
      this.toast.show("Não foi possível restaurar a cópia")
      return
    }
    await this.restoreText(text)
  }

  /**
   * The text of a copy the shell picked: null where it was too big or
   * couldn't be read, which the shell can't tell the reader itself.
   */
  async restoreText(text: string | null): Promise<void> {
    if (text === null || text.length > BACKUP_MAX_BYTES) {
      this.toast.show(NOT_A_COPY)
      return
    }
    try {
      // Without the book list every mark reads as of a book this Bible lacks.
      await this.books.initializeBooks()
    } catch {
      this.toast.show("Não foi possível restaurar a cópia")
      return
    }
    const marks = this.parse(text)
    if (!marks) {
      this.toast.show(NOT_A_COPY)
      return
    }
    const file = JSON.parse(text) as { marks: unknown[]; bookmarks?: unknown }
    const ribbons = this.ribbonsIn(file.bookmarks)
    // Ribbons that didn't check out (an older colour, a clock far ahead).
    let unread = Array.isArray(file.bookmarks)
      ? file.bookmarks.length - ribbons.length
      : 0
    // Every one left out (a newer app's, a clock far ahead): not «já tinha».
    if (!marks.length && !ribbons.length && (file.marks.length || unread)) {
      this.toast.show("Não foi possível restaurar a cópia")
      return
    }
    try {
      // Left out as they didn't check out: said, not lost without a word.
      const tooLong = new Set<string>()
      const changed = await this.marks.restore(marks, tooLong)
      const unreadNotes = file.marks.length - marks.length + tooLong.size
      let added = 0
      let skipped = 0
      if (ribbons.length) {
        try {
          ;({ added, skipped } = await this.bookmarks.restore(ribbons))
        } catch (error) {
          // The notes are in already: said, with the ribbons as not.
          console.error("Failed to restore the ribbons:", error)
          unread += ribbons.length
        }
      }
      const back = [
        changed && `${changed} ${changed === 1 ? "versículo" : "versículos"}`,
        added && `${added} ${added === 1 ? "marcador" : "marcadores"}`,
      ].filter(Boolean)
      void this.analytics.track("notes_backup", { action: "restore" })
      const said = [
        back.length && `Cópia restaurada: ${back.join(" e ")}`,
        skipped &&
          `${skipped} ${skipped === 1 ? "marcador ficou" : "marcadores ficaram"} de fora: a cor ou o capítulo já estava em uso`,
        unreadNotes &&
          `${unreadNotes} ${unreadNotes === 1 ? "versículo não pôde ser restaurado" : "versículos não puderam ser restaurados"}`,
        unread &&
          `${unread} ${unread === 1 ? "marcador não pôde ser restaurado" : "marcadores não puderam ser restaurados"}`,
      ].filter(Boolean)
      this.toast.show(
        said.join(". ") ||
          "Nada a restaurar: o que está aqui é igual ou mais recente",
      )
    } catch (error) {
      console.error("Failed to restore the copy:", error)
      this.toast.show("Não foi possível restaurar a cópia")
    }
  }

  /** The ribbons in a copy, checked as its marks are; an older one has none. */
  private ribbonsIn(raw: unknown): Bookmark[] {
    if (!Array.isArray(raw)) return []
    const books = new Map(this.books.getBooks().map((b) => [b.id, b]))
    return raw.flatMap((v: unknown) => {
      if (!isObject(v)) return []
      const { bookId, chapter, color, timestamp } = v
      return typeof bookId === "string" &&
        (books.has(bookId) || isIndexBookmark(bookId)) &&
        whole(chapter, books.get(bookId)?.chapterCount ?? 200) &&
        typeof color === "string" &&
        isRibbonColor(color) &&
        time(timestamp)
        ? [{ bookId, chapter, color, timestamp }]
        : []
    })
  }

  /**
   * The marks in a copy, rebuilt field by field from what checks out, or
   * null when it isn't a copy of ours. A file can come from anywhere: no
   * field passes unchecked, and a book this Bible lacks is left out.
   */
  parse(text: string): Mark[] | null {
    let file: unknown
    try {
      file = JSON.parse(text)
    } catch {
      return null
    }
    if (
      !isObject(file) ||
      file["kind"] !== BACKUP_KIND ||
      file["version"] !== BACKUP_VERSION ||
      !Array.isArray(file["marks"])
    ) {
      return null
    }
    const known = new Set(this.books.getBooks().map((b) => b.id))
    return checkMarks(file["marks"], known)
  }
}

/**
 * The marks in untrusted input (a copy file, the iCloud store), each rebuilt
 * from what checks out; a bad one, or one of a book this Bible lacks, is
 * left out.
 */
export function checkMarks(
  raw: readonly unknown[],
  knownBookIds: ReadonlySet<string>,
): Mark[] {
  return raw
    .map((m) => mark(m))
    .filter((m): m is Mark => !!m && knownBookIds.has(m.bookId))
}

const NOT_A_COPY = "Este ficheiro não é uma cópia das suas notas"

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v)

const whole = (v: unknown, max: number): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max

/** A time a mark was changed: no earlier than 2020, no later than tomorrow. */
const time = (v: unknown): v is number =>
  typeof v === "number" &&
  v >= 1_577_836_800_000 &&
  v <= Date.now() + 86_400_000

const verseRef = (v: unknown): v is string | number =>
  (typeof v === "number" && whole(v, 9999)) ||
  (typeof v === "string" && VERSE_REF.test(v))

function citation(v: unknown): Citation | null {
  if (!isObject(v) || !isObject(v["link"])) return null
  const label = v["label"]
  const { verseStart, verseEnd } = v["link"]
  if (typeof label !== "string" || !label) return null
  if (
    !verseRef(verseStart) ||
    (verseEnd !== undefined && !verseRef(verseEnd))
  ) {
    return null
  }
  return {
    // A pick of many verses apart has a long one: cut, not a reason to lose
    // the mark.
    label:
      label.length > MAX_LABEL ? `${label.slice(0, MAX_LABEL - 1)}…` : label,
    link: verseEnd === undefined ? { verseStart } : { verseStart, verseEnd },
  }
}

function note(v: unknown): Note | null {
  if (!isObject(v)) return null
  const { text, to, updated, title } = v
  const cite = citation(v["cite"])
  if (typeof text !== "string" || !text.trim()) return null
  if (!cite || !time(updated) || (to !== undefined && !whole(to, 9999))) {
    return null
  }
  // A title that doesn't check out costs only the title, never the note.
  const heading =
    typeof title === "string" ? title.trim().slice(0, MAX_TITLE).trim() : ""
  // Cut as a new one is when written: one saved before the cap is longer.
  return {
    text: text.slice(0, MAX_NOTE),
    ...(heading ? { title: heading } : {}),
    ...(to !== undefined ? { to } : {}),
    cite,
    updated,
  }
}

/**
 * One mark, or null: a field that is there must check out, or the whole mark
 * is left out. Half a mark could do harm in a merge (a colour we don't know,
 * kept as its time alone, would take away the colour here).
 */
function mark(v: unknown): Mark | null {
  if (!isObject(v)) return null
  const { bookId, chapter, verse, color, updated, noteCleared } = v
  if (
    typeof bookId !== "string" ||
    !whole(chapter, 200) ||
    !whole(verse, 9999)
  ) {
    return null
  }
  const has = (field: string) => v[field] !== undefined
  const colour = MARK_COLORS.find((c) => c.id === color)?.id
  const cite = citation(v["colorCite"])
  const written = note(v["note"])
  if (
    (has("color") && !colour) ||
    (has("updated") && !time(updated)) ||
    (has("colorCite") && !cite) ||
    (has("note") && !written) ||
    (has("noteCleared") && !time(noteCleared)) ||
    // A colour with no time can't be merged against.
    (colour && !has("updated"))
  ) {
    return null
  }
  const next: Mark = {
    bookId,
    chapter,
    verse,
    ...(colour ? { color: colour } : {}),
    ...(time(updated) ? { updated } : {}),
    ...(colour && cite ? { colorCite: cite } : {}),
    ...(written ? { note: written } : {}),
    ...(!written && time(noteCleared) ? { noteCleared } : {}),
  }
  return next.color || next.note || next.updated || next.noteCleared
    ? next
    : null
}
