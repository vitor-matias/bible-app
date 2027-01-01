import { Injectable, inject } from "@angular/core"
import { Capacitor } from "@capacitor/core"
import { BuildVersionService } from "./build-version.service"

/**
 * How long a problem report may take to reach the server before it is given
 * up on, and the form says to try again.
 */
export const DELIVERY_TIMEOUT_MS = 15_000

/**
 * How long a problem report waits for the build's details (build-info.json,
 * the app's release) before it goes without them.
 */
export const BUILD_DATA_WAIT_MS = 3_000

/** How long the tracker waits for the first page before it goes in anyway. */
export const TRACKER_FALLBACK_MS = 5_000

/** Settles once the script from loadTracker has loaded or failed. */
let trackerSettled: Promise<unknown> = Promise.resolve()

/**
 * Sets Umami's hook, then inserts its script once `pageReady` settles. Not a
 * tag in index.html: the bundle would wait behind a deferred one, for minutes
 * if the server never replies, and an async one can send its first page view
 * before the hook. The first page view and app_open, held until then, carry
 * document.title, which the first page sets only once it has loaded. A page
 * that never settles still gets the script after TRACKER_FALLBACK_MS.
 */
export function loadTracker(pageReady: Promise<unknown>): void {
  window.umamiBeforeSend = prepareUmamiPayload
  const tracker = document.createElement("script")
  tracker.src = "https://umami.dojo.pt/script.js"
  tracker.dataset["websiteId"] = "5f2a57be-86a2-4608-8fc5-667a9c24689c"
  tracker.dataset["beforeSend"] = "umamiBeforeSend"
  trackerSettled = new Promise((settled) => {
    tracker.onload = tracker.onerror = settled
  })
  let inserted = false
  const insert = () => {
    if (inserted) return
    inserted = true
    clearTimeout(fallback)
    document.head.append(tracker)
  }
  const fallback = setTimeout(insert, TRACKER_FALLBACK_MS)
  pageReady.then(insert, insert)
}

@Injectable({
  providedIn: "root",
})
export class AnalyticsService {
  private buildVersionService = inject(BuildVersionService)

  async track(
    eventName: string,
    eventData: Record<string, unknown> = {},
  ): Promise<void> {
    // Startup events, app_open among them, come before the tracker does.
    await trackerSettled
    if (!this.areAnalyticsAvailable()) {
      return
    }

    try {
      let buildData: BuildData = {}

      try {
        buildData = await this.buildData()
      } catch (error) {
        console.error("Failed to fetch build info for analytics", error)
      }

      if (window.umami) {
        window.umami.track(eventName, {
          ...eventData,
          ...buildData,
          platform: Capacitor.getPlatform(),
        })
      }
    } catch (error) {
      console.error("Analytics tracking encountered an error", error)
    }
  }

  /**
   * Sends `eventName` and resolves only once the analytics server accepted
   * it; rejects otherwise. The tracker's own `umami.track` cannot say: it
   * swallows network errors and resolves either way. A problem report, which
   * tells the reader it was sent, goes through here.
   */
  async trackDelivered(
    eventName: string,
    eventData: Record<string, unknown> = {},
  ): Promise<void> {
    const script = document.querySelector<HTMLScriptElement>(
      "script[data-website-id]",
    )
    const website = script?.getAttribute("data-website-id")
    if (!script?.src || !website) throw new Error("Analytics is unavailable")
    // Where the tracker sends: beside its script, as it does itself.
    const host =
      script.getAttribute("data-host-url") ||
      script.src.split("/").slice(0, -1).join("/")
    const endpoint = `${host.replace(/\/$/, "")}/api/send`

    // The build's details are a nicety: a stalled build-info.json mustn't
    // hold the report up before its own deadline has even started.
    const buildData = await this.buildDataWithin(BUILD_DATA_WAIT_MS)
    let payload: UmamiPayload | null = {
      website,
      screen: `${window.screen.width}x${window.screen.height}`,
      language: navigator.language,
      title: document.title,
      hostname: location.hostname,
      url: reportUrl(location.href),
      referrer: "",
      name: eventName,
      data: {
        ...eventData,
        ...buildData,
        platform: Capacitor.getPlatform(),
      },
    }
    // The page's own data-before-send hook (labelUmamiPlatform), as the
    // tracker applies it.
    const hookName = script.getAttribute("data-before-send")
    const hook = hookName
      ? (window as unknown as Record<string, unknown>)[hookName]
      : undefined
    if (typeof hook === "function") {
      payload = await hook("event", payload)
    }
    if (!payload) throw new Error("Analytics dropped the event")

    // A stalled connection would otherwise leave the form sending until the
    // OS gives up. Not AbortSignal.timeout, which iOS 15's WebKit lacks.
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS)
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "event", payload }),
        signal: controller.signal,
      })
      if (!response.ok) {
        throw new Error(`Analytics responded ${response.status}`)
      }
    } finally {
      clearTimeout(timeout)
    }
  }

  /**
   * Which build sent an event, so a report or a count can be traced to the
   * code behind it: the web bundle's timestamp and environment, and, in the
   * native apps, their release.
   */
  private async buildData(): Promise<BuildData> {
    const [info, appVersion] = await Promise.all([
      this.buildVersionService.getBuildInfo(),
      this.buildVersionService.getRelease(),
    ])
    return {
      buildVersion: info.buildVersion,
      buildEnvironment: info.buildEnvironment,
      // The web has no release: its buildVersion is its version.
      ...(appVersion ? { appVersion } : {}),
    }
  }

  /** buildData, or none if it fails or takes longer than `ms`. */
  private async buildDataWithin(ms: number): Promise<BuildData> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<BuildData>((resolve) => {
      timer = setTimeout(() => resolve({}), ms)
    })
    try {
      return await Promise.race([
        this.buildData().catch((): BuildData => ({})),
        late,
      ])
    } finally {
      clearTimeout(timer)
    }
  }

  areAnalyticsAvailable(): boolean {
    return (
      (typeof window !== "undefined" &&
        window.umami &&
        typeof window.umami.track === "function") ||
      false
    )
  }
}

