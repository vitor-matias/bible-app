import { TestBed } from "@angular/core/testing"
import { Capacitor } from "@capacitor/core"
import { ASCETIC_MODE_PLUGIN } from "../tokens"
import { AnalyticsService } from "./analytics.service"
import { AsceticModeService } from "./ascetic-mode.service"

describe("AsceticModeService", () => {
  const read = vi.fn((_: object) =>
    Promise.resolve({ unlocked: false, minutes: 10 }),
  )
  const track = vi.fn()
  let toggle: ((event: { enabled: boolean }) => void) | undefined
  const chapters = () => read.mock.calls.filter(([r]) => "chapter" in r).length
  const seconds = () =>
    read.mock.calls.reduce(
      (sum, [r]) => sum + ((r as { seconds?: number }).seconds ?? 0),
      0,
    )
  let available: boolean
  let covered: boolean
  let answer: () => Promise<{ covered: boolean }>
  let service: AsceticModeService

  beforeEach(() => {
    vi.useFakeTimers()
    read.mockClear()
    track.mockClear()
    toggle = undefined
    available = true
    covered = false
    answer = async () => ({ covered })
    vi.spyOn(Capacitor, "isPluginAvailable").mockImplementation(() => available)
    TestBed.configureTestingModule({
      providers: [
        { provide: AnalyticsService, useValue: { track } },
        {
          provide: ASCETIC_MODE_PLUGIN,
          useValue: {
            read,
            covered: () => answer(),
            addListener: (_: string, listener: typeof toggle) => {
              toggle = listener
              return Promise.resolve()
            },
          },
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

  /** Nine seconds in, the tenth's answer is still on its way. */
  async function holdTheTenth(): Promise<() => void> {
    service.watch(5, () => true)
    await vi.advanceTimersByTimeAsync(9000)
    let arrive = () => {}
    const held = new Promise<{ covered: boolean }>((resolve) => {
      arrive = () => resolve({ covered: false })
    })
    answer = () => held
    await vi.advanceTimersByTimeAsync(1000)
    answer = async () => ({ covered })
    return arrive
  }

  it("drops an answer that comes after the reader has gone", async () => {
    const arrive = await holdTheTenth()
    service.stop()
    arrive()
    await vi.advanceTimersByTimeAsync(0)
    expect(read).not.toHaveBeenCalled()
  })

  it("drops an answer that comes after the app has gone to the background", async () => {
    const arrive = await holdTheTenth()
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
    arrive()
    await vi.advanceTimersByTimeAsync(0)
    expect(read).not.toHaveBeenCalled()
  })

  it("drops an answer about the chapter before", async () => {
    const arrive = await holdTheTenth()
    service.watch(5, () => true)
    arrive()
    await vi.advanceTimersByTimeAsync(0)
    expect(read).not.toHaveBeenCalled()
  })

  it("drops an answer that comes after midnight", async () => {
    vi.setSystemTime(new Date(2026, 11, 27, 12))
    const arrive = await holdTheTenth()
    vi.setSystemTime(new Date(2026, 11, 28, 0))
    arrive()
    await vi.advanceTimersByTimeAsync(9000)
    expect(read).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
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

  it("tells Umami when the reading unblocks the apps, with the goal", async () => {
    service.watch(5, () => true)
    await vi.advanceTimersByTimeAsync(19_000)
    expect(track).not.toHaveBeenCalled()
    read.mockResolvedValueOnce({ unlocked: true, minutes: 10 })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(track.mock.calls).toEqual([["ascetic_unlock", { minutes: 10 }]])
  })

  it("tells Umami when it is turned on or off", () => {
    toggle?.({ enabled: true })
    toggle?.({ enabled: false })
    expect(track.mock.calls).toEqual([
      ["ascetic_toggle", { enabled: true }],
      ["ascetic_toggle", { enabled: false }],
    ])
  })

  it("does nothing where the plugin is missing", async () => {
    available = false
    service.watch(5, () => true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(read).not.toHaveBeenCalled()
  })
})
