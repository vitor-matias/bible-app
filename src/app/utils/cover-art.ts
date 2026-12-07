import { liturgicalPsalmNumber, PSALMS_BOOK_ID } from "./psalms"

/**
 * What the apps draw as the system's artwork for what plays (lock screen,
 * Control Center, the notification): cover-art/SPEC.md. The web says what
 * the card shows; each app draws it, as the page may be asleep.
 */
/** Who speaks in an episode; `instagram` is the handle without the "@". */
export interface Speaker {
  name: string
  instagram?: string
}

export type CoverArt =
  | {
      kind: "chapter"
      /** The part of the Bible: the card's colour (SPEC §2). */
      colourway: Colourway
      /** The book as the title shows it: "Génesis", "Salmo". */
      book: string
      chapter: number
      /** A psalm's liturgical number, "18" or "114-115" (SPEC §2.1). */
      liturgical?: string
      /** The tall card names them; none drawn when absent. */
      speakers?: Speaker[]
      /** Before the names: «Leitura por» (owner). */
      credit?: string
    }
  | {
      kind: "plan"
      /** "DIA 15"; none for an introduction (a fractional day). */
      day?: number
      stage: "intro" | "reading" | "reflection" | "prayer"
      /** "Génesis 30", "Reflexão", "Introdução". */
      title: string
      /** "2.ª de 3 leituras", the day's theme, the podcast's tagline. */
      subtitle?: string
      speakers?: Speaker[]
      /** Before the names, by stage: «Leitura por», «Reflexão de» (owner). */
      credit?: string
    }

export type Colourway =
  | "pentateuch"
  | "historical"
  | "wisdom"
  | "prophets"
  | "gospels"
  | "letters"
  | "apocalypse"

const BOOKS: Record<Colourway, string[]> = {
  pentateuch: ["gen", "exo", "lev", "num", "deu"],
  historical: [
    "jos",
    "jdg",
    "rut",
    "1sa",
    "2sa",
    "1ki",
    "2ki",
    "1ch",
    "2ch",
    "ezr",
    "neh",
    "tob",
    "jdt",
    "est",
    "1ma",
    "2ma",
  ],
  wisdom: ["job", "psa", "pro", "ecc", "sng", "wis", "sir"],
  prophets: [
    "isa",
    "jer",
    "lam",
    "bar",
    "ezk",
    "dan",
    "hos",
    "jol",
    "amo",
    "oba",
    "jon",
    "mic",
    "nam",
    "hab",
    "zep",
    "hag",
    "zec",
    "mal",
  ],
  gospels: ["mat", "mrk", "luk", "jhn"],
  letters: [
    "act",
    "rom",
    "1co",
    "2co",
    "gal",
    "eph",
    "php",
    "col",
    "1th",
    "2th",
    "1ti",
    "2ti",
    "tit",
    "phm",
    "heb",
    "jas",
    "1pe",
    "2pe",
    "1jn",
    "2jn",
    "3jn",
    "jud",
  ],
  apocalypse: ["rev"],
}

const COLOURWAY = new Map(
  Object.entries(BOOKS).flatMap(([colourway, ids]) =>
    ids.map((id) => [id, colourway as Colourway]),
  ),
)

/** The part of the Bible a book is in; the Pentateuch's for one unknown. */
export const colourwayOf = (bookId: string): Colourway =>
  COLOURWAY.get(bookId) ?? "pentateuch"

/** A chapter heard on its own: its part's colour, the book, the number. */
export const chapterArt = (
  bookId: string,
  bookName: string,
  chapter: number,
  speakers?: Speaker[],
): Extract<CoverArt, { kind: "chapter" }> => {
  const psalm = bookId === PSALMS_BOOK_ID
  const liturgical = psalm ? liturgicalPsalmNumber(chapter) : null
  return {
    kind: "chapter",
    colourway: colourwayOf(bookId),
    // One psalm, not the book: "Salmo 19", as the reader names it.
    book: psalm ? "Salmo" : bookName,
    chapter,
    ...(liturgical && { liturgical }),
    ...(speakers?.length && { speakers, credit: creditFor("reading") }),
  }
}

/**
 * Who is speaking now, of an episode's speakers (the reader first): in the
 * intro, a reading or the prayer only the reader (owner: «during readings
 * only francisco speaks», «francisco makes the intros», he prays too); in the
 * reflection the others, the day's priest or guests (all, if none else).
 */
export const speakingNow = (
  speakers: Speaker[] | undefined,
  reader: boolean,
): Speaker[] | undefined => {
  if (!speakers?.length) return undefined
  if (reader) return speakers.slice(0, 1)
  return speakers.length > 1 ? speakers.slice(1) : speakers
}

/** What the speakers do in a stage, before their names on the tall card (owner). */
export const creditFor = (
  stage: "intro" | "reading" | "reflection" | "prayer",
): string =>
  ({
    intro: "Introdução de",
    reading: "Leitura por",
    reflection: "Reflexão de",
    prayer: "Oração de",
  })[stage]
