import { LiveAnnouncer } from "@angular/cdk/a11y"
import { isPlatformBrowser } from "@angular/common"
import {
  computed,
  Injectable,
  inject,
  PLATFORM_ID,
  signal,
} from "@angular/core"
import { shareableUrl } from "../config"
import { cleanAbbreviation, passageLabel } from "../utils/passage-label"
import { verseLines, verseText } from "../utils/text-search"
import { printedNumber, verseRefValue } from "../utils/verse-ref"
import {
  nextSelection,
  selectionRuns,
  selectionTitle,
  selectionVerses,
  verseName,
} from "../utils/verse-selection"
import { AnalyticsService } from "./analytics.service"
import { BackButtonService } from "./back-button.service"
import { BookService } from "./book.service"
import {
  type Citation,
  MARK_COLORS,
  type MarkChange,
  type MarkColorId,
  MarksService,
  type VerseLink,
} from "./marks.service"
import { NativeChromeService } from "./native-chrome.service"
import { PassagePickerHintService } from "./passage-picker-hint.service"
import { PreferencesService } from "./preferences.service"
import { ToastService } from "./toast.service"

/** The once-only hint that a verse is chosen by a tap. */
export const VERSE_HINT =
  "Toque num versículo para o sublinhar, copiar ou partilhar."
export const VERSE_HINT_DELAY_MS = 3000
export const VERSE_HINT_MS = 8000

/** The link's line under copied or shared verses. */
export const continueReading = (link: string): string =>
  `Continue a ler na Bíblia Sagrada: ${link}`

/** The first words of a passage, for a share's preview: "Felizes os pobres…". */
function excerpt(text: string): string {
  const first = text.split("\n")[0]
  return first.length > 60 ? `${first.slice(0, 60).trimEnd()}…` : first
}

/**
 * The verses the reader has chosen in the chapter shown, by a tap on their
 * text or number, for the selection bar's Copiar and Partilhar. A new chapter
 * lets them go; so do ✕ and the back button, never a tap elsewhere or a
 * scroll, where a pick would be lost by accident.
 */
@Injectable({ providedIn: "root" })
export class VerseSelectionService {
  private readonly bookService = inject(BookService)
  private readonly nativeChrome = inject(NativeChromeService)
  private readonly toast = inject(ToastService)
  private readonly analytics = inject(AnalyticsService)
  private readonly announcer = inject(LiveAnnouncer)
  private readonly backButton = inject(BackButtonService)
  private readonly marks = inject(MarksService)
  private readonly preferences = inject(PreferencesService)
  private readonly pickerHint = inject(PassagePickerHintService)
  private readonly platformId = inject(PLATFORM_ID)
  private hintOffered = false
  private hintTimer?: ReturnType<typeof setTimeout>

  private passage?: { book: Book; chapter: number; verses: Verse[] }
  private readonly chosen = signal<readonly Verse[]>([])
  /** The last tap, and the pick before it, for a double click to undo. */
  private lastTap?: { verse: Verse; before: readonly Verse[] }
  /** The verse chosen from the keyboard whose next Tab goes to the bar. */
  private tabToActions?: Verse

  /** The verses chosen, in the chapter's order. */
  readonly verses = this.chosen.asReadonly()
  readonly count = computed(() => this.chosen().length)
  /**
   * The bars' title: the verses as the text's own references cite them
   * ("Gn 1,1", "Mt 5,3-5.7"), short enough to leave the bar its buttons.
   * Screen readers get label() instead.
   */
  readonly title = computed(() => {
    const passage = this.passage
    const verses = this.chosen()
    if (!passage || !verses.length) return ""
    return `${cleanAbbreviation(passage.book.abrv)} ${passage.chapter},${selectionVerses(passage.verses, verses)}`
  })
  /** The colour all the verses chosen share, for the menus' tick. */
  readonly color = computed(() => {
    const colors = new Set(this.chosen().map((v) => this.marks.colorOf(v)))
    return colors.size === 1 ? ([...colors][0] ?? null) : null
  })
  /** None of the verses chosen is highlighted: «Sem cor» is what they are. */
  readonly unmarked = computed(() =>
    this.chosen().every((v) => !this.marks.colorOf(v)),
  )

