// Settings: who is logged in, notifications for this phone (a switch, and a line for each state: blocked by Android
// with a button to its settings, off on the hub, not in this build, the hub's refusal), the hub's address, the App's
// version, and Log out.
package run.orrery.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import run.orrery.api.Me

@Composable
fun SettingsScreen(
    me: Me,
    push: PushState,
    hub: String,
    version: String,
    onPush: (Boolean) -> Unit,
    onAndroidSettings: () -> Unit,
    onLogOut: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Text("Logged in as ${me.username}", style = MaterialTheme.typography.titleMedium)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("Notifications on this phone", style = MaterialTheme.typography.bodyLarge)
            Switch(
                checked = push != PushState.Off && push != PushState.Unavailable,
                onCheckedChange = onPush,
                enabled = push != PushState.Unavailable && push != PushState.Working,
            )
        }
        val line = when (push) {
            PushState.Unavailable -> "This build of the App has no push."
            PushState.Off -> "Off: this phone gets no alerts."
            PushState.Blocked -> "Notifications are blocked."
            PushState.Working -> "Registering this phone"
            PushState.On -> "On: problems ring, recoveries come silently."
            PushState.HubOff -> "Push is off on the hub."
            is PushState.Failed -> push.message
        }
        Text(line, style = MaterialTheme.typography.bodyMedium)
        if (push == PushState.Blocked) OutlinedButton(onClick = onAndroidSettings) { Text("Open Android's settings") }
        Text("Hub $hub", style = MaterialTheme.typography.bodySmall)
        Text("App $version", style = MaterialTheme.typography.bodySmall)
        Button(onClick = onLogOut) { Text("Log out") }
    }
}
