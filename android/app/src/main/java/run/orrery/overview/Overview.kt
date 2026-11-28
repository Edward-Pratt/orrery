// What the Overview shows, as plain data (`Overview`), and how a live event changes it (`apply`): a rate, a pause, a
// service's state, a check's result and a Host's sample change in place; a join, a leave, a server's lifecycle and its
// restart, lag and pack notices mean its card changed in ways only the hub knows, so the cards are fetched again
// (`Change.Refetch`), as the dashboard's row does. `attention` is the dashboard's attention strip's rules
// (web/src/app/attention.ts) for what the App holds: a server offline when it shouldn't be, lagging, rolled back or
// with a restart pending; a failed service not already its server's item; a check down. Pure: no Android classes.
package run.orrery.overview

import run.orrery.api.CheckStatus
import run.orrery.api.FeedEvent
import run.orrery.api.HostNow
import run.orrery.api.Integrations
import run.orrery.api.ServerCard
import run.orrery.api.ServiceStatus

data class Overview(
    val integrations: Integrations,
    val servers: List<ServerCard>,
    val services: List<ServiceStatus>,
    val checks: List<CheckStatus>,
    val hosts: List<HostNow>,
)

sealed interface Change {
    data class Updated(val overview: Overview) : Change
    data object Refetch : Change
    data object Same : Change
}

fun Overview.apply(e: FeedEvent): Change = when (e) {
    is FeedEvent.Tps -> server(e.serverId) { it.copy(tps = e.tps) }
    is FeedEvent.Paused -> server(e.serverId) { it.copy(paused = e.paused) }
    is FeedEvent.ServiceState -> if (services.none { it.id == e.id }) Change.Same else Change.Updated(
        copy(
            services = services.map { if (it.id == e.id) it.copy(state = e.state, sub = e.sub) else it },
            servers = servers.map { s -> s.service?.takeIf { it.id == e.id }?.let { s.copy(service = it.copy(state = e.state)) } ?: s },
        ),
    )
    is FeedEvent.Checked -> if (checks.none { it.id == e.id }) Change.Same else Change.Updated(copy(checks = checks.map { if (it.id == e.id) e.status else it }))
    is FeedEvent.Sample -> if (hosts.none { it.id == e.id }) Change.Same else Change.Updated(copy(hosts = hosts.map { if (it.id == e.id) it.copy(sample = e.sample) else it }))
    is FeedEvent.Lifecycle, is FeedEvent.Join, is FeedEvent.Leave, is FeedEvent.RestartScheduled, is FeedEvent.RestartCancelled,
    is FeedEvent.Lag, is FeedEvent.LagRecovered, is FeedEvent.PackUpdateStarted, is FeedEvent.PackUpdateFinished -> Change.Refetch
    is FeedEvent.CheckDown, is FeedEvent.CheckUp, is FeedEvent.ServiceFailed, is FeedEvent.Unknown -> Change.Same // their state comes as checked and state events
}

/** The card of server `id` changed by `f`; `Same` for a server the Overview doesn't hold. */
private fun Overview.server(id: String, f: (ServerCard) -> ServerCard): Change =
    if (servers.none { it.id == id }) Change.Same else Change.Updated(copy(servers = servers.map { if (it.id == id) f(it) else it }))

/** One thing that needs a human now; `server` or `service` names what its fix acts on. */
data class AttentionItem(val key: String, val target: String, val message: String, val server: String? = null, val restartAt: Long? = null)

fun Overview.attention(): List<AttentionItem> {
    val items = mutableListOf<AttentionItem>()
    for (c in servers) {
        val state = c.service?.state
        if (!c.online && (c.service == null || state == "failed" || state == "active")) {
            val message = when {
                c.service == null -> "is offline"
                state == "active" -> if (c.game == "factorio") "is offline: its service runs, but its Agent is not connected or RCON doesn't answer" else "is offline: its service runs, the mod is not connected"
                else -> "is offline: its service failed"
            }
            items += AttentionItem("offline:${c.id}", c.name, message, server = c.id)
        }
        if (c.online && c.lagging) items += AttentionItem("lagging:${c.id}", c.name, "is lagging", server = c.id)
        c.packUpdate?.rolledBack?.let { items += AttentionItem("pack:${c.id}", c.name, "rolled back its pack update to ${it.to}: the world may have changed on load", server = c.id) }
        c.restart?.let { items += AttentionItem("restart:${c.id}", c.name, if (it.stop) "stops" else "restarts", server = c.id, restartAt = it.at) }
    }
    for (s in services) {
        if (s.state == "failed" && servers.none { it.service?.id == s.id && !it.online }) items += AttentionItem("service:${s.id}", s.unit, "failed")
    }
    for (c in checks) if (c.up == false) items += AttentionItem("check:${c.id}", c.id, "is down: ${c.error}")
    return items
}
