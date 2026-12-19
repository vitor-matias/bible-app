import { Component } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { MatButton, MatIconButton } from "@angular/material/button"
import { MatSnackBar } from "@angular/material/snack-bar"
import { provideNoopAnimations } from "@angular/platform-browser/animations"
import { page } from "vitest/browser"
import { RIBBON_COLORS } from "./services/bookmark-ribbons.service"
import { contrastRatio } from "./testing/contrast"
import { moreContrast } from "./testing/forced-colors"

// Rules in src/styles.css that reach across components.
describe("global styles", () => {
  @Component({ template: "" })
  class HostComponent {}

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideNoopAnimations()],
    })
    document.documentElement.style.setProperty("--app-inset-bottom", "100px")
  })

  afterEach(() => {
    TestBed.inject(MatSnackBar).dismiss()
    document.documentElement.style.removeProperty("--app-inset-bottom")
  })

  // Swapping in the reader's font (then PT Serif) rewrapped the prerendered
  // chapter once it was on screen, which alone made for a CLS of 0.75 on /gn/1.
  it("doesn't zoom on a double tap, while pinching still can", () => {
    expect(getComputedStyle(document.documentElement).touchAction).toBe(
      "manipulation",
    )
  })

  it("does not swap the reader's font in after the text has painted", () => {
    const faces = Array.from(document.fonts).filter((face) =>
      face.family.includes("Literata"),
    )

    expect(faces.length).toBeGreaterThan(0)
    expect(faces.every((face) => face.display === "block")).toBe(true)
  })

  // The search result counts appeared on top of the Android navigation bar.
  it("lifts snack bars above the bottom system inset", () => {
    TestBed.createComponent(HostComponent)
    TestBed.inject(MatSnackBar).open("3 resultados", "Fechar")

    const snackBar = document.querySelector(
      ".mat-mdc-snack-bar-container",
    ) as HTMLElement
    expect(snackBar).toBeTruthy()
    expect(getComputedStyle(snackBar).marginBottom).toBe("108px")
  })

  // Wider than a phone, «Copiado» covered the selection bar's buttons.
  it("lifts a toast above the selection bar at any width", () => {
    const bar = document.createElement("div")
    bar.className = "verse-selection-bar"
    document.body.append(bar)
    TestBed.createComponent(HostComponent)
    TestBed.inject(MatSnackBar).open("Copiado")

    const toast = document.querySelector(".mat-mdc-snack-bar-container")
    expect(getComputedStyle(toast as Element).marginBottom).toBe("160px")
    // The margin lies over the bar: its taps pass through to the buttons.
    const pane = toast?.closest(".cdk-overlay-pane") as HTMLElement
    expect(getComputedStyle(pane).pointerEvents).toBe("none")
    expect(getComputedStyle(toast as Element).pointerEvents).toBe("auto")
    bar.remove()
  })

  // On a phone the way back ("Voltar para Mateus 5,1") covered the reader's
  // ‹ › chapter arrows at the foot of the screen.
  describe("over the reader's chapter arrows on a phone", () => {
    let arrow: HTMLElement

    beforeEach(async () => {
      await page.viewport(393, 600)
      arrow = document.createElement("a")
      arrow.className = "floating-nav-button"
      document.body.append(arrow)
    })

    afterEach(async () => {
      arrow.remove()
      document.body.classList.remove("native-chrome")
      await page.viewport(800, 600)
    })

    const openToast = () => {
      TestBed.createComponent(HostComponent)
      TestBed.inject(MatSnackBar).open("Voltar para Mateus 5,1", "Fechar")
      return Array.from(
        document.querySelectorAll(".mat-mdc-snack-bar-container"),
      ).at(-1) as HTMLElement
    }

    it("lifts the toast above them", () => {
      // 52px up and 48px tall, above the inset, as the arrows are.
      expect(getComputedStyle(openToast()).marginBottom).toBe("208px")
    })

    // Lifted by a margin, its pane still spanned the arrows and took their taps.
    // (Specs load no overlay positioning, so the toast is not at the foot
    // here: what takes the taps is checked instead.)
    it("leaves the arrows' taps to them", () => {
      const toast = openToast()
      const pane = toast.closest(".cdk-overlay-pane") as HTMLElement

      expect(getComputedStyle(pane).pointerEvents).toBe("none")
      expect(getComputedStyle(toast).pointerEvents).toBe("auto")
    })

    it("leaves it in place in the apps, which draw no arrows of their own", () => {
      document.body.classList.add("native-chrome")
      expect(getComputedStyle(openToast()).marginBottom).toBe("108px")
    })

    // With verses chosen the selection bar takes the foot: the arrows sat
    // on the last line above it, and «Copiado» over them.
    describe("with the selection bar showing", () => {
      let bar: HTMLElement

      beforeEach(() => {
        arrow.classList.add("next-chapter")
        bar = document.createElement("div")
        bar.className = "verse-selection-bar"
        document.body.append(bar)
      })

      afterEach(() => bar.remove())

      it("lifts the arrows and a toast above it", () => {
        expect(getComputedStyle(arrow).bottom).toBe("172px")
        expect(getComputedStyle(openToast()).marginBottom).toBe("228px")
      })

      // The bar lay over the copyright notice at a chapter's end.
      it("leaves room for the copyright notice, and hides a page's", () => {
        const notice = document.createElement("div")
        notice.className = "copyright-footer"
        document.body.append(notice)
        expect(getComputedStyle(notice).marginBottom).toBe("156px")
        expect(getComputedStyle(notice).visibility).toBe("visible")

        notice.classList.add("fixed-footer")
        expect(getComputedStyle(notice).visibility).toBe("hidden")
        notice.remove()
      })
    })

    // The auto-scroll controls, centred at the foot, covered the arrows'
    // corners at 320 px and ran beside them at 393.
    describe("with the auto-scroll controls showing", () => {
      let controls: HTMLElement

      beforeEach(() => {
        arrow.classList.add("prev-chapter")
        controls = document.createElement("div")
        controls.className = "auto-scroll-controls"
        document.body.append(controls)
      })

      afterEach(() => controls.remove())

      it("lifts the arrows above them", () => {
        // 16px up and 48px tall, as the controls are, and 20px apart: room
        // for the copyright centred between the arrows to clear them.
        expect(getComputedStyle(arrow).bottom).toBe("184px")
      })

      it("lifts a toast above the lifted arrows", () => {
        expect(getComputedStyle(openToast()).marginBottom).toBe("240px")
      })

      // With verses chosen the controls go above the selection bar, into
      // the arrows' band: at 320 px they covered the arrows' corners again.
      describe("and the selection bar", () => {
        let bar: HTMLElement

        beforeEach(() => {
          bar = document.createElement("div")
          bar.className = "verse-selection-bar"
          document.body.append(bar)
          controls.style.position = "fixed"
        })

        afterEach(() => bar.remove())

        it("lifts the controls above the bar, and the arrows above them", () => {
          // The bar 52px tall; the controls 68px up and 48px tall, 8px apart.
          expect(getComputedStyle(controls).bottom).toBe("168px")
          expect(getComputedStyle(arrow).bottom).toBe("224px")
        })

        it("lifts a toast above the arrows", () => {
          expect(getComputedStyle(openToast()).marginBottom).toBe("280px")
        })
      })
    })
  })

  // The auto-scroll controls covered the copyright notice at a chapter's end.
  it("leaves room for the copyright notice under the auto-scroll controls", () => {
    const controls = document.createElement("div")
    controls.className = "auto-scroll-controls"
    const notice = document.createElement("div")
    notice.className = "copyright-footer"
    const bar = document.createElement("div")
    document.body.append(controls, notice, bar)

    // 24px up at the most and 48px tall, above the inset.
    expect(getComputedStyle(notice).marginBottom).toBe("172px")
    // With verses chosen the controls stand 68px up, over the selection bar.
    bar.className = "verse-selection-bar"
    expect(getComputedStyle(notice).marginBottom).toBe("224px")

    // A page's notice is fixed, and the apps draw their own controls.
    bar.className = ""
    notice.classList.add("fixed-footer")
    expect(getComputedStyle(notice).marginBottom).toBe("0px")
    notice.classList.remove("fixed-footer")
    document.body.classList.add("native-chrome")
    expect(getComputedStyle(notice).marginBottom).toBe("0px")

    document.body.classList.remove("native-chrome")
    for (const element of [controls, notice, bar]) element.remove()
  })

  // In the light theme the action ("OK", "Fechar") was black on the dark
  // snackbar: its label is a span, which a global rule paints the text colour
  // instead of the snackbar's button colour. (Specs run without the Material
  // theme, so the colour is set here.)
  it("paints a snack bar's action in the snack bar's button colour", () => {
    TestBed.createComponent(HostComponent)
    TestBed.inject(MatSnackBar).open("Não foi possível carregar.", "OK")

    // The one just opened: earlier specs' may still be on the page.
    const container = Array.from(
      document.querySelectorAll(".mat-mdc-snack-bar-container"),
    ).at(-1) as HTMLElement
    container.style.setProperty(
      "--mat-snack-bar-button-color",
      "rgb(226, 192, 163)",
    )
    const label = container.querySelector(".mdc-button__label") as HTMLElement

    expect(getComputedStyle(label).color).toBe("rgb(226, 192, 163)")
  })

  // Opened offline, the iOS app's "Tentar novamente" was dark brown with dark
  // text: styles.css set the --mdc-filled-button-* names, which Material 22
  // no longer reads, and the span rule painted the label the text colour.
  describe("the retry button when the Bible can't load", () => {
    // Disabled while a retry runs ("A tentar…").
    @Component({
      imports: [MatButton],
      template: `<div class="books-unavailable">
        <button type="button" mat-flat-button>Tentar novamente</button>
        <button type="button" mat-flat-button disabled>A tentar…</button>
      </div>`,
    })
    class RetryHostComponent {}

    let wasDark: boolean
    beforeEach(() => {
      wasDark = document.documentElement.classList.contains("dark-theme")
    })
    afterEach(() => {
      document.body.classList.remove("native-chrome", "platform-ios")
      document.documentElement.classList.toggle("dark-theme", wasDark)
    })

    for (const ios of [false, true]) {
      for (const dark of [false, true]) {
        it(`fills with the accent and stays legible ${
          ios ? "in the iOS app" : "on the web"
        }, ${dark ? "dark" : "light"}`, () => {
          document.body.classList.toggle("native-chrome", ios)
          document.body.classList.toggle("platform-ios", ios)
          document.documentElement.classList.toggle("dark-theme", dark)
          const fixture = TestBed.createComponent(RetryHostComponent)
          fixture.detectChanges()
          const [retry, retrying] = Array.from(
            fixture.nativeElement.querySelectorAll("button"),
          ) as HTMLElement[]
          const probe = document.createElement("div")
          fixture.nativeElement.appendChild(probe)
          const resolve = (value: string) => {
            probe.style.color = value
            return getComputedStyle(probe).color
          }
          const fill = (button: HTMLElement) =>
            getComputedStyle(button).backgroundColor
          const label = (button: HTMLElement) =>
            getComputedStyle(
              button.querySelector(".mdc-button__label") as HTMLElement,
            ).color

          // Brown on the web, the text colour in the iOS app.
          expect(fill(retry)).toBe(
            ios ? resolve("var(--text-color)") : "rgb(84, 61, 39)",
          )
          expect(fill(retrying)).toBe(resolve("var(--border-color)"))
          for (const button of [retry, retrying]) {
            expect(
              contrastRatio(label(button), fill(button)),
              button.textContent?.trim() ?? "",
            ).toBeGreaterThanOrEqual(4.5)
          }
        })
      }
    }
  })

  // A section title split as "MINISTÉ-RIO" looked like a misprint.
  describe("hyphenation in the reader", () => {
    let book: HTMLElement

    beforeEach(() => {
      book = document.createElement("div")
      book.className = "bookBlock"
      // As the reader's .bookBlock rule sets it inside <bible-reader>.
      book.style.hyphens = "auto"
      book.innerHTML = `
        <p class="text">No princípio havia o Verbo</p>
        <h3>PREPARAÇÃO DO MINISTÉRIO DE JESUS</h3>
        <verse-section><span class="section">Pregação de João Batista</span></verse-section>`
      document.body.appendChild(book)
    })

    afterEach(() => book.remove())

    const hyphens = (selector: string) =>
      getComputedStyle(book.querySelector(selector) as HTMLElement).hyphens

    it("hyphenates the running text", () => {
      expect(hyphens(".text")).toBe("auto")
    })

    it("never hyphenates headings or section titles", () => {
      expect(hyphens("h3")).toBe("manual")
      expect(hyphens("verse-section .section")).toBe("manual")
    })
  })

  // The text started 35 pt under the top buttons, which sit 24 pt under the
  // status bar: the reader's 15px web margin stacked on the bar's inset. The
  // system's own gap is its 8 pt layout margin.
  describe("the reader's top margin in the iOS app", () => {
    const TOP = 106
    const BOTTOM = 83
    let reader: HTMLElement

    beforeEach(() => {
      reader = document.createElement("bible-reader")
      reader.innerHTML = `
        <div class="paged-view-container"></div>
        <div class="bookBlock"></div>`
      document.body.appendChild(reader)
      document.documentElement.style.setProperty(
        "--native-chrome-top",
        `${TOP}px`,
      )
      document.documentElement.style.setProperty(
        "--native-chrome-bottom",
        `${BOTTOM}px`,
      )
    })

    afterEach(() => {
      reader.remove()
      document.body.classList.remove("native-chrome")
      document.documentElement.style.removeProperty("--native-chrome-top")
      document.documentElement.style.removeProperty("--native-chrome-bottom")
    })

    const styleOf = (selector: string) =>
      getComputedStyle(reader.querySelector(selector) as HTMLElement)

    it("starts scrolling text 8px under the bar", () => {
      document.body.classList.add("native-chrome")

      expect(styleOf(".bookBlock").marginTop).toBe("8px")
    })

    it("starts paged text 8px under the bar and still ends the page at the toolbar", () => {
      document.body.classList.add("native-chrome")
      const container = styleOf(".paged-view-container")

      expect(container.marginTop).toBe("8px")
      // Under the bar's inset: margin + page = the screen less both bars.
      expect(
        parseFloat(container.marginTop) + parseFloat(container.height),
      ).toBeCloseTo(window.innerHeight - TOP - BOTTOM, 0)
    })

    it("leaves the web layout to the reader's own margins", () => {
      // The reader's component CSS isn't loaded here, so only this override
      // could have set a margin; without .native-chrome it must not.
      expect(styleOf(".bookBlock").marginTop).toBe("0px")
      expect(styleOf(".paged-view-container").marginTop).toBe("0px")
    })
  })

  // On a tablet, the pages ended above the copyright, which sat in a band of
  // its own above the corner arrows: most of a column's worth of white.
  describe("the copyright in the Android app's pages", () => {
    const TOP = 88
    // The navigation bar's 24px, then the arrows' row: 16px up, 56px tall.
    const BOTTOM = 96
    let reader: HTMLElement
    let footer: HTMLElement

    beforeEach(() => {
      reader = document.createElement("bible-reader")
      // The drawer's content fills the screen, as in the reader.
      reader.innerHTML = `
        <div class="mat-drawer-content" style="position: fixed; inset: 0; box-sizing: border-box">
          <div class="paged-view-container"><div class="bookBlock paged-view"></div></div>
          <div class="copyright-footer fixed-footer">
            <span><b>© DIFUSORA BÍBLICA</b></span>
            <span class="copyright-details">Reservados todos os direitos.</span>
          </div>
        </div>`
      document.body.appendChild(reader)
      footer = reader.querySelector(".fixed-footer") as HTMLElement
      document.documentElement.style.setProperty(
        "--native-chrome-top",
        `${TOP}px`,
      )
      document.documentElement.style.setProperty(
        "--native-chrome-bottom",
        `${BOTTOM}px`,
      )
    })

    afterEach(() => {
      reader.remove()
      document.body.classList.remove("native-chrome", "platform-android")
      document.documentElement.style.removeProperty("--native-chrome-top")
      document.documentElement.style.removeProperty("--native-chrome-bottom")
    })

    const rect = (selector: string) =>
      (reader.querySelector(selector) as HTMLElement).getBoundingClientRect()
    // The screen, as the reader fills it: the window less any scrollbar the
    // test page shows (Linux's take room; macOS's float).
    const screen = () => rect(".mat-drawer-content")

    it("sits between the arrows, in their row, and the page runs down to it", () => {
      document.body.classList.add("native-chrome", "platform-android")
      const rowTop = screen().bottom - BOTTOM
      const copyright = rect(".fixed-footer")

      expect(copyright.top).toBeCloseTo(rowTop, 0)
      expect(copyright.bottom).toBeCloseTo(rowTop + 56, 0)
      expect(copyright.left).toBeCloseTo(88, 0)
      expect(copyright.right).toBeCloseTo(screen().right - 88, 0)
      // 8px above the row, as the text starts 8px under the bar.
      expect(rect(".paged-view-container").bottom).toBeCloseTo(rowTop - 8, 0)
      // The columns fill it: no band kept back for the copyright.
      expect(rect(".paged-view").height).toBeCloseTo(
        rect(".paged-view-container").height,
        0,
      )
    })

    // Tablet playtest: with the +365 card up, the copyright ran behind it.
    it("sits above the +365 card, which takes the arrows' row", () => {
      document.body.classList.add(
        "native-chrome",
        "platform-android",
        "native-podcast",
      )
      try {
        const copyright = rect(".fixed-footer")
        expect(copyright.bottom).toBeCloseTo(screen().bottom - BOTTOM, 0)
        expect(rect(".paged-view-container").bottom).toBeCloseTo(
          copyright.top - 8,
          0,
        )
      } finally {
        document.body.classList.remove("native-podcast")
      }
    })

    // Owner: a comfortable measure; the open card never widens the paged text.
    it("keeps the paged text's usual box beside the open card", () => {
      const container = reader.querySelector(
        ".paged-view-container",
      ) as HTMLElement
      const before = getComputedStyle(container).maxWidth
      document.body.classList.add(
        "native-chrome",
        "platform-android",
        "native-chrome-side",
      )
      try {
        expect(getComputedStyle(container).maxWidth).toBe(before)
        expect(before).not.toBe("100%")
      } finally {
        document.body.classList.remove("native-chrome-side")
      }
    })

    it("tilts the text left, with its copyright, by --player-shift", () => {
      const content = reader.querySelector(".mat-drawer-content") as HTMLElement
      const main = content.querySelector("[role=main]") as HTMLElement | null
      document.body.classList.add("player-shift")
      document.documentElement.style.setProperty("--player-shift", "120px")
      try {
        expect(getComputedStyle(footer).translate).toBe("-120px")
        if (main) expect(getComputedStyle(main).translate).toBe("-120px")
      } finally {
        document.body.classList.remove("player-shift")
        document.documentElement.style.removeProperty("--player-shift")
      }
    })

    it("pushes the page up when it is taller than the arrows", () => {
      document.body.classList.add("native-chrome", "platform-android")
      // As at the largest text sizes.
      footer.style.fontSize = "40px"
      const copyright = rect(".fixed-footer")

      expect(copyright.height).toBeGreaterThan(56)
      expect(copyright.bottom).toBeCloseTo(screen().bottom - BOTTOM + 56, 0)
      expect(rect(".paged-view-container").bottom).toBeCloseTo(
        copyright.top - 8,
        0,
      )
    })

    // At 200% system font the WebView doubles it: seven lines between the
    // arrows, a third of every page. Specs run unzoomed, so the sizes asked
    // for are what the rule sets.
    it("holds its growth with the system's font size to 130%", () => {
      document.body.classList.add("native-chrome", "platform-android")
      const details = footer.querySelector(".copyright-details") as HTMLElement
      const size = (element: HTMLElement) =>
        parseFloat(getComputedStyle(element).fontSize)
      const wide = window.innerWidth >= 600
      expect(size(footer)).toBeCloseTo(wide ? 18 : 14, 1)
      expect(size(details)).toBeCloseTo(wide ? 13 : 11, 1)

      document.documentElement.style.setProperty("--text-zoom", "2")
      expect(size(footer)).toBeCloseTo((wide ? 18 : 14) * 0.65, 1)
      expect(size(details)).toBeCloseTo((wide ? 13 : 11) * 0.65, 1)
      document.documentElement.style.removeProperty("--text-zoom")
    })

    it("leaves the iOS app's pages as they were", () => {
      document.body.classList.add("native-chrome", "platform-ios")

      expect(
        getComputedStyle(reader.querySelector(".mat-drawer-content") as Element)
          .display,
      ).toBe("block")
      expect(rect(".paged-view-container").bottom).toBeCloseTo(
        screen().bottom - BOTTOM,
        0,
      )
      document.body.classList.remove("platform-ios")
    })
  })

  // On the open iPhone Duo the status bar runs down the right side, and the
  // text, centred in the safe area, sat left of the screen's centre. Centred
  // with the scroller, the scroll indicator then ran down the bar.
  describe("the reader's side insets in the iOS app", () => {
    let frame: HTMLIFrameElement

    // The rule is for two-page widths, wider than the test frame: a page of
    // that width with this one's styles, a reader with the scrolling view's
    // text and footer and the paged view's fixed footer, and the Duo's
    // insets. Returns how far each stays from the screen's sides.
    const insetsAt = async (width: number, nativeChrome: boolean) => {
      frame = document.createElement("iframe")
      frame.style.width = `${width}px`
      document.body.appendChild(frame)
      const page = frame.contentDocument as Document
      // A cloned <link> loads anew: measured before it has, the page is
      // unstyled.
      const loads: Promise<unknown>[] = []
      for (const sheet of document.querySelectorAll(
        "style, link[rel=stylesheet]",
      )) {
        const clone = page.importNode(sheet, true)
        if (clone instanceof HTMLLinkElement || clone.nodeName === "LINK") {
          loads.push(
            new Promise((resolve, reject) => {
              clone.addEventListener("load", resolve, { once: true })
              clone.addEventListener("error", reject, { once: true })
            }),
          )
        }
        page.head.appendChild(clone)
      }
      await Promise.all(loads)
      page.documentElement.style.setProperty("--app-inset-left", "0px")
      page.documentElement.style.setProperty("--app-inset-right", "60px")
      page.body.classList.toggle("native-chrome", nativeChrome)
      const reader = page.createElement("bible-reader")
      // As the reader's own (component-scoped) .fixed-footer rule sets it.
      const scoped = page.createElement("style")
      scoped.textContent = `.fixed-footer[_ngcontent-reader] {
        position: fixed;
        left: var(--app-inset-left);
        right: var(--app-inset-right);
      }`
      page.head.appendChild(scoped)
      reader.innerHTML = `
        <div class="mat-drawer-content">
          <div><div class="bookBlock"></div></div>
          <div class="copyright-footer"></div>
          <div class="copyright-footer fixed-footer" _ngcontent-reader></div>
        </div>`
      page.body.appendChild(reader)
      const gaps = (selector: string) => {
        const box = (
          reader.querySelector(selector) as HTMLElement
        ).getBoundingClientRect()
        return [box.left, page.documentElement.clientWidth - box.right]
      }
      const fixedFooter = getComputedStyle(
        reader.querySelector(".fixed-footer") as HTMLElement,
      )
      return {
        scroller: gaps(".mat-drawer-content"),
        text: gaps(".mat-drawer-content > div"),
        footer: gaps(".copyright-footer:not(.fixed-footer)"),
        fixedFooter: [fixedFooter.left, fixedFooter.right],
      }
    }

    afterEach(() => frame.remove())

    it("centres the text and its footers on the screen", async () => {
      const insets = await insetsAt(900, true)
      expect(insets.text).toEqual([30, 30])
      expect(insets.footer).toEqual([30, 30])
      expect(insets.fixedFooter).toEqual(["30px", "30px"])
    })

    it("keeps the scroller, and so its scroll indicator, out of the status bar", async () => {
      expect((await insetsAt(900, true)).scroller).toEqual([0, 60])
    })

    it("keeps to the safe area on one-page widths, whose text margin is narrow", async () => {
      expect((await insetsAt(700, true)).text).toEqual([0, 60])
    })

    it("keeps to the safe area on the web", async () => {
      expect((await insetsAt(900, false)).text).toEqual([0, 60])
    })
  })

  // The book drawer's close button (menu_open) kept the light-only theme's
  // dark brown icon colour: 1.8:1 on the dark drawer.
  describe("the book drawer's close button in the dark theme", () => {
    // The theme's colour, which specs don't load (custom-theme.scss).
    @Component({
      imports: [MatIconButton],
      template: `<div class="bookSelector" style="--mat-sys-on-surface-variant: #4f453d; background-color: var(--card-background)">
        <button type="button" matIconButton class="dismiss-button" aria-label="Fechar">x</button>
      </div>`,
    })
    class DrawerHostComponent {}

    afterEach(() => document.documentElement.classList.remove("dark-theme"))

    it("has an icon as legible as the drawer's other icons", () => {
      document.documentElement.classList.add("dark-theme")
      const fixture = TestBed.createComponent(DrawerHostComponent)
      fixture.detectChanges()
      const drawer = fixture.nativeElement.querySelector(
        ".bookSelector",
      ) as HTMLElement
      const button = drawer.querySelector("button") as HTMLElement

      expect(
        contrastRatio(
          getComputedStyle(button).color,
          getComputedStyle(drawer).backgroundColor,
        ),
      ).toBeGreaterThanOrEqual(3)
    })
  })

  // In the dark theme the crimson verse numbers were 3.8:1 on the background,
  // under the 4.5:1 that small text needs; on the website too.
  describe("verse numbers in the dark theme", () => {
    let verse: HTMLElement

    beforeEach(() => {
      verse = document.createElement("verse")
      verse.innerHTML = '<span class="verseNumber">3</span>'
      document.body.appendChild(verse)
      document.documentElement.classList.add("dark-theme")
    })

    afterEach(() => {
      verse.remove()
      document.documentElement.classList.remove("dark-theme")
      document.body.classList.remove("native-chrome")
    })

    const color = () =>
      getComputedStyle(verse.querySelector(".verseNumber") as HTMLElement).color

    it("are iOS's dark red in the apps", () => {
      document.body.classList.add("native-chrome")
      expect(color()).toBe("rgb(255, 69, 58)")
    })

    it("are iOS's dark red on the website, readable as small text", () => {
      expect(color()).toBe("rgb(255, 69, 58)")
      expect(contrastRatio(color(), "rgb(18, 18, 18)")).toBeGreaterThanOrEqual(
        4.5,
      )
    })
  })

  // The iOS app's glass bars float over the text, which fades out under them.
  // The Android app's Material bars are opaque; WebView 133 garbled the
  // blurred, masked overlay into a frozen patch of old text.
  describe("the text's edge fades under the native bars", () => {
    let reader: HTMLElement

    beforeEach(() => {
      reader = document.createElement("bible-reader")
      document.body.appendChild(reader)
      document.body.classList.add("native-chrome")
    })

    afterEach(() => {
      reader.remove()
      document.body.classList.remove(
        "native-chrome",
        "platform-ios",
        "platform-android",
      )
    })

    const fade = (edge: "::before" | "::after") =>
      getComputedStyle(reader, edge)

    it("blur the text under the iOS app's bars", () => {
      document.body.classList.add("platform-ios")
      expect(fade("::before").backdropFilter).toBe("blur(4px)")
      expect(fade("::after").backdropFilter).toBe("blur(4px)")
    })

    it("are left out of the Android app", () => {
      document.body.classList.add("platform-android")
      expect(fade("::before").content).toBe("none")
      expect(fade("::after").content).toBe("none")
    })
  })

  // Night reading on Android: pure white glared, and crimson on #121212 is
  // 3.75:1, under the 4.5:1 small text needs.
  describe("the Android app's dark theme", () => {
    let probe: HTMLElement

    beforeEach(() => {
      probe = document.createElement("p")
      document.body.appendChild(probe)
      document.documentElement.classList.add("dark-theme")
    })

    afterEach(() => {
      probe.remove()
      document.documentElement.classList.remove("dark-theme")
      document.body.classList.remove("platform-android", "platform-ios")
    })

    const token = (name: string) =>
      getComputedStyle(probe).getPropertyValue(name).trim()

    it("sets the text off-white and the accent in a red that passes", () => {
      document.body.classList.add("platform-android")
      expect(token("--text-color")).toBe("#e8e1dd")
      expect(token("--text-secondary")).toBe("#ff453a")
    })

    it("leaves the iOS app and the web as they were", () => {
      document.body.classList.add("platform-ios")
      expect(token("--text-color")).toBe("#ffffff")
    })
  })

  describe("the light theme's reading colours", () => {
    let probe: HTMLElement

    beforeEach(() => {
      probe = document.createElement("span")
      document.body.appendChild(probe)
    })

    afterEach(() => probe.remove())

    // Headless Chrome follows the Mac's dark mode: pin the light theme.
    const light = <T>(read: () => T): T => {
      const dark = document.documentElement.classList.contains("dark-theme")
      document.documentElement.classList.remove("dark-theme")
      try {
        return read()
      } finally {
        if (dark) document.documentElement.classList.add("dark-theme")
      }
    }
    const resolved = (color: string) => {
      probe.style.color = color
      return getComputedStyle(probe).color
    }

    it("set a soft near-black on a warm off-white, not black on white", () => {
      const [text, background] = light(() => [
        resolved("var(--text-color)"),
        resolved("var(--background-color)"),
      ])
      expect(text).not.toBe("rgb(0, 0, 0)")
      expect(background).not.toBe("rgb(255, 255, 255)")
      expect(contrastRatio(text, background)).toBeGreaterThan(15)
    })

    it("keep the quieter markers and the accent readable as small text", () => {
      const [marker, accent, background] = light(() => [
        resolved("var(--text-marker, var(--text-secondary))"),
        resolved("var(--text-secondary)"),
        resolved("var(--background-color)"),
      ])
      expect(marker).not.toBe(accent)
      expect(contrastRatio(marker, background)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(accent, background)).toBeGreaterThanOrEqual(4.5)
    })

    it("leave the dark theme's markers in its accent", () => {
      const classes = document.documentElement.classList
      const dark = classes.contains("dark-theme")
      classes.add("dark-theme")
      try {
        expect(resolved("var(--text-marker, var(--text-secondary))")).toBe(
          resolved("var(--text-secondary)"),
        )
      } finally {
        if (!dark) classes.remove("dark-theme")
      }
    })
  })

  // The grouped list's grey and white are iOS's system colours; the Android
  // app's Material bars keep the theme's colours around the results.
  describe("the search page's colours in the native apps", () => {
    let search: HTMLElement

    let wasDark: boolean

    beforeEach(() => {
      search = document.createElement("app-search")
      document.body.appendChild(search)
      document.body.classList.add("native-chrome")
      // In the light theme: the dark one's grouped background is black.
      wasDark = document.documentElement.classList.contains("dark-theme")
      document.documentElement.classList.remove("dark-theme")
    })

    afterEach(() => {
      document.documentElement.classList.toggle("dark-theme", wasDark)
      search.remove()
      document.body.classList.remove(
        "native-chrome",
        "platform-ios",
        "platform-android",
      )
    })

    const background = () =>
      getComputedStyle(search).getPropertyValue("--background-color").trim()

    it("are iOS's grouped colours in the iOS app", () => {
      document.body.classList.add("platform-ios")
      expect(background()).toBe("#f2f2f7")
    })

    it("are the theme's in the Android app", () => {
      document.body.classList.add("platform-android")
      expect(background()).not.toBe("#f2f2f7")
    })

    // The Duo's outer screen showed the body's cream beside the search box.
    it("are the whole page's in the iOS app, not only the search box's", () => {
      document.body.classList.add("platform-ios")
      expect(
        getComputedStyle(document.body)
          .getPropertyValue("--background-color")
          .trim(),
      ).toBe("#f2f2f7")
    })
  })

  // Orange on a grey tile was 1.7:1, under the 3:1 a ribbon's shape needs:
  // each colour has a darker tone on light surfaces and a lighter one on
  // dark ones, as in the native apps.
  describe("bookmark ribbon tones", () => {
    let probe: HTMLElement
    let wasDark: boolean

    beforeEach(() => {
      probe = document.createElement("span")
      document.body.appendChild(probe)
      wasDark = document.documentElement.classList.contains("dark-theme")
    })

    afterEach(() => {
      probe.remove()
      document.documentElement.classList.toggle("dark-theme", wasDark)
    })

    const resolve = (value: string) => {
      probe.style.color = value
      return getComputedStyle(probe).color
    }

    for (const dark of [false, true]) {
      it(`keep 3:1 against the cards in the ${
        dark ? "dark" : "light"
      } theme`, () => {
        document.documentElement.classList.toggle("dark-theme", dark)
        const card = resolve("var(--card-background)")
        for (const ribbon of RIBBON_COLORS) {
          const tone = resolve(`var(--ribbon-${ribbon.value})`)
          expect(
            contrastRatio(tone, card),
            ribbon.value,
          ).toBeGreaterThanOrEqual(3)
          // Text on the ribbon (its passage, a chapter number) stays legible.
          expect(
            contrastRatio(resolve("var(--ribbon-text)"), tone),
            `text on ${ribbon.value}`,
          ).toBeGreaterThanOrEqual(4)
        }
      })
    }

    it("keep the light tones on surfaces that stay light", () => {
      document.documentElement.classList.add("dark-theme")
      for (const ribbon of RIBBON_COLORS) {
        expect(
          contrastRatio(
            resolve(`var(--ribbon-light-${ribbon.value})`),
            resolve("antiquewhite"),
          ),
          ribbon.value,
        ).toBeGreaterThanOrEqual(3)
      }
    })
  })

  // iOS Increase Contrast left the drawer's tiles a tint on their surface, and
  // captions and placeholders as faint as ever.
  describe("when more contrast is asked for", () => {
    let page: HTMLElement
    let wasDark: boolean

    beforeEach(() => {
      wasDark = document.documentElement.classList.contains("dark-theme")
      document.documentElement.classList.remove("dark-theme")
      page = document.createElement("div")
      page.innerHTML = `
        <chapter-selector><button class="chapterSelectorButton">1</button></chapter-selector>
        <app-search><p class="results-hint">Por exemplo</p></app-search>
        <input placeholder="Procurar na Bíblia">
        <span id="text" style="color: var(--text-color)"></span>`
      document.body.appendChild(page)
    })

    afterEach(async () => {
      page.remove()
      document.documentElement.classList.toggle("dark-theme", wasDark)
      await moreContrast(false)
    })

    const style = (selector: string, pseudo?: string) =>
      getComputedStyle(page.querySelector(selector) as HTMLElement, pseudo)
    // The body's colour eases in on a theme change; a probe's is at once.
    const textColor = () => style("#text").color

    for (const dark of [false, true]) {
      it(`edges the tiles and strengthens faint text${dark ? " in the dark theme" : ""}`, async () => {
        document.documentElement.classList.toggle("dark-theme", dark)
        await moreContrast(true)

        expect(style(".chapterSelectorButton").boxShadow).toBe(
          `${textColor()} 0px 0px 0px 1px inset`,
        )
        expect(style(".results-hint").color).toBe(textColor())
        expect(style("input", "::placeholder").color).toBe(textColor())
      })
    }

    it("leaves the look as it was otherwise", () => {
      expect(style(".chapterSelectorButton").boxShadow).toBe("none")
      expect(style("input", "::placeholder").color).not.toBe(textColor())
    })
  })

  // The book selector hid the docked player (a visibility rule on an open drawer).
  it("keeps the player showing while the book selector is open", () => {
    const host = document.createElement("bible-reader")
    host.innerHTML =
      '<div class="mat-drawer mat-drawer-opened"></div><div class="auto-scroll-controls audio"></div>'
    document.body.append(host)
    const player = host.querySelector(".auto-scroll-controls") as HTMLElement

    expect(getComputedStyle(player).visibility).toBe("visible")
    host.remove()
  })

  it("keeps a chapter's mini, with no ✕, centred on its ⏯", async () => {
    await page.viewport(390, 844)
    const host = document.createElement("div")
    host.innerHTML =
      '<div class="auto-scroll-controls audio"><div class="audio-mini" style="display: flex">' +
      '<span class="audio-mini-room"></span><button class="audio-mini-step"></button>' +
      '<button class="audio-toggle"></button><button class="audio-mini-step"></button></div></div>'
    for (const b of host.querySelectorAll("button")) {
      b.style.cssText = "width: 40px; height: 40px; padding: 0; border: 0"
    }
    document.body.append(host)
    try {
      const mini = host.querySelector(".audio-mini") as HTMLElement
      const toggle = host.querySelector(".audio-toggle") as HTMLElement
      const middle = (e: HTMLElement) => {
        const r = e.getBoundingClientRect()
        return r.left + r.width / 2
      }
      expect(middle(toggle)).toBeCloseTo(middle(mini), 0)
    } finally {
      host.remove()
      await page.viewport(800, 600)
    }
  })

  it("ends the scrolling chapter its copyright level with the arrows over the mini", async () => {
    await page.viewport(390, 844)
    const host = document.createElement("div")
    host.innerHTML =
      '<bible-reader><div class="mat-drawer-content"><div class="copyright-footer"></div></div></bible-reader>' +
      '<div class="auto-scroll-controls audio"><div class="audio-mini"></div></div>'
    document.body.append(host)
    try {
      const content = host.querySelector(".mat-drawer-content") as HTMLElement
      const room = document.createElement("div")
      room.style.height = "var(--audio-card-room)"
      host.append(room)
      expect(getComputedStyle(content).paddingBottom).toBe(
        getComputedStyle(room).height,
      )
    } finally {
      host.remove()
      await page.viewport(800, 600)
    }
  })

  it("lets the book list scroll its last books above the player on a phone", async () => {
    await page.viewport(390, 844)
    const host = document.createElement("div")
    host.innerHTML =
      '<div class="bible-books-container"></div><div class="auto-scroll-controls"><div class="audio-mini"></div></div>'
    document.body.append(host)
    try {
      const list = host.querySelector(".bible-books-container") as HTMLElement
      const room = document.createElement("div")
      room.style.height = "var(--audio-card-room)"
      host.append(room)
      expect(getComputedStyle(list).paddingBottom).toBe(
        getComputedStyle(room).height,
      )
      expect(
        parseFloat(getComputedStyle(list).paddingBottom),
      ).toBeGreaterThanOrEqual(76)
    } finally {
      host.remove()
      await page.viewport(800, 600)
    }
  })
})
