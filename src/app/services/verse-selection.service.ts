import { LiveAnnouncer } from "@angular/cdk/a11y"
import { computed, Injectable, inject, signal } from "@angular/core"
import { shareableUrl } from "../config"
import { passageLabel } from "../utils/passage-label"
import { verseText } from "../utils/text-search"
import { printedNumber, verseRefValue } from "../utils/verse-ref"
import {
  nextSelection,
  selectionTitle,
  selectionVerses,
  verseLabel,
} from "../utils/verse-selection"
import { AnalyticsService } from "./analytics.service"
import { BackButtonService } from "./back-button.service"
import { BookService } from "./book.service"
import {
  MARK_COLORS,
  type Mark,
  type MarkColorId,
  MarksService,
} from "./marks.service"
import { NativeChromeService } from "./native-chrome.service"
import { ToastService } from "./toast.service"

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

  private passage?: { book: Book; chapter: number; verses: Verse[] }
  private readonly chosen = signal<readonly Verse[]>([])
  /** The last tap, and the pick before it, for a double click to undo. */
  private lastTap?: { verse: Verse; before: readonly Verse[] }

  /** The verses chosen, in the chapter's order. */
  readonly verses = this.chosen.asReadonly()
  readonly count = computed(() => this.chosen().length)
  readonly title = computed(() => selectionTitle(this.count()))
  /** The colour all the verses chosen share, for the menus' tick. */
  readonly color = computed(() => {
    const colors = new Set(this.chosen().map((v) => this.marks.colorOf(v)))
    return colors.size === 1 ? ([...colors][0] ?? null) : null
  })

  constructor() {
    // Back lets the pick go before it leaves the chapter.
    this.backButton.register(
      () => {
        if (!this.count()) return false
        this.clear()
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

  isSelected(verse: Verse): boolean {
    return this.chosen().includes(verse)
  }

  tap(verse: Verse): void {
    const passage = this.passage
    if (!passage || verse.number <= 0) return
    const added = !this.chosen().includes(verse)
    this.lastTap = { verse, before: this.chosen() }
    this.set(nextSelection(passage.verses, this.chosen(), verse))
    const state = added ? "selecionado" : "removido"
    void this.announcer.announce(
      `Versículo ${verseLabel(verse)} ${state}. ${this.count() ? this.title() : "Nenhum versículo selecionado"}.`,
    )
  }

  clear(): void {
    this.lastTap = undefined
    this.set([])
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
    const quote = this.chosen().map(verseText).filter(Boolean).join(" ")
    return `${quote}\n— ${this.label()}`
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
    this.clear()
    try {
      const before = await this.marks.setColor(verses, color)
      const name = MARK_COLORS.find((c) => c.id === color)?.name
      void this.announcer.announce(
        name
          ? `${label} sublinhado a ${name.toLocaleLowerCase("pt")}`
          : `Sublinhado tirado de ${label}`,
      )
      if (!color && before.length) {
        this.toast.showUndo(
          `Sublinhado tirado de ${label}`,
          `Desfazer: o sublinhado volta a ${label}`,
          () => this.restoreMarks(before),
        )
      }
    } catch (error) {
      console.error("Failed to save the highlight:", error)
      this.toast.show("Não foi possível guardar o sublinhado")
    }
  }

  /** Desfazer's: a failed save is said, as the first one is. */
  private restoreMarks(before: readonly Mark[]): void {
    this.marks.restore(before).catch((error) => {
      console.error("Failed to restore the highlight:", error)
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
    const url = this.link(passage, verses)
    try {
      if (this.nativeChrome.enabled) {
        const shared = await this.nativeChrome.share({
          title,
          text,
          url,
          linkTitle: this.label(),
        })
        if (!shared) return
      } else {
        await navigator.share({ title, text, url })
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
    const query = new URLSearchParams({ verseStart: String(start) })
    // The reader reads the end in the start's numbering: from an addition
    // ("A17") into the chapter's own verses ("1") it would stop inside the
    // addition. Such a link opens at the first verse.
    if (last !== first && typeof start === typeof end) {
      query.set("verseEnd", String(end))
    }
    const path = `/${this.bookService.getUrlAbrv(passage.book)}/${passage.chapter}`
    const url = new URL(`${path}?${query}`, window.location.origin)
    return shareableUrl(url)
  }

  private set(verses: readonly Verse[]): void {
    const was = this.count() > 0
    this.chosen.set(verses)
    if (was !== verses.length > 0) this.backButton.changed()
  }
}
