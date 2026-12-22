import { TestBed } from "@angular/core/testing"
import { provideRouter } from "@angular/router"
import { StudyBesideComponent } from "./study-beside.component"

describe("StudyBesideComponent", () => {
  // Zechariah 3 stores "8-9" as key 8 and "10" as key 9.
  it("marks the verse a citation prints, not the one stored under its number", () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] })
    const verses = [
      { number: 8, numberLabel: "8-9" },
      { number: 9, numberLabel: "10" },
    ].map(
      (v) =>
        ({
          ...v,
          bookId: "zec",
          chapterNumber: 3,
          text: [],
        }) as unknown as Verse,
    )
    const fixture = TestBed.createComponent(StudyBesideComponent)
    fixture.componentRef.setInput("passage", {
      key: "k",
      label: "Zacarias 3,10",
      bookId: "zec",
      chapterNumber: 3,
      verseStart: 10,
      link: [],
      queryParams: null,
      chapter: { bookId: "zec", number: 3, verses },
    })

    expect(verses.map((v) => fixture.componentInstance.isCited(v))).toEqual([
      false,
      true,
    ])
  })
  // A grey band behind every line of the cited verses weighed more than the
  // text it marked: the wash is the brand brown, light.
  describe("the verses it cites", () => {
    const passage = {
      key: "k",
      label: "Zacarias 3,10",
      bookId: "zec",
      chapterNumber: 3,
      verseStart: 2,
      link: [],
      queryParams: null,
      chapter: {
        bookId: "zec",
        number: 3,
        verses: [1, 2].map((number) => ({
          bookId: "zec",
          chapterNumber: 3,
          number,
          numberLabel: String(number),
          verseLabel: String(number),
          text: [{ type: "text", text: `verso ${number}` }],
        })),
      },
    }

    /** The colour painted behind the words of the verse, and the alpha of it. */
    const washOf = (fixture: { nativeElement: HTMLElement }, id: string) => {
      const run = fixture.nativeElement.querySelector(
        `[id="parallel-${id}"] .verseRun`,
      )
      const [, , , alpha = "1"] = (
        getComputedStyle(run as Element).backgroundColor.match(/[\d.]+/g) ?? []
      ).slice(0, 4)
      return Number(alpha)
    }

    afterEach(() => document.documentElement.classList.remove("dark-theme"))

    for (const theme of ["light", "dark"] as const) {
      it(`marks them with a light wash, not a band, in the ${theme} theme`, async () => {
        document.documentElement.classList.toggle(
          "dark-theme",
          theme === "dark",
        )
        TestBed.configureTestingModule({ providers: [provideRouter([])] })
        const fixture = TestBed.createComponent(StudyBesideComponent)
        fixture.componentRef.setInput("passage", passage)
        document.body.append(fixture.nativeElement)
        await fixture.whenStable()

        const cited = washOf(fixture, "2")
        expect(cited).toBeGreaterThan(0)
        expect(cited).toBeLessThanOrEqual(0.1)
        expect(washOf(fixture, "1")).toBe(0)
        fixture.nativeElement.remove()
      })
    }

    // The wash took the place of the reader's own colour.
    it("keeps the colour of one the reader highlighted", async () => {
      TestBed.configureTestingModule({ providers: [provideRouter([])] })
      const fixture = TestBed.createComponent(StudyBesideComponent)
      fixture.componentRef.setInput("passage", passage)
      document.body.append(fixture.nativeElement)
      await fixture.whenStable()
      const verse = fixture.nativeElement.querySelector('[id="parallel-2"]')
      verse.setAttribute("data-mark", "blue")

      const probe = document.createElement("span")
      probe.style.backgroundColor = "var(--mark-blue)"
      document.body.append(probe)
      expect(
        getComputedStyle(verse.querySelector(".verseRun")).backgroundColor,
      ).toBe(getComputedStyle(probe).backgroundColor)
      probe.remove()
      fixture.nativeElement.remove()
    })
  })
})
