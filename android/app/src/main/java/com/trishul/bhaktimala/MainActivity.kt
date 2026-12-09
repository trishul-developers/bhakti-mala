package com.trishul.bhaktimala

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.lang.ref.WeakReference
import java.nio.charset.StandardCharsets

class MainActivity : Activity() {

    companion object {
        private const val ASSET_HOST = "appassets.androidplatform.net"
        private const val ASSET_PREFIX = "/assets/"
        private const val START_URL = "https://$ASSET_HOST${ASSET_PREFIX}index.html"

        private const val PREFS_NAME = "bhakti_mala_prefs"
        private const val PREF_IS_DARK = "theme_is_dark"
        private const val PREF_BG_HEX = "theme_bg_hex"
        private const val DEFAULT_BG_HEX = "#12100E"

        private const val REQ_EXPORT_FILE = 1001
        private const val REQ_IMPORT_JSON = 1002
        private const val MAX_IMPORT_BYTES = 2 * 1024 * 1024 // 2 MB
        private const val VOLUME_DEBOUNCE_MS = 40L
        private const val PENDING_EXPORT_FILE = "pending_export.tmp"
    }

    private lateinit var rootContainer: FrameLayout
    private var webView: WebView? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private val ioExecutor = ThreadPoolExecutor(0, 1, 30L, TimeUnit.SECONDS, LinkedBlockingQueue())
    private var webViewPaused: Boolean = false

    @Volatile
    private var volumeCountMode: String = "off"
    private var lastVolumeKeyTimeMs: Long = 0L

    @Volatile
    private var backInterceptEnabled: Boolean = false

    private var keepScreenOnRequested: Boolean = false
    private var screenDimmedRequested: Boolean = false

    private var pendingExportContent: String? = null
    private var backInvokedCallback: OnBackInvokedCallback? = null
    private var backCallbackRegistered: Boolean = false
    private var audioManager: AudioManager? = null
    private var audioFocusRequest: AudioFocusRequest? = null
    private var lastSafeTopDp: Int = 0
    private var lastSafeBottomDp: Int = 0

    private val audioFocusChangeListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
        val state = when (focusChange) {
            AudioManager.AUDIOFOCUS_LOSS -> "loss"
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> "transient"
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> "duck"
            AudioManager.AUDIOFOCUS_GAIN -> "gain"
            else -> return@OnAudioFocusChangeListener
        }
        evalJs("window.BhaktiMalaHost?.onAudioFocus?.('$state')")
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        rootContainer = FrameLayout(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        if (savedInstanceState == null) {
            ioExecutor.execute {
                try {
                    File(cacheDir, PENDING_EXPORT_FILE).delete()
                } catch (_: Throwable) {
                }
            }
        }

        volumeControlStream = AudioManager.STREAM_MUSIC
        audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        configureEdgeToEdge()
        setContentView(rootContainer)
        restorePersistedSystemBarTheme()
        attachFreshWebView()
    }

