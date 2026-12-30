package com.jobdecoder.upworkjobdecoder;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** One screen: a WebView that shows the app, plus the few things only Android can do. */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String KEY_ALIAS = "ujd-secrets";
    private static final int SAVE_FILE = 1;

    private WebView web;
    private NativeHttp http;
    private NativeFiles files;
    private String pendingId;
    private String pendingText;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        files = new NativeFiles(new File(getFilesDir(), "app"));
        http = new NativeHttp(true, new NativeHttp.Done() {
            public void done(String id, int status, String headers, String body) {
                js("window.__native&&window.__native.http(" + q(id) + "," + status + "," + q(headers) + "," + q(body) + ")");
            }
        });

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0d1117"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
                return asset(Uri.parse(url));
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (HOST.equals(Uri.parse(url).getHost())) return false;
                open(url);
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Native");
        setContentView(web);
        web.loadUrl("https://" + HOST + "/index.html");
    }

    /** The page and its scripts come from inside the APK; nothing else is ever loaded into the WebView. */
    private WebResourceResponse asset(Uri uri) {
        String path = uri.getPath();
        if (HOST.equals(uri.getHost()) && path != null && !path.contains("..")) {
            String type = path.endsWith(".html") ? "text/html" : path.endsWith(".js") ? "application/javascript" : path.endsWith(".css") ? "text/css" : "application/octet-stream";
            try {
                return new WebResourceResponse(type, "UTF-8", getAssets().open("www" + path));
            } catch (IOException ignored) {
                // falls through to the empty answer
            }
        }
        return new WebResourceResponse("text/plain", "UTF-8", new ByteArrayInputStream(new byte[0]));
    }

    private static String q(String s) {
        return s == null ? "null" : JSONObject.quote(s);
    }

    private void js(final String code) {
        runOnUiThread(new Runnable() {
            public void run() {
                if (web != null) web.evaluateJavascript(code, null);
            }
        });
    }

    private void open(String url) {
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (ActivityNotFoundException ignored) {
            // no browser installed
        }
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("!!(window.__native&&window.__native.back())", new ValueCallback<String>() {
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) moveTaskToBack(true);
            }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        js("window.__native&&window.__native.resume&&window.__native.resume()");
    }

    @Override
    protected void onPause() {
        js("window.__native&&window.__native.pause()");
        super.onPause();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != SAVE_FILE || pendingId == null) return;
        boolean ok = false;
        if (result == RESULT_OK && data != null && data.getData() != null) {
            try {
                OutputStream out = getContentResolver().openOutputStream(data.getData());
                out.write(pendingText.getBytes("UTF-8"));
                out.close();
                ok = true;
            } catch (Exception ignored) {
                ok = false;
            }
        }
        js("window.__native&&window.__native.saved(" + q(pendingId) + "," + ok + ")");
        pendingId = null;
        pendingText = null;
    }

    private SecretKey secretKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (!ks.containsAlias(KEY_ALIAS)) {
            KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            gen.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build());
            gen.generateKey();
        }
        return (SecretKey) ks.getKey(KEY_ALIAS, null);
    }

    /** Methods the page can call (window.Native). Only our own bundled page is ever loaded. */
    private class Bridge {
        @JavascriptInterface
        public void http(String id, String method, String url, String headers, String body) {
            http.start(id, method, url, headers, body);
        }

        @JavascriptInterface
        public void abort(String id) {
            http.abort(id);
        }

        @JavascriptInterface
        public String read(String path) {
            return files.read(path);
        }

        @JavascriptInterface
        public boolean write(String path, String data) {
            return files.write(path, data);
        }

        @JavascriptInterface
        public boolean rename(String from, String to) {
            return files.rename(from, to);
        }

        @JavascriptInterface
        public boolean remove(String path) {
            return files.remove(path);
        }

        @JavascriptInterface
        public boolean exists(String path) {
            return files.exists(path);
        }

        /** AES-GCM with a key that never leaves the Android Keystore. Returns "" if it fails. */
        @JavascriptInterface
        public String encrypt(String text) {
            try {
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.ENCRYPT_MODE, secretKey());
                byte[] iv = c.getIV();
                byte[] sealed = c.doFinal(text.getBytes("UTF-8"));
                byte[] all = new byte[1 + iv.length + sealed.length];
                all[0] = (byte) iv.length;
                System.arraycopy(iv, 0, all, 1, iv.length);
                System.arraycopy(sealed, 0, all, 1 + iv.length, sealed.length);
                return Base64.encodeToString(all, Base64.NO_WRAP);
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public String decrypt(String data) {
            try {
                byte[] all = Base64.decode(data, Base64.NO_WRAP);
                int n = all[0];
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.DECRYPT_MODE, secretKey(), new GCMParameterSpec(128, all, 1, n));
                return new String(c.doFinal(all, 1 + n, all.length - 1 - n), "UTF-8");
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void copy(final String text) {
            runOnUiThread(new Runnable() {
                public void run() {
                    ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                    cm.setPrimaryClip(ClipData.newPlainText("Upwork Job Decoder", text));
                }
            });
        }

        @JavascriptInterface
        public void openUrl(final String url) {
            runOnUiThread(new Runnable() {
                public void run() {
                    open(url);
                }
            });
        }

        @JavascriptInterface
        public void saveFile(final String id, final String name, final String text) {
            runOnUiThread(new Runnable() {
                public void run() {
                    pendingId = id;
                    pendingText = text;
                    Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType("text/markdown");
                    i.putExtra(Intent.EXTRA_TITLE, name);
                    try {
                        startActivityForResult(i, SAVE_FILE);
                    } catch (ActivityNotFoundException e) {
                        pendingId = null;
                        js("window.__native&&window.__native.saved(" + q(id) + ",false)");
                    }
                }
            });
        }

        @JavascriptInterface
        public void theme(final String theme) {
            runOnUiThread(new Runnable() {
                public void run() {
                    int color = Color.parseColor("light".equals(theme) ? "#4f5df0" : "#0a0d12");
                    Window w = getWindow();
                    w.setStatusBarColor(color);
                    w.setNavigationBarColor(Color.parseColor("#0a0d12"));
                }
            });
        }
    }
}
