import {
  afterNextRender,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  effect,
  Injector,
  inject,
  input,
  output,
  signal,
  untracked,
  ViewEncapsulation,
} from "@angular/core"
import { PreferencesService } from "../../services/preferences.service"
import { StudyModeService } from "../../services/study-mode.service"
import { VerseSelectionService } from "../../services/verse-selection.service"
import { AutoScrollControlsComponent } from "../auto-scroll-controls/auto-scroll-controls.component"
import { StudyPanelComponent } from "../study-panel/study-panel.component"
import { StudySidebarComponent } from "../study-sidebar/study-sidebar.component"
import { StudyColumns } from "./study-columns"

/** The reader's classes the layout puts on the container it sits in. */
const CONTAINER_CLASSES = {
  active: "study-active",
  rail: "rail-collapsed",
  panel: "panel-collapsed",
  resizing: "resizing",
} as const

/**
 * Study mode's three columns: the rail, the text and the panel. The text is the
 * reader's own (projected in, so its refs and chapter transitions are the
 * reader's, whichever layout is on screen); everything else is here, in a
 * chunk that is fetched only for someone who turned study mode on.
 *
 * The widths and folds live on the reader's `.text-container`, which the header's
 * chrome row also reads, so the layout writes its state there rather than
 * keeping it to itself.
 */
@Component({
  selector: "study-layout",
  standalone: true,
  imports: [
    AutoScrollControlsComponent,
    StudyPanelComponent,
    StudySidebarComponent,
  ],
  templateUrl: "./study-layout.component.html",
  styleUrl: "./study-layout.component.css",
  // The classes it shares with the header's chrome and the reader's own text
  // are global, and so are the tokens: see the stylesheet.
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "study-layout" },
})
export class StudyLayoutComponent {
  readonly books = input<Book[]>([])
  readonly book = input<Book>()
  readonly chapter = input<Chapter | null>(null)
  /** The book's chapters, introduction included, for the rail. */
  readonly chapters = input<Chapter[]>([])
  readonly chapterNumber = input(1)
  /** The reader asked for auto-scroll's controls. */
  readonly autoScrollControls = input(false)

  readonly selectBook = output<{ bookId: Book["id"] }>()
  readonly selectChapter = output<{ chapterNumber: Chapter["number"] }>()
  /** The layout is drawn: the reader puts the text back where it was. */
  readonly ready = output<void>()

  private readonly host: ElementRef<HTMLElement> = inject(ElementRef)
  private readonly preferences = inject(PreferencesService)
  private readonly studyMode = inject(StudyModeService)
  private readonly cdr = inject(ChangeDetectorRef)
  private readonly injector = inject(Injector)
  private readonly verseSelection = inject(VerseSelectionService)

  /**
   * The book the chapter on screen belongs to. `book` runs ahead of `chapter`:
   * it is set when the route changes, the chapter only when it has arrived, and
   * the panel quotes and cites against the chapter it shows.
   */
  protected readonly chapterBook = computed(() => {
    const owner = this.chapter()?.bookId
    return (
      (owner && this.books().find((book) => book.id === owner)) || this.book()
    )
  })

  /**
   * The verse the panel follows: the first the reader chose in the text (by a
   * tap or a click, as in the reading layout). A new object each time the pick
   * changes, so choosing a verse again places the panel afresh.
   */
  readonly selection = computed(() => {
    const verse = this.verseSelection.verses()[0]
    return verse ? { verse } : null
  })

  /** The verse at the top of the text, as the reader scrolls: the one being read. */
  readonly visibleVerse = signal<Verse["number"] | undefined>(undefined)
  private visibleFrame?: number

  readonly railFolded = signal(this.preferences.getStudySidebarCollapsed())
  readonly panelFolded = signal(this.preferences.getStudyPanelCollapsed())

  readonly columns = new StudyColumns({
    container: () => this.container,
    column: () =>
      this.host.nativeElement.querySelector<HTMLElement>(".study-column") ??
      undefined,
    folded: () => ({ rail: this.railFolded(), panel: this.panelFolded() }),
    save: (widths) => this.preferences.setStudyColumnWidths(widths),
    repaint: () => {
      this.syncContainer()
      this.cdr.detectChanges()
    },
  })

