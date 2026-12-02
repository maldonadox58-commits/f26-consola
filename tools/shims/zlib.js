import { inflate } from 'pako';
import { Buffer } from 'buffer';
export function inflateSync(data) { return Buffer.from(inflate(new Uint8Array(data))); }
export default { inflateSync };
