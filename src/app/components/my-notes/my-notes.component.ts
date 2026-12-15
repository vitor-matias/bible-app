import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  type OnDestroy,
  type OnInit,
} from "@angular/core"
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop"
import { MatButtonModule } from "@angular/material/button"
import { MatIconModule } from "@angular/material/icon"
import { MatToolbarModule } from "@angular/material/toolbar"
import { Router, RouterLink } from "@angular/router"
import { BookService } from "../../services/book.service"
import {
  type Citation,
  MARK_COLORS,
  type Mark,
  type MarkColorId,
  MarksService,
} from "../../services/marks.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import { noteKept } from "../../services/notes.service"
import { NotesBackupService } from "../../services/notes-backup.service"
import { SeoService } from "../../services/seo.service"
import { ThemeService } from "../../services/theme.service"
import { clickIfMouse } from "../../utils/pointer-hint"

/** One line of the list: a note, or verses coloured together. */
export interface MyNotesEntry {
  key: string
  label: string
  link: string[]
  query: Citation["link"]
  updated: number
  note?: string
  color?: { id: MarkColorId; name: string; swatch: string }
}

/**
 * «As minhas notas»: the reader's notes and highlights, newest first, each
 * opening its verses. They are kept on this device only, which it says.
 */
@Component({
  selector: "my-notes",
  imports: [RouterLink, MatToolbarModule, MatButtonModule, MatIconModule],
  templateUrl: "./my-notes.component.html",
  styleUrls: [
    "../book-index/book-index.component.css",
    "./my-notes.component.css",
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MyNotesComponent implements OnInit, OnDestroy {
  private readonly marks = inject(MarksService)
  private readonly bookService = inject(BookService)
  private readonly nativeChrome = inject(NativeChromeService)
  private readonly seo = inject(SeoService)
  private readonly theme = inject(ThemeService)
  private readonly router = inject(Router)
  private readonly destroyRef = inject(DestroyRef)
  readonly native = this.nativeChrome.enabled
  /** The apps are touch: only the website says «Clique» to a mouse. */
  readonly emptyHint = (() => {
    const hint = "Toque num versículo para o sublinhar ou escrever uma nota."
    return this.native ? hint : clickIfMouse(hint)
  })()
  readonly backup = inject(NotesBackupService)
  readonly kept = noteKept(this.nativeChrome)
  private readonly books = toSignal(this.bookService.books$, {
    initialValue: [] as Book[],
  })

  readonly entries = computed(() =>
    entriesOf(this.marks.all(), this.books(), (book) =>
      this.bookService.getUrlAbrv(book),
    ),
  )

  ngOnInit(): void {
    this.seo.updateForMyNotes()
    if (!this.native) return
    this.nativeChrome.show({
      mode: "page",
      themeMode: this.theme.currentMode,
      title: "As minhas notas",
      search: true,
    })
    this.nativeChrome.actions$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ id }) => {
        if (id === "back") void this.router.navigate(["/"])
        if (id === "search") void this.router.navigate(["/search"])
      })
  }

  /** «Restaurar»: the file picked, then the field let go for the next. */
  async restore(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ""
    if (file) await this.backup.restore(file)
  }

  ngOnDestroy(): void {
    if (this.native) this.nativeChrome.hide()
  }
}

/**
 * The list, newest first: each note, and each run of verses coloured
 * together (one line, as cited when coloured). A colour from before the
 * citation was kept falls back to its verse, as stored.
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
      entries.set(`note ${place} ${mark.verse}`, {
        key: `note ${place} ${mark.verse}`,
        label: mark.note.cite.label,
        link,
        query: mark.note.cite.link,
        updated: mark.note.updated,
        note: mark.note.text,
      })
    }
    const color = MARK_COLORS.find((c) => c.id === mark.color)
    if (!color) continue
    const cite = mark.colorCite ?? {
      label: `${book.shortName} ${mark.chapter},${mark.verse}`,
      link: { verseStart: mark.verse },
    }
    const key = `color ${place} ${color.id} ${cite.label}`
    const updated = mark.updated ?? 0
    const seen = entries.get(key)
    if (!seen || seen.updated < updated) {
      entries.set(key, {
        key,
        label: cite.label,
        link,
        query: cite.link,
        updated,
        color,
      })
    }
  }
  return [...entries.values()].sort((a, b) => b.updated - a.updated)
}
