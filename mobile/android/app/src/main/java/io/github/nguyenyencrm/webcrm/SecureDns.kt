package io.github.nguyenyencrm.webcrm

import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.DataInputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

private const val CONNECT_MS = 10_000
private const val QUESTION_MS = 4_000

/**
 * WebView không cho chọn máy chủ DNS, nhưng cho chọn proxy. Khi bật, các trang đi qua một proxy SOCKS5 nhỏ ngay trong ứng dụng;
 * nó hỏi tên miền bằng DNS qua HTTPS rồi nối thẳng tới website. Nội dung https vẫn được mã hóa từ trang tới website.
 */
object SecureDns {
    private var server: ServerSocket? = null
    private var on = false

    /** Gọi ở luồng chính. Trả lời false khi máy này không làm được. */
    fun set(wanted: Boolean, done: (Boolean) -> Unit) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) return done(false)
        if (wanted == on) return done(true)
        // Mạng này bắt buộc đi qua proxy của nó, nên không thay được.
        if (wanted && !System.getProperty("http.proxyHost").isNullOrEmpty()) return done(false)
        val controller = ProxyController.getInstance()
        on = wanted
        if (!wanted) return controller.clearProxyOverride(Runnable::run) { done(true) }
        val port = runCatching { start() }.getOrElse { on = false; return done(false) }
        controller.setProxyOverride(ProxyConfig.Builder().addProxyRule("socks://127.0.0.1:$port").build(), Runnable::run) { done(true) }
    }

    private fun start(): Int {
        server?.takeUnless { it.isClosed }?.let { return it.localPort }
        val made = ServerSocket(0, 100, InetAddress.getByName("127.0.0.1"))
        server = made
        val workers = Executors.newCachedThreadPool { Thread(it, "dns-bao-mat").apply { isDaemon = true } }
        workers.execute {
            while (!made.isClosed) {
                val client = runCatching { made.accept() }.getOrNull() ?: continue
                workers.execute { runCatching { serve(client) { workers.execute(it) } }.onFailure { client.close() } }
            }
        }
        return made.localPort
    }

    private fun serve(client: Socket, run: (Runnable) -> Unit) {
        client.tcpNoDelay = true
        client.soTimeout = CONNECT_MS
        val input = DataInputStream(client.getInputStream())
        val output = client.getOutputStream()
        require(input.readUnsignedByte() == 5)
        input.readFully(ByteArray(input.readUnsignedByte()))
        output.write(byteArrayOf(5, 0))
        require(input.readUnsignedByte() == 5)
        val command = input.readUnsignedByte()
        input.readUnsignedByte()
        fun bytes(size: Int) = ByteArray(size).also(input::readFully)
        val addresses: () -> List<InetAddress> = when (input.readUnsignedByte()) {
            1 -> bytes(4).let { { listOf(InetAddress.getByAddress(it)) } }
            4 -> bytes(16).let { { listOf(InetAddress.getByAddress(it)) } }
            3 -> bytes(input.readUnsignedByte()).decodeToString().let { { resolve(it) } }
            else -> error("Loại địa chỉ lạ")
        }
        val port = input.readUnsignedShort()
        fun answer(code: Int) = output.write(byteArrayOf(5, code.toByte(), 0, 1, 0, 0, 0, 0, 0, 0))
        if (command != 1) return answer(7).also { client.close() }
        val found = runCatching(addresses).getOrDefault(emptyList())
        if (found.isEmpty()) return answer(4).also { client.close() }
        val site = connect(found, port) ?: return answer(5).also { client.close() }
        answer(0)
        client.soTimeout = 0
        run { pipe(site.getInputStream(), output, client, site) }
        pipe(input, site.getOutputStream(), site, client)
    }

    private fun connect(addresses: List<InetAddress>, port: Int): Socket? {
        for (address in addresses.take(4)) {
            val socket = Socket()
            if (runCatching { socket.connect(InetSocketAddress(address, port), CONNECT_MS) }.isSuccess) return socket.apply { tcpNoDelay = true }
            runCatching { socket.close() }
        }
        return null
    }

    /** Một phía gửi xong thì chỉ đóng chiều đó; lỗi thì đóng cả hai. */
    private fun pipe(from: InputStream, to: OutputStream, target: Socket, source: Socket) {
        try {
            val buffer = ByteArray(32_768)
            while (true) {
                val count = from.read(buffer)
                if (count < 0) break
                to.write(buffer, 0, count)
            }
            target.shutdownOutput()
            if (source.isOutputShutdown) { source.close(); target.close() }
        } catch (_: Exception) {
            runCatching { source.close() }
            runCatching { target.close() }
        }
    }

    /* ---- Hỏi tên ---- */

    private class Known(val addresses: List<InetAddress>, val until: Long)
    private val known = ConcurrentHashMap<String, Known>()
    private val LOCAL = Regex("""(^[^.]+|\.(local|localhost|internal|intranet|lan|home|corp|arpa))$""")

    private fun resolve(name: String): List<InetAddress> {
        val host = name.trimEnd('.').lowercase()
        // Tên trong mạng nội bộ không được gửi ra ngoài để hỏi.
        if (LOCAL.containsMatchIn(host)) return InetAddress.getAllByName(host).toList()
        val now = System.currentTimeMillis()
        known[host]?.takeIf { it.until > now }?.let { return it.addresses }
        val found = runCatching { ask("https://1.1.1.1/dns-query", host) }.recoverCatching { ask("https://8.8.8.8/resolve", host) }.getOrNull()
        if (found == null || found.addresses.isEmpty()) return InetAddress.getAllByName(host).toList()
        if (known.size > 1000) known.clear()
        known[host] = found
        return found.addresses
    }

    private fun ask(server: String, host: String): Known {
        val connection = URL("$server?name=${URLEncoder.encode(host, "UTF-8")}&type=A").openConnection() as HttpURLConnection
        connection.connectTimeout = QUESTION_MS
        connection.readTimeout = QUESTION_MS
        connection.setRequestProperty("Accept", "application/dns-json")
        check(connection.responseCode == 200) { "DNS trả lời ${connection.responseCode}" }
        val list = JSONObject(connection.inputStream.use { it.readBytes().decodeToString() }).optJSONArray("Answer")
        val answers = List(list?.length() ?: 0) { list!!.getJSONObject(it) }.filter { it.getInt("type") == 1 }
        val addresses = answers.map { InetAddress.getByName(it.getString("data")) }.filter { it is Inet4Address && !it.isSiteLocalAddress && !it.isLoopbackAddress && !it.isAnyLocalAddress }
        val seconds = (answers.minOfOrNull { it.optLong("TTL") } ?: 0).coerceIn(60, 3600)
        return Known(addresses, System.currentTimeMillis() + seconds * 1000)
    }
}
