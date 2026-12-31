import { ChangeDetectionStrategy, Component, inject } from "@angular/core"
import { MatButtonModule } from "@angular/material/button"
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from "@angular/material/dialog"
import { MatIconModule } from "@angular/material/icon"
import { Capacitor } from "@capacitor/core"
import { FLAME } from "./streak-image"

/**
 * A verse for each run celebrated (owner: no made-up lines): the app's own
 * translation word for word, at most cut to its first or last clause.
 */
const VERSES: Record<number, [string, string]> = {
  3: [
    "A tua palavra é farol para os meus passos e luz para os meus caminhos.",
    "Sl 119 (118),105",
  ],
  7: [
    "Sete vezes por dia te louvo, por causa dos teus justos decretos.",
    "Sl 119 (118),164",
  ],
  14: [
    "É como a árvore plantada à beira da água corrente: dá fruto na estação própria…",
    "Sl 1,3",
  ],
  30: [
    "Nem só de pão vive o homem, mas de toda a palavra que sai da boca de Deus.",
    "Mt 4,4",
  ],
  50: [
    "Não nos ardia o coração, quando Ele nos falava pelo caminho e nos explicava as Escrituras?",
    "Lc 24,32",
  ],
  100: ["…conservam-na e dão fruto com a sua perseverança.", "Lc 8,15"],
  150: ["Tudo o que respira louve o Senhor! Aleluia!", "Sl 150,6"],
  200: [
    "Se permanecerdes fiéis à minha mensagem, sereis verdadeiramente meus discípulos…",
    "Jo 8,31",
  ],
  250: [
    "Não nos cansemos de fazer o bem; porque, a seu tempo colheremos, se não tivermos esmorecido.",
    "Gl 6,9",
  ],
  300: ["…aqueles que confiam no Senhor renovam as suas forças.", "Is 40,31"],
  365: [
    "Coroas o ano com os teus benefícios; por onde passas, brota a abundância.",
    "Sl 65 (64),12",
  ],
}
const ANY_RUN: [string, string] = [
  "…a palavra do nosso Deus permanece eternamente.",
  "Is 40,8",
]

/** A verse from within each of the plan's sections, as above. */
const SECTION_VERSES: Record<string, [string, string]> = {
  "Criação do Mundo": [
    "Deus, vendo toda a sua obra, considerou-a muito boa.",
    "Gn 1,31",
  ],
  Patriarcas: [
    "Estou contigo e proteger-te-ei para onde quer que vás…",
    "Gn 28,15",
  ],
  "Egipto e Êxodo": [
    "O Senhor combaterá por vós. E vós ficai tranquilos!",
    "Ex 14,14",
  ],
  Deserto: [
    "Escuta, Israel! O Senhor é nosso Deus; o Senhor é único!",
    "Dt 6,4",
  ],
  Juízes: [
    "…tem coragem; não tremas, porque o Senhor, teu Deus, estará contigo para onde quer que fores.",
    "Js 1,9",
  ],
  "Evangelho de São João": [
    "Tanto amou Deus o mundo, que lhe entregou o seu Filho Unigénito…",
    "Jo 3,16",
  ],
  Realeza: [
    "…o homem vê as aparências, mas o Senhor olha o coração.",
    "1 Sm 16,7",
  ],
  "Evangelho de São Marcos": [
    "Completou-se o tempo e o Reino de Deus está próximo: arrependei-vos e acreditai no Evangelho.",
    "Mc 1,15",
  ],
  "Reino Dividido": [
    "Depois do fogo, ouviu-se o murmúrio de uma brisa suave.",
    "1 Rs 19,12",
  ],
  "tempo do Exílio": [
    "Eu conheço bem os desígnios que tenho acerca de vós, desígnios de prosperidade e não de calamidade…",
    "Jr 29,11",
  ],
  "Evangelho de São Mateus": [
    "E sabei que Eu estarei sempre convosco até ao fim dos tempos.",
    "Mt 28,20",
  ],
  Regresso: ["…a alegria do Senhor é que é a vossa força.", "Ne 8,10"],
  "Revolução dos Macabeus": [
    "…a vitória no combate não depende do número, mas da força que vem do Céu.",
    "1 Mac 3,19",
  ],
  "Evangelho de São Lucas": ["…nada é impossível a Deus.", "Lc 1,37"],
}

