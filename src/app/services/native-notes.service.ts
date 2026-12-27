import {
  effect,
  Injectable,
  Injector,
  inject,
  signal,
  untracked,
} from "@angular/core"
import { toSignal } from "@angular/core/rxjs-interop"
import { Router } from "@angular/router"
import { auditTime, Subject, Subscription } from "rxjs"
import { shareableUrl } from "../config"
import {
  type ChapterVerses,
  chapterVerses,
  entriesOf,
  excerpt,
  type MyNotesEntry,
  mergedRows,
  textOf,
} from "../utils/notes-entries"
import { AnalyticsService } from "./analytics.service"
import { BibleApiService } from "./bible-api.service"
import { BookService } from "./book.service"
import { MarksService } from "./marks.service"
import { NativeChromeService } from "./native-chrome.service"
import type { NotesSheetEntry, NotesSheetState } from "./native-chrome.types"
import { NotesService, noteKept } from "./notes.service"
import { NotesBackupService } from "./notes-backup.service"
import { ToastService } from "./toast.service"
import { continueReading } from "./verse-selection.service"

/** Chapters that arrive this close together redraw the sheet once. */
const TEXTS_EVERY_MS = 250

const WARNING = "As suas notas só ficam guardadas até fechar esta página."
/** As the page says it: with something to keep, a copy is the way. */
const WARNING_ADVICE = " Use «Guardar uma cópia» já, para as não perder."

/** The sheet's row for an entry of the list. */
export function notesSheetEntry(
  entry: MyNotesEntry,
  chapters: ChapterVerses,
): NotesSheetEntry {
  const color = entry.color ?? null
  const text = textOf(entry, chapters)
  return {
    key: entry.key,
    label: entry.label,
    title: entry.title ?? null,
    note: entry.note ?? null,
    color,
    text: text ? excerpt(text) : null,
    spoken: [
      entry.label,
      color && `sublinhado a ${color.name.toLocaleLowerCase("pt")}`,
      entry.note !== undefined && "nota",
    ]
      .filter(Boolean)
      .join(", "),
  }
}

/** A verse as the marks know it: what is stored is found by these alone. */
const verseAt = (entry: MyNotesEntry, number: number): Verse => ({
  bookId: entry.bookId,
  chapterNumber: entry.chapter,
  number,
  verseLabel: String(number),
  text: [],
})

/**
 * A row as copied or shared: the verses and where they are from, as the
 * reader copies them, then the reader's note. Without the verses' text when
 * the chapter isn't loaded.
 */
// shortcut: poetry runs on in one line (textOf); keep verseLines when its line breaks matter here.
export function notesRowText(
  entry: MyNotesEntry,
  chapters: ChapterVerses,
): string {
  const query = new URLSearchParams(
    Object.entries(entry.query ?? {})
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => [name, String(value)]),
  ).toString()
  const url = new URL(
    `/${entry.link.slice(1).join("/")}${query && `?${query}`}`,
    window.location.origin,
  )
  const lines = (...parts: (string | undefined)[]) =>
    parts.filter(Boolean).join("\n")
  return [
    lines(textOf(entry, chapters), `— ${entry.label}`),
    lines(entry.title, entry.note),
    continueReading(shareableUrl(url)),
  ]
    .filter(Boolean)
    .join("\n\n")
}

/**
 * «As minhas notas» as a native sheet in the iOS and Android apps. The sheet
 * only draws the list and reports taps: the rows, their order and the wording
 * are the web's (entriesOf, mergedRows), and «Guardar uma cópia» and «Restaurar» are the page's
 * own (NotesBackupService). The sheet follows the marks while it is open.
 */
@Injectable({ providedIn: "root" })
export class NativeNotesService {
  private readonly nativeChrome = inject(NativeChromeService)
  private readonly marks = inject(MarksService)
  private readonly bookService = inject(BookService)
  private readonly backup = inject(NotesBackupService)
  private readonly api = inject(BibleApiService)
  private readonly notes = inject(NotesService)
  private readonly toast = inject(ToastService)
  private readonly analytics = inject(AnalyticsService)
  private readonly router = inject(Router)
  private readonly injector = inject(Injector)
  private readonly books = toSignal(this.bookService.books$, {
    initialValue: [] as Book[],
  })
  /** The session of the sheet on screen. */
  private session?: Subscription
  /** The last one asked for: only it answers, until it is refused. */
  private latest?: Subscription

