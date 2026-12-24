import { provideHttpClient } from "@angular/common/http"
import {
  HttpTestingController,
  provideHttpClientTesting,
} from "@angular/common/http/testing"
import { computed, signal } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import {
  NavigationEnd,
  Router,
  type Event as RouterEvent,
} from "@angular/router"
import { SwPush } from "@angular/service-worker"
import { Capacitor } from "@capacitor/core"
import { NEVER, type Observable, Subject } from "rxjs"
import type { Mock } from "vitest"
import { lastCall } from "../testing/spy-obj"
import { APP_PLUGIN, LOCAL_NOTIFICATIONS_PLUGIN } from "../tokens"
import { localDay, Mais365Service, type PlanDay } from "./mais365.service"
import {
  FALLBACK_BODY,
  LAST_BODY,
  Mais365ReminderService,
  pendingAt,
  reminderSchedule,
  WORKER_WAIT_MS,
} from "./mais365-reminder.service"
import { PwaInstallService } from "./pwa-install.service"

const planDay = (day: number, title: string): PlanDay => ({
  day,
  title,
  theme: "",
  url: `https://example.com/${day}.mp3`,
  duration: 600,
  readings: [],
  reflection: 0,
})

describe("reminderSchedule", () => {
  const next = { day: 12, title: "A torre de Babel" }
  // 26 Nov 2026, 07:00 local.
  const morning = new Date(2026, 10, 26, 7, 0)
  const activeOn = localDay(morning)

  it("schedules the week after the last activity, then a goodbye", () => {
    const reminders = reminderSchedule(morning, {
      time: "08:30",
      readOn: null,
      next,
      activeOn,
    })
    expect(reminders.length).toBe(9)
    expect(reminders[0].at).toEqual(new Date(2026, 10, 26, 8, 30))
    expect(reminders[7].title).toBe("+365 · Dia 12")
    expect(reminders[8]).toEqual({
      id: 20261204,
      at: new Date(2026, 11, 4, 8, 30),
      title: "+365",
      body: LAST_BODY,
    })
    expect(reminders.map((r) => r.id).slice(0, 7)).toEqual([
      20261126, 20261127, 20261128, 20261129, 20261130, 20261201, 20261202,
    ])
  })

  it("counts the days already gone without activity, and stops after the 8th", () => {
    const since = (activeOn: string) =>
      reminderSchedule(morning, { time: "08:30", readOn: null, next, activeOn })
    expect(since("2026-11-19").map(({ body }) => body)).toEqual([
      "A torre de Babel",
      LAST_BODY,
    ])
    expect(since("2026-11-18").map(({ body }) => body)).toEqual([LAST_BODY])
    expect(since("2026-11-17")).toEqual([])
  })

  it("says the next day to read", () => {
    const [first] = reminderSchedule(morning, {
      time: "08:30",
      readOn: null,
      next,
      activeOn,
    })
    expect(first.title).toBe("+365 · Dia 12")
    expect(first.body).toBe("A torre de Babel")
  })

  // Introductions are fractional days in the data: «Dia 6.5» isn't a day.
  it("names an introduction by itself, not «Dia 6.5»", () => {
    const [first] = reminderSchedule(morning, {
      time: "08:30",
      readOn: null,
      next: { day: 6.5, title: "Introdução aos Patriarcas" },
      activeOn,
    })
    expect(first.title).toBe("+365")
    expect(first.body).toBe("Introdução aos Patriarcas")
  })

  it("falls back to a plain line once caught up", () => {
    const [first] = reminderSchedule(morning, {
      time: "08:30",
      readOn: null,
      next: null,
      activeOn,
    })
    expect(first.title).toBe("+365")
    expect(first.body).toBe(FALLBACK_BODY)
  })

  it("skips today once a day was read today", () => {
    const reminders = reminderSchedule(morning, {
      time: "08:30",
      readOn: localDay(morning),
      next,
      activeOn,
    })
    expect(reminders.length).toBe(8)
    expect(reminders[0].id).toBe(20261127)
  })

  it("keeps today when the day read was yesterday's", () => {
    const reminders = reminderSchedule(morning, {
      time: "08:30",
      readOn: "2026-11-25",
      next,
      activeOn,
    })
    expect(reminders[0].id).toBe(20261126)
  })

  it("skips today once its time has gone", () => {
    const reminders = reminderSchedule(new Date(2026, 10, 26, 9, 0), {
      time: "08:30",
      readOn: null,
      next,
      activeOn,
    })
    expect(reminders.length).toBe(8)
    expect(reminders[0].id).toBe(20261127)
  })
})

