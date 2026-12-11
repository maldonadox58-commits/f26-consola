package com.f26.consola;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.net.wifi.WifiManager;
import android.os.Bundle;
import android.view.WindowManager;
import android.content.Intent;
import android.net.Uri;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {
    private WebView web;
    private NetBridge bridge;
    private AudioBridge audio;
    private WifiManager.MulticastLock lock;
    private ValueCallback<Uri[]> elegirArchivo;
    private static final int REQ_ARCHIVO = 4711;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Pantalla siempre encendida mientras se mezcla
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        // Necesario para recibir el broadcast de búsqueda de la consola
        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                lock = wm.createMulticastLock("f26consola");
                lock.setReferenceCounted(false);
                lock.acquire();
            }
        } catch (Exception ignored) { }

        web = new WebView(this);
        web.setBackgroundColor(0xFF0D0F12);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        // Respetar <meta viewport width=device-width>: que la página use el ancho real del teléfono
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient() {
            // <input type="file">: abrir el selector de archivos de Android (canción de referencia)
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (elegirArchivo != null) elegirArchivo.onReceiveValue(null);
                elegirArchivo = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("audio/*");
                try { startActivityForResult(Intent.createChooser(i, "Canción de referencia"), REQ_ARCHIVO); }
                catch (Exception e) { elegirArchivo = null; return false; }
                return true;
            }
        });

        bridge = new NetBridge(this, web);
        web.addJavascriptInterface(bridge, "NativeNet");
        audio = new AudioBridge(this, web);
        web.addJavascriptInterface(audio, "NativeAudio");
        setContentView(web);
        web.loadUrl("file:///android_asset/www/index.html");
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_ARCHIVO) {
            if (elegirArchivo != null) {
                Uri u = (resultCode == RESULT_OK && data != null) ? data.getData() : null;
                elegirArchivo.onReceiveValue(u != null ? new Uri[]{ u } : null);
                elegirArchivo = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        boolean ok = grantResults.length > 0 && grantResults[0] == android.content.pm.PackageManager.PERMISSION_GRANTED;
        if (web != null) web.evaluateJavascript("window.__f26onPermiso&&window.__f26onPermiso(" + ok + ")", null);
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (bridge != null) bridge.closeAll();
        if (audio != null) audio.stop();
        if (lock != null && lock.isHeld()) lock.release();
        super.onDestroy();
    }
}
