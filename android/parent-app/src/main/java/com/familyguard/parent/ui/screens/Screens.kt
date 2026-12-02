package com.familyguard.parent.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.familyguard.core.model.*
import com.familyguard.parent.data.api.ParentApiClient
import com.familyguard.parent.ui.theme.*
import kotlinx.coroutines.launch

@Composable
fun AuthScreen(onLoginSuccess: () -> Unit) {
    var isRegister by remember { mutableStateOf(false) }
    var email by remember { mutableStateOf("parent@familyguard.io") }
    var password by remember { mutableStateOf("FamilySafe#2026") }
    var name by remember { mutableStateOf("Sarah Jenkins") }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var isLoading by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Icon(Icons.Default.Security, contentDescription = null, tint = FGPrimary, modifier = Modifier.size(72.dp))
        Spacer(modifier = Modifier.height(16.dp))
        Text("FamilyGuard", fontSize = 28.sp, fontWeight = FontWeight.Bold, color = FGPrimary)
        Text("Commercial Parental Safety Platform", fontSize = 14.sp, color = Color.Gray)
        Spacer(modifier = Modifier.height(32.dp))

        if (isRegister) {
            OutlinedTextField(
                value = name,
                onValueChange = { name = it },
                label = { Text("Parent Full Name") },
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(12.dp))
        }

        OutlinedTextField(
            value = email,
            onValueChange = { email = it },
            label = { Text("Email Address") },
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(modifier = Modifier.height(12.dp))

        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            label = { Text("Password") },
            visualTransformation = PasswordVisualTransformation(),
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(modifier = Modifier.height(16.dp))

        errorMessage?.let {
            Text(it, color = FGDangerRed, fontSize = 13.sp)
            Spacer(modifier = Modifier.height(8.dp))
        }

        Button(
            onClick = {
                isLoading = true
                errorMessage = null
                scope.launch {
                    val res = if (isRegister) {
                        ParentApiClient.register(email, password, name)
                    } else {
                        ParentApiClient.login(email, password)
                    }
                    isLoading = false
                    res.onSuccess {
                        onLoginSuccess()
                    }.onFailure {
                        errorMessage = it.message ?: "Authentication failed"
                    }
                }
            },
            modifier = Modifier.fillMaxWidth().height(50.dp),
            colors = ButtonDefaults.buttonColors(containerColor = FGPrimary)
        ) {
            if (isLoading) {
                CircularProgressIndicator(color = Color.White, modifier = Modifier.size(24.dp))
            } else {
                Text(if (isRegister) "Create Parent Account" else "Sign In")
            }
        }

        TextButton(onClick = { isRegister = !isRegister }) {
            Text(if (isRegister) "Already have an account? Sign In" else "New to FamilyGuard? Register")
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DashboardScreen(
    onNavigatePairing: () -> Unit,
    onNavigateScreenTime: () -> Unit,
    onNavigateAppRules: () -> Unit,
    onNavigateLocation: () -> Unit,
    onNavigateWhatsApp: () -> Unit,
    onNavigateSessions: () -> Unit,
    onNavigateAudit: () -> Unit,
    onNavigatePrivacy: () -> Unit
) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("FamilyGuard Dashboard") },
                actions = {
                    IconButton(onClick = onNavigateAudit) {
                        Icon(Icons.Default.History, contentDescription = "Audit History")
                    }
                    IconButton(onClick = onNavigatePrivacy) {
                        Icon(Icons.Default.Settings, contentDescription = "Privacy & Settings")
                    }
                }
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
            // Active Child Card
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(12.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)
            ) {
                Row(
                    modifier = Modifier.padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(Icons.Default.Face, contentDescription = null, tint = FGPrimary, modifier = Modifier.size(48.dp))
                    Spacer(modifier = Modifier.width(16.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Leo's Vivo V29", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        Text("Supervised under Family Plan", fontSize = 13.sp, color = Color.Gray)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(modifier = Modifier.size(8.dp).background(FGSafetyGreen, RoundedCornerShape(4.dp)))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Online • Battery 88% (Charging)", fontSize = 12.sp, color = FGSafetyGreen)
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(16.dp))
            Text("Quick Management Actions", fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
            Spacer(modifier = Modifier.height(8.dp))

            // Action Grid
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = onNavigateScreenTime,
                    modifier = Modifier.weight(1f).height(90.dp),
                    shape = RoundedCornerShape(8.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = FGPrimary)
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(Icons.Default.Timer, contentDescription = null)
                        Text("Screen Time", fontSize = 12.sp)
                    }
                }
                Button(
                    onClick = onNavigateAppRules,
                    modifier = Modifier.weight(1f).height(90.dp),
                    shape = RoundedCornerShape(8.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = FGSecondary)
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(Icons.Default.Apps, contentDescription = null)
                        Text("App Rules", fontSize = 12.sp)
                    }
                }
            }

            Spacer(modifier = Modifier.height(8.dp))

            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = onNavigateLocation,
                    modifier = Modifier.weight(1f).height(90.dp),
                    shape = RoundedCornerShape(8.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = FGPrimaryDark)
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(Icons.Default.LocationOn, contentDescription = null)
                        Text("Location", fontSize = 12.sp)
                    }
                }
                Button(
                    onClick = onNavigateWhatsApp,
                    modifier = Modifier.weight(1f).height(90.dp),
                    shape = RoundedCornerShape(8.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = FGSafetyGreen)
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(Icons.Default.Chat, contentDescription = null)
                        Text("WhatsApp Safety", fontSize = 12.sp)
                    }
                }
            }

            Spacer(modifier = Modifier.height(8.dp))

            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = onNavigateSessions,
                    modifier = Modifier.weight(1f).height(90.dp),
                    shape = RoundedCornerShape(8.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = FGWarningOrange)
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(Icons.Default.Videocam, contentDescription = null)
                        Text("Live Sessions", fontSize = 12.sp)
                    }
                }
                OutlinedButton(
                    onClick = onNavigatePairing,
                    modifier = Modifier.weight(1f).height(90.dp),
                    shape = RoundedCornerShape(8.dp)
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(Icons.Default.QrCodeScanner, contentDescription = null)
                        Text("Pair New Device", fontSize = 12.sp)
                    }
                }
            }

            Spacer(modifier = Modifier.height(24.dp))
            Text("Real-Time Device Status", fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
            Spacer(modifier = Modifier.height(8.dp))

            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text("Vivo V29 5G (Android 14)", fontWeight = FontWeight.Bold)
                    Text("OriginOS / Funtouch OS 14 Compatibility: Validated", fontSize = 12.sp, color = FGSafetyGreen)
                    Divider(modifier = Modifier.padding(vertical = 8.dp))
                    Text("Daily Screen Time Today: 1h 10m / 2h limit", fontSize = 14.sp)
                    Text("Bedtime Curfew: 21:30 - 07:00 (Enabled)", fontSize = 14.sp)
                    Text("Location Freshness: 2 mins ago (Home Safe Zone)", fontSize = 14.sp)
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PairingScreen(onBack: () -> Unit) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Pair Child Device") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.Default.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            Icon(Icons.Default.QrCode, contentDescription = null, modifier = Modifier.size(160.dp), tint = FGPrimary)
            Spacer(modifier = Modifier.height(16.dp))
            Text("Pairing Code", fontSize = 14.sp, color = Color.Gray)
            Text("583 912", fontSize = 36.sp, fontWeight = FontWeight.Bold, letterSpacing = 4.sp, color = FGPrimary)
            Spacer(modifier = Modifier.height(8.dp))
            Text("Code expires in 4:45. Valid for single device pairing.", fontSize = 12.sp, color = Color.Gray)
            Spacer(modifier = Modifier.height(24.dp))
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text("Instructions for Child Phone:", fontWeight = FontWeight.Bold)
                    Text("1. Open FamilyGuard Child App on child's device.")
                    Text("2. Scan this QR code or enter the 6-digit code above.")
                    Text("3. Review and grant permissions with transparent child disclosures.")
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ScreenTimeScreen(onBack: () -> Unit) {
    var limitMinutes by remember { mutableStateOf(120f) }
    var isLocked by remember { mutableStateOf(false) }
    var actionStatus by remember { mutableStateOf("Ready") }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Screen Time & Limits") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.Default.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(16.dp)
        ) {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text("Daily Screen Time Limit: ${limitMinutes.toInt()} Minutes", fontWeight = FontWeight.Bold)
                    Slider(
                        value = limitMinutes,
                        onValueChange = { limitMinutes = it },
                        valueRange = 30f..360f,
                        steps = 10
                    )
                    Text("When daily limit is reached, entertainment apps pause.", fontSize = 12.sp, color = Color.Gray)
                }
            }

            Spacer(modifier = Modifier.height(16.dp))

            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text("Bedtime Schedule", fontWeight = FontWeight.Bold)
                    Text("Curfew: 21:30 PM to 07:00 AM Every Night", fontSize = 14.sp)
                    Text("During bedtime, device enters relaxation mode.", fontSize = 12.sp, color = Color.Gray)
                }
            }

            Spacer(modifier = Modifier.height(16.dp))

            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = if (isLocked) Color(0xFFFFEBEE) else Color(0xFFE8F5E9))
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text(
                        if (isLocked) "Device is Remotely Locked" else "Device is Unlocked",
                        fontWeight = FontWeight.Bold,
                        color = if (isLocked) FGDangerRed else FGSafetyGreen
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    Button(
                        onClick = {
                            isLocked = !isLocked
                            actionStatus = if (isLocked) "Lock command dispatched (Executing)" else "Unlock command sent"
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = if (isLocked) FGSafetyGreen else FGDangerRed)
                    ) {
                        Text(if (isLocked) "Unlock Child Device" else "Instant Remote Lock")
                    }
                    Text("Status: $actionStatus", fontSize = 12.sp, color = Color.Gray)
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WhatsAppSafetyScreen(onBack: () -> Unit) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("WhatsApp Safety & Guidance") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.Default.ArrowBack, contentDescription = "Back")
                    }
                }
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
            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = Color(0xFFE8F5E9))
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text("WhatsApp Installed & Monitored", fontWeight = FontWeight.Bold, color = FGSafetyGreen)
                    Text("Today Usage Duration: 30 Minutes", fontSize = 14.sp)
                    Text("7-Day Daily Average: 25 Minutes", fontSize = 14.sp)
                }
            }

            Spacer(modifier = Modifier.height(16.dp))

            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = Color(0xFFFFF3E0))
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text("Privacy & Platform Compliance Notice", fontWeight = FontWeight.Bold, color = FGWarningOrange)
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        "In compliance with Google Play Developer Policies and data privacy regulations, FamilyGuard strictly respects end-to-end encryption. FamilyGuard NEVER intercepts, reads, or records private WhatsApp messages, chats, or audio calls.",
                        fontSize = 12.sp
                    )
                }
            }

            Spacer(modifier = Modifier.height(16.dp))
            Text("Recommended Parental Safety Practices:", fontWeight = FontWeight.Bold)
            Spacer(modifier = Modifier.height(8.dp))

            val tips = listOf(
                "Ensure Two-Step Verification is active on child's WhatsApp account.",
                "Review Profile Photo and Status privacy to ensure it is set to 'My Contacts'.",
                "Educate your child to report and block strangers and never forward OTPs or credentials.",
                "Establish family communication rules regarding group chats and screen time."
            )

            tips.forEach { tip ->
                Card(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                    Row(modifier = Modifier.padding(12.dp)) {
                        Icon(Icons.Default.CheckCircle, contentDescription = null, tint = FGSafetyGreen)
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(tip, fontSize = 13.sp)
                    }
                }
            }
        }
    }
}
