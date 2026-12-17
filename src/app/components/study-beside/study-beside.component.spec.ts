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
})
