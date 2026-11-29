package android.os

/** Minimal desktop stub of android.os.Message. */
class Message {
    var what: Int = 0
    var arg1: Int = 0
    var arg2: Int = 0
    var obj: Any? = null
    var data: Bundle? = null
    var target: Handler? = null
    var replyTo: Handler? = null

    fun sendToTarget() { target?.sendMessage(this) }

    companion object {
        @JvmStatic fun obtain(): Message = Message()
        @JvmStatic fun obtain(h: Handler?): Message = Message().also { it.target = h }
        @JvmStatic fun obtain(h: Handler?, what: Int): Message = Message().also { it.target = h; it.what = what }
        @JvmStatic fun obtain(h: Handler?, what: Int, obj: Any?): Message =
            Message().also { it.target = h; it.what = what; it.obj = obj }
        @JvmStatic fun obtain(orig: Message): Message = Message().also {
            it.what = orig.what; it.arg1 = orig.arg1; it.arg2 = orig.arg2
            it.obj = orig.obj; it.data = orig.data; it.target = orig.target
        }
    }
}
