import AVFoundation
import MediaPlayer
import Capacitor
import XCTest

@testable import App

final class NativeAudioTests: XCTestCase {
    func testReadyStateMapping() {
        XCTAssertEqual(AudioEvent.readyState(itemReady: false, playing: false), 0)
        XCTAssertEqual(AudioEvent.readyState(itemReady: true, playing: false), 1)
        XCTAssertEqual(AudioEvent.readyState(itemReady: true, playing: true), 4)
    }

    func testUnknownDurationIsZero() {
        XCTAssertEqual(AudioEvent.seconds(.indefinite), 0)
        XCTAssertEqual(AudioEvent.seconds(.invalid), 0)
        XCTAssertEqual(AudioEvent.seconds(CMTime(seconds: 12.5, preferredTimescale: 600)), 12.5)
    }

    func testEventDictionaryHasTheContractFields() {
        let event = AudioEvent(id: "a", seq: 4, url: "u", segment: 1, type: "pause", time: 3, duration: 9, paused: true, readyState: 1, rate: 1.5)
        XCTAssertEqual(
            Set(event.dictionary.keys), ["id", "seq", "url", "segment", "type", "time", "duration", "paused", "readyState", "rate"])
    }

    func testNowPlayingInfoIsStoppedWhilePaused() throws {
        let media = try XCTUnwrap(
            NowPlaying(["title": "T", "artist": "A", "playing": false, "position": 40, "duration": 0, "rate": 1.5]))
        XCTAssertEqual(media.info[MPNowPlayingInfoPropertyPlaybackRate] as? Double, 0)
        XCTAssertNil(media.info[MPMediaItemPropertyPlaybackDuration])
        let playing = try XCTUnwrap(NowPlaying(["playing": true, "position": 5, "duration": 3, "rate": 1.5]))
        XCTAssertEqual(playing.info[MPNowPlayingInfoPropertyPlaybackRate] as? Double, 1.5)
        XCTAssertEqual(playing.info[MPNowPlayingInfoPropertyElapsedPlaybackTime] as? Double, 3)
        XCTAssertNil(NowPlaying(nil))
    }

    // MARK: schedule

    private let schedule = AudioSchedule(
        segments: [
            AudioSegment(url: "a", start: 10, end: 20, title: "One", artist: "X", offset: 0),
            AudioSegment(url: "a", start: 20.3, end: 30, skip: .init(from: 24, to: 26), title: "Two", artist: "X", offset: 10),
            AudioSegment(url: "b", start: 5, end: 8, title: "Three", artist: "X", offset: 20),
            AudioSegment(url: "b", start: 50, title: "Four", artist: "X", offset: 23),
        ], length: 100)

    func testSegmentLookupByUrlAndPosition() {
        XCTAssertEqual(schedule.index(url: "a", time: 10), 0)
        XCTAssertEqual(schedule.index(url: "a", time: 19.99), 0)
        XCTAssertEqual(schedule.index(url: "a", time: 25), 1)
        XCTAssertEqual(schedule.index(url: "b", time: 6), 2)
        XCTAssertEqual(schedule.index(url: "b", time: 999), 3)  // no end: the stream's own
        XCTAssertEqual(schedule.index(url: "a", time: 5), -1)
        XCTAssertEqual(schedule.index(url: "c", time: 12), -1)
        // Review: a seek clamped to a chapter's end found none, and played on past it.
        let chapter = AudioSchedule(segments: [AudioSegment(url: "a", start: 10, end: 20, title: "One", artist: "X", offset: 0)], length: 10)
        XCTAssertEqual(chapter.index(url: "a", time: 20), 0)
        if case .stop(let at) = chapter.action(at: 0, time: 20) { XCTAssertEqual(at, 20) } else { XCTFail("no stop at the end") }
    }

    /// Review: with the next chapters queued (continuous play), a seek clamped to a chapter's end found none.
    func testAChaptersEndIsItsOwnUnlessTheStreamGoesOnFromThere() {
        let queued = AudioSchedule(
            segments: [
                AudioSegment(url: "a", start: 10, end: 600, title: "X", artist: "X", offset: 0),
                AudioSegment(url: "b", start: 0, end: 300, title: "Y", artist: "X", offset: 590),
            ], length: 890)
        XCTAssertEqual(queued.index(url: "a", time: 600), 0)
        XCTAssertEqual(queued.action(at: 0, time: 600), .switchTo(1))
        let later = AudioSchedule(
            segments: [
                AudioSegment(url: "a", start: 10, end: 600, title: "X", artist: "X", offset: 0),
                AudioSegment(url: "a", start: 900, end: 1200, title: "Y", artist: "X", offset: 590),
            ], length: 890)
        XCTAssertEqual(later.index(url: "a", time: 600), 0)
        // The same stream going on from there: the end is the next one's start.
        let continued = AudioSchedule(
            segments: [
                AudioSegment(url: "a", start: 10, end: 600, title: "X", artist: "X", offset: 0),
                AudioSegment(url: "a", start: 600, end: 900, title: "Y", artist: "X", offset: 590),
            ], length: 890)
        XCTAssertEqual(continued.index(url: "a", time: 600), 1)
        XCTAssertEqual(continued.index(url: "a", time: 599.99), 0)
    }

    func testAtEndStopsPlaysOnOrSwitches() {
        XCTAssertEqual(schedule.action(at: 0, time: 19.97), .playOn(1))  // same url, 0.3 s on
        XCTAssertEqual(schedule.action(at: 1, time: 30.01), .switchTo(2))  // another url
        XCTAssertEqual(schedule.action(at: 2, time: 8), .switchTo(3))  // same url, far on: a jump
        XCTAssertEqual(schedule.action(at: 0, time: 15), .none)
        let last = AudioSchedule(segments: [AudioSegment(url: "a", start: 0, end: 9)], length: 9)
        XCTAssertEqual(last.action(at: 0, time: 9.2), .stop(at: 9))
        XCTAssertEqual(last.action(at: 0, time: 8), .none)
        XCTAssertEqual(last.action(at: 3, time: 8), .none)
    }

    func testSkipJumpsAtItsStartOnly() {
        XCTAssertEqual(schedule.action(at: 1, time: 24.01), .skip(to: 26))
        XCTAssertEqual(schedule.action(at: 1, time: 23), .none)
        XCTAssertEqual(schedule.action(at: 1, time: 26), .none)
        XCTAssertEqual(schedule.boundaries(at: 1, time: 21), [24, 30])
        XCTAssertEqual(schedule.boundaries(at: 1, time: 27), [30])
        XCTAssertEqual(schedule.boundaries(at: 3, time: 60), [])
    }

