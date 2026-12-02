import { Client } from '@featherbear/presonus-studiolive-api';
// Un paquete que no se entienda no debe trabar la conexión: se registra y se sigue.
const orig = Client.prototype.handleRecvPacket;
if (orig) {
  Client.prototype.handleRecvPacket = function (packet) {
    try { return orig.call(this, packet); }
    catch (e) {
      let code = '?'; try { code = packet.slice(6, 8).toString(); } catch (_) {}
      console.warn('paquete ' + code + ' ignorado: ' + (e && e.message));
    }
  };
}
globalThis.UCNet = { Client };
