// The App's one Activity: the client (`HubApi` on the built-in hub, `BuildConfig.HUB_URL`, with the Keystore token
// store), then Login until there is a session, else the home screen. At start a kept token is tried with `GET
// /api/me`; a 401 anywhere (`HubApi`'s `onLoggedOut`) brings Login back. Logged in, `AppShell`: Overview, Server and
// Services (Settings and push come next).
package run.orrery

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.launch
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import run.orrery.api.EventStream
import run.orrery.api.HubApi
import run.orrery.api.LoggedOut
import run.orrery.api.Me
import run.orrery.login.LoginScreen
import run.orrery.login.LoginState
import run.orrery.login.LoginViewModel
import run.orrery.overview.OverviewViewModel
import run.orrery.session.KeystoreTokenStore
import java.io.IOException

class MainActivity : ComponentActivity() {
    private var me by mutableStateOf<Me?>(null)
    private lateinit var api: HubApi
    private val login: LoginViewModel by viewModels { viewModelFactory { initializer { LoginViewModel(api::login) } } }
    private val overview: OverviewViewModel by viewModels { viewModelFactory { initializer { OverviewViewModel(api, EventStream(api, http)::events) } } }
    private val http = OkHttpClient()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        api = HubApi("${BuildConfig.HUB_URL}/".toHttpUrl(), http, KeystoreTokenStore(this)) { runOnUiThread { logOut() } }
        setContent {
            MaterialTheme {
                Surface(Modifier.fillMaxSize()) {
                    LaunchedEffect(Unit) {
                        me = try { api.me() } catch (_: LoggedOut) { null } catch (_: IOException) { null }
                    }
                    val state by login.ui.collectAsState()
                    LaunchedEffect(state) {
                        (state as? LoginState.LoggedIn)?.let {
                            me = it.me
                            login.reset()
                        }
                    }
                    val current = me
                    val scope = rememberCoroutineScope()
                    if (current == null) {
                        LoginScreen(state, login::logIn)
                    } else {
                        AppShell(current, overview) {
                            scope.launch {
                                try {
                                    api.logout()
                                } catch (_: IOException) {
                                    // the token is cleared all the same
                                }
                                logOut()
                            }
                        }
                    }
                }
            }
        }
    }

    private fun logOut() {
        me = null
        overview.reset()
    }
}
