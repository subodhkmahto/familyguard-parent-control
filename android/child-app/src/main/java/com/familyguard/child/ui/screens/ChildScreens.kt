package com.familyguard.child.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.familyguard.child.service.ChildApiClient
import com.familyguard.child.ui.theme.*
import kotlinx.coroutines.launch

@Composable
fun ChildOnboardingScreen(onProceedToPairing: () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(24.dp)
    ) {
        Icon(Icons.Default.VerifiedUser, contentDescription = null, tint = FGChildPrimary, modifier = Modifier.size(64.dp))
        Spacer(modifier = Modifier.height(16.dp))
        Text("FamilyGuard Child Protection", fontSize = 24.sp, fontWeight = FontWeight.Bold)
        Text("Transparent Safety & Privacy Notice", fontSize = 14.sp, color = Color.Gray)
        Spacer(modifier = Modifier.height(20.dp))

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text("What We Collect & Why:", fontWeight = FontWeight.Bold, fontSize = 15.sp)
                Spacer(modifier = Modifier.height(8.dp))
                DisclosureItem("• App Usage Duration", "Helps balance study and screen time. We never inspect your private chats or in-app text.")
                DisclosureItem("• Approximate GPS Location", "Ensures your parents know you safely arrived at school or home.")
                DisclosureItem("• Device Battery & Network", "Helps parents know if your battery is running low.")
            }
        }

        Spacer(modifier = Modifier.height(12.dp))

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text("Your Privacy Guarantees:", fontWeight = FontWeight.Bold, fontSize = 15.sp, color = FGSafetyGreen)
                Spacer(modifier = Modifier.height(8.dp))
                DisclosureItem("• No Hidden Camera/Mic", "Camera and microphone can NEVER be turned on silently. Every live session requires your explicit tap.")
                DisclosureItem("• No Private Chat Reading", "FamilyGuard cannot read your WhatsApp, SMS, or private social media messages.")
                DisclosureItem("• Photo Picker", "Only photos you explicitly choose to share are uploaded. Your private gallery is never scanned.")
                DisclosureItem("• Persistent Notification", "A visible notification is always shown while FamilyGuard is active.")
            }
        }

        Spacer(modifier = Modifier.height(24.dp))

        Button(
            onClick = onProceedToPairing,
            modifier = Modifier.fillMaxWidth().height(50.dp),
            colors = ButtonDefaults.buttonColors(containerColor = FGChildPrimary)
        ) {
            Text("I Understand & Agree to Pair", fontSize = 16.sp)
        }
    }
}

