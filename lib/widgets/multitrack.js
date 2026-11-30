// Player de faixas separadas no estilo do Moises: volume/pan/mudo/solo por faixa, velocidade e tom
// independentes (sem mudar um ao mudar o outro), loop A–B, acordes acompanhando a música e
// exportação da mixagem ou de cada faixa já com a velocidade e o tom escolhidos.
import { encodeWav } from '../audio/io.js';
import { audioCtx } from '../audio/context.js';
import { stretchAll } from '../audio/stretch-pool.js';
import * as M from '../music/theory.js';
import { esc, mmss, download, slug, uid, debounce, clamp } from '../core/ui.js';

/**
 * tracks: [{ id, label, data: Float32Array (mono) }], sampleRate, name.
 * chords (opcional): { key, segments: [{ start, end, chord }] } em segundos da música original.
 * Retorna { setChords(c), destroy() }.
 */
export function multitrack(el, { tracks, sampleRate, name = 'faixas', chords = null, onSave = null }) {
  const ctx = audioCtx();
  const id = 'mt' + uid();
  const dur = tracks[0].data.length / sampleRate; // duração original
  const master = ctx.createGain();
  master.connect(ctx.destination);
  const T = tracks.map((t) => {
    const gain = ctx.createGain(), pan = ctx.createStereoPanner();
    gain.connect(pan).connect(master);
    return { ...t, gain, pan, vol: 1, panV: 0, mute: false, buf: null };
  });
  const st = { speed: 1, semis: 0, playing: false, startedAt: 0, startBuf: 0, orig: 0, sources: [], loop: { a: null, b: null, on: false }, chords, busy: '', version: 0 };
  const cache = new Map(); // "vel|tom" -> [Float32Array por faixa]

  const toBuffer = (x) => { const b = ctx.createBuffer(1, x.length, sampleRate); b.copyToChannel(x, 0); return b; };
  const setBuffers = (arrs) => { T.forEach((t, i) => { t.buf = toBuffer(arrs[i]); t.cur = arrs[i]; }); };
  setBuffers(T.map((t) => t.data));
  cache.set('1|0', T.map((t) => t.data));

  el.innerHTML = `
    <div class="mt-player">
      <div class="d-flex flex-wrap align-items-center gap-2 mb-2">
        <button class="btn btn-primary" type="button" data-m="play" aria-label="Tocar (espaço)"><i class="bi bi-play-fill"></i></button>
        <button class="btn btn-outline-secondary btn-sm" type="button" data-m="back" title="Voltar 5 s" aria-label="Voltar 5 segundos"><i class="bi bi-skip-backward-fill"></i> 5s</button>
        <div class="mt-seek flex-grow-1 position-relative">
          <div class="mt-loopband" data-m="band" hidden></div>
          <input type="range" class="form-range" data-m="seek" min="0" max="${dur.toFixed(2)}" step="0.05" value="0" aria-label="Posição">
        </div>
        <span class="small text-body-secondary font-monospace" data-m="time">0:00 / ${mmss(dur)}</span>
      </div>
      <div class="mt-chords mb-3" data-m="chords" hidden>
        <div class="d-flex align-items-baseline gap-3 flex-wrap">
          <div><span class="small text-body-secondary">Agora</span> <span class="mt-now" data-m="now">–</span></div>
          <div><span class="small text-body-secondary">Depois</span> <span class="mt-next" data-m="next">–</span></div>
          <div class="small text-body-secondary ms-auto" data-m="key"></div>
        </div>
        <div class="mt-chips" data-m="chips"></div>
      </div>
      <div class="row g-3 mb-3 small">
        <div class="col-sm-6 col-lg-3"><label class="form-label mb-1" for="${id}-sp">Velocidade <strong data-m="spv">100%</strong></label>
          <input type="range" class="form-range" id="${id}-sp" data-m="speed" min="50" max="150" step="5" value="100"></div>
        <div class="col-sm-6 col-lg-3"><label class="form-label mb-1" for="${id}-tm">Tom <strong data-m="tmv">original</strong></label>
          <input type="range" class="form-range" id="${id}-tm" data-m="semis" min="-6" max="6" step="1" value="0"></div>
        <div class="col-lg-6"><span class="form-label d-block mb-1">Repetir um trecho (A–B)</span>
          <div class="btn-group btn-group-sm" role="group">
            <button class="btn btn-outline-secondary" type="button" data-m="setA">Marcar A</button>
            <button class="btn btn-outline-secondary" type="button" data-m="setB">Marcar B</button>
            <input type="checkbox" class="btn-check" id="${id}-lp" data-m="loop"><label class="btn btn-outline-primary" for="${id}-lp"><i class="bi bi-repeat"></i> Repetir</label>
            <button class="btn btn-outline-secondary" type="button" data-m="clearLoop" title="Limpar o trecho">×</button>
          </div> <span class="text-body-secondary ms-2" data-m="loopv"></span></div>
      </div>
      <div class="small text-body-secondary mb-2" data-m="busy" aria-live="polite"></div>
      <div class="vstack gap-2">${T.map((t) => `
        <div class="stem-row d-flex flex-wrap align-items-center gap-2" data-track="${t.id}">
          <strong class="stem-name">${esc(t.label)}</strong>
          <input type="range" class="form-range flex-grow-1" min="0" max="1.5" step="0.05" value="1" data-vol="${t.id}" aria-label="Volume de ${esc(t.label)}">
          <input type="range" class="form-range mt-pan" min="-1" max="1" step="0.1" value="0" data-pan="${t.id}" aria-label="Pan de ${esc(t.label)}" title="Esquerda / direita">
          <div class="btn-group btn-group-sm" role="group">
            <input type="checkbox" class="btn-check" id="${id}-m-${t.id}" data-mute="${t.id}"><label class="btn btn-outline-secondary" for="${id}-m-${t.id}" title="Mudo">M</label>
            <input type="checkbox" class="btn-check" id="${id}-s-${t.id}" data-solo="${t.id}"><label class="btn btn-outline-warning" for="${id}-s-${t.id}" title="Solo">S</label>
          </div>
          <button class="btn btn-outline-secondary btn-sm" type="button" data-dl="${t.id}" title="Baixar esta faixa em WAV (com a velocidade e o tom atuais)"><i class="bi bi-download"></i></button>
        </div>`).join('')}</div>
      <div class="d-flex flex-wrap gap-2 mt-3">
        <button class="btn btn-outline-primary btn-sm" type="button" data-m="mix"><i class="bi bi-download"></i> Baixar a mixagem como está</button>
        ${onSave ? '<button class="btn btn-outline-secondary btn-sm" type="button" data-m="save"><i class="bi bi-hdd"></i> Guardar neste aparelho</button>' : ''}
      </div>
    </div>`;
  const q = (s) => el.querySelector(s);
  let solo = null;
  const level = (t) => (solo ? (solo === t.id ? t.vol : 0) : t.mute ? 0 : t.vol);
  const applyMix = () => T.forEach((t) => { t.gain.gain.setTargetAtTime(level(t), ctx.currentTime, 0.02); t.pan.pan.setTargetAtTime(t.panV, ctx.currentTime, 0.02); });

  // tempo: "orig" é a posição na música original; o buffer atual dura dur/velocidade
  const loopBuf = () => (st.loop.on && st.loop.a != null && st.loop.b != null ? [st.loop.a / st.speed, st.loop.b / st.speed] : null);
  function pos() {
    if (!st.playing) return st.orig;
    let b = st.startBuf + (ctx.currentTime - st.startedAt);
    const lb = loopBuf();
    if (lb && b >= lb[1]) b = lb[0] + ((b - lb[0]) % (lb[1] - lb[0]));
    return Math.min(dur, b * st.speed);
  }
  function stopSources() { st.sources.forEach((s) => { try { s.onended = null; s.stop(); } catch { /* ok */ } }); st.sources = []; }
  function play() {
    ctx.resume();
    stopSources();
    const lb = loopBuf();
    let b = st.orig / st.speed;
    if (lb && (b < lb[0] || b >= lb[1])) b = lb[0];
    st.sources = T.map((t) => {
      const s = ctx.createBufferSource();
      s.buffer = t.buf;
      if (lb) { s.loop = true; s.loopStart = lb[0]; s.loopEnd = lb[1]; }
      s.connect(t.gain);
      s.start(0, b);
      return s;
    });
    st.sources[0].onended = () => { if (st.playing && !loopBuf()) { st.playing = false; st.orig = 0; icon(); } };
    st.startBuf = b; st.startedAt = ctx.currentTime; st.playing = true;
    icon(); tick();
  }
  function pause() { st.orig = pos(); st.playing = false; stopSources(); icon(); }
  const restartIfPlaying = () => { if (st.playing) { st.orig = pos(); play(); } };
  const icon = () => { q('[data-m="play"]').innerHTML = `<i class="bi bi-${st.playing ? 'pause' : 'play'}-fill"></i>`; };

  // acordes
  const shownChord = (c) => (st.semis ? M.transposeChord(c, st.semis) : c);
  function drawChords() {
    const box = q('[data-m="chords"]');
    const segs = st.chords?.segments || [];
    box.hidden = !segs.length;
    if (!segs.length) return;
    const k = st.chords.key;
    q('[data-m="key"]').textContent = k ? `Tom: ${st.semis ? `${shownChord(k)} (original ${k})` : k}` : '';
    q('[data-m="chips"]').innerHTML = segs.map((s, i) => `<button type="button" class="mt-chip" data-seg="${i}" title="${mmss(s.start)}">${esc(shownChord(s.chord))}</button>`).join('');
  }
  let lastSeg = -1;
  function chordTick(p) {
    const segs = st.chords?.segments;
    if (!segs?.length) return;
    let i = segs.findIndex((s) => p >= s.start && p < s.end);
    if (i < 0) i = segs.findIndex((s) => s.start > p) - 1;
    const cur = segs[i], nxt = segs[i + 1];
    q('[data-m="now"]').textContent = cur ? shownChord(cur.chord) : '–';
    q('[data-m="next"]').textContent = nxt ? `${shownChord(nxt.chord)} em ${Math.max(0, (nxt.start - p) / st.speed).toFixed(1)}s` : '–';
    if (i !== lastSeg) {
      q(`.mt-chip.on`)?.classList.remove('on');
      const chip = q(`[data-seg="${i}"]`);
      if (chip) { chip.classList.add('on'); chip.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); }
      lastSeg = i;
    }
  }

  let raf = 0;
  function tick() {
    cancelAnimationFrame(raf);
    const p = pos();
    q('[data-m="seek"]').value = p;
    q('[data-m="time"]').textContent = `${mmss(p)} / ${mmss(dur)}`;
    chordTick(p);
    if (st.playing) raf = requestAnimationFrame(tick);
  }
  function drawLoop() {
    const { a, b, on } = st.loop;
    q('[data-m="loopv"]').textContent = a == null ? '' : `A ${mmss(a)}${b != null ? ` · B ${mmss(b)}` : ''}`;
    const band = q('[data-m="band"]');
    band.hidden = a == null || b == null;
    if (!band.hidden) { band.style.left = `${(a / dur) * 100}%`; band.style.width = `${((b - a) / dur) * 100}%`; band.classList.toggle('on', on); }
    q('[data-m="loop"]').checked = on;
  }

  // velocidade e tom: processa as faixas nos workers e troca sem perder a posição
  const busy = (t) => { st.busy = t; q('[data-m="busy"]').textContent = t; };
  const applySpeedPitch = debounce(async () => {
    const key = `${st.speed}|${st.semis}`, v = ++st.version;
    let arrs = cache.get(key);
    if (!arrs) {
      busy('Ajustando velocidade e tom… 0%');
      try {
        arrs = await stretchAll(T.map((t) => t.data), st.speed, st.semis, (p) => { if (v === st.version) busy(`Ajustando velocidade e tom… ${Math.round(p * 100)}%`); });
      } catch (err) { busy('Não deu para ajustar: ' + err.message); return; }
      if (cache.size > 4) cache.delete([...cache.keys()].find((k) => k !== '1|0'));
      cache.set(key, arrs);
    }
    if (v !== st.version) return; // mudou de novo no meio do caminho
    const wasPlaying = st.playing, p = pos();
    if (wasPlaying) { st.playing = false; stopSources(); }
    // a posição em "orig" não muda; o buffer novo tem outra duração
    st.appliedSpeed = st.speed;
    setBuffers(arrs);
    st.orig = p;
    busy('');
    if (wasPlaying) play(); else tick();
  }, 350);
  function speedLabel() {
    q('[data-m="spv"]').textContent = `${Math.round(st.speed * 100)}%`;
    q('[data-m="tmv"]').textContent = st.semis ? `${st.semis > 0 ? '+' : ''}${st.semis} ${Math.abs(st.semis) === 1 ? 'semitom' : 'semitons'}` : 'original';
  }

  // eventos
  el.addEventListener('click', (e) => {
    const m = e.target.closest('[data-m]')?.dataset.m;
    const seg = e.target.closest('[data-seg]')?.dataset.seg;
    const dl = e.target.closest('[data-dl]')?.dataset.dl;
    if (seg != null) { st.orig = st.chords.segments[seg].start; if (st.playing) play(); else tick(); return; }
    if (dl) { const t = T.find((x) => x.id === dl); download(`${slug(name)}-${slug(t.label)}${suffix()}.wav`, encodeWav([t.cur], sampleRate), 'audio/wav'); return; }
    if (m === 'play') st.playing ? pause() : play();
    else if (m === 'back') { st.orig = Math.max(0, pos() - 5); if (st.playing) play(); else tick(); }
    else if (m === 'setA') { st.loop.a = pos(); if (st.loop.b != null && st.loop.b <= st.loop.a) st.loop.b = null; drawLoop(); }
    else if (m === 'setB') { const p = pos(); if (st.loop.a == null || p <= st.loop.a + 0.2) return; st.loop.b = p; st.loop.on = true; drawLoop(); restartIfPlaying(); }
    else if (m === 'clearLoop') { st.loop = { a: null, b: null, on: false }; drawLoop(); restartIfPlaying(); }
    else if (m === 'mix') exportMix();
    else if (m === 'save') onSave?.();
  });
  el.addEventListener('change', (e) => {
    if (e.target.dataset.m === 'loop') {
      if (st.loop.a == null || st.loop.b == null) { e.target.checked = false; busy('Marque A e B primeiro (toque e clique nos botões nos pontos do trecho).'); return; }
      st.loop.on = e.target.checked; drawLoop(); restartIfPlaying();
    }
    if (e.target.dataset.mute) { T.find((t) => t.id === e.target.dataset.mute).mute = e.target.checked; applyMix(); }
    if (e.target.dataset.solo) {
      const s = e.target.dataset.solo;
      solo = e.target.checked ? s : null;
      el.querySelectorAll('[data-solo]').forEach((c) => { if (c.dataset.solo !== s) c.checked = false; });
      applyMix();
    }
  });
  el.addEventListener('input', (e) => {
    const d = e.target.dataset;
    if (d.m === 'seek') { st.orig = Number(e.target.value); if (st.playing) play(); else tick(); }
    if (d.vol) { T.find((t) => t.id === d.vol).vol = Number(e.target.value); applyMix(); }
    if (d.pan) { T.find((t) => t.id === d.pan).panV = Number(e.target.value); applyMix(); }
    if (d.m === 'speed') { st.speed = Number(e.target.value) / 100; speedLabel(); applySpeedPitch(); }
    if (d.m === 'semis') { st.semis = Number(e.target.value); speedLabel(); drawChords(); lastSeg = -1; tick(); applySpeedPitch(); }
  });
  const onKey = (e) => {
    if (e.code !== 'Space' || e.target.closest('input,textarea,select,button,[contenteditable]') || !el.isConnected) return;
    e.preventDefault(); st.playing ? pause() : play();
  };
  document.addEventListener('keydown', onKey);

  const suffix = () => (st.speed !== 1 || st.semis ? `-${Math.round(st.speed * 100)}pct${st.semis ? `-${st.semis > 0 ? '+' : ''}${st.semis}st` : ''}` : '');
  function exportMix() {
    const n = T[0].cur.length, L = new Float32Array(n), R = new Float32Array(n);
    for (const t of T) {
      const g = level(t);
      if (!g) continue;
      const a = ((t.panV + 1) * Math.PI) / 4, gl = g * Math.cos(a) * Math.SQRT2, gr = g * Math.sin(a) * Math.SQRT2; // pan de potência constante
      const x = t.cur;
      for (let i = 0; i < n; i++) { L[i] += x[i] * gl; R[i] += x[i] * gr; }
    }
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    if (peak > 0.99) { const k = 0.99 / peak; for (let i = 0; i < n; i++) { L[i] *= k; R[i] *= k; } }
    download(`${slug(name)}-mix${suffix()}.wav`, encodeWav([L, R], sampleRate), 'audio/wav');
  }

  drawChords(); drawLoop(); speedLabel(); tick();
  return {
    setChords(c) { st.chords = c; drawChords(); lastSeg = -1; tick(); },
    get state() { return { speed: st.speed, semis: st.semis, playing: st.playing, pos: pos(), loop: { ...st.loop }, busy: st.busy }; },
    destroy() { pause(); cancelAnimationFrame(raf); document.removeEventListener('keydown', onKey); master.disconnect(); },
  };
}
