// A server's page: its state, who is on, uptime today, a pending restart (with Cancel), its linked service and that
// service's state, and the actions the user may run (each only with its permission, as the dashboard shows them):
// Restart (5-minute countdown) and Back up now with `servers.control`, the service's Start, Stop and Restart with
// `services.control`. Stop and Restart ask first (`ConfirmDialog`, from the ViewModel).
package run.orrery.overview

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import run.orrery.api.Me
import run.orrery.api.ServerCard
import run.orrery.api.can
import run.orrery.ui.StatusLine
import run.orrery.ui.countdown
import run.orrery.ui.percent
import run.orrery.ui.rememberNow
import run.orrery.ui.serverStatus

@Composable
fun ServerScreen(card: ServerCard?, me: Me, onAction: (Action) -> Unit, modifier: Modifier = Modifier) {
    if (card == null) return Message("This server is gone from the hub")
    val now = rememberNow()
    val control = me.can("servers.control", card.id)
    val services = me.can("services.control", card.id)
    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(card.name, style = MaterialTheme.typography.headlineSmall)
        StatusLine(serverStatus(card))
        Text(if (card.players.isEmpty()) "Nobody is on" else "On: ${card.players.joinToString()}", style = MaterialTheme.typography.bodyMedium)
        card.uptimeDay?.let { Text("Up ${percent(it)} of the last 24 h", style = MaterialTheme.typography.bodyMedium) }
        card.service?.let { Text("Service ${it.id}: ${it.state ?: "unknown"}", style = MaterialTheme.typography.bodyMedium) }
        val restart = card.restart
        if (restart != null) {
            Text("${if (restart.stop) "Stops" else "Restarts"} in ${countdown(restart.at - now)}, set by ${restart.by}", style = MaterialTheme.typography.bodyMedium)
            if (control) OutlinedButton(onClick = { onAction(Action.CancelRestart(card)) }) { Text("Cancel restart") }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (control && card.online && restart == null) Button(onClick = { onAction(Action.Restart(card)) }) { Text("Restart") }
            if (control && card.online) OutlinedButton(onClick = { onAction(Action.Backup(card)) }) { Text("Back up now") }
            val service = card.service
            if (services && service != null) {
                val players = card.players.size
                if (service.state != "active" && service.state != "activating") {
                    OutlinedButton(onClick = { onAction(Action.Service(service.id, card.name, "start", players)) }) { Text("Start") }
                } else {
                    OutlinedButton(onClick = { onAction(Action.Service(service.id, card.name, "stop", players)) }) { Text("Stop") }
                    OutlinedButton(onClick = { onAction(Action.Service(service.id, card.name, "restart", players)) }) { Text("Restart service") }
                }
            }
        }
    }
}
