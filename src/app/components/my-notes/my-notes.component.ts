import { DOCUMENT } from "@angular/common"
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  type ElementRef,
  effect,
  inject,
  type OnDestroy,
  type OnInit,
  signal,
  viewChild,
} from "@angular/core"
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop"
import { MatButtonModule } from "@angular/material/button"
import { MatIconModule } from "@angular/material/icon"
import { MatMenuModule } from "@angular/material/menu"
import { MatToolbarModule } from "@angular/material/toolbar"
import { Router, RouterLink } from "@angular/router"
import { Subject } from "rxjs"
import { BibleApiService } from "../../services/bible-api.service"
import { BookService } from "../../services/book.service"
import { MARK_COLORS, MarksService } from "../../services/marks.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import { noteKept } from "../../services/notes.service"
import { NotesBackupService } from "../../services/notes-backup.service"
import { SeoService } from "../../services/seo.service"
import { ThemeService } from "../../services/theme.service"
import {
  CHAPTERS_AT_ONCE,
  type ChapterVerses,
  chapterVerses,
  entriesOf,
  type MyNotesEntry,
  mergedRows,
  noteKey,
  settled,
  textOf,
} from "../../utils/notes-entries"
import { BIBLE_RIGHTS, notesText } from "../../utils/notes-text"
import { clickIfMouse } from "../../utils/pointer-hint"
import { foldText, indexOfWord, searchWords } from "../../utils/text-search"

/** From this many entries the website offers search and filters. */
export const FILTER_FROM = 5

export { CHAPTERS_AT_ONCE, entriesOf, type MyNotesEntry }

/**
 * «As minhas notas»: the reader's notes and highlights, newest first, each
 * opening its verses. They are kept on this device only, which it says.
 */
