import { Injectable, inject } from "@angular/core"
import { BookService } from "./book.service"

// ---------------- Types (unchanged) ----------------
/** A part of a verse: "16b" is the second. */
/** Liturgy sheets cite half-verses past "c": "3cd-4". */
export type VersePart = "a" | "b" | "c" | "d" | "e" | "f"

export type VerseReference =
  | { type: "single"; verse: number; part?: VersePart }
  | {
      type: "range"
      start: number
      end: number
      startPart?: VersePart
      endPart?: VersePart
    }

export type CrossChapterRange = {
  type: "crossChapterRange"
  startChapter: number
  startVerse: number
  startPart?: VersePart
  endChapter: number
  endVerse: number
  endPart?: VersePart
}

export interface BibleReference {
  match: string
  index: number
  book: string
  chapter: number
  verses?: VerseReference[]
  crossChapter?: CrossChapterRange
  /**
   * The last chapter of a run of whole chapters — "Jb 38-39". Distinct from
   * crossChapter, which runs between two *verses* in different chapters; here
   * no verse is named on either end. Only set when extract is asked for runs.
   */
  endChapter?: number
}

/** The place a search names, as opposed to words it asks for. */
export type SearchDestination = {
  book: Book
  chapter: Chapter["number"]
  verseStart?: Verse["number"]
}

const stripDiacritics = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")

/** What comes before the chapter, at the start of what was typed. */
const TYPED_NAME_RE = /^(?:[1-3]\D+|\D+)(?=\d)/
/** The words that may join two references. */
const JOINING = "e|ou|ver|veja|cfr?|até|ate|ao|também|tambem|depois|ainda"
/** "joao 3 16", "1 Jo 4 9-10.16": the blank that stands for the comma. */
const SPACED_VERSE_RE =
  /^((?:\s*[1-3])?[^\d,;:]+\d+)\s+(?=\d+[a-f]{0,4}(?:\s*[-‐-―−.]\s*\d+[a-f]{0,4})*\s*$)/i
/** What may stand between the references of a list; not the dot of "1.ª". */
const JOINT_RE = new RegExp(
  String.raw`([;,]|\.(?!\s*[ªº])|\s(?:(?:${JOINING})\s)+)`,
  "i",
)
/** A piece that opens with a book's name, not with numbers ("16,18", "2ab"). */
const WORDS_FIRST_RE =
  /^\s*(?!\d+(?:[a-f]+|ss?)(?!\p{L}))(?:(?:[1-3]|I{1,3}(?=[\s.]))\s*(?:\.?\s*[ªº]|\.)?\s*)?\p{L}{2}/iu
/** A book and its chapter, and no verse yet: "Jo 3". */
const CHAPTER_LAST_RE = /\p{L}\.?\s*\d+\s*$/u
/**
 * The word that goes on to another number, of the same book: "3,1 até 6",
 * "3,16; também 4,1", "5,3; cap. 6,1" (whose dot parts it from its number).
 */
const GOES_ON_RE = new RegExp(
  String.raw`^\s*(?:(?:${JOINING})\s*\d|(?:cfr?|caps?|cap[íi]tulos?|vv|vers[íi]culos?)\s*(?:\d|$))`,
  "iu",
)
/** A book's title, of any length, and a chapter: "1ª Carta aos Coríntios 13". */
const TITLE_RE =
  /^\s*(?:(?:[1-3]\s*\.?\s*[ªº]?|primeir[ao]|segund[ao]|terceir[ao])\s*)?(?:carta|epístola|epistola|livro|evangelho)(?!\p{L})\D*\d/iu
/** A word or two and a chapter number: meant as a reference. */
const LOOKS_LIKE_REFERENCE_RE =
  /^\s*(?:(?:[1-3]|I{1,3}(?=[\s.]))\s*(?:\.?\s*[ªº]|\.)?\s*)?\p{L}{2,}\.?(?:\s+\p{L}{2,}\.?)?\s*\d/iu
/** "I ", "II", "1.", "1ª", "1.ª" before the name of a numbered book. */
const TYPED_ORDINAL_RE = /^(III|II|I|[1-3])\s*(?:\.?\s*[ªº]|\.)?\s*(?=\p{L})/iu

const looksLikeReference = (text: string) =>
  LOOKS_LIKE_REFERENCE_RE.test(text) || TITLE_RE.test(text)

/** "1 Carta aos Coríntios", as the Bible names it: "Primeira Carta aos …". */
const titled = (name: string) =>
  name.replace(
    /^([1-3]) (?=(carta|livro)(?!\p{L}))/iu,
    (_, n: string, word: string) =>
      `${["Primeir", "Segund", "Terceir"][Number(n) - 1]}${
        word.toLocaleLowerCase() === "carta" ? "a" : "o"
      } `,
  )

const compactName = (name: string) =>
  stripDiacritics(name).replace(/\s+/g, "").toLocaleLowerCase()

/**
 * What may stand between a book's reference and one that still means that
 * book: marks, numbers, "nota", "par.", "e". Over the edition's notes, any
 * other word or a bracket turns back to the note's own book: "At 2,27). O
 * Reino de Deus (1,12-13" in João is João 1.
 */
