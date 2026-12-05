package com.lihaoyang.pocketledger;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int MAX_IMPORT_BYTES = 30 * 1024 * 1024;
    private volatile String pendingFileJson = null;
    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.addJavascriptInterface(new NativeBridge(), "PocketLedgerNative");
        }
        handleIncomingIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    @Override
    public void onDestroy() {
        ioExecutor.shutdownNow();
        super.onDestroy();
    }

    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        Uri uri = null;
        if (Intent.ACTION_VIEW.equals(action)) {
            uri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(action)) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                uri = intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
            } else {
                @SuppressWarnings("deprecation")
                Uri legacyUri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                uri = legacyUri;
            }
        }
        if (uri == null) return;

        final Uri targetUri = uri;
        ioExecutor.execute(() -> {
            try {
                String fileName = queryDisplayName(targetUri);
                byte[] bytes = readUriBytes(targetUri);
                JSONObject obj = new JSONObject();
                obj.put("fileName", fileName);
                obj.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                pendingFileJson = obj.toString();
            } catch (Exception e) {
                try {
                    JSONObject errObj = new JSONObject();
                    errObj.put("fileName", "外部分享文件");
                    errObj.put("error", e.getMessage() != null ? e.getMessage() : "读取外部文件失败");
                    pendingFileJson = errObj.toString();
                } catch (Exception ignored) {
                    pendingFileJson = null;
                }
            }

            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().post(() ->
                    getBridge().getWebView().evaluateJavascript(
                        "window.dispatchEvent(new Event('pocketledger-external-file'));",
                        null
                    )
                );
            }
        });
    }

    private String queryDisplayName(Uri uri) {
        String name = null;
        if ("content".equalsIgnoreCase(uri.getScheme())) {
            try (Cursor cursor = getContentResolver().query(uri, null, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (idx >= 0) {
                        name = cursor.getString(idx);
                    }
                }
            } catch (Exception ignored) {
            }
        }
        if (name == null || name.isBlank()) {
            String last = uri.getLastPathSegment();
            name = (last != null && !last.isBlank()) ? last : "imported_bill";
        }
        return name;
    }

    private byte[] readUriBytes(Uri uri) throws Exception {
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) {
                throw new IllegalStateException("无法打开外部文件流");
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int total = 0;
            int n;
            while ((n = in.read(buf)) != -1) {
                total += n;
                if (total > MAX_IMPORT_BYTES) {
                    throw new IllegalArgumentException("文件超过 30MB 上限");
                }
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        }
    }

    private class NativeBridge {
        @JavascriptInterface
        public String consumePendingFile() {
            String payload = pendingFileJson;
            pendingFileJson = null;
            return payload;
        }
    }
}
