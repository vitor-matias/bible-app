import { CommonModule, DOCUMENT } from "@angular/common"
import {
  afterNextRender,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  inject,
  OnInit,
} from "@angular/core"
import { takeUntilDestroyed } from "@angular/core/rxjs-interop"
import {
  MAT_BOTTOM_SHEET_DATA,
  MatBottomSheetRef,
} from "@angular/material/bottom-sheet"
import { MatButtonModule } from "@angular/material/button"
import { MatIconModule } from "@angular/material/icon"
import { MatMenuModule } from "@angular/material/menu"
import { combineLatest, distinctUntilChanged, startWith } from "rxjs"
import { BookService } from "../../services/book.service"
import { BookmarkService } from "../../services/bookmark.service"
import {
  BookmarkRibbonsService,
  type RibbonMove,
  type RibbonState,
  ribbonColor,
  ribbonToMove,
} from "../../services/bookmark-ribbons.service"
import type { BookmarksSheetState } from "../../services/native-chrome.types"
import {
  bookmarksHint,
  bookmarksSheetState,
  canMark,
  sheetPassageLabel,
} from "../../utils/bookmarks-sheet"

/** A touch held this long on a marked ribbon opens its menu. */
const LONG_PRESS_MS = 500
/** A finger that travels further than this is scrolling, not pressing. */
const LONG_PRESS_SLOP_PX = 10

/**
 * Lifting the finger after a long press still clicks, on whatever is under
 * it by then: the menu just opened there, which a click closes. That click is
 * dropped; the next touch is a new gesture and keeps its own.
 */
function swallowNextClick(): void {
  const swallow = (event: Event) => {
    event.stopPropagation()
    event.preventDefault()
  }
  const options = { capture: true, once: true }
  document.addEventListener("click", swallow, options)
  document.addEventListener(
    "pointerdown",
    () => document.removeEventListener("click", swallow, options),
    options,
  )
}

/**
 * Whether the device is used by touch first. Not any-pointer: phones that take
 * a pen, or report a mouse they don't have, were told to right-click.
 */
const byTouch = (view: Window | null): boolean =>
  !view?.matchMedia?.("(pointer: fine)").matches

/** The removal offered, once made, as its undo. */
interface RemoveOffer {
  bookmark: Bookmark
  /** As the ribbon's adjective: "vermelho". */
  name: string
  /** Where it was: "Mateus 5". */
  from: string
}

const removedNotice = ({ name, from }: RemoveOffer) =>
  `O marcador ${name} foi removido de ${from}.`

@Component({
  selector: "app-bookmark-selector",
  standalone: true,
  imports: [CommonModule, MatButtonModule, MatIconModule, MatMenuModule],
  templateUrl: "./bookmark-selector.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ["./bookmark-selector.component.css"],
})
export class BookmarkSelectorComponent implements OnInit {
  private bottomSheetRef =
    inject<MatBottomSheetRef<BookmarkSelectorComponent>>(MatBottomSheetRef)
  data = inject<{
    bookId: string
    chapter: number
  }>(MAT_BOTTOM_SHEET_DATA)
  private bookmarkService = inject(BookmarkService)
  private bookService = inject(BookService)

  /** Each ribbon in the theme's tone for it. */
  readonly ribbonColor = ribbonColor

  ribbons: RibbonState[] = []

  /** What the tiles, the move row and the hint show: see bookmarks-sheet.ts. */
  state?: BookmarksSheetState
  private readonly touch = byTouch(inject(DOCUMENT).defaultView)
  /** A mouse has no long press: it removes by right-click. */
  readonly removeHint = this.touch
    ? "Mantenha premido um marcador para o remover."
    : "Clique com o botão direito num marcador para o remover."
  /** What a removal or its undo did, said under the ribbons until the next tap. */
  private notice = ""

  /** A removal asked for and not yet in the list. */
  private removing?: RemoveOffer
  removed?: RemoveOffer
  /** The offer whose undo was pressed here and is still being saved. */
  private undoing?: RemoveOffer
  private pressTimer?: ReturnType<typeof setTimeout>
  private pressOrigin?: { x: number; y: number }

