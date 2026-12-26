import { PrerenderFallback, RenderMode, type ServerRoute } from "@angular/ssr"
import { fetchPrerenderChapterParams } from "./prerender-params"

export const serverRoutes: ServerRoute[] = [
  { path: "", renderMode: RenderMode.Prerender },
  // The book index links every book, so it must be in the crawlable HTML.
  { path: "livros", renderMode: RenderMode.Prerender },
  { path: "indice", renderMode: RenderMode.Prerender },
  { path: "app", renderMode: RenderMode.Prerender },
  // One theme open in the list: 358 prerendered copies of it would take 150 MB.
  { path: "indice/:slug", renderMode: RenderMode.Client },
  // Search results are user-specific and noindexed.
  { path: "search", renderMode: RenderMode.Client },
  // The reader's own progress, kept in the browser.
  { path: "mais365", renderMode: RenderMode.Client },
  // The reader's own, on this device: nothing to prerender.
  { path: "notas", renderMode: RenderMode.Client },
  {
    path: ":book/:chapter",
    renderMode: RenderMode.Prerender,
    // Unknown combinations, or builds without API access, render client-side.
    fallback: PrerenderFallback.Client,
    getPrerenderParams: () => fetchPrerenderChapterParams(),
  },
  { path: "**", renderMode: RenderMode.Client },
]
