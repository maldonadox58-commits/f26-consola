// Puente TCP: usa NativeNet (Java) en la APK
import { EventEmitter } from 'events';
import { Buffer } from 'buffer';
const reg = (globalThis.__f26net ||= { tcp: {}, udp: {}, seq: 0 });
globalThis.__f26onTcp = (id, ev, payload) => {
  const s = reg.tcp[id]; if (!s) return;
  if (ev === 'connect') { s.destroyed = false; s.emit('connect'); }
  else if (ev === 'data') s.emit('data', Buffer.from(payload, 'base64'));
  else if (ev === 'error') { s.emit('error', new Error(payload)); }
  else if (ev === 'close') { s.destroyed = true; s.emit('close'); }
};
const N = () => { if (!globalThis.NativeNet) throw new Error('Sin red nativa (abre la APK)'); return globalThis.NativeNet; };
export class Socket extends EventEmitter {
  constructor() { super(); this.id = ++reg.seq; reg.tcp[this.id] = this; this.destroyed = true; }
  connect(port, host) { this.destroyed = false; N().tcpConnect(this.id, String(host), port | 0); return this; }
  write(buf, enc, cb) {
    try { N().tcpWrite(this.id, Buffer.from(buf).toString('base64')); } catch (e) {}
    if (typeof cb === 'function') setTimeout(cb, 0);
    return true;
  }
  destroy() { this.destroyed = true; try { N().tcpClose(this.id); } catch (e) {} return this; }
  end() { return this.destroy(); }
  setKeepAlive() { return this; } setNoDelay() { return this; } setTimeout() { return this; }
}
export default { Socket };
