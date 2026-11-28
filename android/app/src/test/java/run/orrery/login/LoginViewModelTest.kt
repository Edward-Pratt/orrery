// `LoginViewModel` with a fake login: busy while it runs, logged in after, the hub's refusal or a network failure in
// words, and back to idle on `reset`.
package run.orrery.login

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import run.orrery.api.HubError
import run.orrery.api.Me
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class LoginViewModelTest {
    private val main = StandardTestDispatcher()
    private val alex = Me("u1", "alex", true, emptyList())

    @Before fun setUp() = Dispatchers.setMain(main)

    @After fun tearDown() = Dispatchers.resetMain()

    @Test fun aLoginGoesBusyThenLoggedIn() = runTest(main) {
        var asked: Pair<String, String>? = null
        val vm = LoginViewModel { u, p -> asked = u to p; alex }
        vm.logIn("  alex ", "secret")
        assertEquals(LoginState.Busy, vm.ui.value)
        advanceUntilIdle()
        assertEquals(LoginState.LoggedIn(alex), vm.ui.value)
        assertEquals("alex" to "secret", asked)
        vm.reset()
        assertEquals(LoginState.Idle, vm.ui.value)
    }

    @Test fun aRefusalIsTheHubsWordsAndANetworkFailureSaysSo() = runTest(main) {
        val refused = LoginViewModel { _, _ -> throw HubError(401, "Wrong username or password") }
        refused.logIn("alex", "nope")
        advanceUntilIdle()
        assertEquals(LoginState.Failed("Wrong username or password"), refused.ui.value)
        val offline = LoginViewModel { _, _ -> throw IOException("no route") }
        offline.logIn("alex", "secret")
        advanceUntilIdle()
        assertEquals(LoginState.Failed("Can't reach the hub: check the connection and try again"), offline.ui.value)
    }
}
