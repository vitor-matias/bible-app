import { provideHttpClient } from "@angular/common/http"
import {
  HttpTestingController,
  provideHttpClientTesting,
} from "@angular/common/http/testing"
import { ChangeDetectorRef } from "@angular/core"
import { ComponentFixture, TestBed } from "@angular/core/testing"
import { MatButtonModule } from "@angular/material/button"
import { MatIconModule } from "@angular/material/icon"
import { Subject } from "rxjs"
import type { Mock } from "vitest"
import { apiBaseUrl } from "../../config"
import { AnalyticsService } from "../../services/analytics.service"
import { AutoScrollService } from "../../services/auto-scroll.service"
import { Mais365Service } from "../../services/mais365.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import type { NativeChromeAction } from "../../services/native-chrome.types"
import { PodcastPlayerService } from "../../services/podcast-player.service"
import { PreferencesService } from "../../services/preferences.service"
import { ToastService } from "../../services/toast.service"
import { createSpyObj, lastCall, type SpyObj } from "../../testing/spy-obj"
import { STICKY_AUDIO_SHOWN } from "../../tokens"
import { AutoScrollControlsComponent } from "./auto-scroll-controls.component"

/** A page with a screenful of text below: half way through, not at its end. */
function scrollablePage(): HTMLElement {
  const page = document.createElement("div")
  Object.defineProperties(page, {
    scrollHeight: { value: 1000, configurable: true },
    clientHeight: { value: 500, configurable: true },
    scrollTop: { value: 0, writable: true, configurable: true },
  })
  return page
}