const SAME_BOOK_GAP_RE =
  /^(?:[^\p{L}()\d]|\d(?![a-f]{1,4}(?!\p{L}))|\d[a-f]{1,4}(?!\p{L})|(?:notas?|par|e|ou|ss?|v|[a-c]{1,2})(?!\p{L})|\((?:notas?|n|par\.?|[\d\s-]+)\))*$/iu

/** Words of the notes that are also books' names: "os 12", "na 1.ª", "o número 70". */
const PLAIN_WORD_RE = /^(?:os?|na|número)$/

/** The end of a one-chapter book's range, "-7" in "Jd 6-7"; not "-2,4", a chapter's. */
const ONE_CHAPTER_RANGE_RE =
  /^\s*[-‐-―−]\s*(?<v2>\d+(?:[a-f]{1,4})?)(?!\d|[,:]\d)/

/** What makes "0,75 m" or "327,4 gramas" a measurement, not a citation. */
const UNIT_RE =
  /^\s*(?:mm|cm|m|km|kg|g|l|metros?|litros?|gramas?|quilos?)(?![\p{L}\d])/u

@Injectable({ providedIn: "root" })
export class BibleReferenceService {
  private bookService = inject(BookService)

  private bookAlternation = ""
  private explicitRe?: RegExp
  /** explicitRe, reading "Jb 38-39" as a run of chapters; see extract. */
  private explicitRunsRe?: RegExp
  /**
   * A book's name with its own reference after a comma or a spaced dot ("Jo
   * 3,16, 2 Cor 5,17"): the next reference, not more verses of this one.
   */
  private nextBookRe?: RegExp
  /** Books of a single chapter, whose lone number is a verse ("Jd 9"). */
  private oneChapterBooks = new Set<string>()

  // Implicit full ref (no book): same-chapter "2,4b-25" OR cross-chapter "38,1-39,30"
  // IMPORTANT: cross-chapter branch (endCh,endV) is placed BEFORE same-chapter v2 to avoid greedy misparse.
  // Its end takes no dot: a dot after a range starts the next verses
  // ("Gn 15,20-21.29"), not a chapter ("21.29").
  private implicitFullRe =
    /\b(?<chapter>\d+)\s*(?:[:.]|,(?!\s))\s*(?<v1>\d+(?:[a-f]{1,4})?)(?:\s*[-\u2010-\u2015\u2212]\s*(?:(?<endCh>\d+)\s*(?::|,(?!\s))\s*(?<endV>\d+(?:[a-f]{1,4})?)|(?<v2>\d+(?:[a-f]{1,4})?)))?\b/gi

  // Chapter-only AFTER a semicolon:  "... ; 104 ; ..."  (reuse last explicit/current book)
  private tailChapterOnlyRe =
    /\s*;\s*(?<tail>(?<chapter>\d+))(?!\s*[:.,]\d)\b/gi

  // Verse-only shorthand (uses current book + current chapter): "v.12" / "v.12-13" / "v.2a" / "v.24.32"
  private verseOnlyRe =
    /\bv\.?\s*(?<v1>\d+(?:[a-f]{1,4})?)(?:\s*[-\u2010-\u2015\u2212]\s*(?<v2>\d+(?:[a-f]{1,4})?))?\b/gi

  constructor() {
    this.bookService.books$.subscribe(() => {
      this.rebuildPattern()
    })
  }

