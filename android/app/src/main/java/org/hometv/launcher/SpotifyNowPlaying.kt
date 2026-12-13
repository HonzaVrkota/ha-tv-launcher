package org.hometv.launcher

import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.service.notification.NotificationListenerService

/** Empty listener: its enabled state is the system token that permits reading media sessions. */
class SpotifyListener : NotificationListenerService()

/** Reads and controls Spotify's media session on this TV. No network, account or Spotify API. */
class SpotifyNowPlaying(private val context: Context, private val onChange: (State?) -> Unit) {
    data class State(val title: String, val artist: String, val art: Bitmap?, val playing: Boolean, val positionMs: Long, val positionAt: Long, val speed: Float, val durationMs: Long) {
        fun position(nowElapsed: Long = SystemClock.elapsedRealtime()): Long {
            val moved = if (playing) ((nowElapsed - positionAt) * speed).toLong() else 0L
            return (positionMs + moved).coerceIn(0L, if (durationMs > 0) durationMs else Long.MAX_VALUE)
        }
    }

    private val ui = Handler(Looper.getMainLooper())
    private val manager = context.getSystemService(MediaSessionManager::class.java)
    private val listener = ComponentName(context, SpotifyListener::class.java)
    private var controller: MediaController? = null
    private var art: Pair<String, Bitmap?>? = null
    private var started = false
    private val sessions = MediaSessionManager.OnActiveSessionsChangedListener { attach(it) }
    private val callback = object : MediaController.Callback() {
        override fun onMetadataChanged(metadata: MediaMetadata?) = publish()
        override fun onPlaybackStateChanged(state: PlaybackState?) = publish()
        override fun onSessionDestroyed() = attach(null)
    }

    /** False when the listener has not been allowed; the widget then simply stays hidden. */
    fun start(): Boolean {
        if (started) return true
        return try {
            manager.addOnActiveSessionsChangedListener(sessions, listener, ui)
            started = true
            attach(manager.getActiveSessions(listener))
            true
        } catch (_: SecurityException) { onChange(null); false }
    }

    fun stop() {
        if (started) runCatching { manager.removeOnActiveSessionsChangedListener(sessions) }
        started = false
        controller?.unregisterCallback(callback); controller = null
    }

    fun previous() { controller?.transportControls?.skipToPrevious() }
    fun next() { controller?.transportControls?.skipToNext() }
    fun toggle() {
        val c = controller ?: return
        if (c.playbackState?.state == PlaybackState.STATE_PLAYING) c.transportControls.pause() else c.transportControls.play()
    }

    private fun attach(active: List<MediaController>?) {
        val next = active?.firstOrNull { it.packageName == PACKAGE }
        if (next?.sessionToken != controller?.sessionToken) {
            controller?.unregisterCallback(callback)
            controller = next
            next?.registerCallback(callback, ui)
        }
        publish()
    }

    private fun publish() {
        val c = controller
        val metadata = c?.metadata; val playback = c?.playbackState
        val title = metadata?.getString(MediaMetadata.METADATA_KEY_TITLE).orEmpty().take(300)
        if (c == null || metadata == null || title.isBlank() || playback == null ||
            playback.state in listOf(PlaybackState.STATE_NONE, PlaybackState.STATE_STOPPED, PlaybackState.STATE_ERROR)) { onChange(null); return }
        val artist = (metadata.getString(MediaMetadata.METADATA_KEY_ARTIST) ?: metadata.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)).orEmpty().take(300)
        onChange(State(title, artist, artFor(metadata, "$title|$artist"), playback.state == PlaybackState.STATE_PLAYING,
            playback.position, playback.lastPositionUpdateTime, playback.playbackSpeed.takeIf { it > 0f } ?: 1f,
            metadata.getLong(MediaMetadata.METADATA_KEY_DURATION)))
    }

    /** Scaled once per track: the session bitmap can be full resolution. */
    private fun artFor(metadata: MediaMetadata, key: String): Bitmap? {
        art?.takeIf { it.first == key }?.let { return it.second }
        val source = metadata.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART) ?: metadata.getBitmap(MediaMetadata.METADATA_KEY_ART)
        val scaled = source?.takeIf { it.width > 0 && it.height > 0 }?.let { Bitmap.createScaledBitmap(it, 240, (240 * it.height / it.width).coerceIn(1, 480), true) }
        art = key to scaled
        return scaled
    }

    companion object { const val PACKAGE = "com.spotify.tv.android" }
}