describe("AutoScrollControlsComponent", () => {
  let component: AutoScrollControlsComponent
  let fixture: ComponentFixture<AutoScrollControlsComponent>

  let autoScrollServiceSpy: SpyObj<AutoScrollService>
  let preferencesServiceSpy: SpyObj<PreferencesService>
  let analyticsServiceSpy: SpyObj<AnalyticsService>

  beforeEach(async () => {
    autoScrollServiceSpy = createSpyObj("AutoScrollService", [
      "start",
      "stop",
      "updateAutoScrollSpeed",
      "getAutoScrollSpeedLabel",
      "getAutoScrollSpeedSpokenLabel",
    ])
    // Mock getters which can't be spied directly using createSpyObj on properties
    Object.defineProperty(autoScrollServiceSpy, "autoScrollEnabled", {
      get: () => false,
      configurable: true,
    })
    Object.defineProperty(autoScrollServiceSpy, "autoScrollLinesPerSecond", {
      get: () => 1,
      configurable: true,
    })
    Object.defineProperty(autoScrollServiceSpy, "AUTO_SCROLL_STEP", {
      get: () => 0.5,
    })
    Object.defineProperty(autoScrollServiceSpy, "MIN_AUTO_SCROLL_LPS", {
      get: () => 0.25,
    })
    Object.defineProperty(autoScrollServiceSpy, "MAX_AUTO_SCROLL_LPS", {
      get: () => 3,
    })

    preferencesServiceSpy = createSpyObj("PreferencesService", [
      "setAutoScrollSpeed",
    ])
    analyticsServiceSpy = createSpyObj("AnalyticsService", ["track"])
    analyticsServiceSpy.track.mockResolvedValue(undefined)

    await TestBed.configureTestingModule({
      imports: [AutoScrollControlsComponent, MatButtonModule, MatIconModule],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AutoScrollService, useValue: autoScrollServiceSpy },
        { provide: PreferencesService, useValue: preferencesServiceSpy },
        { provide: AnalyticsService, useValue: analyticsServiceSpy },
      ],
    }).compileComponents()

    fixture = TestBed.createComponent(AutoScrollControlsComponent)
    component = fixture.componentInstance
    fixture.detectChanges()
  })

  it("should create", () => {
    expect(component).toBeTruthy()
  })

  // Owner (Dec 2026): «Sincronizar» hidden for now, even for a chapter with
  // verse timings.
  it("doesn't offer the audio lock by default", async () => {
    fixture.componentRef.setInput("bookId", "gen")
    fixture.componentRef.setInput("chapter", 30)
    fixture.componentRef.setInput("bookName", "Génesis")
    fixture.detectChanges()
    TestBed.inject(HttpTestingController)
      .expectOne(`${apiBaseUrl}/audio/gen/30`)
      .flush({
        episodes: [
          {
            day: 15,
            title: "Dia 15",
            url: "https://anchor.fm/s/x/15.m4a",
            start: 60,
            end: 300,
            verses: [
              [1, 62],
              [2, 70],
            ],
          },
        ],
      })
    await fixture.whenStable()
    const offered = (component as unknown as { stickyOffered: () => boolean })
      .stickyOffered
    expect(offered()).toBe(false)
  })

  // In landscape, Android's 3-button navigation bar covered the + button.
  it("keeps clear of a side system bar on a wide screen", () => {
    // The specs run in the test runner's frame: its width is the viewport the media
    // queries see.
    const frame = window.frameElement as HTMLElement | null
    expect(frame, "the specs run in a frame").toBeTruthy()
    const width = frame?.style.width ?? ""
    if (frame) frame.style.width = "945px"
    const host = fixture.nativeElement as HTMLElement
    const controls = host.querySelector(".auto-scroll-controls") as HTMLElement
    const right = (inset: string) => {
      host.style.setProperty("--app-inset-right", inset)
      return controls.getBoundingClientRect().right
    }

    try {
      expect(right("0px") - right("40px")).toBeCloseTo(40, 0)
    } finally {
      if (frame) frame.style.width = width
    }
  })

  it("should stop scroll on destroy", () => {
    component.ngOnDestroy()
    expect(autoScrollServiceSpy.stop).toHaveBeenCalled()
  })

  describe("toggleAutoScroll", () => {
    it("should start scroll if currently disabled and elements are provided", () => {
      Object.defineProperty(autoScrollServiceSpy, "autoScrollEnabled", {
        get: () => false,
        configurable: true,
      })
      const mockScrollEl = scrollablePage()
      const mockLineHeightEl = document.createElement("div")

      fixture.componentRef.setInput("scrollElement", mockScrollEl)
      fixture.componentRef.setInput("lineHeightElement", mockLineHeightEl)

      component.toggleAutoScroll()

      expect(autoScrollServiceSpy.start).toHaveBeenCalledWith({
        scrollElement: mockScrollEl,
        lineHeightElement: mockLineHeightEl,
        onStop: expect.any(Function),
      })
    })

    it("should NOT start scroll if elements are missing", () => {
      Object.defineProperty(autoScrollServiceSpy, "autoScrollEnabled", {
        get: () => false,
        configurable: true,
      })

      fixture.componentRef.setInput("scrollElement", undefined)
      fixture.componentRef.setInput("lineHeightElement", undefined)

      component.toggleAutoScroll()

      expect(autoScrollServiceSpy.start).not.toHaveBeenCalled()
    })

    it("should stop scroll if currently enabled", () => {
      Object.defineProperty(autoScrollServiceSpy, "autoScrollEnabled", {
        get: () => true,
        configurable: true,
      })

      component.toggleAutoScroll()

      expect(autoScrollServiceSpy.stop).toHaveBeenCalled()
    })

    it("should trigger CDR markForCheck through safeMarkForCheck on onStop callback", () => {
      Object.defineProperty(autoScrollServiceSpy, "autoScrollEnabled", {
        get: () => false,
        configurable: true,
      })
      fixture.componentRef.setInput("scrollElement", scrollablePage())
      fixture.componentRef.setInput(
        "lineHeightElement",
        document.createElement("div"),
      )

      // We want to capture the onStop callback passed to start()
      let stopCallback: (() => void) | undefined
      autoScrollServiceSpy.start.mockImplementation((config) => {
        stopCallback = config.onStop
      })

      component.toggleAutoScroll()
      expect(stopCallback).toBeDefined()

      // Should not throw when called
      expect(() => stopCallback?.()).not.toThrow()
    })
  })

  describe("speed controls", () => {
    it("should increase speed", () => {
      autoScrollServiceSpy.updateAutoScrollSpeed.mockReturnValue(1.5)

      component.increaseAutoScrollSpeed()

      expect(autoScrollServiceSpy.updateAutoScrollSpeed).toHaveBeenCalledWith(
        0.5,
      )
      expect(preferencesServiceSpy.setAutoScrollSpeed).toHaveBeenCalledWith(1.5)
    })

    it("should decrease speed", () => {
      autoScrollServiceSpy.updateAutoScrollSpeed.mockReturnValue(0.5)

      component.decreaseAutoScrollSpeed()

      expect(autoScrollServiceSpy.updateAutoScrollSpeed).toHaveBeenCalledWith(
        -0.5,
      )
      expect(preferencesServiceSpy.setAutoScrollSpeed).toHaveBeenCalledWith(0.5)
    })

    // The service keeps four decimals: the slowest, 1/6, is 0.1667, a hair
    // above it, and − stayed enabled there while + did at the fastest.
    it("disables − at the slowest speed as stored, and + at the fastest", () => {
      const host = fixture.nativeElement as HTMLElement
      const button = (label: string) =>
        host.querySelector(
          `button[aria-label="${label} velocidade do deslocamento automático"]`,
        ) as HTMLButtonElement
      const at = (speed: number) => {
        Object.defineProperty(
          autoScrollServiceSpy,
          "autoScrollLinesPerSecond",
          {
            get: () => speed,
            configurable: true,
          },
        )
        fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck()
        fixture.detectChanges()
      }

      at(0.25004)
      expect(button("Diminuir").disabled).toBe(true)
      expect(button("Aumentar").disabled).toBe(false)

      at(2.99996)
      expect(button("Diminuir").disabled).toBe(false)
      expect(button("Aumentar").disabled).toBe(true)
    })
  })

  describe("getters", () => {
    it("should surface autoScrollEnabled", () => {
      Object.defineProperty(autoScrollServiceSpy, "autoScrollEnabled", {
        get: () => true,
        configurable: true,
      })
      expect(component.autoScrollEnabled).toBe(true)
    })

    it("should surface autoScrollLinesPerSecond", () => {
      Object.defineProperty(autoScrollServiceSpy, "autoScrollLinesPerSecond", {
        get: () => 2.5,
        configurable: true,
      })
      expect(component.autoScrollLinesPerSecond).toBe(2.5)
    })

    it("should surface MIN_AUTO_SCROLL_LPS", () => {
      expect(component.MIN_AUTO_SCROLL_LPS).toBe(0.25)
    })

    it("should surface MAX_AUTO_SCROLL_LPS", () => {
      expect(component.MAX_AUTO_SCROLL_LPS).toBe(3)
    })

    it("should delegate array label generation to service", () => {
      autoScrollServiceSpy.getAutoScrollSpeedLabel.mockReturnValue("Normal")
      Object.defineProperty(autoScrollServiceSpy, "autoScrollLinesPerSecond", {
        get: () => 1,
        configurable: true,
      })

      expect(component.autoScrollSpeedLabel).toBe("Normal")
      expect(autoScrollServiceSpy.getAutoScrollSpeedLabel).toHaveBeenCalledWith(
        1,
      )
    })
  })
})

