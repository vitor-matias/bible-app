import {
  type BibleReference,
  BibleReferenceService,
  type CrossChapterRange,
  type VerseReference,
} from "../../services/bible-reference.service"

/** Splits text into plain runs and the references found in it. `chapter`
 *  resolves bare verse references ("8-9") in footnotes to the verse's chapter. */
export function parseReferences(
  bibleRef: BibleReferenceService,
  text: string,
  bookId: string,
  chapter?: number,
): (string | BibleReference)[] {
  // "Jb 38-39" is one link, to the first of its chapters.
  const refs = bibleRef.extract(text, bookId, chapter, { chapterRuns: true })
  if (!refs.length) return [text]

  const parts: (string | BibleReference)[] = []
  let lastIdx = 0
  for (const ref of refs) {
    if (ref.index > lastIdx) {
      parts.push(text.slice(lastIdx, ref.index))
    }
    parts.push(ref)
    lastIdx = ref.index + ref.match.length
  }
  if (lastIdx < text.length) {
    parts.push(text.slice(lastIdx))
  }
  return parts
}

/** The references of each "references" part of a verse, by part index. */
export function computeParsedReferences(
  bibleRef: BibleReferenceService,
  data: Pick<Verse, "text" | "bookId">,
): Map<number, (string | BibleReference)[]> {
  const map = new Map<number, (string | BibleReference)[]>()
  data.text.forEach((t, i) => {
    if (t.type === "references") {
      map.set(i, parseReferences(bibleRef, t.text, data.bookId))
    }
  })
  return map
}

/** More than the longest chapter has (176). */
const MAX_VERSES = 200

/** What opens a citation's verses in the reader (see parseVerseEnd). */
export function getVerseQueryParams(
  verses?: VerseReference[],
  crossChapter?: CrossChapterRange,
): { verseStart: number; verseEnd?: number; verses?: string } | null {
  if (crossChapter) {
    const { startChapter, startVerse, endChapter, endVerse } = crossChapter
    // "15,11-15,20" is 15,11-20, and "16,5-15,3" a slip: only its start holds.
    if (endChapter === startChapter) {
      return {
        verseStart: Math.min(startVerse, endVerse),
        verseEnd: Math.max(startVerse, endVerse),
      }
    }
    if (endChapter < startChapter) return { verseStart: startVerse }
    return {
      verseStart: startVerse,
      verses: `${startVerse}-${endChapter},${endVerse}`,
    }
  }

  if (!verses?.length) return null
  // "18,21-25.32-35": the range spans all its verses, and `verses` names
  // those the citation does.
  const bounds = verses.flatMap((v) =>
    v.type === "single"
      ? [v.verse]
      : v.type === "range"
        ? [v.start, v.end]
        : [],
  )
  if (!bounds.length) return null
  const verseStart = Math.min(...bounds)
  if (verses.length === 1 && verses[0].type === "single") return { verseStart }
  const verseEnd = Math.max(...bounds)
  const named = new Set(
    verses.flatMap((v) => {
      const start = v.type === "single" ? v.verse : v.start
      const end = v.type === "single" ? v.verse : v.end
      return Array.from(
        { length: Math.min(end - start, MAX_VERSES) + 1 },
        (_, i) => start + i,
      )
    }),
  )
  if (named.size > verseEnd - verseStart) return { verseStart, verseEnd }
  const list = verses
    // "9bc" is a range within one verse: written "9", not "9-9".
    .map((v) =>
      v.type === "single"
        ? v.verse
        : v.start === v.end
          ? v.start
          : `${v.start}-${v.end}`,
    )
    .join(".")
  return { verseStart, verseEnd, verses: list }
}
