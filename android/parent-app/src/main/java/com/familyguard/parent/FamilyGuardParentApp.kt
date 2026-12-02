package com.familyguard.parent

import android.app.Application

class FamilyGuardParentApp : Application() {
    override fun onCreate() {
        super.onCreate()
        instance = this
    }

    companion object {
        lateinit var instance: FamilyGuardParentApp
            private set
    }
}
