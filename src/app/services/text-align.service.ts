import { DOCUMENT, isPlatformBrowser } from "@angular/common"
import { Injectable, inject, PLATFORM_ID } from "@angular/core"
import { PreferencesService } from "./preferences.service"

/** Window widths where the paged view's two columns are each under 520 px. */
const NARROW_COLUMNS =
  "(min-width: 768px) and (max-width: 1222px), (min-width: 1400px) and (max-width: 1599px)"

/**
 * The reader's text: ragged-right on a phone or at the largest text sizes,
 * justified otherwise, until the reader chooses, then as chosen. The choice is a class on <html>
 * (`ragged-text` or `justified-text`, styles.css).
 */
@Injectable({
  providedIn: "root",
})
export class TextAlignService {
  private readonly document = inject(DOCUMENT)
  private readonly platformId = inject(PLATFORM_ID)
  private readonly preferences = inject(PreferencesService)
  private choice = this.preferences.getRaggedText()
  // The reader's phone default, bible-reader.component.css: ragged-right.
  private readonly phone = isPlatformBrowser(this.platformId)
    ? this.document.defaultView?.matchMedia("(max-width: 480px)")
    : undefined

  // The paged view's two columns, under ~520 px each (an iPad, a small
  // desktop window): the window widths of the rule in styles.css.
  private readonly narrowColumns = isPlatformBrowser(this.platformId)
    ? this.document.defaultView?.matchMedia(NARROW_COLUMNS)
    : undefined

  constructor() {
    this.apply()
  }

  /** How the text is set now: the reader's choice, else the screen's or the
   *  text size's default (`large-text`, UnifiedGesturesDirective). */
  get ragged(): boolean {
    return (
      this.choice ??
      (this.phone?.matches ||
        (this.narrowColumns?.matches === true &&
          this.document.querySelector(".paged-view") !== null) ||
        this.document.querySelector(".text-container.large-text") !== null)
    )
  }

  /** Whether the text is hyphenated: always, ragged-right included (styles.css). */
  get hyphenated(): boolean {
    return true
  }

  toggle(): void {
    this.choice = !this.ragged
    this.preferences.setRaggedText(this.choice)
    this.apply()
  }

  private apply(): void {
    if (!isPlatformBrowser(this.platformId)) return
    const classes = this.document.documentElement.classList
    classes.toggle("ragged-text", this.choice === true)
    classes.toggle("justified-text", this.choice === false)
  }
}
