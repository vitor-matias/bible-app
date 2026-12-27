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
import { citationFor, verseLink } from "../utils/citation"
import { cleanAbbreviation, passageLabel } from "../utils/passage-label"
import { clickIfMouse } from "../utils/pointer-hint"
import { verseLines, verseText } from "../utils/text-search"
import { linkedVerses } from "../utils/verse-ref"
import {
  nextSelection,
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
    this.waitToHint()
  }

  private waitToHint(): void {
    this.hintTimer = setTimeout(() => {
      this.hintTimer = undefined
      if (this.count() || this.preferences.getVerseHintSeen()) return
      // It landed on top of an open menu or sheet, or in place of «Continua
      // em»: it waits for the text.
      if (this.backButton.anyOpen() || this.toast.showing) {
        this.waitToHint()
        return
      }
      this.preferences.setVerseHintSeen()
      // The apps are touch: only the website says «Clique» to a mouse.
      this.toast.show(
        this.nativeChrome.enabled ? VERSE_HINT : clickIfMouse(VERSE_HINT),
        { duration: VERSE_HINT_MS },
      )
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

  /** The verse tapped last, chosen or let go; none once that is taken back. */
  tapped(): Verse | undefined {
    return this.lastTap?.verse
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
   * (null). The apps let them go, so the colour shows; the website keeps
   * them chosen, so a note can follow, and the bar's tick follows the colour,
   * Desfazer's too. A pick or chapter the reader changes while the save runs
   * is left as it is. Where one tap on the bar can't put things back (and
   * always in the apps, which let the verses go), the toast offers Desfazer.
   */
  async mark(color: MarkColorId | null): Promise<void> {
    const verses = this.chosen()
    if (!verses.length) return
    const label = this.label()
    const passage = this.passage
    if (this.nativeChrome.enabled) this.clear()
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
      // The apps say it whenever a colour came or went. The website keeps the
      // verses chosen: verses that were one highlight, or none, are one tap on
      // the bar from how they were, and a toast would only pile up over the
      // text. The toast speaks it; else the announcer.
      const was = new Map(change.before.map((m) => [m.verse, m]))
      const changed = verses.some(
        (v) => was.get(v.number)?.color !== (color ?? undefined),
      )
      // Highlights of two colours or two passages, or one these verses were
      // cut from: the same tap again would not put its passage together.
      const highlights = new Set(
        verses.map((v) => {
          const had = was.get(v.number)
          return had?.color && `${had.color} ${had.colorCite?.label}`
        }),
      )
      const cut = change.before.some(
        (m) => !verses.some((v) => v.number === m.verse),
      )
      const mixed = highlights.size > 1 || cut
      // The colour only: which verses a reader marks stays on the device.
      if (changed) {
        void this.analytics.track("highlight", { color: color ?? "none" })
      }
      // An earlier change's Desfazer would do nothing for verses changed since.
      if (changed && !this.nativeChrome.enabled) this.hideUndo?.()
      if (changed && (this.nativeChrome.enabled || mixed)) {
        this.hideUndo = this.toast.showUndo(
          done,
          `${done}. Toque para desfazer.`,
          () => this.undoMarks(change),
        )
      } else {
        void this.announcer.announce(done)
      }
    } catch (error) {
      console.error("Failed to save the highlight:", error)
      this.toast.show("Não foi possível guardar o sublinhado")
    }
  }

  private hideUndo?: () => void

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
    // "confirmed" too: the system said so in place of the toast.
    if (result !== "failed") void this.analytics.track("verse_copy")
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

  /** The public address of the passage, naming its runs where it has several. */
  private link(
    passage: { book: Book; chapter: number; verses: Verse[] },
    verses: readonly Verse[],
  ): string {
    const params = verseLink(passage.book, passage.chapter, verses)
    const query = new URLSearchParams({ verseStart: String(params.verseStart) })
    if (params.verseEnd !== undefined) {
      query.set("verseEnd", String(params.verseEnd))
      const runs = linkedVerses(selectionVerses(passage.verses, verses))
      if (runs) query.set("verses", runs)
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
    if (!passage) return undefined
    return citationFor(passage.book, passage.chapter, passage.verses, verses)
  }

  private set(verses: readonly Verse[]): void {
    const was = this.count() > 0
    this.chosen.set(verses)
    if (was !== verses.length > 0) this.backButton.changed()
  }
}
