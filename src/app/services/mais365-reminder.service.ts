import { HttpClient, HttpErrorResponse } from "@angular/common/http"
import {
  computed,
  DestroyRef,
  effect,
  Injectable,
  inject,
  signal,
} from "@angular/core"
import { NavigationEnd, Router } from "@angular/router"
import { SwPush } from "@angular/service-worker"
import { Capacitor } from "@capacitor/core"
import { filter, firstValueFrom, timeout } from "rxjs"
import { apiBaseUrl } from "../config"
import { APP_PLUGIN, LOCAL_NOTIFICATIONS_PLUGIN } from "../tokens"
import { localDay, Mais365Service } from "./mais365.service"
import { PwaInstallService } from "./pwa-install.service"

const ENABLED_KEY = "mais365Reminder"
const TIME_KEY = "mais365ReminderTime"
const ONLY_UNREAD_KEY = "mais365ReminderOnlyUnread"
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const ACTIVE_ON_KEY = "mais365ReminderActiveOn"
/**
 * Daily for a week without activity, a goodbye the day after, then silence
 * until there is some. bible-api's reminders.ts does the same for the web.
 */
const LAST_DAY = 8

export const FALLBACK_BODY = "A leitura de hoje espera por si."
export const LAST_BODY =
  "Vamos parar os lembretes. Abra o +365 quando quiser retomar."

/** What a reminder says, and what the server is told. */
export interface ReminderState {
  time: string
  /** The latest local day a plan day was marked read on. */
  readOn: string | null
  /** The next day to read; none once the reader has caught up. */
  next: { day: number; title: string } | null
  /** The latest local day with activity: a plan day read, or +365 opened. */
  activeOn: string
}

export interface ScheduledReminder {
  /** The date as YYYYMMDD: one per day, the same each time it's scheduled. */
  id: number
  at: Date
  title: string
  body: string
}

/**
 * The apps' reminders at `time` until LAST_DAY, but not today's once a day was
 * read today or its time has gone.
 */
export function reminderSchedule(
  now: Date,
  { time, readOn, next, activeOn }: ReminderState,
): ScheduledReminder[] {
  const [hours, minutes] = time.split(":").map(Number)
  const readToday = readOn === localDay(now)
  const reminders: ScheduledReminder[] = []
  const inactive =
    (Date.parse(localDay(now)) - Date.parse(activeOn)) / 86_400_000
  for (let i = 0; inactive + i <= LAST_DAY; i++) {
    // From the date, not +24 h: a change of clocks keeps the hour.
    const at = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + i,
      hours,
      minutes,
    )
    if (i === 0 && (readToday || at <= now)) continue
    const last = inactive + i === LAST_DAY
    reminders.push({
      id: Number(localDay(at).replaceAll("-", "")),
      at,
      // An introduction (Dia 6.5 in the data) is no «Dia»: its name says it.
      title:
        !last && next && Number.isInteger(next.day)
          ? `+365 · Dia ${next.day}`
          : "+365",
      body: last ? LAST_BODY : (next?.title ?? FALLBACK_BODY),
    })
  }
  return reminders
}

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Not kept: until the app closes.
  }
}

/**
 * A daily +365 reminder, only on days not read yet. The apps schedule local
 * notifications up to the goodbye (LAST_DAY); the web subscribes to push, and
 * bible-api sends it unless told the day was read.
 */
/** How long turning it on waits for the service worker to be active. */
export const WORKER_WAIT_MS = 10_000

/** No active service worker to subscribe with, even after the wait. */
class NoWorkerYet extends Error {}

@Injectable({ providedIn: "root" })
export class Mais365ReminderService {
  private readonly plan = inject(Mais365Service)
  private readonly http = inject(HttpClient)
  private readonly router = inject(Router)
  private readonly notifications = inject(LOCAL_NOTIFICATIONS_PLUGIN)
  private readonly app = inject(APP_PLUGIN)
  private readonly swPush = inject(SwPush)
  private readonly pwa = inject(PwaInstallService)
  private readonly native = Capacitor.isNativePlatform()

  /**
   * Why there are no reminders here at all, and how to get them. A service
   * worker isn't enough: iPhone Safari has one in a tab, but push only for an
   * app added to the home screen.
   */
  readonly unsupported: string | null =
    this.native || (this.swPush.isEnabled && typeof PushManager !== "undefined")
      ? null
      : this.pwa.detectPlatform() === "ios"
        ? "No iPhone, as notificações chegam com a app: instale-a, ou adicione esta página ao ecrã principal e abra-a de lá."
        : "Este navegador não recebe notificações. Instale a app para as ter."

