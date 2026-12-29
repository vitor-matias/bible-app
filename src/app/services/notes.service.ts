import { DOCUMENT } from "@angular/common"
import { Injectable, inject } from "@angular/core"
import { MatBottomSheet } from "@angular/material/bottom-sheet"
import type { Subscription } from "rxjs"
import {
  NOTE_SAVE_MS,
  NoteSheetComponent,
} from "../components/note-sheet/note-sheet.component"
import { citationFor } from "../utils/citation"
import { verseText } from "../utils/text-search"
import { AnalyticsService } from "./analytics.service"
import { BackButtonService } from "./back-button.service"
import { BookService } from "./book.service"
import { type Citation, MarksService } from "./marks.service"
import { NativeChromeService } from "./native-chrome.service"
import type { NoteFootnotes } from "./native-chrome.types"
import { NativeFootnotesService } from "./native-footnotes.service"
import { PodcastPlayerService } from "./podcast-player.service"
import { StudyModeService } from "./study-mode.service"
import { ToastService } from "./toast.service"
import { VerseSelectionService } from "./verse-selection.service"

/** Under the field, in both editors, and on «As minhas notas». */
export const NOTE_KEPT_WEB =
  "Guardado neste navegador. Guarde uma cópia para não perder as notas."
export const NOTE_KEPT_APP =
  "Guardado neste dispositivo e nas suas cópias de segurança."
export const noteKept = (native: { enabled: boolean }) =>
  native.enabled ? NOTE_KEPT_APP : NOTE_KEPT_WEB

/**
 * The reader's own notes: opened for the verses chosen (the selection's
 * Nota) or from a note's icon, in the website's sheet (NoteSheetComponent)
 * or the apps' native one. A note starts at a verse and may run over a
 * range; it saves as it is typed.
 */
@Injectable({ providedIn: "root" })
export class NotesService {
  private readonly marks = inject(MarksService)
  private readonly selection = inject(VerseSelectionService)
  private readonly nativeChrome = inject(NativeChromeService)
  private readonly bottomSheet = inject(MatBottomSheet)
  private readonly backButton = inject(BackButtonService)
  private readonly toast = inject(ToastService)
  private readonly studyMode = inject(StudyModeService)
  private readonly bookService = inject(BookService)
  private readonly nativeFootnotes = inject(NativeFootnotesService)
  private readonly player = inject(PodcastPlayerService)
  private readonly analytics = inject(AnalyticsService)
  private readonly document = inject(DOCUMENT)
  private session?: Subscription

  /**
   * The note for the verses chosen: the one that starts at the first, or a
   * new one. Verses chosen past its end widen it to them; fewer open it as it
   * is, for a tap on its first verse is how it is read. The choice goes, as
   * for a colour.
   */
  openForSelection(): void {
    // Study mode has the notes in a tab beside the text, which edits the
    // verses chosen: they stay chosen, and the sheet stays shut. The sheet is
    // for everywhere else, and for when the panel is not drawn.
    if (!this.nativeChrome.enabled && this.studyMode.layoutDrawn()) {
      this.studyMode.showInPanel("notes")
      return
    }
    const verses = this.selection.verses()
    const cite = this.selection.citation(verses)
    const from = verses[0]
    const last = verses[verses.length - 1]
    if (!from || !cite) return
    this.selection.clear()
    const note = this.marks.noteOf(from)
    if (note && last.number <= (note.to ?? from.number)) {
      this.open(from, note.cite, note.to)
      return
    }
    const to = last.number !== from.number ? last.number : undefined
    // A widened note covers every verse up to the last: cited by the pick
    // alone («3.7»), its old verses were left out of its label and link.
    const widened =
      to === undefined
        ? undefined
        : this.selection.citation(this.selection.between(from, last))
    this.open(from, widened ?? cite, to, !!note)
  }

