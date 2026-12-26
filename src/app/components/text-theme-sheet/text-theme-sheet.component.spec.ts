import { signal, type WritableSignal } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import {
  MAT_BOTTOM_SHEET_DATA,
  MatBottomSheet,
  MatBottomSheetRef,
} from "@angular/material/bottom-sheet"
import { page } from "vitest/browser"
import type { TextSize } from "../../directives/unified-gesture.directive"
import { ReadingStyleService } from "../../services/reading-style.service"
import { TextAlignService } from "../../services/text-align.service"
import { forceColors, systemColor } from "../../testing/forced-colors"
import { cssColor, expectSelected, inLook } from "../../testing/selected-state"
import {
  TextThemeSheetComponent,
  type TextThemeSheetData,
} from "./text-theme-sheet.component"

describe("TextThemeSheetComponent", () => {
  /**
   * `dark` is set after the sheet is built: ThemeService's constructor
   * applies the saved theme and would take the class away.
   */
  const create = (dark = false, align?: Partial<TextAlignService>) => {
    const data: TextThemeSheetData = {
      viewMode: signal<"scrolling" | "paged" | null>("scrolling"),
      alignment: true,
      textSize: signal(null),
      toggleViewMode: vi.fn(),
      decreaseFontSize: vi.fn(),
      increaseFontSize: vi.fn(),
    }
    TestBed.configureTestingModule({
      imports: [TextThemeSheetComponent],
      providers: [
        ...(align ? [{ provide: TextAlignService, useValue: align }] : []),
        { provide: MAT_BOTTOM_SHEET_DATA, useValue: data },
        { provide: MatBottomSheetRef, useValue: { dismiss: vi.fn() } },
      ],
    })
    const fixture = TestBed.createComponent(TextThemeSheetComponent, {
      inferTagName: true,
    })
    if (dark) document.documentElement.classList.add("dark-theme")
    fixture.detectChanges()
    if (dark) expect(document.documentElement.classList).toContain("dark-theme")
    return fixture.nativeElement as HTMLElement
  }

  afterEach(() => document.documentElement.classList.remove("dark-theme"))

  it("follows the default alignment as the window resizes", async () => {
    let ragged = false
    const align = {
      get ragged() {
        return ragged
      },
    }
    const host = create(false, align)
    const chosen = () =>
      host.querySelector(
        '[aria-label="Alinhamento"] .mat-button-toggle-checked',
      )?.textContent
    expect(chosen()).toContain("Justificado")

    ragged = true
    window.dispatchEvent(new Event("resize"))
    await vi.waitFor(() => expect(chosen()).toContain("À esquerda"))
  })

  // Peach, from the Material palette, was one of the site's four "selected".
  it("fills the chosen choice with the accent on the website, in both themes", () => {
    const host = create(true)
    const chosen = host.querySelector(
      "mat-button-toggle.mat-button-toggle-checked",
    ) as HTMLElement
    const label = (toggle: Element) =>
      toggle.querySelector(".mat-button-toggle-label-content") as HTMLElement

    expectSelected(chosen, "var(--card-background)", label(chosen))
    const other = host.querySelector(
      "mat-button-toggle:not(.mat-button-toggle-checked)",
    ) as HTMLElement
    expect(getComputedStyle(label(other)).color).toBe(
      cssColor("var(--text-color)"),
    )
    const button = chosen.querySelector("button") as HTMLElement
    button.focus({ focusVisible: true } as FocusOptions)
    expect(getComputedStyle(button).outlineColor).toBe("rgb(250, 235, 215)")
    expect(getComputedStyle(button).outlineOffset).toBe("-3px")
  })

  // Material's mark, a thick border, was cut to a grey wedge by the corners.
  it("fills the chosen choice with the system's selection in forced colours", async () => {
    const chosen = create().querySelector(
      ".mat-button-toggle-checked",
    ) as HTMLElement
    const style = (selector: string) =>
      getComputedStyle(chosen.querySelector(selector) as Element)
    await forceColors(true)
    try {
      const button = style(".mat-button-toggle-button")
      expect(button.backgroundColor).toBe(systemColor("Highlight"))
      expect(style(".mat-button-toggle-label-content").color).toBe(
        systemColor("HighlightText"),
      )
      expect(style(".mat-button-toggle-focus-overlay").display).toBe("none")
    } finally {
      await forceColors(false)
    }
  })

  it("keeps the apps' brown label on their own fill", () => {
    const chosen = create(true).querySelector(
      "mat-button-toggle.mat-button-toggle-checked",
    ) as HTMLElement

    inLook({ dark: true, native: true }, () => {
      expect(getComputedStyle(chosen).backgroundColor).not.toBe(
        "rgb(84, 61, 39)",
      )
      expect(getComputedStyle(chosen).boxShadow).toBe("none")
      expect(
        getComputedStyle(
          chosen.querySelector(".mat-button-toggle-label-content") as Element,
        ).color,
      ).toBe("rgb(84, 61, 39)")
    })
  })

  // The Material theme's brown (which specs don't load, so it is set here)
  // was lost on the dark sheet: the unchosen choices and the ✕ barely showed.
  it("draws the unchosen choices and the ✕ in the text's colour", () => {
    document.documentElement.style.setProperty(
      "--mat-button-toggle-text-color",
      "#543d27",
    )
    document.documentElement.style.setProperty(
      "--mat-icon-button-icon-color",
      "#543d27",
    )
    try {
      const host = create(true)
      const style = getComputedStyle(host)
      const text = style.getPropertyValue("--text-color").trim()

      expect(
        style.getPropertyValue("--mat-button-toggle-text-color").trim(),
      ).toBe(text)
      expect(
        style.getPropertyValue("--mat-icon-button-icon-color").trim(),
      ).toBe(text)
    } finally {
      document.documentElement.style.removeProperty(
        "--mat-button-toggle-text-color",
      )
      document.documentElement.style.removeProperty(
        "--mat-icon-button-icon-color",
      )
    }
  })

  it("sets the typeface and the spacing", () => {
    const root = document.documentElement
    const host = create()
    const style = TestBed.inject(ReadingStyleService)
    const choose = (name: string) =>
      Array.from(host.querySelectorAll<HTMLElement>("mat-button-toggle button"))
        .find((b) => b.textContent?.trim().endsWith(name))
        ?.click()
    try {
      choose("OpenDyslexic")
      choose("Amplo")

      expect(style.font()).toBe("opendyslexic")
      expect(style.spacing()).toBe("wide")
      expect(root.classList).toContain("font-opendyslexic")
    } finally {
      style.setFont("literata")
      style.setSpacing("normal")
    }
  })

  // As the apps' menus have them.
  it("offers the choices in the apps' order, an icon to each", () => {
    const host = create()
    ;(
      TestBed.inject<TextThemeSheetData>(MAT_BOTTOM_SHEET_DATA)
        .textSize as WritableSignal<TextSize | null>
    ).set({ percent: 100, min: 50, max: 200 } as TextSize)
    TestBed.tick()
    const texts = (selector: string) =>
      Array.from(host.querySelectorAll(selector), (e) => e.textContent?.trim())

    expect(
      Array.from(host.querySelectorAll(".choice > [aria-label]"), (e) =>
        e.getAttribute("aria-label"),
      ),
    ).toEqual([
      "Tamanho do texto",
      "Tema",
      "Leitura",
      "Alinhamento",
      "Tipo de letra",
      "Espaçamento",
    ])
    expect(texts('[aria-label="Leitura"] mat-button-toggle')).toEqual([
      expect.stringContaining("Página a página"),
      expect.stringContaining("Texto contínuo"),
    ])
    // Every choice has its icon, or its typeface's "Aa".
    expect(
      host.querySelectorAll("mat-button-toggle :is(mat-icon, .sample)").length,
    ).toBe(host.querySelectorAll("mat-button-toggle").length)
    const family = (name: string) =>
      getComputedStyle(host.querySelector(`.in-${name}`) as Element).fontFamily
    expect(family("literata")).toContain("Literata")
    expect(family("atkinson")).toContain("Atkinson")
    expect(family("opendyslexic")).toContain("OpenDyslexic")
  })

  // The sheet hid the text whose size it changes.
  it("leaves a phone's text in view above it", async () => {
    await page.viewport(375, 812)
    try {
      const host = create()
      ;(
        TestBed.inject<TextThemeSheetData>(MAT_BOTTOM_SHEET_DATA)
          .textSize as WritableSignal<TextSize | null>
      ).set({ percent: 100, min: 50, max: 200, canReset: false })
      TestBed.tick()

      expect(host.querySelector(".size-row")).not.toBeNull()
      expect((host.firstElementChild as HTMLElement).offsetHeight).toBeLessThan(
        812 * 0.6,
      )
    } finally {
      await page.viewport(800, 600)
    }
  })

  // The whole sheet scrolled: its bar ran into the round corner, and the ✕ left.
  it("scrolls the choices, not the title, in a short window", async () => {
    await page.viewport(800, 400)
    create()
    const sheet = TestBed.inject(MatBottomSheet)
    try {
      sheet.open(TextThemeSheetComponent, {
        data: {
          ...TestBed.inject<TextThemeSheetData>(MAT_BOTTOM_SHEET_DATA),
          textSize: signal({
            percent: 100,
            min: 50,
            max: 200,
            canReset: false,
          }),
        },
      })
      TestBed.tick()

      const container = document.querySelector(
        ".mat-bottom-sheet-container",
      ) as HTMLElement
      expect(container.scrollHeight).toBe(container.clientHeight)
      expect(container.offsetHeight).toBeLessThanOrEqual(400 - 56)
      const choices = container.querySelector(".choices") as HTMLElement
      expect(choices.scrollHeight).toBeGreaterThan(choices.clientHeight)
      expect(choices.querySelector("h2, .close-button")).toBeNull()
    } finally {
      sheet.dismiss()
      await page.viewport(800, 600)
    }
  })

  describe("the alignment choice", () => {
    // With no choice made, two columns of pages are left-aligned where one
    // wide column is justified: the sheet shows what is on screen.
    it("follows the view switched in the sheet", async () => {
      localStorage.removeItem("raggedText")
      await page.viewport(1280, 720)
      const pages = document.createElement("div")
      pages.className = "paged-view"
      try {
        const host = create()
        const pressed = () =>
          host
            .querySelector(
              '[aria-label="Alinhamento"] [aria-pressed="true"], [aria-label="Alinhamento"] [aria-checked="true"]',
            )
            ?.textContent?.trim()
        const data = TestBed.inject<TextThemeSheetData>(MAT_BOTTOM_SHEET_DATA)
        vi.mocked(data.toggleViewMode).mockImplementation(() => {
          document.body.append(pages)
          ;(data.viewMode as WritableSignal<"scrolling" | "paged">).set("paged")
        })
        await vi.waitFor(() => expect(pressed()).toContain("Justificado"))

        Array.from(host.querySelectorAll<HTMLElement>("button"))
          .find((b) => b.textContent?.includes("Página a página"))
          ?.click()

        await vi.waitFor(() => expect(pressed()).toContain("À esquerda"))
      } finally {
        pages.remove()
        await page.viewport(800, 600)
      }
    })

    it("sets the text ragged or justified, and leaves the current choice alone", () => {
      const align = { ragged: false, toggle: vi.fn() }
      align.toggle.mockImplementation(() => {
        align.ragged = !align.ragged
      })
      const host = create(false, align)
      const choose = (name: string) => {
        const button = Array.from(
          host.querySelectorAll<HTMLElement>("mat-button-toggle button"),
        ).find((b) => b.textContent?.includes(name)) as HTMLElement
        button.click()
      }

      choose("Justificado")
      expect(align.toggle).not.toHaveBeenCalled()

      choose("À esquerda")
      expect(align.toggle).toHaveBeenCalledTimes(1)
      expect(align.ragged).toBe(true)

      choose("À esquerda")
      expect(align.toggle).toHaveBeenCalledTimes(1)

      choose("Justificado")
      expect(align.toggle).toHaveBeenCalledTimes(2)
      expect(align.ragged).toBe(false)
    })
  })
})
