package com.hikari.runner

import com.hikari.ext.HikariCatalog
import com.hikari.ext.HikariEpisode
import com.hikari.ext.HikariMedia
import com.hikari.ext.HikariMediaType
import com.hikari.ext.HikariProvider
import com.hikari.ext.HikariStream
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.File
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.URLClassLoader
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import java.util.jar.JarFile
import java.util.zip.ZipFile

/**
 * Standalone host for Hikari desktop extensions (.jar with manifest.json {mainClass: String | [String]}).
 * Protocol: one JSON object per line on stdin / stdout.
 *   -> {"id":1,"op":"search","provider":"x","query":"q","page":1}
 *   <- {"id":1,"ok":true,"data":...} | {"id":1,"ok":false,"error":"..."}
 * Ops: ping, load(path), providers, catalog, search, meta, episodes, streams.
 * Outbound callback: {"cb":"webview",...} answered by {"op":"cbresult","cid":N,"results":[...]}.
 */
object HikariRunnerMain {
    private lateinit var out: BufferedWriter
    private val lock = Any()
    private val providers = ConcurrentHashMap<String, HikariProvider>()
    private val pending = ConcurrentHashMap<Long, CompletableFuture<JSONArray>>()
    private val pendingRender = ConcurrentHashMap<Long, CompletableFuture<String>>()
    private val cids = AtomicLong(0)

