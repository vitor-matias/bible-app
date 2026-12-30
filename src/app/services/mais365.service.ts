import { Location } from "@angular/common"
import { HttpClient } from "@angular/common/http"
import {
  computed,
  DestroyRef,
  effect,
  Injectable,
  inject,
  linkedSignal,
  signal,
  untracked,
} from "@angular/core"
import { rxResource, takeUntilDestroyed } from "@angular/core/rxjs-interop"
import { NavigationEnd, Router } from "@angular/router"
import { filter, firstValueFrom, map } from "rxjs"
import { apiBaseUrl } from "../config"
import {
  type CoverArt,
  creditFor,
  type Speaker,
  speakingNow,
} from "../utils/cover-art"
import { passageLabel } from "../utils/passage-label"
import { AnalyticsService } from "./analytics.service"
import { BookService } from "./book.service"
import { isPanelEntry, pageDepth } from "./depth-location-strategy"
import type {
  NativePlayed,
  NativeSchedule,
  NativeSegment,
} from "./native-audio.types"
import {
  type ChapterEpisode,
  PodcastPlayerService,
  planArtist,
} from "./podcast-player.service"
import { ToastService } from "./toast.service"

/** One of a +365 day's readings: a chapter, and its part of the episode. */
export interface PlanReading {
  bookId: string
  bookName: string
  chapter: number
  /** [first, last] verse, when only part of the chapter is read (Provérbios 1,1-7). */
  range?: [number, number]
  /**
   * Its name as printed, where its verses as stored would read wrongly:
   * «Ester A» for Ester 1,1-17, the addition stored at the chapter's head.
   */
  label?: string
  /** The verse its link opens at, as printed: "A1", "1". */
  verseStart?: string
  episode: ChapterEpisode
}

/** "Génesis 12", or "Provérbios 1,1-7" for part of a chapter. */
export const readingLabel = ({
  bookId,
  bookName,
  chapter,
  range,
  label,
}: PlanReading) =>
  // As the reader names it: "Salmo 19 (18)", not "Salmos 19".
  label ??
  passageLabel(
    { id: bookId, shortName: bookName },
    chapter,
    range
      ? `${range[0]}${range[1] === range[0] ? "" : `-${range[1]}`}`
      : undefined,
  )

/** The podcast's tagline, its introductions' artwork's subtitle. */
const PLAN_TAGLINE = "A Bíblia inteira, um dia de cada vez."

/**
 * A day as the apps' player retitles it by itself, the page asleep: its
 * intro, each reading timed (to the next one's start, its jingle with it),
 * then the reflection to the episode's end, on the stream's own clock.
 */
export const planScheduleOf = (day: PlanDay): NativeSchedule => {
  const artist = planArtist(day)
  const timed = day.readings.filter(({ episode }) => episode.start != null)
  // The artwork's day: none for an introduction (Dia 0.5 and the like).
  const dayNumber = Number.isInteger(day.day) ? { day: day.day } : {}
  const speakers = day.speakers ?? timed[0]?.episode.speakers
  const segment = (
    start: number,
    title: string,
    art: Omit<Extract<CoverArt, { kind: "plan" }>, "kind" | "day">,
  ): NativeSegment => ({
    url: day.url,
    start,
    title,
    artist,
    offset: start,
    art: {
      kind: "plan",
      ...dayNumber,
      ...art,
      ...(speakers?.length &&
        (timed.length
          ? {
              // Francisco introduces, reads and prays the day: the priest
              // has the reflection (owner).
              speakers: speakingNow(speakers, art.stage !== "reflection"),
              credit: creditFor(art.stage),
            }
          : // A day that is one whole episode (Dia 0): all who speak in it.
            { speakers })),
    },
  })
  const segments: NativeSegment[] = []
  const first = timed[0]?.episode.start ?? day.reflection
  // An introduction (no readings, reflection 0) is this one segment.
  if (first > 0 || !timed.length)
    segments.push(
      segment(0, timed.length ? "Introdução" : day.title, {
        stage: "intro",
        // A day that is one whole episode (Dia 0) is named for it, not an
        // introduction to readings it doesn't have (owner).
        title: timed.length ? "Introdução" : day.title,
        subtitle: PLAN_TAGLINE,
      }),
    )
  for (const [index, reading] of timed.entries())
    segments.push(
      segment(reading.episode.start ?? 0, readingLabel(reading), {
        stage: "reading",
        title: readingLabel(reading),
        subtitle: `${index + 1}.ª de ${timed.length} leituras`,
      }),
    )
  if (timed.length)
    segments.push(
      segment(day.reflection, `Reflexão: ${day.title}`, {
        stage: "reflection",
        title: "Reflexão",
        subtitle: day.theme,
      }),
    )
  // The closing prayer, a section of its own (owner).
  if (timed.length && day.prayer != null && day.prayer > day.reflection)
    segments.push(
      segment(day.prayer, "Magnificat", {
        stage: "prayer",
        title: "Magnificat",
        subtitle: "Oração final",
      }),
    )
  // Each to the next one's start; the last to the stream's end. Its span on
  // the lock screen as the app's card has it: a reading to its own end.
  segments.forEach((each, index) => {
    const next = segments[index + 1]
    if (next) each.end = next.start
    const reading = timed.find(({ episode }) => episode.start === each.start)
    const end = reading?.episode.end ?? each.end ?? day.duration
    each.span = Math.max(0, end - each.start)
    // ⏮ ⏭ on the lock screen: a day's parts alone, not a queued chapter's.
    each.tracks = true
  })
  return { segments, length: day.duration }
}

/**
 * The readings what was played went through whole, from near their start
 * (as heard live: entered within 5 s of it, then across its end in one go).
 * Stretches that meet (split by a pause, or by two snapshots) are one; a
 * reading entered near its start before (`entered`, live or at an earlier
 * waking) goes on from where the page last was (`from`).
 */
/** A stream's stretches, those meeting or overlapping as one (a rewind replays what was heard). */
const joinedStretches = (url: string, played: NativePlayed[]) => {
  const joined: NativePlayed[] = []
  for (const stretch of played
    .filter((each) => each.url === url)
    .sort((a, b) => a.from - b.from)) {
    const last = joined.at(-1)
    if (last && stretch.from <= last.to + 0.5)
      last.to = Math.max(last.to, stretch.to)
    else joined.push({ ...stretch })
  }
  return joined
}

export const readingsHeardIn = (
  day: PlanDay,
  played: NativePlayed[],
  entered: ReadonlyMap<number, number> = new Map(),
  from?: number,
): number[] => {
  const joined = joinedStretches(day.url, played)
  return day.readings.flatMap(({ episode: { start, end } }, index) => {
    if (start == null || end == null) return []
    const before = entered.get(index)
    // Entered near its start and still in it when the page slept: it goes
    // on from there. Not one left by ⏭ (Génesis 3 skipped after 3 s counted).
    const sleptIn =
      before != null &&
      before <= start + 5 &&
      from != null &&
      from >= start &&
      from < end
    const begun = (stretch: NativePlayed) =>
      stretch.from <= start + 5 ||
      (sleptIn && stretch.from >= start - 0.5 && stretch.from <= from + 0.5)
    return joined.some((stretch) => begun(stretch) && stretch.to >= end - 0.25)
      ? [index]
      : []
  })
}

