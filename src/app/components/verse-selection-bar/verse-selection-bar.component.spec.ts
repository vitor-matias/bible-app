import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { MatSnackBar } from "@angular/material/snack-bar"
import { provideRouter } from "@angular/router"
import { page } from "vitest/browser"
import { AnalyticsService } from "../../services/analytics.service"
import { BackButtonService } from "../../services/back-button.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import { NotesService } from "../../services/notes.service"
import { VerseSelectionService } from "../../services/verse-selection.service"
import { contrastRatio } from "../../testing/contrast"
import { forceColors } from "../../testing/forced-colors"
import { VerseSelectionBarComponent } from "./verse-selection-bar.component"

describe("VerseSelectionBarComponent", () => {
  const book = { id: "gen", shortName: "Génesis", abrv: "Gn" } as Book
  const verses = [1, 2].map(
    (number) =>
      ({
        bookId: "gen",
        chapterNumber: 1,
        number,
        verseLabel: String(number),
        text: [{ type: "text", text: `v${number}` }],
      }) as Verse,
  )
  let fixture: ComponentFixture<VerseSelectionBarComponent>
  let selection: VerseSelectionService
  const bar = () =>
    (fixture.nativeElement as HTMLElement).querySelector("[role='toolbar']")
  const button = (name: string) =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll("button")].find(
      (b) => (b.getAttribute("aria-label") ?? b.textContent)?.includes(name),
    ) as HTMLButtonElement

  const create = (native = false) => {
    TestBed.configureTestingModule({
      imports: [VerseSelectionBarComponent],
      providers: [provideRouter([])],
    })
    ;(TestBed.inject(NativeChromeService) as { enabled: boolean }).enabled =
      native
    selection = TestBed.inject(VerseSelectionService)
    selection.setChapter(book, 1, verses)
    fixture = TestBed.createComponent(VerseSelectionBarComponent)
    fixture.detectChanges()
  }

  // The reference, as short as the text's own ("1 versículo" left no room
  // for Copiar and Partilhar on an iPhone), and in full for screen readers.
  it("shows only while verses are chosen, with their reference", () => {
    create()
    expect(bar()).toBeNull()

    selection.tap(verses[0])
    selection.tap(verses[1])
    fixture.detectChanges()
    expect(bar()?.querySelector(".title")?.textContent?.trim()).toBe("Gn 1,1-2")
    expect(bar()?.querySelector(".visually-hidden")?.textContent?.trim()).toBe(
      "Génesis 1,1-2",
    )

    button("Cancelar seleção").click()
    fixture.detectChanges()
    expect(selection.count()).toBe(0)
    expect(bar()).toBeNull()
  })

  it("copies the verses with where they are from", async () => {
    create()
    const write = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    selection.tap(verses[1])
    fixture.detectChanges()
    button("Copiar").click()
    await fixture.whenStable()

    expect(write).toHaveBeenCalledWith(
      expect.stringMatching(
        /^v2\n— Génesis 1,2\nContinue a ler na Bíblia Sagrada: https?:\/\/\S+verseStart=2$/,
      ),
    )
  })

  // Auto-scroll's controls were drawn over Copiar and Partilhar and took
  // their taps (styles.css lifts them).
  it("puts auto-scroll's controls above it", () => {
    create()
    const controls = document.createElement("div")
    controls.className = "auto-scroll-controls"
    // Fixed, as auto-scroll-controls.component.css sets them.
    controls.style.position = "fixed"
    document.body.append(controls)
    selection.tap(verses[0])
    fixture.detectChanges()
    document.body.append(fixture.nativeElement)

    // 12px above the bar, in one row at this width.
    expect(getComputedStyle(controls).bottom).toBe("69px")
    expect(bar()?.getBoundingClientRect().height).toBeLessThanOrEqual(69)
    controls.remove()
    fixture.nativeElement.remove()
  })

  // Study mode's middle column wraps the bar to more rows than the CSS
  // values for the bar across the page, so the toast covered the swatches.
  it("writes its measured height to --selection-bar-height while it shows", async () => {
    create()
    document.body.append(fixture.nativeElement)
    const root = document.documentElement
    selection.tap(verses[0])
    fixture.detectChanges()
    try {
      const element = bar() as HTMLElement
      await vi.waitFor(() =>
        expect(root.style.getPropertyValue("--selection-bar-height")).toBe(
          `${element.offsetHeight}px`,
        ),
      )

      // Wrapped taller, as in a narrow column.
      element.style.minHeight = "200px"
      await vi.waitFor(() =>
        expect(root.style.getPropertyValue("--selection-bar-height")).toBe(
          "200px",
        ),
      )

      button("Cancelar seleção").click()
      fixture.detectChanges()
      await vi.waitFor(() =>
        expect(root.style.getPropertyValue("--selection-bar-height")).toBe(""),
      )
    } finally {
      root.style.removeProperty("--selection-bar-height")
      fixture.nativeElement.remove()
    }
  })

  // In study mode's middle column (about 260px wide at an 800px window) the
  // bar wraps to three rows; the toast after a colour pick, set for the
  // breakpoint's 105px, covered the swatches. (Specs load no overlay
  // positioning: the toast's margin is its distance from the foot.)
  it("keeps a toast clear of the swatches when the bar wraps in study mode", async () => {
    create()
    const study = document.createElement("div")
    study.className = "study-active"
    document.body.append(study, fixture.nativeElement)
    selection.tap(verses[0])
    fixture.detectChanges()
    const element = bar() as HTMLElement
    // As study-layout.component.css insets it, between the rail and the panel.
    element.style.insetInline = "220px 320px"
    try {
      expect(element.offsetHeight).toBeGreaterThan(105)
      const swatches = element.querySelector(".swatches") as HTMLElement
      TestBed.inject(MatSnackBar).open("Jo 15,4 sublinhado a azul", "Desfazer")
      const toast = [
        ...document.querySelectorAll(".mat-mdc-snack-bar-container"),
      ].at(-1) as HTMLElement

      await vi.waitFor(() =>
        expect(
          Number.parseFloat(getComputedStyle(toast).marginBottom),
        ).toBeGreaterThanOrEqual(
          innerHeight - swatches.getBoundingClientRect().top,
        ),
      )
    } finally {
      TestBed.inject(MatSnackBar).dismiss()
      document.documentElement.style.removeProperty("--selection-bar-height")
      study.remove()
      fixture.nativeElement.remove()
    }
  })

  // Forced colours painted the inline background over, and the four colours
  // looked alike.
  it("keeps the colours apart, and the check readable on each, in forced colours", async () => {
    create()
    document.body.append(fixture.nativeElement)
    selection.tap(verses[0])
    fixture.detectChanges()
    try {
      await forceColors(true)
      const swatches = [
        ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
          ".swatch:not(.none)",
        ),
      ].map((swatch) => getComputedStyle(swatch))

      expect(swatches).toHaveLength(4)
      expect(new Set(swatches.map((s) => s.backgroundColor)).size).toBe(4)
      for (const swatch of swatches) {
        expect(
          contrastRatio(swatch.color, swatch.backgroundColor),
        ).toBeGreaterThanOrEqual(4.5)
      }
    } finally {
      await forceColors(false)
      fixture.nativeElement.remove()
    }
  })

  // Partilhar shows where the browser has a share sheet.
  it("offers Partilhar where the browser can share", () => {
    vi.stubGlobal("navigator", { ...navigator, share: vi.fn() })
    create()
    const share = vi.spyOn(selection, "share").mockResolvedValue(undefined)
    selection.tap(verses[0])
    fixture.detectChanges()
    button("Partilhar").click()

    expect(share).toHaveBeenCalled()
  })

  it("leaves Partilhar out where the browser can't share", () => {
    vi.stubGlobal("navigator", { ...navigator, share: undefined })
    create()
    selection.tap(verses[0])
    fixture.detectChanges()

    expect(button("Partilhar")).toBeUndefined()
    expect(button("Copiar")).toBeTruthy()
  })

  // The colours are in the bar itself: «Sem cor» first, each a toggle.
  it("offers the colours as toggles under Sublinhar, the shared one pressed", () => {
    create()
    const mark = vi.spyOn(selection, "mark").mockResolvedValue(undefined)
    vi.spyOn(selection, "color").mockReturnValue("orange")
    vi.spyOn(selection, "unmarked").mockReturnValue(false)
    selection.tap(verses[0])
    fixture.detectChanges()

    const group = bar()?.querySelector("[role='group']") as HTMLElement
    expect(group.getAttribute("aria-label")).toBe("Sublinhar")
    const toggles = [...group.querySelectorAll("button")]
    expect(toggles.map((t) => t.getAttribute("aria-label"))).toEqual([
      "Sem cor",
      "Sublinhar a amarelo",
      "Sublinhar a azul",
      "Sublinhar a laranja",
      "Sublinhar a roxo",
    ])
    expect(toggles.map((t) => t.getAttribute("aria-pressed"))).toEqual([
      "false",
      "false",
      "false",
      "true",
      "false",
    ])
    // Seen, too: aria-pressed draws nothing.
    expect(toggles.map((t) => !!t.querySelector("mat-icon"))).toEqual([
      false,
      false,
      false,
      true,
      false,
    ])
    toggles[2].click()
    expect(mark).toHaveBeenCalledWith("blue")
    toggles[0].click()
    expect(mark).toHaveBeenCalledWith(null)
  })

  // Nota opens the note for the verses chosen.
  it("opens a note for the verses chosen under Nota", () => {
    create()
    const open = vi
      .spyOn(TestBed.inject(NotesService), "openForSelection")
      .mockReturnValue(undefined)
    selection.tap(verses[0])
    fixture.detectChanges()
    button("Nota").click()

    expect(open).toHaveBeenCalledTimes(1)
  })

  it("presses «Sem cor» when no verse chosen is highlighted", () => {
    create()
    selection.tap(verses[0])
    fixture.detectChanges()

    const none = button("Sem cor")
    expect(none.getAttribute("aria-pressed")).toBe("true")
    expect(none.querySelector("mat-icon")).toBeTruthy()
    expect(button("Sublinhar a azul").getAttribute("aria-pressed")).toBe(
      "false",
    )
  })

  // Back has no colours to close: it lets the verses go, as ✕ does.
  it("lets the verses go on Back", () => {
    create()
    selection.tap(verses[0])
    fixture.detectChanges()

    expect(TestBed.inject(BackButtonService).closeTopmost()).toBe(true)
    expect(selection.count()).toBe(0)
  })

  describe("its layout", () => {
    afterEach(() => page.viewport(800, 600))

    const chosen = () => {
      document.body.append(fixture.nativeElement)
      selection.tap(verses[0])
      fixture.detectChanges()
      return fixture.nativeElement as HTMLElement
    }
    const top = (selector: string) =>
      (
        fixture.nativeElement.querySelector(selector) as HTMLElement
      ).getBoundingClientRect().top

    // 320px is the narrowest phone: no sideways scroll, a finger's targets.
    it("fits 320px, the reference whole, with targets a finger can hit", async () => {
      vi.stubGlobal("navigator", { ...navigator, share: vi.fn() })
      create()
      await page.viewport(320, 600)
      const host = chosen()
      // It read «Gn 1,…» beside the colours.
      const title = host.querySelector(".title") as HTMLElement
      title.textContent = "Gn 1,12-14.27"
      expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth)

      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320)
      const strip = bar() as HTMLElement
      expect(strip.scrollWidth).toBeLessThanOrEqual(strip.clientWidth)
      // ✕, the title and the colours above; the actions below, in a row.
      expect(top(".actions")).toBeGreaterThan(top(".head"))
      expect(top(".swatches")).toBeLessThan(top(".actions"))
      const labels = [...host.querySelectorAll(".actions .label")]
      expect(labels.map((l) => l.textContent)).toEqual([
        "Nota",
        "Copiar",
        "Partilhar",
      ])
      for (const target of host.querySelectorAll("button")) {
        const box = target.getBoundingClientRect()
        expect(box.height).toBeGreaterThanOrEqual(44)
        expect(box.width).toBeGreaterThanOrEqual(40)
        expect(box.right).toBeLessThanOrEqual(320)
      }
      host.remove()
    })

    // It came up over the verse just tapped near the foot of the screen.
    it("moves the text up past it when it covers the verse chosen", async () => {
      create()
      await page.viewport(390, 600)
      const text = document.createElement("div")
      text.className = "mat-drawer-content"
      text.style.cssText = "position: fixed; inset: 0; overflow: auto"
      text.innerHTML = `<div style="height: 500px"></div>
        <verse id="1" style="display: block; height: 60px"></verse>
        <verse id="2" style="display: block; height: 900px"></verse>`
      document.body.append(text)
      const verse = (id: number) =>
        (
          text.querySelector(`[id="${id}"]`) as HTMLElement
        ).getBoundingClientRect()
      chosen()
      await fixture.whenStable()
      const strip = () => bar()?.getBoundingClientRect().top ?? 0

      expect(verse(1).bottom).toBeLessThanOrEqual(strip())
      expect(text.scrollTop).toBeGreaterThan(0)

      // Taller than the screen: its start stays in sight.
      selection.clear()
      selection.tap(verses[1])
      fixture.detectChanges()
      await fixture.whenStable()
      expect(verse(2).top).toBeGreaterThanOrEqual(0)
      expect(verse(2).top).toBeLessThan(50)
      text.remove()
    })

    // Study mode's text scrolls in a pane of its own.
    it("moves study mode's text up past it too", async () => {
      create()
      const pane = document.createElement("div")
      pane.className = "study-pane"
      pane.style.cssText = "position: fixed; inset: 0; overflow: auto"
      pane.innerHTML = `<div style="height: 540px"></div>
        <verse id="1" style="display: block; height: 50px"></verse>
        <div style="height: 900px"></div>`
      document.body.append(pane)
      const host = chosen()
      await fixture.whenStable()
      const verse = pane.querySelector("verse") as HTMLElement

      expect(pane.scrollTop).toBeGreaterThan(0)
      expect(verse.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        bar()?.getBoundingClientRect().top ?? 0,
      )
      pane.remove()
      host.remove()
    })

    // It went by the last verse of the range, not the one tapped.
    it("uncovers the verse tapped, and none when one is let go", async () => {
      create()
      const text = document.createElement("div")
      text.className = "mat-drawer-content"
      text.style.cssText = "position: fixed; inset: 0; overflow: auto"
      text.innerHTML = `<div style="height: 540px"></div>
        <verse id="1" style="display: block; height: 50px"></verse>
        <div style="height: 900px"></div>
        <verse id="2" style="display: block; height: 50px"></verse>
        <div style="height: 900px"></div>`
      document.body.append(text)
      document.body.append(fixture.nativeElement)
      const tap = async (verse: Verse) => {
        selection.tap(verse)
        fixture.detectChanges()
        await fixture.whenStable()
      }
      await tap(verses[1])
      expect(text.scrollTop).toBe(0)
      await tap(verses[0])
      const uncovered = text.scrollTop
      expect(uncovered).toBeGreaterThan(0)

      // Verse 1 let go, with verse 2 under the bar: nobody tapped that one.
      text.scrollTop = 950
      const covered = text
        .querySelector('[id="2"]')
        ?.getBoundingClientRect() as DOMRect
      expect(covered.bottom).toBeGreaterThan(
        bar()?.getBoundingClientRect().top ?? 0,
      )
      expect(covered.top).toBeLessThan(innerHeight)
      await tap(verses[0])
      expect(selection.verses()).toEqual([verses[1]])
      expect(text.scrollTop).toBe(950)
      text.remove()
      fixture.nativeElement.remove()
    })

    // Turned sideways, the text laid out anew left it off screen.
    it("keeps the chosen verse on screen after a resize", async () => {
      create()
      const text = document.createElement("div")
      text.className = "mat-drawer-content"
      text.style.cssText = "position: fixed; inset: 0; overflow: auto"
      text.innerHTML = `<div style="height: 900px"></div>
        <verse id="77" style="display: block; height: 50px"></verse>
        <div style="height: 900px"></div>`
      document.body.append(text)
      // Its own number: components other specs left alive hear the resize too.
      const own = { ...verses[0], number: 77 }
      selection.setChapter(book, 1, [own])
      selection.tap(own)
      expect(selection.count()).toBe(1)
      fixture.detectChanges()
      await fixture.whenStable()
      // The reader scrolled on: a resize leaves them there.
      text.scrollTop = 1200
      text.dispatchEvent(new Event("scroll"))
      window.dispatchEvent(new Event("resize"))
      await new Promise((resolve) => setTimeout(resolve, 350))
      expect(text.scrollTop).toBe(1200)

      // In view as the screen turned, and out of it after.
      text.scrollTop = 800
      text.dispatchEvent(new Event("scroll"))
      window.dispatchEvent(new Event("resize"))
      text.scrollTop = 1200
      text.dispatchEvent(new Event("scroll"))
      await new Promise((resolve) => setTimeout(resolve, 350))

      const { top, bottom } = (
        text.querySelector("verse") as HTMLElement
      ).getBoundingClientRect()
      expect(top).toBeGreaterThanOrEqual(0)
      expect(bottom).toBeLessThanOrEqual(innerHeight)
      text.remove()
    })

    // A study note chooses its verse with no tap, and a verse under the
    // header was taken for one on screen.
    it.each([
      ["keeps a verse chosen with no tap on screen", 800, 800],
      ["leaves one scrolled up under the header", 960, 1200],
    ])("%s after a resize", async (_name, at, then) => {
      create()
      const text = document.createElement("div")
      text.className = "mat-drawer-content"
      text.style.cssText = "position: fixed; inset: 64px 0 0; overflow: auto"
      text.innerHTML = `<div style="height: 900px"></div>
        <verse id="78" style="display: block; height: 50px"></verse>
        <div style="height: 900px"></div>`
      document.body.append(text)
      const own = { ...verses[0], number: 78 }
      selection.setChapter(book, 1, [own])
      text.scrollTop = at
      selection.choose([own.number])
      fixture.detectChanges()
      await fixture.whenStable()

      window.dispatchEvent(new Event("resize"))
      text.scrollTop = 1200
      await new Promise((resolve) => setTimeout(resolve, 350))

      if (at === then) expect(text.scrollTop).toBeLessThan(900)
      else expect(text.scrollTop).toBe(then)
      text.remove()
    })

    // The reader scrolled on within the 300 ms and was pulled back.
    it.each(["wheel", "pointerdown", "keydown"])(
      "leaves a reader who moves on as the resize settles (%s)",
      async (type) => {
        create()
        const text = document.createElement("div")
        text.className = "mat-drawer-content"
        text.style.cssText = "position: fixed; inset: 0; overflow: auto"
        text.innerHTML = `<div style="height: 900px"></div>
          <verse id="79" style="display: block; height: 50px"></verse>
          <div style="height: 900px"></div>`
        document.body.append(text)
        const own = { ...verses[0], number: 79 }
        selection.setChapter(book, 1, [own])
        text.scrollTop = 800
        selection.choose([own.number])
        fixture.detectChanges()
        await fixture.whenStable()

        window.dispatchEvent(new Event("resize"))
        text.dispatchEvent(new Event(type, { bubbles: true }))
        text.scrollTop = 1200
        await new Promise((resolve) => setTimeout(resolve, 350))

        expect(text.scrollTop).toBe(1200)
        text.remove()
      },
    )

    // The apps draw their own bar, over the bottom inset: nothing scrolled.
    it("uncovers the verse from the apps' bar", async () => {
      create(true)
      document.documentElement.style.setProperty(
        "--native-chrome-bottom",
        "100px",
      )
      const text = document.createElement("div")
      text.className = "mat-drawer-content"
      text.style.cssText = "position: fixed; inset: 0; overflow: auto"
      text.innerHTML = `<div style="height: 540px"></div>
        <verse id="1" style="display: block; height: 50px"></verse>
        <div style="height: 900px"></div>`
      document.body.append(text, fixture.nativeElement)

      selection.tap(verses[0])
      fixture.detectChanges()
      await fixture.whenStable()

      const verse = text.querySelector('[id="1"]')?.getBoundingClientRect()
      expect(verse?.bottom).toBeLessThanOrEqual(innerHeight - 100)

      // No further than the top bar.
      document.documentElement.style.setProperty("--native-chrome-top", "540px")
      text.scrollTop = 0
      selection.tap(verses[0])
      selection.tap(verses[0])
      fixture.detectChanges()
      await fixture.whenStable()
      expect(text.scrollTop).toBe(0)
      document.documentElement.style.removeProperty("--native-chrome-top")
      document.documentElement.style.removeProperty("--native-chrome-bottom")
      text.remove()
      fixture.nativeElement.remove()
    })

    it("is one row wider than a phone", async () => {
      create()
      await page.viewport(1000, 600)
      const host = chosen()

      expect(top(".actions")).toBeLessThan(top(".head") + 44)
      expect(bar()?.getBoundingClientRect().height).toBeLessThan(70)
      host.remove()
    })
  })

  describe("from the keyboard", () => {
    /** A verse number the bar hands the focus back to, as the reader has. */
    let page: HTMLElement
    const number = () => page.querySelector(".verseNumber") as HTMLElement

    beforeEach(() => {
      page = document.createElement("div")
      page.innerHTML =
        '<verse id="2"><span class="verseNumber" tabindex="0">2</span></verse>'
      document.body.append(page)
    })
    afterEach(() => page.remove())

    it("lets the choice go on Escape", () => {
      create()
      const cancel = vi.spyOn(selection, "cancel")
      selection.tap(verses[1])
      fixture.detectChanges()
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))

      expect(cancel).toHaveBeenCalled()
      expect(selection.count()).toBe(0)
    })

    // Leaving the note box with Escape dropped the verse with it.
    it("leaves an Escape typed in a field", () => {
      create()
      selection.tap(verses[1])
      fixture.detectChanges()
      const field = document.createElement("textarea")
      page.append(field)
      field.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      )

      expect(selection.count()).toBe(1)
    })

    // One Escape closed a menu over the page and lost the choice too.
    it("leaves an Escape that something over the page takes", () => {
      create()
      selection.tap(verses[1])
      fixture.detectChanges()
      const press = () =>
        new KeyboardEvent("keydown", { key: "Escape", cancelable: true })

      const taken = press()
      taken.preventDefault()
      document.dispatchEvent(taken)
      expect(selection.count()).toBe(1)

      const backdrop = document.createElement("div")
      backdrop.className = "cdk-overlay-backdrop-showing"
      document.body.append(backdrop)
      document.dispatchEvent(press())
      backdrop.remove()
      expect(selection.count()).toBe(1)
    })

    // The next chapter's verse 2 took the focus.
    it("gives no focus to the same number in another chapter", async () => {
      create()
      selection.tap(verses[1])
      fixture.detectChanges()
      button("Cancelar seleção").focus()
      selection.setChapter(book, 2, [{ ...verses[1], chapterNumber: 2 }])
      fixture.detectChanges()
      await fixture.whenStable()

      expect(document.activeElement).not.toBe(number())
    })

    // ✕ or Escape took the focus away with the bar.
    it("gives the focus back to the verse when the bar goes", () => {
      create()
      selection.tap(verses[1])
      fixture.detectChanges()
      button("Cancelar seleção").focus()
      button("Cancelar seleção").click()
      fixture.detectChanges()
      TestBed.tick()

      expect(document.activeElement).toBe(number())
    })

    // The verses stay chosen on the website, so the focus stays on the colour.
    it("keeps the focus on the colour it was given with", async () => {
      create()
      vi.spyOn(selection, "mark").mockResolvedValue(undefined)
      selection.tap(verses[1])
      fixture.detectChanges()
      button("Sublinhar a azul").focus()
      button("Sublinhar a azul").click()
      fixture.detectChanges()
      await fixture.whenStable()

      expect(document.activeElement).toBe(button("Sublinhar a azul"))
      expect(selection.count()).toBe(1)
    })

    // Clicking verse 5's text, then ArrowRight: the next chapter's verse 5
    // took the focus, ring and all, and Space chose it.
    it("leaves the focus alone when a new chapter lets the pick go", () => {
      create()
      selection.tap(verses[1])
      fixture.detectChanges()
      ;(document.activeElement as HTMLElement | null)?.blur()
      selection.clear()
      fixture.detectChanges()
      TestBed.tick()

      expect(document.activeElement).toBe(document.body)
    })

    // Choosing 2, then 1: Tab from 1 came here, Shift+Tab went to 2.
    it("gives the focus back to the verse that sent it", () => {
      page.insertAdjacentHTML(
        "afterbegin",
        '<verse id="1"><span class="verseNumber" tabindex="0">1</span></verse>',
      )
      const first = page.querySelector<HTMLElement>(
        'verse[id="1"] .verseNumber',
      )
      create()
      selection.tap(verses[1])
      selection.tap(verses[0])
      fixture.detectChanges()
      first?.focus()
      button("Cancelar seleção").focus()
      button("Cancelar seleção").dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", shiftKey: true }),
      )
      expect(document.activeElement).toBe(first)

      button("Cancelar seleção").focus()
      button("Cancelar seleção").click()
      fixture.detectChanges()
      TestBed.tick()
      expect(document.activeElement).toBe(first)
    })

    it("goes back to the verse on Shift+Tab from its first button", () => {
      create()
      selection.tap(verses[1])
      fixture.detectChanges()
      const back = new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: true,
        cancelable: true,
      })
      button("Cancelar seleção").dispatchEvent(back)

      expect(document.activeElement).toBe(number())
      expect(back.defaultPrevented).toBe(true)
    })

    // Cmd+C with verses chosen and no text selected copied nothing.
    it("copies the verses chosen on Cmd/Ctrl+C with no text selected", () => {
      create()
      document.getSelection()?.removeAllRanges()
      selection.tap(verses[0])
      fixture.detectChanges()
      const track = vi.spyOn(TestBed.inject(AnalyticsService), "track")
      const data = new DataTransfer()
      const copy = new ClipboardEvent("copy", {
        clipboardData: data,
        cancelable: true,
        bubbles: true,
      })
      document.dispatchEvent(copy)

      expect(track.mock.calls).toEqual([["verse_copy"]])
      expect(data.getData("text/plain")).toMatch(
        /^v1\n— Génesis 1,1\nContinue a ler na Bíblia Sagrada: https?:\/\/\S+verseStart=1$/,
      )
      expect(copy.defaultPrevented).toBe(true)
    })
  })

  // Firefox reports text selected in a field as no selection: Ctrl+C in the
  // problem report put the verses on the clipboard.
  it("leaves a copy from a text field alone", () => {
    create()
    const field = document.createElement("textarea")
    field.value = "uma frase"
    document.body.append(field)
    field.select()
    selection.tap(verses[0])
    fixture.detectChanges()
    vi.spyOn(document, "getSelection").mockReturnValue({
      isCollapsed: true,
    } as Selection)
    const data = new DataTransfer()
    const copy = new ClipboardEvent("copy", {
      clipboardData: data,
      cancelable: true,
      bubbles: true,
    })
    field.dispatchEvent(copy)
    field.remove()

    expect(data.getData("text/plain")).toBe("")
    expect(copy.defaultPrevented).toBe(false)
  })

  // The apps show the selection in their native bars.
  it("is not shown in the apps", () => {
    create(true)
    selection.tap(verses[0])
    fixture.detectChanges()

    expect(bar()).toBeNull()
  })
})
