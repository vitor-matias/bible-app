import { Injectable, inject } from "@angular/core"
import { BehaviorSubject, type Observable } from "rxjs"
import { placeReferences } from "../utils/chapter-references"
import { verseText } from "../utils/text-search"
import { printedNumber, verseRefValue } from "../utils/verse-ref"
import {
  type BibleReference,
  BibleReferenceService,
} from "./bible-reference.service"
import { BookService } from "./book.service"
import { OfflineDataService } from "./offline-data.service"

/** A passage that cites the verse being read. */
export type IncomingReference = {
  /** Identity, so the same citation is never listed twice. */
  key: string
  label: string
  /** The citing passage's book and chapter, to open it beside the reader's. */
  bookId: Book["id"]
  chapterNumber: Chapter["number"]
  /** The citing verse as stored, which the link does not name it by (Ester). */
  verse: Verse["number"]
  link: (string | number)[]
  queryParams: { verseStart: string | number } | null
  /** The span of the target this citation covers, for matching a verse. */
  fromVerse: Verse["number"]
  toVerse: Verse["number"]
  /**
   * Where the citation is printed: among the edition's cross references, or in
   * one of its footnotes. They are not the same claim, and a list that does
   * not say which leaves the reader to guess how much weight each carries.
   */
  source: "referência" | "nota"
  /** The start of the citing verse, so a row is a passage and not just a name. */
  excerpt: string
}

/** How much of a citing verse a row quotes. */
const EXCERPT_CHARS = 140

export type IndexState = "idle" | "building" | "ready" | "unavailable"

/**
 * Which passages cite a given verse — the other half of cross-reference
 * study, and the half the edition does not print. It prints what a passage
 * points to; it cannot print what points back without listing the whole Bible
 * under every verse.
 *
 * Answering it needs the entire corpus, so the index is built from the
 * offline cache rather than the network, and only when the reader asks for
 * it. The cache is filled automatically for installed apps; everywhere else
 * this reports "unavailable" rather than quietly downloading a Bible.
 *
 * Built once and held in memory: it is derived data, and rebuilding it costs
 * a pass over the corpus rather than a request.
 */
@Injectable({ providedIn: "root" })
export class ReverseReferencesService {
  private readonly bibleRef = inject(BibleReferenceService)
  private readonly bookService = inject(BookService)
  private readonly offlineData = inject(OfflineDataService)

  /** Keyed by `bookId:chapter`, since a citation names a chapter and a span. */
  private index: Map<string, IncomingReference[]> | null = null
  private building?: Promise<void>
  /** Counts resets: a build whose count is not the current one was overtaken. */
  private generation = 0
  private readonly stateSubject = new BehaviorSubject<IndexState>("idle")
  readonly state$: Observable<IndexState> = this.stateSubject.asObservable()

  get state(): IndexState {
    return this.stateSubject.value
  }

  /**
   * Builds the index if it is not built, using whatever the offline cache
   * holds. Safe to call repeatedly: concurrent callers share one build.
   */
  async ensureIndex(): Promise<void> {
    if (this.index) return
    if (this.building) return this.building

    const generation = this.generation
    this.stateSubject.next("building")
    const building = this.build(generation)
      .catch(() => {
        // A corpus that could not be read is one this cannot be built from.
        // Saying so, rather than staying "building", keeps "Citado em" from
        // loading for good — and, the index being unset, asking again later
        // rebuilds it.
        if (generation === this.generation)
          this.stateSubject.next("unavailable")
      })
      .finally(() => {
        // Not a newer build's promise, which a reset may have put there.
        if (this.building === building) this.building = undefined
      })
    this.building = building
    return building
  }

  /**
   * Forgets the index, for when the text it was built from has been removed:
   * what it would say next is "nothing cites this verse", which is not true.
   */
  reset(): void {
    // A build still reading the corpus would otherwise finish afterwards and
    // bring back an index of text that is gone.
    this.generation++
    this.index = null
    this.building = undefined
    this.stateSubject.next("idle")
  }

