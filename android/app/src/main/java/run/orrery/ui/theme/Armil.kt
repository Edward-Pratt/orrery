// Armil, source 710f4a2128af, for Jetpack Compose (Material 3), on accent-orrery. Built by dist/build-compose.mjs from tokens.json.
// Do not edit: change the tokens and rebuild. modular-exempt: generated
//
//   ArmilTheme { … }        wrap the app once. Dark is home: pass paper = true only when the person chose Paper,
//                           never from the system's setting.
//   Armil.colors.ok         every colour role by Armil's name (ground, surface, raised, ink, verdigris, ok, warn, …).
//   Armil.type.data         every type style by Armil's name. The label style is uppercase: uppercase the string.
//   ArmilSpace.space4       the spacing steps, radii, borders and control sizes, in dp.
//   MaterialTheme.…         Material's own components take Armil's colours, type and radii through the theme.
//
// Hairlines, not shadows: give a card a 1dp border in Armil.colors.line and no elevation. Glass has no place here:
// what floats is raised with a lineStrong edge. Nothing is a pill: a Button takes shape = MaterialTheme.shapes.small.
// A status is a dot and a word, in ok, info, warn, danger or special; never colour alone.
package run.orrery.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp

/** Every colour role, by Armil's name. What each is for is in Armil's README, under Colour. */
@Immutable
data class ArmilColors(
    val ground: Color, val surface: Color, val raised: Color, val glass: Color, val line: Color,
    val lineStrong: Color, val ink: Color, val inkSoft: Color, val inkFaint: Color, val verdigris: Color,
    val verdigrisHi: Color, val verdigrisWash: Color, val onVerdigris: Color, val brass: Color, val brassHi: Color,
    val brassGlow: Color, val brassWash: Color, val onBrass: Color, val ok: Color, val okWash: Color, val warn: Color,
    val warnWash: Color, val danger: Color, val dangerWash: Color, val info: Color, val infoWash: Color,
    val special: Color, val specialWash: Color, val graticule: Color, val clear: Color, val focus: Color,
    val accent: Color, val onAccent: Color, val scrim: Color, val chart1: Color, val chart2: Color, val chart3: Color,
    val chart4: Color, val chart5: Color, val chart6: Color, val tint0: Color, val onTint0: Color, val tint1: Color,
    val onTint1: Color, val tint2: Color, val onTint2: Color, val tint3: Color, val onTint3: Color, val tint4: Color,
    val onTint4: Color, val tint5: Color, val onTint5: Color, val tint6: Color, val onTint6: Color, val tint7: Color,
    val onTint7: Color,
)

val ArmilDark = ArmilColors(
    ground = Color(0xFF0A1322), surface = Color(0xFF101C30), raised = Color(0xFF18273F), glass = Color(0xB818273F),
    line = Color(0xFF22344F), lineStrong = Color(0xFF607899), ink = Color(0xFFEEF2F0), inkSoft = Color(0xFFAAB7C9),
    inkFaint = Color(0xFF8696AD), verdigris = Color(0xFF4FD8BA), verdigrisHi = Color(0xFF8AEED6),
    verdigrisWash = Color(0xFF0E3936), onVerdigris = Color(0xFF06211C), brass = Color(0xFFF0B84A),
    brassHi = Color(0xFFF8CF74), brassGlow = Color(0xFFF8CF74), brassWash = Color(0xFF3A2C0C),
    onBrass = Color(0xFF221903), ok = Color(0xFF8DF0AD), okWash = Color(0xFF123524), warn = Color(0xFFFFC65C),
    warnWash = Color(0xFF3D2E0D), danger = Color(0xFFFF6B72), dangerWash = Color(0xFF42181D),
    info = Color(0xFF6FD3F7), infoWash = Color(0xFF0F3140), special = Color(0xFFB79CFF),
    specialWash = Color(0xFF2B2547), graticule = Color(0x1AA0BEE6), clear = Color(0x00000000),
    focus = Color(0xFFF0B84A), accent = Color(0xFF35D6C4), onAccent = Color(0xFF06211C), scrim = Color(0xB3030810),
    chart1 = Color(0xFF4FD8BA), chart2 = Color(0xFFF0B84A), chart3 = Color(0xFF7FB2FF), chart4 = Color(0xFFF08A7A),
    chart5 = Color(0xFFB79CFF), chart6 = Color(0xFFA6AFBC), tint0 = Color(0xFF3F292F), onTint0 = Color(0xFFEFCDD6),
    tint1 = Color(0xFF3F2B21), onTint1 = Color(0xFFEFD0C2), tint2 = Color(0xFF37301B), onTint2 = Color(0xFFE2D7BA),
    tint3 = Color(0xFF293422), onTint3 = Color(0xFFCCDEC4), tint4 = Color(0xFF1B3631), onTint4 = Color(0xFFBCE1D8),
    tint5 = Color(0xFF1C343E), onTint5 = Color(0xFFBCDEEC), tint6 = Color(0xFF293042), onTint6 = Color(0xFFCDD7F3),
    tint7 = Color(0xFF372B3D), onTint7 = Color(0xFFE2D0EA),
)

