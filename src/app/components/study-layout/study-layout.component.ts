import { LiveAnnouncer } from "@angular/cdk/a11y"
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
  viewChild,
} from "@angular/core"
import { takeUntilDestroyed } from "@angular/core/rxjs-interop"
import { MatDialog } from "@angular/material/dialog"
import { Router } from "@angular/router"
import type { Subscription } from "rxjs"
import { BibleApiService } from "../../services/bible-api.service"
import { BookService } from "../../services/book.service"
import { PreferencesService } from "../../services/preferences.service"
import { ReadingTrailService } from "../../services/reading-trail.service"
import { StudyModeService } from "../../services/study-mode.service"
import { VerseSelectionService } from "../../services/verse-selection.service"
/** The reader's classes the layout puts on the container it sits in. */ import { scrollsTheText } from "../../utils/scroll-key"
import { AutoScrollControlsComponent } from "../auto-scroll-controls/auto-scroll-controls.component"
import {
  type BesidePassage,
  StudyBesideComponent,
} from "../study-beside/study-beside.component"
import {
  type PanelTab,
  type ParallelRequest,
  StudyPanelComponent,
} from "../study-panel/study-panel.component"
import { studyShortcutFor } from "../study-shortcuts/study-shortcuts"
import { openStudyShortcuts } from "../study-shortcuts/study-shortcuts.component"
import { StudySidebarComponent } from "../study-sidebar/study-sidebar.component"
import { StudyColumns } from "./study-columns"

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
/** How soon after the reader's wheel, touch or key a scroll is still theirs. */
const READER_SCROLL_MS = 800
/** The keys that scroll the text, as against the study mode's own (j, k). */
const SCROLL_KEYS = new Set([
  "PageDown",
  "PageUp",
  "ArrowDown",
  "ArrowUp",
  "Home",
  "End",
  " ",
])

