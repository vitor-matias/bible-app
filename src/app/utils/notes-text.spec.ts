import { notesText } from "./notes-text"

describe("notesText", () => {
  // The same shape as a copied verse: the words, then «— reference».
  it("writes a note's title and text, then its reference on its own line", () => {
    expect(
      notesText(
        [{ label: "Mateus 5,9", title: "Paz", note: "Felizes\nos que" }],
        "1 nota",
      ),
    ).toBe("As minhas notas\n\n1 nota\n\nPaz\nFelizes\nos que\n— Mateus 5,9\n")
  })

  // A colour alone would not read in a text file.
  it("names a highlight's colour in words and separates entries by a blank line", () => {
    expect(
      notesText(
        [
          { label: "Mateus 5,3", colorName: "Azul" },
          { label: "João 3,16", note: "Amor" },
        ],
        "2 sublinhados",
      ),
    ).toBe(
      "As minhas notas\n\n2 sublinhados\n\nSublinhado a azul\n— Mateus 5,3\n\nAmor\n— João 3,16\n",
    )
  })

  // What the filters left out is said once, under the count.
  it("says what the filters leave out under the count", () => {
    expect(
      notesText([{ label: "João 3,16", note: "Amor" }], "1 nota", "Só: João"),
    ).toBe("As minhas notas\n\n1 nota\n\nSó: João\n\nAmor\n— João 3,16\n")
  })
})
