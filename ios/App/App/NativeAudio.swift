import AVFoundation
import Capacitor
import MediaPlayer

// The apps' own audio player (native-audio.types.ts): one AVPlayer per `id`,
// which changes speed with no gap, where WKWebView's media element stalls.
// The web app keeps all the logic; this only plays and reports each change of
// state as an `audio` event carrying the whole state.

/// What an `audio` event says, as NativeAudioEvent in native-audio.types.ts.
struct AudioEvent: Equatable {
    var id: String
    var type: String
    var time: Double
    var duration: Double
    var paused: Bool
    var readyState: Int
    var rate: Double

    var dictionary: [String: Any] {
        ["id": id, "type": type, "time": time, "duration": duration, "paused": paused, "readyState": readyState, "rate": rate]
    }

    /// HTMLMediaElement's: 0 nothing yet, 1 length and seeking known, 4 playing.
    static func readyState(itemReady: Bool, playing: Bool) -> Int { itemReady ? (playing ? 4 : 1) : 0 }

    /// Seconds, 0 when unknown, indefinite (a live stream) or negative.
    static func seconds(_ time: CMTime) -> Double {
        let value = time.seconds
        return value.isFinite && value > 0 ? value : 0
    }
}

/// One player. Used on the main thread only.
private final class AudioSlot {
    let id: String
    let player = AVPlayer()
    var emit: ((AudioEvent) -> Void)?
    /// What the web asked for, which AVPlayer forgets on pause.
    var rate = 1.0
    var wantsPlay = false
    var ready = false
    /// A seek asked before the item was ready, done once it is.
    var pendingAt: Double?
    var playCalls: [CAPPluginCall] = []
    private var timeObserver: Any?
    private var observations: [NSKeyValueObservation] = []
    private var itemObservation: NSKeyValueObservation?
    private var endObserver: NSObjectProtocol?

