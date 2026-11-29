package android.util

/** Minimal desktop stand-in for android.util.LruCache. */
open class LruCache<K, V>(maxSize: Int) {
    private var max: Int = maxSize
    private val map = object : LinkedHashMap<K, V>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: Map.Entry<K, V>): Boolean {
            if (size() > max) {
                entryRemoved(true, eldest.key, eldest.value, null)
                return true
            }
            return false
        }
    }

    @Synchronized open fun get(key: K): V? = map[key] ?: create(key)?.also { map[key] = it }
    @Synchronized open fun put(key: K, value: V): V? = map.put(key, value)
    @Synchronized open fun remove(key: K): V? = map.remove(key)
    @Synchronized open fun evictAll() { trimToSize(-1) }
    @Synchronized open fun trimToSize(maxSize: Int) {
        while (map.size > maxSize && map.isNotEmpty()) {
            val eldest = map.entries.iterator().next()
            map.remove(eldest.key)
            entryRemoved(true, eldest.key, eldest.value, null)
        }
    }

    @Synchronized open fun size(): Int = map.size
    @Synchronized open fun maxSize(): Int = max
    @Synchronized open fun snapshot(): Map<K, V> = LinkedHashMap(map)

    protected open fun create(key: K): V? = null
    protected open fun entryRemoved(evicted: Boolean, key: K, oldValue: V, newValue: V?) {}
}
