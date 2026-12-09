import { NativeAudio } from "./native-audio"
import type { NativeAudioEvent, NativeAudioPlugin } from "./native-audio.types"

describe("NativeAudio", () => {
  let listener: (event: NativeAudioEvent) => void
  let plugin: { [K in keyof NativeAudioPlugin]: ReturnType<typeof vi.fn> }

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
  })

  let seq = 0
  const create = () => new NativeAudio(plugin as unknown as NativeAudioPlugin)
  // The calls go out in order, each after the one before has settled.
  const sent = () => new Promise((resolve) => setTimeout(resolve, 0))
  const report = (
    audio: NativeAudio,
    type: NativeAudioEvent["type"],
    state: Partial<NativeAudioEvent> = {},
  ) =>
    listener({
      id: audio.id,
      seq: ++seq,
      url: "",
      segment: -1,
      type,
      time: 0,
      duration: 300,
      paused: true,
      readyState: 1,
      rate: 1,
      ...state,
    })

  it("loads the stream at its #t=, after create, at the default speed", async () => {
    const audio = create()
    audio.defaultPlaybackRate = 1.25
    audio.src = "https://x/15.m4a#t=60.5"
    await audio.play()
    expect(plugin.create).toHaveBeenCalledWith({ id: audio.id })
    expect(plugin.load).toHaveBeenCalledWith({
      id: audio.id,
      url: "https://x/15.m4a",
      at: 60.5,
    })
    expect(plugin.setRate).toHaveBeenCalledWith({ id: audio.id, rate: 1.25 })
    expect(audio.currentTime).toBe(60.5)
    expect(audio.getAttribute("src")).toBe("https://x/15.m4a#t=60.5")
    expect(plugin.play).toHaveBeenCalledWith({ id: audio.id })
  })

  it("says paused false at once on play(), and caches what the player reports", () => {
    const audio = create()
    audio.src = "https://x/1.m4a"
    void audio.play()
    expect(audio.paused).toBe(false)
    const events: string[] = []
    for (const type of ["loadedmetadata", "pause"])
      audio.addEventListener(type, () => events.push(type))
    report(audio, "loadedmetadata", { time: 12, duration: 300 })
    expect(audio.readyState).toBe(1)
    expect(audio.duration).toBe(300)
    report(audio, "pause", { time: 14, paused: true })
    expect(audio.paused).toBe(true)
    expect(audio.currentTime).toBe(14)
    expect(events).toEqual(["loadedmetadata", "pause"])
  })

  // Read-along glides on the time between the player's reports.
  it("runs the time on between reports while playing, at its speed", async () => {
    vi.useFakeTimers({ toFake: ["performance"] })
    const audio = create()
    audio.src = "https://x/1.m4a"
    report(audio, "playing", { time: 10, paused: false, readyState: 4 })
    audio.playbackRate = 1.5
    vi.advanceTimersByTime(1000)
    expect(audio.currentTime).toBeCloseTo(11.5)
    await sent()
    expect(plugin.setRate).toHaveBeenLastCalledWith({ id: audio.id, rate: 1.5 })
  })

  // iOS stalling over a slow network: not paused, not sounding either.
  it("holds the time while asked to play but not yet sounding", () => {
    vi.useFakeTimers({ toFake: ["performance"] })
    const audio = create()
    audio.src = "https://x/1.m4a"
    report(audio, "waiting", { time: 10, paused: false, readyState: 1 })
    vi.advanceTimersByTime(3000)
    expect(audio.currentTime).toBe(10)
    report(audio, "playing", { time: 10, paused: false, readyState: 4 })
    vi.advanceTimersByTime(1000)
    expect(audio.currentTime).toBeCloseTo(11)
  })

  it("seeks, and empties on removeAttribute", async () => {
    const audio = create()
    audio.src = "https://x/1.m4a"
    audio.currentTime = 42
    expect(audio.currentTime).toBe(42)
    audio.removeAttribute("src")
    expect(audio.getAttribute("src")).toBeNull()
    await sent()
    expect(plugin.seek).toHaveBeenCalledWith({ id: audio.id, seconds: 42 })
    expect(plugin.load).toHaveBeenLastCalledWith({
      id: audio.id,
      url: "",
      at: 0,
    })
  })

  // The verse left flashed back after a sticky seek: a report sent before it.
  it("keeps a seek's time over reports sent before it landed", () => {
    const audio = create()
    audio.src = "https://x/1.m4a"
    report(audio, "timeupdate", { time: 10 })
    audio.currentTime = 70
    report(audio, "timeupdate", { time: 10.25 })
    expect(audio.currentTime).toBe(70)
    report(audio, "seeked", { time: 70 })
    report(audio, "timeupdate", { time: 70.25 })
    expect(audio.currentTime).toBe(70.25)
  })

  // The page asleep, events queued: older than a snapshot, they're stale.
  it("drops reports older than a snapshot, and takes up the snapshot's state", async () => {
    const audio = create()
    audio.src = "https://x/1.m4a#t=60"
    report(audio, "playing", { time: 61, paused: false, readyState: 4 })
    plugin.snapshot.mockResolvedValue({
      id: audio.id,
      seq: seq + 5,
      url: "https://x/2.m4a",
      segment: 1,
      type: "timeupdate",
      time: 42,
      duration: 900,
      paused: true,
      readyState: 1,
      rate: 1,
      played: [{ url: "https://x/1.m4a", from: 60, to: 300 }],
    })
    const events: string[] = []
    for (const type of ["segment", "timeupdate", "pause", "ended"])
      audio.addEventListener(type, () => events.push(type))
    const snapshot = await audio.snapshot()
    expect(snapshot?.played).toHaveLength(1)
    // On its way before the snapshot: older, so dropped.
    report(audio, "timeupdate", { seq: seq - 10, time: 200 })
    expect(events).toEqual([])
    audio.adopt(snapshot as NonNullable<typeof snapshot>)
    expect(events).toEqual(["segment", "timeupdate", "pause"])
    expect(audio.currentTime).toBe(42)
    expect(audio.segment).toBe(1)
    // Moved on to the next part's stream by the schedule.
    expect(audio.getAttribute("src")).toBe("https://x/2.m4a")
  })

  // The page asleep while paused, the lock screen's ▶ playing it: «play» alone
  // left the page buffering, as only «playing» ends the wait.
  it("says it is playing, not only that it played, when a snapshot resumes it", () => {
    const audio = create()
    audio.src = "https://x/1.m4a"
    report(audio, "pause", { time: 10, paused: true, readyState: 4 })
    const events: string[] = []
    for (const type of ["play", "playing", "pause"])
      audio.addEventListener(type, () => events.push(type))

    audio.adopt({
      id: audio.id,
      seq: seq + 5,
      url: "https://x/1.m4a",
      segment: 0,
      type: "timeupdate",
      time: 12,
      duration: 900,
      paused: false,
      readyState: 4,
      rate: 1,
      played: [],
    })

    expect(events).toEqual(["play", "playing"])
  })

  it("takes a new stream's url only from a move of its own", () => {
    const audio = create()
    audio.src = "https://x/2.m4a#t=10"
    // A report from before the new src, on its way: not the source.
    report(audio, "timeupdate", { url: "https://x/1.m4a", time: 5 })
    expect(audio.getAttribute("src")).toBe("https://x/2.m4a#t=10")
    report(audio, "segment", { url: "https://x/3.m4a", segment: 1, time: 0 })
    expect(audio.getAttribute("src")).toBe("https://x/3.m4a")
  })

  it("ignores what the stream left by a new src still reports", () => {
    const audio = create()
    audio.src = "https://x/2.m4a#t=10"
    const heard = vi.fn()
    audio.addEventListener("timeupdate", heard)
    report(audio, "timeupdate", {
      url: "https://x/1.m4a",
      time: 99,
      readyState: 4,
      paused: false,
    })
    expect(heard).not.toHaveBeenCalled()
    expect(audio.readyState).toBe(0)
    expect(audio.currentTime).toBe(10)
    expect(audio.paused).toBe(true)
    report(audio, "loadedmetadata", { url: "https://x/2.m4a", time: 10 })
    expect(audio.readyState).toBe(1)
  })

  it("says ended when the snapshot finds it stopped at the stream's end", async () => {
    const audio = create()
    audio.src = "https://x/1.m4a"
    report(audio, "playing", { time: 10, paused: false, readyState: 4 })
    const ended = vi.fn()
    audio.addEventListener("ended", ended)
    audio.adopt({
      id: audio.id,
      seq: 99,
      url: "https://x/1.m4a",
      segment: -1,
      type: "timeupdate",
      time: 300,
      duration: 300,
      paused: true,
      readyState: 1,
      rate: 1,
      played: [],
    })
    expect(ended).toHaveBeenCalled()
  })

  it("hands the schedule to its player, in order after create", async () => {
    const audio = create()
    const schedule = {
      segments: [
        { url: "u", start: 0, end: 10, title: "T", artist: "A", offset: 0 },
      ],
      length: 10,
    }
    audio.setSchedule(schedule)
    await sent()
    expect(plugin.setSchedule).toHaveBeenCalledWith({ id: audio.id, schedule })
  })

  it("only listens to its own player", () => {
    const audio = create()
    const other = create()
    const heard = vi.fn()
    audio.addEventListener("ended", heard)
    report(other, "ended")
    expect(heard).not.toHaveBeenCalled()
  })

  it("rejects a play cut short by a pause as the element does, AbortError", async () => {
    let refuse: (error: Error) => void = () => {}
    plugin.play.mockReturnValue(
      new Promise((_, reject) => {
        refuse = reject
      }),
    )
    const audio = create()
    audio.src = "https://x/1.m4a"
    const played = audio.play()
    audio.pause()
    await sent()
    refuse(new Error("paused"))
    await expect(played).rejects.toMatchObject({ name: "AbortError" })
  })

  // Android rejects a play replaced by another: ▶ twice made the service
  // forget a stream that went on playing.
  it("rejects a play replaced by a later one as AbortError", async () => {
    let refuse: (error: Error) => void = () => {}
    plugin.play.mockReturnValueOnce(
      new Promise((_, reject) => {
        refuse = reject
      }),
    )
    const audio = create()
    audio.src = "https://x/1.m4a"
    const first = audio.play()
    const second = audio.play()
    await sent()
    refuse(new Error("replaced"))
    await expect(first).rejects.toMatchObject({ name: "AbortError" })
    await expect(second).resolves.toBeUndefined()
  })

  it("reports a stream that fails to load as an error event", async () => {
    plugin.load.mockRejectedValue(new Error("gone"))
    const audio = create()
    const failed = vi.fn()
    audio.addEventListener("error", failed)
    audio.src = "https://x/1.m4a"
    await vi.waitFor(() => expect(failed).toHaveBeenCalled())
  })

  it("only warns of other refused calls, later calls still going out", async () => {
    plugin.seek.mockRejectedValue(new Error("gone"))
    plugin.setRate.mockRejectedValue(new Error("gone"))
    vi.spyOn(console, "warn").mockImplementation(() => {})
    const audio = create()
    const failed = vi.fn()
    audio.addEventListener("error", failed)
    audio.currentTime = 5
    audio.playbackRate = 2
    audio.pause()
    await vi.waitFor(() => expect(plugin.pause).toHaveBeenCalled())
    expect(failed).not.toHaveBeenCalled()
  })
})
