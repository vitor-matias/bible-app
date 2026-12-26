import { test as base, expect, type Locator, type Page } from "@playwright/test"

// The app proxies /v1 to https://biblia.capuchinhos.org — tests run against
// the live dev server and the real API.

// Icons are ligatures in the Material Symbols font, so an icon the font doesn't
// carry doesn't fail loudly — it renders its own name as words. A ligature
// collapses to roughly one em; spelled-out letters run many times wider.
// mat-icon is a fixed 24px box that clips the overflow, so the giveaway is
// scrollWidth, not the element's own width.
function iconsRenderedAsText(scope: Locator): Promise<string[]> {
  return scope.locator("mat-icon").evaluateAll((icons) =>
    icons
      .filter((icon) => icon.textContent?.trim() && icon.checkVisibility())
      .filter((icon) => {
        const { fontSize } = getComputedStyle(icon)
        return icon.scrollWidth > Number.parseFloat(fontSize) * 1.6
      })
      .map((icon) => icon.textContent?.trim() ?? ""),
  )
}

// The icon font is a few megabytes, so poll rather than measure once: names
// still spelled out after the font has had time to arrive are genuinely absent
// from it.
async function expectIconsRendered(scope: Locator) {
  await expect
    .poll(() => iconsRenderedAsText(scope), { timeout: 20_000 })
    .toEqual([])
}

async function openReader(page: Page) {
  await page.goto("/jo/1")
  await page.locator("verse").first().waitFor({ timeout: 15_000 })
  await page.evaluate(() =>
    document.fonts.load('24px "Material Symbols Outlined"'),
  )
}

// Every test starts with a fresh browser context, which the app treats as a
// first launch and greets with the onboarding wizard. By default mark it as
// seen before the app boots so the dialog does not cover the reader; a test
// that wants the first-visit experience opts out with
// `test.use({ skipOnboarding: false })`. One init script keeps this
// deterministic: Playwright does not define the order of several init scripts.
const test = base.extend<{ skipOnboarding: boolean }>({
  skipOnboarding: [true, { option: true }],
  page: async ({ page, skipOnboarding }, use) => {
    if (skipOnboarding) {
      await page.addInitScript(() =>
        localStorage.setItem("onboardingSeen", "true"),
      )
    }
    await use(page)
  },
})

test.describe("Initial load", () => {
  // Without cookies a protected Vercel preview redirects the manifest to its
  // login page, so the browser never offers the install there.
  test("fetches the manifest with credentials", async ({ page }) => {
    await page.goto("/")
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      "crossorigin",
      "use-credentials",
    )
  })

  test("redirects to a book/chapter URL", async ({ page }) => {
    await page.goto("/")
    // Angular router redirects to a stored or default book/chapter
    await expect(page).toHaveURL(/\/[a-z0-9-]+\/\d+/, { timeout: 10_000 })
    // Content should load — either verses (bible book) or the about page
    await expect(page.locator("verse, about").first()).toBeVisible({
      timeout: 15_000,
    })
  })

  test("shows the header with book and chapter labels", async ({ page }) => {
    await page.goto("/jo/1")
    // Wait for content to load before checking header
    await page.locator("verse").first().waitFor({ timeout: 15_000 })
    await expect(page.locator(".bookSelectorButton").first()).toBeVisible()
    // Header should mention John's abbreviation or name
    await expect(page.locator("mat-toolbar")).toContainText(/Jo/i)
  })

  // Every chapter is a separately indexed page, so each needs its own single h1
  // rather than one shared site-wide heading.
  test("gives the chapter exactly one h1 naming it", async ({ page }) => {
    await page.goto("/jo/3")
    await page.locator("verse").first().waitFor({ timeout: 15_000 })

    const heading = page.locator("h1")
    await expect(heading).toHaveCount(1)
    await expect(heading).toContainText(/Jo/i)
    await expect(heading).toContainText("3")
  })
})

