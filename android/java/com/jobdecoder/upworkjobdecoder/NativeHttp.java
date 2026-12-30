package com.jobdecoder.upworkjobdecoder;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Makes the web requests for the app (a WebView page may not call AI services directly).
 * Headers travel as lines: name, value, name, value. Plain Java, so it is tested on a normal JVM.
 */
public class NativeHttp {
    public interface Done {
        /** status 0 means the request never got an answer; body then holds the reason. */
        void done(String id, int status, String headers, String body);
    }

    private final ExecutorService pool = Executors.newCachedThreadPool();
    private final Map<String, HttpURLConnection> open = new ConcurrentHashMap<String, HttpURLConnection>();
    private final boolean httpsOnly;
    private final Done done;

    public NativeHttp(boolean httpsOnly, Done done) {
        this.httpsOnly = httpsOnly;
        this.done = done;
    }

    /**
     * The one plain-http request the app may make: syncing with your own computer on the home network.
     * The content is already encrypted with the pairing code.
     */
    public static boolean isHomeSync(URL u) {
        if (!"http".equals(u.getProtocol()) || !"/sync".equals(u.getPath()) || u.getUserInfo() != null || u.getQuery() != null) return false;
        String[] p = u.getHost().split("\\.", -1);
        if (p.length != 4) return false;
        int[] n = new int[4];
        for (int i = 0; i < 4; i++) {
            if (!p[i].matches("[0-9]{1,3}")) return false;
            n[i] = Integer.parseInt(p[i]);
            if (n[i] > 255) return false;
        }
        return n[0] == 10 || (n[0] == 192 && n[1] == 168) || (n[0] == 172 && n[1] >= 16 && n[1] <= 31) || (n[0] == 169 && n[1] == 254);
    }

    public void start(final String id, final String method, final String url, final String headers, final String body) {
        pool.execute(new Runnable() {
            public void run() {
                HttpURLConnection c = null;
                try {
                    URL u = new URL(url);
                    boolean home = isHomeSync(u);
                    if (httpsOnly && !home && !"https".equals(u.getProtocol())) throw new IOException("Only https addresses are allowed");
                    c = (HttpURLConnection) u.openConnection();
                    open.put(id, c);
                    c.setConnectTimeout(home ? 6000 : 30000);
                    c.setReadTimeout(150000);
                    c.setInstanceFollowRedirects(!home);
                    c.setRequestMethod(method);
                    String[] h = headers.length() == 0 ? new String[0] : headers.split("\n", -1);
                    for (int i = 0; i + 1 < h.length; i += 2) c.setRequestProperty(h[i], h[i + 1]);
                    if (body != null && body.length() > 0) {
                        byte[] bytes = body.getBytes("UTF-8");
                        c.setDoOutput(true);
                        OutputStream out = c.getOutputStream();
                        out.write(bytes);
                        out.close();
                    }
                    int status = c.getResponseCode();
                    InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                    String text = "";
                    if (in != null) {
                        text = new String(NativeFiles.readAll(in, 8 * 1024 * 1024), "UTF-8");
                        in.close();
                    }
                    StringBuilder sb = new StringBuilder();
                    for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) {
                        if (e.getKey() == null || e.getValue().isEmpty()) continue;
                        sb.append(e.getKey()).append('\n').append(e.getValue().get(0)).append('\n');
                    }
                    done.done(id, status, sb.toString(), text);
                } catch (Exception e) {
                    done.done(id, 0, "", String.valueOf(e.getMessage()));
                } finally {
                    open.remove(id);
                    if (c != null) c.disconnect();
                }
            }
        });
    }

    public void abort(String id) {
        final HttpURLConnection c = open.remove(id);
        if (c != null) pool.execute(new Runnable() {
            public void run() {
                c.disconnect();
            }
        });
    }
}
