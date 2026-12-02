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
     * Devuelve "" si arrancó, o el error.
     */
    @JavascriptInterface
    public String start(int deviceId, int sampleRate, int channels) {
        stop();
        if (!hasPermission()) return "sin permiso de micrófono";
        try {
            int chMask = channels >= 2 ? AudioFormat.CHANNEL_IN_STEREO : AudioFormat.CHANNEL_IN_MONO;
            int min = AudioRecord.getMinBufferSize(sampleRate, chMask, AudioFormat.ENCODING_PCM_16BIT);
            if (min <= 0) return "formato no soportado (" + sampleRate + " Hz, " + channels + " canales)";
            int src = MediaRecorder.AudioSource.UNPROCESSED; // sin control automático de ganancia
            AudioRecord r = null;
            try {
                r = new AudioRecord(src, sampleRate, chMask, AudioFormat.ENCODING_PCM_16BIT, Math.max(min, 16384) * 2);
                if (r.getState() != AudioRecord.STATE_INITIALIZED) { r.release(); r = null; }
            } catch (Exception e) { r = null; }
            if (r == null) {
                r = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, sampleRate, chMask, AudioFormat.ENCODING_PCM_16BIT, Math.max(min, 16384) * 2);
            }
            if (r.getState() != AudioRecord.STATE_INITIALIZED) { r.release(); return "no pude abrir la entrada de audio"; }

            // Entrada preferida
            AudioManager am = (AudioManager) act.getSystemService(Context.AUDIO_SERVICE);
            AudioDeviceInfo chosen = null;
            for (AudioDeviceInfo d : am.getDevices(AudioManager.GET_DEVICES_INPUTS)) {
                if (deviceId >= 0 && d.getId() == deviceId) chosen = d;
                if (deviceId < 0 && chosen == null &&
                        (d.getType() == AudioDeviceInfo.TYPE_USB_DEVICE || d.getType() == AudioDeviceInfo.TYPE_USB_HEADSET)) chosen = d;
            }
            if (chosen != null) r.setPreferredDevice(chosen);

            rec = r;
            running = true;
            final int nch = channels >= 2 ? 2 : 1;
            final int sr = sampleRate;
            final String devName = chosen != null ? String.valueOf(chosen.getProductName()) : "micrófono del teléfono";
            th = new Thread(() -> {
                final int frames = 2048;
                short[] buf = new short[frames * nch];
                ByteBuffer bb = ByteBuffer.allocate(frames * nch * 2).order(ByteOrder.LITTLE_ENDIAN);
                try {
                    rec.startRecording();
                    AudioDeviceInfo routed = Build.VERSION.SDK_INT >= 24 ? rec.getRoutedDevice() : null;
                    String rn = routed != null ? String.valueOf(routed.getProductName()) : devName;
                    js("window.__f26onAudioInfo&&window.__f26onAudioInfo(" + JSONObject.quote(rn) + "," + nch + "," + sr + ")");
                    while (running) {
                        int n = rec.read(buf, 0, buf.length);
                        if (n <= 0) continue;
                        if (busy) continue; // JS atrasado: se salta este bloque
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
        } catch (Exception e) {
            return "error: " + e.getMessage();
        }
    }

    @JavascriptInterface
    public void stop() {
        running = false;
        Thread t = th;
        th = null;
        if (t != null) {
            try { t.join(500); } catch (InterruptedException ignored) { }
        }
        rec = null;
        busy = false;
    }
}
