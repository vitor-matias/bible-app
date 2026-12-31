# «Modo ascético»

Blocks the apps the reader picks, each day, until they read a chapter or for the minutes
they chose. Debug builds have it. **Store builds leave it out** until Apple and Google agree.

## How it works

- The page only reports reading (`ascetic-mode.service.ts`). Settings, state and blocking are native.
- **iOS:** `ios/App/AsceticMonitor/` is a Device Activity Monitor extension. iOS calls it when
  the phone is first used on a new day, and may as the mode is turned on, so it checks the
  reading before it blocks. App and extension share `AsceticState` in the app group
  `group.<app's bundle ID>`; only the app writes it. If the days can't be watched, a new
  day still blocks once the Bible is opened.
- **Android:** `android/app/src/ascetic/`. A foreground service looks at which apps are
  on screen. Known limit: a video already in picture-in-picture as a new day starts plays on,
  as Android doesn't report it. On Android 8 and 9, neither does the half of a split screen
  not in use: it is covered once touched.
  Nor is an app in a window of its own (Samsung's pop-up view and DeX, a tablet's desktop
  windows) sure to be covered: the blocking screen may open under or beside it, and is not
  shown again until the app is left and reopened. Not tried on a device.
- **Umami:** `ascetic_toggle` (`enabled`) and `ascetic_unlock` (`minutes`; 0 is a chapter).
  Never the apps chosen.

## Turning it on in the stores

Each store has its own GitHub repository variable; anything but `true` leaves it out.

| Store | Variable | Needs first |
| --- | --- | --- |
| App Store, TestFlight | `ASCETIC_IOS` | Apple's approval, both profiles, the privacy policy, the iPhone test |
| Google Play, APK | `ASCETIC_ANDROID` | Play's declaration, the privacy policy |

To build one locally: `ASCETIC_MODE=YES` on the `xcodebuild` command line, or
`./gradlew assembleRelease -PasceticMode=true`.

`sign-ipa.sh` signs the extension with its own profile (secret `IOS_ASCETIC_PROFILE_BASE64`)
and fails if either profile lacks Family Controls or the app group, or the extension's
doesn't list the signing certificate. This was rehearsed with
stand-in profiles only; the real ones come from the Account Holder.

## Still to test on a real iPhone

The simulator blocks nothing. With a Debug build:

1. Turn it on, pick an app: it gets blocked (**confirmed on an iPhone Air, December 2026**). Can the
   Bible itself be picked?
2. Read: the app opens again.
3. **The next morning, without opening the Bible: the app is blocked again.** Then read: it
   opens. This also proves that the app can lift what the extension blocked, which Apple's
   documentation doesn't say.
4. Turn it on after having read: nothing gets blocked that day.
5. Turn it off: everything opens, also the next day.

## Apple: message for Hermano

> Olá Hermano! A app vai ter uma opção nova, o «Modo ascético»: cada pessoa escolhe apps que a
> distraem, e elas ficam bloqueadas até fazer a leitura da Bíblia desse dia. Para isso, a Apple
> tem de dar uma autorização, e só tu a podes pedir. Pode demorar semanas.
>
> **Agora: fazer os dois pedidos**
>
> 1. Entra em https://developer.apple.com/account com a tua conta e vai a **Certificates,
>    Identifiers & Profiles** e depois a **Identifiers**.
> 2. Carrega em **+**, escolhe **App IDs**, depois **App**. Em *Description* escreve
>    `Biblia Modo ascetico`; em *Bundle ID* deixa **Explicit** e escreve
>    `org.capuchinhos.biblia.ascetic`. Carrega em **Continue** e **Register**.
> 3. Abre https://developer.apple.com/contact/request/family-controls-distribution e faz o
>    pedido para `org.capuchinhos.biblia`. Se pedir uma explicação, cola o texto em inglês abaixo.
> 4. Faz outro pedido igual para `org.capuchinhos.biblia.ascetic`. Se o formulário não deixar
>    escolher a app, basta um: diz-me.
>
> Não mexas em mais nada. A app publicada fica como está.
>
> **Depois de a Apple aprovar** (vê-se em *Capability Requests*): avisa-me antes de começar.
>
> 1. Em **Identifiers**, carrega em **+**, escolhe **App Groups** e regista
>    `group.org.capuchinhos.biblia`.
> 2. Em cada um dos dois identificadores, põe um visto em **Family Controls (Distribution)** e
>    em **App Groups** (escolhendo esse grupo), e carrega em **Save**.
> 3. Em **Profiles**, abre **Biblia Sagrada App Store**, carrega em **Edit**, **Generate** e **Download**.
> 4. Cria outro perfil: **+**, **App Store Connect**, `org.capuchinhos.biblia.ascetic`, o mesmo
>    certificado, nome `Biblia Modo ascetico App Store`. Descarrega-o.
> 5. Manda-me os dois ficheiros `.mobileprovision`. Não me mandes palavras-passe nem códigos.

