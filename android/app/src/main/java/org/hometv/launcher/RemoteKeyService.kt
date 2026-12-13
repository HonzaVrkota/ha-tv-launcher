package org.hometv.launcher

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.provider.Settings
import android.util.Log
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent

/** Remaps remote buttons system-wide; keys not in [KEYS] pass through untouched. */
class RemoteKeyService : AccessibilityService() {
    override fun onKeyEvent(event: KeyEvent): Boolean {
        if (BuildConfig.DEBUG && event.action == KeyEvent.ACTION_DOWN) Log.d("HomeTVKeys", "key=${event.keyCode} ${KeyEvent.keyCodeToString(event.keyCode)}")
        val target = KEYS[event.keyCode] ?: return false
        if (event.action == KeyEvent.ACTION_UP && !event.isCanceled) {
            val intent = if (target == SETTINGS) Intent(Settings.ACTION_SETTINGS) else TvAppLauncher(packageManager).resolve(target)
            if (intent != null) runCatching { startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.onFailure { Log.w("HomeTVKeys", "launch $target failed", it) }
        }
        return true
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) = Unit
    override fun onInterrupt() = Unit

    private companion object {
        const val SETTINGS = "settings"
        // Codes as the KTC remote sends them (read from the HomeTVKeys debug log).
        val KEYS = mapOf(
            KeyEvent.KEYCODE_SETTINGS to SETTINGS,
            KeyEvent.KEYCODE_FOCUS to SETTINGS, // the remote's gear button
            KeyEvent.KEYCODE_FEATURED_APP_1 to "net.cme.voyo.cz.tvapp", // Live TV -> OnePlay
            KeyEvent.KEYCODE_TV_INPUT_COMPONENT_1 to "cz.ceskatelevize.ivysilani.tvapp", // Prime Video -> iVysílání
            KeyEvent.KEYCODE_BUTTON_8 to SpotifyNowPlaying.PACKAGE, // YouTube Music -> Spotify
        )
    }
}
