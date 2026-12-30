import {
  ChangeDetectionStrategy,
  Component,
  inject,
  NgZone,
  type OnDestroy,
  type OnInit,
} from "@angular/core"
import { Router, RouterOutlet } from "@angular/router"
import type { BackButtonListenerEvent } from "@capacitor/app"
import type { PluginListenerHandle } from "@capacitor/core"
import { Capacitor } from "@capacitor/core"
import { injectSpeedInsights } from "@vercel/speed-insights"
import { take } from "rxjs"
import { appConfig, isVercelHost } from "./config"
import { AnalyticsService } from "./services/analytics.service"
import { AppPromoService } from "./services/app-promo.service"
import { BackButtonService } from "./services/back-button.service"
import { BookService } from "./services/book.service"
import { historyDepth } from "./services/depth-location-strategy"
import { Mais365ReminderService } from "./services/mais365-reminder.service"
import { NativeShellService } from "./services/native-shell.service"
import { NotesSyncService } from "./services/notes-sync.service"
import { OfflineDataService } from "./services/offline-data.service"
import { OnboardingService } from "./services/onboarding.service"
import { PwaInstallService } from "./services/pwa-install.service"
import { ReadingStyleService } from "./services/reading-style.service"
import { SplashService } from "./services/splash.service"
import { TextAlignService } from "./services/text-align.service"
import { ThemeService } from "./services/theme.service"
import { OPENED_LINK, ToastService } from "./services/toast.service"
import { UpdatePromptService } from "./services/update-prompt.service"
import { WebSplashService } from "./services/web-splash.service"
import { APP_PLUGIN, PAGE_HOSTNAME } from "./tokens"
import { dropStrayDoubleTaps } from "./utils/double-tap"
import { isBrowser, isStandaloneApp } from "./utils/platform"

/** How long after a back on the first screen a second one leaves the app. */
export const EXIT_BACK_WINDOW_MS = 2000

