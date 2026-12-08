package pk.raahi.sindh;

import android.content.Intent;
import android.net.Uri;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public final class RideClient extends WebViewClient {
    static final String ORIGIN = "https://raahi-sindh-intercity.rameezcs42.chatgpt.site";
    static final String HOME = "file:///android_asset/start.html";

    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        return shouldOverrideUrlLoading(view, request.getUrl().toString());
    }

    @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
        if (url.equals(ORIGIN + "/pair") || url.startsWith(ORIGIN + "/signin-with-chatgpt?") || url.startsWith("tel:")) {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            if (intent.resolveActivity(view.getContext().getPackageManager()) != null) {
                view.getContext().startActivity(intent);
            }
            return true;
        }
        return !(url.startsWith(ORIGIN + "/") || url.equals(HOME) || url.equals(HOME + "?connection=1"));
    }

    @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        if (request.isForMainFrame() && request.getUrl().toString().startsWith(ORIGIN + "/")) {
            view.loadUrl(HOME + "?connection=1");
        }
    }
}
