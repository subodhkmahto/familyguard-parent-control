package com.familyguard.parent.ui

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.*
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.familyguard.parent.ui.screens.*
import com.familyguard.parent.ui.theme.FamilyGuardTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            FamilyGuardTheme {
                val navController = rememberNavController()
                NavHost(navController = navController, startDestination = "dashboard") {
                    composable("auth") {
                        AuthScreen(
                            onLoginSuccess = { navController.navigate("dashboard") }
                        )
                    }
                    composable("dashboard") {
                        DashboardScreen(
                            onNavigatePairing = { navController.navigate("pairing") },
                            onNavigateScreenTime = { navController.navigate("screentime") },
                            onNavigateAppRules = { navController.navigate("screentime") },
                            onNavigateLocation = { navController.navigate("dashboard") },
                            onNavigateWhatsApp = { navController.navigate("whatsapp") },
                            onNavigateSessions = { navController.navigate("dashboard") },
                            onNavigateAudit = { navController.navigate("dashboard") },
                            onNavigatePrivacy = { navController.navigate("auth") }
                        )
                    }
                    composable("pairing") {
                        PairingScreen(onBack = { navController.popBackStack() })
                    }
                    composable("screentime") {
                        ScreenTimeScreen(onBack = { navController.popBackStack() })
                    }
                    composable("whatsapp") {
                        WhatsAppSafetyScreen(onBack = { navController.popBackStack() })
                    }
                }
            }
        }
    }
}
