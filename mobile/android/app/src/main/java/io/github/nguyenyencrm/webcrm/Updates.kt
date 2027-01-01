package io.github.nguyenyencrm.webcrm

import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.media.AudioManager
import android.os.Build
import android.os.PersistableBundle
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlin.concurrent.thread

private const val JOB = 1
/** Rời WebCRM lâu chừng này mới cài ngầm, để người vừa sang ứng dụng khác lấy mã xác minh quay lại vẫn còn trang đang điền. */
private const val AWAY_MS = 15 * 60_000L

/**
 * Tải và cài bản WebCRM mới. Từ Android 12, khi người dùng đã cho phép WebCRM cài ứng dụng, Android để WebCRM tự thay chính nó
 * mà không hỏi lại. Android chỉ nhận bản được ký bằng cùng một khóa.
 */
class Updates(private val context: Context, private val activity: MainActivity? = null) {
    private val folder = File(context.cacheDir, "updates")
    private val action = "${context.packageName}.CAP_NHAT"
    /** Có phải người dùng vừa bấm nút không; cài ngầm thì không bao giờ hiện hộp thoại. */
    private var asked = false
    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
                PackageInstaller.STATUS_SUCCESS -> Unit
                PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                    val question = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
                    if (asked && question != null) runCatching { activity?.startActivity(question) }
                    else intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, 0).let { runCatching { context.packageManager.packageInstaller.abandonSession(it) } }
                }
                PackageInstaller.STATUS_FAILURE_ABORTED -> Unit
                else -> if (asked) activity?.toast("Android không cài được bản mới. Hãy tải file từ trang WebCRM trên GitHub.")
            }
        }
    }

    init {
        ContextCompat.registerReceiver(context, receiver, IntentFilter(action), ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    fun stop() = context.unregisterReceiver(receiver)

    /** Android có để WebCRM tự cài mà không hỏi không. */
    val silent: Boolean get() = Build.VERSION.SDK_INT >= 31 && context.packageManager.canRequestPackageInstalls()

    private fun target(sha256: String): File {
        require(Regex("[0-9a-f]{64}").matches(sha256)) { "Mã không hợp lệ" }
        return File(folder, "$sha256.apk")
    }

    /** Hẹn cài ngầm. Android chạy việc này cả khi đã dừng WebCRM để lấy bộ nhớ. */
    fun installLater(sha256: String) {
        if (!silent || !target(sha256).exists()) return
        val job = JobInfo.Builder(JOB, ComponentName(context, UpdateJob::class.java)).setMinimumLatency(AWAY_MS)
            .setExtras(PersistableBundle().apply { putString("sha256", sha256) }).build()
        context.getSystemService(JobScheduler::class.java).schedule(job)
    }

    /** Người dùng đã quay lại. */
    fun stay() = context.getSystemService(JobScheduler::class.java).cancel(JOB)

    /** Trả về true khi bản mới đã nằm trên máy và khớp mã. Gọi ở luồng nền. */
    fun fetch(address: String, size: Long, sha256: String): Boolean {
        val file = target(sha256)
        if (file.exists() && hash(file) == sha256) return true
        folder.deleteRecursively()
        folder.mkdirs()
        val url = URL(address)
        require(url.protocol == "https" || BuildConfig.DEBUG && url.host == "localhost") { "Chỉ nhận địa chỉ https" }
        val part = File(folder, "dang-tai")
        val connection = url.openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 15_000
            connection.readTimeout = 30_000
            check(connection.responseCode == 200) { "Máy chủ trả lời ${connection.responseCode}" }
            var received = 0L
            part.outputStream().use { out ->
                connection.inputStream.use { input ->
                    val buffer = ByteArray(65_536)
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        received += count
                        if (received > size) throw IOException("File lớn hơn dự kiến")
                        out.write(buffer, 0, count)
                    }
                }
            }
            if (received != size || hash(part) != sha256) throw IOException("File tải về không khớp với bản trên GitHub")
            if (!part.renameTo(file)) throw IOException("Không ghi được file")
            return true
        } finally {
            part.delete()
            connection.disconnect()
        }
    }

    /** Gọi ở luồng nền. Cài xong, Android tự đóng WebCRM; lần mở sau là bản mới. */
    fun install(sha256: String, asked: Boolean) {
        if (!asked && !silent) return
        val file = target(sha256)
        if (!file.exists() || hash(file) != sha256) throw IOException("File đã tải không còn nguyên vẹn")
        this.asked = asked
        val installer = context.packageManager.packageInstaller
        for (old in installer.mySessions) runCatching { installer.abandonSession(old.sessionId) }
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(context.packageName)
        params.setSize(file.length())
        params.setInstallReason(PackageManager.INSTALL_REASON_USER)
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("webcrm", 0, file.length()).use { out ->
                file.inputStream().use { it.copyTo(out) }
                session.fsync(out)
            }
            // Android điền kết quả vào Intent này nên nó phải sửa được; đã chỉ rõ đích là chính ứng dụng.
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
            session.commit(PendingIntent.getBroadcast(context, id, Intent(action).setPackage(context.packageName), flags).intentSender)
        }
    }

    private fun hash(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(65_536)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                digest.update(buffer, 0, count)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }
}

/** Cài bản mới khi người dùng đã rời WebCRM một lúc. */
class UpdateJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        // Đang nghe nhạc hoặc đọc to ở nền thì để lần khác.
        if (getSystemService(AudioManager::class.java).isMusicActive) return false
        val sha256 = params.extras.getString("sha256") ?: return false
        thread {
            runCatching { Updates(applicationContext).install(sha256, asked = false) }.onFailure { Log.w("WebCRM", "Không cài được bản mới", it) }
            jobFinished(params, false)
        }
        return true
    }
    override fun onStopJob(params: JobParameters) = false
}
