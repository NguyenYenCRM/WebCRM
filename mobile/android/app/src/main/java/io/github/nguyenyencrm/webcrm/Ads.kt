package io.github.nguyenyencrm.webcrm

import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

private fun JSONObject.names(key: String): Set<String>? = optJSONArray(key)?.let { list -> List(list.length(), list::getString).toHashSet() }

/** Tên trong địa chỉ web, viết thường; rỗng khi không có. */
fun hostOf(url: String): String {
    val start = url.indexOf("://")
    if (start < 0) return ""
    val end = url.indexOfAny(charArrayOf('/', '?', '#'), start + 3).let { if (it < 0) url.length else it }
    val host = url.substring(start + 3, end).substringAfterLast('@')
    return (if (host.startsWith("[")) host.substringBefore(']') + "]" else host.substringBefore(':')).lowercase(Locale.ROOT)
}

/** "a.b.c" gồm a.b.c, b.c và c. */
private fun namesOf(host: String): Sequence<String> = generateSequence(host.ifEmpty { null }) { it.substringAfter('.', "").ifEmpty { null } }

/** Phần đuôi tên miền hay gặp mà người dùng đăng ký tên ở dưới nó, như com.vn, co.uk. */
private val SECOND_LEVEL = setOf("com", "co", "net", "org", "gov", "edu", "ac", "info", "biz", "name", "pro", "health", "int", "or", "ne", "go", "gob", "nom", "web")
fun registrableDomain(host: String): String {
    val labels = host.split('.')
    if (labels.size < 3 || labels.last().all(Char::isDigit) || host.startsWith("[")) return host
    val three = labels.last().length == 2 && labels[labels.size - 2] in SECOND_LEVEL
    return labels.takeLast(if (three) 3 else 2).joinToString(".")
}

/** Mẫu địa chỉ kiểu "||ten.com/quang-cao^" thành biểu thức chính quy, như `patternOf` ở bản máy tính. */
private fun patternOf(filter: String, caseSensitive: Boolean): Regex {
    var body = filter
    var start = ""
    var end = ""
    if (body.startsWith("||")) {
        start = "^[a-z][a-z0-9+.-]*://(?:[^/?#]*\\.)?"
        body = body.substring(2)
    } else if (body.startsWith("|")) {
        start = "^"
        body = body.substring(1)
    }
    if (body.endsWith("|")) {
        end = "$"
        body = body.dropLast(1)
    }
    val source = buildString {
        for (c in body) when {
            c == '*' -> if (!endsWith(".*")) append(".*")
            c == '^' -> append("(?:[^a-zA-Z0-9_.%-]|$)")
            c.isLetterOrDigit() || c == '_' -> append(c)
            c.code > 127 -> append(c)
            else -> append('\\').append(c)
        }
    }
    return Regex(start + source + end, if (caseSensitive) emptySet() else setOf(RegexOption.IGNORE_CASE))
}

private class AdRule(condition: JSONObject) {
    val requestDomains = condition.names("requestDomains")
    val urlFilter: String? = condition.optString("urlFilter").ifEmpty { null }
    private val caseSensitive = condition.optBoolean("isUrlFilterCaseSensitive")
    private val from = condition.names("initiatorDomains")
    private val notFrom = condition.names("excludedInitiatorDomains")
    private val types = condition.names("resourceTypes")
    private val notTypes = condition.names("excludedResourceTypes")
    private val thirdParty = condition.optString("domainType").ifEmpty { null }?.let { it == "thirdParty" }
    private val pattern by lazy(LazyThreadSafetyMode.PUBLICATION) { patternOf(urlFilter!!, caseSensitive) }

    fun fits(url: String, type: String?, initiator: String, third: Boolean): Boolean {
        if (type != null && !(if (types != null) type in types else if (notTypes != null) type !in notTypes else type != "main_frame")) return false
        if (thirdParty != null && thirdParty != third) return false
        if (from != null && namesOf(initiator).none { it in from }) return false
        if (notFrom != null && namesOf(initiator).any { it in notFrom }) return false
        return urlFilter == null || pattern.containsMatchIn(url)
    }
}

/** Xếp quy tắc theo tên miền hoặc theo một từ trong địa chỉ, nên mỗi yêu cầu chỉ phải thử vài quy tắc. */
private class RuleIndex(conditions: JSONArray) {
    private val byDomain = HashMap<String, MutableList<AdRule>>()
    private val byWord = HashMap<String, MutableList<AdRule>>()
    private val rest = mutableListOf<AdRule>()