  constructor() {
    this.columns.widths = this.preferences.getStudyColumnWidths()
    // Before the first paint of the layout, not after it: the container takes
    // its classes and widths in the same frame the columns appear.
    afterNextRender(
      {
        write: () => {
          this.syncContainer()
          this.studyMode.layoutDrawn.set(true)
          this.ready.emit()
        },
      },
      { injector: this.injector },
    )
    // The old chapter's top verse is gone with it.
    effect(() => {
      this.chapter()
      untracked(() => this.visibleVerse.set(undefined))
    })
    inject(DestroyRef).onDestroy(() => {
      if (this.visibleFrame !== undefined) {
        cancelAnimationFrame(this.visibleFrame)
      }
      this.studyMode.layoutDrawn.set(false)
      this.releaseContainer()
    })
  }

  /** Kept: the host has left the page by the time it is destroyed. */
  private box?: HTMLElement

  private get container(): HTMLElement | undefined {
    this.box ??=
      this.host.nativeElement.closest<HTMLElement>(".text-container") ??
      undefined
    return this.box
  }

  /** The element the reader scrolls: the pane the text is projected into. */
  get scroller(): HTMLElement | undefined {
    return (
      this.host.nativeElement.querySelector<HTMLElement>(".study-pane") ??
      undefined
    )
  }

  /**
   * Keeps the panel on the passage on screen. One measurement per frame: the
   * scroll fires far more often than the answer changes, and the answer costs
   * a scan of the verses already drawn.
   */
  onScroll(): void {
    if (this.visibleFrame !== undefined) return
    this.visibleFrame = requestAnimationFrame(() => {
      this.visibleFrame = undefined
      this.visibleVerse.set(this.firstVisibleVerse())
    })
  }

  /** The first verse whose text has not yet passed above the fold (a little tolerance). */
  private firstVisibleVerse(): Verse["number"] | undefined {
    const pane = this.scroller
    if (!pane) return undefined
    const top = pane.getBoundingClientRect().top + 8
    for (const element of pane.querySelectorAll<HTMLElement>("verse")) {
      if (element.getBoundingClientRect().bottom >= top) {
        const number = Number(element.id)
        return Number.isFinite(number) ? number : undefined
      }
    }
    return undefined
  }

  toggleRail(): void {
    this.setRail(!this.railFolded())
  }

  togglePanel(): void {
    this.setPanel(!this.panelFolded())
  }

  setRail(folded: boolean): void {
    this.railFolded.set(folded)
    this.preferences.setStudySidebarCollapsed(folded)
    this.repaintFolds()
  }

  setPanel(folded: boolean): void {
    this.panelFolded.set(folded)
    this.preferences.setStudyPanelCollapsed(folded)
    this.repaintFolds()
  }

  // The fold controls are plain buttons: nothing follows the click to flush a
  // coalesced change detection, so the fold paints what it changed.
  private repaintFolds(): void {
    this.syncContainer()
    this.cdr.detectChanges()
  }

  /**
   * Puts what the layout decides on the reader's container: its classes, and
   * the widths the reader dragged the columns to. A folded column gets none:
   * it is a strip, and an inline width would hold the space open.
   */
  private syncContainer(): void {
    const container = this.container
    if (!container) return
    container.classList.add(CONTAINER_CLASSES.active)
    container.classList.toggle(CONTAINER_CLASSES.rail, this.railFolded())
    container.classList.toggle(CONTAINER_CLASSES.panel, this.panelFolded())
    container.classList.toggle(
      CONTAINER_CLASSES.resizing,
      this.columns.resizing !== null,
    )
    const style = this.columns.style
    for (const name of ["--study-rail-width", "--study-panel-width"]) {
      if (style[name]) container.style.setProperty(name, style[name])
      else container.style.removeProperty(name)
    }
    const column =
      this.host.nativeElement.querySelector<HTMLElement>(".study-column")
    if (style["--study-split"]) {
      column?.style.setProperty("--study-split", style["--study-split"])
    }
  }

  /** The reader's container is the reading layout's again. */
  private releaseContainer(): void {
    const container = this.container
    if (!container) return
    container.classList.remove(...Object.values(CONTAINER_CLASSES))
    container.style.removeProperty("--study-rail-width")
    container.style.removeProperty("--study-panel-width")
  }
}
