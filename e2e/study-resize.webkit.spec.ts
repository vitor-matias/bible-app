import { expect, type Page, test } from "@playwright/test"

test.use({
  viewport: { width: 1440, height: 900 },
  isMobile: false,
  hasTouch: false,
})

/** The verse whose number is the first at or under the top of the text. */
const topVerse = (page: Page) =>
  page.evaluate(() => {
    const scroller = document.querySelector(".study-pane, mat-drawer-content")
    const top = scroller?.getBoundingClientRect().top ?? 0
    const first = [...document.querySelectorAll("verse .verseNumber")].find(
      (number) => number.getClientRects()[0]?.top >= top - 1,
    )
    return first?.closest("verse")?.id
  })

// An iPad turned upright and back came to the top of the chapter: WebKit
// scrolls an inline verse there. And the verse was read off the study columns
// once squeezed, where it was another.
for (const viewMode of ["scrolling", "paged"]) {
  test(`study mode keeps the verse, narrowed and widened again (${viewMode})`, async ({
    page,
  }) => {
    await page.addInitScript((mode) => {
      localStorage.setItem("onboardingSeen", "true")
      localStorage.setItem("studyMode", "true")
      localStorage.setItem("viewMode", mode)
    }, viewMode)
    await page.goto("/jo/14")
    await page.locator(".study-pane verse[id='19'] .verseNumber").waitFor()
    await page.evaluate(() => document.fonts.ready)
    await page.evaluate(() =>
      document
        .querySelector(".study-pane verse[id='19'] .verseNumber")
        ?.scrollIntoView({ block: "start" }),
    )
    // The place is noted once the scroll has rested.
    await page.waitForTimeout(600)
    const reading = await topVerse(page)
    expect(["18", "19"]).toContain(reading)

    for (let turn = 0; turn < 2; turn++) {
      await page.setViewportSize({ width: 834, height: 900 })
      await expect(page.locator(".study-pane")).toHaveCount(0)
      await page.waitForTimeout(600)
      if (viewMode === "scrolling") expect(await topVerse(page)).toBe(reading)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.locator(".study-pane").waitFor()
      await page.waitForTimeout(600)
      expect(await topVerse(page)).toBe(reading)
    }
  })
}
