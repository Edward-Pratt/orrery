// What push needs from the phone (`PushSetup`): whether this build has Firebase (`available`: false without
// google-services.json, app/build.gradle.kts), whether notifications are on for this phone (`enabled`, the App's own
// switch, on by default) and allowed by Android (`permitted`: POST_NOTIFICATIONS from Android 13), whether the App
// asked for that already, the FCM token (`getToken`; why the deprecated one, at `token`), and the name the hub shows
// for this phone (its model, at most 64).
package run.orrery.push

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.edit
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.suspendCancellableCoroutine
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

    /** The service's `onNewToken`: FCM's token for this phone changed (the next registration sends it). */
    fun received(token: String) {
        prefs.edit { putString("token", token) }
    }

    /** FCM's token for this phone. */
    // getToken is deprecated in Firebase Messaging 26 for register()/onRegistered, but register() refuses unless the
    // App opts in to its new installation-id registration (a manifest flag), and the tokens that gives are not yet
    // known to work with the hub's HTTP v1 sends: the long-standing token stays until that is tried on a phone.
    @Suppress("DEPRECATION")
    suspend fun token(): String = suspendCancellableCoroutine { done ->
        FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
            if (task.isSuccessful && task.result != null) done.resume(task.result) else done.resumeWithException(task.exception ?: IllegalStateException("FCM gave no token"))
        }
    }
}
