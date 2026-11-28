// Services, checks and Hosts (hub/src/types.ts `ServiceStatus`, `CheckStatus`, `HostSample`; api-host.ts `HostNow`),
// strict as `Models.kt` says.
package run.orrery.api

import kotlinx.serialization.Serializable

/** A listed systemd unit: its ActiveState and SubState (null until read) and the checks linked to it. */
@Serializable
data class ServiceStatus(val id: String, val unit: String, val state: String?, val sub: String?, val checks: List<String>)

/** A URL check: null fields until its first answer. */
@Serializable
data class CheckStatus(
    val id: String,
    val url: String,
    val up: Boolean?,
    val ms: Long?,
    val error: String?,
    val checkedAt: Long?,
    val service: String?,
)

/** A Host and its latest sample (null until the first); `node` is an Agent's Node. */
@Serializable
data class HostNow(val id: String, val sample: HostSample?, val node: String?)

/** One minute of a Host: CPU busy share (0–1), load averages, memory and each disk in bytes. */
@Serializable
data class HostSample(val ts: Long, val cpu: Double, val load: List<Double>, val memory: Memory, val disks: List<Disk>)

@Serializable
data class Memory(val used: Long, val total: Long)

@Serializable
data class Disk(val mount: String, val free: Long, val total: Long)
