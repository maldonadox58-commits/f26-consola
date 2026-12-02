const mk = () => {
  const l = { _level: 'warn' };
  for (const k of ['trace', 'debug', 'info']) l[k] = () => {};
  l.warn = (...a) => console.warn('[ucnet]', ...a);
  l.error = (...a) => console.error('[ucnet]', ...a);
  l.fatal = l.error;
  l.level = (v) => (v === undefined ? l._level : (l._level = v));
  l.child = () => l;
  return l;
};
export function createLogger() { return mk(); }
export default { createLogger };
