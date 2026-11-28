// The hub's API types the App reads (hub/src/api*.ts, types.ts), as strict copies: a field the hub always sends has
// no default, so a missing or renamed one fails to decode; only the hub's optional fields (`?:` there) default here.
// Unknown fields are ignored (`HubJson`), so a field the hub adds breaks nothing. Times are epoch ms and bytes counts,
// as `Long`. The contract test (`ContractTest`) decodes the hub's sample of each against these.
package run.orrery.api

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** How every hub answer is read: unknown fields ignored, everything else strict. */
val HubJson = Json { ignoreUnknownKeys = true }

/** `GET /api/me`. */
@Serializable
data class Me(val id: String, val username: String, val owner: Boolean, val permissions: List<PermissionHeld>)

/** A permission held, on every server (`servers` null) or on those listed. */
@Serializable
data class PermissionHeld(val permission: String, val servers: List<String>?)

/** `POST /api/app/session`: the App's session token. */
@Serializable
data class AppSession(val token: String)

/** `POST /api/app/devices`: whether the hub sends push at all. */
@Serializable
data class AppDeviceAnswer(val push: Boolean)

/** `GET /api/integrations`: which parts of the hub are on. */
@Serializable
data class Integrations(
    val minecraft: Boolean,
    val discord: Boolean,
    val web: Boolean,
    val checks: Boolean,
    val host: Boolean,
    val systemd: Boolean,
    val github: Boolean,
    val agents: Boolean,
    val library: Boolean,
    val newServer: Boolean,
)

/** `POST /api/services/:id/<verb>`: when a countdown runs it (null: at once). */
@Serializable
data class ServiceActionAnswer(val at: Long?)

/** `POST /api/servers/:id/backup` (and a command): its output lines. */
@Serializable
data class CommandOutput(val output: List<String>)
