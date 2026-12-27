// Prototype, Debug builds only: the Release team has no Family Controls
// approval, and signing with the entitlement would fail there.
#if DEBUG
import Capacitor
import FamilyControls
import ManagedSettings
import SwiftUI

/// «Modo ascético»: the apps the reader picks stay blocked each day until a
/// chapter is read, or for as many minutes as they choose. iOS never says which apps they are, only opaque tokens.
final class AsceticMode: ObservableObject {
    static let shared = AsceticMode()

    @Published private(set) var enabled: Bool
    @Published private(set) var reading: Reading
    /// The minutes to read each day; 0 for one chapter instead.
    @Published var minutes: Int {
        didSet { save() }
    }
    @Published var selection: FamilyActivitySelection {
        didSet { save() }
    }

    /// What was read on the last day anything was.
    struct Reading: Codable, Equatable {
        var day = Date.distantPast
        var seconds = 0
        var chapter = false

        func on(_ now: Date, calendar: Calendar = .current) -> Reading {
            calendar.isDate(day, inSameDayAs: now) ? self : Reading(day: now)
        }

        func fulfils(minutes: Int) -> Bool {
            minutes == 0 ? chapter : seconds >= minutes * 60
        }
    }

    /// Told as the reader turns it on or off, for the page's statistics.
    var onToggle: ((Bool) -> Void)?

    private let defaults = UserDefaults.standard
    private let store = ManagedSettingsStore()

    private init() {
        enabled = defaults.bool(forKey: "asceticEnabled")
        minutes = defaults.integer(forKey: "asceticMinutes")
        reading = defaults.data(forKey: "asceticReading")
            .flatMap { try? JSONDecoder().decode(Reading.self, from: $0) } ?? Reading()
        selection = defaults.data(forKey: "asceticSelection")
            .flatMap { try? JSONDecoder().decode(FamilyActivitySelection.self, from: $0) }
            ?? FamilyActivitySelection()
        // shortcut: a new day blocks again only once the app is opened; a
        // DeviceActivityMonitor extension does it at midnight, before release.
        for name in [UIApplication.didBecomeActiveNotification, .NSCalendarDayChanged] {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                // `locked` depends on the date, which SwiftUI can't see change.
                self?.objectWillChange.send()
                self?.apply()
            }
        }
        apply()
    }

    var locked: Bool { enabled && !reading.on(Date()).fulfils(minutes: minutes) }

    var minutesLeft: Int {
        Int((Double(minutes * 60 - reading.on(Date()).seconds) / 60).rounded(.up))
    }

    var pickedCount: Int {
        selection.applicationTokens.count + selection.categoryTokens.count + selection.webDomainTokens.count
    }

    /// Asks for the Screen Time permission the first time.
    @MainActor func setEnabled(_ on: Bool) async throws {
        if on { try await AuthorizationCenter.shared.requestAuthorization(for: .individual) }
        enabled = on
        save()
        onToggle?(on)
    }

    /// Adds to the day's reading; whether that is what unblocked the apps.
    func read(seconds: Int = 0, chapter: Bool = false) -> Bool {
        let wasLocked = locked
        var today = reading.on(Date())
        today.seconds += seconds
        today.chapter = today.chapter || chapter
        reading = today
        save()
        return wasLocked && !locked && pickedCount > 0
    }

    private func save() {
        defaults.set(enabled, forKey: "asceticEnabled")
        defaults.set(minutes, forKey: "asceticMinutes")
        defaults.set(try? JSONEncoder().encode(reading), forKey: "asceticReading")
        defaults.set(try? JSONEncoder().encode(selection), forKey: "asceticSelection")
        apply()
    }

    private func apply() {
        guard locked else {
            store.clearAllSettings()
            return
        }
        store.shield.applications = selection.applicationTokens
        store.shield.applicationCategories = .specific(selection.categoryTokens)
        store.shield.webDomains = selection.webDomainTokens
        store.shield.webDomainCategories = .specific(selection.categoryTokens)
    }
}

