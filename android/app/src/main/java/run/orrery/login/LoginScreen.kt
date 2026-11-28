// The Login screen: the mark's name, username and password, "Log in", and the hub's refusal under the button. The
// password lives only in this screen's `remember` (not saved state) and is cleared once sent.
package run.orrery.login

import run.orrery.ui.ActionButton
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.clearText
import androidx.compose.material3.OutlinedSecureTextField
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun LoginScreen(state: LoginState, onLogIn: (String, String) -> Unit) {
    var username by rememberSaveable { mutableStateOf("") }
    val password = remember { TextFieldState() } // not rememberTextFieldState: that one is saved state
    val busy = state == LoginState.Busy
    Column(
        Modifier.fillMaxSize().safeDrawingPadding().padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("orrery", style = MaterialTheme.typography.headlineMedium)
        OutlinedTextField(
            username,
            { username = it },
            Modifier.fillMaxWidth(),
            label = { Text("Username") },
            singleLine = true,
            enabled = !busy,
        )
        OutlinedSecureTextField(password, Modifier.fillMaxWidth(), label = { Text("Password") }, enabled = !busy)
        ActionButton(
            onClick = {
                onLogIn(username, password.text.toString())
                password.clearText()
            },
            Modifier.fillMaxWidth(),
            enabled = !busy && username.isNotBlank() && password.text.isNotEmpty(),
        ) { Text(if (busy) "Logging in" else "Log in") }
        if (state is LoginState.Failed) Text(state.message, color = MaterialTheme.colorScheme.error)
    }
}
