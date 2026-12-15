import { PLATFORM_ID } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { createSpyObj, type SpyObj } from "../testing/spy-obj"
import { NativeChromeService } from "./native-chrome.service"
import { PreferencesService } from "./preferences.service"
import {
  STUDY_CHUNK,
  STUDY_MODE_MIN_WIDTH,
  StudyModeService,
} from "./study-mode.service"
import { ToastService } from "./toast.service"

function configure(
  width: number,
  stored: boolean,
  {
    platformId = "browser",
    app = false,
    keys = true,
    chunk = () => Promise.resolve(),
  } = {},
): {
  service: StudyModeService
  toast: SpyObj<ToastService>
  preferences: SpyObj<PreferencesService>
  /** Flips the window across the threshold, as the media query would. */
  setWide: (wide: boolean) => void
} {
  const preferences = createSpyObj<PreferencesService>("PreferencesService", [
    "getStudyMode",
    "setStudyMode",
    "getStudyShortcuts",
    "setStudyShortcuts",
  ])
  preferences.getStudyMode.mockReturnValue(stored)
  preferences.getStudyShortcuts.mockReturnValue(keys)
  const toast = createSpyObj<ToastService>("ToastService", ["show"])

  TestBed.configureTestingModule({
    providers: [
      { provide: PreferencesService, useValue: preferences },
      { provide: ToastService, useValue: toast },
      { provide: STUDY_CHUNK, useValue: chunk },
      { provide: PLATFORM_ID, useValue: platformId },
      { provide: NativeChromeService, useValue: { enabled: app } },
    ],
  })

  const listeners: (() => void)[] = []
  const query = {
    matches: width >= STUDY_MODE_MIN_WIDTH,
    addEventListener: (_: string, handler: () => void) =>
      listeners.push(handler),
    removeEventListener: () => {},
  }
  vi.spyOn(window, "matchMedia").mockReturnValue(
    query as unknown as MediaQueryList,
  )

  const service = TestBed.inject(StudyModeService)
  // The first measure is after the first render; the specs run it by hand.
  service.refreshAvailability()
  const setWide = (wide: boolean) => {
    query.matches = wide
    for (const handler of listeners) handler()
  }
  return { service, toast, preferences, setWide }
}

