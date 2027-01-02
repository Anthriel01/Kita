package com.anthriel.kita

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NarrationStateTest {
    private class FakeClock : NarrationClock {
        private class Task(val at: Long, val action: () -> Unit)
        private val tasks = mutableListOf<Task>()
        private var now = 0L

        override fun after(delayMs: Long, action: () -> Unit): () -> Unit {
            val task = Task(now + delayMs, action)
            tasks.add(task)
            val cancel: () -> Unit = { tasks.remove(task) }
            return cancel
        }

        fun advance(ms: Long = 0) {
            val end = now + ms
            while (true) {
                val next = tasks.filter { it.at <= end }.minByOrNull { it.at } ?: break
                tasks.remove(next)
                now = next.at
                next.action()
            }
            now = end
        }
    }

    private class Engines(val clock: FakeClock) {
        val opened = mutableListOf<(Boolean) -> Unit>()
        val closed = mutableListOf<Int>()
        var immediate: Boolean? = null
        val gate = NarrationGate<Int>(clock, { ready ->
            opened.add(ready)
            immediate?.let(ready)
            opened.size
        }, { closed.add(it) })
    }

    @Test
    fun sharesOneStartBetweenEarlyCallers() {
        val clock = FakeClock()
        val engines = Engines(clock)
        val seen = mutableListOf<Int?>()
        engines.gate.use { seen.add(it) }
        engines.gate.use { seen.add(it) }
        assertEquals(1, engines.opened.size)
        engines.opened[0](true)
        clock.advance()
        assertEquals(listOf<Int?>(1, 1), seen)
        engines.gate.use { seen.add(it) }
        clock.advance(NarrationGate.START_UP_MS)
        assertEquals(listOf<Int?>(1, 1, 1), seen)
        assertTrue(engines.closed.isEmpty())
    }

    @Test
    fun closesAnEngineThatFailsInsideItsConstructorAndTriesAgain() {
        val clock = FakeClock()
        val engines = Engines(clock)
        val seen = mutableListOf<Int?>()
        engines.immediate = false
        engines.gate.use { seen.add(it) }
        clock.advance()
        assertEquals(listOf<Int?>(null), seen)
        assertEquals(listOf(1), engines.closed)
        engines.immediate = true
        engines.gate.use { seen.add(it) }
        clock.advance()
        assertEquals(listOf<Int?>(null, 2), seen)
    }

    @Test
    fun givesUpOnASilentStartAndIgnoresItsLateAnswer() {
        val clock = FakeClock()
        val engines = Engines(clock)
        val seen = mutableListOf<Int?>()
        engines.gate.use { seen.add(it) }
        clock.advance(NarrationGate.START_UP_MS)
        assertEquals(listOf<Int?>(null), seen)
        engines.gate.use { seen.add(it) }
        engines.opened[0](true) // stale
        clock.advance()
        assertEquals(1, seen.size)
        engines.gate.discard()
        assertEquals(listOf<Int?>(null, null), seen)
        assertEquals(listOf(1, 2), engines.closed)
        assertNull(engines.gate.engine)
    }

    private class Turns {
        val clock = FakeClock()
        var hangs = 0
        val turn = NarrationTurn(clock) { hangs++ }
        val results = mutableListOf<Pair<String, NarrationFailure?>>()
        fun begin(label: String) = turn.begin { results.add(label to it) }
    }

    @Test
    fun aNewUtteranceRejectsThePreviousOneAndIgnoresItsCallbacks() {
        val turns = Turns()
        val first = turns.begin("a")
        val second = turns.begin("b")
        assertFalse(turns.turn.finish(first, null))
        assertTrue(turns.turn.finish(second, null))
        assertFalse(turns.turn.finish(second, NarrationFailure.ENGINE))
        assertFalse(turns.turn.finish(null, null))
        assertEquals(listOf("a" to NarrationFailure.STOPPED, "b" to null), turns.results)
    }

    @Test
    fun cancellingSettlesOnceAndClearsTheWatchdog() {
        val turns = Turns()
        val id = turns.begin("a")
        turns.turn.submitted(id, 10, 1.0)
        turns.turn.cancel(NarrationFailure.BACKGROUND)
        turns.turn.cancel(NarrationFailure.STOPPED)
        turns.clock.advance(1_000_000)
        assertEquals(listOf("a" to NarrationFailure.BACKGROUND), turns.results)
        assertEquals(0, turns.hangs)
    }

    @Test
    fun timesOutWhenTheEngineNeverStarts() {
        val turns = Turns()
        val id = turns.begin("a")
        turns.turn.submitted(id, 1000, 0.6)
        turns.clock.advance(NarrationTurn.FIRST_SOUND_MS)
        assertEquals(listOf("a" to NarrationFailure.TIMEOUT), turns.results)
        assertEquals(1, turns.hangs)
    }

    @Test
    fun allowsALongSlowUtteranceAndStillTimesOutAHungOne() {
        val turns = Turns()
        val id = turns.begin("a")
        turns.turn.submitted(id, 1000, 0.6)
        turns.turn.started(id)
        turns.clock.advance(NarrationTurn.limit(1000, 0.6) - 1)
        assertTrue(turns.results.isEmpty())
        turns.clock.advance(1)
        assertEquals(listOf("a" to NarrationFailure.TIMEOUT), turns.results)
        assertEquals(530_000L, NarrationTurn.limit(1000, 0.6))
    }
}
