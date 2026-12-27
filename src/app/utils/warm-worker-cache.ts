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
      const urls = performance
        .getEntriesByType("resource")
        .map(({ name }) => new URL(name))
        .filter(
          (url) =>
            url.origin === location.origin &&
            NEEDED_OFFLINE.test(url.pathname) &&
            !url.searchParams.has("withChapters"),
        )
      for (const url of new Set(urls.map(String))) fetch(url).catch(() => {})
    },
    { once: true },
  )
}