  /**
   * Opens the sheet; false where it can't come up (the page is the way
   * instead). A request a later one replaced is not a refusal: the shell
   * answers it false too, and the page must not open over the other sheet.
   */
  open(): Promise<boolean> {
    const session = new Subscription()
    this.latest = session
    let entries: MyNotesEntry[] = []
    let shown = false
    let presented = false
    // Per session: a chapter that failed is asked for again on the next open.
    const chapters = signal<ChapterVerses>(new Map())
    const wanted = new Subject<MyNotesEntry>()
    session.add(
      wanted
        .pipe(
          chapterVerses((book, chapter) => this.api.getChapter(book, chapter)),
          auditTime(TEXTS_EVERY_MS),
        )
        .subscribe((all) => chapters.set(all)),
    )
    const rows = () =>
      mergedRows(
        entriesOf(this.marks.all(), this.books(), (book) =>
          this.bookService.getUrlAbrv(book),
        ),
      )

    const state = (): NotesSheetState => ({
      title: "As minhas notas",
      kept: noteKept(this.nativeChrome),
      warning: this.marks.unsaved()
        ? WARNING + (entries.length ? WARNING_ADVICE : "")
        : null,
      canSave: this.backup.canSave(),
      empty:
        "Ainda não há notas nem sublinhados. Toque num versículo para o sublinhar ou escrever uma nota.",
      entries: entries.map((entry) => notesSheetEntry(entry, chapters())),
    })

    const follow = effect(
      () => {
        entries = rows()
        const next = state()
        untracked(() => {
          for (const entry of entries) wanted.next(entry)
          if (shown) this.nativeChrome.updateNotes(next)
        })
      },
      { injector: this.injector },
    )
    session.add(() => follow.destroy())

    session.add(
      this.nativeChrome.actions$.subscribe((action) => {
        if (action.id !== "notes-closed" && this.latest !== session) return
        const entry =
          "key" in action
            ? entries.find((e) => e.key === action.key)
            : undefined
        switch (action.id) {
          case "notes-closed":
            if (presented) session.unsubscribe()
            break
          case "notes-open": {
            if (entry) {
              void this.router.navigate(entry.link, {
                queryParams: entry.query,
              })
            }
            break
          }
          case "notes-copy":
            if (entry) void this.copy(notesRowText(entry, chapters()))
            break
          case "notes-share":
            if (entry) {
              void this.nativeChrome.share({
                title: "Bíblia Sagrada",
                text: notesRowText(entry, chapters()),
                linkTitle: entry.label,
              })
            }
            break
          case "notes-edit":
            // Back to the list, where the reader was.
            if (entry?.noteVerse !== undefined) {
              this.notes.edit(
                verseAt(entry, entry.noteVerse),
                () => void this.open(),
              )
            }
            break
          case "notes-delete":
            if (entry) this.deleteNote(entry)
            break
          case "notes-unmark":
            if (entry) void this.unmark(entry)
            break
          case "notes-save-copy":
            void this.backup.save()
            break
          case "notes-restore":
            void this.backup.restoreText(action.text)
            break
        }
      }),
    )

    // The list as it is, for the first state.
    entries = rows()
    shown = true
    return this.nativeChrome.showNotes(state()).then((up) => {
      // Replaced while it waited: another request has the say now.
      const replaced = this.latest !== session
      presented = up
      if (up) {
        this.session?.unsubscribe()
        this.session = session
        // The marks may have changed while it came up, unheard.
        this.nativeChrome.updateNotes(state())
      } else {
        session.unsubscribe()
        if (this.latest === session) this.latest = this.session
      }
      // Refused while a sheet of ours is still up (a second tap): that one
      // stays, and the page must not open behind it.
      const staying = !!this.session && !this.session.closed
      return up || replaced || staying
    })
  }

  private async copy(text: string): Promise<void> {
    const result = await this.nativeChrome.copy(text)
    if (result === "copied") this.toast.show("Copiado")
    else if (result === "failed") this.toast.show("Não foi possível copiar")
  }

  /** «Apagar nota»: the note as stored, which the row may not say whole. */
  private deleteNote(entry: MyNotesEntry): void {
    if (entry.noteVerse === undefined) return
    const verse = verseAt(entry, entry.noteVerse)
    const note = this.marks.noteOf(verse)
    if (note) {
      this.notes.remove(verse, note.text, note.cite, note.to, note.title)
    }
  }

  /** «Tirar sublinhado», of all the row's verses, with Desfazer. */
  private async unmark(entry: MyNotesEntry): Promise<void> {
    if (!entry.color) return
    const failed = (error: unknown) => {
      console.error("Failed to change the highlight:", error)
      this.toast.show("Não foi possível guardar o sublinhado")
    }
    try {
      const change = await this.marks.setColor(
        entry.verses.map((number) => verseAt(entry, number)),
        null,
      )
      void this.analytics.track("highlight", { color: "none" })
      const done = `Sublinhado tirado de ${entry.label}`
      this.toast.showUndo(done, `${done}. Toque para desfazer.`, () => {
        this.marks.undo(change).catch(failed)
      })
    } catch (error) {
      failed(error)
    }
  }
}
