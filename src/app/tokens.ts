import { DOCUMENT } from "@angular/common"
import { InjectionToken, inject } from "@angular/core"
import { App } from "@capacitor/app"
import { registerPlugin, SystemBars } from "@capacitor/core"
import { Haptics } from "@capacitor/haptics"
import { Network } from "@capacitor/network"
import { LiveUpdate } from "@capawesome/capacitor-live-update"
import liveUpdatePublicKey from "../../live-update-public.pem"
import { appConfig, type StoreApps, storeApps } from "./config"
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

export const SYSTEM_BARS_PLUGIN = new InjectionToken<typeof SystemBars>(
  "Capacitor System Bars Plugin",
  {
    providedIn: "root",
    factory: () => createNoopNgOnDestroyProxy(SystemBars),
  },
)

export const LIVE_UPDATE_PLUGIN = new InjectionToken<typeof LiveUpdate>(
  "Capawesome Live Update Plugin",
  {
    providedIn: "root",
    factory: () => createNoopNgOnDestroyProxy(LiveUpdate),
  },
)

/** Where live-update manifests are served; empty disables live updates. */
export const LIVE_UPDATE_BASE_URL = new InjectionToken<string>(
  "Live update base URL",
  {
    providedIn: "root",
    factory: () => appConfig.liveUpdateBaseUrl,
  },
)

/** PEM; the plugin has the same key from capacitor.config.ts. */
export const LIVE_UPDATE_PUBLIC_KEY = new InjectionToken<string>(
  "Live update public key",
  { providedIn: "root", factory: () => liveUpdatePublicKey },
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
