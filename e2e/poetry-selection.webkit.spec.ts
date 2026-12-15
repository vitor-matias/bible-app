import { expect, test } from "@playwright/test"

// Dragging a selection's handle in a psalm froze the page for good in the iOS
// app: WebKit, asked for the next paragraph, went round inside a line of
// poetry that wraps (src/styles.css, "verse br"). `modify` asks it the same.
for (const path of ["/sl/23", "/is/40", "/lc/1"]) {
  test(`finds its way out of every line of poetry in ${path}`, async ({
    page,
  }) => {
    await page.addInitScript(() =>
      localStorage.setItem("onboardingSeen", "true"),
    )
    await page.goto(path)
    await page.locator("verse .quoteLineWrapper").first().waitFor()
    await page.evaluate(() => document.fonts.ready)

    const walk = page.evaluate(() => {
      const selection = getSelection()
      const runs = [...document.querySelectorAll("verse .verseRun")]
      for (const run of runs) {
        const text = [...run.childNodes].find((n) => n.nodeValue?.trim())
        if (!text) continue
        selection?.collapse(text, 1)
        selection?.modify("move", "forward", "paragraph")
        selection?.modify("move", "forward", "paragraph")
      }
      return "done"
    })
    const frozen = new Promise((resolve) =>
      setTimeout(() => resolve("frozen"), 10_000),
    )
    expect(await Promise.race([walk, frozen])).toBe("done")
  })
}

test("keeps the lines of a psalm in what is copied", async ({ page }) => {
  await page.goto("/sl/23")
  await page.locator("verse .quoteLineWrapper").first().waitFor()
  const text = await page.evaluate(() => {
    const verse = document.querySelector("verse[id='2']") as Element
    getSelection()?.selectAllChildren(verse)
    return getSelection()?.toString() ?? ""
  })
  expect(text).toMatch(/descansar\s*\n\s*e conduz-me/)
})
