/**
 * Whether a scroll key pressed on `target` is the reader's text's: with
 * nothing focused, or on a button around the text (the header's, ‹ ›), where
 * closing a menu or picker leaves focus. Space there is still the button's,
 * but not on a tab of the study panel, which a click leaves focused and Space
 * would only choose again.
 */
export function scrollsTheText(
  target: EventTarget | null,
  key: string,
): boolean {
  if (!(target instanceof Element)) return false
  if (target === target.ownerDocument.body) return true
  if (target.closest('.study-panel [role="tab"]')) return true
  return key !== " " && !!target.closest("header, .floating-nav-button")
}