  constructor() {
    // Back lets the pick go before it leaves the chapter.
    this.backButton.register(
      () => {
        if (!this.count()) return false
        this.cancel()
        return true
      },
      () => this.count() > 0,
    )
  }

  /** The chapter shown; whatever was chosen in another goes. */
  setChapter(book: Book, chapter: number, verses: readonly Verse[] = []): void {
    this.passage = {
      book,
      chapter,
      verses: verses.filter((verse) => verse.number > 0),
    }
    this.clear()
  }

  /** Whether the verse is of the chapter shown. */
  inPassage(verse: Verse): boolean {
    return !!this.passage?.verses.includes(verse)
  }

  isSelected(verse: Verse): boolean {
    return this.chosen().includes(verse)
  }

  /**
   * Chooses the verse or lets it go. From the keyboard, the announcement
   * says how to reach the bar's actions (Tab from the verse chosen).
   */
  tap(verse: Verse, fromKeyboard = false): void {
    const passage = this.passage
    if (!passage || verse.number <= 0) return
    this.preferences.setVerseHintSeen()
    const added = !this.chosen().includes(verse)
    this.lastTap = { verse, before: this.chosen() }
    this.set(nextSelection(passage.verses, this.chosen(), verse))
    this.tabToActions = fromKeyboard && added ? verse : undefined
    const state = added ? "selecionado" : "removido"
    const howTo =
      fromKeyboard && added && !this.nativeChrome.enabled
        ? " Tab para as ações."
        : ""
    void this.announcer.announce(
      `${verseName(verse)} ${state}. ${this.count() ? selectionTitle(this.count()) : "Nenhum versículo selecionado"}.${howTo}`,
    )
  }

  clear(): void {
    this.lastTap = this.tabToActions = undefined
    this.set([])
  }

  /**
   * Whether a Tab from this verse's number goes to the bar: once, right after
   * it was chosen from the keyboard, so Tab still reaches the next verse.
   */
  takeTabToActions(verse: Verse): boolean {
    if (this.tabToActions !== verse || !this.chosen().includes(verse)) {
      return false
    }
    this.tabToActions = undefined
    return true
  }

  /** The reader let the choice go (✕, Escape, Back): said, unlike a new chapter's. */
  cancel(): void {
    if (!this.count()) return
    this.clear()
    void this.announcer.announce("Seleção cancelada")
  }

  /**
   * Once, a few seconds into a chapter, the hint that a verse is chosen by a
   * tap: a first-time reader tried a drag and a long press. Not over the
   * welcome, nor before the book picker's own hint is done with, nor to a
   * reader who has chosen a verse already.
   */
  offerHint(): void {
    if (this.hintOffered || !isPlatformBrowser(this.platformId)) return
    if (
      this.preferences.getVerseHintSeen() ||
      this.pickerHint.claim() !== "done"
    ) {
      return
    }
    this.hintOffered = true
    this.hintTimer = setTimeout(() => {
      this.hintTimer = undefined
      if (this.count() || this.preferences.getVerseHintSeen()) return
      this.preferences.setVerseHintSeen()
      this.toast.show(VERSE_HINT, { duration: VERSE_HINT_MS })
    }, VERSE_HINT_DELAY_MS)
  }

  /** The reader closed before the hint was due: the next one offers it. */
  withdrawHint(): void {
    if (this.hintTimer === undefined) return
    clearTimeout(this.hintTimer)
    this.hintTimer = undefined
    this.hintOffered = false
  }

  /** Chooses these verses, as stored, in place of any chosen. */
  choose(numbers: readonly number[]): void {
    this.lastTap = this.tabToActions = undefined
    this.set(
      this.passage?.verses.filter((v) => numbers.includes(v.number)) ?? [],
    )
  }

  /** A click that chose nothing: no double click may undo an older tap. */
  forgetTap(): void {
    this.lastTap = undefined
  }

