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
  addListener(
    eventName: "audio",
    listener: (event: NativeAudioEvent) => void,
  ): Promise<{ remove: () => Promise<void> }>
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

export interface NativeAudioEvent {
  id: string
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
