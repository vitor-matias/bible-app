import { signal } from "@angular/core"
import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { provideRouter, Router } from "@angular/router"
import { BehaviorSubject, Subject } from "rxjs"
import { BookService } from "../../services/book.service"
import type { Citation, Mark } from "../../services/marks.service"
import { MarksService } from "../../services/marks.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import type { NativeChromeAction } from "../../services/native-chrome.types"
import { NOTE_KEPT_APP, NOTE_KEPT_WEB } from "../../services/notes.service"
import { NotesBackupService } from "../../services/notes-backup.service"
import { SeoService } from "../../services/seo.service"
import { ThemeService } from "../../services/theme.service"
import { printMedia } from "../../testing/forced-colors"
import { createSpyObj, lastCall } from "../../testing/spy-obj"
import { entriesOf, MyNotesComponent } from "./my-notes.component"

const mateus = { id: "mat", shortName: "Mateus", abrv: "Mt" } as Book
const joao = { id: "jhn", shortName: "João", abrv: "Jo" } as Book
const urlAbrv = (book: Book) => book.abrv.toLowerCase()
const cite = (
  label: string,
  verseStart: number,
  verseEnd?: number,
): Citation => ({
  label,
  link: verseEnd ? { verseStart, verseEnd } : { verseStart },
})

describe("entriesOf", () => {
  const list = (marks: Mark[]) => entriesOf(marks, [mateus, joao], urlAbrv)

  // A colour saved before the citation was kept still has to be listed.
  // Its verse as stored is not the printed number everywhere (Sir 1 stores
  // the printed 1 as 9): the list named, and opened, another verse.
  it("lists colours saved without their citation under their chapter", () => {
    const entries = list([
      { bookId: "mat", chapter: 5, verse: 9, color: "blue", updated: 5 },
      { bookId: "mat", chapter: 5, verse: 2, color: "blue", updated: 3 },
    ])
    const [entry] = entries

    expect(entry).toMatchObject({
      label: "Mateus 5",
      link: ["/", "mt", "5"],
      query: undefined,
      updated: 5,
      color: { id: "blue" },
    })
    expect(entries).toHaveLength(1)
    expect(entry.note).toBeUndefined()
  })

  // Verses coloured together are one line, not one per verse.
  it("lists verses coloured together as one entry", () => {
    const run = cite("Mateus 5,3-5", 3, 5)
    const entries = list(
      [3, 4, 5].map((verse) => ({
        bookId: "mat",
        chapter: 5,
        verse,
        color: "yellow" as const,
        updated: 10,
        colorCite: run,
      })),
    )

    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      label: "Mateus 5,3-5",
      query: { verseStart: 3, verseEnd: 5 },
    })
  })

  it("lists two runs of one colour apart, and one verse in two colours twice", () => {
    const entries = list([
      {
        bookId: "mat",
        chapter: 5,
        verse: 3,
        color: "yellow",
        updated: 1,
        colorCite: cite("Mateus 5,3", 3),
      },
      {
        bookId: "mat",
        chapter: 5,
        verse: 8,
        color: "yellow",
        updated: 2,
        colorCite: cite("Mateus 5,8", 8),
      },
      {
        bookId: "mat",
        chapter: 6,
        verse: 1,
        color: "blue",
        updated: 3,
        colorCite: cite("Mateus 6,1", 1),
      },
    ])

    expect(entries.map((e) => e.label)).toEqual([
      "Mateus 6,1",
      "Mateus 5,8",
      "Mateus 5,3",
    ])
  })

  // A note on a coloured verse is its own line: the note, and the colour.
  it("lists a note and a colour on one verse as two entries", () => {
    const entries = list([
      {
        bookId: "mat",
        chapter: 5,
        verse: 9,
        color: "blue",
        updated: 1,
        note: {
          text: "Paz",
          cite: cite("Mateus 5,9-10", 9, 10),
          to: 10,
          updated: 2,
        },
      },
    ])

    expect(entries.map((e) => [e.note ?? null, e.color?.id ?? null])).toEqual([
      ["Paz", null],
      [null, "blue"],
    ])
    expect(entries[0]).toMatchObject({
      label: "Mateus 5,9-10",
      query: { verseStart: 9, verseEnd: 10 },
    })
  })

  it("lists the newest first, by when the note or colour was made", () => {
    const entries = list([
      { bookId: "mat", chapter: 1, verse: 1, color: "blue", updated: 100 },
      {
        bookId: "jhn",
        chapter: 3,
        verse: 16,
        note: { text: "Amor", cite: cite("João 3,16", 16), updated: 300 },
      },
      { bookId: "mat", chapter: 2, verse: 2, color: "blue", updated: 200 },
    ])

    expect(entries.map((e) => e.label)).toEqual([
      "João 3,16",
      "Mateus 2",
      "Mateus 1",
    ])
  })

  it("skips marks of a book that isn't there", () => {
    const entries = list([
      { bookId: "xyz", chapter: 1, verse: 1, color: "blue", updated: 1 },
      {
        bookId: "xyz",
        chapter: 1,
        verse: 2,
        note: { text: "?", cite: cite("X 1,2", 2), updated: 2 },
      },
    ])

    expect(entries).toEqual([])
  })

  it("lists nothing for no marks", () => {
    expect(list([])).toEqual([])
  })
})

