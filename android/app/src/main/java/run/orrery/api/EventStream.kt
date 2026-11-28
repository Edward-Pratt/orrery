// The hub's live events (`GET /api/events`, SSE) as a Flow, while something collects it (a screen that is open; in
// the background the App holds no connection: push does that). Each event's `id` is kept and sent back as
// `Last-Event-ID` when the stream reconnects, so a dropped connection loses nothing the hub still holds. A drop
// reconnects after 2 s, doubling to 30 s while it keeps failing; a 401 (the session ended) ends the stream and logs
// out through `HubApi`. Events the App doesn't read decode as `FeedEvent.Unknown` and are dropped here; one that won't
// decode at all is dropped too (a hub change the contract test missed), never the stream.
package run.orrery.api

import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.channelFlow
import kotlinx.coroutines.flow.collect
import okhttp3.OkHttpClient
import okhttp3.Response
import okhttp3.sse.EventSource
import okhttp3.sse.EventSourceListener
import okhttp3.sse.EventSources
import java.util.concurrent.TimeUnit

class EventStream(private val api: HubApi, client: OkHttpClient) {
    // The hub sends a keep-alive every 25 s: a minute without a byte is a dead connection.
    private val factory = EventSources.createFactory(client.newBuilder().readTimeout(60, TimeUnit.SECONDS).build())

    fun events(): Flow<FeedEvent> = channelFlow {
        var lastId = 0L
        var wait = 2_000L
        while (true) {
            val request = api.streamRequest(lastId) ?: return@channelFlow
            var unauthorized = false
            var got = false
            connection(request).collect { item ->
                when (item) {
                    is Item.Event -> {
                        got = true
                        item.id?.let { lastId = it }
                        if (item.event !is FeedEvent.Unknown) send(item.event)
                    }
                    Item.Unauthorized -> unauthorized = true
                }
            }
            if (unauthorized) {
                api.streamLoggedOut()
                return@channelFlow
            }
            if (got) wait = 2_000L
            delay(wait)
            wait = (wait * 2).coerceAtMost(30_000L)
        }
    }

    private sealed interface Item {
        data class Event(val id: Long?, val event: FeedEvent) : Item
        data object Unauthorized : Item
    }

    /** One connection's events; it ends when the connection does. */
    private fun connection(request: okhttp3.Request): Flow<Item> = callbackFlow {
        val source = factory.newEventSource(request, object : EventSourceListener() {
            override fun onEvent(eventSource: EventSource, id: String?, type: String?, data: String) {
                val event = try {
                    HubJson.decodeFromString(FeedEvent.serializer(), data)
                } catch (_: Exception) {
                    return
                }
                trySend(Item.Event(id?.toLongOrNull(), event))
            }

            override fun onClosed(eventSource: EventSource) {
                channel.close()
            }

            override fun onFailure(eventSource: EventSource, t: Throwable?, response: Response?) {
                if (response?.code == 401) trySend(Item.Unauthorized)
                channel.close()
            }
        })
        awaitClose { source.cancel() }
    }
}