  /** Call if your books list changes at runtime */
  rebuildPattern(): void {
    this.oneChapterBooks = new Set(
      this.bookService
        .getBooks()
        ?.filter((b) => b.chapterCount === 1)
        .flatMap((b) => [b.abrv, b.shortName, b.name, b.id])
        .filter(Boolean)
        .map(compactName),
    )

    // 1) Abbreviations, short names, ids, and full names from your service (e.g., "Gn", "Gênesis", "gen").
    const raw = (
      this.bookService
        .getBooks()
        ?.flatMap((b) =>
          [b.abrv, b.shortName, b.name, b.id].map((s) => (s ?? "").trim()),
        ) ?? []
    ).filter(Boolean)

    // 2) Normalize to base names by stripping any leading 1\u20133 and optional space.
    //    Lets the regex handle both "2Sm" and "2 Sm".
    const base = raw
      .flatMap((s) => {
        const stripped = stripDiacritics(s)
        const singular =
          s.length > 1 && s.toLocaleLowerCase().endsWith("s")
            ? s.slice(0, -1)
            : ""
        const singularStripped =
          stripped.length > 1 && stripped.toLocaleLowerCase().endsWith("s")
            ? stripped.slice(0, -1)
            : ""
        return [s, stripped, singular, singularStripped].filter(Boolean)
      })
      .map((s) => s.replace(/^[1-3]\s*/i, "")) // "1Sm" \u2192 "Sm", "2 Sm" \u2192 "Sm"
      .map((s) => s.toLocaleLowerCase())

    // 3) Dedup, escape, sort longer->shorter to avoid partial shadowing.
    const escaped = Array.from(new Set(base))
      .filter((s) => s.length > 0)
      .sort((a, b) => b.length - a.length)
      .map((s) => s.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&"))

    // 4) Optional numeric prefix (1\u20133) + optional space, then known book base.
    //    Captures the FULL visible book (e.g., "2 Sm", "2Sm", "Sm") in the named group.
    this.bookAlternation = `(?:(?:[1-3])\\s*)?(?:${escaped.join("|")})`

    // Explicit refs support:
    //  - same-chapter:  Book <sp> Chapter [:.,] v1 [- v2]
    //  - cross-chapter: Book <sp> Chapter [:.,] v1 - endCh [:,] endV
    // Note: cross-chapter branch FIRST to handle "Jb 38,1-39,30" correctly.
    // The space after the book may be left out ("Is50,5-9a", "1Cor13,4"),
    // but only before chapter and verse (extract skips a bare "Is50").
    const pattern = (runs: boolean) =>
      String.raw`\b(?<book>${this.bookAlternation})(?<gap>\s*)(?<chapter>\d+)` +
      String.raw`(?:\s*(?:[:.]|,(?!\s))\s*(?<v1>\d+(?:[a-f]{1,4})?)` +
      String.raw`(?:\s*[-\u2010-\u2015\u2212]\s*(?:(?<endCh>\d+)\s*(?::|,(?!\s))\s*(?<endV>\d+(?:[a-f]{1,4})?)|(?<v2>\d+(?:[a-f]{1,4})?)))?` +
      (runs
        ? // Whole chapters, no verse named on either side: "Jb 38-39". Only
          // when no verse follows the second number, so "Jb 38,1-39,30" still
          // parses as the verse range it is, through the branch above — and
          // only when the number is not the front of the next book, so
          // "1 Sm 31 - 2 Sm 1" stays two references instead of "1 Sm 31-2" and
          // an orphaned "Sm 1". The space before that book's chapter may be
          // left out, as above.
          String.raw`|\s*[-\u2010-\u2015\u2212]\s*(?<endChapterOnly>\d+)(?!\s*(?:[:.]|,(?!\s))\s*\d)` +
          String.raw`(?!\s*(?:${this.bookAlternation})\s*\d)`
        : "") +
      String.raw`)?\b`

    this.explicitRe = new RegExp(pattern(false), "gi")
    this.explicitRunsRe = new RegExp(pattern(true), "gi")
    // Spaceless too, like explicitRe: else «Jo 3,16, 1Cor13,4» and «Jo
    // 3,16.1 Cor 13,4» read «1» as a verse.
    this.nextBookRe = new RegExp(
      String.raw`^(?:\s*\(n\))?(?:\s*,\s*|\.\s*)(?:${this.bookAlternation})\s*\d`,
      "i",
    )
  }

  /**
   * What was typed in a search, its books under names `extract` knows: "Êxodo
   * 3", "Atos 2; I Cor 13". For what a reader types only: in the Bible's own
   * notes "Atos" and "I" are mostly words.
   */
  /**
   * What a leaflet writes and the parser does not: "vv. 16-18", a dot after a
   * book's abbreviation ("Lc. 2"), verses or psalms joined by "e" ("3,16 e
   * 18", "Sl 8 e 19"), and a chapter's end spaced from its verse ("52, 13 –
   * 53, 12").
   */
  tidyTyped(typed: string): string {
    let tidy = typed
      // "Carta de S. João", "s. mateus": the dot would read as a list's. Only
      // before a saint: "3,16s." is "and following".
      .replace(
        /(^|[^\p{L}\d])s\.\s*(?=(?:jo[ãa]o|mateus|marcos|lucas|paulo|pedro|tiago|judas)(?!\p{L}))/giu,
        "$1São ",
      )
      .replace(/(\p{L}\.?\s*\d{1,3}|\))\s*,?\s*vv?\.\s*(?=\d)/giu, "$1,")
      .replace(
        /(\d?)(\p{L}+)\.(?=\s*\d)/gu,
        // Not a verse's parts: the "ef." of "5ef.8" is no Efésios.
        (dotted, digit: string, name: string) =>
          !(digit && /^[a-f]+$/i.test(name)) &&
          this.bookService.findTypedBook(name)
            ? `${digit}${name} `
            : dotted,
      )
      // More verses of the chapter: "13-16 e vv. 43-48", "3,16; vv. 18".
      .replace(
        /([,:]\s*\d[\da-f.\-–]*)(?:\s*;\s*|\s+e\s+)vv?\.\s*(?=\d)/giu,
        "$1.",
      )
      .replace(
        /(\p{L}\.?\s*)(\d{1,3})(\s*,\s*)(\d{1,3}[a-f]{0,4})(\s*[-\u2010-\u2015\u2212]\s*)(\d{1,3})\s*,\s*(?![1-3]\s*\.\s*\p{L})(\d{1,3}[a-f]{0,4})(?![\da-z]|\s*[,:]\d|\s*[-\u2010-\u2015\u2212]\s*(?![1-3]\s*\p{L}{2})\d|\s*\.?\s*[ªº]|\s*(?!e(?!\p{L}))\p{L})/giu,
        (whole, book, chapter, comma, verse, dash, end, last, at, all) => {
          // More numbers after it, not a numbered book's: "5,1-12, 6, 1-6".
          const goesOn =
            /^\s*[,:]\s*(?![1-3](?:\s*\.)?(?:\s*[ªº])?\s*\p{L})\d/u.test(
              all.slice(at + whole.length),
            )
          // No second chapter past the book's last: "Jo 4, 5 - 42, 45".
          const [, ordinal, name] =
            /(?:([1-3])\s*)?(\p{L}+)\.?\s*$/u.exec(
              all.slice(0, at + book.length),
            ) ?? []
          const named =
            (ordinal && this.bookService.findTypedBook(`${ordinal} ${name}`)) ||
            this.bookService.findTypedBook(name ?? "")
          // "3-10, 12" is a list of verses, which ascends; a second chapter
          // comes after the first. A leaflet that spaces the first comma
          // spaces the dash before it: "Jo 13, 1 – 17, 26".
          const chapters =
            Number(end) > Number(chapter) &&
            !(named && Number(end) > named.chapterCount) &&
            (Number.parseInt(end, 10) < Number.parseInt(verse, 10) ||
              (!goesOn &&
                ((/\s/u.test(comma) && /^\s.*\s$/u.test(dash)) ||
                  Number.parseInt(last, 10) <= Number(end))))
          return chapters ? `${book}${chapter},${verse}-${end},${last}` : whole
        },
      )
    // Only after a chapter's verse, and not before a book or another chapter;
    // an "e" before one more verse is neither.
    const joined =
      /([,:]\s*\d[\da-f.\-–]*)\s+e\s+(?=\d{1,3}[a-f]{0,4}(?![\d,:a-z]|\s*(?!e\s+\d)\p{L}|\.\s*\p{L}))/iu
    while (joined.test(tidy)) tidy = tidy.replace(joined, "$1.")
    // A book's chapters: "Sl 8 e 19", "1 Cor 12 e 13".
    return tidy.replace(
      /((?:[1-3](?:\s*\.)?(?:\s*[ªº])?\s*)?)(\p{L}+)(\.?\s*\d{1,3})((?:\s+e\s+\d{1,3})+)(?![\da-z]|\s*[ªº]|\s*\.\s*[ªº\p{L}]|\s*(?!e\s+\d)\p{L})/giu,
      (whole, ordinal: string, name: string, first: string, more: string) =>
        (ordinal &&
          this.bookService.findTypedBook(`${ordinal.trim()[0]} ${name}`)) ||
        this.bookService.findTypedBook(name)
          ? `${ordinal}${name}${first}${more.replace(/\s+e\s+/giu, "; ")}`
          : whole,
    )
  }

