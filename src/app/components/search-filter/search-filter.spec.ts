import {
  filterLabel,
  filterSections,
  filterValue,
  toggled,
} from "./search-filter"

const sections = filterSections((id) => (id === "jhn" ? "João" : id))
const option = (label: string) =>
  sections.flatMap((s) => s.options).find((o) => o.label === label)?.value ?? ""

describe("the search's book filter", () => {
  it("mixes blocks and books, in the Bible's order", () => {
    const books = toggled(toggled("", "jhn"), option("Pentateuco (todos)"))

    expect(books).toBe("gen,exo,lev,num,deu,jhn")
    expect(filterLabel(books, sections)).toBe("6 livros")
  })

  it("takes a block's books out again, and completes a partial one", () => {
    const pentateuch = option("Pentateuco (todos)")

    expect(toggled(toggled("jhn", pentateuch), pentateuch)).toBe("jhn")
    expect(toggled("gen", pentateuch)).toBe(pentateuch)
  })

  it("reads both testaments, or nothing, as the whole Bible", () => {
    const old = toggled("", option("Antigo Testamento"))

    expect(filterLabel(old, sections)).toBe("Antigo Testamento")
    const all = toggled(old, option("Novo Testamento"))
    expect(all.split(",")).toHaveLength(73)
    expect(filterValue(all.split(","))).toBe("")
    expect(filterValue([])).toBe("")
  })

  it("names one book or block by itself", () => {
    expect(filterLabel("jhn", sections)).toBe("João")
    expect(filterLabel(option("Pentateuco (todos)"), sections)).toBe(
      "Pentateuco",
    )
  })
})
