/** The stored numbers of the verses the address's link marked, as the reader resolved them. */
let linked: readonly [number, number] | undefined

/**
 * The reader's, on going to a link's verses: the address names them as printed
 * ("A1", Zechariah's "10"), which is no element's id (review).
 */
export function markLinked(from?: number, to = from): void {
  // A reversed link (5 to 3) marks its first verse alone (review).
  linked = from === undefined ? undefined : [from, Math.max(from, to as number)]
}

/**
 * The address a share or a copied link sends: without the linked verses once
 * all are off the screen, or every later share resent what the reader had
 * arrived at (playtest).
 */
export function shownLocation(): Pick<
  Location,
  "href" | "pathname" | "search" | "hash"
> {
  const { href, pathname, search, hash } = window.location
  const params = new URLSearchParams(search)
  const [from, to] = linked ?? [1, 0]
  const verses =
    params.has("verseStart") && linked
      ? Array.from(document.querySelectorAll("verse[id]")).filter(
          (verse) => Number(verse.id) >= from && Number(verse.id) <= to,
        )
      : []
  if (!verses.length || verses.some(onScreen))
    return { href, pathname, search, hash }
  for (const name of ["verseStart", "verseEnd", "highlight", "verses"])
    params.delete(name)
  // Not params.size: undefined before iOS 17, and the app runs from 15 (review).
  const query = params.toString()
  const left = query ? `?${query}` : ""
  const url = new URL(href)
  url.search = left
  return { href: url.href, pathname, search: left, hash }
}

/**
 * Within what the reader shows: its scroller or page, which clips the text
 * under the header while the window still holds it (review). Sideways too:
 * the pages view keeps the other pages beside this one.
 */
function onScreen(verse: Element): boolean {
  const area =
    verse.closest(".paged-view-container") ??
    verse.closest("mat-drawer-content")
  const shown = area?.getBoundingClientRect()
  // The apps' bars float over the scroller, which pads by their size (review).
  const style = area && getComputedStyle(area)
  const above = Number.parseFloat(style?.scrollPaddingTop ?? "") || 0
  const below = Number.parseFloat(style?.scrollPaddingBottom ?? "") || 0
  const { top, bottom, left, right } = verse.getBoundingClientRect()
  return (
    bottom > Math.max(0, (shown?.top ?? 0) + above) &&
    top <
      Math.min(
        window.innerHeight,
        (shown?.bottom ?? window.innerHeight) - below,
      ) &&
    right > Math.max(0, shown?.left ?? 0) &&
    left < Math.min(window.innerWidth, shown?.right ?? window.innerWidth)
  )
}
