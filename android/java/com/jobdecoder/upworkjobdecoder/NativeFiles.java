package com.jobdecoder.upworkjobdecoder;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;

/** The app's private data files. Plain Java, so it is also tested on a normal JVM. */
public class NativeFiles {
    private final File root;

    public NativeFiles(File root) {
        this.root = root;
        root.mkdirs();
    }

    private File file(String path) throws IOException {
        File f = new File(root, path);
        String base = root.getCanonicalPath() + File.separator;
        if (!f.getCanonicalPath().startsWith(base)) throw new IOException("Path outside app data");
        return f;
    }

    static byte[] readAll(InputStream in, int max) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) {
            out.write(buf, 0, n);
            if (out.size() > max) throw new IOException("Too large");
        }
        return out.toByteArray();
    }

    public synchronized String read(String path) {
        try {
            File f = file(path);
            if (!f.isFile()) return null;
            InputStream in = new FileInputStream(f);
            try {
                return new String(readAll(in, 32 * 1024 * 1024), "UTF-8");
            } finally {
                in.close();
            }
        } catch (IOException e) {
            return null;
        }
    }

    public synchronized boolean write(String path, String data) {
        try {
            File f = file(path);
            f.getParentFile().mkdirs();
            FileOutputStream out = new FileOutputStream(f);
            try {
                out.write(data.getBytes("UTF-8"));
                out.getFD().sync();
            } finally {
                out.close();
            }
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    public synchronized boolean rename(String from, String to) {
        try {
            return file(from).renameTo(file(to));
        } catch (IOException e) {
            return false;
        }
    }

    public synchronized boolean remove(String path) {
        try {
            return file(path).delete();
        } catch (IOException e) {
            return false;
        }
    }

    public synchronized boolean exists(String path) {
        try {
            return file(path).exists();
        } catch (IOException e) {
            return false;
        }
    }
}
