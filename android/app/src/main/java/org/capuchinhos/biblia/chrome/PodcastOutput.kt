package org.capuchinhos.biblia.chrome

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.MediaRouter2
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext

/** Where the audio goes when the system can't name it. */
internal const val THIS_PHONE = "Este telefone"

/** The system's own name for the output, or this phone's. */
internal fun outputDeviceName(name: CharSequence?): String = name?.toString()?.takeIf { it.isNotBlank() } ?: THIS_PHONE

/** How far along the pill's bottom line is: 0 while the length is unknown. */
internal fun podcastProgress(elapsed: Double, length: Double): Float =
    if (length > 0) (elapsed / length).toFloat().coerceIn(0f, 1f) else 0f

/** The output's name on 30+, kept current as devices come and go; null below 30, where the chip hides. */
@Composable
internal fun rememberOutputDeviceName(): State<String?> {
    val context = LocalContext.current
    val name = remember { mutableStateOf(currentOutputName(context)) }
    DisposableEffect(context) {
        val audio = context.getSystemService(AudioManager::class.java)
        val callback = object : AudioDeviceCallback() {
            override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>?) { name.value = currentOutputName(context) }
            override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>?) { name.value = currentOutputName(context) }
        }
        name.value = currentOutputName(context)
        audio?.registerAudioDeviceCallback(callback, null)
        // A switch between outputs already connected (the switcher's own choice) adds or removes none.
        val stopRoutes = if (Build.VERSION.SDK_INT >= 30) watchRoutes(context) { name.value = currentOutputName(context) } else null
        onDispose {
            audio?.unregisterAudioDeviceCallback(callback)
            stopRoutes?.invoke()
        }
    }
    return name
}

/** Calls [changed] as the system's output route changes; the result stops it. */
@RequiresApi(30)
private fun watchRoutes(context: Context, changed: () -> Unit): () -> Unit {
    val router = MediaRouter2.getInstance(context)
    val callback = object : MediaRouter2.ControllerCallback() {
        override fun onControllerUpdated(controller: MediaRouter2.RoutingController) = changed()
    }
    router.registerControllerCallback(context.mainExecutor, callback)
    return { router.unregisterControllerCallback(callback) }
}

private fun currentOutputName(context: Context): String? =
    if (Build.VERSION.SDK_INT >= 30) {
        outputDeviceName(runCatching { MediaRouter2.getInstance(context).systemController.selectedRoutes.firstOrNull()?.name }.getOrNull())
    } else {
        null
    }

/** The system's output switcher: 34+ asks MediaRouter2, 30–33 the Settings media panel. */
internal fun showOutputSwitcher(context: Context) {
    if (Build.VERSION.SDK_INT >= 34) {
        MediaRouter2.getInstance(context).showSystemOutputSwitcher()
    } else if (Build.VERSION.SDK_INT >= 30) {
        try {
            context.startActivity(
                Intent("com.android.settings.panel.action.MEDIA_OUTPUT")
                    .putExtra("com.android.settings.panel.extra.PACKAGE_NAME", context.packageName)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        } catch (_: ActivityNotFoundException) {
        }
    }
}
