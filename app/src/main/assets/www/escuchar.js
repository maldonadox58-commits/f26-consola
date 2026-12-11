// F-26 Consola — Escuchar: RTA 1/3 octava, LUFS, feedback y sugerencias de mezcla
(function () {
  const $ = id => document.getElementById(id);
  const NA = window.NativeAudio;

  // ---------- FFT radix-2 ----------
  const N = 8192;
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)); // Hann
  const WSUM = win.reduce((a, b) => a + b, 0);
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = a + len / 2;
          const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  }

  // ---------- Bandas de 1/3 de octava (ISO, como el GEQ de 31 bandas) ----------
  const ISO = [20,25,31.5,40,50,63,80,100,125,160,200,250,315,400,500,630,800,1000,1250,1600,2000,2500,3150,4000,5000,6300,8000,10000,12500,16000,20000];
  const fmtF = f => f >= 1000 ? (f / 1000).toString().replace(/\.0$/, '') + 'k' : String(f);
  const fmtHz = f => f >= 1000 ? (f / 1000).toFixed(f >= 10000 ? 1 : 2).replace(/\.?0+$/, '') + ' kHz' : Math.round(f) + ' Hz';
  const nearestISO = f => ISO.reduce((a, b) => Math.abs(Math.log(b / f)) < Math.abs(Math.log(a / f)) ? b : a);

  // ---------- Estado ----------
  let sr = 48000, nch = 1, canal = 0;             // canal analizado (0 = entrada 1, 1 = entrada 2)
  const ring = new Float32Array(N); let wpos = 0, filled = 0;
  let bandsFast = new Float32Array(ISO.length).fill(-100);
  let bandsSlow = new Float32Array(ISO.length).fill(-100);
  let bandsZona = new Float32Array(ISO.length).fill(-100);   // promedio lento (~6 s) para que el piloto decida
  let bandsPeak = new Float32Array(ISO.length).fill(-100);
  let longSum = new Float64Array(ISO.length), longCount = 0, longRms = 0, varS = new Float64Array(ISO.length), varS2 = new Float64Array(ISO.length), varN = 0;  // promedio largo para el diagnóstico
  let activo = false, ultimoAnalisis = 0, nivelRMS = -100, ultimaCorreccion = [], bloqueN = 0, esRosa = false;
  // LUFS (filtro K aproximado: shelf +4 dB @1.5 kHz + HPF 38 Hz), por bloques de 100 ms
  let kState = null, blk = [], lufsM = -70, lufsS = -70, lufsI = [];
  // feedback
  const fbCand = new Map(); let alertas = [];

  // ---------- Filtros K ----------
  function biquad(b0, b1, b2, a1, a2) { return { b0, b1, b2, a1, a2, x1: 0, x2: 0, y1: 0, y2: 0 }; }
  function procBq(f, x) { const y = f.b0 * x + f.b1 * f.x1 + f.b2 * f.x2 - f.a1 * f.y1 - f.a2 * f.y2; f.x2 = f.x1; f.x1 = x; f.y2 = f.y1; f.y1 = y; return y; }
  function makeK(fs) {
    // Coeficientes de ITU-R BS.1770 recalculados para fs
    let f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
    let K = Math.tan(Math.PI * f0 / fs), Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
    let a0 = 1 + K / Q + K * K;
    const s1 = biquad((Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0);
    f0 = 38.13547087602444; Q = 0.5003270373238773; K = Math.tan(Math.PI * f0 / fs);
    a0 = 1 + K / Q + K * K;
    const s2 = biquad(1, -2, 1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0);
    return [s1, s2];
  }

  // ---------- Entrada de audio desde Java ----------
  window.__f26onAudioInfo = (nombre, ch, rate) => {
    if (!ch) { setEstado('Error de audio', true); $('esDev').innerHTML = '<span style="color:#ff9b7a">' + String(nombre).replace(/</g,'&lt;') + '</span>'; if (window.dlog) dlog('audio: ' + nombre); activo = false; $('esBtn').textContent = 'Escuchar'; return; }
    if (window.dlog) dlog(`audio: ${nombre} · ${ch} canal(es) · ${rate} Hz`);
    nch = ch; sr = rate; kState = makeK(sr);
    $('esDev').textContent = `${nombre} · ${ch === 2 ? 'estéreo' : 'mono'} · ${rate / 1000} kHz`;
    $('esCanal').disabled = ch < 2;
  };
  window.__f26onPermiso = ok => { if (ok) iniciar(); else setEstado('Sin permiso de micrófono', true); };

  window.__f26onAudio = (b64, ch, rate) => {
    if (!activo) return;
    const bin = atob(b64), n = bin.length >> 1;
    const frames = n / ch;
    let sumSq = 0, sumK = 0;
    for (let i = 0; i < frames; i++) {
      const idx = (i * ch + Math.min(canal, ch - 1)) * 2;
      let v = (bin.charCodeAt(idx) | (bin.charCodeAt(idx + 1) << 8)); if (v >= 32768) v -= 65536;
      const x = v / 32768;
      ring[wpos] = x; wpos = (wpos + 1) % N; if (filled < N) filled++;
      sumSq += x * x;
      if (kState) { const y = procBq(kState[1], procBq(kState[0], x)); sumK += y * y; }
    }
    nivelRMS = 10 * Math.log10(sumSq / frames + 1e-12);
    // LUFS: bloques de ~100 ms
    blk.push(sumK / frames);
    const porSeg = sr / frames;
    if (blk.length > Math.round(porSeg * 3)) blk.shift();
    const msN = Math.max(1, Math.round(porSeg * 0.4));
    const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
    lufsM = -0.691 + 10 * Math.log10(mean(blk.slice(-msN)) + 1e-12);
    lufsS = -0.691 + 10 * Math.log10(mean(blk) + 1e-12);
    if (lufsM > -70) { lufsI.push(Math.pow(10, (lufsM + 0.691) / 10)); if (lufsI.length > 20000) lufsI.shift(); }
    if ((bloqueN = (bloqueN + 1) % 2) === 0) analizar();
  };

  function analizar() {
    if (filled < N) return;
    const re = new Float32Array(N), im = new Float32Array(N);
    for (let i = 0; i < N; i++) re[i] = ring[(wpos + i) % N] * win[i];
    fft(re, im);
    const half = N / 2, df = sr / N;
    const mag = new Float32Array(half);
    for (let k = 1; k < half; k++) mag[k] = (re[k] * re[k] + im[k] * im[k]) / (WSUM * WSUM) * 4;
    // Bandas 1/3 oct
    for (let b = 0; b < ISO.length; b++) {
      const lo = ISO[b] / Math.pow(2, 1 / 6), hi = ISO[b] * Math.pow(2, 1 / 6);
      // suma ponderada por la fracción de cada bin que cae dentro de la banda (exacto también en graves)
      let s = 0; for (let k = Math.max(1, Math.floor(lo / df)); k <= Math.min(half - 1, Math.ceil(hi / df)); k++) {
        const a = Math.max(lo, (k - 0.5) * df), z = Math.min(hi, (k + 0.5) * df);
        if (z > a) s += mag[k] * (z - a) / df; }
      s *= 0.667; // corrección de la ventana Hann (ancho de ruido 1.5 bins)
      const db = 10 * Math.log10(s + 1e-12);
      bandsFast[b] = db;
      bandsSlow[b] = bandsSlow[b] < -99 ? db : bandsSlow[b] * 0.9 + db * 0.1;
      const pz = Math.pow(10, db / 10); bandsZona[b] = bandsZona[b] < -99 ? db : 10 * Math.log10(Math.pow(10, bandsZona[b] / 10) * 0.985 + pz * 0.015);
      bandsPeak[b] = Math.max(db, bandsPeak[b] - 0.15);
      if (db > -80) { longSum[b] += Math.pow(10, db / 10); }
    }
    if (nivelRMS > -70) { longCount++; longRms += nivelRMS; varN++; for (let b = 0; b < ISO.length; b++) { varS[b] += bandsFast[b]; varS2[b] += bandsFast[b] * bandsFast[b]; } }
    detectarFeedback(mag, df);
  }

  // ---------- Feedback: pico estrecho y sostenido ----------
  function detectarFeedback(mag, df) {
    const now = performance.now();
    let total = 0; for (let k = Math.ceil(100 / df); k < Math.min(mag.length, 12000 / df); k++) total += mag[k];
    const db = k => 10 * Math.log10(mag[k] + 1e-14);
    const vistos = new Set();
    for (let k = Math.ceil(80 / df); k < Math.min(mag.length - 8, 12000 / df); k++) {
      const v = db(k);
      if (v < -50) continue;
      if (!(mag[k] > mag[k - 1] && mag[k] >= mag[k + 1])) continue;
      // fondo local: mediana de ±1/3 de octava, sin el pico
      const lo = Math.max(1, Math.floor(k / 1.26)), hi = Math.min(mag.length - 1, Math.ceil(k * 1.26));
      const vals = []; for (let j = lo; j <= hi; j++) if (Math.abs(j - k) > 2) vals.push(mag[j]);
      vals.sort((a, b) => a - b);
      const fondo = 10 * Math.log10(vals[vals.length >> 1] + 1e-14);
      if (v - fondo < 18) continue;
      const f = k * df, key = Math.round(Math.log2(f) * 24); // agrupa a 1/24 oct
      vistos.add(key);
      let ep = 0; for (let j = k - 2; j <= k + 2; j++) ep += mag[j];
      const dom = ep / (total + 1e-20);
      const c = fbCand.get(key) || { f, f0: f, desde: now, max: v, prom: v - fondo, dom };
      c.dom = c.dom * 0.7 + dom * 0.3;
      if (Math.abs(Math.log2(f / c.f0)) > 1 / 48) { c.f0 = f; c.desde = now; }   // si la frecuencia se mueve, no es feedback
      c.f = f; c.max = Math.max(c.max, v); c.prom = c.prom * 0.7 + (v - fondo) * 0.3; c.ult = now;
      fbCand.set(key, c);
    }
    for (const [key, c] of fbCand) if (!vistos.has(key) && now - c.ult > 150) fbCand.delete(key);
    // Feedback real: tono fijo, muy por encima de su entorno y que se come buena parte de la energía total
    alertas = [...fbCand.values()].filter(c => now - c.desde > 1500 && c.prom > 20 && c.dom > 0.15).sort((a, b) => b.dom - a.dom).slice(0, 3);
    // Automático: más estricto (≥ 2.5 s, ≥ 25 dB, ≥ 30 % de la energía, nivel real, nada debajo de 150 Hz)
    const fuerte = alertas.filter(c => now - c.desde > 2500 && c.prom > 25 && c.dom > 0.3 && c.f >= 150 && nivelRMS > -45);
    if (autoFb && fuerte.length) autoCorte(fuerte[0], now);
  }

  // ---------- Anti-feedback automático ----------
  let autoFb = false; const autoCortes = new Map(); // banda -> {orig, total, ultimo}
  function autoCorte(a, now) {
    if (!window.F26Control || !F26Control.activo()) return;
    const banda = ISO.indexOf(nearestISO(a.f)) + 1, id = $('esGeq').value;
    const k = id + ':' + banda, r = autoCortes.get(k);
    if (r && now - r.ultimo < 4000) return;                 // darle tiempo a que el corte haga efecto
    if (r && r.total <= -6) return;                          // tope por banda
    if (!r && autoCortes.size >= 4) return;                  // tope de bandas
    const orig = r ? r.orig : F26Control.geqLeer(id, banda);
    if (!F26Control.geqAplicar(id, [[banda, -3]], `auto feedback ${fmtF(ISO[banda - 1])} −3 dB`)) return;
    autoCortes.set(k, { id, banda, orig, total: (r ? r.total : 0) - 3, ultimo: now });
    fbCand.clear(); alertas = [];
    const hora = new Date().toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });
    $('esAutoLog').innerHTML = [...autoCortes.values()].map(c => `${fmtF(ISO[c.banda - 1])}: ${c.total} dB`).join(' · ') + ` <span>(último ${hora})</span>`;
    $('esAutoRest').style.display = '';
    if (window.toast) toast(`Anti-feedback: ${fmtF(ISO[banda - 1])} −3 dB en el GEQ`);
  }
  function quitarAutos() {
    if (!autoCortes.size || !window.F26Control || !F26Control.activo()) return;
    autoFb = false; $('esAutoFb').checked = false; fbCand.clear(); alertas = [];
    const porGeq = {}; for (const c of autoCortes.values()) (porGeq[c.id] = porGeq[c.id] || []).push([c.banda, c.orig - F26Control.geqLeer(c.id, c.banda)]);
    for (const id in porGeq) F26Control.geqAplicar(id, porGeq[id], 'quitar cortes automáticos');
    autoCortes.clear(); $('esAutoLog').textContent = 'Cortes automáticos quitados; anti-feedback automático apagado.'; $('esAutoRest').style.display = 'none';
  }

  // ---------- Medir 15 s y ajustar solo (ruido rosa) ----------
  function auto15() {
    if (!window.F26Control || !F26Control.activo()) { alert('Activa "Control de la consola" arriba (y conecta la consola) para que ajuste solo.'); return; }
    if (!activo && !iniciar()) return;
    $('esModo').value = 'rosa'; reset();
    let t = 15; const b = $('esAuto15'); b.disabled = true;
    const iv = setInterval(() => { b.textContent = `Midiendo… ${t}s`; if (--t < 0) { clearInterval(iv); b.disabled = false; b.textContent = 'Medir 15 s y ajustar solo';
      medirRosa();
      if (ultimaCorreccion.length) { const id = $('esGeq').value; F26Control.geqAplicar(id, ultimaCorreccion, `ajuste automático con ruido rosa (${ultimaCorreccion.length} bandas)`);
        $('esDiag').insertAdjacentHTML('afterbegin', `<div class="zona ok"><b>✓ Aplicado al GEQ ${$('esGeq').selectedOptions[0].textContent}</b><div>${ultimaCorreccion.length} bandas corregidas. Usa Deshacer si no te convence. Vuelve a medir para confirmar.</div></div>`);
        ultimaCorreccion = []; }
    } }, 1000);
  }

  // ---------- Pantalla ----------
  function setEstado(t, err) { const e = $('esEstado'); e.textContent = t; e.className = 'pill ' + (err ? 'err' : activo ? 'ok' : ''); }
  function dibujar() {
    if (!$('panelEscuchar').hidden) {
      const cv = $('esRta'), x = cv.getContext('2d'), W = cv.width, H = cv.height;
      x.clearRect(0, 0, W, H);
      const top = -10, rango = 70, y = d => (top - d) / rango * (H - 22);
      x.font = '11px system-ui'; x.fillStyle = '#5d6672'; x.strokeStyle = '#1d2229';
      for (let d = top; d >= top - rango; d -= 10) { x.beginPath(); x.moveTo(0, y(d)); x.lineTo(W, y(d)); x.stroke(); x.fillText(d, 2, y(d) - 2); }
      const bw = W / ISO.length;
      for (let b = 0; b < ISO.length; b++) {
        const v = Math.max(top - rango, bandsFast[b]);
        const h = Math.max(0, (H - 22) - y(v));
        const g = x.createLinearGradient(0, H - 22, 0, 0); g.addColorStop(0, '#2b7a4b'); g.addColorStop(.7, '#3ccf7a'); g.addColorStop(1, '#f2c94c');
        x.fillStyle = g; x.fillRect(b * bw + 1, y(v), bw - 2, h);
        x.fillStyle = '#fff'; x.fillRect(b * bw + 1, y(Math.max(top - rango, bandsPeak[b])) - 1, bw - 2, 2);
        if (b % 3 === 0) { x.fillStyle = '#7d8694'; x.fillText(fmtF(ISO[b]), b * bw + 1, H - 6); }
      }
      // promedio lento
      x.beginPath(); x.strokeStyle = '#f2a516'; x.lineWidth = 2;
      for (let b = 0; b < ISO.length; b++) { const px = b * bw + bw / 2, py = y(Math.max(top - rango, bandsSlow[b])); b ? x.lineTo(px, py) : x.moveTo(px, py); }
      x.stroke(); x.lineWidth = 1;
      // referencia elegida (línea azul punteada), alineada al promedio de la mezcla en 200 Hz–4 kHz
      if (objetivo !== 'vivo' && bandsSlow.every(v => v > -99)) {
        const c = ISO.map((f, k) => k).filter(k => ISO[k] >= 200 && ISO[k] <= 4000);
        const off = c.reduce((a, k) => a + bandsSlow[k] - refDb(k), 0) / c.length;
        x.beginPath(); x.strokeStyle = '#4fa3ff'; x.lineWidth = 2; x.setLineDash([6, 4]);
        for (let b = 0; b < ISO.length; b++) { const px = b * bw + bw / 2, py = y(Math.max(top - rango, refDb(b) + off)); b ? x.lineTo(px, py) : x.moveTo(px, py); }
        x.stroke(); x.setLineDash([]); x.lineWidth = 1;
      }
      // marcar feedback
      for (const a of alertas) { const b = ISO.indexOf(nearestISO(a.f)); x.fillStyle = '#ef4b4b'; x.fillRect(b * bw + 1, 0, bw - 2, 6); }
      // números
      const li = lufsI.length ? -0.691 + 10 * Math.log10(lufsI.reduce((p, q) => p + q, 0) / lufsI.length) : -70;
      $('esLufsM').textContent = lufsM > -69 ? lufsM.toFixed(1) : '—';
      $('esLufsS').textContent = lufsS > -69 ? lufsS.toFixed(1) : '—';
      $('esLufsI').textContent = li > -69 ? li.toFixed(1) : '—';
      $('esPico').textContent = nivelRMS > -90 ? nivelRMS.toFixed(1) : '—';
      const fb = $('esFb');
      if (alertas.length) {
        fb.hidden = false;
        const clave = alertas.map(a => nearestISO(a.f)).join(',');
        if (fb.dataset.k !== clave) { fb.dataset.k = clave;
          fb.innerHTML = '<b>⚠ Posible feedback</b>' + alertas.map(a => { const banda = ISO.indexOf(nearestISO(a.f)) + 1;
            return `<div>${fmtHz(a.f)} · ${a.prom.toFixed(0)} dB sobre el fondo → GEQ banda <b>${fmtF(nearestISO(a.f))}</b>
              <button class="mini" style="margin:4px 0 0" onclick="cortarGeq(${banda},-3)">Cortar −3 dB</button></div>`; }).join(''); }
      } else { fb.hidden = true; fb.dataset.k = ''; }
    }
    requestAnimationFrame(dibujar);
  }

  // ---------- Curva objetivo (contra qué se compara) ----------
  // Librería de referencias: canciones subidas (merengue, bachata…) o aprendidas de lo que suena.
  let objetivo = 'vivo', refCurva = null, refs = [];
  try { refs = JSON.parse(localStorage.getItem('f26_refs') || '[]'); } catch (e) {}
  try { const g = JSON.parse(localStorage.getItem('f26_ref') || 'null'); if (g && g.curva && g.curva.length === ISO.length && !refs.some(r => r.fecha === g.fecha)) { refs.push(g); localStorage.removeItem('f26_ref'); } } catch (e) {}
  refs = refs.filter(r => r && r.curva && r.curva.length === ISO.length);
  const guardarRefs = () => { try { localStorage.setItem('f26_refs', JSON.stringify(refs)); } catch (e) {} };
  try { const i = +localStorage.getItem('f26_refSel'); if (refs[i] && localStorage.getItem('f26_obj') === 'ref') { refCurva = refs[i]; objetivo = 'ref'; } } catch (e) {}
  function refDb(b) {
    if (objetivo === 'rosa') return 0;
    if (objetivo === 'ref' && refCurva) return refCurva.curva[b];
    return -1.5 * Math.log2(ISO[b] / 1000);
  }
  const etiqueta = r => `${r.genero ? r.genero + ' · ' : ''}${r.nombre}${r.fuente === 'archivo' ? ' 🎵' : ' 🎤'}`;
  function pintarObj() {
    const sel = $('esObj'); if (!sel) return;
    sel.innerHTML = '<option value="vivo">Curva típica de mezcla en vivo</option><option value="rosa">Ruido rosa (plano)</option>' +
      refs.map((r, i) => `<option value="ref:${i}">Referencia: ${etiqueta(r)}</option>`).join('');
    const i = refs.indexOf(refCurva);
    sel.value = objetivo === 'ref' && i >= 0 ? 'ref:' + i : (objetivo === 'ref' ? 'vivo' : objetivo);
    if (objetivo === 'ref' && i < 0) objetivo = 'vivo';
    const bb = $('esRefBorrar'); if (bb) bb.hidden = !(objetivo === 'ref' && i >= 0);
  }
  function elegirObj(v) {
    if (v.startsWith('ref:')) { refCurva = refs[+v.slice(4)] || null; objetivo = refCurva ? 'ref' : 'vivo'; try { localStorage.setItem('f26_refSel', v.slice(4)); } catch (e) {} }
    else objetivo = v;
    try { localStorage.setItem('f26_obj', objetivo); } catch (e) {}
    pintarObj();
  }
  function agregarRef(r) { refs.push(r); guardarRefs(); refCurva = r; objetivo = 'ref'; try { localStorage.setItem('f26_refSel', refs.length - 1); localStorage.setItem('f26_obj', 'ref'); } catch (e) {} pintarObj(); }
  // Curva de tono normalizada (0 dB = promedio 200 Hz–4 kHz)
  const normalizar = prom => { const c = ISO.map((f, k) => k).filter(k => ISO[k] >= 200 && ISO[k] <= 4000); const m = c.reduce((a, k) => a + prom[k], 0) / c.length; return prom.map(v => Math.max(-40, v - m)); };

  function aprender() {
    if (!activo && !iniciar()) return;
    const nombre = prompt('Nombre de la referencia (ej. canción o "ruido rosa YouTube"):', 'Referencia') || 'Referencia';
    const genero = prompt('Género (merengue, bachata, salsa, típico…):', '') || '';
    reset(); const b = $('esAprender'); b.disabled = true; let t = 30;
    const iv = setInterval(() => { b.textContent = `Aprendiendo… ${t}s`; if (--t < 0) { clearInterval(iv); b.disabled = false; b.textContent = 'Aprender de lo que suena (30 s)';
      if (longCount < 40 || longRms / Math.max(1, longCount) < -50) { alert('No llegó suficiente señal. Sube el volumen y vuelve a intentar.'); return; }
      const prom = Array.from(longSum, v => 10 * Math.log10(v / longCount + 1e-14));
      agregarRef({ nombre, genero, curva: normalizar(prom), fecha: new Date().toISOString(), fuente: 'vivo' });
      $('esDiag').innerHTML = `<div class="zona ok"><b>✓ Referencia "${nombre}" guardada</b><div>A partir de ahora el diagnóstico y el piloto comparan contra esta curva.</div></div>`;
    } }, 1000);
  }

  // ---------- Subir una canción de referencia (mp3, m4a, wav…) y sacar su curva de tono ----------
  function bandasDe(mag, df) {
    const out = new Float64Array(ISO.length);
    for (let b = 0; b < ISO.length; b++) {
      const lo = ISO[b] / Math.pow(2, 1 / 6), hi = ISO[b] * Math.pow(2, 1 / 6); let s = 0;
      for (let k = Math.max(1, Math.floor(lo / df)); k <= Math.min(mag.length - 1, Math.ceil(hi / df)); k++) {
        const a = Math.max(lo, (k - 0.5) * df), z = Math.min(hi, (k + 0.5) * df); if (z > a) s += mag[k] * (z - a) / df; }
      out[b] = s * 0.667;
    }
    return out;
  }
  async function subirRef(file) {
    const est = $('esRefEst'); est.textContent = 'Leyendo ' + file.name + '…';
    let buf;
    try { const Ctx = window.AudioContext || window.webkitAudioContext; const ctx = new Ctx(); buf = await ctx.decodeAudioData(await file.arrayBuffer()); try { ctx.close(); } catch (e) {} }
    catch (e) { est.textContent = 'No pude leer ese archivo de audio (' + (e.message || e) + '). Prueba con mp3, m4a o wav.'; return; }
    const chs = []; for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
    const L = buf.length, srf = buf.sampleRate, df = srf / N, hop = N / 2, suma = new Float64Array(ISO.length);
    let cuenta = 0, pos = 0;
    const re = new Float32Array(N), im = new Float32Array(N), mag = new Float32Array(N / 2);
    await new Promise(fin => {
      (function tanda() {
        const t0 = performance.now();
        while (pos + N <= L && performance.now() - t0 < 40) {
          let rms = 0;
          for (let i = 0; i < N; i++) { let v = 0; for (const ch of chs) v += ch[pos + i]; v /= chs.length; re[i] = v * win[i]; im[i] = 0; rms += v * v; }
          pos += hop;
          if (10 * Math.log10(rms / N + 1e-14) < -50) continue;          // saltar silencios (intro, final)
          fft(re, im);
          for (let k = 1; k < N / 2; k++) mag[k] = (re[k] * re[k] + im[k] * im[k]) / (WSUM * WSUM) * 4;
          const bs = bandasDe(mag, df); for (let b = 0; b < ISO.length; b++) suma[b] += bs[b];
          cuenta++;
        }
        est.textContent = `Analizando ${file.name}… ${Math.min(100, Math.round(pos / L * 100))}%`;
        if (pos + N <= L) setTimeout(tanda, 0); else fin();
      })();
    });
    if (cuenta < 20) { est.textContent = 'La canción es muy corta o casi no tiene señal.'; return; }
    const prom = Array.from(suma, v => 10 * Math.log10(v / cuenta + 1e-14));
    const base = file.name.replace(/\.[^.]+$/, '');
    const nombre = prompt('Nombre de la referencia:', base) || base;
    const genero = prompt('Género (merengue, bachata, salsa, típico…):', '') || '';
    agregarRef({ nombre, genero, curva: normalizar(prom), fecha: new Date().toISOString(), fuente: 'archivo', seg: Math.round(L / srf) });
    est.innerHTML = `✓ <b>${etiqueta(refCurva)}</b> guardada (${L / srf >= 60 ? Math.round(L / srf / 60) + " min" : Math.round(L / srf) + " s"} analizados). Ahora pon a sonar la banda, toca <b>Escuchar</b> y luego <b>Analizar</b>: el diagnóstico compara tu Main contra esta canción. La línea azul punteada en el RTA es la referencia.`;
  }

  // ---------- Diagnóstico de la mezcla ----------
  const ZONAS = [
    { n: 'Sub / graves', pref: /baj|bass|bomb|kick/i, lo: 31.5, hi: 80, msgAlto: 'Sobran graves: retumba y tapa la mezcla.', msgBajo: 'Faltan graves: la mezcla suena flaca.' },
    { n: 'Barro (embarrado)', pref: /baj|piano|tecl|trob|tromb|conga|quint|tumb|duo|sax/i, lo: 160, hi: 400, msgAlto: 'Zona embarrada: suena opaco y se pierde claridad.', msgBajo: 'Poco cuerpo en medios bajos.' },
    { n: 'Medios nasales', pref: /tromp|trump|trob|tromb|sax|cant|voz|coro|piano/i, lo: 500, hi: 1250, msgAlto: 'Medios nasales o "de caja".', msgBajo: 'Medios hundidos: voces y metales lejos.' },
    { n: 'Presencia / dureza', pref: /tromp|trump|sax|trob|tromb|cant|voz|coro|domingo|g[uü]ir/i, lo: 2000, hi: 4000, msgAlto: 'Dureza: cansa el oído y los metales chillan.', msgBajo: 'Falta presencia: voces poco claras.' },
    { n: 'Brillo', pref: /g[uü]ir|cant|voz|coro|domingo|tromp|trump|percu|timb|bong/i, lo: 6300, hi: 12500, msgAlto: 'Demasiado brillo o siseo.', msgBajo: 'Falta brillo: la mezcla suena apagada.' },
  ];
  // Rango útil de cada instrumento según el nombre del canal
  const INST = [
    [/baj|bass/i, 40, 400], [/bomb|kick/i, 40, 200], [/piano|tecl|key/i, 80, 5000],
    [/tromp|trump|trp/i, 160, 8000], [/sax/i, 120, 6000], [/trob|tromb/i, 80, 3000],
    [/g[uü]ir/i, 2000, 12000], [/conga|quint|tumb|duo|mano|bong|timb|percu/i, 100, 5000],
    [/cant|voz|vocal|coro|domingo/i, 120, 8000], [/m[uú]sic|pista|track/i, 30, 16000],
  ];
  const rangoDe = nombre => { for (const [re, lo, hi] of INST) if (re.test(nombre)) return [lo, hi]; return [100, 8000]; };

  function diagnosticar() {
    if (longCount < 40) { $('esDiag').innerHTML = '<div class="hint">Deja escuchando la mezcla al menos 10 segundos con la banda tocando y vuelve a tocar <b>Analizar mezcla</b>.</div>'; return; }
    const prom = Array.from(longSum, s => 10 * Math.log10(s / longCount + 1e-14));
    // Curva objetivo: caída suave de −1.5 dB por octava desde 1 kHz (tipo mezcla en vivo)
    const ref = refDb;
    const idx = ISO.map((f, b) => b).filter(b => ISO[b] >= 31.5 && ISO[b] <= 12500);
    const off = idx.reduce((s, b) => s + (prom[b] - ref(b)), 0) / idx.length;
    const dev = b => prom[b] - ref(b) - off;
    const C0 = window.F26 && window.F26.canales ? window.F26.canales() : [];
    const esPista = c => /m[uú]sic|pista|track/i.test(c.name) || (c.link && C0.some(o => o.link && Math.ceil(o.n / 2) === Math.ceil(c.n / 2) && /m[uú]sic|pista|track/i.test(o.name)));
    const C = C0.map(c => ({ ...c, pista: esPista(c) }));
    const nivelProm = longRms / Math.max(1, longCount);
    const avisoNivel = nivelProm < -45 ? `<div class="zona bajo"><b>⚠ Nivel muy bajo (${nivelProm.toFixed(0)} dBFS)</b><div>Sube la ganancia de la UMC o acerca el micrófono. Con poca señal, los agudos se pierden en el ruido de fondo y el diagnóstico de brillo no es confiable.</div></div>` : '';
    let html = '', hall = 0;
    for (const z of ZONAS) {
      const bs = idx.filter(b => ISO[b] >= z.lo && ISO[b] <= z.hi);
      const d = bs.reduce((s, b) => s + dev(b), 0) / bs.length;
      if (Math.abs(d) < 3) continue;
      if (d < 0 && z.lo >= 6000 && nivelProm < -45) continue;
      hall++;
      const peor = bs.reduce((a, b) => (d > 0 ? dev(b) > dev(a) : dev(b) < dev(a)) ? b : a);
      const fz = ISO[peor];
      let sug = '';
      if (d > 0 && C.length) {
        // canales que suenan ahora, cuyo rango cubre la zona y que no tienen corte ya cerca de esa frecuencia
        const cand = C.filter(c => !c.mute && c.meter > -45).filter(c => { const [lo, hi] = rangoDe(c.name); return fz >= lo && fz <= hi && !c.pista; })
          .map(c => { const corte = (c.eqOn ? c.bands : []).some(bb => bb.on && bb.f != null && Math.abs(Math.log2(c.hz(bb.f) / fz)) < 0.5 && c.db(bb.g) <= -2);
                      const hpfAlto = c.hpf > 0.001 && c.hpfHz > fz; return { c, corte, hpfAlto }; })
          .filter(o => !o.corte && !o.hpfAlto).map(o => ({ ...o, score: o.c.meter + (z.pref && z.pref.test(o.c.name) ? 12 : 0) })).sort((a, b) => b.score - a.score).slice(0, 3);
        // ¿Es volumen y no EQ? Instrumentos de esta zona que en Balance están más de 2 dB por encima de su referencia
        const bal = window.F26Balance ? F26Balance.estado() : [];
        const altos = bal.filter(b => !b.esRef && b.dif > 2 && b.tipo !== 'pista' && (z.pref ? z.pref.test(b.name) : true) && (() => { const [lo, hi] = rangoDe(b.name); return fz >= lo && fz <= hi; })())
          .sort((a, b) => b.dif - a.dif).slice(0, 3);
        if (altos.length) {
          sug += '<div class="sug">🔊 <b>Puede ser volumen, no EQ:</b> ' + altos.map(b => `<b>CH ${b.n} ${b.name}</b> está ${b.dif.toFixed(1)} dB por encima de su nivel de referencia`).join('; ') + '. Baja primero esos faders y vuelve a analizar antes de tocar el EQ.</div>';
          sug += '<div class="ctrlrow">' + altos.map(b => `<button class="sec" onclick="F26Balance.mover(${b.n},${-Math.min(6, Math.round(b.dif))})">Bajar ${b.name} ${Math.min(6, Math.round(b.dif))} dB</button>`).join('') + '</div>';
          const yaAltos = new Set(altos.map(b => b.n));
          for (let i = cand.length - 1; i >= 0; i--) if (yaAltos.has(cand[i].c.n)) cand.splice(i, 1);
        }
        if (cand.length) { sug += '<div class="sug">EQ — revisa: ' + cand.map(o => `<b>CH ${o.c.n} ${o.c.name}</b>`).join(', ') + ` · prueba cortar 2–3 dB cerca de ${fmtHz(fz)}` + (fz <= 250 ? ' o sube el HPF.' : '.') + '</div>';
          sug += '<div class="ctrlrow">' + cand.map(o => `<button class="sec" onclick="aplicarCorte(${o.c.n},${Math.round(fz)},'${o.c.name.replace(/'/g,'')}')">Aplicar −3 dB @ ${fmtF(fz)} en ${o.c.name}</button>`).join('') + '</div>'; }
        sug += `<div class="sug">En el GEQ del Main: banda ${fmtF(fz)} −2 dB si el problema es del sistema y no de un canal.</div>`;
      } else if (d < 0) sug = `<div class="sug">Antes de subir con EQ, revisa que nada esté cortando ahí (HPF, GEQ) y el balance de faders.</div>`;
      html += `<div class="zona ${d > 0 ? 'alto' : 'bajo'}"><b>${z.n}: ${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)} dB</b> <span>(peor en ${fmtF(fz)})</span><div>${d > 0 ? z.msgAlto : z.msgBajo}</div>${sug}</div>`;
    }
    html += eqMainBloque(b => dev(b), idx);
    if (!hall) html = '<div class="zona ok"><b>Balance tonal dentro de ±3 dB.</b><div>No se ve ninguna zona fuera de lugar respecto a la curva de referencia.</div></div>';
    $('esDiag').innerHTML = avisoNivel + html + `<div class="hint">Basado en ${Math.round(longCount * 2048 / sr)} s de audio. Comparado contra: ${objetivo === 'rosa' ? 'ruido rosa (plano)' : objetivo === 'ref' && refCurva ? 'referencia «' + refCurva.nombre + '»' : 'curva típica en vivo (−1.5 dB/oct)'}. Las sugerencias usan los nombres, medidores y EQ actuales de la consola.</div>`;
  }

  // ---------- EQ paramétrico del Main (6 bandas: eqgainN/eqfreqN/eqqN/eqbandonN, confirmado con el volcado) ----------
  // Cada zona usa la banda del Main cuya frecuencia actual cae más cerca del centro de la zona.
  // Escala asumida igual a la de los canales (±15 dB, 36 Hz…18 kHz).
  const EQM = [
    { k: 'low', n: 'Grave', lo: 40, hi: 125, mover: false },
    { k: 'lowmid', n: 'Medio-grave', lo: 160, hi: 630, mover: true },
    { k: 'himid', n: 'Medio-agudo', lo: 1000, hi: 5000, mover: true },
    { k: 'hi', n: 'Agudo', lo: 8000, hi: 16000, mover: false },
  ];
  const eqInvDb = db => Math.max(0, Math.min(1, db / 30 + 0.5)), eqInvHz = hz => Math.max(0, Math.min(1, Math.log(hz / 36) / Math.log(500)));
  let eqMainPend = null;
  function bandasMain() {
    const M = 'main/ch1/eq/', U = window.F26Util, out = [];
    const cl = window.F26 && F26.cliente && F26.cliente(), z = cl && cl.zlibData && cl.zlibData.main && cl.zlibData.main.ch1 && cl.zlibData.main.ch1.eq;
    if (z && !('eqgain2' in z)) return out;   // hay un plugin de EQ (p. ej. Passive) en el Main: sus claves son otras
    for (let i = 1; i <= 6; i++) { const f = F26Control.leer(M + 'eqfreq' + i), g = F26Control.leer(M + 'eqgain' + i); if (f != null && g != null) out.push({ i, hz: U.eqHz(f), db: U.eqDb(g) }); }
    return out;
  }
  function bandaZona(bs, z, usadas) {
    const c = Math.sqrt(z.lo * z.hi); let mejor = null;
    for (const b of bs) { if (usadas.has(b.i)) continue; const d = Math.abs(Math.log2(b.hz / c)); if (!mejor || d < mejor.d) mejor = { b, d }; }
    return mejor && mejor.d < 2 ? mejor.b : null;
  }
  function eqMainBloque(dev, idx) {
    if (!window.F26Control || !F26Control.leer) return '';
    const M = 'main/ch1/eq/', BM = bandasMain(); if (!BM.length) return '';
    const cambios = [], txt = [], usadas = new Set();
    for (const z of EQM) {
      const bs = idx.filter(b => ISO[b] >= z.lo && ISO[b] <= z.hi); if (!bs.length) continue;
      const banda = bandaZona(BM, z, usadas); if (!banda) continue; usadas.add(banda.i);
      const d = bs.reduce((s, b) => s + dev(b), 0) / bs.length; if (Math.abs(d) < 3) continue;
      const actual = banda.db;
      let paso = d > 0 ? -3 : 3;
      if (paso > 0 && (d > -4 || actual >= 3)) continue;           // subir solo si falta claramente, y nunca más de +3
      const nuevo = Math.max(-9, Math.min(3, actual + paso)); if (nuevo === actual) continue;
      cambios.push([M + 'eqgain' + banda.i, eqInvDb(nuevo)], [M + 'eqbandon' + banda.i, 1]);
      let fTxt = '';
      if (z.mover) { const peor = bs.reduce((a, b) => (d > 0 ? dev(b) > dev(a) : dev(b) < dev(a)) ? b : a); cambios.push([M + 'eqfreq' + banda.i, eqInvHz(ISO[peor])]); fTxt = ' en ' + fmtF(ISO[peor]); }
      txt.push(`${z.n} (banda ${banda.i})${fTxt}: ${actual.toFixed(1)} → ${nuevo.toFixed(1)} dB <span style="color:var(--dim)">(${d > 0 ? 'sobra' : 'falta'} ${Math.abs(d).toFixed(1)} dB)</span>`);
    }
    if (!cambios.length) return '<div class="zona ok"><b>EQ paramétrico del Main</b><div>No hace falta tocarlo: las 4 zonas están dentro de ±3 dB.</div></div>';
    cambios.push([M + 'eqallon', 1]); eqMainPend = { cambios, desc: 'EQ del Main: ' + txt.map(t => t.replace(/<[^>]+>/g, '')).join(' · ') };
    return `<div class="zona alto"><b>EQ paramétrico del Main (tono de la mezcla)</b><div>${txt.join('<br>')}</div>
      <div class="ctrlrow"><button onclick="F26EqMain.aplicar()">Aplicar al EQ del Main (pasos de 3 dB)</button></div>
      <div class="hint">El GEQ corrige la sala con ruido rosa; este EQ corrige el tono de la mezcla con música. Se deshace con Deshacer. Escala en dB por confirmar con UC Surface.</div></div>`;
  }
  window.F26EqMain = { aplicar: () => { if (eqMainPend && F26Control.grupo(eqMainPend.cambios, eqMainPend.desc)) { eqMainPend = null; $('esDiag').insertAdjacentHTML('afterbegin', '<div class="zona ok"><b>✓ EQ del Main aplicado</b><div>Deja sonar 10–20 s y vuelve a analizar para ver el resultado.</div></div>'); } } };

  // ---------- Ruido rosa: medir el sistema contra una curva plana ----------
  function medirRosa() {
    if (longCount < 40) { $('esDiag').innerHTML = '<div class="hint">Pon ruido rosa por el sistema a nivel de show, deja escuchar al menos 10 segundos y vuelve a tocar <b>Analizar</b>. Pon el micrófono donde está el público, apuntando a las bocinas.</div>'; return; }
    const prom = Array.from(longSum, s => 10 * Math.log10(s / longCount + 1e-14));
    const nivelProm = longRms / Math.max(1, longCount);
    const usar = ISO.map((f, b) => b).filter(b => ISO[b] >= 40 && ISO[b] <= 16000);
    // Referencia plana alineada al promedio de 200 Hz–4 kHz (zona más estable del micrófono)
    const centro = usar.filter(b => ISO[b] >= 200 && ISO[b] <= 4000);
    const off = centro.reduce((a, b) => a + prom[b], 0) / centro.length;
    const dev = prom.map(v => v - off);
    // Suavizado de 3 bandas para no corregir picos de un solo tercio (el micrófono y el cuarto los exageran)
    const suav = b => { const vs = [b - 1, b, b + 1].filter(k => usar.includes(k)).map(k => dev[k]); return vs.reduce((a, c) => a + c, 0) / vs.length; };
    let filas = '', cambios = 0; ultimaCorreccion = [];
    for (const b of usar) {
      const d = dev[b], ds = suav(b);
      let corr = 0;
      if (Math.abs(ds) >= 2) corr = Math.max(-6, Math.min(3, -ds));          // cortar hasta 6 dB, subir máximo 3 dB
      if (ISO[b] < 63 && corr > 0) corr = 0;                                   // no subir sub-graves con GEQ
      corr = Math.round(corr * 2) / 2;
      if (corr) { cambios++; ultimaCorreccion.push([b + 1, corr]); }
      filas += `<tr><td>${fmtF(ISO[b])}</td><td>${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}</td><td class="${corr < 0 ? 'cut' : corr > 0 ? 'boost' : ''}">${corr ? (corr > 0 ? '+' : '−') + Math.abs(corr).toFixed(1) + ' dB' : '—'}</td></tr>`;
    }
    // ¿Es ruido rosa? El ruido es estable: cada banda varía ~1–2 dB. La música varía mucho más.
    const bs = ISO.map((f, b) => b).filter(b => ISO[b] >= 100 && ISO[b] <= 8000);
    const variacion = varN > 10 ? bs.reduce((a, b) => { const m = varS[b] / varN; return a + Math.sqrt(Math.max(0, varS2[b] / varN - m * m)); }, 0) / bs.length : 99;
    esRosa = variacion < 3;
    if (!esRosa) { ultimaCorreccion = []; cambios = 0; }
    const avisoRosa = esRosa ? '' : `<div class="zona alto"><b>⚠ Esto no parece ruido rosa</b><div>La señal varía ${variacion.toFixed(1)} dB en promedio por banda (el ruido rosa varía menos de 3 dB). Con música o voz esta medición no sirve, así que <b>no se aplica nada al GEQ</b>. Pon ruido rosa por las bocinas y vuelve a medir.</div></div>`;
    const aviso = avisoRosa + (nivelProm < -45 ? `<div class="zona bajo"><b>⚠ Nivel muy bajo (${nivelProm.toFixed(0)} dBFS)</b><div>Sube el ruido rosa o la ganancia de la UMC hasta que el RMS esté entre −30 y −20 dBFS; si no, los agudos se confunden con el ruido de fondo.</div></div>` : '');
    $('esDiag').innerHTML = aviso + `` + (esRosa ? `<div class="zona ${cambios ? 'alto' : 'ok'}"><b>Respuesta del sistema con ruido rosa</b><div>${cambios ? cambios + ' bandas fuera de ±2 dB. Corrección sugerida para el <b>GEQ del Main</b>:' : 'El sistema está dentro de ±2 dB: no hace falta corregir el GEQ.'}</div></div>` : '')
      + (cambios ? `<div class="ctrlrow" style="display:flex"><button onclick="aplicarRosa()">Aplicar ${cambios} correcciones al GEQ</button></div>` : '')
      + `<table class="geq"><tr><th>Banda</th><th>Medido (dB)</th><th>GEQ sugerido</th></tr>${filas}</table>`
      + `<div class="hint">Basado en ${Math.round(longCount * 2048 / sr)} s. Referencia plana alineada al promedio de 200 Hz–4 kHz. Cortes máximos de 6 dB y subidas máximas de 3 dB; en graves no sube nada. Mide en 2 o 3 puntos del público antes de aplicar: si una banda solo sale mal en un punto, es el cuarto y no el sistema.</div>`;
  }

  function geqSel() { const sel = $('esGeq'); if (window.F26Control && F26Control.activo()) { const val = sel.value;
      sel.innerHTML = F26Control.geqDestinos().map(d => `<option value="${d.id}">${d.nombre}</option>`).join(''); if ([...sel.options].some(o => o.value === val)) sel.value = val; }
    return sel.value; }
  window.cortarGeq = (banda, db) => {
    if (!window.F26Control || !F26Control.activo()) { alert('Activa "Control de la consola" arriba (y conecta la consola) para cortar en el GEQ.'); return; }
    const id = geqSel(), nombre = $('esGeq').selectedOptions[0].textContent, actual = F26Control.geqLeer(id, banda);
    if (!confirm(`¿Cortar ${Math.abs(db)} dB en el GEQ de ${nombre}, banda ${fmtF(ISO[banda - 1])}?\nAhora: ${actual.toFixed(1)} dB → ${Math.max(-12, actual + db).toFixed(1)} dB`)) return;
    F26Control.geqAplicar(id, [[banda, db]], `${fmtF(ISO[banda - 1])} ${db} dB`);
  };
  window.aplicarRosa = () => {
    if (!window.F26Control || !F26Control.activo()) { alert('Activa "Control de la consola" arriba (y conecta la consola) para aplicar al GEQ.'); return; }
    if (!ultimaCorreccion || !ultimaCorreccion.length) return;
    const id = geqSel(), nombre = $('esGeq').selectedOptions[0].textContent;
    if (!confirm(`¿Aplicar ${ultimaCorreccion.length} correcciones al GEQ de ${nombre}?\n` + ultimaCorreccion.map(([b, d]) => `${fmtF(ISO[b - 1])}: ${d > 0 ? '+' : ''}${d} dB`).join(', ') + '\n\nSe suman a lo que ya tiene el GEQ. Puedes deshacerlo todo junto.')) return;
    F26Control.geqAplicar(id, ultimaCorreccion, `ruido rosa (${ultimaCorreccion.length} bandas)`);
  };
  $('esGeq') && ($('esGeq').onfocus = geqSel);

  window.aplicarCorte = (n, hz, nombre) => {
    if (!window.F26Control || !F26Control.activo()) { alert('Activa "Control de la consola" arriba (y conecta la consola) para aplicar.'); return; }
    if (!confirm(`¿Cortar 3 dB en ${fmtHz(hz)} en CH ${n} ${nombre}?\n\nSe usa la banda media del EQ más cercana. Puedes deshacerlo con el botón Deshacer.`)) return;
    F26Control.cortarEn(n, hz, -3);
  };

  // ---------- Controles ----------
  function iniciar() {
    if (!NA) { setEstado('Abre la APK para escuchar', true); return false; }
    if (!NA.hasPermission()) { NA.requestPermission(); setEstado('Pidiendo permiso…'); return false; }
    let devs = []; try { devs = JSON.parse(NA.devices()); } catch (e) {}
    const sel = $('esEntrada'); const val = sel.value;
    sel.innerHTML = '<option value="-1">Automático (USB si hay)</option>' + devs.map(d => `<option value="${d.id}">${d.name}${d.usb ? ' (USB)' : ''}</option>`).join('');
    if ([...sel.options].some(o => o.value === val)) sel.value = val;
    const dev = NA.desktop ? (sel.value || '-1') : parseInt(sel.value || '-1');
    const err = NA.start(dev, 48000, 2);
    if (err) { if (window.dlog) dlog('audio: ' + err); setEstado('no pude abrir la entrada de audio', true); $('esDev').innerHTML = '<span style="color:#ff9b7a">' + String(err).replace(/</g,'&lt;') + '</span>'; return false; }
    activo = true; reset(); setEstado('escuchando'); $('esBtn').textContent = 'Parar';
    return true;
  }
  function parar() { if (NA) NA.stop(); activo = false; setEstado('detenido'); $('esBtn').textContent = 'Escuchar'; }
  function reset() { bandsPeak.fill(-100); bandsSlow.fill(-100); bandsZona.fill(-100); longSum = new Float64Array(ISO.length); longCount = 0; longRms = 0; varS = new Float64Array(ISO.length); varS2 = new Float64Array(ISO.length); varN = 0; lufsI = []; fbCand.clear(); alertas = []; }

  document.addEventListener('DOMContentLoaded', () => {});
  window.F26Escuchar = {
    init() {
      $('esBtn').onclick = () => activo ? parar() : iniciar();
      $('esCanal').onchange = e => { canal = parseInt(e.target.value); reset(); };
      $('esReset').onclick = reset;
      $('esAutoFb').onchange = e => { if (e.target.checked && !(window.F26Control && F26Control.activo())) { alert('Primero activa "Control de la consola" arriba y conecta la consola.'); e.target.checked = false; return; } autoFb = e.target.checked; if (autoFb && !activo) iniciar(); };
      $('esAutoRest').onclick = quitarAutos;
      pintarObj(); $('esObj').onchange = e => elegirObj(e.target.value);
      $('esRefSubir').onclick = () => $('esRefFile').click();
      $('esRefFile').onchange = e => { const f = e.target.files && e.target.files[0]; if (f) subirRef(f); e.target.value = ''; };
      $('esRefBorrar').onclick = () => { const i = refs.indexOf(refCurva); if (i < 0 || !confirm('¿Borrar la referencia «' + refCurva.nombre + '»?')) return; refs.splice(i, 1); guardarRefs(); refCurva = null; elegirObj('vivo'); };
      $('esAprender').onclick = aprender;
      $('esAuto15').onclick = auto15;
      $('esAnalizar').onclick = () => ($('esModo').value === 'rosa' ? medirRosa() : diagnosticar());
      $('esModo').onchange = () => { $('esDiag').innerHTML = '<div class="hint">' + ($('esModo').value === 'rosa' ? 'Pon ruido rosa por el sistema, toca <b>Reiniciar</b>, espera 10–20 s y toca <b>Analizar</b>.' : 'Deja escuchar la mezcla 10–20 s y toca <b>Analizar</b>.') + '</div>'; };
      requestAnimationFrame(dibujar);
    },
    parar, iniciar, capturando: () => activo,
    zonas() {
      if (!activo || nivelRMS < -50 || bandsZona.some(v => v < -99)) return [];
      const ref = refDb;
      const idx = ISO.map((f, b) => b).filter(b => ISO[b] >= 31.5 && ISO[b] <= 12500);
      const off = idx.reduce((s, b) => s + (bandsZona[b] - ref(b)), 0) / idx.length;
      const dev = b => bandsZona[b] - ref(b) - off;
      return ZONAS.map(z => { const bs = idx.filter(b => ISO[b] >= z.lo && ISO[b] <= z.hi); const d = bs.reduce((s, b) => s + dev(b), 0) / bs.length;
        const peor = bs.reduce((a, b) => dev(b) > dev(a) ? b : a), hueco = bs.reduce((a, b) => dev(b) < dev(a) ? b : a);
        // Con referencia exacta (aprendida o ruido rosa) se mira la banda peor; con la curva genérica, el promedio de la zona
        const exacto = objetivo !== 'vivo';
        const dz = exacto ? (Math.abs(dev(peor)) >= Math.abs(dev(hueco)) ? dev(peor) : dev(hueco)) : d;
        const fz = dz >= 0 ? ISO[peor] : ISO[hueco];
        return { n: z.n, pref: z.pref, d: dz, prom: d, fz, lo: z.lo, hi: z.hi }; });
    },
    rangoDe,
    esRuidoRosa() {
      if (!activo || bandsZona.some(v => v < -99) || varN < 60) return false;
      const bs = ISO.map((f, b) => b).filter(b => ISO[b] >= 100 && ISO[b] <= 8000);
      const variacion = bs.reduce((a, b) => { const m = varS[b] / varN; return a + Math.sqrt(Math.max(0, varS2[b] / varN - m * m)); }, 0) / bs.length;
      const m = bs.reduce((a, b) => a + bandsZona[b], 0) / bs.length;
      const plano = bs.every(b => Math.abs(bandsZona[b] - m) < 8);
      return variacion < 3 && plano;
    },
    ponerObjetivo(o) { elegirObj(o); },
    umbral() { return objetivo === 'vivo' ? 4 : 2; },
    objetivo: () => objetivo,
  };
})();