describe("MyNotesComponent", () => {
  let fixture: ComponentFixture<MyNotesComponent>
  let all: ReturnType<typeof signal<readonly Mark[]>>
  let unsaved: ReturnType<typeof signal<boolean>>
  let actions: Subject<NativeChromeAction>
  let nativeChrome: {
    enabled: boolean
    actions$: Subject<NativeChromeAction>
    show: ReturnType<typeof vi.fn>
    hide: ReturnType<typeof vi.fn>
  }
  let seo: { updateForMyNotes: ReturnType<typeof vi.fn> }
  let navigate: ReturnType<typeof vi.spyOn>
  let backup: {
    save: ReturnType<typeof vi.fn>
    restore: ReturnType<typeof vi.fn>
    saveText: ReturnType<typeof vi.fn>
  }

  const host = () => fixture.nativeElement as HTMLElement
  const create = (native: boolean, marks: Mark[] = []) => {
    all = signal(marks)
    unsaved = signal(false)
    actions = new Subject()
    nativeChrome = {
      enabled: native,
      actions$: actions,
      show: vi.fn().mockName("show"),
      hide: vi.fn().mockName("hide"),
    }
    seo = { updateForMyNotes: vi.fn().mockName("updateForMyNotes") }
    backup = {
      save: vi.fn().mockResolvedValue(undefined),
      restore: vi.fn().mockResolvedValue(undefined),
      saveText: vi.fn(),
    }
    TestBed.configureTestingModule({
      imports: [MyNotesComponent],
      providers: [
        provideRouter([]),
        {
          provide: MarksService,
          useValue: {
            all,
            unsaved,
            searchNotes: (q: string) =>
              all().filter((m) =>
                `${m.note?.title ?? ""} ${m.note?.text ?? ""}`
                  .toLowerCase()
                  .includes(q.toLowerCase()),
              ),
          },
        },
        { provide: NativeChromeService, useValue: nativeChrome },
        { provide: SeoService, useValue: seo },
        { provide: NotesBackupService, useValue: backup },
        {
          provide: BookService,
          useValue: {
            books$: new BehaviorSubject([mateus, joao]),
            getUrlAbrv: urlAbrv,
          },
        },
        {
          provide: ThemeService,
          useValue: createSpyObj<ThemeService>("ThemeService", [], {
            currentMode: "dark",
          }),
        },
      ],
    })
    navigate = vi
      .spyOn(TestBed.inject(Router), "navigate")
      .mockResolvedValue(true)
    fixture = TestBed.createComponent(MyNotesComponent)
    fixture.detectChanges()
  }

  describe("on the website", () => {
    it("has its own toolbar, says where notes are kept, and sets the page's title", () => {
      create(false)

      expect(seo.updateForMyNotes).toHaveBeenCalled()
      expect(nativeChrome.show).not.toHaveBeenCalled()
      expect(host().querySelector("mat-toolbar h1")?.textContent).toBe(
        "As minhas notas",
      )
      expect(host().querySelector("[aria-label=Voltar]")).toBeTruthy()
      expect(host().querySelector(".intro-text")?.textContent).toBe(
        NOTE_KEPT_WEB,
      )
    })

    // The website's notes live in the browser only, which it says.
    it("tells the website's reader to keep a copy", () => {
      create(false)
      expect(host().querySelector(".intro-text")?.textContent).toContain(
        "Guarde uma cópia",
      )
    })

    // «Guardar uma cópia» and «Restaurar»: the notes leave the device only
    // as a file the reader keeps.
    it("saves a copy, and restores the file picked", async () => {
      create(false, [
        { bookId: "mat", chapter: 5, verse: 3, color: "blue", updated: 1 },
      ])
      const button = (name: string) =>
        [...host().querySelectorAll("button")].find((b) =>
          b.textContent?.includes(name),
        ) as HTMLButtonElement
      button("Guardar uma cópia").click()
      expect(backup.save).toHaveBeenCalled()

      const input = host().querySelector("input[type=file]") as HTMLInputElement
      const picked = new File(["{}"], "copia.json")
      Object.defineProperty(input, "files", { value: [picked] })
      input.dispatchEvent(new Event("change"))
      await fixture.whenStable()
      expect(backup.restore).toHaveBeenCalledWith(picked)
    })

    it("has no copy to save while nothing is marked", () => {
      create(false)
      const save = [...host().querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Guardar uma cópia"),
      ) as HTMLButtonElement
      expect(save.disabled).toBe(true)
    })

    // The website, with a mouse and no touch: «Clique»; the apps stay «Toque».
    it("tells a mouse to click and a finger to tap, in the apps always", () => {
      const pointers = (fine: boolean) =>
        vi.spyOn(window, "matchMedia").mockImplementation(
          (query: string) =>
            ({
              matches: fine && query === "(any-pointer: fine)",
            }) as MediaQueryList,
        )
      pointers(true)
      create(false)
      expect(host().querySelector(".empty")?.textContent).toContain(
        "Clique num versículo para o sublinhar ou escrever uma nota.",
      )

      TestBed.resetTestingModule()
      pointers(true)
      create(true)
      expect(host().querySelector(".empty")?.textContent).toContain(
        "Toque num versículo",
      )
    })

    it("explains the empty list", () => {
      create(false)

      expect(host().querySelector(".empty")?.textContent).toContain(
        "Ainda não há notas",
      )
      expect(host().querySelector("li")).toBeNull()
    })

    it("lists the notes and highlights, each linking to its verses", () => {
      create(false, [
        {
          bookId: "mat",
          chapter: 5,
          verse: 9,
          color: "blue",
          updated: 1,
          note: {
            text: "Paz",
            cite: cite("Mateus 5,9", 9),
            updated: 2,
          },
        },
      ])

      const items = [...host().querySelectorAll("li")]
      expect(items).toHaveLength(2)
      expect(items[0].textContent).toContain("Nota:")
      expect(items[0].textContent).toContain("Mateus 5,9")
      expect(items[0].querySelector(".note")?.textContent).toBe("Paz")
      expect(items[1].textContent).toContain("Sublinhado a azul")
      expect(items[0].querySelector("a")?.getAttribute("href")).toBe(
        "/mt/5?verseStart=9",
      )
      expect(host().querySelector(".empty")).toBeNull()
    })

    // A note saved while the page is open shows without a reload.
    it("shows a note saved while it is open", () => {
      create(false)
      all.set([
        {
          bookId: "jhn",
          chapter: 3,
          verse: 16,
          note: { text: "Amor", cite: cite("João 3,16", 16), updated: 1 },
        },
      ])
      fixture.detectChanges()

      expect(host().querySelector(".note")?.textContent).toBe("Amor")
    })
  })

  describe("on the website, with enough to filter", () => {
    // Four notes (one titled, in two books) and three highlights.
    const many = (): Mark[] => [
      {
        bookId: "mat",
        chapter: 5,
        verse: 9,
        note: {
          text: "Paz entre irmãos",
          title: "Os pacificadores",
          cite: cite("Mateus 5,9", 9),
          updated: 40,
        },
      },
      {
        bookId: "mat",
        chapter: 6,
        verse: 1,
        note: { text: "Esmola", cite: cite("Mateus 6,1", 1), updated: 30 },
      },
      {
        bookId: "jhn",
        chapter: 3,
        verse: 16,
        note: { text: "Amor", cite: cite("João 3,16", 16), updated: 20 },
      },
      {
        bookId: "jhn",
        chapter: 1,
        verse: 1,
        note: { text: "Princípio", cite: cite("João 1,1", 1), updated: 10 },
      },
      {
        bookId: "mat",
        chapter: 2,
        verse: 2,
        color: "blue",
        updated: 5,
        colorCite: cite("Mateus 2,2", 2),
      },
      {
        bookId: "jhn",
        chapter: 2,
        verse: 2,
        color: "yellow",
        updated: 4,
        colorCite: cite("João 2,2", 2),
      },
      {
        bookId: "jhn",
        chapter: 4,
        verse: 4,
        color: "blue",
        updated: 3,
        colorCite: cite("João 4,4", 4),
      },
    ]
    const labels = () =>
      [...host().querySelectorAll("li .label")].map((l) =>
        l.textContent?.replace("edit_note", "").replace(/\s+/g, " ").trim(),
      )
    const field = (name: string) =>
      [...host().querySelectorAll("label.field")]
        .find((l) => l.textContent?.includes(name))
        ?.querySelector("input, select") as HTMLInputElement & HTMLSelectElement
    const type = (name: string, value: string, event = "input") => {
      const el = field(name)
      el.value = value
      el.dispatchEvent(new Event(event))
      fixture.detectChanges()
    }
    const clearButton = () =>
      [...host().querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Limpar filtros"),
      ) as HTMLButtonElement | undefined

    // «Tudo» is the page as it was: notes and highlights together.
    it("lists notes and highlights together, and each alone on choosing it", () => {
      create(false, many())
      expect(labels()).toHaveLength(7)
      expect(host().querySelector(".count")?.textContent).toBe(
        "4 notas e 3 sublinhados",
      )

      type("Mostrar", "notes", "change")
      expect(labels()).toHaveLength(4)
      expect(host().querySelector(".count")?.textContent).toBe("4 notas")

      type("Mostrar", "highlights", "change")
      expect(labels()).toHaveLength(3)
      expect(host().querySelector(".count")?.textContent).toBe("3 sublinhados")
    })

    // The noun follows what is listed, with no filters offered either.
    it("counts notes and highlights right on a short list too", () => {
      create(false, many().slice(3, 5))
      expect(host().querySelector(".filters")).toBeNull()

      fixture.componentInstance.setKind("all")
      expect(fixture.componentInstance.count()).toBe("1 nota e 1 sublinhado")
    })

    // A colour is named in words, not shown by the swatch alone.
    it("names the colour of a highlight in visible text, and filters by it", () => {
      create(false, many())
      type("Mostrar", "blue", "change")

      expect(labels()).toEqual([
        "Sublinhado a azul Mateus 2,2",
        "Sublinhado a azul João 4,4",
      ])
    })

    it("filters by book", () => {
      create(false, many())
      type("Livro", "jhn", "change")

      expect(labels()).toEqual([
        "Nota: João 3,16",
        "Nota: João 1,1",
        "Sublinhado a amarelo João 2,2",
        "Sublinhado a azul João 4,4",
      ])
    })

    // «Mateus 5» kept Mateus 6 too, under a heading that said otherwise.
    it("tells chapters apart by a one-digit number", () => {
      create(false, many())
      type("Pesquisar", "Mateus 2")

      expect(labels()).toEqual(["Sublinhado a azul Mateus 2,2"])
    })

    it("searches the notes' text and title, with accents and case ignored", () => {
      create(false, many())
      type("Pesquisar", "PACIFICADORES")

      expect(labels()).toEqual(["Nota: Mateus 5,9"])
      expect(host().querySelector(".title")?.textContent).toBe(
        "Os pacificadores",
      )
    })

    // «Só: com "?"» headed the printed page and the file over the whole list.
    it("takes a search with no letters or numbers for no filter", () => {
      create(false, many())
      type("Pesquisar", " ? ")

      expect(labels()).toHaveLength(7)
      expect(clearButton()).toBeUndefined()
      expect(fixture.componentInstance.filterLine()).toBe("")

      type("Livro", "jhn", "change")
      expect(fixture.componentInstance.filterLine()).toBe("Só: João")
    })

    // The page says plainly that nothing matches, and offers the one way out.
    it("says when nothing matches and clears the filters on the one button", () => {
      create(false, many())
      type("Pesquisar", "zzzz")

      expect(host().querySelector("li")).toBeNull()
      expect(host().querySelector(".count")?.textContent).toBe(
        "Nada encontrado",
      )
      expect(host().querySelector(".empty")?.textContent).toContain("Nada")
      clearButton()?.click()
      fixture.detectChanges()

      expect(labels()).toHaveLength(7)
      expect(clearButton()).toBeUndefined()
      expect(field("Pesquisar").value).toBe("")
    })

    // The button that held the focus goes: the search field takes it.
    it("moves the focus to the search field when the filters clear", () => {
      create(false, many())
      document.body.append(host())
      type("Livro", "jhn", "change")
      clearButton()?.focus()
      clearButton()?.click()

      expect(document.activeElement).toBe(field("Pesquisar"))
      host().remove()
    })

    // A screen reader hears the count once typing pauses, not per key.
    it("announces the count politely, after typing pauses", async () => {
      vi.useFakeTimers()
      create(false, many())
      await vi.advanceTimersByTimeAsync(1)
      fixture.detectChanges()
      const status = () =>
        host().querySelector("[role=status]")?.textContent?.trim()
      expect(status()).toBe("4 notas e 3 sublinhados")

      type("Pesquisar", "pastor")
      await vi.advanceTimersByTimeAsync(200)
      fixture.detectChanges()
      expect(status()).toBe("4 notas e 3 sublinhados")

      await vi.advanceTimersByTimeAsync(600)
      fixture.detectChanges()
      expect(status()).toBe("Nada encontrado")
    })

    // A book whose entries are gone is no filter: nothing to clear.
    it("lets go of a chosen book when its entries disappear", () => {
      create(false, many())
      type("Livro", "jhn", "change")
      expect(clearButton()).toBeTruthy()

      all.set(many().filter((m) => m.bookId !== "jhn"))
      fixture.detectChanges()
      fixture.detectChanges()

      expect(clearButton()).toBeUndefined()
      expect(fixture.componentInstance.bookValue()).toBe("")
      all.set(many())
      fixture.detectChanges()
      expect(clearButton()).toBeUndefined()
      expect(labels()).toHaveLength(7)
    })

    // The colour chosen stays an option while nothing has it, so the select
    // keeps saying what is chosen.
    it("keeps the chosen colour as an option when none is left", () => {
      create(false, many())
      type("Mostrar", "blue", "change")
      all.set(many().filter((m) => m.color !== "blue"))
      fixture.detectChanges()

      const options = [...field("Mostrar").options].map((o) => o.value)
      expect(options).toContain("blue")
      expect(field("Mostrar").value).toBe("blue")
      expect(host().querySelector(".count")?.textContent).toBe(
        "Nada encontrado",
      )
    })

    // The print heading and the text say what was left out.
    it("says in one line what the filters leave out, in print and in the text", () => {
      create(false, many())
      expect(host().querySelector(".print-title")?.textContent).not.toContain(
        "Só:",
      )

      type("Livro", "jhn", "change")
      type("Mostrar", "blue", "change")
      type("Pesquisar", "joão")
      const line = 'Só: João, sublinhados a azul, com "joão"'
      expect(host().querySelector(".print-title")?.textContent).toContain(line)
      expect(host().querySelector(".print-title h2")?.textContent).toBe(
        "As minhas notas",
      )
    })

    it("shows every entry and no filters while the list is short", () => {
      create(false, many().slice(0, 4))

      expect(host().querySelector(".filters")).toBeNull()
      expect(host().querySelectorAll("li")).toHaveLength(4)
    })

    // With no note at all the highlights are the list.
    it("lists the highlights when there are no notes", () => {
      create(
        false,
        [1, 2, 3, 4, 5].map((verse) => ({
          bookId: "mat",
          chapter: 1,
          verse,
          color: "blue" as const,
          updated: verse,
          colorCite: cite(`Mateus 1,${verse}`, verse),
        })),
      )

      expect(host().querySelectorAll("li")).toHaveLength(5)
    })

    it("saves what is shown as text", () => {
      create(false, many())
      type("Livro", "jhn", "change")
      type("Mostrar", "notes", "change")
      const save = [...host().querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Guardar como texto"),
      ) as HTMLButtonElement
      save.click()

      expect(backup.saveText).toHaveBeenCalledWith(
        "As minhas notas\n\n2 notas\n\nSó: João, notas\n\nAmor\n— João 3,16\n\nPrincípio\n— João 1,1\n",
      )
    })

    it("prints", () => {
      create(false, many())
      const print = vi
        .spyOn(document.defaultView as Window, "print")
        .mockImplementation(() => {})
      const button = [...host().querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Imprimir"),
      ) as HTMLButtonElement
      button.click()

      expect(print).toHaveBeenCalled()
    })

    // All white but the swatches, which are the highlight's colour.
    it("prints the colour of a highlight", async () => {
      create(false, many())
      const swatch = host().querySelector(".swatch") as HTMLElement
      const onScreen = getComputedStyle(swatch).backgroundColor
      try {
        await printMedia(true)
        const printed = getComputedStyle(swatch)
        expect(printed.backgroundColor).toBe(onScreen)
        expect(printed.backgroundColor).not.toBe("rgb(255, 255, 255)")
        expect(printed.printColorAdjust).toBe("exact")
      } finally {
        await printMedia(false)
      }
    })
  })

  describe("the warning for notes kept for this visit only", () => {
    const one: Mark[] = [
      { bookId: "mat", chapter: 5, verse: 3, color: "blue", updated: 1 },
    ]

    it("shows on the website and in the apps, and says what to do", () => {
      for (const native of [false, true]) {
        TestBed.resetTestingModule()
        create(native, one)
        expect(host().querySelector(".warning")).toBeNull()
        unsaved.set(true)
        fixture.detectChanges()

        const warning = host().querySelector(".warning")
        expect(warning?.getAttribute("role")).toBe("alert")
        expect(warning?.textContent).toContain("até fechar esta página")
        expect(warning?.textContent).toContain("Guardar uma cópia")
      }
    })

    // «Guardar uma cópia» is disabled with nothing to save: not offered.
    it("leaves out the advice while there is nothing to save", () => {
      create(false)
      unsaved.set(true)
      fixture.detectChanges()

      const warning = host().querySelector(".warning")?.textContent
      expect(warning).toContain("até fechar esta página")
      expect(warning).not.toContain("Guardar uma cópia")
    })
  })

  // A note's own heading is shown above its text.
  it("shows a note's title above its text, on the website and in the apps", () => {
    for (const native of [false, true]) {
      TestBed.resetTestingModule()
      create(native, [
        {
          bookId: "mat",
          chapter: 5,
          verse: 9,
          note: {
            text: "Paz",
            title: "Pacificadores",
            cite: cite("Mateus 5,9", 9),
            updated: 2,
          },
        },
      ])
      const kids = [...host().querySelectorAll(".entry > span")].map(
        (e) => e.className,
      )
      expect(kids).toEqual(["label", "title", "note"])
    }
  })

  describe("in the apps", () => {
    // The apps' notes are in the phone's backups.
    it("says where the apps' notes are kept", () => {
      create(true)

      expect(host().querySelector(".intro-text")?.textContent).toBe(
        NOTE_KEPT_APP,
      )
    })

    it("shows the native page bars with the title and search, and no toolbar of its own", () => {
      create(true)

      expect(lastCall(nativeChrome.show)[0]).toEqual({
        mode: "page",
        themeMode: "dark",
        title: "As minhas notas",
        search: true,
      })
      expect(host().querySelector("mat-toolbar")).toBeNull()
      expect(host().querySelector("h1")?.classList).toContain("visually-hidden")
    })

    it("goes home on back and to the search on search", () => {
      create(true)
      actions.next({ id: "back" })
      expect(navigate).toHaveBeenLastCalledWith(["/"])

      actions.next({ id: "search" })
      expect(navigate).toHaveBeenLastCalledWith(["/search"])

      navigate.mockClear()
      actions.next({ id: "about" })
      expect(navigate).not.toHaveBeenCalled()
    })

    // The bars would stay over the next page.
    it("takes the bars away when the page goes", () => {
      create(true)
      fixture.destroy()

      expect(nativeChrome.hide).toHaveBeenCalled()
    })

    it("stops listening to the bars when the page goes", () => {
      create(true)
      fixture.destroy()
      actions.next({ id: "back" })

      expect(navigate).not.toHaveBeenCalled()
    })

    // The apps' page is the list as it is: no filter, print or text file,
    // and every note and highlight listed, however many.
    it("lists every note and highlight with no filters, print or text file", () => {
      const marks: Mark[] = [1, 2, 3, 4].map((verse) => ({
        bookId: "mat",
        chapter: 5,
        verse,
        color: "blue" as const,
        updated: verse,
        colorCite: cite(`Mateus 5,${verse}`, verse),
        note: {
          text: `Nota ${verse}`,
          cite: cite(`Mateus 5,${verse}`, verse),
          updated: 10 + verse,
        },
      }))
      create(true, marks)

      expect(host().querySelectorAll("li")).toHaveLength(8)
      expect(host().querySelector("input:not([type=file]), select")).toBeNull()
      const buttons = [...host().querySelectorAll("button")].map((b) =>
        b.textContent?.trim(),
      )
      expect(buttons).toEqual(["downloadGuardar uma cópia", "uploadRestaurar"])
      expect(host().querySelector(".empty")).toBeNull()
    })

    it("names a highlight by its colour for a screen reader only", () => {
      create(true, [
        { bookId: "mat", chapter: 5, verse: 3, color: "blue", updated: 1 },
      ])

      const kind = host().querySelector("li .visually-hidden")
      expect(kind?.textContent).toBe("Sublinhado a azul:")
    })

    it("leaves the bars alone on the website", () => {
      create(false)
      fixture.destroy()

      expect(nativeChrome.hide).not.toHaveBeenCalled()
    })
  })
})
