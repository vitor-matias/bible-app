import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  type OnDestroy,
  type OnInit,
} from "@angular/core"
import { takeUntilDestroyed } from "@angular/core/rxjs-interop"
import { MatButtonModule } from "@angular/material/button"
import { MatIconModule } from "@angular/material/icon"
import { MatToolbarModule } from "@angular/material/toolbar"
import { Meta, Title } from "@angular/platform-browser"
import { Router, RouterLink } from "@angular/router"
import { NativeChromeService } from "../../services/native-chrome.service"
import { OnboardingService } from "../../services/onboarding.service"
import { ThemeService } from "../../services/theme.service"

/** What a link to a book or chapter that does not exist lands on. */
@Component({
  selector: "not-found",
  imports: [RouterLink, MatToolbarModule, MatButtonModule, MatIconModule],
  template: `
    @if (!native) {
      <!-- The header of /livros and /notas: a lost reader has the way back and search. -->
      <div class="toolbar-wrapper">
        <mat-toolbar class="index-toolbar">
          <div class="content">
            <a mat-flat-button routerLink="/" aria-label="Voltar" class="button actionButton backButton">
              <mat-icon>arrow_back</mat-icon>
            </a>
            <span class="toolbar-title">Bíblia Sagrada</span>
            <a mat-flat-button routerLink="/search" aria-label="Pesquisar" class="button actionButton searchButton">
              <mat-icon>search</mat-icon>
            </a>
          </div>
        </mat-toolbar>
      </div>
    }
    <main class="not-found">
      <h1>Capítulo não encontrado</h1>
      <p>Este livro ou capítulo não existe. Escolha um na lista de livros.</p>
      <p><a routerLink="/livros">Livros da Bíblia</a> · <a routerLink="/">Início</a></p>
    </main>
  `,
  styles: `
    /* The toolbar is the one of book-index.component.css. */
    .toolbar-wrapper { position: sticky; top: 0; z-index: 2; }
    :host .index-toolbar {
      display: flex; justify-content: center; align-items: center; width: 100%;
      background-color: var(--cap-brown); overflow: hidden;
      padding: env(safe-area-inset-top, 0px) 0 0;
      height: calc(56px + env(safe-area-inset-top, 0px)); box-sizing: border-box;
    }
    .content {
      display: flex; align-items: center; justify-content: space-between;
      width: 100%; padding: 0 8px; box-sizing: border-box; height: 56px;
    }
    .toolbar-title {
      font-family: Roboto, sans-serif; font-size: 18px; font-weight: 500;
      color: antiquewhite; overflow: hidden; text-overflow: ellipsis;
      white-space: nowrap; min-width: 0;
    }
    .actionButton {
      min-width: 48px; height: 48px; padding: 0;
      --mat-button-filled-state-layer-color: antiquewhite;
    }
    .actionButton > .mat-icon {
      color: antiquewhite; margin-left: 0; margin-right: 0;
      width: 24px; height: 24px; font-size: 24px;
    }
    .actionButton:focus-visible { outline: 2px solid antiquewhite; outline-offset: -4px; }
    /* Beats --mat-button-filled-container-color, which styles.css sets to cap-brown. */
    .button:not([disabled]) { background-color: transparent; font-size: large; }
    .backButton { margin-right: 8px; }
    .searchButton { margin-left: 8px; }
    .not-found { max-width: 32em; margin: 0 auto; padding: 32px 16px; color: var(--text-color); }
    /* Under the apps' bars, which float over the page. */
    :host-context(.native-chrome) .not-found {
      padding-top: calc(24px + var(--native-chrome-top, env(safe-area-inset-top)));
    }
    a { color: inherit; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotFoundComponent implements OnInit, OnDestroy {
  private title = inject(Title)
  private meta = inject(Meta)
  private nativeChrome = inject(NativeChromeService)
  private themeService = inject(ThemeService)
  private router = inject(Router)
  private onboarding = inject(OnboardingService)
  private destroyRef = inject(DestroyRef)
  /** The apps draw the bars themselves. */
  protected readonly native = this.nativeChrome.enabled

  ngOnInit(): void {
    this.title.setTitle("Capítulo não encontrado | Bíblia Sagrada")
    this.meta.updateTag({ name: "robots", content: "noindex" })
    // A first visit to «/jo/999» was owed the toast beside a verse: no verse.
    this.onboarding.welcomeInstead()

    // Without bars the apps' status bar kept the web header's light icons,
    // white on this page's cream, and the page had no way back but Back.
    if (this.nativeChrome.enabled) {
      this.nativeChrome.show({
        mode: "page",
        themeMode: this.themeService.currentMode,
        title: "Bíblia Sagrada",
        search: true,
      })
      this.nativeChrome.actions$
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(({ id }) => {
          if (id === "back") void this.router.navigate(["/"])
          if (id === "search") void this.router.navigate(["/search"])
        })
    }
  }

  ngOnDestroy(): void {
    if (this.nativeChrome.enabled) this.nativeChrome.hide()
  }
}
