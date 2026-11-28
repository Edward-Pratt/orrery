// A server's card (`GET /api/servers`, hub/src/api-servers.ts `ServerCard`) and its parts, strict as `Models.kt` says.
package run.orrery.api

import kotlinx.serialization.Serializable

@Serializable
data class ServerCard(
    val id: String,
    val name: String,
    val game: String,
    val rate: Rate,
    val online: Boolean,
    val hung: Boolean,
    val paused: Boolean,
    val tps: Double?,
    val players: List<String>,
    val uptimeDay: Double?,
    val restart: PendingRestart?,
    val lagging: Boolean,
    val service: ServiceRef?,
    val features: Features,
    val packUpdate: PackUpdate?,
)

/** What `tps` is called (TPS or UPS) and its full speed. */
@Serializable
data class Rate(val label: String, val max: Int)

/** A countdown restart (or, with `stop`, a stop) in progress. */
@Serializable
data class PendingRestart(val at: Long, val by: String, val stop: Boolean)

/** The service a server runs as, and its systemd state (null until the hub has read it). */
@Serializable
data class ServiceRef(val id: String, val state: String?)

/** What a server has; `settings` and `upload` are left out by older hubs. */
@Serializable
data class Features(
    val chat: Boolean,
    val tps: Boolean,
    val quests: Boolean,
    val console: Boolean,
    val update: Boolean,
    val settings: Boolean = false,
    val upload: Boolean = false,
)

@Serializable
data class PackUpdate(val running: Boolean, val rolledBack: PackRollback?)

@Serializable
data class PackRollback(val to: String, val backup: String?)