/**
 * Where a fact about the number or the section's books serves the moment
 * better than a verse, it stands in the verse's place (owner: one or the
 * other, never both). Each is checked against the app's own text at the place
 * it names; one that can't be is left out, never guessed.
 */
const FACTS: Record<number, [string, string]> = {
  100: ["Abraão tinha cem anos quando Isaac nasceu.", "Gn 21,5"],
  300: [
    "Foi com trezentos homens que Gedeão enfrentou os madianitas.",
    "Jz 7,7",
  ],
}
const SECTION_FACTS: Record<string, [string, string]> = {
  Realeza: [
    "David reinou quarenta anos: sete em Hebron e trinta e três em Jerusalém.",
    "1 Rs 2,11",
  ],
  Regresso: [
    "Ciro, rei da Pérsia, mandou construir o templo do Senhor em Jerusalém.",
    "Esd 1,2-3",
  ],
  "Evangelho de São Lucas": [
    "O Evangelho de São Lucas e os Atos dos Apóstolos são dirigidos a Teófilo.",
    "Lc 1,3; At 1,1",
  ],
}

/** What is celebrated: days in a row, or a section of the plan finished. */
export type Milestone =
  | { days: number }
  /** `next`: the following section's introduction day, none after the last. */
  | { section: string; next?: number }

/** What a milestone says: a verse between its marks, or a fact, and where it is from. */
export type MilestoneWords = { text: string; source: string; fact: boolean }

export function milestoneWords(due: Milestone): MilestoneWords {
  const fact = "section" in due ? SECTION_FACTS[due.section] : FACTS[due.days]
  const [text, source] =
    fact ??
    ("section" in due ? SECTION_VERSES[due.section] : VERSES[due.days]) ??
    ANY_RUN
  return { text: fact ? text : `«${text}»`, source, fact: !!fact }
}

/**
 * A streak's milestone or a finished section, celebrated once, in the +365
 * page's own terms (its card's title and kicker, its lines, its main button):
 * the flame and the days in a row (or the section's name), a verse or a fact,
 * and a way to share them. Closes with "share" when asked to.
 */
