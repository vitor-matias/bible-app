/** One note or highlight, as the text file and the list say it. */
export interface NotesTextEntry {
  label: string
  title?: string
  note?: string
  /** The highlight's colour, in words: "Azul". */
  colorName?: string
}

/**
 * The list as plain text, which any reader opens: a heading and the count,
 * then each entry as the app copies a verse, the words and then
 * «— reference» on its own line, a blank line between.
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
      `— ${e.label}`,
    ]
      .filter(Boolean)
      .join("\n"),
  )
  return `${["As minhas notas", count, ...(filter ? [filter] : []), ...blocks].join("\n\n")}\n`
}
