import { isPlatformBrowser } from "@angular/common"
import {
  ApplicationRef,
  DOCUMENT,
  Injectable,
  inject,
  PLATFORM_ID,
} from "@angular/core"
import { NavigationEnd, Router } from "@angular/router"
import { Capacitor } from "@capacitor/core"
import { filter, take } from "rxjs"
import { SPLASH_CONTENT_MAX_MS, SPLASH_MAX_MS } from "./native-shell.service"
import { SplashService } from "./splash.service"

/** The opening picture is seen at least this long, then the scene at least this. */
export const SPLASH_STILL_MS = 750
export const SPLASH_SCENE_MS = 2500
export const SPLASH_FADE_MS = 200

/** Set once the splash has played: a reload shows the opening picture alone. */
export const SPLASH_SESSION_KEY = "webSplashShown"
/** The next launch's scene, as fetched: it is on the device whatever the network. */
export const SPLASH_SCENE_KEY = "webSplashScene"

const delay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * The installed website's splash: the opening picture that index.html paints,
 * then a scene of native-splash, as in the native apps (SplashView.swift,
 * SplashView.kt).
 */
@Injectable({ providedIn: "root" })
export class WebSplashService {
  private readonly appRef = inject(ApplicationRef)
  private readonly document = inject(DOCUMENT)
  private readonly router = inject(Router)
  private readonly platformId = inject(PLATFORM_ID)
  private readonly state = inject(SplashService)
  private leaving = false
  /** Resolves once what is on screen has been seen for long enough. */
  private seen = Promise.resolve()

  init(): void {
    if (!isPlatformBrowser(this.platformId)) return
    const splash = this.document.getElementById("web-splash")
    if (!splash) return
    // iOS says it here too, should the media query in index.html not match.
    const { standalone } = navigator as { standalone?: boolean }
    if (standalone) splash.style.display = "block"
    const style = getComputedStyle(splash)
    // A tab, an app, or one the CSS has given up on.
    if (
      Capacitor.isNativePlatform() ||
      style.display === "none" ||
      style.visibility === "hidden"
    ) {
      // A tab on an iPhone or iPad, from where it can be installed.
      if (
        standalone === false &&
        navigator.maxTouchPoints > 1 &&
        !Capacitor.isNativePlatform()
      ) {
        void this.addStartupImage(splash)
      } else {
        splash.remove()
      }
      return
    }
    // With a page's text under it, the longest wait counts from when the
    // splash appeared: the stylesheet's animation has the time.
    const covers = this.document.querySelector("app-root[ng-server-context]")
    const [stranded] = covers ? splash.getAnimations() : []
    const waited = Number(stranded?.currentTime ?? 0)
    // From here the timers below see to it.
    splash.style.animation = "none"
    this.state.shown()
    void this.run(splash, SPLASH_MAX_MS - waited, this.played())
  }

  /** Once the page is ready: it is only for a later launch. */
  private async addStartupImage(splash: HTMLElement): Promise<void> {
    await this.appRef.whenStable()
    try {
      const image = await import("../utils/web-startup-image")
      image.addStartupImage(splash)
    } catch (error) {
      console.warn("Startup image not drawn", error)
    }
    splash.remove()
  }

  private played(): boolean {
    try {
      if (sessionStorage.getItem(SPLASH_SESSION_KEY)) return true
      sessionStorage.setItem(SPLASH_SESSION_KEY, "1")
    } catch {}
    return false
  }

  /**
   * index.html paints the splash on a reload too, so then it stays as the plain
   * picture until the page is ready, with no scene and no time of its own.
   */
  private async run(
    splash: HTMLElement,
    longest: number,
    reloaded: boolean,
  ): Promise<void> {
    const painted =
      performance.getEntriesByType("paint")[0]?.startTime ?? performance.now()
    const stillUntil = painted + SPLASH_STILL_MS
    if (!reloaded) this.seen = delay(stillUntil - performance.now())
    const ready = this.pageReady(longest)
    const scene = reloaded ? this.seen : this.play(splash, stillUntil)
    await ready
    // A scene still on its way when the page is ready is not waited for.
    await Promise.race([scene, this.seen])
    await this.seen
    this.leaving = true
    // iOS's strip behind the clock turns to the header's colour with the page:
    // under a dialog that opens now, iOS would not read the header.
    const strip = splash.querySelector("i")
    const header = this.document.querySelector<HTMLMetaElement>(
      "meta[name=theme-color]",
    )
    if (strip && header) strip.style.backgroundColor = header.content
    splash.classList.add("leaving")
    splash.style.transition = `opacity ${SPLASH_FADE_MS}ms`
    splash.style.opacity = "0"
    await delay(SPLASH_FADE_MS)
    splash.remove()
    this.state.gone()
    void import("../utils/web-splash-scene")
      .then((scenes) => scenes.prepareNextScene(SPLASH_SCENE_KEY))
      .catch(() => {})
  }

  /** The same wait and caps as the native apps' splash (NativeShellService). */
  private pageReady(longest: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, longest)
      this.router.events
        .pipe(
          filter((event) => event instanceof NavigationEnd),
          take(1),
        )
        .subscribe(() => {
          // Wait a frame so the page has painted before the splash fades out.
          const done = () => requestAnimationFrame(() => resolve())
          void this.appRef.whenStable().then(done)
          setTimeout(done, SPLASH_CONTENT_MAX_MS)
        })
    })
  }

  /** Nothing to play on the first start: no scene has been fetched yet. */
  private async play(splash: HTMLElement, stillUntil: number): Promise<void> {
    try {
      const scene = localStorage.getItem(SPLASH_SCENE_KEY)
      if (!scene) return
      const { playScene } = await import("../utils/web-splash-scene")
      if (this.leaving) return
      const wait = Math.max(0, stillUntil - performance.now())
      playScene(splash, JSON.parse(scene), {
        delay: wait,
        moves: !matchMedia("(prefers-reduced-motion: reduce)").matches,
        dark: this.document.documentElement.classList.contains("dark-theme"),
      })
      this.seen = delay(wait + SPLASH_SCENE_MS)
    } catch (error) {
      // The splash leaves with the page, as without a scene.
      console.warn("Splash scene not played", error)
    }
  }
}