@Component({
  selector: "my-notes",
  imports: [
    RouterLink,
    MatToolbarModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
  ],
  templateUrl: "./my-notes.component.html",
  styleUrls: [
    "../book-index/book-index.component.css",
    "./my-notes.component.css",
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MyNotesComponent implements OnInit, OnDestroy {
  private readonly marks = inject(MarksService)
  private readonly api = inject(BibleApiService)
  private readonly bookService = inject(BookService)
  private readonly nativeChrome = inject(NativeChromeService)
  private readonly seo = inject(SeoService)
  private readonly theme = inject(ThemeService)
  private readonly router = inject(Router)
  private readonly document = inject(DOCUMENT)
  private readonly destroyRef = inject(DestroyRef)
  readonly native = this.nativeChrome.enabled
  /** The apps are touch: only the website says «Clique» to a mouse. */
  readonly emptyHint = (() => {
    const hint = "Toque num versículo para o sublinhar ou escrever uma nota."
    return this.native ? hint : clickIfMouse(hint)
  })()
  readonly backup = inject(NotesBackupService)
  readonly kept = noteKept(this.nativeChrome)
  /** True when a save was kept for this visit only. */
  readonly unsaved = this.marks.unsaved
  private readonly books = toSignal(this.bookService.books$, {
    initialValue: [] as Book[],
  })

  readonly entries = computed(() =>
    entriesOf(this.marks.all(), this.books(), (book) =>
      this.bookService.getUrlAbrv(book),
    ),
  )

  /** What the reader typed, and the choices of «Mostrar» and «Livro» ("" is all). */
  readonly query = signal("")
  /** What of it is looked for: "?" alone has no word, and filters nothing. */
  private readonly words = computed(() => searchWords(this.query(), true))
  private readonly kind = signal<string | null>(null)
  private readonly bookChoice = signal("")
  private readonly search = viewChild<ElementRef<HTMLInputElement>>("search")

  /** The website's search and filters, once there is a handful to filter. */
  readonly filtering = computed(
    () => !this.native && this.entries().length >= FILTER_FROM,
  )

  /** «Tudo» by default: notes and highlights together, as the page was. */
  readonly kindValue = computed(() => this.kind() ?? "all")
  readonly bookValue = computed(() =>
    this.bookOptions().some((b) => b.id === this.bookChoice())
      ? this.bookChoice()
      : "",
  )
  readonly active = computed(
    () =>
      !!this.words().length ||
      !!this.bookChoice() ||
      (this.kind() ?? "all") !== "all",
  )

  readonly kindOptions = computed(() => {
    const entries = this.entries()
    const options = [
      { value: "all", label: "Tudo", count: entries.length },
      {
        value: "notes",
        label: "Notas",
        count: entries.filter((e) => !e.color).length,
      },
      {
        value: "highlights",
        label: "Sublinhados",
        count: entries.filter((e) => e.color).length,
      },
      ...MARK_COLORS.map((c) => ({
        value: c.id as string,
        label: c.name,
        count: entries.filter((e) => e.color?.id === c.id).length,
      })),
    ]
    return options.filter((o) => o.count || o.value === this.kindValue())
  })

  readonly bookOptions = computed(() => {
    const ids = new Set(this.entries().map((e) => e.bookId))
    return this.books()
      .filter((b) => ids.has(b.id))
      .map((b) => ({ id: b.id, name: b.shortName }))
  })

  /** The list as shown: all of it on a short list and in the apps. */
  readonly shown = computed(() => {
    if (!this.filtering()) return this.entries()
    const kind = this.kindValue()
    const book = this.bookValue()
    const words = this.words()
    const noteHits = new Set(
      words.length
        ? this.marks.searchNotes(this.query()).map((m) => noteKey(m))
        : [],
    )
    return this.entries().filter((e) => {
      if (kind === "notes" && e.color) return false
      if (kind === "highlights" && !e.color) return false
      if (MARK_COLORS.some((c) => c.id === kind) && e.color?.id !== kind) {
        return false
      }
      if (book && e.bookId !== book) return false
      if (!words.length) return true
      if (!e.color) return noteHits.has(e.key)
      const folded = foldText(e.label)
      return words.every((w) => indexOfWord(folded, w) >= 0)
    })
  })

  /** What the list shows: on the website a note and a highlight of one passage are one row. */
  readonly rows = computed(() =>
    this.native ? this.shown() : mergedRows(this.shown()),
  )

  /** The verses of the chapters the rows are in. */
  private readonly chapters = signal<ChapterVerses>(new Map())
  /** What to print or save as text, with the verses' own text: not before it loads. */
  protected readonly printable = computed(() => {
    const shown = this.shown()
    return (
      shown.length > 0 && shown.every((row) => settled(row, this.chapters()))
    )
  })
  private readonly wanted = new Subject<
    Pick<MyNotesEntry, "bookId" | "chapter">
  >()

  /** "5 notas e 3 sublinhados", of what is shown. */
  readonly count = computed(() => {
    const shown = this.shown()
    const highlights = shown.filter((e) => e.color).length
    const notes = shown.length - highlights
    const parts = [
      notes && `${notes} ${notes === 1 ? "nota" : "notas"}`,
      highlights &&
        `${highlights} ${highlights === 1 ? "sublinhado" : "sublinhados"}`,
    ].filter(Boolean)
    return parts.join(" e ") || "Nada encontrado"
  })

  /** What the filters leave out, in one line; empty when none is on. */
  readonly filterLine = computed(() => {
    if (!this.filtering() || !this.active()) return ""
    const kind = this.kindValue()
    const color = MARK_COLORS.find((c) => c.id === kind)
    const parts = [
      this.bookOptions().find((b) => b.id === this.bookValue())?.name,
      color
        ? `sublinhados a ${color.name.toLocaleLowerCase("pt")}`
        : kind === "notes" || kind === "highlights"
          ? kind === "notes"
            ? "notas"
            : "sublinhados"
          : undefined,
      this.words().length ? `com "${this.query().trim()}"` : undefined,
    ].filter(Boolean)
    return `Só: ${parts.join(", ")}`
  })

  /** The count as the screen reader hears it: after typing pauses. */
  readonly said = signal("")

  constructor() {
    if (!this.native) this.loadVerses()
    // A book whose entries are all gone is no filter any more.
    effect(() => {
      if (this.bookChoice() && !this.bookValue()) this.bookChoice.set("")
    })
    effect((onCleanup) => {
      const count = this.count()
      const timer = setTimeout(
        () => this.said.set(count),
        this.said() ? 600 : 0,
      )
      onCleanup(() => clearTimeout(timer))
    })
  }

  /** The verses the rows show come from the chapters, cache first, a few at a time. */
  private loadVerses(): void {
    this.wanted
      .pipe(
        chapterVerses((book, chapter) => this.api.getChapter(book, chapter)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((all) => this.chapters.set(all))
    effect(() => {
      for (const row of this.rows()) this.wanted.next(row)
    })
  }

  protected readonly bibleRights = BIBLE_RIGHTS

  textOf(row: MyNotesEntry): string {
    return textOf(row, this.chapters())
  }

  setKind(value: string): void {
    this.kind.set(value)
  }

  setBook(value: string): void {
    this.bookChoice.set(value)
  }

  /** «Limpar filtros»: the button goes, so the field takes the focus. */
  clear(): void {
    this.query.set("")
    this.bookChoice.set("")
    this.kind.set(null)
    this.search()?.nativeElement.focus()
  }

  print(): void {
    this.document.defaultView?.print()
  }

  saveText(): void {
    this.backup.saveText(
      notesText(
        this.shown().map((e) => ({
          label: e.label,
          title: e.title,
          note: e.note,
          colorName: e.color?.name,
          verses: this.textOf(e),
        })),
        this.count(),
        this.filterLine(),
      ),
    )
  }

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