    @JvmStatic
    fun main(args: Array<String>) {
        val raw = System.out
        System.setOut(System.err)
        out = BufferedWriter(OutputStreamWriter(raw, Charsets.UTF_8), 65536)
        try { android.content.DesktopContext.init() } catch (_: Throwable) {}
        val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())
        val reader = BufferedReader(InputStreamReader(System.`in`, Charsets.UTF_8), 65536)
        while (true) {
            val line = reader.readLine() ?: break
            if (line.isBlank()) continue
            val req = try { JSONObject(line) } catch (_: Throwable) { continue }
            if (req.optString("op") == "cbresult") {
                val cid = req.optLong("cid")
                // Rendered-HTML callback (globe/manual + getStringSmart fallback).
                if (pendingRender.containsKey(cid)) {
                    pendingRender.remove(cid)?.complete(req.optString("html", ""))
                    continue
                }
                pending.remove(cid)?.complete(req.optJSONArray("results") ?: JSONArray())
                continue
            }
            scope.launch { handle(req) }
        }
    }

    private fun send(o: JSONObject) = synchronized(lock) { out.write(o.toString()); out.write("\n"); out.flush() }

    /** Called by the WebViewResolver shim: asks Lumen to load [url] in a hidden browser and capture matching requests. */
    @JvmStatic
    fun requestWebView(url: String, pattern: String, additional: List<String>, timeoutMs: Long, script: String?, ua: String?, referer: String?): JSONArray {
        val cid = cids.incrementAndGet()
        val fut = CompletableFuture<JSONArray>()
        pending[cid] = fut
        val m = JSONObject().put("cb", "webview").put("cid", cid).put("url", url).put("pattern", pattern)
            .put("additional", JSONArray(additional)).put("timeout", timeoutMs)
            .put("script", script ?: JSONObject.NULL).put("ua", ua ?: JSONObject.NULL).put("referer", referer ?: JSONObject.NULL)
        send(m)
        return try { fut.get(timeoutMs + 15_000, TimeUnit.MILLISECONDS) } catch (_: Throwable) { pending.remove(cid); JSONArray() }
    }

    /** Rendered-HTML fetch for Cloudflare/WAF pages: loads [url] in Electron and
     *  returns document.documentElement.outerHTML (empty string on failure). Used by
     *  Http.getStringSmart/getStringRendered so Hikari extensions match Android. */
    @JvmStatic
    fun requestRenderedHtml(url: String, timeoutMs: Long, script: String?, ua: String?, referer: String?): String? {
        val cid = cids.incrementAndGet()
        val fut = CompletableFuture<String>()
        pendingRender[cid] = fut
        val m = JSONObject().put("cb", "render").put("cid", cid).put("url", url).put("timeout", timeoutMs)
            .put("script", script ?: JSONObject.NULL).put("ua", ua ?: JSONObject.NULL).put("referer", referer ?: JSONObject.NULL)
        send(m)
        return try { fut.get(timeoutMs + 15_000, TimeUnit.MILLISECONDS).takeIf { it.isNotEmpty() } } catch (_: Throwable) { pendingRender.remove(cid); null }
    }

    private suspend fun handle(req: JSONObject) {
        val id = req.optLong("id", -1)
        try {
            val data = withTimeout(120_000) { dispatch(req) }
            send(JSONObject().put("id", id).put("ok", true).put("data", data ?: JSONObject.NULL))
        } catch (t: Throwable) {
            System.err.println("runner error: ${t.stackTraceToString()}")
            send(JSONObject().put("id", id).put("ok", false).put("error", "${t.javaClass.simpleName}: ${t.message}"))
        }
    }

    private fun provider(req: JSONObject): HikariProvider =
        providers[req.optString("provider")] ?: error("Provider '${req.optString("provider")}' is not loaded")

    private fun nz(j: JSONObject, k: String): String? = if (!j.has(k) || j.isNull(k)) null else j.optString(k).takeIf { it.isNotEmpty() && it != "null" }

    private fun mediaJson(m: HikariMedia) = JSONObject().put("id", m.id).put("title", m.title).put("type", m.type.name)
        .put("posterUrl", m.posterUrl ?: JSONObject.NULL).put("year", m.year ?: JSONObject.NULL)
        .put("overview", m.overview ?: JSONObject.NULL).put("genres", JSONArray(m.genres))
        .put("backdropUrl", m.backdropUrl ?: JSONObject.NULL).put("rawType", m.rawType)

    private fun mediaFrom(j: JSONObject): HikariMedia {
        val g = j.optJSONArray("genres")
        return HikariMedia(
            id = j.getString("id"),
            title = j.optString("title", ""),
            type = runCatching { HikariMediaType.valueOf(j.optString("type")) }.getOrDefault(HikariMediaType.UNKNOWN),
            posterUrl = nz(j, "posterUrl"),
            year = if (j.has("year") && !j.isNull("year")) j.optInt("year") else null,
            overview = nz(j, "overview"),
            genres = if (g == null) emptyList() else (0 until g.length()).map { g.getString(it) },
            backdropUrl = nz(j, "backdropUrl"),
            rawType = j.optString("rawType", ""),
        )
    }

    private fun episodeJson(e: HikariEpisode) = JSONObject().put("number", e.number).put("id", e.id)
        .put("name", e.name ?: JSONObject.NULL).put("image", e.image ?: JSONObject.NULL).put("season", e.season)

    private fun episodeFrom(j: JSONObject) = HikariEpisode(number = j.optInt("number"), id = j.getString("id"), name = nz(j, "name"), image = nz(j, "image"), season = j.optInt("season", 1))

    private fun streamJson(s: HikariStream): JSONObject {
        val h = JSONObject(); s.headers.forEach { (k, v) -> h.put(k, v) }
        val subs = JSONArray(); s.subtitles.forEach { subs.put(JSONObject().put("lang", it.lang).put("url", it.url)) }
        return JSONObject().put("name", s.name).put("url", s.url).put("headers", h).put("subtitles", subs)
            .put("isM3u8", s.isM3u8).put("isMpd", s.isMpd).put("isTorrent", s.isTorrent)
            .put("infoHash", s.infoHash ?: JSONObject.NULL).put("fileIdx", s.fileIdx ?: JSONObject.NULL)
            .put("trackers", JSONArray(s.trackers)).put("ytId", s.ytId ?: JSONObject.NULL).put("externalUrl", s.externalUrl)
    }

    private fun providersJson(): JSONArray {
        val arr = JSONArray()
        for (p in providers.values.sortedBy { it.name }) {
            val cats = JSONArray()
            try { p.catalogs().forEach { cats.put(JSONObject().put("id", it.id).put("name", it.name).put("type", it.type.name).put("rawType", it.rawType)) } } catch (_: Throwable) {}
            val types = JSONArray(); p.tvTypes.forEach { types.put(it.name) }
            arr.put(JSONObject().put("id", p.id).put("name", p.name).put("mainUrl", p.mainUrl).put("description", p.description)
                .put("version", p.version).put("types", types).put("catalogs", cats))
        }
        return arr
    }

    private fun loadJar(path: String): JSONObject {
        val f = File(path)
        require(f.exists()) { "Extension file not found: $path" }
        // `.cs3`-bridged providers (Cs3BridgeProvider subclasses) carry Dalvik
        // plugins that this JVM cannot execute. When the host asks for it
        // (`-Dhk.skipBridge=true`), their bundled `.cs3` files are extracted
        // into `-Dhk.bridgeDir` for the CloudStream engine (which runs them
        // natively) and the wrapper classes are skipped here — counted, never
        // reported as load errors.
        val (bridged, hasBridged) =
            if (skipBridge) extractBridgedCs3(f) else emptyList<String>() to false
        val manifest = JarFile(f).use { jf ->
            val e = jf.getEntry("manifest.json") ?: error("manifest.json missing in ${f.name}")
            JSONObject(jf.getInputStream(e).bufferedReader().readText())
        }
        val names = mutableListOf<String>()
        val mc = manifest.opt("mainClass")
        if (mc is JSONArray) for (i in 0 until mc.length()) names.add(mc.getString(i)) else if (mc != null) names.add(mc.toString())
        val loader = URLClassLoader(arrayOf(f.toURI().toURL()), HikariRunnerMain::class.java.classLoader)
        val errors = JSONArray()
        var ok = 0
        var skipped = 0
        for (n in names) {
            try {
                val cls = loader.loadClass(n)
                if (skipBridge && isBridgeSubclass(cls)) {
                    skipped++
                    continue
                }
                val inst = try { cls.getDeclaredConstructor().newInstance() } catch (_: NoSuchMethodException) { cls.getField("INSTANCE").get(null) }
                val p = inst as HikariProvider
                providers[p.id] = p
                ok++
            } catch (t: Throwable) {
                errors.put("${f.name}: $n -> ${t.javaClass.simpleName}: ${t.message}")
            }
        }
        return JSONObject().put("loaded", ok).put("errors", errors).put("providers", providersJson())
            .put("skippedBridge", skipped).put("bridgedCs3", JSONArray(bridged)).put("hasBridgedCs3", hasBridged)
    }

    private val skipBridge: Boolean = System.getProperty("hk.skipBridge") == "true"
    private val bridgeDir: File? = System.getProperty("hk.bridgeDir")?.takeIf { it.isNotBlank() }?.let { File(it) }

    private fun isBridgeSubclass(cls: Class<*>): Boolean {
        var c: Class<*>? = cls.superclass
        while (c != null) {
            if (c.name == "com.hikari.ext.providers.Cs3BridgeProvider") return true
            c = c.superclass
        }
        return false
    }

    /**
     * Copies every bundled plugin file (`cs3` dir, `.cs3` suffix) in [jarFile]
     * into [bridgeDir] (the
     * app's CloudStream plugin folder) for the CloudStream engine, which runs
     * them natively. Files are versioned by jar size so an extension update
     * never serves a stale plugin; stale versions of the same jar's files are
     * swept. A pre-existing same-named user file wins (never overwritten).
     *
     * Returns (newly written files, jar bundles any `.cs3` at all).
     */
    private fun extractBridgedCs3(jarFile: File): Pair<List<String>, Boolean> {
        val dir = bridgeDir ?: return emptyList<String>() to false
        try {
            ZipFile(jarFile).use { zf ->
                val entries = zf.entries().toList().filter { e ->
                    !e.isDirectory && e.name.startsWith("cs3/") && e.name.endsWith(".cs3", ignoreCase = true)
                }
                if (entries.isEmpty()) return emptyList<String>() to false
                dir.mkdirs()
                val jarBase = jarFile.nameWithoutExtension.replace(Regex("[^A-Za-z0-9]+"), "_")
                val prefix = "hk-$jarBase-${jarFile.length()}-"
                val userNames = dir.listFiles { f -> f.isFile }?.map { it.name.lowercase() }?.toSet() ?: emptySet()
                val keep = HashSet<String>()
                val written = ArrayList<String>()
                for (e in entries) {
                    val base = e.name.substringAfterLast('/')
                    if (base.isBlank()) continue
                    val target = File(dir, prefix + base)
                    keep.add(target.name)
                    if (target.exists() || userNames.contains(base.lowercase())) continue
                    try {
                        zf.getInputStream(e).use { inp -> target.outputStream().use { out -> inp.copyTo(out) } }
                        written.add(target.absolutePath)
                    } catch (_: Throwable) {
                    }
                }
                try {
                    dir.listFiles { f -> f.isFile && f.name.startsWith(prefix) && f.name !in keep }
                        ?.forEach { runCatching { it.delete() } }
                } catch (_: Throwable) {
                }
                return written to true
            }
        } catch (_: Throwable) {
            return emptyList<String>() to false
        }
    }

    private suspend fun dispatch(req: JSONObject): Any? = when (req.optString("op")) {
        "ping" -> JSONObject().put("pong", true)
        "load" -> loadJar(req.getString("path"))
        "providers" -> providersJson()
        "catalog" -> {
            val p = provider(req)
            val cat: HikariCatalog = p.catalogs().firstOrNull { it.id == req.optString("catalogId") } ?: error("Catalog not found")
            val arr = JSONArray(); p.getCatalog(cat, req.optInt("page", 1)).forEach { arr.put(mediaJson(it)) }; arr
        }
        "search" -> {
            val arr = JSONArray(); provider(req).search(req.optString("query"), req.optInt("page", 1)).forEach { arr.put(mediaJson(it)) }; arr
        }
        "meta" -> mediaJson(provider(req).getMeta(mediaFrom(req.getJSONObject("media"))))
        "episodes" -> {
            val eps = provider(req).getEpisodes(mediaFrom(req.getJSONObject("media")))
            if (eps == null) null else { val arr = JSONArray(); eps.forEach { arr.put(episodeJson(it)) }; arr }
        }
        "streams" -> {
            val ep = req.optJSONObject("episode")?.let { episodeFrom(it) }
            val arr = JSONArray(); provider(req).getStreams(mediaFrom(req.getJSONObject("media")), ep).forEach { arr.put(streamJson(it)) }; arr
        }
        else -> error("Unknown op '${req.optString("op")}'")
    }
}
