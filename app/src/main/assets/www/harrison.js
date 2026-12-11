// F-26 Consola — Modo Harrison: EQ ancho y musical + compresión suave "de color", al estilo de una
// consola Harrison 32 Series, aplicado al Fat Channel de la 16R según el NOMBRE de cada canal.
// Todo se aplica en un solo grupo: un toque de «Deshacer» lo quita completo (sirve de A/B).
(function () {
  const $ = id => document.getElementById(id);
  const U = () => window.F26Util, C = () => window.F26Control;

  // Bandas: [frecuencia Hz, ganancia dB, Q]  (banda 4 = shelf agudo cuando sh4 = true)
  // Filosofía Harrison: Q anchos (0.6–1.0), cortes y realces suaves, nada de picos estrechos.
  const PERFIL = [
    { t: 'voz', n: 'Voz principal', re: /cant|voz|vox|vocal|lead|domingo/i, hpf: 100,
      b: [[120, 0, 0.7], [300, -2, 0.7], [3000, 2, 0.8], [10000, 2, 0.7]], sh4: true, comp: { r: 2, atk: 25, rel: 150, gr: 3 },
      txt: 'Quita barro en 300 Hz y abre presencia y aire con curvas anchas.' },
    { t: 'coro', n: 'Coros', re: /coro|choir|bgv/i, hpf: 150,
      b: [[150, 0, 0.7], [250, -3, 0.7], [3500, 1.5, 0.8], [12000, 1.5, 0.7]], sh4: true, comp: { r: 2, atk: 30, rel: 150, gr: 3 },
      txt: 'Más delgados que la voz principal para que la acompañen sin taparla.' },
    { t: 'metal', n: 'Metales', re: /tromp|trump|trp|sax|trom?b[oó]|trob|metal/i, hpf: 120,
      b: [[150, 0, 0.7], [450, -2, 0.8], [2500, -1.5, 1.0], [9000, 1.5, 0.7]], sh4: true, comp: { r: 2, atk: 30, rel: 120, gr: 2 },
      txt: 'Saca lo "de caja" en 450 Hz y suaviza la dureza de 2.5 kHz; brillo arriba sin chillar.' },
    { t: 'bajo', n: 'Bajo', re: /baj|bass/i, hpf: 40,
      b: [[80, 2, 0.8], [250, -2, 0.8], [800, 1.5, 0.9], [5000, 0, 0.7]], sh4: false, comp: { r: 3, atk: 20, rel: 200, gr: 3 },
      txt: 'Cuerpo en 80 Hz, limpia 250 Hz y le da definición en 800 Hz.' },
    { t: 'piano', n: 'Piano / teclado', re: /piano|tecl|key/i, hpf: 60,
      b: [[100, 0, 0.7], [300, -2, 0.7], [3000, 1, 0.9], [10000, 1.5, 0.7]], sh4: true, comp: null,
      txt: 'Limpia medios bajos y le da aire, sin comprimir.' },
    { t: 'guira', n: 'Güira', re: /g[uü]ir|guiro|shaker|maraca/i, hpf: 300,
      b: [[400, 0, 0.7], [1000, -1.5, 0.8], [6000, 1, 0.8], [12000, 0, 0.7]], sh4: true, comp: null,
      txt: 'Solo deja el brillo útil; sin compresor.' },
    { t: 'perc', n: 'Percusión', re: /conga|quint|duo|tumb|bong|timb|tambora|bomb|kick|tom|perc/i, hpf: 80,
      b: [[100, 1, 0.8], [400, -2, 0.8], [5000, 2, 0.9], [12000, 0, 0.7]], sh4: true, comp: null,
      txt: 'Golpe en 100 Hz, menos cartón en 400 Hz y ataque de la mano en 5 kHz.' },
  ];
  const RE_PISTA = /m[uú]sic|pista|track|playback|usb|laptop|compu|\bpc\b|^mano$/i;
  const perfilDe = c => RE_PISTA.test(c.name || '') ? null : (PERFIL.find(p => p.re.test(c.name || '')) || null);

  let intensidad = 100; try { intensidad = +localStorage.getItem('f26_harInt') || 100; } catch (e) {}
  let conComp = true; try { conComp = localStorage.getItem('f26_harComp') !== '0'; } catch (e) {}
  let excl = new Set(); try { excl = new Set(JSON.parse(localStorage.getItem('f26_harExcl') || '[]')); } catch (e) {}
  const guardar = () => { try { localStorage.setItem('f26_harInt', intensidad); localStorage.setItem('f26_harComp', conComp ? '1' : '0'); localStorage.setItem('f26_harExcl', JSON.stringify([...excl])); } catch (e) {} };

  const invQ = q => Math.max(0, Math.min(1, Math.log(q / 0.1) / Math.log(36)));   // eqQ = 0.1·36^v
  const hora = () => new Date().toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit', hour12: true });
  let log = [];
  function bit(t) { log.unshift({ h: hora(), t }); log = log.slice(0, 40); $('haLog').innerHTML = log.map(l => `<div style="padding:4px 0;border-bottom:1px solid var(--line)"><span style="color:var(--dim)">${l.h}</span> ${l.t}</div>`).join(''); }

  // Cambios de un canal (claves del Fat Channel de la 16R)
  function cambiosCanal(c, p) {
    const b = `line/ch${c.n}`, k = intensidad / 100, inv = C().inv, out = [];
    out.push([`${b}/filter/hpf`, inv.hpf(p.hpf)]);
    p.b.forEach(([hz, db, q], i) => {
      const n = i + 1, gdb = Math.round(db * k * 2) / 2;
      out.push([`${b}/eq/eqfreq${n}`, inv.eqHz(hz)], [`${b}/eq/eqgain${n}`, inv.eqDb(gdb)], [`${b}/eq/eqbandon${n}`, gdb !== 0 ? 1 : 0]);
      if (n === 1) out.push([`${b}/eq/eqbandop1`, 0]);
      if (n === 4) out.push([`${b}/eq/eqbandop4`, p.sh4 ? 1 : 0]);
      if (!(n === 4 && p.sh4)) out.push([`${b}/eq/eqq${n}`, invQ(q)]);
    });
    out.push([`${b}/eq/eqallon`, 1]);
    let nota = '';
    if (conComp && p.comp) {
      const pk = U().picoCanal(c);
      if (pk != null) {   // umbral para comprimir ≈gr dB en los picos, con ratio suave
        const fd = U().faderToDb(c.volume), entrada = pk - (isFinite(fd) ? fd : 0);
        const thr = Math.max(-56, Math.min(0, Math.round(entrada - p.comp.gr / (1 - 1 / p.comp.r))));
        const mk = Math.round(p.comp.gr / 2 * 2) / 2;
        out.push([`${b}/opt/compmodel`, 0]);   // compresor estándar (el Tube/FET no tiene ratio ni attack)
        out.push([`${b}/comp/threshold`, U().inv2.thr(thr)], [`${b}/comp/ratio`, U().inv2.ratio(p.comp.r)], [`${b}/comp/attack`, U().compAtk.v(p.comp.atk)],
          [`${b}/comp/release`, U().compRel.v(p.comp.rel)], [`${b}/comp/gain`, U().inv2.gain(mk)], [`${b}/comp/on`, 1]);
        out.push([`${b}/comp/softknee`, 1], [`${b}/comp/automode`, 0]);   // manual: si no, ignora attack y release
        nota = ` · comp ${p.comp.r}:1 umbral ${thr} dB`;
      } else nota = ' · comp sin tocar (no ha sonado todavía)';
    }
    return { out, nota };
  }

  function lista() { const Cs = (window.F26 && F26.canales && F26.canales()) || []; return Cs.map(c => ({ c, p: perfilDe(c) })); }

  function aplicar(soloN) {
    if (!C() || !C().activo()) { alert('Primero conecta la consola y activa "Control de la consola" arriba.'); return; }
    const L = lista().filter(o => o.p && !excl.has(o.c.n) && (soloN == null || o.c.n === soloN));
    if (!L.length) { bit('No hay canales reconocidos por nombre para aplicar.'); return; }
    let todos = [], det = [];
    L.forEach(({ c, p }) => { const r = cambiosCanal(c, p); todos = todos.concat(r.out); det.push(`CH ${c.n} ${c.name} (${p.n})${r.nota}`); });
    const desc = `Modo Harrison ${intensidad}% · ${L.length} canal${L.length > 1 ? 'es' : ''}`;
    if (C().grupo(todos, desc)) { bit(`✅ ${desc}<br><span style="color:var(--dim)">${det.join('<br>')}</span>`); }
  }

  function pintar() {
    const L = lista();
    $('haInt').textContent = intensidad + '%';
    $('haComp').checked = conComp;
    const html = L.map(({ c, p }) => {
      const dis = !p ? 'disabled' : '';
      return `<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--line)">
        <input type="checkbox" data-n="${c.n}" ${p && !excl.has(c.n) ? 'checked' : ''} ${dis}>
        <div style="flex:1;min-width:0"><b>${c.n} ${c.name}</b> <span style="color:var(--dim);font-size:12px">${p ? p.n : (RE_PISTA.test(c.name || '') ? 'pista — no se toca' : 'no reconocido — no se toca')}</span>
        ${p ? `<div class="hint" style="margin:2px 0 0;font-size:12px">HPF ${U().fmtHz(p.hpf)} · ${p.b.filter(x => x[1]).map(([hz, db]) => `${U().fmtHz(hz)} ${db > 0 ? '+' : '−'}${Math.abs(Math.round(db * intensidad / 50) / 2)}`).join(' · ')}</div>` : ''}</div>
        ${p ? `<button class="sec mini" data-solo="${c.n}" style="width:auto;margin:0">Solo este</button>` : ''}</div>`;
    }).join('') || '<div class="hint">Conecta la consola (o toca Demo) para ver los canales.</div>';
    const el = $('haLista'); if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
  }

  function init() {
    $('haLista').onclick = e => {
      const s = e.target.closest('[data-solo]'); if (s) { aplicar(+s.dataset.solo); return; }
      const i = e.target.closest('input[data-n]'); if (i) { const n = +i.dataset.n; i.checked ? excl.delete(n) : excl.add(n); guardar(); }
    };
    $('haMenos').onclick = () => { intensidad = Math.max(25, intensidad - 25); guardar(); pintar(); };
    $('haMas').onclick = () => { intensidad = Math.min(150, intensidad + 25); guardar(); pintar(); };
    $('haComp').onchange = e => { conComp = e.target.checked; guardar(); };
    $('haAplicar').onclick = () => aplicar(null);
    $('haMain').onclick = () => { window.F26Main && F26Main.elegir && F26Main.elegir('har'); };
    $('haPerfiles').innerHTML = PERFIL.map(p => `<div style="padding:3px 0"><b>${p.n}:</b> ${p.txt}</div>`).join('');
    setInterval(() => { if (!$('panelHarrison').hidden) pintar(); }, 1000);
    pintar();
  }
  window.F26Harrison = { init };
})();
