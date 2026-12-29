import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  effect,
  Injector,
  inject,
  input,
  type OnDestroy,
  signal,
  untracked,
} from "@angular/core"
import { RouterLink } from "@angular/router"
import {
  type Citation,
  MAX_NOTE,
  MAX_TITLE,
  type Mark,
  MarksService,
  NOTE_FULL,
} from "../../services/marks.service"
import { NotesService } from "../../services/notes.service"
import { ToastService } from "../../services/toast.service"
import { VerseSelectionService } from "../../services/verse-selection.service"
import { clickIfMouse } from "../../utils/pointer-hint"

/** How long typing pauses before the note saves. */
export const NOTES_TAB_SAVE_MS = 1000

/** How long a request for the caret waits for the field to be drawn. */
const FOCUS_WAIT_MS = 3000

/** The note the field is for: fixed when it is bound, whatever is chosen next. */
type Target = {
  from: Verse
  /** The range's last verse, as stored; absent for one verse. */
  to?: number
  cite: Citation
  key: string
}

/**
 * Study mode's «Notas» tab: the note of the verse (or range) chosen, edited
 * in place, and the chapter's notes under it. The store is MarksService, as
 * for the sheet and «As minhas notas»; nothing here keeps a second copy.
 *
 * A note is never lost to the field. The text is written to the verse it was
 * typed for (`bound`, a snapshot), never to whatever is chosen by the time the
 * save runs; it is written when typing pauses and at every way of leaving the
 * field (blur, another verse or chapter, the tab or the panel closing, study
 * mode closing, the page going away). Nothing is written before the marks are
 * loaded, and nothing unchanged. A failed write leaves the text where it is.
 */
@Component({
  selector: "study-notes",
  imports: [RouterLink],
  templateUrl: "./study-notes.component.html",
  styleUrl: "./study-notes.component.css",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    "(window:pagehide)": "flush()",
    "(document:visibilitychange)": "onVisibility()",
  },
})
export class StudyNotesComponent implements OnDestroy {
  readonly book = input<Book>()
  readonly chapter = input<Chapter | null>(null)
  /** The panel is folded: its content is hidden, and a hidden field is left. */
  readonly folded = input(false)

