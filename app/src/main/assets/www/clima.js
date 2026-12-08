// F-26 Consola — Clima: cómo la temperatura y la humedad cambian el sonido
// · velocidad del sonido (delays / fase)
// · absorción del aire en agudos según ISO 9613-1 (compensación en el GEQ del Main)
// · avisos de comportamiento: refracción de día/noche, afinación de los metales, calor en equipos
(function () {
  const $ = id => document.getElementById(id);
  const GUARDA = 'f26_clima';
  const ISO = [20,25,31.5,40,50,63,80,100,125,160,200,250,315,400,500,630,800,1000,1250,1600,2000,2500,3150,4000,5000,6300,8000,10000,12500,16000,20000];
  let st = { t: 27, h: 70, d: 25, lugar: 'interior', ciudad: '', auto: true, lat: null, lon: null, leido: 0, fuente: 'manual' };
  try { Object.assign(st, JSON.parse(localStorage.getItem(GUARDA) || '{}')); } catch (e) {}
  const guardar = () => { try { localStorage.setItem(GUARDA, JSON.stringify(st)); } catch (e) {} };

  // Velocidad del sonido (m/s)
  const vel = t => 331.3 * Math.sqrt(1 + t / 273.15);

  // Absorción del aire, ISO 9613-1, en dB por metro
  function alfa(f, tC, rh) {
    const T = tC + 273.15, T0 = 293.15, T01 = 273.16, pr = 1;
    const csat = -6.8346 * Math.pow(T01 / T, 1.261) + 4.6151;
    const h = rh * Math.pow(10, csat) / pr;
    const frO = pr * (24 + 4.04e4 * h * (0.02 + h) / (0.391 + h));
    const frN = pr * Math.pow(T / T0, -0.5) * (9 + 280 * h * Math.exp(-4.170 * (Math.pow(T / T0, -1 / 3) - 1)));
    return 8.686 * f * f * (1.84e-11 / pr * Math.sqrt(T / T0) + Math.pow(T / T0, -2.5) *
      (0.01275 * Math.exp(-2239.1 / T) / (frO + f * f / frO) + 0.1068 * Math.exp(-3352 / T) / (frN + f * f / frN)));
  }

  // Compensación para el Main: la mitad de lo que el aire se come (respecto a 1 kHz) a ~70 % de la distancia, con topes
  function compensacion() {
    const d = Math.max(0, st.d) * 0.7, out = {};
    const a1k = alfa(1000, st.t, st.h) * d;
    ISO.forEach((f, i) => {
      if (f < 2000 || f > 16000) return;
      const perdida = alfa(f, st.t, st.h) * d - a1k;
      const tope = f >= 12500 ? 3 : 4;
      const db = Math.min(tope, Math.round(perdida * 0.5 * 2) / 2);
      if (db >= 0.5) out[i + 1] = db;     // banda del GEQ (1..31)
    });
    return out;
  }
  const perdidaEn = f => (alfa(f, st.t, st.h) - alfa(1000, st.t, st.h)) * st.d;

  // Avisos de comportamiento según el clima
  function avisos() {
    const a = [];
    const c = vel(st.t);
    a.push(`Sonido a ${c.toFixed(1)} m/s: 1 ms = ${(c / 1000 * 100).toFixed(1)} cm. Cada 10 °C cambia ~1.8 % los tiempos de delay.`);
    a.push(`A ${st.d} m el aire se come ${perdidaEn(8000).toFixed(1)} dB en 8 kHz y ${perdidaEn(16000).toFixed(1)} dB en 16 kHz (respecto a 1 kHz).`);
    if (st.h < 40) a.push('Aire seco: es cuando más agudos se pierden con la distancia. El fondo va a oír la mezcla más opaca.');
    if (st.h > 80) a.push('Mucha humedad: los agudos viajan mejor, pero cuida la brillantez de cerca (platillos, güira, trompetas).');
    if (st.lugar === 'dia') a.push('Exterior de día: el suelo caliente dobla el sonido hacia arriba — llega menos al fondo. No subas todo el Main: inclina las cajas hacia abajo o sube solo lo lejano.');
    if (st.lugar === 'noche') a.push('Exterior de noche: el aire frío abajo dobla el sonido hacia el suelo — llega más lejos de lo normal. Cuida el nivel con vecinos y SPL.');
    if (st.t >= 30) a.push(`Calor (${st.t} °C): los metales y vientos suben de afinación (~3 cents por °C). Que afinen ya calientes, en el lugar.`);
    if (st.t <= 20) a.push(`Fresco (${st.t} °C): los metales bajan de afinación hasta que se calientan. Que afinen después de calentar.`);
    if (st.t >= 35) a.push('Mucho calor: vigila amplificadores, la consola y el teléfono (sombra y ventilación). Si un equipo se protege por temperatura, baja el nivel.');
    return a;
  }

  // Pedir una URL: en el teléfono va por datos móviles aunque el Wi-Fi sea el router sin internet
  let httpId = 0; const httpEspera = new Map();
  window.__f26onHttp = (id, ok, body, via) => { const p = httpEspera.get(id); if (!p) return; httpEspera.delete(id); ok ? p.res({ body, via }) : p.rej(new Error(body)); };
  function httpGet(url) {
    if (window.NativeNet && NativeNet.httpGet) return new Promise((res, rej) => { const id = ++httpId; httpEspera.set(id, { res, rej });
      setTimeout(() => { if (httpEspera.has(id)) { httpEspera.delete(id); rej(new Error('sin respuesta')); } }, 30000); NativeNet.httpGet(id, url); });
    return fetch(url).then(r => r.text()).then(body => ({ body, via: 'red' }));
  }
  const getJson = async url => { const r = await httpGet(url); return { j: JSON.parse(r.body), via: r.via }; };

  // Pronóstico por hora guardado: sirve en la calle sin internet
  function usarPronostico() {
    const p = st.pron; if (!p || !p.t) return false;
    const i = Math.floor((Date.now() / 1000 - p.t0) / 3600);
    if (i < 0 || i >= p.t.length) return false;
    st.t = Math.round(p.t[i] * 10) / 10; st.h = Math.round(p.h[i]);
    if (st.lugar !== 'interior') st.lugar = p.dia[i] ? 'dia' : 'noche';
    st.fuente = 'pronostico'; st.leido = Date.now(); guardar(); pintar(); return true;
  }

  // Leer el clima actual (Open-Meteo, sin clave) por ciudad
  async function leerClima(silencio) {
    try {
      if (st.ciudad && (st.lat == null || st._ciudadGeo !== st.ciudad)) {
        const { j } = await getJson('https://geocoding-api.open-meteo.com/v1/search?count=1&language=es&name=' + encodeURIComponent(st.ciudad));
        const x = j.results && j.results[0];
        if (!x) throw new Error('No encontré «' + st.ciudad + '»');
        st.lat = x.latitude; st.lon = x.longitude; st._ciudadGeo = st.ciudad; st.ciudadLarga = [x.name, x.admin1, x.country].filter(Boolean).join(', ');
      }
      if (st.lat == null) throw new Error('Escribe la ciudad');
      const { j, via } = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${st.lat}&longitude=${st.lon}&current=temperature_2m,relative_humidity_2m,is_day&hourly=temperature_2m,relative_humidity_2m,is_day&forecast_days=3&timeformat=unixtime`);
      const cu = j.current; st.via = via;
      if (j.hourly && j.hourly.time) st.pron = { t0: j.hourly.time[0], t: j.hourly.temperature_2m, h: j.hourly.relative_humidity_2m, dia: j.hourly.is_day, bajado: Date.now() };
      st.t = Math.round(cu.temperature_2m * 10) / 10; st.h = Math.round(cu.relative_humidity_2m);
      if (st.lugar !== 'interior') st.lugar = cu.is_day ? 'dia' : 'noche';
      st.leido = Date.now(); st.fuente = 'internet'; guardar(); pintar();
      return true;
    } catch (e) {
      if (usarPronostico()) { if (!silencio) alert('Sin internet: uso el pronóstico por hora que bajé antes.'); return true; }
      if (!silencio) alert('No pude leer el clima (' + e.message + '). Escríbelo a mano, o tócame "Leer clima" en casa antes de salir: guardo el pronóstico de 3 días.');
      return false;
    }
  }

  const hora12 = ms => new Date(ms).toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit', hour12: true });
  function pintar() {
    if (!$('clT')) return;
    $('clT').value = st.t; $('clH').value = st.h; $('clD').value = st.d; $('clLugar').value = st.lugar; $('clCiudad').value = st.ciudad; $('clAuto').checked = st.auto;
    const comp = compensacion();
    const bandas = Object.entries(comp).map(([b, db]) => `${ISO[b - 1] >= 1000 ? ISO[b - 1] / 1000 + 'k' : ISO[b - 1]} +${db}`).join(' · ') || 'ninguna (distancia corta o aire húmedo)';
    $('clInfo').innerHTML = `<div class="hint" style="margin:6px 0">${st.fuente === 'internet' && st.leido ? 'Leído de internet' + (st.via === 'datos móviles' ? ' por datos móviles' : '') + ' ' + hora12(st.leido) + (st.ciudadLarga ? ' · ' + st.ciudadLarga : '') : st.fuente === 'pronostico' ? 'Sin internet: pronóstico de esta hora (bajado ' + new Date(st.pron.bajado).toLocaleDateString('es-DO', { weekday: 'short', day: 'numeric' }) + ' ' + hora12(st.pron.bajado) + ')' : 'Escrito a mano'}${st.pron && st.pron.t ? ' · pronóstico guardado hasta ' + new Date((st.pron.t0 + st.pron.t.length * 3600) * 1000).toLocaleDateString('es-DO', { weekday: 'short', day: 'numeric' }) : ''}</div>`
      + `<div style="font-size:13px"><b>Compensación de aire en el Main:</b> ${bandas}</div>`
      + `<ul style="margin:6px 0 0 18px;padding:0;font-size:13px;line-height:1.45">${avisos().map(x => `<li>${x}</li>`).join('')}</ul>`;
    if (window.F26Fase && F26Fase.refrescar) F26Fase.refrescar();
  }

  function init() {
    const card = document.createElement('div'); card.className = 'card';
    card.innerHTML = `<b>🌡️ Clima del lugar</b>
      <div class="hint" style="margin-top:4px">La temperatura y la humedad cambian la velocidad del sonido, cuántos agudos se pierden con la distancia y la afinación de los metales. El piloto lo toma en cuenta.</div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-top:8px;font-size:12px">
        <label>Temperatura °C<input id="clT" type="number" step="0.5" style="width:100%"></label>
        <label>Humedad %<input id="clH" type="number" step="1" style="width:100%"></label>
        <label>Público más lejos (m)<input id="clD" type="number" step="1" style="width:100%"></label>
      </div>
      <div class="row" style="margin-top:6px;gap:6px;flex-wrap:wrap">
        <select id="clLugar"><option value="interior">Bajo techo</option><option value="dia">Al aire libre · día</option><option value="noche">Al aire libre · noche</option></select>
        <input id="clCiudad" placeholder="Ciudad (ej. Santo Domingo)" style="flex:1;min-width:140px">
        <button id="clLeer" class="sec">Leer clima</button>
      </div>
      <label style="display:block;margin-top:6px;font-size:13px"><input type="checkbox" id="clAuto"> Actualizar el clima solo cada 15 min (por datos móviles; sin señal usa el pronóstico guardado)</label>
      <label style="display:block;margin-top:4px;font-size:13px"><input type="checkbox" id="piAire" checked> El piloto compensa el aire en el GEQ del Main (solo agudos, máx. +4 dB)</label>
      <div id="clInfo"></div>`;
    const panel = $('panelPiloto'); panel.insertBefore(card, panel.children[1] || null);
    const leerForm = () => { st.t = parseFloat($('clT').value) || 0; st.h = Math.max(1, Math.min(100, parseFloat($('clH').value) || 50)); st.d = Math.max(0, parseFloat($('clD').value) || 0);
      st.lugar = $('clLugar').value; st.ciudad = $('clCiudad').value.trim(); st.auto = $('clAuto').checked; st.fuente = 'manual'; guardar(); pintar(); };
    ['clT', 'clH', 'clD', 'clLugar', 'clAuto'].forEach(id => $(id).onchange = leerForm);
    $('clCiudad').onchange = () => { st.ciudad = $('clCiudad').value.trim(); guardar(); };
    $('clLeer').onclick = () => { st.ciudad = $('clCiudad').value.trim(); leerClima(false); };
    pintar();
    if (st.auto && (st.ciudad || st.lat != null)) leerClima(true);
    setInterval(() => { if (st.auto && (st.ciudad || st.lat != null) && Date.now() - st.leido > 15 * 60000) leerClima(true); }, 60000);
  }

  window.F26Clima = { init, vel: () => vel(st.t), compensacion, estado: () => ({ ...st }), avisos, alfa };
})();
