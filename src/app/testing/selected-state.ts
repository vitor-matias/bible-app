import { contrastRatio } from "./contrast"

/** The theme and the shell the styles see. */
export function look({ dark = false, native = false } = {}): void {
  document.documentElement.classList.toggle("dark-theme", dark)
  document.body.classList.toggle("native-chrome", native)
}

/** `value` as the current look computes it. */
export function cssColor(value: string): string {
  const probe = document.createElement("span")
  probe.style.color = value
  document.body.append(probe)
  const color = getComputedStyle(probe).color
  probe.remove()
  return color
}

/** Runs `check` in one look, and puts the page's own back. */
export function inLook(
  options: { dark?: boolean; native?: boolean },
  check: () => void,
): void {
  const root = document.documentElement.classList
  const before = {
    dark: root.contains("dark-theme"),
    native: document.body.classList.contains("native-chrome"),
  }
  look(options)
  try {
    check()
  } finally {
    look(before)
  }
}

/** The site's fill and its text: brown on cream, and the reverse in the dark. */
export const accent = (dark: boolean) =>
  dark
    ? { fill: "rgb(84, 61, 39)", text: "rgb(250, 235, 215)" }
    : { fill: "rgb(246, 223, 187)", text: "rgb(84, 61, 39)" }

/**
 * The website's selected state and buttons, in both themes: the accent, and a
 * ring that reaches 3:1 against the surface `behind`.
 */
export function expectSelected(
  item: HTMLElement,
  behind: string,
  label: HTMLElement = item,
): void {
  // Material's buttons and the result cards ease their colours and shadows.
  item.style.transition = "none"
  label.style.transition = "none"
  for (const dark of [false, true]) {
    inLook({ dark }, () => {
      const { backgroundColor, boxShadow } = getComputedStyle(item)
      const { color } = getComputedStyle(label)
      expect(backgroundColor).toBe(accent(dark).fill)
      expect(color).toBe(accent(dark).text)
      expect(contrastRatio(color, backgroundColor)).toBeGreaterThanOrEqual(4.5)
      expect(boxShadow).toContain("inset")
      const ring = cssColor("var(--control-border)")
      expect(boxShadow).toContain(ring)
      expect(contrastRatio(ring, cssColor(behind))).toBeGreaterThanOrEqual(3)
    })
  }
}

/**
 * The 36px outline styles.css draws inside a brown bar's icon button: seen in
 * sunlight, 4.5:1 on the brown, round a faint tint the icon still reads on.
 */
export function expectOutlined(button: Element | null): void {
  const ring = getComputedStyle(button as Element, "::after")
  expect(ring.borderTopWidth).toBe("1px")
  expect(ring.borderTopStyle).toBe("solid")
  expect([ring.width, ring.height]).toEqual(["36px", "36px"])
  expectBarRing(ring)
}

/** A button on a brown bar: its ring and its tint, as the pill's. */
export function expectBarRing(style: CSSStyleDeclaration): void {
  const brown = "rgb(84, 61, 39)"
  expect(
    contrastRatio(style.borderTopColor, brown, brown),
  ).toBeGreaterThanOrEqual(4.5)
  expect(style.backgroundColor).toBe("rgba(250, 235, 215, 0.12)")
  expect(
    contrastRatio("rgb(250, 235, 215)", style.backgroundColor, brown),
  ).toBeGreaterThanOrEqual(4.5)
}
