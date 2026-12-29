import type { PluginListenerHandle } from "@capacitor/core"
import type { OnboardingResult } from "../components/onboarding/onboarding.component"
import type { NativeOnboardingStep } from "../components/onboarding/onboarding-content"
import type { TextSize } from "../directives/unified-gesture.directive"
import type { PassagePickerData } from "../utils/passage-picker"
import type { Mark } from "./marks.service"
import type { ReadingFont, TextSpacing } from "./preferences.service"
import type { ThemeMode } from "./theme.service"

/** A tap on a native bar, its menu, the passage picker or the search field. */
export type NativeChromeAction =
  | {
      id:
        | "passage"
        | "previous"
        | "next"
        | "search"
        | "filter"
        | "filter-close"
        | "back"
        | "theme-system"
        | "theme-light"
        | "theme-dark"
        | "view-mode"
        /** Justified or ragged-right; handled by TextAlignService. */
        | "text-align"
        /** Handled by ReadingStyleService. */
        | `reading-font-${ReadingFont}`
        | `text-spacing-${TextSpacing}`
        | "font-reset"
        | "bookmarks"
        | "auto-scroll"
        | "auto-scroll-toggle"
        | "auto-scroll-slower"
        | "auto-scroll-faster"
        | "share"
        | "report"
        | "about"
        /** The menu's «As minhas notas». */
        | "my-notes"
        | "help"
        | "privacy"
        | "report-closed"
        /** A tap on the status bar; handled here (scrollToTop). */
        | "scroll-top"
        /** A tap on the toast's button; handled here (toast). */
        | "toast-action"
        /** A tap on the passage left while the bars hide; handled here. */
        | "show-bars"
        /** The selection bar's buttons (ReaderChrome.selection). */
        | "selection-note"
        | "selection-copy"
        | "selection-share"
        | "selection-done"
        /** «Sublinhar versículo» and «Nota» in the system's menu over words. */
        | "text-highlight"
        | "text-note"
    }
  /** A size down or up; the Android sheet asks for a `step` (percent) of its own. */
  | { id: "font-decrease" | "font-increase"; step?: number }
  | { id: "goto"; bookId: string; chapter?: number }
  | {
      id:
        | "bookmark-open"
        | "bookmark-set"
        | "bookmark-remove"
        | "bookmark-move"
        | "bookmark-undo"
      color: string
    }
  | { id: "bookmarks-closed" }
  /** «As minhas notas»: a row's key, «Guardar uma cópia», a file picked for «Restaurar», the sheet closed. */
  | { id: "notes-open"; key: string }
  /** A row's long-press menu. «Editar nota» closes the sheet; the others leave it open. */
  | {
      id:
        | "notes-copy"
        | "notes-share"
        | "notes-edit"
        | "notes-delete"
        | "notes-unmark"
      key: string
    }
  | { id: "notes-save-copy" }
  /** The text of the file picked; null when it was too big (BACKUP_MAX_BYTES) or couldn't be read. */
  | { id: "notes-restore"; text: string | null }
  | { id: "notes-closed" }
  /** The ✕ of a button toast: `seq` is the one it was shown with. */
  | { id: "toast-closed"; seq?: number }
  | { id: "footnote-link"; index: number }
  /** The note sheet's text, as it changes and when it closes; its delete. */
  | { id: "note-input" | "note-closed"; text: string }
  | { id: "note-delete" }
  /** A colour from Sublinhar's menu, "none" for «Sem cor». */
  | { id: "selection-mark"; color: string }
  | { id: "footnotes-closed" }
  /** iOS: the marks iCloud holds (untrusted), at launch and when another device changes them. */
  | { id: "marks-cloud"; marks: unknown[] }
  /** iOS: iCloud refused the marks for lack of space. */
  | { id: "marks-cloud-full" }
  | { id: "search-input"; text: string }
  | { id: "search-submit"; text: string }
  /** The search's book filter picked: a value of SearchChrome.filter's options. */
  | { id: "search-filter"; value: string }
  | { id: "report-submit"; topic: string; details: string }

