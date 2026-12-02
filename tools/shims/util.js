export function inspect(x) { try { return String(x); } catch { return '?'; } }
export function inherits(ctor, superCtor) { Object.setPrototypeOf(ctor.prototype, superCtor.prototype); Object.setPrototypeOf(ctor, superCtor); }
export default { inspect, inherits };
