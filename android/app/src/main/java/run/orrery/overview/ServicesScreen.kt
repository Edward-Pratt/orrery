// Every listed service: its state, its unit and the checks linked to it, with Start, or Stop and Restart, for a
// user with `services.control` (on its server, for a server's service; unscoped otherwise, as the hub checks). Stop
// and Restart ask first.
package run.orrery.overview

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import run.orrery.api.Me
import run.orrery.api.can
import run.orrery.ui.StatusLine
import run.orrery.ui.serviceStatus

@Composable
fun ServicesScreen(ui: OverviewUi, me: Me, onAction: (Action) -> Unit, modifier: Modifier = Modifier) {
    val o = ui.overview ?: return Message(ui.error ?: "Loading")
    if (!o.integrations.systemd || o.services.isEmpty()) return Message("The hub lists no services")
    LazyColumn(modifier, contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        items(o.services, key = { it.id }) { s ->
            val server = o.servers.firstOrNull { it.service?.id == s.id }
            val may = me.can("services.control", server?.id)
            val players = server?.players?.size ?: 0
            val name = server?.name ?: s.unit
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text(s.id, style = MaterialTheme.typography.titleMedium)
                        StatusLine(serviceStatus(s))
                    }
                    Text(s.unit + if (s.checks.isEmpty()) "" else " · checks ${s.checks.joinToString()}", style = MaterialTheme.typography.bodySmall)
                    if (may) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (s.state != "active" && s.state != "activating") {
                            OutlinedButton(onClick = { onAction(Action.Service(s.id, name, "start", players)) }) { Text("Start") }
                        } else {
                            OutlinedButton(onClick = { onAction(Action.Service(s.id, name, "stop", players)) }) { Text("Stop") }
                            OutlinedButton(onClick = { onAction(Action.Service(s.id, name, "restart", players)) }) { Text("Restart") }
                        }
                    }
                }
            }
        }
    }
}
