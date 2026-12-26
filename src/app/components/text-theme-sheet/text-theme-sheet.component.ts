import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  HostListener,
  inject,
  type Signal,
} from "@angular/core"
import { toSignal } from "@angular/core/rxjs-interop"
import {
  MAT_BOTTOM_SHEET_DATA,
  MatBottomSheetRef,
} from "@angular/material/bottom-sheet"
import { MatButtonModule } from "@angular/material/button"
import { MatButtonToggleModule } from "@angular/material/button-toggle"
import { MatIconModule } from "@angular/material/icon"
import type { TextSize } from "../../directives/unified-gesture.directive"
import type { ReadingFont } from "../../services/preferences.service"
import { ReadingStyleService } from "../../services/reading-style.service"
import { TextAlignService } from "../../services/text-align.service"
import { type ThemeMode, ThemeService } from "../../services/theme.service"

/** Who each typeface is for: its name says nothing to most readers. */
const FONT_NOTES: Record<ReadingFont, string> = {
  literata: "Com serifas, como num livro impresso.",
  atkinson: "Letras fáceis de distinguir, pensada para a baixa visão.",
  opendyslexic: "Pensada para leitores com dislexia.",
}

/** What the reader menu hands the sheet: the page's own state and handlers. */
export interface TextThemeSheetData {
  /** The way of reading now, or null where the page has no choice of it. */
  viewMode: Signal<"scrolling" | "paged" | null>
  /** Whether the alignment is on offer. */
  alignment: boolean
  textSize: Signal<TextSize | null>
  /** The view mode only switches: the page's own handler. */
  toggleViewMode: () => void
  decreaseFontSize: () => void
  increaseFontSize: () => void
}

/**
 * «Texto e aparência»: every choice in view at once, applied as it is made, with
 * the sheet staying open so the text can be watched change behind it.
 */
@Component({
  selector: "text-theme-sheet",
  imports: [MatButtonModule, MatButtonToggleModule, MatIconModule],
  templateUrl: "./text-theme-sheet.component.html",
  styleUrl: "./text-theme-sheet.component.css",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TextThemeSheetComponent {
  protected readonly data = inject<TextThemeSheetData>(MAT_BOTTOM_SHEET_DATA)
  private readonly ref = inject(MatBottomSheetRef)
  private readonly theme = inject(ThemeService)
  private readonly textAlign = inject(TextAlignService)
  private readonly cdr = inject(ChangeDetectorRef)
  protected readonly style = inject(ReadingStyleService)
  protected readonly fontNote = computed(() => FONT_NOTES[this.style.font()])

  protected readonly mode = toSignal(this.theme.themeMode$, {
    initialValue: this.theme.currentMode,
  })

  protected setTheme(mode: ThemeMode): void {
    this.theme.setTheme(mode)
  }

  protected setView(mode: "scrolling" | "paged"): void {
    if (mode !== this.data.viewMode()) this.data.toggleViewMode()
  }

  protected get ragged(): boolean {
    return this.textAlign.ragged
  }

  protected setRagged(ragged: boolean): void {
    if (ragged !== this.textAlign.ragged) this.textAlign.toggle()
    this.cdr.markForCheck()
  }

  /** The default alignment follows the width (TextAlignService.ragged). */
  @HostListener("window:resize")
  protected onResize(): void {
    this.cdr.markForCheck()
  }

  protected get atMin(): boolean {
    const size = this.data.textSize()
    return !!size && size.percent <= size.min
  }

  protected get atMax(): boolean {
    const size = this.data.textSize()
    return !!size && size.percent >= size.max
  }

  protected close(): void {
    this.ref.dismiss()
  }
}
