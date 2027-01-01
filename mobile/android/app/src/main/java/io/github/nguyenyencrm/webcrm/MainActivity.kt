package io.github.nguyenyencrm.webcrm

import android.annotation.SuppressLint
import android.app.AlertDialog
import android.app.KeyguardManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Bundle
import android.os.PersistableBundle
import android.print.PrintManager
import android.util.AtomicFile
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebStorageCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.InetAddress
import java.util.concurrent.Executors
import kotlin.math.roundToInt

private const val UI_ORIGIN = "https://appassets.androidplatform.net"

/**
 * Một màn hình duy nhất: giao diện (HTML trong ứng dụng) phủ kín, các khung web nằm đè lên đúng vùng giao diện chừa ra.
 * Chỉ khung giao diện có cầu nối `webcrmPort`; website không gọi được gì của ứng dụng.
 */
class MainActivity : ComponentActivity() {
    private lateinit var root: FrameLayout
    private lateinit var ui: WebView
    private lateinit var pages: FrameLayout
    private lateinit var downloads: Downloads
    private lateinit var updates: Updates
    lateinit var safety: Safety
        private set
    lateinit var ads: Ads
        private set
    private lateinit var secrets: Secrets
    private val models by lazy { File(filesDir, "models").apply { mkdirs() } }
    private val requests by lazy { Requests(models) }
    lateinit var tabs: TabManager
        private set
    private var port: JavaScriptReplyProxy? = null
    private var launchUrl: String? = null
    private var themeMode = "auto"
    private var insets = JSONObject()
    private var fullscreen: Pair<View, WebChromeClient.CustomViewCallback>? = null