  /**
   * Takes back the last tap when it was on this verse: the first click of a
   * double or triple click, which selects a word or a line to copy. Whether
   * there was one. The pick goes back to what it was, range and all.
   */
  undoTap(verse: Verse): boolean {
    if (this.lastTap?.verse !== verse) return false
    this.set(this.lastTap.before)
    this.lastTap = undefined
    return true
  }

  /** "Mateus 5,3-5.7". */
  label(): string {
    const passage = this.passage
    if (!passage) return ""
    return passageLabel(
      passage.book,
      passage.chapter,
      selectionVerses(passage.verses, this.chosen()),
    )
  }

  /**
   * The verses' text and, on a line of its own, where they are from, as
   * copied or shared. No quotation marks of ours: the text has its own
   * (Mt 5,3 opens «Felizes…).
   */
  text(): string {
    const verses = this.chosen()
    // Poetry keeps its lines, as WhatsApp shows them; prose runs on.
    const poetry = verses.some((v) => v.text.some((t) => t.type === "quote"))
    const quote = poetry
      ? verses
          .flatMap((v) => verseLines(v).map((line) => line.text))
          .filter(Boolean)
          .join("\n")
      : verses.map(verseText).filter(Boolean).join(" ")
    // Text, reference, link, as one piece: apps given the link apart put it
    // first, or left the text out.
    const link = this.passage && this.link(this.passage, verses)
    return `${quote}\n— ${this.label()}\n${link && continueReading(link)}`
  }

  /** The link to these verses of the chapter shown, by their numbers. */
  linkTo(numbers: readonly number[]): string | undefined {
    const passage = this.passage
    const verses = passage?.verses.filter((v) => numbers.includes(v.number))
    return passage && verses?.length ? this.link(passage, verses) : undefined
  }

  /**
   * Highlights the verses chosen in `color`, or takes their highlight away
   * (null), and lets them go, so the colour shows. Taken away, it can be put
   * back: Desfazer.
   */
  async mark(color: MarkColorId | null): Promise<void> {
    const verses = this.chosen()
    if (!verses.length) return
    const label = this.label()
    const passage = this.passage
    this.clear()
    try {
      const change = await this.marks.setColor(
        verses,
        color,
        this.citation(verses),
        // The chapter of the pick, whatever is open when the save runs.
        (left) =>
          this.citation(
            passage?.verses.filter((v) => left.includes(v.number)),
            passage,
          ),
      )
      const name = MARK_COLORS.find((c) => c.id === color)?.name
      const done = name
        ? `${label} sublinhado a ${name.toLocaleLowerCase("pt")}`
        : `Sublinhado tirado de ${label}`
      // Said, with Desfazer, whenever a colour came or went: a colour over
      // another changed it with no way back, and the reader wondered
      // whether it had been kept. The toast speaks it; else the announcer.
      const was = new Map(change.before.map((m) => [m.verse, m.color]))
      if (verses.some((v) => was.get(v.number) !== (color ?? undefined))) {
        this.toast.showUndo(done, `${done}. Toque para desfazer.`, () =>
          this.undoMarks(change),
        )
      } else {
        void this.announcer.announce(done)
      }
    } catch (error) {
      console.error("Failed to save the highlight:", error)
      this.toast.show("Não foi possível guardar o sublinhado")
    }
  }

  /** Desfazer's: a failed save is said, as the first one is. */
  private undoMarks(change: MarkChange): void {
    this.marks.undo(change).catch((error) => {
      console.error("Failed to undo the highlight:", error)
      this.toast.show("Não foi possível guardar o sublinhado")
    })
  }

  async copy(): Promise<void> {
    if (!this.count()) return
    const text = this.text()
    const result = this.nativeChrome.enabled
      ? await this.nativeChrome.copy(text)
      : await this.writeClipboard(text)
    if (result === "copied") this.toast.show("Copiado")
    else if (result === "failed") this.toast.show("Não foi possível copiar")
  }

