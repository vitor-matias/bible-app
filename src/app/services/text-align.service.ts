import { DOCUMENT, isPlatformBrowser } from "@angular/common"
import { Injectable, inject, PLATFORM_ID, signal } from "@angular/core"
import { PreferencesService } from "./preferences.service"

/**
 * The reader's text: ragged-right in a narrow column (`--reading-align`,
 * styles.css) or at the largest text sizes, justified otherwise, until the
 * reader chooses, then as chosen. The choice is a class on <html>
 * (`ragged-text` or `justified-text`, styles.css).
 */
@Injectable({
  providedIn: "root",
})
export class TextAlignService {
  private readonly document = inject(DOCUMENT)
  private readonly platformId = inject(PLATFORM_ID)
  private readonly preferences = inject(PreferencesService)
  private readonly chosen = signal(this.preferences.getRaggedText())
  /** The reader's choice, true for ragged-right; none until they make one. */
  readonly choice = this.chosen.asReadonly()

  constructor() {
    this.apply()
  }

  /** How the text is set now: the reader's choice, else the screen's or the
   *  text size's default (`large-text`, UnifiedGesturesDirective). */
  get ragged(): boolean {
    return this.choice() ?? this.raggedByDefault
  }

  private get raggedByDefault(): boolean {
    if (!isPlatformBrowser(this.platformId)) return false
    // Two columns of pages narrow the text more than the window says.
    const text =
      this.document.querySelector(".paged-view") ?? this.document.body
    const align = getComputedStyle(text).getPropertyValue("--reading-align")
    return (
      align.trim() === "start" ||
      this.document.querySelector(".text-container.large-text") !== null
    )
  }

  /** Whether the text is hyphenated: always, unless the reader chose
   *  ragged-right (`html.ragged-text`, styles.css; the reader's own text
   *  hyphenates even so at the largest sizes); the defaults' ragged text
   *  still hyphenates. */
  get hyphenated(): boolean {
    return this.choice() !== true
  }

  toggle(): void {
    const ragged = !this.ragged
    this.chosen.set(ragged)
    this.preferences.setRaggedText(ragged)
    this.apply()
  }

  private apply(): void {
    if (!isPlatformBrowser(this.platformId)) return
    const classes = this.document.documentElement.classList
    classes.toggle("ragged-text", this.choice() === true)
    classes.toggle("justified-text", this.choice() === false)
  }
}
