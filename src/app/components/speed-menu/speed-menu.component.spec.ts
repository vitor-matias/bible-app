import { TestBed } from "@angular/core/testing"
import { MatBottomSheet } from "@angular/material/bottom-sheet"
import { Subject } from "rxjs"
import { NativeChromeService } from "../../services/native-chrome.service"
import type { NativeChromeAction } from "../../services/native-chrome.types"
import { PodcastPlayerService } from "../../services/podcast-player.service"
import { SpeedMenuComponent } from "./speed-menu.component"

describe("SpeedMenuComponent", () => {
  // Owner: the +365 page in the apps opened the web's sheet; theirs instead.
  it("asks the apps for their sheet and takes its choice", () => {
    const actions = new Subject<NativeChromeAction>()
    const nativeChrome = {
      enabled: true,
      actions$: actions.asObservable(),
      showSpeed: vi.fn(),
    }
    TestBed.configureTestingModule({
      providers: [{ provide: NativeChromeService, useValue: nativeChrome }],
    })
    const sheet = vi.spyOn(TestBed.inject(MatBottomSheet), "open")
    const player = TestBed.inject(PodcastPlayerService)
    const fixture = TestBed.createComponent(SpeedMenuComponent)
    fixture.componentInstance.open()
    expect(nativeChrome.showSpeed).toHaveBeenCalledWith(player.rate())
    expect(sheet).not.toHaveBeenCalled()
    actions.next({ id: "podcast-rate", rate: 1.5 })
    expect(player.rate()).toBe(1.5)
    player.setRate(1)
  })

  it("opens its own bottom sheet on the web", () => {
    const sheet = vi.spyOn(TestBed.inject(MatBottomSheet), "open")
    const fixture = TestBed.createComponent(SpeedMenuComponent)
    fixture.componentInstance.open()
    expect(sheet).toHaveBeenCalledTimes(1)
    TestBed.inject(MatBottomSheet).dismiss()
  })

  // Playtest: «0,8 1 1,2» under «1×»; each with its ×, as the pill.
  it("labels its presets as the speed pill does", async () => {
    const fixture = TestBed.createComponent(SpeedMenuComponent)
    fixture.componentInstance.open()
    await vi.waitFor(() =>
      expect(document.querySelector(".speed-preset")).not.toBeNull(),
    )
    const labels = Array.from(
      document.querySelectorAll(".speed-preset"),
      (preset) => preset.textContent?.trim(),
    )
    expect(labels.length).toBeGreaterThan(0)
    for (const label of labels) expect(label).toMatch(/×$/)
    TestBed.inject(MatBottomSheet).dismiss()
  })

  // Owner: the skip buttons step by 15 s or by verse, chosen in this sheet.
  it("offers «Saltar» 15 s or Versículo, and keeps the choice", async () => {
    const player = TestBed.inject(PodcastPlayerService)
    const fixture = TestBed.createComponent(SpeedMenuComponent)
    fixture.componentInstance.open()
    await vi.waitFor(() =>
      expect(document.querySelector(".skip-by")).not.toBeNull(),
    )
    const options = Array.from(
      document.querySelectorAll<HTMLElement>(".skip-option"),
    )
    expect(options.map((each) => each.textContent?.trim())).toEqual([
      "15 s",
      "Versículo",
    ])
    expect(player.skipBy()).toBe("time")
    options[1].querySelector("button")?.click()
    expect(player.skipBy()).toBe("verse")
    expect(localStorage.getItem("audioSkipBy")).toBe("verse")
    TestBed.inject(MatBottomSheet).dismiss()
    localStorage.removeItem("audioSkipBy")
  })
})
