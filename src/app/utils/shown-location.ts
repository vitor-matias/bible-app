/** The stored numbers of the verses the address's link marked, as the reader resolved them. */
let linked: readonly [number, number] | undefined

/**
 * The reader's, on going to a link's verses: the address names them as printed
 * ("A1", Zechariah's "10"), which is no element's id (review).
 */
export function markLinked(from?: number, to = from): void {
  linked = from === undefined ? undefined : [from, to as number]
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
  if (
    !verses.length ||
    verses.some((verse) => onScreen(verse.getBoundingClientRect()))
  )
    return { href, pathname, search, hash }
  for (const name of ["verseStart", "verseEnd", "highlight"])
    params.delete(name)
  const left = params.size ? `?${params}` : ""
  const url = new URL(href)
  url.search = left
  return { href: url.href, pathname, search: left, hash }
}

/** Sideways too: the pages view keeps the other pages beside this one. */
function onScreen({ top, bottom, left, right }: DOMRect): boolean {
  return (
    bottom > 0 &&
    top < window.innerHeight &&
    right > 0 &&
    left < window.innerWidth
  )
}
