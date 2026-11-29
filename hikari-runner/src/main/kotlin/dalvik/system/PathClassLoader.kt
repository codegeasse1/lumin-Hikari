package dalvik.system

import java.io.File
import java.net.URLClassLoader

/**
 * Desktop stand-in for dalvik.system.PathClassLoader.
 *
 * A plain URLClassLoader over the given path(s): resource lookup (e.g. the
 * `.cs3` manifest.json) works, which is all the desktop bridge needs from it.
 * Dalvik `.dex` bytecode itself is NOT executable here — `.cs3` plugins
 * bundled inside `.hiki` extensions are extracted and run by the CloudStream
 * engine instead (see `-Dhk.skipBridge`), so this path is only linkage-deep.
 */
class PathClassLoader(dexPath: String, parent: ClassLoader) : URLClassLoader(
    dexPath.split(':', ';').filter { it.isNotBlank() }.map { File(it).toURI().toURL() }.toTypedArray(),
    parent,
)
