// The App's process-wide parts (`OrreryApp`, the manifest's Application), so the Activity and the push service
// share one client: the HTTP client, the token store, `HubApi` on the built-in hub, the event stream and push's
// setup. A 401 anywhere bumps `loggedOut`, which the Activity observes to show Login; nothing here holds an Activity.
package run.orrery

import android.app.Application
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import run.orrery.api.EventStream
import run.orrery.api.HubApi
import run.orrery.push.PushSetup
import run.orrery.session.KeystoreTokenStore

class OrreryApp : Application() {
    val http = OkHttpClient()
    val tokens by lazy { KeystoreTokenStore(this) }
    private val lost = MutableStateFlow(0)

    /** Counts the 401s: each one is a session that ended. */
    val loggedOut: StateFlow<Int> = lost.asStateFlow()
    val api by lazy { HubApi("${BuildConfig.HUB_URL}/".toHttpUrl(), http, tokens) { lost.value++ } }
    val events by lazy { EventStream(api, http) }
    val push by lazy { PushSetup(this) }
}
