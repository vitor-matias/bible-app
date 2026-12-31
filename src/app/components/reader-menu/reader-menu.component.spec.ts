import { ChangeDetectionStrategy, Component, signal } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { MatMenuModule, MatMenuTrigger } from "@angular/material/menu"
import { By } from "@angular/platform-browser"
import { Router } from "@angular/router"
import { userEvent } from "vitest/browser"
import type { TextSize } from "../../directives/unified-gesture.directive"
import { StudyModeService } from "../../services/study-mode.service"
import { ToastService } from "../../services/toast.service"
import { ReaderMenuComponent } from "./reader-menu.component"

@Component({
  imports: [MatMenuModule, ReaderMenuComponent],
  template: `
    <button type="button" class="menuButton" [matMenuTriggerFor]="menu.menu">Menu</button>
    <reader-menu #menu="readerMenu" [viewMode]="viewMode()" [canShare]="canShare()" [shareText]="shareText()"
      [autoScrollControlsVisible]="autoScroll()" [textSize]="textSize()" [alignText]="alignText()"
      (increaseFontSize)="increases.set(increases() + 1)"
      (decreaseFontSize)="decreases.set(decreases() + 1)" (toggleViewMode)="viewToggles.set(viewToggles() + 1)"
      (toggleAutoScrollControls)="toggles.set(toggles() + 1)"
      [listening]="listening()" (listen)="listens.set(listens() + 1)"
      [studyMode]="studyMode()" [shortcuts]="shortcuts()" (openShortcuts)="shortcutsOpened.set(shortcutsOpened() + 1)" (toggleStudyMode)="studyToggles.set(studyToggles() + 1)"
      (myNotes)="myNotes.set(myNotes() + 1)" />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class HostComponent {
  readonly viewMode = signal<"scrolling" | "paged" | null>(null)
  readonly autoScroll = signal<boolean | null>(null)
  readonly textSize = signal<TextSize | null>(null)
  readonly alignText = signal(false)
  readonly canShare = signal(false)
  readonly shareText = signal("")
  readonly increases = signal(0)
  readonly decreases = signal(0)
  readonly toggles = signal(0)
  readonly listening = signal<boolean | null>(null)
  readonly listens = signal(0)
  readonly viewToggles = signal(0)
  readonly myNotes = signal(0)
  readonly studyMode = signal<"off" | "on" | null>(null)
  readonly studyToggles = signal(0)
  readonly shortcuts = signal(false)
  readonly shortcutsOpened = signal(0)
}

const sheet = () =>
  document.querySelector("text-theme-sheet") as HTMLElement | null

function menuEntry(text: string): HTMLElement | undefined {
  return Array.from(
    document.querySelectorAll<HTMLElement>(".mat-mdc-menu-item"),
  ).find((item) => item.textContent?.includes(text))
}

/** «Texto e aparência» from the open menu. */
function openSheet(): void {
  menuEntry("Texto e aparência")?.click()
}

describe("ReaderMenuComponent", () => {
  describe("study mode's entry", () => {
    const entry = () =>
      Array.from(
        document.querySelectorAll(".mat-mdc-menu-panel .mat-mdc-menu-item"),
      ).find((item) =>
        /Modo de estudo|Voltar ao modo de leitura/.test(item.textContent ?? ""),
      ) as HTMLElement | undefined

    const openWith = (item: "off" | "on" | null) => {
      const fixture = TestBed.createComponent(HostComponent)
      fixture.componentInstance.viewMode.set("scrolling")
      fixture.componentInstance.studyMode.set(item)
      fixture.detectChanges()
      fixture.debugElement
        .query(By.directive(MatMenuTrigger))
        .injector.get(MatMenuTrigger)
        .openMenu()
      fixture.detectChanges()
      return fixture
    }

    it("is absent where the page offers none", () => {
      openWith(null)

      expect(entry()).toBeUndefined()
    })

    it("names the way in, with what it gives", () => {
      openWith("off")

      expect(entry()?.textContent).toContain("Modo de estudo")
      expect(entry()?.textContent).toContain("ao lado do texto")
    })

    // In study mode the text never pages: the switch would only change what is saved.
    it("names the way back, and takes the page-by-page switch away", () => {
      TestBed.overrideProvider(StudyModeService, {
        useValue: { shown: signal(true) },
      })
      openWith("on")

      expect(entry()?.textContent).toContain("Voltar ao modo de leitura")
      openSheet()
      expect(sheet()?.textContent).not.toContain("Texto contínuo")
      expect(sheet()?.textContent).toContain("Justificado")
    })

    // Asked for, and its chunk never came: the page is still the reader's.
    it("keeps the page-by-page switch while study mode isn't drawn", () => {
      openWith("on")

      openSheet()
      expect(sheet()?.textContent).toContain("Texto contínuo")
    })

    const keysEntry = () =>
      Array.from(
        document.querySelectorAll(".mat-mdc-menu-panel .mat-mdc-menu-item"),
      ).find((item) => item.textContent?.includes("Atalhos de teclado")) as
        | HTMLElement
        | undefined

    // The list of keys is only worth offering where the keys work.
    it("lists the keys only when they are on offer, and asks for the list", () => {
      openWith("on")
      expect(keysEntry()).toBeUndefined()
      TestBed.resetTestingModule()

      const fixture = TestBed.createComponent(HostComponent)
      fixture.componentInstance.viewMode.set("scrolling")
      fixture.componentInstance.studyMode.set("on")
      fixture.componentInstance.shortcuts.set(true)
      fixture.detectChanges()
      fixture.debugElement
        .query(By.directive(MatMenuTrigger))
        .injector.get(MatMenuTrigger)
        .openMenu()
      fixture.detectChanges()

      keysEntry()?.click()

      expect(fixture.componentInstance.shortcutsOpened()).toBe(1)
    })

    it("asks to turn study mode on or off", () => {
      const fixture = openWith("off")

      entry()?.click()

      expect(fixture.componentInstance.studyToggles()).toBe(1)
    })
  })

  function open(
    viewMode: "scrolling" | "paged" | null,
    autoScroll: boolean | null,
    canShare = false,
    shareText = "",
  ) {
    const fixture = TestBed.createComponent(HostComponent)
    fixture.componentInstance.canShare.set(canShare)
    fixture.componentInstance.shareText.set(shareText)
    fixture.componentInstance.viewMode.set(viewMode)
    fixture.componentInstance.autoScroll.set(autoScroll)
    fixture.detectChanges()
    fixture.debugElement
      .query(By.directive(MatMenuTrigger))
      .injector.get(MatMenuTrigger)
      .openMenu()
    fixture.detectChanges()
    return Array.from(
      document.querySelectorAll(".mat-mdc-menu-panel .mat-mdc-menu-item"),
    ).map((item) => item.getAttribute("aria-label") ?? item.textContent ?? "")
  }

  const alignGroup = () =>
    sheet()?.querySelector('[aria-label="Alinhamento"]') ?? null

  it("opens the +365 reading plan", () => {
    const navigate = vi
      .spyOn(TestBed.inject(Router), "navigate")
      .mockResolvedValue(true)
    open("scrolling", false)
    const entry = Array.from(
      document.querySelectorAll<HTMLElement>(".mat-mdc-menu-item"),
    ).find((item) => item.textContent?.includes("+365: ler um pouco por dia"))
    entry?.click()
    expect(navigate).toHaveBeenCalledWith(["/mais365"])
  })

  it("offers the text alignment with a view mode, or when asked for", () => {
    open("scrolling", null)
    openSheet()
    expect(alignGroup()).not.toBeNull()
    TestBed.resetTestingModule()

    open(null, null)
    openSheet()
    expect(alignGroup()).toBeNull()
    TestBed.resetTestingModule()

    const fixture = TestBed.createComponent(HostComponent)
    fixture.componentInstance.alignText.set(true)
    fixture.detectChanges()
    fixture.debugElement
      .query(By.directive(MatMenuTrigger))
      .injector.get(MatMenuTrigger)
      .openMenu()
    fixture.detectChanges()
    openSheet()
    expect(alignGroup()).not.toBeNull()
  })

  // The pastoral index: no chapter to page through or scroll on its own.
  it("leaves out a chapter's own controls on a page without them", () => {
    const items = open(null, null).join("|")

    expect(items).not.toContain("deslocamento automático")
    expect(items).toContain("Marcadores")
  })

  // On the index and in a chapter alike: the notes are not a chapter's.
  it("offers «As minhas notas», which says so with myNotes", () => {
    const fixture = TestBed.createComponent(HostComponent)
    fixture.detectChanges()
    fixture.debugElement
      .query(By.directive(MatMenuTrigger))
      .injector.get(MatMenuTrigger)
      .openMenu()
    fixture.detectChanges()
    const host = fixture.componentInstance
    const item = Array.from(
      document.querySelectorAll<HTMLButtonElement>(".mat-mdc-menu-item"),
    ).find((i) => i.textContent?.includes("As minhas notas"))

    expect(item).toBeTruthy()
    item?.click()
    expect(host.myNotes()).toBe(1)
  })

  it("has them in a chapter", () => {
    const items = open("scrolling", false).join("|")

    expect(items).toContain("Mostrar deslocamento automático")
    expect(items).not.toContain("controlos")
  })

  function menuItem(text: string): HTMLButtonElement {
    return Array.from(
      document.querySelectorAll<HTMLButtonElement>(".mat-mdc-menu-item"),
    ).find((item) => item.textContent?.includes(text)) as HTMLButtonElement
  }

  // Owner: the podcast's own star, not a calendar.
  it("marks «+365» with the podcast's star", () => {
    const fixture = TestBed.createComponent(HostComponent)
    fixture.detectChanges()
    fixture.debugElement
      .query(By.directive(MatMenuTrigger))
      .injector.get(MatMenuTrigger)
      .openMenu()
    fixture.detectChanges()
    const icon = menuItem("+365").querySelector("mat-icon")
    expect(icon?.querySelector("svg path")).toBeTruthy()
    expect(icon?.textContent?.trim()).toBe("")
  })

  // Owner: the chapter's audio on its own, not through auto-scroll.
  it("offers «Ouvir este capítulo» where the chapter has audio, apart from auto-scroll", () => {
    const fixture = TestBed.createComponent(HostComponent)
    fixture.componentInstance.viewMode.set("paged")
    fixture.componentInstance.autoScroll.set(false)
    fixture.componentInstance.listening.set(false)
    fixture.detectChanges()
    fixture.debugElement
      .query(By.directive(MatMenuTrigger))
      .injector.get(MatMenuTrigger)
      .openMenu()
    fixture.detectChanges()

    // Pages don't scroll: no auto-scroll there, only listening.
    expect(document.body.textContent).not.toContain("deslocamento automático")
    menuItem("Ouvir este capítulo").click()
    expect(fixture.componentInstance.listens()).toBe(1)
    fixture.componentInstance.listening.set(true)
    fixture.detectChanges()
    expect(menuItem("Fechar o leitor")).toBeTruthy()
  })

  it("leaves «Ouvir» out where the chapter has no audio", () => {
    expect(open("scrolling", false).join("|")).not.toContain(
      "Ouvir este capítulo",
    )
  })

  // At 235% «Aumentar texto» looked as if it worked and did nothing.
  it("disables the text size's buttons at its limits, keeping them in reach", () => {
    const fixture = TestBed.createComponent(HostComponent)
    const host = fixture.componentInstance
    host.textSize.set({ percent: 235, min: 70, max: 235, canReset: true })
    fixture.detectChanges()
    fixture.debugElement
      .query(By.directive(MatMenuTrigger))
      .injector.get(MatMenuTrigger)
      .openMenu()
    fixture.detectChanges()
    openSheet()
    const button = (label: string) =>
      document.querySelector<HTMLButtonElement>(
        `text-theme-sheet [aria-label="${label}"]`,
      ) as HTMLButtonElement

    expect(button("Aumentar texto").getAttribute("aria-disabled")).toBe("true")
    expect(button("Aumentar texto").tabIndex).toBe(0)
    expect(button("Diminuir texto").getAttribute("aria-disabled")).not.toBe(
      "true",
    )
    button("Aumentar texto").click()
    button("Diminuir texto").click()
    expect([host.increases(), host.decreases()]).toEqual([0, 1])

    host.textSize.set({ percent: 70, min: 70, max: 235, canReset: true })
    fixture.detectChanges()
    expect(button("Diminuir texto").getAttribute("aria-disabled")).toBe("true")
    expect(button("Aumentar texto").getAttribute("aria-disabled")).not.toBe(
      "true",
    )
    button("Diminuir texto").click()
    button("Aumentar texto").click()
    expect([host.increases(), host.decreases()]).toEqual([1, 1])
  })

  it("toggles auto-scroll from its item while scrolling", () => {
    const fixture = TestBed.createComponent(HostComponent)
    fixture.componentInstance.viewMode.set("scrolling")
    fixture.componentInstance.autoScroll.set(true)
    fixture.detectChanges()
    fixture.debugElement
      .query(By.directive(MatMenuTrigger))
      .injector.get(MatMenuTrigger)
      .openMenu()
    fixture.detectChanges()

    menuItem("Esconder deslocamento automático").click()
    expect(fixture.componentInstance.toggles()).toBe(1)
  })

  // Review: disabledInteractive keeps the button's own click, which still flipped the preference
  // (and ended a +365 day) while the player was up.
  it("does not toggle auto-scroll from its greyed-out item while listening", () => {
    const fixture = TestBed.createComponent(HostComponent)
    fixture.componentInstance.viewMode.set("scrolling")
    fixture.componentInstance.autoScroll.set(true)
    fixture.componentInstance.listening.set(true)
    fixture.detectChanges()
    fixture.debugElement
      .query(By.directive(MatMenuTrigger))
      .injector.get(MatMenuTrigger)
      .openMenu()
    fixture.detectChanges()

    const item = menuItem("Esconder deslocamento automático")
    expect(item.getAttribute("aria-disabled")).toBe("true")
    item.click()
    expect(fixture.componentInstance.toggles()).toBe(0)
  })

  // Desktop browsers have no share sheet; the link is what a share would send.
  it("copies the page's link where the page can't share", async () => {
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    const show = vi
      .spyOn(TestBed.inject(ToastService), "show")
      .mockImplementation(() => {})
    const items = open(null, null).join("|")

    expect(items).not.toContain("Partilhar")
    menuItem("Copiar ligação").click()
    await writeText.mock.results[0]?.value

    expect(writeText).toHaveBeenCalledWith(window.location.href)
    expect(show).toHaveBeenCalledWith("Ligação copiada")
  })

  // Owner's choice: a copied link names its passage first, as a share does.
  it("puts the passage before the link it copies", async () => {
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    vi.spyOn(TestBed.inject(ToastService), "show").mockImplementation(() => {})
    open(null, null, false, "Mateus 5,3-12")

    menuItem("Copiar ligação").click()
    await writeText.mock.results[0]?.value

    expect(writeText).toHaveBeenCalledWith(
      `Mateus 5,3-12\n${window.location.href}`,
    )
  })

  it("confirms nothing when the browser refuses the copy", async () => {
    const refused = Promise.reject(new Error("NotAllowedError"))
    refused.catch(() => {})
    vi.spyOn(navigator.clipboard, "writeText").mockReturnValue(refused)
    const show = vi.spyOn(TestBed.inject(ToastService), "show")
    open(null, null)

    menuItem("Copiar ligação").click()
    await refused.catch(() => {})

    expect(show).not.toHaveBeenCalled()
  })

  it("shares instead where the page can", () => {
    const items = open(null, null, true).join("|")

    expect(items).toContain("Partilhar")
    expect(items).not.toContain("Copiar ligação")
  })

  describe("«Texto e aparência»", () => {
    function openMenu(setUp: (host: HostComponent) => void = () => {}) {
      const fixture = TestBed.createComponent(HostComponent)
      setUp(fixture.componentInstance)
      fixture.detectChanges()
      const trigger = fixture.debugElement
        .query(By.directive(MatMenuTrigger))
        .injector.get(MatMenuTrigger)
      trigger.openMenu()
      fixture.detectChanges()
      return { fixture, trigger }
    }

    const items = () =>
      Array.from(
        document.querySelectorAll(
          ".mat-mdc-menu-panel .mat-mdc-menu-item, .mat-mdc-menu-panel mat-divider",
        ),
      ).map((item) =>
        item.tagName === "MAT-DIVIDER"
          ? "|"
          : (item.querySelector(".mat-mdc-menu-item-text") ?? item).textContent
              ?.replace(/\s+/g, " ")
              .trim(),
      )

    // Its controls emit through the menu that opened it.
    it("closes with the menu that opened it", async () => {
      const { fixture } = openMenu((host) => host.viewMode.set("scrolling"))
      openSheet()
      expect(sheet()).not.toBeNull()

      fixture.destroy()

      await vi.waitFor(() => expect(sheet()).toBeNull())
    })

    it("is the first entry, saying the choices in one line", () => {
      openMenu((host) => {
        host.viewMode.set("scrolling")
        host.textSize.set({ percent: 100, min: 70, max: 235, canReset: false })
      })

      expect(items()[0]).toMatch(
        /^Texto e aparência (Automático|Claro|Escuro) · Texto contínuo · 100%$/,
      )
      // The old row of icon toggles is gone.
      expect(document.querySelector(".menu-controls")).toBeNull()
    })

    it("says a theme chosen in another tab", async () => {
      openMenu()
      const before = localStorage.getItem("theme")
      try {
        for (const [mode, label] of [
          ["light", "Claro"],
          ["dark", "Escuro"],
        ]) {
          localStorage.setItem("theme", mode)
          window.dispatchEvent(new StorageEvent("storage", { key: "theme" }))
          // Nothing but the event: no click, no detectChanges.
          await vi.waitFor(() => expect(items()[0]).toContain(label))
        }
      } finally {
        if (before === null) localStorage.removeItem("theme")
        else localStorage.setItem("theme", before)
        window.dispatchEvent(new StorageEvent("storage", { key: "theme" }))
        document.documentElement.classList.remove("dark-theme")
      }
    })

    it("opens a sheet of labelled single-choice groups, as the page offers them", () => {
      openMenu((host) => {
        host.viewMode.set("paged")
        host.textSize.set({ percent: 120, min: 70, max: 235, canReset: true })
      })
      openSheet()

      const groups = Array.from(
        sheet()?.querySelectorAll("mat-button-toggle-group") ?? [],
      )
      expect(groups.map((g) => g.getAttribute("role"))).toEqual([
        "radiogroup",
        "radiogroup",
        "radiogroup",
        "radiogroup",
        "radiogroup",
      ])
      expect(sheet()?.textContent).toMatch(
        /A−.*120%.*A\+.*Literata.*Atkinson.*OpenDyslexic.*Normal.*Amplo.*Muito amplo.*Justificado.*À esquerda.*Automático.*Claro.*Escuro.*Página a página.*Texto contínuo/s,
      )
      expect(sheet()?.querySelector('[role="radio"]')).not.toBeNull()
      expect(sheet()?.querySelector("h2")?.textContent).toBe(
        "Texto e aparência",
      )
    })

    it("applies a choice at once, with the sheet staying open", () => {
      const { fixture } = openMenu((host) => host.viewMode.set("scrolling"))
      openSheet()
      const choose = (name: string) =>
        Array.from(
          sheet()?.querySelectorAll<HTMLElement>("mat-button-toggle button") ??
            [],
        )
          .find((b) => b.textContent?.includes(name))
          ?.click()

      choose("Escuro")
      expect(document.documentElement.classList.contains("dark-theme")).toBe(
        true,
      )
      choose("Claro")
      expect(document.documentElement.classList.contains("dark-theme")).toBe(
        false,
      )
      choose("Página a página")
      // The choice already made is no change: the view is switched once.
      choose("Página a página")
      expect(fixture.componentInstance.viewToggles()).toBe(1)
      expect(sheet()).not.toBeNull()
    })

    it("closes with ✕ or Escape, the focus back on the Menu button", async () => {
      const { fixture } = openMenu()
      openSheet()
      sheet()?.querySelector<HTMLElement>(".close-button")?.click()
      await vi.waitFor(() => expect(sheet()).toBeNull())
      expect(document.activeElement).toBe(
        fixture.nativeElement.querySelector("button"),
      )

      menuEntry("Texto e aparência")
      fixture.debugElement
        .query(By.directive(MatMenuTrigger))
        .injector.get(MatMenuTrigger)
        .openMenu()
      fixture.detectChanges()
      openSheet()
      await userEvent.keyboard("{Escape}")
      await vi.waitFor(() => expect(sheet()).toBeNull())
      expect(document.activeElement).toBe(
        fixture.nativeElement.querySelector("button"),
      )
    })

    it("orders the pages, then the sharing, then help and about, a divider between", () => {
      TestBed.overrideProvider(ToastService, { useValue: {} })
      openMenu((host) => {
        host.viewMode.set("scrolling")
        host.autoScroll.set(false)
        host.studyMode.set("off")
        host.canShare.set(true)
      })

      const names = items()
        .join("~")
        .replace(/\s+Referências.*?texto/, "")
      expect(names).toMatch(
        /^Texto e aparência[^~]*~Marcadores~[^~]*\+365[^~]*~As minhas notas~Modo de estudo[^~]*~Mostrar deslocamento automático~\|~Partilhar~(Instalar a app~)?\|~Como usar a app~(.*~)?Sobre a Bíblia~(Reportar erro~)?Política de Privacidade/,
      )
    })
  })
})
