// Numbers as the App shows them: a countdown ("4 min 12 s"), a share as a percentage, bytes in GB; and `rememberNow`,
// a clock that ticks each second for a countdown on screen.
package run.orrery.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import kotlinx.coroutines.delay
import java.util.Locale

fun countdown(ms: Long): String {
    val s = (ms.coerceAtLeast(0) + 999) / 1000
    return if (s >= 60) "${s / 60} min ${s % 60} s" else "$s s"
}

fun percent(share: Double): String = String.format(Locale.ROOT, "%.0f%%", share * 100)

fun gigabytes(bytes: Long): String = String.format(Locale.ROOT, "%.1f GB", bytes / 1_073_741_824.0)

@Composable
fun rememberNow(): Long {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(1_000)
            now = System.currentTimeMillis()
        }
    }
    return now
}
