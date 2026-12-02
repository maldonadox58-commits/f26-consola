// Puente nativo para Windows: mismo API que la APK (NativeNet y NativeAudio)
const net = require('net');
const dgram = require('dgram');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { clipboard, shell } = require('electron');

// ---------------- Red (consola) ----------------
const tcp = new Map(), udp = new Map();
const cb = (nombre, ...args) => { try { window[nombre] && window[nombre](...args); } catch (e) { console.error(e); } };

window.NativeNet = {
  tcpConnect(id, host, port) {
    const viejo = tcp.get(id); if (viejo) viejo.destroy();
    const s = new net.Socket(); tcp.set(id, s);
    const mio = () => tcp.get(id) === s;          // ignorar eventos de un socket viejo
    s.setNoDelay(true); s.setKeepAlive(true);
    s.setTimeout(5000, () => { if (!s.connecting) return; s.destroy(new Error('tiempo agotado')); });
    s.on('connect', () => { s.setTimeout(0); if (mio()) cb('__f26onTcp', id, 'connect', ''); });
    s.on('data', d => { if (mio()) cb('__f26onTcp', id, 'data', d.toString('base64')); });
    s.on('error', e => { if (mio()) cb('__f26onTcp', id, 'error', String(e.message)); });
    s.on('close', () => { if (mio()) cb('__f26onTcp', id, 'close', ''); });
    s.connect(port, host);
  },
  tcpWrite(id, b64) { const s = tcp.get(id); if (s && !s.destroyed) s.write(Buffer.from(b64, 'base64')); },
  tcpClose(id) { const s = tcp.get(id); tcp.delete(id); if (s) s.destroy(); },

  udpBind(id, port) {
    const viejo = udp.get(id); if (viejo) try { viejo.close(); } catch (e) {}
    const p = port > 0 ? port : 40000 + Math.floor(Math.random() * 20000);
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true }); udp.set(id, s);
    s.on('message', (msg, r) => cb('__f26onUdp', id, msg.toString('base64'), r.address, r.port));
    s.on('error', e => console.warn('UDP', e.message));
    s.bind(p, () => { try { s.setBroadcast(true); } catch (e) {} });
    return p;
  },
  udpSend(id, host, port, b64) { const s = udp.get(id); if (s) s.send(Buffer.from(b64, 'base64'), port, host); },
  udpClose(id) { const s = udp.get(id); udp.delete(id); if (s) try { s.close(); } catch (e) {} },

  // Archivos: Documentos\F26-Consola
  saveFile(nombre, texto) {
    try {
      const dir = path.join(os.homedir(), 'Documents', 'F26-Consola'); fs.mkdirSync(dir, { recursive: true });
      const f = path.join(dir, nombre); fs.writeFileSync(f, texto, 'utf8'); return f;
    } catch (e) { return ''; }
  },
  share(titulo, texto) { clipboard.writeText(texto); setTimeout(() => window.toast && window.toast('Copiado al portapapeles'), 0); },
  version() { return 'pc'; },
};

// ---------------- Audio (UMC por USB) ----------------
let ctx = null, stream = null, nodo = null, dispositivos = [];
async function refrescar() {
  try { const l = await navigator.mediaDevices.enumerateDevices(); dispositivos = l.filter(d => d.kind === 'audioinput'); } catch (e) {}
}
window.addEventListener('DOMContentLoaded', refrescar);
try { navigator.mediaDevices.addEventListener('devicechange', refrescar); } catch (e) {}

window.NativeAudio = {
  desktop: true,
  hasPermission() { return true; },
  requestPermission() {},
  devices() {
    return JSON.stringify(dispositivos.filter(d => d.deviceId !== 'default' && d.deviceId !== 'communications').map(d => ({
      id: d.deviceId, name: d.label || 'Entrada de audio', usb: /usb|umc|behringer|focusrite|presonus|audio interface/i.test(d.label), channels: [2] })));
  },
  start(deviceId, sampleRate, canales) {
    this.stop();
    let id = deviceId;
    if (id === -1 || id === '-1' || id == null) {       // automático: preferir la interfaz USB
      const usb = dispositivos.find(d => /umc|behringer|usb|focusrite|presonus/i.test(d.label));
      id = usb ? usb.deviceId : undefined;
    }
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: {
          deviceId: id ? { exact: id } : undefined, channelCount: { ideal: 2 }, sampleRate: { ideal: sampleRate },
          echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        await refrescar();
        ctx = new AudioContext({ sampleRate });
        const src = ctx.createMediaStreamSource(stream);
        const track = stream.getAudioTracks()[0], st = track.getSettings();
        const nch = Math.min(2, st.channelCount || src.channelCount || 2);
        nodo = ctx.createScriptProcessor(2048, 2, 2);
        src.connect(nodo); nodo.connect(ctx.destination);   // el destino queda en silencio (no se escribe la salida)
        cb('__f26onAudioInfo', track.label || 'Entrada', nch, ctx.sampleRate);
        nodo.onaudioprocess = ev => {
          const L = ev.inputBuffer.getChannelData(0), R = nch > 1 ? ev.inputBuffer.getChannelData(1) : null, n = L.length;
          const buf = Buffer.alloc(n * nch * 2);
          for (let i = 0; i < n; i++) {
            buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(L[i] * 32767))), (i * nch) * 2);
            if (R) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(R[i] * 32767))), (i * nch + 1) * 2);
          }
          ev.outputBuffer.getChannelData(0).fill(0); if (ev.outputBuffer.numberOfChannels > 1) ev.outputBuffer.getChannelData(1).fill(0);
          cb('__f26onAudio', buf.toString('base64'), nch, ctx.sampleRate);
        };
      } catch (e) { cb('__f26onAudioInfo', 'error: ' + e.message, 0, 0); }
    })();
    return '';
  },
  stop() {
    try { if (nodo) { nodo.onaudioprocess = null; nodo.disconnect(); } } catch (e) {}
    try { if (stream) stream.getTracks().forEach(t => t.stop()); } catch (e) {}
    try { if (ctx) ctx.close(); } catch (e) {}
    nodo = stream = ctx = null;
  },
};
