package com.anthriel.kita

import android.provider.DocumentsContract.Document
import java.util.UUID

// Folder listing limits and session bookkeeping. Only compile-time Android constants, so it runs on the JVM.
internal object FolderListing {
    const val MAX_ENTRIES = 1000
    const val MAX_EXAMINED = 5000
    private const val MAX_NAME = 180
    private const val MAX_DOCUMENT_ID = 2000
    // Virtual documents have no bytes to copy; partial ones are unfinished downloads.
    private const val SKIPPED_FLAGS = Document.FLAG_VIRTUAL_DOCUMENT or Document.FLAG_PARTIAL

    class Row(val documentId: String?, val name: String?, val type: String?, val size: Long?, val flags: Int)
    class Entry(val documentId: String, val name: String, val size: Long?)
    class Listing(val entries: List<Entry>, val truncated: Boolean)

    // `supported` returns the name to show, or null for a type the reader cannot open.
    fun collect(rows: Iterator<Row>, supported: (String, String?) -> String?): Listing {
        val entries = ArrayList<Entry>()
        val seen = HashSet<String>()
        var examined = 0
        while (rows.hasNext()) {
            if (examined == MAX_EXAMINED) return Listing(entries, true)
            examined++
            val entry = accept(rows.next(), supported) ?: continue
            if (!seen.add(entry.documentId)) continue
            if (entries.size == MAX_ENTRIES) return Listing(entries, true)
            entries.add(entry)
        }
        return Listing(entries, false)
    }

    private fun accept(row: Row, supported: (String, String?) -> String?): Entry? {
        val id = row.documentId
        if (id.isNullOrEmpty() || id.length > MAX_DOCUMENT_ID) return null
        if (row.type == Document.MIME_TYPE_DIR || row.flags and SKIPPED_FLAGS != 0) return null
        val name = row.name?.trim() ?: return null
        if (name.isEmpty() || name.startsWith(".")) return null
        if (name.any { it == '/' || it == '\\' || it.isISOControl() }) return null
        var bounded = name.takeLast(MAX_NAME)
        if (bounded.first().isLowSurrogate()) bounded = bounded.drop(1)
        return Entry(id, supported(bounded, row.type) ?: return null, row.size?.takeIf { it >= 0 })
    }
}

// The one folder the reader may open files from. The web side only ever sees random IDs.
internal class FolderSessions<T : Any> {
    class Opened(val session: String, val ids: List<String>)

    sealed class Claim<out T> {
        class Taken<T>(val file: T) : Claim<T>()
        object Busy : Claim<Nothing>()
        object Unknown : Claim<Nothing>()
    }

    private class Session<T>(val id: String, val files: Map<String, T>) {
        var busy = false
    }

    private var ticket = 0L
    private var current: Session<T>? = null

    // A new pick outdates earlier listings; the published folder stays until a new one replaces it.
    @Synchronized
    fun begin(): Long = ++ticket

    @Synchronized
    fun isCurrent(value: Long) = value == ticket

    @Synchronized
    fun publish(value: Long, files: List<T>): Opened? {
        if (value != ticket) return null
        val ids = files.map { random() }
        val session = Session(random(), ids.zip(files).toMap())
        current = session
        return Opened(session.id, ids)
    }

    // One copy at a time, so repeated taps cannot push the open document out of the cache.
    @Synchronized
    fun claim(session: String, id: String): Claim<T> {
        val active = current?.takeIf { it.id == session } ?: return Claim.Unknown
        val file = active.files[id] ?: return Claim.Unknown
        if (active.busy) return Claim.Busy
        active.busy = true
        return Claim.Taken(file)
    }

    @Synchronized
    fun release(session: String) {
        current?.takeIf { it.id == session }?.busy = false
    }

    @Synchronized
    fun isActive(session: String) = current?.id == session

    // Runs `action` only if the session is still open, and keeps close() out until it returns.
    @Synchronized
    fun whileActive(session: String, action: () -> Unit): Boolean {
        if (current?.id != session) return false
        action()
        return true
    }

    @Synchronized
    fun close(session: String) {
        if (current?.id == session) current = null
    }

    // The page that asked is gone: drop the folder and anything still being listed.
    @Synchronized
    fun reset() {
        ticket++
        current = null
    }

    private fun random() = UUID.randomUUID().toString()
}
