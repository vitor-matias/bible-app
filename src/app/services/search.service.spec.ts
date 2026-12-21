import { TestBed } from "@angular/core/testing"
import { firstValueFrom, of, ReplaySubject, throwError } from "rxjs"
import { createSpyObj, type SpyObj } from "../testing/spy-obj"
import { BibleApiService } from "./bible-api.service"
import { BibleReferenceService } from "./bible-reference.service"
import { BookService } from "./book.service"
import { NetworkService } from "./network.service"
import { OfflineSearchService } from "./offline-search.service"
import { SearchService } from "./search.service"

const MATTHEW = { id: "mat", abrv: "Mt", shortName: "Mateus" } as Book
const PSALMS = {
  id: "psa",
  abrv: "Sl",
  shortName: "Salmos",
} as Book
const PENTATEUCH = {
  id: "pentateuco",
  abrv: "pentateuco",
  shortName: "Introdução ao Pentateuco",
  introSlug: "pentateuco",
} as Book

const chapterOf = (count: number) =>
  ({
    verses: Array.from({ length: count }, (_, i) => ({ number: i + 1 })),
  }) as Chapter

/** Ben Sira 1 as stored: the prologue's lines as 1-8, then 1-30 as 9-38. */
const SIRACH_ONE = {
  verses: [
    ...[1, 5, 10, 15, 20, 25, 30, 35].map((label, i) => [i + 1, label]),
    ...Array.from({ length: 30 }, (_, i) => [i + 9, i + 1]),
  ].map(([number, label]) => ({
    number,
    numberLabel: `${label}`,
    bookId: "sir",
    chapterNumber: 1,
  })),
} as Chapter

