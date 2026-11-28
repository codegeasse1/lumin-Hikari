package com.lagradost.cloudstream3.network

import com.hikari.runner.HikariRunnerMain
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Interceptor
import okhttp3.Request
import okhttp3.Response

/** Same signature HikariNet expects. Captures are delegated to Lumen, which loads the page in a hidden browser window. */
class WebViewResolver(
    val interceptUrl: Regex,
    val additionalUrls: List<Regex> = emptyList(),
    val userAgent: String? = null,
    val useOkhttp: Boolean = true,
    val script: String? = null,
    val scriptCallback: ((String) -> Unit)? = null,
    val timeout: Long = 60_000L,
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response = chain.proceed(chain.request())

    suspend fun resolveUsingWebView(
        url: String,
        referer: String? = null,
        method: String = "GET",
        requestCallBack: (Request) -> Boolean = { false },
    ): Pair<Request?, List<Request>> = withContext(Dispatchers.IO) {
        val hits = HikariRunnerMain.requestWebView(url, interceptUrl.pattern, additionalUrls.map { it.pattern }, timeout, script, userAgent, referer)
        val reqs = ArrayList<Pair<Boolean, Request>>()
        for (i in 0 until hits.length()) {
            val h = hits.getJSONObject(i)
            val b = Request.Builder().url(h.getString("url"))
            val hd = h.optJSONObject("headers")
            if (hd != null) for (k in hd.keys()) { try { b.header(k, hd.optString(k)) } catch (_: Throwable) {} }
            reqs.add(h.optBoolean("main", true) to b.build())
        }
        val first = reqs.firstOrNull { it.first }?.second
        first to reqs.filter { it.second !== first }.map { it.second }
    }
}