val ArmilPaper = ArmilColors(
    ground = Color(0xFFECEEEA), surface = Color(0xFFF6F7F4), raised = Color(0xFFFFFFFF), glass = Color(0xB8FFFFFF),
    line = Color(0xFFC4CBC4), lineStrong = Color(0xFF75807A), ink = Color(0xFF1C2433), inkSoft = Color(0xFF4A5466),
    inkFaint = Color(0xFF5B6575), verdigris = Color(0xFF2F6B5E), verdigrisHi = Color(0xFF1F5348),
    verdigrisWash = Color(0xFFD6E6E0), onVerdigris = Color(0xFFFFFFFF), brass = Color(0xFF7D5E1C),
    brassHi = Color(0xFF5F460F), brassGlow = Color(0xFFB8902F), brassWash = Color(0xFFEFE4C8),
    onBrass = Color(0xFFFFFFFF), ok = Color(0xFF1D6B3E), okWash = Color(0xFFDCEFE2), warn = Color(0xFF855600),
    warnWash = Color(0xFFF6E8C8), danger = Color(0xFFB3261E), dangerWash = Color(0xFFF8DEDB),
    info = Color(0xFF1C6283), infoWash = Color(0xFFD9EAF2), special = Color(0xFF6243B5),
    specialWash = Color(0xFFE8E1F8), graticule = Color(0x1A1C2433), clear = Color(0x00000000),
    focus = Color(0xFF7D5E1C), accent = Color(0xFF00776D), onAccent = Color(0xFFFFFFFF), scrim = Color(0x661C2433),
    chart1 = Color(0xFF2F6B5E), chart2 = Color(0xFF8A6412), chart3 = Color(0xFF2F62A8), chart4 = Color(0xFFB5472F),
    chart5 = Color(0xFF6243B5), chart6 = Color(0xFF5B6575), tint0 = Color(0xFFFAE0E7), onTint0 = Color(0xFF572F3C),
    tint1 = Color(0xFFFAE2D8), onTint1 = Color(0xFF573222), tint2 = Color(0xFFF0E7D2), onTint2 = Color(0xFF493B13),
    tint3 = Color(0xFFDFEDD9), onTint3 = Color(0xFF2F4423), tint4 = Color(0xFFD3EFE8), onTint4 = Color(0xFF0C473E),
    tint5 = Color(0xFFD4EDF7), onTint5 = Color(0xFF104355), tint6 = Color(0xFFE0E7FD), onTint6 = Color(0xFF313B5D),
    tint7 = Color(0xFFF0E2F6), onTint7 = Color(0xFF493353),
)

