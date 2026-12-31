import type {
  NativeAudioEvent,
  NativeAudioPlugin,
  NativeAudioSnapshot,
  NativeSchedule,
} from "./native-audio.types"

let created = 0

/** "https://…/15.m4a#t=60.5" → the stream and where it starts. */
const parseSource = (src: string): { url: string; at: number } => {
  const [url, fragment] = src.split("#")
  const at = Number(/(?:^|&)t=([\d.]+)/.exec(fragment ?? "")?.[1] ?? 0)
  return { url, at: Number.isFinite(at) ? at : 0 }
}

/**
 * The apps' native player (NativeAudioPlugin) in an HTMLAudioElement's
 * shape, as far as PodcastPlayerService uses one: its src (with #t=),
 * play/pause, currentTime, rate, mute and events. What the player reports
 * is cached, as the service reads it synchronously; currentTime runs on
 * between reports while playing, so read-along glides.
 */
export class NativeAudio extends EventTarget {
  readonly id = `audio-${++created}`
  preload = "none"
  defaultPlaybackRate = 1

  private source = ""
  private time = 0
  /** When `time` was reported (performance.now()). */
  private timeAt = 0
  private rate = 1
  private isMuted = false
  private state: NativeAudioEvent["readyState"] = 0
  private length = 0
  private isPaused = true
  /** play() calls so far: a later one supersedes those before it. */
  private plays = 0
  /** A seek asked for and not yet landed (the player's "seeked"). */
  private seekingTo?: number
  /** The latest report's seq: one older (a snapshot came since) is dropped. */
  private seenSeq = -1
  /** The schedule's segment the player said it's in; -1 none. */
  segment = -1
  private ready: Promise<void>

  constructor(private readonly plugin: NativeAudioPlugin) {
    super()
    this.ready = plugin.create({ id: this.id })
    void plugin.addListener("audio", (event) => {
      if (event.id === this.id) this.report(event)
    })
  }

  get src(): string {
    return this.source
  }

  set src(value: string) {
    this.source = value
    this.seekingTo = undefined
    this.state = 0
    this.length = 0
    this.isPaused = true
    const { url, at } = parseSource(value)
    this.setTime(at)
    // The default survives a new src, as on the element.
    this.rate = this.defaultPlaybackRate
    this.call(() => this.plugin.load({ id: this.id, url, at }), true)
    this.call(() => this.plugin.setRate({ id: this.id, rate: this.rate }))
  }

  getAttribute(name: string): string | null {
    return name === "src" && this.source ? this.source : null
  }

  removeAttribute(name: string): void {
    if (name !== "src") return
    this.source = ""
    this.state = 0
    this.length = 0
    this.call(() => this.plugin.load({ id: this.id, url: "", at: 0 }))
  }

  /** The element's reset: the src set after it does the loading. */
  load(): void {}

  get currentTime(): number {
    // Only while it sounds (4): asked to play but loading or stalled (1),
    // the time stands, or read-along ran ahead of the voice.
    if (this.isPaused || this.state < 4) return this.time
    const ran = ((performance.now() - this.timeAt) / 1000) * this.rate
    const at = this.time + ran
    return this.length > 0 ? Math.min(this.length, at) : at
  }

  set currentTime(seconds: number) {
    this.seekingTo = seconds
    this.setTime(seconds)
    this.call(() => this.plugin.seek({ id: this.id, seconds }))
  }

  get playbackRate(): number {
    return this.rate
  }

  set playbackRate(rate: number) {
    // From now on at the new speed.
    this.setTime(this.currentTime)
    this.rate = rate
    this.call(() => this.plugin.setRate({ id: this.id, rate }))
  }

  get muted(): boolean {
    return this.isMuted
  }

  set muted(muted: boolean) {
    this.isMuted = muted
    this.call(() => this.plugin.setMuted({ id: this.id, muted }))
  }

  get paused(): boolean {
    return this.isPaused
  }

  get readyState(): number {
    return this.state
  }

  get duration(): number {
    return this.length > 0 ? this.length : Number.NaN
  }

  play(): Promise<void> {
    if (!this.source) return Promise.reject(new Error("No source"))
    // At once, as the element: paused reads false before it sounds.
    this.isPaused = false
    this.setTime(this.time)
    const source = this.source
    const play = ++this.plays
    return this.ready
      .then(() => this.plugin.play({ id: this.id }))
      .catch((error: unknown) => {
        // Paused, given another stream, or played again (Android rejects the
        // play replaced) before it sounded: the element's AbortError, no
        // failure (the service then says nothing).
        if (this.isPaused || this.source !== source || play !== this.plays)
          throw new DOMException("Play aborted", "AbortError")
        throw error
      })
  }

