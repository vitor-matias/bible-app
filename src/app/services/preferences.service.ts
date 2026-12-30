import { Injectable } from "@angular/core"
import { safeLocalStorage } from "../utils/web-storage"

export const READING_FONTS = ["literata", "atkinson", "opendyslexic"] as const
export type ReadingFont = (typeof READING_FONTS)[number]

export const TEXT_SPACINGS = ["normal", "wide", "wider"] as const
export type TextSpacing = (typeof TEXT_SPACINGS)[number]

@Injectable({
  providedIn: "root",
})
export class PreferencesService {
  private storageRef: Storage | null = null

  /**
   * Whether the window suits two pages (getViewMode). Looked at once, as the
   * app starts: later the soft keyboard shortens an Android tablet's window,
   * and a reader made then (a search result) would open the other way.
   */
  private readonly wideWindow =
    globalThis.matchMedia?.(
      "(min-width: 1024px) and (min-height: 600px) and (orientation: landscape)",
    ).matches === true

  /** localStorage is absent or non-functional while server-rendering; degrade to defaults. */
  private get storage(): Storage | null {
    // The probe behind safeLocalStorage() costs a real write, and every
    // preference read and write goes through here — resolve it once. A failed
    // probe is deliberately not cached, so storage that only becomes usable
    // later (quota freed, permission granted) is still picked up.
    if (!this.storageRef) {
      this.storageRef = safeLocalStorage()
    }
    return this.storageRef
  }

  /**
   * Storage can still fail after the probe (full, or access revoked): a read
   * then gives undefined, as unusable storage does, and a write is not kept.
   */
  private read(key: string): string | null | undefined {
    try {
      return this.storage?.getItem(key)
    } catch {
      return undefined
    }
  }

  private write(key: string, value: string): void {
    try {
      this.storage?.setItem(key, value)
    } catch {
      // Not kept; the preference applies until the app closes.
    }
  }

  private remove(key: string): void {
    try {
      this.storage?.removeItem(key)
    } catch {
      // Not removed; the stored value is read again next launch.
    }
  }

  private readonly KEYS = {
    AUTO_SCROLL_SPEED: "autoScrollLinesPerSecond",
    AUTO_SCROLL_CONTROLS: "autoScrollControlsVisible",
    BOOK_ID: "book",
    CHAPTER_NUMBER: "chapter",
    VERSE: "verse",
    THEME: "theme",
    FONT_SIZE_PREFIX: "fontSize",
    VIEW_MODE: "viewMode",
    STUDY_MODE: "studyMode",
    STUDY_SHORTCUTS: "studyShortcuts",
    STUDY_SIDEBAR_COLLAPSED: "studySidebarCollapsed",
    STUDY_PANEL_COLLAPSED: "studyPanelCollapsed",
    STUDY_COLUMN_WIDTHS: "studyColumnWidths",
    ONBOARDING_SEEN: "onboardingSeen",
    APP_PROMO_SEEN: "appPromoSeen",
    NATIVE_BARS_ONBOARDING_SEEN: "nativeBarsOnboardingSeen",
    RAGGED_TEXT: "raggedText",
    READING_FONT: "readingFont",
    TEXT_SPACING: "textSpacing",
    PASSAGE_PICKER_USED: "passagePickerUsed",
    VERSE_HINT_SEEN: "verseHintSeen",
    TOUR_OFFERED: "tourOffered",
  }

  /**
   * Whether the reader has opened the book picker. As getOnboardingSeen, true
   * when storage is unusable: a hint that can't be remembered would repeat.
   */
  getPassagePickerUsed(): boolean {
    const stored = this.read(this.KEYS.PASSAGE_PICKER_USED)
    return stored === undefined || stored === "true"
  }

  setPassagePickerUsed(): void {
    this.write(this.KEYS.PASSAGE_PICKER_USED, "true")
  }

  /** Whether the hint to tap a verse was shown; true when storage is unusable, as above. */
  getVerseHintSeen(): boolean {
    const stored = this.read(this.KEYS.VERSE_HINT_SEEN)
    return stored === undefined || stored === "true"
  }

  setVerseHintSeen(): void {
    this.write(this.KEYS.VERSE_HINT_SEEN, "true")
  }

  /** Whether the toast offering the tour was shown; as above. */
  getTourOffered(): boolean {
    const stored = this.read(this.KEYS.TOUR_OFFERED)
    return stored === undefined || stored === "true"
  }

