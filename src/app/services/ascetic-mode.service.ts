import { Injectable, inject, type OnDestroy } from "@angular/core"
import { Capacitor } from "@capacitor/core"
import { ASCETIC_MODE_PLUGIN } from "../tokens"

/** Less than anyone needs to read a verse: a flick to the end is no reading. */
export const SECONDS_PER_VERSE = 2

/**
 * Tells the iOS app's «Modo ascético» (AsceticMode.swift, a prototype) that a
 * chapter was read: its end was on screen, and it was open long enough.
 */
@Injectable({ providedIn: "root" })
export class AsceticModeService implements OnDestroy {
  private readonly plugin = inject(ASCETIC_MODE_PLUGIN)
  private timer?: ReturnType<typeof setInterval>

  /** Follows the chapter just shown, in place of the last one. */
  watch(verses: number, endInView: () => boolean): void {
    this.stop()
    if (!verses || !Capacitor.isPluginAvailable("AsceticMode")) return
    let seconds = 0
    let reachedEnd = false
    // Polled, as a chapter that fits the screen never scrolls.
    this.timer = setInterval(() => {
      if (document.visibilityState !== "visible") return
      seconds++
      reachedEnd ||= endInView()
      if (!reachedEnd || seconds < verses * SECONDS_PER_VERSE) return
      this.stop()
      void this.plugin.chapterRead()
    }, 1000)
  }

  stop(): void {
    clearInterval(this.timer)
  }

  ngOnDestroy(): void {
    this.stop()
  }
}
