import { Injectable } from "@angular/core"

/**
 * Whether a splash is up: the apps' own (NativeShellService) or the installed
 * website's (WebSplashService). What opens by itself, or is timed to be seen,
 * waits here for it to go.
 */
@Injectable({ providedIn: "root" })
export class SplashService {
  /** What waits for the splash to go; null while there is none. */
  private waiting: (() => void)[] | null = null

  get showing(): boolean {
    return this.waiting !== null
  }

  /** Runs at once when there is no splash. */
  whenGone(action: () => void): void {
    if (this.waiting) this.waiting.push(action)
    else action()
  }

  shown(): void {
    this.waiting ??= []
  }

  gone(): void {
    const waiting = this.waiting ?? []
    this.waiting = null
    for (const action of waiting) action()
  }
}
