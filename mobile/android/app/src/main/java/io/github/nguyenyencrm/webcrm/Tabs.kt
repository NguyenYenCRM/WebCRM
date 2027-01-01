package io.github.nguyenyencrm.webcrm

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.net.http.SslError
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.core.net.toUri
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.Profile
import androidx.webkit.ProfileStore
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.UUID

private const val PRIVATE_PREFIX = "rieng-tu-"
/** Mã lỗi của trang bị chặn, theo sau là loại; giao diện dựa vào đây để vẽ trang cảnh báo. */
private const val BLOCKED = "BLOCKED_"
private const val BLANK = "about:blank"
private val ANYWHERE = setOf("*")
private fun isWeb(url: String?) = url != null && (url.startsWith("https://", true) || url.startsWith("http://", true))

/** Các khung web. Tab riêng tư dùng một hồ sơ WebView riêng, bị dọn khi tab riêng tư cuối cùng đóng. */
class TabManager(val activity: MainActivity, private val container: FrameLayout, val downloads: Downloads) {
    private val tabs = LinkedHashMap<String, WebTab>()
    private var shown: String? = null
    private var privateProfile: String? = null
    var zoom = 100
        private set
    val canBePrivate = WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)

    /** Bỏ dấu hiệu WebView: nhiều website từ chối phục vụ hoặc không cho đăng nhập khi thấy "; wv". */
    val mobileAgent: String = WebSettings.getDefaultUserAgent(activity).replace("; wv", "").replace(Regex(" Version/\\S+"), "")
    val desktopAgent: String = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) ${Regex("Chrome/\\S+").find(mobileAgent)?.value ?: "Chrome/140.0.0.0"} Safari/537.36"

    /** Mã chạy lúc bắt đầu mỗi trang; WebView cũ không có chỗ này thì các chức năng trong trang không có. */
    val canScript = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
    var scripts = emptyList<String>()
        private set
    var deviceAutofill = false
        private set

    init {
        // Hồ sơ riêng tư còn sót lại khi ứng dụng bị tắt giữa chừng.
        if (canBePrivate) ProfileStore.getInstance().run {
            allProfileNames.filter { it.startsWith(PRIVATE_PREFIX) }.forEach { runCatching { deleteProfile(it) } }
        }
    }

    operator fun get(id: String): WebTab? = tabs[id]

    fun open(id: String, url: String, isPrivate: Boolean, desktop: Boolean, zoom: Int) {
        this.zoom = zoom
        if (tabs.containsKey(id)) return
        create(id, isPrivate, desktop, null).load(url)
    }

    private fun create(id: String, isPrivate: Boolean, desktop: Boolean, opener: String?): WebTab {
        check(!isPrivate || canBePrivate) { "Máy này không có tab riêng tư" }
        val profile = if (isPrivate) privateProfile ?: "$PRIVATE_PREFIX${System.currentTimeMillis()}".also { privateProfile = it } else Profile.DEFAULT_PROFILE_NAME
        val tab = WebTab(this, id, profile, isPrivate, desktop, opener)
        tabs[id] = tab
        tab.web.visibility = View.GONE
        container.addView(tab.web, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        return tab
    }

    /** Trang mở cửa sổ mới: tạo tab cùng loại (thường hoặc riêng tư) với tab đã mở nó. */
    fun openPopup(opener: WebTab, result: Message) {
        val tab = create("n${UUID.randomUUID()}", opener.isPrivate, opener.desktop, hostOf(opener.web.url.orEmpty()))
        activity.emit("opened") { put("id", tab.id).put("opener", opener.id).put("private", tab.isPrivate).put("url", BLANK).put("background", false) }
        (result.obj as WebView.WebViewTransport).webView = tab.web
        result.sendToTarget()
    }

    fun show(id: String?) {
        shown = id
        for (tab in tabs.values) tab.web.visibility = if (tab.id == id) View.VISIBLE else View.GONE
        if (id != null) {
            // Vừa gõ xong ở thanh địa chỉ: Android giữ bàn phím lại khi chuyển sang khung khác, nên phải tự đóng.
            activity.hideKeyboard()
            tabs[id]?.web?.requestFocus()
        }
    }

    fun useScripts(agent: String, page: String) {
        scripts = listOf(agent, page).filter(String::isNotEmpty)
        tabs.values.forEach(WebTab::applyScripts)
    }

    fun useAutofill(device: Boolean) {
        deviceAutofill = device
        tabs.values.forEach(WebTab::applyAutofill)
    }

    fun setZoom(value: Int) {
        zoom = value
        tabs.values.forEach { it.web.settings.textZoom = value }
    }

    fun close(id: String) {
        val tab = tabs.remove(id) ?: return
        val profile = if (tab.isPrivate && tabs.values.none { it.isPrivate }) privateProfile else null
        if (profile != null) tab.web.clearCache(true)
        container.removeView(tab.web)
        tab.web.stopLoading()
        tab.web.destroy()
        if (profile != null) {
            // Hồ sơ đang nằm trong bộ nhớ thì chưa xóa hẳn được: dọn sạch ngay, xóa thư mục ở lần mở ứng dụng sau.
            ProfileStore.getInstance().getProfile(profile)?.run {
                cookieManager.removeAllCookies(null)
                webStorage.deleteAllData()
                geolocationPermissions.clearAll()
            }
            privateProfile = null
        }
    }

    fun closeAll() = tabs.keys.toList().forEach(::close)

    fun crashed(tab: WebTab) {
        close(tab.id)
        activity.emit("crashed") { put("id", tab.id) }
    }
}

