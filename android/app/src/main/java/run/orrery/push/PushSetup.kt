// What push needs from the phone (`PushSetup`): whether this build has Firebase (`available`: false without
// google-services.json, app/build.gradle.kts), whether notifications are on for this phone (`enabled`, the App's own
// switch, on by default) and allowed by Android (`permitted`: POST_NOTIFICATIONS from Android 13), whether the App
// asked for that already, the FCM token, and the name the hub shows for this phone (its model, at most 64). The token
// comes as Firebase Messaging 26 gives it: `register()` asks, and the service's `onRegistered` hands it to `received`
// (`getToken` and `onNewToken` are deprecated); the last one is kept in this phone's private preferences.
package run.orrery.push

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.edit
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeout
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

class PushSetup(private val context: Context) {
    private val prefs = context.getSharedPreferences("push", Context.MODE_PRIVATE)

    val available: Boolean get() = FirebaseApp.getApps(context).isNotEmpty()

    var enabled: Boolean
        get() = prefs.getBoolean("enabled", true)
        set(on) = prefs.edit { putBoolean("enabled", on) }

    /** Whether the App has asked Android for the notification permission once already. */
    var asked: Boolean
        get() = prefs.getBoolean("asked", false)
        set(on) = prefs.edit { putBoolean("asked", on) }

    val permitted: Boolean
        get() = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    val deviceName: String = "${Build.MANUFACTURER} ${Build.MODEL}".replace(Regex("\\p{Cntrl}"), "").trim().take(64).ifBlank { "Android phone" }

    private val latest = MutableStateFlow(prefs.getString("token", null))

    /** The service's `onRegistered`: FCM's token for this phone, new or the same. */
    fun received(token: String) {
        prefs.edit { putString("token", token) }
        latest.value = token
    }

    /** Asks FCM to register this phone, and waits (at most 30 s) for its token, the kept one if FCM has given one. */
    suspend fun token(): String {
        suspendCancellableCoroutine { done ->
            FirebaseMessaging.getInstance().register().addOnCompleteListener { task ->
                if (task.isSuccessful) done.resume(Unit) else done.resumeWithException(task.exception ?: IllegalStateException("FCM refused the registration"))
            }
        }
        return withTimeout(30_000) { latest.filterNotNull().first() }
    }
}
