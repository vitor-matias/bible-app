import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  linkedSignal,
} from "@angular/core"
import { MatIconButton } from "@angular/material/button"
import { MatIcon } from "@angular/material/icon"
import { Mais365Service, type PlanDay } from "../../services/mais365.service"
import {
  type ChapterEpisode,
  PodcastPlayerService,
} from "../../services/podcast-player.service"

/**
 * +365 playing on a page without the reader's player (search): what plays,
 * and a way to pause it.
 */
@Component({
  selector: "now-playing",
  imports: [MatIcon, MatIconButton],
  template: `
    @if (shown(); as current) {
    <div class="now-playing" role="group" aria-label="+365">
      <button type="button" mat-icon-button [attr.aria-label]="player.playing() ? 'Pausar o +365' : 'Ouvir o +365'"
        (click)="toggle()">
        <mat-icon class="filled">{{ player.playing() ? 'pause' : 'play_arrow' }}</mat-icon>
      </button>
      <span class="what">
        <span class="title">{{ current.title }}</span>
        <span class="context">{{ context() }}</span>
      </span>
    </div>
    }
  `,
  styles: `
    .now-playing {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 8px 0 16px;
      padding: 4px 16px 4px 4px;
      border-radius: 28px;
      background: color-mix(in srgb, var(--text-color) 8%, transparent);
    }
    /* The apps' bars cover the page's top: just under them, in the page's
       flow, so what follows starts below it (search.component.css). */
    :host-context(.native-chrome) .now-playing {
      /* A pill, as the reader's tucked card: not stretched across a tablet. */
      box-sizing: border-box;
      width: fit-content;
      max-width: min(480px, calc(100% - 32px));
      margin: calc(var(--app-chrome-top, 0px) + 8px) auto 0;
      background: color-mix(in srgb, var(--background-color) 85%, var(--text-color) 15%);
      box-shadow: 0 2px 8px rgb(0 0 0 / 20%);
    }
    .what {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .title,
    .context {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .context {
      font-size: 0.85em;
      opacity: 0.7;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NowPlayingComponent {
  protected readonly player = inject(PodcastPlayerService)
  private readonly plan = inject(Mais365Service)

  /**
   * Playing, or a day of the plan paused, or paused here (it stays, to be
   * resumed: review): not audio left behind after ✕, which clears it.
   */
  protected readonly shown = linkedSignal<
    {
      current: ChapterEpisode | null
      playing: boolean
      active: PlanDay | null
    },
    ChapterEpisode | null
  >({
    source: () => ({
      current: this.player.current(),
      playing: this.player.playing(),
      active: this.plan.active(),
    }),
    computation: ({ current, playing, active }, previous) =>
      current && (playing || active || previous?.value === current)
        ? current
        : null,
  })

  protected readonly context = computed(() => {
    const day = this.plan.active()
    // An introduction (Dia 6.5 in the data) is no «Dia».
    return day && Number.isInteger(day.day) ? `+365 · Dia ${day.day}` : "+365"
  })

  protected toggle(): void {
    if (this.plan.active()) this.plan.toggle()
    else {
      const current = this.player.current()
      if (current) this.player.toggle(current)
    }
  }
}
