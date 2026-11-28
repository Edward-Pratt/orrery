// The Login screen's state (`LoginViewModel`): idle, logging in, or the hub's refusal in its own words (the one 401
// text, or a 429 with how long to wait); a network failure says so plainly. `login` is the client's (`HubApi.login`),
// passed in, so tests drive it with a fake. The password is never held here: the screen passes it in and forgets it.
package run.orrery.login

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import run.orrery.api.HubError
import run.orrery.api.Me
import java.io.IOException

sealed interface LoginState {
    data object Idle : LoginState
    data object Busy : LoginState
    data class Failed(val message: String) : LoginState
    data class LoggedIn(val me: Me) : LoginState
}

class LoginViewModel(private val login: suspend (String, String) -> Me) : ViewModel() {
    private val state = MutableStateFlow<LoginState>(LoginState.Idle)
    val ui: StateFlow<LoginState> = state.asStateFlow()

    /** Back to idle once the App has taken the login, so the next one (after a logout) is seen as new. */
    fun reset() {
        state.value = LoginState.Idle
    }

    fun logIn(username: String, password: String) {
        if (state.value == LoginState.Busy) return
        state.value = LoginState.Busy
        viewModelScope.launch {
            state.value = try {
                LoginState.LoggedIn(login(username.trim(), password))
            } catch (e: HubError) {
                LoginState.Failed(e.message.ifBlank { "The hub refused the login (HTTP ${e.status})" })
            } catch (_: IOException) {
                LoginState.Failed("Can't reach the hub: check the connection and try again")
            }
        }
    }
}
