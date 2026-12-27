// Prototype, Debug builds only: the Release team has no Family Controls
// approval, and signing with the entitlement would fail there.
#if DEBUG
import Capacitor
import FamilyControls
import ManagedSettings
import SwiftUI

/// «Modo ascético»: the apps the reader picks stay blocked each day until a
/// chapter is read. iOS never says which apps they are, only opaque tokens.
final class AsceticMode: ObservableObject {
    static let shared = AsceticMode()

    @Published private(set) var enabled: Bool
    @Published private(set) var readOn: Date?
    @Published var selection: FamilyActivitySelection {
        didSet { save() }
    }

    private let defaults = UserDefaults.standard
    private let store = ManagedSettingsStore()

    private init() {
        enabled = defaults.bool(forKey: "asceticEnabled")
        readOn = defaults.object(forKey: "asceticReadOn") as? Date
        selection = defaults.data(forKey: "asceticSelection")
            .flatMap { try? JSONDecoder().decode(FamilyActivitySelection.self, from: $0) }
            ?? FamilyActivitySelection()
        // shortcut: a new day blocks again only once the app is opened; a
        // DeviceActivityMonitor extension does it at midnight, before release.
        for name in [UIApplication.didBecomeActiveNotification, .NSCalendarDayChanged] {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                self?.apply()
            }
        }
        apply()
    }

    static func locks(enabled: Bool, readOn: Date?, now: Date = Date(), calendar: Calendar = .current) -> Bool {
        enabled && !(readOn.map { calendar.isDate($0, inSameDayAs: now) } ?? false)
    }

    var locked: Bool { Self.locks(enabled: enabled, readOn: readOn) }

    var pickedCount: Int {
        selection.applicationTokens.count + selection.categoryTokens.count + selection.webDomainTokens.count
    }

    /// Asks for the Screen Time permission the first time.
    @MainActor func setEnabled(_ on: Bool) async throws {
        if on { try await AuthorizationCenter.shared.requestAuthorization(for: .individual) }
        enabled = on
        save()
    }

    /// Whether this chapter is what unblocked the apps.
    func chapterRead() -> Bool {
        let unlocks = locked && pickedCount > 0
        readOn = Date()
        save()
        return unlocks
    }

    private func save() {
        defaults.set(enabled, forKey: "asceticEnabled")
        defaults.set(readOn, forKey: "asceticReadOn")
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
        CAPPluginMethod(name: "chapterRead", returnType: CAPPluginReturnPromise),
    ]

    weak var chromePlugin: NativeChromePlugin?

    override func load() {
        // Blocks again at launch if the day has changed.
        DispatchQueue.main.async { _ = AsceticMode.shared }
    }

    @objc func chapterRead(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if AsceticMode.shared.chapterRead() {
                self.chromePlugin?.chrome?.showToast("Capítulo lido. Apps desbloqueadas até amanhã.", symbol: "lock.open")
            }
            call.resolve()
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
                        Button { picking = true } label: {
                            LabeledContent("Apps a bloquear", value: mode.pickedCount == 0 ? "Escolher" : "\(mode.pickedCount)")
                        }
                    } footer: {
                        Text(status)
                    }
                }
                Section {
                    Label("Escolha as apps que mais distraem, como as redes sociais.", systemImage: "hand.tap")
                    Label("Todos os dias, ficam bloqueadas até ler um capítulo da Bíblia até ao fim.", systemImage: "lock")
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
        return mode.locked
            ? "Bloqueadas. Leia um capítulo com calma, até ao fim, para as desbloquear."
            : "Já leu hoje. Estão desbloqueadas até amanhã."
    }

    private func change(_ on: Bool) {
        Task { @MainActor in
            do { try await mode.setEnabled(on) } catch { failure = error.localizedDescription }
        }
    }
}
#endif