/** Material's roles in Dark. The accent is primary; chosen is secondaryContainer (verdigris-wash); brass is tertiary. */
val ArmilDarkScheme = darkColorScheme(
    primary = ArmilDark.accent, onPrimary = ArmilDark.onAccent, primaryContainer = ArmilDark.verdigrisWash,
    onPrimaryContainer = ArmilDark.verdigrisHi, secondary = ArmilDark.verdigris, onSecondary = ArmilDark.onVerdigris,
    secondaryContainer = ArmilDark.verdigrisWash, onSecondaryContainer = ArmilDark.verdigrisHi,
    tertiary = ArmilDark.brass, onTertiary = ArmilDark.onBrass, tertiaryContainer = ArmilDark.brassWash,
    onTertiaryContainer = ArmilDark.brassHi, background = ArmilDark.ground, onBackground = ArmilDark.ink,
    surface = ArmilDark.ground, onSurface = ArmilDark.ink, surfaceVariant = ArmilDark.raised,
    onSurfaceVariant = ArmilDark.inkSoft, surfaceTint = ArmilDark.ground, inverseSurface = ArmilDark.ink,
    inverseOnSurface = ArmilDark.ground, error = ArmilDark.danger, onError = ArmilDark.ground,
    errorContainer = ArmilDark.dangerWash, onErrorContainer = ArmilDark.ink, outline = ArmilDark.lineStrong,
    outlineVariant = ArmilDark.line, scrim = ArmilDark.scrim, surfaceDim = ArmilDark.ground,
    surfaceBright = ArmilDark.raised, surfaceContainerLowest = ArmilDark.ground,
    surfaceContainerLow = ArmilDark.surface, surfaceContainer = ArmilDark.surface,
    surfaceContainerHigh = ArmilDark.raised, surfaceContainerHighest = ArmilDark.raised,
    primaryFixed = ArmilDark.verdigrisWash, primaryFixedDim = ArmilDark.verdigrisWash,
    onPrimaryFixed = ArmilDark.verdigrisHi, onPrimaryFixedVariant = ArmilDark.verdigrisHi,
    secondaryFixed = ArmilDark.verdigrisWash, secondaryFixedDim = ArmilDark.verdigrisWash,
    onSecondaryFixed = ArmilDark.verdigrisHi, onSecondaryFixedVariant = ArmilDark.verdigrisHi,
    tertiaryFixed = ArmilDark.brassWash, tertiaryFixedDim = ArmilDark.brassWash, onTertiaryFixed = ArmilDark.brassHi,
    onTertiaryFixedVariant = ArmilDark.brassHi, inversePrimary = Color(0xFF00776D),
)

