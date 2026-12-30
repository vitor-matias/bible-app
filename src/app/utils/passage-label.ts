import { isIndexBookmark } from "../pastoral-index-bookmarks"
import { liturgicalPsalmNumber, PSALMS_BOOK_ID } from "./psalms"
import { linkedVerses, parseVerseRef } from "./verse-ref"

type NamedBook = Pick<Book, "id" | "shortName">

/**
 * A passage as the text cites it, with a comma before the verse: "Lucas 2,32",
 * "Marcos 1". A psalm is named one at a time, with the liturgical number the
 * edition prints in parentheses where it differs: "Salmo 23 (22),4".
 */
export function passageLabel(
  book: NamedBook,
  chapter: number,
  verse?: number | string,
): string {
  const verses = verse !== undefined && verse !== "" ? `,${verse}` : ""
  if (book.id === PSALMS_BOOK_ID && chapter > 0) {
    const liturgical = liturgicalPsalmNumber(chapter)
    return `Salmo ${chapter}${liturgical ? ` (${liturgical})` : ""}${verses}`
  }
  return `${book.shortName} ${chapter}${verses}`
}

/**
 * What a share sends before its link: the passage the link opens, its verses
 * read from the link's query ("Mateus 5,3-12", "Mateus 5", "Mateus
 * Introdução", or a standalone introduction's name).
 */
export function sharedPassage(
  book: NamedBook & Pick<Book, "name" | "introSlug">,
  chapter: number,
  search: string,
): string {
  if (book.introSlug) return book.name
  if (chapter === 0) return `${book.shortName} Introdução`
  const params = new URLSearchParams(search)
  // As printed, which an addition's letter ("A1") is no part of.
  const start = parseVerseRef(params.get("verseStart"))?.number ?? 0
  const end = parseVerseRef(params.get("verseEnd"))?.number ?? 0
  const verses =
    start > 0
      ? (linkedVerses(params.get("verses"), params.get("verseStart")) ??
        (end > start ? `${start}-${end}` : `${start}`))
      : undefined
  return passageLabel(book, chapter, verses)
}

/**
 * Shorter forms of the same, longest first, for a toolbar too narrow for the
 * name: the book abbreviated as the text's own references are ("Dt 3",
 * "Gn Intro"), and a psalm, last, without its liturgical number ("Sl 23 (22)",
 * "Sl 23").
 */
export function passageShortLabels(
  book: Pick<Book, "id" | "abrv">,
  chapter: number,
): string[] {
  const abbreviated = `${cleanAbbreviation(book.abrv)} ${chapter === 0 ? "Intro" : chapter}`
  const liturgical =
    book.id === PSALMS_BOOK_ID && chapter > 0
      ? liturgicalPsalmNumber(chapter)
      : null
  return liturgical
    ? [`${abbreviated} (${liturgical})`, abbreviated]
    : [abbreviated]
}

/**
 * What a problem report is about, as the passage button names it: "Salmo 34
 * (33)", "Mateus Introdução", or just the page ("Sobre a Bíblia").
 */
export function reportSubject(book: NamedBook, chapter: number): string {
  // Neither has chapters: "Sobre a Bíblia", "Amor", not "… 1".
  if (book.id === "about" || isIndexBookmark(book.id)) return book.shortName
  return chapter === 0
    ? `${book.shortName} Introdução`
    : passageLabel(book, chapter)
}

/**
 * A book's introduction, by the book's full name: "Introdução ao Livro do
 * Génesis", "Introdução ao Evangelho de São Mateus". The letters' names are
 * feminine ("Carta aos Romanos", "Primeira Carta aos Coríntios"): "à".
 */
export function introductionTitle(book: Pick<Book, "name">): string {
  const feminine = /^(Carta|Primeira|Segunda|Terceira) /.test(book.name)
  return `Introdução ${feminine ? "à" : "ao"} ${book.name}`
}

/**
 * A chapter's title as the pickers list it, after the chapter's number. The
 * edition numbers the sections of a book's outline ("2. Jesus Revela a Sua
 * Divindade" over Jo\u00e3o 5), which read there as a second chapter number.
 */
export function chapterTitle(title: string): string {
  return title.replace(/^\d+\.\s+/, "")
}

/** The API's abbreviations carry stray spaces and byte-order marks ("Tg \ufeff"). */
export function cleanAbbreviation(abrv: string): string {
  return abrv.replace(/[\s\ufeff]+/g, " ").trim()
}

/**
 * The same, for VoiceOver, which would read the parentheses as an aside:
 * "Salmo 23, na liturgia 22".
 */
export function passageSpokenLabel(
  book: NamedBook & Pick<Book, "name">,
  chapter: number,
): string {
  if (book.id === PSALMS_BOOK_ID && chapter > 0) {
    const liturgical = liturgicalPsalmNumber(chapter)
    return liturgical
      ? `Salmo ${chapter}, na liturgia ${liturgical.replace("-", " e ")}`
      : `Salmo ${chapter}`
  }
  return `${book.name} ${chapter}`
}

/** What a chapter's page is called: its heading, and its printed title. */
export function pageHeading(
  book: { id: string; name: string; introSlug?: string },
  chapter: number,
): string {
  // The home page, and a standalone introduction, are named after themselves.
  if (book.id === "about" || book.introSlug) return book.name
  return chapter === 0 ? `${book.name} Introdução` : `${book.name} ${chapter}`
}
