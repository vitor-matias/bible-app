import {
  HttpClient,
  HttpErrorResponse,
  type HttpEvent,
  HttpEventType,
  type HttpResponse,
} from "@angular/common/http"
import { Injectable, Injector, inject } from "@angular/core"
import { pendingUntilEvent } from "@angular/core/rxjs-interop"
import { Capacitor } from "@capacitor/core"
import {
  catchError,
  filter,
  finalize,
  from,
  type MonoTypeOperatorFunction,
  map,
  type Observable,
  of,
  retry,
  shareReplay,
  switchMap,
  TimeoutError,
  tap,
  throwError,
  timeout,
  timer,
} from "rxjs"
import { apiBaseUrl } from "../config"
import { isBrowser } from "../utils/platform"
import { AnalyticsService } from "./analytics.service"
import { OfflineDataService } from "./offline-data.service"

const IS_SERVER = !isBrowser()

/** 4xx responses that retrying cannot fix; 408 and 429 mean "ask again". */
function isPermanentFailure(error: unknown): boolean {
  if (!(error instanceof HttpErrorResponse)) return false
  const { status } = error
  return status >= 400 && status < 500 && status !== 408 && status !== 429
}

/** No connection: the request failed, or the service worker answered 504 for it. */
function isOutOfReach(error: unknown): boolean {
  return (
    error instanceof HttpErrorResponse &&
    (error.status === 0 || error.status === 504)
  )
}

/**
 * Prerender-only timeout plus retry with backoff, so a hung connection or
 * transient rate limiting cannot hang the build or ship empty pages.
 */
export function createApiResilience<T>(
  isServer: boolean,
  timeoutMs = 20_000,
  retryCount = 3,
  retryBaseDelayMs = 300,
): MonoTypeOperatorFunction<T> {
  if (!isServer) {
    return (source) => source
  }
  return (source) =>
    source.pipe(
      timeout(timeoutMs),
      retry({
        count: retryCount,
        delay: (error, attempt) => {
          // Rethrowing from the delay factory fails the retry immediately.
          if (isPermanentFailure(error)) throw error
          return timer(retryBaseDelayMs * 2 ** attempt)
        },
      }),
    )
}

function serverRetry<T>() {
  return createApiResilience<T>(IS_SERVER)
}

/**
 * In the app, a connection that opens but never answers would leave the reader
 * empty until iOS gives up on it; failing sooner brings up the retry screen.
 */
export const REQUEST_TIMEOUT_MS = 15_000

function requestTimeout<T>(): MonoTypeOperatorFunction<T> {
  // The server already times out and retries (createApiResilience).
  return IS_SERVER ? (source) => source : timeout(REQUEST_TIMEOUT_MS)
}

/**
 * A request's body, failing once nothing has arrived for REQUEST_TIMEOUT_MS
 * rather than after it in all: on 2G the book list (~180 kB) takes longer.
 */
function bodyArrivingInTime<T>(
  request: Observable<HttpEvent<T>>,
): Observable<T> {
  return request.pipe(
    // Each progress event restarts the wait.
    IS_SERVER ? (source) => source : timeout({ each: REQUEST_TIMEOUT_MS }),
    filter(
      (event): event is HttpResponse<T> =>
        event.type === HttpEventType.Response,
    ),
    map((response) => response.body as T),
  )
}

/** A books body that parsed but isn't the list. */
class UnexpectedBookListError extends Error {}

/**
 * Why the book list request failed, for the `books_load_failed` event. Never
 * the body itself: a Wi-Fi login page may name the place.
 */
export function describeBookListFailure(
  error: unknown,
): Record<string, string | number> {
  if (error instanceof TimeoutError) return { reason: "timeout" }
  if (error instanceof UnexpectedBookListError) return { reason: "not_a_list" }
  if (!(error instanceof HttpErrorResponse)) return { reason: "other" }
  if (error.status === 0) return { reason: "network" }
  const contentType =
    error.headers?.get("content-type")?.split(";")[0].trim() || "unknown"
  // HttpClient's error for a body it can't parse: an HTML page, or JSON cut short.
  const reason =
    error.error?.error instanceof SyntaxError ? "not_json" : "http_error"
  return { reason, status: error.status, contentType }
}

