/**
 * The pointers a page has, any of them and not only the primary: a tablet with
 * a mouse, or a laptop with a touch screen, takes both.
 */
export function pointers(view: Window | null): {
  mouse: boolean
  touch: boolean
} {
  const has = (query: string) => !!view?.matchMedia?.(query).matches
  return {
    mouse: has("(any-pointer: fine)"),
    touch: has("(any-pointer: coarse)"),
  }
}

/** A hint that opens «Toque …» says «Clique …» to a mouse and no touch. */
export function clickIfMouse(
  hint: string,
  view: Window | null = typeof window === "undefined" ? null : window,
): string {
  const { mouse, touch } = pointers(view)
  return mouse && !touch ? hint.replace(/^Toque\b/, "Clique") : hint
}
