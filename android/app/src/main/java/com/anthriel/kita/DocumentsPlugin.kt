package com.anthriel.kita

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.os.CancellationSignal
import android.os.Process
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.WebViewListener
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject
import java.io.File
import java.io.FileNotFoundException
import java.io.RandomAccessFile
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference

// Only what the user picked (document, backup or folder) or opened with Kıta is touched; no storage permission.
@CapacitorPlugin(name = "Documents")
class DocumentsPlugin : Plugin() {
    private class Refused(message: String) : Exception(message)
    private class Document(val file: File, val name: String, val size: Long)

    private companion object {
        const val MAX_BYTES = 80L * 1024 * 1024
        const val CHUNK = 384 * 1024
        const val MAX_OPEN = 3
        const val FOLDER_CLOSED = "Klasör kapatıldı. Yeniden seç."
        val BACKUP_NAME = Regex("[A-Za-z0-9_-]{1,60}\\.json")
        val EXTENSIONS = setOf(
            "pdf", "md", "markdown", "txt", "log", "csv", "tsv", "json", "xml", "html", "htm",
            "epub", "fb2", "docx", "odt", "rtf", "xlsx", "pptx", "cbz", "jpg", "jpeg", "png", "webp", "gif",
            "js", "mjs", "cjs", "jsx", "ts", "tsx", "py", "java", "kt", "kts", "c", "h", "cpp",
            "hpp", "cc", "cs", "go", "rs", "rb", "php", "swift", "sh", "bat", "ps1", "sql", "css",
            "scss", "less", "yaml", "yml", "toml", "ini", "cfg", "conf", "gradle", "lua", "dart",
            "r", "vue", "svelte", "tex", "rst",
        )
        // For providers whose display name carries no usable extension.
        val MIME_EXTENSIONS = mapOf(
            "application/pdf" to "pdf",
            "text/markdown" to "md",
            "text/x-markdown" to "md",
            "text/plain" to "txt",
            "text/csv" to "csv",
            "text/comma-separated-values" to "csv",
            "text/tab-separated-values" to "tsv",
            "application/json" to "json",
            "application/xml" to "xml",
            "text/xml" to "xml",
            "text/html" to "html",
            "application/xhtml+xml" to "html",
            "application/epub+zip" to "epub",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document" to "docx",
            "application/vnd.oasis.opendocument.text" to "odt",
            "application/x-fictionbook+xml" to "fb2",
            "application/x-fictionbook" to "fb2",
            "application/x-fb2+xml" to "fb2",
            "application/fb2+xml" to "fb2",
            "application/rtf" to "rtf",
            "application/x-rtf" to "rtf",
            "text/rtf" to "rtf",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" to "xlsx",
            "application/vnd.openxmlformats-officedocument.presentationml.presentation" to "pptx",
            "application/vnd.comicbook+zip" to "cbz",
            "application/x-cbz" to "cbz",
            "image/jpeg" to "jpg",
            "image/png" to "png",
            "image/webp" to "webp",
            "image/gif" to "gif",
        )

        // The name the reader opens a file under, or null if it cannot. `type` is asked only when needed.
        fun typedName(name: String, type: () -> String?): String? {
            val extension = name.substringAfterLast('.', "").lowercase(Locale.ROOT)
            if (extension in EXTENSIONS) return name
            val mime = type()?.lowercase(Locale.ROOT)
            val guess = MIME_EXTENSIONS[mime] ?: return null
            // "text/plain" is too vague to override an extension the file already has.
            return if (extension.isEmpty() || mime != "text/plain") "$name.$guess" else null
        }
    }

