import { DOCUMENT } from "@angular/common"
import { TestBed } from "@angular/core/testing"
import { Meta, Title } from "@angular/platform-browser"
import { createSpyObj, type SpyObj } from "../testing/spy-obj"
import { BookService } from "./book.service"
import {
  SEO_BASE_URL,
  SEO_BOOK_INDEX_NAME,
  SEO_BOOK_INDEX_PATH,
  SEO_DEFAULT_DESCRIPTION,
  SEO_HOME_TITLE,
  SEO_SITE_NAME,
  SeoService,
} from "./seo.service"

describe("SeoService", () => {
  let service: SeoService
  let title: Title
  let meta: Meta
  let doc: Document
  let bookServiceSpy: SpyObj<BookService>

  const genesis = {
    id: "GN",
    name: "Génesis",
    shortName: "Génesis",
    abrv: "Gn",
    chapterCount: 50,
  } as Book

  const aboutBook = {
    id: "about",
    name: "Sobre a Bíblia dos Capuchinhos",
    shortName: "Sobre a Bíblia",
    abrv: "Sobre",
    chapterCount: 1,
  } as Book

  function makeChapter(text: string): Chapter {
    return {
      bookId: "GN",
      number: 1,
      verses: [
        {
          bookId: "GN",
          chapterNumber: 1,
          number: 1,
          verseLabel: "1",
          text: [
            { type: "text", text },
            { type: "footnote", text: "nota ignorada", reference: "a" },
            { type: "references", text: "Jo 1,1" },
          ],
        },
      ],
    }
  }

  function getMetaContent(selector: string): string | undefined {
    return meta.getTag(selector)?.getAttribute("content") ?? undefined
  }

  function getCanonicalHref(): string | null | undefined {
    return doc.head.querySelector('link[rel="canonical"]')?.getAttribute("href")
  }

  beforeEach(() => {
    bookServiceSpy = createSpyObj("BookService", [
      "getUrlAbrv",
      "getChapterUrlSegment",
    ])
    bookServiceSpy.getUrlAbrv.mockReturnValue("gn")
    bookServiceSpy.getChapterUrlSegment.mockImplementation((chapter: number) =>
      chapter === 0 ? "intro" : chapter.toString(),
    )

    TestBed.configureTestingModule({
      providers: [{ provide: BookService, useValue: bookServiceSpy }],
    })

    service = TestBed.inject(SeoService)
    title = TestBed.inject(Title)
    meta = TestBed.inject(Meta)
    doc = TestBed.inject(DOCUMENT)
  })

  afterEach(() => {
    for (const link of Array.from(
      doc.head.querySelectorAll('link[rel="canonical"]'),
    )) {
      link.remove()
    }
    doc.getElementById("seo-breadcrumbs")?.remove()
    meta.removeTag('name="robots"')
    meta.removeTag('name="description"')
    meta.removeTag('property="og:title"')
    meta.removeTag('property="og:description"')
    meta.removeTag('property="og:url"')
    meta.removeTag('name="twitter:title"')
    meta.removeTag('name="twitter:description"')
  })

  it("should be created", () => {
    expect(service).toBeTruthy()
  })

  describe("updateForChapter", () => {
    it("sets title, canonical URL and og/twitter tags for a chapter", () => {
      service.updateForChapter(genesis, 3)

      expect(title.getTitle()).toBe(`Génesis 3 | ${SEO_SITE_NAME}`)
      expect(getCanonicalHref()).toBe(`${SEO_BASE_URL}/gn/3`)
      expect(getMetaContent('property="og:url"')).toBe(`${SEO_BASE_URL}/gn/3`)
      expect(getMetaContent('property="og:title"')).toBe(
        `Génesis 3 | ${SEO_SITE_NAME}`,
      )
      expect(getMetaContent('name="twitter:title"')).toBe(
        `Génesis 3 | ${SEO_SITE_NAME}`,
      )
      expect(bookServiceSpy.getUrlAbrv).toHaveBeenCalledWith(genesis)
    })

    it("labels the introduction chapter as Introdução at the /intro URL", () => {
      service.updateForChapter(genesis, 0)

      expect(title.getTitle()).toBe(`Génesis Introdução | ${SEO_SITE_NAME}`)
      expect(getCanonicalHref()).toBe(`${SEO_BASE_URL}/gn/intro`)
      expect(getMetaContent('property="og:url"')).toBe(
        `${SEO_BASE_URL}/gn/intro`,
      )
      expect(getMetaContent('name="description"')).toContain(
        "introdução a Génesis",
      )
      expect(getMetaContent('name="description"')).not.toContain("capítulo 0")
    })

    it("describes an introduction with its own prose and one book crumb", () => {
      const withIntro = {
        ...genesis,
        introduction: [
          { type: "introParagraph", text: "O Pentateuco abre a Bíblia." },
        ],
      } as Book

      service.updateForChapter(withIntro, 0)

      expect(getMetaContent('name="description"')).toContain(
        "O Pentateuco abre a Bíblia.",
      )
      expect(getMetaContent('name="description"')).not.toContain("capítulo 0")

      // The book crumb is the intro itself here, so it must not be repeated.
      const script = document.querySelector(
        'script[type="application/ld+json"]',
      )
      const items =
        JSON.parse(script?.textContent ?? "{}").itemListElement ?? []
      const urls = items.map((i: { item: string }) => i.item)
      expect(urls).toEqual([...new Set(urls)])
      expect(urls).toContain(`${SEO_BASE_URL}/gn/intro`)
    })

    it("builds the description from verse text, skipping footnotes and references", () => {
      service.updateForChapter(
        genesis,
        1,
        makeChapter("No princípio, Deus criou o céu e a terra."),
      )

      const description = getMetaContent('name="description"')
      expect(description).toBe(
        "Génesis 1: No princípio, Deus criou o céu e a terra.",
      )
      expect(description).not.toContain("nota ignorada")
      expect(description).not.toContain("Jo 1,1")
      expect(getMetaContent('property="og:description"')).toBe(description)
    })

    it("drops zero-width line markers and the space segment joins leave before punctuation", () => {
      const chapter = makeChapter("\u200B")
      chapter.verses?.[0].text.push(
        { type: "text", text: "Louvai o" },
        { type: "text", text: "Senhor" },
        { type: "text", text: ", todas as nações!" },
      )
      service.updateForChapter(genesis, 1, chapter)

      expect(getMetaContent('name="description"')).toBe(
        "Génesis 1: Louvai o Senhor, todas as nações!",
      )
    })

    it("truncates long descriptions at a word boundary with an ellipsis", () => {
      const longText = "palavra ".repeat(60)
      service.updateForChapter(genesis, 1, makeChapter(longText))

      const description = getMetaContent('name="description"') ?? ""
      expect(description.length).toBeLessThanOrEqual(159)
      expect(description.endsWith("…")).toBe(true)
      expect(description).not.toContain("  ")
    })

    it("falls back to a generic description when the chapter has no verses", () => {
      service.updateForChapter(genesis, 2)

      const description = getMetaContent('name="description"') ?? ""
      expect(description).toContain("Génesis")
      expect(description).toContain("2")
    })

    it("removes a previously set robots noindex tag", () => {
      service.updateForSearch()
      expect(getMetaContent('name="robots"')).toBe("noindex, follow")

      service.updateForChapter(genesis, 1)
      expect(meta.getTag('name="robots"')).toBeNull()
    })

    it("updates the existing canonical link instead of adding a second one", () => {
      service.updateForChapter(genesis, 1)
      service.updateForChapter(genesis, 2)

      expect(doc.head.querySelectorAll('link[rel="canonical"]').length).toBe(1)
      expect(getCanonicalHref()).toBe(`${SEO_BASE_URL}/gn/2`)
    })

    // Spelled out rather than interpolated: every other expectation here builds
    // its string from SEO_SITE_NAME/SEO_HOME_TITLE, so they would all still
    // pass if those names were changed by accident.
    it("titles the home page with the online-Bible keywords", () => {
      service.updateForChapter(aboutBook, 1)

      expect(title.getTitle()).toBe(
        "Bíblia Sagrada Online — Bíblia dos Capuchinhos",
      )
    })

    it("uses the site defaults for the about page", () => {
      service.updateForChapter(aboutBook, 1)

      expect(title.getTitle()).toBe(SEO_HOME_TITLE)
      expect(getMetaContent('name="description"')).toBe(SEO_DEFAULT_DESCRIPTION)
      expect(getCanonicalHref()).toBe(`${SEO_BASE_URL}/`)
    })
  })

  describe("breadcrumb JSON-LD", () => {
    function getBreadcrumbs(): {
      itemListElement: {
        position: number
        name: string
        item: string
      }[]
    } | null {
      const script = doc.getElementById("seo-breadcrumbs")
      return script?.textContent ? JSON.parse(script.textContent) : null
    }

    it("injects a Home → Book → Chapter BreadcrumbList for a chapter", () => {
      service.updateForChapter(genesis, 3)

      const breadcrumbs = getBreadcrumbs()
      expect(breadcrumbs).not.toBeNull()
      expect(breadcrumbs?.itemListElement.length).toBe(3)
      expect(breadcrumbs?.itemListElement[0].name).toBe(SEO_SITE_NAME)
      expect(breadcrumbs?.itemListElement[0].item).toBe(`${SEO_BASE_URL}/`)
      expect(breadcrumbs?.itemListElement[1].name).toBe("Génesis")
      expect(breadcrumbs?.itemListElement[1].item).toBe(`${SEO_BASE_URL}/gn/1`)
      expect(breadcrumbs?.itemListElement[2].name).toBe("Génesis 3")
      expect(breadcrumbs?.itemListElement[2].item).toBe(`${SEO_BASE_URL}/gn/3`)
      expect(breadcrumbs?.itemListElement[2].position).toBe(3)
    })

    // A standalone introduction has no chapters, and its body is empty until
    // loadGroupIntroBody() fills it. Keying the book crumb off the body alone
    // emitted /pentateuco/1 — a URL with no page — into the JSON-LD.
    it("points a standalone introduction's book crumb at /intro, not /1", () => {
      const standalone = {
        id: "pentateuco",
        name: "Introdução ao Pentateuco",
        shortName: "Introdução ao Pentateuco",
        abrv: "pentateuco",
        chapterCount: 0,
        introduction: [],
        introSlug: "pentateuco",
      } as unknown as Book
      bookServiceSpy.getUrlAbrv.mockReturnValue("pentateuco")

      service.updateForChapter(standalone, 0)

      const items = getBreadcrumbs()?.itemListElement ?? []
      expect(items.map((crumb) => crumb.item)).not.toContain(
        `${SEO_BASE_URL}/pentateuco/1`,
      )
      expect(items[items.length - 1].item).toBe(
        `${SEO_BASE_URL}/pentateuco/intro`,
      )
    })

    // Books sharing an introduction (1–2 Samuel…) carry `sharedIntroSlug` and
    // an empty body until /intro is visited, yet /1sm/intro is a real page.
    it("points a shared-introduction book's crumb at /intro from a chapter", () => {
      const samuel = {
        ...genesis,
        id: "1sa",
        shortName: "1 Samuel",
        introduction: [],
        sharedIntroSlug: "samuel",
      } as Book
      bookServiceSpy.getUrlAbrv.mockReturnValue("1sm")

      service.updateForChapter(samuel, 5)

      const items = getBreadcrumbs()?.itemListElement ?? []
      expect(items[1].item).toBe(`${SEO_BASE_URL}/1sm/intro`)
    })

    it("escapes < so a name cannot close the script element", () => {
      // The payload is baked into prerendered HTML: a name carrying
      // "</script>" would end the JSON-LD block and inject markup.
      service.updateForChapter(
        { ...genesis, shortName: "Génesis</script><img>" } as Book,
        3,
      )

      const raw = doc.getElementById("seo-breadcrumbs")?.textContent ?? ""
      expect(raw).not.toContain("</script>")
      expect(raw).toContain("\\u003c/script")
      // Still valid JSON-LD carrying the original name.
      expect(getBreadcrumbs()?.itemListElement[1].name).toBe(
        "Génesis</script><img>",
      )
    })

    it("replaces the breadcrumb script on navigation instead of stacking", () => {
      service.updateForChapter(genesis, 1)
      service.updateForChapter(genesis, 2)

      expect(doc.querySelectorAll("#seo-breadcrumbs").length).toBe(1)
      expect(getBreadcrumbs()?.itemListElement[2].item).toBe(
        `${SEO_BASE_URL}/gn/2`,
      )
    })

    it("removes the breadcrumb script on search and about pages", () => {
      service.updateForChapter(genesis, 1)
      service.updateForSearch()
      expect(doc.getElementById("seo-breadcrumbs")).toBeNull()

      service.updateForChapter(genesis, 1)
      service.updateForChapter(aboutBook, 1)
      expect(doc.getElementById("seo-breadcrumbs")).toBeNull()
    })
  })

  describe("updateForLanding", () => {
    it("gives /app its own canonical and link-preview address", () => {
      service.updateForAbout()
      service.updateForLanding()

      expect(title.getTitle()).toBe(
        `Aplicação para iPhone, iPad e Android | ${SEO_SITE_NAME}`,
      )
      expect(getCanonicalHref()).toBe(`${SEO_BASE_URL}/app`)
      expect(getMetaContent('property="og:url"')).toBe(`${SEO_BASE_URL}/app`)
    })
  })

  describe("updateForBookIndex", () => {
    it("sets an indexable head at the /livros canonical URL", () => {
      // Arrive from search so the noindex tag is actually there to be cleared,
      // rather than asserting the absence of a tag nothing ever set.
      service.updateForSearch()
      service.updateForBookIndex()

      expect(title.getTitle()).toBe(`${SEO_BOOK_INDEX_NAME} | ${SEO_SITE_NAME}`)
      expect(getCanonicalHref()).toBe(`${SEO_BASE_URL}${SEO_BOOK_INDEX_PATH}`)
      expect(meta.getTag('name="robots"')).toBeNull()
      expect(getMetaContent('property="og:url"')).toBe(
        `${SEO_BASE_URL}${SEO_BOOK_INDEX_PATH}`,
      )
    })

    // The hub sits between the home page and a book, so it needs crumbs of its
    // own rather than the chapter crumbs left over from the previous page.
    it("injects a Home → Livros BreadcrumbList", () => {
      service.updateForChapter(genesis, 3)
      service.updateForBookIndex()

      const script = doc.getElementById("seo-breadcrumbs")
      const breadcrumbs = script?.textContent
        ? (JSON.parse(script.textContent) as {
            itemListElement: {
              position: number
              name: string
              item: string
            }[]
          })
        : null
      expect(breadcrumbs?.itemListElement.length).toBe(2)
      expect(breadcrumbs?.itemListElement[1].name).toBe(SEO_BOOK_INDEX_NAME)
      expect(breadcrumbs?.itemListElement[1].item).toBe(
        `${SEO_BASE_URL}${SEO_BOOK_INDEX_PATH}`,
      )
    })
  })

  describe("updateForMyNotes", () => {
    // The reader's notes are theirs alone: nothing here should be indexed.
    it("keeps the page out of the index, at its own canonical URL", () => {
      service.updateForMyNotes()

      expect(title.getTitle()).toBe(
        `As minhas notas e marcas | ${SEO_SITE_NAME}`,
      )
      expect(getMetaContent('name="robots"')).toBe("noindex, follow")
      expect(getCanonicalHref()).toBe(`${SEO_BASE_URL}/minhas-notas`)
    })

    it("drops the crumbs of the chapter it came from", () => {
      service.updateForChapter(genesis, 1)
      expect(doc.getElementById("seo-breadcrumbs")).not.toBeNull()

      service.updateForMyNotes()

      expect(doc.getElementById("seo-breadcrumbs")).toBeNull()
    })
  })

  describe("updateForPastoralIndex", () => {
    it("titles the index, or a theme of it, under one canonical URL", () => {
      service.updateForPastoralIndex()
      expect(title.getTitle()).toBe(
        `Índice Bíblico-Pastoral | ${SEO_SITE_NAME}`,
      )

      service.updateForPastoralIndex("Amor")
      expect(title.getTitle()).toBe(
        `Amor — Índice Bíblico-Pastoral | ${SEO_SITE_NAME}`,
      )
      expect(getCanonicalHref()).toBe(`${SEO_BASE_URL}/indice`)
    })
  })

  describe("updateForSearch", () => {
    it("sets a noindex robots tag and the search canonical URL", () => {
      service.updateForSearch()

      expect(title.getTitle()).toBe(`Pesquisar | ${SEO_SITE_NAME}`)
      expect(getMetaContent('name="robots"')).toBe("noindex, follow")
      expect(getCanonicalHref()).toBe(`${SEO_BASE_URL}/search`)
    })
  })
})
