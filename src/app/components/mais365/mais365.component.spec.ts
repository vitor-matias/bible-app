import { Location } from "@angular/common"
import { signal } from "@angular/core"
import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { MatDialog } from "@angular/material/dialog"
import { provideRouter, Router } from "@angular/router"
import { Capacitor } from "@capacitor/core"
import { page } from "vitest/browser"
import {
  localDay,
  Mais365Service,
  type PlanDay,
} from "../../services/mais365.service"
import { Mais365ReminderService } from "../../services/mais365-reminder.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import type { NativeShareOptions } from "../../services/native-chrome.types"
import { PodcastPlayerService } from "../../services/podcast-player.service"
import { ToastService } from "../../services/toast.service"
import { lastCall } from "../../testing/spy-obj"
import { Mais365Component } from "./mais365.component"

const reading = (bookId: string, bookName: string, chapter: number) => ({
  bookId,
  bookName,
  chapter,
  episode: { day: 1, title: "Dia 1", url: "u1", start: 0, end: 10 },
})
const intro: PlanDay = {
  day: 0,
  title: "Introdução à Criação do Mundo",
  theme: "Introdução à Criação do Mundo",
  priest: "Padre Miguel Vasconcelos e o Padre Francisco Molho",
  url: "u0",
  duration: 2269,
  readings: [],
  reflection: 0,
}
const day1: PlanDay = {
  day: 1,
  title: "No princípio",
  theme: "No princípio",
  priest: "Padre Miguel Vasconcelos",
  url: "u1",
  duration: 1344,
  readings: [
    reading("gen", "Génesis", 1),
    reading("gen", "Génesis", 2),
    reading("psa", "Salmo", 19),
  ],
  reflection: 688.72,
}

