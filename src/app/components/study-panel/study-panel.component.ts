import { LiveAnnouncer } from "@angular/cdk/a11y"
import { CommonModule } from "@angular/common"
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  Input,
  inject,
  type OnChanges,
  Output,
  type SimpleChanges,
} from "@angular/core"
import { takeUntilDestroyed } from "@angular/core/rxjs-interop"
import { MatIconModule } from "@angular/material/icon"
import { MatSnackBar } from "@angular/material/snack-bar"
import { MatTooltipModule } from "@angular/material/tooltip"
import { Router, RouterModule } from "@angular/router"
import { Capacitor } from "@capacitor/core"
import {
  catchError,
  combineLatest,
  debounceTime,
  from,
  map,
  mergeMap,
  of,
  Subject,
  type Subscription,
} from "rxjs"
import { shareableUrl } from "../../config"
import { BibleApiService } from "../../services/bible-api.service"
import {
  type BibleReference,
  BibleReferenceService,
} from "../../services/bible-reference.service"
import { BookService } from "../../services/book.service"
import {
  HIGHLIGHT_COLOR_NAMES,
  HIGHLIGHT_COLORS,
  type HighlightColor,
  HighlightService,
} from "../../services/highlight.service"
import { NetworkService } from "../../services/network.service"
import { NotesService, type VerseNote } from "../../services/notes.service"
import { OfflineDataService } from "../../services/offline-data.service"
import {
  type IncomingReference,
  type IndexState,
  ReverseReferencesService,
} from "../../services/reverse-references.service"
import {
  type PsalmChoice,
  type SearchHit,
  SearchService,
} from "../../services/search.service"
import { StudyModeService } from "../../services/study-mode.service"
import {
  lastVerseNumber,
  placeReferences,
  sectionStartsIn,
} from "../../utils/chapter-references"
import { liturgicalPsalmNumberAt, PSALMS_BOOK_ID } from "../../utils/psalms"
import { formatCitation, formatPassage } from "../../utils/text"
import { verseRefValue } from "../../utils/verse-ref"
import { getVerseQueryParams, parseReferences } from "../verse/verse.utils"

export type PanelTab = "references" | "footnotes" | "notes" | "search"

/** A cross reference as the panel shows it: where it points, and what it says. */
type ReferenceEntry = {
  /** Stable identity for tracking, since one chapter can cite a passage twice. */
  key: string
  label: string
  bookId: Book["id"]
  chapterNumber: Chapter["number"]
  verseStart?: Verse["number"]
  verseEnd?: Verse["number"]
  link: (string | number)[]
  queryParams: Record<string, string | number> | null
  /** The opening verses of the passage, once fetched. */
  verses: PreviewVerse[]
  /** Whether the passage runs on past the verses quoted here. */
  truncated?: boolean
  /** Whether it runs on past the chapter it starts in, as "1,5-2,52" does. */
  runsOn?: boolean
  failed?: boolean
}

/**
 * A passage the reader has asked to read beside the chapter, rather than
 * instead of it. Only what the reading column needs to fetch and name it.
 */
export type ParallelRequest = {
  key: string
  label: string
  bookId: Book["id"]
  chapterNumber: Chapter["number"]
  verseStart?: Verse["number"]
  verseEnd?: Verse["number"]
  /** Cited to the end of the chapter and beyond, as "Lucas 1,5-2,52" is. */
  runsOn?: boolean
  link: (string | number)[]
  queryParams: Record<string, string | number> | null
}

/** How far a panel-width list of results is worth going. */
const SEARCH_RESULT_LIMIT = 30

/** The same words the search page gives when offline with no Bible stored. */
const NOTHING_STORED =
  "Sem ligação, e a Bíblia ainda não está guardada neste dispositivo. Abra a app uma vez com ligação para a guardar."

/**
 * How many verses of a cited passage the panel quotes. Enough to recognise
 * the passage and read the thought it opens with; past that it is no longer
 * an aside but a second chapter competing with the one being read, so the
 * link takes over.
 */
const MAX_QUOTED_VERSES = 3

/**
 * The references printed on one verse. This edition prints them at the head of
 * each passage, so a group is in practice a passage's parallels, labelled by
 * the verse that carries them.
 */
type ReferenceGroup = {
  verseNumber: Verse["number"]
  label: string
  entries: ReferenceEntry[]
  /**
   * The last verse of the passage these references cover. The edition prints
   * them once, on one verse, but they describe the whole passage — so the
   * group stays marked for any verse in it, not only the one carrying them.
   */
  lastVerse: Verse["number"]
}

/**
 * A quoted verse as the panel sets it: lines of runs, rather than one string.
 *
 * A psalm quoted as a paragraph is not the psalm — the lines are part of what
 * it says — and the divine name is set in small capitals, which a flattened
 * string cannot carry either.
 */
type PreviewVerse = {
  number: Verse["number"]
  lines: { text: string; allCaps: boolean }[][]
  /** Whether this verse opens a line of its own, as poetry does. */
  breakBefore: boolean
}

/** A footnote plus the verse it hangs off, for the chapter-wide listing. */
type FootnoteEntry = {
  verseNumber: Verse["number"]
  footnote: _Footnote
}

/** How long the note box waits after the last keystroke before saving. */
export const NOTE_SAVE_DEBOUNCE_MS = 500

/** The same, for the note search — short enough to feel like it types. */
export const NOTE_SEARCH_DEBOUNCE_MS = 200

/** How long the copy button confirms itself before going back to normal. */
const COPIED_FEEDBACK_MS = 1600

/** Breathing room kept between a followed entry and the panel's edges. */
const SCROLL_MARGIN = 16

/**
 * How the follow-along scroll is paced. Time per pixel travelled, bounded at
 * both ends: short moves must not crawl, long ones must not blur past. It is
 * the spring's response rather than a duration — a critically damped spring
 * has settled, to the eye, about one response after it set off.
 */
const SCROLL_MS_PER_PIXEL = 0.7
const MIN_SCROLL_MS = 260
const MAX_SCROLL_MS = 700
/** How many cited chapters are fetched at once, and how many are kept. */
const REFERENCE_FETCH_CONCURRENCY = 4
const QUOTED_CHAPTERS_KEPT = 60

/** How long a deleted note can be taken back. */
const UNDO_WINDOW_MS = 6000

/** A frame that arrives late must not fling the spring past its target. */
const MAX_FRAME_SECONDS = 1 / 30
/** Close enough, and slow enough, to call the glide finished (px, px/s). */
const REST_DISTANCE = 0.5
const REST_VELOCITY = 4
/** What the reader does to take the panel's scroll into their own hands. */
const TAKEOVER_EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"]

/** Things in the panel a press activates or types into, rather than scrolls. */
const CONTROLS =
  "a[href], button, input, textarea, select, [contenteditable='true'], " +
  "[contenteditable=''], [role='button'], [role='tab']"

/** Whether an event began on one of the panel's controls. */
function isControl(target: EventTarget | null, panel: Element): boolean {
  if (!(target instanceof Element)) return false
  const control = target.closest(CONTROLS)
  return control !== null && control !== panel && panel.contains(control)
}

/**
 * Study mode's right-hand apparatus: what the edition says about the chapter
 * in front of the reader.
 *
 * References and footnotes are listed for the whole chapter rather than for
 * the selected verse alone — that is how a printed study edition sets them,
 * and it means the column has something to say before the reader has picked
 * anything. Selecting a verse marks its entries and scrolls them into view
 * instead of filtering the list down to them. Only the note box is
 * verse-bound, because a note is written about one verse.
 */
