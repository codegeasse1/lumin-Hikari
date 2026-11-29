package com.hikari.app

/**
 * Desktop stand-in for the Hikari app's `com.hikari.app.HikariApp`.
 *
 * Class/property NAMES and JVM descriptors must match the Android original
 * exactly, because prebuilt extension jars link against it:
 * `getInstance()Lcom/hikari/app/HikariApp;`,
 * `getMainActivity()Lcom/hikari/app/MainActivity;`.
 * The bridge reads `HikariApp.mainActivity ?: HikariApp.instance` as its
 * Android context; a null there is what made every `.cs3`-bridged provider
 * fail with "no Android context is available yet".
 */
class HikariApp : android.app.Application() {
    companion object {
        // Static forwarders AND Companion accessors both exist (@JvmStatic):
        // extensions link against either shape depending on which HikariApp
        // they were compiled against.
        @JvmStatic
        @Volatile
        var instance: HikariApp = HikariApp()

        @JvmStatic
        @Volatile
        var mainActivity: MainActivity? = DesktopMainActivity
    }
}

/** Name must match the Android app's MainActivity for linkage. Never drawn. */
open class MainActivity : android.app.Activity()

/** The live host handed to plugins in place of a real Activity. */
object DesktopMainActivity : MainActivity()
