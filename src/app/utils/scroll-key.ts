/**
 * Whether a scroll key pressed on `target` is the reader's text's: with
 * nothing focused, or on a button around the text (the header's, ‹ ›), where
 * closing a menu or picker leaves focus. Space there is still the button's.
 */
export function scrollsTheText(
  target: EventTarget | null,
  key: string,
): boolean {
  if (!(target instanceof Element)) return false
  if (target === target.ownerDocument.body) return true
  return key !== " " && !!target.closest("header, .floating-nav-button")
}
