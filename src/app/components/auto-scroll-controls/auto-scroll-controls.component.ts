import { LiveAnnouncer } from "@angular/cdk/a11y"
import { CommonModule } from "@angular/common"
import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  effect,
  HostListener,
  Injector,
  inject,
  input,
  linkedSignal,
  NgZone,
  OnDestroy,
  OnInit,
  output,
  signal,
  untracked,
} from "@angular/core"
import { rxResource, takeUntilDestroyed } from "@angular/core/rxjs-interop"
import { MatButtonModule } from "@angular/material/button"
import { MatChipsModule } from "@angular/material/chips"
import { MatIconModule } from "@angular/material/icon"
import { MatMenuModule } from "@angular/material/menu"
import { MatSliderModule } from "@angular/material/slider"
import { Router } from "@angular/router"
import { Capacitor } from "@capacitor/core"
import { forkJoin } from "rxjs"
import { AnalyticsService } from "../../services/analytics.service"
import { AutoScrollService } from "../../services/auto-scroll.service"
import { BookService } from "../../services/book.service"
import {
  Mais365Service,
  type PlanDay,
  readingLabel,
} from "../../services/mais365.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import type {
  NativeChromeAction,
  PodcastChrome,
} from "../../services/native-chrome.types"
import {
  CHAPTER_GAP,
  type ChapterEpisode,
  FOLLOW_PAUSE_MS,
  PodcastPlayerService,
  partsTime,
  rateTitle,
  SCROLL_KEYS,
} from "../../services/podcast-player.service"
import { PreferencesService } from "../../services/preferences.service"
import { CHAPTER_STEP, ToastService } from "../../services/toast.service"
import { STICKY_AUDIO_SHOWN } from "../../tokens"
import { type CoverArt, chapterArt, speakingNow } from "../../utils/cover-art"
import { renderCoverArt } from "../../utils/cover-art-canvas"
import { focusIfLost } from "../../utils/focus"
import { passageLabel } from "../../utils/passage-label"
import { sidePlan, sideWidth, textBox, textMargins } from "./side-layout"

/**
 * How close to the slowest or fastest speed counts as there. The service
 * keeps four decimals, so the slowest, 1/6, is stored as 0.1667: a little
 * above it, which left − enabled there. The nearest steps are 0.03 apart.
 */
const SPEED_LIMIT_TOLERANCE = 0.001

/**
 * A part heard straight on starts this long before its first verse, whose
 * time is about 0.1 s before the voice: a seek keeps the first word whole
 * (Pv 3:25's «Não»), and at 0.8 s ten parts or more let in the announcement.
 */
const PART_LEAD = 0.6
/** How much sooner than the API's titleEnd the chapter's name is cut. */
const TITLE_CUT = 0.15
/**
 * Read-along keeps the verse being read inside the middle READING_AREA of
 * the screen (what isn't under the card); once it isn't, the text eases up,
 * closing this share of the distance per second, until the verse's top
 * touches the area's upper edge.
 */
const READING_AREA = 0.75
/**
 * How the text eases up: slowly. It gathers speed gently (GLIDE_ACCEL
 * px/s²), never passes GLIDE_MAX_SPEED px/s, and slows as it nears the
 * edge (its speed the distance left over GLIDE_SECONDS, down to
 * GLIDE_MIN_SPEED): a short, gentle landing.
 */
/** Sticky: the rest after the last scroll, and how long a swipe's momentum may run on. */
const STICKY_REST_MS = 500
const STICKY_MOMENTUM_MS = 1500
const GLIDE_SECONDS = 1
const GLIDE_MAX_SPEED = 45
const GLIDE_ACCEL = 45
/** The slowest it goes on the way in, so the last pixels don't creep. */
const GLIDE_MIN_SPEED = 8
/** How long the text rests after landing before another ease may start. */
const GLIDE_REST_MS = 3000
/**
 * While the text rests, how often the glide looks again: every frame woke
 * the phone 60 to 120 times a second for the whole chapter (owner: battery).
 */
const GLIDE_IDLE_MS = 250
/** How long ⏮ ⏭'s chapter has to arrive to play on: a step that never lands won't play a later one. */
/** Continuous play: the chapters queued ahead, for the apps' player asleep. */
const QUEUE_AHEAD = 5
/** How far the handle is dragged to open or tuck the player. */
const GRIP_DRAG_PX = 40

const ARRIVAL_MS = 10_000
/** Back to a verse off the screen: 0.6 s, a little more per px, 1.5 s at most. */
const RETURN_MIN_MS = 600
const RETURN_MS_PER_PX = 0.4
const RETURN_MAX_MS = 1500