describe("SearchService", () => {
  let service: SearchService
  let api: SpyObj<BibleApiService>
  let references: SpyObj<BibleReferenceService>
  let booksLoaded: ReplaySubject<Book[]>
  let bookService: SpyObj<BookService>
  let network: { isOffline: boolean }
  let offline: SpyObj<OfflineSearchService>

  beforeEach(() => {
    booksLoaded = new ReplaySubject<Book[]>(1)
    booksLoaded.next([MATTHEW])
    api = createSpyObj<BibleApiService>("BibleApiService", [
      "getVerse",
      "getChapter",
      "search",
    ])
    api.getChapter.mockReturnValue(of(chapterOf(40)))
    references = createSpyObj<BibleReferenceService>("BibleReferenceService", [
      "destinationOf",
    ])
    references.destinationOf.mockReturnValue(null)
    network = { isOffline: false }
    offline = createSpyObj<OfflineSearchService>("OfflineSearchService", [
      "search",
    ])
    const books = createSpyObj<BookService>(
      "BookService",
      ["findBook", "findTypedBook", "getUrlAbrv", "getChapterUrlSegment"],
      { books$: booksLoaded.asObservable() },
    )
    bookService = books
    books.findBook.mockReturnValue(MATTHEW)
    books.findTypedBook.mockReturnValue(undefined)
    books.getUrlAbrv.mockImplementation((book: Book) => book.abrv.toLowerCase())
    books.getChapterUrlSegment.mockImplementation((chapter: number) =>
      String(chapter),
    )

    TestBed.configureTestingModule({
      providers: [
        SearchService,
        { provide: BibleApiService, useValue: api },
        { provide: BibleReferenceService, useValue: references },
        { provide: BookService, useValue: books },
        { provide: NetworkService, useValue: network },
        { provide: OfflineSearchService, useValue: offline },
      ],
    })
    service = TestBed.inject(SearchService)
  })

  it("answers a reference with where to go, once it knows it is there", async () => {
    references.destinationOf.mockReturnValue({
      book: MATTHEW,
      chapter: 22,
      verseStart: 37,
    })

    const outcome = await firstValueFrom(service.run(" Mt 22,37 "))

    expect(api.getChapter).toHaveBeenCalledExactlyOnceWith("mat", 22)
    expect(api.search).not.toHaveBeenCalled()
    expect(outcome).toEqual({
      kind: "destination",
      label: "Mateus 22,37",
      link: ["/", "mt", "22"],
      queryParams: { verseStart: 37 },
    })
  })

  it("answers a reference to a verse that is not there as missing", async () => {
    references.destinationOf.mockReturnValue({ book: MATTHEW, chapter: 40 })
    api.getVerse.mockReturnValue(throwError(() => ({ status: 404 })))

    expect(await firstValueFrom(service.run("Mt 40"))).toEqual({
      kind: "missing",
    })
  })

  it.each([
    { verseStart: 35, kind: "missing" },
    { verseStart: 41, kind: "missing" },
    { verseStart: 5, kind: "destination" },
  ])(
    "looks for verse $verseStart of Ben Sira 1 by its printed number: $kind",
    async ({ verseStart, kind }) => {
      references.destinationOf.mockReturnValue({
        book: { id: "sir", abrv: "Sir", shortName: "Ben Sira" } as Book,
        chapter: 1,
        verseStart,
      })
      api.getChapter.mockReturnValue(of(SIRACH_ONE))

      const outcome = await firstValueFrom(service.run(`Sir 1,${verseStart}`))

      expect(outcome).toMatchObject(
        kind === "missing" ? { kind } : { kind, queryParams: { verseStart } },
      )
    },
  )

  it("answers a verse past the chapter's last as missing", async () => {
    references.destinationOf.mockReturnValue({
      book: MATTHEW,
      chapter: 22,
      verseStart: 99,
    })

    expect(await firstValueFrom(service.run("Mt 22,99"))).toEqual({
      kind: "missing",
    })
  })

  // The API answers 400 for a chapter or verse number it cannot read.
  it("answers a reference the API refuses as a bad request as missing", async () => {
    references.destinationOf.mockReturnValue({ book: MATTHEW, chapter: 0 })
    api.getVerse.mockReturnValue(throwError(() => ({ status: 400 })))

    expect(await firstValueFrom(service.run("Mt 0"))).toEqual({
      kind: "missing",
    })
  })

  it("leaves any other failure to whoever asked", async () => {
    references.destinationOf.mockReturnValue({ book: MATTHEW, chapter: 22 })
    api.getVerse.mockReturnValue(throwError(() => ({ status: 503 })))

    await expect(firstValueFrom(service.run("Mt 22"))).rejects.toMatchObject({
      status: 503,
    })
  })

  it("opens a standalone introduction without asking for a verse of it", async () => {
    references.destinationOf.mockReturnValue({ book: PENTATEUCH, chapter: 1 })

    const outcome = await firstValueFrom(service.run("Pentateuco"))

    expect(api.getVerse).not.toHaveBeenCalled()
    expect(outcome).toEqual({
      kind: "destination",
      label: "Introdução ao Pentateuco",
      link: ["/", "pentateuco", "intro"],
    })
  })

  // The search page says «Salmo 103 (102),8», and so must the panel.
  it("names a psalm as the search page does, with its liturgical number", async () => {
    const psalms = { ...MATTHEW, id: "psa", shortName: "Salmos" } as Book
    bookService.findBook.mockReturnValue(psalms)
    api.search.mockReturnValue(
      of({
        verses: [
          {
            bookId: "psa",
            chapterNumber: 103,
            number: 8,
            verseLabel: "8",
            text: [{ type: "text", text: "O Senhor é clemente" }],
          },
        ],
        total: 1,
        currentPage: 1,
        totalPages: 1,
      }),
    )

    const outcome = await firstValueFrom(service.run("clemente", 30))

    if (outcome.kind !== "results") throw new Error("expected results")
    expect(outcome.hits[0].reference).toBe("Salmo 103 (102),8")
  })

  it("searches the text for anything else, and readies what it finds", async () => {
    api.search.mockReturnValue(
      of({
        verses: [
          {
            bookId: "mat",
            chapterNumber: 22,
            number: 37,
            verseLabel: "37",
            text: [{ type: "text", text: "Amarás ao Senhor, teu Deus" }],
          },
        ],
        total: 12,
        currentPage: 1,
        totalPages: 1,
      }),
    )

    const outcome = await firstValueFrom(service.run("amarás", 30))

    expect(api.search).toHaveBeenCalledExactlyOnceWith("amarás", 1, 30)
    if (outcome.kind !== "results") throw new Error("expected results")
    expect(outcome.total).toBe(12)
    const [hit] = outcome.hits
    expect(hit.reference).toBe("Mateus 22,37")
    expect(hit.link).toEqual(["/", "mt", "22"])
    expect(hit.queryParams).toEqual({ verseStart: 37 })
    expect(
      hit.highlightedSegments.find((segment) => segment.highlight)?.text,
    ).toBe("Amarás")
  })

  describe("when results outrun the book list", () => {
    const found = {
      verses: [
        {
          bookId: "mat",
          chapterNumber: 22,
          number: 37,
          verseLabel: "37",
          text: [{ type: "text", text: "Amarás" }],
        } as Verse,
      ],
      total: 1,
      currentPage: 1,
      totalPages: 1,
    }

    it("waits for it, so a verse is not listed under the About page", () => {
      // A search shared into the app runs as the app starts.
      booksLoaded = new ReplaySubject<Book[]>(1)
      TestBed.resetTestingModule()
      const books = createSpyObj<BookService>(
        "BookService",
        ["findBook", "getUrlAbrv", "getChapterUrlSegment"],
        { books$: booksLoaded.asObservable() },
      )
      books.findBook.mockReturnValue(MATTHEW)
      books.getUrlAbrv.mockReturnValue("mt")
      books.getChapterUrlSegment.mockReturnValue("22")
      api.search.mockReturnValue(of(found))
      TestBed.configureTestingModule({
        providers: [
          SearchService,
          { provide: BibleApiService, useValue: api },
          { provide: BibleReferenceService, useValue: references },
          { provide: BookService, useValue: books },
          { provide: NetworkService, useValue: network },
          { provide: OfflineSearchService, useValue: offline },
        ],
      })
      let listed = 0
      TestBed.inject(SearchService)
        .run("amarás")
        .subscribe(() => listed++)

      expect(listed).toBe(0)
      booksLoaded.next([MATTHEW])
      expect(listed).toBe(1)
    })
  })

  describe("a psalm, whose number is not the same in the Mass", () => {
    beforeEach(() => {
      bookService.findTypedBook.mockImplementation((name: string) =>
        name === "Sl" ? PSALMS : undefined,
      )
      api.getVerse.mockReturnValue(of({} as Verse))
    })

    it("offers both psalms a bare number may mean, and opens neither unasked", async () => {
      references.destinationOf.mockReturnValue({ book: PSALMS, chapter: 94 })

      const outcome = await firstValueFrom(service.run("Sl 94"))

      expect(outcome).toEqual({
        kind: "psalmChoice",
        options: [
          {
            label: "Salmo 94 (93)",
            note: "nesta Bíblia",
            link: ["/", "sl", "94"],
          },
          {
            label: "Salmo 95 (94)",
            note: "como na Missa",
            link: ["/", "sl", "95"],
          },
        ],
      })
      expect(api.getVerse).not.toHaveBeenCalled()
    })

    it("keeps the verses a bare number came with, on both", async () => {
      references.destinationOf.mockReturnValue({
        book: PSALMS,
        chapter: 94,
        verseStart: 3,
      })

      const outcome = await firstValueFrom(service.run("Sl 94,3"))

      expect(outcome.kind === "psalmChoice" && outcome.options).toMatchObject([
        { queryParams: { verseStart: 3 } },
        { queryParams: { verseStart: 3 } },
      ])
    })

    it("takes the one psalm a leaflet names with both numbers", async () => {
      references.destinationOf.mockReturnValue({
        book: PSALMS,
        chapter: 95,
        verseStart: 2,
      })

      const outcome = await firstValueFrom(service.run("Sl 94 (95), 2-3"))

      // The edition's number for it is what the reference names.
      expect(references.destinationOf).toHaveBeenCalledWith("Sl 95,2-3")
      expect(outcome).toMatchObject({
        kind: "destination",
        label: "Salmo 95 (94),2",
        link: ["/", "sl", "95"],
        queryParams: { verseStart: 2 },
      })
    })

    // The comma is the leaflet's to leave out; without one in the reference,
    // the verses read as more digits of the psalm: "Sl 232-6".
    it.each([["Sl 23 (22) 2-6"], ["Sl 23 (22): 2-6"], ["Sl 23 (22). 2-6"]])(
      "takes the verses of a pair with no comma before them: %s",
      async (text) => {
        references.destinationOf.mockReturnValue({
          book: PSALMS,
          chapter: 23,
          verseStart: 2,
        })

        const outcome = await firstValueFrom(service.run(text))

        expect(references.destinationOf).toHaveBeenCalledWith("Sl 23,2-6")
        expect(outcome).toMatchObject({
          kind: "destination",
          queryParams: { verseStart: 2 },
        })
      },
    )

    it("does not ask about a psalm that is the same in both numberings", async () => {
      references.destinationOf.mockReturnValue({ book: PSALMS, chapter: 9 })

      const outcome = await firstValueFrom(service.run("Sl 9"))

      expect(outcome.kind).toBe("destination")
    })
  })

  describe("what a hit says", () => {
    const hitFor = async (verse: Verse): Promise<string> => {
      api.search.mockReturnValue(
        of({ verses: [verse], total: 1, currentPage: 1, totalPages: 1 }),
      )
      const outcome = await firstValueFrom(service.run("amarás"))
      if (outcome.kind !== "results") throw new Error("expected results")
      return outcome.hits[0].highlightedSegments
        .map((segment) => segment.text)
        .join("")
    }

    it("reads the words of a verse of poetry", async () => {
      // The search page's own copy of this took prose only, so a verse of a
      // psalm — poetry from its first word — was listed with no text at all.
      const psalm = {
        bookId: "mat",
        chapterNumber: 1,
        number: 1,
        text: [
          { type: "quote", text: "​", identLevel: 1 },
          { type: "text", text: "Feliz o homem " },
          { type: "section", tag: "s1", text: "Um título" },
          { type: "quote", text: "que não segue o conselho", identLevel: 1 },
          { type: "footnote", text: "nota", reference: "1,1" },
        ],
      } as Verse

      expect(await hitFor(psalm)).toBe("Feliz o homem que não segue o conselho")
    })

    it("sets no space before the punctuation after a run of its own", async () => {
      // The edition prints "Senhor" as a run of its own, in small capitals:
      // joined with spaces, the comma after it came out as "Senhor , teu".
      const verse = {
        bookId: "mat",
        chapterNumber: 22,
        number: 37,
        text: [
          { type: "text", text: "Amarás o " },
          { type: "text", text: "Senhor" },
          { type: "text", text: ", teu Deus" },
        ],
      } as Verse

      expect(await hitFor(verse)).toBe("Amarás o Senhor, teu Deus")
    })

    it("marks the words typed, accents and case aside", async () => {
      api.search.mockReturnValue(
        of({
          verses: [
            {
              bookId: "mat",
              chapterNumber: 22,
              number: 37,
              text: [{ type: "text", text: "Amarás ao Senhor, teu Deus" }],
            } as Verse,
          ],
          total: 1,
          currentPage: 1,
          totalPages: 1,
        }),
      )

      const outcome = await firstValueFrom(service.run("AMARAS senhor"))

      if (outcome.kind !== "results") throw new Error("expected results")
      expect(
        outcome.hits[0].highlightedSegments
          .filter((segment) => segment.highlight)
          .map((segment) => segment.text),
      ).toEqual(["Amarás", "Senhor"])
    })
  })

  describe("who answered, and which page", () => {
    const result = (number: number): Verse =>
      ({
        bookId: "mat",
        chapterNumber: 22,
        number,
        text: [{ type: "text", text: `Amarás ${number}` }],
      }) as Verse

    it("says the server answered, and asks it for the page wanted", async () => {
      api.search.mockReturnValue(
        of({ verses: [result(1)], total: 61, currentPage: 3, totalPages: 3 }),
      )

      const outcome = await firstValueFrom(service.page("amarás", 3, 30))

      expect(api.search).toHaveBeenCalledWith("amarás", 3, 30)
      expect(outcome).toMatchObject({
        kind: "results",
        page: 3,
        engine: "server",
      })
    })

    it("says the stored Bible answered, and slices the page out of its matches", async () => {
      network.isOffline = true
      offline.search.mockResolvedValue(
        Array.from({ length: 65 }, (_, i) => result(i + 1)),
      )

      const second = await firstValueFrom(service.page("amarás", 2, 30))

      expect(second).toMatchObject({
        kind: "results",
        page: 2,
        total: 65,
        engine: "stored",
      })
      expect(
        second.kind === "results" && second.hits.map((hit) => hit.number),
      ).toEqual(Array.from({ length: 30 }, (_, i) => i + 31))
      const third = await firstValueFrom(service.page("amarás", 3, 30))
      expect(third.kind === "results" && third.hits).toHaveLength(5)
    })
  })

  // The two engines rank differently: a page from the other one would skip
  // some verses and repeat others at the seam.
  describe("a later page after the connection changed", () => {
    const result = (number: number): Verse =>
      ({
        bookId: "mat",
        chapterNumber: 22,
        number,
        text: [{ type: "text", text: `Amarás ${number}` }],
      }) as Verse

    it("stays with the stored Bible when the connection came back", async () => {
      network.isOffline = false
      offline.search.mockResolvedValue([result(1), result(2), result(3)])

      const outcome = await firstValueFrom(
        service.page("amarás", 2, 2, "stored"),
      )

      expect(api.search).not.toHaveBeenCalled()
      expect(outcome).toMatchObject({ engine: "stored", page: 2 })
    })

    it("stays with the server when the connection went", async () => {
      network.isOffline = true
      api.search.mockReturnValue(
        of({ verses: [result(3)], total: 3, currentPage: 2, totalPages: 2 }),
      )

      const outcome = await firstValueFrom(
        service.page("amarás", 2, 2, "server"),
      )

      expect(offline.search).not.toHaveBeenCalled()
      expect(outcome).toMatchObject({ engine: "server", page: 2 })
    })
  })

  describe("with no connection", () => {
    const stored = (number: number): Verse =>
      ({
        bookId: "mat",
        chapterNumber: 22,
        number,
        text: [{ type: "text", text: `Amarás ${number}` }],
      }) as Verse

    beforeEach(() => {
      network.isOffline = true
    })

    it("looks for the words in the Bible kept on the device", async () => {
      offline.search.mockResolvedValue([stored(37), stored(38), stored(39)])

      const outcome = await firstValueFrom(service.run("amarás", 2))

      expect(api.search).not.toHaveBeenCalled()
      expect(offline.search).toHaveBeenCalledExactlyOnceWith("amarás")
      // A page of them, and the count of all.
      if (outcome.kind !== "results") throw new Error("expected results")
      expect(outcome.total).toBe(3)
      expect(outcome.hits.map((hit) => hit.number)).toEqual([37, 38])
    })

    it("says so when no Bible is kept there", async () => {
      offline.search.mockResolvedValue(null)

      expect(await firstValueFrom(service.run("amarás"))).toEqual({
        kind: "nothingStored",
      })
    })

    it("still answers a reference as somewhere to go", async () => {
      references.destinationOf.mockReturnValue({
        book: PENTATEUCH,
        chapter: 1,
      })

      const outcome = await firstValueFrom(service.run("Pentateuco"))

      expect(outcome.kind).toBe("destination")
      expect(offline.search).not.toHaveBeenCalled()
    })
  })
})
