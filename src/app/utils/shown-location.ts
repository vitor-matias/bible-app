/**
 * The address a share or a copied link sends: without the linked verse once it
 * is off the screen, or every later share resent the verse the reader had
 * arrived at (playtest).
 */
export function shownLocation(): Pick<
  Location,
  "href" | "pathname" | "search" | "hash"
> {
  const { href, pathname, search, hash } = window.location
  const params = new URLSearchParams(search)
  const linked = Number.parseInt(params.get("verseStart") ?? "", 10)
  const verse = linked ? document.querySelector(`verse[id="${linked}"]`) : null
  if (!verse || onScreen(verse.getBoundingClientRect()))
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
