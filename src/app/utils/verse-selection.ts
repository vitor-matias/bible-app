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
 * The verses of a pick as the text cites them, runs of the chapter's
 * neighbours joined with a hyphen and the runs with a full stop: "3-5.7".
 */
export function selectionVerses(
  chapter: readonly Verse[],
  selected: readonly Verse[],
): string {
  const runs: Verse[][] = []
  let previous = -2
  for (const verse of selected) {
    const index = chapter.indexOf(verse)
    if (index === previous + 1 && runs.length) runs[runs.length - 1].push(verse)
    else runs.push([verse])
    previous = index
  }
  // A verse the edition prints merged ("8-9", Zc 3) starts or ends a run
  // by its first or last number: 8-9 and 10 are "8-10", not "8-9-10".
  return runs
    .map((run) =>
      run.length === 1
        ? verseLabel(run[0])
        : `${verseLabel(run[0]).split("-")[0]}-${verseLabel(run[run.length - 1])
            .split("-")
            .at(-1)}`,
    )
    .join(".")
}

/** The bar's title: "1 versículo", "3 versículos". */
export function selectionTitle(count: number): string {
  return `${count} ${count === 1 ? "versículo" : "versículos"}`
}
