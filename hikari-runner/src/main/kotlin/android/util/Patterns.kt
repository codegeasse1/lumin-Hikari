package android.util

/** Minimal desktop stand-in for android.util.Patterns. */
object Patterns {
    @JvmField val WEB_URL: java.util.regex.Pattern = java.util.regex.Pattern.compile(
        "(?:https?://|www\\.)[^\\s/$.?#].[^\\s]*", java.util.regex.Pattern.CASE_INSENSITIVE
    )
    @JvmField val EMAIL_ADDRESS: java.util.regex.Pattern = java.util.regex.Pattern.compile(
        "[a-zA-Z0-9+._%\\-]{1,256}@[a-zA-Z0-9][a-zA-Z0-9\\-]{0,64}(\\.[a-zA-Z0-9][a-zA-Z0-9\\-]{0,25})+"
    )
    @JvmField val PHONE: java.util.regex.Pattern = java.util.regex.Pattern.compile(
        "(\\+[0-9]+[\\- .]*)?(\\([0-9]+\\)[\\- .]*)?([0-9][0-9\\- .]+[0-9])"
    )
    @JvmField val IP_ADDRESS: java.util.regex.Pattern = java.util.regex.Pattern.compile(
        "((25[0-5]|2[0-4][0-9]|[0-1]?[0-9]{1,2})\\.){3}(25[0-5]|2[0-4][0-9]|[0-1]?[0-9]{1,2})"
    )
}
