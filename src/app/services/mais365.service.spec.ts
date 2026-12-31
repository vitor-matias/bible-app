import { Location } from "@angular/common"
import { provideHttpClient } from "@angular/common/http"
import {
  HttpTestingController,
  provideHttpClientTesting,
} from "@angular/common/http/testing"
import { ApplicationRef, signal } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { NavigationEnd, Router } from "@angular/router"
import { Subject } from "rxjs"
import { apiBaseUrl } from "../config"
import { lastCall } from "../testing/spy-obj"
import { AnalyticsService } from "./analytics.service"
import { BookService } from "./book.service"
import {
  localDay,
  Mais365Service,
  type PlanDay,
  planScheduleOf,
  planSections,
  readingLabel,
  readingsHeardIn,
  readingsSummary,
  streakRun,
  unreadToday,
} from "./mais365.service"
import {
  type ChapterEpisode,
  PodcastPlayerService,
} from "./podcast-player.service"
import { ToastService } from "./toast.service"

const episode = (day: number, url: string, start: number, end: number) => ({
  day,
  title: `Dia ${day}`,
  url,
  start,
  end,
})
/** The plan as bible-api's /v1/mais365 lists it: no verse timings. */
const PLAN: PlanDay[] = [
  {
    day: 0,
    title: "Introdução à Criação do Mundo",
    theme: "Introdução à Criação do Mundo",
    url: "dia0",
    duration: 2269,
    readings: [],
    reflection: 0,
  },
  {
    day: 1,
    title: "No princípio",
    theme: "No princípio",
    priest: "Padre Miguel Vasconcelos",
    url: "dia1",
    duration: 1344,
    readings: [
      {
        bookId: "gen",
        bookName: "Génesis",
        chapter: 1,
        episode: episode(1, "dia1", 58.4, 357.5),
      },
      {
        bookId: "gen",
        bookName: "Génesis",
        chapter: 2,
        episode: episode(1, "dia1", 362.5, 572.86),
      },
      {
        bookId: "psa",
        bookName: "Salmo",
        chapter: 19,
        episode: episode(1, "dia1", 577.32, 688.72),
      },
    ],
    reflection: 688.72,
  },
  {
    day: 3,
    title: "A Arca de Noé",
    theme: "A Arca de Noé",
    url: "dia3",
    duration: 1103,
    readings: [
      {
        bookId: "gen",
        bookName: "Génesis",
        chapter: 5,
        episode: episode(3, "dia3", 56.5, 280.8),
      },
      {
        bookId: "gen",
        bookName: "Génesis",
        chapter: 6,
        episode: episode(3, "dia3", 280.8, 492.1),
      },
      {
        bookId: "pro",
        bookName: "Provérbios",
        chapter: 1,
        range: [1, 7],
        episode: { ...episode(3, "dia3", 492.1, 600), range: [1, 7] },
      },
    ],
    reflection: 600,
  },
  {
    day: 6.5,
    title: "Introdução aos Patriarcas",
    theme: "Introdução aos Patriarcas",
    url: "intro2",
    duration: 2631,
    readings: [],
    reflection: 0,
  },
]
/** A day in full, as /v1/mais365/:day answers: verse timings and all. */
const full = (day: PlanDay): PlanDay => ({
  ...day,
  readings: day.readings.map((reading) => ({
    ...reading,
    episode: { ...reading.episode, verses: [[1, reading.episode.start ?? 0]] },
  })),
})

describe("unreadToday", () => {
  it("is for a reader who started and has not read today", () => {
    expect(unreadToday("2026-11-25", "2026-11-26")).toBe(true)
  })

  it("is off once today is read", () => {
    expect(unreadToday("2026-11-26", "2026-11-26")).toBe(false)
  })

  it("is off for someone who never started", () => {
    expect(unreadToday(null, "2026-11-26")).toBe(false)
  })
})

describe("the plan's days, for its list", () => {
  it("tells a day's readings in a line, a book's chapters in a row as a span", () => {
    expect(readingsSummary(PLAN[1].readings)).toBe("Génesis 1–2 · Salmo 19")
    // Part of a chapter stands alone, as its own label.
    expect(readingsSummary(PLAN[2].readings)).toBe(
      "Génesis 5–6 · Provérbios 1,1-7",
    )
    expect(readingsSummary([])).toBe("")
  })

  it("sets the days in periods, each opened by its introduction", () => {
    expect(
      planSections(PLAN).map(({ name, days }) => [
        name,
        days.map((d) => d.day),
      ]),
    ).toEqual([
      ["Criação do Mundo", [0, 1, 3]],
      ["Patriarcas", [6.5]],
    ])
    // Days before any introduction: a period without a name.
    expect(planSections(PLAN.slice(1, 3))[0].name).toBe("")
    // A title of another shape is kept whole.
    expect(
      planSections([{ ...PLAN[0], title: "Especial de Natal" }])[0].name,
    ).toBe("Especial de Natal")
  })
})

