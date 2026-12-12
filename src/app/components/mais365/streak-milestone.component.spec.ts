import { TestBed } from "@angular/core/testing"
import { MAT_DIALOG_DATA, MatDialogRef } from "@angular/material/dialog"
import { StreakMilestoneComponent } from "./streak-milestone.component"

describe("StreakMilestoneComponent", () => {
  const ref = { close: vi.fn() }
  const render = (days: number, data: object = { days }) => {
    TestBed.configureTestingModule({
      providers: [
        { provide: MatDialogRef, useValue: ref },
        { provide: MAT_DIALOG_DATA, useValue: data },
      ],
    })
    const fixture = TestBed.createComponent(StreakMilestoneComponent)
    fixture.detectChanges()
    return fixture.nativeElement as HTMLElement
  }
  const button = (el: HTMLElement, text: string) =>
    [...el.querySelectorAll("button")].find((b) =>
      b.textContent?.includes(text),
    ) as HTMLButtonElement

  beforeEach(() => ref.close.mockClear())

  it("says the days, and a verse with its reference", () => {
    const el = render(7)
    expect(el.querySelector("h2")?.textContent).toContain("7 dias seguidos")
    expect(el.querySelector("p")?.textContent).toContain(
      "«Sete vezes por dia te louvo",
    )
    expect(el.querySelector("cite")?.textContent).toBe("Sl 119 (118),164")
  })

  it("falls back to one verse for a run it has none for", () => {
    const el = render(42)
    expect(el.querySelector("p")?.textContent).toContain(
      "a palavra do nosso Deus permanece eternamente.",
    )
  })

  it("closes with «share» from Partilhar and with nothing from Continuar", () => {
    const el = render(7)
    button(el, "Continuar").click()
    expect(ref.close).toHaveBeenLastCalledWith()
    button(el, "Partilhar").click()
    expect(ref.close).toHaveBeenLastCalledWith("share")
  })

  // Owner: «Partilhar» was dark on the brown fill, the page's span rule painting its label.
  it("draws each label in its button's own colour", () => {
    const el = render(3)
    document.body.append(el)
    for (const name of ["Partilhar", "Continuar"]) {
      const label = button(el, name).querySelector(
        ".mdc-button__label",
      ) as HTMLElement
      expect(getComputedStyle(label).color, name).toBe(
        getComputedStyle(button(el, name)).color,
      )
    }
    el.remove()
  })

  it("draws a flame for a streak, which holds still for those who ask", () => {
    const el = render(7)
    document.body.append(el)
    const flame = el.querySelector(".flame") as SVGElement
    expect(getComputedStyle(flame).animationName).toMatch(/kindle, .*burn/)
    // The spec's browser can't ask for less motion: the rule that grants it.
    const still = [...document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules])
      .filter(
        (rule): rule is CSSMediaRule =>
          rule instanceof CSSMediaRule &&
          rule.conditionText.includes("prefers-reduced-motion: reduce"),
      )
      .flatMap((rule) => [...rule.cssRules].map((inner) => inner.cssText))
      .find((text) => text.includes(".flame"))
    expect(still).toMatch(/^\.flame\S* \{ animation:.* none; \}/)
    el.remove()
  })

  // Owner: a checkable fact about the number or the section, or the verse: never both.
  it("says a fact about the number in the verse's place, with its source", () => {
    const el = render(300)
    expect(el.querySelectorAll("p, cite").length).toBe(2)
    expect(el.querySelector("p.fact")?.textContent).toBe(
      "Foi com trezentos homens que Gedeão enfrentou os madianitas.",
    )
    expect(el.querySelector("cite")?.textContent).toBe("Jz 7,7")
  })

  it("says a fact about a finished section in the verse's place", () => {
    const el = render(0, { section: "Realeza" })
    expect(el.querySelectorAll("p").length).toBe(2) // the kicker, the fact
    expect(el.querySelector("p.fact")?.textContent).toContain("David reinou")
    expect(el.querySelector("cite")?.textContent).toBe("1 Rs 2,11")
  })

  it("keeps the verse where it has no fact", () => {
    expect(render(7).querySelector(".fact")).toBeNull()
  })

  it("has no flame for a section", () => {
    expect(render(0, { section: "Deserto" }).querySelector(".flame")).toBeNull()
  })

  // Large text, or a phone on its side: the buttons stay, the rest scrolls.
  it("scrolls its words within the screen, the buttons kept", () => {
    const el = render(250)
    document.body.append(el)
    const page = el.querySelector(".milestone") as HTMLElement
    page.style.maxHeight = "200px"
    const body = el.querySelector(".body") as HTMLElement
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight)
    expect(page.getBoundingClientRect().height).toBe(200)
    expect(
      button(el, "Continuar").getBoundingClientRect().bottom,
    ).toBeLessThanOrEqual(page.getBoundingClientRect().bottom)
    el.remove()
  })

  it("celebrates a finished section with its name and a verse from it", () => {
    const el = render(0, { section: "tempo do Exílio" })
    expect(el.querySelector("h2")?.textContent).toContain("Tempo do Exílio")
    expect(el.textContent).toContain("Período concluído")
    expect(el.querySelector("cite")?.textContent).toBe("Jr 29,11")
    expect(el.querySelector("cite")?.previousElementSibling?.textContent).toBe(
      "«Eu conheço bem os desígnios que tenho acerca de vós, desígnios de prosperidade e não de calamidade…»",
    )
  })

  it("offers the next section only where there is one", () => {
    const el = render(0, { section: "Patriarcas", next: 26.5 })
    button(el, "Próximo período").click()
    expect(ref.close).toHaveBeenLastCalledWith("next")
    TestBed.resetTestingModule()
    const last = render(0, { section: "Evangelho de São Lucas" })
    expect(last.textContent).not.toContain("Próximo período")
  })

  it("keeps a hyphenated word of a verse on one line", () => {
    const el = render(0, { section: "Evangelho de São Marcos" })
    expect(el.textContent).toContain("arrependei-\u2060vos")
  })
})
