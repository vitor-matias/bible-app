import UIKit
import Capacitor

// The iOS app draws its bars natively so they get the system material: Liquid
// Glass on iOS 26 and later, the classic translucent bars before that. The web
// app stays the source of truth: it sends what the bars show through
// `NativeChrome.setState` (native-chrome.service.ts) and handles the taps,
// which arrive as `action` events. ChromeViewController lays the bars out.

final class MainViewController: CAPBridgeViewController {
    let chromePlugin = NativeChromePlugin()

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(chromePlugin)
        bridge?.registerPluginInstance(NativeAudioPlugin())
        // A reminder's tap that opened the app, held till now (AppDelegate).
        if let router = bridge?.notificationRouter {
            NotificationRelay.shared.attach(router)
        }
    }

    /// How many verses the words selected in the web view touch (0: none).
    var textSelectionVerses = 0 {
        didSet {
            // The system caches the menu it built from buildMenu(with:). Only
            // none, one and more differ: no rebuild as a handle goes on past two.
            if min(oldValue, 2) != min(textSelectionVerses, 2) { UIMenuSystem.context.setNeedsRebuild() }
        }
    }

    /// The web view's edit menu gets the verse actions first. Only this controller is
    /// asked: the native sheets' text views sit under the chrome controller, not here.
    override func buildMenu(with builder: UIMenuBuilder) {
        super.buildMenu(with: builder)
        guard builder.system == .context, !TextSelectionMenu.items(verses: textSelectionVerses).isEmpty else { return }
        let actions = TextSelectionMenu.items(verses: textSelectionVerses).map { item in
            UIAction(title: item.title) { [weak self] _ in self?.chromePlugin.send(item.action) }
        }
        builder.insertChild(UIMenu(options: .displayInline, children: actions), atStartOfMenu: .standardEdit)
    }
}

/// The verse actions over the words selected in the text, for a selection touching
/// `verses` verses; none when it touches none.
enum TextSelectionMenu {
    static func items(verses: Int) -> [(title: String, action: String)] {
        guard verses > 0 else { return [] }
        return [(verses == 1 ? "Sublinhar versículo" : "Sublinhar versículos", "text-highlight"), ("Nota", "text-note")]
    }
}

/// What the web app wants the bars to show. Mirrors `NativeChromeState` in
/// native-chrome.service.ts.
/// A highlight colour the verse selection offers: id, spoken name, swatch hex.
struct SelectionColor: Equatable {
    let id: String, name: String, swatch: String

    init?(_ dict: [String: Any]) {
        guard let id = dict["id"] as? String, let name = dict["name"] as? String,
              let swatch = dict["swatch"] as? String else { return nil }
        (self.id, self.name, self.swatch) = (id, name, swatch)
    }

    /// The swatch as a colour; a malformed hex shows as the label colour.
    var color: UIColor {
        guard swatch.hasPrefix("#"), let value = UInt32(swatch.dropFirst(), radix: 16), swatch.count == 7 else { return .label }
        return UIColor(red: CGFloat((value >> 16) & 0xFF) / 255, green: CGFloat((value >> 8) & 0xFF) / 255,
                       blue: CGFloat(value & 0xFF) / 255, alpha: 1)
    }
}

struct ChromeState: Equatable {
    enum Mode: String {
        /// No native bars (e.g. the reader before its books load).
        case none
        /// Top: ⋯, text; Marcadores, search. Bottom: chapter arrows, passage picker.
        case reader
        /// Top: Back. Bottom: the search field, above the keyboard.
        case search
        /// A plain page (e.g. the book index). Top: Back, its title, search.
        case page
    }

    var mode = Mode.none
    /// A web dialog is open: the bars ignore taps and dim, as behind a modal.
    var inert = false
    /// Hidden while reading, to leave the page to the text.
    var collapsed = false
    var themeMode = "system"

    // Reader
    var passageLabel = ""
    /// Shorter forms, longest first ("Dt 3"), for a toolbar too narrow for the name.
    var passageShortLabels: [String] = []
    var passageAccessibilityLabel = ""
    var chapterNavigation = false
    var canGoPrevious = false
    var canGoNext = false
    var search = false
    var viewMode: String?
    /// Whether the text is ragged-right rather than justified; nil hides the choice.
    var raggedText: Bool?
    /// "literata", "atkinson" or "opendyslexic"; nil hides the choice.
    var readingFont: String?
    /// "normal", "wide" or "wider"; nil hides the choice.
    var textSpacing: String?
    var autoScrollVisible = false
    var autoScrollAvailable = false
    /// A player is up, the chapter's or +365's: auto-scroll waits (shown, disabled).
    var playerOn: Bool { listening || podcast != nil }
    /// «Ouvir este capítulo»: the chapter has +365 audio; `listening`, its player is open.
    var listenAvailable = false
    /// Today's +365 episode isn't read yet: a badge on the +365 button.
    var podcastBadge = false
    /// Read up to today, none behind: the +365 star shines.
    var podcastUpToDate = false
    /// +365 has a bar button: not once today's reading is done, unless all is up to date. ⋯ offers it either way.
    var podcastButton = true
    var listening = false
    var canShare = false
    /// The verses the reader chose, as the title the selection bar shows
    /// ("3 versículos"); nil when none is chosen.
    var selectionTitle: String?
    /// The title as a screen reader says it: "Génesis 1,1", not "Gn 1,1".
    var selectionLabel: String?
    /// The highlight colours the selection offers, and the id all chosen verses
    /// share (nil: none, or mixed).
    var selectionColors: [SelectionColor] = []
    var selectionColor: String?
    var canReport = false
    /// The colour name of the ribbon on this chapter ("red"), if any.
    var bookmarkColor: String?
    /// Its spoken name ("vermelho").
    var bookmarkName: String?
    /// When the web bundle was compiled, for the menu's small print.
    var buildVersion: String?