@Composable
private fun DisclosureItem(title: String, desc: String) {
    Column(modifier = Modifier.padding(vertical = 4.dp)) {
        Text(title, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
        Text(desc, fontSize = 12.sp, color = Color.DarkGray)
    }
}

@Composable
fun ChildPairingScreen(onPairingSuccess: () -> Unit) {
    var pairingCode by remember { mutableStateOf("") }
    var isLoading by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Icon(Icons.Default.PhoneAndroid, contentDescription = null, tint = FGChildPrimary, modifier = Modifier.size(72.dp))
        Spacer(modifier = Modifier.height(16.dp))
        Text("Enter Parent Pairing Code", fontSize = 22.sp, fontWeight = FontWeight.Bold)
        Text("Enter the 6-digit code shown on your parent's phone", fontSize = 13.sp, color = Color.Gray)
        Spacer(modifier = Modifier.height(24.dp))

        OutlinedTextField(
            value = pairingCode,
            onValueChange = { if (it.length <= 6) pairingCode = it },
            label = { Text("6-Digit Code") },
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(modifier = Modifier.height(16.dp))

        errorMessage?.let {
            Text(it, color = FGDangerRed, fontSize = 13.sp)
            Spacer(modifier = Modifier.height(8.dp))
        }

        Button(
            onClick = {
                if (pairingCode.length == 6) {
                    isLoading = true
                    errorMessage = null
                    scope.launch {
                        val res = ChildApiClient.redeemPairing(
                            pairingCode = pairingCode,
                            nonce = null,
                            deviceName = "Leo's Vivo V29",
                            model = "V2250",
                            osVersion = "Android 14 (Funtouch OS)",
                            appVersion = "1.0.0"
                        )
                        isLoading = false
                        res.onSuccess {
                            onPairingSuccess()
                        }.onFailure {
                            errorMessage = it.message ?: "Invalid or expired pairing code"
                        }
                    }
                } else {
                    errorMessage = "Please enter all 6 digits"
                }
            },
            modifier = Modifier.fillMaxWidth().height(50.dp),
            colors = ButtonDefaults.buttonColors(containerColor = FGChildPrimary)
        ) {
            if (isLoading) {
                CircularProgressIndicator(color = Color.White, modifier = Modifier.size(24.dp))
            } else {
                Text("Complete Device Pairing")
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChildDashboardScreen() {
    var showConsentDialog by remember { mutableStateOf(false) }
    var photoUploadSuccess by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    // Android Photo Picker launcher
    val photoPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri != null) {
            scope.launch {
                ChildApiClient.uploadApprovedPhoto(
                    title = "Child Shared Photo",
                    mimeType = "image/jpeg",
                    base64Data = "base64_selected_photo_bytes_xyz"
                )
                photoUploadSuccess = true
            }
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("FamilyGuard Child") }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(16.dp)
        ) {
            // Supervision Active Banner
            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = Color(0xFFE8F5E9))
            ) {
                Row(
                    modifier = Modifier.padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(Icons.Default.Shield, contentDescription = null, tint = FGSafetyGreen, modifier = Modifier.size(40.dp))
                    Spacer(modifier = Modifier.width(16.dp))
                    Column {
                        Text("Active Family Supervision", fontWeight = FontWeight.Bold, color = FGSafetyGreen)
                        Text("Supervised by: Sarah Jenkins", fontSize = 13.sp)
                        Text("Device: Leo's Vivo V29 5G", fontSize = 12.sp, color = Color.Gray)
                    }
                }
            }

            Spacer(modifier = Modifier.height(16.dp))
            Text("Today's Limits & Safety Status", fontWeight = FontWeight.Bold, fontSize = 16.sp)
            Spacer(modifier = Modifier.height(8.dp))

            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Daily Screen Time")
                        Text("50 mins remaining (1h 10m / 2h)", fontWeight = FontWeight.Bold, color = FGChildPrimary)
                    }
                    LinearProgressIndicator(
                        progress = { 0.58f },
                        modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                        color = FGChildPrimary
                    )
                    Text("Bedtime Curfew starts at 21:30 PM", fontSize = 12.sp, color = Color.Gray)
                }
            }

            Spacer(modifier = Modifier.height(16.dp))
            Text("Visible Protection Indicators", fontWeight = FontWeight.Bold, fontSize = 16.sp)
            Spacer(modifier = Modifier.height(8.dp))

            IndicatorItem("Location Sharing", "Active (Updated 2m ago)", Icons.Default.LocationOn, FGSafetyGreen)
            IndicatorItem("Screen Projection", "Idle (Consent required before sharing)", Icons.Default.ScreenShare, Color.Gray)
            IndicatorItem("Camera / Microphone", "Inactive (No background access)", Icons.Default.Videocam, Color.Gray)
            IndicatorItem("WhatsApp Protection", "Duration Monitored (Zero message reading)", Icons.Default.Chat, FGSafetyGreen)

            Spacer(modifier = Modifier.height(20.dp))

            // Child Action Buttons
            Button(
                onClick = {
                    photoPickerLauncher.launch(
                        PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                    )
                },
                modifier = Modifier.fillMaxWidth().height(48.dp),
                colors = ButtonDefaults.buttonColors(containerColor = FGChildSecondary)
            ) {
                Icon(Icons.Default.PhotoLibrary, contentDescription = null)
                Spacer(modifier = Modifier.width(8.dp))
                Text("Share Selected Photo via Photo Picker")
            }

            if (photoUploadSuccess) {
                Spacer(modifier = Modifier.height(8.dp))
                Text("Photo securely uploaded to Family Vault!", color = FGSafetyGreen, fontSize = 13.sp)
            }

            Spacer(modifier = Modifier.height(12.dp))

            OutlinedButton(
                onClick = { showConsentDialog = true },
                modifier = Modifier.fillMaxWidth().height(48.dp)
            ) {
                Icon(Icons.Default.LiveTv, contentDescription = null)
                Spacer(modifier = Modifier.width(8.dp))
                Text("Simulate Live Screen Share Request")
            }
        }
    }

    if (showConsentDialog) {
        AlertDialog(
            onDismissRequest = { showConsentDialog = false },
            title = { Text("Parent Requested Screen Sharing") },
            text = {
                Text(
                    "Your parent Sarah has requested to view your screen in real time. Your permission is required. A visible indicator will remain on screen while sharing is active, and you can stop sharing at any second."
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        showConsentDialog = false
                        // Start Screen Sharing
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = FGChildPrimary)
                ) {
                    Text("Allow Screen Share")
                }
            },
            dismissButton = {
                OutlinedButton(onClick = { showConsentDialog = false }) {
                    Text("Decline Request")
                }
            }
        )
    }
}

@Composable
private fun IndicatorItem(name: String, status: String, icon: androidx.compose.ui.graphics.vector.ImageVector, color: Color) {
    Card(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
        Row(
            modifier = Modifier.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(icon, contentDescription = null, tint = color)
            Spacer(modifier = Modifier.width(12.dp))
            Column {
                Text(name, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                Text(status, fontSize = 12.sp, color = Color.Gray)
            }
        }
    }
}