  setTourOffered(): void {
    this.write(this.KEYS.TOUR_OFFERED, "true")
  }

  /** The reader's choice of ragged-right (true) or justified (false) text; null until they make one. */
  getRaggedText(): boolean | null {
    const stored = this.read(this.KEYS.RAGGED_TEXT)
    return stored === "true" ? true : stored === "false" ? false : null
  }

  setRaggedText(ragged: boolean): void {
    this.write(this.KEYS.RAGGED_TEXT, ragged.toString())
  }

  getReadingFont(): ReadingFont {
    const stored = this.read(this.KEYS.READING_FONT)
    return READING_FONTS.find((font) => font === stored) ?? "literata"
  }

  setReadingFont(font: ReadingFont): void {
    this.write(this.KEYS.READING_FONT, font)
  }

  getTextSpacing(): TextSpacing {
    const stored = this.read(this.KEYS.TEXT_SPACING)
    return TEXT_SPACINGS.find((spacing) => spacing === stored) ?? "normal"
  }

  setTextSpacing(spacing: TextSpacing): void {
    this.write(this.KEYS.TEXT_SPACING, spacing)
  }

  getTheme(): "light" | "dark" | "system" | null {
    const stored = this.read(this.KEYS.THEME)
    return stored === "light" || stored === "dark" || stored === "system"
      ? stored
      : null
  }

  setTheme(theme: "light" | "dark" | "system"): void {
    this.write(this.KEYS.THEME, theme)
  }

  getFontSize(context: string = "default"): number | null {
    const key = `${this.KEYS.FONT_SIZE_PREFIX}${context}`
    const stored = this.read(key)
    const parsed = stored ? Number(stored) : null
    return Number.isFinite(parsed) ? parsed : null
  }

  setFontSize(size: number, context: string = "default"): void {
    const key = `${this.KEYS.FONT_SIZE_PREFIX}${context}`
    this.write(key, size.toString())
  }

  /** Forgets the chosen size: the text opens at the standard (or system) size again. */
  clearFontSize(context: string = "default"): void {
    this.remove(`${this.KEYS.FONT_SIZE_PREFIX}${context}`)
  }

  getAutoScrollSpeed(): number | null {
    const stored = this.read(this.KEYS.AUTO_SCROLL_SPEED)
    const parsed = stored ? Number.parseFloat(stored) : null
    return Number.isFinite(parsed) && parsed !== null && parsed > 0
      ? parsed
      : null
  }

  setAutoScrollSpeed(speed: number): void {
    this.write(this.KEYS.AUTO_SCROLL_SPEED, speed.toString())
  }

  getAutoScrollControlsVisible(): boolean {
    const stored = this.read(this.KEYS.AUTO_SCROLL_CONTROLS)
    return stored === "true"
  }

  setAutoScrollControlsVisible(visible: boolean): void {
    this.write(this.KEYS.AUTO_SCROLL_CONTROLS, visible.toString())
  }

  getLastBookId(): string | null {
    return this.read(this.KEYS.BOOK_ID) ?? null
  }

  setLastBookId(bookId: string): void {
    this.write(this.KEYS.BOOK_ID, bookId)
  }

  getLastChapterNumber(): number | null {
    const stored = this.read(this.KEYS.CHAPTER_NUMBER)
    const parsed = stored ? Number.parseInt(stored, 10) : null
    return Number.isFinite(parsed) ? parsed : null
  }

  setLastChapterNumber(chapter: number): void {
    this.write(this.KEYS.CHAPTER_NUMBER, chapter.toString())
  }

  /** The verse (or introduction's paragraph) being read in the last chapter, by its element's id; null at its top. */
  getLastVerse(): number | null {
    const stored = this.read(this.KEYS.VERSE)
    const parsed = stored ? Number.parseInt(stored, 10) : null
    return Number.isFinite(parsed) ? parsed : null
  }

  setLastVerse(verse: number | null): void {
    if (verse === null) this.remove(this.KEYS.VERSE)
    else this.write(this.KEYS.VERSE, verse.toString())
  }

  /**
   * The reader's choice of view. Until they make one, two pages where the
   * window suits them: wide, landscape and tall enough (a desktop, a tablet on
   * its side), not a phone either way up. Scrolling on the server.
   */
  getViewMode(): "scrolling" | "paged" {
    const stored = this.read(this.KEYS.VIEW_MODE)
    if (stored === "paged" || stored === "scrolling") return stored
    return this.wideWindow ? "paged" : "scrolling"
  }

