// F-26 Consola — Óptico F-26: "plugin virtual" estilo compresor óptico de válvulas (tipo CL 1A).
// Las perillas viven en la app; el sonido lo hace el compresor estándar del Fat Channel de la 16R
// (cero latencia). Modo FIXED = attack/release automáticos de la consola (dependen del programa,
// como una celda óptica); MANUAL = attack y release de las perillas. Soft knee siempre encendido.
(function () {
  const $ = id => document.getElementById(id);
  const U = () => window.F26Util, C = () => window.F26Control;

  // Rangos de las perillas (dentro de lo que acepta la 16R)
  const RANGO = {
    thr: { min: -40, max: 0, paso: 1, fmt: v => v + ' dB' },
    rat: { min: 2, max: 10, paso: 0.5, fmt: v => v + ':1' },
    atk: { min: 0.5, max: 150, paso: 0.5, fmt: v => v + ' ms' },
    rel: { min: 50, max: 900, paso: 10, fmt: v => v >= 1000 ? (v / 1000) + ' s' : v + ' ms' },
    gan: { min: 0, max: 20, paso: 0.5, fmt: v => '+' + v + ' dB' },
    tpk: { min: 0, max: 100, paso: 1, fmt: v => String(v) },   // TubeComp de la 16R: Peak Reduction 0–100
    tgn: { min: 0, max: 100, paso: 1, fmt: v => String(v) },   // TubeComp: Gain 0–100
  };
  const STD = ['thr', 'rat', 'atk', 'rel', 'gan'], TUBE = ['tpk', 'tgn'];

  // Presets: obj = dB de compresión en los picos (el umbral se calcula con el pico real del canal)
  const PRE = [
    { t: 'voz', tpk: 40, n: 'Voz principal', re: /cant|voz|vox|vocal|lead|domingo/i, modo: 'fixed', rat: 3, atk: 10, rel: 300, obj: 4, gan: 3, txt: 'Fixed, 3:1. Aplana la voz sin que se oiga apretada; sirve para cualquiera de los cantantes que pase al frente.' },
    { t: 'coro', tpk: 35, n: 'Coros', re: /coro|choir|bgv/i, modo: 'fixed', rat: 2.5, atk: 15, rel: 300, obj: 3, gan: 2, txt: 'Fixed, 2.5:1. Mantiene los coros parejos detrás de la voz.' },
    { t: 'metal', tpk: 30, n: 'Metales', re: /tromp|trump|trp|sax|trom?b[oó]|trob|metal/i, modo: 'manual', rat: 4, atk: 15, rel: 200, obj: 4, gan: 2.5, txt: 'Manual, 4:1, attack 15 ms: deja pasar el golpe del ataque y controla los picos de los mambos.' },
    { t: 'bajo', tpk: 40, n: 'Bajo', re: /baj|bass/i, modo: 'manual', rat: 4, atk: 30, rel: 300, obj: 4, gan: 3, txt: 'Manual, 4:1, attack 30 ms, release lento: bajo parejo y redondo.' },
    { t: 'piano', tpk: 25, n: 'Piano / teclado', re: /piano|tecl|key/i, modo: 'manual', rat: 2, atk: 30, rel: 400, obj: 2, gan: 1, txt: 'Manual, 2:1 suave: solo redondea los picos.' },
  ];
  const RE_PISTA = /m[uú]sic|pista|track|playback|usb|laptop|compu|\bpc\b|^mano$/i;
  const presetDe = c => RE_PISTA.test(c.name || '') ? null : (PRE.find(p => p.re.test(c.name || '')) || null);

  let canal = 1; try { canal = +localStorage.getItem('f26_opCanal') || 1; } catch (e) {}
  let vivo = true; try { vivo = localStorage.getItem('f26_opVivo') !== '0'; } catch (e) {}
  let k = { modo: 'fixed', thr: -20, rat: 3, atk: 10, rel: 300, gan: 3, tpk: 35, tgn: 50, on: true };
  let modelos = {}; try { modelos = JSON.parse(localStorage.getItem('f26_opModelos') || '{}'); } catch (e) {}   // valor crudo de compmodel visto para Tube y FET
  const modeloDe = c => (c && c.cmp && c.cmp.modelo) || 'std';
  let leidoDe = null, grMostrado = 0, tPrev = Date.now();

  const hora = () => new Date().toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit', hour12: true });
  let log = [];
  function bit(t) { log.unshift({ h: hora(), t }); log = log.slice(0, 40); $('opLog').innerHTML = log.map(l => `<div style="padding:4px 0;border-bottom:1px solid var(--line)"><span style="color:var(--dim)">${l.h}</span> ${l.t}</div>`).join(''); }

  const canales = () => (window.F26 && F26.canales && F26.canales()) || [];
  const elCanal = () => canales().find(c => c.n === canal) || null;
  const base = n => `line/ch${n}`;
  const redondear = (v, r) => Math.round(Math.max(r.min, Math.min(r.max, v)) / r.paso) * r.paso;

  // ---- Leer lo que tiene la consola en ese canal ----
  function leerConsola() {
    const c = elCanal(); if (!c || !c.cmp || c.cmp.thr == null) return false;
    const m = c.cmp, auto = C() && C().leer(base(c.n) + '/comp/automode');
    if (m.modelo === 'tube') { k = { ...k, tpk: Math.round((m.peak || 0) * 100), tgn: Math.round((m.gain || 0) * 100), on: !!c.comp }; leidoDe = c.n; return true; }
    if (m.modelo === 'fet') { k = { ...k, on: !!c.comp }; leidoDe = c.n; return true; }
    k = { ...k, modo: auto ? 'fixed' : 'manual', thr: redondear(U().compThr(m.thr), RANGO.thr), rat: redondear(U().compRat(m.ratio), RANGO.rat),
      atk: m.atk == null ? k.atk : redondear(U().compAtk.ms(m.atk), RANGO.atk), rel: m.rel == null ? k.rel : redondear(U().compRel.ms(m.rel), RANGO.rel),
      gan: redondear(U().compGain(m.gain), RANGO.gan), on: !!c.comp };
    leidoDe = c.n; return true;
  }

  // ---- Cambios para la consola ----
  function cambios(n, s, modelo) {
    const b = base(n);
    if (modelo === 'tube') return [[`${b}/comp/peak`, s.tpk / 100], [`${b}/comp/gain`, s.tgn / 100], [`${b}/comp/on`, s.on ? 1 : 0]];
    if (modelo === 'fet') return null;
    const out = [[`${b}/comp/threshold`, U().inv2.thr(s.thr)], [`${b}/comp/ratio`, U().inv2.ratio(s.rat)], [`${b}/comp/gain`, U().inv2.gain(s.gan)],
      [`${b}/comp/softknee`, 1], [`${b}/comp/automode`, s.modo === 'fixed' ? 1 : 0], [`${b}/comp/on`, s.on ? 1 : 0]];
    if (s.modo === 'manual') out.push([`${b}/comp/attack`, U().compAtk.v(s.atk)], [`${b}/comp/release`, U().compRel.v(s.rel)]);
    return out;
  }
  // Cambiar el modelo de compresor cargado en el canal (se deshace con Deshacer)
  function cambiarModelo(destino) {
    const c = elCanal(); if (!c || !C() || !C().activo()) { bit('Activa «Control de la consola» arriba.'); return; }
    const raw = destino === 'std' ? 0 : modelos[destino]; if (raw == null) return;
    const nom = { std: 'estándar', tube: 'Tube (color)', fet: 'FET' }[destino];
    if (C().grupo([[`${base(c.n)}/opt/compmodel`, raw]], `CH ${c.n} compresor → ${nom}`)) { bit(`CH ${c.n} <b>${c.name}</b>: compresor cambiado a ${nom}.`); leidoDe = null; }
  }
  const resumen = (s, modelo) => modelo === 'tube' ? `TUBE · peak ${s.tpk} · gain ${s.tgn}${s.on ? '' : ' · OUT'}` : `${s.modo === 'fixed' ? 'FIXED' : `MANUAL ${s.atk} ms / ${RANGO.rel.fmt(s.rel)}`} · umbral ${s.thr} dB · ${s.rat}:1 · gain +${s.gan} dB${s.on ? '' : ' · OFF'}`;

  function enviar(motivo) {
    if (!C() || !C().activo()) { bit('Activa «Control de la consola» arriba para que el Óptico mueva la 16R.'); return false; }
    const c = elCanal(); if (!c) return false;
    const md = modeloDe(c), ch = cambios(c.n, k, md);
    if (!ch) { bit(`CH ${c.n} tiene el FET: todavía no sé mover sus perillas. Ver la nota de la pestaña.`); return false; }
    const ok = C().grupo(ch, `Óptico F-26 CH ${c.n} ${c.name}: ${resumen(k, md)}`);
    if (ok) bit(`CH ${c.n} <b>${c.name}</b> · ${resumen(k, md)}${motivo ? ` <span style="color:var(--dim)">— ${motivo}</span>` : ''}`);
    return ok;
  }

  // Umbral para comprimir "obj" dB en los picos (pico real del canal, últimos 10 s)
  function umbralPara(c, obj, r) {
    const pk = U().picoCanal(c); if (pk == null) return null;
    const fd = U().faderToDb(c.volume), entrada = pk - (isFinite(fd) ? fd : 0);
    return redondear(Math.round(entrada - obj / (1 - 1 / r)), RANGO.thr);
  }
  function cargarPreset(p, c) {
    if (modeloDe(c) === 'tube') return { s: { ...k, tpk: p.tpk, tgn: k.tgn, on: true }, medido: true };   // la ganancia del Tube no se toca: no cambia el volumen de golpe
    const thr = c ? umbralPara(c, p.obj, p.rat) : null;
    return { s: { ...k, modo: p.modo, thr: thr == null ? -20 : thr, rat: p.rat, atk: p.atk, rel: p.rel, gan: p.gan, on: true }, medido: thr != null };
  }

  // Todos los canales reconocidos por nombre, en un solo cambio
  function autoNombres() {
    if (!C() || !C().activo()) { bit('Activa «Control de la consola» arriba.'); return; }
    const L = canales().map(c => ({ c, p: presetDe(c) })).filter(o => o.p);
    if (!L.length) { bit('No hay canales reconocidos por nombre (voz, coros, metales, bajo, piano).'); return; }
    let todos = [], det = [];
    L.forEach(({ c, p }) => { const md = modeloDe(c), r = cargarPreset(p, c), ch = cambios(c.n, r.s, md);
      if (!ch) { det.push(`CH ${c.n} ${c.name}: tiene el FET, no lo toqué`); return; }
      todos = todos.concat(ch); det.push(`CH ${c.n} ${c.name} (${p.n}) · ${resumen(r.s, md)}${r.medido ? '' : ' · sin pico medido: umbral −20'}`); });
    if (C().grupo(todos, `Óptico F-26 en ${L.length} canales`)) { bit(`✅ Óptico en ${L.length} canales<br><span style="color:var(--dim)">${det.join('<br>')}</span>`); leidoDe = null; }
  }

  // ---- Medidor de reducción (aguja), estimado con el medidor del canal ----
  function grAhora(c) {
    if (!c || !k.on || c.mute || modeloDe(c) !== 'std') return 0;
    const fd = U().faderToDb(c.volume), x = c.meter - (isFinite(fd) ? fd : 0);
    return x > k.thr ? (x - k.thr) * (1 - 1 / k.rat) : 0;
  }
  function aguja() {
    const now = Date.now(), dt = Math.min(0.5, (now - tPrev) / 1000); tPrev = now;
    const c = elCanal(), obj = Math.min(20, grAhora(c));
    const tau = obj > grMostrado ? (k.modo === 'fixed' ? 0.01 : k.atk / 1000) : (k.modo === 'fixed' ? 0.4 : k.rel / 1000);
    grMostrado += (obj - grMostrado) * Math.min(1, dt / Math.max(0.02, tau));
    const pos = 1 - Math.sqrt(Math.max(0, grMostrado) / 20);   // 0 dB a la derecha, −20 a la izquierda
    const ang = -50 + 100 * pos;
    $('opAguja').setAttribute('transform', `rotate(${ang.toFixed(1)} 100 105)`);
    $('opGr').textContent = grMostrado > 0.2 ? '−' + grMostrado.toFixed(1) + ' dB' : '0 dB';
  }
  function escalaVu() {
    return [0, 1, 2, 3, 5, 7, 10, 15, 20].map(d => { const pos = 1 - Math.sqrt(d / 20), a = (-50 + 100 * pos) * Math.PI / 180;
      const x1 = 100 + 78 * Math.sin(a), y1 = 105 - 78 * Math.cos(a), x2 = 100 + 88 * Math.sin(a), y2 = 105 - 88 * Math.cos(a), xt = 100 + 66 * Math.sin(a), yt = 105 - 66 * Math.cos(a);
      return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#2a1d0a" stroke-width="1.5"/><text x="${xt.toFixed(1)}" y="${(yt + 3).toFixed(1)}" font-size="9" text-anchor="middle" fill="#2a1d0a">${d === 1 ? '' : d}</text>`; }).join('');
  }

  // ---- Pantalla ----
  function pintarPerillas() {
    for (const id of Object.keys(RANGO)) { const r = RANGO[id], el = $('opK_' + id); if (el) { el.value = k[id]; $('opV_' + id).textContent = r.fmt(k[id]); } }
    const md = modeloDe(elCanal());
    STD.forEach(id => $('opW_' + id).hidden = md !== 'std'); TUBE.forEach(id => $('opW_' + id).hidden = md !== 'tube');
    $('opFixed').hidden = $('opManual').hidden = md !== 'std';
    $('opVu').style.display = md === 'std' ? 'block' : 'none'; $('opGr').style.display = md === 'std' ? '' : 'none';
    $('opFet').hidden = md !== 'fet';
    $('opTitulo').textContent = md === 'tube' ? 'TUBE · color de válvula' : md === 'fet' ? 'FET' : 'compresor · 16R';
    const man = k.modo === 'manual';
    $('opFixed').classList.toggle('on', !man); $('opManual').classList.toggle('on', man);
    ['atk', 'rel'].forEach(id => { $('opK_' + id).disabled = !man; $('opW_' + id).style.opacity = man ? 1 : 0.4; });
    pintarModelo(md);
    $('opOn').textContent = k.on ? 'IN' : 'OUT'; $('opOn').classList.toggle('on', k.on);
  }
  function pintarCanales() {
    const Cs = canales(), sel = $('opCanal');
    const html = Cs.map(c => { const p = presetDe(c); return `<option value="${c.n}" ${c.n === canal ? 'selected' : ''}>${c.n} ${c.name}${p ? ' · ' + p.n : ''}</option>`; }).join('');
    if (sel.dataset.h !== html) { sel.innerHTML = html; sel.dataset.h = html; }
    let nuevo = false;
    Cs.forEach(c => { const m = modeloDe(c); if (m !== 'std' && c.cmp.raw != null && modelos[m] !== c.cmp.raw) { modelos[m] = c.cmp.raw; nuevo = true; } });
    if (nuevo) try { localStorage.setItem('f26_opModelos', JSON.stringify(modelos)); } catch (e) {}
    const c = elCanal();
    $('opEst').innerHTML = !c ? '—' : U().picoCanal(c) != null ? `Pico del canal ≈${U().picoCanal(c).toFixed(1)} dB` : 'El canal no ha sonado todavía.';
    if (c && c.n !== leidoDe) leidoDe = null;
    pintarModelo(modeloDe(c));
  }

  function pintarModelo(md) {
    const nom = { std: 'Estándar (limpio)', tube: 'Tube (color de válvula)', fet: 'FET' }[md];
    const bs = [];
    if (md !== 'tube' && modelos.tube != null) bs.push(`<button class="sec mini" data-m="tube">Usar Tube (color)</button>`);
    if (md !== 'std') bs.push(`<button class="sec mini" data-m="std">Usar estándar</button>`);
    const html = `Compresor cargado: <b>${nom}</b>${md !== 'tube' && modelos.tube == null ? '<br><span style="color:var(--dim)">Para habilitar «Usar Tube», carga el Tube una vez en cualquier canal desde UC Surface: la app aprende cómo llamarlo.</span>' : ''}<div>${bs.join('')}</div>`;
    const el = $('opModelo'); if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
  }

  let tEnvio = null;
  function tocar(motivo) { pintarPerillas(); if (!vivo) return; clearTimeout(tEnvio); tEnvio = setTimeout(() => enviar(motivo), 250); }

  function init() {
    $('opVu').insertAdjacentHTML('afterbegin', escalaVu());
    $('opPres').innerHTML = PRE.map(p => `<button class="sec mini" data-t="${p.t}">${p.n}</button>`).join('');
    $('opPerfiles').innerHTML = PRE.map(p => `<div style="padding:3px 0"><b>${p.n}:</b> ${p.txt}</div>`).join('');
    $('opVivo').checked = vivo;
    for (const id of Object.keys(RANGO)) {
      const el = $('opK_' + id), r = RANGO[id]; el.min = r.min; el.max = r.max; el.step = r.paso;
      el.oninput = () => { k[id] = +el.value; $('opV_' + id).textContent = r.fmt(k[id]); };
      el.onchange = () => { k[id] = +el.value; tocar(); };
    }
    $('opCanal').onchange = e => { canal = +e.target.value; try { localStorage.setItem('f26_opCanal', canal); } catch (x) {} leidoDe = null; grMostrado = 0; if (!leerConsola()) pintarPerillas(); pintarCanales(); };
    $('opFixed').onclick = () => { k.modo = 'fixed'; tocar(); };
    $('opManual').onclick = () => { k.modo = 'manual'; tocar(); };
    $('opOn').onclick = () => { k.on = !k.on; tocar(k.on ? 'IN' : 'OUT (bypass)'); };
    $('opVivo').onchange = e => { vivo = e.target.checked; try { localStorage.setItem('f26_opVivo', vivo ? '1' : '0'); } catch (x) {} };
    $('opAplicar').onclick = () => enviar();
    $('opLeer').onclick = () => { leerConsola() ? (pintarPerillas(), bit(`Leído de la consola: CH ${canal} · ${resumen(k)}`)) : bit('No pude leer el compresor de ese canal (¿consola conectada?).'); };
    $('opAutoThr').onclick = () => { const c = elCanal(); const p = (c && presetDe(c)) || PRE[0];
      if (modeloDe(c) !== 'std') { bit('Auto-umbral es para el compresor estándar. En el Tube usa los presets o la perilla PEAK.'); return; }
      const thr = c && umbralPara(c, p.obj, k.rat); if (thr == null) { bit('El canal no ha sonado todavía: toca «Auto-umbral» con la banda tocando.'); return; }
      k.thr = thr; tocar(`auto-umbral para comprimir ≈${p.obj} dB en los picos`); };
    $('opPres').onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; const p = PRE.find(x => x.t === b.dataset.t);
      const r = cargarPreset(p, elCanal()); k = r.s; tocar(`preset ${p.n}${r.medido ? '' : ' (sin pico medido: umbral −20)'}`); };
    $('opTodos').onclick = autoNombres;
    $('opModelo').onclick = e => { const b = e.target.closest('[data-m]'); if (b) cambiarModelo(b.dataset.m); };
    let ultModelo = null;
    setInterval(() => { if ($('panelOptico').hidden) return; const md = modeloDe(elCanal()); if (md !== ultModelo) { ultModelo = md; leidoDe = null; }
      if (leidoDe !== canal) leerConsola(); pintarPerillas(); pintarCanales(); }, 1000);
    setInterval(() => { if (!$('panelOptico').hidden) aguja(); }, 50);
    leerConsola(); pintarPerillas(); pintarCanales();
  }
  window.F26Optico = { init };
})();