test.describe("Direct URL navigation", () => {
  test("loads John 1 at /jo/1", async ({ page }) => {
    await page.goto("/jo/1")
    await expect(page.locator("verse").first()).toBeVisible({ timeout: 15_000 })
    // URL should stay at /jo/1
    await expect(page).toHaveURL(/\/jo\/1/)
  })

  test("loads John 3 at /jo/3", async ({ page }) => {
    await page.goto("/jo/3")
    await expect(page.locator("verse").first()).toBeVisible({ timeout: 15_000 })
    // The famous verse 16 should be present (attribute selector — numeric IDs can't use #16 in CSS)
    await expect(page.locator('verse[id="16"]')).toBeVisible()
  })

  test("navigating to a different chapter via URL shows new content", async ({
    page,
  }) => {
    await page.goto("/jo/1")
    await page.locator("verse").first().waitFor({ timeout: 15_000 })

    // Grab the text of the first verse in chapter 1
    const ch1Text = await page.locator("verse").first().innerText()

    await page.goto("/jo/2")
    await page.locator("verse").first().waitFor({ timeout: 15_000 })

    const ch2Text = await page.locator("verse").first().innerText()
    expect(ch1Text).not.toEqual(ch2Text)
  })
})

test.describe("Book selector drawer", () => {
  test("opens and lists books when the book toggle is clicked", async ({
    page,
  }) => {
    await page.goto("/jo/1")
    await page.locator("verse").first().waitFor({ timeout: 15_000 })

    await page.locator(".bookSelectorButton mat-button-toggle").first().click()
    const drawer = page.locator("mat-drawer")
    await expect(drawer).toBeVisible({ timeout: 5_000 })
    // Book selector should list at least one entry
    await expect(
      drawer.locator("mat-tree-node, mat-list-item").first(),
    ).toBeVisible()
  })

  test("choosing a book shows its chapters; Escape goes back to the books", async ({
    page,
  }) => {
    await page.goto("/jo/1")
    await page.locator("verse").first().waitFor({ timeout: 15_000 })
    await page.locator(".bookSelectorButton mat-button-toggle").first().click()
    const drawer = page.locator("mat-drawer")

    await drawer.locator("[data-book-id='psa']").click()
    await expect(drawer.locator(".picked-book-name")).toHaveText("Livro dos Salmos")
    await expect(page).toHaveURL(/\/jo\/1/)

    await page.keyboard.press("Escape")
    await expect(drawer.locator("book-selector")).toBeVisible()
    await expect(drawer).toBeVisible()

    await drawer.locator("[data-book-id='psa']").click()
    await drawer.getByRole("button", { name: /^23/ }).click()
    await expect(page).toHaveURL(/\/(sl|salmos)\/23/)
  })

  // bible-canon.ts lists the books by id and BookSelectorComponent.getBook
  // matches them exactly against the live book list. An id that does not
  // resolve renders an empty button instead of failing, so the only place the
  // canon can be checked against real data is here.
  test("every book in the canon resolves to a name", async ({ page }) => {
    await page.goto("/jo/1")
    await page.locator("verse").first().waitFor({ timeout: 15_000 })

    await page.locator(".bookSelectorButton mat-button-toggle").first().click()
    const drawer = page.locator("mat-drawer")
    await expect(drawer).toBeVisible({ timeout: 5_000 })

    // The 73 canonical books. Introductions are left out by id: their number follows the content, and
    // a cluster's goes by its name, so their labels can't tell them apart. The pastoral index is no book.
    const books = drawer.locator(
      "mat-tree-node:not(.book-group) .bookSelectorButton",
    )
    const intros: { slug: string }[] = await (
      await page.request.get("/v1/intros")
    ).json()
    const introIds = new Set(intros.map((intro) => intro.slug))
    await expect
      .poll(
        async () =>
          (
            await books.evaluateAll((nodes) =>
              nodes.map((node) => node.getAttribute("data-book-id") ?? ""),
            )
          ).filter((id) => !introIds.has(id) && id !== "indice").length,
        { timeout: 15_000 },
      )
      .toBe(73)

    const unresolved = await books.evaluateAll((nodes) =>
      nodes
        .map((node, index) => ({ index, text: node.textContent?.trim() ?? "" }))
        .filter((entry) => entry.text.length === 0)
        .map((entry) => entry.index),
    )
    expect(unresolved).toEqual([])
  })

  test("closes the drawer with the dismiss button", async ({ page }) => {
    await page.goto("/jo/1")
    await page.locator("verse").first().waitFor({ timeout: 15_000 })

    await page.locator(".bookSelectorButton mat-button-toggle").first().click()
    const drawer = page.locator("mat-drawer")
    await expect(drawer).toBeVisible({ timeout: 5_000 })

    await page.locator(".dismiss-button").click()
    await expect(drawer).not.toBeVisible({ timeout: 5_000 })
  })
})

