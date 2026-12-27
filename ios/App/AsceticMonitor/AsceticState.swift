import FamilyControls
import Foundation
import ManagedSettings

/// What «Modo ascético» keeps, for the app and for the extension that blocks
/// again each day (AsceticMonitor). Only the app writes it.
struct AsceticState: Codable {
    var enabled = false
    /// The minutes to read each day; 0 for one chapter instead.
    var minutes = 0
    var selection = FamilyActivitySelection()
    var reading = Reading()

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

    /// The app group is named after the app; the extension's own name ends in «.ascetic».
    static let group = "group." + (Bundle.main.bundleIdentifier ?? "").replacingOccurrences(of: ".ascetic", with: "")

    static func load(from defaults: UserDefaults? = UserDefaults(suiteName: group)) -> AsceticState {
        defaults?.data(forKey: "ascetic").flatMap { try? JSONDecoder().decode(AsceticState.self, from: $0) } ?? AsceticState()
    }

    func save(to defaults: UserDefaults? = UserDefaults(suiteName: group)) {
        guard let data = try? JSONEncoder().encode(self) else { return }
        defaults?.set(data, forKey: "ascetic")
    }

    func locked(on now: Date) -> Bool { enabled && !reading.on(now).fulfils(minutes: minutes) }

    /// Blocks or unblocks the apps, as the day's reading now asks.
    func apply() {
        let store = ManagedSettingsStore()
        guard locked(on: Date()) else {
            store.clearAllSettings()
            return
        }
        store.shield.applications = selection.applicationTokens
        store.shield.applicationCategories = .specific(selection.categoryTokens)
        store.shield.webDomains = selection.webDomainTokens
        store.shield.webDomainCategories = .specific(selection.categoryTokens)
    }
}