describe("StudyModeService", () => {
  afterEach(() => {
    TestBed.resetTestingModule()
  })

  // The minimum is inclusive: 1024 is a laptop, not an edge case.
  it("offers study mode at the minimum supported width", () => {
    const { service } = configure(STUDY_MODE_MIN_WIDTH, false)
    expect(service.available()).toBe(true)
  })

  it("does not offer it one pixel below that width", () => {
    const { service } = configure(STUDY_MODE_MIN_WIDTH - 1, false)
    expect(service.available()).toBe(false)
  })

  it("is active only when it is asked for and the window is wide enough", () => {
    expect(configure(1400, true).service.active()).toBe(true)
    TestBed.resetTestingModule()
    expect(configure(1400, false).service.active()).toBe(false)
    TestBed.resetTestingModule()
    expect(configure(800, true).service.active()).toBe(false)
  })

  describe("its chunk", () => {
    /** A chunk that arrives, or fails, when the spec says. */
    function pending() {
      let arrive = () => {}
      let fail = () => {}
      const chunk = vi.fn(
        () =>
          new Promise<void>((resolve, reject) => {
            arrive = resolve
            fail = () => reject(new Error("Failed to fetch"))
          }),
      )
      return { chunk, arrive: () => arrive(), fail: () => fail() }
    }
    const settle = async () => {
      TestBed.tick()
      await vi.waitFor(() => Promise.resolve())
      await Promise.resolve()
      TestBed.tick()
    }

    // An empty page for a second on a slow link, and for good offline.
    it("is not shown until it has arrived, and is then", async () => {
      const { chunk, arrive } = pending()
      const { service } = configure(1400, true, { chunk })

      await settle()
      expect(service.active()).toBe(true)
      expect(service.shown()).toBe(false)

      arrive()
      await settle()
      expect(service.shown()).toBe(true)
    })

    it("is fetched only for a reader who asked for study mode, and only once", async () => {
      const { chunk } = pending()
      const { service, setWide } = configure(1400, false, { chunk })
      await settle()
      expect(chunk).not.toHaveBeenCalled()

      service.setEnabled(true)
      await settle()
      setWide(false)
      setWide(true)
      await settle()

      expect(chunk).toHaveBeenCalledTimes(1)
    })

    // Offline, or a deploy that replaced it: say so, keep the choice, ask once.
    it("failing tells the reader, keeps the choice, and is not asked for again at a resize", async () => {
      const { chunk, fail } = pending()
      const { service, toast, preferences, setWide } = configure(1400, true, {
        chunk,
      })
      await settle()

      fail()
      await settle()

      expect(toast.show).toHaveBeenCalledExactlyOnceWith(
        "Não foi possível abrir o modo de estudo",
      )
      expect(service.shown()).toBe(false)
      expect(service.enabled()).toBe(true)
      expect(preferences.setStudyMode).not.toHaveBeenCalled()
      setWide(false)
      setWide(true)
      await settle()
      expect(chunk).toHaveBeenCalledTimes(1)
    })

    it("tries again when the reader turns study mode on again", async () => {
      const { chunk, fail, arrive } = pending()
      const { service } = configure(1400, true, { chunk })
      await settle()
      fail()
      await settle()

      service.setEnabled(false)
      await settle()
      service.setEnabled(true)
      await settle()
      expect(chunk).toHaveBeenCalledTimes(2)
      arrive()
      await settle()

      expect(service.shown()).toBe(true)
    })
  })

  // Shrinking a window must not forget what the reader chose.
  it("keeps the choice while the window is too narrow, and comes back wide again", () => {
    const { service, setWide } = configure(1400, true)

    setWide(false)
    expect(service.enabled()).toBe(true)
    expect(service.active()).toBe(false)

    setWide(true)
    expect(service.active()).toBe(true)
  })

  it("remembers the choice when it is toggled", () => {
    const { service, preferences } = configure(1400, false)

    service.toggle()

    expect(service.enabled()).toBe(true)
    expect(preferences.setStudyMode).toHaveBeenCalledWith(true)
  })

  it("does not write the preference again when it has not changed", () => {
    const { service, preferences } = configure(1400, true)

    service.setEnabled(true)

    expect(preferences.setStudyMode).not.toHaveBeenCalled()
  })

  describe("the one-letter keys", () => {
    it("are on until the reader turns them off", () => {
      expect(configure(1400, false).service.shortcutsEnabled()).toBe(true)
    })

    it("start off when the reader turned them off before", () => {
      const { service } = configure(1400, false, { keys: false })

      expect(service.shortcutsEnabled()).toBe(false)
    })

    it("are kept when turned off, and only written when they change", () => {
      const { service, preferences } = configure(1400, false)

      service.setShortcutsEnabled(false)
      service.setShortcutsEnabled(false)

      expect(service.shortcutsEnabled()).toBe(false)
      expect(preferences.setStudyShortcuts).toHaveBeenCalledExactlyOnceWith(
        false,
      )
    })
  })

  // A click on a footnote marker, say: the text asks, the panel answers.
  it("passes what the text asks of the panel on to it", () => {
    const { service } = configure(1400, false)
    const asked = vi.fn()
    service.panelRequests$.subscribe(asked)

    service.showInPanel("footnotes")

    expect(asked).toHaveBeenCalledExactlyOnceWith("footnotes")
  })

  // The bar's Nota: the tab, and the caret in it.
  it("asks the panel for a tab to write in, apart from one to look at", () => {
    const { service } = configure(1400, false)
    const shown = vi.fn()
    const written = vi.fn()
    service.panelRequests$.subscribe(shown)
    service.panelFocusRequests$.subscribe(written)

    service.focusInPanel("notes")

    expect(written).toHaveBeenCalledExactlyOnceWith("notes")
    expect(shown).not.toHaveBeenCalled()
  })

  // The apps draw their own bars: #122 let study mode through there.
  it("is never available in the apps, whatever the window and the choice", () => {
    const { service, setWide } = configure(1400, true, { app: true })

    setWide(true)

    expect(service.available()).toBe(false)
    expect(service.active()).toBe(false)
  })

  // The server has no window; its HTML is the one-column reader.
  it("is never active when server-rendered", () => {
    const { service } = configure(1400, true, { platformId: "server" })

    expect(service.enabled()).toBe(false)
    expect(service.active()).toBe(false)
  })

  // Hydration: the server sent one column, so the browser's first pass must too.
  it("does not measure the window before the first render", () => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: PreferencesService,
          useValue: {
            getStudyMode: () => true,
            getStudyShortcuts: () => true,
          },
        },
        { provide: NativeChromeService, useValue: { enabled: false } },
      ],
    })
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as MediaQueryList)

    const service = TestBed.inject(StudyModeService)

    expect(service.active()).toBe(false)
  })
})
