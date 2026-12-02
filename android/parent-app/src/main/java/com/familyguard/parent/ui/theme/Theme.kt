package com.familyguard.parent.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val FGPrimary = Color(0xFF1E88E5)
val FGPrimaryDark = Color(0xFF1565C0)
val FGSecondary = Color(0xFF26A69A)
val FGSafetyGreen = Color(0xFF43A047)
val FGWarningOrange = Color(0xFFFB8C00)
val FGDangerRed = Color(0xFFE53935)
val FGBackground = Color(0xFFF8F9FA)
val FGSurface = Color(0xFFFFFFFF)

private val LightColorScheme = lightColorScheme(
    primary = FGPrimary,
    secondary = FGSecondary,
    background = FGBackground,
    surface = FGSurface,
    error = FGDangerRed
)

private val DarkColorScheme = darkColorScheme(
    primary = FGPrimaryDark,
    secondary = FGSecondary,
    background = Color(0xFF121212),
    surface = Color(0xFF1E1E1E),
    error = FGDangerRed
)

@Composable
fun FamilyGuardTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    val colorScheme = if (darkTheme) DarkColorScheme else LightColorScheme
    MaterialTheme(
        colorScheme = colorScheme,
        typography = Typography(),
        content = content
    )
}