    var autoScroll: AutoScrollState?
    /// The +365 player, in auto-scroll's place while the reader listens.
    var podcast: PodcastState?

    /// A list's filter (the pastoral index), for a page with no chapter arrows:
    /// a button in their place, which opens the bottom search field.
    var filterPlaceholder: String?
    var filterOpen = false

    /// The search page's book filter; nil where the page sends none.
    var searchFilter: SearchFilter?

    /// The search page's query, or the filter's.
    var query = ""

    /// The bottom search field shows.
    var showsSearchField: Bool { mode == .search || (mode == .reader && filterOpen) }

    /// Auto-scroll and +365 are read hands-free in the reader: the screen mustn't lock under them.
    /// On the +365 page there's no text to follow: it locks as usual, the audio playing on (owner),
    /// but for a day's introduction (owner, Dec 8).
    static func keepsScreenAwake(_ state: ChromeState) -> Bool {
        switch state.mode {
        case .reader: state.autoScroll?.playing == true || state.podcast?.playing == true
        case .page: state.podcast?.playing == true && state.podcast?.intro == true
        default: false
        }
    }

    /// Only with the app in front: written from the background (a chapter's turn, its breath read as a
    /// pause and play), the system's idle timer restarted and woke a dimming screen over another app (owner).
    static func keepsScreenAwake(_ state: ChromeState, active: Bool) -> Bool {
        active && keepsScreenAwake(state)
    }

    /// The field takes the keyboard as it shows, and on the way into search
    /// from a filter, the field shown all along. Not on coming back to a
    /// search already made, whose results the keyboard would cover.
    static func focusesSearchField(from previous: ChromeState, to next: ChromeState) -> Bool {
        next.showsSearchField
            && !(next.mode == .search && !next.query.isEmpty)
            && (!previous.showsSearchField || (next.mode == .search && previous.mode != .search))
    }

    /// The filter's text to show, or nil to leave it: not over what is being
    /// typed, whose echo comes after it; but the page clearing the filter clears it.
    static func filterText(from previous: ChromeState, to next: ChromeState, editing: Bool) -> String? {
        guard !previous.filterOpen
            || (next.query != previous.query && (!editing || next.query.isEmpty)) else { return nil }
        return next.query
    }

    // Page
    var title = ""
    /// The page's own large title is in sight: the bar holds its title back
    /// until that one has scrolled under it. Nil on a page with none.
    var largeTitle: Bool?
    /// A bell in the bar for the page's daily reminder: whether it is on.
    /// Nil on a page with none.
    var reminder: Bool?

    init() {}

