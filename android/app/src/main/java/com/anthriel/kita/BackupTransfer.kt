package com.anthriel.kita

import android.content.ContentResolver
import android.net.Uri
import java.io.ByteArrayOutputStream
import java.io.FileNotFoundException

// Holds one backup in memory between the web view and the file the user chose. Nothing goes to
// app storage, so a killed process leaves no private copy behind. Used from one worker thread.
internal class BackupTransfer {
    class TooLarge : Exception()

    private companion object {
        const val MAX_BYTES = 20 * 1024 * 1024 // Same limit as app/backup-store.ts.
        const val CHUNK = 384 * 1024
    }

    private var outgoing: ByteArrayOutputStream? = null
    private var incoming: ByteArray? = null

    fun stage(text: String, first: Boolean) {
        if (first) outgoing = ByteArrayOutputStream()
        val target = checkNotNull(outgoing)
        val bytes = text.toByteArray(Charsets.UTF_8)
        if (target.size() + bytes.size > MAX_BYTES) {
            outgoing = null
            throw TooLarge()
        }
        target.write(bytes, 0, bytes.size)
    }

    fun save(resolver: ContentResolver, uri: Uri) {
        // Checked before opening: "wt" truncates the chosen file.
        val bytes = checkNotNull(outgoing).toByteArray()
        check(bytes.isNotEmpty())
        val output = resolver.openOutputStream(uri, "wt") ?: throw FileNotFoundException()
        output.use { it.write(bytes) }
    }

    fun load(resolver: ContentResolver, uri: Uri): Int {
        incoming = null
        val data = ByteArrayOutputStream()
        val input = resolver.openInputStream(uri) ?: throw FileNotFoundException()
        input.use { source ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val count = source.read(buffer)
                if (count < 0) break
                if (data.size() + count > MAX_BYTES) throw TooLarge()
                data.write(buffer, 0, count)
            }
        }
        return data.toByteArray().also { incoming = it }.size
    }

    fun slice(offset: Long): ByteArray? {
        val data = incoming ?: return null
        if (offset < 0 || offset > data.size) return null
        val start = offset.toInt()
        return data.copyOfRange(start, minOf(data.size, start + CHUNK))
    }

    fun clearOutgoing() {
        outgoing = null
    }

    fun clear() {
        outgoing = null
        incoming = null
    }
}
