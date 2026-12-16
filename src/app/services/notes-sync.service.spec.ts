import { signal } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { BehaviorSubject, Subject } from "rxjs"
import { BookService } from "./book.service"
import { MAX_NOTE, type Mark, MarksService } from "./marks.service"
import { NativeChromeService } from "./native-chrome.service"
import type { NativeChromeAction } from "./native-chrome.types"
import { NotesSyncService, SYNC_DEBOUNCE_MS } from "./notes-sync.service"
import { ToastService } from "./toast.service"

describe("NotesSyncService", () => {
  const now = Date.now()
  const blue: Mark = {
    bookId: "mat",
    chapter: 5,
    verse: 3,
    color: "blue",
    updated: now - 10,
  }
  let all: ReturnType<typeof signal<readonly Mark[]>>
  let actions: Subject<NativeChromeAction>
  let merge: ReturnType<typeof vi.fn>
  let syncMarks: ReturnType<typeof vi.fn>
  let show: ReturnType<typeof vi.fn>
  let books$: BehaviorSubject<Book[]>

  const start = (ios = true, loaded = true) => {
    books$ = new BehaviorSubject<Book[]>(loaded ? [{ id: "mat" } as Book] : [])
    all = signal<readonly Mark[]>([blue])
    actions = new Subject()
    merge = vi.fn().mockResolvedValue(0)
    syncMarks = vi.fn().mockResolvedValue(undefined)
    show = vi.fn()
    TestBed.configureTestingModule({
      providers: [
        { provide: MarksService, useValue: { all, merge } },
        {
          provide: NativeChromeService,
          useValue: { ios, actions$: actions, syncMarks },
        },
        { provide: ToastService, useValue: { show } },
        { provide: BookService, useValue: { books$ } },
      ],
    })
    TestBed.inject(NotesSyncService).init()
    TestBed.tick()
  }
  const wait = () => vi.advanceTimersByTimeAsync(SYNC_DEBOUNCE_MS)

  beforeEach(() => vi.useFakeTimers())

  // The page's ask for the cloud's marks is its first push.
  it("hands the marks over once at startup", async () => {
    start()
    expect(syncMarks).not.toHaveBeenCalled()
    await wait()

    expect(syncMarks).toHaveBeenCalledExactlyOnceWith([blue], true)
  })

  // Typing a note changes the marks per keystroke.
  it("sends a burst of changes once, after the debounce", async () => {
    start()
    await wait()
    actions.next({ id: "marks-cloud", marks: [] })
    await vi.advanceTimersByTimeAsync(0)
    syncMarks.mockClear()
    all.set([blue, { ...blue, verse: 4 }])
    TestBed.tick()
    await vi.advanceTimersByTimeAsync(SYNC_DEBOUNCE_MS - 1)
    all.set([blue, { ...blue, verse: 5 }])
    TestBed.tick()
    await vi.advanceTimersByTimeAsync(SYNC_DEBOUNCE_MS - 1)
    expect(syncMarks).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)

    expect(syncMarks).toHaveBeenCalledExactlyOnceWith(
      [blue, { ...blue, verse: 5 }],
      false,
    )
  })

  // Bad marks from iCloud must not reach the merge: a half mark can erase.
  it("merges only the cloud's valid marks of known books", async () => {
    start()
    const good = { ...blue, verse: 9 }
    actions.next({
      id: "marks-cloud",
      marks: [
        good,
        { ...blue, verse: 10, color: "pink" },
        { ...blue, bookId: "zzz" },
        "junk",
      ],
    })
    await vi.advanceTimersByTimeAsync(0)

    expect(merge).toHaveBeenCalledExactlyOnceWith([good])
  })

  it("ignores a cloud payload that is not a list", async () => {
    start()
    actions.next({ id: "marks-cloud", marks: "x" as never })
    await vi.advanceTimersByTimeAsync(0)

    expect(merge).not.toHaveBeenCalled()
  })

  // A merge that changed something changes the marks, and goes back out.
  it("sends the merged marks back when a merge changed something", async () => {
    start()
    await wait()
    syncMarks.mockClear()
    merge.mockImplementation(async () => {
      all.set([blue, { ...blue, verse: 9 }])
      return 1
    })
    actions.next({ id: "marks-cloud", marks: [{ ...blue, verse: 9 }] })
    await vi.advanceTimersByTimeAsync(0)
    TestBed.tick()
    await wait()

    expect(syncMarks).toHaveBeenCalledExactlyOnceWith(
      [blue, { ...blue, verse: 9 }],
      false,
    )
  })

  // Notes from before iCloud was on: the first push only asks, and what it
  // was given counted as sent, so they never left the phone.
  it("uploads the marks already here when the cloud lacks them", async () => {
    start()
    await wait()
    syncMarks.mockClear()
    actions.next({ id: "marks-cloud", marks: [] })
    await vi.advanceTimersByTimeAsync(0)
    expect(syncMarks).toHaveBeenCalledExactlyOnceWith([blue], false)

    // The cloud has them now: its next word sends nothing back.
    actions.next({ id: "marks-cloud", marks: [blue] })
    await wait()
    expect(syncMarks).toHaveBeenCalledTimes(1)
  })

  // The native side skipped a key another device changed, and the edit here
  // won the merge: nothing changed, and it was never sent again.
  it("sends an edit again when the cloud answers with an older one", async () => {
    start()
    await wait()
    const older = { ...blue, color: "yellow" as const, updated: now - 99 }
    actions.next({ id: "marks-cloud", marks: [blue] })
    await wait()
    syncMarks.mockClear()
    actions.next({ id: "marks-cloud", marks: [older] })
    await vi.advanceTimersByTimeAsync(0)

    expect(syncMarks).toHaveBeenCalledExactlyOnceWith([blue], false)
  })

  describe("a cloud record this page can't read whole", () => {
    const at = (verse: number, text: string, updated: number): Mark => ({
      bookId: "mat",
      chapter: 5,
      verse,
      note: {
        text,
        cite: { label: `Mateus 5,${verse}`, link: { verseStart: verse } },
        updated,
      },
    })
    /** The marks here, then the cloud's word; what goes back. */
    const answered = async (mine: Mark[], cloud: unknown[]) => {
      start()
      all.set(mine)
      TestBed.tick()
      await wait()
      syncMarks.mockClear()
      actions.next({ id: "marks-cloud", marks: cloud })
      await wait()
      return syncMarks.mock.calls.map(([marks]) => marks)
    }

    // The short copy went back over the whole note, the only one left.
    it("doesn't send a note cut to our length over the whole one", async () => {
      const long = at(3, "x".repeat(MAX_NOTE + 5), now - 10)
      const cut = at(3, "x".repeat(MAX_NOTE), now - 10)
      expect(await answered([cut, at(4, "Outra", now)], [long])).toEqual([
        [at(4, "Outra", now)],
      ])

      // Written again here, it is the newer one and goes.
      all.set([at(3, "Nova", now + 5), at(4, "Outra", now)])
      TestBed.tick()
      syncMarks.mockClear()
      await wait()
      expect(syncMarks.mock.calls[0][0]).toHaveLength(2)
    })

    // From a clock two days ahead: each device put its own back, for ever.
    it("doesn't send an older note over one dated too far ahead", async () => {
      const ahead = at(3, "Do futuro", now + 2 * 86_400_000)
      expect(await answered([at(3, "Minha", now - 10)], [ahead])).toEqual([])
    })

    // Held at its own time, no edit made here ever outranked it.
    it("sends a change made here over one dated too far ahead", async () => {
      const ahead = at(3, "Do futuro", now + 2 * 86_400_000)
      await answered([at(3, "Minha", now - 10)], [ahead])
      const edited = at(3, "Mudada", now + 5)
      all.set([edited])
      TestBed.tick()
      await wait()

      expect(syncMarks).toHaveBeenCalledExactlyOnceWith([edited], false)
    })

    // Dated by the later time, a colour changed here was never sent.
    it("dates a record with a note by the note's own time", async () => {
      const mine = at(3, "Nota", now - 20)
      await answered([mine], [{ ...mine, noteCleared: now - 5 }])
      const coloured = { ...mine, color: "blue" as const, updated: now }
      all.set([coloured])
      TestBed.tick()
      await wait()

      expect(syncMarks).toHaveBeenCalledExactlyOnceWith([coloured], false)
    })

    // Its time read as later than any: no edit of the verse ever went.
    describe("with a time it can't read", () => {
      const odd = {
        ...at(3, "De outra versão", 0),
        note: { text: "De outra versão", updated: "2030-01-01" },
      }
      const mine = at(3, "Minha", now - 10)
      const edited = at(3, "Mudada", now + 5)

      it("is left alone until the verse is changed here", async () => {
        expect(await answered([mine], [odd])).toEqual([])

        all.set([edited])
        TestBed.tick()
        await wait()
        expect(syncMarks).toHaveBeenCalledExactlyOnceWith([edited], false)
      })

      it("takes a change the cloud's next word came in before", async () => {
        await answered([mine], [odd])
        all.set([edited])
        actions.next({ id: "marks-cloud", marks: [odd] })
        TestBed.tick()
        await wait()
        expect(syncMarks).toHaveBeenCalledExactlyOnceWith([edited], false)
      })

      it("isn't fought over when it comes back", async () => {
        await answered([mine], [odd])
        all.set([edited])
        TestBed.tick()
        await wait()
        syncMarks.mockClear()
        actions.next({ id: "marks-cloud", marks: [odd] })
        await wait()
        expect(syncMarks.mock.calls.flatMap(([marks]) => marks)).toEqual([])
      })
    })

    it("leaves alone a record with a field it doesn't know", async () => {
      const newer = { ...blue, shape: "star" }
      expect(await answered([blue], [newer])).toEqual([])
    })
  })

  it("says so when the cloud's marks can't be merged, and waits for the next", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    start()
    await wait()
    syncMarks.mockClear()
    merge.mockRejectedValueOnce(new Error("quota"))
    actions.next({ id: "marks-cloud", marks: [] })
    await wait()
    expect(console.error).toHaveBeenCalledWith(
      "Failed to merge the iCloud marks",
    )
    expect(syncMarks).not.toHaveBeenCalled()

    actions.next({ id: "marks-cloud", marks: [] })
    await vi.advanceTimersByTimeAsync(0)
    expect(syncMarks).toHaveBeenCalledExactlyOnceWith([blue], false)
  })

  // Otherwise two devices would echo each other for ever.
  it("sends nothing when a merge changed nothing", async () => {
    start()
    await wait()
    syncMarks.mockClear()
    merge.mockImplementation(async () => {
      all.set([{ ...blue }]) // a new list with the same marks
      return 0
    })
    actions.next({ id: "marks-cloud", marks: [blue] })
    await vi.advanceTimersByTimeAsync(0)
    TestBed.tick()
    await wait()

    expect(syncMarks).not.toHaveBeenCalled()
  })

  it("warns once per run that iCloud is full", () => {
    start()
    actions.next({ id: "marks-cloud-full" })
    actions.next({ id: "marks-cloud-full" })

    expect(show).toHaveBeenCalledExactlyOnceWith(
      "O iCloud não tem espaço para todas as notas. Guarde uma cópia em «As minhas notas».",
    )
  })

  // Android has no syncMarks, and the website no iCloud.
  it("does nothing on Android or the website", async () => {
    start(false)
    actions.next({ id: "marks-cloud", marks: [blue] })
    actions.next({ id: "marks-cloud-full" })
    all.set([])
    TestBed.tick()
    await wait()

    expect(merge).not.toHaveBeenCalled()
    expect(syncMarks).not.toHaveBeenCalled()
    expect(show).not.toHaveBeenCalled()
  })

  // An edit in the moment before the cloud's reply was merged went out on
  // its own, without the books only the cloud had: the store took them as
  // emptied and removed them.
  it("holds later pushes until the cloud's reply is merged, then sends both", async () => {
    start()
    await wait()
    expect(syncMarks).toHaveBeenCalledTimes(1)

    const note: Mark = {
      bookId: "mat",
      chapter: 5,
      verse: 4,
      color: "yellow",
      updated: now,
    }
    all.set([blue, note])
    TestBed.tick()
    await wait()
    expect(syncMarks).toHaveBeenCalledTimes(1)

    actions.next({ id: "marks-cloud", marks: [] })
    await vi.advanceTimersByTimeAsync(0)
    expect(syncMarks).toHaveBeenCalledTimes(2)
    expect(syncMarks).toHaveBeenLastCalledWith([blue, note], false)
  })

  // On a first launch the books load late: every cloud mark was dropped as
  // an unknown book, and the push after took them out of iCloud.
  it("waits for the books before merging the cloud's marks", async () => {
    start(true, false)
    await wait()
    actions.next({ id: "marks-cloud", marks: [blue] })
    await vi.advanceTimersByTimeAsync(0)
    expect(merge).not.toHaveBeenCalled()
    expect(syncMarks).toHaveBeenCalledTimes(1)

    books$.next([{ id: "mat" } as Book])
    await vi.advanceTimersByTimeAsync(0)
    expect(merge).toHaveBeenCalledWith([blue])
  })

  // A first push that failed was retried as a write, before the cloud's
  // marks were ever merged.
  it("asks again, reading only, when the first push failed", async () => {
    start()
    syncMarks.mockRejectedValueOnce(new Error("bridge"))
    vi.spyOn(console, "error").mockImplementation(() => {})
    await wait()
    all.set([blue, { ...blue, verse: 7 }])
    TestBed.tick()
    await wait()

    expect(syncMarks).toHaveBeenCalledTimes(2)
    expect(syncMarks.mock.calls.map((c) => c[1])).toEqual([true, true])
  })
})
