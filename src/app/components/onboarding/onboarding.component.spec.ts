import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { MatDialogRef } from "@angular/material/dialog"
import { BehaviorSubject } from "rxjs"
import { onTestFinished } from "vitest"
import { page } from "vitest/browser"
import type { StoreApps } from "../../config"
import { AnalyticsService } from "../../services/analytics.service"
import { PreferencesService } from "../../services/preferences.service"
import {
  type InstallBrowser,
  type InstallPlatform,
  type InstallPromptOutcome,
  PwaInstallService,
} from "../../services/pwa-install.service"
import { forceColors, systemColor } from "../../testing/forced-colors"
import { expectSelected, inLook } from "../../testing/selected-state"
import { createSpyObj, type SpyObj } from "../../testing/spy-obj"
import { STORE_APPS } from "../../tokens"
import { dropStrayDoubleTaps } from "../../utils/double-tap"
import { OnboardingComponent } from "./onboarding.component"
import {
  getInstallGuide,
  INSTALL_STEP_ID,
  ONBOARDING_STEPS,
  textSegments,
} from "./onboarding-content"

class FakePwaInstallService {
  isInstalled = false
  canPromptInstall = false
  readonly canPromptInstall$ = new BehaviorSubject<boolean>(false)
  platform: InstallPlatform = "android"
  browser: InstallBrowser = "chrome"
  detectPlatform = vi
    .fn()
    .mockName("detectPlatform")
    .mockImplementation(() => this.platform)
  detectBrowser = vi
    .fn()
    .mockName("detectBrowser")
    .mockImplementation(() => this.browser)
  promptInstall = vi
    .fn()
    .mockName("promptInstall")
    .mockResolvedValue("accepted" as InstallPromptOutcome)
}

