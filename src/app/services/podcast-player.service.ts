import { HttpClient } from "@angular/common/http"
import {
  computed,
  DestroyRef,
  effect,
  Injectable,
  inject,
  signal,
  untracked,
} from "@angular/core"
import { takeUntilDestroyed } from "@angular/core/rxjs-interop"
import { catchError, map, type Observable, of, Subject } from "rxjs"
import { apiBaseUrl } from "../config"
import { NATIVE_AUDIO_PLUGIN } from "../tokens"
import type { CoverArt, Speaker } from "../utils/cover-art"
import { renderCoverArt } from "../utils/cover-art-canvas"
import { safeLocalStorage } from "../utils/web-storage"
import { AnalyticsService } from "./analytics.service"
import { KeepAwakeService } from "./keep-awake.service"
import { NativeAudio } from "./native-audio"
import type {
  NativePlayed,
  NativeSchedule,
  NativeSegment,
} from "./native-audio.types"
import { NativeChromeService } from "./native-chrome.service"
import type { NativeChromeAction } from "./native-chrome.types"
import { ToastService } from "./toast.service"

/** A +365 episode that reads a chapter, as bible-api's /audio lists it. */
export interface ChapterEpisode {
  day: number
  title: string
  url: string
  /** Seconds where the chapter's reading starts; null plays from the top. */
  start: number | null
  /** Seconds where it ends; null when unknown (the episode's end, then). */
  end: number | null
  /** [first, last] verse, when only part of the chapter is read that day. */
  range?: [number, number]
  /** Read in part: where its heading's chapter name ends ("Provérbios 3"). */
  titleEnd?: number
  /** And where it starts, which the part's own start may be well before. */
  titleStart?: number
  /**
   * A stretch not to be heard, jumped over: a chapter heard whole leaves out
   * its first part's "1 a 4" after the chapter's name.
   */
  skip?: [number, number]
  /** [verse, seconds] where each verse starts, for following the reading. */
  verses?: [number, number][]
  /** Who speaks, the reader first, then the day's priest and guests; absent when unknown. */
  speakers?: Speaker[]
  /** What the system's artwork shows while it plays (cover-art.ts). */
  art?: CoverArt
}

/** Where the app's tabs tell each other one of them started playing. */
export const TABS_CHANNEL = "bible-app-audio"

const STICKY_KEY = "audioSticky"
/** The reader's own last choice, card or mini player: the next opening's (owner). */
const COLLAPSED_KEY = "audioCollapsed"
/** The pages' player put away by its ✕: closed until the 🎧 opens it (owner). */
const CLOSED_KEY = "audioClosedInPages"
/** What the big player's skip buttons step by: "time" (15 s) or "verse". */
const SKIP_BY_KEY = "audioSkipBy"
/** The speed last used, kept for the next time. */
const RATE_KEY = "audioRate"
/** The chapter part heard last, and where: brought back paused on relaunch. */
const LAST_KEY = "audioLast"
/** Continuous play: a chapter heard to its end goes on to the next (owner). */
const CONTINUOUS_KEY = "audioContinuous"
/**
 * s the apps' own sleep timer lags the page's: this one fires first, finds the
 * sound playing and says so; a pause by the app's would look like the reader's.
 */
const NATIVE_SLEEP_LAG = 1

/** And the silence before it, s (owner: 1.5): the apps' player keeps it asleep. */
export const CHAPTER_GAP = 1.5

/** A chapter's part left playing or paused, by its stream and start. */
export interface LastHeard {
  url: string
  start: number | null
  at: number
}

function readLast(): LastHeard | null {
  try {
    const raw = JSON.parse(safeLocalStorage()?.getItem(LAST_KEY) ?? "null")
    return raw && typeof raw.url === "string" && typeof raw.at === "number"
      ? { url: raw.url, start: raw.start ?? null, at: raw.at }
      : null
  } catch {
    return null
  }
}
/** The speeds the slider offers: ½× to 2×, 0,05 at a time (owner). */
export const MIN_RATE = 0.5
export const MAX_RATE = 2
export const RATE_STEP = 0.05
/** The speeds offered a tap each, above the slider. */
export const SPEED_PRESETS = [0.8, 1, 1.2, 1.5, 2]

/** `rate` on the slider's steps, within its ends. */
export const snapRate = (rate: number): number => {
  const stepped = Math.round(rate / RATE_STEP) * RATE_STEP
  // A step isn't exact in floating point: 1.2000000000000002 → 1.2.
  return Number(Math.min(MAX_RATE, Math.max(MIN_RATE, stepped)).toFixed(2))
}

/**
 * "1×", "1,2×", "0,5×": with the decimal comma, as the slider's steps are
 * (fractions read for a few fixed speeds, not for every tenth).
 */
export const rateTitle = (rate: number): string =>
  `${String(Math.round(rate * 100) / 100).replace(".", ",")}×`

/** How long read-along leaves the text alone after the reader moves it. */
export const FOLLOW_PAUSE_MS = 6000
/** Keys that move the text: read-along leaves it alone after them. */
export const SCROLL_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  " ",
  "ArrowLeft",
  "ArrowRight",
])

/**
 * Where the <audio> loads an episode from. A media fragment makes the browser
 * start at the chapter once the stream loads. (public/app-worker.js keeps the
 * service worker out of the stream's requests.)
 */
const streamUrl = ({ url, start }: ChapterEpisode): string =>
  start ? `${url}#t=${start}` : url

/**
 * Gives an element that has played a new source, reset first: on iOS one
 * paused and handed another stream kept its old intent to play, starting the
 * new one by itself, or playing it without ever saying so.
 */
const reload = (audio: HTMLAudioElement, src: string): void => {
  audio.pause()
  audio.removeAttribute("src")
  audio.load()
  audio.src = src
}

/**
 * How long a part goes on past its end when another follows: its end is where
 * Whisper's next segment begins, which can fall within the last word (Pv 3:24's
 * «agradável»). Not much more: the end-of-reading jingle can follow at once
 * (heard at 0.5 s, its first 0.15 s at 0.3 s, a trace at 0.15 s).
 */
const PART_TAIL = 0.05

const samePart = (a: ChapterEpisode, b: ChapterEpisode): boolean =>
  a.url === b.url && a.start === b.start

/** The stream loaded in the player and its length, once known. */
export interface LoadedStream {
  url: string
  duration: number
}

/**
 * How long a part of a chain lasts. One with no end runs to where the next part
 * of its stream starts, or, the last, to the loaded stream's end (review: it
 * counted as 0 s, so ±15 s and the lock screen's seek jumped past it); 0 s
 * while that isn't known.
 */
/**
 * Where a part of a chain ends: its own end, or, with none, where the next part
 * of its stream starts (review: the web played on into that part and the apps'
 * lock screen counted it as 0 s); null where neither is known.
 */
export const partEnd = (
  parts: ChapterEpisode[],
  index: number,
): number | null => {
  const part = parts[index]
  const next = parts[index + 1]
  if (part.end != null) return part.end
  return next && next.url === part.url && (next.start ?? 0) > (part.start ?? 0)
    ? next.start
    : null
}

const spanIn = (
  parts: ChapterEpisode[],
  index: number,
  stream?: LoadedStream,
): number => {
  const part = parts[index]
  const next = parts[index + 1]
  const start = part.start ?? 0
  const end =
    part.end ??
    (next && next.url === part.url && (next.start ?? 0) > start
      ? next.start
      : null) ??
    (stream && stream.url === part.url && stream.duration > start
      ? stream.duration
      : null) ??
    start
  return Math.max(0, end - start)
}

/**
 * A chapter read in parts (Salmo 119 over three days), heard as one recording:
 * how long all of it lasts, and how far into it `seconds` of `part` are.
 */
export const partsTime = (
  parts: ChapterEpisode[],
  part: ChapterEpisode | null,
  seconds: number,
  stream?: LoadedStream,
): { elapsed: number; length: number } => {
  let length = 0
  let elapsed = 0
  for (const [index, each] of parts.entries()) {
    const span = spanIn(parts, index, stream)
    if (part && samePart(each, part)) {
      elapsed =
        length + Math.min(span, Math.max(0, seconds - (each.start ?? 0)))
    }
    length += span
  }
  return { elapsed, length }
}

/** The part a time into the whole chapter falls in, and that part's second. */
const partAt = (
  parts: ChapterEpisode[],
  seconds: number,
  stream?: LoadedStream,
): { index: number; at: number } | null => {
  let before = 0
  for (const [index, part] of parts.entries()) {
    const span = spanIn(parts, index, stream)
    if (seconds < before + span || index === parts.length - 1) {
      const into = Math.min(span, Math.max(0, seconds - before))
      // To the hundredth, as the API's times: Safari didn't start a stream at
      // "#t=811.5465695190429".
      return { index, at: Math.round(((part.start ?? 0) + into) * 100) / 100 }
    }
    before += span
  }
  return null
}

