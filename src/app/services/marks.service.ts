import { isPlatformBrowser } from "@angular/common"
import {
  computed,
  DestroyRef,
  Injectable,
  inject,
  PLATFORM_ID,
  signal,
} from "@angular/core"
import { foldText, indexOfWord, searchWords } from "../utils/text-search"
import { AnalyticsService } from "./analytics.service"
import { DatabaseService } from "./database.service"
import { NativeChromeService } from "./native-chrome.service"

/** Query parameters that open a passage: verseStart, and verseEnd for a range. */
export interface VerseLink {
  verseStart: string | number
  verseEnd?: string | number
}

/** How a list names and opens what was marked, written when it was. */
export interface Citation {
  /** "Mateus 5,3-5", as the text cites it. */
  label: string
  link: VerseLink
}

/** The reader's own note on a verse, or on a range that starts there. */
export interface Note {
  text: string
  /** The reader's own heading for it; absent when none (MAX_TITLE at most). */
  title?: string
  /** The range's last verse, as stored; absent for one verse. */
  to?: number
  /** The range, for «As minhas notas». */
  cite: Citation
  updated: number
}

/**
 * What the reader marked on a verse, by the verse as stored (Verse.number,
 * not as printed: Ester's additions number apart): its highlight, its note,
 * or both. A record with neither goes.
 */
export interface Mark {
  bookId: string
  chapter: number
  verse: number
  color?: MarkColorId
  /**
   * When the colour was given or taken away: the undo's clock, the list's,
   * and which side wins when two copies merge. Kept after «Sem cor», so an
   * older copy doesn't bring the colour back.
   */
  updated?: number
  /** The verses coloured together, for «As minhas notas». */
  colorCite?: Citation
  note?: Note
  /** When the note was taken away, so an older copy doesn't restore it. */
  noteCleared?: number
}

export type MarkColorId = "yellow" | "blue" | "orange" | "purple"

/**
 * The highlight colours: four a colour-blind reader tells apart (no red
 * against green), each with an underline style of its own, which forced
 * colours and greyscale keep (verse.component.css).
 */
export const MARK_COLORS: readonly {
  id: MarkColorId
  name: string
  /** The swatch in the menus, the light theme's tint at full strength. */
  swatch: string
}[] = [
  { id: "yellow", name: "Amarelo", swatch: "#f2c200" },
  { id: "blue", name: "Azul", swatch: "#3d8bfd" },
  { id: "orange", name: "Laranja", swatch: "#f08c00" },
  { id: "purple", name: "Roxo", swatch: "#9c6ade" },
]

/** The longest note kept: a longer one is cut when written. */
export const MAX_NOTE = 20_000
/** Said by the editors once a note is that long: the field takes no more. */
export const NOTE_FULL =
  "Chegou ao limite de 20\u00a0000 caracteres: não cabe mais texto nesta nota."
/** The longest title kept: a longer one is cut when written. */
export const MAX_TITLE = 120

const key = (bookId: string, chapter: number, verse: number) =>
  `${bookId} ${chapter} ${verse}`
export const markKey = (m: Pick<Mark, "bookId" | "chapter" | "verse">) =>
  key(m.bookId, m.chapter, m.verse)

/** What a setColor changed: the verses, their marks before and after. */
export interface MarkChange {
  keys: string[]
  before: Mark[]
  after: Mark[]
}

/** Tells the other tabs that the marks stored changed. */
export const MARKS_CHANNEL = "offline-bible-marks"

/** The colour fields of a mark, which setColor and undo change, and only they. */
type Colour = Pick<Mark, "color" | "updated" | "colorCite">

/** A mark with its colour replaced; taken away, the time it went stays. */
function withColour(mark: Mark, colour: Colour): Mark | null {
  const { color: _c, updated: _u, colorCite: _cc, ...rest } = mark
  const next: Mark = colour.color
    ? { ...rest, ...colour }
    : { ...rest, ...(colour.updated ? { updated: colour.updated } : {}) }
  return kept(next) ? next : null
}

/** A time after `existing`, so an edit or deletion beats what it replaces. */
const later = (existing = 0) => Math.max(Date.now(), existing + 1)

/** Whether a record still says something: a colour, a note, or that one went. */
function kept(mark: Mark): boolean {
  return !!(mark.color || mark.note || mark.updated || mark.noteCleared)
}

