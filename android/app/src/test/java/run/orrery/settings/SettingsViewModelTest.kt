// `SettingsViewModel` on a fake hub (MockWebServer) and a fake phone: each push state (no Firebase in this build, off,
// blocked by Android, on, off on the hub, the hub's refusal), the register's body, and Off's DELETE.
package run.orrery.settings

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withTimeout
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import run.orrery.api.FakeTokens
import run.orrery.api.HubApi

@OptIn(ExperimentalCoroutinesApi::class)
class SettingsViewModelTest {
    private val hub = MockWebServer()
    private var available = true
    private var permitted = true
    private var enabled = true
    private lateinit var vm: SettingsViewModel

    @Before fun start() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
        hub.start()
        val api = HubApi(hub.url("/"), OkHttpClient(), FakeTokens().apply { token = "t0ken" }) {}
        vm = SettingsViewModel(api, PushDeps({ available }, { permitted }, { enabled }, { enabled = it }, { "fcm:tok_en-1" }, "Google Pixel 9"))
    }

    @After fun stop() {
        hub.close()
        Dispatchers.resetMain()
    }

    private fun answer(code: Int, body: String) = hub.enqueue(MockResponse.Builder().code(code).body(body).build())

    private suspend fun settled(): PushState = withTimeout(5_000) { vm.push.first { it != PushState.Working } }

    @Test fun withoutFirebaseOffOrBlockedNothingIsAsked() = runBlocking {
        available = false
        vm.sync()
        assertEquals(PushState.Unavailable, vm.push.value)
        available = true
        enabled = false
        vm.sync()
        assertEquals(PushState.Off, vm.push.value)
        enabled = true
        permitted = false
        vm.sync()
        assertEquals(PushState.Blocked, vm.push.value)
        assertEquals(0, hub.requestCount)
    }

    @Test fun onRegistersThePhoneAndSaysWhatTheHubAnswered() = runBlocking {
        answer(200, """{"push":true}""")
        vm.sync()
        assertEquals(PushState.On, settled())
        val req = hub.takeRequest()
        assertEquals("/api/app/devices", req.url.encodedPath)
        assertEquals("""{"fcmToken":"fcm:tok_en-1","name":"Google Pixel 9"}""", req.body!!.utf8())
        assertEquals("Bearer t0ken", req.headers["Authorization"])
        answer(200, """{"push":false}""")
        vm.sync()
        assertEquals(PushState.HubOff, settled())
        answer(400, "Give the FCM token")
        vm.sync()
        assertEquals(PushState.Failed("Give the FCM token"), settled())
    }

    @Test fun offTakesThePhoneOut() = runBlocking {
        answer(204, "")
        vm.setEnabled(false)
        assertEquals(PushState.Off, vm.push.value)
        assertEquals(false, enabled)
        val req = hub.takeRequest()
        assertEquals("DELETE", req.method)
        assertEquals("/api/app/devices", req.url.encodedPath)
        assertEquals("{}", req.body!!.utf8())
        assertEquals("application/json; charset=utf-8", req.headers["Content-Type"])
    }
}
