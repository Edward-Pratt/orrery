// The question an action asks first (`Confirm`): its title, what it will do, the action's button and Cancel.
package run.orrery.ui

import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import run.orrery.overview.Confirm

@Composable
fun ConfirmDialog(confirm: Confirm, onConfirm: () -> Unit, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(confirm.title) },
        text = { Text(confirm.text) },
        confirmButton = { TextButton(onClick = onConfirm) { Text(confirm.button) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
