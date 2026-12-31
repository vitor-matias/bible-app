import { inject } from "@angular/core"
import { Router, type Routes, type UrlTree } from "@angular/router"
import { MAIS365_BOOK } from "./bible-canon"
import { chapterExists } from "./chapter-exists.guard"
import { BibleReaderComponent } from "./components/bible-reader/bible-reader.component"
import { indexBookmarkLink, isIndexBookmark } from "./pastoral-index-bookmarks"
import { NativeChromeService } from "./services/native-chrome.service"
import { PreferencesService } from "./services/preferences.service"
import {
  APP_STORE_URL,
  PLAY_STORE_URL,
  redirectTo,
} from "./store-redirect.guard"

const loadMais365Page = () =>
  import("./components/mais365/mais365.component").then(
    (m) => m.Mais365Component,
  )

const loadIndexPage = () =>
  import("./components/pastoral-index/pastoral-index.component").then(
    (m) => m.PastoralIndexComponent,
  )

/** The apps reopened (Android kills them in the background) with the index as the last thing read. */
const resumeIndex = (): boolean | UrlTree => {
  if (!inject(NativeChromeService).enabled) return true
  const last = inject(PreferencesService).getLastBookId()
  if (!last || !isIndexBookmark(last)) return true
  return inject(Router).createUrlTree(indexBookmarkLink(last))
}

export const routes: Routes = [
  // Explicit home route so the prerenderer can render "/" as a real page
  // (the ** fallback below would otherwise be its only match).
  {
    path: "",
    component: BibleReaderComponent,
    pathMatch: "full",
    canActivate: [resumeIndex],
  },
  {
    path: "search",
    loadComponent: () =>
      import("./components/search/search.component").then(
        (m) => m.SearchComponent,
      ),
  },
  {
    path: "livros",
    loadComponent: () =>
      import("./components/book-index/book-index.component").then(
        (m) => m.BookIndexComponent,
      ),
  },
  {
    path: "app",
    loadComponent: () =>
      import("./components/landing/landing.component").then(
        (m) => m.LandingComponent,
      ),
  },
  {
    path: "notas",
    loadComponent: () =>
      import("./components/my-notes/my-notes.component").then(
        (m) => m.MyNotesComponent,
      ),
  },
  { path: "android", canActivate: [redirectTo(PLAY_STORE_URL)], children: [] },
  { path: "ios", canActivate: [redirectTo(APP_STORE_URL)], children: [] },
  // The web hosts the index in the reader, under its header and beside its
  // book list. The page's own chunk resolves before the reader shows, so the
  // prerender renders the themes and the browser hydrates them (a @defer
  // block renders only its placeholder there without incremental hydration).
  ...["indice", "indice/:slug"].map((path) => ({
    path,
    component: BibleReaderComponent,
    // Tells the page it is hosted (PastoralIndexComponent).
    data: { index: true },
    canMatch: [() => !inject(NativeChromeService).enabled],
    resolve: { indexPage: loadIndexPage },
  })),
  // The native apps draw the page's bars themselves.
  {
    path: "indice",
    loadComponent: loadIndexPage,
  },
  {
    path: "indice/:slug",
    loadComponent: loadIndexPage,
  },
  // The web hosts the +365 plan in the reader too, under its header; the
  // apps' bars are native.
  // Its first address, kept for links already shared.
  { path: "365", redirectTo: "mais365", pathMatch: "full" },
  {
    path: "mais365",
    component: BibleReaderComponent,
    data: { pageBook: MAIS365_BOOK },
    canMatch: [() => !inject(NativeChromeService).enabled],
    resolve: { indexPage: loadMais365Page },
  },
  {
    path: "mais365",
    loadComponent: loadMais365Page,
  },
  {
    path: ":book/:chapter",
    component: BibleReaderComponent,
    canMatch: [chapterExists],
  },
  {
    // Anything else: two segments that failed the guard (a book or chapter
    // that does not exist), or a path no page has ("/xyz", "/jo/3/4"). The
    // address stays as typed.
    path: "**",
    loadComponent: () =>
      import("./components/not-found/not-found.component").then(
        (m) => m.NotFoundComponent,
      ),
  },
]
