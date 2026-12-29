package com.weltspace.schedulebuddy;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.core.content.FileProvider;
import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;

/**
 * 纯离线壳：整个前端打包在 assets/www/，通过 WebViewAssetLoader 以
 * https://appassets.androidplatform.net/assets/ 的正规 origin 加载
 * （IndexedDB / localStorage 在 file:// 下不可靠，必须用这种方式）。
 *
 * 数据（IndexedDB：日程、备忘录、设置、背景图、AI Key）全部存在
 * APP 私有空间 /data/data/com.weltspace.schedulebuddy/，只有卸载才会清掉。
 *
 * 与网页的桥（window.AndroidBridge）：
 * - shareSync(fileName, json)：导出同步包 → 系统分享面板（微信/QQ/保存文件）
 * - httpPostAsync(reqId, url, headers, body)：后台线程转发 AI 请求（避开 WebView CORS）。
 * - 微信里"用其他应用打开→日程助手"：ACTION_SEND/VIEW 收到 json，
 *   base64 注入 window.__sbReceiveSharedFile，走网页端原有的防呆导入流程。
 */
public class MainActivity extends Activity {

    private WebView web;
    private WebViewAssetLoader assetLoader;
    private byte[] pendingShared = null;   // 从微信等收到的待导入同步包
    private boolean pageReady = false;
    private ValueCallback<Uri[]> fileCallback;   // <input type=file> 回调

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        assetLoader = new WebViewAssetLoader.Builder()
                .setDomain("appassets.androidplatform.net")
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        // 扫码同步：允许页面（https://appassets.androidplatform.net）访问电脑局域网 http:// 临时同步服务
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if ("appassets.androidplatform.net".equals(u.getHost())) return false;
                // 外部链接（如仓库主页）交给系统浏览器
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception ignored) { }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                // 告诉页面"你在独立 APK 里"（比 JS 桥注入时机更可靠），隐藏电脑端专属入口等
                view.evaluateJavascript(
                        "document.body.classList.add('apk-mode')", null);
                injectSharedFile();   // 若是带着微信收到的文件冷启动进来的
            }
        });

        // <input type="file">（换背景图 / 导入同步包）必须由原生实现文件选择器，
        // 否则点了毫无反应
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    Intent pick = params.createIntent();
                    // 默认定位到系统下载目录（微信收到的文件多在 Download/WeiXin）
                    pick.putExtra("android.provider.extra.INITIAL_URI",
                            Uri.parse("content://com.android.externalstorage.documents/document/primary%3ADownload"));
                    startActivityForResult(pick, FILE_PICK_REQUEST);
                    return true;
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
            }
        });

        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
        web.loadUrl("https://appassets.androidplatform.net/assets/www/index.html");

        handleSendIntent(getIntent());
    }

    private static final int FILE_PICK_REQUEST = 100;

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_PICK_REQUEST && fileCallback != null) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                results = new Uri[]{ data.getData() };
            }
            fileCallback.onReceiveValue(results);
            fileCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleSendIntent(intent);
    }

    /** 微信"用其他应用打开"（ACTION_SEND 带 EXTRA_STREAM）或文件管理器"打开方式"（ACTION_VIEW content://） */
    private void handleSendIntent(Intent intent) {
        if (intent == null) return;
        Uri stream = null;
        if (Intent.ACTION_SEND.equals(intent.getAction()) && intent.hasExtra(Intent.EXTRA_STREAM)) {
            stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        } else if (Intent.ACTION_VIEW.equals(intent.getAction())
                && "content".equals(intent.getScheme())) {
            stream = intent.getData();
        }
        if (stream == null) return;
        try (InputStream in = getContentResolver().openInputStream(stream)) {
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int n;
            while ((n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
            pendingShared = buf.toByteArray();
            injectSharedFile();   // 页面已就绪就直接注入，否则等 onPageFinished
        } catch (Exception e) {
            Toast.makeText(this, "读取文件失败：" + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void injectSharedFile() {
        if (pendingShared == null || !pageReady || web == null) return;
        byte[] data = pendingShared;
        pendingShared = null;
        final String b64 = Base64.encodeToString(data, Base64.NO_WRAP);
        runOnUiThread(() -> web.evaluateJavascript(
                "window.__sbReceiveSharedFile && window.__sbReceiveSharedFile('" + b64 + "');", null));
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    private class Bridge {
        /**
         * 本地 AI 请求转发：WebView 里的 fetch 直连第三方 AI 接口会触发 CORS 预检，
         * 而智谱等网关的 OPTIONS 响应不带 Access-Control-Allow-*，会被浏览器拦截报网络错误。
         * 走原生 HttpURLConnection 不受 CORS 限制（返回 {"status":200,"body":"..."} 或 {"error":"..."}）。
         */
        private String doHttpPost(String urlStr, String headersJson, String body) {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(60000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                JSONObject hj = new JSONObject(headersJson == null || headersJson.isEmpty() ? "{}" : headersJson);
                Iterator<String> keys = hj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    String v = hj.optString(k, "");
                    if (v != null && !v.isEmpty()) conn.setRequestProperty(k, v);
                }
                byte[] payload = (body == null ? "" : body).getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(payload);
                }
                int status = conn.getResponseCode();
                InputStream is = (status >= 200 && status < 400) ? conn.getInputStream() : conn.getErrorStream();
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                if (is != null) {
                    try (InputStream in = is) {
                        byte[] chunk = new byte[8192];
                        int n;
                        while ((n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
                    }
                }
                JSONObject res = new JSONObject();
                res.put("status", status);
                res.put("body", new String(buf.toByteArray(), StandardCharsets.UTF_8));
                return res.toString();
            } catch (Exception e) {
                JSONObject res = new JSONObject();
                try {
                    String msg = e.getMessage();
                    res.put("error", msg == null ? e.getClass().getSimpleName() : msg);
                } catch (Exception ignored) { }
                return res.toString();
            } finally {
                if (conn != null) conn.disconnect();
            }
        }

        /**
         * 异步版本：立即返回，后台线程发请求，完成后通过 window.__sbNativeHttpDone(reqId, resultJson) 回调。
         * 同步 @JavascriptInterface 会阻塞 WebView 的 JS 线程，AI 请求耗时长会导致整个界面卡死，所以必须异步。
         */
        @JavascriptInterface
        public void httpPostAsync(final String reqId, final String urlStr,
                                  final String headersJson, final String body) {
            new Thread(() -> {
                final String result = doHttpPost(urlStr, headersJson, body);
                runOnUiThread(() -> {
                    try {
                        if (web == null) return;
                        String js = "window.__sbNativeHttpDone && window.__sbNativeHttpDone("
                                + JSONObject.quote(reqId) + "," + JSONObject.quote(result) + ");";
                        web.evaluateJavascript(js, null);
                    } catch (Exception ignored) { }
                });
            }, "sb-http-" + reqId).start();
        }

        /** 导出同步包：写入 cache 后经 FileProvider 调系统分享面板 */
        @JavascriptInterface
        public void shareSync(String fileName, String json) {
            try {
                File dir = new File(getCacheDir(), "shared");
                if (!dir.exists()) dir.mkdirs();
                File f = new File(dir, fileName);
                try (OutputStream os = new FileOutputStream(f)) {
                    os.write(json.getBytes(StandardCharsets.UTF_8));
                }
                Uri uri = FileProvider.getUriForFile(MainActivity.this,
                        getPackageName() + ".fileprovider", f);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("application/json");
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                runOnUiThread(() -> startActivity(Intent.createChooser(send, "分享同步包")));
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this,
                        "分享失败：" + e.getMessage(), Toast.LENGTH_LONG).show());
            }
        }
    }
}
