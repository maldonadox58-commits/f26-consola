import { Buffer } from 'buffer';
// En Node, llenar con un buffer vacío no hace nada; el polyfill lanza error.
// La librería lo hace al crear paquetes sin datos (keep-alive), así que lo igualamos a Node.
const _fill = Buffer.prototype.fill;
Buffer.prototype.fill = function (val, ...rest) {
  if (val != null && typeof val !== 'number' && typeof val !== 'boolean' && val.length === 0) return this;
  return _fill.call(this, val, ...rest);
};
globalThis.Buffer = globalThis.Buffer || Buffer;
