import {
  foldText,
  highlightWords,
  passageText,
  searchWords,
  verseLines,
  verseText,
} from "./text-search"

describe("a passage copied or shared", () => {
  const verse = (number: number, ...text: [string, string][]) =>
    ({
      number,
      text: text.map(([type, words]) => ({ type, text: words })),
    }) as Verse
  const prose = [
    verse(14, ["text", "Assim como Moisés"]),
    verse(15, ["text", "a fim de que"], ["paragraph", "\n"]),
    verse(16, ["text", "Tanto amou Deus"]),
    verse(17, ["text", "De facto"], ["section", "Título"], ["paragraph", "\n"]),
    verse(18, ["text", "Depois disto"]),
  ]
  const psalm = [
    verse(1, ["quote", "\u200b"], ["text", "um"], ["quote", "dois"]),
    verse(
      2,
      ["quote", "\u200b"],
      ["text", "três"],
      ["quote", "quatro"],
      ["paragraph", "\n"],
    ),
    verse(3, ["quote", "\u200b"], ["text", "cinco"]),
  ]

  it("keeps the paragraphs of prose", () => {
    expect(passageText(prose, prose)).toBe(
      "Assim como Moisés a fim de que\n\nTanto amou Deus De facto\n\nDepois disto",
    )
  })

  it("keeps the lines and the stanzas of poetry", () => {
    expect(passageText(psalm, psalm)).toBe("um\ndois\ntrês\nquatro\n\ncinco")
  })

  it("runs prose on up to the line of verse it introduces", () => {
    const mixed = [
      verse(1, ["text", "Subiu."]),
      verse(2, ["text", "Disse:"]),
      ...psalm,
    ]
    expect(passageText(mixed, mixed.slice(0, 3))).toBe(
      "Subiu. Disse:\num\ndois",
    )
  })

  it("marks the verses left out between two", () => {
    expect(passageText(prose, [prose[0], prose[2], prose[3]])).toBe(
      "Assim como Moisés […] Tanto amou Deus De facto",
    )
    expect(passageText(psalm, [psalm[0], psalm[2]])).toBe(
      "um\ndois\n[…]\ncinco",
    )
  })
})

