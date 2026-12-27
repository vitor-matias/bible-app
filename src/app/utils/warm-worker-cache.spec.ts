import { warmWorkerCache } from "./warm-worker-cache"

describe("warmWorkerCache", () => {
  const at = (path: string) => `${location.origin}${path}`
  let fetched: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetched = vi.fn().mockResolvedValue(new Response())
    vi.stubGlobal("fetch", fetched)
    vi.spyOn(performance, "getEntriesByType").mockReturnValue(
      [
        at("/v1/books"),
        at("/v1/books"),
        at("/v1/books/jhn/chapters/3"),
        at("/media/icons.woff2"),
        at("/v1/books?withChapters=true"),
        at("/v1/search?q=amor"),
        at("/main.js"),
        "https://elsewhere.example/font.woff2",
      ].map((name) => ({ name }) as PerformanceEntry),
    )
  })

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

  it("asks for nothing on a page the worker loaded", () => {
    const later = worker({})
    warmWorkerCache(later)
    later.dispatchEvent(new Event("controllerchange"))
    expect(fetched).not.toHaveBeenCalled()
  })
})