@Component({
  selector: "streak-milestone",
  imports: [MatDialogModule, MatButtonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="milestone">
      <div class="body">
        @if (days) {
        <svg class="flame" viewBox="0 0 48 64" aria-hidden="true">
          <path [attr.d]="flame" fill="currentColor" fill-rule="evenodd" />
        </svg>
        <h2 mat-dialog-title><span class="count">{{ days }}</span> dias seguidos</h2>
        } @else {
        <p class="kicker">Período concluído</p>
        <h2 mat-dialog-title>{{ name }}</h2>
        }
        <hr />
        <p [class.fact]="words.fact">{{ text }}</p>
        <cite>{{ words.source }}</cite>
      </div>
      <div class="actions">
        <button type="button" mat-flat-button class="share" (click)="ref.close('share')">
          <mat-icon>{{ shareIcon }}</mat-icon> Partilhar
        </button>
        @if (next !== undefined) {
        <button type="button" mat-button class="next" (click)="ref.close('next')">Próximo período</button>
        }
        <button type="button" mat-button (click)="ref.close()">Continuar</button>
      </div>
    </div>
  `,
  styles: `
    /* In a dialog of its own, over the page: the page's colours aren't here
       (mais365.component.css, mais365.native.css). Between the native bars,
       as the reminder: the buttons stay, the rest scrolls. */
    .milestone {
      --accent: #543d27;
      --button: antiquewhite;
      --on-button: #543d27;
      --muted: color-mix(in srgb, currentColor 68%, transparent);
      --line: color-mix(in srgb, currentColor 14%, transparent);
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
      max-height: calc(
        100dvh - var(--native-chrome-top, 0px) -
          var(--native-chrome-bottom, var(--app-inset-bottom)) - 24px
      );
      padding: 28px 24px 16px;
      text-align: center;
      color: var(--text-color);
    }

    :host-context(.dark-theme) .milestone {
      --accent: antiquewhite;
    }

    :host-context(.platform-ios.native-chrome) .milestone {
      --accent: var(--text-color);
      --button: var(--text-color);
      --on-button: var(--background-color);
    }

    :host-context(.platform-android.native-chrome) .milestone {
      --accent: var(--android-primary);
      --button: var(--android-primary);
      --on-button: var(--android-on-primary);
      --muted: var(--android-on-surface-variant);
    }

    .body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
    }

    /* The page's flame, in its accent: it catches, then burns slowly from its base. */
    .flame {
      display: block;
      height: 3.5rem;
      margin: 0 auto 0.25rem;
      overflow: visible;
      color: var(--accent);
      transform-origin: 50% 100%;
      animation:
        kindle 700ms ease-out both,
        burn 2.4s ease-in-out 700ms infinite alternate;
    }

    @keyframes burn {
      from {
        transform: scaleY(0.95) skewX(1.5deg);
      }
      to {
        transform: scaleY(1.05) skewX(-1.5deg);
      }
    }

    @keyframes kindle {
      from {
        transform: scale(0.8);
        opacity: 0;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .flame {
        animation: none;
      }
    }

    /* The card's title: the reading face, bold. */
    .milestone h2 {
      margin: 0;
      padding: 0;
      font: 700 1.5rem/1.2 var(--font-reading);
      letter-spacing: 0;
      text-wrap: balance;
    }

    /* Material's strut, which sets its title's first baseline. */
    .milestone h2::before {
      display: none;
    }

    .count {
      display: block;
      font-size: 4rem;
      line-height: 1.1;
    }

    /* The card's kicker, as each platform has it. */
    .kicker {
      margin: 0 0 6px;
      font: inherit;
      font-size: 0.85rem;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--muted);
    }

    :host-context(.platform-ios.native-chrome) .kicker {
      font-size: 0.8125rem;
      font-weight: 600;
      letter-spacing: 0;
      text-transform: none;
    }

    :host-context(.platform-android.native-chrome) .kicker {
      font-size: 0.875rem;
      font-weight: 500;
      letter-spacing: 0.007em;
      text-transform: none;
    }

    hr {
      margin: 16px 0;
      border: 0;
      border-top: 1px solid var(--line);
    }

    p {
      margin: 0;
      font: 1.0625rem/1.5 var(--font-reading);
      text-wrap: balance;
    }

    /* The app's word, not Scripture's: the page's face, not the reading one. */
    p.fact {
      font-family: inherit;
    }

    cite {
      display: block;
      margin-top: 8px;
      font: inherit;
      font-size: 0.85rem;
      line-height: 1.4;
      color: var(--muted);
    }

    /* Stacked and full width, the main one first, as the apps' sheets have them. */
    .actions {
      display: flex;
      flex: none;
      flex-direction: column;
      gap: 4px;
      padding-top: 20px;
    }

    .actions button {
      flex: 1;
      min-height: 44px;
    }

    /* The card's main button, outlined as the page's are (not Android's). */
    .share {
      --mat-button-filled-container-color: var(--button);
      --mat-button-filled-label-text-color: var(--on-button);
      border: 1px solid color-mix(in srgb, var(--text-color) 35%, transparent);
    }

    :host-context(.platform-android.native-chrome) .share {
      border: 0;
    }

    /* A phone on its side: less air, the buttons side by side. */
    @media (max-height: 480px) {
      .milestone {
        padding-block: 16px 12px;
      }

      .flame {
        height: 2rem;
      }

      /* «50 dias seguidos», on one line. */
      .count {
        display: inline;
        font-size: inherit;
      }

      hr {
        margin: 8px 0;
      }

      .actions {
        flex-direction: row-reverse;
        padding-top: 12px;
      }
    }
  `,
})
export class StreakMilestoneComponent {
  protected readonly ref =
    inject<MatDialogRef<StreakMilestoneComponent, "share" | "next">>(
      MatDialogRef,
    )
  private readonly due = inject<Milestone>(MAT_DIALOG_DATA)
  protected readonly days = "days" in this.due ? this.due.days : null
  protected readonly name =
    "section" in this.due
      ? this.due.section.charAt(0).toUpperCase() + this.due.section.slice(1)
      : ""
  protected readonly next = "section" in this.due ? this.due.next : undefined
  protected readonly flame = FLAME
  protected readonly shareIcon =
    Capacitor.getPlatform() === "ios" ? "ios_share" : "share"
  protected readonly words = milestoneWords(this.due)
  /** No line break after a word's own hyphen («arrependei-/vos»): a word joiner, here only. */
  protected readonly text = this.words.text.replaceAll("-", "-\u2060")
}
