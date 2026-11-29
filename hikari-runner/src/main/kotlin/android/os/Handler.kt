package android.os

import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Minimal desktop stub of android.os.Handler. Callbacks run on a shared pool. */
open class Handler {
    private val looper: Looper?

    constructor() : this(Looper.myLooper())
    constructor(looper: Looper?) { this.looper = looper }
    constructor(looper: Looper?, callback: Callback?) : this(looper) { this.callback = callback }
    constructor(callback: Callback?) : this(Looper.myLooper()) { this.callback = callback }

    private var callback: Callback? = null

    interface Callback { fun handleMessage(msg: Message): Boolean }

    open fun handleMessage(msg: Message) { callback?.handleMessage(msg) }

    fun obtainMessage(): Message = Message.obtain(this)
    fun obtainMessage(what: Int): Message = Message.obtain(this).also { it.what = what }
    fun obtainMessage(what: Int, obj: Any?): Message = Message.obtain(this).also { it.what = what; it.obj = obj }

    fun sendMessage(msg: Message): Boolean { msg.target = this; dispatch(msg, 0); return true }
    fun sendEmptyMessage(what: Int): Boolean = sendMessage(Message.obtain(this).also { it.what = what })
    fun sendEmptyMessageDelayed(what: Int, delayMs: Long): Boolean { dispatch(Message.obtain(this).also { it.what = what }, delayMs); return true }
    fun sendMessageDelayed(msg: Message, delayMs: Long): Boolean { msg.target = this; dispatch(msg, delayMs); return true }

    fun post(r: Runnable): Boolean { dispatch(r, 0); return true }
    fun postDelayed(r: Runnable, delayMs: Long): Boolean { dispatch(r, delayMs); return true }
    fun postAtFrontOfQueue(r: Runnable): Boolean { dispatch(r, 0); return true }

    fun removeCallbacks(r: Runnable) {}
    fun removeCallbacksAndMessages(token: Any?) {}
    fun removeMessages(what: Int) {}

    private fun dispatch(msg: Message, delayMs: Long) {
        val run = Runnable { handleMessage(msg) }
        dispatch(run, delayMs)
    }

    private fun dispatch(r: Runnable, delayMs: Long) {
        if (delayMs <= 0) pool.execute(r)
        else pool.schedule(r, delayMs, TimeUnit.MILLISECONDS)
    }

    companion object {
        private val pool = Executors.newScheduledThreadPool(4) { t -> Thread(t, "android-handler").also { it.isDaemon = true } }
    }
}
