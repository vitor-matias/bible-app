import { nothingStoredMessage } from "./nothing-stored"

describe("nothingStoredMessage", () => {
  const installed = (matches: boolean) =>
    vi
      .spyOn(window, "matchMedia")
      .mockReturnValue({ matches } as MediaQueryList)

  it("asks the installed app to be opened with a connection", () => {
    installed(true)
    expect(nothingStoredMessage()).toContain("Abra a app uma vez com ligação")
  })

  it("does not tell a browser tab that opening it stores the Bible", () => {
    installed(false)
    expect(nothingStoredMessage()).toContain("A app instalada guarda-a")
    expect(nothingStoredMessage()).not.toContain("Abra a app")
  })
})
