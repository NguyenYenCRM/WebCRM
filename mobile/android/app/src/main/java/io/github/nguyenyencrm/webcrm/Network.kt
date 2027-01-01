package io.github.nguyenyencrm.webcrm

import org.json.JSONObject
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap

/** Tải chữ cho giao diện (RSS, gợi ý tìm kiếm, bản cập nhật). Không gửi và không nhận cookie của các tab. */
fun fetchText(address: String, limit: Int, agent: String): JSONObject {
    val url = URL(address)
    require(url.protocol == "https") { "Chỉ nhận địa chỉ https" }
    val connection = url.openConnection() as HttpURLConnection
    try {
        connection.connectTimeout = 8_000
        connection.readTimeout = 8_000
        connection.setRequestProperty("User-Agent", agent)
        connection.setRequestProperty("Accept-Language", "vi,en;q=0.8")
        val status = connection.responseCode
        val stream = if (status < 400) connection.inputStream else connection.errorStream
        val out = ByteArrayOutputStream()
        stream?.use {
            val buffer = ByteArray(16_384)
            while (out.size() < limit) {
                val count = it.read(buffer)
                if (count < 0) break
                out.write(buffer, 0, minOf(count, limit - out.size()))
            }
        }
        return JSONObject().put("ok", status in 200..299).put("status", status).put("text", out.toByteArray().decodeToString())
    } finally {
        connection.disconnect()
    }
}

private const val MAX_TEXT = 30_000_000
private val FILE_NAME = Regex("""[A-Za-z0-9][\w.-]{0,150}""")

/** Lời gọi tới máy chủ đồng bộ, dịch vụ AI và kho ngôn ngữ. Mỗi lời gọi có thể bị dừng giữa chừng. */
class Requests(private val models: File) {
    private val running = ConcurrentHashMap<String, HttpURLConnection>()

    private fun open(id: String, address: String): HttpURLConnection {
        val url = URL(address)
        require(url.protocol == "https") { "Chỉ nhận địa chỉ https" }
        return (url.openConnection() as HttpURLConnection).also {
            it.connectTimeout = 15_000
            running[id] = it
        }
    }
    private fun <T> use(id: String, connection: HttpURLConnection, work: () -> T): T = try {
        val result = work()
        if (!running.containsKey(id)) throw IOException("Đã dừng")
        result
    } finally {
        running.remove(id)
        connection.disconnect()
    }

    fun cancel(id: String) { running.remove(id)?.disconnect() }

    /** `stream`: gửi từng dòng ngay khi tới; câu trả lời báo lỗi thì luôn trả về một lần. */
    fun send(args: JSONObject, onLines: (String) -> Unit): JSONObject {
        val id = args.getString("id")
        val connection = open(id, args.getString("url"))
        return use(id, connection) {
            connection.requestMethod = args.getString("method")
            // Trợ lý AI có thể nghĩ lâu trước khi gửi chữ đầu tiên.
            connection.readTimeout = if (args.getBoolean("stream")) 120_000 else 30_000
            connection.instanceFollowRedirects = false
            val headers = args.getJSONObject("headers")
            for (name in headers.keys()) connection.setRequestProperty(name, headers.getString(name))
            if (!args.isNull("body")) {
                connection.doOutput = true
                connection.outputStream.use { it.write(args.getString("body").toByteArray()) }
            }
            val status = connection.responseCode
            val reader = (if (status < 400) connection.inputStream else connection.errorStream)?.bufferedReader()
            val text = when {
                reader == null -> ""
                status in 200..299 && args.getBoolean("stream") -> { reader.use { passLines(it, onLines) }; "" }
                else -> reader.use { readAll(it) }
            }
            JSONObject().put("status", status).put("text", text)
        }
    }
    private fun passLines(reader: BufferedReader, onLines: (String) -> Unit) {
        while (true) onLines((reader.readLine() ?: return) + "\n")
    }
    private fun readAll(reader: BufferedReader): String {
        val out = StringBuilder()
        val buffer = CharArray(16_384)
        while (true) {
            val count = reader.read(buffer)
            if (count < 0) return out.toString()
            out.appendRange(buffer, 0, count)
            if (out.length > MAX_TEXT) throw IOException("Câu trả lời quá lớn")
        }
    }

    /** Tải vào file tạm rồi mới đổi tên, nên file dở dang không bao giờ bị dùng. */
    fun fetch(id: String, address: String, name: String, limit: Long, onProgress: (Long, Long) -> Unit) {
        val target = model(name)
        val part = File(models, "$name.tai")
        val connection = open(id, address)
        try {
            use(id, connection) {
                connection.readTimeout = 30_000
                check(connection.responseCode == 200) { "Máy chủ trả lời ${connection.responseCode}" }
                val total = connection.contentLengthLong
                var received = 0L
                var told = 0L
                models.mkdirs()
                part.outputStream().use { out ->
                    connection.inputStream.use { input ->
                        val buffer = ByteArray(65_536)
                        while (true) {
                            val count = input.read(buffer)
                            if (count < 0) break
                            received += count
                            if (received > limit) throw IOException("File lớn hơn dự kiến")
                            out.write(buffer, 0, count)
                            val now = System.currentTimeMillis()
                            if (now - told > 200) { told = now; onProgress(received, total) }
                        }
                    }
                }
                if (total in 0..Long.MAX_VALUE && received != total) throw IOException("File chưa tải đủ")
                onProgress(received, received)
            }
            if (!part.renameTo(target)) throw IOException("Không ghi được file")
        } finally {
            part.delete()
        }
    }
    fun list(): JSONObject = JSONObject().apply { models.listFiles().orEmpty().filter { !it.name.endsWith(".tai") }.forEach { put(it.name, it.length()) } }
    fun delete(name: String) { model(name).delete() }
    private fun model(name: String): File {
        require(FILE_NAME.matches(name) && !name.endsWith(".tai")) { "Tên file không hợp lệ" }
        return File(models, name)
    }
}
