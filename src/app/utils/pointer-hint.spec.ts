import { clickIfMouse, pointers } from "./pointer-hint"

/** A window whose pointers are the ones named. */
const windowWith = (...found: ("fine" | "coarse")[]) =>
  ({
    matchMedia: (query: string) => ({
      matches: found.some((kind) => query === `(any-pointer: ${kind})`),
    }),
  }) as unknown as Window

describe("clickIfMouse", () => {
  const hint = "Toque num versículo para o sublinhar."

  // A laptop's reader has no finger to «tocar» with.
  it("says «Clique» to a mouse and no touch", () => {
    expect(clickIfMouse(hint, windowWith("fine"))).toBe(
      "Clique num versículo para o sublinhar.",
    )
  })

  it("keeps «Toque» for a touch screen, with or without a mouse", () => {
    expect(clickIfMouse(hint, windowWith("coarse"))).toBe(hint)
    expect(clickIfMouse(hint, windowWith("fine", "coarse"))).toBe(hint)
  })

  it("keeps «Toque» where the pointers are not known", () => {
    expect(clickIfMouse(hint, windowWith())).toBe(hint)
    expect(clickIfMouse(hint, null)).toBe(hint)
  })

  it("only changes a hint that begins with it", () => {
    expect(clickIfMouse("Prima o botão.", windowWith("fine"))).toBe(
      "Prima o botão.",
    )
  })

  it("reads the pointers there are", () => {
    expect(pointers(windowWith("fine", "coarse"))).toEqual({
      mouse: true,
      touch: true,
    })
  })
})
