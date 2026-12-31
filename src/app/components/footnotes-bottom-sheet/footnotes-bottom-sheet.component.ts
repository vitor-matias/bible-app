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
import { PodcastPlayerService } from "../../services/podcast-player.service"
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
  /** One of its references was followed: +365 stays paused. */
  private followed = false

  constructor() {
    // Opened over a way back, which is still to be within reach.
    afterNextRender(() => this.toast.bringToFront())

    // +365 pauses while the note is read, and goes on once it is closed;
    // not after a reference was followed to another passage.
    const release = inject(PodcastPlayerService).hold()
    this.bottomSheetRef
      .afterDismissed()
      .subscribe(() => release(!this.followed))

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
    // Kept here: BackButtonService's dismiss passes no result along.
    this.followed = true
    this.close()
    this.toast.showReturn(this.data.verse)
  }
}
