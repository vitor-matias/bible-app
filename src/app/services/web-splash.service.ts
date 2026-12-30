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

export const SPLASH_FADE_MS = 200

/** Set once the splash has been shown, so a reload doesn't bring it back. */
export const SPLASH_SESSION_KEY = "webSplashShown"

const delay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * The installed website's splash: the picture that index.html paints, the same
 * as the native apps' (SplashView.swift, SplashView.kt), until the page is
 * ready.
 */
@Injectable({ providedIn: "root" })
export class WebSplashService {
  private readonly appRef = inject(ApplicationRef)
  private readonly document = inject(DOCUMENT)
  private readonly router = inject(Router)
  private readonly platformId = inject(PLATFORM_ID)
  private readonly state = inject(SplashService)

  init(): void {
    if (!isPlatformBrowser(this.platformId)) return
    const splash = this.document.getElementById("web-splash")
    if (!splash) return
    // iOS says it here too, should the media query in index.html not match.
    const { standalone } = navigator as { standalone?: boolean }
    if (standalone) splash.style.display = "block"
    const style = getComputedStyle(splash)
    // A tab, an app, one the CSS has given up on, or a reload.
    if (
      Capacitor.isNativePlatform() ||
      style.display === "none" ||
      style.visibility === "hidden" ||
      this.shown()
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
    void this.run(splash, SPLASH_MAX_MS - waited)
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

  private shown(): boolean {
    try {
      if (sessionStorage.getItem(SPLASH_SESSION_KEY)) return true
      sessionStorage.setItem(SPLASH_SESSION_KEY, "1")
    } catch {}
    return false
  }

  private async run(splash: HTMLElement, longest: number): Promise<void> {
    await this.pageReady(longest)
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
}
