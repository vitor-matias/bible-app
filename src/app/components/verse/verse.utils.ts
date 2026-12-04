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
  const refs = bibleRef.extract(text, bookId, chapter)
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

export function getVerseQueryParams(
  verses?: VerseReference[],
  crossChapter?: CrossChapterRange,
): { verseStart: number; verseEnd?: number } | null {
  if (crossChapter) {
    return { verseStart: crossChapter.startVerse }
  }

  if (!verses?.length) return null
  // "18,21-25.32-35": the reader takes one range, so the citation spans all
  // its verses rather than dropping the ones after the first.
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
  return { verseStart, verseEnd: Math.max(...bounds) }
}
