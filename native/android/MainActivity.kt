package com.bilimusic.desktop

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import java.lang.ref.WeakReference

class MainActivity : TauriActivity() {
    companion object {
        private var webViewRef: WeakReference<WebView>? = null

        fun dispatchMediaAction(action: String) {
            val wv = webViewRef?.get() ?: return
            wv.post {
                wv.evaluateJavascript(
                    "window.__BILIMUSIC_NATIVE_MEDIA__ && window.__BILIMUSIC_NATIVE_MEDIA__('$action');",
                    null
                )
            }
        }

        fun dispatchMediaSeek(positionSec: Double) {
            val wv = webViewRef?.get() ?: return
            wv.post {
                wv.evaluateJavascript(
                    "window.__BILIMUSIC_NATIVE_SEEK__ && window.__BILIMUSIC_NATIVE_SEEK__($positionSec);",
                    null
                )
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1002)
            }
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                dispatchWebBackOrMoveToBackground()
            }
        })
    }

    override fun onWebViewCreate(webView: WebView) {
        super.onWebViewCreate(webView)
        webViewRef = WeakReference(webView)
        webView.addJavascriptInterface(AndroidMediaBridge(this), "BiliMusicAndroidMedia")
    }

    private fun dispatchWebBackOrMoveToBackground() {
        val wv = webViewRef?.get()
        if (wv == null) {
            moveTaskToBack(true)
            return
        }
        wv.evaluateJavascript(
            "(function(){ return window.__BILIMUSIC_ANDROID_BACK__ ? Boolean(window.__BILIMUSIC_ANDROID_BACK__()) : false; })()"
        ) { result ->
            if (result != "true") {
                runOnUiThread {
                    moveTaskToBack(true)
                }
            }
        }
    }

    private class AndroidMediaBridge(private val context: Context) {
        @JavascriptInterface
        fun updatePlayback(
            title: String,
            artist: String,
            coverUrl: String,
            isPlaying: Boolean,
            positionMs: Long,
            durationMs: Long
        ) {
            val intent = Intent(context, BiliMusicMediaService::class.java).apply {
                action = BiliMusicMediaService.ACTION_UPDATE
                putExtra(BiliMusicMediaService.EXTRA_TITLE, title)
                putExtra(BiliMusicMediaService.EXTRA_ARTIST, artist)
                putExtra(BiliMusicMediaService.EXTRA_COVER, coverUrl)
                putExtra(BiliMusicMediaService.EXTRA_PLAYING, isPlaying)
                putExtra(BiliMusicMediaService.EXTRA_POSITION_MS, positionMs)
                putExtra(BiliMusicMediaService.EXTRA_DURATION_MS, durationMs)
            }
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            } catch (_: Throwable) {
                // Guard against Android 12+ ForegroundServiceStartNotAllowedException
                // when WebView dispatches an update while the app is backgrounded.
            }
        }

        @JavascriptInterface
        fun stop() {
            try {
                val intent = Intent(context, BiliMusicMediaService::class.java).apply {
                    action = BiliMusicMediaService.ACTION_STOP
                }
                context.startService(intent)
            } catch (_: Throwable) {
                // ignore
            }
        }

        @JavascriptInterface
        fun openBiliLogin(loginUrl: String): Boolean {
            if (!loginUrl.startsWith("https://passport.bilibili.com/")) {
                return false
            }
            val deepLink = "bilibili://browser/?url=" + Uri.encode(loginUrl)
            return try {
                val appIntent = Intent(Intent.ACTION_VIEW, Uri.parse(deepLink)).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(appIntent)
                true
            } catch (_: ActivityNotFoundException) {
                try {
                    val webIntent = Intent(Intent.ACTION_VIEW, Uri.parse(loginUrl)).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(webIntent)
                    true
                } catch (_: Throwable) {
                    false
                }
            }
        }

        @JavascriptInterface
        fun openExternalUrl(url: String): Boolean {
            val allowed = url.startsWith("https://www.bilibili.com/")
                || url.startsWith("https://passport.bilibili.com/")
                || url.startsWith("bilibili://")
                || url.startsWith("https://github.com/")
            if (!allowed) {
                return false
            }
            return try {
                val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(intent)
                true
            } catch (_: Throwable) {
                false
            }
        }
    }
}