    /// Reads the web app's bar state, defaulting missing values to an empty,
    /// inactive state with the system theme. An unknown mode hides the bars;
    /// an absent build version leaves out the menu's bundle line.
    init(_ call: CAPPluginCall) {
        mode = Mode(rawValue: call.getString("mode", "none")) ?? .none
        inert = call.getBool("inert", false)
        collapsed = call.getBool("collapsed", false)
        themeMode = call.getString("themeMode", "system")
        passageLabel = call.getString("passageLabel", "")
        passageShortLabels = call.getArray("passageShortLabels", String.self) ?? []
        passageAccessibilityLabel = call.getString("passageAccessibilityLabel", passageLabel)
        chapterNavigation = call.getBool("chapterNavigation", false)
        canGoPrevious = call.getBool("canGoPrevious", false)
        canGoNext = call.getBool("canGoNext", false)
        search = call.getBool("search", false)
        viewMode = call.getString("viewMode")
        raggedText = call.getBool("raggedText")
        readingFont = call.getString("readingFont")
        textSpacing = call.getString("textSpacing")
        autoScrollVisible = call.getBool("autoScrollVisible", false)
        autoScrollAvailable = call.getBool("autoScrollAvailable", false)
        listenAvailable = call.getBool("listenAvailable", false)
        podcastBadge = call.getBool("podcastBadge", false)
        podcastUpToDate = call.getBool("podcastUpToDate", false)
        podcastButton = call.getBool("podcastButton", true)
        listening = call.getBool("listening", false)
        canShare = call.getBool("canShare", false)
        let selection = call.getObject("selection")
        selectionTitle = selection?["title"] as? String
        selectionLabel = selection?["label"] as? String
        selectionColors = (selection?["colors"] as? [Any] ?? []).compactMap { ($0 as? [String: Any]).flatMap(SelectionColor.init) }
        selectionColor = selection?["color"] as? String
        canReport = call.getBool("canReport", false)
        bookmarkColor = call.getString("bookmarkColor")
        bookmarkName = call.getString("bookmarkName")
        buildVersion = call.getString("buildVersion")
        filterPlaceholder = call.getString("filterPlaceholder")
        filterOpen = call.getBool("filterOpen", false)
        query = call.getString("query", "")
        searchFilter = call.getObject("filter").flatMap(SearchFilter.init)
        title = call.getString("title", "")
        largeTitle = call.getBool("largeTitle")
        reminder = call.getBool("reminder")
        autoScroll = call.getObject("autoScroll").map(AutoScrollState.init)
        podcast = call.getObject("podcast").map(PodcastState.init)
    }
}

/// Where the search looks: the whole Bible (""), a group or a book.
struct SearchFilter: Equatable {
    struct Option: Equatable {
        let value: String
        let label: String
    }

    struct Section: Equatable {
        let title: String
        let options: [Option]
    }

    var value: String
    /// What is chosen, in a few words, from the page.
    var label: String
    var sections: [Section]

    /// What is chosen, in words; nil for the whole Bible.
    var chosenLabel: String? { value.isEmpty ? nil : label }

    static func books(_ value: String) -> [String] {
        value.split(separator: ",").map(String.init)
    }

    init?(_ object: JSObject) {
        value = object["value"] as? String ?? ""
        label = object["label"] as? String ?? ""
        sections = (object["sections"] as? [Any] ?? []).compactMap { item in
            guard let section = item as? [String: Any] else { return nil }
            let options = (section["options"] as? [Any] ?? []).compactMap { entry -> Option? in
                guard let option = entry as? [String: Any], let value = option["value"] as? String,
                      let label = option["label"] as? String else { return nil }
                return Option(value: value, label: label)
            }
            return Section(title: section["title"] as? String ?? "", options: options)
        }
        if sections.isEmpty { return nil }
    }
}

/// Auto-scroll's controls, floating over the text while shown.
struct AutoScrollState: Equatable {
    var playing: Bool
    var speedLabel: String
    /// In words, for VoiceOver: "1,5 linhas por segundo".
    var speedAccessibilityLabel: String
    var canSlower: Bool
    var canFaster: Bool
    /// False at the page's end, where there's nothing left to play.
    var canPlay: Bool
    /// +365 reads this chapter: a 🎧 (auto-scroll-listen) shows.
    var canListen: Bool

    init(_ object: JSObject) {
        playing = object["playing"] as? Bool ?? false
        speedLabel = object["speedLabel"] as? String ?? ""
        speedAccessibilityLabel = object["speedAccessibilityLabel"] as? String ?? speedLabel
        canSlower = object["canSlower"] as? Bool ?? false
        canFaster = object["canFaster"] as? Bool ?? false
        canPlay = object["canPlay"] as? Bool ?? true
        canListen = object["canListen"] as? Bool ?? false
    }
}