  /**
   * The footnote marker's sheet: the verse's footnotes with its note, or with
   * room to write one. (In study mode the marker of the chapter read asks
   * the panel, and never comes here.) False for the notes before the first
   * verse, which have no verse to keep a note under.
   */
  openForFootnotes(
    verse: Verse,
    footnotes: _Footnote[],
  ): { dismiss: () => void } | false {
    const note = this.marks.noteOf(verse)
    if (note) return this.open(verse, note.cite, note.to, false, footnotes)
    if (verse.number <= 0) return false
    // A verse of the chapter read is cited as its selection is; one read
    // beside it (study mode's passage) by its own chapter.
    const book = this.bookService.findBookById(verse.bookId)
    const cite = this.selection.inPassage(verse)
      ? this.selection.citation([verse])
      : book && citationFor(book, verse.chapterNumber, [verse], [verse])
    if (!cite) return false
    return this.open(verse, cite, undefined, false, footnotes)
  }

  /** The note that starts at this verse, from its icon. */
  openAt(verse: Verse): void {
    const note = this.marks.noteOf(verse)
    if (!note) return
    // The verse's footnotes come in the same sheet, under the note: the pencil
    // was tapped to read that.
    const footnotes = verse.text.filter(
      (part): part is _Footnote => part.type === "footnote",
    )
    // The panel edits the chapter being read: a note of a passage beside it
    // opens in the sheet.
    if (
      !this.nativeChrome.enabled &&
      this.studyMode.layoutDrawn() &&
      this.selection.inPassage(verse)
    ) {
      // The notes tab, with the note's own verses chosen, as the bar's Nota.
      const last = note.to ?? verse.number
      this.selection.choose(
        Array.from(
          { length: last - verse.number + 1 },
          (_, i) => verse.number + i,
        ),
      )
      this.studyMode.showInPanel("notes")
      return
    }
    this.open(verse, note.cite, note.to, false, footnotes, true)
  }

  /**
   * «Editar nota» on the apps' list: the plain editor. `onClosed` runs once
   * it closes, but not after «Apagar nota» or an erased text, whose Desfazer is
   * on the page.
   */
  edit(from: Verse, onClosed: () => void): void {
    const note = this.marks.noteOf(from)
    if (note) this.open(from, note.cite, note.to, false, [], false, onClosed)
  }

  /** `widened`: the range is new, to be saved though nothing is typed. */
  private open(
    from: Verse,
    cite: Citation,
    to?: number,
    widened = false,
    footnotes: _Footnote[] = [],
    fromPencil = false,
    onClosed?: () => void,
  ): { dismiss: () => void } {
    const noteFirst = fromPencil && footnotes.length > 0
    // What is being written about, which the sheet covers: the first verse's
    // words. None for a verse known by its number alone.
    const quote = (from.text && verseText(from)) || undefined
    const { text = "", title } = this.marks.noteOf(from) ?? {}
    // The stored title stays (another tab may have changed it since the sheet
    // opened); the one it opened with is for a note that has gone: emptied,
    // the note goes and its title with it, and what is typed next had none.
    const save = (next: string) =>
      this.marks.setNote(
        from,
        next,
        cite,
        to,
        this.marks.noteOf(from) ? undefined : title,
      )
    // Desfazer brings back what the reader last wrote, not what the sheet
    // opened with: its saves since, and what was typed and not yet saved.
    // Always there: a note typed in this very sheet can be deleted too (the
    // sheet shows the button once it holds text). Nothing to undo, nothing to do.
    const remove = (
      typed: string,
      failed?: () => void,
      offer?: (undo: () => void) => void,
      unless?: number,
    ) => {
      const stored = this.marks.noteOf(from)
      const last = typed.trim() ? typed : (stored?.text ?? text)
      if (!last) return
      // The sheet cancelled its pending save: this one tells the store the
      // verse was written on in this visit, so the deletion below is not
      // taken for «nothing there» while the marks are still loading.
      if (typed.trim() && !stored) void save(typed)
      this.remove(
        from,
        last,
        stored?.cite ?? cite,
        stored ? stored.to : to,
        stored ? stored.title : title,
        failed,
        offer,
        unless,
      )
    }
    if (this.nativeChrome.enabled) {
      this.openNative(
        cite,
        text,
        save,
        // An erased text is the note deleted, with its Desfazer.
        (failed, offer, unless) => {
          const note = this.marks.noteOf(from)
          if (!note) return false
          remove("", failed, offer, unless)
          // What an automatic retry may still erase: this note, none newer.
          return note.updated + 1
        },
        // The apps' sheet cannot be told of a note made while it is open
        // (no bridge method for it): its button is for a note that existed.
        text ? remove : undefined,
        widened,
        footnotes.length
          ? this.nativeFootnotes.forNoteSheet(footnotes, from)
          : undefined,
        noteFirst,
        onClosed,
        quote,
      )
      return { dismiss: () => {} }
    }
    if (footnotes.length) {
      void this.analytics.track("footnotes_opened", {
        book: from.bookId,
        chapter: from.chapterNumber,
        verse: from.number,
      })
    }
    const opener = this.document.activeElement as HTMLElement | null
    // Taken now: a reference followed from the footnotes loads another chapter,
    // and a verse of that one with the same number is not this verse.
    const verseNumber = this.document.querySelector<HTMLElement>(
      `verse[id="${from.number}"] .verseNumber`,
    )
    const ref = this.bottomSheet.open(NoteSheetComponent, {
      data: {
        title: cite.label,
        text,
        stored: () => this.marks.noteOf(from)?.text,
        version: () => this.marks.noteOf(from)?.updated,
        save,
        remove: (typed: string, failed?: () => void, unless?: number) =>
          remove(typed, failed, undefined, unless),
        unsaved: widened,
        footnotes: footnotes.length ? { footnotes, verse: from } : undefined,
        noteFirst,
        quote,
      },
      // Opened to read the edition's footnotes, it is not yet their note.
      ariaLabel:
        footnotes.length && !text && !noteFirst
          ? `Notas de rodapé: ${cite.label}`
          : `A sua nota: ${cite.label}`,
      // Straight into the field, as the apps' sheets open; with footnotes to
      // read, the sheet itself: the keyboard would cover them.
      autoFocus: footnotes.length ? "dialog" : "textarea",
      ariaModal: true,
      // Given back below, without the scroll Material's own brings: in pages
      // it took the reader to the start of the chapter.
      restoreFocus: false,
    })
    ref.afterDismissed().subscribe(() => {
      // The selection bar's Nota went with the choice: back to the verse.
      const back = [opener, verseNumber].find((el) => el?.isConnected)
      back?.focus({ preventScroll: true })
    })
    this.backButton.closeOnBack(ref)
    return { dismiss: () => ref.dismiss() }
  }

