// The event stream's events the App reads (`GET /api/events`, hub/src/types.ts `FeedEvent`): one class per kind, its
// fields required, chosen by `type` and, for a notice, `kind` (`FeedEventSerializer`). Anything else, a kind the hub
// adds or one the App doesn't show, is `Unknown` and ignored, so a new kind breaks nothing; the contract test checks no
// sample of a kind the App reads lands there.
package run.orrery.api

import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonContentPolymorphicSerializer
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

@Serializable(with = FeedEventSerializer::class)
sealed interface FeedEvent {
    val at: Long

    /** A server's lifecycle: started, stopped, crashed, hung, recovered, offline, lost or connected. */
    @Serializable
    data class Lifecycle(override val at: Long, val serverId: String, val type: String) : FeedEvent

    @Serializable
    data class Join(override val at: Long, val serverId: String, val player: String) : FeedEvent

    @Serializable
    data class Leave(override val at: Long, val serverId: String, val player: String) : FeedEvent

    @Serializable
    data class Tps(override val at: Long, val serverId: String, val tps: Double) : FeedEvent

    @Serializable
    data class Paused(override val at: Long, val serverId: String, val paused: Boolean) : FeedEvent

    @Serializable
    data class RestartScheduled(override val at: Long, val serverId: String, val severity: String, val ms: Long, val by: String) : FeedEvent

    @Serializable
    data class RestartCancelled(override val at: Long, val serverId: String, val severity: String, val by: String) : FeedEvent

    @Serializable
    data class Lag(override val at: Long, val serverId: String, val severity: String, val tps: Double) : FeedEvent

    @Serializable
    data class LagRecovered(override val at: Long, val serverId: String, val severity: String, val tps: Double) : FeedEvent

    @Serializable
    data class PackUpdateStarted(override val at: Long, val serverId: String, val severity: String, val from: String, val to: String) : FeedEvent

    @Serializable
    data class PackUpdateFinished(override val at: Long, val serverId: String, val severity: String, val outcome: String) : FeedEvent

    /** A service's new systemd state. */
    @Serializable
    data class ServiceState(override val at: Long, val target: String, val id: String, val state: String, val sub: String) : FeedEvent

    /** A check's result after each request. */
    @Serializable
    data class Checked(override val at: Long, val target: String, val id: String, val status: CheckStatus) : FeedEvent

    /** A Host's new sample. */
    @Serializable
    data class Sample(override val at: Long, val target: String, val id: String, val sample: HostSample) : FeedEvent

    @Serializable
    data class CheckDown(override val at: Long, val target: String, val id: String, val severity: String, val url: String) : FeedEvent

    @Serializable
    data class CheckUp(override val at: Long, val target: String, val id: String, val severity: String, val url: String) : FeedEvent

    @Serializable
    data class ServiceFailed(override val at: Long, val target: String, val id: String, val severity: String, val unit: String) : FeedEvent

    /** Any event the App doesn't read. */
    @Serializable
    data class Unknown(override val at: Long) : FeedEvent
}

private val LIFECYCLE = setOf("connected", "started", "stopped", "crashed", "hung", "recovered", "offline", "lost")

object FeedEventSerializer : JsonContentPolymorphicSerializer<FeedEvent>(FeedEvent::class) {
    override fun selectDeserializer(element: JsonElement): DeserializationStrategy<FeedEvent> {
        val o: JsonObject = element.jsonObject
        val type = o["type"]?.jsonPrimitive?.content
        val server = "serverId" in o
        return when {
            server && type in LIFECYCLE -> FeedEvent.Lifecycle.serializer()
            server && type == "join" -> FeedEvent.Join.serializer()
            server && type == "leave" -> FeedEvent.Leave.serializer()
            server && type == "tps" -> FeedEvent.Tps.serializer()
            server && type == "paused" -> FeedEvent.Paused.serializer()
            type == "notice" -> noticeOf(server, o["kind"]?.jsonPrimitive?.content)
            !server && type == "state" -> FeedEvent.ServiceState.serializer()
            !server && type == "checked" -> FeedEvent.Checked.serializer()
            !server && type == "sample" -> FeedEvent.Sample.serializer()
            else -> FeedEvent.Unknown.serializer()
        }
    }

    private fun noticeOf(server: Boolean, kind: String?): DeserializationStrategy<FeedEvent> = when {
        server && kind == "restartScheduled" -> FeedEvent.RestartScheduled.serializer()
        server && kind == "restartCancelled" -> FeedEvent.RestartCancelled.serializer()
        server && kind == "lag" -> FeedEvent.Lag.serializer()
        server && kind == "lagRecovered" -> FeedEvent.LagRecovered.serializer()
        server && kind == "packUpdateStarted" -> FeedEvent.PackUpdateStarted.serializer()
        server && kind == "packUpdateFinished" -> FeedEvent.PackUpdateFinished.serializer()
        !server && kind == "checkDown" -> FeedEvent.CheckDown.serializer()
        !server && kind == "checkUp" -> FeedEvent.CheckUp.serializer()
        !server && kind == "serviceFailed" -> FeedEvent.ServiceFailed.serializer()
        else -> FeedEvent.Unknown.serializer()
    }
}
