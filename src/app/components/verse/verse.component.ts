import { CommonModule, DOCUMENT } from "@angular/common"
import {
  AfterViewInit,
  afterNextRender,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  ElementRef,
  Injector,
  inject,
  input,
  OnChanges,
  OnDestroy,
  QueryList,
  SimpleChanges,
  ViewChild,
  ViewChildren,
} from "@angular/core"
import {
  MatBottomSheet,
  MatBottomSheetModule,
} from "@angular/material/bottom-sheet"
import { RouterModule } from "@angular/router"
import { Subscription } from "rxjs"
import { AutoScrollService } from "../../services/auto-scroll.service"
import { BackButtonService } from "../../services/back-button.service"
import {
  type BibleReference,
  BibleReferenceService,
} from "../../services/bible-reference.service"
import { BookService } from "../../services/book.service"
import { MARK_COLORS, MarksService } from "../../services/marks.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import { NativeFootnotesService } from "../../services/native-footnotes.service"
import { NotesService } from "../../services/notes.service"
import { StudyModeService } from "../../services/study-mode.service"
import { VerseSelectionService } from "../../services/verse-selection.service"
import { liturgicalPsalmNumber, PSALMS_BOOK_ID } from "../../utils/psalms"
import { splitReference } from "../../utils/verse-ref"
import { verseName } from "../../utils/verse-selection"
import { FootnotesBottomSheetComponent } from "../footnotes-bottom-sheet/footnotes-bottom-sheet.component"
import { VerseSectionComponent } from "../verse-section/verse-section.component"
import { getVerseQueryParams, parseReferences } from "./verse.utils"

/** Where a tap is for something else than choosing the verse. */
const NOT_A_VERSE_TAP =
  "a, .footnoteIndicator, .personalNote, [data-section-heading], verse-section, .references, .chapterNumber"

@Component({
  selector: "verse",
  imports: [
    CommonModule,
    RouterModule,
    MatBottomSheetModule,
    VerseSectionComponent,
  ],
  templateUrl: "./verse.component.html",
  styleUrls: ["./verse.component.css"],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  host: {
    "[class.supplement]": "data().supplement",
    "[class.verse-selected]": "selected()",
    "[attr.data-mark]": "mark() ?? null",
    "(pointerdown)": "onPointerDown()",
    "(click)": "onClick($event)",
  },
})
export class VerseComponent implements OnChanges, AfterViewInit, OnDestroy {
  private bibleRef = inject(BibleReferenceService)
  private bookService = inject(BookService)
  private bottomSheet = inject(MatBottomSheet)
  private cdr = inject(ChangeDetectorRef)

  /** Pre-computed index where the chapter number should be displayed, or -1 */
  chapterNumberDisplayIndex = -1

  /** Pre-computed: does this verse have footnotes? */
  hasFootnotes = false

  /**
   * Where an unnumbered verse with notes (Ester 1's Greek addition) shows
   * the notes marker, which has no verse number to sit beside: its first
   * run of text. -1 for every other verse. The marker is the one way to the
   * notes from the keyboard, a screen reader and the native apps.
   */
  unnumberedNotesAt = -1

  /** The marker's name: "Notas do versículo 3", or "Notas de Ester 1". */
  notesLabel = ""

  /** A psalm's liturgical number, which the edition prints in parentheses. */
  liturgicalNumber: string | null = null

  /** Groups for rendering - quotes and their continuations */
  displayGroups: DisplayGroup[] = []

  private resizeObserver: ResizeObserver | null = null
  private resizeObserverTimeout: ReturnType<typeof setTimeout> | null = null

  protected readonly splitReference = splitReference
  /** Pre-computed parsed references keyed by text index */
  parsedReferences: Map<number, (string | BibleReference)[]> = new Map()

  readonly data = input.required<Verse>()

  readonly chapterNumber = input<number>()

  readonly nextVerseStartsWithQuote = input(false)

  /**
   * Whether a tap or click chooses the verse (the selection bar's). Not for a
   * passage read beside the chapter in study mode: its verses are not the
   * chapter the bar and the panel work on, so they are left to be read, and
   * their notes marker opens the sheet.
   */
  readonly selectable = input(true)

  @ViewChildren("indentable")
  indentableElements!: QueryList<ElementRef<HTMLElement>>

  @ViewChild("chapterNumber")
  chapterNumberRef?: ElementRef<HTMLElement>

  private indentableSubscription: Subscription | undefined

  // Track the indentation state of each #indentable element by data-index
  // so the template can bind to this state rather than us directly mutating the DOM
  indentStates: Record<number, boolean> = {}

