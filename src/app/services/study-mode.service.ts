import { isPlatformBrowser } from "@angular/common"
import {
  afterNextRender,
  computed,
  DestroyRef,
  Injectable,
  Injector,
  inject,
  PLATFORM_ID,
  signal,
} from "@angular/core"
import { Subject } from "rxjs"
import { NativeChromeService } from "./native-chrome.service"
import { PreferencesService } from "./preferences.service"

/**
 * Narrowest window the three-column study layout is offered at. Below it the
 * two side columns would leave the text a gutter to read in, so the menu does
 * not offer it at all rather than offering it and disappointing.
 */
export const STUDY_MODE_MIN_WIDTH = 1024

/** The tabs of study mode's panel, which the text can ask for by name. */
export type StudyPanelTab = "references" | "footnotes" | "search"

/**
 * Study mode is the website's own: the apps draw their own bars and have no
 * room for three columns. It is on when the reader asked for it (remembered),
 * the window is wide enough (measured), and this is neither a server render
 * nor an app. Shrinking a window falls back to the one-column reader without
 * forgetting the choice.
 *
 * This is the only part of study mode in the first download: the layout, the
 * rail and the panel are lazy chunks, fetched when `active` first turns on.
 */
@Injectable({ providedIn: "root" })
export class StudyModeService {
  private readonly platformId = inject(PLATFORM_ID)
  private readonly preferences = inject(PreferencesService)
  private readonly nativeChrome = inject(NativeChromeService)
  private readonly destroyRef = inject(DestroyRef)
  private readonly injector = inject(Injector)

  private readonly widthQuery?: MediaQueryList
  private readonly wide = signal(false)
  private readonly asked = signal(false)

  /** The window is wide enough, and this is a browser tab: study mode can be offered. */
  readonly available = this.wide.asReadonly()
  /** The reader asked for study mode. */
  readonly enabled = this.asked.asReadonly()
  readonly active = computed(() => this.wide() && this.asked())
  /**
   * The study layout is on screen, which is when the header swaps its toolbar
   * for the one-row chrome: that row reads tokens the layout's chunk brings, so
   * it waits for it. Set by the layout itself.
   */
  readonly layoutDrawn = signal(false)

  private readonly keys = signal(true)
  /**
   * Whether study mode's one-letter keys act. A letter a screen reader also
   * uses, or one pressed by accident, folds a column or leaves the verse; they
   * are on by default and the reader can turn them off (WCAG 2.1.4).
   */
  readonly shortcutsEnabled = this.keys.asReadonly()

  setShortcutsEnabled(enabled: boolean): void {
    if (enabled === this.keys()) return
    this.keys.set(enabled)
    this.preferences.setStudyShortcuts(enabled)
  }

  private readonly panelRequests = new Subject<StudyPanelTab>()
  /** What the text asks the panel to show: a click on a footnote marker, say. */
  readonly panelRequests$ = this.panelRequests.asObservable()

  showInPanel(tab: StudyPanelTab): void {
    this.panelRequests.next(tab)
  }

  constructor() {
    // Server-rendered HTML has no window to measure, and the apps have no
    // study mode: both always ship the one-column reader.
    if (!isPlatformBrowser(this.platformId) || this.nativeChrome.enabled) return

    this.asked.set(this.preferences.getStudyMode())
    this.keys.set(this.preferences.getStudyShortcuts())
    this.widthQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia(`(min-width: ${STUDY_MODE_MIN_WIDTH}px)`)
        : undefined

    // Measured after the first render, not in the constructor: the page the
    // server sent is the one-column reader, and hydrating it as three columns
    // would not match it.
    afterNextRender(() => this.refreshAvailability(), {
      injector: this.injector,
    })

    const onChange = () => this.refreshAvailability()
    const query = this.widthQuery
    if (query?.addEventListener) {
      query.addEventListener("change", onChange)
      this.destroyRef.onDestroy(() =>
        query.removeEventListener("change", onChange),
      )
    } else {
      // Without a MediaQueryList (or the old addListener pair of Safari 13)
      // the resize event is the only way to hear the threshold crossed.
      window.addEventListener("resize", onChange)
      this.destroyRef.onDestroy(() =>
        window.removeEventListener("resize", onChange),
      )
    }
  }

  /** Re-measures the window. Called when the query flips, and by tests. */
  refreshAvailability(): void {
    if (!isPlatformBrowser(this.platformId) || this.nativeChrome.enabled) return
    this.wide.set(
      this.widthQuery?.matches ?? window.innerWidth >= STUDY_MODE_MIN_WIDTH,
    )
  }

  setEnabled(enabled: boolean): void {
    if (enabled === this.asked()) return
    this.asked.set(enabled)
    this.preferences.setStudyMode(enabled)
  }

  toggle(): void {
    this.setEnabled(!this.asked())
  }
}