  asTyped(input: string, unread?: string[]): string {
    const typed = this.tidyTyped(input)
    const spaced = typed.replace(SPACED_VERSE_RE, "$1,")
    const query = this.asReference(spaced) === undefined ? typed : spaced
    if (unread) return this.readList(query, unread)
    // A joint parts two references only when one starts after it.
    const [first, ...rest] = this.readingsOf(query)
    const parts = [first.piece]
    for (const { joint, piece } of rest) {
      if (this.asReference(piece) === undefined) {
        parts[parts.length - 1] += joint + piece
      } else {
        parts.push(joint, piece)
      }
    }
    // Words, or words before a reference: searched as typed.
    const known = this.asReference(parts[0])
    if (known === undefined) return query
    // Each of a list: `extract` gives a book it can't read to the one before.
    return (
      known +
      parts
        .slice(1)
        .map((part) => this.asReference(part) ?? part)
        .join("")
    )
  }

  /**
   * The pieces of a list and the joint before each. Numbers stay with the
   * piece before: the comma of "3,14" and the dot of "16.18" part nothing.
   */
  private readingsOf(query: string): { joint: string; piece: string }[] {
    const [first, ...rest] = this.partsOf(query)
    const readings = [{ joint: "", piece: first }]
    for (let i = 0; i < rest.length; i += 2) {
      const [joint, piece] = [rest[i], rest[i + 1]]
      const last = readings[readings.length - 1]
      const number = this.verseBeforeWord(piece)
      const words = number ? piece.slice(number.length) : ""
      // After ";", "3 até 5" is chapters.
      const verse = /[,.]/.test(joint) && number
      if (verse && this.asReference(words) !== undefined) {
        last.piece += joint + verse
        // Parted, or "3,1.3 Lc" would read as a book "3 Lc" all the same.
        readings.push({ joint: ";", piece: words })
      } else if (
        GOES_ON_RE.test(words || piece) ||
        (verse && /^\d/.test(piece) && CHAPTER_LAST_RE.test(last.piece))
      ) {
        // "Jo 3,1 até 5": the chapter's verse, whatever the word. After a
        // space, a book not known: "Ex 3, 1 Sem 3,1-10".
        last.piece += joint + piece
      } else if (WORDS_FIRST_RE.test(piece)) readings.push({ joint, piece })
      else last.piece += joint + piece
    }
    return readings
  }

