import { TestBed } from "@angular/core/testing"
import { OnboardingService } from "./onboarding.service"
import { PassagePickerHintService } from "./passage-picker-hint.service"
import { SplashService } from "./splash.service"

describe("PassagePickerHintService", () => {
  let service: PassagePickerHintService
  let onboarding: { isOpen: boolean; firstVisitOfferOwed: boolean }

  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem("passagePickerUsed", "false")
    onboarding = { isOpen: false, firstVisitOfferOwed: false }
    TestBed.resetTestingModule()
    TestBed.configureTestingModule({
      providers: [{ provide: OnboardingService, useValue: onboarding }],
    })
    service = TestBed.inject(PassagePickerHintService)
  })

  afterEach(() => localStorage.clear())

  it("plays for a reader who has not opened the picker, every time, until they do", () => {
    // Once a launch, not on every chapter (blind playtest: it kept covering text).
    expect(service.claim()).toBe("play")
    expect(service.claim()).toBe("done")
    service.markUsed()
    expect(service.claim()).toBe("done")
  })

  it("never plays once the picker has been opened", () => {
    service.markUsed()
    expect(service.claim()).toBe("done")
  })

  it("waits while the wizard is up, and plays once it has closed", () => {
    onboarding.isOpen = true
    expect(service.claim()).toBe("wait")
    onboarding.isOpen = false
    expect(service.claim()).toBe("play")
  })

  it("waits while the tour's offer to a shared passage is still due", () => {
    onboarding.firstVisitOfferOwed = true
    expect(service.claim()).toBe("wait")
    onboarding.firstVisitOfferOwed = false
    expect(service.claim()).toBe("play")
  })

  it("waits while the installed website's splash is up", () => {
    vi.spyOn(TestBed.inject(SplashService), "showing", "get").mockReturnValue(
      true,
    )
    expect(service.claim()).toBe("wait")
  })

  it("stays done for the session when storage refuses the write", () => {
    // The probe passes (the first read caches the storage); the write then fails.
    expect(service.claim()).toBe("play")
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full")
    })
    service.markUsed()
    expect(service.claim()).toBe("done")
    vi.restoreAllMocks()
  })

  it("does not play where it can't be remembered", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied")
    })
    TestBed.resetTestingModule()
    TestBed.configureTestingModule({
      providers: [{ provide: OnboardingService, useValue: onboarding }],
    })
    expect(TestBed.inject(PassagePickerHintService).claim()).toBe("done")
    vi.restoreAllMocks()
  })

  // The verse hint's check used it up, and it never played.
  it("is not used up by one only asking", () => {
    const asked = service.peek()
    expect(service.peek()).toBe(asked)
    expect(service.claim()).toBe(asked)
  })
})
