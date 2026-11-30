import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  ViewChild,
} from "@angular/core"
import { MatButton } from "@angular/material/button"
import { MatMenu, MatMenuModule } from "@angular/material/menu"
import { MatSliderModule } from "@angular/material/slider"
import {
  MAX_RATE,
  MIN_RATE,
  PodcastPlayerService,
  RATE_STEP,
  rateTitle,
} from "../../services/podcast-player.service"

/**
 * The +365 speed, on a slider from ½× to 2× a tenth at a time, with «Normal»
 * back to 1× (owner: one button that cycled the speeds was hard to land on).
 * A menu for the players' speed buttons: `[matMenuTriggerFor]="speed.menu"`.
 */
@Component({
  selector: "speed-menu",
  exportAs: "speedMenu",
  imports: [MatMenuModule, MatSliderModule, MatButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-menu class="speed-menu-panel" xPosition="before" yPosition="above">
      <!-- A click on the slider stays in the menu; Esc still closes it. -->
      <div class="speed-panel" (click)="$event.stopPropagation()" (keydown.tab)="$event.stopPropagation()">
        <div class="speed-head">
          <span>Velocidade</span>
          <strong aria-hidden="true">{{ title() }}</strong>
        </div>
        <mat-slider [min]="min" [max]="max" [step]="step" [showTickMarks]="true">
          <input matSliderThumb aria-label="Velocidade do +365" [attr.aria-valuetext]="spoken()"
            [value]="player.rate()" (valueChange)="choose($event)">
        </mat-slider>
        <div class="speed-ends" aria-hidden="true">
          <span>{{ title(min) }}</span>
          <span>{{ title(max) }}</span>
        </div>
        <button type="button" mat-button class="speed-normal" [disabled]="player.rate() === 1" (click)="choose(1)">
          Normal (1×)
        </button>
        <span class="visually-hidden" aria-live="polite">{{ changed() ? spoken() : "" }}</span>
      </div>
    </mat-menu>
  `,
  styles: `
    .speed-panel {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 240px;
      padding: 8px 16px 4px;
    }

    .speed-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      font-size: 0.875rem;
    }

    .speed-head strong {
      font-size: 1.25rem;
      font-variant-numeric: tabular-nums;
    }

    mat-slider {
      margin: 0;
    }

    .speed-ends {
      display: flex;
      justify-content: space-between;
      margin-top: -8px;
      font-size: 0.75rem;
      opacity: 0.7;
    }

    .speed-normal {
      align-self: center;
    }
  `,
})
export class SpeedMenuComponent {
  protected readonly player = inject(PodcastPlayerService)
  @ViewChild(MatMenu, { static: true }) menu!: MatMenu

  protected readonly min = MIN_RATE
  protected readonly max = MAX_RATE
  protected readonly step = RATE_STEP
  /** Spoken once changed: on opening, a lone "1 vez" meant nothing. */
  protected readonly changed = signal(false)

  protected title(rate = this.player.rate()): string {
    return rateTitle(rate)
  }

  protected readonly spoken = computed(() => {
    const rate = this.player.rate()
    return `${String(rate).replace(".", ",")} ${rate === 1 ? "vez" : "vezes"}`
  })

  protected choose(rate: number): void {
    this.player.setRate(rate)
    this.changed.set(true)
  }
}
