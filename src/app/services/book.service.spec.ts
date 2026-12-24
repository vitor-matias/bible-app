import { PLATFORM_ID } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { Capacitor } from "@capacitor/core"
import { BehaviorSubject, firstValueFrom, of, take, throwError } from "rxjs"
import { createSpyObj, type SpyObj } from "../testing/spy-obj"
import { APP_PLUGIN } from "../tokens"
import { BibleApiService } from "./bible-api.service"
import { BookService } from "./book.service"
import { NetworkService } from "./network.service"

describe("BookService", () => {
  let service: BookService
  let apiBooks: Book[]

  const mockBooks: Book[] = [
    {
      id: "gen",
      name: "Gênesis",
      shortName: "Gênesis",
      abrv: "Gn",
      chapterCount: 50,
    },
    {
      id: "exo",
      name: "Êxodo",
      shortName: "Êxodo",
      abrv: "Ex",
      chapterCount: 40,
    },
    {
      id: "psa",
      name: "Psalms",
      shortName: "Psalms",
      abrv: "Ps",
      chapterCount: 150,
    },
    {
      id: "mat",
      name: "Mateus",
      shortName: "Mateus",
      abrv: "Mt",
      chapterCount: 28,
    },
    {
      id: "acts",
      name: "Acts of the Apostles",
      shortName: "Acts",
      abrv: "At",
      chapterCount: 28,
    },
    {
      id: "rom",
      name: "Romans",
      shortName: "Romans",
      abrv: "Rm",
      chapterCount: 16,
    },
    {
      id: "job",
      name: "Jó",
      shortName: "Jó",
      abrv: "Jb",
      chapterCount: 42,
    },
    {
      id: "1sa",
      name: "Primeiro Livro de Samuel",
      shortName: "1 Samuel",
      abrv: "1 Sm",
      chapterCount: 31,
    },
  ]

  beforeEach(() => {
    apiBooks = mockBooks.map((book) => ({ ...book }))
    const apiServiceSpy = createSpyObj("BibleApiService", [
      "getAvailableBooks",
      "getIntros",
      "getIntro",
    ])
    apiServiceSpy.getAvailableBooks.mockReturnValue(of(apiBooks))
    apiServiceSpy.getIntros.mockReturnValue(of([]))

    TestBed.configureTestingModule({
      providers: [
        BookService,
        { provide: BibleApiService, useValue: apiServiceSpy },
      ],
    })
    service = TestBed.inject(BookService)
    TestBed.inject(BibleApiService)
  })

  describe("standalone introductions", () => {
    const introApi = (intros: IntroSummary[], body?: GroupIntro) => {
      const spy = createSpyObj("BibleApiService", [
        "getAvailableBooks",
        "getIntros",
        "getIntro",
      ])
      spy.getAvailableBooks.mockReturnValue(of(apiBooks))
      spy.getIntros.mockReturnValue(of(intros))
      spy.getIntro.mockReturnValue(body ? of(body) : of())
      TestBed.resetTestingModule()
      TestBed.configureTestingModule({
        providers: [BookService, { provide: BibleApiService, useValue: spy }],
      })
      return TestBed.inject(BookService)
    }

    it("exposes each introduction as a findable book", async () => {
      const svc = introApi([
        { slug: "pentateuco", name: "INTRODUÇÃO AO PENTATEUCO" },
      ])
      await svc.initializeBooks()

      const intro = svc.findBook("pentateuco")
      expect(intro.id).toBe("pentateuco")
      expect(intro.introSlug).toBe("pentateuco")
      // Upper-case USFM headers become a readable title.
      expect(intro.name).toBe("Introdução ao Pentateuco")
      // No chapters: the introduction is the only thing to read.
      expect(intro.chapterCount).toBe(0)
    })

    it("points books with a shared introduction at it", async () => {
      const svc = introApi([{ slug: "samuel", name: "LIVROS DE SAMUEL" }])
      await svc.initializeBooks()

      // 1/2 Samuel carry no introduction of their own; the edition writes one
      // for both, so both must read from it.
      const first = svc.getBooks().find((book) => book.id === "1sa")
      expect(first?.sharedIntroSlug).toBe("samuel")
      expect(BookService.introSlugFor(first)).toBe("samuel")
    })

    it("does not claim a shared introduction the API does not serve", async () => {
      const svc = introApi([])
      await svc.initializeBooks()

      const first = svc.getBooks().find((book) => book.id === "1sa")
      expect(first?.sharedIntroSlug).toBeUndefined()
    })

    it("shares one load between concurrent initializeBooks() callers", async () => {
      // The constructor and APP_INITIALIZER both call it in the same tick;
      // without sharing, /intros is fetched twice and books$ emits twice.
      const svc = introApi([{ slug: "pentateuco", name: "PENTATEUCO" }])
      const api = TestBed.inject(BibleApiService) as SpyObj<BibleApiService>

      await Promise.all([svc.initializeBooks(), svc.initializeBooks()])

      expect(api.getIntros).toHaveBeenCalledTimes(1)
      expect(api.getAvailableBooks).toHaveBeenCalledTimes(1)
    })

    it("keeps working when the API serves no introductions", async () => {
      const svc = introApi([])
      await svc.initializeBooks()

      expect(svc.getBooks().some((book) => book.introSlug)).toBe(false)
      expect(svc.findBook("gen").id).toBe("gen")
    })

    // "Joao 3" opened "Cartas de João", whose id is "joao".
    it("leaves introductions out of the books typed text names", async () => {
      apiBooks.push({
        id: "jhn",
        name: "Evangelho segundo São João",
        shortName: "João",
        abrv: "Jo",
        chapterCount: 21,
      })
      const svc = introApi([
        { slug: "joao", name: "CARTAS DE JOÃO" },
        { slug: "pentateuco", name: "INTRODUÇÃO AO PENTATEUCO" },
      ])
      await svc.initializeBooks()

      expect(svc.findBook("joao").introSlug).toBe("joao")
      expect(svc.findTypedBook("Joao")?.id).toBe("jhn")
      expect(svc.findTypedBook("pentateuco")).toBeUndefined()
    })

    // "/joao/3", "/gên/1", "/sal/23" and "/hb/1" opened the not-found page.
    it("finds a link's book as people type it", async () => {
      apiBooks.push(
        {
          id: "jhn",
          name: "Evangelho de São João",
          shortName: "João",
          abrv: "Jo",
          chapterCount: 21,
        },
        {
          id: "heb",
          name: "Carta aos Hebreus",
          shortName: "Hebreus",
          abrv: "Heb",
          chapterCount: 13,
        },
      )
      const svc = introApi([{ slug: "joao", name: "CARTAS DE JOÃO" }])
      await svc.initializeBooks()
      const idOf = (segment: string, chapter: number) =>
        svc.findUrlBook(segment, chapter).id

      expect(idOf("jo", 3)).toBe("jhn")
      expect(idOf("JO", 3)).toBe("jhn")
      expect(idOf("João", 3)).toBe("jhn")
      expect(idOf("joao", 3)).toBe("jhn")
      expect(idOf("gên", 1)).toBe("gen")
      expect(idOf("sal", 23)).toBe("psa")
      expect(idOf("hb", 1)).toBe("heb")
      expect(idOf("jó", 1)).toBe("job")
      // The introduction keeps its own page.
      expect(idOf("joao", 0)).toBe("joao")
      // Introductions take the same typed forms as chapters.
      expect(idOf("sal", 0)).toBe("psa")
      expect(idOf("hb", 0)).toBe("heb")
      expect(idOf("gên", 0)).toBe("gen")
      expect(idOf("sobre", 1)).toBe("about")
      expect(idOf("xyz", 1)).toBe("about")
    })

    it("caches a fetched introduction body on its book", async () => {
      const svc = introApi(
        [{ slug: "pentateuco", name: "INTRODUÇÃO AO PENTATEUCO" }],
        {
          slug: "pentateuco",
          name: "INTRODUÇÃO AO PENTATEUCO",
          introduction: [{ type: "introParagraph", text: "Cinco rolos." }],
        },
      )
      await svc.initializeBooks()

      const loaded = await svc.loadGroupIntroBody(svc.findBook("pentateuco"))

      expect(loaded.introduction?.length).toBe(1)
      // Stored back on the list, so the reader finds it next time.
      expect(svc.findBook("pentateuco").introduction?.length).toBe(1)
    })
  })

  it("should be created", () => {
    expect(service).toBeTruthy()
  })

  it("should not surface an unhandled rejection when the eager constructor load fails", async () => {
    // An unhandled rejection here kills prerender worker threads at build time.
    const failingApi = createSpyObj("BibleApiService", [
      "getAvailableBooks",
      "getIntros",
    ])
    failingApi.getAvailableBooks.mockReturnValue(
      throwError(() => new Error("API unavailable")),
    )
    failingApi.getIntros.mockReturnValue(of([]))

    TestBed.resetTestingModule()
    TestBed.configureTestingModule({
      providers: [
        BookService,
        { provide: BibleApiService, useValue: failingApi },
      ],
    })
    expect(() => TestBed.inject(BookService)).not.toThrow()
    // Let the constructor's fire-and-forget promise settle; a missing .catch
    // would fail the run here as an unhandled rejection.
    await new Promise((resolve) => setTimeout(resolve))
  })

  it("should add the about book without mutating the API result", async () => {
    await service.initializeBooks()

    expect(apiBooks.some((book) => book.id === "about")).toBe(false)
    expect(service.getBooks().some((book) => book.id === "about")).toBe(true)
  })

  it("should find a book by id case-insensitively", async () => {
    await service.initializeBooks()

    expect(service.findBookById("GEN")?.id).toBe("gen")
  })

  it("should find a book by abbreviation", async () => {
    await service.initializeBooks()

    expect(service.findBookByAbrv("gn")?.id).toBe("gen")
  })

  it("should find a book by url abbreviation", async () => {
    await service.initializeBooks()

    expect(service.findBookByUrlAbrv("jb")?.id).toBe("job")
  })

  it("should fall back to the about book when no match exists", async () => {
    await service.initializeBooks()

    expect(service.findBook("missing").id).toBe("about")
  })

  // "1 Co" is how many people type 1 Coríntios (abbreviated "1 Cor", id 1co).
  it("should find a book by its id typed with a space", async () => {
    await service.initializeBooks()

    expect(service.findBookById("1 Sa")?.id).toBe("1sa")
  })

  describe("findTypedBook", () => {
    it("finds a book by id, abbreviation or name, as typed", async () => {
      await service.initializeBooks()

      expect(service.findTypedBook("1 Sa")?.id).toBe("1sa")
      expect(service.findTypedBook("1 Sm")?.id).toBe("1sa")
      // «1Cor13,4» and «2Rs 2,11» found no book.
      expect(service.findTypedBook("1Sm")?.id).toBe("1sa")
      expect(service.findTypedBook("Genesis")?.id).toBe("gen")
    })

    // findBook falls back to the About page, and search offered "Abrir Sobre
    // a Bíblia 13,4" for a reference to a book it didn't know.
    it("never answers with the About page", async () => {
      await service.initializeBooks()

      expect(service.findTypedBook("1 Xy")).toBeUndefined()
      expect(service.findTypedBook("Sobre")).toBeUndefined()
      expect(service.findTypedBook("about")).toBeUndefined()
    })
  })

  it("should normalize url abbreviations by removing spaces", async () => {
    await service.initializeBooks()

    expect(
      service.getUrlAbrv({
        id: "1sm",
        name: "Primeiro Samuel",
        shortName: "1 Samuel",
        abrv: "1 Sm",
        chapterCount: 31,
      }),
    ).toBe("1sm")
  })

  describe("chapter URL segments", () => {
    it("should map the introduction to /intro and back", () => {
      expect(service.getChapterUrlSegment(0)).toBe("intro")
      expect(service.getChapterUrlSegment(3)).toBe("3")
      expect(service.parseChapterUrlSegment("intro")).toBe(0)
      expect(service.parseChapterUrlSegment("INTRO")).toBe(0)
      // Legacy /0 URLs keep working
      expect(service.parseChapterUrlSegment("0")).toBe(0)
      expect(service.parseChapterUrlSegment("12")).toBe(12)
    })

    it("should fall back for missing or non-canonical segments", () => {
      expect(service.parseChapterUrlSegment(null)).toBe(1)
      expect(service.parseChapterUrlSegment(undefined)).toBe(1)
      expect(service.parseChapterUrlSegment("")).toBe(1)
      expect(service.parseChapterUrlSegment(null, 5)).toBe(5)
      expect(service.parseChapterUrlSegment("2junk")).toBe(1)
      expect(service.parseChapterUrlSegment("1.5")).toBe(1)
      expect(service.parseChapterUrlSegment("-3")).toBe(1)
      expect(service.parseChapterUrlSegment("99999999999999999999")).toBe(1)
    })
  })

  describe("findBookByName", () => {
    beforeEach(async () => {
      await service.initializeBooks()
    })

    it("should find a book by exact name match", () => {
      const book = service.findBookByName("Gênesis")
      expect(book).toBeDefined()
      expect(book?.id).toBe("gen")
    })

    it("should find a book by name with case insensitive matching", () => {
      const book = service.findBookByName("GÊNESIS")
      expect(book).toBeDefined()
      expect(book?.id).toBe("gen")
    })

    it("should find a book by name with lowercase", () => {
      const book = service.findBookByName("gênesis")
      expect(book).toBeDefined()
      expect(book?.id).toBe("gen")
    })

    it("should find a book by stripping diacritics", () => {
      const book = service.findBookByName("Genesis")
      expect(book).toBeDefined()
      expect(book?.id).toBe("gen")
      expect(book?.shortName).toBe("Gênesis")
    })

    it("should find a book by stripping diacritics from Êxodo", () => {
      const book = service.findBookByName("Exodo")
      expect(book).toBeDefined()
      expect(book?.id).toBe("exo")
      expect(book?.shortName).toBe("Êxodo")
    })

    it("should find a book by stripping diacritics from Jó", () => {
      const book = service.findBookByName("Jo")
      expect(book).toBeDefined()
      expect(book?.id).toBe("job")
      expect(book?.shortName).toBe("Jó")
    })

    it("should find a book using singular form when plural is provided", () => {
      const book = service.findBookByName("Psalm")
      expect(book).toBeDefined()
      expect(book?.id).toBe("psa")
      expect(book?.shortName).toBe("Psalms")
    })

    it("should find a book using plural form when singular is provided", () => {
      const book = service.findBookByName("Roman")
      expect(book).toBeDefined()
      expect(book?.id).toBe("rom")
      expect(book?.shortName).toBe("Romans")
    })

    it("should handle names ending with 's' that are already singular", () => {
      const book = service.findBookByName("Acts")
      expect(book).toBeDefined()
      expect(book?.id).toBe("acts")
    })

    it("should handle whitespace normalization", () => {
      const book = service.findBookByName("  Gênesis  ")
      expect(book).toBeDefined()
      expect(book?.id).toBe("gen")
    })

    it("should handle multiple spaces in name", () => {
      const book = service.findBookByName("  Acts  ")
      expect(book).toBeDefined()
      expect(book?.id).toBe("acts")
    })

    it("should handle single-character names", () => {
      // Test with Jó which becomes "Jo" when diacritics are stripped
      const book = service.findBookByName("Jó")
      expect(book).toBeDefined()
      expect(book?.id).toBe("job")
    })

    it("should return undefined for non-existent book", () => {
      const book = service.findBookByName("NonExistentBook")
      expect(book).toBeUndefined()
    })

    it("should handle empty string", () => {
      const book = service.findBookByName("")
      expect(book).toBeUndefined()
    })

    it("should handle combination of diacritics, case, and whitespace", () => {
      const book = service.findBookByName("  GENESIS  ")
      expect(book).toBeDefined()
      expect(book?.id).toBe("gen")
      expect(book?.shortName).toBe("Gênesis")
    })

    it("should match book with diacritics using normalized search", () => {
      const book = service.findBookByName("mateus")
      expect(book).toBeDefined()
      expect(book?.id).toBe("mat")
    })
  })

  describe("when the book list cannot be loaded", () => {
    let api: SpyObj<BibleApiService>
    let isOffline$: BehaviorSubject<boolean>
    let resume: () => void

    function createService(
      native = false,
      platformId: "browser" | "server" = "browser",
    ): BookService {
      api = createSpyObj("BibleApiService", [
        "getAvailableBooks",
        "getIntros",
        "getIntro",
      ])
      // A first launch without a connection, then a working one.
      api.getAvailableBooks
        .mockReturnValueOnce(
          throwError(() => new Error("Offline and no cached books available")),
        )
        .mockReturnValueOnce(of(apiBooks))
      api.getIntros.mockReturnValue(of([]))
      isOffline$ = new BehaviorSubject(true)
      resume = () => expect.fail("resume listener was not registered")
      const appPlugin = {
        addListener: (event: string, callback: () => void) => {
          if (event === "resume") resume = callback
          return Promise.resolve({ remove: async () => {} })
        },
      }
      vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(native)
      TestBed.resetTestingModule()
      TestBed.configureTestingModule({
        providers: [
          BookService,
          { provide: BibleApiService, useValue: api },
          { provide: NetworkService, useValue: { isOffline$ } },
          { provide: APP_PLUGIN, useValue: appPlugin },
          { provide: PLATFORM_ID, useValue: platformId },
        ],
      })
      return TestBed.inject(BookService)
    }

    async function settle(svc: BookService): Promise<void> {
      // The constructor's first load; its failure is swallowed.
      await svc.retryBooks()
    }

    it("reports the books as unavailable", async () => {
      const svc = createService()
      await settle(svc)

      expect(await firstValueFrom(svc.booksUnavailable$)).toBe(true)
    })

    it("never reports them unavailable while prerendering", async () => {
      const svc = createService(false, "server")
      await settle(svc)

      expect(await firstValueFrom(svc.booksUnavailable$)).toBe(false)
    })

    it("recovers on a manual retry", async () => {
      const svc = createService()
      await settle(svc)

      await svc.retryBooks()

      expect(await firstValueFrom(svc.booksUnavailable$)).toBe(false)
      expect(svc.getBooks().length).toBeGreaterThan(0)
    })

    // The reader opened the books with the flag still up, as if they were
    // missing: the About page it showed was never saved nor gone back to.
    it("is no longer unavailable by the time the books arrive", async () => {
      const svc = createService()
      await settle(svc)
      let unavailableOnArrival: boolean | undefined
      svc.books$.pipe(take(1)).subscribe(() => {
        svc.booksUnavailable$.pipe(take(1)).subscribe((unavailable) => {
          unavailableOnArrival = unavailable
        })
      })

      await svc.retryBooks()

      expect(unavailableOnArrival).toBe(false)
    })

    it("retries when the connection comes back", async () => {
      const svc = createService()
      await settle(svc)
      api.getAvailableBooks.mockClear()

      isOffline$.next(false)
      // The reconnect itself starts the refetch...
      expect(api.getAvailableBooks).toHaveBeenCalledTimes(1)
      // ...and this joins it rather than starting another.
      await svc.retryBooks()

      expect(api.getAvailableBooks).toHaveBeenCalledTimes(1)
      expect(await firstValueFrom(svc.booksUnavailable$)).toBe(false)
    })

    it("retries when the native app resumes", async () => {
      const svc = createService(true)
      await settle(svc)
      api.getAvailableBooks.mockClear()

      resume()
      await firstValueFrom(svc.books$)

      expect(api.getAvailableBooks).toHaveBeenCalledTimes(1)
    })

    it("does not refetch on reconnect once the books loaded", async () => {
      const svc = createService()
      await settle(svc)
      await svc.retryBooks()
      api.getAvailableBooks.mockClear()

      isOffline$.next(false)
      isOffline$.next(true)
      isOffline$.next(false)

      expect(api.getAvailableBooks).not.toHaveBeenCalled()
    })
  })
})