    func testScheduleParsesFromTheBridge() throws {
        let parsed = try XCTUnwrap(
            AudioSchedule([
                "length": 50,
                "segments": [
                    ["url": "a", "start": 1, "end": 2, "skip": [1.5, 1.7], "title": "T", "artist": "A", "offset": 3],
                    ["url": "b", "start": 0, "title": "U", "artist": "A", "offset": 4],
                ],
            ]))
        XCTAssertEqual(parsed.segments[0].skip, .init(from: 1.5, to: 1.7))
        XCTAssertNil(parsed.segments[1].end)
        XCTAssertEqual(parsed.length, 50)
        XCTAssertNil(AudioSchedule(nil))
    }

    func testPlayedRecorderSplitsAndDrains() {
        var recorder = PlayedRecorder()
        recorder.record(url: "a", time: 10)
        recorder.record(url: "a", time: 11)
        recorder.record(url: "a", time: 12)
        recorder.close()  // a seek
        recorder.record(url: "a", time: 40)
        recorder.record(url: "a", time: 41)
        recorder.record(url: "b", time: 5)  // another url
        recorder.record(url: "b", time: 6)
        XCTAssertEqual(recorder.drain(), [Played(url: "a", from: 10, to: 12), Played(url: "a", from: 40, to: 41), Played(url: "b", from: 5, to: 6)])
        XCTAssertEqual(recorder.drain(), [])
        recorder.record(url: "b", time: 8)  // the open one went on
        XCTAssertEqual(recorder.drain(), [Played(url: "b", from: 6, to: 8)])
        recorder.record(url: "b", time: 3)  // behind: a jump
        recorder.record(url: "b", time: 4)
        XCTAssertEqual(recorder.drain(), [Played(url: "b", from: 3, to: 4)])
    }

    // AirPlay to a Mac handed the URL over: its bare player, the whole stream.
    func testAirPlaysAsAudioNotTheURLHandedOver() {
        XCTAssertFalse(AudioSlot(id: "s").player.allowsExternalPlayback)
    }

    func testSeqRisesWithEveryEventAndSnapshot() {
        let slot = AudioSlot(id: "s")
        var seen: [Int] = []
        slot.emit = { seen.append($0.seq) }
        slot.send("play")
        slot.send("pause")
        let (event, played) = slot.snapshot()
        XCTAssertEqual(seen, [1, 2])
        XCTAssertEqual(event.seq, 3)
        XCTAssertEqual(event.type, "timeupdate")
        XCTAssertTrue(played.isEmpty)
        slot.destroy()
    }

    /// Review: stopped by a call with the page asleep, the lock screen still
    /// counted and its toggle sent a pause.
    func testAStopByItselfShowsPausedOnTheLockScreen() throws {
        let slot = AudioSlot(id: "s")
        let center = MPNowPlayingInfoCenter.default()
        center.nowPlayingInfo = [MPNowPlayingInfoPropertyPlaybackRate: 1.0, MPNowPlayingInfoPropertyElapsedPlaybackTime: 30.0]
        NowPlayingCenter.playing = true
        slot.showStopped()
        XCTAssertFalse(NowPlayingCenter.playing)
        XCTAssertEqual(center.nowPlayingInfo?[MPNowPlayingInfoPropertyPlaybackRate] as? Double, 0)
        center.nowPlayingInfo = nil
        slot.destroy()
    }

    /// Review: held offline, the lock screen showed paused; the network back played on, and its first toggle
    /// sent a "play" the page ignored.
    func testAHeldPartResumingShowsPlayingOnTheLockScreen() {
        let slot = AudioSlot(id: "zr")
        defer { slot.destroy() }
        slot.load(url: "https://example.com/a.mp3", at: 0)
        slot.held = true
        slot.wantsPlay = true
        NowPlayingCenter.playing = false
        slot.reloadHeld()
        XCTAssertTrue(NowPlayingCenter.playing)
        XCTAssertEqual(MPNowPlayingInfoCenter.default().playbackState, .playing)
    }

    /// Review: the failed item dropped from the queue, ▶ said "Nothing to play" and the session was lost.
    func testAHeldSlotWithNothingQueuedCanStillPlay() {
        let slot = AudioSlot(id: "ze")
        defer { slot.destroy() }
        slot.load(url: "https://example.com/a.mp3", at: 0)
        slot.held = true
        slot.player.removeAllItems()
        XCTAssertTrue(slot.canPlay)
    }

    func testNowPlayingPerSegment() throws {
        let media = try XCTUnwrap(NowPlaying.segment(schedule, index: 1, time: 22.3, playing: true, rate: 1.5))
        XCTAssertEqual(media.title, "Two")
        XCTAssertEqual(media.info[MPMediaItemPropertyPlaybackDuration] as? Double, 100)
        XCTAssertEqual(try XCTUnwrap(media.info[MPNowPlayingInfoPropertyElapsedPlaybackTime] as? Double), 12, accuracy: 0.001)
        XCTAssertEqual(media.info[MPNowPlayingInfoPropertyPlaybackRate] as? Double, 1.5)
        XCTAssertNil(NowPlaying.segment(schedule, index: -1, time: 0, playing: false, rate: 1))
    }

