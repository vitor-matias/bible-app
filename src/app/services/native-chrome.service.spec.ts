import { OverlayContainer } from "@angular/cdk/overlay"
import { DOCUMENT } from "@angular/common"
import { TestBed } from "@angular/core/testing"
import { Capacitor } from "@capacitor/core"
import type { Mock } from "vitest"
import { lastCall } from "../testing/spy-obj"
import { NATIVE_CHROME_PLUGIN } from "../tokens"
import type { PassagePickerData } from "../utils/passage-picker"
import {
  ANDROID_HIDE_DISTANCE,
  ANDROID_REVEAL_DISTANCE,
  COLLAPSE_DISTANCE,
  FLING_REVEAL_SPEED,
  NativeChromeService,
} from "./native-chrome.service"
import type {
  NativeChromeAction,
  NotesSheetState,
  PodcastChrome,
  ReaderChrome,
  SearchChrome,
} from "./native-chrome.types"

const READER: ReaderChrome = {
  mode: "reader",
  themeMode: "system",
  passageLabel: "Génesis 1",
  passageShortLabels: ["Gn 1"],
  passageAccessibilityLabel: "Génesis 1",
  chapterNavigation: true,
  canGoPrevious: true,
  canGoNext: true,
  search: true,
  viewMode: "scrolling",
  raggedText: false,
  readingFont: "literata",
  textSpacing: "normal",
  autoScrollVisible: false,
  autoScrollAvailable: true,
  listenAvailable: true,
  listening: false,
  canShare: true,
  canReport: true,
  podcastBadge: false,
  podcastUpToDate: false,
  podcastButton: true,
  bookmarkColor: null,
  bookmarkName: null,
  buildVersion: null,
  textSize: null,
}

const SEARCH: SearchChrome = { mode: "search", themeMode: "dark", query: "" }

