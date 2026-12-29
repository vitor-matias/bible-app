import { TextFieldModule } from "@angular/cdk/text-field"
import { NgTemplateOutlet } from "@angular/common"
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  effect,
  HostListener,
  inject,
  type OnDestroy,
  signal,
  untracked,
} from "@angular/core"
import {
  MAT_BOTTOM_SHEET_DATA,
  MatBottomSheetRef,
} from "@angular/material/bottom-sheet"
import { MatButtonModule } from "@angular/material/button"
import { MatIconModule } from "@angular/material/icon"
import { MAX_NOTE, NOTE_FULL } from "../../services/marks.service"
import { NativeChromeService } from "../../services/native-chrome.service"
import { PodcastPlayerService } from "../../services/podcast-player.service"
import { ToastService } from "../../services/toast.service"
import { FootnotesListComponent } from "../footnotes-bottom-sheet/footnotes-list.component"

/** What the note sheet edits, and how it saves. */
export interface NoteSheetData {
  /** The passage, e.g. "Mateus 5,3-4". */
  title: string
  text: string
  /** The note as stored now, for one another tab writes while the sheet is open. */
  stored?: () => string | undefined
  /** Saves the text; resolves to whether it is kept on this device. */
  save: (text: string) => Promise<boolean>
  /**
   * Deletes the note (Apagar nota), given the text as typed for its undo:
   * offered on a note that was there when the sheet opened. On a new one it
   * came up under the first letter typed; emptying the field drops that one.
   * Given "" as the sheet closes over a note whose text was erased.
   */
  remove?: (typed: string, failed?: () => void, unless?: number) => void
  /** When the stored note was last written. */
  version?: () => number | undefined
  /** Opened over more verses than it is saved with: saved as it closes. */
  unsaved?: boolean
  /** The verse's footnotes, in the same sheet (a tap on either symbol). */
  footnotes?: { footnotes: _Footnote[]; verse: Verse }
  /** Opened from the pencil: the note comes before the footnotes. */
  noteFirst?: boolean
  /** The verse's words: the sheet covers the text. */
  quote?: string
}

/** How long typing pauses before the note saves. */
export const NOTE_SAVE_MS = 600

const DELETED_ELSEWHERE =
  "Esta nota foi apagada noutro separador. Se escrever aqui, volta a ser guardada."

/**
 * The website's editor for the reader's own note on a verse or range: it
 * saves as it is typed and once more as it closes, however it closes, and
 * says where the note is kept. A failed save leaves the text in the field.
 */
