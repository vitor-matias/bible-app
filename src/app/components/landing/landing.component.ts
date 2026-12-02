import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from "@angular/core"
import { Router } from "@angular/router"
import { Capacitor } from "@capacitor/core"
import { AnalyticsService } from "../../services/analytics.service"
import { PwaInstallService } from "../../services/pwa-install.service"
import { SeoService } from "../../services/seo.service"

/** How long a phone's visitor sees the page before its store opens. */
export const AUTO_OPEN_MS = 5000

/**
 * How long a hop to a store waits for its analytics event to leave before it
 * goes anyway: the tracker sends with keepalive, but only once it was called.
 */
export const EVENT_WAIT_MS = 1000

/** Set once the visitor chose for themselves; lasts as long as the tab. */
export const CHOSE_KEY = "landing-chose"

// Storage throws where the browser blocks it; the countdown then just runs.
function chose(): boolean {
  try {
    return sessionStorage.getItem(CHOSE_KEY) !== null
  } catch {
    return false
  }
}

/**
 * Googlebot Smartphone says Android; a crawler must index this page, not
 * leave it. Crawlers name themselves "…bot/1.0" or give a "+http…" address;
 * a bare "bot" would also catch phones such as "CUBOT NOTE 20".
 */
const isCrawler = () =>
  /bot\/|crawler|spider|\+https?:/i.test(navigator.userAgent)

function rememberChoice(): void {
  try {
    sessionStorage.setItem(CHOSE_KEY, "1")
  } catch {}
}

/**
 * One link to share everywhere: the website and both store listings. A phone
 * or tablet is sent on to its own store after a moment, unless told to stay.
 */
@Component({
  selector: "landing",
  imports: [],
  templateUrl: "./landing.component.html",
  styleUrl: "./landing.component.css",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LandingComponent {
  private router = inject(Router)
  private analytics = inject(AnalyticsService)
  private platform = inject(PwaInstallService).detectPlatform()
  private timer?: ReturnType<typeof setTimeout>
  /** Counts the visitor's choices and the page's end: only the last hop finishes. */
  private hops = 0
  /** The automatic hop has fired and reported its store: it is final until it has gone. */
  private committed = false

  protected readonly autoOpenMs = AUTO_OPEN_MS
  /** The store this device is about to be sent to, if any. */
  protected readonly auto = signal<"ios" | "android" | null>(null)

  constructor() {
    inject(SeoService).updateForLanding()
    inject(DestroyRef).onDestroy(() => {
      this.hops++
      clearTimeout(this.timer)
    })

    // Browser only, as the prerender cannot know the device.
    afterNextRender(() => {
      // The apps open the site's links: whoever scans the code with the app
      // installed already has what this page offers.
      if (Capacitor.isNativePlatform()) {
        void this.router.navigateByUrl("/", { replaceUrl: true })
        return
      }
      const platform = this.platform
      // Back to this page must not send away someone who already chose.
      if (platform === "desktop" || chose() || isCrawler()) return
      this.auto.set(platform)
      // The /ios and /android routes do the leaving, as for their short links.
      this.timer = setTimeout(() => {
        // No button was pressed, so the page reports the store it opens itself.
        // Reported, so it is the visitor's store now: nothing may undo or double it.
        this.committed = true
        this.auto.set(null)
        const hop = this.hops
        const sent = this.opened(platform === "ios" ? "app_store" : "play", {
          auto: true,
        })
        // The timer has fired, so only a later choice can still call it off.
        void sent.then(() => {
          if (hop !== this.hops) return
          // The store routes cancel their navigation, so the page can outlive
          // the hop (back from the store app): give the buttons back once done.
          void this.router
            .navigateByUrl(`/${platform}`)
            .finally(() => (this.committed = false))
        })
      }, AUTO_OPEN_MS)
    })
  }

  /** Which of the three buttons the visitor chose, for the analytics. */
  protected opened(
    target: "web" | "app_store" | "play",
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    const sent = this.analytics.track(
      target === "web" ? "landing_web_open" : "app_store_open",
      target === "web" ? {} : { store: target, source: "landing", ...extra },
    )
    const late = new Promise<void>((resolve) =>
      setTimeout(resolve, EVENT_WAIT_MS),
    )
    return Promise.race([sent, late])
  }

  /**
   * One of the three buttons. A plain tap on a store leaves the page, so it
   * waits for the event to go out first; a new-tab click keeps the page and
   * the browser. The website stays in the app and goes at once.
   */
  protected choose(
    event: MouseEvent,
    target: "web" | "app_store" | "play",
  ): void {
    // The automatic hop has reported its store: no choice may undo or double it.
    if (this.committed) {
      event.preventDefault()
      return
    }
    this.stay()
    const hop = this.hops
    const sent = this.opened(target)
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return
    }
    event.preventDefault()
    const path = { web: "/", app_store: "/ios", play: "/android" }[target]
    const ready = target === "web" ? Promise.resolve() : sent
    // Another choice, or the page going, while the event is out calls it off.
    void ready.then(() => {
      if (hop === this.hops) void this.router.navigateByUrl(path)
    })
  }

  /** Also on a link's tap: the visitor chose, the countdown must not. */
  protected stay(): void {
    if (this.committed) return
    this.hops++
    rememberChoice()
    clearTimeout(this.timer)
    this.auto.set(null)
  }
}
