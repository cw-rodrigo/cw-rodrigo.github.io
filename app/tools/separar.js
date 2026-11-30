// Ferramenta: separador de faixas no estilo do Moises. Separa com IA (HTDemucs) no aparelho e abre
// um player com mixer, velocidade e tom independentes, loop A–B, acordes acompanhando e exportação.
// As separações podem ficar guardadas neste aparelho (IndexedDB) para abrir de novo sem reprocessar.
import { audioSource } from '/lib/widgets/source.js';
import { multitrack } from '/lib/widgets/multitrack.js';
import { idb } from '/lib/core/idb.js';
import { $, esc, mmss, toast, progressHtml, setProgress, uid, confirmBox } from '/lib/core/ui.js';

const st = { current: null, running: false, msg: '', frac: 0, layout: 'four' };
let player = null;
const LABELS = { vocals: 'Voz', drums: 'Bateria', bass: 'Baixo', other: 'Instrumentos (guitarra, teclado…)', acc: 'Acompanhamento' };

const toI16 = (x) => { const o = new Int16Array(x.length); for (let i = 0; i < x.length; i++) o[i] = Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))); return o; };
const toF32 = (x) => { const o = new Float32Array(x.length); for (let i = 0; i < x.length; i++) o[i] = x[i] / 32767; return o; };

export default {
  title: 'Separador de faixas',
  render(el) {
    el.innerHTML = `<h1 class="h2">Separador de faixas</h1>
      <p class="text-body-secondary">Como o Moises, mas no seu navegador: separa voz, bateria, baixo e instrumentos com IA (HTDemucs), e abre um player para estudar — abaixar ou isolar cada faixa, mudar a <strong>velocidade sem mudar o tom</strong> e o <strong>tom sem mudar a velocidade</strong>, repetir um trecho e acompanhar os acordes. Na primeira vez baixa um modelo de 84 MB; depois fica guardado. Leva cerca de 1 minuto e meio para cada minuto de música num computador comum.</p>
      <section class="card mb-4" id="lib-card" hidden><div class="card-body"><h2 class="h6">Guardadas neste aparelho</h2><div id="lib" class="list-group list-group-flush"></div></div></section>
      <section class="card mb-4"><div class="card-body">
        <div class="mb-3"><span class="form-label d-block small mb-1">Separar em</span>
          <div class="btn-group btn-group-sm" role="group">
            <input type="radio" class="btn-check" name="sep-lay" id="sep-four" value="four" checked><label class="btn btn-outline-primary" for="sep-four">4 faixas: voz, bateria, baixo, instrumentos</label>
            <input type="radio" class="btn-check" name="sep-lay" id="sep-kar" value="karaoke"><label class="btn btn-outline-primary" for="sep-kar">Voz e acompanhamento (karaokê)</label>
          </div></div>
        <div id="src"></div>
        <div id="work" class="work mt-3" hidden aria-live="polite"><p class="small mb-2" id="msg"></p>${progressHtml('bar')}</div></div></section>
      <section id="out"></section>
      <p class="small text-body-secondary">O modelo HTDemucs é da Meta (licença CC BY-NC 4.0, uso não comercial). Os acordes são estimados pelo áudio e podem errar em trechos densos.</p>`;
    el.addEventListener('change', (e) => { if (e.target.name === 'sep-lay') st.layout = e.target.value; });
    audioSource($('#src'), {
      range: 'optional', modes: ['youtube', 'file', 'mic'], action: 'Separar as faixas',
      hint: 'Deixe em branco para a música inteira. Músicas longas usam bastante memória.',
      onAudio: run,
    });
    showWork();
    drawLibrary();
    if (st.current) openCurrent();
    return () => { player?.destroy(); player = null; };
  },
};

function showWork() {
  const w = $('#work');
  if (!w) return;
  w.hidden = !st.running;
  $('#msg').textContent = st.msg;
  setProgress($('#bar'), st.frac);
}