The screens' names come from Apple's documentation and earlier requests, not from this form,
which only the Account Holder can open. The explanation, in English:

> Bíblia Sagrada is the free Bible app of the Portuguese Capuchin friars. "Modo ascético"
> (Ascetic mode) is an optional setting that helps adults keep a daily reading habit. The user
> authorises Screen Time for themselves (individual authorisation, not parental control) and
> picks distracting apps with Apple's FamilyActivityPicker. Those apps are shielded with
> ManagedSettings until the user has read a chapter, or for the number of minutes they chose,
> that day. A Device Activity Monitor extension applies the shield again on each new day. The
> user can turn it off at any time. The selection stays on the device as opaque tokens; we
> never learn which apps were chosen, and there are no ads, purchases or accounts.

When the profiles arrive: update `IOS_PROFILE_BASE64`, add `IOS_ASCETIC_PROFILE_BASE64`, do one
TestFlight build with `ASCETIC_IOS` at `true`. No release between Hermano's changes and the
new secrets: the current profile stops being valid.

## Google Play: foreground service declaration

Play Console ▸ Monitor and improve ▸ App content. It asks, for each service type, for a
description, the effect of an interruption, a video and a use case. Type: **special use**.

- **What it does:** The user turns on "Modo ascético" and picks apps to block until they have
  done their daily Bible reading. While it is on, the service checks which app is in front and
  covers a blocked one with a screen that says how much is left to read. A notification shows
  while it runs, if the user allows it as they turn the mode on; blocking doesn't depend on it.
- **If deferred or interrupted:** Blocked apps would open freely, so the feature the user turned
  on would not work. It has to react the moment an app is opened, which WorkManager can't do.
- **How the user stops it:** With the same switch, at any time.
- **Video to record:** Mais opções ▸ Modo ascético ▸ turn on ▸ accept the usage access
  explanation ▸ give the permissions ▸ pick an app ▸ open it (blocked) ▸ read ▸ open it again ▸ turn off.

What Google's pages say, read on 27 December 2026:

- Data from these permissions is personal and sensitive: explain it before asking, and use it
  only for what was accepted. The app does this in a dialog before usage access.
- The list of installed apps may never be used for analytics or advertising. It isn't sent.
- The app asks to see only apps with an icon (`<queries>`), not `QUERY_ALL_PACKAGES`.
- They don't name usage access. The User Data policy (answer 10144311) was not read: read
  it, and the Data safety form's questions, before declaring.
- A service may run "only for as long as necessary". Ours also runs once the day's reading is
  done, to be there the next day. A reviewer could object.

Sources: [foreground services](https://support.google.com/googleplay/android-developer/answer/13392821),
[sensitive permissions](https://support.google.com/googleplay/android-developer/answer/16558241),
[package visibility](https://support.google.com/googleplay/android-developer/answer/10158779),
[Family Controls request](https://developer.apple.com/documentation/familycontrols/requesting-the-family-controls-entitlement).

## Privacy policy: text to add

The policy at capuchinhos.org/politica-de-privacidade is the website's, from 2019, and says
nothing of the app. To add, once the Province agrees:

> **Aplicação Bíblia Sagrada: Modo ascético**
>
> O Modo ascético é opcional e está desligado até o utilizador o ativar. Bloqueia as aplicações
> escolhidas pelo utilizador até este fazer a leitura da Bíblia desse dia.
>
> No iPhone e no iPad, usa a autorização de Tempo de ecrã da Apple, e a aplicação não fica a saber
> que aplicações foram escolhidas. No Android, usa o acesso à utilização para saber que aplicação
> está aberta e a permissão de mostrar sobre outras aplicações para a tapar. A lista das
> aplicações escolhidas e o tempo de leitura do dia ficam guardados no dispositivo. As aplicações
> abertas não são registadas. Nenhum destes dados é enviado.
>
> Para fins estatísticos, e sem identificar o utilizador, é registado quando o modo é ligado ou
> desligado e quando a leitura do dia é concluída, com o objetivo escolhido (um capítulo ou os
> minutos). Nunca são registadas as aplicações bloqueadas.
>
> O utilizador pode desligar o modo na aplicação e retirar as permissões nas definições do
> dispositivo, a qualquer momento.