@Component({
  selector: "study-layout",
  standalone: true,
  imports: [
    AutoScrollControlsComponent,
    StudyBesideComponent,
    StudyPanelComponent,
    StudySidebarComponent,
  ],
  templateUrl: "./study-layout.component.html",
  styleUrl: "./study-layout.component.css",
  // The classes it shares with the header's chrome and the reader's own text
  // are global, and so are the tokens: see the stylesheet.
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: "study-layout",
    "(window:keydown)": "onKeydown($event)",
  },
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

  private readonly router = inject(Router)
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef)
  private readonly preferences = inject(PreferencesService)
  private readonly studyMode = inject(StudyModeService)
  private readonly cdr = inject(ChangeDetectorRef)
  private readonly injector = inject(Injector)
  private readonly verseSelection = inject(VerseSelectionService)
  private readonly api = inject(BibleApiService)
  private readonly announcer = inject(LiveAnnouncer)
  private readonly dialog = inject(MatDialog)
  private readonly bookService = inject(BookService)
  private readonly trail = inject(ReadingTrailService)
  private readonly panel = viewChild(StudyPanelComponent)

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
  /**
   * Counts the scrolls the reader made, as against those the page made for
   * them (stepping through the verses brings the chosen one into view): only
   * the reader's take the panel along once a verse is chosen, and take it
   * back from a panel they had been reading.
   */
  readonly readerScroll = signal(0)
  private lastReaderInput = Number.NEGATIVE_INFINITY
  /** A press on the pane is held: a dragged scrollbar scrolls long after it. */
  private pointerHeld = false
  private pressEnd?: AbortController
  private visibleFrame?: number

  /** The passage open beside the chapter, if any, and what became of its fetch. */
  readonly beside = signal<BesidePassage | null>(null)
  private readonly besidePane = viewChild(StudyBesideComponent)
  private besideRequest?: Subscription
  /**
   * What had the focus when a passage was opened (the button that asked), so
   * closing it can give the focus back: without that it fell to the top of the
   * page both ways.
   */
  private opener: HTMLElement | null = null
  /**
   * The panel is folded on loan while a passage is open: two texts side by side
   * need the width more than a list of references does. It is not kept, and it
   * is given back on closing, unless the reader folded it themselves since.
   */
  private panelOnLoan = false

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
      this.columns.measure()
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
          this.watchFooter()
          this.watchWidth()
          this.watchReaderInput()
          this.columns.measure()
          this.cdr.markForCheck()
          this.studyMode.layoutDrawn.set(true)
          this.ready.emit()
        },
      },
      { injector: this.injector },
    )
    // A click on a verse's footnote marker asks for the footnotes, whichever tab
    // the reader was on and whether or not the panel is folded.
    this.studyMode.panelRequests$
      .pipe(takeUntilDestroyed())
      // The notes are asked for to write in (the bar's Nota), so the caret
      // goes there; the footnotes are asked for to be read.
      .subscribe((tab) => this.showTab(tab, tab === "notes", true))
    // The old chapter's top verse is gone with it; and where the reader has
    // arrived goes on the trail.
    effect(() => {
      const chapter = this.chapter()
      untracked(() => {
        this.visibleVerse.set(undefined)
        this.recordTrail(chapter)
      })
    })
    // The bar for a verse chosen may move the text past itself: that scroll is
    // the page's own, though the reader's click came just before it.
    effect(() => {
      this.verseSelection.verses()
      this.lastReaderInput = Number.NEGATIVE_INFINITY
    })
    // The chapter followed into the reading column is no longer one to compare
    // with: the copy beside it has nothing left to say.
    effect(() => {
      const chapter = this.chapter()
      untracked(() => {
        const open = this.beside()
        if (
          chapter &&
          open &&
          open.bookId === chapter.bookId &&
          open.chapterNumber === chapter.number
        ) {
          this.clearBeside()
          this.cdr.markForCheck()
        }
      })
    })
    inject(DestroyRef).onDestroy(() => {
      this.besideRequest?.unsubscribe()
      this.pressEnd?.abort()
      if (this.visibleFrame !== undefined) {
        cancelAnimationFrame(this.visibleFrame)
      }
      this.footerWatch?.disconnect()
      this.widthWatch?.disconnect()
      this.studyMode.layoutDrawn.set(false)
      this.releaseContainer()
    })
  }

  private footerWatch?: ResizeObserver
  private widthWatch?: ResizeObserver

  /**
   * The dividers announce the widths they are drawn at: read when the layout
   * first has a size, and again as the window gives the columns another.
   */
  private watchWidth(): void {
    if (typeof ResizeObserver === "undefined") return
    this.widthWatch = new ResizeObserver(() => {
      this.columns.measure()
      this.cdr.markForCheck()
    })
    this.widthWatch.observe(this.host.nativeElement)
  }

  /**
   * The notice under the columns is as tall as its text wraps to, so its height
   * is measured and handed to the container: the selection bar, fixed to the
   * window's foot, sits above it instead of over it.
   */
  private watchFooter(): void {
    const footer =
      this.host.nativeElement.querySelector<HTMLElement>(".study-footer")
    if (!footer || typeof ResizeObserver === "undefined") return
    this.footerWatch = new ResizeObserver(() =>
      this.container?.style.setProperty(
        "--study-footer-height",
        `${footer.getBoundingClientRect().height}px`,
      ),
    )
    this.footerWatch.observe(footer)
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
      if (
        this.pointerHeld ||
        performance.now() - this.lastReaderInput < READER_SCROLL_MS
      ) {
        this.readerScroll.update((count) => count + 1)
      }
    })
  }

  /**
   * Notes when the reader reaches for the text's scroll: the wheel, a finger,
   * the scrollbar or a scrolling key. Native and passive, as a wheel event per
   * frame has no business running change detection.
   */
  private watchReaderInput(): void {
    const pane = this.scroller
    if (!pane) return
    const note = () => {
      this.lastReaderInput = performance.now()
    }
    for (const name of ["wheel", "touchmove"]) {
      pane.addEventListener(name, note, { passive: true })
    }
    pane.addEventListener(
      "pointerdown",
      () => {
        note()
        this.pointerHeld = true
        // One press, one pair of listeners: the one that did not fire goes too.
        this.pressEnd?.abort()
        const press = new AbortController()
        this.pressEnd = press
        const release = () => {
          press.abort()
          this.pointerHeld = false
          this.lastReaderInput = performance.now()
        }
        const options = { once: true, signal: press.signal }
        window.addEventListener("pointerup", release, options)
        window.addEventListener("pointercancel", release, options)
      },
      { passive: true },
    )
    pane.addEventListener(
      "keydown",
      (event) => {
        if (SCROLL_KEYS.has(event.key)) note()
      },
      { passive: true },
    )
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

  /**
   * Opens a cross reference beside the chapter. The whole chapter is fetched,
   * not the verses named: read without its context it is the three verses the
   * panel already quotes.
   */
  openBeside(request: ParallelRequest): void {
    this.besideRequest?.unsubscribe()
    if (!this.beside()) {
      const doc = this.host.nativeElement.ownerDocument
      const active = doc.activeElement
      // Safari does not focus a button a click lands on: the page itself is
      // then what "had the focus", and is no place to give it back to.
      this.opener =
        active instanceof HTMLElement && active !== doc.body ? active : null
    }
    this.beside.set({ ...request })
    if (!this.panelFolded()) {
      this.panelFolded.set(true)
      this.panelOnLoan = true
    }
    // Rendered now rather than left to a coalesced pass: the pane takes the
    // focus below, and the panel's buttons are plain ones.
    this.syncContainer()
    this.cdr.detectChanges()
    // The split divider is in the page now, and the panel and rail have given
    // way: the host itself did not change size, so nothing else measures them.
    this.columns.announce()
    // To the passage asked for: the button that asked is in a folded panel.
    this.besidePane()?.focus()

    this.besideRequest = this.api
      .getChapter(request.bookId, request.chapterNumber)
      .subscribe({
        next: (chapter) => this.settleBeside(request, { chapter }),
        error: () => this.settleBeside(request, { failed: true }),
      })
  }

  retryBeside(): void {
    const open = this.beside()
    if (!open) return
    const { chapter: _chapter, failed: _failed, ...request } = open
    this.openBeside(request)
  }

  closeBeside(): void {
    const opener = this.opener
    this.opener = null
    // Only a reader whose focus is in the pane being closed is put back: one
    // who has moved on since is where they chose to be.
    const focusWasInPane = !!this.besidePane()?.contains(
      this.host.nativeElement.ownerDocument.activeElement,
    )
    this.clearBeside()
    this.cdr.detectChanges()
    if (!focusWasInPane) return
    if (opener?.isConnected) {
      opener.focus({ preventScroll: true })
    } else {
      // The button that asked went with the chapter's references: the panel's
      // tab is the nearest place that is still there, and the text when the
      // reader has folded the panel since. Else the focus fell to the page.
      if (!this.panel()?.focusTab()) {
        this.scroller?.focus({ preventScroll: true })
      }
    }
  }

  /** Applies a fetch's outcome, unless the reader has moved on since. */
  private settleBeside(
    request: ParallelRequest,
    outcome: { chapter?: Chapter; failed?: boolean },
  ): void {
    const open = this.beside()
    if (open?.key !== request.key) return
    this.beside.set({ ...open, ...outcome })
    this.cdr.detectChanges()
    // "A carregar…" gives way to the text, or to a failure, without a word to
    // a reader who cannot see it happen.
    void this.announcer.announce(
      outcome.chapter
        ? `${request.label} aberto ao lado.`
        : `Não foi possível carregar ${request.label}.`,
    )
    if (outcome.chapter) {
      afterNextRender(() => this.besidePane()?.scrollToCitation(), {
        injector: this.injector,
      })
    }
  }

  private clearBeside(): void {
    this.besideRequest?.unsubscribe()
    this.beside.set(null)
    if (this.panelOnLoan) {
      this.panelOnLoan = false
      this.panelFolded.set(false)
    }
    this.syncContainer()
    // The panel is drawn again, at the width the window gives it now: a resize
    // while it was folded left the value it had before. Read once it is drawn.
    afterNextRender(
      () => {
        this.columns.measure()
        this.cdr.markForCheck()
      },
      { injector: this.injector },
    )
  }

  /**
   * Notes where the reader has arrived, so the trail can lead back. The
   * chapter on screen is the place; the About page and the index never get
   * here (the plain reader keeps them).
   */
  private recordTrail(chapter: Chapter | null): void {
    const book = this.chapterBook()
    if (!chapter || !book || chapter.bookId !== book.id) return
    this.trail.visit({
      key: `${book.id}:${chapter.number}`,
      label:
        chapter.number === 0
          ? `${book.shortName} · Intro`
          : `${book.shortName} ${chapter.number}`,
      link: [
        "/",
        this.bookService.getUrlAbrv(book),
        this.bookService.getChapterUrlSegment(chapter.number),
      ],
      queryParams: this.linkedVerseParams(),
    })
  }

  /** The verses the address names, so the way back opens on them. */
  private linkedVerseParams(): Record<string, string> | null {
    const { verseStart, verseEnd, verses } = this.router.parseUrl(
      this.router.url,
    ).queryParams
    if (!verseStart) return null
    return {
      verseStart,
      ...(verseEnd && { verseEnd }),
      ...(verses && { verses }),
    }
  }

  /**
   * Study mode's keys (see STUDY_SHORTCUTS, which the help lists from). A
   * desktop layout for close reading, used until now with the mouse alone:
   * stepping through the verses is the one that matters, since a verse is what
   * the panel is about, and the rest are where a hand otherwise leaves the keys.
   */
  onKeydown(event: KeyboardEvent): void {
    const target = event.target
    if (StudyLayoutComponent.isTextEntry(target)) {
      // The keyboard's way back out of a box it was the way into.
      if (
        event.key === "Escape" &&
        this.host.nativeElement.contains(target as Node)
      ) {
        ;(target as HTMLElement).blur()
      }
      return
    }
    // With nothing focused the reader scrolls the text for them, and the
    // pane's own listener never hears the key.
    // On a control, only the keys the reader takes (arrowsTurnPages).
    const modified =
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      (event.shiftKey && event.key !== " ")
    if (
      SCROLL_KEYS.has(event.key) &&
      scrollsTheText(target, event.key) &&
      (target === document.body || !modified)
    ) {
      this.lastReaderInput = performance.now()
    }
    if (!this.studyMode.shortcutsEnabled() || !this.pressIsThePage(event)) {
      return
    }
    const action = studyShortcutFor(event)
    if (!action) return
    event.preventDefault()
    switch (action) {
      case "nextVerse":
        this.stepVerse(1)
        break
      case "previousVerse":
        this.stepVerse(-1)
        break
      case "search":
        this.showTab(this.panel()?.tabs.at(-1)?.id, true)
        break
      case "tab1":
        this.showTab(this.panel()?.tabs[0]?.id)
        break
      case "tab2":
        this.showTab(this.panel()?.tabs[1]?.id)
        break
      case "tab3":
        this.showTab(this.panel()?.tabs[2]?.id)
        break
      case "tab4":
        this.showTab(this.panel()?.tabs[3]?.id)
        break
      case "notes":
        this.showTab("notes", true)
        break
      case "toggleRail":
        this.toggleRail()
        break
      case "togglePanel":
        this.togglePanel()
        break
      case "help":
        openStudyShortcuts(this.dialog)
        break
    }
  }

  private static isTextEntry(target: EventTarget | null): boolean {
    const element = target as HTMLElement | null
    if (!element?.tagName) return false
    const tag = element.tagName.toLowerCase()
    return tag === "input" || tag === "textarea" || element.isContentEditable
  }

  /** Not an open menu, sheet or dialog: the keys are theirs while they are up. */
  private pressIsThePage(event: KeyboardEvent): boolean {
    if (event.defaultPrevented) return false
    const target = event.target
    if (
      target instanceof HTMLElement &&
      target.closest("select, mat-drawer, .cdk-overlay-container")
    ) {
      return false
    }
    // A closed backdrop stays in the page while it fades out, so only one
    // still showing counts.
    return !this.host.nativeElement.ownerDocument.querySelector(
      ".cdk-overlay-backdrop-showing",
    )
  }

  /**
   * Moves the choice a verse on or back. With nothing chosen it starts from the
   * verse at the top of the text, which is the one being read, not from verse 1,
   * which would throw the reader back up the chapter.
   */
  private stepVerse(by: -1 | 1): void {
    const verses = (this.chapter()?.verses ?? []).filter(
      (verse) => verse.number > 0,
    )
    if (!verses.length) return
    const chosen = this.verseSelection.verses()
    const from = chosen.length
      ? by > 0
        ? chosen.at(-1)
        : chosen[0]
      : undefined
    const at = from
      ? verses.indexOf(from)
      : verses.findIndex((verse) => verse.number === this.visibleVerse())
    // Nothing to step from: the first press lands on the verse being read, or
    // on the first verse when that is not known either.
    const index =
      from && at !== -1
        ? Math.min(verses.length - 1, Math.max(0, at + by))
        : Math.max(at, 0)
    const verse = verses[index]
    this.verseSelection.clear()
    this.verseSelection.tap(verse)
    this.cdr.detectChanges()
    // The scroll below is the page's own, not the reader's, whatever they
    // were doing a moment ago: a wheel just before the step would count it.
    this.lastReaderInput = Number.NEGATIVE_INFINITY
    this.pointerHeld = false
    // Only as far as it takes to see it: a step within the screen moves the
    // mark, not the text under the reader's eyes.
    this.scroller
      ?.querySelector<HTMLElement>(`verse[id="${verse.number}"]`)
      ?.scrollIntoView({ block: "nearest" })
  }

  private showTab(
    tab: PanelTab | undefined,
    focus = false,
    atChosen = false,
  ): void {
    if (!tab) return
    // A folded panel has no tabs to show.
    if (this.panelFolded()) this.setPanel(false)
    // The click that asked (a footnote marker, in the text) is the reader's, but
    // the pane reflowing as the panel unfolds, and any scroll it brings, is not.
    this.lastReaderInput = Number.NEGATIVE_INFINITY
    this.pointerHeld = false
    this.cdr.detectChanges()
    this.panel()?.openTab(tab, focus, atChosen)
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
    // Whatever the passage borrowed, the fold is the reader's now.
    this.panelOnLoan = false
    this.panelFolded.set(folded)
    this.preferences.setStudyPanelCollapsed(folded)
    this.repaintFolds()
  }

  // The fold controls are plain buttons: nothing follows the click to flush a
  // coalesced change detection, so the fold paints what it changed.
  private repaintFolds(): void {
    this.columns.announce()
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
    container.style.removeProperty("--study-footer-height")
  }
}
