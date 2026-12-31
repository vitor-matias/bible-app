package org.capuchinhos.biblia.audio

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AudioScheduleTest {
    private fun seg(url: String, start: Double, end: Double?, skip: Pair<Double, Double>? = null, offset: Double = 0.0) =
        Segment(url, start, end, skip, "t", "a", offset)

    private val segs = listOf(
        seg("a", 10.0, 20.0),
        seg("a", 20.3, 30.0), // same stream, within 0.5 s of the end
        seg("b", 0.0, 5.0), // another stream
        seg("b", 9.0, null), // same stream but a gap: seek
    )

    @Test
    fun aPendingSwitchFollowsItsSegmentIntoAReSentSchedule() {
        val target = segs[2]
        assertEquals(0, remapPendingSwitch(target, listOf(target))) // moved index
        assertEquals(2, remapPendingSwitch(target, segs))
        assertEquals(-1, remapPendingSwitch(target, segs.take(2))) // following chapters gone
        // Same index, a different segment: not the one waited on.
        assertEquals(-1, remapPendingSwitch(target, segs.take(2) + seg("c", 0.0, 5.0)))
    }

    @Test
    fun parsesTheWebsSchedule() {
        val s = Schedule.from(
            JSONObject(
                """{"length":99,"segments":[{"url":"u","start":1,"end":2,"skip":[1.5,1.8],"title":"T","artist":"A","offset":7},
                    {"url":"v","start":0,"title":"T2","artist":"A"}]}""",
            ),
        )
        assertEquals(99.0, s.length, 0.0)
        assertEquals(Segment("u", 1.0, 2.0, 1.5 to 1.8, "T", "A", 7.0), s.segments[0])
        assertNull(s.segments[1].end)
        assertNull(s.segments[1].skip)
    }

    @Test
    fun findsTheSegmentByUrlAndPosition() {
        assertEquals(0, segmentAt(segs, "a", 15.0))
        assertEquals(1, segmentAt(segs, "a", 25.0))
        assertEquals(2, segmentAt(segs, "b", 1.0))
        assertEquals(3, segmentAt(segs, "b", 100.0))
        assertEquals(-1, segmentAt(segs, "c", 1.0))
        assertEquals(-1, segmentAt(segs, "a", 5.0))
        assertEquals(-1, segmentAt(segs, "a", 31.0))
    }

    // Review: a place saved in whole seconds, just before its part, was held by none.
    @Test
    fun aLittleBeforeAPartsStartIsThatParts() {
        val later = listOf(Segment("a", 725.79, 900.0, null, "T", "A", 0.0))
        assertEquals(0, segmentAt(later, "a", 725.0))
        assertEquals(-1, segmentAt(later, "a", 700.0))
    }

    // Review: a seek clamped to the chapter's end found no segment, and played on past it.
    @Test
    fun theLastSegmentHoldsItsOwnEnd() {
        val chapter = listOf(Segment("a", 10.0, 20.0, null, "T", "A", 0.0))
        assertEquals(0, segmentAt(chapter, "a", 20.0))
        assertEquals(Boundary.Stop(20.0), boundaryAt(chapter, 0, 20.0))
        // Not one followed by another: that one has its end's second.
        val two = chapter + Segment("a", 20.0, 30.0, null, "T", "A", 10.0)
        assertEquals(1, segmentAt(two, "a", 20.0))
    }

    // Review: with continuous play the next chapters are queued, and a seek to this one's end found none.
    @Test
    fun aSegmentHoldsItsEndWhenTheNextDoesNotGoOnFromIt() {
        val ch = Segment("a", 10.0, 20.0, null, "T", "A", 0.0)
        // The next chapter in another stream.
        val other = listOf(ch, Segment("b", 0.0, 30.0, null, "T", "A", 10.0))
        assertEquals(0, segmentAt(other, "a", 20.0))
        assertEquals(Boundary.Switch(1), boundaryAt(other, 0, 20.0))
        // The same stream, but further on.
        val later = listOf(ch, Segment("a", 25.0, 30.0, null, "T", "A", 10.0))
        assertEquals(0, segmentAt(later, "a", 20.0))
        assertEquals(Boundary.Switch(1), boundaryAt(later, 0, 20.0))
        // The same stream going on from there: the end is the next one's.
        val on = listOf(ch, Segment("a", 20.0, 30.0, null, "T", "A", 10.0), Segment("b", 0.0, 5.0, null, "T", "A", 20.0))
        assertEquals(1, segmentAt(on, "a", 20.0))
        assertEquals(1, segmentAt(on, "a", 20.0, hint = 0))
        assertEquals(1, segmentAt(on, "a", 30.0))
    }

    @Test
    fun theHintWinsWhereSegmentsOverlap() {
        val overlap = listOf(seg("a", 0.0, 10.0), seg("a", 5.0, 15.0))
        assertEquals(0, segmentAt(overlap, "a", 7.0))
        assertEquals(1, segmentAt(overlap, "a", 7.0, hint = 1))
        assertEquals(0, segmentAt(overlap, "a", 7.0, hint = 5))
    }

    @Test
    fun nothingHappensBeforeTheEnd() {
        assertEquals(Boundary.None, boundaryAt(segs, 0, 19.9))
        assertEquals(Boundary.None, boundaryAt(segs, 3, 1000.0)) // no end: the stream's own
    }

    @Test
    fun theLastSegmentStopsExactlyAtItsEnd() {
        assertEquals(Boundary.Stop(5.0), boundaryAt(listOf(seg("b", 0.0, 5.0)), 0, 4.985))
    }

    @Test
    fun aContiguousSegmentOfTheSameStreamPlaysOn() {
        assertEquals(Boundary.PlayOn(1), boundaryAt(segs, 0, 20.0))
    }

    @Test
    fun aPlayOnChapterKeepsItsGapForThePluginToHold() {
        val queued = listOf(seg("a", 0.0, 20.0), seg("a", 20.0, 40.0).copy(gap = 1.5))
        val b = boundaryAt(queued, 0, 20.0) as Boundary.PlayOn
        assertEquals(1500L, gapMs(queued[b.index]))
    }

    @Test
    fun anotherStreamOrAGapSwitches() {
        assertEquals(Boundary.Switch(2), boundaryAt(segs, 1, 30.0))
        assertEquals(Boundary.Switch(3), boundaryAt(segs, 2, 5.01))
    }

    @Test
    fun skipJumpsFromItsStartToItsEnd() {
        val s = seg("a", 0.0, 100.0, skip = 10.0 to 20.0)
        assertNull(skipTarget(s, 9.9))
        assertEquals(20.0, skipTarget(s, 9.96)!!, 0.0)
        assertEquals(20.0, skipTarget(s, 15.0)!!, 0.0)
        assertNull(skipTarget(s, 20.0))
        // Review: a seek to 1029.86 reads back a ms short; past the skip, not in it.
        assertNull(skipTarget(seg("a", 1000.0, 1100.0, skip = 1020.0 to 1029.86), 1029.859))
        assertNull(skipTarget(seg("a", 0.0, 1.0), 0.5))
    }

    @Test
    fun pollsCloserAsTheBoundaryNearsAndAccountsForTheRate() {
        val s = seg("a", 0.0, 100.0)
        assertEquals(MAX_POLL_MS, pollDelayMs(s, 0.0, 1f))
        assertEquals(100L, pollDelayMs(s, 99.8, 1f))
        assertEquals(50L, pollDelayMs(s, 99.8, 2f))
        assertEquals(MIN_POLL_MS, pollDelayMs(s, 99.999, 1f))
        assertNull(pollDelayMs(seg("a", 0.0, null), 5.0, 1f))
        // The skip is the nearer boundary until passed.
        assertEquals(100L, pollDelayMs(seg("a", 0.0, 100.0, skip = 10.0 to 11.0), 9.8, 1f))
    }

    @Test
    fun sessionPositionIsOffsetPlusProgress() {
        assertEquals(107.5, sessionPosition(seg("a", 10.0, 20.0, offset = 100.0), 17.5), 1e-9)
    }

    // Owner: a +365 day's stage on the lock screen as on the app's card.
    @Test
    fun aSegmentWithASpanIsShownOnItsOwn() {
        val reading = seg("a", 10.0, 20.0, offset = 100.0).copy(span = 8.0)
        assertEquals(7.5, sessionPosition(reading, 17.5), 1e-9)
        assertEquals(8.0, sessionLength(reading, Schedule(listOf(reading), 500.0)), 1e-9)
        val part = seg("a", 10.0, 20.0, offset = 100.0)
        assertEquals(500.0, sessionLength(part, Schedule(listOf(part), 500.0)), 1e-9)
        // A chapter with no end: the stream's length past its start, not 0 (review).
        assertEquals(290.0, sessionLength(part, Schedule(listOf(part), 0.0), media = 300.0), 1e-9)
        // Review: a chapter in parts, its last one open, counted the earlier parts alone.
        val last = seg("b", 10.0, null, offset = 100.0)
        assertEquals(390.0, sessionLength(last, Schedule(listOf(last), 100.0), media = 300.0), 1e-9)
        val parsed = Schedule.from(org.json.JSONObject("""{"segments":[{"url":"a","start":10,"span":8}],"length":500}"""))
        assertEquals(8.0, parsed.segments[0].span!!, 1e-9)
        // A queued chapter has a span and no ⏮ ⏭; a day's part says it has them.
        assertEquals(false, parsed.segments[0].tracks)
        val part365 = Schedule.from(org.json.JSONObject("""{"segments":[{"url":"a","start":0,"tracks":true}],"length":9}"""))
        assertEquals(true, part365.segments[0].tracks)
    }

    @Test
    fun aSegmentsGapIsOptionalAndWaitsInMilliseconds() {
        val parsed = Schedule.from(
            org.json.JSONObject("""{"segments":[{"url":"a","start":0},{"url":"a","start":5,"gap":1.5},{"url":"a","start":9,"gap":null}],"length":9}"""),
        )
        assertEquals(null, parsed.segments[0].gap)
        assertEquals(1.5, parsed.segments[1].gap!!, 1e-9)
        assertEquals(null, parsed.segments[2].gap)
        assertEquals(0L, gapMs(parsed.segments[0]))
        assertEquals(1500L, gapMs(parsed.segments[1]))
        assertEquals(0L, gapMs(seg("a", 0.0, 1.0).copy(gap = -2.0)))
    }

    @Test
    fun recorderKeepsOneStretchWhilePlayingOn() {
        val r = PlayedRecorder()
        r.begin("a", 10.0)
        r.tick(12.0)
        r.tick(15.0)
        r.end(15.0)
        assertEquals(listOf(Played("a", 10.0, 15.0)), r.drain(15.0))
    }

    @Test
    fun aSeekASwitchOrAJumpSplitsTheStretch() {
        val r = PlayedRecorder()
        r.begin("a", 0.0)
        r.tick(5.0)
        r.begin("a", 50.0) // seek or skip
        r.tick(60.0)
        r.begin("b", 0.0) // another stream
        r.tick(3.0)
        assertEquals(
            listOf(Played("a", 0.0, 5.0), Played("a", 50.0, 60.0), Played("b", 0.0, 3.0)),
            r.drain(3.0),
        )
    }

    @Test
    fun snapshotDrainsAndKeepsTheOpenStretchOpen() {
        val r = PlayedRecorder()
        r.begin("a", 0.0)
        assertEquals(listOf(Played("a", 0.0, 4.0)), r.drain(4.0))
        assertTrue(r.isOpen)
        assertEquals(emptyList<Played>(), r.drain(4.0))
        assertEquals(listOf(Played("a", 4.0, 9.0)), r.drain(9.0))
        r.end(10.0)
        assertEquals(listOf(Played("a", 9.0, 10.0)), r.drain(10.0))
        assertFalse(r.isOpen)
    }

    @Test
    fun anEmptyStretchIsNotRecorded() {
        val r = PlayedRecorder()
        r.begin("a", 3.0)
        r.end(3.0)
        assertEquals(emptyList<Played>(), r.drain(3.0))
    }

    @Test
    fun foregroundStopsAfterThirtyMinutesPaused() {
        assertFalse(shouldStopForeground(null, 10_000_000))
        assertFalse(shouldStopForeground(1000, 1000 + PAUSED_FOREGROUND_MS - 1))
        assertTrue(shouldStopForeground(1000, 1000 + PAUSED_FOREGROUND_MS))
    }

    // It hung on a Handler's delay, which stops while the phone sleeps: an alarm at a set time now.
    @Test
    fun thePausedLimitIsAnAlarmAtASetTime() {
        var now = 1000L
        val alarms = mutableListOf<Long?>()
        val limit = PausedLimit({ now }, { alarms += it }, { alarms += null })
        limit.update(playing = true)
        assertEquals(emptyList<Long?>(), alarms)
        limit.update(playing = false)
        now += 60_000
        // The page tells the state again while paused: counted from the first.
        limit.update(playing = false)
        assertEquals(listOf<Long?>(1000 + PAUSED_FOREGROUND_MS), alarms)
        assertFalse(limit.reached())
        now = 1000 + PAUSED_FOREGROUND_MS
        assertTrue(limit.reached())
        // Playing calls it off; the next pause counts anew.
        limit.update(playing = true)
        assertFalse(limit.reached())
        limit.update(playing = false)
        assertEquals(listOf(1000 + PAUSED_FOREGROUND_MS, null, now + PAUSED_FOREGROUND_MS), alarms)
        assertFalse(limit.reached())
    }
}
