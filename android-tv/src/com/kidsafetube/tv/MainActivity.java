package com.kidsafetube.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.UiModeManager;
import android.content.Context;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.util.Locale;

public class MainActivity extends Activity {

    private static final int THEME_BG_COLOR = Color.parseColor("#53A7A4");
    private static final long BACK_EXIT_WINDOW_MS = 2500L;

    private FrameLayout rootContainer;
    private WebView webView;
    private FrameLayout customViewContainer;
    private LinearLayout splashOverlay;
    private LinearLayout errorOverlay;
    private TextView errorBodyText;
    private Button retryButton;

    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;

    private boolean mainFrameFailed = false;
    private long lastBackPressAt = 0L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }

        buildUi();
        setContentView(rootContainer);
        applyImmersiveFullscreen();

        configureWebView();
        loadHome();
    }

    private void buildUi() {
        rootContainer = new FrameLayout(this);
        rootContainer.setBackgroundColor(THEME_BG_COLOR);

        webView = new WebView(this);
        webView.setBackgroundColor(THEME_BG_COLOR);
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        rootContainer.addView(
            webView,
            new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        );

        customViewContainer = new FrameLayout(this);
        customViewContainer.setBackgroundColor(Color.BLACK);
        customViewContainer.setVisibility(View.GONE);
        rootContainer.addView(
            customViewContainer,
            new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        );

        splashOverlay = buildSplashOverlay();
        rootContainer.addView(
            splashOverlay,
            new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        );

        errorOverlay = buildErrorOverlay();
        errorOverlay.setVisibility(View.GONE);
        rootContainer.addView(
            errorOverlay,
            new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        );
    }

    private LinearLayout buildSplashOverlay() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(THEME_BG_COLOR);
        int pad = dp(24);
        layout.setPadding(pad, pad, pad, pad);

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.mipmap.ic_launcher);
        LinearLayout.LayoutParams logoLp = new LinearLayout.LayoutParams(dp(116), dp(116));
        logoLp.bottomMargin = dp(18);
        layout.addView(logo, logoLp);

        TextView title = new TextView(this);
        title.setText("乖乖睇");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        titleLp.bottomMargin = dp(8);
        layout.addView(title, titleLp);

        TextView status = new TextView(this);
        status.setText("正在安全連線…");
        status.setTextColor(Color.parseColor("#E6FFFD"));
        status.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        LinearLayout.LayoutParams statusLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        statusLp.bottomMargin = dp(18);
        layout.addView(status, statusLp);

        ProgressBar spinner = new ProgressBar(this);
        spinner.setIndeterminateTintList(ColorStateList.valueOf(Color.parseColor("#F9D25C")));
        layout.addView(
            spinner,
            new LinearLayout.LayoutParams(dp(38), dp(38))
        );

        return layout;
    }

    private LinearLayout buildErrorOverlay() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(THEME_BG_COLOR);
        int pad = dp(32);
        layout.setPadding(pad, pad, pad, pad);

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.mipmap.ic_launcher);
        LinearLayout.LayoutParams logoLp = new LinearLayout.LayoutParams(dp(92), dp(92));
        logoLp.bottomMargin = dp(16);
        layout.addView(logo, logoLp);

        TextView title = new TextView(this);
        title.setText("暫時無法連線至「乖乖睇」");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 24);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        titleLp.bottomMargin = dp(10);
        layout.addView(title, titleLp);

        errorBodyText = new TextView(this);
        errorBodyText.setText("請確認電視或手機已連接屋企 Wi-Fi，並喺澳門網絡環境使用。");
        errorBodyText.setTextColor(Color.parseColor("#F0FFFD"));
        errorBodyText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        errorBodyText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams bodyLp = new LinearLayout.LayoutParams(
            dp(480),
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        bodyLp.bottomMargin = dp(24);
        layout.addView(errorBodyText, bodyLp);

        retryButton = new Button(this);
        retryButton.setText("重新連線");
        retryButton.setTextColor(Color.parseColor("#4A3016"));
        retryButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        retryButton.setTypeface(Typeface.DEFAULT_BOLD);
        retryButton.setAllCaps(false);
        retryButton.setFocusable(true);
        retryButton.setFocusableInTouchMode(true);
        retryButton.setPadding(dp(28), dp(12), dp(28), dp(12));
        retryButton.setBackground(buildRetryButtonBackground());
        retryButton.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                loadHome();
            }
        });
        layout.addView(
            retryButton,
            new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        );

        return layout;
    }

    private StateListDrawable buildRetryButtonBackground() {
        GradientDrawable focused = new GradientDrawable();
        focused.setColor(Color.parseColor("#FFE074"));
        focused.setCornerRadius(dp(999));
        focused.setStroke(dp(4), Color.WHITE);

        GradientDrawable normal = new GradientDrawable();
        normal.setColor(Color.parseColor("#F9D25C"));
        normal.setCornerRadius(dp(999));

        StateListDrawable states = new StateListDrawable();
        states.addState(new int[]{android.R.attr.state_focused}, focused);
        states.addState(new int[]{android.R.attr.state_pressed}, focused);
        states.addState(new int[]{}, normal);
        return states;
    }

    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);

        String ua = settings.getUserAgentString();
        if (ua != null) {
            settings.setUserAgentString(
                ua.replace("; wv)", ")")
                  .replace("; wv;", ";")
                  .replace("; wv", "")
            );
        }

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        webView.setWebViewClient(new WalledGardenWebViewClient());
        webView.setWebChromeClient(new TvWebChromeClient());
    }

    private void loadHome() {
        mainFrameFailed = false;
        errorOverlay.setVisibility(View.GONE);
        splashOverlay.setAlpha(1f);
        splashOverlay.setVisibility(View.VISIBLE);
        webView.setVisibility(View.VISIBLE);
        webView.loadUrl(BuildConfig.APP_URL);
    }

    private void showErrorState(String message) {
        mainFrameFailed = true;
        splashOverlay.setVisibility(View.GONE);
        webView.setVisibility(View.INVISIBLE);
        errorBodyText.setText(message);
        errorOverlay.setVisibility(View.VISIBLE);
        retryButton.requestFocus();
    }

    private boolean isAllowedMainUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isEmpty()) {
            return false;
        }
        Uri uri = Uri.parse(rawUrl);
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (scheme == null || host == null) {
            return false;
        }
        return "https".equalsIgnoreCase(scheme)
            && BuildConfig.ALLOWED_HOST.equalsIgnoreCase(host);
    }

    private boolean isTelevisionMode() {
        UiModeManager uiModeManager = (UiModeManager) getSystemService(Context.UI_MODE_SERVICE);
        if (uiModeManager != null &&
            uiModeManager.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION) {
            return true;
        }
        int uiMask = getResources().getConfiguration().uiMode & Configuration.UI_MODE_TYPE_MASK;
        return uiMask == Configuration.UI_MODE_TYPE_TELEVISION;
    }

    private final class WalledGardenWebViewClient extends WebViewClient {

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (!request.isForMainFrame()) {
                return false;
            }
            String url = request.getUrl() != null ? request.getUrl().toString() : "";
            return !isAllowedMainUrl(url);
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            super.onPageStarted(view, url, favicon);
            if (isAllowedMainUrl(url)) {
                mainFrameFailed = false;
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            CookieManager.getInstance().flush();

            if (mainFrameFailed || !isAllowedMainUrl(url)) {
                return;
            }

            errorOverlay.setVisibility(View.GONE);
            webView.setVisibility(View.VISIBLE);
            webView.requestFocus();

            if (splashOverlay.getVisibility() == View.VISIBLE) {
                splashOverlay.animate()
                    .alpha(0f)
                    .setDuration(220L)
                    .withEndAction(new Runnable() {
                        @Override
                        public void run() {
                            splashOverlay.setVisibility(View.GONE);
                        }
                    })
                    .start();
            }

            if (isTelevisionMode()) {
                String tvBootstrapJs =
                    "(function(){" +
                    "  document.documentElement.setAttribute('data-input-mode','tv');" +
                    "  setTimeout(function(){" +
                    "    var cur = document.activeElement;" +
                    "    if (!cur || cur === document.body || cur === document.documentElement) {" +
                    "      var candidates = document.querySelectorAll('[data-tv-focusable=\"true\"]');" +
                    "      for (var i = 0; i < candidates.length; i++) {" +
                    "        var el = candidates[i];" +
                    "        var rect = el.getBoundingClientRect();" +
                    "        if (rect.width > 0 && rect.height > 0 && !el.disabled) {" +
                    "          el.focus();" +
                    "          break;" +
                    "        }" +
                    "      }" +
                    "    }" +
                    "  }, 160);" +
                    "})();";
                view.evaluateJavascript(tvBootstrapJs, null);
            }
        }

        @Override
        public void onReceivedError(
            WebView view,
            WebResourceRequest request,
            WebResourceError error
        ) {
            super.onReceivedError(view, request, error);
            if (!request.isForMainFrame()) {
                return;
            }
            showErrorState("網絡暫時未能連線，請確認電視已連上屋企 Wi-Fi 後再試。");
        }

        @Override
        public void onReceivedHttpError(
            WebView view,
            WebResourceRequest request,
            WebResourceResponse errorResponse
        ) {
            super.onReceivedHttpError(view, request, errorResponse);
            if (!request.isForMainFrame()) {
                return;
            }
            int code = errorResponse.getStatusCode();
            if (code == 403) {
                showErrorState("目前地區暫時受限（HTTP 403）。請確認電視冇開啟 VPN，並使用澳門網絡連線。");
            } else if (code >= 400) {
                showErrorState(
                    String.format(Locale.US, "伺服器暫時未能回應（HTTP %d），請稍後按「重新連線」。", code)
                );
            }
        }
    }

    private final class TvWebChromeClient extends WebChromeClient {

        @Override
        public Bitmap getDefaultVideoPoster() {
            return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
        }

        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (customView != null) {
                onHideCustomView();
            }
            customView = view;
            customViewCallback = callback;
            customViewContainer.addView(
                view,
                new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            );
            customViewContainer.setVisibility(View.VISIBLE);
            webView.setVisibility(View.GONE);
            applyImmersiveFullscreen();
        }

        @Override
        public void onHideCustomView() {
            if (customView == null) {
                return;
            }
            customViewContainer.setVisibility(View.GONE);
            customViewContainer.removeView(customView);
            customView = null;
            if (customViewCallback != null) {
                customViewCallback.onCustomViewHidden();
                customViewCallback = null;
            }
            webView.setVisibility(View.VISIBLE);
            webView.requestFocus();
            applyImmersiveFullscreen();
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getAction() == KeyEvent.ACTION_DOWN &&
            customView == null &&
            errorOverlay.getVisibility() != View.VISIBLE &&
            splashOverlay.getVisibility() != View.VISIBLE) {
            int keyCode = event.getKeyCode();
            if (keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) {
                dispatchWindowKey("MediaPlayPause");
                return true;
            } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PLAY) {
                dispatchWindowKey("MediaPlay");
                return true;
            } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PAUSE) {
                dispatchWindowKey("MediaPause");
                return true;
            } else if (keyCode == KeyEvent.KEYCODE_DPAD_CENTER) {
                // Allow normal button/input clicks first, plus ensure OK toggles pause while watching
                boolean handled = super.dispatchKeyEvent(event);
                String playerEnterJs =
                    "(function(){" +
                    "  var el = document.activeElement;" +
                    "  var tag = el ? el.tagName : '';" +
                    "  if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'A') return;" +
                    "  if (document.querySelector('.kid-player-overlay')) {" +
                    "    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));" +
                    "  }" +
                    "})();";
                webView.evaluateJavascript(playerEnterJs, null);
                return handled;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    private void dispatchWindowKey(String key) {
        if (webView == null) return;
        String safeKey = key.replace("'", "");
        String js = String.format(
            Locale.US,
            "window.dispatchEvent(new KeyboardEvent('keydown', { key: '%s', bubbles: true, cancelable: true }));",
            safeKey
        );
        webView.evaluateJavascript(js, null);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (customView != null) {
            WebChromeClient chrome = webView.getWebChromeClient();
            if (chrome != null) {
                chrome.onHideCustomView();
            }
            return;
        }

        if (errorOverlay.getVisibility() == View.VISIBLE ||
            splashOverlay.getVisibility() == View.VISIBLE ||
            webView == null) {
            handleDoubleBackExit();
            return;
        }

        String backScript =
            "(function(){" +
            "  if (document.querySelector('.kid-player-overlay') || document.querySelector('.gate-backdrop')) {" +
            "    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));" +
            "    return 'handled';" +
            "  }" +
            "  var exitParent = document.getElementById('btn-exit-parent');" +
            "  if (exitParent) {" +
            "    exitParent.click();" +
            "    return 'handled';" +
            "  }" +
            "  return 'home';" +
            "})();";

        webView.evaluateJavascript(backScript, value -> {
            if (value != null && value.contains("handled")) {
                return;
            }
            handleDoubleBackExit();
        });
    }

    private void handleDoubleBackExit() {
        long now = SystemClock.uptimeMillis();
        if (now - lastBackPressAt <= BACK_EXIT_WINDOW_MS) {
            finish();
        } else {
            lastBackPressAt = now;
            Toast.makeText(this, "再按一次返回鍵退出「乖乖睇」", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveFullscreen();
        }
    }

    @SuppressWarnings("deprecation")
    private void applyImmersiveFullscreen() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                controller.setSystemBarsBehavior(
                    WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                );
            }
        } else {
            View decor = getWindow().getDecorView();
            decor.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_FULLSCREEN
            );
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
        applyImmersiveFullscreen();
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
        if (webView != null) {
            webView.onPause();
        }
    }

    @Override
    protected void onStop() {
        super.onStop();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            ViewGroup parent = (ViewGroup) webView.getParent();
            if (parent != null) {
                parent.removeView(webView);
            }
            webView.stopLoading();
            webView.setWebChromeClient(null);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
            )
        );
    }
}
