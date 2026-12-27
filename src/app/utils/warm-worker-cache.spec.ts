import { warmWorkerCache } from "./warm-worker-cache"

describe("warmWorkerCache", () => {
  const at = (path: string) => `${location.origin}${path}`
  let fetched: ReturnType<typeof vi.fn>
  let report: (path: string, startTime?: number) => void

  beforeEach(() => {
    fetched = vi.fn().mockResolvedValue(new Response())
    vi.stubGlobal("fetch", fetched)
    vi.stubGlobal(
      "PerformanceObserver",
      class {
        constructor(private readonly list: PerformanceObserverCallback) {
          report = (path, startTime = 0) =>
            this.list(
              {
                getEntries: () => [
                  { name: path.startsWith("/") ? at(path) : path, startTime },
                ],
              } as unknown as PerformanceObserverEntryList,
              this as unknown as PerformanceObserver,
            )
        }
        observe(options: PerformanceObserverInit): void {
          expect(options).toEqual({ type: "resource", buffered: true })
          for (const path of loaded) report(path)
        }
        disconnect(): void {}
      },
    )
  })

  const loaded = [
    "/v1/books",
    "/v1/books",
    "/v1/books/jhn/chapters/3",
    "/media/icons.woff2",
    "/v1/books?withChapters=true",
    "/v1/search?q=amor",
    "/main.js",
    "https://elsewhere.example/font.woff2",
  ]

  const worker = (controller: unknown) =>
    Object.assign(new EventTarget(), {
      controller,
    }) as unknown as ServiceWorkerContainer

  // Offline after one visit: «Não foi possível carregar a Bíblia», and the
  // icons as words.
  it("asks again for what loaded before the worker took over", () => {
    const first = worker(null)
    warmWorkerCache(first)
    expect(fetched).not.toHaveBeenCalled()

    first.dispatchEvent(new Event("controllerchange"))
    expect(fetched.mock.calls.map(([url]) => url)).toEqual([
      at("/v1/books"),
      at("/v1/books/jhn/chapters/3"),
      at("/media/icons.woff2"),
    ])

    first.dispatchEvent(new Event("controllerchange"))
    expect(fetched).toHaveBeenCalledTimes(3)
  })

  // The worker took over with the books still on their way.
  it("asks again for what arrives after, if asked for before", () => {
    const first = worker(null)
    warmWorkerCache(first)
    first.dispatchEvent(new Event("controllerchange"))
    fetched.mockClear()

    report("/v1/intros", 1)
    report("/v1/sl/23", performance.now() + 1000)
    expect(fetched.mock.calls.map(([url]) => url)).toEqual([at("/v1/intros")])
  })

  it("asks for nothing on a page the worker loaded", () => {
    const later = worker({})
    warmWorkerCache(later)
    later.dispatchEvent(new Event("controllerchange"))
    expect(fetched).not.toHaveBeenCalled()
  })
})
