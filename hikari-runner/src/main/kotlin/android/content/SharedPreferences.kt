package android.content

import java.io.File
import java.util.Properties

/** Minimal desktop stand-in for android.content.SharedPreferences. */
interface SharedPreferences {
    fun getString(key: String, def: String?): String?
    fun getInt(key: String, def: Int): Int
    fun getLong(key: String, def: Long): Long
    fun getFloat(key: String, def: Float): Float
    fun getBoolean(key: String, def: Boolean): Boolean
    fun getStringSet(key: String, def: Set<String>?): Set<String>?
    fun contains(key: String): Boolean
    fun edit(): Editor

    interface Editor {
        fun putString(key: String, value: String?): Editor
        fun putInt(key: String, value: Int): Editor
        fun putLong(key: String, value: Long): Editor
        fun putFloat(key: String, value: Float): Editor
        fun putBoolean(key: String, value: Boolean): Editor
        fun putStringSet(key: String, value: Set<String>?): Editor
        fun remove(key: String): Editor
        fun clear(): Editor
        fun apply()
        fun commit(): Boolean
    }
}

/** File-backed SharedPreferences (Properties file per name). */
class FileSharedPreferences(private val file: File) : SharedPreferences {
    private val lock = Any()
    private var props: Properties = Properties()

    init { reload() }

    private fun reload() {
        synchronized(lock) {
            props = Properties()
            if (file.exists()) {
                try { file.inputStream().use { props.load(it) } } catch (_: Throwable) {}
            }
        }
    }

    private fun persist() {
        synchronized(lock) {
            try {
                file.parentFile?.mkdirs()
                file.outputStream().use { props.store(it, null) }
            } catch (_: Throwable) {}
        }
    }

    override fun getString(key: String, def: String?): String? = synchronized(lock) { props.getProperty(key, def) }
    override fun getInt(key: String, def: Int): Int = synchronized(lock) { props.getProperty(key)?.toIntOrNull() ?: def }
    override fun getLong(key: String, def: Long): Long = synchronized(lock) { props.getProperty(key)?.toLongOrNull() ?: def }
    override fun getFloat(key: String, def: Float): Float = synchronized(lock) { props.getProperty(key)?.toFloatOrNull() ?: def }
    override fun getBoolean(key: String, def: Boolean): Boolean = synchronized(lock) {
        props.getProperty(key)?.let { it.equals("true", ignoreCase = true) } ?: def
    }
    override fun getStringSet(key: String, def: Set<String>?): Set<String>? = synchronized(lock) {
        props.getProperty(key)?.split("\u0001")?.toSet() ?: def
    }
    override fun contains(key: String): Boolean = synchronized(lock) { props.containsKey(key) }
    override fun edit(): SharedPreferences.Editor = EditorImpl()

    private inner class EditorImpl : SharedPreferences.Editor {
        private val pending = HashMap<String, String?>()
        private var clearAll = false

        override fun putString(key: String, value: String?): SharedPreferences.Editor { pending[key] = value; return this }
        override fun putInt(key: String, value: Int): SharedPreferences.Editor { pending[key] = value.toString(); return this }
        override fun putLong(key: String, value: Long): SharedPreferences.Editor { pending[key] = value.toString(); return this }
        override fun putFloat(key: String, value: Float): SharedPreferences.Editor { pending[key] = value.toString(); return this }
        override fun putBoolean(key: String, value: Boolean): SharedPreferences.Editor { pending[key] = value.toString(); return this }
        override fun putStringSet(key: String, value: Set<String>?): SharedPreferences.Editor { pending[key] = value?.joinToString("\u0001"); return this }
        override fun remove(key: String): SharedPreferences.Editor { pending[key] = null; return this }
        override fun clear(): SharedPreferences.Editor { clearAll = true; pending.clear(); return this }
        override fun apply() { commit() }
        override fun commit(): Boolean {
            synchronized(lock) {
                if (clearAll) { props.clear(); clearAll = false }
                for ((k, v) in pending) { if (v == null) props.remove(k) else props.setProperty(k, v) }
                pending.clear()
            }
            persist()
            return true
        }
    }
}
