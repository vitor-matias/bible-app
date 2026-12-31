import { Injectable, inject } from "@angular/core"
import { OnboardingService } from "./onboarding.service"
import { PreferencesService } from "./preferences.service"
import { SplashService } from "./splash.service"

/** How long a chapter has been open, with the reader not yet at the picker, before the hint. */
export const PICKER_HINT_DELAY_MS = 4000

/**
 * The hint that the passage in the header is a button: shown to a reader who
 * has never opened the picker, once each time the app or page opens, until they do,
 * and never over the wizard. The web header plays its own; the apps' native bars play theirs.
 */
@Injectable({ providedIn: "root" })
export class PassagePickerHintService {
  private readonly preferences = inject(PreferencesService)
  private readonly onboarding = inject(OnboardingService)
  private readonly splash = inject(SplashService)

  /** Kept here too: a write that storage refuses still ends the hint for this session. */
  private usedThisSession = false
  /** Played already this session: once a launch, not on every chapter (blind playtest). */
  private played = false

  /** The reader opened the picker: it needs no hint. */
  markUsed(): void {
    this.usedThisSession = true
    this.preferences.setPassagePickerUsed()
  }

  /**
   * What to do about the hint now: play it, wait (the wizard is up or its offer is due: try again
   * later), or done with it (the picker has been used, or this can't be
   * remembered).
   */
  claim(): "play" | "wait" | "done" {
    const answer = this.peek()
    if (answer === "play") this.played = true
    return answer
  }

  /** As claim(), for one only asking: the hint isn't used up. */
  peek(): "play" | "wait" | "done" {
    if (
      this.played ||
      this.usedThisSession ||
      this.preferences.getPassagePickerUsed()
    ) {
      return "done"
    }
    // The first visit's offer of the tour goes first, then this hint.
    if (
      this.splash.showing ||
      this.onboarding.isOpen ||
      this.onboarding.firstVisitOfferOwed
    ) {
      return "wait"
    }
    return "play"
  }
}
