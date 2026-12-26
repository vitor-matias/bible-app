import { ComponentFixture, TestBed } from "@angular/core/testing"
import {
  MAT_BOTTOM_SHEET_DATA,
  MatBottomSheetRef,
} from "@angular/material/bottom-sheet"
import { filterSections } from "./search-filter"
import { SearchFilterSheetComponent } from "./search-filter-sheet.component"

describe("SearchFilterSheetComponent", () => {
  let fixture: ComponentFixture<SearchFilterSheetComponent>
  const dismiss = vi.fn()
  const box = (value: string) =>
    (fixture.nativeElement as HTMLElement).querySelector(
      `input[value="${value}"]`,
    ) as HTMLInputElement
  const press = (selector: string) =>
    (
      (fixture.nativeElement as HTMLElement).querySelector(
        selector,
      ) as HTMLButtonElement
    ).click()

  beforeEach(async () => {
    dismiss.mockClear()
    TestBed.configureTestingModule({
      providers: [
        {
          provide: MAT_BOTTOM_SHEET_DATA,
          useValue: {
            value: "jhn",
            label: "João",
            sections: filterSections((id) => id),
          },
        },
        { provide: MatBottomSheetRef, useValue: { dismiss } },
      ],
    })
    fixture = TestBed.createComponent(SearchFilterSheetComponent)
    await fixture.whenStable()
  })

  it("ticks several, and answers once on «Aplicar»", async () => {
    expect(box("jhn").checked).toBe(true)
    box("gen").click()
    await fixture.whenStable()
    expect(box("gen,exo,lev,num,deu").indeterminate).toBe(true)
    box("rom").click()
    expect(dismiss).not.toHaveBeenCalled()

    press(".apply")

    expect(dismiss).toHaveBeenCalledWith("gen,jhn,rom")
  })

  it("keeps both testaments ticked, and unticks them for the whole Bible", async () => {
    const boxes = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll("input"),
    ]
    boxes[0].click()
    await fixture.whenStable()
    boxes[1].click()
    await fixture.whenStable()
    expect(boxes.every((input) => input.checked)).toBe(true)

    press(".clear")
    await fixture.whenStable()

    expect(boxes.some((input) => input.checked)).toBe(false)
  })

  it("unticks everything for the whole Bible", async () => {
    press(".clear")
    await fixture.whenStable()
    expect(box("jhn").checked).toBe(false)

    press(".apply")

    expect(dismiss).toHaveBeenCalledWith("")
  })
})
