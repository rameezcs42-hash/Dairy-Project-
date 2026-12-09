package pk.raahi.sindh;

import android.content.Intent;
import android.net.Uri;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Keeps navigation inside the app.
 *
 * Accounts are phone number + PIN, handled entirely by the page against
 * BuildConfig.API_ORIGIN, so there is no browser sign-in to hand off to any
 * more. The only thing we hand out of the WebView is a phone dialler link.
 */
public final class RideClient extends WebViewClient {
    static final String ORIGIN = BuildConfig.API_ORIGIN;
    static final String HOME = "file:///android_asset/start.html";

    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        return shouldOverrideUrlLoading(view, request.getUrl().toString());
    }

    @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
        if (url.startsWith("tel:")) {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            if (intent.resolveActivity(view.getContext().getPackageManager()) != null) {
                view.getContext().startActivity(intent);
            }
            return true;
        }
        // Everything served by our own API origin - the APK download, the
        // privacy page - is a real page the user asked for, so hand it to the
        // system browser rather than loading it inside the app shell.
        if (url.startsWith(ORIGIN + "/")) {
            try {
                view.getContext().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (Exception ignored) {
                // No browser installed; leaving the WebView alone is the safe fallback.
            }
            return true;
        }
        return !(url.equals(HOME) || url.equals(HOME + "?connection=1") || url.startsWith("about:"));
    }

    @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        // The page ships inside the APK, so this only fires if the asset is
        // missing - a broken build. Show the connection screen, which can retry.
        if (request.isForMainFrame() && !request.getUrl().toString().startsWith("file://")) {
            view.loadUrl(HOME + "?connection=1");
        }
    }
}