// Every book of the canon, as the API names them: "id,abrv,shortName".
const CANON =
  "gen,Gn,Génesis|exo,Ex,Êxodo|lev,Lv,Levítico|num,Nm,Números|deu,Dt,Deuteronómio|jos,Js,Josué|jdg,Jz,Juízes|rut,Rt,Rute|1sa,1 Sm,1 Samuel|2sa,2 Sm,2 Samuel|1ki,1 Rs,1 Reis|2ki,2 Rs,2 Reis|1ch,1 Cr,1 Crónicas|2ch,2 Cr,2 Crónicas|ezr,Esd,Esdras|neh,Ne,Neemias|est,Est,Ester|job,Jb,Job|psa,Sl,Salmos|pro,Pr,Provérbios|ecc,Ecl,Eclesiastes|sng,Ct,Cântico dos Cânticos|isa,Is,Isaías|jer,Jr,Jeremias|lam,Lm,Lamentações|ezk,Ez,Ezequiel|dan,Dn,Daniel|hos,Os,Oseias|jol,Jl,Joel|amo,Am,Amós|oba,Abd,Abdias|jon,Jn,Jonas|mic,Mq,Miqueias|nam,Na,Naum|hab,Hab,Habacuc|zep,Sf,Sofonias|hag,Ag,Ageu|mal,Ml,Malaquias|zec,Zc,Zacarias|mat,Mt,Mateus|mrk,Mc,Marcos|luk,Lc,Lucas|jhn,Jo,João|act,At,Atos dos Apóstolos|rom,Rm,Romanos|1co,1 Cor,1 Coríntios|2co,2 Cor,2 Coríntios|gal,Gl,Gálatas|eph,Ef,Efésios|php,Fl,Filipenses|col,Cl,Colossenses|1th,1 Ts,1 Tessalonicenses|2th,2 Ts,2 Tessalonicenses|1ti,1 Tm,1 Timóteo|2ti,2 Tm ,2 Timóteo|tit,Tt ,Tito|phm,Flm,Filémon|heb,Heb,Hebreus|jas,Tg ,Tiago|1pe,1 Pe,1 Pedro|2pe,2 Pe ,2 Pedro|1jn,1 Jo,1 João|2jn,2 Jo,2 João|3jn,3 Jo,3 João|jud,Jd ,Judas|rev,Ap,Apocalipse|tob,Tb ,Tobite|jdt,Jdt,Judite|wis,Sb,Sabedoria|sir,Sir,Ben Sira|bar,Br,Baruc|1ma,1 Mac,1 Macabeus|2ma,2 Mac,2 Macabeus"

