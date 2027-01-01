package com.anthriel.kita

import android.content.ContentResolver
import android.database.Cursor
import android.net.Uri
import android.os.CancellationSignal
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document

// Lists the direct children of a picked tree. Metadata only: no file is opened and nothing recurses.
internal object FolderQuery {
    class Unreadable : Exception()
    class Child(val uri: Uri, val name: String, val size: Long?)
    class Result(val children: List<Child>, val truncated: Boolean)

    private val COLUMNS = arrayOf(
        Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE,
        Document.COLUMN_SIZE, Document.COLUMN_FLAGS,
    )

    fun list(
        resolver: ContentResolver,
        tree: Uri,
        signal: CancellationSignal,
        supported: (String, String?) -> String?,
    ): Result {
        val source = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
        val cursor = resolver.query(source, COLUMNS, null, null, null, signal) ?: throw Unreadable()
        cursor.use {
            val id = it.getColumnIndexOrThrow(Document.COLUMN_DOCUMENT_ID)
            val name = it.getColumnIndexOrThrow(Document.COLUMN_DISPLAY_NAME)
            val type = it.getColumnIndex(Document.COLUMN_MIME_TYPE)
            val size = it.getColumnIndex(Document.COLUMN_SIZE)
            val flags = it.getColumnIndex(Document.COLUMN_FLAGS)
            val rows = generateSequence {
                signal.throwIfCanceled()
                if (!it.moveToNext()) return@generateSequence null
                FolderListing.Row(
                    it.text(id), it.text(name), it.text(type),
                    if (size < 0 || it.isNull(size)) null else it.getLong(size),
                    if (flags < 0) 0 else it.getInt(flags),
                )
            }
            val listing = FolderListing.collect(rows.iterator(), supported)
            // Cloud providers report an unfinished or failed load here.
            val failed = it.extras?.getString(DocumentsContract.EXTRA_ERROR) != null
            if (failed && listing.entries.isEmpty()) throw Unreadable()
            val partial = failed || it.extras?.getBoolean(DocumentsContract.EXTRA_LOADING) == true
            val children = listing.entries.map { entry ->
                Child(DocumentsContract.buildDocumentUriUsingTree(tree, entry.documentId), entry.name, entry.size)
            }
            return Result(children, listing.truncated || partial)
        }
    }

    private fun Cursor.text(column: Int) = if (column < 0) null else getString(column)
}
