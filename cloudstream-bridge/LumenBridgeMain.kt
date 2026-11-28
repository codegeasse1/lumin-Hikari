package com.lagradost.cloudstream3.desktop.bridge

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.lagradost.cloudstream3.APIHolder
import com.lagradost.cloudstream3.MainPageRequest
import com.lagradost.cloudstream3.SearchResponse
import com.lagradost.cloudstream3.SubtitleFile
import com.lagradost.cloudstream3.desktop.sandbox.protocol.WorkerProtocolSerializer
import com.lagradost.cloudstream3.utils.ExtractorLink
import com.lagradost.runtime.loader.ExtensionLoader
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.File
import java.io.InputStreamReader
import java.io.OutputStreamWriter

/**
 * Headless engine used by the Lumen desktop app.
 * Protocol: one JSON object per line on stdin  -> {"id":1,"op":"search","provider":"X","query":"naruto"}
 *           one JSON object per line on stdout <- {"id":1,"ok":true,"data":...} | {"id":1,"ok":false,"error":"..."}
 * Ops: ping, plugin(path,trust), providers, main(provider,page,name,data,horizontalImages),
 *      search(provider,query,page), details(provider,url), links(provider,data)
 * Mirrors the calls made by PluginWorkerMain (same APIHolder / ExtensionLoader / mapper).
 */
object LumenBridgeMain {
    private val M: ObjectMapper get() = WorkerProtocolSerializer.mapper
    private lateinit var out: BufferedWriter
    private val lock = Any()

    @JvmStatic
    fun main(args: Array<String>) {
        System.setProperty("java.awt.headless", "true")
        try { java.net.URLConnection.setDefaultUseCaches("jar", false) } catch (_: Throwable) {}
        val raw = System.out
        System.setOut(System.err) // keep stdout clean for the JSON protocol
        try { java.security.Security.addProvider(org.conscrypt.Conscrypt.newProvider()) } catch (_: Throwable) {}
        try { java.security.Security.addProvider(org.bouncycastle.jce.provider.BouncyCastleProvider()) } catch (_: Throwable) {}
        try {
            com.lagradost.cloudstream3.desktop.network.NetworkConfig.updateGlobalNetworkClients()
            org.schabi.newpipe.extractor.NewPipe.init(com.lagradost.cloudstream3.desktop.network.NewPipeDownloader.getInstance())
        } catch (t: Throwable) {
            System.err.println("network init warning: ${t.message}")
        }
        try { com.lagradost.runtime.security.RhinoSecurity.init() } catch (_: Throwable) {}

        out = BufferedWriter(OutputStreamWriter(raw, Charsets.UTF_8), 65536)
        val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())
        val reader = BufferedReader(InputStreamReader(System.`in`, Charsets.UTF_8), 65536)
        while (true) {
            val line = reader.readLine() ?: break
            if (line.isBlank()) continue
            scope.launch { handle(line) }
        }
    }

    private suspend fun handle(line: String) {
        var id = -1L
        try {
            val req = M.readTree(line)
            id = req.path("id").asLong(-1)
            reply(id, true, dispatch(req), null)
        } catch (t: Throwable) {
            System.err.println("bridge error: ${t.stackTraceToString()}")
            reply(id, false, null, "${t.javaClass.simpleName}: ${t.message}")
        }
    }

    private fun reply(id: Long, ok: Boolean, data: JsonNode?, err: String?) {
        val n = M.createObjectNode()
        n.put("id", id)
        n.put("ok", ok)
        if (data != null) n.set<JsonNode>("data", data)
        if (err != null) n.put("error", err)
        synchronized(lock) {
            out.write(M.writeValueAsString(n))
            out.write("\n")
            out.flush()
        }
    }

    private fun typed(o: Any): JsonNode {
        val n = M.createObjectNode()
        n.put("className", o.javaClass.name)
        n.set<JsonNode>("json", M.valueToTree<JsonNode>(o))
        return n
    }

    private fun provider(req: JsonNode) =
        APIHolder.allProviders.firstOrNull { it.name.equals(req.path("provider").asText(), ignoreCase = true) }
            ?: error("Provider '${req.path("provider").asText()}' not found")

    private fun providers(): JsonNode {
        val arr = M.createArrayNode()
        for (p in APIHolder.allProviders.toList()) {
            val n = arr.addObject()
            n.put("name", p.name)
            n.put("mainUrl", p.mainUrl)
            n.put("lang", p.lang)
            n.put("hasMainPage", p.hasMainPage)
            val types = n.putArray("types")
            p.supportedTypes.forEach { types.add(it.name) }
            val mp = n.putArray("mainPage")
            p.mainPage.forEach {
                val m = mp.addObject()
                m.put("name", it.name)
                m.put("data", it.data)
                m.put("horizontalImages", it.horizontalImages)
            }
        }
        return arr
    }

    private suspend fun dispatch(req: JsonNode): JsonNode = when (req.path("op").asText()) {
        "ping" -> M.createObjectNode().put("pong", true)

        "plugin" -> {
            val f = File(req.path("path").asText())
            require(f.exists()) { "Plugin file not found: $f" }
            ExtensionLoader.loadAndInit(f, forceBypassSecurity = req.path("trust").asBoolean(false), forceRetry = false)
            providers()
        }

        "providers" -> providers()

        "main" -> {
            val p = provider(req)
            val r = p.getMainPage(
                req.path("page").asInt(1),
                MainPageRequest(
                    name = req.path("name").asText(""),
                    data = req.path("data").asText(""),
                    horizontalImages = req.path("horizontalImages").asBoolean(false),
                ),
            )
            val arr = M.createArrayNode()
            r?.items?.forEach { l ->
                val n = arr.addObject()
                n.put("name", l.name)
                val li = n.putArray("list")
                l.list.forEach { li.add(typed(it)) }
            }
            arr
        }

        "search" -> {
            val p = provider(req)
            val q = req.path("query").asText()
            val page = req.path("page").asInt(1)
            val items: List<SearchResponse> = try {
                p.search(q, page)?.items ?: emptyList()
            } catch (e: NotImplementedError) {
                try {
                    p.search(q) ?: emptyList()
                } catch (e2: NotImplementedError) {
                    if (p.hasQuickSearch) {
                        try { p.quickSearch(q) ?: emptyList() } catch (_: NotImplementedError) { emptyList() }
                    } else {
                        emptyList()
                    }
                }
            }
            val arr = M.createArrayNode()
            items.forEach { arr.add(typed(it)) }
            arr
        }

        "details" -> {
            val d = provider(req).load(req.path("url").asText())
            if (d == null) M.nullNode() else typed(d)
        }

        "links" -> {
            val p = provider(req)
            val links = java.util.Collections.synchronizedList(mutableListOf<ExtractorLink>())
            val subs = java.util.Collections.synchronizedList(mutableListOf<SubtitleFile>())
            try {
                p.loadLinks(
                    data = req.path("data").asText(),
                    isCasting = false,
                    subtitleCallback = { subs.add(it) },
                    callback = { links.add(it) },
                )
            } catch (e: Throwable) {
                System.err.println("loadLinks warning for ${p.name}: ${e.message}")
            }
            val n = M.createObjectNode()
            n.set<JsonNode>("links", M.valueToTree<JsonNode>(links.toList()))
            n.set<JsonNode>("subs", M.valueToTree<JsonNode>(subs.toList()))
            n
        }

        else -> error("Unknown op '${req.path("op").asText()}'")
    }
}
