package android.os

/** Minimal desktop stub of android.os.HandlerThread. */
class HandlerThread(name: String) : Thread(name) {
    @Volatile private var looper: Looper? = null

    override fun run() {
        Looper.prepare()
        looper = Looper.myLooper()
        Looper.loop()
    }

    fun getLooper(): Looper? {
        var tries = 0
        while (looper == null && isAlive && tries < 100) {
            try { Thread.sleep(50) } catch (_: InterruptedException) { return null }
            tries++
        }
        return looper
    }

    fun quit(): Boolean = true
    fun quitSafely(): Boolean = true
}