  readonly enabled = signal(!this.unsupported && stored(ENABLED_KEY) === "true")
  readonly time = signal(
    TIME.test(stored(TIME_KEY) ?? "") ? (stored(TIME_KEY) as string) : "08:00",
  )
  /** Only on days not read yet (the default), or every day regardless. */
  readonly onlyUnread = signal(stored(ONLY_UNREAD_KEY) !== "false")
  /** Why turning it on failed: said under the switch. */
  readonly problem = signal<string | null>(null)
  /**
   * The day +365 was last opened, or this turned on. Reminders on since before
   * it was kept: from now, so none stop without their goodbye.
   */
  private readonly openedOn = signal(stored(ACTIVE_ON_KEY))
  /** Asking for permission, or the server. */
  readonly busy = signal(false)

  /** Taken up again on the apps' resume: today may be another day. */
  private readonly resumed = signal(0)

  /** Null until the plan has loaded (or failed to): nothing to say yet. */
  private readonly state = computed((): ReminderState | null => {
    const days = this.plan.days()
    if (this.plan.plan.isLoading() || (!days.length && !this.plan.plan.error()))
      return null
    return this.current()
  })

  private current(): ReminderState {
    const today = this.plan.today()
    return {
      time: this.time(),
      // Every day: no day read to skip, for the apps or the server.
      readOn: this.onlyUnread() ? this.plan.lastReadOn() : null,
      // today() is the last day when all are read: none is next then.
      next:
        today && !this.plan.done().includes(today.day)
          ? { day: today.day, title: today.title }
          : null,
      activeOn: this.lastActive(),
    }
  }

  private lastActive(): string {
    const today = localDay(new Date())
    return (
      // Stored too: another tab may have opened +365 since.
      [this.openedOn(), stored(ACTIVE_ON_KEY), this.plan.lastReadOn()]
        // Not a day ahead (a clock set wrong): it would hold off the goodbye.
        .filter((day): day is string => !!day && day <= today)
        .sort()
        .at(-1) ?? today
    )
  }

  private keepActive(): void {
    const today = localDay(new Date())
    this.openedOn.set(today)
    store(ACTIVE_ON_KEY, today)
  }

  /** +365 on screen: just opened, or come back to. */
  private watchPlanPage(): void {
    const check = () => {
      if (
        document.visibilityState === "visible" &&
        this.router.url.split(/[?#]/)[0] === "/mais365"
      )
        this.keepActive()
    }
    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(check)
    document.addEventListener("visibilitychange", check)
    inject(DestroyRef).onDestroy(() =>
      document.removeEventListener("visibilitychange", check),
    )
  }

  /** The native schedule's changes in order: a slow cancel can't undo a newer one. */
  private queue = Promise.resolve()
  /** Turned on just now: the generic reminders are better than none. */
  private firstSchedule = false
  /** What the apps' reminders were last set to: their names kept offline. */
  private lastScheduled?: ReminderState
  private putTimer: ReturnType<typeof setTimeout> | undefined
  private lastPut = ""

  constructor() {
    if (!this.openedOn()) this.keepActive()
    this.watchPlanPage()
    effect(() => {
      if (this.enabled()) this.plan.load()
    })
    if (this.native) {
      effect(() => {
        this.resumed()
        let state = this.enabled() ? this.state() : null
        if (!state) return
        // A plan that failed to load (offline) would swap the named reminders
        // for generic ones: they stay, but for the first turning on (review).
        // A new time, «only if unread» or activity still applies, to what they
        // name (review). After a cold start there is no last: the ones booked
        // say it (reschedule).
        const last = this.lastScheduled
        if (this.plan.plan.error() && !this.firstSchedule) {
          if (
            last?.time === state.time &&
            last.readOn === state.readOn &&
            last.activeOn === state.activeOn
          )
            return
          state = { ...state, next: last?.next ?? null }
        }
        this.firstSchedule = false
        this.lastScheduled = state
        this.reschedule(state, !!this.plan.plan.error())
      })
      void this.app
        .addListener("resume", () => this.resumed.update((n) => n + 1))
        .catch(() => {})
      void this.notifications
        .addListener("localNotificationActionPerformed", () => {
          // Here too: with +365 already on screen nothing is navigated to.
          this.keepActive()
          void this.router.navigate(["/mais365"])
        })
        .catch(() => {})
    } else {
      effect(() => {
        const state = this.enabled() ? this.state() : null
        // A plan that failed to load would PUT no next day over the server's (review).
        if (!state || this.plan.plan.error()) return
        // Debounced: a day marked and unmarked, or the time typed, is one PUT.
        clearTimeout(this.putTimer)
        this.putTimer = setTimeout(() => void this.sync(state), 1000)
      })
    }
  }

  /** Turns it on, asking for permission (and on the web a subscription). */
  async enable(): Promise<void> {
    if (this.unsupported || this.busy()) return
    this.problem.set(null)
    this.busy.set(true)
    this.keepActive()
    try {
      if (this.native) {
        let { display } = await this.notifications.checkPermissions()
        if (display !== "granted") {
          ;({ display } = await this.notifications.requestPermissions())
        }
        if (display !== "granted") {
          this.problem.set(
            "As notificações estão desligadas para esta app. Ligue-as nas Definições do dispositivo.",
          )
          return
        }
      } else {
        // Fetched ahead (prepare()): asked for within the tap, which an
        // iPhone's home-screen app requires for its permission prompt.
        const publicKey = this.publicKey ?? (await this.fetchKey())
        const manager = this.registration?.active
          ? this.registration.pushManager
          : await this.activePushManager()
        if (!manager) throw new NoWorkerYet()
        const subscription = await manager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlBytes(publicKey),
        })
        await this.put(subscription, this.state() ?? this.current())
      }
      this.firstSchedule = true
      this.setEnabled(true)
    } catch (error) {
      this.problem.set(this.failure(error))
    } finally {
      this.busy.set(false)
    }
  }

