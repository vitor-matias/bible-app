import { Component, NO_ERRORS_SCHEMA } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { MatButton, MatIconButton } from "@angular/material/button"
import { MatSnackBar } from "@angular/material/snack-bar"
import { provideNoopAnimations } from "@angular/platform-browser/animations"
import { page } from "vitest/browser"
import { RIBBON_COLORS } from "./services/bookmark-ribbons.service"
import { contrastRatio, paint } from "./testing/contrast"
import { moreContrast, printMedia } from "./testing/forced-colors"
import { accent, cssColor, inLook } from "./testing/selected-state"

// Rules in src/styles.css that reach across components.

describe("global styles", () => {
  @Component({
    imports: [MatIconButton],
    schemas: [NO_ERRORS_SCHEMA],
    template: `<bible-reader><button type="button" matIconButton class="dismiss-button" aria-label="Fechar"></button></bible-reader>`,
  })
  class CloseHostComponent {}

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

  it("draws the website's scrollbars in its own colour, with no track", () => {
    const sheet = document.createElement("div")
    sheet.className = "mat-bottom-sheet-container"
    document.body.append(sheet)
    try {
      const style = getComputedStyle(sheet)
      expect(style.scrollbarColor).toBe(
        `${cssColor("var(--control-border)")} rgba(0, 0, 0, 0)`,
      )
      expect(style.scrollbarWidth).toBe("thin")
      inLook({ dark: false, native: true }, () =>
        expect(getComputedStyle(sheet).scrollbarColor).toBe("auto"),
      )
    } finally {
      sheet.remove()
    }
  })

  // Swapping in the reader's font (then PT Serif) rewrapped the prerendered
  // chapter once it was on screen, which alone made for a CLS of 0.75 on /gn/1.
  it("doesn't zoom on a double tap, while pinching still can", () => {
    expect(getComputedStyle(document.documentElement).touchAction).toBe(
      "manipulation",
    )
  })

  it("does not swap the reader's font in after the text has painted", () => {
    for (const family of ["Literata", "Atkinson", "OpenDyslexic"]) {
      const faces = Array.from(document.fonts).filter((face) =>
        face.family.includes(family),
      )

      expect(faces.length).toBeGreaterThan(0)
      expect(faces.every((face) => face.display === "block")).toBe(true)
    }
  })

  // Study mode's columns scroll in a box a screen high: that much was printed.
  it("prints study mode's text and notice alone, from the dark theme too", async () => {
    const box = "display:flex;height:300px;overflow:hidden"
    const reader = document.createElement("bible-reader")
    reader.innerHTML = `
      <div class="text-container study-active" style="${box}">
        <div class="reader-header">.</div>
        <p class="print-title">Génesis 3</p>
        <div class="study-layout" style="${box}">
          <div class="study-rail">.</div>
          <div class="study-resizer">.</div>
          <div class="study-column" style="${box}">
            <div class="study-pane" style="${box}">
              <div class="bookBlock study-text"><div class="chapterBlock">
                <p style="height:2000px">.</p>
              </div></div>
            </div>
            <study-beside>.</study-beside>
          </div>
          <div class="study-aside">.</div>
          <footer class="study-footer">©</footer>
        </div>
        <aside class="intro-sidebar" style="background:#241e19">.</aside>
      </div>`
    document.body.append(reader)
    const title = reader.querySelector(".print-title")
    try {
      expect(title?.checkVisibility()).toBe(false)
      await printMedia(true)
      expect(title?.checkVisibility()).toBe(true)
      const seen = (selector: string) =>
        reader.querySelector(selector)?.checkVisibility()
      for (const chrome of [
        ".reader-header",
        ".study-rail",
        ".study-resizer",
        "study-beside",
        ".study-aside",
      ]) {
        expect(seen(chrome), chrome).toBe(false)
      }
      expect(seen("p")).toBe(true)
      expect(seen("footer")).toBe(true)
      const sidebar = reader.querySelector(".intro-sidebar") as Element
      expect(getComputedStyle(sidebar).backgroundColor).toBe(
        "rgb(255, 255, 255)",
      )
      expect(document.documentElement.scrollHeight).toBeGreaterThan(2000)
      inLook({ dark: true, native: false }, () => {
        expect(cssColor("var(--text-color)")).toBe("rgb(0, 0, 0)")
        expect(cssColor("var(--background-color)")).toBe("rgb(255, 255, 255)")
      })
    } finally {
      await printMedia(false)
      reader.remove()
    }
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
    // 8px above the bar, one row tall wider than a phone.
    expect(getComputedStyle(toast as Element).marginBottom).toBe("165px")

    // Study mode's bar stands on the notice: the toast covered the colours.
    const study = document.createElement("div")
    study.className = "study-active"
    document.body.append(study)
    expect(getComputedStyle(toast as Element).marginBottom).toBe("205px")
    study.remove()
    // The margin lies over the bar: its taps pass through to the buttons.
    const pane = toast?.closest(".cdk-overlay-pane") as HTMLElement
    expect(getComputedStyle(pane).pointerEvents).toBe("none")
    expect(getComputedStyle(toast as Element).pointerEvents).toBe("auto")
    bar.remove()
  })

  // Safari sliced it between two pages. Chromium, where specs run, moves a
  // float whole, so only the rule can be checked.
  it("keeps the chapter number whole in a page", () => {
    const number = document.createElement("div")
    number.className = "chapterNumber"
    document.body.append(number)

    expect(getComputedStyle(number).breakInside).toBe("avoid")
    number.remove()
  })

  // At the largest sizes a result's long word ran out of its card and was cut.
  it("breaks a long word inside a search result, with a hyphen", () => {
    const screen = document.createElement("div")
    screen.className = "search-container"
    screen.innerHTML =
      '<a class="result-card" style="display: block; width: 120px; font-size: 48px"><p class="verse-text">desgraça</p></a>'
    document.body.appendChild(screen)
    const card = screen.querySelector(".result-card") as HTMLElement
    const text = screen.querySelector(".verse-text") as HTMLElement

    expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth)
    expect(getComputedStyle(text).hyphens).toBe("manual")
    screen.classList.add("large-text")
    expect(getComputedStyle(text).hyphens).toBe("auto")

    // Hyphenated too where the reader chose ragged text, as its own text is.
    screen.classList.remove("large-text")
    document.documentElement.classList.add("ragged-text")
    expect(getComputedStyle(text).hyphens).toBe("auto")
    document.documentElement.classList.remove("ragged-text")
    screen.remove()
  })

  // At 180% on a 320px phone a long title broke between any two letters,
  // below the large-text sizes too.
  it("holds a chapter title to the width of a narrow phone", async () => {
    const block = document.createElement("div")
    block.className = "bookBlock"
    block.style.cssText = "font-size: 30px; hyphens: manual"
    block.innerHTML = "<verse><h3>PREPARAÇÃO</h3></verse>"
    document.body.appendChild(block)
    const heading = block.querySelector("h3") as HTMLElement
    try {
      await page.viewport(320, 640)
      // 11vw is 35px: under 125% of the text, never under the text's size.
      expect(Number.parseFloat(getComputedStyle(heading).fontSize)).toBeCloseTo(
        35.2,
        1,
      )
    } finally {
      block.remove()
      await page.viewport(800, 600)
    }
  })

  // Two rows on a phone and one wider, as one property for what clears it.
  describe("the selection bar's height", () => {
    afterEach(() => page.viewport(800, 600))

    const height = () =>
      getComputedStyle(document.documentElement)
        .getPropertyValue("--selection-bar-height")
        .trim()

    it("is a row wider than a phone, two rows up to 768px", async () => {
      expect(height()).toBe("57px")
      await page.viewport(768, 600)
      expect(height()).toBe("105px")
    })
  })

  // On a phone on its side a menu is cut off after five rows, with nothing to
  // say it scrolls: shadows at the edges do.
  describe("a menu panel on a short screen", () => {
    let panel: HTMLElement

    beforeEach(() => {
      panel = document.createElement("div")
      panel.className = "mat-mdc-menu-panel"
      document.body.append(panel)
    })

    afterEach(async () => {
      panel.remove()
      await page.viewport(800, 600)
    })

    it("shows shadows where there is more to scroll to", async () => {
      await page.viewport(852, 393)
      const style = getComputedStyle(panel)
      expect(style.backgroundImage).toContain("radial-gradient")
      // Attached to the content, the covers go as it scrolls to an end.
      expect(style.backgroundAttachment).toBe("local, local, scroll, scroll")
    })

    it("leaves a tall screen's as it was", async () => {
      await page.viewport(852, 800)
      expect(getComputedStyle(panel).backgroundImage).not.toContain("gradient")
    })
  })

  // The way back, raised over the notes sheet, lay over the note's field.
  describe("the notes sheet with footnotes, under a toast", () => {
    let sheet: HTMLElement
    let footnotes: HTMLElement
    let toast: HTMLElement

    beforeEach(() => {
      sheet = document.createElement("div")
      sheet.className = "mat-bottom-sheet-container"
      sheet.innerHTML =
        '<note-sheet><div class="footnotes-container"></div></note-sheet>'
      footnotes = sheet.querySelector(".footnotes-container") as HTMLElement
      document.body.append(sheet)
      toast = document.createElement("mat-snack-bar-container")
    })

    afterEach(() => {
      sheet.remove()
      toast.remove()
    })

    it("goes to the top of the screen, and leaves no gap between the notes and the field", () => {
      const wrapper = document.createElement("div")
      wrapper.className = "cdk-global-overlay-wrapper"
      wrapper.style.display = "flex"
      wrapper.innerHTML =
        '<div class="cdk-overlay-pane"><div class="mat-mdc-snack-bar-container"></div></div>'
      document.body.append(wrapper, toast)
      try {
        expect(getComputedStyle(wrapper).alignItems).toMatch(/start$/)
        expect(getComputedStyle(footnotes).paddingBottom).toBe("0px")
        // Closing, as Material marks it: a toast shown now opens at the foot,
        // where it stays, not at the top to drop as the sheet goes.
        sheet.setAttribute("mat-exit", "")
        expect(getComputedStyle(wrapper).alignItems).not.toMatch(/start$/)
        sheet.removeAttribute("mat-exit")
        sheet.remove()
        expect(getComputedStyle(wrapper).alignItems).not.toMatch(/start$/)
      } finally {
        wrapper.remove()
      }
    })

    it("keeps a sheet of footnotes alone as it was", () => {
      sheet.innerHTML = '<div class="footnotes-container"></div>'
      document.body.append(toast)
      expect(getComputedStyle(sheet).paddingBottom).toBe("108px")
      expect(
        getComputedStyle(sheet.querySelector(".footnotes-container") as Element)
          .paddingBottom,
      ).toBe("72px")
    })
  })

  // Solid beside the outlined notes icon, it was the heavier of the two.
  it("draws the pencil of the reader's note in outline on the website", () => {
    const host = document.createElement("div")
    host.innerHTML = '<span class="personalNote"><svg></svg></span>'
    document.body.append(host)
    const svg = host.querySelector("svg") as Element
    inLook({}, () => {
      expect(getComputedStyle(svg).fill).toBe("none")
      expect(getComputedStyle(svg).strokeWidth).toBe("2px")
    })
    inLook({ native: true }, () => {
      expect(getComputedStyle(svg).fill).not.toBe("none")
    })
    host.remove()
  })

  // 740x360 at 235%: a page held one line of text.
  describe("a paged chapter on a phone", () => {
    let reader: HTMLElement

    beforeEach(() => {
      reader = document.createElement("bible-reader")
      reader.innerHTML =
        '<div><div class="paged-view-container"></div><div class="copyright-footer fixed-footer"></div><button class="floating-nav-button next-chapter"></button></div>'
      document.body.append(reader)
    })

    afterEach(async () => {
      reader.remove()
      await page.viewport(800, 600)
    })

    const footerMargin = () =>
      getComputedStyle(reader.querySelector(".fixed-footer") as Element)
        .marginLeft

    it("puts the copyright between the arrows when on its side", async () => {
      await page.viewport(740, 360)
      expect(footerMargin()).toBe("72px")
    })

    it("leaves an upright phone's as it was", async () => {
      await page.viewport(390, 480)
      expect(footerMargin()).not.toBe("72px")
    })
  })

  describe("the reader's chapter arrows", () => {
    let reader: HTMLElement
    let arrow: HTMLAnchorElement

    beforeEach(() => {
      reader = document.createElement("bible-reader")
      arrow = document.createElement("a")
      arrow.href = "#"
      arrow.className = "floating-nav-button prev-chapter"
      reader.append(arrow)
      document.body.append(reader)
    })

    afterEach(async () => {
      reader.remove()
      document.documentElement.classList.remove("dark-theme")
      await page.viewport(800, 600)
    })

    // In the site's accent and a shadow, they outweighed the text.
    it("are quiet ringed circles; auto-scroll's button has the accent", () => {
      const controls = document.createElement("app-auto-scroll-controls")
      controls.innerHTML = '<button class="floating-nav-button"></button>'
      reader.append(controls)
      const play = controls.firstElementChild as HTMLElement
      for (const dark of [false, true]) {
        inLook({ dark }, () => {
          for (const [button, fill, text] of [
            [
              arrow,
              cssColor("var(--card-background)"),
              cssColor("var(--text-color)"),
            ],
            [play, accent(dark).fill, accent(dark).text],
          ] as const) {
            const style = getComputedStyle(button)
            expect(style.width).toBe("48px")
            expect(style.height).toBe("48px")
            expect(style.borderRadius).toBe("50%")
            expect(style.backgroundColor).toBe(fill)
            expect(style.color).toBe(text)
            expect(style.opacity).toBe("1")
            // Either fill is near its page: a ring of --control-border.
            expect(style.boxShadow).toContain("inset")
          }
          // The ring alone.
          expect(getComputedStyle(arrow).boxShadow.match(/px/g)).toHaveLength(4)
        })
      }
    })

    // At an iPad mini's width they lay over the ends of the lines.
    it("have room beside the text on a small tablet", async () => {
      const text = document.createElement("div")
      text.className = "bookBlock"
      text.textContent = "No princípio existia o Verbo"
      const next = arrow.cloneNode() as HTMLElement
      next.className = "floating-nav-button next-chapter"
      reader.append(text, next)
      for (const width of [600, 744, 767]) {
        await page.viewport(width, 900)
        const line = text.getBoundingClientRect()
        const [left, right] = [arrow, next].map((a) =>
          a.getBoundingClientRect(),
        )
        expect(line.left - left.right).toBeGreaterThanOrEqual(20)
        expect(right.left - line.right).toBeGreaterThanOrEqual(20)
        arrow.classList.add("arrows-away")
        expect(getComputedStyle(arrow).opacity).toBe("1")
        arrow.classList.remove("arrows-away")
      }
    })

    it("ring the focused button", () => {
      arrow.focus()
      expect(arrow.matches(":focus-visible")).toBe(true)
      expect(getComputedStyle(arrow).outlineStyle).toBe("solid")
      expect(getComputedStyle(arrow).outlineWidth).toBe("2px")
    })

    it("sit near the bottom corners on a phone", async () => {
      await page.viewport(393, 600)
      const style = getComputedStyle(arrow)
      expect(style.position).toBe("fixed")
      expect(style.left).toBe("16px")
      expect(style.bottom).toBe("120px")
    })

    it("fade out and let taps through on a phone once the reader scrolled down", async () => {
      await page.viewport(393, 600)
      expect(getComputedStyle(arrow).pointerEvents).not.toBe("none")
      arrow.classList.add("arrows-away")
      await expect.poll(() => getComputedStyle(arrow).opacity).toBe("0")
      expect(getComputedStyle(arrow).pointerEvents).toBe("none")
      // Still in the page, so keyboard users find them: focus brings them back.
      arrow.focus()
      await expect.poll(() => getComputedStyle(arrow).opacity).toBe("1")
    })

    it("stay up wider than a phone", async () => {
      await page.viewport(800, 600)
      arrow.classList.add("arrows-away")
      expect(getComputedStyle(arrow).opacity).toBe("1")
    })

    it("stand at the foot, just outside the text column, at any wide window", async () => {
      for (const width of [800, 1280, 1920]) {
        await page.viewport(width, 800)
        const column = Math.min(width * 0.55, 384 * 2)
        const { left, right } = arrow.getBoundingClientRect()
        // Clear of the numbers that hang there too: "119", 17px.
        expect(right).toBeLessThanOrEqual((width - column) / 2 - 20)
        expect(left).toBeGreaterThanOrEqual(0)
        expect(getComputedStyle(arrow).bottom).toBe("120px")
      }
      // Not at the window's edge, far from the text.
      await page.viewport(1920, 800)
      expect(arrow.getBoundingClientRect().left).toBeGreaterThan(400)
    })

    // A page is 85% or 65% of the width, wider than the scrolling column.
    it("stand outside the pages too, above the notice", async () => {
      const button = document.createElement("button")
      button.className = "floating-nav-button prev-chapter"
      reader.append(button)
      for (const [width, pages] of [
        [800, 0.85],
        [1280, 0.85],
        [1920, 0.65],
      ]) {
        await page.viewport(width, 800)
        const margin = (width * (1 - pages)) / 2
        expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(margin)
        expect(button.getBoundingClientRect().left).toBeGreaterThanOrEqual(0)
        expect(getComputedStyle(button).bottom).toBe("176px")
      }
    })
  })

  // On a phone the way back ("Voltar para Mateus 5,1") covered the reader's
  // ‹ › chapter arrows at the foot of the screen.
  describe("over the reader's chapter arrows on a phone", () => {
    let arrow: HTMLElement

    beforeEach(async () => {
      await page.viewport(393, 600)
      arrow = document.createElement("a")
      arrow.className = "floating-nav-button next-chapter"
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
      // 20px up and 48px tall, above the inset, as the arrows are, 8px apart.
      expect(getComputedStyle(openToast()).marginBottom).toBe("176px")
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

    it("lifts it on a wide window too, where they are at the foot", async () => {
      await page.viewport(1280, 800)
      expect(getComputedStyle(openToast()).marginBottom).toBe("176px")
    })

    // On a phone the notice ends a chapter in the arrows' row, between them,
    // as in the Android app.
    it("puts the copyright notice between the arrows", async () => {
      const notice = document.createElement("div")
      notice.className = "copyright-footer"
      const details = notice.appendChild(document.createElement("span"))
      details.className = "copyright-details"
      document.body.append(notice)
      const style = getComputedStyle(notice)
      expect([style.paddingLeft, style.paddingRight]).toEqual(["72px", "72px"])
      // Its own 16px alone: the reader's scroller ends above the inset.
      expect(style.marginBottom).toBe("16px")
      // Smaller, to fit the row.
      expect([style.fontSize, style.lineHeight]).toEqual(["14px", "17.5px"])
      expect([style.display, style.minHeight]).toEqual(["flex", "56px"])
      expect(getComputedStyle(details).fontSize).toBe("11px")

      // Wider, as wide as the text column, the arrows just outside it.
      await page.viewport(1280, 800)
      expect(style.marginBottom).toBe("16px")
      expect([style.width, style.paddingLeft]).toEqual(["704px", "0px"])
      notice.remove()
    })

    // A page's arrows are buttons, and stand higher, above the notice.
    it("lifts it higher over a page's arrows", () => {
      arrow.remove()
      arrow = document.createElement("button")
      arrow.className = "floating-nav-button next-chapter"
      document.body.append(arrow)
      expect(getComputedStyle(openToast()).marginBottom).toBe("232px")
    })

    // Study mode's own ‹ ›, in its chrome row, carry the same direction names.
    it("leaves it in place under study mode's steps", () => {
      arrow.className = "chrome-step next-chapter"
      expect(getComputedStyle(openToast()).marginBottom).toBe("108px")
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
        bar = document.createElement("div")
        bar.className = "verse-selection-bar"
        document.body.append(bar)
      })

      afterEach(() => bar.remove())

      it("hides the arrows on a phone, a toast 8px above the bar", () => {
        // The bar two rows tall. Lifted above it, the arrows lay over the text.
        expect(getComputedStyle(arrow).opacity).toBe("0")
        expect(getComputedStyle(arrow).pointerEvents).toBe("none")
        expect(getComputedStyle(openToast()).marginBottom).toBe("213px")
      })

      it("lifts the arrows and a toast above it on a wider screen", async () => {
        await page.viewport(700, 800)
        expect(getComputedStyle(arrow).opacity).toBe("1")
        expect(getComputedStyle(arrow).bottom).toBe("221px")
        expect(getComputedStyle(openToast()).marginBottom).toBe("277px")
      })

      // The bar lay over the copyright notice at a chapter's end.
      it("leaves room for the copyright notice, and hides a page's", () => {
        const notice = document.createElement("div")
        notice.className = "copyright-footer"
        document.body.append(notice)
        // Past the arrows that stand on the bar, not only the bar.
        expect(getComputedStyle(notice).marginBottom).toBe("277px")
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
        controls = document.createElement("div")
        controls.className = "auto-scroll-controls"
        document.body.append(controls)
      })

      afterEach(() => controls.remove())

      it("lifts the arrows above them", () => {
        // 16px up and 48px tall, as the controls are, and 8px apart.
        expect(getComputedStyle(arrow).bottom).toBe("172px")
      })

      it("lifts a toast above the lifted arrows", () => {
        expect(getComputedStyle(openToast()).marginBottom).toBe("228px")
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
          // The bar two rows tall; the controls 12px up and 48px tall, 8px
          // apart.
          expect(getComputedStyle(controls).bottom).toBe("217px")
          expect(getComputedStyle(arrow).bottom).toBe("273px")
        })

        it("lifts a toast above the arrows", () => {
          expect(getComputedStyle(openToast()).marginBottom).toBe("329px")
        })

        // Upright the player docks at bottom 0 by a stronger rule: it was
        // drawn over Cancelar, the colours, Copiar and Partilhar.
        it("lifts the open player above the bar", async () => {
          await page.viewport(393, 600)
          try {
            controls.className = "auto-scroll-controls audio"
            const card = document.createElement("div")
            card.className = "audio-player"
            controls.append(card)

            expect(getComputedStyle(controls).bottom).toBe("205px")

            // Study mode's player stands in its own column.
            controls.classList.add("in-column")
            expect(getComputedStyle(controls).bottom).not.toBe("205px")
          } finally {
            await page.viewport(800, 600)
          }
        })
      })
    })
  })

  // Six lines on a small phone, up over the text and under the arrows.
  it("sets a page's copyright notice in the site's type, not OpenDyslexic", () => {
    const notice = document.createElement("div")
    notice.className = "copyright-footer fixed-footer"
    // As the reader's own rule sets it.
    const scoped = document.createElement("style")
    scoped.textContent =
      ".copyright-footer[data-x] { font-family: var(--font-reading) }"
    notice.setAttribute("data-x", "")
    document.body.append(scoped, notice)
    const root = document.documentElement
    root.classList.add("font-opendyslexic")
    try {
      expect(getComputedStyle(notice).fontFamily).toMatch(/^Roboto/)
    } finally {
      root.classList.remove("font-opendyslexic")
      scoped.remove()
      notice.remove()
    }
  })

  // The auto-scroll controls covered the copyright notice at a chapter's end.
  it("leaves room for the copyright notice under the auto-scroll controls", () => {
    const controls = document.createElement("div")
    controls.className = "auto-scroll-controls"
    const notice = document.createElement("div")
    notice.className = "copyright-footer"
    const bar = document.createElement("div")
    document.body.append(controls, notice, bar)

    // Past the controls and the arrows that stand above them.
    expect(getComputedStyle(notice).marginBottom).toBe("228px")
    // With verses chosen the controls stand over the selection bar, one row
    // tall at this width.
    bar.className = "verse-selection-bar"
    expect(getComputedStyle(notice).marginBottom).toBe("281px")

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

  // Neutral greys on the website's warm pages. The apps keep what they had.
  describe("the website's greys", () => {
    const warm = (color: string) => {
      const [red, , blue] = color.match(/[\d.]+/g)?.map(Number) ?? []
      expect(red, color).toBeGreaterThan(blue)
    }
    const put = (html: string) => {
      const host = document.createElement("div")
      host.innerHTML = html
      document.body.append(host)
      return host
    }

    for (const dark of [false, true]) {
      const theme = dark ? "dark" : "light"

      it(`paints the chapter number and the copyright warm, ${theme}`, () => {
        // The reader's own rules, which these have to beat.
        const host =
          put(`<style>.chapterNumber[data-x], .copyright-footer[data-x] { color: dimgray }</style>
          <span class="chapterNumber" data-x>3</span>
          <span class="chapterNumber supplementMark">a</span>
          <div class="copyright-footer" data-x><span>©</span></div>`)
        const number = host.querySelector(".chapterNumber") as Element
        // Its words are in spans, which a global rule paints.
        const notice = host.querySelector(".copyright-footer span") as Element
        const letter = host.querySelector(".supplementMark") as Element
        inLook({ dark }, () => {
          const page = cssColor("var(--background-color)")
          const color = getComputedStyle(number).color
          warm(color)
          expect(contrastRatio(color, page)).toBeGreaterThanOrEqual(3)
          // A supplement's letter stays as printed.
          expect(getComputedStyle(letter).color).not.toBe(color)
          const ink = getComputedStyle(notice).color
          warm(cssColor(ink))
          // .fixed-footer's 0.9, over the page.
          const faded = `rgb(${paint(ink, paint(page, [0, 0, 0]))
            .map((c, i) => c * 0.9 + paint(page, [0, 0, 0])[i] * 0.1)
            .join(", ")})`
          expect(contrastRatio(faded, page)).toBeGreaterThanOrEqual(4.5)
        })
        inLook({ dark, native: true }, () => {
          expect(getComputedStyle(notice).color).toBe(
            cssColor("var(--text-color)"),
          )
        })
        host.remove()
      })

      it(`keeps a toast dark and warm, with cream, ${theme}`, () => {
        TestBed.createComponent(HostComponent)
        TestBed.inject(MatSnackBar).open("Guardado", "Anular")
        const toast = Array.from(
          document.querySelectorAll(".mat-mdc-snack-bar-container"),
        ).at(-1) as HTMLElement
        const surface = toast.querySelector(
          ".mat-mdc-snackbar-surface",
        ) as HTMLElement
        const text = toast.querySelector(".mdc-snackbar__label") as HTMLElement
        const action = toast.querySelector(".mdc-button__label") as HTMLElement
        const fill = dark ? "rgb(84, 61, 39)" : "rgb(58, 44, 31)"
        inLook({ dark }, () => {
          expect(getComputedStyle(surface).backgroundColor).toBe(fill)
          for (const element of [text, action]) {
            expect(getComputedStyle(element).color).toBe("rgb(250, 235, 215)")
          }
        })
        inLook({ dark, native: true }, () => {
          expect(getComputedStyle(surface).backgroundColor).not.toBe(fill)
        })
      })

      it(`makes the list's close button quiet, ${theme}`, () => {
        const fixture = TestBed.createComponent(CloseHostComponent)
        fixture.detectChanges()
        const button = fixture.nativeElement.querySelector(
          "button",
        ) as HTMLElement
        const layer = () =>
          getComputedStyle(
            button.querySelector(
              ".mat-mdc-button-persistent-ripple",
            ) as Element,
            "::before",
          )
        button.focus()
        inLook({ dark }, () => {
          expect(getComputedStyle(button).backgroundColor).toBe(
            "rgba(0, 0, 0, 0)",
          )
          // Focus left a filled grey circle once the drawer had opened.
          expect(layer().opacity).toBe("0")
          expect(layer().backgroundColor).toBe(
            dark ? "rgb(250, 235, 215)" : "rgb(84, 61, 39)",
          )
          expect(getComputedStyle(button).outlineStyle).toBe("solid")
          expect(getComputedStyle(button).color).toBe(
            cssColor("var(--text-color)"),
          )
        })
        inLook({ dark, native: true }, () => {
          expect(getComputedStyle(button).outlineStyle).not.toBe("solid")
        })
      })

      it(`sets the book filter in the page's font, ${theme}`, () => {
        const host = put(
          '<book-selector><input class="book-filter-input"></book-selector>',
        )
        const input = host.querySelector("input") as Element
        inLook({ dark }, () => {
          expect(getComputedStyle(input).fontFamily).toContain("Roboto")
        })
        inLook({ dark, native: true }, () => {
          expect(getComputedStyle(input).fontFamily).not.toContain("Roboto")
        })
      })

      // Its border turned brown, which the dark page swallowed.
      it(`rings the book filter in use, ${theme}`, () => {
        const host = put(
          '<book-selector><input class="book-filter-input"></book-selector>',
        )
        const input = host.querySelector("input") as HTMLElement
        input.focus()
        inLook({ dark }, () => {
          const style = getComputedStyle(input)
          expect(style.outlineStyle).toBe("solid")
          expect(style.outlineWidth).toBe("2px")
          expect(
            contrastRatio(
              style.outlineColor,
              cssColor("var(--background-color)"),
            ),
          ).toBeGreaterThanOrEqual(3)
        })
        inLook({ dark, native: true }, () => {
          expect(getComputedStyle(input).outlineStyle).not.toBe("solid")
        })
      })

      it(`warms the filter's placeholder and a disabled label, ${theme}`, () => {
        const host = put(
          '<book-selector><input class="book-filter-input" placeholder="Procurar"></book-selector>',
        )
        const input = host.querySelector("input") as Element
        inLook({ dark }, () => {
          const ink = getComputedStyle(input, "::placeholder").color
          warm(ink)
          expect(
            contrastRatio(ink, cssColor("var(--background-color)")),
          ).toBeGreaterThanOrEqual(4.5)
          const label = cssColor(
            "var(--mat-button-filled-disabled-label-text-color)",
          )
          warm(label)
          expect(
            contrastRatio(
              label,
              cssColor("var(--mat-button-filled-disabled-container-color)"),
            ),
          ).toBeGreaterThanOrEqual(4.5)
          if (dark) warm(cssColor("var(--highlight-color)"))
        })
        inLook({ dark, native: true }, () => {
          expect(
            cssColor("var(--mat-button-filled-disabled-label-text-color)"),
          ).toBe(dark ? "rgb(169, 169, 169)" : "rgb(90, 90, 90)")
        })
        host.remove()
      })
    }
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

    it("rings the reader's cream button in the iOS app, not a disabled one", () => {
      document.body.classList.add("native-chrome", "platform-ios")
      const reader = document.createElement("bible-reader")
      reader.innerHTML =
        "<button mat-flat-button>A</button><button mat-flat-button disabled>B</button>"
      document.body.append(reader)
      const [on, off] = Array.from(
        reader.children,
        (button) => getComputedStyle(button).boxShadow,
      )
      reader.remove()

      expect(on).toContain("inset")
      expect(off).not.toContain("inset")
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

          // The accent on the website and in the iOS app alike.
          expect(fill(retry)).toBe(accent(dark).fill)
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

    // «Consternaç/ão dos judeus»: wider than the line, it was cut anywhere.
    it("hyphenates their long words at the largest text sizes, as the text", () => {
      const container = document.createElement("div")
      container.className = "text-container large-text"
      book.replaceWith(container)
      container.append(book)
      expect(hyphens("h3")).toBe("auto")
      expect(hyphens("verse-section .section")).toBe("auto")
      for (const selector of ["h3", "verse-section .section"]) {
        expect(
          getComputedStyle(
            book.querySelector(selector) as HTMLElement,
          ).getPropertyValue("hyphenate-limit-chars"),
          selector,
        ).toBe("10")
      }
      book.style.hyphens = "manual"
      expect(hyphens("h3")).toBe("manual")
      expect(hyphens("verse-section .section")).toBe("manual")
      container.remove()
    })

    // «Montanh/a» at 320px and 220%: eight letters, too few to hyphenate.
    it("holds a chapter's title to the text's size on a narrow screen", () => {
      const container = document.createElement("div")
      container.className = "large-text"
      container.innerHTML =
        '<div class="bookBlock"><verse><h3>Montanha</h3></verse><h3 class="intro-title">Intro</h3></div>'
      document.body.append(container)
      const size = (text: string) => {
        container.style.fontSize = text
        return getComputedStyle(container.querySelector("h3") as HTMLElement)
          .fontSize
      }
      try {
        // Text so large that the screen is narrow for it, and one it is wide for.
        expect(size("200px")).toBe("210px")
        expect(size("20px")).toBe("26.25px")
        // A book introduction's sub-heading keeps its own size.
        const intro = container.querySelector(".intro-title") as HTMLElement
        container.style.fontSize = "200px"
        const held = getComputedStyle(intro).fontSize
        container.classList.remove("large-text")
        expect(getComputedStyle(intro).fontSize).toBe(held)
      } finally {
        container.remove()
      }
    })

    // «O BOM PAS-/TOR»: iOS ignores hyphenate-limit-chars. Chromium drops the
    // -webkit- limits from its parsed rules, so only the sheet's text has them.
    it("limits their hyphens to long words on iOS too", async () => {
      const texts = await Promise.all(
        Array.from(document.styleSheets, async (sheet) =>
          sheet.href
            ? (await fetch(sheet.href)).text()
            : (sheet.ownerNode?.textContent ?? ""),
        ),
      )
      const rule = texts
        .join("\n")
        .match(
          /\.large-text \.bookBlock verse-section \.section \{([^}]*)\}/,
        )?.[1]
      expect(rule).toMatch(/-webkit-hyphenate-limit-before:\s*5;/)
      expect(rule).toMatch(/-webkit-hyphenate-limit-after:\s*4;/)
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

  // Android's text zoom grew the glyph past its box.
  it("holds search's offer icon at its box under the text zoom", () => {
    const host = document.createElement("app-search")
    host.innerHTML = `<div class="passage-suggestion"><mat-icon>menu_book</mat-icon></div>`
    document.body.append(host)
    const icon = host.querySelector("mat-icon") as Element
    expect(getComputedStyle(icon).fontSize).toBe("24px")

    document.documentElement.style.setProperty("--text-zoom", "2")
    expect(getComputedStyle(icon).fontSize).toBe("12px")
    document.documentElement.style.removeProperty("--text-zoom")
    host.remove()
  })

  // On the iPhone, Salmo 117's notice sat in mid-screen, right after the text.
  it.each(["native-chrome", "platform-android native-chrome"])(
    "ends a short chapter with the copyright at the foot (%s)",
    (classes) => {
      document.body.classList.add(...classes.split(" "))
      const host = document.createElement("div")
      document.body.append(host)
      host.innerHTML = `<bible-reader><div class="mat-drawer-content"
        style="height: 500px; overflow: auto">
          <div class="bookBlock">Louvai o Senhor</div>
          <div class="copyright-footer">©</div>
        </div></bible-reader>`
      const scroller = host.querySelector(".mat-drawer-content") as Element
      const notice = host.querySelector(".copyright-footer") as Element

      const foot = scroller.getBoundingClientRect().bottom
      // Android's goes down into the arrows' row, under the scroller.
      const row = classes.includes("android") ? 56 : 0
      expect(notice.getBoundingClientRect().bottom).toBeGreaterThan(
        foot + row - 60,
      )
      expect(notice.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        foot + row + 1,
      )
      document.body.classList.remove(...classes.split(" "))
      host.remove()
    },
  )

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

    // Ten lines between the arrows at 320px and the largest text.
    it("on a very narrow screen keeps only the publisher between the arrows", async () => {
      document.body.classList.add("native-chrome", "platform-android")
      try {
        await page.viewport(320, 640)
        const rowTop = screen().bottom - BOTTOM
        const publisher = rect(".fixed-footer > span:first-child")
        const details = rect(".fixed-footer > .copyright-details")

        expect(publisher.top).toBeCloseTo(rowTop, 0)
        expect(publisher.height).toBeCloseTo(56, 0)
        expect(details.bottom).toBeLessThanOrEqual(publisher.top + 0.5)
        expect(details.width).toBeGreaterThan(280)
      } finally {
        await page.viewport(800, 600)
      }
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
  // dark brown icon colour: 1.8:1 on the dark drawer. So did the way back to
  // the books and the arrows of their groups, later.
  describe("the book drawer's icon buttons in the dark theme", () => {
    // The theme's colour, which specs don't load (custom-theme.scss).
    @Component({
      imports: [MatIconButton],
      template: `<div class="bookSelector" style="--mat-sys-on-surface-variant: #4f453d; background-color: var(--card-background)">
        <button type="button" matIconButton class="dismiss-button" aria-label="Fechar">x</button>
        <button type="button" matIconButton class="picked-book-back" aria-label="Voltar aos livros">x</button>
        <button type="button" matIconButton aria-label="Recolher">x</button>
      </div>`,
    })
    class DrawerHostComponent {}

    afterEach(() => document.documentElement.classList.remove("dark-theme"))

    it("draws them all legible on the drawer", () => {
      document.documentElement.classList.add("dark-theme")
      const fixture = TestBed.createComponent(DrawerHostComponent)
      fixture.detectChanges()
      const drawer = fixture.nativeElement.querySelector(
        ".bookSelector",
      ) as HTMLElement
      const buttons = drawer.querySelectorAll("button")

      expect(buttons.length).toBe(3)
      for (const button of buttons) {
        expect(
          contrastRatio(
            getComputedStyle(button).color,
            getComputedStyle(drawer).backgroundColor,
          ),
          button.ariaLabel ?? "",
        ).toBeGreaterThanOrEqual(3)
      }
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

  // The tint over the verses chosen lies on the page or on a link's band, and
  // on a highlight it is a shade of its own (verse.component.css): the text
  // keeps 4.5:1 on each.
  describe("the tint of the verses chosen", () => {
    let probe: HTMLElement

    beforeEach(() => {
      probe = document.createElement("span")
      document.body.appendChild(probe)
    })

    afterEach(() => {
      probe.remove()
      document.documentElement.classList.remove("dark-theme")
    })

    const resolved = (token: string) => {
      probe.style.color = `var(${token})`
      return getComputedStyle(probe).color
    }
    const rgb = (channels: number[]) => `rgb(${channels.join(",")})`

    for (const dark of [false, true]) {
      it(`keeps the text at 4.5:1 on every ground in the ${dark ? "dark" : "light"} theme`, () => {
        document.documentElement.classList.toggle("dark-theme", dark)
        const page = resolved("--background-color")
        const tint = resolved("--verse-chosen-color")
        const text = resolved("--text-color")
        const over = (color: string) =>
          rgb(paint(color, paint(page, [255, 255, 255])))
        for (const ground of [page, resolved("--verse-highlight-color")]) {
          expect(
            contrastRatio(text, tint, over(ground)),
          ).toBeGreaterThanOrEqual(4.5)
        }
        for (const name of ["yellow", "blue", "orange", "purple"]) {
          const line = resolved(`--mark-${name}-line`)
          probe.style.color = `color-mix(in srgb, ${line} 28%, transparent)`
          const shade = getComputedStyle(probe).color
          const ground = over(resolved(`--mark-${name}`))
          expect(contrastRatio(text, shade, ground)).toBeGreaterThanOrEqual(4.5)
        }
        // Its own colour: not the link's grey, nor a highlight's.
        for (const other of [
          "--verse-highlight-color",
          "--mark-yellow",
          "--mark-blue",
          "--mark-orange",
          "--mark-purple",
        ]) {
          expect(tint).not.toBe(resolved(other))
        }
      })
    }
  })

  it("warms the linked verses on the website alone, apart from the chosen", () => {
    const linked = () => cssColor("var(--verse-highlight-color)")
    inLook({}, () => {
      expect(linked()).toBe("rgba(150, 95, 40, 0.16)")
      expect(linked()).not.toBe(cssColor("var(--verse-chosen-color)"))
    })
    inLook({ native: true }, () => {
      expect(linked()).toBe("rgba(60, 55, 50, 0.15)")
    })
  })

  it("keeps one accent: brown on cream, the reverse in the dark theme", () => {
    for (const dark of [false, true]) {
      inLook({ dark }, () => {
        expect(cssColor("var(--accent)")).toBe(accent(dark).fill)
        expect(cssColor("var(--on-accent)")).toBe(accent(dark).text)
      })
    }
  })

  // The current book and chapter in the lists: white on the dark grey was 2.3:1.
  it("keeps text on the highlight readable in both themes", () => {
    const probe = document.createElement("span")
    document.body.append(probe)
    const resolved = (token: string) => {
      probe.style.color = `var(${token})`
      return getComputedStyle(probe).color
    }
    try {
      for (const dark of [false, true]) {
        document.documentElement.classList.toggle("dark-theme", dark)
        expect(
          contrastRatio(
            resolved("--on-highlight-color"),
            resolved("--highlight-color"),
          ),
        ).toBeGreaterThanOrEqual(4.5)
      }
    } finally {
      probe.remove()
      document.documentElement.classList.remove("dark-theme")
    }
  })

  // Search references, the results line and the index link are small text in
  // the accent: crimson was 3.75:1 on the page and 3.34:1 on cards.
  describe("the dark theme's accent", () => {
    let probe: HTMLElement

    beforeEach(() => {
      probe = document.createElement("span")
      document.body.appendChild(probe)
      document.documentElement.classList.add("dark-theme")
    })

    afterEach(() => {
      probe.remove()
      document.documentElement.classList.remove("dark-theme")
    })

    const resolved = (color: string) => {
      probe.style.color = color
      return getComputedStyle(probe).color
    }

    it("reads as small text on the page and on cards", () => {
      const accent = resolved("var(--text-secondary)")
      for (const surface of ["--background-color", "--card-background"]) {
        expect(
          contrastRatio(accent, resolved(`var(${surface})`)),
        ).toBeGreaterThanOrEqual(4.5)
      }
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

    // The Duo's column of buttons showed the body's cream beside the search box.
    it("are the whole page's in the iOS app, not only the search box's", () => {
      document.body.classList.add("platform-ios")
      const page = () =>
        getComputedStyle(document.body)
          .getPropertyValue("--background-color")
          .trim()
      expect(page()).toBe("#f2f2f7")
      document.documentElement.classList.add("dark-theme")
      expect(page()).toBe("#000000")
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

  // Cards, sheets and menus are a warm step off the page, not a cold grey.
  describe("the warm card surface", () => {
    let probe: HTMLElement

    beforeEach(() => {
      probe = document.createElement("span")
      document.body.appendChild(probe)
    })

    afterEach(() => {
      probe.remove()
      document.documentElement.classList.remove("dark-theme")
    })

    const resolved = (token: string) => {
      probe.style.color = token.startsWith("--") ? `var(${token})` : token
      return getComputedStyle(probe).color
    }
    const rgb = (channels: number[]) => `rgb(${channels.join(",")})`
    // Warm: red leads blue, as the page's cream does; the old greys had them level.
    const isWarm = (color: string) => {
      const [r, , b] = paint(color, [0, 0, 0])
      return r - b >= 8
    }

    for (const dark of [false, true]) {
      describe(`in the ${dark ? "dark" : "light"} theme`, () => {
        beforeEach(() =>
          document.documentElement.classList.toggle("dark-theme", dark),
        )

        it("is warm, in the card, its borders and its control borders", () => {
          for (const token of [
            "--card-background",
            "--border-color",
            "--control-border",
          ]) {
            expect(isWarm(resolved(token)), token).toBe(true)
          }
        })

        it("keeps text at 4.5:1 on cards, and over every highlight tint on them", () => {
          const card = resolved("--card-background")
          const tints = ["yellow", "blue", "orange", "purple"].map((name) =>
            resolved(`--mark-${name}`),
          )
          for (const token of ["--text-color", "--text-secondary"]) {
            expect(
              contrastRatio(resolved(token), card),
              token,
            ).toBeGreaterThanOrEqual(4.5)
          }
          for (const tint of tints) {
            const ground = rgb(paint(tint, paint(card, [255, 255, 255])))
            expect(
              contrastRatio(resolved("--text-color"), ground),
            ).toBeGreaterThanOrEqual(4.5)
          }
        })

        it("keeps control borders and focus rings at 3:1 on cards and the page", () => {
          for (const ground of ["--card-background", "--background-color"]) {
            for (const ring of [
              "--control-border",
              "--mat-form-field-focus-color",
            ]) {
              expect(
                contrastRatio(resolved(ring), resolved(ground)),
                `${ring} on ${ground}`,
              ).toBeGreaterThanOrEqual(3)
            }
          }
        })

        it("keeps a disabled button's label at 4.5:1", () => {
          expect(
            contrastRatio(
              resolved("--mat-button-filled-disabled-label-text-color"),
              resolved("--mat-button-filled-disabled-container-color"),
            ),
          ).toBeGreaterThanOrEqual(4.5)
        })
      })
    }

    it("catches the old cold grey (the guard bites)", () => {
      expect(isWarm("rgb(245, 245, 245)")).toBe(false)
      expect(
        contrastRatio("rgb(224, 224, 224)", "rgb(245, 245, 245)"),
      ).toBeLessThan(3)
    })
  })
})
