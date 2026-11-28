// A state as Armil shows one: a dot and a word, never colour alone (`StatusLine`). Its tone is the meaning (ok,
// info, warn, danger, none); `serverStatus` and `serviceStatus` give a server's and a service's, as the dashboard's
// rows do. Until Armil has Compose tokens the tones take Material 3's roles, not colours of the App's own.
package run.orrery.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import run.orrery.api.ServerCard
import run.orrery.api.ServiceStatus

enum class Tone { Ok, Info, Warn, Danger, None }

data class Status(val tone: Tone, val word: String)

fun serverStatus(c: ServerCard): Status = when {
    c.hung -> Status(Tone.Danger, "Hung")
    c.online && c.paused -> Status(Tone.Info, "Paused")
    c.online && c.lagging -> Status(Tone.Warn, "Lagging")
    c.online -> Status(Tone.Ok, "Online")
    c.service?.state == "failed" -> Status(Tone.Danger, "Failed")
    c.service?.state == "activating" -> Status(Tone.Info, "Starting")
    c.service?.state == "deactivating" -> Status(Tone.Info, "Stopping")
    c.service?.state == "active" -> Status(Tone.Warn, "Not connected")
    else -> Status(Tone.None, "Offline")
}

fun serviceStatus(s: ServiceStatus): Status = when (s.state) {
    "active" -> Status(Tone.Ok, "Running")
    "failed" -> Status(Tone.Danger, "Failed")
    "activating" -> Status(Tone.Info, "Starting")
    "deactivating" -> Status(Tone.Info, "Stopping")
    null -> Status(Tone.None, "Unknown")
    else -> Status(Tone.None, "Stopped")
}

@Composable
private fun Tone.color(): Color = when (this) {
    Tone.Ok -> MaterialTheme.colorScheme.primary
    Tone.Info -> MaterialTheme.colorScheme.secondary
    Tone.Warn -> MaterialTheme.colorScheme.tertiary
    Tone.Danger -> MaterialTheme.colorScheme.error
    Tone.None -> MaterialTheme.colorScheme.outline
}

@Composable
fun StatusLine(status: Status, modifier: Modifier = Modifier) {
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(8.dp).background(status.tone.color(), CircleShape))
        Text(status.word, style = MaterialTheme.typography.bodyMedium)
    }
}
