import { provideHttpClient } from "@angular/common/http"
import { provideHttpClientTesting } from "@angular/common/http/testing"
import { TestBed } from "@angular/core/testing"
import type { Subject } from "rxjs"
import { lastCall } from "../testing/spy-obj"
import { NATIVE_AUDIO_PLUGIN } from "../tokens"
import { AnalyticsService } from "./analytics.service"
import type { NativeAudioEvent, NativeAudioPlugin } from "./native-audio.types"
import { NativeChromeService } from "./native-chrome.service"
import type { NativeChromeAction } from "./native-chrome.types"
import {
  type ChapterEpisode,
  PodcastPlayerService,
} from "./podcast-player.service"
import { ToastService } from "./toast.service"

/** The player on the apps' own (NativeAudio): what differs from the web's. */
describe("PodcastPlayerService in the apps", () => {
  let plugin: { [K in keyof NativeAudioPlugin]: ReturnType<typeof vi.fn> }
  let listener: (event: NativeAudioEvent) => void = () => {}

  beforeEach(() => {
    const done = () => vi.fn().mockResolvedValue(undefined)
    plugin = {
      create: done(),
      load: done(),
      play: done(),
      pause: done(),
      seek: done(),
      setRate: done(),
      setMuted: done(),
      destroy: done(),
      setSchedule: done(),
      setSleep: done(),
      snapshot: done(),
      reset: done(),
      addListener: vi.fn((_name, handler) => {
        listener = handler
        return Promise.resolve({ remove: () => Promise.resolve() })
      }),
    }
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AnalyticsService, useValue: { track: vi.fn() } },
        { provide: NATIVE_AUDIO_PLUGIN, useValue: plugin },
      ],
    })
  })

  const part = (day: number, start: number): ChapterEpisode => ({
    day,
    title: "Salmo 119",
    url: `https://x/${day}.m4a`,
    start,
    end: start + 300,
  })
  const settle = async () => {
    TestBed.tick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  const event = (
    id: string,
    type: NativeAudioEvent["type"],
    state: Partial<NativeAudioEvent> = {},
  ): NativeAudioEvent => ({
    id,
    seq: ++seq,
    url: "",
    segment: -1,
    type,
    time: 0,
    duration: 900,
    paused: false,
    readyState: 4,
    rate: 1,
    ...state,
  })
  let seq = 0
  const playerId = () => plugin.create.mock.calls[0][0].id as string

  // Android: the next part, played muted to unlock it (Safari's rule), took
  // audio focus from the part playing, which paused. Its own player makes
  // the next part ready itself (the schedule).
  it("plays only the part heard: no standby player at all", async () => {
    const first = part(180, 60)
    const player = TestBed.inject(PodcastPlayerService)
    player.toggle(first, [first, part(181, 40)])
    await settle()
    expect(plugin.create).toHaveBeenCalledOnce()
    expect(plugin.play).toHaveBeenCalledOnce()
    expect(plugin.setMuted).not.toHaveBeenCalledWith(
      expect.objectContaining({ muted: true }),
    )
  })

  // A hidden page stops running a minute after Home: its timers stopped a
  // chapter at its end, or chained its parts, and stopped doing so.
  it("hands its player the chapter's parts to keep to by itself", async () => {
    const first = part(180, 60)
    const second = part(181, 40)
    const player = TestBed.inject(PodcastPlayerService)
    const art = {
      kind: "chapter" as const,
      colourway: "wisdom" as const,
      book: "Salmo",
      chapter: 119,
      liturgical: "118",
    }
    player.toggle({ ...first, skip: [100, 110], art }, [first, second])
    await settle()
    expect(plugin.reset).toHaveBeenCalled()
    const { schedule } = lastCall(plugin.setSchedule)[0]
    expect(schedule.length).toBe(600)
    expect(schedule.segments).toEqual([
      expect.objectContaining({
        url: "https://x/180.m4a",
        start: 60,
        end: 360.05,
        title: "Salmo 119",
        offset: 0,
        // The chapter's artwork, the app draws it (cover-art/SPEC.md).
        art,
      }),
      expect.objectContaining({
        url: "https://x/181.m4a",
        start: 40,
        // The last one's own end: it stops there.
        end: 340,
        offset: 300,
      }),
    ])
  })

  it("takes up the next part its player moved on to", async () => {
    const first = part(180, 60)
    const second = part(181, 40)
    const player = TestBed.inject(PodcastPlayerService)
    player.toggle(first, [first, second])
    await settle()
    listener(
      event(playerId(), "segment", {
        url: second.url,
        segment: 1,
        time: 40.2,
      }),
    )
    expect(player.current()?.url).toBe(second.url)
    expect(player.position()).toBeCloseTo(40.2, 1)
  })

  // Playtest: offline, the next part failed to load and the day was dropped:
  // ▶ then started a plain chapter. Its player keeps the part paused.
  it("keeps the part its player could not load, paused, and says so", async () => {
    const first = part(180, 60)
    const second = part(181, 40)
    const player = TestBed.inject(PodcastPlayerService)
    const toast = TestBed.inject(ToastService)
    const show = vi.spyOn(toast, "show")
    player.toggle(first, [first, second])
    await settle()
    const id = playerId()
    const held = { url: second.url, segment: 1, time: 40, paused: true }
    listener(event(id, "segment", held))
    listener(event(id, "pause", held))
    listener(event(id, "offline", held))
    expect(player.current()?.url).toBe(second.url)
    expect(player.playing()).toBe(false)
    expect(show).toHaveBeenCalledOnce()
  })

  // Owner: continuous play. Its player plays on into the next chapters by
  // itself, the page asleep, each on the lock screen on its own.
  it("queues the next chapters in its player's schedule in continuous play", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    const chapter = part(180, 60)
    const next = { ...part(181, 40), title: "Salmo 120" }
    player.continuous.set(true)
    player.upNext.set([next])
    player.toggle(chapter)
    await settle()
    const { schedule } = lastCall(plugin.setSchedule)[0]
    expect(schedule.segments).toEqual([
      expect.objectContaining({ url: chapter.url, title: "Salmo 119" }),
      expect.objectContaining({
        url: next.url,
        start: 40,
        end: 340,
        title: "Salmo 120",
        span: 300,
        // A breath before the next chapter (owner), kept by the player asleep.
        gap: 1.5,
      }),
    ])

    // Gone on to it: the reader is told, to follow.
    const moved: ChapterEpisode[] = []
    player.movedOn.subscribe((to) => moved.push(to))
    listener(
      event(playerId(), "segment", { url: next.url, segment: 1, time: 40.2 }),
    )
    expect(player.current()?.title).toBe("Salmo 120")
    expect(moved).toEqual([next])

    // Off: the chapter alone again.
    player.continuous.set(false)
    await settle()
    expect(lastCall(plugin.setSchedule)[0].schedule.segments).toHaveLength(1)
  })

  // Review: a queued chapter with no end got no span, so the lock screen showed the previous chapter's
  // length (and it played on past where the next part starts).
  it("gives a queued chapter with no end the end and span the next part of its stream implies", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    const chapter = part(180, 60)
    const open = { ...part(181, 40), end: null, title: "Salmo 120" }
    const after = { ...part(181, 340), title: "Salmo 121" }
    player.continuous.set(true)
    player.upNext.set([open, after])
    player.toggle(chapter)
    await settle()
    const { schedule } = lastCall(plugin.setSchedule)[0]
    expect(schedule.segments[1]).toEqual(
      expect.objectContaining({
        url: open.url,
        start: 40,
        end: 340,
        span: 300,
      }),
    )
  })

  // Owner: Is 1 played on to Is 5 with Is 3's audio. The player's segment
  // counts in the schedule it held, which the page had re-sent since: read
  // in the new one, the index named a chapter further on.
  it("takes up the part its player went on to by stream and place, not index", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    const at = (title: string, day: number, start: number, end: number) => ({
      ...part(day, start),
      title,
      end,
    })
    const is1 = at("Isaías 1", 192, 53.2, 354.04)
    const is2 = at("Isaías 2", 192, 359.12, 546.78)
    const is3 = at("Isaías 3", 193, 51.36, 247.98)
    const is4 = at("Isaías 4", 193, 252.28, 314.35)
    const is5 = at("Isaías 5", 194, 51.56, 344.42)
    player.continuous.set(true)
    player.upNext.set([is2, is3, is4, is5])
    player.toggle(is1)
    await settle()
    listener(
      event(playerId(), "segment", { url: is2.url, segment: 1, time: 359.12 }),
    )
    await settle()
    // Sent before the player had the schedule re-sent from Is 2: index 2 of
    // the one from Is 1.
    listener(
      event(playerId(), "segment", { url: is3.url, segment: 2, time: 51.36 }),
    )
    expect(player.current()?.title).toBe("Isaías 3")
    // Review: with the list never trimmed (the reader left), Is 2 was queued
    // again after Is 3, and the two played in turn.
    await settle()
    expect(
      plugin.setSchedule.mock.calls
        .at(-1)?.[0]
        .schedule?.segments.map((segment: { title: string }) => segment.title),
    ).toEqual(["Isaías 3", "Isaías 4", "Isaías 5"])
    player.continuous.set(false)
  })

  // Review: gone on into a queued chapter read in parts, only its first part
  // stayed in the schedule once the queue was rebuilt past it.
  it("keeps a queued chapter's parts once its player has gone on into it", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    const chapter = part(180, 60)
    const first = { ...part(181, 40), title: "Salmo 119", end: 200 }
    const second = { ...part(182, 30), title: "Salmo 119" }
    const after = { ...part(183, 20), title: "Salmo 120" }
    player.continuous.set(true)
    player.upNext.set([first, second, after])
    player.toggle({ ...chapter, title: "Salmo 118" })
    await settle()
    listener(
      event(playerId(), "segment", { url: first.url, segment: 1, time: 40.2 }),
    )
    // The reader follows and the queue is rebuilt from the chapter after it.
    player.upNext.set([after])
    await settle()
    const urls = lastCall(plugin.setSchedule)[0].schedule.segments.map(
      (segment: { url: string }) => segment.url,
    )
    expect(urls).toEqual([first.url, second.url, after.url])
    player.continuous.set(false)
  })

  // Owner: Lc 7 opened after Lc 6 (one stream) played Lc 6: its schedule
  // reached the player after the seek and ▶, the old one ending where Lc 7
  // begins.
  it("tells its player a chapter's schedule before seeking and playing it", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    const six = { ...part(315, 44.2), end: 429.92, title: "Lucas 6" }
    const seven = { ...part(315, 429.92), end: 824.92, title: "Lucas 7" }
    player.toggle(six)
    await settle()
    listener(
      event(playerId(), "loadedmetadata", {
        url: six.url,
        time: 60,
        readyState: 1,
      }),
    )
    player.toggle(six)
    await settle()
    const order: string[] = []
    for (const name of ["setSchedule", "seek", "play"] as const)
      plugin[name].mockImplementation(() => {
        order.push(name)
        return Promise.resolve()
      })
    player.toggle(seven)
    await settle()
    expect(order.slice(0, 3)).toEqual(["setSchedule", "seek", "play"])
    expect(lastCall(plugin.setSchedule)[0].schedule.segments[0]).toEqual(
      expect.objectContaining({ start: 429.92, title: "Lucas 7" }),
    )
  })

  // Owner: the 🌙 sleep timer. Its player keeps it itself, the page asleep.
  it("hands its player the sleep timer, and takes it back", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    player.toggle(part(180, 60))
    await settle()
    player.setSleep(15)
    await settle()
    expect(lastCall(plugin.setSleep)[0]).toEqual({
      id: playerId(),
      seconds: 901,
    })
    expect(player.sleepLeft()).toBe("15 min")
    // The chapter's end: not a timer, the schedule stops there.
    player.setSleep(-1)
    await settle()
    expect(lastCall(plugin.setSleep)[0].seconds).toBeNull()
    expect(player.sleepLeft()).toBe("Fim do capítulo")
    player.setSleep(0)
    expect(player.sleepLeft()).toBeNull()
  })

  // Review: loading another stream resets the apps' player, its 🌙 with it;
  // the page has to hand it the timer again.
  it("hands the sleep timer again to a player loading another stream", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    player.toggle(part(180, 60))
    await settle()
    player.setSleep(15)
    await settle()
    const told = plugin.setSleep.mock.calls.length
    player.toggle({ ...part(30, 60), url: "https://example.test/other.m4a" })
    await settle()
    expect(plugin.setSleep.mock.calls.length).toBeGreaterThan(told)
    expect(lastCall(plugin.setSleep)[0].seconds).toBeGreaterThan(800)
  })

  // Playtest: the timer counted through a pause (15 → 4 min in 14), and the
  // player stopped the sound 33 s after the reader resumed.
  it("keeps the sleep timer's time paused, and tells its player what is left", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    player.toggle(part(180, 60))
    await settle()
    const id = playerId()
    listener(event(id, "play"))
    vi.useFakeTimers()
    player.setSleep(15)
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    listener(event(id, "pause", { paused: true }))
    await vi.advanceTimersByTimeAsync(1)
    // Told its remaining time paused: its player holds it till it plays.
    expect(lastCall(plugin.setSleep)[0].seconds).toBeCloseTo(10 * 60 + 1, 0)
    await vi.advanceTimersByTimeAsync(14 * 60_000)
    expect(player.sleepLeft()).toBe("10 min")
    listener(event(id, "play"))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(player.sleepLeft()).toBe("9 min")
    expect(lastCall(plugin.setSleep)[0].seconds).toBeCloseTo(10 * 60 + 1, 0)
  })

  // Woken, the page takes up where its player is before acting on what it
  // last knew (24 s, when the player was at 142).
  it("takes up its player's state on waking, with what it played", async () => {
    const first = part(180, 60)
    const player = TestBed.inject(PodcastPlayerService)
    player.toggle(first)
    await settle()
    const played = [{ url: first.url, from: 60, to: 202 }]
    plugin.snapshot.mockResolvedValue({
      ...event(playerId(), "timeupdate", { url: first.url, time: 202 }),
      seq: seq + 50,
      played,
    })
    const woke = vi.fn()
    player.woke.subscribe(woke)
    await player.wake()
    expect(woke).toHaveBeenCalledWith({ played, time: 202 })
    expect(player.position()).toBeCloseTo(202, 1)
  })

  // Review: a segment moved the place first, and what had played asleep
  // before it went uncounted.
  it("takes up what played before a day moves to another segment", async () => {
    const first = part(180, 60)
    const player = TestBed.inject(PodcastPlayerService)
    player.playThrough(true)
    player.toggle(first)
    await settle()
    const played = [{ url: first.url, from: 60, to: 200 }]
    plugin.snapshot.mockResolvedValue({
      ...event(playerId(), "timeupdate", { url: first.url, time: 202 }),
      seq: seq + 50,
      played,
    })
    const seen: number[] = []
    player.woke.subscribe(() => seen.push(player.position()))
    listener(
      event(playerId(), "segment", { url: first.url, segment: 1, time: 202 }),
    )
    await settle()
    expect(seen[0]).toBeLessThan(202)
    expect(player.position()).toBeCloseTo(202, 1)
    player.playThrough(false)
  })

  const asks = () =>
    Reflect.get(
      TestBed.inject(NativeChromeService),
      "actionSubject",
    ) as Subject<NativeChromeAction>

  // A button waking the page before it's visible: it seeked from the part
  // the page last knew, not the one the player had moved on to.
  it("takes up its player's state before a media button acts", async () => {
    const first = part(180, 60)
    const second = part(181, 40)
    const player = TestBed.inject(PodcastPlayerService)
    player.toggle(first, [first, second])
    await settle()
    plugin.snapshot.mockResolvedValue({
      ...event(playerId(), "timeupdate", {
        url: second.url,
        segment: 1,
        time: 50,
      }),
      seq: seq + 50,
      played: [],
    })
    asks().next({ id: "media-skip", seconds: 15 })
    await settle()
    expect(player.current()?.url).toBe(second.url)
    expect(plugin.seek).toHaveBeenLastCalledWith(
      expect.objectContaining({ seconds: 65 }),
    )
  })

  // ▶ on a chapter after a +365 day, a sticky seek into another part: the
  // parts changed with the part playing the same, and the player, told of
  // one part, stopped at its end.
  it("tells its player of parts taken up while the part stays", async () => {
    const first = part(180, 60)
    const second = part(181, 40)
    const player = TestBed.inject(PodcastPlayerService)
    player.toggle(first)
    await settle()
    expect(
      plugin.setSchedule.mock.lastCall?.[0].schedule.segments,
    ).toHaveLength(1)
    player.seekInPart(first, 100, [first, second])
    await settle()
    expect(
      plugin.setSchedule.mock.lastCall?.[0].schedule.segments,
    ).toHaveLength(2)
  })

  // The lock screen shows a +365 day's whole stream: a scrub is its time.
  it("seeks a +365 day's stream to the lock screen's scrub as is", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    player.throughEpisode.set(true)
    player.toggle({ ...part(3, 300), title: "Génesis 2" })
    await settle()
    asks().next({ id: "media-seek", seconds: 500 })
    await settle()
    expect(plugin.seek).toHaveBeenLastCalledWith(
      expect.objectContaining({ seconds: 500 }),
    )
  })

  // Android: a +365 day ended asleep; its queued "ended" came before the
  // page asked what was played, and the day ended with nothing counted.
  it("asks its player what it played before forgetting a stream that ended", async () => {
    const first = part(180, 60)
    const player = TestBed.inject(PodcastPlayerService)
    player.toggle(first)
    await settle()
    const played = [{ url: first.url, from: 60, to: 360 }]
    plugin.snapshot.mockResolvedValue({
      ...event(playerId(), "timeupdate", {
        url: first.url,
        time: 900,
        paused: true,
      }),
      seq: seq + 50,
      played,
    })
    let heldAtWake: unknown
    player.woke.subscribe(() => {
      heldAtWake = player.current()
    })
    listener(event(playerId(), "ended", { time: 900, paused: true }))
    await settle()
    expect(heldAtWake).toBeTruthy()
    expect(player.current()).toBeNull()
  })

  // Review: the player's pause at the part's end and its "ended" both told
  // the chapter was done: two turns of the chapter.
  it("tells a chapter done once when its player pauses and then ends", async () => {
    const first = part(180, 60)
    const player = TestBed.inject(PodcastPlayerService)
    const done = vi.fn()
    player.chapterDone.subscribe(done)
    player.toggle(first)
    await settle()
    listener(
      event(playerId(), "pause", { url: first.url, time: 359.9, paused: true }),
    )
    listener(
      event(playerId(), "ended", { url: first.url, time: 360, paused: true }),
    )
    await settle()
    expect(done).toHaveBeenCalledOnce()
  })

  // Owner: a chapter of another day's episode started seconds after ▶ once
  // something was paused in the player (preload made ready only an empty
  // one). The apps ready it on a second player, and ▶ swaps it in.
  describe("another episode's chapter, one held", () => {
    const ids = () => plugin.create.mock.calls.map(([{ id }]) => id as string)
    const loadsOf = (url: string) =>
      plugin.load.mock.calls.filter(([call]) => call.url === url)

    it("is loaded on a second player, then ▶ plays it with no new load", async () => {
      const held = part(4, 60)
      const next = part(5, 57)
      const player = TestBed.inject(PodcastPlayerService)
      player.toggle(held)
      await settle()
      player.pause()
      player.preload(next)
      await settle()
      const [first, second] = ids()
      expect(second).toBeDefined()
      expect(loadsOf(next.url)).toEqual([
        [{ id: second, url: next.url, at: 57 }],
      ])
      // Readied only: nothing plays on it, nor tells the lock screen.
      expect(plugin.play).not.toHaveBeenCalledWith({ id: second })
      expect(plugin.setSchedule).not.toHaveBeenCalledWith(
        expect.objectContaining({ id: second }),
      )

      player.toggle(next)
      await settle()
      expect(loadsOf(next.url)).toHaveLength(1)
      expect(plugin.play).toHaveBeenLastCalledWith({ id: second })
      const schedules = plugin.setSchedule.mock.calls
        .map(([call]) => call)
        .filter((call) => call.id === second)
      expect(schedules.at(-1)?.schedule.segments[0].url).toBe(next.url)
      // The one held is let go: no stream, no schedule.
      expect(plugin.load).toHaveBeenLastCalledWith({
        id: first,
        url: "",
        at: 0,
      })
      expect(plugin.setSchedule).toHaveBeenCalledWith({
        id: first,
        schedule: null,
      })
      expect(player.current()).toEqual(next)
    })

    // Review: the 🌙 timer stayed on the player let go, none on the one sounding.
    it("hands the sleep timer to the player swapped in", async () => {
      const player = TestBed.inject(PodcastPlayerService)
      player.toggle(part(4, 60))
      await settle()
      player.setSleep(15)
      player.pause()
      player.preload(part(5, 57))
      await settle()
      const [first, second] = ids()
      player.toggle(part(5, 57))
      await settle()
      const calls = plugin.setSleep.mock.calls.map(([call]) => call)
      expect(calls).toContainEqual({ id: first, seconds: null })
      const handed = calls.filter((call) => call.id === second).at(-1)
      expect(handed?.seconds).toBeGreaterThan(890)
      expect(handed?.seconds).toBeLessThanOrEqual(901)
      player.setSleep(0)
    })

    // Review: the failed stream stayed named on it, never loaded again.
    it("loads a failed preload again", async () => {
      const player = TestBed.inject(PodcastPlayerService)
      player.toggle(part(4, 60))
      await settle()
      player.preload(part(5, 57))
      await settle()
      const [, second] = ids()
      listener(
        event(second, "error", {
          url: "https://x/5.m4a",
          time: 57,
          paused: true,
        }),
      )
      await settle()
      player.preload(part(5, 57))
      await settle()
      expect(loadsOf("https://x/5.m4a")).toHaveLength(2)
    })

    it("keeps one player ready: another chapter replaces its stream", async () => {
      const player = TestBed.inject(PodcastPlayerService)
      player.toggle(part(4, 60))
      await settle()
      player.preload(part(5, 57))
      player.preload(part(5, 57))
      player.preload(part(6, 58))
      await settle()
      expect(ids()).toHaveLength(2)
      expect(loadsOf("https://x/5.m4a")).toHaveLength(1)
      expect(plugin.load).toHaveBeenLastCalledWith({
        id: ids()[1],
        url: "https://x/6.m4a",
        at: 58,
      })
      // ✕: listening over, its stream stops loading.
      player.stop()
      await settle()
      // Both emptied: the app then gives other apps their audio back.
      for (const id of ids()) {
        expect(plugin.load).toHaveBeenCalledWith({ id, url: "", at: 0 })
      }
    })

    it("readies nothing for the same episode's chapter: ▶ only seeks", async () => {
      const player = TestBed.inject(PodcastPlayerService)
      player.toggle(part(4, 60))
      await settle()
      player.preload(part(4, 400))
      await settle()
      expect(ids()).toHaveLength(1)
    })
  })
})