@SuppressLint("SetJavaScriptEnabled")
class WebTab(private val manager: TabManager, val id: String, profile: String, val isPrivate: Boolean, var desktop: Boolean, private val opener: String?) {
    /** Tab do một trang mở ra; `opener` là tên của trang đó. */
    private val popup = opener != null
    private val activity = manager.activity
    val web = WebView(activity)
    private var loading = true
    private var progress = 0
    private var error: Pair<String, String>? = null
    private var failedUrl: String? = null
    private var lastEvent = ""
    /** Các quyền đã đồng ý cho từng website, chỉ nhớ trong lúc tab còn mở. */
    private val granted = mutableSetOf<String>()
    private val cookies: CookieManager
    /** Trang đang mở, đọc từ các luồng tải. */
    @Volatile private var pageHost = ""
    private var handlers = emptyList<ScriptHandler>()
    /** Đường dây tới mã `agent` của trang đang mở, và số hiệu của trang đó. */
    private var page: Pair<String, JavaScriptReplyProxy>? = null

    init {
        // Phải đặt hồ sơ trước mọi thao tác khác trên khung web.
        if (manager.canBePrivate) {
            WebViewCompat.setProfile(web, profile)
            cookies = WebViewCompat.getProfile(web).cookieManager
        } else {
            cookies = CookieManager.getInstance()
        }
        cookies.setAcceptThirdPartyCookies(web, false)
        web.settings.run {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = false
            builtInZoomControls = true
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            textZoom = manager.zoom
            userAgentString = if (desktop) manager.desktopAgent else manager.mobileAgent
        }
        if (manager.canScript) {
            WebViewCompat.addWebMessageListener(web, "webcrmPage", ANYWHERE) { _, message, origin, isMainFrame, reply ->
                if (isMainFrame) message.data?.let { receive(it, origin.toString(), reply) }
            }
            applyScripts()
        }
        applyAutofill()
        web.webViewClient = Client()
        web.webChromeClient = Chrome()
        web.setFindListener { index, count, _ -> activity.emit("found") { put("id", id).put("index", index).put("count", count) } }
        web.setDownloadListener { url, agent, disposition, mime, _ ->
            if (activity.safety.check(url) == "danger") return@setDownloadListener activity.toast("Đã chặn một file từ trang nguy hiểm.")
            manager.downloads.start(url, agent, disposition, mime, cookies.getCookie(url), web.url)
            loading = false
            // Tab chỉ được mở ra để tải file thì đóng luôn.
            if (popup && !isWeb(web.url)) activity.emit("closed") { put("id", id) } else sync()
        }
        web.setOnLongClickListener { showLinkMenu() }
    }

