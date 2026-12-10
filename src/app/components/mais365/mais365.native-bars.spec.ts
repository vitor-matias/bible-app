import { Location } from "@angular/common"
import { signal } from "@angular/core"
import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { MatDialog } from "@angular/material/dialog"
import { provideRouter, Router } from "@angular/router"
import { Subject } from "rxjs"
import { Mais365Service } from "../../services/mais365.service"
import { Mais365ReminderService } from "../../services/mais365-reminder.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import { lastCall } from "../../testing/spy-obj"
import { Mais365Component } from "./mais365.component"

// The apps' bars over the page: their title, and the reminder's bell.
describe("Mais365Component in the apps' bars", () => {
  let fixture: ComponentFixture<Mais365Component>
  const actions = new Subject<{ id: string }>()
  const reminderEnabled = signal(false)
  const chrome = {
    enabled: true,
    android: false,
    actions$: actions,
    show: vi.fn(),
    hide: vi.fn(),
    setMedia: vi.fn(),
    setPodcast: vi.fn(),
    setAutoScroll: vi.fn(),
    releasePodcast: vi.fn(),
  }
  // No days: the title doesn't wait for the plan.
  const plan = {
    plan: {
      isLoading: signal(false),
      error: signal(undefined),
      reload: vi.fn(),
    },
    days: signal([]),
    done: signal([]),
    streak: signal(0),
    milestone: signal(null),
    finished: signal(null),
    celebrate: vi.fn(),
    today: signal(undefined),
    active: signal(null),
    stage: signal(null),
    introUntil: signal(null),
    inPrayer: signal(false),
    previous: signal(null),
    next: signal(null),
    load: vi.fn(),
  }
  const title = () =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      ".large-title",
    )

  async function create(android: boolean): Promise<void> {
    chrome.android = android
    chrome.show.mockClear()
    TestBed.configureTestingModule({
      imports: [Mais365Component],
      providers: [
        provideRouter([]),
        { provide: NativeChromeService, useValue: chrome },
        { provide: Mais365Service, useValue: plan },
        // The bell's state only: the reminder itself isn't this spec's.
        {
          provide: Mais365ReminderService,
          useValue: { enabled: reminderEnabled },
        },
      ],
    })
    fixture = TestBed.createComponent(Mais365Component)
    document.body.append(fixture.nativeElement)
    await fixture.whenStable()
  }

  afterEach(() => (fixture.nativeElement as HTMLElement).remove())

  // The podcast's cover leads the page: no large title of its own on iOS,
  // the bar's small one from the top, as on Android.
  it.each([false, true])(
    "leaves the title to the bar (Android: %s)",
    async (android) => {
      await create(android)
      expect(title()).toBeNull()
      expect(lastCall(chrome.show)[0]).toEqual({
        mode: "page",
        themeMode: expect.any(String),
        title: "+365",
        search: false,
        reminder: false,
        player: true,
      })
    },
  )

  // Owner: one player. The reader's is here too, its state sent with the
  // page's bars; nothing of auto-scroll, which has no text to scroll here.
  it("hosts the reader's player, which sends no auto-scroll here", async () => {
    chrome.setPodcast.mockClear()
    chrome.setAutoScroll.mockClear()
    await create(false)
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(
        "app-auto-scroll-controls",
      ),
    ).not.toBeNull()
    expect(chrome.setPodcast).toHaveBeenLastCalledWith(null)
    expect(chrome.setAutoScroll).toHaveBeenLastCalledWith(null)
    fixture.destroy()
    expect(chrome.releasePodcast).toHaveBeenCalled()
  })

  // A proper bar button in the apps, as their ··· and search: not the web's.
  // Playtest: back from +365 the reader opened at verse 1; through history it
  // finds the verse it was left at.
  it("goes back through history when an app page lies behind it", async () => {
    await create(false)
    const location = TestBed.inject(Location)
    const back = vi.spyOn(location, "back").mockImplementation(() => {})
    const navigate = vi
      .spyOn(TestBed.inject(Router), "navigate")
      .mockResolvedValue(true)
    vi.spyOn(location, "getState").mockReturnValue({ appDepth: 1 })
    actions.next({ id: "back" })
    expect(back).toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
    // Opened here (a notification, a cold start): the start page.
    vi.spyOn(location, "getState").mockReturnValue(null)
    actions.next({ id: "back" })
    expect(navigate).toHaveBeenCalledWith(["/"])
  })

  it("puts the reminder's bell in the bar, rings it, and opens it from there", async () => {
    reminderEnabled.set(false)
    await create(false)
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(".bell"),
    ).toBeNull()
    expect(lastCall(chrome.show)[0].reminder).toBe(false)
    const open = vi
      .spyOn(TestBed.inject(MatDialog), "open")
      .mockReturnValue({} as never)
    actions.next({ id: "reminder" })
    expect(open).toHaveBeenCalled()
    reminderEnabled.set(true)
    TestBed.tick()
    expect(lastCall(chrome.show)[0].reminder).toBe(true)
  })
})
