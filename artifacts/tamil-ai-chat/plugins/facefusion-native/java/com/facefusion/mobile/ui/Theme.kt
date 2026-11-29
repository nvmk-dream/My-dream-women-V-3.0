package com.facefusion.mobile.ui

import android.content.Context
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

val FfRed = Color(0xFFEF4444)
val FfRedDeep = Color(0xFFDC2626)

val MdwPink = Color(0xFFE91E8C)
val MdwPinkDeep = Color(0xFFBE185D)
val MdwPurple = Color(0xFF9333EA)
val MdwDeepPurple = Color(0xFF6B46C1)
val MdwNavy = Color(0xFF18204E)

private val FfLight = lightColorScheme(
    primary = Color(0xFFE91E8C),
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Color(0xFFFCE7F3),
    onPrimaryContainer = Color(0xFF9D174D),
    secondary = Color(0xFF9333EA),
    onSecondary = Color(0xFFFFFFFF),
    secondaryContainer = Color(0xFFF3E8FF),
    onSecondaryContainer = Color(0xFF6B21A8),
    background = Color(0xFFFDF2F8),
    onBackground = Color(0xFF18204E),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF18204E),
    surfaceContainerLowest = Color(0xFFFFFFFF),
    surfaceContainerLow = Color(0xFFFFFFFF),
    surfaceContainer = Color(0xFFFFFFFF),
    surfaceContainerHigh = Color(0xFFFFF5F8),
    surfaceContainerHighest = Color(0xFFF3E8FF),
    surfaceBright = Color(0xFFFFFFFF),
    surfaceDim = Color(0xFFFCE7F3),
    surfaceTint = Color(0xFFE91E8C),
    surfaceVariant = Color(0xFFFAF5FF),
    onSurfaceVariant = Color(0xFF5B4B8A),
    outline = Color(0xFFFBCFE8),
    outlineVariant = Color(0xFFE9D5FF),
    error = Color(0xFFDC2626),
    onError = Color(0xFFFFFFFF),
    errorContainer = Color(0xFFFEE2E2),
    onErrorContainer = Color(0xFF7F1D1D),
)

private val FfDark = darkColorScheme(
    primary = Color(0xFFF472B6),
    onPrimary = Color(0xFF2D0A1E),
    primaryContainer = Color(0xFF581C47),
    onPrimaryContainer = Color(0xFFFCE7F3),
    secondary = Color(0xFFC084FC),
    onSecondary = Color(0xFF240F3A),
    secondaryContainer = Color(0xFF3B1D5E),
    onSecondaryContainer = Color(0xFFF3E8FF),
    background = Color(0xFF14101D),
    onBackground = Color(0xFFF5F3FF),
    surface = Color(0xFF1F182C),
    onSurface = Color(0xFFF5F3FF),
    surfaceContainerLowest = Color(0xFF161120),
    surfaceContainerLow = Color(0xFF1F182C),
    surfaceContainer = Color(0xFF231B32),
    surfaceContainerHigh = Color(0xFF2B213D),
    surfaceContainerHighest = Color(0xFF342849),
    surfaceBright = Color(0xFF3C2F54),
    surfaceDim = Color(0xFF120E1A),
    surfaceTint = Color(0xFFF472B6),
    surfaceVariant = Color(0xFF271F37),
    onSurfaceVariant = Color(0xFFC4B5FD),
    outline = Color(0xFF4C3566),
    outlineVariant = Color(0xFF3B2952),
    error = Color(0xFFFF6B6B),
    onError = Color(0xFF1A0A0A),
    errorContainer = Color(0xFF3A1D1D),
    onErrorContainer = Color(0xFFFFD5D5),
)

private val FfShapes = Shapes(
    small = RoundedCornerShape(14.dp),
    medium = RoundedCornerShape(22.dp),
    large = RoundedCornerShape(26.dp),
)

private val FfTypography = Typography(
    titleMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 16.sp,
        letterSpacing = 0.15.sp,
    ),
    labelLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 14.sp,
        letterSpacing = 0.3.sp,
    ),
)

val WordmarkStyle = TextStyle(
    fontFamily = FontFamily.SansSerif,
    fontSize = 22.sp,
    letterSpacing = 2.sp,
)

@Composable
fun FaceFusionTheme(
    darkTheme: Boolean? = null,
    content: @Composable () -> Unit,
) {
    val dark = darkTheme ?: false
    MaterialTheme(
        colorScheme = if (dark) FfDark else FfLight,
        typography = FfTypography,
        shapes = FfShapes,
        content = content,
    )
}

object ThemePrefs {
    private const val FILE = "theme_prefs"
    private const val K_DARK = "dark_mode"
    fun load(context: Context): Boolean? {
        val p = context.getSharedPreferences(FILE, Context.MODE_PRIVATE)
        return if (p.contains(K_DARK)) p.getBoolean(K_DARK, false) else null
    }
    fun save(context: Context, dark: Boolean) {
        context.getSharedPreferences(FILE, Context.MODE_PRIVATE)
            .edit().putBoolean(K_DARK, dark).apply()
    }
}
