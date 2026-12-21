import { CommonModule } from "@angular/common"
import { Component, SimpleChange, ViewChild } from "@angular/core"
import { ComponentFixture, TestBed } from "@angular/core/testing"
import { MATERIAL_ANIMATIONS } from "@angular/material/core"
import { MatIconModule } from "@angular/material/icon"
import { MatListModule } from "@angular/material/list"
import { MatDrawer, MatSidenavModule } from "@angular/material/sidenav"
import { of } from "rxjs"
import { BookmarkService } from "../../services/bookmark.service"
import { contrastRatio } from "../../testing/contrast"
import { forceColors, systemColor } from "../../testing/forced-colors"
import { expectSelected, inLook } from "../../testing/selected-state"
import { createSpyObj, type SpyObj } from "../../testing/spy-obj"
import { ChapterSelectorComponent } from "./chapter-selector.component"

describe("ChapterSelectorComponent", () => {
  let component: ChapterSelectorComponent
  let fixture: ComponentFixture<ChapterSelectorComponent>
  let _bookmarkServiceSpy: SpyObj<BookmarkService>

  beforeEach(async () => {
    const spy = createSpyObj("BookmarkService", ["getBookmarksForBook"])
    spy.getBookmarksForBook.mockReturnValue(
      of([{ bookId: "GEN", chapter: 1, color: "red", timestamp: 123 }]),
    )

    await TestBed.configureTestingModule({
      imports: [
        ChapterSelectorComponent,
        CommonModule,
        MatListModule,
        MatIconModule,
      ],
      providers: [{ provide: BookmarkService, useValue: spy }],
    }).compileComponents()

    fixture = TestBed.createComponent(ChapterSelectorComponent, {
      inferTagName: true,
    })
    component = fixture.componentInstance
    _bookmarkServiceSpy = TestBed.inject(
      BookmarkService,
    ) as SpyObj<BookmarkService>

    fixture.componentRef.setInput("chapters", [
      { bookId: "GEN", number: 1, title: "Creation" },
      { bookId: "GEN", number: 2, title: "Eden" },
    ])
    fixture.componentRef.setInput("bookId", "GEN")

    // Manually trigger ngOnChanges to initialize bookmarks$
    component.ngOnChanges({
      bookId: new SimpleChange(null, "GEN", true),
    })

    fixture.detectChanges()
  })

  it("should create", () => {
    expect(component).toBeTruthy()
  })

  // ngAfterViewInit also runs while prerendering, where the server DOM has no
  // scrollIntoView — calling it there threw once per prerendered route.
  it("should not scroll straight from ngAfterViewInit", () => {
    fixture.componentRef.setInput("selectedChapter", 1)
    fixture.detectChanges()
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(".highlight"),
    ).toBeTruthy()
    const scrollSpy = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockReturnValue(undefined)

    component.ngAfterViewInit()

    expect(scrollSpy).not.toHaveBeenCalled()
  })

  it("fills the selected chapter with the accent on the website, in both themes", () => {
    fixture.componentRef.setInput("selectedChapter", 1)
    fixture.detectChanges()
    const button = (fixture.nativeElement as HTMLElement).querySelector(
      "button.highlight",
    ) as HTMLElement

    expectSelected(
      button,
      "var(--card-background)",
      button.querySelector(".mdc-button__label") as HTMLElement,
    )
    expect(getComputedStyle(button).fontWeight).toBe("400")
    button.focus({ focusVisible: true } as FocusOptions)
    // In a set theme: ThemeService follows the machine's.
    inLook({}, () => {
      expect(getComputedStyle(button).outlineColor).toBe("rgb(84, 61, 39)")
    })
    expect(getComputedStyle(button).outlineOffset).toBe("-3px")
  })

  it("keeps the apps' selected chapter as it was", () => {
    fixture.componentRef.setInput("selectedChapter", 1)
    fixture.detectChanges()
    const button = (fixture.nativeElement as HTMLElement).querySelector(
      "button.highlight",
    ) as HTMLElement
    button.style.transition = "none"

    inLook({ native: true }, () => {
      expect(getComputedStyle(button).backgroundColor).toBe(
        "rgb(250, 235, 215)",
      )
    })
    // White on the dark grey was 2.3:1.
    inLook({ native: true, dark: true }, () => {
      const style = getComputedStyle(button)
      expect(
        contrastRatio(style.color, style.backgroundColor),
      ).toBeGreaterThanOrEqual(4.5)
    })
  })

  it("should omit the number slot for the introduction row", () => {
    // setInput (not a plain assignment): the component is OnPush, so a direct
    // property write would not mark it dirty and the old rows would render.
    fixture.componentRef.setInput("chapters", [
      { bookId: "GEN", number: 0, title: "Introdução" },
      { bookId: "GEN", number: 1, title: "Creation" },
    ])
    fixture.detectChanges()

    const rows = fixture.nativeElement.querySelectorAll(
      ".chapterSelectorButton",
    )
    // The intro has no number, so the fixed-width slot must not pad its label.
    expect(rows[0].querySelector(".number-wrapper")).toBeNull()
    expect(rows[0].textContent.trim()).toBe("Introdução")
    // Numbered chapters keep the slot so their numbers stay in one column.
    expect(rows[1].querySelector(".number-wrapper")).toBeTruthy()
  })

  // «5 - 2. Jesus Revela a Sua Divindade»: the title's outline number read as
  // a second chapter number.
  it("shows the chapter number once, the title without its outline number", () => {
    fixture.componentRef.setInput("chapters", [
      { bookId: "JHN", number: 5, title: "2. Jesus Revela a Sua Divindade" },
      { bookId: "JHN", number: 6, title: "3 Reis. Um título" },
    ])
    fixture.detectChanges()

    const rows = [
      ...fixture.nativeElement.querySelectorAll(".chapterSelectorButton"),
    ].map((row: HTMLElement) => row.textContent?.replace(/\s+/g, " ").trim())
    expect(rows).toEqual([
      "5 - Jesus Revela a Sua Divindade",
      "6 - 3 Reis. Um título",
    ])
  })

  it("spaces the number from the title on the website, without a dash", () => {
    fixture.componentRef.setInput("chapters", [
      { bookId: "JHN", number: 3, title: "Diálogo com Nicodemos" },
    ])
    fixture.detectChanges()
    const button = (fixture.nativeElement as HTMLElement).querySelector(
      ".chapterSelectorButton",
    ) as HTMLElement
    const dash = button.querySelector(".chapter-dash") as HTMLElement
    const title = button.querySelector(".chapter-title") as HTMLElement
    expect(button.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "3 - Diálogo com Nicodemos",
    )

    // Hidden from a screen reader too, which reads the two apart.
    inLook({}, () => {
      expect(getComputedStyle(dash).display).toBe("none")
      expect(getComputedStyle(title).marginInlineStart).toBe("6px")
    })
    inLook({ native: true }, () => {
      expect(getComputedStyle(dash).display).toBe("inline")
      expect(getComputedStyle(title).marginInlineStart).toBe("0px")
    })
  })

  // The other half of the deferral: skipping the scroll on the server must not
  // mean skipping it in the browser. Without this the spec above would pass for
  // an implementation that never scrolls at all.
  it("should still scroll to the selected chapter once a render happens", async () => {
    // A fixture of its own: the shared one has already rendered, and
    // afterNextRender only fires for the render that follows registration.
    const freshFixture = TestBed.createComponent(ChapterSelectorComponent, {
      inferTagName: true,
    })
    freshFixture.componentRef.setInput("chapters", [
      { bookId: "GEN", number: 1, title: "Creation" },
    ])
    freshFixture.componentRef.setInput("bookId", "GEN")
    freshFixture.componentRef.setInput("selectedChapter", 1)
    freshFixture.componentInstance.ngOnChanges({
      bookId: new SimpleChange(null, "GEN", true),
    })
    const scrollSpy = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockReturnValue(undefined)

    freshFixture.detectChanges()
    await freshFixture.whenStable()

    expect(
      (freshFixture.nativeElement as HTMLElement).querySelector(".highlight"),
    ).toBeTruthy()
    // Exactly once: ngAfterViewInit and ngOnChanges each schedule a deferred
    // scroll, and scheduling both would scroll twice per open.
    expect(scrollSpy).toHaveBeenCalledTimes(1)
  })

  // submit() used to assign the selectedChapter input; as a signal input it
  // can't be written, so the highlight is a linkedSignal over it.
  it("moves the highlight to a tapped chapter before the input follows", () => {
    fixture.componentRef.setInput("chapters", [
      { bookId: "GEN", number: 1, title: "Creation" },
      { bookId: "GEN", number: 2, title: "Eden" },
    ])
    fixture.componentRef.setInput("selectedChapter", 1)
    fixture.detectChanges()
    const highlighted = () =>
      Array.from<HTMLElement>(
        fixture.nativeElement.querySelectorAll(".chapterSelectorButton"),
      ).map((button) => button.classList.contains("highlight"))
    expect(highlighted()).toEqual([true, false])

    fixture.nativeElement.querySelectorAll(".chapterSelectorButton")[1].click()
    fixture.detectChanges()
    expect(highlighted()).toEqual([false, true])

    // The input moving on takes the highlight with it.
    fixture.componentRef.setInput("selectedChapter", 2)
    fixture.componentRef.setInput("selectedChapter", 1)
    fixture.detectChanges()
    expect(highlighted()).toEqual([true, false])
  })

  // Every chapter was a Tab stop, some 150 for the Psalms, and the arrows
  // did nothing.
  describe("from the keyboard", () => {
    const buttons = (): HTMLElement[] =>
      Array.from(
        fixture.nativeElement.querySelectorAll(".chapterSelectorButton"),
      )
    const tabStops = () => buttons().filter((button) => button.tabIndex === 0)
    const press = (key: string) => {
      const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
      })
      document.activeElement?.dispatchEvent(event)
      fixture.detectChanges()
      return event
    }

    beforeEach(() => {
      fixture.componentRef.setInput("chapters", [
        { bookId: "GEN", number: 1, title: "" },
        { bookId: "GEN", number: 2, title: "" },
        { bookId: "GEN", number: 3, title: "" },
        { bookId: "GEN", number: 4, title: "" },
      ])
      fixture.componentRef.setInput("selectedChapter", 2)
      fixture.detectChanges()
    })

    it("is one Tab stop, the chapter being read", () => {
      expect(tabStops()).toEqual([buttons()[1]])
    })

    it("falls back to the first chapter when the one being read is not listed", () => {
      fixture.componentRef.setInput("selectedChapter", 9)
      fixture.detectChanges()

      expect(tabStops()).toEqual([buttons()[0]])
    })

    it("moves between the chapters with the arrows, Home and End", () => {
      buttons()[1].focus()

      expect(press("ArrowDown").defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(buttons()[2])
      press("ArrowRight")
      expect(document.activeElement).toBe(buttons()[3])
      press("ArrowDown")
      expect(document.activeElement).toBe(buttons()[3])
      press("ArrowUp")
      expect(document.activeElement).toBe(buttons()[2])
      press("ArrowLeft")
      expect(document.activeElement).toBe(buttons()[1])
      press("Home")
      expect(document.activeElement).toBe(buttons()[0])
      press("End")
      expect(document.activeElement).toBe(buttons()[3])
      // Tab leaves from, and comes back to, the chapter last focused.
      expect(tabStops()).toEqual([buttons()[3]])
    })

    // A chapter loading while the focus was on the last one moved the tab
    // stop to it; End there wrote a second stop on the focused button.
    it("keeps one tab stop when a chapter loads under the focus", () => {
      buttons()[3].focus()
      fixture.componentRef.setInput("selectedChapter", 1)
      fixture.detectChanges()

      press("End")

      expect(document.activeElement).toBe(buttons()[3])
      expect(tabStops()).toEqual([buttons()[3]])
    })

    // A Tab pressed before the next check left from the chapter before.
    it("moves the Tab stop with the focus at once", () => {
      buttons()[1].focus()
      buttons()[1].dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
      )

      expect(tabStops()).toEqual([buttons()[2]])
    })

    // Alt+← is the browser's Back, which closes the drawer.
    it("leaves the arrows with Alt, Ctrl or ⌘ to the browser", () => {
      buttons()[1].focus()

      for (const modifier of ["altKey", "ctrlKey", "metaKey"]) {
        const event = new KeyboardEvent("keydown", {
          key: "ArrowLeft",
          [modifier]: true,
          bubbles: true,
          cancelable: true,
        })
        buttons()[1].dispatchEvent(event)

        expect(event.defaultPrevented, modifier).toBe(false)
        expect(document.activeElement).toBe(buttons()[1])
      }
    })

    it("leaves other keys to the button", () => {
      buttons()[1].focus()

      expect(press("Enter").defaultPrevented).toBe(false)
      expect(press("Tab").defaultPrevented).toBe(false)
      expect(document.activeElement).toBe(buttons()[1])
    })
  })

  // Material's focus cue, a 12% state layer, didn't show on the drawer.
  it("rings the chapter focused from the keyboard", () => {
    const button = fixture.nativeElement.querySelector(
      ".chapterSelectorButton",
    ) as HTMLElement
    button.focus()

    expect(button.matches(":focus-visible")).toBe(true)
    expect(getComputedStyle(button).outlineStyle).toBe("solid")
    expect(getComputedStyle(button).outlineWidth).toBe("2px")
  })

  // Windows' contrast themes dropped the highlight's background, and with it
  // any sign of the chapter being read.
  it("rings the chapter being read in a forced-colours mode", async () => {
    fixture.componentRef.setInput("selectedChapter", 1)
    fixture.detectChanges()
    const [current, other] = Array.from<HTMLElement>(
      fixture.nativeElement.querySelectorAll(".chapterSelectorButton"),
    ).map((button) => getComputedStyle(button))

    await forceColors(true)
    try {
      expect(current.outlineStyle).toBe("solid")
      expect(current.outlineColor).toBe(systemColor("Highlight"))
      // Material outlines every button there, thinly, in the text colour.
      expect(other.outlineColor).not.toBe(systemColor("Highlight"))
    } finally {
      await forceColors(false)
    }
  })

  it("should render bookmark icon for bookmarked chapters", () => {
    const compiled = fixture.nativeElement as HTMLElement
    const icons = compiled.querySelectorAll(".bookmark-icon")
    expect(icons.length).toBe(1)

    const firstChapterButton = compiled.querySelector(".chapterSelectorButton")
    expect(firstChapterButton?.querySelector(".bookmarked")).toBeTruthy()
    expect(firstChapterButton?.querySelector(".bookmark-icon")).toBeTruthy()
  })

  it("should not render bookmark icon for non-bookmarked chapters", () => {
    const compiled = fixture.nativeElement as HTMLElement
    const buttons = compiled.querySelectorAll(".chapterSelectorButton")
    const secondChapterButton = buttons[1]
    expect(secondChapterButton.querySelector(".bookmark-icon")).toBeFalsy()
    expect(secondChapterButton.querySelector(".bookmarked")).toBeFalsy()
  })

  // The theme's tone for the ribbon, not the stored name: a template bound
  // to the stored colour would paint plain CSS red.
  it("paints a ribbon in the theme's tone, its number on it", () => {
    const host = fixture.nativeElement as HTMLElement
    const icon = host.querySelector(".bookmark-icon") as HTMLElement
    expect(icon.getAttribute("style")).toContain("var(--ribbon-red)")
    expect(host.querySelector(".bookmarked.on-ribbon")).toBeTruthy()
  })

  // A colour stored before the ribbons is painted as stored, and its number
  // keeps the text's colour: --ribbon-text is only right on the ribbons' tones.
  it("leaves a colour from before the ribbons as it was", () => {
    _bookmarkServiceSpy.getBookmarksForBook.mockReturnValue(
      of([{ bookId: "EXO", chapter: 1, color: "gold", timestamp: 123 }]),
    )
    fixture.componentRef.setInput("bookId", "EXO")
    fixture.detectChanges()

    const host = fixture.nativeElement as HTMLElement
    const icon = host.querySelector(".bookmark-icon") as HTMLElement
    expect(icon.style.color).toBe("gold")
    expect(host.querySelector(".bookmarked")).toBeTruthy()
    expect(host.querySelector(".on-ribbon")).toBeFalsy()
  })

  // `font-size: large` is an absolute keyword: the chapter titles ignored the
  // font setting while everything around them scaled.
  it("scales the chapter buttons with the inherited font size", () => {
    const host = fixture.nativeElement as HTMLElement
    const button = host.querySelector(".chapterSelectorButton") as HTMLElement

    host.style.fontSize = "10px"
    const small = Number.parseFloat(getComputedStyle(button).fontSize)
    host.style.fontSize = "20px"
    const large = Number.parseFloat(getComputedStyle(button).fontSize)

    expect(large).toBeCloseTo(small * 2, 1)
  })

  // "1. Primeiro Ciclo da Manifest…": a long title was cut on one line.
  it("wraps a long title to a second line, and no further", () => {
    const host = fixture.nativeElement as HTMLElement
    host.style.display = "block"
    host.style.width = "320px"
    const oneLine = (
      host.querySelector(".chapter-title") as HTMLElement
    ).getBoundingClientRect().height

    fixture.componentRef.setInput("chapters", [
      { bookId: "GEN", number: 1, title: "Primeiro Ciclo ".repeat(20) },
    ])
    fixture.detectChanges()
    const title = host.querySelector(".chapter-title") as HTMLElement
    const row = host.querySelector("mat-list-item") as HTMLElement

    expect(title.getBoundingClientRect().height).toBeCloseTo(oneLine * 2, 0)
    expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      title.getBoundingClientRect().height,
    )
  })

  // The drawer sits inside the reader, which already ends above the
  // navigation bar: padding the list for the inset again left a large blank
  // space below the last row.
  it("does not pad the list for the bottom system inset", () => {
    const host = fixture.nativeElement as HTMLElement
    const list = host.querySelector(".chapterSelectorContainer") as HTMLElement

    host.style.setProperty("--app-inset-bottom", "100px")
    expect(getComputedStyle(list).paddingBottom).toBe("0px")
  })
})

