package com.anthriel.kita

// Engine start-up and the single pending utterance, free of Android types. Used from one thread only.

internal fun interface NarrationClock {
    // Runs `action` later on the owning thread; the returned function cancels it.
    fun after(delayMs: Long, action: () -> Unit): () -> Unit
}

// Starts the engine on first use and shares that one attempt between every caller that arrives meanwhile.
internal class NarrationGate<E : Any>(
    private val clock: NarrationClock,
    private val open: (ready: (Boolean) -> Unit) -> E,
    private val close: (E) -> Unit,
) {
    companion object {
        const val START_UP_MS = 10_000L
    }

    var engine: E? = null
        private set
    private var ready = false
    private var attempt = 0
    private var cancelTimeout: (() -> Unit)? = null
    private val waiting = mutableListOf<(E?) -> Unit>()

    // `action` receives null if the engine could not start or was discarded.
    fun use(action: (E?) -> Unit) {
        if (ready) {
            action(engine)
            return
        }
        waiting.add(action)
        if (cancelTimeout == null) start()
    }

    fun discard() {
        attempt++
        settle(false)
    }

    private fun start() {
        val current = ++attempt
        cancelTimeout = clock.after(START_UP_MS) { finish(current, false) }
        try {
            // Android may report failure from inside the constructor, before `engine` is assigned.
            engine = open { ok -> clock.after(0) { finish(current, ok) } }
        } catch (_: Exception) {
            finish(current, false)
        }
    }

    private fun finish(current: Int, ok: Boolean) {
        if (current == attempt && cancelTimeout != null) settle(ok && engine != null)
    }

    private fun settle(ok: Boolean) {
        cancelTimeout?.invoke()
        cancelTimeout = null
        ready = ok
        if (!ok) {
            val old = engine
            engine = null
            if (old != null) runCatching { close(old) }
        }
        val actions = waiting.toList()
        waiting.clear()
        actions.forEach { it(if (ready) engine else null) }
    }
}

// At most one utterance is pending, and it is settled exactly once (null failure = finished).
internal class NarrationTurn(private val clock: NarrationClock, private val onHang: () -> Unit) {
    companion object {
        const val FIRST_SOUND_MS = 15_000L

        // Deliberately far above real speaking time; it only has to free a hung engine.
        fun limit(length: Int, rate: Double): Long = 30_000L + (length * 300L / rate).toLong()
    }

    private class Pending(val id: String, val settle: (NarrationFailure?) -> Unit) {
        var limit = 0L
        var cancelTimer: (() -> Unit)? = null
    }

    private var pending: Pending? = null
    private var count = 0

    fun isCurrent(id: String?): Boolean = id != null && pending?.id == id

    fun begin(settle: (NarrationFailure?) -> Unit): String {
        cancel(NarrationFailure.STOPPED)
        val id = "narration-${++count}"
        pending = Pending(id, settle)
        return id
    }

    // The engine accepted the text; it must now start, then finish.
    fun submitted(id: String, length: Int, rate: Double) {
        val current = pending?.takeIf { it.id == id } ?: return
        current.limit = limit(length, rate)
        watch(current, FIRST_SOUND_MS)
    }

    fun started(id: String?) {
        val current = pending?.takeIf { it.id == id } ?: return
        watch(current, current.limit)
    }

    // False for a stale or unknown id, such as a late callback from a stopped utterance.
    fun finish(id: String?, failure: NarrationFailure?): Boolean {
        val current = pending?.takeIf { it.id == id } ?: return false
        pending = null
        current.cancelTimer?.invoke()
        current.settle(failure)
        return true
    }

    fun cancel(failure: NarrationFailure) {
        finish(pending?.id, failure)
    }

    private fun watch(current: Pending, delayMs: Long) {
        current.cancelTimer?.invoke()
        current.cancelTimer = clock.after(delayMs) {
            if (finish(current.id, NarrationFailure.TIMEOUT)) onHang()
        }
    }
}