    init(id: String) {
        self.id = id
        player.automaticallyWaitsToMinimizeStalling = true
        timeObserver = player.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.25, preferredTimescale: 600), queue: .main) {
            [weak self] _ in
            if self?.player.timeControlStatus == .playing { self?.send("timeupdate") }
        }
        observations.append(
            player.observe(\.timeControlStatus, options: [.new]) { [weak self] _, _ in
                DispatchQueue.main.async { self?.statusChanged() }
            })
    }

    var time: Double { AudioEvent.seconds(player.currentTime()) }

    func event(_ type: String, time: Double? = nil) -> AudioEvent {
        let item = player.currentItem
        return AudioEvent(
            id: id, type: type, time: time ?? self.time,
            duration: item.map { AudioEvent.seconds($0.duration) } ?? 0,
            paused: !wantsPlay, readyState: AudioEvent.readyState(itemReady: ready, playing: player.timeControlStatus == .playing),
            rate: rate)
    }

    func send(_ type: String, time: Double? = nil) { emit?(event(type, time: time)) }

    private func statusChanged() {
        switch player.timeControlStatus {
        case .playing:
            send("playing")
            let calls = playCalls
            playCalls = []
            calls.forEach { $0.resolve() }
        case .waitingToPlayAtSpecifiedRate:
            if wantsPlay && ready { send("waiting") }
        default:
            // Stopped by the system (interruption, route, the end) rather than asked.
            if wantsPlay && ready && !atEnd {
                wantsPlay = false
                send("pause")
            }
        }
    }

    private var atEnd = false

    func load(url: String, at: Double) {
        let wasPlaying = wantsPlay
        wantsPlay = false
        ready = false
        atEnd = false
        pendingAt = nil
        itemObservation = nil
        if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
        endObserver = nil
        playCalls.forEach { $0.reject("The stream was replaced") }
        playCalls = []
        player.pause()
        guard !url.isEmpty, let source = URL(string: url) else {
            player.replaceCurrentItem(with: nil)
            if wasPlaying { send("pause") }
            return
        }
        let item = AVPlayerItem(url: source)
        item.audioTimePitchAlgorithm = .timeDomain  // pitch kept at any rate
        player.replaceCurrentItem(with: item)
        if wasPlaying { send("pause") }
        send("loadstart", time: 0)
        endObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) {
            [weak self] _ in
            guard let self else { return }
            self.wantsPlay = false
            self.atEnd = true
            self.send("ended")
        }
        itemObservation = item.observe(\.status, options: [.initial, .new]) { [weak self] item, _ in
            DispatchQueue.main.async { self?.itemChanged(item, at: at) }
        }
    }

    /// To where the stream is to start, once ready. A seek asked for while
    /// this one is under way (±15 s, a scrub, as it loads) goes on after it:
    /// it was dropped, the stream starting at the first place.
    private func firstSeek(_ item: AVPlayerItem, to target: Double) {
        player.seek(to: CMTime(seconds: target, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) {
            [weak self] _ in
            DispatchQueue.main.async {
                guard let self, item === self.player.currentItem else { return }
                if let again = self.pendingAt {
                    self.pendingAt = nil
                    return self.firstSeek(item, to: again)
                }
                self.ready = true
                self.send("loadedmetadata")
                self.send("durationchange")
                if self.wantsPlay { self.start() }
            }
        }
    }

    private func itemChanged(_ item: AVPlayerItem, at: Double) {
        guard item === player.currentItem else { return }
        switch item.status {
        case .readyToPlay:
            guard !ready else { return }
            let target = pendingAt ?? at
            pendingAt = nil
            firstSeek(item, to: target)
        case .failed:
            send("error")
            let calls = playCalls
            playCalls = []
            calls.forEach { $0.reject(item.error?.localizedDescription ?? "The stream failed to load") }
            wantsPlay = false
        default: break
        }
    }

    func start() { player.playImmediately(atRate: Float(rate)) }

    func play(_ call: CAPPluginCall) {
        guard player.currentItem != nil, player.currentItem?.status != .failed else {
            return call.reject("Nothing to play")
        }
        if atEnd {
            atEnd = false
            player.seek(to: .zero, toleranceBefore: .zero, toleranceAfter: .zero)
        }
        if player.timeControlStatus == .playing && wantsPlay { return call.resolve() }
        playCalls.append(call)
        if !wantsPlay {
            wantsPlay = true
            send("play")
        }
        if ready { start() }
    }

    func pause() {
        let was = wantsPlay
        wantsPlay = false
        player.pause()
        // "pause" first: a play() rejected before the web hears of the pause
        // read as a failure (the episode dropped, a +365 day ended) on a call.
        if was { send("pause") }
        playCalls.forEach { $0.reject("Paused") }
        playCalls = []
    }

    func seek(_ seconds: Double, done: @escaping () -> Void) {
        atEnd = false
        send("seeking", time: seconds)
        guard ready else {
            pendingAt = seconds
            send("seeked", time: seconds)
            return done()
        }
        player.seek(to: CMTime(seconds: seconds, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) {
            [weak self] _ in
            DispatchQueue.main.async {
                self?.send("seeked")
                self?.send("timeupdate")
                done()
            }
        }
    }

    func setRate(_ value: Double) {
        rate = value
        if wantsPlay && ready && player.timeControlStatus != .paused { player.rate = Float(value) }
        send("ratechange")
    }

    func destroy() {
        if let timeObserver { player.removeTimeObserver(timeObserver) }
        timeObserver = nil
        observations = []
        itemObservation = nil
        if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
        playCalls.forEach { $0.reject("Destroyed") }
        playCalls = []
        player.pause()
        player.replaceCurrentItem(with: nil)
    }
}

@objc(NativeAudioPlugin)
public class NativeAudioPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeAudioPlugin"
    public let jsName = "NativeAudio"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "create", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "load", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pause", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "seek", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setRate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setMuted", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "destroy", returnType: CAPPluginReturnPromise),
    ]

    private var slots: [String: AudioSlot] = [:]
    private var observing = false

    /// Runs on the main thread, where the slots live, with the player the call names.
    private func with(_ call: CAPPluginCall, _ body: @escaping (AudioSlot) -> Void) {
        guard let id = call.getString("id") else { return call.reject("id is required") }
        DispatchQueue.main.async {
            guard let slot = self.slots[id] else { return call.reject("No player \(id)") }
            body(slot)
        }
    }

    @objc func create(_ call: CAPPluginCall) {
        guard let id = call.getString("id") else { return call.reject("id is required") }
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.observe()
            self.slots[id]?.destroy()
            let slot = AudioSlot(id: id)
            slot.emit = { [weak self] event in self?.notifyListeners("audio", data: event.dictionary) }
            self.slots[id] = slot
            call.resolve()
        }
    }

    @objc func load(_ call: CAPPluginCall) {
        let url = call.getString("url") ?? ""
        let at = call.getDouble("at") ?? 0
        with(call) { slot in
            slot.load(url: url, at: at)
            call.resolve()
        }
    }

    @objc func play(_ call: CAPPluginCall) {
        with(call) { slot in
            // Category and mode once, active while something plays.
            let session = AVAudioSession.sharedInstance()
            try? session.setCategory(.playback, mode: .spokenAudio)
            try? session.setActive(true)
            slot.play(call)
        }
    }

    @objc func pause(_ call: CAPPluginCall) {
        with(call) { slot in
            slot.pause()
            call.resolve()
        }
    }

    @objc func seek(_ call: CAPPluginCall) {
        let seconds = call.getDouble("seconds") ?? 0
        with(call) { slot in slot.seek(seconds) { call.resolve() } }
    }

    @objc func setRate(_ call: CAPPluginCall) {
        let rate = call.getDouble("rate") ?? 1
        with(call) { slot in
            slot.setRate(rate)
            call.resolve()
        }
    }

    @objc func setMuted(_ call: CAPPluginCall) {
        let muted = call.getBool("muted") ?? false
        with(call) { slot in
            slot.player.isMuted = muted
            call.resolve()
        }
    }

    @objc func destroy(_ call: CAPPluginCall) {
        guard let id = call.getString("id") else { return call.reject("id is required") }
        DispatchQueue.main.async {
            self.slots.removeValue(forKey: id)?.destroy()
            call.resolve()
        }
    }

    /// An interruption or a lost output (headphones out) pauses, as Music does;
    /// nothing resumes by itself.
    private func observe() {
        guard !observing else { return }
        observing = true
        let center = NotificationCenter.default
        center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            if raw.flatMap(AVAudioSession.InterruptionType.init) == .began { self?.pauseAll() }
        }
        center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] note in
            let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
            if raw.flatMap(AVAudioSession.RouteChangeReason.init) == .oldDeviceUnavailable { self?.pauseAll() }
        }
    }

    private func pauseAll() { slots.values.forEach { $0.pause() } }
}

