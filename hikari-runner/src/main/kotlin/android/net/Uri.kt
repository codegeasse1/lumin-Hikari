package android.net

/** Minimal desktop stand-in for android.net.Uri. */
class Uri private constructor(private val raw: String) {
    private val juri: java.net.URI? = runCatching { java.net.URI(raw) }.getOrNull()

    override fun toString(): String = raw

    fun getScheme(): String? = juri?.scheme
    fun getHost(): String? = juri?.host
    fun getPath(): String? = juri?.path
    fun getLastPathSegment(): String? = raw.substringAfterLast('/', "").substringBefore('?').takeIf { it.isNotEmpty() }

    fun getQueryParameter(name: String): String? {
        val q = juri?.query ?: raw.substringAfter('?', "")
        if (q.isEmpty()) return null
        for (pair in q.split('&')) {
            val i = pair.indexOf('=')
            val k = if (i < 0) pair else pair.substring(0, i)
            if (k == name) {
                val v = if (i < 0) "" else pair.substring(i + 1)
                return runCatching { java.net.URLDecoder.decode(v, "UTF-8") }.getOrDefault(v)
            }
        }
        return null
    }

    override fun equals(other: Any?): Boolean = other is Uri && other.raw == raw
    override fun hashCode(): Int = raw.hashCode()

    companion object {
        @JvmStatic fun parse(s: String?): Uri? = s?.let { Uri(it) }
        @JvmStatic fun fromFile(f: java.io.File): Uri = Uri(f.toURI().toString())
        @JvmStatic fun encode(s: String?): String? =
            s?.let { runCatching { java.net.URLEncoder.encode(it, "UTF-8") }.getOrDefault(it) }
        @JvmStatic fun decode(s: String?): String? =
            s?.let { runCatching { java.net.URLDecoder.decode(it, "UTF-8") }.getOrDefault(it) }
    }
}