  private destroyRef = inject(DestroyRef)
  private ribbonsService = inject(BookmarkRibbonsService)
  private changeDetector = inject(ChangeDetectorRef)
  private host = inject<ElementRef<HTMLElement>>(ElementRef)
  private injector = inject(Injector)
  private mover: RibbonMove
  private allBookmarks?: Bookmark[]

  constructor() {
    const data = this.data

    this.mover = this.ribbonsService.moveTo(data.bookId, data.chapter)
    // A press still held as the sheet goes would fire into a dead view and
    // drop the next click on the page.
    this.destroyRef.onDestroy(() => this.pressEnd())
  }

  /** The page turned under the sheet, asked for while it was still turning. */
  turnTo(bookId: string, chapter: number): void {
    if (bookId === this.data.bookId && chapter === this.data.chapter) return
    this.data = { ...this.data, bookId, chapter }
    this.mover = this.ribbonsService.moveTo(bookId, chapter)
    this.notice = ""
    if (this.allBookmarks) this.updateRibbons(this.allBookmarks)
  }

  close(): void {
    this.bottomSheetRef.dismiss()
  }

  get hasMarked(): boolean {
    return this.ribbons.some((ribbon) => ribbon.bookmark)
  }

  get hint(): string {
    if (this.notice) return this.notice
    // Beside «Desfazer», what it undoes.
    if (this.removed) return removedNotice(this.removed)
    return this.state
      ? bookmarksHint(this.state, this.touch ? "toque" : "clique")
      : ""
  }

  /** What a tile has room for: «Introdução» was cut on a narrow phone. */
  tileText(tile: BookmarksSheetState["ribbons"][number]): string {
    return tile.label?.replace(/Introdução$/, "Intro") ?? tile.name
  }

  /** As a screen reader should say a tile: its colour, where it is, whether it is here. */
  spoken(tile: BookmarksSheetState["ribbons"][number]): string {
    return `${tile.name}, ${tile.label ?? "livre"}${tile.current ? ", este capítulo" : ""}`
  }

  onTile(color: string): void {
    this.notice = ""
    const ribbon = this.ribbons.find((r) => r.value === color)
    if (ribbon) this.handleRibbonClick(ribbon)
  }

