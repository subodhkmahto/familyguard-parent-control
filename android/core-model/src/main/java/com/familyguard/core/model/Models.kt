package com.familyguard.core.model

import kotlinx.serialization.Serializable

@Serializable
enum class CommandStatus {
    PENDING,
    AWAITING_CHILD_APPROVAL,
    AUTHORIZED,
    EXECUTING,
    COMPLETED,
    REJECTED,
    EXPIRED,
    FAILED
}

@Serializable
data class User(
    val id: String,
    val email: String,
    val name: String,
    val role: String,
    val createdAt: String
)

@Serializable
data class Family(
    val id: String,
    val name: String,
    val ownerId: String,
    val createdAt: String
)

@Serializable
data class ChildProfile(
    val id: String,
    val familyId: String,
    val name: String,
    val age: Int,
    val avatarUrl: String? = null,
    val createdAt: String
)

@Serializable
data class Device(
    val id: String,
    val familyId: String,
    val childProfileId: String,
    val deviceName: String,
    val model: String,
    val osVersion: String,
    val appVersion: String,
    val batteryLevel: Int? = null,
    val isCharging: Boolean = false,
    val networkType: String? = null,
    val isOnline: Boolean = false,
    val lastSeenAt: String,
    val createdAt: String
)

@Serializable
data class PairingSession(
    val id: String,
    val familyId: String,
    val childProfileId: String,
    val pairingCode: String,
    val nonce: String,
    val expiresAt: String,
    val isConsumed: Boolean,
    val createdAt: String
)

@Serializable
data class ScreenTimePolicy(
    val id: String,
    val familyId: String,
    val childProfileId: String,
    val dailyLimitMinutes: Int,
    val bedtimeStart: String,
    val bedtimeEnd: String,
    val isBedtimeEnabled: Boolean,
    val isDeviceLocked: Boolean,
    val updatedAt: String
)

@Serializable
data class AppRule(
    val id: String,
    val familyId: String,
    val childProfileId: String,
    val packageName: String,
    val appName: String,
    val isBlocked: Boolean,
    val dailyLimitMinutes: Int? = null,
    val updatedAt: String
)

@Serializable
data class AppApprovalRequest(
    val id: String,
    val familyId: String,
    val childProfileId: String,
    val deviceId: String,
    val packageName: String,
    val appName: String,
    val status: String,
    val requestedAt: String,
    val decidedAt: String? = null
)

@Serializable
data class DailyUsageReport(
    val totalDurationMinutes: Int,
    val apps: List<AppUsageItem>
)

@Serializable
data class AppUsageItem(
    val packageName: String,
    val appName: String,
    val durationMinutes: Int
)

@Serializable
data class WhatsAppSafetyMetadata(
    val isInstalled: Boolean,
    val todayDurationMinutes: Int,
    val weeklyAvgMinutes: Int,
    val lastActiveDate: String? = null,
    val privacyRecommendations: List<String>,
    val complianceDisclaimer: String
)

@Serializable
data class LocationRecord(
    val id: String,
    val familyId: String,
    val childProfileId: String,
    val deviceId: String,
    val latitude: Double,
    val longitude: Double,
    val accuracy: Double,
    val recordedAt: String
)

@Serializable
data class LocationFreshness(
    val location: LocationRecord? = null,
    val freshness: String,
    val isFresh: Boolean
)

@Serializable
data class Geofence(
    val id: String,
    val familyId: String,
    val childProfileId: String,
    val name: String,
    val latitude: Double,
    val longitude: Double,
    val radiusMeters: Double,
    val createdAt: String
)

@Serializable
data class SharedMediaItem(
    val id: String,
    val familyId: String,
    val childProfileId: String,
    val deviceId: String,
    val title: String,
    val mimeType: String,
    val fileSize: Long,
    val mediaData: String? = null,
    val expiresAt: String,
    val createdAt: String
)

@Serializable
data class LiveSessionRequest(
    val id: String,
    val familyId: String,
    val childProfileId: String,
    val deviceId: String,
    val sessionType: String, // SCREEN_SHARE, CAMERA, AUDIO
    val status: CommandStatus,
    val requestedBy: String,
    val signalingOffer: String? = null,
    val signalingAnswer: String? = null,
    val createdAt: String,
    val expiresAt: String
)

@Serializable
data class AuditLogEntry(
    val id: String,
    val familyId: String,
    val actorType: String,
    val actorId: String,
    val targetId: String? = null,
    val action: String,
    val details: String,
    val ipHash: String,
    val timestamp: String
)