    init {
        for (i in 0 until conditions.length()) {
            val rule = AdRule(conditions.getJSONObject(i))
            if (rule.requestDomains != null) {
                for (name in rule.requestDomains) byDomain.getOrPut(name) { ArrayList(1) } += rule
                continue
            }
            // Chỉ từ có ranh giới rõ ở cả hai đầu mới chắc chắn đứng riêng trong địa chỉ.
            val word = WHOLE_WORD.findAll(rule.urlFilter.orEmpty().lowercase(Locale.ROOT)).map { it.value }.maxByOrNull { it.length }
            if (word != null) byWord.getOrPut(word) { ArrayList(1) } += rule else rest += rule
        }
    }

    fun matches(url: String, words: Set<String>, host: String, type: String?, initiator: String, third: Boolean): Boolean {
        fun List<AdRule>.fit() = any { it.fits(url, type, initiator, third) }
        return namesOf(host).any { byDomain[it]?.fit() == true } || words.any { byWord[it]?.fit() == true } || rest.fit()
    }

    companion object {
        private val WHOLE_WORD = Regex("(?<=[^a-z0-9%*])[a-z0-9%]{2,}(?=[^a-z0-9%*])")
    }
}

/** Bản Kotlin của electron/main/adblock/matcher.ts, đọc bộ lọc do vite.config.mts ghi ra. */
class AdMatcher(json: String) {
    private val block: RuleIndex
    private val allow: RuleIndex

    init {
        val filters = JSONObject(json)
        block = RuleIndex(filters.getJSONArray("block"))
        allow = RuleIndex(filters.getJSONArray("allow"))
    }

    /** `types`: các loại mà yêu cầu có thể thuộc về; rỗng là cửa sổ mới, không xét loại. */
    fun blocks(url: String, types: Collection<String>, initiator: String): Boolean {
        val host = hostOf(url)
        if (host.isEmpty()) return false
        val third = registrableDomain(host) != registrableDomain(initiator)
        val words = WORD.findAll(url.lowercase(Locale.ROOT)).mapTo(HashSet()) { it.value }
        return types.ifEmpty { listOf(null) }.any {
            block.matches(url, words, host, it, initiator, third) && !allow.matches(url, words, host, it, initiator, third)
        }
    }

    companion object {
        private val WORD = Regex("[a-z0-9%]+")
        private val FONTS = setOf("woff", "woff2", "ttf", "otf", "eot")
        private val MEDIA = setOf("mp4", "webm", "m3u8", "mpd", "ts", "m4s", "mp3", "m4a", "aac", "ogg", "ogv")
        private val UNKNOWN = listOf("script", "xmlhttprequest", "ping", "media", "font", "other")

        /** WebView không cho biết loại của yêu cầu, nên suy từ tiêu đề Accept rồi tới đuôi file. */
        fun typesOf(url: String, accept: String): List<String> = when {
            accept.startsWith("text/css") -> listOf("stylesheet")
            accept.startsWith("image/") -> listOf("image")
            accept.startsWith("text/html") -> listOf("sub_frame")
            else -> when (url.substringBefore('?').substringBefore('#').substringAfterLast('/').substringAfterLast('.', "").lowercase(Locale.ROOT)) {
                "js", "mjs" -> listOf("script")
                "css" -> listOf("stylesheet")
                in FONTS -> listOf("font")
                in MEDIA -> listOf("media", "xmlhttprequest")
                "gif", "png", "jpg", "jpeg", "webp", "svg", "avif", "ico" -> listOf("image")
                else -> UNKNOWN
            }
        }
    }
}

/** Trạng thái chặn quảng cáo. `check` được gọi từ nhiều luồng của WebView. */
class Ads(private val read: () -> String) {
    private data class Choice(val on: Boolean, val allowed: Set<String>)
    @Volatile private var choice = Choice(false, emptySet())
    @Volatile private var matcher: AdMatcher? = null

    fun configure(on: Boolean, allowed: List<String>) { choice = Choice(on, allowed.toHashSet()) }

    /** Mất khoảng nửa giây nên chạy ở luồng nền. */
    @Synchronized
    fun load() { if (matcher == null && choice.on) matcher = AdMatcher(read()) }

    /** `page`: tên của trang đang mở; `from`: tên của khung gửi yêu cầu. */
    fun blocks(url: String, types: Collection<String>, page: String, from: String): Boolean {
        val (on, allowed) = choice
        if (!on || namesOf(page).any { it in allowed }) return false
        return matcher?.blocks(url, types, from) == true
    }
}