  /** The citations pointing at one verse, or [] while there is no index. */
  incomingFor(
    bookId: Book["id"],
    chapter: Chapter["number"],
    verse: Verse["number"],
  ): IncomingReference[] {
    const candidates = this.index?.get(`${bookId}:${chapter}`) ?? []
    // One row to a citing passage: the same passage may cite this verse in two
    // spans ("Lc 6,20-23" in its references and "Lc 6,20" in a note), each an
    // entry of its own in the index, and both cover the verse picked. The
    // cross reference is the stronger claim, so it is the one that stays.
    const byPassage = new Map<string, IncomingReference>()
    for (const entry of candidates) {
      if (verse < entry.fromVerse || verse > entry.toVerse) continue
      const passage = `${entry.bookId}:${entry.chapterNumber}:${entry.queryParams?.verseStart}`
      const kept = byPassage.get(passage)
      if (!kept || (kept.source === "nota" && entry.source === "referência")) {
        byPassage.set(passage, entry)
      }
    }
    return [...byPassage.values()]
  }

  private async build(generation: number): Promise<void> {
    const books = await this.offlineData.getCachedBooksAsync()
    // Reset while reading: what was read is not what is stored now.
    if (generation !== this.generation) return
    const hasCorpus = books.some((book) =>
      book.chapters?.some((chapter) => chapter.verses?.length),
    )
    if (!hasCorpus) {
      // Nothing to index. The reader is not offline-enabled, so the honest
      // answer is that this cannot be shown, not an empty result that reads
      // as "nothing cites this verse".
      this.stateSubject.next("unavailable")
      return
    }

    const index = new Map<string, IncomingReference[]>()

    for (const book of books) {
      for (const chapter of book.chapters ?? []) {
        // Placed, not read off the verse that stores them: a heading's
        // references sit in the payload of the verse before the passage, or
        // in verse 0, and citing that gave "Mateus 5,0" and the last verse of
        // the passage before the one doing the citing.
        for (const placed of placeReferences(chapter.verses ?? [])) {
          const extracted = this.bibleRef.extract(
            placed.part.text,
            book.id,
            chapter.number,
            { chapterRuns: true },
          )
          for (const [position, reference] of extracted.entries()) {
            // A division's heading opens with the range it covers —
            // "(1,1-2,23; ver Lc 1,5-2,52)". That is the division's extent,
            // not a citation: indexed, every verse of Matthew 1-2 was cited
            // by Matthew 1 itself.
            if (
              placed.underMajorHeading &&
              position === 0 &&
              this.bookService.findTypedBook(reference.book, { fullName: true })
                ?.id === book.id
            ) {
              continue
            }
            // A heading's references speak for the passage it opens; a
            // block in the run of a verse, for that verse.
            const citedFrom =
              placed.underHeading || placed.verse.number < 1
                ? placed.startsAt
                : placed.verse.number
            this.add(index, book, chapter, citedFrom, reference, "referência")
          }
        }
        // The footnotes cite Scripture too (the Rodapé tab links them), and a
        // verse cited only there is not one that "nothing cites". Read after
        // the cross references, so a passage that does both is listed once,
        // under the stronger claim.
        for (const footnoted of chapter.verses ?? []) {
          for (const part of footnoted.text ?? []) {
            if (part.type !== "footnote") continue
            for (const reference of this.bibleRef.extract(
              part.text,
              book.id,
              chapter.number,
              { chapterRuns: true },
            )) {
              this.add(
                index,
                book,
                chapter,
                Math.max(footnoted.number, 1),
                reference,
                "nota",
              )
            }
          }
        }
      }
    }

    this.index = index
    this.stateSubject.next("ready")
  }

