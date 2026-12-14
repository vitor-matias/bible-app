import { ChangeDetectionStrategy, Component, inject } from "@angular/core"
import { MatButtonModule } from "@angular/material/button"
import { MatIconModule } from "@angular/material/icon"
import { NativeChromeService } from "../../services/native-chrome.service"
import { VerseSelectionService } from "../../services/verse-selection.service"

/**
 * The website's bar for the verses chosen in the text: how many, Copiar,
 * Partilhar and ✕. The apps show the same in their native bars
 * (ReaderChrome.selection).
 */
@Component({
  selector: "verse-selection-bar",
  imports: [MatButtonModule, MatIconModule],
  templateUrl: "./verse-selection-bar.component.html",
  styleUrls: ["./verse-selection-bar.component.css"],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VerseSelectionBarComponent {
  readonly selection = inject(VerseSelectionService)
  readonly native = inject(NativeChromeService).enabled
  readonly canShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function"
}