describe("BookService, a book by the beginning of its name", () => {
  const books = CANON.split("|").map((row) => {
    const [id, abrv, shortName] = row.split(",")
    return { id, abrv, shortName, name: shortName, chapterCount: 1 }
  }) as Book[]
  const compact = (name: string) =>
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]|\s/g, "")
      .toLowerCase()
  let service: BookService

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: BibleApiService,
          useValue: {
            getAvailableBooks: () => of(books),
            getIntros: () => of([]),
          },
        },
      ],
    })
    service = TestBed.inject(BookService)
    await service.initializeBooks()
  })

  const short = (text: string) =>
    service.findTypedBook(text, { fullName: true, shortForm: true })?.id

  it("takes every beginning of one name, and none that fits two", () => {
    expect(books).toHaveLength(73)
    for (const { shortName } of books) {
      const whole = compact(shortName)
      const digit = /^[1-3]/.test(whole) ? 1 : 0
      for (let end = digit + 3; end <= whole.length; end++) {
        const start = whole.slice(0, end)
        // What was already understood keeps winning.
        const known = service.findTypedBook(start, { fullName: true })
        const fits = books.filter((b) => compact(b.shortName).startsWith(start))
        expect(short(start), start).toBe(
          known?.id ?? (fits.length === 1 ? fits[0].id : undefined),
        )
      }
    }
  })

  it.each([
    ["1 Sam", "1sa"],
    ["2Sam", "2sa"],
    ["Rom", "rom"],
    ["Lev", "lev"],
    ["Deut", "deu"],
    ["1 Tess", "1th"],
    ["Jo", "jhn"],
    ["Job", "job"],
    ["Joel", "jol"],
    ["Jon", "jon"],
    ["Jos", "jos"],
    ["Joa", "jhn"],
    ["Jud", "jud"],
    ["Judi", "jdt"],
    ["Juí", "jdg"],
    ["Mal", "mal"],
    ["Mat", "mat"],
    ["1 Mac", "1ma"],
    ["Ecl", "ecc"],
    ["Eclo", "sir"],
    ["Est", "est"],
    ["Esd", "ezr"],
    ["Flm", "phm"],
    ["File", "phm"],
    ["Fili", "php"],
    ["Lam", "lam"],
  ])("reads «%s» as %s", (text, id) => {
    expect(short(text)).toBe(id)
  })

  it.each(["Tess", "Sam", "Cor", "Ped", "Tim", "Fil", "Ma", "1 Pa"])(
    "leaves «%s» alone",
    (text) => {
      expect(short(text)).toBeUndefined()
    },
  )

  it("is only for what a reader types", () => {
    expect(service.findTypedBook("Rom", { fullName: true })?.id).toBe("rom")
    expect(service.findTypedBook("1 Sam", { fullName: true })).toBeUndefined()
    expect(service.referenceUrlAbrv("1 Sam", 3)).toBe("sobre")
  })
})