/// The +365 player's card, floating over the text above the toolbar. Mirrors
/// `PodcastChrome` in native-chrome.types.ts.
struct PodcastState: Equatable {
    /// "Génesis 2", or "+365 · Dia 1 · Génesis 2" in a day of the plan.
    var caption: String
    var playing: Bool
    /// Asked to play, the stream still loading: ⏸ shows, the scrubber holds still.
    var buffering: Bool
    /// The chapter's episode is known.
    var canPlay: Bool
    /// In the player: ±10 s and the scrubber work.
    var loaded: Bool
    /// Whole seconds into the part, sent at most once a second.
    var elapsed: Double
    /// The part's length in seconds; 0 while unknown.
    var length: Double
    var rate: Double
    /// In words, for VoiceOver: "1,25 vezes".
    var rateAccessibilityLabel: String
    var canSlower: Bool
    var canFaster: Bool
    /// In a day of the plan ⏮ and ⏭ show, as a pair; a nil label shows its
    /// button disabled.
    var inPlan: Bool
    /// A +365 day's introduction: the screen stays on for it, the +365 page too (owner).
    var intro: Bool
    var previousLabel: String?
    var nextLabel: String?
    /// ⇅: scroll the text instead.
    var canScroll: Bool
    /// Said beside the passage: "+365 · Dia 1", or the reflection; nil when
    /// it would only repeat the passage.
    var context: String?
    /// On a plan day, what plays without the «+365 · Dia N» part («Génesis 3», «Reflexão»); nil elsewhere
    /// and from an older web.
    var heading: String?
    /// The plan part alone, «+365 · Dia 2» («+365» for a fractional day); nil outside a plan day.
    var kicker: String?
    /// The +365 page's title (big player and mini): the heading, else what it said before.
    var pageTitle: String { heading ?? context ?? caption }
    /// ▶ and ⏸ say what they play: «Ouvir o +365» in a day of the plan,
    /// «Ouvir Mateus 5» for a chapter's own (blind playtest).
    var toggleLabel: String {
        "\(playing ? "Pausar" : "Ouvir") \(context == nil && !caption.isEmpty ? caption : "o +365")"
    }
    /// ✕ «Terminar», in ⇅'s slot when there is no ⇅.
    var canClose: Bool
    /// The audio follows the reading: on or off; nil hides the switch (a plan
    /// day, or a chapter without verse timings).
    var sticky: Bool?
    /// Play on into the next passage: on or off; nil hides the switch (a plan day).
    var continuous: Bool?
    /// The sleep timer: what is left, «12 min» or «Fim do capítulo»; nil when none is set.
    var sleep: String?
    /// Tucked by its ⌄ (podcast-collapse): a pill in the toolbar's place, the
    /// text taking the card's room back.
    var collapsed: Bool
    /// The listener's skip preference, "time" or "verse"; the web keeps it and says it back.
    var skipBy: String
    /// The chapter's verse starts, in seconds into the part (as `elapsed`); empty when none.
    var verses: [PodcastVerse]
    /// The scrubber's ticks (a section's first verse, or every 5th), in seconds into the part; empty when none.
    var ticks: [PodcastVerse]
    /// ⟲ ⟳ skip by verse: preferred, and the chapter has the timings (else they stay 15 s).
    var skipsByVerse: Bool { skipBy == "verse" && !verses.isEmpty }

    /// The scrubber runs on by itself: playing, the voice heard (not the load counted).
    var running: Bool { playing && !buffering }

    /// The chapter's (or day's) cover, drawn by the app: on the side card.
    var art: CoverArt?

    init(_ object: JSObject) {
        // Whole numbers and fractions both arrive as NSNumber.
        let number = { (key: String) in (object[key] as? NSNumber)?.doubleValue ?? 0 }
        caption = object["caption"] as? String ?? ""
        playing = object["playing"] as? Bool ?? false
        buffering = object["buffering"] as? Bool ?? false
        canPlay = object["canPlay"] as? Bool ?? false
        loaded = object["loaded"] as? Bool ?? false
        elapsed = number("elapsed")
        length = number("length")
        rate = (object["rate"] as? NSNumber)?.doubleValue ?? 1
        rateAccessibilityLabel = object["rateAccessibilityLabel"] as? String ?? ""
        canSlower = object["canSlower"] as? Bool ?? false
        canFaster = object["canFaster"] as? Bool ?? false
        inPlan = object["inPlan"] as? Bool ?? false
        intro = object["intro"] as? Bool ?? false
        previousLabel = object["previousLabel"] as? String
        nextLabel = object["nextLabel"] as? String
        canScroll = object["canScroll"] as? Bool ?? false
        context = object["context"] as? String
        heading = object["heading"] as? String
        kicker = object["kicker"] as? String
        canClose = object["canClose"] as? Bool ?? false
        sticky = object["sticky"] as? Bool
        continuous = object["continuous"] as? Bool
        sleep = object["sleep"] as? String
        collapsed = object["collapsed"] as? Bool ?? false
        skipBy = object["skipBy"] as? String ?? "time"
        let pairs = { (key: String) in
            (object[key] as? [Any] ?? []).compactMap { item -> PodcastVerse? in
                guard let item = item as? [String: Any], let verse = (item["verse"] as? NSNumber)?.intValue,
                      let at = (item["at"] as? NSNumber)?.doubleValue else { return nil }
                return PodcastVerse(verse: verse, at: at)
            }
        }
        verses = pairs("verses")
        ticks = pairs("ticks")
        art = CoverArt(object["art"] as? [String: Any])
    }
}

/// One verse's start, from the web's `verses`.
struct PodcastVerse: Equatable {
    var verse: Int
    var at: Double
}