describe("Mais365Service", () => {
  let player: {
    current: ReturnType<typeof signal<ChapterEpisode | null>>
    position: ReturnType<typeof signal<number>>
    playing: ReturnType<typeof signal<boolean>>
    buffering: ReturnType<typeof signal<boolean>>
    throughEpisode: ReturnType<typeof signal<boolean>>
    playThrough: (on: boolean) => void
    throughFrom: ReturnType<typeof signal<number>>
    planSchedule: ReturnType<typeof signal<unknown>>
    woke: Subject<{
      played: { url: string; from: number; to: number }[]
      time: number
    }>
    stepped: Subject<1 | -1>
    mode: ReturnType<typeof signal<string>>
    collapsed: ReturnType<typeof signal<boolean>>
    onPlanPage: ReturnType<typeof signal<boolean>>
    openCollapsed: ReturnType<typeof vi.fn>
    toggle: ReturnType<typeof vi.fn>
    adopt: ReturnType<typeof vi.fn>
    pause: ReturnType<typeof vi.fn>
    stop: ReturnType<typeof vi.fn>
    isCurrent: ReturnType<typeof vi.fn>
    seek?: ReturnType<typeof vi.fn>
    seekLoading?: ReturnType<typeof vi.fn>
  }
  let navigate: ReturnType<typeof vi.fn>
  /** Where the reader is: the plan's page, unless a spec moves it. */
  const router: {
    url: string
    navigate?: ReturnType<typeof vi.fn>
    events?: Subject<unknown>
  } = {
    url: "/mais365",
  }
  const toast = {
    showOpen: vi.fn(),
    dismissReturnToPlan: vi.fn(),
    wayBackShowing: false,
    afterWayBack: vi.fn((action: () => void) => action()),
  }

  let http: HttpTestingController
  let track: ReturnType<typeof vi.fn>

  /** The service with the plan loaded, as the plan's page loads it. */
  const create = async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PodcastPlayerService, useValue: player },
        { provide: Router, useValue: router },
        { provide: ToastService, useValue: toast },
        { provide: BookService, useValue: { findBookById: () => undefined } },
        { provide: AnalyticsService, useValue: { track } },
      ],
    })
    http = TestBed.inject(HttpTestingController)
    const plan = TestBed.inject(Mais365Service)
    plan.load()
    TestBed.tick()
    http.expectOne(`${apiBaseUrl}/mais365`).flush({ days: PLAN })
    await TestBed.inject(ApplicationRef).whenStable()
    return plan
  }
  const find = (plan: Mais365Service, n: number) =>
    plan.days().find(({ day }) => day === n) as PlanDay
  // Owner: the +365 button's star shines while the plan is up to date.
  it("is up to date with today's reading done and none behind, until the next day", async () => {
    const plan = await create()
    plan.clockDay.set("2026-12-02")
    expect(plan.upToDate()).toBe(false)
    plan.done.set([1])
    plan.doneOn.set({ 1: "2026-12-02" })
    expect(plan.upToDate()).toBe(true)
    // The bar keeps its button for the star to show on.
    expect(plan.offered()).toBe(true)
    plan.clockDay.set("2026-12-03")
    expect(plan.upToDate()).toBe(false)

    // Begun three days before, one read since: Dia 3 is still behind.
    plan.done.set([0, 1])
    plan.doneOn.set({ 0: "2026-12-05", 1: "2026-12-02" })
    plan.clockDay.set("2026-12-05")
    expect(plan.upToDate()).toBe(false)
    expect(plan.offered()).toBe(false)
  })

  it("loads the days by itself once today's reading is done, to tell", async () => {
    const plan = await create()
    TestBed.resetTestingModule()
    localStorage.setItem("mais365Done", "[1]")
    localStorage.setItem(
      "mais365DoneOn",
      JSON.stringify({ 1: plan.clockDay() }),
    )
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PodcastPlayerService, useValue: player },
        { provide: Router, useValue: router },
        { provide: ToastService, useValue: toast },
        { provide: BookService, useValue: { findBookById: () => undefined } },
        { provide: AnalyticsService, useValue: { track } },
      ],
    })
    http = TestBed.inject(HttpTestingController)
    const relaunched = TestBed.inject(Mais365Service)
    TestBed.tick()
    expect(relaunched.upToDate()).toBe(false)
    http.expectOne(`${apiBaseUrl}/mais365`).flush({ days: PLAN })
    await TestBed.inject(ApplicationRef).whenStable()
    expect(relaunched.upToDate()).toBe(true)
  })

  /** start(), its full copy answered. */
  const start = async (plan: Mais365Service, day: PlanDay) => {
    const started = plan.start(day)
    http.expectOne(`${apiBaseUrl}/mais365/${day.day}`).flush(full(day))
    await started
    TestBed.tick()
  }
  const at = (seconds: number) => {
    player.position.set(seconds)
    TestBed.tick()
  }
  /** Played on from `from` to `to`, as timeupdates come (a jump is a scrub). */
  const play = (from: number, to: number) => {
    for (let t = from; t < to; t += 2) at(t)
    at(to)
  }

  beforeEach(() => {
    localStorage.removeItem("mais365Done")
    localStorage.removeItem("mais365Progress")
    localStorage.removeItem("mais365Position")
    navigate = vi.fn().mockResolvedValue(true)
    router.url = "/mais365"
    router.navigate = navigate
    toast.showOpen.mockClear()
    track = vi.fn().mockResolvedValue(undefined)
    player = {
      current: signal<ChapterEpisode | null>(null),
      position: signal(0),
      playing: signal(false),
      buffering: signal(false),
      throughEpisode: signal(false),
      playThrough: (on: boolean) => player.throughEpisode.set(on),
      throughFrom: signal(0),
      planSchedule: signal<unknown>(null),
      woke: new Subject(),
      stepped: new Subject<1 | -1>(),
      mode: signal("scroll"),
      collapsed: signal(true),
      onPlanPage: signal(false),
      openCollapsed: vi.fn(),
      // Loads what it's given, as the real player does.
      toggle: vi.fn((episode: ChapterEpisode) => {
        player.current.set(episode)
        player.playing.set(true)
      }),
      adopt: vi.fn((episode: ChapterEpisode) => player.current.set(episode)),
      pause: vi.fn(() => player.playing.set(false)),
      stop: vi.fn(() => {
        player.playing.set(false)
        player.current.set(null)
      }),
      isCurrent: vi.fn(() => false),
    }
  })

  afterEach(() => {
    localStorage.removeItem("mais365Done")
    http?.verify()
  })

  it("asks for the plan only once its page does", () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    })
    http = TestBed.inject(HttpTestingController)
    const plan = TestBed.inject(Mais365Service)
    TestBed.tick()
    http.expectNone(`${apiBaseUrl}/mais365`)
    expect(plan.today()).toBeUndefined()
  })

  it("plays a day from its full copy, the one read-along follows", async () => {
    const plan = await create()
    await start(plan, find(plan, 1))
    expect(plan.active()?.readings[0].episode.verses).toEqual([[1, 58.4]])
    expect(plan.isActive(find(plan, 1))).toBe(true)
  })

  // Fairphone playtest: the open player left the days list one row.
  it("starts a day from the +365 page with the player tucked, as the reader's own leaves it", async () => {
    const plan = await create()
    player.collapsed.set(false)
    await start(plan, find(plan, 1))
    expect(player.collapsed()).toBe(false)
    player.onPlanPage.set(true)
    await start(plan, find(plan, 1))
    expect(player.collapsed()).toBe(true)
  })

  // Safari lets play() through only within the tap, not a request later.
  it("starts playing within the tap, before the full copy comes", async () => {
    const plan = await create()
    const started = plan.start(find(plan, 1))
    expect(player.toggle).toHaveBeenCalled()
    expect(player.current()?.url).toBe("dia1")
    http.expectOne(`${apiBaseUrl}/mais365/1`).flush(full(find(plan, 1)))
    await started
    TestBed.tick()
    // The reading adopted again, with its timings.
    expect(player.current()?.verses).toEqual([[1, 58.4]])
  })

  // On a slow link the full copy comes once the first reading is well under way.
  it("keeps where a reading was entered when the full copy comes late", async () => {
    const plan = await create()
    const day = find(plan, 1)
    const started = plan.start(day)
    TestBed.tick()
    const first = day.readings[0].episode
    play(first.start as number, (first.start as number) + 20)
    http.expectOne(`${apiBaseUrl}/mais365/1`).flush(full(day))
    await started
    TestBed.tick()
    play((first.start as number) + 20, (first.end as number) + 0.5)
    for (const { episode } of day.readings.slice(1)) {
      play(episode.start as number, (episode.end as number) + 0.5)
    }
    expect(plan.done()).toEqual([1])
  })

  // An introduction is all reflection, entered on the light copy already.
  it("tells Umami of a reflection once, when the full copy comes after it", async () => {
    const plan = await create()
    const intro = find(plan, 0)
    const started = plan.start(intro)
    TestBed.tick()
    http.expectOne(`${apiBaseUrl}/mais365/0`).flush(full(intro))
    await started
    TestBed.tick()
    const reflections = track.mock.calls.filter(
      ([name]) => name === "plan_reflection",
    )
    expect(reflections).toEqual([["plan_reflection", { day: 0 }]])
    // Already on the plan's page, where an introduction plays: no step.
    expect(navigate).not.toHaveBeenCalled()
  })

  // The reader may have gone elsewhere (back to /mais365, a cross-reference)
  // before the full copy came.
  it("doesn't take the reader back to the reading when the full copy comes", async () => {
    const plan = await create()
    const day = find(plan, 1)
    const started = plan.start(day)
    TestBed.tick()
    const before = navigate.mock.calls.length
    http.expectOne(`${apiBaseUrl}/mais365/1`).flush(full(day))
    await started
    TestBed.tick()
    expect(navigate).toHaveBeenCalledTimes(before)
    // Its timings are taken up all the same.
    expect(player.current()?.verses).toEqual([[1, 58.4]])
  })

  // Dia 7's Provérbios 1,8-19: the book opens at verse 8, not the top.
  it("opens a reading from part of a chapter at its first verse", async () => {
    const plan = await create()
    const day = find(plan, 3)
    const started = plan.start(day, 2)
    http.expectOne(`${apiBaseUrl}/mais365/3`).flush(full(day))
    await started
    TestBed.tick()
    expect(navigate).toHaveBeenCalledWith(["/", "pro", 1], {
      queryParams: { verseStart: 1, highlight: false },
    })
    expect(plan.query(day.readings[0])).toBeNull()
  })

  it("plays the listed copy when the full one can't be had", async () => {
    const plan = await create()
    const started = plan.start(find(plan, 1))
    http
      .expectOne(`${apiBaseUrl}/mais365/1`)
      .flush(null, { status: 500, statusText: "Server Error" })
    await started
    expect(plan.active()).toBe(find(plan, 1))
  })

  it("names a reading of part of a chapter by its verses", async () => {
    const plan = await create()
    expect(readingLabel(find(plan, 3).readings[2])).toBe("Provérbios 1,1-7")
    expect(readingLabel(find(plan, 3).readings[0])).toBe("Génesis 5")
  })

  it("starts with Dia 0, the introduction, and puts each introduction after its day", async () => {
    const plan = await create()
    expect(plan.today()?.day).toBe(0)
    expect(plan.today()?.title).toBe("Introdução à Criação do Mundo")
    expect(plan.days().map(({ day }) => day)).toEqual([0, 1, 3, 6.5])
  })

  it("makes today the first day not done, and remembers what is done", async () => {
    ;(await create()).markDone(0, true)
    TestBed.resetTestingModule()
    const plan = await create()
    expect(plan.today()?.day).toBe(1)
    plan.markDone(0, false)
    expect(plan.today()?.day).toBe(0)
  })

  // Owner (blind playtests): listening at Dia 67, a relaunch offered Dia 0.
  it("goes on where the reader left off, not at the first day unread", async () => {
    localStorage.setItem(
      "mais365Position",
      JSON.stringify({ 3: { day: 3, at: 120 } }),
    )
    const plan = await create()
    expect(plan.today()?.day).toBe(3)
    // Read since, earlier days still unread: the next one after it.
    plan.markDone(3, true)
    expect(plan.today()?.day).toBe(6.5)
    expect(plan.done()).toEqual([3])
  })

  it("starts afresh when what is stored is not a list of days", async () => {
    localStorage.setItem("mais365Done", "{}")
    expect((await create()).today()?.day).toBe(0)
    TestBed.resetTestingModule()
    localStorage.setItem("mais365Done", '[1, "x", null, 0]')
    expect((await create()).done()).toEqual([1, 0])
  })

  // A tab left open wrote its own list over the days read in another.
  it("keeps up with what another tab reads", async () => {
    const plan = await create()
    const today = localDay(new Date())
    localStorage.setItem("mais365Done", JSON.stringify([1, 2, 3]))
    localStorage.setItem(
      "mais365DoneOn",
      JSON.stringify({ 1: today, 2: today, 3: today }),
    )
    localStorage.setItem(
      "mais365Position",
      JSON.stringify({ day: 6.5, at: 400 }),
    )
    window.dispatchEvent(new StorageEvent("storage", { key: "mais365Done" }))
    window.dispatchEvent(new StorageEvent("storage", { key: "mais365DoneOn" }))
    window.dispatchEvent(
      new StorageEvent("storage", { key: "mais365Position" }),
    )
    expect(plan.resumeAt(find(plan, 6.5))?.seconds).toBe(400)
    plan.markDone(4, true)
    expect(JSON.parse(localStorage.getItem("mais365Done") ?? "[]")).toEqual([
      1, 2, 3, 4,
    ])
    expect(
      Object.keys(JSON.parse(localStorage.getItem("mais365DoneOn") ?? "{}")),
    ).toEqual(["1", "2", "3", "4"])
    // Storage cleared elsewhere (key null): nothing read is left over.
    localStorage.removeItem("mais365Done")
    localStorage.removeItem("mais365DoneOn")
    window.dispatchEvent(new StorageEvent("storage", { key: null }))
    expect(plan.done()).toEqual([])
  })

  // Its readings heard in two tabs: the second's write kept only its own.
  it("keeps the readings another tab heard", async () => {
    const plan = await create()
    const day = find(plan, 1)
    localStorage.setItem("mais365Progress", JSON.stringify({ 1: [0] }))
    window.dispatchEvent(
      new StorageEvent("storage", { key: "mais365Progress" }),
    )
    const started = plan.start(day, 1)
    http.expectOne(`${apiBaseUrl}/mais365/1`).flush(full(day))
    await started
    TestBed.tick()
    const second = day.readings[1].episode
    play(second.start as number, (second.end as number) + 0.5)
    expect(plan.heardOf(day)).toEqual([0, 1])
    expect(JSON.parse(localStorage.getItem("mais365Progress") ?? "{}")).toEqual(
      { 1: [0, 1] },
    )
  })

  it("starts a day from its first reading even when that reading is paused further on", async () => {
    player.seek = vi.fn()
    const plan = await create()
    const day = find(plan, 1)
    player.isCurrent.mockReturnValue(true)
    await start(plan, day)
    expect(player.seek).toHaveBeenCalledWith(day.readings[0].episode.start)
  })

  it("lets the day go, unmarked and still playing, when another stream is played", async () => {
    const plan = await create()
    const day = find(plan, 3)
    await start(plan, day)
    // A chapter of Dia 4, played by hand.
    player.current.set({
      day: 4,
      title: "Dia 4",
      url: "dia4",
      start: 0,
      end: 1404,
    })
    TestBed.tick()
    expect(plan.active()).toBeNull()
    expect(player.throughEpisode()).toBe(false)
    expect(player.pause).not.toHaveBeenCalled()
    at(1404)
    player.current.set(null)
    TestBed.tick()
    expect(plan.done()).toEqual([])
  })

  it("names the first reading of a day started while another was at its first", async () => {
    const plan = await create()
    await start(plan, find(plan, 1))
    expect(player.current()?.title).toBe("Génesis 1")
    await start(plan, find(plan, 3))
    expect(player.current()?.title).toBe("Génesis 5")
  })

  it("turns to each reading as the podcast reaches it", async () => {
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    expect(player.throughEpisode()).toBe(true)
    expect(lastCall(navigate)).toEqual([["/", "gen", 1]])

    at(day.readings[1].episode.start as number)
    expect(lastCall(navigate)).toEqual([["/", "gen", 2]])
    // The full copy's, timings and all.
    expect(player.current()).toEqual({
      ...plan.active()?.readings[1].episode,
      title: "Génesis 2",
    })
    expect(player.current()?.verses).toEqual([[1, 362.5]])

    at(day.readings[2].episode.start as number)
    expect(lastCall(navigate)).toEqual([["/", "psa", 19]])
    expect(plan.done()).toEqual([])
  })

  // Blind test: ⏭ in the reader's player, the reader elsewhere than the
  // reading's path, left the text behind with a toast to open the next one.
  it("turns the reader on ⏭ wherever it is", async () => {
    player.seek = vi.fn((seconds: number) => at(seconds))
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    router.url = "/jo/1"
    navigate.mockClear()
    plan.skip()
    expect(lastCall(navigate)[0]).toEqual(["/", "gen", 2])
    expect(toast.showOpen).not.toHaveBeenCalled()
  })

  it("skips to the next reading, and from the last to the reflection", async () => {
    player.seek = vi.fn((seconds: number) => at(seconds))
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    plan.skip()
    expect(player.seek).toHaveBeenLastCalledWith(day.readings[1].episode.start)
    expect(lastCall(navigate)).toEqual([["/", "gen", 2]])
    plan.skip()
    plan.skip()
    expect(player.seek).toHaveBeenLastCalledWith(day.reflection)
    expect(plan.stage()).toBe("reflection")
    expect(plan.next()).toBeNull()
    // Skipped through, not heard: not read.
    expect(plan.done()).toEqual([])

    expect(player.throughFrom()).toBe(day.reflection)
    plan.back()
    expect(player.throughFrom()).toBe(0)
    expect(lastCall(navigate)).toEqual([["/", "psa", 19]])
    plan.back()
    expect(lastCall(navigate)).toEqual([["/", "gen", 2]])
    plan.back()
    expect(lastCall(navigate)).toEqual([["/", "gen", 1]])
    expect(plan.previous()).toBeNull()
  })

  it("counts an unmarked day played from the top as a new pass, not one heard", async () => {
    player.seek = vi.fn((seconds: number) => at(seconds))
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    play(day.readings[0].episode.start as number, day.reflection + 4)
    expect(plan.done()).toEqual([1])
    plan.markDone(1, false)
    at(0)
    await start(plan, day)
    plan.skip()
    plan.skip()
    plan.skip()
    expect(plan.stage()).toBe("reflection")
    expect(plan.done()).toEqual([])
  })

  // Replacing the reading's entry left two of the plan's page: Back did nothing.
  it("steps back to the plan's page entry the day's reading was pushed from", async () => {
    let depth = 3
    const location = {
      getState: () => ({ appDepth: depth }),
      historyGo: vi.fn(),
    }
    TestBed.overrideProvider(Location, { useValue: location })
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    // The reading, pushed on top of the plan's page.
    depth = 4
    router.url = "/psa/19"
    navigate.mockClear()
    hearAll(day)
    at(day.reflection + 1)

    expect(location.historyGo).toHaveBeenCalledWith(-1)
    expect(navigate).not.toHaveBeenCalledWith(["/mais365"], {
      replaceUrl: true,
    })
  })

  // The row pushes its own entry: the day, turning there after, replaces it.
  it("steps back to the plan's page from a reading opened from its row", async () => {
    let depth = 3
    const location = {
      getState: () => ({ appDepth: depth }),
      historyGo: vi.fn(),
    }
    TestBed.overrideProvider(Location, { useValue: location })
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    plan.leavingForReading(day)
    depth = 4
    router.url = "/psa/19"
    hearAll(day)
    at(day.reflection + 1)

    expect(location.historyGo).toHaveBeenCalledWith(-1)
  })

  // Genesis played on over Matthew with no way back to it.
  it("offers the way back to the reading playing when the reader opens another chapter", async () => {
    const events = new Subject<unknown>()
    router.events = events
    try {
      const plan = await create()
      const day = find(plan, 1)
      await start(plan, day)
      const first = day.readings[0].episode
      at((first.start as number) + 10)
      router.url = "/gen/1"
      events.next(new NavigationEnd(1, "/gen/1", "/gen/1"))
      await Promise.resolve()
      expect(toast.showOpen).not.toHaveBeenCalled()

      router.url = "/mt/5"
      events.next(new NavigationEnd(2, "/mt/5", "/mt/5"))
      await Promise.resolve()
      expect(toast.showOpen).toHaveBeenCalledTimes(1)
      expect(lastCall(toast.showOpen)[0]).toBe("+365 · Agora: Génesis 1")
      // Once per departure: another chapter isn't offered again.
      router.url = "/mt/6"
      events.next(new NavigationEnd(3, "/mt/6", "/mt/6"))
      await Promise.resolve()
      expect(toast.showOpen).toHaveBeenCalledTimes(1)
      navigate.mockClear()
      lastCall(toast.showOpen)[2]()
      expect(navigate.mock.calls[0][0]).toEqual(["/", "gen", 1])
    } finally {
      router.events = undefined
    }
  })

  // Review: the next reading's «Agora» wiped a reference's way back and trail.
  it("offers the next stage only once a way back is gone", async () => {
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    at((day.readings[0].episode.start as number) + 10)
    router.url = "/mt/5"
    let later: () => void = () => {}
    toast.afterWayBack.mockImplementationOnce((action) => {
      later = action
    })
    at(day.reflection + 1)
    expect(toast.showOpen).not.toHaveBeenCalled()

    later()
    expect(lastCall(toast.showOpen)[0]).toBe("+365 · Agora: Reflexão")
  })

  // Review: the index and the book list have no player of their own.
  it.each(["/indice", "/indice/amor", "/livros"])(
    "offers the way back from %s too",
    async (path) => {
      const events = new Subject<unknown>()
      router.events = events
      try {
        const plan = await create()
        const day = find(plan, 1)
        await start(plan, day)
        at((day.readings[0].episode.start as number) + 10)
        router.url = path
        events.next(new NavigationEnd(1, path, path))
        await Promise.resolve()
        expect(toast.showOpen).toHaveBeenCalledTimes(1)
      } finally {
        router.events = undefined
      }
    },
  )

  // Review: a reference followed while a reading played lost its «Voltar».
  it("leaves a way back showing in place of the reading's offer", async () => {
    const events = new Subject<unknown>()
    router.events = events
    try {
      const plan = await create()
      const day = find(plan, 1)
      await start(plan, day)
      at((day.readings[0].episode.start as number) + 10)
      toast.wayBackShowing = true
      router.url = "/mt/5"
      events.next(new NavigationEnd(1, "/mt/5", "/mt/5"))
      await Promise.resolve()
      expect(toast.showOpen).not.toHaveBeenCalled()
      toast.wayBackShowing = false
      router.url = "/mt/6"
      events.next(new NavigationEnd(2, "/mt/6", "/mt/6"))
      await Promise.resolve()
      expect(toast.showOpen).toHaveBeenCalledTimes(1)
      // The way back taken down by the same navigation, by a watcher that
      // subscribed later (ToastService's): the offer still comes (review).
      toast.showOpen.mockClear()
      router.url = "/gen/1"
      events.next(new NavigationEnd(3, "/gen/1", "/gen/1"))
      await Promise.resolve()
      toast.wayBackShowing = true
      router.url = "/jo/1"
      events.next(new NavigationEnd(4, "/jo/1", "/jo/1"))
      toast.wayBackShowing = false
      await Promise.resolve()
      expect(toast.showOpen).toHaveBeenCalledTimes(1)
    } finally {
      router.events = undefined
      toast.wayBackShowing = false
    }
  })

  // A reading pushed from search kept the plan's old depth: the reflection
  // stepped back to search.
  it("replaces with the plan's page when the reading was pushed from elsewhere", async () => {
    let depth = 3
    const location = {
      getState: () => ({ appDepth: depth }),
      historyGo: vi.fn(),
    }
    TestBed.overrideProvider(Location, { useValue: location })
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    // The day started again from search, a page as deep as the plan's was.
    router.url = "/search"
    const again = plan.start(day, 0, "episode")
    http.expectOne(`${apiBaseUrl}/mais365/1`).flush(full(day))
    await again
    depth = 4
    router.url = "/psa/19"
    navigate.mockClear()
    hearAll(day)
    at(day.reflection + 1)

    expect(location.historyGo).not.toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledWith(["/mais365"], { replaceUrl: true })
  })

  // The last day's reading, opened before, counted as followed: the reader
  // who went to that chapter by hand was taken away from it.
  it("leaves a reader on a chapter the day before opened, once a day starts in its intro", async () => {
    const plan = await create()
    const day1 = find(plan, 1)
    await start(plan, day1)
    // The reader was turned to Génesis 1 for Dia 1, then ended it.
    router.url = "/gen/1"
    at((day1.readings[0].episode.start as number) + 1)
    plan.end()
    TestBed.tick()
    // Dia 3 from its intro, on the plan's page; then to Génesis 1 by hand.
    router.url = "/mais365"
    const day3 = find(plan, 3)
    const started = plan.start(day3, 0, "plan", true)
    http.expectOne(`${apiBaseUrl}/mais365/3`).flush(full(day3))
    await started
    router.url = "/gen/1"
    navigate.mockClear()
    at((day3.readings[0].episode.start as number) + 1)
    expect(navigate).not.toHaveBeenCalled()
    expect(toast.showOpen).toHaveBeenCalled()
  })

  /** Plays each reading from its start across its end, as listening does. */
  const hearAll = (day: PlanDay) => {
    for (const { episode } of day.readings) {
      play(episode.start as number, (episode.end as number) + 0.5)
    }
  }

  it("marks the day done at its reflection once every reading was heard, and goes to the plan's page", async () => {
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    // On the last reading: taken to the plan's page in its place, so Back
    // leaves the day rather than land on that reading under the reflection.
    router.url = "/psa/19"
    hearAll(day)
    at(day.reflection + 1)
    expect(plan.stage()).toBe("reflection")
    expect(plan.done()).toEqual([1])
    expect(lastCall(navigate)).toEqual([["/mais365"], { replaceUrl: true }])
    // The reflection's own span: play goes on from here, not a chapter's top.
    expect(player.current()?.start).toBe(day.reflection)
    expect(player.current()?.title).toBe("Reflexão: No princípio")
    // Back 10 s stays in it.
    expect(player.throughFrom()).toBe(day.reflection)
  })

  // A chapter's ⏮ onto its day's first reading told Umami "plan".
  it("tells Umami a day joined from an episode, at its first reading too", async () => {
    const plan = await create()
    const day = find(plan, 1)
    const started = plan.start(day, 0, "episode")
    http.expectOne(`${apiBaseUrl}/mais365/1`).flush(full(day))
    await started
    expect(track).toHaveBeenCalledWith("plan_day_start", {
      day: 1,
      at: 0,
      from: "episode",
    })
  })

  it("tells Umami how a day goes: started, its reflection, read by ear or by hand, left", async () => {
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    expect(track).toHaveBeenCalledWith("plan_day_start", {
      day: 1,
      at: 0,
      from: "plan",
    })
    hearAll(day)
    at(day.reflection + 1)
    expect(track).toHaveBeenCalledWith("plan_reflection", { day: 1 })
    expect(track).toHaveBeenCalledWith("plan_day_done", {
      day: 1,
      how: "heard",
    })
    plan.markDone(1, false)
    expect(track).toHaveBeenLastCalledWith("plan_day_done", {
      day: 1,
      how: "unmarked",
    })
    plan.markDone(3, true)
    expect(track).toHaveBeenLastCalledWith("plan_day_done", {
      day: 3,
      how: "marked",
    })

    await start(plan, find(plan, 3))
    at(100)
    plan.end()
    expect(track).toHaveBeenLastCalledWith("plan_day_end", { day: 3, stage: 0 })
  })

  it("tells Umami where a day stopped when its stream ends, and nothing once heard out", async () => {
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    at((day.readings[1].episode.start as number) + 1)
    // The stream failed (the player forgets it): stage() is null by now.
    player.current.set(null)
    TestBed.tick()
    expect(track).toHaveBeenLastCalledWith("plan_day_end", { day: 1, stage: 1 })

    track.mockClear()
    await start(plan, day)
    hearAll(day)
    at(day.reflection + 1)
    at(day.duration)
    player.current.set(null)
    TestBed.tick()
    expect(track).not.toHaveBeenCalledWith("plan_day_end", expect.anything())
  })

  // Another day started from the plan's page, the browser refusing to play
  // it: its end fell back on the day before's stage («reflection»), so went
  // untold.
  it("tells Umami a new day's end, not the day before's stage", async () => {
    const plan = await create()
    const first = find(plan, 1)
    await start(plan, first)
    hearAll(first)
    at(first.reflection + 1)

    track.mockClear()
    const third = find(plan, 3)
    const started = plan.start(third)
    // play() refused: the player forgets the stream before any of it plays.
    player.current.set(null)
    http.expectOne(`${apiBaseUrl}/mais365/3`).flush(full(third))
    await started
    TestBed.tick()
    expect(track).toHaveBeenLastCalledWith("plan_day_end", {
      day: 3,
      stage: null,
    })
  })

  it("has no days, rather than failing, while the list can't be had", async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PodcastPlayerService, useValue: player },
        { provide: Router, useValue: router },
        { provide: ToastService, useValue: toast },
        { provide: BookService, useValue: { findBookById: () => undefined } },
        { provide: AnalyticsService, useValue: { track } },
      ],
    })
    http = TestBed.inject(HttpTestingController)
    const plan = TestBed.inject(Mais365Service)
    plan.load()
    TestBed.tick()
    http
      .expectOne(`${apiBaseUrl}/mais365`)
      .flush("", { status: 500, statusText: "Server Error" })
    await TestBed.inject(ApplicationRef).whenStable()
    expect(plan.plan.error()).toBeTruthy()
    expect(plan.days()).toEqual([])
    expect(plan.today()).toBeUndefined()
  })

  describe("a reader gone to another chapter", () => {
    it("isn't taken to the next reading, but offered it", async () => {
      const plan = await create()
      const day = find(plan, 1)
      await start(plan, day)
      const [first, second] = day.readings.map((r) => r.episode)
      play(first.start as number, (first.start as number) + 10)
      // On the first reading: followed into the second, in place, so Back
      // leaves the day's chapters for the plan's page.
      router.url = "/gen/1"
      navigate.mockClear()
      play((first.end as number) - 2, (second.start as number) + 1)
      expect(lastCall(navigate)).toEqual([
        ["/", "gen", 2],
        { replaceUrl: true },
      ])

      // Gone to Êxodo 3 meanwhile: left there, the next reading offered.
      router.url = "/ex/3"
      navigate.mockClear()
      const third = day.readings[2].episode
      play((second.end as number) - 2, (third.start as number) + 1)
      expect(navigate).not.toHaveBeenCalled()
      expect(lastCall(toast.showOpen).slice(0, 2)).toEqual([
        "+365 · Agora: Salmo 19 (18)",
        "Abrir",
      ])
      lastCall(toast.showOpen)[2]()
      expect(lastCall(navigate)[0]).toEqual(["/", "psa", 19])

      // Nor taken to the plan's page for the reflection.
      router.url = "/ex/3"
      navigate.mockClear()
      play((third.end as number) - 2, day.reflection + 1)
      expect(navigate).not.toHaveBeenCalled()
      expect(lastCall(toast.showOpen)[0]).toBe("+365 · Agora: Reflexão")
    })
  })

  it("takes the way back to the plan down once the day ends", async () => {
    const plan = await create()
    await start(plan, find(plan, 1))
    toast.dismissReturnToPlan.mockClear()
    plan.end()
    expect(toast.dismissReturnToPlan).toHaveBeenCalled()
  })

  // Ester's addition A, stored as Ester 1,1-17: named and opened as printed.
  it("names and opens a reading as printed when the data says", async () => {
    const plan = await create()
    const reading = {
      bookId: "est",
      bookName: "Ester",
      chapter: 1,
      range: [1, 17] as [number, number],
      label: "Ester A",
      verseStart: "A1",
      episode: { day: 274, title: "Dia 274", url: "u", start: 0, end: 10 },
    }
    expect(readingLabel(reading)).toBe("Ester A")
    expect(plan.query(reading)).toEqual({ verseStart: "A1", highlight: false })
    expect(
      readingsSummary([
        reading,
        {
          ...reading,
          chapter: 2,
          range: undefined,
          label: undefined,
          verseStart: undefined,
        },
      ]),
    ).toBe("Ester A · Ester 2")
  })

  // The jingle between two readings: the next one's, not the last one
  // stuck at −0:00.
  it("moves on to the next reading once the one before has ended", async () => {
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    const [first, second] = day.readings.map((r) => r.episode)
    at((first.end as number) - 1)
    expect(plan.stage()).toBe(0)
    at((first.end as number) + 1)
    expect((first.end as number) + 1).toBeLessThan(second.start as number)
    expect(plan.stage()).toBe(1)
  })

  describe("checkpoints", () => {
    it("keeps the chapters heard through, and goes on from the next", async () => {
      const plan = await create()
      const day = find(plan, 1)
      await start(plan, day)
      const [first, second] = day.readings.map((r) => r.episode)
      play(first.start as number, (first.end as number) + 0.5)
      play(second.start as number, (second.start as number) + 30)
      plan.end()
      TestBed.tick()
      expect(plan.heardOf(day)).toEqual([0])
      expect(JSON.parse(localStorage.getItem("mais365Progress") ?? "")).toEqual(
        { 1: [0] },
      )
      // In the second chapter, to the second it was left at.
      expect(plan.resumeAt(day)).toEqual({
        at: 1,
        seconds: (second.start as number) + 30,
      })

      // Coming back: from the second chapter, the first still counting.
      player.toggle.mockClear()
      const resuming = plan.start(day, 1)
      http.expectOne(`${apiBaseUrl}/mais365/1`).flush(full(day))
      await resuming
      TestBed.tick()
      expect(lastCall(player.toggle)[0]).toEqual(second)
      play(second.start as number, (second.end as number) + 0.5)
      const third = day.readings[2].episode
      play(third.start as number, (third.end as number) + 0.5)
      expect(plan.stage()).toBe("reflection")
      expect(plan.done()).toEqual([1])
      // Read: nothing left to go on with, its chapters still ticked.
      expect(plan.heardOf(day)).toEqual([0, 1, 2])
      expect(plan.resumeAt(day)).toBeNull()
    })

    it("forgets them to start over", async () => {
      const plan = await create()
      const day = find(plan, 1)
      await start(plan, day)
      const first = day.readings[0].episode
      play(first.start as number, (first.end as number) + 0.5)
      const restarting = plan.restart(day)
      http.expectOne(`${apiBaseUrl}/mais365/1`).flush(full(day))
      await restarting
      expect(plan.heardOf(day)).toEqual([])
      expect(plan.resumeAt(day)).toBeNull()
      expect(player.position()).toBe(0)
    })

    // Hearing another day took the first one's ticks away.
    it("keeps each day's own, and reads the one-day form kept before", async () => {
      localStorage.setItem(
        "mais365Progress",
        JSON.stringify({ day: 3, heard: [0] }),
      )
      const plan = await create()
      expect(plan.heardOf(find(plan, 3))).toEqual([0])
      const day = find(plan, 1)
      await start(plan, day)
      const first = day.readings[0].episode
      play(first.start as number, (first.end as number) + 0.5)
      expect(plan.heardOf(day)).toEqual([0])
      expect(plan.heardOf(find(plan, 3))).toEqual([0])
    })

    // A reload sent the listener back to the reading's start, or the day's.
    describe("to the second", () => {
      // Blind test (offline): «Ouvir e ler» failed, yet the day became «HOJE».
      it("writes nothing for a day that never played", async () => {
        const plan = await create()
        const day = find(plan, 1)
        player.toggle.mockImplementationOnce((episode: ChapterEpisode) => {
          // The stream failed: loaded, never playing.
          player.current.set(episode)
        })
        await start(plan, day)
        at(day.readings[0].episode.start as number)
        expect(localStorage.getItem("mais365Position")).toBeNull()
        // Retest: the failure lets the day go, and that wrote its place.
        plan.end()
        document.dispatchEvent(new Event("visibilitychange"))
        expect(localStorage.getItem("mais365Position")).toBeNull()
        expect(plan.today()?.day).not.toBe(1)
      })

      // Playtest Dec 1: offline, ▶ said playing till the stream failed, and
      // its 0:00 made the day «HOJE».
      it("writes nothing for a day whose stream never came", async () => {
        const plan = await create()
        const day = find(plan, 1)
        player.toggle.mockImplementationOnce((episode: ChapterEpisode) => {
          // Tapped: playing, waiting on a stream that never comes.
          player.current.set(episode)
          player.playing.set(true)
          player.buffering.set(true)
        })
        await start(plan, day)
        player.buffering.set(false)
        player.playing.set(false)
        TestBed.tick()
        plan.end()
        document.dispatchEvent(new Event("visibilitychange"))
        expect(localStorage.getItem("mais365Position")).toBeNull()
        expect(plan.today()?.day).not.toBe(day.day)
      })

      it("writes the place down as it plays, and on pause", async () => {
        const plan = await create()
        const day = find(plan, 1)
        await start(plan, day)
        const first = day.readings[0].episode.start as number
        play(first, first + 25)
        const kept = () =>
          JSON.parse(localStorage.getItem("mais365Position") ?? "null")
        // Every 10 s heard, not every timeupdate.
        expect(kept()[1].at).toBeGreaterThanOrEqual(first + 15)
        expect(kept()[1].at).toBeLessThanOrEqual(first + 25)
        at(first + 27)
        player.playing.set(false)
        TestBed.tick()
        // With where the reading was entered: its start, here.
        expect(kept()).toEqual({
          1: { day: 1, at: first + 27, entered: first },
        })
      })

      // Review: left in the intro of a day whose first reading is untimed,
      // «Continuar» pointed at that reading and opened its chapter.
      it("points a day left in its intro at its first timed reading", async () => {
        localStorage.setItem(
          "mais365Position",
          JSON.stringify({ day: 1, at: 30 }),
        )
        const plan = await create()
        const day = find(plan, 1)
        const untimed: PlanDay = {
          ...day,
          readings: day.readings.map((r, i) =>
            i === 0
              ? { ...r, episode: { ...r.episode, start: null, end: null } }
              : r,
          ),
        }
        expect(untimed.readings[1].episode.start as number).toBeGreaterThan(30)
        expect(plan.resumeAt(untimed)).toEqual({ at: 1, seconds: 30 })
      })

      it("goes on from that second, in the reading it was in", async () => {
        localStorage.setItem(
          "mais365Position",
          JSON.stringify({ day: 1, at: 426 }),
        )
        // As the real player: a stream not held loads at the reading's start.
        player.toggle.mockImplementation((episode: ChapterEpisode) => {
          player.current.set(episode)
          player.position.set(episode.start ?? 0)
          player.playing.set(true)
        })
        player.seekLoading = vi.fn((at: number) => player.position.set(at))
        const plan = await create()
        const day = find(plan, 1)
        const [, second] = day.readings.map((r) => r.episode)
        expect(second.start as number).toBeLessThan(426)
        expect(plan.resumeAt(day)).toEqual({ at: 1, seconds: 426 })

        const resuming = plan.start(day, 1, "plan", false, 426)
        http.expectOne(`${apiBaseUrl}/mais365/1`).flush(full(day))
        await resuming
        expect(player.position()).toBe(426)
        expect(lastCall(player.toggle)[0]).toEqual(second)
      })

      // The reader was pushed to the last reading while the reflection played.
      it("goes on in the reflection on the plan's page when left there", async () => {
        localStorage.setItem(
          "mais365Position",
          JSON.stringify({ day: 1, at: 700 }),
        )
        player.seekLoading = vi.fn((at: number) => player.position.set(at))
        const plan = await create()
        const day = find(plan, 1)
        expect(plan.resumeAt(day)).toEqual({ at: 2, seconds: 700 })
        const resuming = plan.start(day, 2, "plan", false, 700)
        http.expectOne(`${apiBaseUrl}/mais365/1`).flush(full(day))
        await resuming
        TestBed.tick()
        expect(player.position()).toBe(700)
        expect(navigate).not.toHaveBeenCalled()
      })

      // Entered late on resuming, the reading never counted as heard.
      it("still reads the day when its reading is gone on with from where it was left", async () => {
        player.toggle.mockImplementation((episode: ChapterEpisode) => {
          player.current.set(episode)
          player.position.set(episode.start ?? 0)
          player.playing.set(true)
        })
        player.seekLoading = vi.fn((at: number) => player.position.set(at))
        const plan = await create()
        const day = find(plan, 1)
        await start(plan, day)
        const [first, second, third] = day.readings.map((r) => r.episode)
        play(first.start as number, (first.start as number) + 100)
        plan.end()
        TestBed.tick()
        const resume = plan.resumeAt(day)
        expect(resume?.seconds).toBe((first.start as number) + 100)

        const resuming = plan.start(
          day,
          resume?.at,
          "plan",
          false,
          resume?.seconds,
        )
        http.expectOne(`${apiBaseUrl}/mais365/1`).flush(full(day))
        await resuming
        TestBed.tick()
        play((first.start as number) + 100, (first.end as number) + 0.5)
        play(second.start as number, (second.end as number) + 0.5)
        play(third.start as number, (third.end as number) + 0.5)
        expect(plan.done()).toEqual([1])
      })

      it("goes back into the episode's intro when left there", async () => {
        localStorage.setItem(
          "mais365Position",
          JSON.stringify({ day: 1, at: 20 }),
        )
        player.toggle.mockImplementation((episode: ChapterEpisode) => {
          player.current.set(episode)
          player.position.set(episode.start ?? 0)
          player.playing.set(true)
        })
        player.seekLoading = vi.fn((at: number) => player.position.set(at))
        const plan = await create()
        const day = find(plan, 1)
        expect(plan.resumeAt(day)).toEqual({ at: 0, seconds: 20 })
        const resuming = plan.start(day, 0, "plan", false, 20)
        http.expectOne(`${apiBaseUrl}/mais365/1`).flush(full(day))
        await resuming
        expect(player.position()).toBe(20)
        expect(lastCall(player.toggle)[0].title).toBe("Introdução")
        // The intro stays on the plan's page.
        expect(navigate).not.toHaveBeenCalled()
      })

      // Dia 3 started for a moment took Dia 2's «Continuar em 6:42» away.
      it("keeps each day's own place", async () => {
        const plan = await create()
        const day1 = find(plan, 1)
        const day3 = find(plan, 3)
        await start(plan, day1)
        const first = day1.readings[0].episode.start as number
        play(first, first + 100)
        plan.end()
        TestBed.tick()
        await start(plan, day3)
        const third = day3.readings[0].episode.start as number
        play(third, third + 3)
        plan.end()
        TestBed.tick()
        expect(plan.resumeAt(day1)?.seconds).toBe(first + 100)
        expect(plan.resumeAt(day3)?.seconds).toBe(third + 3)
        // Over a reload too; a day read drops its own, not the other's.
        TestBed.resetTestingModule()
        const again = await create()
        again.markDone(3, true)
        expect(again.resumeAt(find(again, 1))?.seconds).toBe(first + 100)
        expect(
          Object.keys(
            JSON.parse(localStorage.getItem("mais365Position") ?? "{}"),
          ),
        ).toEqual(["1"])
      })

      it("forgets it once the day is read", async () => {
        localStorage.setItem(
          "mais365Position",
          JSON.stringify({ day: 1, at: 426 }),
        )
        const plan = await create()
        plan.markDone(1, true)
        expect(localStorage.getItem("mais365Position")).toBeNull()
        plan.markDone(1, false)
        expect(plan.resumeAt(find(plan, 1))).toBeNull()
      })

      it("forgets it to start over", async () => {
        localStorage.setItem(
          "mais365Position",
          JSON.stringify({ day: 1, at: 426 }),
        )
        const plan = await create()
        const restarting = plan.restart(find(plan, 1))
        http.expectOne(`${apiBaseUrl}/mais365/1`).flush(full(find(plan, 1)))
        await restarting
        TestBed.tick()
        expect(plan.resumeAt(find(plan, 1))).toBeNull()
      })
    })

    it("offers nothing to go on with before a chapter is heard", async () => {
      const plan = await create()
      expect(plan.resumeAt(find(plan, 1))).toBeNull()
    })
  })

  it("leaves a day unread when a reading was jumped over or landed in late", async () => {
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    const [first, second, third] = day.readings.map((r) => r.episode)
    at(first.start as number)
    at((first.end as number) - 1)
    at((first.end as number) + 0.5)
    // Scrubbed into the middle of the second: its end crossed, but not heard.
    at((second.start as number) + 60)
    at((second.end as number) - 1)
    at((second.end as number) + 0.5)
    at(third.start as number)
    at((third.end as number) - 1)
    at((third.end as number) + 0.5)
    expect(plan.stage()).toBe("reflection")
    expect(plan.done()).toEqual([])
  })

  // The page asleep (Android stops it ~60 s after Home), the apps' player
  // played on: what it played counts once the page wakes.
  it("counts the readings the apps' player played while the page slept", async () => {
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    const [first, ...rest] = day.readings.map((r) => r.episode)
    at(first.start as number)
    // Woken at the reflection, every reading played through meanwhile.
    player.woke.next({
      played: [
        {
          url: day.url,
          from: first.start as number,
          to: day.reflection + 30,
        },
      ],
      time: day.reflection + 30,
    })
    at(day.reflection + 30)
    expect(plan.stage()).toBe("reflection")
    expect(plan.done()).toEqual([1])
    expect(rest.length).toBeGreaterThan(0)
  })

  // Review: unlocked in the reflection, the stage was entered before the last
  // reading counted, and the day stayed unread.
  it("marks the day read when a wake counts its last reading in the reflection", async () => {
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    const [first] = day.readings.map((r) => r.episode)
    at(first.start as number)
    at(day.reflection + 30)
    expect(plan.done()).toEqual([])
    player.woke.next({
      played: [
        {
          url: day.url,
          from: first.start as number,
          to: day.reflection + 30,
        },
      ],
      time: day.reflection + 30,
    })
    expect(plan.done()).toEqual([1])
  })

  // Review: a wake in a day's first reading, «Terminar», then another day:
  // that day's first reading took the first's entry and never counted.
  it("enters the next day's first reading afresh after a wake in another's", async () => {
    const plan = await create()
    const one = find(plan, 1)
    await start(plan, one)
    const first = one.readings[0].episode.start as number
    // Joined 4 s in: past the next day's first reading's start (56.5) by
    // more than the 5 s a reading is heard "from its start" within.
    at(first + 4)
    player.woke.next({
      played: [{ url: one.url, from: first + 4, to: first + 6 }],
      time: first + 6,
    })
    at(first + 6)
    plan.end()

    const three = find(plan, 3)
    await start(plan, three)
    const reading = three.readings[0].episode
    play(reading.start as number, (reading.end as number) + 0.5)
    expect(plan.heardOf(three)).toContain(0)
  })

  // Review: +15 s after its start, then woken: the stretch from its start
  // re-entered it, and heard to its end it counted.
  it("doesn't count a reading skipped through before the page woke", async () => {
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    const [first, ...rest] = day.readings.map((r) => r.episode)
    const begin = first.start as number
    at(begin)
    player.woke.next({
      played: [
        { url: day.url, from: begin, to: begin + 10 },
        { url: day.url, from: begin + 25, to: begin + 40 },
      ],
      time: begin + 40,
    })
    at(begin + 40)
    play(begin + 40, (first.end as number) + 0.5)
    for (const episode of rest) {
      play(episode.start as number, (episode.end as number) + 0.5)
    }
    expect(plan.stage()).toBe("reflection")
    expect(plan.done()).toEqual([])
  })

  it("counts a reading begun asleep once heard to its end awake", async () => {
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    const [first, ...rest] = day.readings.map((r) => r.episode)
    at(first.start as number)
    const middle = ((first.start as number) + (first.end as number)) / 2
    // Woken half-way through the first: begun at its start, not yet heard.
    player.woke.next({
      played: [{ url: day.url, from: first.start as number, to: middle }],
      time: middle,
    })
    at(middle)
    play(middle, (first.end as number) + 0.5)
    for (const episode of rest) {
      play(episode.start as number, (episode.end as number) + 0.5)
    }
    expect(plan.stage()).toBe("reflection")
    expect(plan.done()).toEqual([1])
  })

  // A pause from the lock screen splits what the player recorded in two.
  it("counts a reading played asleep in two stretches split by a pause", async () => {
    const plan = await create()
    const day = find(plan, 1)
    const [first] = day.readings.map((r) => r.episode)
    const from = first.start as number
    const to = first.end as number
    const middle = (from + to) / 2
    expect(
      readingsHeardIn(day, [
        { url: day.url, from: middle, to: to + 1 },
        { url: day.url, from, to: middle },
      ]),
    ).toContain(0)
    // Not when something was skipped between them.
    expect(
      readingsHeardIn(day, [
        { url: day.url, from, to: middle },
        { url: day.url, from: middle + 20, to: to + 1 },
      ]),
    ).not.toContain(0)
  })

  // −15 s from the lock screen: the player records the replay as its own stretch.
  it("counts a reading played asleep with a rewind inside it", async () => {
    const plan = await create()
    const day = find(plan, 1)
    const [first] = day.readings.map((r) => r.episode)
    const from = first.start as number
    const to = first.end as number
    const middle = (from + to) / 2
    expect(
      readingsHeardIn(day, [
        { url: day.url, from, to: middle },
        { url: day.url, from: middle - 15, to: to + 1 },
      ]),
    ).toContain(0)
  })

  // Entered awake at its start, the page asleep half-way: the stretch played
  // begins where the page was, past the first words.
  it("counts a reading entered awake and heard out asleep", async () => {
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    const [first] = day.readings.map((r) => r.episode)
    const from = first.start as number
    const to = first.end as number
    const middle = (from + to) / 2
    play(from, middle)
    player.woke.next({
      played: [{ url: day.url, from: middle, to: to + 2 }],
      time: to + 2,
    })
    at(to + 2)
    expect(plan.heardOf(day)).toContain(0)
  })

  // Woken twice in one reading: the second waking's stretch starts where
  // the first left it.
  it("counts a reading split between two wakings", async () => {
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    const [first] = day.readings.map((r) => r.episode)
    const from = first.start as number
    const to = first.end as number
    const middle = (from + to) / 2
    at(from)
    player.woke.next({
      played: [{ url: day.url, from, to: middle }],
      time: middle,
    })
    at(middle)
    player.woke.next({
      played: [{ url: day.url, from: middle, to: to + 2 }],
      time: to + 2,
    })
    at(to + 2)
    expect(plan.heardOf(day)).toContain(0)
  })

  // Android run 3: Génesis 3 entered, ⏭ after 3 s, the page asleep later:
  // the stretch played after it counted it as heard, the day as read.
  it("doesn't count a reading left by ⏭ from what's played after it asleep", async () => {
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    const [first, second] = day.readings.map((r) => r.episode)
    at(first.start as number)
    at((first.start as number) + 3)
    // ⏭: to the next one's start, which is this one's end here.
    at(second.start as number)
    const from = second.start as number
    player.woke.next({
      played: [{ url: day.url, from, to: day.reflection + 30 }],
      time: day.reflection + 30,
    })
    at(day.reflection + 30)
    expect(plan.heardOf(day)).not.toContain(0)
    expect(plan.done()).toEqual([])
  })

  it("schedules a day's stages for the apps' player, titled as the reader names them", async () => {
    const plan = await create()
    const day = find(plan, 1)
    const schedule = planScheduleOf(day)
    const timed = day.readings.filter((r) => r.episode.start != null)
    expect(schedule.length).toBe(day.duration)
    expect(schedule.segments.map((s) => s.title)).toEqual([
      ...((timed[0].episode.start ?? 0) > 0 ? ["Introdução"] : []),
      ...timed.map(readingLabel),
      `Reflexão: ${day.title}`,
    ])
    // Back to back on the stream's clock; the last to its end.
    const segments = schedule.segments
    for (let i = 0; i < segments.length - 1; i++)
      expect(segments[i].end).toBe(segments[i + 1].start)
    expect(segments.at(-1)?.end).toBeUndefined()
    expect(segments.every((s) => s.artist === "+365 · Dia 1")).toBe(true)
    // The lock screen counts each stage as the card: a reading to its own end.
    for (const reading of timed) {
      const segment = segments.find((s) => s.start === reading.episode.start)
      expect(segment?.span).toBeCloseTo(
        (reading.episode.end as number) - (reading.episode.start as number),
      )
    }
    expect(segments.at(-1)?.span).toBeCloseTo(day.duration - day.reflection)
    // The artwork the apps draw for each stage (cover-art/SPEC.md §3.1).
    expect(segments.map((s) => s.art)).toEqual([
      ...((timed[0].episode.start ?? 0) > 0
        ? [
            {
              kind: "plan",
              day: 1,
              stage: "intro",
              title: "Introdução",
              subtitle: "A Bíblia inteira, um dia de cada vez.",
            },
          ]
        : []),
      ...timed.map((reading, index) => ({
        kind: "plan",
        day: 1,
        stage: "reading",
        title: readingLabel(reading),
        subtitle: `${index + 1}.ª de ${timed.length} leituras`,
      })),
      {
        kind: "plan",
        day: 1,
        stage: "reflection",
        title: "Reflexão",
        subtitle: day.theme,
      },
    ])
    expect(plan).toBeTruthy()
  })

  // Owner: only who is speaking, with what they do: «Leitura por» the reader,
  // «Reflexão de» the priest.
  it("puts who speaks in each stage on its artwork, none when unknown", async () => {
    const plan = await create()
    const day = find(plan, 1)
    const reader = { name: "Francisco Mendes", instagram: "francisco" }
    const priest = { name: "Padre João Moita" }
    const staged = (d: PlanDay) =>
      planScheduleOf(d).segments.map(
        (s) =>
          s.art as { stage: string; speakers?: unknown[]; credit?: string },
      )
    // With its closing prayer, past the reflection.
    const both = staged({
      ...day,
      speakers: [reader, priest],
      prayer: day.reflection + 60,
    })
    for (const art of both) {
      if (art.stage === "reading") {
        expect(art.speakers).toEqual([reader])
        expect(art.credit).toBe("Leitura por")
      }
      if (art.stage === "reflection") {
        expect(art.speakers).toEqual([priest])
        expect(art.credit).toBe("Reflexão de")
      }
      // Owner: «francisco makes the intros», and he prays.
      if (art.stage === "intro") {
        expect(art.speakers).toEqual([reader])
        expect(art.credit).toBe("Introdução de")
      }
      if (art.stage === "prayer") {
        expect(art.speakers).toEqual([reader])
        expect(art.credit).toBe("Oração de")
      }
    }
    expect(both.some((a) => a.stage === "reading")).toBe(true)
    expect(both.some((a) => a.stage === "reflection")).toBe(true)
    expect(both.some((a) => a.stage === "intro")).toBe(true)
    expect(both.some((a) => a.stage === "prayer")).toBe(true)
    const speakers = [reader]
    const arts = (d: PlanDay) =>
      planScheduleOf(d).segments.map((s) => s.art as { speakers?: unknown })
    // Else the readings' own episode speakers.
    const viaReading = arts({
      ...day,
      readings: day.readings.map((r) => ({
        ...r,
        episode: { ...r.episode, speakers },
      })),
    })
    expect(
      viaReading.every((a) => a.speakers?.toString() === speakers.toString()),
    ).toBe(true)
    expect(arts({ ...day, speakers: [] }).some((a) => "speakers" in a)).toBe(
      false,
    )
  })

  it("schedules an introduction as one segment, with the plan's tagline artwork", async () => {
    const plan = await create()
    for (const [number, day] of [
      [0, { day: 0 }],
      [6.5, {}],
    ] as const) {
      const intro = find(plan, number)
      expect(planScheduleOf(intro).segments).toEqual([
        expect.objectContaining({
          url: intro.url,
          start: 0,
          title: intro.title,
          art: {
            kind: "plan",
            ...day,
            stage: "intro",
            // Owner: Dia 0 is a whole episode, not «Introdução» to readings.
            title: intro.title,
            subtitle: "A Bíblia inteira, um dia de cada vez.",
          },
        }),
      ])
    }
    // All who speak in it, with no credit: it's not one part of a day.
    const people = [
      { name: "Francisco Mendes" },
      { name: "Padre Miguel Vasconcelos" },
      { name: "Padre Francisco Molho" },
    ]
    const [only] = planScheduleOf({
      ...find(plan, 0),
      speakers: people,
    }).segments
    expect(only.art).toEqual(expect.objectContaining({ speakers: people }))
    expect(only.art).not.toHaveProperty("credit")
  })

  it("hears a reading only played from near its start across its end", async () => {
    const plan = await create()
    const day = find(plan, 1)
    const [first] = day.readings.map((r) => r.episode)
    const from = first.start as number
    const to = first.end as number
    const heard = (played: { from: number; to: number }[]) =>
      readingsHeardIn(
        day,
        played.map((stretch) => ({ url: day.url, ...stretch })),
      ).includes(0)
    expect(heard([{ from, to }])).toBe(true)
    expect(heard([{ from: from + 4, to }])).toBe(true)
    // Begun past its first words, or left before its end: not heard.
    expect(heard([{ from: from + 10, to }])).toBe(false)
    expect(heard([{ from, to: to - 5 }])).toBe(false)
    // Another stream's, not the day's.
    expect(readingsHeardIn(day, [{ url: "other", from, to }]).includes(0)).toBe(
      false,
    )
    expect(plan).toBeTruthy()
  })

  it("leaves a day unread when a reading entered at its start was scrubbed through", async () => {
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    const [first, ...rest] = day.readings.map((r) => r.episode)
    // Entered at its start, then dragged to just before its end.
    at(first.start as number)
    at((first.end as number) - 1)
    at((first.end as number) + 0.5)
    for (const episode of rest) {
      play(episode.start as number, (episode.end as number) + 0.5)
    }
    expect(plan.stage()).toBe("reflection")
    expect(plan.done()).toEqual([])
  })

  // +15 s then back to the start: heard in full after, yet never counted.
  it("counts a reading skipped ahead in, then gone back to its start and heard", async () => {
    const plan = await create()
    const day = find(plan, 1)
    await start(plan, day)
    const [first, ...rest] = day.readings.map((r) => r.episode)
    at(first.start as number)
    at((first.start as number) + 10)
    at((first.start as number) + 25)
    at(first.start as number)
    play(first.start as number, (first.end as number) + 0.5)
    for (const episode of rest) {
      play(episode.start as number, (episode.end as number) + 0.5)
    }
    expect(plan.stage()).toBe("reflection")
    expect(plan.done()).toEqual([1])
  })

  // Owner: the closing prayer (the Magnificat) is a section of its own.
  it("makes the Magnificat a section of its own: ⏭ to it, ⏮ back, its own segment", async () => {
    player.seek = vi.fn((seconds: number) => at(seconds))
    const plan = await create()
    const listed = find(plan, 3)
    const prayer = listed.reflection + 120
    const withPrayer: PlanDay = { ...listed, prayer }
    const started = plan.start(withPrayer)
    http.expectOne(`${apiBaseUrl}/mais365/3`).flush(full(withPrayer))
    await started
    at(listed.reflection + 10)
    TestBed.tick()
    expect(plan.stage()).toBe("reflection")
    expect(plan.inPrayer()).toBe(false)
    expect(plan.next()).toBe("prayer")
    plan.skip()
    expect(player.seek).toHaveBeenLastCalledWith(prayer)
    // Review: no stage turns into the prayer, so no ⏭ is left to follow later.
    expect((plan as unknown as { stepped: boolean }).stepped).toBe(false)
    expect(plan.inPrayer()).toBe(true)
    expect(plan.next()).toBeNull()
    plan.back()
    expect(player.seek).toHaveBeenLastCalledWith(listed.reflection)
    const segments = planScheduleOf(withPrayer).segments
    expect(segments.at(-1)).toEqual(
      expect.objectContaining({
        start: prayer,
        title: "Magnificat",
        art: expect.objectContaining({ stage: "prayer", title: "Magnificat" }),
      }),
    )
    expect(segments.at(-2)?.end).toBe(prayer)
    // A day without it heard: no section.
    expect(planScheduleOf(listed).segments.at(-1)?.title).toContain("Reflexão")
  })

  // Owner: the lock screen's ⏮ ⏭ step through the day's parts.
  it("steps through the day's parts on the system player's ⏮ ⏭", async () => {
    player.seek = vi.fn((seconds: number) => at(seconds))
    const plan = await create()
    const day = find(plan, 3)
    const started = plan.start(day)
    http.expectOne(`${apiBaseUrl}/mais365/3`).flush(full(day))
    await started
    TestBed.tick()
    const [first, second] = day.readings.map((r) => r.episode)
    at((first.start as number) + 5)
    player.stepped.next(1)
    expect(player.seek).toHaveBeenLastCalledWith(second.start)
    player.stepped.next(-1)
    expect(player.seek).toHaveBeenLastCalledWith(first.start)
  })

  it("passes over a reading without timings in ⏮ ⏭ and the stage", async () => {
    player.seek = vi.fn((seconds: number) => at(seconds))
    const plan = await create()
    // Dia 3 with its second reading's heading never found.
    const untimed: PlanDay = {
      ...find(plan, 3),
      readings: find(plan, 3).readings.map((r, i) =>
        i === 1
          ? { ...r, episode: { ...r.episode, start: null, end: null } }
          : r,
      ),
    }
    const started = plan.start(untimed)
    http.expectOne(`${apiBaseUrl}/mais365/3`).flush(full(untimed))
    await started
    TestBed.tick()
    expect(plan.stage()).toBe(0)
    plan.skip()
    expect(player.seek).toHaveBeenLastCalledWith(492.1)
    expect(plan.stage()).toBe(2)
    plan.back()
    expect(player.seek).toHaveBeenLastCalledWith(56.5)
    expect(plan.stage()).toBe(0)
  })

  // In the half second before the first timed reading, the stage was the
  // untimed first one, and the reader turned to its chapter.
  it("never makes an untimed first reading the stage", async () => {
    const plan = await create()
    const untimed: PlanDay = {
      ...find(plan, 3),
      readings: find(plan, 3).readings.map((r, i) =>
        i === 0
          ? { ...r, episode: { ...r.episode, start: null, end: null } }
          : r,
      ),
    }
    const started = plan.start(untimed)
    http.expectOne(`${apiBaseUrl}/mais365/3`).flush(full(untimed))
    await started
    const second = untimed.readings[1].episode.start as number
    at(second - 0.3)
    TestBed.tick()
    expect(plan.stage()).toBe(1)
    at(second + 1)
    TestBed.tick()
    expect(plan.stage()).toBe(1)
  })

  it("plays an introduction where it is, done only once heard out", async () => {
    const plan = await create()
    const intro = find(plan, 0)
    await start(plan, intro)
    expect(plan.stage()).toBe("reflection")
    expect(plan.done()).toEqual([])
    // Named as itself for the system's player, not as a reflection.
    expect(player.current()?.title).toBe(intro.title)

    expect(player.mode()).toBe("audio")
    at(intro.duration)
    player.current.set(null) // the stream ended
    TestBed.tick()
    expect(plan.done()).toEqual([0])
    expect(plan.active()).toBeNull()
    expect(player.throughEpisode()).toBe(false)
    expect(player.mode()).toBe("scroll")
  })

  it("marks every part of a day for the lock screen's ⏮ ⏭", () => {
    const parts = planScheduleOf({
      day: 1,
      title: "No princípio",
      url: "https://example.test/1.mp3",
      reflection: 100,
      duration: 200,
      readings: [],
    } as unknown as PlanDay).segments
    expect(parts.every((part) => part.tracks)).toBe(true)
  })

  // Owner: Dia 0 and the specials have no readings, and ⏭ was dead there.
  it("goes on to the next day from a day with no readings", async () => {
    const plan = await create()
    await start(plan, find(plan, 0))
    expect(plan.next()).toBeNull()
    expect(plan.dayAfter()?.day).toBe(1)
    vi.spyOn(TestBed.inject(Router), "url", "get").mockReturnValue(
      "/mais365?dia=0",
    )
    const replace = vi.spyOn(TestBed.inject(Location), "replaceState")
    plan.skip()
    // Back from its reflection reopened Dia 0's card (review).
    expect(replace).toHaveBeenCalledWith("/mais365", "dia=1")
    const one = find(plan, 1)
    http.expectOne(`${apiBaseUrl}/mais365/1`).flush(full(one))
    await vi.waitFor(() => expect(plan.active()?.day).toBe(1))
    // A day with readings has its own next: no following day.
    expect(plan.dayAfter()).toBeNull()
  })

  it("plays an introduction left further on again from its top", async () => {
    const plan = await create()
    const intro = find(plan, 0)
    await start(plan, intro)
    at(300)
    plan.end()
    player.seek = vi.fn()
    player.isCurrent.mockReturnValue(true)
    player.playing.set(false)
    player.toggle.mockClear()
    await start(plan, intro)
    expect(player.seek).toHaveBeenCalledWith(0)
    expect(player.toggle).toHaveBeenCalledTimes(1)
  })

  // Review: ✕ in its last 5 s let the day go before the heard-out effect.
  it("marks an introduction ended in its last 5 s as heard", async () => {
    const plan = await create()
    const intro = find(plan, 0)
    await start(plan, intro)
    at(intro.duration - 3)
    plan.end()
    TestBed.tick()
    expect(plan.done()).toEqual([0])
    expect(plan.resumeAt(intro)).toBeNull()
  })

  it("leaves an introduction stopped early not done", async () => {
    const plan = await create()
    await start(plan, find(plan, 0))
    at(60)
    player.current.set(null) // the stream failed
    TestBed.tick()
    expect(plan.done()).toEqual([])
    expect(plan.active()).toBeNull()
  })

  describe("the days read in a row", () => {
    const on = (y: number, m: number, d: number) => new Date(y, m - 1, d, 21)

    it("counts back from today, or from yesterday while today is to come", () => {
      const read = ["2026-11-24", "2026-11-25", "2026-11-26"]
      expect(streakRun(read, on(2026, 11, 26)).length).toBe(3)
      expect(streakRun(read, on(2026, 11, 27)).length).toBe(3)
      // A day gone by without one: over.
      expect(streakRun(read, on(2026, 11, 28)).length).toBe(0)
      expect(
        streakRun(["2026-11-24", "2026-11-26"], on(2026, 11, 26)).length,
      ).toBe(1)
    })

    it("runs over a month's end and a year's", () => {
      const read = ["2026-12-30", "2026-12-31", "2027-01-01"]
      expect(streakRun(read, on(2027, 1, 1)).length).toBe(3)
    })

    // Days read before the streak came have no date: they don't count.
    it("dates each day as read, keeps the first date, and forgets it unmarked", async () => {
      localStorage.removeItem("mais365DoneOn")
      const plan = await create()
      plan.markDone(1, true)
      plan.markDone(2, true)
      const today = localDay(new Date())
      expect(plan.doneOn()).toEqual({ 1: today, 2: today })
      expect(plan.streak()).toBe(1)
      expect(JSON.parse(localStorage.getItem("mais365DoneOn") ?? "{}")).toEqual(
        { 1: today, 2: today },
      )
      localStorage.removeItem("mais365DoneOn")
    })

    describe("unmarking and the clock", () => {
      afterEach(() => {
        localStorage.removeItem("mais365DoneOn")
        localStorage.removeItem("mais365Done")
      })
      const readOn = (days: Record<number, string>) => {
        localStorage.setItem(
          "mais365Done",
          JSON.stringify(Object.keys(days).map(Number)),
        )
        localStorage.setItem("mais365DoneOn", JSON.stringify(days))
      }

      it("keeps a streak over a mis-tap: unmarking drops the day, marking it again restores its date", async () => {
        vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })
        vi.setSystemTime(new Date(2026, 10, 26, 10))
        readOn({ 1: "2026-11-23", 2: "2026-11-24", 3: "2026-11-25" })
        const plan = await create()
        expect(plan.streak()).toBe(3)
        plan.markDone(3, false)
        expect(plan.streak()).toBe(0)
        plan.markDone(3, true)
        expect(plan.doneOn()[3]).toBe("2026-11-25")
        expect(plan.streak()).toBe(3)
      })

      it("dates a day heard through after a mis-tap was unmarked as read today", async () => {
        vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })
        vi.setSystemTime(new Date(2026, 10, 26, 10))
        readOn({ 1: "2026-11-24", 2: "2026-11-25" })
        const plan = await create()
        plan.markDone(2, false)
        plan.markDone(2, true, "heard")
        expect(plan.doneOn()[2]).toBe("2026-11-26")
        // Heard again once done: its date stays.
        vi.setSystemTime(new Date(2026, 10, 27, 10))
        plan.markDone(2, true, "heard")
        expect(plan.doneOn()[2]).toBe("2026-11-26")
      })

      it("keeps the run over a midnight with nothing read, ends it at the second", async () => {
        vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })
        vi.setSystemTime(new Date(2026, 10, 26, 23, 59))
        readOn({ 1: "2026-11-25", 2: "2026-11-26" })
        const plan = await create()
        expect(plan.streak()).toBe(2)
        // Each new day lists the days again.
        const relisted = () => {
          TestBed.tick()
          for (const request of http.match(`${apiBaseUrl}/mais365`)) {
            request.flush({ days: PLAN })
          }
        }
        await vi.advanceTimersByTimeAsync(60_000)
        relisted()
        expect(plan.clockDay()).toBe("2026-11-27")
        expect(plan.streak()).toBe(2)
        await vi.advanceTimersByTimeAsync(24 * 3600_000)
        relisted()
        expect(plan.clockDay()).toBe("2026-11-28")
        expect(plan.streak()).toBe(0)
      })

      // An app kept open never listed the day published since.
      it("fetches the days again on a new day, keeping the list meanwhile", async () => {
        vi.useFakeTimers({ toFake: ["Date"] })
        vi.setSystemTime(new Date(2026, 10, 26, 10))
        const plan = await create()
        const listed = plan.days().length
        vi.setSystemTime(new Date(2026, 10, 27, 10))
        document.dispatchEvent(new Event("visibilitychange"))
        TestBed.tick()
        expect(plan.days().length).toBe(listed)
        const newer = { ...PLAN[2], day: 4, title: "Dia novo" }
        http
          .expectOne(`${apiBaseUrl}/mais365`)
          .flush({ days: [...PLAN, newer] })
        await TestBed.inject(ApplicationRef).whenStable()
        expect(plan.days().map((d) => d.day)).toContain(4)
      })

      it("keeps the last list when a new day's fetch fails", async () => {
        vi.useFakeTimers({ toFake: ["Date"] })
        vi.setSystemTime(new Date(2026, 10, 26, 10))
        const plan = await create()
        const listed = plan.days()
        vi.setSystemTime(new Date(2026, 10, 27, 10))
        document.dispatchEvent(new Event("visibilitychange"))
        TestBed.tick()
        http
          .expectOne(`${apiBaseUrl}/mais365`)
          .flush("", { status: 500, statusText: "Server Error" })
        await TestBed.inject(ApplicationRef).whenStable()
        expect(plan.plan.error()).toBeTruthy()
        expect(plan.days()).toEqual(listed)
        expect(plan.today()).toBeDefined()
      })

      it("recomputes when the app becomes visible again", async () => {
        vi.useFakeTimers({ toFake: ["Date"] })
        vi.setSystemTime(new Date(2026, 10, 26, 10))
        readOn({ 1: "2026-11-26" })
        const plan = await create()
        vi.setSystemTime(new Date(2026, 10, 28, 10))
        document.dispatchEvent(new Event("visibilitychange"))
        expect(plan.clockDay()).toBe("2026-11-28")
        expect(plan.streak()).toBe(0)
        TestBed.tick()
        http.expectOne(`${apiBaseUrl}/mais365`).flush({ days: PLAN })
      })
    })

    it("keeps the dates over a restart, and drops what isn't one", async () => {
      localStorage.setItem(
        "mais365DoneOn",
        JSON.stringify({ 1: "2026-11-25", 2: "yesterday", x: "2026-11-25" }),
      )
      const plan = await create()
      expect(plan.doneOn()).toEqual({ 1: "2026-11-25" })
      localStorage.removeItem("mais365DoneOn")
    })
  })

  describe("a streak's milestones", () => {
    const dated = (days: number) => {
      const out: Record<number, string> = {}
      localStorage.setItem(
        "mais365Done",
        JSON.stringify(Array.from({ length: days }, (_, i) => i + 1)),
      )
      for (let i = 0; i < days; i++) {
        const day = new Date()
        day.setDate(day.getDate() - i)
        out[i + 1] = localDay(day)
      }
      return out
    }
    afterEach(() => {
      localStorage.removeItem("mais365DoneOn")
      localStorage.removeItem("mais365Done")
      localStorage.removeItem("mais365Celebrated")
    })

    it("dates a run by its first day", () => {
      const read = ["2026-11-24", "2026-11-25", "2026-11-26"]
      expect(streakRun(read, new Date(2026, 10, 26, 21))).toEqual({
        length: 3,
        start: "2026-11-24",
      })
      expect(streakRun([], new Date(2026, 10, 26))).toEqual({
        length: 0,
        start: null,
      })
    })

    // Only a section finished today: those finished before get no dialog.
    it("calls a finished section once, and only on the day it was finished", async () => {
      const plan = await create()
      const [section] = planSections(plan.days()).filter((s) => s.name)
      const numbers = section.days.map((day) => day.day)
      const on = (date: string) =>
        Object.fromEntries(numbers.map((day) => [day, date]))
      plan.done.set(numbers)
      plan.doneOn.set(on("2000-01-01"))
      expect(plan.finished()).toBeNull()

      plan.doneOn.set(on(plan.clockDay()))
      expect(plan.finished()?.section).toBe(section.name)
      plan.celebrate(plan.finished()?.key ?? "")
      expect(plan.finished()).toBeNull()
      expect(track).toHaveBeenCalledWith("plan_section_done", {
        section: section.name,
      })
    })

    it("calls a section finished though its introduction is unmarked", async () => {
      const plan = await create()
      const [section] = planSections(plan.days()).filter((s) => s.name)
      const numbers = section.days
        .filter((day) => day.readings.length)
        .map((day) => day.day)
      expect(numbers.length).toBeLessThan(section.days.length)
      plan.done.set(numbers)
      plan.doneOn.set(
        Object.fromEntries(numbers.map((day) => [day, plan.clockDay()])),
      )
      expect(plan.finished()?.section).toBe(section.name)
    })

    // The plan grows daily: catching up with it is not finishing its section.
    it("holds the last section until the next one comes out", async () => {
      const plan = await create()
      const last = planSections(plan.days()).at(-1)
      const numbers = last?.days.map((day) => day.day) ?? []
      plan.done.set(numbers)
      plan.doneOn.set(
        Object.fromEntries(numbers.map((day) => [day, plan.clockDay()])),
      )
      expect(last?.name).toBeTruthy()
      expect(plan.finished()).toBeNull()
    })

    // Which is the day after, for a reader caught up.
    it("calls a section finished yesterday", async () => {
      const plan = await create()
      const [section] = planSections(plan.days()).filter((s) => s.name)
      const numbers = section.days.map((day) => day.day)
      const yesterday = new Date()
      yesterday.setDate(yesterday.getDate() - 1)
      plan.done.set(numbers)
      plan.doneOn.set(
        Object.fromEntries(numbers.map((day) => [day, localDay(yesterday)])),
      )
      expect(plan.finished()?.section).toBe(section.name)
    })

    // Review: two tabs each celebrated and tracked the same week.
    it("takes a milestone seen in another tab, not tracked again", async () => {
      localStorage.setItem("mais365DoneOn", JSON.stringify(dated(7)))
      const plan = await create()
      const key = plan.milestone()?.key ?? ""
      localStorage.setItem("mais365Celebrated", JSON.stringify([key]))
      window.dispatchEvent(
        new StorageEvent("storage", { key: "mais365Celebrated" }),
      )
      expect(plan.milestone()).toBeNull()
      plan.celebrate(key)
      expect(track).not.toHaveBeenCalledWith(
        "plan_streak_milestone",
        expect.anything(),
      )
    })

    it("calls a milestone once, then not again for the same run", async () => {
      localStorage.setItem("mais365DoneOn", JSON.stringify(dated(7)))
      const plan = await create()
      expect(plan.milestone()?.days).toBe(7)
      plan.celebrate(plan.milestone()?.key ?? "")
      expect(plan.milestone()).toBeNull()
      expect(track).toHaveBeenCalledWith("plan_streak_milestone", { days: 7 })
      // Kept over a restart.
      TestBed.resetTestingModule()
      const again = await create()
      expect(again.milestone()).toBeNull()
    })

    it("calls nothing between milestones", async () => {
      localStorage.setItem("mais365DoneOn", JSON.stringify(dated(8)))
      expect((await create()).milestone()).toBeNull()
    })
  })

  // The reminder asks whether today was read: a day unmarked keeps its date
  // for the streak, but isn't read.
  it("gives the latest date among the days still read", async () => {
    localStorage.setItem(
      "mais365DoneOn",
      JSON.stringify({ 1: "2026-11-20", 2: "2026-11-25" }),
    )
    localStorage.setItem("mais365Done", JSON.stringify([1, 2]))
    const plan = await create()
    expect(plan.lastReadOn()).toBe("2026-11-25")
    plan.markDone(2, false)
    expect(plan.lastReadOn()).toBe("2026-11-20")
    plan.markDone(1, false)
    expect(plan.lastReadOn()).toBeNull()
    localStorage.removeItem("mais365DoneOn")
    localStorage.removeItem("mais365Done")
  })

  // Episodes open with the podcast's welcome: heard first from «Ouvir e
  // ler», with a way past it.
  describe("the episode's intro", () => {
    const startWithIntro = async (plan: Mais365Service, day: PlanDay) => {
      const started = plan.start(day, 0, "plan", true)
      http.expectOne(`${apiBaseUrl}/mais365/${day.day}`).flush(full(day))
      await started
      TestBed.tick()
    }

    it("plays from the episode's start on the plan's page, the reading opened once it begins", async () => {
      const plan = await create()
      const day = find(plan, 1)
      navigate.mockClear()
      await startWithIntro(plan, day)
      const first = day.readings[0].episode
      expect(player.position()).toBe(0)
      // Up to the first reading, named as the intro.
      expect(lastCall(player.toggle)[0]).toEqual({
        ...first,
        start: 0,
        end: first.start,
        title: "Introdução",
      })
      expect(plan.stage()).toBeNull()
      expect(plan.introUntil()).toBe(first.start)
      // Heard where it was started, as the reflection: no chapter yet.
      expect(navigate).not.toHaveBeenCalled()
      // ⏭ goes past it to the first reading, which opens.
      player.seek = vi.fn((seconds: number) => at(seconds))
      plan.skip()
      expect(player.seek).toHaveBeenCalledWith(first.start)
      expect(plan.stage()).toBe(0)
      expect(plan.introUntil()).toBeNull()
      expect(navigate).toHaveBeenCalledTimes(1)
    })

    // Owner: left the plan's page in the intro for the reading's own page
    // (its link in the day's list); «Agora: Génesis 1» came on Génesis 1.
    it("offers no way to the first reading to a reader already on it", async () => {
      const plan = await create()
      const day = find(plan, 1)
      await startWithIntro(plan, day)
      router.url = "/gen/1"
      at((day.readings[0].episode.start as number) + 1)
      expect(plan.stage()).toBe(0)
      expect(toast.showOpen).not.toHaveBeenCalled()
      // Followed from there: the next reading turns the reader in place.
      navigate.mockClear()
      at((day.readings[1].episode.start as number) + 1)
      expect(navigate.mock.calls[0]).toEqual([
        ["/", "gen", 2],
        { replaceUrl: true },
      ])
    })

    it("plays the intro again from the top after «Terminar»", async () => {
      const plan = await create()
      const day = find(plan, 1)
      await startWithIntro(plan, day)
      at(30)
      plan.end()
      const intro = { ...day.readings[0].episode, start: 0 }
      player.seek = vi.fn()
      player.isCurrent.mockImplementation(
        (e: ChapterEpisode) => e.url === intro.url && e.start === intro.start,
      )
      player.playing.set(false)
      await startWithIntro(plan, day)
      expect(player.seek).toHaveBeenCalledWith(0)
    })

    it("starts at the reading itself otherwise (⏮ ⏭, a chapter's episode)", async () => {
      const plan = await create()
      const day = find(plan, 1)
      await start(plan, day)
      expect(plan.introUntil()).toBeNull()
      expect(player.position()).toBe(day.readings[0].episode.start)
    })
  })
})
