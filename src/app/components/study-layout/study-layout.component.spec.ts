import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  createComponent,
  EnvironmentInjector,
  signal,
} from "@angular/core"
import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { MatBottomSheet } from "@angular/material/bottom-sheet"
import { MatDialog } from "@angular/material/dialog"
import { By } from "@angular/platform-browser"
import { provideRouter, Router } from "@angular/router"
import { of, Subject, throwError } from "rxjs"
import { page } from "vitest/browser"
import { BibleApiService } from "../../services/bible-api.service"
import { BibleReferenceService } from "../../services/bible-reference.service"
import { NotesService } from "../../services/notes.service"
import { PodcastPlayerService } from "../../services/podcast-player.service"
import { PreferencesService } from "../../services/preferences.service"
import { ReadingTrailService } from "../../services/reading-trail.service"
import { StudyModeService } from "../../services/study-mode.service"
import { VerseSelectionService } from "../../services/verse-selection.service"
import { contrastRatio } from "../../testing/contrast"
import { printMedia } from "../../testing/forced-colors"
import { AutoScrollControlsComponent } from "../auto-scroll-controls/auto-scroll-controls.component"
import { StudyBesideComponent } from "../study-beside/study-beside.component"
import { StudyPanelComponent } from "../study-panel/study-panel.component"
import { StudyShortcutsComponent } from "../study-shortcuts/study-shortcuts.component"
import { VerseComponent } from "../verse/verse.component"
import { VerseSelectionBarComponent } from "../verse-selection-bar/verse-selection-bar.component"
import { StudyLayoutComponent } from "./study-layout.component"

const verse = (number: number): Verse =>
  ({
    bookId: "gen",
    chapterNumber: 1,
    number,
    verseLabel: String(number),
    text: [{ type: "text", text: `Versículo ${number}` }],
  }) as Verse

/** The passage a reference opens beside the chapter. */
const JOB = {
  bookId: "job",
  number: 38,
  verses: [3, 4, 5, 6, 7].map((number) => ({
    ...verse(number),
    bookId: "job",
    chapterNumber: 38,
  })),
} as Chapter

const REQUEST = {
  key: "job:38",
  label: "Job 38,4-6",
  bookId: "job",
  chapterNumber: 38,
  verseStart: 4,
  verseEnd: 6,
  link: ["/", "jb", 38],
  queryParams: { verseStart: 4 },
}

