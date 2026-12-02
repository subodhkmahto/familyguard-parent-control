package com.familyguard.child.service

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.media.projection.MediaProjection
import android.os.IBinder
import androidx.core.app.NotificationCompat
import com.familyguard.child.FamilyGuardChildApp
import com.familyguard.child.ui.MainActivity

class ScreenCaptureService : Service() {
    private var mediaProjection: MediaProjection? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action
        if (action == ACTION_STOP) {
            stopProjection()
            stopSelf()
            return START_NOT_STICKY
        }

        val notification = createActiveSessionNotification()
        startForeground(NOTIFICATION_ID, notification)

        return START_NOT_STICKY
    }

    private fun createActiveSessionNotification(): Notification {
        val stopIntent = Intent(this, ScreenCaptureService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        return NotificationCompat.Builder(this, FamilyGuardChildApp.CHANNEL_SESSION)
            .setContentTitle("Live Screen Sharing Active")
            .setContentText("Your screen is currently visible to your parent.")
            .setSmallIcon(android.R.drawable.ic_menu_camera)
            .setOngoing(true)
            .addAction(android.R.drawable.ic_delete, "Stop Sharing", stopPending)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .build()
    }

    private fun stopProjection() {
        try {
            mediaProjection?.stop()
            mediaProjection = null
        } catch (_: Exception) {}
    }

    override fun onDestroy() {
        super.onDestroy()
        stopProjection()
    }

    companion object {
        const val NOTIFICATION_ID = 2002
        const val ACTION_STOP = "com.familyguard.child.STOP_SCREEN_SHARE"
    }
}
