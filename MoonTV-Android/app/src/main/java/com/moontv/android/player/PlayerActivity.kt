package com.moontv.android.player

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.KeyEvent
import android.view.View
import android.widget.Button
import android.widget.ProgressBar
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import com.moontv.android.R
import com.moontv.android.bridge.NativePlayRequest
import com.moontv.android.bridge.PlaybackProgress
import com.moontv.android.bridge.ProgressBus
import com.moontv.android.tv.EpisodePlaylist
import com.moontv.android.tv.SeekPolicy

/**
 * Native HLS/MP4 player (Media3 ExoPlayer) opened from the web play page.
 *
 * Remote: ←/→ seek 10 s (hold to speed up), OK play/pause, ↑/↓ show the
 * controls (previous/next episode buttons), BACK hides the controls or exits.
 * Progress goes back to the web page every 10 s and on exit, where it is
 * saved with the normal play-record logic.
 */
@UnstableApi
class PlayerActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "MoonTV-Player"
        const val EXTRA_REQUEST_JSON = "request_json"
        private const val PROGRESS_INTERVAL_MS = 10_000L
        private const val HUD_HIDE_MS = 3_500L
        private const val HUD_REFRESH_MS = 500L
        private const val SEEK_COMMIT_MS = 600L

        fun intent(context: Context, requestJson: String): Intent =
            Intent(context, PlayerActivity::class.java)
                .putExtra(EXTRA_REQUEST_JSON, requestJson)
    }

    private lateinit var request: NativePlayRequest
    private lateinit var playlist: EpisodePlaylist
    private lateinit var player: ExoPlayer
    private lateinit var playerView: PlayerView
    private lateinit var hud: View
    private lateinit var hudTitle: TextView
    private lateinit var hudState: TextView
    private lateinit var hudTime: TextView
    private lateinit var hudProgress: ProgressBar
    private lateinit var errorPanel: View
    private lateinit var errorMessage: TextView

    private val handler = Handler(Looper.getMainLooper())
    private var currentEpisode = 0
    private var resumeChecked = false
    private var exitReported = false
    /** Last playback error shown; leaving while it is shown reports "error". */
    private var lastError: String? = null
    /** Target of a D-pad seek that has not been applied yet. */
    private var pendingSeekMs: Long? = null

    private val progressTicker = object : Runnable {
        override fun run() {
            if (player.isPlaying) report("tick")
            handler.postDelayed(this, PROGRESS_INTERVAL_MS)
        }
    }
    private val hudRefresher = object : Runnable {
        override fun run() {
            updateHud()
            if (hud.visibility == View.VISIBLE) handler.postDelayed(this, HUD_REFRESH_MS)
        }
    }
    private val hudHider = Runnable { hud.visibility = View.GONE }
    private val seekCommitter = Runnable { commitSeek() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val parsed = NativePlayRequest.parse(intent.getStringExtra(EXTRA_REQUEST_JSON))
        if (parsed == null) {
            Log.w(TAG, "Invalid play request")
            android.widget.Toast.makeText(this, R.string.player_bad_request, android.widget.Toast.LENGTH_LONG).show()
            finish()
            return
        }
        request = parsed
        playlist = EpisodePlaylist(request.episodes)
        currentEpisode = request.episodeIndex

        setContentView(R.layout.activity_player)
        playerView = findViewById(R.id.player_view)
        hud = findViewById(R.id.hud)
        hudTitle = findViewById(R.id.hud_title)
        hudState = findViewById(R.id.hud_state)
        hudTime = findViewById(R.id.hud_time)
        hudProgress = findViewById(R.id.hud_progress)
        errorPanel = findViewById(R.id.error_panel)
        errorMessage = findViewById(R.id.error_message)
        findViewById<Button>(R.id.error_back).setOnClickListener { finishPlayback("exit") }
        findViewById<Button>(R.id.error_retry).setOnClickListener { retry() }

        player = buildPlayer()
        playerView.player = player
        playerView.controllerAutoShow = false
        playerView.controllerShowTimeoutMs = 5_000
        playerView.setShowNextButton(playlist.urls.size > 1)
        playerView.setShowPreviousButton(playlist.urls.size > 1)
        playerView.hideController()

        val items = playlist.episodeIndices.map { mediaItem(it) }
        val start = playlist.playlistIndexOf(request.episodeIndex).coerceAtLeast(0)
        player.setMediaItems(items, start, request.resumeSeconds * 1000L)
        player.playWhenReady = true
        player.prepare()

        showHud()
        handler.postDelayed(progressTicker, PROGRESS_INTERVAL_MS)
    }

    private fun buildPlayer(): ExoPlayer {
        val http = DefaultHttpDataSource.Factory()
            .setUserAgent("MoonTV-AndroidTV/1.0 (ExoPlayer)")
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(20_000)
        val dataSource = DefaultDataSource.Factory(this, http)
        return ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(dataSource))
            .setSeekBackIncrementMs(SeekPolicy.BASE_STEP_MS)
            .setSeekForwardIncrementMs(SeekPolicy.BASE_STEP_MS)
            .build()
            .also { it.addListener(playerListener) }
    }

    private fun mediaItem(episodeIndex: Int): MediaItem {
        val url = request.episodes[episodeIndex]
        val builder = MediaItem.Builder()
            .setUri(url)
            .setMediaId(episodeIndex.toString())
            .setMediaMetadata(
                MediaMetadata.Builder()
                    .setTitle(request.title)
                    .setSubtitle(playlist.label(episodeIndex))
                    .build()
            )
        if (url.contains(".m3u8", ignoreCase = true)) {
            builder.setMimeType(MimeTypes.APPLICATION_M3U8)
        }
        return builder.build()
    }

    private val playerListener = object : Player.Listener {
        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
            val episode = playlist.episodeIndexAt(player.currentMediaItemIndex)
            if (episode < 0 || episode == currentEpisode) return
            currentEpisode = episode
            resumeChecked = true // only the first episode resumes
            hideError()
            showHud()
            report("episode")
        }

        override fun onPlaybackStateChanged(state: Int) {
            when (state) {
                Player.STATE_READY -> {
                    if (!resumeChecked) {
                        resumeChecked = true
                        val target = SeekPolicy.resumeTarget(player.currentPosition, player.duration)
                        if (target != player.currentPosition) player.seekTo(target)
                    }
                    hideError()
                }
                Player.STATE_ENDED -> {
                    // Last episode finished (earlier ones auto-advance).
                    report("ended")
                    finishPlayback("exit")
                }
                else -> Unit
            }
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            if (!isPlaying && player.playbackState == Player.STATE_READY && !player.playWhenReady) {
                report("pause")
            }
            if (hud.visibility == View.VISIBLE) updateHud()
        }

        override fun onPlayerError(error: PlaybackException) {
            Log.e(TAG, "Playback error ${error.errorCodeName}", error)
            val message = "${error.errorCodeName}（${errorHint(error.errorCode)}）"
            lastError = message
            report("error", message)
            showError(message)
        }
    }

    private fun errorHint(code: Int): String = when (code) {
        PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS,
        PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND -> "來源回應錯誤或影片已下架"
        PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
        PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT -> "網路連線失敗"
        PlaybackException.ERROR_CODE_IO_CLEARTEXT_NOT_PERMITTED -> "不允許的連線"
        PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED,
        PlaybackException.ERROR_CODE_PARSING_MANIFEST_MALFORMED -> "影片格式錯誤"
        PlaybackException.ERROR_CODE_DECODER_INIT_FAILED,
        PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED -> "裝置不支援這個格式"
        else -> "播放失敗"
    }

    // ---------------------------------------------------------------- remote

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val down = event.action == KeyEvent.ACTION_DOWN
        val up = event.action == KeyEvent.ACTION_UP

        if (errorPanel.visibility == View.VISIBLE) {
            // Let the D-pad move between the error buttons; BACK exits.
            if (event.keyCode == KeyEvent.KEYCODE_BACK) {
                if (up) finishPlayback("exit")
                return true
            }
            return super.dispatchKeyEvent(event)
        }

        val controlsVisible = playerView.isControllerFullyVisible
        when (event.keyCode) {
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT -> {
                if (controlsVisible) return super.dispatchKeyEvent(event)
                val forward = event.keyCode == KeyEvent.KEYCODE_DPAD_RIGHT
                if (down) seekBy(forward, event.repeatCount)
                if (up) commitSeek()
                return true
            }
            KeyEvent.KEYCODE_MEDIA_REWIND, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> {
                val forward = event.keyCode == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD
                if (down) seekBy(forward, event.repeatCount)
                if (up) commitSeek()
                return true
            }
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> {
                if (controlsVisible) return super.dispatchKeyEvent(event)
                if (down && event.repeatCount == 0) togglePlayPause()
                return true
            }
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_SPACE -> {
                if (down && event.repeatCount == 0) togglePlayPause()
                return true
            }
            KeyEvent.KEYCODE_MEDIA_PLAY -> {
                if (down) { player.play(); showHud() }
                return true
            }
            KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                if (down) { player.pause(); showHud() }
                return true
            }
            KeyEvent.KEYCODE_MEDIA_NEXT, KeyEvent.KEYCODE_CHANNEL_UP -> {
                if (down && event.repeatCount == 0) changeEpisode(next = true)
                return true
            }
            KeyEvent.KEYCODE_MEDIA_PREVIOUS, KeyEvent.KEYCODE_CHANNEL_DOWN -> {
                if (down && event.repeatCount == 0) changeEpisode(next = false)
                return true
            }
            KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_MENU -> {
                if (controlsVisible) return super.dispatchKeyEvent(event)
                if (down) {
                    hud.visibility = View.GONE
                    playerView.showController()
                }
                return true
            }
            KeyEvent.KEYCODE_BACK -> {
                if (up) {
                    if (controlsVisible) playerView.hideController() else finishPlayback("exit")
                }
                return true
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun seekBy(forward: Boolean, repeatCount: Int) {
        if (!SeekPolicy.shouldStep(repeatCount)) return
        val from = pendingSeekMs ?: player.currentPosition
        pendingSeekMs = SeekPolicy.target(from, player.duration.takeIf { it != C.TIME_UNSET } ?: -1L, forward, repeatCount)
        showHud()
        handler.removeCallbacks(seekCommitter)
        handler.postDelayed(seekCommitter, SEEK_COMMIT_MS)
    }

    private fun commitSeek() {
        handler.removeCallbacks(seekCommitter)
        val target = pendingSeekMs ?: return
        pendingSeekMs = null
        player.seekTo(target)
        showHud()
    }

    private fun togglePlayPause() {
        if (player.isPlaying || (player.playWhenReady && player.playbackState == Player.STATE_BUFFERING)) {
            player.pause()
        } else {
            if (player.playbackState == Player.STATE_IDLE) player.prepare()
            player.play()
        }
        showHud()
    }

    private fun changeEpisode(next: Boolean) {
        val hasTarget = if (next) player.hasNextMediaItem() else player.hasPreviousMediaItem()
        if (!hasTarget) return
        report("pause") // keep the episode being left
        if (next) player.seekToNextMediaItem() else player.seekToPreviousMediaItem()
        player.play()
    }

    private fun retry() {
        hideError()
        player.prepare()
        player.play()
    }

    // ------------------------------------------------------------------- HUD

    private fun showHud() {
        hud.visibility = View.VISIBLE
        updateHud()
        handler.removeCallbacks(hudRefresher)
        handler.postDelayed(hudRefresher, HUD_REFRESH_MS)
        handler.removeCallbacks(hudHider)
        handler.postDelayed(hudHider, HUD_HIDE_MS)
    }

    private fun updateHud() {
        val label = playlist.label(currentEpisode)
        hudTitle.text = if (label.isEmpty()) request.title else "${request.title}　$label"
        hudState.setText(if (player.playWhenReady) R.string.player_playing else R.string.player_paused)
        val duration = player.duration.takeIf { it != C.TIME_UNSET && it > 0 } ?: 0L
        val position = pendingSeekMs ?: player.currentPosition
        hudProgress.progress = if (duration > 0) ((position * 1000) / duration).toInt() else 0
        hudProgress.secondaryProgress =
            if (duration > 0) ((player.bufferedPosition * 1000) / duration).toInt() else 0
        hudTime.text = "${formatTime(position)} / ${if (duration > 0) formatTime(duration) else "--:--"}"
    }

    private fun formatTime(ms: Long): String {
        val total = (ms / 1000).coerceAtLeast(0)
        val h = total / 3600
        val m = (total % 3600) / 60
        val s = total % 60
        return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
    }

    private fun showError(message: String) {
        errorMessage.text = message
        errorPanel.visibility = View.VISIBLE
        hud.visibility = View.GONE
        playerView.hideController()
        findViewById<Button>(R.id.error_back).requestFocus()
    }

    private fun hideError() {
        lastError = null
        if (errorPanel.visibility != View.GONE) errorPanel.visibility = View.GONE
    }

    // -------------------------------------------------------------- progress

    private fun report(reason: String, error: String? = null) {
        if (!::player.isInitialized) return
        val duration = player.duration.takeIf { it != C.TIME_UNSET } ?: 0L
        val position = if (reason == "ended" && duration > 0) duration else player.currentPosition
        val progress = PlaybackProgress.of(request, currentEpisode, position, duration, reason, error)
        ProgressBus.post(progress.toJson())
    }

    private fun finishPlayback(reason: String) {
        reportExitOnce(reason)
        finish()
    }

    /** The web page treats "exit" as a normal return and "error" as a failed source. */
    private fun reportExitOnce(reason: String) {
        if (exitReported) return
        exitReported = true
        val error = lastError
        if (error != null) report("error", error) else report(reason)
    }

    override fun onStop() {
        super.onStop()
        if (!::player.isInitialized) return
        if (isFinishing) {
            reportExitOnce("exit")
        } else {
            // Home button / screensaver: keep the position, pause playback.
            report("pause")
            player.pause()
        }
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        if (::player.isInitialized) {
            player.removeListener(playerListener)
            player.release()
        }
        super.onDestroy()
    }
}
