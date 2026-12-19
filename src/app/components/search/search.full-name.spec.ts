import { NO_ERRORS_SCHEMA } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { ActivatedRoute, convertToParamMap, Router } from "@angular/router"
import { of } from "rxjs"
import { BibleApiService } from "../../services/bible-api.service"
import { BookService } from "../../services/book.service"
import { SearchService } from "../../services/search.service"
import { SearchComponent } from "./search.component"

// The real BookService and BibleReferenceService: the names are what is tested.
describe("SearchComponent, a book's full name in a reference", () => {
  const books = [
    ["gen", "Gn", "Génesis", "Livro do Génesis", 50],
    ["psa", "Sl", "Salmos", "Livro dos Salmos", 150],
    ["jhn", "Jo", "João", "Evangelho de São João", 21],
    ["1co", "1 Cor", "1 Coríntios", "Primeira Carta aos Coríntios", 16],
  ].map(([id, abrv, shortName, name, chapterCount]) => ({
    id,
    abrv,
    shortName,
    name,
    chapterCount,
  })) as Book[]

  const navigate = vi.fn().mockResolvedValue(true)
  const search = vi.fn(() =>
    of({ verses: [], total: 0, currentPage: 1, totalPages: 0 }),
  )
  let component: SearchComponent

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
            getVerse: () => of({}),
            getChapter: () => of({ verses: [{ number: 20 }] }),
            search,
          },
        },
        {
          provide: Router,
          useValue: { navigate, currentNavigation: () => null },
        },
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: of(convertToParamMap({})) },
        },
      ],
    }).overrideComponent(SearchComponent, {
      set: { schemas: [NO_ERRORS_SCHEMA], imports: [] },
    })
    await TestBed.inject(BookService).initializeBooks()
    const fixture = TestBed.createComponent(SearchComponent)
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
  ])("opens %s", async (query, book, chapter, queryParams) => {
    await component.onSearchSubmit(query)

    expect(navigate).toHaveBeenCalledWith(["/", book, chapter], { queryParams })
  })

  it.each(["Livro do Génesis", "amor em Coríntios"])(
    "still searches «%s» as words",
    async (query) => {
      await component.onSearchSubmit(query)

      expect(navigate).not.toHaveBeenCalled()
      expect(search).toHaveBeenCalled()
    },
  )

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
})
