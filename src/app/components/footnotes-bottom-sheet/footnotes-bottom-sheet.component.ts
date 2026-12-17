import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  inject,
} from "@angular/core"

import {
  MAT_BOTTOM_SHEET_DATA,
  MatBottomSheetRef,
} from "@angular/material/bottom-sheet"
import { AnalyticsService } from "../../services/analytics.service"
import { ToastService } from "../../services/toast.service"
import { FootnotesListComponent } from "./footnotes-list.component"

@Component({
  selector: "footnotes-bottom-sheet",
  standalone: true,
  imports: [FootnotesListComponent],
  template: `
    <footnotes-list
      [footnotes]="data.footnotes"
      [verse]="data.verse"
      (followed)="followReference()"
    />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FootnotesBottomSheetComponent {
  private bottomSheetRef =
    inject<MatBottomSheetRef<FootnotesBottomSheetComponent>>(MatBottomSheetRef)
  data = inject<{
    footnotes: _Footnote[]
    verse: Verse
  }>(MAT_BOTTOM_SHEET_DATA)
  private analyticsService = inject(AnalyticsService)
  private toast = inject(ToastService)

  constructor() {
    // Opened over a way back, which is still to be within reach.
    afterNextRender(() => this.toast.bringToFront())

    const data = this.data

    void this.analyticsService.track("footnotes_opened", {
      book: data.verse.bookId,
      chapter: data.verse.chapterNumber,
      verse: data.verse.number,
    })
  }

  close(): void {
    this.bottomSheetRef.dismiss()
  }

  /** The link navigates; this closes the sheet and offers the way back. */
  followReference(): void {
    this.close()
    this.toast.showReturn(this.data.verse)
  }
}
