package android.os

/** Minimal desktop stub of android.os.MessageQueue. */
class MessageQueue {
    fun addIdleHandler(handler: () -> Boolean) {}
    fun removeIdleHandler(handler: Any) {}
}