@Component({
  selector: "study-panel",
  standalone: true,
  imports: [CommonModule, RouterModule, MatIconModule, MatTooltipModule],
  templateUrl: "./study-panel.component.html",
  styleUrl: "./study-panel.component.css",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StudyPanelComponent implements OnChanges {
  @Input() book?: Book
  @Input() chapter: Chapter | null = null
  /**
   * The current selection, as an object rather than a bare Verse: clicking the
   * same verse's footnote marker after clicking its text has to reach the
   * panel as a new event, and it carries which tab that click asked for.
   */
  @Input() selection: VerseSelection | null = null
  /**
   * The verse at the top of the reading column. The panel follows it so the
   * apparatus on screen belongs to the passage on screen, without treating
   * scrolling past a verse as choosing it — an explicit selection always
   * wins over where the reader happens to have scrolled.
   */
  @Input() visibleVerse?: Verse["number"]
  /** Folded away to a strip, leaving the reading column the width. */
  @Input() collapsed = false

  @Output() toggleCollapsed = new EventEmitter<void>()
  /** A cross reference the reader wants open beside the chapter. */
  @Output() openBeside = new EventEmitter<ParallelRequest>()

  activeTab: PanelTab = "references"
  referenceGroups: ReferenceGroup[] = []
  footnotes: FootnoteEntry[] = []
  chapterNotes: VerseNote[] = []
  noteMatches: VerseNote[] = []
  noteQuery = ""
  noteDraft = ""
  /** The note's optional name, kept beside its text: see NotesService. */
  noteTitle = ""
  /** The page of results the list has got to, for asking for the next one. */
  searchPage = 1
  searchLoadingMore = false
  /** Who answered, as the reader is told: see SearchResults.engine. */
  searchEngine: "server" | "stored" = "server"
  /** The link to the verse has just been copied. */
  linkCopied = false
  /** The verse has just been copied with its full citation. */
  citationCopied = false
  /** The Bible is being fetched for "Citado em": see downloadText. */
  downloading = false
  /**
   * The browser is refusing to keep the notes or marks (see
   * VerseRecordStore.saveFailed$): what is written lives in this page only.
   */
  storageFailed = false
  searchQuery = ""
  searchResults: SearchHit[] = []
  searchState:
    | "idle"
    | "searching"
    | "done"
    | "failed"
    | "missing"
    | "psalm"
    | "nothingStored" = "idle"
  /** The psalms a bare number may mean, to choose between: see SearchService. */
  psalmOptions: PsalmChoice[] = []
  readonly nothingStoredMessage = NOTHING_STORED
  searchTotal = 0
  /** The search is the API's, so it is the one thing here that needs the net. */
  offline = false
  /** Set for a moment after a copy, so the button can say it worked. */
  copied = false
  readonly highlightColors = HIGHLIGHT_COLORS
  readonly colorNames = HIGHLIGHT_COLOR_NAMES
  /** Passages that cite the selected verse, once the reader asks for them. */
  incoming: IncomingReference[] = []
  incomingState: IndexState = "idle"
  /** The colour on the selected verse, if the reader has marked it. */
  selectedHighlight?: HighlightColor

  /**
   * `label` is what the strip shows and `name` what the tab is called. At the
   * panel's default width the full names wrapped onto two lines, doubling
   * the height of the strip for the sake of two words; the short forms fit,
   * and each is part of its full name, so a reader who asks for the tab by
   * what they see on screen still reaches it.
   */
  readonly tabs: { id: PanelTab; label: string; name: string }[] = [
    { id: "references", label: "Referências", name: "Referências" },
    { id: "footnotes", label: "Rodapé", name: "Notas de rodapé" },
    { id: "notes", label: "As minhas notas", name: "As minhas notas" },
    { id: "search", label: "Pesquisar", name: "Pesquisar" },
  ]

  private readonly bibleRef = inject(BibleReferenceService)
  private readonly api = inject(BibleApiService)
  private readonly bookService = inject(BookService)
  private readonly router = inject(Router)
  private readonly announcer = inject(LiveAnnouncer)
  private readonly snackBar = inject(MatSnackBar)
  private readonly searchService = inject(SearchService)
  private readonly notesService = inject(NotesService)
  private readonly highlights = inject(HighlightService)
  private readonly reverseRefs = inject(ReverseReferencesService)
  private readonly network = inject(NetworkService)
  private readonly offlineData = inject(OfflineDataService)
  private readonly studyMode = inject(StudyModeService)
  private readonly cdr = inject(ChangeDetectorRef)
  private readonly destroyRef = inject(DestroyRef)
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef)

  /** The entry the panel last scrolled to, so it does not scroll there again. */
  private scrolledAnchor?: Verse["number"]
  private scrollFrame?: number
  /** The frame in which the follow-along works out where to scroll. */
  private followFrame?: number
  /** The follow-along scroll in flight: where it is, and how fast. */
  private glide?: {
    body: HTMLElement
    target: number
    response: number
    position: number
    velocity: number
  }
  private readonly yielding = new WeakSet<HTMLElement>()
  /** Chapters already fetched to quote from, most recently used last. */
  private readonly quotedChapters = new Map<string, Chapter>()
  /**
   * Set once the reader has scrolled the panel themselves. They are reading
   * something there; the text moving under their other hand must not take it
   * away from them. The mark on the current passage still follows — only the
   * scrolling stops — and it is handed back when they pick a verse, change
   * tab or change chapter, which are all ways of asking the panel to look
   * somewhere new.
   */
  private readerHoldsPanel = false
  private referenceRequests: Subscription[] = []
  private notesSubscription?: Subscription
  /**
   * Queued note saves carry the book and verse they were typed for. The
   * reader can select another verse, or follow a reference into another
   * book, inside the debounce window, and resolving the target when the save
   * fires would file the note under whatever happened to be open by then.
   */
  private readonly noteInput = new Subject<{
    bookId: Book["id"]
    target: Verse
    text: string
    title: string
  }>()
  /**
   * The last thing typed into the note box that is not saved yet.
   *
   * debounceTime holds only the newest value and takeUntilDestroyed drops it
   * when the panel goes, so the queue alone loses a note in two ways: the
   * panel is destroyed inside the window — leaving study mode, a narrower
   * window, a route change — or the reader moves to another verse without the
   * box blurring, and the next keystroke replaces the waiting value. Held
   * here as well so it can be written out at both of those moments.
   */
  private pendingNote?: {
    bookId: Book["id"]
    target: Verse
    text: string
    title: string
  }
  private readonly noteSearch = new Subject<string>()
  private noteSearchSubscription?: Subscription
  private searchSubscription?: Subscription
  private readonly copiedTimers: Partial<
    Record<
      "copied" | "linkCopied" | "citationCopied",
      ReturnType<typeof setTimeout>
    >
  > = {}

  constructor() {
    this.noteInput
      .pipe(debounceTime(NOTE_SAVE_DEBOUNCE_MS), takeUntilDestroyed())
      // The queued value is the pending one: writing it out from there keeps
      // the two from saving the same note twice.
      .subscribe(() => this.flushPendingNote())
    // Registered once, not per chapter: onDestroy callbacks accumulate, and
    // the reader changes chapter far more often than it destroys the panel.
    this.noteSearch
      .pipe(debounceTime(NOTE_SEARCH_DEBOUNCE_MS), takeUntilDestroyed())
      .subscribe((query) => this.runNoteSearch(query))

    combineLatest([this.notesService.saveFailed$, this.highlights.saveFailed$])
      .pipe(takeUntilDestroyed())
      .subscribe(([notes, marks]) => {
        this.storageFailed = notes || marks
        this.cdr.markForCheck()
      })

    // A mark made elsewhere — the selection bar over the text — changes the
    // verse's colour without changing the selection, so the swatches would
    // keep showing the old one, and pressing it would take the new mark off.
    this.highlights.highlights$.pipe(takeUntilDestroyed()).subscribe(() => {
      this.loadSelectedHighlight()
      this.cdr.markForCheck()
    })

    // The keys named on the tabs follow the reader's switch.
    this.studyMode.shortcuts$.pipe(takeUntilDestroyed()).subscribe(() => {
      this.cdr.markForCheck()
    })

    this.offline = this.network.isOffline
    this.network.isOffline$.pipe(takeUntilDestroyed()).subscribe((offline) => {
      this.offline = offline
      this.cdr.markForCheck()
    })

    // Closing or reloading the page runs no Angular teardown, and a blur is
    // not reliably fired on the way out (nor on a webview that is backgrounded
    // and then killed): what is still waiting out the debounce is written when
    // the page is hidden or leaves.
    if (typeof window !== "undefined") {
      const flushOnLeaving = () => this.flushPendingNote(true)
      const flushWhenHidden = () => {
        if (document.visibilityState === "hidden") this.flushPendingNote(true)
      }
      window.addEventListener("pagehide", flushOnLeaving)
      document.addEventListener("visibilitychange", flushWhenHidden)
      this.destroyRef.onDestroy(() => {
        window.removeEventListener("pagehide", flushOnLeaving)
        document.removeEventListener("visibilitychange", flushWhenHidden)
      })
    }

    this.destroyRef.onDestroy(() => {
      // First: the rest of this tears down what would have saved it.
      this.flushPendingNote(true)
      this.notesSubscription?.unsubscribe()
      this.noteSearchSubscription?.unsubscribe()
      this.searchSubscription?.unsubscribe()
      this.stopGlide()
      if (this.followFrame !== undefined) cancelAnimationFrame(this.followFrame)
      for (const timer of Object.values(this.copiedTimers)) clearTimeout(timer)
      this.cancelReferenceRequests()
    })
  }

  /**
   * Where the reader stands, in words: "Versículo 6 · 3 referências · sem nota
   * sua". Written above the verse's actions, so that choosing a verse visibly
   * does something even when the references are a long way down, and read out
   * when one is chosen, since the keys that step through the verses say
   * nothing otherwise.
   */
  get verseCaption(): string {
    const verse = this.selectedVerse
    if (!verse) return ""
    const references = this.referenceGroups
      .filter((group) => this.isCurrentGroup(group))
      .reduce((total, group) => total + group.entries.length, 0)
    return [
      `Versículo ${verse.numberLabel || verse.number}`,
      references === 1 ? "1 referência" : `${references} referências`,
      this.noteDraft.trim() ? "com nota sua" : "sem nota sua",
    ].join(" · ")
  }

  /** The key that opens a tab, for assistive technology to announce; none when off. */
  shortcutKeyFor(index: number): string | null {
    return this.studyMode.shortcutsEnabled ? String(index + 1) : null
  }

  /** The key that folds the panel, or none when the shortcuts are off. */
  get foldShortcut(): string | null {
    return this.studyMode.shortcutsEnabled ? "p" : null
  }

  get selectedVerse(): Verse | undefined {
    return this.selection?.verse
  }

  /** "22,39" — how this edition writes a reference to the selected verse. */
  get selectedVerseLabel(): string {
    const verse = this.selectedVerse
    if (!verse) return ""
    return this.verseLabel(verse)
  }

  ngOnChanges(changes: SimpleChanges): void {
    // The chapter's apparatus is what the two listings show, so they are built
    // once per chapter — selecting a verse only marks entries already on
    // screen, and costs no further requests.
    if (changes["book"] || changes["chapter"]) {
      this.readerHoldsPanel = false
      this.buildReferences()
      this.buildFootnotes()
      this.watchChapterNotes()
    }
    if (changes["selection"]) {
      // A click on the footnote marker asks for the footnotes; any other click
      // leaves the reader on the tab they were already reading.
      const requested = this.selection?.panel
      if (requested && requested !== this.activeTab) {
        this.activeTab = requested
        // The new tab's list has never been placed.
        this.scrolledAnchor = undefined
      }
      if (this.selection) {
        this.readerHoldsPanel = false
        // The panel was placed at this passage's group before the reader took
        // hold of it, and scrolled it away by hand: the same anchor would be
        // taken for already shown, and the chosen verse's entries left where
        // the reader put the panel. scrollTargetFor still leaves it alone
        // when they are in view.
        this.scrolledAnchor = undefined
      }
      // Before the box is refilled from the new verse: what was typed for the
      // one being left is still waiting, and loadNoteDraft would write over it.
      this.flushPendingNote()
      this.loadNoteDraft()
      this.loadSelectedHighlight()
      this.loadIncoming()
      this.scrollActiveIntoView()
      if (this.selection) {
        void this.announcer.announce(`${this.verseCaption}. Selecionado.`)
      }
    }
    if (changes["visibleVerse"] && !this.selection && !this.readerHoldsPanel) {
      this.scrollActiveIntoView()
    }
    // Unfolded: the follow skipped everything while it was hidden, so it starts
    // from where the reader is now rather than waiting for the next passage.
    if (changes["collapsed"] && !changes["collapsed"].firstChange) {
      if (!this.collapsed) {
        this.scrolledAnchor = undefined
        this.scrollActiveIntoView()
      }
    }
  }

  selectTab(tab: PanelTab): void {
    if (tab === this.activeTab) return
    this.activeTab = tab
    // The new tab has its own list, which has never been placed.
    this.scrolledAnchor = undefined
    this.readerHoldsPanel = false
    // Rendered here rather than left to the next change detection pass.
    // Angular coalesces those onto an animation frame, and a plain button is
    // the whole interaction — nothing else follows it to flush the queue, so
    // the strip could sit on the old tab until an unrelated event (hovering
    // a toolbar button, say) happened to trigger a pass. Every other control
    // in this app is a Material one, which renders itself and hides that.
    this.cdr.detectChanges()
  }

  /**
   * For the reader's keyboard shortcuts: shows a tab and, where the tab is
   * somewhere to type, puts the caret there — a key that opened the search
   * and left the reader to reach for the mouse would be half a shortcut.
   */
  openTab(tab: PanelTab, focus = false): void {
    this.selectTab(tab)
    if (!focus) return
    const field =
      tab === "search"
        ? "#study-search"
        : tab === "notes"
          ? "#study-note-tab"
          : undefined
    if (!field) return
    this.host.nativeElement.querySelector<HTMLElement>(field)?.focus()
  }

  /**
   * The keyboard half of the tablist contract: the strip is one tab stop
   * (roving tabindex), and the arrows move between tabs within it. Without
   * this a keyboard reader can reach the tabs but never leave the first one.
   */
  onTabKeydown(event: KeyboardEvent, index: number): void {
    const last = this.tabs.length - 1
    let next: number
    switch (event.key) {
      case "ArrowRight":
        next = index === last ? 0 : index + 1
        break
      case "ArrowLeft":
        next = index === 0 ? last : index - 1
        break
      case "Home":
        next = 0
        break
      case "End":
        next = last
        break
      default:
        return
    }
    event.preventDefault()
    this.selectTab(this.tabs[next].id)
    // Selection follows focus, so the newly selected tab has to take it.
    const strip = this.host.nativeElement.querySelectorAll<HTMLElement>(".tab")
    strip[next]?.focus()
  }

  onNoteInput(value: string): void {
    this.noteDraft = value
    this.queueNote()
  }

  /** The title is saved with the text it names, on the same wait. */
  onNoteTitleInput(value: string): void {
    this.noteTitle = value
    this.queueNote()
  }

  private queueNote(): void {
    const target = this.selectedVerse
    if (target && this.book) {
      const pending = {
        bookId: this.book.id,
        target,
        text: this.noteDraft,
        title: this.noteTitle,
      }
      this.pendingNote = pending
      this.noteInput.next(pending)
    }
  }

  /** Leaving the box saves immediately rather than waiting out the debounce. */
  onNoteBlur(): void {
    if (this.pendingNote) {
      this.flushPendingNote()
      return
    }
    const target = this.selectedVerse
    if (target && this.book) {
      this.persistNote(this.book.id, target, this.noteDraft, this.noteTitle)
    }
  }

  /**
   * Writes out whatever is waiting, to the verse it was typed for.
   *
   * Silently while the panel is being destroyed: an emptied note offers to be
   * put back, and a snackbar whose undo would land on a panel that is gone
   * offers nothing.
   */
  private flushPendingNote(silently = false): void {
    const pending = this.pendingNote
    if (!pending) return
    this.pendingNote = undefined
    if (silently) {
      this.notesService.saveNote(
        pending.bookId,
        pending.target.chapterNumber,
        pending.target.number,
        pending.text,
        pending.title,
      )
      return
    }
    this.persistNote(
      pending.bookId,
      pending.target,
      pending.text,
      pending.title,
    )
  }

  /** The verse the panel is following: the chosen one, else the one on screen. */
  get activeVerse(): Verse["number"] | undefined {
    return this.selectedVerse?.number ?? this.visibleVerse
  }

  /**
   * Marking answers "is this the verse you chose", not "is this what happens
   * to be on screen". Scrolling still carries the panel along to the right
   * passage, but it marks nothing: a mark that moved by itself as the page
   * went past would be reporting the scroll position rather than a choice.
   */
  isCurrent(verseNumber: Verse["number"]): boolean {
    return this.selectedVerse?.number === verseNumber
  }

  /**
   * True for every passage holding the verse the reader chose. By its own
   * range, not by being the first to cover it: a division's references and a
   * passage's can start and end on the same verses, and both are about it.
   */
  isCurrentGroup(group: ReferenceGroup): boolean {
    const selected = this.selectedVerse?.number
    return (
      selected !== undefined &&
      selected >= group.verseNumber &&
      selected <= group.lastVerse
    )
  }

  /** The passage a verse falls in, whether the reader chose it or scrolled to it. */
  private groupCovering(
    verseNumber: Verse["number"],
  ): ReferenceGroup | undefined {
    return this.referenceGroups.find(
      (group) =>
        verseNumber >= group.verseNumber && verseNumber <= group.lastVerse,
    )
  }

  /**
   * The verse as it is printed, which is not always where it is stored: a
   * supplement's "A1" sits at a position past the chapter's own verses. The
   * position keys marks, notes and links; only what is read and quoted says
   * the printed number.
   */
  verseLabel(verse: Verse): string {
    const chapter = this.chapter?.number ?? ""
    // Verse 0 is the chapter's front matter, where this edition prints the
    // heading and the parallels for the passage that opens the chapter.
    // Those cover the chapter, not its first verse — and "1,0" is not a
    // reference anyone writes — so they are named by the chapter alone.
    return verse.number > 0
      ? `${chapter},${verse.numberLabel || verse.number}`
      : `Capítulo ${chapter}`
  }

  noteLabel(note: VerseNote): string {
    // Only the open chapter's verses are known here; a note in another one is
    // named by its position, as it was before.
    const verse = this.openChapterVerse(note)
    return `${note.chapter},${verse?.numberLabel || note.verse}`
  }

  /** The verse a note is on, when it is in the chapter open beside the panel. */
  private openChapterVerse(note: VerseNote): Verse | undefined {
    return note.bookId === this.book?.id &&
      note.chapter === this.chapter?.number
      ? this.chapter?.verses?.find(({ number }) => number === note.verse)
      : undefined
  }

  parseFootnote(footnote: _Footnote): (string | BibleReference)[] {
    return parseReferences(
      this.bibleRef,
      footnote.text,
      this.book?.id ?? "",
      this.chapter?.number,
    )
  }

  /** Where a reference inside a footnote points. */
  footnoteLink(reference: BibleReference): (string | number)[] {
    const target = this.bookService.findBook(reference.book)
    return ["/", this.bookService.getUrlAbrv(target), reference.chapter]
  }

  footnoteQueryParams(reference: BibleReference) {
    return getVerseQueryParams(reference.verses, reference.crossChapter)
  }

  isReference(part: string | BibleReference): part is BibleReference {
    return typeof part === "object"
  }

  /**
   * Builds the reverse index and shows what cites this verse. Asked for
   * explicitly: the answer needs the whole corpus, and a reader who has not
   * downloaded it should not have a Bible fetched under them for a panel
   * section they did not open.
   */
  /**
   * Whether this is the installed app, which stores the Bible by design and
   * fetches it by itself; in a browser tab nothing does, so the reader is
   * offered the download and the way to take it away again.
   */
  get installedApp(): boolean {
    return (
      Capacitor.isNativePlatform() ||
      (typeof window !== "undefined" &&
        window.matchMedia?.("(display-mode: standalone)").matches === true)
    )
  }

  /** The reader's own choice, with the size said: nothing is fetched unasked. */
  async downloadText(): Promise<void> {
    this.downloading = true
    this.cdr.markForCheck()
    try {
      await this.offlineData.preloadAllBooksAndChapters("study")
    } finally {
      this.downloading = false
    }
    if (!(await this.offlineData.isBibleStored())) {
      void this.announcer.announce("Não foi possível descarregar o texto.")
      this.cdr.markForCheck()
      return
    }
    await this.showIncoming()
  }

  /** Gives the space back, and forgets the index built from the text. */
  async removeText(): Promise<void> {
    await this.offlineData.removeStoredBible()
    this.reverseRefs.reset()
    this.incomingState = this.reverseRefs.state
    this.incoming = []
    void this.announcer.announce("Texto removido deste navegador.")
    this.cdr.markForCheck()
  }

  async showIncoming(): Promise<void> {
    this.incomingState = "building"
    this.cdr.detectChanges()
    await this.reverseRefs.ensureIndex()
    this.incomingState = this.reverseRefs.state
    this.loadIncoming()
    this.cdr.detectChanges()
    // The answer replaces "A procurar…" on screen and nothing more: said
    // aloud, or a reader who cannot see the panel never learns it arrived.
    void this.announcer.announce(
      this.incomingState === "unavailable"
        ? "Precisa da Bíblia guardada neste dispositivo."
        : this.incoming.length === 0
          ? "Nenhuma referência cruzada nem nota de rodapé da edição cita este versículo."
          : this.incoming.length === 1
            ? "1 passagem cita este versículo."
            : `${this.incoming.length} passagens citam este versículo.`,
    )
  }

  private loadIncoming(): void {
    const verse = this.selectedVerse
    this.incomingState = this.reverseRefs.state
    this.incoming =
      verse && this.book && this.reverseRefs.state === "ready"
        ? this.reverseRefs.incomingFor(
            this.book.id,
            verse.chapterNumber,
            verse.number,
          )
        : []
  }

  /** Marks the selected verse, or takes the mark off if it is the same one. */
  toggleHighlight(color: HighlightColor): void {
    const verse = this.selectedVerse
    if (!verse || !this.book) return
    this.highlights.toggle(
      this.book.id,
      verse.chapterNumber,
      verse.number,
      color,
    )
    this.cdr.detectChanges()
  }

  private loadSelectedHighlight(): void {
    const verse = this.selectedVerse
    this.selectedHighlight =
      verse && this.book
        ? this.highlights.colorFor(
            this.book.id,
            verse.chapterNumber,
            verse.number,
          )
        : undefined
  }

  onNoteQuery(query: string): void {
    this.noteQuery = query
    this.noteSearch.next(query)
  }

  private runNoteSearch(query: string): void {
    this.noteSearchSubscription?.unsubscribe()
    this.noteSearchSubscription = this.notesService
      .search(query)
      .subscribe((matches) => {
        this.noteMatches = matches
        this.cdr.markForCheck()
      })
  }

  /**
   * Runs the reader's search, on Enter rather than as they type: this one goes
   * to the server, and a semantic search of the whole Bible is not something
   * to fire off once per keystroke.
   */
  onSearchSubmit(text: string): void {
    const query = text.trim()
    this.searchQuery = query
    this.searchSubscription?.unsubscribe()
    // A page still on its way was cancelled with it, and the handlers that
    // would have ended its "A carregar…" were cancelled too.
    this.searchLoadingMore = false
    if (!query) {
      this.searchResults = []
      this.searchTotal = 0
      this.searchState = "idle"
      return
    }

    this.searchState = "searching"
    this.searchResults = []
    this.cdr.markForCheck()

    // A reference, or a book's name, is somewhere to go rather than words to
    // look for. The search service says which: this box used to have a copy
    // of its own, which did not know, so "Mt 22,37" listed verses with a 22
    // in them.
    this.searchSubscription = this.searchService
      .run(query, SEARCH_RESULT_LIMIT)
      .subscribe({
        next: (outcome) => {
          if (outcome.kind === "destination") {
            this.searchState = "idle"
            // The panel changes nothing the reader can hear: say where it went.
            void this.announcer.announce(`${outcome.label} aberto.`)
            void this.router.navigate(
              outcome.link,
              outcome.queryParams ? { queryParams: outcome.queryParams } : {},
            )
          } else if (outcome.kind === "missing") {
            this.searchState = "missing"
            void this.announcer.announce(`${query} não existe.`)
          } else if (outcome.kind === "psalmChoice") {
            this.psalmOptions = outcome.options
            this.searchState = "psalm"
            void this.announcer.announce(
              `Qual salmo procura? ${outcome.options
                .map((option) => `${option.label}, ${option.note}`)
                .join("; ")}.`,
            )
          } else if (outcome.kind === "nothingStored") {
            this.searchState = "nothingStored"
            void this.announcer.announce(NOTHING_STORED)
          } else {
            this.searchTotal = outcome.total
            this.searchResults = outcome.hits
            this.searchPage = outcome.page
            this.searchEngine = outcome.engine
            this.searchState = "done"
            void this.announcer.announce(
              outcome.hits.length
                ? this.searchSummary
                : `Nada encontrado para ${query}.`,
            )
          }
          this.cdr.markForCheck()
        },
        error: () => {
          this.searchResults = []
          this.searchTotal = 0
          this.searchState = "failed"
          void this.announcer.announce("Não foi possível procurar agora.")
          this.cdr.markForCheck()
        },
      })
  }

  /** The next page of the same search, added below what is already listed. */
  loadMoreResults(): void {
    if (this.searchLoadingMore || !this.searchQuery) return
    this.searchLoadingMore = true
    this.cdr.markForCheck()
    this.searchSubscription?.unsubscribe()
    this.searchSubscription = this.searchService
      .page(
        this.searchQuery,
        this.searchPage + 1,
        SEARCH_RESULT_LIMIT,
        this.searchEngine,
      )
      .subscribe({
        next: (outcome) => {
          if (outcome.kind === "results") {
            const listed = new Set(this.searchResults.map((hit) => hit.key))
            this.searchResults = [
              ...this.searchResults,
              ...outcome.hits.filter((hit) => !listed.has(hit.key)),
            ]
            this.searchPage = outcome.page
            this.searchTotal = outcome.total
          }
          this.searchLoadingMore = false
          this.cdr.markForCheck()
          void this.announcer.announce(this.searchSummary)
        },
        error: () => {
          this.searchLoadingMore = false
          this.cdr.markForCheck()
          void this.announcer.announce(
            "Não foi possível carregar mais resultados.",
          )
        },
      })
  }

  /** What answered, in the reader's terms. */
  get searchEngineNote(): string {
    return this.searchEngine === "stored"
      ? "Palavras no texto guardado neste dispositivo."
      : "Pesquisa no servidor, por sentido."
  }

  /** A search hit, read beside the chapter instead of instead of it. */
  openHitBeside(hit: SearchHit): void {
    this.openBeside.emit({
      key: hit.key,
      label: hit.reference,
      bookId: hit.bookId,
      chapterNumber: hit.chapterNumber,
      verseStart: hit.number,
      link: hit.link,
      queryParams: hit.queryParams,
    })
  }

  /** A passage that cites the verse, read beside the chapter. */
  openCitationBeside(entry: IncomingReference): void {
    this.openBeside.emit({
      key: entry.key,
      label: entry.label,
      bookId: entry.bookId,
      chapterNumber: entry.chapterNumber,
      verseStart: entry.queryParams?.["verseStart"],
      link: entry.link,
      queryParams: entry.queryParams,
    })
  }

  /**
   * What the search found, and how much of it is on screen: the panel lists a
   * page of results, and a bare total would promise a list that is not there.
   */
  get searchSummary(): string {
    const shown = this.searchResults.length
    if (this.searchTotal > shown) {
      return `Primeiros ${shown} de ${this.searchTotal} resultados`
    }
    return shown === 1 ? "1 resultado" : `${shown} resultados`
  }

  /**
   * Asks for a reference to be opened beside the chapter. Only what names and
   * locates the passage is passed on: the preview the panel holds is three
   * verses, and the column beside the text shows the whole chapter.
   */
  onOpenBeside(reference: ReferenceEntry): void {
    this.openBeside.emit({
      key: reference.key,
      label: reference.label,
      bookId: reference.bookId,
      chapterNumber: reference.chapterNumber,
      verseStart: reference.verseStart,
      verseEnd: reference.verseEnd,
      runsOn: reference.runsOn,
      link: reference.link,
      queryParams: reference.queryParams,
    })
  }

  /** Where a note's own verse lives, so a search result can be opened. */
  noteLink(note: VerseNote): (string | number)[] {
    const book = this.bookService.findBook(note.bookId)
    return [
      "/",
      this.bookService.getUrlAbrv(book),
      this.bookService.getChapterUrlSegment(note.chapter),
    ]
  }

  noteQueryParams(note: VerseNote): Record<string, string | number> {
    const verse = this.openChapterVerse(note)
    // shortcut: a note in a chapter that is not open has only its stored
    // number, which is the printed one everywhere but Ester and Ben Sira 1.
    return {
      verseStart: verse
        ? verseRefValue(verse, note.bookId, note.chapter)
        : note.verse,
    }
  }

  /** "Mateus 22,37" — how a note in another book is named in the results. */
  noteReference(note: VerseNote): string {
    const book = this.bookService.findBook(note.bookId)
    return `${book.shortName} ${note.chapter},${note.verse}`
  }

  /**
   * The address of the chosen verse, on the clipboard: what to send someone so
   * that they land on it rather than at the top of the chapter, without any of
   * the reader's own note, which is theirs and stays on this device.
   */
  async copyLink(): Promise<void> {
    const verse = this.selectedVerse
    if (!verse || !this.book) return
    const path = [
      this.bookService.getUrlAbrv(this.book),
      this.bookService.getChapterUrlSegment(verse.chapterNumber),
    ].join("/")
    const pathname = `/${path}`
    const search = `?verseStart=${verseRefValue(verse, this.book.id, verse.chapterNumber)}`
    await this.copyWithFeedback(
      // The public site's address in the apps, which serve themselves from a
      // localhost origin that is no use to whoever is sent the link.
      shareableUrl({
        href: `${window.location.origin}${pathname}${search}`,
        pathname,
        search,
        hash: "",
      }),
      "linkCopied",
      "Ligação copiada.",
      "Não foi possível copiar a ligação.",
    )
  }

  /**
   * The note being written, on the clipboard: when the browser will not keep
   * it, this is the one way left to not lose it.
   */
  async copyNote(): Promise<void> {
    const text = this.noteDraft.trim()
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      void this.announcer.announce("Nota copiada.")
    } catch {
      void this.announcer.announce("Não foi possível copiar a nota.")
    }
  }

  /**
   * Puts the verse on the clipboard the way it would be quoted: the words,
   * then the reference. Study means quoting, and retyping a reference by hand
   * is where the wrong one comes from.
   */
  async copySelectedVerse(): Promise<void> {
    const verse = this.selectedVerse
    if (!verse || !this.book) return

    const text = StudyPanelComponent.plainText(verse)
    const reference = `${this.book.shortName} ${this.selectedVerseLabel}`
    await this.copyWithFeedback(
      formatPassage(text, reference),
      "copied",
      `${reference} copiado.`,
      // Clipboard permission refused, or no clipboard at all: the verse is
      // still on screen to select by hand, so nothing is thrown over the
      // text — but a reader who cannot see that the label never changed is
      // told that it did not work.
      "Não foi possível copiar.",
    )
  }

  /**
   * The verse the way a footnote cites it — in quotation marks, with the full
   * book name and the edition — for the reader who pastes into a sermon,
   * an essay or a bulletin and would otherwise type the credit by hand. A
   * psalm also gets its liturgical number, as leaflets use that one.
   */
  async copyAsCitation(): Promise<void> {
    const verse = this.selectedVerse
    if (!verse || !this.book) return
    const reference = `${this.book.name} ${this.selectedVerseLabel}`
    const psalm = this.book.id === PSALMS_BOOK_ID ? this.chapter?.number : null
    const liturgical = psalm
      ? liturgicalPsalmNumberAt(psalm, verse.number)
      : null
    await this.copyWithFeedback(
      formatCitation(
        StudyPanelComponent.plainText(verse),
        reference,
        liturgical ? `${liturgical},${verse.number}` : undefined,
      ),
      "citationCopied",
      `${reference} copiado como citação.`,
      "Não foi possível copiar a citação.",
    )
  }

  /** Puts text on the clipboard, shows the button's "done" state for a moment and says so. */
  private async copyWithFeedback(
    text: string,
    flag: "copied" | "linkCopied" | "citationCopied",
    done: string,
    failed: string,
  ): Promise<void> {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      void this.announcer.announce(failed)
      return
    }
    this[flag] = true
    this.cdr.markForCheck()
    void this.announcer.announce(done)
    clearTimeout(this.copiedTimers[flag])
    this.copiedTimers[flag] = setTimeout(() => {
      this[flag] = false
      this.cdr.markForCheck()
    }, COPIED_FEEDBACK_MS)
  }

  private persistNote(
    bookId: Book["id"],
    verse: Verse,
    text: string,
    title = "",
  ): void {
    const chapter = verse.chapterNumber
    const before = this.notesService.getNote(bookId, chapter, verse.number)
    this.notesService.saveNote(bookId, chapter, verse.number, text, title)
    if (!before || text.trim()) return

    // Emptying the box is how a note is deleted, which makes deleting one a
    // slip of the hand away — select all, and a key. It can be taken back.
    this.snackBar
      .open("Nota apagada", "Anular", { duration: UNDO_WINDOW_MS })
      .onAction()
      .subscribe(() => {
        // Only where the verse is still without a note: one written since is
        // the reader's newer choice, and taking back the deletion is not a
        // reason to write over it.
        if (this.notesService.getNote(bookId, chapter, verse.number)) return
        this.notesService.saveNote(
          bookId,
          chapter,
          verse.number,
          before.text,
          before.title,
        )
        // Back in the box too, if the reader is still on that verse.
        this.loadNoteDraft()
        this.cdr.markForCheck()
      })
  }

  private loadNoteDraft(): void {
    const verse = this.selectedVerse
    if (!verse || !this.book) {
      this.noteDraft = ""
      this.noteTitle = ""
      return
    }
    const note = this.notesService.getNote(
      this.book.id,
      verse.chapterNumber,
      verse.number,
    )
    this.noteDraft = note?.text ?? ""
    this.noteTitle = note?.title ?? ""
  }

  /**
   * Brings the followed verse's entries into view, so neither picking a verse
   * nor scrolling past one leaves the reader hunting down the column for it.
   * The panel scrolls, not the page: scrollIntoView would drag the text
   * column along with it.
   */
  private scrollActiveIntoView(): void {
    if (
      typeof requestAnimationFrame === "undefined" ||
      this.followFrame !== undefined
    )
      return
    // Worked out once the panel has drawn, not now: a selection can ask for
    // another tab in the very pass that brought it, and the entries to look
    // for are not on the page until that tab is.
    this.followFrame = requestAnimationFrame(() => {
      this.followFrame = undefined
      this.followActiveVerse()
    })
  }

  private followActiveVerse(): void {
    const active = this.activeVerse
    // Folded, the content is not displayed: every offset reads 0, nothing
    // would move, and the anchor would be taken for placed all the same.
    if (active === undefined || this.collapsed) return
    // References are keyed by the verse that carries them, which for a verse
    // in the middle of a passage is an earlier one — scroll to the group
    // covering the reader, not to a verse the panel never lists. Follows the
    // scroll as well as a selection, which is why it asks groupCovering
    // rather than what is marked.
    const covering = this.groupCovering(active)
    const anchor =
      this.activeTab === "references" && covering
        ? covering.verseNumber
        : this.nearestAnchorAt(active)
    if (anchor === undefined) return
    // Every verse scrolled past reports a change, but most of them sit in the
    // passage already on screen. Scrolling only when the entry actually
    // changes is what keeps this from re-issuing a scroll on every verse and
    // stuttering the panel.
    if (anchor === this.scrolledAnchor) return
    this.scrolledAnchor = anchor

    const element: HTMLElement | null = this.host.nativeElement.querySelector(
      `[data-verse="${anchor}"]`,
    )
    const body = element?.closest(".tab-body") as HTMLElement | null
    if (!element || !body) return
    // Before deciding whether to move: the reader may take hold of a panel
    // that has never had to glide anywhere.
    this.yieldToReader(body)

    const target = StudyPanelComponent.scrollTargetFor(
      body.scrollTop,
      body.clientHeight,
      element.offsetTop - body.offsetTop,
      element.offsetHeight,
    )
    // Already on screen: the reader can see the passage's references, so
    // moving them would be motion for its own sake.
    if (target === null) return
    this.glideTo(body, target)
  }

  /**
   * Where the panel should scroll to bring an entry into view, or null when
   * it is already there.
   *
   * Only moves when it has to, and only as far as it has to. Re-anchoring
   * every entry to the top meant the panel lurched at each passage boundary
   * even when the next passage was already a line below the last.
   */
  static scrollTargetFor(
    viewTop: number,
    viewHeight: number,
    elementTop: number,
    elementHeight: number,
    margin = SCROLL_MARGIN,
  ): number | null {
    const viewBottom = viewTop + viewHeight
    const elementBottom = elementTop + elementHeight

    if (
      elementTop >= viewTop + margin &&
      elementBottom <= viewBottom - margin
    ) {
      return null
    }
    // Above the fold, or taller than the space left: bring its top to just
    // inside the top edge. Below it: lift it just inside the bottom edge, so
    // the panel travels the shortest distance that shows the entry.
    if (
      elementTop < viewTop + margin ||
      elementHeight > viewHeight - margin * 2
    ) {
      return Math.max(0, elementTop - margin)
    }
    return elementBottom - viewHeight + margin
  }

  /**
   * Scrolls the panel by hand rather than through `behavior: "smooth"`, whose
   * pace the browser chooses: a long jump between distant passages arrived
   * too fast to follow. Here the pace grows with the distance, within bounds,
   * so a short move stays brisk and a long one stays readable.
   *
   * It is a critically damped spring rather than a timed curve, for the one
   * thing a timed curve cannot do: be given a new target while it is moving.
   * The panel follows the reading position, so its target changes every few
   * verses while the text scrolls; an ease-out restarted on each change sets
   * off at full speed from a standstill every time, which read as a stutter.
   * The spring keeps the speed it has and bends towards the new target.
   */
  private glideTo(body: HTMLElement, target: number): void {
    if (StudyPanelComponent.prefersReducedMotion()) {
      this.stopGlide()
      body.scrollTop = target
      return
    }

    const running = this.glide?.body === body ? this.glide : undefined
    const position = running?.position ?? body.scrollTop
    const distance = Math.abs(target - position)
    if (!running && distance < 2) return

    const response =
      Math.min(
        MAX_SCROLL_MS,
        Math.max(MIN_SCROLL_MS, distance * SCROLL_MS_PER_PIXEL),
      ) / 1000

    if (running) {
      // Already moving: only where it is going changes.
      running.target = target
      running.response = response
      return
    }

    this.yieldToReader(body)
    this.glide = { body, target, response, position, velocity: 0 }
    // Timed by the frames' own clock, from the first one: measured against
    // any other, the first step can come out negative and throw the spring.
    let last: number | undefined
    const step = (now: number) => {
      const glide = this.glide
      if (!glide) return
      // The reader moved it by some means the listeners did not see — the
      // scrollbar, a find-in-page. It is theirs; writing the spring's own
      // position back would pull it out of their hands.
      if (Math.abs(glide.body.scrollTop - glide.position) > 2) {
        this.stopGlide()
        return
      }

      const dt =
        last === undefined
          ? 1 / 60
          : Math.min(MAX_FRAME_SECONDS, Math.max(0, (now - last) / 1000))
      last = now
      // The closed form of a critically damped spring over one frame, so a
      // slow frame costs accuracy nowhere and cannot make it overshoot.
      const omega = (2 * Math.PI) / glide.response
      const offset = glide.position - glide.target
      const drift = glide.velocity + omega * offset
      const decay = Math.exp(-omega * dt)
      glide.position = glide.target + (offset + drift * dt) * decay
      glide.velocity = (drift - omega * (offset + drift * dt)) * decay

      const atRest =
        Math.abs(glide.position - glide.target) < REST_DISTANCE &&
        Math.abs(glide.velocity) < REST_VELOCITY
      if (atRest) glide.position = glide.target
      glide.body.scrollTop = glide.position
      // What the element accepted, not what was asked of it: it rounds, and
      // it stops at its ends, and the takeover check above compares to this.
      if (atRest || Math.abs(glide.body.scrollTop - glide.position) > 1) {
        this.stopGlide()
        return
      }
      this.scrollFrame = requestAnimationFrame(step)
    }
    this.scrollFrame = requestAnimationFrame(step)
  }

  private stopGlide(): void {
    if (this.scrollFrame !== undefined) cancelAnimationFrame(this.scrollFrame)
    this.scrollFrame = undefined
    this.glide = undefined
  }

  /**
   * The glide gives way the moment the reader reaches for the panel. Without
   * this it wrote its own position over theirs on every frame, so a wheel
   * turn in the middle of a glide did nothing until the glide had finished.
   *
   * Native and passive rather than template bindings: a wheel event per
   * frame has no business running change detection.
   */
  private yieldToReader(body: HTMLElement): void {
    if (this.yielding.has(body)) return
    this.yielding.add(body)
    for (const name of TAKEOVER_EVENTS) {
      body.addEventListener(
        name,
        (event) => {
          // Pressing one of the panel's own controls — "Abrir ao lado", a
          // colour, "Copiar", the note box — is not scrolling it, and the
          // reader who does is still reading the chapter. A wheel moves the
          // panel whatever is under the pointer, so it always counts.
          if (event.type !== "wheel" && isControl(event.target, body)) return
          this.stopGlide()
          this.readerHoldsPanel = true
        },
        { passive: true },
      )
    }
  }

  /** Readers who ask for less motion get the jump, not the glide. */
  private static prefersReducedMotion(): boolean {
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
  }

  /**
   * The entry to scroll to when nothing sits on this exact verse: the last
   * one at or before it, so the list follows the reader down rather than
   * jumping only on the verses that happen to carry a note.
   */
  private nearestAnchorAt(
    verseNumber: Verse["number"],
  ): Verse["number"] | undefined {
    const anchors = Array.from(
      this.host.nativeElement.querySelectorAll<HTMLElement>("[data-verse]"),
    )
      .map((element) => Number(element.dataset["verse"]))
      .filter((number) => Number.isFinite(number))
    if (!anchors.length) return undefined

    let best: number | undefined
    for (const candidate of anchors) {
      if (candidate <= verseNumber) best = candidate
    }
    return best ?? anchors[0]
  }

  private watchChapterNotes(): void {
    this.notesSubscription?.unsubscribe()
    if (!this.book || !this.chapter) {
      this.chapterNotes = []
      return
    }
    this.notesSubscription = this.notesService
      .notesForChapter(this.book.id, this.chapter.number)
      .subscribe((notes) => {
        this.chapterNotes = notes
        // A note written elsewhere — another tab — is what the box should
        // hold: left as it was, leaving the box would write its old text back
        // over the new one (or delete it, from an empty box). Not while the
        // reader is typing in it, whose words are the newer.
        if (!this.pendingNote && !this.noteBoxHasFocus()) this.loadNoteDraft()
        this.cdr.markForCheck()
      })
  }

  private noteBoxHasFocus(): boolean {
    return !!this.host.nativeElement.querySelector(".note-box :focus")
  }

  /** Every footnote in the chapter, in the order the text prints them. */
  private buildFootnotes(): void {
    this.footnotes = (this.chapter?.verses ?? []).flatMap((verse) =>
      verse.text
        .filter((part): part is _Footnote => part.type === "footnote")
        .map((footnote) => ({ verseNumber: verse.number, footnote })),
    )
  }

  /** Every cross reference in the chapter, grouped by the verse printing it. */
  private buildReferences(): void {
    this.cancelReferenceRequests()
    this.referenceGroups = []
    this.scrolledAnchor = undefined
    if (!this.chapter) return

    const verses = this.chapter.verses ?? []
    const lastVerse = lastVerseNumber(verses)
    const sectionStarts = sectionStartsIn(verses)

    // Collected by the verse each passage *starts* at, which is not the verse
    // its references are printed on — see placeReferences.
    // A division's own references are kept apart from the first passage's,
    // which start at the same verse, by carrying the division's range as
    // their label — see divisionLabel.
    const byStart = new Map<
      string,
      {
        verseNumber: Verse["number"]
        label?: string
        entries: ReferenceEntry[]
      }
    >()
    const seen = new Set<string>()
    for (const placed of placeReferences(verses, sectionStarts)) {
      const { part, verse, startsAt, underMajorHeading } = placed

      const extracted = this.bibleRef.extract(
        part.text,
        verse.bookId,
        verse.chapterNumber,
      )
      // The extent of the division this block belongs to, once its opening
      // range has named it.
      let division: string | undefined
      for (const [position, reference] of extracted.entries()) {
        // findBook falls back to the About page for anything it cannot
        // resolve; listed, that was an "About 25" entry fetching a chapter
        // of the About page. A parse artefact is not a passage.
        if (this.bookService.findBook(reference.book).id === "about") continue
        const entries = this.toEntries(reference)
        // A block under a major heading opens with the range that heading
        // covers, and may go on to a passage worth reading beside it:
        // Matthew's "(1,1-2,23; ver Lc 1,5-2,52)" is this division's own
        // extent and then the parallel gospel. The extent is not a
        // reference — it is what the references after it are references
        // *for*, so it becomes their heading in the panel.
        if (
          underMajorHeading &&
          position === 0 &&
          entries[0].bookId === verse.bookId
        ) {
          division = StudyPanelComponent.divisionLabel(reference)
          continue
        }
        const groupKey = division ? `${startsAt}|${division}` : `${startsAt}`
        for (const entry of entries) {
          // The same passage can be cited twice (two references blocks either
          // side of a quote); list it once.
          const key = `${groupKey}:${entry.key}`
          if (seen.has(key)) continue
          seen.add(key)
          const group = byStart.get(groupKey)
          if (group) {
            group.entries.push(entry)
          } else {
            byStart.set(groupKey, {
              verseNumber: startsAt,
              label: division,
              entries: [entry],
            })
          }
        }
      }
    }

    const groups: ReferenceGroup[] = Array.from(byStart.values())
      .sort((a, b) => a.verseNumber - b.verseNumber)
      .map((group) => {
        const nextStart = sectionStarts.find(
          (start) => start > group.verseNumber,
        )
        const endsAt = nextStart === undefined ? lastVerse : nextStart - 1
        return {
          verseNumber: group.verseNumber,
          // A division names its own extent; a passage is named by where it
          // runs from and to.
          label: group.label ?? this.passageLabel(group.verseNumber, endsAt),
          entries: group.entries,
          lastVerse: endsAt,
        }
      })

    this.referenceGroups = groups
    this.fetchReferenceTexts(groups)
  }

  /** "1,8-22" — the passage a group of references covers. */
  private passageLabel(
    startsAt: Verse["number"],
    endsAt: Verse["number"],
  ): string {
    const chapter = this.chapter?.number ?? ""
    return endsAt > startsAt
      ? `${chapter},${startsAt}-${endsAt}`
      : `${chapter},${startsAt}`
  }

  /**
   * A reference that lists verses — "Mc 12,1.5-7", "Ex 20,13.14" — is one
   * entry for each, each with its own label, link and quoted text: the query
   * parameters have room for one range, so the rest were dropped, and "Citado
   * em" already counts every one of them.
   */
  private toEntries(reference: BibleReference): ReferenceEntry[] {
    const listed = reference.verses ?? []
    if (listed.length < 2) return [this.toEntry(reference)]
    return listed.map((item) => this.toEntry({ ...reference, verses: [item] }))
  }

  private toEntry(reference: BibleReference): ReferenceEntry {
    const target = this.bookService.findBook(reference.book)
    const params = getVerseQueryParams(reference.verses, reference.crossChapter)
    // A run of whole chapters names both ends; anything else names verses.
    if (reference.endChapter) {
      return {
        verses: [],
        key: `${target.id}:${reference.chapter}-${reference.endChapter}`,
        label: `${target.shortName} ${reference.chapter}-${reference.endChapter}`,
        bookId: target.id,
        chapterNumber: reference.chapter,
        link: ["/", this.bookService.getUrlAbrv(target), reference.chapter],
        queryParams: null,
      }
    }

    // A range that runs out of its chapter names where it ends as well as
    // where it starts: "Lucas 1,5-2,52", not "Lucas 1,5".
    const cross = reference.crossChapter
    if (cross) {
      const ends = `${cross.startChapter},${cross.startVerse}-${cross.endChapter},${cross.endVerse}`
      return {
        verses: [],
        key: `${target.id}:${ends}`,
        label: `${target.shortName} ${ends}`,
        bookId: target.id,
        chapterNumber: cross.startChapter,
        verseStart: cross.startVerse,
        // It is cited to the end of this chapter and into the next, so the
        // preview quotes its opening the way any long passage's is quoted.
        runsOn: true,
        link: ["/", this.bookService.getUrlAbrv(target), cross.startChapter],
        queryParams: params,
      }
    }

    const verseLabel = params?.verseEnd
      ? `${params.verseStart}-${params.verseEnd}`
      : params?.verseStart
    return {
      verses: [],
      key: `${target.id}:${reference.chapter}:${verseLabel ?? ""}`,
      // shortName, not name: the panel is a narrow column, and "Evangelho de
      // São Marcos 12,28-34" wraps to three lines where "Marcos" does not.
      label: verseLabel
        ? `${target.shortName} ${reference.chapter},${verseLabel}`
        : `${target.shortName} ${reference.chapter}`,
      bookId: target.id,
      chapterNumber: reference.chapter,
      verseStart: params?.verseStart,
      verseEnd: params?.verseEnd,
      link: ["/", this.bookService.getUrlAbrv(target), reference.chapter],
      queryParams: params,
    }
  }

  /**
   * Fills in the opening verses each reference points at, so the reader can
   * weigh a parallel without leaving the chapter. At most MAX_QUOTED_VERSES
   * of a range, with the rest left to the link, which every reference carries
   * whether or not its text could be fetched.
   *
   * Fetched a chapter at a time rather than a verse at a time. A chapter's
   * references cluster into far fewer chapters than verses (the synoptic
   * parallels of one passage often share one), requests for the same
   * chapter in flight are shared by BibleApiService, and it is the same
   * request the reader makes anyway if they follow the link. What comes back
   * is kept here, since that service keeps nothing once a request settles.
   */
  private fetchReferenceTexts(groups: ReferenceGroup[]): void {
    const byChapter = new Map<string, ReferenceEntry[]>()
    for (const group of groups) {
      for (const entry of group.entries) {
        // Entries with no verse cite a whole chapter, and are fetched too:
        // the chapter is what they point at, and its opening verses are what
        // tell the reader whether it is the passage they had in mind.
        const key = `${entry.bookId}:${entry.chapterNumber}`
        const pending = byChapter.get(key)
        if (pending) {
          pending.push(entry)
        } else {
          byChapter.set(key, [entry])
        }
      }
    }

    // What the panel has quoted before, it quotes again without asking: a
    // reader going back and forth between two chapters was refetching every
    // chapter either of them cites, each time.
    const wanted: [string, ReferenceEntry[]][] = []
    for (const [key, entries] of byChapter) {
      const remembered = this.quotedChapters.get(key)
      if (!remembered) {
        wanted.push([key, entries])
        continue
      }
      for (const entry of entries) StudyPanelComponent.fill(entry, remembered)
    }

    // A few at a time. A chapter of a gospel cites dozens of others, and all
    // of them at once competed with the chapter the reader is waiting for.
    this.referenceRequests.push(
      from(wanted)
        .pipe(
          mergeMap(
            ([key, entries]) =>
              this.api
                .getChapter(entries[0].bookId, entries[0].chapterNumber)
                .pipe(
                  map((chapter) => ({ key, entries, chapter })),
                  // Offline, or a reference the API cannot resolve: the
                  // entries stay links, which is still the useful half.
                  catchError(() => of({ key, entries, chapter: undefined })),
                ),
            REFERENCE_FETCH_CONCURRENCY,
          ),
        )
        .subscribe(({ key, entries, chapter }) => {
          if (chapter) this.rememberQuoted(key, chapter)
          for (const entry of entries) {
            if (chapter) StudyPanelComponent.fill(entry, chapter)
            else entry.failed = true
          }
          this.cdr.markForCheck()
        }),
    )
  }

  private rememberQuoted(key: string, chapter: Chapter): void {
    this.quotedChapters.delete(key)
    this.quotedChapters.set(key, chapter)
    // A Map keeps insertion order, so its first key is the one longest unused.
    if (this.quotedChapters.size > QUOTED_CHAPTERS_KEPT) {
      const oldest = this.quotedChapters.keys().next().value
      if (oldest !== undefined) this.quotedChapters.delete(oldest)
    }
  }

  private cancelReferenceRequests(): void {
    for (const request of this.referenceRequests) request.unsubscribe()
    this.referenceRequests = []
  }

  /** Quotes the passage's opening verses onto the entry. */
  private static fill(entry: ReferenceEntry, chapter: Chapter): void {
    // Verse 0 is the chapter's front matter, not a verse to quote.
    const verses = (chapter.verses ?? []).filter((verse) => verse.number > 0)
    const start = entry.verseStart
    const wanted =
      start === undefined
        ? // A whole chapter: its opening verses stand for it, the same way
          // the opening of a long range does.
          verses
        : // A reference with no end verse cites a single verse, unless it
          // runs out of the chapter, in which case the rest of the chapter is
          // cited and then some.
          verses.filter(
            (verse) =>
              verse.number >= start &&
              (entry.runsOn === true ||
                verse.number <= (entry.verseEnd ?? start)),
          )
    if (!wanted.length) {
      entry.failed = true
      return
    }
    const quoted = wanted
      .slice(0, MAX_QUOTED_VERSES)
      .map((verse) => ({
        number: verse.number,
        lines: StudyPanelComponent.previewLines(verse),
        poetry: (verse.text ?? []).some((part) => part.type === "quote"),
      }))
      .filter((preview) => preview.lines.length > 0)

    // Prose verses run on, as they do in the chapter; a verse set as poetry
    // takes its own line, and so does the one after it.
    entry.verses = quoted.map((preview, index) => ({
      number: preview.number,
      lines: preview.lines,
      breakBefore:
        index > 0 && (preview.poetry || quoted[index - 1].poetry === true),
    }))
    entry.truncated = entry.runsOn === true || wanted.length > MAX_QUOTED_VERSES
  }

  /**
   * A verse as the panel quotes it: the lines it is set in, each a run of
   * words carrying whether it is small-capped.
   *
   * The parts arrive with their own spacing, so they are concatenated rather
   * than trimmed and rejoined — trimming each and putting a space between
   * them is what produced "o Senhor !" where the edition prints "o SENHOR!".
   * The zero-width space that opens poetry is dropped, being a format
   * character rather than a word.
   *
   * A quote or a paragraph opens a new line, as it does in the chapter: this
   * edition sets the scripture a verse quotes on its own line, and run
   * together it reads as "disse Deus alguma vez:Tu és meu Filho". Empty parts
   * are dropped before they can break anything — the paragraph that closes a
   * verse carries a newline and nothing else.
   */
  private static previewLines(verse: Verse): PreviewVerse["lines"] {
    const lines: PreviewVerse["lines"] = []
    let line: PreviewVerse["lines"][number] = []

    for (const part of verse.text ?? []) {
      if (
        part.type !== "text" &&
        part.type !== "quote" &&
        part.type !== "paragraph"
      ) {
        continue
      }
      const text = part.text.replace(/[\u200b-\u200d\ufeff]/g, "")
      if (!text.trim()) continue
      if (part.type !== "text" && line.length) {
        lines.push(line)
        line = []
      }
      line.push({
        text,
        allCaps: part.type === "text" && part.allCaps === true,
      })
    }
    if (line.length) lines.push(line)

    // Trim the ends of the quotation without touching the spacing inside it.
    const first = lines[0]?.[0]
    if (first) first.text = first.text.replace(/^\s+/, "")
    const lastLine = lines[lines.length - 1]
    const last = lastLine?.[lastLine.length - 1]
    if (last) last.text = last.text.replace(/\s+$/, "")
    return lines
  }

  /**
   * How a division's own range is printed — "1,1-2,23" — with no book named,
   * it being the book the reader is in.
   */
  private static divisionLabel(reference: BibleReference): string {
    const cross = reference.crossChapter
    if (cross) {
      return `${cross.startChapter},${cross.startVerse}-${cross.endChapter},${cross.endVerse}`
    }
    if (reference.endChapter) {
      return `${reference.chapter}-${reference.endChapter}`
    }
    const params = getVerseQueryParams(reference.verses, undefined)
    if (params?.verseEnd) {
      return `${reference.chapter},${params.verseStart}-${params.verseEnd}`
    }
    return params?.verseStart
      ? `${reference.chapter},${params.verseStart}`
      : `${reference.chapter}`
  }

  /** The readable words of a verse, for copying rather than for setting. */
  private static plainText(verse: Verse): string {
    return StudyPanelComponent.previewLines(verse)
      .map((line) => line.map((run) => run.text).join(""))
      .join("\n")
      .trim()
  }
}
