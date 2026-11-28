// The Settings screen's push state (`SettingsViewModel`): `sync` (at each start and login, and when Android answers
// the permission) registers this phone when this build has Firebase, the App's switch is on and Android allows
// notifications; the hub's upsert makes doing it again harmless. Off unregisters (`DELETE /api/app/devices`). The
// hub's answer `push: false` is "push is off on the hub"; a refusal shows the hub's words. Everything it needs from
// the phone comes in as `PushDeps`, so tests run it without Firebase or Android.
package run.orrery.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import run.orrery.api.HubApi
import run.orrery.api.HubError
import run.orrery.api.LoggedOut
import java.io.IOException

/** What push needs from the phone (`push/PushSetup.kt` on a real one). */
class PushDeps(
    val available: () -> Boolean,
    val permitted: () -> Boolean,
    val enabled: () -> Boolean,
    val setEnabled: (Boolean) -> Unit,
    val token: suspend () -> String,
    val deviceName: String,
)

sealed interface PushState {
    /** This build has no Firebase (no google-services.json). */
    data object Unavailable : PushState
    data object Off : PushState

    /** Android doesn't allow the App's notifications. */
    data object Blocked : PushState
    data object Working : PushState
    data object On : PushState

    /** The hub has no push section or key: it sends nothing. */
    data object HubOff : PushState
    data class Failed(val message: String) : PushState
}

class SettingsViewModel(private val api: HubApi, private val deps: PushDeps) : ViewModel() {
    private val state = MutableStateFlow<PushState>(PushState.Off)
    val push: StateFlow<PushState> = state.asStateFlow()

    // A session's requests run here, so `reset` drops one still in flight at a logout.
    private var session = newSession()

    private fun newSession() = CoroutineScope(viewModelScope.coroutineContext + SupervisorJob(viewModelScope.coroutineContext[Job]))

    /** At a logout: the next user's push starts from nothing. */
    fun reset() {
        session.cancel()
        session = newSession()
        state.value = PushState.Off
    }

    fun sync() {
        state.value = when {
            !deps.available() -> PushState.Unavailable
            !deps.enabled() -> PushState.Off
            !deps.permitted() -> PushState.Blocked
            else -> PushState.Working.also { register() }
        }
    }

    fun setEnabled(on: Boolean) {
        deps.setEnabled(on)
        if (on) return sync()
        state.value = PushState.Off
        session.launch { attempt { api.removeDevice() } }
    }

    private fun register() {
        session.launch {
            attempt {
                val answer = api.registerDevice(deps.token(), deps.deviceName)
                state.value = if (answer.push) PushState.On else PushState.HubOff
            }
        }
    }

    private suspend fun attempt(block: suspend () -> Unit) {
        try {
            block()
        } catch (_: LoggedOut) {
        } catch (e: HubError) {
            state.value = PushState.Failed(e.message.ifBlank { "The hub refused (HTTP ${e.status})" })
        } catch (_: IOException) {
            state.value = PushState.Failed("Can't reach the hub: check the connection and try again")
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            // FCM's own failure: its words (SERVICE_NOT_AVAILABLE, FIS_AUTH_ERROR, …) say why, and hold no secret.
            state.value = PushState.Failed("Firebase gave no push token: ${e.message ?: e.javaClass.simpleName}")
        }
    }
}