  /** Pieces and the joints between; the dot of "1. Samuel 3" is no joint. */
  private partsOf(query: string): string[] {
    const parts = query.split(JOINT_RE)
    for (let i = 1; i < parts.length; i += 2) {
      // After a comma or a dot, only past a space: "Lc 3,1. Jo 4,5" ends a verse.
      const number = /[,.]/.test(parts[i - 2] ?? "")
        ? /^\s+(?:[1-3]|I{1,3})$/i
        : /^\s*(?:[1-3]|I{1,3})$/i
      if (parts[i] !== "." || !number.test(parts[i - 1])) continue
      // "Lc 3, 1. Jo 4,5": the verse of a chapter that has none yet, as
      // "Jo" is a book without the number.
      if (
        parts[i - 2] === "," &&
        CHAPTER_LAST_RE.test(parts[i - 3]) &&
        this.asReference(parts[i + 1]) !== undefined
      ) {
        continue
      }
      // The second for a dot after the name too: "1. Cor. 13,4".
      const length = [3, 5].find(
        (length) =>
          this.asReference(parts.slice(i - 1, i - 1 + length).join("")) !==
          undefined,
      )
      if (!length) continue
      parts.splice(i - 1, length, parts.slice(i - 1, i - 1 + length).join(""))
    }
    return parts
  }

  /**
   * The "1" of "Jo 3,1 Lc 4,5": a verse, as there is no "1 Lc". Not that of
   * "Jo 3,16,1 Cor 13,4".
   */
  private verseBeforeWord(piece: string): string | undefined {
    const verse = /^\s*[1-3](?=\s+\p{L}{2})/u.exec(piece)?.[0]
    return this.asReference(piece) === undefined ? verse : undefined
  }

  /**
   * asTyped for a list of readings: one with a book that isn't known is taken
   * out, numbers and all, and put in `unread`. Left in, `extract` gave its
   * numbers to the book before.
   */
  private readList(query: string, unread: string[]): string {
    const whole = this.asTyped(query)
    const readings = this.readingsOf(query)
    const knows = (text: string) =>
      this.extract(text).some(
        (ref) => !!this.bookService.findTypedBook(ref.book, { fullName: true }),
      )
    const list =
      readings.length > 1 &&
      (knows(whole) ||
        (looksLikeReference(readings[0].piece) &&
          readings.some((r) => this.asReference(r.piece) !== undefined)))
    if (!list) return whole

    let text = ""
    for (const { joint, piece } of readings) {
      const known = this.asReference(piece)
      if (known === undefined && looksLikeReference(piece) && !knows(piece)) {
        unread.push(piece.trim().replace(/[\s.,;:!?]+$/, ""))
      } else {
        text += joint + (known ?? piece)
      }
    }
    // Nothing read piece by piece: rather the whole than what is left of it.
    if (!knows(text)) {
      unread.length = 0
      return whole
    }
    return text
  }

  /** `query` with a book `extract` knows, if a reference is what it starts with. */
  private asReference(query: string): string | undefined {
    const typed = query.trimStart()
    const name = TYPED_NAME_RE.exec(typed)?.[0].trimEnd()
    if (!name) return undefined
    const start = query.length - typed.length
    const bookOf = (named: string) =>
      this.bookService.findTypedBook(named, { fullName: true })
    const startsWithReference = (text: string) => {
      const [reference] = this.extract(text)
      return reference?.index === start && !!bookOf(reference.book)
    }
    // Known as it is.
    if (startsWithReference(query)) return query
    const numbered = name
      .replace(/\s+/g, " ")
      .replace(TYPED_ORDINAL_RE, (_, n: string) =>
        /\d/.test(n) ? `${n} ` : `${n.length} `,
      )
    // Words go on after the number, and name no passage: "cântico 3 jovens".
    const after = /^\s*\d+\s+(?=\p{L}{2})(.*)/su.exec(typed.slice(name.length))
    const inWords =
      !!after &&
      !GOES_ON_RE.test(after[1]) &&
      this.asReference(after[1]) === undefined
    const shortOf = (named: string) =>
      inWords
        ? undefined
        : this.bookService.findTypedBook(named, {
            fullName: true,
            shortForm: true,
          })
    const book =
      bookOf(name) ??
      bookOf(numbered) ??
      bookOf(titled(numbered)) ??
      shortOf(name) ??
      shortOf(numbered)
    if (!book) return undefined
    const named =
      query.slice(0, start) + book.abrv.trim() + typed.slice(name.length)
    // Not "Atos2" or "Tobias 3x", still no reference.
    return startsWithReference(named) ? named : undefined
  }

