import {
  isAmbiguousPsalmNumber,
  liturgicalPsalmNumber,
  liturgicalPsalmNumberAt,
  pairedReference,
  parsePsalmPair,
  psalmFromLiturgical,
} from "./psalms"

// The table in the edition's introduction to the Psalms.
describe("psalm numbering", () => {
  it("gives the liturgical number where it differs", () => {
    expect(liturgicalPsalmNumber(23)).toBe("22")
    expect(liturgicalPsalmNumber(95)).toBe("94")
    expect(liturgicalPsalmNumber(10)).toBe("9")
    expect(liturgicalPsalmNumber(114)).toBe("113")
    expect(liturgicalPsalmNumber(115)).toBe("113")
    expect(liturgicalPsalmNumber(116)).toBe("114-115")
    expect(liturgicalPsalmNumber(117)).toBe("116")
    expect(liturgicalPsalmNumber(146)).toBe("145")
    expect(liturgicalPsalmNumber(147)).toBe("146-147")
  })

  it("names the half of a divided psalm a verse is in, not both", () => {
    expect(liturgicalPsalmNumberAt(116, 9)).toBe("114")
    expect(liturgicalPsalmNumberAt(116, 10)).toBe("115")
    expect(liturgicalPsalmNumberAt(147, 11)).toBe("146")
    expect(liturgicalPsalmNumberAt(147, 12)).toBe("147")
    // The liturgy runs Psalms 9 and 10, and 114 and 115, into one each: the
    // second is "B", or its verse would be taken for one of the first's.
    expect(liturgicalPsalmNumberAt(10, 5)).toBe("9B")
    expect(liturgicalPsalmNumberAt(115, 5)).toBe("113B")
    expect(liturgicalPsalmNumberAt(114, 5)).toBe("113")
    // Every other psalm has one number, whatever the verse.
    expect(liturgicalPsalmNumberAt(23, 5)).toBe("22")
    expect(liturgicalPsalmNumberAt(8, 5)).toBeNull()
  })

  it("agrees with where psalmFromLiturgical opens the halves", () => {
    for (const [psalm, liturgical] of [
      [116, 115],
      [147, 147],
    ]) {
      const { verse } = psalmFromLiturgical(liturgical) ?? { verse: 0 }
      expect(liturgicalPsalmNumberAt(psalm, verse)).toBe(String(liturgical))
      expect(liturgicalPsalmNumberAt(psalm, verse - 1)).toBe(
        String(liturgical - 1),
      )
    }
  })

  // What a citation says, a reader can paste back into the search.
  it("takes back the letter form it gives for a psalm the liturgy runs together", () => {
    expect(parsePsalmPair("Sl 9B (10)")?.psalm).toBe(10)
    expect(parsePsalmPair("Sl 113B (115)")?.psalm).toBe(115)
  })

  it("gives none where both numberings agree", () => {
    for (const psalm of [1, 8, 9, 148, 150]) {
      expect(liturgicalPsalmNumber(psalm), `${psalm}`).toBeNull()
    }
  })

  it("finds where a liturgical psalm begins in this edition", () => {
    expect(psalmFromLiturgical(22)).toEqual({ psalm: 23, verse: 1 })
    expect(psalmFromLiturgical(94)).toEqual({ psalm: 95, verse: 1 })
    expect(psalmFromLiturgical(9)).toEqual({ psalm: 9, verse: 1 })
    expect(psalmFromLiturgical(113)).toEqual({ psalm: 114, verse: 1 })
    expect(psalmFromLiturgical(114)).toEqual({ psalm: 116, verse: 1 })
    expect(psalmFromLiturgical(115)).toEqual({ psalm: 116, verse: 10 })
    expect(psalmFromLiturgical(116)).toEqual({ psalm: 117, verse: 1 })
    expect(psalmFromLiturgical(146)).toEqual({ psalm: 147, verse: 1 })
    expect(psalmFromLiturgical(147)).toEqual({ psalm: 147, verse: 12 })
    expect(psalmFromLiturgical(150)).toEqual({ psalm: 150, verse: 1 })
    expect(psalmFromLiturgical(151)).toBeNull()
  })

  it("round-trips every psalm the two numberings share", () => {
    for (let psalm = 1; psalm <= 150; psalm++) {
      const liturgical = liturgicalPsalmNumber(psalm)
      const first = Number((liturgical ?? String(psalm)).split("-")[0])
      expect(psalmFromLiturgical(first)?.psalm, `Psalm ${psalm}`).toBe(
        psalm === 10 ? 9 : psalm === 115 ? 114 : psalm,
      )
    }
  })

  it("knows which bare numbers could mean two psalms", () => {
    expect(isAmbiguousPsalmNumber(94)).toBe(true)
    expect(isAmbiguousPsalmNumber(23)).toBe(true)
    expect(isAmbiguousPsalmNumber(1)).toBe(false)
    expect(isAmbiguousPsalmNumber(9)).toBe(false)
    expect(isAmbiguousPsalmNumber(147)).toBe(false)
    expect(isAmbiguousPsalmNumber(150)).toBe(false)
  })

  describe("a psalm cited with both numbers", () => {
    it("opens this edition's number, whichever comes first", () => {
      expect(parsePsalmPair("Sl 94 (95), 1-2.6-7.8-9")).toEqual({
        psalm: 95,
        book: "Sl",
        rest: ", 1-2.6-7.8-9",
      })
      expect(parsePsalmPair("Salmo 23 (22)")).toEqual({
        psalm: 23,
        book: "Salmo",
        rest: "",
      })
      expect(parsePsalmPair("Sl 115 (116B), 12-13")?.psalm).toBe(116)
      expect(parsePsalmPair("Sl 113 (114)")?.psalm).toBe(114)
      expect(parsePsalmPair("Sl 1 (1)")?.psalm).toBe(1)
    })

    // The verses may follow the pair with a comma or not; either way the
    // reference needs one, or "Sl 23 (22) 1-6" reads as the psalm 231.
    it.each([
      ["Sl 94 (95), 1-2", "Sl 95,1-2"],
      ["Sl 94 (95),1-2", "Sl 95,1-2"],
      ["Sl 23 (22): 1-6", "Sl 23,1-6"],
      ["Sl 94 (95). 1-2", "Sl 95,1-2"],
      ["Sl 23 (22):1-6", "Sl 23,1-6"],
      ["Sl 23 (22) 1-6", "Sl 23,1-6"],
      ["Sl 23 (22) 1", "Sl 23,1"],
      ["Salmo 23 (22)", "Sl 23"],
      // Words, not verses: not turned into a reference to the psalm.
      ["Sl 94 (95) amor", "Sl 95amor"],
      ["Sl 94 (95), amor", "Sl 95,amor"],
    ])("names the reference of %j as %j", (text, reference) => {
      const pair = parsePsalmPair(text)
      expect(pair && pairedReference(pair, "Sl")).toBe(reference)
    })

    // As this app shows them: "Salmo 116 (114-115)".
    it("takes the range of a psalm the liturgy splits", () => {
      expect(parsePsalmPair("Sl 116 (114-115)")).toEqual({
        psalm: 116,
        book: "Sl",
        rest: "",
      })
      expect(parsePsalmPair("Sl 147 (146-147), 1-6")?.psalm).toBe(147)
      expect(parsePsalmPair("Sl 116 (113-115)")).toBeNull()
      expect(parsePsalmPair("Sl 116 (114-116)")).toBeNull()
    })

    // The liturgy's Psalm 115 is this edition's 116 from verse 10.
    it("starts at the half of a psalm the pair names", () => {
      expect(parsePsalmPair("Sl 115 (116B)")).toEqual({
        psalm: 116,
        book: "Sl",
        rest: "",
        verse: 10,
      })
      expect(parsePsalmPair("Sl 116 (115)")?.verse).toBe(10)
      expect(parsePsalmPair("Sl 114 (116A)")?.verse).toBeUndefined()
      // The liturgy's 147 is this edition's 147 from verse 12.
      expect(parsePsalmPair("Sl 147 (147B)")?.verse).toBe(12)
      expect(parsePsalmPair("Sl 146 (147A)")?.verse).toBeUndefined()
    })

    it("ignores numbers that don't name the same psalm", () => {
      expect(parsePsalmPair("Sl 94 (97)")).toBeNull()
      expect(parsePsalmPair("Sl 94")).toBeNull()
      expect(parsePsalmPair("Jo 3,16")).toBeNull()
    })
  })
})