  /**
   * «Apagar nota», with Desfazer: the note is the reader's own work. Also the
   * notes tab's, when its field is emptied.
   */
  remove(
    from: Verse,
    text: string,
    cite: Citation,
    to?: number,
    title?: string,
    failed?: () => void,
    // Takes the Desfazer to show later, when it can be seen.
    offer = (show: () => void) => show(),
    // A note this new or newer stays.
    unless?: number,
  ) {
    const written =
      unless === undefined
        ? this.marks.setNote(from, "", cite, to)
        : this.marks.setNote(from, "", cite, to, undefined, unless)
    written.then(
      () => {
        if (unless !== undefined && this.marks.noteOf(from)) return
        offer(() =>
          this.toast.showUndo(
            "Nota apagada",
            "Nota apagada. Toque para desfazer.",
            () => void this.marks.putNoteBack(from, text, cite, to, title),
          ),
        )
      },
      () => {
        failed?.()
        this.toast.show("Não foi possível apagar a nota")
      },
    )
  }

  /**
   * The apps' sheet: what is typed saves a moment after typing stops, and
   * once more as the sheet goes, however it goes (✕, a swipe).
   */
  private openNative(
    cite: Citation,
    text: string,
    save: (text: string) => Promise<boolean>,
    erase: (
      failed?: () => void,
      offer?: (undo: () => void) => void,
      unless?: number,
    ) => number | false,
    remove?: (typed: string) => void,
    widened = false,
    footnotes?: { block: NoteFootnotes; follow: (index: number) => void },
    noteFirst = false,
    onClosed?: () => void,
    quote?: string,
  ): void {
    // The sheet before keeps its listener until this one is up: refused (a
    // second tap on the pencil), this one must not leave it with none.
    const previous = this.session
    let timer: ReturnType<typeof setTimeout> | undefined
    let presented = false
    let warned = false
    let typed = text
    // What the store has: closing a sheet with nothing typed since writes
    // nothing, or an old note only read would become the newest.
    let saved: string | undefined = widened ? undefined : text
    const write = (next: string) => {
      clearTimeout(timer)
      saved = next
      save(next).then(
        (kept) => {
          if (kept || warned) return
          warned = true
          this.toast.show("A nota fica só até fechar a app")
        },
        () => {
          saved = undefined
          this.toast.show("Não foi possível guardar a nota")
        },
      )
    }
    // +365 pauses while the footnotes are read, as under their own sheet.
    const release = footnotes ? this.player.hold() : undefined
    // Erased in the background: its «Desfazer», kept for the sheet's close.
    let erased = false
    let undo: (() => void) | undefined
    let erasing: number | false = false
    // An erased note goes only as the sheet closes, with «Desfazer».
    const pause = () => {
      if (typed.trim()) write(typed)
    }
    const session = this.nativeChrome.actions$.subscribe((action) => {
      // Until it is up, what comes is the sheet before's: its «Apagar nota»
      // deleted this note too. What is typed comes again as the sheet goes.
      if (!presented) return
      if (action.id === "note-input") {
        clearTimeout(timer)
        typed = action.text
        timer = setTimeout(pause, NOTE_SAVE_MS)
      } else if (action.id === "note-closed") {
        clearTimeout(timer)
        const blank = !action.text.trim()
        // Opened empty and nothing saved: a note that arrived since was not
        // seen here, and is not this sheet's to erase or overwrite.
        const untouched = blank && saved === ""
        if (blank && !untouched && erase()) {
          session.unsubscribe()
          return
        }
        if (!untouched && action.text !== saved) write(action.text)
        if (blank) undo?.()
        session.unsubscribe()
        // Not over the Desfazer of a background erase, shown or on its way.
        if (!(blank && erased)) onClosed?.()
      } else if (action.id === "footnote-link") {
        // Elsewhere now: a +365 day going on would take the reader back.
        release?.(false)
        footnotes?.follow(action.index)
      } else if (action.id === "note-delete") {
        clearTimeout(timer)
        session.unsubscribe()
        // Erased in the background, its «Desfazer» has what was last written:
        // erased anew only if a note is stored again.
        if (typed.trim() || !erased) remove?.(typed)
        else if (!erase()) undo?.()
      }
    })
    // Closed, deleted, refused or replaced, however the session ends.
    session.add(() => release?.())
    this.session = session
    // Sent to the background, the app may be closed before the pause ends,
    // and the sheet never says it closed.
    const flush = () => {
      if (this.document.visibilityState !== "hidden") return
      if (!presented || typed === saved) return
      // Emptied of a stored note: erased now, or closing the app kept it.
      // Refused, it is still to be erased: here again, or as the sheet closes.
      const retry = () => {
        // Text saved since the erase supersedes it.
        if (saved !== "") return
        saved = undefined
        // Closed meanwhile: once more, unless a later sheet has taken over.
        if (session.closed && this.session === session) {
          erase(undefined, undefined, erasing || undefined)
        }
      }
      // Shown now, it would run out unseen, under the sheet or in the background.
      const later = (show: () => void) => {
        if (session.closed) show()
        else undo = show
      }
      if (!typed.trim() && saved !== "") erasing = erase(retry, later)
      else erasing = false
      if (erasing) {
        clearTimeout(timer)
        saved = ""
        erased = true
        // Blank with a first save still on its way: no note to erase yet, so
        // the blank write queues behind it.
      } else if (typed.trim() || saved !== "") write(typed)
    }
    this.document.addEventListener("visibilitychange", flush)
    session.add(() =>
      this.document.removeEventListener("visibilitychange", flush),
    )
    void this.nativeChrome
      .showNote({
        title: cite.label,
        text,
        placeholder: "Escreva aqui a sua nota…",
        footnote: noteKept(this.nativeChrome),
        canDelete: !!remove,
        footnotes: footnotes?.block ?? null,
        ...(noteFirst && { noteFirst }),
        ...(quote && { quote }),
      })
      .then((up) => {
        presented = up
        if (up) {
          previous?.unsubscribe()
          return
        }
        session.unsubscribe()
        if (this.session === session) this.session = previous
      })
  }
}