  private add(
    index: Map<string, IncomingReference[]>,
    book: Book,
    chapter: Chapter,
    /** The verse the citing passage starts at. */
    citedFrom: Verse["number"],
    reference: BibleReference,
    via: IncomingReference["source"],
  ): void {
    // The book of the Bible the text names: "joao 3,16" is the Gospel, not the
    // introduction with the id "joao". One of no book is a parse artefact.
    const target = this.bookService.findTypedBook(reference.book, {
      fullName: true,
    })
    if (!target) return

    const source = `${book.id}:${chapter.number}:${citedFrom}`
    // Named and linked as printed, which is not always as stored (Ester).
    const citing = chapter.verses?.find((verse) => verse.number === citedFrom)
    const printed = citing ? printedNumber(citing) : citedFrom
    const verseStart = citing
      ? verseRefValue(citing, book.id, chapter.number)
      : citedFrom

    // A citation covers what it names, which is not always verses in one
    // chapter: "Mc 12" is a whole chapter, "Jb 38-39" a run of them, and
    // "Lc 1,5-2,52" runs out of the chapter it starts in. Indexed span by
    // span, so the citation is found from whichever verse the reader picks.
    for (const span of ReverseReferencesService.spansFor(reference)) {
      const targetKey = `${target.id}:${span.chapter}`
      const key = `${source}->${targetKey}:${span.from}-${span.to}`

      const entry: IncomingReference = {
        key,
        label: `${book.shortName} ${chapter.number},${printed}`,
        bookId: book.id,
        chapterNumber: chapter.number,
        verse: citedFrom,
        link: [
          "/",
          this.bookService.getUrlAbrv(book),
          this.bookService.getChapterUrlSegment(chapter.number),
        ],
        queryParams: { verseStart },
        fromVerse: span.from,
        toVerse: span.to,
        source: via,
        excerpt: ReverseReferencesService.excerptOf(chapter, citedFrom),
      }

      const existing = index.get(targetKey)
      if (existing) {
        existing.push(entry)
      } else {
        index.set(targetKey, [entry])
      }
    }
  }

  /** The first words of a verse, cut at a word, for a row to quote. */
  private static excerptOf(
    chapter: Chapter,
    verseNumber: Verse["number"],
  ): string {
    const found = chapter.verses?.find((verse) => verse.number === verseNumber)
    const text = found ? verseText(found) : ""
    if (text.length <= EXCERPT_CHARS) return text
    const cut = text.slice(0, EXCERPT_CHARS)
    return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 1))}…`
  }

  /**
   * The chapters a reference covers, and how much of each.
   *
   * A reference that names no verse covers its chapter entire; a run of whole
   * chapters covers each of them; a range that crosses a chapter boundary
   * covers the rest of the one it opens, all of any in between, and the start
   * of the one it closes in.
   */
  private static spansFor(
    reference: BibleReference,
  ): { chapter: Chapter["number"]; from: number; to: number }[] {
    const spans: { chapter: Chapter["number"]; from: number; to: number }[] = []
    const cross = reference.crossChapter
    if (cross) {
      const last = Math.min(cross.endChapter, cross.startChapter + MAX_SPAN)
      for (let chapter = cross.startChapter; chapter <= last; chapter++) {
        spans.push({
          chapter,
          from: chapter === cross.startChapter ? cross.startVerse : 1,
          to: chapter === cross.endChapter ? cross.endVerse : WHOLE_CHAPTER,
        })
      }
      return spans
    }

    if (reference.endChapter && reference.endChapter > reference.chapter) {
      const last = Math.min(reference.endChapter, reference.chapter + MAX_SPAN)
      for (let chapter = reference.chapter; chapter <= last; chapter++) {
        spans.push({ chapter, from: 1, to: WHOLE_CHAPTER })
      }
      return spans
    }

    // A list of verses in one chapter — "Mc 12,1.5-7" — covers each of them,
    // not just the first. (getVerseQueryParams answers where to *open* a
    // citation, which is its first verse, and says nothing of the rest.)
    const verses = reference.verses ?? []
    if (!verses.length) {
      return [{ chapter: reference.chapter, from: 1, to: WHOLE_CHAPTER }]
    }
    return verses.map((entry) =>
      entry.type === "range"
        ? { chapter: reference.chapter, from: entry.start, to: entry.end }
        : { chapter: reference.chapter, from: entry.verse, to: entry.verse },
    )
  }
}

/** Stands for "to the end of the chapter", whatever its last verse is. */
const WHOLE_CHAPTER = Number.MAX_SAFE_INTEGER

/** A guard against a mis-parsed range indexing the whole Bible. */
const MAX_SPAN = 150