describe("NativeChromeService", () => {
  let plugin: {
    setState: Mock
    setProgress: Mock
    setMedia: Mock
    showPicker: Mock
    showPassageHint: Mock
    showBookmarks: Mock
    updateBookmarks: Mock
    showNotes: Mock
    updateNotes: Mock
    showToast: Mock
    hideToast: Mock
    showReport: Mock
    finishReport: Mock
    showNote: Mock
    setTextSelection: Mock
    showOnboarding: Mock
    share: Mock
    copy: Mock
    syncMarks: Mock
    shareFile: Mock
    addListener: Mock
  }
  /** Tests that need more of the document add it. */
  let doc: Record<string, unknown>
  let body: HTMLElement
  let root: HTMLElement
  let overlays: HTMLElement

  beforeEach(() => {
    plugin = {
      setState: vi
        .fn()
        .mockName("setState")
        .mockResolvedValue({ top: 116, bottom: 82 }),
      setProgress: vi.fn().mockName("setProgress").mockResolvedValue(undefined),
      setMedia: vi.fn().mockName("setMedia").mockResolvedValue(undefined),
      showPicker: vi.fn().mockName("showPicker").mockResolvedValue(undefined),
      showPassageHint: vi
        .fn()
        .mockName("showPassageHint")
        .mockResolvedValue(undefined),
      showBookmarks: vi
        .fn()
        .mockName("showBookmarks")
        .mockResolvedValue(undefined),
      updateBookmarks: vi
        .fn()
        .mockName("updateBookmarks")
        .mockResolvedValue(undefined),
      showNotes: vi.fn().mockName("showNotes").mockResolvedValue(undefined),
      updateNotes: vi.fn().mockName("updateNotes").mockResolvedValue(undefined),
      showToast: vi.fn().mockName("showToast").mockResolvedValue(undefined),
      hideToast: vi.fn().mockName("hideToast").mockResolvedValue(undefined),
      showReport: vi.fn().mockName("showReport").mockResolvedValue(undefined),
      finishReport: vi
        .fn()
        .mockName("finishReport")
        .mockResolvedValue(undefined),
      showNote: vi.fn().mockName("showNote").mockResolvedValue(undefined),
      setTextSelection: vi
        .fn()
        .mockName("setTextSelection")
        .mockResolvedValue(undefined),
      showOnboarding: vi
        .fn()
        .mockName("showOnboarding")
        .mockResolvedValue(undefined),
      share: vi.fn().mockName("share").mockResolvedValue(undefined),
      copy: vi.fn().mockName("copy").mockResolvedValue({ confirmed: false }),
      syncMarks: vi.fn().mockName("syncMarks").mockResolvedValue(undefined),
      shareFile: vi
        .fn()
        .mockName("shareFile")
        .mockResolvedValue({ completed: true }),
      addListener: vi.fn().mockName("addListener").mockResolvedValue(undefined),
    }
    body = document.createElement("body")
    root = document.createElement("html")
    overlays = document.createElement("div")
    // Listeners on the document go on its <html>, which events from the
    // page inside it pass through, as they pass the real document.
    doc = {
      body,
      documentElement: root,
      addEventListener: root.addEventListener.bind(root),
      removeEventListener: root.removeEventListener.bind(root),
      // The reader's text is in the real page, which the spec's own document stands for.
      querySelector: (selector: string) => document.querySelector(selector),
    }
    TestBed.configureTestingModule({
      providers: [
        { provide: NATIVE_CHROME_PLUGIN, useValue: plugin },
        { provide: DOCUMENT, useValue: doc },
        {
          provide: OverlayContainer,
          useValue: { getContainerElement: () => overlays },
        },
      ],
    })
  })

  function create(
    platform: "ios" | "android" | "web",
    pluginAvailable = true,
  ): NativeChromeService {
    vi.spyOn(Capacitor, "getPlatform").mockReturnValue(platform)
    vi.spyOn(Capacitor, "isPluginAvailable").mockReturnValue(pluginAvailable)
    const service = TestBed.inject(NativeChromeService)
    service.init()
    return service
  }

  /** Lets MutationObserver callbacks and plugin promises run. */
  const settle = () => new Promise((resolve) => setTimeout(resolve))

  const lastState = () => lastCall(vi.mocked(plugin.setState))[0]

  function listener(event: "action" | "insets" | "palette") {
    const call = vi
      .mocked(plugin.addListener)
      .mock.calls.find((args) => args[0] === event)
    return call?.[1]
  }

  it("is enabled in the iOS app, which provides the plugin", () => {
    expect(create("ios").enabled).toBe(true)
  })

  it("is enabled in the Android app, whose shell draws Material bars", () => {
    const service = create("android")
    expect(service.enabled).toBe(true)
    expect(body.classList).toContain("native-chrome")
    expect(plugin.addListener).toHaveBeenCalledWith(
      "action",
      expect.any(Function),
    )
  })

  // An Android shell from before the native bars has no plugin: the web
  // header stays. The web never has the bars, whatever reports a plugin.
  for (const [platform, available] of [
    ["android", false],
    ["web", true],
    ["ios", false],
  ] as const) {
    it(`does nothing on ${platform} with the plugin ${
      available ? "present" : "absent"
    }`, async () => {
      vi.useFakeTimers()
      const service = create(platform, available)
      service.show(READER)
      service.hide()
      service.showPicker({} as PassagePickerData)
      service.showPassageHint()
      const stop = service.trackScroll(document.createElement("div"))
      stop()
      await vi.advanceTimersByTimeAsync(0)

      expect(service.enabled).toBe(false)
      expect(body.classList).not.toContain("native-chrome")
      expect(plugin.addListener).not.toHaveBeenCalled()
      expect(plugin.setState).not.toHaveBeenCalled()
      expect(plugin.showPicker).not.toHaveBeenCalled()
      expect(plugin.showPassageHint).not.toHaveBeenCalled()
    })
  }

  // The splash waits for this, so that no page shows before its bars.
  it("says when the first page's bars are placed", async () => {
    const service = create("ios")
    let placed = false
    service.barsPlaced.then(() => {
      placed = true
    })
    service.hide()
    await settle()
    expect(placed).toBe(false)

    service.show(READER)
    await settle()
    expect(placed).toBe(true)
    expect(root.style.getPropertyValue("--native-chrome-top")).toBe("116px")
  })

  it("has no bars to wait for on the web", async () => {
    await expect(create("web").barsPlaced).resolves.toBeUndefined()
  })

  it("marks the body so pages drop their web headers' space", () => {
    create("ios")
    expect(body.classList).toContain("native-chrome")
  })

  it("shows the page's bars", () => {
    create("ios").show(READER)
    expect(lastState()).toEqual({
      ...READER,
      inert: false,
      collapsed: false,
      scrolled: false,
      subtitle: null,
      autoScroll: null,
      podcast: null,
      pageColor: null,
    })
  })

  // Owner: one +365 player, on the reader and the plan's page. Each page
  // has its own copy, and a podcast null between them faded the iOS sheet
  // out and presented it again.
  it("hands the player from the reader to the +365 page with no gap", async () => {
    vi.useFakeTimers()
    const service = create("ios")
    const podcast = {
      caption: "+365 · Dia 1 · Génesis 2",
      context: null,
      heading: null,
      kicker: null,
      playing: true,
      buffering: false,
      canPlay: true,
      loaded: true,
      elapsed: 0,
      length: 210,
      rate: 1,
      rateAccessibilityLabel: "1 vez",
      canSlower: true,
      canFaster: true,
      inPlan: true,
      intro: false,
      previousLabel: null,
      nextLabel: null,
      canScroll: false,
      canClose: true,
      sticky: null,
      continuous: null,
      sleep: null,
      collapsed: false,
      skipBy: "time" as const,
      verses: [],
      ticks: [],
    }
    const plan = {
      mode: "page",
      themeMode: "light",
      title: "+365",
      search: false,
      player: true,
    } as const
    service.show(READER)
    service.setPodcast(podcast)
    vi.mocked(plugin.setState).mockClear()
    // The reader goes, with its player; the plan's page and its player come.
    service.releasePodcast()
    service.hide()
    service.show(plan)
    service.setPodcast({ ...podcast, elapsed: 1 })
    await vi.advanceTimersByTimeAsync(0)
    // And back.
    service.releasePodcast()
    service.hide()
    service.show(READER)
    service.setPodcast({ ...podcast, elapsed: 2 })
    await vi.advanceTimersByTimeAsync(0)
    const sent = vi.mocked(plugin.setState).mock.calls.map(([state]) => state)
    expect(sent.length).toBeGreaterThan(0)
    expect(
      sent.every((state) => state.mode !== "none" && !!state.podcast),
    ).toBe(true)
    expect(lastState()).toEqual(
      expect.objectContaining({
        mode: "reader",
        podcast: { ...podcast, elapsed: 2 },
      }),
    )
    // To a page with no player (the books): none, at once.
    service.releasePodcast()
    service.show({ ...plan, title: "Livros", player: undefined })
    expect(lastState()).toEqual(expect.objectContaining({ podcast: null }))
    // ✕ lets go at once too.
    service.show(READER)
    service.setPodcast(podcast)
    service.setPodcast(null)
    expect(lastState()).toEqual(expect.objectContaining({ podcast: null }))
    // Verses chosen put their bar where the player is; it comes back after.
    service.setPodcast(podcast)
    service.show({
      ...READER,
      selection: {
        title: "1 versículo",
        label: "1 versículo",
        colors: [],
        color: null,
      },
    })
    expect(lastState()).toEqual(expect.objectContaining({ podcast: null }))
    service.show({ ...READER, selection: null })
    expect(lastState()).toEqual(expect.objectContaining({ podcast }))
  })

  // The Android bar is the page's colour at rest and Material's container
  // colour once text scrolls under it.
  describe("text scrolled under the top bar", () => {
    let page: HTMLElement

    beforeEach(() => {
      page = document.createElement("div")
      root.appendChild(page)
    })

    afterEach(() => page.remove())

    function scrollTo(top: number): void {
      Object.defineProperty(page, "scrollTop", {
        value: top,
        configurable: true,
      })
      page.dispatchEvent(new Event("scroll"))
    }

    it("is sent to the Android bar as the page scrolls in any element", () => {
      create("android").show(READER)
      scrollTo(40)
      expect(lastState()).toEqual(expect.objectContaining({ scrolled: true }))
      scrollTo(0)
      expect(lastState()).toEqual(expect.objectContaining({ scrolled: false }))
    })

    // Under the reader's own top margin the text hasn't reached the bar yet.
    it("waits for the text to reach the bar", () => {
      create("android").show(READER)
      scrollTo(5)
      expect(lastState()).toEqual(expect.objectContaining({ scrolled: false }))
      scrollTo(9)
      expect(lastState()).toEqual(expect.objectContaining({ scrolled: true }))
    })

    it("is sent once per change, not per scroll", () => {
      create("android").show(READER)
      scrollTo(40)
      const calls = vi.mocked(plugin.setState).mock.calls.length
      scrollTo(80)
      expect(vi.mocked(plugin.setState).mock.calls.length).toBe(calls)
    })

    it("starts afresh on another kind of page", () => {
      const service = create("android")
      service.show(READER)
      scrollTo(40)
      service.show(SEARCH)
      expect(lastState()).toEqual(expect.objectContaining({ scrolled: false }))
    })

    // A list scrolling beside the reader (the book drawer's) isn't the
    // reader's text, and the text's place is its scroller's.
    it("follows the reader's own scroller, not one beside it", () => {
      const service = create("android")
      service.show(READER)
      const stop = service.trackScroll(page)
      const drawer = document.createElement("div")
      root.appendChild(drawer)
      Object.defineProperty(drawer, "scrollTop", { value: 400 })
      drawer.dispatchEvent(new Event("scroll"))
      expect(lastState()).toEqual(expect.objectContaining({ scrolled: false }))

      // The pages scroll across inside it: still the reader's place.
      scrollTo(40)
      const pages = document.createElement("div")
      page.appendChild(pages)
      pages.dispatchEvent(new Event("scroll"))
      expect(lastState()).toEqual(expect.objectContaining({ scrolled: true }))
      stop()
      drawer.remove()
    })

    it("leaves a menu's or a dialog's scrolling out, on other pages", () => {
      create("android").show(SEARCH)
      root.appendChild(overlays)
      const list = document.createElement("div")
      overlays.appendChild(list)
      Object.defineProperty(list, "scrollTop", { value: 400 })
      list.dispatchEvent(new Event("scroll"))
      expect(lastState()).toEqual(expect.objectContaining({ scrolled: false }))
      overlays.remove()
    })

    // Each push rebuilds the iOS bars: none for a colour they don't show.
    it("isn't followed in the iOS app", () => {
      create("ios").show(READER)
      const calls = vi.mocked(plugin.setState).mock.calls.length
      scrollTo(40)
      expect(vi.mocked(plugin.setState).mock.calls.length).toBe(calls)
    })
  })

  it("pads the page by the space the bars cover", async () => {
    create("ios").show(READER)
    await settle()
    expect(root.style.getPropertyValue("--native-chrome-top")).toBe("116px")
    expect(root.style.getPropertyValue("--native-chrome-bottom")).toBe("82px")

    // The search field rides up with the keyboard.
    listener("insets")({ top: 116, bottom: 380 })
    expect(root.style.getPropertyValue("--native-chrome-bottom")).toBe("380px")
  })

  // Android landscape: the player sits beside the text, so the page leaves its right clear.
  it("keeps the page clear of the player's side panel", () => {
    create("android")
    listener("insets")({ top: 88, bottom: 0, right: 360 })
    expect(root.style.getPropertyValue("--native-chrome-right")).toBe("360px")
    expect(body.classList.contains("native-chrome-side")).toBe(true)
    // Back in portrait (or on iOS, which sends none): nothing on the right.
    listener("insets")({ top: 88, bottom: 150 })
    expect(root.style.getPropertyValue("--native-chrome-right")).toBe("0px")
    expect(body.classList.contains("native-chrome-side")).toBe(false)
  })

  // Owner: a comfortable measure; the player only tilts the text left, unchanged.
  it("moves the text left for the side panel without padding the page", () => {
    const service = create("android")
    listener("insets")({ top: 88, bottom: 0, right: 20, shift: 120 })
    expect(root.style.getPropertyValue("--player-shift")).toBe("120px")
    expect(body.classList.contains("player-shift")).toBe(true)
    expect(root.style.getPropertyValue("--native-chrome-right")).toBe("20px")
    listener("insets")({ top: 88, bottom: 0, side: true })
    expect(service.playerAtSide()).toBe(true)
    listener("insets")({ top: 88, bottom: 0, right: 300 })
    expect(service.playerAtSide()).toBe(false)
    expect(root.style.getPropertyValue("--player-shift")).toBe("0px")
    expect(body.classList.contains("player-shift")).toBe(false)
    // Reflowing beside the player (not tilting, not just a system inset).
    expect(body.classList.contains("player-reflow")).toBe(true)
    listener("insets")({ top: 88, bottom: 0, right: 59 })
    expect(body.classList.contains("player-reflow")).toBe(false)
    listener("insets")({ top: 88, bottom: 0, right: 20, shift: 120 })
    expect(body.classList.contains("player-reflow")).toBe(false)
  })

  // The text reflows into the room left of the panel: the verse at the top stays at the top.
  it("keeps the verse at the top when the panel reflows the text", () => {
    create("android")
    const style = document.createElement("style")
    // Each verse grows with the panel, as wrapped lines do.
    style.textContent = `.mat-drawer-content { height: 100px; overflow: auto; position: fixed; top: 0; left: 0; width: 100px }
      verse { display: block; height: calc(40px + var(--native-chrome-right, 0px)) }`
    const reader = document.createElement("bible-reader")
    const scroller = document.createElement("div")
    scroller.className = "mat-drawer-content"
    for (let i = 0; i < 20; i++)
      scroller.appendChild(document.createElement("verse"))
    reader.appendChild(scroller)
    document.head.appendChild(style)
    document.body.appendChild(reader)
    // The spec's <html> is detached: the variable reaches the verses through the scroller.
    const setProperty = root.style.setProperty.bind(root.style)
    vi.spyOn(root.style, "setProperty").mockImplementation((name, value) => {
      scroller.style.setProperty(name, value)
      setProperty(name, value)
    })
    scroller.scrollTop = 80 // the third verse at the top
    listener("insets")({ top: 0, bottom: 0, right: 40 })
    expect(scroller.scrollTop).toBe(160)
    listener("insets")({ top: 0, bottom: 0, right: 0 })
    expect(scroller.scrollTop).toBe(80)
    reader.remove()
    style.remove()
  })

  // The Android bars take the wallpaper's colours: the cards among them follow.
  it("passes the bars' surface to the page's cards", () => {
    create("android")
    listener("palette")({ surfaceContainerHigh: "#DCE3F0" })
    expect(
      body.style.getPropertyValue("--android-surface-container-high"),
    ).toBe("#DCE3F0")
  })

  it("passes the rest of the bars' colours to the index's list", () => {
    create("android")
    listener("palette")({
      surfaceContainerLow: "#F0F0F0",
      primary: "#112233",
      onPrimary: "#FFFFFF",
      onSurfaceVariant: "#445566",
    })
    expect(body.style.getPropertyValue("--android-surface-container-low")).toBe(
      "#F0F0F0",
    )
    expect(body.style.getPropertyValue("--android-primary")).toBe("#112233")
    expect(body.style.getPropertyValue("--android-on-primary")).toBe("#FFFFFF")
    expect(body.style.getPropertyValue("--android-on-surface-variant")).toBe(
      "#445566",
    )
  })

  describe("a page that scrolls the document", () => {
    const page = () => document.documentElement

    it("follows the document's scrolling, whose events go to document", () => {
      const service = create("ios")
      service.show({ ...READER })
      const stop = service.trackScroll(page(), document)
      page().dispatchEvent(new Event("touchstart"))
      Object.defineProperty(page(), "scrollTop", {
        value: 200,
        configurable: true,
      })
      Object.defineProperty(page(), "scrollHeight", {
        value: 5000,
        configurable: true,
      })
      document.dispatchEvent(new Event("scroll"))
      expect(lastState()).toEqual(expect.objectContaining({ collapsed: true }))
      stop()
      Reflect.deleteProperty(page(), "scrollTop")
      Reflect.deleteProperty(page(), "scrollHeight")
    })

    it("leaves the bars alone for the app's own scrolling after a tap", () => {
      const service = create("ios")
      service.show(READER)
      const stop = service.trackScroll(page(), document)
      page().dispatchEvent(new Event("touchstart"))
      service.holdBars(1000)
      Object.defineProperty(page(), "scrollTop", {
        value: 200,
        configurable: true,
      })
      Object.defineProperty(page(), "scrollHeight", {
        value: 5000,
        configurable: true,
      })
      document.dispatchEvent(new Event("scroll"))
      expect(lastState()).toEqual(expect.objectContaining({ collapsed: false }))
      stop()
      Reflect.deleteProperty(page(), "scrollTop")
      Reflect.deleteProperty(page(), "scrollHeight")
    })

    it("keeps the bars up while the filter is open", () => {
      const service = create("ios")
      service.show({ ...READER, filterOpen: true })
      const stop = service.trackScroll(page(), document)
      page().dispatchEvent(new Event("touchstart"))
      Object.defineProperty(page(), "scrollTop", {
        value: 200,
        configurable: true,
      })
      Object.defineProperty(page(), "scrollHeight", {
        value: 5000,
        configurable: true,
      })
      document.dispatchEvent(new Event("scroll"))
      expect(lastState()).toEqual(expect.objectContaining({ collapsed: false }))
      stop()
      Reflect.deleteProperty(page(), "scrollTop")
      Reflect.deleteProperty(page(), "scrollHeight")
    })

    // Their buttons are the selection's: a scroll to read on must not
    // take them away, nor make the next tap on a verse one for the bars.
    // Android's bars stay away while auto-scroll reads on, and a tap doesn't
    // bring them back: left to them, it did nothing at all.
    it("lets a tap choose a verse while Android's auto-scroll reads on", () => {
      const service = create("android")
      service.show(READER)
      const stop = service.trackScroll(page(), document)
      page().dispatchEvent(new Event("touchstart"))
      Object.defineProperty(page(), "scrollTop", {
        value: 400,
        configurable: true,
      })
      Object.defineProperty(page(), "scrollHeight", {
        value: 5000,
        configurable: true,
      })
      document.dispatchEvent(new Event("scroll"))
      expect(service.barsHidden).toBe(true)

      service.setAutoScroll({
        playing: true,
        speedLabel: "1",
        speedAccessibilityLabel: "1 linha por segundo",
        canSlower: true,
        canFaster: true,
        canPlay: true,
        canListen: false,
      })
      expect(service.barsHidden).toBe(false)
      stop()
      Reflect.deleteProperty(page(), "scrollTop")
      Reflect.deleteProperty(page(), "scrollHeight")
    })

    // The card's ▶ hides the bars, and a tap on the text then did nothing.
    it("lets a tap choose a verse while Android reads +365 aloud", () => {
      const service = create("android")
      service.show(READER)
      const stop = service.trackScroll(page(), document)
      page().dispatchEvent(new Event("touchstart"))
      Object.defineProperty(page(), "scrollTop", {
        value: 400,
        configurable: true,
      })
      Object.defineProperty(page(), "scrollHeight", {
        value: 5000,
        configurable: true,
      })
      document.dispatchEvent(new Event("scroll"))
      expect(service.barsHidden).toBe(true)

      service.setPodcast({ playing: true } as never)
      expect(service.barsHidden).toBe(false)
      stop()
      Reflect.deleteProperty(page(), "scrollTop")
      Reflect.deleteProperty(page(), "scrollHeight")
    })

    it("keeps the bars up while verses are chosen", () => {
      const service = create("ios")
      service.show({
        ...READER,
        selection: {
          title: "Gn 1,1-2",
          label: "Génesis 1,1-2",
          colors: [],
          color: null,
        },
      })
      const stop = service.trackScroll(page(), document)
      page().dispatchEvent(new Event("touchstart"))
      Object.defineProperty(page(), "scrollTop", {
        value: 200,
        configurable: true,
      })
      Object.defineProperty(page(), "scrollHeight", {
        value: 5000,
        configurable: true,
      })
      document.dispatchEvent(new Event("scroll"))
      expect(lastState()).toEqual(expect.objectContaining({ collapsed: false }))
      expect(service.barsHidden).toBe(false)

      // Without them, the same scroll hides the bars, and a tap is theirs.
      service.show({ ...READER, selection: null })
      page().dispatchEvent(new Event("touchstart"))
      Object.defineProperty(page(), "scrollTop", {
        value: 600,
        configurable: true,
      })
      document.dispatchEvent(new Event("scroll"))
      expect(lastState()).toEqual(expect.objectContaining({ collapsed: true }))
      expect(service.barsHidden).toBe(true)

      // Chosen while hidden (the number), they come back, and stay as the
      // choice goes: they hid under the finger that had just closed it.
      service.show({
        ...READER,
        selection: {
          title: "Gn 1,1",
          label: "Génesis 1,1",
          colors: [],
          color: null,
        },
      })
      expect(lastState()).toEqual(expect.objectContaining({ collapsed: false }))
      service.show({ ...READER, selection: null })
      expect(lastState()).toEqual(expect.objectContaining({ collapsed: false }))
      stop()
      Reflect.deleteProperty(page(), "scrollTop")
      Reflect.deleteProperty(page(), "scrollHeight")
    })
  })

  // A tap on a bar's Copiar isn't the page's: Android's WebView refused
  // navigator.clipboard, and the shell copies instead.
  it("copies through the shell, saying whether the system shows it", async () => {
    const service = create("android")

    expect(await service.copy("Jo 3,16")).toBe("copied")
    expect(plugin.copy).toHaveBeenCalledWith({ text: "Jo 3,16" })

    vi.mocked(plugin.copy).mockResolvedValue({ confirmed: true })
    expect(await service.copy("Jo 3,16")).toBe("confirmed")

    vi.mocked(plugin.copy).mockRejectedValue(new Error("no clipboard"))
    expect(await service.copy("Jo 3,16")).toBe("failed")
  })

  it("marks the first push to iCloud, and no other", async () => {
    const service = create("ios")
    await service.syncMarks([], true)
    await service.syncMarks([])

    expect(plugin.syncMarks.mock.calls).toEqual([
      [{ marks: [], first: true }],
      [{ marks: [] }],
    ])
  })

  it("hands no marks over on Android or the website, which have no iCloud", async () => {
    await create("android").syncMarks([], true)
    expect(plugin.syncMarks).not.toHaveBeenCalled()
  })

  it("shares a file through the shell, saying whether it went somewhere", async () => {
    const service = create("ios")
    const copy = { name: "notas.json", text: "{}", mime: "application/json" }

    expect(await service.shareFile(copy)).toBe(true)
    expect(plugin.shareFile).toHaveBeenCalledExactlyOnceWith(copy)

    vi.mocked(plugin.shareFile).mockResolvedValue({ completed: false })
    expect(await service.shareFile(copy)).toBe(false)

    vi.mocked(plugin.shareFile).mockRejectedValue(new Error("no sheet"))
    expect(await service.shareFile(copy)).toBe(false)
  })

  it("shares no file on the website", async () => {
    const service = create("web")

    expect(await service.shareFile({ name: "a", text: "b", mime: "c" })).toBe(
      false,
    )
    expect(plugin.shareFile).not.toHaveBeenCalled()
  })

  it("copies nothing through a shell the website doesn't have", async () => {
    expect(await create("web").copy("Jo 3,16")).toBe("failed")
    expect(plugin.copy).not.toHaveBeenCalled()
  })

  it("relays taps, with their details", () => {
    const service = create("ios")
    const actions: NativeChromeAction[] = []
    service.actions$.subscribe((action) => actions.push(action))

    listener("action")({ id: "bookmarks" })
    listener("action")({ id: "goto", bookId: "exo", chapter: 2 })

    expect(actions).toEqual([
      { id: "bookmarks" },
      { id: "goto", bookId: "exo", chapter: 2 },
    ])
  })

  it("opens the passage picker", () => {
    const data: PassagePickerData = {
      sections: [],
      currentBookId: "gen",
      currentChapter: 1,
    }
    create("ios").showPicker(data)
    expect(plugin.showPicker).toHaveBeenCalledWith(data)
  })

  it("asks the app for its tip on the passage", () => {
    create("ios").showPassageHint()
    expect(plugin.showPassageHint).toHaveBeenCalledTimes(1)
  })

  it("removes the bars once the page is gone", async () => {
    vi.useFakeTimers()
    const service = create("ios")
    service.show(READER)
    service.hide()
    expect(plugin.setState).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(0)
    expect(lastState()).toEqual({ mode: "none" })
  })

  // A route change destroys one page and creates the next.
  it("keeps the bars up when the next page takes over at once", async () => {
    vi.useFakeTimers()
    const service = create("ios")
    service.show(READER)
    service.hide()
    service.show(SEARCH)
    await vi.advanceTimersByTimeAsync(0)

    expect(plugin.setState).not.toHaveBeenCalledWith({ mode: "none" })
    expect(lastState()).toEqual({
      ...SEARCH,
      inert: false,
      collapsed: false,
      scrolled: false,
      subtitle: null,
      autoScroll: null,
      podcast: null,
      pageColor: null,
    })
  })

  // A panel (footnotes, a dialog) opens under the bars, which sit above the
  // whole web view: they slide away while it is open.
  it("hides the reader's bars while a dialog's backdrop shows", async () => {
    create("ios").show(READER)
    const backdrop = document.createElement("div")
    backdrop.className = "cdk-overlay-backdrop cdk-overlay-dark-backdrop"
    overlays.appendChild(backdrop)
    await settle()
    // Not showing yet: the backdrop fades in once attached.
    expect(plugin.setState).toHaveBeenCalledTimes(1)

    backdrop.classList.add("cdk-overlay-backdrop-showing")
    await settle()
    expect(lastState()).toEqual(
      expect.objectContaining({ inert: true, collapsed: true }),
    )

    backdrop.classList.remove("cdk-overlay-backdrop-showing")
    await settle()
    expect(lastState()).toEqual(
      expect.objectContaining({ inert: false, collapsed: false }),
    )
  })

  it("keeps the search page's bars, inert, under a dialog", async () => {
    create("ios").show(SEARCH)
    const backdrop = document.createElement("div")
    backdrop.className =
      "cdk-overlay-backdrop cdk-overlay-dark-backdrop cdk-overlay-backdrop-showing"
    overlays.appendChild(backdrop)
    await settle()

    expect(lastState()).toEqual(
      expect.objectContaining({ inert: true, collapsed: false }),
    )
  })

  it("passes toasts through", () => {
    create("ios").toast("Copiado")

    expect(plugin.showToast).toHaveBeenCalledTimes(1)

    expect(plugin.showToast).toHaveBeenCalledWith({ message: "Copiado" })
  })

  describe("a toast that is a button", () => {
    let service: NativeChromeService
    let goBack: Mock
    let hide: () => void

    beforeEach(() => {
      service = create("ios")
      goBack = vi.fn().mockName("goBack")
      hide = service.toast("Voltar para Gn 1,3", {
        symbol: "arrow.uturn.backward",
        onTap: goBack,
      })
    })

    it("shows it as a button, with its symbol", () => {
      expect(plugin.showToast).toHaveBeenCalledWith({
        message: "Voltar para Gn 1,3",
        button: true,
        seq: expect.any(Number),
        symbol: "arrow.uturn.backward",
      })
    })

    it("sends what an undo is of, for the button beside it", () => {
      service.toast("Nota apagada. Toque para desfazer.", {
        undone: "Nota apagada",
        onTap: vi.fn(),
      })
      expect(plugin.showToast).toHaveBeenLastCalledWith({
        message: "Nota apagada. Toque para desfazer.",
        button: true,
        seq: expect.any(Number),
        undone: "Nota apagada",
      })
    })

    it("runs the action once, when it is tapped", () => {
      const actions: NativeChromeAction[] = []
      service.actions$.subscribe((action) => actions.push(action))

      listener("action")({ id: "toast-action" })
      listener("action")({ id: "toast-action" })

      expect(goBack).toHaveBeenCalledTimes(1)
      expect(actions).toEqual([])
    })

    // Review: its ✕ in the apps never reached the page; a way back stayed «showing».
    it("tells the page when its ✕ closes it, once, and forgets its action", () => {
      const closed = vi.fn()
      service.toast("Voltar para Mt 3", {
        onTap: goBack,
        returnToPage: true,
        onClose: closed,
      })
      listener("action")({ id: "toast-closed" })
      listener("action")({ id: "toast-closed" })
      listener("action")({ id: "toast-action" })
      expect(closed).toHaveBeenCalledTimes(1)
      expect(goBack).not.toHaveBeenCalled()
    })

    it("says when its ✕ closed it, but not for a toast it replaced", () => {
      const onClose = vi.fn()
      const seq = () => lastCall(plugin.showToast)[0].seq as number
      service.toast("Voltar para Gn 1,3", { onTap: vi.fn(), onClose })
      const first = seq()
      listener("action")({ id: "toast-closed", seq: first })
      listener("action")({ id: "toast-closed", seq: first })
      expect(onClose).toHaveBeenCalledTimes(1)

      // The first one's close, late: not the second's.
      service.toast("Voltar para Gn 1,4", { onTap: vi.fn(), onClose })
      listener("action")({ id: "toast-closed", seq: first })
      expect(onClose).toHaveBeenCalledTimes(1)
      listener("action")({ id: "toast-closed", seq: seq() })
      expect(onClose).toHaveBeenCalledTimes(2)

      // iOS raises a Desfazer again as the notes sheet closes, unnumbered.
      service.toast("Voltar para Gn 1,5", { onTap: vi.fn(), onClose })
      listener("action")({ id: "toast-closed" })
      expect(onClose).toHaveBeenCalledTimes(3)
    })

    it("waits for the notes sheet to close before saying so", async () => {
      const after = vi.fn()
      service.afterNotes().subscribe(after)
      expect(after).toHaveBeenCalledTimes(1)

      plugin.showNotes.mockResolvedValue({ presented: true })
      await service.showNotes({} as NotesSheetState)
      service.afterNotes().subscribe(after)
      expect(after).toHaveBeenCalledTimes(1)
      listener("action")({ id: "notes-closed" })

      expect(after).toHaveBeenCalledTimes(2)
    })

    it("forgets the action once another toast replaces it", () => {
      service.toast("Copiado")
      listener("action")({ id: "toast-action" })

      expect(goBack).not.toHaveBeenCalled()
    })

    it("takes it down early, and its action with it", () => {
      hide()
      listener("action")({ id: "toast-action" })

      expect(plugin.hideToast).toHaveBeenCalledTimes(1)
      expect(goBack).not.toHaveBeenCalled()
    })

    it("leaves a toast that has replaced it alone", () => {
      service.toast("Copiado")
      hide()

      expect(plugin.hideToast).not.toHaveBeenCalled()
    })
  })

  it("has nothing to take down outside the iOS app", () => {
    create("web").toast("Voltar para Gn 1,3", { onTap: () => {} })()

    expect(plugin.hideToast).not.toHaveBeenCalled()
  })

  it("passes the report sheet and the outcome through", () => {
    const service = create("ios")
    const state = {
      message: "Encontrou algum problema?",
      topics: [{ value: "typo", label: "Erro ortográfico" }],
      placeholder: "",
      maxLength: 500,
    }
    service.showReport(state)
    service.finishReport({ sent: false, message: "Tente novamente." })

    expect(plugin.showReport).toHaveBeenCalledWith(state)
    expect(plugin.finishReport).toHaveBeenCalledWith({
      sent: false,
      message: "Tente novamente.",
    })
  })

  // The pages scroll in elements of their own, out of the web view's reach.
  describe("a tap on the status bar", () => {
    let scroller: HTMLElement
    let line: HTMLElement
    let reduceMotion: boolean
    let scrollTo: Mock

    beforeEach(() => {
      scroller = document.createElement("div")
      scroller.style.cssText = "height: 100px; overflow-y: scroll"
      line = document.createElement("p")
      line.style.height = "2000px"
      scroller.appendChild(line)
      document.body.appendChild(scroller)
      scroller.scrollTop = 600
      reduceMotion = false
      Object.assign(doc, {
        defaultView: {
          innerWidth: 400,
          innerHeight: 800,
          matchMedia: () => ({ matches: reduceMotion }),
        },
        scrollingElement: document.documentElement,
        // Under the middle of the screen: a line of the text.
        elementFromPoint: (x: number, y: number) =>
          x === 200 && y === 400 ? line : null,
      })
      scrollTo = vi.spyOn(scroller, "scrollTo").mockReturnValue(undefined)
    })

    afterEach(() => scroller.remove())

    const tap = () => listener("action")({ id: "scroll-top" })

    it("glides the text under the middle of the screen to the top", () => {
      const service = create("ios")
      const actions: NativeChromeAction[] = []
      service.actions$.subscribe((action) => actions.push(action))
      tap()

      expect(scrollTo).toHaveBeenCalledTimes(1)

      expect(scrollTo).toHaveBeenCalledWith({
        top: 0,
        behavior: "smooth",
      })
      expect(actions).toEqual([])
    })

    it("brings the reader's bars back", () => {
      const service = create("ios")
      service.show(READER)
      service.trackScroll(scroller)
      scroller.dispatchEvent(new Event("touchmove"))
      scroller.scrollTop = 600 + COLLAPSE_DISTANCE
      scroller.dispatchEvent(new Event("scroll"))
      expect(lastState().collapsed).toBe(true)

      tap()
      expect(lastState().collapsed).toBe(false)
    })

    it("jumps with reduced motion, and while auto-scroll plays", () => {
      const service = create("ios")
      reduceMotion = true
      tap()
      reduceMotion = false
      service.show(READER)
      service.setAutoScroll({
        playing: true,
        speedLabel: "1",
        speedAccessibilityLabel: "1 linha por segundo",
        canSlower: true,
        canFaster: true,
        canPlay: true,
        canListen: false,
      })
      tap()

      expect(scrollTo).toHaveBeenCalledTimes(2)
      for (const args of vi.mocked(scrollTo).mock.calls) {
        expect(args[0]).toEqual({ top: 0, behavior: "auto" })
      }
    })

    it("leaves a page already at the top alone", () => {
      create("ios")
      scroller.scrollTop = 0
      const pageScroll = vi
        .spyOn(document.body, "scrollTo")
        .mockReturnValue(undefined)
      tap()

      expect(scrollTo).not.toHaveBeenCalled()
      expect(pageScroll).not.toHaveBeenCalled()
    })
  })

  // Over another sheet (say the onboarding) the shell shows none, and no
  // *-closed event would ever end the page's session with it.
  it("says whether a sheet came up", async () => {
    const service = create("ios")
    const state = {
      currentLabel: "Mateus 11",
      ribbons: [],
      move: null,
      canMark: true,
    }
    plugin.showBookmarks.mockResolvedValue({ presented: true })
    expect(await service.showBookmarks(state)).toBe(true)

    plugin.showBookmarks.mockResolvedValue({ presented: false })
    expect(await service.showBookmarks(state)).toBe(false)

    plugin.showBookmarks.mockRejectedValue(new Error("no chrome"))
    expect(await service.showBookmarks(state)).toBe(false)
  })

  describe("«As minhas notas»", () => {
    const state = {
      title: "As minhas notas",
      kept: "",
      warning: null,
      canSave: false,
      empty: "",
      entries: [],
    }

    it("says whether the sheet came up", async () => {
      const service = create("ios")
      plugin.showNotes.mockResolvedValue({ presented: true })
      expect(await service.showNotes(state)).toBe(true)

      plugin.showNotes.mockResolvedValue({ presented: false })
      expect(await service.showNotes(state)).toBe(false)

      plugin.showNotes.mockRejectedValue(new Error("no chrome"))
      expect(await service.showNotes(state)).toBe(false)
    })

    it("does nothing where there is no shell", async () => {
      const service = create("web")

      expect(await service.showNotes(state)).toBe(false)
      service.updateNotes(state)
      expect(plugin.showNotes).not.toHaveBeenCalled()
      expect(plugin.updateNotes).not.toHaveBeenCalled()
    })

    it("passes the state through, and lets a refused refresh go", async () => {
      const service = create("ios")
      plugin.updateNotes.mockRejectedValue(new Error("gone"))
      service.showNotes(state)
      service.updateNotes(state)
      await settle()

      expect(plugin.showNotes).toHaveBeenCalledWith(state)
      expect(plugin.updateNotes).toHaveBeenCalledWith(state)
    })
  })

  describe("a verse's note and the words selected", () => {
    const note = {
      title: "Mateus 5,3-4",
      text: "Felizes",
      placeholder: "",
      footnote: "",
      canDelete: true,
    }

    it("shows the note, and tells a sheet that came up from one that didn't", async () => {
      const service = create("ios")
      plugin.showNote.mockResolvedValue({ presented: true })
      expect(await service.showNote(note)).toBe(true)
      expect(plugin.showNote).toHaveBeenCalledExactlyOnceWith(note)

      plugin.showNote.mockResolvedValue({ presented: false })
      expect(await service.showNote(note)).toBe(false)

      plugin.showNote.mockRejectedValue(new Error("no chrome"))
      expect(await service.showNote(note)).toBe(false)
    })

    it("tells the app how many verses the words selected touch", () => {
      create("ios").setTextSelection(2)

      expect(plugin.setTextSelection).toHaveBeenCalledExactlyOnceWith({
        verses: 2,
      })
    })

    it("asks the app for neither on the website", async () => {
      const service = create("web")
      service.setTextSelection(2)

      expect(await service.showNote(note)).toBe(false)
      expect(plugin.showNote).not.toHaveBeenCalled()
      expect(plugin.setTextSelection).not.toHaveBeenCalled()
    })
  })

  // A sheet that never came up (UIKit refuses one while another is on its
  // way) is not the onboarding seen: only a dismissal answers with a result.
  it("tells a dismissed onboarding from one that never came up", async () => {
    const service = create("ios")
    plugin.showOnboarding.mockResolvedValue({
      presented: true,
      completed: false,
      lastStep: "navigate",
    })
    expect(await service.showOnboarding([])).toEqual({
      completed: false,
      lastStep: "navigate",
    })

    plugin.showOnboarding.mockResolvedValue({ presented: false })
    expect(await service.showOnboarding([])).toBeNull()

    plugin.showOnboarding.mockRejectedValue(new Error("no chrome"))
    expect(await service.showOnboarding([])).toBeNull()
  })

  // The shell previews the link with the app's icon; given a bare URL, iOS
  // fetched the website's, which has the WEB sash.
  it("hands the shell the share, and says whether something was shared", async () => {
    const service = create("ios")
    const options = {
      title: "Bíblia Sagrada",
      text: "Ler Mateus 5.",
      url: "https://biblia.capuchinhos.org/mat/5",
      linkTitle: "Mateus 5 | Bíblia Sagrada",
    }
    plugin.share.mockResolvedValue({ completed: true })
    expect(await service.share(options)).toBe(true)
    expect(plugin.share).toHaveBeenCalledWith(options)

    plugin.share.mockResolvedValue({ completed: false })
    expect(await service.share(options)).toBe(false)

    plugin.share.mockRejectedValue(new Error("no chrome"))
    expect(await service.share(options)).toBe(false)
  })

  // Each push has the shell rebuild its bars and menu.
  it("sends the bars once while they stay the same", () => {
    const service = create("ios")
    service.show(READER)
    service.show({ ...READER })
    expect(plugin.setState).toHaveBeenCalledTimes(1)

    service.show({ ...READER, canGoNext: !READER.canGoNext })
    expect(plugin.setState).toHaveBeenCalledTimes(2)
  })

  it("sends them again after a push that failed", async () => {
    const service = create("ios")
    plugin.setState.mockRejectedValue(new Error("not ready"))
    service.show(READER)
    await settle()

    plugin.setState.mockResolvedValue({ top: 116, bottom: 82 })
    service.show(READER)
    expect(plugin.setState).toHaveBeenCalledTimes(2)
  })

  it("passes the bookmarks sheet through", () => {
    const service = create("ios")
    const state = {
      currentLabel: "Mateus 11",
      ribbons: [],
      move: null,
      canMark: true,
    }
    service.showBookmarks(state)
    service.updateBookmarks(state)

    expect(plugin.showBookmarks).toHaveBeenCalledWith(state)
    expect(plugin.updateBookmarks).toHaveBeenCalledWith(state)
  })

  it("ignores a menu's transparent backdrop", async () => {
    create("ios").show(READER)
    const backdrop = document.createElement("div")
    backdrop.className =
      "cdk-overlay-backdrop cdk-overlay-transparent-backdrop cdk-overlay-backdrop-showing"
    overlays.appendChild(backdrop)
    await settle()

    expect(plugin.setState).toHaveBeenCalledTimes(1)
  })

  describe("hiding the reader's bars while reading", () => {
    let scroller: HTMLElement
    let service: NativeChromeService

    beforeEach(() => {
      scroller = document.createElement("div")
      scroller.style.cssText = "height: 100px; overflow-y: scroll"
      const content = document.createElement("div")
      content.style.height = "2000px"
      scroller.appendChild(content)
      document.body.appendChild(scroller)
      service = create("ios")
      service.show(READER)
    })

    afterEach(() => scroller.remove())

    /** The reader scrolling with a finger. */
    const scrollTo = (top: number) => {
      scroller.dispatchEvent(new Event("touchmove"))
      scroller.scrollTop = top
      scroller.dispatchEvent(new Event("scroll"))
    }
    const collapsed = () => lastState().collapsed

    // The shell answers with the insets alone here, as older ones do: the
    // page's edge fades follow what it asked for.
    it("hides them on scrolling down, and brings them back on scrolling up", () => {
      service.trackScroll(scroller)

      scrollTo(10)
      expect(collapsed()).toBe(false)
      scrollTo(10 + COLLAPSE_DISTANCE)
      expect(collapsed()).toBe(true)
      expect(body.classList).toContain("native-chrome-collapsed")

      scrollTo(500)
      scrollTo(500 - COLLAPSE_DISTANCE)
      expect(collapsed()).toBe(false)
      expect(body.classList).not.toContain("native-chrome-collapsed")
    })

    // Review: ▶ on the +365 page hid bars it doesn't have, and the reading
    // opened next arrived without them.
    it("leaves the reader's bars up for audio started outside it", () => {
      service.show({ mode: "none" } as unknown as typeof READER)
      service.setPodcast({ playing: false } as PodcastChrome)
      listener("action")({ id: "podcast-toggle" })
      service.setPodcast({ playing: true } as PodcastChrome)
      service.show({ ...READER })

      expect(lastState().collapsed).toBe(false)
    })

    // Under VoiceOver the shell keeps its bars, and the text showed through
    // them where the fades were.
    it("keeps the edge fades while the shell keeps its bars", () => {
      listener("insets")({ top: 116, bottom: 82, collapsed: false })
      service.trackScroll(scroller)
      scrollTo(200)

      expect(collapsed()).toBe(true)
      expect(body.classList).not.toContain("native-chrome-collapsed")

      listener("insets")({ top: 116, bottom: 82, collapsed: true })
      expect(body.classList).toContain("native-chrome-collapsed")
    })

    // A tap on the text there chose no verse: the page took the bars for
    // hidden, and left the tap to them.
    it("takes the bars as shown while the shell keeps them, for a tap on a verse", () => {
      listener("insets")({ top: 116, bottom: 82, collapsed: false })
      service.trackScroll(scroller)
      scrollTo(200)

      expect(collapsed()).toBe(true)
      expect(service.barsHidden).toBe(false)

      listener("insets")({ top: 116, bottom: 82, collapsed: true })
      expect(service.barsHidden).toBe(true)
    })

    it("takes whether they hid from the shell's answer to a push too", async () => {
      plugin.setState.mockResolvedValue({
        top: 116,
        bottom: 82,
        collapsed: false,
      })
      service.trackScroll(scroller)
      scrollTo(200)
      await settle()

      expect(collapsed()).toBe(true)
      expect(body.classList).not.toContain("native-chrome-collapsed")
    })

    it("brings them back when the passage left in their place is tapped", () => {
      service.trackScroll(scroller)
      scrollTo(200)
      expect(collapsed()).toBe(true)

      listener("action")({ id: "show-bars" })
      expect(collapsed()).toBe(false)
    })

    it("brings them back at the end of the chapter, where the arrows are", () => {
      service.trackScroll(scroller)
      scrollTo(200)
      expect(collapsed()).toBe(true)

      scrollTo(scroller.scrollHeight - scroller.clientHeight)
      expect(collapsed()).toBe(false)
    })

    it("brings them back when tracking stops", () => {
      const stop = service.trackScroll(scroller)
      scrollTo(200)
      stop()

      expect(collapsed()).toBe(false)
      scrollTo(600)
      expect(collapsed()).toBe(false)
    })

    // Paused, the shell hides auto-scroll's play button with the bars.
    it("hides them while reading with auto-scroll's controls up", () => {
      const autoScroll = {
        playing: false,
        speedLabel: "1",
        speedAccessibilityLabel: "1 linha por segundo",
        canSlower: true,
        canFaster: true,
        canPlay: true,
        canListen: false,
      }
      service.trackScroll(scroller)
      service.setAutoScroll(autoScroll)
      expect(lastState()).toEqual(
        expect.objectContaining({ autoScroll, collapsed: false }),
      )

      scrollTo(200)
      expect(lastState()).toEqual(
        expect.objectContaining({ autoScroll, collapsed: true }),
      )

      // Closing auto-scroll brings the bars back.
      service.setAutoScroll(null)
      expect(lastState()).toEqual(
        expect.objectContaining({ autoScroll: null, collapsed: false }),
      )
    })

    // Before, auto-scroll's own scrolling left them up the whole time.
    it("hides them while auto-scroll plays, and brings them back on pause", () => {
      const autoScroll = {
        playing: false,
        speedLabel: "1",
        speedAccessibilityLabel: "1 linha por segundo",
        canSlower: true,
        canFaster: true,
        canPlay: true,
        canListen: false,
      }
      service.trackScroll(scroller)
      service.setAutoScroll(autoScroll)
      expect(collapsed()).toBe(false)

      service.setAutoScroll({ ...autoScroll, playing: true })
      expect(collapsed()).toBe(true)
      // A new speed while playing leaves them as they are.
      service.setAutoScroll({
        ...autoScroll,
        playing: true,
        speedLabel: "2",
        speedAccessibilityLabel: "2 linhas por segundo",
      })
      expect(collapsed()).toBe(true)

      service.setAutoScroll({ ...autoScroll, playing: false })
      expect(collapsed()).toBe(false)
    })

    // Reading along with +365 is hands-free too.
    it("hides them while +365 plays, and brings them back on pause or close", () => {
      const podcast = {
        caption: "Génesis 2",
        context: null,
        heading: null,
        kicker: null,
        playing: false,
        buffering: false,
        canPlay: true,
        loaded: true,
        elapsed: 0,
        length: 210,
        rate: 1,
        rateAccessibilityLabel: "1 vez",
        canSlower: true,
        canFaster: true,
        inPlan: false,
        intro: false,
        previousLabel: null,
        nextLabel: null,
        canScroll: true,
        canClose: false,
        sticky: null,
        continuous: null,
        sleep: null,
        collapsed: false,
        skipBy: "time" as const,
        verses: [],
        ticks: [],
      }
      service.trackScroll(scroller)
      service.setPodcast(podcast)
      expect(collapsed()).toBe(false)
      listener("action")({ id: "podcast-toggle" })
      service.setPodcast({ ...podcast, playing: true })
      expect(collapsed()).toBe(true)
      expect(lastState()).toEqual(
        expect.objectContaining({ podcast: { ...podcast, playing: true } }),
      )
      // The time going on leaves them as they are.
      service.setPodcast({ ...podcast, playing: true, elapsed: 1 })
      expect(collapsed()).toBe(true)
      service.setPodcast({ ...podcast, playing: false, elapsed: 1 })
      expect(collapsed()).toBe(false)
      // The page knows the card is up (styles.css keeps Android's copyright
      // above it): tablet playtest.
      expect(body.classList).toContain("native-podcast")
      service.setPodcast({ ...podcast, playing: true })
      service.setPodcast(null)
      expect(collapsed()).toBe(false)
      expect(body.classList).not.toContain("native-podcast")
    })

    // «Continuar» on the plan's page starts the audio a moment after the
    // reader showed (Android: the bars were left as an empty band).
    it("leaves them up when a reading's audio starts by itself after the reader shows", () => {
      const podcast = {
        caption: "Génesis 2",
        context: "+365 · Dia 3",
        heading: "Génesis 2",
        kicker: "+365 · Dia 3",
        playing: false,
        buffering: false,
        canPlay: true,
        loaded: true,
        elapsed: 0,
        length: 210,
        rate: 1,
        rateAccessibilityLabel: "1 vez",
        canSlower: true,
        canFaster: true,
        inPlan: true,
        intro: false,
        previousLabel: null,
        nextLabel: null,
        canScroll: false,
        canClose: true,
        sticky: null,
        continuous: null,
        sleep: null,
        collapsed: false,
        skipBy: "time" as const,
        verses: [],
        ticks: [],
      }
      service.trackScroll(scroller)
      service.setPodcast(podcast)
      service.setPodcast({ ...podcast, playing: true })
      expect(collapsed()).toBe(false)
      // A pause asked for, then the next start by itself: still not hidden.
      listener("action")({ id: "podcast-toggle" })
      service.setPodcast({ ...podcast, playing: false })
      service.setPodcast({ ...podcast, playing: true })
      expect(collapsed()).toBe(false)
    })

    // A +365 reading opened from the plan's page: the bars stay up on arrival.
    it("keeps them up for a player that comes already playing", () => {
      service.trackScroll(scroller)
      service.setPodcast({
        caption: "Génesis 1",
        context: "+365 · Dia 1",
        heading: "Génesis 2",
        kicker: "+365 · Dia 1",
        playing: true,
        buffering: false,
        canPlay: true,
        loaded: true,
        elapsed: 0,
        length: 210,
        rate: 1,
        rateAccessibilityLabel: "1 vez",
        canSlower: true,
        canFaster: true,
        inPlan: true,
        intro: false,
        previousLabel: null,
        nextLabel: null,
        canScroll: false,
        canClose: true,
        sticky: null,
        continuous: null,
        sleep: null,
        collapsed: false,
        skipBy: "time",
        verses: [],
        ticks: [],
      })
      expect(collapsed()).toBe(false)
    })

    // Opening a footnote's reference scrolls to its verse.
    it("leaves them alone when the page scrolls itself", () => {
      service.trackScroll(scroller)
      scroller.scrollTop = 600
      scroller.dispatchEvent(new Event("scroll"))
      expect(collapsed()).toBe(false)

      // And measures the reader's next scroll from where it landed.
      scrollTo(600 + COLLAPSE_DISTANCE - 1)
      expect(collapsed()).toBe(false)
      scrollTo(600 + COLLAPSE_DISTANCE)
      expect(collapsed()).toBe(true)
    })

    describe("a tap on the text", () => {
      let line: HTMLElement
      let link: HTMLAnchorElement
      let asterisk: HTMLElement
      let stop: () => void

      beforeEach(() => {
        const content = scroller.firstElementChild as HTMLElement
        content.innerHTML = `
          <p class="line">No princípio havia o Verbo</p>
          <a href="/jhn/1">Jo 1,1</a>
          <span role="button" class="footnoteIndicator">＊</span>`
        line = content.querySelector(".line") as HTMLElement
        link = content.querySelector("a") as HTMLAnchorElement
        link.addEventListener("click", (event) => event.preventDefault())
        asterisk = content.querySelector("[role=button]") as HTMLElement
        stop = service.trackScroll(scroller)
      })

      it("shows the hidden bars, and a second tap hides them", () => {
        scrollTo(200)
        expect(collapsed()).toBe(true)

        line.click()
        expect(collapsed()).toBe(false)
        line.click()
        expect(collapsed()).toBe(true)
      })

      it("leaves taps on links and asterisks to them", () => {
        link.click()
        asterisk.click()
        expect(collapsed()).toBe(false)
      })

      it("leaves a tap that only dismisses a selection", () => {
        doc["getSelection"] = () => ({ isCollapsed: false })
        line.dispatchEvent(new Event("pointerdown", { bubbles: true }))
        line.click()
        expect(collapsed()).toBe(false)
      })

      it("stops once tracking stops", () => {
        stop()
        line.click()
        expect(collapsed()).toBe(false)
      })
    })

    // Material's bars follow the scrolling: a tap that hid or showed them
    // would fight it. Only pages, which don't scroll, need the tap.
    // Material's bars follow the scrolling, but re-reading a line popped the
    // bar over the text, and older readers didn't think to scroll up.
    describe("in the Android app", () => {
      let line: HTMLElement
      let now: number

      beforeEach(() => {
        TestBed.resetTestingModule()
        TestBed.configureTestingModule({
          providers: [
            { provide: NATIVE_CHROME_PLUGIN, useValue: plugin },
            { provide: DOCUMENT, useValue: doc },
            {
              provide: OverlayContainer,
              useValue: { getContainerElement: () => overlays },
            },
          ],
        })
        ;(Capacitor.getPlatform as Mock).mockReturnValue("android")
        now = 10000
        vi.spyOn(performance, "now").mockImplementation(() => now)
        service = TestBed.inject(NativeChromeService)
        service.init()
        service.show(READER)
        const content = scroller.firstElementChild as HTMLElement
        content.innerHTML = `<p class="line">No princípio havia o Verbo</p>`
        line = content.querySelector(".line") as HTMLElement
      })

      /** A finger's scroll to `top`, taking `ms` (a slow drag, unless said). */
      const drag = (top: number, ms = 200) => {
        now += ms
        scroller.dispatchEvent(new Event("touchmove"))
        scroller.scrollTop = top
        scroller.dispatchEvent(new Event("scroll"))
      }

      it("hides them after a line and a bit down, not one line", () => {
        service.trackScroll(scroller)
        drag(ANDROID_HIDE_DISTANCE - 8)
        expect(collapsed()).toBe(false)
        drag(ANDROID_HIDE_DISTANCE)
        expect(collapsed()).toBe(true)
      })

      it("brings them back after two lines up, not one", () => {
        service.trackScroll(scroller)
        drag(100)
        drag(400)
        expect(collapsed()).toBe(true)
        drag(400 - 30)
        expect(collapsed()).toBe(true)
        drag(400 - ANDROID_REVEAL_DISTANCE)
        expect(collapsed()).toBe(false)
      })

      it("brings them back at once on a flick up", () => {
        service.trackScroll(scroller)
        drag(100)
        drag(400)
        // 30 px in 10 ms: 3 px/ms, past FLING_REVEAL_SPEED.
        drag(370, 10)
        expect(30 / 10).toBeGreaterThanOrEqual(FLING_REVEAL_SPEED)
        expect(collapsed()).toBe(false)
      })

      // Voice Access, a keyboard or a switch scrolls without a finger.
      it("brings them back on a scroll up that is no finger's", () => {
        service.trackScroll(scroller)
        drag(100)
        drag(400)
        now += 5000
        scroller.scrollTop = 390
        scroller.dispatchEvent(new Event("scroll"))
        expect(collapsed()).toBe(false)
      })

      // Nor any finger's, but the app's: the page moved to keep the line, when
      // the text got shorter.
      it("leaves them hidden on a scroll up of its own", () => {
        service.trackScroll(scroller)
        drag(100)
        drag(400)
        service.holdBars(600)
        scroller.scrollTop = 200
        scroller.dispatchEvent(new Event("scroll"))
        expect(collapsed()).toBe(true)

        now += 5000
        scroller.scrollTop = 190
        scroller.dispatchEvent(new Event("scroll"))
        expect(collapsed()).toBe(false)
      })

      it("shows them on a tap, which never hides them", () => {
        service.trackScroll(scroller)
        drag(100)
        drag(400)
        expect(collapsed()).toBe(true)

        line.click()
        expect(collapsed()).toBe(false)
        line.click()
        expect(collapsed()).toBe(false)
      })

      it("leaves them hidden on a tap while auto-scroll reads on", () => {
        service.trackScroll(scroller)
        service.setAutoScroll({
          playing: true,
          speedLabel: "1",
          speedAccessibilityLabel: "1 linha por segundo",
          canSlower: true,
          canFaster: true,
          canPlay: true,
          canListen: false,
        })
        expect(collapsed()).toBe(true)
        line.click()
        expect(collapsed()).toBe(true)
      })

      it("keeps them on a tap in pages, which don't scroll", () => {
        const content = scroller.firstElementChild as HTMLElement
        content.style.height = "50px"
        service.trackScroll(scroller)

        line.click()
        expect(collapsed()).toBe(false)
      })
    })

    it("never hides the search page's bars", () => {
      service.trackScroll(scroller)
      scrollTo(200)
      service.show(SEARCH)

      expect(collapsed()).toBe(false)
    })
  })

  describe("where the reader is, in the Android app", () => {
    let scroller: HTMLElement
    let content: HTMLElement
    let service: NativeChromeService
    let stop: () => void

    /** The shell's bars end 116 px down (setState's answer above). */
    beforeEach(async () => {
      doc["defaultView"] = window
      // Laid out, and inside the <html> the document's listeners are on.
      document.body.appendChild(root)
      scroller = document.createElement("div")
      scroller.style.cssText =
        "position: fixed; top: 0; left: 0; width: 200px; height: 300px; overflow-y: scroll"
      content = document.createElement("div")
      content.innerHTML = `
        <div style="height: 150px"></div>
        <h3 data-section-heading style="height: 20px; margin: 0">O Verbo fez-se homem</h3>
        <div style="height: 500px"></div>
        <p style="height: 20px; margin: 0">
          <span data-section-heading>O testemunho de <span class="allCaps">João</span></span> (Mt 3,1-12)
        </p>
        <div style="height: 2000px"></div>`
      scroller.appendChild(content)
      root.appendChild(scroller)
      service = create("android")
      service.show(READER)
      await settle()
      stop = service.trackScroll(scroller)
    })

    afterEach(() => {
      stop()
      root.remove()
    })

    /** Past the 20-a-second limit on working out where the reader is, and a frame. */
    const frame = () =>
      new Promise<void>((resolve) =>
        setTimeout(() => requestAnimationFrame(() => resolve()), 60),
      )
    const scrollTo = async (top: number) => {
      scroller.scrollTop = top
      scroller.dispatchEvent(new Event("scroll"))
      await frame()
    }
    const progress = () => lastCall(vi.mocked(plugin.setProgress))[0].value

    it("sends how far through the chapter the text has scrolled", async () => {
      await frame()
      expect(progress()).toBe(0)
      const end = scroller.scrollHeight - scroller.clientHeight
      await scrollTo(end / 2)
      expect(progress()).toBe(0.5)
      await scrollTo(end)
      expect(progress()).toBe(1)
    })

    it("follows the pages across, in paged view", async () => {
      const pages = document.createElement("div")
      pages.style.cssText = "width: 200px; overflow-x: scroll"
      pages.innerHTML = `<div style="width: 1000px; height: 10px"></div>`
      content.replaceChildren(pages)
      pages.scrollLeft = 200
      pages.dispatchEvent(new Event("scroll"))
      await frame()
      expect(progress()).toBe(0.25)
    })

    // Génesis 1 and 2 overhang the reader's width by a few pixels: the line
    // read that sideways scroll, which never moved, and stayed at 0.
    it("follows the text down when it also overhangs a few pixels across", async () => {
      scroller.style.overflowX = "scroll"
      content.style.width = "203px"
      const end = scroller.scrollHeight - scroller.clientHeight
      expect(scroller.scrollWidth - scroller.clientWidth).toBeGreaterThan(1)
      await scrollTo(end / 2)
      expect(progress()).toBe(0.5)
    })

    it("shows the heading of the section that went up under the bar", async () => {
      await frame()
      expect(lastState().subtitle).toBeNull()

      // The first heading's bottom (150 + 20 − 100) is above the bar's edge.
      await scrollTo(100)
      expect(lastState().subtitle).toBe("O Verbo fez-se homem")

      await scrollTo(700)
      expect(lastState().subtitle).toBe("O testemunho de JOÃO")

      await scrollTo(0)
      expect(lastState().subtitle).toBeNull()
    })

    it("sends the heading once per section, not per scroll", async () => {
      await scrollTo(100)
      const calls = vi.mocked(plugin.setState).mock.calls.length
      await scrollTo(120)
      await scrollTo(140)
      expect(vi.mocked(plugin.setState).mock.calls.length).toBe(calls)
    })

    it("sends the page's colour for the bars to match", async () => {
      root.style.setProperty("--background-color", "#121212")
      service.show({ ...READER, themeMode: "dark" })
      expect(lastState().pageColor).toBe("#121212")
    })

    // In "Automático", the system's switch to dark turned the page dark
    // under bars that kept the light page's colour: a title the colour of
    // its bar, until the next scroll.
    it("sends the page's colour again when the theme changes under it", async () => {
      root.style.setProperty("--background-color", "#121212")
      root.classList.add("dark-theme")
      await settle()
      expect(lastState().pageColor).toBe("#121212")
    })

    it("takes the line and the heading away when tracking stops", async () => {
      await scrollTo(100)
      stop()
      expect(progress()).toBeNull()
      service.show(READER)
      expect(lastState().subtitle).toBeNull()
    })

    it("isn't followed in the iOS app", async () => {
      stop()
      TestBed.resetTestingModule()
      TestBed.configureTestingModule({
        providers: [
          { provide: NATIVE_CHROME_PLUGIN, useValue: plugin },
          { provide: DOCUMENT, useValue: doc },
          {
            provide: OverlayContainer,
            useValue: { getContainerElement: () => overlays },
          },
        ],
      })
      ;(Capacitor.getPlatform as Mock).mockReturnValue("ios")
      const ios = TestBed.inject(NativeChromeService)
      ios.init()
      ios.show(READER)
      plugin.setProgress.mockClear()
      stop = ios.trackScroll(scroller)
      await scrollTo(700)
      expect(plugin.setProgress).not.toHaveBeenCalled()
      expect(lastState().subtitle).toBeNull()
    })
  })

  // "Voltar para …" covered a line of text for as long as one read on.
  describe("the way back after following a reference, in the Android app", () => {
    let page: HTMLElement
    let service: NativeChromeService
    let now: number

    beforeEach(() => {
      doc["defaultView"] = window
      page = document.createElement("div")
      root.appendChild(page)
      now = 1000
      vi.spyOn(performance, "now").mockImplementation(() => now)
      service = create("android")
      service.show(READER)
    })

    afterEach(() => page.remove())

    const scrollTo = (top: number) => {
      Object.defineProperty(page, "scrollTop", {
        value: top,
        configurable: true,
      })
      page.dispatchEvent(new Event("scroll"))
    }

    it("goes once the reader has read on a screen's height", () => {
      const onReadOn = vi.fn()
      service.toast("Voltar para Mateus 5,3", {
        onReadOn,
        onTap: () => {},
        returnToPage: true,
      })
      now += 2000
      root.dispatchEvent(new Event("touchstart"))
      scrollTo(100)
      scrollTo(100 + window.innerHeight - 1)
      expect(plugin.hideToast).not.toHaveBeenCalled()
      expect(onReadOn).not.toHaveBeenCalled()
      scrollTo(100 + window.innerHeight)
      expect(plugin.hideToast).toHaveBeenCalledTimes(1)
      // Said, so a short toast over it doesn't bring it back.
      expect(onReadOn).toHaveBeenCalled()
    })

    // On a slow connection the chapter arrives long after the toast showed.
    it("leaves it up when the reader lands late, with no finger on the page", () => {
      service.toast("Voltar para o Índice", {
        onTap: () => {},
        returnToPage: true,
      })
      now += 6000
      scrollTo(0)
      scrollTo(window.innerHeight * 3)
      expect(plugin.hideToast).not.toHaveBeenCalled()
    })

    it("counts the reading from where a late landing left the page", () => {
      service.toast("Voltar para o Índice", {
        onTap: () => {},
        returnToPage: true,
      })
      now += 6000
      scrollTo(window.innerHeight * 3)
      root.dispatchEvent(new Event("touchstart"))
      scrollTo(window.innerHeight * 3 + 10)
      expect(plugin.hideToast).not.toHaveBeenCalled()
      scrollTo(window.innerHeight * 4)
      expect(plugin.hideToast).toHaveBeenCalledTimes(1)
    })

    // The reader lands on the verse as the toast shows: the app's scroll.
    it("leaves it up while the reader lands on the passage", () => {
      service.toast("Voltar para Mateus 5,3", {
        onTap: () => {},
        returnToPage: true,
      })
      scrollTo(5000)
      now += 2000
      scrollTo(5000 + window.innerHeight - 1)
      expect(plugin.hideToast).not.toHaveBeenCalled()
    })

    // Only the way back goes as the reader reads on: another toast with an
    // action stays until it is used, closed or replaced.
    it("leaves another toast with an action up", () => {
      service.toast("Marcador movido", { onTap: () => {} })
      now += 2000
      scrollTo(0)
      scrollTo(window.innerHeight * 2)
      expect(plugin.hideToast).not.toHaveBeenCalled()
    })

    it("leaves a plain toast to its own timing", () => {
      service.toast("Copiado")
      now += 2000
      scrollTo(0)
      scrollTo(window.innerHeight * 2)
      expect(plugin.hideToast).not.toHaveBeenCalled()
    })
  })

  // styles.css: the iOS app has no accent colour, and the web controls it still
  // shows (the report dialog's fields and buttons) must not keep the brown.
  describe("colours left to the web in the iOS app", () => {
    const BROWN = /#543d27|rgb\(84, 61, 39\)/i
    const tokens = [
      "--cap-brown",
      "--mat-form-field-focus-color",
      "--mat-form-field-filled-focus-active-indicator-color",
    ]
    let host: HTMLElement

    beforeEach(() => {
      host = document.createElement("div")
      document.body.appendChild(host)
    })
    afterEach(() => {
      host.remove()
      document.body.classList.remove(
        "native-chrome",
        "platform-ios",
        "platform-android",
      )
    })

    it("are brown on the web", () => {
      expect(getComputedStyle(host).getPropertyValue("--cap-brown")).toMatch(
        BROWN,
      )
    })

    it("are the text colour in the iOS app", () => {
      document.body.classList.add("native-chrome", "platform-ios")
      for (const token of tokens) {
        const value = getComputedStyle(host).getPropertyValue(token).trim()
        expect(value, token).not.toMatch(BROWN)
        expect(value, token).toBe(
          getComputedStyle(host).getPropertyValue("--text-color").trim(),
        )
      }
    })

    it("fill the iOS app's main buttons with the accent, not black", () => {
      document.body.classList.add("native-chrome", "platform-ios")
      const value = (token: string) =>
        getComputedStyle(host).getPropertyValue(token).trim()

      expect(value("--mat-button-filled-container-color")).toBe(
        value("--accent"),
      )
      expect(value("--mat-button-filled-label-text-color")).toBe(
        value("--on-accent"),
      )
    })

    // Its Material bars are the website's brown too.
    it("stay brown in the Android app", () => {
      document.body.classList.add("native-chrome", "platform-android")
      expect(getComputedStyle(host).getPropertyValue("--cap-brown")).toMatch(
        BROWN,
      )
    })
  })

  // The apps play natively: no web view shows the session.
  describe("the system media session", () => {
    const media = {
      title: "Génesis 2",
      artist: "+365 · Dia 3",
      playing: true,
      position: 10,
      duration: 200,
      rate: 1,
    }

    it("is sent once for each change, and ended with null, in the Android app", () => {
      const service = create("android")
      service.setMedia(media)
      service.setMedia({ ...media })
      expect(plugin.setMedia).toHaveBeenCalledTimes(1)
      expect(plugin.setMedia).toHaveBeenLastCalledWith({ media })
      service.setMedia({ ...media, playing: false })
      service.setMedia(null)
      expect(plugin.setMedia).toHaveBeenCalledTimes(3)
      expect(plugin.setMedia).toHaveBeenLastCalledWith({ media: null })
    })

    // iOS plays natively too (NativeAudio): its web view has no session.
    it("is sent in the iOS app too", () => {
      create("ios").setMedia(media)
      expect(plugin.setMedia).toHaveBeenCalledWith({ media })
    })
  })
})
