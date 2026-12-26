import { expect, test } from "@playwright/test"

// WebKit breaks a line after an <svg> or an inline-block whatever surrounds
// it: verse numbers were left at the end of a line, their verses starting on
// the next (Gn 24,6 on an iPad). Swept over widths, as a break is luck.
test("keeps a verse's number on the line of its first word", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("onboardingSeen", "true")
  })
  await page.goto("/gn/24")
  await page.locator(".verseMarker .footnoteIndicator").first().waitFor()
  await page.evaluate(() => document.fonts.ready)

  const { checked, stranded } = await page.evaluate(() => {
    const block = document.querySelector(".bookBlock") as HTMLElement
    const pairs = [...document.querySelectorAll(".verseMarker")].flatMap(
      (marker) => {
        const run = [
          ...(marker.closest("verse")?.querySelectorAll(".verseRun") ?? []),
        ].find(
          (el) =>
            marker.compareDocumentPosition(el) &
              Node.DOCUMENT_POSITION_FOLLOWING && el.textContent?.trim(),
        )
        const text = run?.firstChild as Text | undefined
        const number = marker.querySelector(".verseNumber")
        if (!text || !number) return []
        const start = text.data.search(/\S/)
        const letter = document.createRange()
        letter.setStart(text, start)
        letter.setEnd(text, start + 1)
        return [{ number, letter }]
      },
    )
    // The reader's own note adds a pencil to the pair (.personalNote).
    pairs.forEach(({ number }, i) => {
      if (i % 3) return
      const pencil = document.createElement("span")
      pencil.className = "personalNote"
      pencil.innerHTML = '<svg viewBox="0 0 24 24"></svg>'
      number.after(pencil)
    })
    const stranded: string[] = []
    for (let width = 280; width <= 760; width += 20) {
      block.style.width = `${width}px`
      for (const { number, letter } of pairs) {
        const from = number.getBoundingClientRect()
        const to = letter.getBoundingClientRect()
        if (to.left < from.left || to.top > from.bottom) {
          stranded.push(`${number.textContent?.trim()} at ${width}px`)
        }
      }
    }
    return { checked: pairs.length, stranded }
  })

  expect(checked).toBeGreaterThan(50)
  expect(stranded).toEqual([])
})
