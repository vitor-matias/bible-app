import { isAddition, verseRefValue } from "./verse-ref"

/** The verse as the edition prints it and a link names it: "3", "B1". */
export function verseLabel(verse: Verse): string {
  return verse.numberLabel || String(verse.number)
}

/**
 * The verses chosen after a tap on `tapped`, in the chapter's order. A tap on
 * a chosen verse lets it go; with one verse chosen, a tap on another takes
 * the verses between as well (3, then 12: 3 to 12); otherwise it adds one.
 */
export function nextSelection(
  chapter: readonly Verse[],
  selected: readonly Verse[],
  tapped: Verse,
): Verse[] {
  if (selected.includes(tapped)) return selected.filter((v) => v !== tapped)
  if (selected.length === 1) {
    const from = chapter.indexOf(selected[0])
    const to = chapter.indexOf(tapped)
    if (from !== -1 && to !== -1) {
      return chapter.slice(Math.min(from, to), Math.max(from, to) + 1)
    }
  }
  return chapter.filter((v) => v === tapped || selected.includes(v))
}

/**
 * A verse as a citation names it: as printed ("3", "9a", the merged "8-9"),
 * and one numbered apart from the chapter's own (Ester's additions, Ben
 * Sira's prologue) with its letter, as a link does ("A17").
 */
export function citation(verse: Verse): string {
  return isAddition(verse)
    ? String(verseRefValue(verse, verse.bookId, verse.chapterNumber))
    : verseLabel(verse)
}

/**
 * The runs of the chapter's neighbours in a pick, in its order: 3, 4 and 7
 * are [3, 4] and [7]. Verses numbered apart from the chapter's own (Ester's
 * additions) are never in one run with them.
 */
export function selectionRuns(
  chapter: readonly Verse[],
  selected: readonly Verse[],
): Verse[][] {
  const runs: Verse[][] = []
  let previous = -2
  for (const verse of selected) {
    const index = chapter.indexOf(verse)
    const run = runs.at(-1)
    if (
      index === previous + 1 &&
      run &&
      isAddition(run[0]) === isAddition(verse)
    ) {
      run.push(verse)
    } else {
      runs.push([verse])
    }
    previous = index
  }
  return runs
}

/**
 * The verses of a pick as the text cites them, runs of the chapter's
 * neighbours joined with a hyphen and the runs with a full stop: "3-5.7".
 * A run goes from its lowest printed number to its highest, which the
 * edition's own order and merged verses don't always put at its ends
 * (Zc 3 reads 9a, 8, 9b, 10: "8-10"); it stops where verses numbered apart
 * meet the chapter's own (Est 1: "A17.1", not "17-1").
 */
export function selectionVerses(
  chapter: readonly Verse[],
  selected: readonly Verse[],
): string {
  return selectionRuns(chapter, selected)
    .map((run) => {
      if (run.length === 1) return citation(run[0])
      const numbers = run.flatMap((v) =>
        (verseLabel(v).match(/\d+/g) ?? []).map(Number),
      )
      // An addition's letter, once: "A1-5", as a link's end inherits it.
      const letter = citation(run[0]).replace(/\d.*$/, "")
      return `${letter}${Math.min(...numbers)}-${Math.max(...numbers)}`
    })
    .join(".")
}

/**
 * A verse's name to a screen reader: "Versículo 3", and one numbered apart
 * with its letter, "Versículo A1" (Est 1's addition A and the chapter's own
 * verses both read "Versículo 1…17").
 */
export function verseName(verse: Verse): string {
  return `Versículo ${citation(verse)}`
}

/** The bar's title: "1 versículo", "3 versículos". */
export function selectionTitle(count: number): string {
  return `${count} ${count === 1 ? "versículo" : "versículos"}`
}
