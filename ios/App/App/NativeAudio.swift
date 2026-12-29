import AVFoundation
import Capacitor
import MediaPlayer
import Network

// The apps' own audio player (native-audio.types.ts): one AVPlayer per `id`,
// which changes speed with no gap, where WKWebView's media element stalls.
// The web app keeps all the logic; this only plays and reports each change of
// state as an `audio` event carrying the whole state.

/// What an `audio` event says, as NativeAudioEvent in native-audio.types.ts.
struct AudioEvent: Equatable {
    var id: String
    var seq: Int
    var url: String
    var segment: Int
    var type: String
    var time: Double
    var duration: Double
    var paused: Bool
    var readyState: Int
    var rate: Double

    var dictionary: [String: Any] {
        ["id": id, "seq": seq, "url": url, "segment": segment, "type": type, "time": time, "duration": duration, "paused": paused, "readyState": readyState, "rate": rate]
    }

    /// HTMLMediaElement's: 0 nothing yet, 1 length and seeking known, 4 playing.
    /// A pause the player wasn't asked for: the system's (a call, the route), not
    /// a switch to the next part's stream still loading, nor the stream's end.
    static func systemStopped(wantsPlay: Bool, ready: Bool, atEnd: Bool, switching: Bool) -> Bool {
        wantsPlay && ready && !atEnd && !switching
    }

    static func readyState(itemReady: Bool, playing: Bool) -> Int { itemReady ? (playing ? 4 : 1) : 0 }

    /// Seconds, 0 when unknown, indefinite (a live stream) or negative.
    static func seconds(_ time: CMTime) -> Double {
        let value = time.seconds
        return value.isFinite && value > 0 ? value : 0
    }
}

/// One part of a schedule (NativeSegment in native-audio.types.ts).
struct AudioSegment: Equatable {
    struct Skip: Equatable { var from: Double; var to: Double }
    var url: String
    var start: Double
    var end: Double?
    var skip: Skip?
    var title: String
    var artist: String
    var offset: Double
    var art: CoverArt?
    /// Shown on its own (a +365 day's reading…): the lock screen counts from `start` over it, as the app's card.
    var span: Double?
    /// A +365 day's part: ⏮ ⏭ step through them.
    var tracks = false
    /// Seconds of silence before this segment when the player goes on to it by itself.
    var gap: Double?

    init(
        url: String, start: Double, end: Double? = nil, skip: Skip? = nil, title: String = "", artist: String = "", offset: Double = 0,
        art: CoverArt? = nil
    ) {
        (self.url, self.start, self.end, self.skip) = (url, start, end, skip)
        (self.title, self.artist, self.offset, self.art) = (title, artist, offset, art)
    }

    init?(_ object: [String: Any]) {
        guard let url = object["url"] as? String, let start = (object["start"] as? NSNumber)?.doubleValue else { return nil }
        var skip: Skip?
        if let pair = object["skip"] as? [Any], pair.count == 2, let from = (pair[0] as? NSNumber)?.doubleValue,
            let to = (pair[1] as? NSNumber)?.doubleValue
        {
            skip = Skip(from: from, to: to)
        }
        self.init(
            url: url, start: start, end: (object["end"] as? NSNumber)?.doubleValue, skip: skip,
            title: object["title"] as? String ?? "", artist: object["artist"] as? String ?? "",
            offset: (object["offset"] as? NSNumber)?.doubleValue ?? 0, art: CoverArt(object["art"] as? [String: Any]))
        span = (object["span"] as? NSNumber)?.doubleValue
        gap = (object["gap"] as? NSNumber)?.doubleValue
        tracks = object["tracks"] as? Bool ?? false
    }
}

/// What the player does when a boundary is crossed.
enum BoundaryAction: Equatable {
    case none
    case skip(to: Double)
    case stop(at: Double)
    case playOn(Int)
    case switchTo(Int)
}

/// What to play (NativeSchedule): which segment a position is in, and what each boundary means.
struct AudioSchedule: Equatable {
    var segments: [AudioSegment]
    var length: Double

    /// Boundary observers fire at or just after the time asked: this much early counts as there.
    static let tolerance = 0.05
    /// A next segment of the same stream this near the end is the same play-through.
    static let joinGap = 0.5

    init(segments: [AudioSegment], length: Double) { (self.segments, self.length) = (segments, length) }

    init?(_ object: [String: Any]?) {
        guard let object, let list = object["segments"] as? [[String: Any]] else { return nil }
        segments = list.compactMap(AudioSegment.init)
        length = (object["length"] as? NSNumber)?.doubleValue ?? 0
    }

    /// The first segment of the stream holding the position; -1 none. A segment holds its own end unless the
    /// next one goes on in the same stream from there: a seek clamped to a chapter's end (+15 s, the scrubber's
    /// end) found none, chapters queued after it or not, and the stream played on past the chapter (review).
    func index(url: String, time: Double) -> Int {
        let holding = segments.indices.first { i in
            let s = segments[i]
            let next = segments.indices.contains(i + 1) ? segments[i + 1] : nil
            return s.url == url && time >= s.start - Self.tolerance
                && (s.end.map { end in
                    let continued = next.map { $0.url == s.url && $0.start <= end + Self.tolerance } ?? false
                    return time < end || (!continued && time <= end + Self.tolerance)
                } ?? true)
        }
        // A little before a part's start (a saved place resumed) is that part's: held by none,
        // nothing stopped it at its end (owner: Pv 2 from 725.0, its part from 725.79).
        return holding ?? segments.firstIndex { $0.url == url && time < $0.start && $0.start - time < 5 } ?? -1
    }

    func action(at index: Int, time: Double) -> BoundaryAction {
        guard segments.indices.contains(index) else { return .none }
        let segment = segments[index]
        if let skip = segment.skip, skip.to > skip.from, segment.end.map({ skip.from < $0 }) ?? true,
            time >= skip.from - Self.tolerance, time < skip.to
        {
            return .skip(to: skip.to)
        }
        guard let end = segment.end, time >= end - Self.tolerance else { return .none }
        guard segments.indices.contains(index + 1) else { return .stop(at: end) }
        let next = segments[index + 1]
        return next.url == segment.url && abs(next.start - end) <= Self.joinGap ? .playOn(index + 1) : .switchTo(index + 1)
    }

    /// The segment's end, when nothing plays straight on from it: the item is told to stop there itself.
    func hardEnd(at index: Int) -> Double? {
        guard segments.indices.contains(index), let end = segments[index].end else { return nil }
        if case .playOn = action(at: index, time: end) { return nil }
        return end
    }