/** The reader's bars: the menus and search on top; arrows and passage below. */
export interface ReaderChrome {
  mode: "reader"
  themeMode: ThemeMode
  passageLabel: string
  /** Shorter forms, longest first ("Dt 3"), for a toolbar too narrow for the name. */
  passageShortLabels: string[]
  passageAccessibilityLabel: string
  chapterNavigation: boolean
  canGoPrevious: boolean
  canGoNext: boolean
  search: boolean
  /** null hides the view-mode toggle. */
  viewMode: "scrolling" | "paged" | null
  /** Whether the text is set ragged-right rather than justified; null hides the choice. */
  raggedText: boolean | null
  /** The text's typeface and spacing (ReadingStyleService); null hides the choice. */
  readingFont: ReadingFont | null
  textSpacing: TextSpacing | null
  autoScrollVisible: boolean
  autoScrollAvailable: boolean
  canShare: boolean
  canReport: boolean
  /** The colour of the ribbon on this chapter, shown on the bookmark button. */
  bookmarkColor: string | null
  /** Its spoken name ("vermelho"), for VoiceOver. */
  bookmarkName: string | null
  /** When the web bundle was compiled, for the menu's small print. */
  buildVersion: string | null
  /** The text's size and range, which the Android text sheet shows; null where it has none. */
  textSize: TextSize | null
  /**
   * A list's filter (the pastoral index), for a page with no chapter arrows: a
   * button in their place sends `filter`. Open, the field the platform keeps
   * for searching a screen shows (iOS's at the bottom, Material's in the top
   * bar), what is typed arrives as search-input, and closing it sends
   * filter-close.
   */
  filterPlaceholder?: string
  filterOpen?: boolean
  /** The filter's text, for the field to follow when the page clears it. */
  query?: string
  /**
   * Verses chosen in the text ("Gn 1,1-3"): the bottom bar swaps its
   * items for Copiar and Partilhar (selection-copy, selection-share) and the
   * top bar shows the title with ✕ (selection-done). The bars stay while it
   * is set. Null or absent: nothing chosen. Sublinhar opens a menu of
   * «Sem cor» and the colours, the one the verses share ticked; a choice
   * sends selection-mark with its id ("none" for «Sem cor»).
   */
  selection?: {
    /** "Gn 1,1-3": the bar's title. */
    title: string
    /** "Génesis 1,1-3": what a screen reader says for the title. */
    label: string
    colors: { id: string; name: string; swatch: string }[]
    color: string | null
  } | null
}

/** The search page's bars: Back on top, the search field at the bottom. */
export interface SearchChrome {
  mode: "search"
  themeMode: ThemeMode
  query: string
  filter?: SearchFilter
}

/**
 * Where the words are searched: any mix of books. An option's value is its
 * book ids (one, or a block's or testament's), ticked when all are chosen; a
 * tap adds or removes them all. Each shell shows the list in a sheet and
 * sends the chosen ids back once, in search-filter.
 */
export interface SearchFilter {
  /** The chosen book ids, comma-separated; "" for the whole Bible. */
  value: string
  /** What is chosen, in a few words: "Toda a Bíblia", "4 livros". */
  label: string
  sections: { title: string; options: { value: string; label: string }[] }[]
  /** One tap from the book search was opened from, sent as its value. */
  offer?: { value: string; label: string }
}

/** A plain page's bars (e.g. the book index): Back, its title and search. */
export interface TitledPageChrome {
  mode: "page"
  themeMode: ThemeMode
  title: string
  search: boolean
}

export type PageChrome = ReaderChrome | SearchChrome | TitledPageChrome

/**
 * Auto-scroll's controls: a play button floating over the text, where the
 * reader drags it, which grows into a capsule with the speed while playing.
 */
export interface AutoScrollChrome {
  playing: boolean
  /**
   * Just the number, "1/2", "1.25". The iOS app shows none: only VoiceOver
   * says the speed, in words (speedAccessibilityLabel).
   */
  speedLabel: string
  /** In words, for VoiceOver: "1,5 linhas por segundo". */
  speedAccessibilityLabel: string
  canSlower: boolean
  canFaster: boolean
  /** False at the page's end, where there's nothing left to play. */
  canPlay: boolean
}