describe("OnboardingComponent", () => {
  let fixture: ComponentFixture<OnboardingComponent>
  let component: OnboardingComponent
  let element: HTMLElement
  let pwa: FakePwaInstallService
  let dialogRefSpy: SpyObj<MatDialogRef<OnboardingComponent>>
  let analyticsSpy: SpyObj<AnalyticsService>
  /** No store listings unless a test fills them in, whatever config.ts says. */
  let apps: StoreApps

  beforeEach(async () => {
    localStorage.removeItem("appPromoSeen")
    apps = { appStoreId: "", playPackage: "" }
    pwa = new FakePwaInstallService()
    dialogRefSpy = createSpyObj("MatDialogRef", ["close"])
    analyticsSpy = createSpyObj("AnalyticsService", ["track"])
    analyticsSpy.track.mockResolvedValue(undefined)

    await TestBed.configureTestingModule({
      imports: [OnboardingComponent],
      providers: [
        { provide: MatDialogRef, useValue: dialogRefSpy },
        { provide: PwaInstallService, useValue: pwa },
        { provide: AnalyticsService, useValue: analyticsSpy },
        { provide: STORE_APPS, useValue: apps },
      ],
    }).compileComponents()
  })

  afterEach(() => localStorage.removeItem("appPromoSeen"))

  function create(): void {
    fixture = TestBed.createComponent(OnboardingComponent, {
      inferTagName: true,
    })
    component = fixture.componentInstance
    element = fixture.nativeElement
    fixture.detectChanges()
  }

  function title(): string {
    return element.querySelector(".title")?.textContent?.trim() ?? ""
  }

  function textOf(selector: string): string {
    return element.querySelector(selector)?.textContent ?? ""
  }

  function button(label: string): HTMLButtonElement | undefined {
    return Array.from(element.querySelectorAll("button")).find((candidate) =>
      candidate.textContent?.includes(label),
    )
  }

  function platformButton(label: string): HTMLButtonElement {
    const found = Array.from(
      element.querySelectorAll<HTMLButtonElement>(".platforms button"),
    ).find((candidate) => candidate.textContent?.includes(label))
    if (!found) throw new Error(`No platform button labelled ${label}`)
    return found
  }

  function goToInstallStep(): void {
    component.goTo(component.steps.length - 1)
    fixture.detectChanges()
  }

  /** The dialog as the app opens it: a panel of at most 90vh around the host. */
  function createInPanel(width = 520): void {
    create()
    // Fixed, as its overlay: not below what another spec left in the page.
    element.style.cssText = `position:fixed;top:0;left:0;width:${width}px`
    component.fit()
  }

  function footerOnScreen(): boolean {
    const next = (button("Seguinte") ?? button("Começar a ler")) as HTMLElement
    const dots = element.querySelector(".dots") as HTMLElement
    return [next, dots].every((el) => {
      const box = el.getBoundingClientRect()
      return box.top >= 0 && box.bottom <= window.innerHeight
    })
  }
  it("draws the main button and the chosen platform in the accent", () => {
    create()
    // The dialog's panel class, which styles.css colours its buttons under.
    element.classList.add("onboarding-dialog")
    const main = element.querySelector(
      ".buttons [mat-flat-button]",
    ) as HTMLElement
    const label = main.querySelector(".mdc-button__label") as HTMLElement

    expectSelected(main, "var(--card-background)", label)
    inLook({ native: true }, () => {
      expect(getComputedStyle(main).backgroundColor).toBe("rgb(250, 235, 215)")
      expect(getComputedStyle(label).color).toBe("rgb(84, 61, 39)")
    })

    goToInstallStep()
    const pressed = element.querySelector(
      '.platforms [aria-pressed="true"]',
    ) as HTMLElement
    expectSelected(
      pressed,
      "var(--card-background)",
      pressed.querySelector("span") as HTMLElement,
    )
  })

  // At 320x256 (a page zoomed to 400%) the picture and the buttons left the
  // text a 28 px window, cut after a line: the page scrolls between them.
  it("scrolls the page itself on a short screen, the footer staying in view", async () => {
    await page.viewport(320, 256)
    try {
      createInPanel(320)
      const body = element.querySelector(".body") as HTMLElement

      expect(element.classList).toContain("scroll")
      expect(body.scrollHeight).toBeGreaterThan(body.clientHeight)
      expect(footerOnScreen()).toBe(true)
    } finally {
      await page.viewport(800, 600)
    }
  })

  // 1280x500: step 1 scrolled with the footer 4 px below the fold. A smaller
  // picture and tighter type fit it instead.
  it("takes the compact layout, not a scroll, when that is what fits", async () => {
    await page.viewport(1280, 500)
    try {
      createInPanel(520)
      const body = element.querySelector(".body") as HTMLElement

      expect(element.classList).toContain("compact")
      expect(element.classList).not.toContain("scroll")
      expect(body.scrollHeight).toBeLessThanOrEqual(body.clientHeight)
      expect(footerOnScreen()).toBe(true)
    } finally {
      await page.viewport(800, 600)
    }
  })

  // Its title took the focus, and the browser scrolled it to the middle: the
  // picture was cut off the top, and so the start of the next steps.
  it("opens each step at its top on a short screen", async () => {
    await page.viewport(320, 256)
    try {
      create()
      for (let step = 1; step < component.steps.length; step++) {
        element.scrollTop = element.scrollHeight
        component.next()
        expect(element.scrollTop, `step ${step + 1}`).toBe(0)
      }
    } finally {
      await page.viewport(800, 600)
    }
  })

  // «Seguinte» and «Saltar» were below the fold of a phone on its side.
  it("keeps its buttons in sight on a phone on its side", async () => {
    await page.viewport(740, 360)
    try {
      createInPanel(520)

      expect(footerOnScreen()).toBe(true)
    } finally {
      await page.viewport(800, 600)
    }
  })

  it("keeps the full layout where it fits", async () => {
    await page.viewport(1280, 800)
    try {
      createInPanel(520)

      expect(element.classList).not.toContain("compact")
      expect(element.classList).not.toContain("scroll")
      expect(footerOnScreen()).toBe(true)
    } finally {
      await page.viewport(800, 600)
    }
  })

  // The install list scrolled in a fixed 300 px box on every screen.
  it("sizes the install step to the room instead of a fixed box", async () => {
    await page.viewport(1280, 800)
    try {
      createInPanel(520)
      goToInstallStep()
      const body = element.querySelector(".body") as HTMLElement

      expect(getComputedStyle(body).maxHeight).toBe("none")
      expect(body.clientHeight).toBeGreaterThanOrEqual(body.scrollHeight)
      expect(footerOnScreen()).toBe(true)
    } finally {
      await page.viewport(800, 600)
    }
  })

  // Blind playtest: the dialog's buttons showed no keyboard focus.
  it("rings its buttons on keyboard focus", () => {
    create()
    const next = button("Seguinte") as HTMLButtonElement
    next.focus({ focusVisible: true } as FocusOptions)
    expect(next.matches(":focus-visible")).toBe(true)
    expect(getComputedStyle(next).outlineStyle).toBe("solid")
    expect(getComputedStyle(next).outlineWidth).toBe("2px")
  })

  // The install step's window met the text mid-line («Instalar a partir do
  // navegador» showing half): it fades out, and the end clears the fade.
  it("fades the install step's foot, and scrolls its last line clear of the fade", async () => {
    await page.viewport(1280, 800)
    try {
      create()
      element.style.width = "520px"
      goToInstallStep()
      const body = element.querySelector(".body") as HTMLElement
      expect(getComputedStyle(body).maskImage).toContain("linear-gradient")

      body.scrollTop = body.scrollHeight
      const last = body.lastElementChild as HTMLElement
      expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        body.getBoundingClientRect().bottom - 26, // the fade's 28px, to the pixel
      )
    } finally {
      await page.viewport(800, 600)
    }
  })

  // At large text the other steps are cut above the dots too: the same fade
  // says there is more.
  it("fades the foot of every step, for text that outgrows it", async () => {
    // A short phone, where a step's text is cut above the dots.
    await page.viewport(360, 560)
    onTestFinished(() => page.viewport(800, 600))
    create()
    const first = element.querySelector(".body") as HTMLElement
    expect(first.scrollHeight).toBeGreaterThan(first.clientHeight)
    for (let i = 0; i < component.steps.length; i++) {
      component.goTo(i)
      fixture.detectChanges()
      const body = element.querySelector(".body") as HTMLElement
      expect(getComputedStyle(body).maskImage).toContain("linear-gradient")
    }
  })

  it("shows the app logo on the welcome step and an icon afterwards", () => {
    create()

    const logo = element.querySelector<HTMLImageElement>(".hero-logo")
    expect(logo?.getAttribute("src")).toBe("icons/512X512_REDONDO.png")
    expect(element.querySelector(".hero-icon")).toBeNull()

    component.next()

    expect(element.querySelector(".hero-logo")).toBeNull()
    expect(textOf(".hero-icon")).toContain("menu_book")
  })

  describe("ringing the button a step names", () => {
    const targets: HTMLElement[] = []

    function headerButton(
      key: string,
      box: { left: number; top: number; width: number; height: number },
    ): HTMLElement {
      const target = document.createElement("button")
      target.dataset["tour"] = key
      Object.assign(target.style, {
        position: "fixed",
        left: `${box.left}px`,
        top: `${box.top}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
      })
      document.body.append(target)
      targets.push(target)
      return target
    }

    function ring(): HTMLElement {
      const found = element.querySelector<HTMLElement>(".tour-ring")
      if (!found) throw new Error("No ring")
      return found
    }

    /** The dialog sits below the header, as it does centred on a phone. */
    function createBelowHeader(): void {
      create()
      Object.assign(element.style, {
        position: "fixed",
        top: "120px",
        left: "100px",
        width: "400px",
      })
    }

    afterEach(() => {
      for (const target of targets.splice(0)) target.remove()
    })

    it("rings the passage button on the book step, above the dialog", () => {
      headerButton("passage", { left: 300, top: 8, width: 160, height: 40 })
      createBelowHeader()
      expect(ring().matches(":popover-open")).toBe(false)

      component.goTo(1)

      expect(component.step.id).toBe("books")
      expect(ring().matches(":popover-open")).toBe(true)
      const box = ring().getBoundingClientRect()
      expect([box.left, box.top, box.width, box.height]).toEqual([
        296, 4, 168, 48,
      ])
    })

    it("moves to the search button, then away on the install step", () => {
      headerButton("passage", { left: 300, top: 8, width: 160, height: 40 })
      headerButton("search", { left: 740, top: 8, width: 40, height: 40 })
      createBelowHeader()

      component.goTo(2)
      expect(component.step.id).toBe("tools")
      expect(ring().getBoundingClientRect().left).toBe(736)

      component.goTo(component.steps.length - 1)
      expect(ring().matches(":popover-open")).toBe(false)
    })

    it("leaves the welcome step unringed", () => {
      headerButton("passage", { left: 300, top: 8, width: 160, height: 40 })
      createBelowHeader()
      component.goTo(1)

      component.goTo(0)

      expect(ring().matches(":popover-open")).toBe(false)
    })

    // On a short screen the dialog reaches up over the header.
    it("hides the ring where it would cover the dialog", () => {
      headerButton("passage", { left: 300, top: 130, width: 160, height: 40 })
      createBelowHeader()

      component.goTo(1)

      expect(ring().matches(":popover-open")).toBe(false)
    })

    // The apps draw their bars natively: no web header to point to.
    it("goes without when the header isn't there", () => {
      createBelowHeader()

      component.goTo(1)

      expect(ring().matches(":popover-open")).toBe(false)
    })

    function backdrop(): HTMLElement {
      const shade = document.createElement("div")
      shade.className = "onboarding-backdrop"
      Object.assign(shade.style, { position: "fixed", inset: "0" })
      document.body.append(shade)
      targets.push(shade)
      return shade
    }

    // The button shows as it is, not under the shade.
    it("cuts the backdrop open over the ringed button", () => {
      headerButton("passage", { left: 300, top: 8, width: 160, height: 40 })
      const shade = backdrop()
      createBelowHeader()

      component.goTo(1)
      expect(shade.style.clipPath).toMatch(/^path\(evenodd/)

      component.goTo(0)
      expect(shade.style.clipPath).toBe("")
    })

    // Through the hole a tap would open the picker behind the dialog.
    it("keeps the button out of reach while the dialog is open", () => {
      const target = headerButton("passage", {
        left: 300,
        top: 8,
        width: 160,
        height: 40,
      })
      backdrop()
      createBelowHeader()

      component.goTo(1)

      expect(document.elementFromPoint(380, 28)).toBe(ring())
      expect(document.elementFromPoint(380, 28)).not.toBe(target)
    })

    // On the home page the button's label cycles and its width with it.
    it("follows the button when the button itself changes width", async () => {
      const target = headerButton("passage", {
        left: 300,
        top: 8,
        width: 160,
        height: 40,
      })
      createBelowHeader()
      component.goTo(1)

      target.style.width = "300px"

      await vi.waitFor(() =>
        expect(ring().getBoundingClientRect().width).toBe(308),
      )
    })

    it("follows the button when the window resizes", () => {
      const target = headerButton("passage", {
        left: 300,
        top: 8,
        width: 160,
        height: 40,
      })
      createBelowHeader()
      component.goTo(1)

      target.style.left = "200px"
      window.dispatchEvent(new Event("resize"))

      expect(ring().getBoundingClientRect().left).toBe(196)
    })
  })

  it("starts on the welcome step with one dot per step", () => {
    create()

    expect(title()).toContain("Bem-vindo")
    expect(element.querySelector(".step-count")).toBeNull()
    expect(element.querySelectorAll(".dot").length).toBe(
      ONBOARDING_STEPS.length,
    )
    expect(button("Saltar")).toBeDefined()
    expect(button("Seguinte")).toBeDefined()
    expect(button("Anterior")).toBeUndefined()
  })

  // A double tap on «Seguinte», the same button at every step, skipped one.
  it("moves a single step by a double tap", () => {
    create()
    const stop = dropStrayDoubleTaps(document)
    document.body.append(element)
    const tap = () =>
      button("Seguinte")?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, detail: 1 }),
      )
    tap()
    fixture.detectChanges()
    tap()
    fixture.detectChanges()
    stop()
    expect(title()).toBe("Escolher um livro")
  })

  it("moves forwards and backwards through the steps", () => {
    create()

    button("Seguinte")?.click()
    fixture.detectChanges()
    expect(title()).toBe("Escolher um livro")
    expect(button("Saltar")).toBeUndefined()

    button("Anterior")?.click()
    fixture.detectChanges()
    expect(title()).toContain("Bem-vindo")

    component.back()
    expect(component.index).toBe(0)
  })

  it("repaints when a step dot is clicked, without an external change detection pass", () => {
    create()
    const dots = element.querySelectorAll<HTMLButtonElement>(".dot")

    dots[2].click()

    expect(title()).toBe("Encontrar uma passagem")
    expect(dots[2].classList).toContain("active")
    expect(dots[2].getAttribute("aria-current")).toBe("step")
  })

  // Windows' contrast themes painted the dots in the dialog's own colour.
  describe("in a forced-colours mode", () => {
    // Headless Chrome follows the Mac's theme: set each case's, then restore.
    let wasDark = false
    beforeEach(() => {
      wasDark = document.documentElement.classList.contains("dark-theme")
    })

    afterEach(async () => {
      await forceColors(false)
      document.documentElement.classList.toggle("dark-theme", wasDark)
    })

    const dotColors = () =>
      Array.from(
        element.querySelectorAll(".dot"),
        (dot) => getComputedStyle(dot, "::before").backgroundColor,
      )

    for (const dark of [false, true]) {
      it(`keeps the dots, the current one marked${dark ? ", dark" : ""}`, async () => {
        document.documentElement.classList.toggle("dark-theme", dark)
        // Before the dots are drawn: their colours would transition to it.
        await forceColors(true)
        create()

        const [current, ...others] = dotColors()
        expect(current).toBe(systemColor("Highlight"))
        for (const other of others) {
          expect(other).toBe(systemColor("CanvasText"))
        }
      })
    }
  })

  describe("keyboard navigation", () => {
    const windowListener = vi.fn().mockName("windowKeydown")

    beforeEach(() => {
      windowListener.mockClear()
      window.addEventListener("keydown", windowListener)
    })

    afterEach(() => {
      window.removeEventListener("keydown", windowListener)
    })

    function press(target: EventTarget, key: string): KeyboardEvent {
      const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
      })
      target.dispatchEvent(event)
      fixture.detectChanges()
      return event
    }

    it("turns steps with the arrow keys even when focus sits on the dialog container", () => {
      create()

      // The dialog focuses its container, an ancestor of the component.
      press(document.body, "ArrowRight")
      expect(component.index).toBe(1)

      press(document.body, "ArrowLeft")
      expect(component.index).toBe(0)
    })

    it("keeps the arrow keys from reaching the reader behind the dialog", () => {
      create()

      const event = press(element, "ArrowRight")

      expect(event.defaultPrevented).toBe(true)
      expect(windowListener).not.toHaveBeenCalled()
    })

    it("leaves other keys alone", () => {
      create()

      const event = press(element, "Enter")

      expect(event.defaultPrevented).toBe(false)
      expect(windowListener).toHaveBeenCalled()
      expect(component.index).toBe(0)
    })

    it("leaves the arrow keys to the platform switcher when it has focus, but still keeps them from the reader", () => {
      create()
      goToInstallStep()
      const installIndex = component.index

      const event = press(platformButton("Android"), "ArrowLeft")

      expect(component.index).toBe(installIndex)
      expect(event.defaultPrevented).toBe(false)
      expect(windowListener).not.toHaveBeenCalled()
    })

    it("moves focus to the new step's heading so screen readers announce it", () => {
      create()

      press(document.body, "ArrowRight")

      expect(document.activeElement?.id).toBe("onboarding-title")
      expect(document.activeElement?.textContent).toContain("Escolher um livro")
    })
  })

  it("ends on the install step and finishes from there", () => {
    create()
    goToInstallStep()

    expect(title()).toBe("Instalar a aplicação")
    expect(button("Seguinte")).toBeUndefined()

    button("Começar a ler")?.click()

    expect(dialogRefSpy.close).toHaveBeenCalledWith({
      completed: true,
      lastStep: INSTALL_STEP_ID,
    })
  })

  it("closes without completing when skipped", () => {
    create()
    ;(element.querySelector(".close") as HTMLButtonElement).click()

    expect(dialogRefSpy.close).toHaveBeenCalledWith({
      completed: false,
      lastStep: "welcome",
    })
  })

  it("omits the install step when the app already runs installed", () => {
    pwa.isInstalled = true
    create()

    expect(component.steps.length).toBe(ONBOARDING_STEPS.length - 1)
    expect(component.steps.some((step) => step.id === INSTALL_STEP_ID)).toBe(
      false,
    )
    expect(element.querySelectorAll(".dot").length).toBe(
      ONBOARDING_STEPS.length - 1,
    )

    goToInstallStep()
    expect(button("Começar a ler")).toBeDefined()
    expect(element.querySelector(".platforms")).toBeNull()
  })

  it("preselects the detected platform and tailors the guide to the browser", () => {
    pwa.platform = "ios"
    pwa.browser = "safari"
    create()
    goToInstallStep()

    expect(platformButton("iPhone / iPad").getAttribute("aria-pressed")).toBe(
      "true",
    )
    expect(platformButton("Android").getAttribute("aria-pressed")).toBe("false")
    expect(textOf(".guide")).toContain("Adicionar ao ecrã principal")
    expect(textOf(".guide")).toContain("Safari")
    expect(textOf(".note")).toContain("iPad")
  })

  // The browser's own buttons, drawn as their icon rather than described.
  it("draws Safari's buttons as icons, named for screen readers", () => {
    pwa.platform = "ios"
    pwa.browser = "safari"
    create()
    goToInstallStep()

    const icons = Array.from(
      element.querySelectorAll<HTMLElement>(
        ".guide .inline-icon, .note .inline-icon",
      ),
    ).map((icon) => icon.textContent?.trim())
    expect(icons).toEqual(["menu", "ios_share", "ios_share"])

    const firstStep = element.querySelector(".guide li") as HTMLElement
    const hidden = Array.from(
      firstStep.querySelectorAll(".visually-hidden"),
    ).map((label) => label.textContent?.trim())
    expect(hidden).toEqual(["menu", "Partilhar"])
    for (const icon of Array.from(firstStep.querySelectorAll(".inline-icon"))) {
      expect(icon.getAttribute("aria-hidden")).toBe("true")
    }
    expect(textOf(".guide")).not.toContain("[[")
    expect(textOf(".note")).not.toContain("[[")
    expect(textOf(".guide")).not.toContain("quadrado com uma seta")
  })

  it("shows generic instructions when browsing another platform, repainting on the plain button click", () => {
    create()
    goToInstallStep()

    platformButton("Computador").click()

    expect(platformButton("Computador").getAttribute("aria-pressed")).toBe(
      "true",
    )
    expect(textOf(".guide")).toContain("barra de endereço")
    for (const browser of ["Chrome:", "Edge:", "Safari", "Firefox:"]) {
      expect(textOf(".guide")).toContain(browser)
    }
    // A space between each browser's name and its step.
    const steps = Array.from(element.querySelectorAll(".guide li")).map(
      (li) => li.textContent?.replace(/\s+/g, " ") ?? "",
    )
    expect(steps.some((text) => text.includes("Chrome: Clique"))).toBe(true)
    expect(steps.some((text) => text.includes("Firefox: No Windows"))).toBe(
      true,
    )

    platformButton("iPhone / iPad").click()
    expect(textOf(".guide")).toContain("barra de endereço do Safari")
  })

  it("says which browser the Android guide assumes when browsed from another device", () => {
    pwa.platform = "desktop"
    pwa.browser = "safari"
    create()
    goToInstallStep()

    platformButton("Android").click()

    expect(textOf(".guide")).toContain("Chrome")
    expect(textOf(".note")).toContain("Samsung Internet")
  })

  it("offers the one-tap install only for the device in hand", () => {
    pwa.canPromptInstall = true
    create()
    goToInstallStep()

    expect(button("Instalar agora")).toBeDefined()

    platformButton("iPhone / iPad").click()
    expect(button("Instalar agora")).toBeUndefined()

    platformButton("Android").click()
    expect(button("Instalar agora")).toBeDefined()
  })

  it("picks up an install prompt that arrives while the wizard is open", () => {
    create()
    goToInstallStep()
    expect(button("Instalar agora")).toBeUndefined()

    pwa.canPromptInstall = true
    pwa.canPromptInstall$.next(true)
    fixture.detectChanges()

    expect(button("Instalar agora")).toBeDefined()
  })

  it("runs the native prompt and confirms the installation", async () => {
    pwa.canPromptInstall = true
    create()
    goToInstallStep()

    button("Instalar agora")?.click()
    await fixture.whenStable()
    fixture.detectChanges()

    expect(pwa.promptInstall).toHaveBeenCalled()
    expect(analyticsSpy.track).toHaveBeenCalledWith("pwa_install_prompt", {
      outcome: "accepted",
      installPlatform: "android",
    })
    expect(textOf(".install-done")).toContain("foi instalada")
    expect(button("Instalar agora")).toBeUndefined()
    expect(element.querySelector(".guide")).toBeNull()
  })

  it("confirms the installation only on the platform it happened on", async () => {
    pwa.canPromptInstall = true
    create()
    goToInstallStep()
    button("Instalar agora")?.click()
    await fixture.whenStable()

    component.selectPlatform("ios")
    fixture.detectChanges()
    expect(element.querySelector(".install-done")).toBeNull()
    expect(element.querySelector(".guide")).not.toBeNull()

    component.selectPlatform("android")
    fixture.detectChanges()
    expect(textOf(".install-done")).toContain("foi instalada")
  })

  it("keeps the manual steps when the user dismisses the native prompt", async () => {
    pwa.canPromptInstall = true
    pwa.promptInstall.mockResolvedValue("dismissed" as InstallPromptOutcome)
    create()
    goToInstallStep()

    button("Instalar agora")?.click()
    await fixture.whenStable()
    fixture.detectChanges()

    expect(component.installOutcome).toBe("dismissed")
    expect(element.querySelector(".install-done")).toBeNull()
    expect(element.querySelector(".guide")).not.toBeNull()
  })

  describe("with the apps in the stores", () => {
    beforeEach(() => {
      apps.appStoreId = "6740000000"
      apps.playPackage = "org.capuchinhos.biblia"
    })

    const storeButton = () =>
      element.querySelector<HTMLAnchorElement>("a.store-badge")

    /** The badge's alt text, which is the link's name. */
    const badgeName = () =>
      storeButton()?.querySelector("img")?.getAttribute("alt")

    const promptSeen = () =>
      TestBed.inject(PreferencesService).getAppPromoSeen()

    /** The website's own install, folded under the store's badge. */
    const webInstall = () =>
      element.querySelector<HTMLDetailsElement>("details.web-install")

    it("sends Android visitors to Google Play first", () => {
      pwa.canPromptInstall = true
      create()
      goToInstallStep()

      const link = storeButton()
      expect(badgeName()).toBe("Obter no Google Play")
      expect(link?.querySelector("img")?.getAttribute("src")).toBe(
        "imgs/badges/google-play-pt.png",
      )
      expect(link?.getAttribute("href")).toBe(
        "https://play.google.com/store/apps/details?id=org.capuchinhos.biblia&referrer=utm_source%3Dweb%26utm_medium%3Donboarding",
      )
      expect(link?.target).toBe("_blank")
      expect(link?.rel).toBe("noopener")
    })

    it("fetches both stores' badges as it opens, so they don't pop in", () => {
      const fetched: string[] = []
      vi.stubGlobal(
        "Image",
        class {
          set src(url: string) {
            fetched.push(url)
          }
        },
      )
      create()

      expect(fetched.sort()).toEqual([
        "imgs/badges/app-store-pt-pt.svg",
        "imgs/badges/google-play-pt.png",
      ])
    })

    it("keeps the website's install under the badge, folded away", () => {
      pwa.canPromptInstall = true
      create()
      goToInstallStep()

      const details = webInstall()
      expect(details?.open).toBe(false)
      expect(details?.querySelector("summary")?.textContent).toContain(
        "Instalar a partir do navegador",
      )
      expect(details?.querySelector(".guide")?.textContent).toContain(
        "Instalar aplicação",
      )
      expect(details?.contains(button("Instalar agora") ?? null)).toBe(true)
      // Nothing of it outside the fold.
      expect(element.querySelectorAll(".guide").length).toBe(1)
    })

    it("still installs the website from the fold", async () => {
      pwa.canPromptInstall = true
      create()
      goToInstallStep()
      webInstall()?.querySelector("summary")?.click()
      expect(webInstall()?.open).toBe(true)

      button("Instalar agora")?.click()
      await fixture.whenStable()
      fixture.detectChanges()

      expect(pwa.promptInstall).toHaveBeenCalled()
      expect(
        webInstall()?.querySelector(".install-done")?.textContent,
      ).toContain("foi instalada")
    })

    // Large enough to tap and read in the dialog; Apple's least is 40px.
    it("shows the store's badge 56px tall", () => {
      create()
      goToInstallStep()

      const badge = storeButton()?.querySelector("img") as HTMLImageElement
      expect(getComputedStyle(badge).height).toBe("56px")
    })

    it("sends iPhone and iPad visitors to the App Store", () => {
      pwa.platform = "ios"
      pwa.browser = "safari"
      create()
      goToInstallStep()

      expect(badgeName()).toBe("Descarregar na App Store")
      expect(storeButton()?.querySelector("img")?.getAttribute("src")).toBe(
        "imgs/badges/app-store-pt-pt.svg",
      )
      expect(storeButton()?.getAttribute("href")).toBe(
        "https://apps.apple.com/app/id6740000000",
      )
      expect(webInstall()?.querySelector(".guide")?.textContent).toContain(
        "barra do Safari",
      )
    })

    it("keeps the website's install on a computer, with each phone's store a tap away", () => {
      pwa.platform = "desktop"
      create()
      goToInstallStep()

      expect(storeButton()).toBeNull()
      expect(webInstall()).toBeNull()
      expect(element.querySelector(".guide")).not.toBeNull()

      platformButton("Android").click()
      expect(badgeName()).toContain("Google Play")
    })

    it("keeps the website's install on a platform whose listing is still empty", () => {
      apps.playPackage = ""
      create()
      goToInstallStep()

      expect(storeButton()).toBeNull()
      expect(element.querySelector(".guide")).not.toBeNull()

      platformButton("iPhone / iPad").click()
      expect(badgeName()).toContain("App Store")
    })

    it("counts the store as shown once the install step offers it for the device in hand", () => {
      create()
      expect(promptSeen()).toBe(false)

      goToInstallStep()
      expect(promptSeen()).toBe(true)
    })

    it("doesn't count another device's store as shown", () => {
      pwa.platform = "desktop"
      create()
      goToInstallStep()

      platformButton("Android").click()
      expect(promptSeen()).toBe(false)
    })

    it("counts a tap on the store button", () => {
      create()
      goToInstallStep()

      const link = storeButton() as HTMLAnchorElement
      // Keep the test page where it is.
      link.addEventListener("click", (event) => event.preventDefault())
      link.click()

      expect(analyticsSpy.track).toHaveBeenCalledWith("app_store_open", {
        store: "play",
        source: "onboarding",
      })
    })
  })

  describe("footer layout", () => {
    function rect(selector: string): DOMRect {
      const found = element.querySelector(selector)
      if (!found) throw new Error(`No ${selector}`)
      return found.getBoundingClientRect()
    }

    /** Lays out every step in a dialog `width` wide. */
    function eachStep(width: number, check: (stepId: string) => void): void {
      create()
      element.style.width = `${width}px`
      component.steps.forEach((step, i) => {
        component.goTo(i)
        fixture.detectChanges()
        check(step.id)
      })
    }

    // On a 360px Android phone the first step's buttons fitted beside the
    // dots and the next step's wrapped under them, so they jumped between rows.
    it("gives the dots and the buttons a row each on every step of a phone-width dialog", () => {
      pwa.isInstalled = true // the four steps of the Android app

      eachStep(331, (stepId) => {
        const footer = rect(".actions")
        const dots = element.querySelectorAll(".dot")
        const firstDot = dots[0].getBoundingClientRect()
        const lastDot = dots[dots.length - 1].getBoundingClientRect()
        const [secondary, primary] = Array.from(
          element.querySelectorAll(".buttons button"),
          (candidate) => candidate.getBoundingClientRect(),
        )

        expect(secondary.top, stepId).toBeGreaterThanOrEqual(firstDot.bottom)
        expect(
          firstDot.left - footer.left,
          `${stepId}: dots centred`,
        ).toBeCloseTo(footer.right - lastDot.right, 0)
        expect(
          secondary.left - footer.left,
          `${stepId}: buttons at the edges`,
        ).toBeCloseTo(footer.right - primary.right, 0)
      })
    })

    it("keeps the dots and the buttons on one row in a wider dialog", () => {
      eachStep(520, (stepId) => {
        expect(rect(".buttons").top, stepId).toBeLessThan(rect(".dots").bottom)
      })
    })
  })
})

describe("textSegments", () => {
  it("splits a step around its [[icon]] markers", () => {
    expect(
      textSegments("Toque em [[ios_share]] e depois em «Partilhar»."),
    ).toEqual([
      { kind: "text", text: "Toque em " },
      { kind: "icon", icon: "ios_share", label: "Partilhar" },
      { kind: "text", text: " e depois em «Partilhar»." },
    ])
    expect(textSegments("[[menu]]")).toEqual([
      { kind: "icon", icon: "menu", label: "menu" },
    ])
  })

  it("leaves plain text, and markers it doesn't know, as they are", () => {
    expect(textSegments("Toque no menu ⋮.")).toEqual([
      { kind: "text", text: "Toque no menu ⋮." },
    ])
    expect(textSegments("A [[nope]] B")).toEqual([
      { kind: "text", text: "A [[nope]] B" },
    ])
  })
})

describe("getInstallGuide", () => {
  it("lists every desktop browser, with the detected one first", () => {
    const labels = (browser: InstallBrowser | null) =>
      getInstallGuide("desktop", browser).steps.map((step) => step.label)

    expect(labels("safari")).toEqual([
      "Safari (macOS 14 ou superior)",
      "Chrome",
      "Edge",
      "Firefox",
      undefined,
    ])
    expect(labels("firefox")[0]).toBe("Firefox")
    expect(labels(null)[0]).toBe("Chrome")
    expect(labels("other")[0]).toBe("Chrome")

    const steps = getInstallGuide("desktop", "chrome").steps
    expect(steps[0].text).toContain("Transmitir, guardar e partilhar")
    expect(steps.at(-1)?.text).toContain("confirme em «Instalar»")
  })

  it("tailors Android instructions to the browser", () => {
    expect(getInstallGuide("android", "firefox").steps[0].text).toContain(
      "Firefox",
    )
    expect(getInstallGuide("android", "edge").steps[0].text).toContain("Edge")
    const chrome = getInstallGuide("android", "chrome")
    expect(chrome.steps[0].text).toContain("Chrome")
    expect(chrome.steps[1].text).toContain("Instalar aplicação")
    expect(chrome.note).toBeUndefined()
  })

  // Checked against Chrome's own strings (Oct 2026): the menu item, then a
  // choice where only «Instalar» installs; a shortcut just opens Chrome.
  it("names Chrome's current menu item and steers past «Criar atalho»", () => {
    const [menu, item, confirm] = getInstallGuide("android", "chrome").steps

    expect(menu.text).toContain("⋮")
    expect(item.text).toContain("«Instale e crie um atalho»")
    expect(item.text).toContain("«Adicionar ao ecrã principal»")
    expect(confirm.text).toContain("«Instalar», não «Criar atalho»")
    // Firefox and Edge keep their own confirmation.
    expect(getInstallGuide("android", "firefox").steps[2].text).toContain(
      "Confirme em «Instalar»",
    )
  })

  // Checked in Safari on iOS 27: Share sits in the address bar's ≡ menu and
  // «Adicionar ao ecrã principal» behind «Ver mais». Apple's iOS 26 guide
  // adds the bottom/top tab layouts, which keep a Share button.
  it("walks the iPhone through Safari's ≡ menu and «Ver mais»", () => {
    const guide = getInstallGuide("ios", "safari")
    const [share, add, confirm] = guide.steps

    expect(share.text).toContain("[[menu]]")
    expect(share.text).toContain("«Partilhar»")
    expect(share.text).toContain("Se vir [[ios_share]]")
    expect(share.text).not.toContain("versões anteriores")
    expect(add.text).toContain("«Adicionar ao ecrã principal»")
    expect(add.text).toContain("se não a vir, toque em «Ver mais»")
    // iOS before 26 has no «Abrir como aplicação web».
    expect(confirm.text).toContain(
      "Se aparecer a opção «Abrir como aplicação web»",
    )
    expect(confirm.text).toContain("«Adicionar»")
    expect(guide.note).toContain("canto superior direito")
    expect(getInstallGuide("ios", "chrome").steps[1].text).toContain(
      "«Ver mais»",
    )
  })

  it("uses the desktop browsers' own wording, and installs from Firefox on Windows", () => {
    const step = (browser: InstallBrowser) =>
      getInstallGuide("desktop", browser).steps[0]

    expect(step("chrome").text).toContain("«Instalar página como app…»")
    expect(step("edge").text).toContain(
      "«Instale este site como uma aplicação»",
    )
    expect(step("edge").text).toContain("«Definições e muito mais»")

    const firefox = step("firefox").text
    expect(firefox).toContain("Windows (Firefox 143 ou superior;")
    expect(firefox).toContain(
      "150 ou superior se o instalou a partir da Microsoft Store",
    )
    expect(firefox).toContain("barra de tarefas")
    expect(firefox).toContain("No macOS e no Linux")
    expect(firefox).not.toContain("Não suporta")
    // Only an installed app keeps the Bible.
    expect(firefox).not.toContain("sem ligação")

    // Firefox installs at once, so the shared confirmation is conditional.
    const steps = getInstallGuide("desktop", "firefox").steps
    expect(steps[steps.length - 1].text).toMatch(
      /^Se o navegador pedir, confirme em «Instalar»/,
    )
  })

  it("says which browser the Android steps assume when the browser is unknown", () => {
    for (const browser of [null, "other"] as const) {
      const guide = getInstallGuide("android", browser)
      expect(guide.steps).toBe(getInstallGuide("android", "chrome").steps)
      expect(guide.note).toContain("Chrome")
      expect(guide.note).toContain("Samsung Internet")
    }
  })

  it("points non-Safari iOS browsers at the share menu with a Safari fallback", () => {
    const guide = getInstallGuide("ios", "chrome")

    expect(guide.steps[1].text).toContain("iOS 16.4")
    expect(guide.note).toContain("Safari")
    expect(getInstallGuide("ios", null)).toBe(getInstallGuide("ios", "safari"))
  })
})
