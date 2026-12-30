import { NO_ERRORS_SCHEMA } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { provideRouter, Router } from "@angular/router"
import { of } from "rxjs"
import { BibleApiService } from "../../services/bible-api.service"
import { BookService } from "../../services/book.service"
import { NetworkService } from "../../services/network.service"
import { createSpyObj } from "../../testing/spy-obj"
import { SearchComponent } from "./search.component"

/** The books as the API names them. */
const BOOKS = (
  [
    ["jer", "Livro do Profeta Jeremias", "Jeremias", "Jr", 52],
    ["ezk", "Livro do Profeta Ezequiel", "Ezequiel", "Ez", 48],
    ["mat", "Evangelho de São Mateus", "Mateus", "Mt", 28],
    ["mrk", "Evangelho de São Marcos", "Marcos", "Mc", 16],
    ["gen", "Livro do Génesis", "Génesis", "Gn", 50],
    ["job", "Livro de Job", "Job", "Jb", 42],
    ["psa", "Livro dos Salmos", "Salmos", "Sl", 150],
    ["isa", "Livro de Isaías", "Isaías", "Is", 66],
    ["luk", "Evangelho de São Lucas", "Lucas", "Lc", 24],
    ["lam", "Livro das Lamentações", "Lamentações", "Lm", 5],
    ["sng", "Cântico dos Cânticos", "Cântico dos Cânticos", "Ct", 8],
    ["jhn", "Evangelho de São João", "João", "Jo", 21],
    ["act", "Livro dos Atos dos Apóstolos", "Atos dos Apóstolos", "At", 28],
    ["rom", "Carta aos Romanos", "Romanos", "Rm", 16],
    ["1co", "Primeira Carta aos Coríntios", "1 Coríntios", "1 Cor", 16],
    ["heb", "Carta aos Hebreus", "Hebreus", "Heb", 13],
    ["1jn", "Primeira Carta de São João", "1 João", "1 Jo", 5],
    ["3jn", "Terceira Carta de São João", "3 João", "3 Jo", 1],
    ["rev", "Livro do Apocalipse", "Apocalipse", "Ap", 22],
    ["wis", "Livro da Sabedoria", "Sabedoria", "Sb", 19],
    ["sir", "Livro de Ben Sira", "Ben Sira", "Sir", 51],
  ] as const
).map(([id, name, shortName, abrv, chapterCount]) => ({
  id,
  name,
  shortName,
  abrv,
  chapterCount,
}))