    /// The times a boundary observer must watch from `time` on: the segment's end, a skip's start.
    func boundaries(at index: Int, time: Double) -> [Double] {
        guard segments.indices.contains(index) else { return [] }
        let segment = segments[index]
        var times: [Double] = []
        if let skip = segment.skip, skip.from >= time { times.append(skip.from) }
        if let end = segment.end { times.append(end) }
        return times
    }
}

/// A stretch played continuously.
struct Played: Equatable {
    var url: String
    var from: Double
    var to: Double

    var dictionary: [String: Any] { ["url": url, "from": from, "to": to] }
}

/// Records the stretches played: a seek (`close`), another url or a position behind the last one splits.
struct PlayedRecorder {
    private var closed: [Played] = []
    private var open: Played?

    mutating func record(url: String, time: Double) {
        if var stretch = open, stretch.url == url, time >= stretch.to {
            stretch.to = time
            open = stretch
        } else {
            close()
            open = Played(url: url, from: time, to: time)
        }
    }

    mutating func close() {
        if let stretch = open, stretch.to > stretch.from { closed.append(stretch) }
        open = nil
    }

    /// The stretches since the last drain, the open one up to now (it stays open, from there).
    mutating func drain() -> [Played] {
        var out = closed
        closed = []
        if let stretch = open, stretch.to > stretch.from {
            out.append(stretch)
            open?.from = stretch.to
        }
        return out
    }
}

/// The sleep timer's time, counting only while the sound plays (playtest: it
/// ran on through a pause): `left` is what remains, `since` when it last began to count.
struct SleepCountdown {
    var now: () -> Date = Date.init
    private var left: TimeInterval?
    private var since: Date?

    /// A new timer of `seconds` (nil cancels), counting at once when `counting`.
    mutating func set(_ seconds: TimeInterval?, counting: Bool) {
        left = seconds
        since = seconds != nil && counting ? now() : nil
    }

    /// Playing: what is left to wait, or nil when none is set or it already counts.
    mutating func start() -> TimeInterval? {
        guard let left, since == nil else { return nil }
        since = now()
        return left
    }

    /// Paused: what was waited is taken off.
    mutating func stop() {
        guard let began = since, let current = left else { return }
        left = max(0, current - now().timeIntervalSince(began))
        since = nil
    }
}

/// The network seen gone and then back: the only time a held part is loaded again by itself.
final class ReturnWatch {
    private var offline = false

    func update(online: Bool) -> Bool {
        if !online {
            offline = true
            return false
        }
        defer { offline = false }
        return offline
    }
}

/// One player. Used on the main thread only.
final class AudioSlot {
    let id: String
    /// A queue, so the next part's stream can be ready (and sought to its start) before it is due.
    let player = AVQueuePlayer()
    var emit: ((AudioEvent) -> Void)?
    /// What the web asked for, which AVPlayer forgets on pause.
    var rate = 1.0
    var wantsPlay = false
    var ready = false
    /// A seek asked before the item was ready, done once it is.
    var pendingAt: Double?
    var playCalls: [CAPPluginCall] = []
    private(set) var seq = 0
    private(set) var url = ""
    private(set) var schedule: AudioSchedule?
    private(set) var segment = -1
    private var played = PlayedRecorder()
    private var timeObserver: Any?
    private var boundaryObserver: Any?
    private var observations: [NSKeyValueObservation] = []
    private var itemObservation: NSKeyValueObservation?
    private var endObserver: NSObjectProtocol?
    /// The next segment's stream, queued behind the current item and sought to its start.
    /// Queued, the player goes on to it by itself; alone, the item stays at its end, where
    /// the page asleep then finds it (review: dropped, it lost its time and its "ended").
    private var standby: AVPlayerItem? {
        didSet { player.actionAtItemEnd = standby == nil ? .pause : .advance }
    }
    private var standbyIndex = -1
    /// The stream and place queued: a schedule re-sent may put another at the same index (review).
    private var standbyAt: (url: String, start: Double)?
    private var standbyReady = false
    /// The current item came by the schedule (not a first load): its failure keeps the session.
    private var adopted = false
    /// Its stream failed to load (offline) and waits for the network or ▶, paused on its part.
    var held = false
    private var resumeOnReturn = false
    private var monitor: NWPathMonitor?

