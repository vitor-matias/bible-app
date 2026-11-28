import AVFoundation
import MediaPlayer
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
        let event = AudioEvent(id: "a", type: "pause", time: 3, duration: 9, paused: true, readyState: 1, rate: 1.5)
        XCTAssertEqual(
            Set(event.dictionary.keys), ["id", "type", "time", "duration", "paused", "readyState", "rate"])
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
}
