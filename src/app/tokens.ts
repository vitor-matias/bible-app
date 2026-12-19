import { DOCUMENT } from "@angular/common"
import { InjectionToken, inject } from "@angular/core"
import { App } from "@capacitor/app"
import { Capacitor, registerPlugin, SystemBars } from "@capacitor/core"
import { Haptics } from "@capacitor/haptics"
import { LocalNotifications } from "@capacitor/local-notifications"
import { Network } from "@capacitor/network"
import { SplashScreen } from "@capacitor/splash-screen"
import { type StoreApps, storeApps } from "./config"
import type { NativeAudioPlugin } from "./services/native-audio.types"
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

export const LOCAL_NOTIFICATIONS_PLUGIN = new InjectionToken<
  typeof LocalNotifications
>("Capacitor Local Notifications Plugin", {
  providedIn: "root",
  factory: () => createNoopNgOnDestroyProxy(LocalNotifications),
})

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

/**
 * The apps' own audio player (NativeAudio.swift, NativeAudioPlugin.kt): null
 * on the web, which plays through an audio element.
 */
/**
 * Whether the audio's lock (sticky: scrolling moves the audio), the player's
 * «Sincronizar», is offered. Hidden for the time being (owner, Dec 2026); its
 * specs turn it on.
 */
export const STICKY_AUDIO_SHOWN = new InjectionToken<boolean>(
  "Sticky audio shown",
  { providedIn: "root", factory: () => false },
)

export const NATIVE_AUDIO_PLUGIN = new InjectionToken<NativeAudioPlugin | null>(
  "Native Audio Plugin",
  {
    providedIn: "root",
    factory: () =>
      Capacitor.isNativePlatform()
        ? createNoopNgOnDestroyProxy(
            registerPlugin<NativeAudioPlugin>("NativeAudio"),
          )
        : null,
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
