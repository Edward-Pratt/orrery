// `OverviewViewModel` on a fake hub (MockWebServer) and a fake stream: it asks only for what the integrations have,
// an event changes a card, Restart asks first then posts the 5-minute countdown, a refusal is the hub's words, and a
// 401 is the client's logout.
package run.orrery.overview

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.flow.first
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import run.orrery.api.FakeTokens
import run.orrery.api.FeedEvent
import run.orrery.api.HubApi
import run.orrery.api.Samples
import java.util.concurrent.CopyOnWriteArrayList

@OptIn(ExperimentalCoroutinesApi::class)
class OverviewViewModelTest {
    private val hub = MockWebServer()
    private val asked = CopyOnWriteArrayList<String>()
    private var integrations = Samples.raw.getValue("integrations").toString()
    private var restartAnswer = MockResponse.Builder().code(204).build()
    private val events = MutableSharedFlow<FeedEvent>()
    private var loggedOut = 0
    private lateinit var vm: OverviewViewModel

    @Before fun start() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
        hub.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.url.encodedPath
                asked += "${request.method} $path ${request.body?.utf8().orEmpty()}".trim()
                val raw = Samples.raw
                return when (path) {
                    "/api/integrations" -> ok(integrations)
                    "/api/servers" -> ok(raw.getValue("servers").toString())
                    "/api/services" -> ok(raw.getValue("services").toString())
                    "/api/checks" -> ok(raw.getValue("checks").toString())
                    "/api/hosts" -> ok(raw.getValue("hosts").toString())
                    "/api/servers/gtnh/restart" -> restartAnswer
                    else -> MockResponse.Builder().code(404).body("Not found").build()
                }
            }
        }
        hub.start()
        val tokens = FakeTokens().apply { token = "t0ken" }
        vm = OverviewViewModel(HubApi(hub.url("/"), OkHttpClient(), tokens) { loggedOut++ }) { events }
    }

    @After fun stop() {
        hub.close()
        Dispatchers.resetMain()
    }

    private fun ok(body: String) = MockResponse.Builder().code(200).body(body).build()

    private suspend fun loaded(): Overview = withTimeout(5_000) { vm.ui.first { it.overview != null && !it.loading }.overview!! }

    @Test fun loadsOnlyWhatTheIntegrationsHave() = runBlocking {
        integrations = """{"minecraft":true,"discord":false,"web":true,"checks":false,"host":false,"systemd":false,"github":false,"agents":false,"library":false,"newServer":false}"""
        vm.load()
        val o = loaded()
        assertEquals(Samples.servers.size, o.servers.size)
        assertTrue(o.services.isEmpty() && o.checks.isEmpty() && o.hosts.isEmpty())
        assertEquals(listOf("GET /api/integrations", "GET /api/servers"), asked.toList())
    }

    @Test fun anEventChangesACardInPlace() = runBlocking {
        vm.load()
        loaded()
        vm.follow()
        events.emit(FeedEvent.Tps(1, "astral", 17.5))
        assertEquals(17.5, vm.ui.value.overview!!.servers.first { it.id == "astral" }.tps!!, 0.0)
        vm.stop()
    }

    @Test fun restartAsksFirstThenPostsTheCountdown() = runBlocking {
        vm.load()
        val card = loaded().servers.first { it.id == "gtnh" }
        vm.ask(Action.Restart(card))
        val confirm = vm.ui.value.confirm!!
        assertEquals("Restart GT: New Horizons?", confirm.title)
        assertTrue(confirm.text, confirm.text.startsWith("2 players are on."))
        assertTrue(asked.none { it.startsWith("POST") })
        vm.confirm()
        assertNull(vm.ui.value.confirm)
        withTimeout(5_000) { vm.ui.first { it.message != null } }
        assertTrue(asked.toString(), "POST /api/servers/gtnh/restart {\"minutes\":5}" in asked)
        assertEquals("GT: New Horizons restarts in 5 minutes", vm.ui.value.message)
    }

    @Test fun aRefusalIsTheHubsWords() = runBlocking {
        restartAnswer = MockResponse.Builder().code(409).body("A restart is already scheduled: cancel it first.").build()
        vm.load()
        vm.ask(Action.Restart(loaded().servers.first { it.id == "gtnh" }))
        vm.confirm()
        assertEquals("A restart is already scheduled: cancel it first.", withTimeout(5_000) { vm.ui.first { it.message != null }.message })
    }

    @Test fun startRunsAtOnceAndStopAsks() {
        assertNull(confirmOf(Action.Service("gtnh", "GTNH", "start", 3)))
        assertEquals("Stop GTNH?", confirmOf(Action.Service("gtnh", "GTNH", "stop", 3))!!.title)
        assertEquals("Nobody is on.", confirmOf(Action.Service("caddy", "caddy.service", "restart", 0))!!.text)
        assertNull(confirmOf(Action.Backup(Samples.servers[0])))
    }

    @Test fun aResetDropsWhatTheOldSessionStillHadInFlight() = runBlocking {
        val slow = java.util.concurrent.CountDownLatch(1)
        hub.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                if (request.url.encodedPath == "/api/integrations") slow.await(5, java.util.concurrent.TimeUnit.SECONDS)
                return ok(Samples.raw.getValue(request.url.encodedPath.removePrefix("/api/")).toString())
            }
        }
        vm.load()
        vm.reset() // a logout while the load waits on the hub
        slow.countDown()
        kotlinx.coroutines.delay(500)
        assertEquals(OverviewUi(), vm.ui.value)
    }

    @Test fun a401IsTheClientsLogout() = runBlocking {
        hub.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest) = MockResponse.Builder().code(401).body("Not logged in").build()
        }
        vm.load()
        withTimeout(5_000) { vm.ui.first { !it.loading } }
        assertEquals(1, loggedOut)
        assertNull(vm.ui.value.error) // Login takes over: no error on a screen that is going away
    }
}