/**
 * Mirrors ChromeState in ios/App/App/NativeChrome.swift and
 * android/…/chrome/ChromeState.kt.
 */
export type NativeChromeState =
  | (PageChrome & {
      inert: boolean
      collapsed: boolean
      /**
       * The page's text has scrolled under the top bar. The Android bar keeps
       * the page's colour; a page's bar then draws a hairline at its edge.
       */
      scrolled: boolean
      autoScroll: AutoScrollChrome | null
      /**
       * The heading of the section being read, which the Android bar shows
       * under the passage; null before the first one is passed.
       */
      subtitle: string | null
      /**
       * The page's own background (--background-color), which the Android
       * bars take at rest and paint behind the system bars where the page
       * can't reach them.
       */
      pageColor: string | null
    })
  | { mode: "none" }

/** The bookmarks sheet. Mirrors BookmarksSheetState in BookmarksSheet.swift. */
export interface BookmarksSheetState {
  /** What a free ribbon would mark, e.g. "Mateus 11". */
  currentLabel: string
  ribbons: {
    /** The CSS colour name the bookmark stores. */
    color: string
    /** Spoken name, e.g. "Vermelho". */
    name: string
    /** The passage the ribbon marks, e.g. "Mt 5"; null when it is free. */
    label: string | null
    /** Marks the chapter being read. */
    current: boolean
  }[]
  /**
   * Whether this page can be marked; the About page can't, but its ribbons
   * still open their passages.
   */
  canMark: boolean
  /**
   * The ribbon offered to move to this chapter, or, once moved, to move back;
   * null when there is none.
   */
  move: {
    color: string
    /** As the ribbon's adjective: "vermelho". */
    name: string
    /** Where the ribbon is, or was before the move: "Mateus 5". */
    from: string
    /** Moved: the sheet offers to undo it. */
    done: boolean
  } | null
}

/**
 * «As minhas notas» in the apps: the reader's notes and highlights, newest
 * first, in a native list. The web keeps the rules (the order, the wording,
 * what opens); the shells only draw and report taps. Mirrors NotesSheetState
 * in NotesSheet.swift and the notes sheet in Sheets.kt.
 */
export interface NotesSheetState {
  /** The sheet's title: "As minhas notas". */
  title: string
  /** Under the title: where the notes are kept. */
  kept: string
  /** The warning that notes are kept for this visit only; null when they are stored. */
  warning: string | null
  /** «Guardar uma cópia» is enabled: there is something to keep. */
  canSave: boolean
  /** Shown instead of the list when it is empty. */
  empty: string
  entries: NotesSheetEntry[]
}

export interface NotesSheetEntry {
  /** What notes-open reports. */
  key: string
  /** The passage: "Mateus 5,3-5". */
  label: string
  /** The note's title, when it has one. */
  title: string | null
  /** The note's text, which the row shows the start of; null for a highlight. */
  note: string | null
  /** The highlight's colour; null for a note on its own. */
  color: { id: string; name: string; swatch: string } | null
  /** The start of the verses' text; null until the chapter is loaded, or without it. */
  text: string | null
  /**
   * The start of what a screen reader says: "Mateus 5,3, sublinhado a azul, nota".
   * The shells add the title, the note and the verses' text after it.
   */
  spoken: string
}

/** A verse's footnotes. Mirrors FootnotesSheetState in FootnotesSheet.swift. */
export interface FootnotesSheetState {
  /** The verse, e.g. "Mateus 11,3". */
  title: string
  /** The reader's text size, 1 = 100%: the iPhone's own text size included. */
  fontScale: number
  /** Set as the reader's text is now (TextAlignService): ragged-right or justified. */
  raggedText: boolean
  /** Hyphenated as the reader's text: unless the reader chose ragged-right. */
  hyphenate: boolean
  /** The reader's typeface: the notes are set in the system's serif for
   *  Literata, else in its sans-serif. */
  readingFont: ReadingFont
  /** The reader's spacing: a factor on the line height, and em between letters. */
  leading: number
  tracking: number
  notes: {
    /** The note's marker, e.g. "3". */
    reference: string
    /** Text runs; a run with `link` is a reference, reported by index. */
    parts: { text: string; link?: number }[]
  }[]
}

