package com.familyguard.child.service

import android.Manifest
import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.LocationManager
import android.os.BatteryManager
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.familyguard.child.FamilyGuardChildApp
import com.familyguard.child.ui.MainActivity
import kotlinx.coroutines.*

class FamilyGuardSupervisionService : Service() {
    private val serviceScope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notification = createSupervisionNotification()
        try {
            val hasFine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            val hasCoarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q && (hasFine || hasCoarse)) {
                startForeground(NOTIFICATION_ID, notification, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
            } else if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (_: Exception) {
            stopSelf()
            return START_NOT_STICKY
        }

        // Launch periodic heartbeat and location reporting
        serviceScope.launch {
            while (isActive) {
                try {
                    val bm = getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
                    val battery = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: 85
                    val isCharging = bm?.isCharging ?: false
                    ChildApiClient.sendHeartbeat(battery, isCharging)

                    val hasFine = ContextCompat.checkSelfPermission(this@FamilyGuardSupervisionService, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                    val hasCoarse = ContextCompat.checkSelfPermission(this@FamilyGuardSupervisionService, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                    if (hasFine || hasCoarse) {
                        val lm = getSystemService(Context.LOCATION_SERVICE) as? LocationManager
                        val loc = lm?.getLastKnownLocation(LocationManager.GPS_PROVIDER)
                            ?: lm?.getLastKnownLocation(LocationManager.NETWORK_PROVIDER)
                        if (loc != null) {
                            ChildApiClient.reportLocation(loc.latitude, loc.longitude, loc.accuracy.toDouble())
                        }
                    }

                    // Report foreground app usage via UsageStatsManager if Usage Access is granted
                    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.LOLLIPOP_MR1) {
                        val usm = getSystemService(Context.USAGE_STATS_SERVICE) as? android.app.usage.UsageStatsManager
                        val end = System.currentTimeMillis()
                        val start = end - 24L * 60L * 60L * 1000L
                        val stats = usm?.queryUsageStats(android.app.usage.UsageStatsManager.INTERVAL_DAILY, start, end)
                        if (!stats.isNullOrEmpty()) {
                            val topApps = stats
                                .filter { it.totalTimeInForeground > 60_000L }
                                .sortedByDescending { it.totalTimeInForeground }
                                .take(10)
                            if (topApps.isNotEmpty()) {
                                val dateStr = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date())
                                val jsonItems = topApps.joinToString(",") { s ->
                                    val mins = (s.totalTimeInForeground / 60_000L).toInt()
                                    """{"packageName":"${s.packageName}","appName":"${s.packageName.substringAfterLast('.')}","durationMinutes":$mins,"date":"$dateStr"}"""
                                }
                                ChildApiClient.reportAppUsage("[$jsonItems]")
                            }
                        }
                    }
                } catch (_: Exception) {}
                delay(30_000) // 30 second telemetry interval
            }
        }

        return START_STICKY
    }

    private fun createSupervisionNotification(): Notification {
        val tapIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            tapIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        return NotificationCompat.Builder(this, FamilyGuardChildApp.CHANNEL_SUPERVISION)
            .setContentTitle("FamilyGuard Active Supervision")
            .setContentText("This device is supervised by your family. Tap to view privacy & sharing.")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setOngoing(true)
            .setContentIntent(pendingIntent)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }

    override fun onDestroy() {
        super.onDestroy()
        serviceScope.cancel()
    }

    companion object {
        const val NOTIFICATION_ID = 1001
    }
}