    /** Áp dụng từ trang mở sau đó. */
    fun applyScripts() {
        if (!manager.canScript) return
        handlers.forEach(ScriptHandler::remove)
        handlers = manager.scripts.map { WebViewCompat.addDocumentStartJavaScript(web, it, ANYWHERE) }
    }

    /** Mặc định WebCRM tự điền mật khẩu, nên bảo dịch vụ tự điền của máy đứng ngoài để không hỏi hai lần. */
    fun applyAutofill() {
        web.importantForAutofill = if (manager.deviceAutofill) View.IMPORTANT_FOR_AUTOFILL_AUTO else View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
    }

    private fun receive(text: String, origin: String, reply: JavaScriptReplyProxy) {
        val doc = runCatching { JSONObject(text).getString("doc") }.getOrNull() ?: return
        page = doc to reply
        val url = web.url?.takeIf { hostOf(it) == hostOf(origin) } ?: origin
        activity.emit("page") { put("id", id).put("doc", doc).put("origin", origin).put("url", url).put("text", text) }
    }
    fun post(doc: String, text: String) {
        val (current, reply) = page ?: return
        if (doc == current) reply.postMessage(text)
    }

    fun load(url: String) {
        begin()
        if (!blocks(url)) web.loadUrl(url)
    }

    /** Trang bị chặn không được tải; trang đang xem còn nguyên bên dưới để quay lại. */
    private fun blocks(url: String): Boolean {
        val category = activity.safety.check(url) ?: return false
        fail(url, BLOCKED + category, "")
        return true
    }
    /** Đang che một trang tốt: Quay lại chỉ cần bỏ trang cảnh báo đi. */
    private val covers get() = error?.first?.startsWith(BLOCKED) == true && isWeb(web.url) && activity.safety.check(web.url!!) == null

    /** Người dùng đã đọc cảnh báo và vẫn muốn mở. Chỉ dùng được cho trang nguy hiểm. */
    fun accept() {
        val url = failedUrl ?: return
        if (error?.first != BLOCKED + "danger") return
        activity.safety.accept(url)
        load(url)
    }
    fun back() {
        val covered = covers
        begin()
        if (!covered) return web.goBack()
        loading = false
        sync()
    }
    fun forward() { begin(); web.goForward() }
    fun reload() {
        val failed = failedUrl
        begin()
        if (failed != null) load(failed) else web.reload()
    }
    fun stop() {
        web.stopLoading()
        loading = false
        sync()
    }
    fun useDesktop(on: Boolean) {
        desktop = on
        web.settings.userAgentString = if (on) manager.desktopAgent else manager.mobileAgent
        reload()
    }

    private fun begin() {
        error = null
        failedUrl = null
        loading = true
        progress = 0
    }

    private fun sync() {
        val event = JSONObject().put("id", id).put("url", failedUrl ?: web.url ?: "").put("title", if (error == null) web.title?.takeUnless { it == web.url || it == BLANK } ?: "" else "")
            .put("loading", loading).put("progress", progress).put("back", covers || web.canGoBack()).put("forward", web.canGoForward())
            .put("error", error?.let { JSONObject().put("code", it.first).put("message", it.second) } ?: JSONObject.NULL)
        val text = event.toString()
        if (text == lastEvent) return
        lastEvent = text
        activity.emit("tab") { event.keys().forEach { put(it, event.get(it)) } }
    }

    private fun fail(url: String, code: String, message: String) {
        failedUrl = url
        error = code to message
        loading = false
        sync()
    }

