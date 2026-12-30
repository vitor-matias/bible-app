/**
 * What a link's `verseStart` and `verseEnd` name: a verse's printed number
 * ("3"), or, for a verse of one of Ester's Greek additions (A to F), which the
 * printed edition numbers apart from the chapter's own, its letter and number
 * ("A1"). The number a verse is stored under (`Verse.number`) is neither: the
 * chapter's verses after an addition are stored past it.
 */
export interface VerseRef {
  number: number
  /** Set when the link carries a letter: the verse is one of an addition's. */
  addition?: boolean
}

const ESTHER_ID = "est"
const SIRACH_ID = "sir"
/** Which letter each of Ester's chapters with an addition prints it under. */
const ESTHER_ADDITION_LETTERS: Record<number, string> = {
  1: "A",
  3: "B",
  4: "C",
  5: "D",
  8: "E",
  10: "F",
}

/**
 * A link's verse ("16", "A1"); undefined for anything else, or for 0. What
 * follows the digits is ignored, as the reader always did ("16b" opens 16). A
 * parameter given twice reads as its first.
 */
export function parseVerseRef(raw: unknown): VerseRef | undefined {
  const text = Array.isArray(raw) ? raw[0] : raw
  if (typeof text !== "string") return undefined
  const match = /^([A-Za-z]?)(\d+)/.exec(text.trim())
  if (!match) return undefined
  const number = Number(match[2])
  if (!(number > 0)) return undefined
  return match[1] ? { number, addition: true } : { number }
}

/** Where a linked passage ends, and which of its verses it names. */
export interface VerseEnd extends VerseRef {
  /** The runs of a list ("9-10.16"), where the passage is not one run. */
  runs?: { start: number; end: number }[]
}

const VERSE_LIST_RE = /^\d{1,3}(?:-\d{1,3})?(?:\.\d{1,3}(?:-\d{1,3})?)+$/
const INTO_CHAPTER_RE = /^\d{1,3}-\d{1,3},\d{1,3}$/

/**
 * A link's `verses`, if it is a list ("9-10.16") or runs on into another chapter
 * ("23-9,6"), and starts where its `verseStart` says.
 */
export function linkedVerses(
  raw: unknown,
  verseStart?: unknown,
): string | undefined {
  if (typeof raw !== "string") return undefined
  const list = VERSE_LIST_RE.test(raw)
  if (!list && !INTO_CHAPTER_RE.test(raw)) return undefined
  const start = parseVerseRef(verseStart)?.number
  const starts = list
    ? raw.split(".").map((run) => Number.parseInt(run, 10))
    : [Number.parseInt(raw, 10)]
  return start === undefined || Math.min(...starts) === start ? raw : undefined
}

/**
 * The end of a link's passage: its `verseEnd`, unless its `verses` says more.
 * One that runs on into another chapter ends with this one, as the reader
 * shows a chapter at a time. One that names this `chapter` ("11-15,20" in 15)
 * ends at its verse.
 */
export function parseVerseEnd(
  verseEnd: unknown,
  verses: unknown,
  verseStart?: unknown,
  chapter?: number,
): VerseEnd | undefined {
  const listed = linkedVerses(verses, verseStart)
  if (!listed) return parseVerseRef(verseEnd)
  if (listed.includes(",")) {
    const [endChapter, endVerse] = listed.split("-")[1].split(",").map(Number)
    return {
      number: endChapter === chapter ? endVerse : Number.POSITIVE_INFINITY,
    }
  }
  const runs = listed.split(".").map((run) => {
    const [start, end = start] = run.split("-").map(Number)
    return { start, end }
  })
  return { number: Math.max(...runs.map(({ end }) => end)), runs }
}

/** The number a verse is printed with ("16"; "1" for an addition's first). */
export function printedNumber(
  verse: Pick<Verse, "number" | "numberLabel">,
): number {
  const printed = Number.parseInt(verse.numberLabel ?? "", 10)
  return Number.isNaN(printed) ? verse.number : printed
}

/**
 * The link's value for a chapter's first stored verse, the top of it as the
 * way back from a verse-0 heading means: the opening addition's (Est 1's "A1",
 * Ben Sira's prologue "P1") where one stands ahead of the chapter's own verse
 * 1, else 1.
 */
export function chapterFirstRef(
  bookId: string,
  chapter: number,
): string | number {
  if (bookId === ESTHER_ID && chapter === 1) return "A1"
  if (bookId === SIRACH_ID && chapter === 1) return "P1"
  return 1
}

type StoredVerse = Pick<Verse, "number" | "numberLabel" | "supplement"> &
  Partial<Pick<Verse, "bookId" | "chapterNumber">>

/** Ben Sira 1 stores the translator's prologue as its first eight verses. */
const SIRACH_PROLOGUE_LINES = 8

/**
 * Whether a verse is numbered apart from the chapter's own: one of Ester's
 * Greek additions (flagged), or a line of Ben Sira's prologue, which the
 * source stores unflagged ahead of chapter 1 (keys 1-8, labelled 1, 5, 10 ...
 * 35, then the chapter's own 1-30 as keys 9-38). Named by book, not told by
 * its numbers: Zechariah 3 prints "10" under stored key 9 and is no addition,
 * and the prologue's first line is labelled 1 as stored.
 */
