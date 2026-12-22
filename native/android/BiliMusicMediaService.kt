package com.bilimusic.desktop

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class BiliMusicMediaService : Service() {
    companion object {
        const val CHANNEL_ID = "bilimusic_playback"
        const val NOTIF_ID = 1001

        const val ACTION_UPDATE = "com.bilimusic.desktop.ACTION_UPDATE"
        const val ACTION_STOP = "com.bilimusic.desktop.ACTION_STOP"
        const val ACTION_TOGGLE = "com.bilimusic.desktop.ACTION_TOGGLE"
        const val ACTION_PREV = "com.bilimusic.desktop.ACTION_PREV"
        const val ACTION_NEXT = "com.bilimusic.desktop.ACTION_NEXT"

        const val EXTRA_TITLE = "title"
        const val EXTRA_ARTIST = "artist"
        const val EXTRA_COVER = "cover"
        const val EXTRA_PLAYING = "playing"
        const val EXTRA_POSITION_MS = "positionMs"
        const val EXTRA_DURATION_MS = "durationMs"
    }

    private var mediaSession: MediaSession? = null
    private var currentTitle: String = "BiliMusic"
    private var currentArtist: String = ""
    private var currentCoverUrl: String = ""
    private var cachedCoverUrl: String = ""
    private var cachedCoverBitmap: Bitmap? = null
    private var isPlaying: Boolean = false
    private var positionMs: Long = 0L
    private var durationMs: Long = 0L
    private var isForegroundStarted: Boolean = false

    private val mainHandler = Handler(Looper.getMainLooper())
    private val imageExecutor = Executors.newSingleThreadExecutor()

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        val session = MediaSession(this, "BiliMusicMediaSession")
        session.setCallback(object : MediaSession.Callback() {
            override fun onPlay() {
                MainActivity.dispatchMediaAction("toggle")
            }

            override fun onPause() {
                MainActivity.dispatchMediaAction("toggle")
            }

            override fun onSkipToNext() {
                MainActivity.dispatchMediaAction("next")
            }

            override fun onSkipToPrevious() {
                MainActivity.dispatchMediaAction("prev")
            }

            override fun onSeekTo(pos: Long) {
                positionMs = pos.coerceAtLeast(0L)
                updateSessionAndNotification()
                MainActivity.dispatchMediaSeek(pos / 1000.0)
            }
        })
        session.isActive = true
        session.setSessionActivity(buildOpenAppPendingIntent())
        mediaSession = session
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopForegroundCompat()
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_TOGGLE -> {
                MainActivity.dispatchMediaAction("toggle")
            }
            ACTION_PREV -> {
                MainActivity.dispatchMediaAction("prev")
            }
            ACTION_NEXT -> {
                MainActivity.dispatchMediaAction("next")
            }
            ACTION_UPDATE -> {
                currentTitle = intent.getStringExtra(EXTRA_TITLE).orEmpty().ifBlank { "BiliMusic" }
                currentArtist = intent.getStringExtra(EXTRA_ARTIST).orEmpty()
                val nextCover = intent.getStringExtra(EXTRA_COVER).orEmpty()
                isPlaying = intent.getBooleanExtra(EXTRA_PLAYING, false)
                positionMs = intent.getLongExtra(EXTRA_POSITION_MS, 0L).coerceAtLeast(0L)
                durationMs = intent.getLongExtra(EXTRA_DURATION_MS, 0L).coerceAtLeast(0L)

                if (nextCover != currentCoverUrl) {
                    currentCoverUrl = nextCover
                    if (nextCover != cachedCoverUrl) {
                        cachedCoverBitmap = null
                        if (nextCover.startsWith("http")) {
                            fetchCoverAsync(nextCover)
                        }
                    }
                }
                updateSessionAndNotification()
            }
        }
        return START_STICKY
    }

    private fun fetchCoverAsync(urlStr: String) {
        imageExecutor.execute {
            try {
                val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 8000
                    readTimeout = 8000
                    setRequestProperty("Referer", "https://www.bilibili.com/")
                    setRequestProperty("User-Agent", "Mozilla/5.0 (Android) BiliMusic")
                }
                conn.connect()
                if (conn.responseCode in 200..299) {
                    val rawBmp = conn.inputStream.use { BitmapFactory.decodeStream(it) }
                    if (rawBmp != null) {
                        val bmp = downscaleCoverBitmap(rawBmp, 320)
                        if (bmp !== rawBmp) {
                            rawBmp.recycle()
                        }
                        mainHandler.post {
                            if (currentCoverUrl == urlStr) {
                                cachedCoverUrl = urlStr
                                cachedCoverBitmap = bmp
                                updateSessionAndNotification()
                            }
                        }
                    }
                }
                conn.disconnect()
            } catch (_: Throwable) {
                // Ignore cover load errors; keep notification functional
            }
        }
    }

    private fun updateSessionAndNotification() {
        val session = mediaSession ?: return

        val stateCode = if (isPlaying) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED
        val speed = if (isPlaying) 1.0f else 0.0f
        val actions = PlaybackState.ACTION_PLAY or
            PlaybackState.ACTION_PAUSE or
            PlaybackState.ACTION_PLAY_PAUSE or
            PlaybackState.ACTION_SKIP_TO_NEXT or
            PlaybackState.ACTION_SKIP_TO_PREVIOUS or
            PlaybackState.ACTION_SEEK_TO

        session.setPlaybackState(
            PlaybackState.Builder()
                .setActions(actions)
                .setState(stateCode, positionMs, speed, SystemClock.elapsedRealtime())
                .build()
        )

        val metaBuilder = MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, currentArtist)

        if (durationMs > 0L) {
            metaBuilder.putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs)
        }
        cachedCoverBitmap?.let { bmp ->
            metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, bmp)
            metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ART, bmp)
        }
        session.setMetadata(metaBuilder.build())

        val notification = buildNotification(session)
        try {
            if (!isForegroundStarted) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(
                        NOTIF_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                    )
                } else {
                    startForeground(NOTIF_ID, notification)
                }
                isForegroundStarted = true
            } else {
                val nm = getSystemService(NotificationManager::class.java)
                nm?.notify(NOTIF_ID, notification)
            }
        } catch (_: Throwable) {
            // Avoid crashing process on Android 12+ background FGS restrictions
            try {
                val nm = getSystemService(NotificationManager::class.java)
                nm?.notify(NOTIF_ID, notification)
            } catch (_: Throwable) {
                // ignore
            }
        }
    }

    private fun downscaleCoverBitmap(src: Bitmap, maxDim: Int): Bitmap {
        val w = src.width
        val h = src.height
        if (w <= maxDim && h <= maxDim) return src
        val ratio = maxDim.toFloat() / maxOf(w, h).toFloat()
        val targetW = (w * ratio).toInt().coerceAtLeast(1)
        val targetH = (h * ratio).toInt().coerceAtLeast(1)
        return Bitmap.createScaledBitmap(src, targetW, targetH, true)
    }

    private fun buildOpenAppPendingIntent(): PendingIntent {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            action = Intent.ACTION_MAIN
            addCategory(Intent.CATEGORY_LAUNCHER)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED or
                Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        return PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun buildNotification(session: MediaSession): Notification {
        val contentPending = buildOpenAppPendingIntent()

        val prevPending = serviceActionPendingIntent(ACTION_PREV, 1)
        val togglePending = serviceActionPendingIntent(ACTION_TOGGLE, 2)
        val nextPending = serviceActionPendingIntent(ACTION_NEXT, 3)

        val playPauseIcon = if (isPlaying) {
            android.R.drawable.ic_media_pause
        } else {
            android.R.drawable.ic_media_play
        }
        val playPauseLabel = if (isPlaying) "暂停" else "播放"

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        cachedCoverBitmap?.let { bmp ->
            builder.setLargeIcon(bmp)
        }

        return builder
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(currentTitle)
            .setContentText(currentArtist.ifBlank { "BiliMusic" })
            .setContentIntent(contentPending)
            .setOngoing(isPlaying)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(
                Notification.Action.Builder(
                    android.R.drawable.ic_media_previous,
                    "上一曲",
                    prevPending
                ).build()
            )
            .addAction(
                Notification.Action.Builder(
                    playPauseIcon,
                    playPauseLabel,
                    togglePending
                ).build()
            )
            .addAction(
                Notification.Action.Builder(
                    android.R.drawable.ic_media_next,
                    "下一曲",
                    nextPending
                ).build()
            )
            .setStyle(
                Notification.MediaStyle()
                    .setMediaSession(session.sessionToken)
                    .setShowActionsInCompactView(0, 1, 2)
            )
            .build()
    }

    private fun serviceActionPendingIntent(action: String, requestCode: Int): PendingIntent {
        val intent = Intent(this, BiliMusicMediaService::class.java).setAction(action)
        return PendingIntent.getService(
            this,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "播放控制",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "BiliMusic 通知栏与锁屏播放控制"
                setShowBadge(false)
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(channel)
        }
    }

    private fun stopForegroundCompat() {
        isForegroundStarted = false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
    }

    override fun onDestroy() {
        imageExecutor.shutdownNow()
        mediaSession?.isActive = false
        mediaSession?.release()
        mediaSession = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
