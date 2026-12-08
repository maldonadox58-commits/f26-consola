package com.f26.consola;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.ByteArrayOutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * Puente de red para la página: TCP (control UCNet) y UDP (búsqueda + medidores).
 * Los datos viajan en base64. Los eventos vuelven a JS por __f26onTcp / __f26onUdp.
 */
public class NetBridge {
    private final Activity act;
    private final WebView web;
    private final Map<Integer, Socket> tcp = new ConcurrentHashMap<>();
    private final Map<Integer, DatagramSocket> udp = new ConcurrentHashMap<>();
    private final ExecutorService writer = Executors.newSingleThreadExecutor();

    public NetBridge(Activity act, WebView web) {
        this.act = act;
        this.web = web;
    }

    private void js(final String code) {
        act.runOnUiThread(() -> web.evaluateJavascript(code, null));
    }

    private static String q(String s) {
        return JSONObject.quote(s == null ? "" : s);
    }

    private void tcpEvent(int id, Socket owner, String ev, String payload) {
        // Ignora eventos de un socket viejo (después de reconectar)
        if (owner != null && tcp.get(id) != owner) return;
        js("window.__f26onTcp&&window.__f26onTcp(" + id + "," + q(ev) + "," + q(payload) + ")");
    }

    // ---------------- TCP ----------------
    @JavascriptInterface
    public void tcpConnect(final int id, final String host, final int port) {
        Socket old = tcp.remove(id);
        closeQuiet(old);
        final Socket s = new Socket();
        tcp.put(id, s);
        Thread t = new Thread(() -> {
            try {
                atarWifi(s);
                s.setTcpNoDelay(true);
                s.setKeepAlive(true);
                s.connect(new InetSocketAddress(host, port), 5000);
                tcpEvent(id, s, "connect", "");
                InputStream in = s.getInputStream();
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) {
                    String b64 = Base64.encodeToString(buf, 0, n, Base64.NO_WRAP);
                    tcpEvent(id, s, "data", b64);
                }
            } catch (Exception e) {
                tcpEvent(id, s, "error", String.valueOf(e.getMessage()));
            } finally {
                tcpEvent(id, s, "close", "");
                closeQuiet(s);
            }
        }, "f26-tcp-" + id);
        t.setDaemon(true);
        t.start();
    }

    @JavascriptInterface
    public void tcpWrite(final int id, final String b64) {
        final Socket s = tcp.get(id);
        if (s == null) return;
        final byte[] data = Base64.decode(b64, Base64.NO_WRAP);
        writer.execute(() -> {
            try {
                if (!s.isConnected()) return;
                OutputStream out = s.getOutputStream();
                out.write(data);
                out.flush();
            } catch (Exception e) {
                tcpEvent(id, s, "error", String.valueOf(e.getMessage()));
            }
        });
    }

    @JavascriptInterface
    public void tcpClose(int id) {
        Socket s = tcp.remove(id);
        closeQuiet(s);
    }

    // ---------------- UDP ----------------
    /** Abre un puerto UDP y devuelve el número real (o -1 si falla). */
    @JavascriptInterface
    public int udpBind(final int id, int port) {
        try {
            DatagramSocket old = udp.remove(id);
            if (old != null) old.close();
            final DatagramSocket ds = new DatagramSocket(null);
            ds.setReuseAddress(true);
            ds.setBroadcast(true);
            ds.bind(new InetSocketAddress(port));
            atarWifi(ds);
            udp.put(id, ds);
            Thread t = new Thread(() -> {
                byte[] buf = new byte[65536];
                while (!ds.isClosed()) {
                    try {
                        DatagramPacket p = new DatagramPacket(buf, buf.length);
                        ds.receive(p);
                        String b64 = Base64.encodeToString(p.getData(), p.getOffset(), p.getLength(), Base64.NO_WRAP);
                        String addr = p.getAddress() != null ? p.getAddress().getHostAddress() : "";
                        js("window.__f26onUdp&&window.__f26onUdp(" + id + "," + q(b64) + "," + q(addr) + "," + p.getPort() + ")");
                    } catch (Exception e) {
                        if (ds.isClosed()) break;
                    }
                }
            }, "f26-udp-" + id);
            t.setDaemon(true);
            t.start();
            return ds.getLocalPort();
        } catch (Exception e) {
            return -1;
        }
    }

    @JavascriptInterface
    public void udpSend(final int id, final String host, final int port, final String b64) {
        final DatagramSocket ds = udp.get(id);
        if (ds == null) return;
        writer.execute(() -> {
            try {
                byte[] d = Base64.decode(b64, Base64.NO_WRAP);
                ds.send(new DatagramPacket(d, d.length, InetAddress.getByName(host), port));
            } catch (Exception ignored) { }
        });
    }

    @JavascriptInterface
    public void udpClose(int id) {
        DatagramSocket ds = udp.remove(id);
        if (ds != null) ds.close();
    }

    // ---------------- Archivos ----------------
    /** Guarda un archivo de texto en Descargas/F26-Consola. Devuelve la ruta o "" si falla. */
    @JavascriptInterface
    public String saveFile(String name, String text) {
        byte[] data = text.getBytes(StandardCharsets.UTF_8);
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                ContentResolver cr = act.getContentResolver();
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/F26-Consola");
                Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) return "";
                try (OutputStream o = cr.openOutputStream(uri)) {
                    if (o == null) return "";
                    o.write(data);
                }
                return "Descargas/F26-Consola/" + name;
            } else {
                File dir = act.getExternalFilesDir(null);
                File f = new File(dir, name);
                try (FileOutputStream o = new FileOutputStream(f)) { o.write(data); }
                return f.getAbsolutePath();
            }
        } catch (Exception e) {
            return "";
        }
    }

    /**
     * Guarda un .zip (con un archivo de texto adentro) en Descargas/F26-Consola.
     * Devuelve el content:// del archivo para poder compartirlo, o "" si falla.
     */
    @JavascriptInterface
    public String saveZip(String zipName, String entryName, String text) {
        if (Build.VERSION.SDK_INT < 29) return "";
        try {
            ContentResolver cr = act.getContentResolver();
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, zipName);
            v.put(MediaStore.MediaColumns.MIME_TYPE, "application/zip");
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/F26-Consola");
            Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (uri == null) return "";
            try (OutputStream o = cr.openOutputStream(uri)) {
                if (o == null) return "";
                ZipOutputStream z = new ZipOutputStream(o);
                z.putNextEntry(new ZipEntry(entryName));
                z.write(text.getBytes(StandardCharsets.UTF_8));
                z.closeEntry();
                z.finish();
                z.flush();
            }
            return uri.toString();
        } catch (Exception e) {
            return "";
        }
    }

    /** Comparte un archivo guardado (content://) por el menú de Android. */
    @JavascriptInterface
    public boolean shareUri(final String uriStr, final String title) {
        if (uriStr == null || uriStr.isEmpty()) return false;
        act.runOnUiThread(() -> {
            try {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("application/zip");
                i.putExtra(Intent.EXTRA_STREAM, Uri.parse(uriStr));
                i.putExtra(Intent.EXTRA_SUBJECT, title);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                act.startActivity(Intent.createChooser(i, title));
            } catch (Exception ignored) { }
        });
        return true;
    }

    /** Abre el menú de compartir de Android (WhatsApp, Drive, correo…). */
    @JavascriptInterface
    public void share(final String title, final String text) {
        act.runOnUiThread(() -> {
            Intent i = new Intent(Intent.ACTION_SEND);
            i.setType("text/plain");
            i.putExtra(Intent.EXTRA_SUBJECT, title);
            i.putExtra(Intent.EXTRA_TEXT, text);
            act.startActivity(Intent.createChooser(i, title));
        });
    }

    @JavascriptInterface
    public String version() {
        return "apk";
    }

    void closeAll() {
        for (Socket s : tcp.values()) closeQuiet(s);
        tcp.clear();
        for (DatagramSocket d : udp.values()) d.close();
        udp.clear();
        writer.shutdownNow();
    }

    private static void closeQuiet(Socket s) {
        if (s == null) return;
        try { s.close(); } catch (Exception ignored) { }
    }

    // ---------- HTTP por datos móviles (el router de la consola no tiene internet) ----------
    private final ExecutorService http = Executors.newCachedThreadPool();

    private String leerUrl(Network red, String url) throws Exception {
        URL u = new URL(url);
        HttpURLConnection c = (HttpURLConnection) (red != null ? red.openConnection(u) : u.openConnection());
        c.setConnectTimeout(10000); c.setReadTimeout(15000);
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream(); byte[] b = new byte[8192]; int n;
            while ((n = in.read(b)) > 0) bo.write(b, 0, n);
            return bo.toString("UTF-8");
        } finally { c.disconnect(); }
    }

    private Network redCelular(long esperaMs) {
        try {
            ConnectivityManager cm = (ConnectivityManager) act.getSystemService(Activity.CONNECTIVITY_SERVICE);
            for (Network n : cm.getAllNetworks()) {
                NetworkCapabilities nc = cm.getNetworkCapabilities(n);
                if (nc != null && nc.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) && nc.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) return n;
            }
            final Network[] r = new Network[1]; final Object lock = new Object();
            ConnectivityManager.NetworkCallback cb = new ConnectivityManager.NetworkCallback() {
                @Override public void onAvailable(Network n) { synchronized (lock) { r[0] = n; lock.notifyAll(); } }
            };
            cm.requestNetwork(new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_CELLULAR)
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), cb);
            synchronized (lock) { if (r[0] == null) lock.wait(esperaMs); }
            if (r[0] == null) { try { cm.unregisterNetworkCallback(cb); } catch (Exception e) {} }
            return r[0];   // se deja registrado mientras se usa; Android lo suelta solo
        } catch (Exception e) { return null; }
    }

    /** Pide una URL: primero por datos móviles (aunque el Wi-Fi esté en el router sin internet), si no, por la red normal. */
    @JavascriptInterface
    public void httpGet(final int id, final String url) {
        http.execute(() -> {
            String err = "";
            Network cel = redCelular(6000);
            if (cel != null) {
                try { String b = leerUrl(cel, url); js("window.__f26onHttp&&__f26onHttp(" + id + ",true," + q(b) + "," + q("datos móviles") + ")"); return; }
                catch (Exception e) { err = "datos: " + e.getMessage(); }
            }
            try { String b = leerUrl(null, url); js("window.__f26onHttp&&__f26onHttp(" + id + ",true," + q(b) + "," + q("wifi") + ")"); }
            catch (Exception e) { js("window.__f26onHttp&&__f26onHttp(" + id + ",false," + q(err + " · wifi: " + e.getMessage()) + ",'')"); }
        });
    }

    // ---------- Buscar la consola probando el puerto 53000 en toda la red del Wi-Fi ----------
    @JavascriptInterface
    public String localIp() {
        try {
            for (java.net.NetworkInterface ni : java.util.Collections.list(java.net.NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                String n = ni.getName();
                if (!n.startsWith("wlan") && !n.startsWith("eth") && !n.startsWith("ap")) continue;
                for (InetAddress a : java.util.Collections.list(ni.getInetAddresses()))
                    if (a instanceof java.net.Inet4Address) return a.getHostAddress();
            }
        } catch (Exception e) {}
        return "";
    }

    @JavascriptInterface
    public void scan(final int id, final int port) {
        new Thread(() -> {
            String ip = localIp();
            if (ip.isEmpty()) { js("window.__f26onScan&&__f26onScan(" + id + ",'[]')"); return; }
            final String base = ip.substring(0, ip.lastIndexOf('.') + 1);
            final java.util.List<String> hallados = java.util.Collections.synchronizedList(new java.util.ArrayList<>());
            ExecutorService pool = Executors.newFixedThreadPool(48);
            for (int h = 1; h < 255; h++) {
                final String host = base + h;
                if (host.equals(ip)) continue;
                pool.execute(() -> {
                    try (Socket so = new Socket()) { atarWifi(so); so.connect(new InetSocketAddress(host, port), 700); hallados.add(host); } catch (Exception e) {}
                });
            }
            pool.shutdown();
            try { pool.awaitTermination(15, java.util.concurrent.TimeUnit.SECONDS); } catch (Exception e) {}
            org.json.JSONArray arr = new org.json.JSONArray(); for (String x : hallados) arr.put(x);
            js("window.__f26onScan&&__f26onScan(" + id + "," + q(arr.toString()) + ")");
        }).start();
    }

    // El router de la consola no tiene internet: Android manda todo por datos móviles.
    // Atamos los sockets de la consola al Wi-Fi para que vayan por el router.
    private Network wifi() {
        try {
            ConnectivityManager cm = (ConnectivityManager) act.getSystemService(Activity.CONNECTIVITY_SERVICE);
            for (Network n : cm.getAllNetworks()) {
                NetworkCapabilities nc = cm.getNetworkCapabilities(n);
                if (nc != null && (nc.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || nc.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))) return n;
            }
        } catch (Exception e) {}
        return null;
    }
    private void atarWifi(Socket so) { try { Network n = wifi(); if (n != null) n.bindSocket(so); } catch (Exception e) {} }
    private void atarWifi(DatagramSocket so) { try { Network n = wifi(); if (n != null) n.bindSocket(so); } catch (Exception e) {} }
}
