import { ApplicationRef } from "@angular/core"
import { TestBed } from "@angular/core/testing"
// @ts-expect-error: the builder's text loader, which TypeScript can't type.
import worker from "../../../public/app-worker.js" with { loader: "text" }
import { appServiceWorker } from "./platform"

describe("the app's service worker", () => {
  it("registers the wrapper, uncached", async () => {
    const register = vi
      .spyOn(navigator.serviceWorker, "register")
      .mockResolvedValue({} as ServiceWorkerRegistration)
    TestBed.configureTestingModule({ providers: [appServiceWorker(true)] })
    TestBed.inject(ApplicationRef)
    await vi.waitFor(() =>
      expect(register).toHaveBeenCalledWith(
        "app-worker.js",
        expect.objectContaining({ updateViaCache: "none" }),
      ),
    )
  })

  it("keeps Angular's off other origins and audio", () => {
    const importScripts = vi.fn()
    let listener!: (event: unknown) => void
    new Function("self", "importScripts", worker)(
      {
        location: { origin: "https://app.test" },
        addEventListener: (_: string, added: typeof listener) => {
          listener = added
        },
      },
      importScripts,
    )
    const bypassed = (url: string, destination = "") => {
      const stopImmediatePropagation = vi.fn()
      listener({ request: { url, destination }, stopImmediatePropagation })
      return stopImmediatePropagation.mock.calls.length === 1
    }
    expect(bypassed("https://cdn.example/a.mp3")).toBe(true)
    expect(bypassed("https://app.test/a.mp3", "audio")).toBe(true)
    expect(bypassed("https://app.test/main.js", "script")).toBe(false)
    expect(importScripts).toHaveBeenCalledWith("./ngsw-worker.js")
  })
})