describe("text search", () => {
  // The edition splits "Senhor" into a run of its own (small capitals), and
  // lines of verse into quotes: Daniel 3,72.
  it("joins a verse's runs and lines as the text has them", () => {
    expect(
      verseText({
        bookId: "dan",
        chapterNumber: 3,
        number: 72,
        text: [
          { type: "quote", text: "\u200b", identLevel: 1 },
          { type: "text", text: "Luz e trevas, bendizei o " },
          { type: "text", text: "Senhor" },
          { type: "text", text: ":" },
          {
            type: "quote",
            text: "– a Ele a glória e o louvor eternamente!",
            identLevel: 1,
          },
        ],
      } as Verse),
    ).toBe(
      "Luz e trevas, bendizei o Senhor: – a Ele a glória e o louvor eternamente!",
    )
  })

  it("keeps the text a paragraph carries", () => {
    expect(
      verseText({
        bookId: "jhn",
        chapterNumber: 1,
        number: 1,
        text: [
          { type: "text", text: "No princípio" },
          { type: "paragraph", text: "\n" },
          { type: "paragraph", text: "havia o Verbo" },
        ],
      } as Verse),
    ).toBe("No princípio havia o Verbo")
  })

  // Offline, Ez 34,10 read «…para eles.’»Senhor é o Bom Pastor».
  it("leaves out the heading that ends a verse", () => {
    expect(
      verseText({
        bookId: "ezk",
        chapterNumber: 34,
        number: 10,
        text: [
          { type: "text", text: "Uma presa para eles.’»" },
          { type: "section", tag: "s2", text: "O " },
          { type: "text", text: "Senhor", allCaps: true },
          { type: "text", text: " é o Bom Pastor" },
          { type: "paragraph", text: "\n" },
        ],
      } as Verse),
    ).toBe("Uma presa para eles.’»")
  })

  // The one splitting search's text and the psalms' first lines share.
  it("gives a verse's lines, marking where paragraphs start", () => {
    expect(
      verseLines({
        bookId: "psa",
        chapterNumber: 23,
        number: 1,
        text: [
          { type: "text", text: "Salmo de David." },
          { type: "paragraph", text: "" },
          { type: "quote", text: "O ", identLevel: 1 },
          { type: "text", text: "Senhor" },
          { type: "text", text: " é o meu pastor:\u200b " },
        ],
      } as Verse),
    ).toEqual([
      { text: "Salmo de David.", paragraph: false },
      { text: "", paragraph: true },
      { text: "O Senhor é o meu pastor:", paragraph: false },
    ])
  })

  it("folds case and accents", () => {
    expect(foldText("Misericórdia, CÉU")).toBe("misericordia, ceu")
  })

  it("looks for the query's words, leaving out one-letter ones", () => {
    expect(searchWords("Deus é amor")).toEqual(["deus", "amor"])
    expect(searchWords("  Pai nosso, que estás no Céu ")).toEqual([
      "pai",
      "nosso",
      "que",
      "estas",
      "no",
      "ceu",
    ])
    expect(searchWords("é")).toEqual(["e"])
    expect(searchWords(" , ")).toEqual([])
    expect(searchWords("Mateus 5")).toEqual(["mateus"])
    expect(searchWords("Mateus 5", true)).toEqual(["mateus", "5"])
  })

  describe("marking matches", () => {
    const marked = (text: string, query: string) =>
      highlightWords(text, query)
        .filter((segment) => segment.highlight)
        .map((segment) => segment.text)

    it("whatever the accents", () => {
      expect(marked("Felizes os misericordiosos", "misericórdia")).toEqual([])
      expect(marked("Felizes os misericordiosos", "misericordiosos")).toEqual([
        "misericordiosos",
      ])
      expect(marked("Tende misericórdia de mim", "misericordia")).toEqual([
        "misericórdia",
      ])
    })

    it("only where words begin", () => {
      expect(marked("A Luz reluz nas luzes", "luz")).toEqual(["Luz", "luzes"])
    })

    // Amós 2,9 showed "amor" marked inside "amorreus".
    it("whole words, their plurals and feminines, not longer words", () => {
      expect(
        marked("Exterminei os amorreus, mas o amor e os amores", "amor"),
      ).toEqual(["amor", "amores"])
      expect(marked("O pai e a mãe, os pais", "pai")).toEqual(["pai", "pais"])
      expect(marked("o Senhor e a senhora", "senhor")).toEqual([
        "Senhor",
        "senhora",
      ])
      expect(marked("Exterminei os amorreus, que eram altos", "amor")).toEqual([
        "amor",
      ])
    })

    // Searching runs on a pause in typing: «miseric» found verses, and their
    // words only began with it.
    it("the start of words for a query typed halfway", () => {
      expect(marked("Tende misericórdia de mim", "miseric")).toEqual([
        "miseric",
      ])
      expect(marked("Abraão e Sara, em Jerusalém", "abra jerusal")).toEqual([
        "Abra",
        "Jerusal",
      ])
    })

    it("each word, not the whole phrase", () => {
      expect(marked("Pai nosso, que estás no Céu", "pai céu")).toEqual([
        "Pai",
        "Céu",
      ])
    })

    it("leaving short words unmarked when longer ones are there", () => {
      expect(marked("Deus é amor", "Deus é amor")).toEqual(["Deus", "amor"])
    })

    it("keeping the text whole", () => {
      const text = "O Senhor é o meu pastor: nada me falta."
      expect(
        highlightWords(text, "pastor")
          .map((segment) => segment.text)
          .join(""),
      ).toBe(text)
    })
  })
})