/** Material's roles in Paper. The accent is primary; chosen is secondaryContainer (verdigris-wash); brass is tertiary. */
val ArmilPaperScheme = lightColorScheme(
    primary = ArmilPaper.accent, onPrimary = ArmilPaper.onAccent, primaryContainer = ArmilPaper.verdigrisWash,
    onPrimaryContainer = ArmilPaper.verdigrisHi, secondary = ArmilPaper.verdigris,
    onSecondary = ArmilPaper.onVerdigris, secondaryContainer = ArmilPaper.verdigrisWash,
    onSecondaryContainer = ArmilPaper.verdigrisHi, tertiary = ArmilPaper.brass, onTertiary = ArmilPaper.onBrass,
    tertiaryContainer = ArmilPaper.brassWash, onTertiaryContainer = ArmilPaper.brassHi,
    background = ArmilPaper.ground, onBackground = ArmilPaper.ink, surface = ArmilPaper.ground,
    onSurface = ArmilPaper.ink, surfaceVariant = ArmilPaper.raised, onSurfaceVariant = ArmilPaper.inkSoft,
    surfaceTint = ArmilPaper.ground, inverseSurface = ArmilPaper.ink, inverseOnSurface = ArmilPaper.ground,
    error = ArmilPaper.danger, onError = ArmilPaper.ground, errorContainer = ArmilPaper.dangerWash,
    onErrorContainer = ArmilPaper.ink, outline = ArmilPaper.lineStrong, outlineVariant = ArmilPaper.line,
    scrim = ArmilPaper.scrim, surfaceDim = ArmilPaper.ground, surfaceBright = ArmilPaper.raised,
    surfaceContainerLowest = ArmilPaper.ground, surfaceContainerLow = ArmilPaper.surface,
    surfaceContainer = ArmilPaper.surface, surfaceContainerHigh = ArmilPaper.raised,
    surfaceContainerHighest = ArmilPaper.raised, primaryFixed = ArmilPaper.verdigrisWash,
    primaryFixedDim = ArmilPaper.verdigrisWash, onPrimaryFixed = ArmilPaper.verdigrisHi,
    onPrimaryFixedVariant = ArmilPaper.verdigrisHi, secondaryFixed = ArmilPaper.verdigrisWash,
    secondaryFixedDim = ArmilPaper.verdigrisWash, onSecondaryFixed = ArmilPaper.verdigrisHi,
    onSecondaryFixedVariant = ArmilPaper.verdigrisHi, tertiaryFixed = ArmilPaper.brassWash,
    tertiaryFixedDim = ArmilPaper.brassWash, onTertiaryFixed = ArmilPaper.brassHi,
    onTertiaryFixedVariant = ArmilPaper.brassHi, inversePrimary = Color(0xFF35D6C4),
)

/**
 * Every type style, by Armil's name. Pass the app's own FontFamily for each face (the TTF files in res/font: Familjen
 * Grotesk, Hanken Grotesk, Source Serif 4, JetBrains Mono); until then the phone's own faces stand in.
 */
@Immutable
class ArmilType(
    display: FontFamily = FontFamily.Default,
    sans: FontFamily = FontFamily.Default,
    serif: FontFamily = FontFamily.Serif,
    mono: FontFamily = FontFamily.Monospace,
) {
    val displayXl = TextStyle(fontFamily = display, fontWeight = FontWeight(700), fontSize = 72.sp, lineHeight = 0.95.em, letterSpacing = (-0.035).em)
    val displayLg = TextStyle(fontFamily = display, fontWeight = FontWeight(700), fontSize = 48.sp, lineHeight = 1.0.em, letterSpacing = (-0.03).em)
    val headingLg = TextStyle(fontFamily = display, fontWeight = FontWeight(700), fontSize = 30.sp, lineHeight = 1.1.em, letterSpacing = (-0.02).em)
    val headingMd = TextStyle(fontFamily = display, fontWeight = FontWeight(600), fontSize = 20.sp, lineHeight = 1.25.em)
    val headingSm = TextStyle(fontFamily = display, fontWeight = FontWeight(600), fontSize = 16.sp, lineHeight = 1.3.em)
    val readout = TextStyle(fontFamily = display, fontWeight = FontWeight(600), fontSize = 30.sp, lineHeight = 1.0.em, letterSpacing = (-0.02).em, fontFeatureSettings = "tnum")
    val uiLg = TextStyle(fontFamily = sans, fontWeight = FontWeight(400), fontSize = 16.sp, lineHeight = 24.sp)
    val ui = TextStyle(fontFamily = sans, fontWeight = FontWeight(400), fontSize = 14.sp, lineHeight = 20.sp)
    val uiStrong = TextStyle(fontFamily = sans, fontWeight = FontWeight(600), fontSize = 14.sp, lineHeight = 20.sp)
    val uiSm = TextStyle(fontFamily = sans, fontWeight = FontWeight(400), fontSize = 13.sp, lineHeight = 18.sp)
    val caption = TextStyle(fontFamily = sans, fontWeight = FontWeight(500), fontSize = 12.sp, lineHeight = 16.sp)
    val proseLede = TextStyle(fontFamily = serif, fontWeight = FontWeight(400), fontSize = 21.sp, lineHeight = 1.5.em)
    val prose = TextStyle(fontFamily = serif, fontWeight = FontWeight(400), fontSize = 18.sp, lineHeight = 1.6.em)
    val proseSm = TextStyle(fontFamily = serif, fontWeight = FontWeight(400), fontSize = 15.sp, lineHeight = 1.45.em)
    val proseAside = TextStyle(fontFamily = serif, fontWeight = FontWeight(400), fontStyle = FontStyle.Italic, fontSize = 15.sp, lineHeight = 1.45.em)
    val code = TextStyle(fontFamily = mono, fontWeight = FontWeight(400), fontSize = 13.sp, lineHeight = 20.sp)
    val data = TextStyle(fontFamily = mono, fontWeight = FontWeight(400), fontSize = 13.sp, lineHeight = 20.sp, fontFeatureSettings = "tnum")
    val dataSm = TextStyle(fontFamily = mono, fontWeight = FontWeight(400), fontSize = 12.sp, lineHeight = 16.sp, fontFeatureSettings = "tnum")
    val label = TextStyle(fontFamily = mono, fontWeight = FontWeight(400), fontSize = 11.sp, lineHeight = 16.sp, letterSpacing = 0.08.em)

    /** Material's type roles, each one of the styles above. */
    val material = Typography(
        displayLarge = displayXl, displayMedium = displayLg, displaySmall = headingLg, headlineLarge = headingLg,
        headlineMedium = headingLg, headlineSmall = headingMd, titleLarge = headingMd, titleMedium = headingSm,
        titleSmall = uiStrong, bodyLarge = uiLg, bodyMedium = ui, bodySmall = uiSm, labelLarge = uiStrong,
        labelMedium = caption, labelSmall = label,
    )
}

