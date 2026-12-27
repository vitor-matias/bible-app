import { TestBed } from "@angular/core/testing"
import { Capacitor } from "@capacitor/core"
import { ASCETIC_MODE_PLUGIN } from "../tokens"
import { AsceticModeService } from "./ascetic-mode.service"

describe("AsceticModeService", () => {
  const chapterRead = vi.fn(() => Promise.resolve())
  let available: boolean
  let service: AsceticModeService

  beforeEach(() => {
    vi.useFakeTimers()
    chapterRead.mockClear()
    available = true
    vi.spyOn(Capacitor, "isPluginAvailable").mockImplementation(() => available)
    TestBed.configureTestingModule({
      providers: [{ provide: ASCETIC_MODE_PLUGIN, useValue: { chapterRead } }],
    })
    service = TestBed.inject(AsceticModeService)
  })

  it("counts a chapter once its end was seen and its time has passed", async () => {
    let atEnd = true
    service.watch(5, () => atEnd)
    await vi.advanceTimersByTimeAsync(3000)
    atEnd = false
    await vi.advanceTimersByTimeAsync(6000)
    expect(chapterRead).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(chapterRead).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(chapterRead).toHaveBeenCalledTimes(1)
  })

  it("doesn't count a chapter whose end was never seen", async () => {
    service.watch(5, () => false)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(chapterRead).not.toHaveBeenCalled()
  })

  it("doesn't count time with the app in the background", async () => {
    const visibility = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden")
    service.watch(5, () => true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(chapterRead).not.toHaveBeenCalled()
    visibility.mockReturnValue("visible")
    await vi.advanceTimersByTimeAsync(10_000)
    expect(chapterRead).toHaveBeenCalledTimes(1)
  })

  it("starts again with the next chapter, and not for an introduction", async () => {
    service.watch(5, () => true)
    await vi.advanceTimersByTimeAsync(9000)
    service.watch(5, () => true)
    await vi.advanceTimersByTimeAsync(9000)
    service.watch(0, () => true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(chapterRead).not.toHaveBeenCalled()
  })

  it("does nothing where the plugin is missing", async () => {
    available = false
    service.watch(5, () => true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(chapterRead).not.toHaveBeenCalled()
  })
})
