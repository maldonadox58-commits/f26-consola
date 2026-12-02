import { Buffer } from 'buffer';
// Igualar el polyfill a Node en lo que usa la librería UCNet:
// 1) llenar con un buffer vacío no hace nada (paquetes keep-alive sin datos)
const _fill = Buffer.prototype.fill;
Buffer.prototype.fill = function (val, ...rest) {
  if (val != null && typeof val !== 'number' && typeof val !== 'boolean' && val.length === 0) return this;
  return _fill.call(this, val, ...rest);
};
// 2) equals/compare aceptan Uint8Array (Node lo permite)
const _equals = Buffer.prototype.equals;
Buffer.prototype.equals = function (other) {
  if (other instanceof Uint8Array && !Buffer.isBuffer(other)) other = Buffer.from(other.buffer, other.byteOffset, other.byteLength);
  return _equals.call(this, other);
};
globalThis.Buffer = globalThis.Buffer || Buffer;
