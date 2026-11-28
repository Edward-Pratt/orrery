// The hub's HTTP API as the App calls it (`HubApi`): JSON over HTTPS to `base` (the built-in hub), every request but
// the login with `Authorization: Bearer <token>` and never a cookie. Every write is JSON, an empty one `{}`: the hub's
// CSRF check refuses any other type (it skips the Origin check only for a request with that header, and the login).
// Failures are `HubError` with the hub's own one-line text and, on a 429, `Retry-After`'s seconds. A 401 on any call
// but the login means the session has ended: the token is cleared and `onLoggedOut` runs, here once for every screen.
// Nothing is logged: no header, body, token or password.
package run.orrery.api

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import run.orrery.session.TokenStore

/** What the hub refused, in its words; `retryAfter` (seconds) on a 429. */
class HubError(val status: Int, override val message: String, val retryAfter: Long? = null) : Exception(message)

/** The session ended (a 401): the App is back at Login. */
class LoggedOut : Exception("Logged out")

private val JSON = "application/json".toMediaType()

class HubApi(
    private val base: HttpUrl,
    private val client: OkHttpClient,
    private val tokens: TokenStore,
    private val onLoggedOut: () -> Unit,
) {
    /** Logs in as the dashboard does, keeping only the token: the password goes no further than this request. */
    suspend fun login(username: String, password: String): Me {
        val body = HubJson.encodeToString(LoginRequest.serializer(), LoginRequest(username, password))
        val session = call(post("app/session", body), AppSession.serializer(), authed = false)
        tokens.save(session.token)
        return me()
    }

    suspend fun me(): Me = call(get("me"), Me.serializer())

    suspend fun integrations(): Integrations = call(get("integrations"), Integrations.serializer())

    suspend fun servers(): List<ServerCard> = call(get("servers"), ListSerializer(ServerCard.serializer()))

    suspend fun services(): List<ServiceStatus> = call(get("services"), ListSerializer(ServiceStatus.serializer()))

    suspend fun checks(): List<CheckStatus> = call(get("checks"), ListSerializer(CheckStatus.serializer()))

    suspend fun hosts(): List<HostNow> = call(get("hosts"), ListSerializer(HostNow.serializer()))

    /** A countdown restart in `minutes` (0: now). */
    suspend fun restart(server: String, minutes: Int) {
        call<Unit>(post(path("servers", server, "restart"), "{\"minutes\":$minutes}"), null)
    }

    suspend fun cancelRestart(server: String) {
        call<Unit>(post(path("servers", server, "restart", "cancel"), "{}"), null)
    }

    suspend fun backup(server: String): CommandOutput = call(post(path("servers", server, "backup"), "{}"), CommandOutput.serializer())

    /** `verb` is start, stop or restart; the answer says when a countdown runs it. */
    suspend fun serviceAction(service: String, verb: String): ServiceActionAnswer =
        call(post(path("services", service, verb), "{}"), ServiceActionAnswer.serializer())

    /** Registers this phone for push under this session (`name`: the phone's model); `push` false: the hub sends none. */
    suspend fun registerDevice(fcmToken: String, name: String): AppDeviceAnswer {
        val body = HubJson.encodeToString(DeviceRequest.serializer(), DeviceRequest(fcmToken, name))
        return call(post("app/devices", body), AppDeviceAnswer.serializer())
    }

    /** Takes this phone out of push (its session stays). */
    suspend fun removeDevice() {
        call<Unit>(Request.Builder().url(base.resolve("api/app/devices")!!).delete("{}".toRequestBody(JSON)), null)
    }

    /** The event stream's request after event `lastId` (0: all the hub keeps); null without a session. */
    internal fun streamRequest(lastId: Long): Request? {
        val token = tokens.get() ?: return null
        return Request.Builder().url(base.resolve("api/events")!!).header("Authorization", "Bearer $token")
            .apply { if (lastId > 0) header("Last-Event-ID", lastId.toString()) }.build()
    }

    /** The stream's 401: the session ended. */
    internal fun streamLoggedOut() {
        loggedOut()
    }

    /** Ends this session on the hub, then here; a session already gone is logged out all the same. */
    suspend fun logout() {
        try {
            call<Unit>(post("logout", "{}"), null)
        } catch (_: LoggedOut) {
        } finally {
            tokens.clear()
        }
    }

    /** `/api/<segments>`, each segment escaped (ids are the hub's config ids, but never trusted as a path). */
    private fun path(vararg segments: String): HttpUrl = base.newBuilder().addPathSegment("api").apply { segments.forEach { addPathSegment(it) } }.build()

    private fun get(path: String) = Request.Builder().url(base.resolve("api/$path")!!).get()

    private fun post(path: String, json: String) = post(base.resolve("api/$path")!!, json)

    private fun post(url: HttpUrl, json: String) = Request.Builder().url(url).post(json.toRequestBody(JSON))

    /** Runs a request; `serializer` null for an answer with no body. */
    private suspend fun <T> call(builder: Request.Builder, serializer: KSerializer<T>?, authed: Boolean = true): T =
        withContext(Dispatchers.IO) {
            if (authed) {
                val token = tokens.get() ?: throw loggedOut()
                builder.header("Authorization", "Bearer $token")
            }
            client.newCall(builder.build()).execute().use { res ->
                val text = res.body.string()
                when {
                    res.code == 401 && authed -> throw loggedOut()
                    !res.isSuccessful -> throw HubError(res.code, text.lineSequence().firstOrNull()?.take(200).orEmpty(), res.header("Retry-After")?.toLongOrNull())
                    // A null serializer only for a call whose caller ignores the answer.
                    serializer == null -> @Suppress("UNCHECKED_CAST") (Unit as T)
                    else -> HubJson.decodeFromString(serializer, text)
                }
            }
        }

    private fun loggedOut(): LoggedOut {
        tokens.clear()
        onLoggedOut()
        return LoggedOut()
    }
}

@kotlinx.serialization.Serializable
private data class LoginRequest(val username: String, val password: String)

@kotlinx.serialization.Serializable
private data class DeviceRequest(val fcmToken: String, val name: String)