/** A page a chapter's audio plays on in: search, or a chapter's (the reader). */
export const keepsChapterAudio = (url: string): boolean => {
  const path = url.split(/[?#]/)[0]
  return path === "/search" || /^\/([^/]+\/\d+)?$/.test(path)
}

/** 63 → "1:03", 3723 → "62:03"; never below "0:00", as lengths not yet known read 0. */
const clock = (seconds: number): string => {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`
}

/**
 * How far ahead of a verse's timed start its mark moves on, seconds: the
 * position comes in timeupdates a quarter second apart, and the mark fades
 * in, so on the voice it showed about 0.4 s late (owner's test, Nov 2026).
 * The API's times since come about 0.2 s sooner, which this no longer adds.
 */
const VERSE_LEAD = 0.15
/** A tick's number: its digits' width at 10 px, and the gap it keeps from the one before. */
const TICK_DIGIT = 6
const TICK_GAP = 4

/**
 * The ticks whose number is drawn: one that would touch the number before it
 * (closer than its width + 4 px) keeps its tick but loses its number.
 */
export function numberedTicks(
  ticks: { verse: number; fraction: number }[],
  width: number,
): Set<number> {
  const shown = new Set<number>()
  let edge = Number.NEGATIVE_INFINITY
  for (const { verse, fraction } of ticks) {
    const half = (String(verse).length * TICK_DIGIT) / 2
    const x = fraction * width
    if (x - half < edge + TICK_GAP) continue
    shown.add(verse)
    edge = x + half
  }
  return shown
}
/** ⟲ by verse: within this many audio seconds of a verse's start, the one before. */
const VERSE_BACK_WITHIN = 2

import { BackButtonService } from "../../services/back-button.service"
import { SpeedMenuComponent } from "../speed-menu/speed-menu.component"

/** How long a read-along scroll is the app's own, ms: its scroll event comes a frame later. */
const READ_ALONG_HOLD_MS = 300

/**
 * A chapter's episodes as its parts, heard as one; null for one read whole.
 * The reader matches a saved place against these too.
 */
export function chapterParts(
  episodes: ChapterEpisode[],
): ChapterEpisode[] | null {
  if (episodes.length < 2 || episodes.some((e) => !e.range)) return null
  return (
    [...episodes]
      .sort((a, b) => (a.range?.[0] ?? 0) - (b.range?.[0] ?? 0))
      // Heard as one chapter: past each day's announcement ("Provérbios 3,
      // 5 a 8"), straight to its first verse. The first part says the
      // chapter's name, then skips the verses named ("1 a 4"), where the
      // API says where that name ends.
      .map((part, i) => {
        const first = part.verses?.[0]?.[1]
        if (first === undefined) return part
        // To the hundredth, as the API gives times ("#t=1029.86").
        const verse = Math.max(
          part.start ?? 0,
          Math.round((first - PART_LEAD) * 100) / 100,
        )
        // The API's end of the name still let the start of "1 a 4" through
        // (heard as 0.15 s): cut a little sooner.
        const named = i === 0 && part.titleEnd !== undefined
        const nameEnd = (part.titleEnd ?? 0) - TITLE_CUT
        if (!named || nameEnd >= verse) return { ...part, start: verse }
        // From the name itself: the part's start can be the reading before
        // (and its jingle), or past the name (heard as "1 a 7").
        const name = part.titleStart
        return {
          ...part,
          ...(name !== undefined && name < nameEnd && { start: name }),
          skip: [nameEnd, verse] as [number, number],
        }
      })
  )
}

@Component({
  selector: "app-auto-scroll-controls",
  standalone: true,
  imports: [
    CommonModule,
    MatButtonModule,
    MatChipsModule,
    MatIconModule,
    MatMenuModule,
    MatSliderModule,
    SpeedMenuComponent,
  ],
  templateUrl: "./auto-scroll-controls.component.html",
  styleUrls: ["./auto-scroll-controls.component.css"],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AutoScrollControlsComponent implements OnInit, OnDestroy {
  private autoScrollService = inject(AutoScrollService)
  private preferencesService = inject(PreferencesService)
  private cdr = inject(ChangeDetectorRef)
  private analyticsService = inject(AnalyticsService)

  readonly scrollElement = input<HTMLElement>()
  readonly lineHeightElement = input<HTMLElement>()
  /** The chapter shown, whose +365 episode the control can play instead. */
  readonly bookId = input<string>()
  readonly chapter = input<number>()
  /** Its book's chapter count: the apps' ⏭ stops at its last one. */
  readonly chapterCount = input(0)
  /** Its book's short name, "Génesis", for the «Ouvir» card's caption. */
  readonly bookName = input("")
  /** The paged view: nothing to scroll, so the control only plays +365. */
  readonly paged = input(false)
  /** A page with no text to scroll (the +365 plan's): the player alone, no auto-scroll. */
  readonly noText = input(false)
  /**
   * Study mode: the player is a row of its own under the text, whichever way
   * the window is turned, and covers none of it.
   */
  readonly inColumn = input(false)
  /** The verses that open a section of the chapter shown: where the scrubber ticks. */
  readonly sectionStarts = input<readonly number[]>([])

  protected readonly player = inject(PodcastPlayerService)
  private readonly toast = inject(ToastService)
  private readonly books = inject(BookService)
  protected readonly plan = inject(Mais365Service)
  private readonly router = inject(Router)

  /** "Saltar para Génesis 2", while a day of the plan plays. */
  protected readonly skipLabel = computed(() => {
    const next = this.plan.next()
    if (!next) {
      const day = this.plan.dayAfter()
      if (!day) return null
      return `Seguir para ${day.readings.length || day.day === 0 ? `o Dia ${day.day}` : day.title}`
    }
    if (next === "reflection") return "Saltar para a reflexão"
    if (next === "prayer") return "Saltar para o Magnificat"
    return `Saltar para ${readingLabel(next)}`
  })

  /** The apps' ⏮ ⏭ labels: a plan day's readings, else the book's chapters. */
  protected readonly episodeLabels = computed(() => {
    if (this.inPlan()) {
      return { previous: this.backLabel(), next: this.skipLabel() }
    }
    const chapter = this.chapter() ?? 0
    const book = this.bookName()
    return {
      previous: chapter > 1 ? `Voltar a ${book} ${chapter - 1}` : null,
      next:
        chapter < this.chapterCount()
          ? `Saltar para ${book} ${chapter + 1}`
          : null,
    }
  })

  /** ⏮: a day's reading before, else the chapter before. */
  protected stepBack(): void {
    if (this.inPlan()) this.plan.back()
    else this.stepChapter(-1)
  }

  /** ⏭: a day's next reading, else the next chapter. */
  protected stepOn(): void {
    if (this.inPlan()) this.plan.skip()
    else this.stepChapter(1)
  }

  /** ⏮ ⏭ outside a plan day: the reader turns the chapter (chapterStep). */
  private stepChapter(by: -1 | 1): void {
    // A headset's or car's ⏮ ⏭ has no disabled button to stop it at an end.
    const { previous, next } = this.episodeLabels()
    if (!(by < 0 ? previous : next)) return
    // Stepped again before the last step's chapter was found: still playing on.
    const pending = this.playOnArrival
    const playOn =
      this.playingThis() || (!!pending && Date.now() - pending.at <= ARRIVAL_MS)
    this.playOnArrival = playOn
      ? { from: `${this.bookId()}/${this.chapter()}`, at: Date.now() }
      : null
    this.chapterStep.emit(by)
  }

  private readonly announcer = inject(LiveAnnouncer)

  /** The 🌙 sleep timer's choices, in minutes (owner); -1 is the chapter's end, -2 the day's. */
  protected readonly sleepChoices = [15, 30, 45, 60]
  /**
   * Beside the 🌙 while on: «12 min», or «Fim» for an end. Short: «Parar em
   * 15 min» squeezed the apps' title; the aria-label and menu say what it does.
   */
  protected readonly sleepShort = computed(() =>
    this.player.sleepAt() === "chapter" || this.player.sleepAt() === "day"
      ? "Fim"
      : this.player.sleepLeft(),
  )

  /** The 🌙's spoken name, what it does: «Temporizador: parar em 12 min». */
  protected readonly sleepSpoken = computed(() => {
    const short = this.sleepShort()
    if (!short) return "Temporizador"
    return short === "Fim"
      ? "Temporizador: parar no fim"
      : `Temporizador: parar em ${short}`
  })

  /** The chapter each part queued in continuous play reads. */
  private readonly queuedChapters = new Map<ChapterEpisode, number>()

  /** Continuous play's turn of the page: to `chapter` of this book. */
  private turnTo(chapter: number): void {
    const book = this.books.findBookById(this.bookId() ?? "")
    if (!book) return
    // Where am I: said as the page turns by itself.
    void this.announcer.announce(`A ouvir ${this.chapterTitle(chapter)}`)
    // Reading on, as the reader's own steps: the way back stays, and in the
    // apps Back doesn't walk every chapter heard.
    void this.router.navigate(
      [
        "/",
        this.books.getUrlAbrv(book),
        this.books.getChapterUrlSegment(chapter),
      ],
      {
        info: CHAPTER_STEP,
        ...(Capacitor.isNativePlatform() && { replaceUrl: true }),
      },
    )
  }

  /** Where and when ⏮ ⏭ left while playing: the next chapter plays once found. */
  private chapterGap?: ReturnType<typeof setTimeout>
  private playOnArrival: { from: string; at: number } | null = null
  /** The chapter the reader was on while the day last played (inPlan). */
  private readonly playedOn = signal<string | null>(null)

  /** A day of the plan playing, its intro, readings or reflection: ⏮ ⏭ in the transport. */
  protected readonly inPlan = computed(() => {
    // Its intro too (no reading yet, stage null): the day's own stream.
    const day = this.plan.active()
    const held =
      this.plan.stage() !== null ||
      (!!day && this.player.current()?.url === day.url)
    if (!held) return false
    // Paused, on a chapter the day doesn't read (search, a link): the card is
    // that chapter's. It named the chapter and played the day (playtest). Not
    // where it was playing: paused or under a footnote there, it stays the
    // day's (owner: the card turned into the chapter's on ⏸).
    const chapter = this.chapter()
    return (
      this.player.playing() ||
      this.player.holdingPlayback() ||
      this.playedOn() === this.chapterKey() ||
      !this.bookId() ||
      !chapter ||
      !!day?.readings.some(
        (reading) =>
          reading.bookId === this.bookId() && reading.chapter === chapter,
      )
    )
  })

  /**
   * ▶ and ⏸ say what they play: «Ouvir o +365» in a day of the plan, «Ouvir
   * Mateus 5» for a chapter's own (blind playtest: «+365» on a chapter's
   * clip read as the day's episode).
   */
  protected readonly listenLabel = computed(
    () =>
      `${this.playingThis() ? "Pausar" : "Ouvir"} ${this.inPlan() ? "o +365" : this.chapterTitle()}`,
  )

  /** "Voltar a Génesis 1"; null on the day's first reading. */
  protected readonly backLabel = computed(() => {
    if (this.plan.inPrayer()) return "Voltar à reflexão"
    const previous = this.plan.previous()
    return previous ? `Voltar a ${readingLabel(previous)}` : null
  })

  /** "+365 · Dia 1 · Génesis 1" while a day of the plan plays here. */
  protected readonly caption = computed(() => {
    const chapter = this.chapterTitle()
    // The day's only while the card is the day's (inPlan), as its context.
    const day = this.inPlan() ? this.plan.active() : null
    if (day && this.reflection()) {
      return day.readings.length
        ? `+365 · Dia ${day.day} · ${this.plan.inPrayer() ? "Magnificat" : "Reflexão"}`
        : `+365 · ${day.title}`
    }
    if (day && this.plan.introUntil() !== null) {
      return `+365 · Dia ${day.day} · Introdução`
    }
    // The reading being heard, named by the plan ("Génesis 2").
    const heard = this.planEntry()
    // Without timings the text can't follow: said, or it looked broken.
    const note = this.noReadAlong() ? " · sem texto acompanhado" : ""
    if (day && heard) return `+365 · Dia ${day.day} · ${heard.title}${note}`
    // A chapter heard on its own is named as the chapter, not its episode.
    return `${chapter}${note}`
  })

  /**
   * How far the card's title overruns its line, in px, or null when it fits:
   * then it scrolls (CSS), as the apps' big player's does. Measured when the
   * text changes, not on a resize (shortcut: a resized card re-measures at its
   * next title).
   */
  protected readonly captionShift = signal<number | null>(null)

  /**
   * The mini player's name for what plays (owner, Dec 8, as the apps'): the
   * book and chapter open; in a plan day, and so on the +365 page, what plays.
   */
  protected readonly miniCaption = computed(() => {
    const day = this.inPlan() ? this.plan.active() : null
    if (day) return this.planHeading(day, !!this.reflection())
    return this.bookName() ? this.chapterTitle() : null
  })

  /**
   * A reading with no verse timings (no heading found in its audio): the
   * text stays where it is. A plan day's come with its full copy, so until
   * one of its readings has some, none are known missing.
   */
  private readonly noReadAlong = computed(() => {
    const entry = this.entry()
    if (!entry || entry.verses?.length || this.reflection()) return false
    const day = this.plan.active()
    if (!day) return true
    if (this.plan.introUntil() !== null) return false
    return day.readings.some((reading) => reading.episode.verses?.length)
  })

  private readonly nativeChrome = inject(NativeChromeService)
  private readonly destroyRef = inject(DestroyRef)
  private readonly ngZone = inject(NgZone)
  /** The native apps show these controls in their own toolbar instead. */
  readonly native = this.nativeChrome.enabled

  /** The page is scrolled to its end: there's nothing left to play. */
  atEnd = false

  private readonly episodes = rxResource({
    params: () => {
      const bookId = this.bookId()
      const chapter = this.chapter()
      return bookId && chapter ? { bookId, chapter } : undefined
    },
    stream: ({ params }) =>
      this.player.episodesFor(params.bookId, params.chapter),
  })

  /** What «Ouvir» controls: the earliest +365 episode that reads the chapter. */
  /** A +365 day's reflection in the player: the card plays it, whatever chapter is open. */
  private readonly reflection = computed(() =>
    this.plan.stage() === "reflection" ? this.player.current() : null,
  )

  /**
   * In a +365 day the card plays what the day is at (a reading, or the
   * reflection), whichever chapter the reader has open.
   */
  private readonly planEntry = computed(() =>
    this.inPlan() ? this.player.current() : null,
  )

  /** The chapter open is the one being heard: read-along marks and follows it. */
  private readonly heardHere = computed(() => {
    const stage = this.plan.stage()
    if (stage === null) return true
    const reading =
      stage === "reflection" ? undefined : this.plan.active()?.readings[stage]
    return (
      reading?.bookId === this.bookId() && reading?.chapter === this.chapter()
    )
  })

  /**
   * A chapter read only in parts, over several days (Salmo 119, Provérbios
   * 1–6): its parts in order, played as one; null for one read whole.
   */
  private readonly parts = computed(() =>
    this.partsOf(this.episodes.value() ?? []),
  )

  private partsOf(episodes: ChapterEpisode[]): ChapterEpisode[] | null {
    // A part a +365 day left in the player keeps the API's start, which the
    // player matches parts by: that copy stands in for its own.
    return (
      chapterParts(episodes)?.map((part) => this.leftBy(part) ?? part) ?? null
    )
  }

  /** The player's copy of `part`, the same verses, left there by a +365 day. */
  private leftBy(part: ChapterEpisode): ChapterEpisode | undefined {
    const current = this.player.current()
    return current &&
      part.url === current.url &&
      part.range?.[0] === current.range?.[0] &&
      part.range?.[1] === current.range?.[1]
      ? current
      : undefined
  }

  protected readonly entry = computed(() => {
    const parts = this.parts()
    return (
      this.planEntry() ??
      // The part playing, once the chapter has gone on to it.
      parts?.find((part) => this.player.isCurrent(part)) ??
      parts?.[0] ??
      this.episodes.value()?.[0]
    )
  })

  /**
   * The episode the last finished lookup found, kept through the next one:
   * the card only waits for a chapter's lookup where it was already showing,
   * so a chapter without an episode doesn't flash it (and re-lay the pages
   * out twice, as the reader makes room for it).
   */
  private readonly lastSettledEntry = linkedSignal<
    { loading: boolean; entry: ChapterEpisode | undefined },
    ChapterEpisode | undefined
  >({
    source: () => ({
      loading: this.episodes.isLoading(),
      entry: this.entry(),
    }),
    computation: (now, before) => (now.loading ? before?.value : now.entry),
  })

  /**
   * Playing +365 rather than scrolling: with an episode to play, or while
   * the next chapter's is still being looked up (the card waits, disabled,
   * rather than flashing the scroll buttons for the round trip).
   */
  protected readonly audioMode = computed(() => {
    // Read first, always: a linkedSignal only keeps what it was last read as.
    const settled = this.lastSettledEntry()
    return (
      (this.player.mode() === "audio" || this.paged()) &&
      (!!this.entry() || (this.episodes.isLoading() && !!settled))
    )
  })

  /** The player asked for, its episode not yet here: no scroll buttons meanwhile. */
  protected readonly awaitingAudio = computed(
    () => this.player.mode() === "audio" && this.episodes.isLoading(),
  )

  /**
   * 🎧 offered while scrolling: an episode, or the last chapter's while the
   * next one's is looked up, so turning chapters doesn't flash it away.
   */
  protected readonly listenable = computed(() => {
    const settled = this.lastSettledEntry()
    return !!this.entry() || (this.episodes.isLoading() && !!settled)
  })

  protected readonly playingThis = computed(() => {
    const entry = this.entry()
    return !!entry && this.player.isCurrent(entry) && this.player.playing()
  })

  /** Asked to play, the stream still loading: ▶ shows a ring turning. */
  protected readonly bufferingThis = computed(
    () => this.playingThis() && this.player.buffering(),
  )

  /** The entry is in the player, playing or paused. */
  protected readonly loaded = computed(() => {
    const entry = this.entry()
    return !!entry && this.player.isCurrent(entry)
  })

  /** The slider spans the chapter's reading, not the whole episode. */
  /**
   * A chapter read in parts, as one recording: its length, and how far into
   * it the player is (0 before it plays). Null for a chapter read whole.
   */
  private readonly whole = computed(() => {
    const parts = this.parts()
    if (!parts || this.planEntry()) return null
    const entry = this.entry()
    const playing = entry && this.player.isCurrent(entry) ? entry : null
    return partsTime(
      parts,
      playing,
      this.player.position(),
      playing ? this.player.loadedStream() : undefined,
    )
  })

  /** The card's span and place: the chapter's in its episode, or its parts' in all of them. */
  protected readonly chapterStart = computed(() =>
    this.whole() ? 0 : (this.prayerSplit()?.start ?? this.entry()?.start ?? 0),
  )
  protected readonly chapterEnd = computed(
    () =>
      this.whole()?.length ??
      this.prayerSplit()?.end ??
      this.entry()?.end ??
      this.streamEnd(),
  )
  /** An entry without an end runs to its stream's, unknown while another's is loaded (review). */
  private streamEnd(): number {
    return this.loaded() ? this.player.duration() : 0
  }
  /**
   * A day's reflection with a closing prayer: the Magnificat a section of its
   * own (owner), the reflection up to it, each with its own span.
   */
  private readonly prayerSplit = computed(() => {
    const prayer = this.plan.active()?.prayer
    if (!this.reflection() || prayer == null) return null
    return this.plan.inPrayer()
      ? { start: prayer, end: this.entry()?.end ?? this.streamEnd() }
      : { start: this.entry()?.start ?? 0, end: prayer }
  })

  /** −15 s: in a day, not out of the stage heard (the Magnificat into the reflection). */
  protected skip(seconds: number): void {
    if (seconds < 0 && this.inPlan() && this.loaded()) {
      this.player.seek(
        Math.max(this.backFloor(), this.player.position() + seconds),
      )
    } else this.player.skip(seconds)
  }
  /**
   * As far back as −15 s goes: the stage's start. In the jingle before a
   * reading the stage is already that one, ahead: the reading just ended.
   */
  private backFloor(): number {
    const start = this.chapterStart()
    if (this.player.position() >= start) return start
    return this.plan.previous()?.episode.start ?? 0
  }
  private readonly here = computed(
    () => this.whole()?.elapsed ?? this.player.position(),
  )

  /** Named for the system's player: the chapter, not the episode's day. */
  /** As the reader names it: "Salmo 19 (18)", not "Salmos 19". */
  private chapterTitle(chapter = this.chapter()): string {
    return passageLabel(
      { id: this.bookId() ?? "", shortName: this.bookName() },
      chapter ?? 0,
    )
  }

  /** The chapter's parts as the player takes them up, by the chapter's name. */
  private namedParts(): ChapterEpisode[] {
    return (this.parts() ?? []).map((part) => this.named(part))
  }

  /** Named, and given its artwork, for the system's player: the chapter's. */
  private named(
    part: ChapterEpisode,
    chapter = this.chapter(),
  ): ChapterEpisode {
    const bookId = this.bookId()
    return {
      ...part,
      title: this.chapterTitle(chapter),
      // The book's full name on the artwork: "Livro do Génesis".
      ...(bookId &&
        chapter && {
          art: chapterArt(
            bookId,
            this.books.findBookById(bookId)?.name ?? this.bookName(),
            chapter,
            speakingNow(part.speakers, true),
          ),
        }),
    }
  }

  /** The slider, or the apps' scrubber: within the part, or across the parts. */
  protected seekTo(seconds: number): void {
    // Named as ▶ names them: a scrub can be what takes the parts up.
    if (this.whole()) this.player.seekChapter(seconds, this.namedParts())
    else this.player.seek(seconds)
  }

  constructor() {
    // Android's Back tucks an open card before it leaves the page; the side
    // card covers no text and stays.
    this.destroyRef.onDestroy(
      inject(BackButtonService).registerBeneath(() => {
        if (!this.audioMode() || this.atSide() || this.player.collapsed())
          return false
        this.tuck(true)
        return true
      }),
    )
    afterRenderEffect(() => {
      // The card's line is drawn only expanded: measured again as it returns.
      this.audioMode()
      this.player.collapsed()
      this.caption()
      const text = this.host.nativeElement.querySelector<HTMLElement>(
        ".audio-caption span",
      )
      const line = text?.parentElement
      if (!text || !line) return this.captionShift.set(null)
      // Measured on one line, whatever the card's own style does with it.
      const wrap = text.style.whiteSpace
      text.style.whiteSpace = "nowrap"
      const style = getComputedStyle(line)
      const room =
        line.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight)
      const over = Math.ceil(text.getBoundingClientRect().width - room)
      text.style.whiteSpace = wrap
      this.captionShift.set(over > 0 ? over : null)
    })
    // Where the day plays: paused there, its card stays the day's (inPlan).
    effect(() => {
      if (this.player.playing()) this.playedOn.set(this.chapterKey())
    })
    // A day turning the reader to the chapter it reads: focus lost with the
    // page left goes to its play button. Not a chapter opened while it plays
    // (search, a link): there Space paused the podcast (blind playtest), and
    // the reader keeps focus on its text instead.
    effect(() => {
      if (this.native || !this.audioMode()) return
      if (!this.inPlan() || !this.heardHere()) return
      afterNextRender(
        () =>
          focusIfLost(
            this.host.nativeElement.querySelector<HTMLElement>(".audio-toggle"),
          ),
        { injector: this.injector },
      )
    })
    // Left playing when the app last closed (swiped away): this chapter's
    // player back, paused where it was; ▶ goes on from there (owner). Only
    // in the chapter the app opens on: met again after others, its old place
    // came back where 0:00 was meant (owner).
    effect(() => {
      const entry = this.entry()
      const parts = this.namedParts()
      const looked = this.episodes.status() === "resolved"
      untracked(() => {
        const last = this.player.lastHeard
        // No entry: no audio here, or the lookup failed (offline): the place
        // stays for the chapter it was left in (review).
        if (!last || !looked || !entry) return
        this.player.forgetLast()
        if (this.player.current()) return
        const left = (each: ChapterEpisode) =>
          each.url === last.url && each.start === last.start
        const offered = parts.length ? parts : [this.named(entry)]
        // Or kept by the API's start, as a +365 day's copy of a part has it.
        const raw = this.episodes.value()?.find(left)
        const part =
          offered.find(left) ??
          offered.find((each) => raw?.range && each.range?.[0] === raw.range[0])
        if (!part) return
        this.player.mode.set("audio")
        this.player.openCollapsed()
        this.startAt.set({ chapter: this.chapterKey(), part, start: last.at })
      })
    })
    // The apps draw the player: what it shows goes to them as it changes.
    effect(() => {
      if (!this.native) return
      this.paged()
      this.audioMode()
      this.podcastChrome()
      this.entry()
      this.listenable()
      untracked(() => this.syncNativeChrome())
    })
    // While it plays, the text follows the reading: eased up when scrolling,
    // turned page by page when paged.
    effect(() => {
      const glide =
        this.playingThis() &&
        this.heardHere() &&
        !!this.entry()?.verses &&
        !!this.scrollElement()
      untracked(() => (glide ? this.startGlide() : this.stopGlide()))
    })
    effect(() => {
      const verse = this.verseNow()
      untracked(() => this.readingVerse.emit(verse))
    })
    // Listening in pages carries on as «Ouvir» back in the scrolling view,
    // where the episode would otherwise lose its controls. Only once it
    // plays: a look at the pages leaves the scrolling controls as they were.
    effect(() => {
      if (this.paged() && this.playingThis()) {
        untracked(() => this.player.mode.set("audio"))
      }
    })
    // Turning to another chapter stops the episode: its reading is over.
    // Not in a +365 day, which turns the chapters itself as it plays on.
    let shown: string | undefined
    effect(() => {
      const chapter = `${this.bookId()}/${this.chapter()}`
      untracked(() => {
        // A new reader too (a search result opened while another chapter
        // played on): that chapter's audio, with no control left for it.
        const held = this.player.current()
        // A new reader (back from the +365 page, a search result): a paused
        // chapter's audio is let go too, else the system player resumes it
        // under a card that shows this chapter (playtest). A chapter turned
        // within the reader keeps the paused place for ▶ and ⏭.
        const fresh = shown === undefined
        const another =
          shown === undefined
            ? !!held &&
              !!this.bookId() &&
              !!this.chapter() &&
              (this.player.playing() || fresh) &&
              held.title !== this.chapterTitle()
            : shown !== chapter
        // Continuous play turned it here, playing this chapter's own part.
        const own = held?.title === this.chapterTitle()
        if (another && !own && !this.player.throughEpisode())
          if (fresh) this.player.stop()
          else {
            // Whatever turned the chapter (picker, swipe, header ‹ ›, ⏭): what
            // played plays on in the next, what was paused stays paused.
            if (this.player.playing() && shown)
              this.playOnArrival = { from: shown, at: Date.now() }
            this.player.pause()
          }
        shown = chapter
      })
    })
    // The card shown, its chapter's stream loads at once: ▶ plays straight
    // away. Not a day of the plan's, which plays its own stream.
    effect(() => {
      const entry = this.entry()
      if (!entry || !this.audioMode() || this.loaded() || this.planEntry())
        return
      untracked(() => this.player.preload(entry))
    })
    // Playing, the next chapter's stream is made ready too (the apps' second
    // player), so ⏭ plays it at once. One read in parts is left to its card.
    let readied: string | undefined
    effect((onCleanup) => {
      const bookId = this.bookId()
      const chapter = this.chapter()
      if (
        !this.playingThis() ||
        !this.player.readiesAhead ||
        this.planEntry() ||
        !bookId ||
        !chapter ||
        chapter >= this.chapterCount()
      )
        return
      const key = `${bookId}/${chapter + 1}`
      if (readied === key) return
      const lookup = untracked(() =>
        this.player.episodesFor(bookId, chapter + 1).subscribe((episodes) => {
          readied = key
          const whole = episodes.length < 2 || episodes.some((e) => !e.range)
          if (whole && episodes[0]) this.player.preload(episodes[0])
        }),
      )
      onCleanup(() => lookup.unsubscribe())
    })
    // Continuous play: the chapters ahead, to the book's end or the first
    // without audio, queued in the player (the apps' plays on into them asleep).
    effect((onCleanup) => {
      const bookId = this.bookId()
      const chapter = this.chapter()
      const count = this.chapterCount()
      const on =
        this.player.continuous() &&
        this.playingThis() &&
        !this.planEntry() &&
        !!bookId &&
        !!chapter
      if (!on || !bookId || !chapter) {
        if (!this.player.continuous())
          untracked(() => this.player.upNext.set([]))
        return
      }
      const ahead = Array.from(
        { length: Math.min(QUEUE_AHEAD, Math.max(0, count - chapter)) },
        (_, i) => chapter + 1 + i,
      )
      if (!ahead.length) {
        untracked(() => this.player.upNext.set([]))
        return
      }
      const lookup = untracked(() =>
        forkJoin(
          ahead.map((n) => this.player.episodesFor(bookId, n)),
        ).subscribe((found) => {
          const queue: ChapterEpisode[] = []
          this.queuedChapters.clear()
          for (const [i, episodes] of found.entries()) {
            const n = ahead[i]
            const parts = this.partsOf(episodes) ?? episodes.slice(0, 1)
            // A chapter without audio ends it there.
            if (!parts.length) break
            for (const part of parts) {
              const named = this.named(part, n)
              this.queuedChapters.set(named, n)
              queue.push(named)
            }
          }
          this.player.upNext.set(queue)
        }),
      )
      onCleanup(() => lookup.unsubscribe())
    })
    // The apps' player went on into a queued chapter: the reader follows,
    // straight there (asleep, it may have played more than one).
    this.player.movedOn.pipe(takeUntilDestroyed()).subscribe((part) => {
      const chapter = this.queuedChapters.get(part)
      if (chapter && chapter !== this.chapter()) this.turnTo(chapter)
    })
    // Heard to its end: in continuous play, on to the next, playing.
    // A car's or the headphones' ⏮ ⏭ while a chapter plays.
    this.player.chapterStepped
      .pipe(takeUntilDestroyed())
      .subscribe((step) => (step < 0 ? this.stepBack() : this.stepOn()))
    this.player.slept
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.toast.show("Parado pelo temporizador"))
    this.player.interrupted.pipe(takeUntilDestroyed()).subscribe(() => {
      clearTimeout(this.chapterGap)
      this.playOnArrival = null
    })
    this.player.chapterDone.pipe(takeUntilDestroyed()).subscribe((part) => {
      const chapter = this.chapter() ?? 0
      if (
        !this.player.continuous() ||
        this.inPlan() ||
        part.title !== this.chapterTitle() ||
        chapter >= this.chapterCount()
      ) {
        // Playback ends here; a minutes timer stays (it ends when it fires).
        return
      }
      // A breath between chapters (owner), then on: unless the reader
      // played, or turned elsewhere, meanwhile.
      const from = `${this.bookId()}/${chapter}`
      const timed = typeof this.player.sleepAt() === "number"
      clearTimeout(this.chapterGap)
      const goOn = () => {
        // A note open over the text: on once it is closed (review).
        if (this.player.held()) {
          this.chapterGap = setTimeout(goOn, CHAPTER_GAP * 1000)
          return
        }
        if (
          // The timer ran out in the breath: the sound is already stopped.
          (timed && this.player.sleepAt() === null) ||
          !this.player.continuous() ||
          // Closed in the breath: nothing left to show what would play.
          !this.audioMode() ||
          this.player.playing() ||
          `${this.bookId()}/${this.chapter()}` !== from
        )
          return
        this.playOnArrival = { from, at: Date.now() }
        this.turnTo(chapter + 1)
      }
      this.chapterGap = setTimeout(goOn, CHAPTER_GAP * 1000)
    })
    // ⏮ ⏭ while playing: the chapter turned to plays on, once its episode
    // is found (none: nothing to play).
    effect(() => {
      const chapter = `${this.bookId()}/${this.chapter()}`
      const left = this.playOnArrival
      if (!left || left.from === chapter || this.episodes.isLoading()) return
      // Read again once the note over the text is closed.
      if (this.player.held()) return
      const entry = this.entry()
      untracked(() => {
        this.playOnArrival = null
        // A step that never landed (offline, a failed load): a chapter
        // turned to long after isn't what ⏭ asked to play.
        if (Date.now() - left.at > ARRIVAL_MS) return
        // From its top: the page still held the last chapter's scroll, and
        // "the verse on screen" began it as far in (owner).
        // Closed while the chapter was looked up: it doesn't start.
        if (entry && this.audioMode() && !this.playingThis())
          this.toggleAudio(true)
      })
    })
    // «Ouvir este capítulo»: the card plays as it opens, once its episode is
    // known (blind tests: a paused card at 0:00 needed a second tap).
    effect(() => {
      if (!this.player.playOnOpen()) return
      // Not before its lookup has answered: a card just made hasn't asked yet.
      const status = this.episodes.status()
      if (status !== "resolved" && status !== "error" && status !== "local")
        return
      const entry = this.entry()
      untracked(() => {
        // Spent however the lookup went: kept after a failed one, a later
        // chapter began by itself.
        this.player.playOnOpen.set(false)
        if (entry && this.audioMode() && !this.playingThis()) this.toggleAudio()
      })
    })
    // «Ouvir» can return without toggleMode(): a chapter with an episode comes
    // back (Back, «Voltar para…») after scrolling started where none was.
    effect(() => {
      if (!this.audioMode()) return
      untracked(() => {
        if (this.autoScrollEnabled) this.stopAutoScroll()
      })
    })
  }

  /** The slider can move this chapter's episode once its span is known. */
  protected readonly seekable = computed(
    () => this.loaded() && this.chapterEnd() > this.chapterStart(),
  )

  /** Held while the thumb is dragged, so playback doesn't pull it back. */
  protected readonly dragging = signal(false)
  private heldAt = 0

  // Pinned to the chapter's span while playback runs on before or past it;
  // at its start while the player holds another chapter's episode.
  protected readonly sliderValue = computed(() => {
    if (this.dragging()) return this.heldAt
    if (!this.loaded()) {
      // Where ▶ will start (a relaunch's saved place, a sticky scroll): shown
      // there, not 0:00 (blind test: «0:00 · −3:15» after pausing at 0:56).
      const at = this.startAt()
      const parts = this.parts()
      // A stream's second in one part: for a chapter in parts, its place in
      // all of them, as the card counts (review).
      const here =
        at?.chapter !== this.chapterKey()
          ? undefined
          : this.whole() && parts
            ? partsTime(parts, at.part, at.start).elapsed
            : at.start
      return here === undefined
        ? this.chapterStart()
        : Math.min(this.chapterEnd(), Math.max(this.chapterStart(), here))
    }
    return Math.min(
      this.chapterEnd(),
      Math.max(this.chapterStart(), this.here()),
    )
  })

  protected holdSlider(): void {
    this.heldAt = this.here()
    this.dragRaw.set(this.heldAt)
    this.dragMoved = false
    this.dragging.set(true)
  }

  /** Where the thumb is while it's dragged, for the verse label. */
  protected readonly dragRaw = signal(0)
  /** A drag, not a tap on the track: only a drag snaps to a verse. */
  protected dragMoved = false
  // The release's own seek is done: the slider's change, which can follow the
  // pointer's release, must not seek again (to the raw place).
  private snapped = false

  /**
   * The chapter's verse starts in the slider's own seconds (the episode's, or
   * the parts' counted as one); none in a day's reflection or prayer.
   */
  protected readonly verseMarks = computed(
    (): { verse: number; at: number }[] => {
      if (this.reflection()) return []
      const parts = this.parts()
      const start = this.chapterStart()
      const end = this.spanKnown()
        ? this.chapterEnd()
        : Number.POSITIVE_INFINITY
      if (parts && !this.planEntry()) {
        // The stream as whole() has it: a last part with no end runs to its length.
        const entry = this.entry()
        const stream =
          entry && this.player.isCurrent(entry)
            ? this.player.loadedStream()
            : undefined
        return parts.flatMap((part) =>
          (part.verses ?? []).map(([verse, time]) => ({
            verse,
            at: partsTime(parts, part, time, stream).elapsed,
          })),
        )
      }
      return (this.entry()?.verses ?? []).map(([verse, time]) => ({
        verse,
        at: Math.min(end, Math.max(start, time)),
      }))
    },
  )

  /** The skip buttons step by verse: chosen, and the chapter has them. */
  protected readonly verseMode = computed(
    () => this.player.skipBy() === "verse" && this.verseMarks().length > 0,
  )

  /**
   * The scrubber's ticks, in the slider's seconds: a section's first verse; a
   * chapter with fewer than two of those has one every 5 verses instead.
   */
  protected readonly ticks = computed(() => {
    const marks = this.verseMarks()
    // The open chapter's headings, not another's a +365 day is reading.
    const starts = new Set(this.heardHere() ? this.sectionStarts() : [])
    // Not the chapter's own opening: a tick at the line's start says nothing
    // (owner saw «1» crowd «5» on Lc 1). One heading or none: every 5 verses.
    const sections = marks.filter(({ verse }, i) => i > 0 && starts.has(verse))
    return sections.length > 0
      ? sections
      : marks.filter(({ verse }) => verse % 5 === 0)
  })

  /** The card's track width, for the numbers' room (measured with the card). */
  private readonly trackWidth = signal(280)

  /** The ticks as drawn: where along the track, and whether the number shows. */
  protected readonly tickMarks = computed(() => {
    const start = this.chapterStart()
    const span = this.chapterEnd() - start
    if (!this.spanKnown() || span <= 0) return []
    const ticks = this.ticks().map(({ verse, at }) => ({
      verse,
      fraction: (at - start) / span,
    }))
    const numbered = numberedTicks(ticks, this.trackWidth())
    return ticks.map((tick) => ({
      ...tick,
      numbered: numbered.has(tick.verse),
    }))
  })

  /** The same, for the apps: seconds into the part. */
  private readonly nativeTicks = computed(() => {
    const start = this.chapterStart()
    return this.ticks().map(({ verse, at }) => ({ verse, at: at - start }))
  })

  /** The same, for the apps: seconds into the part. */
  private readonly nativeVerses = computed(() => {
    const start = this.chapterStart()
    return this.verseMarks().map(({ verse, at }) => ({
      verse,
      at: at - start,
    }))
  })

  /** The index of the last verse started by `seconds`; -1 before the first. */
  private startedBy(seconds: number): number {
    const marks = this.verseMarks()
    let index = -1
    while (
      index + 1 < marks.length &&
      marks[index + 1].at <= seconds + VERSE_LEAD
    )
      index++
    return index
  }

  /** The verse under `seconds` (the first before them all). */
  private verseAt(seconds: number): number {
    return Math.max(0, this.startedBy(seconds))
  }

  /** «Versículo N» over the slider while the thumb is dragged. */
  protected readonly dragVerse = computed(() =>
    this.dragging() && this.verseMarks().length
      ? this.verseMarks()[this.verseAt(this.dragRaw())].verse
      : null,
  )

  /** The slider's change: exact, unless a drag's release is to snap it. */
  protected slid(seconds: number): void {
    if (
      this.snapped ||
      (this.dragging() && this.dragMoved && this.verseMarks().length)
    )
      return
    this.seekTo(seconds)
  }

  /** A drag let go: on the verse under the thumb; a tap on the track stays exact. */
  protected releaseSlider(seconds: number): void {
    if (this.dragMoved && this.verseMarks().length) {
      this.snapped = true
      this.seekTo(this.verseMarks()[this.verseAt(seconds)].at)
      // The slider's change can come after this, in the same task.
      setTimeout(() => {
        this.snapped = false
      })
    }
    this.dragMoved = false
    this.dragging.set(false)
  }

  /** ⟲ ⟳: a verse on, or 15 s, as chosen. */
  protected skipStep(step: -1 | 1): void {
    if (!this.verseMode()) {
      this.skip(step * 15)
      return
    }
    // In the jingle the verses shown are the next reading's, all ahead.
    if (
      step < 0 &&
      this.inPlan() &&
      this.player.position() < this.chapterStart()
    ) {
      this.skip(-15)
      return
    }
    const marks = this.verseMarks()
    const here = this.sliderValue()
    const index = this.startedBy(here)
    if (step > 0) {
      const next = marks[index + 1]
      if (next) this.seekTo(next.at)
      return
    }
    // Before verse 1 (the heading): back is the start, not ahead to it.
    if (index < 0) {
      this.seekTo(this.chapterStart())
      return
    }
    // Like ⏮: within 2 s of a verse's start, the one before.
    const goBack = here - marks[index].at <= VERSE_BACK_WITHIN
    this.seekTo(marks[Math.max(0, index - (goBack ? 1 : 0))].at)
  }

  /** Under the slider: time into the chapter's reading, and time left of it. */
  protected readonly elapsed = computed(() =>
    clock(this.sliderValue() - this.chapterStart()),
  )
  protected readonly remaining = computed(() =>
    clock(this.spanKnown() ? this.chapterEnd() - this.sliderValue() : 0),
  )

  /**
   * The chapter's length, known from its episode before it loads: before
   * ▶ the card said −0:00. Seeking still waits for the stream (seekable).
   */
  protected readonly spanKnown = computed(
    () => this.chapterEnd() > this.chapterStart(),
  )

  /** For screen readers, into the chapter's reading: "1:03 de 3:44". */
  protected readonly spokenPosition = (seconds: number): string =>
    `${clock(seconds - this.chapterStart())} de ${clock(this.chapterEnd() - this.chapterStart())}`

  /**
   * The verse being read: the last whose start the episode has passed. Only
   * while this chapter's own entry plays, as one episode reads
   * several chapters and the player keeps it across a chapter turn.
   */
  protected readonly verseNow = computed(() => {
    const verses = this.entry()?.verses
    // While it plays only: paused, or stopped at the chapter's end, no mark.
    if (!verses || !this.playingThis() || !this.heardHere()) return null
    const at = this.player.position()
    let verse: number | null = null
    for (const [number, start] of verses) {
      if (start > at + VERSE_LEAD) break
      verse = number
    }
    return verse
  })

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef)
  private readonly injector = inject(Injector)
  private glideFrame?: number
  private glideWait?: ReturnType<typeof setTimeout>
  private gliding = false
  private glideAt?: number
  /** What the last frames asked of scrollTop and the browser rounded away. */
  private glideCarry = 0
  /** The glide's speed now, px/s, gathered and shed gently. */
  private glideSpeed = 0
  private readerMovedAt = 0

  private startGlide(): void {
    if (this.gliding) return
    this.gliding = true
    this.glideAt = undefined
    this.glideCarry = 0
    this.glideSpeed = 0
    const reduced = !!window.matchMedia?.("(prefers-reduced-motion: reduce)")
      .matches
    const frame = (now: number) => {
      this.glideFrame = undefined
      const seconds =
        this.glideAt === undefined
          ? 0
          : Math.min(0.1, (now - this.glideAt) / 1000)
      this.glideAt = now
      this.glide(seconds, reduced)
      if (!this.gliding) return
      // Frame by frame only while the text moves; at rest, a look now and then.
      if (this.returning || this.settling) {
        this.glideFrame = requestAnimationFrame(frame)
        return
      }
      this.glideAt = undefined
      this.glideWait = setTimeout(() => {
        this.glideWait = undefined
        this.glideFrame = requestAnimationFrame(frame)
      }, GLIDE_IDLE_MS)
    }
    this.glideFrame = requestAnimationFrame(frame)
  }

  private stopGlide(): void {
    this.gliding = false
    if (this.glideFrame !== undefined) cancelAnimationFrame(this.glideFrame)
    this.glideFrame = undefined
    clearTimeout(this.glideWait)
    this.glideWait = undefined
    this.returning = undefined
    this.settling = false
    this.landingAt = undefined
  }

  /**
   * The verse being read, where it is on screen, and how far through it the
   * reading is (as far through its box as the audio is through its time).
   */
  private reading():
    | { verse: Element; box: DOMRect; point: number; through: number }
    | undefined {
    const entry = this.entry()
    const verses = entry?.verses
    const page = this.scrollElement()
    if (!entry || !verses || !page || !this.heardHere()) return undefined
    const now = this.player.now()
    // Not this chapter's stretch: the player still on the last chapter's
    // time for a moment after ⏭, ⏮ or a turn of chapter, which turned the
    // pages to a verse far into the new one (owner, Android columns).
    if (
      now < (entry.start ?? 0) - 1 ||
      (entry.end != null && now > entry.end + 1)
    )
      return undefined
    let current = -1
    while (current + 1 < verses.length && verses[current + 1][1] <= now) {
      current++
    }
    if (current < 0) return undefined
    const [number, start] = verses[current]
    const next = verses[current + 1]?.[1] ?? entry.end ?? start
    const through =
      next > start ? Math.min(1, (now - start) / (next - start)) : 1
    const verse = page.querySelector(`[id="${number}"]`)
    if (!verse) return undefined
    const box = verse.getBoundingClientRect()
    return { verse, box, point: box.top + through * box.height, through }
  }

  /** Easing the text up toward the reading area's upper edge. */
  private settling = false
  /** Scrolling back, eased, to the verse heard, off the screen. */
  private returning?: {
    from: number
    to: number
    startedAt: number
    duration: number
  }
  /** Where the text lands once its slowdown has begun (a scrollTop). */
  private landingAt?: number
  /** When it last came to rest, to rest a while before setting off again. */
  private landedAt = 0
  /** Where the audio was last frame: a jump (a seek, ±15 s) catches up at once. */
  private lastHeard?: number

  /** The scroller as shown, and the reading area in it (clear of the card and the bars). */
  private readingArea(page: HTMLElement): {
    view: DOMRect
    area: { top: number; bottom: number }
    /** All of the text in view, clear of the card and the bars. */
    clear: { top: number; bottom: number }
  } {
    const view = this.underNativeBars(page.getBoundingClientRect())
    const card = this.host.nativeElement
      .querySelector(".audio-player")
      ?.getBoundingClientRect()
    const text = this.lineHeightElement()?.getBoundingClientRect()
    const covers =
      card && text && card.left < text.right && card.right > text.left
    // The card covers the text's bottom.
    const cardBelow = card && card.top + card.bottom > view.top + view.bottom
    const top =
      covers && !cardBelow ? Math.max(view.top, card.bottom) : view.top
    const bottom =
      covers && cardBelow ? Math.min(view.bottom, card.top) : view.bottom
    const margin = ((bottom - top) * (1 - READING_AREA)) / 2
    return {
      view,
      area: { top: top + margin, bottom: bottom - margin },
      clear: { top, bottom },
    }
  }

  /**
   * One frame of read-along. A verse wholly inside the reading area: the
   * text stays still. Once it isn't, the text eases up until the verse's
   * top touches the area's upper edge, and rests again. A verse taller than
   * the area goes by the line being read instead. With reduced motion the
   * text jumps there. Left alone for FOLLOW_PAUSE_MS after the reader moves
   * the text themselves.
   */
  private glide(seconds: number, reduced: boolean): void {
    if (Date.now() - this.readerMovedAt < FOLLOW_PAUSE_MS) {
      this.settling = false
      this.landingAt = undefined
      return
    }
    if (this.paged()) {
      this.turnPages()
      return
    }
    const page = this.scrollElement()
    const reading = this.reading()
    if (!page || !reading) return
    const { view, area, clear } = this.readingArea(page)
    const { box, point } = reading
    // Where the reader scrolled to (sticky): the text stays as they left it
    // while the verse heard is in view, then the glide takes over.
    // Only the reading going on down, past the card, moves it: not the
    // bars or the card settling after the scroll, nor a verse half above.
    if (this.anchored) {
      const fitsClear = box.height <= clear.bottom - clear.top
      const shown =
        (fitsClear ? box.bottom : point) <= clear.bottom + 1 &&
        box.bottom > view.top
      this.lastHeard = this.player.position()
      if (shown) return
      this.anchored = false
      this.landedAt = Date.now()
    }
    // A seek or ±15 s: no rest first, and a verse off the screen is jumped
    // to rather than eased toward, which took seconds or never got there.
    const heard = this.player.position()
    const jumped =
      this.lastHeard !== undefined && Math.abs(heard - this.lastHeard) > 2
    this.lastHeard = heard
    if (jumped) {
      this.landedAt = 0
      this.landingAt = undefined
    }
    // Off the screen, however it got there (a scrub's small steps aren't a
    // jump): brought back in one eased scroll, longer the further it goes.
    // Easing at 45 px/s took 7–30 s; scrollTop at once, or the browser's
    // quick smooth scroll, made the page jump.
    if (this.returning) {
      const { from, to, startedAt, duration } = this.returning
      const done = Math.min(1, (Date.now() - startedAt) / duration)
      // Ease in and out: no lurch at either end.
      const eased = done < 0.5 ? 4 * done ** 3 : 1 - (-2 * done + 2) ** 3 / 2
      this.ownScroll()
      page.scrollTop = from + (to - from) * eased
      if (done < 1) return
      this.returning = undefined
      this.landedAt = Date.now()
      return
    }
    if (box.bottom < view.top || box.top > view.bottom) {
      const fitsArea = box.height <= area.bottom - area.top
      const to = page.scrollTop + (fitsArea ? box.top : point) - area.top
      if (reduced) {
        this.ownScroll()
        page.scrollTop = to
      } else
        this.returning = {
          from: page.scrollTop,
          to,
          startedAt: Date.now(),
          duration: Math.min(
            RETURN_MAX_MS,
            RETURN_MIN_MS + Math.abs(to - page.scrollTop) * RETURN_MS_PER_PX,
          ),
        }
      this.settling = false
      this.landingAt = undefined
      this.landedAt = Date.now()
      this.glideCarry = 0
      this.glideSpeed = 0
      return
    }
    const fits = box.height <= area.bottom - area.top
    // What goes to the upper edge: the verse's top, or the line being read.
    const lead = fits ? box.top : point
    // At the reading's pace: 2× reads twice the text, so the glide goes, and
    // rests, at twice the pace too, or it fell behind.
    const pace = this.player.rate()
    if (!this.settling) {
      // Rested a while after landing before it may set off again.
      if (Date.now() - this.landedAt < GLIDE_REST_MS / pace) return
      const inside = fits
        ? box.top >= area.top && box.bottom <= area.bottom
        : point >= area.top && point <= area.bottom
      if (inside) return
      this.settling = true
    }
    // Landing, it goes where it was headed, whatever the reading does since.
    const offset =
      this.landingAt === undefined
        ? lead - area.top
        : this.landingAt - page.scrollTop
    if (Math.abs(offset) < 1 || reduced) {
      if (reduced) {
        this.ownScroll()
        page.scrollTop += offset
      }
      this.settling = false
      this.landingAt = undefined
      this.landedAt = Date.now()
      this.glideCarry = 0
      this.glideSpeed = 0
      return
    }
    let aim =
      Math.sign(offset) *
      Math.min(
        Math.max(
          (Math.abs(offset) * pace) / GLIDE_SECONDS,
          GLIDE_MIN_SPEED * pace,
        ),
        GLIDE_MAX_SPEED * pace,
      )
    if (this.landingAt !== undefined) {
      // Slowing down only: never faster than it goes now.
      aim =
        Math.sign(offset) * Math.min(Math.abs(aim), Math.abs(this.glideSpeed))
    } else if (Math.abs(aim) < Math.abs(this.glideSpeed)) {
      // The slowdown begins: from here it lands, on this spot.
      this.landingAt = page.scrollTop + offset
    }
    const change = GLIDE_ACCEL * pace * seconds
    this.glideSpeed += Math.min(
      change,
      Math.max(-change, aim - this.glideSpeed),
    )
    // Never past the edge.
    const step =
      Math.abs(this.glideSpeed * seconds) > Math.abs(offset)
        ? offset
        : this.glideSpeed * seconds
    // Only what the scroller can take: at its top or bottom the move is
    // refused, and carrying that refusal over would stall the next move.
    const limit = page.scrollHeight - page.clientHeight
    const asked = page.scrollTop + step + this.glideCarry
    const wanted = Math.min(limit, Math.max(0, asked))
    this.ownScroll()
    page.scrollTop = wanted
    // Kept for the next frame, as scrollTop takes whole device pixels.
    this.glideCarry = wanted - page.scrollTop
    if (asked < 0 || asked > limit) {
      // Nowhere further to go: it has landed as far as it can.
      this.settling = false
      this.landingAt = undefined
      this.landedAt = Date.now()
      this.glideCarry = 0
      this.glideSpeed = 0
    }
  }

  /** Wider than tall: the player docks to the right edge (styles.css, side-layout.ts). */
  protected readonly side = signal(false)

  /**
   * Tucks the card into its pill, or brings it back. The button pressed
   * goes with the layout it was in: focus moves to the one that replaces it,
   * so a keyboard reader can turn straight back.
   */
  /** The mini-player's thin bar: how far into the chapter, in %. */
  protected readonly miniProgress = computed(() => {
    const span = this.chapterEnd() - this.chapterStart()
    return span > 0
      ? Math.min(100, ((this.sliderValue() - this.chapterStart()) / span) * 100)
      : 0
  })

  /**
   * A drag on the handle (as the apps'): up opens the tucked player, down tucks
   * the card, and across on the side (left opens, right tucks). A tap is the
   * button's click. The player itself is never moved about.
   */
  protected gripDrag(event: PointerEvent, tucked: boolean): void {
    const from = { x: event.clientX, y: event.clientY }
    const end = (e: PointerEvent) => {
      window.removeEventListener("pointerup", end)
      window.removeEventListener("pointercancel", end)
      if (e.type === "pointercancel") return
      const along = this.side() ? from.x - e.clientX : from.y - e.clientY
      // Opening is the way toward the screen's middle; tucking, the way back.
      if (tucked && along > GRIP_DRAG_PX) this.tuck(false)
      else if (!tucked && along < -GRIP_DRAG_PX) this.tuck(true)
    }
    window.addEventListener("pointerup", end)
    window.addEventListener("pointercancel", end)
  }

  protected tuck(collapsed: boolean): void {
    this.player.chooseCollapsed(collapsed)
    afterNextRender(
      () =>
        this.host.nativeElement
          .querySelector<HTMLElement>(
            collapsed ? ".audio-expand" : ".audio-grabber",
          )
          ?.focus(),
      { injector: this.injector },
    )
  }

  /** At the side, on the web or in the apps: it covers no text there. */
  private atSide(): boolean {
    return this.side() || this.nativeChrome.playerAtSide()
  }

  /** Follows the window turning upright or sideways. */
  private watchOrientation(): void {
    const landscape = window.matchMedia?.("(orientation: landscape)")
    // Positions a desktop reader once dragged the card to: gone, not used.
    for (const key of ["audioCardPosition", "audioCardWidth"]) {
      try {
        localStorage.removeItem(key)
      } catch {
        // No storage: nothing to clear.
      }
    }
    if (!landscape) return
    const update = () => this.side.set(landscape.matches && !this.inColumn())
    update()
    landscape.addEventListener("change", update)
    this.destroyRef.onDestroy(() =>
      landscape.removeEventListener("change", update),
    )
  }

  /** Asks the reader for a page: the next one, or the one a verse starts on. */
  readonly pageTurn = output<"next" | HTMLElement>()
  /** The apps' ✕ closed the player: what a +365 day held on screen can go. */
  readonly playerClosed = output<void>()
  /** The apps' ⏮ ⏭ outside a plan day: the previous or next chapter. */
  readonly chapterStep = output<-1 | 1>()
  private turnedAt = 0

  /**
   * Read-along in pages. A verse running on to the next page: turned once
   * the reading is past the share of it on this page (a verse 40% here turns
   * 40% of the way through its reading). A verse starting on a later page:
   * turned to at once.
   */
  private turnPages(): void {
    // A turn still sliding moves every column: measure once it's done.
    if (Date.now() - this.turnedAt < 1200) return
    const reading = this.reading()
    if (!reading) return
    // The page is what its container shows: from 768px it is narrower than
    // the window, and the next page's first column starts inside it.
    const shown = (
      reading.verse.closest(".paged-view-container") ?? document.documentElement
    ).getBoundingClientRect()
    let before = 0
    let here = 0
    let after = 0
    for (const part of Array.from(reading.verse.getClientRects())) {
      if (part.width <= 0 || part.height <= 0) continue
      if (part.right <= shown.left) before += part.height
      else if (part.left >= shown.right) after += part.height
      else here += part.height
    }
    if (here === 0) {
      // Wholly on another page, after this one or (a seek back) before it.
      if (before + after > 0) this.turn(reading.verse as HTMLElement)
      return
    }
    if (after === 0) return
    if (reading.through >= (before + here) / (before + here + after)) {
      this.turn("next")
    }
  }

  private turn(target: "next" | HTMLElement): void {
    this.turnedAt = Date.now()
    this.pageTurn.emit(target)
  }

  /** The reader moving the text: read-along stands back for a while. */
  private noteReaderMoved = () => {
    this.readerMovedAt = Date.now()
    this.returning = undefined
    this.armSticky()
  }

  private stickyTimer?: ReturnType<typeof setTimeout>
  private stickyFrom?: number
  /** The text left where a sticky scroll put it, till the verse heard leaves the view. */
  private anchored = false

  /** Where ▶ starts, scrolled to with the lock on before playing. */
  private readonly startAt = signal<
    { chapter: string; part: ChapterEpisode; start: number } | undefined
  >(undefined)

  private chapterKey(): string {
    return `${this.bookId()}/${this.chapter()}`
  }

  /**
   * The reader using the card (±15 s, the slider, the speed): their own
   * seek wins over the scroll's, still waiting its half second.
   */
  protected cancelSticky(): void {
    clearTimeout(this.stickyTimer)
    this.stickyFrom = undefined
  }

  /** Sticky: once the reader stops scrolling, the audio goes where they are. */
  private armSticky(): void {
    clearTimeout(this.stickyTimer)
    // Collapsed too (owner): scrolling tucks the card, and the audio still
    // goes where the reader scrolled to.
    if (!this.player.sticky() || !this.stickyOffered() || !this.audioMode()) {
      return
    }
    // Where the text was as the reader began: a wheel or key that moves
    // nothing (at the chapter's end, or no page turned) mustn't move the audio.
    this.stickyFrom ??= this.textAt()
    this.stickyTimer = setTimeout(() => this.stickySeek(), STICKY_REST_MS)
  }

  /** How far the text is scrolled: down, or across the pages when paged. */
  private textAt(): number | undefined {
    const page = this.scrollElement()
    if (!this.paged()) return page?.scrollTop
    return page?.querySelector(".paged-view-container")?.scrollLeft
  }

  /** The scroll events of a swipe's momentum, which no wheel or touch announces. */
  private noteScrolled = () => {
    if (Date.now() - this.readerMovedAt >= STICKY_MOMENTUM_MS) return
    // Reading comes first (owner, as Apple Music's player on scroll): the
    // reader's own scroll tucks the card, focus left where it is. Not the
    // text following the audio, nor sideways or in study mode, where it
    // covers none.
    if (
      this.audioMode() &&
      !this.atSide() &&
      !this.inColumn() &&
      !this.player.collapsed()
    )
      this.player.collapsed.set(true)
    this.armSticky()
  }

  /**
   * The first verse in view (wholly on the page, or between the bars and the
   * card; else the first with any of it there), with its part and where ▶
   * would start it. Undefined without timings or a page.
   */
  private verseInView():
    | {
        part: ChapterEpisode
        number: number
        time: number
        start: number
        parts: ChapterEpisode[] | undefined
      }
    | undefined {
    // Every part's verses in a chapter read in parts: the verse scrolled to
    // may be in another part than the one playing.
    // Named as ▶ names them: the lock screen says the chapter, not the day.
    const named = this.namedParts()
    const parts = named.length ? named : undefined
    const entry = this.entry()
    const verses = (parts ?? (entry ? [this.named(entry)] : [])).flatMap(
      (part) =>
        (part.verses ?? []).map(([number, time]) => ({ part, number, time })),
    )
    const page = this.scrollElement()
    if (!verses.length || !page) return undefined
    const paged = this.paged()
    const { area, clear } = paged
      ? { area: undefined, clear: undefined }
      : this.readingArea(page)
    const shown = paged
      ? (
          page.querySelector(".paged-view-container") ??
          document.documentElement
        ).getBoundingClientRect()
      : undefined
    // The first verse wholly in view (on the page, or between the bars and
    // the card), not the end of one carried over from before; else the
    // first with any of it there.
    const onPage = (verse: Element, shown: DOMRect, wholly: boolean) => {
      const rects = Array.from(verse.getClientRects()).filter(
        (rect) => rect.width > 0,
      )
      const inside = (rect: DOMRect) =>
        rect.right > shown.left && rect.left < shown.right
      return wholly
        ? rects.length > 0 && rects.every(inside)
        : rects.some(inside)
    }
    const at = (wholly: boolean) =>
      verses.find(({ number }) => {
        const verse = page.querySelector(`[id="${number}"]`)
        if (!verse) return false
        if (shown) return onPage(verse, shown, wholly)
        const box = verse.getBoundingClientRect()
        if (!area || !clear) return false
        return wholly
          ? box.top >= clear.top - 1 && box.bottom <= clear.bottom + 1
          : box.bottom > area.top
      })
    const target = at(true) ?? at(false)
    if (!target) return undefined
    const { part, number, time } = target
    // A part's first verse: from its start, its heading («Salmo 119, 1 a
    // 56») and what comes before the verse («Alef»), not past them.
    const start = part.verses?.[0]?.[0] === number ? (part.start ?? time) : time
    return { part, number, time, start, parts }
  }

  private stickySeek(): void {
    const page = this.scrollElement()
    const from = this.stickyFrom
    this.stickyFrom = undefined
    // The text didn't move: nothing to follow.
    const now = this.textAt()
    if (now !== undefined && from !== undefined && Math.abs(now - from) < 2) {
      return
    }
    if (
      !page ||
      !this.player.sticky() ||
      !this.stickyOffered() ||
      !this.audioMode()
    ) {
      return
    }
    const target = this.verseInView()
    if (!target) return
    const { part, number, start, parts } = target
    // Not playing yet: ▶ starts there.
    if (!this.loaded()) {
      this.startAt.set({ chapter: this.chapterKey(), part, start })
      return
    }
    const heard = this.verseNow()
    if (!this.player.isCurrent(part)) {
      this.player.seekInPart(part, start, parts ?? [part])
    } else if (heard !== number) {
      this.player.seek(start)
    }
    // Read-along carries on from where the audio now is, at once, but from
    // the text where the reader left it: no jolt to the reading area's top.
    this.readerMovedAt = 0
    this.anchored = true
  }

  /**
   * K plays and pauses +365 on a desktop, as on video and podcast sites:
   * not Space, which scrolls the page. Not in a field or over a dialog, nor
   * in study mode, whose K is the verse before.
   */
  @HostListener("window:keydown", ["$event"])
  onPlayKey(event: KeyboardEvent): void {
    const target = event.target instanceof HTMLElement ? event.target : null
    if (
      event.key?.toLowerCase() !== "k" ||
      event.repeat ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      this.native ||
      this.inColumn() ||
      !this.audioMode() ||
      !this.entry() ||
      target?.isContentEditable ||
      target?.closest("input, textarea, select, .cdk-overlay-container")
    ) {
      return
    }
    event.preventDefault()
    this.toggleAudio()
  }

  private noteReaderKey = (event: KeyboardEvent) => {
    // Keys on the card's own controls (Space on play, arrows on the slider),
    // in a field or over a dialog don't move the text.
    const target = event.target as HTMLElement | null
    if (
      !SCROLL_KEYS.has(event.key) ||
      this.host.nativeElement.contains(target) ||
      target?.isContentEditable ||
      target?.closest("input, textarea, select, .cdk-overlay-container")
    ) {
      return
    }
    this.noteReaderMoved()
  }

  /** A press on the scroller itself is its scrollbar: the reader scrolling. */
  private noteScrollbar = (event: PointerEvent) => {
    if (event.target === event.currentTarget) this.noteReaderMoved()
  }

  /** The ‹ › arrows turn pages and chapters: the reader's own move too. */
  private noteArrowTap = (event: Event) => {
    const target = event.target as Element | null
    if (target?.closest(".floating-nav-button")) this.noteReaderMoved()
  }

  /** Tells the reader which verse to mark and keep in view. */
  readonly readingVerse = output<number | null>()

  /** The +365 speed in words, for screen readers: "1 vez", "1,25 vezes". */
  protected readonly rateTitle = rateTitle
  protected readonly rateSpoken = computed(() => {
    const rate = this.player.rate()
    return `${String(rate).replace(".", ",")} ${rate === 1 ? "vez" : "vezes"}`
  })

  /** Swaps scrolling and listening, stopping whichever was running. */
  toggleMode(): void {
    if (this.audioMode()) {
      // Scrolling instead: listening ends, the system's player with it.
      this.player.stop()
      this.player.mode.set("scroll")
    } else {
      if (this.autoScrollEnabled) this.stopAutoScroll()
      this.player.mode.set("audio")
      // The card the first time, then as the reader last left it (owner).
      this.player.openCollapsed()
    }
  }

  /**
   * ✕: listening ends. A day under way ends unread, and the card gives the
   * toolbar back (not left as the chapter's player).
   */
  protected closePlayer(): void {
    if (this.plan.active()) this.plan.end()
    this.player.stop()
    // Nothing plays any more: a timer left running would carry into the next
    // episode unannounced (it survives episodes, not a closed player).
    this.player.setSleep(0)
    this.player.mode.set("scroll")
    this.playerClosed.emit()
  }

  /** `fromTop`: a chapter played as it's arrived at, not from the verse on screen. */
  toggleAudio(fromTop = false): void {
    const entry = this.entry()
    if (entry && this.planEntry()) {
      this.player.toggle(entry)
      return
    }
    if (!entry) return
    const starting = !this.loaded()
    // A chapter played over a day left paused: the day is over, not «through».
    if (starting && this.plan.active()) this.plan.end()
    const parts = this.namedParts()
    const episode = this.named(entry)
    this.player.toggle(episode, parts)
    // From the verse scrolled to with the lock on; else from the one on
    // screen, not the chapter's top or an old place (blind playtest: ▶ after
    // «Abrir Mt 4,18-22» began at verse 1 and scrolled away from 18).
    // At the chapter's top, from its start as ever.
    const inView = starting && !fromTop ? this.verseInView() : undefined
    // The first part by its stream and start: named() makes a new object
    // each call, so never the same one (review).
    const first = parts[0] ?? episode
    const atTop =
      inView?.part.url === first.url &&
      inView.part.start === first.start &&
      inView.number === first.verses?.[0]?.[0]
    const below =
      inView && !atTop ? { chapter: this.chapterKey(), ...inView } : undefined
    // A start saved in another chapter (left without ▶) is no lock here: the
    // verse on screen starts it (review).
    const saved = this.startAt()
    const locked = saved?.chapter === this.chapterKey() ? saved : undefined
    const at = locked ?? below
    this.startAt.set(undefined)
    if (!starting || !at || at.chapter !== this.chapterKey()) return
    // The lock's text stays where the reader left it; the verse on screen is
    // followed as read-along would.
    if (locked) this.anchored = true
    if (this.player.isCurrent(at.part)) this.player.seekLoading(at.start)
    else
      this.player.seekInPart(
        at.part,
        at.start,
        parts.length ? parts : [at.part],
        true,
      )
  }

  /**
   * The card's height as --audio-card-live-height, for what sits on top of
   * it (the › arrow, on a phone held sideways): one line of caption or two,
   * a day of the plan's buttons. The card comes and goes (tucked, scrolling
   * instead), so it's looked for again whenever the controls change.
   */
  private publishCardHeight(): void {
    if (typeof ResizeObserver === "undefined") return
    const root = document.documentElement
    const host = this.host.nativeElement
    const sizes = new ResizeObserver(([entry]) => {
      const track = entry.target.querySelector(".audio-track")
      if (track) this.trackWidth.set(track.getBoundingClientRect().width)
      const height = Math.round(entry.target.getBoundingClientRect().height)
      root.style.setProperty("--audio-card-live-height", `${height}px`)
    })
    const watch = () => {
      sizes.disconnect()
      const card = host.querySelector(".audio-player")
      if (card) sizes.observe(card)
    }
    const changes = new MutationObserver(watch)
    changes.observe(host, { childList: true, subtree: true })
    watch()
    this.destroyRef.onDestroy(() => {
      sizes.disconnect()
      changes.disconnect()
      root.style.removeProperty("--audio-card-live-height")
    })
  }

  /**
   * What the text does for the player on the side (side-layout.ts sidePlan):
   * it moves left unchanged (--player-shift, body.player-shift), or only where
   * that cannot clear the player yields the room (--audio-side-room,
   * body.audio-side, which styles.css lays the text out by). Where the
   * reader's own right margin holds the player both are 0 and nothing moves, so
   * playing, pausing, the strip and the 🎧 never reflow the text. The margin is
   * measured with no room given, within one task (no paint between), and only
   * when what sets it changes: width, mode, the text, strip or card.
   */
  private watchSideRoom(): void {
    const root = document.documentElement
    const reader = this.host.nativeElement.closest("bible-reader")
    const scroller = () =>
      document.querySelector<HTMLElement>("bible-reader .mat-drawer-content")
    const put = (room: number, shift = 0) => {
      root.style.setProperty("--audio-side-room", `${room}px`)
      document.body.classList.toggle("audio-side", room > 0)
      root.style.setProperty("--player-shift", `${shift}px`)
      document.body.classList.toggle("player-shift", shift > 0)
    }
    let applied = 0
    let key = ""
    let frame = 0
    const apply = () => {
      frame = 0
      const docked = this.side() && this.audioMode()
      const width = docked
        ? sideWidth(this.player.collapsed(), window.innerWidth)
        : 0
      const page = scroller()
      const box = textBox(page)
      // The box's kind, not its className: a page turn's slide-in-* class is no layout change.
      const kind = [
        ".paged-view-container",
        ".mais365",
        ".bookBlock",
      ].findIndex((c) => box?.matches(c))
      // The reader's scrollbar, which the docked card stays clear of (0 where it overlays or the strip is out).
      const bar = docked && page ? page.offsetWidth - page.clientWidth : 0
      root.style.setProperty("--audio-scrollbar", `${bar}px`)
      const next = `${width}|${window.innerWidth}|${this.noText()}|${kind}|${!!page}|${bar}`
      if (next === key) return
      key = next
      let room = 0
      let shift = 0
      // The verse at the top stays there as the text's width changes.
      const edge = page?.getBoundingClientRect().top ?? 0
      const verse = box?.matches(".paged-view-container")
        ? undefined
        : Array.from(page?.querySelectorAll("verse") ?? []).find(
            (v) => v.getBoundingClientRect().bottom > edge,
          )
      const was = verse?.getBoundingClientRect().top ?? 0
      if (width) {
        // No room while measuring; the shift stays (textMargins reads past it).
        root.style.setProperty("--audio-side-room", "0px")
        document.body.classList.remove("audio-side")
        // No text box: the +365 page, which itself makes way.
        const plan = sidePlan(
          width,
          page && box ? textMargins(page, box) : null,
        )
        room = plan.room
        shift = plan.shift
        if (!box && this.noText()) room = width
      }
      put(room, shift)
      if (verse && page && (room !== applied || width))
        page.scrollTop += verse.getBoundingClientRect().top - was
      applied = room
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(apply)
    }
    effect(
      () => {
        this.side()
        this.audioMode()
        this.player.collapsed()
        this.noText()
        this.paged()
        this.bookId()
        this.chapter()
        schedule()
      },
      { injector: this.injector },
    )
    window.addEventListener("resize", schedule)
    const changes = new MutationObserver(schedule)
    if (reader) changes.observe(reader, { childList: true, subtree: true })
    this.destroyRef.onDestroy(() => {
      cancelAnimationFrame(frame)
      window.removeEventListener("resize", schedule)
      changes.disconnect()
      root.style.removeProperty("--audio-side-room")
      root.style.removeProperty("--player-shift")
      document.body.classList.remove("audio-side", "player-shift")
    })
  }

  /** The chapter's cover for the card on the side, drawn once per chapter (cover-art-canvas.ts). */
  protected readonly cover = signal<string | null>(null)

  private watchCover(): void {
    const drawn = new Map<string, string>()
    effect(
      () => {
        const art =
          this.side() && this.audioMode() && !this.player.collapsed()
            ? this.cardArt()
            : undefined
        if (!art) return
        const key = JSON.stringify(art)
        const known = drawn.get(key)
        if (known) return this.cover.set(known)
        this.cover.set(null)
        void renderCoverArt(art)
          .then((blob) => {
            if (!blob || this.destroyRef.destroyed) return
            const url = URL.createObjectURL(blob)
            drawn.set(key, url)
            if (JSON.stringify(untracked(() => this.cardArt())) === key)
              this.cover.set(url)
          })
          .catch(() => undefined)
      },
      { injector: this.injector },
    )
    this.destroyRef.onDestroy(() => {
      for (const url of drawn.values()) URL.revokeObjectURL(url)
    })
  }

  ngOnInit(): void {
    this.followEnd()
    this.watchReader()
    if (typeof window !== "undefined" && !this.native) {
      this.watchOrientation()
      this.publishCardHeight()
      this.watchSideRoom()
      this.watchCover()
    }
    if (!this.native) return
    this.nativeChrome.actions$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((action) => this.onNativeAction(action))
    this.syncNativeChrome()
  }

  ngOnDestroy(): void {
    clearTimeout(this.chapterGap)
    // Hidden from the menu, the controls take what they started with them.
    this.stopGlide()
    // Audio plays on as the reader leaves for search, which says what plays
    // and pauses it, or another chapter; a plan day plays on anywhere, with
    // its own way back. A chapter's audio elsewhere (the index, the books,
    // the plan's page) had nothing left to pause it with: paused. Hidden
    // from the menu, the reader lets it go (bible-reader).
    const going =
      this.router.getCurrentNavigation()?.finalUrl?.toString() ??
      this.router.url
    if (!this.plan.active() && !keepsChapterAudio(going)) this.player.pause()
    this.stopAutoScroll()
    if (this.native) {
      this.nativeChrome.setAutoScroll(null)
      // Not at once: the next page's player (reader ↔ +365) takes it over.
      this.nativeChrome.releasePodcast()
    }
  }

  toggleAutoScroll(): void {
    if (!this.autoScrollEnabled) {
      if (this.scrolledToEnd()) return
      this.startAutoScroll()
    } else {
      this.stopAutoScroll()
    }
  }

  increaseAutoScrollSpeed(): void {
    this.updateAutoScrollSpeed(this.autoScrollService.AUTO_SCROLL_STEP)
  }

  decreaseAutoScrollSpeed(): void {
    this.updateAutoScrollSpeed(-this.autoScrollService.AUTO_SCROLL_STEP)
  }

  private updateAutoScrollSpeed(delta: number): void {
    const nextSpeed = this.autoScrollService.updateAutoScrollSpeed(delta)
    this.preferencesService.setAutoScrollSpeed(nextSpeed)

    void this.analyticsService.track("autoscroll_speed", {
      speed: nextSpeed,
    })

    this.cdr.markForCheck()
    this.syncNativeChrome()
  }

  private startAutoScroll(): void {
    const scrollElement = this.scrollElement()
    const lineHeightElement = this.lineHeightElement()
    if (!scrollElement || !lineHeightElement) return

    this.autoScrollService.start({
      scrollElement,
      lineHeightElement,
      onStop: () => {
        this.safeMarkForCheck()
      },
    })

    void this.analyticsService.track("autoscroll_status", {
      enabled: true,
    })

    this.safeMarkForCheck()
  }

  private stopAutoScroll(): void {
    this.autoScrollService.stop()

    void this.analyticsService.track("autoscroll_status", {
      enabled: false,
    })

    this.safeMarkForCheck()
  }

  /**
   * Keeps atEnd current as the page scrolls, or reflows: its text changing
   * size, or the page itself (a window resized).
   */
  private followEnd(): void {
    const element = this.scrollElement()
    if (!element) return
    const update = () => {
      const atEnd = this.scrolledToEnd()
      if (atEnd === this.atEnd) return
      this.ngZone.run(() => {
        this.atEnd = atEnd
        this.safeMarkForCheck()
      })
    }
    this.atEnd = this.scrolledToEnd()
    // Scrolling needs no change detection, only a change of atEnd does.
    const resize =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(update)
    this.ngZone.runOutsideAngular(() => {
      element.addEventListener("scroll", update, { passive: true })
      resize?.observe(element)
      const lineHeightElement = this.lineHeightElement()
      if (lineHeightElement) resize?.observe(lineHeightElement)
    })
    this.destroyRef.onDestroy(() => {
      element.removeEventListener("scroll", update)
      resize?.disconnect()
    })
  }

  /** Notes the reader's own wheel, drag and scroll keys, for read-along. */
  private watchReader(): void {
    const element = this.scrollElement()
    // In the apps too: read-along glides there, and a swipe must hold it off.
    if (!element) return
    this.ngZone.runOutsideAngular(() => {
      element.addEventListener("wheel", this.noteReaderMoved, { passive: true })
      element.addEventListener("scroll", this.noteScrolled, { passive: true })
      element.addEventListener("touchmove", this.noteReaderMoved, {
        passive: true,
      })
      window.addEventListener("keydown", this.noteReaderKey)
      // A click, so Enter and Space on an arrow count as much as a tap.
      document.addEventListener("click", this.noteArrowTap, true)
      element.addEventListener("pointerdown", this.noteScrollbar)
    })
    this.destroyRef.onDestroy(() => {
      element.removeEventListener("pointerdown", this.noteScrollbar)
      element.removeEventListener("wheel", this.noteReaderMoved)
      element.removeEventListener("scroll", this.noteScrolled)
      clearTimeout(this.stickyTimer)
      element.removeEventListener("touchmove", this.noteReaderMoved)
      window.removeEventListener("keydown", this.noteReaderKey)
      document.removeEventListener("click", this.noteArrowTap, true)
    })
  }

  /** Down as far as it goes, to the pixel (WebKit keeps whole pixels). */
  private scrolledToEnd(): boolean {
    const element = this.scrollElement()
    if (!element) return false
    return element.scrollTop + element.clientHeight >= element.scrollHeight - 1
  }

  private safeMarkForCheck(): void {
    try {
      this.cdr.markForCheck()
    } catch {
      // Safely ignore errors if change detection cannot be triggered (e.g., component destroyed)
    }
    this.syncNativeChrome()
  }

  /** Sends what these controls show to the native toolbar. */
  /**
   * The apps' bars, and the +365 player with them, float over the page: the
   * part of it they leave clear, as they report it (--native-chrome-*).
   */
  private underNativeBars(view: DOMRect): DOMRect {
    if (!this.native) return view
    const style = getComputedStyle(document.documentElement)
    const px = (name: string) =>
      Number.parseFloat(style.getPropertyValue(name)) || 0
    const top = view.top + px("--native-chrome-top")
    const bottom = view.bottom - px("--native-chrome-bottom")
    return new DOMRect(view.left, top, view.width, Math.max(0, bottom - top))
  }

  /**
   * The grey line beside the passage in the apps' card: the day, and what of
   * it plays when that isn't the chapter open (the passage names that one).
   */
  private planContext(day: PlanDay, reflection: boolean): string {
    // An introduction, named: the passage beside it is the page open.
    if (!day.readings.length) return `+365 · ${day.title}`
    const what = reflection
      ? this.plan.inPrayer()
        ? "Magnificat"
        : "Reflexão"
      : this.plan.introUntil() !== null
        ? "Introdução"
        : this.heardHere()
          ? null
          : this.planEntry()?.title
    return `+365 · Dia ${day.day}${what ? ` · ${what}` : ""}`
  }

  /** What plays on a day of the plan, without the day: the apps' big title. */
  private planHeading(day: PlanDay, reflection: boolean): string | null {
    if (!day.readings.length) return day.title
    if (reflection) return this.plan.inPrayer() ? "Magnificat" : "Reflexão"
    if (this.plan.introUntil() !== null) return "Introdução"
    return this.planEntry()?.title ?? null
  }

  /** "+365 · Dia 2"; an introduction between days (6.5) is just "+365". */
  private planKicker(day: PlanDay): string {
    return Number.isInteger(day.day) ? `+365 · Dia ${day.day}` : "+365"
  }

  /** Sticky is offered for a chapter's audio with verse timings, not a plan day. */
  private readonly stickyShown = inject(STICKY_AUDIO_SHOWN)
  protected readonly stickyOffered = computed(
    () => this.stickyShown && !this.inPlan() && !!this.entry()?.verses?.length,
  )

  /** The cover the apps' card shows: the media session's art (named()), without waiting for the audio to load. */
  private cardArt(): CoverArt | undefined {
    const entry = this.entry()
    if (!entry) return undefined
    // A plan day: the art the system's session shows for its stage (the day's
    // intro card until the schedule is known), never a blank square.
    if (this.inPlan())
      return (
        entry.art ??
        this.player.stageArt() ?? {
          kind: "plan",
          ...(Number.isInteger(this.plan.active()?.day) && {
            day: this.plan.active()?.day,
          }),
          stage: "intro",
          title: this.plan.active()?.title ?? "+365",
        }
      )
    return this.named(entry).art
  }

  /** The +365 player as the apps draw it (PodcastChrome). */
  private readonly podcastChrome = computed((): PodcastChrome => {
    const start = this.chapterStart()
    // Known before it loads; the apps' scrubber waits for `loaded` anyway.
    const length = this.spanKnown() ? this.chapterEnd() - start : 0
    const inPlan = this.inPlan()
    const day = this.plan.active()
    const reflection = !!this.reflection()
    return {
      caption: this.caption(),
      // An introduction is all of its "reflection": just +365.
      context: day && inPlan ? this.planContext(day, reflection) : null,
      heading: day && inPlan ? this.planHeading(day, reflection) : null,
      kicker: day && inPlan ? this.planKicker(day) : null,
      art: this.cardArt(),
      playing: this.playingThis(),
      buffering: this.bufferingThis(),
      canPlay: !!this.entry(),
      loaded: this.loaded(),
      // Whole seconds: one bridge message a second at most while playing.
      // As the web card's: 0:00 till this chapter is the one in the player.
      elapsed: Math.min(
        Math.floor(length),
        Math.max(0, Math.floor(this.sliderValue() - start)),
      ),
      length: Math.round(length * 10) / 10,
      rate: this.player.rate(),
      rateAccessibilityLabel: this.rateSpoken(),
      canSlower: this.player.canSlower(),
      canFaster: this.player.canFaster(),
      inPlan,
      intro: inPlan && this.player.inIntro(),
      previousLabel: this.episodeLabels().previous,
      nextLabel: this.episodeLabels().next,
      // ✕ always: listening is apart from auto-scroll (owner), no ⇅.
      canScroll: false,
      canClose: true,
      sticky: this.stickyOffered() ? this.player.sticky() : null,
      continuous: this.inPlan() ? null : this.player.continuous(),
      sleep: this.player.sleepLeft(),
      collapsed: this.player.collapsed(),
      skipBy: this.player.skipBy(),
      verses: this.nativeVerses(),
      ticks: this.nativeTicks(),
    }
  })

  /** A tap on the apps' +365 player (PodcastChrome) or its 🎧. */
  private onNativeAction(action: NativeChromeAction): void {
    switch (action.id) {
      case "auto-scroll-toggle":
        this.toggleAutoScroll()
        break
      case "auto-scroll-slower":
        this.decreaseAutoScrollSpeed()
        break
      case "auto-scroll-faster":
        this.increaseAutoScrollSpeed()
        break
      case "auto-scroll-listen":
      case "podcast-scroll":
        this.toggleMode()
        break
      case "podcast-toggle":
        this.toggleAudio()
        break
      case "podcast-previous":
        this.stepBack()
        break
      case "podcast-next":
        this.stepOn()
        break
      case "podcast-close":
        this.closePlayer()
        break
      case "podcast-collapse":
        this.player.chooseCollapsed(true)
        break
      case "podcast-expand":
        this.player.chooseCollapsed(false)
        break
      case "podcast-skip":
        this.skip(action.seconds)
        break
      case "podcast-rate":
        this.player.setRate(action.rate)
        break
      case "podcast-sticky":
        this.player.toggleSticky()
        break
      case "podcast-continuous":
        this.player.toggleContinuous()
        break
      case "podcast-sleep":
        this.player.setSleep(action.minutes)
        break
      case "podcast-seek":
        this.seekTo(this.chapterStart() + action.seconds)
        break
      case "podcast-skip-by":
        this.player.chooseSkipBy(action.by)
        break
      case "podcast-verse":
        if (this.loaded()) this.skipStep(action.step)
        break
    }
  }

  /**
   * The read-along's own scroll, not the reader's: the apps' bars stay (blind
   * test, Android: a tap on ▶ then the text following hid the bar, ⋮ with it).
   */
  private ownScroll(): void {
    if (this.native) this.nativeChrome.holdBars(READ_ALONG_HOLD_MS)
  }

  private syncNativeChrome(): void {
    if (!this.native || this.destroyRef.destroyed) return
    // One control at a time: the +365 player while listening, else
    // auto-scroll's (with a 🎧 where +365 reads the chapter).
    // In the apps' pages the control is +365's: a day under way's, or the
    // chapter's own (its ✕ puts it away); with neither, nothing. Not while
    // the next chapter's is looked up: the card went and came back on each
    // chapter turned (owner, Android); audioMode keeps it through that.
    // A paused day on a chapter it doesn't read: nothing either (review).
    // Nor on a page with no text to scroll (the +365 plan's).
    if ((this.paged() || this.noText()) && !this.audioMode()) {
      this.nativeChrome.setPodcast(null)
      this.nativeChrome.setAutoScroll(null)
      return
    }
    if (this.audioMode()) {
      this.nativeChrome.setAutoScroll(null)
      this.nativeChrome.setPodcast(this.podcastChrome())
      return
    }
    this.nativeChrome.setPodcast(null)
    this.nativeChrome.setAutoScroll({
      playing: this.autoScrollEnabled,
      speedLabel: this.autoScrollSpeedLabel,
      speedAccessibilityLabel:
        this.autoScrollService.getAutoScrollSpeedSpokenLabel(
          this.autoScrollLinesPerSecond,
        ),
      canSlower: this.canSlower,
      canFaster: this.canFaster,
      canPlay: !this.atEnd,
      // No 🎧: the chapter's audio opens from the menu (owner).
      canListen: false,
    })
  }

  get autoScrollEnabled(): boolean {
    return this.autoScrollService.autoScrollEnabled
  }

  get autoScrollLinesPerSecond(): number {
    return this.autoScrollService.autoScrollLinesPerSecond
  }

  /** In words, for screen readers: "1,5 linhas por segundo". */
  get autoScrollSpeedSpoken(): string {
    return this.autoScrollService.getAutoScrollSpeedSpokenLabel(
      this.autoScrollLinesPerSecond,
    )
  }

  get autoScrollSpeedLabel(): string {
    return this.autoScrollService.getAutoScrollSpeedLabel(
      this.autoScrollLinesPerSecond,
    )
  }

  /** Whether − can go slower; at the slowest it is disabled. */
  get canSlower(): boolean {
    return (
      this.autoScrollLinesPerSecond - this.MIN_AUTO_SCROLL_LPS >
      SPEED_LIMIT_TOLERANCE
    )
  }

  /** Whether + can go faster; at the fastest it is disabled. */
  get canFaster(): boolean {
    return (
      this.MAX_AUTO_SCROLL_LPS - this.autoScrollLinesPerSecond >
      SPEED_LIMIT_TOLERANCE
    )
  }

  get MIN_AUTO_SCROLL_LPS(): number {
    return this.autoScrollService.MIN_AUTO_SCROLL_LPS
  }

  get MAX_AUTO_SCROLL_LPS(): number {
    return this.autoScrollService.MAX_AUTO_SCROLL_LPS
  }
}