@Component({
  selector: "note-sheet",
  imports: [
    MatButtonModule,
    MatIconModule,
    FootnotesListComponent,
    NgTemplateOutlet,
    TextFieldModule,
  ],
  template: `
    <div class="head">
      <h2 class="title" id="note-title">{{ data.title }}</h2>
      <button type="button" mat-icon-button aria-label="Fechar" (click)="close()">
        <mat-icon>close</mat-icon>
      </button>
    </div>
    @if (data.quote) {
    <p class="quote">{{ data.quote }}</p>
    }
    <!-- What was tapped comes first: the pencil's note, else the footnotes. In
         the DOM, not by CSS order, which Tab and screen readers don't follow. -->
    @if (data.footnotes && data.noteFirst) {
    <h3 class="part">Notas pessoais</h3>
    <ng-container *ngTemplateOutlet="note" />
    <h3 class="part">Notas de rodapé</h3>
    <ng-container *ngTemplateOutlet="footnotes" />
    } @else {
    <ng-container *ngTemplateOutlet="footnotes" />
    <ng-container *ngTemplateOutlet="note" />
    }
    <ng-template #footnotes>
      @if (data.footnotes; as notes) {
      <footnotes-list
        [footnotes]="notes.footnotes"
        [verse]="notes.verse"
        (followed)="followReference()"
      />
      }
    </ng-template>
    <ng-template #note>
      <!-- Above footnotes it grows to show the whole note, so far as leaves them in sight. -->
      <textarea
        class="field"
        aria-labelledby="note-title"
        placeholder="Escreva aqui a sua nota…"
        rows="6"
        [cdkTextareaAutosize]="!!data.noteFirst"
        [class.grows]="data.noteFirst"
        [attr.maxlength]="maxNote"
        [value]="text()"
        (input)="onInput($any($event.target).value)"
      ></textarea>
      <p class="status" role="status">{{ status() }}@if (text().length >= maxNote) { {{ full }}}</p>
      <div class="actions">
        @if (data.remove && data.text.trim()) {
        <button type="button" mat-stroked-button (click)="remove()">
          <mat-icon>delete</mat-icon>Apagar nota
        </button>
        }
      </div>
    </ng-template>
  `,
  styles: [
    `
      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 12px;
      }
      /* The Material theme's brown was lost on the dark sheet. */
      .head button {
        --mat-icon-button-icon-color: var(--text-color);
      }
      .title {
        margin: 0;
        font-size: 1.1rem;
      }
      /* Three lines at most: the field and the footnotes keep their room. */
      .quote {
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 3;
        overflow: hidden;
        margin: 0 0 12px;
        font-family: var(--font-reading);
        color: color-mix(in srgb, var(--text-color) 70%, transparent);
      }
      /* The two parts' names, when the note comes first. */
      .part {
        margin: 0 0 8px;
        font-size: 1rem;
      }
      .actions + .part {
        margin-top: 16px;
      }
      .field {
        box-sizing: border-box;
        width: 100%;
        min-height: 8em;
        padding: 10px;
        font: inherit;
        font-family: var(--font-reading);
        color: var(--text-color);
        background: var(--background-color);
        border: 1px solid var(--border-color);
        border-radius: 8px;
        resize: vertical;
      }
      /* CDK sizes it to the note; this stops it short of hiding the footnotes. */
      .field.grows {
        max-height: min(14em, 35dvh);
      }
      .field:focus-visible {
        outline: 2px solid var(--text-color);
        outline-offset: 1px;
      }
      .status {
        min-height: 1.4em;
        margin: 6px 0;
        font-size: 0.85rem;
        /* Not --text-secondary, the headings' red: it read as an error. */
        color: color-mix(in srgb, var(--text-color) 70%, transparent);
      }
      .actions {
        display: flex;
        justify-content: flex-start;
        gap: 8px;
      }
      /* Red, with the bin: as plain text it did not read as a button. */
      .actions button {
        --mat-button-outlined-label-text-color: var(--text-secondary);
        --mat-button-outlined-outline-color: var(--text-secondary);
        min-height: 44px;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NoteSheetComponent implements OnDestroy {
  readonly data = inject<NoteSheetData>(MAT_BOTTOM_SHEET_DATA)
  private readonly ref = inject(MatBottomSheetRef<NoteSheetComponent>)
  readonly maxNote = MAX_NOTE
  readonly full = NOTE_FULL
  private readonly toast = inject(ToastService)
  readonly text = signal(this.data.text)
  private readonly saved = inject(NativeChromeService).enabled
    ? "Nota guardada."
    : "Nota guardada neste navegador."
  // Where the note is kept (the backup advice) is on «As minhas notas».
  readonly status = signal("A nota guarda-se sozinha.")
  private timer?: ReturnType<typeof setTimeout>
  private dirty = !!this.data.unsaved
  private removed = false
  /** Emptied and erased by this sheet, which is still up: not another tab's. */
  private erasedHere = false
  /** The stored text a refused erase was for. */
  private refused?: string
  /** A retried erase leaves a note this new or newer. */
  private unless?: number
  private closed = false
  /** A reference in the footnotes was followed: +365 stays paused. */
  private followed = false
  /** Saves on their way: until they are in, the note stored is an older one. */
  private saving = 0

  constructor() {
    // Another tab wrote on this note: the field takes its text, or the next
    // save here would silently replace it. What is being typed here stays.
    // Deleted there, the text stays too, but not without a word: typing on
    // would bring the note back.
    let had = false
    effect(() => {
      const stored = this.data.stored?.()
      untracked(() => {
        // A refused erase gives way to what another tab has written since.
        if (this.refused !== undefined && stored !== this.refused) {
          this.refused = undefined
          this.unless = undefined
          if (stored) this.dirty = false
        }
        if (stored && !this.dirty && !this.saving) this.text.set(stored)
        // Back again (restored elsewhere): losing it next is not this sheet's.
        if (stored && !had) this.erasedHere = false
        const mine = this.removed || this.erasedHere || this.closed
        if (had && !stored && !mine) {
          this.status.set(DELETED_ELSEWHERE)
        } else if (stored && this.status() === DELETED_ELSEWHERE) {
          this.status.set(this.saved)
        }
        had = !!stored
      })
    })
    // Opened over a way back, which stays within reach for the footnotes'
    // references; a field alone has no use for it, and it would cover the field.
    if (this.data.footnotes) {
      afterNextRender(() => this.toast.bringToFront())
      // +365 pauses while the footnotes are read, as under their own sheet.
      const release = inject(PodcastPlayerService).hold()
      this.ref.afterDismissed().subscribe(() => release(!this.followed))
    }
    // However it closes (Concluído, a tap outside, Back): what was typed
    // last is saved.
    this.ref.afterDismissed().subscribe(() => {
      this.closed = true
      this.flush()
    })
  }

  /** The status went with the sheet: what it would say goes in a toast. */
  private sayIfClosed(message: string): void {
    if (this.closed) this.toast.show(message)
  }

  onInput(text: string): void {
    this.text.set(text)
    this.dirty = true
    this.erasedHere = false
    this.refused = undefined
    this.unless = undefined
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.onPause(), NOTE_SAVE_MS)
  }

  /** An erased note goes only as the sheet closes, with «Desfazer» (flush). */
  private onPause(): void {
    if (this.erased) this.status.set("Sem texto, a nota é apagada ao fechar.")
    else this.flush()
  }

  /** The field was emptied of a note that is stored. */
  private get erased(): boolean {
    return !this.text().trim() && !!this.data.stored?.()
  }

  /** The page going away (a closed tab, the app sent away): save now. */
  @HostListener("window:pagehide")
  flush(): void {
    clearTimeout(this.timer)
    if (!this.dirty || this.removed) return
    this.dirty = false
    if (this.erased && this.data.remove) {
      this.erasedHere = true
      const target = this.data.stored?.()
      const version = this.data.version?.()
      // Refused, it is still to be erased: again as the sheet closes.
      const failed = () => {
        if (!this.erasedHere || this.data.stored?.() !== target) return
        this.erasedHere = false
        this.dirty = true
        this.refused = target
        if (version !== undefined) this.unless ??= version + 1
      }
      if (this.unless === undefined) this.data.remove("", failed)
      else this.data.remove("", failed, this.unless)
      return
    }
    this.saving++
    this.data.save(this.text()).then(
      (kept) => {
        this.saving--
        if (!kept) this.sayIfClosed("A nota fica só até fechar a página")
        this.status.set(
          kept
            ? this.saved
            : "Este navegador não guarda notas: fica só até fechar a página.",
        )
      },
      () => {
        this.saving--
        this.sayIfClosed("Não foi possível guardar a nota")
        this.dirty = true
        this.status.set("Não foi possível guardar a nota. Tente outra vez.")
      },
    )
  }

  close(): void {
    this.ref.dismiss()
  }

  /** A reference in the footnotes was followed: the sheet goes, and the way back is offered. */
  followReference(): void {
    this.followed = true
    this.ref.dismiss()
    const verse = this.data.footnotes?.verse
    if (verse) this.toast.showReturn(verse)
  }

  remove(): void {
    this.removed = true
    clearTimeout(this.timer)
    this.data.remove?.(this.text())
    this.ref.dismiss()
  }

  ngOnDestroy(): void {
    this.flush()
  }
}
