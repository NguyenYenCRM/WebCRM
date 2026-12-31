package io.github.nguyenyencrm.webcrm

import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL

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
