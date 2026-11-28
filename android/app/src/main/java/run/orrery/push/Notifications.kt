// A push as a notification. `noteOf` reads the hub's data message (`kind`, `tag`, `title`, `body`, hub/src/push/
// select.ts) and is pure; `Notifications.show` posts it on one of two channels, Problems (with sound) for a `problem`
// and Recoveries (silent) for anything else, an unknown kind included, under the push's `tag`, so a recovery replaces
// its problem in the shade. Tapping opens the App. Nothing is shown without the notification permission.
package run.orrery.push

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import run.orrery.MainActivity
import run.orrery.R

/** A push to show: on the Problems channel when `problem`, under `tag`. */
data class Note(val problem: Boolean, val tag: String, val title: String, val body: String)

/** The hub's data message as a `Note`; null when it has no title or tag (nothing to show). */
fun noteOf(data: Map<String, String>): Note? {
    val title = data["title"]?.take(100)?.takeIf { it.isNotBlank() } ?: return null
    val tag = data["tag"]?.take(200)?.takeIf { it.isNotBlank() } ?: return null
    return Note(data["kind"] == "problem", tag, title, data["body"].orEmpty().take(200))
}

object Notifications {
    private const val PROBLEMS = "problems"
    private const val RECOVERIES = "recoveries"

    fun channels(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(PROBLEMS, "Problems", NotificationManager.IMPORTANCE_HIGH))
        manager.createNotificationChannel(
            NotificationChannel(RECOVERIES, "Recoveries", NotificationManager.IMPORTANCE_LOW).apply { setSound(null, null) },
        )
    }

    fun show(context: Context, note: Note) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        channels(context)
        val open = PendingIntent.getActivity(
            context,
            0,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val n = NotificationCompat.Builder(context, if (note.problem) PROBLEMS else RECOVERIES)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(note.title)
            .setContentText(note.body)
            .setContentIntent(open)
            .setAutoCancel(true)
            .setPriority(if (note.problem) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_LOW)
            .build()
        try {
            NotificationManagerCompat.from(context).notify(note.tag, 0, n)
        } catch (_: SecurityException) {
            // the permission went between the check and the post
        }
    }
}
