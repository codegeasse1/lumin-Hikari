package android.net

/** Minimal desktop stand-ins: the desktop is always "connected on wifi". */
class NetworkInfo {
    fun isConnected(): Boolean = true
    fun isConnectedOrConnecting(): Boolean = true
    fun isAvailable(): Boolean = true
    fun getType(): Int = ConnectivityManager.TYPE_WIFI
    fun getTypeName(): String = "WIFI"
    fun getSubtypeName(): String = ""
}

class ConnectivityManager {
    companion object {
        const val TYPE_WIFI = 1
        const val TYPE_MOBILE = 0
    }

    fun getActiveNetworkInfo(): NetworkInfo = NetworkInfo()
}