/** What every event says about the build that sent it. */
interface BuildData {
  buildVersion?: string
  buildEnvironment?: string
  /** The native apps' release (1.2.3); absent on the web. */
  appVersion?: string
}

/** The Umami payload fields this app rewrites; the script sends more. */
export interface UmamiPayload {
  hostname?: string
  tag?: string
  [field: string]: unknown
}

/** Of a report's query, what helps find the problem: the verses read. */
const REPORT_PARAMS = ["verseStart", "verseEnd", "verses"]

/** The page a report was sent from, with no query beyond REPORT_PARAMS. */
export function reportUrl(href: string): string {
  const url = new URL(href)
  const kept = new URLSearchParams()
  for (const param of REPORT_PARAMS) {
    const value = url.searchParams.get(param)
    if (value !== null) kept.set(param, value)
  }
  const query = kept.toString()
  // Not url.origin: it is "null" for the iOS shell's capacitor://localhost.
  return `${url.protocol}//${url.host}${url.pathname}${query ? `?${query}` : ""}`
}

/** What the reader searched or shared, in /search?q= and share-target URLs. */
const READER_TEXT_PARAMS = ["q", "text", "title", "url"]

function withoutReaderText(value: unknown): unknown {
  if (typeof value !== "string" || !value.includes("?")) return value
  try {
    const url = new URL(value, "http://relative")
    for (const param of READER_TEXT_PARAMS) url.searchParams.delete(param)
    return url.origin === "http://relative"
      ? `${url.pathname}${url.search}${url.hash}`
      : url.href
  } catch {
    return ""
  }
}

/**
 * The events about what the reader keeps. The tracker adds the page's address
 * to each event, which names the chapter and verse: these go without it.
 */
const PLACELESS_EVENTS = [
  "highlight",
  "verse_copy",
  "note_create",
  "note_delete",
  "notes_backup",
]

// Crawlers report square-ish screens (1600x1600, 1280x1200 in Jan 2027), which
// no common monitor has. Foldables do, so touch screens are left alone.
function looksAutomated(screen: unknown): boolean {
  if (navigator.webdriver) return true
  const [width, height] = String(screen).split("x").map(Number)
  const ratio = width / height
  return navigator.maxTouchPoints === 0 && ratio >= 0.9 && ratio <= 1.15
}

/**
 * Umami's `data-before-send` hook (set by loadTracker). Keeps what the
 * reader searched or shared out of the URLs it reports. The native shells
 * serve the app from https://localhost, so their page views would all be
 * counted under that hostname: label them by platform instead. Custom events
 * also carry `platform` in their data (see AnalyticsService.track). Web visits
 * that look automated are tagged `bot`, and still sent.
 */
export function prepareUmamiPayload(
  _type: string,
  payload: UmamiPayload,
): UmamiPayload {
  const cleaned = PLACELESS_EVENTS.includes(payload["name"] as string)
    ? { ...payload, url: "/", referrer: "", title: "" }
    : {
        ...payload,
        url: withoutReaderText(payload["url"]),
        referrer: withoutReaderText(payload["referrer"]),
      }
  const platform = Capacitor.getPlatform()
  if (platform === "web") {
    return looksAutomated(payload["screen"])
      ? { ...cleaned, tag: "bot" }
      : cleaned
  }
  return { ...cleaned, hostname: `${platform}-app`, tag: platform }
}
