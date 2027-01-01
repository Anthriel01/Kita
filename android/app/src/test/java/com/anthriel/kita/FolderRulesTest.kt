package com.anthriel.kita

import android.provider.DocumentsContract.Document
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FolderRulesTest {
    private val pdfOnly = { name: String, _: String? -> name.takeIf { it.endsWith(".pdf") } }

    private fun row(
        name: String?, id: String? = "doc:$name", type: String? = "application/pdf",
        size: Long? = 5, flags: Int = 0,
    ) = FolderListing.Row(id, name, type, size, flags)

    private fun collect(rows: List<FolderListing.Row>) = FolderListing.collect(rows.iterator(), pdfOnly)

    @Test
    fun skipsEverythingThatIsNotAVisibleRegularSupportedFile() {
        val listing = collect(
            listOf(
                row(".hidden.pdf"), row("  .padded.pdf"), row("folder.pdf", type = Document.MIME_TYPE_DIR),
                row("virtual.pdf", flags = Document.FLAG_VIRTUAL_DOCUMENT),
                row("partial.pdf", flags = Document.FLAG_PARTIAL), row("program.exe"), row(null), row("   "),
                row("../up.pdf"), row("a\\b.pdf"), row("line\nbreak.pdf"), row("noid.pdf", id = null),
                row("emptyid.pdf", id = ""), row("longid.pdf", id = "x".repeat(2001)), row("ok.pdf"),
            ),
        )
        assertEquals(listOf("ok.pdf"), listing.entries.map { it.name })
        assertFalse(listing.truncated)
    }

    @Test
    fun keepsUnknownSizesAsNullAndDropsRepeatedDocuments() {
        val listing = collect(listOf(row("a.pdf", size = null), row("b.pdf", size = -1), row("c.pdf"), row("c.pdf")))
        assertEquals(listOf(null, null, 5L), listing.entries.map { it.size })
    }

    @Test
    fun boundsNamesWithoutLosingTheExtensionOrSplittingACharacter() {
        val long = collect(listOf(row("x".repeat(400) + ".pdf"))).entries.single().name
        assertEquals(180, long.length)
        assertTrue(long.endsWith(".pdf"))
        val split = collect(listOf(row("😀" + "y".repeat(175) + ".pdf"))).entries.single().name
        assertEquals("y".repeat(175) + ".pdf", split)
    }

    @Test
    fun stopsAtOneThousandSupportedRows() {
        val exact = collect(List(1000) { row("$it.pdf") })
        assertEquals(1000, exact.entries.size)
        assertFalse(exact.truncated)
        val over = collect(List(1001) { row("$it.pdf") })
        assertEquals(1000, over.entries.size)
        assertTrue(over.truncated)
        assertFalse(collect(List(1000) { row("$it.pdf") } + row("skip.exe")).truncated)
    }

    @Test
    fun examinesAtMostFiveThousandChildren() {
        assertFalse(collect(List(5000) { row("$it.exe") }).truncated)
        var read = 0
        val rows = generateSequence { row(if (read++ < 5000) "$read.exe" else "late.pdf") }.take(6000)
        val listing = FolderListing.collect(rows.iterator(), pdfOnly)
        assertTrue(listing.truncated)
        assertTrue(listing.entries.isEmpty())
        assertTrue(read <= 5001)
    }

    private val sessions = FolderSessions<String>()

    private fun open(vararg files: String) = sessions.publish(sessions.begin(), files.toList())!!

    private fun taken(session: String, id: String) =
        (sessions.claim(session, id) as? FolderSessions.Claim.Taken)?.file

    @Test
    fun onlyTheRandomIdsOfTheActiveSessionReachAFile() {
        val first = open("content://one", "content://two")
        assertNotEquals(first.ids[0], first.ids[1])
        assertNull(taken(first.session, "content://one"))
        assertNull(taken("guess", first.ids[0]))
        assertEquals("content://two", taken(first.session, first.ids[1]))
        val second = open("content://one")
        assertNotEquals(first.ids[0], second.ids[0])
        assertNull(taken(first.session, first.ids[0]))
        assertNull(taken(second.session, first.ids[0]))
    }

    @Test
    fun anOutdatedListingIsNeverPublished() {
        val older = sessions.begin()
        val newer = sessions.begin()
        assertNull(sessions.publish(older, listOf("a")))
        sessions.reset()
        assertNull(sessions.publish(newer, listOf("a")))
    }

    @Test
    fun aCancelledNewPickLeavesThePublishedFolderOpen() {
        val opened = open("a")
        sessions.begin()
        assertEquals("a", taken(opened.session, opened.ids[0]))
    }

    @Test
    fun oneCopyRunsAtATime() {
        val opened = open("a", "b")
        assertEquals("a", taken(opened.session, opened.ids[0]))
        assertTrue(sessions.claim(opened.session, opened.ids[1]) === FolderSessions.Claim.Busy)
        sessions.release(opened.session)
        assertEquals("b", taken(opened.session, opened.ids[1]))
    }

    @Test
    fun closingIsIdempotentAndDropsLateResults() {
        val old = open("a")
        val opened = open("b")
        sessions.close(old.session)
        assertTrue(sessions.isActive(opened.session))
        sessions.close(opened.session)
        sessions.close(opened.session)
        var delivered = false
        assertFalse(sessions.whileActive(opened.session) { delivered = true })
        assertFalse(delivered)
        assertNull(taken(opened.session, opened.ids[0]))
    }

    @Test
    fun aReloadDropsTheFolder() {
        val opened = open("a")
        sessions.reset()
        assertFalse(sessions.isActive(opened.session))
    }
}
