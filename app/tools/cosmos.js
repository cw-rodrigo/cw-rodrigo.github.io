// Ferramenta experimental: música feita de números (Fibonacci, π, primos, caos…) tocada com alturas
// tiradas do cosmos (órbitas dos planetas, pulsares, a luz do hidrogênio) e timbres do sintetizador
// do site — com a explicação de cada escolha.
import { SOURCES, SCALES, RHYTHMS } from '/lib/cosmos/sources.js';
import { compose, toEvents, TIMBRES, RECIPES } from '/lib/cosmos/compose.js';
import { Synth } from '/lib/synth/synth.js';
import { resumeAudio } from '/lib/audio/context.js';
import { encodeWav } from '/lib/audio/io.js';
import { $, esc, toast, download, slug, busyButton } from '/lib/core/ui.js';

const FX = { reverbMix: 0.28, reverbSize: 3, delayMix: 0.12, delayTime: 0.36, delayFb: 0.3 };
const st = { r: { ...RECIPES[0] }, song: null, synth: null, t0: 0, raf: 0, playing: false };

const opts = (obj, cur, extra = '') => extra + Object.entries(obj).map(([k, v]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${esc(v.name)}</option>`).join('');
const fmtHz = (hz) => hz.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const cents = (c) => (c ? ` ${c > 0 ? '+' : '−'}${Math.abs(c)}¢` : '');

export default {
  title: 'Música do cosmos',
  render(el, { q = {} } = {}) {
    if (q.r && RECIPES.some((x) => x.id === q.r)) st.r = { ...RECIPES.find((x) => x.id === q.r) };
    el.innerHTML = `<h1 class="h2 mb-1">Música do cosmos <span class="badge text-bg-warning align-middle fs-6">experimental</span></h1>
      <p class="text-body-secondary">Sequências da matemática escolhem as notas; as notas vêm da física e da astronomia; o timbre é o sintetizador do site. Soa quase aleatório — mas cada nota tem um porquê, explicado embaixo.</p>
      <div class="row row-cols-1 row-cols-sm-2 row-cols-lg-4 g-2 mb-3" id="cs-recipes">${RECIPES.map((x) => `
        <div class="col"><button type="button" class="card h-100 w-100 text-start cs-recipe" data-r="${x.id}">
          <div class="card-body p-2"><strong class="d-block">${esc(x.title)}</strong><small class="text-body-secondary">${esc(x.blurb)}</small></div></button></div>`).join('')}</div>
      <section class="card mb-3"><div class="card-body">
        <div class="row g-2">
          <div class="col-sm-6 col-lg-3"><label class="form-label small mb-0" for="cs-source">Números</label><select class="form-select form-select-sm" id="cs-source"></select></div>
          <div class="col-sm-6 col-lg-3"><label class="form-label small mb-0" for="cs-scale">Notas (afinação)</label><select class="form-select form-select-sm" id="cs-scale"></select></div>
          <div class="col-sm-6 col-lg-3"><label class="form-label small mb-0" for="cs-rhythm">Ritmo</label><select class="form-select form-select-sm" id="cs-rhythm"></select></div>
          <div class="col-sm-6 col-lg-3"><label class="form-label small mb-0" for="cs-timbre">Timbre</label><select class="form-select form-select-sm" id="cs-timbre"></select></div>
          <div class="col-6 col-lg-3"><label class="form-label small mb-0 d-flex justify-content-between" for="cs-bpm"><span>Andamento</span><output id="cs-bpm-out"></output></label><input type="range" class="form-range" id="cs-bpm" min="40" max="180"></div>
          <div class="col-6 col-lg-3"><label class="form-label small mb-0 d-flex justify-content-between" for="cs-count"><span>Notas</span><output id="cs-count-out"></output></label><input type="range" class="form-range" id="cs-count" min="8" max="160"></div>
          <div class="col-lg-6 d-flex flex-wrap gap-2 align-items-end justify-content-lg-end">
            <button class="btn btn-primary" type="button" data-a="play" id="cs-play"><i class="bi bi-play-fill"></i> Tocar</button>
            <button class="btn btn-outline-secondary" type="button" data-a="wav"><i class="bi bi-download"></i> Baixar WAV</button>
            <button class="btn btn-outline-secondary" type="button" data-a="random" title="Combinação aleatória"><i class="bi bi-shuffle"></i></button>
          </div>
        </div>
        <canvas id="cs-canvas" class="w-100 mt-3 rounded" height="180" aria-label="Notas no tempo (altura = frequência)"></canvas>
        <p class="small mb-0 mt-1 font-monospace" id="cs-now" aria-live="off">&nbsp;</p>
      </div></section>
      <section class="mb-4"><h2 class="h4">Por trás dos números</h2><div id="cs-about" class="row g-3"></div>
        <details class="mt-3"><summary>Ver nota por nota</summary><div class="table-responsive mt-2" id="cs-table"></div></details>
      </section>`;
    fill();
    el.onclick = async (e) => {
      const rc = e.target.closest('[data-r]');
      if (rc) { st.r = { ...RECIPES.find((x) => x.id === rc.dataset.r) }; fill(); if (st.playing) play(); return; }
      const b = e.target.closest('[data-a]');
      if (!b) return;
      if (b.dataset.a === 'play') { if (st.playing) stop(); else play(); }
      if (b.dataset.a === 'wav') exportWav(b);
      if (b.dataset.a === 'random') {
        const pick = (o) => { const k = Object.keys(o); return k[Math.floor(Math.random() * k.length)]; };
        st.r = { ...st.r, id: '', title: '', source: pick(SOURCES), scale: pick(SCALES), rhythm: pick(RHYTHMS), timbre: pick(TIMBRES) };
        fill();
        if (st.playing) play();
      }
    };
    el.oninput = (e) => {
      const id = e.target.id;
      if (id === 'cs-bpm') { st.r.bpm = Number(e.target.value); $('#cs-bpm-out').textContent = st.r.bpm + ' bpm'; }
      if (id === 'cs-count') { st.r.count = Number(e.target.value); $('#cs-count-out').textContent = st.r.count; }
    };
    el.onchange = (e) => {
      const map = { 'cs-source': 'source', 'cs-scale': 'scale', 'cs-rhythm': 'rhythm', 'cs-timbre': 'timbre', 'cs-bpm': 'bpm', 'cs-count': 'count' };
      const k = map[e.target.id];
      if (!k) return;
      st.r[k] = k === 'bpm' || k === 'count' ? Number(e.target.value) : e.target.value;
      if (k === 'source' && st.r.source === 'kepler') { st.r.scale = 'kepler'; st.r.rhythm = 'kepler'; }
      if (k === 'source' && st.r.source !== 'kepler' && st.r.scale === 'kepler') { st.r.scale = 'planetas'; st.r.rhythm = 'fibword'; }
      st.r.id = '';
      fill();
      if (st.playing) play();
    };
    const onResize = () => draw();
    addEventListener('resize', onResize);
    return () => { stop(); removeEventListener('resize', onResize); };
  },
};

function fill() {
  const r = st.r, kep = r.source === 'kepler';
  $('#cs-source').innerHTML = opts(SOURCES, r.source, `<option value="kepler"${kep ? ' selected' : ''}>Órbitas dos planetas (Kepler)</option>`);
  $('#cs-scale').innerHTML = kep ? '<option value="kepler">Os próprios planetas</option>' : opts(SCALES, r.scale);
  $('#cs-rhythm').innerHTML = kep ? '<option value="kepler">Pelo tamanho da órbita</option>' : opts(RHYTHMS, r.rhythm);
  $('#cs-scale').disabled = $('#cs-rhythm').disabled = $('#cs-count').disabled = kep;
  $('#cs-timbre').innerHTML = opts(TIMBRES, r.timbre);
  $('#cs-bpm').value = r.bpm; $('#cs-bpm-out').textContent = r.bpm + ' bpm';
  $('#cs-count').value = r.count; $('#cs-count-out').textContent = kep ? '48' : r.count;
  document.querySelectorAll('.cs-recipe').forEach((b) => b.classList.toggle('border-primary', b.dataset.r === r.id));
  st.song = compose(r);
  const a = st.song.about;
  const card = (icon, title, text) => `<div class="col-md-6"><div class="card h-100"><div class="card-body"><h3 class="h6"><i class="bi ${icon} text-primary"></i> ${title}</h3><p class="mb-0 small">${esc(text)}</p></div></div></div>`;
  $('#cs-about').innerHTML = card('bi-123', `Os números: ${esc(kep ? 'órbitas dos planetas' : SOURCES[r.source].name)}`, a.source)
    + card('bi-stars', `As notas: ${esc(kep ? 'os planetas' : SCALES[r.scale].name)}`, a.scale)
    + card('bi-music-note-beamed', `O ritmo: ${esc(kep ? 'pelo tamanho da órbita' : RHYTHMS[r.rhythm].name)}`, a.rhythm)
    + card('bi-soundwave', `O timbre: ${esc(TIMBRES[r.timbre].name)}`, a.timbre)
    + `<div class="col-12"><p class="small text-body-secondary mb-0">${kep ? '' : 'Como os números viram notas: cada número escolhe uma posição na lista de notas (o resto da divisão pelo tamanho da lista; números entre 0 e 1 viram a fração da lista). '}As frequências são tocadas exatamente — por isso muitas notas ficam “entre as teclas do piano” (os ¢, centésimos de semitom, mostram quanto).</p></div>`;
  $('#cs-table').innerHTML = `<table class="table table-sm small mb-0"><thead><tr><th>#</th><th>${kep ? 'Planeta' : 'Número'}</th><th>Nota</th><th class="text-end">Hz</th><th class="text-end">Início (s)</th></tr></thead><tbody>${st.song.notes.map((n) => `<tr><td>${n.i + 1}</td><td class="text-break">${esc(String(n.label || n.value))}</td><td>${n.name}${cents(n.cents)}</td><td class="text-end">${fmtHz(n.hz)}</td><td class="text-end">${n.t.toFixed(2)}</td></tr>`).join('')}</tbody></table>`;
  draw();
}

function draw(cur = -1) {
  const cv = $('#cs-canvas');
  if (!cv || !st.song) return;
  const w = cv.clientWidth || 600, h = 180, dpr = devicePixelRatio || 1;
  if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = h * dpr; }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cs = getComputedStyle(document.body);
  const fg = cs.getPropertyValue('--bs-body-color').trim() || '#888', pri = cs.getPropertyValue('--bs-primary').trim() || '#0d6efd';
  g.fillStyle = cs.getPropertyValue('--bs-tertiary-bg').trim() || '#f3f3f3';
  g.fillRect(0, 0, w, h);
  const ns = st.song.notes, T = Math.max(1, ns.length ? ns[ns.length - 1].t + ns[ns.length - 1].dur : 1);
  const lo = Math.log2(Math.min(...ns.map((n) => n.hz))) - 0.2, hi = Math.log2(Math.max(...ns.map((n) => n.hz))) + 0.2;
  const y = (hz) => h - 10 - ((Math.log2(hz) - lo) / Math.max(0.5, hi - lo)) * (h - 20);
  g.globalAlpha = 0.25; g.strokeStyle = fg; g.beginPath();
  ns.forEach((n, i) => { const x = 6 + (n.t / T) * (w - 12); if (i) g.lineTo(x, y(n.hz)); else g.moveTo(x, y(n.hz)); });
  g.stroke(); g.globalAlpha = 1;
  ns.forEach((n) => {
    const x = 6 + (n.t / T) * (w - 12), on = n.i === cur;
    g.fillStyle = on ? pri : fg; g.globalAlpha = on ? 1 : 0.55;
    g.fillRect(x, y(n.hz) - (on ? 4 : 2), Math.max(2, (n.dur / T) * (w - 12) - 1), on ? 8 : 4);
  });
  g.globalAlpha = 1;
}

