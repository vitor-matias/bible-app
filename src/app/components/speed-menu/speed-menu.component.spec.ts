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
})