/**
 * Survives between prerenders in one worker, so a listing is fetched once
 * instead of ~1200 times. Never caches an empty response: every later render
 * would resolve every book to the About page instead of failing.
 */
export function createServerBooksCache<T = Book>(
  isServer: boolean,
): {
  read(): T[] | null
  write(books: T[]): void
} {
  let cached: T[] | null = null
  return {
    read: () => (isServer && cached?.length ? cached : null),
    write: (books) => {
      if (isServer && Array.isArray(books) && books.length > 0) cached = books
    },
  }
}

const serverBooksCache = createServerBooksCache(IS_SERVER)
const serverIntrosCache = createServerBooksCache<IntroSummary>(IS_SERVER)

@Injectable({
  providedIn: "root",
})
export class BibleApiService {
  private http = inject(HttpClient)
  private injector = inject(Injector)
  private offlineDataService = inject(OfflineDataService)

  api = apiBaseUrl
  // Track in-flight chapter requests by book+chapter so concurrent navigation
  // shares the same fetch without leaking the result across different chapters.
  private readonly chapterRequests = new Map<string, Observable<Chapter>>()

  // Keep a shared books request alive long enough for all early subscribers to reuse it.
  private booksRequest$: Observable<Book[]> | null = null
  books: Book[] = []
  private readonly analyticsService = inject(AnalyticsService)

  getAvailableBooks(): Observable<Book[]> {
    return from(this.offlineDataService.getCachedBooksAsync()).pipe(
      switchMap((cachedBooks) => {
        // Cached group-intro records (introSlug set) are not real books;
        // BookService builds its own from getIntros(), so drop them here.
        const realBooks = cachedBooks.filter((book) => !book.introSlug)
        if (realBooks.length) {
          this.books = realBooks
          return of(realBooks)
        }
        if (this.books.length) {
          return of(this.books)
        }
        const cachedServerBooks = serverBooksCache.read()
        if (cachedServerBooks) {
          this.books = cachedServerBooks
          return of(cachedServerBooks)
        }
        // Offline too: in a browser tab the service worker may answer from
        // its cache, and without one the request fails as fast.
        if (!this.booksRequest$) {
          // shareReplay(1) deduplicates the initial books fetch during app bootstrap.
          this.booksRequest$ = bodyArrivingInTime(
            this.http.get<Book[]>(`${this.api}/books`, {
              observe: "events",
              reportProgress: true,
            }),
          ).pipe(
            serverRetry(),
            tap((books) => {
              // A body that parses but isn't the list (a proxy's error page)
              // fails like any other, so a retry asks the server again.
              if (!Array.isArray(books)) {
                throw new UnexpectedBookListError(
                  "Unexpected response for the book list",
                )
              }
              this.books = books
              serverBooksCache.write(books)
            }),
            catchError((error) => {
              this.booksRequest$ = null
              void this.analyticsService.track(
                "books_load_failed",
                describeBookListFailure(error),
              )
              return throwError(() => error)
            }),
            shareReplay(1),
          )
        }
        return this.booksRequest$
      }),
    )
  }