/** The speed last used, if it is within the slider's ends; else 1×. */
function readRate(): number {
  try {
    const rate = Number(safeLocalStorage()?.getItem(RATE_KEY))
    return rate >= MIN_RATE && rate <= MAX_RATE ? rate : 1
  } catch {
    return 1
  }
}

function readSticky(): boolean {
  return readFlag(STICKY_KEY)
}

function readFlag(key: string, on = "true"): boolean {
  try {
    return safeLocalStorage()?.getItem(key) === on
  } catch {
    return false
  }
}

/** How a day's episode is named to the system's player: "+365 · Dia 3". */
export const planArtist = (day: { day: number }): string =>
  Number.isInteger(day.day) ? `+365 · Dia ${day.day}` : "+365"

/**
 * Plays +365 podcast episodes (EJNS Portugal, a Bible-in-a-year reading),
 * streamed from the podcast's own host. One player for the whole app, so the
 * audio carries on while the reader turns chapters.
 */
@Injectable({ providedIn: "root" })
export class PodcastPlayerService {
  private http = inject(HttpClient)
  private readonly nativeChrome = inject(NativeChromeService)
  private readonly toast = inject(ToastService)
  /** The apps' player: their speed changes have none of WebKit's gap. */
  private readonly nativeAudio = inject(NATIVE_AUDIO_PLUGIN)
  /** preload() can ready another episode while one is held (a second player). */
  readonly readiesAhead = !!this.nativeAudio
  private audio?: HTMLAudioElement
  /**
   * A chapter read in parts, over several days' episodes (Salmo 119,
   * Provérbios 1–6), heard as one: all its parts, and a second element with
   * the next one loaded at its start, so it goes on without a gap.
   */
  private chain: ChapterEpisode[] = []
  private standby?: HTMLAudioElement
  /** Elements played within a tap: Safari lets them play later, from a timer. */
  private readonly unlocked = new WeakSet<HTMLAudioElement>()
  /** The part loaded on the standby element; none once it's emptied or swapped. */
  private standbyHolds?: ChapterEpisode
  /** The stream preload() made ready, before any ▶: its src. */
  private preloaded?: string
  /**
   * The apps: another episode's chapter made ready on a player of its own,
   * the one held (paused, or playing on) left as it is. ▶ swaps it in.
   */
  private ahead?: HTMLAudioElement

  /** The part after the one playing, in a chapter read in parts. */
  private nextPart(): ChapterEpisode | undefined {
    const index = this.chain.findIndex((part) => this.isCurrent(part))
    return index < 0 ? undefined : this.chain[index + 1]
  }

  /** In a chapter read in parts, where the player is in all of it. */
  private chainTime(
    seconds: number,
  ): { elapsed: number; length: number } | null {
    const current = this.current()
    // Not in a +365 day, which plays its episode through: a chapter's parts
    // left from before would send ±15 s or the lock screen to another day.
    if (
      this.throughEpisode() ||
      !current ||
      !this.chain.some((part) => samePart(part, current))
    ) {
      return null
    }
    return partsTime(this.chain, current, seconds, this.loadedStream())
  }

  /** The stream playing and its length, for a last part with no end. */
  loadedStream(): LoadedStream | undefined {
    const current = this.current()
    const duration = this.duration()
    return current && duration > 0 ? { url: current.url, duration } : undefined
  }

  /** The episode loaded in the player, playing or paused. */
  readonly current = signal<ChapterEpisode | null>(null)
  readonly playing = signal(false)
  /** Asked to play and not sounding yet (loading, or a stall). */
  private readonly waiting = signal(false)
  /** Playing, but waiting for the stream: the ▶ shows it's loading. */
  readonly buffering = computed(() => this.playing() && this.waiting())
  readonly rate = signal(readRate())
  /** Where the stream is, and how long it lasts, in seconds; 0 until known. */
  readonly position = signal(0)
  readonly duration = signal(0)
  /** What the floating control does: scroll the text, or play +365. */
  readonly mode = signal<"scroll" | "audio">("scroll")
  /** Sticky: scrolling the text itself moves the audio to the verse reached. */
  readonly sticky = signal(readSticky())
  /** «Ouvir este capítulo» asked: its card plays as it opens, not paused at 0:00 (blind tests). */
  readonly playOnOpen = signal(false)
  /** «Ouvir» tucked into a small pill, the card out of the text's way. */
  readonly collapsed = signal(false)

  /** The skip buttons' step (owner's «Saltar»): kept, the same on every chapter. */
  readonly skipBy = signal<"time" | "verse">(
    readFlag(SKIP_BY_KEY, "verse") ? "verse" : "time",
  )

  chooseSkipBy(by: "time" | "verse"): void {
    this.skipBy.set(by)
    try {
      safeLocalStorage()?.setItem(SKIP_BY_KEY, by)
    } catch {
      // Not kept: the next opening skips by time.
    }
  }

  /** Tucked or not by the reader's own hand: kept for the next opening. */
  chooseCollapsed(collapsed: boolean): void {
    this.collapsed.set(collapsed)
    try {
      safeLocalStorage()?.setItem(COLLAPSED_KEY, String(collapsed))
    } catch {
      // Not kept: the next opening is the card.
    }
  }

  /** How the player opens (owner): the card the first time, then as last left. */
  openCollapsed(): void {
    this.collapsed.set(readFlag(COLLAPSED_KEY))
  }
  /**
   * The pages' player put away by its ✕: not offered again on the next
   * chapter, nor after a relaunch, until the 🎧 opens it (owner: it kept
   * reopening). Kept here, not in the reader, so search and back keep it.
   */
  readonly closedInPages = signal(readFlag(CLOSED_KEY))

  setClosedInPages(closed: boolean): void {
    this.closedInPages.set(closed)
    try {
      safeLocalStorage()?.setItem(CLOSED_KEY, String(closed))
    } catch {
      // Storage full or blocked: it stays closed until the app closes.
    }
  }
  /**
   * A +365 day plays straight through (Mais365Service): its readings one
   * after another, then the reflection, without stopping at a chapter's end.
   */
  readonly throughEpisode = signal(false)

  /**
   * Into or out of a +365 day: a «Fim do capítulo» / «Fim do dia» timer for
   * the other kind would never fire (review), so it goes off.
   */
  playThrough(on: boolean): void {
    if (this.throughEpisode() === on) return
    this.throughEpisode.set(on)
    if (this.sleepAt() === (on ? "chapter" : "day")) this.setSleep(0)
  }
  /**
   * Where playing through may go back to: a day's reflection, which back
   * 10 s (the card's, the system player's) doesn't leave for its readings.
   */
  readonly throughFrom = signal(0)

  /**
   * A +365 day's stages as the apps' player retitles them by itself (the
   * page may sleep): set by Mais365Service while the day plays.
   */
  readonly planSchedule = signal<NativeSchedule | null>(null)

  /** The +365 page is open (it says so): no text to follow there, the screen may lock. */
  readonly onPlanPage = signal(false)
  /**
   * The apps' player woke the page up with what it played while it slept:
   * stretches of the streams, and where it is now. Mais365Service counts the
   * readings heard from them.
   */
  readonly woke = new Subject<{ played: NativePlayed[]; time: number }>()

  /**
   * Makes another chapter's entry of the same stream the one in the player,
   * without seeking: a +365 day moving on to its next reading.
   */
  adopt(episode: ChapterEpisode): void {
    if (this.current()?.url === episode.url) this.current.set(episode)
  }

  /** The episodes that read a chapter, earliest day first; [] when none. */
  episodesFor(bookId: string, chapter: number): Observable<ChapterEpisode[]> {
    return this.http
      .get<{ episodes: ChapterEpisode[] }>(
        `${apiBaseUrl}/audio/${bookId}/${chapter}`,
      )
      .pipe(
        map((response) => response.episodes),
        catchError(() => of([])),
      )
  }

  /** Whether a chapter's entry is the one in the player. */
  isCurrent(episode: ChapterEpisode): boolean {
    const current = this.current()
    return current?.url === episode.url && current.start === episode.start
  }

