/** The document was loaded again, by the reader or the system, not opened afresh. */
export function pageReloaded(): boolean {
  if (typeof performance === "undefined") return false
  const [entry] = performance.getEntriesByType?.("navigation") ?? []
  const type = (entry as PerformanceNavigationTiming | undefined)?.type
  return type === "reload" || type === "back_forward"
}
