package com.f26.consola;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioDeviceInfo;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Build;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * Captura de audio nativa (estéreo real desde la UMC202HD por USB).
 * Envía bloques PCM 16 bits intercalados a JS por window.__f26onAudio(b64, canales, sampleRate).
 */
public class AudioBridge {
    private final Activity act;
    private final WebView web;
    private volatile AudioRecord rec;
    private volatile Thread th;
    private volatile boolean running = false;
    private volatile boolean busy = false;   // evita amontonar bloques si JS va lento

    public AudioBridge(Activity act, WebView web) {
        this.act = act;
        this.web = web;
    }

    private void js(final String code) {
        act.runOnUiThread(() -> web.evaluateJavascript(code, null));
    }

    @JavascriptInterface
    public boolean hasPermission() {
        return act.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    @JavascriptInterface
    public void requestPermission() {
        act.runOnUiThread(() -> act.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 26));
    }

    /** Lista de entradas de audio disponibles (JSON). */
    @JavascriptInterface
    public String devices() {
        JSONArray arr = new JSONArray();
        try {
            AudioManager am = (AudioManager) act.getSystemService(Context.AUDIO_SERVICE);
            for (AudioDeviceInfo d : am.getDevices(AudioManager.GET_DEVICES_INPUTS)) {
                JSONObject o = new JSONObject();
                o.put("id", d.getId());
                o.put("name", String.valueOf(d.getProductName()));
                o.put("type", d.getType());
                o.put("usb", d.getType() == AudioDeviceInfo.TYPE_USB_DEVICE || d.getType() == AudioDeviceInfo.TYPE_USB_HEADSET);
                JSONArray ch = new JSONArray();
                for (int c : d.getChannelCounts()) ch.put(c);
                o.put("channels", ch);
                arr.put(o);
            }
        } catch (Exception ignored) { }
        return arr.toString();
    }

    /**
     * Empieza a capturar. deviceId = -1 para el predeterminado (si hay USB, se prefiere USB).
     * Prueba varias combinaciones (frecuencia, fuente, canales) hasta que Android acepte una.
     * Devuelve "" si arrancó, o el detalle de lo que falló.
     */
    @JavascriptInterface
    public String start(int deviceId, int sampleRate, int channels) {
        stop();
        if (!hasPermission()) return "sin permiso de micrófono";
        AudioManager am = (AudioManager) act.getSystemService(Context.AUDIO_SERVICE);
        AudioDeviceInfo chosen = null;
        for (AudioDeviceInfo d : am.getDevices(AudioManager.GET_DEVICES_INPUTS)) {
            if (deviceId >= 0 && d.getId() == deviceId) chosen = d;
            if (deviceId < 0 && chosen == null &&
                    (d.getType() == AudioDeviceInfo.TYPE_USB_DEVICE || d.getType() == AudioDeviceInfo.TYPE_USB_HEADSET)) chosen = d;
        }
        int[] rates = {sampleRate, 48000, 44100, 96000};
        int[] sources = {MediaRecorder.AudioSource.UNPROCESSED, MediaRecorder.AudioSource.VOICE_RECOGNITION,
                MediaRecorder.AudioSource.MIC, MediaRecorder.AudioSource.DEFAULT, MediaRecorder.AudioSource.CAMCORDER};
        int[] chans = channels >= 2 ? new int[]{2, 1} : new int[]{1};
        StringBuilder fallos = new StringBuilder();
        AudioRecord r = null; int okRate = 0, okCh = 0, okSrc = 0;
        outer:
        for (int ch : chans) {
            for (int rate : rates) {
                for (int src : sources) {
                    int mask = ch == 2 ? AudioFormat.CHANNEL_IN_STEREO : AudioFormat.CHANNEL_IN_MONO;
                    int min = AudioRecord.getMinBufferSize(rate, mask, AudioFormat.ENCODING_PCM_16BIT);
                    if (min <= 0) { fallos.append(rate).append("/").append(ch).append("ch sin buffer; "); continue; }
                    AudioRecord t = null;
                    try {
                        t = new AudioRecord(src, rate, mask, AudioFormat.ENCODING_PCM_16BIT, Math.max(min * 4, 16384));
                        if (t.getState() == AudioRecord.STATE_INITIALIZED) {
                            if (chosen != null) t.setPreferredDevice(chosen);
                            r = t; okRate = rate; okCh = ch; okSrc = src; break outer;
                        }
                        fallos.append(rate).append("/").append(ch).append("ch/src").append(src).append(" no inicia; ");
                    } catch (Exception e) {
                        fallos.append(rate).append("/").append(ch).append("ch/src").append(src).append(" ").append(e.getClass().getSimpleName()).append("; ");
                    }
                    if (t != null) try { t.release(); } catch (Exception ignored) { }
                }
            }
        }
        if (r == null) return "no pude abrir la entrada de audio: " + fallos;

        rec = r;
        running = true;
        final int nch = okCh;
        final int sr = okRate;
        final int fuente = okSrc;
        final String devName = chosen != null ? String.valueOf(chosen.getProductName()) : "micrófono del teléfono";
        th = new Thread(() -> {
            final int frames = 2048;
            short[] buf = new short[frames * nch];
            ByteBuffer bb = ByteBuffer.allocate(frames * nch * 2).order(ByteOrder.LITTLE_ENDIAN);
            try {
                // La entrada puede tardar en liberarse (grabación anterior u otra app): reintentar unos segundos
                for (int intento = 0; intento < 12 && running; intento++) {
                    try { rec.startRecording(); } catch (Exception ignored) { }
                    if (rec.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) break;
                    try { rec.stop(); } catch (Exception ignored) { }
                    try { Thread.sleep(400); } catch (InterruptedException ignored) { }
                }
                if (rec.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
                    js("window.__f26onAudioInfo&&window.__f26onAudioInfo(" + JSONObject.quote("error: la entrada no empezó a grabar (¿otra app usa el micrófono?)") + ",0,0)");
                    return;
                }
                AudioDeviceInfo routed = rec.getRoutedDevice();
                String rn = routed != null ? String.valueOf(routed.getProductName()) : devName;
                js("window.__f26onAudioInfo&&window.__f26onAudioInfo(" + JSONObject.quote(rn + " · fuente " + fuente) + "," + nch + "," + sr + ")");
                while (running) {
                    int n = rec.read(buf, 0, buf.length);
                    if (n <= 0) continue;
                    if (busy) continue;
                    bb.clear();
                    for (int i = 0; i < n; i++) bb.putShort(buf[i]);
                    String b64 = Base64.encodeToString(bb.array(), 0, n * 2, Base64.NO_WRAP);
                    busy = true;
                    act.runOnUiThread(() -> web.evaluateJavascript(
                            "window.__f26onAudio&&window.__f26onAudio('" + b64 + "'," + nch + "," + sr + ")",
                            v -> busy = false));
                }
            } catch (Exception e) {
                js("window.__f26onAudioInfo&&window.__f26onAudioInfo(" + JSONObject.quote("error: " + e.getMessage()) + ",0,0)");
            } finally {
                try { rec.stop(); } catch (Exception ignored) { }
                try { rec.release(); } catch (Exception ignored) { }
            }
        }, "f26-audio");
        th.setDaemon(true);
        th.start();
        return "";
    }

    @JavascriptInterface
    public void stop() {
        running = false;
        Thread t = th;
        th = null;
        if (t != null) {
            try { t.join(1500); } catch (InterruptedException ignored) { }
        }
        rec = null;
        busy = false;
    }
}
