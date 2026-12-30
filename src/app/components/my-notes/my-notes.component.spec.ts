import { signal } from "@angular/core"
import { type ComponentFixture, TestBed } from "@angular/core/testing"
import { provideRouter, Router } from "@angular/router"
import {
  BehaviorSubject,
  NEVER,
  type Observable,
  of,
  Subject,
  throwError,
} from "rxjs"
import { BibleApiService } from "../../services/bible-api.service"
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
import { inLook } from "../../testing/selected-state"
import { createSpyObj, lastCall } from "../../testing/spy-obj"
import { widestSpacing } from "../../testing/widest-spacing"
import {
  CHAPTERS_AT_ONCE,
  entriesOf,
  MyNotesComponent,
} from "./my-notes.component"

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

  // The rows show the verses by the numbers stored, which the label may not be.
  it("keeps the chapter and the verses as stored, of a run and of a note's range", () => {
    const entries = list([
      ...[3, 4].map((verse) => ({
        bookId: "mat",
        chapter: 5,
        verse,
        color: "blue" as const,
        updated: verse,
        colorCite: cite("Mateus 5,3-4 (B 3)", 3, 4),
      })),
      {
        bookId: "mat",
        chapter: 6,
        verse: 7,
        note: {
          text: "x",
          cite: cite("Mateus 6,7-9", 7, 9),
          to: 9,
          updated: 50,
        },
      },
    ])

    expect(entries[0]).toMatchObject({ chapter: 6, verses: [7, 8, 9] })
    expect(entries[1]).toMatchObject({ chapter: 5, verses: [3, 4] })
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

/** The verses of a chapter as the API gives them: "Mateus 5, versículo 3". */
const chapterVerses = (bookId: string, chapter: number): Verse[] =>
  [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(
    (number) =>
      ({
        bookId,
        chapterNumber: chapter,
        number,
        verseLabel: String(number),
        text: [{ type: "text", text: `${bookId} ${chapter},${number}` }],
      }) as Verse,
  )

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
  let getChapter: ReturnType<typeof vi.fn>
  /** What the API answers for a chapter; a spec sets it before create(). */
  let chapterReply: (bookId: string, chapter: number) => Observable<unknown>
  let seo: { updateForMyNotes: ReturnType<typeof vi.fn> }
  let navigate: ReturnType<typeof vi.spyOn>
  let backup: {
    save: ReturnType<typeof vi.fn>
    restore: ReturnType<typeof vi.fn>
    saveText: ReturnType<typeof vi.fn>
    canSave: () => boolean
  }

  let ribbons = false

  beforeEach(() => {
    ribbons = false
    chapterReply = (bookId, chapter) =>
      of({ bookId, number: chapter, verses: chapterVerses(bookId, chapter) })
  })

  const host = () => fixture.nativeElement as HTMLElement
  const buttonNamed = (name: string) =>
    [...host().querySelectorAll("button")].find((b) =>
      b.textContent?.includes(name),
    ) as HTMLButtonElement
  /** «Guardar ou imprimir», open: its items are in the overlay. */
  const openMenu = () => {
    buttonNamed("Guardar ou imprimir").click()
    fixture.detectChanges()
    return [
      ...document.querySelectorAll<HTMLButtonElement>(".mat-mdc-menu-item"),
    ]
  }
  const item = (name: string) =>
    openMenu().find((i) => i.textContent?.includes(name)) as HTMLButtonElement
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
    getChapter = vi.fn((bookId: string, chapter: number) =>
      chapterReply(bookId, chapter),
    )
    backup = {
      save: vi.fn().mockResolvedValue(undefined),
      restore: vi.fn().mockResolvedValue(undefined),
      saveText: vi.fn(),
      canSave: () => ribbons || all().some((m) => m.color || m.note),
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
        { provide: BibleApiService, useValue: { getChapter } },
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
    fixture = TestBed.createComponent(MyNotesComponent, { inferTagName: true })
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

    it("rings the backup button the keyboard is on", () => {
      create(false, [
        { bookId: "mat", chapter: 5, verse: 3, color: "blue", updated: 1 },
      ])
      const button = host().querySelector(".backup button") as HTMLElement
      button.focus()

      expect(button.matches(":focus-visible")).toBe(true)
      expect(getComputedStyle(button).outlineStyle).toBe("solid")
      expect(getComputedStyle(button).outlineOffset).toBe("2px")
    })

    // «Guardar ou imprimir» holds the four buttons that were: the notes leave
    // the device only as a file the reader keeps, or on paper.
    it("saves a copy, and restores the file picked, from one menu", async () => {
      create(false, [
        { bookId: "mat", chapter: 5, verse: 3, color: "blue", updated: 1 },
      ])
      expect(host().querySelectorAll(".backup button")).toHaveLength(1)
      openMenu()[0].click()
      expect(backup.save).toHaveBeenCalled()

      const input = host().querySelector("input[type=file]") as HTMLInputElement
      const picked = new File(["{}"], "copia.json")
      Object.defineProperty(input, "files", { value: [picked] })
      input.dispatchEvent(new Event("change"))
      await fixture.whenStable()
      expect(backup.restore).toHaveBeenCalledWith(picked)
    })

    it("names the four items, and opens the file picker on «Restaurar uma cópia»", () => {
      create(false, [
        { bookId: "mat", chapter: 5, verse: 3, color: "blue", updated: 1 },
      ])
      const input = host().querySelector("input[type=file]") as HTMLInputElement
      const pick = vi.spyOn(input, "click").mockReturnValue(undefined)
      const items = openMenu()

      expect(
        items.map((i) =>
          i.querySelector(".mat-mdc-menu-item-text")?.textContent?.trim(),
        ),
      ).toEqual([
        "Guardar uma cópia",
        "Restaurar uma cópia",
        "Imprimir",
        "Guardar como texto",
      ])
      items[1].click()
      expect(pick).toHaveBeenCalled()
    })

    // With nothing shown to print or save as text, those two are disabled.
    it("disables printing and the text file while the filters leave nothing", () => {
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
      const search = host().querySelector(
        "input[type=search]",
      ) as HTMLInputElement
      search.value = "zzzz"
      search.dispatchEvent(new Event("input"))
      fixture.detectChanges()

      expect(openMenu().map((i) => i.disabled)).toEqual([
        false,
        false,
        true,
        true,
      ])
    })

    // Saved or printed at once, the notes came without the verses' text.
    it.each([true, false])(
      "keeps both for when the verses have loaded, or failed to: %s",
      async (loads) => {
        const reply = new Subject<unknown>()
        chapterReply = () => reply
        create(false, [
          {
            bookId: "mat",
            chapter: 5,
            verse: 3,
            color: "blue",
            updated: 1,
            colorCite: cite("Mateus 5,3", 3),
          },
        ])
        await fixture.whenStable()
        const items = openMenu()
        const disabled = () => items.map((i) => i.disabled)
        expect(disabled()).toEqual([false, false, true, true])

        if (loads) {
          reply.next({
            bookId: "mat",
            number: 5,
            verses: chapterVerses("mat", 5),
          })
        } else reply.error(new Error("offline"))
        await fixture.whenStable()
        fixture.detectChanges()
        expect(disabled()).toEqual([false, false, false, false])
        items[3].click()
        const text = backup.saveText.mock.lastCall?.[0]
        expect(text.includes("— Mateus 5,3: mat 5,3")).toBe(loads)
        expect(text.includes("© Difusora Bíblica")).toBe(loads)
      },
    )

    // The unsaved warning names «Guardar uma cópia»: a button for it is there.
    it("keeps a direct «Guardar uma cópia» in the warning", () => {
      create(false, [
        { bookId: "mat", chapter: 5, verse: 3, color: "blue", updated: 1 },
      ])
      unsaved.set(true)
      fixture.detectChanges()
      const direct = [...host().querySelectorAll(".warning button")].find((b) =>
        b.textContent?.includes("Guardar uma cópia"),
      ) as HTMLButtonElement
      direct.click()

      expect(backup.save).toHaveBeenCalled()
    })

    // Nothing to save or print: only restoring a copy is offered, plainly.
    it("offers only «Restaurar uma cópia», plain, while nothing is marked", () => {
      create(false)

      expect(host().textContent).not.toContain("Guardar ou imprimir")
      const buttons = [...host().querySelectorAll("main button")]
      expect(
        buttons.map((b) => b.textContent?.replace("upload", "").trim()),
      ).toEqual(["Restaurar uma cópia"])
      expect(buttons[0].closest(".empty-restore")).toBeTruthy()
    })

    it.each([false, true])(
      "saves a copy of the ribbons alone; in the apps: %s",
      (native) => {
        ribbons = true
        create(native)
        const save = native
          ? buttonNamed("Guardar uma cópia")
          : item("Guardar uma cópia")
        expect(save.disabled).toBe(false)
        save.click()
        expect(backup.save).toHaveBeenCalledOnce()
        if (!native) {
          expect(item("Imprimir").disabled).toBe(true)
        }
      },
    )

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

    // The reader's own words stand out: only a verse with a note under it is dimmed.
    it("dims the verse where the reader wrote a note, not the note", async () => {
      create(false, [
        {
          bookId: "mat",
          chapter: 5,
          verse: 9,
          color: "blue",
          updated: 1,
          note: { text: "Paz", cite: cite("Mateus 5,9", 9), updated: 2 },
        },
      ])
      await fixture.whenStable()
      fixture.detectChanges()

      const [noted, highlighted] = [...host().querySelectorAll("li")]
      const colorOf = (row: Element, selector: string) =>
        getComputedStyle(row.querySelector(selector) as Element).color
      // The text itself: styles.css colours spans, whatever their parent's.
      expect(colorOf(noted, ".verses .text")).not.toBe(colorOf(noted, ".note"))
      expect(colorOf(highlighted, ".verses .text")).toBe(
        colorOf(noted, ".note"),
      )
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
    // The verses carry the colour now: the name is for a screen reader.
    it("names the colour of a highlight for a screen reader only, and filters by it", () => {
      create(false, many())
      type("Mostrar", "blue", "change")

      expect(labels()).toEqual([
        "Sublinhado a azul: Mateus 2,2",
        "Sublinhado a azul: João 4,4",
      ])
    })

    it("filters by book", () => {
      create(false, many())
      type("Livro", "jhn", "change")

      expect(labels()).toEqual([
        "Nota: João 3,16",
        "Nota: João 1,1",
        "Sublinhado a amarelo: João 2,2",
        "Sublinhado a azul: João 4,4",
      ])
    })

    // «Mateus 5» kept Mateus 6 too, under a heading that said otherwise.
    it("tells chapters apart by a one-digit number", () => {
      create(false, many())
      type("Pesquisar", "Mateus 2")

      expect(labels()).toEqual(["Sublinhado a azul: Mateus 2,2"])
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
      item("Guardar como texto").click()

      expect(backup.saveText).toHaveBeenCalledWith(
        "As minhas notas\n\n2 notas\n\nSó: João, notas\n\nAmor\n— João 3,16\n\nPrincípio\n— João 1,1: jhn 1,1\n\nTexto bíblico: © Difusora Bíblica\n",
      )
    })

    it("prints", () => {
      create(false, many())
      const print = vi
        .spyOn(document.defaultView as Window, "print")
        .mockImplementation(() => {})
      item("Imprimir").click()

      expect(print).toHaveBeenCalled()
    })

    // In the dark theme the icons kept the light theme's brown, beside white
    // labels.
    it.each(["light", "dark"])(
      "draws the menu button's icon and label in one colour in the %s theme",
      (theme) => {
        const root = document.documentElement
        const label = "--mat-button-outlined-label-text-color"
        root.classList.toggle("dark-theme", theme === "dark")
        // As custom-theme.scss sets it, which specs don't load.
        root.style.setProperty(label, "#543d27")
        try {
          create(false, [
            { bookId: "mat", chapter: 5, verse: 3, color: "blue", updated: 1 },
          ])
          const trigger = buttonNamed("Guardar ou imprimir")
          const text = getComputedStyle(
            host().querySelector(".intro-text") as Element,
          ).color
          const colors = ["mat-icon", ".mdc-button__label"].map(
            (part) =>
              getComputedStyle(trigger.querySelector(part) as Element).color,
          )

          expect(colors[0]).toBe(colors[1])
          expect(colors[0]).not.toBe(text)
        } finally {
          root.classList.remove("dark-theme")
          root.style.removeProperty(label)
        }
      },
    )

    // «Imprimir» prints while the menu panel is still open, in the overlay.
    it("does not print the menu «Imprimir» was chosen from", async () => {
      create(false, many())
      const panel = openMenu()[0].closest(".mat-mdc-menu-panel") as HTMLElement
      expect(panel.checkVisibility()).toBe(true)
      // The print rules key on the page's element; the fixture's host is a div.
      const page = document.body.appendChild(document.createElement("my-notes"))
      try {
        await printMedia(true)
        expect(panel.checkVisibility()).toBe(false)
      } finally {
        page.remove()
        await printMedia(false)
      }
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
      // The website's row has the verses between, once the chapter is in.
      expect(kids).toEqual(
        native
          ? ["label", "title", "note"]
          : ["label", "verses", "title", "note"],
      )
    }
  })

  describe("the verses in a row, on the website", () => {
    const run = (verse: number, color: "blue" | "yellow" = "blue"): Mark => ({
      bookId: "mat",
      chapter: 5,
      verse,
      color,
      updated: verse,
      colorCite: cite(`Mateus 5,${verse}`, verse),
    })
    const note = (verse: number, updated = 50): Mark => ({
      bookId: "mat",
      chapter: 5,
      verse,
      note: { text: "Paz", cite: cite(`Mateus 5,${verse}`, verse), updated },
    })
    const rows = () => [...host().querySelectorAll("li")]
    const verses = (row: Element) => row.querySelector(".verses")
    const settle = async () => {
      await fixture.whenStable()
      fixture.detectChanges()
    }

    it("puts the reference first and the verses' text after it, in the reading font", async () => {
      create(false, [run(3)])
      await settle()

      const kids = [...host().querySelectorAll(".entry > span")]
      expect(kids.map((k) => k.className)).toEqual(["label", "verses"])
      expect(kids[0].textContent).toContain("Mateus 5,3")
      expect(verses(rows()[0])?.textContent).toBe("mat 5,3")
      expect(getComputedStyle(kids[1]).fontFamily).toContain("Literata")
      // Two lines at most.
      expect(
        getComputedStyle(kids[1]).getPropertyValue("-webkit-line-clamp"),
      ).toBe("2")
      // The reference is the strongest.
      expect(Number(getComputedStyle(kids[0]).fontWeight)).toBeGreaterThan(
        Number(getComputedStyle(kids[1]).fontWeight),
      )
    })

    it("spaces the verses as the reader chose", async () => {
      create(false, [run(3)])
      await settle()

      const spacing = widestSpacing(verses(rows()[0]) as Element)
      expect(spacing.leading).toBeCloseTo(1.5 * 1.3, 2)
      expect(spacing.tracking).toBeCloseTo(0.08, 2)
    })

    // As in the reader: the colour's tint and the underline of its style.
    it("paints a highlight's verses with its colour and underline style", async () => {
      create(false, [run(3, "blue")])
      await settle()
      const text = host().querySelector(".verses .text") as HTMLElement

      expect(host().querySelector(".verses")?.getAttribute("data-mark")).toBe(
        "blue",
      )
      expect(getComputedStyle(text).backgroundColor).not.toBe(
        "rgba(0, 0, 0, 0)",
      )
      expect(getComputedStyle(text).textDecorationLine).toBe("underline")
      expect(getComputedStyle(text).textDecorationStyle).toBe("dotted")
    })

    it("shows a note's verses unpainted", async () => {
      create(false, [note(9)])
      await settle()
      const text = host().querySelector(".verses .text") as HTMLElement

      expect(text.textContent).toBe("mat 5,9")
      expect(getComputedStyle(text).backgroundColor).toBe("rgba(0, 0, 0, 0)")
      expect(getComputedStyle(text).textDecorationLine).toBe("none")
    })

    // A range, and verses apart: each as the chapter has it.
    it("joins the verses of a run, by their stored numbers, not the printed label", async () => {
      create(false, [
        { ...run(2), colorCite: cite("Ester 4,2 (C 3)", 2) },
        { ...run(4), colorCite: cite("Ester 4,2 (C 3)", 2) },
      ])
      await settle()

      expect(verses(rows()[0])?.textContent).toBe("mat 5,2 mat 5,4")
    })

    it("names the colour for a screen reader only", async () => {
      create(false, [run(3, "yellow")])
      await settle()

      const kind = host().querySelector("li .visually-hidden")
      expect(kind?.textContent).toBe("Sublinhado a amarelo:")
      expect(host().querySelector(".kind")).toBeNull()
    })

    // Three runs in one chapter, a fourth in another: two requests.
    it("asks for each chapter once", async () => {
      create(false, [
        run(1),
        run(3),
        note(5),
        { ...run(1), chapter: 6, colorCite: cite("Mateus 6,1", 1) },
      ])
      await settle()

      expect(getChapter).toHaveBeenCalledTimes(2)
      expect(getChapter).toHaveBeenCalledWith("mat", 5)
      expect(getChapter).toHaveBeenCalledWith("mat", 6)
    })

    it(`asks for ${CHAPTERS_AT_ONCE} chapters at a time`, async () => {
      const pending = new Map<number, Subject<unknown>>()
      chapterReply = (_, chapter) => {
        const reply = new Subject<unknown>()
        pending.set(chapter, reply)
        return reply
      }
      const marks = [1, 2, 3, 4, 5, 6].map((chapter) => ({
        ...run(1),
        chapter,
        updated: chapter,
      }))
      create(false, marks)
      await settle()
      expect(getChapter).toHaveBeenCalledTimes(CHAPTERS_AT_ONCE)

      const [first] = [...pending.keys()]
      pending.get(first)?.next({ bookId: "mat", number: first, verses: [] })
      pending.get(first)?.complete()
      await settle()
      expect(getChapter).toHaveBeenCalledTimes(CHAPTERS_AT_ONCE + 1)
    })

    // Typing in the filters changes the rows, never what was asked.
    it("does not ask again as the filters change", async () => {
      const many = [1, 2, 3, 4, 5].map((chapter) => ({
        ...run(1),
        chapter,
        updated: chapter,
        colorCite: cite(`Mateus ${chapter},1`, 1),
      }))
      create(false, many)
      await settle()
      expect(getChapter).toHaveBeenCalledTimes(5)

      const search = host().querySelector(
        "input[type=search]",
      ) as HTMLInputElement
      for (const word of ["M", "Ma", "Mateus 2", "", "Mateus 3"]) {
        search.value = word
        search.dispatchEvent(new Event("input"))
        await settle()
      }

      expect(getChapter).toHaveBeenCalledTimes(5)
    })

    // Only the rows shown ask: what a filter hides waits until it shows.
    it("asks only for the rows shown", async () => {
      const many = [1, 2, 3, 4, 5].map((chapter) => ({
        ...run(1),
        chapter,
        updated: chapter,
        colorCite: cite(`Mateus ${chapter},1`, 1),
      }))
      create(false, many.slice(0, 5))
      await settle()
      getChapter.mockClear()
      const search = host().querySelector(
        "input[type=search]",
      ) as HTMLInputElement
      search.value = "Mateus 2"
      search.dispatchEvent(new Event("input"))
      all.set([
        ...many,
        {
          ...run(1),
          bookId: "jhn",
          chapter: 9,
          updated: 99,
          colorCite: cite("João 9,1", 1),
        },
      ])
      await settle()
      expect(getChapter).not.toHaveBeenCalled()

      search.value = ""
      search.dispatchEvent(new Event("input"))
      await settle()
      expect(getChapter).toHaveBeenCalledOnce()
      expect(getChapter).toHaveBeenCalledWith("jhn", 9)
    })

    it("shows no text, and no error, while a chapter loads", async () => {
      chapterReply = () => NEVER
      create(false, [run(3)])
      await settle()

      expect(rows()).toHaveLength(1)
      expect(verses(rows()[0])).toBeNull()
      expect(rows()[0].textContent).toContain("Mateus 5,3")
      expect(host().querySelector("[role=alert]")).toBeNull()
    })

    it("shows no text, and no error, when a chapter fails; the others still show", async () => {
      chapterReply = (bookId, chapter) =>
        chapter === 5
          ? throwError(() => new Error("offline"))
          : of({
              bookId,
              number: chapter,
              verses: chapterVerses(bookId, chapter),
            })
      create(false, [
        run(3),
        { ...run(1), chapter: 6, colorCite: cite("Mateus 6,1", 1) },
      ])
      await settle()

      const [failed, loaded] = rows()
      expect(verses(failed)).toBeNull()
      expect(failed.textContent).toContain("Mateus 5,3")
      expect(verses(loaded)?.textContent).toBe("mat 6,1")
      expect(host().querySelector("[role=alert]")).toBeNull()
    })

    // The apps' rows are as they were: no chapters asked for, no text.
    it("asks for nothing in the apps, and shows no text", async () => {
      create(true, [run(3), note(5)])
      await settle()

      expect(getChapter).not.toHaveBeenCalled()
      expect(host().querySelector(".verses")).toBeNull()
      expect(rows()).toHaveLength(2)
    })

    it("prints the verses whole, and whose text it is", async () => {
      create(false, [run(3)])
      await settle()
      try {
        await printMedia(true)
        const text = getComputedStyle(
          host().querySelector(".verses") as Element,
        )
        expect(text.display).toBe("block")
        expect(text.webkitLineClamp).toBe("none")
        const rights = host().querySelector(".print-rights") as Element
        expect(getComputedStyle(rights).display).toBe("block")
        expect(rights.textContent).toBe("Texto bíblico: © Difusora Bíblica")
      } finally {
        await printMedia(false)
      }
    })

    describe("a note and a highlight of one passage", () => {
      const pair = (): Mark[] => [
        { ...run(9), updated: 10, colorCite: cite("Mateus 5,9", 9) },
        note(9, 30),
      ]

      it("are one row, with the colour and the note, in the place of the newer", async () => {
        create(false, [run(1), ...pair(), run(2)])
        await settle()

        // Newest first: the note (30) leads, the pair's highlight (10) merges in.
        expect(rows()).toHaveLength(3)
        const [merged] = rows()
        expect(merged.querySelector(".swatch")).toBeTruthy()
        expect(merged.querySelector(".note-icon")).toBeTruthy()
        expect(merged.querySelector(".note")?.textContent).toBe("Paz")
        expect(merged.textContent).toContain("Sublinhado a azul:")
        expect(merged.textContent).toContain("Nota:")
        expect(verses(merged)?.getAttribute("data-mark")).toBe("blue")
      })

      it("keep their own entries for the counts, the filters and the text file", async () => {
        create(false, [...pair(), run(1), run(2), run(3)])
        await settle()

        expect(rows()).toHaveLength(4)
        expect(host().querySelector(".count")?.textContent).toBe(
          "1 nota e 4 sublinhados",
        )
        expect(fixture.componentInstance.shown()).toHaveLength(5)
        item("Guardar como texto").click()
        const text = backup.saveText.mock.calls[0][0] as string
        expect(text.match(/— Mateus 5,9/g)).toHaveLength(2)
      })

      it("show apart when a filter leaves out the other", async () => {
        create(false, [...pair(), run(1), run(2), run(3)])
        const kind = host().querySelector("select") as HTMLSelectElement
        kind.value = "notes"
        kind.dispatchEvent(new Event("change"))
        await settle()

        expect(rows()).toHaveLength(1)
        expect(rows()[0].querySelector(".swatch")).toBeNull()
        expect(verses(rows()[0])?.getAttribute("data-mark")).toBeNull()

        kind.value = "highlights"
        kind.dispatchEvent(new Event("change"))
        await settle()
        expect(rows()).toHaveLength(4)
        expect(host().querySelector(".note")).toBeNull()
      })

      it("stay apart for the same label in two books", async () => {
        create(false, [
          { ...run(9), colorCite: cite("Mateus 5,9", 9) },
          {
            bookId: "jhn",
            chapter: 5,
            verse: 9,
            note: { text: "Paz", cite: cite("Mateus 5,9", 9), updated: 30 },
          },
        ])
        await settle()

        expect(rows()).toHaveLength(2)
      })

      it("stay as two rows in the apps", () => {
        create(true, pair())

        expect(rows()).toHaveLength(2)
      })
    })
  })

  it("lists the notes as rows on a hairline on the website, boxes in the apps", () => {
    create(false, [
      { bookId: "mat", chapter: 5, verse: 3, color: "blue", updated: 1 },
    ])
    const row = host().querySelector(".group li a") as HTMLElement

    inLook({}, () => {
      expect(getComputedStyle(row).backgroundColor).toBe("rgba(0, 0, 0, 0)")
      expect(getComputedStyle(row).borderBottomWidth).toBe("1px")
      expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    })
    inLook({ native: true }, () => {
      expect(getComputedStyle(row).borderBottomWidth).toBe("0px")
    })
  })

  describe("the page's font", () => {
    it("is the app's interface font, as the body's", () => {
      create(false)
      const main = host().querySelector("main") as HTMLElement

      expect(getComputedStyle(main).fontFamily).toBe(
        getComputedStyle(document.body).fontFamily,
      )
      expect(getComputedStyle(main).fontFamily).toContain("Roboto")
    })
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
