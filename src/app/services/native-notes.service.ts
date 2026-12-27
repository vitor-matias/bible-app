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
import {
  type ChapterVerses,
  chapterVerses,
  entriesOf,
  excerpt,
  type MyNotesEntry,
  mergedRows,
  textOf,
} from "../utils/notes-entries"
import { BibleApiService } from "./bible-api.service"
import { BookService } from "./book.service"
import { MarksService } from "./marks.service"
import { NativeChromeService } from "./native-chrome.service"
import type { NotesSheetEntry, NotesSheetState } from "./native-chrome.types"
import { noteKept } from "./notes.service"
import { NotesBackupService } from "./notes-backup.service"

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
        switch (action.id) {
          case "notes-closed":
            if (presented) session.unsubscribe()
            break
          case "notes-open": {
            const entry = entries.find((e) => e.key === action.key)
            if (entry) {
              void this.router.navigate(entry.link, {
                queryParams: entry.query,
              })
            }
            break
          }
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
}