  /**
   * The website's clipboard: a page served over plain http (ng serve opened
   * from a phone) has none, and navigator.clipboard is undefined.
   */
  private async writeClipboard(text: string): Promise<"copied" | "failed"> {
    try {
      if (!navigator.clipboard) return "failed"
      await navigator.clipboard.writeText(text)
      return "copied"
    } catch {
      return "failed"
    }
  }

  async share(): Promise<void> {
    const passage = this.passage
    const verses = this.chosen()
    if (!passage || !verses.length) return
    const title = "Bíblia Sagrada"
    const text = this.text()
    try {
      if (this.nativeChrome.enabled) {
        const shared = await this.nativeChrome.share({
          title,
          text,
          // The preview's title, so the share sheet shows what goes out.
          linkTitle: `${this.label()}: ${excerpt(text)}`,
        })
        if (!shared) return
      } else {
        await navigator.share({ title, text })
      }
      void this.analytics.track("share", {
        book: passage.book.id,
        chapter: passage.chapter,
        verses: selectionVerses(passage.verses, verses),
      })
    } catch {
      // Cancelled, or the share failed: nothing to tell.
    }
  }

  /** The public address of the passage: the reader opens one range. */
  private link(
    passage: { book: Book; chapter: number },
    verses: readonly Verse[],
  ): string {
    const params = this.linkParams(passage, verses)
    const query = new URLSearchParams({ verseStart: String(params.verseStart) })
    if (params.verseEnd !== undefined) {
      query.set("verseEnd", String(params.verseEnd))
    }
    const path = `/${this.bookService.getUrlAbrv(passage.book)}/${passage.chapter}`
    const url = new URL(`${path}?${query}`, window.location.origin)
    return shareableUrl(url)
  }

  /** Every verse of the chapter from one to another, chosen or not. */
  between(first: Verse, last: Verse): Verse[] {
    const verses = this.passage?.verses ?? []
    return verses.slice(verses.indexOf(first), verses.indexOf(last) + 1)
  }

  /** The verses chosen as a list keeps them: their citation and its link. */
  citation(
    verses: readonly Verse[] = this.chosen(),
    passage = this.passage,
  ): Citation | undefined {
    if (!passage || !verses.length) return undefined
    return {
      label: passageLabel(
        passage.book,
        passage.chapter,
        selectionVerses(passage.verses, verses),
      ),
      // A link holds one run: of verses apart (3 and 5), one over all would
      // light up those between them too. It opens the first.
      link: this.linkParams(passage, selectionRuns(passage.verses, verses)[0]),
    }
  }

  /** verseStart and verseEnd that open the verses. */
  private linkParams(
    passage: { book: Book; chapter: number },
    verses: readonly Verse[],
  ): VerseLink {
    const ref = (verse: Verse) =>
      verseRefValue(verse, passage.book.id, passage.chapter)
    // From the lowest printed number to the highest, as the citation runs:
    // Zc 3 stores 9a, 8, 9b, 10, and its first and last chosen made a link
    // that ran backwards (9 to 8) or left 8 out.
    const byPrinted = [...verses].sort(
      (a, b) => printedNumber(a) - printedNumber(b),
    )
    const first = byPrinted[0]
    const last = byPrinted[byPrinted.length - 1]
    const start = ref(first)
    const end = ref(last)
    // The reader reads the end in the start's numbering: from an addition
    // ("A17") into the chapter's own verses ("1") it would stop inside the
    // addition. Such a link opens at the first verse read, whose printed
    // number (17) may be higher than the rest's.
    // Every verse chosen: the ends by printed number may both be the
    // chapter's own with an addition's verse between them.
    const mixed = new Set(verses.map((verse) => typeof ref(verse))).size > 1
    if (mixed) return { verseStart: ref(verses[0]) }
    return last !== first
      ? { verseStart: start, verseEnd: end }
      : { verseStart: start }
  }

  private set(verses: readonly Verse[]): void {
    const was = this.count() > 0
    this.chosen.set(verses)
    if (was !== verses.length > 0) this.backButton.changed()
  }
}
