package io.github.nguyenyencrm.webcrm

import android.Manifest
import android.app.DownloadManager
import android.content.Intent
import android.database.Cursor
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import androidx.core.net.toUri
import androidx.webkit.URLUtilCompat

/** Giao việc tải cho trình tải xuống của Android, nên vẫn tải tiếp khi WebCRM đã đóng. */
class Downloads(private val activity: MainActivity) {
    private val manager = activity.getSystemService(DownloadManager::class.java)
    private val handler = Handler(Looper.getMainLooper())
    private val watched = mutableSetOf<Long>()
    private val poll = Runnable { report() }

    fun start(url: String, agent: String, disposition: String?, mime: String?, cookies: String?, referer: String?) {
        if (!url.startsWith("http://", true) && !url.startsWith("https://", true)) {
            return activity.toast("WebCRM trên Android chưa tải được file do trang tự tạo ra.")
        }
        val run = { granted: Boolean ->
            if (!granted) activity.toast("Cần quyền lưu file để tải xuống.")
            else runCatching {
                val name = URLUtilCompat.guessFileName(url, disposition, mime)
                val request = DownloadManager.Request(url.toUri())
                    .setTitle(name).setMimeType(mime).addRequestHeader("User-Agent", agent)
                    .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
                if (!cookies.isNullOrEmpty()) request.addRequestHeader("Cookie", cookies)
                if (referer != null && referer.startsWith("http")) request.addRequestHeader("Referer", referer)
                watched += manager.enqueue(request)
                report()
            }.onFailure { activity.toast("Không tải được file này.") }
            Unit
        }
        if (Build.VERSION.SDK_INT <= 28) activity.withPermissions(Manifest.permission.WRITE_EXTERNAL_STORAGE, done = run) else run(true)
    }

    fun check(ids: List<String>) {
        val numbers = ids.mapNotNull { it.toLongOrNull() }
        watched += numbers
        report()
    }

    fun cancel(id: String) {
        val number = id.toLongOrNull() ?: return
        watched -= number
        manager.remove(number)
    }

    fun open(id: String) {
        val number = id.toLongOrNull()
        val uri = number?.let(manager::getUriForDownloadedFile) ?: return activity.toast("File không còn trên máy.")
        val intent = Intent(Intent.ACTION_VIEW).setDataAndType(uri, manager.getMimeTypeForDownloadedFile(number)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        runCatching { activity.startActivity(intent) }.onFailure { activity.toast("Máy chưa có ứng dụng mở được loại file này.") }
    }

    fun stop() = handler.removeCallbacks(poll)

    private fun report() {
        handler.removeCallbacks(poll)
        if (watched.isEmpty()) return
        val missing = watched.toMutableSet()
        manager.query(DownloadManager.Query().setFilterById(*watched.toLongArray()))?.use { row ->
            while (row.moveToNext()) {
                val id = row.long(DownloadManager.COLUMN_ID)
                missing -= id
                val status = when (row.long(DownloadManager.COLUMN_STATUS).toInt()) {
                    DownloadManager.STATUS_SUCCESSFUL -> "done"
                    DownloadManager.STATUS_FAILED -> "failed"
                    else -> "running"
                }
                if (status != "running") watched -= id
                val saved = row.getString(row.getColumnIndexOrThrow(DownloadManager.COLUMN_LOCAL_URI))?.toUri()?.lastPathSegment?.substringAfterLast('/')
                emit(id, saved ?: row.getString(row.getColumnIndexOrThrow(DownloadManager.COLUMN_TITLE)) ?: "File", status,
                    row.long(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR), row.long(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
            }
        }
        // Người dùng đã xóa trong ứng dụng Tải xuống của Android.
        for (id in missing) {
            watched -= id
            emit(id, "File", "failed", 0, 0)
        }
        if (watched.isNotEmpty()) handler.postDelayed(poll, 700)
    }

    private fun Cursor.long(column: String) = getLong(getColumnIndexOrThrow(column))

    private fun emit(id: Long, name: String, status: String, received: Long, total: Long) = activity.emit("download") {
        put("id", id.toString()).put("name", name).put("status", status).put("received", maxOf(0, received)).put("total", maxOf(0, total))
    }
}