  /**
   * Pauses or resumes a chapter's entry already in the player; any other
   * plays from where its chapter starts. `parts` are all of a chapter read
   * over several days, `episode` among them, played on as one. Chapters read
   * in one episode share its stream, so moving between them seeks instead of
   * reloading.
   */
  toggle(episode: ChapterEpisode, parts: ChapterEpisode[] = []): void {
    this.audio ??= this.createAudio()
    this.watchCast(this.audio)
    let audio = this.audio
    if (this.isCurrent(episode)) {
      if (this.playing()) {
        audio.pause()
        return
      }
      // Left by a +365 day (which plays its reading alone): from here, the
      // chapter's parts go on, the next one made ready within this tap.
      const adopted = this.adoptParts(parts)
      // Stopped at the chapter's end, play reads it again from the top. Not
      // in a +365 day, paused between two readings: it goes on to the next.
      if (
        episode.end != null &&
        audio.currentTime >= episode.end &&
        !this.throughEpisode()
      ) {
        // A chapter in parts, over: from its first part's top.
        const first = this.chain[0]
        if (first && !this.nextPart() && !samePart(first, episode)) {
          this.jumpTo(first, first.start ?? 0, true)
          return
        }
        audio.currentTime = episode.start ?? 0
      }
      this.play(audio, episode)
      // Unlocked within this tap: newly taken up, or made ready by a scrub
      // (jumpTo), outside any tap, which Safari won't let play on its own.
      // Or holding some other part (emptied by a +365 day since, say).
      const next = this.nextPart()
      const ready =
        !!this.standby &&
        this.unlocked.has(this.standby) &&
        !!this.standbyHolds &&
        !!next &&
        samePart(this.standbyHolds, next)
      if (next && (adopted || !ready)) this.prepare(next, true)
      return
    }
    // Made ready on the second player (preload): it becomes the player.
    const ahead = this.ahead
    const swapped =
      !!ahead &&
      ahead.getAttribute("src") === streamUrl(episode) &&
      this.preloaded !== streamUrl(episode)
    if (swapped) {
      // The one held is let go: back on its chapter, the card loads it again.
      const held = audio
      held.pause()
      ;(held as unknown as NativeAudio).setSchedule(null)
      held.removeAttribute("src")
      this.audio = audio = ahead
      this.followCast(audio)
      this.ahead = held
      this.duration.set(Number.isFinite(audio.duration) ? audio.duration : 0)
      // The 🌙 timer goes with the sound (review): the apps keep one per
      // player, and the page's own may sleep with the screen locked.
      ;(held as unknown as NativeAudio).setSleep?.(null)
      this.nativeSleep(this.sleepMs())
    }
    const loaded =
      this.current()?.url === episode.url &&
      audio.readyState >= HTMLMediaElement.HAVE_METADATA
    // Made ready as the card showed: already loading at the chapter's start.
    const preloaded =
      !!this.preloaded &&
      this.preloaded === streamUrl(episode) &&
      audio.getAttribute("src") === this.preloaded
    this.preloaded = undefined
    this.current.set(episode)
    this.chain = parts
    // The apps' player told this chapter's schedule within the tap, before
    // the seek and ▶: from the effect, it came after them, and in a stream
    // shared with the chapter before (Lc 6 and 7) the old schedule's end,
    // this one's start, played the chapter before (owner).
    if (this.nativeAudio)
      this.sendSchedule(
        episode,
        this.throughEpisode(),
        this.planSchedule(),
        this.continuous() && this.sleepAt() !== "chapter" ? this.upNext() : [],
      )
    if (loaded) {
      audio.currentTime = episode.start ?? 0
      // The seek lands with a later timeupdate; till then the last chapter's
      // place would show, clamped into this one's span.
      this.position.set(episode.start ?? 0)
    } else if (preloaded || swapped) {
      this.loadingAt = undefined
      this.position.set(episode.start ?? 0)
    } else {
      // Reloading also replaces the fragment of a stream still loading, which
      // would otherwise win over a later chapter's start of zero.
      this.loadingAt = undefined
      audio.src = streamUrl(episode)
      // A new source resets the element's length and place without saying so:
      // the last episode's would otherwise stand until this one's load.
      this.duration.set(0)
      this.position.set(episode.start ?? 0)
      // Loading resets the apps' player, its 🌙 with it (review).
      this.nativeSleep(this.sleepMs())
    }
    this.play(audio, episode)
    // Within this tap: Safari lets an element play later only once it has.
    const next = this.nextPart()
    if (next) this.prepare(next, true)
    else this.emptyStandby()
  }

  /**
   * Loads a chapter's stream at its start before ▶, so it plays at once
   * when tapped. With another episode's chapter in the player (paused, or
   * playing on), the apps load it on a second player that ▶ swaps in: the
   * one held stays as it is till then.
   */
  preload(episode: ChapterEpisode): void {
    if (typeof window === "undefined") return
    const src = streamUrl(episode)
    const held = this.current()
    if (held) {
      // The apps: on a second player, another episode's (the same stream is
      // only sought). The browser's one element keeps what it holds.
      if (!this.nativeAudio || held.url === episode.url) return
      if (this.ahead?.getAttribute("src") === src) return
      this.ahead ??= this.createAudio()
      this.ahead.preload = "auto"
      this.ahead.src = src
      return
    }
    if (this.preloaded === src) return
    this.audio ??= this.createAudio()
    this.audio.preload = "auto"
    this.audio.src = src
    this.preloaded = src
  }

  /**
   * To a second of one of a chapter's parts (sticky: the verse the reader
   * scrolled to may be in another part than the one playing).
   */
  seekInPart(
    part: ChapterEpisode,
    at: number,
    parts: ChapterEpisode[],
    // Within ▶'s own tap, playing() hasn't caught up with play() yet.
    play = this.playing(),
  ): void {
    this.adoptParts(parts)
    if (this.isCurrent(part)) this.seek(at)
    else this.jumpTo(part, at, play)
  }

  /**
   * Moves to a time into the whole chapter, when it's read in parts: into
   * whichever part holds it. Otherwise a second of the episode, as seek().
   */
  seekChapter(seconds: number, parts: ChapterEpisode[] = []): void {
    this.adoptParts(parts)
    const place = partAt(this.chain, seconds, this.loadedStream())
    if (!place || !this.chainTime(0)) {
      this.seek(seconds)
      return
    }
    const part = this.chain[place.index]
    if (this.isCurrent(part)) this.seek(place.at)
    else this.jumpTo(part, place.at, this.playing())
  }

  /** Where a part loaded by jumpTo is to start, until its metadata comes. */
  private loadingAt?: number

  /**
   * Takes a chapter's parts as the ones in play when the part in the player
   * is among them and they aren't already; whether it did.
   */
  private adoptParts(parts: ChapterEpisode[]): boolean {
    const current = this.current()
    if (
      !current ||
      parts === this.chain ||
      !parts.some((part) => samePart(part, current)) ||
      (this.chain.length === parts.length &&
        this.chain.every((part, i) => samePart(part, parts[i])))
    ) {
      return false
    }
    this.chain = parts
    // The apps' player keeps to the parts itself: told of them, or it
    // stops at this part's end (current, which the schedule follows, stays).
    if (this.nativeAudio)
      this.sendSchedule(current, this.throughEpisode(), this.planSchedule())
    return true
  }

  /** Another part of the chapter, loaded at a second of it. */
  private jumpTo(part: ChapterEpisode, at: number, play: boolean): void {
    const audio = this.audio
    if (!audio) return
    this.clearEndTimer()
    this.current.set(part)
    // Only the fragment: a currentTime written while the new source loads is
    // what the guard would pull back.
    this.loadingAt = at
    reload(audio, `${part.url}#t=${at}`)
    // Loading resets the apps' player, its 🌙 with it (review).
    this.nativeSleep(this.sleepMs())
    this.duration.set(0)
    this.position.set(at)
    if (play) this.play(audio, part)
    const next = this.nextPart()
    if (next) this.prepare(next)
    else this.emptyStandby()
  }

  private readonly analytics = inject(AnalyticsService)

  /** Gone (an injector torn down): its streams' late events reach nothing. */
  private destroyed = false

