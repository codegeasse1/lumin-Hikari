package android.app

/**
 * Minimal desktop stand-in for android.app.Activity. Never drawn — it only
 * exists so CloudStream plugins can be handed a live Activity (they cast the
 * host context to Activity, often to AppCompatActivity) and read principal-free
 * state off it, exactly like the desktop Hikari app's DesktopActivity.
 */
open class Activity : Application() {
    open fun isFinishing(): Boolean = false
    open fun runOnUiThread(action: Runnable) {
        action.run()
    }
}
