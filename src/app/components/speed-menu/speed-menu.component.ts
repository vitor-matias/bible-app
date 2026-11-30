import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  ViewChild,
} from "@angular/core"
import { MatMenu, MatMenuModule } from "@angular/material/menu"
import { MatSliderModule } from "@angular/material/slider"
import {
  MAX_RATE,
  MIN_RATE,
  PodcastPlayerService,
  RATE_STEP,
  rateTitle,
  SPEED_PRESETS,
} from "../../services/podcast-player.service"

/**
 * The +365 speed: the usual ones a tap each, and a slider from ½× to 2× a
 * tenth at a time for the rest (owner: one button that cycled the speeds was
 * hard to land on).
 * A menu for the players' speed buttons: `[matMenuTriggerFor]="speed.menu"`.
 */
@Component({
  selector: "speed-menu",
  exportAs: "speedMenu",
  imports: [MatMenuModule, MatSliderModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-menu class="speed-menu-panel" xPosition="before" yPosition="above">
      <!-- A click on the slider stays in the menu; Esc still closes it. -->
      <div class="speed-panel" (click)="$event.stopPropagation()" (keydown.tab)="$event.stopPropagation()">
        <div class="speed-head">
          <span>Velocidade</span>
          <strong aria-hidden="true">{{ title() }}</strong>
        </div>
        <!-- The speeds most listeners keep, a tap each (owner: B); the slider
             for anything between. -->
        <div class="speed-presets" role="group" aria-label="Velocidades habituais">
          @for (preset of presets; track preset) {
          <button type="button" class="speed-preset" [class.on]="player.rate() === preset"
            [attr.aria-pressed]="player.rate() === preset" (click)="choose(preset)">{{ number(preset) }}</button>
          }
        </div>
        <mat-slider [min]="min" [max]="max" [step]="step">
          <input matSliderThumb aria-label="Velocidade do +365" [attr.aria-valuetext]="spoken()"
            [value]="player.rate()" (valueChange)="choose($event)">
        </mat-slider>
        <div class="speed-ends" aria-hidden="true">
          <span>{{ title(min) }}</span>
          <span>{{ title(max) }}</span>
        </div>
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

    .speed-presets {
      display: flex;
      gap: 6px;
      margin-top: 4px;
    }

    .speed-preset {
      flex: 1;
      min-height: 36px;
      border: 1px solid color-mix(in srgb, currentColor 30%, transparent);
      border-radius: 999px;
      background: none;
      color: inherit;
      font: inherit;
      font-size: 0.875rem;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
    }

    .speed-preset.on {
      border-color: currentColor;
      background: var(--text-color, currentColor);
      color: var(--mat-menu-container-color, var(--background-color, #fff));
    }

    .speed-preset:focus-visible {
      outline: 2px solid var(--text-color, currentColor);
      outline-offset: 2px;
    }
  `,
})
export class SpeedMenuComponent {
  protected readonly player = inject(PodcastPlayerService)
  @ViewChild(MatMenu, { static: true }) menu!: MatMenu

  protected readonly min = MIN_RATE
  protected readonly max = MAX_RATE
  protected readonly step = RATE_STEP
  /** The usual speeds, as podcast apps offer them. */
  protected readonly presets = SPEED_PRESETS
  /** Spoken once changed: on opening, a lone "1 vez" meant nothing. */
  protected readonly changed = signal(false)

  protected title(rate = this.player.rate()): string {
    return rateTitle(rate)
  }

  /** "1,2": a preset's number, the × left to the readout above. */
  protected number(rate: number): string {
    return rateTitle(rate).replace("×", "")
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
