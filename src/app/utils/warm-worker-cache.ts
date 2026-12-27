/** What the page can't open without offline: fonts, images, the book list and the chapter read. */
const NEEDED_OFFLINE = /\.(?:svg|png|jpe?g|webp|woff2?)$|^\/v1\/(?!search)/

/**
 * On a first visit the service worker takes over a page that loaded without
 * it, so its lazy caches (ngsw-config.json) lack what that page fetched, and a
 * reload offline found neither the books nor the icons' font. Asks for them
 * again once it is there: from the browser's own cache, mostly. Not the whole
 * Bible an installed app downloads, which is kept elsewhere.
 */
export function warmWorkerCache(
  worker: ServiceWorkerContainer | undefined = navigator.serviceWorker,
): void {
  if (!worker || worker.controller) return
  worker.addEventListener(
    "controllerchange",
    () => {
      const taken = performance.now()
      const asked = new Set<string>()
      // Observed, not listed: the worker takes over while the book list may
      // still be on its way, and only what has arrived is listed.
      const observer = new PerformanceObserver((list) => {
        for (const { name, startTime } of list.getEntries()) {
          // Asked for since: the worker saw it.
          if (startTime >= taken || asked.has(name)) continue
          const url = new URL(name)
          if (
            url.origin !== location.origin ||
            !NEEDED_OFFLINE.test(url.pathname) ||
            url.searchParams.has("withChapters")
          ) {
            continue
          }
          asked.add(name)
          fetch(name).catch(() => {})
        }
      })
      observer.observe({ type: "resource", buffered: true })
      setTimeout(() => observer.disconnect(), 60_000)
    },
    { once: true },
  )
}
