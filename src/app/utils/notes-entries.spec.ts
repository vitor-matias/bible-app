import { type MyNotesEntry, mergedRows } from "./notes-entries"

describe("mergedRows", () => {
  const entry = (chapter: number, kind: "note" | "color"): MyNotesEntry => ({
    key: `${kind} ${chapter}`,
    bookId: "sir",
    chapter,
    verses: [1],
    label: "Sirácida 1,1",
    link: ["/", "sir", String(chapter)],
    updated: chapter,
    ...(kind === "note"
      ? { note: "Paz" }
      : { color: { id: "blue", name: "Azul", swatch: "#3d8bfd" } }),
  })

  it("joins a note and a highlight of one passage", () => {
    const rows = mergedRows([entry(1, "note"), entry(1, "color")])

    expect(rows).toHaveLength(1)
    expect(rows[0].note).toBe("Paz")
    expect(rows[0].color?.id).toBe("blue")
  })

  // A restored file can hold the same label in two chapters.
  it("keeps apart a note and a highlight of the same label in different chapters", () => {
    const rows = mergedRows([entry(1, "note"), entry(2, "color")])

    expect(rows).toHaveLength(2)
    expect(rows.map((row) => row.chapter)).toEqual([1, 2])
  })
})
