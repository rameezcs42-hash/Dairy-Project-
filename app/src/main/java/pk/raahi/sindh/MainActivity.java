package pk.raahi.sindh;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

public final class MainActivity extends Activity {
    private WebView web;

    // API 33+ path. Registered in onCreate and unregistered in onDestroy.
    // targetSdk 36 means onBackPressed() is never called on Android 16, so this
    // is the only thing keeping WebView history navigation alive there.
    private OnBackInvokedCallback backCallback;
    private QrFileChooser fileChooser;

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        fileChooser = new QrFileChooser(this);
        web.setWebChromeClient(fileChooser);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString().concat(" RaahiAndroid/1"));
        // Only the debug build gets an inspector, and only if the platform
        // allows it. A release build leaves this off so the session token in
        // localStorage cannot be read over adb.
        if (BuildConfig.WEBVIEW_DEBUG) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        web.setWebViewClient(new RideClient());
        setContentView(web);
        web.loadUrl("file:///android_asset/start.html");
        registerBackHandler();
    }

    private void registerBackHandler() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return; // below API 33: onBackPressed works
        backCallback = () -> {
            if (web.canGoBack()) web.goBack();
            else finish();
        };
        getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
            OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
    }

    @Override protected void onDestroy() {
        if (backCallback != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
            backCallback = null;
        }
        if (fileChooser != null) { fileChooser.cancel(); fileChooser = null; }
        if (web != null) web.destroy();
        super.onDestroy();
    }

    @Override @SuppressWarnings("deprecation")
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        // Do not call super: WebChromeClient does not dispatch here, we own the result.
        if (fileChooser == null || !fileChooser.handleResult(requestCode, resultCode, data)) {
            super.onActivityResult(requestCode, resultCode, data);
        }
    }

    // API 26-32 path. Deprecated at compile time but still required at runtime
    // for those versions, and harmless on newer ones.
    @Override @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            super.onBackPressed();
            return;
        }
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}
