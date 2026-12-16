import { versesInRange } from "./text-selection"

describe("versesInRange", () => {
  const root = document.createElement("div")

  beforeEach(() => {
    root.innerHTML = `
      <verse id="3"><span class="verseRun">Felizes os pobres</span><button class="personalNote">edit_note</button></verse>
      <verse id="4"><span class="verseRun">Felizes os que choram</span></verse>`
    document.body.append(root)
  })
  afterEach(() => root.remove())

  const over = (selector: string) => {
    const range = document.createRange()
    const element = root.querySelector(selector)
    if (!element) throw new Error(`no ${selector}`)
    range.selectNodeContents(element)
    return range
  }

  // The icon's name is text in the verse's element, and nothing the reader reads.
  it("does not take a verse for the pencil of its note alone", () => {
    expect(versesInRange(over(".personalNote"), root)).toEqual([])
  })

  it("takes the verses whose words are selected", () => {
    expect(versesInRange(over("[id='3'] .verseRun"), root)).toEqual([3])
    const both = document.createRange()
    both.selectNodeContents(root)
    expect(versesInRange(both, root)).toEqual([3, 4])
  })
})
