import { describe, expect, it } from "vitest"
import type { ChapterEpisode } from "./podcast-player.service"
import { partEnd, partsTime } from "./podcast-player.service"

describe("partsTime", () => {
  const url = "https://example.test/day.m4a"
  const part = (start: number, end: number | null) =>
    ({ url, start, end }) as unknown as ChapterEpisode

  // Review: a part with no end before another of its stream counted as 0 s,
  // so ±15 s and the lock screen's seek jumped past it.
  it("runs a part with no end to where the next part of its stream starts", () => {
    const parts = [part(100, null), part(160, 200), part(300, 340)]
    expect(partsTime(parts, parts[0], 130)).toEqual({
      elapsed: 30,
      length: 140,
    })
    expect(partsTime(parts, parts[1], 170)).toEqual({
      elapsed: 70,
      length: 140,
    })
  })

  it("keeps the last part with no end at no length while the stream's length isn't known", () => {
    const parts = [part(100, 160), part(160, null)]
    expect(partsTime(parts, parts[0], 130).length).toBe(60)
  })

  // Review: the last part with no end stayed 0 s, so +15 s at 260 went back
  // to its start: it runs to the loaded stream's end.
  it("runs the last part with no end to the loaded stream's end", () => {
    const parts = [part(100, 160), part(160, null)]
    const stream = { url, duration: 400 }
    expect(partsTime(parts, parts[1], 260, stream)).toEqual({
      elapsed: 160,
      length: 300,
    })
  })

  // Review: a part with no end before another of its stream played on into
  // it on the web, and the apps' schedule counted it as 0 s.
  it("ends a part with no end where the next part of its stream starts", () => {
    const parts = [part(100, null), part(400, 600)]
    expect(partEnd(parts, 0)).toBe(400)
    expect(partEnd(parts, 1)).toBe(600)
    expect(partEnd([part(100, null)], 0)).toBeNull()
  })
})
