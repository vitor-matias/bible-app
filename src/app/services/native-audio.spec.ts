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
      addListener: vi.fn((_name, handler) => {
        listener = handler
        return Promise.resolve({ remove: () => Promise.resolve() })
      }),
    }
  })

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

  it("reports a failed call as an error event", async () => {
    plugin.seek.mockRejectedValue(new Error("gone"))
    const audio = create()
    const failed = vi.fn()
    audio.addEventListener("error", failed)
    audio.currentTime = 5
    await vi.waitFor(() => expect(failed).toHaveBeenCalled())
  })
})
