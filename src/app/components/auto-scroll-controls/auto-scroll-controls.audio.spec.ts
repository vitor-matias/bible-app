import { LiveAnnouncer } from "@angular/cdk/a11y"
import { provideHttpClient } from "@angular/common/http"
import {
  HttpTestingController,
  provideHttpClientTesting,
} from "@angular/common/http/testing"
import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { MatSliderThumb } from "@angular/material/slider"
import { By } from "@angular/platform-browser"
import { Router } from "@angular/router"
import type { Subject } from "rxjs"
import { page } from "vitest/browser"
import { apiBaseUrl } from "../../config"
import { AnalyticsService } from "../../services/analytics.service"
import { AutoScrollService } from "../../services/auto-scroll.service"
import { BackButtonService } from "../../services/back-button.service"
import { BookService } from "../../services/book.service"
import { KeepAwakeService } from "../../services/keep-awake.service"
import { Mais365Service } from "../../services/mais365.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import type { NativeChromeAction } from "../../services/native-chrome.types"
import {
  type ChapterEpisode,
  PodcastPlayerService,
  TABS_CHANNEL,
} from "../../services/podcast-player.service"
import { ToastService } from "../../services/toast.service"
import { lastCall } from "../../testing/spy-obj"
import { STICKY_AUDIO_SHOWN } from "../../tokens"
import {
  AutoScrollControlsComponent,
  keepsChapterAudio,
  numberedTicks,
} from "./auto-scroll-controls.component"

const day3: ChapterEpisode = {
  day: 3,
  title: "Dia 3 - A Arca de Noé",
  url: "https://anchor.fm/s/x/podcast/play/3.m4a",
  start: 56.5,
  end: 280.8,
}
const genesis6 = { ...day3, start: 280.8, end: 492.1 }

