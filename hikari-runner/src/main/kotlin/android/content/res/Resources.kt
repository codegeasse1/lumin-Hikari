package android.content.res

/** Minimal desktop stand-in for android.content.res.Configuration. */
class Configuration

/**
 * Minimal desktop stand-in for android.content.res.Resources.
 * Constructor shape must match android's (AssetManager, DisplayMetrics,
 * Configuration) — the `.cs3` bridge calls it directly.
 */
class Resources(
    val assets: AssetManager,
    val displayMetrics: android.util.DisplayMetrics,
    val configuration: Configuration,
)