@objc(NativeChromePlugin)
public class NativeChromePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeChromePlugin"
    public let jsName = "NativeChrome"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setState", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hideSplash", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showPicker", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showPassageHint", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showSpeed", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showOnboarding", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showBookmarks", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateBookmarks", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showNotes", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateNotes", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showFootnotes", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showToast", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hideToast", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showReport", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finishReport", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showNote", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setMedia", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "syncMarks", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "copy", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setTextSelection", returnType: CAPPluginReturnPromise),
    ]

    weak var chrome: ChromeViewController?

    private lazy var nowPlaying = NowPlayingCenter { [weak self] action, extra in self?.send(action, extra) }

    /// The lock screen's and Control Center's now playing, for the +365 audio; null clears it.
    @objc func setMedia(_ call: CAPPluginCall) {
        let media = NowPlaying(call.getObject("media"))
        DispatchQueue.main.async {
            self.nowPlaying.update(media)
            call.resolve()
        }
    }

    /// Applies the state and resolves with the space the bars cover, which the
    /// page pads its scrolling content by.
    @objc func setState(_ call: CAPPluginCall) {
        let state = ChromeState(call)
        DispatchQueue.main.async {
            guard let chrome = self.chrome else {
                call.reject("The native chrome is not available")
                return
            }
            chrome.apply(state)
            call.resolve(chrome.settledInsets.dictionary)
        }
    }

    @objc func setTextSelection(_ call: CAPPluginCall) {
        let verses = max(call.getInt("verses") ?? 0, 0)
        DispatchQueue.main.async {
            self.chrome?.bridgeController.textSelectionVerses = verses
            call.resolve()
        }
    }

    @objc func showPicker(_ call: CAPPluginCall) {
        let data = PassagePickerData(call)
        DispatchQueue.main.async {
            self.chrome?.presentPicker(data)
            call.resolve()
        }
    }

    /// The +365 page's speed sheet (its player is the web's); its choices come back as podcast-rate.
    @objc func showSpeed(_ call: CAPPluginCall) {
        let rate = call.getDouble("rate") ?? 1
        DispatchQueue.main.async {
            guard let chrome = self.chrome else { return call.resolve() }
            var host: UIViewController = chrome
            while let next = host.presentedViewController { host = next }
            let bottom = CGRect(x: chrome.view.bounds.midX, y: chrome.view.bounds.maxY - 1, width: 1, height: 1)
            // No native button to point at (the web draws it): a sheet from the bottom edge.
            SpeedPicker.present(rate: rate, from: chrome.view, rect: bottom, popover: false, on: host) { [weak self] rate in
                self?.send("podcast-rate", ["rate": rate])
            }
            call.resolve()
        }
    }

    /// A tip over the passage that it opens the books; it stays until it's used.
    @objc func showPassageHint(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.chrome?.showPassageHint()
            call.resolve()
        }
    }

    /// The sheets resolve with whether they were presented: not over another
    /// sheet, and then no closing event follows. One on its way out is waited
    /// for, so its closing event comes first.
    @objc func showBookmarks(_ call: CAPPluginCall) {
        let state = BookmarksSheetState(call)
        DispatchQueue.main.async {
            guard let chrome = self.chrome else {
                call.resolve(["presented": false])
                return
            }
            chrome.presentBookmarks(state) { presented in
                call.resolve(["presented": presented])
            }
        }
    }

    @objc func showNotes(_ call: CAPPluginCall) {
        let state = NotesSheetState(call)
        DispatchQueue.main.async {
            guard let chrome = self.chrome else {
                call.resolve(["presented": false])
                return
            }
            chrome.presentNotes(state) { presented in
                call.resolve(["presented": presented])
            }
        }
    }

    @objc func updateNotes(_ call: CAPPluginCall) {
        let state = NotesSheetState(call)
        DispatchQueue.main.async {
            self.chrome?.notesSheet?.update(state)
            call.resolve()
        }
    }

    @objc func showToast(_ call: CAPPluginCall) {
        let message = call.getString("message", "")
        let button = call.getBool("button", false)
        let symbol = call.getString("symbol")
        let seq = call.getInt("seq")
        DispatchQueue.main.async {
            if !message.isEmpty {
                self.chrome?.showToast(message, button: button, symbol: symbol, seq: seq)
            }
            call.resolve()
        }
    }

    /// Fades out the splash SceneDelegate shows at launch; answers when it is gone.
    @objc func hideSplash(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            SplashView.hide()
            SplashView.whenGone { call.resolve() }
        }
    }

    /// Takes the toast down early: the web app's way back once the reader has
    /// gone back by another route.
    @objc func hideToast(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.chrome?.hideToast()
            call.resolve()
        }
    }

    @objc func showReport(_ call: CAPPluginCall) {
        let state = ReportSheetState(call)
        DispatchQueue.main.async {
            guard let chrome = self.chrome else {
                call.resolve(["presented": false])
                return
            }
            chrome.presentReport(state) { presented in
                call.resolve(["presented": presented])
            }
        }
    }

    @objc func showNote(_ call: CAPPluginCall) {
        let state = NoteSheetState(call)
        DispatchQueue.main.async {
            guard let chrome = self.chrome else {
                call.resolve(["presented": false])
                return
            }
            chrome.presentNote(state) { presented in
                call.resolve(["presented": presented])
            }
        }
    }

    /// The web app's answer to report-submit: sent, or the error to show.
    @objc func finishReport(_ call: CAPPluginCall) {
        let sent = call.getBool("sent", false)
        let message = call.getString("message", "")
        DispatchQueue.main.async {
            self.chrome?.reportSheet?.finish(sent: sent, message: message)
            call.resolve()
        }
    }

    @objc func showFootnotes(_ call: CAPPluginCall) {
        let state = FootnotesSheetState(call)
        DispatchQueue.main.async {
            guard let chrome = self.chrome else {
                call.resolve(["presented": false])
                return
            }
            chrome.presentFootnotes(state) { presented in
                call.resolve(["presented": presented])
            }
        }
    }

    /// The page may write the clipboard only from a tap of its own, and a
    /// tap on these bars isn't one. iOS shows no copy of its own: the page's
    /// toast does.
    @objc func copy(_ call: CAPPluginCall) {
        let text = call.getString("text", "")
        DispatchQueue.main.async {
            UIPasteboard.general.string = text
            call.resolve(["confirmed": false])
        }
    }

    /// Resolves once the share sheet closes, with whether something was
    /// shared; at once, with false, when it didn't come up.
    @objc func share(_ call: CAPPluginCall) {
        let state = ShareSheetState(call)
        DispatchQueue.main.async {
            guard let chrome = self.chrome, !state.activityItems.isEmpty else {
                call.resolve(["completed": false])
                return
            }
            // Saving a picture needs NSPhotoLibraryAddUsageDescription, which the
            // app doesn't declare: without it, «Guardar imagem» crashes.
            chrome.presentShare(state.activityItems, excluding: [.saveToCameraRoll]) { completed in
                call.resolve(["completed": completed])
            }
        }
    }

    /// «Guardar uma cópia»: the share sheet over a temporary file; the file goes
    /// once the sheet closes. `completed: false` at once when it can't come up.
    @objc func shareFile(_ call: CAPPluginCall) {
        let name = call.getString("name", "")
        let text = call.getString("text", "")
        DispatchQueue.main.async {
            guard let chrome = self.chrome, let url = try? SharedFile.write(name: name, text: text) else {
                call.resolve(["completed": false])
                return
            }
            chrome.presentShare([url]) { completed in
                try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
                call.resolve(["completed": completed])
            }
        }
    }

    /// Verse notes and highlights, mirrored to iCloud key-value storage. Without the
    /// iCloud entitlement the store keeps to this device and nothing arrives.
    lazy var marksCloud = MarksCloud(store: CloudStore()) { [weak self] action, extra in
        self?.send(action, extra)
    }

    override public func load() {
        NotificationCenter.default.addObserver(
            forName: NSUbiquitousKeyValueStore.didChangeExternallyNotification,
            object: nil, queue: .main
        ) { [weak self] note in
            let reason = note.userInfo?[NSUbiquitousKeyValueStoreChangeReasonKey] as? Int
            self?.marksCloud.externalChange(reason: reason)
        }
    }

    @objc func syncMarks(_ call: CAPPluginCall) {
        let marks = (call.getArray("marks") as? [[String: Any]]) ?? []
        let first = call.getBool("first") ?? false
        // On main, as the store's change notification is: both touch the baseline.
        DispatchQueue.main.async {
            self.marksCloud.sync(marks, first: first)
            call.resolve()
        }
    }

    @objc func updateBookmarks(_ call: CAPPluginCall) {
        let state = BookmarksSheetState(call)
        DispatchQueue.main.async {
            self.chrome?.bookmarksSheet?.update(state)
            call.resolve()
        }
    }

    /// Resolves once the sheet is dismissed: completed, or skipped at a step.
    /// Resolves with `presented: false` when it doesn't come up, which
    /// the web app must not take for the onboarding seen.
    @objc func showOnboarding(_ call: CAPPluginCall) {
        let steps = OnboardingStepData.parse(call)
        DispatchQueue.main.async {
            guard let chrome = self.chrome, !steps.isEmpty else {
                call.resolve(["presented": false])
                return
            }
            SplashView.whenGone {
                chrome.presentOnboarding(steps, presented: { presented in
                    if !presented { call.resolve(["presented": false]) }
                }) { completed, lastStep in
                    call.resolve(["presented": true, "completed": completed, "lastStep": lastStep])
                }
            }
        }
    }

    func send(_ action: String, _ extra: [String: Any] = [:]) {
        if action == "share" || action == "selection-share" { chrome?.shareTapped = action }
        notifyListeners("action", data: extra.merging(["id": action]) { _, new in new })
    }

    func sendInsets(_ insets: ChromeInsets) {
        notifyListeners("insets", data: insets.dictionary)
    }
}

