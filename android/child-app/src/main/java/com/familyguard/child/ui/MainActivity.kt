package com.familyguard.child.ui

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.familyguard.child.service.FamilyGuardSupervisionService
import com.familyguard.child.ui.screens.*
import com.familyguard.child.ui.theme.FamilyGuardChildTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Start Foreground Supervision Service with visible notification
        val serviceIntent = Intent(this, FamilyGuardSupervisionService::class.java)
        startService(serviceIntent)

        setContent {
            FamilyGuardChildTheme {
                val navController = rememberNavController()
                NavHost(navController = navController, startDestination = "pairing") {
                    composable("onboarding") {
                        ChildOnboardingScreen(
                            onProceedToPairing = { navController.navigate("pairing") }
                        )
                    }
                    composable("pairing") {
                        ChildPairingScreen(
                            onPairingSuccess = {
                                val svcIntent = android.content.Intent(this@MainActivity, com.familyguard.child.service.FamilyGuardSupervisionService::class.java)
                                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                                    startForegroundService(svcIntent)
                                } else {
                                    startService(svcIntent)
                                }
                                navController.navigate("dashboard")
                            }
                        )
                    }
                    composable("dashboard") {
                        ChildDashboardScreen()
                    }
                }
            }
        }
    }
}