describe("AutoScrollControlsComponent in the iOS app", () => {
  let fixture: ComponentFixture<AutoScrollControlsComponent>
  let actions: Subject<NativeChromeAction>
  let nativeChrome: {
    enabled: boolean
    actions$: Subject<NativeChromeAction>
    setAutoScroll: Mock
    setPodcast: Mock
    releasePodcast: Mock
    setMedia: Mock
    holdBars: Mock
    playerAtSide: () => boolean
  }
  let autoScroll: SpyObj<AutoScrollService>
  let playing: boolean
  let speed: number
  let page: HTMLElement
  /** What the controls' ResizeObserver watches, and a reflow it sees. */
  let observed: Element[]
  let resized: () => void
  const realResizeObserver = globalThis.ResizeObserver

  beforeEach(async () => {
    observed = []
    resized = () => {}
    globalThis.ResizeObserver = class {
      constructor(callback: ResizeObserverCallback) {
        resized = () => callback([], this as unknown as ResizeObserver)
      }

      observe(target: Element): void {
        observed.push(target)
      }

      unobserve(): void {}

      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    actions = new Subject()
    nativeChrome = {
      enabled: true,
      actions$: actions,
      setAutoScroll: vi.fn().mockName("setAutoScroll"),
      setPodcast: vi.fn().mockName("setPodcast"),
      releasePodcast: vi.fn().mockName("releasePodcast"),
      setMedia: vi.fn().mockName("setMedia"),
      holdBars: vi.fn().mockName("holdBars"),
      playerAtSide: () => false,
    }
    playing = false
    speed = 1
    autoScroll = createSpyObj("AutoScrollService", [
      "start",
      "stop",
      "updateAutoScrollSpeed",
      "getAutoScrollSpeedLabel",
      "getAutoScrollSpeedSpokenLabel",
    ])
    Object.defineProperties(autoScroll, {
      autoScrollEnabled: { get: () => playing },
      autoScrollLinesPerSecond: { get: () => speed },
      AUTO_SCROLL_STEP: { get: () => 0.25 },
      MIN_AUTO_SCROLL_LPS: { get: () => 0.25 },
      MAX_AUTO_SCROLL_LPS: { get: () => 4 },
    })
    autoScroll.getAutoScrollSpeedLabel.mockImplementation((value) =>
      String(value),
    )
    autoScroll.getAutoScrollSpeedSpokenLabel.mockImplementation(
      (value) => `${value} por extenso`,
    )
    autoScroll.start.mockImplementation(() => {
      playing = true
    })
    autoScroll.updateAutoScrollSpeed.mockImplementation((delta) => {
      speed += delta
      return speed
    })
    const analytics = createSpyObj("AnalyticsService", ["track"])
    analytics.track.mockResolvedValue(undefined)

    await TestBed.configureTestingModule({
      imports: [AutoScrollControlsComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: NativeChromeService, useValue: nativeChrome },
        { provide: AutoScrollService, useValue: autoScroll },
        { provide: STICKY_AUDIO_SHOWN, useValue: true },
        {
          provide: PreferencesService,
          useValue: {
            setAutoScrollSpeed: vi.fn(),
          },
        },
        { provide: AnalyticsService, useValue: analytics },
      ],
    }).compileComponents()

    fixture = TestBed.createComponent(AutoScrollControlsComponent)
    page = scrollablePage()
    fixture.componentRef.setInput("scrollElement", page)
    fixture.componentRef.setInput(
      "lineHeightElement",
      document.createElement("div"),
    )
    fixture.detectChanges()
  })

  afterEach(() => {
    globalThis.ResizeObserver = realResizeObserver
  })

  const lastState = () => lastCall(vi.mocked(nativeChrome.setAutoScroll))[0]

  const lastPodcast = () => lastCall(vi.mocked(nativeChrome.setPodcast))[0]
  /** Génesis 30, which +365 reads from 60 s to 300 s in. */
  const withEpisode = async (verses?: [number, number][]) => {
    fixture.componentRef.setInput("bookId", "gen")
    fixture.componentRef.setInput("chapter", 30)
    fixture.componentRef.setInput("bookName", "Génesis")
    fixture.detectChanges()
    TestBed.inject(HttpTestingController)
      .expectOne(`${apiBaseUrl}/audio/gen/30`)
      .flush({
        episodes: [
          {
            day: 15,
            title: "Dia 15",
            url: "https://anchor.fm/s/x/15.m4a",
            start: 60,
            end: 300,
            verses,
          },
        ],
      })
    await fixture.whenStable()
    fixture.detectChanges()
  }

  // A +365 day mounts the control in pages too; let go, it plays nothing there.
  it("shows no auto-scroll in pages", () => {
    fixture.componentRef.setInput("paged", true)
    fixture.detectChanges()
    TestBed.tick()
    expect(lastState()).toBeNull()
  })

  // Owner (Android tablet): in pages a chapter's player couldn't be opened.
  // Pages make it the +365 player (audioMode), with ✕ to put it away.
  it("shows a chapter's player in pages, which ✕ can put away", async () => {
    await withEpisode()
    fixture.componentRef.setInput("paged", true)
    fixture.detectChanges()
    TestBed.tick()
    expect(lastPodcast()).not.toBeNull()
    expect(lastPodcast()?.canClose).toBe(true)
    expect(lastState()).toBeNull()
  })

  // Owner (Android): turning a chapter in pages, the card went and came
  // back while the next chapter's audio was looked up.
  it("keeps the player in pages while the next chapter's audio is looked up", async () => {
    await withEpisode()
    fixture.componentRef.setInput("paged", true)
    fixture.detectChanges()
    TestBed.tick()
    expect(lastPodcast()).not.toBeNull()
    vi.mocked(nativeChrome.setPodcast).mockClear()
    fixture.componentRef.setInput("chapter", 31)
    fixture.detectChanges()
    TestBed.tick()
    // Asked, not yet answered: never cleared meanwhile.
    expect(nativeChrome.setPodcast).not.toHaveBeenCalledWith(null)
    TestBed.inject(HttpTestingController)
      .expectOne(`${apiBaseUrl}/audio/gen/31`)
      .flush({ episodes: [] })
  })

  it("shows no player in pages on a chapter +365 doesn't read", async () => {
    fixture.componentRef.setInput("bookId", "gen")
    fixture.componentRef.setInput("chapter", 30)
    fixture.componentRef.setInput("paged", true)
    fixture.detectChanges()
    TestBed.inject(HttpTestingController)
      .expectOne(`${apiBaseUrl}/audio/gen/30`)
      .flush({ episodes: [] })
    await fixture.whenStable()
    TestBed.tick()
    expect(lastPodcast()).toBeNull()
    expect(lastState()).toBeNull()
  })

  // Review: a paused day left auto-scroll over the pages of a chapter it
  // doesn't read, with no episode of its own.
  it("shows no auto-scroll in pages while a day is under way elsewhere", async () => {
    const plan = TestBed.inject(Mais365Service)
    try {
      fixture.componentRef.setInput("bookId", "exo")
      fixture.componentRef.setInput("chapter", 3)
      fixture.componentRef.setInput("paged", true)
      fixture.detectChanges()
      TestBed.inject(HttpTestingController)
        .expectOne(`${apiBaseUrl}/audio/exo/3`)
        .flush({ episodes: [] })
      await fixture.whenStable()
      TestBed.tick()
      // Paused, the day still held: a pause or a lookup ending syncs again.
      plan.active.set({
        day: 15,
        title: "Dia 15",
        theme: "Dia 15",
        url: "u",
        duration: 1300,
        readings: [],
        reflection: 1200,
      } as unknown as NonNullable<ReturnType<typeof plan.active>>)
      ;(
        fixture.componentInstance as unknown as { syncNativeChrome(): void }
      ).syncNativeChrome()
      expect(lastState()).toBeNull()
      expect(lastPodcast()).toBeNull()
    } finally {
      plan.active.set(null)
    }
  })

  // The passage names the chapter open; the grey line, what of the day plays.
  it("names the reading playing when another chapter is open", async () => {
    // Elsewhere, the day offers its reading in a toast: not this spec's.
    vi.spyOn(TestBed.inject(ToastService), "showOpen").mockImplementation(
      () => {},
    )
    await withEpisode()
    const episode = (start: number, end: number) => ({
      day: 15,
      title: "Dia 15",
      url: "u",
      start,
      end,
    })
    const plan = TestBed.inject(Mais365Service)
    plan.active.set({
      day: 15,
      title: "Dia 15",
      theme: "Dia 15",
      url: "u",
      duration: 1300,
      readings: [
        {
          bookId: "gen",
          bookName: "Génesis",
          chapter: 29,
          episode: episode(60, 300),
        },
        {
          bookId: "gen",
          bookName: "Génesis",
          chapter: 30,
          episode: episode(300, 600),
        },
      ],
      reflection: 900,
    })
    const player = TestBed.inject(PodcastPlayerService)
    player.mode.set("audio")
    player.current.set({ ...episode(60, 300), title: "Génesis 29" })
    player.position.set(100)
    TestBed.tick()
    expect(lastPodcast()?.context).toBe("+365 · Dia 15 · Génesis 29")
    expect(lastPodcast()?.heading).toBe("Génesis 29")
    expect(lastPodcast()?.kicker).toBe("+365 · Dia 15")
    // On the chapter being read: the passage says it, the line the day.
    player.current.set({ ...episode(300, 600), title: "Génesis 30" })
    player.position.set(400)
    TestBed.tick()
    expect(lastPodcast()?.context).toBe("+365 · Dia 15")
    expect(lastPodcast()?.heading).toBe("Génesis 30")
    player.current.set(null)
    plan.active.set(null)
    TestBed.tick()
  })

  // Owner (iPhone): turned to the next chapter mid-read, the card kept the
  // last one's time (Génesis 7 at 3:25 of 3:25, Génesis 6 paused at 4:50 of
  // another day's episode) till ▶ played it.
  it("starts the next chapter's card at 0:00, the last one's episode still held", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    player.mode.set("audio")
    player.current.set({
      day: 14,
      title: "Génesis 29",
      url: "https://anchor.fm/s/x/14.m4a",
      start: 50,
      end: 400,
    })
    player.duration.set(1400)
    player.position.set(350)
    await withEpisode()
    TestBed.tick()
    expect(lastPodcast()?.loaded).toBe(false)
    expect(lastPodcast()?.elapsed).toBe(0)
    // On again, its lookup still out: no episode's time either.
    fixture.componentRef.setInput("chapter", 31)
    fixture.detectChanges()
    TestBed.tick()
    expect(lastPodcast()?.elapsed).toBe(0)
    TestBed.inject(HttpTestingController)
      .expectOne(`${apiBaseUrl}/audio/gen/31`)
      .flush({ episodes: [] })
    player.current.set(null)
    TestBed.tick()
  })

  // Review: an entry without an end borrowed the held episode's length.
  it("gives no length to an open-ended episode while another's is loaded", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    player.mode.set("audio")
    player.current.set({
      day: 14,
      title: "Génesis 29",
      url: "https://anchor.fm/s/x/14.m4a",
      start: 50,
      end: 400,
    })
    player.duration.set(1400)
    await withEpisode()
    fixture.componentRef.setInput("chapter", 31)
    fixture.detectChanges()
    TestBed.tick()
    TestBed.inject(HttpTestingController)
      .expectOne(`${apiBaseUrl}/audio/gen/31`)
      .flush({
        episodes: [
          {
            day: 16,
            title: "Dia 16",
            url: "https://anchor.fm/s/x/16.m4a",
            start: 58,
            end: null,
          },
        ],
      })
    TestBed.tick()
    expect(lastPodcast()?.loaded).toBe(false)
    expect(lastPodcast()?.length).toBe(0)
    player.current.set(null)
    TestBed.tick()
  })

  // Owner: ⏭ to a chapter of the next day's episode took seconds to sound.
  // While one plays, the next chapter's stream is made ready (the apps'
  // second player), so the step swaps it in.
  it("readies the next chapter's stream while one plays, for ⏭", async () => {
    fixture.componentRef.setInput("chapterCount", 50)
    await withEpisode()
    const player = TestBed.inject(PodcastPlayerService)
    Object.defineProperty(player, "readiesAhead", { value: true })
    const preload = vi.spyOn(player, "preload").mockImplementation(() => {})
    const http = TestBed.inject(HttpTestingController)
    player.mode.set("audio")
    player.current.set({
      day: 15,
      title: "Dia 15",
      url: "https://anchor.fm/s/x/15.m4a",
      start: 60,
      end: 300,
    })
    TestBed.tick()
    // Paused: nothing looked up.
    http.expectNone(`${apiBaseUrl}/audio/gen/31`)
    player.playing.set(true)
    TestBed.tick()
    const next = {
      day: 16,
      title: "Dia 16",
      url: "https://anchor.fm/s/x/16.m4a",
      start: 58,
      end: 250,
    }
    http.expectOne(`${apiBaseUrl}/audio/gen/31`).flush({ episodes: [next] })
    expect(preload).toHaveBeenCalledWith(next)
    // Paused and played again: once is enough.
    player.playing.set(false)
    TestBed.tick()
    player.playing.set(true)
    TestBed.tick()
    http.expectNone(`${apiBaseUrl}/audio/gen/31`)
    player.playing.set(false)
    player.current.set(null)
    TestBed.tick()
  })

  // Playtest: a paused day's card named the chapter open (Lucas 15) and ▶
  // played the day's introduction. Paused, it's the open chapter's card.
  it("gives the card to the chapter open while a day it doesn't read is paused", async () => {
    vi.spyOn(TestBed.inject(ToastService), "showOpen").mockImplementation(
      () => {},
    )
    await withEpisode()
    const plan = TestBed.inject(Mais365Service)
    plan.active.set({
      day: 0,
      title: "Introdução à Criação do Mundo",
      theme: "Introdução à Criação do Mundo",
      url: "u0",
      duration: 2269,
      readings: [],
      reflection: 0,
    })
    const player = TestBed.inject(PodcastPlayerService)
    player.mode.set("audio")
    player.current.set({
      day: 0,
      title: "Introdução",
      url: "u0",
      start: 0,
      end: null,
    })
    player.position.set(55)
    player.playing.set(false)
    TestBed.tick()
    expect(lastPodcast()?.inPlan).toBe(false)
    expect(lastPodcast()?.context).toBeNull()
    expect(lastPodcast()?.heading).toBeNull()
    expect(lastPodcast()?.kicker).toBeNull()
    expect(lastPodcast()?.loaded).toBe(false)
    // Named as the chapter ▶ plays, not the day (review).
    expect(lastPodcast()?.caption).toBe("Génesis 30")
    // Playing, the day is the card's, named beside the chapter open.
    player.playing.set(true)
    TestBed.tick()
    expect(lastPodcast()?.inPlan).toBe(true)
    expect(lastPodcast()?.context).toBe("+365 · Introdução à Criação do Mundo")
    expect(lastPodcast()?.heading).toBe("Introdução à Criação do Mundo")
    expect(lastPodcast()?.kicker).toBe("+365 · Dia 0")
    player.playing.set(false)
    player.current.set(null)
    plan.active.set(null)
    TestBed.tick()
  })

  it("names an introduction between days (6.5) +365 alone", async () => {
    vi.spyOn(TestBed.inject(ToastService), "showOpen").mockImplementation(
      () => {},
    )
    await withEpisode()
    const plan = TestBed.inject(Mais365Service)
    plan.active.set({
      day: 6.5,
      title: "Introdução ao Êxodo",
      theme: "Introdução ao Êxodo",
      url: "u",
      duration: 600,
      readings: [],
      reflection: 0,
    })
    const player = TestBed.inject(PodcastPlayerService)
    player.mode.set("audio")
    player.current.set({
      day: 6.5,
      title: "Introdução",
      url: "u",
      start: 0,
      end: null,
    })
    player.playing.set(true)
    TestBed.tick()
    expect(lastPodcast()?.kicker).toBe("+365")
    expect(lastPodcast()?.heading).toBe("Introdução ao Êxodo")
    player.playing.set(false)
    player.current.set(null)
    plan.active.set(null)
    TestBed.tick()
  })

  // Owner: the closing prayer is a section of its own: the card says so.
  it("names the Magnificat after the reflection, with ⏮ back to it", async () => {
    vi.spyOn(TestBed.inject(ToastService), "showOpen").mockImplementation(
      () => {},
    )
    await withEpisode()
    const plan = TestBed.inject(Mais365Service)
    plan.active.set({
      day: 15,
      title: "Dia 15",
      theme: "Dia 15",
      url: "u",
      duration: 1300,
      readings: [
        {
          bookId: "gen",
          bookName: "Génesis",
          chapter: 30,
          episode: { day: 15, title: "Dia 15", url: "u", start: 60, end: 300 },
        },
      ],
      reflection: 900,
      prayer: 1200,
    })
    const player = TestBed.inject(PodcastPlayerService)
    player.mode.set("audio")
    player.current.set({
      day: 15,
      title: "Reflexão",
      url: "u",
      start: 900,
      end: null,
    })
    player.position.set(950)
    TestBed.tick()
    expect(lastPodcast()?.context).toBe("+365 · Dia 15 · Reflexão")
    expect(lastPodcast()?.heading).toBe("Reflexão")
    expect(lastPodcast()?.nextLabel).toBe("Saltar para o Magnificat")
    player.position.set(1210)
    TestBed.tick()
    expect(lastPodcast()?.context).toBe("+365 · Dia 15 · Magnificat")
    expect(lastPodcast()?.heading).toBe("Magnificat")
    expect(lastPodcast()?.previousLabel).toBe("Voltar à reflexão")
    player.current.set(null)
    plan.active.set(null)
    TestBed.tick()
  })

  it("leaves listening on ✕, a day under way ended", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      this.dispatchEvent(new Event("play"))
      return Promise.resolve()
    })
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      this.dispatchEvent(new Event("pause"))
    })
    const plan = TestBed.inject(Mais365Service)
    const end = vi.spyOn(plan, "end")
    await withEpisode()
    actions.next({ id: "auto-scroll-listen" })
    actions.next({ id: "podcast-toggle" })
    TestBed.tick()
    const player = TestBed.inject(PodcastPlayerService)
    expect(player.playing()).toBe(true)

    const closed = vi.fn()
    fixture.componentInstance.playerClosed.subscribe(closed)
    actions.next({ id: "podcast-close" })
    TestBed.tick()
    expect(closed).toHaveBeenCalled()
    expect(player.playing()).toBe(false)
    expect(player.mode()).toBe("scroll")
    expect(lastPodcast()).toBeNull()
    // No 🎧 left on auto-scroll: the menu opens the player (owner).
    expect(lastState()).toEqual(expect.objectContaining({ canListen: false }))
    // No day was under way: nothing to end.
    expect(end).not.toHaveBeenCalled()
    for (const request of TestBed.inject(HttpTestingController).match(
      `${apiBaseUrl}/mais365`,
    )) {
      request.flush({ days: [] })
    }
  })

  it("steps ⏮ ⏭ to the book's chapters outside a day, and skips by the app's seconds", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      this.dispatchEvent(new Event("play"))
      return Promise.resolve()
    })
    const plan = TestBed.inject(Mais365Service)
    const start = vi.spyOn(plan, "start").mockResolvedValue()
    fixture.componentRef.setInput("chapterCount", 50)
    await withEpisode()
    actions.next({ id: "auto-scroll-listen" })
    TestBed.tick()
    expect(lastPodcast()).toEqual(
      expect.objectContaining({
        inPlan: false,
        previousLabel: "Voltar a Génesis 29",
        nextLabel: "Saltar para Génesis 31",
      }),
    )
    const steps: number[] = []
    fixture.componentInstance.chapterStep.subscribe((by) => steps.push(by))
    actions.next({ id: "podcast-previous" })
    actions.next({ id: "podcast-next" })
    expect(steps).toEqual([-1, 1])
    // Not a day of the plan: the episode isn't started from its reading.
    expect(start).not.toHaveBeenCalled()

    actions.next({ id: "podcast-toggle" })
    const audio = vi.mocked(HTMLMediaElement.prototype.play).mock
      .contexts[0] as HTMLMediaElement
    audio.currentTime = 100
    actions.next({ id: "podcast-skip", seconds: -15 })
    expect(audio.currentTime).toBe(85)

    // The apps' speed slider sends the speed chosen, on its steps.
    const player = TestBed.inject(PodcastPlayerService)
    actions.next({ id: "podcast-rate", rate: 1.3 })
    expect(player.rate()).toBe(1.3)
    // On the slider's 0,05 steps.
    actions.next({ id: "podcast-rate", rate: 1.02 })
    expect(player.rate()).toBe(1)
    actions.next({ id: "podcast-rate", rate: 1.04 })
    expect(player.rate()).toBe(1.05)
  })

  // ⏭ whose chapter never came (offline) played a chapter turned to later.
  it("doesn't play a chapter turned to long after a ⏭ that never landed", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      this.dispatchEvent(new Event("play"))
      return Promise.resolve()
    })
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      this.dispatchEvent(new Event("pause"))
    })
    fixture.componentRef.setInput("chapterCount", 50)
    await withEpisode()
    actions.next({ id: "auto-scroll-listen" })
    actions.next({ id: "podcast-toggle" })
    TestBed.tick()
    const player = TestBed.inject(PodcastPlayerService)
    expect(player.playing()).toBe(true)
    const http = TestBed.inject(HttpTestingController)
    const turnTo = async (chapter: number, start: number) => {
      fixture.componentRef.setInput("chapter", chapter)
      fixture.detectChanges()
      http.expectOne(`${apiBaseUrl}/audio/gen/${chapter}`).flush({
        episodes: [
          {
            day: 15,
            title: "Dia 15",
            url: "https://anchor.fm/s/x/15.m4a",
            start,
            end: start + 200,
          },
        ],
      })
      await fixture.whenStable()
      fixture.detectChanges()
    }

    vi.useFakeTimers({ toFake: ["Date"] })
    actions.next({ id: "podcast-next" })
    player.pause()
    vi.advanceTimersByTime(60_000)
    await turnTo(31, 300)
    expect(player.playing()).toBe(false)
    expect(player.current()?.start).toBe(60)
  })

  it("plays the chapter ⏭ turns to when one was playing, and not when paused", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      this.dispatchEvent(new Event("play"))
      return Promise.resolve()
    })
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      this.dispatchEvent(new Event("pause"))
    })
    fixture.componentRef.setInput("chapterCount", 50)
    await withEpisode()
    actions.next({ id: "auto-scroll-listen" })
    actions.next({ id: "podcast-toggle" })
    TestBed.tick()
    const player = TestBed.inject(PodcastPlayerService)
    expect(player.playing()).toBe(true)
    const http = TestBed.inject(HttpTestingController)
    const turnTo = async (chapter: number, start: number) => {
      fixture.componentRef.setInput("chapter", chapter)
      fixture.detectChanges()
      http.expectOne(`${apiBaseUrl}/audio/gen/${chapter}`).flush({
        episodes: [
          {
            day: 15,
            title: "Dia 15",
            url: "https://anchor.fm/s/x/15.m4a",
            start,
            end: start + 200,
          },
        ],
      })
      await fixture.whenStable()
      fixture.detectChanges()
    }

    // The reader turns the chapter on chapterStep; the next one plays on.
    actions.next({ id: "podcast-next" })
    await turnTo(31, 300)
    expect(player.playing()).toBe(true)
    expect(player.current()?.start).toBe(300)

    // Review: ⏭ again before that chapter's audio was found opened it paused.
    actions.next({ id: "podcast-next" })
    fixture.componentRef.setInput("chapter", 32)
    fixture.detectChanges()
    http.expectOne(`${apiBaseUrl}/audio/gen/32`)
    actions.next({ id: "podcast-next" })
    await turnTo(33, 700)
    expect(player.playing()).toBe(true)
    expect(player.current()?.start).toBe(700)

    // Paused, ⏭ only turns it.
    player.pause()
    actions.next({ id: "podcast-next" })
    await turnTo(34, 900)
    expect(player.playing()).toBe(false)
    expect(player.current()?.start).toBe(700)
  })

  // Tablet playtest: the apps' card couldn't be tucked away for the text.
  it("tucks the apps' card into its pill on ⌄, and back on ⌃", async () => {
    await withEpisode([
      [1, 62],
      [2, 70],
    ])
    localStorage.removeItem("audioCollapsed")
    actions.next({ id: "auto-scroll-listen" })
    TestBed.tick()
    // The card the first time (owner).
    expect(lastPodcast()?.collapsed).toBe(false)
    actions.next({ id: "podcast-collapse" })
    TestBed.tick()
    const player = TestBed.inject(PodcastPlayerService)
    expect(player.collapsed()).toBe(true)
    expect(lastPodcast()?.collapsed).toBe(true)
    // Then as the reader last left it (owner).
    player.collapsed.set(false)
    player.openCollapsed()
    expect(player.collapsed()).toBe(true)
    actions.next({ id: "podcast-expand" })
    TestBed.tick()
    expect(lastPodcast()?.collapsed).toBe(false)
    player.openCollapsed()
    expect(player.collapsed()).toBe(false)
    localStorage.removeItem("audioCollapsed")
  })

  it("hands the apps the 🔗 switch: its state with verse timings, null without, and toggles it", async () => {
    await withEpisode([
      [1, 62],
      [2, 70],
    ])
    actions.next({ id: "auto-scroll-listen" })
    TestBed.tick()
    expect(lastPodcast()?.sticky).toBe(false)
    actions.next({ id: "podcast-sticky" })
    TestBed.tick()
    expect(TestBed.inject(PodcastPlayerService).sticky()).toBe(true)
    expect(lastPodcast()?.sticky).toBe(true)
  })

  // Verse seeking: the apps snap and label the scrubber from these.
  it("hands the apps the verse starts into the part, and the skip choice", async () => {
    await withEpisode([
      [1, 62],
      [2, 70],
    ])
    actions.next({ id: "auto-scroll-listen" })
    TestBed.tick()
    expect(lastPodcast()?.skipBy).toBe("time")
    // The part starts at 60 s in its episode.
    expect(lastPodcast()?.verses).toEqual([
      { verse: 1, at: 2 },
      { verse: 2, at: 10 },
    ])
    actions.next({ id: "podcast-skip-by", by: "verse" })
    TestBed.tick()
    expect(lastPodcast()?.skipBy).toBe("verse")
    expect(localStorage.getItem("audioSkipBy")).toBe("verse")
    localStorage.removeItem("audioSkipBy")
  })

  it("hands the apps the scrubber's ticks into the part: sections, else every 5th verse", async () => {
    await withEpisode([
      [1, 62],
      [2, 70],
      [4, 90],
      [5, 100],
    ])
    fixture.componentRef.setInput("sectionStarts", [1, 4])
    actions.next({ id: "auto-scroll-listen" })
    TestBed.tick()
    // The part starts at 60 s in its episode.
    // Not the opening verse 1: only the section after it.
    expect(lastPodcast()?.ticks).toEqual([{ verse: 4, at: 30 }])
    fixture.componentRef.setInput("sectionStarts", [1])
    TestBed.tick()
    expect(lastPodcast()?.ticks).toEqual([{ verse: 5, at: 40 }])
  })

  it("hands the apps no ticks without timings", async () => {
    await withEpisode()
    fixture.componentRef.setInput("sectionStarts", [1, 2])
    actions.next({ id: "auto-scroll-listen" })
    TestBed.tick()
    expect(lastPodcast()?.ticks).toEqual([])
  })

  it("hands the apps no verses for a chapter without timings", async () => {
    await withEpisode()
    actions.next({ id: "auto-scroll-listen" })
    TestBed.tick()
    expect(lastPodcast()?.verses).toEqual([])
  })

  it("steps by verse when an app's skip button asks, by the 2 s rule", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      this.dispatchEvent(new Event("play"))
      return Promise.resolve()
    })
    await withEpisode([
      [1, 62],
      [2, 70],
      [3, 90],
    ])
    TestBed.inject(PodcastPlayerService).chooseSkipBy("verse")
    actions.next({ id: "auto-scroll-listen" })
    actions.next({ id: "podcast-toggle" })
    TestBed.tick()
    const audio = vi.mocked(HTMLMediaElement.prototype.play).mock
      .contexts[0] as HTMLMediaElement
    const at = (seconds: number) => {
      audio.currentTime = seconds
      audio.dispatchEvent(new Event("timeupdate"))
    }
    at(75)
    actions.next({ id: "podcast-verse", step: 1 })
    expect(audio.currentTime).toBe(90)
    actions.next({ id: "podcast-verse", step: 1 })
    expect(audio.currentTime).toBe(90)
    at(91)
    actions.next({ id: "podcast-verse", step: -1 })
    expect(audio.currentTime).toBe(70)
    at(75)
    actions.next({ id: "podcast-verse", step: -1 })
    expect(audio.currentTime).toBe(70)
    // Before verse 1, at 62 s: back never jumps ahead.
    at(60.5)
    actions.next({ id: "podcast-verse", step: -1 })
    expect(audio.currentTime).toBe(60)
    localStorage.removeItem("audioSkipBy")
  })

  it("hands the apps no 🔗 for a chapter without verse timings", async () => {
    await withEpisode()
    actions.next({ id: "auto-scroll-listen" })
    TestBed.tick()
    expect(lastPodcast()?.sticky).toBeNull()
  })

  // The lock screen said «Salmos 19», the reader «Salmo 19 (18)».
  it("names a psalm as the reader does", async () => {
    fixture.componentRef.setInput("bookId", "psa")
    fixture.componentRef.setInput("chapter", 19)
    fixture.componentRef.setInput("bookName", "Salmos")
    fixture.detectChanges()
    TestBed.inject(HttpTestingController)
      .expectOne(`${apiBaseUrl}/audio/psa/19`)
      .flush({
        episodes: [
          {
            day: 100,
            title: "Dia 100",
            url: "u",
            start: 10,
            end: 120,
            verses: [[1, 12]],
          },
        ],
      })
    await fixture.whenStable()
    actions.next({ id: "auto-scroll-listen" })
    TestBed.tick()
    expect(lastPodcast()?.caption).toBe("Salmo 19 (18)")
    // Before ▶: its length, known from the episode (it said −0:00).
    expect(lastPodcast()?.loaded).toBe(false)
    expect(lastPodcast()?.length).toBe(110)
  })

  // Owner: listening apart from auto-scroll; the menu's «Ouvir» opens it.
  // Blind test (Android): the text following the audio hid the bar.
  it("tells the apps the read-along's scroll is its own", () => {
    ;(fixture.componentInstance as unknown as { ownScroll(): void }).ownScroll()
    expect(nativeChrome.holdBars).toHaveBeenCalledWith(300)
  })

  it("offers no 🎧 on auto-scroll, even where +365 reads the chapter", async () => {
    await withEpisode()
    expect(lastState()).toEqual(expect.objectContaining({ canListen: false }))
  })

  it("hands the +365 player to the app, and plays, seeks and closes from it", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      this.dispatchEvent(new Event("play"))
      return Promise.resolve()
    })
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      this.dispatchEvent(new Event("pause"))
    })
    await withEpisode()
    actions.next({ id: "auto-scroll-listen" })
    TestBed.tick()
    expect(lastCall(vi.mocked(nativeChrome.setAutoScroll))[0]).toBeNull()
    expect(lastPodcast()).toEqual(
      expect.objectContaining({
        // The chapter, as heard on its own; this one has no timings.
        caption: "Génesis 30 · sem texto acompanhado",
        playing: false,
        canPlay: true,
        inPlan: false,
        // ✕, no ⇅: listening is its own (owner).
        canScroll: false,
        canClose: true,
      }),
    )

    actions.next({ id: "podcast-toggle" })
    TestBed.tick()
    expect(lastPodcast()).toEqual(
      expect.objectContaining({ playing: true, loaded: true }),
    )
    const audio = vi.mocked(HTMLMediaElement.prototype.play).mock
      .contexts[0] as HTMLMediaElement
    actions.next({ id: "podcast-seek", seconds: 30 })
    expect(audio.currentTime).toBe(90)

    actions.next({ id: "podcast-close" })
    TestBed.tick()
    expect(lastPodcast()).toBeNull()
  })

  // Owner (iPhone): the card counted the stream's load as listening, 0:03
  // when the voice began, then fell back to 0:01: the start seemed skipped.
  it("tells the app the stream is loading, so its scrubber waits for the voice", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      this.dispatchEvent(new Event("play"))
      return Promise.resolve()
    })
    await withEpisode()
    actions.next({ id: "auto-scroll-listen" })
    TestBed.tick()
    expect(lastPodcast()?.buffering).toBe(false)
    actions.next({ id: "podcast-toggle" })
    TestBed.tick()
    expect(lastPodcast()).toEqual(
      expect.objectContaining({ playing: true, buffering: true }),
    )
    const audio = vi.mocked(HTMLMediaElement.prototype.play).mock
      .contexts[0] as HTMLMediaElement
    audio.dispatchEvent(new Event("playing"))
    TestBed.tick()
    expect(lastPodcast()).toEqual(
      expect.objectContaining({ playing: true, buffering: false }),
    )
  })

  // Read-along glides in the apps too: a swipe of the reader's holds it off.
  it("notices the reader's own swipe", () => {
    const moved = () =>
      (fixture.componentInstance as unknown as { readerMovedAt: number })
        .readerMovedAt
    expect(moved()).toBe(0)
    page.dispatchEvent(new TouchEvent("touchmove"))
    expect(moved()).toBeGreaterThan(0)
  })

  it("draws no web controls; the toolbar shows them", () => {
    expect(
      fixture.nativeElement.querySelector(".auto-scroll-controls"),
    ).toBeNull()
    expect(lastState()).toEqual({
      playing: false,
      speedLabel: "1",
      speedAccessibilityLabel: "1 por extenso",
      canSlower: true,
      canFaster: true,
      canPlay: true,
      canListen: false,
    })
  })

  it("plays and pauses from the toolbar", () => {
    actions.next({ id: "auto-scroll-toggle" })
    expect(autoScroll.start).toHaveBeenCalled()
    expect(lastState()).toEqual(expect.objectContaining({ playing: true }))

    actions.next({ id: "auto-scroll-toggle" })
    expect(autoScroll.stop).toHaveBeenCalled()
  })

  it("changes speed from the toolbar, down to the slowest", () => {
    actions.next({ id: "auto-scroll-faster" })
    expect(lastState()).toEqual(
      expect.objectContaining({
        speedLabel: "1.25",
        speedAccessibilityLabel: "1.25 por extenso",
      }),
    )

    for (let i = 0; i < 4; i++) actions.next({ id: "auto-scroll-slower" })
    expect(lastState()).toEqual(
      expect.objectContaining({ speedLabel: "0.25", canSlower: false }),
    )
  })

  // The slowest as the service stores it, rounded a hair above the limit.
  it("tells the toolbar − is done at the slowest speed as stored", () => {
    speed = 0.25004
    actions.next({ id: "auto-scroll-toggle" })
    expect(lastState()).toEqual(
      expect.objectContaining({ canSlower: false, canFaster: true }),
    )
  })

  // Scrolled to the end, play started and stopped again at once.
  it("turns play off at the end of the page", () => {
    page.scrollTop = 500
    page.dispatchEvent(new Event("scroll"))
    expect(lastState()).toEqual(expect.objectContaining({ canPlay: false }))

    actions.next({ id: "auto-scroll-toggle" })
    expect(autoScroll.start).not.toHaveBeenCalled()

    page.scrollTop = 300
    page.dispatchEvent(new Event("scroll"))
    expect(lastState()).toEqual(expect.objectContaining({ canPlay: true }))
    actions.next({ id: "auto-scroll-toggle" })
    expect(autoScroll.start).toHaveBeenCalled()
  })

  // A reflow moves the page's end without a scroll: text added at the end,
  // larger type, a window made smaller.
  it("follows the page's end as it reflows", () => {
    expect(observed).toContain(page)

    page.scrollTop = 500
    page.dispatchEvent(new Event("scroll"))
    expect(lastState()).toEqual(expect.objectContaining({ canPlay: false }))

    Object.defineProperty(page, "scrollHeight", {
      value: 1500,
      configurable: true,
    })
    resized()
    expect(lastState()).toEqual(expect.objectContaining({ canPlay: true }))
  })

  it("gives the toolbar back when closed", () => {
    fixture.destroy()
    expect(lastState()).toBeNull()
    // The player let go once the next page has had its say (reader ↔ +365).
    expect(nativeChrome.releasePodcast).toHaveBeenCalled()
  })
})
