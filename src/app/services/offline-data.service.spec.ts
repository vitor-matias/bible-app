import {
  HttpClientTestingModule,
  HttpTestingController,
} from "@angular/common/http/testing"
import { TestBed } from "@angular/core/testing"
import { Capacitor } from "@capacitor/core"
import { BehaviorSubject } from "rxjs"
import type { Mock, MockInstance } from "vitest"
import { createSpyObj, type SpyObj } from "../testing/spy-obj"
import { AnalyticsService } from "./analytics.service"
import { DatabaseService } from "./database.service"
import { NetworkService } from "./network.service"
import {
  OfflineDataService,
  PRELOAD_RETRY_BASE_MS,
  PRELOAD_TIMEOUT_MS,
  REJECTED_HASH_RETRY_MS,
} from "./offline-data.service"

describe("OfflineDataService", () => {
  let service: OfflineDataService
  let networkService: SpyObj<NetworkService>
  let offline$: BehaviorSubject<boolean>
  let httpMock: HttpTestingController
  let catalogHash: MockInstance<OfflineDataService["fetchCatalogHash"]>
  let mockLocalStorage: {
    _storage: Record<string, string>
    getItem: Mock
    setItem: Mock
    removeItem: Mock
    clear: Mock
    key: Mock
    length: number
    // biome-ignore lint/suspicious/noExplicitAny: Mock local storage needs dynamic access
    [key: string]: any
  }

  const THIRTY_DAYS_MS = 1000 * 60 * 60 * 24 * 30
  const FORTY_ONE_DAYS_MS = 1000 * 60 * 60 * 24 * 41

  const mockBooks: Book[] = [
    {
      id: "gen",
      name: "Genesis",
      shortName: "Genesis",
      abrv: "Gn",
      chapterCount: 50,
      chapters: [
        {
          bookId: "gen",
          number: 1,
          verses: [
            {
              bookId: "gen",
              chapterNumber: 1,
              number: 1,
              verseLabel: "1",
              text: [
                {
                  type: "text",
                  text: "In the beginning...",
                },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "exo",
      name: "Exodus",
      shortName: "Exodus",
      abrv: "Ex",
      chapterCount: 40,
    },
  ]

  const introRecord: Book = {
    id: "pentateuco",
    name: "Pentateuco",
    shortName: "Pentateuco",
    abrv: "pentateuco",
    chapterCount: 0,
    introSlug: "pentateuco",
    introduction: [],
  }

  let databaseService: SpyObj<DatabaseService>

  const flushMicrotasks = async () => {
    for (let i = 0; i < 10; i++) {
      await Promise.resolve()
    }
  }

  const flushMacrotask = () => new Promise((resolve) => setTimeout(resolve, 0))

  // The intros request is only issued after setCachedBooks(books) settles,
  // a deeper chain than a plain flushMicrotasks() reliably covers — a
  // macrotask flush drains everything in between instead of counting hops.
  const flushIntros = async (summaries: IntroSummary[] = []) => {
    await flushMacrotask()
    httpMock.expectOne("v1/intros").flush(summaries)
  }

  beforeEach(() => {
    // Mock localStorage
    mockLocalStorage = {
      _storage: {} as Record<string, string>,
      getItem: vi
        .fn()
        .mockName("getItem")
        .mockImplementation((key: string) => {
          return mockLocalStorage._storage[key] || null
        }),
      setItem: vi
        .fn()
        .mockName("setItem")
        .mockImplementation((key: string, value: string) => {
          mockLocalStorage._storage[key] = value
        }),
      removeItem: vi
        .fn()
        .mockName("removeItem")
        .mockImplementation((key: string) => {
          delete mockLocalStorage._storage[key]
        }),
      clear: vi
        .fn()
        .mockName("clear")
        .mockImplementation(() => {
          mockLocalStorage._storage = {}
        }),
      key: vi.fn().mockName("key"),
      length: 0,
    }
    vi.spyOn(window, "localStorage", "get").mockReturnValue(mockLocalStorage)
    // Persisted schema matches the current version, so no migration runs.
    mockLocalStorage._storage["booksCacheSchemaVersion"] = "2"

    // Mock DatabaseService
    const spy = createSpyObj("DatabaseService", [
      "getAll",
      "clearAndPutAll",
      "clear",
    ])
    spy.getAll.mockResolvedValue([])
    spy.clearAndPutAll.mockResolvedValue(undefined)
    spy.clear.mockResolvedValue(undefined)

    // Mock NetworkService
    offline$ = new BehaviorSubject(false)
    const networkSpy = createSpyObj<NetworkService>(
      "NetworkService",
      ["refresh"],
      { isOffline: false, isOffline$: offline$ },
    )
    networkSpy.refresh.mockResolvedValue(undefined)

    const analyticsSpy = createSpyObj("AnalyticsService", ["track"])
    analyticsSpy.track.mockResolvedValue(undefined)

    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        OfflineDataService,
        { provide: DatabaseService, useValue: spy },
        { provide: NetworkService, useValue: networkSpy },
        { provide: AnalyticsService, useValue: analyticsSpy },
      ],
    })
    service = TestBed.inject(OfflineDataService)
    databaseService = TestBed.inject(DatabaseService) as SpyObj<DatabaseService>
    networkService = TestBed.inject(NetworkService) as SpyObj<NetworkService>
    httpMock = TestBed.inject(HttpTestingController)
    // An API without the catalog hash; the specs that need one answer it.
    catalogHash = vi
      .spyOn(service, "fetchCatalogHash")
      .mockResolvedValue(undefined)
  })

  afterEach(() => {
    httpMock.verify()
    mockLocalStorage._storage = {}
  })

  it("should be created", () => {
    expect(service).toBeTruthy()
  })

  it("knows the Bible was downloaded by its flag, before reading the records", () => {
    expect(service.isBibleDownloaded()).toBe(false)
    mockLocalStorage._storage["booksCacheReady"] = "true"
    expect(service.isBibleDownloaded()).toBe(true)
  })

  describe("preloadAllBooksAndChapters", () => {
    it("should skip preload if cache is already valid", async () => {
      mockLocalStorage._storage["booksCacheReady"] = "true"
      mockLocalStorage._storage["groupIntrosCacheReady"] = "true"
      mockLocalStorage._storage["booksCacheTimestamp"] = Date.now().toString()
      databaseService.getAll.mockResolvedValue([...mockBooks, introRecord])

      await service.preloadAllBooksAndChapters()

      httpMock.expectNone("v1/books?withChapters=true")
      httpMock.expectNone("v1/intros")
    })

    // Nothing could tell when such a cache went stale (its age, the
    // catalog's hash), so the chapters come from the API instead.
    it("keeps no offline Bible without localStorage", async () => {
      const localStorageSpy = Object.getOwnPropertyDescriptor(
        window,
        "localStorage",
      )?.get as Mock
      localStorageSpy.mockImplementation(() => {
        throw new Error("denied")
      })
      databaseService.getAll.mockResolvedValue([...mockBooks, introRecord])
      catalogHash.mockResolvedValue("new")

      await service.preloadAllBooksAndChapters()

      httpMock.expectNone("v1/books?withChapters=true")
      httpMock.expectNone("v1/intros")
      expect(await service.getCachedBooksAsync()).toEqual([])
      expect(databaseService.getAll).not.toHaveBeenCalled()
    })

    describe("catalog hash", () => {
      // The hash of the books the mock API serves, as the app computes it.
      let served: string
      beforeEach(async () => {
        const digest = await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(JSON.stringify(mockBooks)),
        )
        served = Array.from(new Uint8Array(digest), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("")
        mockLocalStorage._storage["booksCacheReady"] = "true"
        mockLocalStorage._storage["groupIntrosCacheReady"] = "true"
        mockLocalStorage._storage["booksCacheTimestamp"] = Date.now().toString()
        databaseService.getAll.mockResolvedValue([...mockBooks, introRecord])
      })

      // A reimport (Ester's numbered additions) reaches a fresh cache.
      it("downloads the books again when the catalog hashes differently", async () => {
        mockLocalStorage._storage["booksCacheHash"] = "old"
        catalogHash.mockResolvedValue(served)

        const promise = service.preloadAllBooksAndChapters()
        await flushMacrotask()
        httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
        // Refreshed with the books, which restart their 40-day clock.
        await flushIntros()
        await promise

        expect(mockLocalStorage._storage["booksCacheHash"]).toBe(served)
      })

      // Caches from before the hash get it with one more download.
      it("downloads the books again when the cache has no hash", async () => {
        catalogHash.mockResolvedValue(served)

        const promise = service.preloadAllBooksAndChapters()
        await flushMacrotask()
        httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
        await flushIntros()
        await promise

        expect(mockLocalStorage._storage["booksCacheHash"]).toBe(served)
      })

      // Only a hash computed here is kept: it describes the books stored.
      it("keeps the hash it computed when the API gives none", async () => {
        mockLocalStorage._storage["booksCacheHash"] = "old"
        mockLocalStorage._storage["booksCacheTimestamp"] = (
          Date.now() - FORTY_ONE_DAYS_MS
        ).toString()

        const promise = service.preloadAllBooksAndChapters()
        await flushMacrotask()
        httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
        await flushIntros()
        await promise

        expect(mockLocalStorage._storage["booksCacheHash"]).toBe(served)
      })

      // A download altered on the way, or from mid-reimport, isn't stored.
      it("keeps the cache and its hash when the download doesn't match the API's hash", async () => {
        vi.spyOn(console, "error").mockReturnValue(undefined)
        mockLocalStorage._storage["booksCacheHash"] = "old"
        catalogHash.mockResolvedValue("not what was served")

        const promise = service.preloadAllBooksAndChapters()
        await flushMacrotask()
        httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
        await flushMacrotask()
        await promise

        expect(databaseService.clearAndPutAll).not.toHaveBeenCalled()
        expect(mockLocalStorage._storage["booksCacheHash"]).toBe("old")
        expect(mockLocalStorage._storage["groupIntrosCacheReady"]).toBe("true")
        // Neither are the introductions refreshed with it.
        httpMock.expectNone("v1/intros")
      })

      describe("when the browser can't hash", () => {
        beforeEach(() => {
          vi.spyOn(crypto.subtle, "digest").mockRejectedValue(
            new DOMException("not available", "NotSupportedError"),
          )
          vi.spyOn(console, "error").mockReturnValue(undefined)
          mockLocalStorage._storage["booksCacheHash"] = "old"
        })

        // Nothing to check it against: stored as before, with no hash.
        it("stores a download the API gave no hash for, dropping the old hash", async () => {
          mockLocalStorage._storage["booksCacheTimestamp"] = (
            Date.now() - FORTY_ONE_DAYS_MS
          ).toString()

          const promise = service.preloadAllBooksAndChapters()
          await flushMacrotask()
          httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
          await flushIntros()
          await promise

          expect(databaseService.clearAndPutAll).toHaveBeenCalled()
          expect(mockLocalStorage._storage["booksCacheHash"]).toBeUndefined()
        })

        // It can't be confirmed, so it isn't stored.
        it("rejects a download the API gave a hash for", async () => {
          catalogHash.mockResolvedValue(served)

          const promise = service.preloadAllBooksAndChapters()
          await flushMacrotask()
          httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
          await flushMacrotask()
          await promise

          expect(databaseService.clearAndPutAll).not.toHaveBeenCalled()
          expect(mockLocalStorage._storage["booksCacheHash"]).toBe("old")
        })
      })

      // A reimport that removed or renamed a book would otherwise keep it.
      it("replaces the stored books on a full download, keeping the introductions", async () => {
        catalogHash.mockResolvedValue(served)
        const removed = { ...mockBooks[0], id: "removed", name: "Removed" }
        databaseService.getAll.mockResolvedValue([
          ...mockBooks,
          removed,
          introRecord,
        ])

        const promise = service.preloadAllBooksAndChapters()
        await flushMacrotask()
        httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
        await flushIntros()
        await promise

        const ids = (await service.getCachedBooksAsync()).map((book) => book.id)
        expect(ids).not.toContain("removed")
        expect(ids).toContain(introRecord.id)
      })

      // Every reconnect runs the preload again.
      it("downloads no more for an hour while the API serves the hash it rejected", async () => {
        vi.spyOn(console, "error").mockReturnValue(undefined)
        mockLocalStorage._storage["booksCacheHash"] = "old"
        catalogHash.mockResolvedValue("not what was served")

        const first = service.preloadAllBooksAndChapters()
        await flushMacrotask()
        httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
        await flushMacrotask()
        await first

        await service.preloadAllBooksAndChapters()
        httpMock.expectNone("v1/books?withChapters=true")

        // An hour on, the same hash is tried again (a mismatch caught
        // mid-reimport may have cleared).
        const now = Date.now()
        vi.spyOn(Date, "now").mockReturnValue(now + REJECTED_HASH_RETRY_MS + 1)
        const second = service.preloadAllBooksAndChapters()
        await flushMacrotask()
        httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
        await flushMacrotask()
        await second

        // A new hash (the catalog fixed) is tried again.
        catalogHash.mockResolvedValue(served)
        const third = service.preloadAllBooksAndChapters()
        await flushMacrotask()
        httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
        await flushIntros()
        await third
        expect(mockLocalStorage._storage["booksCacheHash"]).toBe(served)
      })

      // Each later preload would find the same mismatch and download again.
      it("downloads no more this session when the hash can't be stored", async () => {
        vi.spyOn(console, "error").mockReturnValue(undefined)
        mockLocalStorage._storage["booksCacheHash"] = "old"
        catalogHash.mockResolvedValue(served)
        const setItem = mockLocalStorage.setItem.getMockImplementation()
        mockLocalStorage.setItem.mockImplementation(
          (key: string, value: string) => {
            if (key === "booksCacheHash") throw new DOMException("full")
            setItem?.(key, value)
          },
        )

        const promise = service.preloadAllBooksAndChapters()
        await flushMacrotask()
        httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
        await flushIntros()
        await promise

        await service.preloadAllBooksAndChapters()
        httpMock.expectNone("v1/books?withChapters=true")
      })

      // An app closed mid-refresh kept the old introductions' flag, which
      // the restarted 40-day clock then vouched for.
      it("drops the introductions' flag until they are fetched again", async () => {
        mockLocalStorage._storage["booksCacheHash"] = "old"
        catalogHash.mockResolvedValue(served)

        void service.preloadAllBooksAndChapters()
        await flushMacrotask()
        httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
        await flushMacrotask()

        // The introductions request is still out, as when the app closes.
        expect(
          mockLocalStorage._storage["groupIntrosCacheReady"],
        ).toBeUndefined()
        httpMock.expectOne("v1/intros").flush([])
      })

      it("keeps the cache when the catalog hashes the same", async () => {
        mockLocalStorage._storage["booksCacheHash"] = "same"
        catalogHash.mockResolvedValue("same")

        await service.preloadAllBooksAndChapters()

        httpMock.expectNone("v1/books?withChapters=true")
      })

      it("asks for no hash offline", async () => {
        Object.defineProperty(networkService, "isOffline", { value: true })

        await service.preloadAllBooksAndChapters()

        expect(catalogHash).not.toHaveBeenCalled()
        httpMock.expectNone("v1/books?withChapters=true")
      })

      it("reads the hash from the API, and none from an API without it", async () => {
        catalogHash.mockRestore()

        const answered = service.fetchCatalogHash()
        httpMock.expectOne("v1/books/hash").flush({ hash: "abc" })
        expect(await answered).toBe("abc")

        const missing = service.fetchCatalogHash()
        httpMock
          .expectOne("v1/books/hash")
          .flush("", { status: 404, statusText: "Not Found" })
        expect(await missing).toBeUndefined()
      })
    })

    // The flags live in localStorage, which can outlast the records.
    it("downloads again when IndexedDB lost the records the flags vouch for", async () => {
      mockLocalStorage._storage["booksCacheReady"] = "true"
      mockLocalStorage._storage["groupIntrosCacheReady"] = "true"
      mockLocalStorage._storage["booksCacheTimestamp"] = Date.now().toString()

      const promise = service.preloadAllBooksAndChapters()
      await flushMicrotasks()
      httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
      await flushIntros()
      await promise
    })

    it("trusts the flags when IndexedDB can't be read", async () => {
      vi.spyOn(console, "error").mockReturnValue(undefined)
      mockLocalStorage._storage["booksCacheReady"] = "true"
      mockLocalStorage._storage["groupIntrosCacheReady"] = "true"
      mockLocalStorage._storage["booksCacheTimestamp"] = Date.now().toString()
      databaseService.getAll.mockRejectedValue(new Error("unavailable"))

      await service.preloadAllBooksAndChapters()

      httpMock.expectNone("v1/books?withChapters=true")
      httpMock.expectNone("v1/intros")
    })

    // Review: intros-only write over an unreadable store emptied the Bible.
    it("leaves the books alone when only the introductions are written and the store can't be read", async () => {
      vi.spyOn(console, "error").mockReturnValue(undefined)
      mockLocalStorage._storage["booksCacheReady"] = "true"
      mockLocalStorage._storage["booksCacheTimestamp"] = Date.now().toString()
      databaseService.getAll.mockRejectedValue(new Error("unavailable"))

      await expect(
        service.setCachedBooks([{ id: "intro", introSlug: "intro" } as Book], {
          markBooksReady: false,
        }),
      ).rejects.toThrow()

      expect(databaseService.clearAndPutAll).not.toHaveBeenCalled()
    })

    it("retries only the introductions, not the whole books payload, when books are cached but introductions never finished caching", async () => {
      mockLocalStorage._storage["booksCacheReady"] = "true"
      databaseService.getAll.mockResolvedValue(mockBooks)
      mockLocalStorage._storage["booksCacheTimestamp"] = Date.now().toString()
      // groupIntrosCacheReady deliberately left unset, as if a previous
      // launch cached the books but /intros failed partway through.

      const promise = service.preloadAllBooksAndChapters()
      await flushIntros()

      await promise

      // The multi-megabyte books payload must not be re-downloaded just
      // because the (much smaller) introductions never finished caching.
      httpMock.expectNone("v1/books?withChapters=true")
      expect(mockLocalStorage._storage["groupIntrosCacheReady"]).toBe("true")
    })

    it("should preload books if cache flag is not set", async () => {
      const promise = service.preloadAllBooksAndChapters()
      // preload awaits the cache-schema check before issuing the request
      await flushMicrotasks()

      const req = httpMock.expectOne("v1/books?withChapters=true")
      expect(req.request.method).toBe("GET")
      req.flush(mockBooks)
      await flushIntros()

      await promise

      expect(mockLocalStorage.setItem).toHaveBeenCalledWith(
        "booksCacheReady",
        "true",
      )
      expect(mockLocalStorage.setItem).toHaveBeenCalledWith(
        "booksCacheTimestamp",
        expect.any(String),
      )
    })

    it("should preload books if cache is expired and online", async () => {
      // 41 days ago
      const oldTimestamp = Date.now() - FORTY_ONE_DAYS_MS
      mockLocalStorage._storage["booksCacheReady"] = "true"
      mockLocalStorage._storage["booksCacheTimestamp"] = oldTimestamp.toString()

      vi.spyOn(navigator, "onLine", "get").mockReturnValue(true)

      const promise = service.preloadAllBooksAndChapters()
      // preload awaits the cache-schema check before issuing the request
      await flushMicrotasks()

      const req = httpMock.expectOne("v1/books?withChapters=true")
      req.flush(mockBooks)
      await flushIntros()

      await promise

      expect(mockLocalStorage.setItem).toHaveBeenCalledWith(
        "booksCacheTimestamp",
        expect.any(String),
      )
    })

    it("should keep stale cache when offline and expired", async () => {
      const oldTimestamp = Date.now() - FORTY_ONE_DAYS_MS
      mockLocalStorage._storage["booksCacheReady"] = "true"
      mockLocalStorage._storage["booksCacheTimestamp"] = oldTimestamp.toString()

      const isOfflineSpy = Object.getOwnPropertyDescriptor(
        networkService,
        "isOffline",
      )?.get as Mock
      isOfflineSpy.mockReturnValue(true)

      await service.preloadAllBooksAndChapters()

      httpMock.expectNone("v1/books?withChapters=true")
      httpMock.expectNone("v1/intros")
    })

    it("should handle preload errors gracefully and still cache introductions independently", async () => {
      vi.spyOn(console, "error").mockReturnValue(undefined)

      const promise = service.preloadAllBooksAndChapters()
      // preload awaits the cache-schema check before issuing the request
      await flushMicrotasks()

      const req = httpMock.expectOne("v1/books?withChapters=true")
      req.error(new ProgressEvent("error"))
      // A books failure must not block the (independent) introductions
      // fetch — the two are unrelated resources on the same refresh cycle.
      await flushMacrotask()
      httpMock
        .expectOne("v1/intros")
        .flush([{ slug: "pentateuco", name: "PENTATEUCO" }])
      await flushMacrotask()
      httpMock.expectOne("v1/intros/pentateuco").flush({
        slug: "pentateuco",
        name: "PENTATEUCO",
        introduction: [{ type: "introTitle", level: 1, text: "Pentateuco" }],
      })

      await promise

      expect(console.error).toHaveBeenCalledWith(
        "Failed to preload books for offline use",
        expect.any(Object),
      )
      // The books fetch failing left nothing cached for "gen"...
      expect(await service.getCachedBookAsync("gen")).toBeUndefined()
      // ...but the introduction, an unrelated resource, is cached anyway.
      expect((await service.getCachedBookAsync("pentateuco"))?.introSlug).toBe(
        "pentateuco",
      )
    })

    it("retries /books on the next preload after a books failure followed by a successful intros-only write", async () => {
      vi.spyOn(console, "error").mockReturnValue(undefined)

      // First launch: books fails, intros succeeds.
      const firstPromise = service.preloadAllBooksAndChapters()
      await flushMicrotasks()
      httpMock
        .expectOne("v1/books?withChapters=true")
        .error(new ProgressEvent("error"))
      await flushIntros([{ slug: "pentateuco", name: "PENTATEUCO" }])
      await flushMacrotask()
      httpMock.expectOne("v1/intros/pentateuco").flush({
        slug: "pentateuco",
        name: "PENTATEUCO",
        introduction: [],
      })
      await firstPromise

      // The intros-only write must not have claimed the books are cached —
      // otherwise this second launch would wrongly skip /books entirely.
      expect(mockLocalStorage._storage["booksCacheReady"]).toBeUndefined()

      // Second launch: /intros is already cached and fresh, so only /books
      // should be requested this time.
      const secondPromise = service.preloadAllBooksAndChapters()
      await flushMicrotasks()
      httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
      await secondPromise

      httpMock.expectNone("v1/intros")
      expect((await service.getCachedBookAsync("gen"))?.name).toBe("Genesis")
      // Not fetched again, so their flag stands.
      expect(mockLocalStorage._storage["groupIntrosCacheReady"]).toBe("true")
    })

    it("reports the cached books to analytics", async () => {
      const analyticsService = TestBed.inject(AnalyticsService)

      const promise = service.preloadAllBooksAndChapters()
      await flushMicrotasks()

      const req = httpMock.expectOne("v1/books?withChapters=true")
      req.flush(mockBooks)
      await flushIntros()

      await promise

      expect(analyticsService.track).toHaveBeenCalledWith("pwa_books_cached", {
        source: "standalone",
      })
    })

    // The panel asks for the books when the reader chose a download in it:
    // analytics tells the two ways of getting here apart by this.
    it("reports where the download was asked for", async () => {
      const analyticsService = TestBed.inject(AnalyticsService)

      const promise = service.preloadAllBooksAndChapters("study")
      await flushMicrotasks()

      httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
      await flushIntros()
      await promise

      expect(analyticsService.track).toHaveBeenCalledWith("pwa_books_cached", {
        source: "study",
      })
      expect(analyticsService.track).not.toHaveBeenCalledWith(
        "pwa_books_cached",
        { source: "standalone" },
      )
    })

    it("shares one in-flight run between concurrent callers", async () => {
      const first = service.preloadAllBooksAndChapters()
      const second = service.preloadAllBooksAndChapters()
      await flushMicrotasks()

      httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
      await flushIntros()

      await Promise.all([first, second])
    })

    // Later preloads join the one under way: a request that never answered
    // held every one of them for good.
    it("gives up on a stalled download, so the next preload asks again", async () => {
      vi.useFakeTimers()
      vi.spyOn(console, "error").mockReturnValue(undefined)
      const stalled = service.preloadAllBooksAndChapters()
      await vi.advanceTimersByTimeAsync(0)
      httpMock.expectOne("v1/books?withChapters=true")

      await vi.advanceTimersByTimeAsync(PRELOAD_TIMEOUT_MS)
      httpMock
        .expectOne("v1/intros")
        .flush([{ slug: "pentateuco", name: "PENTATEUCO" }])
      await vi.advanceTimersByTimeAsync(0)
      httpMock
        .expectOne("v1/intros/pentateuco")
        .flush({ slug: "pentateuco", name: "PENTATEUCO", introduction: [] })
      await vi.advanceTimersByTimeAsync(0)
      await stalled

      const retry = service.preloadAllBooksAndChapters()
      await vi.advanceTimersByTimeAsync(0)
      // The introductions were cached by the first run.
      httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
      await vi.advanceTimersByTimeAsync(50)
      await retry
    })

    // A dropped connection can leave the download hanging for minutes; the
    // reconnect's preload joined it instead of starting again.
    it("cancels the download on going offline, so the reconnect starts it again", async () => {
      vi.spyOn(console, "error").mockReturnValue(undefined)
      const first = service.preloadAllBooksAndChapters()
      await flushMicrotasks()
      const stalled = httpMock.expectOne("v1/books?withChapters=true")

      offline$.next(true)
      expect(stalled.cancelled).toBe(true)
      await first

      offline$.next(false)
      const reconnect = service.preloadAllBooksAndChapters()
      await flushMicrotasks()
      httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
      await flushIntros()
      await reconnect
      expect(mockLocalStorage._storage["booksCacheReady"]).toBe("true")
    })

    it("tries a failed download again later, waiting longer each time", async () => {
      vi.useFakeTimers()
      vi.spyOn(console, "error").mockReturnValue(undefined)
      mockLocalStorage._storage["groupIntrosCacheReady"] = "true"
      databaseService.getAll.mockResolvedValue([
        {
          id: "a",
          name: "A",
          shortName: "A",
          abrv: "a",
          chapterCount: 0,
          introSlug: "a",
        },
      ])
      void service.preloadAllBooksAndChapters()
      await vi.advanceTimersByTimeAsync(0)
      httpMock
        .expectOne("v1/books?withChapters=true")
        .error(new ProgressEvent("error"))
      await vi.advanceTimersByTimeAsync(0)

      await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS - 10)
      httpMock.expectNone("v1/books?withChapters=true")
      await vi.advanceTimersByTimeAsync(10)
      httpMock
        .expectOne("v1/books?withChapters=true")
        .error(new ProgressEvent("error"))
      await vi.advanceTimersByTimeAsync(0)

      // Twice as long the second time.
      await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS)
      httpMock.expectNone("v1/books?withChapters=true")
      await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS)
      httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
      await vi.advanceTimersByTimeAsync(50)

      // Done: nothing more is asked.
      await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS * 100)
      httpMock.expectNone("v1/books?withChapters=true")
    })

    // A download failing after the service is torn down armed another retry.
    it("arms no retry once destroyed", async () => {
      vi.useFakeTimers()
      vi.spyOn(console, "error").mockReturnValue(undefined)
      mockLocalStorage._storage["groupIntrosCacheReady"] = "true"
      databaseService.getAll.mockResolvedValue([
        {
          id: "a",
          name: "A",
          shortName: "A",
          abrv: "a",
          chapterCount: 0,
          introSlug: "a",
        },
      ])
      void service.preloadAllBooksAndChapters()
      await vi.advanceTimersByTimeAsync(0)
      service.ngOnDestroy()
      httpMock
        .expectOne("v1/books?withChapters=true")
        .error(new ProgressEvent("error"))
      await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS * 4)
      httpMock.expectNone("v1/books?withChapters=true")
    })

    // IndexedDB full (QuotaExceededError): the intros' write failing too
    // retried the preload, downloading the Bible again every few minutes.
    it("never downloads the Bible again when storing it fails", async () => {
      vi.useFakeTimers()
      vi.spyOn(console, "error").mockReturnValue(undefined)
      databaseService.clearAndPutAll.mockRejectedValue(
        new DOMException("full", "QuotaExceededError"),
      )
      void service.preloadAllBooksAndChapters()
      await vi.advanceTimersByTimeAsync(0)
      httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
      await vi.advanceTimersByTimeAsync(0)
      httpMock
        .expectOne("v1/intros")
        .flush([{ slug: "pentateuco", name: "PENTATEUCO" }])
      await vi.advanceTimersByTimeAsync(0)
      httpMock
        .expectOne("v1/intros/pentateuco")
        .flush({ slug: "pentateuco", name: "PENTATEUCO", introduction: [] })

      await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS * 200)
      // Nor on a reconnect.
      await service.preloadAllBooksAndChapters()
      await vi.advanceTimersByTimeAsync(0)
      httpMock.expectNone("v1/books?withChapters=true")
      httpMock.expectNone("v1/intros")
    })

    // An empty 200 parses as null: no books cached, and no retry either.
    it("tries again after a download that brought no books", async () => {
      vi.useFakeTimers()
      vi.spyOn(console, "error").mockReturnValue(undefined)
      mockLocalStorage._storage["groupIntrosCacheReady"] = "true"
      databaseService.getAll.mockResolvedValue([introRecord])
      void service.preloadAllBooksAndChapters()
      await vi.advanceTimersByTimeAsync(0)
      httpMock.expectOne("v1/books?withChapters=true").flush(null)
      await vi.advanceTimersByTimeAsync(0)

      await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS)
      httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
      await vi.advanceTimersByTimeAsync(50)
      expect(mockLocalStorage._storage["booksCacheReady"]).toBe("true")
    })

    // The books stored with a fresh timestamp, the introductions failed:
    // their old flag made the retry skip them until the next expiry.
    it("retries the introductions of an expired refresh that failed", async () => {
      vi.useFakeTimers()
      vi.spyOn(console, "error").mockReturnValue(undefined)
      mockLocalStorage._storage["booksCacheReady"] = "true"
      mockLocalStorage._storage["groupIntrosCacheReady"] = "true"
      mockLocalStorage._storage["booksCacheTimestamp"] = (
        Date.now() - FORTY_ONE_DAYS_MS
      ).toString()
      databaseService.getAll.mockResolvedValue([...mockBooks, introRecord])
      void service.preloadAllBooksAndChapters()
      await vi.advanceTimersByTimeAsync(0)
      httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
      await vi.advanceTimersByTimeAsync(0)
      httpMock.expectOne("v1/intros").error(new ProgressEvent("error"))
      await vi.advanceTimersByTimeAsync(0)

      await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS)
      httpMock.expectNone("v1/books?withChapters=true")
      httpMock.expectOne("v1/intros").flush([])
      await vi.advanceTimersByTimeAsync(50)
    })

    // The study panel offers to remove the Bible it downloaded: a retry armed
    // by a failed introduction would then fetch it all again, unasked.
    it("does not download again after the stored Bible is removed", async () => {
      vi.useFakeTimers()
      vi.spyOn(console, "error").mockReturnValue(undefined)
      mockLocalStorage._storage["booksCacheReady"] = "true"
      mockLocalStorage._storage["booksCacheTimestamp"] = Date.now().toString()
      databaseService.getAll.mockResolvedValue(mockBooks)
      void service.preloadAllBooksAndChapters("study")
      await vi.advanceTimersByTimeAsync(0)
      httpMock.expectOne("v1/intros").error(new ProgressEvent("error"))
      await vi.advanceTimersByTimeAsync(0)

      await service.removeStoredBible()
      await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS * 2)

      httpMock.expectNone("v1/books?withChapters=true")
      httpMock.expectNone("v1/intros")
    })

    // The Bible removed while a download is under way: whatever it was doing,
    // nothing it does afterwards may bring the text back.
    describe("when the stored Bible is removed while a download is under way", () => {
      // Books stored, introductions failing: the retry that the panel's
      // download leaves armed, with the removal then on offer.
      const failIntrosOnce = async () => {
        vi.useFakeTimers()
        vi.spyOn(console, "error").mockReturnValue(undefined)
        mockLocalStorage._storage["booksCacheReady"] = "true"
        mockLocalStorage._storage["booksCacheTimestamp"] = Date.now().toString()
        databaseService.getAll.mockResolvedValue(mockBooks)
        void service.preloadAllBooksAndChapters("study")
        await vi.advanceTimersByTimeAsync(0)
        httpMock.expectOne("v1/intros").error(new ProgressEvent("error"))
        await vi.advanceTimersByTimeAsync(0)
      }
      const nothingAsked = () => {
        httpMock.expectNone("v1/books?withChapters=true")
        httpMock.expectNone("v1/intros")
      }

      // Removing the Bible clears its hash too, so a hash that answers after
      // the removal reads as a changed catalog and the download starts again.
      it("downloads nothing when it is removed while the catalog's hash is asked", async () => {
        vi.useFakeTimers()
        let answer!: (hash: string | undefined) => void
        catalogHash.mockReturnValue(
          new Promise((resolve) => (answer = resolve)),
        )
        void service.preloadAllBooksAndChapters("study")
        await vi.advanceTimersByTimeAsync(0)

        await service.removeStoredBible()
        answer("abc")
        await vi.advanceTimersByTimeAsync(50)

        nothingAsked()
      })

      it("arms no further retry for a retry that is already running", async () => {
        await failIntrosOnce()
        await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS)
        const running = httpMock.expectOne("v1/intros")

        await service.removeStoredBible()
        running.error(new ProgressEvent("error"))
        await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS * 4)

        nothingAsked()
      })

      it("downloads nothing when the retry's timer had already fired", async () => {
        await failIntrosOnce()
        let reconnected!: () => void
        networkService.refresh.mockImplementation(
          () => new Promise<void>((resolve) => (reconnected = resolve)),
        )
        await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS)

        await service.removeStoredBible()
        reconnected()
        await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS)

        nothingAsked()
      })

      it("writes nothing back when the download finishes after the removal", async () => {
        await failIntrosOnce()
        await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS)
        httpMock.expectOne("v1/intros").flush([{ slug: "reis", name: "REIS" }])
        await vi.advanceTimersByTimeAsync(0)
        const intro = httpMock.expectOne("v1/intros/reis")

        await service.removeStoredBible()
        databaseService.clearAndPutAll.mockClear()
        intro.flush({ slug: "reis", name: "REIS", introduction: [] })
        await vi.advanceTimersByTimeAsync(50)

        expect(databaseService.clearAndPutAll).not.toHaveBeenCalled()
        expect(mockLocalStorage._storage["booksCacheReady"]).toBeUndefined()
        expect(
          mockLocalStorage._storage["groupIntrosCacheReady"],
        ).toBeUndefined()
      })

      it("drops a write that began before the removal, and its flags", async () => {
        let release!: (books: Book[]) => void
        databaseService.getAll.mockReturnValueOnce(
          new Promise<Book[]>((resolve) => (release = resolve)),
        )
        const write = service.setCachedBooks(mockBooks)
        await service.removeStoredBible()
        databaseService.clearAndPutAll.mockClear()

        release([])
        await write

        expect(databaseService.clearAndPutAll).not.toHaveBeenCalled()
        expect(mockLocalStorage._storage["booksCacheReady"]).toBeUndefined()
      })

      it("does not keep what a read that began before the removal brings back", async () => {
        let release!: (books: Book[]) => void
        databaseService.getAll
          .mockReturnValueOnce(
            new Promise<Book[]>((resolve) => (release = resolve)),
          )
          .mockResolvedValue([])
        const read = service.getCachedBooksAsync()
        // Let it reach IndexedDB: a read that starts after the clear finds
        // nothing, which is not the race.
        await new Promise((resolve) => setTimeout(resolve, 0))
        await service.removeStoredBible()

        release(mockBooks)
        await read

        expect(await service.getCachedBooksAsync()).toEqual([])
      })

      it("starts a download of its own when asked again, not joining the old run", async () => {
        vi.useFakeTimers()
        vi.spyOn(console, "error").mockReturnValue(undefined)
        databaseService.getAll.mockResolvedValue([])
        void service.preloadAllBooksAndChapters("study")
        await vi.advanceTimersByTimeAsync(0)
        expect(httpMock.match("v1/books?withChapters=true")).toHaveLength(1)

        await service.removeStoredBible()
        void service.preloadAllBooksAndChapters("study")
        await vi.advanceTimersByTimeAsync(0)

        expect(httpMock.match("v1/books?withChapters=true")).toHaveLength(1)
      })

      // The books arriving after the removal were the removed Bible's: stored,
      // they would bring it back, and its introductions would follow.
      it("stores nothing when the books arrive after the removal", async () => {
        vi.useFakeTimers()
        databaseService.getAll.mockResolvedValue([])
        void service.preloadAllBooksAndChapters("study")
        await vi.advanceTimersByTimeAsync(0)
        const books = httpMock.expectOne("v1/books?withChapters=true")

        await service.removeStoredBible()
        databaseService.clearAndPutAll.mockClear()
        books.flush(mockBooks)
        await vi.advanceTimersByTimeAsync(50)

        expect(databaseService.clearAndPutAll).not.toHaveBeenCalled()
        expect(mockLocalStorage._storage["booksCacheReady"]).toBeUndefined()
        nothingAsked()
      })

      // The run that was overtaken ends after the newer one began: its end must
      // not forget the newer run, or the next caller starts a third download.
      it("keeps the newer run when the overtaken one ends", async () => {
        vi.useFakeTimers()
        vi.spyOn(console, "error").mockReturnValue(undefined)
        databaseService.getAll.mockResolvedValue([])
        void service.preloadAllBooksAndChapters("study")
        await vi.advanceTimersByTimeAsync(0)
        await service.removeStoredBible()
        const newer = service.preloadAllBooksAndChapters("study")
        await vi.advanceTimersByTimeAsync(0)
        const [older, newest] = httpMock.match("v1/books?withChapters=true")

        older.flush(mockBooks)
        await vi.advanceTimersByTimeAsync(50)

        expect(service.preloadAllBooksAndChapters("study")).toBe(newer)
        newest.error(new ProgressEvent("error"))
        await vi.advanceTimersByTimeAsync(0)
        httpMock.expectOne("v1/intros").error(new ProgressEvent("error"))
        await vi.advanceTimersByTimeAsync(0)
      })

      it("leaves a newer run's introductions flag when the old request fails", async () => {
        await failIntrosOnce()
        await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS)
        const old = httpMock.expectOne("v1/intros")
        await service.removeStoredBible()
        mockLocalStorage._storage["groupIntrosCacheReady"] = "true"

        old.error(new ProgressEvent("error"))
        await vi.advanceTimersByTimeAsync(0)

        expect(mockLocalStorage._storage["groupIntrosCacheReady"]).toBe("true")
      })

      it("sets no ready flag when it is removed while the books are being written", async () => {
        let written!: () => void
        databaseService.clearAndPutAll.mockReturnValueOnce(
          new Promise<void>((resolve) => (written = resolve)),
        )
        const write = service.setCachedBooks(mockBooks)
        await flushMacrotask()
        expect(databaseService.clearAndPutAll).toHaveBeenCalled()

        await service.removeStoredBible()
        written()
        await write

        expect(mockLocalStorage._storage["booksCacheReady"]).toBeUndefined()
        expect(mockLocalStorage._storage["booksCacheTimestamp"]).toBeUndefined()
      })
    })

    // A caller joining between the retry's arming and the run's end cleared
    // the timer, then joined the finished run: no retry.
    it("keeps the retry armed for a caller joining the run as it ends", async () => {
      vi.useFakeTimers()
      vi.spyOn(console, "error").mockReturnValue(undefined)
      mockLocalStorage._storage["groupIntrosCacheReady"] = "true"
      databaseService.getAll.mockResolvedValue([introRecord])
      const arm = globalThis.setTimeout
      let joined = false
      vi.spyOn(globalThis, "setTimeout").mockImplementation(((
        handler: () => void,
        ms?: number,
      ) => {
        const id = arm(handler, ms)
        if (ms === PRELOAD_RETRY_BASE_MS && !joined) {
          joined = true
          queueMicrotask(() => void service.preloadAllBooksAndChapters())
        }
        return id
      }) as typeof setTimeout)
      void service.preloadAllBooksAndChapters()
      await vi.advanceTimersByTimeAsync(0)
      httpMock
        .expectOne("v1/books?withChapters=true")
        .error(new ProgressEvent("error"))
      await vi.advanceTimersByTimeAsync(0)
      expect(joined).toBe(true)
      httpMock.expectNone("v1/books?withChapters=true")

      await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS)
      httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
      await vi.advanceTimersByTimeAsync(50)
    })

    // Backgrounded and offline when the timer fired, the retry was dropped;
    // a reconnect the listener then missed left it for the next launch.
    it("keeps trying a failed download while offline, asking for the connection", async () => {
      vi.useFakeTimers()
      vi.spyOn(console, "error").mockReturnValue(undefined)
      mockLocalStorage._storage["groupIntrosCacheReady"] = "true"
      databaseService.getAll.mockResolvedValue([introRecord])
      void service.preloadAllBooksAndChapters()
      await vi.advanceTimersByTimeAsync(0)
      httpMock
        .expectOne("v1/books?withChapters=true")
        .error(new ProgressEvent("error"))
      const isOfflineSpy = Object.getOwnPropertyDescriptor(
        networkService,
        "isOffline",
      )?.get as Mock
      isOfflineSpy.mockReturnValue(true)

      await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS * 3)
      httpMock.expectNone("v1/books?withChapters=true")
      expect(networkService.refresh).toHaveBeenCalled()

      // The connection is back, unseen until asked.
      networkService.refresh.mockImplementation(async () => {
        isOfflineSpy.mockReturnValue(false)
      })
      await vi.advanceTimersByTimeAsync(PRELOAD_RETRY_BASE_MS)
      httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
      await vi.advanceTimersByTimeAsync(50)
    })

    it("skips the service worker's copy of the download on the web", async () => {
      vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(false)

      const promise = service.preloadAllBooksAndChapters()
      await flushMicrotasks()

      const req = httpMock.expectOne("v1/books?withChapters=true")
      expect(req.request.headers.get("ngsw-bypass")).toBe("true")
      req.flush(mockBooks)
      // The introductions too: a stale copy would be stored as current.
      await flushMacrotask()
      const intros = httpMock.expectOne("v1/intros")
      expect(intros.request.headers.get("ngsw-bypass")).toBe("true")
      intros.flush([{ slug: "reis", name: "REIS" }])
      await flushMacrotask()
      const intro = httpMock.expectOne("v1/intros/reis")
      expect(intro.request.headers.get("ngsw-bypass")).toBe("true")
      intro.flush({ slug: "reis", name: "REIS", introduction: [] })
      await promise
    })

    it("sends no custom header from the native apps", async () => {
      vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true)

      const promise = service.preloadAllBooksAndChapters()
      await flushMicrotasks()

      const req = httpMock.expectOne("v1/books?withChapters=true")
      expect(req.request.headers.has("ngsw-bypass")).toBe(false)
      req.flush(mockBooks)
      await flushIntros()
      await promise
    })

    describe("standalone introductions", () => {
      const introSummaries: IntroSummary[] = [
        { slug: "pentateuco", name: "PENTATEUCO" },
        { slug: "historicos", name: "LIVROS HISTORICOS" },
      ]
      const introBodies: GroupIntro[] = [
        {
          slug: "pentateuco",
          name: "PENTATEUCO",
          introduction: [{ type: "introTitle", level: 1, text: "Pentateuco" }],
        },
        {
          slug: "historicos",
          name: "LIVROS HISTORICOS",
          introduction: [{ type: "introTitle", level: 1, text: "Historicos" }],
        },
      ]

      it("caches every standalone introduction alongside the books", async () => {
        const promise = service.preloadAllBooksAndChapters()
        await flushMicrotasks()

        httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
        await flushMacrotask()

        httpMock.expectOne("v1/intros").flush(introSummaries)
        await flushMacrotask()

        httpMock.expectOne("v1/intros/pentateuco").flush(introBodies[0])
        httpMock.expectOne("v1/intros/historicos").flush(introBodies[1])

        await promise

        const pentateuco = await service.getCachedBookAsync("pentateuco")
        expect(pentateuco?.introSlug).toBe("pentateuco")
        expect(pentateuco?.introduction).toEqual(introBodies[0].introduction)
        const historicos = await service.getCachedBookAsync("historicos")
        expect(historicos?.introduction).toEqual(introBodies[1].introduction)
        // The regular books are still cached too — one preload, everything.
        expect((await service.getCachedBookAsync("gen"))?.name).toBe("Genesis")
        // Every introduction succeeded, so the next launch can skip refetching.
        expect(mockLocalStorage._storage["groupIntrosCacheReady"]).toBe("true")
      })

      it("keeps the introductions that succeeded when one body request fails", async () => {
        vi.spyOn(console, "error").mockReturnValue(undefined)

        const promise = service.preloadAllBooksAndChapters()
        await flushMicrotasks()

        httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
        await flushMacrotask()

        httpMock.expectOne("v1/intros").flush(introSummaries)
        await flushMacrotask()

        httpMock.expectOne("v1/intros/pentateuco").flush(introBodies[0])
        httpMock
          .expectOne("v1/intros/historicos")
          .error(new ProgressEvent("error"))

        await promise

        // The one that fetched fine is cached...
        expect(
          (await service.getCachedBookAsync("pentateuco"))?.introduction,
        ).toEqual(introBodies[0].introduction)
        // ...the one that failed is not...
        expect(await service.getCachedBookAsync("historicos")).toBeUndefined()
        expect(console.error).toHaveBeenCalledWith(
          "Failed to preload 1 of 2 standalone introductions for offline use",
        )
        // ...and the flag stays unset so the next launch retries the miss
        // instead of going quiet for 40 days with an incomplete cache.
        expect(
          mockLocalStorage._storage["groupIntrosCacheReady"],
        ).toBeUndefined()
      })

      it("drops a stale ready flag when an expired refresh comes back partial", async () => {
        vi.spyOn(console, "error").mockReturnValue(undefined)
        mockLocalStorage._storage["booksCacheReady"] = "true"
        mockLocalStorage._storage["groupIntrosCacheReady"] = "true"
        mockLocalStorage._storage["booksCacheTimestamp"] = "1"

        const promise = service.preloadAllBooksAndChapters()
        await flushMicrotasks()
        httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
        await flushMacrotask()
        httpMock.expectOne("v1/intros").flush(introSummaries)
        await flushMacrotask()
        httpMock.expectOne("v1/intros/pentateuco").flush(introBodies[0])
        httpMock
          .expectOne("v1/intros/historicos")
          .error(new ProgressEvent("error"))
        await promise

        expect(
          mockLocalStorage._storage["groupIntrosCacheReady"],
        ).toBeUndefined()
      })

      it("does not fail the whole preload when the introductions request fails", async () => {
        vi.spyOn(console, "error").mockReturnValue(undefined)

        const promise = service.preloadAllBooksAndChapters()
        await flushMicrotasks()

        httpMock.expectOne("v1/books?withChapters=true").flush(mockBooks)
        await flushMacrotask()

        httpMock.expectOne("v1/intros").error(new ProgressEvent("error"))

        await promise

        expect(console.error).toHaveBeenCalledWith(
          "Failed to preload group introductions for offline use",
          expect.any(Object),
        )
        expect(console.error).not.toHaveBeenCalledWith(
          "Failed to preload books for offline use",
          expect.any(Object),
        )
        // The books themselves are still cached despite the intros failure.
        expect((await service.getCachedBookAsync("gen"))?.name).toBe("Genesis")
        expect(
          mockLocalStorage._storage["groupIntrosCacheReady"],
        ).toBeUndefined()
      })
    })
  })

  describe("group intro accessors", () => {
    beforeEach(async () => {
      await service.setCachedBooks([
        ...mockBooks,
        {
          id: "pentateuco",
          name: "Pentateuco",
          shortName: "Pentateuco",
          abrv: "pentateuco",
          chapterCount: 0,
          introSlug: "pentateuco",
          introduction: [{ type: "introTitle", level: 1, text: "Pentateuco" }],
        },
      ])
    })

    it("should list only the synthetic group-intro books as summaries", async () => {
      const summaries = await service.getCachedGroupIntroSummariesAsync()
      expect(summaries).toEqual([{ slug: "pentateuco", name: "Pentateuco" }])
    })

    it("should return the cached body for a known slug", async () => {
      const intro = await service.getCachedGroupIntroAsync("pentateuco")
      expect(intro).toEqual({
        slug: "pentateuco",
        name: "Pentateuco",
        introduction: [{ type: "introTitle", level: 1, text: "Pentateuco" }],
      })
    })

    it("should return undefined for a slug that was never cached", async () => {
      const intro = await service.getCachedGroupIntroAsync("nonexistent")
      expect(intro).toBeUndefined()
    })

    it("should return undefined for a real book id that is not a group intro", async () => {
      const intro = await service.getCachedGroupIntroAsync("gen")
      expect(intro).toBeUndefined()
    })
  })

  describe("setCachedBooks and getCachedBooks", () => {
    const verseFixture = (chapter: number, number: number): Verse => ({
      bookId: "gen",
      chapterNumber: chapter,
      number,
      verseLabel: number.toString(),
      text: [{ type: "text", text: "v" }],
    })

    it("replaces a cached chapter with an incoming one that has fewer verses", async () => {
      const base = {
        id: "gen",
        name: "Genesis",
        shortName: "Genesis",
        abrv: "Gn",
        chapterCount: 1,
      }
      await service.setCachedBooks([
        {
          ...base,
          chapters: [
            {
              bookId: "gen",
              number: 1,
              verses: [verseFixture(1, 1), verseFixture(1, 2)],
            },
          ],
        },
      ])

      await service.setCachedBooks([
        {
          ...base,
          chapters: [
            { bookId: "gen", number: 1, verses: [verseFixture(1, 1)] },
          ],
        },
      ])

      const chapter = await service.getCachedChapterAsync("gen", 1)
      expect(chapter?.verses?.length).toBe(1)
    })

    it("should set and retrieve cached books", async () => {
      await service.setCachedBooks(mockBooks)

      const cachedBooks = await service.getCachedBooksAsync()
      expect(cachedBooks.length).toBe(2)
      expect(cachedBooks[0].id).toBe("gen")
    })

    it("should merge with existing cached books", async () => {
      const existingBooks: Book[] = [
        {
          id: "gen",
          name: "Genesis Old",
          shortName: "Genesis",
          abrv: "Gn",
          chapterCount: 50,
        },
      ]

      await service.setCachedBooks(existingBooks)
      await service.setCachedBooks(mockBooks)

      const cachedBooks = await service.getCachedBooksAsync()
      expect(cachedBooks.length).toBe(2)
      const genBook = cachedBooks.find((b) => b.id === "gen")
      expect(genBook?.chapters?.length).toBe(1)
    })

    it("should set cache timestamp in localStorage", async () => {
      await service.setCachedBooks(mockBooks)

      expect(mockLocalStorage.setItem).toHaveBeenCalledWith(
        "booksCacheTimestamp",
        expect.any(String),
      )
      expect(mockLocalStorage.setItem).toHaveBeenCalledWith(
        "booksCacheReady",
        "true",
      )
    })

    it("should return empty array when no books are cached", async () => {
      const books = await service.getCachedBooksAsync()
      expect(books).toEqual([])
    })
  })

  describe("getCachedBookAsync", () => {
    beforeEach(async () => {
      await service.setCachedBooks(mockBooks)
    })

    it("should return book by id", async () => {
      const book = await service.getCachedBookAsync("gen")
      expect(book).toBeDefined()
      expect(book?.name).toBe("Genesis")
    })

    it("should return undefined for non-existent book", async () => {
      const book = await service.getCachedBookAsync("nonexistent")
      expect(book).toBeUndefined()
    })
  })

  describe("getCachedChapterAsync", () => {
    beforeEach(async () => {
      await service.setCachedBooks(mockBooks)
    })

    it("should return chapter by book id and chapter number", async () => {
      const chapter = await service.getCachedChapterAsync("gen", 1)
      expect(chapter).toBeDefined()
      expect(chapter?.number).toBe(1)
      expect(chapter?.bookId).toBe("gen")
    })

    it("should return undefined for non-existent book", async () => {
      const chapter = await service.getCachedChapterAsync("nonexistent", 1)
      expect(chapter).toBeUndefined()
    })

    it("should return undefined for non-existent chapter", async () => {
      const chapter = await service.getCachedChapterAsync("gen", 999)
      expect(chapter).toBeUndefined()
    })

    it("should return undefined when book has no chapters", async () => {
      const chapter = await service.getCachedChapterAsync("exo", 1)
      expect(chapter).toBeUndefined()
    })
  })

  describe("getCachedVerseAsync", () => {
    beforeEach(async () => {
      await service.setCachedBooks(mockBooks)
    })

    it("should return verse by book id, chapter number, and verse number", async () => {
      const verse = await service.getCachedVerseAsync("gen", 1, 1)
      expect(verse).toBeDefined()
      expect(verse?.number).toBe(1)
      expect(verse?.bookId).toBe("gen")
      expect(verse?.chapterNumber).toBe(1)
    })

    it("should return undefined for non-existent book", async () => {
      const verse = await service.getCachedVerseAsync("nonexistent", 1, 1)
      expect(verse).toBeUndefined()
    })

    it("should return undefined for non-existent chapter", async () => {
      const verse = await service.getCachedVerseAsync("gen", 999, 1)
      expect(verse).toBeUndefined()
    })

    it("should return undefined for non-existent verse", async () => {
      const verse = await service.getCachedVerseAsync("gen", 1, 999)
      expect(verse).toBeUndefined()
    })
  })

  describe("replacing cached books", () => {
    it("should merge books by id, preferring incoming data", async () => {
      const existing: Book[] = [
        {
          id: "gen",
          name: "Genesis Old",
          shortName: "Gen",
          abrv: "Gn",
          chapterCount: 50,
        },
      ]

      const incoming: Book[] = [
        {
          id: "gen",
          name: "Genesis New",
          shortName: "Genesis",
          abrv: "Gn",
          chapterCount: 50,
        },
      ]

      await service.setCachedBooks(existing)
      await service.setCachedBooks(incoming)

      const books = await service.getCachedBooksAsync()
      const genBook = books.find((b) => b.id === "gen")
      expect(genBook?.name).toBe("Genesis New")
      expect(genBook?.shortName).toBe("Genesis")
    })

    it("should use incoming chapters when they exist", async () => {
      const existing: Book[] = [
        {
          id: "gen",
          name: "Genesis",
          shortName: "Genesis",
          abrv: "Gn",
          chapterCount: 50,
          chapters: [
            {
              bookId: "gen",
              number: 1,
              verses: [],
            },
          ],
        },
      ]

      const incoming: Book[] = [
        {
          id: "gen",
          name: "Genesis",
          shortName: "Genesis",
          abrv: "Gn",
          chapterCount: 50,
          chapters: [
            {
              bookId: "gen",
              number: 1,
              verses: [],
            },
            {
              bookId: "gen",
              number: 2,
              verses: [],
            },
          ],
        },
      ]

      await service.setCachedBooks(existing)
      await service.setCachedBooks(incoming)

      const books = await service.getCachedBooksAsync()
      const genBook = books.find((b) => b.id === "gen")
      expect(genBook?.chapters?.length).toBe(2)
    })

    it("should add new books from a partial write", async () => {
      const existing: Book[] = [
        {
          id: "gen",
          name: "Genesis",
          shortName: "Genesis",
          abrv: "Gn",
          chapterCount: 50,
        },
      ]

      const incoming: Book[] = [
        {
          id: "exo",
          name: "Exodus",
          shortName: "Exodus",
          abrv: "Ex",
          chapterCount: 40,
        },
      ]

      await service.setCachedBooks(existing)
      await service.setCachedBooks(incoming, { markBooksReady: false })

      const books = await service.getCachedBooksAsync()
      expect(books.length).toBe(2)
      expect(books.find((b) => b.id === "gen")).toBeDefined()
      expect(books.find((b) => b.id === "exo")).toBeDefined()

      // A full write is the whole catalog: it replaces the books.
      await service.setCachedBooks(incoming)
      expect((await service.getCachedBooksAsync()).map((b) => b.id)).toEqual([
        "exo",
      ])
    })
  })

  describe("cache schema migration", () => {
    const staleBook = {
      id: "gen",
      name: "Genesis",
      shortName: "Genesis",
      abrv: "Gn",
      chapterCount: 50,
    } as Book

    // A failed clear left the key stale, so the next launch wiped the
    // just-written current-shape records and re-downloaded the whole Bible.
    it("should mark the schema current after a successful cache write", async () => {
      delete mockLocalStorage._storage["booksCacheSchemaVersion"]
      databaseService.clear.mockRejectedValue(new Error("clear failed"))

      await service.setCachedBooks([staleBook])

      expect(databaseService.clearAndPutAll).toHaveBeenCalled()
      expect(mockLocalStorage._storage["booksCacheSchemaVersion"]).toBe("2")
    })

    it("should clear stale records and update metadata on version mismatch", async () => {
      delete mockLocalStorage._storage["booksCacheSchemaVersion"]
      mockLocalStorage._storage["booksCacheReady"] = "true"
      mockLocalStorage._storage["groupIntrosCacheReady"] = "true"
      databaseService.getAll.mockResolvedValue([staleBook])
      // Once cleared, the store no longer returns the stale record.
      databaseService.clear.mockImplementation(() => {
        databaseService.getAll.mockResolvedValue([])
        return Promise.resolve()
      })

      const books = await service.getCachedBooksAsync()

      expect(databaseService.clear).toHaveBeenCalledWith("books")
      expect(books).toEqual([])
      expect(mockLocalStorage._storage["booksCacheSchemaVersion"]).toBe("2")
      expect(mockLocalStorage._storage["booksCacheReady"]).toBeUndefined()
      // The intros flag rides the same migration reset as the books flag —
      // a schema bump must force both back onto the refresh path.
      expect(mockLocalStorage._storage["groupIntrosCacheReady"]).toBeUndefined()
    })

    it("should still refresh via preload when the migration clear fails", async () => {
      vi.spyOn(console, "error").mockReturnValue(undefined)
      delete mockLocalStorage._storage["booksCacheSchemaVersion"]
      // Stale metadata from the old schema claims the cache is ready.
      mockLocalStorage._storage["booksCacheReady"] = "true"
      mockLocalStorage._storage["booksCacheTimestamp"] = Date.now().toString()
      databaseService.clear.mockRejectedValue(new Error("boom"))

      const promise = service.preloadAllBooksAndChapters()
      await flushMicrotasks()

      // The stale "ready" flag must not short-circuit the refresh.
      const req = httpMock.expectOne("v1/books?withChapters=true")
      req.flush(mockBooks)
      await flushIntros()
      await promise
    })

    it("should not expose stale records when the migration clear fails", async () => {
      vi.spyOn(console, "error").mockReturnValue(undefined)
      delete mockLocalStorage._storage["booksCacheSchemaVersion"]
      databaseService.clear.mockRejectedValue(new Error("boom"))
      databaseService.getAll.mockResolvedValue([staleBook])

      const books = await service.getCachedBooksAsync()

      expect(books).toEqual([])
      expect(databaseService.getAll).not.toHaveBeenCalled()
      // Schema metadata is only written after a successful clear.
      expect(
        mockLocalStorage._storage["booksCacheSchemaVersion"],
      ).toBeUndefined()
    })
  })

  describe("the stored Bible, to ask about and to remove", () => {
    it("is stored only once the books have been cached", async () => {
      expect(await service.isBibleStored()).toBe(false)

      mockLocalStorage._storage["booksCacheReady"] = "true"

      expect(await service.isBibleStored()).toBe(true)
    })

    // The preload keeps no offline Bible without localStorage, so books
    // held in memory are not one.
    it("is not stored when localStorage is unusable", async () => {
      const unusable = mockLocalStorage as unknown as Record<string, unknown>
      unusable["getItem"] = undefined
      unusable["setItem"] = undefined

      await service.setCachedBooks(mockBooks)

      expect(await service.isBibleStored()).toBe(false)
    })

    it("can be removed, with every flag that vouched for it", async () => {
      mockLocalStorage._storage["booksCacheReady"] = "true"
      mockLocalStorage._storage["groupIntrosCacheReady"] = "true"
      mockLocalStorage._storage["booksCacheTimestamp"] = Date.now().toString()
      mockLocalStorage._storage["booksCacheHash"] = "abc"

      await service.removeStoredBible()

      expect(databaseService.clear).toHaveBeenCalledWith("books")
      expect(await service.isBibleStored()).toBe(false)
      expect(mockLocalStorage._storage["groupIntrosCacheReady"]).toBeUndefined()
      expect(mockLocalStorage._storage["booksCacheTimestamp"]).toBeUndefined()
      expect(mockLocalStorage._storage["booksCacheHash"]).toBeUndefined()
    })

    it("stops serving books it has dropped", async () => {
      await service.setCachedBooks(mockBooks)
      expect((await service.getCachedBooksAsync()).length).toBeGreaterThan(0)
      databaseService.getAll.mockResolvedValue([])

      await service.removeStoredBible()

      expect(await service.getCachedBooksAsync()).toEqual([])
    })
  })

  describe("cache expiry", () => {
    beforeEach(() => {
      databaseService.getAll.mockResolvedValue([...mockBooks, introRecord])
    })

    it("should consider cache expired after 40 days", async () => {
      // 41 days ago
      const oldTimestamp = Date.now() - FORTY_ONE_DAYS_MS
      mockLocalStorage._storage["booksCacheReady"] = "true"
      mockLocalStorage._storage["booksCacheTimestamp"] = oldTimestamp.toString()

      vi.spyOn(navigator, "onLine", "get").mockReturnValue(true)

      const promise = service.preloadAllBooksAndChapters()
      // preload awaits the cache-schema check before issuing the request
      await flushMicrotasks()

      const req = httpMock.expectOne("v1/books?withChapters=true")
      req.flush(mockBooks)
      await flushIntros()

      await promise
      expect(true).toBe(true)
    })

    it("should consider cache valid within 40 days", async () => {
      // 30 days ago
      const recentTimestamp = Date.now() - THIRTY_DAYS_MS
      mockLocalStorage._storage["booksCacheReady"] = "true"
      mockLocalStorage._storage["groupIntrosCacheReady"] = "true"
      mockLocalStorage._storage["booksCacheTimestamp"] =
        recentTimestamp.toString()

      await service.preloadAllBooksAndChapters()

      httpMock.expectNone("v1/books?withChapters=true")
      httpMock.expectNone("v1/intros")
    })

    it("should not consider cache expired if timestamp is not a valid number", async () => {
      mockLocalStorage._storage["booksCacheReady"] = "true"
      mockLocalStorage._storage["groupIntrosCacheReady"] = "true"
      mockLocalStorage._storage["booksCacheTimestamp"] = "invalid"

      await service.preloadAllBooksAndChapters()

      httpMock.expectNone("v1/books?withChapters=true")
      httpMock.expectNone("v1/intros")
    })

    it("should not consider cache expired if no timestamp exists", async () => {
      mockLocalStorage._storage["booksCacheReady"] = "true"
      mockLocalStorage._storage["groupIntrosCacheReady"] = "true"

      await service.preloadAllBooksAndChapters()

      httpMock.expectNone("v1/books?withChapters=true")
      httpMock.expectNone("v1/intros")
    })
  })

  describe("Database operations", () => {
    it("should clear and save books to DatabaseService using clearAndPutAll", async () => {
      await service.setCachedBooks(mockBooks)

      expect(databaseService.clearAndPutAll).toHaveBeenCalledWith(
        "books",
        expect.any(Array),
      )
    })

    // localStorage holds only the cache metadata. It used to be checked first
    // and its absence returned early, so a privacy mode that makes Storage
    // non-functional cost the reader the offline books as well as the metadata.
    it("should still persist the books when localStorage is unusable", async () => {
      // What a privacy mode leaves behind: an object that is not a working
      // Storage, which safeLocalStorage() reports as unusable.
      const unusable = mockLocalStorage as unknown as Record<string, unknown>
      unusable["getItem"] = undefined
      unusable["setItem"] = undefined

      await service.setCachedBooks(mockBooks)

      expect(databaseService.clearAndPutAll).toHaveBeenCalledWith(
        "books",
        expect.any(Array),
      )
    })
  })
})