describe("SearchComponent: a book by its full name", () => {
  let component: SearchComponent
  let navigate: ReturnType<typeof vi.spyOn>
  let search: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    const api = createSpyObj("BibleApiService", [
      "getAvailableBooks",
      "getIntros",
      "getVerse",
      "getChapter",
      "search",
    ])
    api.getAvailableBooks.mockReturnValue(of(BOOKS))
    api.getIntros.mockReturnValue(of([]))
    api.getVerse.mockReturnValue(of({ number: 1, text: [] }))
    api.getChapter.mockReturnValue(of({ verses: [] }))
    search = api.search
    api.search.mockReturnValue(
      of({ verses: [], total: 0, currentPage: 1, totalPages: 0 }),
    )
    TestBed.configureTestingModule({
      imports: [SearchComponent],
      providers: [
        provideRouter([]),
        { provide: BibleApiService, useValue: api },
        {
          provide: NetworkService,
          useValue: { isOffline: false, isOffline$: of(false) },
        },
      ],
    }).overrideComponent(SearchComponent, {
      set: { schemas: [NO_ERRORS_SCHEMA], imports: [], template: "" },
    })
    await TestBed.inject(BookService).initializeBooks()
    navigate = vi
      .spyOn(TestBed.inject(Router), "navigate")
      .mockResolvedValue(true)
    component = TestBed.createComponent(SearchComponent).componentInstance
  })

  const opened = async (query: string) => {
    navigate.mockClear()
    await component.onSearchSubmit(query)
    const link = navigate.mock.calls[0]?.[0] as string[] | undefined
    return link?.slice(1).join("/")
  }

  it.each([
    ["Apocalipse de São João 21,1-5", "rev/21"],
    ["Carta de São João 4,8", "1jn/4"],
    ["Carta de S. João 4,8", "1jn/4"],
    ["Carta de s. joão 4,8", "1jn/4"],
    ["s. joão 3,16", "jhn/3"],
    ["S. joão 3,16", "jhn/3"],
    ["s. mateus 5,1", "mat/5"],
    ["Terceira Carta de João 4", "3jn/1"],
    ["Leitura da Profecia de Ezequiel 37,1", "ezk/37"],
    ["Evangelho de Jesus Cristo segundo São Mateus 5,1", "mat/5"],
    ["Evangelho de Nosso Senhor Jesus Cristo segundo São João 3,16", "jhn/3"],
    ["Lamentações de Jeremias 3,22", "lam/3"],
    ["Sabedoria de Salomão 3,1", "wis/3"],
    ["Primeira Carta de São Paulo aos Coríntios 13", "1co/13"],
    ["Leitura da Carta de São Paulo aos Romanos 8", "rom/8"],
    ["Ben-Sirá 3,3", "sir/3"],
    ["Actos dos Apóstolos 2,1", "act/2"],
    ["Ecli 3,3", "sir/3"],
    ["Apocalipse 21,1-5", "rev/21"],
    ["Cântico dos Cânticos 2,1", "sng/2"],
    ["Evangelho segundo São João 3,16", "jhn/3"],
    ["São João 3,16", "jhn/3"],
    ["Carta aos Hebreus 11,1", "heb/11"],
    ["Evangelho de Jo 3,16", "jhn/3"],
    ["Dia 1 - João 3,16", "jhn/3"],
    ["1 - João 3,16", "jhn/3"],
    ["Dia 3 - João 3,16", "jhn/3"],
    ["III Carta de João 4", "3jn/1"],
    ["ver III Carta de João 4", "3jn/1"],
    ["Santo Evangelho segundo São João 3,16", "jhn/3"],
    [
      "Proclamação do Santo Evangelho de Jesus Cristo segundo São Lucas 1,26-38",
      "luk/1",
    ],
    ["Primeira Leitura: Leitura do Livro do Génesis 3,1", "gen/3"],
    ["Início do Evangelho de São Marcos 1,1", "mrk/1"],
    ["Leitura de Gen 3,1", "gen/3"],
    ["Evangelho de Mat 5,3", "mat/5"],
    ["Leitura da Rom 8,1", "rom/8"],
    ["Leitura dos Act 2,1", "act/2"],
    ["Leitura da 1 Coríntios 13", "1co/13"],
    ["Leitura do 1 João 4", "1jn/4"],
    ["Evangelho de Mt 5,3", "mat/5"],
    ["Leitura de Is 40,1", "isa/40"],
    ["Leitura de Is 40,1-5; Lc 1,26-38", "isa/40"],
    ["Primeira Leitura do Livro do Génesis 3,1", "gen/3"],
    ["Segunda Leitura da Carta aos Romanos 8", "rom/8"],
    ["Segunda Leitura da Primeira Carta aos Coríntios 13", "1co/13"],
    // Whatever stands before a book's name.
    ["Evangelho: São João 3,16", "jhn/3"],
    ["Evangelho: S. Mateus 5,1", "mat/5"],
    ["Primeira Leitura: Leitura da Profecia de Ezequiel 37,1", "ezk/37"],
    ["ver São João 3,16", "jhn/3"],
    ["Evangelho: São João 3,16; Sl 23", "jhn/3"],
    // Before a whole title too, not only a name.
    ["Segunda Leitura: Leitura do Apocalipse de São João 21,1", "rev/21"],
    ["ver Carta de São João 4,8", "1jn/4"],
    ["Início da Terceira Carta de João 4", "3jn/1"],
    [
      "Segunda Leitura: Leitura da Primeira Carta de São Paulo aos Coríntios 13",
      "1co/13",
    ],
    ["Revelação segundo João 4", "rev/4"],
    ["Evangelho: São João 3,16; ver Apocalipse de São João 21", "jhn/3"],
  ])("opens %s at %s", async (query, link) => {
    expect(await opened(query)).toBe(link)
  })

  it("does not search the words of a psalm named after de", async () => {
    await opened("Leitura do Salmo 23")
    expect(search).not.toHaveBeenCalled()
  })

  it("offers the letter after another reference, not its last word's book", () => {
    component.onTyping("Lc 3,16 Carta de São João 4")
    expect(component.passageSuggestions.map(({ label }) => label)).toEqual([
      "Abrir Lucas 3,16",
      "Abrir 1 João 4",
    ])
  })

  it("keeps a paired psalm after a title that joins two references", () => {
    component.onTyping("ver Terceira Carta de João 4-7.9-10; Sl 23 (22)")
    expect(component.passageSuggestions.map(({ label }) => label)).toEqual([
      "Abrir 3 João 1,4-7.9-10",
      "Abrir Salmo 23 (22)",
    ])
  })

  // Not a title: the book its last word names opens, as anywhere in a text.
  it.each([
    ["Vida de São João 3", "jhn/3"],
    ["Paciência de Job 3", "job/3"],
    ["Oração de Jeremias 5", "jer/5"],
  ])("opens %s at %s", async (query, link) => {
    expect(await opened(query)).toBe(link)
  })
})