export function isAddition(verse: StoredVerse): boolean {
  return (
    !!verse.supplement ||
    (verse.bookId === SIRACH_ID &&
      verse.chapterNumber === 1 &&
      verse.number >= 1 &&
      verse.number <= SIRACH_PROLOGUE_LINES)
  )
}

/**
 * The link's value for a verse held as stored: its printed number, with its
 * letter for an addition's.
 */
export function verseRefValue(
  verse: StoredVerse,
  bookId: string,
  chapter: number,
): string | number {
  const printed = printedNumber(verse)
  if (!isAddition({ ...verse, bookId, chapterNumber: chapter })) return printed
  const letter =
    (bookId === ESTHER_ID ? ESTHER_ADDITION_LETTERS[chapter] : undefined) ??
    (bookId === SIRACH_ID ? "P" : "A")
  return `${letter}${printed}`
}

const ofKind = (verses: readonly StoredVerse[], addition: boolean) =>
  verses.filter((verse) => verse.number > 0 && isAddition(verse) === addition)

/** The printed numbers a verse covers: "8-9" (stored as one verse) is 8 and 9. */
const covers = (verse: StoredVerse, number: number): boolean => {
  if (printedNumber(verse) === number) return true
  const range = /^(\d+)\s*[-\u2013]\s*(\d+)$/.exec(verse.numberLabel ?? "")
  return !!range && Number(range[1]) <= number && number <= Number(range[2])
}

/**
 * The highest number a chapter prints for a verse of its own: "20-21" ends at
 * 21, whatever it is stored under. 0 for none.
 */
export function lastPrintedVerse(verses: readonly StoredVerse[]): number {
  return Math.max(
    0,
    ...ofKind(verses, false).map((verse) => {
      const range = /[-\u2013]\s*(\d+)$/.exec(verse.numberLabel ?? "")
      return range ? Number(range[1]) : printedNumber(verse)
    }),
  )
}

/**
 * The number the verse a link names is stored under; undefined for a verse the
 * chapter doesn't have. A chapter without displaced numbers stores its verses
 * under their printed numbers, as a chapter cached before the additions were
 * split out does, so a number it lacks answers as it is, unless the verse
 * stored under it prints another (Zechariah 3's "10" under key 9, after "8-9"
 * as key 8: "9" is the merged verse, never key 9). Where there are additions
 * the two are apart: a number the chapter lacks opens nothing.
 */
export function resolveVerseKey(
  verses: readonly StoredVerse[],
  ref: VerseRef,
  /** The letter an end of range inherits from its start. */
  inheritedAddition?: boolean,
): number | undefined {
  const addition = ref.addition ?? inheritedAddition ?? false
  // The last one: a chapter's own verses come after what is numbered apart
  // from them, and a line of it may print the same number (Sir 1,5).
  const found = ofKind(verses, addition)
    .filter((verse) => covers(verse, ref.number))
    .at(-1)
  if (found) return found.number
  if (verses.some(isAddition)) return undefined
  const sameKey = verses.find((verse) => verse.number === ref.number)
  return sameKey?.numberLabel !== undefined &&
    printedNumber(sameKey) !== ref.number
    ? undefined
    : ref.number
}

/**
 * The stored keys of the first and last verse a citation names; undefined for
 * a verse the chapter doesn't have.
 */
export function storedRange(
  verses: readonly StoredVerse[],
  start: string | number,
  end?: string | number,
): { start: number; end: number } | undefined {
  const ref = parseVerseRef(String(start))
  const first = ref && resolveVerseKey(verses, ref)
  if (!ref || first === undefined) return undefined
  const endRef = end === undefined ? undefined : parseVerseRef(String(end))
  return {
    start: first,
    end: endRef ? resolveVerseEndKey(verses, endRef, ref.addition) : first,
  }
}

/**
 * The same for the end of a range. One the chapter lacks ("Est 1,20-23" in a
 * chapter of 22, or a verse the translation omits) ends the range at the last
 * verse of its kind before it, as stored: the printed number would fall before
 * the start where the two are apart, and a verse past it must not be reached.
 */
export function resolveVerseEndKey(
  verses: readonly StoredVerse[],
  ref: VerseRef,
  inheritedAddition?: boolean,
): number {
  const addition = ref.addition ?? inheritedAddition ?? false
  const upTo = ofKind(verses, addition).filter(
    (verse) => printedNumber(verse) <= ref.number,
  )
  const exact = upTo
    .filter((verse) => printedNumber(verse) === ref.number)
    .at(-1)
  return (exact ?? upTo.at(-1))?.number ?? ref.number
}

/** "2 Mac 8,23-29" as ["2 Mac 8,23", "-29"]: only the second part may wrap. */
export function splitReference(match: string): [string, string] {
  const head = /^[^,]*,\s*\d+[a-f]*/.exec(match)?.[0] ?? match
  return [head, match.slice(head.length)]
}
