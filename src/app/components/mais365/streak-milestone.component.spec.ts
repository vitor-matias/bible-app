import { TestBed } from "@angular/core/testing"
import { MAT_DIALOG_DATA, MatDialogRef } from "@angular/material/dialog"
import { StreakMilestoneComponent } from "./streak-milestone.component"

describe("StreakMilestoneComponent", () => {
  const ref = { close: vi.fn() }
  const render = (days: number) => {
    TestBed.configureTestingModule({
      providers: [
        { provide: MatDialogRef, useValue: ref },
        { provide: MAT_DIALOG_DATA, useValue: { days } },
      ],
    })
    const fixture = TestBed.createComponent(StreakMilestoneComponent)
    fixture.detectChanges()
    return fixture.nativeElement as HTMLElement
  }
  const button = (el: HTMLElement, text: string) =>
    [...el.querySelectorAll("button")].find((b) =>
      b.textContent?.includes(text),
    ) as HTMLButtonElement

  beforeEach(() => ref.close.mockClear())

  it("says the days and the words of a milestone it knows", () => {
    const el = render(7)
    expect(el.querySelector("h2")?.textContent).toContain("7 dias seguidos")
    expect(el.querySelector("p")?.textContent).toContain(
      "Uma semana inteira com a Palavra.",
    )
  })

  it("falls back to one line for a run it has no words for", () => {
    const el = render(42)
    expect(el.querySelector("p")?.textContent).toContain(
      "42 dias com a Palavra.",
    )
  })

  it("closes with «share» from Partilhar and with nothing from Continuar", () => {
    const el = render(7)
    button(el, "Continuar").click()
    expect(ref.close).toHaveBeenLastCalledWith()
    button(el, "Partilhar").click()
    expect(ref.close).toHaveBeenLastCalledWith("share")
  })
})