  /**
   * `text` with each reference's book under the longest title that ends in it:
   * "ver Carta de São João 4" is the letter's, not the Gospel's. Words that
   * make no title change nothing.
   */
  withWholeTitles(text: string): string {
    let whole = text
    // From the last, so that the places of those before still hold.
    const references = this.extract(text)
    for (const [i, { index, book }] of [...references.entries()].reverse()) {
      // "; 4,1" borrows the book of the reference before.
      if (!text.startsWith(book, index)) continue
      const end = index + book.length
      // No title is longer: "Primeira Carta do Apóstolo São Paulo aos …".
      // A number of the reference before is its verse, not this book's.
      const before = references[i - 1]
      const from = before ? before.index + before.match.length : 0
      const words = [...text.slice(0, index).matchAll(/[\p{L}\d]+/gu)]
        .filter((word) => word.index >= from)
        .slice(-9)
      for (const { index: start } of words) {
        const named = this.bookService.findTypedBook(text.slice(start, end), {
          fullName: true,
        })
        if (!named) continue
        whole = whole.slice(0, start) + named.abrv.trim() + whole.slice(end)
        break
      }
    }
    return whole
  }

  /**
   * Where a search should land, when what was typed names a place rather
   * than something to look for: a reference ("Mt 22,37"), or a book by name
   * or abbreviation. Null when it is words to search for.
   */
  destinationOf(text: string): SearchDestination | null {
    // As typed at the end of a sentence: "Mt 22,37." names the place too.
    const query = this.asTyped(text.trim().replace(/[.,;:!?]+$/, ""))
    const [reference] = this.extract(query, undefined, undefined, {
      chapterRuns: true,
    })
    // A place only when the reference is the whole query. extract() finds
    // references inside any text, so "amor em Mt 22,37" would otherwise open
    // Matthew 22 instead of searching for the words around it.
    const whole =
      reference !== undefined &&
      !query.slice(0, reference.index).trim() &&
      !query.slice(reference.index + reference.match.length).trim()
    if (reference && whole) {
      // The book of the Bible the text names: "joao 3,16" is the Gospel, not
      // the introduction to the Letters of John, which has the id "joao".
      const book = this.bookService.findTypedBook(reference.book, {
        fullName: true,
      })
      if (!book) return null
      const first = reference.verses?.[0]
      return {
        book,
        chapter: reference.chapter,
        verseStart:
          first === undefined
            ? reference.crossChapter?.startVerse
            : first.type === "single"
              ? first.verse
              : first.start,
      }
    }
    if (reference) return null
    // A bare name may also be an introduction's ("Pentateuco"), which only
    // findBook knows, and which answers with the About page for a name it
    // does not know either.
    const book =
      this.bookService.findTypedBook(query) ?? this.bookService.findBook(query)
    return !book || book.id === "about" ? null : { book, chapter: 1 }
  }

