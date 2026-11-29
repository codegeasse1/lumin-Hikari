package android.os

/** Minimal desktop stub of android.os.Bundle (string-keyed map). */
class Bundle() {
    private val map = HashMap<String, Any?>()

    constructor(other: Bundle) : this() { map.putAll(other.map) }

    fun putString(key: String, value: String?) { map[key] = value }
    fun getString(key: String): String? = map[key]?.toString()
    fun getString(key: String, def: String?): String? = map[key]?.toString() ?: def
    fun putInt(key: String, value: Int) { map[key] = value }
    fun getInt(key: String): Int = (map[key] as? Number)?.toInt() ?: 0
    fun getInt(key: String, def: Int): Int = (map[key] as? Number)?.toInt() ?: def
    fun putLong(key: String, value: Long) { map[key] = value }
    fun getLong(key: String): Long = (map[key] as? Number)?.toLong() ?: 0L
    fun putBoolean(key: String, value: Boolean) { map[key] = value }
    fun getBoolean(key: String): Boolean = (map[key] as? Boolean) ?: false
    fun putAll(other: Bundle) { map.putAll(other.map) }
    fun keySet(): Set<String> = map.keys
    fun containsKey(key: String): Boolean = map.containsKey(key)
    fun isEmpty(): Boolean = map.isEmpty()
    fun size(): Int = map.size
}
