package com.hikari.app.net

import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.util.concurrent.TimeUnit

/** Desktop implementation of the Hikari app's networking object that the SDK (HikariNet) calls into. */
object Http {
    const val UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"

    private val client: OkHttpClient = OkHttpClient.Builder()
        .followRedirects(true).followSslRedirects(true)
        .connectTimeout(20, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS).callTimeout(60, TimeUnit.SECONDS)
        .build()

    private fun req(url: String, headers: Map<String, String>): Request.Builder {
        val b = Request.Builder().url(url)
        if (headers.keys.none { it.equals("User-Agent", ignoreCase = true) }) b.header("User-Agent", UA)
        headers.forEach { (k, v) -> b.header(k, v) }
        return b
    }

    fun get(url: String, headers: Map<String, String> = emptyMap()): Response = client.newCall(req(url, headers).build()).execute()

    fun getString(url: String, headers: Map<String, String> = emptyMap()): String? = try {
        get(url, headers).use { if (it.isSuccessful) it.body?.string() else null }
    } catch (_: Throwable) { null }

    fun postString(url: String, body: String, headers: Map<String, String> = emptyMap(), contentType: String = "application/json; charset=utf-8"): String? = try {
        val rb = body.toRequestBody(contentType.toMediaTypeOrNull())
        client.newCall(req(url, headers).post(rb).build()).execute().use { if (it.isSuccessful) it.body?.string() else null }
    } catch (_: Throwable) { null }

    // No in-process browser here: the "smart"/rendered variants fall back to a plain GET.
    fun getStringSmart(url: String, headers: Map<String, String> = emptyMap()): String? = getString(url, headers)
    fun getStringRendered(url: String, timeoutMs: Long = 25_000): String? = getString(url)

    fun getBytes(url: String, headers: Map<String, String> = emptyMap()): ByteArray? = try {
        get(url, headers).use { if (it.isSuccessful) it.body?.bytes() else null }
    } catch (_: Throwable) { null }
}
