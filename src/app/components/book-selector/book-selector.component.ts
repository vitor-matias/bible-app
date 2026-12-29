import { FlatTreeControl } from "@angular/cdk/tree"
import {
  AfterViewInit,
  afterNextRender,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Injector,
  inject,
  input,
  OnChanges,
  output,
  SimpleChanges,
} from "@angular/core"
import { MatButtonModule } from "@angular/material/button"
import { MatIconModule } from "@angular/material/icon"
import { MatListModule } from "@angular/material/list"
import {
  MatTreeFlatDataSource,
  MatTreeFlattener,
  MatTreeModule,
} from "@angular/material/tree"
import {
  type CanonGroup,
  entryLabel,
  NEW_TESTAMENT_GROUPS,
  NEW_TESTAMENT_INTRO,
  OLD_TESTAMENT_GROUPS,
  OLD_TESTAMENT_INTRO,
  PASTORAL_INDEX_BOOK,
  PASTORAL_INDEX_GROUP,
  withIntros,
} from "../../bible-canon"
import { BookService } from "../../services/book.service"
import { scrollOnDrawerOpen } from "../../utils/drawer-scroll"

interface BookNode {
  name: string
  books?: BookNode[] | string[]
  /** Present on canon groups that have a standalone introduction. */
  introSlug?: string
}

interface ExampleFlatNode {
  expandable: boolean
  name: string
  level: number
}

@Component({
  selector: "book-selector",
  imports: [MatListModule, MatTreeModule, MatIconModule, MatButtonModule],
  templateUrl: "./book-selector.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: "./book-selector.component.css",
})
export class BookSelectorComponent implements AfterViewInit, OnChanges {
  private elementRef = inject(ElementRef)

  private _transformer = (node: BookNode | string, level: number) => {
    return {
      expandable:
        typeof node !== "string" && !!node.books && node.books.length > 0,
      name: typeof node !== "string" ? node.name : node,
      level: level,
    }
  }

  ntTreeControl = new FlatTreeControl<ExampleFlatNode>(
    (node) => node.level,
    (node) => node.expandable,
  )

  otTreeControl = new FlatTreeControl<ExampleFlatNode>(
    (node) => node.level,
    (node) => node.expandable,
  )

  otTreeFlattener = new MatTreeFlattener(
    this._transformer,
    (node) => node.level,
    (node) => node.expandable,
    (node) => (typeof node !== "string" ? node.books : null),
  )

  ntTreeFlattener = new MatTreeFlattener(
    this._transformer,
    (node) => node.level,
    (node) => node.expandable,
    (node) => (typeof node !== "string" ? node.books : null),
  )

  otDataSource = new MatTreeFlatDataSource(
    this.otTreeControl,
    this.otTreeFlattener,
  )
  ntDataSource = new MatTreeFlatDataSource(
    this.ntTreeControl,
    this.ntTreeFlattener,
  )

  private injector = inject(Injector)
  private readonly cdr = inject(ChangeDetectorRef)

  /** In the reader's drawer, which scrolls to the book each time it opens. */
  private inDrawer = scrollOnDrawerOpen(() => this.onDrawerOpen())

  /**
   * The whole list each time the drawer opens, at the book being read: the
   * filter typed last time ("Sabed") would otherwise still hide the rest.
   */
  private onDrawerOpen(): void {
    if (!this.filterQuery) {
      this.scrollToSelectedBook()
      return
    }
    this.filterBooks("")
    this.cdr.markForCheck()
    // The book may have been filtered out: it is there once drawn again.
    afterNextRender(() => this.scrollToSelectedBook(), {
      injector: this.injector,
    })
  }

  constructor() {
    this.filterBooks("")
    // The tree's keys took Alt+←/→ (the browser's Back and Forward) and the
    // ⌘/Ctrl+arrows: keep them from it, in the capture phase, before it acts.
    this.elementRef.nativeElement.addEventListener?.(
      "keydown",
      (event: KeyboardEvent) => {
        if (event.altKey || event.ctrlKey || event.metaKey) {
          event.stopPropagation()
        }
      },
      true,
    )
  }

  hasChild = (_: number, node: ExampleFlatNode) => node.expandable

