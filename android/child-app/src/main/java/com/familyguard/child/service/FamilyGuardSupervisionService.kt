package com.familyguard.child.service

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.os.IBinder
import androidx.core.app.NotificationCompat
import com.familyguard.child.FamilyGuardChildApp
import com.familyguard.child.ui.MainActivity
import kotlinx.coroutines.*

class FamilyGuardSupervisionService : Service() {
    private val serviceScope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notification = createSupervisionNotification()
        startForeground(NOTIFICATION_ID, notification)

        // Launch periodic heartbeat and status reporting
        serviceScope.launch {
            while (isActive) {
                ChildApiClient.sendHeartbeat()
                delay(60_000) // 1 minute heartbeat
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