  async disable(): Promise<void> {
    this.setEnabled(false)
    this.problem.set(null)
    if (this.native) {
      this.reschedule(null)
      return
    }
    clearTimeout(this.putTimer)
    this.lastPut = ""
    // Held until unsubscribed: turned on again meanwhile, the same
    // subscription was put and then dropped, the switch left on.
    this.busy.set(true)
    try {
      const subscription = await (await this.pushManager())?.getSubscription()
      if (!subscription) return
      await firstValueFrom(
        this.http
          .delete(`${apiBaseUrl}/mais365/reminders`, {
            body: { endpoint: subscription.endpoint },
          })
          .pipe(timeout(10_000)),
      ).catch(() => {
        // Offline, stalled or refused: unsubscribed, the server's next push is
        // refused as gone, and it forgets the endpoint then.
      })
      await subscription.unsubscribe()
    } catch {
      // Already unsubscribed.
    } finally {
      this.busy.set(false)
    }
  }

  /**
   * The worker's push manager, straight from its registration: SwPush waits
   * for a worker controlling the page, and after a hard reload none does, so
   * turning on, off and every change hung for ever (review).
   */
  private registration?: ServiceWorkerRegistration
  private async pushManager(): Promise<PushManager | undefined> {
    this.registration ??=
      (await navigator.serviceWorker
        ?.getRegistration()
        .catch(() => undefined)) ?? undefined
    return this.registration?.pushManager
  }

  /**
   * Subscribing needs an active worker: on a first visit it registers only
   * once the app is stable, and while it installs subscribe() rejects (review).
   */
  private async activePushManager(): Promise<PushManager | undefined> {
    await this.pushManager()
    if (this.registration?.active) return this.registration.pushManager
    const ready = navigator.serviceWorker?.ready
    if (!ready) return undefined
    let timer: number | undefined
    const registration = await Promise.race([
      ready,
      new Promise<undefined>((resolve) => {
        timer = window.setTimeout(resolve, WORKER_WAIT_MS)
      }),
    ]).catch(() => undefined)
    clearTimeout(timer)
    if (registration) this.registration = registration
    return registration?.pushManager
  }

  /** The server's push key, once fetched. */
  private publicKey?: string
  private fetchingKey?: Promise<string>

  /**
   * The web: the server's key fetched before the switch is tapped (the
   * dialog opening), so turning it on subscribes without a wait first.
   */
  prepare(): void {
    if (this.native || this.unsupported) return
    void this.pushManager()
    if (this.publicKey) return
    void this.fetchKey().catch(() => {
      // Fetched again on the tap.
    })
  }

  private fetchKey(): Promise<string> {
    this.fetchingKey ??= firstValueFrom(
      this.http.get<{ publicKey: string }>(
        `${apiBaseUrl}/mais365/reminders/key`,
      ),
    ).then(
      ({ publicKey }) => (this.publicKey = publicKey),
      (error: unknown) => {
        this.fetchingKey = undefined
        throw error
      },
    )
    return this.fetchingKey
  }

  setTime(time: string): void {
    if (!TIME.test(time)) return
    this.time.set(time)
    store(TIME_KEY, time)
  }

  setOnlyUnread(onlyUnread: boolean): void {
    this.onlyUnread.set(onlyUnread)
    store(ONLY_UNREAD_KEY, String(onlyUnread))
  }

  private setEnabled(enabled: boolean): void {
    this.enabled.set(enabled)
    store(ENABLED_KEY, String(enabled))
  }