  /**
   * The references in `text`. With `chapterRuns`, "Jb 38-39" is one reference
   * to a run of whole chapters (`endChapter`) rather than "Jb 38" and a stray
   * "-39"; the search page leaves it off.
   */
  extract(
    text: string,
    currentBook?: string,
    currentChapter?: number,
    { chapterRuns = false }: { chapterRuns?: boolean } = {},
  ): BibleReference[] {
    if (!text) return []
    if (!this.explicitRe) this.rebuildPattern()

    const out: BibleReference[] = []
    const used: Array<[number, number]> = []

    const overlaps = (s: number, e: number) =>
      used.some(([a, b]) => a < e && s < b)
    const push = (ref: BibleReference) => {
      // Track occupied spans so looser fallback patterns do not duplicate a
      // reference that was already matched by a more explicit rule.
      out.push(ref)
      used.push([ref.index, ref.index + ref.match.length])
    }

    const own = currentBook?.trim()

    // -------- 1) Explicit refs (book present) --------
    const explicitAnchors: Array<{ end: number; book: string }> = []
    if (!this.explicitRe) this.rebuildPattern()
    // rebuildPattern guarantees explicitRe is set, but to be safe and satisfy linter:
    const explicitRe = chapterRuns ? this.explicitRunsRe : this.explicitRe
    if (!explicitRe) return []
    explicitRe.lastIndex = 0

    for (const m of text.matchAll(explicitRe)) {
      const gs = m.groups as
        | {
            book: string
            gap: string
            chapter: string
            v1?: string
            v2?: string
            endCh?: string
            endV?: string
            endChapterOnly?: string
          }
        | undefined
      if (!gs) continue
      // A word run into a number ("Is50", "Sl2") is not taken for a book.
      if (!gs.gap && !gs.v1) continue

      const start = m.index ?? 0
      const book = gs.book.trim()
      if (own && PLAIN_WORD_RE.test(book)) continue
      const startChapter = Number(gs.chapter)

      explicitAnchors.push({ end: start + m[0].length, book })
      const oneChapter = this.oneChapterBooks.has(compactName(book))

      if (gs.endChapterOnly && !oneChapter) {
        // A run of whole chapters: no verse is named, so the reference points
        // at the first of them and says how far it runs. Not in a book of one
        // chapter, whose "Jd 6-7" is verses.
        push({
          match: m[0],
          index: start,
          book,
          chapter: startChapter,
          endChapter: Number(gs.endChapterOnly),
        })
      } else if (gs.endCh && gs.endV && gs.v1) {
        // Cross-chapter ... (unchanged)
        const { num: sv, part: sp } = this.parseNumPart(gs.v1)
        const endChapter = Number(gs.endCh)
        const { num: ev, part, lastPart } = this.parseNumPart(gs.endV)
        const ep = lastPart ?? part
        push({
          match: m[0],
          index: start,
          book,
          chapter: startChapter,
          crossChapter: {
            type: "crossChapterRange",
            startChapter,
            startVerse: sv,
            startPart: sp,
            endChapter,
            endVerse: ev,
            endPart: ep,
          },
        })
      } else {
        // Same-chapter (with or without verses)
        const lastIsVerse = !gs.v1 && oneChapter
        // Its range has no comma to come after: "Jd 6-7". The pattern may have
        // taken the range already, as a run of chapters.
        const range =
          lastIsVerse && !gs.endChapterOnly
            ? ONE_CHAPTER_RANGE_RE.exec(text.slice(start + m[0].length))
            : null
        const verses =
          (lastIsVerse
            ? this.buildVerses(
                gs.chapter,
                gs.endChapterOnly ?? range?.groups?.["v2"],
              )
            : this.buildVerses(gs.v1, gs.v2)) || []
        const head = m[0] + (range?.[0] ?? "")
        const matchStr =
          head + this.takeVerseList(text, start + head.length, verses)

        push({
          match: matchStr,
          index: start,
          book,
          chapter: lastIsVerse ? 1 : startChapter,
          verses: verses.length ? verses : undefined,
        })
      }
    }

    // The book of a reference at `i` that names none: the last one named, if
    // the text only lists on from it, else the reader's current one.
    const bookAt = (i: number): string | undefined => {
      const last = explicitAnchors.filter(({ end }) => end <= i).at(-1)
      if (!last) return own
      return own && !SAME_BOOK_GAP_RE.test(text.slice(last.end, i))
        ? own
        : last.book
    }

    // -------- 4) Verse-only shorthand: "v.12" / "v.12-13" --------
    // Before the implicit refs, so a list's whole is this chapter's: in
    // "v.1-2.4-5", "2.4-5" is no chapter 2.
    if (currentBook && currentChapter != null) {
      this.verseOnlyRe.lastIndex = 0
      for (const m of text.matchAll(this.verseOnlyRe)) {
        const gs = m.groups as { v1: string; v2?: string } | undefined
        if (!gs) continue

        const s = m.index ?? 0
        const e = s + m[0].length
        if (overlaps(s, e)) continue

        const verses = this.buildVerses(gs.v1, gs.v2) ?? []
        push({
          match: m[0] + this.takeVerseList(text, e, verses),
          index: s,
          book: currentBook.trim(),
          chapter: currentChapter,
          verses,
        })
      }
    }

    // -------- 2) Implicit full refs: same-chapter or cross-chapter --------
    this.implicitFullRe.lastIndex = 0
    for (const m of text.matchAll(this.implicitFullRe)) {
      const gs = m.groups as
        | {
            chapter: string
            v1: string
            v2?: string
            endCh?: string
            endV?: string
          }
        | undefined
      if (!gs) continue

      const s = m.index ?? 0
      const e = s + m[0].length
      if (overlaps(s, e)) continue
      // "(v.24.32)" is verses 24 and 32 of this chapter (pass 4), not chapter
      // 24 of the book cited before it.
      if (/\bv\.?\s*$/i.test(text.slice(0, s))) continue
      if (UNIT_RE.test(text.slice(e))) continue

      const book = bookAt(s)
      if (!book) continue // no context: skip

      const startChapter = Number(gs.chapter)

      if (gs.endCh && gs.endV) {
        // Cross-chapter
        const { num: sv, part: sp } = this.parseNumPart(gs.v1)
        const endChapter = Number(gs.endCh)
        const { num: ev, part, lastPart } = this.parseNumPart(gs.endV)
        const ep = lastPart ?? part
        push({
          match: m[0],
          index: s,
          book,
          chapter: startChapter,
          crossChapter: {
            type: "crossChapterRange",
            startChapter,
            startVerse: sv,
            startPart: sp,
            endChapter,
            endVerse: ev,
            endPart: ep,
          },
        })
      } else {
        // Same-chapter. Its verse list is taken here, or "15,2.4.6" would give
        // the next pass "4.6", chapter 4.
        const verses = this.buildVerses(gs.v1, gs.v2) ?? []
        push({
          match: m[0] + this.takeVerseList(text, e, verses),
          index: s,
          book,
          chapter: startChapter,
          verses,
        })
      }
    }

    // -------- 3) Tail chapter-only after semicolon:  "; 104" --------
    this.tailChapterOnlyRe.lastIndex = 0
    for (const m of text.matchAll(this.tailChapterOnlyRe)) {
      const gs = m.groups as { tail: string; chapter: string } | undefined
      if (!gs) continue
      const innerOffset = m[0].indexOf(gs.tail)
      const s = (m.index ?? 0) + innerOffset
      const e = s + gs.tail.length
      if (overlaps(s, e)) continue
      // "…(v.13-48); 2) as boas obras": a ")" that closes no "(" ends a list
      // marker, not a chapter; "(Sl 103; 104)" closes one.
      if (text[e] === ")" && !this.insideParens(text, s)) continue

      const book = bookAt(s)
      if (!book) continue // no context: skip

      push({
        match: gs.tail, // "104" (no leading "; ")
        index: s,
        book,
        chapter: Number(gs.chapter),
      })
    }

    return out.sort((a, b) => a.index - b.index)
  }

