import type { CoverArt } from "../utils/cover-art"

/**
 * The apps' own audio player (iOS: AVPlayer, Android: MediaPlayer), which
 * changes speed without the gap WebKit's media element leaves. The web app
 * keeps all its logic; NativeAudio (native-audio.ts) stands in for the
 * HTMLAudioElement it would otherwise create. Each element is a player of
 * its own, named by `id` (the playing one, and the standby loading the next
 * part of a chapter).
 *
 * Times are seconds into the stream. Every event carries the player's whole
 * state, which the web side caches: it reads currentTime, paused and
 * readyState synchronously.
 */
export interface NativeAudioPlugin {
  /** A new player, silent and empty. */
  create(options: { id: string }): Promise<void>
  /**
   * Its stream: loading starts at once, ready at `at` (the source's #t=).
   * Replaces any stream before, paused. An empty url empties it.
   */
  load(options: { id: string; url: string; at: number }): Promise<void>
  /** Resolves once playing (or rejects: no stream, a failed load). */
  play(options: { id: string }): Promise<void>
  pause(options: { id: string }): Promise<void>
  /** Exact, not to the nearest keyframe: chapters start mid-stream. */
  seek(options: { id: string; seconds: number }): Promise<void>
  /** Pitch kept, as podcast apps do; applied while playing, no gap. */
  setRate(options: { id: string; rate: number }): Promise<void>
  setMuted(options: { id: string; muted: boolean }): Promise<void>
  /** Stopped and released. */
  destroy(options: { id: string }): Promise<void>
  /**
   * What the player does at its boundaries by itself, the page awake or not
   * (Android stops running a hidden, silent page about a minute after Home):
   * it stops at the last segment's end, goes on from one segment to the
   * next, jumps a segment's skip, and retitles the system's media session
   * (lock screen, notification) as each segment begins. The web no longer
   * times these. Null clears it: the stream plays on to its own end.
   */
  setSchedule(options: {
    id: string
    schedule: NativeSchedule | null
  }): Promise<void>
  /**
   * The sleep timer (owner): paused `seconds` from now by the player itself,
   * the page asleep or not, as if the reader paused it (a "pause" event).
   * Null cancels it; a new one replaces the last.
   */
  setSleep(options: { id: string; seconds: number | null }): Promise<void>
  /**
   * Its state now and the stretches played since the last snapshot (then
   * forgotten): what a page waking up adopts before it acts. Events with a
   * `seq` up to the snapshot's are older than it and are dropped.
   */
  snapshot(options: { id: string }): Promise<NativeAudioSnapshot>
  /**
   * Stops and releases every player: a new page's first call, as players a
   * page before it left (its renderer gone) have no one left to answer to.
   */
  reset(): Promise<void>
  addListener(
    eventName: "audio",
    listener: (event: NativeAudioEvent) => void,
  ): Promise<{ remove: () => Promise<void> }>
}

/**
 * What to play, as a list of segments in order: a chapter, or its parts
 * over several days' episodes; or a day of the plan, its stages.
 */
export interface NativeSchedule {
  segments: NativeSegment[]
  /** The media session's length: all the segments as one, s. */
  length: number
}

export interface NativeSegment {
  url: string
  /** The artwork the media session shows while in it (cover-art/SPEC.md). */
  art?: CoverArt
  /** Where it begins in the stream, s. */
  start: number
  /**
   * Where it ends, s; none, the stream's own end. Past the last segment's
   * end the player pauses there (a "pause" event at `end`). Then the next:
   * the same url beginning within 0.5 s of this end plays on, only the
   * title changing; any other loads at its start and plays, best made
   * ready ahead so there is no gap.
   */
  end?: number
  /** Jumped over, to the millisecond: [from, to] in the stream. */
  skip?: [number, number]
  /** The media session's, while in it. */
  title: string
  artist: string
  /** Where it begins in the media session's length, s. */
  offset: number
  /**
   * Shown on its own (a +365 day's reading, reflection…): the lock screen
   * counts from its start over this many seconds, as the app's card does,
   * instead of over the schedule's whole length.
   */
  span?: number
  /** A +365 day's part: ⏮ ⏭ on the lock screen step through them. */
  tracks?: boolean
  /**
   * Seconds of silence before the segment starts, when the player goes on
   * to it by itself (continuous play's breath between chapters); paused
   * meanwhile but still playing to the page and the lock screen.
   */
  gap?: number
}

/** A stretch played continuously: no seek or jump inside it. */
export interface NativePlayed {
  url: string
  from: number
  to: number
}

export interface NativeAudioSnapshot extends NativeAudioEvent {
  played: NativePlayed[]
}

/** The media element's event names the web app listens for. */
export type NativeAudioEventType =
  | "loadstart"
  | "loadedmetadata"
  | "durationchange"
  | "play"
  | "playing"
  | "pause"
  | "waiting"
  | "seeking"
  | "seeked"
  | "timeupdate"
  | "ratechange"
  | "ended"
  | "error"
  /** A part's stream won't load (offline): kept, paused, loaded again by itself. */
  | "offline"
  /** The schedule moved on to another segment, by itself. */
  | "segment"

export interface NativeAudioEvent {
  id: string
  /** Rising with every event and snapshot of this player. */
  seq: number
  /** The stream it holds ("" none): the schedule may move it on. */
  url: string
  /** The schedule's segment it's in; -1 none, or no schedule. */
  segment: number
  type: NativeAudioEventType
  /** Where it is, at the moment of the event. */
  time: number
  /** 0 while unknown. */
  duration: number
  paused: boolean
  /**
   * As HTMLMediaElement's: 0 nothing yet, 1 its length and seeking known
   * (the item ready), 4 playing or able to.
   */
  readyState: 0 | 1 | 4
  rate: number
}