@Component({
  selector: "app-root",
  templateUrl: "app.component.html",
  styleUrl: "./app.component.css",
  standalone: true,
  imports: [RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent implements OnInit, OnDestroy {
  private offlineDataService = inject(OfflineDataService)
  private bookService = inject(BookService)
  private router = inject(Router)
  private ngZone = inject(NgZone)
  private analyticsService = inject(AnalyticsService)
  private onboardingService = inject(OnboardingService)
  private appPlugin = inject(APP_PLUGIN)
  private nativeShell = inject(NativeShellService)
  private notesSync = inject(NotesSyncService)
  private backButton = inject(BackButtonService)
  private toast = inject(ToastService)
  private appPromo = inject(AppPromoService)
  private updatePrompt = inject(UpdatePromptService)
  private splash = inject(SplashService)
  private webSplash = inject(WebSplashService)

  private readonly listenerHandles: PluginListenerHandle[] = []
  /** Until when a back on the first screen leaves the app. */
  private exitBackDeadline = 0
  /** The link the app was launched with, until it has been opened. */
  private launchUrl?: string
  private stopDroppingTaps?: () => void

  constructor() {
    // Injected early so they capture what fires once: the theme's media-query
    // listener and the PWA's `beforeinstallprompt`.
    inject(ThemeService)
    // Injected early so the reader's ragged-right choice, typeface and
    // spacing apply on load.
    inject(TextAlignService)
    inject(ReadingStyleService)
    inject(PwaInstallService)
    // Early, for the apps' notification taps and resumes, and so a day read
    // anywhere reaches the reminder. Not in the prerender: no one to remind.
    if (isBrowser()) inject(Mais365ReminderService)
    // Speed Insights is served by Vercel deployments only. The website itself
    // is nginx, where its script 404s on every page, and the native apps load
    // from a local origin where it doesn't exist either.
    if (isVercelHost(inject(PAGE_HOSTNAME))) injectSpeedInsights()
  }

  ngOnInit(): void {
    if (typeof window === "undefined") return
    this.stopDroppingTaps = dropStrayDoubleTaps(document)

    void this.trackAppOpenEvent()
    this.handleShareTarget()
    this.setupNativeListeners()
    if (!Capacitor.isNativePlatform()) this.backButton.closeOnBrowserBack()
    this.nativeShell.init()
    // Before what opens by itself asks whether the splash is up.
    this.webSplash.init()
    if (isStandaloneApp()) {
      // After the book list: on a slow connection, the Bible's download
      // queued ahead of it and the list timed out (books unavailable).
      // And after the splash, which waits for the requests under way.
      this.bookService.books$
        .pipe(take(1))
        .subscribe(() =>
          this.splash.whenGone(
            () => void this.offlineDataService.preloadAllBooksAndChapters(),
          ),
        )
    }
    this.notesSync.init()
    this.onboardingService.showOnFirstLaunch()
    this.appPromo.scheduleOnce()
    this.updatePrompt.init()
  }

  private trackAppOpenEvent(): void {
    void this.analyticsService.track("app_open")
  }

  private setupNativeListeners(): void {
    if (!Capacitor.isNativePlatform()) return

    // Asked first, so known before the launch link arrives (the bridge answers
    // in order). Unknown, a link opens as from a running app.
    void this.appPlugin.getLaunchUrl().then(
      (launch) => {
        this.launchUrl = launch?.url
      },
      () => {},
    )
    this.appPlugin
      .addListener("appUrlOpen", (event) => {
        // The link that started the app opens in place of the start page, so
        // Back from it leaves the app rather than showing the last passage.
        const replaceUrl = event.url === this.launchUrl
        this.launchUrl = undefined
        this.ngZone.run(() => {
          const path = this.internalPath(event.url)
          if (!path) {
            console.warn("Ignoring app URL outside this site:", event.url)
            return
          }
          // MainActivity delivers shares from other apps as a share-target
          // URL on the root, like the PWA's.
          const url = new URL(event.url)
          if (
            url.pathname === "/" &&
            this.routeSharedContent(url.searchParams, replaceUrl)
          ) {
            return
          }
          this.router.navigateByUrl(path, { replaceUrl, info: OPENED_LINK })
        })
      })
      .then((handle) => {
        this.listenerHandles.push(handle)
      })
    // Capacitor hands a held launch link to the listener as it registers, so
    // before it answers this. No link came: an activity recreated from saved
    // state still reports its launch URL, but MainActivity drops the replay.
    // A later tap on that link is then a page of its own.
    void this.appPlugin
      .getLaunchUrl()
      .catch(() => undefined)
      .then(() => {
        this.launchUrl = undefined
      })

    this.appPlugin
      .addListener("backButton", (event) => {
        this.ngZone.run(() => this.handleBackButton(event))
      })
      .then((handle) => {
        this.listenerHandles.push(handle)
      })
  }

  /**
   * Android's hardware back button (and back gesture). Registering a listener
   * disables Capacitor's default, which exits the app from any screen: close
   * the topmost overlay or panel first, then go back in history. On the first
   * screen, a second back within EXIT_BACK_WINDOW_MS sends the app to the
   * background like other Android apps (exiting would make the next launch a
   * cold start); a lone one only says so, so a stray gesture can't leave.
   */
  private handleBackButton({ canGoBack }: BackButtonListenerEvent): void {
    // Any other back in between (a panel, a page) takes two again.
    const exitArmed = Date.now() < this.exitBackDeadline
    this.exitBackDeadline = 0
    if (this.backButton.closeTopmost()) return
    // The WebView's canGoBack misses pages opened from the native bars before
    // any tap on the page (DepthLocationStrategy); the app's own count doesn't.
    if (canGoBack || historyDepth(window.history.state) > 0) {
      window.history.back()
      return
    }
    // The splash holds the warning back until its time to be obeyed is over.
    if (exitArmed || this.splash.showing) {
      void this.appPlugin.minimizeApp()
      return
    }
    this.exitBackDeadline = Date.now() + EXIT_BACK_WINDOW_MS
    this.toast.show("Volte atrás outra vez para sair.", {
      action: "",
      duration: EXIT_BACK_WINDOW_MS,
    })
  }

  /**
   * Handles incoming share-target launches (Web Share Target API, GET action).
   * When another app shares a URL or text into this PWA, the OS opens it at
   * `/?url=<shared-url>&text=<shared-text>&title=<shared-title>`. The Android
   * app receives the same URL through `appUrlOpen` (MainActivity rewrites
   * share intents into it).
   */
  private handleShareTarget(): void {
    this.routeSharedContent(new URLSearchParams(window.location.search))
  }

  /**
   * Routes shared content, if `params` carries any:
   * - an internal link (the URL, or one inside the text) opens that page;
   * - otherwise the search screen opens with the text, URL or title.
   * Returns whether there was anything to route. `replaceUrl` for the share
   * that started the app, so Back from it leaves rather than shows the start.
   */
  private routeSharedContent(
    params: URLSearchParams,
    replaceUrl = false,
  ): boolean {
    const sharedUrl = params.get("url")
    const sharedText = params.get("text")
    const sharedTitle = params.get("title")

    if (!sharedUrl && !sharedText && !sharedTitle) return false

    // Android share sheets usually put the link inside the text.
    const candidates = [
      sharedUrl,
      // Drop punctuation that ends the sentence around the link.
      ...(sharedText?.match(/https?:\/\/\S+/g) ?? []).map((link) =>
        link.replace(/[).,;:!?]+$/, ""),
      ),
    ]
    for (const candidate of candidates) {
      const internalPath = candidate ? this.internalPath(candidate) : null
      if (internalPath) {
        this.router.navigateByUrl(internalPath, {
          replaceUrl,
          info: OPENED_LINK,
        })
        return true
      }
    }

    // Fall back: open search with the first non-empty of text, URL or title.
    // Not ??: a share sheet may send an empty "?text=".
    const query =
      [sharedText, sharedUrl, sharedTitle].find(
        (value) => !!value && value.trim().length > 0,
      ) ?? ""
    if (query) {
      this.router.navigate(["/search"], {
        queryParams: { q: query },
        replaceUrl,
      })
    }
    return true
  }

  /** The in-app path of a link to this site, or null for anything else. */
  private internalPath(link: string): string | null {
    try {
      const url = new URL(link)
      if (
        url.hostname === appConfig.domain ||
        url.hostname === appConfig.fallbackDomain
      ) {
        return url.pathname + url.search + url.hash
      }
    } catch {
      // Not a valid URL.
    }
    return null
  }

  async ngOnDestroy(): Promise<void> {
    this.stopDroppingTaps?.()
    await Promise.all(this.listenerHandles.map((handle) => handle.remove()))
  }
}