/// The space the bars cover at the top and bottom of the page, in CSS pixels.
struct ChromeInsets: Equatable {
    var top: CGFloat = 0
    var bottom: CGFloat = 0
    /// The reader's bars are hidden for reading. Not always when the page asks:
    /// under VoiceOver they stay, and the page keeps its edge fades for them.
    var collapsed = false
    /// The player's side panel (a screen wider than tall) and the safe area beside it; 0 otherwise.
    var right: CGFloat = 0
    /// How far the reader's text, unchanged, moves left to clear the side player; 0 where it reflows or needn't.
    var shift: CGFloat = 0
    /// The player stands at the side, strip or card, even where the text needs no room for it.
    var side = false

    var dictionary: [String: Any] {
        ["top": top, "bottom": bottom, "right": right, "shift": shift, "collapsed": collapsed, "side": side]
    }
}

/// The +365 player on the right of a screen wider than tall, as Android's (ChromeState.kt: same numbers).
enum PlayerSide {
    /// The side card's width: 300 pt, at most 40% of a narrow screen's width; 0 upright.
    static func width(_ width: CGFloat, _ height: CGFloat) -> CGFloat {
        width > height ? min(300, width * 0.4) : 0
    }

    /// The corner arrows' reach from the edge (24 in, 56 wide).
    static let marginClear: CGFloat = 80

