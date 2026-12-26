import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  effect,
  Injector,
  inject,
  untracked,
  ViewChild,
} from "@angular/core"
import { toSignal } from "@angular/core/rxjs-interop"
import { RouterModule } from "@angular/router"
import { ReadingTrailService } from "../../services/reading-trail.service"

/**
 * Where the reader is, and the way back through a session's reading.
 *
 * The last entry is always shown — in study mode it is the page's heading,
 * standing in for the toolbar's book/chapter chip. The steps before it appear
 * as they are made, and only then is there anything to clear.
 */
@Component({
  selector: "study-trail",
  standalone: true,
  imports: [RouterModule],
  templateUrl: "./study-trail.component.html",
  styleUrl: "./study-trail.component.css",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StudyTrailComponent {
  private readonly trail = inject(ReadingTrailService)
  readonly entries = toSignal(this.trail.entries$, { initialValue: [] })

  @ViewChild("list") private list?: ElementRef<HTMLElement>

  /** True once there is somewhere to go back to, not merely somewhere to be. */
  get hasTrail(): boolean {
    return this.entries().length > 1
  }

  constructor() {
    const injector = inject(Injector)
    effect(() => {
      this.entries()
      untracked(() => afterNextRender(() => this.followNewest(), { injector }))
    })
    // A narrower column, as a divider is dragged, cut the newest step off.
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement
    const destroyRef = inject(DestroyRef)
    afterNextRender(() => {
      const watch = new ResizeObserver(() => this.followNewest("auto"))
      watch.observe(host)
      destroyRef.onDestroy(() => watch.disconnect())
    })
  }

  /** Starts the trail again from where the reader is. */
  clear(): void {
    this.trail.restart()
  }

  /**
   * Keeps the newest step in view. The trail scrolls sideways rather than
   * wrapping, so a long one would otherwise sit showing where the reader has
   * been while the step they are actually on waits off the right edge. After
   * the render that draws it: a view hook is not run for a change that only
   * came by a signal.
   */
  private followNewest(
    behavior: ScrollBehavior = prefersReducedMotion() ? "auto" : "smooth",
  ): void {
    const list = this.list?.nativeElement
    // domino, the DOM the app is prerendered against, has no Element.scrollTo:
    // this runs there too, on a list nothing can be scrolling.
    if (!list || typeof list.scrollTo !== "function") return
    list.scrollTo({ left: list.scrollWidth, behavior })
  }
}

/** A reader who has asked for less motion gets the jump, not the glide. */
function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
}