  private failure(error: unknown): string {
    if (error instanceof NoWorkerYet) {
      return "A app ainda se está a preparar. Tente de novo dentro de momentos."
    }
    if (error instanceof HttpErrorResponse && error.status === 503) {
      return "As notificações ainda não estão disponíveis. Tente mais tarde."
    }
    if (
      typeof Notification !== "undefined" &&
      Notification.permission === "denied"
    ) {
      return "As notificações estão bloqueadas neste navegador. Permita-as nas definições do site."
    }
    return "Não foi possível ligar a notificação. Verifique a ligação à internet."
  }

  /** The web: the server told what changed, with the subscription it sends to. */
  private async sync(state: ReminderState): Promise<void> {
    const subscription =
      (await (await this.pushManager())?.getSubscription()) ?? null
    if (!this.enabled()) return
    if (!subscription) {
      // Revoked in the browser: nothing to send to any more.
      this.setEnabled(false)
      return
    }
    await this.put(subscription, state).catch(() => {
      // Tried again on the next change.
    })
  }

  private async put(
    subscription: PushSubscription,
    state: ReminderState,
  ): Promise<void> {
    const body = {
      subscription: subscription.toJSON(),
      ...state,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }
    const sent = JSON.stringify(body)
    if (sent === this.lastPut) return
    await firstValueFrom(this.http.put(`${apiBaseUrl}/mais365/reminders`, body))
    this.lastPut = sent
  }

  /**
   * The apps: what's pending made the coming days', or nothing. Only
   * what changed is cancelled and booked: done on every open, all of them
   * cancelled and booked again, Android shed the repeated cancels (Pixel).
   * `offline`, with no next day known, they keep the name the booked ones have.
   */
  private reschedule(state: ReminderState | null, offline = false): void {
    this.queue = this.queue
      .then(async () => {
        const { notifications: pending } = await this.notifications.getPending()
        let reminders = state ? reminderSchedule(new Date(), state) : []
        const named =
          offline && !state?.next
            ? pending.find(({ body }) => body !== LAST_BODY)
            : undefined
        if (named) {
          const { title, body } = named
          reminders = reminders.map((r) =>
            r.body === LAST_BODY ? r : { ...r, title, body },
          )
        }
        const wanted = new Map(reminders.map((r) => [r.id, r]))
        const booked = (p: (typeof pending)[number]) => {
          const r = wanted.get(p.id)
          const at = p.schedule?.at
          return (
            !!r &&
            p.title === r.title &&
            p.body === r.body &&
            pendingAt(at) === r.at.getTime()
          )
        }
        const stale = pending.filter((p) => !booked(p))
        if (stale.length) {
          await this.notifications.cancel({
            notifications: stale.map(({ id }) => ({ id })),
          })
        }
        const kept = new Set(pending.filter(booked).map(({ id }) => id))
        const fresh = reminders.filter(({ id }) => !kept.has(id))
        if (!fresh.length) return
        await this.notifications.schedule({
          notifications: fresh.map(({ id, at, title, body }) => ({
            id,
            title,
            body,
            schedule: { at, allowWhileIdle: true },
            // No exact alarms: their permission isn't asked for (Android 12+).
            isExactNotification: false,
            // Android: the podcast's +365 star in the status bar and its cover
            // beside the text. iOS keeps the app's icon alone: it can't be
            // replaced, and a thumbnail beside it made two (owner).
            smallIcon: "ic_stat_mais365",
            largeIcon: "mais365_notification",
          })),
        })
      })
      .catch(() => {
        // Notifications turned off in the system: nothing scheduled.
      })
  }
}

const MONTHS = "JanFebMarAprMayJunJulAugSepOctNovDec"

/**
 * A pending reminder's time, in ms: iOS reports it as ISO text, Android as
 * Java's Date text ("Sat Dec 05 12:40:00 WET 2026", the device's local time),
 * whose zone name the browser can't read. NaN when neither.
 */
export function pendingAt(at: unknown): number {
  if (at instanceof Date) return at.getTime()
  if (typeof at !== "string") return Number.NaN
  const java =
    /^\w{3} (\w{3}) (\d{1,2}) (\d{2}):(\d{2}):(\d{2}) \S+ (\d{4})$/.exec(at)
  if (!java) return new Date(at).getTime()
  const [, month, day, h, m, sec, year] = java
  return new Date(
    +year,
    MONTHS.indexOf(month) / 3,
    +day,
    +h,
    +m,
    +sec,
  ).getTime()
}

/** A VAPID key as the browser takes it: base64url text to bytes. */
function base64UrlBytes(key: string): Uint8Array<ArrayBuffer> {
  const base64 = key.replace(/-/g, "+").replace(/_/g, "/")
  const text = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="))
  return Uint8Array.from(text, (char) => char.charCodeAt(0))
}