@Component({
  imports: [MatSidenavModule, ChapterSelectorComponent],
  template: `
    <mat-drawer-container>
      <mat-drawer mode="over">
        <chapter-selector
          [chapters]="chapters"
          [selectedChapter]="2"
          bookId="GEN"
        ></chapter-selector>
      </mat-drawer>
    </mat-drawer-container>
  `,
})
class DrawerHostComponent {
  chapters: Chapter[] = [
    { bookId: "GEN", number: 1, title: "Creation" },
    { bookId: "GEN", number: 2, title: "Eden" },
  ]
  @ViewChild(MatDrawer)
  drawer!: MatDrawer
}

describe("ChapterSelectorComponent in the reader's drawer", () => {
  beforeEach(() => {
    const bookmarks = createSpyObj("BookmarkService", ["getBookmarksForBook"])
    bookmarks.getBookmarksForBook.mockReturnValue(of([]))
    TestBed.configureTestingModule({
      imports: [DrawerHostComponent],
      providers: [
        { provide: BookmarkService, useValue: bookmarks },
        {
          provide: MATERIAL_ANIMATIONS,
          useValue: { animationsDisabled: true },
        },
      ],
    })
  })

  // Reopening the drawer reuses the list, scrolled wherever it was left.
  it("scrolls to the selected chapter each time the drawer opens", async () => {
    vi.useFakeTimers()
    const fixture = TestBed.createComponent(DrawerHostComponent)
    const scrollSpy = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockReturnValue(undefined)
    fixture.detectChanges()
    await vi.runAllTimersAsync()
    const drawer = fixture.componentInstance.drawer
    const selected = (fixture.nativeElement as HTMLElement).querySelector(
      ".highlight",
    )
    expect(selected?.textContent).toContain("Eden")

    drawer.open()
    await vi.runAllTimersAsync()
    drawer.close()
    await vi.runAllTimersAsync()
    drawer.open()
    await vi.runAllTimersAsync()

    expect(scrollSpy).toHaveBeenCalledTimes(2)
    expect(
      scrollSpy.mock.contexts.every((context) => context === selected),
    ).toBe(true)
  })
})
