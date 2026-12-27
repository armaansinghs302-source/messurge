package com.messurge.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

val DeepBlack = Color(0xFF07070B)
val Charcoal = Color(0xFF11131A)
val DarkSurface = Color(0xFF181C26)
val ElevatedCard = Color(0xFF212634)
val BorderSubtle = Color(0xFF2B3142)

val PurpleAccent = Color(0xFF8B5CF6)
val PurpleGlow = Color(0xFFA855F7)
val ElectricBlue = Color(0xFF3B82F6)
val NeonCyan = Color(0xFF00D2FF)

val TextWhite = Color(0xFFF8FAFC)
val TextMuted = Color(0xFF94A3B8)
val EmeraldSuccess = Color(0xFF10B981)
val AmberWarning = Color(0xFFF59E0B)
val CrimsonError = Color(0xFFEF4444)

private val MessurgeDarkColorScheme = darkColorScheme(
    primary = PurpleAccent,
    onPrimary = TextWhite,
    secondary = ElectricBlue,
    onSecondary = TextWhite,
    tertiary = NeonCyan,
    background = DeepBlack,
    onBackground = TextWhite,
    surface = Charcoal,
    onSurface = TextWhite,
    surfaceVariant = DarkSurface,
    onSurfaceVariant = TextMuted,
    outline = BorderSubtle,
    error = CrimsonError,
    onError = TextWhite
)

private val MessurgeTypography = Typography(
    headlineLarge = TextStyle(fontSize = 28.sp, fontWeight = FontWeight.Bold, color = TextWhite),
    headlineMedium = TextStyle(fontSize = 22.sp, fontWeight = FontWeight.Bold, color = TextWhite),
    titleLarge = TextStyle(fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = TextWhite),
    titleMedium = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = TextWhite),
    bodyLarge = TextStyle(fontSize = 15.sp, fontWeight = FontWeight.Normal, color = TextWhite),
    bodyMedium = TextStyle(fontSize = 14.sp, fontWeight = FontWeight.Normal, color = TextMuted),
    labelMedium = TextStyle(fontSize = 12.sp, fontWeight = FontWeight.Medium, color = TextMuted)
)

@Composable
fun MessurgeTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = MessurgeDarkColorScheme,
        typography = MessurgeTypography,
        content = content
    )
}