/// What the lock screen and Control Center show, from `NativeChrome.setMedia`
/// (MediaChrome in native-chrome.types.ts); null clears it.
struct NowPlaying: Equatable {
    var title = ""
    var artist = ""
    var playing = false
    var position = 0.0
    var duration = 0.0
    var rate = 1.0

    /// The skip the buttons make, in seconds.
    static let skipSeconds = 15.0

    init?(_ object: [String: Any]?) {
        guard let object else { return nil }
        func number(_ key: String, _ fallback: Double) -> Double { (object[key] as? NSNumber)?.doubleValue ?? fallback }
        title = object["title"] as? String ?? ""
        artist = object["artist"] as? String ?? ""
        playing = object["playing"] as? Bool ?? false
        position = max(0, number("position", 0))
        duration = max(0, number("duration", 0))
        rate = number("rate", 1)
    }

    var info: [String: Any] {
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: title,
            MPMediaItemPropertyArtist: artist,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: duration > 0 ? min(position, duration) : position,
            MPNowPlayingInfoPropertyPlaybackRate: playing ? rate : 0.0,
            MPNowPlayingInfoPropertyDefaultPlaybackRate: rate,
            MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue,
        ]
        if duration > 0 { info[MPMediaItemPropertyPlaybackDuration] = duration }
        return info
    }
}

/// Wires the remote commands once; they stay enabled only while media is set.
final class NowPlayingCenter {
    private let send: (String, [String: Any]) -> Void
    private var wired = false

    init(send: @escaping (String, [String: Any]) -> Void) { self.send = send }

    func update(_ media: NowPlaying?) {
        let commands = MPRemoteCommandCenter.shared()
        wire(commands)
        let all: [MPRemoteCommand] = [
            commands.playCommand, commands.pauseCommand, commands.togglePlayPauseCommand,
            commands.skipBackwardCommand, commands.skipForwardCommand, commands.changePlaybackPositionCommand,
        ]
        all.forEach { $0.isEnabled = media != nil }
        let center = MPNowPlayingInfoCenter.default()
        var info = media?.info
        // The Dynamic Island and the lock screen show it: without, nothing.
        if info != nil, let artwork = Self.artwork { info?[MPMediaItemPropertyArtwork] = artwork }
        center.nowPlayingInfo = info
        center.playbackState = media == nil ? .stopped : (media!.playing ? .playing : .paused)
        playing = media?.playing ?? false
    }

    private var playing = false

    /// The app's icon, as the web's media session used: the bundled web app's.
    private static let artwork: MPMediaItemArtwork? = {
        guard
            let path = Bundle.main.path(forResource: "maskable_icon_x512", ofType: "png", inDirectory: "public/icons"),
            let image = UIImage(contentsOfFile: path)
        else { return nil }
        return MPMediaItemArtwork(boundsSize: image.size) { _ in image }
    }()

    private func wire(_ commands: MPRemoteCommandCenter) {
        guard !wired else { return }
        wired = true
        commands.playCommand.addTarget { [weak self] _ in self?.reply("media-play") ?? .commandFailed }
        commands.pauseCommand.addTarget { [weak self] _ in self?.reply("media-pause") ?? .commandFailed }
        commands.togglePlayPauseCommand.addTarget { [weak self] _ in
            self?.reply(self?.playing == true ? "media-pause" : "media-play") ?? .commandFailed
        }
        commands.skipBackwardCommand.preferredIntervals = [NSNumber(value: NowPlaying.skipSeconds)]
        commands.skipForwardCommand.preferredIntervals = [NSNumber(value: NowPlaying.skipSeconds)]
        commands.skipBackwardCommand.addTarget { [weak self] _ in
            self?.reply("media-skip", ["seconds": -NowPlaying.skipSeconds]) ?? .commandFailed
        }
        commands.skipForwardCommand.addTarget { [weak self] _ in
            self?.reply("media-skip", ["seconds": NowPlaying.skipSeconds]) ?? .commandFailed
        }
        commands.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let event = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            return self?.reply("media-seek", ["seconds": event.positionTime]) ?? .commandFailed
        }
    }

    @discardableResult
    private func reply(_ action: String, _ extra: [String: Any] = [:]) -> MPRemoteCommandHandlerStatus {
        send(action, extra)
        return .success
    }
}
