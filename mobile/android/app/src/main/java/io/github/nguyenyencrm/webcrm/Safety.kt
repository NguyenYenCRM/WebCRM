package io.github.nguyenyencrm.webcrm

import android.content.Context
import android.net.Uri
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.time.LocalDateTime
import java.time.ZoneOffset
import java.util.Collections

private val CATEGORIES = listOf("danger", "adult", "gambling")
private const val HASH = 6
private const val MAX_BYTES = 20_000_000

private fun JSONArray?.strings(): List<String> = if (this == null) emptyList() else List(length()) { getString(it) }

/** Đọc file do scripts/build-blocklist.mjs tạo ra; cách xếp dữ liệu ghi ở đầu file đó. */
class Blocklist(private val file: ByteArray) {
    val version: String
    private val sections = mutableMapOf<String, IntRange>()
    private val words: Map<String, List<String>>
    private val except: List<String>

    init {
        require(file.size > 8 && String(file, 0, 4, Charsets.ISO_8859_1) == "WCB1") { "Không phải danh sách chặn" }
        val size = ByteBuffer.wrap(file, 4, 4).int
        require(size in 1..(file.size - 8)) { "Danh sách chặn bị hỏng" }
        val about = JSONObject(String(file, 8, size, Charsets.UTF_8))
        version = about.getString("version")
        words = CATEGORIES.associateWith { about.getJSONObject("words").optJSONArray(it).strings() }
        except = about.getJSONArray("except").strings()
        var at = 8 + size
        for (category in CATEGORIES) {
            val count = about.getJSONObject("counts").getInt(category)
            require(count > 0 && count <= (file.size - at) / HASH) { "Danh sách chặn bị thiếu" }
            sections[category] = at until at + count * HASH
            at += count * HASH
        }
        require(at == file.size) { "Danh sách chặn bị thiếu" }
    }

    /** `site` là tên miền viết thường. Trang con của một tên bị chặn cũng bị chặn. */
    fun find(site: String, categories: Collection<String>): String? {
        val digest = MessageDigest.getInstance("SHA-256")
        val hashes = generateSequence(site) { name -> name.substringAfter('.', "").ifEmpty { null } }.map { digest.digest(it.toByteArray()) }.toList()
        val named = except.none { it in site }
        return categories.firstOrNull { category -> hashes.any { has(sections.getValue(category), it) } || named && words.getValue(category).any { it in site } }
    }

    private fun has(section: IntRange, hash: ByteArray): Boolean {
        var low = 0
        var high = (section.last + 1 - section.first) / HASH - 1
        while (low <= high) {
            val middle = (low + high) ushr 1
            val at = section.first + middle * HASH
            var order = 0
            for (i in 0 until HASH) {
                order = (file[at + i].toInt() and 255) - (hash[i].toInt() and 255)
                if (order != 0) break
            }
            if (order == 0) return true
            if (order < 0) low = middle + 1 else high = middle - 1
        }
        return false
    }
}

/** Trả lời một câu hỏi: trang này có bị chặn không. Việc tra nằm hoàn toàn trên máy. Dùng được từ mọi luồng. */
class Safety(private val context: Context) {
    @Volatile private var list: Blocklist? = null
    @Volatile private var switchedOn = CATEGORIES
    @Volatile private var allowed = emptyList<String>()
    /** Trang nguy hiểm mà người dùng vẫn chọn mở, chỉ nhớ tới khi tắt ứng dụng. */
    private val accepted = Collections.synchronizedSet(mutableSetOf<String>())
    private var checked = false
    private val saved = AtomicFile(File(context.filesDir, "blocklist.bin"))

    /** Đọc từ đĩa: gọi ngoài luồng giao diện, trước khi mở tab đầu tiên. */
    fun load() {
        if (list != null) return
        val bundled = runCatching { Blocklist(context.assets.open("blocklist.bin").use { it.readBytes() }) }.getOrNull()
        val newer = runCatching { Blocklist(saved.readFully()) }.getOrNull()
        list = listOfNotNull(bundled, newer).maxByOrNull { it.version }
    }

    fun configure(args: JSONObject) {
        switchedOn = CATEGORIES.filter { args.getBoolean(it) }
        allowed = args.getJSONArray("allowed").strings()
    }

    private fun siteOf(url: String): String? {
        val uri = Uri.parse(url)
        if (uri.scheme?.lowercase() !in setOf("http", "https")) return null
        return uri.host?.lowercase()?.trimEnd('.')?.removePrefix("www.")?.ifEmpty { null }
    }

    fun check(url: String): String? {
        val site = siteOf(url) ?: return null
        val category = list?.find(site, switchedOn) ?: return null
        if (category == "danger" && site in accepted) return null
        return if (allowed.any { site == it || site.endsWith(".$it") }) null else category
    }

    fun accept(url: String) {
        siteOf(url)?.let(accepted::add)
    }

    /** Danh sách đã quá ba ngày thì hỏi bản mới, mỗi lần mở ứng dụng một lần. Lỗi thì vẫn dùng danh sách đang có. */
    fun update(source: String) {
        val current = list?.version ?: ""
        if (checked || current > LocalDateTime.now(ZoneOffset.UTC).minusDays(3).toString().take(16)) return
        checked = true
        runCatching {
            if (download("$source/blocklist-version.txt").decodeToString().trim() <= current) return
            val file = download("$source/blocklist.bin")
            val fresh = Blocklist(file)
            if (fresh.version <= current) return
            list = fresh
            val stream = saved.startWrite()
            try {
                stream.write(file)
                saved.finishWrite(stream)
            } catch (error: Exception) {
                saved.failWrite(stream)
            }
        }
    }

    private fun download(address: String): ByteArray {
        val url = URL(address)
        require(url.protocol == "https")
        val connection = url.openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 10_000
            connection.readTimeout = 30_000
            check(connection.responseCode == 200)
            check(connection.contentLength <= MAX_BYTES)
            return connection.inputStream.use { it.readBytes() }
        } finally {
            connection.disconnect()
        }
    }
}