  oldTestament: CanonGroup[] = OLD_TESTAMENT_GROUPS

  /** A childless node renders through the leaf template: see withIntros. */
  private withIntros(groups: CanonGroup[], leading: string): CanonGroup[] {
    return withIntros(groups, leading, (bookId) => !!this.getBook(bookId))
  }

  newTestament: CanonGroup[] = [...NEW_TESTAMENT_GROUPS, PASTORAL_INDEX_GROUP]

  filterQuery = ""

  /** Rebuilds both trees; intros arrive after the books, so this re-runs. */
  filterBooks(query: string): void {
    this.filterQuery = query
    const q = this.normalizeSearchValue(query)
    // As the search reads names: "I Coríntios", "1cor", "Sl", "Tobias".
    const compact = (name: string) =>
      this.normalizeSearchValue(name)
        .replace(/^i{1,3}(?= )/, (numeral) => `${numeral.length}`)
        .replace(/[\s\ufeff]/g, "")
    const start = compact(query)

    const matchesBook = (bookId: string): boolean => {
      const book = this.getBook(bookId)
      return (
        !!book &&
        ([book.shortName, book.abrv, ...BookService.otherNamesOf(book.id)].some(
          (name) => compact(name).startsWith(start),
        ) ||
          this.normalizeSearchValue(book.shortName).includes(q) ||
          this.normalizeSearchValue(book.name).includes(q) ||
          this.normalizeSearchValue(entryLabel(book)).includes(q))
      )
    }

    const filterGroup = (groups: CanonGroup[]): CanonGroup[] => {
      if (!q) return groups
      return (
        groups
          .map((group) => ({
            ...group,
            books: (group.books as string[]).filter(matchesBook),
          }))
          // Ungrouped introductions are childless, so match them by name.
          .filter((group) => group.books.length > 0 || matchesBook(group.name))
      )
    }

    this.otDataSource.data = filterGroup(
      this.withIntros(this.oldTestament, OLD_TESTAMENT_INTRO),
    )
    this.ntDataSource.data = filterGroup(
      this.withIntros(this.newTestament, NEW_TESTAMENT_INTRO),
    )
    this.otTreeControl.expandAll()
    this.ntTreeControl.expandAll()
  }

  readonly books = input<Book[]>([])

  readonly selectedBookId = input<string>()
  /** Where the list opens when it is not at the selected book. */
  readonly scrollTarget = input<string>()

  readonly submitData = output<{
    bookId: Book["id"]
  }>()

  /**
   * Introductions say what they introduce (see the canon's entryLabel).
   */
  entryLabel(bookId: string): string {
    const book = this.getBook(bookId)
    if (!book) return ""
    return entryLabel(book)
  }

  getBook(bookId: string): Book | undefined {
    if (bookId === PASTORAL_INDEX_BOOK.id) return PASTORAL_INDEX_BOOK
    return this.books().find((book) => book.id === bookId)
  }

  submit(id: Book["id"]) {
    this.submitData.emit({ bookId: id })
  }

  onKeyPress(event: KeyboardEvent, id: Book["id"]): void {
    this.submit(id)
  }

  private normalizeSearchValue(value: string): string {
    return value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLocaleLowerCase()
  }

  ngAfterViewInit(): void {
    if (this.inDrawer) return
    // Runs while prerendering too, where the DOM has no scrollIntoView;
    // afterNextRender is browser-only.
    afterNextRender(() => this.scrollToSelectedBook(), {
      injector: this.injector,
    })
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes["books"]) {
      this.filterBooks(this.filterQuery)
    }
    if (changes["selectedBookId"] && !changes["selectedBookId"].firstChange) {
      // Scroll once the updated book list has actually been rendered.
      afterNextRender(() => this.scrollToSelectedBook(), {
        injector: this.injector,
      })
    }
  }

  private scrollToSelectedBook(): void {
    const target = this.scrollTarget() ?? this.selectedBookId()
    if (!target) return

    // Find element with data-book-id
    const element = this.elementRef.nativeElement.querySelector(
      `[data-book-id="${target}"]`,
    )

    if (element) {
      element.scrollIntoView({ behavior: "smooth", block: "center" })
    }
  }
}
