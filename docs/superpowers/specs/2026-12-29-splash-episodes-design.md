# Splash episodes for the native apps

Status: 29 Dec 2026, built, not merged. The owner asked for several biblical episodes around the logo,
picked at random at each launch, with light and dark versions, mostly from the Gospels. It
replaces the "Sunrise" splash approved earlier the same day.

## Behaviour

1. Every launch opens on the same picture, the app icon's landscape with the book at full size, for
   0.75 s. Then one episode, picked at random out of twenty, takes its place, without the book (the
   owner's choice, after trying the book inside the scenes at three sizes and places). The very
   first start shows the opening picture alone and leaves as soon as the page is ready.
   Any episode can appear on any day, but in its season half the launches pick from that season's:
   the Annunciation (1–23 December, 25 March), the Nativity (24 December to 6 January), the Magi
   (2–8 January), Paul (25 January), Gethsemane and the Crucifixion (Palm Sunday to Good Friday), the empty tomb,
   Emmaus and the breakfast on the shore (Easter to Pentecost).
2. **iPhone and iPad:** that opening picture is the launch screen, which has to be fixed, so every
   scene starts from it. **Android:** the system only allows an icon on one
   colour while the app starts, so it shows the logo on white, or on black in dark mode (the owner's
   choice, over the book on plain sky). The logo's frame then opens
   out into the opening picture in 0.25 s. The picture can't come sooner: the web view has to be made
   first, because Capacitor registers activity results that Android only takes before the app is visible.
3. **Leaving:** the splash fades (0.2 s) when the page has its text and its bars. It stays
   until the scene has been visible for 2.5 seconds, even if the page is ready sooner (the owner's
   choice, after one second was too short on their iPhone). Movements take 1.6 times what the
   drawings say (`PACE` in the build script). A scene must read by 0.45 s of its drawing's time.
   The welcome guide waits until it has gone.
   The sun, the moon and the still's disc never move (the owner's call); water, boats, animals, cloth
   and the star do. On any window shape the drawing is scaled until it reaches every edge.
4. **Slow or no network:** the page stops being waited for 1.5 s after the first navigation; 4 s in any case.
5. **Dark mode** follows the phone's setting, not the app's. **Reduced motion:** the
   opening picture, then the finished scene, still.

6. **Installed web app:** the same splash (`WebSplashService`), never in a browser tab. `index.html` holds
   the opening picture, shown by `display-mode: standalone`, so it is there from the first paint; Chrome's
   own screen (the icon on one colour) still comes before it. It follows the site's theme. Each launch
   fetches the scene for the next one and keeps it on the device, so a launch never waits for the
   network, and a season starts or ends one launch late. A reload shows the opening picture for a moment
   and no scene: CSS can't know it is a reload, and the page's inline script is pinned by the CSP.
   On an iPhone or iPad, iOS shows black and then, in light mode, white until the page paints. A tab
   there draws the opening picture for iOS to show instead of the white (`web-startup-image.ts`). iOS
   keeps the one it finds when the site is added to the home screen, so it is always the light one (the
   owner's choice), and only for icons added since. The black before it is iOS's own.
   The strip behind the clock follows the scene's sky, then the header: iOS reads its colour from an
   unpainted `<i>` at the top of the splash (`index.html` says what iOS asks of it).

## How it is built

- Drawings: `assets/splash/*.svg` and `palette.json` (light and dark for each colour), with their
  movement in `data-` attributes. Plain shapes only, so they stay small and can be animated.
- `npm run splash` turns them into `native-splash/scenes/*.json`, which both apps bundle; CI checks
  they match.
- `SplashView.swift` (Core Animation) and `SplashView.kt` (Canvas) each play that format. Adding or
  dropping an episode touches no app code.
- The Capacitor splash plugin is gone: it could only show a fixed picture, and on Android it stopped
  anything else from drawing. The web app calls `NativeChrome.hideSplash()` instead.

To see one scene: `-splashScene natal` as an iPhone launch argument, `--es splashScene natal` on
Android's launch intent.

## Measured before (29 Dec 2026)

- TCL tablet (Android 16, version 1.1.10), 11 cold starts: splash hides at 0.74–0.83 s, the activity
  can draw about 0.33 s after the tap. One recorded start then showed a blank page until 0.95 s
  after the splash.
- iPhone Air simulator, debug build: splash hides at about 1.1 s once warm.

## Not included

Sound, words in the pictures, a setting to turn it off, a splash in a browser tab.

## Checks before it is done

Lint, typecheck, tests and `ng build`; every scene in light and dark; cold starts on iPhone, iPad,
Duo, Android 12+ and Android 8–11; reduced motion; no network; Android's time to text no slower
than before on the same device.