  private readonly backButton = inject(BackButtonService)

  /** The native apps show footnotes in a native sheet. */
  private readonly nativeFootnotes = inject(NativeFootnotesService)

  private readonly autoScroll = inject(AutoScrollService)
  private readonly document = inject(DOCUMENT)
  private readonly injector = inject(Injector)

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef)
  private readonly selection = inject(VerseSelectionService)
  private readonly studyMode = inject(StudyModeService)
  private readonly nativeChrome = inject(NativeChromeService)

  /** The tap under way began over a text selection, which it lets go. */
  private dismissingSelection = false

  onPointerDown(): void {
    this.dismissingSelection = !(
      this.document.getSelection()?.isCollapsed ?? true
    )
  }

  private readonly marks = inject(MarksService)

  /** Its highlight's colour, if it has one. */
  readonly mark = computed(() => this.marks.colorOf(this.data()))

  /** The reader's own note that starts here, if any (its pencil icon). */
  readonly note = computed(() => this.marks.noteOf(this.data()))
  private readonly notes = inject(NotesService)

  openNote(event: Event): void {
    event.preventDefault()
    this.notes.openAt(this.data())
  }

  /**
   * Android's WebView gives a toggle button (aria-pressed) no name, so there
   * the number is a plain button that says when it is chosen.
   */
  readonly android = /Android/.test(navigator.userAgent)

  /**
   * The number's name: "Versículo 3", an addition's "Versículo A1", and its
   * highlight, "sublinhado a azul".
   */
  readonly numberLabel = computed(() => {
    const color = MARK_COLORS.find((c) => c.id === this.mark())
    const chosen =
      this.android && this.selectable() && this.selected()
        ? ", selecionado"
        : ""
    const number = verseName(this.data()) + chosen
    return color
      ? `${number}, sublinhado a ${color.name.toLocaleLowerCase("pt")}`
      : number
  })

  /** Chosen for the selection bar. */
  readonly selected = computed(() => this.selection.isSelected(this.data()))

  ngOnChanges(_changes: SimpleChanges): void {
    const data = this.data()
    if (data) {
      this.chapterNumberDisplayIndex = this.computeChapterNumberIndex()
      this.hasFootnotes = data.text.some((t) => t.type === "footnote")
      this.unnumberedNotesAt =
        this.hasFootnotes && data.number === 0
          ? data.text.findIndex(
              (t, i) =>
                (t.type === "text" || t.type === "quote") &&
                t.text.trim() !== "" &&
                // As the template: a quote shows even inside a heading's runs.
                (!this.isInSection(data.text, i) || t.type === "quote"),
            )
          : -1
      this.notesLabel =
        data.number > 0
          ? `Notas do versículo ${data.numberLabel || data.number}`
          : `Notas de ${this.nativeFootnotes.title(data)}`
      this.liturgicalNumber =
        data.bookId === PSALMS_BOOK_ID
          ? (data.alternateNumber ?? liturgicalPsalmNumber(data.chapterNumber))
          : null
      this.parsedReferences = this.computeParsedReferences()
      this.displayGroups = this.computeDisplayGroups()
    }
  }

  ngAfterViewInit(): void {
    if (typeof window !== "undefined" && "ResizeObserver" in window) {
      this.setupResizeObserver()

      this.indentableSubscription = this.indentableElements.changes.subscribe(
        () => {
          this.updateIndentableElements()
        },
      )
    }
  }

  ngOnDestroy(): void {
    if (this.indentableSubscription) {
      this.indentableSubscription.unsubscribe()
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect()
      this.resizeObserver = null
    }
    if (this.resizeObserverTimeout) {
      clearTimeout(this.resizeObserverTimeout)
    }
  }

  private setupResizeObserver(): void {
    this.resizeObserver = new ResizeObserver(() => {
      // Debounce the calculation slightly to avoid excessive layout thrashing
      if (this.resizeObserverTimeout) {
        clearTimeout(this.resizeObserverTimeout)
      }
      this.resizeObserverTimeout = setTimeout(() => {
        this.updateIndentation()
      }, 50)
    })

    this.updateIndentableElements()
  }

  private updateIndentableElements(): void {
    if (!this.resizeObserver) return

    this.resizeObserver.disconnect()

    // Always observe the chapter number if it exists
    const chapterNumberEl = this.getChapterNumberEl()
    if (chapterNumberEl) {
      this.resizeObserver.observe(chapterNumberEl)
    }

    // Reset indent states – entries are computed by updateIndentation()
    this.indentStates = {}

    // Observe indentable elements
    this.indentableElements.forEach((el) => {
      if (el.nativeElement) {
        this.resizeObserver?.observe(el.nativeElement)
      }
    })

    this.updateIndentation()
  }

  private getChapterNumberEl(): HTMLElement | null {
    return this.chapterNumberRef?.nativeElement || null
  }

  private updateIndentation(): void {
    if (!this.indentableElements) return

    const chapterNumberEl = this.getChapterNumberEl()

    const newIndentStates: Record<number, boolean> = {}

    this.indentableElements.forEach((el) => {
      const element = el.nativeElement
      const dataIndexStr = element.getAttribute("data-index")
      if (dataIndexStr === null) return

      const i = parseInt(dataIndexStr, 10)

      if (!chapterNumberEl) {
        newIndentStates[i] = true
        return
      }

      // We still need to do getBoundingClientRect here, but because it's in a ResizeObserver
      // microtask/timeout and NOT in ngAfterViewChecked, it doesn't cause synchronous
      // layout thrashing during the Angular digest cycle.
      const chapterRect = chapterNumberEl.getBoundingClientRect()
      const elRect = element.getBoundingClientRect()
      // Use a small vertical buffer to avoid issues with display: block and line heights
      const isTouching =
        chapterRect.bottom > elRect.top + 2 &&
        chapterRect.top < elRect.bottom - 2

      newIndentStates[i] = !isTouching
    })

    // Only update if changes occurred to avoid unnecessary CD triggers
    const hasChanges =
      Object.keys(newIndentStates).length !==
        Object.keys(this.indentStates).length ||
      Object.keys(newIndentStates).some(
        (key) =>
          newIndentStates[Number(key)] !== this.indentStates[Number(key)],
      )
    if (hasChanges) {
      this.indentStates = newIndentStates
      this.cdr.detectChanges()
    }
  }

  getFirstTextType(): string | undefined {
    return this.data().text.find(
      (t) => t.type !== "footnote" && t.type !== "references",
    )?.type
  }

  isFirstDisplayableElement(index: number): boolean {
    const firstIdx = this.data().text.findIndex(
      (t) => t.type !== "footnote" && t.type !== "references",
    )
    return index === firstIdx
  }

  checkNextIsQuote(i: number): boolean {
    const sectionText = this.getDataForSection(i).text
    const lastElementIndex = i + sectionText.length - 1

    if (lastElementIndex + 1 < this.data().text.length) {
      const nextDisplayableIdx = this.data().text.findIndex(
        (t, idx) =>
          idx > lastElementIndex &&
          t.type !== "footnote" &&
          t.type !== "references",
      )

      if (nextDisplayableIdx !== -1) {
        return this.data().text[nextDisplayableIdx].type === "quote"
      }
    }

    return this.nextVerseStartsWithQuote()
  }

  checkNextIsParagraph(i: number): boolean {
    const sectionText = this.getDataForSection(i).text
    const lastElementIndex = i + sectionText.length - 1

    if (lastElementIndex + 1 < this.data().text.length) {
      const nextDisplayableIdx = this.data().text.findIndex(
        (t, idx) =>
          idx > lastElementIndex &&
          t.type !== "footnote" &&
          t.type !== "references",
      )

      if (nextDisplayableIdx !== -1) {
        return this.data().text[nextDisplayableIdx].type === "paragraph"
      }
    }
    return false
  }

  private computeChapterNumberIndex(): number {
    const data = this.data()
    if (data.chapterNumberStarts || data.supplementLetter) {
      // The heading that leads the last group: a later one in the same group
      // renders inside the first's section, with nothing of its own.
      const heading = data.text.reduce(
        (last, text, i) =>
          text.type === "section" &&
          text.tag === "s2" &&
          !this.isInSection(data.text, i)
            ? i
            : last,
        -1,
      )
      if (heading !== -1 || !data.supplementLetter) return heading
      // A supplement with no heading of its own: beside its first line.
      return data.text.findIndex(
        (text) =>
          (text.type === "text" || text.type === "quote") &&
          text.text.trim() !== "",
      )
    }
    if (data.number !== 0) return -1

    const hasS2 = data.text.some(
      (text) => text.type === "section" && text.tag === "s2",
    )

    for (let i = 0; i < data.text.length; i++) {
      const text = data.text[i]
      const isLast = i === data.text.length - 1

      if (
        (text.type === "section" && text.tag === "s2") ||
        (!hasS2 && isLast)
      ) {
        return i
      }
    }

    return -1
  }

  isInSection(data: TextType[], position: number): boolean {
    const beforeData = data.slice(0, position)

    for (let i = beforeData.length - 1; i >= 0; i--) {
      const currentData = beforeData[i]
      if (currentData.type === "section" && currentData.tag === "s2") {
        return true
      }
      if (currentData.type === "paragraph" || currentData.type === "quote") {
        return false
      }
    }
    return false
  }

  getDataForSection(i: number) {
    const afterText = this.data().text.slice(i)

    const sectionText = []

    for (let index = 0; index < afterText.length; index++) {
      if (
        afterText[index].type === "paragraph" ||
        (afterText[index].type === "quote" && index > 0)
      ) {
        break
      }
      sectionText.push(afterText[index])
    }

    return { ...this.data(), text: sectionText }
  }

  shouldShowParagraph(data: Verse, text: Paragraph, i: number): boolean {
    return (
      data.number > 0 &&
      ((data.text[i - 1]?.type !== "section" &&
        data.text[i - 1]?.type !== "references" &&
        (data.text[i - 1]?.type !== "paragraph" ||
          (data.text[i - 1]?.type === "paragraph" && text.text.length > 2))) ||
        data.bookId === "psa")
    )
  }

  private computeParsedReferences(): Map<number, (string | BibleReference)[]> {
    const map = new Map<number, (string | BibleReference)[]>()
    for (let i = 0; i < this.data().text.length; i++) {
      const t = this.data().text[i]
      if (t.type === "references") {
        map.set(i, parseReferences(this.bibleRef, t.text, this.data().bookId))
      }
    }
    return map
  }

  getVerseQueryParams = getVerseQueryParams

  getAbrv(book: string, chapter: number): string {
    return this.bookService.referenceUrlAbrv(book, chapter)
  }

  getQuoteIdentLevel(text: TextType): number {
    return text.type === "quote" ? text.identLevel : 0
  }

  /**
   * A tap on the verse's text or number chooses it (VerseSelectionService),
   * where the notes marker opens its notes. Not a tap on a link, a heading
   * or the parallel references; nor the one that ends a drag selecting text,
   * the reader is copying, or that only lets such a selection go; nor one on
   * the text while the apps' bars are away, which brings them back first.
   */
  onClick(event: MouseEvent): void {
    if (!this.selectable()) return
    const target = event.target as Element | null
    const dismissing = this.dismissingSelection
    this.dismissingSelection = false
    // A first click starts afresh: a double click takes back only the tap
    // its own first click made, none older (that click may have chosen
    // nothing, over a text selection or hidden bars).
    if (event.detail <= 1) this.selection.forgetTap()
    if (!target || this.data().number <= 0 || event.defaultPrevented) return
    if (target.closest(NOT_A_VERSE_TAP)) return
    // A double or triple click on this verse selects a word or a line to
    // copy: its first click's tap is taken back. One on another verse (a
    // quick second tap for a range) is a tap of its own.
    if (event.detail > 1 && this.selection.undoTap(this.data())) return
    const selection = this.document.getSelection()
    if (
      dismissing ||
      (selection &&
        !selection.isCollapsed &&
        selection.containsNode(this.host.nativeElement, true))
    ) {
      return
    }
    // The number is a button, which the bars leave alone: it always chooses.
    if (this.nativeChrome.barsHidden && !target.closest(".verseNumber")) return
    // The bars' own tap handler leaves a handled one alone.
    event.preventDefault()
    this.selection.tap(this.data())
  }

  /** Enter or Space on the number: no bars to bring back first. */
  chooseFromKeyboard(event: Event): void {
    if (!this.selectable()) return
    // Space would scroll the page too.
    event.preventDefault()
    this.selection.tap(this.data(), true)
  }

  /**
   * The Tab right after this verse was chosen from the keyboard goes to the
   * website's selection bar: last in the page, it was some 80 Tabs away.
   * Shift+Tab there comes back, and Tab then goes on to the next verse.
   */
  toActions(event: Event): void {
    if (
      (event as KeyboardEvent).shiftKey ||
      !this.selection.takeTabToActions(this.data())
    ) {
      return
    }
    // The apps' bars are native: nothing in the page to go to.
    if (this.nativeChrome.enabled) return
    event.preventDefault()
    const focusBar = () => {
      const bar = this.document.querySelector<HTMLElement>(
        "verse-selection-bar .bar button",
      )
      bar?.focus()
      return !!bar
    }
    // Right on the heels of Enter, the bar isn't drawn yet.
    if (!focusBar()) afterNextRender(focusBar, { injector: this.injector })
  }

  /**
   * The marker beside the number. In study mode the notes are a column already
   * on screen, so it chooses the verse and asks that column for them, rather
   * than covering the three of them with a sheet. Only once that column is
   * drawn (its chunk may still be on its way), and not for verse 0, the
   * chapter's front matter: there is no verse to choose, so its notes stay in
   * the sheet.
   */
  onFootnoteMarkerClick(event: Event): void {
    const verse = this.data()
    if (
      !this.studyMode.layoutDrawn() ||
      verse.number <= 0 ||
      !this.selectable()
    ) {
      this.toggleFootnotes(event)
      return
    }
    // The notes of this verse, so the pick becomes this verse alone: added to
    // one chosen elsewhere it would make a range, and the panel follows the
    // range's first verse, not the one whose marker was clicked.
    const chosen = this.selection.verses()
    if (chosen.length !== 1 || chosen[0] !== verse) {
      this.selection.clear()
      this.selection.tap(verse)
    }
    this.studyMode.showInPanel("footnotes")
  }

  toggleFootnotes(event?: Event): void {
    const footnotes = this.data().text.filter((t) => t.type === "footnote")
    if (footnotes.length === 0) return
    // Auto-scroll would carry the verse away under the notes as they're read.
    // It stays stopped once they close: ▶ plays it on from there.
    this.autoScroll.stop()
    // The marker and the pencil open the one sheet: the footnotes, and the
    // reader's note (or room to write one).
    if (this.notes.openForFootnotes(this.data(), footnotes)) return
    if (this.nativeFootnotes.enabled) {
      this.nativeFootnotes.open(footnotes, this.data())
      return
    }
    // Capture the marker that opened the sheet so we can restore focus to it
    // ourselves. We disable Material's automatic restoreFocus because its
    // .focus() scrolls the marker into view, which in paged (column) mode
    // yanks the reader back to the start of the chapter. Refocusing with
    // preventScroll keeps a11y intact without moving the page. Opened from
    // the text, which takes no focus, it goes to the verse's marker.
    const opener = event?.currentTarget as HTMLElement | null
    const trigger =
      opener && opener.tabIndex >= 0
        ? opener
        : this.host.nativeElement.querySelector<HTMLElement>(
            ".footnoteIndicator[tabindex='0']",
          )
    const ref = this.bottomSheet.open(FootnotesBottomSheetComponent, {
      data: { footnotes, verse: this.data() },
      ariaLabel: `Notas de ${this.nativeFootnotes.title(this.data())}`,
      ariaModal: true,
      restoreFocus: false,
    })
    this.backButton.closeOnBack(ref)
    ref.afterDismissed().subscribe(() => {
      trigger?.focus({ preventScroll: true })
    })
  }

  /**
   * The USFM leaves empty text and poetry elements that would render as stray
   * blank lines. An empty paragraph element is kept: it IS the paragraph break.
   */
  private static isBlank(text: TextType): boolean {
    return (
      (text.type === "quote" || text.type === "text") && text.text.trim() === ""
    )
  }

  private computeDisplayGroups(): DisplayGroup[] {
    const groups: DisplayGroup[] = []
    let currentGroup: DisplayGroup | null = null

    const parts = this.data().text
    parts.forEach((text, originalIndex) => {
      // An empty quote still starts the line of the text that follows it
      // (Ex 15,3: "um guerreiro:" / "Senhor é o seu nome.").
      const next = parts[originalIndex + 1]
      const startsLine =
        text.type === "quote" &&
        next?.type === "text" &&
        !VerseComponent.isBlank(next)
      if (VerseComponent.isBlank(text) && !startsLine) return

      // Elements that should be considered continuation if they follow a quote
      const isContinuationType =
        text.type === "text" ||
        text.type === "references" ||
        text.type === "footnote"

      if (text.type === "quote") {
        // Start a new quote group
        currentGroup = {
          type: "quote",
          elements: [{ data: text, originalIndex }],
        }
        groups.push(currentGroup)
      } else if (currentGroup?.type === "quote" && isContinuationType) {
        // Continue existing quote group
        currentGroup.elements.push({ data: text, originalIndex })
      } else {
        // Start or continue a normal group
        if (currentGroup?.type !== "normal") {
          currentGroup = {
            type: "normal",
            elements: [{ data: text, originalIndex }],
          }
          groups.push(currentGroup)
        } else {
          currentGroup.elements.push({ data: text, originalIndex })
        }
      }
    })

    return groups
  }
}

interface DisplayElement {
  data: TextType
  originalIndex: number
}

interface DisplayGroup {
  type: "normal" | "quote"
  elements: DisplayElement[]
}
