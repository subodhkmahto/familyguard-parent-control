package com.familyguard.child.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val FGChildPrimary = Color(0xFF4CAF50)
val FGChildSecondary = Color(0xFF009688)
val FGSafetyGreen = Color(0xFF43A047)
val FGWarningOrange = Color(0xFFFB8C00)
val FGDangerRed = Color(0xFFE53935)

private val LightColorScheme = lightColorScheme(
    primary = FGChildPrimary,
    secondary = FGChildSecondary,
    background = Color(0xFFF9FBF9),
    surface = Color(0xFFFFFFFF),
    error = FGDangerRed
)

private val DarkColorScheme = darkColorScheme(
    primary = FGChildPrimary,
    secondary = FGChildSecondary,
    background = Color(0xFF121212),
    surface = Color(0xFF1E1E1E),
    error = FGDangerRed
)

@Composable
fun FamilyGuardChildTheme(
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
