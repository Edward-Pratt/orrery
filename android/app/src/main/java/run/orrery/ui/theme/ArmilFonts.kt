// Armil's four faces for the App, from `res/font`, as the `ArmilType` that `MainActivity` passes to `ArmilTheme`
// (Armil.kt is generated and takes them as arguments). The TTFs are Armil's woff2 latin subsets, decompressed
// (Armil ships no TTF); a character outside them, such as one of latin-ext, falls back to the phone's own face.
// Familjen Grotesk and Source Serif 4 are variable fonts: each weight is that one file at its `wght`. Hanken Grotesk
// and JetBrains Mono are a file per weight. Their licences (OFL) are in `assets/licences/`.
package run.orrery.ui.theme

import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import run.orrery.R

/** One weight of a variable font, set on its `wght` axis. */
private fun variable(res: Int, weight: Int, style: FontStyle = FontStyle.Normal) =
    Font(res, FontWeight(weight), style, variationSettings = FontVariation.Settings(FontVariation.weight(weight)))

/** Familjen Grotesk: display, headings and readouts (600 and 700). */
private val display = FontFamily(variable(R.font.armil_familjen_grotesk, 600), variable(R.font.armil_familjen_grotesk, 700))

/** Hanken Grotesk: the interface (400, 500 and 600). */
private val sans = FontFamily(
    Font(R.font.armil_hanken_grotesk_regular, FontWeight(400)),
    Font(R.font.armil_hanken_grotesk_medium, FontWeight(500)),
    Font(R.font.armil_hanken_grotesk_semibold, FontWeight(600)),
)

/** Source Serif 4: prose (400, and its italic, whose file has no `wght` axis). */
private val serif = FontFamily(
    variable(R.font.armil_source_serif_4, 400),
    Font(R.font.armil_source_serif_4_italic, FontWeight(400), FontStyle.Italic),
)

/** JetBrains Mono: code and data (400). */
private val mono = FontFamily(Font(R.font.armil_jetbrains_mono, FontWeight(400)))

/** Armil's type in its own faces. */
val OrreryType = ArmilType(display = display, sans = sans, serif = serif, mono = mono)
