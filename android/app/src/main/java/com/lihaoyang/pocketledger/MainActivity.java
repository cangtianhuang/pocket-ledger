package com.lihaoyang.pocketledger;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int MAX_IMPORT_BYTES = 30 * 1024 * 1024;
    private static final String ACTION_QUICK_ADD = "com.lihaoyang.pocketledger.ACTION_QUICK_ADD";
    private static final String ACTION_QUICK_IMPORT = "com.lihaoyang.pocketledger.ACTION_QUICK_IMPORT";

    private volatile String pendingFileJson = null;
    private volatile String pendingShortcut = null;
    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private ActivityResultLauncher<Intent> authLauncher;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        authLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                boolean ok = result.getResultCode() == Activity.RESULT_OK;
                dispatchWebEvent("window.dispatchEvent(new CustomEvent('pocketledger-auth-result', { detail: { ok: " + ok + " } }));");
            }
        );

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

    private void dispatchWebEvent(String script) {
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().post(() ->
                getBridge().getWebView().evaluateJavascript(script, null)
            );
        }
    }

    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (ACTION_QUICK_ADD.equals(action)) {
            pendingShortcut = "quick_add";
            dispatchWebEvent("window.dispatchEvent(new Event('pocketledger-shortcut'));");
            return;
        }
        if (ACTION_QUICK_IMPORT.equals(action)) {
            pendingShortcut = "import";
            dispatchWebEvent("window.dispatchEvent(new Event('pocketledger-shortcut'));");
            return;
        }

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

            dispatchWebEvent("window.dispatchEvent(new Event('pocketledger-external-file'));");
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

        @JavascriptInterface
        public String consumePendingShortcut() {
            String s = pendingShortcut;
            pendingShortcut = null;
            return s;
        }

        @JavascriptInterface
        public boolean canUseDeviceAuth() {
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            return km != null && km.isDeviceSecure();
        }

        @JavascriptInterface
        @SuppressWarnings("deprecation")
        public boolean requestDeviceAuth() {
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            if (km == null || !km.isDeviceSecure()) return false;
            Intent intent = km.createConfirmDeviceCredentialIntent("解锁简账", "验证锁屏指纹、面容或密码以进入账本");
            if (intent == null) return false;
            runOnUiThread(() -> authLauncher.launch(intent));
            return true;
        }

        @JavascriptInterface
        public void setPrivacyScreen(boolean enabled) {
            runOnUiThread(() -> {
                if (enabled) {
                    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                } else {
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
                }
            });
        }
    }
}