async function play() {
  stop();
  const r = st.r, T = TIMBRES[r.timbre];
  try {
    const ctx = await resumeAudio();
    st.synth = await Synth.create(ctx, { engine: T.engine, params: T.params, fx: FX });
    st.synth.connect(ctx.destination);
    st.t0 = ctx.currentTime + 0.15;
    st.synth.events(toEvents(st.song.notes, r.timbre, st.t0));
    st.playing = true;
    $('#cs-play').innerHTML = '<i class="bi bi-stop-fill"></i> Parar';
    const tick = () => {
      if (!st.playing) return;
      const t = ctx.currentTime - st.t0, ns = st.song.notes;
      if (t > st.song.seconds) { stop(); return; }
      let cur = -1;
      for (const n of ns) if (n.t <= t) cur = n.i; else break;
      draw(cur);
      const n = ns[cur];
      if ($('#cs-now')) $('#cs-now').textContent = n ? `${n.i + 1}/${ns.length} · ${n.label || n.value} → ${n.name}${cents(n.cents)} · ${fmtHz(n.hz)} Hz` : ' ';
      st.raf = requestAnimationFrame(tick);
    };
    tick();
  } catch (err) { toast('Não consegui tocar: ' + err.message, 'danger'); stop(); }
}

function stop() {
  st.playing = false;
  cancelAnimationFrame(st.raf);
  if (st.synth) { st.synth.destroy(); st.synth = null; }
  const b = $('#cs-play');
  if (b) b.innerHTML = '<i class="bi bi-play-fill"></i> Tocar';
  if ($('#cs-now')) $('#cs-now').innerHTML = '&nbsp;';
  draw();
}

async function exportWav(btn) {
  const r = st.r, T = TIMBRES[r.timbre], sr = 44100;
  busyButton(btn, true, 'Gerando…');
  try {
    const ctx = await resumeAudio();
    const base = await Synth.create(ctx, { engine: T.engine, params: T.params, fx: FX });
    const off = new OfflineAudioContext(2, Math.ceil(st.song.seconds * sr), sr);
    const copy = await base.offlineCopy(off, toEvents(st.song.notes, r.timbre, 0.05));
    copy.connect(off.destination);
    const buf = await off.startRendering();
    base.destroy();
    const name = r.title || `${SOURCES[r.source]?.name || 'Kepler'} - ${SCALES[r.scale]?.name || 'planetas'}`;
    download(`${slug(name.replace(/π/g, 'pi').replace(/φ/g, 'phi'))}.wav`, encodeWav([buf.getChannelData(0), buf.getChannelData(1)], sr));
  } catch (err) { toast('Não consegui gerar o áudio: ' + err.message, 'danger'); }
  busyButton(btn, false);
}
