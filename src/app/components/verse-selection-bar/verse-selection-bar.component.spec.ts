import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { provideRouter } from "@angular/router"
import { NativeChromeService } from "../../services/native-chrome.service"
import { VerseSelectionService } from "../../services/verse-selection.service"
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

  it("shows only while verses are chosen, with how many", () => {
    create()
    expect(bar()).toBeNull()

    selection.tap(verses[0])
    selection.tap(verses[1])
    fixture.detectChanges()
    expect(bar()?.textContent).toContain("2 versículos")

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

    expect(write).toHaveBeenCalledWith("v2\n— Génesis 1,2")
  })

  // The apps show the selection in their native bars.
  it("is not shown in the apps", () => {
    create(true)
    selection.tap(verses[0])
    fixture.detectChanges()

    expect(bar()).toBeNull()
  })
})
