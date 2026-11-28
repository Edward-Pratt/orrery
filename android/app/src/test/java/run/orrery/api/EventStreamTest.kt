// `EventStream` against a fake hub sending SSE: the bearer token on the request, events decoded (the ones the App
// doesn't read dropped), the last event's id sent back as Last-Event-ID on a reconnect, and a 401 ending the stream
// with a logout.
package run.orrery.api

import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

class EventStreamTest {
    private val hub = MockWebServer()
    private val tokens = FakeTokens().apply { token = "t0ken" }
    private var loggedOut = 0
    private lateinit var stream: EventStream

    @Before fun start() {
        hub.start()
        stream = EventStream(HubApi(hub.url("/"), OkHttpClient(), tokens) { loggedOut++ }, OkHttpClient())
    }

    @After fun stop() = hub.close()

    private fun sse(body: String) = MockResponse.Builder().code(200).addHeader("Content-Type", "text/event-stream").body(body).build()

    @Test fun eventsDecodeAndAReconnectSendsTheLastId() = runBlocking {
        hub.enqueue(
            sse(
                "id: 6\ndata: {\"at\":1,\"serverId\":\"gtnh\",\"type\":\"chat\",\"player\":\"a\",\"message\":\"hi\"}\n\n" +
                    "id: 7\ndata: {\"at\":2,\"serverId\":\"gtnh\",\"type\":\"tps\",\"tps\":19.5}\n\n",
            ),
        )
        hub.enqueue(sse("id: 8\ndata: {\"at\":3,\"serverId\":\"gtnh\",\"type\":\"join\",\"player\":\"sam\"}\n\n"))
        val got = withTimeout(10_000) { stream.events().take(2).toList() }
        assertEquals(listOf(FeedEvent.Tps(2, "gtnh", 19.5), FeedEvent.Join(3, "gtnh", "sam")), got)
        val first = hub.takeRequest()
        assertEquals("/api/events", first.url.encodedPath)
        assertEquals("Bearer t0ken", first.headers["Authorization"])
        assertNull(first.headers["Last-Event-ID"])
        assertEquals("7", hub.takeRequest().headers["Last-Event-ID"])
    }

    @Test fun a401EndsTheStreamAndLogsOut() = runBlocking {
        hub.enqueue(MockResponse.Builder().code(401).body("Not logged in").build())
        assertEquals(emptyList<FeedEvent>(), withTimeout(10_000) { stream.events().toList() })
        assertEquals(1, loggedOut)
        assertNull(tokens.token)
    }
}