/** When the note was last written or taken away. */
export const noteTime = (m: Mark | undefined) =>
  m?.note?.updated ?? m?.noteCleared ?? 0

/** Whether `mine` has a colour or a note, or that one went, newer than `theirs`. */
export function hasNewer(
  mine: readonly Mark[],
  theirs: readonly Mark[],
): boolean {
  const other = new Map(theirs.map((m) => [markKey(m), m]))
  return mine.some((m) => {
    const o = other.get(markKey(m))
    if (!o) return true
    return (m.updated ?? 0) > (o.updated ?? 0) || noteTime(m) > noteTime(o)
  })
}

/** A mark as text whatever the order its fields were written in. */
export const canonical = (mark: unknown): string =>
  JSON.stringify(mark, (_key, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : value,
  )

/**
 * Two sets of marks as one: per verse, the newer colour and the newer note
 * (each by its own clock), a removal included, so a deletion survives an
 * older copy and a newer edit beats an older deletion. A tie keeps `mine`.
 */
export function mergeMarks(
  mine: readonly Mark[],
  theirs: readonly Mark[],
): Mark[] {
  const merged = new Map(mine.map((m) => [markKey(m), m]))
  for (const other of theirs) {
    const k = markKey(other)
    const own = merged.get(k)
    if (!own) {
      merged.set(k, other)
      continue
    }
    const colour = (other.updated ?? 0) > (own.updated ?? 0) ? other : own
    const note = noteTime(other) > noteTime(own) ? other : own
    const next: Mark = {
      bookId: own.bookId,
      chapter: own.chapter,
      verse: own.verse,
      ...(colour.color ? { color: colour.color } : {}),
      ...(colour.updated ? { updated: colour.updated } : {}),
      ...(colour.colorCite ? { colorCite: colour.colorCite } : {}),
      ...(note.note ? { note: note.note } : {}),
      ...(!note.note && note.noteCleared
        ? { noteCleared: note.noteCleared }
        : {}),
    }
    merged.set(k, next)
  }
  return [...merged.values()]
}

/**
 * A copy the reader restores: what it has comes back, even deleted here
 * since (unlike a sync, where a deletion holds); a newer colour or note here
 * stays. Deletions in the copy are passed over: restoring never takes
 * anything away. What comes back is stamped just past its deletion, so the
 * next sync doesn't delete it again.
 */
export function restoreMarks(
  mine: readonly Mark[],
  copy: readonly Mark[],
): Mark[] {
  const own = new Map(mine.map((m) => [markKey(m), m]))
  const back = copy
    .map((theirs): Mark => {
      const here = own.get(markKey(theirs))
      const { bookId, chapter, verse, color, updated = 0, colorCite } = theirs
      return {
        bookId,
        chapter,
        verse,
        ...(color && {
          color,
          updated: here?.color
            ? updated
            : Math.max(updated, (here?.updated ?? -1) + 1),
          ...(colorCite && { colorCite }),
        }),
        ...(theirs.note && {
          note: {
            ...theirs.note,
            updated: here?.note
              ? theirs.note.updated
              : Math.max(theirs.note.updated, noteTime(here) + 1),
          },
        }),
      }
    })
    .filter((m) => m.color || m.note)
  return mergeMarks(mine, back)
}

/** Whether `text` has `part` in it as whole words: «café» does not hold «fé». */
function holds(text: string, part: string): boolean {
  const word = String.raw`\p{L}\p{N}\p{M}`
  const literal = part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return (
    !part ||
    new RegExp(`(?:^|[^${word}])${literal}(?![${word}])`, "u").test(text)
  )
}

/**
 * A newer note in a copy would replace the one here without a word: both are
 * kept, the newer first, or the one that holds the other. A different title
 * here goes above its text; the same text with a new title is only renamed.
 * Whatever keeps something the copy's note lacks is stamped past it, so a sync
 * of that note doesn't take it away and restoring the same copy again changes
 * nothing. Too long for one note, the one here stays, and the verse is added
 * to `leftOut`.
 */
function keepBothNotes(
  here: ReadonlyMap<string, Mark>,
  copy: readonly Mark[],
  at: number,
  leftOut?: Set<string>,
): Mark[] {
  return copy.map((theirs) => {
    const mine = here.get(markKey(theirs))?.note
    const note = theirs.note
    if (!mine || !note || note.updated <= mine.updated) return theirs
    const title = note.title ?? mine.title
    const renamed = note.text === mine.text
    const own =
      mine.title && mine.title !== title && !renamed
        ? `${mine.title}\n${mine.text}`
        : mine.text
    const text = holds(note.text, own)
      ? note.text
      : holds(mine.text, note.text)
        ? own
        : `${note.text}\n\n${own}`
    // Both start at the same verse: the range is the one that reaches further.
    const wider =
      (mine.to ?? theirs.verse) > (note.to ?? theirs.verse) ? mine : note
    if (text === note.text && title === note.title && wider === note) {
      return theirs
    }
    if (text.length > MAX_NOTE) {
      leftOut?.add(markKey(theirs))
      return { ...theirs, note: undefined }
    }
    const updated = Math.max(at, note.updated + 1)
    return {
      ...theirs,
      note: { ...wider, ...(title && { title }), text, updated },
    }
  })
}

/** localStorage keys of the departure journal: one per page and verse. */
const DRAFT_PREFIX = "offline-bible-note-draft:"

/**
 * A note whose write may not outlive the page. IndexedDB's read-then-write
 * needs the page alive for a turn of the event loop, which a reload or a
 * closing tab does not give: this is written synchronously instead, and
 * applied on the next load (MarksService.applyDrafts). A journal, not a store.
 * An empty text is a deletion still to be done.
 */
interface Draft {
  bookId: string
  chapter: number
  verse: number
  to?: number
  cite: Citation
  title?: string
  text: string
  /** When it was typed: it wins only over a note stored before this. */
  typed: number
}

/** A draft read back, or null for anything that is not one. */
function parseDraft(raw: string | null): Draft | null {
  try {
    const d = JSON.parse(raw ?? "")
    const ok =
      typeof d?.bookId === "string" &&
      Number.isInteger(d.chapter) &&
      Number.isInteger(d.verse) &&
      typeof d.text === "string" &&
      d.text.length <= MAX_NOTE &&
      typeof d.typed === "number" &&
      typeof d.cite?.label === "string" &&
      d.cite.link &&
      (d.to === undefined || Number.isInteger(d.to)) &&
      (d.title === undefined || typeof d.title === "string")
    return ok ? (d as Draft) : null
  } catch {
    return null
  }
}

/**
 * The marks left of the runs that `chosen` takes verses out of, each cited
 * again for the verses that stay together.
 */
function runsLeft(
  marks: readonly Mark[],
  chosen: ReadonlySet<string>,
  cite: (verses: number[]) => Citation | undefined,
): Mark[] {
  const run = (m: Mark) =>
    m.color && m.colorCite
      ? `${m.bookId} ${m.chapter} ${m.color} ${m.colorCite.label}`
      : undefined
  const cut = new Set(marks.filter((m) => chosen.has(markKey(m))).map(run))
  cut.delete(undefined)
  const left = new Map<string, Mark[]>()
  for (const mark of marks) {
    const id = run(mark)
    if (!id || !cut.has(id) || chosen.has(markKey(mark))) continue
    left.set(id, [...(left.get(id) ?? []), mark])
  }
  return [...left.values()].flatMap((verses) => {
    const colorCite = cite(verses.map((m) => m.verse))
    return colorCite
      ? verses.map((m) => ({ ...m, colorCite, updated: later(m.updated) }))
      : []
  })
}

/**
 * The verses' highlights and notes, kept in IndexedDB on this device only.
 * Loaded whole: a reader's few hundred marks are a small list.
 */
@Injectable({ providedIn: "root" })
export class MarksService {
  private readonly db = inject(DatabaseService)
  private readonly analytics = inject(AnalyticsService)
  /** Verses the reader wrote a note on, or took one from, not yet counted. */
  private readonly touched = new Set<string>()
  private readonly marks = signal<readonly Mark[]>([])
  private readonly byVerse = computed(
    () =>
      new Map(this.marks().map((m) => [key(m.bookId, m.chapter, m.verse), m])),
  )
  private saving: Promise<unknown> = Promise.resolve()
  /** The verses a note was written on in this visit. */
  private readonly typed = new Set<string>()
  private readonly isLoaded = signal(false)
  private readonly isUnsaved = signal(false)

  /**
   * Whether the stored marks have been read. Until then notes read as absent:
   * an editor shows its field only once this is true.
   */
  readonly loaded = this.isLoaded.asReadonly()

  /**
   * True once a save was kept for this visit only (no IndexedDB, or the write
   * failed): a page can warn the reader that it will be lost.
   */
  readonly unsaved = this.isUnsaved.asReadonly()

  /**
   * When «Restaurar» brought back each verse's colour and note, for a
   * deletion that iCloud delivers after it (merge).
   * shortcut: this visit only; store it if first downloads outlast a visit.
   */
  private readonly restored = new Map<
    string,
    { color?: number; note?: number }
  >()

  private channel?: BroadcastChannel
  /** Names this page's drafts, so two tabs leave one each, not one between them. */
  private readonly pageId = Math.random().toString(36).slice(2)
  /** Notes handed to a write that has not been confirmed, by verse. */
  private readonly unconfirmed = new Map<string, Draft>()
  private leaving = false
  private readonly app = inject(NativeChromeService).enabled

  constructor() {
    // Not while prerendering: no IndexedDB, no reader's marks, and an open
    // channel would keep Node running.
    if (!isPlatformBrowser(inject(PLATFORM_ID))) {
      this.isLoaded.set(true)
      return
    }
    this.saving = this.load().then(() => {
      this.applyDrafts()
    })
    // The page is going (a reload, a closing tab) or hidden: whatever has not
    // been confirmed is journaled now, in this turn.
    const leave = () => {
      this.leaving = true
      for (const [k, draft] of this.unconfirmed) this.journal(k, draft)
    }
    const stay = () => {
      this.leaving = false
    }
    const onVisibility = () =>
      document.visibilityState === "hidden" ? leave() : stay()
    window.addEventListener("pagehide", leave)
    window.addEventListener("pageshow", stay)
    document.addEventListener("visibilitychange", onVisibility)
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener("pagehide", leave)
      window.removeEventListener("pageshow", stay)
      document.removeEventListener("visibilitychange", onVisibility)
    })
    if (typeof BroadcastChannel === "undefined") return
    const channel = new BroadcastChannel(MARKS_CHANNEL)
    this.channel = channel
    // Another tab changed the marks: show what is stored now.
    channel.onmessage = () => {
      this.saving = this.saving.catch(() => {}).then(() => this.load())
    }
    inject(DestroyRef).onDestroy(() => channel.close())
  }

  private journal(verseKey: string, draft: Draft): void {
    try {
      localStorage.setItem(
        `${DRAFT_PREFIX}${this.pageId}:${verseKey}`,
        JSON.stringify(draft),
      )
    } catch {
      // No storage (a private window, a full disk): the write is all there is.
    }
  }

  private unjournal(verseKey: string): void {
    try {
      localStorage.removeItem(`${DRAFT_PREFIX}${this.pageId}:${verseKey}`)
    } catch {}
  }

  /**
   * Drafts left by pages that went before the write finished (this page's
   * own are never here: its id is new): each goes through setNote if it is
   * newer than the note stored, and is removed. Unreadable ones are removed.
   * A write that fails leaves its draft for the next load.
   */
  private applyDrafts(): void {
    const keys: string[] = []
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)
        if (k?.startsWith(DRAFT_PREFIX)) keys.push(k)
      }
    } catch {
      return
    }
    // Oldest first: of two drafts for one verse, the last typed is written last.
    const drafts = keys
      .map((k) => {
        let draft: Draft | null = null
        try {
          draft = parseDraft(localStorage.getItem(k))
        } catch {}
        return { k, draft }
      })
      .sort((a, b) => (a.draft?.typed ?? 0) - (b.draft?.typed ?? 0))
    for (const { k, draft } of drafts) {
      const done = () => {
        try {
          localStorage.removeItem(k)
        } catch {}
      }
      if (!draft) {
        done()
        continue
      }
      const { bookId, chapter, verse, text, cite, to, title, typed } = draft
      const had = this.marks().find(
        (m) =>
          m.bookId === bookId && m.chapter === chapter && m.verse === verse,
      )
      if (noteTime(had) >= typed) {
        done()
        continue
      }
      // Unread marks would take the deletion for «nothing there»: next time.
      if (!text.trim() && !this.isLoaded()) continue
      const from = { bookId, chapterNumber: chapter, number: verse } as Verse
      this.setNote(from, text, cite, to, title, typed).then(done, () => {})
    }
  }

  private async load(): Promise<void> {
    try {
      const stored = await this.db.getAll<Mark>("marks")
      // Marks kept for this visit only are not in the store: a message from
      // another tab must not replace them.
      this.marks.set(
        this.isUnsaved() ? mergeMarks(stored, this.marks()) : stored,
      )
      this.isLoaded.set(true)
    } catch (error) {
      console.error("Failed to load the verses' marks:", error)
    }
  }

  /** The verse's highlight colour, if it has one. */
  colorOf(verse: Pick<Verse, "bookId" | "chapterNumber" | "number">) {
    return this.byVerse().get(
      key(verse.bookId, verse.chapterNumber, verse.number),
    )?.color
  }

  /** Everything marked, for «As minhas notas». */
  readonly all = this.marks.asReadonly()

  /** The colour given last, or yellow: for a highlight with no menu of them. */
  lastColor(): MarkColorId {
    let last: Mark | undefined
    for (const mark of this.marks()) {
      if (mark.color && (mark.updated ?? 0) > (last?.updated ?? -1)) last = mark
    }
    return last?.color ?? "yellow"
  }

  /** The note that starts at this verse, if any. */
  noteOf(verse: Pick<Verse, "bookId" | "chapterNumber" | "number">) {
    return this.byVerse().get(
      key(verse.bookId, verse.chapterNumber, verse.number),
    )?.note
  }

  /** The notes of one chapter, in verse order (deletion records left out). */
  notesIn(bookId: string, chapter: number): Mark[] {
    return this.marks()
      .filter((m) => m.note && m.bookId === bookId && m.chapter === chapter)
      .sort((a, b) => a.verse - b.verse)
  }

  /**
   * The notes whose text, title or citation has every word of `query` (case
   * and accents ignored, as the Bible's search), newest first.
   */
  searchNotes(query: string): Mark[] {
    const words = searchWords(query, true)
    if (!words.length) return []
    return this.marks()
      .filter((m) => {
        if (!m.note) return false
        const folded = foldText(
          `${m.note.title ?? ""} ${m.note.text} ${m.note.cite.label}`,
        )
        return words.every((w) => indexOfWord(folded, w) >= 0)
      })
      .sort((a, b) => (b.note?.updated ?? 0) - (a.note?.updated ?? 0))
  }

  /**
   * Highlights the verses in `color`, or takes their highlight away (null).
   * Only the colour: a verse's note stays. One already in that colour, and
   * cited the same, keeps its time, so an undo still offered for it works; a
   * new citation is stamped, or a merge would keep the other device's old one. Resolves to what
   * changed, for an undo.
   *
   * `citeRest` cites the verses of a run that is cut (4 out of 3-5) and keep
   * their colour: they were still listed as the whole run, 4 included.
   */
  setColor(
    verses: readonly Verse[],
    color: MarkColorId | null,
    cite?: Citation,
    citeRest?: (verses: number[]) => Citation | undefined,
  ): Promise<MarkChange> {
    const keys = verses.map((v) => key(v.bookId, v.chapterNumber, v.number))
    const chosen = new Set(keys)
    // What they had, read in the queued save from the marks as stored: a
    // save still pending (or the first load) isn't in the signal yet, and
    // the undo restored the wrong colours or wasn't offered.
    let before: Mark[] = []
    let after: Mark[] = []
    let rest: Mark[] = []
    return this.save((marks) => {
      const now = new Map(marks.map((m) => [markKey(m), m]))
      before = marks.filter((m) => chosen.has(markKey(m)))
      // The colour they all have already: cited anew, part of a run would be
      // listed apart from the rest of it.
      if (color && keys.every((k) => now.get(k)?.color === color)) {
        after = before
        return [...marks]
      }
      rest = citeRest ? runsLeft(marks, chosen, citeRest) : []
      // Past the rest of a cut run: the colour chosen now is the last one given.
      const newest = Math.max(0, ...rest.map((m) => m.updated ?? 0))
      after = verses
        .map((v) => {
          const had = now.get(key(v.bookId, v.chapterNumber, v.number))
          // Nothing to take away: no deletion-only record.
          if (!color && !had?.color) return had ?? null
          const same =
            color &&
            had?.color === color &&
            canonical(had.colorCite) === canonical(cite)
          const updated = same
            ? had.updated
            : later(Math.max(had?.updated ?? 0, newest))
          return withColour(
            had ?? {
              bookId: v.bookId,
              chapter: v.chapterNumber,
              verse: v.number,
            },
            color ? { color, updated, colorCite: cite } : { updated },
          )
        })
        .filter((m): m is Mark => !!m)
      const left = new Map(rest.map((m) => [markKey(m), m]))
      before.push(...marks.filter((m) => left.has(markKey(m))))
      after.push(...rest)
      return [
        ...marks.filter(
          (m) => !chosen.has(markKey(m)) && !left.has(markKey(m)),
        ),
        ...after,
      ]
    }).then(() => ({ keys: [...keys, ...rest.map(markKey)], before, after }))
  }

  /**
   * Takes a colour change back (Desfazer): each verse gets the colour it had
   * before, if it is still as the change left it; a verse coloured again
   * since keeps its new colour. Notes are left as they are.
   */
  undo(change: MarkChange): Promise<void> {
    return this.saveVoid((marks) => {
      const now = new Map(marks.map((m) => [markKey(m), m]))
      const left = new Map(change.after.map((m) => [markKey(m), m]))
      const was = new Map(change.before.map((m) => [markKey(m), m]))
      const undone = change.keys.filter((k) => {
        // Left as it was («Sem cor» over a verse with none): stamped now, it
        // would take a colour another device gave it since.
        const had = was.get(k)
        if (
          had?.color === left.get(k)?.color &&
          had?.updated === left.get(k)?.updated
        ) {
          return false
        }
        const current = now.get(k)
        const expected = left.get(k)
        return (
          current?.color === expected?.color &&
          current?.updated === expected?.updated
        )
      })
      // Stamped now: the undo is the latest word on the colour, which a
      // merge with a copy taken before it must not overrule.
      const restored = undone
        .map((k) => {
          const before = was.get(k)
          const current = now.get(k) ?? before
          if (!current) return null
          // With no mark left, a note the verse had then was deleted since.
          const { note: _n, ...bare } = current
          const base: Mark = now.has(k) ? current : bare
          const updated = later(base.updated)
          return withColour(base, {
            color: before?.color,
            updated,
            colorCite: before?.colorCite,
          })
        })
        .filter((m): m is Mark => !!m)
      const gone = new Set(undone)
      return [...marks.filter((m) => !gone.has(markKey(m))), ...restored]
    })
  }

  /**
   * Writes the note that starts at `from` (to verse `to`, stored number, for
   * a range), or takes it away (empty text). Only the note: the verse's
   * colour stays. `title` left out keeps the note's title; "" takes it away.
   * Writing what is already stored changes nothing and stamps nothing.
   * Resolves to whether it is kept on this device (false: for this visit
   * only, as a private window has no IndexedDB).
   *
   * Taking a note away before the marks are loaded is not done (it resolves
   * as kept): the reader couldn't see the note yet, so an empty field is
   * only a field not filled in, and the note must not go with it.
   */
  setNote(
    from: Verse,
    text: string,
    cite: Citation,
    to?: number,
    title?: string,
    /** When a draft being replayed was typed: a note since then stays. */
    replayed?: number,
  ): Promise<boolean> {
    const k = key(from.bookId, from.chapterNumber, from.number)
    const body = text.slice(0, MAX_NOTE)
    // A verse written on in this visit is one the reader does see, its save
    // perhaps still waiting for the load: emptied, the note must go.
    if (body.trim()) this.typed.add(k)
    else if (!this.isLoaded() && !this.typed.has(k)) {
      return Promise.resolve(true)
    }
    const before = this.unconfirmed.get(k)
    const draft: Draft | undefined = !this.app
      ? {
          bookId: from.bookId,
          chapter: from.chapterNumber,
          verse: from.number,
          ...(to !== undefined && to !== from.number ? { to } : {}),
          cite,
          // "" too: a title removed must stay removed.
          ...(title === undefined
            ? {}
            : { title: title.trim().slice(0, MAX_TITLE) }),
          text: body,
          // After the note it replaces or takes away, as the write itself will be.
          typed: replayed ?? later(noteTime(this.byVerse().get(k))),
        }
      : undefined
    if (draft) {
      // Until the write is confirmed, a draft stands in for it if the page goes.
      this.unconfirmed.set(k, draft)
      if (this.leaving) this.journal(k, draft)
    }
    const waiting = this.unconfirmed.get(k)
    const written = this.write(from, body, cite, to, title, k, false, replayed)
    void written.then(
      (kept) => {
        // Stored, or taken away: its draft must not bring it back. One typed
        // since stays, and a refused write rejects and leaves the draft too.
        if ((kept || !body.trim()) && this.unconfirmed.get(k) === waiting) {
          this.unconfirmed.delete(k)
          this.unjournal(k)
        }
      },
      () => {
        // A refused deletion is off: what stood before it stands again.
        if (body.trim() || this.unconfirmed.get(k) !== waiting) return
        if (before) this.unconfirmed.set(k, before)
        else this.unconfirmed.delete(k)
        this.unjournal(k)
        if (before && this.leaving) this.journal(k, before)
      },
    )
    return written
  }

  /**
   * Desfazer: a note taken away goes back, unless the verse has a note again.
   * That one was written since, and an undo must not take it.
   */
  putNoteBack(
    from: Verse,
    text: string,
    cite: Citation,
    to?: number,
    title?: string,
  ): Promise<boolean> {
    const k = key(from.bookId, from.chapterNumber, from.number)
    return this.write(from, text, cite, to, title, k, true)
  }

  private write(
    from: Verse,
    body: string,
    cite: Citation,
    to: number | undefined,
    title: string | undefined,
    k: string,
    onlyIfNone = false,
    replayed?: number,
  ): Promise<boolean> {
    return this.save((marks) => {
      // Counted by the save that stores it (countNotes). Not Desfazer's return.
      if (!onlyIfNone) this.touched.add(k)
      const current = marks.find((m) => markKey(m) === k) ?? {
        bookId: from.bookId,
        chapter: from.chapterNumber,
        verse: from.number,
      }
      const heading =
        title === undefined
          ? current.note?.title
          : title.trim().slice(0, MAX_TITLE).trim() || undefined
      const range = to !== undefined && to !== from.number ? to : undefined
      const had = current.note
      if (had && onlyIfNone) return marks
      // Checked here too: another tab may have written since the list was read.
      if (replayed !== undefined && noteTime(current) >= replayed) return marks
      if (
        had &&
        had.text === body &&
        had.title === heading &&
        had.to === range &&
        JSON.stringify(had.cite) === JSON.stringify(cite)
      ) {
        return marks
      }
      // A replayed draft keeps its own time, or a later draft would look older.
      const updated = replayed ?? later(noteTime(current))
      const note: Note | undefined = body.trim()
        ? {
            text: body,
            ...(heading ? { title: heading } : {}),
            ...(range !== undefined ? { to: range } : {}),
            cite,
            updated,
          }
        : undefined
      const { note: _n, noteCleared: _c, ...rest } = current
      const next: Mark = note
        ? { ...rest, note }
        : current.note
          ? { ...rest, noteCleared: updated }
          : current
      return [
        ...marks.filter((m) => markKey(m) !== k),
        ...(kept(next) ? [next] : []),
      ]
    }, body.trim() !== "")
  }

  /**
   * Another device's marks into these (iCloud): per verse, the
   * newer colour and the newer note win (mergeMarks). Nothing here is lost
   * to an older copy. Resolves to how many verses changed.
   */
  merge(theirs: readonly Mark[]): Promise<number> {
    return this.take(theirs, (mine, others) => {
      const merged = mergeMarks(mine, others)
      const now = new Map(merged.map((m) => [markKey(m), m]))
      // Deleted elsewhere before «Restaurar» brought them back here, which is
      // only heard now: what was restored stays, stamped past the deletion.
      const back = mine.flatMap((m): Mark[] => {
        const at = this.restored.get(markKey(m))
        const next = now.get(markKey(m))
        if (!at || !next) return []
        const { color, updated, colorCite, note, ...verse } = m
        return [
          {
            ...verse,
            ...(color && !next.color && (next.updated ?? 0) < (at.color ?? 0)
              ? { color, updated, colorCite }
              : {}),
            ...(note && !next.note && noteTime(next) < (at.note ?? 0)
              ? { note }
              : {}),
          },
        ]
      })
      return restoreMarks(merged, back)
    })
  }

  /**
   * A copy's marks back into these (Restaurar), deleted ones too
   * (restoreMarks). Resolves to how many verses changed.
   */
  restore(copy: readonly Mark[], leftOut?: Set<string>): Promise<number> {
    const at = Date.now()
    return this.take(copy, (mine, theirs) => {
      const here = new Map(mine.map((m) => [markKey(m), m]))
      // One mark a verse first: two of a file's notes, each joined to the one
      // here, would be stamped alike, and the older could stay.
      const copy = restoreMarks([], theirs)
      const next = restoreMarks(mine, keepBothNotes(here, copy, at, leftOut))
      // Only what the copy brought: an older one leaves what is here, which a
      // deletion elsewhere may still take.
      for (const mark of next) {
        const k = markKey(mark)
        const had = here.get(k)
        const color =
          mark.color &&
          (mark.color !== had?.color || mark.updated !== had?.updated)
        const note = mark.note && canonical(mark.note) !== canonical(had?.note)
        if (!color && !note) continue
        this.restored.set(k, {
          ...this.restored.get(k),
          ...(color && { color: at }),
          ...(note && { note: at }),
        })
      }
      return next
    })
  }

  private take(
    theirs: readonly Mark[],
    combine: typeof mergeMarks,
  ): Promise<number> {
    let changed = 0
    return this.save((marks) => {
      const was = new Map(marks.map((m) => [markKey(m), canonical(m)]))
      const next = combine(marks, theirs)
      changed = next.filter((m) => was.get(markKey(m)) !== canonical(m)).length
      return next
    }).then(() => changed)
  }

  /**
   * Applies `change` to the marks as stored, one save at a time. Without
   * IndexedDB (a private window) they are kept for this visit only.
   */
  private saveVoid(change: (marks: Mark[]) => Mark[]): Promise<void> {
    return this.save(change).then(() => {})
  }

  /**
   * `keepRejected`: a write the store refuses stays for this visit and goes in
   * with the next save. Only for what the reader typed. Callers tell them that
   * anything else refused was not done, so nothing of it may stay behind.
   */
  private save(
    change: (marks: Mark[]) => Mark[],
    keepRejected = false,
  ): Promise<boolean> {
    const saving = this.saving
      .catch(() => {})
      .then(async () => {
        // Marks kept for this visit only go in with this write, or the
        // warning would have to stay (and the stored list would drop them).
        const pending = this.isUnsaved()
        // What the store's own records made of the change, for a refusal
        // after it: they know times the list, if it never loaded, doesn't.
        let draft: Mark[] | undefined
        let before: Mark[] = []
        const saved = await this.db
          .update<Mark>(
            "marks",
            (m) => [m.bookId, m.chapter, m.verse],
            (items) => {
              before = items
              draft = change(pending ? mergeMarks(items, this.marks()) : items)
              return draft
            },
          )
          .catch((error) => {
            if (keepRejected) {
              this.isUnsaved.set(true)
              this.marks.set(draft ?? change([...this.marks()]))
            }
            throw error
          })
        this.isUnsaved.set(!saved)
        // The list just read back is as good as a successful load.
        if (saved) this.isLoaded.set(true)
        this.marks.set(saved ?? change([...this.marks()]))
        if (saved) this.channel?.postMessage("changed")
        if (saved) this.countNotes(before, saved)
        return saved !== null
      })
    this.saving = saving
    return saving
  }

  /**
   * Counts the notes a save made or took away: those the store's own records
   * lacked and now hold, or the other way round. Not each save of the typing,
   * and right after a refused write or a list that never loaded. Nothing of
   * what a note says or where goes with it.
   */
  private countNotes(before: readonly Mark[], after: readonly Mark[]): void {
    const noted = (marks: readonly Mark[]) =>
      new Set(marks.filter((m) => m.note).map(markKey))
    const had = noted(before)
    const has = noted(after)
    for (const k of this.touched) {
      this.touched.delete(k)
      if (had.has(k) === has.has(k)) continue
      void this.analytics.track(has.has(k) ? "note_create" : "note_delete")
    }
  }
}
