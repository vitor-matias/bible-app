import { Location, NgTemplateOutlet } from "@angular/common"
import { NO_ERRORS_SCHEMA } from "@angular/core"
import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { ActivatedRoute, convertToParamMap, Router } from "@angular/router"
import { of } from "rxjs"
import { BibleApiService } from "../../services/bible-api.service"
import { BibleReferenceService } from "../../services/bible-reference.service"
import { BookService } from "../../services/book.service"
import { OfflineDataService } from "../../services/offline-data.service"
import { ReverseReferencesService } from "../../services/reverse-references.service"
import { SearchService } from "../../services/search.service"
import {
  NEXT_OF_LIST,
  REOPEN_SEARCH,
  SearchMemoryService,
  type SearchSnapshot,
} from "../../services/search-memory.service"
import { ToastService } from "../../services/toast.service"
import { createSpyObj } from "../../testing/spy-obj"
import { SearchComponent } from "./search.component"

// The real BookService and BibleReferenceService: the names are what is tested.
describe("SearchComponent, a book's full name in a reference", () => {
  const books = [
    ["gen", "Gn", "Génesis", "Livro do Génesis", 50],
    ["psa", "Sl", "Salmos", "Livro dos Salmos", 150],
    ["col", "Cl", "Colossenses", "Carta aos Colossenses", 4],
    ["ecc", "Ecl", "Eclesiastes", "Livro do Eclesiastes", 12],
    ["act", "At", "Atos", "Livro dos Atos dos Apóstolos", 28],
    ["jhn", "Jo", "João", "Evangelho de São João", 21],
    ["1co", "1 Cor", "1 Coríntios", "Primeira Carta aos Coríntios", 16],
    ["2sa", "2 Sm", "2 Samuel", "Segundo Livro de Samuel", 24],
    ["rom", "Rm", "Romanos", "Carta aos Romanos", 16],
    ["exo", "Ex", "Êxodo", "Livro do Êxodo", 40],
    ["1sa", "1 Sm", "1 Samuel", "Primeiro Livro de Samuel", 31],
    ["mrk", "Mc", "Marcos", "Evangelho de São Marcos", 16],
    [
      "1th",
      "1 Ts",
      "1 Tessalonicenses",
      "Primeira Carta aos Tessalonicenses",
      5,
    ],
    ["luk", "Lc", "Lucas", "Evangelho de São Lucas", 24],
    ["1jn", "1 Jo", "1 João", "Primeira Carta de São João", 5],
    ["3jn", "3 Jo", "3 João", "Terceira Carta de São João", 1],
    ["mat", "Mt", "Mateus", "Evangelho de São Mateus", 28],
    ["isa", "Is", "Isaías", "Livro do Profeta Isaías", 66],
    ["sng", "Ct", "Cântico dos Cânticos", "Cântico dos Cânticos", 8],
    ["jer", "Jr", "Jeremias", "Livro do Profeta Jeremias", 52],
    ["eph", "Ef", "Efésios", "Carta aos Efésios", 6],
  ].map(([id, abrv, shortName, name, chapterCount]) => ({
    id,
    abrv,
    shortName,
    name,
    chapterCount,
  })) as Book[]

  const navigate = vi.fn().mockResolvedValue(true)
  // A downloaded chapter whose text cites by full name: under a division's
  // heading (its own range, then another passage) and in a footnote.
  const cached = vi.fn(async () => [
    {
      ...books[0],
      chapters: [
        {
          number: 1,
          verses: [
            {
              number: 1,
              bookId: "gen",
              chapterNumber: 1,
              text: [
                { type: "section", tag: "ms", text: "ORIGENS" },
                { type: "references", text: "Livro do Génesis 9,20" },
                { type: "text", text: "palavras" },
              ],
            },
            {
              number: 2,
              bookId: "gen",
              chapterNumber: 1,
              text: [
                { type: "footnote", text: "Ver Evangelho de São João 15,1" },
              ],
            },
          ],
        },
      ],
    },
  ])
  const search = vi.fn(() =>
    of({ verses: [], total: 0, currentPage: 1, totalPages: 0 }),
  )
  let component: SearchComponent
  let fixture: ComponentFixture<SearchComponent>

  beforeEach(async () => {
    navigate.mockClear()
    search.mockClear()
    TestBed.configureTestingModule({
      providers: [
        {
          provide: BibleApiService,
          useValue: {
            getAvailableBooks: () => of(books),
            getIntros: () => of([]),
            getVerse: () => of({ text: [] }),
            getChapter: (_book: string, chapter: number) =>
              of({
                verses: [{ number: 1 }, { number: chapter === 119 ? 176 : 20 }],
              }),
            search,
          },
        },
        {
          provide: OfflineDataService,
          useValue: { getCachedBooksAsync: cached },
        },
        // A list's «A seguir» goes up after the spec, with no page to be on.
        {
          provide: ToastService,
          useValue: createSpyObj<ToastService>("ToastService", [
            "show",
            "showContinuation",
            "showNext",
          ]),
        },
        {
          provide: Router,
          useValue: { navigate, currentNavigation: () => null },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: of(convertToParamMap({})),
            snapshot: { queryParamMap: convertToParamMap({}) },
          },
        },
      ],
    }).overrideComponent(SearchComponent, {
      set: { schemas: [NO_ERRORS_SCHEMA], imports: [NgTemplateOutlet] },
    })
    await TestBed.inject(BookService).initializeBooks()
    fixture = TestBed.createComponent(SearchComponent)
    fixture.detectChanges()
    component = fixture.componentInstance
  })

  it.each([
    ["Primeira Carta aos Coríntios 13,4", "1co", 13, { verseStart: 4 }],
    ["Evangelho de São João 15,1-8", "jhn", 15, { verseStart: 1, verseEnd: 8 }],
    ["Livro do Génesis 9,20-27", "gen", 9, { verseStart: 20, verseEnd: 27 }],
    ["Livro dos Salmos 23 (22) 1-6", "psa", 23, { verseStart: 1, verseEnd: 6 }],
    ["livro dos salmos 23 (22) 1-6", "psa", 23, { verseStart: 1, verseEnd: 6 }],
    ["LIVRO DOS SALMOS 23 (22) 1-6", "psa", 23, { verseStart: 1, verseEnd: 6 }],
    ["Sal 94 (95), 1-2", "psa", 95, { verseStart: 1, verseEnd: 2 }],
    ["Sal 9 (10), 2", "psa", 10, { verseStart: 2 }],
    ["I Cor 13,4", "1co", 13, { verseStart: 4 }],
    ["I Cor 13,4; Gênesis 9,20", "1co", 13, { verseStart: 4 }],
    ["Gênesis 9,20-27", "gen", 9, { verseStart: 20, verseEnd: 27 }],
    ["Jo 3,16.I Cor 13,4", "jhn", 3, { verseStart: 16 }],
  ])("opens %s", async (query, book, chapter, queryParams) => {
    await component.onSearchSubmit(query)

    expect(navigate).toHaveBeenCalledWith(["/", book, chapter], { queryParams })
  })

  // «Abrir Salmo 3,14»: a book not known by its name was the one before's.
  it.each([
    ["Sal 94 (95), 1-2; Gênesis 3,14", ["Salmo 95 (94),1-2", "Génesis 3,14"]],
    ["Jo 3,16, 1.ª Cor 13,4", ["João 3,16", "1 Coríntios 13,4"]],
    ["I Cor 13,4,Gênesis 9,20", ["1 Coríntios 13,4", "Génesis 9,20"]],
  ])("offers each passage of «%s»", (query, labels) => {
    component.onTyping(query)

    expect(component.passageSuggestions.map((s) => s.label)).toEqual(
      labels.map((label) => `Abrir ${label}`),
    )
  })

  // A Sunday's readings: the Gospel, fourth, was dropped without a word.
  it("offers every reading of a Sunday", () => {
    component.onTyping(
      "2 Sm 7,1-5.8b-12.14a.16; Sl 88 (89); Rm 16,25-27; Lc 1,26-38",
    )

    expect(component.passageSuggestions.map((s) => s.label)).toEqual([
      "Abrir 2 Samuel 7,1-5.8-12.14.16",
      "Abrir Salmo 89 (88)",
      "Abrir Romanos 16,25-27",
      "Abrir Lucas 1,26-38",
    ])
  })

  it("stops offering at a pasted page's worth", () => {
    component.onTyping(
      Array.from({ length: 30 }, (_, i) => `Jo 3,${i + 1}`).join("; "),
    )

    expect(component.passageSuggestions).toHaveLength(20)
  })

  it.each([
    ["1 Sam 3,1-10", "1 Samuel 3,1-10"],
    ["1Sam 3", "1 Samuel 3"],
    ["I Sam 3", "1 Samuel 3"],
    ["1 Sam. 3", "1 Samuel 3"],
    ["Rom 8,38", "Romanos 8,38"],
    ["1 Tess 4,13", "1 Tessalonicenses 4,13"],
  ])("understands the short form «%s»", (query, label) => {
    component.onTyping(`Gn 12,1-4; ${query}; Lc 1,26-38`)

    expect(component.passageSuggestions.map((s) => s.label)).toEqual([
      "Abrir Génesis 12,1-4",
      `Abrir ${label}`,
      "Abrir Lucas 1,26-38",
    ])
    expect(component.unreadNote).toBe("")
  })

  // «1 Sem 3,1-10» was offered as Êxodo 1 and Êxodo 3,1-10.
  it.each([
    [
      "Gn 12,1-4; Ex 3,1-15; 1 Sem 3,1-10; Lc 1,26-38",
      ["Génesis 12,1-4", "Êxodo 3,1-15", "Lucas 1,26-38"],
      "1 Sem 3,1-10",
    ],
    ["Ex 3; Sam 3,1; 4,2; Lc 1", ["Êxodo 3", "Lucas 1"], "Sam 3,1; 4,2"],
    ["1 Sem. 3,1; 1 Sam 3", ["1 Samuel 3"], "1 Sem. 3,1"],
    ["Ex 3; Samuel 3", ["Êxodo 3"], "Samuel 3"],
    ["Ex 3 ou 1 Sem 3,1-10", ["Êxodo 3"], "1 Sem 3,1-10"],
    ["Ex 3; também 1 Sem 3,1-10", ["Êxodo 3"], "1 Sem 3,1-10"],
    // A book's title, however long.
    ["Lc 1; Carta aos Filipences 2,5", ["Lucas 1"], "Carta aos Filipences 2,5"],
    [
      "Lc 1; 1ª Carta aos Corintianos 13,4",
      ["Lucas 1"],
      "1ª Carta aos Corintianos 13,4",
    ],
    ["Ex 3,1-15,1 Sem 3,1-10", ["Êxodo 3,1-15"], "1 Sem 3,1-10"],
    ["Ex 3, 1 Sem 3,1-10", ["Êxodo 3"], "1 Sem 3,1-10"],
    ["Samuel 3; Lc 1", ["Lucas 1"], "Samuel 3"],
  ])("says what it can't read in «%s»", async (query, labels, unread) => {
    component.onTyping(query)

    expect(component.passageSuggestions.map((s) => s.label)).toEqual(
      labels.map((label) => `Abrir ${label}`),
    )
    expect(component.unreadNote).toBe(`Não reconheço: ${unread}`)
    expect(component.announcement).toBe(`Não reconheço: ${unread}`)

    await component.onSearchSubmit(query)
    expect(component.unreadNote).toBe("")
  })

  // The hint's own margins (the web's, the apps') pushed it left, over the offer.
  it.each([false, true])(
    "keeps that note centred under the offers (apps: %s)",
    (native) => {
      const host = fixture.nativeElement as HTMLElement
      host.classList.toggle("native-chrome", native)
      component.onTyping("Gn 12,1-4; Xyz 3,1")
      fixture.detectChanges()

      const note = host.querySelector(".unread-note") as HTMLElement
      expect(getComputedStyle(note).marginTop).toBe("8px")
      expect(getComputedStyle(note).marginLeft).toBe(
        getComputedStyle(note).marginRight,
      )
      expect(getComputedStyle(note).marginLeft).not.toBe("0px")
    },
  )

  it.each([
    "Jo 3,16; 4,1",
    "Sl 23; 24",
    "Gn 15,20-21.29",
    "Jo 3,16.4,5",
    "Gn 1; ou 2 até 3",
    "Jo 3; versículo 4",
    "Jo 3,16 e depois 4",
    "le joao 14, 1-6, depois romanos 8:38-39, o salmo 23 e 1 tessalonicenses 4,13-18",
  ])("names nothing in «%s»", (query) => {
    component.onTyping(query)

    expect(component.passageSuggestions.length).toBeGreaterThan(0)
    expect(component.unreadNote).toBe("")
  })

  // Each verse settles on its own psalm: none lost, and none twice.
  it.each([
    ["Jo 3,16; Sl 118,200; 118,145", ["João 3,16", "Salmo 119 (118),145"]],
    ["Sl 118,145; 119,145", ["Salmo 119 (118),145"]],
    ["Sl 118,145; 118,169", ["Salmo 119 (118),145", "Salmo 119 (118),169"]],
  ])("settles the psalms of «%s»", async (query, labels) => {
    component.onTyping(query)

    await vi.waitFor(() =>
      expect(component.passageSuggestions.map((s) => s.label)).toEqual(
        labels.map((label) => `Abrir ${label}`),
      ),
    )
  })

  // «1. Samuel 3» searched for "1".
  // Nor is a song of three young men the Song of Songs.
  it.each([
    "1. Sem 3",
    "1. amor",
    "cântico dos 3 jovens",
    "cântico 3 jovens",
    "Sam 3 dias",
  ])("searches «%s», no reference, as typed", async (query) => {
    await component.onSearchSubmit(query)

    expect(search).toHaveBeenCalledWith(query, 1)
  })

  it("offers all four passages named among words", () => {
    component.onTyping(
      "le joao 14, 1-6, depois romanos 8:38-39, o salmo 23 e 1 tessalonicenses 4,13-18",
    )

    expect(component.passageSuggestions.map((s) => s.label)).toEqual([
      "Abrir João 14,1-6",
      "Abrir Romanos 8,38-39",
      "Escolher o Salmo 23",
      "Abrir 1 Tessalonicenses 4,13-18",
    ])
  })

  // A book run into its chapter is split at the verse's comma.
  it.each([
    ["Jo3,16", ["João 3,16"]],
    ["1Cor13,4", ["1 Coríntios 13,4"]],
    ["Jo 3,16, 1Cor13,4", ["João 3,16", "1 Coríntios 13,4"]],
    ["Jo 3,16; 1Sam3,1", ["João 3,16", "1 Samuel 3,1"]],
    ["1Sam3,1", ["1 Samuel 3,1"]],
    // A verse's parts are no book's name, and a book's number may be small.
    ["Is 12,2ab.3-4", ["Isaías 12,2-4"]],
    ["jo 3,16; i jo 4,8", ["João 3,16", "1 João 4,8"]],
    ["jo 3,16; i cor 13,4", ["João 3,16", "1 Coríntios 13,4"]],
    // A verse 1 to 3 is no number of the book after it, unless there is one.
    ["Jo 3,1 Lc 4,5", ["João 3,1", "Lucas 4,5"]],
    ["Jo 1,1 Gn 1,1", ["João 1,1", "Génesis 1,1"]],
    ["Jo 3,16,1 Cor 13,4", ["João 3,16", "1 Coríntios 13,4"]],
    ["Jo 3, 1 Lc 4,5", ["João 3,1", "Lucas 4,5"]],
    ["Jo 3,1.3 Lc 4,5", ["João 3,1.3", "Lucas 4,5"]],
    ["Jo 3,1 até 5", ["João 3,1"]],
    ["Jo 14, 1 até 6", ["João 14,1"]],
    ["Gn 1, 1 até 2,4", ["Génesis 1,1", "Génesis 2,4"]],
    ["Mc 5,1.3 ou 5,10", ["Marcos 5,1.3", "Marcos 5,10"]],
    ["Lc 2,1.3 até 5", ["Lucas 2,1.3"]],
    ["Jo 2; 3 até 5", ["João 2", "João 3"]],
    ["Jo 3,16, ou 4,1", ["João 3,16", "João 4,1"]],
    ["Mc 14,1-15,47; ou 15,1-39", ["Marcos 14,1-15,47", "Marcos 15,1-39"]],
    ["Jo 3,16; cf. 4,1", ["João 3,16", "João 4,1"]],
    ["Jo 3,16; ver 4,1", ["João 3,16", "João 4,1"]],
    ["Lc 3, 1. Jo 4,5", ["Lucas 3,1", "João 4,5"]],
    // A lone "e" or "a" is no part of an abbreviation.
    ["Ef 5,21 e Cl 3,18", ["Efésios 5,21", "Colossenses 3,18"]],
    ["ver a Ct 2,1", ["Cântico dos Cânticos 2,1"]],
    // The "1." is a verse, not the number of a letter of John.
    ["Lc 3, 1. João 4,5", ["Lucas 3,1", "João 4,5"]],
    ["Mt 5,1.3. João 4,5", ["Mateus 5,1.3", "João 4,5"]],
    ["Gn 12,1-4; ou 1 Sam 3,1-10", ["Génesis 12,1-4", "1 Samuel 3,1-10"]],
    ["Jo 3,16 ou 1 Sam 3,1", ["João 3,16", "1 Samuel 3,1"]],
    ["Jo 3,16; ver 1. Sam 3,1", ["João 3,16", "1 Samuel 3,1"]],
    ["Jo 3,16; cf. 1 Sam 3,1", ["João 3,16", "1 Samuel 3,1"]],
    ["Jo 3,16; cf 1 Sam 3,1", ["João 3,16", "1 Samuel 3,1"]],
    ["Jo 3,16 e ver 1 Sam 3,1", ["João 3,16", "1 Samuel 3,1"]],
    ["Jo 3,16; cf Rom 6,4", ["João 3,16", "Romanos 6,4"]],
    ["1ª Carta aos Coríntios 13,4", ["1 Coríntios 13,4"]],
    ["Cânt 3", ["Cântico dos Cânticos 3"]],
    ["1 Sam 3 até 5", ["1 Samuel 3"]],
    // What may join two passages of a book, or name a chapter or a verse.
    ["Jo 3,16; também 4,1", ["João 3,16", "João 4,1"]],
    ["Jo 3,16; ver também 4,1", ["João 3,16", "João 4,1"]],
    ["Jo 3,16, depois 4,1", ["João 3,16", "João 4,1"]],
    ["Jo 3,16; veja ainda 4,1", ["João 3,16", "João 4,1"]],
    ["Mc 5,3; cap. 6,1", ["Marcos 5,3", "Marcos 6,1"]],
    ["Mc 5,3; capítulo 6,1", ["Marcos 5,3", "Marcos 6,1"]],
    ["Jo 3,16; também 1 Sam 3,1", ["João 3,16", "1 Samuel 3,1"]],
    ["Gn 1; Rom 6 ou 7", ["Génesis 1", "Romanos 6"]],
    ["Mc 5,1ss.13", ["Marcos 5,1"]],
    ["Mc 5,3s.10; Lc 1", ["Marcos 5,3", "Lucas 1"]],
    ["1 Sam 3 Lc 4,5", ["1 Samuel 3", "Lucas 4,5"]],
    ["Lc 1; 1.ª carta aos coríntios 13,4", ["Lucas 1", "1 Coríntios 13,4"]],
    ["1º Livro de Samuel 3; Lc 1", ["1 Samuel 3", "Lucas 1"]],
    ["Jo 3,16; cf 4,1", ["João 3,16", "João 4,1"]],
    ["Lc 3, 1. Cor 13,4", ["Lucas 3", "1 Coríntios 13,4"]],
    ["Gn 1; 2 ou 3", ["Génesis 1", "Génesis 2"]],
    [
      "Lc 1; Primeira Carta aos Coríntios 13,4",
      ["Lucas 1", "1 Coríntios 13,4"],
    ],
    ["Gn 1,1 até 2,4", ["Génesis 1,1", "Génesis 2,4"]],
    ["Is 12,1ab.2cd.3", ["Isaías 12,1-3"]],
    // A psalm with both numbers, mid-list or beside a chapter of its number.
    [
      "Is 12,1; Sl 72(71),1-2.7-8; Lc 1",
      ["Isaías 12,1", "Salmo 72 (71),1-2.7-8", "Lucas 1"],
    ],
    ["Jr 23,1-6; Sl 23(22),1-3", ["Jeremias 23,1-6", "Salmo 23 (22),1-3"]],
    ["Sl 23(22),1-3; Jr 23,1-6", ["Salmo 23 (22),1-3", "Jeremias 23,1-6"]],
    // A pair and another reference after only a space.
    [
      "Gn 1,1; Sl 104(103) Jo 3,16",
      ["Génesis 1,1", "Salmo 104 (103)", "João 3,16"],
    ],
    // A later pair counts what comes before it as it is read.
    [
      "Sl 72(71),1-2.7; Sl 96(95),1-2",
      ["Salmo 72 (71),1-2.7", "Salmo 96 (95),1-2"],
    ],
    [
      "Is 12,1; Sl 23 (22) 1 Cor 13,4",
      ["Isaías 12,1", "Salmo 23 (22)", "1 Coríntios 13,4"],
    ],
    // A full title after a pair and only a space.
    [
      "Gn 1; Sl 23 (22) Carta aos Romanos 8",
      ["Génesis 1", "Salmo 23 (22)", "Romanos 8"],
    ],
    // As leaflets write them.
    ["Jo 3, 16 e 18", ["João 3,16.18"]],
    ["Is 61,1-2a e 10-11", ["Isaías 61,1-2.10-11"]],
    ["Jo 3 vv. 16-18", ["João 3,16-18"]],
    ["Jo 3, v. 16", ["João 3,16"]],
    ["Lc. 2, 1-14", ["Lucas 2,1-14"]],
    ["Jo 3,4.9bc", ["João 3,4.9"]],
    ["Is 52,7-10 Sl 98 (97), 1.2-3ab", ["Isaías 52,7-10", "Salmo 98 (97),1-3"]],
    ["Refrão: Sl 33 (32), 12", ["Salmo 33 (32),12"]],
    ["(Sl 33 (32), 12)", ["Salmo 33 (32),12"]],
    ["1. Sl 33 (32), 12", ["Salmo 33 (32),12"]],
    ["Sl 24 (25), 4bc-5ab.8-9.10 e 14", ["Salmo 25 (24),4-5.8-9.10.14"]],
    // A verse part's letters before a dot are no book's abbreviation.
    ["Sl 24 (25), 5ab.8-9", ["Salmo 25 (24),5.8-9"]],
    ["Sl 24 (25), 5ef.8", ["Salmo 25 (24),5.8"]],
    // A dot after a book's number, and one between two references.
    ["1. Samuel 3", ["1 Samuel 3"]],
    ["1. Sm 3", ["1 Samuel 3"]],
    ["1. Cor 13,4", ["1 Coríntios 13,4"]],
    ["1. Cor. 13,4", ["1 Coríntios 13,4"]],
    ["Lc 1; 1. Cor. 13,4", ["Lucas 1", "1 Coríntios 13,4"]],
    ["1. Sam 3; Lc 1", ["1 Samuel 3", "Lucas 1"]],
    ["Jo 3,16; 1. Sam 3", ["João 3,16", "1 Samuel 3"]],
    ["Jo 3,16, 1. Cor 13,4", ["João 3,16", "1 Coríntios 13,4"]],
    ["Lc 1 e 1. Cor 13,4", ["Lucas 1", "1 Coríntios 13,4"]],
    ["Lc 3,1. Jo 4,5", ["Lucas 3,1", "João 4,5"]],
    ["Lc 1; i. cor 13,4", ["Lucas 1", "1 Coríntios 13,4"]],
    // Words after a pair of a list are not glued to its number.
    ["Sl 23 (22) 1.ª Cor 13,4", ["Salmo 23 (22)", "1 Coríntios 13,4"]],
  ])("still reads «%s»", (query, labels) => {
    component.onTyping(query)

    expect(component.passageSuggestions.map((s) => s.label)).toEqual(
      labels.map((label) => `Abrir ${label}`),
    )
    expect(component.unreadNote).toBe("")
  })

  it.each(["Is 12,1; Sl 23 (22) e 24", "amor; Sl 23 (22) v. 1-3"])(
    "offers the psalm of a list when words follow its pair: «%s»",
    (query) => {
      component.onTyping(query)

      const labels = component.passageSuggestions.map((s) => s.label)
      expect(labels.join()).toContain("Salmo 23 (22)")
      expect(component.unreadNote).not.toContain("Sl 23")
    },
  )

  it.each([
    ["Gn 1; Sl 23 (22) amor; Sl 23", "Escolher o Salmo 23"],
    ["Gn 1; Sl 23 (22) amor; Jr 23", "Abrir Jeremias 23"],
  ])("gives no later reference the pair's own words: «%s»", (query, last) => {
    component.onTyping(query)

    const labels = component.passageSuggestions.map((s) => s.label)
    expect(labels).toContain("Abrir Salmo 23 (22)")
    expect(labels.at(-1)).toBe(last)
  })

  it("pairs a psalm after many repeats of another", () => {
    component.onTyping(`${"Sl 23 (22); ".repeat(20)}Sl 24 (23)`)

    expect(component.passageSuggestions.map((s) => s.label)).toEqual([
      "Abrir Salmo 23 (22)",
      "Abrir Salmo 24 (23)",
    ])
  })

  it("reads a long list of pairs without parsing it again for each", () => {
    const started = performance.now()

    component.onTyping("Sl 23 (22),1; ".repeat(400))

    expect(performance.now() - started).toBeLessThan(3000)
  })

  it("keeps a list of passages for the search button once one is opened", async () => {
    const list = "Jo 3,16; Lc 1"
    component.onTyping(list)

    await component.onSearchSubmit(list)

    expect(TestBed.inject(SearchMemoryService).list).toBe(list)
    component.ngOnDestroy()
    expect(TestBed.inject(SearchMemoryService).list).toBe(list)
  })

  it.each(["Mt 5,1-12, 6,1-6", "Gn 1,1-5, 3,1", "Jo 3,16-18, 1. Cor 13,4"])(
    "makes no chapter range of «%s»",
    (typed) => {
      const tidied = TestBed.inject(BibleReferenceService).tidyTyped(typed)

      expect(tidied).toBe(typed)
    },
  )

  it.each([
    ["Jo 3,16 e 18 e 20", "Jo 3,16.18.20"],
    ["Sl 8 e 19 e 20", "Sl 8; 19; 20"],
    ["1 Cor 12 e 13", "1 Cor 12; 13"],
    ["2 Sm 3 e 4", "2 Sm 3; 4"],
    // A list of verses, however its dashes are spaced.
    ["Jo 1, 1 - 5, 9 - 14", "Jo 1, 1 - 5, 9 - 14"],
    ["Jo 3,16 - 18, 20", "Jo 3,16 - 18, 20"],
    ["Mt 5,1-12, 6, 1-6", "Mt 5,1-12, 6, 1-6"],
    ["Gn 1,1-5, 3, 1", "Gn 1,1-5, 3, 1"],
    ["Is 52, 13 – 53, 12, 1 Cor 13,4", "Is 52,13-53,12, 1 Cor 13,4"],
    // No chapter past the book's last: verses, then.
    ["Jo 4, 5 - 42, 45", "Jo 4, 5 - 42, 45"],
    ["Lc 24, 13 - 35, 48", "Lc 24, 13 - 35, 48"],
  ])("tidies «%s»", (typed, tidied) => {
    expect(TestBed.inject(BibleReferenceService).tidyTyped(typed)).toBe(tidied)
  })

  // The header's button, on the list a passage was opened from.
  it("reopens the list, under its own filter, opening nothing", async () => {
    const memory = TestBed.inject(SearchMemoryService)
    memory.last = { term: "amor", books: "luk" } as SearchSnapshot
    memory.list = "Jo 3,16; Lc 1"
    memory.listBooks = "jhn"
    const written = vi.spyOn(TestBed.inject(Location), "replaceState")
    const query = convertToParamMap({ q: memory.list })
    Object.assign(TestBed.inject(ActivatedRoute), {
      queryParamMap: of(query),
      snapshot: { queryParamMap: query },
    })
    Object.assign(TestBed.inject(Router), {
      currentNavigation: () => ({ extras: { info: REOPEN_SEARCH } }),
    })

    const fixture = TestBed.createComponent(SearchComponent)
    fixture.detectChanges()

    const reopened = fixture.componentInstance
    await vi.waitFor(() =>
      expect(reopened.passageSuggestions.map((s) => s.label)).toEqual([
        "Abrir João 3,16",
        "Abrir Lucas 1",
      ]),
    )
    expect(reopened.fieldValue).toBe(memory.list)
    expect(reopened.books).toBe("jhn")
    expect(written.mock.calls.at(-1)?.[2]).toEqual({ books: "jhn" })
    expect(navigate).not.toHaveBeenCalled()
  })

  it("lets the list go once the field is emptied", async () => {
    const memory = TestBed.inject(SearchMemoryService)
    component.onTyping("Jo 3,16; Lc 1")
    await component.onSearchSubmit("Jo 3,16; Lc 1")

    component.onTyping("")
    component.ngOnDestroy()

    expect(memory.list).toBe("")
  })

  // «A seguir» asking which psalm is the list carrying on.
  it("keeps the list through the psalm question of its next passage", async () => {
    const memory = TestBed.inject(SearchMemoryService)
    memory.list = "Jo 3,16; Sl 94; Lc 1"
    Object.assign(TestBed.inject(ActivatedRoute), {
      snapshot: { queryParamMap: convertToParamMap({ q: "Sl 94" }) },
    })
    Object.assign(TestBed.inject(Router), {
      currentNavigation: () => ({ extras: { info: NEXT_OF_LIST } }),
    })
    const written = vi.spyOn(TestBed.inject(Location), "replaceState")
    const asked = TestBed.createComponent(SearchComponent).componentInstance

    await asked.onSearchSubmit("Sl 94")
    asked.ngOnDestroy()

    expect(memory.list).toBe("Jo 3,16; Sl 94; Lc 1")
    // The entry Back returns to names the list, as it carries no info.
    expect(written.mock.calls.at(-1)?.[2]).toEqual({ list: memory.list })
  })

  it("keeps the list on Back to the psalm question", async () => {
    const memory = TestBed.inject(SearchMemoryService)
    memory.list = "Jo 3,16; Sl 94; Lc 1"
    Object.assign(TestBed.inject(ActivatedRoute), {
      snapshot: { queryParamMap: convertToParamMap({ q: "Sl 94" }) },
    })
    vi.spyOn(TestBed.inject(Location), "getState").mockReturnValue({
      list: memory.list,
    })
    const asked = TestBed.createComponent(SearchComponent).componentInstance

    await asked.onSearchSubmit("Sl 94")
    asked.ngOnDestroy()

    expect(memory.list).toBe("Jo 3,16; Sl 94; Lc 1")
  })

  // The search button of another page, and away again without a word.
  it("keeps the list when a blank page is left untouched", () => {
    const memory = TestBed.inject(SearchMemoryService)
    memory.list = "Jo 3,16; Lc 1"

    component.ngOnDestroy()

    expect(memory.list).toBe("Jo 3,16; Lc 1")
  })

  it("keeps a pair after a piece it cannot read", () => {
    component.onTyping("Ex 3; 1 Sem 3,1-10; Sl 23 (22)")

    expect(component.passageSuggestions.map((s) => s.label)).toEqual([
      "Abrir Êxodo 3",
      "Abrir Salmo 23 (22)",
    ])
    expect(component.unreadNote).toBe("Não reconheço: 1 Sem 3,1-10")
  })

  it.each(["Samuel 3; Sl 23 (22)", "Cor 13,4; Sl 72(71),1-2"])(
    "keeps a pair after a numbered book without its number: «%s»",
    (query) => {
      component.onTyping(query)

      expect(component.passageSuggestions.map((s) => s.label)).toEqual([
        expect.stringMatching(/^Abrir Salmo /),
      ])
    },
  )

  it("pairs a psalm by its own entry, not by its number", () => {
    component.onTyping("Sl 116; Sl 115 (116B)")

    expect(component.passageSuggestions.map((s) => s.label)).toEqual([
      "Escolher o Salmo 116",
      "Abrir Salmo 116 (114-115),10",
    ])
  })

  // Tapped, an offer fills the field: "psa 23" is no one's writing.
  it("writes a book as the Bible does in what it offers", () => {
    component.onTyping("Jo 3,16; sal 23")

    expect(component.passageSuggestions.at(-1)?.query).toBe("Sl 23")
  })

  it.each([
    "Livro do Génesis",
    "amor em Coríntios",
    "deut",
    "tess",
    "Samue",
    "mar",
    "sal",
  ])("still searches «%s» as words", async (query) => {
    await component.onSearchSubmit(query)

    expect(navigate).not.toHaveBeenCalled()
    expect(search).toHaveBeenCalled()
  })

  it("takes it for a place wherever else a search is run", () => {
    let outcome: unknown
    TestBed.inject(SearchService)
      .run("Livro do Génesis 9,20")
      .subscribe((result) => (outcome = result))

    expect(outcome).toMatchObject({
      kind: "destination",
      queryParams: { verseStart: 20 },
    })
  })

  it("reads a psalm pair by full name wherever else a search is run", () => {
    let outcome: unknown
    TestBed.inject(SearchService)
      .run("Livro dos Salmos 23 (22) 1-6")
      .subscribe((result) => (outcome = result))

    expect(outcome).toMatchObject({
      kind: "destination",
      queryParams: { verseStart: 1 },
    })
  })

  it("reads a psalm pair by another abbreviation there too", () => {
    let outcome: unknown
    TestBed.inject(SearchService)
      .run("Sal 94 (95), 1-2")
      .subscribe((result) => (outcome = result))

    expect(outcome).toMatchObject({
      kind: "destination",
      link: ["/", "sl", "95"],
      queryParams: { verseStart: 1 },
    })
  })

  it("indexes citations written with a book's full name", async () => {
    const reverse = TestBed.inject(ReverseReferencesService)
    await reverse.ensureIndex()

    // The division's own range, not a citation of itself.
    expect(reverse.incomingFor("gen", 9, 20)).toEqual([])
    // The footnote's citation of another book.
    expect(reverse.incomingFor("jhn", 15, 1)).toHaveLength(1)
  })
})
