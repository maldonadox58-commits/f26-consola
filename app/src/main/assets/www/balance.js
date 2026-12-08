// F-26 Consola — Balance en vivo: aporte de cada canal a la mezcla (medidor + fader) contra la voz principal
(function () {
  const $ = id => document.getElementById(id);
  // tipo de instrumento por nombre y su nivel de referencia respecto a la voz principal
  const TIPOS = [
    { t: 'voz', re: /cant|voz|vocal|domingo|lead/i, ref: 0 },
    { t: 'coro', re: /coro|choir|bgv/i, ref: -4 },
    { t: 'metal', re: /tromp|trump|trp|sax|trob|tromb/i, ref: -3 },
    { t: 'piano', re: /piano|tecl|key/i, ref: -6 },
    { t: 'bajo', re: /baj|bass/i, ref: -4 },
    { t: 'guira', re: /g[uü]ir/i, ref: -8 },
    { t: 'perc', re: /conga|quint|tumb|duo|bong|timb|percu|tambora|bomb|kick/i, ref: -7 },
    { t: 'pista', re: /m[uú]sic|pista|track|playback|usb|laptop|compu|\bpc\b/i, ref: -6 },
  ];
  const tipoDe = (c, todos) => {
    if (c.link) { const par = todos.find(o => o.n !== c.n && o.link && Math.ceil(o.n / 2) === Math.ceil(c.n / 2)); if (par && /m[uú]sic|pista|track|playback|usb|laptop|compu|\bpc\b/i.test(par.name)) return TIPOS.find(x => x.t === 'pista'); }
    return TIPOS.find(x => x.re.test(c.name)) || { t: 'otro', ref: -6 };
  };
  const curve = x => 72.5204177782 + 2.473473992 * x + 0.026567557 * x * x + 0.0000880866 * x * x * x;
  function faderDb(v) { if (!(v > 0)) return -Infinity; if (v >= 100) return 10; let lo = -84, hi = 10; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; curve(m) < v ? lo = m : hi = m; } return (lo + hi) / 2; }

  // ---------- Referencia +4 dBu: ruido rosa generado por el teléfono ----------
  // En la 16R 0 dBFS = +18 dBu → +4 dBu = −14 dBFS = 1.228 V
  const NIVEL_REF = -14, dbuAv = dbu => 0.7746 * Math.pow(10, dbu / 20);
  let ac = null, fuente = null, ganNodo = null;
  function rosaBuffer(ctx) {
    const sr = ctx.sampleRate, n = sr * 8, buf = ctx.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch); let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, e = 0;
      for (let i = 0; i < n; i++) {   // filtro de Paul Kellet (−3 dB/octava)
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856; b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
        d[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926; e += d[i] * d[i];
      }
      const rms = Math.sqrt(e / n), k = 1 / rms;   // RMS = 0 dBFS antes de la ganancia
      for (let i = 0; i < n; i++) d[i] *= k;
    }
    return buf;
  }
  function rosaNivel() { const db = parseFloat($('brNivel').value); $('brNivelTxt').textContent = db + ' dBFS RMS'; if (ganNodo) ganNodo.gain.value = Math.pow(10, db / 20); }
  function rosaOnOff() {
    if (fuente) { try { fuente.stop(); } catch (e) {} fuente = null; $('brPlay').textContent = '▶ Generar ruido rosa'; return; }
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    fuente = ac.createBufferSource(); fuente.buffer = rosaBuffer(ac); fuente.loop = true;
    ganNodo = ac.createGain(); rosaNivel(); fuente.connect(ganNodo); ganNodo.connect(ac.destination); fuente.start();
    $('brPlay').textContent = '■ Parar ruido rosa';
  }
  const lectura = {};   // n -> energía promedio (≈3 s)
  function medirCal(C) {
    const n = +$('brCh').value; if (!n) return;
    const c = C.find(x => x.n === n); if (!c) return;
    const p = lectura[n] || (lectura[n] = { e: 0 });
    if (c.meter > -90) p.e = p.e ? 0.92 * p.e + 0.08 * Math.pow(10, c.meter / 10) : Math.pow(10, c.meter / 10);
    const dbfs = p.e ? 10 * Math.log10(p.e) : -Infinity;
    if (!isFinite(dbfs) || dbfs < -80) { $('brLee').innerHTML = `<span class="hint">CH ${n} sin señal. Conecta la salida del teléfono a ese canal y toca Generar.</span>`; $('brAj').hidden = true; return; }
    const dbu = dbfs + 18, dif = NIVEL_REF - dbfs, ok = Math.abs(dif) <= 1;
    $('brLee').innerHTML = `<div style="font-size:20px;font-weight:700;color:${ok ? 'var(--ok)' : 'var(--warn,#f5a623)'}">${dbu >= 0 ? '+' : ''}${dbu.toFixed(1)} dBu · ${dbuAv(dbu).toFixed(2)} V</div>`
      + `<div class="hint" style="margin:2px 0 0">${dbfs.toFixed(1)} dBFS en el medidor de CH ${n}. Objetivo: +4 dBu = −14 dBFS = 1.23 V. ${ok ? '✅ Calibrado.' : `${dif > 0 ? 'Sube' : 'Baja'} la ganancia de CH ${n} ${Math.abs(dif).toFixed(1)} dB.`}</div>`;
    const ctl = window.F26Control && F26Control.activo();
    $('brAj').hidden = ok || !ctl; $('brAj').dataset.dif = dif.toFixed(1); $('brAj').dataset.n = n;
    $('brAj').textContent = `${dif > 0 ? 'Subir' : 'Bajar'} ganancia de CH ${n} ${Math.abs(dif).toFixed(1)} dB`;
  }
  function ajustarCal() {
    const n = +$('brAj').dataset.n, dif = parseFloat($('brAj').dataset.dif);
    const c = (F26.canales() || []).find(x => x.n === n); if (!c || c.gain == null) return;
    const g = c.gain * 60, ng = Math.max(0, Math.min(60, g + Math.max(-12, Math.min(12, dif))));
    if (!confirm(`CH ${n} ${c.name}: ganancia ${g.toFixed(1)} → ${ng.toFixed(1)} dB para que el ruido rosa marque +4 dBu.`)) return;
    F26Control.grupo([[`line/ch${n}/preampgain`, ng / 60]], `Calibración +4 dBu CH ${n}`);
    if (lectura[n]) lectura[n].e = 0;
  }
  function initCal() {
    const card = document.createElement('div'); card.className = 'card';
    card.innerHTML = `<b>Referencia +4 dBu (ruido rosa)</b>
      <div class="hint" style="margin-top:4px">El teléfono genera ruido rosa. Conecta su salida por cable a un canal de la consola y ajusta hasta que marque <b>+4 dBu = 1.23 V</b> (−14 dBFS; en la 16R 0 dBFS = +18 dBu). Después elige arriba «Referencia: +4 dBu» y todo se balancea contra ese nivel: la voz principal va en +4 dBu y cada instrumento a su distancia de la voz.</div>
      <div class="row" style="margin-top:8px;gap:6px;flex-wrap:wrap"><button id="brPlay">▶ Generar ruido rosa</button>
        <label style="font-size:12px;flex:1;min-width:150px">Nivel del teléfono <span id="brNivelTxt"></span><input id="brNivel" type="range" min="-30" max="-6" step="1" value="-14" style="width:100%"></label></div>
      <div class="row" style="margin-top:6px"><span class="hint" style="margin:0">Entra por:</span><select id="brCh"><option value="0">— elige el canal —</option></select></div>
      <div id="brLee" style="margin-top:8px"></div>
      <div class="row" style="margin-top:6px"><button id="brAj" class="sec" hidden></button></div>`;
    const panel = $('panelBalance'); panel.insertBefore(card, panel.children[1] || null);
    $('brPlay').onclick = rosaOnOff; $('brNivel').oninput = rosaNivel; $('brAj').onclick = ajustarCal; rosaNivel();
    setInterval(() => {
      const C = window.F26 && F26.canales ? F26.canales() : []; const sel = $('brCh');
      const o = '<option value="0">— elige el canal —</option>' + C.map(c => `<option value="${c.n}">CH ${c.n} ${c.name}</option>`).join('');
      if (sel.dataset.o !== o) { const v = sel.value; sel.innerHTML = o; sel.dataset.o = o; sel.value = v; }
      if (!$('panelBalance').hidden) medirCal(C);
    }, 250);
  }

  const prom = {};   // n -> {e: energía promedio, act: segundos activos}
  // Voz principal en cada momento: de los cantantes, el que más entra AHORA (con 1.5 s de confirmación).
  // Los otros cantantes que suenan a la vez se tratan como coro; los que no cantan, no cuentan.
  let lider = null, candidato = null, tCand = 0;
  const esVoz = c => /cant|voz|vocal|domingo|lead/i.test(c.name) && !/coro|choir|bgv/i.test(c.name);
  function elegirLider(C, dt) {
    const vs = C.filter(c => esVoz(c) && !c.mute && prom[c.n] && prom[c.n].rap > -45).sort((a, b) => prom[b.n].rap - prom[a.n].rap);
    const top = vs.length ? vs[0].n : null;
    if (top === lider) { candidato = null; return; }
    if (lider != null && prom[lider] && top != null && prom[top].rap - prom[lider].rap < 3 && prom[lider].rap > -45) return;   // casi iguales: no cambiar
    if (candidato !== top) { candidato = top; tCand = 0; return; }
    tCand += dt; if (tCand >= 1.5) { lider = top; candidato = null; }
  }
  // Tipo de cada canal en este momento (las voces cambian de papel)
  function clasificar(C) {
    const L = lider != null ? prom[lider] : null;
    return C.map(c => {
      let t = tipoDe(c, C), p = prom[c.n] || {}, db = p.db;
      if (t.t === 'voz') {
        if (c.n === lider) { if (p.eL) db = 10 * Math.log10(p.eL); }
        else if (L && p.rap > L.rap - 12) { t = TIPOS.find(x => x.t === 'coro'); return isFinite(db) && p.act > 1.5 ? { c, t, p: { ...p, db }, vozComoCoro: true } : null; }   // canta a la vez: coro
        else return null;                                                         // no está cantando: no cuenta
      }
      return { c, t, p: { ...p, db } };
    }).filter(o => o && o.p.act > 1.5 && isFinite(o.p.db));
  }
  let ultimo = performance.now();

  function tick() {
    const ahora = performance.now(), dt = Math.min(1, (ahora - ultimo) / 1000); ultimo = ahora;
    const C = window.F26 && F26.canales ? F26.canales() : [];
    const vent = parseFloat($('baVent').value);
    const a = Math.exp(-dt / vent);
    for (const c of C) {
      const p = prom[c.n] || (prom[c.n] = { e: 0, act: 0 });
      const med = c.meterProc != null && c.meterProc > -90 ? c.meterProc : c.meter;   // después del procesamiento si la consola lo manda
      const fd = faderDb(c.volume);
      const activo = !c.mute && isFinite(fd) && med > -50;
      const ar = Math.exp(-dt / 1.5);   // ventana corta: ¿quién está cantando ahora?
      p.er = !c.mute && med > -90 ? (p.er ? ar * p.er + (1 - ar) * Math.pow(10, med / 10) : Math.pow(10, med / 10)) : (p.er || 0) * ar;
      p.rap = p.er > 0 ? 10 * Math.log10(p.er) : -Infinity;
      if (activo) { const post = med + fd; p.e = p.e ? a * p.e + (1 - a) * Math.pow(10, post / 10) : Math.pow(10, post / 10); p.act = Math.min(p.act + dt, 600);
        if (lider === c.n) { p.eL = p.eL ? a * p.eL + (1 - a) * Math.pow(10, post / 10) : Math.pow(10, post / 10); p.tL = (p.tL || 0) + dt; } }
      else p.act = Math.max(0, p.act - dt * 0.2);
      p.db = p.e > 0 ? 10 * Math.log10(p.e) : -Infinity; p.fd = fd; p.med = med;
    }
    elegirLider(C, dt); calcular(C); if (!$('panelBalance').hidden) pintar(C);
  }

  let ultimoBal = [];
  // Cálculo liviano del balance para que otras pestañas lo usen (Escuchar)
  function calcular(C) {
    const lista = clasificar(C);
    if (!lista.length) { ultimoBal = []; return; }
    const voces = lista.filter(o => o.t.t === 'voz');
    const SECC = { metal: -1, perc: -4, coro: -3 }, cuenta = {}; lista.forEach(o => cuenta[o.t.t] = (cuenta[o.t.t] || 0) + 1);
    const obj = o => SECC[o.t.t] != null ? SECC[o.t.t] - 10 * Math.log10(cuenta[o.t.t]) : o.t.ref;
    let refDb; if ($('baRef') && $('baRef').value === 'rosa') refDb = NIVEL_REF; else if (voces.length) refDb = voces[0].p.db; else { const ord = lista.map(o => o.p.db - obj(o)).sort((a, b) => a - b); refDb = ord[ord.length >> 1]; }
    ultimoBal = lista.map(o => ({ n: o.c.n, name: o.c.name, tipo: o.t.t, dif: o.p.db - refDb - obj(o), fader: o.p.fd, esRef: !($('baRef') && $('baRef').value === 'rosa') && voces.length && o.c.n === voces[0].c.n, quieto: !!o.vozComoCoro || (o.t.t === 'voz' && (o.p.tL || 0) < 5) }));
  }

  function pintar(C) {
    const conectado = C.length && C.some(c => c.meter > -90);
    $('baEstado').textContent = conectado ? 'midiendo' : 'sin medidores'; $('baEstado').className = 'pill ' + (conectado ? 'ok' : '');
    const lista = clasificar(C);
    // referencia
    const sel = $('baRef');
    const opts = '<option value="auto">Referencia: voz principal (automático)</option><option value="rosa">Referencia: +4 dBu (ruido rosa, 1.23 V)</option>' + C.filter(c => !c.mute).map(c => `<option value="${c.n}">Referencia: CH ${c.n} ${c.name}</option>`).join('');
    if (sel.dataset.o !== opts) { const v = sel.value; sel.innerHTML = opts; sel.dataset.o = opts; if ([...sel.options].some(o => o.value === v)) sel.value = v; }
    let ref = null, refTxt = '';
    const modoRosa = sel.value === 'rosa';
    if (!modoRosa && sel.value !== 'auto') { ref = lista.find(o => String(o.c.n) === sel.value); if (ref) refTxt = `CH ${ref.c.n} ${ref.c.name}`; }
    if (!ref && !modoRosa) { const voces = lista.filter(o => o.t.t === 'voz'); if (voces.length) { ref = voces[0]; refTxt = `voz principal ahora: CH ${ref.c.n} ${ref.c.name}`; } }
    let refDb, sinVoz = false;
    if (modoRosa) { refDb = NIVEL_REF; const v = lista.find(o => o.t.t === 'voz'); refTxt = '+4 dBu (−14 dBFS, 1.23 V) — la voz principal va aquí' + (v ? ` · canta ahora: CH ${v.c.n} ${v.c.name}` : ''); }
    else if (ref) refDb = ref.p.db - (sel.value !== 'auto' ? 0 : ref.t.ref);
    else if (lista.length) { const ord = lista.map(o => o.p.db - o.t.ref).sort((a, b) => a - b); refDb = ord[ord.length >> 1]; sinVoz = true; refTxt = 'mediana de la banda (no hay voz sonando)'; }
    if (!lista.length) { $('baBarras').innerHTML = '<div class="hint">Sin instrumentos sonando todavía (o la consola no está enviando medidores).</div>'; $('baDiag').textContent = 'Esperando a que la banda toque…'; return; }

    const SECC = { metal: -1, perc: -4, coro: -3 };   // nivel de la sección sumada respecto a la voz
    const cuenta = {}; lista.forEach(o => cuenta[o.t.t] = (cuenta[o.t.t] || 0) + 1);
    const objetivo = o => SECC[o.t.t] != null ? SECC[o.t.t] - 10 * Math.log10(cuenta[o.t.t]) : o.t.ref;
    let filas = lista.map(o => ({ ...o, rel: o.p.db - refDb, obj: objetivo(o) })).sort((a, b) => b.rel - a.rel);
    // ¿la voz está muy por encima (o por debajo) de todo? Entonces el problema es la voz, no cada instrumento
    const otros = filas.filter(f => !(ref && f.c.n === ref.c.n)).map(f => f.rel - f.obj).sort((a, b) => a - b);
    const mediana = otros.length ? otros[otros.length >> 1] : 0;
    const vozDesfase = (!sinVoz && Math.abs(mediana) > 3 && otros.length >= 3) ? mediana : 0;
    const x = d => Math.max(0, Math.min(100, (d + 24) / 30 * 100));   // −24…+6 dB
    $('baBarras').innerHTML = filas.map(f => {
      const dif = f.rel - f.obj, cls = dif > 3 ? 'alto' : dif < -3 ? 'bajo' : '';
      return `<div class="ba ${cls}"><div class="nm">CH ${f.c.n} ${f.c.name}</div>
        <div class="tr"><div class="br" style="width:${x(f.rel)}%"></div><div class="ref" style="left:${x(0)}%"></div><div class="tg" style="left:${x(f.obj)}%" title="referencia"></div></div>
        <div class="v">${f.rel >= 0 ? '+' : ''}${f.rel.toFixed(1)} dB</div></div>`;
    }).join('') + `<div class="hint">0 dB = ${refTxt}. Rayita blanca = nivel de referencia de ese instrumento. Azul = muy bajo · naranja = muy alto.</div>`;

    // diagnóstico
    const fuera = filas.filter(f => Math.abs(f.rel - f.obj - vozDesfase) > 3 && !(ref && f.c.n === ref.c.n));
    let html = '';
    if (sinVoz) html += '<div class="zona bajo"><b>No hay voz sonando</b><div>Comparo contra la mediana de la banda. Cuando canten, el balance se toma contra la voz principal.</div></div>';
    const ctl = window.F26Control && F26Control.activo();
    if (vozDesfase && ref) {
      const mv = Math.round(vozDesfase);
      html += `<div class="zona ${vozDesfase < 0 ? 'alto' : 'bajo'}"><b>La voz (CH ${ref.c.n} ${ref.c.name}) está ${Math.abs(vozDesfase).toFixed(1)} dB ${vozDesfase < 0 ? 'por encima' : 'por debajo'} de toda la banda</b><div>En vez de mover todos los canales, ${vozDesfase < 0 ? 'baja' : 'sube'} la voz ${Math.abs(mv)} dB. Lo de abajo ya descuenta esto.</div>`
        + (ctl ? `<div class="ctrlrow" style="display:flex"><button class="sec" onclick="F26Balance.mover(${ref.c.n},${Math.max(-6, Math.min(6, mv))})">${mv > 0 ? 'Subir' : 'Bajar'} la voz ${Math.min(6, Math.abs(mv))} dB</button></div>` : '') + '</div>';
    }
    html += fuera.length ? fuera.map(f => {
      const d = f.rel - f.obj - vozDesfase, mover = Math.round(-d), hacia = mover > 0 ? 'sube' : 'baja';
      const msg = d > 0 ? 'muy alto: tapa a la voz y a los demás' : 'muy bajo: se pierde en la mezcla';
      return `<div class="zona ${d > 0 ? 'alto' : 'bajo'}"><b>CH ${f.c.n} ${f.c.name}: ${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)} dB</b> <span>respecto a su referencia</span><div>${msg}. Sugerencia: ${hacia} el fader ${Math.abs(mover)} dB (ahora ${isFinite(f.p.fd) ? f.p.fd.toFixed(1) : '—'} dB).</div>`
        + (ctl ? `<div class="ctrlrow" style="display:flex"><button class="sec" onclick="F26Balance.mover(${f.c.n},${Math.max(-6, Math.min(6, mover))})">${hacia === 'sube' ? 'Subir' : 'Bajar'} ${Math.min(6, Math.abs(mover))} dB</button></div>` : '') + '</div>';
    }).join('') : '<div class="zona ok"><b>Balance dentro de ±3 dB de la referencia.</b><div>Ningún instrumento se sale de lo esperado respecto a la voz.</div></div>';
    // grupos
    const grupo = t => { const g = filas.filter(f => f.t.t === t); if (!g.length) return null; return 10 * Math.log10(g.reduce((s, f) => s + Math.pow(10, f.rel / 10), 0)); };
    const met = grupo('metal'), per = grupo('perc');
    if (met != null && !sinVoz && met - vozDesfase > SECC.metal + 3) html += `<div class="zona alto"><b>Sección de metales ${met >= 0 ? '+' : ''}${met.toFixed(1)} dB respecto a la voz</b><div>Sumados, los metales tapan a la voz (referencia: ${SECC.metal} dB). Baja la sección pareja o sube la voz.</div></div>`;
    if (per != null && !sinVoz && per - vozDesfase > SECC.perc + 3) html += `<div class="zona alto"><b>Percusión sumada ${per >= 0 ? '+' : ''}${per.toFixed(1)} dB respecto a la voz</b><div>La percusión junta está muy cerca de la voz (referencia: ${SECC.perc} dB).</div></div>`;
    $('baDiag').innerHTML = html + '<div class="hint">Basado en los medidores de la consola (antes del fader) más la posición del fader. No incluye el efecto del cuarto ni de las bocinas.</div>';
  }

  window.F26Balance = {
    init() { setInterval(tick, 250); initCal(); },
    lider: () => lider,
    estado() { return ultimoBal; },
    mover(n, d) { if (!window.F26Control || !F26Control.activo()) { alert('Activa "Control de la consola" arriba.'); return; } F26Control.fader(n, d); },
  };
})();