test.describe("Chapter selector", () => {
  test("opens chapter list when chapter toggle is clicked", async ({
    page,
  }) => {
    await page.goto("/jo/1")
    await page.locator("verse").first().waitFor({ timeout: 15_000 })

    // The second toggle is the chapter picker
    await page.locator(".bookSelectorButton mat-button-toggle").nth(1).click()
    const drawer = page.locator("mat-drawer")
    await expect(drawer).toBeVisible({ timeout: 5_000 })
    await expect(drawer.locator("chapter-selector")).toBeVisible()
  })
})

test.describe("Search", () => {
  test("search page loads with an input field", async ({ page }) => {
    await page.goto("/search")
    await expect(
      page.locator('input[aria-label="Procurar na Bíblia"]'),
    ).toBeVisible({ timeout: 10_000 })
  })

  test("returns results for a known term", async ({ page }) => {
    await page.goto("/search")
    const input = page.locator('input[aria-label="Procurar na Bíblia"]')
    await input.waitFor({ timeout: 10_000 })
    await input.fill("luz")
    await input.press("Enter")

    // A real result is a link; the placeholder rows shown while searching are not.
    await expect(page.locator("a.result-card").first()).toBeVisible({
      timeout: 15_000,
    })
  })

  test("clicking a search result navigates to the verse", async ({ page }) => {
    await page.goto("/search")
    const input = page.locator('input[aria-label="Procurar na Bíblia"]')
    await input.waitFor({ timeout: 10_000 })
    await input.fill("amor")
    await input.press("Enter")

    // A link, so not one of the placeholder rows shown while searching.
    await page.locator("a.result-card").first().click({ timeout: 15_000 })

    // Should navigate away from /search to a book/chapter
    await expect(page).toHaveURL(/\/[a-z0-9-]+\/\d+/, { timeout: 10_000 })
    await expect(page.locator("verse").first()).toBeVisible({ timeout: 15_000 })
  })
})

test.describe("Icon font", () => {
  test("toolbar icons render as glyphs", async ({ page }) => {
    await openReader(page)
    await expectIconsRendered(page.locator("mat-toolbar"))
  })

  test("header menu icons render as glyphs", async ({ page }) => {
    await openReader(page)

    await page.locator(".menuButton").click()
    const menu = page.locator(".cdk-overlay-container")
    await expect(menu.locator("mat-icon").first()).toBeVisible({
      timeout: 5_000,
    })
    await expectIconsRendered(menu)
  })

  test("onboarding icons render as glyphs on every step", async ({ page }) => {
    // Opened from the menu rather than via first launch, so this does not
    // race the global beforeEach's addInitScript.
    await openReader(page)
    await page.locator(".menuButton").click()
    await page.getByRole("menuitem", { name: "Como usar a app" }).click()

    const wizard = page.locator("onboarding")
    await expect(wizard).toBeVisible()

    const dots = wizard.locator(".dot")
    // count() doesn't wait: the dialog is visible a beat before its dots are
    // rendered, and an early 0 skips the loop, so the install step never opens.
    await expect(dots.first()).toBeVisible()
    const count = await dots.count()
    for (let i = 0; i < count; i++) {
      await dots.nth(i).click()
      await expectIconsRendered(wizard)
    }
    // The platform switcher swaps in the install-guide icons.
    for (const label of ["Android", "iPhone / iPad", "Computador"]) {
      await wizard.locator(".platforms button", { hasText: label }).click()
      await expectIconsRendered(wizard)
    }
  })

  test("book selector icons render as glyphs, expanded and collapsed", async ({
    page,
  }) => {
    await openReader(page)

    await page.locator(".bookSelectorButton mat-button-toggle").first().click()
    const drawer = page.locator("mat-drawer")
    await expect(drawer).toBeVisible({ timeout: 5_000 })
    // Collapsed groups show one toggle icon, expanded groups the other.
    await expectIconsRendered(drawer)

    await drawer.locator(".book-group").first().click()
    await expect(drawer.locator("mat-tree-node").nth(1)).toBeVisible()
    await expectIconsRendered(drawer)
  })

  // chapter-selector fills the bookmark icon through the FILL axis. A static
  // (non-variable) icon font would ignore that and quietly draw it outlined, so
  // check the axis actually moves the glyph.
  test("the FILL axis changes the glyph", async ({ page }) => {
    await openReader(page)

    const renderWithFill = async (fill: number) => {
      await page.evaluate((axis) => {
        const probe =
          document.getElementById("fill-probe") ??
          document.body.appendChild(
            Object.assign(document.createElement("span"), {
              id: "fill-probe",
              className: "material-symbols-outlined",
              textContent: "bookmark",
            }),
          )
        probe.style.cssText =
          "position:fixed;top:0;left:0;z-index:9999;background:#fff;color:#000"
        probe.style.fontVariationSettings = `"FILL" ${axis}`
      }, fill)
      return page.locator("#fill-probe").screenshot()
    }

    const hollow = await renderWithFill(0)
    const filled = await renderWithFill(1)
    expect(filled.equals(hollow)).toBe(false)
  })
})