@objc(AsceticModePlugin)
final class AsceticModePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "AsceticModePlugin"
    let jsName = "AsceticMode"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "covered", returnType: CAPPluginReturnPromise),
    ]

    weak var chromePlugin: NativeChromePlugin?

    override func load() {
        // Blocks again at launch if the day has changed.
        DispatchQueue.main.async {
            AsceticMode.shared.onToggle = { [weak self] in self?.notifyListeners("toggle", data: ["enabled": $0]) }
        }
    }

    /// Time under a sheet is not reading, but for the footnotes, a part of it: in
    /// their own sheet, or first in the note's (not opened to write, from the pencil).
    static func coversText(_ presented: UIViewController?) -> Bool {
        guard let presented else { return false }
        switch (presented as? UINavigationController)?.viewControllers.first {
        case is FootnotesController: return false
        case let note as NoteController: return note.state.footnotes == nil || note.state.noteFirst
        default: return true
        }
    }

    @objc func covered(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["covered": Self.coversText(self.chromePlugin?.chrome?.presentedViewController)])
        }
    }

    @objc func read(_ call: CAPPluginCall) {
        let seconds = max(call.getInt("seconds") ?? 0, 0)
        let chapter = call.getBool("chapter") ?? false
        DispatchQueue.main.async {
            let unlocked = AsceticMode.shared.read(seconds: seconds, chapter: chapter)
            if unlocked {
                self.chromePlugin?.chrome?.showToast("Leitura feita. Apps desbloqueadas até amanhã.", symbol: "lock.open")
            }
            call.resolve(["unlocked": unlocked, "minutes": AsceticMode.shared.minutes])
        }
    }
}

struct AsceticModeView: View {
    @ObservedObject var mode = AsceticMode.shared
    @Environment(\.dismiss) private var dismiss
    @State private var picking = false
    @State private var failure: String?

    var body: some View {
        NavigationStack {
            Form {
                // Those the first hermits took after; the text is the app's own Bible's.
                Section {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("«Homens de quem o mundo não era digno, andaram vagueando pelos desertos, pelos montes, pelas grutas e pelas cavidades da terra.»")
                            .font(.system(.body, design: .serif))
                        Text("Heb 11,38").font(.footnote).foregroundStyle(.secondary)
                    }
                    .accessibilityElement(children: .combine)
                    .listRowBackground(Color.clear)
                }
                Section {
                    Toggle("Modo ascético", isOn: Binding(get: { mode.enabled }, set: change))
                        .tint(.green)
                }
                if mode.enabled {
                    Section {
                        Picker("Leitura diária", selection: $mode.minutes) {
                            Text("Um capítulo").tag(0)
                            ForEach([5, 10, 15, 30, 60], id: \.self) { Text("\($0) minutos").tag($0) }
                        }
                        Button { picking = true } label: {
                            LabeledContent("Apps a bloquear", value: mode.pickedCount == 0 ? "Escolher" : "\(mode.pickedCount)")
                        }
                    } footer: {
                        Text(status)
                    }
                }
                Section {
                    Label("Escolha as apps que mais distraem, como as redes sociais.", systemImage: "hand.tap")
                    Label("Todos os dias, ficam bloqueadas até fazer a sua leitura da Bíblia: um capítulo ou o tempo que escolher.", systemImage: "lock")
                    Label("Depois de ler, ficam desbloqueadas até ao dia seguinte.", systemImage: "lock.open")
                } header: {
                    Text("Como funciona")
                } footer: {
                    Text("Ao ativar, é pedido o acesso a Tempo de ecrã, que permite bloquear apps. A Bíblia não fica a saber que apps escolheu. Pode desativar quando quiser.")
                }
            }
            .navigationTitle("Modo ascético")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("OK") { dismiss() }
                }
            }
            .familyActivityPicker(isPresented: $picking, selection: $mode.selection)
            .alert("Não foi possível ativar", isPresented: Binding(get: { failure != nil }, set: { _ in failure = nil })) {
                Button("OK") {}
            } message: {
                Text(failure ?? "")
            }
        }
    }

    private var status: String {
        if mode.pickedCount == 0 { return "Ainda não escolheu nenhuma app." }
        if !mode.locked { return "Já leu hoje. Estão desbloqueadas até amanhã." }
        if mode.minutes == 0 { return "Bloqueadas. Leia um capítulo com calma, até ao fim, para as desbloquear." }
        return mode.minutesLeft == 1
            ? "Bloqueadas. Falta 1 minuto de leitura."
            : "Bloqueadas. Faltam \(mode.minutesLeft) minutos de leitura."
    }

    private func change(_ on: Bool) {
        Task { @MainActor in
            do { try await mode.setEnabled(on) } catch { failure = error.localizedDescription }
        }
    }
}
#endif