/** The report form. Mirrors ReportSheetState in ReportSheet.swift. */
export interface ReportSheetState {
  /** What is being reported on, e.g. "Encontrou algum problema em …?". */
  message: string
  topics: readonly { value: string; label: string }[]
  placeholder: string
  maxLength: number
}

/**
 * The reader's own note on a verse or range, in a native sheet: a text
 * field, ✕ and, for a note that exists, «Apagar nota». What is
 * typed comes as note-input (as it changes) and note-closed (when the sheet
 * goes, however); «Apagar nota» sends note-delete and closes it.
 */
export interface NoteSheetState {
  /** The passage, e.g. "Mateus 5,3-4". */
  title: string
  text: string
  placeholder: string
  /** Under the field: where the note is kept. */
  footnote: string
  canDelete: boolean
  /**
   * The verse's own footnotes, shown with its note in the one sheet (a tap on
   * the pencil and on the footnote marker open the same). Their references
   * are links: a tap sends footnote-link with the index, then the sheet goes
   * (note-closed follows, with the text). Absent or null where the verse has
   * none, or where the plain editor was asked for (the bar's Nota). With
   * footnotes the field takes no focus on its own: the keyboard would cover
   * what was tapped to be read.
   */
  footnotes?: NoteFootnotes | null
  /**
   * Which of the two parts comes first: what was tapped. Set from the pencil,
   * with footnotes; absent from the footnote marker (footnotes first).
   */
  noteFirst?: boolean
  /** The verse's words, shown over the field: the sheet covers the text. */
  quote?: string
}

/** A verse's footnotes as the note sheet shows them: those of FootnotesSheetState. */
export type NoteFootnotes = Pick<
  FootnotesSheetState,
  | "fontScale"
  | "raggedText"
  | "hyphenate"
  | "readingFont"
  | "leading"
  | "tracking"
  | "notes"
>

export interface NativeToastOptions {
  /**
   * Makes the whole toast a button, the message its label, with a close
   * button beside it, as Books' "Back to Page" is. It stays until one of them
   * is tapped or another toast replaces it.
   */
  onTap?: () => void
  /** An SF Symbol before the button's label. */
  symbol?: string
  /**
   * What was done, for an undo («Nota apagada»): the Android app shows it
   * with a «Desfazer» button of its own, the rest of the toast being none, as
   * a tap meant for the text under it undid the change.
   */
  undone?: string
  /**
   * The way back to where the reader was ("Voltar para …"): in the Android
   * app it also goes once they have read on a screen's height, as a snackbar
   * would stay over a line of the text otherwise.
   */
  returnToPage?: boolean
  /** The way back went by itself, the reader reading on (Android). */
  onReadOn?: () => void
  /** The reader closed it with its ✕. */
  onClose?: () => void
}

export interface SheetPresented {
  presented: boolean
}

/** A passage for the shell's share sheet. */
export interface NativeShareOptions {
  /** Mail's subject. */
  title: string
  text: string
  /** Left out when the text already ends in it. */
  url?: string
  /** Heads the link's preview, beside the app's icon. */
  linkTitle: string
}

/** A file for the share sheet: «Guardar uma cópia» of the notes. */
export interface NativeFileOptions {
  /** "biblia-notas-2026-12-15.json". */
  name: string
  text: string
  mime: string
}

/** The space the bars cover, in CSS pixels. */
export interface ChromeInsets {
  top: number
  bottom: number
  /**
   * Whether the reader's bars did hide: under VoiceOver the shell keeps them.
   * Older shells don't say.
   */
  collapsed?: boolean
}

/** The Android bars' colours that the web's own surfaces match. */
export interface NativePalette {
  /** For the chapter cards, among the bars: "#EEE7E3". */
  surfaceContainerHigh?: string
  /** The pastoral index's list: its open theme, section titles and fast scroller. */
  surfaceContainerLow?: string
  primary?: string
  onPrimary?: string
  onSurfaceVariant?: string
}