    private val disk = Executors.newSingleThreadExecutor()
    private val network = Executors.newFixedThreadPool(6)
    /** Câu trả lời của AI và file ngôn ngữ tới chậm, không được chiếm chỗ của tin tức và gợi ý. */
    private val slow = Executors.newCachedThreadPool()

    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private val filePicker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val data = result.data
        val clip = data?.clipData
        val chosen = when {
            result.resultCode != RESULT_OK -> null
            clip != null -> Array(clip.itemCount) { clip.getItemAt(it).uri }
            else -> data?.data?.let { arrayOf(it) }
        }
        // Chỉ nhận file do bộ chọn của hệ thống đưa ra, không nhận đường dẫn file:// vào vùng riêng của ứng dụng.
        fileCallback?.onReceiveValue(chosen?.filter { it.scheme == "content" }?.toTypedArray())
        fileCallback = null
    }
    private var permissionCallback: ((Boolean) -> Unit)? = null
    private val permissionAsker = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        permissionCallback?.invoke(granted.values.any { it })
        permissionCallback = null
    }
    private var unlockAnswer: ((Boolean) -> Unit)? = null
    private val unlocker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        unlockAnswer?.invoke(result.resultCode == RESULT_OK)
        unlockAnswer = null
    }
    private var exportText: String? = null
    private val exporter = registerForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
        val text = exportText
        exportText = null
        if (uri == null || text == null) return@registerForActivityResult
        disk.execute {
            val saved = runCatching { contentResolver.openOutputStream(uri, "wt")!!.use { it.write(text.toByteArray()) } }.isSuccess
            runOnUiThread { toast(if (saved) "Đã xuất file." else "Không ghi được file.") }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        root = FrameLayout(this)
        setContentView(root)
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            root.addView(TextView(this).apply { text = getString(R.string.old_webview); textSize = 18f; setPadding(64, 200, 64, 64) })
            return
        }
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        launchUrl = if (savedInstanceState == null) webUrl(intent) else null
        ui = createUi()
        pages = FrameLayout(this)
        root.addView(ui, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        root.addView(pages, FrameLayout.LayoutParams(0, 0))
        downloads = Downloads(this)
        updates = Updates(this, this)
        safety = Safety(applicationContext)
        ads = Ads { assets.open("quang-cao-android.json").use { it.readBytes().decodeToString() } }
        secrets = Secrets(applicationContext)
        tabs = TabManager(this, pages, downloads)
        watchInsets()
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (fullscreen != null) exitFullscreen() else emit("back")
            }
        })
        ui.loadUrl("$UI_ORIGIN/assets/index.html")
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createUi(): WebView {
        val assets = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .addPathHandler("/models/", WebViewAssetLoader.InternalStoragePathHandler(this, models)).build()
        return WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.textZoom = 100
            isVerticalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
            WebViewCompat.addWebMessageListener(this, "webcrmPort", setOf(UI_ORIGIN)) { _, message, _, isMainFrame, reply ->
                if (isMainFrame) message.data?.let { receive(it, reply) }
            }
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) = assets.shouldInterceptRequest(request.url)
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    recreate()
                    return true
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams) = chooseFile(callback, params)
            }
        }
    }

    /* ---- Cầu nối ---- */

    fun emit(type: String, fill: JSONObject.() -> Unit = {}) {
        val event = JSONObject().put("type", type).apply(fill)
        port?.postMessage(JSONObject().put("event", event).toString())
    }

    /** Như `emit`, gọi được từ luồng nền và giữ đúng thứ tự. */
    private fun post(type: String, fill: JSONObject.() -> Unit) = runOnUiThread { emit(type, fill) }

    fun toast(text: String) = emit("toast") { put("text", text) }

    private fun receive(text: String, reply: JavaScriptReplyProxy) {
        port = reply
        val message = JSONObject(text)
        val id = message.getInt("id")
        fun answer(result: Any?) = runOnUiThread { reply.postMessage(JSONObject().put("id", id).put("result", result ?: JSONObject.NULL).toString()) }
        fun fail(error: Throwable) = runOnUiThread { reply.postMessage(JSONObject().put("id", id).put("error", error.toString()).toString()) }
        try {
            call(message.getString("method"), message.getJSONObject("args"), ::answer, ::fail)
        } catch (error: Exception) {
            fail(error)
        }
    }

    private fun call(method: String, args: JSONObject, answer: (Any?) -> Unit, fail: (Throwable) -> Unit) {
        fun id() = args.getString("id")
        fun later(pool: java.util.concurrent.Executor, work: () -> Any?) = pool.execute { runCatching(work).fold(answer, fail) }
        when (method) {
            "ready" -> {
                tabs.closeAll()
                val url = launchUrl
                launchUrl = null
                SecureDns.set(false) {}
                return later(disk) {
                    safety.load()
                    JSONObject().put("platform", "android").put("privateTabs", tabs.canBePrivate).put("insets", insets).put("systemDark", systemDark())
                        .put("state", readFile("state") ?: JSONObject.NULL).put("history", readFile("history") ?: JSONObject.NULL)
                        .put("library", readFile("library") ?: JSONObject.NULL).put("launchUrl", url ?: JSONObject.NULL)
                }
            }
            "save" -> {
                val name = args.getString("name").also { require(it in setOf("state", "history", "library")) }
                val text = args.getString("text")
                return later(disk) { writeFile(name, text); null }
            }
            "fetchText" -> {
                val (url, limit) = args.getString("url") to args.getInt("limit")
                return later(network) { fetchText(url, limit, tabs.mobileAgent) }
            }
            "request" -> return later(slow) { requests.send(args) { text -> post("lines") { put("id", args.getString("id")).put("text", text) } } }
            "requestCancel" -> id().let { slow.execute { requests.cancel(it) } }
            "fileFetch" -> {
                val (url, name) = args.getString("url") to args.getString("name")
                val (id, limit) = id() to args.getLong("limit")
                return later(slow) { requests.fetch(id, url, name, limit) { received, total -> post("received") { put("id", id).put("received", received).put("total", total) } }; null }
            }
            "fileList" -> return later(disk) { requests.list() }
            "fileDelete" -> args.getString("name").let { name -> return later(disk) { requests.delete(name); null } }
            "secretRead" -> args.getString("name").let { name -> return later(disk) { secrets.read(name) } }
            "secretWrite" -> {
                val (name, text) = args.getString("name") to if (args.isNull("text")) null else args.getString("text")
                return later(disk) { secrets.write(name, text); null }
            }
            "pageScripts" -> tabs.useScripts(args.getString("agent"), args.getString("page"))
            "pagePost" -> tabs[id()]?.post(args.getString("doc"), args.getString("text"))
            "ads" -> {
                ads.configure(args.getBoolean("on"), args.getJSONArray("allowed").let { List(it.length(), it::getString) })
                network.execute { runCatching { ads.load() } }
            }
            "autofill" -> tabs.useAutofill(args.getBoolean("device"))
            "authenticate" -> return unlock(args.getString("reason"), answer)
            "lookup" -> args.getString("host").let { host ->
                return later(network) { JSONArray(runCatching { InetAddress.getAllByName(host).map { it.hostAddress } }.getOrDefault(emptyList())) }
            }
            "dns" -> return SecureDns.set(args.getBoolean("on"), answer)
            "safety" -> {
                safety.configure(args)
                val source = args.getString("source")
                network.execute { safety.update(source) }
            }
            "tabAccept" -> tabs[id()]?.accept()
            "clearData" -> return clearData(args.getBoolean("cookies"), args.getBoolean("cache")) { answer(null) }
            "layout" -> layoutPages(args)
            "theme" -> applyTheme(args.getString("mode"), args.getBoolean("dark"))
            "tabOpen" -> tabs.open(id(), args.getString("url"), args.getBoolean("private"), args.getBoolean("desktop"), args.getInt("zoom"))
            "tabLoad" -> tabs[id()]?.load(args.getString("url"))
            "tabShow" -> tabs.show(if (args.isNull("id")) null else id())
            "tabClose" -> tabs.close(id())
            "tabBack" -> tabs[id()]?.back()
            "tabForward" -> tabs[id()]?.forward()
            "tabReload" -> tabs[id()]?.reload()
            "tabStop" -> tabs[id()]?.stop()
            "tabDesktop" -> tabs[id()]?.useDesktop(args.getBoolean("on"))
            "zoom" -> tabs.setZoom(args.getInt("value"))
            "find" -> tabs[id()]?.web?.findAllAsync(args.getString("text"))
            "findNext" -> tabs[id()]?.web?.findNext(args.getBoolean("forward"))
            "findStop" -> tabs[id()]?.web?.clearMatches()
            "print" -> tabs[id()]?.web?.let { web ->
                val name = web.title?.ifBlank { null } ?: "WebCRM"
                getSystemService(PrintManager::class.java).print(name, web.createPrintDocumentAdapter(name), null)
            }
            "share" -> share(args.getString("url"), args.getString("title"))
            "copy" -> copy(args.getString("text"), args.optBoolean("secret"))
            "exportFile" -> {
                exportText = args.getString("text")
                exporter.launch(args.getString("name"))
            }
            "downloadOpen" -> downloads.open(id())
            "downloadCancel" -> downloads.cancel(id())
            "downloadCheck" -> args.getJSONArray("ids").let { ids -> downloads.check(List(ids.length(), ids::getString)) }
            "updateFetch" -> {
                val (url, sha256) = args.getString("url") to args.getString("sha256")
                val size = args.getLong("size")
                return later(slow) { updates.fetch(url, size, sha256) }
            }
            "updateInstall" -> {
                val (sha256, asked) = args.getString("sha256") to args.getBoolean("asked")
                // Đang chờ chọn file, xác nhận quyền hay mở khóa thì WebCRM chỉ tạm khuất.
                val away = fileCallback == null && permissionCallback == null && unlockAnswer == null && exportText == null
                if (asked) return later(slow) { updates.install(sha256, true); null } else if (away) updates.installLater(sha256)
            }
            "minimize" -> moveTaskToBack(true)
            else -> error("Không có lệnh $method")
        }
        answer(null)
    }

    /* ---- Dữ liệu ---- */

    private fun dataFile(name: String) = AtomicFile(File(filesDir, "$name.json"))
    private fun readFile(name: String): String? = runCatching { dataFile(name).readFully().decodeToString() }.getOrNull()

    private fun writeFile(name: String, text: String) = dataFile(name).replace(text.toByteArray())

    private fun clearData(cookies: Boolean, cache: Boolean, done: () -> Unit) {
        if (cache) ui.clearCache(true)
        if (!cookies) return done()
        android.webkit.GeolocationPermissions.getInstance().clearAll()
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DELETE_BROWSING_DATA)) {
            WebStorageCompat.deleteBrowsingData(WebStorage.getInstance(), done)
        } else {
            WebStorage.getInstance().deleteAllData()
            CookieManager.getInstance().removeAllCookies { done() }
        }
    }

    /* ---- Khung nhìn ---- */

    private fun layoutPages(args: JSONObject) {
        val density = resources.displayMetrics.density
        fun px(name: String) = (args.getDouble(name) * density).roundToInt()
        pages.layoutParams = FrameLayout.LayoutParams(px("width"), px("height")).apply { leftMargin = px("x"); topMargin = px("y") }
    }

    /** Giao diện tự chừa chỗ cho thanh trạng thái và thanh điều hướng. Khi bàn phím mở, cả khung được thu lại phía trên bàn phím. */
    private fun watchInsets() {
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, all ->
            val bars = all.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val keyboard = if (all.isVisible(WindowInsetsCompat.Type.ime())) all.getInsets(WindowInsetsCompat.Type.ime()).bottom else 0
            view.setPadding(0, 0, 0, if (fullscreen == null) keyboard else 0)
            val density = resources.displayMetrics.density
            fun css(px: Int) = (px / density).toDouble()
            insets = JSONObject().put("top", css(bars.top)).put("left", css(bars.left)).put("right", css(bars.right))
                .put("bottom", if (keyboard > 0) 0.0 else css(bars.bottom)).put("keyboard", keyboard > 0)
            emit("insets") { put("insets", insets) }
            WindowInsetsCompat.CONSUMED
        }
    }

    private fun systemDark(): Boolean = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

    private fun applyTheme(mode: String, dark: Boolean) {
        themeMode = mode
        WindowInsetsControllerCompat(window, root).run {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
        updateTheme()
    }

    /** WebView xem giao diện của ứng dụng sáng hay tối để trả lời prefers-color-scheme cho website. */
    private fun updateTheme() {
        val dark = if (themeMode == "auto") systemDark() else themeMode == "dark"
        setTheme(if (dark) R.style.WebCRM_Dark else R.style.WebCRM_Light)
        root.dispatchConfigurationChanged(resources.configuration)
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (!::ui.isInitialized) return
        updateTheme()
        emit("dark") { put("on", systemDark()) }
    }

    fun enterFullscreen(view: View, callback: WebChromeClient.CustomViewCallback) {
        if (fullscreen != null) return callback.onCustomViewHidden()
        fullscreen = view to callback
        view.setBackgroundColor(android.graphics.Color.BLACK)
        root.setPadding(0, 0, 0, 0)
        root.addView(view, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_FULL_USER
        WindowInsetsControllerCompat(window, root).run {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }
    }

    fun exitFullscreen() {
        val (view, callback) = fullscreen ?: return
        fullscreen = null
        root.removeView(view)
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        WindowInsetsControllerCompat(window, root).show(WindowInsetsCompat.Type.systemBars())
        callback.onCustomViewHidden()
    }

    /* ---- Việc nhờ hệ điều hành ---- */

    fun chooseFile(callback: ValueCallback<Array<Uri>>, params: WebChromeClient.FileChooserParams): Boolean {
        fileCallback?.onReceiveValue(null)
        fileCallback = callback
        val intent = params.createIntent().putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
        // Nhiều website khai báo đuôi file (.pdf) thay cho kiểu MIME, bộ chọn của Android không hiểu nên cho chọn mọi file.
        if (intent.type.isNullOrEmpty() || !intent.type!!.contains('/')) intent.type = "*/*"
        return runCatching { filePicker.launch(intent) }.onFailure { fileCallback = null }.isSuccess
    }

    fun hideKeyboard() {
        getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(root.windowToken, 0)
    }

    /** Hỏi quyền của hệ điều hành nếu chưa có. */
    fun withPermissions(vararg names: String, done: (Boolean) -> Unit) {
        if (names.all { checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }) return done(true)
        if (permissionCallback != null) return done(false)
        permissionCallback = done
        permissionAsker.launch(arrayOf(*names))
    }

    fun confirm(message: String, yes: String, no: String = "Hủy", done: (Boolean) -> Unit) {
        if (isFinishing) return done(false)
        var answered = false
        fun once(value: Boolean) { if (!answered) { answered = true; done(value) } }
        AlertDialog.Builder(this).setMessage(message)
            .setPositiveButton(yes) { _, _ -> once(true) }.setNegativeButton(no) { _, _ -> once(false) }
            .setOnDismissListener { once(false) }.show()
    }

    fun share(url: String, title: String) {
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, url).putExtra(Intent.EXTRA_SUBJECT, title)
        startActivity(Intent.createChooser(send, null))
    }

    fun copy(text: String, secret: Boolean = false) {
        val clip = ClipData.newPlainText("WebCRM", text)
        // Android 13 trở lên hiện nội dung vừa chép ở góc màn hình, trừ khi có dấu này.
        if (secret) clip.description.extras = PersistableBundle().apply { putBoolean("android.content.extra.IS_SENSITIVE", true) }
        getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
    }

    /** Hỏi vân tay, khuôn mặt hoặc mã khóa của máy. Máy không đặt khóa thì không có gì để hỏi. */
    private fun unlock(reason: String, done: (Boolean) -> Unit) {
        @Suppress("DEPRECATION")
        val ask = getSystemService(KeyguardManager::class.java).createConfirmDeviceCredentialIntent("WebCRM", reason) ?: return done(true)
        unlockAnswer?.invoke(false)
        unlockAnswer = done
        unlocker.launch(ask)
    }

    private fun webUrl(intent: Intent?): String? =
        intent?.takeIf { it.action == Intent.ACTION_VIEW }?.dataString?.takeIf { it.startsWith("http://", true) || it.startsWith("https://", true) }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val url = webUrl(intent) ?: return
        // Giao diện chưa sẵn sàng thì để dành cho lệnh `ready`.
        if (port == null) launchUrl = url else emit("open") { put("url", url) }
    }

    override fun onResume() {
        super.onResume()
        if (::ui.isInitialized) {
            updates.stay()
            emit("resume")
        }
    }

    override fun onPause() {
        if (::ui.isInitialized) {
            emit("pause")
            CookieManager.getInstance().flush()
        }
        super.onPause()
    }

    override fun onDestroy() {
        if (::ui.isInitialized) {
            port = null
            downloads.stop()
            updates.stop()
            tabs.closeAll()
            root.removeAllViews()
            ui.destroy()
        }
        disk.shutdown()
        network.shutdownNow()
        slow.shutdownNow()
        super.onDestroy()
    }
}
