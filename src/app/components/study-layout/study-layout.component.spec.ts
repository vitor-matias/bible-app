import { ChangeDetectionStrategy, Component, signal } from "@angular/core"
import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { provideRouter } from "@angular/router"
import { BibleReferenceService } from "../../services/bible-reference.service"
import { PreferencesService } from "../../services/preferences.service"
import { StudyModeService } from "../../services/study-mode.service"
import { VerseSelectionService } from "../../services/verse-selection.service"
import { VerseComponent } from "../verse/verse.component"
import { StudyLayoutComponent } from "./study-layout.component"

const verse = (number: number): Verse =>
  ({
    bookId: "gen",
    chapterNumber: 1,
    number,
    verseLabel: String(number),
    text: [{ type: "text", text: `Versículo ${number}` }],
  }) as Verse

const VERSES = [1, 2, 3].map(verse)

/** The reader's side of it: a container, and the text projected into the layout. */
@Component({
  imports: [StudyLayoutComponent, VerseComponent],
  template: `
    <div class="text-container">
      <study-layout [books]="books" [book]="books[0]" [chapters]="chapters" [chapterNumber]="2"
        [autoScrollControls]="autoScroll()" (ready)="readies.set(readies() + 1)"
        (selectBook)="picked.set($event.bookId)" (selectChapter)="chapterPicked.set($event.chapterNumber)">
        <div #bookContainer>
          <div #bookBlock class="bookBlock study-text">
            @for (v of verses; track v.number) {
            <verse [id]="v.number" class="verse" [data]="v" />
            }
          </div>
        </div>
      </study-layout>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class HostComponent {
  readonly books = [
    {
      id: "gen",
      name: "Génesis",
      shortName: "Gn",
      abrv: "Gn",
      chapterCount: 50,
    },
    { id: "exo", name: "Êxodo", shortName: "Ex", abrv: "Ex", chapterCount: 40 },
  ] as Book[]
  readonly chapters = [1, 2, 3].map((number) => ({ number })) as Chapter[]
  readonly picked = signal("")
  readonly chapterPicked = signal(0)
  readonly verses = VERSES
  readonly autoScroll = signal(false)
  readonly readies = signal(0)
}

describe("StudyLayoutComponent", () => {
  let fixture: ComponentFixture<HostComponent>
  let preferences: PreferencesService
  const container = () =>
    fixture.nativeElement.querySelector(".text-container") as HTMLElement

  async function render(
    stored: { rail?: boolean; panel?: boolean; widths?: object } = {},
  ) {
    localStorage.clear()
    if (stored.rail) localStorage.setItem("studySidebarCollapsed", "true")
    if (stored.panel) localStorage.setItem("studyPanelCollapsed", "true")
    if (stored.widths) {
      localStorage.setItem("studyColumnWidths", JSON.stringify(stored.widths))
    }
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideRouter([]),
        {
          provide: BibleReferenceService,
          useValue: { extract: () => [] },
        },
      ],
    }).compileComponents()
    preferences = TestBed.inject(PreferencesService)
    fixture = TestBed.createComponent(HostComponent)
    fixture.detectChanges()
    await fixture.whenStable()
    fixture.detectChanges()
  }

  const layout = () =>
    fixture.debugElement.children[0].children[0]
      .componentInstance as StudyLayoutComponent

  afterEach(() => {
    localStorage.clear()
    TestBed.resetTestingModule()
  })

  it("puts the reader's text in the middle column", async () => {
    await render()

    const pane = fixture.nativeElement.querySelector(
      ".study-column .study-pane",
    ) as HTMLElement
    expect(pane.querySelectorAll("verse").length).toBe(3)
  })

  // The header's chrome row reads the same widths, from the reader's container.
  it("marks the reader's container as study mode's, and gives it back when it goes", async () => {
    await render()
    expect(container().classList.contains("study-active")).toBe(true)

    fixture.destroy()

    expect(container().classList.contains("study-active")).toBe(false)
  })

  // The header swaps its toolbar for the chrome row once the layout is drawn.
  it("says it is drawn, once, and that it is gone when it leaves", async () => {
    await render()
    const study = TestBed.inject(StudyModeService)

    expect(fixture.componentInstance.readies()).toBe(1)
    expect(study.layoutDrawn()).toBe(true)

    fixture.destroy()
    expect(study.layoutDrawn()).toBe(false)
  })

  describe("folding the side columns", () => {
    it("folds each on its own, and remembers it", async () => {
      await render()

      layout().toggleRail()
      expect(container().classList.contains("rail-collapsed")).toBe(true)
      expect(container().classList.contains("panel-collapsed")).toBe(false)
      expect(preferences.getStudySidebarCollapsed()).toBe(true)

      layout().togglePanel()
      expect(container().classList.contains("panel-collapsed")).toBe(true)
      expect(preferences.getStudyPanelCollapsed()).toBe(true)

      layout().toggleRail()
      expect(container().classList.contains("rail-collapsed")).toBe(false)
    })

    it("opens as the reader left it", async () => {
      await render({ rail: true })

      expect(container().classList.contains("rail-collapsed")).toBe(true)
      expect(container().classList.contains("panel-collapsed")).toBe(false)
    })

    // An inline width would beat the folded strip's own and hold the space open.
    it("drops a dragged width while the column is folded, and takes it back after", async () => {
      await render({ widths: { rail: 300 } })
      const rail = () =>
        container().style.getPropertyValue("--study-rail-width")
      expect(rail()).toBe("min(300px, 28vw)")

      layout().toggleRail()
      expect(rail()).toBe("")

      layout().toggleRail()
      expect(rail()).toBe("min(300px, 28vw)")
    })
  })

  describe("the rail", () => {
    const rail = () =>
      fixture.nativeElement.querySelector(
        "study-sidebar.study-rail",
      ) as HTMLElement
    const foldButton = () =>
      rail().querySelector(".collapse-toggle") as HTMLButtonElement

    it("lists the chapters of the book being read, and marks the open one", async () => {
      await render()

      const open = rail().querySelector(".chapter-cell.current")
      expect(rail().querySelectorAll(".chapter-cell")).toHaveLength(3)
      expect(open?.textContent?.trim()).toBe("2")
    })

    it("tells the reader which book and chapter the reader chose", async () => {
      await render()

      ;(
        rail().querySelector(".chapter-cell:not(.current)") as HTMLElement
      ).click()
      expect(fixture.componentInstance.chapterPicked()).toBe(1)
    })

    // Its fold button stays rendered, so the focus is where it was.
    it("folds from its own button, which keeps the focus", async () => {
      await render()
      foldButton().focus()

      foldButton().click()

      expect(container().classList.contains("rail-collapsed")).toBe(true)
      expect(foldButton().getAttribute("aria-expanded")).toBe("false")
      expect(document.activeElement).toBe(foldButton())
    })
  })

  describe("the dividers", () => {
    const divider = (name: string) =>
      fixture.nativeElement.querySelector(`.${name}-divider`) as HTMLElement

    // The keyboard half of the drag: separators the reader can focus and move.
    it("move with the arrow keys and are remembered", async () => {
      await render()
      vi.stubGlobal("innerWidth", 1600)
      divider("rail").dispatchEvent(new Event("focus"))

      divider("rail").dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      )

      expect(preferences.getStudyColumnWidths().rail).toBeGreaterThan(0)
      expect(
        container().style.getPropertyValue("--study-rail-width"),
      ).toContain("px")
    })

    it("are separators, each named for the column it moves", async () => {
      await render()

      for (const name of ["rail", "panel"]) {
        expect(divider(name).getAttribute("role")).toBe("separator")
        expect(divider(name).getAttribute("aria-label")).toBeTruthy()
        expect(divider(name).tabIndex).toBe(0)
      }
    })
  })

  it("shows auto-scroll's controls in the text's column when the reader asked", async () => {
    await render()
    expect(
      fixture.nativeElement.querySelector("app-auto-scroll-controls"),
    ).toBeNull()

    fixture.componentInstance.autoScroll.set(true)
    fixture.detectChanges()

    expect(
      fixture.nativeElement.querySelector(
        ".study-pane app-auto-scroll-controls",
      ),
    ).not.toBeNull()
  })

  // Choosing a verse is the reader's own, by a tap or click on its text, and it
  // must go on working with the text projected into the three columns.
  describe("choosing a verse in the text", () => {
    it("selects it by a click on its text, as in the reading layout", async () => {
      await render()
      const selection = TestBed.inject(VerseSelectionService)
      selection.setChapter({ id: "gen" } as Book, 1, VERSES)

      const second = fixture.nativeElement.querySelectorAll("verse")[1]
      ;(second as HTMLElement).click()
      fixture.detectChanges()

      expect(selection.verses()).toEqual([VERSES[1]])
      expect(second.classList.contains("verse-selected")).toBe(true)
    })
  })
})
