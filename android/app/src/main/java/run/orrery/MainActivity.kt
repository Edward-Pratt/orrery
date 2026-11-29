// The App's one Activity, over `OrreryApp`'s client. At start: no kept token is Login; a kept one is tried with
// `GET /api/me` (a hub out of reach keeps it and says so, with Retry, instead of asking for the password again).
// Logged in, `AppShell`: Overview, Server, Services and Settings. A 401 anywhere (`OrreryApp.loggedOut`) or Log out
// brings Login back and forgets what the screens held.
package run.orrery

import run.orrery.ui.theme.ArmilTheme
import run.orrery.ui.theme.OrreryType
import run.orrery.ui.ActionButton
import android.os.Bundle
import android.graphics.Color
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch
import run.orrery.api.LoggedOut
import run.orrery.api.Me
import run.orrery.login.LoginScreen
import run.orrery.login.LoginState
import run.orrery.login.LoginViewModel
import run.orrery.overview.OverviewViewModel
import run.orrery.settings.PushDeps
import run.orrery.settings.SettingsViewModel
import java.io.IOException

/** Where the App is: finding out, at Login, logged in, or holding a token the hub can't be asked about. */
private sealed interface Start {
    data object Checking : Start
    data object Login : Start
    data object Offline : Start
    data class In(val me: Me) : Start
}

class MainActivity : ComponentActivity() {
    private val app get() = application as OrreryApp
    private var start by mutableStateOf<Start>(Start.Checking)
    private val login: LoginViewModel by viewModels { viewModelFactory { initializer { LoginViewModel(app.api::login) } } }
    private val overview: OverviewViewModel by viewModels { viewModelFactory { initializer { OverviewViewModel(app.api, app.events::events) } } }
    private val settings: SettingsViewModel by viewModels {
        viewModelFactory {
            initializer {
                val push = app.push
                SettingsViewModel(app.api, PushDeps({ push.available }, { push.permitted }, { push.enabled }, { push.enabled = it }, push::token, push.deviceName))
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Dark is home (Armil): light bar icons on the ground, whatever the phone's own theme.
        enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
        setContent {
            ArmilTheme(type = OrreryType) {
                Surface(Modifier.fillMaxSize()) {
                    val scope = rememberCoroutineScope()
                    LaunchedEffect(Unit) { check() }
                    LaunchedEffect(Unit) { app.loggedOut.drop(1).collect { forget() } }
                    val state by login.ui.collectAsState()
                    LaunchedEffect(state) {
                        (state as? LoginState.LoggedIn)?.let {
                            start = Start.In(it.me)
                            login.reset()
                        }
                    }
                    when (val s = start) {
                        Start.Checking -> Unit
                        Start.Login -> LoginScreen(state, login::logIn)
                        Start.Offline -> Offline(onRetry = { scope.launch { check() } }, onLogOut = { scope.launch { logOut() } })
                        is Start.In -> AppShell(s.me, overview, settings, app.push) { scope.launch { logOut() } }
                    }
                }
            }
        }
    }

    private suspend fun check() {
        start = Start.Checking
        if (app.tokens.get() == null) {
            start = Start.Login
            return
        }
        start = try {
            Start.In(app.api.me())
        } catch (_: LoggedOut) {
            Start.Login
        } catch (_: IOException) {
            Start.Offline
        }
    }

    private suspend fun logOut() {
        try {
            app.api.logout()
        } catch (_: IOException) {
            // the token is cleared all the same; the hub's session ends at its expiry
        }
        forget()
    }

    private fun forget() {
        start = Start.Login
        overview.reset()
        settings.reset()
    }
}

@Composable
private fun Offline(onRetry: () -> Unit, onLogOut: () -> Unit) {
    Column(Modifier.fillMaxSize().safeDrawingPadding().padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically), horizontalAlignment = Alignment.CenterHorizontally) {
        Text("Can't reach the hub", style = MaterialTheme.typography.titleMedium)
        Text("You are still logged in: check the connection and try again.", style = MaterialTheme.typography.bodyMedium)
        ActionButton(onClick = onRetry) { Text("Try again") }
        TextButton(onClick = onLogOut) { Text("Log out") }
    }
}

