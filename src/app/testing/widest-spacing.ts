/** The text's line height in em, and the space between its letters, at the
 *  reader's widest spacing. */
export function widestSpacing(text: Element): {
  leading: number
  tracking: number
} {
  const root = document.documentElement.style
  root.setProperty("--reading-leading", "1.3")
  root.setProperty("--reading-tracking", "0.08em")
  try {
    const { fontSize, letterSpacing, lineHeight } = getComputedStyle(text)
    const em = Number.parseFloat(fontSize)
    return {
      leading: Number.parseFloat(lineHeight) / em,
      tracking: Number.parseFloat(letterSpacing) / em,
    }
  } finally {
    root.removeProperty("--reading-leading")
    root.removeProperty("--reading-tracking")
  }
}