  constructor() {
    if (this.nativeAudio) this.followNativePlayer(this.nativeAudio)
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true
      for (const url of this.drawnArt.values()) URL.revokeObjectURL(url)
      this.drawnArt.clear()
      // A stream still loading (preload) stops fetching.
      for (const audio of [this.audio, this.standby, this.ahead]) {
        audio?.pause()
        audio?.removeAttribute("src")
      }
    })
    // Another tab of the app starting to play pauses this one: two voices
    // at once otherwise. Paused, not stopped: it goes on from there.
    if (typeof BroadcastChannel !== "undefined") {
      const tabs = new BroadcastChannel(TABS_CHANNEL)
      tabs.onmessage = () => {
        // Nor does it resume once a footnote held over it closes.
        this.resumeAfterHolds = false
        this.pause()
        this.interrupted.next()
      }
      inject(DestroyRef).onDestroy(() => tabs.close())
      effect(() => {
        if (this.playing()) untracked(() => tabs.postMessage("playing"))
      })
    }
    // Where a chapter's audio is, every 5 s and at each pause, for a relaunch.
    // The bucket, not the position: a timeupdate is about 4 a second (review).
    const fiveSeconds = computed(() => Math.floor(this.position() / 5))
    effect(() => {
      this.playing()
      fiveSeconds()
      untracked(() => this.keepLast())
    })
    // Each start or resume of playback, with what plays.
    let wasPlaying = false
    effect(() => {
      const playing = this.playing()
      // A day let go while paused changes nothing else: "+365 · Dia N" goes.
      this.throughEpisode()
      untracked(() => {
        const current = this.current()
        // A day of the plan heard through is the podcast; a chapter's own
        // part of it is the chapter (owner: told apart in Umami).
        if (playing && !wasPlaying && current) {
          void this.analytics.track(
            this.throughEpisode() ? "podcast_play" : "chapter_play",
            { day: current.day, title: current.title, rate: this.rate() },
          )
        }
        wasPlaying = playing
      })
    })
    // Read along, the phone mustn't lock while +365 plays. Not on the +365
    // page, which has no text to follow: it locks as usual (owner), but for
    // a day's introduction (owner, Dec 8: "do not let the app sleep while
    // podcast intro is playing").
    const keepAwake = inject(KeepAwakeService)
    effect(() => {
      const playing = this.playing() && (!this.onPlanPage() || this.inIntro())
      // A day let go while paused changes nothing else: "+365 · Dia N" goes.
      this.throughEpisode()
      untracked(() =>
        playing ? keepAwake.start("podcast") : keepAwake.stop("podcast"),
      )
    })
    // The system's player (lock screen, menu bar, headphones) shows the part
    // being heard, the chapter or the reflection, not the whole episode.
    // Playing too: a pause that moves nothing else (before the stream loads,
    // a stalled one) left it showing ⏸.
    this.nativeChrome.actions$
      .pipe(takeUntilDestroyed())
      .subscribe((action) => this.onNativeMedia(action))
    effect(() => {
      const current = this.current()
      const position = this.position()
      const rate = this.rate()
      const duration = this.duration()
      const playing = this.playing()
      // A day let go while paused changes nothing else: "+365 · Dia N" goes.
      this.throughEpisode()
      untracked(() =>
        this.syncMediaSession(current, position, rate, duration, playing),
      )
    })
  }

  /** Moves the playing episode back (negative) or forward, in seconds. */
  skip(seconds: number): void {
    const audio = this.audio
    const current = this.current()
    if (!audio || !current) return
    // Before the stream loads, currentTime reads 0, not the chapter's start
    // its fragment will seek to; what is written here then wins over that.
    // A skip already asked for still reads back from currentTime, so taps
    // add up: 56.5, 66.5, 76.5.
    // A part jumped to and still loading: from where it is to start.
    const from =
      audio.readyState >= HTMLMediaElement.HAVE_METADATA
        ? audio.currentTime
        : (this.loadingAt ?? Math.max(current.start ?? 0, audio.currentTime))
    // A chapter in parts: on into the next part, or back into the one before.
    const whole = this.chainTime(from)
    if (whole) {
      this.seekChapter(
        Math.min(whole.length, Math.max(0, whole.elapsed + seconds)),
      )
      return
    }
    // As seek(): a stream still loading (seekLoading, jumpTo) starts there too.
    this.seek(from + seconds)
  }

  /**
   * Keeps a time inside the chapter's reading: the episode is never heard
   * before its start nor past its end (the whole episode where unknown).
   */
  private withinChapter(seconds: number): number {
    if (this.throughEpisode()) return Math.max(this.throughFrom(), seconds)
    const current = this.current()
    const start = current?.start ?? 0
    const end = current?.end ?? Number.POSITIVE_INFINITY
    return Math.min(end, Math.max(start, seconds))
  }

  /**
   * timeupdate comes only every quarter second or so: too coarse for the
   * chapter's end, past which the next heading or the commentary begins. So
   * the last stretch is timed to the millisecond instead.
   */
  private endTimer?: ReturnType<typeof setTimeout>

  /** Where the part in the player stops, or goes on to the next part. */
  private endOfPart(): number | null | undefined {
    const current = this.current()
    const index = current
      ? this.chain.findIndex((part) => samePart(part, current))
      : -1
    const end = index >= 0 ? partEnd(this.chain, index) : current?.end
    return end != null && this.nextPart() ? end + PART_TAIL : end
  }

  private guardChapter(audio: HTMLAudioElement): void {
    // The apps' player keeps to its schedule itself (sendSchedule), page
    // asleep or not: no timer here to race it.
    if (this.throughEpisode() || this.nativeAudio) return
    const end = this.endOfPart()
    // Not while a part loads at its #t=: it reads 0 till then.
    if (
      this.loadingAt === undefined &&
      audio.currentTime < (this.current()?.start ?? 0)
    ) {
      audio.currentTime = this.withinChapter(audio.currentTime)
    }
    this.guardSkip(audio)
    if (end == null || !this.playing() || this.endTimer) return
    const left = (end - audio.currentTime) / audio.playbackRate
    if (left <= 0) this.stopAtEnd(audio)
    else if (left < 1) {
      this.endTimer = setTimeout(() => this.stopAtEnd(audio), left * 1000)
    }
  }

  /** Over the part's skip, to the millisecond as its end: not a word of it. */
  private skipTimer?: ReturnType<typeof setTimeout>

  private guardSkip(audio: HTMLAudioElement): void {
    const skip = this.current()?.skip
    if (!skip || !this.playing() || this.skipTimer) return
    const jump = () => {
      this.skipTimer = undefined
      const at = audio.currentTime
      if (at >= skip[0] - 0.05 && at < skip[1]) audio.currentTime = skip[1]
    }
    const left = (skip[0] - audio.currentTime) / audio.playbackRate
    if (left <= 0) jump()
    else if (left < 1) this.skipTimer = setTimeout(jump, left * 1000)
  }

  private stopAtEnd(audio: HTMLAudioElement): void {
    this.clearEndTimer()
    const end = this.endOfPart()
    if (end == null) return
    // Short of the end (the stream stalled, or the timer ran early): time the
    // rest again rather than cut it off.
    if (audio.currentTime < end - 0.02) {
      this.guardChapter(audio)
      return
    }
    const next = this.nextPart()
    if (next) {
      this.playPart(next)
      return
    }
    // Told to the pause handler: only this pause is the chapter's end.
    this.stoppedAtEnd = true
    audio.pause()
    audio.currentTime = end
    this.position.set(end)
  }

  /** On into the part after the one that ended: the standby's, or loaded here. */
  private playPart(next: ChapterEpisode): void {
    if (
      this.standby &&
      this.standbyHolds &&
      samePart(this.standbyHolds, next)
    ) {
      this.continueWith(next)
      return
    }
    // Not the next part on the standby (emptied since): loaded here, not
    // whatever it holds played on.
    this.jumpTo(next, next.start ?? 0, true)
  }

  /** The player stopped the part at its end itself (web), not the reader. */
  private stoppedAtEnd = false
  /** The pause at the end already told the chapter was done: `ended` needn't. */
  private endHandledByPause = false

  /**
   * Loads a part on the standby element, at its start. `unlock` plays it
   * muted for a moment, within the user's tap, so it may play later.
   */
  private prepare(part: ChapterEpisode, unlock = false): void {
    // The apps' player makes the next part ready itself (its schedule).
    if (this.nativeAudio) return
    this.standby ??= this.createAudio()
    const standby = this.standby
    standby.preload = "auto"
    standby.defaultPlaybackRate = this.rate()
    reload(standby, streamUrl(part))
    this.standbyHolds = part
    if (!unlock) return
    this.unlocked.add(standby)
    // Unlocking is Safari's rule: the apps' players play when told.
    standby.muted = true
    const unmute = () => {
      standby.muted = false
    }
    standby.play().then(() => {
      if (standby !== this.audio) {
        standby.pause()
        standby.currentTime = part.start ?? 0
      }
      unmute()
    }, unmute)
  }

  private emptyStandby(): void {
    this.standby?.removeAttribute("src")
    this.standbyHolds = undefined
  }

  /** The next part, already loaded: the elements swap, with no pause between. */
  private continueWith(next: ChapterEpisode): void {
    const ending = this.audio
    const standby = this.standby
    if (!ending || !standby) return
    this.audio = standby
    this.followCast(standby)
    this.standby = ending
    this.standbyHolds = undefined
    this.loadingAt = undefined
    this.current.set(next)
    this.duration.set(Number.isFinite(standby.duration) ? standby.duration : 0)
    this.position.set(next.start ?? 0)
    standby.playbackRate = this.rate()
    // Stopped before the next starts: started first, iOS let the jingle
    // after the ending part through for a moment.
    ending.pause()
    this.play(standby, next)
    // The system's player follows the element that played last: told of the
    // part again on the new one, or the lock screen loses it till the next.
    this.retellSession = true
    const after = this.nextPart()
    if (after) this.prepare(after)
  }

  /** The system's player told afresh, after the parts' elements swap. */
  private retellSession = false

  private clearEndTimer(): void {
    clearTimeout(this.endTimer)
    this.endTimer = undefined
    clearTimeout(this.skipTimer)
    this.skipTimer = undefined
  }

  readonly canSlower = () => this.rate() > MIN_RATE
  readonly canFaster = () => this.rate() < MAX_RATE

  /**
   * Continuous play (owner): a chapter heard to its end goes on to the
   * next, to the book's end. Kept for the next time, as the speed is.
   */
  readonly continuous = signal(readFlag(CONTINUOUS_KEY))

  toggleContinuous(): void {
    this.continuous.update((on) => !on)
    try {
      safeLocalStorage()?.setItem(CONTINUOUS_KEY, String(this.continuous()))
    } catch {
      // Storage full or blocked: the switch still works until the app closes.
    }
  }

  /**
   * Continuous play: the parts of the chapters after this one, named as
   * each one's player names them. The apps' player plays on into them by
   * itself, the page asleep (its schedule).
   */
  readonly upNext = signal<ChapterEpisode[]>([])

  /** A chapter's part, queued in continuous play, that the apps' player went on to. */
  readonly movedOn = new Subject<ChapterEpisode>()

  /** A chapter heard to its end (its last part's): continuous play goes on from there. */
  readonly chapterDone = new Subject<ChapterEpisode>()

  /**
   * The 🌙 sleep timer (owner): when it pauses (ms since the epoch, while
   * the sound plays), or "chapter" / "day" at the end of the chapter / the
   * +365 day playing; null when none.
   */
  readonly sleepAt = signal<number | "chapter" | "day" | null>(null)
  /** ms left while the sound is paused: the timer counts only while it plays. */
  private readonly sleepRest = signal<number | null>(null)
  /** The sleep timer stopped the audio (playtest: it said nothing). */
  readonly slept = new Subject<void>()
  private readonly sleepNow = signal(Date.now())
  private sleepTimer?: ReturnType<typeof setTimeout>
  private sleepTick?: ReturnType<typeof setInterval>

  /**
   * The web's output pill (owner): where the browser can send the audio to
   * another device (Chrome's cast picker; not Safari's), and whether it is.
   */
  readonly castAvailable = signal(false)
  readonly casting = signal(false)
  private castWatched = new WeakSet<HTMLAudioElement>()

  /** The browser's own device picker. */
  cast(): void {
    this.audio?.remote?.prompt().catch(() => {})
  }

  /** Another element now speaks: watched, and the pill says where it is. */
  private followCast(audio: HTMLAudioElement): void {
    this.watchCast(audio)
    if (audio.remote) this.casting.set(audio.remote.state === "connected")
  }

  private watchCast(audio: HTMLAudioElement): void {
    const remote = audio.remote
    if (
      this.nativeAudio ||
      this.castWatched.has(audio) ||
      !remote?.watchAvailability
    )
      return
    this.castWatched.add(audio)
    remote
      .watchAvailability((available) => this.castAvailable.set(available))
      .catch(() => {})
    // Remote Playback is per element: only the one playing speaks for the pill.
    remote.addEventListener("connect", () => {
      if (audio === this.audio) this.casting.set(true)
    })
    remote.addEventListener("disconnect", () => {
      if (audio === this.audio) this.casting.set(false)
    })
  }

  /** What's left of it, «12 min», «Fim do capítulo» or «Fim do dia»; null when none. */
  readonly sleepLeft = computed(() => {
    const at = this.sleepAt()
    if (at === null) return null
    if (at === "chapter") return "Fim do capítulo"
    if (at === "day") return "Fim do dia"
    const ms = this.sleepRest() ?? at - this.sleepNow()
    return `${Math.max(1, Math.ceil(ms / 60_000))} min`
  })

  /** ms of a minutes timer left, playing or paused; null without one. */
  private sleepMs(): number | null {
    const at = this.sleepAt()
    if (typeof at !== "number") return null
    return this.sleepRest() ?? Math.max(0, at - Date.now())
  }

  /** The apps' player keeps it too, the page asleep: it counts while it plays. */
  private nativeSleep(ms: number | null): void {
    ;(this.audio as unknown as NativeAudio | undefined)?.setSleep?.(
      ms === null ? null : ms / 1000 + NATIVE_SLEEP_LAG,
    )
  }

  private clearSleepClock(): void {
    clearTimeout(this.sleepTimer)
    clearInterval(this.sleepTick)
  }

  /** The sound paused: the countdown waits with it. */
  private freezeSleep(): void {
    const ms = this.sleepMs()
    if (ms === null) return
    this.clearSleepClock()
    this.sleepRest.set(ms)
    this.nativeSleep(ms)
  }

  /** The sound plays: the countdown goes on from what was left. */
  private resumeSleep(): void {
    const ms = this.sleepRest()
    if (ms === null) return
    this.sleepRest.set(null)
    this.sleepAt.set(Date.now() + ms)
    this.sleepNow.set(Date.now())
    this.nativeSleep(ms)
    this.sleepTick = setInterval(() => this.sleepNow.set(Date.now()), 30_000)
    this.sleepTimer = setTimeout(() => {
      // Paused meanwhile and unseen: nothing to stop.
      const stopped = this.playing()
      this.setSleep(0)
      if (!stopped) return
      this.pause()
      this.slept.next()
    }, ms)
  }

  /**
   * `minutes` from now, counting while it plays; 0 turns it off; -1 at the
   * end of the chapter, -2 at the end of the +365 day.
   */
  setSleep(minutes: number): void {
    this.clearSleepClock()
    this.sleepRest.set(null)
    if (minutes <= 0) {
      this.nativeSleep(null)
      this.sleepAt.set(
        minutes === -1 ? "chapter" : minutes === -2 ? "day" : null,
      )
      return
    }
    const ms = minutes * 60_000
    this.sleepAt.set(Date.now() + ms)
    this.sleepNow.set(Date.now())
    this.sleepRest.set(ms)
    if (this.playing()) this.resumeSleep()
    else this.nativeSleep(ms)
  }

  toggleSticky(): void {
    this.sticky.update((on) => !on)
    try {
      safeLocalStorage()?.setItem(STICKY_KEY, String(this.sticky()))
    } catch {
      // Storage full or blocked: the switch still works until the app closes.
    }
  }

  /**
   * The speed chosen on the slider (owner: a tap that cycled the speeds,
   * past 2× back to ½×, was hard to land on), on its steps.
   */
  setRate(rate: number): void {
    const next = snapRate(rate)
    if (next !== this.rate()) {
      void this.analytics.track("podcast_speed", { rate: next })
    }
    this.rate.set(next)
    try {
      safeLocalStorage()?.setItem(RATE_KEY, String(next))
    } catch {
      // Storage full or blocked: the speed holds until the app closes.
    }
    for (const audio of [this.audio, this.standby, this.ahead]) {
      if (!audio) continue
      // The default survives a new src, which resets playbackRate to it.
      audio.defaultPlaybackRate = next
      audio.playbackRate = next
    }
  }

  /**
   * To a second of a stream toggle() has just started loading: WebKit
   * applies the source's #t= after a currentTime written now («Continuar em
   * 7:06» went on from the reading's start). Loaded again from that second,
   * as jumpTo does, playing on if it was (within the tap that asked for it).
   * A stream already loaded is simply sought.
   */
  seekLoading(seconds: number): void {
    const audio = this.audio
    const current = this.current()
    if (
      !audio ||
      !current ||
      audio.readyState >= HTMLMediaElement.HAVE_METADATA ||
      !audio.getAttribute("src")
    ) {
      this.seek(seconds)
      return
    }
    // Hundredths, as partAt(): Safari wouldn't start "#t=426.5378941".
    const within = Math.round(this.withinChapter(seconds) * 100) / 100
    const playing = !audio.paused
    this.loadingAt = within
    reload(audio, `${current.url}#t=${within}`)
    this.position.set(within)
    if (playing) this.play(audio, current)
  }

  /** Moves the episode in the player to a second of it. */
  seek(seconds: number): void {
    if (!this.audio || !this.current()) return
    const within = this.withinChapter(seconds)
    this.audio.currentTime = within
    this.position.set(within)
    // A part still loading where jumpTo sent it: here instead, once loaded.
    if (this.loadingAt !== undefined) this.loadingAt = within
  }

  /** Where the stream is right now, finer than position's timeupdates. */
  now(): number {
    return this.audio?.currentTime ?? this.position()
  }

  pause(): void {
    this.audio?.pause()
  }

  /**
   * Listening ended (✕, «Terminar», scrolling instead): not only paused, but
   * let go, so the system's player (lock screen, media keys, Android's
   * notification) has nothing left to resume with no player on screen.
   */
  stop(): void {
    this.audio?.pause()
    // Let go: with no stream left, the iOS app gives other apps the audio back.
    this.audio?.removeAttribute("src")
    // Nothing to swap in once listening ended: its stream stops loading.
    this.ahead?.removeAttribute("src")
    this.preloaded = undefined
    this.clearEndTimer()
    this.forget()
  }

  private readonly holds = signal(0)
  /** Something is read over the text: nothing new starts meanwhile. */
  readonly held = computed(() => this.holds() > 0)
  /** Another tab started playing: nothing waiting here to start may. */
  readonly interrupted = new Subject<void>()
  private resumeAfterHolds = false
  /** A footnote is held over what played: paused, but still the card's own. */
  readonly holdingPlayback = signal(false)

  /**
   * Pauses while something is read over the text (a footnote), and returns
   * what resumes it: once the last hold is let go, if it was playing. Let go
   * with `resume` false (the reader went elsewhere), it stays paused.
   */
  hold(): (resume?: boolean) => void {
    const first = untracked(this.holds) === 0
    this.holds.update((n) => n + 1)
    if (first) {
      this.resumeAfterHolds = this.playing()
      if (this.resumeAfterHolds) this.pause()
      this.holdingPlayback.set(this.resumeAfterHolds)
    }
    let released = false
    return (resume = true) => {
      if (released) return
      released = true
      if (!resume) this.resumeAfterHolds = false
      this.holds.update((n) => n - 1)
      if (untracked(this.holds) > 0) return
      this.holdingPlayback.set(false)
      if (!this.resumeAfterHolds) return
      this.resumeAfterHolds = false
      const current = this.current()
      if (current && !this.playing()) this.toggle(current)
    }
  }

  private play(audio: HTMLAudioElement, episode: ChapterEpisode): void {
    audio.play().catch((error: unknown) => {
      // A pause, or a new stream, aborts a play() still loading: that is no
      // failure (a broken load fires "error"). Nor is another entry's.
      const aborted =
        error instanceof DOMException && error.name === "AbortError"
      if (aborted || !this.isCurrent(episode)) return
      this.forget()
      // Refused for want of a tap (Safari) says nothing; a stream that
      // can't load (offline) says so, not a ▶ that does nothing.
      if (!(error instanceof DOMException && error.name === "NotAllowedError"))
        this.unavailable()
    })
  }

  private unavailable(): void {
    // Named as what was asked for: a chapter's ▶ blamed «o +365» (playtest).
    const what = this.throughEpisode() ? "o +365" : "este capítulo"
    this.toast.show(
      `Não foi possível ouvir ${what}. Verifique a ligação à internet.`,
    )
  }

  /** Lets the next touch load the chapter afresh, from its start. */
  private forget(): void {
    // A seek still loading belongs to what's gone: not the next stream's (review).
    this.loadingAt = undefined
    this.playing.set(false)
    this.freezeSleep()
    this.current.set(null)
    // Ended, closed or failed: nothing to bring back on relaunch.
    this.forgetLast()
  }

  /** Nothing to bring back on relaunch: offered once, in the chapter opened. */
  forgetLast(): void {
    this.lastHeard = null
    try {
      safeLocalStorage()?.removeItem(LAST_KEY)
    } catch {
      // Not removed: offered once more at worst.
    }
  }

  /**
   * The chapter part heard when the app last closed (swiped away from
   * Recents), not ended nor closed: its reader brings the player back paused
   * there (owner). Taken once.
   */
  lastHeard: LastHeard | null = readLast()

  /** Where a chapter's audio is, kept as it plays: a +365 day keeps its own. */
  private keepLast(): void {
    const current = this.current()
    if (!current) return
    try {
      // A day of the plan keeps its own («Continuar em»): an older chapter's
      // place goes, not to come back over it.
      // Played to its end, nothing is left to come back to (review: a
      // relaunch's ▶ played a moment of it and stopped).
      const end = this.endOfPart()
      if (
        this.throughEpisode() ||
        (end != null && this.position() >= end - 0.5)
      ) {
        safeLocalStorage()?.removeItem(LAST_KEY)
        return
      }
      safeLocalStorage()?.setItem(
        LAST_KEY,
        JSON.stringify({
          url: current.url,
          start: current.start,
          at: Math.floor(this.position()),
        }),
      )
    } catch {
      // Not kept: nothing comes back on relaunch.
    }
  }

  /** The +365 day's stage at `position`: its schedule's segment. */
  private stageAt(position: number): NativeSegment | undefined {
    return [...(this.planSchedule()?.segments ?? [])]
      .reverse()
      .find((segment) => segment.start <= position + 0.25)
  }

  /** A +365 day's introduction is where it is: the screen stays on for it, the +365 page too (owner). */
  readonly inIntro = computed(() => {
    const art = this.stageArt()
    return art?.kind === "plan" && art.stage === "intro"
  })

  /** The art the system shows for the +365 day's stage now playing: the card's cover too. */
  readonly stageArt = computed(() =>
    this.throughEpisode() ? this.stageAt(this.position())?.art : undefined,
  )

  /** The browser's card for what plays (cover-art-canvas.ts): the art it's of, and its drawing once done. */
  private sessionArt: { key: string; url?: string } = { key: "" }

  /** The drawn card (a chapter's, a +365 stage's); while it draws, the app's logo (the apps draw their own). */
  private sessionArtwork(): MediaImage[] {
    return this.sessionArt.url
      ? [{ src: this.sessionArt.url, sizes: "512x512", type: "image/png" }]
      : [
          {
            src: "/icons/maskable_icon_x512.png",
            sizes: "512x512",
            type: "image/png",
          },
        ]
  }

  /** The last few cards drawn, by art key: back to a part (⏮) is no redraw. */
  private drawnArt = new Map<string, string>()

  /** Shows the card for `art`: from the cache, else drawn, then shown if it's still what plays. */
  private drawSessionArt(art: CoverArt | undefined, key: string): void {
    this.sessionArt = { key }
    // The apps draw the system's artwork themselves (NativeChrome.setMedia).
    // A chapter's cover too (owner, Dec 7: "no cover reported to system player"),
    // as the apps' lock screen and the card show it; the logo while it draws.
    if (!art || this.nativeAudio || typeof URL.createObjectURL !== "function")
      return
    const cached = this.drawnArt.get(key)
    if (cached) {
      this.drawnArt.delete(key)
      this.drawnArt.set(key, cached)
      this.sessionArt.url = cached
      return
    }
    void renderCoverArt(art)
      .then((blob) => {
        // Not drawable here (no 2D canvas, no blob): kept as tried, or every
        // position update drew it again (review).
        if (!blob || this.destroyed) return
        // Kept even if no longer what plays: the work is done.
        const url = URL.createObjectURL(blob)
        this.drawnArt.set(key, url)
        for (const [old, oldUrl] of this.drawnArt) {
          if (this.drawnArt.size <= 4) break
          URL.revokeObjectURL(oldUrl)
          this.drawnArt.delete(old)
        }
        const session = navigator.mediaSession
        if (this.sessionArt.key !== key) return
        // Cleared while drawing: shown from the cache next time, not skipped
        // as already shown (review).
        if (!session?.metadata) {
          this.sessionArt = { key: "" }
          return
        }
        this.sessionArt.url = url
        const { title, artist, album } = session.metadata
        session.metadata = new MediaMetadata({
          title,
          artist,
          album,
          artwork: this.sessionArtwork(),
        })
      })
      .catch(() => undefined)
  }

  /** The position the system's player was last told, and when. */
  private toldPosition?: { key: string; position: number; when: number }

  private syncMediaSession(
    current: ChapterEpisode | null,
    position: number,
    rate: number,
    duration: number,
    playing: boolean,
  ): void {
    // Android's WebView has none: its shell shows the session (setMedia).
    const session =
      typeof navigator === "undefined" ? undefined : navigator.mediaSession
    // Ended or failed: nothing to show playing.
    if (!current) {
      this.toldPosition = undefined
      this.nativeChrome.setMedia(null)
      if (session) {
        session.metadata = null
        session.playbackState = "none"
      }
      return
    }
    // A +365 day by its stage (planSchedule's spans, as the app's card and the
    // apps' player asleep show it: the reading, the reflection…): its artist
    // (an introduction is no «Dia») and card. A chapter is the Bible's, its
    // own card.
    const stage = this.throughEpisode() ? this.stageAt(position) : null
    this.showTrackButtons(session, this.throughEpisode())
    const artist =
      stage?.artist ??
      (this.throughEpisode() ? planArtist(current) : "Bíblia Sagrada")
    const art = this.throughEpisode() ? stage?.art : current.art
    // And its title: the card moved on to the Magnificat under «Reflexão: …»,
    // the page's entry for all of the day's end (owner).
    const title = stage?.title ?? current.title
    if (session) session.playbackState = playing ? "playing" : "paused"
    const artKey = art ? JSON.stringify(art) : ""
    if (
      session &&
      (this.retellSession ||
        session.metadata?.title !== title ||
        session.metadata?.artist !== artist ||
        this.sessionArt.key !== artKey)
    ) {
      this.retellSession = false
      if (this.sessionArt.key !== artKey) this.drawSessionArt(art, artKey)
      session.metadata = new MediaMetadata({
        title,
        artist,
        album: "Bíblia Sagrada",
        artwork: this.sessionArtwork(),
      })
    }
    const start = stage ? stage.start : (current.start ?? 0)
    // A chapter in parts, as one: all of it, not the part.
    const whole = this.chainTime(position)
    const span = whole
      ? whole.length
      : stage
        ? (stage.span ?? duration - stage.start)
        : (current.end ?? duration) - start
    const at = whole ? whole.elapsed : position - start
    // The system's player runs the position on by the rate itself: told again
    // only when something else changed or it drifted (battery: each update
    // was a bridge call and a position state, every second of listening).
    const shown = span > 0 ? Math.min(span, Math.max(0, at)) : 0
    const key = JSON.stringify([
      title,
      artist,
      art,
      !!stage,
      playing,
      span,
      rate,
    ])
    const now = performance.now()
    const told = this.toldPosition
    if (told?.key === key) {
      const expected =
        told.position + (playing ? ((now - told.when) / 1000) * rate : 0)
      if (Math.abs(expected - shown) < 1) return
    }
    this.toldPosition = { key, position: shown, when: now }
    this.nativeChrome.setMedia({
      title,
      artist,
      ...(art && { art }),
      ...(stage && { tracks: true }),
      playing,
      position: Math.round(shown),
      duration: span > 0 ? Math.round(span) : 0,
      rate,
    })
    if (!session || !(span > 0)) return
    try {
      session.setPositionState({
        duration: span,
        position: shown,
        playbackRate: rate,
      })
    } catch {
      // Not every browser takes a position state; its own then shows.
    }
  }

  /** The system player's seek and skip, in the part's own time (a chapter's, read in parts). */
  private handleMediaSession(): void {
    if (typeof navigator === "undefined" || !navigator.mediaSession) return
    const session = navigator.mediaSession
    for (const [action, handler] of this.mediaHandlers()) {
      // ⏮ ⏭ only in a +365 day (syncMediaSession): browsers show them in ±15 s's
      // place, dead for a plain chapter (review).
      if (action === "previoustrack" || action === "nexttrack") continue
      try {
        session.setActionHandler(action, handler)
      } catch {
        // An action this browser doesn't know.
      }
    }
  }

  private mediaHandlers(): [MediaSessionAction, MediaSessionActionHandler][] {
    return [
      [
        "seekto",
        ({ seekTime }) => {
          if (seekTime == null) return
          if (this.chainTime(0)) this.seekChapter(seekTime)
          // A +365 day shows its stage (syncMediaSession).
          else if (this.throughEpisode()) {
            this.seek((this.stageAt(this.position())?.start ?? 0) + seekTime)
          } else this.seek((this.current()?.start ?? 0) + seekTime)
        },
      ],
      // Play and pause on the part playing: left to the browser, they could
      // reach the other element, loading the next part (the lock screen did).
      // The reader's own play or pause, under a footnote (hold()), is
      // their last word: the note closing doesn't resume over it.
      [
        "play",
        () => {
          this.resumeAfterHolds = false
          const current = this.current()
          if (current && !this.playing()) this.toggle(current)
        },
      ],
      [
        "pause",
        () => {
          this.resumeAfterHolds = false
          this.pause()
        },
      ],
      // The app's own ±15 s where the system names no offset.
      ["seekbackward", ({ seekOffset }) => this.skip(-(seekOffset ?? 15))],
      ["seekforward", ({ seekOffset }) => this.skip(seekOffset ?? 15)],
      // A +365 day's parts (Mais365Service takes the steps), else the chapter
      // before or after: a car has no other buttons for it (owner).
      ["previoustrack", () => this.stepTrack(-1)],
      ["nexttrack", () => this.stepTrack(1)],
    ]
  }

  /** The system player's ⏮ ⏭: a +365 day's parts; a chapter shows ±15 s instead. */
  private showTrackButtons(
    session: MediaSession | undefined,
    on: boolean,
  ): void {
    if (!session || on === this.trackButtons) return
    this.trackButtons = on
    const handlers = new Map(this.mediaHandlers())
    for (const action of ["previoustrack", "nexttrack"] as const) {
      try {
        session.setActionHandler(
          action,
          on ? (handlers.get(action) ?? null) : null,
        )
      } catch {
        // An action this browser doesn't know.
      }
    }
  }

  private trackButtons: boolean | undefined

  /** ⏮ ⏭ from the system's player in a +365 day: to its previous or next part. */
  readonly stepped = new Subject<1 | -1>()

  /** ⏮ ⏭ from the system's player for a chapter's audio: the reader turns. */
  readonly chapterStepped = new Subject<1 | -1>()

  private stepTrack(step: 1 | -1): void {
    ;(this.throughEpisode() ? this.stepped : this.chapterStepped).next(step)
  }

  /** The Android system's session (MediaChrome), asking as navigator.mediaSession does. */
  private onNativeMedia(action: NativeChromeAction): void {
    // A button can wake the page before it's visible: where the apps' player
    // is first (a part it moved on to), or ±15 s seeks from the old one.
    if (this.nativeAudio && action.id.startsWith("media-"))
      void this.wake().then(() => this.runNativeMedia(action))
    else this.runNativeMedia(action)
  }

  private runNativeMedia(action: NativeChromeAction): void {
    const handlers = new Map(this.mediaHandlers())
    const run = (name: MediaSessionAction, details?: object) =>
      handlers.get(name)?.({ action: name, ...details })
    if (action.id === "media-play") run("play")
    else if (action.id === "media-pause") run("pause")
    else if (action.id === "media-seek") {
      run("seekto", { seekTime: action.seconds })
    } else if (action.id === "media-previous") run("previoustrack")
    else if (action.id === "media-next") run("nexttrack")
    else if (action.id === "media-skip") {
      run(action.seconds < 0 ? "seekbackward" : "seekforward", {
        seekOffset: Math.abs(action.seconds),
      })
    }
  }

  /** The parts the schedule last sent stands for, in its order. */
  private scheduled: ChapterEpisode[] = []

  /**
   * The apps' player: a page before this one leaves none playing, it's told
   * what to do at its boundaries (it keeps to them asleep), and a page
   * waking up takes up where it is before it acts.
   */
  private followNativePlayer(plugin: NonNullable<typeof this.nativeAudio>) {
    void plugin.reset().catch(() => {})
    effect(() => {
      const current = this.current()
      const through = this.throughEpisode()
      const plan = this.planSchedule()
      // Not past the chapter the sleep timer ends with.
      const next =
        this.continuous() && this.sleepAt() !== "chapter" ? this.upNext() : []
      untracked(() => this.sendSchedule(current, through, plan, next))
    })
    if (typeof document === "undefined") return
    const onVisible = () => {
      if (document.visibilityState === "visible") void this.wake()
    }
    document.addEventListener("visibilitychange", onVisible)
    inject(DestroyRef).onDestroy(() =>
      document.removeEventListener("visibilitychange", onVisible),
    )
  }

  private sendSchedule(
    current: ChapterEpisode | null,
    through: boolean,
    plan: NativeSchedule | null,
    next: ChapterEpisode[] = [],
  ): void {
    const audio = this.audio as unknown as NativeAudio | undefined
    if (!audio?.setSchedule) return
    if (!current) {
      this.scheduled = []
      audio.setSchedule(null)
      return
    }
    if (through) {
      this.scheduled = []
      audio.setSchedule(
        plan && plan.segments[0]?.url === current.url ? plan : null,
      )
      return
    }
    // A chapter, or all its parts: stopped at the last one's end.
    const parts = this.chain.some((part) => samePart(part, current))
      ? this.chain
      : [current]
    let offset = 0
    const segments = parts.map((part, index): NativeSegment => {
      const start = part.start ?? 0
      const last = index === parts.length - 1
      const known = partEnd(parts, index)
      const end = known == null ? undefined : last ? known : known + PART_TAIL
      const segment: NativeSegment = {
        url: part.url,
        start,
        end,
        title: current.title,
        artist: "Bíblia Sagrada",
        offset,
        ...(current.art && { art: current.art }),
        ...(part.skip && { skip: part.skip }),
      }
      offset += (known ?? start) - start
      return segment
    })
    // Continuous play: the next chapters, each on the lock screen on its own
    // (its span), the page asleep or not. A chapter's parts after this one's
    // (the page playing one of them) are already in `parts`.
    // Those before it were heard: queued again, two chapters played in turn
    // once nothing trimmed the list (/search).
    const reached = next.reduce(
      (last, part, i) => (parts.some((own) => samePart(own, part)) ? i : last),
      -1,
    )
    const queued = next.slice(reached + 1)
    const following = queued.map((part, i): NativeSegment => {
      const start = part.start ?? 0
      // As the current chain does: with no end of its own, where the next part of its stream
      // starts, so the lock screen counts it right and it doesn't play on into that part.
      const known = partEnd(queued, i)
      // A new chapter's first part: a breath before it (owner), its parts
      // after it played on as one.
      const before = i ? queued[i - 1].title : current.title
      return {
        url: part.url,
        start,
        end: known ?? undefined,
        title: part.title,
        artist: "Bíblia Sagrada",
        offset: 0,
        ...(part.title !== before && { gap: CHAPTER_GAP }),
        ...(known != null && { span: known - start }),
        ...(part.art && { art: part.art }),
        ...(part.skip && { skip: part.skip }),
      }
    })
    this.scheduled = [...parts, ...queued]
    audio.setSchedule({ segments: [...segments, ...following], length: offset })
  }

  /** The apps' player moved on to a segment of the schedule by itself. */
  private onSegment(audio: HTMLAudioElement): void {
    const at = audio.currentTime
    this.loadingAt = undefined
    if (this.throughEpisode()) {
      // What played asleep is taken up before the place moves on, or a
      // reading that ended there went uncounted (review).
      void this.wake().then(() => this.position.set(audio.currentTime))
      return
    }
    this.position.set(at)
    // By stream and place, not the player's index: that counts in the
    // schedule it held, maybe one re-sent since (owner: Is 5 shown, Is 3 heard).
    const url = audio.src.split("#")[0]
    const part = this.scheduled
      .filter((own) => own.url === url && (own.start ?? 0) <= at + 0.05)
      .reduce<ChapterEpisode | undefined>(
        (best, own) =>
          !best || (own.start ?? 0) > (best.start ?? 0) ? own : best,
        undefined,
      )
    if (part && !this.isCurrent(part)) {
      const queued = this.upNext().some((next) => samePart(next, part))
      // A queued chapter read in parts: all of them are its chain now, or the
      // next schedule (upNext rebuilt past it) kept only this one (review).
      if (queued && !this.chain.some((own) => samePart(own, part))) {
        let from = this.scheduled.indexOf(part)
        let to = from
        const same = (i: number) => this.scheduled[i]?.title === part.title
        while (same(from - 1)) from--
        while (same(to + 1)) to++
        this.chain = this.scheduled.slice(from, to + 1)
      }
      this.current.set(part)
      if (queued) this.movedOn.next(part)
      this.duration.set(Number.isFinite(audio.duration) ? audio.duration : 0)
      // The system's player follows: the part's span and place.
      this.retellSession = true
    }
  }

  /**
   * The page back from sleep: the apps' player's state and what it played
   * meanwhile, taken up before anything here acts on its old idea of it.
   */
  async wake(): Promise<void> {
    const audio = this.audio as unknown as NativeAudio | undefined
    if (!audio?.snapshot || !this.current()) return
    const snapshot = await audio.snapshot()
    if (!snapshot) return
    this.woke.next({ played: snapshot.played, time: snapshot.time })
    audio.adopt(snapshot)
  }

  private createAudio(): HTMLAudioElement {
    this.handleMediaSession()
    // shortcut: NativeAudio covers only the element's members used here;
    // anything new this service reads of one must be added there too.
    const audio = this.nativeAudio
      ? (new NativeAudio(this.nativeAudio) as unknown as HTMLAudioElement)
      : new Audio()
    // The standby element never sounds: iOS once resumed it on its own, with
    // the part after next, over the one playing. Muted, it is being unlocked.
    audio.addEventListener("playing", () => {
      if (audio !== this.audio && !audio.muted) audio.pause()
    })
    // A failed preload lets go of its stream, so it is loaded again.
    audio.addEventListener("error", () => {
      if (audio === this.ahead) audio.removeAttribute("src")
      if (audio === this.standby) this.emptyStandby()
    })
    // Only the element playing speaks for the player: not the standby one,
    // loading the next part (or unlocked, muted, for it).
    const on = (type: string, listener: () => void) =>
      audio.addEventListener(type, () => {
        if (audio === this.audio && !this.destroyed) listener()
      })
    audio.preload = "none"
    audio.defaultPlaybackRate = this.rate()
    on("play", () => {
      this.stoppedAtEnd = false
      this.endHandledByPause = false
      this.playing.set(true)
      this.waiting.set(true)
      this.resumeSleep()
    })
    on("waiting", () => this.waiting.set(true))
    on("playing", () => this.waiting.set(false))
    on("pause", () => {
      this.clearEndTimer()
      // The timer came due while the page slept: its player stopped the
      // sound, and the page learns it now (playtest: it said nothing).
      const at = this.sleepAt()
      if (
        typeof at === "number" &&
        this.sleepRest() === null &&
        Date.now() >= at - 500
      ) {
        this.setSleep(0)
        this.slept.next()
      }
      this.playing.set(false)
      this.freezeSleep()
      // Paused by its end, not by the reader: continuous play goes on. The
      // apps' player stops itself on its schedule, unseen here: by the time.
      const end = this.endOfPart()
      const current = this.current()
      const atEnd =
        this.stoppedAtEnd ||
        (!!this.nativeAudio && end != null && audio.currentTime >= end - 0.3)
      this.stoppedAtEnd = false
      if (
        current &&
        end != null &&
        !this.nextPart() &&
        !this.throughEpisode() &&
        atEnd
      ) {
        this.endHandledByPause = true
        // The sleep timer set for the chapter's end: it ends here, not on.
        if (this.sleepAt() === "chapter") {
          this.setSleep(0)
          this.slept.next()
        } else this.chapterDone.next(current)
      }
    })
    // A move or a new speed changes when the end comes: time it afresh.
    on("seeking", () => this.clearEndTimer())
    on("ratechange", () => {
      this.clearEndTimer()
      // A new speed brings the end sooner or later: time it at once, as the
      // next timeupdate may only come after it.
      this.guardChapter(audio)
    })
    on("timeupdate", () => {
      // A new source's load reports 0:00 before its #t= start applies: not a
      // place to follow (the reader would turn to the day's first reading).
      const loading = audio.readyState < HTMLMediaElement.HAVE_METADATA
      if (!loading || audio.currentTime >= (this.current()?.start ?? 0)) {
        this.position.set(audio.currentTime)
      }
      this.guardChapter(audio)
    })
    // A part jumped to: there, should the browser have ignored its #t=.
    on("loadedmetadata", () => {
      const at = this.loadingAt
      this.loadingAt = undefined
      if (at !== undefined && Math.abs(audio.currentTime - at) > 0.5) {
        audio.currentTime = at
      }
    })
    // A live or unknown length reads Infinity or NaN: no position to pick.
    on("durationchange", () =>
      this.duration.set(Number.isFinite(audio.duration) ? audio.duration : 0),
    )
    // A stream that ended or failed is not resumed: play() would restart an
    // ended one at 0:00 and keep failing on a broken load.
    // Moved on by its schedule (the apps' player): a chapter's next part.
    on("segment", () => this.onSegment(audio))
    // The apps' player, ended while the page slept: its queued "ended" can
    // come before the page asks what was played, and forgetting the stream
    // then ended a +365 day with its readings not yet counted. Asked first.
    on("ended", () => {
      // A part with no end of its own (read to its stream's end) is over
      // there, no timer to move on: the chapter's next part plays now, or
      // the chapter stopped dead after its first file.
      const following = this.nativeAudio ? undefined : this.nextPart()
      if (following && !this.throughEpisode()) {
        this.playPart(following)
        return
      }
      // A part read to its stream's end (no end of its own) is heard too.
      const current = this.current()
      const done = () => {
        if (!current) return
        if (this.endHandledByPause) {
          this.endHandledByPause = false
          return
        }
        if (this.throughEpisode()) {
          // The day's episode is over: the timer set for it ends here.
          if (this.sleepAt() === "day") {
            this.setSleep(0)
            this.slept.next()
          }
          return
        }
        if (this.sleepAt() === "chapter") {
          this.setSleep(0)
          this.slept.next()
        } else this.chapterDone.next(current)
      }
      if (this.nativeAudio)
        void this.wake().then(() => {
          this.forget()
          done()
        })
      else {
        this.forget()
        done()
      }
    })
    // The apps' player kept the part, paused, to load it again when the
    // network is back: still current (▶ resumes it), only said.
    on("offline", () => this.unavailable())
    on("error", () => {
      // Only made ready (preload): nothing played, nothing to say; ▶ loads it again.
      if (!this.current()) {
        this.preloaded = undefined
        return
      }
      this.forget()
      this.unavailable()
    })
    return audio
  }
}
