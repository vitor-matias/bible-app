/** The header's optional buttons, most important first; the menu button is always there. */
export const HEADER_BUTTONS = ["search", "listen", "podcast"] as const
export type HeaderButton = (typeof HEADER_BUTTONS)[number]

/** A button is 48 px wide, 4 px from the next; 8 px from the window's edge. */
const BUTTON_STEP = 52
const EDGE = 8
/** A narrower window is a phone's: search only, whatever the title's length
 *  (owner); the title is padded clear of it (header.component.css). */
const WIDE = 600

/**
 * The buttons that fit: the title is centred, so what is free on one side is
 * half of what it leaves. The title keeps its room first; the least important
 * button (the last of `available`) is the first to go to the menu. Below
 * `WIDE`, only the first has a place.
 */
export function shownHeaderButtons(
  toolbarWidth: number,
  titleWidth: number,
  available: readonly HeaderButton[],
): ReadonlySet<HeaderButton> {
  const free = (toolbarWidth - titleWidth) / 2 - EDGE
  const room = Math.max(0, Math.floor(free / BUTTON_STEP))
  const phone = toolbarWidth > 0 && toolbarWidth < WIDE
  return new Set(available.slice(0, phone ? 1 : room))
}
