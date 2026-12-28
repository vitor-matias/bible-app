import {
  afterNextRender,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  Injector,
  Input,
  inject,
  type OnChanges,
  Output,
  type SimpleChanges,
} from "@angular/core"
import { MatIconModule } from "@angular/material/icon"
import { MatTooltipModule } from "@angular/material/tooltip"
import { Router } from "@angular/router"
import {
  type CanonGroup,
  entryLabel,
  NEW_TESTAMENT_GROUPS,
  NEW_TESTAMENT_INTRO,
  OLD_TESTAMENT_GROUPS,
  OLD_TESTAMENT_INTRO,
  withIntros,
} from "../../bible-canon"
import { BookService } from "../../services/book.service"
import { StudyModeService } from "../../services/study-mode.service"
import { foldText } from "../../utils/text-search"

/**
 * What each canon group is, for someone who does not know the edition's names
 * for them ("Sapienciais" is not a word most readers use). Shown on hover and
 * read as the group's description, with the books it runs from and to.
 */
const GROUP_GLOSSES: Readonly<Record<string, string>> = {
  Pentateuco: "A Lei",
  "Livros Históricos": "A história de Israel",
  "Livros Sapienciais": "Poesia e sabedoria",
  "Livros Proféticos": "Os profetas",
  "Evangelhos e Atos": "A vida de Jesus e a Igreja nascente",
  "Cartas de São Paulo": "As cartas de Paulo às comunidades",
  "Carta aos Hebreus": "Uma carta sobre o sacerdócio de Cristo",
  "Cartas Católicas": "As cartas dirigidas a toda a Igreja",
  Apocalipse: "O último livro",
}

/** One canon group as the sidebar shows it: only the books actually served. */
type SidebarGroup = {
  name: string
  books: Book[]
}

/**
 * A row of the rail: either a group to open, or an introduction that leads a
 * testament and so stands on its own between the groups.
 */
type RailSection =
  { kind: "group"; group: SidebarGroup } | { kind: "intro"; book: Book }

/** The rail's lists, each one Tab stop (setTabStops). */
const LISTS = ".group-list, .books > .book-list, .chapter-grid"
const itemsOf = (list: Element) =>
  Array.from(list.querySelectorAll<HTMLElement>("a, button"))

/**
 * Study mode's permanent left rail: the books around the one being read, and
 * every chapter of it.
 *
 * It replaces the drawer rather than reusing the book/chapter selectors,
 * because those are built for a full-width overlay a reader dismisses — this
 * one stays on screen beside the text and has to stay narrow and quiet. It
 * opens on the group holding the current book and keeps the rest collapsed,
 * so the whole canon is one click away without 73 rows between the reader and
 * the chapter list.
 */