async function run(audio) {
  if (st.running) return;
  const secs = audio.channels[0].length / audio.sampleRate;
  if (secs > 9 * 60) { toast('Áudio muito longo para separar no navegador. Escolha um trecho de até 9 minutos.', 'warning'); return; }
  st.running = true; st.msg = 'Preparando…'; st.frac = 0; showWork();
  try {
    const { separate } = await import('/lib/ai/separate.js');
    const stems = await separate(audio.channels, audio.sampleRate, (m, f) => { st.msg = m; st.frac = f; showWork(); }, { stems: ['vocals', 'drums', 'bass', 'other'] });
    const name = `${audio.label}${audio.end ? ` (${mmss(audio.start || 0)}–${mmss(audio.end)})` : ''}`;
    let tracks;
    if (st.layout === 'karaoke') {
      const acc = new Float32Array(stems.vocals.length);
      for (const k of ['drums', 'bass', 'other']) { const x = stems[k]; for (let i = 0; i < acc.length; i++) acc[i] += x[i]; }
      tracks = [{ id: 'vocals', label: LABELS.vocals, data: stems.vocals }, { id: 'acc', label: LABELS.acc, data: acc }];
    } else tracks = ['vocals', 'drums', 'bass', 'other'].map((k) => ({ id: k, label: LABELS[k], data: stems[k] }));
    st.current = { id: 'sep-' + uid(), name, date: Date.now(), sampleRate: 44100, tracks, chords: null, stems: { bass: stems.bass, other: stems.other } };
    toast('Faixas separadas!', 'success');
  } catch (err) {
    toast('Não foi possível separar: ' + err.message, 'danger');
  }
  st.running = false; showWork();
  if (st.current) { openCurrent(); analyzeChords(); }
}

function openCurrent() {
  const box = $('#out');
  if (!box || !st.current) return;
  const c = st.current;
  box.innerHTML = `<section class="card mb-4"><div class="card-body"><div class="d-flex flex-wrap align-items-baseline gap-2 mb-2"><h2 class="h5 mb-0">${esc(c.name)}</h2><span class="small text-body-secondary" id="ch-msg"></span></div><div id="player"></div></div></section>`;
  player?.destroy();
  player = multitrack($('#player'), { tracks: c.tracks, sampleRate: c.sampleRate, name: c.name, chords: c.chords, onSave: save });
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** Acordes pela harmonia separada (e o baixo para achar a nota do baixo). */
async function analyzeChords() {
  const c = st.current;
  if (!c?.stems) return;
  const msg = () => $('#ch-msg');
  try {
    if (msg()) msg().textContent = 'Reconhecendo os acordes…';
    const { analyzeSamples, framesToChords } = await import('/lib/audio/harmony.js');
    const { frames, hop } = await analyzeSamples(c.stems.other, c.sampleRate, (p) => { if (msg()) msg().textContent = `Reconhecendo os acordes… ${Math.round(p * 100)}%`; }, c.stems.bass);
    c.chords = framesToChords(frames, { hop });
    if (st.current === c) { player?.setChords(c.chords); if (msg()) msg().textContent = c.chords.key ? `Tom estimado: ${c.chords.key}` : ''; }
  } catch (err) { if (msg()) msg().textContent = 'Não deu para reconhecer os acordes: ' + err.message; }
}

async function save() {
  const c = st.current;
  if (!c) return;
  try {
    await idb.put('audio', { id: c.id, kind: 'separacao', name: c.name, date: c.date, sampleRate: c.sampleRate, chords: c.chords, tracks: c.tracks.map((t) => ({ id: t.id, label: t.label, data: toI16(t.data) })) });
    toast('Guardada neste aparelho. Ela aparece no topo desta página.', 'success');
    drawLibrary();
  } catch (err) { toast('Não deu para guardar (espaço do navegador?): ' + err.message, 'danger'); }
}

async function drawLibrary() {
  const box = $('#lib');
  if (!box) return;
  let list = [];
  try { list = (await idb.all('audio')).filter((r) => r.kind === 'separacao').sort((a, b) => b.date - a.date); } catch { /* sem IndexedDB */ }
  $('#lib-card').hidden = !list.length;
  box.innerHTML = list.map((r) => `<div class="list-group-item d-flex align-items-center gap-2 px-0">
    <i class="bi bi-layers text-primary"></i>
    <div class="flex-grow-1"><div>${esc(r.name)}</div><div class="small text-body-secondary">${r.tracks.map((t) => esc(t.label)).join(' · ')} · ${mmss(r.tracks[0].data.length / r.sampleRate)} · ${new Date(r.date).toLocaleDateString('pt-BR')}</div></div>
    <button class="btn btn-sm btn-outline-primary" type="button" data-open="${r.id}">Abrir</button>
    <button class="btn btn-sm btn-outline-danger" type="button" data-del="${r.id}" aria-label="Apagar"><i class="bi bi-trash"></i></button></div>`).join('');
  box.onclick = async (e) => {
    const o = e.target.closest('[data-open]')?.dataset.open, d = e.target.closest('[data-del]')?.dataset.del;
    if (o) {
      const r = await idb.get('audio', o);
      st.current = { id: r.id, name: r.name, date: r.date, sampleRate: r.sampleRate, chords: r.chords, tracks: r.tracks.map((t) => ({ id: t.id, label: t.label, data: toF32(t.data) })) };
      openCurrent();
    }
    if (d && await confirmBox('Apagar esta separação deste aparelho?', { ok: 'Apagar', danger: true })) { await idb.del('audio', d); drawLibrary(); }
  };
}
