// Runs before every spec file. Jasmine removed each spyOn and gave each fakeAsync
// spec its own clock; Vitest does neither, so a spec's spies, stubbed globals
// and fake timers would otherwise leak into the next one.
afterEach(() => {
  // Spies first: one made while the clock was faked has the fake as its
  // original, and restoring it after the real clock is back would put it back.
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  // The player keeps its speed for next time: not into the next spec.
  localStorage.removeItem("audioRate")
  // Nor the chapter left playing, which the next reader would bring back.
  localStorage.removeItem("audioLast")
  // Nor the sticky switch some specs turn on.
  localStorage.removeItem("audioSticky")
  localStorage.removeItem("audioClosedInPages")
  // Nor the card or mini player last chosen, which the next opening takes.
  localStorage.removeItem("audioCollapsed")
})
