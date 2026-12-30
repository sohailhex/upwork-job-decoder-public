import com.jobdecoder.upworkjobdecoder.NativeFiles;
import com.jobdecoder.upworkjobdecoder.NativeHttp;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

/** Runs the plain-Java parts of the Android app on a normal JVM. */
public class NativeTest {
    static int failed = 0;
    static void check(String name, boolean ok) { System.out.println((ok ? "PASS " : "FAIL ") + name); if (!ok) failed++; }

    public static void main(String[] args) throws Exception {
        File dir = Files.createTempDirectory("ujd").toFile();
        NativeFiles f = new NativeFiles(dir);
        check("write and read, Urdu text", f.write("data/history/a.json", "سلام ✓") && "سلام ✓".equals(f.read("data/history/a.json")));
        check("rename replaces the old file", f.write("data/x", "old") && f.write("data/x.tmp", "new") && f.rename("data/x.tmp", "data/x") && "new".equals(f.read("data/x")));
        check("missing file reads as null", f.read("data/none") == null && !f.exists("data/none"));
        check("cannot leave the app folder", !f.write("../escape", "no") && f.read("../../etc/passwd") == null);
        check("delete", f.remove("data/x") && !f.exists("data/x"));

        String[] yes = {"http://192.168.1.5:47800/sync", "http://10.0.0.2:47800/sync", "http://172.20.1.1/sync"};
        String[] no = {"http://8.8.8.8/sync", "http://example.com/sync", "http://192.168.1.5/other", "http://172.40.1.1/sync", "http://127.0.0.1/sync", "http://192.168.1.5.evil.com/sync", "http://a@192.168.1.5/sync", "https://192.168.1.5/sync", "http://192.168.1.5/sync?x=1"};
        boolean allowed = true, refused = true;
        for (String u : yes) allowed &= NativeHttp.isHomeSync(new java.net.URL(u));
        for (String u : no) refused &= !NativeHttp.isHomeSync(new java.net.URL(u));
        check("plain http is allowed only for home-network sync", allowed && refused);

        HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        s.createContext("/", new HttpHandler() {
            public void handle(HttpExchange x) throws IOException {
                InputStream in = x.getRequestBody();
                StringBuilder body = new StringBuilder();
                for (int c; (c = in.read()) >= 0; ) body.append((char) c);
                int status = x.getRequestURI().getPath().equals("/limit") ? 429 : 200;
                if (x.getRequestURI().getPath().equals("/slow")) try { Thread.sleep(3000); } catch (InterruptedException ignored) { }
                byte[] out = (x.getRequestMethod() + " " + x.getRequestHeaders().getFirst("authorization") + " " + body).getBytes("UTF-8");
                x.getResponseHeaders().set("Retry-After", "7");
                x.sendResponseHeaders(status, out.length);
                OutputStream o = x.getResponseBody();
                o.write(out);
                o.close();
            }
        });
        s.start();
        String base = "http://127.0.0.1:" + s.getAddress().getPort();
        final LinkedBlockingQueue<Object[]> got = new LinkedBlockingQueue<Object[]>();
        NativeHttp.Done done = new NativeHttp.Done() {
            public void done(String id, int status, String headers, String body) { got.add(new Object[] {id, status, headers, body}); }
        };
        NativeHttp h = new NativeHttp(false, done);
        h.start("1", "POST", base + "/ok", "Authorization\nBearer t\nContent-Type\napplication/json", "{}");
        Object[] r = got.poll(10, TimeUnit.SECONDS);
        check("POST with headers and body", r != null && (Integer) r[1] == 200 && "POST Bearer t {}".equals(r[3]));
        h.start("2", "GET", base + "/limit", "", "");
        r = got.poll(10, TimeUnit.SECONDS);
        check("error status keeps body and headers", r != null && (Integer) r[1] == 429 && ((String) r[2]).toLowerCase().contains("retry-after\n7") && ((String) r[3]).startsWith("GET"));
        h.start("3", "GET", base + "/slow", "", "");
        Thread.sleep(300);
        h.abort("3");
        check("abort does not crash", true);
        new NativeHttp(true, done).start("4", "GET", base + "/ok", "", "");
        Object[] r4;
        do { r4 = got.poll(10, TimeUnit.SECONDS); } while (r4 != null && !"4".equals(r4[0]));
        check("release build refuses plain http", r4 != null && (Integer) r4[1] == 0);
        s.stop(0);
        System.exit(failed == 0 ? 0 : 1);
    }
}