/** The floating control in its +365 mode: one control, scroll or listen. */
describe("AutoScrollControlsComponent +365 mode", () => {
  // Upright and as wide as before (the browser's own 800x600 is landscape, where
  // the player docks to the side: those specs set their viewport themselves).
  beforeAll(() => page.viewport(820, 1000))
  afterAll(() => page.viewport(800, 600))
  let fixture: ComponentFixture<AutoScrollControlsComponent>
  let http: HttpTestingController
  let play: ReturnType<typeof vi.spyOn>

  // The episodes request holds the fixture unstable until answer() flushes it.
  const render = (bookId: string, chapter: number) => {
    fixture.componentRef.setInput("bookId", bookId)
    fixture.componentRef.setInput("chapter", chapter)
    fixture.componentRef.setInput(
      "bookName",
      bookId === "exo" ? "Êxodo" : "Génesis",
    )
    fixture.detectChanges()
  }
  const answer = async (episodes: ChapterEpisode[] | null, chapter = 5) => {
    const request = http.expectOne(`${apiBaseUrl}/audio/exo/${chapter}`)
    if (episodes) request.flush({ episodes })
    else
      request.flush(
        { error: "Audio not found" },
        { status: 404, statusText: "Not Found" },
      )
    await fixture.whenStable()
    fixture.detectChanges()
  }
  const find = (selector: string) =>
    fixture.nativeElement.querySelector(selector) as HTMLButtonElement | null
  const byLabel = (label: string) => find(`button[aria-label="${label}"]`)
  const modeToggle = () => find("button.mode-toggle")
  const toggle = () => find("button.auto-scroll-toggle")
  const tap = (button: HTMLButtonElement | null) => {
    button?.click()
    fixture.detectChanges()
  }
  /** As the menu's «Ouvir este capítulo» does: the player, not auto-scroll. */
  const startListening = () => {
    TestBed.inject(PodcastPlayerService).mode.set("audio")
    TestBed.tick()
    fixture.detectChanges()
  }
  const listen = async (episodes: ChapterEpisode[] = [day3]) => {
    render("exo", 5)
    await answer(episodes)
    startListening()
  }
  const audio = () => play.mock.contexts.at(-1) as HTMLAudioElement

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AnalyticsService, useValue: { track: vi.fn() } },
        // The plan's links ask it for a book's address; no book list here.
        { provide: BookService, useValue: { findBookById: () => undefined } },
        // The lock is hidden in the app for now; these specs keep it working.
        { provide: STICKY_AUDIO_SHOWN, useValue: true },
      ],
    })
    http = TestBed.inject(HttpTestingController)
    // No real stream: playing and pausing report it, and paused follows them,
    // so an assertion on paused fails when a pause goes missing.
    const sounding = new WeakSet<HTMLMediaElement>()
    vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(
      function (this: HTMLMediaElement) {
        return !sounding.has(this)
      },
    )
    play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockImplementation(function (this: HTMLMediaElement) {
        sounding.add(this)
        this.dispatchEvent(new Event("play"))
        return Promise.resolve()
      })
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      sounding.delete(this)
      this.dispatchEvent(new Event("pause"))
    })
    fixture = TestBed.createComponent(AutoScrollControlsComponent)
  })

  // The fake streams (anchor.fm/s/x/…) are fetched for real and fail, on a
  // slow network after a test has moved on to them: the player would drop
  // the stream mid-test. Only the browser's own media errors are kept from
  // it; the ones the specs dispatch still reach it. Kept at the elements'
  // own listeners: they're never in the page, so their errors (which don't
  // bubble) never pass through the window.
  beforeEach(() => {
    const listen = EventTarget.prototype.addEventListener
    vi.spyOn(HTMLMediaElement.prototype, "addEventListener").mockImplementation(
      function (this: HTMLMediaElement, type, listener, options) {
        const real =
          type === "error" && listener
            ? (event: Event) => {
                if (event.isTrusted) return
                if (typeof listener === "function") listener.call(this, event)
                else listener.handleEvent(event)
              }
            : listener
        listen.call(this, type, real, options)
      },
    )
  })
  afterEach(() => http.verify())

  // Over the text, dark theme above all, they were too see-through at 85% on
  // a 60% pill.
  it("draws its controls solid enough to read over the text, alike", async () => {
    render("exo", 5)
    await answer([day3])
    const controls = find(".auto-scroll-controls") as HTMLElement
    expect(getComputedStyle(controls).opacity).toBe("1")
    // ▶ no fainter than the pill beside it.
    expect(getComputedStyle(toggle() as HTMLElement).opacity).toBe("1")
    const pill = find(".auto-scroll-speed") as HTMLElement
    const alpha = getComputedStyle(pill).backgroundColor.match(/[\d.]+(?=\)$)/)
    // An rgba() of at least 0.9, or an opaque rgb().
    expect(alpha ? Number(alpha[0]) : 1).toBeGreaterThanOrEqual(0.85)
  })

  it("offers no +365 mode for a chapter no episode reads", async () => {
    render("exo", 5)
    await answer(null)
    expect(modeToggle()).toBeNull()
  })

  it("offers no +365 mode when the request fails", async () => {
    render("exo", 5)
    http
      .expectOne(`${apiBaseUrl}/audio/exo/5`)
      .flush("boom", { status: 500, statusText: "Server Error" })
    await fixture.whenStable()
    fixture.detectChanges()
    expect(modeToggle()).toBeNull()
  })

  it("plays the episode from where the chapter starts with the same play button", async () => {
    await listen([day3, { ...day3, day: 40 }])
    expect(toggle()?.getAttribute("aria-label")).toBe("Ouvir Êxodo 5")

    tap(toggle())

    expect(play).toHaveBeenCalledTimes(1)
    expect(audio().src).toBe(`${day3.url}#t=56.5`)
    expect(toggle()?.getAttribute("aria-label")).toBe("Pausar Êxodo 5")
  })

  it("pauses and resumes on the next touches", async () => {
    await listen()
    tap(toggle())
    tap(toggle())
    expect(toggle()?.getAttribute("aria-label")).toBe("Ouvir Êxodo 5")

    tap(toggle())
    expect(play).toHaveBeenCalledTimes(2)
    expect(toggle()?.getAttribute("aria-label")).toBe("Pausar Êxodo 5")
  })

  // Owner: the 🎧 (selected) closes a chapter's player; no ✕ beside it, no ⇅.
  it("offers a chapter's player no ✕ of its own, nor a swap to scrolling", async () => {
    await listen()
    expect(modeToggle()).toBeNull()
    tap(toggle())
    expect(byLabel("Fechar o leitor")).toBeNull()
    tap(find(".audio-grabber"))
    expect(byLabel("Fechar o leitor")).toBeNull()
  })

  // Owner: a phone's blue flash on the player's pullers.
  it("flashes no blue as the player's grip is tapped, nor the small player", async () => {
    await listen()
    const calm = (selector: string) => {
      const style = getComputedStyle(find(selector) as HTMLElement)
      expect(style.getPropertyValue("-webkit-tap-highlight-color")).toBe(
        "rgba(0, 0, 0, 0)",
      )
      expect(style.userSelect).toBe("none")
    }
    calm(".audio-grabber")
    tap(find(".audio-grabber"))
    calm(".audio-mini")
  })

  it("cancels the sleep timer when the player closes", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    const closed = vi.fn()
    await listen()
    fixture.componentInstance.playerClosed.subscribe(closed)
    tap(toggle())
    player.setSleep(15)
    ;(
      fixture.componentInstance as unknown as { closePlayer(): void }
    ).closePlayer()
    expect(audio().paused).toBe(true)
    expect(player.mode()).toBe("scroll")
    expect(closed).toHaveBeenCalled()
    expect(player.sleepAt()).toBeNull()
  })

  it("offers no 🎧 on the auto-scroll control", async () => {
    render("exo", 5)
    await answer([day3])
    expect(byLabel("Ouvir o +365 em vez de deslocar")).toBeNull()
  })

  it("plays from the top when the episode has no start", async () => {
    await listen([{ ...day3, start: null }])
    tap(toggle())
    expect(audio().src).toBe(day3.url)
  })

  it("skips 15 s back and forward once the chapter is in the player", async () => {
    await listen()
    expect(byLabel("Recuar 15 segundos")?.disabled).toBe(true)

    tap(toggle())
    const stream = audio()
    Object.defineProperty(stream, "readyState", {
      value: HTMLMediaElement.HAVE_METADATA,
    })
    stream.currentTime = 100
    tap(byLabel("Avançar 15 segundos"))
    expect(stream.currentTime).toBe(115)
    tap(byLabel("Recuar 15 segundos"))
    tap(byLabel("Recuar 15 segundos"))
    expect(stream.currentTime).toBe(85)
  })

  // A day turning the reader to its chapter left focus on the page.
  it("gives the play button focus the page lost, a day turning the reader here", async () => {
    ;(document.activeElement as HTMLElement | null)?.blur()
    await listen()
    const player = TestBed.inject(PodcastPlayerService)
    player.throughEpisode.set(true)
    TestBed.inject(Mais365Service).active.set({
      day: 3,
      title: "A Arca de Noé",
      theme: "A Arca de Noé",
      url: day3.url,
      duration: 1103,
      readings: [
        {
          bookId: "exo",
          bookName: "Êxodo",
          chapter: 5,
          episode: { ...day3, start: 56.5 },
        },
      ],
      reflection: 900,
    })
    player.toggle({ ...day3, start: 0 })
    const stream = audio()
    stream.currentTime = 60
    stream.dispatchEvent(new Event("timeupdate"))
    TestBed.tick()
    fixture.detectChanges()
    await fixture.whenStable()

    expect(document.activeElement).toBe(toggle())
  })

  // Blind playtest: opened from search while +365 played, Space paused it.
  it("leaves focus lost on a chapter opened by the reader", async () => {
    ;(document.activeElement as HTMLElement | null)?.blur()
    await listen()
    await fixture.whenStable()

    expect(document.activeElement).not.toBe(toggle())
  })

  it("leaves focus the reader has elsewhere", async () => {
    const elsewhere = document.createElement("button")
    document.body.append(elsewhere)
    elsewhere.focus()
    await listen()
    await fixture.whenStable()

    expect(document.activeElement).toBe(elsewhere)
    elsewhere.remove()
  })

  // Two tabs played two voices at once.
  it("tells the other tabs it plays, and pauses when another one does", async () => {
    const other = new BroadcastChannel(TABS_CHANNEL)
    const heard: unknown[] = []
    other.onmessage = (event) => heard.push(event.data)
    try {
      await listen()
      const player = TestBed.inject(PodcastPlayerService)
      player.playing.set(true)
      TestBed.tick()
      await vi.waitFor(() => expect(heard).toContain("playing"))

      const pause = vi.spyOn(player, "pause")
      other.postMessage("playing")
      await vi.waitFor(() => expect(pause).toHaveBeenCalled())
    } finally {
      other.close()
    }
  })

  // WebKit applied the new stream's #t= after a currentTime written as it
  // loaded: «Continuar em 7:06» went on from the reading's start.
  it("starts a stream just loaded at the second asked, playing on", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    await listen()
    player.toggle(day3)
    const stream = audio()
    expect(stream.readyState).toBe(HTMLMediaElement.HAVE_NOTHING)
    // Hundredths: Safari wouldn't start "#t=120.1234567".
    player.seekLoading(120.1234567)
    expect(stream.src).toMatch(/#t=120\.12$/)
    expect(player.position()).toBe(120.12)
    expect(stream.paused).toBe(false)
  })

  // A search result in another chapter, opened while one played on: a new
  // reader, which didn't pause it, and nothing on screen could.
  it("pauses another chapter's audio when a new reader opens on this one", async () => {
    await listen()
    tap(toggle())
    const player = TestBed.inject(PodcastPlayerService)
    expect(player.playing()).toBe(true)
    // The same chapter again (back from search): it plays on.
    const same = TestBed.createComponent(AutoScrollControlsComponent)
    same.componentRef.setInput("bookId", "exo")
    same.componentRef.setInput("chapter", 5)
    same.componentRef.setInput("bookName", "Êxodo")
    same.detectChanges()
    TestBed.tick()
    expect(player.playing()).toBe(true)
    const other = TestBed.createComponent(AutoScrollControlsComponent)
    other.componentRef.setInput("bookId", "exo")
    other.componentRef.setInput("chapter", 6)
    other.componentRef.setInput("bookName", "Êxodo")
    other.detectChanges()
    TestBed.tick()
    expect(player.playing()).toBe(false)
    for (const request of http.match(() => true))
      request.flush({ episodes: [] })
  })

  // ±15 s as «Continuar em» loads was undone once the stream's length came.
  it("keeps ±15 s made while a stream asked to start mid-way loads", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    await listen()
    player.toggle(day3)
    player.seekLoading(120)
    player.skip(15)
    audio().dispatchEvent(new Event("loadedmetadata"))
    expect(audio().currentTime).toBe(135)
    expect(player.position()).toBe(135)
  })

  // Owner: one button that cycled the speeds was hard to land on; a slider
  // from ½× to 2×, a tenth at a time, in a menu from the speed button.
  it("sets the speed on a slider from the speed button, ½× to 2× by 0,05", async () => {
    await listen()
    tap(toggle())
    const speed = () => find("button.audio-speed")
    expect(speed()?.textContent?.trim()).toBe("1×")
    expect(speed()?.getAttribute("aria-label")).toBe("Velocidade: 1 vez")
    tap(speed())
    await fixture.whenStable()
    const slider = document.querySelector(
      ".speed-panel input[matSliderThumb]",
    ) as HTMLInputElement
    expect(slider.min).toBe("0.5")
    expect(slider.max).toBe("2")
    expect(slider.step).toBe("0.05")

    const player = TestBed.inject(PodcastPlayerService)
    player.setRate(1.2)
    fixture.detectChanges()
    expect(audio().playbackRate).toBe(1.2)
    expect(speed()?.textContent?.trim()).toBe("1,2×")
    expect(speed()?.getAttribute("aria-label")).toBe("Velocidade: 1,2 vezes")
    // On its steps and within its ends.
    player.setRate(1.234)
    expect(player.rate()).toBe(1.25)
    // To the 0,05 (owner), said as such.
    player.setRate(1.05)
    fixture.detectChanges()
    expect(speed()?.textContent?.trim()).toBe("1,05×")
    player.setRate(5)
    expect(player.rate()).toBe(2)
    player.setRate(0.1)
    expect(player.rate()).toBe(0.5)
    // The usual speeds a tap each, the one playing pressed (owner: B).
    fixture.detectChanges()
    const presets = () =>
      Array.from(
        document.querySelectorAll<HTMLButtonElement>(".speed-preset button"),
      )
    expect(presets().map((each) => each.textContent?.trim())).toEqual([
      "0,8×",
      "1×",
      "1,2×",
      "1,5×",
      "2×",
    ])
    presets()[3].click()
    fixture.detectChanges()
    expect(player.rate()).toBe(1.5)
    expect(presets()[3].getAttribute("aria-checked")).toBe("true")
    expect(presets()[1].getAttribute("aria-checked")).toBe("false")
  })

  it("seeks within the episode for the next chapter it reads", async () => {
    await listen()
    tap(toggle())
    const stream = audio()
    // As if the stream had loaded far enough to seek.
    Object.defineProperty(stream, "readyState", {
      value: HTMLMediaElement.HAVE_METADATA,
    })
    // Paused: a playing chapter's successor plays on by itself.
    tap(toggle())

    render("exo", 6)
    await answer([genesis6], 6)
    expect(toggle()?.getAttribute("aria-label")).toBe("Ouvir Êxodo 6")
    tap(toggle())

    expect(audio()).toBe(stream)
    expect(stream.src).toBe(`${day3.url}#t=56.5`)
    expect(stream.currentTime).toBe(280.8)
  })

  it("shows the earlier chapter's start at once when moving back within the episode", async () => {
    render("exo", 6)
    await answer([genesis6], 6)
    startListening()
    tap(toggle())
    const stream = audio()
    Object.defineProperty(stream, "readyState", {
      value: HTMLMediaElement.HAVE_METADATA,
    })
    stream.currentTime = 450
    stream.dispatchEvent(new Event("timeupdate"))

    render("exo", 5)
    await answer([day3])
    tap(toggle())
    fixture.detectChanges()
    // No timeupdate yet: the seek hasn't landed.
    expect(find(".audio-time")?.textContent?.trim()).toBe("0:00")
  })

  it("restarts a stream still loading at the next chapter's start, even zero", async () => {
    await listen()
    tap(toggle())

    render("exo", 6)
    await answer([{ ...day3, start: null }], 6)
    tap(toggle())

    expect(audio().src).toBe(day3.url)
  })

  it("replays an ended episode from the chapter's start, not 0:00", async () => {
    await listen()
    tap(toggle())
    const stream = audio()
    stream.src = "about:blank"
    stream.dispatchEvent(new Event("ended"))
    fixture.detectChanges()
    expect(toggle()?.getAttribute("aria-label")).toBe("Ouvir Êxodo 5")

    tap(toggle())
    expect(stream.src).toBe(`${day3.url}#t=56.5`)
  })

  it("offers to play again, reloading, when the stream fails", async () => {
    await listen()
    tap(toggle())
    const stream = audio()
    stream.src = "about:blank"
    stream.dispatchEvent(new Event("error"))
    fixture.detectChanges()
    expect(toggle()?.getAttribute("aria-label")).toBe("Ouvir Êxodo 5")

    tap(toggle())
    expect(stream.src).toBe(`${day3.url}#t=56.5`)
  })

  it("offers to play again when play() is refused", async () => {
    play.mockImplementation(() => Promise.reject(new Error("NotAllowedError")))
    await listen()
    tap(toggle())
    await fixture.whenStable()
    fixture.detectChanges()
    expect(toggle()?.getAttribute("aria-label")).toBe("Ouvir Êxodo 5")
  })

  it("resumes, not restarts, when paused while the stream still loads", async () => {
    let reject: (error: unknown) => void = () => {}
    play.mockImplementation(function (this: HTMLMediaElement) {
      this.dispatchEvent(new Event("play"))
      return new Promise<void>((_, no) => {
        reject = no
      })
    })
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      reject(new DOMException("", "AbortError"))
      this.dispatchEvent(new Event("pause"))
    })
    await listen()
    tap(toggle())
    const stream = audio()
    tap(toggle())
    await fixture.whenStable()
    fixture.detectChanges()
    expect(byLabel("Avançar 15 segundos")?.disabled).toBe(false)

    stream.src = "about:blank"
    tap(toggle())
    expect(stream.src).toBe("about:blank")
  })

  it("skips from the chapter's start while the stream still loads", async () => {
    await listen()
    tap(toggle())
    tap(byLabel("Avançar 15 segundos"))
    expect(audio().currentTime).toBe(71.5)
  })

  it("stops playing when the chapter changes", async () => {
    await listen()
    tap(toggle())
    const stream = audio()

    render("exo", 7)
    await answer(null, 7)
    expect(stream.paused).toBe(true)
    expect(toggle()?.getAttribute("aria-label")).toBe(
      "Ativar deslocamento automático",
    )
  })

  // Playtest (Fairphone): paused on João 18, Génesis 3 read; ▶ in the
  // notification played João 18 while the card said Génesis 3, paused.
  it("lets go of a paused chapter's audio when the reader turns to another", async () => {
    await listen()
    tap(toggle())
    tap(toggle())
    const player = TestBed.inject(PodcastPlayerService)
    expect(player.current()).not.toBeNull()
    expect(player.playing()).toBe(false)

    // A new reader, as after the +365 page, opened on another chapter.
    const other = TestBed.createComponent(AutoScrollControlsComponent)
    other.componentRef.setInput("bookId", "exo")
    other.componentRef.setInput("chapter", 7)
    other.componentRef.setInput("bookName", "Êxodo")
    other.detectChanges()
    TestBed.tick()
    // Nothing in the notification to resume, and nothing to disagree with.
    expect(player.current()).toBeNull()
    for (const request of http.match(() => true))
      request.flush({ episodes: [] })
  })

  // Playtest (Duo, Dec 6): the picker or a swipe turned the chapter and the
  // new one stopped at 0:00; only ⏭ played on.
  it("plays on in the chapter turned to by any means while playing, not when paused", async () => {
    await listen()
    tap(toggle())
    const player = TestBed.inject(PodcastPlayerService)
    expect(player.playing()).toBe(true)
    // The reader navigates (picker, swipe, header arrow): no card ⏭ involved.
    render("exo", 6)
    await answer([genesis6], 6)
    TestBed.tick()
    expect(audio().src).toBe(`${genesis6.url}#t=280.8`)
    expect(audio().paused).toBe(false)
    // Paused, the next chapter stays paused.
    tap(toggle())
    expect(player.playing()).toBe(false)
    render("exo", 7)
    await answer([{ ...genesis6, start: 492.1, end: 700 }], 7)
    TestBed.tick()
    expect(player.playing()).toBe(false)
  })

  // The same playtest, the other way: a +365 day paused on Salmo 104 became
  // «Job 38 / João 15» once a chapter's ▶ played over it, still «through».
  it("ends a +365 day left paused when ▶ plays another chapter", async () => {
    await listen()
    const player = TestBed.inject(PodcastPlayerService)
    const plan = TestBed.inject(Mais365Service)
    plan.active.set({
      day: 9,
      title: "Outro dia",
      theme: "Outro dia",
      url: "https://anchor.fm/s/x/podcast/play/9.m4a",
      duration: 1103,
      readings: [],
      reflection: 900,
    })
    player.throughEpisode.set(true)
    const end = vi.spyOn(plan, "end")
    tap(toggle())
    expect(end).toHaveBeenCalled()
    plan.active.set(null)
  })

  // Offline: ▶ did nothing and said nothing.
  it("says so when the stream can't load", async () => {
    const show = vi.spyOn(TestBed.inject(ToastService), "show")
    await listen()
    tap(toggle())
    audio().dispatchEvent(new Event("error"))
    expect(show).toHaveBeenCalledWith(
      "Não foi possível ouvir este capítulo. Verifique a ligação à internet.",
    )
    expect(TestBed.inject(PodcastPlayerService).current()).toBeNull()
  })

  it("blames the +365 when it is a day's stream that can't load", async () => {
    const show = vi.spyOn(TestBed.inject(ToastService), "show")
    TestBed.inject(PodcastPlayerService).throughEpisode.set(true)
    await listen()
    tap(toggle())
    audio().dispatchEvent(new Event("error"))
    expect(show).toHaveBeenCalledWith(
      "Não foi possível ouvir o +365. Verifique a ligação à internet.",
    )
  })

  // Leaving the reader (for search, say) doesn't stop it: search says what
  // plays and pauses it. Hidden from the menu, the reader lets it go.
  it("plays on when the reader leaves for search or another chapter", async () => {
    const url = vi.spyOn(TestBed.inject(Router), "url", "get")
    url.mockReturnValue("/search")
    await listen()
    tap(toggle())
    const stream = audio()
    fixture.destroy()
    expect(stream.paused).toBe(false)
    expect(TestBed.inject(PodcastPlayerService).current()).not.toBeNull()

    url.mockReturnValue("/gen/2")
    fixture = TestBed.createComponent(AutoScrollControlsComponent)
    fixture.detectChanges()
    fixture.destroy()
    expect(stream.paused).toBe(false)
  })

  // The index, the books, the plan's page: nothing there to pause it with.
  it("pauses a chapter's audio when the reader leaves for a page without a player", async () => {
    vi.spyOn(TestBed.inject(Router), "url", "get").mockReturnValue("/indice")
    await listen()
    tap(toggle())
    const stream = audio()
    fixture.destroy()
    expect(stream.paused).toBe(true)
  })

  it("tells the pages a chapter's audio plays on in", () => {
    expect(keepsChapterAudio("/search?q=luz")).toBe(true)
    expect(keepsChapterAudio("/gen/2")).toBe(true)
    expect(keepsChapterAudio("/")).toBe(true)
    expect(keepsChapterAudio("/indice")).toBe(false)
    expect(keepsChapterAudio("/indice/fe")).toBe(false)
    expect(keepsChapterAudio("/livros")).toBe(false)
    expect(keepsChapterAudio("/mais365?dia=3")).toBe(false)
  })

  // Playtest: on a weak signal ⏸ showed at 0:00 for seconds with nothing heard.
  // Owner: swiped away while listening, the player came back as nothing.
  it("keeps the touch on the mini and the slider thumb, so the page can't scroll away a drag", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    player.lastHeard = { url: day3.url, start: day3.start, at: 120 }
    localStorage.setItem("audioCollapsed", "true")
    render("exo", 5)
    await answer([day3])
    fixture.detectChanges()
    localStorage.removeItem("audioCollapsed")
    const touch = (selector: string) =>
      getComputedStyle(find(selector) as Element).touchAction
    expect(touch(".audio-mini")).toBe("none")
    player.collapsed.set(false)
    fixture.detectChanges()
    expect(touch(".audio-position")).toBe("none")
  })

  it("brings back the chapter left playing, paused where it was", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    player.lastHeard = { url: day3.url, start: day3.start, at: 120 }
    // Left tucked last time: brought back as the mini player (owner).
    localStorage.setItem("audioCollapsed", "true")
    render("exo", 5)
    await answer([day3])
    fixture.detectChanges()
    localStorage.removeItem("audioCollapsed")
    // Opened, the card says where.
    expect(find(".audio-mini")).not.toBeNull()
    player.collapsed.set(false)
    fixture.detectChanges()
    expect(find(".audio-player")).not.toBeNull()
    expect(player.playing()).toBe(false)
    // Blind test: the card said 0:00 till ▶; it says where ▶ will start.
    const times = () =>
      Array.from(document.querySelectorAll(".audio-time")).map((each) =>
        each.textContent?.trim(),
      )
    expect(times()).toEqual(["1:03", "−2:40"])
    // Its thumb there too, not pinned to the end by a 1 s range (review).
    const thumb = document.querySelector(
      ".audio-position input",
    ) as HTMLInputElement
    expect(Number(thumb.max)).toBe(day3.end)
    expect(Number(thumb.value)).toBe(120)
    tap(toggle())
    expect(audio().src).toBe(`${day3.url}#t=120`)
    // Once: not again on the next chapter's visit.
    expect(player.lastHeard).toBeNull()
  })

  // Owner: met again after other chapters, a chapter's player opened at
  // where it was left days before, not 0:00.
  it("brings back the place left only in the chapter the app opens on", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    localStorage.setItem(
      "audioLast",
      JSON.stringify({ url: day3.url, start: day3.start, at: 120 }),
    )
    player.lastHeard = { url: day3.url, start: day3.start, at: 120 }
    render("exo", 6)
    await answer(
      [{ ...day3, url: "https://anchor.fm/s/x/podcast/play/9.m4a" }],
      6,
    )
    expect(player.lastHeard).toBeNull()
    expect(localStorage.getItem("audioLast")).toBeNull()

    render("exo", 5)
    await answer([day3])
    expect(player.mode()).not.toBe("audio")
    player.mode.set("audio")
    fixture.detectChanges()
    expect(document.querySelector(".audio-time")?.textContent?.trim()).toBe(
      "0:00",
    )
  })

  // Review: an offline launch on the chapter left turned the failed lookup
  // into «no audio» and erased the saved place.
  it("keeps the saved place when the chapter's lookup fails", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    const saved = JSON.stringify({ url: day3.url, start: day3.start, at: 120 })
    localStorage.setItem("audioLast", saved)
    player.lastHeard = { url: day3.url, start: day3.start, at: 120 }
    render("exo", 5)
    await answer(null)
    expect(player.lastHeard).not.toBeNull()
    expect(localStorage.getItem("audioLast")).toBe(saved)
  })

  // Kept after a failed lookup, a later chapter began by itself.
  it("forgets «Ouvir» once the lookup fails", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    player.playOnOpen.set(true)
    player.mode.set("audio")
    try {
      render("exo", 5)
      await answer(null)
      TestBed.tick()
      expect(player.playOnOpen()).toBe(false)
    } finally {
      player.mode.set("scroll")
    }
  })

  // Blind tests: «Ouvir este capítulo» opened a paused card at 0:00.
  it("plays at once when «Ouvir este capítulo» opens it", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    const toggle = vi.spyOn(fixture.componentInstance, "toggleAudio")
    player.playOnOpen.set(true)
    player.mode.set("audio")
    try {
      render("exo", 5)
      await answer([day3])
      fixture.detectChanges()
      expect(toggle).toHaveBeenCalledTimes(1)
      expect(player.playOnOpen()).toBe(false)
    } finally {
      player.mode.set("scroll")
    }
  })

  // Review: in a chapter read in parts, the saved second (a stream's, in a
  // later part) was shown as a time into the whole chapter.
  it("shows the place saved in a later part as its time into the chapter", async () => {
    const first: ChapterEpisode = { ...day3, range: [1, 2], start: 58, end: 70 }
    const second: ChapterEpisode = {
      ...day3,
      day: 4,
      url: "https://anchor.fm/s/x/podcast/play/4.m4a",
      range: [3, 3],
      start: 500,
      end: 520,
    }
    TestBed.inject(PodcastPlayerService).lastHeard = {
      url: second.url,
      start: second.start,
      at: 510,
    }
    render("exo", 5)
    await answer([first, second])
    // Brought back as the mini player (owner); opened, the card says where.
    TestBed.inject(PodcastPlayerService).collapsed.set(false)
    fixture.detectChanges()
    const times = Array.from(document.querySelectorAll(".audio-time")).map(
      (each) => each.textContent?.trim(),
    )
    // 12 s of the first part, then 10 s into the second: 0:22 of 0:32.
    expect(times).toEqual(["0:22", "−0:10"])
  })

  // Review: it saved on every timeupdate (~4 a second), not every 5 s.
  it("keeps the chapter's place every 5 s, not on every timeupdate", async () => {
    await listen()
    tap(toggle())
    TestBed.tick()
    const stream = audio()
    const writes = vi.spyOn(Storage.prototype, "setItem")
    for (const at of [60, 60.25, 60.5, 60.75, 61, 61.5, 62, 63, 64]) {
      stream.currentTime = at
      stream.dispatchEvent(new Event("timeupdate"))
      TestBed.tick()
    }
    const saves = writes.mock.calls.filter(([key]) => key === "audioLast")
    expect(saves.length).toBeLessThanOrEqual(1)
    stream.currentTime = 66
    stream.dispatchEvent(new Event("timeupdate"))
    TestBed.tick()
    expect(
      writes.mock.calls.filter(([key]) => key === "audioLast").length,
    ).toBe(saves.length + 1)
  })

  it("forgets the chapter left playing once it ends or is closed", async () => {
    await listen()
    tap(toggle())
    TestBed.tick()
    expect(localStorage.getItem("audioLast")).not.toBeNull()
    const player = TestBed.inject(PodcastPlayerService)
    // Review: a seek still loading went on to move the next stream.
    ;(player as unknown as { loadingAt?: number }).loadingAt = 150
    player.stop()
    expect(localStorage.getItem("audioLast")).toBeNull()
    expect(
      (player as unknown as { loadingAt?: number }).loadingAt,
    ).toBeUndefined()
  })

  // Review: a chapter played to its end came back at it, and ▶ stopped at once.
  it("keeps no place for a chapter played to its end", async () => {
    await listen()
    tap(toggle())
    TestBed.tick()
    expect(localStorage.getItem("audioLast")).not.toBeNull()
    const stream = audio()
    stream.currentTime = 280.8
    stream.dispatchEvent(new Event("timeupdate"))
    stream.dispatchEvent(new Event("pause"))
    TestBed.tick()
    expect(localStorage.getItem("audioLast")).toBeNull()
  })

  // Owner: the reader's ‹ › arrows into the card, as ⏮ ⏭ for the chapters.
  it("turns the chapter from the card's ⏮ ⏭", async () => {
    fixture.componentRef.setInput("chapterCount", 40)
    await listen()
    fixture.detectChanges()
    const steps: number[] = []
    fixture.componentInstance.chapterStep.subscribe((by) => steps.push(by))
    const back = find(".plan-back") as HTMLButtonElement
    const on = find(".plan-skip") as HTMLButtonElement
    expect(back.getAttribute("aria-label")).toBe("Voltar a Êxodo 4")
    expect(on.getAttribute("aria-label")).toBe("Saltar para Êxodo 6")
    on.click()
    back.click()
    expect(steps).toEqual([1, -1])
  })

  it("shows ▶ loading until the stream sounds, and again while it stalls", async () => {
    await listen()
    tap(toggle())
    fixture.detectChanges()
    const button = () => find(".audio-player .audio-toggle") as HTMLElement
    expect(button().classList).toContain("buffering")
    expect(button().getAttribute("aria-busy")).toBe("true")
    audio().dispatchEvent(new Event("playing"))
    TestBed.tick()
    fixture.detectChanges()
    expect(button().classList).not.toContain("buffering")
    audio().dispatchEvent(new Event("waiting"))
    TestBed.tick()
    fixture.detectChanges()
    expect(button().classList).toContain("buffering")
    // Paused, nothing is loading for it.
    tap(toggle())
    fixture.detectChanges()
    expect(button().classList).not.toContain("buffering")
  })

  // Owner: continuous play. Heard to its end, the chapter goes on to the
  // next, which plays as it opens; off, it stops there as ever.
  describe("continuous play", () => {
    const turning = () => {
      Object.assign(TestBed.inject(BookService), {
        findBookById: () => ({ id: "exo" }),
        getUrlAbrv: () => "ex",
        getChapterUrlSegment: (n: number) => n,
      })
      fixture.componentRef.setInput("chapterCount", 40)
      return vi
        .spyOn(TestBed.inject(Router), "navigate")
        .mockResolvedValue(true)
    }
    const toTheEnd = () => {
      const stream = audio()
      stream.currentTime = 281
      stream.dispatchEvent(new Event("timeupdate"))
      TestBed.tick()
    }
    /** The chapters ahead looked up, for the apps' player asleep: none here. */
    const noneAhead = () => {
      for (const request of http.match((r) => r.url.includes("/audio/exo/")))
        request.flush({ episodes: [] })
    }
    afterEach(() => localStorage.removeItem("audioContinuous"))

    it("reads «Auto» with a skip_next icon, selected as Auto is", async () => {
      const player = TestBed.inject(PodcastPlayerService)
      await listen()
      const chip = document.querySelector(".audio-continuous") as HTMLElement
      expect(chip.textContent?.replace(/\s+/g, "")).toBe("Autoskip_next")
      expect(chip.querySelector("mat-icon")?.textContent).toBe("skip_next")
      expect(chip.classList).not.toContain("mdc-evolution-chip--selected")
      tap(find(".audio-continuous button"))
      expect(player.continuous()).toBe(true)
      expect(find(".audio-continuous")?.classList).toContain(
        "mdc-evolution-chip--selected",
      )
      expect(
        find(".audio-continuous button")?.getAttribute("aria-selected"),
      ).toBe("true")
    })

    // Review: a note opened in the breath didn't stop the page turning.
    it("waits for a note open over the text before going on", async () => {
      const navigate = turning()
      const player = TestBed.inject(PodcastPlayerService)
      await listen()
      tap(find(".audio-continuous button"))
      tap(toggle())
      noneAhead()
      toTheEnd()
      const release = player.hold()
      await new Promise((resolve) => setTimeout(resolve, 1600))
      expect(navigate).not.toHaveBeenCalled()
      release()
      await new Promise((resolve) => setTimeout(resolve, 1600))
      expect(lastCall(navigate)[0]).toEqual(["/", "ex", 6])
    })

    // Review: another tab started in the breath, and this one took over again.
    it("doesn't go on once another tab starts playing", async () => {
      const navigate = turning()
      const player = TestBed.inject(PodcastPlayerService)
      await listen()
      tap(find(".audio-continuous button"))
      tap(toggle())
      noneAhead()
      toTheEnd()
      player.interrupted.next()
      await new Promise((resolve) => setTimeout(resolve, 1600))
      expect(navigate).not.toHaveBeenCalled()
    })

    it("goes on to the next chapter, playing, at the end of one", async () => {
      const navigate = turning()
      const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), "announce")
      const player = TestBed.inject(PodcastPlayerService)
      await listen()
      tap(find(".audio-continuous button"))
      expect(player.continuous()).toBe(true)
      tap(toggle())
      noneAhead()
      toTheEnd()
      // A breath first (owner: 1.5 s), then on.
      expect(navigate).not.toHaveBeenCalled()
      await new Promise((resolve) => setTimeout(resolve, 1600))
      expect(lastCall(navigate)[0]).toEqual(["/", "ex", 6])
      // Reading on, not leaving: the way back stays.
      expect(lastCall(navigate)[1]).toEqual({ info: "chapter-step" })
      expect(announce).toHaveBeenCalledWith("A ouvir Êxodo 6")

      // There: it plays as it opens.
      render("exo", 6)
      await answer([genesis6], 6)
      noneAhead()
      expect(player.playing()).toBe(true)
      expect(player.current()?.start).toBe(genesis6.start)
    })

    // It went on to the next chapter with no player on screen.
    it("stays where it is when closed in the breath between chapters", async () => {
      const navigate = turning()
      const player = TestBed.inject(PodcastPlayerService)
      await listen()
      tap(find(".audio-continuous button"))
      tap(toggle())
      noneAhead()
      toTheEnd()
      player.mode.set("scroll")
      TestBed.tick()
      await new Promise((resolve) => setTimeout(resolve, 1600))
      expect(navigate).not.toHaveBeenCalled()
    })

    it("doesn't start a chapter closed while it was looked up", async () => {
      turning()
      const player = TestBed.inject(PodcastPlayerService)
      await listen()
      tap(find(".audio-continuous button"))
      tap(toggle())
      noneAhead()
      toTheEnd()
      await new Promise((resolve) => setTimeout(resolve, 1600))
      render("exo", 6)
      player.mode.set("scroll")
      const toggled = vi.spyOn(fixture.componentInstance, "toggleAudio")
      await answer([genesis6], 6)
      noneAhead()
      expect(toggled).not.toHaveBeenCalled()
    })

    // Owner: the 🌙 timer set for the chapter's end stops it there, not on.
    it("stops at the chapter's end with the sleep timer set for it", async () => {
      const navigate = turning()
      const player = TestBed.inject(PodcastPlayerService)
      await listen()
      tap(find(".audio-continuous button"))
      tap(toggle())
      noneAhead()
      tap(find(".audio-sleep"))
      ;(
        Array.from(document.querySelectorAll("[mat-menu-item]")).find((item) =>
          item.textContent?.includes("Fim do capítulo"),
        ) as HTMLElement
      ).click()
      fixture.detectChanges()
      expect(player.sleepLeft()).toBe("Fim do capítulo")
      // Its state beside the 🌙 (playtest), the whole of it said.
      expect(find(".audio-sleep-left")?.textContent?.trim()).toBe("Fim")
      expect(find(".audio-sleep")?.getAttribute("aria-label")).toBe(
        "Temporizador: parar no fim",
      )
      const show = vi.spyOn(TestBed.inject(ToastService), "show")
      toTheEnd()
      await new Promise((resolve) => setTimeout(resolve, 1600))
      expect(navigate).not.toHaveBeenCalled()
      expect(player.sleepLeft()).toBeNull()
      // It says so when it stops (playtest: it stopped silently).
      expect(show).toHaveBeenCalledWith("Parado pelo temporizador")
      fixture.detectChanges()
      expect(find(".audio-sleep-left")).toBeNull()
    })

    // Owner: a minute timer lasts to whichever comes first, it or the natural end.
    describe("minute sleep timer and the natural end", () => {
      const playing = async (auto: boolean) => {
        const navigate = turning()
        const player = TestBed.inject(PodcastPlayerService)
        const show = vi.spyOn(TestBed.inject(ToastService), "show")
        await listen()
        if (auto) tap(find(".audio-continuous button"))
        tap(toggle())
        noneAhead()
        vi.useFakeTimers()
        player.setSleep(15)
        return { navigate, player, show }
      }

      // Playtest: a minutes timer vanished when a chapter ended with Auto off.
      it("survives the chapter ending with Auto off, and stops the next sound", async () => {
        const { player, show } = await playing(false)
        await vi.advanceTimersByTimeAsync(5 * 60_000)
        toTheEnd()
        expect(typeof player.sleepAt()).toBe("number")
        expect(player.sleepLeft()).toBe("10 min")
        // Paused at the end: it waits, whatever time passes.
        await vi.advanceTimersByTimeAsync(60 * 60_000)
        expect(player.sleepLeft()).toBe("10 min")
        expect(show).not.toHaveBeenCalled()
        tap(toggle())
        await vi.advanceTimersByTimeAsync(10 * 60_000)
        expect(player.playing()).toBe(false)
        expect(player.sleepAt()).toBeNull()
        expect(show).toHaveBeenCalledWith("Parado pelo temporizador")
      })

      it("keeps counting into the next chapter with Auto on, then stops the sound", async () => {
        const { navigate, player, show } = await playing(true)
        toTheEnd()
        await vi.advanceTimersByTimeAsync(1600)
        expect(navigate).toHaveBeenCalled()
        expect(typeof player.sleepAt()).toBe("number")
        tap(toggle())
        await vi.advanceTimersByTimeAsync(15 * 60_000)
        expect(player.playing()).toBe(false)
        expect(player.sleepAt()).toBeNull()
        expect(show).toHaveBeenCalledWith("Parado pelo temporizador")
        for (const request of http.match((r) => r.url.includes("/audio/exo/")))
          if (!request.cancelled) request.flush({ episodes: [] })
      })

      it("survives the book's last chapter with Auto on", async () => {
        const { navigate, player, show } = await playing(true)
        fixture.componentRef.setInput("chapterCount", 5)
        toTheEnd()
        await vi.advanceTimersByTimeAsync(16 * 60_000)
        expect(navigate).not.toHaveBeenCalled()
        expect(player.sleepLeft()).toBe("15 min")
        expect(show).not.toHaveBeenCalled()
      })

      it("survives a +365 day's episode being over", async () => {
        const { player } = await playing(false)
        player.throughEpisode.set(true)
        audio().dispatchEvent(new Event("ended"))
        expect(typeof player.sleepAt()).toBe("number")
      })

      // Playtest: it counted in wall-clock while paused (15 → 4 min in 14).
      it("waits while the sound is paused, and goes on with it", async () => {
        const { player, show } = await playing(false)
        await vi.advanceTimersByTimeAsync(5 * 60_000)
        tap(toggle())
        expect(player.playing()).toBe(false)
        await vi.advanceTimersByTimeAsync(14 * 60_000)
        expect(player.sleepLeft()).toBe("10 min")
        expect(show).not.toHaveBeenCalled()
        tap(toggle())
        await vi.advanceTimersByTimeAsync(9 * 60_000)
        expect(player.playing()).toBe(true)
        await vi.advanceTimersByTimeAsync(60_000)
        expect(player.playing()).toBe(false)
        expect(player.sleepAt()).toBeNull()
        expect(show).toHaveBeenCalledWith("Parado pelo temporizador")
      })

      // Playtest: waking from the timer's pause said nothing.
      it("says it stopped when the page learns of it late, the sound already paused", async () => {
        const { player, show } = await playing(false)
        vi.setSystemTime(Date.now() + 15 * 60_000 + 1000)
        audio().dispatchEvent(new Event("pause"))
        expect(player.sleepAt()).toBeNull()
        expect(show).toHaveBeenCalledTimes(1)
        expect(show).toHaveBeenCalledWith("Parado pelo temporizador")
      })
    })

    // Review: a pause within 0.3 s of the part's end counted as the end.
    it("does not turn the chapter when the reader pauses just short of its end", async () => {
      const navigate = turning()
      await listen()
      tap(find(".audio-continuous button"))
      tap(toggle())
      noneAhead()
      audio().currentTime = 280.7
      tap(toggle())
      expect(TestBed.inject(PodcastPlayerService).playing()).toBe(false)
      await new Promise((resolve) => setTimeout(resolve, 1600))
      expect(navigate).not.toHaveBeenCalled()
    })

    // Review: a stream ending by itself pauses, then ends: the timer was
    // answered by the pause, and the end then turned the chapter anyway.
    it("honours «Fim do capítulo» when the stream ends by itself", async () => {
      const navigate = turning()
      const player = TestBed.inject(PodcastPlayerService)
      await listen()
      tap(find(".audio-continuous button"))
      tap(toggle())
      noneAhead()
      player.setSleep(-1)
      const show = vi.spyOn(TestBed.inject(ToastService), "show")
      const stream = audio()
      stream.currentTime = 280.8
      stream.dispatchEvent(new Event("pause"))
      stream.dispatchEvent(new Event("ended"))
      await new Promise((resolve) => setTimeout(resolve, 1600))
      expect(navigate).not.toHaveBeenCalled()
      expect(show).toHaveBeenCalledTimes(1)
      expect(show).toHaveBeenCalledWith("Parado pelo temporizador")
      expect(player.sleepAt()).toBeNull()
    })

    it("stops at the chapter's end when off", async () => {
      const navigate = turning()
      await listen()
      tap(toggle())
      toTheEnd()
      expect(navigate).not.toHaveBeenCalled()
      expect(TestBed.inject(PodcastPlayerService).playing()).toBe(false)
    })
  })

  // What plays as a +365 day's part: its drawn card's art.
  const asPlanDay = () => {
    const player = TestBed.inject(PodcastPlayerService)
    const current = player.current()
    if (current)
      player.adopt({
        ...current,
        art: { kind: "plan", day: 3, stage: "reading", title: "Êxodo 5" },
      })
    TestBed.tick()
  }

  // Owner, Dec 7: "no cover reported to system player": a chapter's drawn
  // cover too, as the apps' lock screen; the logo only while it draws.
  it("shows the system's player a chapter's drawn cover, then a +365 day's card", async () => {
    await listen()
    tap(toggle())
    const stream = audio()
    stream.currentTime = 200
    stream.dispatchEvent(new Event("timeupdate"))
    TestBed.tick()
    const src = () => navigator.mediaSession.metadata?.artwork[0]?.src
    await vi.waitFor(() => expect(src()).toMatch(/^blob:/), { timeout: 5000 })
    const chapterCover = src()
    asPlanDay()
    await vi.waitFor(
      () => {
        expect(src()).toMatch(/^blob:/)
        expect(src()).not.toBe(chapterCover)
      },
      { timeout: 5000 },
    )
  })

  // Review: a card the browser can't draw was drawn again on every
  // position update, for the whole of the playing.
  it("draws a card that can't be drawn once, not on every update", async () => {
    const toBlob = vi
      .spyOn(HTMLCanvasElement.prototype, "toBlob")
      .mockImplementation((done: BlobCallback) => done(null))
    await listen()
    tap(toggle())
    // The chapter's own cover first, then the day's card: each once.
    await vi.waitFor(() => expect(toBlob).toHaveBeenCalled(), {
      timeout: 5000,
    })
    toBlob.mockClear()
    asPlanDay()
    await vi.waitFor(() => expect(toBlob).toHaveBeenCalled(), {
      timeout: 5000,
    })
    const stream = audio()
    for (const time of [200, 201, 202]) {
      stream.currentTime = time
      stream.dispatchEvent(new Event("timeupdate"))
      TestBed.tick()
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    expect(toBlob).toHaveBeenCalledTimes(1)
  })

  // Battery: back to a part already drawn (⏮) is no new drawing.
  it("shows a card drawn before from the cache, not drawn again", async () => {
    const toBlob = vi.spyOn(HTMLCanvasElement.prototype, "toBlob")
    await listen()
    tap(toggle())
    const player = TestBed.inject(PodcastPlayerService)
    const as = (title: string) => {
      const current = player.current()
      if (current)
        player.adopt({
          ...current,
          art: { kind: "plan", day: 3, stage: "reading", title },
        })
      TestBed.tick()
    }
    const src = () => navigator.mediaSession.metadata?.artwork[0]?.src
    as("Êxodo 5")
    await vi.waitFor(() => expect(src()).toMatch(/^blob:/), { timeout: 5000 })
    const first = src()
    as("Êxodo 6")
    await vi.waitFor(() => expect(toBlob).toHaveBeenCalledTimes(2), {
      timeout: 5000,
    })
    await vi.waitFor(() => expect(src()).not.toBe(first), { timeout: 5000 })
    as("Êxodo 5")
    expect(src()).toBe(first)
    expect(toBlob).toHaveBeenCalledTimes(2)
  })

  // Review: stopped while its card drew, the same part played again kept
  // the app's icon (the card's key stayed, as if shown).
  it("draws the card again for a part stopped while it drew", async () => {
    await listen()
    tap(toggle())
    asPlanDay()
    TestBed.inject(PodcastPlayerService).stop()
    TestBed.tick()
    expect(navigator.mediaSession.metadata).toBeNull()
    // The first drawing done, and dropped.
    await new Promise((resolve) => setTimeout(resolve, 300))
    tap(toggle())
    asPlanDay()
    await vi.waitFor(
      () =>
        expect(navigator.mediaSession.metadata?.artwork[0]?.src).toMatch(
          /^blob:/,
        ),
      { timeout: 5000 },
    )
  })

  // Owner: battery. The system's player runs the position on itself: it was
  // told again on every timeupdate, four times a second.
  it("tells the system's player a position only when it drifts", async () => {
    const position = vi.spyOn(navigator.mediaSession, "setPositionState")
    await listen()
    tap(toggle())
    const stream = audio()
    stream.currentTime = 200
    stream.dispatchEvent(new Event("timeupdate"))
    TestBed.tick()
    const told = position.mock.calls.length
    expect(told).toBeGreaterThan(0)
    // A quarter of a second on, as the player itself runs it: not told again.
    stream.currentTime = 200.25
    stream.dispatchEvent(new Event("timeupdate"))
    TestBed.tick()
    expect(position.mock.calls.length).toBe(told)
    // A jump: told.
    stream.currentTime = 230
    stream.dispatchEvent(new Event("timeupdate"))
    TestBed.tick()
    expect(position.mock.calls.length).toBe(told + 1)
    expect(lastCall(position)[0]?.position).toBeCloseTo(230 - 56.5)
  })

  it("shows the system's player the chapter's own time, and seeks within it", async () => {
    const position = vi.spyOn(navigator.mediaSession, "setPositionState")
    const handlers = new Map<string, MediaSessionActionHandler | null>()
    vi.spyOn(navigator.mediaSession, "setActionHandler").mockImplementation(
      (action, handler) => void handlers.set(action, handler),
    )
    await listen()
    tap(toggle())
    const stream = audio()
    stream.currentTime = 200
    stream.dispatchEvent(new Event("timeupdate"))
    TestBed.tick()
    // Génesis 6: 56.5 to 280.8 in the episode.
    expect(lastCall(position)[0]).toEqual({
      duration: 280.8 - 56.5,
      position: 200 - 56.5,
      playbackRate: 1,
    })
    expect(navigator.mediaSession.metadata?.title).toBe("Êxodo 5")

    handlers.get("seekto")?.({ action: "seekto", seekTime: 30 })
    expect(stream.currentTime).toBe(86.5)
    // The headphones' or lock screen's skip, with no offset: the app's 15 s.
    handlers.get("seekforward")?.({ action: "seekforward" })
    expect(stream.currentTime).toBe(101.5)
  })

  // Review: ⏮ ⏭ registered for every stream showed dead track buttons in
  // ±15 s's place for a plain chapter.
  it("gives the system's player ±15 s for a chapter, ⏮ ⏭ only in a +365 day", async () => {
    const handlers = new Map<string, MediaSessionActionHandler | null>()
    vi.spyOn(navigator.mediaSession, "setActionHandler").mockImplementation(
      (action, handler) => void handlers.set(action, handler),
    )
    await listen()
    tap(toggle())
    const stream = audio()
    stream.currentTime = 200
    stream.dispatchEvent(new Event("timeupdate"))
    TestBed.tick()
    expect(handlers.get("nexttrack") ?? null).toBeNull()
    expect(handlers.get("previoustrack") ?? null).toBeNull()
    expect(handlers.get("seekforward")).toBeTruthy()
    TestBed.inject(PodcastPlayerService).throughEpisode.set(true)
    stream.currentTime = 201
    stream.dispatchEvent(new Event("timeupdate"))
    TestBed.tick()
    expect(handlers.get("nexttrack")).toBeTruthy()
    expect(handlers.get("previoustrack")).toBeTruthy()
  })

  // «Ouvir e ler» plays the episode's own intro first: no reading yet (the
  // plan's stage is null), and the card showed it stopped, ▶ skipping it.
  it("scrolls the card's title only when it overflows its line", async () => {
    await listen()
    const player = TestBed.inject(PodcastPlayerService)
    const plan = TestBed.inject(Mais365Service)
    const intro = (title: string) => ({
      day: 3,
      title,
      theme: title,
      url: day3.url,
      duration: 1103,
      readings: [],
      reflection: 0,
    })
    plan.active.set(intro("A Arca"))
    player.toggle({ ...day3, start: 0 })
    TestBed.tick()
    fixture.detectChanges()
    expect(find(".audio-caption")?.textContent?.trim()).toBe("+365 · A Arca")
    expect(find(".audio-caption.marquee")).toBeNull()
    // In the title's colour, not the one styles.css paints spans.
    expect(
      getComputedStyle(find(".audio-caption > span") as Element).color,
    ).toBe(getComputedStyle(find(".audio-caption") as Element).color)
    plan.active.set(intro("Uma introdução com um título comprido ".repeat(8)))
    TestBed.tick()
    fixture.detectChanges()
    TestBed.tick()
    fixture.detectChanges()
    const line = find(".audio-caption.marquee") as HTMLElement | null
    expect(line).not.toBeNull()
    expect(
      Number.parseFloat(line?.style.getPropertyValue("--caption-shift") ?? ""),
    ).toBeGreaterThan(0)
    plan.active.set(intro("A Arca"))
    TestBed.tick()
    fixture.detectChanges()
    TestBed.tick()
    fixture.detectChanges()
    expect(find(".audio-caption.marquee")).toBeNull()

    // Changed while tucked away, then expanded.
    player.collapsed.set(true)
    fixture.detectChanges()
    plan.active.set(intro("Uma introdução com um título comprido ".repeat(8)))
    TestBed.tick()
    fixture.detectChanges()
    player.collapsed.set(false)
    fixture.detectChanges()
    TestBed.tick()
    fixture.detectChanges()
    expect(find(".audio-caption.marquee")).not.toBeNull()
  })

  it("plays a day's intro on the card as the day's own", async () => {
    // ⏭ into the first reading follows it to its chapter.
    vi.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true)
    await listen()
    const player = TestBed.inject(PodcastPlayerService)
    player.throughEpisode.set(true)
    const reading = (chapter: number, start: number) => ({
      bookId: "exo",
      bookName: "Êxodo",
      chapter,
      episode: { ...day3, start },
    })
    TestBed.inject(Mais365Service).active.set({
      day: 3,
      title: "A Arca de Noé",
      theme: "A Arca de Noé",
      url: day3.url,
      duration: 1103,
      readings: [reading(5, 56.5), reading(6, 280.8)],
      reflection: 900,
    })
    player.toggle({ ...day3, start: 0 })
    const stream = audio()
    stream.currentTime = 10
    stream.dispatchEvent(new Event("timeupdate"))
    TestBed.tick()
    fixture.detectChanges()
    expect(TestBed.inject(Mais365Service).stage()).toBeNull()
    expect(toggle()?.getAttribute("aria-label")).toBe("Pausar o +365")
    // Named once, as what it is.
    expect(find(".audio-caption")?.textContent?.trim()).toBe(
      "+365 · Dia 3 · Introdução",
    )
    // The day's transport, not ⇅: ⏭ goes past the intro to its first reading.
    expect(find(".mode-toggle")).toBeNull()
    const next = find(".plan-skip")
    expect(next?.disabled).toBe(false)
    tap(next)
    expect(stream.currentTime).toBe(56.5)
  })

  // Owner: one player. On the +365 page (no chapter open) it's the day's,
  // as the page's own card was: what plays, ▶ ⏭ ✕, and the stage's span.
  describe("on the +365 page, with no chapter open", () => {
    const reading = (chapter: number, start: number, end: number) => ({
      bookId: "exo",
      bookName: "Êxodo",
      chapter,
      episode: { ...day3, start, end },
    })
    const day = {
      day: 3,
      title: "A Arca de Noé",
      theme: "A Arca de Noé",
      url: day3.url,
      duration: 1344,
      readings: [reading(5, 56.5, 280.8), reading(6, 280.8, 492.1)],
      reflection: 900,
      prayer: 1240,
    }
    const slider = () =>
      find("input[matSliderThumb]") as unknown as HTMLInputElement
    let stream: HTMLAudioElement
    const at = (seconds: number) => {
      stream.currentTime = seconds
      stream.dispatchEvent(new Event("timeupdate"))
      TestBed.tick()
      fixture.detectChanges()
    }

    beforeEach(() => {
      vi.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true)
      fixture.componentRef.setInput("noText", true)
      fixture.detectChanges()
    })

    // The stage is already the next reading's there: −15 s jumped ahead to it.
    it("goes back into the reading just ended, from the jingle after it", async () => {
      const player = TestBed.inject(PodcastPlayerService)
      player.throughEpisode.set(true)
      player.mode.set("audio")
      TestBed.inject(Mais365Service).active.set({
        ...day,
        readings: [reading(5, 56.5, 357.5), reading(6, 362.5, 492.1)],
      })
      player.toggle({ ...day3, start: 0, end: 56.5 })
      stream = audio()
      at(300)
      at(359)
      tap(byLabel("Recuar 15 segundos"))
      expect(stream.currentTime).toBe(344)
    })

    it("draws nothing while no day plays", () => {
      expect(find(".auto-scroll-controls")).toBeNull()
    })

    it("resumes a day paused in its intro, over the intro's span", async () => {
      // «Ouvir e ler» pressed on the page's day card, which then says «Pausar».
      ;(document.activeElement as HTMLElement | null)?.blur()
      // As Mais365Service.start(day, 0, "plan", true) leaves it.
      const player = TestBed.inject(PodcastPlayerService)
      player.throughEpisode.set(true)
      player.mode.set("audio")
      TestBed.inject(Mais365Service).active.set(day)
      player.toggle({ ...day3, start: 0, end: 56.5, title: "Introdução" })
      stream = audio()
      at(10)
      // Focus lost with the button pressed: on ▶, as when a day turns the reader.
      await fixture.whenStable()
      expect(document.activeElement).toBe(toggle())
      tap(toggle())
      expect(stream.paused).toBe(true)
      expect(find(".audio-caption")?.textContent?.trim()).toBe(
        "+365 · Dia 3 · Introdução",
      )
      expect(toggle()?.disabled).toBe(false)
      expect(toggle()?.getAttribute("aria-label")).toBe("Ouvir o +365")
      expect(slider().min).toBe("0")
      expect(slider().max).toBe("56.5")
      tap(toggle())
      expect(stream.paused).toBe(false)
      // Past the intro, to the first reading.
      tap(byLabel("Saltar para Êxodo 5"))
      expect(stream.currentTime).toBe(56.5)
    })

    it("splits the reflection from the Magnificat, each its own span", () => {
      const player = TestBed.inject(PodcastPlayerService)
      player.throughEpisode.set(true)
      player.mode.set("audio")
      TestBed.inject(Mais365Service).active.set(day)
      player.toggle(day.readings[0].episode)
      stream = audio()
      at(950)
      expect(find(".audio-caption")?.textContent?.trim()).toBe(
        "+365 · Dia 3 · Reflexão",
      )
      expect(slider().min).toBe("900")
      expect(slider().max).toBe("1240")
      expect(byLabel("Voltar a Êxodo 6")).toBeTruthy()
      tap(byLabel("Saltar para o Magnificat"))
      expect(stream.currentTime).toBe(1240)
      at(1243)
      expect(find(".audio-caption")?.textContent?.trim()).toBe(
        "+365 · Dia 3 · Magnificat",
      )
      expect(slider().min).toBe("1240")
      expect(slider().max).toBe("1344")
      expect(find("button.plan-skip")?.getAttribute("aria-label")).toBe(
        "Nada a seguir",
      )
      // Back 15 s stays in the Magnificat; ⏮ goes back to the reflection.
      tap(byLabel("Recuar 15 segundos"))
      expect(stream.currentTime).toBe(1240)
      tap(byLabel("Voltar à reflexão"))
      expect(stream.currentTime).toBe(900)
      // ✕ ends the day: the mini's, as on a chapter (the card has ⌄ and 🌙 on top).
      tap(find(".audio-grabber"))
      tap(byLabel("Terminar"))
      expect(TestBed.inject(Mais365Service).active()).toBeNull()
    })

    it("offers «Fim do dia», not the chapter's end, on the 🌙 in a day", async () => {
      const player = TestBed.inject(PodcastPlayerService)
      player.throughEpisode.set(true)
      player.mode.set("audio")
      TestBed.inject(Mais365Service).active.set(day)
      player.toggle(day.readings[0].episode)
      stream = audio()
      at(950)
      tap(find(".audio-sleep"))
      await fixture.whenStable()
      expect(
        Array.from(
          document.querySelectorAll<HTMLElement>(".mat-mdc-menu-item"),
          (el) => el.textContent?.trim(),
        ),
      ).toEqual([
        "15 minutos",
        "30 minutos",
        "45 minutos",
        "60 minutos",
        "Fim do dia",
      ])
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
    })
  })

  // Chrome's autofill sends a keydown with no key: it threw.
  it("lets a keydown with no key pass", async () => {
    await listen()
    expect(() =>
      fixture.componentInstance.onPlayKey(
        new Event("keydown") as KeyboardEvent,
      ),
    ).not.toThrow()
  })

  // A desktop's shortcut, as video and podcast sites have it.
  it("plays and pauses with K, but not while typing", async () => {
    await listen()
    const press = (target: EventTarget, init: KeyboardEventInit = {}) =>
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key: "k", bubbles: true, ...init }),
      )
    press(window)
    fixture.detectChanges()
    expect(toggle()?.getAttribute("aria-label")).toBe("Pausar Êxodo 5")
    press(window, { metaKey: true })
    fixture.detectChanges()
    expect(toggle()?.getAttribute("aria-label")).toBe("Pausar Êxodo 5")
    const field = document.createElement("input")
    document.body.append(field)
    press(field)
    field.remove()
    fixture.detectChanges()
    expect(toggle()?.getAttribute("aria-label")).toBe("Pausar Êxodo 5")
    press(window)
    fixture.detectChanges()
    expect(toggle()?.getAttribute("aria-label")).toBe("Ouvir Êxodo 5")
  })

  // K is the verse before there: one press moved the verse and played.
  it("leaves K to study mode, and does not claim it", async () => {
    await listen()
    fixture.componentRef.setInput("inColumn", true)
    fixture.detectChanges()

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "k" }))
    fixture.detectChanges()

    expect(toggle()?.getAttribute("aria-label")).toBe("Ouvir Êxodo 5")
    expect(toggle()?.hasAttribute("aria-keyshortcuts")).toBe(false)
    expect(toggle()?.title).toBe("Ouvir")
  })

  // The web's card ends a day as the apps' does: ✕ in the mode switch's place.
  it("ends the day from ✕ on the web", async () => {
    await listen()
    const player = TestBed.inject(PodcastPlayerService)
    player.throughEpisode.set(true)
    const plan = TestBed.inject(Mais365Service)
    plan.active.set({
      day: 3,
      title: "A Arca de Noé",
      theme: "A Arca de Noé",
      url: day3.url,
      duration: 1103,
      readings: [
        {
          bookId: "exo",
          bookName: "Êxodo",
          chapter: 5,
          episode: { ...day3, start: 56.5 },
        },
      ],
      reflection: 900,
    })
    player.toggle({ ...day3, start: 56.5 })
    const stream = audio()
    stream.currentTime = 60
    stream.dispatchEvent(new Event("timeupdate"))
    TestBed.tick()
    fixture.detectChanges()
    expect(modeToggle()).toBeNull()
    const closed = vi.fn()
    fixture.componentInstance.playerClosed.subscribe(closed)
    tap(find(".audio-grabber"))
    tap(byLabel("Terminar"))
    expect(plan.active()).toBeNull()
    expect(player.mode()).toBe("scroll")
    // Let go, not paused: the system's player has nothing to resume.
    expect(player.current()).toBeNull()
    TestBed.tick()
    expect(navigator.mediaSession.metadata).toBeNull()
    expect(closed).toHaveBeenCalled()
  })

  // Owner: the lock screen counted the whole day (1:31 / −20:54) while the
  // card counted the reading (0:47 / −4:12). By stage, as the card.
  it("shows the system's player a day's stage, as the card does, and seeks in it", async () => {
    await listen()
    const chrome = TestBed.inject(NativeChromeService)
    const setMedia = vi.spyOn(chrome, "setMedia")
    const player = TestBed.inject(PodcastPlayerService)
    player.throughEpisode.set(true)
    const plan = TestBed.inject(Mais365Service)
    plan.active.set({
      day: 3,
      title: "A Arca de Noé",
      theme: "A Arca de Noé",
      url: day3.url,
      duration: 1103,
      readings: [
        { bookId: "exo", bookName: "Êxodo", chapter: 5, episode: day3 },
      ],
      reflection: 900,
    })
    player.toggle(day3)
    const stream = audio()
    const at = (seconds: number) => {
      stream.currentTime = seconds
      stream.dispatchEvent(new Event("timeupdate"))
      TestBed.tick()
    }
    at(200)
    // The reading: 56.5 to 280.8.
    expect(lastCall(setMedia)[0]).toEqual(
      expect.objectContaining({ position: 144, duration: 224 }),
    )
    at(950)
    // The reflection: 900 to the end.
    expect(lastCall(setMedia)[0]).toEqual(
      expect.objectContaining({ position: 50, duration: 203 }),
    )
    const asks = Reflect.get(
      chrome,
      "actionSubject",
    ) as Subject<NativeChromeAction>
    asks.next({ id: "media-seek", seconds: 30 })
    expect(stream.currentTime).toBe(930)
    // ⏮ ⏭ on the lock screen step through the day's parts (owner).
    expect(lastCall(setMedia)[0]?.tracks).toBe(true)
    asks.next({ id: "media-previous" })
    expect(stream.currentTime).toBe(56.5)
    stream.dispatchEvent(new Event("timeupdate"))
    TestBed.tick()
    asks.next({ id: "media-next" })
    expect(stream.currentTime).toBe(900)
  })

  // Owner: the car's ⏮ ⏭ did nothing while a chapter played.
  it("turns the chapter on the system's ⏮ ⏭ for a chapter's audio", async () => {
    fixture.componentRef.setInput("chapterCount", 40)
    await listen()
    tap(toggle())
    const turned: number[] = []
    fixture.componentInstance.chapterStep.subscribe((by) => turned.push(by))
    const asks = Reflect.get(
      TestBed.inject(NativeChromeService),
      "actionSubject",
    ) as Subject<NativeChromeAction>
    asks.next({ id: "media-next" })
    asks.next({ id: "media-previous" })
    expect(turned).toEqual([1, -1])
  })

  // Past an end, ⏮ ⏭ reached the introduction or nothing, and stopped the audio.
  it("ignores the system's ⏭ on the last chapter", async () => {
    fixture.componentRef.setInput("chapterCount", 5)
    await listen()
    tap(toggle())
    const turned: number[] = []
    fixture.componentInstance.chapterStep.subscribe((by) => turned.push(by))
    const asks = Reflect.get(
      TestBed.inject(NativeChromeService),
      "actionSubject",
    ) as Subject<NativeChromeAction>
    asks.next({ id: "media-next" })
    asks.next({ id: "media-previous" })
    expect(turned).toEqual([-1])
  })

  it("names a chapter's card by the chapter, saying nothing of timings it has", async () => {
    await listen([
      {
        ...day3,
        verses: [
          [1, 57],
          [2, 70],
        ],
      },
    ])
    expect(find(".audio-caption")?.textContent?.trim()).toBe("Êxodo 5")
  })

  it("says the day and the reading's place in it, and steps through its readings", async () => {
    const navigate = vi
      .spyOn(TestBed.inject(Router), "navigate")
      .mockResolvedValue(true)
    // As Mais365Service.start() sets it: the day plays through its chapters.
    TestBed.inject(PodcastPlayerService).throughEpisode.set(true)
    await listen()
    tap(toggle())
    // A chapter heard on its own is named as the chapter; this one has no timings.
    expect(find(".audio-caption")?.textContent?.trim()).toBe(
      "Êxodo 5 · sem texto acompanhado",
    )
    const reading = (chapter: number, start: number) => ({
      bookId: "exo",
      bookName: "Êxodo",
      chapter,
      episode: { ...day3, start },
    })
    // On the reading being heard: the day turns it on to the next.
    vi.spyOn(TestBed.inject(Router), "url", "get").mockReturnValue("/exo/5")
    TestBed.inject(Mais365Service).active.set({
      day: 3,
      title: "A Arca de Noé",
      theme: "A Arca de Noé",
      url: day3.url,
      duration: 1103,
      readings: [reading(4, 0), reading(5, 56.5), reading(6, 280.8)],
      reflection: 900,
    })
    const stream = audio()
    stream.currentTime = 60
    stream.dispatchEvent(new Event("timeupdate"))
    TestBed.tick()
    fixture.detectChanges()
    // A day's reading says the day.
    expect(find(".audio-caption")?.textContent?.trim()).toBe(
      "+365 · Dia 3 · Êxodo 5",
    )
    // Stepping through the day's readings, in place of the mode switch.
    expect(modeToggle()).toBeNull()
    tap(byLabel("Saltar para Êxodo 6"))
    expect(stream.currentTime).toBe(280.8)
    TestBed.tick()
    expect(lastCall(navigate)[0]).toEqual(["/", "exo", 6])
    fixture.detectChanges()
    // Still on Êxodo 5 (the stubbed router turned nothing): the card plays
    // and names the reading heard, and marks nothing in the chapter open.
    expect(find(".audio-caption")?.textContent?.trim()).toBe(
      "+365 · Dia 3 · Êxodo 6",
    )
    expect(toggle()?.getAttribute("aria-label")).toBe("Pausar o +365")
    expect(byLabel("Recuar 15 segundos")?.disabled).toBe(false)
    expect(
      (
        fixture.componentInstance as unknown as { heardHere: () => boolean }
      ).heardHere(),
    ).toBe(false)
    tap(toggle())
    expect(stream.paused).toBe(true)
    expect(stream.currentTime).toBe(280.8)
    tap(toggle())
    tap(byLabel("Voltar a Êxodo 5"))
    expect(stream.currentTime).toBe(56.5)
  })

  it("tells Umami each start of playback and each new speed", async () => {
    const track = vi.mocked(TestBed.inject(AnalyticsService).track)
    await listen()
    tap(toggle())
    TestBed.tick()
    // A chapter's own audio is the chapter's, not the podcast's (owner).
    expect(track).toHaveBeenCalledWith(
      "chapter_play",
      expect.objectContaining({ day: 3, title: "Êxodo 5", rate: 1 }),
    )
    expect(track).not.toHaveBeenCalledWith("podcast_play", expect.anything())
    // A day of the plan heard through: the podcast.
    tap(toggle())
    TestBed.inject(PodcastPlayerService).throughEpisode.set(true)
    tap(toggle())
    TestBed.tick()
    expect(track).toHaveBeenCalledWith(
      "podcast_play",
      expect.objectContaining({ day: 3 }),
    )
    TestBed.inject(PodcastPlayerService).setRate(1.1)
    expect(track).toHaveBeenCalledWith("podcast_speed", { rate: 1.1 })
  })

  // For the › arrow set on top of the card on a phone held sideways.
  it("publishes the card's height for what sits on top of it", async () => {
    await listen()
    await new Promise((resolve) => requestAnimationFrame(resolve))
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const card = (find(".audio-player") as HTMLElement).getBoundingClientRect()
    expect(
      document.documentElement.style.getPropertyValue(
        "--audio-card-live-height",
      ),
    ).toBe(`${Math.round(card.height)}px`)
    fixture.destroy()
    expect(
      document.documentElement.style.getPropertyValue(
        "--audio-card-live-height",
      ),
    ).toBe("")
  })

  // The lock screen: a chapter is the Bible's, only a day of the plan +365's.
  it("names a chapter's audio the Bible's, and a plan day's +365's", async () => {
    await listen()
    tap(toggle())
    TestBed.tick()
    expect(navigator.mediaSession.metadata?.artist).toBe("Bíblia Sagrada")
    const player = TestBed.inject(PodcastPlayerService)
    player.throughEpisode.set(true)
    player.position.set(100)
    TestBed.tick()
    expect(navigator.mediaSession.metadata?.artist).toBe("+365 · Dia 3")
    // An introduction, a fractional day in the data: not «Dia 6.5».
    const current = player.current()
    if (current) player.adopt({ ...current, day: 6.5 })
    TestBed.tick()
    expect(navigator.mediaSession.metadata?.artist).toBe("+365")
    // The day let go while paused, nothing else moving: the Bible's again.
    player.throughEpisode.set(false)
    TestBed.tick()
    expect(navigator.mediaSession.metadata?.artist).toBe("Bíblia Sagrada")
  })

  // Owner: the card moved on to the Magnificat, the title stayed «Reflexão:
  // …», the page's entry for all of the day's end.
  it("names a plan day's part on the lock screen as its card does", async () => {
    await listen()
    tap(toggle())
    TestBed.tick()
    const player = TestBed.inject(PodcastPlayerService)
    const part = (start: number, title: string) => ({
      url: "https://x/3.m4a",
      start,
      title,
      artist: "+365 · Dia 3",
      offset: start,
    })
    player.planSchedule.set({
      segments: [part(0, "Reflexão: A queda"), part(90, "Magnificat")],
      length: 200,
    })
    player.throughEpisode.set(true)
    player.position.set(100)
    TestBed.tick()
    expect(navigator.mediaSession.metadata?.title).toBe("Magnificat")
    player.throughEpisode.set(false)
  })

  // A pause that moved nothing else (before the stream loaded) left the
  // system's player at ⏸; one ended or failed, at its last state.
  it("tells the system's player each pause, and when nothing is left", async () => {
    await listen()
    tap(toggle())
    TestBed.tick()
    expect(navigator.mediaSession.playbackState).toBe("playing")
    tap(toggle())
    TestBed.tick()
    expect(navigator.mediaSession.playbackState).toBe("paused")
    tap(toggle())
    TestBed.tick()
    audio().dispatchEvent(new Event("ended"))
    TestBed.tick()
    expect(navigator.mediaSession.playbackState).toBe("none")
  })

  // Android's WebView doesn't bridge navigator.mediaSession: the shell shows
  // the session from what is sent, and asks back through the actions.
  it("tells the Android shell what to show, and does what it asks", async () => {
    const chrome = TestBed.inject(NativeChromeService)
    const setMedia = vi.spyOn(chrome, "setMedia")
    const asks = Reflect.get(
      chrome,
      "actionSubject",
    ) as Subject<NativeChromeAction>
    // The artwork names the book in full.
    vi.spyOn(TestBed.inject(BookService), "findBookById").mockImplementation(
      (id) => (id === "exo" ? ({ name: "Livro do Êxodo" } as Book) : undefined),
    )
    await listen()
    tap(toggle())
    const stream = audio()
    stream.currentTime = 200
    stream.dispatchEvent(new Event("timeupdate"))
    TestBed.tick()
    // Génesis 6: 56.5 to 280.8 in the episode, whole seconds.
    expect(lastCall(setMedia)[0]).toEqual({
      title: "Êxodo 5",
      artist: "Bíblia Sagrada",
      // Drawn by the apps (cover-art/SPEC.md): the Pentateuch's colour.
      art: {
        kind: "chapter",
        colourway: "pentateuch",
        book: "Livro do Êxodo",
        chapter: 5,
      },
      playing: true,
      position: 144,
      duration: 224,
      rate: 1,
    })

    asks.next({ id: "media-seek", seconds: 30 })
    expect(stream.currentTime).toBe(86.5)
    asks.next({ id: "media-skip", seconds: 15 })
    expect(stream.currentTime).toBe(101.5)
    asks.next({ id: "media-skip", seconds: -15 })
    expect(stream.currentTime).toBe(86.5)
    asks.next({ id: "media-pause" })
    expect(stream.paused).toBe(true)
    TestBed.tick()
    expect(lastCall(setMedia)[0]?.playing).toBe(false)
    asks.next({ id: "media-play" })
    expect(stream.paused).toBe(false)

    stream.dispatchEvent(new Event("ended"))
    TestBed.tick()
    expect(lastCall(setMedia)[0]).toBeNull()
  })

  // The Android WebView has no navigator.mediaSession at all.
  it("tells the Android shell even where the web view has no media session", async () => {
    vi.spyOn(navigator, "mediaSession", "get").mockReturnValue(
      undefined as never,
    )
    const setMedia = vi.spyOn(TestBed.inject(NativeChromeService), "setMedia")
    await listen()
    tap(toggle())
    TestBed.tick()
    expect(lastCall(setMedia)[0]?.playing).toBe(true)
  })

  it("keeps the screen on while +365 plays", async () => {
    const keepAwake = TestBed.inject(KeepAwakeService)
    const start = vi.spyOn(keepAwake, "start")
    const stop = vi.spyOn(keepAwake, "stop")
    await listen()
    tap(toggle())
    TestBed.tick()
    expect(start).toHaveBeenLastCalledWith("podcast")
    tap(toggle())
    TestBed.tick()
    expect(stop).toHaveBeenLastCalledWith("podcast")
    // Owner: on the +365 page, no text to follow, the phone locks as usual.
    tap(toggle())
    TestBed.tick()
    expect(start).toHaveBeenLastCalledWith("podcast")
    const stops = stop.mock.calls.length
    TestBed.inject(PodcastPlayerService).onPlanPage.set(true)
    TestBed.tick()
    expect(stop).toHaveBeenCalledTimes(stops + 1)
    expect(stop).toHaveBeenLastCalledWith("podcast")
  })

  // Owner, Dec 8: "do not let the app sleep while podcast intro is playing",
  // the +365 page included; the day's readings there let it lock again.
  it("keeps the screen on through a +365 day's intro, on the +365 page too", async () => {
    const keepAwake = TestBed.inject(KeepAwakeService)
    const start = vi.spyOn(keepAwake, "start")
    const stop = vi.spyOn(keepAwake, "stop")
    const player = TestBed.inject(PodcastPlayerService)
    await listen()
    tap(toggle())
    const part = (
      start: number,
      title: string,
      stage: "intro" | "reading",
    ) => ({
      url: "https://x/3.m4a",
      start,
      title,
      artist: "+365 · Dia 3",
      offset: start,
      art: { kind: "plan" as const, day: 3, stage, title },
    })
    player.planSchedule.set({
      segments: [
        part(0, "Introdução", "intro"),
        part(90, "Êxodo 5", "reading"),
      ],
      length: 200,
    })
    player.playThrough(true)
    player.position.set(10)
    TestBed.tick()
    expect(start).toHaveBeenLastCalledWith("podcast")
    const stops = stop.mock.calls.length
    player.onPlanPage.set(true)
    TestBed.tick()
    expect(player.inIntro()).toBe(true)
    expect(stop).toHaveBeenCalledTimes(stops)
    player.position.set(100)
    TestBed.tick()
    expect(stop).toHaveBeenCalledTimes(stops + 1)
    player.playThrough(false)
  })

  it("holds for a footnote, resuming once the last one lets go", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    await listen()
    tap(toggle())
    const stream = audio()
    const first = player.hold()
    expect(stream.paused).toBe(true)
    // One note to the next: the first closes as the second opens.
    const second = player.hold()
    first()
    expect(stream.paused).toBe(true)
    second()
    expect(stream.paused).toBe(false)

    const followed = player.hold()
    followed(false)
    expect(stream.paused).toBe(true)
  })

  // Played then paused on the lock screen under a note: closing it resumed.
  // The note's hold pauses the sound: the timer waits with it, and stops what plays after.
  it("keeps the sleep timer's time while a footnote holds the audio", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    await listen()
    tap(toggle())
    vi.useFakeTimers()
    player.setSleep(15)
    const release = player.hold()
    await vi.advanceTimersByTimeAsync(20 * 60_000)
    expect(player.sleepLeft()).toBe("15 min")
    release()
    expect(audio().paused).toBe(false)
    await vi.advanceTimersByTimeAsync(15 * 60_000 + 1000)
    expect(audio().paused).toBe(true)
    expect(player.sleepAt()).toBeNull()
  })

  // A +365 day: its own end, not the chapter's.
  it("stops at the +365 day's end with «Fim do dia»", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    const slept = vi.fn()
    player.slept.subscribe(slept)
    await listen()
    tap(toggle())
    player.throughEpisode.set(true)
    player.setSleep(-2)
    expect(player.sleepLeft()).toBe("Fim do dia")
    audio().dispatchEvent(new Event("ended"))
    expect(player.sleepAt()).toBeNull()
    expect(slept).toHaveBeenCalledTimes(1)
  })

  // Review: a «Fim do dia» kept into a chapter (or «Fim do capítulo» into a
  // day) never fired and still showed; it goes off with the switch.
  it("turns off an end-of-day or end-of-chapter timer when the other kind plays", () => {
    const player = TestBed.inject(PodcastPlayerService)
    player.playThrough(true)
    player.setSleep(-2)
    player.playThrough(false)
    expect(player.sleepLeft()).toBeNull()
    player.setSleep(-1)
    player.playThrough(true)
    expect(player.sleepLeft()).toBeNull()
    // Minutes count whatever plays; a day's own timer stays with the day.
    player.setSleep(-2)
    player.playThrough(true)
    expect(player.sleepLeft()).toBe("Fim do dia")
    player.setSleep(15)
    player.playThrough(false)
    expect(player.sleepLeft()).toBe("15 min")
  })

  it("stays paused after a footnote when the reader paused meanwhile", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    const handlers = new Map<string, MediaSessionActionHandler>()
    vi.spyOn(navigator.mediaSession, "setActionHandler").mockImplementation(
      (action, handler) => {
        if (handler) handlers.set(action, handler)
      },
    )
    await listen()
    tap(toggle())
    const release = player.hold()
    handlers.get("play")?.({ action: "play" })
    handlers.get("pause")?.({ action: "pause" })
    release()
    expect(audio().paused).toBe(true)
  })

  // Resumed by the footnote closing, it silenced the tab the reader chose.
  it("stays paused after a footnote when another tab played meanwhile", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    await listen()
    tap(toggle())
    const release = player.hold()
    const other = new BroadcastChannel(TABS_CHANNEL)
    try {
      other.postMessage("playing")
      // Delivered as a task: wait for this tab to hear it.
      await new Promise((resolve) => setTimeout(resolve, 50))
      release()
      expect(audio().paused).toBe(true)
    } finally {
      other.close()
    }
  })

  it("leaves a paused episode paused after a footnote", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    await listen()
    tap(toggle())
    tap(toggle())
    player.hold()()
    expect(audio().paused).toBe(true)
  })

  it("plays a day's reflection from any chapter, with ⏭ kept but disabled", async () => {
    vi.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true)
    TestBed.inject(PodcastPlayerService).throughEpisode.set(true)
    await listen()
    tap(toggle())
    TestBed.inject(Mais365Service).active.set({
      day: 3,
      title: "A Arca de Noé",
      theme: "A Arca de Noé",
      url: day3.url,
      duration: 1103,
      readings: [
        { bookId: "exo", bookName: "Êxodo", chapter: 5, episode: day3 },
      ],
      reflection: 900,
    })
    const stream = audio()
    stream.currentTime = 950
    stream.dispatchEvent(new Event("timeupdate"))
    TestBed.tick()
    fixture.detectChanges()
    expect(find(".audio-caption")?.textContent?.trim()).toBe(
      "+365 · Dia 3 · Reflexão",
    )
    expect(toggle()?.getAttribute("aria-label")).toBe("Pausar o +365")
    expect(find("button.plan-skip")?.disabled).toBe(true)
    expect(byLabel("Voltar a Êxodo 5")).toBeTruthy()

    // Back 10 s near its start stays in the reflection.
    stream.currentTime = 905
    stream.dispatchEvent(new Event("timeupdate"))
    tap(byLabel("Recuar 15 segundos"))
    expect(stream.currentTime).toBe(900)
  })

  // Owner: a footnote opened over a day's reflection, on a chapter the day
  // doesn't read, turned the card into that chapter's own, paused at 0:00.
  it("keeps a playing day's card under a footnote, and resumes it", async () => {
    vi.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true)
    const player = TestBed.inject(PodcastPlayerService)
    player.throughEpisode.set(true)
    await listen()
    tap(toggle())
    TestBed.inject(Mais365Service).active.set({
      day: 3,
      title: "A Arca de Noé",
      theme: "A Arca de Noé",
      url: day3.url,
      duration: 1103,
      readings: [
        { bookId: "gen", bookName: "Génesis", chapter: 1, episode: day3 },
      ],
      reflection: 900,
    })
    const stream = audio()
    stream.currentTime = 950
    stream.dispatchEvent(new Event("timeupdate"))
    TestBed.tick()
    fixture.detectChanges()
    const caption = () => find(".audio-caption")?.textContent?.trim()
    expect(caption()).toBe("+365 · Dia 3 · Reflexão")

    const release = player.hold()
    TestBed.tick()
    fixture.detectChanges()
    expect(stream.paused).toBe(true)
    expect(caption()).toBe("+365 · Dia 3 · Reflexão")
    release()
    expect(stream.paused).toBe(false)

    // Owner: ⏸ there kept turning the card into the chapter's own.
    tap(toggle())
    TestBed.tick()
    fixture.detectChanges()
    expect(stream.paused).toBe(true)
    expect(caption()).toBe("+365 · Dia 3 · Reflexão")
  })

  // Review: dragging the scrubber or the mini sideways turned the chapter: the
  // reader's swipes skip what's marked data-no-swipe.
  it("keeps the reader's swipes off the player", async () => {
    await listen()
    tap(toggle())
    fixture.detectChanges()
    const player = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll(
        ".audio-player, .audio-mini",
      ),
    )
    expect(player.length).toBeGreaterThan(0)
    for (const part of player) {
      expect(part.hasAttribute("data-no-swipe"), part.className).toBe(true)
    }
  })

  it("names an introduction as itself, not a reflection of a «Dia 6.5»", async () => {
    vi.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true)
    TestBed.inject(PodcastPlayerService).throughEpisode.set(true)
    await listen()
    tap(toggle())
    TestBed.inject(Mais365Service).active.set({
      day: 6.5,
      title: "Introdução aos Patriarcas",
      theme: "Introdução aos Patriarcas",
      url: day3.url,
      duration: 2631,
      readings: [],
      reflection: 0,
    })
    TestBed.tick()
    fixture.detectChanges()
    expect(find(".audio-caption")?.textContent?.trim()).toBe(
      "+365 · Introdução aos Patriarcas",
    )
  })

  // Playtest: «João» over a +365 day playing Salmo 104.
  it("names the mini by what a +365 day plays, not the chapter open", async () => {
    vi.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true)
    TestBed.inject(PodcastPlayerService).throughEpisode.set(true)
    await listen()
    tap(toggle())
    TestBed.inject(Mais365Service).active.set({
      day: 6.5,
      title: "Introdução aos Patriarcas",
      theme: "Introdução aos Patriarcas",
      url: day3.url,
      duration: 2631,
      readings: [],
      reflection: 0,
    })
    render("exo", 7)
    await answer(null, 7)
    TestBed.inject(PodcastPlayerService).collapsed.set(true)
    TestBed.tick()
    fixture.detectChanges()
    expect(find(".audio-mini")?.textContent).toContain(
      "Introdução aos Patriarcas",
    )
  })

  // The apps draw the side card: the page hears of it from the shell alone.
  it("leaves the apps' side card open on Android's back", async () => {
    TestBed.inject(NativeChromeService).playerAtSide.set(true)
    const player = TestBed.inject(PodcastPlayerService)
    await listen()
    player.collapsed.set(false)
    expect(TestBed.inject(BackButtonService).closeTopmost()).toBe(false)
    expect(player.collapsed()).toBe(false)
  })

  it("tucks the open card on Android's back, once", async () => {
    const back = TestBed.inject(BackButtonService)
    const player = TestBed.inject(PodcastPlayerService)
    await listen()
    player.collapsed.set(false)
    expect(back.closeTopmost()).toBe(true)
    expect(player.collapsed()).toBe(true)
    // Tucked, back is the page's again.
    expect(back.closeTopmost()).toBe(false)
    // Closed, though last left open: nothing to tuck.
    player.collapsed.set(false)
    player.mode.set("scroll")
    expect(back.closeTopmost()).toBe(false)
  })

  it("plays on across chapters and when hidden in a +365 day", async () => {
    TestBed.inject(PodcastPlayerService).throughEpisode.set(true)
    await listen()
    tap(toggle())
    const stream = audio()
    // Past the chapter's end (280.8), on into the next reading.
    stream.currentTime = 290
    stream.dispatchEvent(new Event("timeupdate"))
    fixture.detectChanges()
    expect(stream.paused).toBe(false)
    expect(stream.currentTime).toBe(290)

    // Paused between two readings, play goes on rather than back to the top.
    tap(toggle())
    tap(toggle())
    expect(stream.currentTime).toBe(290)

    render("exo", 7)
    await answer(null, 7)
    expect(stream.paused).toBe(false)
    fixture.destroy()
    expect(stream.paused).toBe(false)
  })

  it("stops scrolling when it comes back to «Ouvir» by turning chapters", async () => {
    const autoScroll = TestBed.inject(AutoScrollService)
    const stop = vi.spyOn(autoScroll, "stop")
    await listen()
    render("exo", 6)
    await answer(null, 6)
    expect(toggle()?.getAttribute("aria-label")).toBe(
      "Ativar deslocamento automático",
    )
    autoScroll.autoScrollEnabled = true
    stop.mockClear()

    render("exo", 5)
    await answer([day3])
    expect(toggle()?.getAttribute("aria-label")).toBe("Ouvir Êxodo 5")
    expect(stop).toHaveBeenCalled()
  })

  // Salmo 119 is read over Dia 43–45, a third a day.
  describe("a chapter read in parts", () => {
    const part = (
      day: number,
      range: [number, number],
      start: number,
    ): ChapterEpisode => ({
      day,
      title: `Dia ${day}`,
      url: `https://anchor.fm/s/x/podcast/play/${day}.m4a`,
      start,
      end: start + 300,
      range,
    })
    const first = part(43, [1, 56], 1000)
    const second = part(44, [57, 120], 1100)
    const third = part(45, [121, 176], 1200)
    // Each day announces its part before reading it: "Salmo 119, 57 a 120".
    second.verses = [[57, 1108.6]]
    const player = () => TestBed.inject(PodcastPlayerService)

    // A +365 day plays a part with the API's own start, which parts() moves
    // (to its first verse): it wasn't known as the chapter's, and ▶ started
    // the chapter over instead of going on.
    it("resumes a part a +365 day left in the player, where it was", async () => {
      await listen([second, third, first])
      const p = player()
      p.toggle(second)
      const stream = audio()
      stream.currentTime = 1150
      stream.dispatchEvent(new Event("timeupdate"))
      p.pause()
      TestBed.tick()
      fixture.detectChanges()
      tap(toggle())
      // The same element plays on, the third part made ready on the other.
      expect(stream.paused).toBe(false)
      expect(stream.currentTime).toBe(1150)
      // Its place in the whole chapter, and on to the third part at its end.
      fixture.detectChanges()
      expect(times()).toEqual(["5:50", "−9:10"])
      endPart(stream, 1401)
      expect(player().current()?.range).toEqual([121, 176])
    })
    // A scrub first, before ▶: the parts taken up by the chapter's name,
    // and the next made ready within the tap, so Safari lets it play on.
    it("names the parts and readies the next on ▶ after a scrub into a part", async () => {
      await listen([second, third, first])
      const p = player()
      p.toggle(first)
      p.pause()
      TestBed.tick()
      fixture.detectChanges()
      ;(
        fixture.componentInstance as unknown as {
          seekTo(seconds: number): void
        }
      ).seekTo(300 + 20)
      expect(p.current()?.range).toEqual([57, 120])
      expect(p.current()?.title).not.toBe("Dia 44")
      play.mockClear()
      tap(toggle())
      expect(sources()).toContain(`${third.url}#t=1200`)
    })
    // The standby emptied meanwhile (a +365 day played a lone part): ▶
    // after a scrub within the part still readies the next one.
    it("readies the next part on ▶ when the standby was emptied since", async () => {
      await listen([second, third, first])
      const p = player()
      tap(toggle())
      p.pause()
      // A day's lone part: the standby let go.
      p.toggle({ ...third })
      p.pause()
      p.toggle(first)
      p.pause()
      TestBed.tick()
      fixture.detectChanges()
      ;(
        fixture.componentInstance as unknown as {
          seekTo(seconds: number): void
        }
      ).seekTo(20)
      play.mockClear()
      tap(toggle())
      expect(sources()).toContain(`${second.url}#t=1108`)
    })
    const times = () =>
      Array.from(
        fixture.nativeElement.querySelectorAll(
          ".audio-time",
        ) as NodeListOf<HTMLElement>,
      ).map((time) => time.textContent?.trim())
    const sources = () =>
      play.mock.contexts.map(
        (element: unknown) => (element as HTMLAudioElement).src,
      )
    const endPart = (stream: HTMLAudioElement, end: number) => {
      stream.currentTime = end
      stream.dispatchEvent(new Event("timeupdate"))
      fixture.detectChanges()
    }

    it("plays them in order as one, the next already loaded, without a pause between", async () => {
      // Listed by day, not necessarily in the chapter's order.
      await listen([second, third, first])
      tap(toggle())
      await fixture.whenStable()
      const stream = audio()
      // The first part plays; the second loaded on the other element, played
      // muted within the tap so Safari lets it play later, and set back.
      // The second past its day's announcement, just before its first verse.
      expect(sources()).toEqual([`${first.url}#t=1000`, `${second.url}#t=1108`])
      const playing = play.mock.contexts[0] as HTMLAudioElement
      expect(playing.paused).toBe(false)
      expect(stream.paused).toBe(true)
      expect(stream.muted).toBe(false)
      expect(stream.currentTime).toBe(1108)
      expect(player().current()?.title).toBe("Êxodo 5")

      // Its end is where the next segment began, maybe within the last word:
      // it plays 0.05 s on before the next part takes over.
      TestBed.tick()
      const told = navigator.mediaSession.metadata
      vi.useFakeTimers()
      endPart(playing, 1300.02)
      expect(stream.paused).toBe(true)
      playing.currentTime = 1300.5
      await vi.advanceTimersByTimeAsync(300)
      fixture.detectChanges()
      TestBed.tick()
      // The system's player told of the part again, on the new element.
      expect(navigator.mediaSession.metadata).not.toBe(told)
      expect(navigator.mediaSession.playbackState).toBe("playing")
      // On at once: the loaded element plays, the ended one stops.
      expect(stream.paused).toBe(false)
      expect(playing.paused).toBe(true)
      expect(player().current()?.range).toEqual([57, 120])
      expect(player().position()).toBe(1108)
      expect(toggle()?.getAttribute("aria-label")).toBe("Pausar Êxodo 5")
      // The third now loads where the first played.
      expect(playing.src).toBe(`${third.url}#t=1200`)

      endPart(stream, 1401)
      expect(playing.paused).toBe(false)
      expect(player().current()?.range).toEqual([121, 176])

      // The chapter's last part ends: it stops there.
      endPart(playing, 1500)
      expect(playing.paused).toBe(true)
      expect(toggle()?.getAttribute("aria-label")).toBe("Ouvir Êxodo 5")
    })

    // A part with no end of its own plays to its stream's end: no timer
    // moved on from it, and the chapter stopped dead after its first file.
    it("goes on to the next part when one with no end of its own ends", async () => {
      const open = { ...first, end: null }
      await listen([second, third, open])
      tap(toggle())
      await fixture.whenStable()
      const playing = play.mock.contexts[0] as HTMLAudioElement
      const standby = audio()
      expect(player().current()?.range).toEqual([1, 56])
      // The browser pauses an element at its end, then says «ended».
      playing.pause()
      playing.dispatchEvent(new Event("ended"))
      fixture.detectChanges()
      expect(player().current()?.range).toEqual([57, 120])
      expect(player().playing()).toBe(true)
      expect(standby.paused).toBe(false)
      expect(toggle()?.getAttribute("aria-label")).toBe("Pausar Êxodo 5")
    })

    // Review: Remote Playback is per element; the pill kept saying «A
    // transmitir» for a part playing on the phone, and never heard of the
    // second element connecting.
    it("follows the casting of the element playing, part after part", async () => {
      type Fake = EventTarget & { state: string }
      const remotes = new WeakMap<HTMLMediaElement, Fake>()
      vi.spyOn(HTMLMediaElement.prototype, "remote", "get").mockImplementation(
        function (this: HTMLMediaElement) {
          let remote = remotes.get(this)
          if (!remote) {
            remote = Object.assign(new EventTarget(), {
              state: "disconnected",
              watchAvailability: () => Promise.resolve(1),
            })
            remotes.set(this, remote)
          }
          return remote as unknown as RemotePlayback
        },
      )
      const fire = (element: HTMLMediaElement, type: string) =>
        remotes.get(element)?.dispatchEvent(new Event(type))
      await listen([second, third, first])
      tap(toggle())
      await fixture.whenStable()
      const playing = play.mock.contexts[0] as HTMLAudioElement
      const next = audio()
      fire(playing, "connect")
      expect(player().casting()).toBe(true)

      // The next part takes over, on the phone: not cast.
      vi.useFakeTimers()
      endPart(playing, 1300.02)
      playing.currentTime = 1300.5
      await vi.advanceTimersByTimeAsync(300)
      expect(player().casting()).toBe(false)
      // And what its own element then does is heard.
      fire(next, "connect")
      expect(player().casting()).toBe(true)
      fire(next, "disconnect")
      expect(player().casting()).toBe(false)
    })

    // The parts last 300, 292 (from its first verse) and 300 s: 14:52 in all.
    it("shows the parts as one recording: its whole length, and the place in it", async () => {
      await listen([first, second, third])
      tap(toggle())
      await fixture.whenStable()
      fixture.detectChanges()
      expect(times()).toEqual(["0:00", "−14:52"])

      endPart(play.mock.contexts[0] as HTMLAudioElement, 1301)
      audio().currentTime = 1168
      audio().dispatchEvent(new Event("timeupdate"))
      fixture.detectChanges()
      // 5:00 of the first part, and 1:00 into the second.
      expect(times()).toEqual(["6:00", "−8:52"])
    })

    it("seeks into whichever part holds a time of the whole chapter", async () => {
      await listen([first, second, third])
      tap(toggle())
      await fixture.whenStable()
      const stream = play.mock.contexts[0] as HTMLAudioElement
      // 10:00 in: 8 s into the third part.
      player().seekChapter(600)
      expect(player().current()?.range).toEqual([121, 176])
      expect(stream.src).toBe(`${third.url}#t=1208`)
      expect(player().position()).toBe(1208)
      expect(player().playing()).toBe(true)
      // Not pulled back to the part's start while it loads; there once loaded.
      stream.dispatchEvent(new Event("timeupdate"))
      expect(stream.currentTime).toBe(0)
      stream.dispatchEvent(new Event("loadedmetadata"))
      expect(stream.currentTime).toBe(1208)
      fixture.detectChanges()
      expect(times()).toEqual(["10:00", "−4:52"])
      // And back into the first.
      player().seekChapter(30)
      expect(player().current()?.range).toEqual([1, 56])
      expect(stream.src).toBe(`${first.url}#t=1030`)
    })

    // Paused, a part jumped to waits to load: what's done meanwhile counts.
    it("keeps a seek or a skip made while a part jumped to still loads", async () => {
      await listen([first, second, third])
      tap(toggle())
      player().pause()
      const stream = play.mock.contexts.find((element: unknown) =>
        (element as HTMLAudioElement).src.startsWith(first.url),
      ) as HTMLAudioElement
      // 6:40 in, then 7:30: both in the second part (from 1108).
      player().seekChapter(400)
      expect(stream.src).toBe(`${second.url}#t=1208`)
      player().seekChapter(450)
      player().skip(15)
      stream.dispatchEvent(new Event("loadedmetadata"))
      expect(stream.currentTime).toBe(1273)
      expect(player().position()).toBe(1273)
    })

    it("skips 15 s on into the next part, or back into the one before", async () => {
      await listen([first, second, third])
      tap(toggle())
      await fixture.whenStable()
      const stream = play.mock.contexts[0] as HTMLAudioElement
      stream.currentTime = 1295
      tap(byLabel("Avançar 15 segundos"))
      expect(player().current()?.range).toEqual([57, 120])
      expect(stream.src).toBe(`${second.url}#t=1118`)
      stream.dispatchEvent(new Event("loadedmetadata"))
      tap(byLabel("Recuar 15 segundos"))
      expect(player().current()?.range).toEqual([1, 56])
      expect(stream.src).toBe(`${first.url}#t=1295`)
    })

    it("plays the chapter again from its first part once it's over", async () => {
      await listen([first, second])
      tap(toggle())
      await fixture.whenStable()
      const playing = play.mock.contexts[0] as HTMLAudioElement
      endPart(playing, 1301)
      endPart(audio(), 1400)
      expect(toggle()?.getAttribute("aria-label")).toBe("Ouvir Êxodo 5")
      tap(toggle())
      expect(player().current()?.range).toEqual([1, 56])
      expect(player().position()).toBe(1000)
      expect(player().playing()).toBe(true)
    })

    // A +365 day plays its reading alone; «Terminar» leaves it in the player.
    it("goes on through the parts after a day left its first in the player", async () => {
      await listen([first, second, third])
      // No await between: the fake streams' load errors would end it.
      player().toggle(first)
      player().pause()
      // The player's own, by its stream: not whichever played first.
      const playing = play.mock.contexts.find((element: unknown) =>
        (element as HTMLAudioElement).src.startsWith(first.url),
      ) as HTMLAudioElement
      tap(toggle())
      // Resumed from the card: the second part made ready within the tap.
      expect(audio().src).toBe(`${second.url}#t=1108`)
      endPart(playing, 1301)
      expect(player().current()?.range).toEqual([57, 120])

      // And the slider's time is the whole chapter's, once handed the parts.
      player().toggle(first)
      player().pause()
      player().seekChapter(600, [first, second, third])
      expect(player().current()?.range).toEqual([121, 176])
    })

    // "Provérbios 3, 1 a 4": the chapter's name, then verse 1.
    it("says the chapter's name, then skips the first part's verses named", async () => {
      await listen([
        { ...first, titleStart: 1000.6, titleEnd: 1002, verses: [[1, 1004.8]] },
        second,
      ])
      tap(toggle())
      const stream = play.mock.contexts.find((element: unknown) =>
        (element as HTMLAudioElement).src.startsWith(first.url),
      ) as HTMLAudioElement
      // From the chapter's name, not the part's start before it.
      expect(stream.src).toBe(`${first.url}#t=1000.6`)
      stream.currentTime = 1001.9
      stream.dispatchEvent(new Event("timeupdate"))
      expect(stream.currentTime).toBe(1004.2)
      // Not again, played on.
      stream.currentTime = 1010
      stream.dispatchEvent(new Event("timeupdate"))
      expect(stream.currentTime).toBe(1010)
    })

    // Salmo 119: «Alef», said before verse 1, timed by the API as verse 0.
    // The skip past "1 a 56" went through it to verse 1.
    it("skips the verses named only up to a stanza's letter before verse 1", async () => {
      await listen([
        {
          ...first,
          titleStart: 1000.6,
          titleEnd: 1002,
          verses: [
            [0, 1003.5],
            [1, 1004.8],
          ],
        },
        second,
      ])
      tap(toggle())
      const stream = play.mock.contexts.find((element: unknown) =>
        (element as HTMLAudioElement).src.startsWith(first.url),
      ) as HTMLAudioElement
      stream.currentTime = 1001.9
      stream.dispatchEvent(new Event("timeupdate"))
      // To just before «Alef» (PART_LEAD), not to verse 1.
      expect(stream.currentTime).toBe(1002.9)
    })

    // Without the API's titleEnd: as before, at the first verse.
    it("starts the first part at its first verse too, past the day's announcement", async () => {
      await listen([{ ...first, verses: [[1, 1004.8]] }, second])
      tap(toggle())
      expect(
        play.mock.contexts.some(
          (element: unknown) =>
            (element as HTMLAudioElement).src === `${first.url}#t=1004.2`,
        ),
      ).toBe(true)
    })

    // The lock screen's play and pause, on the part playing, not the standby.
    it("answers the system's play and pause on the part playing", async () => {
      const handlers = new Map<string, MediaSessionActionHandler | null>()
      vi.spyOn(navigator.mediaSession, "setActionHandler").mockImplementation(
        (action, handler) => {
          handlers.set(action, handler)
        },
      )
      await listen([first, second])
      tap(toggle())
      const playing = play.mock.contexts[0] as HTMLAudioElement
      handlers.get("pause")?.({ action: "pause" })
      expect(playing.paused).toBe(true)
      expect(player().playing()).toBe(false)
      handlers.get("play")?.({ action: "play" })
      expect(playing.paused).toBe(false)
      expect(player().playing()).toBe(true)
    })

    // Salmo 119's first part is also Dia 43's first reading.
    it("leaves the parts aside while a day plays its episode through", async () => {
      await listen([first, second, third])
      tap(toggle())
      player().pause()
      player().throughEpisode.set(true)
      player().toggle(first)
      const stream = play.mock.contexts.find((element: unknown) =>
        (element as HTMLAudioElement).src.startsWith(first.url),
      ) as HTMLAudioElement
      stream.currentTime = 1295
      player().skip(15)
      expect(player().current()?.range).toEqual([1, 56])
      expect(stream.src).toBe(`${first.url}#t=1000`)
      expect(stream.currentTime).toBe(1310)
    })

    it("lets the next part's loading say nothing of what plays", async () => {
      await listen([first, second])
      tap(toggle())
      await fixture.whenStable()
      const loading = audio()
      loading.dispatchEvent(new Event("pause"))
      loading.dispatchEvent(new Event("error"))
      fixture.detectChanges()
      expect(player().playing()).toBe(true)
      expect(player().current()?.range).toEqual([1, 56])
    })

    // A network drop while preloading: not played on as if ready.
    it("loads the next part again when its preload failed", async () => {
      await listen([first, second])
      tap(toggle())
      await fixture.whenStable()
      const stream = play.mock.contexts[0] as HTMLAudioElement
      const failed = audio()
      failed.dispatchEvent(new Event("error"))
      stream.dispatchEvent(new Event("ended"))
      expect(audio()).not.toBe(failed)
      expect(audio().src).toContain(second.url)
      expect(player().current()?.range).toEqual(second.range)
    })

    it("keeps the standby part silent, whatever the browser does with it", async () => {
      await listen([first, second, third])
      tap(toggle())
      await fixture.whenStable()
      const standby = audio()
      standby.muted = false
      // As iOS did: the loaded element starting by itself.
      standby.play()
      standby.dispatchEvent(new Event("playing"))
      expect(standby.paused).toBe(true)
      expect(player().current()?.range).toEqual([1, 56])
    })

    it("starts a part sought into at a time Safari takes, to the hundredth", async () => {
      await listen([first, second, third])
      tap(toggle())
      await fixture.whenStable()
      const stream = play.mock.contexts[0] as HTMLAudioElement
      player().seekChapter(600.123456)
      expect(stream.src).toBe(`${third.url}#t=1208.12`)
    })

    it("stops loading the next part when something else plays", async () => {
      await listen([first, second])
      tap(toggle())
      await fixture.whenStable()
      const standby = audio()
      player().toggle(day3)
      expect(standby.getAttribute("src")).toBeNull()
    })
  })

  it("pauses where the chapter's reading ends, and plays it again from its start", async () => {
    await listen()
    tap(toggle())
    const stream = audio()
    stream.currentTime = 200
    stream.dispatchEvent(new Event("timeupdate"))
    fixture.detectChanges()
    expect(toggle()?.getAttribute("aria-label")).toBe("Pausar Êxodo 5")

    stream.currentTime = 281
    stream.dispatchEvent(new Event("timeupdate"))
    fixture.detectChanges()
    expect(toggle()?.getAttribute("aria-label")).toBe("Ouvir Êxodo 5")
    expect(stream.currentTime).toBe(280.8)

    tap(toggle())
    expect(stream.currentTime).toBe(56.5)
    expect(toggle()?.getAttribute("aria-label")).toBe("Pausar Êxodo 5")
  })

  it("stops on the chapter's last millisecond, not at the next timeupdate", async () => {
    await listen()
    tap(toggle())
    const stream = audio()
    vi.useFakeTimers()
    stream.currentTime = 280.6
    stream.dispatchEvent(new Event("timeupdate"))
    await vi.advanceTimersByTimeAsync(150)
    fixture.detectChanges()
    expect(toggle()?.getAttribute("aria-label")).toBe("Pausar Êxodo 5")

    // Played on with no timeupdate yet, as between two of them.
    stream.currentTime = 280.79
    await vi.advanceTimersByTimeAsync(100)
    fixture.detectChanges()
    expect(toggle()?.getAttribute("aria-label")).toBe("Ouvir Êxodo 5")
    expect(stream.currentTime).toBe(280.8)
  })

  it("plays the rest of the chapter when the stream stalls near its end", async () => {
    await listen()
    tap(toggle())
    const stream = audio()
    vi.useFakeTimers()
    stream.currentTime = 280.6
    stream.dispatchEvent(new Event("timeupdate"))
    // Stalled: the clock runs, the stream doesn't.
    await vi.advanceTimersByTimeAsync(400)
    fixture.detectChanges()
    expect(toggle()?.getAttribute("aria-label")).toBe("Pausar Êxodo 5")
    expect(stream.currentTime).toBe(280.6)

    stream.currentTime = 280.79
    await vi.advanceTimersByTimeAsync(400)
    fixture.detectChanges()
    expect(toggle()?.getAttribute("aria-label")).toBe("Ouvir Êxodo 5")
    expect(stream.currentTime).toBe(280.8)
  })

  it("keeps the card, disabled, while the next chapter's episode is looked up", async () => {
    await listen()
    render("exo", 6)
    expect(toggle()?.getAttribute("aria-label")).toBe("Ouvir Êxodo 6")
    expect(toggle()?.disabled).toBe(true)
    expect(find(".audio-caption")?.textContent?.trim()).toBe("Êxodo 6")

    await answer([genesis6], 6)
    expect(toggle()?.disabled).toBe(false)
  })

  it("keeps back and forward inside the chapter", async () => {
    await listen()
    tap(toggle())
    const stream = audio()
    Object.defineProperty(stream, "readyState", {
      value: HTMLMediaElement.HAVE_METADATA,
    })
    stream.currentTime = 275
    tap(byLabel("Avançar 15 segundos"))
    expect(stream.currentTime).toBe(280.8)

    stream.currentTime = 60
    tap(byLabel("Recuar 15 segundos"))
    expect(stream.currentTime).toBe(56.5)
  })

  // Setting a new src resets the element to 0:00 and says so before #t= applies.
  it("keeps the chapter's start while a new source still loads", async () => {
    await listen()
    tap(toggle())
    const player = TestBed.inject(PodcastPlayerService)
    expect(player.position()).toBe(56.5)
    const stream = audio()
    stream.currentTime = 0
    stream.dispatchEvent(new Event("timeupdate"))
    expect(player.position()).toBe(56.5)
  })

  it("brings a stream that starts before the chapter to its start", async () => {
    await listen()
    tap(toggle())
    const stream = audio()
    stream.currentTime = 10
    stream.dispatchEvent(new Event("timeupdate"))
    expect(stream.currentTime).toBe(56.5)
  })

  it("plays on through the episode when the chapter's end is unknown", async () => {
    await listen([{ ...day3, end: null }])
    tap(toggle())
    const stream = audio()
    stream.currentTime = 900
    stream.dispatchEvent(new Event("timeupdate"))
    fixture.detectChanges()
    expect(toggle()?.getAttribute("aria-label")).toBe("Pausar Êxodo 5")
  })

  it("shows a chapter not in the player at its start, not another's progress", async () => {
    await listen()
    tap(toggle())
    const stream = audio()
    stream.currentTime = 200
    stream.dispatchEvent(new Event("timeupdate"))

    render("exo", 6)
    await answer(
      [
        {
          ...day3,
          url: "https://anchor.fm/s/x/podcast/play/9.m4a",
          start: 10,
          end: 100,
        },
      ],
      6,
    )
    expect(find(".audio-time")?.textContent?.trim()).toBe("0:00")
    expect(
      (
        find(
          'input[aria-label="Posição na leitura"]',
        ) as HTMLInputElement | null
      )?.value,
    ).toBe("10")
  })

  it("forgets the last episode's length when another loads", async () => {
    await listen()
    tap(toggle())
    const stream = audio()
    Object.defineProperty(stream, "duration", {
      value: 1103,
      configurable: true,
    })
    stream.dispatchEvent(new Event("durationchange"))

    render("exo", 6)
    await answer(
      [{ ...day3, url: "https://anchor.fm/s/x/podcast/play/9.m4a", end: null }],
      6,
    )
    tap(toggle())
    expect(
      (
        find(
          'input[aria-label="Posição na leitura"]',
        ) as HTMLInputElement | null
      )?.disabled,
    ).toBe(true)
  })

  it("adds up skips made before the stream loads", async () => {
    await listen()
    tap(toggle())
    tap(byLabel("Avançar 15 segundos"))
    tap(byLabel("Avançar 15 segundos"))
    expect(audio().currentTime).toBe(86.5)
  })

  it("times the chapter's end again when the speed changes near it", async () => {
    await listen()
    tap(toggle())
    const stream = audio()
    vi.useFakeTimers()
    stream.currentTime = 280.6
    stream.dispatchEvent(new Event("timeupdate"))
    tap(find("button.audio-speed"))
    stream.currentTime = 280.79
    await vi.advanceTimersByTimeAsync(300)
    fixture.detectChanges()
    expect(stream.paused).toBe(true)
    expect(stream.currentTime).toBe(280.8)
  })

  // ▶ waited for the stream to load from scratch.
  describe("made ready before ▶", () => {
    it("loads the chapter's stream at its start as the card shows, and plays it as is", async () => {
      const set = vi.spyOn(HTMLMediaElement.prototype, "src", "set")
      const load = vi.spyOn(HTMLMediaElement.prototype, "load")
      await listen()
      expect(set).toHaveBeenCalledExactlyOnceWith(`${day3.url}#t=56.5`)
      const loaded = set.mock.contexts[0] as HTMLAudioElement
      expect(loaded.preload).toBe("auto")
      tap(toggle())
      expect(audio()).toBe(loaded)
      expect(set).toHaveBeenCalledOnce()
      expect(load).not.toHaveBeenCalled()
    })

    it("leaves a stream paused in the player as it is", async () => {
      await listen()
      tap(toggle())
      tap(toggle())
      const set = vi.spyOn(HTMLMediaElement.prototype, "src", "set")
      render("exo", 6)
      await answer([genesis6], 6)
      expect(set).not.toHaveBeenCalled()
    })

    it("says nothing when the stream made ready fails, and loads it again on ▶", async () => {
      const show = vi.spyOn(TestBed.inject(ToastService), "show")
      const set = vi.spyOn(HTMLMediaElement.prototype, "src", "set")
      await listen()
      const loaded = set.mock.contexts[0] as HTMLAudioElement
      loaded.dispatchEvent(new Event("error"))
      expect(show).not.toHaveBeenCalled()
      tap(toggle())
      expect(set).toHaveBeenCalledTimes(2)
    })

    // CI: a stream made ready failed after its spec ended, into a torn-down
    // player (its toast mocked away), as an unhandled error.
    it("stops loading it, and hears nothing of it, once the player is gone", async () => {
      const set = vi.spyOn(HTMLMediaElement.prototype, "src", "set")
      const show = vi.spyOn(TestBed.inject(ToastService), "show")
      await listen()
      tap(toggle())
      const loaded = set.mock.contexts[0] as HTMLAudioElement
      TestBed.resetTestingModule()
      expect(loaded.getAttribute("src")).toBeNull()
      loaded.dispatchEvent(new Event("error"))
      expect(show).not.toHaveBeenCalled()
    })
  })

  describe("sticky", () => {
    const timed: ChapterEpisode = {
      ...day3,
      end: 76,
      verses: [
        [1, 58],
        [2, 64],
        [3, 70],
      ],
    }
    const sticky = () => find(".audio-sticky button")
    let seek: ReturnType<typeof vi.spyOn>
    let scroller: HTMLElement

    beforeEach(() => {
      localStorage.removeItem("audioSticky")
      seek = vi.spyOn(TestBed.inject(PodcastPlayerService), "seek")
      // A 300px window on three 200px verses: the reading line is at 37.5.
      scroller = document.createElement("div")
      scroller.style.cssText =
        "position:fixed;top:0;left:0;width:300px;height:300px;overflow:auto"
      const text = document.createElement("div")
      for (const number of [1, 2, 3]) {
        const verse = document.createElement("div")
        verse.id = String(number)
        verse.style.height = "200px"
        text.append(verse)
      }
      scroller.append(
        text,
        Object.assign(document.createElement("div"), {
          style: "height:600px",
        }),
      )
      document.body.append(scroller)
      fixture.componentRef.setInput("scrollElement", scroller)
      fixture.componentRef.setInput("lineHeightElement", text)
    })
    afterEach(() => {
      scroller.remove()
      localStorage.removeItem("audioSticky")
    })

    // Setting scrollTop fires the browser's own scroll event a frame later:
    // let it pass, or it lands mid-wait and restarts the 500 ms (a flake).
    const settledAt = async (top: number) => {
      scroller.scrollTop = top
      await new Promise((resolve) => requestAnimationFrame(resolve))
      await new Promise((resolve) => requestAnimationFrame(resolve))
    }

    // The reader scrolls 250px: verse 2 (200 to 400) is at the line now.
    const scrollAndRest = async () => {
      // The wheel first, as a reader's: then the text moves.
      scroller.dispatchEvent(new WheelEvent("wheel"))
      await settledAt(250)
      await vi.advanceTimersByTimeAsync(500)
    }

    it("shows the switch for a chapter with verse timings only", async () => {
      await listen([timed])
      expect(sticky()).not.toBeNull()
      expect(sticky()?.getAttribute("aria-selected")).toBe("false")
    })

    it("shows no switch for a chapter without verse timings", async () => {
      await listen([day3])
      expect(sticky()).toBeNull()
    })

    it("shows no switch in a plan day", async () => {
      await listen([timed])
      tap(toggle())
      expect(sticky()).not.toBeNull()
      TestBed.inject(Mais365Service).active.set({
        day: 3,
        url: day3.url,
        readings: [],
        reflection: 0,
      } as never)
      fixture.detectChanges()
      expect(sticky()).toBeNull()
    })

    it("remembers the speed for the next launch", async () => {
      await listen([timed])
      const player = TestBed.inject(PodcastPlayerService)
      player.setRate(1.1)
      expect(localStorage.getItem("audioRate")).toBe("1.1")
      expect(
        TestBed.runInInjectionContext(() => new PodcastPlayerService()).rate(),
      ).toBe(1.1)
      // Not a speed the player has: 1×.
      localStorage.setItem("audioRate", "3")
      expect(
        TestBed.runInInjectionContext(() => new PodcastPlayerService()).rate(),
      ).toBe(1)
    })

    it("remembers the switch across components and launches", async () => {
      await listen([timed])
      tap(sticky())
      expect(sticky()?.getAttribute("aria-selected")).toBe("true")
      expect(localStorage.getItem("audioSticky")).toBe("true")
      // A launch: a new player reads it back.
      expect(
        TestBed.runInInjectionContext(
          () => new PodcastPlayerService(),
        ).sticky(),
      ).toBe(true)
    })

    it("moves the audio to the verse at the reading line once the reader stops scrolling", async () => {
      await listen([timed])
      tap(sticky())
      tap(toggle())
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
      await scrollAndRest()
      expect(seek).toHaveBeenCalledExactlyOnceWith(64)
    })

    // Verse 2 half scrolled away above: the reader is on verse 3, wholly in view.
    it("goes to the first verse wholly in view, past one partly scrolled away", async () => {
      ;(scroller.querySelector('[id="3"]') as HTMLElement).style.height =
        "100px"
      await listen([timed])
      tap(sticky())
      tap(toggle())
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
      scroller.dispatchEvent(new WheelEvent("wheel"))
      await settledAt(220)
      await vi.advanceTimersByTimeAsync(500)
      expect(seek).toHaveBeenCalledExactlyOnceWith(70)
    })

    // The text jolted to the reading area's top just after the scroll.
    it("leaves the text where the reader scrolled it while that verse is heard", async () => {
      ;(scroller.querySelector('[id="3"]') as HTMLElement).style.height =
        "100px"
      await listen([timed])
      tap(sticky())
      tap(toggle())
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
      scroller.dispatchEvent(new WheelEvent("wheel"))
      await settledAt(220)
      await vi.advanceTimersByTimeAsync(500)
      expect(seek).toHaveBeenCalledExactlyOnceWith(70)
      audio().currentTime = 70.5
      audio().dispatchEvent(new Event("timeupdate"))
      for (let frame = 0; frame < 60; frame++)
        await new Promise((resolve) => requestAnimationFrame(resolve))
      expect(scroller.scrollTop).toBe(220)
    })

    // Scrolled to with the lock on before ▶: playing starts there.
    // Salmo 119: back at the top, ▶ began at verse 1, past the heading and
    // the «Alef» said before it (a verse 0, untimed).
    it("starts ▶ at the part's start, its heading, when scrolled to its first verse", async () => {
      await listen([timed])
      tap(sticky())
      await settledAt(100)
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
      scroller.dispatchEvent(new WheelEvent("wheel"))
      await settledAt(0)
      await vi.advanceTimersByTimeAsync(500)
      const set = vi.spyOn(HTMLMediaElement.prototype, "src", "set")
      tap(toggle())
      expect(set).toHaveBeenLastCalledWith(`${timed.url}#t=56.5`)
    })

    it("starts ▶ at the verse scrolled to before playing", async () => {
      ;(scroller.querySelector('[id="3"]') as HTMLElement).style.height =
        "100px"
      await listen([timed])
      tap(sticky())
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
      scroller.dispatchEvent(new WheelEvent("wheel"))
      await settledAt(220)
      await vi.advanceTimersByTimeAsync(500)
      expect(seek).not.toHaveBeenCalled()
      const set = vi.spyOn(HTMLMediaElement.prototype, "src", "set")
      tap(toggle())
      expect(set).toHaveBeenLastCalledWith(`${timed.url}#t=70`)
    })

    it("waits for the scrolling to stop: not before 500 ms", async () => {
      await listen([timed])
      tap(sticky())
      tap(toggle())
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
      // The wheel first, as a reader's: then the text moves.
      scroller.dispatchEvent(new WheelEvent("wheel"))
      await settledAt(250)
      await vi.advanceTimersByTimeAsync(400)
      expect(seek).not.toHaveBeenCalled()
      // A scroll event of the swipe's momentum restarts the wait.
      scroller.dispatchEvent(new Event("scroll"))
      await vi.advanceTimersByTimeAsync(400)
      expect(seek).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(100)
      expect(seek).toHaveBeenCalledOnce()
    })

    // Salmo 119 in parts: the verse scrolled to was in the next part, and
    // only the part playing was looked through.
    it("moves into another part of a chapter read in parts", async () => {
      const first: ChapterEpisode = {
        ...day3,
        range: [1, 2],
        start: 58,
        end: 70,
        verses: [
          [1, 58],
          [2, 64],
        ],
      }
      const second: ChapterEpisode = {
        ...day3,
        day: 4,
        url: "https://anchor.fm/s/x/podcast/play/4.m4a",
        range: [3, 3],
        start: 500,
        end: 520,
        verses: [[3, 501.8]],
      }
      const into = vi.spyOn(TestBed.inject(PodcastPlayerService), "seekInPart")
      await listen([first, second])
      tap(sticky())
      tap(toggle())
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
      // Verse 3 (400 to 600) at the line.
      // The wheel first, as a reader's: then the text moves.
      scroller.dispatchEvent(new WheelEvent("wheel"))
      await settledAt(450)
      await vi.advanceTimersByTimeAsync(500)
      expect(into).toHaveBeenCalledOnce()
      expect(into.mock.calls[0][0].range).toEqual([3, 3])
      // Its first verse: from the part's start (here just before the verse).
      expect(into.mock.calls[0][1]).toBe(501.2)
      // Named as ▶ names it: the lock screen said "Dia 3 - …", the API's.
      const player = TestBed.inject(PodcastPlayerService)
      expect(player.current()?.title).toBe("Êxodo 5")
    })

    // ▶ after a sticky scroll into a later part loaded it, paused.
    it("plays from a later part scrolled to before ▶", async () => {
      const first: ChapterEpisode = {
        ...day3,
        range: [1, 2],
        start: 58,
        end: 70,
        verses: [
          [1, 58],
          [2, 64],
        ],
      }
      const second: ChapterEpisode = {
        ...day3,
        day: 4,
        url: "https://anchor.fm/s/x/podcast/play/4.m4a",
        range: [3, 3],
        start: 500,
        end: 520,
        verses: [[3, 501.8]],
      }
      await listen([first, second])
      tap(sticky())
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
      scroller.dispatchEvent(new WheelEvent("wheel"))
      await settledAt(450)
      await vi.advanceTimersByTimeAsync(500)
      tap(toggle())
      expect(audio().src).toBe(`${second.url}#t=501.2`)
      expect(TestBed.inject(PodcastPlayerService).current()?.title).toBe(
        "Êxodo 5",
      )
    })

    // At the chapter's end a wheel moves nothing: it jumped 47 s back.
    it("leaves the audio when the wheel doesn't move the text", async () => {
      await listen([timed])
      tap(sticky())
      tap(toggle())
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
      scroller.dispatchEvent(new WheelEvent("wheel"))
      await vi.advanceTimersByTimeAsync(500)
      expect(seek).not.toHaveBeenCalled()
    })

    // Paged: a wheel, PageDown or a vertical swipe turns no page, and the
    // verse carried over onto it took the audio back.
    it("in pages, follows a page turned, not a wheel that turned none", async () => {
      const pages = document.createElement("div")
      pages.className = "paged-view-container"
      pages.style.cssText = "width:300px;height:100px;overflow:hidden"
      pages.append(
        Object.assign(document.createElement("div"), {
          style: "width:900px;height:1px",
        }),
      )
      scroller.prepend(pages)
      // ▶ on verse 1's page (where it starts); turned, verse 2 ends on the
      // page shown and verse 3 is wholly on the next one.
      let turned = false
      for (const [number, left, before] of [
        [1, -600, 10],
        [2, 10, 400],
        [3, 400, 700],
      ]) {
        vi.spyOn(
          scroller.querySelector(`[id="${number}"]`) as HTMLElement,
          "getClientRects",
        ).mockImplementation(
          () =>
            [
              new DOMRect(turned ? left : before, 0, 200, 100),
            ] as unknown as DOMRectList,
        )
      }
      fixture.componentRef.setInput("paged", true)
      await listen([timed])
      tap(sticky())
      tap(toggle())
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
      scroller.dispatchEvent(new WheelEvent("wheel"))
      await vi.advanceTimersByTimeAsync(500)
      expect(seek).not.toHaveBeenCalled()

      scroller.dispatchEvent(new WheelEvent("wheel"))
      pages.scrollLeft = 300
      turned = true
      await vi.advanceTimersByTimeAsync(500)
      expect(seek).toHaveBeenCalledExactlyOnceWith(64)
    })

    // A page turned: the audio goes to the first verse wholly on it, not the
    // end of the one carried over from the page before.
    it("in pages, goes to the first verse wholly on the page turned to", async () => {
      const pages = document.createElement("div")
      pages.className = "paged-view-container"
      pages.style.cssText = "width:300px;height:100px;overflow:hidden"
      pages.append(
        Object.assign(document.createElement("div"), {
          style: "width:900px;height:1px",
        }),
      )
      scroller.prepend(pages)
      // Verse 1 ends on this page (its start on the one before), verse 2 is
      // all here, verse 3 begins here and goes on to the next.
      const rects: Record<number, DOMRect[]> = {
        1: [new DOMRect(-290, 0, 200, 100), new DOMRect(10, 0, 200, 20)],
        2: [new DOMRect(10, 30, 200, 40)],
        3: [new DOMRect(10, 80, 200, 20), new DOMRect(310, 0, 200, 50)],
      }
      // ▶ on verse 1's page, where it starts.
      const first: Record<number, DOMRect[]> = {
        1: [new DOMRect(10, 0, 200, 100)],
        2: [new DOMRect(310, 0, 200, 40)],
        3: [new DOMRect(610, 0, 200, 20)],
      }
      let turned = false
      for (const number of [1, 2, 3]) {
        vi.spyOn(
          scroller.querySelector(`[id="${number}"]`) as HTMLElement,
          "getClientRects",
        ).mockImplementation(
          () => (turned ? rects : first)[number] as unknown as DOMRectList,
        )
      }
      fixture.componentRef.setInput("paged", true)
      await listen([timed])
      tap(sticky())
      tap(toggle())
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
      scroller.dispatchEvent(new WheelEvent("wheel"))
      pages.scrollLeft = 300
      turned = true
      await vi.advanceTimersByTimeAsync(500)
      expect(seek).toHaveBeenCalledExactlyOnceWith(64)
    })

    // +15 s pressed just after a scroll was undone by the scroll's seek.
    it("lets the reader's own seek on the card win", async () => {
      await listen([timed])
      tap(sticky())
      tap(toggle())
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
      // The wheel first, as a reader's: then the text moves, tucking the
      // card; opened again, it's used.
      scroller.dispatchEvent(new WheelEvent("wheel"))
      await settledAt(250)
      ;(find(".audio-expand") as HTMLElement).click()
      fixture.detectChanges()
      find(".audio-player")?.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true }),
      )
      window.dispatchEvent(new PointerEvent("pointercancel"))
      await vi.advanceTimersByTimeAsync(500)
      expect(seek).not.toHaveBeenCalled()
    })

    // Owner: the reader's scroll tucks the card, and the audio still goes
    // where they scrolled to.
    it("tucks the card on the reader's scroll and still follows it", async () => {
      await listen([timed])
      tap(sticky())
      tap(toggle())
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
      await scrollAndRest()
      expect(TestBed.inject(PodcastPlayerService).collapsed()).toBe(true)
      expect(seek).toHaveBeenCalled()
    })

    it("does nothing with the switch off", async () => {
      await listen([timed])
      tap(toggle())
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
      await scrollAndRest()
      expect(seek).not.toHaveBeenCalled()
      // Still the reader's scroll: the card gets out of the way.
      expect(TestBed.inject(PodcastPlayerService).collapsed()).toBe(true)
    })

    it("leaves the apps' side card open on the reader's scroll", async () => {
      TestBed.inject(NativeChromeService).playerAtSide.set(true)
      await listen([timed])
      tap(toggle())
      TestBed.inject(PodcastPlayerService).collapsed.set(false)
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
      await scrollAndRest()
      expect(TestBed.inject(PodcastPlayerService).collapsed()).toBe(false)
    })

    // Only the reader's own scroll: not the text following the audio.
    it("keeps the card open when the text moves by itself", async () => {
      await listen([timed])
      tap(toggle())
      await settledAt(250)
      expect(TestBed.inject(PodcastPlayerService).collapsed()).toBe(false)
    })
  })

  describe("read-along", () => {
    const withVerses: ChapterEpisode = {
      ...day3,
      verses: [
        [1, 58],
        [2, 64],
        [3, 70],
      ],
    }
    let read: (number | null)[]
    const at = (seconds: number) => {
      const stream = audio()
      stream.currentTime = seconds
      stream.dispatchEvent(new Event("timeupdate"))
      fixture.detectChanges()
    }

    beforeEach(() => {
      read = []
      fixture.componentInstance.readingVerse.subscribe((verse) =>
        read.push(verse),
      )
    })

    it("tells the reader each verse as the reading reaches it", async () => {
      await listen([withVerses])
      tap(toggle())
      at(57)
      at(59)
      at(65)
      at(71)
      expect(read.filter((verse) => verse !== null)).toEqual([1, 2, 3])
    })

    it("moves the mark on a moment before the verse is heard", async () => {
      await listen([withVerses])
      tap(toggle())
      at(63.8)
      expect(read.at(-1)).toBe(1)
      // Verse 2 is timed at 64: its mark is on by 63.9.
      at(63.9)
      expect(read.at(-1)).toBe(2)
    })

    describe("glide", () => {
      let page: HTMLElement

      // A 300px window on three 200px verses; nothing covers it.
      beforeEach(() => {
        page = document.createElement("div")
        page.style.cssText =
          "position:fixed;top:0;left:0;width:300px;height:300px;overflow:auto"
        const text = document.createElement("div")
        for (const number of [1, 2, 3]) {
          const verse = document.createElement("div")
          verse.id = String(number)
          verse.style.height = "200px"
          text.append(verse)
        }
        page.append(
          text,
          Object.assign(document.createElement("div"), {
            style: "height:600px",
          }),
        )
        document.body.append(page)
        fixture.componentRef.setInput("scrollElement", page)
        fixture.componentRef.setInput("lineHeightElement", text)
      })
      afterEach(() => page.remove())

      const playAt = async (seconds: number) => {
        await listen([{ ...withVerses, end: 76 }])
        vi.useFakeTimers({
          toFake: [
            "requestAnimationFrame",
            "cancelAnimationFrame",
            "setTimeout",
            "clearTimeout",
            "Date",
          ],
        })
        tap(toggle())
        audio().currentTime = seconds
      }

      // The reading area: the middle 75% of 300px, from 37.5 to 262.5.
      // Blind playtest: ▶ after «Abrir Mt 4,18-22» began at verse 1 and
      // scrolled away from 18. It starts at the verse on screen.
      it("starts ▶ at the verse on screen, not the chapter's top", async () => {
        page.scrollTop = 200
        await listen([{ ...withVerses, end: 76 }])
        tap(toggle())
        expect(audio().src).toBe(`${day3.url}#t=64`)
      })

      // Review: a start saved in another chapter (left without ▶) took ▶'s
      // place and the chapter began at its top.
      it("starts ▶ at the verse on screen over a start saved in another chapter", async () => {
        page.scrollTop = 200
        await listen([{ ...withVerses, end: 76 }])
        ;(
          fixture.componentInstance as unknown as {
            startAt: { set(value: unknown): void }
          }
        ).startAt.set({ chapter: "gn/3", part: withVerses, start: 10 })
        tap(toggle())
        expect(audio().src).toBe(`${day3.url}#t=64`)
      })

      // Owner: continuous play, and ⏭, began the next chapter as far in as
      // the last one's text was scrolled: it plays from its top.
      it("plays a chapter arrived at while playing from its top", async () => {
        fixture.componentRef.setInput("chapterCount", 40)
        await listen([{ ...withVerses, end: 76 }])
        tap(toggle())
        tap(find("button.plan-skip"))
        page.scrollTop = 200
        const next = { ...withVerses, url: day3.url.replace("3.m4a", "4.m4a") }
        render("exo", 6)
        await answer([{ ...next, end: 76 }], 6)
        expect(audio().src).toBe(`${next.url}#t=56.5`)
      })

      it("starts ▶ at the chapter's start with its top on screen", async () => {
        await listen([{ ...withVerses, end: 76 }])
        tap(toggle())
        expect(audio().src).toBe(`${day3.url}#t=56.5`)
      })

      // Review: the parts compared as objects never matched, and one played
      // from the top (no start) began at verse 1, past its spoken heading.
      it("starts ▶ from the top of a chapter played from its top", async () => {
        await listen([{ ...withVerses, start: null, end: 76 }])
        tap(toggle())
        expect(audio().src).not.toContain("#t=58")
      })

      it("leaves the text still while the verse is wholly in the reading area", async () => {
        page.querySelectorAll<HTMLElement>("[id]").forEach((verse) => {
          verse.style.height = "100px"
        })
        // Half through verse 2, at 100 to 200px: inside the area.
        await playAt(67)
        vi.advanceTimersByTime(3000)
        expect(page.scrollTop).toBe(0)
      })

      // Owner: iOS drained the battery. At rest the glide looked again every
      // frame, 60 to 120 times a second, for the whole chapter.
      it("looks a few times a second, not every frame, while the text rests", async () => {
        page.querySelectorAll<HTMLElement>("[id]").forEach((verse) => {
          verse.style.height = "100px"
        })
        await playAt(67)
        const frames = vi.spyOn(globalThis, "requestAnimationFrame")
        vi.advanceTimersByTime(3000)
        expect(page.scrollTop).toBe(0)
        // 3 s at 250 ms: about a dozen, where every frame asked ~180.
        expect(frames.mock.calls.length).toBeLessThanOrEqual(14)
        expect(frames.mock.calls.length).toBeGreaterThanOrEqual(10)
      })

      it("eases a verse that leaves the area up to its top edge, then rests", async () => {
        // Verse 2 at 200 to 400px runs out of the area: its top goes to 37.5.
        await playAt(67)
        // Slowly: gathering speed over the first second...
        vi.advanceTimersByTime(1000)
        const early = page.scrollTop
        expect(early).toBeGreaterThan(5)
        expect(early).toBeLessThan(35)
        // ...and never faster than 45px a second.
        vi.advanceTimersByTime(2000)
        expect(page.scrollTop - early).toBeLessThanOrEqual(91)
        // A short landing: settled within 7 s in all.
        vi.advanceTimersByTime(4000)
        // Whole pixels, and it rests within one of the edge.
        expect(Math.abs(page.scrollTop - 162.5)).toBeLessThanOrEqual(1.5)
        const rested = page.scrollTop
        vi.advanceTimersByTime(2000)
        expect(page.scrollTop).toBe(rested)
      })

      // One eased scroll to verse 3's top at the area's edge (362.5): the
      // page jumped there (scrollTop at once), or rushed (the browser's
      // smooth scroll), or eased for seconds.
      const scrollsBack = () => {
        const from = page.scrollTop
        vi.advanceTimersByTime(100)
        // Setting off gently: not a jump.
        expect(page.scrollTop - from).toBeLessThan(40)
        vi.advanceTimersByTime(450)
        // Halfway or so, well under way.
        expect(page.scrollTop).toBeGreaterThan(from + 60)
        expect(page.scrollTop).toBeLessThan(362.5)
        vi.advanceTimersByTime(1000)
        expect(Math.abs(page.scrollTop - 362.5)).toBeLessThanOrEqual(1)
      }

      // A seek or ±15 s far off: there in one eased scroll.
      it("eases back to a verse a seek left off the screen", async () => {
        await playAt(59)
        vi.advanceTimersByTime(500)
        expect(page.scrollTop).toBe(0)
        // Verse 3, at 400 to 600px: below the 300px window.
        audio().currentTime = 71
        audio().dispatchEvent(new Event("timeupdate"))
        vi.advanceTimersByTime(20)
        scrollsBack()
      })

      // A scrub moves in steps under 2 s, no jump: it eased at 45 px/s.
      it("eases back to a verse a scrub's small steps left off the screen", async () => {
        await playAt(59)
        vi.advanceTimersByTime(500)
        for (let at = 60.5; at <= 71; at += 1.5) {
          audio().currentTime = at
          audio().dispatchEvent(new Event("timeupdate"))
          if (at < 71) vi.advanceTimersByTime(50)
        }
        vi.advanceTimersByTime(20)
        scrollsBack()
      })

      // At 2× the reading runs twice as fast: so does the glide, or it lags.
      it("glides at the reading's pace: twice as fast at 2×", async () => {
        TestBed.inject(PodcastPlayerService).setRate(2)
        expect(TestBed.inject(PodcastPlayerService).rate()).toBe(2)
        const own = vi.spyOn(
          fixture.componentInstance as unknown as { ownScroll(): void },
          "ownScroll",
        )
        await playAt(67)
        // Half the time it takes at 1× (settled within 7 s, there).
        vi.advanceTimersByTime(3500)
        expect(Math.abs(page.scrollTop - 162.5)).toBeLessThanOrEqual(1.5)
        // Blind test (Android): each step said as the app's own, the bars kept.
        expect(own).toHaveBeenCalled()
      })

      it("once slowing down, lands where it was headed and rests, whatever the reading does", async () => {
        await playAt(67)
        // Into its slowdown, 45px short of 162.5.
        vi.advanceTimersByTime(3600)
        const a = page.scrollTop
        vi.advanceTimersByTime(250)
        const before = page.scrollTop - a
        // The reading moves on to verse 3, 200px further down.
        audio().currentTime = 71
        vi.advanceTimersByTime(250)
        const after = page.scrollTop - (a + before)
        expect(after).toBeLessThanOrEqual(before + 1)
        // It lands where it was headed: still from there, half a second on.
        let landed = Number.NaN
        for (let waited = 0; waited < 6000; waited += 500) {
          landed = page.scrollTop
          vi.advanceTimersByTime(500)
          if (page.scrollTop === landed) break
        }
        expect(Math.abs(landed - 162.5)).toBeLessThanOrEqual(1.5)
        // Then still for a while (3 s), though verse 3 runs out of the area.
        vi.advanceTimersByTime(2000)
        expect(page.scrollTop).toBe(landed)
      })

      it("leaves the text alone for a while after the reader moves it", async () => {
        await playAt(67)
        page.dispatchEvent(new WheelEvent("wheel"))
        vi.advanceTimersByTime(4000)
        expect(page.scrollTop).toBe(0)
        vi.advanceTimersByTime(26000)
        expect(Math.abs(page.scrollTop - 162.5)).toBeLessThanOrEqual(1.5)
      })

      it("reads below a card dragged up over the text's top", async () => {
        await playAt(67)
        // The card over the page's top 106px: the area is 130.25 to 275.75.
        vi.spyOn(
          find(".audio-player") as HTMLElement,
          "getBoundingClientRect",
        ).mockReturnValue(new DOMRect(0, 0, 300, 106))
        // Verse 2 (200px) is taller than the area: its reading line, 300px
        // into the text, eases to the area's top.
        vi.advanceTimersByTime(20000)
        expect(Math.abs(page.scrollTop - 169.75)).toBeLessThanOrEqual(1.5)
      })

      it("carries no movement the top of the page refused", async () => {
        // Verse 1 starts at the very top: above the area, with nowhere to go.
        await playAt(58.5)
        vi.advanceTimersByTime(2000)
        expect(page.scrollTop).toBe(0)
        expect(
          Math.abs(
            (fixture.componentInstance as unknown as { glideCarry: number })
              .glideCarry,
          ),
        ).toBeLessThan(1)
      })

      it("stands back when the reader turns a page with a ‹ › arrow, by keyboard too", async () => {
        const arrow = document.createElement("button")
        arrow.className = "floating-nav-button next-chapter"
        document.body.append(arrow)
        try {
          await playAt(67)
          // Enter or Space on a button is a click without a pointerdown.
          arrow.click()
          vi.advanceTimersByTime(4000)
          expect(page.scrollTop).toBe(0)
        } finally {
          arrow.remove()
        }
      })

      it("keeps following through keys on the card's own controls", async () => {
        await playAt(67)
        toggle()?.dispatchEvent(
          new KeyboardEvent("keydown", { key: " ", bubbles: true }),
        )
        find('input[aria-label="Posição na leitura"]')?.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
        )
        vi.advanceTimersByTime(8000)
        expect(page.scrollTop).toBeGreaterThan(100)
      })

      it("stands back when the reader takes the scrollbar", async () => {
        await playAt(67)
        page.dispatchEvent(new PointerEvent("pointerdown"))
        vi.advanceTimersByTime(4000)
        expect(page.scrollTop).toBe(0)
      })

      describe("in pages", () => {
        let turns: ("next" | HTMLElement)[]
        // Verse 2 as column fragments: `here` px on this page, `after` on the next.
        const split = (here: number, after: number) => {
          const verse = page.querySelector('[id="2"]') as HTMLElement
          const parts = [
            new DOMRect(10, 0, 200, here),
            ...(after
              ? [new DOMRect(window.innerWidth + 10, 0, 200, after)]
              : []),
          ]
          vi.spyOn(verse, "getClientRects").mockReturnValue(
            parts as unknown as DOMRectList,
          )
          return verse
        }

        beforeEach(() => {
          fixture.componentRef.setInput("paged", true)
          turns = []
          fixture.componentInstance.pageTurn.subscribe((to) => turns.push(to))
        })

        it("doesn't glide the pages", async () => {
          await playAt(67)
          vi.advanceTimersByTime(2000)
          expect(page.scrollTop).toBe(0)
        })

        it("turns once the reading is past the verse's share of this page", async () => {
          split(100, 100)
          // Verse 2 reads from 64 to 70: half of it is here, so 67 is the turn.
          await playAt(66.4)
          vi.advanceTimersByTime(200)
          expect(turns).toEqual([])
          audio().currentTime = 67.2
          vi.advanceTimersByTime(200)
          expect(turns).toEqual(["next"])
        })

        it("turns to a verse that starts on a later page at once", async () => {
          const verse = split(0, 100)
          await playAt(64.5)
          vi.advanceTimersByTime(200)
          expect(turns).toEqual([verse])
        })

        it("counts the page as its container shows it, not the window", async () => {
          // A 400px-wide page container: a fragment at 450px is the next page.
          const container = document.createElement("div")
          container.className = "paged-view-container"
          container.style.cssText =
            "position:fixed;left:0;top:0;width:400px;height:10px"
          const verse = page.querySelector('[id="2"]') as HTMLElement
          verse.before(container)
          container.append(verse)
          vi.spyOn(verse, "getClientRects").mockReturnValue([
            new DOMRect(10, 0, 200, 100),
            new DOMRect(450, 0, 200, 100),
          ] as unknown as DOMRectList)
          try {
            await playAt(67.2)
            vi.advanceTimersByTime(200)
            expect(turns).toEqual(["next"])
          } finally {
            container.remove()
          }
        })

        // Owner (Android columns): after ⏭ the new chapter kept the last
        // one's page: the player's time, still the old chapter's, read as a
        // verse far into this one and turned the pages there.
        it("turns no page for a time outside the chapter's own stretch", async () => {
          const last = page.querySelector('[id="3"]') as HTMLElement
          vi.spyOn(last, "getClientRects").mockReturnValue([
            new DOMRect(window.innerWidth + 10, 0, 200, 100),
          ] as unknown as DOMRectList)
          // The chapter ends at 76: 80 is another chapter's time.
          await playAt(80)
          vi.advanceTimersByTime(200)
          expect(turns).toEqual([])
        })

        it("turns back to a verse wholly on an earlier page", async () => {
          const verse = page.querySelector('[id="2"]') as HTMLElement
          vi.spyOn(verse, "getClientRects").mockReturnValue([
            new DOMRect(-600, 0, 200, 100),
          ] as unknown as DOMRectList)
          await playAt(65)
          vi.advanceTimersByTime(200)
          expect(turns).toEqual([verse])
        })

        it("doesn't turn while the verse is all on this page", async () => {
          split(200, 0)
          await playAt(69.9)
          vi.advanceTimersByTime(500)
          expect(turns).toEqual([])
        })
      })
    })

    it("takes the mark away when paused, and at the chapter's end", async () => {
      await listen([withVerses])
      tap(toggle())
      at(65)
      expect(read.at(-1)).toBe(2)
      tap(toggle())
      expect(read.at(-1)).toBeNull()

      tap(toggle())
      at(71)
      expect(read.at(-1)).toBe(3)
      // Past the chapter's end (280.8): the player stops there.
      at(281)
      expect(read.at(-1)).toBeNull()
    })

    it("says nothing for a chapter whose episode isn't in the player", async () => {
      await listen([withVerses])
      tap(toggle())
      at(65)
      tap(toggle())
      render("exo", 6)
      await answer([{ ...withVerses, start: 280.8, end: 492.1 }], 6)
      expect(read.at(-1)).toBeNull()
    })
  })

  // The reader keeps --audio-card-height clear under the card (styles.css):
  // its rows must fit that height, or the text's last lines go under them.
  // Wider than tall, the player docks to the right edge instead (styles.css,
  // side-layout.ts): the Android app's side panel, the same rules.
  describe("wider than tall", () => {
    // Past the player's slide in (200 ms), and the frame the layout is measured in.
    const frames = () => new Promise((resolve) => setTimeout(resolve, 280))
    const box = (selector: string) =>
      (find(selector) as HTMLElement).getBoundingClientRect()
    let reader: HTMLElement
    beforeEach(() => {
      localStorage.removeItem("audioCollapsed")
      reader = document.createElement("bible-reader")
      const content = document.createElement("div")
      content.className = "mat-drawer-content"
      content.style.cssText =
        "position: fixed; inset: 56px 0 0 0; overflow: auto; box-sizing: border-box"
      const text = document.createElement("div")
      text.className = "bookBlock"
      text.setAttribute("role", "main")
      text.style.cssText = "width: 400px; height: 200px; margin-left: auto"
      content.append(text)
      reader.append(content)
      document.body.append(reader)
    })
    afterEach(async () => {
      reader.remove()
      await page.viewport(820, 1000)
    })

    for (const [width, height] of [
      [932, 430],
      [667, 375],
      [1100, 720],
    ] as const) {
      it(`docks to the right edge, as a strip and as a card (${width}x${height})`, async () => {
        await page.viewport(width, height)
        await listen()
        await frames()
        const card = box(".audio-player")
        expect(Math.round(card.right)).toBe(width)
        expect(Math.round(card.width)).toBe(
          Math.round(Math.min(300, width * 0.4)),
        )
        expect(card.top).toBeGreaterThanOrEqual(56)
        expect(card.bottom).toBeLessThanOrEqual(height)
        // The cover leads where the screen is tall enough, the controls first where not.
        expect((find(".audio-art") as HTMLElement).checkVisibility()).toBe(
          height > 560,
        )
        // The grip, a button on the left edge, tucks it into the strip.
        const grip = find("button.audio-grabber") as HTMLButtonElement
        expect(grip.getAttribute("aria-label")).toBe("Minimizar o leitor")
        expect(grip.getBoundingClientRect().height).toBeGreaterThan(100)
        grip.click()
        fixture.detectChanges()
        await frames()
        const strip = box(".audio-mini")
        expect(Math.round(strip.right)).toBe(width)
        expect(Math.round(strip.width)).toBe(80)
        // ⏮ ▶ ⏭ top to bottom, centred on the strip's column.
        const column = [".audio-mini-step", ".audio-toggle"].map((part) =>
          Array.from(
            fixture.nativeElement.querySelectorAll(`.audio-mini ${part}`),
          ).map((e) => (e as HTMLElement).getBoundingClientRect()),
        )
        const [previous, next] = column[0]
        const [play] = column[1]
        expect(previous.bottom).toBeLessThanOrEqual(play.top)
        expect(play.bottom).toBeLessThanOrEqual(next.top)
        expect(Math.abs(previous.left - play.left)).toBeLessThanOrEqual(2)
        // The grip opens it again, by keyboard too.
        const expand = find(".audio-expand") as HTMLButtonElement
        expect(expand.getAttribute("aria-label")).toContain("Mostrar o leitor")
        expect(expand.getBoundingClientRect().height).toBeGreaterThan(100)
        expand.click()
        fixture.detectChanges()
        expect(find(".audio-player")).not.toBeNull()
      })
    }

    it("leaves the text where it is while the reader's margin holds the player, else tilts it left, else makes room", async () => {
      await page.viewport(932, 430)
      const text = reader.querySelector(".bookBlock") as HTMLElement
      const content = reader.firstElementChild as HTMLElement
      const shifted = () => Number.parseFloat(getComputedStyle(text).translate)
      // 150px of margin: the strip (80 and a gap) fits it, the card (300) doesn't.
      text.style.marginRight = "150px"
      const width = text.getBoundingClientRect().width
      await listen()
      await frames()
      expect(find(".audio-player")).not.toBeNull()
      // Owner: the card tilts the text left by what it needs, with its 32px of
      // air (300 + 32 - 150), unchanged.
      expect(shifted()).toBe(-182)
      expect(text.getBoundingClientRect().width).toBe(width)
      expect(getComputedStyle(content).paddingRight).toBe("0px")
      expect(document.body.classList.contains("player-shift")).toBe(true)
      expect(document.body.classList.contains("audio-side")).toBe(false)
      ;(find("button.audio-grabber") as HTMLButtonElement).click()
      fixture.detectChanges()
      await frames()
      expect(find(".audio-mini")).not.toBeNull()
      expect(getComputedStyle(content).paddingRight).toBe("0px")
      expect(document.body.classList.contains("player-shift")).toBe(false)
      expect(document.body.classList.contains("audio-side")).toBe(false)
      expect(Number.isNaN(shifted())).toBe(true)
      // Narrower, the strip tilts it 28px (80 + 8 - 60), and no more.
      text.style.marginRight = "60px"
      await page.viewport(931, 430)
      await frames()
      expect(shifted()).toBe(-28)
      expect(getComputedStyle(content).paddingRight).toBe("0px")
      // Only where the left margin can't take it too (24px stay) does the text reflow.
      text.style.marginLeft = "20px"
      text.style.marginRight = "auto"
      text.style.width = "830px"
      await page.viewport(930, 430)
      await frames()
      expect(getComputedStyle(content).paddingRight).toBe("80px")
      expect(document.body.classList.contains("audio-side")).toBe(true)
      expect(document.body.classList.contains("player-shift")).toBe(false)
      // The text stays left of the strip.
      expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(930 - 80)
    })

    it("keeps the shift while the text's classes and children change, as a page turn's slide does", async () => {
      await page.viewport(932, 430)
      const text = reader.querySelector(".bookBlock") as HTMLElement
      text.style.marginRight = "150px"
      await listen()
      await frames()
      const shifted = () => getComputedStyle(text).translate
      expect(shifted()).toBe("-182px")
      // What a re-measure mid-slide would see: a different margin.
      text.style.marginRight = "400px"
      text.classList.add("slide-in-right")
      text.append(document.createElement("span"))
      window.dispatchEvent(new Event("resize"))
      await frames()
      expect(shifted()).toBe("-182px")
    })

    it("holds the cover's room, so the card's height never changes as it is drawn", async () => {
      await page.viewport(1100, 720)
      await listen()
      await frames()
      const art = box(".audio-art")
      expect(Math.round(art.width)).toBe(Math.round(art.height))
      const before = box(".audio-player").height
      await vi.waitFor(() => expect(find(".audio-art img")).not.toBeNull(), {
        timeout: 5000,
      })
      expect(box(".audio-player").height).toBe(before)
    })

    // Owner: a +365 day's card showed a blank square: its episode has no art of its
    // own, the card takes the one the system's player shows for the stage.
    it("draws a +365 day's cover from its stage's art, never a blank square", async () => {
      await page.viewport(1100, 720)
      await listen()
      const player = TestBed.inject(PodcastPlayerService)
      TestBed.inject(Mais365Service).active.set({
        day: 3,
        title: "A Arca",
        theme: "A Arca",
        url: day3.url,
        duration: 1103,
        readings: [],
        reflection: 0,
      })
      player.throughEpisode.set(true)
      player.toggle({ ...day3, start: 0 })
      player.planSchedule.set({
        segments: [
          {
            url: day3.url,
            start: 0,
            title: "Introdução",
            artist: "+365 · Dia 3",
            offset: 0,
            art: { kind: "plan", day: 3, stage: "intro", title: "Introdução" },
          },
        ],
        length: 1103,
      })
      TestBed.tick()
      fixture.detectChanges()
      if (find(".audio-player") === null) tap(find(".audio-grabber"))
      await vi.waitFor(() => expect(find(".audio-art img")).not.toBeNull(), {
        timeout: 5000,
      })
      player.throughEpisode.set(false)
    })

    it("opens and tucks with a drag on the handle, never moving the player", async () => {
      await page.viewport(932, 430)
      await listen()
      await frames()
      const point = (type: string, x: number, y = 200) =>
        new PointerEvent(type, {
          bubbles: true,
          clientX: x,
          clientY: y,
          button: 0,
        })
      // Across, to the right, tucks the card.
      ;(find("button.audio-grabber") as HTMLElement).dispatchEvent(
        point("pointerdown", 700),
      )
      window.dispatchEvent(point("pointerup", 800))
      fixture.detectChanges()
      expect(find(".audio-mini")).not.toBeNull()
      // To the left opens the strip; a short drag does nothing.
      ;(find(".audio-mini") as HTMLElement).dispatchEvent(
        point("pointerdown", 900),
      )
      window.dispatchEvent(point("pointerup", 880))
      fixture.detectChanges()
      expect(find(".audio-mini")).not.toBeNull()
      ;(find(".audio-mini") as HTMLElement).dispatchEvent(
        point("pointerdown", 900),
      )
      window.dispatchEvent(point("pointerup", 820))
      fixture.detectChanges()
      expect(find(".audio-player")).not.toBeNull()
    })

    it("opens and tucks with a drag up and down on the handle upright", async () => {
      await listen()
      await frames()
      const point = (type: string, y: number) =>
        new PointerEvent(type, {
          bubbles: true,
          clientX: 100,
          clientY: y,
          button: 0,
        })
      ;(find("button.audio-grabber") as HTMLElement).dispatchEvent(
        point("pointerdown", 500),
      )
      window.dispatchEvent(point("pointerup", 600))
      fixture.detectChanges()
      expect(find(".audio-mini")).not.toBeNull()
      ;(find(".audio-mini") as HTMLElement).dispatchEvent(
        point("pointerdown", 600),
      )
      window.dispatchEvent(point("pointerup", 520))
      fixture.detectChanges()
      expect(find(".audio-player")).not.toBeNull()
      // It stays docked: no free repositioning.
      expect(find(".movable, .placed")).toBeNull()
    })

    it("stays at the foot upright", async () => {
      await listen()
      await frames()
      expect(find(".audio-art")).toBeNull()
      expect(document.body.classList.contains("audio-side")).toBe(false)
      expect(box(".audio-player").bottom).toBeGreaterThan(1000 - 40)
    })
  })

  // styles.css: upright, the player is the Android sheet: docked to the foot,
  // full width up to 640px, the mini narrow (280px); the arrows above either.
  it("docks upright as a full-width sheet to the foot, the mini as wide, the arrows above it", async () => {
    const arrow = document.createElement("button")
    arrow.className = "floating-nav-button next-chapter"
    arrow.style.cssText = "position: fixed; right: 24px; height: 48px"
    document.body.append(arrow)
    localStorage.removeItem("audioCollapsed")
    await page.viewport(500, 900)
    try {
      await listen()
      await new Promise((resolve) => setTimeout(resolve, 280))
      const card = (
        find(".audio-player") as HTMLElement
      ).getBoundingClientRect()
      expect(card.width).toBe(500)
      expect(Math.round(card.bottom)).toBe(900)
      expect(arrow.getBoundingClientRect().bottom).toBeLessThanOrEqual(card.top)
      await page.viewport(900, 1000)
      await new Promise((resolve) => setTimeout(resolve, 100))
      expect(
        (find(".audio-player") as HTMLElement).getBoundingClientRect().width,
      ).toBe(640)
      tap(find("button.audio-grabber"))
      await new Promise((resolve) => setTimeout(resolve, 280))
      const mini = (find(".audio-mini") as HTMLElement).getBoundingClientRect()
      expect(mini.width).toBe(640)
      expect(Math.round(mini.bottom)).toBe(1000)
      expect(arrow.getBoundingClientRect().bottom).toBeLessThanOrEqual(mini.top)
    } finally {
      await page.viewport(820, 1000)
      arrow.remove()
    }
  })

  // The speed read as plain text (playtest): a pill like its neighbours. The
  // chevron's 24px icon poked out of its 24px button's hover circle.
  it("sizes the speed as its neighbours, and the chevron inside its button", async () => {
    await listen()
    const box = (selector: string) =>
      (find(selector) as HTMLElement).getBoundingClientRect()
    expect(box(".audio-speed").height).toBe(box(".audio-continuous").height)
    expect(
      getComputedStyle(find(".audio-speed") as Element).borderTopStyle,
    ).not.toBe("none")
  })

  it("fits its rows inside --audio-card-height", async () => {
    await listen()
    const card = find(".audio-player") as HTMLElement
    const height = Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue(
        "--audio-card-height",
      ),
    )
    const box = card.getBoundingClientRect()
    expect(box.height).toBe(height)
    for (const part of card.querySelectorAll<HTMLElement>(
      "button, .audio-caption, .audio-time",
    )) {
      const inner = part.getBoundingClientRect()
      expect(inner.top).toBeGreaterThanOrEqual(box.top)
      expect(inner.bottom).toBeLessThanOrEqual(box.bottom)
    }
  })

  it("tucks into a pill that keeps playing, and comes back", async () => {
    await listen()
    tap(toggle())
    tap(byLabel("Minimizar o leitor"))
    expect(find(".audio-player")).toBeNull()
    expect(find(".audio-mini")).not.toBeNull()
    expect(audio().paused).toBe(false)
    expect(toggle()?.getAttribute("aria-label")).toBe("Pausar Êxodo 5")

    tap(toggle())
    expect(audio().paused).toBe(true)

    // The pill names the book and chapter (owner, Dec 8, as the apps'), the
    // player's ⏮ ⏭ beside ⏯ as in the apps.
    expect(find(".audio-mini")?.textContent).toContain("Êxodo 5")
    expect(
      fixture.nativeElement.querySelectorAll(".audio-mini .audio-mini-step")
        .length,
    ).toBe(2)
    tap(find(".audio-expand"))
    expect(find(".audio-player")).not.toBeNull()
    expect(find(".audio-mini")).toBeNull()
  })

  // Owner's output pill: on the web, only where the browser can cast.
  it("offers the browser's device picker only where it can cast", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    await listen()
    expect(find(".audio-cast")).toBeNull()
    player.castAvailable.set(true)
    fixture.detectChanges()
    const cast = vi.spyOn(player, "cast").mockImplementation(() => {})
    tap(find(".audio-cast"))
    expect(cast).toHaveBeenCalled()
  })

  it("keeps focus on the toggle that replaces the one pressed", async () => {
    await listen()
    tap(byLabel("Minimizar o leitor"))
    await fixture.whenStable()
    expect(document.activeElement?.classList).toContain("audio-expand")
    tap(find(".audio-expand"))
    await fixture.whenStable()
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Minimizar o leitor",
    )
  })

  // Study mode makes the player on the 🎧 tap, its lookup still on the way.
  it("doesn't flash the scroll buttons while the asked-for player loads", async () => {
    startListening()
    render("exo", 5)
    expect(find(".auto-scroll-controls")).toBeNull()
    await answer([day3])
    expect(find(".audio-player, .audio-mini")).not.toBeNull()
  })

  describe("in the paged view", () => {
    beforeEach(() => fixture.componentRef.setInput("paged", true))

    it("is the +365 player, with no scrolling to swap to", async () => {
      render("exo", 5)
      await answer([day3])
      expect(toggle()?.getAttribute("aria-label")).toBe("Ouvir Êxodo 5")
      expect(modeToggle()).toBeNull()
      tap(toggle())
      expect(audio().src).toBe(`${day3.url}#t=56.5`)
    })

    it("doesn't flash the card while looking up after a chapter without one", async () => {
      render("exo", 7)
      await answer(null, 7)
      render("exo", 8)
      expect(find(".audio-player")).toBeNull()
      await answer(null, 8)
      expect(find(".audio-player")).toBeNull()
    })

    it("shows nothing where no episode reads the chapter", async () => {
      render("exo", 7)
      await answer(null, 7)
      expect(find(".auto-scroll-controls")).toBeNull()
    })

    it("stays «Ouvir» back in the scrolling view", async () => {
      render("exo", 5)
      await answer([day3])
      tap(toggle())
      fixture.componentRef.setInput("paged", false)
      fixture.detectChanges()
      expect(toggle()?.getAttribute("aria-label")).toBe("Pausar Êxodo 5")
    })

    it("leaves the scrolling controls as they were after a look at the pages", async () => {
      render("exo", 5)
      await answer([day3])
      fixture.componentRef.setInput("paged", false)
      fixture.detectChanges()
      expect(toggle()?.getAttribute("aria-label")).toBe(
        "Ativar deslocamento automático",
      )
      expect(TestBed.inject(PodcastPlayerService).mode()).toBe("scroll")
    })
  })

  describe("position slider", () => {
    const slider = () =>
      find('input[aria-label="Posição na leitura"]') as HTMLInputElement | null
    /** Plays the chapter and reports an episode 1103 s long. */
    const playing = async (episode: ChapterEpisode = day3) => {
      await listen([episode])
      tap(toggle())
      const stream = audio()
      Object.defineProperty(stream, "duration", { value: 1103 })
      stream.dispatchEvent(new Event("durationchange"))
      fixture.detectChanges()
      return stream
    }
    const at = (stream: HTMLAudioElement, seconds: number) => {
      stream.currentTime = seconds
      stream.dispatchEvent(new Event("timeupdate"))
      fixture.detectChanges()
    }

    it("waits for the chapter's episode", async () => {
      await listen()
      expect(slider()?.disabled).toBe(true)
    })

    it("spans the chapter's reading, from its start to its end", async () => {
      await playing()
      expect(slider()?.disabled).toBe(false)
      expect(slider()?.min).toBe("56.5")
      expect(slider()?.max).toBe("280.8")
    })

    it("follows the playback, said as time into the chapter", async () => {
      const stream = await playing()
      at(stream, 256.5)
      expect(slider()?.value).toBe("256.5")
      expect(slider()?.getAttribute("aria-valuetext")).toBe("3:20 de 3:44")
    })

    it("stays at the chapter's end while the episode plays on", async () => {
      const stream = await playing()
      at(stream, 600)
      expect(slider()?.value).toBe("280.8")
    })

    it("moves the episode to where it is dropped", async () => {
      const stream = await playing()
      const input = slider() as HTMLInputElement
      input.value = "200"
      input.dispatchEvent(new Event("input"))
      input.dispatchEvent(new Event("change"))
      fixture.detectChanges()
      expect(stream.currentTime).toBe(200)
    })

    it("says no negative time before an unknown end is known", async () => {
      await listen([{ ...day3, end: null }])
      tap(toggle())
      expect(slider()?.getAttribute("aria-valuetext")).toBe("0:00 de 0:00")
    })

    it("runs to the episode's end when the chapter's end is unknown", async () => {
      await playing({ ...day3, end: null })
      expect(slider()?.max).toBe("1103")
    })
  })

  describe("by verse", () => {
    const verses: ChapterEpisode = {
      ...day3,
      verses: [
        [1, 60],
        [2, 100],
        [3, 150],
      ],
    }
    const skipBack = () => find("button.skip-back")
    const skipForward = () => find("button.skip-forward")
    const thumb = () =>
      fixture.debugElement
        .query(By.directive(MatSliderThumb))
        .injector.get(MatSliderThumb)
    const input = () =>
      find(
        'input[aria-label="Posição na leitura"]',
      ) as unknown as HTMLInputElement
    const label = () => find(".audio-verse")?.textContent?.trim() ?? null
    const player = () => TestBed.inject(PodcastPlayerService)
    const playing = async (episode: ChapterEpisode = verses) => {
      await listen([episode])
      tap(toggle())
      const stream = audio()
      Object.defineProperty(stream, "duration", { value: 1103 })
      stream.dispatchEvent(new Event("durationchange"))
      fixture.detectChanges()
      return stream
    }
    const at = (stream: HTMLAudioElement, seconds: number) => {
      stream.currentTime = seconds
      stream.dispatchEvent(new Event("timeupdate"))
      fixture.detectChanges()
    }
    /** The thumb dragged to `value` and let go, the slider's change after. */
    const drag = (value: number, { move = true } = {}) => {
      thumb().dragStart.emit({} as never)
      input().value = String(value)
      if (move) input().dispatchEvent(new Event("pointermove"))
      input().dispatchEvent(new Event("input"))
      fixture.detectChanges()
    }
    const release = (value: number) => {
      thumb().dragEnd.emit({ value } as never)
      thumb().valueChange.emit(value)
      fixture.detectChanges()
    }

    afterEach(() => localStorage.removeItem("audioSkipBy"))

    it("steps to the next verse's start, and stays on the last", async () => {
      player().chooseSkipBy("verse")
      const stream = await playing()
      at(stream, 61)
      tap(skipForward())
      expect(stream.currentTime).toBe(100)
      tap(skipForward())
      expect(stream.currentTime).toBe(150)
      tap(skipForward())
      expect(stream.currentTime).toBe(150)
      // Before the first verse's start: on to it.
      at(stream, 58)
      tap(skipForward())
      expect(stream.currentTime).toBe(60)
    })

    it("steps back to this verse's start, or the one before within 2 s of it", async () => {
      player().chooseSkipBy("verse")
      const stream = await playing()
      at(stream, 110)
      tap(skipBack())
      expect(stream.currentTime).toBe(100)
      // Within 2 s of that start: the verse before.
      at(stream, 101.5)
      tap(skipBack())
      expect(stream.currentTime).toBe(60)
      // The first verse: its own start, however near.
      at(stream, 60.5)
      tap(skipBack())
      expect(stream.currentTime).toBe(60)
      // Before it, in the heading: back to the chapter's start, never ahead.
      at(stream, 58)
      tap(skipBack())
      expect(stream.currentTime).toBe(56.5)
    })

    it("looks and speaks as a verse step, as 15 s otherwise", async () => {
      await playing()
      expect(skipBack()?.getAttribute("aria-label")).toBe("Recuar 15 segundos")
      expect(skipForward()?.textContent).toContain("15")
      player().chooseSkipBy("verse")
      fixture.detectChanges()
      expect(skipBack()?.getAttribute("aria-label")).toBe("Versículo anterior")
      expect(skipForward()?.getAttribute("aria-label")).toBe(
        "Versículo seguinte",
      )
      expect(skipForward()?.textContent).toContain("v.")
      expect(skipForward()?.textContent).not.toContain("15")
    })

    it("skips 15 s when the chapter has no verse timings", async () => {
      player().chooseSkipBy("verse")
      const stream = await playing(day3)
      expect(skipForward()?.getAttribute("aria-label")).toBe(
        "Avançar 15 segundos",
      )
      at(stream, 100)
      tap(skipForward())
      expect(stream.currentTime).toBe(115)
      tap(skipBack())
      expect(stream.currentTime).toBe(100)
    })

    it("keeps the choice for the next opening", () => {
      expect(player().skipBy()).toBe("time")
      player().chooseSkipBy("verse")
      expect(localStorage.getItem("audioSkipBy")).toBe("verse")
      TestBed.resetTestingModule()
      expect(TestBed.inject(PodcastPlayerService).skipBy()).toBe("verse")
    })

    it("snaps a drag to the start of the verse under the thumb, with one seek", async () => {
      const stream = await playing()
      const seek = vi.spyOn(player(), "seek")
      drag(104)
      expect(label()).toBe("Versículo 2")
      input().value = "40"
      input().dispatchEvent(new Event("input"))
      fixture.detectChanges()
      // Before the first: the first.
      expect(label()).toBe("Versículo 1")
      input().value = "155"
      input().dispatchEvent(new Event("input"))
      fixture.detectChanges()
      expect(label()).toBe("Versículo 3")
      input().value = "104"
      input().dispatchEvent(new Event("input"))
      // The slider's change after the release, and before it, seek nothing more.
      thumb().valueChange.emit(104)
      expect(seek).not.toHaveBeenCalled()
      release(104)
      expect(seek).toHaveBeenCalledTimes(1)
      expect(stream.currentTime).toBe(100)
      expect(label()).toBeNull()
    })

    it("seeks a verse once also when the change comes before the release", async () => {
      const stream = await playing()
      const seek = vi.spyOn(player(), "seek")
      drag(104)
      thumb().valueChange.emit(104)
      thumb().dragEnd.emit({ value: 104 } as never)
      expect(seek).toHaveBeenCalledTimes(1)
      expect(stream.currentTime).toBe(100)
    })

    it("leaves a keyboard step and a tap on the track at their exact time", async () => {
      const stream = await playing()
      thumb().valueChange.emit(104)
      expect(stream.currentTime).toBe(104)
      // A tap: pressed and let go, the pointer never moved.
      drag(123, { move: false })
      release(123)
      expect(stream.currentTime).toBe(123)
    })

    it("shows no verse and snaps nothing without verse timings", async () => {
      const stream = await playing(day3)
      drag(104)
      expect(label()).toBeNull()
      release(104)
      expect(stream.currentTime).toBe(104)
    })

    it("counts a chapter in parts' verses across all of its parts", async () => {
      const part = (day: number, range: [number, number], start: number) =>
        ({
          day,
          title: `Dia ${day}`,
          url: `https://anchor.fm/s/x/podcast/play/${day}.m4a`,
          start,
          end: start + 300,
          range,
        }) satisfies ChapterEpisode
      const one: ChapterEpisode = {
        ...part(43, [1, 56], 1000),
        verses: [[1, 1005]],
      }
      const two: ChapterEpisode = {
        ...part(44, [57, 120], 1100),
        verses: [[57, 1150]],
      }
      await listen([two, { ...part(45, [121, 176], 1200) }, one])
      // The first part is about 295 s of the reading; verse 57 starts the second.
      drag(100)
      expect(label()).toBe("Versículo 1")
      drag(310)
      expect(label()).toBe("Versículo 57")
    })

    // Review: the last part with no end collapsed its verse marks to its start.
    it("places the verses of a last part with no end by the loaded stream's length", async () => {
      const part = (day: number, range: [number, number], start: number) =>
        ({
          day,
          title: `Dia ${day}`,
          url: `https://anchor.fm/s/x/podcast/play/${day}.m4a`,
          start,
          end: start + 300,
          range,
        }) satisfies ChapterEpisode
      const one = part(43, [1, 56], 1000)
      const two: ChapterEpisode = {
        ...part(44, [57, 120], 1100),
        end: null,
        verses: [
          [57, 1150],
          [58, 1250],
        ],
      }
      await listen([one, two])
      TestBed.inject(PodcastPlayerService).toggle(two)
      const stream = audio()
      Object.defineProperty(stream, "duration", { value: 1500 })
      stream.dispatchEvent(new Event("durationchange"))
      fixture.detectChanges()
      // The first part is 300 s: verse 57 is at 350, verse 58 at 450.
      drag(400)
      expect(label()).toBe("Versículo 57")
      drag(460)
      expect(label()).toBe("Versículo 58")
    })

    describe("section ticks", () => {
      const timed = (gap: number): ChapterEpisode => ({
        ...day3,
        verses: Array.from({ length: 12 }, (_, i): [number, number] => [
          i + 1,
          60 + i * gap,
        ]),
      })
      const twelve = timed(10)
      const ticks = () =>
        [...fixture.nativeElement.querySelectorAll(".audio-tick")].map(
          (tick) => ({
            verse: (tick as HTMLElement).textContent?.trim(),
            left: (tick as HTMLElement).style.left,
          }),
        )
      const starts = (verses: number[]) => {
        fixture.componentRef.setInput("sectionStarts", verses)
        fixture.detectChanges()
      }

      it("ticks the first verse of each section, numbered, aria-hidden", async () => {
        await playing(twelve)
        starts([1, 4, 9])
        // Not verse 1: the chapter's opening, at the line's start (owner).
        expect(ticks().map((tick) => tick.verse)).toEqual(["4", "9"])
        // Verse 4 starts 90 s in; the chapter runs 56.5 to 280.8 s.
        expect(parseFloat(ticks()[0].left)).toBeCloseTo(
          ((90 - 56.5) / (280.8 - 56.5)) * 100,
          1,
        )
        expect(find(".audio-ticks")?.getAttribute("aria-hidden")).toBe("true")
      })

      it("doesn't mark another chapter's reading with this one's headings", async () => {
        const stream = await playing(twelve)
        starts([1, 4, 9])
        const plan = TestBed.inject(Mais365Service)
        TestBed.inject(PodcastPlayerService).throughEpisode.set(true)
        plan.active.set({
          day: 3,
          title: "A Arca de Noé",
          theme: "",
          url: day3.url,
          duration: 1103,
          reflection: 1000,
          readings: [
            { bookId: "gen", bookName: "Génesis", chapter: 6, episode: twelve },
          ],
        })
        at(stream, 70)
        TestBed.tick()
        fixture.detectChanges()
        expect(ticks().map((tick) => tick.verse)).toEqual(["5", "10"])
      })

      it("ticks every 5th verse when only the opening has a heading", async () => {
        await playing(twelve)
        starts([1])
        expect(ticks().map((tick) => tick.verse)).toEqual(["5", "10"])
        starts([])
        expect(ticks().map((tick) => tick.verse)).toEqual(["5", "10"])
      })

      it("has none without verse timings", async () => {
        await playing(day3)
        starts([1, 4])
        expect(ticks()).toEqual([])
      })

      it("numbers a tick only a number's width and 4 px after the last", () => {
        const at = (...fractions: number[]) =>
          fractions.map((fraction, i) => ({ verse: i + 1, fraction }))
        // 100 px: 1 and 2 are 6 px wide; 10 px apart clears 6 + 4.
        expect([...numberedTicks(at(0.1, 0.2, 0.25), 100)]).toEqual([1, 2])
        expect([...numberedTicks(at(0.1, 0.15), 100)]).toEqual([1])
      })

      it("keeps a tick but drops the number it would crowd", async () => {
        await playing(timed(2))
        // Verses 2 and 3 are 2 s apart on a 224 s track: a few px.
        starts([2, 3, 12])
        expect(ticks().map((tick) => tick.verse)).toEqual(["2", "", "12"])
      })
    })
  })
})