    private inner class Client : WebViewClient() {
        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
            pageHost = hostOf(url)
            if (url != failedUrl) {
                error = null
                failedUrl = null
                loading = true
            }
            sync()
        }
        override fun onPageFinished(view: WebView, url: String) {
            loading = false
            progress = 100
            sync()
        }
        override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) = sync()
        override fun onReceivedError(view: WebView, request: WebResourceRequest, problem: WebResourceError) {
            if (request.isForMainFrame) fail(request.url.toString(), problem.errorCode.toString(), explain(problem.errorCode))
        }
        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, problem: SslError) {
            handler.cancel()
            if (problem.url == view.url || view.url == null || isMainUrl(problem.url)) fail(problem.url, "SSL", "Chứng chỉ bảo mật của website không hợp lệ, nên WebCRM không mở để bảo vệ bạn.")
        }
        private fun isMainUrl(url: String) = loading && url == web.originalUrl
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            manager.crashed(this@WebTab)
            return true
        }
        /** Mọi đường còn lại (lùi, tiến, tải lại, tab con, khung nhúng, hình ảnh). Android gọi ở luồng khác. */
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val url = request.url.toString()
            if (activity.safety.check(url) != null) {
                if (request.isForMainFrame) activity.runOnUiThread { blocks(url) }
                return nothing()
            }
            if (!request.isForMainFrame) {
                val headers = request.requestHeaders.orEmpty()
                val from = hostOf(headers["Referer"].orEmpty()).ifEmpty { pageHost }
                return if (activity.ads.blocks(url, AdMatcher.typesOf(url, headers["Accept"].orEmpty()), pageHost, from)) nothing() else null
            }
            // Cửa sổ quảng cáo bật ra khi chạm vào trang: đóng ngay, không để lại tab trống.
            if (opener != null && pageHost.isEmpty() && activity.ads.blocks(url, emptyList(), opener, opener)) {
                activity.runOnUiThread { activity.emit("closed") { put("id", id) } }
                return nothing()
            }
            pageHost = hostOf(url)
            return null
        }
        private fun nothing() = WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url
            // Gồm cả lúc một trang tốt tự chuyển sang trang xấu. Khung nhúng bị chặn thì để trống.
            if (activity.safety.check(url.toString()) != null) {
                if (request.isForMainFrame) blocks(url.toString())
                return true
            }
            if (request.isForMainFrame && isWeb(url.toString())) pageHost = hostOf(url.toString())
            if (isWeb(url.toString()) || url.scheme in setOf("about", "blob", "data")) return false
            if (request.isForMainFrame && (request.hasGesture() || request.isRedirect)) openExternal(url)
            return true
        }
    }

    private fun explain(code: Int) = when (code) {
        WebViewClient.ERROR_HOST_LOOKUP -> "Không tìm thấy website này. Hãy kiểm tra địa chỉ và kết nối mạng."
        WebViewClient.ERROR_CONNECT, WebViewClient.ERROR_IO -> "Không kết nối được tới website. Hãy kiểm tra mạng rồi thử lại."
        WebViewClient.ERROR_TIMEOUT -> "Website trả lời quá lâu."
        WebViewClient.ERROR_REDIRECT_LOOP -> "Website chuyển hướng vòng quanh không dứt."
        WebViewClient.ERROR_FAILED_SSL_HANDSHAKE -> "Không tạo được kết nối bảo mật tới website."
        WebViewClient.ERROR_UNSAFE_RESOURCE -> "Google Safe Browsing cảnh báo trang này nguy hiểm."
        else -> "Trang gặp lỗi khi tải (mã $code)."
    }

    /** Liên kết gọi điện, email, bản đồ hay ứng dụng khác: luôn hỏi trước khi rời WebCRM. */
    private fun openExternal(url: Uri) {
        val scheme = url.scheme?.lowercase() ?: return
        if (scheme in setOf("file", "content", "javascript", "android.resource", "chrome")) return
        val intent = runCatching {
            if (scheme == "intent") Intent.parseUri(url.toString(), Intent.URI_INTENT_SCHEME) else Intent(Intent.ACTION_VIEW, url)
        }.getOrNull() ?: return
        val fallback = intent.getStringExtra("browser_fallback_url")?.takeIf(::isWeb)
        // Không để website nhắm vào một thành phần cụ thể hay xin quyền đọc dữ liệu của WebCRM.
        intent.addCategory(Intent.CATEGORY_BROWSABLE)
        intent.component = null
        intent.selector = null
        intent.flags = Intent.FLAG_ACTIVITY_NEW_TASK
        intent.replaceExtras(null as android.os.Bundle?)
        activity.confirm("Trang này muốn mở một ứng dụng khác. Bạn có đồng ý không?", "Mở") { yes ->
            if (!yes) return@confirm
            runCatching { activity.startActivity(intent) }.onFailure {
                if (fallback != null) load(fallback) else activity.toast("Máy chưa có ứng dụng mở được liên kết này.")
            }
        }
    }

    private inner class Chrome : WebChromeClient() {
        override fun onProgressChanged(view: WebView, value: Int) {
            progress = value
            sync()
        }
        override fun onReceivedTitle(view: WebView, title: String?) = sync()
        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, result: Message): Boolean {
            if (!isUserGesture) {
                activity.toast("Đã chặn một cửa sổ bật lên.")
                return false
            }
            manager.openPopup(this@WebTab, result)
            return true
        }
        override fun onCloseWindow(window: WebView) = activity.emit("closed") { put("id", id) }
        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams) = activity.chooseFile(callback, params)
        override fun onShowCustomView(view: View, callback: CustomViewCallback) = activity.enterFullscreen(view, callback)
        override fun onHideCustomView() = activity.exitFullscreen()

        override fun onPermissionRequest(request: PermissionRequest) {
            val wanted = request.resources.filter { it == PermissionRequest.RESOURCE_VIDEO_CAPTURE || it == PermissionRequest.RESOURCE_AUDIO_CAPTURE }
            if (wanted.isEmpty() || request.origin.scheme != "https" && request.origin.host != "localhost") return request.deny()
            val names = wanted.map { if (it == PermissionRequest.RESOURCE_VIDEO_CAPTURE) "camera" else "micrô" }
            val system = wanted.map { if (it == PermissionRequest.RESOURCE_VIDEO_CAPTURE) Manifest.permission.CAMERA else Manifest.permission.RECORD_AUDIO }
            ask(request.origin.toString(), names.joinToString(" và ")) { yes ->
                if (!yes) return@ask request.deny()
                activity.withPermissions(*system.toTypedArray()) {
                    val allowed = wanted.filterIndexed { i, _ -> activity.checkSelfPermission(system[i]) == android.content.pm.PackageManager.PERMISSION_GRANTED }
                    if (allowed.isEmpty()) request.deny() else request.grant(allowed.toTypedArray())
                }
            }
        }
        override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
            ask(origin, "vị trí của bạn") { yes ->
                if (!yes) return@ask callback.invoke(origin, false, false)
                activity.withPermissions(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION) { callback.invoke(origin, it, false) }
            }
        }
    }

    private fun ask(origin: String, what: String, done: (Boolean) -> Unit) {
        if ("$origin $what" in granted) return done(true)
        activity.confirm("${hostOf(origin).ifEmpty { origin }} muốn dùng $what.", "Cho phép", "Từ chối") { yes ->
            if (yes) granted += "$origin $what"
            done(yes)
        }
    }

    private fun showLinkMenu(): Boolean {
        val hit = web.hitTestResult
        if (hit.type !in setOf(WebView.HitTestResult.SRC_ANCHOR_TYPE, WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE, WebView.HitTestResult.IMAGE_TYPE)) return false
        val image = hit.extra?.takeIf { hit.type != WebView.HitTestResult.SRC_ANCHOR_TYPE && isWeb(it) }
        val handler = Handler(Looper.getMainLooper()) { message ->
            val link = message.data.getString("url")?.takeIf(::isWeb) ?: hit.extra?.takeIf { hit.type == WebView.HitTestResult.SRC_ANCHOR_TYPE && isWeb(it) }
            val actions = buildList<Pair<String, () -> Unit>> {
                if (link != null) {
                    add("Mở trong tab mới" to { activity.emit("link") { put("url", link).put("opener", id) } })
                    add("Sao chép liên kết" to { activity.copy(link) })
                    add("Chia sẻ liên kết" to { activity.share(link, "") })
                }
                if (image != null) {
                    add("Mở hình trong tab mới" to { activity.emit("link") { put("url", image).put("opener", id) } })
                    add("Tải hình về máy" to { manager.downloads.start(image, web.settings.userAgentString, null, null, cookies.getCookie(image), web.url) })
                }
            }
            if (actions.isNotEmpty() && !activity.isFinishing) {
                AlertDialog.Builder(activity).setTitle(link ?: image).setItems(actions.map { it.first }.toTypedArray()) { _, i -> actions[i].second() }.show()
            }
            true
        }
        web.requestFocusNodeHref(handler.obtainMessage())
        return true
    }
}
