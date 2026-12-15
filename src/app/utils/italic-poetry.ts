import { NEW_TESTAMENT_GROUPS } from "../bible-canon"

const NEW_TESTAMENT = new Set(
  NEW_TESTAMENT_GROUPS.flatMap((group) => group.books),
)

/**
 * New Testament lines that are set as poetry but quote nobody, as [chapter,
 * first verse, last verse]. Read off the printed book: the genealogy in Mt 1,
 * the Beatitudes in Mt 5, Rm 8, 1Cor 13 and Fl 2. The others follow by
 * analogy, still to be checked there.
 */
const UPRIGHT: Readonly<Record<string, [number, number, number][]>> = {
  mat: [
    [1, 2, 16],
    [5, 3, 10],
  ],
  luk: [[6, 20, 26]],
  rom: [
    [8, 35, 39],
    [11, 33, 33],
    [11, 36, 36],
  ],
  "1co": [[13, 1, 13]],
  "2co": [
    [6, 4, 10],
    [7, 11, 11],
    [9, 6, 6],
    [11, 26, 27],
  ],
  eph: [
    [1, 3, 14],
    [4, 4, 6],
  ],
  php: [[2, 6, 11]],
  col: [[1, 15, 20]],
  "1ti": [
    [1, 17, 17],
    [2, 5, 6],
    [3, 16, 16],
    [6, 15, 16],
  ],
  "2ti": [[2, 11, 13]],
  tit: [[2, 11, 13]],
  "1pe": [
    [1, 3, 5],
    [2, 21, 21],
    [2, 23, 25],
    [3, 18, 18],
  ],
  "1jn": [
    [1, 1, 4],
    [2, 13, 14],
  ],
}

/**
 * Whether the printed edition sets a verse's poetry in italics. The text's
 * source doesn't record it, so it was read off the book: the Old Testament and
 * Revelation (Ap 5 and 18) are upright; the Gospels and Acts (the Magnificat,
 * the Our Father, Jo 1, Lc 3, Act 15) and the Scripture the letters quote
 * (Rm 3 and 4) are italic.
 *
 * shortcut: whole verses of poetry only. The book also sets single quoted
 * words in italics (Fl 2,10-11, and prose as in Mt 1,23 and Mt 5,27); those
 * need marks in the text's source.
 */
export function hasItalicPoetry(
  verse: Pick<Verse, "bookId" | "chapterNumber" | "number">,
): boolean {
  if (!NEW_TESTAMENT.has(verse.bookId) || verse.bookId === "rev") return false
  return !UPRIGHT[verse.bookId]?.some(
    ([chapter, from, to]) =>
      chapter === verse.chapterNumber &&
      from <= verse.number &&
      verse.number <= to,
  )
}
