// F-26 Consola — Fase: medición de doble canal (tipo Smaart)
// Entrada 1 = micrófono de medición · Entrada 2 = referencia (la misma señal que va al sistema, por cable)
(function () {
  const $ = id => document.getElementById(id);

  // ---------- FFT compleja radix-2 (in situ) ----------
  function fft(re, im, inv) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (inv ? 2 : -2) * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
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
    if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }

  // ---------- Buffers ----------
  const R = 1 << 17;                    // ~2.7 s a 48 kHz
  const mic = new Float32Array(R), ref = new Float32Array(R);
  let w = 0, total = 0, sr = 48000, nch = 0;
  const N = 16384;                      // resolución 2.9 Hz
  const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
  const H = N / 2;
  let Sxx = new Float64Array(H), Syy = new Float64Array(H), Sxyr = new Float64Array(H), Sxyi = new Float64Array(H), nProm = 0;
  let delay = 0, polaridad = 1, delayHallado = false, activo = false, desdeUltimo = 0;
  let nivelMic = -100, nivelRef = -100;

  // Puntos de dibujo (log 20 Hz – 20 kHz)
  const NP = 360, FP = Array.from({ length: NP }, (_, i) => 20 * Math.pow(1000, i / (NP - 1)));
  let curva = null;                     // {mag, fase, coh}
  const trazas = [];                    // guardadas
  const COLORES = ['#4bb3ff', '#ff6fd1', '#9be15d'];

  // ---------- Audio ----------
  const prev = window.__f26onAudio;
  window.__f26onAudio = (b64, ch, rate) => {
    if (prev) try { prev(b64, ch, rate); } catch (e) {}
    if (!activo) return;
    nch = ch; sr = rate;
    if (ch < 2) { estado('Necesita las 2 entradas de la UMC (estéreo)', true); return; }
    const bin = atob(b64), frames = (bin.length >> 1) / 2;
    let sm = 0, srf = 0;
    for (let i = 0; i < frames; i++) {
      const i1 = i * 4, i2 = i * 4 + 2;
      let a = bin.charCodeAt(i1) | (bin.charCodeAt(i1 + 1) << 8); if (a >= 32768) a -= 65536;
      let b = bin.charCodeAt(i2) | (bin.charCodeAt(i2 + 1) << 8); if (b >= 32768) b -= 65536;
      mic[w] = a / 32768; ref[w] = b / 32768; w = (w + 1) & (R - 1); total++;
      sm += (a / 32768) ** 2; srf += (b / 32768) ** 2;
    }
    nivelMic = 10 * Math.log10(sm / frames + 1e-12); nivelRef = 10 * Math.log10(srf / frames + 1e-12);
    desdeUltimo += frames;
    if (delayHallado && total > N + delay && desdeUltimo >= N / 4) { desdeUltimo = 0; acumular(); }
    else if (!delayHallado && total > 65536 + 4096 && autoBuscar) { autoBuscar = false; buscarDelay(); }
  };
  let autoBuscar = false;

  // ---------- Delay por correlación cruzada (GCC-PHAT) ----------
  function buscarDelay() {
    const L = 65536, M = L * 2;
    if (total < L + 2048) { estado('Juntando audio…'); autoBuscar = true; return; }
    const xr = new Float32Array(M), xi = new Float32Array(M), yr = new Float32Array(M), yi = new Float32Array(M);
    const fin = w;
    for (let i = 0; i < L; i++) { const k = (fin - L + i + R) & (R - 1); xr[i] = ref[k]; yr[i] = mic[k]; }
    fft(xr, xi, false); fft(yr, yi, false);
    for (let k = 0; k < M; k++) {   // Y·conj(X) / |Y·conj(X)|
      const r = yr[k] * xr[k] + yi[k] * xi[k], im = yi[k] * xr[k] - yr[k] * xi[k];
      const m = Math.hypot(r, im) + 1e-20; xr[k] = r / m; xi[k] = im / m;
    }
    fft(xr, xi, true);
    const maxLag = Math.min(L - N, Math.round(sr * 0.8));   // hasta 0.8 s (~270 m)
    let best = 0, bv = 0;
    for (let l = 0; l < maxLag; l++) if (Math.abs(xr[l]) > Math.abs(bv)) { bv = xr[l]; best = l; }
    // ¿El pico es claro?
    let suma = 0; for (let l = 0; l < maxLag; l++) suma += Math.abs(xr[l]); const media = suma / maxLag;
    if (Math.abs(bv) < media * 8) { estado('No encontré un delay claro: revisa que la entrada 2 tenga la referencia y suba el nivel', true); delayHallado = false; return; }
    delay = best; polaridad = bv < 0 ? -1 : 1; delayHallado = true; reset(false);
    estado('midiendo');
    mostrarDelay();
  }
  function mostrarDelay() {
    const ms = delay / sr * 1000;
    $('fdDelay').textContent = ms.toFixed(2) + ' ms';
    $('fdDist').textContent = (ms * (window.F26Clima ? F26Clima.vel() : 343) / 1000).toFixed(2) + ' m' + (window.F26Clima ? ` (a ${Math.round(F26Clima.estado().t)} °C)` : '');
    $('fdPol').textContent = polaridad < 0 ? 'INVERTIDA' : 'Normal';
    $('fdPol').parentElement.classList.toggle('alerta', polaridad < 0);
  }

  // ---------- Función de transferencia promediada ----------
  function acumular() {
    const xr = new Float32Array(N), xi = new Float32Array(N), yr = new Float32Array(N), yi = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const km = (w - N + i + R) & (R - 1), kr = (w - N - delay + i + R) & (R - 1);
      yr[i] = mic[km] * win[i]; xr[i] = ref[kr] * win[i] * polaridad;
    }
    fft(xr, xi, false); fft(yr, yi, false);
    const a = nProm < 1 ? 0 : promedios() === 0 ? 0.92 : 1 - 1 / Math.min(nProm + 1, promedios());
    for (let k = 1; k < H; k++) {
      const pxx = xr[k] * xr[k] + xi[k] * xi[k], pyy = yr[k] * yr[k] + yi[k] * yi[k];
      const cr = yr[k] * xr[k] + yi[k] * xi[k], ci = yi[k] * xr[k] - yr[k] * xi[k];
      Sxx[k] = a * Sxx[k] + (1 - a) * pxx; Syy[k] = a * Syy[k] + (1 - a) * pyy;
      Sxyr[k] = a * Sxyr[k] + (1 - a) * cr; Sxyi[k] = a * Sxyi[k] + (1 - a) * ci;
    }
    nProm++;
    calcularCurva();
  }
  const promedios = () => parseInt($('fdProm').value);

  function calcularCurva() {
    const df = sr / N, oct = parseFloat($('fdSuav').value);
    const mag = new Float32Array(NP), fase = new Float32Array(NP), coh = new Float32Array(NP);
    for (let p = 0; p < NP; p++) {
      const f = FP[p], lo = f / Math.pow(2, oct / 2), hi = f * Math.pow(2, oct / 2);
      let k0 = Math.max(1, Math.floor(lo / df)), k1 = Math.min(H - 1, Math.max(k0, Math.ceil(hi / df)));
      let sxx = 0, syy = 0, cr = 0, ci = 0;
      for (let k = k0; k <= k1; k++) { sxx += Sxx[k]; syy += Syy[k]; cr += Sxyr[k]; ci += Sxyi[k]; }
      const hr = cr / (sxx + 1e-30), hi2 = ci / (sxx + 1e-30);
      mag[p] = 10 * Math.log10(hr * hr + hi2 * hi2 + 1e-30);
      fase[p] = Math.atan2(hi2, hr) * 180 / Math.PI;
      coh[p] = Math.min(1, (cr * cr + ci * ci) / (sxx * syy + 1e-30));
    }
    // normalizar magnitud al promedio 200 Hz – 4 kHz
    let s = 0, c = 0; for (let p = 0; p < NP; p++) if (FP[p] >= 200 && FP[p] <= 4000 && coh[p] > 0.5) { s += mag[p]; c++; }
    const off = c ? s / c : 0; for (let p = 0; p < NP; p++) mag[p] -= off;
    curva = { mag, fase, coh };
  }

  // ---------- Dibujo ----------
  const fx = (f, W) => Math.log(f / 20) / Math.log(1000) * W;
  function rejilla(x, W, H2, ys, fmt) {
    x.clearRect(0, 0, W, H2); x.font = '11px system-ui'; x.lineWidth = 1;
    [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].forEach(f => { x.strokeStyle = '#1d2229'; x.beginPath(); x.moveTo(fx(f, W), 0); x.lineTo(fx(f, W), H2); x.stroke(); x.fillStyle = '#5d6672'; x.fillText(f >= 1000 ? f / 1000 + 'k' : f, fx(f, W) + 2, H2 - 3); });
    ys.forEach(([v, y]) => { x.strokeStyle = v === 0 ? '#3a414c' : '#1d2229'; x.beginPath(); x.moveTo(0, y); x.lineTo(W, y); x.stroke(); x.fillStyle = '#5d6672'; x.fillText(fmt(v), 3, y - 2); });
  }
  function trazo(x, W, arr, yf, color, coh, ancho, salto) {
    x.strokeStyle = color; x.lineWidth = ancho;
    let abierto = false;
    for (let p = 0; p < NP; p++) {
      const ok = !coh || coh[p] >= 0.4;
      const px = fx(FP[p], W), py = yf(arr[p]);
      if (!ok) { if (abierto) { x.stroke(); abierto = false; } continue; }
      if (abierto && salto && Math.abs(arr[p] - arr[p - 1]) > 180) { x.stroke(); abierto = false; }
      if (!abierto) { x.beginPath(); x.moveTo(px, py); abierto = true; } else x.lineTo(px, py);
    }
    if (abierto) x.stroke();
  }
  function dibujar() {
    if (!$('panelFase').hidden) {
      const cm = $('fdMag'), xm = cm.getContext('2d'), W = cm.width, Hm = cm.height;
      const ym = d => Hm / 2 - d / 24 * (Hm / 2 - 10);
      rejilla(xm, W, Hm, [-18, -12, -6, 0, 6, 12, 18].map(v => [v, ym(v)]), v => (v > 0 ? '+' : '') + v);
      const cp = $('fdFase'), xp = cp.getContext('2d'), Hp = cp.height;
      const yp = d => Hp / 2 - d / 180 * (Hp / 2 - 10);
      rejilla(xp, W, Hp, [-180, -90, 0, 90, 180].map(v => [v, yp(v)]), v => v + '°');
      trazas.forEach((t, i) => { if (!t.visible) return; trazo(xm, W, t.mag, ym, COLORES[i], t.coh, 1.5); trazo(xp, W, t.fase, yp, COLORES[i], t.coh, 1.5, true); });
      if (curva) {
        // coherencia como sombra en la parte de abajo de la magnitud
        xm.fillStyle = 'rgba(242,165,22,.18)';
        for (let p = 0; p < NP - 1; p++) { const px = fx(FP[p], W), px2 = fx(FP[p + 1], W); const h = curva.coh[p] * 40; xm.fillRect(px, Hm - h, px2 - px + 0.5, h); }
        trazo(xm, W, curva.mag, ym, '#f2a516', curva.coh, 2.5);
        trazo(xp, W, curva.fase, yp, '#f2a516', curva.coh, 2.5, true);
      }
      $('fdNiv').textContent = `Mic ${nivelMic > -99 ? nivelMic.toFixed(0) : '—'} dBFS · Ref ${nivelRef > -99 ? nivelRef.toFixed(0) : '—'} dBFS · promedios ${nProm}`;
    }
    requestAnimationFrame(dibujar);
  }

  // ---------- Controles ----------
  function estado(t, err) { const e = $('fdEstado'); e.textContent = t; e.className = 'pill ' + (err ? 'err' : activo ? 'ok' : ''); }
  function reset(todo) {
    Sxx = new Float64Array(H); Syy = new Float64Array(H); Sxyr = new Float64Array(H); Sxyi = new Float64Array(H); nProm = 0; curva = null;
    if (todo) { delayHallado = false; }
  }
  function iniciar() {
    if (!window.F26Escuchar) return;
    if (!window.F26Escuchar.capturando()) { if (!window.F26Escuchar.iniciar()) return; }
    activo = true; reset(true); autoBuscar = true; estado('buscando delay…'); $('fdBtn').textContent = 'Parar';
  }
  function parar() { activo = false; estado('detenido'); $('fdBtn').textContent = 'Medir'; }
  function ajustar(ms) {
    if (!delayHallado) return;
    delay = Math.max(0, delay + Math.round(ms / 1000 * sr)); reset(false); mostrarDelay();
  }
  function guardarTraza() {
    if (!curva) return;
    if (trazas.length >= 3) trazas.shift();
    const nombre = prompt('Nombre de la traza (ej. Subs, Tops, Sistema completo):', 'Traza ' + (trazas.length + 1)) || ('Traza ' + (trazas.length + 1));
    trazas.push({ nombre, mag: curva.mag.slice(), fase: curva.fase.slice(), coh: curva.coh.slice(), delayMs: delay / sr * 1000, visible: true });
    listarTrazas();
  }
  function listarTrazas() {
    $('fdTrazas').innerHTML = trazas.map((t, i) => `<label style="color:${COLORES[i]}"><input type="checkbox" data-i="${i}" ${t.visible ? 'checked' : ''}> ${t.nombre} <span style="color:var(--dim)">(${t.delayMs.toFixed(2)} ms)</span></label>`).join('') || '<span class="hint">Sin trazas guardadas.</span>';
    $('fdTrazas').querySelectorAll('input').forEach(c => c.onchange = () => { trazas[c.dataset.i].visible = c.checked; });
  }

  window.F26Fase = {
    init() {
      $('fdBtn').onclick = () => activo ? parar() : iniciar();
      $('fdBuscar').onclick = () => { if (!activo) iniciar(); else { reset(true); buscarDelay(); } };
      $('fdMenos').onclick = () => ajustar(-0.1); $('fdMas').onclick = () => ajustar(0.1);
      $('fdMenos1').onclick = () => ajustar(-1); $('fdMas1').onclick = () => ajustar(1);
      $('fdReset').onclick = () => reset(false);
      $('fdGuardar').onclick = guardarTraza;
      $('fdBorrar').onclick = () => { trazas.length = 0; listarTrazas(); };
      $('fdSuav').onchange = () => { if (nProm) calcularCurva(); };
      listarTrazas();
      requestAnimationFrame(dibujar);
    },
  };
})();