    // One thread owns the open documents and keeps slow providers off the UI thread.
    private val worker = Executors.newSingleThreadExecutor()
    private val incoming = AtomicReference<Uri?>()
    private val open = LinkedHashMap<String, Document>()
    private var picking = false
    private val backup = BackupTransfer()
    private val folders = FolderSessions<FolderQuery.Child>()
    // Listing runs apart from the worker, so a stuck provider cannot freeze the open document.
    private val lister = Executors.newCachedThreadPool()
    private var folderTicket = 0L // Main thread only, like the signal below.
    private var listing: CancellationSignal? = null
    private val folder get() = File(context.cacheDir, "documents")

    // Enabled only while the reader is open, so Back keeps its system behaviour everywhere else.
    private val back = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            if (bridge.webView.url?.startsWith(bridge.localUrl + "/") == true) {
                bridge.triggerWindowJSEvent("kita-back")
            } else {
                isEnabled = false
                activity.onBackPressedDispatcher.onBackPressed()
            }
        }
    }

    override fun load() {
        activity.onBackPressedDispatcher.addCallback(activity, back)
        // A reloaded page has no open reader until it says so again.
        bridge.addWebViewListener(object : WebViewListener() {
            override fun onPageStarted(webView: WebView) {
                back.isEnabled = false
                dropFolder()
            }
        })
        // Copies left behind by a killed process.
        worker.execute { folder.deleteRecursively() }
    }

    override fun handleOnNewIntent(intent: Intent) {
        super.handleOnNewIntent(intent)
        if (intent.action != Intent.ACTION_VIEW) return
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        offer(intent.data ?: return)
    }

    override fun handleOnDestroy() {
        dropFolder()
        lister.shutdown()
        worker.execute {
            open.values.forEach { it.file.delete() }
            open.clear()
        }
        worker.shutdown()
    }

    private fun offer(uri: Uri) {
        incoming.set(uri)
        bridge.triggerWindowJSEvent("kita-document")
    }

    @PluginMethod
    fun reading(call: PluginCall) {
        val visible = call.getBoolean("open") == true
        activity.runOnUiThread {
            back.isEnabled = visible
            call.resolve()
        }
    }

    @PluginMethod
    fun pick(call: PluginCall) {
        activity.runOnUiThread {
            if (picking) {
                call.reject("Dosya seçici zaten açık.")
                return@runOnUiThread
            }
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*") // Many providers mislabel Markdown and code; checked after picking.
            picking = true
            try {
                startActivityForResult(call, intent, "picked")
            } catch (_: ActivityNotFoundException) {
                picking = false
                call.reject("Telefonda dosya seçici bulunamadı.")
            }
        }
    }

    @ActivityCallback
    private fun picked(call: PluginCall?, result: ActivityResult) {
        picking = false
        val uri = if (result.resultCode == Activity.RESULT_OK) result.data?.data else null
        // The WebView that asked is gone after a process restart; hand the file over via pending().
        if (call == null || call.callbackId == PluginCall.CALLBACK_ID_DANGLING) {
            if (uri != null) offer(uri)
            return
        }
        if (uri == null) call.resolve(JSObject()) else worker.execute { deliver(call, uri) }
    }

    @PluginMethod
    fun pending(call: PluginCall) {
        worker.execute {
            val uri = incoming.getAndSet(null)
            if (uri == null) call.resolve(JSObject()) else deliver(call, uri)
        }
    }

    @PluginMethod
    fun read(call: PluginCall) {
        worker.execute {
            val document = open[call.getString("id").orEmpty()]
            if (document == null) {
                call.reject("Dosya artık açık değil. Yeniden seç.")
                return@execute
            }
            val offset = call.data.optLong("offset", -1)
            if (offset < 0 || offset > document.size) {
                call.reject("Dosya okuma konumu geçersiz.")
                return@execute
            }
            try {
                val bytes = ByteArray(minOf(CHUNK.toLong(), document.size - offset).toInt())
                RandomAccessFile(document.file, "r").use {
                    it.seek(offset)
                    it.readFully(bytes)
                }
                call.resolve(JSObject().put("data", Base64.encodeToString(bytes, Base64.NO_WRAP)))
            } catch (_: Exception) {
                call.reject("Dosya okunamadı. Yeniden seç.")
            }
        }
    }

    @PluginMethod
    fun close(call: PluginCall) {
        worker.execute {
            open.remove(call.getString("id").orEmpty())?.file?.delete()
            call.resolve()
        }
    }

    // Folders. Read access lasts only as long as the system's temporary grant; it is never persisted,
    // and no URI or path crosses to the web view.

    @PluginMethod
    fun pickFolder(call: PluginCall) {
        choose(call, Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), "folderPicked") {
            folderTicket = folders.begin()
            listing?.cancel()
        }
    }

    @ActivityCallback
    private fun folderPicked(call: PluginCall?, result: ActivityResult) {
        picking = false
        val uri = if (result.resultCode == Activity.RESULT_OK) result.data?.data else null
        if (lost(call, uri, "Kıta yeniden başladı; klasör açılmadı. Klasörü yeniden seç.")) return
        val waiting = call ?: return
        val ticket = folderTicket
        if (uri == null || !folders.isCurrent(ticket)) {
            waiting.resolve(JSObject())
            return
        }
        val signal = CancellationSignal()
        listing = signal
        lister.execute { listFolder(waiting, uri, ticket, signal) }
    }

    private fun listFolder(call: PluginCall, tree: Uri, ticket: Long, signal: CancellationSignal) {
        try {
            requireForeign(tree)
            val result = FolderQuery.list(context.contentResolver, tree, signal) { name, type ->
                typedName(name) { type }
            }
            val opened = folders.publish(ticket, result.children)
            if (opened == null) {
                call.resolve(JSObject())
                return
            }
            val entries = JSArray()
            result.children.forEachIndexed { index, child ->
                val entry = JSObject().put("id", opened.ids[index]).put("name", child.name)
                entries.put(entry.put("size", child.size ?: JSONObject.NULL))
            }
            call.resolve(
                JSObject().put("session", opened.session).put("entries", entries).put("truncated", result.truncated),
            )
        } catch (error: Exception) {
            when {
                // Outdated by a newer pick or a reload: same answer as a cancelled picker.
                !folders.isCurrent(ticket) -> call.resolve(JSObject())
                error is Refused -> call.reject("Bu klasör desteklenmiyor. Başka bir klasör seç.")
                error is SecurityException -> call.reject("Klasöre erişim izni yok. Klasörü yeniden seç.")
                else -> call.reject("Klasör okunamadı. Yeniden seç.")
            }
        }
    }

    @PluginMethod
    fun openFolderFile(call: PluginCall) {
        val session = call.getString("session").orEmpty()
        when (val claim = folders.claim(session, call.getString("id").orEmpty())) {
            is FolderSessions.Claim.Taken ->
                worker.execute { deliver(call, claim.file.uri, claim.file.name, session) }
            FolderSessions.Claim.Busy -> call.reject("Bir dosya zaten açılıyor.")
            FolderSessions.Claim.Unknown -> call.reject("Klasör artık açık değil. Yeniden seç.")
        }
    }

    @PluginMethod
    fun closeFolder(call: PluginCall) {
        folders.close(call.getString("session").orEmpty())
        call.resolve()
    }

    private fun dropFolder() {
        folders.reset()
        listing?.cancel()
        listing = null
    }

    // Backups. The text is staged before the picker opens: a pending call's options end up in the
    // saved instance state, which cannot hold something this large. Their results never go
    // through picked/offer, so a backup is not opened as a document.

    @PluginMethod
    fun stageBackup(call: PluginCall) {
        worker.execute {
            try {
                backup.stage(call.getString("data")!!, call.getBoolean("first") == true)
                call.resolve()
            } catch (_: BackupTransfer.TooLarge) {
                call.reject("Yedek 20 MB sınırını aşıyor.")
            } catch (_: Exception) {
                call.reject("Yedek hazırlanamadı. Yeniden dene.")
            }
        }
    }

    @PluginMethod
    fun saveBackup(call: PluginCall) {
        val name = call.getString("name").orEmpty()
        if (!BACKUP_NAME.matches(name)) {
            call.reject("Yedek adı geçersiz.")
            return
        }
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/json")
            .putExtra(Intent.EXTRA_TITLE, name)
        choose(call, intent, "backupSaved")
    }

    @PluginMethod
    fun openBackup(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*") // Providers often mislabel JSON; the web side validates the content.
        choose(call, intent, "backupOpened")
    }

    @PluginMethod
    fun readBackup(call: PluginCall) {
        worker.execute {
            val bytes = backup.slice(call.data.optLong("offset", -1))
            if (bytes == null) {
                call.reject("Yedek artık açık değil. Yeniden seç.")
            } else {
                call.resolve(JSObject().put("data", Base64.encodeToString(bytes, Base64.NO_WRAP)))
            }
        }
    }

    @PluginMethod
    fun closeBackup(call: PluginCall) {
        worker.execute {
            backup.clear()
            call.resolve()
        }
    }

    private fun choose(call: PluginCall, intent: Intent, callback: String, starting: () -> Unit = {}) {
        activity.runOnUiThread {
            if (picking) {
                call.reject("Dosya seçici zaten açık.")
                return@runOnUiThread
            }
            picking = true
            starting()
            try {
                startActivityForResult(call, intent, callback)
            } catch (_: ActivityNotFoundException) {
                picking = false
                call.reject("Telefonda dosya seçici bulunamadı.")
            }
        }
    }

    // After a process restart nothing is waiting for the result and the staged text is gone.
    private fun lost(call: PluginCall?, uri: Uri?, message: String): Boolean {
        if (call != null && call.callbackId != PluginCall.CALLBACK_ID_DANGLING) return false
        if (uri != null) Toast.makeText(context, message, Toast.LENGTH_LONG).show()
        return true
    }

    @ActivityCallback
    private fun backupSaved(call: PluginCall?, result: ActivityResult) {
        picking = false
        val uri = if (result.resultCode == Activity.RESULT_OK) result.data?.data else null
        if (lost(call, uri, "Kıta yeniden başladı; yedek yazılmadı. Yeniden dışa aktar.")) return
        val waiting = call ?: return
        worker.execute {
            try {
                if (uri == null) {
                    waiting.resolve(JSObject().put("saved", false))
                } else {
                    requireForeign(uri)
                    backup.save(context.contentResolver, uri)
                    waiting.resolve(JSObject().put("saved", true))
                }
            } catch (error: Refused) {
                waiting.reject(error.message)
            } catch (_: Exception) {
                waiting.reject("Yedek yazılamadı. Dosya boş veya eksik kalmış olabilir; yeniden dışa aktar.")
            } finally {
                backup.clearOutgoing()
            }
        }
    }

    @ActivityCallback
    private fun backupOpened(call: PluginCall?, result: ActivityResult) {
        picking = false
        val uri = if (result.resultCode == Activity.RESULT_OK) result.data?.data else null
        if (lost(call, uri, "Kıta yeniden başladı; yedek açılmadı. Dosyayı yeniden seç.")) return
        val waiting = call ?: return
        if (uri == null) {
            waiting.resolve(JSObject())
            return
        }
        worker.execute {
            try {
                requireForeign(uri)
                waiting.resolve(JSObject().put("size", backup.load(context.contentResolver, uri)))
            } catch (error: Refused) {
                waiting.reject(error.message)
            } catch (_: BackupTransfer.TooLarge) {
                waiting.reject("Dosya 20 MB yedek sınırını aşıyor.")
            } catch (_: Exception) {
                waiting.reject("Yedek okunamadı. Dosyayı yeniden seç.")
            }
        }
    }

    // `session` is set for folder files: closing the folder aborts the copy and drops the result.
    private fun deliver(call: PluginCall, uri: Uri, fallback: String? = null, session: String? = null) {
        fun release() {
            if (session != null) folders.release(session)
        }
        fun refuse(message: String?) {
            release()
            call.reject(message)
        }
        try {
            val id = UUID.randomUUID().toString()
            val document = copy(uri, id, fallback) { session == null || folders.isActive(session) }
            val publish = {
                open[id] = document
                while (open.size > MAX_OPEN) open.remove(open.keys.first())?.file?.delete()
                call.resolve(JSObject().put("name", document.name).put("size", document.size).put("id", id))
            }
            release() // Before resolving, so the page may ask for the next file at once.
            if (session == null) {
                publish()
            } else if (!folders.whileActive(session, publish)) {
                document.file.delete()
                call.reject(FOLDER_CLOSED)
            }
        } catch (error: Refused) {
            refuse(error.message)
        } catch (_: SecurityException) {
            refuse("Dosyaya erişim izni yok. Dosyayı Kıta içinden seç.")
        } catch (_: FileNotFoundException) {
            refuse("Dosya bulunamadı veya açılamadı.")
        } catch (_: Exception) {
            refuse("Dosya alınamadı. Boş alanı ve bağlantını kontrol edip yeniden dene.")
        }
    }

    // A private cache copy gives an exact size even when the provider reports none or a wrong one.
    private fun copy(uri: Uri, id: String, fallback: String?, wanted: () -> Boolean): Document {
        requireForeign(uri)
        var label: String? = null
        var declared = -1L
        context.contentResolver.query(
            uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null,
        )?.use { cursor ->
            if (cursor.moveToFirst()) {
                val nameColumn = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val sizeColumn = cursor.getColumnIndex(OpenableColumns.SIZE)
                if (nameColumn >= 0) label = cursor.getString(nameColumn)
                if (sizeColumn >= 0 && !cursor.isNull(sizeColumn)) declared = cursor.getLong(sizeColumn)
            }
        }
        val name = supportedName(label ?: fallback ?: uri.lastPathSegment, uri)
        if (declared > MAX_BYTES) throw tooLarge()

        val directory = folder.apply { mkdirs() }
        val file = File(directory, id)
        var complete = false
        try {
            var total = 0L
            val input = context.contentResolver.openInputStream(uri) ?: throw FileNotFoundException()
            input.use { source ->
                file.outputStream().use { target ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        if (!wanted()) throw Refused(FOLDER_CLOSED)
                        val count = source.read(buffer)
                        if (count < 0) break
                        total += count
                        if (total > MAX_BYTES) throw tooLarge()
                        target.write(buffer, 0, count)
                    }
                }
            }
            complete = true
            return Document(file, name, total)
        } finally {
            if (!complete) file.delete()
        }
    }

    private fun tooLarge() = Refused("Dosya 80 MB sınırını aşıyor.")

    // Rejects file/network URIs and our own providers, which could expose private app data.
    private fun requireForeign(uri: Uri) {
        val refused = Refused("Bu dosya adresi desteklenmiyor. Dosyayı Kıta içinden seç.")
        if (uri.scheme != ContentResolver.SCHEME_CONTENT) throw refused
        val authority = uri.authority?.substringAfterLast('@') // strip the "userId@" prefix
        if (authority.isNullOrEmpty()) throw refused
        val own = context.packageName
        if (authority == own || authority.startsWith("$own.")) throw refused
        val provider = context.packageManager.resolveContentProvider(authority, 0)
        if (provider?.applicationInfo?.uid == Process.myUid()) throw refused
    }

    private fun supportedName(raw: String?, uri: Uri): String {
        val name = raw.orEmpty().substringAfterLast('/').substringAfterLast('\\')
            .filterNot { it.isISOControl() }.trim().takeLast(180).ifEmpty { "belge" }
        return typedName(name) { context.contentResolver.getType(uri) }
            ?: throw Refused("Bu dosya türü desteklenmiyor.")
    }
}
