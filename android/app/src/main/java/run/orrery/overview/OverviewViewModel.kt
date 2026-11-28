// The Overview, Server and Services screens' state (`OverviewViewModel`), shared by the three: `load` asks for the
// integrations, then each list only with its integration on (servers with minecraft or agents, services with systemd,
// checks with checks, Hosts with host or agents); `follow` applies the live stream while a screen is open (`stop` ends
// it), fetching the cards again when an event says only the hub knows the change. Actions: Restart (a 5-minute
// countdown, the dashboard's) and a service's Stop and Restart ask first (`Confirm`, naming the server and how many
// players are on); Start, Cancel restart and Back up now run at once. A refusal is the hub's own words in `message`,
// a network failure says so; a 401 is the client's (`HubApi`: back to Login). Pure Kotlin but the ViewModel base.
package run.orrery.overview

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import run.orrery.api.FeedEvent
import run.orrery.api.HubApi
import run.orrery.api.HubError
import run.orrery.api.LoggedOut
import run.orrery.api.ServerCard
import java.io.IOException

/** The countdown a Restart starts, in minutes: the dashboard's. */
const val RESTART_MINUTES = 5

sealed interface Action {
    data class Restart(val server: ServerCard) : Action
    data class CancelRestart(val server: ServerCard) : Action
    data class Backup(val server: ServerCard) : Action

    /** `verb` start, stop or restart on service `id`, shown as `name`, its server's `players` online. */
    data class Service(val id: String, val name: String, val verb: String, val players: Int) : Action
}

/** A question before an action: its title, what it will do, and the button that does it. */
data class Confirm(val action: Action, val title: String, val text: String, val button: String)

data class OverviewUi(
    val loading: Boolean = true,
    val overview: Overview? = null,
    val error: String? = null,
    val confirm: Confirm? = null,
    val message: String? = null,
)

class OverviewViewModel(private val api: HubApi, private val events: () -> Flow<FeedEvent>) : ViewModel() {
    private val state = MutableStateFlow(OverviewUi())
    val ui: StateFlow<OverviewUi> = state.asStateFlow()
    // Every job of this session (loads, the stream, refetches, actions) runs here, so `reset` cancels them all: one
    // still in flight at a logout can't write the old user's data back.
    private var session = newSession()
    private var following: Job? = null
    private var refetching: Job? = null

    private fun newSession() = CoroutineScope(viewModelScope.coroutineContext + SupervisorJob(viewModelScope.coroutineContext[Job]))

    fun load() {
        session.launch {
            state.update { it.copy(loading = true, error = null) }
            failing({ e -> state.update { it.copy(loading = false, error = e) } }) {
                val on = api.integrations()
                val overview = Overview(
                    integrations = on,
                    servers = if (on.minecraft || on.agents) api.servers() else emptyList(),
                    services = if (on.systemd) api.services() else emptyList(),
                    checks = if (on.checks) api.checks() else emptyList(),
                    hosts = if (on.host || on.agents) api.hosts() else emptyList(),
                )
                state.update { it.copy(loading = false, overview = overview) }
            }
            state.update { it.copy(loading = false) } // a 401 too: Login takes over, nothing is loading
        }
    }

    /** Follows the live stream until `stop`; a screen calls it while it is open. */
    fun follow() {
        if (following?.isActive == true) return
        following = session.launch {
            events().collect { e ->
                val now = state.value.overview ?: return@collect
                when (val change = now.apply(e)) {
                    is Change.Updated -> state.update { it.copy(overview = change.overview) }
                    Change.Refetch -> refetch()
                    Change.Same -> Unit
                }
            }
        }
    }

    fun stop() {
        following?.cancel()
        following = null
    }

    /** Forgets everything, at a logout: the next user starts from nothing. */
    fun reset() {
        session.cancel()
        session = newSession()
        following = null
        refetching = null
        state.value = OverviewUi()
    }

    private fun refetch() {
        refetching?.cancel()
        refetching = session.launch {
            failing({}) {
                val servers = api.servers()
                state.update { s -> s.copy(overview = s.overview?.copy(servers = servers)) }
            }
        }
    }

    fun ask(action: Action) {
        val confirm = confirmOf(action)
        if (confirm == null) run(action) else state.update { it.copy(confirm = confirm) }
    }

    fun confirm() {
        val action = state.value.confirm?.action ?: return
        state.update { it.copy(confirm = null) }
        run(action)
    }

    fun dismiss() = state.update { it.copy(confirm = null) }

    fun messageShown() = state.update { it.copy(message = null) }

    private fun run(action: Action) {
        session.launch {
            failing({ e -> state.update { it.copy(message = e) } }) {
                val done = when (action) {
                    is Action.Restart -> api.restart(action.server.id, RESTART_MINUTES).let { "${action.server.name} restarts in $RESTART_MINUTES minutes" }
                    is Action.CancelRestart -> api.cancelRestart(action.server.id).let { "${action.server.name}'s restart is cancelled" }
                    is Action.Backup -> api.backup(action.server.id).let { "${action.server.name}: backup started" }
                    is Action.Service -> api.serviceAction(action.id, action.verb).let { a ->
                        if (a.at != null) "${action.name} ${action.verb}s at the end of the countdown" else "${action.name}: ${ING.getValue(action.verb)}"
                    }
                }
                state.update { it.copy(message = done) }
                refetch()
            }
        }
    }

    /** Runs `block`, turning a refusal or a network failure into words for `onError`; a 401 is the client's. */
    private suspend fun failing(onError: (String) -> Unit, block: suspend () -> Unit) {
        try {
            block()
        } catch (_: LoggedOut) {
        } catch (e: HubError) {
            onError(e.message.ifBlank { "The hub refused (HTTP ${e.status})" })
        } catch (_: IOException) {
            onError("Can't reach the hub: check the connection and try again")
        }
    }
}

private val ING = mapOf("start" to "starting", "stop" to "stopping", "restart" to "restarting")

private fun players(n: Int) = when (n) {
    0 -> "Nobody is on."
    1 -> "1 player is on."
    else -> "$n players are on."
}

/** The question an action asks first, or null for one that runs at once. */
fun confirmOf(action: Action): Confirm? = when (action) {
    is Action.Restart -> Confirm(
        action,
        "Restart ${action.server.name}?",
        "${players(action.server.players.size)} It counts down $RESTART_MINUTES minutes in game, then restarts.",
        "Restart",
    )
    is Action.Service -> if (action.verb == "start") null else Confirm(
        action,
        "${action.verb.replaceFirstChar { it.uppercase() }} ${action.name}?",
        if (action.players > 0) "${players(action.players)} The hub counts down in game first." else players(0),
        action.verb.replaceFirstChar { it.uppercase() },
    )
    is Action.CancelRestart, is Action.Backup -> null
}
