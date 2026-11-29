package android.util

/** Minimal desktop stand-in for android.util.Base64. */
object Base64 {
    const val DEFAULT = 0
    const val NO_PADDING = 1
    const val NO_WRAP = 2
    const val CRLF = 4
    const val URL_SAFE = 8
    const val NO_CLOSE = 16

    @JvmStatic fun encodeToString(input: ByteArray, flags: Int): String {
        val enc = if (flags and URL_SAFE != 0) java.util.Base64.getUrlEncoder() else java.util.Base64.getEncoder()
        return enc.encodeToString(input)
    }

    @JvmStatic fun encode(input: ByteArray, flags: Int): ByteArray =
        encodeToString(input, flags).toByteArray(Charsets.US_ASCII)

    @JvmStatic fun decode(s: String, flags: Int): ByteArray {
        val clean = s.trim().replace("\\s".toRegex(), "")
        return try {
            if (flags and URL_SAFE != 0) java.util.Base64.getUrlDecoder().decode(pad(clean))
            else java.util.Base64.getDecoder().decode(pad(clean))
        } catch (_: IllegalArgumentException) {
            java.util.Base64.getMimeDecoder().decode(clean)
        }
    }

    @JvmStatic fun decode(s: String, offset: Int, len: Int, flags: Int): ByteArray =
        decode(s.substring(offset, offset + len), flags)

    private fun pad(s: String): String {
        var t = s
        while (t.length % 4 != 0) t += "="
        return t
    }
}
