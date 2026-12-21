import { signal } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import {
  MAT_BOTTOM_SHEET_DATA,
  MatBottomSheetRef,
} from "@angular/material/bottom-sheet"
import { TextAlignService } from "../../services/text-align.service"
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
    const fixture = TestBed.createComponent(TextThemeSheetComponent)
    if (dark) document.documentElement.classList.add("dark-theme")
    fixture.detectChanges()
    if (dark) expect(document.documentElement.classList).toContain("dark-theme")
    return fixture.nativeElement as HTMLElement
  }

  afterEach(() => document.documentElement.classList.remove("dark-theme"))

  // Chosen, its label was the dark theme's white on the toggle's cream.
  it("writes the chosen choice in brown on its cream, the others in the text's colour", () => {
    const host = create(true)
    const label = (state: string) =>
      getComputedStyle(
        host.querySelector(
          `mat-button-toggle${state} .mat-button-toggle-label-content`,
        ) as HTMLElement,
      ).color
    const probe = document.createElement("i")
    probe.style.color = "var(--text-color)"
    host.append(probe)

    expect(label(".mat-button-toggle-checked")).toBe("rgb(84, 61, 39)")
    expect(label(":not(.mat-button-toggle-checked)")).toBe(
      getComputedStyle(probe).color,
    )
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

  describe("the alignment choice", () => {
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