@Component({
  selector: "study-sidebar",
  standalone: true,
  imports: [MatIconModule, MatTooltipModule],
  templateUrl: "./study-sidebar.component.html",
  styleUrl: "./study-sidebar.component.css",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StudySidebarComponent implements OnChanges {
  @Input() books: Book[] = []
  @Input() book?: Book
  /** The book's chapters, introduction included, as the reader lists them. */
  @Input() chapters: Chapter[] = []
  @Input() selectedChapter: Chapter["number"] = 1
  /** Folded away to a strip, leaving the reading column the width. */
  @Input() collapsed = false

  @Output() selectBook = new EventEmitter<{ bookId: Book["id"] }>()
  @Output() selectChapter = new EventEmitter<{
    chapterNumber: Chapter["number"]
  }>()
  @Output() toggleCollapsed = new EventEmitter<void>()

  private readonly studyMode = inject(StudyModeService)
  private readonly cdr = inject(ChangeDetectorRef)
  private readonly router = inject(Router)
  private readonly bookService = inject(BookService)
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef)
  private readonly injector = inject(Injector)

  constructor() {
    // The grid wraps to the rail's width, so a resize moves the chapter.
    afterNextRender(
      () => {
        if (typeof ResizeObserver === "undefined") return
        const watch = new ResizeObserver(() => this.revealChapter())
        watch.observe(this.host.nativeElement)
        this.stopWatching = () => watch.disconnect()
      },
      { injector: this.injector },
    )
    inject(DestroyRef).onDestroy(() => this.stopWatching?.())
  }

  private stopWatching?: () => void

  ngAfterViewChecked(): void {
    this.setTabStops()
  }

  /**
   * Each list is one Tab stop, the arrows moving within it: the rail was over
   * a hundred stops. It is the row focused, else the one being read.
   */
  setTabStops(): void {
    const focused = this.host.nativeElement.ownerDocument.activeElement
    for (const list of this.host.nativeElement.querySelectorAll(LISTS)) {
      const items = itemsOf(list)
      const stop =
        items.find((item) => item === focused) ??
        items.find((item) => item.classList.contains("current")) ??
        items[0]
      for (const item of items) item.tabIndex = item === stop ? 0 : -1
    }
  }

  /** Up and down (by row in the chapters), Home and End, within a list. */
  onRailKey(event: KeyboardEvent): void {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const target = event.target as HTMLElement
    const list = target.closest(LISTS)
    if (!list) return
    const items = itemsOf(list)
    const at = items.indexOf(target)
    if (at === -1) return
    const grid = list.classList.contains("chapter-grid")
    const row = (by: 1 | -1) => {
      const next = items
        .slice()
        .sort((a, b) => by * (a.offsetTop - b.offsetTop))
        .find((item) => by * (item.offsetTop - target.offsetTop) > 0)
      return items
        .filter((item) => item.offsetTop === next?.offsetTop)
        .sort(
          (a, b) =>
            Math.abs(a.offsetLeft - target.offsetLeft) -
            Math.abs(b.offsetLeft - target.offsetLeft),
        )[0]
    }
    const moves: Record<string, () => HTMLElement | undefined> = {
      ArrowUp: () => (grid ? row(-1) : items[at - 1]),
      ArrowDown: () => (grid ? row(1) : items[at + 1]),
      Home: () => items[0],
      End: () => items.at(-1),
      ...(grid && {
        ArrowLeft: () => items[at - 1],
        ArrowRight: () => items[at + 1],
      }),
    }
    const move = moves[event.key]
    if (!move) return
    // The rail's keys: not the text's to scroll, or the chapter's to turn.
    event.preventDefault()
    event.stopPropagation()
    move()?.focus()
  }

  groups: SidebarGroup[] = []
  /** The rail in order: groups, with the wider introductions among them. */
  sections: RailSection[] = []
  /** What the reader has typed into the filter, if anything. */
  filter = ""
  /** Books matching the filter, flattened out of their groups. */
  matches: Book[] = []
  /** Name of the one expanded group, or "" when the reader closed them all. */
  expandedGroup = ""

  ngOnChanges(changes: SimpleChanges): void {
    if (changes["books"]) {
      this.groups = this.buildGroups()
      // An introduction loading pushes a new book list; a filter already
      // typed must be re-run against it rather than showing the old matches.
      if (this.filtering) this.onFilter(this.filter)
    }
    if (
      changes["selectedChapter"] ||
      changes["chapters"] ||
      changes["book"] ||
      changes["collapsed"]
    ) {
      afterNextRender(() => this.revealChapter(), { injector: this.injector })
    }
    // Follow the reader: navigating to another group (from a reference, the
    // search page, a deep link) opens the group they landed in. A group the
    // reader collapsed by hand stays collapsed until they move books — which
    // is why only a real change of book re-expands. The book list changes on
    // its own when an introduction loads, and that must not reopen anything.
    const bookChange = changes["book"]
    if (bookChange && bookChange.previousValue?.id !== this.book?.id) {
      const owning = this.groupOf(this.book?.id)
      if (owning) this.expandedGroup = owning
    }
  }

  /**
   * Scrolls the rail, and only the rail, so the chapter being read shows in
   * its grid: scrollIntoView would move every scrollable ancestor too, and a
   * focus() would take the reader's place.
   */
  private revealChapter(): void {
    const rail = this.host.nativeElement.querySelector<HTMLElement>("nav")
    const cell = rail?.querySelector<HTMLElement>(".chapter-cell.current")
    if (!rail || !cell) return
    const room = rail.getBoundingClientRect()
    const at = cell.getBoundingClientRect()
    // Under the sticky heads, not the rail's own top edge.
    const top =
      (rail.querySelector(".rail-head")?.getBoundingClientRect().bottom ??
        room.top) +
      (rail.querySelector<HTMLElement>(".chapters-head")?.offsetHeight ?? 0)
    if (at.top < top) rail.scrollTop -= top - at.top + 8
    else if (at.bottom > room.bottom)
      rail.scrollTop += at.bottom - room.bottom + 8
  }

  /** The key that folds the rail, or none when the keys are off. */
  get foldShortcut(): string | null {
    return this.studyMode.shortcutsEnabled() ? "l" : null
  }

  get filtering(): boolean {
    return this.filter.trim().length > 0
  }

  /** Everything the rail can open, introductions included. */
  private get reachableBooks(): Book[] {
    return this.sections.flatMap((section) =>
      section.kind === "group" ? section.group.books : [section.book],
    )
  }

  /**
   * Filtering flattens the canon: a reader typing a name wants that book,
   * not the group it happens to belong to, and having to notice which group
   * a match sits in would put the structure back in the way.
   */
  onFilter(query: string): void {
    this.filter = query
    const needle = foldText(query.trim())
    this.matches = needle
      ? this.reachableBooks.filter(
          (book) =>
            foldText(book.shortName).includes(needle) ||
            foldText(book.name).includes(needle) ||
            // What the row says: «Introdução ao Pentateuco» is found by it.
            foldText(entryLabel(book)).includes(needle),
        )
      : []
    this.cdr.detectChanges()
  }

  clearFilter(): void {
    this.onFilter("")
  }

  /** "A Lei: Génesis a Deuteronómio" — what the group is, and where it runs. */
  glossFor(group: SidebarGroup): string {
    const books = group.books.filter((book) => !book.introSlug)
    const first = books[0]
    const last = books[books.length - 1]
    const range =
      first && last && first !== last
        ? `${first.shortName} a ${last.shortName}`
        : (first?.shortName ?? "")
    const what = GROUP_GLOSSES[group.name]
    return what ? `${what}: ${range}` : range
  }

  isExpanded(group: SidebarGroup): boolean {
    return this.expandedGroup === group.name
  }

  toggleGroup(group: SidebarGroup): void {
    this.expandedGroup = this.isExpanded(group) ? "" : group.name
    // Rendered here for the same reason the study panel's tabs are: opening
    // a group is the whole interaction, with nothing following it to flush a
    // coalesced change detection pass.
    this.cdr.detectChanges()
  }

  /**
   * What a row says: the drawer's label (the canon's entryLabel), an
   * introduction naming what it introduces, a cluster's — "Cartas de João" —
   * its own name. The wider ones keep their own names, having no heading to
   * lean on.
   * Used in the filtered list too, where it is all that tells one
   * introduction from another, and what the filter matches.
   */
  entryLabel(entry: Book): string {
    return entryLabel(entry)
  }

  /** An introduction has no chapters to count. */
  chapterCountFor(entry: Book): string {
    return entry.introSlug ? "" : String(entry.chapterCount)
  }

  /**
   * Books and chapters are places, so they are links: a reader comparing two
   * books opens the second in a new tab, and as buttons these gave Cmd-click
   * and the middle button nothing to open. A plain click still goes through
   * the reader, which has things to do on the way (stopping auto-scroll).
   */
  onBookClick(book: Book, event: MouseEvent): void {
    if (StudySidebarComponent.opensElsewhere(event)) return
    event.preventDefault()
    this.selectBook.emit({ bookId: book.id })
  }

  onChapterClick(chapter: Chapter, event: MouseEvent): void {
    if (StudySidebarComponent.opensElsewhere(event)) return
    event.preventDefault()
    this.selectChapter.emit({ chapterNumber: chapter.number })
  }

  /** A click the browser should have: a new tab, a new window, a download. */
  private static opensElsewhere(event: MouseEvent): boolean {
    return (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
  }

  /** Chapter 1, except for a standalone introduction, which has none. */
  bookHref(book: Book): string {
    return this.hrefFor(book, book.introSlug ? 0 : 1)
  }

  chapterHref(chapter: Chapter): string | null {
    return this.book ? this.hrefFor(this.book, chapter.number) : null
  }

  private hrefFor(book: Book, chapter: Chapter["number"]): string {
    return this.router.serializeUrl(
      this.router.createUrlTree([
        "/",
        this.bookService.getUrlAbrv(book),
        this.bookService.getChapterUrlSegment(chapter),
      ]),
    )
  }

  /** Chapter 0 is the introduction, which has a name instead of a number. */
  chapterLabel(chapter: Chapter): string {
    return chapter.number === 0 ? "Intro" : chapter.number.toString()
  }

  chapterAriaLabel(chapter: Chapter): string {
    return chapter.number === 0 ? "Introdução" : `Capítulo ${chapter.number}`
  }

  private groupOf(bookId: Book["id"] | undefined): string | undefined {
    if (!bookId) return undefined
    return this.groups.find((group) =>
      group.books.some((book) => book.id === bookId),
    )?.name
  }

  /**
   * The canon, filtered down to the books this edition actually serves, each
   * group led by its own introduction.
   *
   * The introductions have to be listed: only a book's *shared* introduction
   * is reachable from its chapter list, so leaving them out put the ones
   * written for a group, a testament or the whole Bible out of reach in study
   * mode entirely.
   */
  private buildGroups(): SidebarGroup[] {
    const byId = new Map(this.books.map((book) => [book.id, book]))

    // The drawer's own list: each group led by its introduction, and each
    // cluster ("Cartas de João") before the books it covers. Those books have
    // introductions of their own, which would otherwise hide it. The
    // testament's leading introduction comes back as a group of no books,
    // which the filter drops: it is set apart as a section below instead.
    const build = (canon: CanonGroup[], leading: string): SidebarGroup[] =>
      withIntros(canon, leading, (id) => byId.has(id))
        .map((group) => ({
          name: group.name,
          books: group.books
            .map((id) => byId.get(id))
            .filter((book): book is Book => !!book),
        }))
        .filter((group) => group.books.length > 0)

    const oldTestament = build(OLD_TESTAMENT_GROUPS, OLD_TESTAMENT_INTRO)
    const newTestament = build(NEW_TESTAMENT_GROUPS, NEW_TESTAMENT_INTRO)

    // The two wider introductions take their place in the canon rather than
    // being gathered at the top: the whole Bible's leads everything, the New
    // Testament's leads the New Testament — where the drawer's picker puts
    // them, and where a reader looks for them.
    const asSection = (slug: string): RailSection[] => {
      const book = byId.get(slug)
      return book ? [{ kind: "intro" as const, book }] : []
    }
    this.sections = [
      ...asSection(OLD_TESTAMENT_INTRO),
      ...oldTestament.map((group) => ({ kind: "group" as const, group })),
      ...asSection(NEW_TESTAMENT_INTRO),
      ...newTestament.map((group) => ({ kind: "group" as const, group })),
    ]

    return [...oldTestament, ...newTestament]
  }
}