    /// The tucked strip's width: its handle and a button's column, within the card's `side`.
    static func mini(_ side: CGFloat) -> CGFloat { min(80, side / 2) }

    /// The margin the reader's text leaves on each side (bible-reader.component.css's widths).
    private static func readerMargin(_ screenWidth: CGFloat, scrolling: Bool) -> CGFloat {
        // The scrolling column is narrower than the pages (min(55%, 48rem)): a wider margin.
        if scrolling && screenWidth >= 768 { return screenWidth * 0.225 }
        return screenWidth >= 1400 ? screenWidth * 0.205 : screenWidth >= 768 ? screenWidth * 0.095 : 0
    }

    /// Whether `width` of player and a gap fit in the reader's own margin: the text needn't move.
    static func inMargin(_ screenWidth: CGFloat, _ width: CGFloat, gap: CGFloat = 8, scrolling: Bool = false) -> Bool {
        readerMargin(screenWidth, scrolling: scrolling) >= width + gap
    }

    /// The text keeps at least this much of its left side.
    private static let leftFloor: CGFloat = 24

    /// How far the text, unchanged, moves left for a player `width` wide: 0 where the margin holds it, else
    /// what it needs while `leftFloor` stays on the text's left; nil where even that can't clear it (it reflows).
    static func shift(_ screenWidth: CGFloat, _ width: CGFloat, gap: CGFloat = 8, scrolling: Bool = false) -> CGFloat? {
        let margin = readerMargin(screenWidth, scrolling: scrolling)
        let need = width + gap - margin
        if need <= 0 { return 0 }
        return need <= margin - leftFloor ? need : nil
    }

    /// The right inset and the shift for the player's panel `side` wide: the strip's (collapsed) or the card's.
    /// The card keeps 16 of air, the strip 24 (its island gap is no room for the text); the wider air never costs a reflow. Only the reader tilts;
    /// a page reflows. `systemRight` is the safe area beside the panel.
    static func insets(side: CGFloat, collapsed: Bool, reader: Bool, screenWidth: CGFloat, systemRight: CGFloat,
                       scrolling: Bool = false) -> (right: CGFloat, shift: CGFloat) {
        // The tucked strip on a wide page (the +365 page, which doesn't tilt) leaves the page as it is (owner:
        // the mini should not reflow it); a narrow one's room is kept.
        if collapsed && !reader && screenWidth >= 926 { return (systemRight, 0) }
        let player = collapsed ? mini(side) : side
        let gap: CGFloat = collapsed ? 24 : 16
        let tilt = reader
            ? shift(screenWidth, player, gap: gap, scrolling: scrolling) ?? shift(screenWidth, player, scrolling: scrolling)
            : nil
        // Reflowing, the text keeps 16 of air from the player (owner: it touched the strip).
        return ((tilt == nil ? player + 16 : 0) + systemRight, tilt ?? 0)
    }
}

/// The slice of `NSUbiquitousKeyValueStore` the marks need, so a spec can swap it.
protocol MarksStore: AnyObject {
    func data(forKey key: String) -> Data?
    func set(_ data: Data, forKey key: String)
    func removeObject(forKey key: String)
    var keys: [String] { get }
    func synchronize()
}

final class CloudStore: MarksStore {
    private let store = NSUbiquitousKeyValueStore.default
    func data(forKey key: String) -> Data? { store.object(forKey: key) as? Data }
    func set(_ data: Data, forKey key: String) { store.set(data, forKey: key) }
    func removeObject(forKey key: String) { store.removeObject(forKey: key) }
    var keys: [String] { Array(store.dictionaryRepresentation.keys) }
    func synchronize() { store.synchronize() }
}