  /**
   * Touch has no right-click (iOS Safari sends no contextmenu at all), so a
   * held touch raises the same event the mouse and the ContextMenu key do,
   * which the menu trigger answers.
   */
  pressStart(event: PointerEvent, color: string): void {
    this.pressEnd()
    const marked = this.ribbons.find((r) => r.value === color)?.bookmark
    if (!marked || event.pointerType === "mouse") return
    const target = event.currentTarget as HTMLElement
    const { clientX, clientY } = event
    this.pressOrigin = { x: clientX, y: clientY }
    this.pressTimer = setTimeout(() => {
      swallowNextClick()
      target.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          button: 2,
          clientX,
          clientY,
        }),
      )
    }, LONG_PRESS_MS)
  }

  pressMove(event: PointerEvent): void {
    const origin = this.pressOrigin
    if (
      origin &&
      Math.hypot(event.clientX - origin.x, event.clientY - origin.y) >
        LONG_PRESS_SLOP_PX
    ) {
      this.pressEnd()
    }
  }

  pressEnd(): void {
    clearTimeout(this.pressTimer)
    this.pressTimer = undefined
  }

  /** The menu's "Remover marcador"; the sheet then offers to put it back. */
  removeRibbon(color: string): void {
    const ribbon = this.ribbons.find((r) => r.value === color)
    const bookmark = ribbon?.bookmark && { ...ribbon.bookmark }
    if (!ribbon || !bookmark) return
    const removing: RemoveOffer = {
      bookmark,
      name: ribbon.spoken.toLowerCase(),
      from: this.passageLabel(bookmark.bookId, bookmark.chapter),
    }
    this.removing = removing
    // Said, and its undo offered, once the list has it (updateRibbons): one
    // that could not be saved has nothing to say or to take back.
    this.ribbonsService.remove(ribbon, () => {
      // Not a later removal's, which may still be saved.
      if (this.removing === removing) this.removing = undefined
    })
  }

  /** The offer stays until the ribbon is back, to try again if it isn't. */
  undoRemove(): void {
    const offer = this.removed
    // Once at a time: a second one would go back over a mark made meanwhile.
    if (!offer || this.undoing === offer) return
    this.undoing = offer
    this.ribbonsService.restore(offer.bookmark, () => {
      // Only its own: another offer's may be on its way.
      if (this.undoing === offer) this.undoing = undefined
    })
  }

  /** What the list says of a removal under way, and of the undo offered. */
  private followRemoval(allBookmarks: Bookmark[]): void {
    const marked = (color: string) =>
      allBookmarks.find((b) => b.color === color)
    // Once: a removal made after it keeps its own undo.
    const removing = this.removing
    if (removing && !marked(removing.bookmark.color)) {
      this.removing = undefined
      this.removed = removing
      this.notice = ""
      // Where nothing can be marked the freed tile is disabled, and the focus
      // the menu gave it back would be lost.
      if (!canMark(this.data.bookId)) this.focusAfterRender(".remove-undo")
      return
    }
    // The offer ends when the removed ribbon is marked again (its undo, a new
    // mark) or another ribbon takes its chapter: a chapter holds one ribbon,
    // so putting this one back would delete that other one.
    if (!this.removed) return
    const offer = this.removed
    const { bookmark, name, from } = offer
    const { bookId, chapter, color } = bookmark
    const here = (b: Bookmark) => b.bookId === bookId && b.chapter === chapter
    const back = marked(color)
    if (!back && !allBookmarks.some(here)) return
    this.removed = undefined
    if (!back || !here(back)) return
    this.notice = `O marcador ${name} voltou a ${from}.`
    if (this.undoing !== offer) return
    this.undoing = undefined
    // The undo row leaves the page: focus goes to the ribbon it put back.
    this.focusAfterRender(`.tile[data-color="${color}"]`)
  }

  private focusAfterRender(selector: string): void {
    afterNextRender(
      () =>
        this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(),
      { injector: this.injector },
    )
  }

  private passageLabel(bookId: string, chapter: number): string {
    return sheetPassageLabel(
      (id) => this.bookService.findBookById(id),
      bookId,
      chapter,
    )
  }

  ngOnInit(): void {
    // The books too: until they load, labels and missing passages are
    // provisional (BookmarkRibbonsService.ribbons).
    combineLatest([
      this.bookmarkService.bookmarks$,
      // At once with the list as it is: books$ waits for a non-empty one.
      this.bookService.books$.pipe(
        startWith(this.bookService.getBooks()),
        distinctUntilChanged(),
      ),
    ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([bookmarks]) => {
        this.updateRibbons(bookmarks)
      })
  }

  updateRibbons(allBookmarks: Bookmark[]) {
    this.allBookmarks = allBookmarks
    this.ribbons = this.ribbonsService.ribbons(allBookmarks)
    this.followRemoval(allBookmarks)
    this.state = bookmarksSheetState(
      this.ribbons,
      this.data.bookId,
      this.data.chapter,
      this.mover,
      (bookId, chapter) => this.passageLabel(bookId, chapter),
    )
    this.changeDetector.markForCheck()
  }

  /** Moves the ribbon read on from to this chapter, or undoes that. */
  moveOrUndo(): void {
    this.notice = ""
    if (this.mover.undo()) return
    const ribbon = ribbonToMove(
      this.ribbons,
      this.data.bookId,
      this.data.chapter,
    )
    if (ribbon) this.mover.move(ribbon)
  }

  handleRibbonClick(ribbon: RibbonState): void {
    // 1. If already assigned elsewhere -> Navigate
    if (ribbon.bookmark) {
      if (this.ribbonsService.open(ribbon)) this.bottomSheetRef.dismiss()
      return
    }

    // 2. If empty -> Assign to current, where there is a chapter to mark
    if (!canMark(this.data.bookId)) return
    // Gone on to mark another ribbon: once that is saved, the line under the
    // ribbons says it. Told by the save itself, as the list may show the same
    // mark from another tab.
    const offer = this.removed
    this.ribbonsService.assign(
      ribbon.value,
      this.data.bookId,
      this.data.chapter,
      undefined,
      () => {
        if (!offer || this.removed !== offer) return
        this.removed = undefined
        this.changeDetector.markForCheck()
      },
    )
  }
}
