import { Injectable, inject } from "@angular/core"
import {
  MatDialog,
  type MatDialogConfig,
  type MatDialogRef,
} from "@angular/material/dialog"
import { NavigationEnd, NavigationStart, Router } from "@angular/router"
import { Capacitor } from "@capacitor/core"
import { first, race, take, timer } from "rxjs"
import {
  OnboardingComponent,
  type OnboardingResult,
  type OnboardingSource,
} from "../components/onboarding/onboarding.component"
import {
  nativeOnboardingSteps,
  ONBOARDING_STEPS,
} from "../components/onboarding/onboarding-content"
import { AnalyticsService } from "./analytics.service"
import { NativeChromeService } from "./native-chrome.service"
import { PodcastPlayerService } from "./podcast-player.service"
import { PreferencesService } from "./preferences.service"
import { SplashService } from "./splash.service"

/** Let the reader paint before the wizard slides over it on a first visit. */
export const FIRST_LAUNCH_DELAY_MS = 800

/** «/» itself, whatever its query («/?utm_source=…») or fragment. */
const isHome = (url: string) => /^\/?([?#]|$)/.test(url)

/**
 * Where new visitors arrive, with or without a trailing slash or query: the
 * /app landing page, and a +365 day sent as a link (/mais365?dia=N), which
 * the wizard would cover.
 */
const isLanding = (url: string) => /^\/(?:app|mais365|365)\/?([?#]|$)/.test(url)

/**
 * How long a first visit at «/» waits to be passed on to the last chapter read
 * or «Sobre»: the books may never come (offline), and the wizard shows anyway.
 */
export const HOME_REDIRECT_WAIT_MS = 5000

/**
 * An address that is a passage, not «/», «/sobre/…», a theme of the index
 * («/indice/amor», which is no passage either) or a single page.
 */
const isPassage = (path: string) =>
  /^\/(?!sobre\/|indice\/)[^/]+\/[^/]+/.test(path)

@Injectable({
  providedIn: "root",
})
export class OnboardingService {
  private readonly dialog = inject(MatDialog)
  private readonly preferencesService = inject(PreferencesService)
  private readonly analyticsService = inject(AnalyticsService)

  private dialogRef: MatDialogRef<
    OnboardingComponent,
    OnboardingResult
  > | null = null
  private nativeOpen = false
  private offerOwed = false

  /**
   * A first visit arrived at a passage: it is owed a toast offering the
   * tour, not the tour over the verse. The hints wait for it (see claim).
   */
  get firstVisitOfferOwed(): boolean {
    return this.offerOwed
  }

  /**
   * The toast was let go for this visit or, `shown`, for good: left to time
   * out, it came back with every passage link opened.
   */
  settleFirstVisitOffer(shown = false): void {
    this.offerOwed = false
    if (shown) this.preferencesService.setTourOffered()
  }

  /**
   * The address turned out not to be a passage (not-found page): the owed
   * toast has no verse to sit beside, so the normal welcome shows instead.
   */
  welcomeInstead(): void {
    if (!this.offerOwed) return
    this.offerOwed = false
    this.showOnFirstLaunch(defaultSearch(), "")
  }

  /** Whether the wizard is up, in the web page or the native sheet. */
  get isOpen(): boolean {
    return this.dialogRef !== null || this.nativeOpen
  }
  private readonly nativeChrome = inject(NativeChromeService)
  private readonly router = inject(Router)
  private readonly player = inject(PodcastPlayerService)
  private readonly splash = inject(SplashService)

  /**
   * Schedules the wizard on a first visit (never on a share-target launch),
   * and once more in the Android app for those who saw it before its native
   * bars replaced the web header (☰). On /app, whose countdown a wizard
   * would cover, it waits for the visitor to move on into the site.
   */
  showOnFirstLaunch(
    search: string = defaultSearch(),
    path: string = defaultPath(),
  ): boolean {
    if (this.seen()) return false
    if (this.isShareTargetLaunch(search)) return false
    if (isLanding(path) || this.player.throughEpisode()) {
      // /app is where new visitors arrive, so postponed, never dropped. The
      // store links cancel their navigation and so never end one. Nor over
      // a +365 day playing (a shared plan link): after it.
      this.router.events
        .pipe(
          first(
            (e) =>
              e instanceof NavigationEnd &&
              !isLanding(e.urlAfterRedirects) &&
              !this.player.throughEpisode(),
          ),
        )
        .subscribe(() => this.showOnFirstLaunch(search, ""))
      return false
    }

    // The apps show their own welcome; the web's shared verse stays in view.
    if (!this.nativeChrome.enabled && isPassage(path)) {
      this.offerOwed = !this.preferencesService.getTourOffered()
      return false
    }

    // «/» is passed on once the books load: a wizard opened before that was
    // closed by the redirect, and counted as seen (a slow first visit).
    if (!this.nativeChrome.enabled && path === "/") {
      race(
        this.router.events.pipe(
          first(
            (e) => e instanceof NavigationEnd && !isHome(e.urlAfterRedirects),
          ),
        ),
        timer(HOME_REDIRECT_WAIT_MS),
      )
        .pipe(take(1))
        .subscribe(() => this.scheduleFirstLaunch(search, path))
      return true
    }

    this.scheduleFirstLaunch(search, path)
    return true
  }

  private scheduleFirstLaunch(search = defaultSearch(), path = ""): void {
    setTimeout(() => {
      this.splash.whenGone(() => {
        // Re-check: the menu can open and close the wizard during the delay.
        if (this.seen()) return
        // A day started meanwhile: after it.
        if (this.player.throughEpisode()) {
          this.showOnFirstLaunch(search, path)
          return
        }
        this.open("first_launch")
      })
    }, FIRST_LAUNCH_DELAY_MS)
  }

  /**
   * The wizard's dialog; null in the native apps, which show their own.
   * restoreFocus: where the focus goes on closing (MatDialogConfig's).
   */
  open(
    source: OnboardingSource = "menu",
    restoreFocus: MatDialogConfig["restoreFocus"] = true,
  ): MatDialogRef<OnboardingComponent, OnboardingResult> | null {
    // The tour is up (from the menu, say): no toast offering it is owed.
    this.offerOwed = false
    if (this.nativeChrome.enabled) {
      this.openNative(source)
      return null
    }
    if (this.dialogRef) return this.dialogRef

    const ref = this.dialog.open<
      OnboardingComponent,
      undefined,
      OnboardingResult
    >(OnboardingComponent, {
      panelClass: "onboarding-dialog",
      // onboarding-backdrop: cut open over the button a step names (placeRing).
      backdropClass: ["cdk-overlay-dark-backdrop", "onboarding-backdrop"],
      width: "min(92vw, 520px)",
      maxWidth: "92vw",
      maxHeight: "90vh",
      autoFocus: "dialog",
      ariaLabelledBy: "onboarding-title",
      ariaModal: true,
      restoreFocus,
    })
    this.dialogRef = ref

    void this.analyticsService.track("onboarding_open", { source })

    // A navigation while it is up is the app's (the wizard is modal): the late
    // redirect from «/» closes the panels, and with them the welcome.
    let navigated = false
    const navigation = this.router.events
      .pipe(first((e) => e instanceof NavigationStart))
      .subscribe(() => {
        navigated = true
      })
    ref.afterClosed().subscribe((result) => {
      this.dialogRef = null
      navigation.unsubscribe()
      // A first visit's welcome closed that way was not dismissed: it opens
      // again on the page the navigation led to.
      if (source === "first_launch" && !result && navigated) {
        this.scheduleFirstLaunch()
        return
      }
      this.closed(source, result)
    })

    return ref
  }

  private openNative(source: OnboardingSource): void {
    if (this.nativeOpen) return
    this.nativeOpen = true
    void this.analyticsService.track("onboarding_open", { source })
    void this.nativeChrome
      .showOnboarding(
        nativeOnboardingSteps(
          ONBOARDING_STEPS,
          Capacitor.getPlatform() === "android" ? "android" : "ios",
        ),
      )
      .then((result) => {
        this.nativeOpen = false
        // Never shown: not seen either, so a first launch offers it again.
        if (result) this.closed(source, result)
      })
  }

  /** Seen, and in the Android app seen with its native bars. */
  private seen(): boolean {
    if (!this.preferencesService.getOnboardingSeen()) return false
    return (
      !this.introducesNativeBars() ||
      this.preferencesService.getNativeBarsOnboardingSeen()
    )
  }

  /** The Android app, whose native bars moved what the onboarding points to. */
  private introducesNativeBars(): boolean {
    return this.nativeChrome.enabled && Capacitor.getPlatform() === "android"
  }

  private closed(source: OnboardingSource, result?: OnboardingResult): void {
    // Any dismissal counts as seen.
    this.preferencesService.setOnboardingSeen(true)
    if (this.introducesNativeBars()) {
      this.preferencesService.setNativeBarsOnboardingSeen(true)
    }
    void this.analyticsService.track("onboarding_close", {
      source,
      completed: result?.completed ?? false,
      lastStep: result?.lastStep,
    })
  }

  private isShareTargetLaunch(search: string): boolean {
    // The same three fields as AppComponent.handleShareTarget.
    const params = new URLSearchParams(search)
    return params.has("url") || params.has("text") || params.has("title")
  }
}

function defaultPath(): string {
  return typeof window === "undefined" ? "" : window.location.pathname
}

function defaultSearch(): string {
  return typeof window === "undefined" ? "" : window.location.search
}