  pause(): void {
    if (!this.isPaused) this.setTime(this.currentTime)
    this.isPaused = true
    this.call(() => this.plugin.pause({ id: this.id }))
  }

  /** What the player does at its own boundaries (native-audio.types.ts). */
  setSchedule(schedule: NativeSchedule | null): void {
    this.call(() => this.plugin.setSchedule({ id: this.id, schedule }))
  }

  /** The sleep timer, kept by the player itself (the page may sleep first); null cancels. */
  setSleep(seconds: number | null): void {
    this.call(() => this.plugin.setSleep({ id: this.id, seconds }))
  }

  /**
   * The player's state now, with the stretches it played since the last
   * one: what a page waking up takes up (adopt()) before it acts. Reports
   * sent before it, still on their way, are dropped from now on.
   */
  async snapshot(): Promise<NativeAudioSnapshot | null> {
    await this.ready
    try {
      const snapshot = await this.plugin.snapshot({ id: this.id })
      this.seenSeq = Math.max(this.seenSeq, snapshot.seq)
      return snapshot
    } catch {
      return null
    }
  }

  /**
   * A snapshot taken up: its state, then what changed as events (a segment
   * moved on, a pause or the end reached while the page slept).
   */
  adopt(snapshot: NativeAudioSnapshot): void {
    const wasPaused = this.isPaused
    const moved = snapshot.segment !== this.segment
    this.apply(snapshot)
    this.takeUrl(snapshot.url)
    if (moved) this.dispatchEvent(new Event("segment"))
    this.dispatchEvent(new Event("timeupdate"))
    if (wasPaused !== snapshot.paused) {
      this.dispatchEvent(new Event(snapshot.paused ? "pause" : "play"))
      // «play» alone leaves the page waiting for data: the player reports
      // «playing» only when its status changes, and its queued one is stale.
      if (!snapshot.paused && snapshot.readyState >= 4)
        this.dispatchEvent(new Event("playing"))
    }
    // Ended while asleep: its "ended" may never have reached the page.
    const atEnd =
      snapshot.duration > 0 && snapshot.time >= snapshot.duration - 0.25
    if (snapshot.paused && atEnd && !wasPaused)
      this.dispatchEvent(new Event("ended"))
  }

  /** The player's report: its state, then the event, as the element's. */
  private report(event: NativeAudioEvent): void {
    // Older than a snapshot taken since: what it says is already known.
    if (event.seq <= this.seenSeq) return
    this.seenSeq = event.seq
    // The stream left by a src= since, still reporting: its time isn't this one's.
    if (
      event.type !== "segment" &&
      event.url &&
      event.url !== parseSource(this.source).url
    )
      return
    // Reports sent before a seek lands still carry the old time: read-along
    // would scroll back to the verse left, then forward again (a jolt).
    const landed = ["seeked", "loadedmetadata", "ended", "error"].includes(
      event.type,
    )
    if (landed) this.seekingTo = undefined
    this.apply(event)
    // Only a move of its own: a stale report after src= would flip it back.
    if (event.type === "segment") this.takeUrl(event.url)
    this.dispatchEvent(new Event(event.type))
  }

  private apply(event: NativeAudioEvent): void {
    this.setTime(this.seekingTo ?? event.time)
    this.length = event.duration
    this.state = event.readyState
    this.isPaused = event.paused
    this.segment = event.segment
  }

  /** Moved on to another part's stream by the schedule: that's the source. */
  private takeUrl(url: string): void {
    if (url && parseSource(this.source).url !== url) this.source = url
  }

  private setTime(seconds: number): void {
    this.time = seconds
    this.timeAt = performance.now()
  }

  /**
   * In order, after create(). Only a stream that fails to load is an error
   * event (the service drops the day's place for one); a refused seek, speed
   * or schedule (a parse failure, a player already destroyed) is no reason.
   */
  private call(run: () => Promise<void>, fatal = false): void {
    this.ready = this.ready.then(run).catch((error: unknown) => {
      if (fatal) this.dispatchEvent(new Event("error"))
      else console.warn("NativeAudio call failed", error)
    })
  }
}
