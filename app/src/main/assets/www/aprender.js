// F-26 Consola — Aprender plugin: la app detecta qué clave cambia cuando mueves una perilla en UC Surface
// y guarda la escala (valor crudo ↔ lo que marca UC Surface) en una librería propia, por modelo de plugin.
(function () {
  const $ = id => document.getElementById(id);
  const C = () => window.F26Control;
  const LIB_KEY = 'f26_pluginLib';
  let lib = {}; try { lib = JSON.parse(localStorage.getItem(LIB_KEY) || '{}'); } catch (e) {}
  const guardar = () => { try { localStorage.setItem(LIB_KEY, JSON.stringify(lib)); } catch (e) {} };

  let activo = false, base = null, raiz = '', vistos = new Map(), timer = null;

  // Todas las claves de procesamiento de un canal (o del Main), leídas del estado completo de la consola
  function claves(r) {
    const cl = window.F26.cliente && F26.cliente(); if (!cl) return [];
    const partes = r.split('/'); let o = cl.zlibData; for (const p of partes) o = o && o[p];
    const out = new Set();
    if (o) (function rec(x, pre, prof) {
      if (x == null || typeof x !== 'object' || x instanceof Uint8Array || prof > 6) { out.add(pre); return; }
      const ks = Object.keys(x); if (Object.getOwnPropertySymbols(x).length || !ks.length) out.add(pre);
      ks.forEach(k => rec(x[k], pre + '/' + k, prof + 1));
    })(o, r, 0);
    try { (function rec(x, pre) { if (x && typeof x === 'object' && !(x instanceof Uint8Array) && !Array.isArray(x)) { for (const k in x) rec(x[k], pre ? pre + '/' + k : k); } else if (pre.startsWith(r + '/')) out.add(pre); })(cl.state._data.toJSON(), ''); } catch (e) {}
    return [...out].filter(k => /\/(opt|eq|comp|gate|limit|filter)\//.test(k) && !/reduction$|keylisten$/.test(k));
  }
  const leer = k => { const v = C().leer(k); return v == null ? null : +v; };
  const modelo = (k) => {
    const tipo = /\/comp\//.test(k) ? 'comp' : /\/eq\//.test(k) ? 'eq' : 'otro';
    if (tipo === 'otro') return 'otro';
    const m = leer(raiz + '/opt/' + (tipo === 'comp' ? 'compmodel' : 'eqmodel'));
    return `${tipo}:${m == null ? '?' : m.toFixed(3)}`;
  };
  const corto = k => k.slice(raiz.length + 1);

  function empezar() {
    const v = $('apCanal').value; raiz = v === 'main' ? 'main/ch1' : 'line/ch' + v;
    const ks = claves(raiz); if (!ks.length) { alert('Conecta la consola primero.'); return; }
    base = new Map(ks.map(k => [k, leer(k)])); vistos = new Map(); activo = true;
    $('apEst').textContent = `Escuchando ${raiz} · ${ks.length} claves · EQ modelo ${fmt(leer(raiz + '/opt/eqmodel'))} · Comp modelo ${fmt(leer(raiz + '/opt/compmodel'))}`;
    $('apStart').textContent = 'Detener'; pintar();
    clearInterval(timer); timer = setInterval(revisar, 300);
  }
  function detener() { activo = false; clearInterval(timer); $('apStart').textContent = 'Empezar a aprender'; $('apEst').textContent = 'Detenido.'; }
  const fmt = v => v == null ? '—' : v.toFixed(3);

  function revisar() {
    if (!activo) return;
    let cambio = false;
    for (const [k, v0] of base) {
      const v = leer(k); if (v == null || v0 == null) continue;
      if (Math.abs(v - (vistos.has(k) ? vistos.get(k).ult : v0)) > 0.0005) { const e = vistos.get(k) || { desde: v0 }; e.ult = v; e.t = Date.now(); vistos.set(k, e); cambio = true; }
    }
    // claves nuevas (p. ej. al cambiar de plugin aparecen otras)
    if (Date.now() % 3000 < 300) claves(raiz).forEach(k => { if (!base.has(k)) { base.set(k, leer(k)); vistos.set(k, { desde: null, ult: leer(k), t: Date.now(), nueva: true }); cambio = true; } });
    if (cambio) pintar();
  }

  function pintar() {
    const filas = [...vistos.entries()].sort((a, b) => b[1].t - a[1].t).map(([k, e]) => {
      const m = modelo(k), p = corto(k), pts = (lib[m] && lib[m][p]) || [];
      return `<div style="padding:6px 0;border-bottom:1px solid var(--line)">
        <b>${p}</b> <span style="color:var(--dim);font-size:12px">${m}${e.nueva ? ' · nueva' : ''}</span><br>
        <span style="font-variant-numeric:tabular-nums">crudo ${fmt(e.desde)} → <b>${fmt(e.ult)}</b></span>
        <div style="display:flex;gap:6px;margin-top:4px"><input data-k="${k}" placeholder="¿Qué marca UC Surface? (ej. 60 Hz, 3.00)" style="flex:1;margin:0">
        <button class="mini" data-g="${k}" style="width:auto;margin:0">Guardar</button></div>
        ${pts.length ? `<div class="hint" style="margin:3px 0 0">Aprendido: ${pts.map(x => `${x.raw.toFixed(3)} = ${x.ui}`).join(' · ')}</div>` : ''}</div>`;
    }).join('');
    $('apLista').innerHTML = filas || '<div class="hint">Mueve una perilla del plugin en UC Surface: aquí aparece la clave que cambió.</div>';
    pintarLib();
  }
  function pintarLib() {
    const ms = Object.keys(lib);
    $('apLib').innerHTML = ms.length ? ms.map(m => `<div style="padding:3px 0"><b>${m}</b>: ${Object.keys(lib[m]).map(p => `${p} (${lib[m][p].length})`).join(', ')}</div>`).join('') : 'Todavía no hay plugins aprendidos.';
  }
  function guardarPunto(k) {
    const inp = document.querySelector(`#apLista input[data-k="${k}"]`); const ui = (inp && inp.value || '').trim(); if (!ui) return;
    const m = modelo(k), p = corto(k), raw = leer(k); if (raw == null) return;
    lib[m] = lib[m] || {}; lib[m][p] = (lib[m][p] || []).filter(x => Math.abs(x.raw - raw) > 0.0005).concat({ raw, ui, num: parseFloat(ui.replace(',', '.')) });
    lib[m][p].sort((a, b) => a.raw - b.raw); guardar(); pintar();
  }

  function init() {
    const sel = $('apCanal'); sel.innerHTML = '<option value="main">Main L&amp;R</option>' + Array.from({ length: 16 }, (_, i) => `<option value="${i + 1}">CH ${i + 1}</option>`).join('');
    $('apStart').onclick = () => activo ? detener() : empezar();
    $('apLista').onclick = e => { const b = e.target.closest('[data-g]'); if (b) guardarPunto(b.dataset.g); };
    $('apEnviar').onclick = () => { const t = 'F-26 Consola · librería de plugins\n' + JSON.stringify(lib, null, 1);
      window.NativeNet && NativeNet.share ? NativeNet.share('Librería de plugins F-26', t) : (navigator.clipboard && navigator.clipboard.writeText(t)); };
    $('apBorrar').onclick = () => { if (confirm('¿Borrar toda la librería aprendida?')) { lib = {}; guardar(); pintar(); } };
    pintarLib();
  }
  window.F26Aprender = { init, lib: () => lib };
})();
