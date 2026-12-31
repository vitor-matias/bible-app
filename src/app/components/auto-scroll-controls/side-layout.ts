/**
 * The player docked to the right edge when the viewport is wider than tall
 * (docs/audio-player.md, "Landscape"): as the Android app's side panel, the
 * strip (tucked) and the card (open). Its geometry is styles.css's; here, how
 * much of the text's room it takes.
 */
export const SIDE_STRIP = 80
export const SIDE_CARD = 300
/**
 * Air kept between the text and the player: the strip slips into the margin
 * with a little; the open card gets more (owner: "a bit more room").
 */
const STRIP_AIR = 8
const CARD_AIR = 32
const airFor = (width: number): number =>
  width > SIDE_STRIP ? CARD_AIR : STRIP_AIR
/** The card is at most this share of a narrow screen. */
const CARD_SHARE = 0.4

/** The player's width beside the text, as styles.css draws it. */
export function sideWidth(collapsed: boolean, viewport: number): number {
  return collapsed ? SIDE_STRIP : Math.min(SIDE_CARD, viewport * CARD_SHARE)
}

/** The text keeps at least this much of its left side (the reader's usual side margin). */
const LEFT_FLOOR = 24

export interface SidePlan {
  /** Room the text gives up (it reflows narrower): 0 unless nothing else clears the player. */
  room: number
  /** How far the text, unchanged, moves left (px). */
  shift: number
}

/**
 * What the text does for a player [width] wide (owner: a comfortable measure; the player only
 * tilts the text left): nothing where its own right margin holds the player and a gap; else it
 * moves left, as it is, by what the player needs, while that leaves LEFT_FLOOR on its left; only
 * where even that cannot clear it does the text reflow, yielding the whole width (its boxes are
 * shares of the room, so a part would move the columns anyway). `margins` null: no text to protect.
 */
export function sidePlan(
  width: number,
  margins: { left: number; right: number } | null,
): SidePlan {
  if (!margins) return { room: 0, shift: 0 }
  // The card's wider air, unless that alone would make the text reflow (owner: never reflow for it).
  for (const air of [airFor(width), STRIP_AIR]) {
    if (margins.right >= width + air) return { room: 0, shift: 0 }
    const shift = width + air - margins.right
    if (shift <= margins.left - LEFT_FLOOR) return { room: 0, shift }
  }
  return { room: width, shift: 0 }
}

/** The reader's text box (paged view or scrolling column), or the +365 page's container, if on screen. */
export function textBox(scroller: Element | null): HTMLElement | null {
  return (
    scroller?.querySelector<HTMLElement>(
      ".paged-view-container, .bookBlock, .mais365",
    ) ?? null
  )
}

/** What carries the shift: the text's wrapper (the box itself in the paged view). */
export function movable(box: HTMLElement): HTMLElement {
  return box.closest<HTMLElement>("[role=main]") ?? box
}

/**
 * The room the reader leaves either side of its text (to the scroller's edges, a column's own
 * padding included), as it lays out without the shift: call it with no room given to the player.
 */
export function textMargins(
  scroller: Element,
  box: HTMLElement,
): { left: number; right: number } {
  // The +365 page's own padding is its column's.
  const column = box.matches(".mais365")
    ? box
    : box.querySelector(".chapterBlock")
  const padding = column ? getComputedStyle(column) : null
  // The shift, applied or in its 200 ms transition, is no part of the layout: read the box
  // unshifted (not by subtracting the computed `translate`, which a browser may report at the
  // transition's end while the rect is mid-way), then put it back without animating.
  const mover = movable(box)
  const { translate, transition } = mover.style
  mover.style.transition = "none"
  mover.style.translate = "none"
  const edges = scroller.getBoundingClientRect()
  const text = box.getBoundingClientRect()
  mover.style.translate = translate
  void getComputedStyle(mover).translate
  mover.style.transition = transition
  return {
    left:
      text.left -
      edges.left +
      (Number.parseFloat(padding?.paddingLeft ?? "") || 0),
    right:
      edges.right -
      text.right +
      (Number.parseFloat(padding?.paddingRight ?? "") || 0),
  }
}