    private fun configureEdgeToEdge() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false)
            rootContainer.setOnApplyWindowInsetsListener { view, insets ->
                val bars = insets.getInsets(
                    WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout()
                )
                val density = resources.displayMetrics.density.coerceAtLeast(1f)
                lastSafeTopDp = (bars.top / density + 0.5f).toInt()
                lastSafeBottomDp = (bars.bottom / density + 0.5f).toInt()
                // Keep horizontal cutout padding native; let top/bottom bleed seamlessly into WebView
                view.setPadding(bars.left, 0, bars.right, 0)
                pushSafeAreaInsetsToWeb()
                WindowInsets.CONSUMED
            }
        } else {
            rootContainer.fitsSystemWindows = true
        }
    }

    private fun pushSafeAreaInsetsToWeb() {
        evalJs("window.BhaktiMalaHost?.setSafeAreaInsets?.($lastSafeTopDp, $lastSafeBottomDp)")
    }

    private fun requestAppAudioFocus() {
        val am = audioManager ?: return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val req = audioFocusRequest ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build()
                    )
                    .setAcceptsDelayedFocusGain(true)
                    .setOnAudioFocusChangeListener(audioFocusChangeListener, mainHandler)
                    .build()
                    .also { audioFocusRequest = it }
                am.requestAudioFocus(req)
            } else {
                @Suppress("DEPRECATION")
                am.requestAudioFocus(
                    audioFocusChangeListener,
                    AudioManager.STREAM_MUSIC,
                    AudioManager.AUDIOFOCUS_GAIN
                )
            }
        } catch (_: Throwable) {
        }
    }

    private fun abandonAppAudioFocus() {
        val am = audioManager ?: return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                audioFocusRequest?.let { am.abandonAudioFocusRequest(it) }
            } else {
                @Suppress("DEPRECATION")
                am.abandonAudioFocus(audioFocusChangeListener)
            }
        } catch (_: Throwable) {
        }
    }

    private fun restorePersistedSystemBarTheme() {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val isDark = prefs.getBoolean(PREF_IS_DARK, true)
        val bgHex = prefs.getString(PREF_BG_HEX, DEFAULT_BG_HEX) ?: DEFAULT_BG_HEX
        applySystemBarTheme(isDark, bgHex, persist = false)
    }

    internal fun applySystemBarTheme(isDark: Boolean, bgHex: String, persist: Boolean = true) {
        val parsedColor = try {
            Color.parseColor(bgHex)
        } catch (_: IllegalArgumentException) {
            Color.parseColor(DEFAULT_BG_HEX)
        }

        if (persist) {
            getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putBoolean(PREF_IS_DARK, isDark)
                .putString(PREF_BG_HEX, bgHex)
                .apply()
        }

        rootContainer.setBackgroundColor(parsedColor)
        webView?.setBackgroundColor(parsedColor)

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            @Suppress("DEPRECATION")
            window.statusBarColor = parsedColor
            @Suppress("DEPRECATION")
            window.navigationBarColor = parsedColor
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val controller = if (window.peekDecorView() != null) window.insetsController else null
            if (controller != null) {
                val mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                    WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
                val appearance = if (isDark) 0 else mask
                controller.setSystemBarsAppearance(appearance, mask)
            }
        } else {
            val decorView = window.peekDecorView()
            if (decorView != null) {
                @Suppress("DEPRECATION")
                var flags = decorView.systemUiVisibility
                @Suppress("DEPRECATION")
                flags = if (isDark) {
                    flags and View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR.inv()
                } else {
                    flags or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    @Suppress("DEPRECATION")
                    flags = if (isDark) {
                        flags and View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR.inv()
                    } else {
                        flags or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
                    }
                }
                @Suppress("DEPRECATION")
                decorView.systemUiVisibility = flags
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun attachFreshWebView() {
        val existing = webView
        if (existing != null) {
            rootContainer.removeView(existing)
            try {
                existing.stopLoading()
                existing.removeJavascriptInterface("BhaktiMalaBridge")
                existing.destroy()
            } catch (_: Throwable) {
                // Best-effort cleanup of crashed or old WebView
            }
            webView = null
            webViewPaused = false
        }

        val wv = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            overScrollMode = View.OVER_SCROLL_NEVER
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            isHapticFeedbackEnabled = true

            val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val bgHex = prefs.getString(PREF_BG_HEX, DEFAULT_BG_HEX) ?: DEFAULT_BG_HEX
            val bgColor = try {
                Color.parseColor(bgHex)
            } catch (_: IllegalArgumentException) {
                Color.parseColor(DEFAULT_BG_HEX)
            }
            setBackgroundColor(bgColor)

            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = false
                blockNetworkLoads = true
                blockNetworkImage = true
                allowFileAccess = false
                allowContentAccess = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                cacheMode = WebSettings.LOAD_NO_CACHE
                mediaPlaybackRequiresUserGesture = false
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
                @Suppress("DEPRECATION")
                allowFileAccessFromFileURLs = false
                @Suppress("DEPRECATION")
                allowUniversalAccessFromFileURLs = false
            }

            webChromeClient = WebChromeClient()
            webViewClient = OfflineAssetWebViewClient()
            addJavascriptInterface(AndroidBridge(this@MainActivity, this), "BhaktiMalaBridge")
        }

        webView = wv
        rootContainer.addView(wv)
        wv.loadUrl(START_URL)
    }

    private inner class OfflineAssetWebViewClient : WebViewClient() {

        override fun shouldInterceptRequest(
            view: WebView,
            request: WebResourceRequest
        ): WebResourceResponse {
            val uri = request.url ?: return forbiddenResponse()
            if (!"https".equals(uri.scheme, ignoreCase = true) ||
                !ASSET_HOST.equals(uri.host, ignoreCase = true)
            ) {
                return forbiddenResponse()
            }

            val rawPath = uri.path ?: return forbiddenResponse()
            if (!rawPath.startsWith(ASSET_PREFIX)) {
                return forbiddenResponse()
            }

            // Reject path traversal attempts in raw or decoded path
            val decodedPath = Uri.decode(rawPath)
            if (rawPath.contains("..") || decodedPath.contains("..") ||
                rawPath.contains('\\') || decodedPath.contains('\\') ||
                rawPath.contains('\u0000') || decodedPath.contains('\u0000')
            ) {
                return forbiddenResponse()
            }

            var relativePath = decodedPath.removePrefix(ASSET_PREFIX).trimStart('/')
            if (relativePath.isEmpty() || relativePath.endsWith("/")) {
                relativePath += "index.html"
            }

            val segments = relativePath.split('/')
            if (segments.any { it.isEmpty() || it == "." || it == ".." }) {
                return forbiddenResponse()
            }

            return try {
                val stream = assets.open(relativePath)
                val mimeType = resolveMimeType(relativePath)
                val encoding = if (isTextMime(mimeType)) "UTF-8" else null
                val headers = mapOf(
                    "Cache-Control" to "no-store",
                    "X-Content-Type-Options" to "nosniff"
                )
                WebResourceResponse(mimeType, encoding, 200, "OK", headers, stream)
            } catch (_: IOException) {
                WebResourceResponse(
                    "text/plain",
                    "UTF-8",
                    404,
                    "Not Found",
                    emptyMap(),
                    ByteArrayInputStream(ByteArray(0))
                )
            }
        }

        override fun onPageFinished(view: WebView, url: String?) {
            super.onPageFinished(view, url)
            pushSafeAreaInsetsToWeb()
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            return true
        }

        @Suppress("DEPRECATION")
        override fun shouldOverrideUrlLoading(view: WebView, url: String?): Boolean {
            return true
        }

        override fun onRenderProcessGone(
            view: WebView,
            detail: RenderProcessGoneDetail
        ): Boolean {
            mainHandler.removeCallbacksAndMessages(null)
            mainHandler.post {
                if (!isFinishing && !isDestroyed) {
                    setKeepScreenOnInternal(false)
                    setScreenDimmedInternal(false)
                    setVolumeCountModeInternal("off")
                    backInterceptEnabled = false
                    updatePredictiveBackRegistration(false)
                    attachFreshWebView()
                }
            }
            return true
        }
    }

    private fun forbiddenResponse(): WebResourceResponse {
        return WebResourceResponse(
            "text/plain",
            "UTF-8",
            403,
            "Forbidden",
            emptyMap(),
            ByteArrayInputStream(ByteArray(0))
        )
    }

    private fun resolveMimeType(path: String): String {
        return when (path.substringAfterLast('.', "").lowercase()) {
            "html", "htm" -> "text/html"
            "js", "mjs" -> "application/javascript"
            "css" -> "text/css"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "json" -> "application/json"
            "webmanifest" -> "application/manifest+json"
            "webp" -> "image/webp"
            "woff2" -> "font/woff2"
            "ico" -> "image/x-icon"
            "mp3" -> "audio/mpeg"
            "ogg" -> "audio/ogg"
            "wav" -> "audio/wav"
            else -> "application/octet-stream"
        }
    }

    private fun isTextMime(mime: String): Boolean {
        return mime.startsWith("text/") ||
            mime == "application/javascript" ||
            mime == "application/json" ||
            mime == "application/manifest+json" ||
            mime == "image/svg+xml"
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val mode = volumeCountMode
        if (mode != "off") {
            val keyCode = event.keyCode
            val isVolumeUp = keyCode == KeyEvent.KEYCODE_VOLUME_UP
            val isVolumeDown = keyCode == KeyEvent.KEYCODE_VOLUME_DOWN
            val matchesMode = when (mode) {
                "up" -> isVolumeUp
                "down" -> isVolumeDown
                "both", "both_plus", "up_plus_down_undo" -> isVolumeUp || isVolumeDown
                else -> false
            }

            if (matchesMode) {
                if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                    val now = SystemClock.elapsedRealtime()
                    if (now - lastVolumeKeyTimeMs >= VOLUME_DEBOUNCE_MS) {
                        lastVolumeKeyTimeMs = now
                        val dir = if (isVolumeUp) "up" else "down"
                        evalJs("window.BhaktiMalaHost?.onVolumeKey('$dir')")
                    }
                }
                // Consume both ACTION_DOWN and ACTION_UP to suppress system volume HUD
                if (event.action == KeyEvent.ACTION_DOWN || event.action == KeyEvent.ACTION_UP) {
                    return true
                }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun updatePredictiveBackRegistration(enabled: Boolean) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        if (enabled && !backCallbackRegistered) {
            val callback = backInvokedCallback ?: OnBackInvokedCallback {
                dispatchBackToWeb()
            }.also { backInvokedCallback = it }
            onBackInvokedDispatcher.registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                callback
            )
            backCallbackRegistered = true
        } else if (!enabled && backCallbackRegistered) {
            backInvokedCallback?.let { callback ->
                onBackInvokedDispatcher.unregisterOnBackInvokedCallback(callback)
            }
            backCallbackRegistered = false
        }
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        dispatchBackToWeb()
    }

    private fun dispatchBackToWeb() {
        val wv = webView
        if (wv == null) {
            finish()
            return
        }
        wv.evaluateJavascript("(function(){ return !!(window.BhaktiMalaHost && window.BhaktiMalaHost.onBackPressed && window.BhaktiMalaHost.onBackPressed()); })()") { result ->
            if (result != "true") {
                finish()
            }
        }
    }

    internal fun setVolumeCountModeInternal(mode: String) {
        volumeCountMode = when (mode.lowercase()) {
            "up", "down", "both", "both_plus", "up_plus_down_undo" -> mode.lowercase()
            else -> "off"
        }
    }

    internal fun setBackInterceptEnabledInternal(enabled: Boolean) {
        backInterceptEnabled = enabled
        runOnUiThread {
            if (!isFinishing && !isDestroyed) {
                updatePredictiveBackRegistration(enabled)
            }
        }
    }

    internal fun setKeepScreenOnInternal(enabled: Boolean) {
        keepScreenOnRequested = enabled
        applyKeepScreenOnFlag(enabled && hasWindowFocus())
    }

    private fun applyKeepScreenOnFlag(enabled: Boolean) {
        if (enabled) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    internal fun setScreenDimmedInternal(dimmed: Boolean) {
        screenDimmedRequested = dimmed
        applyScreenBrightness(dimmed && hasWindowFocus())
    }

    private fun applyScreenBrightness(dimmed: Boolean) {
        val params = window.attributes
        params.screenBrightness = if (dimmed) {
            0.01f
        } else {
            WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
        }
        window.attributes = params
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        applyKeepScreenOnFlag(hasFocus && keepScreenOnRequested)
        applyScreenBrightness(hasFocus && screenDimmedRequested)
    }

    internal fun launchExportFile(filename: String, mimeType: String, content: String) {
        pendingExportContent = content
        ioExecutor.execute {
            try {
                File(cacheDir, PENDING_EXPORT_FILE).writeText(content, StandardCharsets.UTF_8)
            } catch (_: Throwable) {
                // In-memory fallback remains available
            }
        }
        val safeName = filename.ifBlank { "bhakti-mala-backup.json" }
        val safeMime = mimeType.ifBlank { "application/json" }
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = safeMime
            putExtra(Intent.EXTRA_TITLE, safeName)
        }
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(intent, REQ_EXPORT_FILE)
        } catch (_: Throwable) {
            pendingExportContent = null
            ioExecutor.execute {
                try { File(cacheDir, PENDING_EXPORT_FILE).delete() } catch (_: Throwable) {}
            }
            evalJs("window.BhaktiMalaHost?.onExportResult(false)")
        }
    }

    internal fun launchImportJson() {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(
                Intent.EXTRA_MIME_TYPES,
                arrayOf("application/json", "text/plain", "*/*")
            )
        }
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(intent, REQ_IMPORT_JSON)
        } catch (_: Throwable) {
            evalJs("window.BhaktiMalaHost?.onImportResult(null)")
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)

        when (requestCode) {
            REQ_EXPORT_FILE -> {
                val memContent = pendingExportContent
                pendingExportContent = null
                val uri = data?.data
                val tmpFile = File(cacheDir, PENDING_EXPORT_FILE)
                if (resultCode != RESULT_OK || uri == null) {
                    try { tmpFile.delete() } catch (_: Throwable) {}
                    evalJs("window.BhaktiMalaHost?.onExportResult(false)")
                    return
                }
                ioExecutor.execute {
                    val content = memContent ?: try {
                        if (tmpFile.exists()) tmpFile.readText(StandardCharsets.UTF_8) else null
                    } catch (_: Throwable) {
                        null
                    }
                    try { tmpFile.delete() } catch (_: Throwable) {}
                    val success = if (content == null) {
                        false
                    } else {
                        try {
                            contentResolver.openOutputStream(uri)?.use { out ->
                                out.write(content.toByteArray(StandardCharsets.UTF_8))
                                out.flush()
                                true
                            } ?: false
                        } catch (_: Throwable) {
                            false
                        }
                    }
                    evalJs("window.BhaktiMalaHost?.onExportResult($success)")
                }
            }

            REQ_IMPORT_JSON -> {
                val uri = data?.data
                if (resultCode != RESULT_OK || uri == null) {
                    evalJs("window.BhaktiMalaHost?.onImportResult(null)")
                    return
                }
                ioExecutor.execute {
                    val jsonText = readBoundedUtf8Text(uri, MAX_IMPORT_BYTES)
                    if (jsonText == null) {
                        evalJs("window.BhaktiMalaHost?.onImportResult(null)")
                    } else {
                        val quoted = JSONObject.quote(jsonText)
                            .replace("\u2028", "\\u2028")
                            .replace("\u2029", "\\u2029")
                        evalJs("window.BhaktiMalaHost?.onImportResult($quoted)")
                    }
                }
            }
        }
    }

    private fun readBoundedUtf8Text(uri: Uri, maxBytes: Int): String? {
        return try {
            contentResolver.openInputStream(uri)?.use { input ->
                val buffer = ByteArray(8192)
                val out = ByteArrayOutputStream()
                var total = 0
                while (true) {
                    val read = input.read(buffer)
                    if (read == -1) break
                    total += read
                    if (total > maxBytes) {
                        return null
                    }
                    out.write(buffer, 0, read)
                }
                out.toString(StandardCharsets.UTF_8.name())
            }
        } catch (_: Throwable) {
            null
        }
    }

    internal fun evalJs(script: String) {
        mainHandler.post {
            if (!isFinishing && !isDestroyed) {
                webView?.evaluateJavascript(script, null)
            }
        }
    }

    override fun onPause() {
        abandonAppAudioFocus()
        applyKeepScreenOnFlag(false)
        applyScreenBrightness(false)
        webView?.evaluateJavascript("window.BhaktiMalaHost?.onLifecycle('pause')", null)
        super.onPause()
    }

    override fun onStop() {
        if (!webViewPaused) {
            webView?.onPause()
            webView?.pauseTimers()
            webViewPaused = true
        }
        super.onStop()
    }

    override fun onResume() {
        super.onResume()
        requestAppAudioFocus()
        pushSafeAreaInsetsToWeb()
        if (webViewPaused) {
            webView?.resumeTimers()
            webView?.onResume()
            webViewPaused = false
        }
        if (hasWindowFocus()) {
            if (keepScreenOnRequested) {
                applyKeepScreenOnFlag(true)
            }
            if (screenDimmedRequested) {
                applyScreenBrightness(true)
            }
        }
        evalJs("window.BhaktiMalaHost?.onLifecycle('resume')")
    }

    override fun onDestroy() {
        abandonAppAudioFocus()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && backCallbackRegistered) {
            backInvokedCallback?.let { callback ->
                onBackInvokedDispatcher.unregisterOnBackInvokedCallback(callback)
            }
            backCallbackRegistered = false
        }
        backInvokedCallback = null
        ioExecutor.shutdownNow()
        mainHandler.removeCallbacksAndMessages(null)
        webView?.let { wv ->
            wv.stopLoading()
            rootContainer.removeView(wv)
            wv.removeJavascriptInterface("BhaktiMalaBridge")
            wv.destroy()
        }
        webView = null
        webViewPaused = false
        super.onDestroy()
    }

    class AndroidBridge(activity: MainActivity, targetView: View) {
        private val activityRef = WeakReference(activity)
        private val viewRef = WeakReference(targetView)

        @JavascriptInterface
        fun isNativeAndroid(): Boolean = true

        @JavascriptInterface
        fun haptic(type: String?) {
            val safeType = type ?: "bead"
            val activity = activityRef.get() ?: return
            activity.runOnUiThread {
                val view = viewRef.get() ?: return@runOnUiThread
                when (safeType.lowercase()) {
                    "bead", "light", "ui" -> {
                        view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                    }
                    "quarter", "meru" -> {
                        val handled = view.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK)
                        if (!handled) {
                            view.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
                        }
                    }
                    "mala_complete", "mala", "heavy" -> {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                            view.performHapticFeedback(HapticFeedbackConstants.CONFIRM)
                        } else {
                            view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                            view.postDelayed({
                                viewRef.get()?.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                            }, 90L)
                        }
                    }
                    "undo" -> {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                            view.performHapticFeedback(HapticFeedbackConstants.REJECT)
                        } else {
                            view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                        }
                    }
                    else -> {
                        view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                    }
                }
            }
        }

        @JavascriptInterface
        fun setVolumeCountMode(mode: String?) {
            activityRef.get()?.setVolumeCountModeInternal(mode ?: "off")
        }

        @JavascriptInterface
        fun setKeepScreenOn(enabled: Boolean) {
            val activity = activityRef.get() ?: return
            activity.runOnUiThread {
                activity.setKeepScreenOnInternal(enabled)
            }
        }

        @JavascriptInterface
        fun setScreenDimmed(dimmed: Boolean) {
            val activity = activityRef.get() ?: return
            activity.runOnUiThread {
                activity.setScreenDimmedInternal(dimmed)
            }
        }

        @JavascriptInterface
        fun setBackInterceptEnabled(enabled: Boolean) {
            activityRef.get()?.setBackInterceptEnabledInternal(enabled)
        }

        @JavascriptInterface
        fun setSystemBarTheme(isDark: Boolean, bgHex: String?) {
            val activity = activityRef.get() ?: return
            activity.runOnUiThread {
                activity.applySystemBarTheme(isDark, bgHex ?: DEFAULT_BG_HEX, persist = true)
            }
        }

        @JavascriptInterface
        fun exportFile(filename: String?, mimeType: String?, content: String?) {
            val activity = activityRef.get() ?: return
            activity.runOnUiThread {
                activity.launchExportFile(
                    filename ?: "bhakti-mala-backup.json",
                    mimeType ?: "application/json",
                    content ?: ""
                )
            }
        }

        @JavascriptInterface
        fun requestImportJson() {
            val activity = activityRef.get() ?: return
            activity.runOnUiThread {
                activity.launchImportJson()
            }
        }
    }
}