describe("Mais365Component", () => {
  let fixture: ComponentFixture<Mais365Component>
  const resource = {
    isLoading: signal(false),
    error: signal<unknown>(undefined),
    reload: vi.fn(),
  }
  const plan = {
    plan: resource,
    days: signal<PlanDay[]>([intro, day1]),
    load: vi.fn(),
    isActive: (day: PlanDay | undefined) =>
      !!day && plan.active()?.day === day.day,
    done: signal<number[]>([]),
    lastReadOn: signal<string | undefined>(undefined),
    clockDay: signal(localDay(new Date())),
    badgeEnabled: signal(true),
    setBadge: vi.fn(),
    doneOn: signal<Record<number, string>>({}),
    streak: signal(0),
    milestone: signal<{ days: number; key: string } | null>(null),
    finished: signal<{ section: string; key: string } | null>(null),
    celebrate: vi.fn(),
    isCelebrated: vi.fn((_key: string) => false),
    today: signal(intro),
    active: signal<PlanDay | null>(null),
    leavingForReading: vi.fn(),
    stage: signal<number | "reflection" | null>(null),
    previous: signal<PlanDay["readings"][0] | null>(null),
    next: signal<PlanDay["readings"][0] | "reflection" | "prayer" | null>(null),
    introUntil: signal<number | null>(null),
    inPrayer: signal(false),
    skip: vi.fn(),
    back: vi.fn(),
    link: (reading: PlanDay["readings"][0]) => [
      "/",
      reading.bookId,
      reading.chapter,
    ],
    query: () => null,
    start: vi.fn(),
    restart: vi.fn(),
    heardOf: vi.fn((_day: PlanDay): number[] => []),
    resumeAt: vi.fn(
      (_day: PlanDay): { at: number; seconds?: number } | null => null,
    ),
    end: vi.fn(),
    toggle: vi.fn(),
    markDone: vi.fn(),
  }
  // The page only says whether the day plays: the player is the reader's.
  const player = {
    playing: signal(false),
    onPlanPage: signal(false),
    mode: signal<"scroll" | "audio">("scroll"),
    collapsed: signal(false),
  }
  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? ""
  const button = (label: string) =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
        "button, a",
      ),
    ).find(
      (el) =>
        el.getAttribute("aria-label") === label ||
        el.textContent?.trim().endsWith(label) ||
        // A day's row: its title, over its readings.
        el.querySelector(".day-title")?.textContent === label,
    )

  beforeEach(() => {
    plan.days.set([intro, day1])
    plan.today.set(intro)
    plan.done.set([])
    plan.lastReadOn.set(undefined)
    plan.clockDay.set(localDay(new Date()))
    plan.doneOn.set({})
    plan.streak.set(0)
    plan.milestone.set(null)
    resource.isLoading.set(false)
    resource.error.set(undefined)
    plan.active.set(null)
    plan.stage.set(null)
    plan.next.set(null)
    plan.introUntil.set(null)
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: Mais365Service, useValue: plan },
        { provide: PodcastPlayerService, useValue: player },
        {
          provide: Mais365ReminderService,
          useValue: {
            enabled: signal(false),
            busy: signal(false),
            problem: signal(null),
            time: signal("08:00"),
            onlyUnread: signal(true),
            unsupported: null,
            prepare: vi.fn(),
          },
        },
      ],
    })
    fixture = TestBed.createComponent(Mais365Component)
    fixture.detectChanges()
  })

  // Owner: no text to follow here, the phone may lock while a day plays.
  it("tells the player the +365 page is open, until it closes", () => {
    expect(player.onPlanPage()).toBe(true)
    fixture.destroy()
    expect(player.onPlanPage()).toBe(false)
  })

  // EJNS's own cover and words, with the podcast credited.
  it("leads with the podcast's cover and a credit to EJNS", () => {
    const host: HTMLElement = fixture.nativeElement
    const cover = host.querySelector(".cover") as HTMLImageElement
    expect(cover.getAttribute("src")).toBe("imgs/mais365-cover.jpg")
    expect(cover.alt).toContain("a Bíblia inteira, um dia de cada vez")
    expect(host.querySelector(".intro")?.textContent).toContain("73 livros")
    const credit = host.querySelector(".credit") as HTMLAnchorElement
    expect(credit.href).toBe("https://mais365.ejns.pt/")
    expect(credit.target).toBe("_blank")
  })

  // A card of its own took room at the top: a bell in the corner opens it.
  it("offers the daily reminder behind a bell, not in a card on the page", async () => {
    const host: HTMLElement = fixture.nativeElement
    expect(host.querySelector("mais365-reminder")).toBeNull()
    const bell = host.querySelector(".lead .bell") as HTMLButtonElement
    expect(bell.getAttribute("aria-label")).toBe("Notificações")
    // Struck through while off.
    expect(bell.textContent?.trim()).toBe("notifications_off")
    bell.click()
    await fixture.whenStable()
    expect(
      document.querySelector(".mais365-reminder-dialog mais365-reminder"),
    ).not.toBeNull()
    TestBed.inject(MatDialog).closeAll()
  })

  it("keeps a day just marked read on the card, to show it and to undo it", () => {
    plan.today.set(day1)
    plan.days.set([intro, day1, { ...day1, day: 2, title: "Dia 2" }])
    fixture.detectChanges()
    // As the service: marked, today moves on to the next day.
    plan.markDone.mockImplementationOnce((day: number) => {
      plan.done.set([day])
      plan.today.set({ ...day1, day: 2, title: "Dia 2" })
    })
    button("Marcar como lido")?.click()
    fixture.detectChanges()
    expect(text()).toContain("Lido")
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(
        ".kicker .star-mark path",
      ),
    ).not.toBeNull()
    expect(button("Marcar como não lido")).toBeDefined()
  })

  // On day 120, the list opened at day 1: the days before now fold away.
  it("opens the list at the next day to read, the days before a tap away", () => {
    const days = Array.from({ length: 6 }, (_, i) => ({
      ...day1,
      day: i + 1,
      title: `Dia ${i + 1}`,
    }))
    const rows = () =>
      Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll(".day-number"),
        (row) => row.textContent?.trim(),
      )
    plan.days.set([intro, ...days])
    plan.today.set(days[4])
    fixture.detectChanges()
    // Dia 5 next: the two before it, then on. As many told as open.
    expect(rows()).toEqual(["Dia 3", "Dia 4", "Dia 5", "Dia 6"])
    button("Mostrar os 3 dias anteriores")?.click()
    fixture.detectChanges()
    expect(rows()).toEqual([
      "Dia 0",
      "Dia 1",
      "Dia 2",
      "Dia 3",
      "Dia 4",
      "Dia 5",
      "Dia 6",
    ])
    // The row folds them again.
    expect(text()).toContain("Ocultar os dias anteriores")
  })

  // Only an introduction before the fold: said as what it is, not «0 dias».
  it("tells introductions alone as introductions", () => {
    plan.days.set([
      intro,
      ...[1, 2, 3].map((day) => ({ ...day1, day, title: `Dia ${day}` })),
    ])
    plan.today.set({ ...day1, day: 3, title: "Dia 3" })
    fixture.detectChanges()
    expect(text()).toContain("Mostrar as introduções anteriores")
  })

  // Today falls back on the last day once all are read: it folded all but
  // the last three.
  it("folds nothing once every day is read", () => {
    const days = [1, 2, 3, 4, 5].map((day) => ({
      ...day1,
      day,
      title: `Dia ${day}`,
    }))
    plan.days.set([intro, ...days])
    plan.done.set([0, 1, 2, 3, 4, 5])
    plan.today.set(days[4])
    fixture.detectChanges()
    expect(text()).not.toContain("Mostrar")
    expect(
      (fixture.nativeElement as HTMLElement).querySelectorAll(".day").length,
    ).toBe(6)
  })

  it("tells the rows it folds, and folds none at the start", () => {
    plan.days.set([
      intro,
      ...[1, 2, 3, 4].map((day) => ({ ...day1, day, title: `Dia ${day}` })),
    ])
    plan.today.set({ ...day1, day: 4, title: "Dia 4" })
    fixture.detectChanges()
    expect(text()).toContain("Mostrar os 2 dias anteriores")
    plan.today.set(intro)
    fixture.detectChanges()
    expect(text()).not.toContain("Mostrar")
  })

  describe("sharing a day", () => {
    afterEach(() => vi.unstubAllGlobals())

    it("shares its name, its readings and a link that opens it", async () => {
      const share = vi.fn().mockResolvedValue(undefined)
      vi.stubGlobal("navigator", { ...navigator, share })
      // canShare is read as the page opens: a page of its own.
      fixture = TestBed.createComponent(Mais365Component)
      fixture.detectChanges()
      button("No princípio")?.click()
      fixture.detectChanges()
      button("Partilhar o dia")?.click()
      await fixture.whenStable()
      expect(share).toHaveBeenCalledWith({
        title: "+365",
        // One message: apart, some apps kept the link alone (owner).
        text: `Dia 1 do +365: «No princípio» (Génesis 1–2 · Salmo 19). ${window.location.origin}/mais365?dia=1`,
      })
    })

    // Firefox on a desktop has no share sheet: the link, copied.
    it("copies the link where there is no share sheet", async () => {
      const writeText = vi.fn().mockResolvedValue(undefined)
      vi.stubGlobal("navigator", {
        ...navigator,
        share: undefined,
        clipboard: { writeText },
      })
      const show = vi.spyOn(TestBed.inject(ToastService), "show")
      fixture = TestBed.createComponent(Mais365Component)
      fixture.detectChanges()
      button("Partilhar o dia")?.click()
      await fixture.whenStable()
      expect(writeText).toHaveBeenCalledWith(
        `+365: «Introdução à Criação do Mundo». ${window.location.origin}/mais365?dia=0`,
      )
      expect(show).toHaveBeenCalledWith("Ligação copiada.")
    })

    it("opens the day a shared link names", () => {
      vi.spyOn(TestBed.inject(Router), "url", "get").mockReturnValue(
        "/mais365?dia=1",
      )
      fixture = TestBed.createComponent(Mais365Component)
      fixture.detectChanges()
      TestBed.tick()
      fixture.detectChanges()
      expect(
        (fixture.nativeElement as HTMLElement).querySelector("#day-title")
          ?.textContent,
      ).toBe("No princípio")
    })

    // The apps keep the page: a link opened on it changed nothing.
    it("opens a day a link asks for with the page already showing", async () => {
      const router = TestBed.inject(Router)
      router.resetConfig([{ path: "mais365", children: [] }])
      await router.navigateByUrl("/mais365")
      fixture = TestBed.createComponent(Mais365Component)
      fixture.detectChanges()
      await router.navigateByUrl("/mais365?dia=1")
      TestBed.tick()
      fixture.detectChanges()
      expect(
        (fixture.nativeElement as HTMLElement).querySelector("#day-title")
          ?.textContent,
      ).toBe("No princípio")
    })

    // Number("") is 0: a cut-off link opened Dia 0, not the next day.
    it("opens the next day for an empty «?dia=»", () => {
      plan.today.set(day1)
      vi.spyOn(TestBed.inject(Router), "url", "get").mockReturnValue(
        "/mais365?dia=",
      )
      fixture = TestBed.createComponent(Mais365Component)
      fixture.detectChanges()
      TestBed.tick()
      fixture.detectChanges()
      expect(
        (fixture.nativeElement as HTMLElement).querySelector("#day-title")
          ?.textContent,
      ).toBe("No princípio")
    })

    // Silently today's card before.
    it.each([
      ["999", "O Dia 999 do +365 ainda não saiu."],
      ["abc", "Esse dia não existe no +365."],
      ["-1", "Esse dia não existe no +365."],
    ])("says a linked «?dia=%s» isn't there", (dia, message) => {
      const show = vi
        .spyOn(TestBed.inject(ToastService), "show")
        .mockImplementation(() => {})
      vi.spyOn(TestBed.inject(Router), "url", "get").mockReturnValue(
        `/mais365?dia=${dia}`,
      )
      fixture = TestBed.createComponent(Mais365Component)
      fixture.detectChanges()
      TestBed.tick()
      expect(show).toHaveBeenCalledWith(message)
    })
  })

  // Fallen behind one's own pace: a late starter isn't "278 dias em atraso".
  it("says how many days behind the reader's own pace", () => {
    const text = () => (fixture.nativeElement as HTMLElement).textContent ?? ""
    const day = (n: number) => ({ ...day1, day: n, title: `Dia ${n}` })
    plan.days.set([intro, day1, day(2), day(3), day(4), day(5)])
    // A newcomer, no day read: not behind.
    fixture.detectChanges()
    expect(text()).not.toContain("em atraso")

    // Started two days ago with Dia 1, read only that: Dia 2 was due
    // yesterday; today's isn't due before tomorrow.
    plan.done.set([1])
    plan.doneOn.set({ 1: "2026-11-25" })
    plan.clockDay.set("2026-11-27")
    fixture.detectChanges()
    expect(text()).toContain("1 dia em atraso")

    // A week on: 9 due, but only the 4 days out and unread can be.
    plan.clockDay.set("2026-12-04")
    fixture.detectChanges()
    expect(text()).toContain("4 dias em atraso")

    // A day marked by mistake, then unmarked, keeps its date: not a start.
    plan.done.set([])
    plan.doneOn.set({ 1: "2026-11-20" })
    plan.clockDay.set("2026-11-27")
    fixture.detectChanges()
    expect(text()).not.toContain("em atraso")

    // Read at the pace: nothing said.
    plan.done.set([1, 2])
    plan.doneOn.set({ 1: "2026-11-25", 2: "2026-11-26" })
    plan.clockDay.set("2026-11-27")
    fixture.detectChanges()
    expect(text()).not.toContain("em atraso")
  })

  // Dia 0 heard on day one said «1 dia em atraso» at once.
  it("doesn't start the pace from an introduction", () => {
    const text = () => (fixture.nativeElement as HTMLElement).textContent ?? ""
    const day = (n: number) => ({ ...day1, day: n, title: `Dia ${n}` })
    plan.days.set([intro, day1, day(2), day(3), day(4), day(5)])
    plan.done.set([0])
    plan.doneOn.set({ 0: "2026-11-27" })
    plan.clockDay.set("2026-11-27")
    fixture.detectChanges()
    expect(text()).not.toContain("em atraso")

    // Dia 0 a week before Dia 1: due from Dia 1's day, not Dia 0's.
    plan.done.set([0, 1])
    plan.doneOn.set({ 0: "2026-11-20", 1: "2026-11-25" })
    fixture.detectChanges()
    expect(text()).toContain("1 dia em atraso")
  })

  // Blind playtest: the row's circle looked like a checkbox and only opened the day.
  it("marks a day from its row's circle, without opening it", () => {
    const toggle = (fixture.nativeElement as HTMLElement).querySelector(
      'li[data-day="1"] .day-toggle',
    ) as HTMLButtonElement
    expect(toggle.getAttribute("aria-label")).toContain("Marcar como lido: ")
    const before = (fixture.nativeElement as HTMLElement).querySelector(
      "#day-title",
    )?.textContent
    toggle.click()
    expect(plan.markDone).toHaveBeenCalledWith(1, true)
    expect(
      (fixture.nativeElement as HTMLElement).querySelector("#day-title")
        ?.textContent,
    ).toBe(before)
  })

  // A week in a row: celebrated once, with a way to share it.
  describe("a streak's milestone", () => {
    afterEach(() => vi.unstubAllGlobals())

    const dialog = () =>
      document.querySelector("streak-milestone") as HTMLElement | null
    const inDialog = (label: string) =>
      Array.from(
        dialog()?.querySelectorAll<HTMLButtonElement>("button") ?? [],
      ).find((b) => b.textContent?.includes(label))

    it("celebrates it, and is done with it once closed", async () => {
      plan.milestone.set({ days: 7, key: "2026-11-20:7" })
      TestBed.tick()
      await fixture.whenStable()
      expect(dialog()?.textContent).toContain("7 dias seguidos")
      expect(dialog()?.textContent).toContain("Sete vezes por dia te louvo")
      inDialog("Continuar")?.click()
      await vi.waitFor(() => expect(dialog()).toBeNull())
      expect(plan.celebrate).toHaveBeenCalledWith("2026-11-20:7")
    })

    it("closes once another tab has celebrated it", async () => {
      plan.milestone.set({ days: 7, key: "2026-11-20:7" })
      TestBed.tick()
      await fixture.whenStable()
      expect(dialog()).not.toBeNull()
      plan.isCelebrated.mockReturnValue(true)
      plan.milestone.set(null)
      TestBed.tick()
      await vi.waitFor(() => expect(dialog()).toBeNull())
    })

    it("shares the days in a row from it", async () => {
      const share = vi.fn().mockResolvedValue(undefined)
      vi.stubGlobal("navigator", { ...navigator, share })
      plan.milestone.set({ days: 30, key: "2026-10-28:30" })
      TestBed.tick()
      await fixture.whenStable()
      inDialog("Partilhar")?.click()
      await vi.waitFor(() =>
        expect(share).toHaveBeenCalledWith({
          title: "+365",
          text: `Há 30 dias seguidos que leio a Bíblia com o +365. #mais365 #Podcast365 #Bíblia ${window.location.origin}/mais365`,
        }),
      )
      expect(plan.celebrate).toHaveBeenCalledWith("2026-10-28:30")
    })

    // Playtest: the sheet called off, the celebration and its picture were gone.
    it("offers a share called off again", async () => {
      const share = vi
        .fn()
        .mockRejectedValueOnce(new DOMException("", "AbortError"))
        .mockResolvedValue(undefined)
      vi.stubGlobal("navigator", { ...navigator, share })
      const offer = vi
        .spyOn(TestBed.inject(ToastService), "showOpen")
        .mockImplementation(() => {})
      plan.milestone.set({ days: 30, key: "2026-10-28:30" })
      TestBed.tick()
      await fixture.whenStable()
      inDialog("Partilhar")?.click()
      await vi.waitFor(() =>
        expect(offer).toHaveBeenCalledWith(
          "Não partilhado.",
          "Partilhar",
          expect.any(Function),
          // The apps' toast has no button to say «Partilhar».
          {
            message: "Não partilhado. Toque para partilhar.",
            symbol: "square.and.arrow.up",
          },
        ),
      )
      offer.mock.lastCall?.[2]()
      await vi.waitFor(() => expect(share).toHaveBeenCalledTimes(2))
      expect(share.mock.calls[1]).toEqual(share.mock.calls[0])
    })

    // Owner: "only shares a url, no text or image".
    it("shares a picture of them, the link inside the words", async () => {
      const share = vi.fn().mockResolvedValue(undefined)
      const canShare = vi.fn().mockReturnValue(true)
      vi.stubGlobal("navigator", { ...navigator, share, canShare })
      plan.milestone.set({ days: 30, key: "2026-10-28:30" })
      TestBed.tick()
      await fixture.whenStable()
      inDialog("Partilhar")?.click()
      await vi.waitFor(() => expect(share).toHaveBeenCalled())
      const [{ files, text, url }] = lastCall(share) as [ShareData]
      expect(text).toBe(
        `Há 30 dias seguidos que leio a Bíblia com o +365. #mais365 #Podcast365 #Bíblia ${window.location.origin}/mais365`,
      )
      expect(url).toBeUndefined()
      expect(files?.[0].type).toBe("image/png")
      expect(files?.[0].size).toBeGreaterThan(0)
    })

    it("goes from a finished section to the next one's introduction", async () => {
      plan.days.set([
        intro,
        day1,
        { ...intro, day: 6.5, title: "Introdução aos Patriarcas" },
      ])
      plan.finished.set({
        section: "Criação do Mundo",
        key: "section:Criação do Mundo",
      })
      TestBed.tick()
      await fixture.whenStable()
      inDialog("Próximo período")?.click()
      await vi.waitFor(() => expect(dialog()).toBeNull())
      fixture.detectChanges()
      expect(
        (fixture.nativeElement as HTMLElement).querySelector("#day-title")
          ?.textContent,
      ).toContain("Introdução aos Patriarcas")
      plan.finished.set(null)
    })

    // The day turned the reader to a chapter with the sheet still up.
    it("opens the plan for «Próximo período» once its page is gone", async () => {
      plan.days.set([intro, day1, { ...intro, day: 6.5 }])
      plan.finished.set({
        section: "Criação do Mundo",
        key: "section:Criação do Mundo",
      })
      TestBed.tick()
      await fixture.whenStable()
      const navigate = vi
        .spyOn(TestBed.inject(Router), "navigate")
        .mockResolvedValue(true)
      const replace = vi.spyOn(TestBed.inject(Location), "replaceState")
      fixture.destroy()
      inDialog("Próximo período")?.click()
      await vi.waitFor(() =>
        expect(navigate).toHaveBeenCalledWith(["/mais365"], {
          queryParams: { dia: 6.5 },
        }),
      )
      expect(replace).not.toHaveBeenCalled()
      plan.finished.set(null)
    })

    it("shares a finished section as a picture too", async () => {
      const share = vi.fn().mockResolvedValue(undefined)
      const canShare = vi.fn().mockReturnValue(true)
      vi.stubGlobal("navigator", { ...navigator, share, canShare })
      plan.finished.set({ section: "Deserto", key: "section:Deserto" })
      TestBed.tick()
      await fixture.whenStable()
      inDialog("Partilhar")?.click()
      await vi.waitFor(() => expect(share).toHaveBeenCalled())
      const [{ files, text }] = lastCall(share) as [ShareData]
      expect(text).toBe(
        `Concluí o período «Deserto» da Bíblia com o +365. #mais365 #Podcast365 #Bíblia ${window.location.origin}/mais365`,
      )
      expect(files?.[0].type).toBe("image/png")
      plan.finished.set(null)
      await vi.waitFor(() => expect(dialog()).toBeNull())
    })

    it("hands the apps the picture, the link inside the words", async () => {
      const native = TestBed.inject(NativeChromeService)
      Object.assign(native, { enabled: true })
      const share = vi.spyOn(native, "share").mockResolvedValue(true)
      plan.milestone.set({ days: 30, key: "2026-10-28:30" })
      TestBed.tick()
      await fixture.whenStable()
      inDialog("Partilhar")?.click()
      await vi.waitFor(() => expect(share).toHaveBeenCalled())
      const [options] = lastCall(share) as [NativeShareOptions]
      expect(options.text).toBe(
        `Há 30 dias seguidos que leio a Bíblia com o +365. #mais365 #Podcast365 #Bíblia ${window.location.origin}/mais365`,
      )
      expect(options.image).toMatch(/^iVBORw0KGgo/) // PNG, no data: prefix
    })

    // Owner: one button, a size for where it goes, picked by the apps' sheets.
    it("hands the apps the picture in each shape", async () => {
      vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true)
      const native = TestBed.inject(NativeChromeService)
      Object.assign(native, { enabled: true })
      const share = vi.spyOn(native, "share").mockResolvedValue(true)
      plan.milestone.set({ days: 30, key: "2026-10-28:30" })
      TestBed.tick()
      await fixture.whenStable()
      inDialog("Partilhar")?.click()
      await vi.waitFor(() => expect(share).toHaveBeenCalled())
      const [{ image, post, square }] = lastCall(share) as [NativeShareOptions]
      for (const png of [image, post, square])
        expect(png).toMatch(/^iVBORw0KGgo/)
      expect(new Set([image, post, square]).size).toBe(3)
    })
  })

  // A run of one isn't one yet.
  it("tells the days read in a row, from two", () => {
    expect(text()).not.toContain("seguidos")
    plan.streak.set(1)
    fixture.detectChanges()
    expect(text()).not.toContain("seguidos")
    plan.streak.set(3)
    fixture.detectChanges()
    expect(text()).toContain("3 dias seguidos")
  })

  // Against the days out so far: 365 once the year is all published.
  it("tells how far into the published days the reader is, introductions apart", () => {
    const progress = () =>
      (fixture.nativeElement as HTMLElement).querySelector(
        "progress",
      ) as HTMLProgressElement
    plan.days.set([intro, day1, { ...day1, day: 2, title: "Dia 2" }])
    fixture.detectChanges()
    expect(text()).toContain("0 de 2 dias lidos")
    plan.done.set([0, 1])
    fixture.detectChanges()
    expect(text()).toContain("1 de 2 dias lidos")
    expect(progress().value).toBe(1)
    expect(progress().max).toBe(2)
  })

  it("lists the days by period, each with what was read", () => {
    const patriarchs = {
      ...intro,
      day: 6.5,
      title: "Introdução aos Patriarcas",
    }
    plan.days.set([
      intro,
      day1,
      patriarchs,
      { ...day1, day: 7, title: "Abrão" },
    ])
    plan.done.set([0, 1])
    fixture.detectChanges()
    const host = fixture.nativeElement as HTMLElement
    const periods = Array.from(host.querySelectorAll(".period h3"), (h) =>
      h.textContent?.replace(/\s+/g, " ").trim(),
    )
    // Introductions are listed but not counted, as in «x de N dias lidos».
    expect(periods).toEqual([
      "Criação do Mundo 1/1 lidos",
      "Patriarcas 0/1 lidos",
    ])
    expect(host.querySelector(".day-summary")?.textContent).toBe(
      "Génesis 1–2 · Salmo 19",
    )
    // No way to jump to a period: the plan is followed, a day at a time.
    expect(host.querySelector(".period-chip")).toBeNull()
  })

  it("marks the next day to read and the day being heard in the list, in words too", () => {
    const state = (title: string) =>
      button(title)?.querySelector(".day-state")?.textContent
    plan.today.set(day1)
    plan.done.set([0])
    fixture.detectChanges()
    expect((button("No princípio") as HTMLElement).classList).toContain("next")
    expect(state("No princípio")).toBe("a seguir")
    expect(state("Introdução à Criação do Mundo")).toBe("lido")
    plan.active.set(day1)
    fixture.detectChanges()
    expect(state("No princípio")).toBe("a ouvir")
  })

  // One column: the card stays over the list, so a day picked changes it
  // there; the page keeps its place in the list.
  it("shows a day picked in the card that stays, on a narrow screen", async () => {
    await page.viewport(390, 800)
    try {
      const scrollTo = vi.spyOn(window, "scrollTo")
      const scrollBy = vi.spyOn(window, "scrollBy")
      button("No princípio")?.click()
      fixture.detectChanges()
      await fixture.whenStable()
      expect(
        (fixture.nativeElement as HTMLElement).querySelector("#day-title")
          ?.textContent,
      ).toBe("No princípio")
      expect(scrollTo).not.toHaveBeenCalled()
      expect(scrollBy).not.toHaveBeenCalled()
    } finally {
      await page.viewport(800, 600)
    }
  })

  it("asks for the plan, and says so while it loads or when it can't", () => {
    expect(plan.load).toHaveBeenCalled()
    plan.days.set([])
    resource.isLoading.set(true)
    fixture.detectChanges()
    expect(text()).toContain("A carregar o plano…")
    resource.isLoading.set(false)
    resource.error.set(new Error("offline"))
    fixture.detectChanges()
    expect(text()).toContain("Não foi possível carregar o plano")
    button("Tentar novamente")?.click()
    expect(resource.reload).toHaveBeenCalled()
  })

  it("shows today's introduction, its priests, and plays it with «Ouvir»", () => {
    expect(text()).toContain("Dia 0 · Hoje")
    // No minutes on the page (owner).
    expect(text()).not.toContain("38 min")
    expect(text()).toContain(
      "Com o Padre Miguel Vasconcelos e o Padre Francisco Molho",
    )
    button("Ouvir")?.click()
    expect(plan.start).toHaveBeenCalledWith(intro, 0, "plan", true)
  })

  // Off to a chapter from the card, the reader had no way back to the plan.
  it("offers the way back to the plan from a reading opened on the card", () => {
    const back = vi
      .spyOn(TestBed.inject(ToastService), "showReturnToPlan")
      .mockImplementation(() => {})
    // No routes here: the link's navigation, rejected, failed CI's whole run.
    vi.spyOn(TestBed.inject(Router), "navigateByUrl").mockResolvedValue(true)
    button("No princípio")?.click()
    fixture.detectChanges()
    ;(
      (fixture.nativeElement as HTMLElement).querySelector(
        ".card.today .readings a",
      ) as HTMLAnchorElement
    ).click()
    expect(back).toHaveBeenCalled()
    expect(plan.leavingForReading).toHaveBeenCalledWith(
      expect.objectContaining({ day: expect.any(Number) }),
    )
  })

  // A new tab: the plan stays, and offered a way back to itself.
  it("offers no way back for a reading opened in a new tab", () => {
    const back = vi
      .spyOn(TestBed.inject(ToastService), "showReturnToPlan")
      .mockImplementation(() => {})
    button("No princípio")?.click()
    fixture.detectChanges()
    const link = (fixture.nativeElement as HTMLElement).querySelector(
      ".card.today .readings a",
    ) as HTMLAnchorElement
    // The browser's own action, not wanted in the test's page.
    link.addEventListener("click", (event) => event.preventDefault())
    link.dispatchEvent(
      new MouseEvent("click", { metaKey: true, cancelable: true }),
    )
    expect(back).not.toHaveBeenCalled()
  })

  // Read alone from its rows: «Ler sem áudio» said what the first did.
  it("lists a picked day's readings, to hear and read or read alone", () => {
    button("No princípio")?.click()
    fixture.detectChanges()
    const host = fixture.nativeElement as HTMLElement
    expect(
      Array.from(host.querySelectorAll(".readings a"), (a) =>
        a.getAttribute("href"),
      ),
    ).toEqual(["/gen/1", "/gen/2", "/psa/19"])
    expect(button("Ler sem áudio")).toBeUndefined()
    button("Ouvir e ler")?.click()
    expect(plan.start).toHaveBeenCalledWith(day1, 0, "plan", true)
  })

  // Fairphone playtest: the pinned card and the open player left one row.
  describe("on a phone with the player", () => {
    const column = () =>
      (fixture.nativeElement as HTMLElement).querySelector(
        ".today-column",
      ) as HTMLElement

    beforeEach(() => page.viewport(400, 700))
    afterEach(async () => {
      player.mode.set("scroll")
      player.collapsed.set(false)
      await page.viewport(800, 600)
    })

    // Owner (Dec 8): un-pinned, the card jumped away as the player opened;
    // pinned, it folds its readings instead (below).
    it("keeps the day's card pinned while the player is open", async () => {
      player.mode.set("audio")
      player.collapsed.set(false)
      fixture.detectChanges()
      await fixture.whenStable()
      expect(getComputedStyle(column()).position).toBe("sticky")
    })
  })

  // The bell set into the corner made the column scroll sideways.
  it("doesn't let the side column scroll sideways in two columns", async () => {
    await page.viewport(1380, 640)
    try {
      fixture.detectChanges()
      const side = (fixture.nativeElement as HTMLElement).querySelector(
        ".side",
      ) as HTMLElement
      expect(side.scrollWidth).toBeLessThanOrEqual(side.clientWidth)
    } finally {
      await page.viewport(800, 600)
    }
  })

  // Playtest: a reading only skipped past showed ✓ while the day played, and
  // lost it after a relaunch. ✓ is what was heard through, kept.
  it("ticks only readings heard through, not those skipped past", () => {
    plan.days.set([day1])
    plan.active.set(day1)
    plan.stage.set(2)
    try {
      fixture.detectChanges()
      const host = fixture.nativeElement as HTMLElement
      expect(
        Array.from(host.querySelectorAll(".readings li"), (li) =>
          li.classList.contains("passed"),
        ).slice(0, 3),
      ).toEqual([false, false, false])
    } finally {
      plan.active.set(null)
      plan.stage.set(null)
    }
  })

  // Left part-heard: its chapters heard ticked, and the choice to go on or over.
  it("goes on from the first chapter not heard, or starts over", () => {
    plan.days.set([day1])
    plan.today.set(day1)
    plan.heardOf.mockImplementation((day) => (day.day === 1 ? [0] : []))
    plan.resumeAt.mockImplementation((day) =>
      day.day === 1 ? { at: 1 } : null,
    )
    try {
      fixture.detectChanges()
      const host = fixture.nativeElement as HTMLElement
      expect(
        Array.from(host.querySelectorAll(".readings li"), (li) =>
          li.classList.contains("passed"),
        ).slice(0, 3),
      ).toEqual([true, false, false])
      expect(button("Ouvir e ler")).toBeUndefined()
      button("Continuar")?.click()
      expect(plan.start).toHaveBeenCalledWith(day1, 1, "plan", false, undefined)
      button("Recomeçar")?.click()
      expect(plan.restart).toHaveBeenCalledWith(day1)
    } finally {
      plan.heardOf.mockImplementation(() => [])
      plan.resumeAt.mockImplementation(() => null)
    }
  })

  // A reload went back to the reading's start: it says, and goes on from, the second.
  it("goes on from the second the day was left at", () => {
    plan.days.set([day1])
    plan.today.set(day1)
    plan.resumeAt.mockImplementation((day) =>
      day.day === 1 ? { at: 1, seconds: 426 } : null,
    )
    try {
      fixture.detectChanges()
      button("Continuar em 7:06")?.click()
      expect(plan.start).toHaveBeenCalledWith(day1, 1, "plan", false, 426)
    } finally {
      plan.resumeAt.mockImplementation(() => null)
    }
  })

  // Owner: at each row's end, the podcast's star: it fills as the day is
  // heard and is glowing once read; no minutes on the page.
  describe("a day row's star", () => {
    const day2 = { ...day1, day: 2, title: "Dia 2", duration: 1500 }
    const day3 = { ...day1, day: 3, title: "Dia 3" }
    const row = (title: string) =>
      Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
          ".day",
        ),
      ).find((each) => each.querySelector(".day-title")?.textContent === title)
    beforeEach(() => {
      plan.days.set([day1, day2, day3])
      plan.today.set(day1)
      plan.done.set([3])
      plan.resumeAt.mockImplementation((day) =>
        day.day === 2 ? { at: 1, seconds: 780 } : null,
      )
      fixture.detectChanges()
    })
    afterEach(() => plan.resumeAt.mockImplementation(() => null))

    // At 90% the star looked read, at 1% not begun.
    it("shows a day just begun, and never looks read before it is", () => {
      const height = (seconds: number) => {
        plan.resumeAt.mockImplementation((day) =>
          day.day === 2 ? { at: 0, seconds } : null,
        )
        plan.days.set([day1, { ...day2 }, day3])
        fixture.detectChanges()
        return Number(
          row("Dia 2")?.querySelector(".heard")?.getAttribute("height"),
        )
      }
      // Of the star's 22 units; its top arm is the last 5.
      expect(height(1)).toBeGreaterThanOrEqual(6)
      expect(height(750)).toBeCloseTo(11)
      expect(height(1499)).toBeLessThanOrEqual(17)
      expect(row("Dia 2")?.textContent).toContain("100% ouvido")
    })

    it("is an outline, filling as the day is heard, glowing once read", () => {
      const part = (title: string, name: string) =>
        row(title)?.querySelector(`.day-mark .${name}`)
      expect(part(day1.title, "outline")).not.toBeNull()
      expect(part(day1.title, "heard")).toBeNull()
      expect(part("Dia 2", "outline")).not.toBeNull()
      expect(part("Dia 2", "heard")).not.toBeNull()
      expect(row("Dia 2")?.textContent).toContain("52% ouvido")
      expect(row("Dia 3")?.querySelector(".day-mark.star-mark")).not.toBeNull()
      expect(part("Dia 3", "outline")).toBeNull()
      expect(row("Dia 3")?.querySelector(".day-state")?.textContent).toBe(
        "lido",
      )
      // No play pill, and no minutes anywhere on the page.
      expect(
        (fixture.nativeElement as HTMLElement).querySelector(".day-play"),
      ).toBeNull()
      expect((fixture.nativeElement as HTMLElement).textContent).not.toMatch(
        /\d+ min\b/,
      )
    })
  })

  // Owner: as the podcast's logos, and one halo, only its colour differing.
  it("lights a read day's star in blue on light and cream on dark, in the same halo", () => {
    plan.done.set([1])
    fixture.detectChanges()
    const star = (fixture.nativeElement as HTMLElement).querySelector(
      ".days .star-mark.lit",
    ) as Element
    const look = () => {
      const { color, backgroundImage, backgroundColor } = getComputedStyle(star)
      return {
        color,
        backgroundColor,
        halo: backgroundImage.replace(/rgba?\([^)]*\)/g, "colour"),
      }
    }
    const root = document.documentElement
    const wasDark = root.classList.contains("dark-theme")
    try {
      root.classList.remove("dark-theme")
      const light = look()
      root.classList.add("dark-theme")
      const dark = look()
      expect(light.color).toBe("rgb(7, 59, 204)")
      expect(dark.color).toBe("rgb(255, 244, 212)")
      expect(light.halo).toContain("radial-gradient")
      expect(light.halo).toBe(dark.halo)
      // No disc under it.
      expect(light.backgroundColor).toBe("rgba(0, 0, 0, 0)")
    } finally {
      root.classList.toggle("dark-theme", wasDark)
    }
  })

  // Owner: as tall as the podcast's logo has it, 154 × 205, read or not.
  it("draws the star in the logo's proportions, lit and outlined", () => {
    plan.done.set([1])
    fixture.detectChanges()
    const host = fixture.nativeElement as HTMLElement
    for (const path of [".star-mark.lit path", ".star-mark .outline"]) {
      const { width, height } = (
        host.querySelector(`.days ${path}`) as SVGGraphicsElement
      ).getBBox()
      expect(width / height).toBeCloseTo(154 / 205, 1)
      expect(height).toBeGreaterThan(21)
    }
  })

  describe("a star lighting up", () => {
    const day2 = { ...day1, day: 2, title: "Dia 2" }
    const host = () => fixture.nativeElement as HTMLElement
    const card = () => host().querySelector(".mark .star-mark.lighting")
    const rows = () =>
      Array.from(host().querySelectorAll(".days .star-mark.lighting"), (star) =>
        star.closest("li")?.getAttribute("data-day"),
      )
    const read = (...days: number[]) => {
      plan.done.set(days)
      fixture.detectChanges()
    }
    beforeEach(() => {
      vi.useFakeTimers()
      plan.days.set([day1, day2])
      plan.today.set(day1)
      fixture.detectChanges()
    })

    it("happens once, as a day is marked read, on the card and in its row", async () => {
      read(1)
      expect(card()).not.toBeNull()
      expect(rows()).toEqual(["1"])
      await vi.advanceTimersByTimeAsync(1000)
      fixture.detectChanges()
      expect(card()).toBeNull()
      expect(rows()).toEqual([])
      expect(host().querySelector(".mark .star-mark.lit")).not.toBeNull()
      // Picked away and back, or unmarked: not again.
      button("Dia 2")?.click()
      fixture.detectChanges()
      button(day1.title)?.click()
      read(1)
      expect(card()).toBeNull()
      read()
      expect(card()).toBeNull()
      expect(rows()).toEqual([])
    })

    it("leaves days read before the page opened as they are", () => {
      read(1)
      fixture.destroy()
      fixture = TestBed.createComponent(Mais365Component)
      fixture.detectChanges()
      expect(host().querySelector(".star-mark.lit")).not.toBeNull()
      expect(host().querySelector(".lighting")).toBeNull()
      read(1, 2)
      expect(rows()).toEqual(["2"])
    })

    // Read once its readings are heard; its row shows its star at the end.
    it("waits in the row for a day playing to end", async () => {
      plan.active.set(day1)
      fixture.detectChanges()
      read(1)
      expect(card()).not.toBeNull()
      expect(rows()).toEqual([])
      await vi.advanceTimersByTimeAsync(60_000)
      plan.active.set(null)
      fixture.detectChanges()
      expect(card()).toBeNull()
      expect(rows()).toEqual(["1"])
      await vi.advanceTimersByTimeAsync(1000)
      // Heard again: it was read already.
      plan.active.set(day1)
      fixture.detectChanges()
      plan.active.set(null)
      fixture.detectChanges()
      expect(rows()).toEqual([])
    })

    it("doesn't happen out of sight: the star is simply lit", () => {
      vi.spyOn(document, "hidden", "get").mockReturnValue(true)
      read(1)
      expect(host().querySelector(".mark .star-mark.lit")).not.toBeNull()
      expect(host().querySelector(".lighting")).toBeNull()
    })
  })

  // Listening named, the rest as icons: the card's row never wraps.
  it("keeps the day's actions in one row on a phone, marked read in its icon", async () => {
    await page.viewport(390, 844)
    try {
      button("No princípio")?.click()
      fixture.detectChanges()
      const host = fixture.nativeElement as HTMLElement
      const tops = new Set(
        Array.from(host.querySelectorAll(".today .actions button"), (b) =>
          Math.round(b.getBoundingClientRect().top),
        ),
      )
      expect(tops.size).toBe(1)
      button("Marcar como lido")?.click()
      expect(plan.markDone).toHaveBeenCalledWith(1, true)
      plan.done.set([1])
      fixture.detectChanges()
      expect(host.querySelector(".mark.done")).not.toBeNull()
      expect(button("Marcar como não lido")).toBeDefined()
    } finally {
      await page.viewport(800, 600)
    }
  })

  // Ended (✕): the card stays on that day, not the earliest unread one.
  it("keeps the day just left on the card", () => {
    plan.days.set([intro, day1])
    plan.today.set(intro)
    plan.active.set(day1)
    plan.stage.set(0)
    fixture.detectChanges()
    plan.active.set(null)
    plan.stage.set(null)
    fixture.detectChanges()
    expect(
      (fixture.nativeElement as HTMLElement).querySelector("#day-title")
        ?.textContent,
    ).toBe(day1.title)
  })

  // start() swaps the day's light copy for its full one when that loads.
  it("keeps a day picked while the playing day's full copy loads", () => {
    plan.active.set(day1)
    plan.stage.set("reflection")
    fixture.detectChanges()
    button("Introdução à Criação do Mundo")?.click()
    fixture.detectChanges()
    plan.active.set({ ...day1 })
    fixture.detectChanges()
    expect(
      (fixture.nativeElement as HTMLElement).querySelector("#day-title")
        ?.textContent,
    ).toBe("Introdução à Criação do Mundo")
  })

  // The URL says the picked day: the card's buttons must act on it.
  it("keeps a day picked while another played, once that one ends", () => {
    plan.active.set(day1)
    plan.stage.set("reflection")
    fixture.detectChanges()
    button("Introdução à Criação do Mundo")?.click()
    fixture.detectChanges()
    plan.active.set(null)
    plan.stage.set(null)
    fixture.detectChanges()
    expect(
      (fixture.nativeElement as HTMLElement).querySelector("#day-title")
        ?.textContent,
    ).toBe("Introdução à Criação do Mundo")
  })

  describe("a way back to the next day to read", () => {
    const days = Array.from({ length: 80 }, (_, i) => ({
      ...day1,
      day: i + 1,
      title: `Dia ${i + 1}`,
    }))
    const pill = () =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
        ".to-next",
      )

    beforeEach(() => {
      plan.days.set([intro, ...days])
      fixture.detectChanges()
    })

    afterEach(() => window.scrollTo(0, 0))

    it("shows once the next day is scrolled away, and takes the reader back", async () => {
      plan.today.set(days[2])
      fixture.detectChanges()
      await fixture.whenStable()
      expect(pill()).toBeNull()

      window.scrollTo(0, document.documentElement.scrollHeight)
      await vi.waitFor(() => {
        fixture.detectChanges()
        expect(pill()?.textContent).toContain("Dia 3")
      })
      expect(pill()?.textContent).toContain("arrow_upward")

      const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {})
      button("Dia 5")?.click()
      const replace = vi.spyOn(TestBed.inject(Location), "replaceState")
      pill()?.click()
      fixture.detectChanges()
      // The address too, or Back from the reflection reopened Dia 5 (review).
      expect(replace).toHaveBeenLastCalledWith("/mais365", "dia=3")
      // Up, all the way: its row is in sight at the page's top, and stopping
      // short left the title half under the bar.
      expect(scroll).toHaveBeenLastCalledWith(
        expect.objectContaining({ top: 0 }),
      )
      // Its card too, in place of the day picked.
      expect(text()).toContain("Dia 3 · Hoje")
    })

    // On a phone the day's card stays over the list as it scrolls: a row
    // behind it is out of sight, and is brought out under it.
    it("keeps the card on a phone, and counts a row behind it as away", async () => {
      await page.viewport(390, 844)
      try {
        plan.today.set(days[2])
        fixture.detectChanges()
        const host = fixture.nativeElement as HTMLElement
        const column = host.querySelector(".today-column") as HTMLElement
        expect(getComputedStyle(column).position).toBe("sticky")
        // The title and the progress go up with the page.
        expect(column.querySelector(".intro, .progress")).toBeNull()
        window.scrollTo(0, document.documentElement.scrollHeight)
        await vi.waitFor(() => {
          fixture.detectChanges()
          expect(pill()?.textContent).toContain("arrow_upward")
        })
        // Scrolled just so the row is under the card: still away.
        const row = host.querySelector("[data-next]") as HTMLElement
        const card = column.getBoundingClientRect()
        window.scrollBy(0, row.getBoundingClientRect().top - card.top - 4)
        await vi.waitFor(() => {
          fixture.detectChanges()
          expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(
            column.getBoundingClientRect().bottom,
          )
          expect(pill()?.textContent).toContain("arrow_upward")
        })
      } finally {
        await page.viewport(800, 600)
      }
    })

    // Owner, Dec 8: pinned over the list, the card folds its readings away
    // for the days; back at the top, they show again.
    it("folds the pinned card's readings as the list scrolls, on a phone", async () => {
      await page.viewport(390, 844)
      try {
        plan.active.set(days[2])
        fixture.detectChanges()
        await fixture.whenStable()
        const host = fixture.nativeElement as HTMLElement
        const fold = () => host.querySelector(".today .readings") as HTMLElement
        const column = host.querySelector(".today-column") as HTMLElement
        const list = host.querySelector(".days-title") as HTMLElement
        const inPage = (e: HTMLElement) =>
          e.getBoundingClientRect().top + window.scrollY
        // The readings and the room under them, up to the actions.
        const actions = host.querySelector(".today .actions") as HTMLElement
        const full =
          actions.getBoundingClientRect().top -
          fold().getBoundingClientRect().top
        const height = document.documentElement.scrollHeight
        const listAt = inPage(list)
        const pins =
          inPage(column) - Number.parseFloat(getComputedStyle(column).top)
        const frame = () =>
          new Promise((resolve) => requestAnimationFrame(resolve))
        const step = async (y: number) => {
          window.scrollTo(0, y)
          await frame()
          fixture.detectChanges()
        }
        // Pinned, its rows not yet behind its foot: whole.
        await step(pins + full / 2)
        expect(host.classList).not.toContain("card-folded")
        // Its readings' height on: folded, the rows behind it shown.
        await step(pins + full + 10)
        expect(host.classList).toContain("card-folded")
        await vi.waitFor(() =>
          expect(getComputedStyle(fold()).visibility).toBe("hidden"),
        )
        // A day picked opens the card whole, till the page scrolls on (owner).
        const at = window.scrollY
        ;(
          host.querySelector('[data-day="5"] button.day') as HTMLElement
        ).click()
        fixture.detectChanges()
        await frame()
        expect(host.classList).not.toContain("card-folded")
        // The reader scrolls: folded again.
        window.dispatchEvent(new WheelEvent("wheel"))
        await step(at)
        expect(host.classList).toContain("card-folded")
        // Nothing laid out again: the page's height, the list's place.
        expect(document.documentElement.scrollHeight).toBe(height)
        expect(inPage(list)).toBeCloseTo(listAt, 0)
        await step(0)
        expect(host.classList).not.toContain("card-folded")
        await vi.waitFor(() =>
          expect(getComputedStyle(fold()).visibility).toBe("visible"),
        )
      } finally {
        await page.viewport(800, 600)
      }
    })

    // Owner (Dia 6): a card taller than the room it had pinned scrolled
    // inside it, and folded, its actions covered its title.
    it("folds a long card with its actions under its title", async () => {
      await page.viewport(390, 520)
      try {
        const long = {
          ...day1,
          day: 81,
          title: "Dia 81",
          readings: Array.from({ length: 7 }, (_, i) =>
            reading("gen", "Génesis", i + 1),
          ),
        }
        plan.days.set([intro, ...days, long])
        plan.active.set(long)
        fixture.detectChanges()
        await fixture.whenStable()
        const host = fixture.nativeElement as HTMLElement
        ;(host.querySelector(".more-row button") as HTMLElement).click()
        fixture.detectChanges()
        await fixture.whenStable()
        window.scrollTo(0, document.documentElement.scrollHeight)
        await vi.waitFor(() => {
          fixture.detectChanges()
          expect(host.classList).toContain("card-folded")
        })
        await new Promise((resolve) => setTimeout(resolve, 300))
        const title = host.querySelector(".today h2") as HTMLElement
        const actions = host.querySelector(".today .actions") as HTMLElement
        expect(actions.getBoundingClientRect().top).toBeGreaterThanOrEqual(
          title.getBoundingClientRect().bottom,
        )
      } finally {
        window.scrollTo(0, 0)
        await page.viewport(800, 600)
      }
    })

    // On two columns the card is beside the list: the web's fixed header is
    // what hides a row, measured as drawn (its height a calc() unread).
    it("counts a row behind the web's header as away", async () => {
      const header = document.createElement("header")
      const bar = document.createElement("div")
      bar.className = "mat-toolbar"
      bar.style.cssText =
        "position: fixed; top: 0; left: 0; right: 0; height: 56px"
      header.append(bar)
      document.body.append(header)
      try {
        plan.today.set(days[2])
        fixture.detectChanges()
        const row = (fixture.nativeElement as HTMLElement).querySelector(
          "[data-next]",
        ) as HTMLElement
        // Its bottom just under the header's.
        window.scrollBy(0, row.getBoundingClientRect().bottom - 40)
        await vi.waitFor(() => {
          fixture.detectChanges()
          const box = row.getBoundingClientRect()
          expect(box.bottom).toBeGreaterThan(0)
          expect(box.bottom).toBeLessThanOrEqual(56)
          expect(pill()?.textContent).toContain("arrow_upward")
        })
      } finally {
        header.remove()
      }
    })

    // The days before it unfolded, at the top of them.
    // Unfolded with the page at its top: no scroll follows, and the row
    // moved under the fold all the same (it passed on a stray scroll event).
    it("points down to a next day below", async () => {
      window.scrollTo(0, 0)
      plan.today.set(days[79])
      fixture.detectChanges()
      await fixture.whenStable()
      button("dias anteriores")?.click()
      // The reader has scrolled, else the pill waits.
      window.scrollBy(0, 1)
      fixture.detectChanges()
      // A slower runner: a frame's check may take a while to land.
      await vi.waitFor(
        () => {
          fixture.detectChanges()
          expect(pill()?.textContent).toContain("arrow_downward")
        },
        { timeout: 3000 },
      )
    })
  })

  // A wide screen's card, half the page: the third wrapped onto a row alone.
  it("fits the day's buttons in one row on a wide screen", async () => {
    await page.viewport(1400, 900)
    try {
      plan.done.set([1])
      button("No princípio")?.click()
      fixture.detectChanges()
      const rows = () =>
        new Set(
          Array.from(
            (fixture.nativeElement as HTMLElement).querySelectorAll(
              ".today .actions > *",
            ),
            (button) => Math.round(button.getBoundingClientRect().top),
          ),
        ).size
      expect(button("Marcar como não lido")).toBeDefined()
      // The day's card leads: on the left, the days beside it.
      const box = (selector: string) =>
        (
          (fixture.nativeElement as HTMLElement).querySelector(
            selector,
          ) as HTMLElement
        ).getBoundingClientRect()
      expect(box(".today-column").right).toBeLessThanOrEqual(
        box(".days-column").left,
      )
      expect(rows()).toBe(1)
    } finally {
      await page.viewport(800, 600)
    }
  })

  describe("the list on a long plan", () => {
    const days = Array.from({ length: 80 }, (_, i) => ({
      ...day1,
      day: i + 1,
      title: `Dia ${i + 1}`,
    }))
    const host = () => fixture.nativeElement as HTMLElement
    const pill = () => host().querySelector<HTMLElement>(".to-next")
    const rowTop = (day: number) =>
      host().querySelector(`li[data-day="${day}"]`)?.getBoundingClientRect()
        .top as number

    beforeEach(() => {
      plan.days.set([intro, ...days])
      plan.today.set(days[60])
      // The card on today's day, as at the first paint (a day ended keeps
      // its card: today's is the one left).
      plan.active.set(days[60])
      fixture.detectChanges()
      plan.active.set(null)
      fixture.detectChanges()
    })

    afterEach(() => window.scrollTo(0, 0))

    // ?dia=3 showed its card, the list still folded at the top.
    it("unfolds a linked day among the days before, to its row", () => {
      vi.spyOn(TestBed.inject(Router), "url", "get").mockReturnValue(
        "/mais365?dia=3",
      )
      fixture = TestBed.createComponent(Mais365Component)
      fixture.detectChanges()
      TestBed.tick()
      fixture.detectChanges()
      expect(host().querySelector('li[data-day="3"]')).not.toBeNull()
      expect(host().querySelector(".earlier")?.textContent).toContain("Ocultar")
    })

    it("opens the days before in place, and folds them again with focus kept", async () => {
      const fold = host().querySelector<HTMLButtonElement>(".earlier")
      expect(fold?.textContent).toContain("Mostrar os 59 dias anteriores")
      const first = host()
        .querySelector(".day")
        ?.closest("li")
        ?.getAttribute("data-day") as string
      const before = rowTop(Number(first))
      fold?.focus()
      fold?.click()
      fixture.detectChanges()
      await vi.waitFor(() => {
        fixture.detectChanges()
        expect(Math.abs(rowTop(Number(first)) - before)).toBeLessThan(1)
      })
      expect(host().querySelectorAll(".day").length).toBe(81)
      expect(fold?.textContent).toContain("Ocultar os dias anteriores")
      expect(fold?.getAttribute("aria-expanded")).toBe("true")
      expect(document.activeElement).toBe(fold)

      fold?.click()
      fixture.detectChanges()
      expect(host().querySelectorAll(".day").length).toBe(22)
      expect(host().querySelector(".earlier")).toBe(fold)
      expect(document.activeElement).toBe(fold)
      expect(fold?.textContent).toContain("Mostrar os 59 dias anteriores")
    })

    // A bar over the whole window hides the next row, the page untouched.
    describe("the pill on a fresh page", () => {
      let header: HTMLElement
      beforeEach(() => {
        header = document.createElement("header")
        const bar = document.createElement("div")
        bar.className = "mat-toolbar"
        bar.style.cssText =
          "position: fixed; top: 0; left: 0; right: 0; height: 5000px"
        header.append(bar)
        document.body.append(header)
      })
      afterEach(() => header.remove())

      it("waits while the card shows the next day, until a day is picked", async () => {
        window.dispatchEvent(new Event("resize"))
        await new Promise((resolve) => setTimeout(resolve, 100))
        fixture.detectChanges()
        expect(pill()).toBeNull()
        button("Dia 63")?.click()
        fixture.detectChanges()
        await vi.waitFor(() => {
          fixture.detectChanges()
          window.dispatchEvent(new Event("resize"))
          expect(pill()).not.toBeNull()
        })
      })

      it("waits until the list is scrolled", async () => {
        window.dispatchEvent(new Event("resize"))
        await new Promise((resolve) => setTimeout(resolve, 100))
        fixture.detectChanges()
        expect(pill()).toBeNull()
        window.scrollTo(0, 40)
        await vi.waitFor(() => {
          fixture.detectChanges()
          expect(pill()).not.toBeNull()
        })
      })
    })

    const away = async () => {
      plan.today.set(days[2])
      fixture.detectChanges()
      window.scrollTo(0, document.documentElement.scrollHeight)
      await vi.waitFor(() => {
        fixture.detectChanges()
        expect(pill()).not.toBeNull()
      })
    }

    it("is centred over the days on a wide screen", async () => {
      await page.viewport(1400, 900)
      try {
        await away()
        const column = host().querySelector(".days-column") as HTMLElement
        const box = column.getBoundingClientRect()
        const at = (pill() as HTMLElement).getBoundingClientRect()
        expect(
          Math.abs(at.left + at.width / 2 - (box.left + box.width / 2)),
        ).toBeLessThan(2)
        expect(at.bottom).toBeLessThanOrEqual(window.innerHeight)
      } finally {
        await page.viewport(800, 600)
      }
    })

    // Fairphone playtest: at the right it covered a row's mark.
    it("docks at the left edge on a phone, clear of the rows' stars", async () => {
      await page.viewport(390, 844)
      try {
        await away()
        const box = (pill() as HTMLElement).getBoundingClientRect()
        expect(Math.abs(box.left - 16)).toBeLessThan(1)
        const star = host().querySelector(".days .star-mark") as Element
        expect(box.right).toBeLessThan(star.getBoundingClientRect().left)
      } finally {
        await page.viewport(800, 600)
      }
    })

    it("sets the page's scroll-padding to the card's foot on a phone", async () => {
      await page.viewport(390, 844)
      try {
        const root = document.documentElement
        const column = host().querySelector(".today-column") as HTMLElement
        const padding = () =>
          Number.parseFloat(getComputedStyle(root).scrollPaddingTop)
        // Where the card sticks (under the bars), and its height.
        const foot = () =>
          Number.parseFloat(getComputedStyle(column).top) + column.offsetHeight
        await vi.waitFor(() => expect(padding()).toBe(foot()))
        expect(padding()).toBeGreaterThan(100)
        // Another card, another height: followed.
        plan.active.set(day1)
        plan.stage.set("reflection")
        fixture.detectChanges()
        await vi.waitFor(() => expect(padding()).toBe(foot()))
        fixture.destroy()
        expect(root.style.scrollPaddingTop).toBe("")
      } finally {
        await page.viewport(800, 600)
      }
    })

    it("leaves the scroll-padding alone beside the card on a wide screen", async () => {
      await page.viewport(1400, 900)
      try {
        await vi.waitFor(() =>
          expect(
            getComputedStyle(document.documentElement).scrollPaddingTop,
          ).toBe("0px"),
        )
      } finally {
        await page.viewport(800, 600)
      }
    })
  })

  describe("one or two columns", () => {
    const layout = () => {
      const host = fixture.nativeElement as HTMLElement
      return {
        grid: getComputedStyle(host.querySelector(".mais365") as Element)
          .display,
        sticky:
          getComputedStyle(host.querySelector(".today-column") as Element)
            .position === "sticky",
      }
    }

    it("puts a phone on its side in one column, the card going up with it", async () => {
      await page.viewport(844, 390)
      try {
        expect(layout()).toEqual({ grid: "block", sticky: false })
      } finally {
        await page.viewport(800, 600)
      }
    })

    it("keeps the card over the list on a phone held upright", async () => {
      await page.viewport(390, 844)
      try {
        expect(layout()).toEqual({ grid: "block", sticky: true })
      } finally {
        await page.viewport(800, 600)
      }
    })

    it("keeps two columns where there is room both ways", async () => {
      await page.viewport(820, 1180)
      try {
        expect(layout()).toEqual({ grid: "grid", sticky: false })
      } finally {
        await page.viewport(800, 600)
      }
    })
  })

  // Hosted on the web, the page sits in the reader's text and takes its size.
  it("takes the size of the text around it", () => {
    const host = fixture.nativeElement as HTMLElement
    host.style.fontSize = "20px"
    const page = host.querySelector(".mais365") as HTMLElement
    expect(getComputedStyle(page).fontSize).toBe("20px")
  })

  describe("the day's card", () => {
    const host = () => fixture.nativeElement as HTMLElement
    const many: PlanDay = {
      ...day1,
      day: 175,
      title: "Muitas leituras",
      readings: Array.from({ length: 7 }, (_, i) =>
        reading("gen", "Génesis", i + 1),
      ),
    }
    const day2: PlanDay = { ...day1, day: 2, title: "Dia 2" }
    const pick = (title: string) => {
      button(title)?.click()
      fixture.detectChanges()
    }
    const visibleRows = () =>
      Array.from(
        host().querySelectorAll<HTMLElement>(".readings > li:not(.more-row)"),
      ).filter((li) => li.offsetParent !== null).length
    const mark = () => host().querySelector<HTMLElement>(".mark") as HTMLElement

    it("shows three readings on a phone, the rest behind «+ N leituras»", async () => {
      plan.days.set([intro, day1, many])
      fixture.detectChanges()
      await page.viewport(375, 667)
      try {
        pick("Muitas leituras")
        const more = host().querySelector<HTMLButtonElement>(
          ".more-row button",
        ) as HTMLElement
        expect(visibleRows()).toBe(3)
        expect(more.textContent).toContain("+ 4 leituras")
        expect(more.getAttribute("aria-expanded")).toBe("false")
        more.click()
        fixture.detectChanges()
        expect(visibleRows()).toBe(7)
        expect(more.textContent).toContain("Menos leituras")
        expect(more.getAttribute("aria-expanded")).toBe("true")
        more.click()
        fixture.detectChanges()
        expect(visibleRows()).toBe(3)
      } finally {
        await page.viewport(800, 600)
      }
    })

    // Owner: never two cards, and one player (the reader's, at the foot).
    // The day playing keeps its card, «Pausar» and «Continuar» on it.
    it("shows one card, the day picked, its own for the day playing too", () => {
      plan.days.set([intro, day1, day2])
      plan.active.set(day1)
      plan.stage.set("reflection")
      plan.toggle.mockClear()
      try {
        fixture.detectChanges()
        expect(host().querySelectorAll("section.card")).toHaveLength(1)
        expect(host().querySelector("section.card.reflection")).toBeNull()
        expect(text()).toContain("Continuar")
        button("Continuar")?.click()
        expect(plan.toggle).toHaveBeenCalled()
        const width = () => button("Continuar")?.getBoundingClientRect().width
        const paused = width()
        player.playing.set(true)
        fixture.detectChanges()
        // Owner: it changed size between «Continuar» and «Pausar».
        expect(button("Pausar")?.getBoundingClientRect().width).toBe(paused)
        // In the button's colour, not styles.css's for spans (it read blank).
        const word = button("Pausar")?.querySelector(".toggle-label > span")
        expect(getComputedStyle(word as Element).color).toBe(
          getComputedStyle(button("Pausar") as Element).color,
        )
        button("Pausar")?.click()
        expect(plan.toggle).toHaveBeenCalledTimes(2)
        pick("Dia 2")
        expect(host().querySelectorAll("section.card")).toHaveLength(1)
        expect(
          host().querySelector("section.card.today")?.textContent,
        ).toContain("Dia 2")
      } finally {
        player.playing.set(false)
        plan.active.set(null)
        plan.stage.set(null)
      }
    })

    // Playtest: the address bar kept a bare /mais365, so a copied link
    // opened the default card, not the day picked.
    it("puts the day picked in the address, replacing it", () => {
      const replace = vi.spyOn(TestBed.inject(Location), "replaceState")
      plan.days.set([intro, day1, day2])
      fixture.detectChanges()
      pick("Dia 2")
      expect(replace).toHaveBeenLastCalledWith("/mais365", "dia=2")
    })

    it("says «+ 1 leitura» for one more, not «leituras»", async () => {
      const four: PlanDay = {
        ...many,
        day: 176,
        title: "Quatro leituras",
        readings: many.readings.slice(0, 4),
      }
      plan.days.set([intro, day1, four])
      fixture.detectChanges()
      await page.viewport(375, 667)
      try {
        pick("Quatro leituras")
        expect(host().querySelector(".more-row button")?.textContent).toContain(
          "+ 1 leitura",
        )
        expect(
          host().querySelector(".more-row button")?.textContent,
        ).not.toContain("leituras")
      } finally {
        await page.viewport(800, 600)
      }
    })

    // Short (a phone on its side, 200 % zoom): the list's rows covered
    // «Ouvir e ler», ○ and share; then, the card kept over the list in
    // ~140px, its actions covered its readings (blind playtest, SE 568×320).
    // Below 500px high the card goes up with the page.
    for (const [width, height] of [
      [844, 390],
      [640, 400],
      [568, 320],
      [667, 375],
    ]) {
      it(`keeps the day's actions and readings in reach on a short screen (${width}×${height})`, async () => {
        plan.days.set([
          intro,
          day1,
          ...Array.from({ length: 20 }, (_, i) => ({
            ...day1,
            day: i + 2,
            title: `Dia ${i + 2}`,
          })),
        ])
        fixture.detectChanges()
        await page.viewport(width, height)
        try {
          pick("No princípio")
          const column = host().querySelector<HTMLElement>(".today-column")
          expect(column && getComputedStyle(column).position).toBe("static")
          const hits = (element: HTMLElement) => {
            element.scrollIntoView({ block: "center" })
            const box = element.getBoundingClientRect()
            const hit = document.elementFromPoint(
              box.x + box.width / 2,
              box.y + box.height / 2,
            )
            expect(
              element.contains(hit),
              `${element.getAttribute("aria-label") ?? element.textContent?.trim()} hit ${hit?.textContent?.trim().slice(0, 20)}`,
            ).toBe(true)
          }
          const actions = Array.from(
            host().querySelectorAll<HTMLElement>(".today .actions button"),
          )
          expect(actions.length).toBeGreaterThan(1)
          actions.forEach(hits)
          host()
            .querySelectorAll<HTMLElement>(".today .readings a")
            .forEach(hits)
        } finally {
          window.scrollTo(0, 0)
          await page.viewport(800, 600)
        }
      })
    }

    it("has no «+ N leituras» row for three readings, and all rows on a wide screen", async () => {
      pick("No princípio")
      expect(host().querySelector(".more-row")).toBeNull()
      plan.days.set([intro, day1, many])
      fixture.detectChanges()
      await page.viewport(1400, 900)
      try {
        pick("Muitas leituras")
        expect(visibleRows()).toBe(7)
        expect(
          host().querySelector(".more-row")?.getBoundingClientRect().height,
        ).toBe(0)
      } finally {
        await page.viewport(800, 600)
      }
    })

    it("tells read from unread, a check or the star in its glow, on the card and in the list", () => {
      const check = () => mark().querySelector(".check")
      pick("No princípio")
      expect(check()).not.toBeNull()
      expect(mark().getAttribute("aria-pressed")).toBe("false")
      plan.done.set([1])
      fixture.detectChanges()
      expect(check()).toBeNull()
      // The row's own glyph.
      expect(mark().querySelector("path")?.getAttribute("d")).toBe(
        host().querySelector(".day.done .day-mark path")?.getAttribute("d"),
      )
      expect(mark().getAttribute("aria-pressed")).toBe("true")
    })

    // «Lido» read as done already, «Marcar como lido» didn't fit a small
    // phone: an icon, said in words to readers.
    it("shows the mark as an icon alone, named for screen readers", () => {
      expect(mark().textContent?.trim()).toBe("")
      expect(
        mark().querySelector(".star-mark")?.getBoundingClientRect().width,
      ).toBe(24)
      expect(mark().getAttribute("aria-label")).toBe("Marcar como lido")
      pick("No princípio")
    })

    it("offers the next unread day once this one is read, «Ouvir e ler» beside it", () => {
      plan.days.set([intro, day1, day2])
      plan.done.set([0, 1])
      plan.today.set(day2)
      fixture.detectChanges()
      pick("No princípio")
      const main = host().querySelector(".actions .main") as HTMLElement
      expect(main.textContent).toContain("Dia 2")
      button("Ouvir e ler")?.click()
      expect(plan.start).toHaveBeenCalledWith(day1, 0, "plan", true)
      main.click()
      fixture.detectChanges()
      expect(host().querySelector("#day-title")?.textContent).toBe("Dia 2")
      // Nothing later to read: listening is the main step again.
      plan.done.set([0, 1, 2])
      pick("No princípio")
      expect(
        (host().querySelector(".actions .main") as HTMLElement).textContent,
      ).toContain("Ouvir e ler")
    })

    it("says «A seguir» instead of «Hoje» once a day is read today", () => {
      expect(host().querySelector(".kicker")?.textContent).toContain("Hoje")
      plan.lastReadOn.set(localDay(new Date()))
      fixture.detectChanges()
      expect(host().querySelector(".kicker")?.textContent).toContain("A seguir")
      expect(host().querySelector(".kicker")?.textContent).not.toContain("Hoje")
      plan.lastReadOn.set("2020-01-01")
      fixture.detectChanges()
      expect(host().querySelector(".kicker")?.textContent).toContain("Hoje")
    })

    // Left open past midnight: yesterday's reading isn't today's.
    it("follows the clock past midnight: «Hoje» again, the flame out", () => {
      plan.streak.set(3)
      plan.lastReadOn.set("2026-11-26")
      plan.clockDay.set("2026-11-26")
      fixture.detectChanges()
      expect(host().querySelector(".kicker")?.textContent).toContain("A seguir")
      expect(host().querySelector(".kicker .chip .lit")).not.toBeNull()
      plan.clockDay.set("2026-11-27")
      fixture.detectChanges()
      expect(host().querySelector(".kicker")?.textContent).toContain("Hoje")
      expect(host().querySelector(".kicker .chip .lit")).toBeNull()
    })

    it("shows the streak on the card from two, lit once today is read", () => {
      const chip = () => host().querySelector(".kicker .chip")
      plan.streak.set(1)
      fixture.detectChanges()
      expect(chip()).toBeNull()
      plan.streak.set(3)
      fixture.detectChanges()
      expect(chip()?.textContent).toContain("3")
      expect(chip()?.querySelector(".lit")).toBeNull()
      plan.lastReadOn.set(localDay(new Date()))
      fixture.detectChanges()
      expect(chip()?.querySelector(".lit")).not.toBeNull()
    })

    it("announces a day picked from the list, not the card as it loads", () => {
      const live = host().querySelector(
        ".today-column [aria-live]",
      ) as HTMLElement
      expect(live.getAttribute("aria-live")).toBe("polite")
      expect(live.textContent).toBe("")
      pick("No princípio")
      expect(live.textContent).toBe("Dia 1: No princípio")
    })
  })
})