  getChapter(book: string, chapter: number): Observable<Chapter> {
    return from(
      this.offlineDataService.getCachedChapterAsync(book, chapter),
    ).pipe(
      switchMap((cached) => {
        if (cached?.verses && cached.verses.length > 0) {
          return of(cached)
        }

        const requestKey = `${book}:${chapter}`
        const existingRequest = this.chapterRequests.get(requestKey)
        if (existingRequest) {
          return existingRequest
        }

        // Cache the observable itself so repeated requests for the same chapter
        // share one HTTP call and still complete independently from other chapters.
        const request = (
          this.http.get(`${this.api}/${book}/${chapter}`) as Observable<Chapter>
        ).pipe(
          serverRetry(),
          requestTimeout(),
          // An empty 200 parses as null: fail, or the reader shows no text.
          tap((body) => {
            if (!Array.isArray(body?.verses)) {
              throw new Error("Unexpected response for a chapter")
            }
          }),
          finalize(() => {
            this.chapterRequests.delete(requestKey)
          }),
          shareReplay({ bufferSize: 1, refCount: true }),
        )

        this.chapterRequests.set(requestKey, request)
        return request
      }),
      // The prerender serializes a page once the app is stable. Zone.js held
      // it unstable through the cache lookup's promise; zoneless, only this.
      pendingUntilEvent(this.injector),
    )
  }

  /** Listing of the standalone introductions (whole Bible, testaments, groups). */
  getIntros(): Observable<IntroSummary[]> {
    return from(
      this.offlineDataService.getCachedGroupIntroSummariesAsync(),
    ).pipe(
      switchMap((cached) => {
        // A partially preloaded cache is only a fallback: served as the
        // listing it would hide the missing introductions.
        const complete =
          cached.length > 0 && this.offlineDataService.areGroupIntrosCached()
        if (complete) return of(cached)
        const cachedServerIntros = serverIntrosCache.read()
        if (cachedServerIntros) return of(cachedServerIntros)
        return (
          this.http.get(`${this.api}/intros`) as Observable<IntroSummary[]>
        ).pipe(
          serverRetry(),
          // BookService waits for these with the books.
          requestTimeout(),
          tap((intros) => serverIntrosCache.write(intros)),
          catchError((error) =>
            cached.length ? of(cached) : throwError(() => error),
          ),
        )
      }),
    )
  }

  /** One standalone introduction, including its body. */
  getIntro(slug: string): Observable<GroupIntro> {
    return from(this.offlineDataService.getCachedGroupIntroAsync(slug)).pipe(
      switchMap((cached) => {
        if (cached) return of(cached)
        return (
          this.http.get(
            `${this.api}/intros/${encodeURIComponent(slug)}`,
          ) as Observable<GroupIntro>
        ).pipe(serverRetry(), requestTimeout())
      }),
      pendingUntilEvent(this.injector),
    )
  }

  /** `books`: comma-separated ids to search within; "" for the whole Bible. */
  search(
    query: string,
    page = 1,
    limit = 50,
    books = "",
  ): Observable<VersePage> {
    return (
      this.http.get(
        `${this.api}/search?text=${encodeURIComponent(query)}&page=${page}&limit=${limit}&semantic=true${books ? `&books=${books}` : ""}`,
        // The service worker would keep what was searched on disk. Native has
        // no service worker, and a custom header forces a CORS preflight there.
        {
          headers: Capacitor.isNativePlatform()
            ? {}
            : { "ngsw-bypass": "true" },
        },
      ) as Observable<VersePage>
    ).pipe(requestTimeout())
  }

  /**
   * One verse. Out of reach, it comes from its chapter: the service worker
   * keeps each chapter read, not its verses one by one.
   */
  getVerse(book: string, chapter: number, verse: number): Observable<Verse> {
    return from(
      this.offlineDataService.getCachedVerseAsync(book, chapter, verse),
    ).pipe(
      switchMap((cached) => {
        if (cached?.text && cached?.text?.length > 0) {
          return of(cached)
        }
        return (
          this.http.get(
            `${this.api}/${book}/${chapter}/${verse}`,
          ) as Observable<Verse>
        ).pipe(
          requestTimeout(),
          catchError((error) => {
            if (!isOutOfReach(error)) throw error
            return this.getChapter(book, chapter).pipe(
              catchError(() => throwError(() => error)),
              map(({ verses }) => {
                const found = verses?.find(({ number }) => number === verse)
                if (!found) throw new HttpErrorResponse({ status: 404 })
                return found
              }),
            )
          }),
        )
      }),
    )
  }
}
