package android.text

/** Minimal desktop stub of android.text.TextUtils. */
object TextUtils {
    @JvmStatic fun isEmpty(s: CharSequence?): Boolean = s == null || s.isEmpty()
    @JvmStatic fun equals(a: CharSequence?, b: CharSequence?): Boolean = a.toString() == b.toString()
    @JvmStatic fun join(delim: CharSequence, parts: Iterable<*>): String = parts.joinToString(delim)
    @JvmStatic fun join(delim: CharSequence, parts: Array<*>): String = parts.joinToString(delim)
}
