// The logged-in App: Overview and Services as tabs at the foot, a server's page over them (Back returns), the
// confirm dialog and the outcome of an action as a snackbar. The live stream is followed only while the App is on
// screen (started): in the background it holds no connection. Log out sits in the top bar until Settings comes.
package run.orrery

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import run.orrery.api.Me
import run.orrery.overview.OverviewScreen
import run.orrery.overview.OverviewViewModel
import run.orrery.overview.ServerScreen
import run.orrery.overview.ServicesScreen
import run.orrery.ui.ConfirmDialog

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppShell(me: Me, vm: OverviewViewModel, onLogOut: () -> Unit) {
    val ui by vm.ui.collectAsStateWithLifecycle()
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var server by rememberSaveable { mutableStateOf<String?>(null) }
    val snackbar = remember { SnackbarHostState() }
    LaunchedEffect(Unit) { vm.load() }
    LifecycleStartEffect(vm) {
        vm.follow()
        onStopOrDispose { vm.stop() }
    }
    LaunchedEffect(ui.message) {
        ui.message?.let {
            snackbar.showSnackbar(it)
            vm.messageShown()
        }
    }
    BackHandler(enabled = server != null) { server = null }
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(server?.let { id -> ui.overview?.servers?.firstOrNull { it.id == id }?.name } ?: "orrery") },
                navigationIcon = { if (server != null) TextButton(onClick = { server = null }) { Text("Back") } },
                actions = { TextButton(onClick = onLogOut) { Text("Log out") } },
            )
        },
        bottomBar = {
            if (server == null) NavigationBar {
                NavigationBarItem(selected = tab == 0, onClick = { tab = 0 }, icon = {}, label = { Text("Overview") })
                NavigationBarItem(selected = tab == 1, onClick = { tab = 1 }, icon = {}, label = { Text("Services") })
            }
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        val modifier = Modifier.padding(padding)
        val id = server
        when {
            id != null -> ServerScreen(ui.overview?.servers?.firstOrNull { it.id == id }, me, vm::ask, modifier)
            tab == 1 -> ServicesScreen(ui, me, vm::ask, modifier)
            else -> OverviewScreen(ui, vm::load, { server = it }, modifier)
        }
    }
    ui.confirm?.let { ConfirmDialog(it, vm::confirm, vm::dismiss) }
}
