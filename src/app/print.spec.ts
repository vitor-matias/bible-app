import { cdp } from "vitest/browser"

// The print rules in styles.css.
describe("a printed chapter", () => {
  afterEach(async () => {
    await cdp().send("Emulation.setEmulatedMedia", { media: "" })
  })

  it("is the whole text, with no controls", async () => {
    const reader = document.createElement("bible-reader")
    reader.innerHTML = `<mat-drawer-content style="display:block;height:10px;overflow:auto">
      <p style="height:50px"></p></mat-drawer-content>
      <a class="floating-nav-button">›</a>`
    document.body.append(reader)
    const style = (selector: string) =>
      getComputedStyle(reader.querySelector(selector) as Element)

    await cdp().send("Emulation.setEmulatedMedia", { media: "print" })

    expect(style("mat-drawer-content").overflow).toBe("visible")
    expect(style("mat-drawer-content").height).toBe("50px")
    expect(style(".floating-nav-button").display).toBe("none")
    reader.remove()
  })
})
