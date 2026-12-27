import { TestBed } from "@angular/core/testing"
import { Capacitor } from "@capacitor/core"
import { ASCETIC_MODE_PLUGIN } from "../tokens"
import { AsceticModeService } from "./ascetic-mode.service"

describe("AsceticModeService", () => {
  const read = vi.fn((_: object) => Promise.resolve())
  const chapters = () => read.mock.calls.filter(([r]) => "chapter" in r).length
  const seconds = () =>
    read.mock.calls.reduce(
      (sum, [r]) => sum + ((r as { seconds?: number }).seconds ?? 0),
      0,
    )
  let available: boolean
  let covered: boolean
  let service: AsceticModeService

  beforeEach(() => {
    vi.useFakeTimers()
    read.mockClear()
    available = true
    covered = false
    vi.spyOn(Capacitor, "isPluginAvailable").mockImplementation(() => available)
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ASCETIC_MODE_PLUGIN,
          useValue: { read, covered: async () => ({ covered }) },
        },
      ],
    })
    service = TestBed.inject(AsceticModeService)
  })

  it("counts a chapter once its end was seen and its time has passed", async () => {
    let atEnd = true
    service.watch(5, () => atEnd)
    await vi.advanceTimersByTimeAsync(3000)
    atEnd = false
    await vi.advanceTimersByTimeAsync(6000)
    expect(chapters()).toBe(0)
    await vi.advanceTimersByTimeAsync(1000)
    expect(chapters()).toBe(1)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(chapters()).toBe(1)
  })

  it("doesn't count a chapter whose end was never seen", async () => {
    service.watch(5, () => false)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(chapters()).toBe(0)
  })

  it("doesn't count time with the app in the background", async () => {
    const visibility = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden")
    service.watch(5, () => true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(chapters()).toBe(0)
    visibility.mockReturnValue("visible")
    await vi.advanceTimersByTimeAsync(10_000)
    expect(chapters()).toBe(1)
  })

  it("doesn't count time under a native sheet, and goes on once it closes", async () => {
    covered = true
    service.watch(5, () => true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(read).not.toHaveBeenCalled()
    covered = false
    await vi.advanceTimersByTimeAsync(10_000)
    expect(chapters()).toBe(1)
    expect(seconds()).toBe(10)
  })

  it("starts again with the next chapter, and not for an introduction", async () => {
    service.watch(5, () => true)
    await vi.advanceTimersByTimeAsync(9000)
    service.watch(5, () => true)
    await vi.advanceTimersByTimeAsync(9000)
    service.watch(0, () => true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(chapters()).toBe(0)
  })

  it("reports reading time, across chapters and past a chapter's end", async () => {
    service.watch(2, () => true)
    await vi.advanceTimersByTimeAsync(6000)
    service.watch(2, () => true)
    await vi.advanceTimersByTimeAsync(24_000)
    expect(seconds()).toBe(30)
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
    await vi.advanceTimersByTimeAsync(60_000)
    expect(seconds()).toBe(30)
  })

  it("counts the same chapter again the next day, with nothing left over", async () => {
    vi.setSystemTime(new Date(2026, 11, 27, 12))
    service.watch(5, () => true)
    await vi.advanceTimersByTimeAsync(19_000)
    expect(chapters()).toBe(1)
    expect(seconds()).toBe(10)

    vi.setSystemTime(new Date(2026, 11, 28, 12))
    await vi.advanceTimersByTimeAsync(9000)
    expect(chapters()).toBe(1)
    expect(seconds()).toBe(10)
    await vi.advanceTimersByTimeAsync(1000)
    expect(chapters()).toBe(2)
    expect(seconds()).toBe(20)
  })

  it("drops yesterday's odd seconds when another chapter opens today", async () => {
    vi.setSystemTime(new Date(2026, 11, 27, 12))
    service.watch(5, () => false)
    await vi.advanceTimersByTimeAsync(9000)
    service.stop()
    vi.setSystemTime(new Date(2026, 11, 28, 12))
    service.watch(5, () => false)
    await vi.advanceTimersByTimeAsync(9000)
    expect(seconds()).toBe(0)
  })

  it("does nothing where the plugin is missing", async () => {
    available = false
    service.watch(5, () => true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(read).not.toHaveBeenCalled()
  })
})