  setViewMode(mode: "scrolling" | "paged"): void {
    this.write(this.KEYS.VIEW_MODE, mode)
  }

  /**
   * Without usable storage "seen" can never be recorded, so report it as seen:
   * missing the wizard once beats having it reopen on every launch.
   */
  getOnboardingSeen(): boolean {
    const stored = this.read(this.KEYS.ONBOARDING_SEEN)
    return stored === undefined || stored === "true"
  }

  setOnboardingSeen(seen: boolean): void {
    this.write(this.KEYS.ONBOARDING_SEEN, seen.toString())
  }

  /**
   * Whether the onboarding was seen with the Android app's native bars,
   * which replaced its web header. As getOnboardingSeen, seen when storage
   * is unusable.
   */
  getNativeBarsOnboardingSeen(): boolean {
    const stored = this.read(this.KEYS.NATIVE_BARS_ONBOARDING_SEEN)
    return stored === undefined || stored === "true"
  }

  setNativeBarsOnboardingSeen(seen: boolean): void {
    this.write(this.KEYS.NATIVE_BARS_ONBOARDING_SEEN, seen.toString())
  }

  /**
   * Whether the reader asked for study mode on the web. Off by default: the
   * layout only exists on wide windows, so nobody gets it unasked.
   */
  getStudyMode(): boolean {
    return this.read(this.KEYS.STUDY_MODE) === "true"
  }

  setStudyMode(enabled: boolean): void {
    this.write(this.KEYS.STUDY_MODE, enabled.toString())
  }

  /**
   * Whether study mode's one-letter keys are on. On by default; a reader whose
   * screen reader uses the same letters can turn them off, and it is kept.
   */
  getStudyShortcuts(): boolean {
    return this.read(this.KEYS.STUDY_SHORTCUTS) !== "false"
  }

  setStudyShortcuts(enabled: boolean): void {
    this.write(this.KEYS.STUDY_SHORTCUTS, enabled.toString())
  }

  /**
   * Whether each of study mode's side columns is folded away. Kept apart from
   * study mode itself: a reader who wants the text wide keeps it wide.
   */
  getStudySidebarCollapsed(): boolean {
    return this.read(this.KEYS.STUDY_SIDEBAR_COLLAPSED) === "true"
  }

  setStudySidebarCollapsed(collapsed: boolean): void {
    this.write(this.KEYS.STUDY_SIDEBAR_COLLAPSED, collapsed.toString())
  }

  getStudyPanelCollapsed(): boolean {
    return this.read(this.KEYS.STUDY_PANEL_COLLAPSED) === "true"
  }

  setStudyPanelCollapsed(collapsed: boolean): void {
    this.write(this.KEYS.STUDY_PANEL_COLLAPSED, collapsed.toString())
  }

  /**
   * The widths the reader dragged study mode's columns to (pixels), and the
   * share of the reading column its text keeps beside an open passage. Anything
   * missing was never moved, and the layout's own width applies.
   */
  getStudyColumnWidths(): StudyColumnWidths {
    const stored = this.read(this.KEYS.STUDY_COLUMN_WIDTHS)
    if (!stored) return {}
    try {
      const parsed: unknown = JSON.parse(stored)
      if (!parsed || typeof parsed !== "object") return {}
      const widths = parsed as Record<string, unknown>
      const read = (key: string): number | undefined => {
        const value = widths[key]
        return typeof value === "number" && Number.isFinite(value)
          ? value
          : undefined
      }
      return { rail: read("rail"), panel: read("panel"), split: read("split") }
    } catch {
      // Written by hand or by something else: the defaults apply.
      return {}
    }
  }

  setStudyColumnWidths(widths: StudyColumnWidths): void {
    this.write(this.KEYS.STUDY_COLUMN_WIDTHS, JSON.stringify(widths))
  }

  /** As getOnboardingSeen: seen when storage is unusable. */
  getAppPromoSeen(): boolean {
    const stored = this.read(this.KEYS.APP_PROMO_SEEN)
    return stored === undefined || stored === "true"
  }

  setAppPromoSeen(seen: boolean): void {
    this.write(this.KEYS.APP_PROMO_SEEN, seen.toString())
  }
}

/** Pixels for the side columns, and a percentage for the reading split. */
export type StudyColumnWidths = {
  rail?: number
  panel?: number
  split?: number
}
