// The App's controls in Armil's shapes: a Panel is `surface` with a 1dp `line` border and no elevation (hairlines,
// not shadows); an ActionButton (the accent) and a QuietButton (`line-strong` edge) take the small radius, never a pill.
package run.orrery.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.RowScope
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import run.orrery.ui.theme.Armil

@Composable
fun Panel(modifier: Modifier = Modifier, onClick: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    val colors = CardDefaults.cardColors(containerColor = Armil.colors.surface, contentColor = Armil.colors.ink)
    val border = BorderStroke(1.dp, Armil.colors.line)
    val elevation = CardDefaults.cardElevation(0.dp, 0.dp, 0.dp, 0.dp, 0.dp, 0.dp)
    val shape = MaterialTheme.shapes.medium
    if (onClick == null) {
        Card(modifier, shape, colors, elevation, border, content)
    } else {
        Card(onClick, modifier, true, shape, colors, elevation, border, content = content)
    }
}

@Composable
fun ActionButton(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, content: @Composable RowScope.() -> Unit) {
    Button(onClick, modifier, enabled, shape = MaterialTheme.shapes.small, content = content)
}

@Composable
fun QuietButton(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, content: @Composable RowScope.() -> Unit) {
    OutlinedButton(onClick, modifier, enabled, shape = MaterialTheme.shapes.small, border = BorderStroke(1.dp, Armil.colors.lineStrong), content = content)
}
