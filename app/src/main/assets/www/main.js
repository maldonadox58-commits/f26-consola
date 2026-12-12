// F-26 Consola — Dinámica del Main L&R: presets de F-26 Dinámica pasados al compresor y limitador
// del Fat Channel del Main de la 16R (cero latencia). Umbral calculado con el pico real del Main.
(function () {
  const $ = id => document.getElementById(id);
  const U = () => window.F26Util, C = () => window.F26Control;
  const B = 'main/ch1';

  // Presets (de F-26 Dinámica, adaptados al compresor estándar de la consola)
  // obj = dB que debe comprimir en los picos; mk = compensación
  // Según las claves que mandó tu consola, el Main tiene el compresor estándar completo
  // (umbral, ratio, attack, release, ganancia, soft knee) y limitador — mismas escalas que los canales.
  const PRE = [
    { id: 'orq', n: 'Orquesta en vivo', r: 2, atk: 20, rel: 150, obj: 3, mk: 1.5, txt: 'Pega la mezcla y controla los golpes de metales sin quitar vida.' },
    { id: 'voz', n: 'Voz al frente', r: 3, atk: 15, rel: 120, obj: 4, mk: 2, txt: 'Más control para que la voz no se pierda cuando sube la orquesta.' },
    { id: 'bus', n: 'Bus de mezcla', r: 2, atk: 30, rel: 200, obj: 2, mk: 1, txt: 'Compresión suave de pegamento.' },
    { id: 'mas', n: 'Mastering suave', r: 1.5, atk: 30, rel: 250, obj: 1.5, mk: 0.5, txt: 'Casi transparente: solo redondea los picos.' },
    { id: 'har', n: 'Bus Harrison', r: 2, atk: 30, rel: 150, obj: 2, mk: 1, txt: 'Estilo bus de consola Harrison: 2:1 lento con soft knee, más un EQ de tono suave en el Main. Con EQ estándar: calidez en 100 Hz, menos barro en 350 Hz, menos dureza en 2.5 kHz y aire en 10 kHz. Con el Passive: truco Pultec en 60 Hz (boost 3 / atten 2) y aire en 10 kHz (boost 2, ancho 5, atten 1 en 20 kHz).',
      eq: [[2, 100, 1, 0.7], [3, 350, -1, 0.7], [4, 2500, -1, 1.0], [5, 10000, 1.5, 0.6]],
      pas: { bf: 60, bb: 3, ba: 2, hf: 10, hb: 2, bw: 5, as: 20, ha: 1 } },   // si el Main tiene el Passive: truco Pultec en 60 Hz + aire en 10 kHz   // [banda, Hz, dB, Q] — bandas 2–5 (campanas) del EQ de 6 bandas del Main
    { id: 'fue', n: 'Evento grande', r: 4, atk: 10, rel: 100, obj: 5, mk: 2.5, txt: 'Controla fuerte para proteger el sistema con mucho volumen.' },
  ];
  let sel = 'orq'; try { sel = localStorage.getItem('f26_mainPre') || 'orq'; } catch (e) {}
  let auto = false, log = [], picos = [], ultimoAuto = 0, claves = null, avisado = false;

  // ---- Claves del Main (se buscan en el estado de la consola) ----
  function aplanar(o, pre, out) { if (o && typeof o === 'object' && !(o instanceof Uint8Array) && !Array.isArray(o)) { for (const k in o) aplanar(o[k], pre ? pre + '/' + k : k, out); } else out.push(pre); return out; }
  // El estado completo llega en el volcado zlib de la consola; el caché solo guarda los cambios (PV).
  function zlibClaves(o, pre, out, prof) {
    if (o == null || typeof o !== 'object' || o instanceof Uint8Array || prof > 12) { if (pre) out.push(pre); return out; }
    const ks = Object.keys(o); if (pre && (Object.getOwnPropertySymbols(o).length || !ks.length)) out.push(pre);
    for (const k of ks) zlibClaves(o[k], pre ? pre + '/' + k : k, out, prof + 1); return out;
  }
  function todasClaves(cl) {
    const set = new Set();
    try { zlibClaves(cl.zlibData, '', [], 0).forEach(k => set.add(k)); } catch (e) {}
    try { aplanar(cl.state._data.toJSON(), '', []).forEach(k => set.add(k)); } catch (e) {}
    return [...set];
  }
  function buscarClaves() {
    const cl = window.F26.cliente && F26.cliente(); if (!cl) return null;
    const todas = todasClaves(cl);
    const del = todas.filter(k => k.startsWith(B + '/'));
    if (!del.length) return null;
    const f = re => del.find(k => re.test(k)) || null;
    return { todas: del,
      on: f(/\/comp\/on$/), thr: f(/\/comp\/threshold$/), rat: f(/\/comp\/ratio$/), atk: f(/\/comp\/attack$/), rel: f(/\/comp\/release$/), knee: f(/\/comp\/softknee$/), autom: f(/\/comp\/automode$/), model: f(/\/opt\/compmodel$/), gain: f(/\/comp\/gain$/), red: f(/\/comp\/reduction$/),
      lim: f(/\/limit\/limiteron$/), limThr: f(/\/limit\/threshold$/), limRed: f(/\/limit\/reduction$/) };
  }
  const leer = k => k ? C().leer(k) : null;

  // EQ del Main: estándar (eqgainN…) o plugin. El Passive (tipo Pultec) usa bboost/batten/bfreq/mboost/bbwidth/mfreq/hatten/hsfreq.
  const PASIVO = ['bfreq', 'bboost', 'batten', 'mfreq', 'mboost', 'bbwidth', 'hsfreq', 'hatten'];
  // Escalas del Passive confirmadas con UC Surface (0.333 = 30 Hz, 0.667 = 10 kHz, 1.0 = 20 kHz, 0.15 = 1.50)
  const PAS_NOM = 'EQ Passive (tipo Pultec)';
  const PAS = { bf: [20, 30, 60, 100], hf: [3, 4, 5, 8, 10, 12, 16], as: [5, 10, 20] };
  const pasTxt = () => { const E = 'main/ch1/eq/', r = k => leer(E + k); if (r('bboost') == null) return null;
    const sel = (a, v) => a[Math.round(v * (a.length - 1))], d = v => (v * 10).toFixed(2);
    return `Low ${sel(PAS.bf, r('bfreq'))} Hz: boost ${d(r('bboost'))} · atten ${d(r('batten'))} · High ${sel(PAS.hf, r('mfreq'))} kHz: boost ${d(r('mboost'))} · ancho ${d(r('bbwidth'))} · atten ${d(r('hatten'))} en ${sel(PAS.as, r('hsfreq'))} kHz`; };
  function eqPluginMain() {
    const E = 'main/ch1/eq/', cl = window.F26.cliente && F26.cliente();
    const z = cl && cl.zlibData && cl.zlibData.main && cl.zlibData.main.ch1 && cl.zlibData.main.ch1.eq;
    if (z && 'bboost' in z) return PAS_NOM;
    if (z && !('eqgain2' in z)) return 'EQ plugin';
    if (!z && leer(E + 'bboost') != null) return PAS_NOM;
    return null;
  }

  // ---- Lectura del compresor del Main ----
  let redVista = new Set();
  function compActual() {
    const k = claves; if (!k || !k.thr) return null;
    const raw = { thr: leer(k.thr), rat: leer(k.rat), atk: leer(k.atk), rel: leer(k.rel), gain: leer(k.gain), red: leer(k.red), limThr: leer(k.limThr), limRed: leer(k.limRed) };
    if (raw.red != null) { redVista.add(Math.round(raw.red * 1000)); if (redVista.size > 50) redVista = new Set([...redVista].slice(-50)); }
    return { on: !!leer(k.on), thr: U().compThr(raw.thr), r: raw.rat == null ? null : U().compRat(raw.rat), atk: raw.atk == null ? null : U().compAtk.ms(raw.atk), rel: raw.rel == null ? null : U().compRel.ms(raw.rel), mk: U().compGain(raw.gain), lim: !!leer(k.lim), raw, redVivo: redVista.size > 2 };
  }

  // Pico del Main (percentil 95 de los últimos 10 s), llevado a la entrada del compresor:
  // medidor del Main (post-fader) − fader − compensación, y se deshace la curva del compresor.
  function picoMain() { const ps = picos.map(p => p.v).sort((a, b) => b - a); return ps.length >= 20 ? ps[Math.floor(ps.length * 0.05)] : null; }
  function entradaComp(cmp) {
    const m = window.F26.main(), pk = picoMain(); if (pk == null) return null;
    const fd = U().faderToDb(m.volume); if (!isFinite(fd)) return null;
    let y = pk - fd; if (!cmp || !cmp.on) return y;
    y -= cmp.mk; const r = cmp.r || PRE.find(x => x.id === sel).r; return y <= cmp.thr ? y : cmp.thr + (y - cmp.thr) * r;
  }
  const grDe = (inp, thr, r) => inp != null && inp > thr ? (inp - thr) * (1 - 1 / r) : 0;

  const hora = () => new Date().toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });
  function bit(t, tipo) { log.unshift({ h: hora(), t, tipo }); log = log.slice(0, 60);
    $('mnLog').innerHTML = log.map(l => `<div style="padding:4px 0;border-bottom:1px solid var(--line)"><span style="color:var(--dim)">${l.h}</span> ${l.tipo === 'auto' ? '🤖' : 'ℹ️'} ${l.t}</div>`).join(''); }

  // ---- Aplicar preset ----
  function aplicar(p, motivo) {
    if (!claves || !claves.thr) { C().activo() ? avisoClaves() : C().grupo([], ''); return false; }
    const cmp = compActual(), inp = entradaComp(cmp);
    const thr = inp != null ? Math.max(-56, Math.min(0, Math.round(inp - p.obj / (1 - 1 / p.r)))) : -20;
    const k = claves, cambios = [[k.model, 0], [k.thr, U().inv2.thr(thr)], [k.rat, U().inv2.ratio(p.r)], [k.atk, U().compAtk.v(p.atk)], [k.rel, U().compRel.v(p.rel)], [k.gain, U().inv2.gain(p.mk)], [k.knee, 1], [k.autom, 0], [k.on, 1], [k.lim, 1]];   // automode OFF: si no, la consola ignora attack y release
    let eqTxt = '';
    const eqPlug = eqPluginMain();
    if (p.pas && eqPlug === PAS_NOM) {   // Passive calibrado con UC Surface
      const E = 'main/ch1/eq/', v = p.pas;
      cambios.push([E + 'bfreq', PAS.bf.indexOf(v.bf) / (PAS.bf.length - 1)], [E + 'bboost', v.bb / 10], [E + 'batten', v.ba / 10],
        [E + 'mfreq', PAS.hf.indexOf(v.hf) / (PAS.hf.length - 1)], [E + 'mboost', v.hb / 10], [E + 'bbwidth', v.bw / 10],
        [E + 'hsfreq', PAS.as.indexOf(v.as) / (PAS.as.length - 1)], [E + 'hatten', v.ha / 10], [E + 'eqallon', 1]);
      eqTxt = ` · Passive: ${v.bf} Hz boost ${v.bb} / atten ${v.ba} · ${v.hf} kHz boost ${v.hb} (ancho ${v.bw}) · atten ${v.ha} en ${v.as} kHz`;
    }
    else if (p.eq && eqPlug) eqTxt = ` · EQ: tienes cargado el ${eqPlug} en el Main, no lo toqué (falta calibrarlo)`;
    else if (p.eq) {   // EQ de tono en el Main (mismas escalas que los canales)
      const E = 'main/ch1/eq/', invQ = q => U().eqQInv(q);
      p.eq.forEach(([i, hz, db, q]) => cambios.push([E + 'eqfreq' + i, C().inv.eqHz(hz)], [E + 'eqgain' + i, C().inv.eqDb(db)], [E + 'eqq' + i, invQ(q)], [E + 'eqbandon' + i, 1]));
      cambios.push([E + 'eqallon', 1]);
      eqTxt = ' · EQ ' + p.eq.map(([i, hz, db]) => `${U().fmtHz(hz)} ${db > 0 ? '+' : '−'}${Math.abs(db)}`).join(', ');
    }
    const desc = `Main: ${p.n} · umbral ${thr} dB · ${p.r}:1 · attack ${p.atk} ms · release ${p.rel} ms · +${p.mk} dB · limitador ON${eqTxt}`;
    if (!C().grupo(cambios.filter(c => c[0]), desc)) return false;
    bit(desc + (inp == null ? ' <span style="color:var(--dim)">— sin medir el pico todavía: umbral de arranque −20 dB</span>' : ` <span style="color:var(--dim)">— pico a la entrada ≈${inp.toFixed(1)} dB</span>`), motivo ? 'auto' : 'info');
    return true;
  }
  function reporte() {
    const cl = window.F26.cliente && F26.cliente(); if (!cl) return 'sin conexión';
    const todas = todasClaves(cl); if (!todas.length) return 'la consola todavía no mandó su estado (zlib: ' + (cl.zlibData ? 'sí' : 'no') + ')';
    const main = todas.filter(k => k.startsWith('main/'));
    const dyn = todas.filter(k => !/^line\//.test(k) && /comp|limit|dyn|gate/i.test(k));
    const raices = [...new Set(todas.map(k => k.split('/')[0]))];
    const val = k => { if (!/\/(opt|eq|comp|limit)\//.test(k)) return k; const v = leer(k); return k + ' = ' + (v == null ? '—' : (+v).toFixed(3)); };
    return `F-26 Consola · claves del Main\nRaíces (${raices.length}): ${raices.join(', ')}\n\nMain (${main.length}):\n${main.map(val).join('\n')}\n\nDinámica fuera de canales (${dyn.length}):\n${dyn.join('\n')}`;
  }
  function avisoClaves() {
    if (avisado) return; avisado = true;
    const r = reporte(); window.dlog && dlog(r.replace(/\n/g, ' | ').slice(0, 1500));
    
    bit(claves ? 'No encontré el compresor del Main en lo que manda la consola. Toca «Enviar claves del Main» y mándame ese texto para calibrarlo.' : 'Conecta la consola primero.', 'info');
  }
  function mover(campo, paso) {
    const cmp = compActual(); if (!cmp) return avisoClaves();
    if (campo === 'thr') { const n = Math.max(-56, Math.min(0, cmp.thr + paso)); C().cambiar(claves.thr, U().inv2.thr(n), `Main umbral ${n.toFixed(0)} dB`); }
    if (campo === 'rat' && claves.rat) { const n = Math.max(1, Math.min(10, Math.round(((cmp.r || 2) + paso) * 2) / 2)); C().cambiar(claves.rat, U().inv2.ratio(n), `Main ratio ${n}:1`); }
    if (campo === 'on') C().cambiar(claves.on, cmp.on ? 0 : 1, `Main compresor ${cmp.on ? 'OFF' : 'ON'}`);
    if (campo === 'lim' && claves.lim) C().cambiar(claves.lim, cmp.lim ? 0 : 1, `Main limitador ${cmp.lim ? 'OFF' : 'ON'}`);
    pintar();
  }

  // ---- Automático: mantiene la reducción del preset moviendo el umbral de a 3 dB ----
  function automatico() {
    if (!auto || !C().activo() || !claves || !claves.thr) return;
    if (Date.now() - ultimoAuto < 30000) return;
    const cmp = compActual(), p = PRE.find(x => x.id === sel), inp = entradaComp(cmp);
    if (!cmp || !cmp.on || inp == null || inp < -45) return;   // la banda no está sonando
    const gr = grDe(inp, cmp.thr, cmp.r || p.r);
    let paso = 0; if (gr < p.obj - 1.5) paso = -3; else if (gr > p.obj + 2.5) paso = 3;
    if (!paso) return;
    const n = Math.max(-56, Math.min(0, cmp.thr + paso)); if (n === cmp.thr) return;
    if (C().cambiar(claves.thr, U().inv2.thr(n), `Main umbral ${n} dB (automático)`)) {
      ultimoAuto = Date.now();
      bit(`Main: umbral ${cmp.thr.toFixed(0)} → ${n} dB <span style="color:var(--dim)">— comprimía ≈${gr.toFixed(1)} dB, el preset «${p.n}» quiere ≈${p.obj} dB</span>`, 'auto');
    }
  }

  // ---- Pantalla ----
  function pintar() {
    const cmp = compActual(), p = PRE.find(x => x.id === sel), inp = entradaComp(cmp), pk = picoMain();
    $('mnPres').innerHTML = PRE.map(x => `<button class="${x.id === sel ? '' : 'sec'}" data-id="${x.id}" style="width:auto;margin:0">${x.n}</button>`).join('');
    $('mnTxt').innerHTML = `<b>${p.n}</b>: ${p.txt} ${p.r}:1 · attack ${p.atk} ms · release ${p.rel} ms · comprime ≈${p.obj} dB · compensación +${p.mk} dB · limitador ON.`;
    if (!cmp) { $('mnKv').innerHTML = `<div style="grid-column:1/-1"><b>—</b><span>${claves ? 'Compresor del Main no encontrado' : 'Conecta la consola'}</span></div>`; $('mnEst').textContent = claves ? 'sin compresor' : 'desconectado'; $('mnRaw').textContent = ''; return; }
    $('mnEst').textContent = cmp.on ? (cmp.lim ? 'comp + limitador' : 'compresor ON') : 'compresor OFF';
    const f2 = v => v == null ? '—' : v.toFixed(3);
    $('mnKv').innerHTML = `<div><b>≈${cmp.thr.toFixed(1)} dB</b><span>Umbral</span></div><div><b>${cmp.r == null ? '—' : cmp.r.toFixed(1) + ':1'}</b><span>Ratio</span></div><div><b>${cmp.atk == null ? '—' : cmp.atk.toFixed(1) + ' / ' + Math.round(cmp.rel) + ' ms'}</b><span>Attack / release</span></div>
      <div><b>≈+${cmp.mk.toFixed(1)} dB</b><span>Compensación</span></div><div class="${cmp.lim ? '' : 'off'}"><b>${cmp.lim ? 'ON' : 'OFF'}</b><span>Limitador</span></div>
      <div><b>${f2(cmp.raw.red)}</b><span>Reducción (consola)${cmp.redVivo ? ' · en vivo' : ''}</span></div><div><b>${pk != null ? pk.toFixed(1) : '—'}</b><span>Pico Main dBFS</span></div>`;
    $('mnRaw').textContent = `Valores crudos de la consola · umbral ${f2(cmp.raw.thr)} · ratio ${f2(cmp.raw.rat)} · attack ${f2(cmp.raw.atk)} · release ${f2(cmp.raw.rel)} · ganancia ${f2(cmp.raw.gain)} · reducción ${f2(cmp.raw.red)} · limitador umbral ${f2(cmp.raw.limThr)} · limitador reducción ${f2(cmp.raw.limRed)}`;
    const E = 'main/ch1/eq/', eqOn = !!leer(E + 'eqallon'), bs = [];
    for (let i = 1; i <= 6; i++) { const f = leer(E + 'eqfreq' + i), gq = leer(E + 'eqgain' + i), on = !!leer(E + 'eqbandon' + i); if (f != null && gq != null) bs.push(`<span style="opacity:${on ? 1 : 0.45}">${i}: ${U().fmtHz(U().eqHz(f))} ${U().eqDb(gq) >= 0 ? '+' : '−'}${Math.abs(U().eqDb(gq)).toFixed(1)}${on ? '' : ' (off)'}</span>`); }
    const plug = eqPluginMain();
    if (plug) { const pt = plug === PAS_NOM && pasTxt(); $('mnEq').innerHTML = `<b>${plug} en el Main ${eqOn ? 'ON' : 'OFF'}</b> · ` + (pt || PASIVO.map(x => `${x} ${leer(E + x) == null ? '—' : (+leer(E + x)).toFixed(3)}`).join(' · ')); }
    else $('mnEq').innerHTML = bs.length ? `<b>EQ del Main ${eqOn ? 'ON' : 'OFF'}</b> · ${bs.join(' · ')}` : '';
    $('mnAviso').innerHTML = '<div class="hint">Compresor estándar del Main (umbral, ratio, attack, release, ganancia), con las mismas escalas ya calibradas en los canales. El umbral del limitador todavía no está calibrado: la app solo lo enciende.</div>';
  }

  function init() {
    $('mnPres').onclick = e => { const b = e.target.closest('button'); if (!b) return; sel = b.dataset.id; try { localStorage.setItem('f26_mainPre', sel); } catch (x) {} pintar(); };
    $('mnAplicar').onclick = () => { aplicar(PRE.find(x => x.id === sel)); pintar(); };
    $('mnThrM').onclick = () => mover('thr', -3); $('mnThrP').onclick = () => mover('thr', 3);
    $('mnRatM').onclick = () => mover('rat', -0.5); $('mnRatP').onclick = () => mover('rat', 0.5);
    $('mnClaves').onclick = () => { const t = reporte(); window.NativeNet && NativeNet.share ? NativeNet.share('Claves del Main F-26', t) : (navigator.clipboard && navigator.clipboard.writeText(t)); };
    $('fxClaves').onclick = () => { const t = reporteFX(); window.NativeNet && NativeNet.share ? NativeNet.share('Claves FX F-26', t) : (navigator.clipboard && navigator.clipboard.writeText(t)); };
    $('mnOn').onclick = () => mover('on'); $('mnLim').onclick = () => mover('lim');
    $('mnAuto').onchange = e => { auto = e.target.checked; bit(auto ? 'Automático del Main activado: mueve el umbral de a 3 dB, como máximo cada 30 s' : 'Automático del Main apagado', 'info'); };
    setInterval(() => {   // muestreo del medidor del Main
      const m = window.F26.main && F26.main(); if (!m) return; const now = Date.now(), v = Math.max(m.meterL, m.meterR);
      picos = picos.filter(p => now - p.t < 10000); if (v > -60) picos.push({ t: now, v });
    }, 100);
    setInterval(() => { if (!claves || !claves.thr) claves = buscarClaves(); if (claves && !claves.thr && claves.todas.length > 20) avisoClaves(); automatico(); if (!$('panelMain').hidden) pintar(); }, 1000);
    pintar(); initAux(); rvInit();
  }
  // ---- Bus Harrison en los envíos de monitores (Aux 1–6) ----
  // Mismo carácter que el Bus Harrison del Main, pensado para cuñas: sin compensación de ganancia
  // y con menos aire arriba (menos riesgo de feedback). No hay medidor de los aux: umbral fijo
  // de −10 dB para que solo agarre los picos.
  const AUX_HAR = { r: 2, atk: 30, rel: 150, thr: -10, mk: 0,
    eq: [[2, 100, 1, 0.7], [3, 350, -1, 0.7], [4, 2500, -1, 1.0], [5, 10000, 0.5, 0.6]],
    pas: { bf: 60, bb: 2, ba: 2, hf: 10, hb: 1, bw: 5, as: 20, ha: 1 } };
  // In-ears (por nombre): sin riesgo de feedback → más aire, Tube un poco más firme y limitador encendido para proteger el oído
  const AUX_IEM = { eq: [[2, 100, 1, 0.7], [3, 350, -1, 0.7], [4, 2500, -1, 1.0], [5, 10000, 1.5, 0.6]], pas: { bf: 60, bb: 2, ba: 2, hf: 10, hb: 2, bw: 5, as: 20, ha: 1 }, peak: 35 };
  const TUBE_PEAK_CUNA = 30;
  const esInEar = n => /in.?-?\s*e+a?r|iem|o[ií]do/i.test(nombreAux(n));
  let auxSel = new Set([1, 2, 3, 4, 5, 6]); try { const v = JSON.parse(localStorage.getItem('f26_auxHar') || 'null'); if (Array.isArray(v)) auxSel = new Set(v); } catch (e) {}
  const nombreAux = n => { const d = (C() && C().geqDestinos ? C().geqDestinos() : []).find(x => x.id === 'aux' + n); return (d && d.nombre) || ('Aux ' + n); };
  function eqPluginDe(B) {
    const cl = window.F26.cliente && F26.cliente(); let z = cl && cl.zlibData; for (const p of (B + '/eq').split('/')) z = z && z[p];
    if (z && 'bboost' in z) return PAS_NOM; if (z && !('eqgain2' in z)) return 'EQ plugin';
    if (!z && leer(B + '/eq/bboost') != null) return PAS_NOM; return null;
  }
  function cambiosAux(n) {
    const B = `aux/ch${n}`, cl = window.F26.cliente && F26.cliente(); if (!cl) return null;
    const del = todasClaves(cl).filter(k => k.startsWith(B + '/')); if (!del.length) return null;
    const iem = esInEar(n), p = iem ? { ...AUX_HAR, eq: AUX_IEM.eq, pas: AUX_IEM.pas } : AUX_HAR;
    const f = re => del.find(k => re.test(k)) || null, out = [];
    const k = { model: f(/\/opt\/compmodel$/), thr: f(/\/comp\/threshold$/), rat: f(/\/comp\/ratio$/), atk: f(/\/comp\/attack$/), rel: f(/\/comp\/release$/), gain: f(/\/comp\/gain$/), knee: f(/\/comp\/softknee$/), autom: f(/\/comp\/automode$/), on: f(/\/comp\/on$/) };
    let nota = '';
    const mod = k.model ? +(C().leer(k.model) || 0) : 0;
    if (mod >= 0.05 && mod < 0.15) {   // TubeComp: se ajusta el Peak; el Gain (volumen del monitor) no se toca
      const pkK = f(/\/comp\/peak$/) || B + '/comp/peak', pk = iem ? AUX_IEM.peak : TUBE_PEAK_CUNA, gn = C().leer(B + '/comp/gain');
      out.push([pkK, pk / 100]); if (k.on) out.push([k.on, 1]);
      nota += `TubeComp: peak ${pk} (gain ${gn == null ? '—' : Math.round(gn * 100)} sin tocar)`; }
    else if (mod >= 0.15) nota += 'tiene el FET cargado: no lo toqué';
    else if (k.thr) { out.push( [k.thr, U().inv2.thr(p.thr)], [k.rat, U().inv2.ratio(p.r)], [k.atk, U().compAtk.v(p.atk)], [k.rel, U().compRel.v(p.rel)], [k.gain, U().inv2.gain(p.mk)], [k.knee, 1], [k.autom, 0], [k.on, 1]); nota += `comp 2:1 umbral ${p.thr} dB`; }
    else nota += 'sin compresor en este envío';
    if (iem) { const lim = f(/\/limit\/limiteron$/); if (lim) { out.push([lim, 1]); nota += ' · limitador ON (in-ear)'; } }
    const E = B + '/eq/', plug = eqPluginDe(B);
    if (plug === PAS_NOM) { const v = p.pas;
      out.push([E + 'bfreq', PAS.bf.indexOf(v.bf) / (PAS.bf.length - 1)], [E + 'bboost', v.bb / 10], [E + 'batten', v.ba / 10], [E + 'mfreq', PAS.hf.indexOf(v.hf) / (PAS.hf.length - 1)],
        [E + 'mboost', v.hb / 10], [E + 'bbwidth', v.bw / 10], [E + 'hsfreq', PAS.as.indexOf(v.as) / (PAS.as.length - 1)], [E + 'hatten', v.ha / 10], [E + 'eqallon', 1]);
      nota += ' · Passive 60 Hz / aire suave'; }
    else if (plug) nota += ' · EQ plugin sin calibrar: no lo toqué';
    else if (del.some(x => /\/eq\/eqgain2$/.test(x))) {
      p.eq.forEach(([i, hz, db, q]) => out.push([E + 'eqfreq' + i, C().inv.eqHz(hz)], [E + 'eqgain' + i, C().inv.eqDb(db)], [E + 'eqq' + i, U().eqQInv(q)], [E + 'eqbandon' + i, 1]));
      out.push([E + 'eqallon', 1]); nota += ' · EQ ' + p.eq.map(([, hz, db]) => `${U().fmtHz(hz)} ${db > 0 ? '+' : '−'}${Math.abs(db)}`).join(', ');
    } else nota += ' · sin EQ en este envío';
    return { out: out.filter(c => c[0]), nota };
  }
  function aplicarAux(solo) {
    if (!C().activo()) { C().grupo([], ''); return; }
    const ns = solo ? [solo] : [...auxSel].sort(); if (!ns.length) { bit('Marca al menos un envío de monitor.', 'info'); return; }
    let todos = [], det = [];
    ns.forEach(n => { const r = cambiosAux(n); if (!r) det.push(`Aux ${n} ${nombreAux(n)}: la consola no mandó sus claves`); else { todos = todos.concat(r.out); det.push(`Aux ${n} <b>${nombreAux(n)}</b>: ${r.nota}`); } });
    const avisar = t => { bit(t, 'info'); try { window.F26Harrison && F26Harrison.nota && F26Harrison.nota(t); } catch (e) {} };
    if (!todos.length) { avisar('No pude leer los envíos de monitores. ' + det.join(' · ')); return; }
    const desc = `Bus Harrison en monitores · ${ns.map(nombreAux).join(', ')}`;
    if (C().grupo(todos, desc)) avisar(`✅ ${desc}<br><span style="color:var(--dim)">${det.join('<br>')}</span>`);
  }
  function pintarAux() {
    const el = $('haAux'); if (!el) return;
    const html = [1, 2, 3, 4, 5, 6].map(n => `<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--line)">
      <input type="checkbox" data-aux="${n}" ${auxSel.has(n) ? 'checked' : ''}><div style="flex:1"><b>Aux ${n}</b> ${nombreAux(n)} <span style="color:var(--dim);font-size:12px">${esInEar(n) ? 'in-ear' : 'cuña'}</span></div>
      <button class="sec mini" data-auxsolo="${n}" style="width:auto;margin:0">Solo este</button></div>`).join('');
    if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
  }
  function initAux() {
    const el = $('haAux'); if (!el) return;
    el.onclick = e => { const s = e.target.closest('[data-auxsolo]'); if (s) { aplicarAux(+s.dataset.auxsolo); return; }
      const i = e.target.closest('input[data-aux]'); if (i) { const n = +i.dataset.aux; i.checked ? auxSel.add(n) : auxSel.delete(n); try { localStorage.setItem('f26_auxHar', JSON.stringify([...auxSel])); } catch (x) {} } };
    $('haAuxAplicar').onclick = () => aplicarAux(null);
    setInterval(() => { if (!$('panelHarrison').hidden) pintarAux(); }, 1000); pintarAux();
  }
  // ---- Reverbs FX A / FX B: paso 1, leer sus claves para calibrar presets ----
  function reporteFX() {
    const cl = window.F26.cliente && F26.cliente(); if (!cl) return 'Conecta la consola primero.';
    const todas = todasClaves(cl), raices = [...new Set(todas.map(k => k.split('/')[0]))];
    const fx = todas.filter(k => /^fx\//.test(k));   // solo los procesadores de efecto (el resto ya se leyó)
    const crudo = k => { let o = cl.zlibData; for (const p of k.split('/')) o = o && o[p]; return o; };
    const val = k => { const v = C().leer(k); if (v != null && !isNaN(+v)) return (+v).toFixed(4); const o = crudo(k); return o == null ? '—' : (typeof o === 'object' ? '[obj]' : String(o).slice(0, 40)); };
    return `F-26 Consola · claves de FX (${new Date().toLocaleString('es-DO', { hour12: true })})\nRaíces: ${raices.join(', ')}\n\nFX (${fx.length}):\n${fx.map(k => k + ' = ' + val(k)).join('\n')}`;
  }
  // ---- Reverbs FX A / FX B (Vintage Plate) — escalas calibradas con UC Surface el 12 dic 2026 ----
  // predelay 0–120 ms lineal · reflection 0–1 · LPF 1–15 kHz log · LF damp 20 Hz × 175^v (204 Hz = 0.45, 670 Hz = 0.68) · LF damp gain −12…0 dB
  const PLATE = 0.375;
  const RV = {
    pre: { k: 'predelay', v: ms => Math.max(0, Math.min(1, ms / 120)), x: v => v * 120, f: x => x.toFixed(1) + ' ms', n: 'Predelay' },
    ref: { k: 'reflection', v: r => Math.max(0, Math.min(1, r)), x: v => v, f: x => x.toFixed(2), n: 'Reflection' },
    lpf: { k: 'lpf', v: hz => Math.max(0, Math.min(1, Math.log(hz / 1000) / Math.log(15))), x: v => 1000 * Math.pow(15, v), f: x => (x / 1000).toFixed(2) + ' kHz', n: 'LPF' },
    lff: { k: 'lfdamp_freq', v: hz => Math.max(0, Math.min(1, Math.log(hz / 20) / Math.log(175))), x: v => 20 * Math.pow(175, v), f: x => x.toFixed(1) + ' Hz', n: 'LF Damp Freq' },
    lfg: { k: 'lfdamp_gain', v: db => Math.max(0, Math.min(1, (db + 12) / 12)), x: v => v * 12 - 12, f: x => x.toFixed(2) + ' dB', n: 'LF Damp Gain' },
  };
  const RV_PRE = [
    { id: 'mer', n: 'Merengue / tempo rápido', pre: 30, ref: 0.40, lpf: 7000, lff: 250, lfg: -10, txt: 'Corta y limpia: le da espacio a la voz sin enturbiar la güira ni el bajo.' },
    { id: 'sal', n: 'Salsa', pre: 40, ref: 0.45, lpf: 8000, lff: 250, lfg: -9, txt: 'Un poco más de cola que el merengue; los metales siguen al frente.' },
    { id: 'bac', n: 'Bachata', pre: 60, ref: 0.60, lpf: 9000, lff: 220, lfg: -8, txt: 'Voz con más ambiente y la letra clara gracias al predelay.' },
    { id: 'bal', n: 'Balada / bolero', pre: 80, ref: 0.75, lpf: 10000, lff: 180, lfg: -6, txt: 'Cola larga y brillante para voces lentas.' },
    { id: 'met', n: 'Metales', pre: 25, ref: 0.45, lpf: 7000, lff: 300, lfg: -10, txt: 'Para la FX de trompetas y saxo: ambiente sin que se pierda el ataque.' },
    { id: 'dis', n: 'Discurso / acto', pre: 20, ref: 0.25, lpf: 6000, lff: 300, lfg: -12, txt: 'Casi seca: solo quita lo "muerto" de la voz hablada, sin restar inteligibilidad.' },
  ];
  let rvFx = 1, rvSel = 'mer'; try { rvFx = +localStorage.getItem('f26_rvFx') || 1; rvSel = localStorage.getItem('f26_rvSel') || 'mer'; } catch (e) {}
  const rvLeer = (n, id) => { const v = C().leer(`fx/ch${n}/plugin/${RV[id].k}`); return v == null ? null : +v; };
  function rvPintar() {
    if (!$('rvFx')) return;
    $('rvFx').innerHTML = [1, 2].map(n => `<button class="${n === rvFx ? '' : 'sec'}" data-fx="${n}" style="width:auto;margin:0">FX ${n === 1 ? 'A' : 'B'}</button>`).join('');
    $('rvPres').innerHTML = RV_PRE.map(p => `<button class="${p.id === rvSel ? '' : 'sec'} mini" data-rv="${p.id}">${p.n}</button>`).join('');
    const p = RV_PRE.find(x => x.id === rvSel);
    $('rvTxt').innerHTML = `<b>${p.n}</b>: ${p.txt}<br>Predelay ${p.pre} ms · Reflection ${p.ref} · LPF ${(p.lpf / 1000).toFixed(1)} kHz · LF Damp ${p.lff} Hz / ${p.lfg} dB`;
    const t = C().leer(`fx/ch${rvFx}/type`);
    const act = Object.keys(RV).map(id => { const v = rvLeer(rvFx, id); return `<div><b>${v == null ? '—' : RV[id].f(RV[id].x(v))}</b><span>${RV[id].n}</span></div>`; }).join('');
    $('rvAct').innerHTML = act;
    $('rvAviso').innerHTML = t == null ? 'Conecta la consola para ver la reverb.' : Math.abs(+t - PLATE) > 0.01 ? '<span style="color:#f5a623">Esta FX no tiene cargada la Vintage Plate: los presets solo funcionan con ella.</span>' : 'FX con Vintage Plate Reverb.';
  }
  function rvAplicar() {
    const t = C().leer(`fx/ch${rvFx}/type`);
    if (t != null && Math.abs(+t - PLATE) > 0.01) { bit('La FX elegida no tiene la Vintage Plate cargada: no apliqué el preset.', 'info'); return; }
    const p = RV_PRE.find(x => x.id === rvSel), B = `fx/ch${rvFx}/plugin/`;
    const cambios = Object.keys(RV).map(id => [B + RV[id].k, RV[id].v(p[id])]);
    if (C().grupo(cambios, `Reverb FX ${rvFx === 1 ? 'A' : 'B'}: ${p.n}`)) bit(`Reverb FX ${rvFx === 1 ? 'A' : 'B'} → <b>${p.n}</b> · predelay ${p.pre} ms · reflection ${p.ref} · LPF ${(p.lpf / 1000).toFixed(1)} kHz · LF damp ${p.lff} Hz / ${p.lfg} dB`, 'info');
    rvPintar();
  }
  function rvInit() {
    if (!$('rvFx')) return;
    $('rvFx').onclick = e => { const b = e.target.closest('[data-fx]'); if (!b) return; rvFx = +b.dataset.fx; try { localStorage.setItem('f26_rvFx', rvFx); } catch (x) {} rvPintar(); };
    $('rvPres').onclick = e => { const b = e.target.closest('[data-rv]'); if (!b) return; rvSel = b.dataset.rv; try { localStorage.setItem('f26_rvSel', rvSel); } catch (x) {} rvPintar(); };
    $('rvAplicar').onclick = rvAplicar;
    setInterval(() => { if (!$('panelMain').hidden) rvPintar(); }, 1000); rvPintar();
  }
  function elegir(id) { if (!PRE.some(x => x.id === id)) return; sel = id; try { localStorage.setItem('f26_mainPre', sel); } catch (x) {} document.getElementById('tabMain').click(); pintar(); bit('Preset «' + PRE.find(x => x.id === id).n + '» elegido. Tócalo en «Aplicar preset al Main» con la banda tocando.', 'info'); }
  window.F26Main = { init, elegir };
})();
