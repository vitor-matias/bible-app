import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  signal,
  ViewChild,
} from "@angular/core"
import { ComponentFixture, TestBed } from "@angular/core/testing"
import { AutoScrollService } from "../../services/auto-scroll.service"
import { KeepPlaceDirective } from "./keep-place.directive"

const VERSES = Array.from({ length: 30 }, (_, i) => i + 1)

@Component({
  // No scroll anchoring, as in WebKit: Chromium's would do part of the work.
  template: `
    <div
      #scroller
      style="height: 300px; overflow: auto; overflow-anchor: none; scroll-padding-top: 40px;"
    >
      <div #text [appKeepPlace]="enabled()" style="font: 20px/30px serif; width: 500px">
        @for (n of verses; track n) {
          <span class="verse"><sup>{{ n }}</sup>Verse {{ n }} opens here, and goes on for long enough to wrap onto more than one line at any of the widths used. </span>
        }
      </div>
    </div>
  `,
  imports: [KeepPlaceDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class HostComponent {
  readonly verses = VERSES
  readonly enabled = signal(true)
  @ViewChild("scroller", { static: true }) scroller!: ElementRef<HTMLElement>
  @ViewChild("text", { static: true }) text!: ElementRef<HTMLElement>
  @ViewChild(KeepPlaceDirective) keeper!: KeepPlaceDirective
}

const wait = (ms = 400) => new Promise((resolve) => setTimeout(resolve, ms))

describe("KeepPlaceDirective", () => {
  let fixture: ComponentFixture<HostComponent>
  let scroller: HTMLElement
  let text: HTMLElement

  beforeEach(async () => {
    fixture = TestBed.createComponent(HostComponent)
    fixture.detectChanges()
    scroller = fixture.componentInstance.scroller.nativeElement
    text = fixture.componentInstance.text.nativeElement
    await wait()
  })

  /** The first character of the top line, under the scroll padding. */
  function topWord(): Range {
    const box = text.getBoundingClientRect()
    const y = scroller.getBoundingClientRect().top + 40 + 12
    const caret = document.caretRangeFromPoint(box.left + 1, y) as Range
    const range = document.createRange()
    range.setStart(caret.startContainer, caret.startOffset)
    range.setEnd(caret.startContainer, caret.startOffset + 1)
    return range
  }

  /** How far the line holding `range` is below the view's top. */
  const fromTop = (range: Range) =>
    range.getBoundingClientRect().top -
    scroller.getBoundingClientRect().top -
    40

  /** Puts the first line of a verse `into` px above the view's top. */
  async function readAt(verse: number, into = 0): Promise<void> {
    const line = text.querySelectorAll("sup")[verse - 1].getBoundingClientRect()
    scroller.scrollTop +=
      line.top - scroller.getBoundingClientRect().top - 40 + into
    await wait()
  }

  async function resize(width: number): Promise<void> {
    text.style.width = `${width}px`
    await wait()
  }

  it("keeps the line at the top through another width", async () => {
    await readAt(14)
    const word = topWord()

    for (const width of [250, 700]) {
      await resize(width)
      expect(Math.abs(fromTop(word))).toBeLessThan(10)
    }
  })

  // A closed theme of the index: its lines overflow, unseen, under what follows.
  it("does not hold on to a hidden line", async () => {
    const closed = document.createElement("div")
    closed.style.cssText = "height:0;visibility:hidden"
    closed.textContent = "what a closed theme says, unseen ".repeat(60)
    text.querySelectorAll(".verse")[9].before(closed)
    await wait()
    await readAt(14)
    const word = topWord()

    await resize(250)

    expect(Math.abs(fromTop(word))).toBeLessThan(10)
  })

  it("comes back to exactly where it was when nothing was scrolled", async () => {
    await readAt(14, 7)
    const before = scroller.scrollTop

    await resize(250)
    await resize(500)

    expect(scroller.scrollTop).toBe(before)
  })

  it("comes back from a width where all the text fits", async () => {
    await readAt(14)
    const before = scroller.scrollTop

    await resize(6000)
    expect(scroller.scrollHeight).toBeLessThanOrEqual(scroller.clientHeight)
    await resize(500)

    expect(scroller.scrollTop).toBe(before)
  })

  it("keeps how far into a verse the reader was", async () => {
    // One verse taller than the view, read from its middle.
    const long = text.querySelectorAll(".verse")[19].lastChild as Text
    long.data = "and the reading goes on ".repeat(80)
    await readAt(20, 300)
    const word = topWord()
    expect(word.startContainer).toBe(long)

    await resize(250)

    expect(Math.abs(fromTop(word))).toBeLessThan(10)
  })

  it("notes a new place once the reader scrolls on", async () => {
    await readAt(14)
    await resize(250)
    await readAt(22)
    const word = topWord()

    await resize(500)

    expect(Math.abs(fromTop(word))).toBeLessThan(10)
  })

  it("stays at the very top", async () => {
    await readAt(14)
    scroller.scrollTop = 0
    await wait()

    await resize(250)

    expect(scroller.scrollTop).toBe(0)
  })

  it("stays at the very top when just back there", async () => {
    await readAt(14)
    scroller.scrollTop = 0
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)

    text.style.font = "30px/45px serif"
    fixture.componentInstance.keeper.restore()

    expect(scroller.scrollTop).toBe(0)
  })

  it("notes the place before a pinch, not in the middle of it", async () => {
    await readAt(8)
    // Scrolled on, and two fingers down before the next noting.
    scroller.scrollTop += 600
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    const word = topWord()
    const touches = [1, 2].map(
      (identifier) => new Touch({ identifier, target: text }),
    )
    text.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches }))
    text.style.font = "30px/45px serif"
    await wait()
    text.dispatchEvent(
      new TouchEvent("touchend", { bubbles: true, touches: [] }),
    )
    fixture.componentInstance.keeper.restore()

    expect(Math.abs(fromTop(word))).toBeLessThan(15)
  })

  it("tells of its own move before making it", async () => {
    await readAt(14)
    const before = scroller.scrollTop
    const told: number[] = []
    fixture.componentInstance.keeper.moves.subscribe(() =>
      told.push(scroller.scrollTop),
    )

    text.style.font = "30px/45px serif"
    fixture.componentInstance.keeper.restore()

    expect(told).toEqual([before])
    expect(scroller.scrollTop).not.toBe(before)
  })

  it("tells of the browser's moves all through a pinch", async () => {
    await readAt(14)
    let told = 0
    fixture.componentInstance.keeper.moves.subscribe(() => told++)
    const touches = [1, 2].map(
      (identifier) => new Touch({ identifier, target: text }),
    )
    text.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches }))
    // Before the page's own listeners hear of it.
    let first: number | undefined
    scroller.addEventListener("scroll", () => {
      first ??= told
    })

    scroller.scrollTop += 200
    await wait(100)

    expect(first).toBe(1)
    text.dispatchEvent(
      new TouchEvent("touchend", { bubbles: true, touches: [] }),
    )
  })

  it("leaves a change of height alone", async () => {
    await readAt(14)
    const before = scroller.scrollTop

    scroller.style.height = "150px"
    await wait()
    text.style.paddingBottom = "500px"
    await wait()

    expect(scroller.scrollTop).toBe(before)
  })

  it("follows a new text size when asked to", async () => {
    await readAt(14)
    const word = topWord()

    text.style.font = "30px/45px serif"
    fixture.componentInstance.keeper.restore()

    expect(Math.abs(fromTop(word))).toBeLessThan(15)
  })

  it("waits for the finger to lift", async () => {
    await readAt(14)
    const word = topWord()
    const touch = new Touch({ identifier: 1, target: text })
    text.dispatchEvent(
      new TouchEvent("touchstart", { bubbles: true, touches: [touch] }),
    )
    const before = scroller.scrollTop

    await resize(250)
    expect(scroller.scrollTop).toBe(before)

    text.dispatchEvent(
      new TouchEvent("touchend", { bubbles: true, touches: [] }),
    )
    expect(Math.abs(fromTop(word))).toBeLessThan(10)
  })

  it("leaves the page to the finger when the text settles late too", async () => {
    await readAt(14)
    await resize(400)
    const touch = new Touch({ identifier: 1, target: text })
    text.dispatchEvent(
      new TouchEvent("touchstart", { bubbles: true, touches: [touch] }),
    )
    const before = scroller.scrollTop

    text.style.width = "250px"
    await wait(50)
    // Only its height changes: a font swapped in, say.
    text.style.lineHeight = "40px"
    await wait()

    expect(scroller.scrollTop).toBe(before)
    text.dispatchEvent(
      new TouchEvent("touchend", { bubbles: true, touches: [] }),
    )
  })

  it("counts what was scrolled since the place was noted", async () => {
    await readAt(14)
    const line = text.querySelectorAll("sup")[14].getBoundingClientRect()
    scroller.scrollTop += line.top - scroller.getBoundingClientRect().top - 40
    const word = topWord()
    // The scroll is told, but the next noting is some way off.
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)

    text.style.font = "22px/33px serif"
    fixture.componentInstance.keeper.restore()

    expect(Math.abs(fromTop(word))).toBeLessThan(40)
  })

  it("stays near where a long flick ended, noted or not", async () => {
    await readAt(14)
    const sups = text.querySelectorAll("sup")
    const line = sups[21].getBoundingClientRect()
    scroller.scrollTop += line.top - scroller.getBoundingClientRect().top - 40
    const word = topWord()
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)

    text.style.font = "22px/33px serif"
    fixture.componentInstance.keeper.restore()

    // Not exact: the text between the two was laid out anew as well.
    const back = document.createRange()
    back.selectNode(sups[13])
    expect(Math.abs(fromTop(word))).toBeLessThan(120)
    expect(Math.abs(fromTop(back))).toBeGreaterThan(400)
  })

  it("doesn't count the browser's own anchoring as the reader's scroll", async () => {
    // As in Chromium, while a pinch lays the text out at every move.
    scroller.style.overflowAnchor = "auto"
    await readAt(14)
    const word = topWord()
    const before = scroller.scrollTop

    text.style.font = "24px/36px serif"
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    expect(scroller.scrollTop).toBeGreaterThan(before + 100)
    fixture.componentInstance.keeper.restore()

    expect(Math.abs(fromTop(word))).toBeLessThan(15)
  })

  it("tells auto-scroll the move was not the reader's", async () => {
    const resync = vi.spyOn(TestBed.inject(AutoScrollService), "resync")
    await readAt(14)

    await resize(250)

    expect(resync).toHaveBeenCalled()
  })

  it("notes the place anew after page view, wherever it lands", async () => {
    await readAt(14)
    await resize(250)
    const word = topWord()
    const landed = scroller.scrollTop
    fixture.componentInstance.enabled.set(false)
    fixture.detectChanges()
    scroller.scrollTop = landed + 100
    await wait()
    fixture.componentInstance.enabled.set(true)
    fixture.detectChanges()
    scroller.scrollTop = landed
    await wait()

    await resize(500)

    expect(Math.abs(fromTop(word))).toBeLessThan(10)
  })

  it("hears a finger lift from a verse taken away under it", async () => {
    await readAt(14)
    const verse = text.querySelector(".verse") as HTMLElement
    const touch = new Touch({ identifier: 1, target: verse })
    verse.dispatchEvent(
      new TouchEvent("touchstart", { bubbles: true, touches: [touch] }),
    )
    verse.remove()
    await readAt(20)
    const word = topWord()
    // Only the verse itself still hears of it.
    verse.dispatchEvent(
      new TouchEvent("touchend", { bubbles: true, touches: [] }),
    )

    await resize(250)

    expect(Math.abs(fromTop(word))).toBeLessThan(10)
  })

  it("does nothing in page view", async () => {
    fixture.componentInstance.enabled.set(false)
    fixture.detectChanges()
    await readAt(14)
    const before = scroller.scrollTop

    await resize(250)

    expect(scroller.scrollTop).toBe(before)
  })

  describe("on a page that scrolls itself", () => {
    @Component({
      template: `
        <div #text [appKeepPlace]="true" [pageScrolls]="pageScrolls()"
          style="font: 20px/30px serif; width: 500px; scroll-margin-top: 40px">
          @for (n of verses; track n) {
            <p>Verse {{ n }} opens here, and goes on for long enough to wrap onto more than one line at any of the widths used.</p>
          }
        </div>
      `,
      imports: [KeepPlaceDirective],
      changeDetection: ChangeDetectionStrategy.OnPush,
    })
    class PageComponent {
      readonly verses = VERSES
      readonly pageScrolls = signal(true)
      @ViewChild("text", { static: true }) text!: ElementRef<HTMLElement>
    }

    async function turned(pageScrolls: boolean): Promise<number> {
      fixture.nativeElement.remove()
      // As in WebKit.
      document.documentElement.style.overflowAnchor = "none"
      const page = TestBed.createComponent(PageComponent)
      page.componentInstance.pageScrolls.set(pageScrolls)
      page.detectChanges()
      const host = page.componentInstance.text.nativeElement
      const verse = host.querySelectorAll("p")[13]
      const top = () => verse.getBoundingClientRect().top - 40
      await wait()
      window.scrollBy({ top: top(), behavior: "instant" })
      await wait()

      host.style.width = "250px"
      await wait()
      const moved = Math.abs(top())
      window.scrollTo({ top: 0, behavior: "instant" })
      document.documentElement.style.overflowAnchor = ""
      return moved
    }

    it("keeps the line at the top, under what covers it", async () => {
      expect(await turned(true)).toBeLessThan(10)
    })

    it("leaves the page alone unless told it is what scrolls", async () => {
      expect(await turned(false)).toBeGreaterThan(100)
    })
  })
})
