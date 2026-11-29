package android.text

/** Minimal desktop stand-in for android.text.Html. */
object Html {
    const val FROM_HTML_MODE_LEGACY = 0

    @JvmStatic fun fromHtml(source: String?): String = fromHtml(source, FROM_HTML_MODE_LEGACY)

    @JvmStatic fun fromHtml(source: String?, flags: Int): String {
        var s = source ?: return ""
        // <br> and block ends become newlines first.
        s = s.replace(Regex("(?i)<br\\s*/?>"), "\n")
        s = s.replace(Regex("(?i)</(p|div|li|tr|h[1-6])>"), "\n")
        // Strip remaining tags.
        s = s.replace(Regex("<[^>]*>"), "")
        // Unescape common entities.
        s = s.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
            .replace("&quot;", "\"").replace("&#39;", "'").replace("&nbsp;", " ")
        s = Regex("&#(\\d+);").replace(s) {
            val code = it.groupValues[1].toIntOrNull() ?: return@replace it.value
            runCatching { String(Character.toChars(code)) }.getOrDefault(it.value)
        }
        s = Regex("&#x([0-9a-fA-F]+);").replace(s) {
            val code = it.groupValues[1].toIntOrNull(16) ?: return@replace it.value
            runCatching { String(Character.toChars(code)) }.getOrDefault(it.value)
        }
        return s.replace(Regex("\n{3,}"), "\n\n").trim()
    }

    @JvmStatic fun escapeHtml(text: CharSequence?): String {
        if (text == null) return ""
        return text.toString().replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace("\"", "&quot;").replace("'", "&#39;")
    }
}
