// `HubApi` against a fake hub (MockWebServer): the login's JSON and its token kept (no cookie sent or Origin needed),
// the bearer header after, an empty write sent as `{}` JSON, the hub's 401 and 429 texts, and a 401 on a session
// call clearing the token and logging out once.
package run.orrery.api

import kotlinx.coroutines.test.runTest
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Before
import org.junit.Test
import run.orrery.session.TokenStore

class FakeTokens : TokenStore {
    var token: String? = null
    override fun get() = token
    override fun save(token: String) { this.token = token }
    override fun clear() { token = null }
}

class HubApiTest {
    private val hub = MockWebServer()
    private val tokens = FakeTokens()
    private var loggedOut = 0
    private lateinit var api: HubApi
    private val me = """{"id":"u1","username":"alex","owner":true,"permissions":[]}"""

    @Before fun start() {
        hub.start()
        api = HubApi(hub.url("/"), OkHttpClient(), tokens) { loggedOut++ }
    }

    @After fun stop() = hub.close()

    private fun answer(code: Int, body: String, vararg headers: Pair<String, String>) =
        hub.enqueue(MockResponse.Builder().code(code).body(body).apply { headers.forEach { addHeader(it.first, it.second) } }.build())

    @Test fun loginSendsJsonKeepsTheTokenAndReadsMe() = runTest {
        answer(200, """{"token":"t0ken"}""")
        answer(200, me)
        assertEquals("alex", api.login("alex", "secret").username)
        val login = hub.takeRequest()
        assertEquals("/api/app/session", login.url.encodedPath)
        assertEquals("application/json; charset=utf-8", login.headers["Content-Type"])
        assertEquals("""{"username":"alex","password":"secret"}""", login.body!!.utf8())
        assertNull(login.headers["Authorization"])
        assertNull(login.headers["Cookie"])
        assertEquals("t0ken", tokens.token)
        assertEquals("Bearer t0ken", hub.takeRequest().headers["Authorization"])
    }

    @Test fun aRefusedLoginIsTheHubsTextAndLogsNobodyOut() = runTest {
        answer(401, "Wrong username or password")
        val e = assertThrows(HubError::class.java) { kotlinx.coroutines.runBlocking { api.login("alex", "nope") } }
        assertEquals(401, e.status)
        assertEquals("Wrong username or password", e.message)
        assertEquals(0, loggedOut)
        answer(429, "Too many tries: wait 15 min and try again", "Retry-After" to "900")
        val locked = assertThrows(HubError::class.java) { kotlinx.coroutines.runBlocking { api.login("alex", "nope") } }
        assertEquals(900L, locked.retryAfter)
    }

    @Test fun a401OnASessionCallClearsTheTokenAndLogsOut() = runTest {
        tokens.token = "old"
        answer(401, "Not logged in")
        assertThrows(LoggedOut::class.java) { kotlinx.coroutines.runBlocking { api.me() } }
        assertNull(tokens.token)
        assertEquals(1, loggedOut)
    }

    @Test fun logoutPostsEmptyJsonWithTheBearerAndClearsTheToken() = runTest {
        tokens.token = "t0ken"
        answer(204, "")
        api.logout()
        val req = hub.takeRequest()
        assertEquals("POST", req.method)
        assertEquals("/api/logout", req.url.encodedPath)
        assertEquals("{}", req.body!!.utf8())
        assertEquals("application/json; charset=utf-8", req.headers["Content-Type"])
        assertEquals("Bearer t0ken", req.headers["Authorization"])
        assertNull(tokens.token)
    }
}