/**
 * A day's readings in a line: "Génesis 1–2 · Salmo 19", a book's chapters
 * in a row told as one span.
 */
export const readingsSummary = (readings: PlanReading[]): string => {
  const spans: { book: string; from: number; to: number; part?: string }[] = []
  for (const reading of readings) {
    const last = spans.at(-1)
    if (
      last &&
      !last.part &&
      !reading.range &&
      !reading.label &&
      last.book === reading.bookName &&
      reading.chapter === last.to + 1
    ) {
      last.to = reading.chapter
    } else {
      spans.push({
        book: reading.bookName,
        from: reading.chapter,
        to: reading.chapter,
        part: (reading.range || reading.label) && readingLabel(reading),
      })
    }
  }
  return spans
    .map(
      ({ book, from, to, part }) =>
        part ?? (to > from ? `${book} ${from}–${to}` : `${book} ${from}`),
    )
    .join(" · ")
}

/** A period of the plan: the days from one introduction to the next. */
export interface PlanSection {
  /** "Patriarcas", from «Introdução aos Patriarcas»; none before the first. */
  name: string
  days: PlanDay[]
}

/** The days by period: each introduction (a day without readings) opens one. */
export const planSections = (days: PlanDay[]): PlanSection[] => {
  const sections: PlanSection[] = []
  let current: PlanSection | undefined
  for (const day of days) {
    if (!current || !day.readings.length) {
      current = {
        name: day.readings.length
          ? ""
          : day.title.replace(/^Introdução (?:aos?|às?) /, ""),
        days: [],
      }
      sections.push(current)
    }
    current.days.push(day)
  }
  return sections
}

/** A day of +365: its episode's readings, then its reflection. */
export interface PlanDay {
  day: number
  title: string
  theme: string
  /** Who leads it, as the episode's description names them. */
  priest?: string
  /** Who speaks in the episode; the readings' own are the fallback. */
  speakers?: Speaker[]
  url: string
  /** The episode's length, seconds. */
  duration: number
  readings: PlanReading[]
  /**
   * Where the reflection starts: the last reading's end. An introduction
   * (Dia 0 and the like) has no readings: all of it is "reflection".
   */
  reflection: number
  /** Where the closing prayer (the Magnificat) starts, after the reflection; none if not heard. */
  prayer?: number
}

const PROGRESS_KEY = "mais365Progress"
/**
 * Where each day was left, to the second: day → { day, at } (seconds into
 * it). Kept by one day only before: a single { day, at }.
 */
const POSITION_KEY = "mais365Position"
/**
 * Where a day was left, and where the reading it was in had been entered:
 * resumed there, that reading still counts as heard from its start.
 */
interface LeftAt {
  day: number
  at: number
  entered?: number
}
/** How often, playing, the position is written down. */
const POSITION_EVERY = 10
const DONE_KEY = "mais365Done"
/** The day each was read on (local "YYYY-MM-DD"), for the streak: kept beside
 * DONE_KEY, which predates it, so days read before have none. */
const DONE_ON_KEY = "mais365DoneOn"

/** Whether the +365 button wears a dot while today's episode is unread. */
const BADGE_KEY = "mais365Badge"

