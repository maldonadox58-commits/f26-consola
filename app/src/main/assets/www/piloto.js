// F-26 Consola — Piloto automático: decide y ajusta la mezcla de a poco, con topes y respetando al técnico
(function () {
  const $ = id => document.getElementById(id);
  const U = () => window.F26Util, C = () => window.F26Control;
  const orig = new Map();          // clave -> valor crudo antes del primer cambio del piloto
  const escrito = new Map();       // clave -> último valor que escribió el piloto
  const bloqueo = new Map();       // canal -> hasta cuándo está "en manos del técnico"
  const enfriar = new Map();       // canal:tipo -> no tocar antes de…
  const acumFader = new Map(), acumEq = new Map(), usoBanda = new Map(), histZona = new Map(), dirBanda = new Map();   // dirBanda: canal:banda -> {dir, t}   // canal:banda -> frecuencia que le asignó el piloto
  let on = false, log = [], pendientes = [], razon = [], ultimaAccion = 0, ultimoInforme = 0;
  const compHecho = new Set();     // canales cuyo compresor ya ajustó (una sola vez)
  let excl = new Set(); try { excl = new Set(JSON.parse(localStorage.getItem('f26_piExcl') || '[]')); } catch (e) {}
  let exclIni = false;
  const RE_PISTA = /m[uú]sic|pista|track|playback|usb|laptop|compu|\bpc\b/i;
  const esPista = c => RE_PISTA.test(c.name);
  const permitido = c => !excl.has(c.n);   // manda la lista (la pista viene marcada por defecto)
  // Qué instrumento cree el piloto que es, solo por el nombre del canal
  function queEs(c) {
    const n = c.name || '';
    if (RE_PISTA.test(n)) return 'música';
    if (/cant|voz|vox|lead|domingo/i.test(n)) return 'voz';
    if (/coro/i.test(n)) return 'coro';
    if (/baj|bass/i.test(n)) return 'bajo';
    if (/trump|tromp|sax|trom?b[oó]|metal/i.test(n)) return 'metal';
    if (/g[uü]ira|guiro|shaker|maraca/i.test(n)) return 'güira';
    if (/conga|quinto|duo|tumba|bong|timbal|tambora|bombo|kick|tom|perc/i.test(n)) return 'percusión';
    if (/piano|teclado|key/i.test(n)) return 'piano';
    return 'no sé — solo nivel y EQ';
  }
  function pintarExcl(Cs) {
    if (!Cs.length) return;
    if (!exclIni) { exclIni = true; if (!localStorage.getItem('f26_piExcl')) { Cs.forEach(c => { if (esPista(c) || (c.link && Cs.some(o => o.n !== c.n && o.link && Math.ceil(o.n / 2) === Math.ceil(c.n / 2) && esPista(o)))) excl.add(c.n); }); guardarExcl(); } }
    const html = Cs.map(c => `<label><input type="checkbox" data-n="${c.n}" ${excl.has(c.n) ? 'checked' : ''}> ${c.n} ${c.name} <span style="color:var(--dim);font-size:11px">(${queEs(c)})</span></label>`).join('');
    const el = $('piExcl'); if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html;
      el.querySelectorAll('input').forEach(i => i.onchange = () => { const n = +i.dataset.n; i.checked ? excl.add(n) : excl.delete(n); guardarExcl(); el.dataset.h = ''; }); }
  }
  function guardarExcl() { try { localStorage.setItem('f26_piExcl', JSON.stringify([...excl])); } catch (e) {} }

  const hora = () => new Date().toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });
  function bit(txt, tipo) { log.unshift({ h: hora(), txt, tipo }); log = log.slice(0, 120); $('piLog').innerHTML = log.map(l => `<div style="padding:4px 0;border-bottom:1px solid var(--line)"><span style="color:var(--dim)">${l.h}</span> ${l.tipo === 'auto' ? '🤖' : l.tipo === 'man' ? '✋' : 'ℹ️'} ${l.txt}</div>`).join(''); }

  // ¿Alguien (no el piloto) movió algo de este canal?
  function revisarManual(Cs) {
    for (const [k, v] of escrito) {
      const actual = C().leer(k); if (actual == null) continue;
      if (Math.abs(actual - v) > 0.004) {
        if (k.startsWith('geq/')) { if (libre('geq')) bit('GEQ del Main: lo moviste tú — la compensación de aire se queda quieta 5 min', 'man'); bloqueo.set('geq', Date.now() + 300000); escrito.delete(k); continue; }
        const n = parseInt(k.split('/')[1].replace('ch', ''));
        if (!bloqueo.has(n) || bloqueo.get(n) < Date.now()) bit(`CH ${n}: lo moviste tú — no lo toco por 30 s`, 'man');
        bloqueo.set(n, Date.now() + 30000); escrito.delete(k);
      }
    }
  }
  const libre = n => !(bloqueo.get(n) > Date.now());
  const frio = (n, t, ms) => { const k = n + ':' + t; if (enfriar.get(k) > Date.now()) return false; return ms ? (enfriar.set(k, Date.now() + ms), true) : true; };

  // Aplicar (o sugerir) un conjunto de cambios
  function hacer(n, cambios, desc, por, alHacer) {
    if ($('piModo').value === 'sugerir') {
      if (!pendientes.some(p => p.desc === desc)) { pendientes.unshift({ n, cambios, desc, por, alHacer }); pendientes = pendientes.slice(0, 6); pintarSug(); }
      return false;
    }
    cambios.forEach(([k]) => { if (!orig.has(k)) orig.set(k, C().leer(k)); });
    if (!C().grupo(cambios, 'Piloto: ' + desc)) return false;
    cambios.forEach(([k, v]) => escrito.set(k, v));
    bit(`${desc} <span style="color:var(--dim)">— ${por}</span>`, 'auto');
    if (alHacer) alHacer();
    return true;
  }
  function pintarSug() {
    $('piSug').innerHTML = pendientes.map((p, i) => `<div class="zona alto"><b>${p.desc}</b><div>${p.por}</div><div class="ctrlrow" style="display:flex"><button onclick="F26Piloto.aceptar(${i})">Aplicar</button><button class="sec" onclick="F26Piloto.descartar(${i})">Descartar</button></div></div>`).join('');
  }

  // ---------- Reglas ----------
  // Compresor: la app decide todo según el instrumento (lo enciende, ratio, umbral según el pico real y ganancia de salida)
  // [nombre, ratio, dB a comprimir, attack ms, release ms]
  const PRESET = [[/cant|voz|vox|coro|lead|domingo/i, 3, 4, 10, 120], [/baj|bass/i, 4, 5, 25, 200], [/trump|tromp|sax|trom?b[oó]|metal/i, 3, 3, 15, 100],
    [/conga|quinto|duo|tumba|bong|timbal|tambora|g[uü]ira|perc|bombo|kick/i, 4, 3, 5, 80], [/piano|teclado|key/i, 2, 2, 20, 150]];
  function reglaCompresor(Cs) {
    if (!$('piComp').checked) return false;
    for (const c of Cs) {
      const k = c.cmp; if (!k || k.modelo !== 'std' || k.thr == null || c.mute || !(c.meter > -45) || !libre(c.n) || !permitido(c)) continue;
      if (parejas(Cs).some(([x, y]) => (x.n === c.n || y.n === c.n) && (esPista(x) || esPista(y)))) continue;   // la pista ya viene mezclada y comprimida
      const pico = U().picoCanal(c); if (pico == null) continue;
      const p = PRESET.find(([re]) => re.test(c.name)); if (!p) continue;   // nombre que no conozco: no le toco la dinámica
      const rs = p[1], obj = p[2], atk = p[3], rel = p[4];
      const tiemposBien = k.atk == null || (Math.abs(Math.log(U().compAtk.ms(k.atk) / atk)) < 0.4 && Math.abs(Math.log(U().compRel.ms(k.rel) / rel)) < 0.4);
      const thr = U().compThr(k.thr), r = U().compRat(k.ratio), gr = c.comp && pico > thr ? (pico - thr) * (1 - 1 / r) : 0;
      const bien = c.comp && Math.abs(r - rs) < 0.6 && gr >= obj - 2 && gr <= obj + 3 && tiemposBien;
      if (bien || !frio(c.n, 'comp')) continue;
      frio(c.n, 'comp', 45000);
      const nThr = Math.max(-56, Math.min(0, pico - obj / (1 - 1 / rs)));
      const nGn = Math.max(0, Math.min(28, Math.round(obj * 0.6 * 2) / 2));   // compensa más o menos lo que comprime
      const b = `line/ch${c.n}/comp`;
      const cambios = [[`${b}/threshold`, U().inv2.thr(nThr)], [`${b}/ratio`, U().inv2.ratio(rs)], [`${b}/gain`, U().inv2.gain(nGn)], [`${b}/attack`, U().compAtk.v(atk)], [`${b}/release`, U().compRel.v(rel)]];
      if (!c.comp) cambios.unshift([`${b}/on`, 1]);
      return hacer(c.n, cambios, `CH ${c.n} ${c.name}: compresor ${c.comp ? '' : 'ENCENDIDO · '}umbral ${nThr.toFixed(0)} dB · ${rs}:1 · salida +${nGn} dB · attack ${atk} ms · release ${rel} ms`,
        !c.comp ? 'estaba apagado' : gr < obj - 2 ? `casi no comprimía (≈${gr.toFixed(0)} dB, quiero ≈${obj})` : gr > obj + 3 ? `aplastaba ≈${gr.toFixed(0)} dB (quiero ≈${obj})` : !tiemposBien ? `tiempos de attack/release para ${c.name}` : `ratio ${r.toFixed(1)}:1 → ${rs}:1 para ${c.name}`);
    }
    return false;
  }
  // Pareja estéreo (impar/par consecutivos enlazados, la pista, o nombres iguales): con la misma señal deben quedar al mismo nivel
  function parejas(Cs) {
    const base = n => String(n).toLowerCase().replace(/\s*(l|r|izq|der|left|right|1|2)$/i, '').trim();
    const out = [];
    for (const a of Cs) { if (a.n % 2 !== 1) continue; const b = Cs.find(x => x.n === a.n + 1); if (!b) continue;
      if ((a.link && b.link) || esPista(a) || esPista(b) || base(a.name) === base(b.name)) out.push([a, b]); }
    return out;
  }
  function reglaPareja(Cs) {
    if (!$('piFad').checked) return false;
    for (const [a, b] of parejas(Cs)) {
      const tag = `par ${a.n}-${b.n}`;
      if (a.mute || b.mute) { razon.push(tag + ' en mute'); continue; }
      if (!permitido(a) || !permitido(b)) { razon.push(tag + ' excluido'); continue; }
      if (!libre(a.n) || !libre(b.n)) { razon.push(tag + ' en tus manos'); continue; }
      if (!(a.meter > -50 && b.meter > -50) || Math.abs(a.meter - b.meter) > 3) { razon.push(tag + ' señal distinta'); continue; }   // tiene que ser la misma señal en los dos
      const fa = U().faderToDb(a.volume), fb = U().faderToDb(b.volume); if (!isFinite(fa) || !isFinite(fb)) continue;
      const postA = a.meter + fa, postB = b.meter + fb, dif = postB - postA;
      razon.push(`${tag} fader ${fa.toFixed(1)}/${fb.toFixed(1)} dif ${dif.toFixed(1)}`);
      if (Math.abs(dif) <= 1.5 || !frio(b.n, 'par')) continue;
      frio(b.n, 'par', 5000);
      const paso = Math.max(-3, Math.min(3, -dif)), nuevo = Math.min(10, fb + paso);
      return hacer(b.n, [[`line/ch${b.n}/volume`, U().curve(nuevo) / 100]], `CH ${b.n} ${b.name}: fader ${fb.toFixed(1)} → ${nuevo.toFixed(1)} dB`,
        `pareja estéreo con CH ${a.n} ${a.name}: estaba ${dif > 0 ? '+' : ''}${dif.toFixed(1)} dB`);
    }
    return false;
  }

  // Filtro pasa-altos según el instrumento: solo lo SUBE si está apagado o muy bajo (nunca lo baja)
  const HPF = [[/bajo|bass|bombo|kick|pista|m[uú]sic|track|mano/i, 0], [/g[uü]ira|guiro|shaker|maraca/i, 300], [/trump|tromp/i, 150],
    [/voz|vox|cantante|coro|lead|domingo/i, 100], [/sax|alto|tenor/i, 100], [/trom?b[oó]/i, 80], [/piano|teclado|key/i, 60],
    [/conga|quinto|duo|tumba|bong|timbal|tambora|perc/i, 60]];
  function reglaHpf(Cs) {
    if (!$('piEq').checked) return false;
    for (const c of Cs) {
      if (c.mute || !(c.meter > -50) || !permitido(c) || !libre(c.n) || c.hpf == null) continue;
      const t = HPF.find(([re]) => re.test(c.name)); if (!t || !t[1]) continue;
      const hz = U().hpfHz ? U().hpfHz(c.hpf) : (c.hpf <= 0.001 ? 0 : 36 * Math.pow(1000 / 36, c.hpf));
      if (hz >= t[1] * 0.8 || !frio(c.n, 'hpf', 20000)) continue;
      return hacer(c.n, [[`line/ch${c.n}/filter/hpf`, Math.log(t[1] / 36) / Math.log(1000 / 36)]],
        `CH ${c.n} ${c.name}: HPF ${hz ? Math.round(hz) + ' Hz' : 'apagado'} → ${t[1]} Hz`, 'quita retumbe y ruido de escenario que ese instrumento no necesita');
    }
    return false;
  }
  // Entrada saturando: bajar ganancia 3 dB y subir el fader 3 dB (la mezcla queda igual, sin distorsión)
  const sat = new Map();
  function reglaGanancia(Cs) {
    if (!$('piGanAuto') || !$('piGanAuto').checked) return false;
    for (const c of Cs) {
      const h = (sat.get(c.n) || []).concat(c.meter > -6 ? 1 : 0).slice(-3); sat.set(c.n, h);
      if (h.length < 3 || h.some(x => !x) || c.mute || !permitido(c) || !libre(c.n) || c.gain == null || !frio(c.n, 'gan', 10000)) continue;
      const g = c.gain * 60, ng = Math.max(0, g - 3), fd = U().faderToDb(c.volume), nf = Math.min(10, (isFinite(fd) ? fd : -84) + (g - ng));
      sat.set(c.n, []);
      return hacer(c.n, [[`line/ch${c.n}/preampgain`, ng / 60], [`line/ch${c.n}/volume`, U().curve(nf) / 100]],
        `CH ${c.n} ${c.name}: ganancia ${g.toFixed(1)} → ${ng.toFixed(1)} dB y fader +${(g - ng).toFixed(1)} dB`, `la entrada está muy caliente (${c.meter.toFixed(0)} dB), riesgo de distorsión`);
    }
    return false;
  }

  // Paneo de orquesta: solo si toda la familia está al centro (si ya la paneaste tú, se respeta)
  const FAM = [['metales', /trump|tromp|sax|trom?b[oó]|metal/i, 0.30], ['percusión', /conga|quinto|duo|tumba|bong|timbal|tambora|g[uü]ira|perc|shaker|maraca/i, 0.25], ['coros', /coro/i, 0.20]];
  const panTxt = v => { const x = Math.round((v - 0.5) * 200); return x === 0 ? 'C' : (x < 0 ? 'L' : 'R') + Math.abs(x); };
  const panHecho = new Set();
  function reglaPan(Cs) {
    if (!$('piPan') || !$('piPan').checked) return false;
    for (const [fam, re, r] of FAM) {
      if (panHecho.has(fam)) continue;
      const m = Cs.filter(c => re.test(c.name) && !c.link && c.pan != null && permitido(c) && libre(c.n)).sort((a, b) => a.n - b.n);
      panHecho.add(fam);
      if (m.length < 2) continue;
      if (m.some(c => Math.abs(c.pan - 0.5) > 0.01)) { bit(`Paneo de ${fam}: ya lo tienes abierto (${m.map(c => c.name + ' ' + panTxt(c.pan)).join(', ')}) — lo respeto`, 'info'); continue; }
      // repartir de izquierda a derecha, alternando lados para que canales vecinos no queden juntos
      const pos = m.map((_, i) => m.length === 1 ? 0 : -r + 2 * r * i / (m.length - 1));
      const orden = []; let a = 0, b = pos.length - 1; while (a <= b) { orden.push(pos[a++]); if (a <= b) orden.push(pos[b--]); }
      const cambios = m.map((c, i) => [`line/ch${c.n}/pan`, 0.5 + orden[i] / 2]);
      return hacer(m[0].n, cambios, `Paneo de ${fam}: ${m.map((c, i) => c.name + ' ' + panTxt(0.5 + orden[i] / 2)).join(', ')}`, 'estaban todos al centro, uno encima del otro');
    }
    // Lo que debe ir al centro: voz principal, bajo, bombo
    for (const c of Cs) {
      if (!/cantante|voz|vox|lead|domingo|baj|bass|bombo|kick/i.test(c.name) || /coro/i.test(c.name) || c.link || c.pan == null || !permitido(c) || !libre(c.n) || panHecho.has('c' + c.n)) continue;
      panHecho.add('c' + c.n);
      if (Math.abs(c.pan - 0.5) > 0.05) return hacer(c.n, [[`line/ch${c.n}/pan`, 0.5]], `CH ${c.n} ${c.name}: paneo ${panTxt(c.pan)} → C`, 'la voz principal, el bajo y el bombo van al centro');
    }
    return false;
  }

  // Gate / expander: mide el ruido de fondo (lo que entra entre frases) y el nivel cuando toca, y pone el umbral en medio
  const GFAM = [[/conga|quinto|duo|tumba|bong|timbal|tambora|bombo|kick|tom/i, 'gate', 8], [/trump|tromp|sax|trom?b[oó]|metal/i, 'expander', 6], [/cant|coro|voz|vox|domingo|lead/i, 'expander', 6]];
  const histNivel = new Map();
  function reglaGate(Cs) {
    if (!$('piGate') || !$('piGate').checked) return false;
    for (const c of Cs) {
      const fam = GFAM.find(([re]) => re.test(c.name)); if (!fam || !c.gt || c.gt.thr == null || c.mute || !permitido(c) || !libre(c.n)) continue;
      if (parejas(Cs).some(([x, y]) => (x.n === c.n || y.n === c.n) && (esPista(x) || esPista(y)))) continue;
      const h = (histNivel.get(c.n) || []).slice().sort((a, b) => a - b); if (h.length < 20) continue;
      const fondo = h[Math.floor(h.length * 0.1)], toca = h[Math.floor(h.length * 0.95)], hueco = toca - fondo;
      if (toca < -50 || !frio(c.n, 'gate')) continue;
      const b = `line/ch${c.n}/gate`, thrAct = U().gateThr(c.gt.thr);
      if (hueco < 12) {
        if (!c.gate) continue;
        frio(c.n, 'gate', 60000);
        return hacer(c.n, [[`${b}/on`, 0]], `CH ${c.n} ${c.name}: gate APAGADO`, `entre frases entra casi lo mismo que cuando toca (${hueco.toFixed(0)} dB de diferencia): la puerta cortaría notas`);
      }
      const quiero = Math.max(-80, Math.min(toca - 10, fondo + fam[2]));
      if (c.gate && Math.abs(thrAct - quiero) < 4 && c.gt.exp === (fam[1] === 'expander')) continue;
      frio(c.n, 'gate', 60000);
      const cambios = [[`${b}/threshold`, U().gateInv(quiero)], [`${b}/expander`, fam[1] === 'expander' ? 1 : 0]];
      if (fam[1] === 'gate' && (c.gt.range == null || c.gt.range < 0.2)) cambios.push([`${b}/range`, 30 / 84]);   // cierra unos −30 dB, no a silencio total
      if (!c.gate) cambios.push([`${b}/on`, 1]);
      return hacer(c.n, cambios, `CH ${c.n} ${c.name}: ${fam[1]} ${c.gate ? '' : 'ENCENDIDO · '}umbral ${quiero.toFixed(0)} dB`,
        `ruido de fondo ${fondo.toFixed(0)} dB, tocando ${toca.toFixed(0)} dB: el umbral queda ${fam[2]} dB arriba del fondo para quitar el sangrado de los otros instrumentos`);
    }
    return false;
  }

  function reglaBalance(Cs) {
    if (!$('piFad').checked || !window.F26Balance) return false;
    const bal = F26Balance.estado().filter(b => !b.esRef && !b.quieto && b.tipo !== 'pista' && Math.abs(b.dif) > 3).sort((a, b) => Math.abs(b.dif) - Math.abs(a.dif));
    for (const b of bal) {
      const c = Cs.find(x => x.n === b.n); if (!c || c.mute || !libre(b.n) || !permitido(c) || !frio(b.n, 'fad')) continue;
      const acum = acumFader.get(b.n) || 0, paso = b.dif > 0 ? -3 : 3;   // pasos de 3 dB (el doble o la mitad de potencia)
      if (Math.abs(acum + paso) > 9) continue;
      frio(b.n, 'fad', 5000);
      const fd = U().faderToDb(c.volume), nuevo = Math.min(10, (isFinite(fd) ? fd : -84) + paso);
      if (hacer(b.n, [[`line/ch${b.n}/volume`, U().curve(nuevo) / 100]], `CH ${b.n} ${b.name}: fader ${fd.toFixed(1)} → ${nuevo.toFixed(1)} dB`,
        `estaba ${b.dif > 0 ? '+' : ''}${b.dif.toFixed(1)} dB respecto a su nivel con la voz`)) acumFader.set(b.n, acum + paso);
      return true;
    }
    return false;
  }
  function reglaEq(Cs) {
    if (!$('piEq').checked || !window.F26Escuchar) return false;
    const um = F26Escuchar.umbral ? F26Escuchar.umbral() : 4;
    const todas = F26Escuchar.zonas();
    razon.push('zonas ' + todas.map(z => z.n.split(' ')[0] + (z.d >= 0 ? '+' : '') + z.d.toFixed(1)).join(' ') + ` (margen ${um}, ${F26Escuchar.objetivo ? F26Escuchar.objetivo() : '?'})`);
    todas.forEach(z => { const sg = z.d > um ? 1 : z.d < -um ? -1 : 0; const h = (histZona.get(z.n) || []).concat(sg).slice(-3); histZona.set(z.n, h); });
    const confirmada = z => { const h = histZona.get(z.n) || []; const sg = z.d > 0 ? 1 : -1; return h.length === 3 && h.every(x => x === sg); };
    const zonas = todas.filter(z => Math.abs(z.d) > um && confirmada(z)).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
    const bal = window.F26Balance ? F26Balance.estado() : [];
    const cubre = (c, z) => esPista(c) || (z.pref && z.pref.test(c.name) && (() => { const [lo, hi] = F26Escuchar.rangoDe(c.name); return z.fz >= lo && z.fz <= hi; })());
    for (const z of zonas) {
      if (z.d > 0 && bal.some(b => !b.esRef && b.dif > 2 && b.tipo !== 'pista' && z.pref && z.pref.test(b.name))) continue;   // primero el volumen
      const cand = Cs.filter(c => !c.mute && c.meter > -40 && libre(c.n) && permitido(c) && c.bands && cubre(c, z)).sort((a, b) => b.meter - a.meter);
      for (const c of cand) {
        if (!frio(c.n, 'eq')) continue;
        const base = `line/ch${c.n}/eq`;
        if (z.d > 0) {
          // sobra la zona: cortar 1 dB en la banda media más cercana
          const acum = acumEq.get(c.n) || 0; if (acum <= -6) continue;
          // Elegir banda: la que ya está en esa zona, o una libre (plana) en el orden natural; nunca mover una banda ocupada
          const natural = z.fz < 120 ? [1, 2] : z.fz < 1000 ? [2, 1, 3] : z.fz < 5000 ? [3, 2, 4] : [4, 3];
          const cerca = k => { const bd = c.bands[k - 1]; return bd && bd.f != null && Math.abs(Math.log2(U().eqHz(bd.f) / z.fz)) < 0.5; };
          const usadaPorMi = k => usoBanda.get(c.n + ':' + k);
          const libreBanda = k => { const bd = c.bands[k - 1]; return bd && bd.g != null && !usadaPorMi(k) && Math.abs(U().eqDb(bd.g)) < 0.5; };
          let i = natural.find(k => cerca(k) && (!usadaPorMi(k) || Math.abs(Math.log2(usadaPorMi(k) / z.fz)) < 0.5));
          if (!i) i = natural.find(libreBanda);
          if (!i) continue;                                         // no hay banda libre: no tocar
          const bd = c.bands[i - 1];
          const db0 = dirBanda.get(c.n + ':' + i); if (db0 && db0.dir > 0 && Date.now() - db0.t < 45000) continue;   // no deshacer lo recién hecho
          const actual = U().eqDb(bd.g); if (actual <= -6) continue;   // tope absoluto: nunca más de −6 dB en una banda
          const pasoEq = Math.max(1, Math.min(3, Math.round(z.d - um / 2))); const nuevo = Math.max(-6, actual - pasoEq);
          const cambios = [[`${base}/eqgain${i}`, nuevo / 30 + 0.5]];
          if (!cerca(i)) cambios.push([`${base}/eqfreq${i}`, Math.log(z.fz / 36) / Math.log(500)]);
          usoBanda.set(c.n + ':' + i, usadaPorMi(i) || z.fz); dirBanda.set(c.n + ':' + i, { dir: -1, t: Date.now() });
          cambios.push([`${base}/eqbandon${i}`, 1], [`${base}/eqallon`, 1]);
          frio(c.n, 'eq', 8000);
          if (hacer(c.n, cambios, `CH ${c.n} ${c.name}: EQ ${['Low','L-Mid','H-Mid','High'][i - 1]} ${U().fmtHz(cerca(i) ? U().eqHz(bd.f) : z.fz)} ${actual.toFixed(1)} → ${nuevo.toFixed(1)} dB`, `${z.n} cargada +${z.d.toFixed(1)} dB`)) acumEq.set(c.n, acum - pasoEq);
          return true;
        } else {
          // falta la zona: si este canal tiene un corte cerca, quitárselo de a 1 dB (sin pasar de 0)
          const cargadas = F26Escuchar.zonas().filter(o => o.d > 2);
          const enZona = f => f >= z.lo / 1.26 && f <= z.hi * 1.26;
          const enCargada = f => cargadas.some(o => f >= o.lo / 1.26 && f <= o.hi * 1.26);
          const bands = c.bands.map((bd, k) => ({ bd, i: k + 1 })).filter(o => o.bd && o.bd.on && o.bd.f != null && o.bd.g != null && U().eqDb(o.bd.g) <= -1
            && enZona(U().eqHz(o.bd.f)) && !enCargada(U().eqHz(o.bd.f)));
          if (!bands.length || !c.eqOn) continue;
          bands.sort((a, b) => U().eqDb(a.bd.g) - U().eqDb(b.bd.g));
          const { bd, i } = bands[0], actual = U().eqDb(bd.g), nuevo = Math.min(0, actual + Math.max(1, Math.min(3, Math.round(-z.d - um / 2))));
          const db1 = dirBanda.get(c.n + ':' + i); if (db1 && db1.dir < 0 && Date.now() - db1.t < 45000) continue;
          dirBanda.set(c.n + ':' + i, { dir: 1, t: Date.now() });
          frio(c.n, 'eq', 8000);
          return hacer(c.n, [[`${base}/eqgain${i}`, nuevo / 30 + 0.5]], `CH ${c.n} ${c.name}: EQ banda ${i} ${U().fmtHz(U().eqHz(bd.f))} ${actual.toFixed(1)} → ${nuevo.toFixed(1)} dB`, `falta ${z.n.toLowerCase()} (${z.d.toFixed(1)} dB) y ahí había un corte`);
        }
      }
    }
    return false;
  }
  // Clima: compensa en el GEQ del Main los agudos que se come el aire (cambia con temperatura, humedad y distancia)
  let aireAplicado = {}; try { aireAplicado = JSON.parse(localStorage.getItem('f26_aireAplicado') || '{}'); } catch (e) {}
  let aireUltimo = 0;
  function reglaAire() {
    if (!$('piAire') || !$('piAire').checked || !window.F26Clima || !libre('geq') || Date.now() - aireUltimo < 30000) return false;
    const destino = C().geqDestinos ? C().geqDestinos().find(d => d.id === 'main') : null; if (!destino) return false;
    aireUltimo = Date.now();
    const quiero = F26Clima.compensacion(), bandas = new Set([...Object.keys(quiero), ...Object.keys(aireAplicado)]);
    const cambios = [], nuevoAplicado = {}, txt = [];
    for (const b of bandas) {
      const q = quiero[b] || 0, ya = aireAplicado[b] || 0, dif = q - ya;
      if (q) nuevoAplicado[b] = q;
      if (Math.abs(dif) < 0.5) { if (ya) nuevoAplicado[b] = ya; continue; }
      const nuevo = Math.max(-12, Math.min(12, C().geqLeer('main', +b) + dif));
      destino.keys.forEach(k => cambios.push([`${k}/gain${b}`, nuevo / 24 + 0.5]));
      const f = [20,25,31.5,40,50,63,80,100,125,160,200,250,315,400,500,630,800,1000,1250,1600,2000,2500,3150,4000,5000,6300,8000,10000,12500,16000,20000][b - 1];
      txt.push(`${f >= 1000 ? f / 1000 + 'k' : f} ${dif > 0 ? '+' : ''}${dif}`);
    }
    if (!cambios.length) return false;
    destino.keys.forEach(k => { if (!C().leer(`${k}/on`)) cambios.push([`${k}/on`, 1]); });
    const e = F26Clima.estado();
    return hacer(0, cambios, `GEQ Main (aire): ${txt.join(' · ')} dB`, `${e.t} °C, ${e.h} % humedad, público hasta ${e.d} m — compensa la mitad de los agudos que se pierden en el aire`,
      () => { aireAplicado = nuevoAplicado; try { localStorage.setItem('f26_aireAplicado', JSON.stringify(aireAplicado)); } catch (x) {} });
  }

  function tick() {
    razon = [];
    if (!on) return;
    if (!C() || !C().activo()) { $('piEstado').textContent = 'esperando Control'; $('piEstado').className = 'pill err'; $('piPensando').textContent = 'Activa "Control de la consola" arriba y conecta la consola.'; return; }
    const Cs = window.F26 ? F26.canales() : [];
    pintarExcl(Cs);
    for (const c of Cs) { if (c.mute || c.meter == null) continue; const h = histNivel.get(c.n) || []; h.push(c.meter); if (h.length > 40) h.shift(); histNivel.set(c.n, h); }
    if (reglaAire()) ultimaAccion = Date.now();
    const sonando = Cs.filter(c => !c.mute && c.meter > -50 && permitido(c)).length;
    $('piEstado').textContent = $('piModo').value === 'auto' ? 'automático' : 'sugiriendo'; $('piEstado').className = 'pill ok';
    if (sonando < 2) { razon.push('sonando permitidos: ' + sonando); $('piPensando').textContent = 'Esperando a que toquen al menos 2 instrumentos (la pista sola no cuenta)…'; return; }
    revisarManual(Cs);
    // ¿Está sonando ruido rosa y se compara contra la curva de música? Cambiar a plano.
    if (window.F26Escuchar && F26Escuchar.objetivo && F26Escuchar.objetivo() === 'vivo' && F26Escuchar.esRuidoRosa && F26Escuchar.esRuidoRosa()) {
      F26Escuchar.ponerObjetivo('rosa'); bit('Detecté ruido rosa: ahora comparo contra plano', 'info'); histZona.clear();
    }
    const hizo = reglaGanancia(Cs) || reglaCompresor(Cs) || reglaGate(Cs) || reglaPareja(Cs) || reglaPan(Cs) || reglaHpf(Cs) || reglaBalance(Cs) || reglaEq(Cs);
    if (hizo) ultimaAccion = Date.now();
    else if (Date.now() - ultimaAccion > 30000 && Date.now() - ultimoInforme > 30000) {
      ultimoInforme = Date.now(); bit('Revisé y no hay nada que corregir: ' + razon.join(' · '), 'info');
    }
    const bloq = [...bloqueo].filter(([, t]) => t > Date.now()).map(([n]) => 'CH ' + n);
    $('piPensando').innerHTML = `Escuchando ${sonando} canales.` + (bloq.length ? ` En tus manos: ${bloq.join(', ')}.` : '') + (hizo ? '' : ' Todo dentro de lo esperado.');
  }

  // Prueba de sonido: ganancia para que el pico de entrada quede en −12 dB, fader compensado
  function ajustarGanancias() {
    if (!C() || !C().activo()) { alert('Primero activa "Control de la consola".'); return; }
    const Cs = window.F26 ? F26.canales() : [], plan = [];
    for (const c of Cs) {
      if (c.mute || !permitido(c) || esPista(c) || c.gain == null) continue;
      const pico = U().picoCanal(c); if (pico == null || pico < -60) continue;
      const g = c.gain * 60, dif = Math.max(-12, Math.min(12, -10 - pico)), ng = Math.max(0, Math.min(60, Math.round((g + dif) * 2) / 2)), real = ng - g;
      if (Math.abs(real) < 3) continue;
      const fd = U().faderToDb(c.volume), nf = Math.max(-84, Math.min(10, (isFinite(fd) ? fd : -84) - real));
      plan.push({ c, g, ng, fd, nf, pico, cambios: [[`line/ch${c.n}/preampgain`, ng / 60], [`line/ch${c.n}/volume`, U().curve(nf) / 100]] });
    }
    if (!plan.length) { alert('No hay nada que ajustar: o las ganancias ya están bien (pico cerca de −10 dBFS), o no está sonando nadie. Toca cada instrumento fuerte unos 10 s y vuelve a intentar.'); return; }
    const txt = plan.map(p => `CH ${p.c.n} ${p.c.name}: pico ${p.pico.toFixed(0)} dB → ganancia ${p.g.toFixed(1)} → ${p.ng.toFixed(1)} dB, fader ${isFinite(p.fd) ? p.fd.toFixed(1) : '-∞'} → ${p.nf.toFixed(1)} dB`).join('\n');
    if (!confirm('Ajustar ganancias (cambia los monitores):\n\n' + txt)) return;
    for (const p of plan) {
      p.cambios.forEach(([k]) => { if (!orig.has(k)) orig.set(k, C().leer(k)); });
      if (C().grupo(p.cambios, `Ganancia CH ${p.c.n}`)) { p.cambios.forEach(([k, v]) => escrito.set(k, v)); bit(`CH ${p.c.n} ${p.c.name}: ganancia ${p.g.toFixed(1)} → ${p.ng.toFixed(1)} dB, fader ${p.nf.toFixed(1)} dB <span style="color:var(--dim)">— pico a −10 dBFS (+8 dBu), nivel de trabajo +4 dBu, sala igual</span>`, 'auto'); }
    }
  }

  function volver() {
    if (!orig.size) { alert('El piloto no ha cambiado nada todavía.'); return; }
    const cambios = [...orig].filter(([, v]) => v != null);
    if (!confirm(`¿Regresar ${cambios.length} parámetros a como estaban antes del piloto?`)) return;
    C().grupo(cambios, 'Piloto: volver al punto de partida');
    bit(`Volví al punto de partida (${cambios.length} parámetros)`, 'info');
    orig.clear(); escrito.clear(); aireAplicado = {}; try { localStorage.removeItem('f26_aireAplicado'); } catch (x) {} acumFader.clear(); acumEq.clear(); compHecho.clear(); usoBanda.clear(); histZona.clear(); dirBanda.clear();
    on = false; $('piOn').checked = false; $('piEstado').textContent = 'apagado'; $('piEstado').className = 'pill'; $('piPensando').textContent = '';
    bit('Piloto apagado después de volver al punto de partida', 'info');
  }

  window.F26Piloto = {
    porQue: () => razon.join(' · '),
    init() {
      $('piOn').onchange = e => {
        if (e.target.checked && !(C() && C().activo())) { alert('Primero activa "Control de la consola" arriba y conecta la consola.'); e.target.checked = false; return; }
        if (e.target.checked && $('piModo').value === 'auto' && !confirm('El piloto va a mover faders, compresores' + ($('piEq').checked ? ' y EQ' : '') + ' solo, de a poco y con topes. ¿Activar?')) { e.target.checked = false; return; }
        on = e.target.checked; if (on) { compHecho.clear(); panHecho.clear(); } bit(on ? `Piloto activado (${$('piModo').value === 'auto' ? 'automático' : 'solo sugerir'})` : 'Piloto apagado', 'info');
        if (!on) { $('piEstado').textContent = 'apagado'; $('piEstado').className = 'pill'; $('piPensando').textContent = ''; }
      };
      $('piModo').onchange = () => { pendientes = []; pintarSug(); if (on) bit('Modo: ' + ($('piModo').value === 'auto' ? 'automático' : 'solo sugerir'), 'info'); };
      $('piVolver').onclick = volver;
      $('piGan').onclick = ajustarGanancias;
      setInterval(tick, 2000);
      setInterval(() => { if (!$('panelPiloto').hidden && window.F26) pintarExcl(F26.canales()); }, 1500);
    },
    aceptar(i) { const p = pendientes.splice(i, 1)[0]; pintarSug(); if (!p) return;
      p.cambios.forEach(([k]) => { if (!orig.has(k)) orig.set(k, C().leer(k)); });
      if (C().grupo(p.cambios, 'Piloto: ' + p.desc)) { p.cambios.forEach(([k, v]) => escrito.set(k, v)); if (p.alHacer) p.alHacer(); bit(`${p.desc} <span style="color:var(--dim)">— ${p.por} (confirmado)</span>`, 'auto'); } },
    descartar(i) { pendientes.splice(i, 1); pintarSug(); },
  };
})();
