import type { Citation, VerseLink } from "../services/marks.service"
import { passageLabel } from "./passage-label"
import { printedNumber, verseRefValue } from "./verse-ref"
import { selectionRuns, selectionVerses } from "./verse-selection"

/** verseStart and verseEnd that open the verses of a chapter. */
export function verseLink(
  book: Book,
  chapter: number,
  verses: readonly Verse[],
): VerseLink {
  const ref = (verse: Verse) => verseRefValue(verse, book.id, chapter)
  // From the lowest printed number to the highest, as the citation runs:
  // Zc 3 stores 9a, 8, 9b, 10, and its first and last chosen made a link
  // that ran backwards (9 to 8) or left 8 out.
  const byPrinted = [...verses].sort(
    (a, b) => printedNumber(a) - printedNumber(b),
  )
  const first = byPrinted[0]
  const last = byPrinted[byPrinted.length - 1]
  const start = ref(first)
  const end = ref(last)
  // The reader reads the end in the start's numbering: from an addition
  // ("A17") into the chapter's own verses ("1") it would stop inside the
  // addition. Such a link opens at the first verse read, whose printed
  // number (17) may be higher than the rest's.
  // Every verse chosen: the ends by printed number may both be the chapter's
  // own with an addition's verse between them.
  if (new Set(verses.map((verse) => typeof ref(verse))).size > 1) {
    return { verseStart: ref(verses[0]) }
  }
  return last !== first
    ? { verseStart: start, verseEnd: end }
    : { verseStart: start }
}

/**
 * The citation of `chosen` verses of any chapter: its label ("Mateus 5,3-5")
 * and the link that opens them. `chapterVerses` are all the chapter's verses.
 */
export function citationFor(
  book: Book,
  chapter: number,
  chapterVerses: readonly Verse[],
  chosen: readonly Verse[],
): Citation | undefined {
  if (!chosen.length) return undefined
  return {
    label: passageLabel(book, chapter, selectionVerses(chapterVerses, chosen)),
    // A link holds one run: of verses apart (3 and 5), one over all would
    // light up those between them too. It opens the first.
    link: verseLink(book, chapter, selectionRuns(chapterVerses, chosen)[0]),
  }
}
