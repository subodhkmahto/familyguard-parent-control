package com.familyguard.child

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build

class FamilyGuardChildApp : Application() {
    override fun onCreate() {
        super.onCreate()
        instance = this
        createNotificationChannels()
    }

    private fun createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val supervisionChannel = NotificationChannel(
                CHANNEL_SUPERVISION,
                "FamilyGuard Supervision Status",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Shows visible, non-dismissible active supervision indicator."
            }

            val sessionChannel = NotificationChannel(
                CHANNEL_SESSION,
                "Active Media Session",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Visible notification during live screen, camera or voice sharing."
            }

            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(supervisionChannel)
            manager.createNotificationChannel(sessionChannel)
        }
    }

    companion object {
        lateinit var instance: FamilyGuardChildApp
            private set
        const val CHANNEL_SUPERVISION = "fg_supervision_channel"
        const val CHANNEL_SESSION = "fg_session_channel"
    }
}
