// The logged-in App: Overview, Services and Settings as tabs at the foot, a server's page over them (Back returns),
// the confirm dialog and the outcome of an action as a snackbar. The live stream is followed only while the App is on
// screen (started): in the background it holds no connection, push does that. Push is synced at each start; after
// the first login Android is asked once for the notification permission (from Android 13), and its answer syncs.
package run.orrery

import android.Manifest
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import run.orrery.api.Me
import run.orrery.overview.OverviewScreen
import run.orrery.overview.OverviewViewModel
import run.orrery.overview.ServerScreen
import run.orrery.overview.ServicesScreen
import run.orrery.push.PushSetup
import run.orrery.settings.SettingsScreen
import run.orrery.settings.SettingsViewModel
import run.orrery.ui.ConfirmDialog

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppShell(me: Me, vm: OverviewViewModel, settings: SettingsViewModel, push: PushSetup, onLogOut: () -> Unit) {
    val ui by vm.ui.collectAsStateWithLifecycle()
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var server by rememberSaveable { mutableStateOf<String?>(null) }
    val snackbar = remember { SnackbarHostState() }
    LaunchedEffect(Unit) { vm.load() }
    val pushState by settings.push.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { settings.sync() }
    LifecycleStartEffect(vm) {
        vm.follow()
        settings.sync()
        onStopOrDispose { vm.stop() }
    }
    LaunchedEffect(Unit) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && push.available && push.enabled && !push.permitted && !push.asked) {
            push.asked = true
            ask.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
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
            )
        },
        bottomBar = {
            if (server == null) NavigationBar {
                NavigationBarItem(selected = tab == 0, onClick = { tab = 0 }, icon = {}, label = { Text("Overview") })
                NavigationBarItem(selected = tab == 1, onClick = { tab = 1 }, icon = {}, label = { Text("Services") })
                NavigationBarItem(selected = tab == 2, onClick = { tab = 2 }, icon = {}, label = { Text("Settings") })
            }
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        val modifier = Modifier.padding(padding)
        val id = server
        when {
            id != null -> ServerScreen(ui.overview?.servers?.firstOrNull { it.id == id }, me, vm::ask, modifier)
            tab == 1 -> ServicesScreen(ui, me, vm::ask, modifier)
            tab == 2 -> SettingsScreen(me, pushState, BuildConfig.HUB_URL, BuildConfig.VERSION_NAME, settings::setEnabled, {
                context.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
            }, onLogOut, modifier)
            else -> OverviewScreen(ui, vm::load, { server = it }, modifier)
        }
    }
    ui.confirm?.let { ConfirmDialog(it, vm::confirm, vm::dismiss) }
}
