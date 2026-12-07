/**
 * The player docked to the right edge when the viewport is wider than tall
 * (docs/audio-player.md, "Landscape"): as the Android app's side panel, the
 * strip (tucked) and the card (open). Its geometry is styles.css's; here, how
 * much of the text's room it takes.
 */
export const SIDE_STRIP = 80
export const SIDE_CARD = 300
/** Air kept between the text's margin and the player. */
const AIR = 8
/** The card is at most this share of a narrow screen. */
const CARD_SHARE = 0.4

/** The player's width beside the text, as styles.css draws it. */
export function sideWidth(collapsed: boolean, viewport: number): number {
  return collapsed ? SIDE_STRIP : Math.min(SIDE_CARD, viewport * CARD_SHARE)
}

/**
 * The room the text gives up for a player [width] wide: none where the reader's
 * own right margin already holds it (the text mustn't even flinch), else all of
 * it: the text's boxes are shares of the room, so shaving only part of it would
 * move the columns anyway. `margin` null: no text to protect.
 */
export function sideRoom(width: number, margin: number | null): number {
  return margin === null || margin >= width + AIR ? 0 : width
}

/** The reader's text box (paged view or scrolling column), if it is on screen. */
export function textBox(scroller: Element | null): HTMLElement | null {
  return (
    scroller?.querySelector<HTMLElement>(".paged-view-container, .bookBlock") ??
    null
  )
}

/**
 * The room the reader leaves right of its text (to the scroller's edge,
 * a column's own padding included), measured as it lays out now: call it with
 * no room given to the player.
 */
export function textMargin(scroller: Element, box: HTMLElement): number {
  const column = box.querySelector(".chapterBlock")
  const padding = column
    ? Number.parseFloat(getComputedStyle(column).paddingRight) || 0
    : 0
  return (
    scroller.getBoundingClientRect().right -
    box.getBoundingClientRect().right +
    padding
  )
}
