package android.content

import android.os.Looper
import java.io.File

/** Minimal desktop stand-in for android.content.Context. */
abstract class Context {
    companion object {
        const val MODE_PRIVATE = 0
        const val CONNECTIVITY_SERVICE = "connectivity"
    }

    abstract fun getCacheDir(): File
    abstract fun getFilesDir(): File
    abstract fun getPackageName(): String
    abstract fun getSharedPreferences(name: String, mode: Int): SharedPreferences
    abstract fun getSystemService(name: String): Any?

    open fun getApplicationContext(): Context = this
    open fun getMainLooper(): Looper = Looper.getMainLooper()

    /** Class loader for `dalvik.system.PathClassLoader(path, ctx.classLoader)` in the `.cs3` bridge. */
    open fun getClassLoader(): ClassLoader = javaClass.classLoader

    /** Resources for plugins that read display metrics / configuration off the context. */
    open fun getResources(): android.content.res.Resources =
        android.content.res.Resources(
            android.content.res.AssetManager(),
            android.util.DisplayMetrics(),
            android.content.res.Configuration(),
        )
}

/**
 * Headless Context backed by the app's data dir (passed as -Dlumen.home).
 * Extensions that need a Context should use HikariNet.appContext.
 */
object DesktopContext : Context() {
    private var home: File? = null

    fun init() {
        if (home == null) {
            val prop = System.getProperty("lumen.home")
            home = if (!prop.isNullOrBlank()) File(prop) else File(System.getProperty("java.io.tmpdir"), "lumen")
        }
    }

    private fun homeDir(): File {
        if (home == null) init()
        return home!!
    }

    override fun getCacheDir(): File = File(homeDir(), "hk-cache").apply { mkdirs() }
    override fun getFilesDir(): File = homeDir().apply { mkdirs() }
    override fun getPackageName(): String = "app.lumen.desktop"

    override fun getSharedPreferences(name: String, mode: Int): SharedPreferences =
        FileSharedPreferences(File(File(homeDir(), "prefs").apply { mkdirs() }, "$name.properties"))

    override fun getSystemService(name: String): Any? = when (name) {
        CONNECTIVITY_SERVICE -> android.net.ConnectivityManager()
        else -> null
    }
}
