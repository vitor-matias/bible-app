import DeviceActivity

/// Blocks the apps again on a new day, without the Bible being opened. iOS
/// calls it when the phone is first used that day, and may as the mode is turned
/// on: the day may be read already, so it looks before it blocks.
final class AsceticMonitor: DeviceActivityMonitor {
    override func intervalDidStart(for activity: DeviceActivityName) {
        super.intervalDidStart(for: activity)
        AsceticState.load().apply()
    }
}
