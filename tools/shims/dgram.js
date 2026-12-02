// Puente UDP: búsqueda de consola y medidores
import { EventEmitter } from 'events';
import { Buffer } from 'buffer';
const reg = (globalThis.__f26net ||= { tcp: {}, udp: {}, seq: 0 });
globalThis.__f26onUdp = (id, b64, address, port) => {
  const s = reg.udp[id]; if (!s) return;
  s.emit('message', Buffer.from(b64, 'base64'), { address, port, family: 'IPv4', size: 0 });
};
class UdpSocket extends EventEmitter {
  constructor() { super(); this.id = ++reg.seq; reg.udp[this.id] = this; this._port = 0; }
  bind(port, addr, cb) {
    if (typeof addr === 'function') { cb = addr; }
    const N = globalThis.NativeNet;
    if (!N) { setTimeout(() => this.emit('error', new Error('Sin red nativa')), 0); return this; }
    const p = N.udpBind(this.id, (port | 0));
    if (p < 0) { setTimeout(() => this.emit('error', new Error('No pude abrir el puerto UDP ' + port)), 0); return this; }
    this._port = p;
    setTimeout(() => { this.emit('listening'); cb && cb(); }, 0);
    return this;
  }
  address() { return { address: '0.0.0.0', port: this._port, family: 'IPv4' }; }
  setBroadcast() {}
  send(buf, ...rest) {
    const port = rest.find(x => typeof x === 'number'); const host = rest.find(x => typeof x === 'string');
    globalThis.NativeNet?.udpSend(this.id, host, port, Buffer.from(buf).toString('base64'));
  }
  close() { delete reg.udp[this.id]; try { globalThis.NativeNet?.udpClose(this.id); } catch (e) {} }
  unref() { return this; } ref() { return this; }
}
export function createSocket() { return new UdpSocket(); }
export default { createSocket };
