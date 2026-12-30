import { isPlatformBrowser } from "@angular/common"
import { Injectable, inject, NgZone, PLATFORM_ID } from "@angular/core"
import { Capacitor } from "@capacitor/core"
import { BehaviorSubject, firstValueFrom } from "rxjs"
import { filter, pairwise } from "rxjs/operators"
import { SHARED_BOOK_INTROS } from "../bible-canon"
import { APP_PLUGIN } from "../tokens"
import { BibleApiService } from "./bible-api.service"
import { NetworkService } from "./network.service"

@Injectable({
  providedIn: "root",
})
export class BookService {
  private apiService = inject(BibleApiService)

  private booksSubject = new BehaviorSubject<Book[]>([])
  private initPromise?: Promise<void>
  books$ = this.booksSubject
    .asObservable()
    .pipe(filter((books) => books.length > 0))
  private unavailableSubject = new BehaviorSubject(false)
  /**
   * True once loading the book list has failed with nothing cached, e.g. a
   * first launch without a connection. The reader shows an empty state with
   * a retry until a later load succeeds.
   */
  booksUnavailable$ = this.unavailableSubject.asObservable()
  private readonly networkService = inject(NetworkService)
  private readonly appPlugin = inject(APP_PLUGIN)
  private readonly ngZone = inject(NgZone)
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID))

  constructor() {
    // APP_INITIALIZER reports failures; an unhandled rejection here would
    // kill the prerender worker and fail the build.
    this.initializeBooks().catch(() => {})
    this.retryWhenLikelyToSucceed()
  }

  /** Loads books before the app starts; concurrent callers share one load. */
  initializeBooks(): Promise<void> {
    if (this.getBooks().length > 0) return Promise.resolve()
    this.initPromise ??= this.loadBooks()
      .catch((error: unknown) => {
        // Never while prerendering: the empty state would be baked into
        // every static page, which instead falls back to client rendering.
        if (this.isBrowser) this.unavailableSubject.next(true)
        throw error
      })
      .finally(() => {
        this.initPromise = undefined
      })
    return this.initPromise
  }

  /** Retries a failed load; failures only keep the empty state up. */
  retryBooks(): Promise<void> {
    return this.initializeBooks().catch(() => {})
  }

  private retryWhenLikelyToSucceed(): void {
    const retryIfUnavailable = () => {
      if (this.unavailableSubject.value) void this.retryBooks()
    }
    this.networkService.isOffline$
      .pipe(
        pairwise(),
        filter(([wasOffline, isOffline]) => wasOffline && !isOffline),
      )
      .subscribe(retryIfUnavailable)
    // A connection may come back while the app is in the background, when
    // the network listener can miss the change.
    if (Capacitor.isNativePlatform()) {
      void this.appPlugin
        .addListener("resume", () => this.ngZone.run(retryIfUnavailable))
        .catch(() => {})
    }
  }

  private async loadBooks(): Promise<void> {
    // Fetch both before emitting: a deep link to /pentateuco/intro must find
    // that book on the first emission or it falls back to the About page.
    const [books, intros] = await Promise.all([
      firstValueFrom(this.apiService.getAvailableBooks()),
      // Standalone introductions are optional.
      firstValueFrom(this.apiService.getIntros()).catch(
        () => [] as IntroSummary[],
      ),
    ])

    const introList = Array.isArray(intros) ? intros : []
    // Clone: the array from BibleApiService is shared with its cache.
    const introSlugs = new Set(introList.map((intro) => intro.slug))
    // Before the list: whoever it reaches must not still read "unavailable".
    this.unavailableSubject.next(false)
    this.booksSubject.next([
      ...books.map((book) => this.withSharedIntro(book, introSlugs)),
      this.getAboutBook(),
      ...introList.map((intro) => this.toIntroBook(intro)),
    ])
  }

  /** Fetches an introduction body and caches it on its synthetic book. */
  async loadGroupIntroBody(book: Book): Promise<Book> {
    const slug = BookService.introSlugFor(book)
    if (!slug || book.introduction?.length) return book
    const intro = await firstValueFrom(this.apiService.getIntro(slug))
    // New object so change detection and the reader's memoised list notice.
    const loaded: Book = { ...book, introduction: intro.introduction ?? [] }
    this.booksSubject.next(
      this.getBooks().map((entry) => (entry.id === book.id ? loaded : entry)),
    )
    return loaded
  }

  /** Points a book at the introduction its edition shares across a cluster. */
  private withSharedIntro(book: Book, available: Set<string>): Book {
    if (book.introduction?.length) return book
    const slug = SHARED_BOOK_INTROS[book.id]
    return slug && available.has(slug)
      ? { ...book, sharedIntroSlug: slug }
      : book
  }

  /** The standalone introduction a book reads from, if any. */
  static introSlugFor(book: Book | undefined): string | undefined {
    return book?.introSlug ?? book?.sharedIntroSlug
  }

  private toIntroBook(intro: IntroSummary): Book {
    const name = this.formatIntroName(intro.name)
    return {
      id: intro.slug,
      name,
      shortName: name,
      abrv: intro.slug,
      chapterCount: 0,
      introduction: [],
      introSlug: intro.slug,
    }
  }

  // Portuguese particles stay lower-case in a title, except as the first word.
  private static readonly TITLE_PARTICLES = new Set([
    "a",
    "ao",
    "aos",
    "as",
    "da",
    "das",
    "de",
    "do",
    "dos",
    "e",
    "em",
    "o",
    "os",
  ])

  /** The USFM headers are upper-case; show them as a normal title. */
  private formatIntroName(name: string): string {
    const trimmed = name.trim()
    if (trimmed !== trimmed.toUpperCase()) return trimmed
    return trimmed
      .toLocaleLowerCase("pt")
      .split(/\s+/)
      .map((word, index) =>
        index > 0 && BookService.TITLE_PARTICLES.has(word)
          ? word
          : word.charAt(0).toLocaleUpperCase("pt") + word.slice(1),
      )
      .join(" ")
  }

  /**
   * Returns the current list of books.
   */
  getBooks(): Book[] {
    return this.booksSubject.getValue()
  }

  /** Ids have no spaces, so "1 Co" is 1co. */
  findBookById(bookId: Book["id"], books = this.getBooks()): Book | undefined {
    if (bookId == null) return undefined
    const id = bookId.replace(/\s+/g, "").toUpperCase()
    return books.find((book) => book.id.toUpperCase() === id)
  }

  findBookByAbrv(
    bookAbrv: Book["abrv"],
    books = this.getBooks(),
  ): Book | undefined {
    return books.find(
      (book) =>
        book.abrv.replace(/\s+/g, " ").trim().toLocaleLowerCase() ===
        bookAbrv.replace(/\s+/g, " ").trim().toLocaleLowerCase(),
    )
  }

  findBookByUrlAbrv(
    bookAbrv: Book["abrv"],
    books = this.getBooks(),
  ): Book | undefined {
    // As typed: "1Cor" and "2Rs" are 1cor and 2rs.
    const urlAbrv = bookAbrv.replace(/\s/g, "").toLowerCase()
    return books.find((book) => this.getUrlAbrv(book) === urlAbrv)
  }

  findBookByName(
    bookName: Book["shortName"],
    books = this.getBooks(),
  ): Book | undefined {
    const normalize = (value: string) =>
      value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .toLocaleLowerCase()
    const normalizeVariants = (value: string) => {
      const base = normalize(value)
      const singular =
        base.length > 1 && base.endsWith("s") ? base.slice(0, -1) : ""
      return [base, singular].filter(Boolean)
    }
    const needle = new Set(normalizeVariants(bookName))
    return books.find((book) =>
      book?.shortName
        ? normalizeVariants(book.shortName).some((variant) =>
            needle.has(variant),
          )
        : false,
    )
  }

  findBook(bookId: Book["id"] | Book["abrv"] | Book["shortName"]): Book {
    // Resolve the most specific identifiers first, then fall back to the About page
    // so the reader always has a safe destination.
    return (
      this.findBookById(bookId) ||
      this.findBookByAbrv(bookId) ||
      this.findBookByUrlAbrv(bookId) ||
      this.findBookByName(bookId) ||
      this.getAboutBook()
    )
  }

  /**
   * The book of the Bible that typed text names ("1 Co", "Joao", "Sl"), if
   * any. Unlike findBook, never the About page, and never an introduction:
   * "Joao 3" is João, though "Cartas de João" has the id "joao".
   */
  findTypedBook(
    text: string,
    // For a reference's book only: a full name on its own, or "sal", is words
    // to search.
    // shortForm, for what a reader types only: the beginning of one book's
    // name, "1 Sam", "Deut".
    { fullName = false, shortForm = false } = {},
  ): Book | undefined {
    const books = this.getBooks().filter(
      (book) => !book.introSlug && book.id !== "about",
    )
    return (
      this.findBookById(text, books) ||
      this.findBookByAbrv(text, books) ||
      this.findBookByUrlAbrv(text, books) ||
      this.findBookByName(text, books) ||
      this.findOnlyName(text) ||
      (fullName
        ? (this.findByFullName(text, books) ??
          this.findByTitle(text, books) ??
          this.findOtherName(text))
        : undefined) ||
      (shortForm ? this.findByShortForm(text, books) : undefined)
    )
  }

  /**
   * Three letters or more that begin one book's name, and only one; its number
   * counts, so "Tess" alone is neither letter.
   */
  private findByShortForm(typed: string, books: Book[]): Book | undefined {
    const compact = (name: string) =>
      name
        .normalize("NFD")
        .replace(/[\u0300-\u036f]|\s/g, "")
        .toLocaleLowerCase()
    // One word: "cântico dos" 3 jovens is no beginning of a name.
    if (/\S\s+\S/.test(typed.replace(/^\s*[1-3]\s*\.?\s*/, "")))
      return undefined
    // "Sam." as it is often written.
    const start = compact(typed.replace(/\./g, ""))
    if (start.replace(/^[1-3]/, "").length < 3) return undefined
    const found = books.filter((book) =>
      compact(book.shortName).startsWith(start),
    )
    return found.length === 1 ? found[0] : undefined
  }

  /** "Livro do Génesis", the name the app shows over the book. */
  private findByFullName(name: string, books: Book[]): Book | undefined {
    const byName = books.map((book) => ({ ...book, shortName: book.name }))
    const found = this.findBookByName(name, byName)
    return found && books.find((book) => book.id === found.id)
  }

  /** Titles said at Mass and by people that the edition's names don't cover. */
  private static readonly OTHER_TITLES: Readonly<Record<string, Book["id"]>> = {
    "apocalipse joao": "rev",
    "carta joao": "1jn",
    "lamentacoes jeremias": "lam",
    "revelacao joao": "rev",
    "sabedoria salomao": "wis",
  }

  /** A title without its filler words: "Carta de São João" is "carta joao". */
  private static titleKey(title: string): string {
    return (
      title
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase()
        .replace(/[.ªº]/g, " ")
        // "Ben-Sirá", not the label's "1 - João".
        .replace(/(\p{L})-(?=\p{L})/gu, "$1 ")
        // "III Carta de João".
        .replace(/\biii(?= +(carta|livro)\b)/g, "3")
        .replace(/\bii(?= +(carta|livro)\b)/g, "2")
        .replace(/\bi(?= +(carta|livro)\b)/g, "1")
        .replace(/\bepistola\b/g, "carta")
        .replace(/\bactos\b/g, "atos")
        .replace(/\bprimeir[ao]\b/g, "1")
        // "Segunda Carta", not "Evangelho segundo".
        .replace(/\b(segunda(?= +carta\b)|segundo(?= +livro\b))/g, "2")
        .replace(/\bterceir[ao]\b/g, "3")
        .replace(/\b(do +apostolo +)?(de +)?((sao|s) +)?paulo\b/g, " ")
        .replace(
          /\b(livro|profeta|profecia|segundo|sao|s|de|do|da|dos|das|a|ao|aos)\b/g,
          " ",
        )
        .replace(/\s+/g, " ")
        .trim()
    )
  }

  /**
   * The book whose full title this is. No abbreviation or short name: among
   * other words they are chance ones, "e Cl" or "1 - João".
   */
  findBookByTitle(title: string): Book | undefined {
    const books = this.getBooks().filter(
      (book) => !book.introSlug && book.id !== "about",
    )
    return this.findByTitle(title, books, (book) => [book.name])
  }

  private findByTitle(
    title: string,
    books: Book[],
    names = (book: Book) => [book.name, book.shortName],
  ): Book | undefined {
    const key = BookService.titleKey(title)
    const id = BookService.OTHER_TITLES[key]
    if (typeof id === "string") return this.findBookById(id, books)
    return books.find((book) =>
      names(book).some((name) => BookService.titleKey(name) === key),
    )
  }

  /**
   * What other Portuguese Bibles, and people, call the books: "/sal/23",
   * "Atos 2". Only before a chapter: on its own, "sal" is a word to search
   * (findOnlyName).
   */
  private static readonly OTHER_NAMES: Readonly<Record<string, Book["id"]>> = {
    sal: "psa",
    hb: "heb",
    jó: "job",
    tobias: "tob",
    cant: "sng",
    canticos: "sng",
    cantares: "sng",
    coelet: "ecc",
    qohelet: "ecc",
    eclesiastico: "sir",
    siracida: "sir",
    ecli: "sir",
    atos: "act",
    actos: "act",
    flp: "php",
    apoc: "rev",
    eclo: "sir",
    jt: "jdt",
    ab: "oba",
    obadias: "oba",
    habacuque: "hab",
    baruque: "bar",
    fm: "phm",
    filemom: "phm",
    "1pd": "1pe",
    "2pd": "2pe",
    "1mc": "1ma",
    "2mc": "2ma",
  }

  /** The other names of a book, for a list that filters by them. */
  static otherNamesOf(id: Book["id"]): string[] {
    return Object.keys(BookService.OTHER_NAMES).filter(
      (name) => BookService.OTHER_NAMES[name] === id,
    )
  }

  /** Of those, the ones that are a book's name and nothing else, alone too. */
  private findOnlyName(name: string): Book | undefined {
    return /^\s*(eclesi[aá]stico|sir[aá]cida|co[eé]let|qohelet|cantares|filemom|obadias|habacuque|baruque)\s*$/i.test(
      name.normalize("NFC"),
    )
      ? this.findOtherName(name)
      : undefined
  }

  /** The book that goes by another name, "Atos" or "Eclesiástico"; see OTHER_NAMES. */
  private findOtherName(name: string): Book | undefined {
    // Composed: "jó" is a key, for Job, as "jo" is João.
    const typed = name.normalize("NFC").replace(/\s+/g, "").toLocaleLowerCase()
    const id =
      BookService.OTHER_NAMES[typed] ??
      BookService.OTHER_NAMES[
        typed.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      ]
    // Not what every object has: "constructor".
    return typeof id === "string" ? this.findBookById(id) : undefined
  }

  /**
   * The book a link's first segment names, as people type it: "jo", "JO",
   * "João", "joao", "gên", "sal". A numbered chapter is a book of the Bible's:
   * "/joao/3" is João, not the introduction to his letters ("/joao/intro").
   * Falls back to the About page, as findBook does.
   */
  findUrlBook(segment: string, chapter: Chapter["number"]): Book {
    // An introduction's own id first: "joao/intro" is «Cartas de João».
    if (chapter === 0) {
      const intro = this.findBook(segment)
      if (intro.id !== "about") return intro
    }
    return (
      this.findTypedBook(segment) ??
      this.findOtherName(segment) ??
      // After the other abbreviations: "jó" is Job, not "jo", João.
      this.findTypedBook(
        segment.normalize("NFD").replace(/[\u0300-\u036f]/g, ""),
      ) ??
      this.findBook(segment)
    )
  }

  getUrlAbrv(book: Book): string {
    return book.abrv.replace(/\s/g, "").toLowerCase()
  }

  /** The address of the book a reference in the text names, as the router reads it. */
  referenceUrlAbrv(name: string, chapter: Chapter["number"]): string {
    let book = this.findUrlBook(name, chapter)
    // The text may print a full name, which typed links do not resolve.
    if (book.id === "about") {
      book = this.findByFullName(name, this.getBooks()) ?? book
    }
    return this.getUrlAbrv(book)
  }

  static readonly INTRO_URL_SEGMENT = "intro"

  /** Chapter 0 (the introduction) reads as /intro; others keep their number. */
  getChapterUrlSegment(chapter: Chapter["number"]): string {
    return chapter === 0 ? BookService.INTRO_URL_SEGMENT : chapter.toString()
  }

  /** Accepts "intro", in any case (and legacy "0"), for the introduction. */
  parseChapterUrlSegment(
    segment: string | null | undefined,
    fallback = 1,
  ): number {
    if (segment == null || segment === "") return fallback
    if (segment.toLowerCase() === BookService.INTRO_URL_SEGMENT) return 0
    // parseInt would accept partial parses like "2junk" or "1.5".
    if (!/^\d+$/.test(segment)) return fallback
    const parsed = Number.parseInt(segment, 10)
    return Number.isSafeInteger(parsed) ? parsed : fallback
  }

  getAboutBook(): Book {
    return {
      id: "about",
      abrv: "Sobre",
      shortName: "Sobre a Bíblia",
      name: "Sobre a Bíblia dos Capuchinhos",
      chapterCount: 1,
    }
  }
}