/// One `marks.<bookId>` key per book, each a JSON array. Apple's limits: 1 MB in
/// all, 1024 keys, 1 MB a value; a book over the value limit is not written.
final class MarksCloud {
    static let prefix = "marks."
    static let maxValueBytes = 1_000_000

    private let store: MarksStore
    private let send: (String, [String: Any]) -> Void
    private var listening = false
    private var baseline: [String: Data] = [:]

    init(store: MarksStore, send: @escaping (String, [String: Any]) -> Void) {
        self.store = store
        self.send = send
    }

    /// A call with `first` (the page just loaded, possibly again within one native run) or
    /// the first call of a run only reads: the page has not merged the cloud yet, so
    /// writing its set would delete what other devices stored. Later calls write a key
    /// only if it still holds what we last read or wrote; a key someone else changed is
    /// left alone and the page gets everything again to merge. The page drops records it
    /// can't use, so a book's key is the page's records plus every stored record whose
    /// (chapter, verse) the page did not send, kept as raw JSON. Keys are never removed,
    /// and a key that is not an array of dictionaries is never touched.
    func sync(_ marks: [[String: Any]], first: Bool = false) {
        guard listening, !first else {
            listening = true
            sendAll()
            return
        }
        var books: [String: [[String: Any]]] = [:]
        for mark in marks {
            if let book = mark["bookId"] as? String, !book.isEmpty { books[book, default: []].append(mark) }
        }
        var full = false
        var skipped = false
        for (book, list) in books {
            let key = Self.prefix + book
            let current = store.data(forKey: key)
            if current != baseline[key] {
                skipped = true
                continue
            }
            var stored: [[String: Any]] = []
            if let current {
                guard let parsed = try? JSONSerialization.jsonObject(with: current) as? [[String: Any]] else { continue }
                stored = parsed
            }
            // The baseline is what was last read, not what the page has merged:
            // a push made before it merged would put its older copy back over
            // another device's newer one. That is read again instead.
            if Self.isBehind(list, stored) {
                skipped = true
                continue
            }
            let sent = Set(list.compactMap(Self.verseId))
            let merged = list + stored.filter { Self.verseId($0).map { !sent.contains($0) } ?? true }
            guard let data = try? JSONSerialization.data(withJSONObject: merged, options: [.sortedKeys]) else { continue }
            if data.count > Self.maxValueBytes {
                full = true
            } else if current != data {
                store.set(data, forKey: key)
                baseline[key] = data
            }
        }
        store.synchronize()
        if full { send("marks-cloud-full", [:]) }
        if skipped { sendAll() }
    }

    /// Whether a verse of `page` has an older colour or note than the stored one.
    private static func isBehind(_ page: [[String: Any]], _ stored: [[String: Any]]) -> Bool {
        var mine: [String: (colour: Double, note: Double)] = [:]
        for mark in page {
            if let id = verseId(mark) { mine[id] = times(mark) }
        }
        return stored.contains { record in
            guard let id = verseId(record), let have = mine[id] else { return false }
            let theirs = times(record)
            return theirs.colour > have.colour || theirs.note > have.note
        }
    }

    /// When a record's colour and note were last changed (0: never, unreadable, or
    /// dated more than a day ahead, which the page doesn't believe either).
    private static func times(_ mark: [String: Any]) -> (colour: Double, note: Double) {
        let written = (mark["note"] as? [String: Any])?["updated"] as? NSNumber
        let note = written ?? mark["noteCleared"] as? NSNumber
        let ahead = (Date().timeIntervalSince1970 + 86_400) * 1000
        let believed = { (time: NSNumber?) -> Double in
            let value = time?.doubleValue ?? 0
            return value > ahead ? 0 : value
        }
        return (believed(mark["updated"] as? NSNumber), believed(note))
    }

    private static func verseId(_ mark: [String: Any]) -> String? {
        guard let chapter = (mark["chapter"] as? NSNumber)?.intValue,
              let verse = (mark["verse"] as? NSNumber)?.intValue else { return nil }
        return "\(chapter):\(verse)"
    }

    func externalChange(reason: Int?) {
        switch reason {
        // Another account's store is merged before anything is written to it.
        case NSUbiquitousKeyValueStoreServerChange, NSUbiquitousKeyValueStoreInitialSyncChange,
             NSUbiquitousKeyValueStoreAccountChange:
            if listening { sendAll() }
        case NSUbiquitousKeyValueStoreQuotaViolationChange:
            send("marks-cloud-full", [:])
        default:
            break
        }
    }

    func all() -> [[String: Any]] {
        baseline = [:]
        return store.keys.filter { $0.hasPrefix(Self.prefix) }.sorted().flatMap { key -> [[String: Any]] in
            guard let data = store.data(forKey: key) else { return [] }
            baseline[key] = data
            guard let list = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return [] }
            return list
        }
    }

    private func sendAll() { send("marks-cloud", ["marks": all()]) }
}