/** A local date as "YYYY-MM-DD", the day the reader lives in. */
export const localDay = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`

/**
 * Today's episode is still to read, for someone who has read before: a
 * reader who never started gets no nudge.
 */
export const unreadToday = (
  lastReadOn: string | null,
  today: string,
): boolean => lastReadOn !== null && lastReadOn !== today

/**
 * The run of days in a row, up to `today`, with a day of the plan read on
 * each: how long, and the day it began. Not broken yet by today, still to
 * come: it runs from yesterday until then.
 */
export const streakRun = (
  dates: Iterable<string>,
  today: Date,
): { length: number; start: string | null } => {
  const read = new Set(dates)
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  if (!read.has(localDay(day))) day.setDate(day.getDate() - 1)
  let length = 0
  let start: string | null = null
  while (read.has(localDay(day))) {
    length++
    start = localDay(day)
    day.setDate(day.getDate() - 1)
  }
  return { length, start }
}

/** Whole days from one local "YYYY-MM-DD" to another. */
const daysBetween = (from: string, to: string): number => {
  const utc = (day: string) => {
    const [y, m, d] = day.split("-").map(Number)
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((utc(to) - utc(from)) / 86_400_000)
}

/**
 * How far behind the reader's own pace: a day a day since the first day
 * they read (today's isn't due before tomorrow), less the days read; never
 * more than the days out and unread. Counted from the newest day out, a
 * late starter was "278 dias em atraso" after their first.
 */
export const daysBehind = (
  days: PlanDay[],
  done: number[],
  doneOn: Record<number, string>,
  today: string,
): number => {
  // An introduction (Dia 0) has no readings: heard first, it would start a
  // pace the days read never meet.
  const due = days.filter((day) => day.readings.length)
  const read = due.filter((day) => done.includes(day.day))
  // The earliest of the days read now ("YYYY-MM-DD" sorts as dates do): a
  // day unmarked keeps its date, but isn't read.
  const [first] = read.flatMap((day) => doneOn[day.day] ?? []).sort()
  if (!first) return 0
  const pace = Math.max(1, daysBetween(first, today))
  return Math.max(0, Math.min(due.length - read.length, pace - read.length))
}

/** The runs celebrated: a week, a month, a hundred days, a year. */
export const STREAK_MILESTONES = [
  3, 7, 14, 30, 50, 100, 150, 200, 250, 300, 365,
] as const

/** Milestones already shown: "<run's first day>:<days>". */
const CELEBRATED_KEY = "mais365Celebrated"

/**
 * +365 as a way through the Bible a day at a time, at the reader's own
 * pace: today is the first day not done yet. A day played as a session goes
 * through its readings on its own (the reader turning to each chapter as
 * the podcast reaches it), then to its reflection; the day is done once
 * its readings have been heard, or when the reader marks it.
 */
@Injectable({ providedIn: "root" })
export class Mais365Service {
  private readonly player = inject(PodcastPlayerService)
  private readonly router = inject(Router)
  private readonly location = inject(Location)
  private readonly books = inject(BookService)
  private readonly http = inject(HttpClient)
  private readonly analytics = inject(AnalyticsService)
  private readonly toast = inject(ToastService)

  /**
   * A reading's address as the reader has it (/gn/1, not /gen/1): no redirect
   * on the way, which would also take down a way back shown for it.
   */
  link(reading: PlanReading): (string | number)[] {
    const book = this.books.findBookById(reading.bookId)
    const abrv = book ? this.books.getUrlAbrv(book) : reading.bookId
    return ["/", abrv, reading.chapter]
  }

  /**
   * A reading from part of a chapter (Provérbios 1,8-19) opens at its first
   * verse, not the chapter's top; unmarked, as the read-along marks it.
   */
  query(
    reading: PlanReading,
  ): { verseStart: number | string; highlight: false } | null {
    // As printed when the data says ("A1" for Ester's addition A).
    const verseStart = reading.verseStart ?? reading.range?.[0]
    return verseStart === undefined ? null : { verseStart, highlight: false }
  }

  /** The chapter last opened for the day: while the reader stays on it, it follows. */
  private opened: string | null = null

  private path(reading: PlanReading): string {
    return this.link(reading).join("/").replace(/^\/+/, "/")
  }

  /**
   * The reader is on the reading the day was at (or last opened), or on the
   * plan's page: the next reading (or the reflection) is opened for it.
   * Another chapter picked meanwhile isn't left without asking.
   */
  private following(before?: PlanReading, entered?: PlanReading): boolean {
    const path = this.router.url.split(/[?#]/)[0]
    // ⏮ ⏭ asked for it: the reader goes along (blind test: from the reader's
    // player it stayed on the old chapter, with a toast to open the new one).
    if (this.stepped) {
      this.stepped = false
      return true
    }
    return (
      path === "/mais365" ||
      path === this.opened ||
      (!!before && path === this.path(before)) ||
      // Already on it (its link in the day's list, during the intro): no
      // «Agora» for the page open.
      (!!entered && path === this.path(entered))
    )
  }

  /** ⏮ ⏭ were tapped: the next stage turns the reader, wherever it is. */
  private stepped = false

  /** Offered once per departure: back on the reading (or the plan), again. */
  private wayBackOffered = false

  private offerWayBack(): void {
    const day = this.active()
    const stage = this.stage()
    const path = this.router.url.split(/[?#]/)[0]
    if (!day || typeof stage !== "number" || !this.player.playing()) return
    const reading = day.readings[stage]
    if (!reading || path === "/mais365" || path === this.path(reading)) {
      this.wayBackOffered = false
      return
    }
    // A reader's page, or the index or book list, which have no player: search
    // and the others say what plays already.
    if (
      this.wayBackOffered ||
      !/^\/([^/]+\/\d+|indice(\/[^/]+)?|livros)$/.test(path)
    )
      return
    // A reference followed: its «Voltar para …» (and trail) stays (review).
    if (this.toast.wayBackShowing) return
    this.wayBackOffered = true
    this.offerOpen(readingLabel(reading), () => this.open(reading))
  }

  /**
   * The stage the day is at, offered to a reader elsewhere: after any «Voltar
   * …», which it would take down with its trail.
   */
  private offerStage(): void {
    this.toast.afterWayBack(() => {
      const day = this.active()
      const stage = this.stage()
      if (!day || stage === null) return
      const path = this.router.url.split(/[?#]/)[0]
      if (stage === "reflection") {
        if (path === "/mais365") return
        this.offerOpen(
          "Reflexão",
          () => void this.router.navigate(["/mais365"]),
        )
        return
      }
      const reading = day.readings[stage]
      if (!reading || path === this.path(reading)) return
      this.offerOpen(readingLabel(reading), () => this.open(reading))
    })
  }

  /** Where the day has gone on to, for a reader elsewhere: a tap opens it. */
  private offerOpen(label: string, open: () => void): void {
    this.toast.showOpen(`+365 · Agora: ${label}`, "Abrir", open)
  }

  /** Turns the reader to a reading, at its first verse. */
  private open(reading: PlanReading, replaceUrl = false): void {
    this.opened = this.path(reading)
    // Pushed from the plan's page: the reflection steps back to its entry.
    // Pushed from anywhere else, the entry below isn't the plan's: forgotten,
    // or the reflection stepped back to that page (search, say).
    if (!replaceUrl) {
      this.planEntry =
        this.router.url.split(/[?#]/)[0] === "/mais365"
          ? pageDepth(this.location.getState())
          : undefined
    }
    const queryParams = this.query(reading)
    const extras = {
      ...(queryParams && { queryParams }),
      ...(replaceUrl && { replaceUrl }),
    }
    // A navigation that fails (cancelled, no route) isn't an unhandled error.
    void (
      Object.keys(extras).length
        ? this.router.navigate(this.link(reading), extras)
        : this.router.navigate(this.link(reading))
    ).catch(() => false)
  }

  /**
   * The plan's page, in place of the reading: by stepping back to its entry
   * when the reading's was pushed from it (replacing would leave two, and a
   * Back that does nothing); a panel's entry on top goes too.
   */
  private backToPlan(): void {
    const state = this.location.getState()
    if (
      this.planEntry !== undefined &&
      pageDepth(state) === this.planEntry + 1
    ) {
      this.location.historyGo(isPanelEntry(state) ? -2 : -1)
    } else void this.router.navigate(["/mais365"], { replaceUrl: true })
  }

  /**
   * A reading opened from its row on the plan's page, its entry not yet
   * pushed: the reflection steps back to this one, as after open().
   */
  leavingForReading(day: PlanDay): void {
    if (this.active()?.day !== day.day) return
    this.planEntry = pageDepth(this.location.getState())
  }

  /** The page depth of the plan's page entry a reading was pushed from. */
  private planEntry?: number

  /**
   * The day turning a reader that follows it to its next reading: in place,
   * as the reader's own chapter steps are, so Back leaves for where the
   * reader came from (the plan's page), not through the day's chapters.
   * From the plan's page, an entry of its own.
   */
  private turn(reading: PlanReading): void {
    const path = this.router.url.split(/[?#]/)[0]
    this.open(reading, path !== "/mais365")
  }

  /**
   * Asked for by the plan's page, and once today's reading is done, to tell
   * whether the plan is up to date: every reader page has this service.
   */
  private readonly wanted = signal(false)
  /**
   * The days from bible-api (the introductions after the day they came out
   * with), light: without verse timings, which start() fetches for its day.
   */
  readonly plan = rxResource({
    params: () => (this.wanted() || this.readToday() ? true : undefined),
    stream: () =>
      this.http
        .get<{ days: PlanDay[] }>(`${apiBaseUrl}/mais365`)
        .pipe(map(({ days }) => days)),
  })
  // value() throws while the list failed: the last good list stays (none at
  // first, so the page can offer a retry), as a failed daily reload would
  // empty the list and today's card.
  readonly days = linkedSignal<PlanDay[] | undefined, PlanDay[]>({
    source: () => (this.plan.hasValue() ? this.plan.value() : undefined),
    computation: (days, previous) => days ?? previous?.value ?? [],
  })
  readonly done = signal<number[]>(this.storedDone())
  /**
   * When each day was first read: plan day → local "YYYY-MM-DD". Kept when
   * the day is unmarked, so marking it again (a mis-tap) restores its date;
   * only days in done() count toward the streak.
   */
  readonly doneOn = signal<Record<number, string>>(this.storedDoneOn())
  /**
   * The readings heard through, by day, kept to come back to: each a
   * checkpoint, «Continuar» goes on from the first one not heard. Every day
   * keeps its own: hearing another, or marking it read, takes none away.
   */
  readonly progress = signal<Record<number, number[]>>(this.storedProgress())
  /** Where each day was left, to the second, while not read. */
  readonly leftAt = signal<Record<number, LeftAt>>(this.storedPosition())
  /** The local day, refreshed past midnight and on coming back to the app. */
  readonly clockDay = signal(localDay(new Date()))
  private readonly run = computed(() => {
    const [y, m, d] = this.clockDay().split("-").map(Number)
    const read = this.done().flatMap((day) => this.doneOn()[day] ?? [])
    return streakRun(read, new Date(y, m - 1, d))
  })
  /** Days in a row with a day of the plan read, as of now. */
  readonly streak = computed(() => this.run().length)
  /**
   * The latest day a plan day still marked read was read on: an unmarked
   * day keeps its date (doneOn), but no longer counts as read.
   */
  readonly lastReadOn = computed(
    () =>
      this.done()
        .flatMap((day) => this.doneOn()[day] ?? [])
        .sort()
        .at(-1) ?? null,
  )
  private readonly readToday = computed(
    () => this.lastReadOn() === this.clockDay(),
  )
  /**
   * Today's reading done and none behind, by the page's own «em atraso»: the
   * +365 button's star shines, until the next day. Not before the days load.
   */
  readonly upToDate = computed(
    () =>
      this.readToday() &&
      this.days().length > 0 &&
      !daysBehind(this.days(), this.done(), this.doneOn(), this.clockDay()),
  )
  /**
   * Whether the bar gives +365 a button of its own: not once today's reading is done (owner), unless
   * its star shines (owner), and always for someone who never used it. The menu offers it either way.
   */
  readonly offered = computed(() => !this.readToday() || this.upToDate())

  /** The header's dot on the +365 button; see `unreadToday`. */
  readonly unreadToday = computed(
    () =>
      this.badgeEnabled() && unreadToday(this.lastReadOn(), this.clockDay()),
  )
  /** The reader's choice (the notification sheet's): the dot, on by default. */
  readonly badgeEnabled = signal(this.storedBadge())
  setBadge(on: boolean): void {
    this.badgeEnabled.set(on)
    try {
      localStorage.setItem(BADGE_KEY, String(on))
    } catch {
      // Private mode: the choice lasts until the page closes.
    }
  }

  private storedBadge(): boolean {
    try {
      return localStorage.getItem(BADGE_KEY) !== "false"
    } catch {
      return true
    }
  }

  private readonly celebrated = signal<string[]>(this.storedCelebrated())
  /**
   * A milestone just reached and not yet celebrated: once per run, so a
   * streak begun again earns its week anew.
   */
  readonly milestone = computed(() => {
    const { length, start } = this.run()
    const key = `${start}:${length}`
    return start &&
      (STREAK_MILESTONES as readonly number[]).includes(length) &&
      !this.celebrated().includes(key)
      ? { days: length, key }
      : null
  })

  /**
   * A section of the plan just finished: celebrated once. Only a day or so
   * old, or everyone who had finished some would get them all at once. The
   * plan grows daily, so its last section is open until the next one comes
   * out (or day 365): for a reader caught up, the day after (review).
   */
  readonly finished = computed(() => {
    const done = new Set(this.done())
    const on = this.doneOn()
    const today = this.clockDay()
    const [year, month, date] = today.split("-").map(Number)
    const lately = [today, localDay(new Date(year, month - 1, date - 1))]
    const section = planSections(this.days()).find(
      ({ name, days }, index, sections) =>
        name &&
        (index < sections.length - 1 || (days.at(-1)?.day ?? 0) >= 365) &&
        !this.celebrated().includes(`section:${name}`) &&
        // Days of readings only: an introduction left unmarked held it back.
        days.every((day) => !day.readings.length || done.has(day.day)) &&
        days.some((day) => day.readings.length && lately.includes(on[day.day])),
    )
    return section
      ? { section: section.name, key: `section:${section.name}` }
      : null
  })

  isCelebrated(key: string): boolean {
    return this.celebrated().includes(key)
  }

  /** A milestone seen: not shown again. */
  celebrate(key: string): void {
    // Seen in another tab already: tracked there.
    if (this.isCelebrated(key)) return
    const [start, what] = key.split(":")
    void (start === "section"
      ? this.analytics.track("plan_section_done", { section: what })
      : this.analytics.track("plan_streak_milestone", { days: Number(what) }))
    // The latest few: a run's milestones, and the run before.
    this.celebrated.set([...this.celebrated(), key].slice(-24))
    try {
      localStorage.setItem(CELEBRATED_KEY, JSON.stringify(this.celebrated()))
    } catch {
      // Not kept: shown again after a restart, at worst.
    }
  }
  /**
   * The day to go on with: where the reader left off, not the first day
   * unread (owner: listening at Dia 67, a relaunch offered Dia 0). The
   * furthest day touched (read, begun or left mid-way), if it's unfinished,
   * else the next unread after it; earlier days left unread stay so.
   */
  readonly today = computed((): PlanDay | undefined => {
    const days = this.days()
    const done = this.done()
    const touched = new Set([
      ...done,
      ...Object.keys(this.leftAt()).map(Number),
      ...Object.keys(this.progress()).map(Number),
    ])
    const furthest = days.reduce(
      (found, day, index) => (touched.has(day.day) ? index : found),
      -1,
    )
    const unread = (day: PlanDay) => !done.includes(day.day)
    return (
      days.slice(Math.max(furthest, 0)).find(unread) ??
      days.find(unread) ??
      days.at(-1)
    )
  })

  /** Loads the days, once. */
  load(): void {
    this.wanted.set(true)
  }

  /** The day being played through, if any. */
  readonly active = signal<PlanDay | null>(null)

  /** Where the session is: a reading's index, or its reflection. */
  readonly stage = computed((): number | "reflection" | null => {
    const day = this.active()
    // Not before the day's own stream is in: the last one's place would count.
    if (!day || this.player.current()?.url !== day.url) return null
    const at = this.player.position()
    if (at >= day.reflection) return "reflection"
    // The episode's opening, before its first reading: no reading yet.
    const first = day.readings.find(({ episode }) => episode.start != null)
    if (first && at < (first.episode.start ?? 0) - 0.5) return null
    // Readings without timings (no heading found) can't be placed: skipped,
    // the first one too (in the half second before the first timed one).
    let reading = first ? day.readings.indexOf(first) : 0
    day.readings.forEach(({ episode }, index) => {
      if (episode.start != null && episode.start <= at) reading = index
    })
    // Past its end, in the jingle before the next: the next one's already,
    // not a reading stuck at −0:00 for seconds while the audio goes on.
    const { end } = day.readings[reading].episode
    const next = day.readings.find(
      ({ episode }, index) => index > reading && episode.start != null,
    )
    return end != null && at >= end && next
      ? day.readings.indexOf(next)
      : reading
  })

  /**
   * The readings of the day under way heard through: entered near their
   * start and played across their end, not jumped over or scrubbed into.
   * The day is read once every timed one is (allHeard).
   */
  private readonly heard = new Set<number>()
  /** Where each reading was entered, to tell playing it from landing late. */
  private readonly enteredAt = new Map<number, number>()
  /** Readings the apps' player began while the page slept: where. */
  private readonly wokeEntered = new Map<number, number>()
  /** «Continuar em»: where the reading resumed into had been entered. */
  private resumedEntry?: { stage: number; entered: number }
  /** The last place the day was at: stage() is null once its stream is gone. */
  private reached: number | "reflection" | null = null

  private allHeard(day: PlanDay): boolean {
    return day.readings.every(
      ({ episode }, index) =>
        episode.start == null || episode.end == null || this.heard.has(index),
    )
  }

  constructor() {
    // Again each new day (midnight, or back to the app): an app kept open
    // missed the day published since. reload() keeps the list meanwhile.
    let listedOn: string | undefined
    effect(() => {
      const day = this.clockDay()
      if (!this.wanted()) return
      if (listedOn !== undefined && listedOn !== day) {
        untracked(() => this.plan.reload())
      }
      listedOn = day
    })
    // The reader gone to another chapter (the book picker, a link) while a
    // reading plays: the day plays on, with a way back to that reading.
    this.router.events
      ?.pipe(filter((event) => event instanceof NavigationEnd))
      // After the navigation's other watchers (review): a reference's «Voltar
      // para …», taken down by this same navigation, mustn't still hold it off.
      .subscribe(() => queueMicrotask(() => this.offerWayBack()))
    // Where the day is, written down every POSITION_EVERY seconds heard, on
    // pause, and as the page goes: a reload, or the app closed, goes on from
    // there (it went back to the reading's start, or the day's).
    let writtenAt: number | undefined
    effect(() => {
      const day = this.active()
      const at = this.player.position()
      const playing = this.player.playing()
      // Heard once the stream plays, not on the tap: ▶ offline says playing
      // till it fails, and its 0:00 made the day «HOJE» (playtest Dec 1).
      const heard = playing && !this.player.buffering()
      untracked(() => {
        if (!day || this.player.current()?.url !== day.url) return
        if (heard && this.heardDay !== day.day) {
          this.heardDay = day.day
          writtenAt = undefined
        }
        if (
          playing &&
          writtenAt !== undefined &&
          Math.abs(at - writtenAt) < POSITION_EVERY
        )
          return
        writtenAt = at
        this.keepPosition(day.day, at)
      })
    })
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        const day = this.active()
        if (document.visibilityState !== "hidden" || !day) return
        if (this.player.current()?.url === day.url) {
          this.keepPosition(day.day, this.player.position())
        }
      })
    }
    this.keepTodayFresh()
    this.keepInStepWithOtherTabs()
    // First, so the stage below sees a last reading heard before it ends
    // the day. A reading heard: played across its end in one go, having been
    // entered near its start (⏭ and «Ouvir e ler» land on it).
    let previousAt = 0
    // The apps' player woke the page: the readings it played through while
    // the page slept are heard, one begun near its start is entered there,
    // and the jump to where it is now is no scrub to un-count them by.
    // ⏮ ⏭ from the lock screen or a headset: the card's ⏮ ⏭ through the day.
    this.player.stepped
      .pipe(takeUntilDestroyed())
      .subscribe((step) => (step > 0 ? this.skip() : this.back()))
    this.player.woke
      .pipe(takeUntilDestroyed())
      .subscribe(({ played, time }) => {
        const day = this.active()
        // Where the page last was: a reading entered by then goes on from it.
        const lastAt = previousAt
        previousAt = time
        if (!day || this.player.current()?.url !== day.url) return
        const heard = readingsHeardIn(day, played, this.enteredAt, lastAt)
        // Entered from its start only if played on unbroken to where it is
        // now: a +15 s after the start is a skip, which doesn't count (review).
        const joined = joinedStretches(day.url, played)
        day.readings.forEach(({ episode: { start } }, index) => {
          const begun = joined.find(
            (stretch) =>
              start != null &&
              stretch.from <= start + 5 &&
              stretch.to > start &&
              stretch.to >= time - 0.5,
          )
          if (begun) {
            const entered = Math.max(begun.from, start ?? 0)
            this.enteredAt.set(index, entered)
            // The stage it's in now is entered next (below): there, not here.
            this.wokeEntered.set(index, entered)
          } else if (
            start != null &&
            joined.some(
              (stretch) => stretch.from <= start + 5 && stretch.to > start,
            )
          ) {
            // Played from its start, then jumped on asleep: skipped.
            this.enteredAt.delete(index)
            this.wokeEntered.delete(index)
          }
        })
        if (!heard.length) return
        for (const index of heard) this.heard.add(index)
        this.saveProgress(
          day.day,
          [...this.heard].sort((a, b) => a - b),
        )
        // Woken in the reflection: its stage was entered before these counted.
        if (this.stage() === "reflection" && this.allHeard(day)) {
          this.markDone(day.day, true, "heard")
        }
      })
    // The day's stages, for the apps' player to retitle asleep.
    effect(() => {
      const day = this.active()
      untracked(() =>
        this.player.planSchedule.set(day ? planScheduleOf(day) : null),
      )
    })
    effect(() => {
      const day = this.active()
      const at = this.player.position()
      untracked(() => {
        const playing = !!day && this.player.current()?.url === day.url
        if (playing) {
          day.readings.forEach(({ episode: { start, end } }, index) => {
            // Scrubbed or skipped ahead within it: no longer heard from its start.
            const within =
              start != null && previousAt >= start && previousAt < (end ?? at)
            // ⏭ lands on its end exactly (the next reading's start): left too.
            if (within && at - previousAt >= 3 && at <= (end ?? at + 1)) {
              this.enteredAt.delete(index)
            }
            // Gone back to its start (−15 s, the slider): heard from there
            // on again. Only a change of stage re-entered it, so a skip
            // ahead and back left it never heard.
            if (
              start != null &&
              Math.abs(at - previousAt) >= 3 &&
              at >= start - 1 &&
              at <= start + 5
            ) {
              this.enteredAt.set(index, at)
            }
            const entered = this.enteredAt.get(index)
            const fromStart =
              entered != null && start != null && entered <= start + 5
            if (
              fromStart &&
              end != null &&
              previousAt < end &&
              at >= end &&
              at - previousAt < 3
            ) {
              this.heard.add(index)
              this.saveProgress(
                day.day,
                [...this.heard].sort((a, b) => a - b),
              )
            }
          })
        }
        previousAt = at
      })
    })
    // Per day: another day started at the same stage still takes it up.
    let last: { day: PlanDay | null; stage: number | "reflection" | null } = {
      day: null,
      stage: null,
    }
    effect(() => {
      const stage = this.stage()
      const day = this.active()
      untracked(() => {
        if (stage === last.stage && day === last.day) return
        // The same day's full copy (start()) re-adopts the reading for its
        // timings, but isn't a new entry into it: that stays where it was.
        const entering = stage !== last.stage || day?.day !== last.day?.day
        // The reading the day was at: the reader on it follows on.
        const before =
          typeof last.stage === "number"
            ? last.day?.readings[last.stage]
            : undefined
        last = { day, stage }
        if (!day || stage === null) return
        this.reached = stage
        if (stage === "reflection") {
          // Its own span, so play and pause go on from here, not a chapter's top.
          this.player.throughFrom.set(day.reflection)
          this.player.adopt({
            day: day.day,
            // An introduction is all "reflection": its own title.
            title: day.readings.length ? `Reflexão: ${day.title}` : day.title,
            url: day.url,
            start: day.reflection,
            end: day.duration,
          })
          // The full copy: its timings only, not a second entry.
          if (!entering) return
          void this.analytics.track("plan_reflection", { day: day.day })
          // Its readings all heard, not skipped; an introduction counts
          // once heard out (below).
          if (day.readings.length && this.allHeard(day)) {
            this.markDone(day.day, true, "heard")
          }
          // Followed in place, as the day's turns between readings: Back
          // leaves the day, not for its last reading under the reflection.
          if (this.following(before)) {
            if (this.router.url.split(/[?#]/)[0] !== "/mais365")
              this.backToPlan()
          } else this.offerStage()
          return
        }
        const reading = day.readings[stage]
        if (entering) {
          // Resumed where it was left: entered where it was then, so a
          // reading begun at its start still counts as heard through.
          const resumed = this.resumedEntry
          // Begun while the page slept: where the apps' player says.
          const woke = this.wokeEntered.get(stage)
          this.enteredAt.set(
            stage,
            resumed?.stage === stage
              ? resumed.entered
              : (woke ?? this.player.position()),
          )
          this.resumedEntry = undefined
          this.wokeEntered.clear()
        }
        // Named for the system's player: the chapter, not the whole day.
        this.player.adopt({ ...reading.episode, title: readingLabel(reading) })
        // Once: the full copy's re-adoption mustn't take the reader back.
        if (!entering) return
        if (this.following(before, reading)) this.turn(reading)
        else this.offerStage()
      })
    })
    // The episode over (or failed): the session with it.
    // Another stream taken up (a chapter of another day played by hand):
    // the day is left as it was, and that chapter plays as any other.
    effect(() => {
      const day = this.active()
      const current = this.player.current()
      if (day && current && current.url !== day.url) {
        untracked(() => this.release())
      }
    })
    effect(() => {
      const day = this.active()
      if (!day || this.player.current()) return
      untracked(() => {
        // Heard out: an introduction, or a day whose readings all were.
        const heardOut = this.player.position() >= day.duration - 5
        if (heardOut && (!day.readings.length || this.allHeard(day))) {
          this.markDone(day.day, true, "heard")
        }
        // Over: nothing left to go on from.
        if (heardOut) this.keepPosition(day.day, null)
        this.end()
        // Over, the player goes too: left in «Ouvir», every chapter opened
        // came with a card nobody asked for (review). Not on a failure,
        // whose card stays to retry.
        if (heardOut) this.player.mode.set("scroll")
      })
    })
  }

  /** `today` follows the clock: midnight's timer, and the app coming back. */
  private keepTodayFresh(): void {
    if (typeof window === "undefined" || typeof document === "undefined") return
    const refresh = () => this.clockDay.set(localDay(new Date()))
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh()
    }
    let timer: ReturnType<typeof setTimeout>
    const arm = () => {
      const now = new Date()
      const midnight = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
      )
      timer = setTimeout(() => {
        refresh()
        arm()
      }, midnight.getTime() - now.getTime())
    }
    arm()
    document.addEventListener("visibilitychange", onVisible)
    window.addEventListener("focus", refresh)
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", onVisible)
      window.removeEventListener("focus", refresh)
    })
  }

  /**
   * What another tab reads, taken up here: each writes all it holds, so a
   * tab left open wrote its own days over those read in the other.
   */
  private keepInStepWithOtherTabs(): void {
    if (typeof window === "undefined") return
    const onStorage = ({ key }: StorageEvent) => {
      // null: storage cleared.
      if (key === null || key === DONE_KEY) this.done.set(this.storedDone())
      if (key === null || key === DONE_ON_KEY) {
        this.doneOn.set(this.storedDoneOn())
      }
      if (key === null || key === POSITION_KEY) {
        this.leftAt.set(this.storedPosition())
      }
      if (key === null || key === PROGRESS_KEY) {
        this.progress.set(this.storedProgress())
      }
      if (key === null || key === CELEBRATED_KEY) {
        this.celebrated.set(this.storedCelebrated())
      }
    }
    window.addEventListener("storage", onStorage)
    inject(DestroyRef).onDestroy(() =>
      window.removeEventListener("storage", onStorage),
    )
  }

  /**
   * The episode's intro under way, before its first reading (from «Ouvir e
   * ler»): where that reading starts. Heard on the plan's page, as the
   * reflection.
   */
  readonly introUntil = computed(() => {
    const day = this.active()
    if (!day || this.stage() !== null) return null
    const start = day.readings.find((r) => r.episode.start != null)?.episode
      .start
    return start && this.player.current()?.url === day.url ? start : null
  })

  /** The readings of `day` heard through, this time or an earlier one. */
  heardOf(day: PlanDay): number[] {
    return this.progress()[day.day] ?? []
  }

  /**
   * Where «Continuar» takes `day`: its first timed reading not yet heard;
   * null with none heard, all heard, or the day read.
   */
  resumeAt(day: PlanDay): { at: number; seconds?: number } | null {
    if (this.done().includes(day.day)) return null
    // Left mid-way: there, to the second, in the reading it was in.
    const left = this.leftAt()[day.day]
    if (left && left.at >= 5) {
      // Before any timed reading (in the intro): the first timed one, as
      // stage and introUntil read the day (review: an untimed first reading).
      const firstTimed = Math.max(
        0,
        day.readings.findIndex(({ episode }) => episode.start != null),
      )
      const at = day.readings.reduce(
        (found, { episode: { start } }, index) =>
          start != null && start <= left.at ? index : found,
        firstTimed,
      )
      return { at, seconds: left.at }
    }
    const heard = this.heardOf(day)
    if (!heard.length) return null
    const at = day.readings.findIndex(
      ({ episode }, index) => episode.start != null && !heard.includes(index),
    )
    return at < 0 ? null : { at }
  }

  /** «Recomeçar»: what was heard of `day` forgotten, from its intro. */
  restart(day: PlanDay): Promise<void> {
    this.saveProgress(day.day, null)
    this.keepPosition(day.day, null)
    return this.start(day, 0, "plan", true)
  }

  private saveProgress(day: number, heard: number[] | null): void {
    const { [day]: _, ...others } = this.progress()
    this.progress.set(heard ? { ...others, [day]: heard } : others)
    try {
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(this.progress()))
    } catch {
      // Not kept: until the app closes.
    }
  }

  /** Where `day` was left; null forgets it (read, restarted, heard out). */
  /**
   * The day that has played this session: a day that never did (offline, the
   * stream failing) isn't one begun, by any writer (blind tests: «HOJE»).
   */
  private heardDay?: number

  private keepPosition(day: number, at: number | null): void {
    if (at !== null && this.heardDay !== day) return
    // A day read needs none: it isn't continued.
    const stage = this.stage()
    const entered =
      typeof stage === "number" ? this.enteredAt.get(stage) : undefined
    const value: LeftAt | null =
      at === null || this.done().includes(day)
        ? null
        : { day, at, ...(entered !== undefined && { entered }) }
    if (value === null && !this.leftAt()[day]) return
    // Each day keeps its own; days read since (another tab) drop theirs.
    const kept = Object.values(this.leftAt()).filter(
      (left) => left.day !== day && !this.done().includes(left.day),
    )
    if (value) kept.push(value)
    this.leftAt.set(Object.fromEntries(kept.map((left) => [left.day, left])))
    try {
      if (kept.length) {
        localStorage.setItem(POSITION_KEY, JSON.stringify(this.leftAt()))
      } else localStorage.removeItem(POSITION_KEY)
    } catch {
      // Not kept: until the app closes.
    }
  }

  private storedPosition(): Record<number, LeftAt> {
    const leftAt = (stored: unknown): LeftAt | null => {
      const { day, at, entered } = (stored ?? {}) as {
        day?: unknown
        at?: unknown
        entered?: unknown
      }
      if (typeof day !== "number" || typeof at !== "number") return null
      return typeof entered === "number" ? { day, at, entered } : { day, at }
    }
    try {
      const stored: unknown = JSON.parse(
        localStorage.getItem(POSITION_KEY) ?? "{}",
      )
      if (!stored || typeof stored !== "object") return {}
      // Kept by one day only before: { day, at }.
      const values =
        typeof (stored as { day?: unknown }).day === "number"
          ? [stored]
          : Object.values(stored)
      return Object.fromEntries(
        values.flatMap((value) => {
          const left = leftAt(value)
          return left ? [[left.day, left]] : []
        }),
      )
    } catch {
      return {}
    }
  }

  private storedProgress(): Record<number, number[]> {
    const indices = (heard: unknown): heard is number[] =>
      Array.isArray(heard) && heard.every((index) => Number.isInteger(index))
    try {
      const stored: unknown = JSON.parse(
        localStorage.getItem(PROGRESS_KEY) ?? "{}",
      )
      if (!stored || typeof stored !== "object") return {}
      // Kept by one day only before: { day, heard }.
      const { day, heard } = stored as { day?: unknown; heard?: unknown }
      if (typeof day === "number") return indices(heard) ? { [day]: heard } : {}
      return Object.fromEntries(
        Object.entries(stored).filter(
          ([key, value]) => Number.isFinite(Number(key)) && indices(value),
        ),
      )
    } catch {
      return {}
    }
  }

  /** The day being played through is this one (a light or a full copy of it). */
  isActive(day: PlanDay | undefined): boolean {
    return !!day && this.active()?.day === day.day
  }

  /**
   * Plays a day through: its first reading, and on from there. It starts at
   * once, within the tap (Safari refuses a play() a network wait away), then
   * takes the day's full copy for the verse timings read-along follows: the
   * stage effect adopts the reading again with them. Without it (offline,
   * say) it plays all the same.
   */
  async start(
    listed: PlanDay,
    at = 0,
    from: "plan" | "episode" = "plan",
    /** The episode's own opening first, the podcast's welcome, with a way past it. */
    intro = false,
    /** Where in the episode, to the second («Continuar em 7:06»). */
    seconds?: number,
  ): Promise<void> {
    this.begin(listed, at, intro && at === 0, seconds)
    // From the plan's page, or joined from a chapter's ⏮ ⏭ (at its first
    // reading too: from its second, ⏮ lands there).
    void this.analytics.track("plan_day_start", {
      day: listed.day,
      at,
      from,
    })
    const full = await firstValueFrom(
      this.http.get<PlanDay>(`${apiBaseUrl}/mais365/${listed.day}`),
    ).catch(() => null)
    if (full && this.active()?.day === listed.day) this.active.set(full)
  }

  /** Starts `day` at its reading `at` (its first, or one stepped to by ⏮ ⏭). */
  private begin(day: PlanDay, at = 0, intro = false, seconds?: number): void {
    // What was heard of it before counts on: the day is read once all is.
    this.heard.clear()
    for (const index of this.heardOf(day)) this.heard.add(index)
    // All heard yet not read: unmarked since. From the top it's a new pass.
    if (
      seconds === undefined &&
      !this.done().includes(day.day) &&
      this.allHeard(day)
    ) {
      this.heard.clear()
      this.saveProgress(day.day, null)
    }
    this.enteredAt.clear()
    // A wake's entry is the day it woke in: another day's first reading
    // entered there wasn't heard from its start (review).
    this.wokeEntered.clear()
    // A day before's reading isn't this one's: a reader on it chose it.
    this.opened = null
    const left = this.leftAt()[day.day]
    this.resumedEntry =
      seconds !== undefined && left?.entered !== undefined
        ? { stage: at, entered: left.entered }
        : undefined
    // The day before's stage would stand for this one's if it never plays.
    this.reached = null
    this.player.playThrough(true)
    this.player.throughFrom.set(0)
    this.player.mode.set("audio")
    // The card the first time, then as the reader last left it (owner).
    this.player.openCollapsed()
    // On the days' list the mini bar, as Apple Music and Material do on a
    // browsing page: the card is a tap or a drag up away, not kept.
    if (this.player.onPlanPage()) this.player.collapsed.set(true)
    const first = day.readings[at] ?? day.readings[0]
    if (!first) {
      // An introduction: played whole, here, from its top even if left
      // further on («Terminar», then «Ouvir»).
      const whole = {
        day: day.day,
        title: day.title,
        url: day.url,
        start: null,
        end: null,
      }
      if (this.player.isCurrent(whole)) this.player.seek(seconds ?? 0)
      else this.player.position.set(seconds ?? 0)
      this.active.set(day)
      if (!this.player.isCurrent(whole) || !this.player.playing()) {
        this.player.toggle(whole)
      }
      this.seekLeftAt(seconds)
      return
    }
    // Left in the episode's intro, before its first timed reading: back in it
    // (review: an untimed first reading opened the reader over the intro).
    const firstTimed = day.readings.find(
      (r) => r.episode.start != null,
    )?.episode
    if (
      seconds !== undefined &&
      firstTimed?.start != null &&
      seconds < firstTimed.start
    ) {
      intro = true
    }
    // From its first reading, even with that reading paused further on; or
    // from the episode's start, its intro before that reading; or where it
    // was left.
    const from = seconds ?? (intro ? 0 : (first.episode.start ?? 0))
    // The intro: the first reading's stream from the episode's start, taken
    // as that reading once it begins (stage).
    // Up to that reading, and named as what it is (not the API's "Dia 7 -
    // …", which the card's caption would say twice), for its time left too.
    const episode = intro
      ? {
          ...first.episode,
          start: 0,
          end: first.episode.start,
          title: "Introdução",
        }
      : first.episode
    // Either entry left in the player (the intro's, after «Terminar»): from
    // the top, not where it stopped.
    if (
      this.player.isCurrent(first.episode) ||
      this.player.isCurrent(episode)
    ) {
      this.player.seek(from)
    } else {
      this.player.position.set(from)
    }
    this.active.set(day)
    // The intro stays on the plan's page; its reading opens once it begins.
    // Left in the reflection: that plays on the plan's page too.
    const inReflection = seconds !== undefined && seconds >= day.reflection
    if (!intro && !inReflection) this.open(first)
    if (!this.player.isCurrent(episode) || !this.player.playing()) {
      this.player.toggle(episode)
    }
    this.seekLeftAt(seconds)
  }

  /**
   * «Continuar em 7:06»: there, once playing. toggle() loads a stream not
   * held at the reading's start (its #t=), over any place set before it.
   */
  private seekLeftAt(seconds: number | undefined): void {
    if (seconds !== undefined) this.player.seekLoading(seconds)
  }

  /**
   * In the reflection, past the closing prayer's start: the Magnificat, a
   * section of its own (owner), its own title and slider.
   */
  readonly inPrayer = computed(() => {
    const prayer = this.active()?.prayer
    return (
      this.stage() === "reflection" &&
      prayer != null &&
      this.player.position() >= prayer
    )
  })

  /** What follows the reading being heard: the next one, the reflection, then the prayer. */
  readonly next = computed((): PlanReading | "reflection" | "prayer" | null => {
    const day = this.active()
    const stage = this.stage()
    if (!day) return null
    if (stage === "reflection") {
      return day.prayer != null && !this.inPrayer() ? "prayer" : null
    }
    const at = stage ?? -1
    return (
      day.readings.find((r, i) => i > at && r.episode.start != null) ??
      "reflection"
    )
  })

  /**
   * The day ⏭ goes on to from a day with no readings (Dia 0, a special): it
   * has no reading to skip to, and the button was dead there.
   */
  readonly dayAfter = computed((): PlanDay | null => {
    const day = this.active()
    if (!day || day.readings.length || this.next()) return null
    const days = this.days() ?? []
    const at = days.findIndex(({ day: n }) => n === day.day)
    return at < 0 ? null : (days[at + 1] ?? null)
  })

  /** The reading before: the day's previous one, or from the reflection its last. */
  readonly previous = computed((): PlanReading | null => {
    const day = this.active()
    const stage = this.stage()
    if (!day || stage === null || !day.readings.length) return null
    const before = stage === "reflection" ? day.readings.length : stage
    // The nearest one with timings: one without can't be sought.
    const timed = day.readings
      .slice(0, before)
      .filter((r) => r.episode.start != null)
    return timed.at(-1) ?? null
  })

  /** Back to the start of the day's previous reading; from the prayer, to the reflection. */
  back(): void {
    const day = this.active()
    if (day && this.inPrayer()) {
      this.player.seek(day.reflection)
      return
    }
    const previous = this.previous()
    if (!previous) return
    this.stepped = true
    // ⏮ is the one way from the reflection back into its readings.
    this.player.throughFrom.set(0)
    this.player.seek(previous.episode.start ?? 0)
  }

  /** Skips the rest of the reading being heard. */
  skip(): void {
    const day = this.active()
    const next = this.next()
    if (day && !next) {
      const after = this.dayAfter()
      if (after) {
        // The page's address says the day on: Back from its reflection reopened
        // the one before (review). Not under a sheet, whose entry it isn't.
        if (
          this.router.url.split(/[?#]/)[0] === "/mais365" &&
          !isPanelEntry(this.location.getState())
        )
          this.location.replaceState("/mais365", `dia=${after.day}`)
        void this.start(after, 0, "plan", true)
      }
      return
    }
    if (!day || !next) return
    // Not into the prayer: still the reflection, no stage turns to follow it (review).
    this.stepped = next !== "prayer"
    this.player.seek(
      next === "reflection"
        ? day.reflection
        : next === "prayer"
          ? (day.prayer ?? day.duration)
          : (next.episode.start ?? 0),
    )
  }

  /** Pauses or resumes the day where it is (its reflection, say). */
  toggle(): void {
    const current = this.player.current()
    if (current) this.player.toggle(current)
  }

  /** Ends the session (the reflection skipped, or the episode over). */
  end(): void {
    // A ⏮ ⏭ not yet followed is the day's, not the next one's.
    this.stepped = false
    const day = this.active()
    // Ended before its reflection: where the listener left it.
    const stage = this.stage() ?? this.reached
    if (day && stage !== "reflection") {
      void this.analytics.track("plan_day_end", { day: day.day, stage })
    }
    // «Terminar» mid-way: «Continuar» goes on from this second. An
    // introduction ended in its last 5 s is heard, as if it ran out (review:
    // the heard-out effect finds the day already let go).
    if (day && this.player.current()?.url === day.url) {
      const heardOut =
        !day.readings.length && this.player.position() >= day.duration - 5
      if (heardOut) this.markDone(day.day, true, "heard")
      this.keepPosition(day.day, heardOut ? null : this.player.position())
    }
    // Let go: the system's player can't resume a day ended.
    this.player.stop()
    this.release()
  }

  /** Lets the player go back to chapters, playing or not. */
  private release(): void {
    this.stepped = false
    // Its way back from a reading opened on the card leads nowhere now.
    this.toast.dismissReturnToPlan()
    this.active.set(null)
    this.reached = null
    this.player.playThrough(false)
    this.player.throughFrom.set(0)
  }

  /** `how`: heard through (its readings, or an introduction), or by hand. */
  markDone(
    day: number,
    done: boolean,
    how: "heard" | "marked" = "marked",
  ): void {
    const wasDone = this.done().includes(day)
    if (wasDone !== done) {
      void this.analytics.track("plan_day_done", {
        day,
        how: done ? how : "unmarked",
      })
    }
    const days = this.done().filter((d) => d !== day)
    this.done.set(done ? [...days, day] : days)
    if (done) this.keepPosition(day, null)
    // The day it was first read keeps its date, even unmarked: marked again,
    // it isn't read anew. Heard through after an unmarking, it was read now.
    if (done && (!this.doneOn()[day] || (how === "heard" && !wasDone))) {
      this.doneOn.set({ ...this.doneOn(), [day]: localDay(new Date()) })
    }
    try {
      localStorage.setItem(DONE_KEY, JSON.stringify(this.done()))
      localStorage.setItem(DONE_ON_KEY, JSON.stringify(this.doneOn()))
    } catch {
      // Not kept: done until the app closes.
    }
  }

  private storedCelebrated(): string[] {
    try {
      const stored: unknown = JSON.parse(
        localStorage.getItem(CELEBRATED_KEY) ?? "[]",
      )
      return Array.isArray(stored)
        ? stored.filter((key): key is string => typeof key === "string")
        : []
    } catch {
      return []
    }
  }

  private storedDoneOn(): Record<number, string> {
    try {
      const stored: unknown = JSON.parse(
        localStorage.getItem(DONE_ON_KEY) ?? "{}",
      )
      if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
        return {}
      }
      return Object.fromEntries(
        Object.entries(stored).filter(
          ([day, date]) =>
            Number.isFinite(Number(day)) &&
            typeof date === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(date),
        ),
      )
    } catch {
      return {}
    }
  }

  private storedDone(): number[] {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(DONE_KEY) ?? "[]")
      return Array.isArray(stored)
        ? stored.filter((day): day is number => Number.isFinite(day))
        : []
    } catch {
      return []
    }
  }
}