describe("Mais365ReminderService", () => {
  let days: ReturnType<typeof signal<PlanDay[]>>
  let done: ReturnType<typeof signal<number[]>>
  let doneOn: ReturnType<typeof signal<Record<number, string>>>
  let plan: Record<string, unknown> & { load: Mock }
  let swPush: {
    isEnabled: boolean
    // Never answering: SwPush waits for a worker controlling the page, and
    // after a hard reload none does (review). The service mustn't use them.
    subscription: Observable<PushSubscription | null>
    requestSubscription: Mock
  }
  // The worker registration's push manager, which the service uses instead.
  let push: { subscribe: Mock; getSubscription: Mock }
  let current: PushSubscription | null
  let platform: "ios" | "android" | "desktop"

  beforeEach(() => {
    localStorage.removeItem("mais365Reminder")
    localStorage.removeItem("mais365ReminderTime")
    localStorage.removeItem("mais365ReminderOnlyUnread")
    localStorage.removeItem("mais365ReminderActiveOn")
    days = signal([planDay(11, "Noé"), planDay(12, "A torre de Babel")])
    done = signal([11])
    doneOn = signal({ 11: "2026-11-20" })
    plan = {
      days,
      done,
      doneOn,
      lastReadOn: computed(
        () =>
          done()
            .flatMap((day) => doneOn()[day] ?? [])
            .sort()
            .at(-1) ?? null,
      ),
      today: computed(
        () => days().find((d) => !done().includes(d.day)) ?? days().at(-1),
      ),
      plan: { isLoading: signal(false), error: signal(undefined) },
      load: vi.fn(),
    }
    swPush = {
      isEnabled: true,
      subscription: NEVER,
      requestSubscription: vi.fn(() => new Promise(() => undefined)),
    }
    current = null
    push = { subscribe: vi.fn(), getSubscription: vi.fn(async () => current) }
    vi.spyOn(navigator.serviceWorker, "getRegistration").mockResolvedValue({
      pushManager: push,
      active: {},
    } as unknown as ServiceWorkerRegistration)
    platform = "desktop"
  })

  afterEach(() => {
    localStorage.removeItem("mais365Reminder")
    localStorage.removeItem("mais365ReminderTime")
    localStorage.removeItem("mais365ReminderOnlyUnread")
    localStorage.removeItem("mais365ReminderActiveOn")
  })

  function setup(providers: unknown[] = []) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Mais365Service, useValue: plan },
        { provide: SwPush, useValue: swPush },
        {
          provide: PwaInstallService,
          useValue: { detectPlatform: () => platform },
        },
        ...(providers as never[]),
      ],
    })
    return TestBed.inject(Mais365ReminderService)
  }

  it("keeps the time, 08:00 by default", () => {
    const service = setup()
    expect(service.time()).toBe("08:00")
    service.setTime("21:15")
    service.setTime("nonsense")
    expect(service.time()).toBe("21:15")
    expect(localStorage.getItem("mais365ReminderTime")).toBe("21:15")
  })

  describe("in the apps", () => {
    let notifications: Record<
      "checkPermissions" | "requestPermissions" | "getPending" | "cancel",
      Mock
    > & { schedule: Mock; addListener: Mock }
    let app: { addListener: Mock }
    let router: { navigate: Mock; events: Subject<RouterEvent>; url: string }

    beforeEach(() => {
      vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true)
      notifications = {
        checkPermissions: vi.fn().mockResolvedValue({ display: "prompt" }),
        requestPermissions: vi.fn().mockResolvedValue({ display: "granted" }),
        getPending: vi.fn().mockResolvedValue({ notifications: [] }),
        cancel: vi.fn().mockResolvedValue(undefined),
        schedule: vi.fn().mockResolvedValue({ notifications: [] }),
        addListener: vi.fn().mockResolvedValue({ remove: vi.fn() }),
      }
      app = { addListener: vi.fn().mockResolvedValue({ remove: vi.fn() }) }
      router = {
        navigate: vi.fn().mockResolvedValue(true),
        events: new Subject(),
        url: "/",
      }
    })

    const native = () =>
      setup([
        { provide: LOCAL_NOTIFICATIONS_PLUGIN, useValue: notifications },
        { provide: APP_PLUGIN, useValue: app },
        { provide: Router, useValue: router },
      ])

    /** Lets the effects run and the schedule's promise chain settle. */
    async function settle(): Promise<void> {
      TestBed.tick()
      for (let i = 0; i < 10; i++) await Promise.resolve()
    }

    it("asks for permission, then schedules the coming days", async () => {
      const service = native()
      await service.enable()
      await settle()
      expect(notifications.requestPermissions).toHaveBeenCalled()
      expect(service.enabled()).toBe(true)
      expect(plan.load).toHaveBeenCalled()
      const [{ notifications: scheduled }] = lastCall(notifications.schedule)
      expect(scheduled.length).toBeGreaterThanOrEqual(8)
      expect(scheduled[0]).toEqual(
        expect.objectContaining({
          title: "+365 · Dia 12",
          body: "A torre de Babel",
          isExactNotification: false,
          schedule: expect.objectContaining({ allowWhileIdle: true }),
          // Owner: the podcast's logo, not the app's.
          smallIcon: "ic_stat_mais365",
          largeIcon: "mais365_notification",
        }),
      )
      // iOS: no thumbnail beside the app's icon (owner).
      expect(scheduled[0].attachments).toBeUndefined()
    })

    // Review: offline, the failed plan swapped the named reminders for
    // generic ones.
    it("keeps the named reminders when the plan fails to load", async () => {
      const service = native()
      await service.enable()
      await settle()
      notifications.schedule.mockClear()
      notifications.cancel.mockClear()
      days.set([])
      ;(plan["plan"] as { error: ReturnType<typeof signal> }).error.set(
        new Error("offline"),
      )
      // Nothing new to say: they stay as they were.
      TestBed.tick()
      await settle()
      expect(notifications.cancel).not.toHaveBeenCalled()
      expect(notifications.schedule).not.toHaveBeenCalled()
      // A new time still applies, to the days they named (review).
      service.setTime("21:15")
      await settle()
      const [{ notifications: scheduled }] = lastCall(notifications.schedule)
      expect(scheduled[0].title).toBe("+365 · Dia 12")
      const at = scheduled[0].schedule.at as Date
      expect([at.getHours(), at.getMinutes()]).toEqual([21, 15])
    })

    // Review: after a cold start offline nothing was scheduled by this
    // instance, and a new time or «only if unread» never reached the apps.
    it("applies a new time and «only if unread» after a cold start offline", async () => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date(2026, 10, 26, 7, 0))
      notifications.getPending.mockResolvedValue({
        notifications: reminderSchedule(new Date(), {
          time: "08:00",
          readOn: null,
          next: { day: 12, title: "A torre de Babel" },
          activeOn: "2026-11-26",
        }).map(({ id, title, body, at }) => ({
          id,
          title,
          body,
          schedule: { at: at.toISOString() },
        })),
      })
      localStorage.setItem("mais365Reminder", "true")
      ;(plan["plan"] as { error: ReturnType<typeof signal> }).error.set(
        new Error("offline"),
      )
      days.set([])
      const service = native()
      await settle()
      // The first look changes nothing: the named reminders stay.
      expect(notifications.schedule).not.toHaveBeenCalled()
      expect(notifications.cancel).not.toHaveBeenCalled()
      service.setTime("21:00")
      await settle()
      expect(notifications.schedule).toHaveBeenCalledTimes(1)
      const [{ notifications: first }] = lastCall(notifications.schedule)
      const at = first[0].schedule.at as Date
      expect([at.getHours(), at.getMinutes()]).toEqual([21, 0])
      expect(first[0].title).toBe("+365 · Dia 12")
      expect(first[0].body).toBe("A torre de Babel")
      expect(first.at(-1).body).toBe(LAST_BODY)
      // Nothing changed: no reschedule storm.
      await settle()
      expect(notifications.schedule).toHaveBeenCalledTimes(1)
      service.setOnlyUnread(false)
      await settle()
      expect(notifications.schedule).toHaveBeenCalledTimes(2)
      const [{ notifications: second }] = lastCall(notifications.schedule)
      expect(second[0].body).toBe("A torre de Babel")
    })

    describe("without activity", () => {
      const bodies = () =>
        lastCall(notifications.schedule)[0].notifications.map(
          ({ body }: { body: string }) => body,
        )
      const open = (url: string) => {
        router.url = url
        router.events.next(new NavigationEnd(1, url, url))
      }

      beforeEach(() => {
        vi.useFakeTimers({ toFake: ["Date"] })
        vi.setSystemTime(new Date(2026, 10, 26, 7, 0))
        localStorage.setItem("mais365Reminder", "true")
        doneOn.set({ 11: "2026-11-10" })
      })

      it("stays silent past the goodbye, whatever else is opened, until +365 is", async () => {
        localStorage.setItem("mais365ReminderActiveOn", "2026-11-17")
        const service = native()
        await settle()
        open("/gn/1")
        await settle()
        expect(notifications.schedule).not.toHaveBeenCalled()
        // The switch stays on.
        expect(service.enabled()).toBe(true)
        open("/mais365?dia=3")
        await settle()
        expect(bodies().length).toBe(9)
        expect(bodies()[0]).toBe("A torre de Babel")
        expect(localStorage.getItem("mais365ReminderActiveOn")).toBe(
          "2026-11-26",
        )
      })

      it("resumes when the app comes back with +365 still on screen", async () => {
        localStorage.setItem("mais365ReminderActiveOn", "2026-11-17")
        router.url = "/mais365"
        native()
        await settle()
        expect(notifications.schedule).not.toHaveBeenCalled()
        document.dispatchEvent(new Event("visibilitychange"))
        await settle()
        expect(bodies().length).toBe(9)
      })

      it("resumes from the goodbye's tap", async () => {
        localStorage.setItem("mais365ReminderActiveOn", "2026-11-17")
        native()
        await settle()
        notifications.addListener.mock.calls[0][1]({})
        await settle()
        expect(bodies().length).toBe(9)
      })

      // Read from the reader: +365 itself never opened.
      it("resumes once a plan day is read, also when reminding every day", async () => {
        localStorage.setItem("mais365ReminderActiveOn", "2026-11-17")
        localStorage.setItem("mais365ReminderOnlyUnread", "false")
        native()
        await settle()
        expect(notifications.schedule).not.toHaveBeenCalled()
        done.set([11, 12])
        doneOn.set({ 11: "2026-11-10", 12: "2026-11-26" })
        await settle()
        expect(bodies().length).toBe(9)
      })

      it("resumes offline too, where the plan fails to load", async () => {
        localStorage.setItem("mais365ReminderActiveOn", "2026-11-17")
        days.set([])
        ;(plan["plan"] as { error: ReturnType<typeof signal> }).error.set(
          new Error("offline"),
        )
        native()
        await settle()
        expect(notifications.schedule).not.toHaveBeenCalled()
        open("/mais365")
        await settle()
        expect(bodies()).toEqual([...Array(8).fill(FALLBACK_BODY), LAST_BODY])
      })

      // Turned on before the day of activity was kept, and last read long ago.
      it("counts from now for reminders on since before, once", async () => {
        native()
        await settle()
        expect(bodies().length).toBe(9)
        expect(localStorage.getItem("mais365ReminderActiveOn")).toBe(
          "2026-11-26",
        )
      })

      it("takes no day ahead (a clock set wrong) as activity", async () => {
        localStorage.setItem("mais365ReminderActiveOn", "2099-01-01")
        native()
        await settle()
        // The day read, 16 days ago, is the last.
        expect(notifications.schedule).not.toHaveBeenCalled()
      })
    })

    it("stays off when refused, and says why", async () => {
      notifications.requestPermissions.mockResolvedValue({ display: "denied" })
      const service = native()
      await service.enable()
      await settle()
      expect(service.enabled()).toBe(false)
      expect(service.problem()).toContain("Definições")
      expect(notifications.schedule).not.toHaveBeenCalled()
    })

    it("reschedules without today once a day is read today", async () => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date(2026, 10, 26, 7, 0))
      const service = native()
      await service.enable()
      await settle()
      expect(lastCall(notifications.schedule)[0].notifications[0].id).toBe(
        20261126,
      )
      notifications.getPending.mockResolvedValue({
        notifications: [{ id: 20261126 }, { id: 20261127 }],
      })
      done.set([11, 12])
      doneOn.set({ 11: "2026-11-20", 12: "2026-11-26" })
      await settle()
      expect(lastCall(notifications.cancel)).toEqual([
        { notifications: [{ id: 20261126 }, { id: 20261127 }] },
      ])
      const [{ notifications: scheduled }] = lastCall(notifications.schedule)
      expect(scheduled[0].id).toBe(20261127)
      expect(scheduled[0].title).toBe("+365")
    })

    it("keeps today, read or not, when told to remind every day", async () => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date(2026, 10, 26, 7, 0))
      done.set([11, 12])
      doneOn.set({ 11: "2026-11-20", 12: "2026-11-26" })
      const service = native()
      await service.enable()
      await settle()
      expect(lastCall(notifications.schedule)[0].notifications[0].id).toBe(
        20261127,
      )
      service.setOnlyUnread(false)
      await settle()
      expect(lastCall(notifications.schedule)[0].notifications[0].id).toBe(
        20261126,
      )
      expect(localStorage.getItem("mais365ReminderOnlyUnread")).toBe("false")
    })

    it("reschedules on resume", async () => {
      const service = native()
      await service.enable()
      await settle()
      const calls = notifications.schedule.mock.calls.length
      const [event, onResume] = app.addListener.mock.calls[0]
      expect(event).toBe("resume")
      onResume()
      await settle()
      expect(notifications.schedule.mock.calls.length).toBe(calls + 1)
    })

    // Pixel: on every open all fourteen were cancelled and booked again, and
    // Android shed the repeated cancels. Booked as they should be: untouched.
    it("leaves the reminders alone when they are already booked as they should be", async () => {
      const service = native()
      await service.enable()
      await settle()
      const [{ notifications: scheduled }] = lastCall(notifications.schedule)
      // As the plugin reports them: the time as text.
      notifications.getPending.mockResolvedValue({
        notifications: scheduled.map(
          (n: {
            id: number
            title: string
            body: string
            schedule: { at: Date }
          }) => ({
            id: n.id,
            title: n.title,
            body: n.body,
            schedule: { at: n.schedule.at.toISOString() },
          }),
        ),
      })
      notifications.schedule.mockClear()
      notifications.cancel.mockClear()
      const [, onResume] = app.addListener.mock.calls[0]
      onResume()
      await settle()
      expect(notifications.cancel).not.toHaveBeenCalled()
      expect(notifications.schedule).not.toHaveBeenCalled()
    })

    it("reads a pending reminder's time as iOS and Android report it", () => {
      const at = new Date(2026, 11, 5, 12, 40)
      expect(pendingAt(at.toISOString())).toBe(at.getTime())
      expect(pendingAt("Sat Dec 05 12:40:00 WET 2026")).toBe(at.getTime())
      expect(pendingAt("Sat Dec 05 12:40:00 GMT+01:00 2026")).toBe(at.getTime())
      expect(pendingAt(undefined)).toBeNaN()
    })

    it("opens the plan from a notification", () => {
      native()
      const [event, onTap] = notifications.addListener.mock.calls[0]
      expect(event).toBe("localNotificationActionPerformed")
      onTap({})
      expect(router.navigate).toHaveBeenCalledWith(["/mais365"])
    })

    it("cancels what's pending when turned off", async () => {
      const service = native()
      await service.enable()
      await settle()
      notifications.getPending.mockResolvedValue({
        notifications: [{ id: 20261127 }],
      })
      notifications.schedule.mockClear()
      await service.disable()
      await settle()
      expect(lastCall(notifications.cancel)).toEqual([
        { notifications: [{ id: 20261127 }] },
      ])
      expect(notifications.schedule).not.toHaveBeenCalled()
      expect(localStorage.getItem("mais365Reminder")).toBe("false")
    })
  })

  describe("on the web", () => {
    const subscription = {
      endpoint: "https://push.example/abc",
      unsubscribe: vi.fn().mockResolvedValue(true),
      toJSON: () => ({
        endpoint: "https://push.example/abc",
        keys: { p256dh: "p", auth: "a" },
      }),
    } as unknown as PushSubscription

    let http: HttpTestingController

    const web = () => {
      const service = setup()
      http = TestBed.inject(HttpTestingController)
      return service
    }

    afterEach(() => http?.verify())

    it("PUTs the subscription, time, zone, day read and next day", async () => {
      push.subscribe.mockResolvedValue(subscription)
      const service = web()
      const enabling = service.enable()
      http.expectOne("v1/mais365/reminders/key").flush({ publicKey: "KEY" })
      const put = await vi.waitFor(() => http.expectOne("v1/mais365/reminders"))
      expect(push.subscribe).toHaveBeenCalledWith({
        userVisibleOnly: true,
        applicationServerKey: expect.any(Uint8Array),
      })
      expect(put.request.method).toBe("PUT")
      expect(put.request.body).toEqual({
        subscription: subscription.toJSON(),
        time: "08:00",
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        readOn: "2026-11-20",
        next: { day: 12, title: "A torre de Babel" },
        activeOn: localDay(new Date()),
      })
      put.flush(null, { status: 204, statusText: "No Content" })
      await enabling
      expect(service.enabled()).toBe(true)
    })

    // An iPhone's home-screen app asks for permission only within the tap:
    // no wait for the key between the tap and the subscription.
    it("subscribes within the tap when the key was fetched ahead", async () => {
      push.subscribe.mockResolvedValue(subscription)
      const service = web()
      service.prepare()
      http.expectOne("v1/mais365/reminders/key").flush({ publicKey: "KEY" })
      for (let i = 0; i < 5; i++) await Promise.resolve()
      const enabling = service.enable()
      // Asked at once, in the same task as the tap.
      expect(push.subscribe).toHaveBeenCalledWith({
        userVisibleOnly: true,
        applicationServerKey: expect.any(Uint8Array),
      })
      const put = await vi.waitFor(() => http.expectOne("v1/mais365/reminders"))
      put.flush(null, { status: 204, statusText: "No Content" })
      await enabling
      expect(service.enabled()).toBe(true)
    })

    it("doesn't PUT no next day when only the plan failed to load", async () => {
      vi.useFakeTimers()
      push.subscribe.mockResolvedValue(subscription)
      current = subscription
      const service = web()
      const enabling = service.enable()
      http.expectOne("v1/mais365/reminders/key").flush({ publicKey: "KEY" })
      await vi.advanceTimersByTimeAsync(0)
      http
        .expectOne("v1/mais365/reminders")
        .flush(null, { status: 204, statusText: "No Content" })
      await enabling
      TestBed.tick()
      await vi.advanceTimersByTimeAsync(1100)
      days.set([])
      ;(plan["plan"] as { error: ReturnType<typeof signal> }).error.set(
        new Error("offline"),
      )
      service.setTime("20:00")
      TestBed.tick()
      await vi.advanceTimersByTimeAsync(1100)
      http.expectNone("v1/mais365/reminders")
    })

    it("PUTs again, debounced, once a day is read", async () => {
      vi.useFakeTimers()
      push.subscribe.mockResolvedValue(subscription)
      current = subscription
      const service = web()
      const enabling = service.enable()
      http.expectOne("v1/mais365/reminders/key").flush({ publicKey: "KEY" })
      await vi.advanceTimersByTimeAsync(0)
      http
        .expectOne("v1/mais365/reminders")
        .flush(null, { status: 204, statusText: "No Content" })
      await enabling
      TestBed.tick()
      // The same as just sent: nothing new.
      await vi.advanceTimersByTimeAsync(1100)
      http.expectNone("v1/mais365/reminders")

      done.set([11, 12])
      doneOn.set({ 11: "2026-11-20", 12: "2026-11-26" })
      TestBed.tick()
      service.setTime("20:00")
      TestBed.tick()
      await vi.advanceTimersByTimeAsync(500)
      http.expectNone("v1/mais365/reminders")
      await vi.advanceTimersByTimeAsync(600)
      const put = http.expectOne("v1/mais365/reminders")
      expect(put.request.body).toEqual(
        expect.objectContaining({
          time: "20:00",
          readOn: "2026-11-26",
          next: null,
        }),
      )
      put.flush(null, { status: 204, statusText: "No Content" })
    })

    it("counts from the day it is turned on", async () => {
      localStorage.setItem("mais365ReminderActiveOn", "2026-11-21")
      push.subscribe.mockResolvedValue(subscription)
      const service = web()
      const enabling = service.enable()
      http.expectOne("v1/mais365/reminders/key").flush({ publicKey: "KEY" })
      const put = await vi.waitFor(() => http.expectOne("v1/mais365/reminders"))
      expect(put.request.body.activeOn).toBe(localDay(new Date()))
      put.flush(null, { status: 204, statusText: "No Content" })
      await enabling
    })

    it("tells the server +365 was opened", async () => {
      vi.useFakeTimers()
      localStorage.setItem("mais365Reminder", "true")
      localStorage.setItem("mais365ReminderActiveOn", "2026-11-21")
      current = subscription
      web()
      TestBed.tick()
      await vi.advanceTimersByTimeAsync(1100)
      const before = http.expectOne("v1/mais365/reminders")
      expect(before.request.body.activeOn).toBe("2026-11-21")
      before.flush(null, { status: 204, statusText: "No Content" })
      const router = TestBed.inject(Router)
      vi.spyOn(router, "url", "get").mockReturnValue("/mais365")
      document.dispatchEvent(new Event("visibilitychange"))
      TestBed.tick()
      await vi.advanceTimersByTimeAsync(1100)
      const put = http.expectOne("v1/mais365/reminders")
      expect(put.request.body.activeOn).toBe(localDay(new Date()))
      put.flush(null, { status: 204, statusText: "No Content" })
    })

    it("says the reminders aren't available while the server has no key", async () => {
      const service = web()
      const enabling = service.enable()
      http
        .expectOne("v1/mais365/reminders/key")
        .flush(null, { status: 503, statusText: "Service Unavailable" })
      await enabling
      expect(service.enabled()).toBe(false)
      expect(service.problem()).toContain("ainda não estão disponíveis")
      expect(push.subscribe).not.toHaveBeenCalled()
    })

    // Review: on a first visit the worker registers only once the app is
    // stable, and subscribing before it is active failed as «no connection».
    it("waits for the service worker to be active before subscribing", async () => {
      push.subscribe.mockResolvedValue(subscription)
      vi.spyOn(navigator.serviceWorker, "getRegistration").mockResolvedValue(
        undefined,
      )
      let activate = (_: ServiceWorkerRegistration) => {}
      vi.spyOn(navigator.serviceWorker, "ready", "get").mockReturnValue(
        new Promise((resolve) => {
          activate = resolve
        }),
      )
      const service = web()
      const enabling = service.enable()
      http.expectOne("v1/mais365/reminders/key").flush({ publicKey: "KEY" })
      for (let i = 0; i < 5; i++) await Promise.resolve()
      expect(push.subscribe).not.toHaveBeenCalled()
      activate({
        pushManager: push,
        active: {},
      } as unknown as ServiceWorkerRegistration)
      const put = await vi.waitFor(() => http.expectOne("v1/mais365/reminders"))
      put.flush(null, { status: 204, statusText: "No Content" })
      await enabling
      expect(service.enabled()).toBe(true)
    })

    it("says the app is getting ready, not the connection, when no worker comes", async () => {
      vi.useFakeTimers()
      vi.spyOn(navigator.serviceWorker, "getRegistration").mockResolvedValue(
        undefined,
      )
      vi.spyOn(navigator.serviceWorker, "ready", "get").mockReturnValue(
        new Promise(() => undefined),
      )
      const service = web()
      const enabling = service.enable()
      http.expectOne("v1/mais365/reminders/key").flush({ publicKey: "KEY" })
      await vi.advanceTimersByTimeAsync(WORKER_WAIT_MS)
      await enabling
      expect(service.enabled()).toBe(false)
      expect(service.problem()).toContain("a preparar")
      expect(push.subscribe).not.toHaveBeenCalled()
    })

    it("stays off when the browser refuses", async () => {
      push.subscribe.mockRejectedValue(new Error("denied"))
      const service = web()
      const enabling = service.enable()
      http.expectOne("v1/mais365/reminders/key").flush({ publicKey: "KEY" })
      await enabling
      expect(service.enabled()).toBe(false)
      expect(service.problem()).toBeTruthy()
      http.expectNone("v1/mais365/reminders")
    })

    it("tells the server no day was read when reminding every day", async () => {
      localStorage.setItem("mais365ReminderOnlyUnread", "false")
      push.subscribe.mockResolvedValue(subscription)
      const service = web()
      expect(service.onlyUnread()).toBe(false)
      const enabling = service.enable()
      http.expectOne("v1/mais365/reminders/key").flush({ publicKey: "KEY" })
      const put = await vi.waitFor(() => http.expectOne("v1/mais365/reminders"))
      expect(put.request.body.readOn).toBeNull()
      put.flush(null, { status: 204, statusText: "No Content" })
      await enabling
    })

    it("DELETEs the endpoint and unsubscribes when turned off", async () => {
      localStorage.setItem("mais365Reminder", "true")
      current = subscription
      const service = web()
      const disabling = service.disable()
      const del = await vi.waitFor(() => http.expectOne("v1/mais365/reminders"))
      expect(del.request.method).toBe("DELETE")
      expect(del.request.body).toEqual({ endpoint: subscription.endpoint })
      del.flush(null, { status: 204, statusText: "No Content" })
      await disabling
      expect(subscription.unsubscribe).toHaveBeenCalled()
      expect(service.enabled()).toBe(false)
    })

    it("unsubscribes when turned off, even if the DELETE fails", async () => {
      localStorage.setItem("mais365Reminder", "true")
      current = subscription
      const service = web()
      const disabling = service.disable()
      const del = await vi.waitFor(() => http.expectOne("v1/mais365/reminders"))
      del.error(new ProgressEvent("error"))
      await disabling
      expect(subscription.unsubscribe).toHaveBeenCalled()
      expect(service.enabled()).toBe(false)
    })

    // Turned on again meanwhile, the same subscription was put and then dropped.
    it("cannot be turned on again while it is being turned off", async () => {
      localStorage.setItem("mais365Reminder", "true")
      current = subscription
      const service = web()
      const disabling = service.disable()
      const del = await vi.waitFor(() => http.expectOne("v1/mais365/reminders"))
      await service.enable()
      expect(push.subscribe).not.toHaveBeenCalled()
      del.flush(null, { status: 204, statusText: "No Content" })
      await disabling
      expect(service.busy()).toBe(false)
      expect(service.enabled()).toBe(false)
    })

    it("turns itself off once the browser drops the subscription", async () => {
      vi.useFakeTimers()
      localStorage.setItem("mais365Reminder", "true")
      const service = web()
      TestBed.tick()
      await vi.advanceTimersByTimeAsync(1100)
      expect(service.enabled()).toBe(false)
    })

    it("explains where push isn't supported", () => {
      swPush.isEnabled = false
      localStorage.setItem("mais365Reminder", "true")
      const service = web()
      expect(service.enabled()).toBe(false)
      expect(service.unsupported).toContain("Instale a app")
    })

    // iPhone Safari has a service worker in a tab, but push only for an app
    // added to the home screen: the switch was on offer, and failed.
    it("counts a browser with a worker but no push as unsupported", () => {
      swPush.isEnabled = true
      platform = "ios"
      vi.stubGlobal("PushManager", undefined)
      try {
        const service = web()
        expect(service.unsupported).toContain("ecrã principal")
        expect(service.enabled()).toBe(false)
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it("tells iPhone readers to add it to the home screen", () => {
      swPush.isEnabled = false
      platform = "ios"
      const service = web()
      expect(service.unsupported).toContain("ecrã principal")
    })
  })
})