  protected readonly marks = inject(MarksService)
  private readonly selection = inject(VerseSelectionService)
  private readonly notes = inject(NotesService)
  private readonly toast = inject(ToastService)
  private readonly injector = inject(Injector)
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef)

  protected readonly maxNote = MAX_NOTE
  protected readonly full = NOTE_FULL
  protected readonly maxTitle = MAX_TITLE
  protected readonly chooseHint = clickIfMouse(
    "Toque num versículo para escrever a sua nota.",
  )

  /** The verses chosen, from the first: null for none (or no chapter on show). */
  private readonly target = computed<Target | null>(() => {
    const chapter = this.chapter()
    const verses = this.selection.verses()
    const from = verses[0]
    const last = verses[verses.length - 1]
    let cite = this.selection.citation(verses)
    if (!chapter || !from || !last || !cite) return null
    let to = last.number !== from.number ? last.number : undefined
    // As NotesService: a pick inside a stored note keeps its range, and a
    // wider one is cited over every verse, not only those picked.
    const note = this.marks.noteOf(from)
    if (note && last.number <= (note.to ?? from.number)) {
      to = note.to
      cite = note.cite
    } else if (to !== undefined) {
      cite = this.selection.citation(this.selection.between(from, last)) ?? cite
    }
    return {
      from,
      to,
      cite,
      key: `${from.bookId} ${from.chapterNumber} ${from.number} ${to ?? ""}`,
    }
  })

  /** What the field is bound to; it shows once the marks are loaded. */
  protected readonly bound = signal<Target | null>(null)
  protected readonly title = signal("")
  protected readonly text = signal("")
  /** Quiet, under the field: what became of the last save. */
  protected readonly status = signal<"" | "saved" | "visit" | "failed">("")
  /** What a screen reader is told: the first save of a note, and a failure. */
  protected readonly spoken = signal("")

  /** This chapter's notes, in verse order. */
  protected readonly entries = computed(() => {
    const chapter = this.chapter()
    return chapter ? this.marks.notesIn(chapter.bookId, chapter.number) : []
  })

  /** Written since it was loaded or last saved, and not yet kept. */
  private dirty = false
  /** The `updated` of the stored note the field was last made to match. */
  private seen = 0
  private timer?: ReturnType<typeof setTimeout>
  /** The write in flight, so the same text is not sent twice. */
  private sending?: { bound: Target; text: string; title: string }
  /** The write the field was emptied under: its note goes once it is in. */
  private erase?: { bound: Target; text: string; title: string }
  private told = false
  /** Until when a field drawn for the first time takes the focus. */
  private focusUntil = 0
  /**
   * The last write was refused. The marks then hold the text in memory (they
   * read as stored), so "unchanged" no longer means "kept": the next write
   * goes through, and puts it in the store.
   */
  private failed = false
  private gone = false

  constructor() {
    effect(() => {
      const next = this.target()
      const loaded = this.marks.loaded()
      untracked(() => this.follow(next, loaded))
    })
    effect(() => {
      const bound = this.bound()
      if (!bound) return
      const stored = this.marks.noteOf(bound.from)
      untracked(() => this.show(stored))
    })
    effect(() => {
      if (this.folded()) untracked(() => this.flush())
    })
    inject(DestroyRef).onDestroy(() => {
      this.gone = true
      clearTimeout(this.timer)
    })
  }

  /** The chosen verse or the chapter changed: what was typed goes first. */
  private follow(next: Target | null, loaded: boolean): void {
    if (this.bound()?.key !== next?.key) {
      this.flush()
      this.bound.set(null)
    }
    if (!next || !loaded || this.bound()) return
    const stored = this.marks.noteOf(next.from)
    this.text.set(stored?.text ?? "")
    this.title.set(stored?.title ?? "")
    this.seen = stored?.updated ?? 0
    this.dirty = false
    this.failed = false
    this.told = false
    this.status.set("")
    this.spoken.set("")
    this.bound.set(next)
    if (Date.now() < this.focusUntil) {
      this.focusUntil = 0
      afterNextRender(() => this.field()?.focus({ preventScroll: true }), {
        injector: this.injector,
      })
    }
  }

  /**
   * The stored note changed (another tab, an undo): shown while the field is
   * untouched. Decided by `updated`: a stored note with a time other than the
   * one the field was made from is someone else's. While the reader is typing,
   * or a write is in flight, the field is theirs and is left alone; their next
   * save is stamped later than any stored time (MarksService.setNote), so it
   * supersedes the other copy instead of being overwritten by it.
   */
  private show(stored: Mark["note"]): void {
    const updated = stored?.updated ?? 0
    if (updated === this.seen) return
    const same =
      (stored?.text ?? "") === this.text() &&
      (stored?.title ?? "") === this.title()
    if (same) {
      this.seen = updated
      return
    }
    if (this.dirty || this.sending?.bound === this.bound()) return
    this.text.set(stored?.text ?? "")
    this.title.set(stored?.title ?? "")
    this.seen = updated
  }

  protected onTitle(value: string): void {
    this.title.set(value)
    this.touched()
  }

  protected onText(value: string): void {
    this.text.set(value)
    this.touched()
  }

  private touched(): void {
    this.dirty = true
    this.status.set("")
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.write(false), NOTES_TAB_SAVE_MS)
  }

  /** «Apagar nota»: offered once the verse has a stored note. */
  protected stored(): Mark["note"] {
    const bound = this.bound()
    return bound ? this.marks.noteOf(bound.from) : undefined
  }

  /** Deletes the verse's note, with Desfazer; what is typed is not written back. */
  protected deleteNote(): void {
    const bound = this.bound()
    const stored = this.stored()
    if (!bound || !stored) return
    clearTimeout(this.timer)
    this.dirty = false
    this.notes.remove(
      bound.from,
      stored.text,
      stored.cite,
      stored.to,
      stored.title,
    )
  }

  /** Focus moving between the two fields is not leaving them. */
  protected onBlur(event: FocusEvent): void {
    const to = event.relatedTarget
    this.write(!(to instanceof Node && this.host.nativeElement.contains(to)))
  }

  /** Blur, the page going away, a fold: leaves the field, so saves for good. */
  flush(): void {
    this.write(true)
  }

  protected onVisibility(): void {
    if (this.host.nativeElement.ownerDocument.visibilityState === "hidden") {
      this.flush()
    }
  }

  ngOnDestroy(): void {
    this.flush()
  }

  /**
   * Writes the field to the verse it was typed for. `leaving`: the reader is
   * not between words any more, so an emptied field may take the note away
   * (with «Desfazer»); while they pause it does not.
   */
  private write(leaving: boolean): void {
    clearTimeout(this.timer)
    const bound = this.bound()
    // A field is only bound once the marks are loaded, so none is written before.
    if (!bound || !this.dirty) return
    let text = this.text()
    let title = this.title()
    const stored = this.marks.noteOf(bound.from)
    // A write on its way is what the store will hold next: the field is
    // unchanged from that, not from what is committed yet.
    const flying = this.sending?.bound === bound ? this.sending : undefined
    const held = flying ?? {
      text: stored?.text ?? "",
      title: stored?.title ?? "",
    }
    if (!this.failed && text === held.text && title === held.title) {
      this.dirty = false
      return
    }
    if (!text.trim()) {
      if (!leaving) return
      if (stored) {
        this.dirty = false
        this.notes.remove(
          bound.from,
          stored.text,
          stored.cite,
          stored.to,
          stored.title,
        )
        return
      }
      // Erased while its first write is on its way: there is nothing to take
      // away yet, so it goes once that write is in.
      if (flying) {
        this.erase = flying
        return
      }
      // A title with no text is not a note, and would be lost on leaving: it
      // becomes the note's text.
      if (!title.trim()) return
      text = title.trim()
      title = ""
      this.text.set(text)
      this.title.set(title)
    }
    const sending = this.sending
    if (
      sending?.bound === bound &&
      sending.text === text &&
      sending.title === title
    ) {
      return
    }
    const mine = { bound, text, title }
    this.sending = mine
    this.marks.setNote(bound.from, text, bound.cite, bound.to, title).then(
      (kept) => {
        if (this.sending === mine) this.sending = undefined
        this.failed = false
        if (this.erase === mine) {
          this.erase = undefined
          this.dirty = false
          if (kept)
            this.notes.remove(bound.from, text, bound.cite, bound.to, title)
          return
        }
        if (this.bound() !== bound) return
        // Typed on while it was being written: that goes next.
        if (this.text() === text && this.title() === title) this.dirty = false
        this.seen = this.marks.noteOf(bound.from)?.updated ?? this.seen
        this.status.set(kept ? "saved" : "visit")
        if (!this.told) {
          this.told = true
          this.spoken.set(kept ? "Nota guardada." : "")
        }
      },
      () => {
        if (this.sending === mine) this.sending = undefined
        // The text stays, and so does `dirty`: the next change writes it again.
        this.failed = true
        if (this.bound() === bound) {
          this.status.set("failed")
          this.spoken.set("Não foi possível guardar a nota. Tente outra vez.")
        }
        // The field is gone: say so, or the reader leaves thinking it is kept.
        if (this.gone || this.bound() !== bound) {
          this.toast.show("Não foi possível guardar a nota")
        }
      },
    )
  }

  protected current(mark: Mark): boolean {
    return this.bound()?.from.number === mark.verse
  }

  /** A note in the chapter's list: chooses its verses, shows them, edits it. */
  protected open(mark: Mark): void {
    const chapter = this.chapter()
    if (!chapter) return
    const last = mark.note?.to ?? mark.verse
    const numbers = (chapter.verses ?? [])
      .map((verse) => verse.number)
      .filter((n) => n > 0 && n >= mark.verse && n <= last)
    this.selection.choose(numbers)
    this.host.nativeElement.ownerDocument
      .querySelector<HTMLElement>(`.study-pane verse[id="${mark.verse}"]`)
      ?.scrollIntoView({ block: "center" })
    this.focusText()
  }

  /**
   * Puts the caret in the text of the note on show. When no field is drawn yet
   * (the verse was chosen a moment ago, or the marks are still being read) it
   * goes there as soon as there is one, for a few seconds: longer, and it
   * would take the focus from wherever the reader has gone.
   */
  focusText(): void {
    const now = this.field()
    if (now) {
      now.focus({ preventScroll: true })
      return
    }
    this.focusUntil = Date.now() + FOCUS_WAIT_MS
  }

  private field(): HTMLTextAreaElement | null {
    return this.host.nativeElement.querySelector<HTMLTextAreaElement>(
      "#study-note-text",
    )
  }
}
