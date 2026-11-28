// FCM's service (not exported): FCM's token (`onRegistered`, Firebase Messaging 26's; `onNewToken` is deprecated) is
// kept, and registered with the hub when the App is logged in with push on and allowed; a message is shown only while this phone holds a session token (a logout whose request never reached the
// hub leaves the hub's device for a while: its pushes are dropped here). Neither the token nor a message is logged.
package run.orrery.push

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import run.orrery.OrreryApp

class OrreryMessagingService : FirebaseMessagingService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onRegistered(token: String) = tokenFrom(token)

    // Deprecated in Firebase Messaging 26 for `onRegistered`, but kept until a rotated token is known to come there
    // too: a missed one would silence the phone. Both go to the same place.
    @Deprecated("Firebase Messaging 26: onRegistered")
    @Suppress("OVERRIDE_DEPRECATION")
    override fun onNewToken(token: String) = tokenFrom(token)

    private fun tokenFrom(token: String) {
        val app = application as OrreryApp
        app.push.received(token)
        if (app.tokens.get() == null || !app.push.enabled || !app.push.permitted) return
        scope.launch {
            try {
                app.api.registerDevice(token, app.push.deviceName)
            } catch (_: Exception) {
                // the App registers again at its next start
            }
        }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val app = application as OrreryApp
        if (app.tokens.get() == null) return
        noteOf(message.data)?.let { Notifications.show(this, it) }
    }
}
