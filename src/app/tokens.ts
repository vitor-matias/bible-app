import { DOCUMENT } from "@angular/common"
import { InjectionToken, inject } from "@angular/core"
import { App } from "@capacitor/app"
import {
  type PluginListenerHandle,
  registerPlugin,
  SystemBars,
} from "@capacitor/core"
import { Haptics } from "@capacitor/haptics"
import { Network } from "@capacitor/network"
import { SplashScreen } from "@capacitor/splash-screen"
import { type StoreApps, storeApps } from "./config"
import type { NativeChromePlugin } from "./services/native-chrome.types"

function createNoopNgOnDestroyProxy<T extends object>(plugin: T): T {
  return new Proxy(plugin, {
    get(target, prop, receiver) {
      // Angular may try to call ngOnDestroy on injected values during teardown.
      // Capacitor plugins do not implement it, so expose a harmless noop.
      if (prop === "ngOnDestroy" && !(prop in target)) {
        return () => {}
      }
      return Reflect.get(target, prop, receiver)
    },
  })
}

export const APP_PLUGIN = new InjectionToken<typeof App>(
  "Capacitor App Plugin",
  {
    providedIn: "root",
    factory: () => createNoopNgOnDestroyProxy(App),
  },
)

export const NETWORK_PLUGIN = new InjectionToken<typeof Network>(
  "Capacitor Network Plugin",
  {
    providedIn: "root",
    factory: () => createNoopNgOnDestroyProxy(Network),
  },
)

export const HAPTICS_PLUGIN = new InjectionToken<typeof Haptics>(
  "Capacitor Haptics Plugin",
  {
    providedIn: "root",
    factory: () => createNoopNgOnDestroyProxy(Haptics),
  },
)

export const SPLASH_SCREEN_PLUGIN = new InjectionToken<typeof SplashScreen>(
  "Capacitor Splash Screen Plugin",
  {
    providedIn: "root",
    factory: () => createNoopNgOnDestroyProxy(SplashScreen),
  },
)

export const SYSTEM_BARS_PLUGIN = new InjectionToken<typeof SystemBars>(
  "Capacitor System Bars Plugin",
  {
    providedIn: "root",
    factory: () => createNoopNgOnDestroyProxy(SystemBars),
  },
)

/**
 * The iOS shell's native bars, defined in ios/App/App/NativeChrome.swift.
 * Registered once, at module load, as the @capacitor packages do: prerendering
 * creates an injector per page, and registering again warns every time.
 */
const NativeChrome = registerPlugin<NativeChromePlugin>("NativeChrome")

export const NATIVE_CHROME_PLUGIN = new InjectionToken<NativeChromePlugin>(
  "Native Chrome Plugin",
  {
    providedIn: "root",
    factory: () => createNoopNgOnDestroyProxy(NativeChrome),
  },
)

/** Whether that reading is what unblocked the apps, and the day's goal (0: a chapter). */
export interface AsceticReadResult {
  unlocked: boolean
  minutes: number
}

/** The prototype's app blocking: AsceticMode.swift, and AsceticModePlugin.kt on Android. */
export interface AsceticModePlugin {
  /** Seconds of reading to add to the day's, or a chapter read. */
  read(
    reading: { seconds: number } | { chapter: true },
  ): Promise<AsceticReadResult>
  /** The reader turned it on or off, in the app's own settings. */
  addListener(
    event: "toggle",
    listener: (event: { enabled: boolean }) => void,
  ): Promise<PluginListenerHandle>
  /** Whether a native sheet is over the text; footnotes are part of the reading. */
  covered(): Promise<{ covered: boolean }>
}

const AsceticMode = registerPlugin<AsceticModePlugin>("AsceticMode")

export const ASCETIC_MODE_PLUGIN = new InjectionToken<AsceticModePlugin>(
  "Ascetic Mode Plugin",
  {
    providedIn: "root",
    factory: () => createNoopNgOnDestroyProxy(AsceticMode),
  },
)

/** The store listings the website promotes; specs swap in their own. */
export const STORE_APPS = new InjectionToken<StoreApps>("Store apps", {
  providedIn: "root",
  factory: () => storeApps,
})

/**
 * The host the page is served from: "biblia.capuchinhos.org" (nginx), a
 * Vercel deployment, or the native apps' local origin. A token so that specs
 * can be on any of them.
 */
export const PAGE_HOSTNAME = new InjectionToken<string>("Page hostname", {
  providedIn: "root",
  factory: () => inject(DOCUMENT).location?.hostname ?? "",
})
