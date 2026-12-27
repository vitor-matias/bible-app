import { Injectable, inject, type OnDestroy } from "@angular/core"
import { Capacitor } from "@capacitor/core"
import { ASCETIC_MODE_PLUGIN } from "../tokens"

/** Less than anyone needs to read a verse: a flick to the end is no reading. */
export const SECONDS_PER_VERSE = 2
/** How often reading time is reported. */
export const REPORT_SECONDS = 10

/**
 * Tells the apps' «Modo ascético» (AsceticMode.swift and .kt, a prototype) how
 * long the reader has been reading, and that a chapter was read: its end was on
 * screen, and it was open long enough.
 */
@Injectable({ providedIn: "root" })
export class AsceticModeService implements OnDestroy {
  private readonly plugin = inject(ASCETIC_MODE_PLUGIN)
  private timer?: ReturnType<typeof setInterval>
  /** Kept from chapter to chapter, or short ones would count for less. */
  private unreported = 0
  /** What was read counts for its own day only, as it does natively. */
  private day?: string

  /** Follows the chapter just shown, in place of the last one. */
  watch(verses: number, endInView: () => boolean): void {
    this.stop()
    if (!verses || !Capacitor.isPluginAvailable("AsceticMode")) return
    let seconds = 0
    let reachedEnd = false
    let counted = false
    // Polled, as a chapter that fits the screen never scrolls.
    const timer = setInterval(async () => {
      if (document.visibilityState !== "visible") return
      // The page can't tell: it stays visible under the apps' own sheets.
      const { covered } = await this.plugin.covered()
      if (covered || timer !== this.timer) return
      const today = new Date().toDateString()
      if (today !== this.day) {
        this.day = today
        this.unreported = 0
        seconds = 0
        reachedEnd = false
        counted = false
      }
      seconds++
      if (++this.unreported === REPORT_SECONDS) {
        this.unreported = 0
        void this.plugin.read({ seconds: REPORT_SECONDS })
      }
      if (counted) return
      reachedEnd ||= endInView()
      if (!reachedEnd || seconds < verses * SECONDS_PER_VERSE) return
      counted = true
      void this.plugin.read({ chapter: true })
    }, 1000)
    this.timer = timer
  }

  stop(): void {
    clearInterval(this.timer)
    this.timer = undefined
  }

  ngOnDestroy(): void {
    this.stop()
  }
}