/** The reader's side of it: a container, and the text projected into the layout. */
@Component({
  imports: [AutoScrollControlsComponent, StudyLayoutComponent, VerseComponent],
  template: `
    <div class="text-container">
      <study-layout [books]="books" [book]="books[0]" [chapter]="chapter()" [chapters]="chapters" [chapterNumber]="2"
        (ready)="readies.set(readies() + 1)"
        (selectBook)="picked.set($event.bookId)" (selectChapter)="chapterPicked.set($event.chapterNumber)">
        <div #bookContainer>
          <div #bookBlock class="bookBlock study-text">
            @for (v of verses; track v.number) {
            <verse [id]="v.number" class="verse" [data]="v" />
            }
          </div>
        </div>
        @if (player()) {
        <app-auto-scroll-controls player [inColumn]="true" bookId="gen" [chapter]="2" />
        }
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
  readonly chapter = signal({
    bookId: "gen",
    number: 2,
    verses: [
      verse(1),
      {
        ...verse(2),
        text: [
          { type: "text", text: "Versículo 2" },
          { type: "footnote", reference: "2, 2", text: "uma nota" },
        ],
      },
      verse(3),
    ],
  } as Chapter)
  readonly picked = signal("")
  readonly chapterPicked = signal(0)
  readonly verses = this.chapter().verses as Verse[]
  readonly player = signal(false)
  readonly readies = signal(0)
}

describe("StudyLayoutComponent", () => {
  let fixture: ComponentFixture<HostComponent>
  let preferences: PreferencesService
  let api: { getChapter: ReturnType<typeof vi.fn> }
  const container = () =>
    fixture.nativeElement.querySelector(".text-container") as HTMLElement

  async function render(
    stored: { rail?: boolean; panel?: boolean; widths?: object } = {},
  ) {
    localStorage.clear()
    api = { getChapter: vi.fn().mockReturnValue(of(JOB)) }
    if (stored.rail) localStorage.setItem("studySidebarCollapsed", "true")
    if (stored.panel) localStorage.setItem("studyPanelCollapsed", "true")
    if (stored.widths) {
      localStorage.setItem("studyColumnWidths", JSON.stringify(stored.widths))
    }
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideRouter([]),
        { provide: BibleApiService, useValue: api },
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

  // The panel is not printed, so the text must keep its references on paper.
  it("prints the headings' references the open panel stands in for", async () => {
    await render()
    const section = document.createElement("verse-section")
    section.innerHTML = '<span class="references">Jo 1</span>'
    fixture.nativeElement.querySelector(".study-pane").append(section)
    const reference = section.querySelector(".references") as Element
    expect(reference.checkVisibility()).toBe(false)
    try {
      await printMedia(true)
      expect(reference.checkVisibility()).toBe(true)
    } finally {
      await printMedia(false)
    }
  })

  it("prints the headings' references with the panel folded", async () => {
    await render({ panel: true })
    const section = document.createElement("verse-section")
    section.innerHTML = '<span class="references">Jo 1</span>'
    fixture.nativeElement.querySelector(".study-pane").append(section)
    const reference = section.querySelector(".references") as Element
    expect(reference.checkVisibility()).toBe(true)
    try {
      await printMedia(true)
      expect(reference.checkVisibility()).toBe(true)
    } finally {
      await printMedia(false)
    }
  })

  // The header's chrome row reads the same widths, from the reader's container.
  it("marks the reader's container as study mode's, and gives it back when it goes", async () => {
    await render()
    expect(container().classList.contains("study-active")).toBe(true)

    fixture.destroy()

    expect(container().classList.contains("study-active")).toBe(false)
  })

  // The selection bar is fixed to the window's foot, over the edition's notice.
  describe("the edition's notice under the columns", () => {
    const footer = () =>
      fixture.nativeElement.querySelector(".study-footer") as HTMLElement
    const measured = () =>
      container().style.getPropertyValue("--study-footer-height")

    it("has its height measured for the container, as the text grows", async () => {
      await render()
      await vi.waitFor(() =>
        expect(measured()).toBe(`${footer().getBoundingClientRect().height}px`),
      )
      const oneLine = parseFloat(measured())

      container().style.setProperty("--reader-text-scale", "1.5")

      await vi.waitFor(() =>
        expect(parseFloat(measured())).toBeGreaterThan(oneLine),
      )
      expect(measured()).toBe(`${footer().getBoundingClientRect().height}px`)
    })

    it("gives the container its height back when the layout goes", async () => {
      await render()
      await vi.waitFor(() => expect(measured()).not.toBe(""))

      fixture.destroy()

      expect(measured()).toBe("")
    })

    // At a larger text, or a narrow column, the bar's buttons are wider than
    // the column: the last, Partilhar, was cut off. They wrap instead.
    it("holds the bar's every button inside a narrow column, 44px high", async () => {
      await render()
      Object.defineProperty(navigator, "share", {
        value: () => Promise.resolve(),
        configurable: true,
      })
      const selection = TestBed.inject(VerseSelectionService)
      selection.setChapter(
        { id: "gen", abrv: "Gn" } as Book,
        2,
        fixture.componentInstance.verses,
      )
      selection.tap(fixture.componentInstance.verses[0])
      // Not TestBed.createComponent: a second fixture takes the first's root
      // out of the page.
      const bar = createComponent(VerseSelectionBarComponent, {
        environmentInjector: TestBed.inject(EnvironmentInjector),
      })
      TestBed.inject(ApplicationRef).attachView(bar.hostView)
      container().appendChild(bar.location.nativeElement)
      // 200px of the 800px window is left to the reading column.
      container().style.setProperty("--study-rail-width", "300px")
      container().style.setProperty("--study-panel-width", "300px")
      container().style.setProperty("--reader-text-scale", "1.5")
      bar.changeDetectorRef.detectChanges()

      const strip = bar.location.nativeElement.querySelector(
        ".bar",
      ) as HTMLElement
      const edge = strip.getBoundingClientRect()
      const buttons = Array.from(strip.querySelectorAll<HTMLElement>("button"))
      expect(
        buttons.map(
          (b) =>
            b.getAttribute("aria-label") ??
            b.querySelector(".label")?.textContent,
        ),
      ).toEqual([
        "Cancelar seleção",
        "Sem cor",
        "Sublinhar a amarelo",
        "Sublinhar a azul",
        "Sublinhar a laranja",
        "Sublinhar a roxo",
        "Nota",
        "Copiar",
        "Partilhar",
      ])
      for (const button of buttons) {
        const box = button.getBoundingClientRect()
        expect(box.right).toBeLessThanOrEqual(edge.right + 0.5)
        expect(box.left).toBeGreaterThanOrEqual(edge.left - 0.5)
        expect(box.height).toBeGreaterThanOrEqual(44)
      }
      bar.destroy()
      Reflect.deleteProperty(navigator, "share")
    })

    // The rule that stands the bar on it.
    it("is where the selection bar stands, rather than behind it", async () => {
      await render()
      const reader = document.createElement("div")
      reader.className = "text-container study-active"
      reader.style.setProperty("--study-footer-height", "37px")
      const host = reader.appendChild(
        document.createElement("verse-selection-bar"),
      )
      const bar = host.appendChild(document.createElement("div"))
      bar.className = "bar"
      bar.style.position = "fixed"
      document.body.appendChild(reader)

      expect(getComputedStyle(bar).bottom).toBe("37px")

      reader.remove()
    })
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

  describe("a passage open beside the chapter", () => {
    const pane = () =>
      fixture.nativeElement.querySelector(".study-parallel") as HTMLElement
    const panelFolded = () => container().classList.contains("panel-collapsed")

    it("fetches the whole chapter, not only the verses named", async () => {
      await render()

      layout().openBeside(REQUEST)

      expect(api.getChapter).toHaveBeenCalledWith("job", 38)
      expect(layout().beside()?.chapter).toBe(JOB)
      expect(pane().querySelectorAll("verse")).toHaveLength(5)
    })

    describe("where the focus goes", () => {
      let opener: HTMLButtonElement

      beforeEach(() => {
        opener = document.createElement("button")
        opener.textContent = "Abrir ao lado"
        document.body.appendChild(opener)
        opener.focus()
      })

      afterEach(() => opener.remove())

      it("is on the passage asked for, not left on a button that has folded away", async () => {
        await render()
        opener.focus()

        layout().openBeside(REQUEST)

        expect(document.activeElement).toBe(pane())
      })

      it("goes back to what asked, when the passage is closed", async () => {
        await render()
        opener.focus()
        layout().openBeside(REQUEST)

        layout().closeBeside()

        expect(document.activeElement).toBe(opener)
      })

      it("does not take the focus from where the reader has put it since", async () => {
        await render()
        opener.focus()
        layout().openBeside(REQUEST)
        const elsewhere = document.createElement("input")
        document.body.appendChild(elsewhere)
        elsewhere.focus()

        layout().closeBeside()

        expect(document.activeElement).toBe(elsewhere)
        elsewhere.remove()
      })

      // The chapter changed and the panel drew the new one's references: the
      // button that asked is gone, and the focus fell to the page.
      it("goes to the panel's tab when the opener has gone in the meantime", async () => {
        await render()
        opener.focus()
        layout().openBeside(REQUEST)
        opener.remove()

        layout().closeBeside()

        const tab = fixture.nativeElement.querySelector(".tab.active")
        expect(tab).not.toBeNull()
        expect(document.activeElement).toBe(tab)
      })

      // Safari does not focus a button when it is clicked: the page is what had
      // the focus, and "giving it back" there leaves it on the page.
      it("does not take the page itself for what asked, and goes to the panel's tab", async () => {
        await render()
        ;(document.activeElement as HTMLElement).blur()
        expect(document.activeElement).toBe(document.body)
        layout().openBeside(REQUEST)

        layout().closeBeside()

        expect(document.activeElement).toBe(
          fixture.nativeElement.querySelector(".tab.active"),
        )
      })

      // The panel was folded since, so there are no tabs to go to.
      it("goes to the text when there is no tab either", async () => {
        await render()
        opener.focus()
        layout().openBeside(REQUEST)
        opener.remove()
        layout().setPanel(true)
        // The focus is still in the passage being closed.
        expect(pane().contains(document.activeElement)).toBe(true)

        layout().closeBeside()

        expect(document.activeElement).toBe(
          fixture.nativeElement.querySelector(".study-pane"),
        )
      })
    })

    // The bar and the panel work on the chapter being read, not on this one.
    it("sets the passage to be read, not as verses to choose", async () => {
      await render()
      const selection = TestBed.inject(VerseSelectionService)
      selection.setChapter(
        { id: "gen" } as Book,
        2,
        fixture.componentInstance.verses,
      )
      layout().openBeside(REQUEST)

      ;(pane().querySelector("verse") as HTMLElement).click()
      fixture.detectChanges()

      expect(selection.verses()).toEqual([])
      expect(pane().querySelector(".verseNumber[role=button]")).toBeNull()
    })

    // The passage scrolls on its own, to the verses cited: its body is as tall as
    // the column, not as the chapter, or nothing could be scrolled.
    it("scrolls inside its own pane, and opens at the verses cited", async () => {
      await render()
      layout().openBeside(REQUEST)
      for (const verse of pane().querySelectorAll("verse")) {
        ;(verse as HTMLElement).style.display = "block"
        ;(verse as HTMLElement).style.height = "500px"
      }
      const body = pane().querySelector(".parallel-body") as HTMLElement
      expect(body.clientHeight).toBeLessThan(body.scrollHeight)

      fixture.debugElement
        .query(By.directive(StudyBesideComponent))
        .componentInstance.scrollToCitation()

      // Verse 3 stands above the cited 4: its height is scrolled past.
      expect(body.scrollTop).toBeGreaterThan(400)
    })

    it("names the passage before its text arrives", async () => {
      await render()
      const pending = new Subject<Chapter>()
      api.getChapter.mockReturnValue(pending)

      layout().openBeside(REQUEST)

      expect(layout().beside()?.label).toBe("Job 38,4-6")
      expect(pane().textContent).toContain("A carregar…")

      pending.next(JOB)
      fixture.detectChanges()
      expect(pane().querySelectorAll("verse")).toHaveLength(5)
    })

    // The first passage's answer comes after the reader asked for a second.
    it("is not replaced by the late answer of a passage asked for before it", async () => {
      await render()
      const first = new Subject<Chapter>()
      const second = new Subject<Chapter>()
      api.getChapter.mockReturnValueOnce(first).mockReturnValueOnce(second)
      layout().openBeside(REQUEST)
      layout().openBeside({ ...REQUEST, key: "job:39", label: "Job 39,1" })

      first.next(JOB)
      expect(layout().beside()?.chapter).toBeUndefined()
      expect(layout().beside()?.label).toBe("Job 39,1")

      second.next({ ...JOB, number: 39 })
      expect(layout().beside()?.chapter?.number).toBe(39)
    })

    // The subscription is let go as the second is asked for; the check is the
    // second line of defence, for an answer that gets in all the same.
    it("ignores an outcome for a passage that is no longer the one open", async () => {
      await render()
      api.getChapter.mockReturnValue(new Subject<Chapter>())
      layout().openBeside(REQUEST)
      layout().openBeside({ ...REQUEST, key: "job:39", label: "Job 39,1" })
      const settle = layout()["settleBeside"].bind(layout())

      settle(REQUEST, { chapter: JOB })
      settle(REQUEST, { failed: true })

      expect(layout().beside()?.chapter).toBeUndefined()
      expect(layout().beside()?.failed).toBeUndefined()
      expect(pane().textContent).toContain("A carregar…")
    })

    it("does not come back for an outcome that arrives after it was closed", async () => {
      await render()
      api.getChapter.mockReturnValue(new Subject<Chapter>())
      layout().openBeside(REQUEST)
      layout().closeBeside()

      layout()["settleBeside"](REQUEST, { chapter: JOB })

      expect(layout().beside()).toBeNull()
    })

    it("says when a passage could not be fetched, and asks again on request", async () => {
      await render()
      api.getChapter.mockReturnValue(throwError(() => new Error("offline")))
      layout().openBeside(REQUEST)
      expect(layout().beside()?.failed).toBe(true)
      expect(pane().textContent).toContain("Não foi possível carregar")

      api.getChapter.mockReturnValue(of(JOB))
      layout().retryBeside()

      expect(layout().beside()?.failed).toBeFalsy()
      expect(layout().beside()?.chapter).toBe(JOB)
    })

    // The verses the reference names stand out in the chapter around them.
    it("marks the verses the reference names, and no others", async () => {
      await render()
      layout().openBeside(REQUEST)

      const cited = Array.from(pane().querySelectorAll("verse.cited")).map(
        (verse) => verse.id,
      )
      expect(cited).toEqual(["parallel-4", "parallel-5", "parallel-6"])
      // Drawn by the verse's own highlight, on its runs of text.
      expect(pane().querySelectorAll("verse.verse-highlight")).toHaveLength(3)
    })

    it("marks a single named verse, and nothing for a whole chapter", async () => {
      await render()

      layout().openBeside({ ...REQUEST, verseEnd: undefined })
      expect(pane().querySelectorAll("verse.cited")).toHaveLength(1)

      layout().openBeside({
        ...REQUEST,
        verseStart: undefined,
        verseEnd: undefined,
      })
      expect(pane().querySelectorAll("verse.cited")).toHaveLength(0)
    })

    it("marks the rest of the chapter for a reference that runs on", async () => {
      await render()

      layout().openBeside({ ...REQUEST, runsOn: true })

      expect(pane().querySelectorAll("verse.cited")).toHaveLength(4)
    })

    it("folds the panel away to make room, and gives it back", async () => {
      await render()

      layout().openBeside(REQUEST)
      expect(panelFolded()).toBe(true)
      // Borrowed, not chosen: the reader's own preference is untouched.
      expect(preferences.getStudyPanelCollapsed()).toBe(false)

      layout().closeBeside()
      expect(panelFolded()).toBe(false)
    })

    // The widths a passage beside the chapter asks the columns for must not
    // beat a fold: the folded panel was left as wide as it is unfolded.
    it("keeps the borrowed panel a strip, whatever the width a passage asks of it", async () => {
      await render()

      layout().openBeside(REQUEST)

      expect(
        getComputedStyle(container())
          .getPropertyValue("--study-panel-width")
          .trim(),
      ).toBe("48px")
    })

    it("leaves a panel the reader folded folded", async () => {
      await render({ panel: true })

      layout().openBeside(REQUEST)
      layout().closeBeside()

      expect(panelFolded()).toBe(true)
    })

    it("does not unfold a panel the reader opened while comparing", async () => {
      await render()
      layout().openBeside(REQUEST)

      layout().togglePanel()
      expect(panelFolded()).toBe(false)
      layout().closeBeside()

      expect(panelFolded()).toBe(false)
    })

    it("closes from its own button", async () => {
      await render()
      layout().openBeside(REQUEST)

      ;(pane().querySelector(".parallel-close") as HTMLElement).click()

      expect(layout().beside()).toBeNull()
      expect(pane()).toBeNull()
    })

    // The same text twice is not a parallel.
    it("closes itself once the chapter it holds is the one being read", async () => {
      await render()
      layout().openBeside(REQUEST)

      fixture.componentInstance.chapter.set({
        bookId: "job",
        number: 38,
        verses: [],
      } as unknown as Chapter)
      fixture.detectChanges()

      expect(layout().beside()).toBeNull()
    })

    it("stays open on a chapter it is not a copy of", async () => {
      await render()
      layout().openBeside(REQUEST)

      fixture.componentInstance.chapter.set({
        bookId: "gen",
        number: 3,
        verses: [],
      } as unknown as Chapter)
      fixture.detectChanges()

      expect(layout().beside()?.label).toBe("Job 38,4-6")
    })

    it("has a divider of its own, moved by the keys like the others", async () => {
      await render()
      layout().openBeside(REQUEST)
      const divider = fixture.nativeElement.querySelector(
        ".split-divider",
      ) as HTMLElement
      expect(divider.getAttribute("role")).toBe("separator")

      divider.dispatchEvent(new Event("focus"))
      divider.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      )

      expect(preferences.getStudyColumnWidths().split).toBeGreaterThan(0)
    })

    // The panel is where "Abrir ao lado" comes from.
    it("opens when the panel asks for a passage", async () => {
      await render()
      const panel = fixture.debugElement.query(
        By.directive(StudyPanelComponent),
      )

      panel.componentInstance.openBeside.emit(REQUEST)

      expect(layout().beside()?.key).toBe("job:38")
    })
  })

  describe("the reading trail", () => {
    // Where the reader has arrived, so the trail can lead back.
    it("notes the chapter on screen, and each one the reader goes on to", async () => {
      await render()
      const trail = TestBed.inject(ReadingTrailService)
      expect(trail.entries.map((e) => e.label)).toEqual(["Gn 2"])
      expect(trail.entries[0].link).toEqual(["/", "gn", "2"])

      fixture.componentInstance.chapter.set({
        bookId: "gen",
        number: 3,
        verses: [],
      } as unknown as Chapter)
      fixture.detectChanges()

      expect(trail.entries.map((e) => e.label)).toEqual(["Gn 2", "Gn 3"])
    })

    it.each([
      ["/gn/3?verseStart=12&q=x", { verseStart: "12" }],
      ["/gn/3?verseStart=1&verses=1-3.5", { verseStart: "1", verses: "1-3.5" }],
    ])("keeps the verses %s names, for the way back", async (url, params) => {
      await render()
      vi.spyOn(TestBed.inject(Router), "url", "get").mockReturnValue(url)
      fixture.componentInstance.chapter.set({
        bookId: "gen",
        number: 3,
        verses: [],
      } as unknown as Chapter)
      fixture.detectChanges()

      const trail = TestBed.inject(ReadingTrailService)
      expect(trail.entries.at(-1)?.queryParams).toEqual(params)
    })

    it("names an introduction as one", async () => {
      await render()

      fixture.componentInstance.chapter.set({
        bookId: "gen",
        number: 0,
        verses: [],
      } as unknown as Chapter)
      fixture.detectChanges()

      expect(TestBed.inject(ReadingTrailService).entries.at(-1)?.label).toBe(
        "Gn · Intro",
      )
    })
  })

  describe("the keyboard", () => {
    const press = (
      key: string,
      init: KeyboardEventInit = {},
      target?: Element,
    ) => {
      const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...init,
      })
      ;(target ?? document.body).dispatchEvent(event)
      fixture.detectChanges()
      return event
    }
    const chosen = () =>
      TestBed.inject(VerseSelectionService)
        .verses()
        .map((verse) => verse.number)
    const prepare = async () => {
      await render()
      TestBed.inject(VerseSelectionService).setChapter(
        { id: "gen" } as Book,
        2,
        fixture.componentInstance.verses,
      )
    }

    // The one that matters: a verse is what the panel is about.
    it("steps through the verses with j and k, through the reader's own selection", async () => {
      await prepare()

      press("j")
      expect(chosen()).toEqual([1])
      press("j")
      expect(chosen()).toEqual([2])
      press("k")
      expect(chosen()).toEqual([1])
    })

    // The page scrolls the chosen verse into view: that is not the reader's scroll.
    it("does not count the scroll of a step as the reader's, after a recent wheel", async () => {
      await prepare()
      const pane = fixture.nativeElement.querySelector(
        ".study-pane",
      ) as HTMLElement
      pane.dispatchEvent(new Event("wheel"))
      for (const verse of fixture.nativeElement.querySelectorAll("verse")) {
        ;(verse as HTMLElement).style.display = "block"
        ;(verse as HTMLElement).style.height = "900px"
      }
      pane.style.overflowY = "auto"
      pane.style.height = "300px"
      pane.style.flex = "none"

      press("j")
      pane.dispatchEvent(new Event("scroll"))
      await new Promise((resolve) => requestAnimationFrame(resolve))

      expect(layout().readerScroll()).toBe(0)
    })

    it("stops at the ends of the chapter", async () => {
      await prepare()
      press("j")

      press("k")
      press("k")
      expect(chosen()).toEqual([1])

      for (let i = 0; i < 5; i++) press("j")
      expect(chosen()).toEqual([3])
    })

    // The panel is following it too: the chosen verse is named there.
    it("lets the panel follow the verse stepped to", async () => {
      await prepare()

      press("j")
      press("j")
      await fixture.whenStable()
      fixture.detectChanges()

      expect(
        fixture.nativeElement.querySelector("study-panel .verse-caption")
          ?.textContent,
      ).toContain("Versículo 2")
    })

    it("shows the tabs with 1, 2, 3 and 4, and searches with /", async () => {
      await prepare()
      const active = () =>
        fixture.nativeElement.querySelector(".tab.active")?.textContent?.trim()

      press("2")
      expect(active()).toBe("Rodapé")
      press("3")
      expect(active()).toBe("Notas")
      press("4")
      expect(active()).toBe("Pesquisar")
      press("1")
      expect(active()).toBe("Referências")
      press("/")
      expect(active()).toBe("Pesquisar")
      expect(document.activeElement?.id).toBe("study-search")
    })

    // n is for writing: the tab, and the caret in the note of the verse chosen.
    it("shows the notes with n, and puts the caret in the note of the verse chosen", async () => {
      await prepare()
      press("j")

      press("n")

      expect(
        fixture.nativeElement.querySelector(".tab.active")?.textContent?.trim(),
      ).toBe("Notas")
      await vi.waitFor(() =>
        expect(document.activeElement?.id).toBe("study-note-text"),
      )
    })

    // n typed into a box is an n.
    it("leaves n to a text box", async () => {
      await prepare()
      press("/")
      const box = document.getElementById("study-search") as HTMLInputElement

      const typed = press("n", {}, box)

      expect(typed.defaultPrevented).toBe(false)
      expect(
        fixture.nativeElement.querySelector(".tab.active")?.textContent?.trim(),
      ).toBe("Pesquisar")
    })

    // The bar's Nota, in study mode: the tab beside the text, not a sheet over it.
    it("answers the bar's Nota with the notes tab, and keeps the verse chosen", async () => {
      await prepare()
      press("j")
      const sheet = vi.spyOn(TestBed.inject(MatBottomSheet), "open")

      TestBed.inject(NotesService).openForSelection()
      fixture.detectChanges()

      expect(sheet).not.toHaveBeenCalled()
      expect(chosen()).toEqual([1])
      expect(
        fixture.nativeElement.querySelector(".tab.active")?.textContent?.trim(),
      ).toBe("Notas")
      await vi.waitFor(() =>
        expect(document.activeElement?.id).toBe("study-note-text"),
      )
    })

    it("folds the rail with l and the panel with p, and unfolds the panel for a tab", async () => {
      await prepare()

      press("l")
      expect(container().classList.contains("rail-collapsed")).toBe(true)
      press("p")
      expect(container().classList.contains("panel-collapsed")).toBe(true)

      press("2")
      expect(container().classList.contains("panel-collapsed")).toBe(false)
    })

    it("lists the keys with ?", async () => {
      await prepare()
      const open = vi.spyOn(TestBed.inject(MatDialog), "open")

      press("?", { shiftKey: true })

      expect(open).toHaveBeenCalledWith(
        StudyShortcutsComponent,
        expect.anything(),
      )
      TestBed.inject(MatDialog).closeAll()
    })

    // A text box's own keys: the caret, not the page.
    it("stays out of a text box's way, and Escape leaves it", async () => {
      await prepare()
      press("2")
      press("/")
      const box = document.getElementById("study-search") as HTMLInputElement
      expect(document.activeElement).toBe(box)

      const typed = press("j", {}, box)
      expect(typed.defaultPrevented).toBe(false)
      expect(chosen()).toEqual([])

      press("Escape", {}, box)
      expect(document.activeElement).not.toBe(box)
    })

    it("is for the reader to turn off, and then the keys are left alone", async () => {
      await prepare()
      TestBed.inject(StudyModeService).setShortcutsEnabled(false)

      const event = press("j")

      expect(event.defaultPrevented).toBe(false)
      expect(chosen()).toEqual([])
    })

    it("leaves a key held with Ctrl to the browser", async () => {
      await prepare()

      const event = press("l", { ctrlKey: true })

      expect(event.defaultPrevented).toBe(false)
      expect(container().classList.contains("rail-collapsed")).toBe(false)
    })

    // A dialog or menu is open: the keys are theirs.
    it("waits while a dialog is open over the page", async () => {
      await prepare()
      const backdrop = document.createElement("div")
      backdrop.className = "cdk-overlay-backdrop-showing"
      document.body.appendChild(backdrop)

      const event = press("j")
      backdrop.remove()

      expect(event.defaultPrevented).toBe(false)
      expect(chosen()).toEqual([])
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

    // What a screen reader announces must be the width drawn, in range.
    describe("announce the width they are drawn at", () => {
      const nextFrame = () =>
        new Promise((resolve) => requestAnimationFrame(resolve))
      const announced = (name: string, attr = "aria-valuenow") =>
        Number(divider(name).getAttribute(attr))
      const drawn = (selector: string) =>
        Math.round(
          (
            fixture.nativeElement.querySelector(selector) as HTMLElement
          ).getBoundingClientRect().width,
        )
      // A window that can spare the columns' own limits.
      beforeEach(() => vi.stubGlobal("innerWidth", 1600))
      const expectDrawn = () => {
        expect(announced("rail")).toBe(
          Math.min(420, Math.max(160, drawn(".study-rail"))),
        )
        expect(announced("panel")).toBe(
          Math.min(560, Math.max(240, drawn(".study-aside"))),
        )
      }

      it("when the layout is drawn, before anything is focused", async () => {
        await render()
        await nextFrame()
        fixture.detectChanges()

        expectDrawn()
        expect(announced("rail")).toBeGreaterThan(0)
      })

      it("after a reset, which hands the width back to the layout", async () => {
        await render({ widths: { rail: 400, panel: 500 } })
        for (const name of ["rail", "panel"]) {
          divider(name).dispatchEvent(
            new KeyboardEvent("keydown", { key: "Home", bubbles: true }),
          )
        }
        fixture.detectChanges()

        expectDrawn()
      })

      // The rail and panel follow the window (vw), which a test cannot resize:
      // so this checks the watch itself. When the layout is given another
      // size the dividers are read again, which is what keeps them true.
      it("are read again as the layout is resized", async () => {
        await render()
        await nextFrame()
        const measure = vi.spyOn(layout().columns, "measure")
        const host = fixture.debugElement.query(
          By.directive(StudyLayoutComponent),
        ).nativeElement as HTMLElement
        host.style.width = `${host.getBoundingClientRect().width - 40}px`
        await nextFrame()
        await nextFrame()

        expect(measure).toHaveBeenCalled()
      })
    })

    // A passage opened beside the chapter changes the columns without changing
    // the layout's own size, so the resize watch never sees it.
    describe("with a passage beside the chapter", () => {
      const nextFrame = () =>
        new Promise((resolve) => requestAnimationFrame(resolve))
      const rect = (selector: string) =>
        (
          fixture.nativeElement.querySelector(selector) as HTMLElement
        ).getBoundingClientRect().width
      beforeEach(() => vi.stubGlobal("innerWidth", 1600))

      it("announces the split it is drawn at when the passage opens", async () => {
        await render()
        await nextFrame()
        layout().openBeside(REQUEST)
        fixture.detectChanges()

        const drawn = Math.round(
          Math.min(
            75,
            Math.max(25, (rect(".study-pane") / rect(".study-column")) * 100),
          ),
        )
        expect(Number(divider("split").getAttribute("aria-valuenow"))).toBe(
          drawn,
        )
      })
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

  // The panel follows what is on screen when nothing is chosen.
  it("works out the verse at the top of the text as it scrolls", async () => {
    await render()
    const pane = fixture.nativeElement.querySelector(
      ".study-pane",
    ) as HTMLElement
    for (const verse of fixture.nativeElement.querySelectorAll("verse")) {
      ;(verse as HTMLElement).style.display = "block"
      ;(verse as HTMLElement).style.height = "900px"
    }
    pane.style.overflowY = "auto"
    pane.style.height = "300px"
    pane.style.flex = "none"

    pane.scrollTop = 1000
    pane.dispatchEvent(new Event("scroll"))
    await new Promise((resolve) => requestAnimationFrame(resolve))

    expect(layout().visibleVerse()).toBe(2)
  })

  // Scrolls the page makes for the reader (stepping to a verse) must not take
  // the panel off the verse chosen: only the reader's own do.
  describe("which scrolls are the reader's", () => {
    const scroll = async (before?: string | (() => void)) => {
      await render()
      const pane = fixture.nativeElement.querySelector(
        ".study-pane",
      ) as HTMLElement
      for (const verse of fixture.nativeElement.querySelectorAll("verse")) {
        ;(verse as HTMLElement).style.display = "block"
        ;(verse as HTMLElement).style.height = "900px"
      }
      pane.style.overflowY = "auto"
      pane.style.height = "300px"
      pane.style.flex = "none"
      if (typeof before === "string") pane.dispatchEvent(new Event(before))
      else before?.()
      pane.scrollTop = 1000
      pane.dispatchEvent(new Event("scroll"))
      await new Promise((resolve) => requestAnimationFrame(resolve))
    }

    it("counts a scroll that follows the wheel", async () => {
      await scroll("wheel")

      expect(layout().readerScroll()).toBe(1)
    })

    // A dragged scrollbar thumb fires nothing after its press.
    it("counts the scroll of a drag held longer than the input window", async () => {
      await render()
      const pane = fixture.nativeElement.querySelector(
        ".study-pane",
      ) as HTMLElement
      pane.dispatchEvent(new Event("pointerdown"))
      layout()["lastReaderInput"] = Number.NEGATIVE_INFINITY
      for (const verse of fixture.nativeElement.querySelectorAll("verse")) {
        ;(verse as HTMLElement).style.display = "block"
        ;(verse as HTMLElement).style.height = "900px"
      }
      pane.style.overflowY = "auto"
      pane.style.height = "300px"
      pane.style.flex = "none"
      pane.scrollTop = 1000
      pane.dispatchEvent(new Event("scroll"))
      await new Promise((resolve) => requestAnimationFrame(resolve))
      window.dispatchEvent(new Event("pointerup"))

      expect(layout().readerScroll()).toBe(1)
      expect(layout()["pointerHeld"]).toBe(false)
    })

    // The bar coming up moves the text past it, right after the reader's click.
    it("does not count the scroll that uncovers the verse chosen", async () => {
      await render()
      layout()["lastReaderInput"] = performance.now()
      const selection = TestBed.inject(VerseSelectionService)
      selection.setChapter(
        { id: "gen" } as Book,
        2,
        fixture.componentInstance.verses,
      )
      selection.tap(fixture.componentInstance.verses[0])
      TestBed.tick()

      expect(layout()["lastReaderInput"]).toBe(Number.NEGATIVE_INFINITY)
    })

    it("counts a scroll after a scrolling key, and not one after j", async () => {
      await render()
      const pane = fixture.nativeElement.querySelector(
        ".study-pane",
      ) as HTMLElement
      pane.dispatchEvent(new KeyboardEvent("keydown", { key: "j" }))
      expect(layout()["lastReaderInput"]).toBe(Number.NEGATIVE_INFINITY)
      pane.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown" }))
      expect(layout()["lastReaderInput"]).toBeGreaterThan(0)
    })

    // The reader scrolls the pane for them, and the panel stayed where it was.
    it("counts a scrolling key pressed with nothing focused", async () => {
      await scroll(() =>
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", { key: "PageDown", bubbles: true }),
        ),
      )

      expect(layout().readerScroll()).toBe(1)
    })

    it.each([
      ["PageDown", false, 1],
      ["Shift+PageDown, which the reader rejects", true, 0],
    ])("on a header button: %s", async (_name, shiftKey, times) => {
      const header = document.createElement("header")
      const button = header.appendChild(document.createElement("button"))
      document.body.append(header)

      await scroll(() =>
        button.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "PageDown",
            shiftKey,
            bubbles: true,
          }),
        ),
      )

      expect(layout().readerScroll()).toBe(times)
      header.remove()
    })

    // The panel unfolds for the footnotes a marker asked for, and the text
    // reflows under the reader's click.
    it("does not count the reflow of an unfolding panel as the reader's scroll", async () => {
      await render()
      layout()["lastReaderInput"] = performance.now()

      layout()["showTab"]("footnotes")

      expect(layout()["lastReaderInput"]).toBe(Number.NEGATIVE_INFINITY)
    })

    // Only one of pointerup/pointercancel ends a press: the other must not stay on window.
    it("leaves no listener behind once a press has ended", async () => {
      await render()
      const pane = fixture.nativeElement.querySelector(
        ".study-pane",
      ) as HTMLElement
      const add = vi.spyOn(window, "addEventListener")
      const remove = vi.spyOn(window, "removeEventListener")
      pane.dispatchEvent(new Event("pointerdown"))
      window.dispatchEvent(new Event("pointerup"))
      const signals = add.mock.calls
        .filter(([name]) => name === "pointerup" || name === "pointercancel")
        .map(([, , options]) => (options as AddEventListenerOptions).signal)

      expect(signals).toHaveLength(2)
      expect(signals.every((signal) => signal?.aborted)).toBe(true)
      remove.mockRestore()
    })

    it("lets go of a held press when the page scrolls for the reader", async () => {
      await render()
      fixture.nativeElement
        .querySelector(".study-pane")
        .dispatchEvent(new Event("pointerdown"))

      layout()["showTab"]("footnotes")

      expect(layout()["pointerHeld"]).toBe(false)
    })

    it("leaves a scroll the page made on its own uncounted", async () => {
      await scroll()

      expect(layout().visibleVerse()).toBe(2)
      expect(layout().readerScroll()).toBe(0)
    })
  })

  // At the pane's end the controls lay over the chapter's last lines.
  it("leaves room under the text for auto-scroll's controls", async () => {
    await render()
    const host = fixture.nativeElement as HTMLElement
    host.querySelector(".text-container")?.classList.add("study-active")
    const text = host.querySelector(".bookBlock") as HTMLElement
    expect(getComputedStyle(text).marginBottom).toBe("24px")

    fixture.componentInstance.player.set(true)
    await fixture.whenStable()

    expect(getComputedStyle(text).marginBottom).toBe("72px")
  })

  // Wider than tall, where the reading layout docks the player to the right
  // edge, over what are the notes here.
  it.each([false, true])(
    "stands the player between the text and the notice, over neither (tucked: %s)",
    async (tucked) => {
      const { innerWidth, innerHeight } = window
      await page.viewport(1024, 768)
      try {
        await render()
        const player = TestBed.inject(PodcastPlayerService)
        vi.spyOn(player, "episodesFor").mockReturnValue(
          of([{ day: 1, title: "Dia 1", url: "u", start: 0, end: 10 }]),
        )
        player.mode.set("audio")
        player.collapsed.set(tucked)
        fixture.componentInstance.player.set(true)
        const box = (selector: string) =>
          (
            fixture.nativeElement.querySelector(selector) as HTMLElement
          ).getBoundingClientRect()
        await vi.waitFor(() => {
          fixture.detectChanges()
          expect(
            fixture.nativeElement.querySelector(".auto-scroll-controls.audio"),
          ).not.toBeNull()
        })

        const sheet = box(tucked ? ".audio-mini" : ".audio-player")
        const column = box(".study-column")
        expect(sheet.top).toBeCloseTo(column.bottom, 0)
        expect(sheet.bottom).toBeCloseTo(box(".study-footer").top, 0)
        expect(sheet.left).toBeGreaterThanOrEqual(column.left)
        expect(sheet.right).toBeLessThanOrEqual(column.right)
        // The rail and the panel keep their whole height beside it.
        expect(box(".study-aside").bottom).toBeCloseTo(sheet.bottom, 0)

        // Verses chosen: their bar takes the foot, and the player goes above it.
        const bar = document.createElement("div")
        bar.className = "verse-selection-bar"
        document.body.append(bar)
        const raised = box(tucked ? ".audio-mini" : ".audio-player")
        // The player clears the bar, so the text leaves no room for it too.
        const text = fixture.nativeElement.querySelector(".bookBlock")
        expect(getComputedStyle(text).marginBottom).toBe("24px")
        bar.remove()
        expect(raised.bottom).toBeLessThan(sheet.bottom - 40)
      } finally {
        await page.viewport(innerWidth, innerHeight)
      }
    },
  )

  // The bar lay over the chapter's last verses, with no scrolling them clear.
  it("leaves room under the text for the bar of verses chosen", async () => {
    await render()
    const host = fixture.nativeElement as HTMLElement
    host.querySelector(".text-container")?.classList.add("study-active")
    const text = host.querySelector(".bookBlock") as HTMLElement
    const bar = document.createElement("div")
    bar.className = "verse-selection-bar"
    document.body.append(bar)
    document.documentElement.style.setProperty(
      "--selection-bar-height",
      "100px",
    )
    try {
      expect(getComputedStyle(text).marginBottom).toBe("124px")

      fixture.componentInstance.player.set(true)
      await fixture.whenStable()
      expect(getComputedStyle(text).marginBottom).toBe("172px")
    } finally {
      document.documentElement.style.removeProperty("--selection-bar-height")
      bar.remove()
    }
  })

  // Choosing a verse is the reader's own, by a tap or click on its text, and it
  // must go on working with the text projected into the three columns.
  describe("choosing a verse in the text", () => {
    const choose = async (index: number) => {
      ;(
        fixture.nativeElement.querySelectorAll("verse")[index] as HTMLElement
      ).click()
      fixture.detectChanges()
      await fixture.whenStable()
      fixture.detectChanges()
    }
    const giveChapter = () =>
      TestBed.inject(VerseSelectionService).setChapter(
        { id: "gen" } as Book,
        2,
        fixture.componentInstance.verses,
      )
    const caption = () =>
      fixture.nativeElement
        .querySelector("study-panel .verse-caption")
        ?.textContent?.trim()

    // Where #122 chose with its own selection, ours is the one the bar uses.
    it("lets the panel follow the verse chosen in the text", async () => {
      await render()
      giveChapter()
      expect(caption()).toBeUndefined()

      await choose(1)

      expect(caption()).toBe("Versículo 2 · sem referências cruzadas")
    })

    it("lets the panel go when the verse is let go", async () => {
      await render()
      giveChapter()
      await choose(1)

      await choose(1)

      expect(caption()).toBeUndefined()
    })

    // The marker's click is the verse chosen and the footnotes asked for.
    it("shows the footnotes when a footnote marker in the text is clicked", async () => {
      await render()
      TestBed.inject(VerseSelectionService).setChapter(
        { id: "gen" } as Book,
        2,
        fixture.componentInstance.verses,
      )

      ;(
        fixture.nativeElement.querySelector(".footnoteIndicator") as HTMLElement
      ).click()
      fixture.detectChanges()
      await fixture.whenStable()
      fixture.detectChanges()

      expect(
        fixture.nativeElement
          .querySelector("study-panel .tab.active")
          ?.textContent?.trim(),
      ).toBe("Rodapé")
      // And the footnote of the verse chosen is the one marked.
      expect(
        fixture.nativeElement.querySelector("study-panel .footnote.current"),
      ).not.toBeNull()
    })

    // The marker must not look dead while the panel is folded, as it is
    // beside an open passage.
    it("unfolds a folded panel for a footnote marker, and shows the footnotes", async () => {
      await render({ panel: true })
      giveChapter()
      expect(container().classList.contains("panel-collapsed")).toBe(true)

      ;(
        fixture.nativeElement.querySelector(".footnoteIndicator") as HTMLElement
      ).click()
      fixture.detectChanges()
      await fixture.whenStable()
      fixture.detectChanges()

      expect(container().classList.contains("panel-collapsed")).toBe(false)
      expect(
        fixture.nativeElement
          .querySelector("study-panel .tab.active")
          ?.textContent?.trim(),
      ).toBe("Rodapé")
    })

    it("selects it by a click on its text, as in the reading layout", async () => {
      await render()
      const selection = TestBed.inject(VerseSelectionService)
      const verses = fixture.componentInstance.verses as Verse[]
      selection.setChapter({ id: "gen" } as Book, 2, verses)

      const second = fixture.nativeElement.querySelectorAll("verse")[1]
      ;(second as HTMLElement).click()
      fixture.detectChanges()

      expect(selection.verses()).toEqual([verses[1]])
      expect(second.classList.contains("verse-selected")).toBe(true)
    })
  })

  // The side columns' controls read these, and they ship with this chunk.
  it("defines every token the study components paint with", async () => {
    await render()
    const style = getComputedStyle(container())

    for (const token of [
      "--study-surface",
      "--study-rule",
      "--study-muted",
      "--study-accent-text",
      "--study-focus",
      "--study-selection-color",
      "--study-type-label",
    ]) {
      expect(style.getPropertyValue(token).trim(), token).not.toBe("")
    }
  })

  // The reader's cream and brown, in both themes, and still legible on them.
  describe("its colours", () => {
    /** A token as the browser resolves it (the tokens are written with var()). */
    const resolved = (
      property: "color" | "background-color",
      token: string,
    ) => {
      const probe = document.createElement("span")
      probe.style.setProperty(property, `var(${token})`)
      document.body.appendChild(probe)
      const value = getComputedStyle(probe).getPropertyValue(property)
      probe.remove()
      return value
    }
    const text = (token: string) => resolved("color", token)
    const fill = (token: string) => resolved("background-color", token)
    const channels = (colour: string) =>
      (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)

    for (const theme of ["light", "dark"] as const) {
      describe(`in the ${theme} theme`, () => {
        beforeEach(async () => {
          await render()
          document.documentElement.classList.toggle(
            "dark-theme",
            theme === "dark",
          )
        })

        afterEach(() => document.documentElement.classList.remove("dark-theme"))

        it("keeps 4.5:1 for its text on the columns", () => {
          const page = fill("--background-color")
          for (const ground of ["--study-surface"]) {
            for (const ink of [
              "--text-color",
              "--study-muted",
              "--study-accent-text",
            ]) {
              expect(
                contrastRatio(text(ink), fill(ground), page),
                `${ink} on ${ground}`,
              ).toBeGreaterThanOrEqual(4.5)
            }
          }
        })

        it("keeps 3:1 for a control's border and the focus ring", () => {
          for (const ground of ["--study-surface"]) {
            for (const line of ["--study-control-border", "--study-focus"]) {
              expect(
                contrastRatio(fill(line), fill(ground)),
                `${line} on ${ground}`,
              ).toBeGreaterThanOrEqual(3)
            }
          }
        })

        // It had a coral of its own in the dark, beside the salmon headings.
        it("has the reader's own red", () => {
          expect(text("--study-accent-text")).toBe(text("--text-secondary"))
        })

        it("is warm, not blue-grey", () => {
          for (const ground of ["--study-surface"]) {
            const [red, , blue] = channels(fill(ground))
            expect(red, ground).toBeGreaterThan(blue)
          }
        })
      })
    }
  })

  describe("its type, as the reader sizes the text", () => {
    // The tokens ship with the layout's chunk, so they are there once it is.
    /** An element sized by a study token, inside a reader at this text size. */
    const sizeAt = (scale: string | null, token: string): string => {
      const reader = document.createElement("div")
      reader.className = "text-container"
      if (scale) reader.style.setProperty("--reader-text-scale", scale)
      const probe = document.createElement("span")
      probe.style.fontSize = `var(${token})`
      reader.appendChild(probe)
      document.body.appendChild(reader)
      const size = getComputedStyle(probe).fontSize
      reader.remove()
      return size
    }

    it("is what it always was at the standard size", async () => {
      await render()
      expect(sizeAt(null, "--study-type-label")).toBe("12px")
      expect(sizeAt(null, "--study-type-ui")).toBe("14px")
      expect(sizeAt("1", "--study-type-reading")).toBe("16px")
    })

    it("follows 'Aumentar texto', as the text beside it does", async () => {
      await render()
      expect(sizeAt("1.2", "--study-type-ui")).toBe("16.8px")
      expect(sizeAt("1.2", "--study-type-reading")).toBe("19.2px")
    })

    it("grows no further than the columns can use, at the largest text sizes", async () => {
      await render()
      expect(sizeAt("2.35", "--study-type-ui")).toBe("21px")
    })

    // Six sizes were in use (9.8, 12, 13, 14.7, 15, 16px): three are, whatever
    // the tab and whatever is open beside the text.
    // And in the two fonts the site ships: PT Serif was still named here after
    // the reader moved to Literata, and a button took the browser's Arial.
    it("sets everything the columns say in three sizes and the site's fonts", async () => {
      await render()
      layout().openBeside(REQUEST)
      fixture.detectChanges()
      const sizes = new Set<string>()
      const fonts = new Set<string>()
      const scan = () => {
        const roots: NodeListOf<HTMLElement> =
          fixture.nativeElement.querySelectorAll(
            "study-sidebar, study-panel, study-beside, .study-chrome, .study-footer",
          )
        for (const root of roots) {
          for (const element of root.querySelectorAll("*")) {
            // Icons are drawn glyphs, and the text beside is the reader's.
            if (element.closest("mat-icon, .bookBlock")) continue
            const says = Array.from(element.childNodes).some(
              (node) =>
                node.nodeType === Node.TEXT_NODE && !!node.textContent?.trim(),
            )
            if (says || element.matches("input, textarea")) {
              sizes.add(getComputedStyle(element).fontSize)
              fonts.add(getComputedStyle(element).fontFamily)
            }
          }
        }
      }
      const tabs: NodeListOf<HTMLElement> =
        fixture.nativeElement.querySelectorAll(".tab")
      for (const tab of tabs) {
        tab.click()
        fixture.detectChanges()
        scan()
      }
      scan()

      expect(sizes.size).toBeGreaterThan(1)
      for (const size of sizes) expect(["12px", "14px", "16px"]).toContain(size)
      for (const font of fonts) expect(font).toMatch(/^"?(Roboto|Literata)/)
      expect(
        getComputedStyle(fixture.nativeElement.querySelector(".study-footer"))
          .fontFamily,
      ).toContain("Literata")
    })
  })
})