  // ---- helpers --------------------------------------------------------------

  /** Whether a "(" before `index` is still open there. */
  private insideParens(text: string, index: number): boolean {
    let depth = 0
    for (const ch of text.slice(0, index)) {
      if (ch === "(") depth++
      else if (ch === ")" && depth > 0) depth--
    }
    return depth > 0
  }

  /**
   * More verses of a chapter, added to `verses`; returns the text they take.
   * After a comma, ", 12" or ", 12-14" ("Mt 5,3,4,5"); after a dot, the lists of
   * the notes ("Lc 6,2.7") and of liturgical leaflets ("Sl 94,1-2.6-7.8-9",
   * "Sl 78,1-2. 3-5"). The Índice's mark for a verse with a note may come
   * between them ("Mt 6,2 (n).5"), and the notes' own word ("17,1 nota.2.19"). A range is taken whole or not at all: no
   * backing off "1-2" to "1".
   */
  private takeVerseList(
    text: string,
    from: number,
    verses: VerseReference[],
  ): string {
    const listRe =
      /^(?:\s*\(n\)|\s+notas?(?=\.\d+(?!\d|\s*\p{Lu})))?(?:\s*,\s*|\.(?<spaced>\s)?)(?<v1>\d+(?:[a-f]{1,4})?)(?:\s*[-\u2010-\u2015\u2212]\s*(?<v2>\d+(?:[a-f]{1,4})?)|(?!\s*[-\u2010-\u2015\u2212]))(?!\d)/u
    // After a dot or a spaced comma, a number followed by ",5" or ":5" is a
    // new chapter ("Jo 3,16.4,5", "v.5, 6,1"); after a bare comma it is the
    // next verse ("Mt 5,3,4,5").
    const newChapterRe = /^[,:]\d/

    let taken = ""
    while (true) {
      const tail = text.slice(from + taken.length)
      const cm = listRe.exec(tail)
      if (!cm?.groups) break
      // A number that starts the next book's reference ("2 Cor 5,17").
      if (this.nextBookRe?.test(tail.replace(/^\s+notas?/, ""))) break
      const sep = cm[0].replace(/\(n\)|^\s+notas?/, "").trimStart()
      const looseSep = sep.startsWith(".") || /^,\s/.test(sep)
      if (looseSep && newChapterRe.test(tail.slice(cm[0].length))) break

      const nextVerses = this.buildVerses(cm.groups["v1"], cm.groups["v2"])
      if (!nextVerses) break
      verses.push(...nextVerses)
      taken += cm[0]
    }
    return taken
  }

  /**
   * "16" or "16b"; "16bc" (parts b to c) starts at its first part and ends at
   * its last, `lastPart`.
   */
  private parseNumPart(s: string): {
    num: number
    part?: VersePart
    lastPart?: VersePart
  } {
    const m = /^(\d+)([a-f]{1,4})?$/i.exec(s.trim())
    if (!m) return { num: Number(s) }
    const parts = (m[2] ?? "").toLowerCase()
    return {
      num: Number(m[1]),
      ...(parts ? { part: parts[0] as VersePart } : {}),
      ...(parts.length > 1 ? { lastPart: parts.at(-1) as VersePart } : {}),
    }
  }

  private buildVerses(v1?: string, v2?: string): VerseReference[] | undefined {
    if (!v1) return undefined
    const a = this.parseNumPart(v1)
    if (!v2 && a.lastPart) {
      return [
        {
          type: "range",
          start: a.num,
          startPart: a.part,
          end: a.num,
          endPart: a.lastPart,
        },
      ]
    }
    if (!v2) {
      return [
        { type: "single", verse: a.num, ...(a.part ? { part: a.part } : {}) },
      ]
    }
    const b = this.parseNumPart(v2)

    // Normalize reversed user input such as "20b-18a" into an increasing range
    // so downstream consumers can treat every range uniformly. The part
    // suffixes travel with their verse number when the bounds swap.
    // Compare the suffix when both bounds land on the same verse, so "20b-20a"
    // normalises like "20a-20b" instead of staying descending.
    const isReversed =
      a.num > b.num || (a.num === b.num && (a.part ?? "") > (b.part ?? ""))
    const startRef = isReversed ? b : a
    const endRef = isReversed ? a : b

    const range: Extract<VerseReference, { type: "range" }> = {
      type: "range",
      start: startRef.num,
      end: endRef.num,
    }

    if (startRef.part) range.startPart = startRef.part
    const endPart = endRef.lastPart ?? endRef.part
    if (endPart) range.endPart = endPart

    return [range]
  }
}
