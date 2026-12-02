// F-26 Consola — Piloto automático: decide y ajusta la mezcla de a poco, con topes y respetando al técnico
(function () {
  const $ = id => document.getElementById(id);
  const U = () => window.F26Util, C = () => window.F26Control;
  const orig = new Map();          // clave -> valor crudo antes del primer cambio del piloto
  const escrito = new Map();       // clave -> último valor que escribió el piloto
  const bloqueo = new Map();       // canal -> hasta cuándo está "en manos del técnico"
  const enfriar = new Map();       // canal:tipo -> no tocar antes de…
  const acumFader = new Map(), acumEq = new Map();
  let on = false, log = [], pendientes = [];

  const hora = () => new Date().toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });
  function bit(txt, tipo) { log.unshift({ h: hora(), txt, tipo }); log = log.slice(0, 120); $('piLog').innerHTML = log.map(l => `<div style="padding:4px 0;border-bottom:1px solid var(--line)"><span style="color:var(--dim)">${l.h}</span> ${l.tipo === 'auto' ? '🤖' : l.tipo === 'man' ? '✋' : 'ℹ️'} ${l.txt}</div>`).join(''); }

  // ¿Alguien (no el piloto) movió algo de este canal?
  function revisarManual(Cs) {
    for (const [k, v] of escrito) {
      const actual = C().leer(k); if (actual == null) continue;
      if (Math.abs(actual - v) > 0.004) {
        const n = parseInt(k.split('/')[1].replace('ch', ''));
        if (!bloqueo.has(n) || bloqueo.get(n) < Date.now()) bit(`CH ${n}: lo moviste tú — no lo toco por 1 minuto`, 'man');
        bloqueo.set(n, Date.now() + 60000); escrito.delete(k);
      }
    }
  }
  const libre = n => !(bloqueo.get(n) > Date.now());
  const frio = (n, t, ms) => { const k = n + ':' + t; if (enfriar.get(k) > Date.now()) return false; return ms ? (enfriar.set(k, Date.now() + ms), true) : true; };

  // Aplicar (o sugerir) un conjunto de cambios
  function hacer(n, cambios, desc, por) {
    if ($('piModo').value === 'sugerir') {
      if (!pendientes.some(p => p.desc === desc)) { pendientes.unshift({ n, cambios, desc, por }); pendientes = pendientes.slice(0, 6); pintarSug(); }
      return false;
    }
    cambios.forEach(([k]) => { if (!orig.has(k)) orig.set(k, C().leer(k)); });
    if (!C().grupo(cambios, 'Piloto: ' + desc)) return false;
    cambios.forEach(([k, v]) => escrito.set(k, v));
    bit(`${desc} <span style="color:var(--dim)">— ${por}</span>`, 'auto');
    return true;
  }
  function pintarSug() {
    $('piSug').innerHTML = pendientes.map((p, i) => `<div class="zona alto"><b>${p.desc}</b><div>${p.por}</div><div class="ctrlrow" style="display:flex"><button onclick="F26Piloto.aceptar(${i})">Aplicar</button><button class="sec" onclick="F26Piloto.descartar(${i})">Descartar</button></div></div>`).join('');
  }

  // ---------- Reglas ----------
  function reglaCompresor(Cs) {
    if (!$('piComp').checked) return false;
    for (const c of Cs) {
      const k = c.cmp; if (!c.comp || !k || k.modelo !== 'std' || k.thr == null || c.mute || !libre(c.n)) continue;
      const pico = U().picoCanal(c); if (pico == null) continue;
      const thr = U().compThr(k.thr), r = U().compRat(k.ratio), gr = pico > thr ? (pico - thr) * (1 - 1 / r) : 0;
      const obj = /cant|voz|coro|domingo/i.test(c.name) ? 4 : /baj|bass/i.test(c.name) ? 5 : 3;
      if ((gr < 0.5 && thr > -2) || gr > 10) {
        if (!frio(c.n, 'comp', 30000)) continue;
        const rs = r < 1.5 ? 3 : r, nThr = Math.max(-56, Math.min(0, pico - obj / (1 - 1 / rs)));
        const gn = U().compGain(k.gain), nGn = Math.max(0, Math.min(28, gn + (obj - gr) * 0.5));
        const b = `line/ch${c.n}/comp`;
        return hacer(c.n, [[`${b}/threshold`, U().inv2.thr(nThr)], [`${b}/ratio`, U().inv2.ratio(rs)], [`${b}/gain`, U().inv2.gain(nGn)]],
          `CH ${c.n} ${c.name}: compresor umbral ${thr.toFixed(0)} → ${nThr.toFixed(0)} dB`, gr < 0.5 ? 'no estaba comprimiendo' : `comprimía ≈${gr.toFixed(0)} dB`);
      }
    }
    return false;
  }
  function reglaBalance(Cs) {
    if (!$('piFad').checked || !window.F26Balance) return false;
    const bal = F26Balance.estado().filter(b => !b.esRef && b.tipo !== 'pista' && Math.abs(b.dif) > 3).sort((a, b) => Math.abs(b.dif) - Math.abs(a.dif));
    for (const b of bal) {
      const c = Cs.find(x => x.n === b.n); if (!c || c.mute || !libre(b.n) || !frio(b.n, 'fad')) continue;
      const acum = acumFader.get(b.n) || 0, paso = b.dif > 0 ? -1 : 1;
      if (Math.abs(acum + paso) > 6) continue;
      frio(b.n, 'fad', 8000);
      const fd = U().faderToDb(c.volume), nuevo = Math.min(10, (isFinite(fd) ? fd : -84) + paso);
      if (hacer(b.n, [[`line/ch${b.n}/volume`, U().curve(nuevo) / 100]], `CH ${b.n} ${b.name}: fader ${fd.toFixed(1)} → ${nuevo.toFixed(1)} dB`,
        `estaba ${b.dif > 0 ? '+' : ''}${b.dif.toFixed(1)} dB respecto a su nivel con la voz`)) acumFader.set(b.n, acum + paso);
      return true;
    }
    return false;
  }
  function reglaEq(Cs) {
    if (!$('piEq').checked || !window.F26Escuchar) return false;
    const zonas = F26Escuchar.zonas().filter(z => z.d > 4).sort((a, b) => b.d - a.d);
    const bal = window.F26Balance ? F26Balance.estado() : [];
    for (const z of zonas) {
      if (bal.some(b => !b.esRef && b.dif > 2 && z.pref && z.pref.test(b.name))) continue;   // primero el volumen (lo hace el balance)
      const cand = Cs.filter(c => !c.mute && c.meter > -40 && libre(c.n) && c.eqOn !== undefined && z.pref && z.pref.test(c.name))
        .filter(c => { const [lo, hi] = F26Escuchar.rangoDe(c.name); return z.fz >= lo && z.fz <= hi; })
        .sort((a, b) => b.meter - a.meter);
      for (const c of cand) {
        const acum = acumEq.get(c.n) || 0; if (acum <= -4 || !frio(c.n, 'eq', 20000)) continue;
        const i = z.fz < 1000 ? 2 : 3, bd = c.bands[i - 1]; if (!bd || bd.g == null) continue;
        const actual = U().eqDb(bd.g), nuevo = Math.max(-15, actual - 1), base = `line/ch${c.n}/eq`;
        const cambios = [[`${base}/eqgain${i}`, U().inv2 ? (nuevo / 30 + 0.5) : 0]];
        if (Math.abs(U().eqHz(bd.f) - z.fz) / z.fz > 0.15) cambios.push([`${base}/eqfreq${i}`, Math.log(z.fz / 36) / Math.log(500)]);
        cambios.push([`${base}/eqbandon${i}`, 1], [`${base}/eqallon`, 1]);
        if (hacer(c.n, cambios, `CH ${c.n} ${c.name}: EQ ${i === 2 ? 'L-Mid' : 'H-Mid'} ${U().fmtHz(z.fz)} ${actual.toFixed(1)} → ${nuevo.toFixed(1)} dB`, `${z.n} cargada +${z.d.toFixed(1)} dB`)) acumEq.set(c.n, acum - 1);
        return true;
      }
    }
    return false;
  }

  function tick() {
    if (!on) return;
    if (!C() || !C().activo()) { $('piEstado').textContent = 'esperando Control'; $('piEstado').className = 'pill err'; $('piPensando').textContent = 'Activa "Control de la consola" arriba y conecta la consola.'; return; }
    const Cs = window.F26 ? F26.canales() : [];
    const sonando = Cs.filter(c => !c.mute && c.meter > -50).length;
    $('piEstado').textContent = $('piModo').value === 'auto' ? 'automático' : 'sugiriendo'; $('piEstado').className = 'pill ok';
    if (sonando < 2) { $('piPensando').textContent = 'Esperando a que la banda toque…'; return; }
    revisarManual(Cs);
    const hizo = reglaCompresor(Cs) || reglaBalance(Cs) || reglaEq(Cs);
    const bloq = [...bloqueo].filter(([, t]) => t > Date.now()).map(([n]) => 'CH ' + n);
    $('piPensando').innerHTML = `Escuchando ${sonando} canales.` + (bloq.length ? ` En tus manos: ${bloq.join(', ')}.` : '') + (hizo ? '' : ' Todo dentro de lo esperado.');
  }

  function volver() {
    if (!orig.size) { alert('El piloto no ha cambiado nada todavía.'); return; }
    const cambios = [...orig].filter(([, v]) => v != null);
    if (!confirm(`¿Regresar ${cambios.length} parámetros a como estaban antes del piloto?`)) return;
    C().grupo(cambios, 'Piloto: volver al punto de partida');
    bit(`Volví al punto de partida (${cambios.length} parámetros)`, 'info');
    orig.clear(); escrito.clear(); acumFader.clear(); acumEq.clear();
  }

  window.F26Piloto = {
    init() {
      $('piOn').onchange = e => {
        if (e.target.checked && !(C() && C().activo())) { alert('Primero activa "Control de la consola" arriba y conecta la consola.'); e.target.checked = false; return; }
        if (e.target.checked && $('piModo').value === 'auto' && !confirm('El piloto va a mover faders, compresores' + ($('piEq').checked ? ' y EQ' : '') + ' solo, de a poco y con topes. ¿Activar?')) { e.target.checked = false; return; }
        on = e.target.checked; bit(on ? `Piloto activado (${$('piModo').value === 'auto' ? 'automático' : 'solo sugerir'})` : 'Piloto apagado', 'info');
        if (!on) { $('piEstado').textContent = 'apagado'; $('piEstado').className = 'pill'; $('piPensando').textContent = ''; }
      };
      $('piModo').onchange = () => { pendientes = []; pintarSug(); if (on) bit('Modo: ' + ($('piModo').value === 'auto' ? 'automático' : 'solo sugerir'), 'info'); };
      $('piVolver').onclick = volver;
      setInterval(tick, 2000);
    },
    aceptar(i) { const p = pendientes.splice(i, 1)[0]; pintarSug(); if (!p) return;
      p.cambios.forEach(([k]) => { if (!orig.has(k)) orig.set(k, C().leer(k)); });
      if (C().grupo(p.cambios, 'Piloto: ' + p.desc)) { p.cambios.forEach(([k, v]) => escrito.set(k, v)); bit(`${p.desc} <span style="color:var(--dim)">— ${p.por} (confirmado)</span>`, 'auto'); } },
    descartar(i) { pendientes.splice(i, 1); pintarSug(); },
  };
})();
