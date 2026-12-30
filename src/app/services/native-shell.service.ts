import { DOCUMENT } from "@angular/common"
import {
  ApplicationRef,
  afterNextRender,
  Injectable,
  Injector,
  inject,
} from "@angular/core"
import { NavigationEnd, Router } from "@angular/router"
import { Capacitor, SystemBarsStyle, SystemBarType } from "@capacitor/core"
import { filter, take } from "rxjs"
import { NATIVE_CHROME_PLUGIN, SYSTEM_BARS_PLUGIN } from "../tokens"
import { LiveUpdateService } from "./live-update.service"
import { NativeChromeService } from "./native-chrome.service"
import { SplashService } from "./splash.service"

/** Longest the splash may stay up if the first navigation never completes. */
export const SPLASH_MAX_MS = 4000

/** Longest it then waits for the page's text, on a slow or absent network. */
export const SPLASH_CONTENT_MAX_MS = 1500

/**
 * Native-shell setup that has no web equivalent: platform classes for
 * platform-specific styling, system bar icon styles, hiding the splash
 * screen (SplashView.swift, SplashView.kt) once the first page has its text,
 * and live updates of the web bundle. Keep native-only behaviour here so the
 * rest of the app stays platform-agnostic.
 */
@Injectable({
  providedIn: "root",
})
export class NativeShellService {
  private readonly appRef = inject(ApplicationRef)
  private readonly document = inject(DOCUMENT)
  private readonly injector = inject(Injector)
  private readonly router = inject(Router)
  private readonly shell = inject(NATIVE_CHROME_PLUGIN)
  private readonly systemBars = inject(SYSTEM_BARS_PLUGIN)
  private readonly liveUpdate = inject(LiveUpdateService)
  private readonly nativeChrome = inject(NativeChromeService)
  private readonly splash = inject(SplashService)
  private splashHidden = false

  init(): void {
    if (!Capacitor.isNativePlatform()) return

    this.splash.shown()
    this.document.body.classList.add(
      "native-app",
      `platform-${Capacitor.getPlatform()}`,
    )
    this.nativeChrome.init()
    this.noteTextZoom()
    this.document.defaultView?.addEventListener("systemtextzoom", (event) => {
      const { zoom } = event as Event & { zoom?: number }
      if (zoom) this.setTextZoom(zoom)
    })

    // The web toolbars are always brown, so the status bar icons are always
    // light. SystemBars would otherwise follow the device theme. While the
    // native bars show, the shell sets them from the theme
    // (ChromeViewController.swift, ChromeOverlay.kt).
    this.setBarStyle(SystemBarType.StatusBar, SystemBarsStyle.Dark)

    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        take(1),
      )
      .subscribe(() => {
        // Wait a frame so the page has painted before the splash fades out.
        const hide = () => requestAnimationFrame(() => this.hideSplash())
        // Navigation ends on an empty page; the app is stable once the
        // chapter's request and drawing are done. The bars' room pushes the
        // text down, so they come first too.
        Promise.all([
          this.appRef.whenStable(),
          this.nativeChrome.barsPlaced,
        ]).then(hide)
        setTimeout(hide, SPLASH_CONTENT_MAX_MS)
        // The routed page rendered, so this bundle works. Not on the splash
        // timeout below: a live-update bundle that never renders must roll back.
        afterNextRender(() => void this.liveUpdate.readyAndCheck(), {
          injector: this.injector,
        })
      })
    // Never strand the user behind the splash.
    setTimeout(() => this.hideSplash(true), SPLASH_MAX_MS)
  }

  /**
   * Android's WebView zooms every font size by the system's font size
   * (textZoom), but not lengths in em: a box 1em tall in a 100px font stays
   * 100px when the font draws at 200. Their ratio, as --text-zoom on the
   * root, lets a rule hold some text's growth back (the paged copyright,
   * styles.css). A change of the system's font size is sent by MainActivity.
   */
  private noteTextZoom(): void {
    const view = this.document.defaultView
    if (!view) return
    const probe = this.document.createElement("div")
    probe.style.cssText =
      "position: absolute; visibility: hidden; font-size: 100px; height: 1em"
    this.document.body.appendChild(probe)
    const zoom =
      parseFloat(view.getComputedStyle(probe).fontSize) /
      probe.getBoundingClientRect().height
    probe.remove()
    if (Number.isFinite(zoom) && zoom > 0) this.setTextZoom(zoom)
  }

  private setTextZoom(zoom: number): void {
    this.document.documentElement.style.setProperty(
      "--text-zoom",
      `${Math.round(zoom * 100) / 100}`,
    )
  }

  /**
   * The navigation bar draws over the page (the app is edge-to-edge), so its
   * icons follow the in-app theme, which can differ from the device theme.
   * Where the page stops short of the bars instead, the bar shows the brown
   * window background (MainActivity.java), which takes light icons.
   */
  setNavigationBarTheme(isDark: boolean): void {
    if (!Capacitor.isNativePlatform()) return
    const dark = isDark || !this.drawsUnderSystemBars()
    this.setBarStyle(
      SystemBarType.NavigationBar,
      dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
    )
  }

  /**
   * Capacitor's SystemBars only lets the page under the bars on WebView 140
   * and later, the first to report them as safe areas. Older ones (Android 8
   * and 9 stop at 138) get the page laid out between the bars, and a top
   * safe area of 0.
   */
  private drawsUnderSystemBars(): boolean {
    if (Capacitor.getPlatform() !== "android") return true
    const probe = this.document.createElement("div")
    // --app-inset-top lets specs simulate the status bar.
    probe.style.cssText =
      "position: fixed; height: var(--app-inset-top, env(safe-area-inset-top, 0px))"
    this.document.body.append(probe)
    const height = probe.offsetHeight
    probe.remove()
    return height > 0
  }

  private setBarStyle(bar: SystemBarType, style: SystemBarsStyle): void {
    this.systemBars.setStyle({ bar, style }).catch(() => {})
  }

  /** The shell answers once the splash is gone. */
  private hideSplash(last = false): void {
    if (this.splashHidden) return
    // Only a successful hide counts, so the timeout fallback can retry a
    // rejected first attempt instead of leaving the splash up.
    this.shell.hideSplash().then(
      () => {
        this.splashHidden = true
        this.splash.gone()
      },
      () => {
        // Nothing is left to say it is gone: what waits must not wait forever.
        if (last) this.splash.gone()
      },
    )
  }
}
