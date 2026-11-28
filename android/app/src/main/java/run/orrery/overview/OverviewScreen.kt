// The Overview (home): the attention strip's items first, then every server (state, players, rate, a pending
// restart), the services and checks in one line each, and each Host's CPU, memory and disk. A server opens its page.
// Pull to refresh asks for everything again.
package run.orrery.overview

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import run.orrery.api.HostNow
import run.orrery.api.ServerCard
import run.orrery.ui.StatusLine
import run.orrery.ui.countdown
import run.orrery.ui.gigabytes
import run.orrery.ui.percent
import run.orrery.ui.rememberNow
import run.orrery.ui.serverStatus

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OverviewScreen(ui: OverviewUi, onRefresh: () -> Unit, onServer: (String) -> Unit, modifier: Modifier = Modifier) {
    val overview = ui.overview
    PullToRefreshBox(isRefreshing = ui.loading, onRefresh = onRefresh, modifier = modifier.fillMaxSize()) {
        when {
            overview != null -> OverviewList(overview, onServer)
            ui.error != null -> Message(ui.error)
            else -> Message("Loading")
        }
    }
}

@Composable
private fun OverviewList(o: Overview, onServer: (String) -> Unit) {
    val now = rememberNow()
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        val attention = o.attention()
        if (attention.isNotEmpty()) item {
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    for (a in attention) {
                        val left = a.restartAt?.let { " in ${countdown(it - now)}" }.orEmpty()
                        Text("${a.target} ${a.message}$left", style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
        }
        items(o.servers, key = { it.id }) { ServerRow(it, now) { onServer(it.id) } }
        if (o.integrations.systemd && o.services.isNotEmpty()) item {
            val failed = o.services.count { it.state == "failed" }
            Summary("Services", "${o.services.count { it.state == "active" }} of ${o.services.size} running" + if (failed > 0) " · $failed failed" else "")
        }
        if (o.integrations.checks && o.checks.isNotEmpty()) item {
            val down = o.checks.filter { it.up == false }
            Summary("Checks", if (down.isEmpty()) "All ${o.checks.size} up" else "${down.size} down: ${down.joinToString { it.id }}")
        }
        items(o.hosts, key = { "host:${it.id}" }) { HostRow(it) }
    }
}

@Composable
private fun ServerRow(c: ServerCard, now: Long, onClick: () -> Unit) {
    Card(Modifier.fillMaxWidth().clickable(onClick = onClick)) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text(c.name, style = MaterialTheme.typography.titleMedium)
                StatusLine(serverStatus(c))
            }
            val rate = c.tps?.takeIf { c.online && !c.paused }?.let { " · ${c.rate.label} ${"%.1f".format(it)}" }.orEmpty()
            Text("${c.players.size} online$rate", style = MaterialTheme.typography.bodySmall)
            c.restart?.let { Text("${if (it.stop) "Stops" else "Restarts"} in ${countdown(it.at - now)}", style = MaterialTheme.typography.bodySmall) }
        }
    }
}

@Composable
private fun HostRow(h: HostNow) {
    val s = h.sample
    val line = if (s == null) "No sample yet" else buildString {
        append("CPU ${percent(s.cpu)} · memory ${percent(s.memory.used.toDouble() / s.memory.total.coerceAtLeast(1))}")
        s.disks.minByOrNull { it.free }?.let { append(" · ${it.mount} ${gigabytes(it.free)} free") }
    }
    Summary("Host ${h.id}", line)
}

@Composable
private fun Summary(title: String, line: String) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(title, style = MaterialTheme.typography.titleSmall)
            Text(line, style = MaterialTheme.typography.bodySmall)
        }
    }
}

@Composable
fun Message(text: String) {
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(text, style = MaterialTheme.typography.bodyMedium)
    }
}

