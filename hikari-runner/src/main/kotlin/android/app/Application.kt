package android.app

import java.io.File

/** Minimal desktop stand-in for android.app.Application. */
open class Application : android.content.Context() {
    override fun getCacheDir(): File = android.content.DesktopContext.getCacheDir()
    override fun getFilesDir(): File = android.content.DesktopContext.getFilesDir()
    override fun getPackageName(): String = android.content.DesktopContext.getPackageName()
    override fun getSharedPreferences(name: String, mode: Int): android.content.SharedPreferences =
        android.content.DesktopContext.getSharedPreferences(name, mode)
    override fun getSystemService(name: String): Any? = android.content.DesktopContext.getSystemService(name)
}
