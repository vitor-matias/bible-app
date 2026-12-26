import { expect, test } from "@playwright/test"

// Safari 16, which the iOS app still runs on, ignores a font face's
// `size-adjust`: OpenDyslexic's text was taller than its line, the bands of a
// highlighted verse overlapped, and three-digit numbers ran off the screen.
// Made to look like it here: no `size-adjust`, and what is set for Safari
// without it applied.
test("sets OpenDyslexic to fit without size-adjust", async ({ page }) => {
  let faces = 0
  await page.route(/styles[^/]*\.css/, async (route) => {
    const response = await route.fetch()
    const css = (await response.text())
      .replace(/size-adjust:\s*87%;?/g, () => {
        faces++
        return ""
      })
      .replace(/not \(font-size-adjust:\s*from-font\)/, "(color: red)")
    await route.fulfill({ response, body: css })
  })
  await page.setViewportSize({ width: 360, height: 740 })
  await page.addInitScript(() => {
    localStorage.setItem("onboardingSeen", "true")
    localStorage.setItem("viewMode", "scrolling")
    localStorage.setItem("readingFont", "opendyslexic")
  })
  await page.goto("/sl/119?verseStart=105&verseEnd=106")
  await page.locator(".verse-highlight .quoteLineWrapper").first().waitFor()
  await page.evaluate(() => document.fonts.ready)

  const { overlaps, wrapped, numbers, left } = await page.evaluate(() => {
    const runs = document.querySelectorAll(
      ".verse-highlight .quoteLineWrapper .verseRun",
    )
    const steps = [...runs].flatMap((run) => {
      const lines = [...run.getClientRects()]
      return lines.slice(1).map((line, i) => lines[i].bottom - line.top)
    })
    const lefts = [...document.querySelectorAll(".quoteVerseNumber")]
      .filter((number) => Number.parseInt(number.textContent ?? "", 10) > 99)
      .map((number) => number.getBoundingClientRect().left)
    return {
      wrapped: steps.length,
      overlaps: steps.filter((overlap) => overlap > 1),
      numbers: lefts.length,
      left: Math.min(...lefts),
    }
  })

  expect(faces).toBeGreaterThan(0)
  expect(wrapped).toBeGreaterThan(2)
  expect(overlaps).toEqual([])
  expect(numbers).toBeGreaterThan(50)
  expect(left).toBeGreaterThanOrEqual(0)
})
