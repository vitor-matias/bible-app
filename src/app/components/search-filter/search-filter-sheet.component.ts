import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from "@angular/core"
import {
  MAT_BOTTOM_SHEET_DATA,
  MatBottomSheetRef,
} from "@angular/material/bottom-sheet"
import type { SearchFilter } from "../../services/native-chrome.types"
import { chosenBooks, holds, toggled } from "./search-filter"

/** The website's book filter: ticks, then «Aplicar». Closing keeps the old. */
@Component({
  selector: "search-filter-sheet",
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2>Onde pesquisar</h2>
    @for (section of data.sections; track section.title) {
      <fieldset>
        <legend>{{ section.title }}</legend>
        @for (option of section.options; track option.value) {
          <label>
            <input
              type="checkbox"
              [value]="option.value"
              [checked]="holds(value(), option.value)"
              [indeterminate]="partly(option.value)"
              (change)="toggle(option.value)"
            />
            {{ option.label }}
          </label>
        }
      </fieldset>
    }
    <div class="actions">
      <button type="button" class="clear" (click)="value.set('')">
        Toda a Bíblia
      </button>
      <button type="button" class="apply" (click)="apply()">Aplicar</button>
    </div>
  `,
  styles: `
    h2 { margin: 16px 0 8px; font-size: 1.15em; }
    fieldset { border: 0; margin: 0 0 8px; padding: 0; }
    legend { font-weight: 600; padding: 8px 0 0; }
    label { display: flex; align-items: center; gap: 12px; min-height: 44px; }
    input { width: 20px; height: 20px; margin: 0; }
    .actions {
      position: sticky;
      bottom: -8px;
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 0;
      background: var(--mat-bottom-sheet-container-background-color, var(--background-color));
    }
    button {
      min-height: 44px;
      padding: 0 16px;
      border: 1px solid var(--control-border);
      border-radius: 8px;
      background: transparent;
      color: inherit;
      font: inherit;
    }
    .apply { font-weight: 700; }
  `,
})
export class SearchFilterSheetComponent {
  data = inject<SearchFilter>(MAT_BOTTOM_SHEET_DATA)
  private ref =
    inject<MatBottomSheetRef<SearchFilterSheetComponent, string>>(
      MatBottomSheetRef,
    )
  readonly value = signal(this.data.value)
  readonly holds = holds

  /** A block with some of its books chosen. */
  partly(option: string): boolean {
    const chosen = chosenBooks(this.value())
    return (
      !holds(this.value(), option) &&
      chosenBooks(option).some((book) => chosen.includes(book))
    )
  }

  toggle(option: string): void {
    this.value.set(toggled(this.value(), option))
  }

  apply(): void {
    this.ref.dismiss(this.value())
  }
}
