package com.familyguard.parent.data.api

import com.familyguard.core.model.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.decodeFromString
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException

object ParentApiClient {
    private var baseUrl: String = "https://familyguard-backend-hznm.onrender.com/api/v1"
    private var accessToken: String? = null
    private val client = OkHttpClient.Builder().build()
    private val json = Json { ignoreUnknownKeys = true }
    private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()

    fun setBaseUrl(url: String) {
        baseUrl = url
    }

    fun setAuthToken(token: String?) {
        accessToken = token
    }

    fun getAuthToken(): String? = accessToken

    private fun requestBuilder(endpoint: String): Request.Builder {
        val b = Request.Builder().url("$baseUrl$endpoint")
        accessToken?.let {
            b.addHeader("Authorization", "Bearer $it")
        }
        return b
    }

    suspend fun register(email: String, pass: String, name: String): Result<String> = withContext(Dispatchers.IO) {
        try {
            val body = """{"email":"$email","password":"$pass","name":"$name"}""".toRequestBody(JSON_MEDIA)
            val req = Request.Builder().url("$baseUrl/auth/register").post(body).build()
            val resp = client.newCall(req).execute()
            val resStr = resp.body?.string() ?: ""
            if (resp.isSuccessful) {
                Result.success(resStr)
            } else {
                Result.failure(IOException("Registration failed: $resStr"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun login(email: String, pass: String): Result<String> = withContext(Dispatchers.IO) {
        try {
            val body = """{"email":"$email","password":"$pass"}""".toRequestBody(JSON_MEDIA)
            val req = Request.Builder().url("$baseUrl/auth/login").post(body).build()
            val resp = client.newCall(req).execute()
            val resStr = resp.body?.string() ?: ""
            if (resp.isSuccessful) {
                Result.success(resStr)
            } else {
                Result.failure(IOException("Login failed: $resStr"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun getFamilies(): Result<List<Family>> = withContext(Dispatchers.IO) {
        try {
            val req = requestBuilder("/families").get().build()
            val resp = client.newCall(req).execute()
            val resStr = resp.body?.string() ?: "[]"
            if (resp.isSuccessful) {
                Result.success(json.decodeFromString(resStr))
            } else {
                Result.failure(IOException(resStr))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun getChildren(familyId: String): Result<List<ChildProfile>> = withContext(Dispatchers.IO) {
        try {
            val req = requestBuilder("/families/$familyId/children").get().build()
            val resp = client.newCall(req).execute()
            val resStr = resp.body?.string() ?: "[]"
            if (resp.isSuccessful) {
                Result.success(json.decodeFromString(resStr))
            } else {
                Result.failure(IOException(resStr))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun getDevices(familyId: String): Result<List<Device>> = withContext(Dispatchers.IO) {
        try {
            val req = requestBuilder("/families/$familyId/devices").get().build()
            val resp = client.newCall(req).execute()
            val resStr = resp.body?.string() ?: "[]"
            if (resp.isSuccessful) {
                Result.success(json.decodeFromString(resStr))
            } else {
                Result.failure(IOException(resStr))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun createPairingSession(familyId: String, childId: String): Result<String> = withContext(Dispatchers.IO) {
        try {
            val req = requestBuilder("/families/$familyId/children/$childId/pair").post("{}".toRequestBody(JSON_MEDIA)).build()
            val resp = client.newCall(req).execute()
            val resStr = resp.body?.string() ?: ""
            if (resp.isSuccessful) {
                Result.success(resStr)
            } else {
                Result.failure(IOException(resStr))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun getPolicy(familyId: String, childId: String): Result<ScreenTimePolicy> = withContext(Dispatchers.IO) {
        try {
            val req = requestBuilder("/families/$familyId/children/$childId/policy").get().build()
            val resp = client.newCall(req).execute()
            val resStr = resp.body?.string() ?: ""
            if (resp.isSuccessful) {
                Result.success(json.decodeFromString(resStr))
            } else {
                Result.failure(IOException(resStr))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun updatePolicy(familyId: String, childId: String, dailyMins: Int, bedtimeStart: String, bedtimeEnd: String, isLocked: Boolean): Result<ScreenTimePolicy> = withContext(Dispatchers.IO) {
        try {
            val body = """{"dailyLimitMinutes":$dailyMins,"bedtimeStart":"$bedtimeStart","bedtimeEnd":"$bedtimeEnd","isDeviceLocked":$isLocked}""".toRequestBody(JSON_MEDIA)
            val req = requestBuilder("/families/$familyId/children/$childId/policy").put(body).build()
            val resp = client.newCall(req).execute()
            val resStr = resp.body?.string() ?: ""
            if (resp.isSuccessful) {
                Result.success(json.decodeFromString(resStr))
            } else {
                Result.failure(IOException(resStr))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun getDailyUsage(familyId: String, childId: String, date: String): Result<DailyUsageReport> = withContext(Dispatchers.IO) {
        try {
            val req = requestBuilder("/families/$familyId/children/$childId/usage?date=$date").get().build()
            val resp = client.newCall(req).execute()
            val resStr = resp.body?.string() ?: ""
            if (resp.isSuccessful) {
                Result.success(json.decodeFromString(resStr))
            } else {
                Result.failure(IOException(resStr))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun getWhatsAppSafety(familyId: String, childId: String): Result<WhatsAppSafetyMetadata> = withContext(Dispatchers.IO) {
        try {
            val req = requestBuilder("/families/$familyId/children/$childId/whatsapp-safety").get().build()
            val resp = client.newCall(req).execute()
            val resStr = resp.body?.string() ?: ""
            if (resp.isSuccessful) {
                Result.success(json.decodeFromString(resStr))
            } else {
                Result.failure(IOException(resStr))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun getLocation(familyId: String, childId: String): Result<LocationFreshness> = withContext(Dispatchers.IO) {
        try {
            val req = requestBuilder("/families/$familyId/children/$childId/location").get().build()
            val resp = client.newCall(req).execute()
            val resStr = resp.body?.string() ?: ""
            if (resp.isSuccessful) {
                Result.success(json.decodeFromString(resStr))
            } else {
                Result.failure(IOException(resStr))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun requestLiveSession(familyId: String, childId: String, deviceId: String, sessionType: String): Result<LiveSessionRequest> = withContext(Dispatchers.IO) {
        try {
            val body = """{"childProfileId":"$childId","deviceId":"$deviceId","sessionType":"$sessionType"}""".toRequestBody(JSON_MEDIA)
            val req = requestBuilder("/families/$familyId/sessions/request").post(body).build()
            val resp = client.newCall(req).execute()
            val resStr = resp.body?.string() ?: ""
            if (resp.isSuccessful) {
                Result.success(json.decodeFromString(resStr))
            } else {
                Result.failure(IOException(resStr))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun getAuditLogs(familyId: String): Result<List<AuditLogEntry>> = withContext(Dispatchers.IO) {
        try {
            val req = requestBuilder("/families/$familyId/audit-logs").get().build()
            val resp = client.newCall(req).execute()
            val resStr = resp.body?.string() ?: "[]"
            if (resp.isSuccessful) {
                Result.success(json.decodeFromString(resStr))
            } else {
                Result.failure(IOException(resStr))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun deleteAccount(familyId: String): Result<Boolean> = withContext(Dispatchers.IO) {
        try {
            val req = requestBuilder("/families/$familyId/account").delete().build()
            val resp = client.newCall(req).execute()
            Result.success(resp.isSuccessful)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
}
