import { dropStrayDoubleTaps } from "./double-tap"

describe("dropStrayDoubleTaps", () => {
  let host: HTMLElement
  let stop: () => void
  let clicked: string[]

  beforeEach(() => {
    clicked = []
    host = document.body.appendChild(document.createElement("div"))
    host.innerHTML = `
      <button id="note"></button><a id="behind" href="#behind"></a>
      <div id="backdrop"></div>
      <button id="next" data-single-tap></button>`
    host.addEventListener("click", (event) => {
      event.preventDefault()
      clicked.push((event.target as Element).id)
    })
    stop = dropStrayDoubleTaps(document)
  })
  afterEach(() => {
    stop()
    host.remove()
  })

  const click = (id: string, at: number, x = 100, detail = 1) => {
    const event = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: 100,
      detail,
    })
    Object.defineProperty(event, "timeStamp", { value: at })
    host.querySelector(`#${id}`)?.dispatchEvent(event)
    return event
  }

  // «Nota» opened the sheet, and closed it; «Voltar para o Índice» followed the
  // link under it.
  it("keeps the second half from what the first uncovered", () => {
    click("note", 1000)
    expect(click("backdrop", 1200).defaultPrevented).toBe(true)
    expect(click("behind", 1300).defaultPrevented).toBe(true)
    expect(clicked).toEqual(["note"])

    click("behind", 1600)
    expect(clicked).toEqual(["note", "behind"])
  })

  it("lets a button be tapped quickly, but not one that means a new thing", () => {
    click("note", 1000)
    click("note", 1100)
    expect(clicked).toEqual(["note", "note"])

    click("next", 3000)
    click("next", 3200)
    expect(clicked).toEqual(["note", "note", "next"])
    click("next", 3600)
    expect(clicked).toEqual(["note", "note", "next", "next"])
  })

  it("lets a neighbour be tapped right after a button that is still there", () => {
    const note = host.querySelector("#note") as HTMLElement
    note.style.cssText =
      "position:fixed;left:90px;top:90px;width:20px;height:20px"
    click("note", 1000)
    click("behind", 1200, 112)
    expect(clicked).toEqual(["note", "behind"])
  })

  it("leaves alone a click elsewhere, after the text, or by the keyboard", () => {
    click("note", 1000)
    click("behind", 1100, 200)
    click("backdrop", 3000)
    click("behind", 3100)
    click("next", 5000, 0, 0)
    click("next", 5100, 0, 0)
    expect(clicked).toEqual([
      "note",
      "behind",
      "backdrop",
      "behind",
      "next",
      "next",
    ])
  })
})
