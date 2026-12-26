import { isPlatformBrowser } from "@angular/common"
import {
  computed,
  DOCUMENT,
  Injectable,
  inject,
  PLATFORM_ID,
  signal,
} from "@angular/core"
import {
  PreferencesService,
  type ReadingFont,
  type TextSpacing,
} from "./preferences.service"

/** What each spacing does to the text: `leading` times the page's own line
 *  height, `tracking` in em between letters; words get 3.5 times that. */
const SPACINGS: Record<TextSpacing, { leading: number; tracking: number }> = {
  normal: { leading: 1, tracking: 0 },
  wide: { leading: 1.12, tracking: 0.04 },
  wider: { leading: 1.3, tracking: 0.08 },
}

const FONT_ACTION = "reading-font-"
const SPACING_ACTION = "text-spacing-"

/**
 * The typeface and the spacing of what is read. The typeface is a class on
 * <html> (`font-atkinson`, styles.css), the spacing two custom properties.
 */
@Injectable({ providedIn: "root" })
export class ReadingStyleService {
  private readonly root = inject(DOCUMENT).documentElement
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID))
  private readonly preferences = inject(PreferencesService)

  private readonly chosenFont = signal(this.preferences.getReadingFont())
  private readonly chosenSpacing = signal(this.preferences.getTextSpacing())
  readonly font = this.chosenFont.asReadonly()
  readonly spacing = this.chosenSpacing.asReadonly()
  /** The spacing's numbers, for the text the apps set themselves. */
  readonly metrics = computed(() => SPACINGS[this.chosenSpacing()])

  constructor() {
    this.apply()
  }

  setFont(font: ReadingFont): void {
    this.preferences.setReadingFont(font)
    this.chosenFont.set(font)
    this.apply()
  }

  setSpacing(spacing: TextSpacing): void {
    this.preferences.setTextSpacing(spacing)
    this.chosenSpacing.set(spacing)
    this.apply()
  }

  /** A choice made in the apps' own menus; false when the action is another's. */
  onNativeAction(id: string): boolean {
    if (id.startsWith(FONT_ACTION)) {
      this.setFont(id.slice(FONT_ACTION.length) as ReadingFont)
    } else if (id.startsWith(SPACING_ACTION)) {
      this.setSpacing(id.slice(SPACING_ACTION.length) as TextSpacing)
    } else {
      return false
    }
    return true
  }

  private apply(): void {
    if (!this.isBrowser) return
    const { classList, style } = this.root
    classList.toggle("font-atkinson", this.font() === "atkinson")
    classList.toggle("font-opendyslexic", this.font() === "opendyslexic")
    const { leading, tracking } = this.metrics()
    style.setProperty("--reading-leading", `${leading}`)
    style.setProperty("--reading-tracking", `${tracking}em`)
  }
}