/** Radii: tags and keys, buttons and fields, panels, and the large floating layers. */
val ArmilShapes = Shapes(
    extraSmall = RoundedCornerShape(4.dp), small = RoundedCornerShape(6.dp), medium = RoundedCornerShape(8.dp),
    large = RoundedCornerShape(12.dp), extraLarge = RoundedCornerShape(12.dp),
)

/** Spacing steps, radii, borders and control sizes. Layout uses the space steps and nothing between them. */
object ArmilSpace {
    val space1 = 4.dp
    val space2 = 8.dp
    val space3 = 12.dp
    val space4 = 16.dp
    val space5 = 20.dp
    val space6 = 24.dp
    val space8 = 32.dp
    val space12 = 48.dp
    val space16 = 64.dp
    val radiusXs = 3.dp
    val radiusSm = 4.dp
    val radiusMd = 6.dp
    val radiusLg = 8.dp
    val radiusXl = 12.dp
    val radiusFull = 999.dp
    val blurGlass = 16.dp
    val borderHairline = 1.dp
    val borderRule = 2.dp
    val controlSm = 28.dp
    val control = 32.dp
    val controlTouch = 44.dp
    val mark = 20.dp
    val content = 1160.dp
}

private val DefaultType = ArmilType()
val LocalArmilColors = staticCompositionLocalOf { ArmilDark }
val LocalArmilType = staticCompositionLocalOf { DefaultType }

object Armil {
    val colors: ArmilColors
        @Composable @ReadOnlyComposable get() = LocalArmilColors.current
    val type: ArmilType
        @Composable @ReadOnlyComposable get() = LocalArmilType.current
}

@Composable
fun ArmilTheme(paper: Boolean = false, type: ArmilType = DefaultType, content: @Composable () -> Unit) {
    CompositionLocalProvider(LocalArmilColors provides if (paper) ArmilPaper else ArmilDark, LocalArmilType provides type) {
        MaterialTheme(
            colorScheme = if (paper) ArmilPaperScheme else ArmilDarkScheme,
            typography = type.material,
            shapes = ArmilShapes,
            content = content,
        )
    }
}