    /// Owner: a +365 day's stage on the lock screen as on the app's card.
    func testNowPlayingShowsASpannedSegmentOnItsOwn() throws {
        let reading = try XCTUnwrap(AudioSegment(["url": "a", "start": 10, "offset": 100, "span": 8, "tracks": true]))
        let media = try XCTUnwrap(
            NowPlaying.segment(AudioSchedule(segments: [reading], length: 500), index: 0, time: 17.5, playing: true, rate: 1))
        XCTAssertEqual(media.info[MPMediaItemPropertyPlaybackDuration] as? Double, 8)
        // A chapter with no end: the stream's length past its start, not 0 (review).
        let open = try XCTUnwrap(AudioSegment(["url": "a", "start": 10, "offset": 0]))
        let chapter = try XCTUnwrap(
            NowPlaying.segment(AudioSchedule(segments: [open], length: 0), index: 0, time: 17.5, playing: true, rate: 1, media: 300))
        XCTAssertEqual(chapter.info[MPMediaItemPropertyPlaybackDuration] as? Double, 290)
        // Review: a chapter in parts, its last one open, counted the earlier parts alone.
        let last = try XCTUnwrap(AudioSegment(["url": "b", "start": 10, "offset": 100]))
        let parts = try XCTUnwrap(
            NowPlaying.segment(AudioSchedule(segments: [last], length: 100), index: 0, time: 17.5, playing: true, rate: 1, media: 300))
        XCTAssertEqual(parts.info[MPMediaItemPropertyPlaybackDuration] as? Double, 390)
        XCTAssertEqual(try XCTUnwrap(media.info[MPNowPlayingInfoPropertyElapsedPlaybackTime] as? Double), 7.5, accuracy: 0.001)
        // A day's parts: ⏮ ⏭ on the lock screen (owner); a chapter's parts keep ±15 s.
        XCTAssertTrue(media.tracks)
        // Review: a queued chapter has a span too, and is no day's part.
        let queued = try XCTUnwrap(AudioSegment(["url": "a", "start": 0, "span": 8]))
        XCTAssertFalse(try XCTUnwrap(
            NowPlaying.segment(AudioSchedule(segments: [queued], length: 8), index: 0, time: 1, playing: true, rate: 1)).tracks)
        XCTAssertFalse(try XCTUnwrap(NowPlaying.segment(schedule, index: 1, time: 22.3, playing: true, rate: 1)).tracks)
        XCTAssertTrue(try XCTUnwrap(NowPlaying(["title": "t", "tracks": true])).tracks)
    }

    // Provérbios 1 in the background: the switch to the next part's stream,
    // not yet loaded, paused the player a moment, and that read as a stop.
    func testASwitchStillLoadingIsNoStop() {
        XCTAssertTrue(AudioEvent.systemStopped(wantsPlay: true, ready: true, atEnd: false, switching: false))
        XCTAssertFalse(AudioEvent.systemStopped(wantsPlay: true, ready: true, atEnd: false, switching: true))
        XCTAssertFalse(AudioEvent.systemStopped(wantsPlay: false, ready: true, atEnd: false, switching: false))
        XCTAssertFalse(AudioEvent.systemStopped(wantsPlay: true, ready: true, atEnd: true, switching: false))
    }

    // MARK: queue

