import { chapterArt, colourwayOf } from "./cover-art"

// The API's 73 book ids (/v1/books), the Portuguese Catholic canon.
const BOOK_IDS =
  "gen exo lev num deu jos jdg rut 1sa 2sa 1ki 2ki 1ch 2ch ezr neh est job psa pro ecc sng isa jer lam ezk dan hos jol amo oba jon mic nam hab zep hag mal zec mat mrk luk jhn act rom 1co 2co gal eph php col 1th 2th 1ti 2ti tit phm heb jas 1pe 2pe 1jn 2jn 3jn jud rev tob jdt wis sir bar 1ma 2ma".split(
    " ",
  )

describe("cover art", () => {
  it("gives every book of the canon the colour of its part of the Bible", () => {
    const counts: Record<string, number> = {}
    for (const id of BOOK_IDS) {
      const colourway = colourwayOf(id)
      counts[colourway] = (counts[colourway] ?? 0) + 1
    }
    expect(counts).toEqual({
      pentateuch: 5,
      historical: 16,
      wisdom: 7,
      prophets: 18,
      gospels: 4,
      letters: 22,
      apocalypse: 1,
    })
    // The deuterocanonicals in their groups.
    expect(colourwayOf("tob")).toBe("historical")
    expect(colourwayOf("sir")).toBe("wisdom")
    expect(colourwayOf("bar")).toBe("prophets")
  })

  it("names a psalm as one, with its liturgical number", () => {
    expect(chapterArt("psa", "Salmos", 19)).toEqual({
      kind: "chapter",
      colourway: "wisdom",
      book: "Salmo",
      chapter: 19,
      liturgical: "18",
    })
    // Where both numberings agree, none.
    expect(chapterArt("psa", "Salmos", 150).liturgical).toBeUndefined()
    expect(chapterArt("gen", "Génesis", 15)).toEqual({
      kind: "chapter",
      colourway: "pentateuch",
      book: "Génesis",
      chapter: 15,
    })
  })
})
