import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  type TemplateRef,
  ViewChild,
} from "@angular/core"
import { takeUntilDestroyed } from "@angular/core/rxjs-interop"
import { MatBottomSheet } from "@angular/material/bottom-sheet"
import { MatButtonToggleModule } from "@angular/material/button-toggle"
import { MatSliderModule } from "@angular/material/slider"
import { BackButtonService } from "../../services/back-button.service"
import { NativeChromeService } from "../../services/native-chrome.service"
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
 * hard to land on). In a Material bottom sheet, as Android's (owner: not a
 * card over the player's card).
 * The players' speed buttons: `(click)="speed.open()"`.
 */
@Component({
  selector: "speed-menu",
  exportAs: "speedMenu",
  imports: [MatButtonToggleModule, MatSliderModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-template #sheet>
      <div class="speed-panel">
        <div class="speed-head">
          <h2 id="speed-title">Velocidade</h2>
          <strong aria-hidden="true">{{ title() }}</strong>
        </div>
        <!-- The speeds most listeners keep, a tap each (owner: B); the slider
             for anything between. Material's segmented choice. -->
        <mat-button-toggle-group class="speed-presets" aria-label="Velocidades habituais"
          hideSingleSelectionIndicator [value]="player.rate()" (change)="choose($event.value)">
          @for (preset of presets; track preset) {
          <mat-button-toggle class="speed-preset" [value]="preset">{{ title(preset) }}</mat-button-toggle>
          }
        </mat-button-toggle-group>
        <mat-slider [min]="min" [max]="max" [step]="step">
          <input matSliderThumb aria-label="Velocidade" [attr.aria-valuetext]="spoken()"
            [value]="player.rate()" (valueChange)="choose($event)">
        </mat-slider>
        <div class="speed-ends" aria-hidden="true">
          <span>{{ title(min) }}</span>
          <span>{{ title(max) }}</span>
        </div>
        <!-- What the player's skip buttons step by (owner's «Saltar»). -->
        <h3 class="speed-skip-title" id="skip-title">Saltar</h3>
        <mat-button-toggle-group class="speed-presets skip-by" aria-labelledby="skip-title"
          hideSingleSelectionIndicator [value]="player.skipBy()" (change)="player.chooseSkipBy($event.value)">
          <mat-button-toggle class="skip-option" value="time">15 s</mat-button-toggle>
          <mat-button-toggle class="skip-option" value="verse">Versículo</mat-button-toggle>
        </mat-button-toggle-group>
        <span class="visually-hidden" aria-live="polite">{{ changed() ? spoken() : "" }}</span>
      </div>
    </ng-template>
  `,
  styles: `
    .speed-panel {
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: min(100%, 560px);
      margin: 0 auto;
      padding: 8px 8px 16px;
    }

    .speed-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
    }

    .speed-head h2 {
      margin: 0;
      font: inherit;
      font-size: 1.375rem;
    }

    .speed-head strong {
      font-size: 1.375rem;
      font-weight: 400;
      font-variant-numeric: tabular-nums;
    }

    .speed-presets {
      display: flex;
      margin-top: 8px;
      border-radius: 999px;
    }

    .speed-preset,
    .skip-option {
      flex: 1;
      font-variant-numeric: tabular-nums;
    }

    .speed-skip-title {
      margin: 16px 0 0;
      font: inherit;
      font-size: 1.125rem;
    }

    mat-slider {
      margin: 4px 0 0;
    }

    .speed-ends {
      display: flex;
      justify-content: space-between;
      margin-top: -8px;
      font-size: 0.75rem;
      opacity: 0.7;
    }
  `,
})
export class SpeedMenuComponent {
  protected readonly player = inject(PodcastPlayerService)
  private readonly bottomSheet = inject(MatBottomSheet)
  private readonly backButton = inject(BackButtonService)
  private readonly nativeChrome = inject(NativeChromeService)
  @ViewChild("sheet", { static: true }) private sheet!: TemplateRef<unknown>

  protected readonly min = MIN_RATE
  protected readonly max = MAX_RATE
  protected readonly step = RATE_STEP
  /** The usual speeds, as podcast apps offer them. */
  protected readonly presets = SPEED_PRESETS
  /** Spoken once changed: on opening, a lone "1 vez" meant nothing. */
  protected readonly changed = signal(false)

  constructor() {
    // The apps' sheet's choice: what the web's would have set.
    if (!this.nativeChrome.enabled) return
    this.nativeChrome.actions$
      .pipe(takeUntilDestroyed())
      .subscribe((action) => {
        if (action.id === "podcast-rate") this.player.setRate(action.rate)
      })
  }

  /**
   * The sheet, from the player's speed button; Back closes it. In the apps,
   * their own sheet (owner: the native one there too).
   */
  open(): void {
    if (this.nativeChrome.enabled) {
      this.nativeChrome.showSpeed(this.player.rate())
      return
    }
    this.changed.set(false)
    const sheet = this.bottomSheet.open(this.sheet, {
      ariaLabel: "Velocidade",
      ariaModal: true,
    })
    this.backButton.closeOnBack(sheet)
  }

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