test.describe("About page", () => {
  test("loads the about page at /about/1", async ({ page }) => {
    await page.goto("/about/1")
    await expect(page.locator("about")).toBeVisible({ timeout: 10_000 })
  })
})

test.describe("Keyboard accessibility", () => {
  // The note marker is a verse's one keyboard stop for its notes.
  test("verse footnote indicator activates on Enter", async ({ page }) => {
    // John 1 has footnotes in the Portuguese Difusora Bíblica translation
    await page.goto("/jo/1")
    await page.locator("verse").first().waitFor({ timeout: 15_000 })

    const indicator = page.locator(".footnoteIndicator").first()
    await expect(indicator).toHaveCount(1)

    await indicator.focus()
    await indicator.press("Enter")
    await expect(page.locator("footnotes-list")).toBeVisible({
      timeout: 5_000,
    })
  })

  test("verse footnote indicator activates on Space", async ({ page }) => {
    await page.goto("/jo/1")
    await page.locator("verse").first().waitFor({ timeout: 15_000 })

    const indicator = page.locator(".footnoteIndicator").first()
    const count = await indicator.count()
    if (count === 0) {
      test.skip()
      return
    }

    await indicator.focus()
    await indicator.press("Space")
    await expect(page.locator("footnotes-list")).toBeVisible({
      timeout: 5_000,
    })
  })
})

test.describe("Onboarding", () => {
  test.describe("first visit", () => {
    test.use({ skipOnboarding: false })

    test("a shared passage opens to the verse, with a toast offering the tour", async ({
      page,
    }) => {
      await page.goto("/jo/1")

      const toast = page.locator("mat-snack-bar-container")
      await expect(toast).toContainText("É a primeira vez aqui?", {
        timeout: 15_000,
      })
      await expect(page.locator("onboarding")).toHaveCount(0)

      await toast.getByRole("button", { name: "Ver" }).click()
      await expect(page.locator("onboarding")).toBeVisible()
    })

    test("greets a first-time visitor and remembers being dismissed", async ({
      page,
    }) => {
      await page.goto("/")

      const wizard = page.locator("onboarding")
      await expect(wizard).toBeVisible({ timeout: 15_000 })
      await expect(wizard).toContainText("Bem-vindo")

      await wizard.getByRole("button", { name: "Seguinte" }).click()
      await expect(wizard).toContainText("Escolher um livro")

      await wizard.getByRole("button", { name: "Fechar" }).click()
      await expect(wizard).toHaveCount(0)
      expect(
        await page.evaluate(() => localStorage.getItem("onboardingSeen")),
      ).toBe("true")
    })
  })

  test("«Texto e aparência» in the menu opens a sheet that changes the theme at once", async ({
    page,
  }) => {
    await page.goto("/jo/1")
    await page.locator("verse").first().waitFor({ timeout: 15_000 })

    await page.locator(".menuButton").click()
    await page.getByRole("menuitem", { name: /Texto e aparência/ }).click()
    const sheet = page.locator("text-theme-sheet")
    await sheet.getByRole("radio", { name: "Escuro" }).click()
    await expect(page.locator("html")).toHaveClass(/dark-theme/)

    await page.keyboard.press("Escape")
    await expect(sheet).toHaveCount(0)
    await expect(page.locator(".menuButton")).toBeFocused()
  })

  test("can be reopened from the header menu and ends on install instructions", async ({
    page,
  }) => {
    await page.goto("/jo/1")
    await page.locator("verse").first().waitFor({ timeout: 15_000 })

    await page.locator(".menuButton").click()
    await page.getByRole("menuitem", { name: "Como usar a app" }).click()

    const wizard = page.locator("onboarding")
    await expect(wizard).toBeVisible({ timeout: 5_000 })

    // Jump to the last step via its dot.
    await wizard.locator(".dot").last().click()
    await expect(wizard).toContainText("Instalar a aplicação")
    await expect(wizard.locator(".platforms button")).toHaveCount(3)

    await wizard.getByRole("button", { name: "Começar a ler" }).click()
    await expect(wizard).toHaveCount(0)
  })
})

