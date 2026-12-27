/** One note or highlight, as the text file and the list say it. */
export interface NotesTextEntry {
  label: string
  title?: string
  note?: string
  /** The highlight's colour, in words: "Azul". */
  colorName?: string
  /** The words of its verses; empty while they load. */
  verses?: string
}

/** Under the list printed or saved as text, which quote the Bible. */
export const BIBLE_RIGHTS = "Texto bíblico: © Difusora Bíblica"

/**
 * The list as plain text, which any reader opens: a heading and the count,
 * then each entry as the app copies a verse, the words and then
 * «— reference» on its own line, its verses' text after it, a blank line
 * between.
 */
export function notesText(
  entries: readonly NotesTextEntry[],
  count: string,
  filter = "",
): string {
  const blocks = entries.map((e) =>
    [
      e.colorName ? `Sublinhado a ${e.colorName.toLocaleLowerCase("pt")}` : "",
      e.title ?? "",
      e.note ?? "",
      `— ${e.label}${e.verses ? `: ${e.verses}` : ""}`,
    ]
      .filter(Boolean)
      .join("\n"),
  )
  return `${["As minhas notas", count, ...(filter ? [filter] : []), ...blocks, ...(entries.some((e) => e.verses) ? [BIBLE_RIGHTS] : [])].join("\n\n")}\n`
}