export interface NativeChromePlugin {
  setState(state: NativeChromeState): Promise<ChromeInsets>
  /**
   * Fades out the splash, which the shell shows by itself at launch, once its
   * scene has been seen for 2.5 seconds. Resolves when it is gone.
   */
  hideSplash(): Promise<void>
  /**
   * How far through the chapter the reader is, 0 to 1, for the Android bar's
   * progress line; null hides it. Android only.
   */
  setProgress(progress: { value: number | null }): Promise<void>
  showPicker(data: PassagePickerData): Promise<void>
  /**
   * A tip on the bar's passage that it opens the books, for a reader who never
   * has. The shell dismisses it by itself, and on a tap of the passage.
   */
  showPassageHint(): Promise<void>
  /**
   * The sheets say whether they were presented: not over another sheet, and
   * then no *-closed event follows. One on its way out is waited for, so its
   * *-closed comes before the answer.
   */
  showBookmarks(state: BookmarksSheetState): Promise<SheetPresented>
  /** Refreshes the bookmarks sheet if it is still open. */
  updateBookmarks(state: BookmarksSheetState): Promise<void>
  /** «As minhas notas», over the page; the shell picks the file for «Restaurar». */
  showNotes(state: NotesSheetState): Promise<SheetPresented>
  /** Refreshes the notes sheet if it is still open. */
  updateNotes(state: NotesSheetState): Promise<void>
  showFootnotes(state: FootnotesSheetState): Promise<SheetPresented>
  showToast(options: {
    message: string
    button?: boolean
    symbol?: string
    undone?: string
    seq?: number
  }): Promise<void>
  /** Takes the toast down, if one is showing. */
  hideToast(): Promise<void>
  showReport(state: ReportSheetState): Promise<SheetPresented>
  showNote(state: NoteSheetState): Promise<SheetPresented>
  /**
   * How many verses the words selected in the text touch (0: none, or the
   * words are elsewhere). While there are any, the system's menu over them
   * has «Sublinhar versículo» («versículos» for more) and «Nota» first,
   * sent as text-highlight and text-note.
   */
  setTextSelection(options: { verses: number }): Promise<void>
  /** The answer to report-submit: the sheet closes, or shows `message`. */
  finishReport(result: { sent: boolean; message?: string }): Promise<void>
  /**
   * Resolves once the sheet is dismissed, however that happened; at once,
   * with `presented: false`, when it didn't come up.
   */
  showOnboarding(options: {
    steps: NativeOnboardingStep[]
  }): Promise<SheetPresented & Partial<OnboardingResult>>
  /**
   * Resolves once the share sheet closes; at once, with `completed: false`,
   * when it didn't come up.
   */
  share(options: NativeShareOptions): Promise<{ completed: boolean }>
  /**
   * The share sheet with a file: «Guardar em Ficheiros», Drive, Mail.
   * Resolves once it closes, with whether the file went somewhere.
   */
  shareFile(options: NativeFileOptions): Promise<{ completed: boolean }>
  /**
   * iOS only: hands the native side every mark (deletion records included)
   * to keep in iCloud. Never called on Android or the website. `first`: the
   * page's first push of this load, which only asks: the native side reads
   * the store, writes nothing, and replies with `marks-cloud`.
   */
  syncMarks(options: { marks: Mark[]; first?: boolean }): Promise<void>
  /**
   * Puts the text on the clipboard. `confirmed`: the system shows that it
   * did (Android 13 and later), so the page needn't.
   */
  copy(options: { text: string }): Promise<{ confirmed: boolean }>
  addListener(
    eventName: "action",
    listener: (action: NativeChromeAction) => void,
  ): Promise<PluginListenerHandle>
  addListener(
    eventName: "insets",
    listener: (insets: ChromeInsets) => void,
  ): Promise<PluginListenerHandle>
  /** The Android app's bar colours, from the wallpaper or the brown. */
  addListener(
    eventName: "palette",
    listener: (palette: NativePalette) => void,
  ): Promise<PluginListenerHandle>
}
