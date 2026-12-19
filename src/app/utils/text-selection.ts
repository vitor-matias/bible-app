/** What a verse's element shows besides the verse's own text. */
const NOT_VERSE_TEXT =
  "[data-section-heading], verse-section, .verseNumber, .footnoteIndicator, .personalNote, .chapterNumber, .references"

/**
 * The verses (as stored, the number each has for id) whose own text `range`
 * takes some of, inside `root`.
 */
export function versesInRange(range: Range, root: ParentNode): number[] {
  return Array.from(root.querySelectorAll("verse[id]"))
    .filter((verse) => takesText(range, verse))
    .map((verse) => Number(verse.id))
    .filter((number) => number > 0)
}

/**
 * Whether the selection takes some of the verse's own text, not just its
 * edge, nor only what the verse's element also holds: a heading after it
 * (Ez 34,10 ends with «O Senhor é o Bom Pastor»), its number, its notes
 * marker, the chapter number or the parallel references.
 */
function takesText(range: Range, verse: Element): boolean {
  if (!range.intersectsNode(verse)) return false
  // Text by text node: a selection inside a heading clones none of the
  // elements around it, so they could not be taken out of a copy.
  const walker = verse.ownerDocument.createTreeWalker(
    verse,
    NodeFilter.SHOW_TEXT,
  )
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (takesVerseText(range, node)) return true
  }
  return false
}

/** Whether the selection takes some of this text node's words, a verse's own. */
export function takesVerseText(range: Range, node: Node): boolean {
  if (!range.intersectsNode(node)) return false
  if (node.parentElement?.closest(NOT_VERSE_TEXT)) return false
  if (!node.parentElement?.closest("verse")) return false
  const text = node.textContent ?? ""
  const from = node === range.startContainer ? range.startOffset : 0
  const to = node === range.endContainer ? range.endOffset : text.length
  return !!text
    .slice(from, to)
    .replace(/\u200b/g, "")
    .trim()
}
