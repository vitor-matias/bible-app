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
  /** The field was emptied: kept for Back, not for the header's search button. */
  cleared?: boolean
}

/** Marks the navigation of «Voltar à pesquisa» (ToastService). */
export const RETURN_TO_SEARCH = "return-to-search"

/** Marks «A seguir» going to the search, for a psalm of the list being read. */
export const NEXT_OF_LIST = "next-of-list"

/** Marks the header's search button going back to the last search. */
export const REOPEN_SEARCH = "reopen-search"

/**
 * The last search, kept while the app runs: Back from a result returns to
 * /search?q=… and finds the list where it was, without asking the server
 * again (its searches are rate-limited). One made without a connection is
 * the exception: back online, it is searched again (catchUp).
 */
@Injectable({ providedIn: "root" })
export class SearchMemoryService {
  last: SearchSnapshot | null = null
  /** A list of passages opened from since, which the button reopens instead. */
  list = ""
  /** The book filter it was opened under. */
  listBooks = ""
  /** The book page the search for `term` was opened from. */
  origin: { term: string; from: string } | null = null
}
