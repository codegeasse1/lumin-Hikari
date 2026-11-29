package android.util

/** Minimal desktop stub of android.util.Log. */
object Log {
    const val VERBOSE = 2
    const val DEBUG = 3
    const val INFO = 4
    const val WARN = 5
    const val ERROR = 6

    @JvmStatic fun v(tag: String?, msg: String?): Int { println("V/$tag: $msg"); return 0 }
    @JvmStatic fun d(tag: String?, msg: String?): Int { println("D/$tag: $msg"); return 0 }
    @JvmStatic fun i(tag: String?, msg: String?): Int { println("I/$tag: $msg"); return 0 }
    @JvmStatic fun w(tag: String?, msg: String?): Int { System.err.println("W/$tag: $msg"); return 0 }
    @JvmStatic fun e(tag: String?, msg: String?): Int { System.err.println("E/$tag: $msg"); return 0 }
    @JvmStatic fun e(tag: String?, msg: String?, tr: Throwable?): Int { System.err.println("E/$tag: $msg\n${tr?.stackTraceToString()}"); return 0 }
    @JvmStatic fun getStackTraceString(tr: Throwable?): String = tr?.stackTraceToString() ?: ""
    @JvmStatic fun isLoggable(tag: String?, level: Int): Boolean = true
}
