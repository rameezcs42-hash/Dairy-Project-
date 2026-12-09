package pk.raahi.sindh;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;

/**
 * Bridges the page's <input type="file"> to the system file picker.
 *
 * Without this, tapping "QR image chunein" in the operator panel does nothing:
 * a WebView silently drops file chooser requests unless the embedder answers
 * onShowFileChooser(). The base64 paste path worked, file upload did not.
 */
final class QrFileChooser extends WebChromeClient {
    static final int REQUEST_CODE = 4101;

    private final Activity activity;
    private ValueCallback<Uri[]> pending;

    QrFileChooser(Activity activity) {
        this.activity = activity;
    }

    @Override
    public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                     FileChooserParams params) {
        // A previous picker is still open; drop the stale callback instead of leaking it.
        if (pending != null) {
            pending.onReceiveValue(null);
            pending = null;
        }
        pending = callback;
        try {
            Intent intent = params.createIntent();
            // Only offer image sources - the file input accepts images only.
            intent.setType("image/*");
            activity.startActivityForResult(
                Intent.createChooser(intent, "QR image chunein"), REQUEST_CODE);
            return true;
        } catch (Exception e) {
            pending = null;
            return false;
        }
    }

    boolean handleResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != REQUEST_CODE || pending == null) return false;
        Uri[] result = null;
        if (resultCode == Activity.RESULT_OK) {
            if (data != null && data.getClipData() != null) {
                int count = data.getClipData().getItemCount();
                result = new Uri[count];
                for (int i = 0; i < count; i++) {
                    result[i] = data.getClipData().getItemAt(i).getUri();
                }
            } else if (data != null && data.getData() != null) {
                result = new Uri[]{data.getData()};
            }
        }
        pending.onReceiveValue(result);
        pending = null;
        return true;
    }

    void cancel() {
        if (pending != null) {
            pending.onReceiveValue(null);
            pending = null;
        }
    }
}
