import { Injectable } from "@angular/core"

/** A word search's results as the page left them (SearchComponent). */
export interface SearchSnapshot {
  term: string
  /** The book filter the results were found with; "" for none. */
  books: string
  results: Verse[]
  total: number
  page: number
  /** The stored Bible's matches, when the search ran without the server. */
  storedMatches: Verse[] | null
  scrollTop: number
  /** The page's own scroll, under offers taller than it. */
  pageScrollTop: number
}

/**
 * The last search, kept while the app runs: Back from a result returns to
 * /search?q=… and finds the list where it was, without asking the server
 * again (its searches are rate-limited). One made without a connection is
 * the exception: back online, it is searched again (catchUp).
 */
@Injectable({ providedIn: "root" })
export class SearchMemoryService {
  last: SearchSnapshot | null = null
}
