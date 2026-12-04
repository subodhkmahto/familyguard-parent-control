package com.familyguard.child.service

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException

object ChildApiClient {
    private var baseUrl: String = "https://familyguard-backend-hznm.onrender.com/api/v1"
    private var deviceToken: String? = null
    private val client = OkHttpClient.Builder().build()
    private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()

    fun setBaseUrl(url: String) {
        baseUrl = url
    }

    fun setDeviceToken(token: String?) {
        deviceToken = token
    }

    fun getDeviceToken(): String? = deviceToken

    private fun requestBuilder(endpoint: String): Request.Builder {
        val b = Request.Builder().url("$baseUrl$endpoint")
        deviceToken?.let {
            b.addHeader("X-Device-Token", it)
        }
        return b
    }

    suspend fun redeemPairing(
        pairingCode: String,
        nonce: String?,
        deviceName: String,
        model: String,
        osVersion: String,
        appVersion: String
    ): Result<String> = withContext(Dispatchers.IO) {
        try {
            val jsonBody = """
                {
                    "pairingCode": "$pairingCode",
                    ${if (nonce != null) """"nonce": "$nonce",""" else ""}
                    "deviceName": "$deviceName",
                    "model": "$model",
                    "osVersion": "$osVersion",
                    "appVersion": "$appVersion"
                }
            """.trimIndent().toRequestBody(JSON_MEDIA)

            val req = Request.Builder().url("$baseUrl/devices/redeem-pairing").post(jsonBody).build()
            val resp = client.newCall(req).execute()
            val resStr = resp.body?.string() ?: ""
            if (resp.isSuccessful) {
                Result.success(resStr)
            } else {
                Result.failure(IOException("Pairing failed: $resStr"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun sendHeartbeat(batteryLevel: Int = 88, isCharging: Boolean = true): Result<Boolean> = withContext(Dispatchers.IO) {
        try {
            val body = """{"batteryLevel":$batteryLevel,"isCharging":$isCharging,"networkType":"WIFI","isOnline":true}""".toRequestBody(JSON_MEDIA)
            val req = requestBuilder("/devices/status").put(body).build()
            val resp = client.newCall(req).execute()
            Result.success(resp.isSuccessful)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun reportLocation(lat: Double, lng: Double, accuracy: Double): Result<Boolean> = withContext(Dispatchers.IO) {
        try {
            val body = """{"latitude":$lat,"longitude":$lng,"accuracy":$accuracy}""".toRequestBody(JSON_MEDIA)
            val req = requestBuilder("/devices/location").post(body).build()
            val resp = client.newCall(req).execute()
            Result.success(resp.isSuccessful)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun reportAppUsage(recordsJsonArray: String): Result<Boolean> = withContext(Dispatchers.IO) {
        try {
            val body = """{"records":$recordsJsonArray}""".toRequestBody(JSON_MEDIA)
            val req = requestBuilder("/devices/usage").post(body).build()
            val resp = client.newCall(req).execute()
            Result.success(resp.isSuccessful)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun uploadApprovedPhoto(title: String, mimeType: String, base64Data: String): Result<Boolean> = withContext(Dispatchers.IO) {
        try {
            val body = """{"title":"$title","mimeType":"$mimeType","fileSize":1024,"mediaData":"$base64Data"}""".toRequestBody(JSON_MEDIA)
            val req = requestBuilder("/devices/media").post(body).build()
            val resp = client.newCall(req).execute()
            Result.success(resp.isSuccessful)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun respondConsent(sessionId: String, approved: Boolean): Result<Boolean> = withContext(Dispatchers.IO) {
        try {
            val decision = if (approved) "APPROVED" else "REJECTED"
            val body = """{"decision":"$decision"}""".toRequestBody(JSON_MEDIA)
            val req = requestBuilder("/devices/sessions/$sessionId/consent").put(body).build()
            val resp = client.newCall(req).execute()
            Result.success(resp.isSuccessful)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
}
