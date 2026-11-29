package android.os

/** Minimal desktop stub of android.os.Looper so Aniyomi/Tachiyomi extensions
 *  that reference it (directly or via transitive SDK code) can load on a
 *  plain JVM. There is no UI thread here: handlers just run on a shared pool. */
class Looper private constructor() {
    val thread: Thread = Thread.currentThread()
    val queue: MessageQueue = MessageQueue()

    fun quit() {}
    fun quitSafely() {}

    companion object {
        private val local = ThreadLocal<Looper>()
        private val main: Looper by lazy { Looper() }

        @JvmStatic fun prepare() { if (local.get() == null) local.set(Looper()) }
        @JvmStatic fun prepareMainLooper() { prepare() }
        @JvmStatic fun myLooper(): Looper? = local.get()
        @JvmStatic fun getMainLooper(): Looper = main
        @JvmStatic fun loop() { /* no-op on desktop: never block the engine thread */ }
    }
}