    /// A silent one-second WAV, written to disk: the queue is driven with real items, no bundled media.
    private func silence(_ name: String) throws -> URL {
        let rate = 8000
        var data = Data()
        func put<T: FixedWidthInteger>(_ value: T) { withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) } }
        data.append(contentsOf: Array("RIFF".utf8)); put(UInt32(36 + rate))
        data.append(contentsOf: Array("WAVEfmt ".utf8)); put(UInt32(16)); put(UInt16(1)); put(UInt16(1))
        put(UInt32(rate)); put(UInt32(rate)); put(UInt16(1)); put(UInt16(8))
        data.append(contentsOf: Array("data".utf8)); put(UInt32(rate))
        data.append(Data(repeating: 128, count: rate))
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString)-\(name).wav")
        try data.write(to: url)
        addTeardownBlock { try? FileManager.default.removeItem(at: url) }
        return url
    }

    /// Review: the part switch had no test. A's end moves the queue to the standby B, which becomes the
    /// current item; with nothing queued behind it the player pauses at the end again.
    func testTheEndOfOnePartPlaysOnInTheQueuedNext() throws {
        let a = try silence("a"), b = try silence("b")
        let slot = AudioSlot(id: "q")
        defer { slot.destroy() }
        let moved = expectation(description: "segment 1")
        let ended = expectation(description: "B's own end")
        var movedUrl: String?
        slot.emit = { event in
            if event.type == "segment", event.segment == 1 { movedUrl = event.url; moved.fulfill() }
            if event.type == "ended" { ended.fulfill() }
        }
        slot.load(url: a.absoluteString, at: 0)
        slot.setSchedule(
            AudioSchedule(
                segments: [
                    AudioSegment(url: a.absoluteString, start: 0, title: "A", artist: "X", offset: 0),
                    AudioSegment(url: b.absoluteString, start: 0, title: "B", artist: "X", offset: 1),
                ], length: 2))
        slot.wantsPlay = true
        slot.start()
        wait(for: [moved], timeout: 20)
        XCTAssertEqual(movedUrl, b.absoluteString)
        // The queue moves on just after the end is posted: give it a beat.
        let advanced = expectation(description: "advanced")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { advanced.fulfill() }
        wait(for: [advanced], timeout: 5)
        XCTAssertEqual((slot.player.currentItem?.asset as? AVURLAsset)?.url, b)
        XCTAssertEqual(slot.player.actionAtItemEnd, .pause)
        // Watched on B, not on A that ended: B's own end is said (review).
        wait(for: [ended], timeout: 20)
    }

    /// Owner: with continuous play, dragged to the end the chapter played on past it: a boundary observer
    /// never fires for a time already passed, and only an end that stops was acted on.
    func testASeekToAnEndThatGoesOnGoesOn() throws {
        let a = try silence("sa"), b = try silence("sb")
        let slot = AudioSlot(id: "s")
        defer { slot.destroy() }
        let ready = expectation(description: "ready")
        let moved = expectation(description: "segment 1")
        slot.emit = { event in
            if event.type == "loadedmetadata" { ready.fulfill() }
            if event.type == "segment", event.segment == 1 { moved.fulfill() }
        }
        slot.load(url: a.absoluteString, at: 0)
        slot.setSchedule(
            AudioSchedule(
                segments: [
                    AudioSegment(url: a.absoluteString, start: 0, end: 0.5, title: "A", artist: "X", offset: 0),
                    AudioSegment(url: b.absoluteString, start: 0, title: "B", artist: "X", offset: 0.5),
                ], length: 1.5))
        wait(for: [ready], timeout: 20)
        slot.seek(0.5) {}
        wait(for: [moved], timeout: 5)
    }

    /// Review: paused and the page asleep, the lock screen's ±15 s and scrubber did nothing.
    func testARemoteSkipCountsFromTheAskedPlaceWhileLoading() throws {
        let a = try silence("rl")
        let slot = AudioSlot(id: "rl")
        defer { slot.destroy() }
        let sought = expectation(description: "sought")
        sought.assertForOverFulfill = false
        slot.emit = { if $0.type == "loadedmetadata" { sought.fulfill() } }
        slot.load(url: a.absoluteString, at: 0.4)
        slot.setSchedule(AudioSchedule(
            segments: [AudioSegment(url: a.absoluteString, start: 0, end: 0.9, title: "A", artist: "X", offset: 0)], length: 1))
        XCTAssertTrue(slot.seekFromRemote(by: 0.2))
        wait(for: [sought], timeout: 20)
        RunLoop.main.run(until: Date().addingTimeInterval(0.5))
        XCTAssertEqual(AudioEvent.seconds(slot.player.currentTime()), 0.6, accuracy: 0.05)
    }

    func testARemoteSeekMovesAPausedStreamWithinItsPart() throws {
        let a = try silence("rs")
        let slot = AudioSlot(id: "rs")
        defer { slot.destroy() }
        let ready = expectation(description: "ready")
        let sought = expectation(description: "sought")
        var seeks = 0
        slot.emit = { event in
            if event.type == "loadedmetadata" { ready.fulfill() }
            if event.type == "seeked" { seeks += 1; if seeks == 1 { sought.fulfill() } }
        }
        slot.load(url: a.absoluteString, at: 0)
        slot.setSchedule(AudioSchedule(
            segments: [AudioSegment(url: a.absoluteString, start: 0, end: 0.8, title: "A", artist: "X", offset: 2)], length: 3))
        wait(for: [ready], timeout: 20)
        // The scrubber reads in the chapter's time, 2 s of it before this part.
        XCTAssertTrue(slot.seekFromRemote(to: 2.4))
        wait(for: [sought], timeout: 5)
        XCTAssertEqual(AudioEvent.seconds(slot.player.currentTime()), 0.4, accuracy: 0.05)
        // Outside the part: the page's to do.
        XCTAssertFalse(slot.seekFromRemote(by: 15))
        XCTAssertFalse(slot.seekFromRemote(to: 1))
        slot.wantsPlay = true
        XCTAssertFalse(slot.seekFromRemote(by: -0.1))
    }

    /// Review: a schedule re-sent with another stream after the current one kept the old standby
    /// queued, and the player went on into it, named as the new one.
    func testAScheduleResentWithAnotherNextQueuesThatStream() throws {
        let a = try silence("ra"), b = try silence("rb"), c = try silence("rc")
        let slot = AudioSlot(id: "r")
        defer { slot.destroy() }
        slot.load(url: a.absoluteString, at: 0)
        let first = AudioSegment(url: a.absoluteString, start: 0, title: "A", artist: "X", offset: 0)
        func queued() -> URL? { (slot.player.items().dropFirst().first?.asset as? AVURLAsset)?.url }
        slot.setSchedule(
            AudioSchedule(
                segments: [first, AudioSegment(url: b.absoluteString, start: 0, title: "B", artist: "X", offset: 1)],
                length: 2))
        XCTAssertEqual(queued(), b)
        slot.setSchedule(
            AudioSchedule(
                segments: [first, AudioSegment(url: c.absoluteString, start: 0, title: "C", artist: "X", offset: 1)],
                length: 2))
        XCTAssertEqual(queued(), c)
        XCTAssertEqual(slot.player.items().count, 2)
    }

    /// Owner: Is 4 played on into Tobit. A schedule re-sent while the next stream still loaded read
    /// that item's time, 0 and not yet its start: no segment held it, and nothing stopped it at Is 4's end.
    func testAScheduleResentWhileTheStreamLoadsKeepsItsSegment() throws {
        let b = try silence("lb")
        let slot = AudioSlot(id: "l")
        defer { slot.destroy() }
        let segment = AudioSegment(url: b.absoluteString, start: 0.5, end: 0.9, title: "B", artist: "X", offset: 0.3)
        slot.load(url: b.absoluteString, at: 0.5)
        slot.setSchedule(AudioSchedule(segments: [segment], length: 0.7))
        XCTAssertEqual(slot.segment, 0)
        // The lock screen told its start, not the loading item's 0 (owner: it stood still on Is 3).
        let elapsed = MPNowPlayingInfoCenter.default().nowPlayingInfo?[MPNowPlayingInfoPropertyElapsedPlaybackTime] as? Double
        XCTAssertEqual(try XCTUnwrap(elapsed), 0.3, accuracy: 0.01)
    }

    /// Owner: Is 3's audio under Is 5. A boundary fired from the stream left, once the player had gone on to
    /// the next one, read the old time against the new part and jumped on: only the attached stream's count.
    func testABoundaryFromAnotherItemThanTheAttachedOneIsIgnored() throws {
        let a = try silence("ba"), b = try silence("bb"), c = try silence("bc")
        let slot = AudioSlot(id: "b")
        defer { slot.destroy() }
        slot.load(url: a.absoluteString, at: 0)
        slot.setSchedule(
            AudioSchedule(
                segments: [
                    AudioSegment(url: a.absoluteString, start: 0, end: 0, title: "A", artist: "X", offset: 0),
                    AudioSegment(url: b.absoluteString, start: 0, title: "B", artist: "X", offset: 0),
                ], length: 0))
        XCTAssertEqual(slot.segment, 0)
        // Another item in front of the one attached, as the queue at a stream's end.
        slot.player.replaceCurrentItem(with: AVPlayerItem(url: c))
        slot.boundaryHit()
        XCTAssertEqual(slot.segment, 0)
    }

    /// Owner (Pv 2, Pv 3): a part's end is told before the queue moves on; the part after next, queued
    /// then, went in ahead of the next one and was dropped, so nothing followed that part's end.
    func testThePartAfterNextIsQueuedBehindTheNextOne() throws {
        let a = try silence("qa"), b = try silence("qb"), c = try silence("qc")
        let slot = AudioSlot(id: "n")
        defer { slot.destroy() }
        let ready = expectation(description: "ready")
        slot.emit = { if $0.type == "loadedmetadata" { ready.fulfill() } }
        slot.load(url: a.absoluteString, at: 0)
        slot.setSchedule(
            AudioSchedule(
                segments: [a, b, c].enumerated().map { i, url in
                    AudioSegment(url: url.absoluteString, start: 0, end: 0.5, title: "T", artist: "X", offset: Double(i) / 2)
                }, length: 1.5))
        wait(for: [ready], timeout: 20)
        // The end as AVPlayer posts it: the item that ended still current.
        NotificationCenter.default.post(name: .AVPlayerItemDidPlayToEndTime, object: slot.player.currentItem)
        let posted = expectation(description: "handled")
        DispatchQueue.main.async { posted.fulfill() }
        wait(for: [posted], timeout: 5)
        XCTAssertEqual(slot.segment, 1)
        XCTAssertEqual(slot.player.items().map { ($0.asset as? AVURLAsset)?.url }, [a, b, c])
    }

    /// Owner (Pv 2): the schedule re-sent before the queue had moved on read the ended item's time as a
    /// place in the next stream; no segment held it, and that stream played on past its end.
    func testAScheduleResentBeforeTheQueueMovesKeepsTheNewSegment() throws {
        let a = try silence("ma"), b = try silence("mb")
        let slot = AudioSlot(id: "m")
        defer { slot.destroy() }
        let schedule = AudioSchedule(
            segments: [
                AudioSegment(url: a.absoluteString, start: 0, end: 0.5, title: "T", artist: "X", offset: 0),
                AudioSegment(url: b.absoluteString, start: 0.1, end: 0.3, title: "T", artist: "X", offset: 0.5),
            ], length: 0.7)
        let moved = expectation(description: "segment 1")
        moved.assertForOverFulfill = false
        var segment: Int?
        let ready = expectation(description: "ready")
        slot.emit = { event in
            if event.type == "loadedmetadata" { ready.fulfill() }
            // Said as the end is handled, the queue still on the ended item: the page's answer, at its worst.
            guard event.type == "segment", segment == nil else { return }
            XCTAssertEqual((slot.player.currentItem?.asset as? AVURLAsset)?.url, a, "the queue moved: nothing is tested")
            slot.setSchedule(schedule)
            segment = slot.segment
            moved.fulfill()
        }
        slot.load(url: a.absoluteString, at: 0)
        slot.setSchedule(schedule)
        wait(for: [ready], timeout: 20)
        // The end as AVPlayer posts it, not by playing to it: a slow runner's queue had moved on first.
        slot.seek(0.4) {}
        let sought = expectation(description: "sought")
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { sought.fulfill() }
        wait(for: [sought], timeout: 5)
        NotificationCenter.default.post(name: .AVPlayerItemDidPlayToEndTime, object: slot.player.currentItem)
        wait(for: [moved], timeout: 5)
        XCTAssertEqual(segment, 1)
    }

    func testAPlaceJustBeforeAPartsStartIsThatParts() {
        let schedule = AudioSchedule(
            segments: [
                AudioSegment(url: "a", start: 10, end: 20, title: "T", artist: "X", offset: 0),
                AudioSegment(url: "b", start: 725.79, end: 760.6, title: "T", artist: "X", offset: 10),
            ], length: 45)
        XCTAssertEqual(schedule.index(url: "b", time: 725.0), 1)
        XCTAssertEqual(schedule.action(at: 1, time: 725.0), BoundaryAction.none)
        XCTAssertEqual(schedule.index(url: "b", time: 800), -1)
    }

    func testAGapHoldsTheNextPartBeforeItPlaysOn() throws {
        let a = try silence("ga"), b = try silence("gb")
        let slot = AudioSlot(id: "g")
        defer { slot.destroy() }
        let moved = expectation(description: "segment 1")
        var pauses = 0
        slot.emit = { event in
            if event.type == "pause" { pauses += 1 }
            if event.type == "segment", event.segment == 1 { moved.fulfill() }
        }
        slot.load(url: a.absoluteString, at: 0)
        var second = AudioSegment(url: b.absoluteString, start: 0, title: "B", artist: "X", offset: 1)
        second.gap = 1.0
        slot.setSchedule(
            AudioSchedule(
                segments: [AudioSegment(url: a.absoluteString, start: 0, title: "A", artist: "X", offset: 0), second], length: 2))
        slot.wantsPlay = true
        slot.start()
        wait(for: [moved], timeout: 20)
        // The page re-sends its schedule as the player goes on (B now its chapter): the
        // breath holds through it (review: it cut the gap to nothing).
        var resent = second
        resent.title = "B again"
        slot.setSchedule(AudioSchedule(segments: [resent], length: 1))
        let held = expectation(description: "held")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { held.fulfill() }
        wait(for: [held], timeout: 5)
        XCTAssertEqual(slot.player.rate, 0)
        XCTAssertTrue(slot.wantsPlay)
        let resumed = expectation(description: "resumed")
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { resumed.fulfill() }
        wait(for: [resumed], timeout: 5)
        // B is silent and short: playing, or already at its end, but not held.
        XCTAssertTrue(slot.player.rate > 0 || slot.player.timeControlStatus != .paused || !slot.wantsPlay)
        XCTAssertEqual(pauses, 0)
    }

    /// The owner's Bluetooth headphones played the jingle after a chapter: the item itself stops at the end.
    func testAChaptersEndIsTheItemsOwn() throws {
        let a = try silence("end")
        let slot = AudioSlot(id: "e")
        defer { slot.destroy() }
        let paused = expectation(description: "paused")
        var at: Double?
        var ended = 0
        // Told once the stream's length is known.
        var told: Double?
        let over = expectation(description: "the stream's end")
        slot.emit = { event in
            if event.type == "timeupdate", let end = slot.player.currentItem?.forwardPlaybackEndTime, end.isValid { told = end.seconds }
            if event.type == "pause", at == nil { at = event.time; paused.fulfill() }
            if event.type == "ended" { ended += 1; over.fulfill() }
        }
        slot.load(url: a.absoluteString, at: 0)
        slot.setSchedule(AudioSchedule(segments: [AudioSegment(url: a.absoluteString, start: 0, end: 0.6, title: "A", artist: "X", offset: 0)], length: 0.6))
        slot.wantsPlay = true
        slot.start()
        wait(for: [paused], timeout: 20)
        XCTAssertEqual(at, 0.6)
        XCTAssertEqual(slot.time, 0.6, accuracy: 0.01)
        XCTAssertFalse(slot.wantsPlay)
        XCTAssertEqual(ended, 0)
        // Lifted: a play from here goes on into the stream, as before.
        XCTAssertEqual(slot.player.currentItem?.forwardPlaybackEndTime.isValid, false)
        XCTAssertEqual(told ?? 0, 0.6, accuracy: 0.002)
        slot.wantsPlay = true
        slot.start()
        wait(for: [over], timeout: 20)
        XCTAssertEqual(slot.time, 1, accuracy: 0.05)
    }

    func testAStreamShorterThanTheChaptersEndStillSaysItEnded() throws {
        let a = try silence("short")
        let slot = AudioSlot(id: "s")
        defer { slot.destroy() }
        let ended = expectation(description: "ended")
        slot.emit = { if $0.type == "ended" { ended.fulfill() } }
        slot.load(url: a.absoluteString, at: 0)
        slot.setSchedule(AudioSchedule(segments: [AudioSegment(url: a.absoluteString, start: 0, end: 5, title: "A", artist: "X", offset: 0)], length: 5))
        slot.wantsPlay = true
        slot.start()
        wait(for: [ended], timeout: 20)
    }

    func testAnEndWithAPlaceFurtherOnInTheStreamGoesOnThere() throws {
        for gap in [nil, 0.3] as [Double?] {
            let a = try silence("on")
            let slot = AudioSlot(id: "o")
            defer { slot.destroy() }
            let moved = expectation(description: "segment 1")
            let stopped = expectation(description: "second end")
            var pauses = 0
            slot.emit = { event in
                if event.type == "segment", event.segment == 1 { moved.fulfill() }
                if event.type == "pause" { pauses += 1; stopped.fulfill() }
            }
            slot.load(url: a.absoluteString, at: 0)
            var second = AudioSegment(url: a.absoluteString, start: 0.7, end: 0.9, title: "B", artist: "X", offset: 0.2)
            second.gap = gap
            slot.setSchedule(
                AudioSchedule(segments: [AudioSegment(url: a.absoluteString, start: 0, end: 0.1, title: "A", artist: "X", offset: 0), second], length: 0.4))
            slot.wantsPlay = true
            slot.start()
            wait(for: [moved, stopped], timeout: 20)
            XCTAssertEqual(slot.time, 0.9, accuracy: 0.01)
            XCTAssertEqual(pauses, 1)
        }
    }

    func testAChaptersEndGoesOnToTheNextStream() throws {
        let a = try silence("na"), b = try silence("nb")
        let slot = AudioSlot(id: "n")
        defer { slot.destroy() }
        let stopped = expectation(description: "B's end")
        var urls: [String] = []
        slot.emit = { event in
            if event.type == "segment" {
                urls.append(event.url)
                // In the gap: the next stream is held at its start.
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { XCTAssertEqual(slot.time, 0, accuracy: 0.05) }
            }
            if event.type == "pause" { stopped.fulfill() }
        }
        slot.load(url: a.absoluteString, at: 0)
        var second = AudioSegment(url: b.absoluteString, start: 0, end: 0.5, title: "B", artist: "X", offset: 0.4)
        second.gap = 0.3
        slot.setSchedule(
            AudioSchedule(segments: [AudioSegment(url: a.absoluteString, start: 0, end: 0.4, title: "A", artist: "X", offset: 0), second], length: 0.9))
        slot.wantsPlay = true
        slot.start()
        wait(for: [stopped], timeout: 20)
        XCTAssertEqual(urls, [b.absoluteString])
        XCTAssertEqual(slot.time, 0.5, accuracy: 0.01)
    }

    /// Owner: the next chapter's first syllable, then the breath. Queued to advance by itself, it sounded.
    func testAQueuedPartWithAGapDoesNotAdvanceByItself() throws {
        let a = try silence("qa"), b = try silence("qb")
        let slot = AudioSlot(id: "w")
        defer { slot.destroy() }
        let first = AudioSegment(url: a.absoluteString, start: 0, end: 0.4, title: "A", artist: "X", offset: 0)
        var second = AudioSegment(url: b.absoluteString, start: 0, title: "B", artist: "X", offset: 0.4)
        second.gap = 1.5
        slot.load(url: a.absoluteString, at: 0)
        slot.setSchedule(AudioSchedule(segments: [first, second], length: 1))
        let ready = expectation(description: "ready")
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { ready.fulfill() }
        wait(for: [ready], timeout: 5)
        XCTAssertEqual(slot.player.items().count, 2)
        XCTAssertEqual(slot.player.actionAtItemEnd, .pause)
        // Re-sent with the two played as one: on by itself again.
        second.gap = nil
        slot.setSchedule(AudioSchedule(segments: [first, second], length: 1))
        XCTAssertEqual(slot.player.actionAtItemEnd, .advance)
    }

    /// Review: a gap ending on a stream not loaded yet started it at the file start.
    func testAGapEndStartsOnlyAReadyStream() {
        XCTAssertTrue(AudioSlot.gapEndsStarting(wantsPlay: true, isReady: true))
        XCTAssertFalse(AudioSlot.gapEndsStarting(wantsPlay: true, isReady: false))
        XCTAssertFalse(AudioSlot.gapEndsStarting(wantsPlay: false, isReady: true))
    }

    /// Review: a stream that failed to load stopped without saying so: the error read paused: false.
    func testAFailedStreamIsSaidStopped() throws {
        let bad = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).wav")
        try Data("not audio".utf8).write(to: bad)
        addTeardownBlock { try? FileManager.default.removeItem(at: bad) }
        let slot = AudioSlot(id: "f")
        defer { slot.destroy() }
        let failed = expectation(description: "error")
        var paused: Bool?
        slot.emit = { event in
            if event.type == "error" { paused = event.paused; failed.fulfill() }
        }
        slot.load(url: bad.absoluteString, at: 0)
        slot.wantsPlay = true
        wait(for: [failed], timeout: 20)
        XCTAssertEqual(paused, true)
        XCTAssertFalse(slot.wantsPlay)
    }

    func testAHeldPartLoadsAgainOnlyWhenTheNetworkComesBack() {
        let watch = ReturnWatch()
        XCTAssertFalse(watch.update(online: true))  // on already: nothing was lost
        XCTAssertFalse(watch.update(online: false))
        XCTAssertTrue(watch.update(online: true))
        XCTAssertFalse(watch.update(online: true))
    }

    /// Playtest: offline, the next part's stream failed and the session went (the error dropped the day).
    /// The part stays the session, paused on its own place, and ▶ loads it again once it can.
    func testANextPartThatFailsToLoadKeepsTheSessionAndPlaysOnceBack() throws {
        let a = try silence("ha")
        let b = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString)-hb.wav")
        addTeardownBlock { try? FileManager.default.removeItem(at: b) }
        let slot = AudioSlot(id: "h")
        defer { slot.destroy() }
        var types: [String] = []
        let offline = expectation(description: "offline")
        slot.emit = { event in
            types.append(event.type)
            if event.type == "offline" {
                XCTAssertEqual(event.url, b.absoluteString)
                XCTAssertEqual(event.segment, 1)
                XCTAssertTrue(event.paused)
                offline.fulfill()
            }
        }
        slot.load(url: a.absoluteString, at: 0)
        slot.setSchedule(
            AudioSchedule(
                segments: [
                    AudioSegment(url: a.absoluteString, start: 0, title: "A", artist: "X", offset: 0),
                    AudioSegment(url: b.absoluteString, start: 0, title: "B", artist: "X", offset: 1),
                ], length: 2))
        slot.wantsPlay = true
        slot.start()
        wait(for: [offline], timeout: 20)
        XCTAssertFalse(types.contains("error"))
        XCTAssertTrue(slot.held)
        XCTAssertFalse(slot.wantsPlay)
        XCTAssertEqual(MPNowPlayingInfoCenter.default().nowPlayingInfo?[MPMediaItemPropertyTitle] as? String, "B")
        // The network back: the stream is there now, and ▶ plays it.
        try FileManager.default.copyItem(at: a, to: b)
        let playing = expectation(description: "B plays")
        slot.emit = { event in if event.type == "playing", event.url == b.absoluteString { playing.fulfill() } }
        slot.wantsPlay = true
        slot.reloadHeld()
        wait(for: [playing], timeout: 20)
        XCTAssertFalse(slot.held)
    }

    /// Review: a next chapter, gone on to after a gap, that failed within the gap left the gap pending,
    /// and nothing played once the network was back.
    func testANextPartAfterAGapThatFailsPlaysOnceBack() throws {
        let a = try silence("ga")
        let b = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString)-gb.wav")
        addTeardownBlock { try? FileManager.default.removeItem(at: b) }
        let slot = AudioSlot(id: "g")
        defer { slot.destroy() }
        let offline = expectation(description: "offline")
        slot.emit = { event in if event.type == "offline" { offline.fulfill() } }
        slot.load(url: a.absoluteString, at: 0)
        var second = AudioSegment(url: b.absoluteString, start: 0, title: "B", artist: "X", offset: 1)
        second.gap = 1.5
        slot.setSchedule(
            AudioSchedule(
                segments: [AudioSegment(url: a.absoluteString, start: 0, title: "A", artist: "X", offset: 0), second],
                length: 2))
        slot.wantsPlay = true
        slot.start()
        wait(for: [offline], timeout: 20)
        // The gap's time goes by while held.
        let gapOver = expectation(description: "gap over")
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { gapOver.fulfill() }
        wait(for: [gapOver], timeout: 5)
        try FileManager.default.copyItem(at: a, to: b)
        let playing = expectation(description: "B plays")
        slot.emit = { event in if event.type == "playing", event.url == b.absoluteString { playing.fulfill() } }
        slot.wantsPlay = true
        slot.reloadHeld()
        wait(for: [playing], timeout: 20)
    }

    func testANextPartAfterAHardEndAndAGapThatFailsIsHeld() throws {
        let a = try silence("ha")
        let b = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString)-hb.wav")
        addTeardownBlock { try? FileManager.default.removeItem(at: b) }
        let slot = AudioSlot(id: "g")
        defer { slot.destroy() }
        let offline = expectation(description: "offline")
        slot.emit = { event in if event.type == "offline" { offline.fulfill() } }
        slot.load(url: a.absoluteString, at: 0)
        var second = AudioSegment(url: b.absoluteString, start: 0, title: "B", artist: "X", offset: 1)
        second.gap = 1.5
        var first = AudioSegment(url: a.absoluteString, start: 0, title: "A", artist: "X", offset: 0)
        first.end = 0.8
        slot.setSchedule(
            AudioSchedule(
                segments: [first, second],
                length: 2))
        slot.wantsPlay = true
        slot.start()
        wait(for: [offline], timeout: 20)
        // The gap's time goes by while held.
        let gapOver = expectation(description: "gap over")
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { gapOver.fulfill() }
        wait(for: [gapOver], timeout: 5)
        try FileManager.default.copyItem(at: a, to: b)
        let playing = expectation(description: "B plays")
        slot.emit = { event in if event.type == "playing", event.url == b.absoluteString { playing.fulfill() } }
        slot.wantsPlay = true
        slot.reloadHeld()
        wait(for: [playing], timeout: 20)
    }

    func testTheSleepTimerPausesLikeAUserAndCanBeCancelled() {
        let slot = AudioSlot(id: "z")
        defer { slot.destroy() }
        var pauses = 0
        let paused = expectation(description: "pause")
        slot.emit = { event in
            if event.type == "pause" { pauses += 1; paused.fulfill() }
        }
        slot.wantsPlay = true
        slot.setSleep(0.3)
        wait(for: [paused], timeout: 1)
        XCTAssertFalse(slot.wantsPlay)

        // Cancelled, or replaced by a later one, it doesn't fire.
        slot.wantsPlay = true
        slot.setSleep(0.2)
        slot.setSleep(nil)
        let quiet = expectation(description: "quiet")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { quiet.fulfill() }
        wait(for: [quiet], timeout: 2)
        XCTAssertTrue(slot.wantsPlay)
        XCTAssertEqual(pauses, 1)
    }

    /// Playtest: the timer counted through a pause (15 → 4 min in 14).
    func testTheSleepCountdownWaitsWhilePaused() {
        var t = Date(timeIntervalSince1970: 0)
        var clock = SleepCountdown(now: { t })
        clock.set(900, counting: true)
        t += 300
        clock.stop()
        t += 14 * 60
        XCTAssertEqual(clock.start(), 600)
        XCTAssertNil(clock.start())
        t += 10
        clock.stop()
        XCTAssertEqual(clock.start(), 590)
        clock.set(60, counting: false)
        t += 1000
        clock.stop()
        XCTAssertEqual(clock.start(), 60)
        clock.set(nil, counting: false)
        XCTAssertNil(clock.start())
    }

    /// Review: the sleep timer paused with the phone locked, and the lock screen kept "playing".
    func testTheSleepTimerShowsPausedOnTheLockScreen() {
        let slot = AudioSlot(id: "zs")
        defer { slot.destroy() }
        let center = MPNowPlayingInfoCenter.default()
        center.nowPlayingInfo = [MPNowPlayingInfoPropertyPlaybackRate: 1.0, MPNowPlayingInfoPropertyElapsedPlaybackTime: 30.0]
        defer { center.nowPlayingInfo = nil }
        NowPlayingCenter.playing = true
        let paused = expectation(description: "pause")
        slot.emit = { if $0.type == "pause" { paused.fulfill() } }
        slot.wantsPlay = true
        slot.setSleep(0.1)
        wait(for: [paused], timeout: 1)
        XCTAssertFalse(NowPlayingCenter.playing)
        XCTAssertEqual(center.nowPlayingInfo?[MPNowPlayingInfoPropertyPlaybackRate] as? Double, 0)
    }

    /// Owner: headphones back in, their ▶ reached the app with its page asleep and nothing played. The slot
    /// plays on from a pause by itself, no call from the page, and says so ("play").
    func testAPausedStreamPlaysOnWithoutThePage() throws {
        let a = try silence("ra")
        let slot = AudioSlot(id: "r")
        defer { slot.destroy() }
        XCTAssertFalse(slot.canPlay)
        var types: [String] = []
        let playing = expectation(description: "playing")
        slot.emit = { event in
            types.append(event.type)
            if event.type == "playing" { playing.fulfill() }
        }
        slot.load(url: a.absoluteString, at: 0)
        XCTAssertTrue(slot.canPlay)
        slot.resume()
        wait(for: [playing], timeout: 20)
        XCTAssertTrue(slot.wantsPlay)
        let said = try XCTUnwrap(types.firstIndex(of: "play"))
        XCTAssertLessThan(said, try XCTUnwrap(types.firstIndex(of: "playing")))
    }

    /// Owner: headphones unplugged (a pause) and plugged back, another app took the ▶: a pause keeps the session.
    func testOnlyTheEndOfListeningGivesTheSessionBack() {
        XCTAssertFalse(SessionRelease.after("pause"))
        XCTAssertTrue(SessionRelease.after("ended"))
        XCTAssertTrue(SessionRelease.after("error"))
    }

    /// Review: the pause between a swap and the next play gave the session back, Spotify resumed and was cut off.
    func testThePageOwnPauseThenPlayKeepsTheSession() {
        var released = 0
        let release = SessionRelease(delay: 0.2) { released += 1 }
        var wantsPlay = false
        release.schedule { !wantsPlay }
        release.cancel()  // play() came
        release.schedule { !wantsPlay }
        wantsPlay = true  // another slot wants play by the time it's due
        let beat = expectation(description: "beat")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { beat.fulfill() }
        wait(for: [beat], timeout: 2)
        XCTAssertEqual(released, 0)

        // Still nothing playing when it's due: given back once.
        wantsPlay = false
        release.schedule { !wantsPlay }
        let due = expectation(description: "due")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { due.fulfill() }
        wait(for: [due], timeout: 2)
        XCTAssertEqual(released, 1)
    }

    /// Review: a page reload mid-listening left the session active, and other apps were never told to resume.
    func testAReloadedPageGivesTheSessionBack() {
        let plugin = NativeAudioPlugin()
        let released = expectation(description: "released")
        plugin.release = SessionRelease(delay: 0.05) { released.fulfill() }
        plugin.reset(CAPPluginCall(callbackId: "reset", methodName: "reset", options: [:], success: { _, _ in }, error: { _ in }))
        wait(for: [released], timeout: 2)
    }

    /// Review: ✕ only paused, and the app that played before was never told it may resume.
    func testAPlayerClosedGivesTheSessionBack() throws {
        let plugin = NativeAudioPlugin()
        var released = 0
        plugin.release = SessionRelease(delay: 0.05) { released += 1 }
        func call(_ options: [String: Any]) -> CAPPluginCall {
            CAPPluginCall(callbackId: "c", methodName: "m", options: options, success: { _, _ in }, error: { _ in })
        }
        func settle() {
            let done = expectation(description: "settled")
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { done.fulfill() }
            wait(for: [done], timeout: 2)
        }
        plugin.create(call(["id": "a"]))
        plugin.create(call(["id": "b"]))
        plugin.load(call(["id": "a", "url": try silence("held").absoluteString]))
        // A preload emptied next to a paused player: the session stays.
        plugin.load(call(["id": "b", "url": ""]))
        settle()
        XCTAssertEqual(released, 0)
        plugin.load(call(["id": "a", "url": ""]))
        // Readied again for the card at once: silent, so still given back.
        plugin.load(call(["id": "a", "url": try silence("readied").absoluteString]))
        settle()
        XCTAssertEqual(released, 1)
        plugin.reset(call([:]))
    }

    /// Owner: the car radio cut each chapter's end, told «paused» and the next title while still playing it.
    func testACarHearsOfAPartsEndOnlyOnceItHasPlayedIt() {
        XCTAssertTrue(LateOutput.lags([.bluetoothA2DP]))
        XCTAssertTrue(LateOutput.lags([.carAudio]))
        XCTAssertFalse(LateOutput.lags([.builtInSpeaker]))
        var told: [Int] = []
        LateOutput.partEnded(lagging: false)
        LateOutput.announce { told.append(1) }
        XCTAssertEqual(told, [1], "the phone's own speaker: at once")
        LateOutput.partEnded(lagging: true)
        LateOutput.announce { told.append(2) }
        LateOutput.announce { told.append(3) }
        XCTAssertEqual(told, [1])
        let due = expectation(description: "due")
        DispatchQueue.main.asyncAfter(deadline: .now() + LateOutput.tail + 0.3) { due.fulfill() }
        wait(for: [due], timeout: LateOutput.tail + 2)
        XCTAssertEqual(told, [1, 2, 3])
        // A tap is told at once, what was held first.
        LateOutput.partEnded(lagging: true)
        LateOutput.announce { told.append(4) }
        LateOutput.now()
        XCTAssertEqual(told, [1, 2, 3, 4])
    }

    /// Review: stopped at a chapter's end inside a longer stream, the lock screen's ▶ played on past it.
    func testAChapterStoppedAtItsEndStartsAgainFromItsFirstPart() throws {
        let a = try silence("cs")
        let slot = AudioSlot(id: "cs")
        defer { slot.destroy() }
        let ready = expectation(description: "ready")
        let paused = expectation(description: "stopped at the end")
        slot.emit = { event in
            if event.type == "loadedmetadata" { ready.fulfill() }
            if event.type == "pause" { paused.fulfill() }
        }
        slot.load(url: a.absoluteString, at: 0)
        slot.setSchedule(
            AudioSchedule(
                segments: [
                    AudioSegment(url: a.absoluteString, start: 0, end: 0.2, title: "A", artist: "X", offset: 0),
                    AudioSegment(url: a.absoluteString, start: 0.2, end: 0.6, title: "A", artist: "X", offset: 0.2),
                ], length: 0.6))
        wait(for: [ready], timeout: 20)
        XCTAssertFalse(slot.stoppedAtEnd)
        slot.wantsPlay = true
        slot.start()
        wait(for: [paused], timeout: 20)
        XCTAssertTrue(slot.stoppedAtEnd)
        XCTAssertEqual(slot.chapterStart, 0)
        slot.seek(0) {}
        XCTAssertFalse(slot.stoppedAtEnd)
    }
}