    init(id: String) {
        self.id = id
        player.automaticallyWaitsToMinimizeStalling = true
        player.actionAtItemEnd = .pause
        // AirPlay as audio, not the URL handed over (owner): handed over, a
        // Mac played the whole stream in its bare player, with no title,
        // art or chapter bounds, and our timers no longer applied.
        player.allowsExternalPlayback = false
        timeObserver = player.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.25, preferredTimescale: 600), queue: .main) {
            [weak self] _ in
            guard let self, self.player.timeControlStatus == .playing else { return }
            self.played.record(url: self.url, time: self.time)
            // Locked or in the background: no page to show it (battery); wake() catches it up.
            guard UIApplication.shared.applicationState != .background else { return }
            self.send("timeupdate")
        }
        observations.append(
            player.observe(\.timeControlStatus, options: [.new]) { [weak self] _, _ in
                DispatchQueue.main.async { self?.statusChanged() }
            })
    }

    var time: Double { AudioEvent.seconds(player.currentTime()) }

    func event(_ type: String, time: Double? = nil) -> AudioEvent {
        let item = player.currentItem
        seq += 1
        return AudioEvent(
            id: id, seq: seq, url: url, segment: segment, type: type, time: time ?? self.time,
            duration: item.map { AudioEvent.seconds($0.duration) } ?? 0,
            paused: !wantsPlay, readyState: AudioEvent.readyState(itemReady: ready, playing: player.timeControlStatus == .playing),
            rate: rate)
    }

    func send(_ type: String, time: Double? = nil) {
        // The 🌙 timer counts while it plays only.
        switch type {
        case "play": armSleep(countdown.start())
        case "pause", "ended":
            countdown.stop()
            sleepWork?.cancel()
            sleepWork = nil
        default: break
        }
        emit?(event(type, time: time))
    }

    /// The state now and the stretches played since the last snapshot.
    func snapshot() -> (AudioEvent, [Played]) {
        if player.timeControlStatus == .playing { played.record(url: url, time: time) }
        return (event("timeupdate"), played.drain())
    }

    /// Ends the stretch being played: at `at`, else where the player is if it plays.
    private func closeStretch(at: Double? = nil) {
        if let at { played.record(url: url, time: at) } else if player.timeControlStatus == .playing {
            played.record(url: url, time: time)
        }
        played.close()
    }

    private func statusChanged() {
        switch player.timeControlStatus {
        case .playing:
            switching = false
            // The lock screen's clock runs from here: told while the stream loaded, it held a stale place.
            updateNowPlaying()
            send("playing")
            let calls = playCalls
            playCalls = []
            calls.forEach { $0.resolve() }
        case .waitingToPlayAtSpecifiedRate:
            if wantsPlay && ready { send("waiting") }
        default:
            // Stopped by the system (interruption, route, the end) rather than asked.
            // Not the moment a switch to the next part's stream leaves it
            // paused while that loads: taken as a stop, nothing started it again
            // (Provérbios 1 stopped in the background, the next file not ready).
            if AudioEvent.systemStopped(wantsPlay: wantsPlay, ready: ready, atEnd: atEnd || atHardEnd, switching: switching) {
                wantsPlay = false
                played.close()
                send("pause")
                // Rejected after the pause, as pause() does: a play() left pending hung the web (review).
                playCalls.forEach { $0.reject("Paused") }
                playCalls = []
                showStopped()
            }
        }
    }

    private(set) var atEnd = false
    /// Paused by a schedule's end, the stream going on past it: a remote ▶ starts the chapter again.
    private(set) var stoppedAtEnd = false
    /// The item the player is on, or is moving to: at a stream's own end the queue hasn't moved yet.
    private weak var attached: AVPlayerItem?
    /// Where the attached item is to start, until it is ready there.
    private var startingAt: Double?
    /// Where the player is, or is to be: still loading, the item's time is 0 or the stream left's, not the
    /// place it starts at (owner: Is 4 played on into Tobit; the lock screen stood still on Is 3).
    /// Not yet moved on to it, `time` is still the ended item's (owner: Pv 2 played past its part).
    private var position: Double {
        pendingAt ?? (ready && player.currentItem === attached ? time : startingAt ?? time)
    }
    /// The current item stopped itself at the end it was told (setHardEnd).
    private var atHardEnd: Bool {
        guard let end = player.currentItem?.forwardPlaybackEndTime, end.isValid else { return false }
        return time >= end.seconds - AudioSchedule.tolerance
    }

    /// Where the current item stops by itself; nil, at the stream's end. Nothing past it is rendered. A pause
    /// from a boundary observer is the likely reason Bluetooth headphones played the jingle after a chapter
    /// (owner): what was already on its way to them still sounded.
    private func setHardEnd(_ seconds: Double?) {
        guard let item = attached else { return }
        // Written only to set one or lift one: written over none, the simulator's player ran on past the stream's end.
        guard seconds != nil || item.forwardPlaybackEndTime.isValid else { return }
        let end = seconds.map { CMTime(seconds: $0, preferredTimescale: 600) } ?? .invalid
        // The same one again (a schedule re-sent mid-play): left alone.
        if item.forwardPlaybackEndTime != end { item.forwardPlaybackEndTime = end }
    }
    /// Moving on to another stream (switchTo) until it plays.
    private var switching = false
    /// The silence before a segment the player went on to by itself: start() waits for it to end.
    private var gapWork: DispatchWorkItem?

    /// Ends a pending gap; true if there was one.
    @discardableResult
    private func cancelGap() -> Bool {
        defer { gapWork?.cancel(); gapWork = nil }
        return gapWork != nil
    }

    /// The gap ended: start only a stream that is loaded and at its start (else firstSeek does).
    static func gapEndsStarting(wantsPlay: Bool, isReady: Bool) -> Bool { wantsPlay && isReady }

    /// Going on by itself into a segment with a gap: paused there (still "playing" to the web and the lock
    /// screen; `switching` keeps the pause from reading as a system stop), started again after the gap.
    private func holdForGap(_ index: Int) {
        guard wantsPlay, let gap = schedule?.segments[index].gap, gap > 0 else { return }
        cancelGap()
        player.pause()
        switching = true
        let work = DispatchWorkItem { [weak self] in
            // Not by segment: the page re-sends the schedule as the player goes on (its
            // current chapter changed), and the index moves with it (review).
            guard let self, self.wantsPlay else { return }
            self.gapWork = nil
            // Not loaded yet: firstSeek starts it at its start, as switchTo does.
            if AudioSlot.gapEndsStarting(wantsPlay: self.wantsPlay, isReady: self.ready) { self.start() }
        }
        gapWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + gap, execute: work)
    }

    private func makeItem(_ source: URL) -> AVPlayerItem {
        let item = AVPlayerItem(url: source)
        item.audioTimePitchAlgorithm = .timeDomain  // pitch kept at any rate
        return item
    }

    func load(url: String, at: Double) {
        let wasPlaying = wantsPlay
        closeStretch()
        wantsPlay = false
        cancelGap()
        stopWatching()
        held = false
        adopted = false
        ready = false
        atEnd = false
        stoppedAtEnd = false
        pendingAt = nil
        itemObservation = nil
        dropStandby()
        removeBoundaries()
        if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
        endObserver = nil
        playCalls.forEach { $0.reject("The stream was replaced") }
        playCalls = []
        player.pause()
        guard !url.isEmpty, let source = URL(string: url) else {
            self.url = ""
            segment = -1
            player.removeAllItems()
            if wasPlaying { send("pause") }
            return
        }
        self.url = url
        let item = makeItem(source)
        player.removeAllItems()
        player.insert(item, after: nil)
        locate(time: at)
        if wasPlaying { send("pause") }
        send("loadstart", time: 0)
        attach(item, at: at)
        refresh()
    }

    /// The end and status of the current item.
    private func attach(_ item: AVPlayerItem, at: Double) {
        attached = item
        startingAt = at
        if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
        endObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) {
            [weak self] _ in
            guard let self else { return }
            LateOutput.partEnded()
            // The segment's end, which the item was told to stop at.
            if item.forwardPlaybackEndTime.isValid, let schedule = self.schedule, let end = schedule.hardEnd(at: self.segment) {
                let next = self.segment + 1
                guard schedule.segments.indices.contains(next), schedule.segments[next].url != self.url else {
                    return self.boundaryHit()
                }
                self.closeStretch(at: end)
                // Told to pause there (a gap follows), or with nothing queued: the queue hasn't moved.
                return self.switchTo(next, advance: self.player.actionAtItemEnd == .pause)
            }
            // The stream's own end, with another stream to go on to: the queue has moved on by itself.
            // Past the schedule (segment -1, a skip to a chain's end): the end, not its first part (review).
            if let schedule = self.schedule, self.segment >= 0, schedule.segments.indices.contains(self.segment + 1),
                schedule.segments[self.segment + 1].url != self.url
            {
                return self.switchTo(self.segment + 1, advance: false)
            }
            self.closeStretch()
            self.wantsPlay = false
            self.atEnd = true
            self.send("ended")
            self.showStopped()
        }
        itemObservation = item.observe(\.status, options: [.initial, .new]) { [weak self] item, _ in
            DispatchQueue.main.async { self?.itemChanged(item, at: at) }
        }
    }

    /// To where the stream is to start, once ready. A seek asked for while
    /// this one is under way (±15 s, a scrub, as it loads) goes on after it:
    /// it was dropped, the stream starting at the first place.
    private func firstSeek(_ item: AVPlayerItem, to target: Double) {
        setHardEnd(nil)
        player.seek(to: CMTime(seconds: target, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) {
            [weak self] _ in
            DispatchQueue.main.async {
                guard let self, item === self.player.currentItem else { return }
                if let again = self.pendingAt {
                    self.pendingAt = nil
                    return self.firstSeek(item, to: again)
                }
                self.ready = true
                self.locate(time: target)
                self.refresh()
                self.send("loadedmetadata")
                self.send("durationchange")
                self.leaveSkip()
                if self.wantsPlay { self.start() }
            }
        }
    }

    private func itemChanged(_ item: AVPlayerItem, at: Double) {
        // A queued stream that failed was dropped from the queue before it was current: still the one attached.
        guard item === player.currentItem || (item.status == .failed && item === attached) else { return }
        switch item.status {
        case .readyToPlay:
            guard !ready else { return }
            let target = pendingAt ?? at
            pendingAt = nil
            firstSeek(item, to: target)
        case .failed:
            if ready || adopted, schedule != nil, segment >= 0 { return hold() }
            // Stopped before it is said (the event read paused: false), and shown stopped: the lock screen
            // kept "playing" with its clock running while the page slept (review).
            closeStretch()
            wantsPlay = false
            switching = false
            send("error")
            let calls = playCalls
            playCalls = []
            calls.forEach { $0.reject(item.error?.localizedDescription ?? "The stream failed to load") }
            showStopped()
        default: break
        }
    }

    /// A stream that won't load (offline) after the session was under way: the part stays the session,
    /// paused with its title and cover, and loads again when the network is back (playing on if it was
    /// playing) or by ▶ (playtest: the session and the headset keys were gone, ▶ started another).
    private func hold() {
        // One failure reported twice: the second read wantsPlay already false, and nothing resumed.
        guard !held else { return }
        let at = position
        closeStretch()
        resumeOnReturn = wantsPlay
        wantsPlay = false
        switching = false
        // A gap pending into this part would stay set, and start() wait on it
        // for ever once the network is back (review), as pause() does.
        cancelGap()
        player.pause()
        ready = false
        startingAt = at
        pendingAt = nil
        held = true
        adopted = true  // a second failure holds it again
        // At the part's place: its stream not loaded reads 0:00, and the page finds the part by it.
        send("pause", time: at)
        playCalls.forEach { $0.reject("Paused") }
        playCalls = []
        send("offline", time: at)
        showStopped()
        watchNetwork()
    }

    private func watchNetwork() {
        stopWatching()
        let back = ReturnWatch()
        let monitor = NWPathMonitor()
        monitor.pathUpdateHandler = { [weak self] path in
            let online = path.status == .satisfied
            DispatchQueue.main.async {
                guard let self, self.monitor === monitor, back.update(online: online) else { return }
                self.wantsPlay = self.resumeOnReturn
                if self.wantsPlay { self.send("play") }
                self.reloadHeld()
            }
        }
        self.monitor = monitor
        monitor.start(queue: .main)
    }

    private func stopWatching() {
        monitor?.cancel()
        monitor = nil
    }

    /// The held part's stream asked for again, from where it was held.
    func reloadHeld() {
        guard held, let source = URL(string: url) else { return }
        held = false
        if wantsPlay { showPlaying() }
        stopWatching()
        dropStandby()
        let item = makeItem(source)
        player.removeAllItems()
        player.insert(item, after: nil)
        atEnd = false
        itemObservation = nil
        attach(item, at: startingAt ?? 0)
    }

    /// Plays from where the stream is, its first word heard: primed first, then at the rate, which waits for
    /// enough to play (automaticallyWaitsToMinimizeStalling). playImmediately ran the clock on through the
    /// silence before the sound came, the first word skipped (owner; ↺15 found it there).
    func start() {
        guard gapWork == nil else { return }
        guard player.rate == 0, player.status == .readyToPlay, player.currentItem?.status == .readyToPlay else {
            player.rate = Float(rate)
            return
        }
        player.preroll(atRate: Float(rate)) { [weak self] _ in
            DispatchQueue.main.async {
                guard let self, self.wantsPlay, self.player.rate == 0 else { return }
                self.player.rate = Float(self.rate)
            }
        }
    }

    func play(_ call: CAPPluginCall) {
        LateOutput.now()
        guard canPlay else { return call.reject("Nothing to play") }
        if player.timeControlStatus == .playing && wantsPlay && !atEnd { return call.resolve() }
        playCalls.append(call)
        resume()
    }

    /// A stream there to play: loaded, or held (offline) to load again.
    var canPlay: Bool { held || (player.currentItem != nil && player.currentItem?.status != .failed) }

    /// Plays on from where it is, the page told ("play"); its own caller checks `canPlay`.
    func resume() {
        if atEnd {
            atEnd = false
            player.seek(to: .zero, toleranceBefore: .zero, toleranceAfter: .zero)
        }
        if player.timeControlStatus == .playing && wantsPlay { return }
        cancelGap()  // asked to play: no waiting
        stoppedAtEnd = false
        if !wantsPlay {
            wantsPlay = true
            send("play")
        }
        if ready { start() }
        reloadHeld()
    }

    private var sleepWork: DispatchWorkItem?
    private var countdown = SleepCountdown()

    /// Pauses after `seconds` of playing as a user's pause does; nil cancels, and a new one replaces.
    func setSleep(_ seconds: Double?) {
        countdown.set(seconds, counting: wantsPlay)
        armSleep(wantsPlay ? seconds : nil)
    }

    private func armSleep(_ seconds: Double?) {
        sleepWork?.cancel()
        sleepWork = nil
        guard let seconds else { return }
        let work = DispatchWorkItem { [weak self] in
            guard let self else { return }
            self.sleepWork = nil
            self.countdown.set(nil, counting: false)
            // Not asked for by a tap: the lock screen kept "playing", its first tap a pause (review).
            let was = self.wantsPlay
            self.pause()
            if was { self.showStopped() }
        }
        sleepWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + max(seconds, 0), execute: work)
    }

    func pause() {
        LateOutput.now()
        let was = wantsPlay
        closeStretch()
        wantsPlay = false
        resumeOnReturn = false
        switching = false
        cancelGap()
        player.pause()
        // "pause" first: a play() rejected before the web hears of the pause
        // read as a failure (the episode dropped, a +365 day ended) on a call.
        if was { send("pause") }
        playCalls.forEach { $0.reject("Paused") }
        playCalls = []
    }

    func seek(_ seconds: Double, done: @escaping () -> Void) {
        atEnd = false
        stoppedAtEnd = false
        let held = cancelGap()
        closeStretch()
        send("seeking", time: seconds)
        guard ready else {
            pendingAt = seconds
            send("seeked", time: seconds)
            return done()
        }
        setHardEnd(nil)
        player.seek(to: CMTime(seconds: seconds, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) {
            [weak self] _ in
            DispatchQueue.main.async {
                self?.locate(time: seconds)
                self?.refresh()
                self?.send("seeked")
                self?.send("timeupdate")
                self?.leaveSkip()
                if held, let self, self.wantsPlay { self.start() }
                done()
            }
        }
    }

    func setRate(_ value: Double) {
        rate = value
        if wantsPlay && ready && player.timeControlStatus != .paused { player.rate = Float(value) }
        send("ratechange")
    }

    // MARK: schedule

    func setSchedule(_ schedule: AudioSchedule?) {
        // A gap under way outlasts a schedule re-sent meanwhile: the page sends one as
        // the player goes on into the next chapter, which cut the breath to nothing.
        self.schedule = schedule
        locate(time: position)
        prepareCovers()
        refresh()
        updateNowPlaying()
    }

    /// Which segment the position is in, from the stream and the position.
    private func locate(time: Double) {
        let found = schedule?.index(url: url, time: time) ?? -1
        guard found != segment else { return }
        segment = found
        updateNowPlaying()
    }

    private func removeBoundaries() {
        if let boundaryObserver { player.removeTimeObserver(boundaryObserver) }
        boundaryObserver = nil
    }

    /// Where the chapter being heard starts in this stream; nil where its first part is in another.
    var chapterStart: Double? {
        guard let schedule, schedule.segments.indices.contains(segment) else { return nil }
        var first = segment
        while first > 0 && schedule.segments[first - 1].title == schedule.segments[segment].title { first -= 1 }
        return schedule.segments[first].url == url ? schedule.segments[first].start : nil
    }

    /// The lock screen's ±15 s (`by`) or scrubber (`to`, in what it shows) over a paused stream, the page
    /// maybe asleep. False where that isn't inside the part shown: the page's to do.
    /// shortcut: no crossing into the part before or after; find its segment here if it's asked for.
    func seekFromRemote(by delta: Double = 0, to shown: Double? = nil) -> Bool {
        guard !wantsPlay, !atEnd, canPlay, let schedule, schedule.segments.indices.contains(segment) else { return false }
        let part = schedule.segments[segment]
        let origin = part.start - (part.span == nil ? part.offset : 0)
        // position, not time: 0 until the item loads.
        let target = shown.map { origin + $0 } ?? position + delta
        let length = player.currentItem.map { AudioEvent.seconds($0.duration) } ?? 0
        guard target >= part.start, target < (part.end ?? length) - AudioSchedule.tolerance else { return false }
        seek(target) { self.showStopped() }
        return true
    }

    /// Boundary observers for what the segment has ahead, and the next stream made ready.
    private func refresh() {
        removeBoundaries()
        guard let schedule, segment >= 0, player.currentItem != nil else {
            setHardEnd(nil)
            return dropStandby()
        }
        // Only ahead of the position: at or past it, leaveSkip and the observers act as before.
        // Not moved on yet, the player's time is the old item's: the new one is at the segment's start.
        let position = player.currentItem === attached ? time : schedule.segments[segment].start
        // And short of the stream's own, known only once ready: told one past it, even lifted later,
        // AVPlayer never said it had ended.
        let length = attached.map { AudioEvent.seconds($0.duration) } ?? 0
        let hard = schedule.hardEnd(at: segment).flatMap {
            position < $0 - AudioSchedule.tolerance && $0 < length - AudioSchedule.tolerance ? $0 : nil
        }
        setHardEnd(hard)
        let times = schedule.boundaries(at: segment, time: position).filter { $0 != hard }.map {
            NSValue(time: CMTime(seconds: $0, preferredTimescale: 600))
        }
        if !times.isEmpty {
            boundaryObserver = player.addBoundaryTimeObserver(forTimes: times, queue: .main) { [weak self] in self?.boundaryHit() }
        }
        let next = segment + 1
        if schedule.segments.indices.contains(next), schedule.segments[next].url != url {
            makeStandby(next)
            // A breath first: advancing by itself, the next chapter sounded before holdForGap paused it
            // (owner: «Ma…», 1.5 s of nothing, then on). The end observer moves the queue on instead.
            // shortcut: a part with no end still advances by itself; give it this too if one is heard to.
            let waits = hard != nil && (schedule.segments[next].gap ?? 0) > 0
            if standby != nil { player.actionAtItemEnd = waits ? .pause : .advance }
        } else {
            dropStandby()
        }
    }

    private func dropStandby() {
        if let standby { player.remove(standby) }
        standby = nil
        standbyIndex = -1
        standbyAt = nil
        standbyReady = false
    }

    /// The standby is the stream and place `index` reads now, as Android checks its own.
    private func standbyHolds(_ index: Int) -> Bool {
        guard standbyIndex == index, let schedule, schedule.segments.indices.contains(index), let standbyAt else { return false }
        let target = schedule.segments[index]
        return standbyAt.url == target.url && standbyAt.start == target.start
    }

    private func makeStandby(_ index: Int) {
        guard !standbyHolds(index), let schedule else { return }
        dropStandby()
        let target = schedule.segments[index]
        guard let source = URL(string: target.url), let current = player.currentItem else { return }
        let item = makeItem(source)
        // Sought before it is queued: a seek once behind the one playing may be what gapped it.
        item.seek(to: CMTime(seconds: target.start, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) {
            [weak self] finished in
            DispatchQueue.main.async {
                if finished, self?.standby === item { self?.standbyReady = true }
            }
        }
        // Behind the item moved on to: at a part's end the queue may not have moved yet, and one
        // put behind the ended item was ahead of the next, and dropped (owner: Pv 2, Pv 3).
        player.insert(item, after: player.items().first { $0 === attached } ?? current)
        standby = item
        standbyIndex = index
        standbyAt = (target.url, target.start)
    }

    func boundaryHit() {
        // From the stream left: at its own end, gone on to the next stream (the end observer), a boundary
        // observer still fired with the old stream's time, read against the new part: 546 s past Is 3's end,
        // it jumped to Is 4, and the player lost its place (owner: Is 3's audio under Is 5, then into Tobit).
        guard let schedule, segment >= 0, player.currentItem === attached else { return }
        let now = time
        switch schedule.action(at: segment, time: now) {
        case .none: break
        case .skip(let to):
            closeStretch()
            player.seek(to: CMTime(seconds: to, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) {
                [weak self] _ in
                DispatchQueue.main.async {
                    self?.refresh()
                    self?.send("timeupdate")
                    self?.boundaryHit()  // the jump may land on the segment's end
                }
            }
        case .stop(let end):
            LateOutput.partEnded()
            closeStretch(at: min(now, end))
            wantsPlay = false
            stoppedAtEnd = true
            player.pause()
            // Stopped: lifted, so a play from here goes on as it did. Sought too, or the item stayed there.
            let lifted = player.currentItem?.forwardPlaybackEndTime.isValid == true
            setHardEnd(nil)
            let stopped = {
                [weak self] in
                guard let self else { return }
                // The pause told first, as pause() does: a play() rejected before it reads as a failure (review).
                self.send("pause", time: end)
                self.playCalls.forEach { $0.reject("Paused") }
                self.playCalls = []
                self.showStopped()
            }
            if lifted || now - end > 0.05 {
                player.seek(to: CMTime(seconds: end, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) { _ in
                    DispatchQueue.main.async(execute: stopped)
                }
            } else {
                stopped()
            }
        case .playOn(let next):
            segment = next
            holdForGap(next)
            enteredSegment(at: schedule.segments[next].start)
        case .switchTo(let next):
            LateOutput.partEnded()
            switchTo(next, advance: true)
        }
    }

    private func switchTo(_ index: Int, advance: Bool) {
        guard let schedule, schedule.segments.indices.contains(index) else { return }
        let target = schedule.segments[index]
        if advance {
            closeStretch(at: schedule.segments.indices.contains(segment) ? schedule.segments[segment].end.map { min(time, $0) } : nil)
        } else {
            played.close()  // the queue moved on: the player's time is the new stream's
        }
        segment = index
        if target.url == url {
            // Not at hand: the same stream, a place on.
            holdForGap(index)
            // Stopped by its end, with no gap to start it again.
            if wantsPlay { switching = true }
            setHardEnd(nil)
            player.seek(to: CMTime(seconds: target.start, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) {
                [weak self] _ in
                DispatchQueue.main.async {
                    guard let self else { return }
                    self.enteredSegment(at: target.start)
                    if self.wantsPlay && self.player.rate == 0 { self.start() }
                }
            }
            return
        }
        // Failed while it waited out a gap, it has left the queue: made anew, its failure holds (review).
        if advance, let standby, standby.status == .failed || !player.items().contains(standby) { dropStandby() }
        let holds = standbyHolds(index)
        let isReady = holds && standbyReady
        // At a stream's own end the queue hasn't moved yet: currentItem is still the old one (review).
        let queued = holds ? standby : nil
        if wantsPlay { switching = true }
        if advance {
            if !holds { makeStandby(index) }
            player.advanceToNextItem()
        }
        standby = nil
        standbyIndex = -1
        standbyAt = nil
        standbyReady = false
        guard let item = advance ? player.currentItem : queued else {
            // Nothing queued to go on to: stopped, said, not left "playing" (review).
            closeStretch()
            wantsPlay = false
            switching = false
            send("ended")
            showStopped()
            return
        }
        url = target.url
        ready = isReady
        atEnd = false
        itemObservation = nil
        pendingAt = nil
        adopted = true
        attach(item, at: target.start)
        holdForGap(index)
        if wantsPlay && isReady { start() }
        enteredSegment(at: target.start)
    }

    /// Landed in a skip («1 a 4» read out), or on the end: acted on now, going on to the next part included,
    /// as no boundary observer fires for a time already passed (review; owner: dragged to the end, it played on).
    private func leaveSkip() {
        guard let schedule, segment >= 0, schedule.action(at: segment, time: time) != .none else { return }
        boundaryHit()
    }

    /// The covers from the part playing on, while the app is open to write them: the lock screen asks
    /// once it's in the background, where a loop can't be written (it then shows the still).
    private func prepareCovers() {
        guard let segments = schedule?.segments, !segments.isEmpty else { return }
        let from = min(max(segment, 0), segments.count - 1)
        CoverMotion.prepare((segments[from...] + segments[..<from]).compactMap(\.art))
    }

    private func enteredSegment(at start: Double) {
        prepareCovers()
        refresh()
        updateNowPlaying()
        send("segment", time: start)
        boundaryHit()  // a skip may begin where it does
    }

    /// Stopped by itself (a call, the headphones out, a day's end) while the
    /// page may sleep: the lock screen shows it paused, and its toggle plays (review).
    func showStopped() {
        NowPlayingCenter.playing = false
        let center = MPNowPlayingInfoCenter.default()
        LateOutput.announce { center.playbackState = .paused }
        if schedule != nil, segment >= 0 { return updateNowPlaying() }
        let stoppedAt = time
        LateOutput.announce {
            guard var info = center.nowPlayingInfo else { return }
            info[MPNowPlayingInfoPropertyPlaybackRate] = 0.0
            info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = stoppedAt
            center.nowPlayingInfo = info
        }
    }

    /// The reverse of showStopped: playing on by itself (the network back after a hold), the lock screen's
    /// toggle must pause, not send a "play" the page ignores (review).
    func showPlaying() {
        NowPlayingCenter.playing = true
        LateOutput.announce { MPNowPlayingInfoCenter.default().playbackState = .playing }
    }

    func updateNowPlaying() {
        guard let schedule, let media = NowPlaying.segment(
            schedule, index: segment, time: position, playing: wantsPlay, rate: rate,
            media: player.currentItem.map { AudioEvent.seconds($0.duration) } ?? 0)
        else { return }
        var info = media.info
        if let artwork = CoverArtRenderer.artwork(media.art) ?? NowPlayingCenter.artwork { info[MPMediaItemPropertyArtwork] = artwork }
        CoverMotion.add(media.art, to: &info)
        LateOutput.announce { MPNowPlayingInfoCenter.default().nowPlayingInfo = info }
    }

    func destroy() {
        setSleep(nil)
        stopWatching()
        if let timeObserver { player.removeTimeObserver(timeObserver) }
        timeObserver = nil
        removeBoundaries()
        dropStandby()
        observations = []
        itemObservation = nil
        if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
        cancelGap()
        playCalls.forEach { $0.reject("Destroyed") }
        playCalls = []
        player.pause()
        player.removeAllItems()
    }
}

/// Gives the audio session back to other apps a moment after nothing plays, unless play comes first. Main thread.
final class SessionRelease {
    let delay: Double
    let deactivate: () -> Void
    private var work: DispatchWorkItem?

    init(
        delay: Double = 1 + LateOutput.tail,
        deactivate: @escaping () -> Void = { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
    ) {
        (self.delay, self.deactivate) = (delay, deactivate)
    }

    /// Deactivates after `delay` if `idle` still holds then; a later call replaces it.
    func schedule(_ idle: @escaping () -> Bool) {
        cancel()
        let work = DispatchWorkItem { [weak self] in
            self?.work = nil
            if idle() { self?.deactivate() }
        }
        self.work = work
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
    }

    func cancel() {
        work?.cancel()
        work = nil
    }

    /// Given back when listening is over, not on a pause: paused, the app stays the one Now Playing
    /// and the headphones' ▶ reach it (owner: unplugged and plugged back, another app played), as Music does.
    static func after(_ event: String) -> Bool { ["ended", "error"].contains(event) }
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
        CAPPluginMethod(name: "setSchedule", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSleep", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "snapshot", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reset", returnType: CAPPluginReturnPromise),
    ]

    private var slots: [String: AudioSlot] = [:]
    private var observing = false
    var release = SessionRelease()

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
            NowPlayingCenter.resume = { [weak self] in self?.resumeFromRemote() ?? false }
            NowPlayingCenter.seek = { [weak self] delta, shown in
                self?.lastPlayed?.seekFromRemote(by: delta, to: shown) ?? false
            }
            self.slots[id]?.destroy()
            let slot = AudioSlot(id: id)
            slot.emit = { [weak self] event in
                self?.notifyListeners("audio", data: event.dictionary)
                // Nothing plays any more: other apps (Spotify) may resume (review), once the page's own
                // pause-then-play (a swap, a chapter tapped) has had its moment, or they start and are cut off.
                if SessionRelease.after(event.type) {
                    self?.release.schedule { [weak self] in self?.slots.values.contains(where: { $0.wantsPlay }) == false }
                }
            }
            self.slots[id] = slot
            call.resolve()
        }
    }

    @objc func load(_ call: CAPPluginCall) {
        let url = call.getString("url") ?? ""
        let at = call.getDouble("at") ?? 0
        with(call) { slot in
            slot.load(url: url, at: at)
            // The player closed (✕): listening is over. A stream still held elsewhere (a preload
            // emptied next to a paused player) keeps the session.
            // Asked as it empties; a card still shown may load its stream again at once, silent.
            if url.isEmpty, self.slots.values.allSatisfy({ $0.url.isEmpty }) {
                self.release.schedule { [weak self] in self?.slots.values.contains(where: { $0.wantsPlay }) == false }
            }
            call.resolve()
        }
    }

    @objc func play(_ call: CAPPluginCall) {
        with(call) { slot in
            // Nothing to play (its load failed): rejected there, and the session left to whoever has it.
            guard slot.canPlay else { return slot.play(call) }
            self.activate()
            self.lastPlayed = slot
            slot.play(call)
        }
    }

    /// Category and mode once, active while something plays.
    private func activate() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .spokenAudio)
        release.cancel()
        try? session.setActive(true)
    }

    /// The stream that played last: the lock screen's and the headphones' ▶ play it on.
    private weak var lastPlayed: AudioSlot?

    /// ▶ from the lock screen or the headphones, the page asleep (paused in the background, WebKit
    /// suspends it, and a "play" sent there went nowhere: owner, headphones back in, another app played).
    /// The paused stream plays on here; the page hears "play" as it wakes. False if there's none.
    func resumeFromRemote() -> Bool {
        // Ended, the page decides what plays (review: replayed from 0:00 off its part, the page knowing nothing).
        guard let slot = lastPlayed, slot.canPlay, !slot.atEnd else { return false }
        if slot.stoppedAtEnd && !slot.wantsPlay { return restart(slot) }
        if !slot.wantsPlay {
            activate()
            slot.resume()
            slot.showPlaying()
        }
        return true
    }

    /// A remote ▶ on a chapter stopped at its end, the stream going on past it: from the chapter's first
    /// part again, as the in-app ▶ does. False where that part is in another stream: the page's to do.
    private func restart(_ slot: AudioSlot) -> Bool {
        guard let start = slot.chapterStart else { return false }
        slot.seek(start) {
            self.activate()
            slot.resume()
            slot.showPlaying()
        }
        return true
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
            // The player closed: listening is over.
            self.release.schedule { [weak self] in self?.slots.values.contains(where: { $0.wantsPlay }) == false }
            call.resolve()
        }
    }

    @objc func setSchedule(_ call: CAPPluginCall) {
        let schedule = AudioSchedule(call.getObject("schedule"))
        with(call) { slot in
            slot.setSchedule(schedule)
            call.resolve()
        }
    }

    @objc func setSleep(_ call: CAPPluginCall) {
        let seconds = call.getDouble("seconds")
        with(call) { slot in
            slot.setSleep(seconds)
            call.resolve()
        }
    }

    @objc func snapshot(_ call: CAPPluginCall) {
        with(call) { slot in
            let (event, played) = slot.snapshot()
            call.resolve(event.dictionary.merging(["played": played.map(\.dictionary)]) { $1 })
        }
    }

    @objc func reset(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.slots.values.forEach { $0.destroy() }
            self.slots = [:]
            // Destroyed without an event: nothing else would give the session back (review).
            self.release.schedule { [weak self] in self?.slots.values.contains(where: { $0.wantsPlay }) == false }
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

    private func pauseAll() {
        for slot in slots.values {
            let was = slot.wantsPlay
            slot.pause()
            if was { slot.showStopped() }
        }
    }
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
    var art: CoverArt?
    /// ⏮ ⏭ through what plays (a +365 day's parts) in place of ±15 s (owner).
    var tracks = false

    /// The skip the buttons make, in seconds.
    static let skipSeconds = 15.0

    init(title: String, artist: String, playing: Bool, position: Double, duration: Double, rate: Double, art: CoverArt? = nil) {
        self.art = art
        (self.title, self.artist, self.playing) = (title, artist, playing)
        (self.position, self.duration, self.rate) = (max(0, position), max(0, duration), rate)
    }

    /// The lock screen's while in a segment: its title, the schedule's length, the position in it.
    /// `media`: the stream's length, for a schedule whose end is unknown (a chapter with no end).
    static func segment(_ schedule: AudioSchedule, index: Int, time: Double, playing: Bool, rate: Double, media: Double = 0) -> NowPlaying? {
        guard schedule.segments.indices.contains(index) else { return nil }
        let segment = schedule.segments[index]
        var media = NowPlaying(
            title: segment.title, artist: segment.artist, playing: playing,
            position: (segment.span == nil ? segment.offset : 0) + (time - segment.start),
            // An open part after others (a chapter in parts): the schedule's length lacks it, the stream has it.
            duration: segment.span
                ?? (segment.end == nil && segment.offset > 0 && media > 0 ? segment.offset + media - segment.start
                    : schedule.length > 0 ? schedule.length : media - segment.start),
            rate: rate, art: segment.art)
        // A day's parts each shown on their own: ⏮ ⏭ step through them.
        media.tracks = segment.tracks
        return media
    }

    init?(_ object: [String: Any]?) {
        guard let object else { return nil }
        func number(_ key: String, _ fallback: Double) -> Double { (object[key] as? NSNumber)?.doubleValue ?? fallback }
        title = object["title"] as? String ?? ""
        artist = object["artist"] as? String ?? ""
        playing = object["playing"] as? Bool ?? false
        position = max(0, number("position", 0))
        duration = max(0, number("duration", 0))
        rate = number("rate", 1)
        art = CoverArt(object["art"] as? [String: Any])
        tracks = object["tracks"] as? Bool ?? false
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
/// A car or Bluetooth speaker plays a second or so behind the phone, and drops what it still holds on
/// hearing «paused» or a new track: the end of a chapter was cut (owner, car radio). So what a part's own end
/// changes is told it that much later. Main thread.
enum LateOutput {
    static let tail = 2.0
    private static var until = Date.distantPast
    private static var pending: [() -> Void] = []

    static func lags(_ outputs: [AVAudioSession.Port]) -> Bool {
        outputs.contains { [.bluetoothA2DP, .bluetoothLE, .bluetoothHFP, .carAudio, .airPlay].contains($0) }
    }

    /// A part has just ended by itself.
    static func partEnded(lagging: Bool = lags(AVAudioSession.sharedInstance().currentRoute.outputs.map(\.portType))) {
        if lagging { until = Date() + tail }
    }

    /// Asked for by someone (play, pause): told at once, anything held first.
    static func now() {
        until = .distantPast
        flush()
    }

    static func announce(_ write: @escaping () -> Void) {
        let wait = until.timeIntervalSinceNow
        guard wait > 0 else {
            flush()
            return write()
        }
        pending.append(write)
        if pending.count == 1 { DispatchQueue.main.asyncAfter(deadline: .now() + wait) { flushWhenDue() } }
    }

    private static func flushWhenDue() {
        let wait = until.timeIntervalSinceNow
        if wait > 0 { return DispatchQueue.main.asyncAfter(deadline: .now() + wait) { flushWhenDue() } }
        flush()
    }

    private static func flush() {
        let writes = pending
        pending = []
        writes.forEach { $0() }
    }
}

final class NowPlayingCenter {
    private let send: (String, [String: Any]) -> Void
    private var wired = false

    init(send: @escaping (String, [String: Any]) -> Void) { self.send = send }

    func update(_ media: NowPlaying?) {
        LateOutput.announce { self.publish(media) }
    }

    private func publish(_ media: NowPlaying?) {
        let commands = MPRemoteCommandCenter.shared()
        wire(commands)
        let all: [MPRemoteCommand] = [
            commands.playCommand, commands.pauseCommand, commands.togglePlayPauseCommand,
            commands.skipBackwardCommand, commands.skipForwardCommand, commands.changePlaybackPositionCommand,
        ]
        all.forEach { $0.isEnabled = media != nil }
        // The lock screen shows ±15 s or ⏮ ⏭, never both: a +365 day's parts
        // take the pair (owner); the app keeps ±15 s.
        let tracks = media?.tracks == true
        commands.skipBackwardCommand.isEnabled = media != nil && !tracks
        commands.skipForwardCommand.isEnabled = media != nil && !tracks
        // ⏮ ⏭ always: a car's buttons send nothing else (owner). With ±15 s on too, the lock screen keeps those.
        commands.previousTrackCommand.isEnabled = media != nil
        commands.nextTrackCommand.isEnabled = media != nil
        let center = MPNowPlayingInfoCenter.default()
        var info = media?.info
        // The Dynamic Island and the lock screen show it: without, nothing.
        if info != nil, let artwork = CoverArtRenderer.artwork(media?.art) ?? Self.artwork { info?[MPMediaItemPropertyArtwork] = artwork }
        if info != nil { CoverMotion.add(media?.art, to: &info!) }
        center.nowPlayingInfo = info
        center.playbackState = media == nil ? .stopped : (media!.playing ? .playing : .paused)
        Self.playing = media?.playing ?? false
    }

    /// What the toggle does: the page's last word, or the player's own stop.
    static var playing = false

    /// Plays the paused stream on natively (NativeAudioPlugin.resumeFromRemote); false if there's none.
    static var resume: (() -> Bool)?

    /// ±15 s (first) or a scrub (second) done natively while paused (AudioSlot.seekFromRemote).
    static var seek: ((Double, Double?) -> Bool)?

    /// The app's icon, as the web's media session used: the bundled web app's.
    static let artwork: MPMediaItemArtwork? = {
        guard
            let path = Bundle.main.path(forResource: "maskable_icon_x512", ofType: "png", inDirectory: "public/icons"),
            let image = UIImage(contentsOfFile: path)
        else { return nil }
        return MPMediaItemArtwork(boundsSize: image.size) { _ in image }
    }()

    private func wire(_ commands: MPRemoteCommandCenter) {
        guard !wired else { return }
        wired = true
        commands.playCommand.addTarget { [weak self] _ in self?.play() ?? .commandFailed }
        commands.pauseCommand.addTarget { [weak self] _ in self?.reply("media-pause") ?? .commandFailed }
        commands.togglePlayPauseCommand.addTarget { [weak self] _ in
            Self.playing ? (self?.reply("media-pause") ?? .commandFailed) : (self?.play() ?? .commandFailed)
        }
        commands.skipBackwardCommand.preferredIntervals = [NSNumber(value: NowPlaying.skipSeconds)]
        commands.skipForwardCommand.preferredIntervals = [NSNumber(value: NowPlaying.skipSeconds)]
        commands.skipBackwardCommand.addTarget { [weak self] _ in self?.skip(-NowPlaying.skipSeconds) ?? .commandFailed }
        commands.skipForwardCommand.addTarget { [weak self] _ in self?.skip(NowPlaying.skipSeconds) ?? .commandFailed }
        commands.previousTrackCommand.addTarget { [weak self] _ in self?.reply("media-previous") ?? .commandFailed }
        commands.nextTrackCommand.addTarget { [weak self] _ in self?.reply("media-next") ?? .commandFailed }
        commands.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let event = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            if Self.seek?(0, event.positionTime) == true { return .success }
            return self?.reply("media-seek", ["seconds": event.positionTime]) ?? .commandFailed
        }
    }

    /// ▶: played on natively where there's a paused stream (the page may be asleep), else asked of the page.
    private func play() -> MPRemoteCommandHandlerStatus {
        if Self.resume?() == true { return .success }
        return reply("media-play")
    }

    /// Done natively or asked of the page, never both: it would skip twice as the page woke.
    private func skip(_ seconds: Double) -> MPRemoteCommandHandlerStatus {
        if Self.seek?(seconds, nil) == true { return .success }
        return reply("media-skip", ["seconds": seconds])
    }

    @discardableResult
    private func reply(_ action: String, _ extra: [String: Any] = [:]) -> MPRemoteCommandHandlerStatus {
        send(action, extra)
        return .success
    }
}
