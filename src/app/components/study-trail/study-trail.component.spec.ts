import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { provideRouter } from "@angular/router"
import {
  ReadingTrailService,
  type TrailEntry,
} from "../../services/reading-trail.service"
import { inLook } from "../../testing/selected-state"
import { lastCall } from "../../testing/spy-obj"
import { StudyTrailComponent } from "./study-trail.component"

function entry(label: string, key = label): TrailEntry {
  return { key, label, link: ["/", "mt", 22] }
}

describe("StudyTrailComponent", () => {
  let component: StudyTrailComponent
  let fixture: ComponentFixture<StudyTrailComponent>

  /** The trail as the layout keeps it: this component only shows it. */
  function setEntries(entries: TrailEntry[]): void {
    const trail = TestBed.inject(ReadingTrailService)
    trail.clear()
    for (const entry of entries) trail.visit(entry)
    fixture.detectChanges()
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StudyTrailComponent],
      providers: [provideRouter([])],
    }).compileComponents()

    fixture = TestBed.createComponent(StudyTrailComponent)
    component = fixture.componentInstance
  })

  it("names where the reader is before there is any way back", () => {
    setEntries([entry("Mateus 22")])

    expect(component.hasTrail).toBe(false)
    // The heading is the point of the row even with nowhere to go back to;
    // what it has nothing to offer yet is a way to clear the trail.
    const current = fixture.nativeElement.querySelector(".trail-current")
    expect(current.tagName).toBe("H1")
    expect(current.textContent.trim()).toBe("Mateus 22")
    expect(fixture.nativeElement.querySelector(".trail-link")).toBeNull()
    expect(fixture.nativeElement.querySelector(".trail-clear")).toBeNull()
  })

  it("keeps to the room left in a row, however long the trail", () => {
    const row = document.createElement("div")
    row.style.cssText = "display:flex;width:300px"
    fixture.nativeElement.before(row)
    row.append(fixture.nativeElement)
    setEntries(
      Array.from({ length: 12 }, (_, i) => entry(`Mateus ${i + 1}`, `${i}`)),
    )

    expect(fixture.nativeElement.getBoundingClientRect().width).toBeLessThan(
      301,
    )
    row.remove()
  })

  // The ‹ › after it in the header's row moved right with every chapter read.
  it("fills the row however short it is", () => {
    const row = document.createElement("div")
    row.style.cssText = "display:flex;width:300px"
    fixture.nativeElement.before(row)
    row.append(fixture.nativeElement)
    setEntries([entry("Mateus 22")])

    expect(fixture.nativeElement.getBoundingClientRect().width).toBe(300)
    row.remove()
  })

  it("shows nothing at all before the reader has arrived anywhere", () => {
    setEntries([])

    expect(fixture.nativeElement.querySelector(".study-trail")).toBeNull()
  })

  it("lists a chapter visited twice, twice", () => {
    // The trail records the way taken: Mateus → Lucas → Mateus keeps all
    // three steps. Tracked by key, the repeat breaks the loop's contract that
    // every track value is unique, and Angular reports it (NG0955).
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined)
    const error = vi.spyOn(console, "error").mockReturnValue(undefined)

    const mateus = entry("Mateus 22")
    const lucas = entry("Lucas 14")
    const marcos = entry("Marcos 12")
    setEntries([mateus, lucas, mateus])
    // The next step re-checks the steps already there, which is where the
    // loop compares their track keys and finds the chapter visited twice.
    setEntries([mateus, lucas, mateus, marcos])

    const labels = Array.from(
      fixture.nativeElement.querySelectorAll(".trail-item"),
    ).map((item) => (item as HTMLElement).textContent?.trim().split(/\s*›/)[0])
    expect(labels).toEqual(["Mateus 22", "Lucas 14", "Mateus 22", "Marcos 12"])
    const complaints = [...warn.mock.calls, ...error.mock.calls]
      .flat()
      .map(String)
    expect(complaints.some((line) => line.includes("NG0955"))).toBe(false)
  })

  it("lists the way back once the reader has travelled", () => {
    setEntries([entry("Mateus 22"), entry("Lucas 14"), entry("Marcos 12")])

    const labels = Array.from(
      fixture.nativeElement.querySelectorAll(".trail-item"),
    ).map((item) => (item as HTMLElement).textContent?.trim().split(/\s*›/)[0])
    expect(labels).toEqual(["Mateus 22", "Lucas 14", "Marcos 12"])
  })

  it("links every step except the one the reader is on", () => {
    setEntries([entry("Mateus 22"), entry("Lucas 14"), entry("Marcos 12")])

    expect(fixture.nativeElement.querySelectorAll(".trail-link").length).toBe(2)
    const current = fixture.nativeElement.querySelector(".trail-current")
    expect(current.textContent.trim()).toBe("Marcos 12")
    expect(current.getAttribute("aria-current")).toBe("page")
  })

  it("offers a way to start the trail again", () => {
    setEntries([entry("Mateus 22"), entry("Lucas 14")])

    fixture.nativeElement
      .querySelector(".trail-clear")
      .dispatchEvent(new MouseEvent("click"))
    fixture.detectChanges()

    // From where the reader is standing: that place is still the way back.
    expect(
      TestBed.inject(ReadingTrailService).entries.map((e) => e.label),
    ).toEqual(["Lucas 14"])
    expect(fixture.nativeElement.querySelector(".trail-clear")).toBeNull()
  })

  it("scrolls forward to the step the reader is on", () => {
    setEntries([entry("Mateus 22"), entry("Lucas 14")])
    const list = fixture.nativeElement.querySelector(".trail-list")
    const scrollTo = vi.spyOn(list, "scrollTo").mockReturnValue(undefined)

    TestBed.inject(ReadingTrailService).visit(entry("Marcos 12"))
    fixture.detectChanges()

    expect(scrollTo).toHaveBeenCalled()
    const [options] = lastCall(scrollTo) as [ScrollToOptions]
    expect(options.left).toBe(list.scrollWidth)
  })

  // A divider dragged after a long way: the name of the passage was cut off.
  it("keeps the step the reader is on in view as the row narrows", async () => {
    const row = document.createElement("div")
    row.style.cssText = "display:flex;width:600px"
    fixture.nativeElement.before(row)
    row.append(fixture.nativeElement)
    setEntries(
      Array.from({ length: 6 }, (_, i) => entry(`Mateus ${i + 1}`, `${i}`)),
    )
    const right = (selector: string) =>
      fixture.nativeElement.querySelector(selector).getBoundingClientRect()
        .right
    // The first measure, on being watched, is not the change.
    await new Promise((resolve) => setTimeout(resolve, 100))

    row.style.width = "300px"
    await vi.waitFor(() =>
      expect(right(".trail-current")).toBeLessThanOrEqual(
        right(".trail-list") + 1,
      ),
    )
    row.remove()
  })

  it("leaves the list alone where the DOM cannot scroll", () => {
    setEntries([entry("Mateus 22")])
    const list = fixture.nativeElement.querySelector(".trail-list")
    // The app is prerendered against domino, which has no Element.scrollTo.
    ;(list as { scrollTo?: unknown }).scrollTo = undefined

    expect(() => {
      TestBed.inject(ReadingTrailService).visit(entry("Lucas 14"))
      fixture.detectChanges()
    }).not.toThrow()
  })

  it("carries each step's verse through to its link", () => {
    setEntries([
      { ...entry("Mateus 22"), queryParams: { verseStart: 39 } },
      entry("Lucas 14"),
    ])

    expect(
      fixture.nativeElement.querySelector(".trail-link").getAttribute("href"),
    ).toBe("/mt/22?verseStart=39")
  })

  // It sits in the header's brown bar: a brown wash did not show there.
  it("washes a focused link and the clear button with cream", () => {
    setEntries([entry("Mateus 22"), entry("Lucas 14")])

    // The light theme: the dark one had a cream wash already.
    inLook({}, () => {
      for (const selector of [".trail-link", ".trail-clear"]) {
        const control = fixture.nativeElement.querySelector(
          selector,
        ) as HTMLElement
        control.style.transition = "none"
        control.focus()
        expect(getComputedStyle(control).backgroundColor, selector).toBe(
          "rgba(250, 235, 215, 0.1)",
        )
      }
    })
  })
})