test.describe("Link previews", () => {
  // Messaging apps blow any image 300px or wider up into a full-width banner;
  // a small square one is shown as a thumbnail beside the text. They only
  // fetch it from the absolute production URL.
  test("advertises a small square thumbnail that the app actually ships", async ({
    page,
  }) => {
    await page.goto("/jo/1")

    const content = (selector: string) =>
      page.locator(selector).getAttribute("content")

    const image = await content('meta[property="og:image"]')
    expect(image).toMatch(/^https:\/\/biblia\.capuchinhos\.org\/imgs\/.+\.png$/)
    expect(await content('meta[name="twitter:image"]')).toBe(image)
    expect(await content('meta[name="twitter:card"]')).toBe("summary")

    const size = await page.evaluate(
      async (src) => {
        const img = new Image()
        img.src = src
        await img.decode()
        return { width: img.naturalWidth, height: img.naturalHeight }
      },
      new URL(image ?? "").pathname,
    )

    expect(size).toEqual({
      width: Number(await content('meta[property="og:image:width"]')),
      height: Number(await content('meta[property="og:image:height"]')),
    })
    expect(size.width).toBe(size.height)
    expect(size.width).toBeGreaterThanOrEqual(200)
    expect(size.width).toBeLessThan(300)
  })
})

test.describe("Theme before the bundle", () => {
  const cases: [os: "light" | "dark", stored: string | null, dark: boolean][] =
    [
      ["dark", null, true],
      ["dark", "system", true],
      ["light", "dark", true],
      ["light", null, false],
      ["light", "system", false],
      ["dark", "light", false],
    ]

  for (const [os, stored, dark] of cases) {
    test(`device ${os}, stored ${stored}: ${dark ? "dark" : "light"} with no JS bundle`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: os })
      await page.addInitScript((theme) => {
        if (theme) localStorage.setItem("theme", theme)
      }, stored)
      // With every .js file blocked, only the inline script can set the theme,
      // so this is what the first frame looks like before the bundle arrives.
      await page.route("**/*.js", (route) => route.abort())

      await page.goto("/gn/1")

      await expect(page.locator("body")).toHaveCSS(
        "background-color",
        dark ? "rgb(25, 21, 18)" : "rgb(255, 251, 247)",
      )
    })
  }

  test("unreadable storage follows the device", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" })
    await page.addInitScript(() =>
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new Error("blocked")
        },
      }),
    )
    await page.route("**/*.js", (route) => route.abort())

    await page.goto("/gn/1")

    await expect(page.locator("html")).toHaveClass(/dark-theme/)
  })

  test("the bundle does not take dark away again on a stored system theme", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" })
    await page.addInitScript(() => {
      localStorage.setItem("theme", "system")
      const before: (string | null)[] = []
      Object.assign(window, { classesBefore: before })
      new MutationObserver((records) => {
        for (const record of records) {
          if (record.target === document.documentElement)
            before.push(record.oldValue)
        }
      }).observe(document, {
        subtree: true,
        attributeFilter: ["class"],
        attributeOldValue: true,
      })
    })

    await page.goto("/gn/1")
    await page.locator("verse").first().waitFor({ timeout: 15_000 })

    const before = await page.evaluate(
      () => (window as unknown as { classesBefore: string[] }).classesBefore,
    )
    // The first change is the inline script adding it; any class list after
    // that without it means the page went back to light for a moment.
    expect(before.slice(1).every((c) => c.includes("dark-theme"))).toBe(true)
    await expect(page.locator("html")).toHaveClass(/dark-theme/)
  })
})
